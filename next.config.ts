import type { NextConfig } from "next";
import { createRequire } from "module";
import path from "path";
import webpack from "webpack";
import { getProjectEnvVars } from "./scripts/load-project-env";
import { resolveGeoServerInternalUrl } from "./scripts/resolve-geoserver-url";

/** node_modules 에 oracledb 가 없으면 스텁으로 묶어 Module not found 오버레이를 막는다 */
function resolveOracledbAlias(): string | null {
  try {
    createRequire(path.join(__dirname, "package.json")).resolve("oracledb");
    return null;
  } catch {
    return path.join(__dirname, "src/lib/oracledbStub.ts");
  }
}

const oracledbAlias = resolveOracledbAlias();

/**
 * [project].env 의 [dev|demo|prod] 섹션 BASE_PATH → Next basePath.
 * 게이트 등록: https://dggs.kr/[프로젝트명] 과 동일하게 BASE_PATH=/[프로젝트명] (또는 프로젝트명만).
 * run.ts 가 먼저 process.env 에 넣은 값을 쓰고, 없으면 GGNR_PROJECT+GGNR_ENV 로 파일에서 읽음.
 * 없으면 "" → localhost/IP 루트 접속(기존과 동일).
 *
 * 주의: basePath 는 next build / next dev 기동 시점에 반영됨. env만 바꾸고 재빌드 없이 start 하면 CSS/JS 경로가 어긋날 수 있음.
 * 게이트: BASE_PATH=/build_yy (끝 / 없음) → 공개 URL …/build_yy (trailingSlash 기본값 false)
 */
/**
 * 빌드 파일 추적에서 아예 들어가지 않을 대량 폴더(conda env·GeoServer·Java).
 * outputFileTracingExcludes 는 추적이 끝난 뒤 결과에서만 빼므로, 서버 코드에 이 폴더 경로가 한 번만 잡혀도
 * 수만 개 파일을 모두 읽어 빌드 메모리가 폴더 크기에 비례해 늘어난다(종료 134). webpack 추적기 무시 목록에도 넣는다.
 */
const HEAVY_TRACE_DIRS = [
  "python/env/**",
  "python/env.zip",
  "python/env.z*",
  "python/env_parts/**",
  "python/**/__pycache__/**",
  "geoserver_modules/geoserver/**",
  "geoserver_modules/java/**",
  "geoserver_modules/data_dir/**",
  "QCAD_modules/**",
  "modules_blender/**",
  "runtime/**",
  "nssm/**",
  ".cad-preview-work/**",
  "download/**",
  "docs/**",
  "public/cesiumStatic/**",
];

function resolveBasePath(): string {
  let raw = (process.env.BASE_PATH ?? "").trim();
  if (!raw) {
    const project = (process.env.GGNR_PROJECT ?? "").trim();
    const type = (process.env.GGNR_ENV ?? "").trim();
    if (project && type) {
      try {
        raw = (getProjectEnvVars(project, type).BASE_PATH ?? "").trim();
      } catch {
        /* project env 없음 */
      }
    }
  }
  if (!raw) return "";
  // 실수로 전체 URL을 넣은 경우 pathname만 사용 (예: https://dggs.kr/uav_us)
  if (/^https?:\/\//i.test(raw)) {
    try {
      raw = new URL(raw).pathname;
    } catch {
      /* keep raw */
    }
  }
  let p = raw.replace(/\/+$/, "");
  if (!p.startsWith("/")) p = `/${p}`;
  // `/` 단독은 basePath로 쓰지 않음
  if (p === "/") return "";
  return p;
}

const basePath = resolveBasePath();
const cesiumBaseUrl = `${basePath}/cesiumStatic`;

/** Cesium Workers/Assets 등은 public/cesiumStatic 에 두고 빌드 시 CopyPlugin 복사하지 않음(속도 비교 테스트). */
const nextConfig: NextConfig = {
  ...(basePath ? { basePath } : {}),
  env: {
    BASE_PATH: basePath,
  },
  /**
   * proxy 가 요청 본문을 버퍼링할 때 기본 10MB.
   * 도면 표시 DXF/DWG 업로드(최대 150MB) 등이 잘리지 않도록 맞춤.
   */
  experimental: {
    proxyClientMaxBodySize: '160mb',
  },
  devIndicators: false,
  /**
   * Turbopack은 orthophotoService 등 대형 Node 서비스 묶을 때 FATAL panic 이 난다.
   * 운영·빌드프로그램은 `next build --webpack` (package.json build 스크립트) 사용.
   */
  turbopack: {
    ...(oracledbAlias
      ? {
          resolveAlias: {
            oracledb: oracledbAlias,
          },
        }
      : {}),
  },
  /** conda env 등 대량 파일이 Turbopack 파일 추적에 잡히지 않게 */
  outputFileTracingExcludes: {
    '*': [...HEAVY_TRACE_DIRS.map((g) => `./${g}`), './.next/**'],
  },
  serverExternalPackages: [
    '@napi-rs/canvas',
    '@napi-rs/canvas-win32-x64-msvc',
    'pdfjs-dist',
    'pg',
    'pg-native',
    'exifr',
    'puppeteer-core',
    'oracledb',
  ],
  async rewrites() {
    // GeoServer: 브라우저·게이트는 동일 출처 `{basePath}/geoserver` → start.ini·GEOSERVER_URL
    const geoInternal = resolveGeoServerInternalUrl();
    return [
      { source: '/geoserver', destination: geoInternal },
      { source: '/geoserver/:path*', destination: `${geoInternal}/:path*` },
      // QGIS 레거시 호환 — key 권한 WFS/WMS 프록시
      { source: '/wfs.do', destination: '/api/ogc/wfs' },
      { source: '/wfsUpdate.do', destination: '/api/ogc/wfs-update' },
      { source: '/wms.do', destination: '/api/ogc/wms' },
      { source: '/vworldLandCharacteristics.api', destination: '/api/vworld/land-characteristics' },
      { source: '/vworldLandCharacteristics_https.api', destination: '/api/vworld/land-characteristics' },
      { source: '/vworldLandUseAttr.api', destination: '/api/vworld/land-use' },
      { source: '/vworldLandUseAttr_https.api', destination: '/api/vworld/land-use' },
      { source: '/vworldIndvdLandPriceAttr.api', destination: '/api/vworld/land-price' },
      { source: '/vworldIndvdLandPriceAttr_https.api', destination: '/api/vworld/land-price' },
      { source: '/vworldPossessionAttr.api', destination: '/api/vworld/possession' },
      { source: '/vworldPossessionAttr_https.api', destination: '/api/vworld/possession' },
      {
        source: '/proxy/dapi.kakao.com/v2/maps/sdk.js',
        destination: '/api/kakao/maps-sdk',
      },
    ];
  },
  // 개발 서버에서 /api 요청 로그 비표시 (POST /api 200 in ... 제거)
  logging: {
    incomingRequests: { ignore: [/\/api/] },
  },
  webpack: (config, { isServer }) => {
    // pg는 JS 드라이버만 사용. 선택 모듈 pg-native가 없어 웹팩이 매번 찾아 경고·컴파일 지연이 남
    config.resolve.alias = {
      ...(config.resolve.alias as Record<string, unknown>),
      "pg-native": false,
      ...(oracledbAlias ? { oracledb: oracledbAlias } : {}),
    };
    config.plugins.push(
      new webpack.IgnorePlugin({ resourceRegExp: /^pg-native$/ })
    );
    if (isServer) {
      // Next 가 traceIgnores: [] 로 고정해 넘기므로 플러그인 인스턴스에 직접 추가.
      // .next/server 는 추적 시작점이라 넣지 않고, 개발 서버 산출물(.next/dev)·캐시(.next/cache)만 막는다
      for (const plugin of config.plugins as unknown[]) {
        const p = plugin as { constructor?: { name?: string }; traceIgnores?: string[] } | null;
        if (p?.constructor?.name === "TraceEntryPointsPlugin" && Array.isArray(p.traceIgnores)) {
          p.traceIgnores.push(...HEAVY_TRACE_DIRS.map((g) => `**/${g}`), "**/.next/dev/**", "**/.next/cache/**");
        }
      }
    }
    if (!isServer) {
      config.resolve.alias = config.resolve.alias || {};
      (config.resolve.alias as Record<string, string>)["cesium"] = path.join(__dirname, "node_modules/cesium");
      config.plugins.push(
        new webpack.DefinePlugin({
          CESIUM_BASE_URL: JSON.stringify(cesiumBaseUrl),
        })
      );
    }
    return config;
  },
};

export default nextConfig;
