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

// 두 번째 인자 타입을 적어야 auth()가 middleware 오버로드(NextAuthMiddleware)를 고른다 — 아래 (req, event) 호출과 맞춤
// eslint-disable-next-line @typescript-eslint/no-unused-vars
const authMiddleware = auth((req, _event: NextFetchEvent) => {
  const path = req.nextUrl.pathname;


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
  return authMiddleware(req, event);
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
