import { auth } from '@/auth';
import { getBasePath } from '@/lib/basePath';
import { NextResponse, type NextFetchEvent, type NextRequest } from 'next/server';

/** CSS/JS·이미지 등 — basePath(/프로젝트명) 뒤에서도 인증 리다이렉트 금지 */
function isStaticAssetPath(pathname: string): boolean {
  if (pathname.startsWith('/_next/')) return true;
  if (pathname.includes('/_next/')) return true;
  if (pathname.startsWith('/cesiumStatic/') || pathname === '/cesiumStatic') return true;
  if (pathname.includes('/cesiumStatic/')) return true;
  return /\.(?:css|js|map|mjs|cjs|json|svg|png|jpg|jpeg|gif|webp|ico|woff2?|ttf|eot|mp4|webm|ogg|mov)$/i.test(
    pathname
  );
}

/** 게이트 프록시가 보는 공개 origin (x-forwarded-* 우선) */
function publicOrigin(req: NextRequest): string {
  const forwardedHost = req.headers.get('x-forwarded-host')?.split(',')[0]?.trim();
  const host = forwardedHost || req.headers.get('host')?.trim() || req.nextUrl.host;
  const forwardedProto = req.headers.get('x-forwarded-proto')?.split(',')[0]?.trim();
  const proto =
    forwardedProto ||
    (req.nextUrl.protocol ? req.nextUrl.protocol.replace(/:$/, '') : '') ||
    'http';
  return `${proto}://${host}`;
}

/**
 * 앱 홈으로 리다이렉트 (Location은 반드시 절대 URL — 상대면 Next edge가 Invalid URL → 500).
 * 공개 origin + getBasePath()로 내어, 백엔드 Host Location이 ProxyPassReverse에
 * 걸려 build_yy_v6build_yy 처럼 이어 붙는 경우를 줄인다.
 *
 * pathname은 basePath 있을 때 `${base}` (끝 / 없음) — 게이트 ProxyPass·Reverse도 /build_yy 형태.
 * BASE_PATH env 값과 동일하게 유지.
 */
function redirectToAppHome(req: NextRequest, query?: Record<string, string>): NextResponse {
  const base = getBasePath();
  const home = new URL(base || '/', publicOrigin(req));
  home.search = '';
  home.hash = '';
  if (query) {
    for (const [k, v] of Object.entries(query)) {
      home.searchParams.set(k, v);
    }
  }
  return NextResponse.redirect(home);
}

/** 하수행정 목업 on/off — src/lib/swlMock/swlMockEnabled.ts 와 동일하게 유지 */
const SWL_ADMIN_MOCK_ENABLED = false;

/** 하수행정 시안(system=swlAdmin) 화면에서 온 요청인지 — Referer로 판단 */
function fromSwlAdmin(req: NextRequest): boolean {
  const ref = req.headers.get('referer') || '';
  return /[?&]system=swlAdmin(?:&|#|$)/.test(ref);
}

/** 1x1 투명 PNG */
const SWL_BLANK_PNG = Uint8Array.from(
  atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII='),
  (c) => c.charCodeAt(0)
);

/**
 * 하수행정 시안: GeoServer(WMS·WFS·범례)와 DB를 읽는 API를 서버로 보내지 않는다.
 * 통과: /api(서비스 호출 — 브라우저에서 이미 목업으로 가로챔, 설정·권한만 옴), /api/auth, /api/config
 * SWL_ADMIN_MOCK_ENABLED=false 이면 실제 레이어·API 사용 (차단 없음).
 */
function swlAdminBlocked(req: NextRequest, path: string): NextResponse | null {
  if (!SWL_ADMIN_MOCK_ENABLED) return null;
  if (!fromSwlAdmin(req)) return null;
  const isGeo = path === '/geoserver' || path.startsWith('/geoserver/') || path.includes('/geoserver/');
  if (isGeo) {
    const q = req.nextUrl.search.toLowerCase();
    if (/request=(getmap|getlegendgraphic)/.test(q) || /format=image|\/gwc\//.test(q + path)) {
      return new NextResponse(SWL_BLANK_PNG, {
        status: 200,
        headers: { 'content-type': 'image/png', 'cache-control': 'no-store' },
      });
    }
    return NextResponse.json({ type: 'FeatureCollection', features: [], totalFeatures: 0, numberReturned: 0 });
  }
  if (path === '/api' || path.startsWith('/api/auth') || path.startsWith('/api/config')) return null;
  // 범례 프록시는 이미지가 와야 img onError/스와치 폴백이 동작한다 (JSON이면 깨진 아이콘만 남음)
  if (path.startsWith('/api/geoserver/legend')) {
    return new NextResponse(SWL_BLANK_PNG, {
      status: 200,
      headers: { 'content-type': 'image/png', 'cache-control': 'no-store' },
    });
  }
  if (path.startsWith('/api/')) {
    return NextResponse.json({ success: true, rows: [], items: [], list: [], data: [], total: 0, totalCount: 0 });
  }
  return null;
}

/** 지도 그림·조회 프록시는 세션 확인 없이 통과. 관리 화면(/web)만 인증 미들웨어를 탄다. */
function isGeoServerMapProxyPath(pathname: string): boolean {
  const isGeoServer =
    pathname === '/geoserver' ||
    pathname.startsWith('/geoserver/') ||
    pathname.includes('/geoserver/');
  if (!isGeoServer) return false;
  if (
    pathname === '/geoserver/web' ||
    pathname.startsWith('/geoserver/web/') ||
    pathname.includes('/geoserver/web/')
  ) {
    return false;
  }
  return true;
}

const authMiddleware = auth((req) => {
  const path = req.nextUrl.pathname;

  // [비활성] const swlBlocked = swlAdminBlocked(req, path);
  // [비활성] if (swlBlocked) return swlBlocked;

  // basePath 사용 시 matcher만으로는 _next 제외가 깨질 수 있음 → 핸들러에서도 방어
  if (isStaticAssetPath(path)) return NextResponse.next();

  // GeoServer 동일출처 프록시 (WMS img 등) — 로그인 리다이렉트 금지
  // 관리 화면(/web)만 앱 라우트로 넘겨, 내부 주소 리다이렉트와 세션 쿠키 경로를 고친다.
  // next.config rewrite 가 /geoserver/* 를 먼저 가져가므로 여기서 갈라 둔다.
  if (
    path === '/geoserver' ||
    path.startsWith('/geoserver/') ||
    path.includes('/geoserver/')
  ) {
    if (path === '/geoserver/web' || path.startsWith('/geoserver/web/')) {
      const url = req.nextUrl.clone();
      url.pathname = `/api/geoserver/web-proxy${path.slice('/geoserver/web'.length)}`;
      return NextResponse.rewrite(url);
    }
    return NextResponse.next();
  }

  // QGIS WFS/WMS 권한 프록시 (key 인증) — 로그인 세션 없이 접근
  if (path === '/wfs.do' || path === '/wfsUpdate.do' || path === '/wms.do') {
    return NextResponse.next();
  }

  const isApiAuth = path.startsWith('/api/auth');
  const isApi = path.startsWith('/api');
  if (isApiAuth) return NextResponse.next();
  if (isApi) return NextResponse.next();

  const loggedIn = !!req.auth;

  if (!loggedIn) {
    if (path === '/') return NextResponse.next();
    if (path === '/signup' || path.startsWith('/signup/')) return NextResponse.next();
    if (path === '/notice' || path.startsWith('/notice/')) return NextResponse.next();
    if (path === '/library' || path.startsWith('/library/')) return NextResponse.next();
    const dest = path + req.nextUrl.search;
    return redirectToAppHome(req, { next: dest, openLogin: '1' });
  }

  if (loggedIn && path === '/login') {
    return redirectToAppHome(req);
  }

  return NextResponse.next();
});

export default function middleware(req: NextRequest, event: NextFetchEvent) {
  // WMS GetMap은 새로고침 때 세션 해석을 건너뛰어 그림 응답 대기를 줄인다.
  if (isGeoServerMapProxyPath(req.nextUrl.pathname)) {
    return NextResponse.next();
  }
  /** next-auth 래퍼 타입은 라우트 핸들러 컨텍스트로 잡혀 있어 미들웨어 이벤트와 타입만 맞춘다 */
  return authMiddleware(req, event as never);
}

export const config = {
  /**
   * 게이트: dggskorea/[프로젝트명] → Next basePath.
   * 요청 path가 `/uav_us/_next/static/...` 형태여도 _next·확장자 정적파일은 미들웨어 제외.
   *
   * `'/'` 필수: basePath 홈(`/build_yy`)은 앱 경로 `/` 인데,
   * 아래 캡처 패턴만으로는 루트가 미매칭되어 빈 200이 된다 (Next 16).
   */
  matcher: [
    '/',
    '/((?!api/auth|_next/|(?:[^/]+/)+_next/|favicon.ico|.*\\.(?:css|js|map|mjs|cjs|svg|png|jpg|jpeg|gif|webp|ico|woff2?|ttf|eot|mp4|webm|ogg|mov)$).*)',
  ],
};
