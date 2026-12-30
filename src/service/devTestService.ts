/**
 * DevTest Service
 */
import { db } from '@/database/db';
import { usr } from '@/database/schema/usr';
import { getSessionUsrId } from '@/lib/auth/guard';
import { getGeoServerInternalBase, resolveGeoServerFetchBase } from '@/lib/geoserverUrl';
import { geoserverWwwSymbolUrl, rewriteGeoServerSymbolUrlsInStyleText } from '@/lib/geoserverSymbolPath';
import { eq, sql } from 'drizzle-orm';
import fs from 'node:fs';
import path from 'node:path';
import {
  buildCssFromSimpleStyle,
  buildCssForLayerStyle,
  THEMATIC_MAP_LABEL_EXPRESSION,
  THEMATIC_MAP_LABEL_WITH_ALIAS_EXPRESSION,
  THEMATIC_MAP_LABEL_FONT_SIZE,
  usesThematicAliasLabel,
  darkerHex,
  getMaterialToneColor,
  parseSimpleStyleFromCss,
  formatSldXml,
  parseSldEnvStyle,
  patchSldEnvDefaults,
  replaceDefaultRuleInCss,
  stripSldRuleEvaluationVendorOption,
  type GeometryType,
  type StyleProps,
} from '@/lib/geoserverStyleUtils';
import {
  buildSldFromEnvTemplate,
  shouldUseSldEnvTemplate,
} from '@/lib/geoserverStyles/buildSldFromEnvTemplate';
import {
  buildElevationContourCss,
  buildElevationSplitCssByLayerName,
  ELEVATION_LAYER_NAME,
  ELEVATION_SPLIT_LAYER_NAMES,
  elevationSplitKindFromLayerName,
} from '@/lib/geoserverStyles/elevationContourStyle';
import { buildSpfFacCss, SPF_FAC_LAYER_NAME } from '@/lib/geoserverStyles/spfFacStyle';
import { normalizeDefineTableSource, dedupeDefineLayerTablesByName } from '@/lib/defineLayerTablesNormalize';
import {
  getDefineLayerCodeWriteFilePath,
  readDefineLayerCodes,
  writeDefineLayerCodes,
} from '@/lib/defineLayerCodeFiles';
import { reorderDefineLayerTablesArray } from '@/lib/defineLayerTableRowOrder';
export { startGeoServer, stopGeoServer } from '@/service/geoserverProcessService';
import { GGNR_DATA_PATHS } from '@/lib/ggnrDataPaths';
import { resolveGgnrDataDir, turbopackOpaquePath } from '@/lib/turbopackFsPath';
import { KRAS_THEMATIC_DEFINE_GROUPS } from '@/integrations/krasLayerSync.config';
import { PROJECT_LAYER_SRID, readLayerSrid } from '@/lib/layerGeomSrid';
import { isSpfGeomRelation } from '@/lib/smallPublicTypeTables';

const GGNR_DATA_DIR = resolveGgnrDataDir();

/** 자동수정이력 폴더. 데이터 루트·autofix_log 가 없으면 상위부터 생성 */
function ensureAutofixLogDirSync(): string {
  const dir = turbopackOpaquePath(path.join(GGNR_DATA_DIR, GGNR_DATA_PATHS.autofixLog));
  const chain: string[] = [];
  let cur = dir;
  while (true) {
    chain.push(cur);
    const parent = path.dirname(cur);
    if (parent === cur) break;
    cur = parent;
  }
  for (const p of chain.reverse()) {
    const opaque = turbopackOpaquePath(p);
    if (fs.existsSync(opaque)) continue;
    fs.mkdirSync(opaque, { recursive: true });
  }
  return dir;
}

/**
 * PostGIS 테이블 목록 Map에서 논리 이름 대소문자 무관 조회 (레거시 혼합 대소문자 테이블 호환).
 */
function resolveDbTableCaseInsensitive(
  dbTableMap: Map<string, { schema: string; table: string }>,
  logicalName: string
): { schema: string; table: string } | undefined {
  const key = String(logicalName ?? '').trim();
  if (!key) return undefined;
  const direct = dbTableMap.get(key);
  if (direct) return direct;
  const kl = key.toLowerCase();
  for (const [k, v] of dbTableMap.entries()) {
    if (k.toLowerCase() === kl) return v;
  }
  return undefined;
}

const SYMBOL_FOLDER_LIST_PRIORITY = [
  'water',
  'sewer',
  'sewer_line50',
  'sewer_noline',
  'road',
  'safety',
];

function preferSymbolStemEntry(
  a: { folder: string; ext: 'svg' | 'png' },
  b: { folder: string; ext: 'svg' | 'png' }
): { folder: string; ext: 'svg' | 'png' } {
  if (a.ext !== b.ext) return a.ext === 'svg' ? a : b;
  const ia = SYMBOL_FOLDER_LIST_PRIORITY.indexOf(a.folder);
  const ib = SYMBOL_FOLDER_LIST_PRIORITY.indexOf(b.folder);
  const pa = ia < 0 ? 999 : ia;
  const pb = ib < 0 ? 999 : ib;
  if (pa !== pb) return pa < pb ? a : b;
  return a.folder.localeCompare(b.folder) <= 0 ? a : b;
}

/**
 * 스타일 모달의 SYMBOL 판정과 동일: ExternalGraphic 또는 mark:url(심볼)이 있으면 true.
 * (목록 shp_type은 POINT만 두므로 파일 존재만으로는 보지 않음)
 */
function styleUsesExternalSymbol(styleName: string): boolean {
  const name = String(styleName ?? '').trim();
  if (!name) return false;
  try {
    const sldPath = path.join(getStylesDir(), `${name}.sld`);
    if (fs.existsSync(sldPath) && fs.statSync(sldPath).isFile()) {
      const sld = fs.readFileSync(sldPath, 'utf-8');
      if (/<(?:[\w]+:)?ExternalGraphic\b/i.test(sld)) return true;
      if (/xlink:href\s*=\s*["'][^"']*www\/symbol\//i.test(sld)) return true;
    }
  } catch {
    /* ignore */
  }
  try {
    const css = readCssSourceFile(name);
    if (css && /mark\s*:\s*url\s*\(/i.test(css)) return true;
  } catch {
    /* ignore */
  }
  return false;
}

/** www/symbol 파일 중, 스타일이 SYMBOL(심볼 URL)인 stem만. svg·우선 폴더 순. */
export async function listPublicSymbolStems() {
  const stems: Record<string, { folder: string; ext: 'svg' | 'png' }> = {};
  try {
    const root = getGeoServerSymbolRootDir();
    if (!fs.existsSync(root)) return { success: true as const, stems };
    for (const folderName of fs.readdirSync(root)) {
      if (folderName.toLowerCase() === 'history') continue;
      const dir = path.join(root, folderName);
      if (!fs.statSync(dir).isDirectory()) continue;
      for (const name of fs.readdirSync(dir)) {
        const matched = name.match(/^(.+)\.(svg|png)$/i);
        if (!matched) continue;
        const stem = matched[1].toLowerCase();
        // 모달 hasSymbol과 동일: 스타일에 심볼 URL이 있을 때만 목록 아이콘 후보
        if (!styleUsesExternalSymbol(stem)) continue;
        const next = {
          folder: folderName,
          ext: matched[2].toLowerCase() as 'svg' | 'png',
        };
        const cur = stems[stem];
        stems[stem] = cur ? preferSymbolStemEntry(cur, next) : next;
      }
    }
    return { success: true as const, stems };
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    return { success: false as const, error: msg, stems };
  }
}

/** GeoServer www/symbol에 파일이 있으면 상대 URL 반환. SVG 우선, water 폴더 우선. */
function resolveSymbolUrlForLayer(layerName: string): string | null {
  if (!layerName?.trim()) return null;
  const name = layerName.trim();
  const root = getGeoServerSymbolRootDir();
  if (!fs.existsSync(root)) return null;

  let best: { folder: string; ext: 'svg' | 'png' } | null = null;
  for (const folderName of fs.readdirSync(root)) {
    if (folderName.toLowerCase() === 'history') continue;
    const dir = path.join(root, folderName);
    if (!fs.statSync(dir).isDirectory()) continue;
    for (const ext of ['svg', 'png'] as const) {
      const filePath = path.join(dir, `${name}.${ext}`);
      if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) continue;
      const next = { folder: folderName, ext };
      best = best ? preferSymbolStemEntry(best, next) : next;
    }
  }
  if (!best) return null;
  return geoserverWwwSymbolUrl(best.folder, `${name}.${best.ext}`);
}

const SYMBOL_FOLDER_NAME_RE = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,31}$/;
const SYMBOL_MAX_BYTES = 1024 * 1024;

function getGeoServerSymbolRootDir(): string {
  const projectRoot = path.resolve(path.dirname(DEFINE_LAYER_TABLES_PATH), '..', '..', '..');
  return path.join(projectRoot, 'geoserver_modules', 'data_dir', 'www', 'symbol');
}

function geoserverSymbolFileUrl(folder: string, fileName: string): string {
  return geoserverWwwSymbolUrl(folder, fileName);
}

function assertSafeSymbolFolder(folder: string): string | null {
  const name = String(folder ?? '').trim();
  if (!SYMBOL_FOLDER_NAME_RE.test(name)) return null;
  if (name.toLowerCase() === 'history') return null;
  return name;
}

function symbolFileStamp(): string {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

/** 같은 레이어 현재 파일(svg/png)을 history 폴더로 옮긴다. keepPath는 그대로 둔다 */
function archiveSymbolFilesToHistory(destDir: string, stem: string, keepPath?: string): void {
  const historyDir = path.join(destDir, 'history');
  const stamp = symbolFileStamp();
  const keep = keepPath ? path.resolve(keepPath) : '';
  for (const ext of ['svg', 'png'] as const) {
    const src = path.join(destDir, `${stem}.${ext}`);
    if (!fs.existsSync(src) || !fs.statSync(src).isFile()) continue;
    if (keep && path.resolve(src) === keep) continue;
    fs.mkdirSync(historyDir, { recursive: true });
    let dest = path.join(historyDir, `${stem}_${stamp}.${ext}`);
    let n = 2;
    while (fs.existsSync(dest)) {
      dest = path.join(historyDir, `${stem}_${stamp}_${n}.${ext}`);
      n += 1;
    }
    fs.renameSync(src, dest);
  }
}

const SYMBOL_FILE_NAME_RE = /^[a-zA-Z0-9._-]+\.(svg|png)$/i;

function assertSafeSymbolFileName(fileName: string): { fileName: string; ext: 'svg' | 'png' } | null {
  const name = path.basename(String(fileName ?? '').trim());
  const m = name.match(SYMBOL_FILE_NAME_RE);
  if (!m) return null;
  return { fileName: name, ext: m[1].toLowerCase() as 'svg' | 'png' };
}

function writeCurrentSymbolFile(
  destDir: string,
  stem: string,
  ext: 'svg' | 'png',
  buf: Buffer,
  sourcePath?: string
): string {
  const fileName = `${stem}.${ext}`;
  const destPath = path.join(destDir, fileName);
  archiveSymbolFilesToHistory(destDir, stem, sourcePath);
  fs.writeFileSync(destPath, buf);
  return fileName;
}

/** GeoServer www/symbol 아래 1단계 폴더 목록 */
export async function listGeoServerSymbolFolders() {
  try {
    const root = getGeoServerSymbolRootDir();
    if (!fs.existsSync(root)) {
      fs.mkdirSync(root, { recursive: true });
      return { success: true as const, folders: [] as string[] };
    }
    const folders = fs
      .readdirSync(root, { withFileTypes: true })
      .filter((d) => d.isDirectory() && SYMBOL_FOLDER_NAME_RE.test(d.name) && d.name.toLowerCase() !== 'history')
      .map((d) => d.name)
      .sort((a, b) => a.localeCompare(b, 'ko'));
    return { success: true as const, folders };
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    return { success: false as const, error: msg, folders: [] as string[] };
  }
}

/** www/symbol 아래 폴더 생성 */
export async function createGeoServerSymbolFolder(params: { folder?: string } = {}) {
  const folder = assertSafeSymbolFolder(params.folder ?? '');
  if (!folder) {
    return { success: false as const, error: '폴더 이름은 영문·숫자·밑줄·하이픈만 쓸 수 있습니다.' };
  }
  try {
    const dir = path.join(getGeoServerSymbolRootDir(), folder);
    fs.mkdirSync(dir, { recursive: true });
    return { success: true as const, folder };
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    return { success: false as const, error: msg };
  }
}

/**
 * 선택한 폴더에 심볼 파일 저장. 파일명은 레이어명 + 확장자.
 * 같은 이름 이전 파일은 폴더 안 history로 옮긴 뒤 덮어쓴다.
 * GeoServer www/symbol/{folder}에만 저장한다.
 */
export async function uploadGeoServerSymbolFile(params: {
  folder?: string;
  layerName?: string;
  fileName?: string;
  mime?: string;
  base64?: string;
}) {
  const folder = assertSafeSymbolFolder(params.folder ?? '');
  if (!folder) {
    return { success: false as const, error: '폴더를 먼저 선택하거나 만드세요.' };
  }
  const layerName = String(params.layerName ?? '').trim();
  const srcName = String(params.fileName ?? '').trim();
  const extMatch = srcName.match(/\.(svg|png)$/i);
  const mime = String(params.mime ?? '').toLowerCase();
  const ext =
    extMatch?.[1]?.toLowerCase() ||
    (mime.includes('svg') ? 'svg' : mime.includes('png') ? 'png' : '');
  if (ext !== 'svg' && ext !== 'png') {
    return { success: false as const, error: 'svg 또는 png 파일만 올릴 수 있습니다.' };
  }
  const stem = (layerName || path.basename(srcName, path.extname(srcName))).replace(
    /[^a-zA-Z0-9._-]/g,
    '_'
  );
  if (!stem) {
    return { success: false as const, error: '레이어 이름이 필요합니다.' };
  }
  const b64 = String(params.base64 ?? '').replace(/^data:[^;]+;base64,/, '');
  if (!b64) {
    return { success: false as const, error: '파일 내용이 없습니다.' };
  }
  let buf: Buffer;
  try {
    buf = Buffer.from(b64, 'base64');
  } catch {
    return { success: false as const, error: '파일 내용을 읽을 수 없습니다.' };
  }
  if (buf.length === 0 || buf.length > SYMBOL_MAX_BYTES) {
    return { success: false as const, error: '파일 크기는 1MB 이하여야 합니다.' };
  }

  try {
    const destDir = path.join(getGeoServerSymbolRootDir(), folder);
    fs.mkdirSync(destDir, { recursive: true });
    const fileName = writeCurrentSymbolFile(destDir, stem, ext as 'svg' | 'png', buf);
    return {
      success: true as const,
      folder,
      fileName,
      symbolUrl: geoserverSymbolFileUrl(folder, fileName),
    };
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    return { success: false as const, error: msg };
  }
}

/** 선택한 폴더의 svg·png 목록 (history 제외) */
export async function listGeoServerSymbolFiles(params: { folder?: string } = {}) {
  const folder = assertSafeSymbolFolder(params.folder ?? '');
  if (!folder) {
    return { success: false as const, error: '폴더를 먼저 선택하세요.', files: [] as string[] };
  }
  try {
    const destDir = path.join(getGeoServerSymbolRootDir(), folder);
    if (!fs.existsSync(destDir)) {
      return { success: true as const, files: [] as string[] };
    }
    const files = fs
      .readdirSync(destDir, { withFileTypes: true })
      .filter((d) => d.isFile() && SYMBOL_FILE_NAME_RE.test(d.name))
      .map((d) => d.name)
      .sort((a, b) => a.localeCompare(b, 'ko'));
    return { success: true as const, files };
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    return { success: false as const, error: msg, files: [] as string[] };
  }
}

/**
 * 폴더에 있는 파일을 레이어 이름 현재 파일로 복사해 연결한다.
 * 이전 현재 파일은 history로 옮긴다. 원본 이름은 그대로 둔다.
 */
export async function linkGeoServerSymbolFile(params: {
  folder?: string;
  layerName?: string;
  fileName?: string;
}) {
  const folder = assertSafeSymbolFolder(params.folder ?? '');
  if (!folder) {
    return { success: false as const, error: '폴더를 먼저 선택하세요.' };
  }
  const parsed = assertSafeSymbolFileName(params.fileName ?? '');
  if (!parsed) {
    return { success: false as const, error: 'svg 또는 png 파일을 선택하세요.' };
  }
  const stem = String(params.layerName ?? '')
    .trim()
    .replace(/[^a-zA-Z0-9._-]/g, '_');
  if (!stem) {
    return { success: false as const, error: '레이어 이름이 필요합니다.' };
  }
  try {
    const destDir = path.join(getGeoServerSymbolRootDir(), folder);
    const srcPath = path.join(destDir, parsed.fileName);
    if (!fs.existsSync(srcPath) || !fs.statSync(srcPath).isFile()) {
      return { success: false as const, error: '선택한 파일이 폴더에 없습니다.' };
    }
    const buf = fs.readFileSync(srcPath);
    if (buf.length === 0 || buf.length > SYMBOL_MAX_BYTES) {
      return { success: false as const, error: '파일 크기는 1MB 이하여야 합니다.' };
    }
    const fileName = writeCurrentSymbolFile(destDir, stem, parsed.ext, buf, srcPath);
    return {
      success: true as const,
      folder,
      fileName,
      symbolUrl: geoserverSymbolFileUrl(folder, fileName),
    };
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    return { success: false as const, error: msg };
  }
}

/**
 * 데이터베이스 연결 테스트 및 정보 조회
 */
export async function testDatabaseConnection() {
  const results: any = {
    timestamp: new Date().toISOString(),
    connection: null,
    postgis: null,
    tables: null,
    functions: null,
    error: null,
  };

  try {
    // 1. 연결 테스트 및 PostgreSQL 버전 확인
    try {
      const connectionResult = await db.execute(
        sql`SELECT NOW() as current_time, version() as pg_version`
      );
      const row = connectionResult.rows[0] as any;
      results.connection = {
        success: true,
        currentTime: row.current_time,
        pgVersion: row.pg_version,
      };
    } catch (error: any) {
      results.connection = {
        success: false,
        error: error.message || 'Connection failed',
      };
      return results;
    }

    // 2. PostGIS 버전 확인
    try {
      const postgisResult = await db.execute(
        sql`SELECT PostGIS_version() as version`
      );
      const row = postgisResult.rows[0] as any;
      results.postgis = {
        available: true,
        version: row.version,
        enabled: true,
      };
    } catch (error: any) {
      results.postgis = {
        available: false,
        version: null,
        enabled: false,
        error: error.message || 'PostGIS check failed',
      };
    }

    // 3. 테이블 목록 조회
    try {
      const tablesResult = await db.execute(
        sql`
          SELECT 
            table_schema,
            table_name,
            table_type
          FROM information_schema.tables 
          WHERE table_schema = 'public' 
            AND table_type = 'BASE TABLE'
          ORDER BY table_schema, table_name
        `
      );
      results.tables = {
        success: true,
        count: tablesResult.rows.length,
        list: tablesResult.rows as Array<{
          table_schema: string;
          table_name: string;
          table_type: string;
        }>,
      };
    } catch (error: any) {
      results.tables = {
        success: false,
        error: error.message || 'Failed to get tables',
        details: error.stack || undefined,
      };
    }

    return results;
  } catch (error: any) {
    results.error = error.message || 'Unknown error occurred';
    return results;
  }
}

/**
 * GeoServer 연결 테스트 (GET 요청, 10초 타임아웃)
 * 기본 인증: admin / geoserver
 */
export async function testGeoServer(params: { url?: string; username?: string; password?: string }) {
  const username = params?.username?.trim() || 'admin';
  const password = params?.password?.trim() || 'geoserver';
  const auth = Buffer.from(`${username}:${password}`, 'utf8').toString('base64');

  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 10000);

    const baseUrl = resolveGeoServerFetchBase(params?.url);
    const versionUrl = `${baseUrl}/rest/about/version.json`;

    const res = await fetch(versionUrl, {
      method: 'GET',
      signal: controller.signal,
      headers: {
        Accept: 'application/json',
        Authorization: `Basic ${auth}`,
      },
    });

    clearTimeout(timeout);

    if (res.ok) {
      let version: string | null = null;
      try {
        const json = await res.json();
        version = json.resource?.GeoServer?.version ?? json.GeoServer?.version ?? null;
      } catch {
        // ignore parse error
      }
      return {
        success: true,
        status: res.status,
        statusText: res.statusText,
        contentType: res.headers.get('content-type') ?? undefined,
        version,
        error: undefined,
      };
    }

    return {
      success: false,
      status: res.status,
      statusText: res.statusText,
      contentType: res.headers.get('content-type') ?? undefined,
      version: null,
      error: `HTTP ${res.status} ${res.statusText}`,
    };
  } catch (error: any) {
    const message = error.name === 'AbortError' ? '요청 시간 초과 (10초)' : error.message || '연결 실패';
    return { success: false, error: message, status: null, statusText: '', version: null };
  }
}

function getDbConfig() {
  return {
    host: process.env.DATABASE_HOST || 'localhost',
    port: parseInt(process.env.DATABASE_PORT || '5432', 10),
    database: process.env.DATABASE_NAME || 'postgres',
    user: process.env.DATABASE_USER || 'postgres',
    password: process.env.DATABASE_PASSWORD || 'postgres',
    schema: 'public',
  };
}

const GEOSERVER_DEFAULT_URL = getGeoServerInternalBase();
const GEOSERVER_AUTH = Buffer.from('admin:geoserver', 'utf8').toString('base64');

/** 작업공간 ggnr의 namespace URI. workspace 생성 시 GeoServer가 부여하는 값과 동일 — PostGIS 저장소에도 명시해야 Web UI NamespacePanel이 정상 동작 */
const GEOSERVER_NAMESPACE_URI = 'http://ggnr';

/**
 * 이 프로젝트 관례 EPSG:5181 = Korea 2000 / Central Belt (false northing 500000).
 * 공식 EPSG:5181(Unified, FN 600000)과 다름. GeoServer user_projections 에도 동일 WKT를 둔다.
 */
const EPSG_5181_WKT =
  'PROJCS["Korea 2000 / Central Belt",GEOGCS["Korea 2000",DATUM["Geocentric_datum_of_Korea",SPHEROID["GRS 1980",6378137.0,298.257222101],TOWGS84[0,0,0,0,0,0,0]],PRIMEM["Greenwich",0.0],UNIT["degree",0.017453292519943295]],PROJECTION["Transverse_Mercator"],PARAMETER["latitude_of_origin",38.0],PARAMETER["central_meridian",127.0],PARAMETER["scale_factor",1.0],PARAMETER["false_easting",200000.0],PARAMETER["false_northing",500000.0],UNIT["metre",1.0],AUTHORITY["EPSG","5181"]]';

function geoServerUserProjectionsEpsgPath(): string {
  return path.join(process.cwd(), 'geoserver_modules', 'data_dir', 'user_projections', 'epsg.properties');
}

/**
 * data_dir/user_projections/epsg.properties 에 5181 정의가 없으면 추가.
 * GeoServer는 기동 시 이 파일을 읽으므로, 새로 쓴 뒤에는 지도서버 재시작이 필요하다.
 */
export function ensureGeoServerEpsg5181Properties(): { path: string; written: boolean } {
  const fp = geoServerUserProjectionsEpsgPath();
  fs.mkdirSync(path.dirname(fp), { recursive: true });
  let existing = '';
  try {
    existing = fs.readFileSync(fp, 'utf8');
  } catch {
    existing = '';
  }
  if (/(^|[\r\n])\s*5181\s*=/.test(existing)) {
    return { path: fp, written: false };
  }
  const header =
    '# Custom EPSG overrides. Restart GeoServer after edit.\n' +
    '# 5181 = Korea 2000 / Central Belt (FN 500000) — project convention.\n';
  const line = `5181=${EPSG_5181_WKT}\n`;
  const next = existing.trim() ? `${existing.replace(/\s*$/, '')}\n${line}` : `${header}${line}`;
  fs.writeFileSync(fp, next, 'utf8');
  return { path: fp, written: true };
}

type GeoServerBbox = {
  minx: number;
  maxx: number;
  miny: number;
  maxy: number;
  crs: string;
};

/** 테이블에 저장된 좌표계. 데이터조회·지도 서버가 올린 좌표대로 읽게 한다. */
async function resolveStoredLayerSrid(schema: string, table: string): Promise<number> {
  const sch = String(schema).replace(/'/g, "''");
  const tbl = String(table).replace(/'/g, "''");
  try {
    const gcRes = await db.execute(
      sql.raw(
        `SELECT f_geometry_column AS name, srid FROM geometry_columns
         WHERE f_table_schema = '${sch}' AND lower(f_table_name) = lower('${tbl}')
         LIMIT 1`
      )
    );
    const gcRow = gcRes.rows?.[0] as { name?: string; srid?: number } | undefined;
    const catalog = gcRow?.srid;
    const declared = readLayerSrid(table, catalog);
    if (Number(catalog) > 0 || isSpfGeomRelation(table)) return declared;
    const geomCol = String(gcRow?.name ?? 'geom').replace(/"/g, '');
    const safeSch = String(schema).replace(/"/g, '""');
    const safeTbl = String(table).replace(/"/g, '""');
    const probe = await db.execute(
      sql.raw(
        `SELECT ST_SRID("${geomCol}")::int AS s FROM "${safeSch}"."${safeTbl}"
         WHERE "${geomCol}" IS NOT NULL LIMIT 1`
      )
    );
    return readLayerSrid(table, (probe.rows?.[0] as { s?: number } | undefined)?.s);
  } catch {
    return readLayerSrid(table, PROJECT_LAYER_SRID);
  }
}

async function loadLayerBboxesForPublish(
  schema: string,
  table: string,
  srid: number
): Promise<{ native: GeoServerBbox; latLon: GeoServerBbox } | null> {
  const sch = String(schema).replace(/"/g, '""');
  const tbl = String(table).replace(/"/g, '""');
  const geomSql = isSpfGeomRelation(table) ? `ST_SetSRID(geom, ${srid})` : 'geom';
  try {
    const res = await db.execute(
      sql.raw(`
        SELECT
          ST_XMin(ext) AS xmin, ST_YMin(ext) AS ymin, ST_XMax(ext) AS xmax, ST_YMax(ext) AS ymax,
          ST_XMin(llext) AS ll_xmin, ST_YMin(llext) AS ll_ymin,
          ST_XMax(llext) AS ll_xmax, ST_YMax(llext) AS ll_ymax
        FROM (
          SELECT
            ST_Extent(${geomSql}) AS ext,
            ST_Extent(ST_Transform(${geomSql}, 4326)) AS llext
          FROM "${sch}"."${tbl}"
          WHERE geom IS NOT NULL
        ) s
      `)
    );
    const row = (res.rows as Array<Record<string, unknown>>)[0];
    if (!row || row.xmin == null || row.ll_xmin == null) return null;
    const n = (v: unknown) => Number(v);
    if (![row.xmin, row.ymin, row.xmax, row.ymax, row.ll_xmin, row.ll_ymin, row.ll_xmax, row.ll_ymax].every((v) => Number.isFinite(n(v)))) {
      return null;
    }
    return {
      native: {
        minx: n(row.xmin),
        miny: n(row.ymin),
        maxx: n(row.xmax),
        maxy: n(row.ymax),
        crs: `EPSG:${srid}`,
      },
      latLon: {
        minx: n(row.ll_xmin),
        miny: n(row.ll_ymin),
        maxx: n(row.ll_xmax),
        maxy: n(row.ll_ymax),
        crs: 'EPSG:4326',
      },
    };
  } catch {
    return null;
  }
}

function buildFeatureTypePublishBody(params: {
  name: string;
  nativeName: string;
  srid: number;
  cqlFilter?: string;
  bboxes?: { native: GeoServerBbox; latLon: GeoServerBbox } | null;
}) {
  const srid = params.srid > 0 ? params.srid : PROJECT_LAYER_SRID;
  return {
    featureType: {
      name: params.name,
      nativeName: params.nativeName,
      enabled: true,
      srs: `EPSG:${srid}`,
      ...(srid === PROJECT_LAYER_SRID ? { nativeCRS: EPSG_5181_WKT } : {}),
      projectionPolicy: 'FORCE_DECLARED',
      ...(params.bboxes
        ? {
            nativeBoundingBox: params.bboxes.native,
            latLonBoundingBox: params.bboxes.latLon,
          }
        : {}),
      ...(params.cqlFilter ? { cqlFilter: params.cqlFilter } : {}),
    },
  };
}

/**
 * 이미 올라간 지도 레이어의 선언 좌표계를 테이블 저장 좌표계에 맞춘다.
 * 5181이 아닌 레이어만 고쳐, 기동 때 전체 레이어를 다시 쓰지 않는다.
 */
export async function syncPublishedLayerSrsFromStored(params?: {
  url?: string;
  workspace?: string;
}): Promise<{ updated: string[]; skipped: number; errors: string[] }> {
  const updated: string[] = [];
  const errors: string[] = [];
  let skipped = 0;
  const baseUrl = resolveGeoServerFetchBase(params?.url);
  const workspace = params?.workspace?.trim() || 'ggnr';
  if (!baseUrl) return { updated, skipped, errors: ['GeoServer URL 없음'] };

  let rows: Array<{ schema: string; table: string; srid: number }> = [];
  try {
    const res = await db.execute(
      sql.raw(
        `SELECT f_table_schema AS schema, f_table_name AS table, srid
         FROM geometry_columns
         WHERE f_table_schema IN ('layer', 'public_layer')`
      )
    );
    rows = ((res.rows ?? []) as Array<{ schema?: string; table?: string; srid?: number }>).map((r) => ({
      schema: String(r.schema ?? ''),
      table: String(r.table ?? ''),
      srid: readLayerSrid(String(r.table ?? ''), r.srid),
    }));
  } catch (e: unknown) {
    return { updated, skipped, errors: [e instanceof Error ? e.message : String(e)] };
  }

  const targets = rows.filter((r) => r.table && (r.srid !== PROJECT_LAYER_SRID || isSpfGeomRelation(r.table)));
  for (const row of targets) {
    const datastore = row.schema === 'public_layer' ? 'postgres_public_layer' : 'postgres_layer';
    const layerName = row.table.replace(/_latest$/i, '');
    try {
      const getRes = await geoserverFetch(
        baseUrl,
        `/rest/workspaces/${workspace}/datastores/${datastore}/featuretypes/${encodeURIComponent(layerName)}.json`,
        { accept: 'application/json' }
      );
      if (getRes.status === 404) {
        skipped += 1;
        continue;
      }
      if (!getRes.ok) {
        errors.push(`${layerName}: 조회 ${getRes.status}`);
        continue;
      }
      const json = (await getRes.json()) as { featureType?: Record<string, unknown> };
      const ft = json.featureType;
      if (!ft) {
        errors.push(`${layerName}: featureType 없음`);
        continue;
      }
      const want = `EPSG:${row.srid}`;
      if (String(ft.srs ?? '') === want) {
        skipped += 1;
        continue;
      }
      ft.srs = want;
      ft.projectionPolicy = 'FORCE_DECLARED';
      if (row.srid === PROJECT_LAYER_SRID) ft.nativeCRS = EPSG_5181_WKT;
      else delete ft.nativeCRS;
      const putRes = await geoserverFetch(
        baseUrl,
        `/rest/workspaces/${workspace}/datastores/${datastore}/featuretypes/${encodeURIComponent(layerName)}.json?recalculate=nativebbox,latlonbbox`,
        {
          method: 'PUT',
          body: JSON.stringify({ featureType: ft }),
          contentType: 'application/json',
        }
      );
      if (!putRes.ok) {
        const text = await putRes.text();
        errors.push(`${layerName}: ${putRes.status} ${text.slice(0, 160)}`);
        continue;
      }
      updated.push(`${layerName}:${want}`);
    } catch (e: unknown) {
      errors.push(`${layerName}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  return { updated, skipped, errors };
}

function featureTypeCreateErrorMessage(status: number, text: string): string {
  const body = String(text ?? '').trim();
  const srsMissing =
    /mis-configured/i.test(body) ||
    /NoSuchAuthorityCodeException/i.test(body) ||
    /No code ["']?EPSG:5181/i.test(body);
  if (srsMissing) {
    return (
      `FeatureType 생성 실패: ${status} EPSG:5181 좌표계를 지도서버가 모릅니다. ` +
      `geoserver_modules/data_dir/user_projections/epsg.properties 를 확인한 뒤 지도서버를 재시작하고 다시 발행하세요.` +
      (body ? ` (${body.slice(0, 240)})` : '')
    );
  }
  return `FeatureType 생성 실패: ${status} ${body}`;
}

/** PostGIS 데이터 스토어 REST body 공통 생성. host/port/database/user/passwd(동적, env) + namespace/dbtype 등 PostGIS 고정 파라미터(정적) 포함 */
function buildPostgisDataStoreBody(
  name: string,
  schema: string,
  db: { host: string | number; port: string | number; database: string; user: string; password: string }
) {
  return {
    dataStore: {
      name,
      type: 'PostGIS',
      enabled: true,
      connectionParameters: {
        entry: [
          { '@key': 'host', $: String(db.host) },
          { '@key': 'port', $: String(db.port) },
          { '@key': 'database', $: db.database },
          { '@key': 'schema', $: schema },
          { '@key': 'user', $: db.user },
          { '@key': 'passwd', $: db.password },
          { '@key': 'dbtype', $: 'postgis' },
          { '@key': 'namespace', $: GEOSERVER_NAMESPACE_URI },
          { '@key': 'Loose bbox', $: 'true' },
          { '@key': 'Estimated extends', $: 'false' },
          { '@key': 'validate connections', $: 'true' },
          { '@key': 'preparedStatements', $: 'false' },
        ],
      },
    },
  };
}

async function geoserverFetch(
  baseUrl: string,
  path: string,
  options: { method?: string; body?: string; contentType?: string; accept?: string } = {}
) {
  const url = `${baseUrl.replace(/\/$/, '')}${path}`;
  const headers: Record<string, string> = {
    Accept: options.accept ?? 'application/json',
    Authorization: `Basic ${GEOSERVER_AUTH}`,
  };
  if (options.body !== undefined) {
    headers['Content-Type'] = options.contentType ?? 'application/json';
  }
  const res = await fetch(url, {
    method: options.method || 'GET',
    headers,
    body: options.body,
  });
  return res;
}

/**
 * 데이터 스토어·스키마 캐시만 비운다 (설정·스타일은 건드리지 않음).
 * 원본 테이블을 drop 후 다시 만든 뒤, 그 테이블을 원본으로 쓰는 레이어들이
 * 예전 칼럼 정보를 들고 있지 않게 하려고 호출.
 */
export async function resetGeoServerCaches(params: { url?: string } = {}) {
  const baseUrl = resolveGeoServerFetchBase(params?.url);
  try {
    const res = await geoserverFetch(baseUrl, '/rest/reset', { method: 'POST' });
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      return { success: false as const, error: `캐시 초기화 실패: ${res.status} ${text}` };
    }
    return { success: true as const };
  } catch (e: unknown) {
    return { success: false as const, error: e instanceof Error ? e.message : String(e) };
  }
}

/**
 * FeatureType CQL 필터 설정.
 * 전체 GET+PUT 대신 cqlFilter만 부분 갱신 — Windows에서 FeatureType 디렉터리 move/AccessDenied 회피.
 */
async function setFeatureTypeCqlFilter(
  baseUrl: string,
  workspace: string,
  datastoreName: string,
  featureTypeName: string,
  cqlFilter: string
): Promise<{ success: true } | { success: false; error: string }> {
  const path = `/rest/workspaces/${workspace}/datastores/${datastoreName}/featuretypes/${encodeURIComponent(featureTypeName)}`;
  const escaped = cqlFilter
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
  const xml = `<featureType><cqlFilter>${escaped}</cqlFilter></featureType>`;

  const xmlRes = await geoserverFetch(baseUrl, path, {
    method: 'PUT',
    body: xml,
    contentType: 'application/xml',
  });
  if (xmlRes.ok) return { success: true };

  const jsonRes = await geoserverFetch(baseUrl, path, {
    method: 'PUT',
    body: JSON.stringify({ featureType: { cqlFilter } }),
  });
  if (jsonRes.ok) return { success: true };

  const xmlText = await xmlRes.text().catch(() => '');
  const jsonText = await jsonRes.text().catch(() => '');
  return {
    success: false,
    error: `FeatureType CQL 적용 실패: xml=${xmlRes.status} ${xmlText}; json=${jsonRes.status} ${jsonText}`,
  };
}

/** FeatureType이 어느 저장소에 있는지 확인 (layer / public_layer) */
async function findFeatureTypeDatastore(
  baseUrl: string,
  workspace: string,
  featureTypeName: string,
  preferredDatastore?: string
): Promise<string | null> {
  const candidates = preferredDatastore
    ? [preferredDatastore, ...['postgres_layer', 'postgres_public_layer'].filter((d) => d !== preferredDatastore)]
    : ['postgres_public_layer', 'postgres_layer'];
  for (const ds of candidates) {
    const res = await geoserverFetch(
      baseUrl,
      `/rest/workspaces/${workspace}/datastores/${ds}/featuretypes/${encodeURIComponent(featureTypeName)}.json`
    );
    if (res.ok) return ds;
  }
  return null;
}

/** 기존 FeatureType이 바라보는 원본 테이블명 */
async function getFeatureTypeNativeName(
  baseUrl: string,
  workspace: string,
  datastoreName: string,
  featureTypeName: string
): Promise<string | null> {
  const res = await geoserverFetch(
    baseUrl,
    `/rest/workspaces/${workspace}/datastores/${datastoreName}/featuretypes/${encodeURIComponent(featureTypeName)}.json`
  );
  if (!res.ok) return null;
  const data = await res.json().catch(() => null);
  const native = data?.featureType?.nativeName ?? data?.nativeName;
  const name = String(native ?? '').trim();
  return name || null;
}

/** 레이어에 지정된 기본 스타일명 (재생성 전 보관용) */
async function getLayerDefaultStyleName(
  baseUrl: string,
  workspace: string,
  layerName: string
): Promise<string | null> {
  const res = await geoserverFetch(
    baseUrl,
    `/rest/workspaces/${workspace}/layers/${encodeURIComponent(layerName)}.json`
  );
  if (!res.ok) return null;
  const data = await res.json().catch(() => null);
  const styleName = data?.layer?.defaultStyle?.name ?? data?.defaultStyle?.name;
  const name = String(styleName ?? '').trim();
  return name || null;
}

/**
 * GeoServer DB 연결 설정 (workspace + PostGIS 데이터 스토어 생성)
 */
export async function setupGeoServerDb(params: {
  url?: string;
  workspace?: string;
  datastoreName?: string;
} = {}) {
  const baseUrl = resolveGeoServerFetchBase(params?.url);
  const workspace = params?.workspace?.trim() || 'ggnr';
  const db = getDbConfig();
  const targets = [
    { name: 'postgres_layer', schema: 'layer' },
    { name: 'postgres_public_layer', schema: 'public_layer' },
  ] as const;

  try {
    // 앱 필수 테이블(도로점용·공통점용 9·점사용료 3·차세대 연계·메모·영상 등) 선확보
    let layerAppTables:
      | { created: string[]; moved: string[]; existed: string[]; errors: string[] }
      | undefined;
    try {
      const { ensureLayerAppTables } = await import('@/service/ensureLayerAppTables');
      layerAppTables = await ensureLayerAppTables();
    } catch (e: unknown) {
      layerAppTables = {
        created: [],
        moved: [],
        existed: [],
        errors: [e instanceof Error ? e.message : String(e)],
      };
    }

    const wsRes = await geoserverFetch(baseUrl, `/rest/workspaces/${workspace}.json`);
    if (!wsRes.ok && wsRes.status !== 404) {
      const text = await wsRes.text();
      return { success: false, error: `Workspace 조회 실패: ${wsRes.status} ${text}` };
    }
    if (wsRes.status === 404) {
      const createRes = await geoserverFetch(baseUrl, '/rest/workspaces', {
        method: 'POST',
        body: JSON.stringify({ workspace: { name: workspace } }),
      });
      if (!createRes.ok) {
        const text = await createRes.text();
        return { success: false, error: `Workspace 생성 실패: ${createRes.status} ${text}` };
      }
    }

    const datastores: Array<{ name: string; schema: string; status: 'created' | 'exists' | 'updated' }> = [];

    const buildDataStoreBody = (name: string, schema: string) => buildPostgisDataStoreBody(name, schema, db);

    for (const target of targets) {
      const dsGetRes = await geoserverFetch(
        baseUrl,
        `/rest/workspaces/${workspace}/datastores/${target.name}.json`
      );
      if (dsGetRes.ok) {
        // 저장소가 이미 있으면 현재 프로젝트 env DB로 연결 정보 갱신 (run dev 시 접속 DB에 맞게 필드 반영)
        const putBody = buildDataStoreBody(target.name, target.schema);
        const dsPutRes = await geoserverFetch(
          baseUrl,
          `/rest/workspaces/${workspace}/datastores/${target.name}.json`,
          { method: 'PUT', body: JSON.stringify(putBody) }
        );
        if (dsPutRes.ok) {
          datastores.push({ name: target.name, schema: target.schema, status: 'updated' });
        } else {
          datastores.push({ name: target.name, schema: target.schema, status: 'exists' });
        }
        continue;
      }
      if (dsGetRes.status !== 404) {
        const text = await dsGetRes.text();
        return { success: false, error: `데이터 스토어 조회 실패(${target.name}): ${dsGetRes.status} ${text}` };
      }

      const dataStoreBody = buildDataStoreBody(target.name, target.schema);
      const dsRes = await geoserverFetch(
        baseUrl,
        `/rest/workspaces/${workspace}/datastores.json`,
        { method: 'POST', body: JSON.stringify(dataStoreBody) }
      );
      if (!dsRes.ok) {
        const text = await dsRes.text();
        return { success: false, error: `데이터 스토어 생성 실패(${target.name}): ${dsRes.status} ${text}` };
      }
      datastores.push({ name: target.name, schema: target.schema, status: 'created' });
    }

    // elevation 등고선 CSS를 data_dir·GeoServer에 동기화 (실패해도 DB 설정 성공은 유지)
    let elevationStyle: { success: boolean; error?: string } | undefined;
    try {
      elevationStyle = await applyElevationContourStyle({ url: baseUrl, workspace });
    } catch (e: unknown) {
      elevationStyle = {
        success: false,
        error: e instanceof Error ? e.message : String(e),
      };
    }

    return {
      success: true,
      workspace,
      datastoreName: targets.map((t) => t.name).join(','),
      datastores,
      elevationStyle,
      layerAppTables,
    };
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    return { success: false, error: msg };
  }
}

/**
 * GeoServer DB 연결 확인 (데이터 스토어 조회 + feature types 목록)
 */
export async function verifyGeoServerDbConnection(params: {
  url?: string;
  workspace?: string;
  datastoreName?: string;
} = {}) {
  const baseUrl = resolveGeoServerFetchBase(params?.url);
  const workspace = params?.workspace?.trim() || 'ggnr';
  const targets = [
    { name: 'postgres_layer', schema: 'layer' },
    { name: 'postgres_public_layer', schema: 'public_layer' },
  ] as const;

  try {
    const featureTypes: Array<{ name?: string; datastoreName: string }> = [];
    const datastores: Array<{ name: string; schema: string; ok: boolean; error?: string }> = [];
    const errors: string[] = [];

    for (const target of targets) {
      const dsRes = await geoserverFetch(
        baseUrl,
        `/rest/workspaces/${workspace}/datastores/${target.name}.json`
      );
      if (!dsRes.ok) {
        const text = await dsRes.text();
        const err = `데이터 스토어 조회 실패(${target.name}): ${dsRes.status} ${text}`;
        datastores.push({ name: target.name, schema: target.schema, ok: false, error: err });
        errors.push(err);
        continue;
      }

      datastores.push({ name: target.name, schema: target.schema, ok: true });

      const ftRes = await geoserverFetch(
        baseUrl,
        `/rest/workspaces/${workspace}/datastores/${target.name}/featuretypes.json`
      );
      if (!ftRes.ok) {
        const text = await ftRes.text();
        errors.push(`Feature types 조회 실패(${target.name}): ${ftRes.status} ${text}`);
        continue;
      }
      const ftData = await ftRes.json();
      const raw = ftData?.featureTypes?.featureType ?? ftData?.featureTypes;
      const arr = Array.isArray(raw) ? raw : raw ? [raw] : [];
      for (const item of arr) {
        featureTypes.push({
          datastoreName: target.name,
          ...(typeof item === 'object' && item ? (item as Record<string, unknown>) : { name: String(item) }),
        });
      }
    }

    return {
      success: errors.length === 0,
      datastores,
      featureTypes,
      error: errors.length ? errors.join(' | ') : undefined,
    };
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    return { success: false, error: msg };
  }
}

/**
 * GeoServer에 생성된 레이어 목록 조회 (REST API)
 */
export async function getGeoServerLayerList(params: {
  url?: string;
  workspace?: string;
} = {}) {
  const baseUrl = resolveGeoServerFetchBase(params?.url);
  const workspace = params?.workspace?.trim() || 'ggnr';

  try {
    const res = await geoserverFetch(
      baseUrl,
      `/rest/workspaces/${workspace}/layers.json`
    );
    if (!res.ok) {
      const text = await res.text();
      return { success: false, error: `레이어 조회 실패: ${res.status} ${text}`, layers: [] };
    }
    const data = await res.json();
    const raw = data?.layers?.layer ?? data?.layers ?? [];
    const layers = Array.isArray(raw) ? raw : raw ? [raw] : [];
    const names = layers.map((l: { name?: string }) => l?.name ?? String(l));
    return { success: true, layers: names };
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    return { success: false, error: msg, layers: [] };
  }
}

/** 백업 테이블명 예: roadUseLedger_BAK20260423 (`_BAK` + 선택 숫자로 끝남, 대소문자 무시) */
const LAYER_BACKUP_TABLE_NAME_RE = /_bak\d*$/i;
/** 레이어비교·SHP 정합성·스키마 재생성 임시 테이블 — 목록에서 제외 */
const LAYER_TEMP_TABLE_NAME_RE = /^_(cmp_|sync_|rctmp_)/i;

/**
 * layer, public_layer 스키마의 geometry 테이블 목록 조회
 * 백업용 `…_BAK`, `…_BAK20260423` 형태 테이블은 레이어 목록·발행 UI에서 제외
 * includeAttributeTables=true 이면 geometry 없는 BASE TABLE도 geometryColumn=null 로 포함
 * (데이터조회·레이어관리용. GeoServer 발행 등 기본 호출은 geom만)
 */
export async function getLayerTableList(params?: { includeAttributeTables?: boolean }) {
  try {
    const result = await db.execute(
      sql`
        SELECT f_table_schema, f_table_name, f_geometry_column
        FROM geometry_columns
        WHERE f_table_schema IN ('layer', 'public_layer')
        ORDER BY f_table_schema, f_table_name
      `
    );
    const tables = (result.rows as Array<{
      f_table_schema: string;
      f_table_name: string;
      f_geometry_column: string | null;
    }>)
      .map((r) => ({
        schema: r.f_table_schema,
        table: r.f_table_name,
        geometryColumn: r.f_geometry_column,
      }))
      .filter(
        (r) =>
          !LAYER_BACKUP_TABLE_NAME_RE.test(String(r.table ?? '')) &&
          !LAYER_TEMP_TABLE_NAME_RE.test(String(r.table ?? ''))
      );

    if (params?.includeAttributeTables) {
      const geomKeys = new Set(
        tables.map((t) => `${String(t.schema).toLowerCase()}:${String(t.table).toLowerCase()}`)
      );
      const attrResult = await db.execute(
        sql`
          SELECT table_schema AS f_table_schema, table_name AS f_table_name
          FROM information_schema.tables
          WHERE table_schema IN ('layer', 'public_layer')
            AND table_type = 'BASE TABLE'
          ORDER BY table_schema, table_name
        `
      );
      for (const r of attrResult.rows as Array<{
        f_table_schema: string;
        f_table_name: string;
      }>) {
        const schema = r.f_table_schema;
        const table = r.f_table_name;
        if (LAYER_BACKUP_TABLE_NAME_RE.test(String(table ?? ''))) continue;
        if (LAYER_TEMP_TABLE_NAME_RE.test(String(table ?? ''))) continue;
        const key = `${String(schema).toLowerCase()}:${String(table).toLowerCase()}`;
        if (geomKeys.has(key)) continue;
        geomKeys.add(key);
        tables.push({ schema, table, geometryColumn: null });
      }
      tables.sort((a, b) => {
        const s = String(a.schema).localeCompare(String(b.schema));
        return s !== 0 ? s : String(a.table).localeCompare(String(b.table));
      });
    }

    return { success: true, tables };
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    return { success: false, error: msg, tables: [] };
  }
}

/** layer / public_layer 스키마에서 테이블 행 수 조회 (정의 스키마 우선) */
export async function getLayerTableRowCount(params: {
  tableName: string;
}): Promise<{ success: boolean; count: number; error?: string }> {
  const name = params?.tableName?.trim();
  if (!name) return { success: false, count: 0, error: 'tableName이 필요합니다.' };

  let preferred: 'layer' | 'public_layer' = 'layer';
  try {
    const defineRes = await getDefineLayerTables();
    if (defineRes.success && Array.isArray(defineRes.tables)) {
      const row = defineRes.tables.find(
        (r) =>
          String((r as Record<string, unknown>).define_table_name ?? '').trim().toLowerCase() ===
          name.toLowerCase()
      );
      if (row && String((row as Record<string, unknown>).define_table_schema ?? '').trim() === 'public_layer') {
        preferred = 'public_layer';
      }
    }
  } catch { /* ignore */ }

  const { resolveLayerPhysicalRelName } = await import('./standardService');
  const trySchemas: Array<'layer' | 'public_layer'> =
    preferred === 'layer' ? ['layer', 'public_layer'] : ['public_layer', 'layer'];

  for (const schema of trySchemas) {
    const physical = await resolveLayerPhysicalRelName(schema, name);
    if (!physical) continue;
    const safeSchema = schema.replace(/"/g, '');
    const safeTable = physical.replace(/"/g, '');
    try {
      const result = await db.execute(
        sql.raw(`SELECT count(*)::int AS cnt FROM "${safeSchema}"."${safeTable}"`)
      );
      const cnt = (result.rows as Array<{ cnt: number }>)[0]?.cnt ?? 0;
      return { success: true, count: cnt };
    } catch {
      /* 다음 스키마 시도 */
    }
  }

  return { success: false, count: 0, error: `테이블을 찾을 수 없습니다: ${name}` };
}

/** layer / public_layer 스키마 테이블별 지오메트리 타입 */
export async function getLayerTableGeometryTypes(params?: {
  schema?: 'layer' | 'public_layer';
}): Promise<{
  success: boolean;
  types: Record<string, 'POINT' | 'LINE' | 'POLYGON'>;
  error?: string;
}> {
  const schema = params?.schema === 'public_layer' ? 'public_layer' : 'layer';
  try {
    const result = await db.execute(
      sql.raw(
        `SELECT f_table_name, type FROM geometry_columns WHERE f_table_schema = '${schema.replace(/'/g, "''")}'`
      )
    );
    const types: Record<string, 'POINT' | 'LINE' | 'POLYGON'> = {};
    for (const row of (result.rows as Array<{ f_table_name: string; type: string | number }>) ?? []) {
      const raw = row.type;
      const t = typeof raw === 'number'
        ? String(raw) // OGC: 1=Point,2=LineString,3=Polygon,4=MultiPoint,5=MultiLineString,6=MultiPolygon
        : String(raw ?? '').toUpperCase().replace(/^ST_/, '');
      if (typeof raw === 'number') {
        if (raw === 1 || raw === 4) types[row.f_table_name] = 'POINT';
        else if (raw === 2 || raw === 5) types[row.f_table_name] = 'LINE';
        else if (raw === 3 || raw === 6) types[row.f_table_name] = 'POLYGON';
      } else {
        if (/POINT|MULTIPOINT/.test(t)) types[row.f_table_name] = 'POINT';
        else if (/LINESTRING|MULTILINESTRING|LINE/.test(t)) types[row.f_table_name] = 'LINE';
        else if (/POLYGON|MULTIPOLYGON/.test(t)) types[row.f_table_name] = 'POLYGON';
      }
    }
    return { success: true, types };
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    return { success: false, types: {}, error: msg };
  }
}

/**
 * GeoServer 레이어 생성
 * - 기준: tables.json(defineLayer)
 * - 생성할 레이어 목록은 tables.json(defineLayer)만 참조. DB 테이블 목록은 원본 테이블 존재·스키마 확인용.
 * - 일반 레이어: define_table_name == nativeName
 * - 분할 레이어: define_table_parents_layer + define_table_div_query 사용
 */
export async function createGeoServerLayers(params: {
  url?: string;
  workspace?: string;
} = {}) {
  const baseUrl = resolveGeoServerFetchBase(params?.url);
  const workspace = params?.workspace?.trim() || 'ggnr';

  try {
    const defineRes = await getDefineLayerTables();
    if (!defineRes.success || !defineRes.tables?.length) {
      return {
        success: false,
        error: defineRes.error ?? 'defineLayer 테이블이 없습니다.',
        created: [],
        failed: [],
      };
    }

    const dbTableMap = new Map<string, { schema: string; table: string }>();
    const listRes = await getLayerTableList();
    if (listRes.success && Array.isArray(listRes.tables)) {
      for (const t of listRes.tables) {
        if (t.schema !== 'layer' && t.schema !== 'public_layer') continue;
        if (!dbTableMap.has(t.table) || t.schema === 'layer') {
          dbTableMap.set(t.table, { schema: t.schema, table: t.table });
        }
      }
    }

    const dbConfig = getDbConfig();
    const created: Array<{ schema: string; table: string }> = [];
    const failed: Array<{ schema: string; table: string; error: string }> = [];
    const checkedDatastores = new Set<string>();

    const ensureDatastore = async (schema: string, datastoreName: string) => {
      if (checkedDatastores.has(datastoreName)) return { success: true as const };

      const dsRes = await geoserverFetch(
        baseUrl,
        `/rest/workspaces/${workspace}/datastores/${datastoreName}.json`
      );
      if (!dsRes.ok && dsRes.status === 404) {
        const dsBody = buildPostgisDataStoreBody(datastoreName, schema, dbConfig);
        const createDsRes = await geoserverFetch(
          baseUrl,
          `/rest/workspaces/${workspace}/datastores.json`,
          { method: 'POST', body: JSON.stringify(dsBody) }
        );
        if (!createDsRes.ok) {
          const text = await createDsRes.text();
          return { success: false as const, error: `데이터 스토어 생성 실패: ${text}` };
        }
      } else if (!dsRes.ok) {
        return { success: false as const, error: `데이터 스토어 조회 실패: ${dsRes.status}` };
      }

      checkedDatastores.add(datastoreName);
      return { success: true as const };
    };

    for (const row of defineRes.tables) {
      const defineLayerName = String(row.define_table_name ?? '').trim();
      if (!defineLayerName) continue;
      const publishName = defineLayerName.toLowerCase();

      const parentLayer = String(row.define_table_parents_layer ?? '').trim();
      const divQuery = String(row.define_table_div_query ?? '').trim();
      const isSplitLayer = !!parentLayer && !!divQuery;
      const sourceTableName = isSplitLayer ? parentLayer : defineLayerName;
      const sourceTable = resolveDbTableCaseInsensitive(dbTableMap, sourceTableName);

      if (!sourceTable) {
        failed.push({
          schema: isSplitLayer ? parentLayer : '(unknown)',
          table: defineLayerName,
          error: `원본 테이블 없음: ${sourceTableName}`,
        });
        continue;
      }

      const datastoreName =
        sourceTable.schema === 'layer'
          ? 'postgres_layer'
          : sourceTable.schema === 'public_layer'
            ? 'postgres_public_layer'
            : '';
      if (!datastoreName) {
        failed.push({
          schema: sourceTable.schema,
          table: defineLayerName,
          error: `지원하지 않는 스키마: ${sourceTable.schema}`,
        });
        continue;
      }
      const dsOk = await ensureDatastore(sourceTable.schema, datastoreName);
      if (!dsOk.success) {
        failed.push({ schema: sourceTable.schema, table: defineLayerName, error: dsOk.error });
        continue;
      }

      ensureGeoServerEpsg5181Properties();
      const publishSrid = await resolveStoredLayerSrid(sourceTable.schema, sourceTable.table);
      const bboxes = await loadLayerBboxesForPublish(sourceTable.schema, sourceTable.table, publishSrid);
      const ftBody = buildFeatureTypePublishBody({
        name: publishName,
        nativeName: sourceTable.table,
        srid: publishSrid,
        cqlFilter: divQuery || undefined,
        bboxes,
      });

      const ftRes = await geoserverFetch(
        baseUrl,
        `/rest/workspaces/${workspace}/datastores/${datastoreName}/featuretypes.json`,
        { method: 'POST', body: JSON.stringify(ftBody) }
      );

      // 이미 있는 레이어는 POST가 409로 끝나 원본 테이블 변경이 반영되지 않는다.
      // 정의의 원본 테이블·저장소가 달라졌으면 스타일을 보관한 뒤 삭제·재생성한다.
      if (ftRes.status === 409) {
        const existingDatastore = await findFeatureTypeDatastore(
          baseUrl,
          workspace,
          publishName,
          datastoreName
        );
        const existingNative = existingDatastore
          ? await getFeatureTypeNativeName(baseUrl, workspace, existingDatastore, publishName)
          : null;
        const nativeChanged =
          !!existingNative && existingNative.toLowerCase() !== sourceTable.table.toLowerCase();
        const datastoreChanged = !!existingDatastore && existingDatastore !== datastoreName;

        if (nativeChanged || datastoreChanged) {
          const keptStyle = await getLayerDefaultStyleName(baseUrl, workspace, publishName);
          const recreated = await createOrUpdateGeoServerLayer({
            layerName: publishName,
            url: baseUrl,
            workspace,
          });
          if (!recreated.success) {
            failed.push({
              schema: sourceTable.schema,
              table: defineLayerName,
              error: recreated.error ?? '레이어 재생성 실패',
            });
            continue;
          }
          if (keptStyle) {
            await setLayerDefaultStyle({
              url: baseUrl,
              workspace,
              layerName: publishName,
              styleName: keptStyle,
            });
          }
          created.push({ schema: sourceTable.schema, table: publishName });
          continue;
        }
      }

      if (ftRes.ok || ftRes.status === 409) {
        if (divQuery) {
          const ftCqlRes = await setFeatureTypeCqlFilter(
            baseUrl,
            workspace,
            datastoreName,
            publishName,
            divQuery
          );
          if (!ftCqlRes.success) {
            failed.push({ schema: sourceTable.schema, table: defineLayerName, error: ftCqlRes.error });
            continue;
          }
        }
        created.push({ schema: sourceTable.schema, table: publishName });
      } else {
        const text = await ftRes.text();
        failed.push({
          schema: sourceTable.schema,
          table: defineLayerName,
          error: featureTypeCreateErrorMessage(ftRes.status, text),
        });
      }
    }

    return {
      success: failed.length === 0,
      created,
      failed,
    };
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    return { success: false, error: msg, created: [], failed: [] };
  }
}

/**
 * 단일 GeoServer 레이어 생성/재생성 (tables.json 기준, CQL 필터 포함)
 * - 기존 레이어·FeatureType 삭제 후 새로 생성 (재생성 시 완전히 다시 만듦)
 */
export async function createOrUpdateGeoServerLayer(params: {
  layerName: string;
  url?: string;
  workspace?: string;
}) {
  const baseUrl = resolveGeoServerFetchBase(params?.url).replace(/\/$/, '');
  const workspace = params?.workspace?.trim() || 'ggnr';
  const layerName = params?.layerName?.trim().toLowerCase();
  if (!layerName) {
    return { success: false as const, error: 'layerName이 필요합니다.' };
  }

  try {
    const defineRes = await getDefineLayerTables();
    if (!defineRes.success || !defineRes.tables?.length) {
      return { success: false as const, error: defineRes.error ?? 'defineLayer 테이블이 없습니다.' };
    }

    const row = defineRes.tables.find(
      (r) => String(r.define_table_name ?? '').trim().toLowerCase() === layerName
    );
    if (!row) {
      return { success: false as const, error: `tables.json에 레이어 '${layerName}'가 없습니다.` };
    }

    const dbTableMap = new Map<string, { schema: string; table: string }>();
    const listRes = await getLayerTableList();
    if (listRes.success && Array.isArray(listRes.tables)) {
      for (const t of listRes.tables) {
        if (t.schema !== 'layer' && t.schema !== 'public_layer') continue;
        if (!dbTableMap.has(t.table) || t.schema === 'layer') {
          dbTableMap.set(t.table, { schema: t.schema, table: t.table });
        }
      }
    }

    const parentLayer = String(row.define_table_parents_layer ?? '').trim();
    const divQuery = String(row.define_table_div_query ?? '').trim();
    const isSplitLayer = !!parentLayer && !!divQuery;
    const defineLayerName = String(row.define_table_name ?? '').trim();
    const sourceTableName = isSplitLayer ? parentLayer : defineLayerName;
    const sourceTable = resolveDbTableCaseInsensitive(dbTableMap, sourceTableName);

    if (!sourceTable) {
      return {
        success: false as const,
        error: `원본 테이블 없음: ${sourceTableName}`,
      };
    }

    const datastoreName =
      sourceTable.schema === 'layer'
        ? 'postgres_layer'
        : sourceTable.schema === 'public_layer'
          ? 'postgres_public_layer'
          : '';
    if (!datastoreName) {
      return {
        success: false as const,
        error: `지원하지 않는 스키마: ${sourceTable.schema}`,
      };
    }

    const dbConfig = getDbConfig();

    const ensureDatastore = async (schema: string, dsName: string) => {
      const dsRes = await geoserverFetch(
        baseUrl,
        `/rest/workspaces/${workspace}/datastores/${dsName}.json`
      );
      if (!dsRes.ok && dsRes.status === 404) {
        const dsBody = buildPostgisDataStoreBody(dsName, schema, dbConfig);
        const createDsRes = await geoserverFetch(
          baseUrl,
          `/rest/workspaces/${workspace}/datastores.json`,
          { method: 'POST', body: JSON.stringify(dsBody) }
        );
        if (!createDsRes.ok) {
          const text = await createDsRes.text();
          return { success: false as const, error: `데이터 스토어 생성 실패: ${text}` };
        }
      } else if (!dsRes.ok) {
        const text = await dsRes.text();
        return { success: false as const, error: `데이터 스토어 조회 실패: ${dsRes.status} ${text}` };
      }
      return { success: true as const };
    };

    const dsOk = await ensureDatastore(sourceTable.schema, datastoreName);
    if (!dsOk.success) return { success: false as const, error: dsOk.error };

    // 재생성: 기존 레이어·FeatureType 삭제 (없으면 404 무시)
    // 스키마 이동 후에는 반대편 datastore에 FeatureType이 남을 수 있어 양쪽 모두 삭제
    const delLayerRes = await geoserverFetch(
      baseUrl,
      `/rest/workspaces/${workspace}/layers/${encodeURIComponent(layerName)}`,
      { method: 'DELETE' }
    );
    if (!delLayerRes.ok && delLayerRes.status !== 404) {
      const text = await delLayerRes.text();
      return { success: false as const, error: `레이어 삭제 실패: ${delLayerRes.status} ${text}` };
    }

    for (const ds of ['postgres_layer', 'postgres_public_layer'] as const) {
      const delFtRes = await geoserverFetch(
        baseUrl,
        `/rest/workspaces/${workspace}/datastores/${ds}/featuretypes/${encodeURIComponent(layerName)}`,
        { method: 'DELETE' }
      );
      if (!delFtRes.ok && delFtRes.status !== 404) {
        const text = await delFtRes.text();
        return {
          success: false as const,
          error: `FeatureType 삭제 실패(${ds}): ${delFtRes.status} ${text}`,
        };
      }
    }

    ensureGeoServerEpsg5181Properties();
    const publishSrid = await resolveStoredLayerSrid(sourceTable.schema, sourceTable.table);
    const bboxes = await loadLayerBboxesForPublish(sourceTable.schema, sourceTable.table, publishSrid);
    const ftBody = buildFeatureTypePublishBody({
      name: layerName,
      nativeName: sourceTable.table,
      srid: publishSrid,
      cqlFilter: divQuery || undefined,
      bboxes,
    });

    const ftRes = await geoserverFetch(
      baseUrl,
      `/rest/workspaces/${workspace}/datastores/${datastoreName}/featuretypes.json`,
      { method: 'POST', body: JSON.stringify(ftBody) }
    );

    if (!ftRes.ok) {
      const text = await ftRes.text();
      return { success: false as const, error: featureTypeCreateErrorMessage(ftRes.status, text) };
    }

    if (divQuery) {
      const cqlRes = await setFeatureTypeCqlFilter(baseUrl, workspace, datastoreName, layerName, divQuery);
      if (!cqlRes.success) {
        return { success: false as const, error: cqlRes.error, layerName };
      }
    }

    /** 재발행 시 GeoServer가 기본 도형 스타일을 붙이므로, 같은 이름 스타일이 있으면 다시 연결 */
    if (await geoServerStyleExists(baseUrl, layerName)) {
      await setLayerDefaultStyle({ url: baseUrl, workspace, layerName, styleName: layerName });
    }

    return { success: true as const, layerName };
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    return { success: false as const, error: msg };
  }
}

/** 발행된 레이어·FeatureType만 제거. 스타일 파일은 남긴다. 없으면 성공. */
export async function deletePublishedGeoServerLayer(params: {
  layerName: string;
  url?: string;
  workspace?: string;
}) {
  const baseUrl = resolveGeoServerFetchBase(params?.url).replace(/\/$/, '');
  const workspace = params?.workspace?.trim() || 'ggnr';
  const layerName = params?.layerName?.trim().toLowerCase();
  if (!layerName) return { success: false as const, error: 'layerName이 필요합니다.' };

  try {
    const delLayerRes = await geoserverFetch(
      baseUrl,
      `/rest/workspaces/${workspace}/layers/${encodeURIComponent(layerName)}`,
      { method: 'DELETE' }
    );
    if (!delLayerRes.ok && delLayerRes.status !== 404) {
      const text = await delLayerRes.text();
      return { success: false as const, error: `레이어 삭제 실패: ${delLayerRes.status} ${text}` };
    }
    for (const ds of ['postgres_layer', 'postgres_public_layer'] as const) {
      const delFtRes = await geoserverFetch(
        baseUrl,
        `/rest/workspaces/${workspace}/datastores/${ds}/featuretypes/${encodeURIComponent(layerName)}`,
        { method: 'DELETE' }
      );
      if (!delFtRes.ok && delFtRes.status !== 404) {
        const text = await delFtRes.text();
        return {
          success: false as const,
          error: `FeatureType 삭제 실패(${ds}): ${delFtRes.status} ${text}`,
        };
      }
    }
    return { success: true as const, layerName };
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    return { success: false as const, error: msg };
  }
}

/**
 * tables.json 분할(div_query)을 기존 GeoServer FeatureType CQL에 일괄 반영.
 * 레이어 재생성 없이 CQL만 갱신. GeoServer에 없는 분할 레이어는 skipped.
 */
export async function syncGeoServerCqlFiltersFromDefine(params: {
  url?: string;
  workspace?: string;
} = {}) {
  const baseUrl = resolveGeoServerFetchBase(params?.url).replace(/\/$/, '');
  const workspace = params?.workspace?.trim() || 'ggnr';

  const updated: Array<{ layer: string; datastore: string; cql: string }> = [];
  const skipped: Array<{ layer: string; reason: string }> = [];
  const failed: Array<{ layer: string; error: string }> = [];

  try {
    const defineRes = await getDefineLayerTables();
    if (!defineRes.success || !defineRes.tables?.length) {
      return {
        success: false as const,
        error: defineRes.error ?? 'defineLayer 테이블이 없습니다.',
        updated,
        skipped,
        failed,
      };
    }

    const dbTableMap = new Map<string, { schema: string; table: string }>();
    const listRes = await getLayerTableList();
    if (listRes.success && Array.isArray(listRes.tables)) {
      for (const t of listRes.tables) {
        if (t.schema !== 'layer' && t.schema !== 'public_layer') continue;
        if (!dbTableMap.has(t.table) || t.schema === 'layer') {
          dbTableMap.set(t.table, { schema: t.schema, table: t.table });
        }
      }
    }

    for (const row of defineRes.tables) {
      const defineLayerName = String(row.define_table_name ?? '').trim();
      if (!defineLayerName) continue;
      const parentLayer = String(row.define_table_parents_layer ?? '').trim();
      const divQuery = String(row.define_table_div_query ?? '').trim();
      if (!parentLayer || !divQuery) continue;

      const publishName = defineLayerName.toLowerCase();
      const sourceTable = resolveDbTableCaseInsensitive(dbTableMap, parentLayer);
      const preferredDatastore =
        sourceTable?.schema === 'layer'
          ? 'postgres_layer'
          : sourceTable?.schema === 'public_layer'
            ? 'postgres_public_layer'
            : undefined;

      const datastoreName = await findFeatureTypeDatastore(
        baseUrl,
        workspace,
        publishName,
        preferredDatastore
      );
      if (!datastoreName) {
        skipped.push({ layer: publishName, reason: 'GeoServer FeatureType 없음' });
        continue;
      }

      const cqlRes = await setFeatureTypeCqlFilter(
        baseUrl,
        workspace,
        datastoreName,
        publishName,
        divQuery
      );
      if (!cqlRes.success) {
        failed.push({ layer: publishName, error: cqlRes.error });
        continue;
      }
      updated.push({ layer: publishName, datastore: datastoreName, cql: divQuery });
    }

    return {
      success: failed.length === 0,
      updated,
      skipped,
      failed,
      summary: {
        updated: updated.length,
        skipped: skipped.length,
        failed: failed.length,
      },
    };
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    return { success: false as const, error: msg, updated, skipped, failed };
  }
}

// --- GeoServer Style (CSS) API ---

export type GeoServerStyleItem = { name: string; format?: string };

/**
 * GeoServer 스타일 목록 조회 (global styles)
 */
export async function getGeoServerStyleList(params: { url?: string } = {}) {
  const baseUrl = resolveGeoServerFetchBase(params?.url);
  try {
    const res = await geoserverFetch(baseUrl, '/rest/styles.json');
    if (!res.ok) {
      const text = await res.text();
      return { success: false, error: `스타일 목록 조회 실패: ${res.status} ${text}`, styles: [] };
    }
    const data = await res.json();
    const raw = data?.styles?.style ?? data?.style ?? [];
    const list: GeoServerStyleItem[] = Array.isArray(raw)
      ? raw.map((s: { name?: string; href?: string }) => ({
          name: s?.name ?? (s?.href ? s.href.replace(/.*\//, '').replace(/\.(css|sld)$/i, '') : ''),
          format: s?.href?.match(/\.(css|sld)$/i)?.[1]?.toLowerCase(),
        }))
      : raw?.name
        ? [{ name: raw.name, format: raw.href?.match(/\.(css|sld)$/i)?.[1]?.toLowerCase() }]
        : [];
    return { success: true, styles: list };
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    return { success: false, error: msg, styles: [] };
  }
}

/**
 * GeoServer 스타일 단건 조회 (메타 + CSS 본문, 파싱된 styleProps/geometryType)
 */
export async function getGeoServerStyle(params: { url: string; name: string }) {
  const baseUrl = resolveGeoServerFetchBase(params?.url);
  const name = params?.name?.trim();
  if (!name) return { success: false, error: '스타일 이름이 필요합니다.' };

  try {
    const metaRes = await geoserverFetch(baseUrl, `/rest/styles/${encodeURIComponent(name)}.json`);
    if (!metaRes.ok) {
      const text = await metaRes.text();
      return { success: false, error: `스타일 조회 실패: ${metaRes.status} ${text}` };
    }
    const meta = await metaRes.json();
    const formatRaw = String(meta?.style?.format ?? meta?.format ?? 'sld').toLowerCase();
    const format: 'css' | 'sld' = formatRaw === 'css' ? 'css' : 'sld';

    // GeoServer Web 수정이 진실. 로컬 CSS sidecar보다 REST 본문을 먼저 읽고 디스크에 pull.
    if (format === 'sld') {
      const sldRes = await geoserverFetch(baseUrl, `/rest/styles/${encodeURIComponent(name)}.sld`, {
        accept: 'application/vnd.ogc.sld+xml',
      });
      const sld = sldRes.ok ? await sldRes.text() : '';
      if (sld.trim()) {
        persistStyleFiles(name, 'sld', '', sld);
      }
      const parsed = sld ? parseSldEnvStyle(sld, name) : null;
      if (!parsed) {
        return {
          success: true,
          name,
          format,
          body: sld,
          styleProps: undefined,
          geometryType: undefined,
          editable: false,
        };
      }
      return {
        success: true,
        name,
        format,
        body: sld,
        styleProps: parsed.styleProps,
        geometryType: parsed.geometryType,
        editable: true,
      };
    }

    const cssRes = await geoserverFetch(baseUrl, `/rest/styles/${encodeURIComponent(name)}.css`, {
      accept: 'text/css',
    });
    const body = cssRes.ok ? await cssRes.text() : '';

    if (!body || !body.includes('{')) {
      return {
        success: true,
        name,
        format,
        body: body || '',
        styleProps: undefined,
        geometryType: undefined,
        editable: false,
      };
    }

    persistStyleFiles(name, 'css', body, body);
    const { styleProps, geometryType } = parseSimpleStyleFromCss(body);
    return {
      success: true,
      name,
      format,
      body,
      styleProps,
      geometryType,
      editable: true,
    };
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    return { success: false, error: msg };
  }
}

/**
 * GeoServer 스타일 생성.
 * 기본: POINT/LINE/POLYGON/SYMBOL env SLD 템플릿.
 * 주제도 등 복잡한 라벨식만 기존 CSS 경로.
 * POST 시 name은 쿼리 파라미터 (JSON 본문 시 500 style handler 오류 방지)
 */
export async function createGeoServerStyle(params: {
  url?: string;
  name: string;
  geometryType: GeometryType;
  styleProps: StyleProps;
}) {
  const baseUrl = resolveGeoServerFetchBase(params?.url);
  const name = params?.name?.trim();
  if (!name) return { success: false, error: '스타일 이름이 필요합니다.' };
  const geometryType = params.geometryType ?? 'POLYGON';
  const styleProps = params.styleProps ?? {};

  try {
    const useSldTemplate = shouldUseSldEnvTemplate(styleProps);
    if (useSldTemplate) {
      const sldBody = rewriteGeoServerSymbolUrlsInStyleText(
        buildSldFromEnvTemplate({ styleName: name, geometryType, styleProps })
      );
      const path = `/rest/styles?name=${encodeURIComponent(name)}`;
      const postRes = await geoserverFetch(baseUrl, path, {
        method: 'POST',
        body: sldBody,
        contentType: 'application/vnd.ogc.sld+xml',
      });
      if (postRes.ok || postRes.status === 201) {
        persistStyleFiles(name, 'sld', '', sldBody);
        return { success: true };
      }
      const text = await postRes.text();
      if (postRes.status === 403 && /already exists/i.test(text)) {
        return { success: true, alreadyExists: true as const };
      }
      return { success: false, error: `스타일 생성 실패: ${postRes.status} ${text}` };
    }

    const cssBody = buildCssForLayerStyle(geometryType, styleProps);
    const path = `/rest/styles?name=${encodeURIComponent(name)}`;
    const postRes = await geoserverFetch(baseUrl, path, {
      method: 'POST',
      body: cssBody,
      contentType: 'application/vnd.geoserver.geocss+css',
    });
    if (postRes.ok || postRes.status === 201) {
      writeCssStyleToDataDir(name, cssBody);
      return { success: true };
    }
    const text = await postRes.text();
    if (postRes.status === 403 && /already exists/i.test(text)) {
      return { success: true, alreadyExists: true as const };
    }
    return { success: false, error: `스타일 생성 실패: ${postRes.status} ${text}` };
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    return { success: false, error: msg };
  }
}

/**
 * GeoServer CSS 스타일 수정 (* 블록만 styleProps로 교체, 나머지 규칙 유지)
 */
export async function updateGeoServerStyle(params: {
  url?: string;
  name: string;
  layerName?: string;
  geometryType: GeometryType;
  styleProps: StyleProps;
  preserveExtraRules?: boolean;
  format?: 'css' | 'sld';
}) {
  const baseUrl = resolveGeoServerFetchBase(params?.url);
  const name = params?.name?.trim();
  if (!name) return { success: false, error: '스타일 이름이 필요합니다.' };
  const geometryType = params.geometryType ?? 'POLYGON';
  const styleProps = params.styleProps ?? {};
  const preserveExtraRules = params.preserveExtraRules !== false;
  const thematicLabel = (styleProps.labelField ?? '').includes('layer_korname');

  try {
    // 저장은 기존 format만 유지. CSS↔SLD 전환은 setGeoServerStyleFormat(형식 버튼)만.
    const locked =
      (await readGeoServerStyleFormat(baseUrl, name)) ?? readDiskStyleFormat(name);
    const format: 'css' | 'sld' =
      locked === 'css' || locked === 'sld'
        ? locked
        : params.format === 'css'
          ? 'css'
          : 'sld';

    // SLD: GeoServer 라이브 본문을 패치 (낡은 CSS sidecar → SLD 재변환으로 Web 수정을 덮지 않음)
    if (format === 'sld') {
      const sldRes = await geoserverFetch(baseUrl, `/rest/styles/${encodeURIComponent(name)}.sld`, {
        accept: 'application/vnd.ogc.sld+xml',
      });
      if (!sldRes.ok) {
        const text = (await sldRes.text()).replace(/\s+/g, ' ').trim().slice(0, 300);
        return { success: false, error: text ? `스타일 조회 실패: ${sldRes.status} ${text}` : '스타일 조회 실패' };
      }
      const sld = await sldRes.text();
      const patched = patchSldEnvDefaults(sld, name, styleProps);
      if (patched == null) {
        return { success: false, error: '이 SLD에서는 화면 값만 고쳐 넣을 환경변수를 찾지 못했습니다.' };
      }
      return commitGeoServerStyle({
        baseUrl,
        workspace: 'ggnr',
        layerName: params.layerName?.trim() || name,
        styleName: name,
        format: 'sld',
        body: patched,
        cssBody: '',
      });
    }

    const existingCss = await readStyleCssSource(baseUrl, name);
    const cssBody = composeStyleCss(existingCss, geometryType, styleProps, preserveExtraRules && !thematicLabel);
    return commitGeoServerStyle({
      baseUrl,
      workspace: 'ggnr',
      layerName: params.layerName?.trim() || name,
      styleName: name,
      format: 'css',
      body: cssBody,
      cssBody,
    });
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    return { success: false, error: msg };
  }
}

const STYLE_FORMAT_CONTENT = {
  css: 'application/vnd.geoserver.geocss+css',
  sld: 'application/vnd.ogc.sld+xml',
} as const;

async function readGeoServerStyleFormat(baseUrl: string, name: string): Promise<'css' | 'sld' | null> {
  const res = await geoserverFetch(baseUrl, `/rest/styles/${encodeURIComponent(name)}.json`);
  if (!res.ok) return null;
  const meta = await res.json();
  const format = String(meta?.style?.format ?? meta?.format ?? '').toLowerCase();
  const filename = String(meta?.style?.filename ?? meta?.filename ?? '').toLowerCase();
  if (format === 'css' || format === 'sld') return format;
  if (filename.endsWith('.css')) return 'css';
  if (filename.endsWith('.sld')) return 'sld';
  return null;
}

function readDiskStyleFilename(name: string): string | null {
  try {
    const xml = fs.readFileSync(path.join(getStylesDir(), `${name}.xml`), 'utf-8');
    const filename = xml.match(/<filename>\s*([^<]+)\s*<\/filename>/i)?.[1]?.trim();
    return filename || null;
  } catch {
    return null;
  }
}

function expectedStyleFilename(name: string, format: 'css' | 'sld'): string {
  return `${name}.${format === 'css' ? 'css' : 'sld'}`;
}

async function readGeoServerStyleFilename(baseUrl: string, name: string): Promise<string | null> {
  const res = await geoserverFetch(baseUrl, `/rest/styles/${encodeURIComponent(name)}.json`);
  if (!res.ok) return null;
  const meta = await res.json();
  const filename = String(meta?.style?.filename ?? meta?.filename ?? '').trim();
  return filename || null;
}

/** 형식만 SLD로 바뀌고 파일명이 .css로 남으면 편집기가 CSS 파일을 찾는다. */
async function alignStyleCatalogFile(
  baseUrl: string,
  name: string,
  format: 'css' | 'sld'
): Promise<{ success: true } | { success: false; error: string }> {
  const expected = expectedStyleFilename(name, format);
  const current = await readGeoServerStyleFilename(baseUrl, name);
  if (current !== expected) {
    const put = await geoserverFetch(baseUrl, `/rest/styles/${encodeURIComponent(name)}`, {
      method: 'PUT',
      body: JSON.stringify({ style: { name, format, filename: expected } }),
      contentType: 'application/json',
    });
    if (!put.ok) {
      const text = (await put.text()).replace(/\s+/g, ' ').trim().slice(0, 300);
      return { success: false, error: text || '스타일 파일명을 바꾸지 못했습니다.' };
    }
  }
  const after = await readGeoServerStyleFilename(baseUrl, name);
  if (after !== expected) return { success: false, error: '스타일 파일명이 바뀌지 않았습니다.' };
  if (readDiskStyleFilename(name) !== expected) patchStyleCatalogFormat(name, format);
  if (readDiskStyleFilename(name) !== expected) {
    return { success: false, error: '스타일 설정 파일명이 바뀌지 않았습니다.' };
  }
  return { success: true };
}

function readDiskStyleFormat(name: string): 'css' | 'sld' | null {
  try {
    const xml = fs.readFileSync(path.join(getStylesDir(), `${name}.xml`), 'utf-8');
    const tagged = xml.match(/<format>\s*(css|sld)\s*<\/format>/i)?.[1]?.toLowerCase();
    if (tagged === 'css' || tagged === 'sld') return tagged;
    const filename = xml.match(/<filename>\s*([^<]+)\s*<\/filename>/i)?.[1]?.toLowerCase() ?? '';
    if (filename.endsWith('.css')) return 'css';
    if (filename.endsWith('.sld')) return 'sld';
    return null;
  } catch {
    return null;
  }
}

/** 형식 변경 뒤에 CSS 본문이 스타일 폴더에 남으면 지오서버가 설정을 다시 CSS로 저장한다.
 * allowFormatChange: 형식 버튼(setGeoServerStyleFormat)만 true. 그 외 경로에서 CSS↔SLD 전환 금지.
 */
async function commitGeoServerStyle(args: {
  baseUrl: string;
  workspace: string;
  layerName: string;
  styleName: string;
  format: 'css' | 'sld';
  body: string;
  cssBody: string;
  allowFormatChange?: boolean;
}): Promise<{ success: true; format: 'css' | 'sld' } | { success: false; error: string }> {
  // GeoServer CSS→SLD 변환이 file:/D:/… 로컬 경로를 넣어도, 저장·배포는 /www/symbol/… 만 쓴다
  const rawBody = args.format === 'sld' ? formatSldXml(args.body) : args.body;
  const body = rewriteGeoServerSymbolUrlsInStyleText(rawBody);
  const cssBody = rewriteGeoServerSymbolUrlsInStyleText(args.cssBody ?? '');
  const contentType = STYLE_FORMAT_CONTENT[args.format];
  const current = await readGeoServerStyleFormat(args.baseUrl, args.styleName);
  const disk = readDiskStyleFormat(args.styleName);
  const locked = current ?? disk;
  if (locked && locked !== args.format && !args.allowFormatChange) {
    return {
      success: false,
      error: `스타일 형식(${locked.toUpperCase()})을 ${args.format.toUpperCase()}로 바꾸려면 스타일 수정의 형식 버튼을 사용하세요.`,
    };
  }
  if (current !== args.format || disk !== args.format) {
    const replaced = await recreateGeoServerStyle(
      args.baseUrl,
      args.workspace,
      args.layerName,
      args.styleName,
      body,
      contentType
    );
    if (!replaced.success) return replaced;
  } else {
    let put = await geoserverFetch(args.baseUrl, `/rest/styles/${encodeURIComponent(args.styleName)}?raw=true`, {
      method: 'PUT',
      body,
      contentType,
    });
    if (!put.ok) {
      put = await geoserverFetch(args.baseUrl, `/rest/styles/${encodeURIComponent(args.styleName)}`, {
        method: 'PUT',
        body,
        contentType,
      });
    }
    if (!put.ok) {
      const replaced = await recreateGeoServerStyle(
        args.baseUrl,
        args.workspace,
        args.layerName,
        args.styleName,
        body,
        contentType
      );
      if (!replaced.success) return replaced;
    }
  }
  const now = await readGeoServerStyleFormat(args.baseUrl, args.styleName);
  if (now !== args.format) return { success: false, error: '스타일 형식이 바뀌지 않았습니다.' };
  persistStyleFiles(args.styleName, args.format, cssBody, body);
  if (readDiskStyleFormat(args.styleName) !== args.format) {
    return { success: false, error: '스타일 설정 파일이 바뀌지 않았습니다.' };
  }
  const aligned = await alignStyleCatalogFile(args.baseUrl, args.styleName, args.format);
  if (!aligned.success) return aligned;
  return { success: true, format: args.format };
}

function composeStyleCss(
  existingCss: string,
  geometryType: GeometryType,
  styleProps: StyleProps,
  preserveExtraRules: boolean
): string {
  const newStarBlock = buildCssForLayerStyle(geometryType, styleProps);
  return preserveExtraRules && existingCss.trim()
    ? replaceDefaultRuleInCss(existingCss, newStarBlock)
    : newStarBlock;
}

function readCssStyleFromDataDir(name: string): string {
  try {
    const cssPath = path.join(getStylesDir(), `${name}.css`);
    if (!fs.existsSync(cssPath)) return '';
    return fs.readFileSync(cssPath, 'utf-8');
  } catch {
    return '';
  }
}

/**
 * CSS 본문 조회. GeoServer REST → data_dir → (최후) sidecar.
 * 서버 형식이 SLD이면 빈 문자열 — Web에서 고친 SLD를 옛 CSS로 덮지 않기 위함.
 */
async function readStyleCssSource(baseUrl: string, name: string): Promise<string> {
  const format = await readGeoServerStyleFormat(baseUrl, name);
  if (format === 'sld') return '';

  if (format === 'css') {
    const cssRes = await geoserverFetch(baseUrl, `/rest/styles/${encodeURIComponent(name)}.css`, {
      accept: 'text/css',
    });
    if (cssRes.ok) {
      const text = await cssRes.text();
      if (text.includes('{')) return text;
    }
  }
  const fromDisk = readCssStyleFromDataDir(name);
  if (fromDisk.trim()) return fromDisk;
  const sidecar = readCssSourceFile(name);
  if (sidecar.trim()) return sidecar;
  return '';
}

/** CSS 본문을 임시 스타일로 올려 지오서버가 변환한 SLD를 받는다. */
async function translateCssToSld(
  baseUrl: string,
  styleName: string,
  cssBody: string
): Promise<{ success: true; sld: string } | { success: false; error: string }> {
  const temp = `${styleName}_css2sld`.replace(/[^A-Za-z0-9_.:-]/g, '').slice(0, 180);
  await geoserverFetch(baseUrl, `/rest/styles/${encodeURIComponent(temp)}?purge=true`, { method: 'DELETE' });
  const post = await geoserverFetch(baseUrl, `/rest/styles?name=${encodeURIComponent(temp)}`, {
    method: 'POST',
    body: cssBody,
    contentType: 'application/vnd.geoserver.geocss+css',
  });
  if (!post.ok && post.status !== 201) {
    const text = (await post.text()).replace(/\s+/g, ' ').trim().slice(0, 400);
    return { success: false, error: text ? `CSS를 SLD로 바꾸지 못했습니다: ${post.status} ${text}` : 'CSS를 SLD로 바꾸지 못했습니다.' };
  }
  try {
    const res = await geoserverFetch(baseUrl, `/rest/styles/${encodeURIComponent(temp)}.sld`, {
      accept: 'application/vnd.ogc.sld+xml',
    });
    const sld = await res.text();
    if (!res.ok || !/StyledLayerDescriptor/i.test(sld)) {
      return { success: false, error: 'CSS를 SLD로 바꾸지 못했습니다.' };
    }
    // GeoServer가 붙인 ruleEvaluation만 제거. 다른 VendorOption은 유지
    return {
      success: true,
      sld: formatSldXml(stripSldRuleEvaluationVendorOption(sld)),
    };
  } finally {
    await geoserverFetch(baseUrl, `/rest/styles/${encodeURIComponent(temp)}?purge=true`, { method: 'DELETE' });
    removeStyleDiskArtifacts(temp);
  }
}

async function assignBuiltinLayerStyle(baseUrl: string, workspace: string, layerName: string) {
  const geomRes = await getLayerGeometryType({ url: baseUrl, workspace, layerName });
  const geom = geomRes.geometryType ?? 'POLYGON';
  const preferred = geom === 'POINT' ? 'point' : geom === 'LINE' ? 'line' : 'polygon';
  let styleName = preferred;
  for (const name of [preferred, 'polygon', 'line', 'point']) {
    const ok = await geoserverFetch(baseUrl, `/rest/styles/${encodeURIComponent(name)}.json`).then((r) => r.ok);
    if (ok) {
      styleName = name;
      break;
    }
  }
  return setLayerDefaultStyle({ url: baseUrl, workspace, layerName, styleName });
}

/** 형식이 고정된 스타일은 잠시 레이어에서 떼고, 지운 뒤 새 형식으로 다시 만든다. */
async function recreateGeoServerStyle(
  baseUrl: string,
  workspace: string,
  layerName: string,
  styleName: string,
  body: string,
  contentType: string
) {
  const detached = await assignBuiltinLayerStyle(baseUrl, workspace, layerName);
  if (!detached.success) return { success: false as const, error: detached.error ?? '기본 스타일 전환 실패' };

  let del = await geoserverFetch(baseUrl, `/rest/styles/${encodeURIComponent(styleName)}?purge=true`, {
    method: 'DELETE',
  });
  if (!del.ok && del.status !== 404) {
    del = await geoserverFetch(
      baseUrl,
      `/rest/styles/${encodeURIComponent(styleName)}?purge=true&recurse=true`,
      { method: 'DELETE' }
    );
  }
  if (!del.ok && del.status !== 404) {
    await setLayerDefaultStyle({ url: baseUrl, workspace, layerName, styleName });
    const text = (await del.text()).replace(/\s+/g, ' ').trim().slice(0, 300);
    return { success: false as const, error: text || '기존 스타일을 지우지 못했습니다.' };
  }
  removeStyleDiskArtifacts(styleName);

  let post = await geoserverFetch(baseUrl, `/rest/styles?name=${encodeURIComponent(styleName)}&raw=true`, {
    method: 'POST',
    body,
    contentType,
  });
  if (!post.ok && post.status !== 201) {
    post = await geoserverFetch(baseUrl, `/rest/styles?name=${encodeURIComponent(styleName)}`, {
      method: 'POST',
      body,
      contentType,
    });
  }
  if (!post.ok && post.status !== 201) {
    const text = (await post.text()).replace(/\s+/g, ' ').trim().slice(0, 400);
    return { success: false as const, error: text ? `스타일 생성 실패: ${post.status} ${text}` : `스타일 생성 실패: ${post.status}` };
  }
  const attached = await setLayerDefaultStyle({ url: baseUrl, workspace, layerName, styleName });
  if (!attached.success) return { success: false as const, error: attached.error ?? '스타일 지정 실패' };
  return { success: true as const };
}

/**
 * 스타일 형식을 CSS 또는 SLD로 바꾼다.
 * 본문을 REST로 저장해 지오서버가 설정 파일의 형식과 파일명을 고치게 한다.
 */
export async function setGeoServerStyleFormat(params: {
  url?: string;
  workspace?: string;
  layerName: string;
  styleName: string;
  format: 'css' | 'sld';
  geometryType?: GeometryType;
  styleProps?: StyleProps;
}) {
  const baseUrl = resolveGeoServerFetchBase(params?.url);
  const workspace = params?.workspace?.trim() || 'ggnr';
  const layerName = params?.layerName?.trim();
  const styleName = params?.styleName?.trim();
  const format = params?.format === 'sld' ? 'sld' : params?.format === 'css' ? 'css' : null;
  if (!layerName || !styleName || !format) {
    return { success: false, error: '레이어, 스타일 이름, 형식이 필요합니다.' };
  }
  if (['point', 'line', 'polygon'].includes(styleName.toLowerCase())) {
    return { success: false, error: '기본 스타일 형식은 바꿀 수 없습니다.' };
  }

  const geometryType = params.geometryType ?? 'POLYGON';
  const styleProps = params.styleProps ?? {};

  try {
    const existingCss = await readStyleCssSource(baseUrl, styleName);
    const cssBody = composeStyleCss(existingCss, geometryType, styleProps, true);

    // CSS → SLD: env 템플릿 사용 (GeoServer 변환의 file:·ruleEvaluation 회피)
    if (format === 'sld' && shouldUseSldEnvTemplate(styleProps)) {
      const sldBody = buildSldFromEnvTemplate({
        styleName,
        geometryType,
        styleProps,
      });
      return commitGeoServerStyle({
        baseUrl,
        workspace,
        layerName,
        styleName,
        format: 'sld',
        body: sldBody,
        cssBody: '',
        allowFormatChange: true,
      });
    }

    let body = cssBody;
    if (format === 'sld') {
      const translated = await translateCssToSld(baseUrl, styleName, cssBody);
      if (!translated.success) return translated;
      body = translated.sld;
    }
    return commitGeoServerStyle({
      baseUrl,
      workspace,
      layerName,
      styleName,
      format,
      body,
      cssBody,
      allowFormatChange: true,
    });
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    return { success: false, error: msg };
  }
}

/**
 * GeoServer 스타일 삭제
 */
export async function deleteGeoServerStyle(params: { url?: string; name: string }) {
  const baseUrl = resolveGeoServerFetchBase(params?.url);
  const name = params?.name?.trim();
  if (!name) return { success: false, error: '스타일 이름이 필요합니다.' };

  try {
    const res = await geoserverFetch(baseUrl, `/rest/styles/${encodeURIComponent(name)}`, {
      method: 'DELETE',
    });
    if (!res.ok) {
      const text = await res.text();
      const msg = res.status === 403 ? '사용 중인 스타일은 삭제할 수 없습니다.' : `${res.status} ${text}`;
      return { success: false, error: msg };
    }
    return { success: true };
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    return { success: false, error: msg };
  }
}

/**
 * GeoServer에 CSS 본문 전체 업로드 (없으면 생성, 있으면 PUT 덮어쓰기)
 */
export async function putGeoServerCssStyle(params: {
  url?: string;
  name: string;
  cssBody: string;
}) {
  const baseUrl = resolveGeoServerFetchBase(params?.url);
  const name = params?.name?.trim().toLowerCase();
  const cssBody = params?.cssBody ?? '';
  if (!name) return { success: false, error: '스타일 이름이 필요합니다.' };
  if (!cssBody.trim()) return { success: false, error: 'CSS 본문이 비어 있습니다.' };

  try {
    const exists = await geoServerStyleExists(baseUrl, name);
    if (!exists) {
      const path = `/rest/styles?name=${encodeURIComponent(name)}`;
      const postRes = await geoserverFetch(baseUrl, path, {
        method: 'POST',
        body: cssBody,
        contentType: 'application/vnd.geoserver.geocss+css',
      });
      if (postRes.ok || postRes.status === 201) {
        writeCssStyleToDataDir(name, cssBody);
        return { success: true, created: true as const };
      }
      const text = (await postRes.text()).replace(/\s+/g, ' ').trim().slice(0, 500);
      if (!(postRes.status === 403 && /already exists/i.test(text))) {
        return { success: false, error: `스타일 생성 실패: ${postRes.status} ${text}` };
      }
    }

    const locked =
      (await readGeoServerStyleFormat(baseUrl, name)) ?? readDiskStyleFormat(name);
    if (locked === 'sld') {
      return {
        success: false,
        error:
          'SLD 스타일은 CSS 업로드로 바꿀 수 없습니다. 형식 전환은 스타일 수정의 형식 버튼을 사용하세요.',
      };
    }

    const putRes = await geoserverFetch(baseUrl, `/rest/styles/${encodeURIComponent(name)}`, {
      method: 'PUT',
      body: cssBody,
      contentType: 'application/vnd.geoserver.geocss+css',
    });
    if (!putRes.ok) {
      const text = (await putRes.text()).replace(/\s+/g, ' ').trim().slice(0, 500);
      return {
        success: false,
        error: text
          ? `스타일 업로드 실패: ${putRes.status} ${text}`
          : `스타일 업로드 실패: ${putRes.status}`,
      };
    }
    writeCssStyleToDataDir(name, cssBody);
    return { success: true, created: false as const };
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    return { success: false, error: msg };
  }
}

/**
 * elevation 등고선 분류·축척·라벨 CSS를 GeoServer에 올리고 레이어 기본 스타일로 지정
 */
/** applyDefaultStyleToLayer / applyElevationContourStyle 공통 반환 — success 리터럴로 구분 */
export type StyleApplyResult =
  | { success: true; layerName?: string; styleName?: string; created?: boolean }
  | { success: false; error: string; uploaded?: true };

async function uploadElevationCssStyle(params: {
  url: string;
  workspace: string;
  layerName: string;
  cssBody: string;
  /** 레이어가 아직 없으면 스타일만 올리고 링크는 생략 */
  linkIfLayerExists?: boolean;
}): Promise<StyleApplyResult> {
  const { url: baseUrl, workspace, layerName, cssBody } = params;
  const linkIfLayerExists = params.linkIfLayerExists !== false;

  let created = false;
  if (!dataDirCssMatches(layerName, cssBody)) {
    const putRes = await putGeoServerCssStyle({ url: baseUrl, name: layerName, cssBody });
    if (!putRes.success) {
      return { success: false, error: putRes.error ?? '등고선 스타일 업로드 실패' };
    }
    created = putRes.created === true;
  }

  if (linkIfLayerExists) {
    const layerRes = await geoserverFetch(
      baseUrl,
      `/rest/workspaces/${workspace}/layers/${encodeURIComponent(layerName)}.json`
    );
    if (layerRes.ok) {
      const setRes = await setLayerDefaultStyle({
        url: baseUrl,
        workspace,
        layerName,
        styleName: layerName,
      });
      if (!setRes.success) {
        return {
          success: false,
          error: setRes.error ?? '레이어 기본 스타일 지정 실패',
          uploaded: true as const,
        };
      }
    }
  }

  return {
    success: true,
    layerName,
    styleName: layerName,
    created,
  };
}

export async function applyElevationContourStyle(
  params: { url?: string; workspace?: string } = {}
): Promise<StyleApplyResult> {
  const baseUrl = resolveGeoServerFetchBase(params?.url);
  const workspace = params?.workspace?.trim() || 'ggnr';

  try {
    const parentRes = await uploadElevationCssStyle({
      url: baseUrl,
      workspace,
      layerName: ELEVATION_LAYER_NAME,
      cssBody: buildElevationContourCss(),
    });
    if (!parentRes.success) return parentRes;

    let created = parentRes.created === true;
    for (const splitName of ELEVATION_SPLIT_LAYER_NAMES) {
      const cssBody = buildElevationSplitCssByLayerName(splitName);
      if (!cssBody) continue;
      const splitRes = await uploadElevationCssStyle({
        url: baseUrl,
        workspace,
        layerName: splitName,
        cssBody,
      });
      if (!splitRes.success) return splitRes;
      if (splitRes.created) created = true;
    }

    return {
      success: true,
      layerName: ELEVATION_LAYER_NAME,
      styleName: ELEVATION_LAYER_NAME,
      created,
    };
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    return { success: false, error: msg };
  }
}

// --- GeoServer Layer + Style (레이어 기준 스타일 정보) ---

export type GeoServerLayerWithStyle = {
  name: string;
  /** define_table_group */
  group?: string;
  /** DB layer 스키마에 해당 테이블이 있는지 */
  tableExists?: boolean;
  /** GeoServer에 해당 레이어가 publish 되어 있는지 */
  published?: boolean;
  styleName?: string;
  hasCssStyle: boolean;
  geometryType?: GeometryType;
  /** VECTOR | RASTER */
  layerType?: string;
  /** feature type title */
  title?: string;
  /** SRS e.g. EPSG:5181 */
  srs?: string;
};

function parseGeometryTypeFromAttributes(attrs: Array<{ binding?: string }>): GeometryType {
  const geomAttr = attrs.find((a) => /\.(Point|MultiPoint|Geometry)/i.test(a?.binding ?? ''));
  const lineAttr = attrs.find((a) => /\.(LineString|MultiLineString)/i.test(a?.binding ?? ''));
  const polyAttr = attrs.find((a) => /\.(Polygon|MultiPolygon)/i.test(a?.binding ?? ''));
  if (geomAttr && /Point|MultiPoint/i.test(geomAttr.binding ?? '')) return 'POINT';
  if (lineAttr) return 'LINE';
  if (polyAttr) return 'POLYGON';
  return 'POLYGON';
}

const DEFINE_LAYER_TABLES_PATH = path.join(
  process.cwd(),
  'src',
  'config',
  'defineLayer',
  'tables.json'
);

/** tables.json과 동일한 프로젝트 루트 기준 data_dir/styles 경로 (cwd 의존 최소화) */
function getStylesDir(): string {
  const projectRoot = path.resolve(path.dirname(DEFINE_LAYER_TABLES_PATH), '..', '..', '..');
  return path.join(projectRoot, 'geoserver_modules', 'data_dir', 'styles');
}

function cssSourcePath(name: string): string {
  return path.join(path.dirname(getStylesDir()), 'ggnr_style_src', `${name}.css`);
}

function readCssSourceFile(name: string): string {
  try {
    return fs.readFileSync(cssSourcePath(name), 'utf-8');
  } catch {
    return '';
  }
}

function writeCssSourceFile(name: string, cssBody: string): void {
  const file = cssSourcePath(name);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, cssBody, 'utf-8');
}

function removeCssSourceFile(name: string): void {
  try {
    fs.unlinkSync(cssSourcePath(name));
  } catch {
    /* 원본이 없으면 둠 */
  }
}

function removeStyleDiskArtifacts(name: string): void {
  const dir = getStylesDir();
  try {
    if (!fs.existsSync(dir)) return;
    for (const fileName of fs.readdirSync(dir)) {
      const drop =
        fileName === `${name}.css` ||
        fileName === `${name}.sld` ||
        fileName === `${name}.xml` ||
        fileName.startsWith(`${name}.css.bak`) ||
        fileName.startsWith(`${name}.sld.bak`) ||
        fileName.startsWith(`${name}.xml.bak`) ||
        (fileName.startsWith(`${name}.sld.`) && fileName.endsWith('.tmp'));
      if (!drop) continue;
      try {
        fs.unlinkSync(path.join(dir, fileName));
      } catch {
        /* 사용 중이면 지오서버 삭제를 둔다 */
      }
    }
  } catch {
    /* ignore */
  }
}

function persistStyleFiles(name: string, format: 'css' | 'sld', cssBody: string, publishedBody: string): void {
  if (format === 'sld') {
    // CSS 원본이 없으면 sidecar 제거 — 조회 시 낡은 CSS가 SLD보다 앞서지 않게
    if (cssBody.trim()) writeCssSourceFile(name, cssBody);
    else removeCssSourceFile(name);
    writeStyleBodyToDataDir(name, 'sld', formatSldXml(publishedBody), true);
  } else {
    removeCssSourceFile(name);
    writeCssStyleToDataDir(name, cssBody);
    writeStyleBodyToDataDir(name, 'css', publishedBody, true);
  }
  if (readDiskStyleFormat(name) !== format) patchStyleCatalogFormat(name, format);
}

/** data_dir/styles 폴더에서 .css 파일이 있는 스타일 이름 Set (API 없이 사용) */
function getCssStyleNamesFromDataDir(): Set<string> {
  const set = new Set<string>();
  try {
    const stylesDir = getStylesDir();
    if (fs.existsSync(stylesDir)) {
      for (const f of fs.readdirSync(stylesDir)) {
        if (f.endsWith('.css')) set.add(path.basename(f, '.css').toLowerCase());
      }
    }
  } catch {
    // ignore
  }
  return set;
}

function writeCssStyleToDataDir(name: string, cssBody: string): void {
  try {
    const stylesDir = getStylesDir();
    fs.mkdirSync(stylesDir, { recursive: true });
    fs.writeFileSync(path.join(stylesDir, `${name}.css`), cssBody, 'utf-8');
  } catch {
    // non-fatal — GeoServer REST 등록은 이미 됐을 수 있음
  }
}

function writeStyleBodyToDataDir(name: string, format: 'css' | 'sld', body: string, removeOther = true): void {
  try {
    const stylesDir = getStylesDir();
    fs.mkdirSync(stylesDir, { recursive: true });
    const ext = format === 'css' ? 'css' : 'sld';
    fs.writeFileSync(path.join(stylesDir, `${name}.${ext}`), body, 'utf-8');
    if (!removeOther) return;
    const other = format === 'css' ? 'sld' : 'css';
    try {
      fs.unlinkSync(path.join(stylesDir, `${name}.${other}`));
    } catch {
      /* 반대 형식 파일이 없으면 둠 */
    }
  } catch {
    // non-fatal — GeoServer REST 등록은 이미 됐을 수 있음
  }
}

function patchStyleCatalogFormat(name: string, format: 'css' | 'sld'): void {
  try {
    const xmlPath = path.join(getStylesDir(), `${name}.xml`);
    if (!fs.existsSync(xmlPath)) return;
    const ext = format === 'css' ? 'css' : 'sld';
    let xml = fs.readFileSync(xmlPath, 'utf-8');
    xml = xml.replace(/<format>[\s\S]*?<\/format>/i, `<format>${format}</format>`);
    xml = xml.replace(/<filename>[\s\S]*?<\/filename>/i, `<filename>${name}.${ext}</filename>`);
    fs.writeFileSync(xmlPath, xml, 'utf-8');
  } catch {
    /* 설정 파일이 없으면 지오서버 저장 결과를 둔다 */
  }
}

function normalizeCssForCompare(css: string): string {
  return css.replace(/\r\n/g, '\n').trim();
}

/** data_dir CSS가 생성본과 같으면 true — 같으면 PUT 생략 (dateModified 유지) */
function dataDirCssMatches(name: string, cssBody: string): boolean {
  try {
    const cssPath = path.join(getStylesDir(), `${name}.css`);
    if (!fs.existsSync(cssPath)) return false;
    const existing = fs.readFileSync(cssPath, 'utf-8');
    return normalizeCssForCompare(existing) === normalizeCssForCompare(cssBody);
  } catch {
    return false;
  }
}

/** 카탈로그에 없는데 data_dir에만 남은 스타일 파일(고아 css/xml/tmp) 제거 — 재생성 전 정리 */
function removeOrphanStyleFiles(name: string): void {
  try {
    const stylesDir = getStylesDir();
    if (!fs.existsSync(stylesDir)) return;
    const safe = name.trim().toLowerCase();
    for (const ext of ['.css', '.xml', '.sld'] as const) {
      try {
        fs.unlinkSync(path.join(stylesDir, `${safe}${ext}`));
      } catch {
        /* ignore */
      }
    }
    for (const f of fs.readdirSync(stylesDir)) {
      if (f.startsWith(`${safe}.sld.`) && f.endsWith('.tmp')) {
        try {
          fs.unlinkSync(path.join(stylesDir, f));
        } catch {
          /* ignore */
        }
      }
    }
  } catch {
    /* ignore */
  }
}

async function getGeoServerStyleNameSet(baseUrl: string): Promise<Set<string>> {
  const set = new Set<string>();
  const res = await getGeoServerStyleList({ url: baseUrl });
  if (res.success) {
    for (const s of res.styles ?? []) {
      if (s.name) set.add(s.name.toLowerCase());
    }
  }
  return set;
}

/**
 * 스타일 등록 정보는 있는데 본문 파일(data_dir/styles/{name}.sld|css)이 없는 «깨진 스타일»이면 등록 정보를 지운다.
 * 깨진 스타일이 연결된 레이어는 지도(WMS)에 그려지지 않고 «No such resource» 오류가 난다.
 * 이후 applyDefaultStyleToLayer 가 스타일을 새로 만든다.
 * @returns repaired: 깨진 스타일을 지웠는지
 */
export async function removeBrokenGeoServerStyle(params: {
  name: string;
  url?: string;
}): Promise<{ success: boolean; repaired: boolean; error?: string }> {
  const baseUrl = resolveGeoServerFetchBase(params?.url).replace(/\/$/, '');
  const name = String(params?.name ?? '').trim().toLowerCase();
  if (!name) return { success: false, repaired: false, error: '스타일 이름이 필요합니다.' };
  try {
    if (!(await geoServerStyleExists(baseUrl, name))) return { success: true, repaired: false };
    const format = (await readGeoServerStyleFormat(baseUrl, name)) ?? 'sld';
    const body = await geoserverFetch(baseUrl, `/rest/styles/${encodeURIComponent(name)}.${format}`, {
      accept: format === 'css' ? 'application/vnd.geoserver.geocss+css' : 'application/vnd.ogc.sld+xml',
    });
    if (body.ok) return { success: true, repaired: false };
    const del = await geoserverFetch(baseUrl, `/rest/styles/${encodeURIComponent(name)}?purge=true&recurse=true`, {
      method: 'DELETE',
    });
    if (!del.ok && del.status !== 404) {
      const text = (await del.text()).replace(/\s+/g, ' ').slice(0, 200);
      return { success: false, repaired: false, error: `깨진 스타일 삭제 실패: ${del.status} ${text}` };
    }
    return { success: true, repaired: true };
  } catch (e: unknown) {
    return { success: false, repaired: false, error: e instanceof Error ? e.message : String(e) };
  }
}

async function geoServerStyleExists(baseUrl: string, name: string): Promise<boolean> {
  const res = await geoserverFetch(baseUrl, `/rest/styles/${encodeURIComponent(name)}.json`);
  return res.ok;
}

/** data_dir에 남은 스타일 본문 파일 — 설정 xml의 format(sld/css)을 우선, 없으면 css → sld 순 */
function findOrphanStyleFile(layerName: string): { path: string; format: 'css' | 'sld' } | null {
  const stylesDir = getStylesDir();
  const cssPath = path.join(stylesDir, `${layerName}.css`);
  const sldPath = path.join(stylesDir, `${layerName}.sld`);
  const hasCss = fs.existsSync(cssPath) && fs.readFileSync(cssPath, 'utf-8').trim() !== '';
  const hasSld = fs.existsSync(sldPath) && fs.readFileSync(sldPath, 'utf-8').trim() !== '';
  let preferred: 'css' | 'sld' | null = null;
  try {
    const xml = fs.readFileSync(path.join(stylesDir, `${layerName}.xml`), 'utf-8');
    const fmt = xml.match(/<format>\s*([a-z]+)\s*<\/format>/i)?.[1]?.toLowerCase();
    if (fmt === 'css' || fmt === 'sld') preferred = fmt;
  } catch {
    /* 설정 xml 없음 */
  }
  if (preferred === 'sld' && hasSld) return { path: sldPath, format: 'sld' };
  if (preferred === 'css' && hasCss) return { path: cssPath, format: 'css' };
  if (hasCss) return { path: cssPath, format: 'css' };
  if (hasSld) return { path: sldPath, format: 'sld' };
  return null;
}

/**
 * REST 카탈로그에 없고 data_dir에만 .css/.sld가 남은 orphan 스타일을 등록.
 * 동일 파일명 때문에 POST가 막히므로 잠깐 치운 뒤 기존 본문 그대로 등록한다(색상·구조 유지).
 */
async function registerOrphanStyleFile(
  baseUrl: string,
  layerName: string
): Promise<{ success: boolean; error?: string }> {
  const found = findOrphanStyleFile(layerName);
  if (!found) {
    return { success: false, error: '디스크 스타일 파일이 없습니다.' };
  }
  const cssPath = found.path;
  let existingCss: string;
  try {
    existingCss = fs.readFileSync(cssPath, 'utf-8');
  } catch (e: unknown) {
    return { success: false, error: e instanceof Error ? e.message : String(e) };
  }

  const bakPath = `${cssPath}.orphan_bak`;
  try {
    if (fs.existsSync(bakPath)) fs.unlinkSync(bakPath);
    fs.renameSync(cssPath, bakPath);
  } catch (e: unknown) {
    return {
      success: false,
      error: `orphan 스타일 이동 실패: ${e instanceof Error ? e.message : String(e)}`,
    };
  }

  const restoreBak = () => {
    try {
      if (!fs.existsSync(cssPath) && fs.existsSync(bakPath)) {
        fs.renameSync(bakPath, cssPath);
      } else if (fs.existsSync(bakPath)) {
        fs.unlinkSync(bakPath);
      }
    } catch {
      // ignore
    }
  };

  try {
    const postRes = await geoserverFetch(baseUrl, `/rest/styles?name=${encodeURIComponent(layerName)}`, {
      method: 'POST',
      body: existingCss,
      contentType:
        found.format === 'css' ? 'application/vnd.geoserver.geocss+css' : 'application/vnd.ogc.sld+xml',
    });
    if (postRes.ok || postRes.status === 201) {
      if (found.format === 'css') writeCssStyleToDataDir(layerName, existingCss);
      try {
        if (fs.existsSync(bakPath)) fs.unlinkSync(bakPath);
      } catch {
        // ignore
      }
      return { success: true };
    }
    const text = (await postRes.text().catch(() => '')).replace(/\s+/g, ' ').trim().slice(0, 300);
    restoreBak();
    return {
      success: false,
      error: text
        ? `orphan 스타일 등록 실패: ${postRes.status} ${text}`
        : `orphan 스타일 등록 실패: ${postRes.status}`,
    };
  } catch (e: unknown) {
    restoreBak();
    return { success: false, error: e instanceof Error ? e.message : String(e) };
  }
}

type DefineLayerRow = {
  define_table_name?: string;
  define_table_shp_type?: string;
  define_table_kor_name?: string;
  define_table_group?: string;
  define_table_idx?: string | number;
  define_table_source?: string;
  [key: string]: unknown;
};

function sortDefineLayerTables<T extends DefineLayerRow>(arr: T[]): T[] {
  return [...arr].sort((a, b) => {
    const groupA = String(a.define_table_group ?? '').toLowerCase();
    const groupB = String(b.define_table_group ?? '').toLowerCase();
    if (groupA !== groupB) return groupA.localeCompare(groupB);
    const idxA = parseInt(String(a.define_table_idx ?? '999999'), 10);
    const idxB = parseInt(String(b.define_table_idx ?? '999999'), 10);
    if (idxA !== idxB) return idxA - idxB;
    const nameA = String(a.define_table_name ?? '').toLowerCase();
    const nameB = String(b.define_table_name ?? '').toLowerCase();
    return nameA.localeCompare(nameB);
  });
}

/**
 * 레이어 정보관리와 동일한 defineLayer config(tables.json)에서 테이블 목록 조회.
 * GGNR_PROJECT 분할 오버레이(split/{project}.json)가 있으면 코드 분할 자식을 교체한다.
 */
export async function getDefineLayerTables(): Promise<{
  success: boolean;
  tables?: DefineLayerRow[];
  error?: string;
}> {
  try {
    if (!fs.existsSync(DEFINE_LAYER_TABLES_PATH)) {
      return { success: false, error: 'tables.json not found', tables: [] };
    }
    const raw = fs.readFileSync(DEFINE_LAYER_TABLES_PATH, 'utf-8');
    const tables = JSON.parse(raw) as DefineLayerRow[];
    if (!Array.isArray(tables)) {
      return { success: false, error: 'Invalid tables format', tables: [] };
    }
    normalizeDefineTableSource(tables as Record<string, unknown>[]);
    const { mergeProjectSplitIntoTables } = await import('@/lib/projectSplitLayers');
    const merged = mergeProjectSplitIntoTables(tables as Record<string, unknown>[]);
    const deduped = dedupeDefineLayerTablesByName(merged);
    return { success: true, tables: sortDefineLayerTables(deduped as DefineLayerRow[]) };
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    return { success: false, error: msg, tables: [] };
  }
}

/** tables.json·프로젝트 분할 반영 후 서비스 캐시 무효화 */
export function invalidateDefineLayerTablesCache(): void {
  void import('@/service/standardService')
    .then((m) => {
      m.invalidateTablesJsonCache?.();
    })
    .catch(() => {});
}

/** 레이어 설정(Layer) 화면 — tables.json 전체 저장 */
export async function saveDefineLayerTables(params: {
  tables: DefineLayerRow[];
}): Promise<{ success: boolean; error?: string }> {
  try {
    const tables = params?.tables;
    if (!Array.isArray(tables)) {
      return { success: false, error: 'Invalid body: array of tables required' };
    }
    normalizeDefineTableSource(tables as Record<string, unknown>[]);
    const deduped = dedupeDefineLayerTablesByName(tables as Record<string, unknown>[]);
    const reordered = reorderDefineLayerTablesArray(deduped);
    fs.mkdirSync(path.dirname(DEFINE_LAYER_TABLES_PATH), { recursive: true });
    fs.writeFileSync(DEFINE_LAYER_TABLES_PATH, JSON.stringify(reordered, null, 2), 'utf-8');
    invalidateDefineLayerTablesCache();
    return { success: true };
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    return { success: false, error: msg };
  }
}

const VALID_GEOMETRY_TYPES = new Set<string>(['POINT', 'LINE', 'POLYGON']);

/**
 * GeoServer 레이어 목록: 전체 레이어 목록은 tables.json(defineLayer) 기준으로 조회.
 * 도형 타입·제목은 tables.json, 발행 여부·styleName은 GeoServer API,
 * 스타일 보유(hasCssStyle)는 data_dir/styles + GeoServer REST 스타일 목록 기준.
 * 분할 레이어(define_table_parents_layer + define_table_div_query)는 자식 이름에 해당하는 물리 테이블이 없어도
 * 부모 테이블이 layer 스키마에 있으면 tableExists를 true로 둔다(레이어 정보관리 기본 목록 노출용).
 */
export async function getGeoServerLayersWithStyleInfo(params: {
  url?: string;
  workspace?: string;
} = {}) {
  const baseUrl = resolveGeoServerFetchBase(params?.url);
  const workspace = params?.workspace?.trim() || 'ggnr';

  try {
    const defineRes = await getDefineLayerTables();
    const defineTables = defineRes.success && defineRes.tables?.length ? defineRes.tables : [];

    const dbTableRes = await getLayerTableList();
    const dbLayerTableSetLc = new Set<string>(
      (dbTableRes.tables ?? [])
        .filter((t) => t.schema === 'layer' || t.schema === 'public_layer')
        .map((t) => String(t.table).toLowerCase())
    );

    const cssStyleNamesFromDir = getCssStyleNamesFromDataDir();
    const geoServerStyleNames = await getGeoServerStyleNameSet(baseUrl);

    // tables.json에 정의가 없어도 DB/GeoServer에 실제로 존재하는 테이블은 스타일 상태를 조회해야 함
    // (그렇지 않으면 스타일 편집 모달이 기존 스타일을 못 찾고 신규 추가 폼으로 빠짐)
    const defineRowByNameLc = new Map<string, Record<string, unknown>>();
    for (const row of defineTables) {
      const name = String((row as Record<string, unknown>).define_table_name ?? '').trim();
      if (name) defineRowByNameLc.set(name.toLowerCase(), row as Record<string, unknown>);
    }
    const allNamesLc = new Set<string>(defineRowByNameLc.keys());
    for (const t of dbTableRes.tables ?? []) {
      if (t.schema === 'layer' || t.schema === 'public_layer') {
        allNamesLc.add(String(t.table).toLowerCase());
      }
    }

    // 레이어별 REST 조회를 병렬로 수행하고, 개별 실패가 전체 스캔을 무효화하지 않도록 행마다 catch 처리
    const results = await Promise.all(
      Array.from(allNamesLc).map(async (geoLayerKey): Promise<GeoServerLayerWithStyle | null> => {
        const row = defineRowByNameLc.get(geoLayerKey) ?? {};
        const layerName = String(row.define_table_name ?? geoLayerKey).trim();
        if (!layerName) return null;

        const parentLayer = String(row.define_table_parents_layer ?? '').trim();
        const divQ = String(row.define_table_div_query ?? '').trim();
        const isSplitChild = Boolean(parentLayer && divQ);
        const tableExists =
          dbLayerTableSetLc.has(layerName.toLowerCase()) ||
          (isSplitChild && dbLayerTableSetLc.has(parentLayer.toLowerCase()));

        const shpType = String(row.define_table_shp_type ?? '').toUpperCase();
        const geometryType = VALID_GEOMETRY_TYPES.has(shpType)
          ? (shpType as GeometryType)
          : undefined;
        const title = String(row.define_table_kor_name ?? '').trim() || undefined;
        const group = String(row.define_table_group ?? '').trim() || undefined;
        const hasCssStyle =
          cssStyleNamesFromDir.has(geoLayerKey) ||
          cssStyleNamesFromDir.has(layerName.toLowerCase()) ||
          geoServerStyleNames.has(geoLayerKey);

        try {
          const layerRes = await geoserverFetch(
            baseUrl,
            `/rest/workspaces/${workspace}/layers/${encodeURIComponent(geoLayerKey)}.json`
          );

          if (!layerRes.ok) {
            return { name: layerName, group, tableExists, published: false, hasCssStyle, geometryType, title };
          }
          const layerData = await layerRes.json();
          const layerObj = layerData?.layer ?? layerData;
          const layerType = layerObj?.type ?? undefined;

          const styleName =
            layerData?.layer?.defaultStyle?.name ?? layerData?.defaultStyle?.name;
          if (!styleName) {
            return { name: layerName, group, tableExists, published: true, hasCssStyle, geometryType, layerType, title };
          }
          return { name: layerName, group, tableExists, published: true, styleName, hasCssStyle, geometryType, layerType, title };
        } catch {
          // 이 레이어 조회만 실패 처리 — Promise.all 전체를 reject시키지 않고 나머지는 계속 진행
          return { name: layerName, group, tableExists, published: false, hasCssStyle, geometryType, title };
        }
      })
    );

    const layers = results.filter((l): l is GeoServerLayerWithStyle => l !== null);

    return { success: true, layers };
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    return { success: false, error: msg, layers: [] };
  }
}

/**
 * 레이어의 기본 스타일 지정
 */
export async function setLayerDefaultStyle(params: {
  url?: string;
  workspace?: string;
  layerName: string;
  styleName: string;
}) {
  const baseUrl = resolveGeoServerFetchBase(params?.url);
  const workspace = params?.workspace?.trim() || 'ggnr';
  const layerName = params?.layerName?.trim();
  const styleName = params?.styleName?.trim();
  if (!layerName || !styleName) {
    return { success: false, error: '레이어 이름과 스타일 이름이 필요합니다.' };
  }

  try {
    const res = await geoserverFetch(
      baseUrl,
      `/rest/workspaces/${workspace}/layers/${encodeURIComponent(layerName)}.json`
    );
    if (!res.ok) {
      const text = await res.text();
      return { success: false, error: `레이어 조회 실패: ${res.status} ${text}` };
    }
    const layerData = await res.json();
    const layer = layerData?.layer ?? layerData;
    const body = JSON.stringify({
      layer: {
        ...layer,
        defaultStyle: { name: styleName },
      },
    });
    const putRes = await geoserverFetch(
      baseUrl,
      `/rest/workspaces/${workspace}/layers/${encodeURIComponent(layerName)}`,
      { method: 'PUT', body }
    );
    if (!putRes.ok) {
      const text = await putRes.text();
      return { success: false, error: `스타일 지정 실패: ${putRes.status} ${text}` };
    }
    return { success: true };
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    return { success: false, error: msg };
  }
}

type FeatureTypeAttribute = { name?: string; binding?: string };

type LayerFeatureTypeInfo =
  | {
      success: true;
      attributes: FeatureTypeAttribute[];
      latLonBoundingBox?: { minx: number; miny: number; maxx: number; maxy: number };
    }
  | { success: false; error: string; layerMissing?: boolean };

/** GeoServer 레이어 → 원본 feature type(속성·영역) 조회 */
async function fetchLayerFeatureType(
  baseUrl: string,
  workspace: string,
  layerName: string
): Promise<LayerFeatureTypeInfo> {
  const layerRes = await geoserverFetch(
    baseUrl,
    `/rest/workspaces/${workspace}/layers/${encodeURIComponent(layerName)}.json`
  );
  if (!layerRes.ok) {
    const detail = (await layerRes.text().catch(() => '')).slice(0, 200);
    return {
      success: false,
      error: `레이어 조회 실패: ${layerRes.status}${detail ? ` ${detail}` : ''}`,
      layerMissing: layerRes.status === 404,
    };
  }
  const layerData = await layerRes.json();
  const resourceHref: string | undefined =
    layerData?.layer?.resource?.href ?? layerData?.resource?.href;
  if (!resourceHref) return { success: false, error: '리소스 정보 없음' };

  let ftPath = resourceHref.includes(baseUrl) ? resourceHref.slice(baseUrl.length).trim() : '';
  if (!ftPath) {
    const m = resourceHref.match(/\/rest\/([\s\S]*)$/);
    ftPath = m ? `/rest/${m[1]}` : '/rest/';
  }
  if (!ftPath.startsWith('/')) ftPath = `/${ftPath}`;
  const ftRes = await geoserverFetch(baseUrl, ftPath);
  if (!ftRes.ok) return { success: false, error: 'Feature type 조회 실패' };
  const ftData = await ftRes.json();
  const ftBody = ftData?.featureType ?? ftData;
  const attrs = ftBody?.attributes?.attribute ?? [];
  const bbox = ftBody?.latLonBoundingBox;
  const box =
    bbox && [bbox.minx, bbox.miny, bbox.maxx, bbox.maxy].every((v) => Number.isFinite(Number(v)))
      ? {
          minx: Number(bbox.minx),
          miny: Number(bbox.miny),
          maxx: Number(bbox.maxx),
          maxy: Number(bbox.maxy),
        }
      : undefined;
  return {
    success: true,
    attributes: Array.isArray(attrs) ? attrs : attrs ? [attrs] : [],
    latLonBoundingBox: box,
  };
}

/** 속성 binding에서 확정 가능한 도형 타입만 반환(일반 Geometry 컬럼은 판단 불가) */
function geometryTypeFromAttributes(attrs: FeatureTypeAttribute[]): GeometryType | undefined {
  const bindings = attrs.map((a) => a?.binding ?? '');
  if (bindings.some((b) => /\.(Point|MultiPoint)$/i.test(b))) return 'POINT';
  if (bindings.some((b) => /\.(LineString|MultiLineString)$/i.test(b))) return 'LINE';
  if (bindings.some((b) => /\.(Polygon|MultiPolygon)$/i.test(b))) return 'POLYGON';
  return undefined;
}

/** 도형 컬럼이 일반 Geometry일 때 실제 데이터 1건으로 도형 타입 판단 */
async function sampleGeometryTypeFromData(
  baseUrl: string,
  workspace: string,
  layerName: string
): Promise<GeometryType | undefined> {
  const qs = new URLSearchParams({
    service: 'WFS',
    version: '1.0.0',
    request: 'GetFeature',
    typeName: `${workspace}:${layerName}`,
    maxFeatures: '1',
    outputFormat: 'application/json',
  });
  const res = await geoserverFetch(baseUrl, `/${workspace}/ows?${qs.toString()}`).catch(() => null);
  if (!res?.ok) return undefined;
  const data = await res.json().catch(() => null);
  const type = String(data?.features?.[0]?.geometry?.type ?? '');
  if (/Point/i.test(type)) return 'POINT';
  if (/LineString/i.test(type)) return 'LINE';
  if (/Polygon/i.test(type)) return 'POLYGON';
  return undefined;
}

/**
 * 지정 스타일로 WMS 1장 렌더해 오류(ServiceException) 여부 확인.
 * 영역이 없거나 비어 있으면 검증 생략.
 */
async function verifyLayerStyleRender(
  baseUrl: string,
  workspace: string,
  layerName: string,
  bbox: { minx: number; miny: number; maxx: number; maxy: number } | undefined
): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!bbox || bbox.maxx <= bbox.minx || bbox.maxy <= bbox.miny) return { ok: true };
  const qs = new URLSearchParams({
    service: 'WMS',
    version: '1.1.1',
    request: 'GetMap',
    layers: `${workspace}:${layerName}`,
    styles: layerName,
    srs: 'EPSG:4326',
    bbox: `${bbox.minx},${bbox.miny},${bbox.maxx},${bbox.maxy}`,
    width: '64',
    height: '64',
    format: 'image/png',
    transparent: 'true',
  });
  const res = await geoserverFetch(baseUrl, `/${workspace}/wms?${qs.toString()}`, { accept: '*/*' });
  const contentType = res.headers.get('content-type') ?? '';
  if (res.ok && contentType.startsWith('image/')) return { ok: true };
  const text = await res.text().catch(() => '');
  const msg =
    text.match(/<ServiceException[^>]*>([\s\S]*?)<\/ServiceException>/i)?.[1]?.trim() ||
    text.slice(0, 300) ||
    `HTTP ${res.status}`;
  return { ok: false, error: `스타일 렌더 확인 실패: ${msg}` };
}

/**
 * 레이어의 도형 타입 조회 (feature type attributes에서 geometry binding)
 */
export async function getLayerGeometryType(params: {
  url?: string;
  workspace?: string;
  layerName: string;
}): Promise<{ success: boolean; geometryType?: GeometryType; error?: string }> {
  const baseUrl = resolveGeoServerFetchBase(params?.url);
  const workspace = params?.workspace?.trim() || 'ggnr';
  const layerNameRaw = params?.layerName?.trim();
  if (!layerNameRaw) return { success: false, error: '레이어 이름이 필요합니다.' };
  const layerName = layerNameRaw.toLowerCase();

  try {
    const ft = await fetchLayerFeatureType(baseUrl, workspace, layerName);
    if (!ft.success) return { success: false, error: ft.error };
    const arr = ft.attributes;
    const geomAttr = arr.find(
      (a: { binding?: string }) =>
        /\.(Point|MultiPoint|Geometry)/i.test(a?.binding ?? '')
    );
    const lineAttr = arr.find(
      (a: { binding?: string }) =>
        /\.(LineString|MultiLineString)/i.test(a?.binding ?? '')
    );
    const polyAttr = arr.find(
      (a: { binding?: string }) =>
        /\.(Polygon|MultiPolygon)/i.test(a?.binding ?? '')
    );
    if (geomAttr && /Point|MultiPoint/i.test(geomAttr.binding ?? '')) {
      return { success: true, geometryType: 'POINT' };
    }
    if (lineAttr) return { success: true, geometryType: 'LINE' };
    if (polyAttr) return { success: true, geometryType: 'POLYGON' };
    if (geomAttr) return { success: true, geometryType: 'POINT' };
    return { success: true, geometryType: 'POLYGON' };
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    return { success: false, error: msg };
  }
}

/**
 * 전체 자동 스타일 설정: CSS 스타일이 없는 레이어에 Material Tone 랜덤 색상으로 CSS 스타일 생성 후 지정
 * POINT: fill=Material 랜덤, stroke=#FFFFFF 고정 / LINE: stroke=Material 랜덤 / POLYGON: fill=Material 랜덤, stroke=더 어두운 색
 */
export async function applyAllDefaultStyles(params: {
  url?: string;
  workspace?: string;
} = {}) {
  const baseUrl = resolveGeoServerFetchBase(params?.url);
  const workspace = params?.workspace?.trim() || 'ggnr';

  try {
    const listRes = await getGeoServerLayersWithStyleInfo({ url: baseUrl, workspace });
    if (!listRes.success) {
      return { success: false, error: listRes.error, applied: [], failed: [] };
    }
    const toApply = (listRes.layers ?? []).filter((l) => !l.hasCssStyle);
    const applied: string[] = [];
    const failed: { name: string; error: string }[] = [];

    for (let i = 0; i < toApply.length; i++) {
      const layer = toApply[i];
      const geometryType =
        layer.geometryType && VALID_GEOMETRY_TYPES.has(layer.geometryType)
          ? layer.geometryType
          : 'POLYGON';
      const color = getMaterialToneColor(i);
      let styleProps: StyleProps;

      if (geometryType === 'POINT') {
        const symbolUrl = resolveSymbolUrlForLayer(layer.name);
        styleProps = {
          fillColor: color,
          strokeColor: '#FFFFFF',
          strokeWidth: 1.5,
          opacity: 0.5,
          size: 10,
          ...(symbolUrl ? { symbolUrl } : {}),
        };
      } else if (geometryType === 'LINE') {
        styleProps = {
          strokeColor: color,
          strokeWidth: 2,
          opacity: 0.5,
        };
      } else {
        styleProps = {
          fillColor: color,
          strokeColor: '#FFFFFF',
          strokeWidth: 1,
          opacity: 0.3,
        };
      }

      const createRes = await createGeoServerStyle({
        url: baseUrl,
        name: layer.name,
        geometryType,
        styleProps,
      });
      if (!createRes.success) {
        failed.push({ name: layer.name, error: createRes.error ?? '스타일 생성 실패' });
        continue;
      }
      const setRes = await setLayerDefaultStyle({
        url: baseUrl,
        workspace,
        layerName: layer.name,
        styleName: layer.name,
      });
      if (!setRes.success) {
        failed.push({ name: layer.name, error: setRes.error ?? '스타일 지정 실패' });
        continue;
      }
      applied.push(layer.name);
    }

    return {
      success: failed.length === 0,
      applied,
      failed,
    };
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    return { success: false, error: msg, applied: [], failed: [] };
  }
}

/**
 * 레이어 스타일 연결.
 * 같은 이름 스타일이 있으면(카탈로그·data_dir 파일) 내용(색상·구조)은 건드리지 않고 레이어 기본 스타일로 재연결만 한다.
 * 스타일이 없을 때만 Material Tone 자동 스타일을 생성(색상은 레이어 이름 해시).
 */
export async function applyDefaultStyleToLayer(params: {
  url?: string;
  workspace?: string;
  layerName: string;
}): Promise<StyleApplyResult> {
  const baseUrl = resolveGeoServerFetchBase(params?.url);
  const workspace = params?.workspace?.trim() || 'ggnr';
  const layerName = params?.layerName?.trim().toLowerCase();
  if (!layerName) return { success: false, error: '레이어 이름이 필요합니다.' };

  try {
    const ftInfo = await fetchLayerFeatureType(baseUrl, workspace, layerName);
    if (!ftInfo.success) {
      return {
        success: false,
        error: ftInfo.layerMissing
          ? `GeoServer에 레이어가 없습니다. 레이어를 먼저 생성하세요: ${layerName}`
          : `레이어 데이터 정보를 읽지 못했습니다: ${ftInfo.error}`,
      };
    }

    const linkStyle = async (created: boolean): Promise<StyleApplyResult> => {
      const setRes = await setLayerDefaultStyle({ url: baseUrl, workspace, layerName, styleName: layerName });
      if (!setRes.success) return { success: false, error: setRes.error ?? '스타일 지정 실패' };
      const renderRes = await verifyLayerStyleRender(baseUrl, workspace, layerName, ftInfo.latLonBoundingBox);
      if (!renderRes.ok) return { success: false, error: renderRes.error };
      return { success: true as const, layerName, styleName: layerName, created };
    };

    // elevation·분할 자식은 기존 스타일이 있어도 도면 관례 CSS로 강제 동기화
    if (layerName === ELEVATION_LAYER_NAME || elevationSplitKindFromLayerName(layerName)) {
      const cssBody =
        layerName === ELEVATION_LAYER_NAME
          ? buildElevationContourCss()
          : buildElevationSplitCssByLayerName(layerName);
      if (!cssBody) {
        return { success: false, error: '등고선 분할 스타일 본문을 만들 수 없습니다.' };
      }
      const elevRes = await uploadElevationCssStyle({
        url: baseUrl,
        workspace,
        layerName,
        cssBody,
        linkIfLayerExists: true,
      });
      if (!elevRes.success) return elevRes;
      const renderRes = await verifyLayerStyleRender(
        baseUrl,
        workspace,
        layerName,
        ftInfo.latLonBoundingBox
      );
      if (!renderRes.ok) return { success: false, error: renderRes.error, uploaded: true };
      return elevRes;
    }

    /* spf_fac — geom 점·선 혼재, 시설 type 속성으로 스타일 분기 */
    if (layerName === SPF_FAC_LAYER_NAME) {
      const cssBody = buildSpfFacCss();
      const spfRes = await uploadElevationCssStyle({
        url: baseUrl,
        workspace,
        layerName,
        cssBody,
        linkIfLayerExists: true,
      });
      if (!spfRes.success) return spfRes;
      const renderRes = await verifyLayerStyleRender(
        baseUrl,
        workspace,
        layerName,
        ftInfo.latLonBoundingBox
      );
      if (!renderRes.ok) return { success: false, error: renderRes.error, uploaded: true };
      return spfRes;
    }

    if (await geoServerStyleExists(baseUrl, layerName)) {
      return linkStyle(false);
    }
    if (findOrphanStyleFile(layerName)) {
      const regRes = await registerOrphanStyleFile(baseUrl, layerName);
      if (!regRes.success) {
        return { success: false, error: regRes.error ?? '기존 스타일 파일 등록 실패' };
      }
      return linkStyle(false);
    }

    const attrNames = new Set(
      ftInfo.attributes.map((a) => String(a?.name ?? '').toLowerCase()).filter(Boolean)
    );

    const defineRes = await getDefineLayerTables();
    const defineRow =
      defineRes.success && defineRes.tables?.length
        ? defineRes.tables.find(
            (r) => String(r.define_table_name ?? '').trim().toLowerCase() === layerName
          )
        : undefined;
    const defineShpType = String(defineRow?.define_table_shp_type ?? '').toUpperCase();
    /** 실제 데이터 도형 우선 — define이 틀려도 선 레이어에 면 스타일이 붙지 않게 */
    const geometryType: GeometryType =
      geometryTypeFromAttributes(ftInfo.attributes) ??
      (await sampleGeometryTypeFromData(baseUrl, workspace, layerName)) ??
      (VALID_GEOMETRY_TYPES.has(defineShpType) ? (defineShpType as GeometryType) : 'POLYGON');

    const hash = layerName.split('').reduce((a, c) => ((a << 5) - a + c.charCodeAt(0)) | 0, 0);
    const color = getMaterialToneColor(hash);
    let styleProps: StyleProps;

    const isThematicChild =
      Boolean(String(defineRow?.define_table_parents_layer ?? '').trim()) &&
      (KRAS_THEMATIC_DEFINE_GROUPS as readonly string[]).includes(
        String(defineRow?.define_table_group ?? '').trim()
      );

    if (geometryType === 'POINT') {
      const symbolUrl = resolveSymbolUrlForLayer(layerName);
      styleProps = {
        fillColor: color,
        strokeColor: '#FFFFFF',
        strokeWidth: 1.5,
        opacity: 0.5,
        size: 10,
        ...(symbolUrl ? { symbolUrl } : {}),
      };
    } else if (geometryType === 'LINE') {
      styleProps = {
        strokeColor: color,
        strokeWidth: 2,
        opacity: 0.5,
      };
    } else {
      const korName = String(defineRow?.define_table_kor_name ?? '');
      /** 라벨 컬럼이 데이터에 없으면 렌더 오류가 나므로 있는 컬럼 기준으로만 라벨 지정 */
      const hasKorname = attrNames.has(THEMATIC_MAP_LABEL_EXPRESSION) && attrNames.has('geom');
      const thematicLabel =
        isThematicChild && hasKorname
          ? usesThematicAliasLabel(korName) && attrNames.has('alias')
            ? THEMATIC_MAP_LABEL_WITH_ALIAS_EXPRESSION
            : THEMATIC_MAP_LABEL_EXPRESSION
          : undefined;
      styleProps = {
        fillColor: color,
        strokeColor: '#FFFFFF',
        strokeWidth: 1,
        opacity: 0.3,
        ...(thematicLabel
          ? { labelField: thematicLabel, size: THEMATIC_MAP_LABEL_FONT_SIZE }
          : {}),
      };
    }

    // 본문 파일 없이 남은 설정 xml·tmp가 있으면 GeoServer가 already exists로 오판 → 생성 전 정리
    removeOrphanStyleFiles(layerName);

    let createRes = await createGeoServerStyle({
      url: baseUrl,
      name: layerName,
      geometryType,
      styleProps,
    });

    /** 생성 도중 같은 이름 스타일이 생긴 경우에도 내용은 덮어쓰지 않고 연결만 */
    if (createRes.success && 'alreadyExists' in createRes && createRes.alreadyExists) {
      if (!(await geoServerStyleExists(baseUrl, layerName))) {
        removeOrphanStyleFiles(layerName);
        createRes = await createGeoServerStyle({
          url: baseUrl,
          name: layerName,
          geometryType,
          styleProps,
        });
      }
    }

    if (!createRes.success && !(await geoServerStyleExists(baseUrl, layerName))) {
      removeOrphanStyleFiles(layerName);
      createRes = await createGeoServerStyle({
        url: baseUrl,
        name: layerName,
        geometryType,
        styleProps,
      });
      if (!createRes.success && !(await geoServerStyleExists(baseUrl, layerName))) {
        return { success: false, error: createRes.error ?? '스타일 생성 실패' };
      }
    }

    if (!(await geoServerStyleExists(baseUrl, layerName))) {
      return {
        success: false,
        error: `스타일이 GeoServer 카탈로그에 등록되지 않았습니다: ${layerName}`,
      };
    }

    return linkStyle(true);
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    return { success: false, error: msg };
  }
}

const FALLBACK_STYLES = ['polygon', 'line', 'point'] as const;

/**
 * 레이어 속성 자동설정: DB layer 스키마 테이블 컬럼 정보를 defineLayer fields에 반영 (플레이스홀더)
 */
export async function applyDefaultAttributesToLayer(params: { layerName: string }) {
  const layerName = params?.layerName?.trim();
  if (!layerName) return { success: false, error: '레이어 이름이 필요합니다.' };
  try {
    // TODO: DB layer.layerName 컬럼 조회 후 defineLayer/fields/{tableName} 동기화
    return { success: true };
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    return { success: false, error: msg };
  }
}

/**
 * 레이어에서 사용 중인 스타일 제거: 기본 스타일로 바꾼 뒤 해당 스타일 삭제
 */
export async function deleteLayerStyle(params: {
  url?: string;
  workspace?: string;
  layerName: string;
}) {
  const baseUrl = resolveGeoServerFetchBase(params?.url);
  const workspace = params?.workspace?.trim() || 'ggnr';
  const layerName = params?.layerName?.trim();
  if (!layerName) return { success: false, error: '레이어 이름이 필요합니다.' };

  try {
    const layerRes = await geoserverFetch(
      baseUrl,
      `/rest/workspaces/${workspace}/layers/${encodeURIComponent(layerName)}.json`
    );
    if (!layerRes.ok) return { success: false, error: '레이어 조회 실패' };
    const layerData = await layerRes.json();
    const styleName =
      layerData?.layer?.defaultStyle?.name ?? layerData?.defaultStyle?.name;
    if (!styleName) return { success: false, error: '적용된 스타일이 없습니다.' };

    const geomRes = await getLayerGeometryType({ url: baseUrl, workspace, layerName });
    const geom = geomRes.geometryType ?? 'POLYGON';
    const fallback =
      geom === 'POINT' ? 'point' : geom === 'LINE' ? 'line' : 'polygon';
    let setStyleName = fallback;
    for (const s of FALLBACK_STYLES) {
      const ok = await geoserverFetch(baseUrl, `/rest/styles/${encodeURIComponent(s)}.json`).then(
        (r) => r.ok
      );
      if (ok) {
        setStyleName = s;
        break;
      }
    }

    const setRes = await setLayerDefaultStyle({
      url: baseUrl,
      workspace,
      layerName,
      styleName: setStyleName,
    });
    if (!setRes.success) {
      return { success: false, error: setRes.error ?? '기본 스타일 전환 실패' };
    }
    const delRes = await deleteGeoServerStyle({ url: baseUrl, name: styleName });
    if (!delRes.success) return { success: false, error: delRes.error };
    return { success: true };
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    return { success: false, error: msg };
  }
}

/**
 * layer 스키마에 있으나 tables.json에 정의되지 않은 geometry 테이블을 public_layer 스키마로 이전.
 * @param params.dryRun - true면 이동할 목록만 반환하고 ALTER 미실행
 */
export async function moveLayerUndefinedTablesToPublicLayer(params: { dryRun?: boolean } = {}) {
  const dryRun = !!params?.dryRun;

  const defineRes = await getDefineLayerTables();
  if (!defineRes.success || !defineRes.tables?.length) {
    return {
      success: false,
      error: defineRes.error ?? 'tables.json 없음 또는 비어 있음',
      moved: [],
      failed: [],
      dryRun,
    };
  }

  const definedNames = new Set<string>(
    defineRes.tables
      .map((r) => String(r.define_table_name ?? '').trim())
      .filter((n) => n.length > 0)
  );

  const listRes = await getLayerTableList();
  if (!listRes.success) {
    return {
      success: false,
      error: listRes.error ?? 'geometry_columns 조회 실패',
      moved: [],
      failed: [],
      dryRun,
    };
  }

  const layerTables = (listRes.tables ?? []).filter((t) => t.schema === 'layer');
  const toMove = layerTables.filter((t) => !definedNames.has(t.table));

  if (toMove.length === 0) {
    return {
      success: true,
      moved: [],
      failed: [],
      dryRun,
      message: '이동할 테이블이 없습니다.',
    };
  }

  if (dryRun) {
    return {
      success: true,
      moved: toMove.map((t) => t.table),
      failed: [],
      dryRun: true,
      message: `--dry-run: ${toMove.length}개 테이블 이동 예정`,
    };
  }

  await db.execute(sql`CREATE SCHEMA IF NOT EXISTS public_layer`);

  const moved: string[] = [];
  const failed: Array<{ table: string; error: string }> = [];

  function quoteIdent(name: string): string {
    return `"${name.replace(/"/g, '""')}"`;
  }

  for (const row of toMove) {
    const tableName = row.table;
    const alterSql = `ALTER TABLE layer.${quoteIdent(tableName)} SET SCHEMA public_layer`;
    try {
      await db.execute(sql.raw(alterSql));
      moved.push(tableName);
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      failed.push({ table: tableName, error: msg });
    }
  }

  return {
    success: true,
    moved,
    failed,
    dryRun: false,
    message: `이동 완료: ${moved.length}개, 실패: ${failed.length}개`,
  };
}

/**
 * GeoServer 로그 파일 마지막 N줄 읽기 (폴링용)
 * 웹 Admin LogPage와 동일: data_dir/logs/geoserver.log (logging.xml location 기준)
 */
export async function getGeoServerLog(params: { maxLines?: number } = {}) {
  const maxLines = Math.min(Math.max(Number(params?.maxLines) || 200, 1), 500);
  const projectRoot = process.cwd();
  const logPath = path.join(projectRoot, 'geoserver_modules', 'data_dir', 'logs', 'geoserver.log');

  try {
    if (!fs.existsSync(logPath)) {
      return { success: true, lines: [], path: logPath, message: '로그 파일이 없습니다.' };
    }
    const content = fs.readFileSync(logPath, 'utf-8');
    const allLines = content.split(/\r?\n/).filter((line) => line.trim().length > 0);
    const lines = allLines.slice(-maxLines);
    return { success: true, lines, path: logPath };
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    return { success: false, error: msg, lines: [], path: logPath };
  }
}

const EMD_RI_SCHEMA = 'public_layer';
/** emd 테이블 한글명 후보 (컬럼이 없으면 다음 시도) */
const EMD_LIST_NAME_COLUMNS = ['adm_nm', 'emd_nm', 'name', 'ri_nm'];
/** ri 테이블 표시명은 리명 컬럼 우선 (emd_nm 만 있으면 잘못된 라벨·빈 결과로 끊길 수 있음) */
const RI_LIST_NAME_COLUMNS = ['ri_nm', 'name', 'adm_nm', 'emd_nm'];

/**
 * geometry_columns.srid 이 0·NULL·음수면 PostGIS가 원본 SRID를 모름 → ST_Transform 불가.
 * 이 프로젝트는 행정경계·레이어 실좌표가 EPSG:5181인 경우가 많아 5181로 간주한다.
 */
function normalizedLayerSrid5181(catalogSrid: unknown): number {
  const n = Number(catalogSrid);
  if (catalogSrid == null || !Number.isFinite(n) || n <= 0) return 5181;
  return Math.floor(n);
}

/** geometry 컬럼명(따옴표 이스케이프만 된 식별자) 기준 5181 WKT·centroid SELECT 식 */
function sqlExprsGeometryTo5181Wkt(geomColEscaped: string, catalogSrid: unknown): { wktExpr: string; centroidExpr: string } {
  const srid = normalizedLayerSrid5181(catalogSrid);
  const col = `"${geomColEscaped}"`;
  if (srid === 5181) {
    return {
      wktExpr: `ST_AsText(${col})`,
      centroidExpr: `ST_X(ST_Centroid(${col})) AS center_x, ST_Y(ST_Centroid(${col})) AS center_y`,
    };
  }
  const g = `ST_SetSRID(${col}, ${srid})`;
  return {
    wktExpr: `ST_AsText(ST_Transform(${g}, 5181))`,
    centroidExpr: `ST_X(ST_Transform(ST_Centroid(${g}), 5181)) AS center_x, ST_Y(ST_Transform(ST_Centroid(${g}), 5181)) AS center_y`,
  };
}

export type EmdRiOption = { code: string; name: string };

/** 테이블에 실제 존재하는 컬럼명 집합 (information_schema 기준) */
async function getExistingColumns(schema: string, table: string): Promise<Set<string>> {
  const esc = (s: string) => s.replace(/'/g, "''");
  const res = await db.execute(
    sql.raw(
      `SELECT column_name FROM information_schema.columns
       WHERE table_schema = '${esc(schema)}' AND table_name = '${esc(table)}'`
    )
  );
  return new Set(
    (res.rows as Array<{ column_name?: string }>).map((r) => String(r.column_name ?? ''))
  );
}

/** ORDER BY 용 정렬 컬럼 — gid/ogc_fid 계열이 있으면 우선, 없으면 nameCol로 대체(하드코딩 "gid" 부재 시 전체 실패 방지) */
function pickOrderColumn(cols: Set<string>, nameCol: string): string {
  const candidates = ['gid', 'ogc_fid', 'objectid', 'fid'];
  const found = candidates.find((c) => cols.has(c));
  return found ?? nameCol;
}

/**
 * 읍면동(emd) 목록 조회. emd_cd, 이름 반환.
 */
export async function getPublicLayerSggNames(_params: Record<string, unknown> = {}) {
  const { fetchPublicLayerSggNames } = await import('@/lib/publicLayerSgg');
  const names = await fetchPublicLayerSggNames();
  return { names };
}

/** 주소 표시 접두 제거용 시도·시군구 (sgg LIMIT 1 + adm_sect_c→sidoCodes) */
export async function getPublicLayerAddressPrefixes(_params: Record<string, unknown> = {}) {
  const { fetchPublicLayerAddressPrefixes } = await import('@/lib/publicLayerSgg');
  return fetchPublicLayerAddressPrefixes();
}

/**
 * 읍면동(emd) 목록 조회. emd_cd, 이름 반환.
 */
export async function getEmdRiOptions(params: { schema?: string } = {}) {
  const schema = (params?.schema ?? EMD_RI_SCHEMA).trim() || EMD_RI_SCHEMA;
  const result: { emd: EmdRiOption[]; error?: string } = { emd: [] };

  let cols: Set<string>;
  try {
    cols = await getExistingColumns(schema, 'emd');
  } catch (e: unknown) {
    result.error = e instanceof Error ? e.message : String(e);
    return result;
  }

  for (const nameCol of EMD_LIST_NAME_COLUMNS) {
    if (!cols.has(nameCol)) continue;
    const orderCol = pickOrderColumn(cols, nameCol);
    try {
      const res = await db.execute(
        sql.raw(
          `SELECT "emd_cd" AS code, "${nameCol}" AS name FROM "${schema}"."emd"
           WHERE "${nameCol}" IS NOT NULL AND TRIM(COALESCE("${nameCol}"::text, '')) <> ''
           ORDER BY "${orderCol}"`
        )
      );
      const rows = (res.rows as { code: string; name: string }[]).map((r) => ({
        code: String(r?.code ?? '').trim(),
        name: String(r?.name ?? '').trim(),
      })).filter((r) => r.code && r.name);
      const seen = new Set<string>();
      result.emd = rows.filter((r) => {
        if (seen.has(r.code)) return false;
        seen.add(r.code);
        return true;
      });
      if (result.emd.length > 0) break;
    } catch (e: unknown) {
      result.error = e instanceof Error ? e.message : String(e);
      continue;
    }
  }

  if (result.emd.length === 0 && !result.error) {
    result.error = 'emd 목록을 가져오지 못했습니다.';
  }
  return result;
}

/**
 * 리(ri) 목록 조회. emdCode가 있으면 해당 읍면동(emd_cd)으로 시작하는 ri_cd만,
 * 없으면 전체 리(ri_nm) 옵션.
 */
export async function getRiOptionsByEmd(params: { schema?: string; emdCode?: string } = {}) {
  const schema = (params?.schema ?? EMD_RI_SCHEMA).trim() || EMD_RI_SCHEMA;
  const emdCode = String(params?.emdCode ?? '').trim();
  const result: { ri: EmdRiOption[]; error?: string } = { ri: [] };

  let cols: Set<string>;
  try {
    cols = await getExistingColumns(schema, 'ri');
  } catch (e: unknown) {
    result.error = e instanceof Error ? e.message : String(e);
    return result;
  }
  if (cols.size === 0) {
    result.error = `"${schema}"."ri" 테이블을 찾을 수 없습니다.`;
    return result;
  }

  const safeEmdCode = emdCode.replace(/'/g, "''");
  const whereEmd = emdCode
    ? `"ri_cd" LIKE '${safeEmdCode}' || '%' AND `
    : '';

  for (const nameCol of RI_LIST_NAME_COLUMNS) {
    if (!cols.has(nameCol)) continue;
    const orderCol = pickOrderColumn(cols, nameCol);
    try {
      const res = await db.execute(
        sql.raw(
          `SELECT "ri_cd" AS code, "${nameCol}" AS name FROM "${schema}"."ri"
           WHERE ${whereEmd}"${nameCol}" IS NOT NULL AND TRIM(COALESCE("${nameCol}"::text, '')) <> ''
           ORDER BY "${orderCol}"`
        )
      );
      const rows = (res.rows as { code: string; name: string }[]).map((r) => ({
        code: String(r?.code ?? '').trim(),
        name: String(r?.name ?? '').trim(),
      })).filter((r) => r.code && r.name);
      const seen = new Set<string>();
      result.ri = rows.filter((r) => {
        if (seen.has(r.code)) return false;
        seen.add(r.code);
        return true;
      });
      if (result.ri.length > 0) break;
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      result.error = msg;
      continue;
    }
  }

  return result;
}

/**
 * 읍면동(emd) 코드로 해당 행의 도형 WKT(5181) 조회. 지도 표시 및 공간 검색용.
 */
export async function getEmdGeometry(params: { schema?: string; emdCode: string } = { emdCode: '' }) {
  const schema = (params?.schema ?? EMD_RI_SCHEMA).trim() || EMD_RI_SCHEMA;
  const emdCode = String(params?.emdCode ?? '').trim();
  if (!emdCode) return { wkt: null as string | null, error: 'emdCode required' };

  const esc = (s: string) => s.replace(/'/g, "''");
  try {
    const gcRes = await db.execute(
      sql.raw(
        `SELECT f_geometry_column AS name, srid FROM geometry_columns
         WHERE f_table_schema = '${esc(schema)}' AND f_table_name = 'emd' LIMIT 1`
      )
    );
    const gcRow = gcRes.rows?.[0] as { name?: string; srid?: number } | undefined;
    if (!gcRow?.name) return { wkt: null, error: 'emd geometry column not found' };
    const geomCol = String(gcRow.name).trim().replace(/"/g, '""');
    const { wktExpr, centroidExpr } = sqlExprsGeometryTo5181Wkt(geomCol, gcRow.srid);
    const res = await db.execute(
      sql.raw(
        `SELECT ${wktExpr} AS wkt, ${centroidExpr} FROM "${schema.replace(/"/g, '""')}"."emd"
         WHERE "emd_cd" = '${esc(emdCode)}' LIMIT 1`
      )
    );
    const row = res.rows?.[0] as { wkt?: string; center_x?: number; center_y?: number } | undefined;
    const wkt = row?.wkt != null ? String(row.wkt).trim() : null;
    const center =
      row?.center_x != null && row?.center_y != null
        ? { x: Number(row.center_x), y: Number(row.center_y) }
        : null;
    return { wkt, center };
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    return { wkt: null, error: msg };
  }
}

/**
 * 그린 도형(EPSG:5181 WKT)과 겹치는 읍/면/동 이름·사업 구역 대비 위치 조회.
 * 필지분석 «도형 그리기» «대상»·경고 표시용.
 * 경계만 맞닿는(ST_Touches) 인접 읍면동은 이름 목록에서 제외한다.
 */
export async function getEmdNamesByWkt(params: { schema?: string; wkt: string } = { wkt: '' }) {
  const schema = (params?.schema ?? EMD_RI_SCHEMA).trim() || EMD_RI_SCHEMA;
  const wkt = String(params?.wkt ?? '').trim();
  if (!wkt) {
    return {
      names: [] as string[],
      projectScope: 'inside' as const,
      error: 'wkt required',
    };
  }

  const esc = (s: string) => s.replace(/'/g, "''");
  const qSchema = `"${schema.replace(/"/g, '""')}"`;
  try {
    const gcRes = await db.execute(
      sql.raw(
        `SELECT f_geometry_column AS name, srid FROM geometry_columns
         WHERE f_table_schema = '${esc(schema)}' AND f_table_name = 'emd' LIMIT 1`
      )
    );
    const gcRow = gcRes.rows?.[0] as { name?: string; srid?: number } | undefined;
    if (!gcRow?.name) {
      return { names: [] as string[], projectScope: 'inside' as const, error: 'emd geometry column not found' };
    }
    const geomCol = String(gcRow.name).trim().replace(/"/g, '""');
    const col = `"${geomCol}"`;
    const srid = normalizedLayerSrid5181(gcRow.srid);
    const emdGeom5181 =
      srid === 5181 ? `ST_SetSRID(${col}, 5181)` : `ST_Transform(ST_SetSRID(${col}, ${srid}), 5181)`;
    const projectUnion5181 =
      srid === 5181
        ? `ST_SetSRID(ST_Union(${col}), 5181)`
        : `ST_Transform(ST_SetSRID(ST_Union(${col}), ${srid}), 5181)`;
    const drawGeom = `ST_GeomFromText('${esc(wkt)}', 5181)`;

    const scopeRes = await db.execute(
      sql.raw(
        `WITH draw AS (
           SELECT ${drawGeom} AS geom
         ),
         project AS (
           SELECT ${projectUnion5181} AS geom
           FROM ${qSchema}."emd"
           WHERE ${col} IS NOT NULL
         )
         SELECT
           CASE
             WHEN p.geom IS NULL THEN 'inside'
             WHEN NOT ST_Intersects(d.geom, p.geom) THEN 'fully_outside'
             WHEN ST_Within(d.geom, p.geom) OR ST_CoveredBy(d.geom, p.geom) THEN 'inside'
             ELSE 'partially_outside'
           END AS project_scope
         FROM draw d
         CROSS JOIN project p`
      )
    );
    const scopeRow = scopeRes.rows?.[0] as { project_scope?: string } | undefined;
    const rawScope = String(scopeRow?.project_scope ?? 'inside');
    const projectScope =
      rawScope === 'fully_outside' || rawScope === 'partially_outside' ? rawScope : ('inside' as const);

    // 이름 컬럼 결정 (테이블에 실제 존재하는 첫 후보)
    const colRes = await db.execute(
      sql.raw(
        `SELECT column_name FROM information_schema.columns
         WHERE table_schema = '${esc(schema)}' AND table_name = 'emd'`
      )
    );
    const cols = new Set(
      (colRes.rows as Array<{ column_name?: string }>).map((r) => String(r.column_name ?? ''))
    );
    const nameCol = EMD_LIST_NAME_COLUMNS.find((c) => cols.has(c));
    if (!nameCol) {
      return { names: [] as string[], projectScope, error: 'emd name column not found' };
    }
    const nameColEsc = `"${nameCol.replace(/"/g, '""')}"`;

    const res = await db.execute(
      sql.raw(
        `SELECT DISTINCT ${nameColEsc} AS name
         FROM ${qSchema}."emd"
         WHERE ${col} IS NOT NULL
           AND ${nameColEsc} IS NOT NULL
           AND TRIM(COALESCE(${nameColEsc}::text, '')) <> ''
           AND ST_Intersects(${emdGeom5181}, ${drawGeom})
           AND NOT ST_Touches(${emdGeom5181}, ${drawGeom})
         ORDER BY name`
      )
    );
    const names = (res.rows as Array<{ name?: unknown }>)
      .map((r) => String(r.name ?? '').trim())
      .filter((s) => s.length > 0);
    return { names, projectScope, error: undefined as string | undefined };
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    return { names: [] as string[], projectScope: 'inside' as const, error: msg };
  }
}

/**
 * schema.emd 전체 읍면동 도형을 합쳐(union) 사업 시군구 외곽선 WKT(EPSG:5181)로 반환.
 * 필지분석 진입 시 지도에 대상 시군구 경계를 표시하는 용도.
 */
export async function getProjectEmdBoundary5181(params: { schema?: string } = {}) {
  const schema = (params?.schema ?? EMD_RI_SCHEMA).trim() || EMD_RI_SCHEMA;
  const esc = (s: string) => s.replace(/'/g, "''");
  try {
    const gcRes = await db.execute(
      sql.raw(
        `SELECT f_geometry_column AS name, srid FROM geometry_columns
         WHERE f_table_schema = '${esc(schema)}' AND f_table_name = 'emd' LIMIT 1`
      )
    );
    const gcRow = gcRes.rows?.[0] as { name?: string; srid?: number } | undefined;
    if (!gcRow?.name) return { wkt: null as string | null, error: 'emd geometry column not found' };
    const geomCol = String(gcRow.name).trim().replace(/"/g, '""');
    const col = `"${geomCol}"`;
    const srid = normalizedLayerSrid5181(gcRow.srid);
    const unionExpr =
      srid === 5181
        ? `ST_Union(${col})`
        : `ST_Transform(ST_SetSRID(ST_Union(${col}), ${srid}), 5181)`;
    const res = await db.execute(
      sql.raw(
        `SELECT ST_AsText(${unionExpr}) AS wkt FROM "${schema.replace(/"/g, '""')}"."emd"`
      )
    );
    const row = res.rows?.[0] as { wkt?: string } | undefined;
    const wkt = row?.wkt != null ? String(row.wkt).trim() : null;
    return { wkt };
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    return { wkt: null as string | null, error: msg };
  }
}

/**
 * schema.emd 테이블의 모든 읍면동 도형 envelope를 WGS84(4326) 경위도 bbox로 반환.
 * ITS CCTV 등 bbox 고정용 — geometry_columns 기준으로 SRID 처리(getEmdGeometry와 동일).
 */
export async function getEmdExtentWgs84(params: { schema?: string } = {}) {
  const schema = (params?.schema ?? EMD_RI_SCHEMA).trim() || EMD_RI_SCHEMA;
  const esc = (s: string) => s.replace(/'/g, "''");
  const qSchema = `"${schema.replace(/"/g, '""')}"`;
  try {
    const gcRes = await db.execute(
      sql.raw(
        `SELECT f_geometry_column AS name, srid FROM geometry_columns
         WHERE f_table_schema = '${esc(schema)}' AND f_table_name = 'emd' LIMIT 1`
      )
    );
    const gcRow = gcRes.rows?.[0] as { name?: string; srid?: number } | undefined;
    if (!gcRow?.name) {
      return { minX: null as number | null, maxX: null, minY: null, maxY: null, error: 'emd geometry column not found' };
    }
    const geomCol = String(gcRow.name).trim().replace(/"/g, '""');
    const colRef = `"${geomCol}"`;
    const srid = normalizedLayerSrid5181(gcRow.srid);

    const res = await db.execute(
      sql.raw(
        `SELECT
           ST_XMin(env4326)::float8 AS min_x,
           ST_XMax(env4326)::float8 AS max_x,
           ST_YMin(env4326)::float8 AS min_y,
           ST_YMax(env4326)::float8 AS max_y
         FROM (
           SELECT ST_Transform(ST_SetSRID(ST_Extent(${colRef}), ${srid}), 4326) AS env4326
           FROM ${qSchema}."emd"
           WHERE ${colRef} IS NOT NULL
         ) sub
         WHERE env4326 IS NOT NULL`
      )
    );
    const row = res.rows?.[0] as
      | { min_x?: unknown; max_x?: unknown; min_y?: unknown; max_y?: unknown }
      | undefined;
    if (!row) {
      return {
        minX: null as number | null,
        maxX: null,
        minY: null,
        maxY: null,
        error: 'emd 테이블에 유효한 도형이 없거나 범위를 계산할 수 없습니다.',
      };
    }
    const minX = Number(row.min_x);
    const maxX = Number(row.max_x);
    const minY = Number(row.min_y);
    const maxY = Number(row.max_y);
    if (![minX, maxX, minY, maxY].every((n) => Number.isFinite(n))) {
      return { minX: null, maxX: null, minY: null, maxY: null, error: 'emd 범위 좌표가 유효하지 않습니다.' };
    }
    if (minX >= maxX || minY >= maxY) {
      return { minX: null, maxX: null, minY: null, maxY: null, error: 'emd envelope 가 역전되었습니다.' };
    }
    return { minX, maxX, minY, maxY, error: undefined as string | undefined };
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    return { minX: null, maxX: null, minY: null, maxY: null, error: msg };
  }
}

/**
 * schema.emd 모든 도형의 envelope 를 EPSG:5181 평면으로 반환.
 * EMD 도형이 5181 로 저장되어 있으므로 `ST_Extent` 를 5181 그대로 사용. SRID 가 다르면 5181 로 변환.
 */
export async function getEmdExtent5181(params: { schema?: string } = {}) {
  const schema = (params?.schema ?? EMD_RI_SCHEMA).trim() || EMD_RI_SCHEMA;
  const esc = (s: string) => s.replace(/'/g, "''");
  const qSchema = `"${schema.replace(/"/g, '""')}"`;
  try {
    const gcRes = await db.execute(
      sql.raw(
        `SELECT f_geometry_column AS name, srid FROM geometry_columns
         WHERE f_table_schema = '${esc(schema)}' AND f_table_name = 'emd' LIMIT 1`
      )
    );
    const gcRow = gcRes.rows?.[0] as { name?: string; srid?: number } | undefined;
    if (!gcRow?.name) {
      return { minX: null as number | null, maxX: null, minY: null, maxY: null, error: 'emd geometry column not found' };
    }
    const geomCol = String(gcRow.name).trim().replace(/"/g, '""');
    const colRef = `"${geomCol}"`;
    const srid = normalizedLayerSrid5181(gcRow.srid);
    const env5181Expr =
      srid === 5181
        ? `ST_SetSRID(ST_Extent(${colRef}), 5181)`
        : `ST_Transform(ST_SetSRID(ST_Extent(${colRef}), ${srid}), 5181)`;
    const res = await db.execute(
      sql.raw(
        `SELECT
           ST_XMin(env5181)::float8 AS min_x,
           ST_XMax(env5181)::float8 AS max_x,
           ST_YMin(env5181)::float8 AS min_y,
           ST_YMax(env5181)::float8 AS max_y
         FROM (
           SELECT ${env5181Expr} AS env5181
           FROM ${qSchema}."emd"
           WHERE ${colRef} IS NOT NULL
         ) sub
         WHERE env5181 IS NOT NULL`
      )
    );
    const row = res.rows?.[0] as
      | { min_x?: unknown; max_x?: unknown; min_y?: unknown; max_y?: unknown }
      | undefined;
    if (!row) {
      return {
        minX: null as number | null,
        maxX: null,
        minY: null,
        maxY: null,
        error: 'emd 테이블에 유효한 도형이 없거나 범위를 계산할 수 없습니다.',
      };
    }
    const minX = Number(row.min_x);
    const maxX = Number(row.max_x);
    const minY = Number(row.min_y);
    const maxY = Number(row.max_y);
    if (![minX, maxX, minY, maxY].every((n) => Number.isFinite(n))) {
      return { minX: null, maxX: null, minY: null, maxY: null, error: 'emd 5181 범위 좌표가 유효하지 않습니다.' };
    }
    if (minX >= maxX || minY >= maxY) {
      return { minX: null, maxX: null, minY: null, maxY: null, error: 'emd 5181 envelope 가 역전되었습니다.' };
    }
    return { minX, maxX, minY, maxY, error: undefined as string | undefined };
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    return { minX: null, maxX: null, minY: null, maxY: null, error: msg };
  }
}

/**
 * 리(ri) 코드로 해당 행의 도형 WKT(5181) 조회. 지도 표시 및 공간 검색용.
 */
export async function getRiGeometry(params: { schema?: string; riCode: string } = { riCode: '' }) {
  const schema = (params?.schema ?? EMD_RI_SCHEMA).trim() || EMD_RI_SCHEMA;
  const riCode = String(params?.riCode ?? '').trim();
  if (!riCode) return { wkt: null as string | null, error: 'riCode required' };

  const esc = (s: string) => s.replace(/'/g, "''");
  try {
    const gcRes = await db.execute(
      sql.raw(
        `SELECT f_geometry_column AS name, srid FROM geometry_columns
         WHERE f_table_schema = '${esc(schema)}' AND f_table_name = 'ri' LIMIT 1`
      )
    );
    const gcRow = gcRes.rows?.[0] as { name?: string; srid?: number } | undefined;
    if (!gcRow?.name) return { wkt: null, error: 'ri geometry column not found' };
    const geomCol = String(gcRow.name).trim().replace(/"/g, '""');
    const { wktExpr, centroidExpr } = sqlExprsGeometryTo5181Wkt(geomCol, gcRow.srid);
    const res = await db.execute(
      sql.raw(
        `SELECT ${wktExpr} AS wkt, ${centroidExpr} FROM "${schema.replace(/"/g, '""')}"."ri"
         WHERE "ri_cd" = '${esc(riCode)}' LIMIT 1`
      )
    );
    const row = res.rows?.[0] as { wkt?: string; center_x?: number; center_y?: number } | undefined;
    const wkt = row?.wkt != null ? String(row.wkt).trim() : null;
    const center =
      row?.center_x != null && row?.center_y != null
        ? { x: Number(row.center_x), y: Number(row.center_y) }
        : null;
    return { wkt, center };
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    return { wkt: null, error: msg };
  }
}

/**
 * EPSG:5181 WKT 여러 개를 DB에서 합쳐 단일 도형 WKT로 반환(지도·공간검색용).
 * 빈 항목·실패 시 null.
 */
export async function unionWkts5181(params: { wkts?: string[] } = {}) {
  const wkts = Array.isArray(params?.wkts)
    ? params.wkts.map((w) => String(w ?? '').trim()).filter(Boolean)
    : [];
  if (wkts.length === 0) return { wkt: null as string | null, error: 'wkts required' as string | undefined };
  if (wkts.length === 1) {
    return { wkt: wkts[0], center: null as { x: number; y: number } | null };
  }
  const max = 30;
  if (wkts.length > max) {
    return { wkt: null, error: `wkts length exceeds ${max}` };
  }
  const esc = (s: string) => s.replace(/\\/g, '\\\\').replace(/'/g, "''");
  const geomExprs = wkts.map((w) => `ST_SetSRID(ST_GeomFromText('${esc(w)}'), 5181)`);
  const arr = geomExprs.join(', ');
  const q = `SELECT ST_AsText(ST_UnaryUnion(ST_Collect(ARRAY[${arr}]::geometry[]))) AS wkt,
    ST_X(ST_Centroid(ST_UnaryUnion(ST_Collect(ARRAY[${arr}]::geometry[])))) AS center_x,
    ST_Y(ST_Centroid(ST_UnaryUnion(ST_Collect(ARRAY[${arr}]::geometry[])))) AS center_y`;
  try {
    const res = await db.execute(sql.raw(q));
    const row = res.rows?.[0] as { wkt?: string; center_x?: number; center_y?: number } | undefined;
    const wkt = row?.wkt != null ? String(row.wkt).trim() : null;
    const center =
      row?.center_x != null && row?.center_y != null
        ? { x: Number(row.center_x), y: Number(row.center_y) }
        : null;
    return { wkt, center };
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    return { wkt: null, error: msg };
  }
}

/** 데이터 선택(테이블/필드/값) 검색 스키마. defineLayer·GeoServer 레이어와 동일하게 layer 스키마 사용 */
const DATA_SELECT_SCHEMA = 'layer';

const DATA_SELECT_TABLES_JSON_PATH = path.join(process.cwd(), 'src', 'config', 'defineLayer', 'tables.json');

/**
 * 데이터 선택용 테이블 목록. tables.json(defineLayer)의 define_table_shp_type이 POLYGON/MULTIPOLYGON인 테이블만 반환.
 */
export async function getDataSelectTableList(params: { schema?: string } = {}) {
  const schema = (params?.schema ?? DATA_SELECT_SCHEMA).trim() || DATA_SELECT_SCHEMA;
  try {
    if (!fs.existsSync(DATA_SELECT_TABLES_JSON_PATH)) {
      return { tables: [], error: 'tables.json not found' };
    }
    const raw = fs.readFileSync(DATA_SELECT_TABLES_JSON_PATH, 'utf-8');
    const arr = JSON.parse(raw);
    if (!Array.isArray(arr)) return { tables: [], error: 'Invalid tables.json format' };
    const shpTypeUpper = (v: unknown) => String(v ?? '').trim().toUpperCase();
    const polygonTypes = new Set(['POLYGON', 'MULTIPOLYGON']);
    const schemaUpper = schema.toUpperCase();
    const tables = (arr as { define_table_name?: string; define_table_schema?: string; define_table_shp_type?: string }[])
      .filter(
        (r) =>
          (shpTypeUpper(r.define_table_schema) || 'LAYER') === schemaUpper &&
          polygonTypes.has(shpTypeUpper(r.define_table_shp_type))
      )
      .map((r) => String(r.define_table_name ?? '').trim())
      .filter(Boolean);
    tables.sort((a, b) => a.localeCompare(b));
    return { tables: [...new Set(tables)] };
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    return { tables: [], error: msg };
  }
}

/**
 * 데이터 선택용 필드(컬럼) 목록
 */
export async function getDataSelectFieldList(params: { schema?: string; table: string } = { table: '' }) {
  const schema = (params?.schema ?? DATA_SELECT_SCHEMA).trim() || DATA_SELECT_SCHEMA;
  const table = String(params?.table ?? '').trim();
  if (!table) return { fields: [] };
  const safeTable = table.replace(/'/g, "''");
  try {
    const res = await db.execute(
      sql.raw(
        `SELECT column_name AS name FROM information_schema.columns
         WHERE table_schema = '${schema.replace(/'/g, "''")}' AND table_name = '${safeTable}'
         ORDER BY ordinal_position`
      )
    );
    return { fields: (res.rows as { name: string }[]).map((r) => String(r?.name ?? '').trim()).filter(Boolean) };
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    return { fields: [], error: msg };
  }
}

/** layer 등 스키마 테이블의 컬럼명·데이터타입 (defineLayer 필드 자동 생성용) */
export async function getTableColumnInfo(params: { schema: string; table: string }): Promise<{
  success: boolean;
  columns: Array<{ name: string; dataType: string }>;
  error?: string;
}> {
  const schema = String(params?.schema ?? '').trim();
  const table = String(params?.table ?? '').trim();
  if (!schema || !table) return { success: false, columns: [] };
  const safeSchema = schema.replace(/'/g, "''");
  const safeTable = table.replace(/'/g, "''");
  try {
    const res = await db.execute(
      sql.raw(
        `SELECT column_name AS name, data_type AS data_type
         FROM information_schema.columns
         WHERE table_schema = '${safeSchema}' AND table_name = '${safeTable}'
         ORDER BY ordinal_position`
      )
    );
    const columns = (res.rows as Array<{ name: string; data_type: string }>).map((r) => ({
      name: String(r?.name ?? '').trim(),
      dataType: String(r?.data_type ?? '').trim(),
    })).filter((r) => r.name.length > 0);
    return { success: true, columns };
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    return { success: false, columns: [], error: msg };
  }
}

/**
 * 데이터 선택용 필드 값 목록 (DISTINCT, 필터 선택용)
 */
export async function getDataSelectValueList(params: { schema?: string; table: string; field: string } = { table: '', field: '' }) {
  const schema = (params?.schema ?? DATA_SELECT_SCHEMA).trim() || DATA_SELECT_SCHEMA;
  const table = String(params?.table ?? '').trim();
  const field = String(params?.field ?? '').trim();
  if (!table || !field) return { values: [] };
  const safeSchema = schema.replace(/"/g, '""');
  const safeTable = table.replace(/"/g, '""');
  const safeField = field.replace(/"/g, '""');
  try {
    const res = await db.execute(
      sql.raw(
        `SELECT DISTINCT "${safeField}" AS val FROM "${safeSchema}"."${safeTable}"
         WHERE "${safeField}" IS NOT NULL AND TRIM(COALESCE("${safeField}"::text, '')) <> ''
         ORDER BY 1 LIMIT 500`
      )
    );
    return { values: (res.rows as { val: string }[]).map((r) => String(r?.val ?? '').trim()).filter(Boolean) };
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    return { values: [], error: msg };
  }
}

/**
 * 테이블/필드/값 조건에 맞는 행들의 도형을 합쳐 WKT(5181)와 중심점 반환. 지도 표시 및 공간 검색용.
 */
export async function getGeometryByFieldValue(params: {
  schema?: string;
  table: string;
  field: string;
  value: string;
} = { table: '', field: '', value: '' }) {
  const schema = (params?.schema ?? DATA_SELECT_SCHEMA).trim() || DATA_SELECT_SCHEMA;
  const table = String(params?.table ?? '').trim();
  const field = String(params?.field ?? '').trim();
  const value = String(params?.value ?? '').trim();
  if (!table || !field) return { wkt: null as string | null, center: null, error: 'table and field required' };

  const esc = (s: string) => s.replace(/'/g, "''");
  try {
    const gcRes = await db.execute(
      sql.raw(
        `SELECT f_geometry_column AS name, srid FROM geometry_columns
         WHERE f_table_schema = '${esc(schema)}' AND f_table_name = '${esc(table)}' LIMIT 1`
      )
    );
    const gcRow = gcRes.rows?.[0] as { name?: string; srid?: number } | undefined;
    if (!gcRow?.name) return { wkt: null, center: null, error: 'geometry column not found' };
    const geomCol = String(gcRow.name).trim().replace(/"/g, '""');
    const srid = normalizedLayerSrid5181(gcRow.srid);
    const safeSchema = schema.replace(/"/g, '""');
    const safeTable = table.replace(/"/g, '""');
    const safeField = field.replace(/"/g, '""');
    const col = `"${geomCol}"`;
    const geomCore5181 =
      srid === 5181
        ? `ST_SetSRID(ST_Union(${col}), 5181)`
        : `ST_Transform(ST_SetSRID(ST_Union(${col}), ${srid}), 5181)`;
    const geomUnion = `ST_SimplifyPreserveTopology(${geomCore5181}, 5)`;
    const wktExpr = `ST_AsText(${geomUnion})`;
    const centroidExpr = `ST_X(ST_Centroid(${geomUnion})) AS center_x, ST_Y(ST_Centroid(${geomUnion})) AS center_y`;
    const res = await db.execute(
      sql.raw(
        `SELECT ${wktExpr} AS wkt, ${centroidExpr} FROM "${safeSchema}"."${safeTable}"
         WHERE "${safeField}" = '${esc(value)}'`
      )
    );
    const row = res.rows?.[0] as { wkt?: string; center_x?: number; center_y?: number } | undefined;
    const wkt = row?.wkt != null ? String(row.wkt).trim() : null;
    const center =
      row?.center_x != null && row?.center_y != null
        ? { x: Number(row.center_x), y: Number(row.center_y) }
        : null;
    return { wkt, center };
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    return { wkt: null, center: null, error: msg };
  }
}

const DEFINE_LAYER_FIELDS_DIR = path.join(process.cwd(), 'src', 'config', 'defineLayer', 'fields');
function readDefineCodesFile(tableName: string, fieldName: string): unknown[] {
  const safe = `${tableName}__${fieldName}`.replace(/[^a-zA-Z0-9_-]/g, '');
  return readDefineLayerCodes(safe);
}
const LAYER_SETUP_SKIP_COLUMNS = new Set(['ogc_fid', 'geom', 'extra']);

export type LayerSetupIssueType =
  | 'geoserver_layer'
  | 'geoserver_style'
  | 'define_layer'
  | 'define_field'
  | 'define_code'
  | 'temp_sync_table'
  | 'schema_mismatch';

/** SHP 업로드 비교/조회용 임시 테이블(_sync_*, _sync_shpread_*) */
function isShpSyncTempTableName(tableName: string): boolean {
  return tableName.startsWith('_sync_');
}

/** 스키마 재생성 임시·백업 테이블(_rctmp_*) — 오류수정 목록에 올리지 않음 */
function isShpSchemaRecreateTempTableName(tableName: string): boolean {
  const n = String(tableName ?? '').trim().toLowerCase();
  return n.startsWith('_rctmp_') || n.endsWith('_rctmp');
}

function normalizeLayerSchema(value: unknown): 'layer' | 'public_layer' {
  return String(value ?? '').trim() === 'public_layer' ? 'public_layer' : 'layer';
}

export type LayerSetupIssueRow = {
  rowKey: string;
  /** DB에 실제로 있는 스키마 */
  schema: 'layer' | 'public_layer';
  tableName: string;
  korName: string;
  group: string;
  shpType: string;
  source: string;
  issues: LayerSetupIssueType[];
  missingFields: string[];
  missingCodeFields: string[];
  /** 레이어 설정(Layer)의 정의 스키마. schema_mismatch 시 이동/잔여 판정 기준 */
  defineSchema?: 'layer' | 'public_layer';
  /**
   * schema_mismatch 처리:
   * - move: 정의 스키마로 ALTER SET SCHEMA
   * - drop: 정의 스키마에 정상본이 있어 잘못된 스키마 잔여만 DROP
   */
  schemaMismatchAction?: 'move' | 'drop';
};

function readDefineFieldsFile(tableName: string): Record<string, unknown>[] {
  const safe = String(tableName).replace(/[^a-zA-Z0-9_-]/g, '');
  const filePath = path.join(DEFINE_LAYER_FIELDS_DIR, `table_${safe}.json`);
  try {
    if (!fs.existsSync(filePath)) return [];
    const raw = fs.readFileSync(filePath, 'utf-8');
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

async function loadAllLayerSchemaColumns(): Promise<
  Map<string, Array<{ name: string; dataType: string }>>
> {
  const map = new Map<string, Array<{ name: string; dataType: string }>>();
  try {
    const res = await db.execute(
      sql.raw(
        `SELECT table_schema AS schema, table_name AS table_name, column_name AS name, data_type AS data_type
         FROM information_schema.columns
         WHERE table_schema IN ('layer', 'public_layer')
         ORDER BY table_schema, table_name, ordinal_position`
      )
    );
    for (const row of res.rows as Array<{ schema?: string; table_name?: string; name?: string; data_type?: string }>) {
      const schema = String(row.schema ?? '').trim();
      const table = String(row.table_name ?? '').trim();
      const name = String(row.name ?? '').trim();
      if (!schema || !table || !name) continue;
      const key = `${schema}:${table.toLowerCase()}`;
      if (!map.has(key)) map.set(key, []);
      map.get(key)!.push({ name, dataType: String(row.data_type ?? '').trim() });
    }
  } catch {
    // empty map — per-table fallback in scan
  }
  return map;
}

/**
 * 레이어 목록 탭과 동일 기준(DB 테이블 전체)으로 설정 누락·오류 스캔
 */
export async function scanLayerSetupIssues(params: { url?: string } = {}) {
  const baseUrl = resolveGeoServerFetchBase(params?.url);

  try {
    const [listRes, defineRes, geomLayerRes, geomPublicRes, styleInfoRes, allColumns, geoServerStyleNames] =
      await Promise.all([
        getLayerTableList(),
        getDefineLayerTables(),
        getLayerTableGeometryTypes({ schema: 'layer' }),
        getLayerTableGeometryTypes({ schema: 'public_layer' }),
        getGeoServerLayersWithStyleInfo({ url: baseUrl }),
        loadAllLayerSchemaColumns(),
        getGeoServerStyleNameSet(baseUrl),
      ]);

    if (!listRes.success) {
      return { success: false, error: listRes.error ?? 'DB 테이블 목록 조회 실패', layers: [] as LayerSetupIssueRow[], issueCount: 0 };
    }

    const defineTables = defineRes.success && defineRes.tables?.length ? defineRes.tables : [];
    const defineByKey = new Map<string, Record<string, unknown>>();
    const defineByName = new Map<string, Record<string, unknown>>();
    for (const t of defineTables) {
      const name = String((t as Record<string, unknown>).define_table_name ?? '').trim();
      if (!name) continue;
      const schema = normalizeLayerSchema((t as Record<string, unknown>).define_table_schema);
      defineByKey.set(`${schema}:${name.toLowerCase()}`, t as Record<string, unknown>);
      if (!defineByName.has(name.toLowerCase())) {
        defineByName.set(name.toLowerCase(), t as Record<string, unknown>);
      }
    }

    const styleInfoMap: Record<string, { published: boolean; hasCssStyle: boolean }> = {};
    if (styleInfoRes.success && Array.isArray(styleInfoRes.layers)) {
      for (const layer of styleInfoRes.layers) {
        if (layer.name) {
          const key = String(layer.name).toLowerCase();
          styleInfoMap[key] = {
            published: layer.published ?? false,
            hasCssStyle: layer.hasCssStyle ?? false,
          };
        }
      }
    }

    const geomTypes: Record<string, string> = {
      ...((geomLayerRes as { types?: Record<string, string> }).types ?? {}),
      ...((geomPublicRes as { types?: Record<string, string> }).types ?? {}),
    };

    const dbTableKeys = new Set<string>();
    for (const t of listRes.tables ?? []) {
      if (t.schema !== 'layer' && t.schema !== 'public_layer') continue;
      const name = String(t.table ?? '').trim();
      if (!name) continue;
      const sch = t.schema === 'public_layer' ? 'public_layer' : 'layer';
      dbTableKeys.add(`${sch}:${name.toLowerCase()}`);
    }

    const layers: LayerSetupIssueRow[] = [];

    for (const t of listRes.tables ?? []) {
      if (t.schema !== 'layer' && t.schema !== 'public_layer') continue;
      const schema = t.schema === 'public_layer' ? 'public_layer' : 'layer';
      const tableName = String(t.table ?? '').trim();
      if (!tableName) continue;

      // 스키마 재생성 임시 테이블 — 오류수정에 노출하지 않음
      if (isShpSchemaRecreateTempTableName(tableName)) continue;

      const defineKey = `${schema}:${tableName.toLowerCase()}`;

      // SHP 비교 잔여 임시 테이블 — 정의/GeoServer 이슈로 취급하지 않고 삭제 대상으로만 노출
      if (isShpSyncTempTableName(tableName)) {
        layers.push({
          rowKey: defineKey,
          schema,
          tableName,
          korName: '',
          group: '',
          shpType: '',
          source: '',
          issues: ['temp_sync_table'],
          missingFields: [],
          missingCodeFields: [],
        });
        continue;
      }

      const defineExact = defineByKey.get(defineKey);
      const defineByTableName = defineByName.get(tableName.toLowerCase());
      let define = defineExact;
      let defineSchema: 'layer' | 'public_layer' | undefined = defineExact
        ? schema
        : undefined;
      let schemaMismatchAction: 'move' | 'drop' | undefined;
      const issues: LayerSetupIssueType[] = [];
      const missingFields: string[] = [];
      const missingCodeFields: string[] = [];

      if (!defineExact && defineByTableName) {
        const targetSchema = normalizeLayerSchema(defineByTableName.define_table_schema);
        if (targetSchema !== schema) {
          issues.push('schema_mismatch');
          define = defineByTableName;
          defineSchema = targetSchema;
          // 정의 스키마에 정상본이 있으면 이동 불가 → 잘못된 스키마 잔여 DROP
          schemaMismatchAction = dbTableKeys.has(`${targetSchema}:${tableName.toLowerCase()}`)
            ? 'drop'
            : 'move';
          if (schemaMismatchAction === 'drop') {
            const shpType =
              String(define?.define_table_shp_type ?? '').trim() ||
              String(geomTypes[tableName] ?? geomTypes[tableName.toLowerCase()] ?? '').trim();
            layers.push({
              rowKey: defineKey,
              schema,
              tableName,
              korName: String(define?.define_table_kor_name ?? '').trim(),
              group: String(define?.define_table_group ?? '').trim(),
              shpType,
              source: String(define?.define_table_source ?? '').trim(),
              issues: ['schema_mismatch'],
              missingFields: [],
              missingCodeFields: [],
              defineSchema,
              schemaMismatchAction: 'drop',
            });
            continue;
          }
        } else {
          define = defineByTableName;
          defineSchema = targetSchema;
        }
      } else if (!defineExact) {
        issues.push('define_layer');
      }

      const colKey = `${schema}:${tableName.toLowerCase()}`;
      let dbColumns = allColumns.get(colKey) ?? [];
      if (dbColumns.length === 0) {
        const colRes = await getTableColumnInfo({ schema, table: tableName });
        dbColumns = colRes.success ? colRes.columns : [];
      }
      const dbFieldNames = dbColumns
        .map((c) => c.name.toLowerCase())
        .filter((n) => n && !LAYER_SETUP_SKIP_COLUMNS.has(n));

      const defineFields = readDefineFieldsFile(tableName);
      const defineFieldNames = new Set(
        defineFields.map((f) => String(f.define_field_name ?? '').trim().toLowerCase()).filter(Boolean)
      );

      for (const name of dbFieldNames) {
        if (!defineFieldNames.has(name)) missingFields.push(name);
      }
      if (missingFields.length > 0) issues.push('define_field');

      for (const f of defineFields) {
        if (String(f.define_field_type ?? '').toUpperCase() !== 'CODE') continue;
        const fieldName = String(f.define_field_name ?? '').trim();
        if (!fieldName) continue;
        const codes = readDefineCodesFile(tableName, fieldName);
        if (codes.length === 0) missingCodeFields.push(fieldName);
      }
      if (missingCodeFields.length > 0) issues.push('define_code');

      const styleInfo = styleInfoMap[tableName.toLowerCase()];
      const published = styleInfo?.published ?? false;
      let hasCssStyle = styleInfo?.hasCssStyle ?? false;
      if (!hasCssStyle) {
        hasCssStyle = geoServerStyleNames.has(tableName.toLowerCase());
      }
      if (!published) issues.push('geoserver_layer');
      if (!hasCssStyle) issues.push('geoserver_style');

      if (issues.length === 0) continue;

      const shpType =
        String(define?.define_table_shp_type ?? '').trim() ||
        String(geomTypes[tableName] ?? geomTypes[tableName.toLowerCase()] ?? '').trim();

      layers.push({
        rowKey: defineKey,
        schema,
        tableName,
        korName: String(define?.define_table_kor_name ?? '').trim(),
        group: String(define?.define_table_group ?? '').trim(),
        shpType,
        source: String(define?.define_table_source ?? '').trim(),
        issues,
        missingFields,
        missingCodeFields,
        defineSchema,
        schemaMismatchAction,
      });
    }

    return { success: true, layers, issueCount: layers.length };
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    return { success: false, error: msg, layers: [] as LayerSetupIssueRow[], issueCount: 0 };
  }
}

async function writeDefineCodesFile(tableName: string, fieldName: string, codes: unknown[]) {
  const safe = `${tableName}__${fieldName}`.replace(/[^a-zA-Z0-9_-]/g, '');
  writeDefineLayerCodes(safe, codes);
}

/** CODE 필드 코드 정의를 DB DISTINCT 값으로 생성 (값 없으면 미분류 1건) */
export async function syncDefineCodesFromDb(params: {
  schema: 'layer' | 'public_layer';
  tableName: string;
  fieldName: string;
}) {
  const schema = params.schema === 'public_layer' ? 'public_layer' : 'layer';
  const tableName = String(params.tableName ?? '').trim();
  const fieldName = String(params.fieldName ?? '').trim();
  if (!tableName || !fieldName) return { success: false, error: 'tableName, fieldName이 필요합니다.' };

  try {
    const valRes = await getDataSelectValueList({ schema, table: tableName, field: fieldName });
    const values = Array.isArray(valRes.values) ? valRes.values.filter(Boolean) : [];
    const codes =
      values.length > 0
        ? values.map((v, i) => ({
            define_code_key: String(90000 + i),
            define_code_field_key: '',
            define_code_name: v,
            define_code_kor_name: v,
          }))
        : [
            {
              define_code_key: '90000',
              define_code_field_key: '',
              define_code_name: '000',
              define_code_kor_name: '미분류',
            },
          ];
    await writeDefineCodesFile(tableName, fieldName, codes);
    return { success: true, count: codes.length };
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    return { success: false, error: msg };
  }
}

/** 세션 사용자 → `usrId(usrName)` (이름 없으면 usrId만) */
async function resolveAutofixOperatorLabel(): Promise<string | null> {
  const usrId = await getSessionUsrId();
  if (!usrId) return null;
  try {
    const [row] = await db
      .select({ usrName: usr.usrName })
      .from(usr)
      .where(eq(usr.usrId, usrId))
      .limit(1);
    const name = row?.usrName?.trim();
    return name ? `${usrId}(${name})` : usrId;
  } catch {
    return usrId;
  }
}

/**
 * 자동 수정 결과 → GGNR_DATA_DIR/autofix_log/YYYYMMDD_HHmmss_테이블명.log
 */
function writeLayerSetupAutofixLog(p: {
  tableName: string;
  schema: string;
  issues: LayerSetupIssueType[];
  fixed: string[];
  errors: string[];
  success: boolean;
  defineSchema?: string;
  schemaMismatchAction?: string;
  missingCodeFields?: string[];
  group?: string;
  geometryType?: string;
  /** 작업자 표시 — `usrId(usrName)` */
  operator?: string | null;
  /** 실제 실행 SQL·REST·파일 작업 등 */
  actions?: string[];
  /** 실행으로 변경된 DB·파일·GeoServer 대상 */
  changes?: Array<{ kind: 'db' | 'file' | 'geoserver'; label: string }>;
}): { logPath?: string; logError?: string } {
  const issueLabel = (k: string) =>
    (
      {
        schema_mismatch: '스키마 불일치',
        geoserver_layer: 'GeoServer Layer 없음',
        geoserver_style: 'GeoServer Style 없음',
        define_layer: '레이어 설정 (Layer) 누락',
        define_field: '레이어 설정 (Field) 누락',
        define_code: '레이어 설정 (Code) 누락',
        temp_sync_table: 'SHP 임시 테이블 잔여',
      } as Record<string, string>
    )[k] ?? k;

  try {
    const now = new Date();
    const pad2 = (n: number) => String(n).padStart(2, '0');
    const ts = `${now.getFullYear()}${pad2(now.getMonth() + 1)}${pad2(now.getDate())}_${pad2(now.getHours())}${pad2(now.getMinutes())}${pad2(now.getSeconds())}`;
    const safeTable = String(p.tableName).replace(/[^a-zA-Z0-9_-]/g, '_') || 'unknown';
    const dir = ensureAutofixLogDirSync();
    const fileName = `${ts}_${safeTable}.log`;
    const abs = path.join(dir, fileName);

    const lines: string[] = [
      '=== 레이어 설정 오류 자동 수정 ===',
      `일시: ${now.toLocaleString('ko-KR')}`,
      `작업자: ${p.operator?.trim() || '-'}`,
      `결과: ${p.success ? '성공' : '실패'}`,
      `스키마: ${p.schema}`,
      `테이블: ${p.tableName}`,
    ];
    if (p.group?.trim()) lines.push(`그룹: ${p.group.trim()}`);
    if (p.geometryType?.trim()) lines.push(`도형: ${p.geometryType.trim()}`);
    if (p.defineSchema) lines.push(`정의 스키마: ${p.defineSchema}`);
    if (p.schemaMismatchAction) lines.push(`스키마 불일치 처리: ${p.schemaMismatchAction}`);
    lines.push('');
    lines.push(
      `감지 오류: ${
        p.issues.length > 0 ? p.issues.map(issueLabel).join(', ') : '(없음)'
      }`
    );
    if (p.missingCodeFields && p.missingCodeFields.length > 0) {
      lines.push(`누락 코드 필드: ${p.missingCodeFields.join(', ')}`);
    }
    lines.push(
      `수정 완료: ${
        p.fixed.length > 0 ? p.fixed.map(issueLabel).join(', ') : '(없음)'
      }`
    );

    lines.push('');
    lines.push('======== 실행 상세 ========');
    lines.push('');
    if (p.actions && p.actions.length > 0) {
      p.actions.forEach((a, i) => {
        const text = String(a ?? '').trim();
        const colon = text.indexOf(':');
        if (colon > 0 && colon < 24) {
          const kind = text.slice(0, colon).trim();
          const body = text.slice(colon + 1).trim();
          if (!body) {
            lines.push(`${i + 1}. [${kind}]`);
            return;
          }
          const bodyLines = body.split(/\n/);
          lines.push(`${i + 1}. [${kind}] ${bodyLines[0]}`);
          for (let j = 1; j < bodyLines.length; j++) {
            lines.push(`   ${bodyLines[j]}`);
          }
        } else {
          lines.push(`${i + 1}. ${text}`);
        }
      });
    } else {
      lines.push('(기록된 실행 단계 없음)');
    }

    lines.push('');
    lines.push('======== 변경 목록 ========');
    lines.push('');
    const changeList = p.changes ?? [];
    const dbChanges = changeList.filter((c) => c.kind === 'db');
    const fileChanges = changeList.filter((c) => c.kind === 'file');
    const gsChanges = changeList.filter((c) => c.kind === 'geoserver');
    if (changeList.length === 0) {
      lines.push('(변경된 대상 없음)');
    } else {
      if (dbChanges.length > 0) {
        lines.push('');
        lines.push('[DB]');
        for (const c of dbChanges) lines.push(`  - ${c.label}`);
      }
      if (fileChanges.length > 0) {
        lines.push('');
        lines.push('[파일]');
        for (const c of fileChanges) lines.push(`  - ${c.label}`);
      }
      if (gsChanges.length > 0) {
        lines.push('');
        lines.push('[GeoServer]');
        for (const c of gsChanges) lines.push(`  - ${c.label}`);
      }
    }

    if (p.errors.length > 0) {
      lines.push('');
      lines.push('실패/오류:');
      for (const err of p.errors) lines.push(`  - ${err}`);
    }
    lines.push('');
    lines.push(`로그: ${GGNR_DATA_PATHS.autofixLog}/${fileName}`);

    fs.writeFileSync(abs, lines.join('\n'), 'utf-8');
    return { logPath: `${GGNR_DATA_PATHS.autofixLog}/${fileName}` };
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    return { logError: msg };
  }
}

export type LayerSetupAutofixLogRow = {
  fileName: string;
  relativePath: string;
  tableName: string;
  stampedAt: string;
  mtimeMs: number;
  size: number;
  result: '성공' | '실패' | null;
};

function parseAutofixLogFileName(fileName: string): { stampedAt: string; tableName: string } | null {
  const m = /^(\d{8})_(\d{6})_(.+)\.log$/i.exec(fileName);
  if (!m) return null;
  const ymd = m[1];
  const hms = m[2];
  const stampedAt = `${ymd.slice(0, 4)}-${ymd.slice(4, 6)}-${ymd.slice(6, 8)} ${hms.slice(0, 2)}:${hms.slice(2, 4)}:${hms.slice(4, 6)}`;
  return { stampedAt, tableName: m[3] };
}

function peekAutofixLogResult(absPath: string): '성공' | '실패' | null {
  try {
    const fd = fs.openSync(absPath, 'r');
    try {
      const buf = Buffer.alloc(512);
      const n = fs.readSync(fd, buf, 0, 512, 0);
      const head = buf.slice(0, n).toString('utf-8');
      if (/결과:\s*성공/.test(head)) return '성공';
      if (/결과:\s*실패/.test(head)) return '실패';
      return null;
    } finally {
      fs.closeSync(fd);
    }
  } catch {
    return null;
  }
}

/** autofix_log 폴더 이력 목록 (최신순, 페이지네이션) */
export async function listLayerSetupAutofixLogs(params: { page?: number; limit?: number } = {}) {
  const limit = Math.min(Math.max(Number(params.limit) || 20, 1), 100);
  const page = Math.max(Number(params.page) || 1, 1);
  const dir = ensureAutofixLogDirSync();
  try {
    if (!fs.existsSync(dir)) {
      return {
        success: true as const,
        logs: [] as LayerSetupAutofixLogRow[],
        total: 0,
        page: 1,
        limit,
        totalPages: 1,
      };
    }
    const names = fs
      .readdirSync(dir)
      .filter((f) => f.toLowerCase().endsWith('.log'));
    const rows: LayerSetupAutofixLogRow[] = [];
    for (const fileName of names) {
      const parsed = parseAutofixLogFileName(fileName);
      if (!parsed) continue;
      const abs = path.join(dir, fileName);
      let st: fs.Stats;
      try {
        st = fs.statSync(abs);
      } catch {
        continue;
      }
      if (!st.isFile()) continue;
      rows.push({
        fileName,
        relativePath: `${GGNR_DATA_PATHS.autofixLog}/${fileName}`,
        tableName: parsed.tableName,
        stampedAt: parsed.stampedAt,
        mtimeMs: st.mtimeMs,
        size: st.size,
        result: peekAutofixLogResult(abs),
      });
    }
    rows.sort((a, b) => b.mtimeMs - a.mtimeMs || b.fileName.localeCompare(a.fileName));
    const total = rows.length;
    const totalPages = Math.max(1, Math.ceil(total / limit) || 1);
    const safePage = Math.min(page, totalPages);
    const offset = (safePage - 1) * limit;
    const sliced = rows.slice(offset, offset + limit);
    return {
      success: true as const,
      logs: sliced,
      total,
      page: safePage,
      limit,
      totalPages,
    };
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    return {
      success: false as const,
      error: msg,
      logs: [] as LayerSetupAutofixLogRow[],
      total: 0,
      page: 1,
      limit,
      totalPages: 1,
    };
  }
}

/** autofix_log 단일 파일 내용 */
export async function getLayerSetupAutofixLog(params: { fileName?: string; relativePath?: string } = {}) {
  const raw =
    String(params.fileName ?? '').trim() ||
    String(params.relativePath ?? '')
      .trim()
      .replace(/\\/g, '/');
  if (!raw) return { success: false as const, error: 'fileName이 필요합니다.' };

  const base = path.basename(raw.includes('/') ? raw.split('/').pop()! : raw);
  if (!base.toLowerCase().endsWith('.log') || base !== path.basename(base)) {
    return { success: false as const, error: '잘못된 로그 파일명입니다.' };
  }
  if (base.includes('..') || /[\\/]/.test(base)) {
    return { success: false as const, error: '잘못된 로그 파일명입니다.' };
  }

  const relativePath = `${GGNR_DATA_PATHS.autofixLog}/${base}`;
  const abs = path.join(GGNR_DATA_DIR, GGNR_DATA_PATHS.autofixLog, base);
  try {
    if (!fs.existsSync(abs)) {
      return { success: false as const, error: '로그 파일이 없습니다.', logPath: relativePath };
    }
    const content = fs.readFileSync(abs, 'utf-8');
    return { success: true as const, content, logPath: relativePath, fileName: base };
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    return { success: false as const, error: msg, logPath: relativePath };
  }
}

/**
 * 레이어 설정 오류 자동 수정
 * (임시테이블 삭제 → 스키마 이동 → define → code → geoserver layer → style 순)
 * 결과는 GGNR_DATA_DIR/autofix_log/YYYYMMDD_HHmmss_테이블명.log 에 기록
 */
export async function fixLayerSetupIssues(params: {
  tableName: string;
  schema?: 'layer' | 'public_layer';
  issues?: LayerSetupIssueType[];
  missingCodeFields?: string[];
  url?: string;
  geometryType?: string;
  group?: string;
  /** schema_mismatch 이동 대상. 없으면 tables.json에서 조회 */
  defineSchema?: 'layer' | 'public_layer';
  /** schema_mismatch: move | drop. 없으면 대상 존재 여부로 판정 */
  schemaMismatchAction?: 'move' | 'drop';
}) {
  const tableName = String(params.tableName ?? '').trim();
  // 2026-07-23 이수빈: 빌드 오류 수정
  let schema: 'layer' | 'public_layer' =
    params.schema === 'public_layer' ? 'public_layer' : 'layer';
  const baseUrl = resolveGeoServerFetchBase(params?.url);
  if (!tableName) return { success: false, error: 'tableName이 필요합니다.' };

  const issueList = (params.issues ?? []).filter(Boolean) as LayerSetupIssueType[];
  const issueSet = new Set(issueList);
  const fixed: string[] = [];
  const errors: string[] = [];
  const actions: string[] = [];
  const changes: Array<{ kind: 'db' | 'file' | 'geoserver'; label: string }> = [];
  const quoteIdent = (name: string) => `"${name.replace(/"/g, '""')}"`;
  const step = (line: string) => {
    actions.push(line);
  };
  const markChange = (
    kind: 'db' | 'file' | 'geoserver',
    op: '생성' | '수정' | '삭제' | '이동' | '재생성' | '지정',
    target: string
  ) => {
    const t = target.trim();
    if (!t) return;
    const label = `[${op}] ${t}`;
    if (changes.some((c) => c.kind === kind && c.label === label)) return;
    changes.push({ kind, label });
  };

  const finish = async (result: {
    success: boolean;
    fixed: string[];
    errors: string[];
    error?: string;
  }) => {
    const operator = await resolveAutofixOperatorLabel();
    const log = writeLayerSetupAutofixLog({
      tableName,
      schema,
      issues: issueList,
      fixed: result.fixed,
      errors: result.errors,
      success: result.success,
      defineSchema: params.defineSchema,
      schemaMismatchAction: params.schemaMismatchAction,
      missingCodeFields: params.missingCodeFields,
      group: params.group,
      geometryType: params.geometryType,
      operator,
      actions,
      changes,
    });
    return {
      ...result,
      logPath: log.logPath,
      logError: log.logError,
    };
  };

  try {
    step(`대상: ${schema}.${tableName}`);
    step(`요청 이슈: ${issueList.length > 0 ? issueList.join(', ') : '(없음)'}`);
    step(`GeoServer URL: ${baseUrl}`);

    // SHP 업로드 잔여 임시 테이블은 DROP만 수행 (정의·GeoServer 생성 금지)
    if (issueSet.has('temp_sync_table') || isShpSyncTempTableName(tableName)) {
      try {
        const { db } = await import('@/database/db');
        const { sql } = await import('drizzle-orm');
        const dropSql = `DROP TABLE IF EXISTS ${schema}."${tableName}"`;
        step(`SQL: ${dropSql}`);
        await db.execute(sql.raw(dropSql));
        step('결과: 임시 테이블 DROP 완료');
        markChange('db', '삭제', `${schema}."${tableName}"`);
        fixed.push('temp_sync_table');
        return await finish({ success: true, fixed, errors });
      } catch (e: unknown) {
        const msg = e instanceof Error ? e.message : String(e);
        step(`실패: ${msg}`);
        return await finish({ success: false, fixed, errors: [msg], error: msg });
      }
    }

    // 레이어 설정 스키마와 DB 스키마가 다르면: 정의 스키마로 이동, 또는 잔여 DROP
    if (issueSet.has('schema_mismatch')) {
      let targetSchema: 'layer' | 'public_layer' | undefined =
        params.defineSchema === 'public_layer' || params.defineSchema === 'layer'
          ? params.defineSchema
          : undefined;
      if (!targetSchema) {
        step('정의 스키마 미전달 → tables.json에서 조회');
        const defineRes = await getDefineLayerTables();
        const row = defineRes.success
          ? defineRes.tables?.find(
              (r) =>
                String((r as Record<string, unknown>).define_table_name ?? '')
                  .trim()
                  .toLowerCase() === tableName.toLowerCase()
            )
          : undefined;
        targetSchema = row
          ? normalizeLayerSchema((row as Record<string, unknown>).define_table_schema)
          : undefined;
        step(`tables.json 정의 스키마: ${targetSchema ?? '(없음)'}`);
      } else {
        step(`정의 스키마(요청): ${targetSchema}`);
      }
      if (!targetSchema || targetSchema === schema) {
        errors.push('정의 스키마를 확인할 수 없거나 이미 동일합니다.');
        step('중단: 정의 스키마 확인 불가 또는 동일');
      } else {
        try {
          const { db } = await import('@/database/db');
          const { sql } = await import('drizzle-orm');
          const existsSql = `SELECT 1 FROM information_schema.tables
               WHERE table_schema = '${targetSchema}' AND table_name = '${tableName.replace(/'/g, "''")}'
               LIMIT 1`;
          step(`SQL: ${existsSql.replace(/\s+/g, ' ').trim()}`);
          const existsRes = await db.execute(sql.raw(existsSql));
          const targetExists = (existsRes.rows?.length ?? 0) > 0;
          step(`대상 스키마 테이블 존재: ${targetExists ? '예' : '아니오'}`);
          const action: 'move' | 'drop' =
            params.schemaMismatchAction === 'move' || params.schemaMismatchAction === 'drop'
              ? params.schemaMismatchAction
              : targetExists
                ? 'drop'
                : 'move';
          step(`스키마 불일치 처리 방식: ${action}`);

          if (action === 'drop') {
            if (!targetExists) {
              errors.push(
                `정의 스키마(${targetSchema})에 '${tableName}'이(가) 없어 잔여를 삭제할 수 없습니다.`
              );
              step('중단: 정의 스키마에 정상본 없음 → DROP 불가');
            } else {
              const dropSql = `DROP TABLE IF EXISTS ${schema}.${quoteIdent(tableName)}`;
              step(`SQL: ${dropSql}`);
              await db.execute(sql.raw(dropSql));
              step(`결과: 잘못된 스키마 잔여 삭제 (${schema} → 정의=${targetSchema})`);
              markChange('db', '삭제', `${schema}."${tableName}" (잘못된 스키마 잔여)`);
              fixed.push('schema_mismatch');
              return await finish({ success: true, fixed, errors });
            }
          } else if (targetExists) {
            errors.push(
              `대상 스키마(${targetSchema})에 '${tableName}'이(가) 이미 있어 이동할 수 없습니다.`
            );
            step('중단: 대상 스키마에 동일 테이블 존재 → MOVE 불가');
          } else {
            const createSchemaSql = `CREATE SCHEMA IF NOT EXISTS ${targetSchema}`;
            step(`SQL: ${createSchemaSql}`);
            await db.execute(sql.raw(createSchemaSql));
            markChange('db', '생성', `스키마 ${targetSchema} (없으면 생성)`);
            const alterSql = `ALTER TABLE ${schema}.${quoteIdent(tableName)} SET SCHEMA ${targetSchema}`;
            step(`SQL: ${alterSql}`);
            await db.execute(sql.raw(alterSql));
            step(`결과: 스키마 이동 ${schema} → ${targetSchema}`);
            markChange('db', '이동', `${schema}."${tableName}" → ${targetSchema}."${tableName}"`);
            fixed.push('schema_mismatch');
            schema = targetSchema;
          }
        } catch (e: unknown) {
          const msg = e instanceof Error ? e.message : String(e);
          errors.push(`스키마 불일치 수정 실패: ${msg}`);
          step(`실패: ${msg}`);
        }
      }
      if (errors.length > 0) {
        return await finish({
          success: false,
          fixed,
          errors,
          error: errors.join(' | '),
        });
      }
    }

    if (issueSet.has('define_layer') || issueSet.has('define_field')) {
      const { createDefineTableAndFieldsByTableName } = await import('./shpUploadService');
      const geom =
        params.geometryType && VALID_GEOMETRY_TYPES.has(params.geometryType.toUpperCase())
          ? (params.geometryType.toUpperCase() as 'POINT' | 'LINE' | 'POLYGON')
          : undefined;
      const safeTableFile = tableName.replace(/[^a-zA-Z0-9_-]/g, '');
      const fieldsRel = `src/config/defineLayer/fields/table_${safeTableFile}.json`;
      const fieldsAbs = path.join(DEFINE_LAYER_FIELDS_DIR, `table_${safeTableFile}.json`);
      const fieldsExisted = fs.existsSync(fieldsAbs);
      const defineBefore = await getDefineLayerTables();
      const tableDefExisted = !!(
        defineBefore.success &&
        defineBefore.tables?.some(
          (r) =>
            String((r as Record<string, unknown>).define_table_name ?? '')
              .trim()
              .toLowerCase() === tableName.toLowerCase()
        )
      );
      step(
        `호출: createDefineTableAndFieldsByTableName({ tableName: '${tableName}', dbSchema: '${schema}', geometryType: ${geom ? `'${geom}'` : 'undefined'}, group: ${params.group?.trim() ? `'${params.group.trim()}'` : 'undefined'} })`
      );
      step(`파일: src/config/defineLayer/tables.json upsert (define_table_name=${tableName})`);
      step(`파일: ${fieldsRel} 생성/갱신`);
      const defRes = await createDefineTableAndFieldsByTableName({
        tableName,
        dbSchema: schema,
        geometryType: geom,
        group: params.group?.trim() || undefined,
      });
      if (!defRes.success) {
        errors.push(defRes.error ?? '레이어/필드 정의 생성 실패');
        step(`실패: ${defRes.error ?? '레이어/필드 정의 생성 실패'}`);
      } else {
        step('결과: 레이어/필드 정의 생성 완료');
        markChange(
          'file',
          tableDefExisted ? '수정' : '생성',
          'src/config/defineLayer/tables.json (해당 테이블 항목)'
        );
        markChange('file', fieldsExisted ? '수정' : '생성', fieldsRel);
        if (issueSet.has('define_layer')) fixed.push('define_layer');
        if (issueSet.has('define_field')) fixed.push('define_field');
      }
    }

    if (issueSet.has('define_code')) {
      let codeFields = params.missingCodeFields ?? [];
      if (codeFields.length === 0) {
        step('누락 코드 필드 미전달 → fields JSON에서 CODE 타입·codes 없음 조회');
        const fields = readDefineFieldsFile(tableName);
        codeFields = fields
          .filter((f) => String(f.define_field_type ?? '').toUpperCase() === 'CODE')
          .map((f) => String(f.define_field_name ?? '').trim())
          .filter((name) => name && readDefineCodesFile(tableName, name).length === 0);
      }
      step(`코드 생성 대상 필드: ${codeFields.length > 0 ? codeFields.join(', ') : '(없음)'}`);
      for (const fieldName of codeFields) {
        const safeCode = `${tableName}__${fieldName}`.replace(/[^a-zA-Z0-9_-]/g, '');
        const codesAbs = getDefineLayerCodeWriteFilePath(safeCode);
        const codesRel = codesAbs.replace(process.cwd() + path.sep, '').replace(/\\/g, '/');
        const codesExisted = readDefineCodesFile(tableName, fieldName).length > 0;
        step(
          `호출: syncDefineCodesFromDb({ schema: '${schema}', tableName: '${tableName}', fieldName: '${fieldName}' })`
        );
        step(
          `SQL: SELECT DISTINCT "${fieldName.replace(/"/g, '""')}" AS val FROM "${schema}"."${tableName.replace(/"/g, '""')}" WHERE "${fieldName.replace(/"/g, '""')}" IS NOT NULL AND TRIM(COALESCE("${fieldName.replace(/"/g, '""')}"::text, '')) <> '' ORDER BY 1 LIMIT 500`
        );
        step(`파일: ${codesRel} 생성`);
        const codeRes = await syncDefineCodesFromDb({ schema, tableName, fieldName });
        if (!codeRes.success) {
          errors.push(`${fieldName}: ${codeRes.error ?? '코드 생성 실패'}`);
          step(`실패(${fieldName}): ${codeRes.error ?? '코드 생성 실패'}`);
        } else {
          step(`결과(${fieldName}): 코드 ${codeRes.count ?? '?'}건 기록`);
          markChange('file', codesExisted ? '수정' : '생성', codesRel);
        }
      }
      if (codeFields.length > 0 && errors.length === 0) fixed.push('define_code');
    }

    if (issueSet.has('geoserver_layer')) {
      const layerNameLc = tableName.toLowerCase();
      const layerProbe = await geoserverFetch(
        baseUrl,
        `/rest/workspaces/ggnr/layers/${encodeURIComponent(layerNameLc)}.json`
      );
      const layerExisted = layerProbe.ok;
      step(`호출: createOrUpdateGeoServerLayer({ layerName: '${tableName}', url: '${baseUrl}' })`);
      step(`REST: DELETE ${baseUrl}/rest/workspaces/ggnr/layers/${layerNameLc}`);
      step(
        `REST: DELETE ${baseUrl}/rest/workspaces/ggnr/datastores/postgres_layer|postgres_public_layer/featuretypes/${layerNameLc}`
      );
      step(
        `REST: POST ${baseUrl}/rest/workspaces/ggnr/datastores/(스키마별)/featuretypes.json  body.featureType.name=${layerNameLc} nativeName=${tableName} srs=EPSG:5181`
      );
      const layerRes = await createOrUpdateGeoServerLayer({
        layerName: tableName,
        url: baseUrl,
      });
      if (!layerRes.success) {
        errors.push(layerRes.error ?? 'GeoServer 레이어 생성 실패');
        step(`실패: ${layerRes.error ?? 'GeoServer 레이어 생성 실패'}`);
      } else {
        step(`결과: GeoServer FeatureType/Layer 발행 완료 (${layerRes.layerName ?? layerNameLc})`);
        markChange(
          'geoserver',
          layerExisted ? '재생성' : '생성',
          `Layer/FeatureType: ggnr:${layerRes.layerName ?? layerNameLc}`
        );
        fixed.push('geoserver_layer');
      }
    }

    if (issueSet.has('geoserver_style')) {
      const layerNameLc = tableName.toLowerCase();
      const styleExisted = await geoServerStyleExists(baseUrl, layerNameLc);
      const cssRel = `geoserver_modules/data_dir/styles/${layerNameLc}.css`;
      const cssExisted = fs.existsSync(path.join(getStylesDir(), `${layerNameLc}.css`));
      step(`호출: applyDefaultStyleToLayer({ layerName: '${tableName}', url: '${baseUrl}' })`);
      step(`REST: POST/PUT ${baseUrl}/rest/styles (CSS, name=${layerNameLc})`);
      step(`파일: ${cssRel} 기록`);
      step(`REST: PUT ${baseUrl}/rest/workspaces/ggnr/layers/${layerNameLc}.json (defaultStyle=${layerNameLc})`);
      const styleRes = await applyDefaultStyleToLayer({
        layerName: tableName,
        url: baseUrl,
      });
      if (!styleRes.success) {
        const err =
          'error' in styleRes && typeof styleRes.error === 'string'
            ? styleRes.error
            : 'GeoServer 스타일 생성 실패';
        errors.push(err);
        step(`실패: ${err}`);
      } else {
        step('결과: GeoServer 스타일 생성·레이어 기본 스타일 지정 완료');
        markChange('geoserver', styleExisted ? '수정' : '생성', `Style: ${layerNameLc}`);
        markChange('geoserver', '지정', `Layer defaultStyle: ggnr:${layerNameLc} → ${layerNameLc}`);
        markChange('file', cssExisted ? '수정' : '생성', cssRel);
        fixed.push('geoserver_style');
      }
    }

    return await finish({
      success: errors.length === 0,
      fixed,
      errors,
      error: errors.length ? errors.join(' | ') : undefined,
    });
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    step(`예외: ${msg}`);
    return await finish({ success: false, fixed, errors: [...errors, msg], error: msg });
  }
}

/**
 * 레이어 설정 스키마 전환: 정의(tables.json) 저장 → DB SET SCHEMA → GeoServer FeatureType 재발행.
 * 중간 실패 시 정의는 유지(오류수정 탭에서 이어서 처리).
 */
export async function switchLayerTableSchema(params: {
  tableName: string;
  toSchema: 'layer' | 'public_layer';
  url?: string;
  /** public_layer 전환 시 해당 테이블 통합 이력·스냅샷 삭제 */
  deleteDataHistory?: boolean;
}) {
  const tableName = String(params.tableName ?? '').trim();
  const toSchema = params.toSchema === 'public_layer' ? 'public_layer' : 'layer';
  const deleteDataHistory = !!params.deleteDataHistory && toSchema === 'public_layer';
  const baseUrl = resolveGeoServerFetchBase(params.url);
  const workspace = 'ggnr';

  if (!tableName) {
    return { success: false as const, error: 'tableName이 필요합니다.', steps: [] as string[] };
  }

  const steps: string[] = [];
  const quoteIdent = (name: string) => `"${name.replace(/"/g, '""')}"`;
  const stepsDone = {
    defineSaved: false,
    dbMoved: false,
    geoserverUpdated: false,
    historyDeleted: false,
  };

  const runHistoryDeleteIfNeeded = async (): Promise<string | null> => {
    if (!deleteDataHistory) return null;
    const { deleteIntegratedDataHistoryForTable } = await import('./dataLogService');
    const hist = await deleteIntegratedDataHistoryForTable(tableName);
    if (!hist.success) {
      return hist.error ?? '통합 이력 삭제 실패';
    }
    stepsDone.historyDeleted = true;
    steps.push(
      `데이터 통합이력 삭제: data_log ${hist.deletedLogs}건, 스냅샷 ${hist.deletedSnapshots}건`
    );
    return null;
  };

  try {
    if (!fs.existsSync(DEFINE_LAYER_TABLES_PATH)) {
      return { success: false as const, error: 'tables.json not found', steps, ...stepsDone };
    }
    const raw = fs.readFileSync(DEFINE_LAYER_TABLES_PATH, 'utf-8');
    const tables = JSON.parse(raw) as Record<string, unknown>[];
    if (!Array.isArray(tables)) {
      return { success: false as const, error: 'Invalid tables format', steps, ...stepsDone };
    }

    const rowIdx = tables.findIndex(
      (r) =>
        String(r.define_table_name ?? '')
          .trim()
          .toLowerCase() === tableName.toLowerCase()
    );
    if (rowIdx < 0) {
      return {
        success: false as const,
        error: `레이어 정의에 '${tableName}'이(가) 없습니다.`,
        steps,
        ...stepsDone,
      };
    }

    const fromDefine = normalizeLayerSchema(tables[rowIdx].define_table_schema);
    tables[rowIdx] = { ...tables[rowIdx], define_table_schema: toSchema };
    normalizeDefineTableSource(tables);
    const sorted = sortDefineLayerTables(tables as DefineLayerRow[]);
    fs.mkdirSync(path.dirname(DEFINE_LAYER_TABLES_PATH), { recursive: true });
    fs.writeFileSync(DEFINE_LAYER_TABLES_PATH, JSON.stringify(sorted, null, 2), 'utf-8');
    stepsDone.defineSaved = true;
    steps.push(`정의 스키마 저장: ${fromDefine} → ${toSchema}`);

    const listRes = await getLayerTableList();
    const dbRows =
      listRes.success && Array.isArray(listRes.tables)
        ? (listRes.tables as Array<{ schema: string; table: string }>)
        : [];
    const matches = dbRows.filter(
      (t) =>
        (t.schema === 'layer' || t.schema === 'public_layer') &&
        String(t.table).toLowerCase() === tableName.toLowerCase()
    );
    const inTarget = matches.find((t) => t.schema === toSchema);
    const inOther = matches.find((t) => t.schema !== toSchema);

    if (!matches.length) {
      steps.push('DB 테이블 없음 → 정의만 변경');
      const histErr = await runHistoryDeleteIfNeeded();
      if (histErr) {
        return {
          success: false as const,
          error: `정의 스키마는 변경됐으나 통합 이력 삭제 실패: ${histErr}`,
          steps,
          fromSchema: fromDefine,
          toSchema,
          ...stepsDone,
        };
      }
      return {
        success: true as const,
        message: deleteDataHistory
          ? `정의 스키마만 ${toSchema}로 변경하고 데이터 통합이력을 삭제했습니다. (DB 테이블 없음)`
          : `정의 스키마만 ${toSchema}로 변경했습니다. (DB 테이블 없음)`,
        steps,
        fromSchema: fromDefine,
        toSchema,
        ...stepsDone,
      };
    }

    if (inOther && inTarget) {
      return {
        success: false as const,
        error: `대상 스키마(${toSchema})에 '${tableName}'이(가) 이미 있어 이동할 수 없습니다. 오류수정 탭에서 잔여를 확인하세요.`,
        steps,
        fromSchema: fromDefine,
        toSchema,
        ...stepsDone,
      };
    }

    let physicalTable = inTarget?.table ?? inOther?.table ?? tableName;
    let actualFrom: 'layer' | 'public_layer' | undefined = inTarget
      ? toSchema
      : inOther
        ? normalizeLayerSchema(inOther.schema)
        : undefined;

    if (actualFrom && actualFrom !== toSchema) {
      const createSchemaSql = `CREATE SCHEMA IF NOT EXISTS ${toSchema}`;
      steps.push(`SQL: ${createSchemaSql}`);
      await db.execute(sql.raw(createSchemaSql));
      const alterSql = `ALTER TABLE ${actualFrom}.${quoteIdent(physicalTable)} SET SCHEMA ${toSchema}`;
      steps.push(`SQL: ${alterSql}`);
      await db.execute(sql.raw(alterSql));
      stepsDone.dbMoved = true;
      steps.push(`DB 스키마 이동: ${actualFrom} → ${toSchema}`);
      physicalTable = physicalTable;
    } else {
      steps.push(`DB 이미 ${toSchema}에 있음 → 이동 생략`);
    }

    const layerNameLc = tableName.toLowerCase();
    const delLayer = await geoserverFetch(
      baseUrl,
      `/rest/workspaces/${workspace}/layers/${encodeURIComponent(layerNameLc)}`,
      { method: 'DELETE' }
    );
    if (!delLayer.ok && delLayer.status !== 404) {
      const text = await delLayer.text();
      return {
        success: false as const,
        error: `GeoServer 레이어 삭제 실패: ${delLayer.status} ${text}`,
        steps,
        fromSchema: fromDefine,
        toSchema,
        ...stepsDone,
      };
    }
    for (const ds of ['postgres_layer', 'postgres_public_layer'] as const) {
      const delFt = await geoserverFetch(
        baseUrl,
        `/rest/workspaces/${workspace}/datastores/${ds}/featuretypes/${encodeURIComponent(layerNameLc)}`,
        { method: 'DELETE' }
      );
      if (!delFt.ok && delFt.status !== 404) {
        const text = await delFt.text();
        return {
          success: false as const,
          error: `GeoServer FeatureType 삭제 실패(${ds}): ${delFt.status} ${text}`,
          steps,
          fromSchema: fromDefine,
          toSchema,
          ...stepsDone,
        };
      }
    }
    steps.push('GeoServer 기존 Layer/FeatureType 삭제(양쪽 datastore)');

    const layerRes = await createOrUpdateGeoServerLayer({
      layerName: physicalTable,
      url: baseUrl,
    });
    if (!layerRes.success) {
      return {
        success: false as const,
        error: layerRes.error ?? 'GeoServer 레이어 재발행 실패',
        steps,
        fromSchema: fromDefine,
        toSchema,
        ...stepsDone,
      };
    }
    steps.push(`GeoServer FeatureType 재발행: ${layerRes.layerName ?? layerNameLc}`);

    // 기존 스타일이 있으면 내용 덮어쓰지 않고 기본 스타일만 재지정
    const styleExists = await geoServerStyleExists(baseUrl, layerNameLc);
    if (styleExists) {
      const setRes = await setLayerDefaultStyle({
        url: baseUrl,
        workspace,
        layerName: layerNameLc,
        styleName: layerNameLc,
      });
      if (!setRes.success) {
        return {
          success: false as const,
          error: setRes.error ?? 'GeoServer 스타일 지정 실패',
          steps,
          fromSchema: fromDefine,
          toSchema,
          ...stepsDone,
        };
      }
      steps.push('GeoServer 기존 스타일 재지정 완료');
    } else {
      const styleRes = await applyDefaultStyleToLayer({
        layerName: physicalTable,
        url: baseUrl,
      });
      if (!styleRes.success) {
        return {
          success: false as const,
          error: styleRes.error ?? 'GeoServer 스타일 생성·지정 실패',
          steps,
          fromSchema: fromDefine,
          toSchema,
          ...stepsDone,
        };
      }
      steps.push('GeoServer 기본 스타일 생성·지정 완료');
    }
    stepsDone.geoserverUpdated = true;

    const histErr = await runHistoryDeleteIfNeeded();
    if (histErr) {
      return {
        success: false as const,
        error: `스키마는 전환됐으나 통합 이력 삭제 실패: ${histErr}`,
        steps,
        fromSchema: fromDefine,
        toSchema,
        ...stepsDone,
      };
    }

    return {
      success: true as const,
      message: deleteDataHistory
        ? `스키마 전환 완료: ${fromDefine} → ${toSchema} (정의·DB·GeoServer, 데이터 통합이력 삭제)`
        : `스키마 전환 완료: ${fromDefine} → ${toSchema} (정의·DB·GeoServer)`,
      steps,
      fromSchema: fromDefine,
      toSchema,
      ...stepsDone,
    };
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    steps.push(`예외: ${msg}`);
    return {
      success: false as const,
      error: msg,
      steps,
      ...stepsDone,
    };
  }
}

const DEFINE_META_FIELDS = ['define_table_group', 'define_table_kor_name'] as const;
type DefineMetaField = (typeof DEFINE_META_FIELDS)[number];

/** 레이어 목록에서 그룹명·한글명만 저장 */
export async function updateDefineLayerTableMeta(params: {
  tableName: string;
  field: DefineMetaField;
  value: string;
}) {
  const tableName = String(params.tableName ?? '').trim();
  const field = params.field;
  const value = String(params.value ?? '').trim();
  if (!tableName) return { success: false as const, error: 'tableName이 필요합니다.' };
  if (!DEFINE_META_FIELDS.includes(field)) {
    return { success: false as const, error: '수정할 수 없는 항목입니다.' };
  }

  try {
    if (!fs.existsSync(DEFINE_LAYER_TABLES_PATH)) {
      return { success: false as const, error: '레이어 설정 파일이 없습니다.' };
    }
    const raw = fs.readFileSync(DEFINE_LAYER_TABLES_PATH, 'utf-8');
    const tables = JSON.parse(raw) as Record<string, unknown>[];
    if (!Array.isArray(tables)) {
      return { success: false as const, error: '레이어 설정 형식이 올바르지 않습니다.' };
    }

    const rowIdx = tables.findIndex(
      (r) =>
        String(r.define_table_name ?? '')
          .trim()
          .toLowerCase() === tableName.toLowerCase()
    );
    if (rowIdx < 0) {
      return { success: false as const, error: '레이어 설정에 해당 테이블이 없습니다.' };
    }

    tables[rowIdx] = { ...tables[rowIdx], [field]: value };
    normalizeDefineTableSource(tables);
    const sorted = sortDefineLayerTables(tables as DefineLayerRow[]);
    fs.mkdirSync(path.dirname(DEFINE_LAYER_TABLES_PATH), { recursive: true });
    fs.writeFileSync(DEFINE_LAYER_TABLES_PATH, JSON.stringify(sorted, null, 2), 'utf-8');
    return { success: true as const, value };
  } catch (e: unknown) {
    return { success: false as const, error: e instanceof Error ? e.message : String(e) };
  }
}

const LAYER_TABLE_NAME_RE = /^[A-Za-z0-9_]+$/;

/** 레이어 목록에서 DB 테이블 삭제 후 이력 기록. layer / public_layer 만 허용. */
export async function dropLayerDbTable(params: {
  tableName: string;
  schema?: 'layer' | 'public_layer';
}) {
  const tableName = String(params.tableName ?? '').trim();
  const schema = params.schema === 'public_layer' ? 'public_layer' : 'layer';
  if (!tableName) return { success: false as const, error: 'tableName이 필요합니다.' };
  if (!LAYER_TABLE_NAME_RE.test(tableName)) {
    return { success: false as const, error: '테이블명이 올바르지 않습니다.' };
  }

  try {
    // 목록 화면과 같은 기준(geometry 없는 속성 테이블 포함)으로 조회
    const listRes = await getLayerTableList({ includeAttributeTables: true });
    if (!listRes.success) {
      return { success: false as const, error: listRes.error ?? '테이블 목록을 확인할 수 없습니다.' };
    }
    const match = (listRes.tables ?? []).find(
      (t) =>
        t.schema === schema && String(t.table).toLowerCase() === tableName.toLowerCase()
    );
    if (!match) {
      return { success: false as const, error: 'DB에 해당 테이블이 없습니다.' };
    }

    const quoteIdent = (name: string) => `"${name.replace(/"/g, '""')}"`;
    const dropSql = `DROP TABLE IF EXISTS ${schema}.${quoteIdent(match.table)} CASCADE`;
    await db.execute(sql.raw(dropSql));

    // 급수전 삭제 시 격자 메타(셀 뷰는 CASCADE로 이미 제거) 정리
    if (schema === 'layer' && match.table.toLowerCase() === 'wtl_meta_ps') {
      try {
        const { dropWtlMeterGridArtifacts } = await import('./wtlMeterLocationService');
        await dropWtlMeterGridArtifacts();
      } catch (gridErr) {
        console.warn(
          '[dropLayerDbTable] meter grid',
          gridErr instanceof Error ? gridErr.message : gridErr
        );
      }
    }

    const operator = await resolveAutofixOperatorLabel();
    try {
      const { recordDataLog } = await import('./dataLogService');
      await recordDataLog({
        source: '시스템',
        type: '삭제',
        user: operator,
        tableName: match.table,
        keyField: '테이블',
        keyValue: match.table,
        contents: 'DB 테이블 삭제',
      });
    } catch (logErr) {
      console.warn(
        '[dropLayerDbTable] data_log',
        logErr instanceof Error ? logErr.message : logErr
      );
    }

    return { success: true as const };
  } catch (e: unknown) {
    return { success: false as const, error: e instanceof Error ? e.message : String(e) };
  }
}

