/**
 * SHP File Uploader service.
 * - 목록: GGNR_DATA_DIR/shp_data (또는 하위 폴더) 내 .shp 파일 및 Table/좌표계/layer/style/Define 상태
 * - 후처리: GeoServer에 Shapefile 데이터스토어·레이어·스타일 생성
 * - 테이블 생성: GDAL ogr2ogr로 SHP → PostGIS layer 스키마
 */
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { PassThrough } from 'node:stream';
import { finished } from 'node:stream/promises';
import archiver from 'archiver';
import iconv from 'iconv-lite';
import { detectDbfEncoding, parseCpgLabel } from '@/lib/dbfEncoding';
import { getLayerTableList, getDefineLayerTables, getLayerTableGeometryTypes, getTableColumnInfo, createOrUpdateGeoServerLayer, applyDefaultStyleToLayer } from './devTestService';
import { reorderDefineLayerTableRow, reorderDefineLayerTablesArray } from '@/lib/defineLayerTableRowOrder';
import { matchEpsgFromLooseText } from '@/lib/matchCoordinateSystemText';
import { safeTableName, shpTableNameFromRelPath } from '@/lib/shpTableName';
import { isLayerExtraFieldName } from '@/lib/layerExtraField';
import {
  fetchSyncLogGeomAsGeoJson,
  fillPendingSyncLogGeoms,
  shouldStoreFullHistoryGeom,
} from '@/lib/syncLogGeom';

import { getGeoServerInternalBase } from '@/lib/geoserverUrl';
import { resolveGgnrDataDir } from '@/lib/turbopackFsPath';
import { SPF_TYPE_TABLES } from '@/lib/smallPublicTypeTables';
import { spfNewerSurvSql, spfOlderSurvSql, spfSurvNumSql } from '@/lib/smallPublicSpfSync';
import { recordSpfHistoryOnly } from './smallPublicSyncService';

/**
 * 소규모 공공시설 6개 테이블 — 시설명(sisul_name)이 키, 시설당 현재 1건.
 * 업로드 점검일이 더 늦을 때만 현재 값을 갱신하고, 더 이른 값은 «이력 전용» 로그로만 남긴다.
 * SHP에 없는 시설은 삭제 후보로 올리지 않는다(삭제 없음, 구분 «제외»로만 처리).
 * (예전 «누적 모드» 시설명|연도 키는 더 이상 쓰지 않는다.)
 */
const SPF_ACCUM_TABLE_SET = new Set<string>(SPF_TYPE_TABLES.map((t) => t.table));

function isSpfAccumTable(tableName: string): boolean {
  return SPF_ACCUM_TABLE_SET.has(String(tableName ?? '').trim().toLowerCase());
}

/** alias.sisul_name | left(surv_date,4) — 시설명·점검연도 비면 NULL */
function spfAccumKeySql(alias: string): string {
  const a = alias ? `${alias}.` : '';
  return `(CASE
    WHEN NULLIF(btrim(COALESCE(${a}sisul_name::text, '')), '') IS NULL THEN NULL
    WHEN left(btrim(COALESCE(${a}surv_date::text, '')), 4) !~ '^[0-9]{4}$' THEN NULL
    ELSE btrim(${a}sisul_name::text) || '|' || left(btrim(${a}surv_date::text), 4)
  END)`;
}

/** 데이터 루트 — GGNR_DATA_UNC_ROOT(G:→UNC) 적용 */
function getGgnrDataDir(): string {
  return resolveGgnrDataDir();
}
const GEOSERVER_AUTH = Buffer.from('admin:geoserver', 'utf8').toString('base64');
const WORKSPACE = 'ggnr';

async function geoserverFetch(
  baseUrl: string,
  pathSeg: string,
  options: { method?: string; body?: string; contentType?: string; accept?: string } = {}
): Promise<Response> {
  const url = `${baseUrl.replace(/\/$/, '')}${pathSeg}`;
  const headers: Record<string, string> = {
    Accept: options.accept ?? 'application/json',
    Authorization: `Basic ${GEOSERVER_AUTH}`,
  };
  if (options.body !== undefined) {
    headers['Content-Type'] = options.contentType ?? 'application/json';
  }
  return fetch(url, {
    method: options.method || 'GET',
    headers,
    body: options.body,
  });
}

/** SHP → PostGIS 업로드 시 ogr2ogr `-t_srs` 목표 좌표계 (Korea 2000 / Unified) */
const SHP_UPLOAD_TARGET_SRS = 'EPSG:5181';
const SHP_UPLOAD_TARGET_SRID = Number(SHP_UPLOAD_TARGET_SRS.replace(/^EPSG:/i, '')) || 5181;

/**
 * 정합성 geom 비교·hash 허용 격자(m).
 * CRS 재투영 부동소수점 오차(μm~mm)는 동일로 보고, 실제 위치 차이는 그대로 충돌로 둔다.
 */
const GEOM_COMPARE_GRID_M = 0.001;

/** 비교·hash용: 좌표를 허용 격자로 스냅한 geometry SQL */
function geomCompareSnapSql(geomExpr: string): string {
  return `ST_SnapToGrid((${geomExpr})::geometry, ${GEOM_COMPARE_GRID_M})`;
}

/** 스냅 후 WKB md5 — sync_log geom 메타 hash / kept 매칭과 동일 기준 */
function geomCompareHashSql(geomExpr: string): string {
  return `md5(encode(ST_AsBinary(${geomCompareSnapSql(geomExpr)}), 'hex'))`;
}

/** 비유일 key 공간 매칭 시 sync_log/반영용 메타 (테이블 컬럼 아님) */
const SYNC_MATCH_OGC_FID = '__match_ogc_fid';
const SYNC_MATCH_SYNC_FID = '__match_sync_ogc_fid';
/** 한 key 값당 이 건수 초과면 공간 매칭 후보가 N²로 폭증 → 중단 */
const SPATIAL_MATCH_MAX_PER_KEY = 200;

function readSyncMatchOgcFid(data: Record<string, unknown> | null | undefined): number | null {
  if (!data) return null;
  const raw = data[SYNC_MATCH_OGC_FID];
  if (raw == null || raw === '') return null;
  const n = typeof raw === 'number' ? raw : Number(raw);
  return Number.isFinite(n) ? Math.trunc(n) : null;
}

function readSyncMatchSyncFid(data: Record<string, unknown> | null | undefined): number | null {
  if (!data) return null;
  const raw = data[SYNC_MATCH_SYNC_FID];
  if (raw == null || raw === '') return null;
  const n = typeof raw === 'number' ? raw : Number(raw);
  return Number.isFinite(n) ? Math.trunc(n) : null;
}

/** 반영/롤백 WHERE: 공간 매칭 메타가 있으면 ogc_fid, 없으면 업무 key */
function syncRowTargetWhereSql(params: {
  keyCol: string;
  keyValue: string;
  oldData?: Record<string, unknown> | null;
  newData?: Record<string, unknown> | null;
  ogcFidCol?: string;
}): string {
  const safeKv = params.keyValue.replace(/'/g, "''");
  const matchFid =
    readSyncMatchOgcFid(params.oldData) ?? readSyncMatchOgcFid(params.newData);
  const fidCol = params.ogcFidCol ?? 'ogc_fid';
  if (matchFid != null) {
    return `"${fidCol}" = ${matchFid}`;
  }
  return `"${params.keyCol}"::text = '${safeKv}'`;
}

/** 신규 INSERT용 키. 유일 키는 값 그대로, 공간 매칭 append는 `키#s번호`에서 키만. */
function syncInsertKeyValue(keyField: string, keyValue: string): string | number {
  const raw = String(keyValue ?? '').trim();
  const spatial = raw.match(/^(.*)#s\d+$/);
  const keyText = spatial ? spatial[1]! : raw;
  if (keyField.toLowerCase() === 'ogc_fid') {
    const n = Number(keyText);
    return Number.isFinite(n) ? Math.trunc(n) : keyText;
  }
  return keyText;
}

function extractWktParam(content: string, name: string): number | null {
  const re = new RegExp(`PARAMETER\\s*\\[\\s*["']${name}["']\\s*,\\s*(-?\\d+(?:\\.\\d+)?)`, 'i');
  const m = content.match(re);
  return m ? parseFloat(m[1]) : null;
}

function detectEllipsoidFamily(content: string): 'grs80' | 'bessel' | null {
  if (/bessel/i.test(content)) return 'bessel';
  if (/GRS[_ ]?1980|GRS80/i.test(content)) return 'grs80';
  return null;
}

/** projections.ts 에 등록된 한국 TM 좌표계 정의(중앙자오선/false easting·northing/축척)와 일치 여부로 EPSG 추정 */
const KOREA_TM_EPSG_CANDIDATES: Array<{ code: number; lon0: number; x0: number; y0: number; k: number; ellps: 'grs80' | 'bessel' }> = [
  { code: 5179, lon0: 127.5, x0: 1000000, y0: 2000000, k: 0.9996, ellps: 'grs80' },
  { code: 5181, lon0: 127, x0: 200000, y0: 500000, k: 1, ellps: 'grs80' },
  { code: 5180, lon0: 125, x0: 200000, y0: 500000, k: 1, ellps: 'grs80' },
  { code: 5182, lon0: 127, x0: 200000, y0: 550000, k: 1, ellps: 'grs80' },
  { code: 5183, lon0: 129, x0: 200000, y0: 500000, k: 1, ellps: 'grs80' },
  { code: 5184, lon0: 131, x0: 200000, y0: 500000, k: 1, ellps: 'grs80' },
  { code: 5185, lon0: 125, x0: 200000, y0: 600000, k: 1, ellps: 'grs80' },
  { code: 5186, lon0: 127, x0: 200000, y0: 600000, k: 1, ellps: 'grs80' },
  { code: 5187, lon0: 129, x0: 200000, y0: 600000, k: 1, ellps: 'grs80' },
  { code: 5188, lon0: 131, x0: 200000, y0: 600000, k: 1, ellps: 'grs80' },
  { code: 5174, lon0: 127.0028902777778, x0: 200000, y0: 500000, k: 1, ellps: 'bessel' },
  { code: 5176, lon0: 129.0028902777778, x0: 200000, y0: 500000, k: 1, ellps: 'bessel' },
];

/** AUTHORITY 태그가 없는 일반적인 ESRI .prj용: WKT 투영 파라미터를 알려진 한국 TM 좌표계와 매칭 */
function matchEpsgFromWktParams(content: string): string | null {
  if (!/PROJECTION/i.test(content)) return null;
  const lon0 = extractWktParam(content, 'Central_Meridian');
  const x0 = extractWktParam(content, 'False_Easting');
  const y0 = extractWktParam(content, 'False_Northing');
  const k = extractWktParam(content, 'Scale_Factor');
  if (lon0 == null || x0 == null || y0 == null) return null;
  const ellps = detectEllipsoidFamily(content);
  const near = (a: number, b: number, tol: number) => Math.abs(a - b) <= tol;
  const matches = KOREA_TM_EPSG_CANDIDATES.filter(
    (c) =>
      near(c.lon0, lon0, 0.01) &&
      near(c.x0, x0, 1) &&
      near(c.y0, y0, 1) &&
      (k == null || near(c.k, k, 0.0005)) &&
      (!ellps || c.ellps === ellps)
  );
  return matches.length === 1 ? `EPSG:${matches[0].code}` : null;
}

/** .prj 파일에서 EPSG 코드 추출. 마지막 AUTHORITY 사용 (타원체 7019보다 좌표계 5187 등이 뒤에 옴) */
function parseEpsgFromPrj(content: string): string | null {
  if (!content || typeof content !== 'string') return null;
  const re = /AUTHORITY\s*\[\s*["']?EPSG["']?\s*,\s*["']?(\d+)["']?\s*\]/gi;
  let last: string | null = null;
  let m: RegExpExecArray | null;
  while ((m = re.exec(content)) !== null) last = m[1];
  if (last) return `EPSG:${last}`;
  const match2 = content.match(/\bEPSG[:\s]*(\d+)\b/gi);
  if (match2?.length) {
    const lastNum = match2[match2.length - 1].replace(/\D/g, '');
    if (lastNum) return `EPSG:${lastNum}`;
  }
  // ESRI 스타일 .prj는 보통 AUTHORITY 태그가 없으므로 투영 파라미터로 추정
  const paramMatch = matchEpsgFromWktParams(content);
  if (paramMatch) return paramMatch;
  // 투영 없이 경위도(GEOGCS)만 있는 경우
  if (/GEOGCS/i.test(content) && !/PROJCS/i.test(content)) return 'EPSG:4326';
  return null;
}

/**
 * 파일명(또는 폴더명)을 _ 로 나눴을 때 2번째 조각이 4자리 숫자면 EPSG로 사용 (.prj 없을 때 2순위).
 * 숫자가 아니면 "GRS중부60" 같은 COORDINATE_SYSTEM_OPTIONS 라벨 텍스트로도 시도한다.
 */
function parseEpsgFromBasename(basename: string): string | null {
  const parts = basename.split('_');
  const second = parts[1];
  if (!second) return null;
  if (/^\d{4}$/.test(second)) return `EPSG:${second}`;
  return matchEpsgFromLooseText(second);
}

/** 소스 CRS를 .prj·이름·범위 추정으로도 못 정했을 때 공통 한글 안내 */
const SOURCE_SRS_UNKNOWN_KO =
  '소스 좌표계를 알 수 없습니다. .prj 파일이 없고 파일명·폴더명·범위 추정으로도 EPSG를 확정하지 못했습니다. EPSG를 직접 지정하세요.';

/**
 * 읍면동 겹침 후보 중 자동 채택 여부.
 * 1개면 최소 겹침만 확인하고, 2개 이상이면 1위가 2위보다 뚜렷할 때만 채택.
 */
function pickConfidentCrsCandidate(
  candidates: Array<{ epsg: number; overlapRatio: number }>
): { picked: { epsg: number; overlapRatio: number } | null; reason?: string } {
  if (!candidates.length) {
    return {
      picked: null,
      reason:
        '대한민국 행정경계와 겹치는 좌표계 후보가 없습니다. .prj를 넣거나 EPSG를 직접 지정하세요.',
    };
  }
  const sorted = [...candidates].sort((a, b) => b.overlapRatio - a.overlapRatio);
  const top = sorted[0];
  const second = sorted[1];
  const minOverlap = 0.01;
  const margin = 0.05;
  if (top.overlapRatio < minOverlap) {
    return {
      picked: null,
      reason: `추정 좌표계(EPSG:${top.epsg})의 경계 겹침이 너무 낮습니다(${(top.overlapRatio * 100).toFixed(1)}%). EPSG를 직접 지정하세요.`,
    };
  }
  if (second && top.overlapRatio - second.overlapRatio < margin) {
    return {
      picked: null,
      reason: `좌표계 추정이 애매합니다. EPSG:${top.epsg}(${(top.overlapRatio * 100).toFixed(1)}%)와 EPSG:${second.epsg}(${(second.overlapRatio * 100).toFixed(1)}%) 중 구분이 어렵습니다. EPSG를 직접 지정하세요.`,
    };
  }
  return { picked: top };
}

/**
 * @param override 프런트에서 파일별로 확정한 EPSG(예: 'EPSG:5186' 또는 '5186'). 있으면 자동판별보다 우선.
 * 우선순위: override → .prj → 파일명 → 폴더명 → 범위·행정경계 겹침 추정(신뢰도 충족 시).
 * DB 적재 시 목표는 항상 EPSG:5181.
 */
async function resolveShpSrs(
  dir: string,
  basename: string,
  override?: string | null
): Promise<{ sourceSrs: string | null; targetSrs: string; sourceSrsError?: string }> {
  const trimmedOverride = override?.trim();
  if (trimmedOverride) {
    const normalized = /^EPSG:/i.test(trimmedOverride) ? trimmedOverride.toUpperCase() : `EPSG:${trimmedOverride}`;
    if (/^EPSG:\d{3,5}$/.test(normalized)) {
      return { sourceSrs: normalized, targetSrs: SHP_UPLOAD_TARGET_SRS };
    }
  }
  const folderName = path.basename(dir);
  let sourceSrs: string | null = null;
  try {
    const prjPath = path.join(dir, `${basename}.prj`);
    const prjContent = await fs.readFile(prjPath, 'utf-8').catch(() => '');
    sourceSrs =
      parseEpsgFromPrj(prjContent) ??
      parseEpsgFromBasename(basename) ??
      parseEpsgFromBasename(folderName);
  } catch {
    sourceSrs = parseEpsgFromBasename(basename) ?? parseEpsgFromBasename(folderName);
  }
  if (sourceSrs) {
    return { sourceSrs, targetSrs: SHP_UPLOAD_TARGET_SRS };
  }

  if (isShpBundleEmptyOrUnreadable(dir, basename)) {
    return {
      sourceSrs: null,
      targetSrs: SHP_UPLOAD_TARGET_SRS,
      sourceSrsError:
        '미리보기할 도형이 없어 좌표계를 추정할 수 없습니다. EPSG를 직접 지정하세요.',
    };
  }

  try {
    const shpPath = path.join(dir, `${basename}.shp`);
    const box = await getShpRawExtent(shpPath);
    if (!box) {
      return {
        sourceSrs: null,
        targetSrs: SHP_UPLOAD_TARGET_SRS,
        sourceSrsError:
          'SHP 범위를 확인할 수 없어 좌표계를 추정하지 못했습니다. .prj를 넣거나 EPSG를 직접 지정하세요.',
      };
    }
    const detected = await detectCrsCandidatesByExtent(box);
    if (!detected.success) {
      return {
        sourceSrs: null,
        targetSrs: SHP_UPLOAD_TARGET_SRS,
        sourceSrsError: detected.error
          ? `좌표계 추정 실패: ${detected.error}`
          : SOURCE_SRS_UNKNOWN_KO,
      };
    }
    const pick = pickConfidentCrsCandidate(detected.candidates ?? []);
    if (!pick.picked) {
      return {
        sourceSrs: null,
        targetSrs: SHP_UPLOAD_TARGET_SRS,
        sourceSrsError: pick.reason ?? SOURCE_SRS_UNKNOWN_KO,
      };
    }
    const auto = `EPSG:${pick.picked.epsg}`;
    console.info(
      `[shpUpload] 소스 CRS 자동 추정 ${basename}: ${auto} (겹침 ${(pick.picked.overlapRatio * 100).toFixed(1)}%)`
    );
    return { sourceSrs: auto, targetSrs: SHP_UPLOAD_TARGET_SRS };
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    return {
      sourceSrs: null,
      targetSrs: SHP_UPLOAD_TARGET_SRS,
      sourceSrsError: `좌표계 추정 중 오류: ${msg}`,
    };
  }
}

/**
 * ogr2ogr -t_srs 사용 시 -s_srs가 필요하다.
 * 소스 CRS 미확인이면 null — 호출측에서 실패 처리 (잘못된 CRS 가정 금지).
 */
function ogrSrsTransformArgs(sourceSrs: string | null, targetSrs: string): string[] | null {
  if (!sourceSrs) return null;
  return ['-s_srs', sourceSrs, '-t_srs', targetSrs];
}

/** 소규모공공시설도 다른 레이어와 같이 기본 저장 좌표계로 맞춘다. */
function shpTargetSrsForTable(_tableName: string, targetSrs: string): string {
  return targetSrs;
}

/**
 * Shapefile 속성(.dbf) 문자 인코딩 → ogr2ogr `-oo ENCODING=…`
 * - `.cpg` 가 알려진 값이면 사용하되 본문과 모순되면 본문을 따른다 (lib/dbfEncoding.ts)
 * - `.cpg` 가 없으면 `GGNR_SHP_DBF_ENCODING` (전역 강제)
 * - 그다음 LDID·`.dbf` 앞·뒤 샘플로 UTF-8 vs CP949 자동 판정 (`GGNR_SHP_DBF_AUTO=0` 이면 생략)
 * - 최종 기본값 `CP949`
 */
function resolveShapefileDbfEncoding(dir: string, basename: string): string {
  const fromEnv = process.env.GGNR_SHP_DBF_ENCODING?.trim();
  const cpgPath = path.join(dir, `${basename}.cpg`);
  let cpgText: string | null = null;
  try {
    if (fsSync.existsSync(cpgPath)) {
      const raw = fsSync.readFileSync(cpgPath);
      cpgText = raw.toString('utf8');
      if (!cpgText.trim() && raw.length > 0) cpgText = raw.toString('ascii');
      cpgText = cpgText.trim() ? cpgText : null;
    }
  } catch {
    cpgText = null;
  }
  // .cpg 가 있어도 알 수 없는 코드페이지(예: ISO-8859-2)면 값을 그대로 ogr2ogr 에 넘긴다
  if (cpgText && parseCpgLabel(cpgText) === null) {
    const line = cpgText.replace(/^\uFEFF/, '').split(/\r?\n/)[0]?.trim();
    if (line) return line;
  }
  if (!cpgText && fromEnv) return fromEnv;
  const autoOff = /^(0|false|no)$/i.test(process.env.GGNR_SHP_DBF_AUTO?.trim() ?? '');
  let dbfBytes: Uint8Array | null = null;
  if (!autoOff || cpgText) {
    try {
      const dbfPath = path.join(dir, `${basename}.dbf`);
      if (fsSync.existsSync(dbfPath)) dbfBytes = fsSync.readFileSync(dbfPath);
    } catch {
      dbfBytes = null;
    }
  }
  // .cpg 표기와 본문이 모순되면 본문을 따른다 (자세한 규칙은 lib/dbfEncoding.ts)
  return detectDbfEncoding(autoOff && !cpgText ? null : dbfBytes, cpgText);
}
/** DBF 필드명 슬롯(최대 10바이트)에서 null 전까지의 바이트 */
function dbfFieldNamePayload(slot11: Buffer): Buffer {
  let end = 0;
  while (end < 10 && end < slot11.length && slot11[end] !== 0) end++;
  return slot11.subarray(0, end);
}

function isValidUtf8Bytes(bytes: Buffer): boolean {
  if (bytes.length === 0) return true;
  try {
    new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    return true;
  } catch {
    return false;
  }
}

/** 완성된 UTF-8 시퀀스만 남기고, 끝의 잘린 멀티바이트는 제거 */
function stripIncompleteUtf8Bytes(bytes: Buffer): Buffer<ArrayBuffer> {
  let i = 0;
  let end = 0;
  while (i < bytes.length) {
    const b = bytes[i]!;
    if (b < 0x80) {
      i += 1;
      end = i;
      continue;
    }
    let need = 0;
    if ((b & 0xe0) === 0xc0) need = 2;
    else if ((b & 0xf0) === 0xe0) need = 3;
    else if ((b & 0xf8) === 0xf0) need = 4;
    else break;
    if (i + need > bytes.length) break;
    let ok = true;
    for (let j = 1; j < need; j++) {
      if ((bytes[i + j]! & 0xc0) !== 0x80) {
        ok = false;
        break;
      }
    }
    if (!ok) break;
    i += need;
    end = i;
  }
  return Buffer.from(bytes.subarray(0, end));
}

/**
 * DBF 필드명이 UTF-8로 잘려 PG ALTER/COPY 시
 * «UTF8 인코딩에서 사용할 수 없는 문자»(예: 0xec 0x22 0x20)가 나지 않도록 헤더를 교정한다.
 * 원본 버퍼는 변경하지 않고 새 버퍼를 반환한다.
 */
function repairDbfFieldNamesBuffer(buf: Buffer): {
  buffer: Buffer;
  changes: Array<{ index: number; to: string }>;
} {
  if (buf.length < 32) return { buffer: buf, changes: [] };
  const headerLen = buf.readUInt16LE(8);
  if (headerLen < 33 || headerLen > buf.length) return { buffer: buf, changes: [] };

  const out = Buffer.from(buf);
  type Entry = { pos: number; raw: Buffer; name: string };
  const entries: Entry[] = [];

  for (let pos = 32; pos + 32 <= headerLen && pos + 32 <= out.length && out[pos] !== 0x0d; pos += 32) {
    const raw = Buffer.from(dbfFieldNamePayload(out.subarray(pos, pos + 11)));
    let nameBuf = raw;
    if (raw.length > 0 && !isValidUtf8Bytes(raw)) {
      nameBuf = stripIncompleteUtf8Bytes(raw);
      if (nameBuf.length === 0 || !isValidUtf8Bytes(nameBuf)) {
        nameBuf = Buffer.from(`fld_${entries.length}`, 'ascii');
      }
    }
    let name = nameBuf.toString('utf8').trim();
    if (!name) name = `fld_${entries.length}`;
    entries.push({ pos, raw, name });
  }

  const used = new Set<string>();
  const changes: Array<{ index: number; to: string }> = [];

  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i]!;
    let candidate = entry.name;
    let n = 2;
    while (used.has(candidate.toLowerCase())) {
      const suffix = `_${n}`;
      let base = entry.name;
      let trial = Buffer.from(base + suffix, 'utf8');
      while (trial.length > 10 && base.length > 0) {
        base = base.slice(0, -1);
        trial = Buffer.from(base + suffix, 'utf8');
      }
      candidate = trial.length > 10 ? `f${i}_${n}`.slice(0, 10) : base + suffix;
      n += 1;
    }
    used.add(candidate.toLowerCase());

    let finalBytes = Buffer.from(candidate, 'utf8');
    if (finalBytes.length > 10) {
      finalBytes = stripIncompleteUtf8Bytes(finalBytes.subarray(0, 10));
      if (finalBytes.length === 0) finalBytes = Buffer.from(`fld_${i}`, 'ascii');
      candidate = finalBytes.toString('utf8');
    }

    const slot = Buffer.alloc(11, 0);
    finalBytes.copy(slot, 0, 0, Math.min(10, finalBytes.length));
    const before = Buffer.alloc(11, 0);
    out.copy(before, 0, entry.pos, entry.pos + 11);
    if (!before.equals(slot)) {
      slot.copy(out, entry.pos);
      changes.push({ index: i, to: candidate });
    }
  }

  return { buffer: out, changes };
}

const SHP_COPY_SIDECAR_EXTS = ['.shp', '.shx', '.dbf', '.prj', '.cpg', '.sbn', '.sbx'] as const;

/**
 * UTF-8 DBF에서 필드명이 10바이트 한도로 잘린 경우, 임시 복사본의 DBF 헤더만 고쳐 ogr2ogr에 넘긴다.
 * 원본 shp_data 파일은 수정하지 않는다.
 */
async function prepareShpWithValidDbfFieldNames(absoluteShpPath: string): Promise<{
  shpPath: string;
  cleanup: () => Promise<void>;
}> {
  const noop = async () => {};
  const dir = path.dirname(absoluteShpPath);
  const basename = path.basename(absoluteShpPath, '.shp');
  const encoding = resolveShapefileDbfEncoding(dir, basename);
  if (!/^UTF-?8$/i.test(encoding)) return { shpPath: absoluteShpPath, cleanup: noop };

  const dbfPath = path.join(dir, `${basename}.dbf`);
  try {
    if (!fsSync.existsSync(dbfPath)) return { shpPath: absoluteShpPath, cleanup: noop };
    const buf = fsSync.readFileSync(dbfPath);
    const { buffer, changes } = repairDbfFieldNamesBuffer(buf);
    if (changes.length === 0) return { shpPath: absoluteShpPath, cleanup: noop };

    const tmpDir = path.join(
      getGgnrDataDir(),
      'tmp',
      `shp_dbf_fix_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
    );
    await fs.mkdir(tmpDir, { recursive: true });
    for (const ext of SHP_COPY_SIDECAR_EXTS) {
      const src = path.join(dir, `${basename}${ext}`);
      if (!fsSync.existsSync(src)) continue;
      const dest = path.join(tmpDir, `${basename}${ext}`);
      if (ext === '.dbf') await fs.writeFile(dest, buffer);
      else await fs.copyFile(src, dest);
    }
    const shpPath = path.join(tmpDir, `${basename}.shp`);
    if (!fsSync.existsSync(shpPath)) {
      await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
      return { shpPath: absoluteShpPath, cleanup: noop };
    }
    return {
      shpPath,
      cleanup: async () => {
        await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
      },
    };
  } catch {
    return { shpPath: absoluteShpPath, cleanup: noop };
  }
}

/**
 * SHP 파일의 .prj만 읽어 EPSG 코드 판별 (파일명·폴더명 폴백 없음).
 * 마법사에서 "prj 기준" vs "폴더명 기준" 값을 구분해서 보여주기 위한 용도.
 */
export async function getShpPrjEpsg(params: { pathOrResult: string }): Promise<{ success: boolean; epsg: number | null; error?: string }> {
  try {
    const absolutePath = path.join(getGgnrDataDir(), params.pathOrResult.replace(/\//g, path.sep));
    const dir = path.dirname(absolutePath);
    const basename = path.basename(absolutePath, '.shp');
    const prjPath = path.join(dir, `${basename}.prj`);
    const prjContent = await fs.readFile(prjPath, 'utf-8').catch(() => '');
    const epsgStr = parseEpsgFromPrj(prjContent);
    if (!epsgStr || !epsgStr.startsWith('EPSG:')) {
      return { success: true, epsg: null };
    }
    const num = parseInt(epsgStr.replace('EPSG:', ''), 10);
    return { success: true, epsg: Number.isFinite(num) ? num : null };
  } catch (e: unknown) {
    return { success: false, epsg: null, error: e instanceof Error ? e.message : String(e) };
  }
}

/**
 * SHP 파일 경로에서 좌표계(EPSG 코드) 조회. .prj → shp 파일명 → 상위 폴더명 순으로 파싱.
 * 동기화 상세 모달에서 변경값(SHP) 지도 뷰 중심용.
 */
export async function getShpEpsg(params: { pathOrResult: string }): Promise<{ success: boolean; epsg: number | null; error?: string }> {
  try {
    const absolutePath = path.join(getGgnrDataDir(), params.pathOrResult.replace(/\//g, path.sep));
    const dir = path.dirname(absolutePath);
    const basename = path.basename(absolutePath, '.shp');
    const folderName = path.basename(dir);

    let epsgStr: string | null = null;
    const prjPath = path.join(dir, `${basename}.prj`);
    const prjContent = await fs.readFile(prjPath, 'utf-8').catch(() => '');
    epsgStr = parseEpsgFromPrj(prjContent) ?? parseEpsgFromBasename(basename) ?? parseEpsgFromBasename(folderName);

    if (!epsgStr || !epsgStr.startsWith('EPSG:')) {
      return { success: true, epsg: null };
    }
    const num = parseInt(epsgStr.replace('EPSG:', ''), 10);
    return { success: true, epsg: Number.isFinite(num) ? num : null };
  } catch (e: unknown) {
    return { success: false, epsg: null, error: e instanceof Error ? e.message : String(e) };
  }
}

const EMD_SCHEMA = 'public_layer';
const EMD_TABLE = 'emd';

/** ogrinfo -so -al 로 SHP 원시 범위(Extent) 조회. 좌표계 해석 없이 파일에 저장된 숫자 그대로. */
async function getShpRawExtent(absoluteShpPath: string): Promise<{ minX: number; minY: number; maxX: number; maxY: number } | null> {
  const normalized = path.normalize(absoluteShpPath);
  if (!fsSync.existsSync(normalized)) return null;

  const { cmd: ogrinfoCmd, args: prefix, env: gdalEnv } = resolveOgrInfoRun();
  const args = [...prefix, '-al', '-so', normalized];

  const stdout = await new Promise<string>((resolve, reject) => {
    const child = spawnGdalProcess(ogrinfoCmd, args, gdalEnv);
    const chunks: Buffer[] = [];
    child.stdout?.on('data', (d) => chunks.push(Buffer.isBuffer(d) ? d : Buffer.from(d, 'utf8')));
    child.on('close', (code) => resolve(code === 0 ? Buffer.concat(chunks).toString('utf8') : ''));
    child.on('error', reject);
  }).catch(() => '');

  const line = stdout.split(/\r?\n/).find((l) => /^Extent:/i.test(l.trim()));
  if (!line) return null;
  const m = line.match(/Extent:\s*\(([-\d.]+),\s*([-\d.]+)\)\s*-\s*\(([-\d.]+),\s*([-\d.]+)\)/i);
  if (!m) return null;
  const [minX, minY, maxX, maxY] = m.slice(1).map(Number);
  if (![minX, minY, maxX, maxY].every(Number.isFinite)) return null;
  return { minX, minY, maxX, maxY };
}

export type ShpCrsCandidate = {
  epsg: number;
  sourceCrs: string;
  intersectsEmd: boolean;
  overlapRatio: number;
};

/**
 * .prj/폴더명 모두로 EPSG 판별이 안 될 때의 마지막 폴백.
 * SHP 원시 범위를 후보 EPSG(한국 TM 계열)로 각각 해석해 EPSG:5181로 변환한 뒤,
 * 대한민국 읍면동(emd) 경계와 얼마나 겹치는지로 순위를 매긴다 (정사영상관리와 동일한 방식).
 */
export async function detectShpCrsCandidates(params: { pathOrResult: string }): Promise<{
  success: boolean;
  candidates?: ShpCrsCandidate[];
  /** EPSG:5181(임포트 시 최종 목표 좌표계) 비교용 참고 값. 후보 목록(경계 교차)에 없어도 항상 계산해서 반환 */
  reference5181?: ShpCrsCandidate;
  /** shp/shx/dbf 없거나 0바이트 — 범위·미리보기 불가 */
  emptyShp?: boolean;
  error?: string;
}> {
  try {
    const pathOrResult = params?.pathOrResult?.trim();
    if (!pathOrResult) return { success: false, error: 'pathOrResult가 필요합니다.' };
    const absolutePath = path.join(getGgnrDataDir(), pathOrResult.replace(/\//g, path.sep));
    const dir = path.dirname(absolutePath);
    const basename = path.basename(absolutePath, '.shp');
    if (isShpBundleEmptyOrUnreadable(dir, basename)) {
      return {
        success: true,
        candidates: [],
        emptyShp: true,
        error: '미리보기할 도형이 없습니다.',
      };
    }
    const box = await getShpRawExtent(absolutePath);
    if (!box) return { success: false, error: 'SHP 범위를 확인할 수 없습니다.' };
    return await detectCrsCandidatesByExtent(box);
  } catch (e: unknown) {
    return { success: false, error: e instanceof Error ? e.message : String(e) };
  }
}

/**
 * 원시 범위(좌표계 미해석 숫자)를 한국 TM 후보 EPSG 로 각각 해석해 읍면동(emd) 경계와의 겹침으로 순위를 매긴다.
 * 호출부는 box 값이 유한한 숫자인지 반드시 검증해야 한다 (SQL 에 그대로 들어감).
 */
export async function detectCrsCandidatesByExtent(box: { minX: number; minY: number; maxX: number; maxY: number }): Promise<{
  success: boolean;
  candidates?: ShpCrsCandidate[];
  reference5181?: ShpCrsCandidate;
  error?: string;
}> {
  try {
    const { db } = await import('@/database/db');
    const { sql } = await import('drizzle-orm');

    const gc = await db.execute(sql`
      SELECT f_geometry_column AS name, srid
      FROM geometry_columns
      WHERE f_table_schema = ${EMD_SCHEMA} AND f_table_name = ${EMD_TABLE}
      LIMIT 1
    `);
    const gcRow = gc.rows?.[0] as { name?: string; srid?: number } | undefined;
    if (!gcRow?.name) return { success: false, error: 'emd 경계 테이블을 찾을 수 없습니다.' };
    const geomCol = `"${String(gcRow.name).replace(/"/g, '""')}"`;
    const emdSrid = Number(gcRow.srid ?? 0) > 0 ? Number(gcRow.srid) : 5181;
    const emdGeomExpr =
      emdSrid === 5181
        ? `ST_SetSRID(ST_Union(${geomCol}), 5181)`
        : `ST_Transform(ST_SetSRID(ST_Union(${geomCol}), ${emdSrid}), 5181)`;

    const candidateCodes = KOREA_TM_EPSG_CANDIDATES.map((c) => c.code);
    const candidates: ShpCrsCandidate[] = [];
    let reference5181: ShpCrsCandidate | undefined;
    for (const epsg of candidateCodes) {
      const q = await db.execute(sql.raw(`
        WITH src AS (
          SELECT
            ST_Transform(ST_SetSRID(ST_MakePoint(${box.minX}, ${box.minY}), ${epsg}), 5181) AS p1,
            ST_Transform(ST_SetSRID(ST_MakePoint(${box.maxX}, ${box.minY}), ${epsg}), 5181) AS p2,
            ST_Transform(ST_SetSRID(ST_MakePoint(${box.maxX}, ${box.maxY}), ${epsg}), 5181) AS p3,
            ST_Transform(ST_SetSRID(ST_MakePoint(${box.minX}, ${box.maxY}), ${epsg}), 5181) AS p4
        ),
        env AS (
          SELECT ST_MakeEnvelope(
            LEAST(ST_X(p1), ST_X(p2), ST_X(p3), ST_X(p4)),
            LEAST(ST_Y(p1), ST_Y(p2), ST_Y(p3), ST_Y(p4)),
            GREATEST(ST_X(p1), ST_X(p2), ST_X(p3), ST_X(p4)),
            GREATEST(ST_Y(p1), ST_Y(p2), ST_Y(p3), ST_Y(p4)),
            5181
          ) AS g
          FROM src
        ),
        emd AS (
          SELECT ${emdGeomExpr} AS g
          FROM "${EMD_SCHEMA}"."${EMD_TABLE}"
        )
        SELECT
          ST_Intersects(env.g, emd.g) AS intersects_emd,
          CASE WHEN ST_Area(env.g) <= 0 THEN 0
               ELSE ST_Area(ST_Intersection(env.g, emd.g)) / ST_Area(env.g)
          END AS overlap_ratio
        FROM env, emd
      `));
      const row = q.rows?.[0] as { intersects_emd?: boolean; overlap_ratio?: number } | undefined;
      const intersectsEmd = !!row?.intersects_emd;
      const overlapRatio = Number(row?.overlap_ratio ?? 0);
      const entry: ShpCrsCandidate = { epsg, sourceCrs: `EPSG:${epsg}`, intersectsEmd, overlapRatio };
      if (epsg === 5181) reference5181 = entry;
      if (intersectsEmd) {
        candidates.push(entry);
      }
    }
    candidates.sort((a, b) => b.overlapRatio - a.overlapRatio);
    return { success: true, candidates, reference5181 };
  } catch (e: unknown) {
    return { success: false, error: e instanceof Error ? e.message : String(e) };
  }
}

/**
 * 좌표계 후보 확인 모달 미리보기용: SHP 도형을 좌표계 해석 없이(원시 숫자 그대로) GeoJSON으로 변환.
 * 프런트에서 후보 EPSG를 dataProjection으로 지정해 지도에 겹쳐 그리면, 각 후보를 눈으로 비교할 수 있다.
 */
export async function getShpRawGeojson(params: { pathOrResult: string; maxFeatures?: number }): Promise<{
  success: boolean;
  geojson?: Record<string, unknown>;
  emptyShp?: boolean;
  error?: string;
}> {
  let tmpOut: string | null = null;
  try {
    const pathOrResult = params?.pathOrResult?.trim();
    if (!pathOrResult) return { success: false, error: 'pathOrResult가 필요합니다.' };
    const absolutePath = path.join(getGgnrDataDir(), pathOrResult.replace(/\//g, path.sep));
    if (!fsSync.existsSync(absolutePath)) return { success: false, error: '파일을 찾을 수 없습니다.' };

    const dir = path.dirname(absolutePath);
    const basename = path.basename(absolutePath, '.shp');
    if (isShpBundleEmptyOrUnreadable(dir, basename)) {
      return {
        success: false,
        emptyShp: true,
        error: '미리보기할 도형이 없습니다.',
      };
    }

    // 미리보기만 필요하므로 변환 단계에서부터 feature 수 제한 (대용량 SHP 전체 GeoJSON화 방지)
    const maxFeatures = Math.max(1, Math.min(params?.maxFeatures ?? 2000, 5000));

    const tmpDir = path.join(getGgnrDataDir(), 'tmp');
    await fs.mkdir(tmpDir, { recursive: true });
    tmpOut = path.join(tmpDir, `shp_raw_preview_${Date.now()}_${Math.random().toString(36).slice(2)}.geojson`);

    const result = await runOgr2ogr([
      '-f', 'GeoJSON', tmpOut, absolutePath,
      '-a_srs', 'EPSG:4326',
      '-limit', String(maxFeatures),
    ]);
    if (result.code !== 0) {
      return { success: false, error: result.stderr || 'ogr2ogr 실패' };
    }

    const raw = await fs.readFile(tmpOut, 'utf-8');
    const geojson = JSON.parse(raw) as { features?: unknown[] };
    if (Array.isArray(geojson.features) && geojson.features.length > maxFeatures) {
      geojson.features = geojson.features.slice(0, maxFeatures);
    }
    return { success: true, geojson: geojson as Record<string, unknown> };
  } catch (e: unknown) {
    return { success: false, error: e instanceof Error ? e.message : String(e) };
  } finally {
    if (tmpOut) await fs.unlink(tmpOut).catch(() => {});
  }
}

/** 신규 업로드 시 extra로 뺄 SHP 속성 매핑 */
export type ShpExtraFieldMapping = {
  sourceField: string;
  labelKo?: string;
  dataType?: string;
};

const SHP_EXTRA_SKIP_ATTR_NAMES = new Set([
  'ogc_fid',
  'fid',
  'geom',
  'wkb_geometry',
  'shape',
  'the_geom',
  'extra',
]);

function mapOgrFieldTypeToExtra(raw: string): string {
  const t = String(raw ?? '').toLowerCase();
  if (/int|integer|long|short/.test(t)) return 'number';
  if (/real|float|double|numeric/.test(t)) return 'number';
  if (/date|time/.test(t)) return 'text';
  return 'text';
}

/**
 * ogrinfo -al -so 로 SHP 속성 필드 목록 (도형·FID 제외).
 * 테이블 생성 전 2단계 선택용.
 */
export async function listShpAttributeFields(params: { pathOrResult: string }): Promise<{
  success: boolean;
  fields: Array<{ name: string; dataType: string }>;
  error?: string;
}> {
  try {
    const pathOrResult = params?.pathOrResult?.trim();
    if (!pathOrResult) return { success: false, fields: [], error: 'pathOrResult가 필요합니다.' };
    const absolutePath = path.join(getGgnrDataDir(), pathOrResult.replace(/\//g, path.sep));
    if (!fsSync.existsSync(absolutePath)) {
      return { success: false, fields: [], error: '파일을 찾을 수 없습니다.' };
    }
    const dir = path.dirname(absolutePath);
    const basename = path.basename(absolutePath, '.shp');
    if (isShpBundleEmptyOrUnreadable(dir, basename)) {
      return { success: true, fields: [] };
    }

    const { cmd: ogrinfoCmd, args: prefix, env: gdalEnv } = resolveOgrInfoRun();
    const args = [...prefix, '-al', '-so', absolutePath];
    const stdout = await new Promise<string>((resolve) => {
      const child = spawnGdalProcess(ogrinfoCmd, args, gdalEnv);
      const chunks: Buffer[] = [];
      child.stdout?.on('data', (d) => chunks.push(Buffer.isBuffer(d) ? d : Buffer.from(d, 'utf8')));
      child.on('close', (code) => {
        resolve(code === 0 ? Buffer.concat(chunks).toString('utf8') : '');
      });
      child.on('error', () => resolve(''));
    });

    const fields: Array<{ name: string; dataType: string }> = [];
    const seen = new Set<string>();
    for (const line of stdout.split(/\r?\n/)) {
      const m = line.match(
        /^\s*([A-Za-z_][\w]*)\s*:\s*(String|WideString|Integer64|Integer|Real|DateTime|Date|Time|Binary)\b/i
      );
      if (!m) continue;
      const name = m[1];
      const key = name.toLowerCase();
      if (SHP_EXTRA_SKIP_ATTR_NAMES.has(key)) continue;
      if (seen.has(key)) continue;
      seen.add(key);
      fields.push({ name, dataType: mapOgrFieldTypeToExtra(m[2]) });
    }
    return { success: true, fields };
  } catch (e: unknown) {
    return { success: false, fields: [], error: e instanceof Error ? e.message : String(e) };
  }
}

/**
 * 선택한 속성이 extra jsonb로 어떻게 들어가는지 샘플 1건 미리보기.
 */
export async function previewShpExtraJson(params: {
  pathOrResult: string;
  fields?: ShpExtraFieldMapping[];
}): Promise<{
  success: boolean;
  /** 저장 형식과 동일: [{"컬럼명":"값", ...}] */
  preview?: Array<Record<string, string>>;
  error?: string;
}> {
  try {
    const pathOrResult = params?.pathOrResult?.trim();
    if (!pathOrResult) return { success: false, error: 'pathOrResult가 필요합니다.' };
    const mappings = (Array.isArray(params?.fields) ? params.fields : [])
      .map((f) => ({
        sourceField: String(f?.sourceField ?? '').trim(),
        labelKo: String(f?.labelKo ?? '').trim(),
        dataType: String(f?.dataType ?? 'text').trim() || 'text',
      }))
      .filter((f) => f.sourceField);
    if (mappings.length === 0) {
      return { success: true, preview: [] };
    }

    const geo = await getShpRawGeojson({ pathOrResult, maxFeatures: 1 });
    if (!geo.success) {
      return { success: false, error: geo.error ?? '샘플을 읽지 못했습니다.' };
    }
    const features = Array.isArray((geo.geojson as { features?: unknown[] })?.features)
      ? ((geo.geojson as { features: Array<{ properties?: Record<string, unknown> }> }).features)
      : [];
    const props = (features[0]?.properties ?? {}) as Record<string, unknown>;
    const propKeyByLower = new Map(
      Object.keys(props).map((k) => [k.toLowerCase(), k] as const)
    );

    const row: Record<string, string> = {};
    for (const m of mappings) {
      const srcKey = propKeyByLower.get(m.sourceField.toLowerCase()) ?? m.sourceField;
      const raw = props[srcKey];
      const key = m.labelKo || m.sourceField;
      row[key] = raw == null ? '' : String(raw);
    }
    return { success: true, preview: [row] };
  } catch (e: unknown) {
    return { success: false, error: e instanceof Error ? e.message : String(e) };
  }
}

/**
 * 신규 테이블 생성 직후: 고른 일반 컬럼 값을 extra jsonb로 옮기고 해당 컬럼을 제거한다.
 * 매핑이 없으면 아무 것도 하지 않는다.
 */
/** define fields JSON에서 본문 컬럼으로 남은 선택 속성을 제거 (extra 전용으로만 남김) */
function prunePackedColumnsFromDefineFields(tableName: string, droppedDbCols: string[]): void {
  const fieldsPath = getDefineFieldsFilePath(tableName);
  if (!fsSync.existsSync(fieldsPath)) return;
  try {
    const parsed = JSON.parse(fsSync.readFileSync(fieldsPath, 'utf-8'));
    if (!Array.isArray(parsed)) return;
    const dropSet = new Set(
      droppedDbCols.map((c) => String(c ?? '').trim().toLowerCase()).filter(Boolean)
    );
    if (dropSet.size === 0) return;
    const next = (parsed as Record<string, unknown>[]).filter((f) => {
      const name = String(f?.define_field_name ?? '').trim().toLowerCase();
      if (!name || isLayerExtraFieldName(name)) return false;
      return !dropSet.has(name);
    });
    fsSync.writeFileSync(fieldsPath, `${JSON.stringify(next, null, 2)}\n`, 'utf-8');
  } catch {
    // define 정리 실패해도 DB DROP이 우선 — 이후 createDefine이 DB 기준으로 맞춤
  }
}

export async function packShpExtraColumnsAfterCreate(params: {
  pathOrResult: string;
  fields?: ShpExtraFieldMapping[];
  dbSchema?: 'layer' | 'public_layer';
}): Promise<{ success: boolean; packed?: number; error?: string }> {
  const mappings = (Array.isArray(params?.fields) ? params.fields : [])
    .map((f) => ({
      sourceField: String(f?.sourceField ?? '').trim(),
      labelKo: String(f?.labelKo ?? '').trim(),
      dataType: String(f?.dataType ?? 'text').trim() || 'text',
    }))
    .filter((f) => f.sourceField && !SHP_EXTRA_SKIP_ATTR_NAMES.has(f.sourceField.toLowerCase()));
  if (mappings.length === 0) return { success: true, packed: 0 };

  const pathOrResult = String(params?.pathOrResult ?? '').trim();
  if (!pathOrResult) return { success: false, error: 'pathOrResult가 필요합니다.' };
  const tableName = shpTableNameFromRelPath(pathOrResult);
  const dbSchema =
    params.dbSchema === 'public_layer' || params.dbSchema === 'layer'
      ? params.dbSchema
      : await resolveDefineTableSchema(tableName);

  try {
    const { db } = await import('@/database/db');
    const { sql } = await import('drizzle-orm');
    const esc = (v: string) => v.replace(/'/g, "''");
    const qIdent = (v: string) => `"${String(v).replace(/"/g, '""')}"`;
    const fq = `${qIdent(dbSchema)}.${qIdent(tableName)}`;

    // 1) 매핑→실컬럼 먼저 확정 (extra 컬럼 추가 전에 실패하면 본문만 유지)
    const colRes = await db.execute(
      sql.raw(
        `SELECT column_name
         FROM information_schema.columns
         WHERE table_schema = '${esc(dbSchema)}'
           AND table_name = '${esc(tableName)}'`
      )
    );
    const dbCols = (colRes.rows as Array<{ column_name?: string }>).map((r) =>
      String(r.column_name ?? '').trim()
    ).filter(Boolean);
    const colByLower = new Map(dbCols.map((c) => [c.toLowerCase(), c] as const));

    const resolved: Array<{
      dbCol: string;
      fieldName: string;
      dataType: string;
      sortOrder: number;
    }> = [];
    const seenDb = new Set<string>();
    const missingSources: string[] = [];
    mappings.forEach((m, idx) => {
      const dbCol = colByLower.get(m.sourceField.toLowerCase());
      if (!dbCol) {
        missingSources.push(m.sourceField);
        return;
      }
      if (SHP_EXTRA_SKIP_ATTR_NAMES.has(dbCol.toLowerCase())) return;
      if (seenDb.has(dbCol.toLowerCase())) return;
      seenDb.add(dbCol.toLowerCase());
      resolved.push({
        dbCol,
        fieldName: m.labelKo || m.sourceField,
        dataType: m.dataType || 'text',
        sortOrder: idx + 1,
      });
    });
    if (resolved.length === 0) {
      return {
        success: false,
        error:
          missingSources.length > 0
            ? `선택한 속성에 해당하는 테이블 컬럼을 찾지 못했습니다: ${missingSources.join(', ')}`
            : '선택한 속성에 해당하는 테이블 컬럼을 찾지 못했습니다.',
      };
    }
    if (missingSources.length > 0) {
      return {
        success: false,
        error: `일부 선택 속성을 테이블 컬럼에서 찾지 못했습니다: ${missingSources.join(', ')}`,
      };
    }

    const { addLayerExtraColumn, saveLayerExtraDefs } = await import('@/service/layerExtraService');
    const addRes = await addLayerExtraColumn({ tableName, tableSchema: dbSchema });
    if (!addRes.success) {
      return { success: false, error: addRes.error ?? 'extra 컬럼 추가에 실패했습니다.' };
    }

    // 2) 본문 컬럼 값 → extra jsonb  [{"컬럼명":"값", ...}]
    const kvPairs = resolved
      .map((r) => `'${esc(r.fieldName)}', COALESCE(${qIdent(r.dbCol)}::text, '')`)
      .join(',\n            ');

    await db.execute(
      sql.raw(
        `UPDATE ${fq} SET extra = jsonb_build_array(jsonb_build_object(${kvPairs}))`
      )
    );

    // 3) 본문 컬럼 제거 — extra에만 남긴다
    for (const r of resolved) {
      await db.execute(
        sql.raw(`ALTER TABLE ${fq} DROP COLUMN IF EXISTS ${qIdent(r.dbCol)}`)
      );
    }

    // 4) DROP 검증 — 남아 있으면 실패 처리
    const verifyRes = await db.execute(
      sql.raw(
        `SELECT column_name
         FROM information_schema.columns
         WHERE table_schema = '${esc(dbSchema)}'
           AND table_name = '${esc(tableName)}'
           AND lower(column_name) IN (${resolved.map((r) => `'${esc(r.dbCol.toLowerCase())}'`).join(',')})`
      )
    );
    const stillThere = (verifyRes.rows as Array<{ column_name?: string }>)
      .map((r) => String(r.column_name ?? '').trim())
      .filter(Boolean);
    if (stillThere.length > 0) {
      return {
        success: false,
        error: `추가속성으로 옮긴 뒤에도 본문 컬럼이 남아 있습니다: ${stillThere.join(', ')}`,
      };
    }

    prunePackedColumnsFromDefineFields(
      tableName,
      resolved.map((r) => r.dbCol)
    );

    const defRes = await saveLayerExtraDefs({
      tableName,
      tableSchema: dbSchema,
      items: resolved.map((r) => ({
        fieldName: r.fieldName,
        dataType: r.dataType,
        sortOrder: r.sortOrder,
      })),
    });
    if (!defRes.success) {
      return {
        success: false,
        error: defRes.error ?? '추가속성 정의 저장에 실패했습니다.',
      };
    }

    await writeShpExtraSourceMap(
      tableName,
      resolved.map((r) => ({
        sourceField: r.dbCol,
        fieldName: r.fieldName,
        dataType: r.dataType,
        sortOrder: r.sortOrder,
      }))
    );

    return { success: true, packed: resolved.length };
  } catch (e: unknown) {
    return { success: false, error: e instanceof Error ? e.message : String(e) };
  }
}

/**
 * 기존 레이어 재업로드 — 추가속성 유지 또는 다시 지정.
 * 원본 컬럼 매핑은 defineLayer/extraMap JSON에만 저장 (DB ALTER 없음).
 */
export async function prepareExistingShpExtra(params: {
  pathOrResult: string;
  mode: 'keep' | 'respecify';
  fields?: ShpExtraFieldMapping[];
  dbSchema?: 'layer' | 'public_layer';
}): Promise<{ success: boolean; mode?: 'keep' | 'respecify'; packed?: number; error?: string }> {
  const pathOrResult = String(params?.pathOrResult ?? '').trim();
  if (!pathOrResult) return { success: false, error: 'pathOrResult가 필요합니다.' };
  const mode = params.mode === 'respecify' ? 'respecify' : 'keep';
  const tableName = shpTableNameFromRelPath(pathOrResult);
  const dbSchema =
    params.dbSchema === 'public_layer' || params.dbSchema === 'layer'
      ? params.dbSchema
      : await resolveDefineTableSchema(tableName);

  if (mode === 'respecify') {
    const fields = Array.isArray(params.fields) ? params.fields : [];
    if (fields.length === 0) {
      return { success: false, error: '다시 지정할 추가속성을 선택하세요.' };
    }
    // 본문 컬럼이 아직 있으면 pack(옮기기+DROP). 이미 빠진 재업로드는 정의·매핑만 갱신(값은 정합성 반영 시).
    try {
      const { db } = await import('@/database/db');
      const { sql } = await import('drizzle-orm');
      const esc = (v: string) => v.replace(/'/g, "''");
      const colRes = await db.execute(
        sql.raw(
          `SELECT column_name
           FROM information_schema.columns
           WHERE table_schema = '${esc(dbSchema)}'
             AND table_name = '${esc(tableName)}'`
        )
      );
      const colByLower = new Map(
        (colRes.rows as Array<{ column_name?: string }>)
          .map((r) => String(r.column_name ?? '').trim())
          .filter(Boolean)
          .map((c) => [c.toLowerCase(), c] as const)
      );
      const sources = fields
        .map((f) => String(f?.sourceField ?? '').trim())
        .filter((s) => s && !SHP_EXTRA_SKIP_ATTR_NAMES.has(s.toLowerCase()));
      const allBodyExist =
        sources.length > 0 && sources.every((s) => colByLower.has(s.toLowerCase()));

      if (allBodyExist) {
        const pack = await packShpExtraColumnsAfterCreate({
          pathOrResult,
          fields,
          dbSchema,
        });
        if (!pack.success) {
          return { success: false, error: pack.error ?? '추가속성 다시 지정에 실패했습니다.' };
        }
        return { success: true, mode, packed: pack.packed ?? 0 };
      }

      const listed = await listShpAttributeFields({ pathOrResult });
      const shpByLower = new Map(
        (listed.fields ?? []).map((f) => [f.name.toLowerCase(), f.name] as const)
      );
      const missingInShp: string[] = [];
      const resolved: ShpExtraSourceMapItem[] = [];
      fields.forEach((f, idx) => {
        const src = String(f?.sourceField ?? '').trim();
        if (!src || SHP_EXTRA_SKIP_ATTR_NAMES.has(src.toLowerCase())) return;
        const shpName = shpByLower.get(src.toLowerCase());
        if (!shpName) {
          missingInShp.push(src);
          return;
        }
        resolved.push({
          sourceField: shpName,
          fieldName: String(f?.labelKo ?? '').trim() || shpName,
          dataType: String(f?.dataType ?? 'text').trim() || 'text',
          sortOrder: idx + 1,
        });
      });
      if (missingInShp.length > 0) {
        return {
          success: false,
          error: `SHP에 없는 속성입니다: ${missingInShp.join(', ')}`,
        };
      }
      if (resolved.length === 0) {
        return { success: false, error: '다시 지정할 추가속성을 선택하세요.' };
      }

      const { addLayerExtraColumn, saveLayerExtraDefs } = await import('@/service/layerExtraService');
      const addRes = await addLayerExtraColumn({ tableName, tableSchema: dbSchema });
      if (!addRes.success) {
        return { success: false, error: addRes.error ?? 'extra 컬럼 확인에 실패했습니다.' };
      }
      const defRes = await saveLayerExtraDefs({
        tableName,
        tableSchema: dbSchema,
        items: resolved.map((r) => ({
          fieldName: r.fieldName,
          dataType: r.dataType,
          sortOrder: r.sortOrder,
        })),
      });
      if (!defRes.success) {
        return { success: false, error: defRes.error ?? '추가속성 정의 저장에 실패했습니다.' };
      }
      await writeShpExtraSourceMap(tableName, resolved);
      return { success: true, mode, packed: resolved.length };
    } catch (e: unknown) {
      return { success: false, error: e instanceof Error ? e.message : String(e) };
    }
  }

  // keep — 매핑 없으면 SHP 속성명↔정의 fieldName으로 보강 시도
  try {
    let map = await readShpExtraSourceMap(tableName);
    if (map.length === 0) {
      const { getLayerExtraDefs, addLayerExtraColumn } = await import('@/service/layerExtraService');
      const defsRes = await getLayerExtraDefs({ tableName, tableSchema: dbSchema });
      const items = defsRes.items ?? [];
      if (items.length > 0) {
        const listed = await listShpAttributeFields({ pathOrResult });
        const shpByLower = new Map(
          (listed.fields ?? []).map((f) => [f.name.toLowerCase(), f.name] as const)
        );
        map = items
          .map((it, idx) => {
            const byName = shpByLower.get(it.fieldName.toLowerCase());
            if (!byName) return null;
            return {
              sourceField: byName,
              fieldName: it.fieldName,
              dataType: it.dataType || 'text',
              sortOrder: it.sortOrder || idx + 1,
            };
          })
          .filter((x): x is ShpExtraSourceMapItem => x != null);
        if (map.length > 0) await writeShpExtraSourceMap(tableName, map);
        const addRes = await addLayerExtraColumn({ tableName, tableSchema: dbSchema });
        if (!addRes.success) {
          return { success: false, error: addRes.error ?? 'extra 컬럼 확인에 실패했습니다.' };
        }
      }
    }
    return { success: true, mode, packed: map.length };
  } catch (e: unknown) {
    return { success: false, error: e instanceof Error ? e.message : String(e) };
  }
}

export type ShpStatusRow = {
  sourceFile: string;
  pathOrResult: string;
  at: string;
  epsg: string | null;
  /** POINT / LINE / POLYGON (defineLayer 또는 SHP 파일에서 조회) */
  geometryType: ShpGeometryType | null;
  table: boolean;
  layer: boolean;
  style: boolean;
  define: boolean;
  size?: number;
};

const DEFINE_LAYER_FIELDS_DIR = path.join(process.cwd(), 'src', 'config', 'defineLayer', 'fields');
/** 레거시 json → DB 이전용 (신규 쓰기는 public.layer_extra_source) */
const DEFINE_LAYER_EXTRA_MAP_DIR = path.join(process.cwd(), 'src', 'config', 'defineLayer', 'extraMap');

function getDefineFieldsFilePath(tableKey: string): string {
  const safe = safeTableName(tableKey);
  return path.join(DEFINE_LAYER_FIELDS_DIR, `table_${safe}.json`);
}

/** SHP→extra 원본 컬럼 매핑 (재업로드 구조검증·값 반영용). DB layer_extra_source. */
export type ShpExtraSourceMapItem = {
  sourceField: string;
  fieldName: string;
  dataType: string;
  sortOrder: number;
};

function getShpExtraMapFilePath(tableKey: string): string {
  const safe = safeTableName(tableKey);
  return path.join(DEFINE_LAYER_EXTRA_MAP_DIR, `table_${safe}.json`);
}

function normalizeExtraMapItem(raw: unknown, idx: number): ShpExtraSourceMapItem | null {
  const r = raw as Record<string, unknown>;
  const sourceField = String(r?.sourceField ?? '').trim();
  const fieldName = String(r?.fieldName ?? sourceField).trim();
  if (!sourceField || !fieldName) return null;
  return {
    sourceField,
    fieldName,
    dataType: String(r?.dataType ?? 'text').trim() || 'text',
    sortOrder: Number.isFinite(Number(r?.sortOrder)) ? Number(r.sortOrder) : idx + 1,
  };
}

/** 레거시 extraMap json 읽기 (DB 비어 있을 때 1회 이전용) */
function readLegacyShpExtraMapFile(tableKey: string): {
  knownSources: string[];
  active: ShpExtraSourceMapItem[];
} {
  const filePath = getShpExtraMapFilePath(tableKey);
  try {
    if (!fsSync.existsSync(filePath)) return { knownSources: [], active: [] };
    const parsed = JSON.parse(fsSync.readFileSync(filePath, 'utf-8'));
    if (Array.isArray(parsed)) {
      const active = parsed
        .map((raw, idx) => normalizeExtraMapItem(raw, idx))
        .filter((x): x is ShpExtraSourceMapItem => x != null);
      return { knownSources: [...new Set(active.map((a) => a.sourceField))], active };
    }
    if (parsed && typeof parsed === 'object') {
      const obj = parsed as Record<string, unknown>;
      const active = (Array.isArray(obj.active) ? obj.active : [])
        .map((raw, idx) => normalizeExtraMapItem(raw, idx))
        .filter((x): x is ShpExtraSourceMapItem => x != null);
      const knownFromFile = Array.isArray(obj.knownSources)
        ? obj.knownSources.map((s) => String(s ?? '').trim()).filter(Boolean)
        : [];
      return {
        knownSources: [...new Set([...knownFromFile, ...active.map((a) => a.sourceField)])],
        active,
      };
    }
    return { knownSources: [], active: [] };
  } catch {
    return { knownSources: [], active: [] };
  }
}

async function migrateLegacyExtraMapToDbIfNeeded(
  tableKey: string,
  dbSchema: 'layer' | 'public_layer'
): Promise<void> {
  const {
    listLayerExtraSources,
    saveLayerExtraSourcesActive,
  } = await import('@/service/layerExtraService');
  const existing = await listLayerExtraSources({ tableName: tableKey, tableSchema: dbSchema });
  if ((existing.items ?? []).length > 0) return;

  const legacy = readLegacyShpExtraMapFile(tableKey);
  if (legacy.knownSources.length === 0 && legacy.active.length === 0) return;

  const activeByLower = new Map(
    legacy.active.map((a) => [a.sourceField.toLowerCase(), a] as const)
  );
  const items = legacy.knownSources.map((src, idx) => {
    const hit = activeByLower.get(src.toLowerCase());
    return {
      sourceField: hit?.sourceField ?? src,
      fieldName: hit?.fieldName ?? src,
      dataType: hit?.dataType ?? 'text',
      sortOrder: hit?.sortOrder ?? idx + 1,
    };
  });
  // known만 있고 active에 없는 것도 이력을 넣되, active 표시는 legacy.active만
  await saveLayerExtraSourcesActive({
    tableName: tableKey,
    tableSchema: dbSchema,
    items: legacy.active.length > 0 ? legacy.active : items,
  });
  // knownSources 중 active에 없던 이름만 추가로 UPSERT( is_active=false 유지하려면
  // save가 active만 true로 두고 나머지를 false로 바꾸므로, known 전체를 한 번에 넣되
  // active 집합만 true가 되게 이미 처리됨. known만 더 있으면 비active로 INSERT )
  if (legacy.knownSources.length > legacy.active.length) {
    const { db } = await import('@/database/db');
    const { sql } = await import('drizzle-orm');
    const esc = (v: string) => v.replace(/'/g, "''");
    for (const src of legacy.knownSources) {
      if (activeByLower.has(src.toLowerCase())) continue;
      await db.execute(
        sql.raw(
          `INSERT INTO public.layer_extra_source
             (table_schema, table_name, source_field, field_name, data_type, is_active, sort_order)
           VALUES
             ('${esc(dbSchema)}', '${esc(tableKey)}', '${esc(src)}', '${esc(src)}', 'text', false, 0)
           ON CONFLICT (table_schema, table_name, source_field) DO NOTHING`
        )
      );
    }
  }
}

async function resolveExtraMapSchema(tableKey: string): Promise<'layer' | 'public_layer'> {
  return resolveDefineTableSchema(tableKey);
}

/** 현재 extra 값 반영용 active 매핑 (DB) */
async function readShpExtraSourceMap(tableKey: string): Promise<ShpExtraSourceMapItem[]> {
  const dbSchema = await resolveExtraMapSchema(tableKey);
  await migrateLegacyExtraMapToDbIfNeeded(tableKey, dbSchema);
  const { listLayerExtraSources } = await import('@/service/layerExtraService');
  const res = await listLayerExtraSources({
    tableName: tableKey,
    tableSchema: dbSchema,
    activeOnly: true,
  });
  return (res.items ?? []).map((it) => ({
    sourceField: it.sourceField,
    fieldName: it.fieldName || it.sourceField,
    dataType: it.dataType || 'text',
    sortOrder: it.sortOrder || 0,
  }));
}

/** 구조검증용 — 예전에 본문에서 뺀 SHP 원본 필드명(소문자) */
async function readShpExtraKnownSourceSet(tableKey: string): Promise<Set<string>> {
  const dbSchema = await resolveExtraMapSchema(tableKey);
  await migrateLegacyExtraMapToDbIfNeeded(tableKey, dbSchema);
  const { listLayerExtraSources } = await import('@/service/layerExtraService');
  const res = await listLayerExtraSources({
    tableName: tableKey,
    tableSchema: dbSchema,
    activeOnly: false,
  });
  return new Set(
    (res.items ?? [])
      .map((it) => normalizeFieldName(it.sourceField))
      .filter(Boolean)
  );
}

/**
 * active 교체 + knownSources 누적(행 삭제 없음). public.layer_extra_source.
 */
async function writeShpExtraSourceMap(
  tableKey: string,
  items: ShpExtraSourceMapItem[]
): Promise<void> {
  const dbSchema = await resolveExtraMapSchema(tableKey);
  await migrateLegacyExtraMapToDbIfNeeded(tableKey, dbSchema);
  const { saveLayerExtraSourcesActive } = await import('@/service/layerExtraService');
  const cleaned = items
    .map((it, idx) => ({
      sourceField: String(it.sourceField ?? '').trim(),
      fieldName: String(it.fieldName ?? '').trim() || String(it.sourceField ?? '').trim(),
      dataType: String(it.dataType ?? 'text').trim() || 'text',
      sortOrder: Number.isFinite(Number(it.sortOrder)) ? Number(it.sortOrder) : idx + 1,
    }))
    .filter((it) => it.sourceField && it.fieldName);
  const saved = await saveLayerExtraSourcesActive({
    tableName: tableKey,
    tableSchema: dbSchema,
    items: cleaned,
  });
  if (!saved.success) {
    throw new Error(saved.error ?? 'layer_extra_source 저장에 실패했습니다.');
  }
}

/** 재업로드 UI·구조검증용 — 저장된 extra 원본 매핑 조회 (active) */
export async function getShpExtraSourceMap(params: {
  pathOrResult?: string;
  tableName?: string;
}): Promise<{ success: boolean; items: ShpExtraSourceMapItem[]; error?: string }> {
  try {
    const pathOrResult = String(params?.pathOrResult ?? '').trim();
    const tableName = String(params?.tableName ?? '').trim()
      || (pathOrResult ? shpTableNameFromRelPath(pathOrResult) : '');
    if (!tableName) return { success: false, items: [], error: 'tableName이 필요합니다.' };
    return { success: true, items: await readShpExtraSourceMap(tableName) };
  } catch (e: unknown) {
    return { success: false, items: [], error: e instanceof Error ? e.message : String(e) };
  }
}

function equalsTableName(a: string, b: string): boolean {
  return String(a ?? '').trim().toLowerCase() === String(b ?? '').trim().toLowerCase();
}

function findLayerTableByName(
  tables: Array<{ schema: string; table: string }>,
  wanted: string,
  schema: string = 'layer'
): { schema: string; table: string } | null {
  return tables.find((t) => t.schema === schema && equalsTableName(t.table, wanted)) ?? null;
}

/** tables.json에 이미 등록된 스키마가 있으면 그대로 사용(기본 layer). 레이어 설정(Layer) 탭에서 지정한 스키마를 SHP 업로드 파이프라인이 존중하도록 함. */
async function resolveDefineTableSchema(layerName: string): Promise<'layer' | 'public_layer'> {
  const defineRes = await getDefineLayerTables();
  if (defineRes.success && Array.isArray(defineRes.tables)) {
    const row = defineRes.tables.find(
      (r) =>
        String((r as Record<string, unknown>).define_table_name ?? '').trim().toLowerCase() ===
        layerName.toLowerCase()
    );
    if (row && String((row as Record<string, unknown>).define_table_schema ?? '').trim() === 'public_layer') {
      return 'public_layer';
    }
  }
  return 'layer';
}

/**
 * sync_log 반영/롤백용: 정의 스키마 + 실제 릴레이션명으로 "schema"."table" 해석.
 * 정의 스키마에 없으면 반대 스키마도 한 번 탐색.
 */
async function resolveSyncLayerTableFq(
  tableGuess: string,
): Promise<{ fq: string; schema: 'layer' | 'public_layer'; table: string } | { error: string }> {
  const guess = String(tableGuess ?? '').trim();
  if (!guess) return { error: '테이블명이 없습니다.' };
  const preferred = await resolveDefineTableSchema(guess);
  const { resolveLayerPhysicalRelName } = await import('./standardService');
  const trySchemas: Array<'layer' | 'public_layer'> = preferred === 'layer'
    ? ['layer', 'public_layer']
    : ['public_layer', 'layer'];
  for (const schema of trySchemas) {
    const physical = await resolveLayerPhysicalRelName(schema, guess);
    if (physical) {
      const safeSchema = schema.replace(/"/g, '');
      const safeTable = physical.replace(/"/g, '');
      return { fq: `"${safeSchema}"."${safeTable}"`, schema, table: physical };
    }
  }
  return {
    error: `테이블 ${preferred}.${guess} 이(가) 없습니다. 레이어 구성요소(테이블) 생성 후 다시 시도하세요.`,
  };
}

/** lower(column_name) → 실제 column_name */
type SyncColNameMap = Map<string, string>;

async function loadSyncTableColumnMap(schema: string, table: string): Promise<SyncColNameMap> {
  const { db } = await import('@/database/db');
  const { sql } = await import('drizzle-orm');
  const esc = (s: string) => s.replace(/'/g, "''");
  const res = await db.execute(sql.raw(
    `SELECT column_name::text AS column_name
     FROM information_schema.columns
     WHERE table_schema = '${esc(schema)}' AND table_name = '${esc(table)}'`
  ));
  const map: SyncColNameMap = new Map();
  for (const r of res.rows as Array<{ column_name: string }>) {
    if (r.column_name) map.set(r.column_name.toLowerCase(), r.column_name);
  }
  return map;
}

async function resolveSyncTableWithColumns(
  tableGuess: string,
): Promise<
  | { fq: string; schema: 'layer' | 'public_layer'; table: string; colMap: SyncColNameMap }
  | { error: string }
> {
  const resolved = await resolveSyncLayerTableFq(tableGuess);
  if ('error' in resolved) return resolved;
  const colMap = await loadSyncTableColumnMap(resolved.schema, resolved.table);
  return { ...resolved, colMap };
}

/**
 * LINE↔POLYGON 등 재업로드를 위해 geom typmod를 Geometry(제한 없음)로 승격.
 * Excel createTableFromExcel과 동일 패턴. 이미 Geometry면 no-op.
 */
async function ensureLayerGeomColumnUnrestricted(
  schema: string,
  table: string,
  fq?: string,
): Promise<void> {
  const { db } = await import('@/database/db');
  const { sql } = await import('drizzle-orm');
  const esc = (s: string) => s.replace(/'/g, "''");
  const safeSchema = String(schema).replace(/"/g, '');
  const safeTable = String(table).replace(/"/g, '');
  const tableFq =
    fq ?? `"${safeSchema}"."${safeTable}"`;
  try {
    const typRes = await db.execute(sql.raw(
      `SELECT UPPER(COALESCE(gc.type, '')) AS gtype,
              COALESCE(NULLIF(gc.srid, 0), ${SHP_UPLOAD_TARGET_SRID})::int AS srid,
              gc.f_geometry_column::text AS gcol
       FROM geometry_columns gc
       WHERE gc.f_table_schema = '${esc(safeSchema)}'
         AND gc.f_table_name = '${esc(safeTable)}'
       ORDER BY CASE WHEN LOWER(gc.f_geometry_column) = 'geom' THEN 0 ELSE 1 END
       LIMIT 1`
    ));
    const row = (typRes.rows as Array<{ gtype?: string; srid?: number; gcol?: string }>)?.[0];
    const gtype = String(row?.gtype ?? '').trim();
    if (!gtype || gtype === 'GEOMETRY') return;
    const srid = Number(row?.srid) || SHP_UPLOAD_TARGET_SRID;
    const gcol = String(row?.gcol ?? 'geom').replace(/"/g, '') || 'geom';
    await db.execute(sql.raw(
      `ALTER TABLE ${tableFq}
       ALTER COLUMN "${gcol}" TYPE geometry(Geometry, ${srid})
       USING CASE
         WHEN "${gcol}" IS NULL THEN NULL
         ELSE ST_SetSRID("${gcol}"::geometry, ${srid})
       END`
    ));
  } catch {
    /* geometry_columns 없거나 ALTER 실패 시 INSERT/UPDATE에서 노출 */
  }
}

/** sync 반영·롤백 등 geom 쓰기 전: 테이블 resolve + geom 타입 제한 해제 */
async function resolveSyncTableForWrite(
  tableGuess: string,
): Promise<
  | { fq: string; schema: 'layer' | 'public_layer'; table: string; colMap: SyncColNameMap }
  | { error: string }
> {
  const resolved = await resolveSyncTableWithColumns(tableGuess);
  if ('error' in resolved) return resolved;
  await ensureLayerGeomColumnUnrestricted(resolved.schema, resolved.table, resolved.fq);
  return resolved;
}

function pickSyncDataVal(data: Record<string, unknown>, col: string): unknown {
  if (Object.prototype.hasOwnProperty.call(data, col)) return data[col];
  const found = Object.keys(data).find((k) => k.toLowerCase() === col.toLowerCase());
  return found != null ? data[found] : undefined;
}

/** sync_log JSONB → 실제 테이블에 존재하는 컬럼만 (키는 DB 실제명) */
function filterJsonDataToTableColumns(
  raw: unknown,
  colMap: SyncColNameMap,
): Record<string, unknown> | null {
  if (raw == null) return null;
  let data: Record<string, unknown>;
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw) as unknown;
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
      data = parsed as Record<string, unknown>;
    } catch {
      return null;
    }
  } else if (typeof raw === 'object' && !Array.isArray(raw)) {
    data = raw as Record<string, unknown>;
  } else {
    return null;
  }
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(data)) {
    const actual = colMap.get(k.toLowerCase());
    if (actual) out[actual] = v;
  }
  return out;
}

function filterColsToTable(
  keys: string[],
  colMap: SyncColNameMap,
  excludeLower: string[] = [],
): string[] {
  const excl = new Set(excludeLower.map((e) => e.toLowerCase()));
  const out: string[] = [];
  const seen = new Set<string>();
  for (const k of keys) {
    const lower = k.toLowerCase();
    if (excl.has(lower) || lower === 'ogc_fid') continue;
    const actual = colMap.get(lower);
    if (!actual || seen.has(actual.toLowerCase())) continue;
    seen.add(actual.toLowerCase());
    out.push(actual);
  }
  return out;
}

type ShpListEntry = { name: string; mtime: Date; size: number };

function shouldSkipShpSubdir(name: string): boolean {
  const n = name.trim();
  if (!n || n.startsWith('.')) return true;
  if (n === '__MACOSX') return true;
  return false;
}

/** 선택 폴더 기준 상대경로(.shp). recursive면 하위 폴더 포함. shp_data 루트는 재귀하지 않음. */
async function collectShpEntries(dir: string, recursive: boolean): Promise<ShpListEntry[]> {
  const out: ShpListEntry[] = [];
  const walk = async (currentDir: string, relFromSelected: string) => {
    let list;
    try {
      list = await fs.readdir(currentDir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of list) {
      if (e.isDirectory()) {
        if (!recursive || shouldSkipShpSubdir(e.name)) continue;
        const childRel = relFromSelected ? `${relFromSelected}/${e.name}` : e.name;
        await walk(path.join(currentDir, e.name), childRel);
        continue;
      }
      if (!e.isFile()) continue;
      if (path.extname(e.name).toLowerCase() !== '.shp') continue;
      const name = relFromSelected ? `${relFromSelected}/${e.name}` : e.name;
      const fullPath = path.join(currentDir, e.name);
      const st = await fs.stat(fullPath).catch(() => null);
      out.push({ name, mtime: st?.mtime ?? new Date(0), size: st?.size ?? 0 });
    }
  };
  await walk(dir, '');
  return out;
}

/**
 * shp_data 폴더(또는 하위 폴더) 내 .shp 파일 목록과 좌표계/Table/layer/style/Define 상태 반환.
 * @param params.relativePath - 현재 폴더 상대경로 (예: shp_data, shp_data/폴더명).
 * @param params.recursive - true이면 하위 폴더의 .shp도 포함. shp_data 루트는 재귀하지 않음.
 */
export async function getShpStatusList(params?: { relativePath?: string; recursive?: boolean }): Promise<{
  rows: ShpStatusRow[];
  path: string;
}> {
  const baseShp = path.join(getGgnrDataDir(), 'shp_data');
  const relativePath = (params?.relativePath ?? 'shp_data').trim().replace(/^[/\\]+/, '');
  const dir = relativePath
    ? path.join(getGgnrDataDir(), relativePath)
    : baseShp;
  if (!dir.startsWith(baseShp)) {
    return { rows: [], path: baseShp };
  }
  const resultPath = dir;
  const relNorm = relativePath.replace(/\\/g, '/').replace(/\/$/, '');
  const recursive = params?.recursive === true && relNorm !== 'shp_data';

  try {
    await fs.mkdir(path.join(getGgnrDataDir(), 'shp_data'), { recursive: true });
  } catch {
    // ignore
  }

  let entries: ShpListEntry[] = [];
  try {
    const stat = await fs.stat(dir);
    if (!stat.isDirectory()) {
      return { rows: [], path: resultPath };
    }
    entries = await collectShpEntries(dir, recursive);
  } catch {
    return { rows: [], path: resultPath };
  }

  const baseUrl = getGeoServerInternalBase();
  let layerNames: string[] = [];
  let styleNames: string[] = [];
  try {
    const layerRes = await geoserverFetch(baseUrl, `/rest/workspaces/${WORKSPACE}/layers.json`);
    if (layerRes.ok) {
      const layerData = await layerRes.json();
      const raw = layerData?.layers?.layer ?? layerData?.layers ?? [];
      const arr = Array.isArray(raw) ? raw : raw ? [raw] : [];
      layerNames = arr.map((l: { name?: string }) => l?.name ?? String(l));
    }
  } catch {
    // ignore
  }
  try {
    const styleRes = await geoserverFetch(baseUrl, '/rest/styles.json');
    if (styleRes.ok) {
      const styleData = await styleRes.json();
      const raw = styleData?.styles?.style ?? styleData?.style ?? [];
      const arr = Array.isArray(raw) ? raw : raw ? [raw] : [];
      styleNames = arr.map((s: { name?: string; href?: string }) => s?.name ?? (s?.href ? s.href.replace(/.*\//, '').replace(/\.(css|sld)$/i, '') : ''));
    }
  } catch {
    // ignore
  }
  const layerNameSet = new Set(layerNames.map((n) => String(n ?? '').trim().toLowerCase()).filter(Boolean));
  const styleNameSet = new Set(styleNames.map((n) => String(n ?? '').trim().toLowerCase()).filter(Boolean));

  const tablesBySchema: Record<'layer' | 'public_layer', Set<string>> = {
    layer: new Set(),
    public_layer: new Set(),
  };
  try {
    const listRes = await getLayerTableList();
    if (listRes.success && Array.isArray(listRes.tables)) {
      for (const t of listRes.tables) {
        if (t.schema === 'layer' || t.schema === 'public_layer') tablesBySchema[t.schema].add(t.table);
      }
    }
  } catch {
    // ignore
  }

  let defineTableSet: Set<string> = new Set();
  const defineHasFields: Record<string, boolean> = {};
  const defineSchemaByName = new Map<string, 'layer' | 'public_layer'>();
  try {
    const defineRes = await getDefineLayerTables();
    if (defineRes.success && Array.isArray(defineRes.tables)) {
      for (const row of defineRes.tables) {
        const name = String(row.define_table_name ?? '').trim();
        if (name) {
          defineTableSet.add(name);
          defineHasFields[name] = fsSync.existsSync(getDefineFieldsFilePath(name));
          defineSchemaByName.set(
            name.toLowerCase(),
            String(row.define_table_schema ?? '').trim() === 'public_layer' ? 'public_layer' : 'layer'
          );
        }
      }
    }
  } catch {
    // ignore
  }

  let dbGeometryTypes: Record<string, ShpGeometryType> = {};
  try {
    const [layerTypeRes, publicTypeRes] = await Promise.all([
      getLayerTableGeometryTypes({ schema: 'layer' }),
      getLayerTableGeometryTypes({ schema: 'public_layer' }),
    ]);
    dbGeometryTypes = {
      ...(layerTypeRes.success ? layerTypeRes.types : {}),
      ...(publicTypeRes.success ? publicTypeRes.types : {}),
    };
  } catch {
    // ignore
  }

  const rows: ShpStatusRow[] = [];
  for (const { name, mtime, size } of entries) {
    const basename = path.basename(name, '.shp');
    const pathOrResult = relativePath
      ? `${relativePath.replace(/\\/g, '/')}/${name}`
      : `shp_data/${name}`;

    let epsg: string | null = null;
    try {
      const prjPath = path.join(dir, name.replace(/\.shp$/i, '.prj'));
      const prjContent = await fs.readFile(prjPath, 'utf-8').catch(() => '');
      epsg = parseEpsgFromPrj(prjContent);
    } catch {
      // no .prj or read error
    }
    if (epsg == null) epsg = parseEpsgFromBasename(basename);

    const dbTableName = shpTableNameFromRelPath(pathOrResult);
    const inDefine = defineTableSet.has(dbTableName) || defineTableSet.has(basename);
    const hasDefineFields = (defineHasFields[dbTableName] ?? defineHasFields[basename]) ?? false;
    const targetSchema = defineSchemaByName.get(dbTableName) ?? defineSchemaByName.get(basename.toLowerCase()) ?? 'layer';
    const hasTable = tablesBySchema[targetSchema].has(dbTableName);
    const geometryType = hasTable ? (dbGeometryTypes[dbTableName] ?? null) : null;

    rows.push({
      sourceFile: name,
      pathOrResult,
      at: mtime.toISOString(),
      epsg,
      geometryType,
      table: hasTable,
      layer: layerNameSet.has(dbTableName) || layerNameSet.has(basename.toLowerCase()),
      style: styleNameSet.has(dbTableName) || styleNameSet.has(basename.toLowerCase()),
      define: inDefine && hasDefineFields,
      size,
    });
  }

  rows.sort((a, b) => (b.at > a.at ? 1 : b.at < a.at ? -1 : 0));
  return { rows, path: resultPath };
}

/** DB 연결 정보 (env 기준). layer 스키마용 */
function getDbConfig(): { host: string; port: number; database: string; user: string; password: string } {
  return {
    host: process.env.DATABASE_HOST || 'localhost',
    port: parseInt(process.env.DATABASE_PORT || '5432', 10),
    database: process.env.DATABASE_NAME || 'postgres',
    user: process.env.DATABASE_USER || 'postgres',
    password: process.env.DATABASE_PASSWORD || 'postgres',
  };
}

/**
 * ogr2ogr/ogrinfo를 conda env에서 직접 호출할 때 필요한 환경변수.
 * `conda run` 활성화가 실제로 잡아주는 값들을 activate 전/후 환경변수 전체를 덤프해 비교 확인했다
 * (GDAL_DATA, GDAL_DRIVER_PATH, PROJ_DATA, PATH 4개가 전부 — 그 외엔 CONDA_* 내부 북키핑,
 * PYTHONUTF8, SSL_CERT_* 등 GDAL과 무관한 값들뿐이었음).
 * `conda run` 자체는 매 호출마다 활성화 오버헤드로 수 초씩 걸리고 ogrinfo 쪽은 이 환경에서
 * 활성화 래퍼가 아예 멈추는(hang) 문제까지 있어, 실행 파일을 직접 호출하고 이 값만 대신 지정한다.
 */
function buildGdalEnv(envDir: string): NodeJS.ProcessEnv {
  const isWin = process.platform === 'win32';
  const shareDir = isWin ? path.join(envDir, 'Library', 'share') : path.join(envDir, 'share');
  const binDir = isWin ? path.join(envDir, 'Library', 'bin') : path.join(envDir, 'bin');
  const pluginDir = isWin ? path.join(envDir, 'Library', 'lib', 'gdalplugins') : path.join(envDir, 'lib', 'gdalplugins');
  const pathKey = isWin ? 'Path' : 'PATH';
  const existingPath = process.env[pathKey] ?? process.env.PATH ?? '';
  return {
    ...process.env,
    GDAL_DATA: path.join(shareDir, 'gdal'),
    GDAL_DRIVER_PATH: pluginDir,
    PROJ_DATA: path.join(shareDir, 'proj'),
    PROJ_LIB: path.join(shareDir, 'proj'),
    [pathKey]: `${binDir}${path.delimiter}${existingPath}`,
  };
}

/**
 * ogr2ogr 실행 방식: GGNR_GDAL_OGR2OGR → 프로젝트 python/env(직접 호출 + buildGdalEnv) → PATH
 */
function resolveOgr2ogrRun(): {
  cmd: string;
  args: string[];
  env?: NodeJS.ProcessEnv;
  /** 파이프라인 env에 ogr2ogr가 없어 PATH 폴백을 쓰게 된 경우 */
  pipelineOgrMissing?: boolean;
  pipelineOgrExpected?: string;
} {
  const root = process.cwd();
  if (process.env.GGNR_GDAL_OGR2OGR) {
    const custom = path.resolve(root, process.env.GGNR_GDAL_OGR2OGR);
    const bin = fsSync.existsSync(custom) ? custom : process.env.GGNR_GDAL_OGR2OGR;
    return { cmd: bin, args: [] };
  }
  const pyEnv = process.env.GGNR_PIPELINE_PYTHON;
  if (pyEnv && pyEnv !== 'python') {
    const envDir = path.dirname(path.resolve(root, pyEnv));
    const isWin = process.platform === 'win32';
    const candidate = isWin
      ? path.join(envDir, 'Library', 'bin', 'ogr2ogr.exe')
      : path.join(envDir, 'bin', 'ogr2ogr');
    if (fsSync.existsSync(candidate)) {
      return { cmd: candidate, args: [], env: buildGdalEnv(envDir) };
    }
    return {
      cmd: 'ogr2ogr',
      args: [],
      pipelineOgrMissing: true,
      pipelineOgrExpected: candidate,
    };
  }
  return { cmd: 'ogr2ogr', args: [] };
}

/**
 * Windows `cmd /c`는 경로 공백을 다음 명령으로 잘라
 * `'d:\20260608'은(는) 내부 또는 외부 명령…` 으로 실패한다.
 * 실행 파일·인자를 그대로 spawn한다.
 */
function spawnGdalProcess(cmd: string, args: string[], env?: NodeJS.ProcessEnv) {
  return spawn(cmd, args, { windowsHide: true, shell: false, env: env ?? process.env });
}

/** ogrinfo 실행 방식: ogr2ogr와 동일(conda env 또는 GGNR_GDAL 경로). 도구명만 ogrinfo */
function resolveOgrInfoRun(): { cmd: string; args: string[]; env?: NodeJS.ProcessEnv } {
  const root = process.cwd();
  if (process.env.GGNR_GDAL_OGR2OGR) {
    const custom = path.resolve(root, process.env.GGNR_GDAL_OGR2OGR);
    const toDir = fsSync.existsSync(custom)
      ? (fsSync.statSync(custom).isFile() ? path.dirname(custom) : custom)
      : path.dirname(custom);
    const isWin = process.platform === 'win32';
    const ogrinfo = path.join(toDir, isWin ? 'ogrinfo.exe' : 'ogrinfo');
    if (fsSync.existsSync(ogrinfo)) return { cmd: ogrinfo, args: [] };
  }
  const pyEnv = process.env.GGNR_PIPELINE_PYTHON;
  if (pyEnv && pyEnv !== 'python') {
    const envDir = path.dirname(path.resolve(root, pyEnv));
    const isWin = process.platform === 'win32';
    const candidate = isWin
      ? path.join(envDir, 'Library', 'bin', 'ogrinfo.exe')
      : path.join(envDir, 'bin', 'ogrinfo');
    // `conda run`은 이 환경에서 활성화 래퍼가 멈추는(hang) 문제가 있어, 실행 파일이 실제로 있으면 직접 호출한다.
    if (fsSync.existsSync(candidate)) {
      return { cmd: candidate, args: [], env: buildGdalEnv(envDir) };
    }
  }
  return { cmd: 'ogrinfo', args: [] };
}

export type ShpGeometryType = 'POINT' | 'LINE' | 'POLYGON';

/**
 * SHP 파일의 지오메트리 타입을 ogrinfo로 조회. POINT/LINE/POLYGON 중 하나 반환.
 */
export async function getShpGeometryType(absoluteShpPath: string): Promise<ShpGeometryType> {
  const normalized = path.normalize(absoluteShpPath).replace(/\\/g, path.sep);
  if (!fsSync.existsSync(normalized)) return 'POLYGON';

  const { cmd: ogrinfoCmd, args: prefix, env: gdalEnv } = resolveOgrInfoRun();
  const args = [...prefix, '-al', '-so', normalized];

  const stdout = await new Promise<string>((resolve, reject) => {
    const child = spawnGdalProcess(ogrinfoCmd, args, gdalEnv);
    const chunks: Buffer[] = [];
    child.stdout?.on('data', (d) => chunks.push(Buffer.isBuffer(d) ? d : Buffer.from(d, 'utf8')));
    child.on('close', (code) => {
      const out = Buffer.concat(chunks).toString('utf8');
      resolve(code === 0 ? out : '');
    });
    child.on('error', reject);
  }).catch(() => '');

  const line = stdout.split(/\r?\n/).find((l) => /Geometry:\s*/i.test(l));
  if (!line) return 'POLYGON';
  const geom = line.replace(/Geometry:\s*/i, '').trim().toLowerCase();
  if (/point|multi\s*point/.test(geom)) return 'POINT';
  if (/line|curve|multi\s*line/.test(geom)) return 'LINE';
  if (/polygon|multi\s*polygon/.test(geom)) return 'POLYGON';
  return 'POLYGON';
}

/** shp/shx/dbf 중 하나라도 없거나 0바이트면 ogr2ogr로 열 수 없음 */
function isShpBundleEmptyOrUnreadable(dir: string, basename: string): boolean {
  for (const ext of ['.shp', '.shx', '.dbf'] as const) {
    const p = path.join(dir, basename + ext);
    try {
      if (fsSync.statSync(p).size === 0) return true;
    } catch {
      return true;
    }
  }
  return false;
}

/** 빈·손상 SHP용: ogr2ogr 대신 ogc_fid+geom만 있는 빈 테이블 생성 (-overwrite와 동일하게 기존 테이블 교체) */
async function createEmptyLayerTableFromShp(dbSchema: string, tableName: string): Promise<void> {
  const { db } = await import('@/database/db');
  const { sql } = await import('drizzle-orm');
  const safeSchema = String(dbSchema).replace(/"/g, '');
  const safeTable = String(tableName).replace(/"/g, '');
  const fq = `"${safeSchema}"."${safeTable}"`;
  await db.execute(sql.raw(`DROP TABLE IF EXISTS ${fq}`));
  await db.execute(sql.raw(
    `CREATE TABLE ${fq} (
      ogc_fid serial PRIMARY KEY,
      geom geometry(Geometry, ${SHP_UPLOAD_TARGET_SRID})
    )`
  ));
}

/**
 * 0바이트·손상 SHP용: 대상 레이어와 동일 스키마의 빈 `_sync_*` 임시 테이블.
 * 키·속성 컬럼이 있어야 정합성 비교(전체 삭제 후보)가 이어진다.
 */
async function createEmptySyncTempFromLayer(
  dbSchema: string,
  tableName: string,
  syncTableName: string,
): Promise<void> {
  const { db } = await import('@/database/db');
  const { sql } = await import('drizzle-orm');
  const safeSchema = String(dbSchema).replace(/"/g, '');
  const safeTable = String(tableName).replace(/"/g, '');
  const safeSync = String(syncTableName).replace(/"/g, '');
  await db.execute(sql.raw(`DROP TABLE IF EXISTS "${safeSchema}"."${safeSync}"`));
  await db.execute(sql.raw(
    `CREATE TABLE "${safeSchema}"."${safeSync}" (LIKE "${safeSchema}"."${safeTable}" INCLUDING DEFAULTS)`
  ));
}

/** DBF 수치 필드(N/F). width=전체 폭, scale=소수 자리(헤더). */
type DbfNumericField = { name: string; width: number; scale: number };

/**
 * .dbf 헤더에서 수치 필드 목록 읽기.
 * Real(22.28)처럼 scale≥width 인 깨진 메타를 COLUMN_TYPES로 고칠 때 사용.
 */
function readDbfNumericFields(dir: string, basename: string): DbfNumericField[] {
  const dbfPath = path.join(dir, `${basename}.dbf`);
  try {
    if (!fsSync.existsSync(dbfPath)) return [];
    const buf = fsSync.readFileSync(dbfPath);
    if (buf.length < 32) return [];
    const headerLen = buf.readUInt16LE(8);
    const out: DbfNumericField[] = [];
    for (let pos = 32; pos + 32 <= headerLen && pos + 32 <= buf.length && buf[pos] !== 0x0d; pos += 32) {
      const raw = dbfFieldNamePayload(buf.subarray(pos, pos + 11));
      let nameBuf = raw;
      if (raw.length > 0 && !isValidUtf8Bytes(raw)) {
        nameBuf = stripIncompleteUtf8Bytes(raw);
      }
      const name =
        nameBuf.length > 0 && isValidUtf8Bytes(nameBuf)
          ? nameBuf.toString('utf8').trim()
          : raw.toString('ascii').replace(/\0.*$/, '').trim();
      const typ = String.fromCharCode(buf[pos + 11] ?? 0).toUpperCase();
      const width = buf[pos + 16] ?? 0;
      const scale = buf[pos + 17] ?? 0;
      if (!name || (typ !== 'N' && typ !== 'F')) continue;
      out.push({ name, width, scale });
    }
    return out;
  } catch {
    return [];
  }
}

/**
 * DBF 수치 헤더가 깨졌거나 PG NUMERIC(p,s)로 옮기면 오버플로 위험이 있는지.
 * - scale≥width / scale≥15 (예: KAIS N(24,15) → PG NUMERIC(23,15))
 * - DBF 폭에 소수점 자리가 포함되어 PG 정수부 ≈ (width - scale - 1) 가 부족할 때
 */
function isBrokenDbfNumericMeta(width: number, scale: number): boolean {
  const w = width > 0 ? width : 18;
  const sc = scale < 0 ? 0 : scale;
  if (sc >= w || sc >= 15) return true;
  // DBF width 포함 소수점 → GDAL이 PG typmod에서 1 줄임. 정수부 여유 < 10자리면 위험
  if (sc > 0 && (w - sc - 1) < 10) return true;
  return false;
}

/** ogr2ogr `-lco COLUMN_TYPES=…` — 비정상 수치 필드만 `NUMERIC`(자릿수 제한 없음). 없으면 null */
function buildNumericColumnTypesLco(dir: string, basename: string): string | null {
  const parts: string[] = [];
  for (const f of readDbfNumericFields(dir, basename)) {
    if (!isBrokenDbfNumericMeta(f.width, f.scale)) continue;
    // OGR/PG: ASCII 식별자 또는 수리된 UTF-8 한글 필드명 (쉼표·공백·= 금지)
    if (!/^[\p{L}_][\p{L}\p{N}_]*$/u.test(f.name) || /[,=\s]/.test(f.name)) continue;
    parts.push(`${f.name}=NUMERIC`);
  }
  return parts.length > 0 ? parts.join(',') : null;
}

/**
 * 깨진 수치 메타용 ogr2ogr 인자.
 * -unsetFieldWidth: DBF 폭·소수 제거 → NUMERIC(23,15) typmod 방지
 * COLUMN_TYPES: 해당 필드만 자릿수 없는 NUMERIC
 */
function ogrBrokenNumericFieldArgs(columnTypesLco: string | null): string[] {
  if (!columnTypesLco) return [];
  return ['-unsetFieldWidth', '-lco', `COLUMN_TYPES=${columnTypesLco}`];
}

/**
 * GDAL ogr2ogr로 SHP → PostGIS layer 스키마 테이블 생성
 * - ogr2ogr 실행 파일: GGNR_GDAL_OGR2OGR 환경변수 또는 PATH의 ogr2ogr
 * - Real(폭·소수 자리 비정상)은 -unsetFieldWidth + COLUMN_TYPES로 자릿수 없는 NUMERIC
 * - 0바이트·open 실패 SHP는 ogc_fid+geom 빈 테이블로 폴백
 */
export async function createTableFromShp(params: {
  pathOrResult: string;
  sourceSrsOverride?: string;
  /** 업로드 모달에서 선택한 스키마. 없으면 defineLayer 기준 */
  dbSchema?: 'layer' | 'public_layer';
  /** 테이블명 강제 (스키마 재생성용 임시 테이블 등) */
  tableNameOverride?: string;
  /** false면 공간 인덱스를 만들지 않음(임시 테이블명 충돌 방지). 기본 true */
  spatialIndex?: boolean;
  /** overwrite(기본): 테이블 교체 · append: 기존 테이블에 행 추가 */
  writeMode?: 'overwrite' | 'append';
  /** true면 ogr2ogr 전체를 한 트랜잭션으로 (-gt unlimited). 중간 실패 시 일부만 들어가는 것 방지 */
  singleTransaction?: boolean;
}): Promise<{ success: boolean; error?: string }> {
  const pathOrResult = params?.pathOrResult?.trim();
  if (!pathOrResult) return { success: false, error: 'pathOrResult가 필요합니다.' };

  const absolutePath = path.join(getGgnrDataDir(), pathOrResult.replace(/\//g, path.sep));
  const basename = path.basename(pathOrResult, '.shp');
  const override = String(params.tableNameOverride ?? '').trim();
  const tableName = override
    ? override.toLowerCase().startsWith('_rctmp_')
      ? `_rctmp_${safeTableName(override.slice('_rctmp_'.length))}`
      : override.toLowerCase().startsWith('_cmp_')
        ? `_cmp_${safeTableName(override.slice('_cmp_'.length))}`
        : safeTableName(override)
    : shpTableNameFromRelPath(pathOrResult);

  try {
    const stat = await fs.stat(absolutePath);
    if (!stat.isFile()) return { success: false, error: 'SHP 파일을 찾을 수 없습니다.' };
  } catch {
    return { success: false, error: 'SHP 파일을 찾을 수 없습니다.' };
  }

  const dir = path.dirname(absolutePath);
  const emptyBundle = isShpBundleEmptyOrUnreadable(dir, basename);
  const resolvedSrs = await resolveShpSrs(
    dir,
    basename,
    params.sourceSrsOverride
  );
  const sourceSrs = resolvedSrs.sourceSrs;
  const targetSrs = shpTargetSrsForTable(tableName, resolvedSrs.targetSrs);
  const sourceSrsError = resolvedSrs.sourceSrsError;
  const srsArgs = ogrSrsTransformArgs(sourceSrs, targetSrs);
  if (!emptyBundle && !srsArgs) {
    return { success: false, error: sourceSrsError ?? SOURCE_SRS_UNKNOWN_KO };
  }
  let dbfEncoding = resolveShapefileDbfEncoding(dir, basename);
  const columnTypesLco = buildNumericColumnTypesLco(dir, basename);

  const db = getDbConfig();
  const pgConnection = `PG:host=${db.host} port=${db.port} dbname=${db.database} user=${db.user} password=${db.password}`;
  const dbSchema =
    params.dbSchema === 'public_layer' || params.dbSchema === 'layer'
      ? params.dbSchema
      : await resolveDefineTableSchema(tableName);
  const layerTable = `${dbSchema}.${tableName}`;

  const { cmd: ogr2ogrCmd, args: ogr2ogrRunPrefix, env: gdalEnv } = resolveOgr2ogrRun();
  const prepared = await prepareShpWithValidDbfFieldNames(absolutePath);
  const ogrShpPath = prepared.shpPath;

  /** Windows: ogr2ogr stderr는 보통 CP949. iconv-lite로 CP949 → 유니코드 후 JSON(UTF-8)으로 전달 */
  const decodeStderr = (chunk: Buffer | string): string => {
    const buf = typeof chunk === 'string' ? Buffer.from(chunk, 'utf8') : chunk;
    if (buf.length === 0) return '';
    if (process.platform === 'win32') {
      try {
        return iconv.decode(buf, 'cp949');
      } catch {
        return iconv.decode(buf, 'utf8');
      }
    }
    return iconv.decode(buf, 'utf8');
  };

  const writeMode = params.writeMode === 'append' ? 'append' : 'overwrite';

  const runOgr2ogr = (encoding: string, transformArgs: string[]) =>
    new Promise<{ code: number; stderr: string }>((resolve) => {
      const ogr2ogrArgs = [
        '-f', 'PostgreSQL',
        pgConnection,
        ogrShpPath,
        '-oo', `ENCODING=${encoding}`,
        '-nlt', 'PROMOTE_TO_MULTI',
        '-nln', layerTable,
        ...transformArgs,
        '-lco', 'GEOMETRY_NAME=geom',
        ...(params.spatialIndex === false ? (['-lco', 'SPATIAL_INDEX=NO'] as const) : []),
        // 깨진 Real(24.15) 등 → 폭 제거 + 자릿수 없는 NUMERIC
        ...ogrBrokenNumericFieldArgs(columnTypesLco),
        writeMode === 'append' ? '-append' : '-overwrite',
        ...(params.singleTransaction ? (['-gt', 'unlimited'] as const) : []),
      ];
      const execArgs = ogr2ogrRunPrefix.length > 0 ? [...ogr2ogrRunPrefix, ...ogr2ogrArgs] : ogr2ogrArgs;
      const child = spawnGdalProcess(ogr2ogrCmd, execArgs, gdalEnv);
      const stderrChunks: Buffer[] = [];
      if (child.stderr) {
        child.stderr.on('data', (d) => stderrChunks.push(Buffer.isBuffer(d) ? d : Buffer.from(d, 'utf8')));
      }
      child.on('close', (code) => {
        const stderr = stderrChunks.length ? decodeStderr(Buffer.concat(stderrChunks)) : '';
        resolve({ code: code ?? -1, stderr });
      });
      child.on('error', (err) => resolve({ code: -1, stderr: err.message }));
    });

  const mapOgrError = (code: number, stderr: string): string => {
    const raw = stderr?.trim() || `ogr2ogr 종료 코드 ${code}`;
    const notFound =
      /내부\s*또는\s*외부\s*명령|not recognized|not found|실행할 수 있는 프로그램|배치 파일이 아닙니다/i.test(raw);
    const noPgDriver = /Unable to find driver\s*[`']?PostgreSQL|PostgreSQL.*driver/i.test(raw);
    const noSourceCrs =
      /no coordinate system|Use -s_srs|Can't transform coordinates/i.test(raw);
    if (notFound) {
      return `ogr2ogr를 찾을 수 없습니다. 프로젝트 python/env에 GDAL이 설치되어 있어야 합니다(개발자 모드 > LAS 파이프라인 환경 생성 및 설치). 또는 env에 GGNR_GDAL_OGR2OGR로 ogr2ogr 실행 파일 경로를 지정하세요.`;
    }
    if (noPgDriver) {
      return `GDAL에 PostgreSQL 드라이버가 없습니다. 반드시 프로젝트 루트(예: D:\\ggnr_v7)에서 아래 명령을 실행하세요. python 폴더 안에서 실행하면 안 됩니다.\n\n  conda run --prefix python/env conda install -c conda-forge libpq -y`;
    }
    if (noSourceCrs) {
      return sourceSrsError ?? SOURCE_SRS_UNKNOWN_KO;
    }
    return raw;
  };

  try {
    let result: { code: number; stderr: string };
    if (emptyBundle) {
      result = { code: -1, stderr: 'empty or missing shp/shx/dbf' };
    } else if (!srsArgs) {
      return { success: false, error: sourceSrsError ?? SOURCE_SRS_UNKNOWN_KO };
    } else {
      result = await runOgr2ogr(dbfEncoding, srsArgs);
    }

    if (result.code !== 0) {
      const openFail = /Unable to open datasource/i.test(result.stderr ?? '');
      if (writeMode === 'append') {
        return {
          success: false,
          error:
            mapOgrError(result.code, result.stderr) ||
            '기존 레이어에 추가하지 못했습니다. 컬럼·도형 타입이 맞는지 확인하세요.',
        };
      }
      if (emptyBundle || openFail) {
        try {
          await createEmptyLayerTableFromShp(dbSchema, tableName);
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          return { success: false, error: `빈 SHP 테이블 생성 실패: ${msg}` };
        }
      } else {
        return { success: false, error: mapOgrError(result.code, result.stderr) };
      }
    }

    // ogr2ogr가 MultiPolygon 등으로 typmod를 고정해도 Point/Line 재업로드가 되도록 Geometry로 승격
    await ensureLayerGeomColumnUnrestricted(dbSchema, tableName);

    // 업로드에서 스키마를 명시했으면 defineLayer에 반영 (신규·기존 빈 값·강제 갱신)
    // 임시 테이블명(override)으로 만들 때는 define에 올리지 않음 — 교체 후 호출측에서 처리
    if (
      !override &&
      (params.dbSchema === 'public_layer' || params.dbSchema === 'layer')
    ) {
      try {
        const geometryType = await getShpGeometryType(absolutePath).catch(() => null);
        await ensureDefineLayerEntry(tableName, geometryType ?? 'POLYGON', undefined, params.dbSchema, true);
      } catch {
        // define 반영 실패해도 테이블 생성은 성공으로 둠
      }
    }

    return { success: true };
  } finally {
    await prepared.cleanup();
  }
}

const DEFINE_LAYER_TABLES_PATH = path.join(process.cwd(), 'src', 'config', 'defineLayer', 'tables.json');

/** defineLayer tables.json 기본값 (기존 도로 레이어 등과 동일한 형태) */
const DEFINE_TABLE_DEFAULT_READ_SHARE = 'P';
const DEFINE_TABLE_DEFAULT_WRITE_SHARE = 'P';
const DEFINE_TABLE_DEFAULT_IDX = '0';
const DEFINE_TABLE_DEFAULT_ETC = '';

function buildShpDefineLayerTableRow(
  layerName: string,
  shpType: string,
  group: string,
  dbSchema: 'layer' | 'public_layer' = 'layer'
): Record<string, unknown> {
  return reorderDefineLayerTableRow({
    define_table_name: layerName,
    define_table_kor_name: layerName,
    define_table_shp_type: shpType,
    define_table_read_share: DEFINE_TABLE_DEFAULT_READ_SHARE,
    define_table_write_share: DEFINE_TABLE_DEFAULT_WRITE_SHARE,
    define_table_group: group,
    define_table_idx: DEFINE_TABLE_DEFAULT_IDX,
    define_table_etc: DEFINE_TABLE_DEFAULT_ETC,
    define_table_schema: dbSchema,
    define_table_source: 'shp',
  });
}

function ensureDefineLayerEntry(
  layerName: string,
  geometryType?: ShpGeometryType,
  group?: string,
  dbSchema: 'layer' | 'public_layer' = 'layer',
  /** true면 기존 행의 define_table_schema도 덮어씀 (업로드 모달 명시 선택) */
  forceSchema = false,
): Promise<void> {
  const shpType = geometryType ?? 'POLYGON';
  const groupVal = group ?? '';
  return getDefineLayerTables().then((defineRes) => {
    let tables: Record<string, unknown>[] = defineRes.success && Array.isArray(defineRes.tables) ? defineRes.tables : [];
    const existing = tables.find(
      (r) => String(r.define_table_name ?? '').trim().toLowerCase() === layerName.toLowerCase()
    );
    if (!existing) {
      tables = reorderDefineLayerTablesArray([
        ...tables,
        buildShpDefineLayerTableRow(layerName, shpType, groupVal, dbSchema),
      ]);
      return fs.mkdir(path.dirname(DEFINE_LAYER_TABLES_PATH), { recursive: true }).then(() =>
        fs.writeFile(DEFINE_LAYER_TABLES_PATH, JSON.stringify(tables, null, 2), 'utf-8')
      );
    }
    const row = existing as Record<string, unknown>;
    let mutated = false;
    if (groupVal && !String(row.define_table_group ?? '').trim()) {
      row.define_table_group = groupVal;
      mutated = true;
    }
    if (!('define_table_read_share' in row)) {
      row.define_table_read_share = DEFINE_TABLE_DEFAULT_READ_SHARE;
      mutated = true;
    }
    if (!('define_table_write_share' in row)) {
      row.define_table_write_share = DEFINE_TABLE_DEFAULT_WRITE_SHARE;
      mutated = true;
    }
    if (!('define_table_etc' in row)) {
      row.define_table_etc = DEFINE_TABLE_DEFAULT_ETC;
      mutated = true;
    }
    if (row.define_table_idx === 999) {
      row.define_table_idx = DEFINE_TABLE_DEFAULT_IDX;
      mutated = true;
    }
    const srcNorm = String(row.define_table_source ?? '').toLowerCase();
    if (srcNorm !== 'excel' && row.define_table_source !== 'shp') {
      row.define_table_source = 'shp';
      mutated = true;
    }
    // LINE↔POLYGON 등 재업로드 시 define 도형 타입도 최신 SHP 기준으로 갱신
    if (geometryType && String(row.define_table_shp_type ?? '').trim().toUpperCase() !== shpType) {
      row.define_table_shp_type = shpType;
      mutated = true;
    }
    const curSchema = String(row.define_table_schema ?? '').trim();
    if (forceSchema) {
      if (curSchema !== dbSchema) {
        row.define_table_schema = dbSchema;
        mutated = true;
      }
    } else if (!curSchema) {
      row.define_table_schema = dbSchema;
      mutated = true;
    }
    if (mutated) {
      return fs.writeFile(
        DEFINE_LAYER_TABLES_PATH,
        JSON.stringify(reorderDefineLayerTablesArray(tables), null, 2),
        'utf-8'
      );
    }
  });
}

function mapDataTypeToDefineFieldType(dataType: string): string {
  const t = dataType.toLowerCase();
  if (/int|smallint|bigint|serial/.test(t)) return 'NUMBER';
  if (/float|double|real|numeric|decimal/.test(t)) return 'NUMBER';
  if (/date|time/.test(t)) return 'DATE';
  if (/geom|geography/.test(t)) return 'GEOMETRY';
  if (/bool/.test(t)) return 'BOOLEAN';
  return 'TEXT';
}

function buildDefaultField(col: { name: string; dataType: string }, idx: number): Record<string, unknown> {
  const fn = String(col.name ?? '').toLowerCase();
  return {
    define_field_name: fn,
    define_field_kor_name: fn,
    define_field_type: mapDataTypeToDefineFieldType(col.dataType),
    define_field_idx: idx,
    define_field_is_required: false,
    define_field_show_search: false,
    define_field_show_list: true,
    define_field_show_detail: true,
    define_field_read_only: false,
    define_field_is_key: false,
    define_field_show_search_detail: false,
    define_field_max_length: '',
    define_field_sort_idx: '',
    define_field_sort_type: '',
    define_field_sel_list: '',
    define_field_sel_table: '',
    define_field_sel_query: '',
    define_field_sel_url: '',
    define_field_show_detail_list: false,
    define_field_sel_key_field: '',
    define_field_sel_label_field: '',
    define_field_default_value: '',
    define_field_show_title: false,
  };
}

/**
 * defineLayer Table(tables.json) + Field(fields/table_xxx.json) 자동 생성.
 * - layer / public_layer 스키마에 해당 테이블이 있어야 함.
 * - tables.json에 없으면 항목 추가 (이미 있으면 스킵).
 * - fields: 기존 파일이 있으면 DB 컬럼 중 기존에 없는 것만 추가(upsert). 없으면 전체 생성.
 */
async function createDefineTableAndFieldsCore(params: {
  layerName: string;
  dbSchema: 'layer' | 'public_layer';
  geometryType?: ShpGeometryType;
  group?: string;
  /** 업로드 모달에서 스키마를 명시한 경우 define도 덮어씀 */
  forceSchema?: boolean;
}): Promise<{ success: boolean; error?: string }> {
  const rawName = params.layerName?.trim();
  if (!rawName) return { success: false, error: 'layerName(테이블명)이 필요합니다.' };
  const layerName = safeTableName(rawName);
  const dbSchema = params.dbSchema;

  const listRes = await getLayerTableList();
  if (!listRes.success || !listRes.tables) {
    return { success: false, error: listRes.error ?? 'DB 테이블 목록을 가져올 수 없습니다.' };
  }
  const matched = listRes.tables.find((t) => t.schema === dbSchema && equalsTableName(t.table, layerName));
  if (!matched) {
    return {
      success: false,
      error: `${dbSchema} 스키마에 '${layerName}' 테이블이 없습니다. 먼저 테이블 생성을 실행하세요.`,
    };
  }
  const dbLayerTableName = matched.table;

  let geometryType = params.geometryType ?? null;
  if (geometryType === null) {
    const typeRes = await getLayerTableGeometryTypes({ schema: dbSchema });
    if (typeRes.success) {
      geometryType =
        typeRes.types[layerName] ??
        typeRes.types[layerName.toLowerCase()] ??
        typeRes.types[dbLayerTableName] ??
        null;
    }
  }

  try {
    await ensureDefineLayerEntry(
      dbLayerTableName,
      geometryType ?? 'POLYGON',
      params.group,
      dbSchema,
      !!params.forceSchema,
    );

    const colRes = await getTableColumnInfo({ schema: dbSchema, table: dbLayerTableName });
    if (!colRes.success || !colRes.columns?.length) {
      return { success: false, error: colRes.error ?? '컬럼 정보를 가져올 수 없습니다.' };
    }

    const fieldsPath = getDefineFieldsFilePath(dbLayerTableName);
    await fs.mkdir(path.dirname(fieldsPath), { recursive: true });

    let existing: Record<string, unknown>[] = [];
    try {
      const raw = await fs.readFile(fieldsPath, 'utf-8');
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) existing = parsed;
    } catch {
      // file doesn't exist
    }

    // DB에 없는 본문 필드와 extra jsonb 컬럼은 항목 설정에서 뺀다
    const dbColNames = new Set(
      colRes.columns.map((c) => String(c.name ?? '').trim().toLowerCase()).filter(Boolean)
    );
    const prunedExisting = existing.filter((f) => {
      const name = String(f.define_field_name ?? '').trim().toLowerCase();
      if (!name || isLayerExtraFieldName(name)) return false;
      return dbColNames.has(name);
    });

    const existingNames = new Set(
      prunedExisting.map((f) => String(f.define_field_name ?? '').trim().toLowerCase())
    );
    const maxIdx = prunedExisting.reduce(
      (m, f) => Math.max(m, Number(f.define_field_idx ?? 0) || 0),
      0
    );
    let nextIdx = maxIdx + 1;

    const newFields: Record<string, unknown>[] = [];
    for (const col of colRes.columns) {
      if (isLayerExtraFieldName(col.name)) continue;
      if (!existingNames.has(col.name.toLowerCase())) {
        newFields.push(buildDefaultField(col, nextIdx++));
      }
    }

    const merged = [...prunedExisting, ...newFields];
    await fs.writeFile(fieldsPath, JSON.stringify(merged, null, 2), 'utf-8');

    return { success: true };
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    return { success: false, error: msg };
  }
}

export async function createDefineTableAndFields(params: {
  pathOrResult: string;
  geometryType?: ShpGeometryType;
  group?: string;
  dbSchema?: 'layer' | 'public_layer';
}): Promise<{ success: boolean; error?: string }> {
  const pathOrResult = params?.pathOrResult?.trim();
  if (!pathOrResult) return { success: false, error: 'pathOrResult가 필요합니다.' };

  const layerName = shpTableNameFromRelPath(pathOrResult);
  const dbSchema =
    params.dbSchema === 'public_layer' || params.dbSchema === 'layer'
      ? params.dbSchema
      : await resolveDefineTableSchema(layerName);
  return createDefineTableAndFieldsCore({
    layerName,
    dbSchema,
    geometryType: params.geometryType,
    group: params.group,
    forceSchema: params.dbSchema === 'public_layer' || params.dbSchema === 'layer',
  });
}

/**
 * 레이어 상태 화면 등: DB 테이블명으로 defineLayer(tables + fields) 생성/보강.
 */
export async function createDefineTableAndFieldsByTableName(params: {
  tableName: string;
  dbSchema?: 'layer' | 'public_layer';
  geometryType?: ShpGeometryType;
  group?: string;
}): Promise<{ success: boolean; error?: string }> {
  const dbSchema = params.dbSchema === 'public_layer' ? 'public_layer' : 'layer';
  return createDefineTableAndFieldsCore({
    layerName: params.tableName,
    dbSchema,
    geometryType: params.geometryType,
    group: params.group,
  });
}

/**
 * GeoServer 레이어만 생성 (FeatureType 발행). defineLayer 없으면 최소 항목 추가.
 * - 테이블이 layer 스키마에 있어야 함.
 * - geometryType 미지정 시 SHP 파일에서 감지. 지정 시 해당 타입 사용(테이블 옆 Type 열 정보와 동일).
 */
export async function createGeoServerLayer(params: {
  pathOrResult: string;
  url?: string;
  geometryType?: ShpGeometryType;
  group?: string;
}): Promise<{ success: boolean; error?: string }> {
  const pathOrResult = params?.pathOrResult?.trim();
  if (!pathOrResult) return { success: false, error: 'pathOrResult가 필요합니다.' };

  const layerName = shpTableNameFromRelPath(pathOrResult);
  const absoluteShp = path.join(getGgnrDataDir(), pathOrResult.replace(/\//g, path.sep));

  const listRes = await getLayerTableList();
  if (!listRes.success || !listRes.tables) {
    return { success: false, error: listRes.error ?? 'DB 테이블 목록을 가져올 수 없습니다.' };
  }
  const dbSchema = await resolveDefineTableSchema(layerName);
  const matched = listRes.tables.find((t) => t.schema === dbSchema && equalsTableName(t.table, layerName));
  if (!matched) {
    return { success: false, error: `${dbSchema} 스키마에 '${layerName}' 테이블이 없습니다. 먼저 테이블 생성을 실행하세요.` };
  }

  try {
    const geometryType = params.geometryType ?? (await getShpGeometryType(absoluteShp));
    await ensureDefineLayerEntry(layerName, geometryType, params.group, dbSchema);
    const layerRes = await createOrUpdateGeoServerLayer({ layerName, url: params?.url });
    if (!layerRes.success) return { success: false, error: layerRes.error };
    /** 소규모 시설 — WMS는 *_latest 뷰(최신 점검년도·비삭제·비제외) */
    if (isSpfAccumTable(layerName)) {
      try {
        const { republishSpfLatestNativeNames } = await import('./smallPublicGeoServerLatest');
        await republishSpfLatestNativeNames();
      } catch {
        /* GeoServer 재지정 실패는 발행 성공과 분리 */
      }
    }
    return { success: true };
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    return { success: false, error: msg };
  }
}

/**
 * GeoServer 스타일만 생성 및 해당 레이어에 기본 스타일로 지정.
 * - 레이어가 GeoServer에 이미 발행되어 있어야 함.
 * - geometryType 미지정 시 SHP에서 감지. 지정 시 해당 타입 사용(테이블 옆 Type 열 정보와 동일).
 */
export async function createGeoServerStyleForShp(params: {
  pathOrResult: string;
  url?: string;
  geometryType?: ShpGeometryType;
  group?: string;
}): Promise<{ success: boolean; error?: string }> {
  const pathOrResult = params?.pathOrResult?.trim();
  if (!pathOrResult) return { success: false, error: 'pathOrResult가 필요합니다.' };

  const layerName = shpTableNameFromRelPath(pathOrResult);
  const absoluteShp = path.join(getGgnrDataDir(), pathOrResult.replace(/\//g, path.sep));

  try {
    const geometryType = params.geometryType ?? (await getShpGeometryType(absoluteShp));
    await ensureDefineLayerEntry(layerName, geometryType, params.group);
    const styleRes = await applyDefaultStyleToLayer({ layerName, url: params?.url });
    if (!styleRes.success) return { success: false, error: styleRes.error };
    return { success: true };
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    return { success: false, error: msg };
  }
}

/**
 * 레이어 상태 탭 등: SHP 경로 없이 테이블명으로 GeoServer FeatureType 발행.
 * - tables.json 최소 항목이 없으면 추가
 */
export async function createGeoServerLayerForTableName(params: {
  tableName: string;
  dbSchema?: 'layer' | 'public_layer';
  url?: string;
  geometryType?: ShpGeometryType;
  group?: string;
}): Promise<{ success: boolean; error?: string }> {
  const raw = params.tableName?.trim();
  if (!raw) return { success: false, error: 'tableName이 필요합니다.' };
  const layerName = safeTableName(raw);
  const dbSchema = params.dbSchema === 'public_layer' ? 'public_layer' : 'layer';

  const listRes = await getLayerTableList();
  if (!listRes.success || !listRes.tables) {
    return { success: false, error: listRes.error ?? 'DB 테이블 목록을 가져올 수 없습니다.' };
  }
  const matched = listRes.tables.find((t) => t.schema === dbSchema && equalsTableName(t.table, layerName));
  if (!matched) {
    return {
      success: false,
      error: `${dbSchema} 스키마에 '${layerName}' 테이블이 없습니다.`,
    };
  }

  let geometryType: ShpGeometryType | null = params.geometryType ?? null;
  if (!geometryType) {
    const typeRes = await getLayerTableGeometryTypes({ schema: dbSchema });
    if (typeRes.success) {
      geometryType =
        typeRes.types[matched.table] ??
        typeRes.types[matched.table.toLowerCase()] ??
        null;
    }
  }

  try {
    await ensureDefineLayerEntry(matched.table, geometryType ?? 'POLYGON', params.group, dbSchema);
    const layerRes = await createOrUpdateGeoServerLayer({ layerName: matched.table, url: params.url });
    if (!layerRes.success) return { success: false, error: layerRes.error };
    return { success: true };
  } catch (e: unknown) {
    return { success: false, error: e instanceof Error ? e.message : String(e) };
  }
}

/**
 * 레이어 상태 탭 등: 테이블명으로 GeoServer CSS 스타일 생성 후 레이어 기본 스타일 지정.
 * - GeoServer에 레이어(FeatureType)가 먼저 있어야 정상 동작
 */
export async function createGeoServerStyleForTableName(params: {
  tableName: string;
  dbSchema?: 'layer' | 'public_layer';
  url?: string;
  geometryType?: ShpGeometryType;
  group?: string;
}): Promise<{ success: boolean; error?: string }> {
  const raw = params.tableName?.trim();
  if (!raw) return { success: false, error: 'tableName이 필요합니다.' };
  const layerName = safeTableName(raw);
  const dbSchema = params.dbSchema === 'public_layer' ? 'public_layer' : 'layer';

  const listRes = await getLayerTableList();
  if (!listRes.success || !listRes.tables) {
    return { success: false, error: listRes.error ?? 'DB 테이블 목록을 가져올 수 없습니다.' };
  }
  const matched = listRes.tables.find((t) => t.schema === dbSchema && equalsTableName(t.table, layerName));
  if (!matched) {
    return {
      success: false,
      error: `${dbSchema} 스키마에 '${layerName}' 테이블이 없습니다.`,
    };
  }

  let geometryType: ShpGeometryType | null = params.geometryType ?? null;
  if (!geometryType) {
    const typeRes = await getLayerTableGeometryTypes({ schema: dbSchema });
    if (typeRes.success) {
      geometryType =
        typeRes.types[matched.table] ??
        typeRes.types[matched.table.toLowerCase()] ??
        null;
    }
  }

  try {
    await ensureDefineLayerEntry(matched.table, geometryType ?? 'POLYGON', params.group, dbSchema);
    const styleRes = await applyDefaultStyleToLayer({ layerName: matched.table, url: params.url });
    if (!styleRes.success) return { success: false, error: styleRes.error };
    return { success: true };
  } catch (e: unknown) {
    return { success: false, error: e instanceof Error ? e.message : String(e) };
  }
}

export type ShpBatchResultItem = {
  file: string;
  /** 상대 경로 (GGNR_DATA_DIR 기준). 이력 dhShpPath 저장 및 동기화 상세 변경값 지도 좌표계용 */
  pathOrResult?: string;
  table: { success: boolean; skipped?: boolean; error?: string };
  layer: { success: boolean; skipped?: boolean; error?: string };
  style: { success: boolean; skipped?: boolean; error?: string };
  define: { success: boolean; skipped?: boolean; error?: string };
};

function componentSetupHistoryContents(item: ShpBatchResultItem): string {
  const part = (label: string, step: { success: boolean; skipped?: boolean; error?: string }) => {
    if (step.success && step.skipped) return `${label} 기존`;
    if (step.success) return `${label} 생성완료`;
    return `${label} 실패`;
  };
  return [
    part('DB 테이블', item.table),
    part('Layer', item.layer),
    part('Style', item.style),
    part('Define', item.define),
  ].join(' / ');
}

async function resolveHistoryOperator(): Promise<string | null> {
  try {
    const { auth } = await import('@/auth');
    const session = await auth();
    const id = String(session?.user?.id ?? '').trim();
    const name = String(session?.user?.name ?? '').trim();
    if (id && name) return `${id}(${name})`;
    return id || name || null;
  } catch {
    return null;
  }
}

/**
 * 업로드 완료 후 일괄 후처리: 지정된 .shp 상대경로 목록에 대해 table → layer → style → define 순차 생성.
 * - shpPaths 가 있으면 해당 파일들만 처리 (업로드 직후 호출용)
 * - shpPaths 가 없으면 relativePath 폴더 기준 getShpStatusList 로 목록 조회
 * - table: 이미 있으면 스킵 (향후 예외처리 예정)
 * - layer/style: GeoServer에 이미 있으면 스킵
 * - define table: tables.json에 이미 있으면 스킵
 * - define field: upsert (기존에 없는 컬럼만 추가)
 */
async function processShpBatchImpl(params: {
  relativePath?: string;
  shpPaths?: string[];
  /** pathOrResult 별 프런트에서 확정한 EPSG override (예: {'shp_data/.../a.shp': 'EPSG:5186'}) */
  sourceSrsByPath?: Record<string, string>;
  /**
   * 신규 테이블만 — pathOrResult 별 extra로 옮길 속성.
   * 없으면 기존과 동일(모든 속성 일반 컬럼).
   */
  extraFieldsByPath?: Record<string, ShpExtraFieldMapping[]>;
  /** 업로드 모달에서 선택한 DB 스키마 (테이블 생성·define 반영) */
  dbSchema?: 'layer' | 'public_layer';
  /** 폴더명·위저드에서 지정한 그룹명 (define·이력) */
  group?: string;
  /** 작업자 — `아이디(이름)`. 없으면 로그인 세션 */
  createUser?: string | null;
}): Promise<{ success: boolean; results: ShpBatchResultItem[]; error?: string }> {
  let rows: ShpStatusRow[];

  if (params.shpPaths && params.shpPaths.length > 0) {
    const uniqueDirs = new Set<string>();
    for (const p of params.shpPaths) {
      const dir = p.replace(/\\/g, '/').replace(/\/[^/]+$/, '');
      uniqueDirs.add(dir || 'shp_data');
    }
    const allRows: ShpStatusRow[] = [];
    for (const dir of uniqueDirs) {
      const statusRes = await getShpStatusList({ relativePath: dir });
      allRows.push(...statusRes.rows);
    }
    const pathSet = new Set(params.shpPaths.map((p) => p.replace(/\\/g, '/')));
    rows = allRows.filter((r) => pathSet.has(r.pathOrResult.replace(/\\/g, '/')));
  } else {
    const statusRes = await getShpStatusList(params);
    rows = statusRes.rows;
  }

  if (rows.length === 0) return { success: true, results: [] };

  const results: ShpBatchResultItem[] = [];
  const batchSchema =
    params.dbSchema === 'public_layer' || params.dbSchema === 'layer' ? params.dbSchema : undefined;
  const batchGroup = String(params.group ?? '').trim() || undefined;

  for (const row of rows) {
    const item: ShpBatchResultItem = {
      file: row.sourceFile,
      pathOrResult: row.pathOrResult,
      table: { success: false },
      layer: { success: false },
      style: { success: false },
      define: { success: false },
    };

    const rowGroup =
      batchGroup ||
      (() => {
        const parts = row.pathOrResult.replace(/\\/g, '/').split('/');
        const idx = parts.indexOf('shp_data');
        if (idx >= 0 && idx + 1 < parts.length) {
          const segs = parts[idx + 1].split('_');
          if (segs.length >= 3) {
            const g = String(segs[2] ?? '').trim();
            return g || undefined;
          }
        }
        return undefined;
      })();

    // 1. Table
    if (row.table) {
      item.table = { success: true, skipped: true };
    } else {
      const pathKey = row.pathOrResult.replace(/\\/g, '/');
      const sourceSrsOverride = params.sourceSrsByPath?.[pathKey];
      const res = await createTableFromShp({
        pathOrResult: row.pathOrResult,
        sourceSrsOverride,
        ...(batchSchema ? { dbSchema: batchSchema } : {}),
      });
      item.table = { success: res.success, error: res.error };
      if (!res.success) {
        results.push(item);
        continue;
      }
      const extraMaps = params.extraFieldsByPath?.[pathKey];
      if (Array.isArray(extraMaps) && extraMaps.length > 0) {
        const pack = await packShpExtraColumnsAfterCreate({
          pathOrResult: row.pathOrResult,
          fields: extraMaps,
          ...(batchSchema ? { dbSchema: batchSchema } : {}),
        });
        if (!pack.success) {
          item.table = {
            success: false,
            error: pack.error ?? '추가속성 반영에 실패했습니다.',
          };
          results.push(item);
          continue;
        }
      }
    }

    // DB에서 geometryType 가져오기
    let geometryType: ShpGeometryType | undefined;
    try {
      const layerName = safeTableName(path.basename(row.sourceFile, '.shp'));
      const schemaForType = batchSchema ?? (await resolveDefineTableSchema(layerName));
      const typeRes = await getLayerTableGeometryTypes({ schema: schemaForType });
      if (typeRes.success) {
        geometryType =
          typeRes.types[layerName] ??
          typeRes.types[layerName.toLowerCase()] ??
          undefined;
      }
    } catch { /* ignore */ }

    // 2. Layer (Table 완료 후에만 실행)
    if (row.layer) {
      item.layer = { success: true, skipped: true };
    } else {
      const res = await createGeoServerLayer({
        pathOrResult: row.pathOrResult,
        geometryType,
        group: rowGroup,
      });
      item.layer = { success: res.success, error: res.error };
    }

    // 레이어 실패 시 이후 GeoServer 단계는 건너뜀 (순차 파이프라인 보장)
    if (!item.layer.success) {
      item.style = { success: false, skipped: true, error: '레이어 생성 실패로 스타일 단계를 건너뜀' };
      const defRes = await createDefineTableAndFields({
        pathOrResult: row.pathOrResult,
        geometryType,
        group: rowGroup,
        ...(batchSchema ? { dbSchema: batchSchema } : {}),
      });
      item.define = { success: defRes.success, skipped: row.define, error: defRes.error };
      results.push(item);
      continue;
    }

    // 3. Style
    if (row.style) {
      item.style = { success: true, skipped: true };
    } else {
      const res = await createGeoServerStyleForShp({
        pathOrResult: row.pathOrResult,
        geometryType,
        group: rowGroup,
      });
      item.style = { success: res.success, error: res.error };
    }

    // 4. Define (table + field upsert)
    const res = await createDefineTableAndFields({
      pathOrResult: row.pathOrResult,
      geometryType,
      group: rowGroup,
      ...(batchSchema ? { dbSchema: batchSchema } : {}),
    });
    item.define = { success: res.success, skipped: row.define, error: res.error };

    results.push(item);
  }

  const allSuccess = results.every((r) => r.table.success && r.layer.success && r.style.success && r.define.success);


  try {
    const { createLayerHistory, createLayerDetailHistoryBatch } = await import('./layerHistoryService');
    const successCount = results.filter((r) => r.table.success && r.layer.success && r.style.success && r.define.success).length;
    const failCount = results.length - successCount;
    const contents = results.map((r) => path.basename(r.file, '.shp')).join(', ');
    const passedUser = String(params.createUser ?? '').trim();
    const createUser = passedUser || (await resolveHistoryOperator());
    const histRes = await createLayerHistory({
      contents: contents.length > 500 ? contents.slice(0, 497) + '…' : contents,
      successCount,
      failCount,
      createUser,
    });
    if (histRes.success && histRes.lhKey) {
      const details = results.map((r) => {
        const allOk = r.table.success && r.layer.success && r.style.success && r.define.success;
        const basename = path.basename(r.file, '.shp');
        const pathGroup = (() => {
          const parts = String(r.pathOrResult ?? '').replace(/\\/g, '/').split('/');
          const idx = parts.indexOf('shp_data');
          if (idx >= 0 && idx + 1 < parts.length) {
            const segs = parts[idx + 1].split('_');
            if (segs.length >= 3) return String(segs[2] ?? '').trim() || undefined;
          }
          return undefined;
        })();
        return {
          name: basename,
          korName: basename,
          type: r.table.skipped ? '업데이트' : '신규',
          contents: componentSetupHistoryContents(r),
          result: allOk ? '성공' : '실패',
          shpPath: r.pathOrResult ?? undefined,
          group: batchGroup || pathGroup,
        };
      });
      await createLayerDetailHistoryBatch({ lhKey: histRes.lhKey, details });
    }
  } catch {
    // 이력 저장 실패 시 무시 (핵심 처리는 완료)
  }

  return { success: allSuccess, results };
}

/**
 * SHP 후처리: GeoServer에 외부 Shapefile 데이터스토어 추가 및 레이어·스타일 생성
 */
export async function runShpPostProcess(params: {
  pathOrResult: string;
  url?: string;
}): Promise<{ success: boolean; error?: string }> {
  const pathOrResult = params?.pathOrResult?.trim();
  if (!pathOrResult) return { success: false, error: 'pathOrResult가 필요합니다.' };

  const baseUrl = (params?.url ?? getGeoServerInternalBase()).replace(/\/$/, '');
  const absolutePath = path.join(getGgnrDataDir(), pathOrResult.replace(/\//g, path.sep));
  const basename = path.basename(pathOrResult, '.shp');
  const normalizedName = shpTableNameFromRelPath(pathOrResult);

  try {
    const stat = await fs.stat(absolutePath);
    if (!stat.isFile()) return { success: false, error: 'SHP 파일을 찾을 수 없습니다.' };
    const dir = path.dirname(absolutePath);
    const shpPath = path.join(dir, `${basename}.shp`);
    const bodyPath =
      process.platform === 'win32'
        ? `file:///${shpPath.replace(/\\/g, '/')}`
        : `file://${shpPath}`;

    // PUT .../datastores/{name}/external — body = file:// URL to .shp
    const putRes = await geoserverFetch(
      baseUrl,
      `/rest/workspaces/${WORKSPACE}/datastores/${encodeURIComponent(normalizedName)}/external`,
      {
        method: 'PUT',
        contentType: 'text/plain',
        body: bodyPath,
        accept: 'application/json',
      }
    );

    if (!putRes.ok) {
      const text = await putRes.text();
      return { success: false, error: `데이터스토어/레이어 생성 실패: ${putRes.status} ${text}` };
    }

    // 스타일 생성 및 레이어에 기본 스타일 지정 (devTestService 유사 로직)
    const { createGeoServerStyle, setLayerDefaultStyle } = await import('./devTestService');
    const styleRes = await createGeoServerStyle({
      url: baseUrl,
      name: normalizedName,
      geometryType: 'POLYGON',
      styleProps: {
        fillColor: '#4a90d9',
        strokeColor: '#ffffff',
        strokeWidth: 1,
        opacity: 0.3,
      },
    });
    if (!styleRes.success) {
      return { success: true, error: undefined }; // 레이어는 생성됐을 수 있음
    }
    const setRes = await setLayerDefaultStyle({
      url: baseUrl,
      workspace: WORKSPACE,
      layerName: normalizedName,
      styleName: normalizedName,
    });
    if (!setRes.success) {
      return { success: true, error: undefined };
    }
    return { success: true };
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    return { success: false, error: msg };
  }
}

/**
 * 후처리 결과를 shp_data 폴더 내 로그 파일로 저장.
 * 파일명: postprocess_YYYYMMDD_HHmmss.log
 */
export async function savePostProcessLog(params: {
  relativePath?: string;
  results: Array<{
    file: string;
    table: string;
    layer: string;
    style: string;
    define: string;
    error?: string;
    oldData?: number;
    newData?: number;
    appendCount?: number;
    conflictCount?: number;
    removeCount?: number;
  }>;
}): Promise<{ success: boolean; logPath?: string; error?: string }> {
  try {
    const rp = (params.relativePath ?? 'shp_data').trim().replace(/^[/\\]+/, '');
    const dir = path.join(getGgnrDataDir(), rp);
    await fs.mkdir(dir, { recursive: true });

    const now = new Date();
    const pad2 = (n: number) => String(n).padStart(2, '0');
    const ts = `${now.getFullYear()}${pad2(now.getMonth() + 1)}${pad2(now.getDate())}_${pad2(now.getHours())}${pad2(now.getMinutes())}${pad2(now.getSeconds())}`;
    const logName = `postprocess_${ts}.log`;
    const logPath = path.join(dir, logName);

    const statusLabel = (s: string) => {
      if (s === 'created') return '생성';
      if (s === 'existed') return '기존';
      if (s === 'fail') return '실패';
      return s;
    };

    const lines: string[] = [];
    lines.push('=== SHP 후처리 결과 ===');
    lines.push(`일시: ${now.toLocaleString('ko-KR')}`);
    lines.push(`경로: ${rp}`);
    lines.push(`총 ${params.results.length}건`);
    lines.push('');

    const successCount = params.results.filter((r) => r.table !== 'fail' && r.layer !== 'fail' && r.style !== 'fail' && r.define !== 'fail').length;
    const failCount = params.results.length - successCount;
    lines.push(`성공: ${successCount}건 / 실패: ${failCount}건`);
    lines.push('');
    lines.push('\u2500'.repeat(120));
    lines.push(
      `${'파일'.padEnd(26)}${'Table'.padEnd(8)}${'Layer'.padEnd(8)}${'Style'.padEnd(8)}${'Define'.padEnd(8)}${'이전'.padEnd(8)}${'현재'.padEnd(8)}${'추가'.padEnd(8)}${'변경'.padEnd(8)}${'삭제'.padEnd(8)}비고`
    );
    lines.push('\u2500'.repeat(120));

    const num = (n: number | undefined) => (n === undefined ? '—' : String(n));

    for (const r of params.results) {
      const name = r.file.replace(/\.shp$/i, '');
      const line = `${name.padEnd(26)}${statusLabel(r.table).padEnd(8)}${statusLabel(r.layer).padEnd(8)}${statusLabel(r.style).padEnd(8)}${statusLabel(r.define).padEnd(8)}${num(r.oldData).padEnd(8)}${num(r.newData).padEnd(8)}${num(r.appendCount).padEnd(8)}${num(r.conflictCount).padEnd(8)}${num(r.removeCount).padEnd(8)}${r.error ?? ''}`;
      lines.push(line);
    }

    lines.push('\u2500'.repeat(120));
    lines.push('');

    await fs.writeFile(logPath, lines.join('\n'), 'utf-8');
    return { success: true, logPath: path.relative(getGgnrDataDir(), logPath).replace(/\\/g, '/') };
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    return { success: false, error: msg };
  }
}

export type LayerStatusRow = {
  tableName: string;
  korName: string;
  group: string;
  geometryType: 'POINT' | 'LINE' | 'POLYGON' | null;
  shpType: string;
  table: boolean;
  layer: boolean;
  style: boolean;
  define: boolean;
  updatedAt: string | null;
  /** DB 스키마 (레이어 상태 필터용) */
  dbSchema: 'layer' | 'public_layer';
};

/**
 * layer 또는 public_layer 스키마 테이블 기준 레이어 상태 목록.
 * DB table, GeoServer layer/style, defineLayer 존재 여부를 종합.
 */
export async function getLayerStatusList(params?: {
  schema?: 'layer' | 'public_layer';
}): Promise<{
  success: boolean;
  rows: LayerStatusRow[];
  error?: string;
}> {
  const dbSchema = params?.schema === 'public_layer' ? 'public_layer' : 'layer';
  try {
    const [tableListRes, geomTypesRes, defineRes] = await Promise.all([
      getLayerTableList(),
      getLayerTableGeometryTypes({ schema: dbSchema }),
      getDefineLayerTables(),
    ]);

    const layerTables = (tableListRes.tables ?? []).filter((t) => t.schema === dbSchema);
    const geomTypes = geomTypesRes.success ? geomTypesRes.types : {};

    const defineMap = new Map<string, { korName: string; group: string; shpType: string }>();
    const defineFieldSet = new Set<string>();
    const excelSourceTableSet = new Set<string>();
    if (defineRes.success && Array.isArray(defineRes.tables)) {
      for (const row of defineRes.tables) {
        const name = String(row.define_table_name ?? '').trim();
        if (!name) continue;
        if (String((row as Record<string, unknown>).define_table_source ?? '').toLowerCase() === 'excel') {
          excelSourceTableSet.add(name);
        }
        defineMap.set(name, {
          korName: String(row.define_table_kor_name ?? '').trim() || name,
          group: String(row.define_table_group ?? '').trim(),
          shpType: String(row.define_table_shp_type ?? '').trim(),
        });
        if (fsSync.existsSync(getDefineFieldsFilePath(name))) {
          defineFieldSet.add(name);
        }
      }
    }

    const baseUrl = getGeoServerInternalBase();
    let geoLayerSet = new Set<string>();
    let geoStyleSet = new Set<string>();
    try {
      const lr = await geoserverFetch(baseUrl, `/rest/workspaces/${WORKSPACE}/layers.json`);
      if (lr.ok) {
        const ld = await lr.json();
        const arr = ld?.layers?.layer ?? ld?.layers ?? [];
        geoLayerSet = new Set(
          (Array.isArray(arr) ? arr : [])
            .map((l: { name?: string }) => String(l?.name ?? l ?? '').trim().toLowerCase())
            .filter(Boolean)
        );
      }
    } catch { /* ignore */ }
    try {
      const sr = await geoserverFetch(baseUrl, '/rest/styles.json');
      if (sr.ok) {
        const sd = await sr.json();
        const arr = sd?.styles?.style ?? sd?.style ?? [];
        geoStyleSet = new Set(
          (Array.isArray(arr) ? arr : [])
            .map((s: { name?: string }) => String(s?.name ?? '').trim().toLowerCase())
            .filter(Boolean)
        );
      }
    } catch { /* ignore */ }

    let updateDates: Record<string, string> = {};
    try {
      const { db } = await import('@/database/db');
      const { sql } = await import('drizzle-orm');
      const res = await db.execute(
        sql`SELECT dh_name, MAX(lh.lh_create_date) AS last_date
            FROM layer_detail_history dh
            JOIN layer_history lh ON dh.dh_lh_key = lh.lh_key
            WHERE dh.dh_result IN ('성공', '대기')
            GROUP BY dh_name`
      );
      for (const r of (res.rows as Array<{ dh_name: string; last_date: string }>) ?? []) {
        if (r.dh_name) updateDates[r.dh_name.toLowerCase()] = r.last_date;
      }
    } catch { /* ignore */ }

    let rows: LayerStatusRow[] = layerTables
      .filter((t) => dbSchema === 'public_layer' || !excelSourceTableSet.has(t.table))
      .map((t) => {
        const def = defineMap.get(t.table);
        return {
          tableName: t.table,
          korName: def?.korName ?? t.table,
          group: def?.group ?? '',
          geometryType: geomTypes[t.table] ?? null,
          shpType: def?.shpType ?? '',
          table: true,
          layer: geoLayerSet.has(String(t.table).toLowerCase()),
          style: geoStyleSet.has(String(t.table).toLowerCase()),
          define: defineMap.has(t.table) && defineFieldSet.has(t.table),
          updatedAt: updateDates[t.table.toLowerCase()] ?? null,
          dbSchema,
        };
      });

    rows.sort((a, b) => (a.group || 'zzz').localeCompare(b.group || 'zzz') || a.tableName.localeCompare(b.tableName));
    return { success: true, rows };
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    return { success: false, rows: [], error: msg };
  }
}

/* ---------- SHP-DB 스마트 동기화 ---------- */

/** defineLayer fields에서 key 필드명 조회 */
function getKeyFieldName(tableName: string): string | null {
  const safe = safeTableName(tableName);
  const filePath = path.join(DEFINE_LAYER_FIELDS_DIR, `table_${safe}.json`);
  try {
    if (!fsSync.existsSync(filePath)) return null;
    const fields: Record<string, string>[] = JSON.parse(fsSync.readFileSync(filePath, 'utf-8'));
    const keyField = Array.isArray(fields)
      ? fields.find((f) => String(f?.define_field_is_key ?? '').toLowerCase() === 'true')
      : null;
    return keyField ? String(keyField.define_field_name ?? '').trim() || null : null;
  } catch {
    return null;
  }
}

/** defineLayer fields에서 title(show_title) 필드명 조회 */
export async function getTitleFieldName(params: { tableName: string }): Promise<{ success: boolean; titleField: string | null; error?: string }> {
  const tableName = params?.tableName?.trim();
  if (!tableName) return { success: false, titleField: null, error: 'tableName이 필요합니다.' };
  try {
    const safe = safeTableName(tableName);
    const filePath = path.join(DEFINE_LAYER_FIELDS_DIR, `table_${safe}.json`);
    if (!fsSync.existsSync(filePath)) return { success: true, titleField: null };
    const fields: Record<string, string>[] = JSON.parse(fsSync.readFileSync(filePath, 'utf-8'));
    const titleField = Array.isArray(fields)
      ? fields.find((f) => String(f?.define_field_show_title ?? '').toLowerCase() === 'true')
      : null;
    const name = titleField ? String(titleField.define_field_name ?? '').trim() || null : null;
    return { success: true, titleField: name };
  } catch (e: unknown) {
    return { success: false, titleField: null, error: e instanceof Error ? e.message : String(e) };
  }
}

/** ogr2ogr 실행 공통 래퍼 (createTableFromShp와 동일한 stderr 디코딩) */
async function runOgr2ogr(
  ogr2ogrArgs: string[],
  extraEnv?: Record<string, string>,
): Promise<{ code: number; stderr: string }> {
  const { cmd: ogr2ogrCmd, args: ogr2ogrRunPrefix, env: gdalEnv } = resolveOgr2ogrRun();
  const execArgs = ogr2ogrRunPrefix.length > 0 ? [...ogr2ogrRunPrefix, ...ogr2ogrArgs] : ogr2ogrArgs;
  const gdalRunEnv = { ...(gdalEnv ?? process.env), ...extraEnv };

  const decodeStderr = (chunk: Buffer | string): string => {
    const buf = typeof chunk === 'string' ? Buffer.from(chunk, 'utf8') : chunk;
    if (buf.length === 0) return '';
    if (process.platform === 'win32') {
      try { return iconv.decode(buf, 'cp949'); } catch { return iconv.decode(buf, 'utf8'); }
    }
    return iconv.decode(buf, 'utf8');
  };

  return new Promise<{ code: number; stderr: string }>((resolve) => {
    const child = spawnGdalProcess(ogr2ogrCmd, execArgs, gdalRunEnv);
    const stderrChunks: Buffer[] = [];
    if (child.stderr) {
      child.stderr.on('data', (d) => stderrChunks.push(Buffer.isBuffer(d) ? d : Buffer.from(d, 'utf8')));
    }
    child.on('close', (code) => {
      const stderr = stderrChunks.length ? decodeStderr(Buffer.concat(stderrChunks)) : '';
      resolve({ code: code ?? -1, stderr });
    });
    child.on('error', (err) => resolve({ code: -1, stderr: err.message }));
  });
}

export type SyncConflictRow = {
  key: string;
  diffFields: string[];
  dbValues: Record<string, unknown>;
  shpValues: Record<string, unknown>;
};

export type SyncRemoveRow = {
  key: string;
  values: Record<string, unknown>;
};

export type CompareResult = {
  success: boolean;
  tableName?: string;
  keyField?: string;
  columns?: string[];
  appendCount: number;
  conflictCount: number;
  removeCount: number;
  unchangedCount: number;
  conflicts: SyncConflictRow[];
  removes: SyncRemoveRow[];
  error?: string;
};

export type ShpSchemaField = { name: string; ogrType: string };

/** 구조 검증 시 «DB 유지»로 통과시킬 항목 (클라이언트 세션 보관 후 재검증에 전달) */
export type ShpSchemaWaivers = {
  /** 타입 불일치에서 DB 타입 유지로 선택한 필드명 */
  keepDbTypes?: string[];
  /** DB에만 있는 필드를 유지(삭제하지 않음)로 인정 */
  keepDbOnlyColumns?: boolean;
};

export type ShpSchemaCompareResult = {
  success: boolean;
  ok: boolean;
  isNew: boolean;
  sourceFile: string;
  pathOrResult: string;
  tableName: string;
  shpFields: ShpSchemaField[];
  dbFields: Array<{ name: string; dataType: string }>;
  missingInDb: string[];
  missingInShp: string[];
  typeMismatches: Array<{ name: string; shpType: string; dbType: string }>;
  message?: string;
  error?: string;
};

const DB_SCHEMA_SKIP_COLUMNS = new Set(['ogc_fid', 'geom', 'wkb_geometry', 'shape', 'extra']);

async function runOgrinfoStdout(absoluteShpPath: string, extraArgs: string[]): Promise<string> {
  const normalized = path.normalize(absoluteShpPath).replace(/\\/g, path.sep);
  if (!fsSync.existsSync(normalized)) return '';

  const { cmd: ogrinfoCmd, args: prefix, env: gdalEnv } = resolveOgrInfoRun();
  const args = [...prefix, ...extraArgs, normalized];

  return new Promise<string>((resolve) => {
    const child = spawnGdalProcess(ogrinfoCmd, args, gdalEnv);
    const chunks: Buffer[] = [];
    child.stdout?.on('data', (d) => chunks.push(Buffer.isBuffer(d) ? d : Buffer.from(d, 'utf8')));
    child.on('close', (code) => {
      const out = Buffer.concat(chunks).toString('utf8');
      resolve(code === 0 ? out : '');
    });
    child.on('error', () => resolve(''));
  });
}

function normalizeFieldName(name: string): string {
  return name.trim().toLowerCase();
}

function normalizeOgrFieldType(raw: string): string {
  const base = raw.trim().split(/[\s(]/)[0]?.toLowerCase() ?? '';
  if (base.includes('string') || base === 'str') return 'string';
  if (base.includes('int')) return 'integer';
  if (base.includes('real') || base.includes('float') || base.includes('double') || base === 'number') return 'float';
  if (base.includes('date') || base.includes('time')) return 'datetime';
  if (base.includes('bool')) return 'boolean';
  return base;
}

function normalizePgFieldType(raw: string): string {
  const u = raw.trim().toLowerCase();
  if (u.includes('character') || u === 'text' || u === 'varchar') return 'string';
  if (u === 'integer' || u === 'bigint' || u === 'smallint') return 'integer';
  if (u.includes('double') || u.includes('real') || u.includes('numeric') || u.includes('decimal')) return 'float';
  if (u.includes('timestamp') || u.includes('date') || u.includes('time')) return 'datetime';
  if (u.includes('bool')) return 'boolean';
  if (u === 'geometry' || u.includes('user-defined')) return 'geometry';
  return u;
}

/**
 * SHP↔DB 타입 호환.
 * ogr2ogr는 DBF Integer를 종종 PostgreSQL numeric 으로 만들기 때문에
 * Integer vs numeric 은 불일치로 보지 않는다.
 */
function shpDbFieldTypesCompatible(shpType: string, dbType: string): boolean {
  const shpNorm = normalizeOgrFieldType(shpType);
  const dbNorm = normalizePgFieldType(dbType);
  if (shpNorm === dbNorm) return true;
  if (shpNorm === 'geometry' || dbNorm === 'geometry') return true;

  const dbRaw = dbType.trim().toLowerCase();
  const dbIsNumeric = dbRaw.includes('numeric') || dbRaw.includes('decimal');
  // SHP Integer(·64) ↔ DB numeric : ogr2ogr 관례
  if (shpNorm === 'integer' && (dbNorm === 'integer' || dbIsNumeric)) return true;
  // SHP Real ↔ DB numeric/float
  if (shpNorm === 'float' && (dbNorm === 'float' || dbIsNumeric)) return true;
  return false;
}

function parseShpFieldsFromOgrinfoJson(stdout: string): ShpSchemaField[] | null {
  try {
    const parsed = JSON.parse(stdout) as {
      layers?: Array<{
        fields?: Array<{ name?: string; type?: string }>;
        geometryFields?: Array<{ name?: string }>;
      }>;
    };
    const layer = parsed.layers?.[0];
    if (!layer) return null;
    const geomNames = new Set(
      (layer.geometryFields ?? []).map((g) => normalizeFieldName(String(g.name ?? ''))).filter(Boolean)
    );
    const fields: ShpSchemaField[] = [];
    for (const f of layer.fields ?? []) {
      const name = String(f.name ?? '').trim();
      if (!name) continue;
      const norm = normalizeFieldName(name);
      if (geomNames.has(norm) || DB_SCHEMA_SKIP_COLUMNS.has(norm)) continue;
      fields.push({ name, ogrType: String(f.type ?? '').trim() || 'String' });
    }
    return fields.length > 0 || (layer.fields ?? []).length === 0 ? fields : null;
  } catch {
    return null;
  }
}

function parseShpFieldsFromOgrinfoText(stdout: string): ShpSchemaField[] {
  const fields: ShpSchemaField[] = [];
  for (const line of stdout.split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*:\s*(\S+(?:\s*\([^)]*\))?)\s*$/);
    if (!m) continue;
    const name = m[1];
    const norm = normalizeFieldName(name);
    if (DB_SCHEMA_SKIP_COLUMNS.has(norm)) continue;
    if (/^(layer name|geometry|feature count|extent|layer srs|fid column|geometry column|info)$/i.test(name)) continue;
    fields.push({ name, ogrType: m[2].trim() });
  }
  return fields;
}

async function getShpAttributeFields(absoluteShpPath: string): Promise<ShpSchemaField[]> {
  const prepared = await prepareShpWithValidDbfFieldNames(absoluteShpPath);
  try {
    const jsonOut = await runOgrinfoStdout(prepared.shpPath, ['-json', '-so']);
    const fromJson = jsonOut ? parseShpFieldsFromOgrinfoJson(jsonOut) : null;
    if (fromJson) return fromJson;

    const textOut = await runOgrinfoStdout(prepared.shpPath, ['-al', '-so']);
    return parseShpFieldsFromOgrinfoText(textOut);
  } finally {
    await prepared.cleanup();
  }
}

/**
 * SHP 속성 필드 vs 기존 테이블 컬럼 구성·타입 비교.
 * 테이블이 없으면 isNew=true, ok=true.
 * waivers: DB 타입 유지·DB 전용 컬럼 유지로 통과시킨 항목.
 */
export async function compareShpSchemaWithTable(params: {
  pathOrResult: string;
  dbSchema?: 'layer' | 'public_layer';
  waivers?: ShpSchemaWaivers;
}): Promise<ShpSchemaCompareResult> {
  const pathOrResult = params?.pathOrResult?.trim();
  const sourceFile = pathOrResult ? path.basename(pathOrResult) : '';
  const dbSchema =
    params.dbSchema === 'public_layer' || params.dbSchema === 'layer' ? params.dbSchema : 'layer';
  const keepDbTypeSet = new Set(
    (params.waivers?.keepDbTypes ?? []).map((n) => normalizeFieldName(n)).filter(Boolean)
  );
  const keepDbOnly = params.waivers?.keepDbOnlyColumns === true;
  const fail = (error: string, partial?: Partial<ShpSchemaCompareResult>): ShpSchemaCompareResult => ({
    success: false,
    ok: false,
    isNew: false,
    sourceFile,
    pathOrResult: pathOrResult ?? '',
    tableName: '',
    shpFields: [],
    dbFields: [],
    missingInDb: [],
    missingInShp: [],
    typeMismatches: [],
    error,
    ...partial,
  });

  if (!pathOrResult) return fail('pathOrResult가 필요합니다.');

  const absolutePath = path.join(getGgnrDataDir(), pathOrResult.replace(/\//g, path.sep));
  const basename = path.basename(pathOrResult, '.shp');
  const tableName = shpTableNameFromRelPath(pathOrResult);

  try {
    await fs.stat(absolutePath);
  } catch {
    return fail('SHP 파일을 찾을 수 없습니다.');
  }

  let shpFields: ShpSchemaField[];
  try {
    shpFields = await getShpAttributeFields(absolutePath);
  } catch (e: unknown) {
    return fail(e instanceof Error ? e.message : String(e));
  }

  const listRes = await getLayerTableList();
  const matched = listRes.success && listRes.tables
    ? findLayerTableByName(listRes.tables, tableName, dbSchema)
    : null;

  if (!matched) {
    return {
      success: true,
      ok: true,
      isNew: true,
      sourceFile,
      pathOrResult,
      tableName,
      shpFields,
      dbFields: [],
      missingInDb: [],
      missingInShp: [],
      typeMismatches: [],
      message: '신규',
    };
  }

  const colRes = await getTableColumnInfo({ schema: matched.schema, table: matched.table });
  if (!colRes.success) {
    return fail(colRes.error ?? 'DB 컬럼 정보를 가져올 수 없습니다.', { tableName, shpFields });
  }

  const dbFields = colRes.columns.filter((c) => !DB_SCHEMA_SKIP_COLUMNS.has(normalizeFieldName(c.name)));
  const shpMap = new Map(shpFields.map((f) => [normalizeFieldName(f.name), f]));
  const dbMap = new Map(dbFields.map((f) => [normalizeFieldName(f.name), f]));

  // 예전에 extra로 뺀 SHP 원본만 구조 면제. knownSources에 없는 SHP 전용 필드는 신규로 missingInDb.
  const extraSourceSet = await readShpExtraKnownSourceSet(tableName);

  const missingInDb: string[] = [];
  const missingInShp: string[] = [];
  const typeMismatches: Array<{ name: string; shpType: string; dbType: string }> = [];

  for (const sf of shpFields) {
    const key = normalizeFieldName(sf.name);
    if (extraSourceSet.has(key)) continue;
    const dbCol = dbMap.get(key);
    if (!dbCol) {
      missingInDb.push(sf.name);
      continue;
    }
    if (keepDbTypeSet.has(key)) continue;
    if (!shpDbFieldTypesCompatible(sf.ogrType, dbCol.dataType)) {
      typeMismatches.push({ name: sf.name, shpType: sf.ogrType, dbType: dbCol.dataType });
    }
  }

  for (const df of dbFields) {
    if (!shpMap.has(normalizeFieldName(df.name))) {
      missingInShp.push(df.name);
    }
  }

  const missingInShpForOk = keepDbOnly ? [] : missingInShp;
  const ok = missingInDb.length === 0 && missingInShpForOk.length === 0 && typeMismatches.length === 0;
  const message = ok ? '일치' : buildShpSchemaMismatchMessage({ tableName, missingInDb, missingInShp, typeMismatches });

  return {
    success: true,
    ok,
    isNew: false,
    sourceFile,
    pathOrResult,
    tableName,
    shpFields,
    dbFields,
    missingInDb,
    missingInShp,
    typeMismatches,
    message,
  };
}

function buildShpSchemaMismatchMessage(params: {
  tableName: string;
  missingInDb: string[];
  missingInShp: string[];
  typeMismatches: Array<{ name: string; shpType: string; dbType: string }>;
}): string {
  const { tableName, missingInDb, missingInShp, typeMismatches } = params;
  const parts: string[] = [];

  if (missingInShp.length === 1) {
    parts.push(`SHP 파일에 ${missingInShp[0]} 필드가 존재하지 않습니다.`);
  } else if (missingInShp.length > 1) {
    parts.push(`SHP 파일에 ${missingInShp.join(', ')} 필드가 존재하지 않습니다.`);
  }

  if (missingInDb.length === 1) {
    parts.push(
      `DB 테이블(layer.${tableName})에 ${missingInDb[0]} 필드가 없습니다. SHP 파일에만 존재하는 필드입니다.`
    );
  } else if (missingInDb.length > 1) {
    parts.push(
      `DB 테이블(layer.${tableName})에 ${missingInDb.join(', ')} 필드가 없습니다. SHP 파일에만 존재하는 필드입니다.`
    );
  }

  for (const t of typeMismatches) {
    parts.push(
      `${t.name} 필드의 데이터 타입이 일치하지 않습니다. (SHP: ${t.shpType}, DB: ${t.dbType})`
    );
  }

  return parts.join(' ');
}

/** 폴더 내 .shp 파일별 스키마 검증 일괄 실행 */
export async function compareShpFolderSchema(params?: {
  relativePath?: string;
  dbSchema?: 'layer' | 'public_layer';
  /** sourceFile(소문자) → 유지 선택 */
  waiversByFile?: Record<string, ShpSchemaWaivers>;
  recursive?: boolean;
}): Promise<{ success: boolean; results: ShpSchemaCompareResult[]; error?: string }> {
  const statusRes = await getShpStatusList(params);
  const results: ShpSchemaCompareResult[] = [];
  const waiversByFile = params?.waiversByFile ?? {};
  for (const row of statusRes.rows) {
    const key = row.sourceFile.toLowerCase();
    const compared = await compareShpSchemaWithTable({
      pathOrResult: row.pathOrResult,
      dbSchema: params?.dbSchema,
      waivers: waiversByFile[key],
    });
    results.push({ ...compared, sourceFile: row.sourceFile });
  }
  const allOk = results.every((r) => r.success && (r.ok || r.isNew));
  return { success: allOk, results };
}

function quotePgIdent(ident: string): string {
  return `"${String(ident).replace(/"/g, '""')}"`;
}

function ogrTypeToPgType(ogrType: string): string {
  const norm = normalizeOgrFieldType(ogrType);
  if (norm === 'integer') return 'integer';
  if (norm === 'float') return 'float8';
  if (norm === 'datetime') return 'timestamp';
  if (norm === 'boolean') return 'boolean';
  return 'text';
}

function backupTableSuffixNow(): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Seoul',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).formatToParts(new Date());
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '';
  return `${get('year')}${get('month')}${get('day')}_${get('hour')}${get('minute')}${get('second')}`;
}

function rctmpBackupTableName(tableName: string, suffix: string): string {
  const rctmpPrefix = '_rctmp_';
  let backupName = `${rctmpPrefix}${tableName}_${suffix}`;
  if (backupName.length > 63) {
    const maxTableLen = Math.max(1, 63 - rctmpPrefix.length - 1 - suffix.length);
    backupName = `${rctmpPrefix}${tableName.slice(0, maxTableLen)}_${suffix}`;
  }
  return backupName;
}

async function layerTableExists(schema: string, tableName: string): Promise<boolean> {
  const { db } = await import('@/database/db');
  const { sql } = await import('drizzle-orm');
  const schemaLit = schema.replace(/'/g, "''");
  const tableLit = tableName.replace(/'/g, "''");
  const exists = await db.execute(
    sql.raw(
      `SELECT 1 AS ok FROM information_schema.tables
       WHERE table_schema = '${schemaLit}'
         AND table_name = '${tableLit}'
       LIMIT 1`
    )
  );
  return (exists.rows?.length ?? 0) > 0;
}

async function allocateRctmpBackupName(schema: string, tableName: string): Promise<string> {
  const base = backupTableSuffixNow();
  for (let n = 0; n < 50; n++) {
    const suffix = n === 0 ? base : `${base}_${n + 1}`;
    const name = rctmpBackupTableName(tableName, suffix);
    if (!(await layerTableExists(schema, name))) return name;
  }
  return rctmpBackupTableName(tableName, `${base}_${Date.now()}`);
}

function pgBackupObjectNewName(oldName: string, fromPrefix: string, toPrefix: string): string {
  let newName = oldName.startsWith(fromPrefix)
    ? `${toPrefix}${oldName.slice(fromPrefix.length)}`
    : `${toPrefix}_${oldName}`;
  if (newName.length > 63) newName = newName.slice(0, 63);
  return newName;
}

async function dropLayerTableIfExists(schema: string, tableName: string): Promise<void> {
  const { db } = await import('@/database/db');
  const { sql } = await import('drizzle-orm');
  await db.execute(
    sql.raw(
      `DROP TABLE IF EXISTS ${quotePgIdent(schema)}.${quotePgIdent(tableName)} CASCADE`
    )
  );
}

/**
 * 테이블 RENAME 후 시퀀스·인덱스·제약 이름에 옛 테이블명이 남아 충돌하지 않도록
 * 대상 접두사로 함께 변경. 실패 시 error 반환(무시하지 않음).
 */
async function backupRenameLayerTable(params: {
  schema: string;
  tableName: string;
  backupName: string;
}): Promise<{ success: boolean; error?: string }> {
  const schema = params.schema.trim();
  const tableName = params.tableName.trim();
  const backupName = params.backupName.trim();
  if (!schema || !tableName || !backupName) {
    return { success: false, error: 'schema·tableName·backupName이 필요합니다.' };
  }
  if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(schema) || !/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(tableName)) {
    return { success: false, error: '스키마·테이블명 형식이 올바르지 않습니다.' };
  }
  if (!/^[a-zA-Z_][a-zA-Z0-9_]*$/.test(backupName)) {
    return { success: false, error: '백업 테이블명 형식이 올바르지 않습니다.' };
  }

  const { db } = await import('@/database/db');
  const { sql } = await import('drizzle-orm');
  const sch = quotePgIdent(schema);
  const tbl = quotePgIdent(tableName);
  const bak = quotePgIdent(backupName);
  const schemaLit = schema.replace(/'/g, "''");
  const tableLit = tableName.replace(/'/g, "''");
  const backupLit = backupName.replace(/'/g, "''");

  try {
    const exists = await db.execute(
      sql.raw(
        `SELECT 1 AS ok FROM information_schema.tables
         WHERE table_schema = '${schemaLit}'
           AND table_name = '${tableLit}'
         LIMIT 1`
      )
    );
    if ((exists.rows?.length ?? 0) === 0) {
      return { success: false, error: `${schema}.${tableName} 테이블이 없습니다.` };
    }

    const bakExists = await db.execute(
      sql.raw(
        `SELECT 1 AS ok FROM information_schema.tables
         WHERE table_schema = '${schemaLit}'
           AND table_name = '${backupLit}'
         LIMIT 1`
      )
    );
    if ((bakExists.rows?.length ?? 0) > 0) {
      return { success: false, error: `대상 테이블 ${schema}.${backupName}이(가) 이미 있습니다.` };
    }

    await db.execute(sql.raw(`ALTER TABLE ${sch}.${tbl} RENAME TO ${bak}`));

    const renameErrors: string[] = [];

    const idxRes = await db.execute(
      sql.raw(
        `SELECT c.relname AS name
         FROM pg_class c
         JOIN pg_namespace n ON n.oid = c.relnamespace
         JOIN pg_index i ON i.indexrelid = c.oid
         JOIN pg_class t ON t.oid = i.indrelid
         WHERE n.nspname = '${schemaLit}'
           AND t.relname = '${backupLit}'
           AND c.relkind = 'i'`
      )
    );
    for (const row of (idxRes.rows ?? []) as Array<{ name?: string }>) {
      const oldName = String(row.name ?? '').trim();
      if (!oldName) continue;
      const newName = pgBackupObjectNewName(oldName, tableName, backupName);
      if (newName === oldName) continue;
      try {
        await db.execute(
          sql.raw(`ALTER INDEX ${sch}.${quotePgIdent(oldName)} RENAME TO ${quotePgIdent(newName)}`)
        );
      } catch (e: unknown) {
        renameErrors.push(
          `인덱스 ${oldName}: ${e instanceof Error ? e.message : String(e)}`
        );
      }
    }

    const conRes = await db.execute(
      sql.raw(
        `SELECT c.conname AS name
         FROM pg_constraint c
         JOIN pg_class t ON t.oid = c.conrelid
         JOIN pg_namespace n ON n.oid = t.relnamespace
         WHERE n.nspname = '${schemaLit}'
           AND t.relname = '${backupLit}'`
      )
    );
    for (const row of (conRes.rows ?? []) as Array<{ name?: string }>) {
      const oldName = String(row.name ?? '').trim();
      if (!oldName) continue;
      const newName = pgBackupObjectNewName(oldName, tableName, backupName);
      if (newName === oldName) continue;
      try {
        await db.execute(
          sql.raw(
            `ALTER TABLE ${sch}.${bak} RENAME CONSTRAINT ${quotePgIdent(oldName)} TO ${quotePgIdent(newName)}`
          )
        );
      } catch (e: unknown) {
        // PK 인덱스를 먼저 바꾼 경우 제약 이름이 이미 바뀌었을 수 있음
        const msg = e instanceof Error ? e.message : String(e);
        if (!/does not exist/i.test(msg)) {
          renameErrors.push(`제약 ${oldName}: ${msg}`);
        }
      }
    }

    const seqRes = await db.execute(
      sql.raw(
        `SELECT seq.relname AS name
         FROM pg_class seq
         JOIN pg_namespace n ON n.oid = seq.relnamespace
         LEFT JOIN pg_depend d ON d.objid = seq.oid AND d.deptype IN ('a', 'i')
         LEFT JOIN pg_class t ON t.oid = d.refobjid
         WHERE seq.relkind = 'S'
           AND n.nspname = '${schemaLit}'
           AND (
             t.relname = '${backupLit}'
             OR seq.relname = '${tableLit}'
             OR seq.relname LIKE '${tableLit}\\_%' ESCAPE '\\'
           )`
      )
    );
    const seenSeq = new Set<string>();
    for (const row of (seqRes.rows ?? []) as Array<{ name?: string }>) {
      const oldName = String(row.name ?? '').trim();
      if (!oldName || seenSeq.has(oldName)) continue;
      seenSeq.add(oldName);
      const newName = pgBackupObjectNewName(oldName, tableName, backupName);
      if (newName === oldName) continue;
      try {
        await db.execute(
          sql.raw(`ALTER SEQUENCE ${sch}.${quotePgIdent(oldName)} RENAME TO ${quotePgIdent(newName)}`)
        );
      } catch (e: unknown) {
        renameErrors.push(
          `시퀀스 ${oldName}: ${e instanceof Error ? e.message : String(e)}`
        );
      }
    }

    if (renameErrors.length > 0) {
      return {
        success: false,
        error: `테이블은 ${backupName}으로 바꿨으나 관련 객체 이름 변경 실패: ${renameErrors.join(' / ')}`,
      };
    }

    return { success: true };
  } catch (e: unknown) {
    return { success: false, error: e instanceof Error ? e.message : String(e) };
  }
}

async function logShpSchemaResolveHistory(params: {
  tableName: string;
  pathOrResult?: string;
  contents: string;
  createUser?: string | null;
}): Promise<{ success: boolean; lhKey?: number; error?: string }> {
  try {
    const { createLayerHistory, createLayerDetailHistoryBatch } = await import('./layerHistoryService');
    const hist = await createLayerHistory({
      contents: 'SHP 스키마 해소',
      successCount: 1,
      failCount: 0,
      createUser: params.createUser ?? null,
    });
    if (!hist.success || hist.lhKey == null) {
      return { success: false, error: hist.error ?? '이력 생성 실패' };
    }
    const detail = await createLayerDetailHistoryBatch({
      lhKey: hist.lhKey,
      details: [
        {
          name: params.tableName,
          type: '스키마해소',
          contents: params.contents.slice(0, 2000),
          result: '성공',
          shpPath: params.pathOrResult,
        },
      ],
    });
    if (!detail.success) return { success: false, error: detail.error, lhKey: hist.lhKey };
    return { success: true, lhKey: hist.lhKey };
  } catch (e: unknown) {
    return { success: false, error: e instanceof Error ? e.message : String(e) };
  }
}

/**
 * 스키마 불일치 해소.
 * - adjust: 타입(SHP 선택 시 ALTER)·SHP만 있는 필드 ADD COLUMN·DB만 있는 필드는 유지(+waiver)
 * - recreate: 테이블·관련 객체 이름을 `_yyyyMMdd_HHmmss`으로 바꾼 뒤 SHP로 신규 생성
 * DROP COLUMN / DROP TABLE 은 수행하지 않음.
 */
async function resolveShpSchemaMismatchImpl(params: {
  pathOrResult: string;
  dbSchema?: 'layer' | 'public_layer';
  mode: 'adjust' | 'recreate';
  /** mode=adjust: 타입 불일치 컬럼별 선택 */
  typeChoices?: Array<{ name: string; prefer: 'db' | 'shp' }>;
  createUser?: string | null;
  sourceSrsOverride?: string;
  /** mode=recreate: 기존 테이블 백업 유지 여부(기본 true). false면 교체 성공 후 백업 삭제 */
  keepBackup?: boolean;
}): Promise<{
  success: boolean;
  error?: string;
  backupTableName?: string;
  waivers?: ShpSchemaWaivers;
  log?: string[];
  compare?: ShpSchemaCompareResult;
}> {
  const pathOrResult = params?.pathOrResult?.trim();
  if (!pathOrResult) return { success: false, error: 'pathOrResult가 필요합니다.' };
  const mode = params.mode === 'recreate' ? 'recreate' : 'adjust';
  const dbSchema =
    params.dbSchema === 'public_layer' || params.dbSchema === 'layer' ? params.dbSchema : 'layer';

  const before = await compareShpSchemaWithTable({ pathOrResult, dbSchema });
  if (!before.success) return { success: false, error: before.error ?? '구조 비교 실패' };
  if (before.isNew) {
    return { success: false, error: '신규 레이어는 스키마 해소가 필요하지 않습니다.' };
  }

  const tableName = before.tableName || shpTableNameFromRelPath(pathOrResult);
  const log: string[] = [];

  if (mode === 'recreate') {
    const rctmpPrefix = '_rctmp_';
    // 백업: _rctmp_{table}_{yyyyMMdd}_{HHmmss} — 오류수정에서 제외·수동 정리 대상
    const backupName = await allocateRctmpBackupName(dbSchema, tableName);
    // 교체용 임시: _rctmp_{table} (백업과 구분 — 날짜 접미사 없음)
    let tmpName = `${rctmpPrefix}${tableName}`;
    if (tmpName.length > 63) {
      tmpName = `${rctmpPrefix}${tableName.slice(0, Math.max(1, 63 - rctmpPrefix.length))}`;
    }
    // 임시명이 백업 접두와 겹치지 않도록: 백업은 항상 _{suffix} 가 붙음
    if (tmpName === backupName) {
      tmpName = `${rctmpPrefix}${tableName.slice(0, Math.max(1, 63 - rctmpPrefix.length - 4))}_new`;
    }

    try {
      await dropLayerTableIfExists(dbSchema, tmpName);
    } catch {
      /* ignore */
    }

    const created = await createTableFromShp({
      pathOrResult,
      dbSchema,
      sourceSrsOverride: params.sourceSrsOverride,
      tableNameOverride: tmpName,
    });
    if (!created.success) {
      try {
        await dropLayerTableIfExists(dbSchema, tmpName);
      } catch {
        /* ignore */
      }
      return {
        success: false,
        error: created.error ?? 'SHP로 임시 테이블 생성에 실패했습니다.',
        log,
      };
    }
    log.push(`SHP로 임시 테이블 ${dbSchema}.${tmpName} 생성`);

    const renamed = await backupRenameLayerTable({
      schema: dbSchema,
      tableName,
      backupName,
    });
    if (!renamed.success) {
      try {
        await dropLayerTableIfExists(dbSchema, tmpName);
      } catch {
        /* ignore */
      }
      return { success: false, error: renamed.error, log };
    }
    log.push(`기존 테이블 ${dbSchema}.${tableName} → ${backupName} (관련 객체 이름 변경)`);

    const promoted = await backupRenameLayerTable({
      schema: dbSchema,
      tableName: tmpName,
      backupName: tableName,
    });
    if (!promoted.success) {
      // 원본명 복구 시도
      const restored = await backupRenameLayerTable({
        schema: dbSchema,
        tableName: backupName,
        backupName: tableName,
      });
      try {
        await dropLayerTableIfExists(dbSchema, tmpName);
      } catch {
        /* ignore */
      }
      return {
        success: false,
        error: `${promoted.error}${restored.success ? '' : ` / 원본 복구 실패: ${restored.error}`}`,
        backupTableName: restored.success ? undefined : backupName,
        log,
      };
    }
    log.push(`임시 테이블 ${tmpName} → ${tableName} 로 교체`);

    // 백업 안 함: 새 테이블 교체까지 성공한 뒤에만 백업을 삭제한다(실패 시 원본 복구 가능).
    let backupKept = true;
    if (params.keepBackup === false) {
      try {
        await dropLayerTableIfExists(dbSchema, backupName);
        backupKept = false;
        log.push(`백업 테이블 ${dbSchema}.${backupName} 삭제 (백업 안 함 선택)`);
      } catch (e: unknown) {
        log.push(
          `백업 테이블 ${backupName} 삭제 실패(수동 삭제 필요): ${e instanceof Error ? e.message : String(e)}`
        );
      }
    }

    try {
      const absolutePath = path.join(getGgnrDataDir(), pathOrResult.replace(/\//g, path.sep));
      const geometryType = await getShpGeometryType(absolutePath).catch(() => null);
      await ensureDefineLayerEntry(tableName, geometryType ?? 'POLYGON', undefined, dbSchema, true);
    } catch {
      /* define 반영 실패해도 테이블 교체는 유지 */
    }

    const contents = log.join('\n');
    await logShpSchemaResolveHistory({
      tableName,
      pathOrResult,
      contents,
      createUser: params.createUser,
    });

    const compare = await compareShpSchemaWithTable({ pathOrResult, dbSchema });
    if (!compare.success || (!compare.ok && !compare.isNew)) {
      return {
        success: false,
        error:
          compare.error ??
          compare.message ??
          '테이블은 교체됐지만 구조 검증이 여전히 실패합니다.',
        backupTableName: backupKept ? backupName : undefined,
        waivers: {},
        log,
        compare,
      };
    }
    return {
      success: true,
      backupTableName: backupKept ? backupName : undefined,
      waivers: {},
      log,
      compare,
    };
  }

  const { db } = await import('@/database/db');
  const { sql } = await import('drizzle-orm');
  const fq = `${quotePgIdent(dbSchema)}.${quotePgIdent(tableName)}`;
  const shpByName = new Map(before.shpFields.map((f) => [normalizeFieldName(f.name), f]));
  const keepDbTypes: string[] = [];

  for (const choice of params.typeChoices ?? []) {
    const name = String(choice.name ?? '').trim();
    if (!name) continue;
    const key = normalizeFieldName(name);
    const mismatch = before.typeMismatches.find((t) => normalizeFieldName(t.name) === key);
    if (!mismatch) continue;
    if (choice.prefer === 'db') {
      keepDbTypes.push(mismatch.name);
      log.push(`${mismatch.name}: DB 타입 유지 (${mismatch.dbType})`);
      continue;
    }
    const shpField = shpByName.get(key);
    const pgType = ogrTypeToPgType(shpField?.ogrType ?? mismatch.shpType);
    const col = quotePgIdent(mismatch.name);
    try {
      await db.execute(
        sql.raw(
          `ALTER TABLE ${fq} ALTER COLUMN ${col} TYPE ${pgType} USING (${col})::${pgType}`
        )
      );
      log.push(`${mismatch.name}: DB 타입 ${mismatch.dbType} → ${pgType} (SHP ${mismatch.shpType})`);
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      return { success: false, error: `${mismatch.name} 타입 변경 실패: ${msg}`, log };
    }
  }

  for (const fieldName of before.missingInDb) {
    const shpField = shpByName.get(normalizeFieldName(fieldName));
    const pgType = ogrTypeToPgType(shpField?.ogrType ?? 'String');
    const col = quotePgIdent(fieldName);
    try {
      await db.execute(sql.raw(`ALTER TABLE ${fq} ADD COLUMN IF NOT EXISTS ${col} ${pgType}`));
      log.push(`${fieldName}: SHP에만 있어 DB 컬럼 추가 (${pgType})`);
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      return { success: false, error: `${fieldName} 컬럼 추가 실패: ${msg}`, log };
    }
  }

  if (before.missingInShp.length > 0) {
    log.push(
      `DB에만 있는 필드 유지(삭제 안 함): ${before.missingInShp.join(', ')}`
    );
  }

  const waivers: ShpSchemaWaivers = {
    keepDbTypes,
    keepDbOnlyColumns: before.missingInShp.length > 0,
  };

  if (log.length === 0) {
    log.push('변경 사항 없음');
  }

  await logShpSchemaResolveHistory({
    tableName,
    pathOrResult,
    contents: log.join('\n'),
    createUser: params.createUser,
  });

  const compare = await compareShpSchemaWithTable({ pathOrResult, dbSchema, waivers });
  return { success: true, waivers, log, compare };
}

type SyncColPair = { db: string; sync: string };

async function fetchInfoSchemaColumns(schema: string, tableName: string): Promise<string[]> {
  const { db } = await import('@/database/db');
  const { sql } = await import('drizzle-orm');
  // ogc_fid는 key로 쓸 수 있어야 하므로 목록에 포함. 속성 diff에서는 별도로 제외한다.
  const colRes = await db.execute(sql.raw(
    `SELECT column_name FROM information_schema.columns
     WHERE table_schema = '${schema}' AND table_name = '${tableName}'
     ORDER BY ordinal_position`
  ));
  return (colRes.rows as Array<{ column_name: string }>).map((r) => r.column_name);
}

function buildSyncColPairs(dbColumns: string[], syncColumns: string[]): SyncColPair[] {
  const syncByLower = new Map(syncColumns.map((c) => [c.toLowerCase(), c]));
  const pairs: SyncColPair[] = [];
  for (const db of dbColumns) {
    const sync = syncByLower.get(db.toLowerCase());
    if (sync) pairs.push({ db, sync });
  }
  return pairs;
}

function resolveSyncedColumn(columns: string[], name: string): string | null {
  return columns.find((c) => c.toLowerCase() === name.toLowerCase()) ?? null;
}

/** 속성 해시 — kept 시점 SHP/DB 스냅샷과 현재 행 속성이 같으면 동일 */
function syncAttrHashSql(alias: string, pairs: SyncColPair[], useSyncCol: boolean): string {
  if (pairs.length === 0) return `md5('')`;
  const parts = pairs.map((p) => {
    const col = useSyncCol ? p.sync : p.db;
    return `COALESCE(${alias}."${col}"::text, '')`;
  });
  return `md5(concat_ws(E'\\x1f', ${parts.join(', ')}))`;
}

function syncLogJsonAttrHashSql(jsonExpr: string, dbCols: string[]): string {
  if (dbCols.length === 0) return `md5('')`;
  const parts = dbCols.map((c) => `COALESCE((${jsonExpr})->>'${c}', '')`);
  return `md5(concat_ws(E'\\x1f', ${parts.join(', ')}))`;
}

/**
 * sync_log JSONB 내용 해시 — PostgreSQL jsonb canonical ::text 기준.
 * 미결 중복 판정에서 JSONB 통째 IS DISTINCT FROM 대신 사용 (의미≈jsonb 동등).
 */
function syncLogJsonbContentHashSql(jsonExpr: string): string {
  return `md5(COALESCE((${jsonExpr})::text, ''))`;
}

/** sync_log geom 메타 비교용: srs 차이는 무시하고 type/hash/_meta만 본다. */
function syncLogGeomMetaComparableSql(jsonExpr: string): string {
  return `CASE
    WHEN (${jsonExpr}) IS NULL THEN NULL
    ELSE ((${jsonExpr}) - 'srs')
  END`;
}

/** sync_log JSONB의 geom이 좌표 없는 메타({type,hash})인지 — 레거시 GeoJSON과 구분 */
function isSyncGeomMeta(g: unknown): boolean {
  if (g == null || typeof g !== 'object' || Array.isArray(g)) return false;
  const o = g as Record<string, unknown>;
  if ('coordinates' in o || 'geometries' in o) return false;
  return typeof o.hash === 'string' || o._meta === true;
}

/** sync_log geom 메타에 저장된 소스 좌표계 (예: EPSG:5186) */
function syncGeomMetaSrs(g: unknown): string | undefined {
  if (!isSyncGeomMeta(g)) return undefined;
  const srs = (g as Record<string, unknown>).srs;
  return typeof srs === 'string' && srs.trim() ? srs.trim() : undefined;
}

function syncKeptGeomMatchSql(
  jsonExpr: string,
  alias: string,
  geomPair: SyncColPair | null,
): string {
  if (!geomPair) return 'TRUE';
  const { db, sync } = geomPair;
  const geomCol = alias === 'e' ? db : sync;
  const g = `${alias}."${geomCol}"`;
  const j = `${jsonExpr}->'${db}'`;
  const tableHash = geomCompareHashSql(g);
  const legacyGeom = `ST_GeomFromGeoJSON((${j})::text)::geometry`;
  return `(
    ((${j}) IS NULL AND ${g} IS NULL)
    OR (
      (${j}) IS NOT NULL
      AND ${g} IS NOT NULL
      AND (
        (
          (${j}) ? 'hash'
          AND (${j})->>'hash' = ${tableHash}
        )
        OR (
          NOT ((${j}) ? 'hash')
          AND ST_Equals(
            ${geomCompareSnapSql(g)},
            ${geomCompareSnapSql(legacyGeom)}
          )
        )
      )
    )
  )`;
}

/**
 * PostgreSQL 함수 인자 한도(100) — jsonb_build_object는 키·값 쌍이라 컬럼당 2인자.
 * 한 조각당 속성 상한(여유 있게 40 = 80인자).
 */
const JSONB_BUILD_OBJECT_ATTR_CHUNK = 40;

/** 속성 쌍 → jsonb_build_object 조각들을 || 로 합친 SQL (빈 배열이면 '{}'::jsonb) */
function syncAttrJsonbSqlFromPairs(alias: string, attrPairs: SyncColPair[]): string {
  if (attrPairs.length === 0) return "'{}'::jsonb";
  const chunks: string[] = [];
  for (let i = 0; i < attrPairs.length; i += JSONB_BUILD_OBJECT_ATTR_CHUNK) {
    const slice = attrPairs.slice(i, i + JSONB_BUILD_OBJECT_ATTR_CHUNK);
    const parts = slice.flatMap((p) => {
      const col = alias === 'e' ? p.db : p.sync;
      return [`'${p.db}'`, `${alias}."${col}"`];
    });
    chunks.push(`jsonb_build_object(${parts.join(', ')})`);
  }
  return chunks.length === 1 ? chunks[0]! : `(${chunks.join(' || ')})`;
}

/**
 * sync_log 저장용 행 JSON.
 * - geom: ST_AsGeoJSON 통째 (이력·data_log 상세용). sync_log_geom은 공간 조인용으로 병행 가능
 * - includeRollbackGeom: 레거시 호환(미사용에 가깝음). geom에 이미 좌표가 있으면 중복
 * - sourceSrs: 있으면 geom JSON에 srs 키로 부가 (좌표와 함께)
 */
function syncLogRowJsonSqlFromPairs(
  alias: string,
  attrPairs: SyncColPair[],
  geomPair: SyncColPair | null,
  opts?: {
    includeRollbackGeom?: boolean;
    sourceSrs?: string | null;
    /** jsonb_build_object(...) 조각 — 공간 매칭 메타 등 */
    extraJsonbSql?: string | null;
  },
): string {
  let baseJson = syncAttrJsonbSqlFromPairs(alias, attrPairs);
  if (opts?.extraJsonbSql) {
    baseJson = `(${baseJson} || (${opts.extraJsonbSql}))`;
  }
  if (!geomPair) return baseJson;
  const { db, sync } = geomPair;
  const geomCol = alias === 'e' ? db : sync;
  const g = `${alias}."${geomCol}"`;
  const srsPatch =
    opts?.sourceSrs && /^EPSG:\d{3,5}$/i.test(opts.sourceSrs.trim())
      ? ` || jsonb_build_object('srs', '${opts.sourceSrs.trim().toUpperCase().replace(/'/g, "''")}')`
      : '';
  const fullGeom = `CASE
    WHEN ${g} IS NULL THEN '{}'::jsonb
    ELSE jsonb_build_object(
      '${db}',
      (ST_AsGeoJSON(${g})::jsonb${srsPatch})
    )
  END`;
  if (!opts?.includeRollbackGeom) {
    return `(${baseJson} || ${fullGeom})`;
  }
  return `(${baseJson} || ${fullGeom} || CASE
    WHEN ${g} IS NULL THEN '{}'::jsonb
    ELSE jsonb_build_object('__rollback_geom', ST_AsGeoJSON(${g})::jsonb)
  END)`;
}

/** SHP 비교·조회용 임시 테이블(_sync_*) 삭제. 실패해도 무시. */
async function dropShpSyncTempTable(dbSchema: string, syncTableName: string): Promise<void> {
  try {
    const { db } = await import('@/database/db');
    const { sql } = await import('drizzle-orm');
    await db.execute(sql.raw(`DROP TABLE IF EXISTS ${dbSchema}."${syncTableName}"`));
  } catch {
    // cleanup best-effort
  }
}

/**
 * 위저드 중단·이전 단계 복귀 시 비교용 임시 테이블 일괄 삭제.
 * `_sync_` / `_sync_match_` / `_sync_shpread_` 접두 테이블을 대상 스키마에서 DROP.
 */
export async function dropShpSyncTempTablesForNames(params: {
  tableNames: string[];
}): Promise<{ success: boolean; dropped: string[]; error?: string }> {
  const tableNames = [
    ...new Set((params?.tableNames ?? []).map((n) => String(n ?? '').trim()).filter(Boolean)),
  ];
  if (tableNames.length === 0) return { success: true, dropped: [] };
  const dropped: string[] = [];
  try {
    for (const raw of tableNames) {
      const tableName = safeTableName(raw.replace(/\.shp$/i, ''));
      if (!tableName) continue;
      const dbSchema = await resolveDefineTableSchema(tableName);
      const candidates = [
        `_sync_${tableName}`,
        `_sync_match_${tableName}`,
        `_sync_shpread_${tableName}`,
      ];
      for (const syncName of candidates) {
        await dropShpSyncTempTable(dbSchema, syncName);
        dropped.push(`${dbSchema}.${syncName}`);
      }
    }
    return { success: true, dropped };
  } catch (e: unknown) {
    return {
      success: false,
      dropped,
      error: e instanceof Error ? e.message : String(e),
    };
  }
}

/**
 * key 중복 시 같은 key 그룹 안에서 geom 최근접 탐욕 1:1 매칭.
 * 결과 테이블: sync_fid, db_fid, key_val
 */
async function buildSpatialKeyMatchTable(params: {
  dbSchema: string;
  matchTable: string;
  tableName: string;
  syncTableName: string;
  keyDb: string;
  keySync: string;
  geomDb: string;
  geomSync: string;
  fidDb: string;
  fidSync: string;
}): Promise<{ success: true } | { success: false; error: string }> {
  const { db } = await import('@/database/db');
  const { sql } = await import('drizzle-orm');
  const {
    dbSchema, matchTable, tableName, syncTableName,
    keyDb, keySync, geomDb, geomSync, fidDb, fidSync,
  } = params;

  const maxRes = await db.execute(sql.raw(
    `SELECT max(cnt)::int AS m FROM (
       SELECT count(*)::int AS cnt FROM ${dbSchema}."${tableName}"
       GROUP BY "${keyDb}"::text
       UNION ALL
       SELECT count(*)::int AS cnt FROM ${dbSchema}."${syncTableName}"
       GROUP BY "${keySync}"::text
     ) s`
  ));
  const maxPerKey = (maxRes.rows as Array<{ m: number | null }>)[0]?.m ?? 0;
  if (maxPerKey > SPATIAL_MATCH_MAX_PER_KEY) {
    return {
      success: false,
      error: `key 값 하나가 최대 ${maxPerKey}건으로 중복됩니다. 공간 매칭 한도(${SPATIAL_MATCH_MAX_PER_KEY})를 초과해 정합성을 중단합니다. 유일 key를 설정하세요.`,
    };
  }

  await db.execute(sql.raw(`DROP TABLE IF EXISTS ${dbSchema}."${matchTable}"`));
  await db.execute(sql.raw(
    `CREATE TABLE ${dbSchema}."${matchTable}" (
       sync_fid integer NOT NULL,
       db_fid integer NOT NULL,
       key_val text NOT NULL,
       PRIMARY KEY (sync_fid),
       UNIQUE (db_fid)
     )`
  ));

  const candRes = await db.execute(sql.raw(
    `SELECT
       e."${fidDb}"::int AS db_fid,
       t."${fidSync}"::int AS sync_fid,
       e."${keyDb}"::text AS key_val,
       ST_Distance(
         ST_Centroid(e."${geomDb}"::geometry),
         ST_Centroid(t."${geomSync}"::geometry)
       ) AS dist,
       ST_HausdorffDistance(
         ${geomCompareSnapSql(`e."${geomDb}"`)},
         ${geomCompareSnapSql(`t."${geomSync}"`)}
       ) AS haus
     FROM ${dbSchema}."${tableName}" e
     JOIN ${dbSchema}."${syncTableName}" t
       ON e."${keyDb}"::text = t."${keySync}"::text
     WHERE e."${geomDb}" IS NOT NULL AND t."${geomSync}" IS NOT NULL
     ORDER BY key_val,
       dist ASC NULLS LAST,
       haus ASC NULLS LAST,
       db_fid,
       sync_fid`
  ));

  const usedDb = new Set<number>();
  const usedSync = new Set<number>();
  const pairs: Array<{ db_fid: number; sync_fid: number; key_val: string }> = [];
  for (const row of candRes.rows as Array<{
    db_fid: number; sync_fid: number; key_val: string;
  }>) {
    const dbFid = Number(row.db_fid);
    const syncFid = Number(row.sync_fid);
    if (!Number.isFinite(dbFid) || !Number.isFinite(syncFid)) continue;
    if (usedDb.has(dbFid) || usedSync.has(syncFid)) continue;
    usedDb.add(dbFid);
    usedSync.add(syncFid);
    pairs.push({ db_fid: dbFid, sync_fid: syncFid, key_val: String(row.key_val ?? '') });
  }

  if (pairs.length === 0) return { success: true };

  const CHUNK = 500;
  for (let i = 0; i < pairs.length; i += CHUNK) {
    const chunk = pairs.slice(i, i + CHUNK);
    const values = chunk.map((p) => {
      const kv = p.key_val.replace(/'/g, "''");
      return `(${p.sync_fid}, ${p.db_fid}, '${kv}')`;
    }).join(',\n');
    await db.execute(sql.raw(
      `INSERT INTO ${dbSchema}."${matchTable}" (sync_fid, db_fid, key_val) VALUES ${values}`
    ));
  }
  return { success: true };
}

/** 이력·힌트로 SHP 상대경로 해석 (new geom 메타 하이드레이트용) */
async function resolveShpPathForSync(params: {
  dhKey?: number | null;
  tableName: string;
  shpPathHint?: string | null;
}): Promise<string | null> {
  const hint = params.shpPathHint?.trim();
  if (hint) return hint.replace(/\\/g, '/');
  try {
    const { db } = await import('@/database/db');
    const { sql } = await import('drizzle-orm');
    if (params.dhKey != null && Number.isFinite(Number(params.dhKey))) {
      const r = await db.execute(sql.raw(
        `SELECT dh_shp_path AS p FROM layer_detail_history WHERE dh_key = ${Math.floor(Number(params.dhKey))} LIMIT 1`
      ));
      const p = String((r.rows as Array<{ p: string | null }>)[0]?.p ?? '').trim();
      if (p) return p.replace(/\\/g, '/');
    }
    const safeName = String(params.tableName ?? '').replace(/'/g, "''");
    if (!safeName) return null;
    const r2 = await db.execute(sql.raw(
      `SELECT dh_shp_path AS p FROM layer_detail_history
       WHERE lower(dh_name) = lower('${safeName}')
         AND dh_shp_path IS NOT NULL AND btrim(dh_shp_path) <> ''
       ORDER BY dh_key DESC LIMIT 1`
    ));
    const p2 = String((r2.rows as Array<{ p: string | null }>)[0]?.p ?? '').trim();
    return p2 ? p2.replace(/\\/g, '/') : null;
  } catch {
    return null;
  }
}

type SyncHydrateTemp = {
  dbSchema: string;
  syncTableName: string;
  keyCol: string;
  geomCol: string;
};

/**
 * 상세 미니맵용: SHP에서 키 1건만 GeoJSON geometry로 추출 (전체 PG import 없음).
 * sync_log 메타 저장은 유지한 채, 상세 조회 시에만 좌표 복원.
 */
async function fetchShpFeatureGeoJsonByKey(params: {
  pathOrResult: string;
  keyField: string;
  keyValue: string;
  sourceSrsOverride?: string;
}): Promise<{ success: true; geometry: Record<string, unknown> } | { success: false; error: string }> {
  const pathOrResult = params.pathOrResult.trim();
  const absolutePath = path.join(getGgnrDataDir(), pathOrResult.replace(/\//g, path.sep));
  try {
    await fs.stat(absolutePath);
  } catch {
    return { success: false, error: `SHP 파일을 찾을 수 없습니다. (${pathOrResult})` };
  }

  const dir = path.dirname(absolutePath);
  const basename = path.basename(pathOrResult, '.shp');
  const { sourceSrs, targetSrs, sourceSrsError } = await resolveShpSrs(
    dir,
    basename,
    params.sourceSrsOverride
  );
  const srsArgs = ogrSrsTransformArgs(sourceSrs, targetSrs);
  if (!srsArgs) {
    return {
      success: false,
      error: sourceSrsError ?? SOURCE_SRS_UNKNOWN_KO,
    };
  }
  const dbfEncoding = resolveShapefileDbfEncoding(dir, basename);

  const tmpDir = path.join(getGgnrDataDir(), 'tmp');
  await fs.mkdir(tmpDir, { recursive: true });
  const tmpOut = path.join(tmpDir, `shp_feat_${Date.now()}_${Math.random().toString(36).slice(2)}.geojson`);

  const keyField = params.keyField.replace(/"/g, '').trim();
  if (!keyField) return { success: false, error: 'key 필드가 비어 있습니다.' };
  const kv = String(params.keyValue ?? '');
  const kvEscaped = kv.replace(/'/g, "''");
  const isNumeric = /^-?\d+(\.\d+)?$/.test(kv.trim());
  const keyFieldVariants = [...new Set([keyField, keyField.toLowerCase(), keyField.toUpperCase()])];
  const whereCandidates: string[] = [];
  for (const kf of keyFieldVariants) {
    whereCandidates.push(`"${kf}" = '${kvEscaped}'`, `${kf} = '${kvEscaped}'`);
    if (isNumeric) {
      whereCandidates.push(`"${kf}" = ${kv.trim()}`, `${kf} = ${kv.trim()}`);
    }
  }

  let lastError = '';
  try {
    for (const whereClause of whereCandidates) {
      await fs.unlink(tmpOut).catch(() => {});
      const result = await runOgr2ogr([
        '-f', 'GeoJSON', tmpOut, absolutePath,
        '-oo', `ENCODING=${dbfEncoding}`,
        '-where', whereClause,
        '-nlt', 'PROMOTE_TO_MULTI',
        ...srsArgs,
      ]);
      if (result.code !== 0) {
        lastError = result.stderr || 'ogr2ogr 실패';
        continue;
      }
      if (!fsSync.existsSync(tmpOut)) {
        lastError = 'GeoJSON 출력이 없습니다.';
        continue;
      }
      const raw = await fs.readFile(tmpOut, 'utf-8');
      let geojson: { features?: Array<{ geometry?: Record<string, unknown> | null }> };
      try {
        geojson = JSON.parse(raw) as { features?: Array<{ geometry?: Record<string, unknown> | null }> };
      } catch {
        lastError = 'GeoJSON 파싱 실패';
        continue;
      }
      const geom = geojson.features?.[0]?.geometry;
      if (geom && typeof geom === 'object' && 'type' in geom) {
        return { success: true, geometry: geom };
      }
      lastError = `SHP에서 key=${kv} 도형을 찾지 못했습니다.`;
    }
    return { success: false, error: lastError || 'SHP 단건 추출 실패' };
  } catch (e: unknown) {
    return { success: false, error: e instanceof Error ? e.message : String(e) };
  } finally {
    await fs.unlink(tmpOut).catch(() => {});
  }
}

/** 메타 geom(new) 하이드레이트용 — SHP를 _sync_* 임시 테이블로 import */
async function importShpToSyncTempForHydrate(params: {
  pathOrResult: string;
  tableName: string;
  keyField: string;
  sourceSrsOverride?: string;
}): Promise<{ success: true; temp: SyncHydrateTemp } | { success: false; error: string }> {
  const pathOrResult = params.pathOrResult.trim();
  const tableName = safeTableName(params.tableName);
  const syncTableName = `_sync_${tableName}`;
  const absolutePath = path.join(getGgnrDataDir(), pathOrResult.replace(/\//g, path.sep));
  try {
    await fs.stat(absolutePath);
  } catch {
    return { success: false, error: `SHP 파일을 찾을 수 없습니다. (${pathOrResult})` };
  }

  const dbSchema = await resolveDefineTableSchema(tableName);
  const dir = path.dirname(absolutePath);
  const basename = path.basename(pathOrResult, '.shp');

  await dropShpSyncTempTable(dbSchema, syncTableName);
  if (isShpBundleEmptyOrUnreadable(dir, basename)) {
    // 0바이트 SHP: 좌표계·ogr2ogr 없이 레이어 스키마 복제 빈 임시 테이블
    try {
      await createEmptySyncTempFromLayer(dbSchema, tableName, syncTableName);
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      return { success: false, error: `빈 SHP 임시 테이블 생성 실패: ${msg}` };
    }
  } else {
    const resolvedSrs = await resolveShpSrs(
      dir,
      basename,
      params.sourceSrsOverride
    );
    const sourceSrs = resolvedSrs.sourceSrs;
    const targetSrs = shpTargetSrsForTable(tableName, resolvedSrs.targetSrs);
    const sourceSrsError = resolvedSrs.sourceSrsError;
    const srsArgs = ogrSrsTransformArgs(sourceSrs, targetSrs);
    if (!srsArgs) {
      return {
        success: false,
        error: sourceSrsError ?? SOURCE_SRS_UNKNOWN_KO,
      };
    }
    const dbfEncoding = resolveShapefileDbfEncoding(dir, basename);
    const columnTypesLco = buildNumericColumnTypesLco(dir, basename);
    const dbCfg = getDbConfig();
    const pgConnection = `PG:host=${dbCfg.host} port=${dbCfg.port} dbname=${dbCfg.database} user=${dbCfg.user} password=${dbCfg.password}`;

    const prepared = await prepareShpWithValidDbfFieldNames(absolutePath);
    try {
      const importResult = await runOgr2ogr([
        '-f', 'PostgreSQL', pgConnection, prepared.shpPath,
        '-oo', `ENCODING=${dbfEncoding}`,
        '-nlt', 'PROMOTE_TO_MULTI',
        '-nln', `${dbSchema}.${syncTableName}`,
        ...srsArgs,
        '-lco', 'GEOMETRY_NAME=geom',
        // 깨진 Real(24.15) 등 → 폭 제거 + 자릿수 없는 NUMERIC (본 업로드와 동일)
        ...ogrBrokenNumericFieldArgs(columnTypesLco),
        '-overwrite',
      ]);
      if (importResult.code !== 0) {
        return { success: false, error: `임시 테이블 import 실패: ${importResult.stderr}` };
      }
    } finally {
      await prepared.cleanup();
    }
  }

  const syncColumns = await fetchInfoSchemaColumns(dbSchema, syncTableName);
  const keyCol = resolveSyncedColumn(syncColumns, params.keyField);
  if (!keyCol) {
    await dropShpSyncTempTable(dbSchema, syncTableName);
    return { success: false, error: `key 필드 '${params.keyField}'가 임시 테이블에 없습니다.` };
  }
  let geomCol = resolveSyncedColumn(syncColumns, 'geom') ?? 'geom';
  try {
    const { db } = await import('@/database/db');
    const { sql } = await import('drizzle-orm');
    const gCol = await db.execute(sql.raw(
      `SELECT f_geometry_column::text AS col FROM geometry_columns
       WHERE f_table_schema = '${dbSchema}' AND f_table_name = '${syncTableName}' LIMIT 1`
    ));
    const c = (gCol.rows as Array<{ col: string }>)[0]?.col?.trim();
    if (c) geomCol = c;
  } catch { /* keep geomCol */ }

  const { db } = await import('@/database/db');
  const { sql } = await import('drizzle-orm');
  await db.execute(sql.raw(
    `CREATE INDEX ON ${dbSchema}."${syncTableName}" ("${keyCol}")`
  )).catch(() => {});

  return {
    success: true,
    temp: { dbSchema, syncTableName, keyCol, geomCol },
  };
}

async function fetchGeoJsonByKey(params: {
  schemaTableSql: string;
  geomCol: string;
  keyCol: string;
  keyValue: string;
}): Promise<unknown | null> {
  const { db } = await import('@/database/db');
  const { sql } = await import('drizzle-orm');
  const safeKv = params.keyValue.replace(/'/g, "''");
  const res = await db.execute(sql.raw(
    `SELECT ST_AsGeoJSON(t."${params.geomCol}")::jsonb AS g
     FROM ${params.schemaTableSql} t
     WHERE t."${params.keyCol}"::text = '${safeKv}'
     LIMIT 1`
  ));
  return (res.rows as Array<{ g: unknown }>)[0]?.g ?? null;
}

async function fetchGeoJsonByOgcFid(params: {
  schemaTableSql: string;
  geomCol: string;
  ogcFid: number;
  fidCol?: string;
}): Promise<unknown | null> {
  const { db } = await import('@/database/db');
  const { sql } = await import('drizzle-orm');
  const fidCol = params.fidCol ?? 'ogc_fid';
  const res = await db.execute(sql.raw(
    `SELECT ST_AsGeoJSON(t."${params.geomCol}")::jsonb AS g
     FROM ${params.schemaTableSql} t
     WHERE t."${fidCol}" = ${Math.trunc(params.ogcFid)}
     LIMIT 1`
  ));
  return (res.rows as Array<{ g: unknown }>)[0]?.g ?? null;
}

/**
 * DB 쓰기 직전: 메타 geom은 좌표로 치환.
 * - sync_log_geom(전용 테이블) 우선
 * - __rollback_geom 있으면 그걸 geom으로 사용 (old 롤백)
 * - new 메타는 syncTemp에서 조회
 * - 공간 매칭 메타(__match_*)가 있으면 ogc_fid로 조회 (비유일 key 대응)
 */
async function prepareSyncDataForDbWrite(params: {
  data: Record<string, unknown> | null;
  side: 'old' | 'new';
  keyValue: string;
  syncTemp?: SyncHydrateTemp | null;
  liveFq?: string;
  liveGeomCol?: string;
  liveKeyCol?: string;
  /** sync_log.sl_key — 전용 geometry 테이블 조회용 */
  slKey?: number | null;
}): Promise<{ data: Record<string, unknown> | null; error?: string }> {
  if (!params.data) return { data: null };
  const matchDbFid = readSyncMatchOgcFid(params.data);
  const matchSyncFid = readSyncMatchSyncFid(params.data);
  const out: Record<string, unknown> = { ...params.data };
  const rollback = out.__rollback_geom;
  delete out.__rollback_geom;
  delete out[SYNC_MATCH_OGC_FID];
  delete out[SYNC_MATCH_SYNC_FID];

  if (!isSyncGeomMeta(out.geom)) {
    if (rollback != null && out.geom == null) out.geom = rollback;
    return { data: out };
  }

  if (params.slKey != null && Number.isFinite(params.slKey)) {
    const stored = await fetchSyncLogGeomAsGeoJson(Number(params.slKey), params.side);
    if (stored != null) {
      out.geom = stored;
      return { data: out };
    }
  }

  if (rollback != null) {
    out.geom = rollback;
    return { data: out };
  }

  if (params.side === 'new' && params.syncTemp) {
    const g = matchSyncFid != null
      ? await fetchGeoJsonByOgcFid({
        schemaTableSql: `${params.syncTemp.dbSchema}."${params.syncTemp.syncTableName}"`,
        geomCol: params.syncTemp.geomCol,
        ogcFid: matchSyncFid,
      })
      : await fetchGeoJsonByKey({
        schemaTableSql: `${params.syncTemp.dbSchema}."${params.syncTemp.syncTableName}"`,
        geomCol: params.syncTemp.geomCol,
        keyCol: params.syncTemp.keyCol,
        keyValue: params.keyValue,
      });
    if (g == null) {
      return { data: out, error: `SHP에서 geom을 찾지 못했습니다. (key=${params.keyValue})` };
    }
    out.geom = g;
    return { data: out };
  }

  if (params.side === 'old' && params.liveFq && params.liveGeomCol) {
    const g = matchDbFid != null
      ? await fetchGeoJsonByOgcFid({
        schemaTableSql: params.liveFq,
        geomCol: params.liveGeomCol,
        ogcFid: matchDbFid,
      })
      : (params.liveKeyCol
        ? await fetchGeoJsonByKey({
          schemaTableSql: params.liveFq,
          geomCol: params.liveGeomCol,
          keyCol: params.liveKeyCol,
          keyValue: params.keyValue,
        })
        : null);
    if (g == null) {
      return { data: out, error: `DB에서 geom을 찾지 못했습니다. (key=${params.keyValue})` };
    }
    out.geom = g;
    return { data: out };
  }

  return { data: out, error: 'geom 메타만 있어 좌표를 복원할 수 없습니다.' };
}

/** 상세 미니맵용: old/new geom을 GeoJSON으로 맞춤.
 * JSON에 이미 좌표가 있으면 유지. 메타만 있으면 sync_log_geom → rollback → SHP/DB 순으로 복원. */
async function hydrateSyncLogRowForDetail(params: {
  row: Record<string, unknown>;
  shpPathHint?: string | null;
  dhKey?: number | null;
  sourceSrsOverride?: string | null;
}): Promise<{ row: Record<string, unknown>; error?: string }> {
  const row = { ...params.row };
  const tableName = String(row.sl_table_name ?? '').trim();
  const keyField = String(row.sl_key_field ?? '').trim();
  const keyValue = String(row.sl_key_value ?? '');
  if (!tableName || !keyField) return { row };

  const slKeyRaw = row.sl_key;
  const slKey =
    slKeyRaw != null && Number.isFinite(Number(slKeyRaw)) ? Math.trunc(Number(slKeyRaw)) : null;

  let oldData = (row.sl_old_data && typeof row.sl_old_data === 'object' && !Array.isArray(row.sl_old_data))
    ? { ...(row.sl_old_data as Record<string, unknown>) }
    : null;
  let newData = (row.sl_new_data && typeof row.sl_new_data === 'object' && !Array.isArray(row.sl_new_data))
    ? { ...(row.sl_new_data as Record<string, unknown>) }
    : null;

  // 전용 geometry 테이블 우선 적용
  if (slKey != null) {
    if (oldData && isSyncGeomMeta(oldData.geom)) {
      const g = await fetchSyncLogGeomAsGeoJson(slKey, 'old');
      if (g != null) {
        oldData = { ...oldData, geom: g };
        delete oldData.__rollback_geom;
      }
    }
    if (newData && isSyncGeomMeta(newData.geom)) {
      const g = await fetchSyncLogGeomAsGeoJson(slKey, 'new');
      if (g != null) {
        newData = { ...newData, geom: g };
      }
    }
    row.sl_old_data = oldData;
    row.sl_new_data = newData;
  }

  const needNew = !!(newData && isSyncGeomMeta(newData.geom));
  const needOld = !!(oldData && isSyncGeomMeta(oldData.geom) && oldData.__rollback_geom == null);

  const commitPartial = () => {
    row.sl_old_data = oldData;
    row.sl_new_data = newData;
  };

  const resolveDhKey = (): number | null => {
    if (params.dhKey != null && Number.isFinite(Number(params.dhKey))) {
      return Math.floor(Number(params.dhKey));
    }
    if (row.sl_dh_key != null && Number.isFinite(Number(row.sl_dh_key))) {
      return Math.floor(Number(row.sl_dh_key));
    }
    return null;
  };

  let syncTemp: SyncHydrateTemp | null = null;
  try {
    // 1) old 먼저 — __rollback_geom 또는 live DB. new 실패와 무관하게 반영
    let liveFq: string | undefined;
    let liveGeomCol: string | undefined;
    let liveKeyCol: string | undefined;
    if (needOld) {
      const resolved = await resolveSyncTableWithColumns(tableName);
      if (!('error' in resolved)) {
        liveFq = resolved.fq;
        liveKeyCol = resolved.colMap.get(keyField.toLowerCase()) ?? keyField;
        liveGeomCol = resolved.colMap.get('geom') ?? 'geom';
      }
    }

    let oldError: string | undefined;
    if (oldData) {
      const prepared = await prepareSyncDataForDbWrite({
        data: oldData,
        side: 'old',
        keyValue,
        liveFq,
        liveGeomCol,
        liveKeyCol,
        slKey,
      });
      if (prepared.error && isSyncGeomMeta(oldData.geom) && oldData.__rollback_geom == null) {
        oldError = prepared.error;
      } else {
        oldData = prepared.data;
        if (oldData) delete oldData.__rollback_geom;
      }
    }
    commitPartial();

    // 2) new — 단건 GeoJSON 추출 우선, 실패 시 임시 테이블 import fallback
    let newError: string | undefined;
    if (needNew) {
      const shpPath = await resolveShpPathForSync({
        dhKey: resolveDhKey(),
        tableName,
        shpPathHint: params.shpPathHint,
      });
      if (!shpPath) {
        newError = 'SHP 경로를 찾을 수 없어 지도(신규) geom을 불러오지 못했습니다.';
      } else {
        const metaSrs = syncGeomMetaSrs(newData?.geom);
        const srsOverride = params.sourceSrsOverride || metaSrs || undefined;
        const matchSyncFid = readSyncMatchSyncFid(newData);
        // 공간 매칭 key_value(이름#번호)는 SHP 속성 lookup에 쓸 수 없음 → syncTemp/ogc_fid 경로
        const direct = matchSyncFid != null
          ? { success: false as const, error: 'spatial_match_skip_direct' }
          : await fetchShpFeatureGeoJsonByKey({
            pathOrResult: shpPath,
            keyField,
            keyValue,
            sourceSrsOverride: srsOverride,
          });
        if (direct.success) {
          newData = { ...(newData as Record<string, unknown>), geom: direct.geometry };
          delete (newData as Record<string, unknown>).__rollback_geom;
        } else {
          const imported = await importShpToSyncTempForHydrate({
            pathOrResult: shpPath,
            tableName,
            keyField,
            sourceSrsOverride: srsOverride,
          });
          if (!imported.success) {
            newError = imported.error || direct.error;
          } else {
            syncTemp = imported.temp;
            const prepared = await prepareSyncDataForDbWrite({
              data: newData,
              side: 'new',
              keyValue,
              syncTemp,
              slKey,
            });
            if (prepared.error) {
              newError = prepared.error;
            } else {
              newData = prepared.data;
              if (newData) delete newData.__rollback_geom;
            }
          }
        }
      }
    } else if (newData) {
      const prepared = await prepareSyncDataForDbWrite({
        data: newData,
        side: 'new',
        keyValue,
        syncTemp: null,
        slKey,
      });
      if (prepared.error) {
        newError = prepared.error;
      } else {
        newData = prepared.data;
        if (newData) delete newData.__rollback_geom;
      }
    }
    commitPartial();

    const error = newError ?? oldError;
    return error ? { row, error } : { row };
  } finally {
    if (syncTemp) {
      await dropShpSyncTempTable(syncTemp.dbSchema, syncTemp.syncTableName);
    }
  }
}

/** 정합성 비교 단계별 소요시간 계측 (서버 콘솔 `[compareShpWithTable]` 로그) */
function createCompareTiming(tableName: string) {
  const startedAt = Date.now();
  let lastAt = startedAt;
  const stages: Record<string, number> = {};
  const log = (payload: Record<string, unknown>) => {
    console.log('[compareShpWithTable]', JSON.stringify({ tableName, ...payload }));
  };
  return {
    /** 긴 작업 직전 — 멈춘 것처럼 보일 때 “어디를 대기 중인지” 확인용 */
    enter(stage: string, extra?: Record<string, unknown>) {
      log({ event: 'enter', stage, elapsedMs: Date.now() - startedAt, ...extra });
    },
    mark(stage: string) {
      const now = Date.now();
      stages[stage] = (stages[stage] ?? 0) + (now - lastAt);
      lastAt = now;
      log({ event: 'done', stage, ms: stages[stage], elapsedMs: now - startedAt });
    },
    /** 조기 return·성공·실패 공통. success/error/건수 등 부가 정보 포함 */
    flush(extra?: Record<string, unknown>) {
      const totalMs = Date.now() - startedAt;
      log({ event: 'finish', totalMs, stages, ...extra });
    },
  };
}

/**
 * SHP를 임시 테이블로 import 후 기존 테이블과 key 기준 diff 비교.
 * 비교 결과를 sync_log에 미결(operation=NULL)로 저장한 뒤 임시 테이블 삭제.
 * import 시도 이후에는 성공·실패·예외와 무관하게 finally에서 임시 테이블을 DROP한다.
 */
async function compareShpWithTableImpl(params: {
  pathOrResult: string;
  sourceSrsOverride?: string;
  /** 있으면 이 상세 이력의 kept만 «유지 인정». 없으면 kept 무시(이전 업로드 유지가 새 비교를 가리지 않음). */
  dhKey?: number;
  /**
   * 누적 모드: DB에만 있는 키(지난 연도 행 등)를 삭제 후보·sync_log remove로 올리지 않는다.
   * 기존 레이어 업로드 기본 동작은 false(삭제 후보 포함).
   */
  accumulate?: boolean;
}): Promise<CompareResult> {
  const empty: CompareResult = { success: false, appendCount: 0, conflictCount: 0, removeCount: 0, unchangedCount: 0, conflicts: [], removes: [] };
  const pathOrResult = params?.pathOrResult?.trim();
  if (!pathOrResult) return { ...empty, error: 'pathOrResult가 필요합니다.' };
  const accumulate = params.accumulate === true;
  const scopeDhKey =
    params.dhKey != null && Number.isFinite(Number(params.dhKey)) && Number(params.dhKey) > 0
      ? Math.trunc(Number(params.dhKey))
      : null;

  const absolutePath = path.join(getGgnrDataDir(), pathOrResult.replace(/\//g, path.sep));
  const basename = path.basename(pathOrResult, '.shp');
  const tableName = shpTableNameFromRelPath(pathOrResult);
  const syncTableName = `_sync_${tableName}`;
  const timing = createCompareTiming(tableName);

  try {
    await fs.stat(absolutePath);
  } catch {
    timing.flush({ success: false, error: 'file_not_found' });
    return { ...empty, error: 'SHP 파일을 찾을 수 없습니다.' };
  }

  const keyField = getKeyFieldName(tableName);
  if (!keyField) {
    timing.flush({ success: false, error: 'no_key_field' });
    return { ...empty, error: `key 필드가 설정되어 있지 않습니다. 레이어 속성정보에서 key를 설정하세요. (${tableName})` };
  }

  const dbSchema = await resolveDefineTableSchema(tableName);

  const dir = path.dirname(absolutePath);
  const resolvedSrs = await resolveShpSrs(
    dir,
    basename,
    params.sourceSrsOverride
  );
  const sourceSrs = resolvedSrs.sourceSrs;
  const targetSrs = shpTargetSrsForTable(tableName, resolvedSrs.targetSrs);
  const sourceSrsError = resolvedSrs.sourceSrsError;
  const srsArgs = ogrSrsTransformArgs(sourceSrs, targetSrs);
  const emptySyncBundle = isShpBundleEmptyOrUnreadable(dir, basename);
  if (!emptySyncBundle && !srsArgs) {
    timing.flush({ success: false, error: 'source_srs_unknown' });
    return { ...empty, error: sourceSrsError ?? SOURCE_SRS_UNKNOWN_KO };
  }
  const dbfEncoding = resolveShapefileDbfEncoding(dir, basename);

  const dbCfg = getDbConfig();
  const pgConnection = `PG:host=${dbCfg.host} port=${dbCfg.port} dbname=${dbCfg.database} user=${dbCfg.user} password=${dbCfg.password}`;
  timing.mark('resolve');

  let syncImportAttempted = false;
  let flushed = false;
  const matchTableName = `_sync_match_${tableName}`;
  let useSpatialMatch = false;
  try {
    await dropShpSyncTempTable(dbSchema, syncTableName);
    await dropShpSyncTempTable(dbSchema, matchTableName);
    timing.mark('dropTemp');

    if (emptySyncBundle) {
      // 0바이트 SHP: 빈 sync로 비교 계속 → DB 기존 행은 전부 삭제 후보
      try {
        await createEmptySyncTempFromLayer(dbSchema, tableName, syncTableName);
      } catch (e: unknown) {
        const msg = e instanceof Error ? e.message : String(e);
        timing.flush({ success: false, error: 'empty_shp_sync_create_failed' });
        flushed = true;
        return { ...empty, error: `빈 SHP 임시 테이블 생성 실패: ${msg}` };
      }
      syncImportAttempted = true;
      timing.mark('ogr2ogrImport');
    } else if (!srsArgs) {
      timing.flush({ success: false, error: 'source_srs_unknown' });
      flushed = true;
      return { ...empty, error: sourceSrsError ?? SOURCE_SRS_UNKNOWN_KO };
    } else {
      const columnTypesLco = buildNumericColumnTypesLco(dir, basename);
      const prepared = await prepareShpWithValidDbfFieldNames(absolutePath);
      let importResult: { code: number; stderr: string };
      try {
        importResult = await runOgr2ogr([
          '-f', 'PostgreSQL', pgConnection, prepared.shpPath,
          '-oo', `ENCODING=${dbfEncoding}`,
          '-nlt', 'PROMOTE_TO_MULTI',
          '-nln', `${dbSchema}.${syncTableName}`,
          ...srsArgs,
          '-lco', 'GEOMETRY_NAME=geom',
          // 깨진 Real(24.15) 등 → 폭 제거 + 자릿수 없는 NUMERIC (본 업로드와 동일)
          ...ogrBrokenNumericFieldArgs(columnTypesLco),
          '-overwrite',
        ]);
      } finally {
        await prepared.cleanup();
      }
      syncImportAttempted = true;
      timing.mark('ogr2ogrImport');

      if (importResult.code !== 0) {
        timing.flush({ success: false, error: 'ogr2ogr_import_failed' });
        flushed = true;
        const stderr = importResult.stderr ?? '';
        const noSourceCrs =
          /no coordinate system|Use -s_srs|Can't transform coordinates/i.test(stderr);
        return {
          ...empty,
          error: noSourceCrs
            ? (sourceSrsError ?? SOURCE_SRS_UNKNOWN_KO)
            : `임시 테이블 import 실패: ${stderr}`,
        };
      }
    }

    const { db } = await import('@/database/db');
    const { sql } = await import('drizzle-orm');

    const [dbColumns, syncColumns] = await Promise.all([
      fetchInfoSchemaColumns(dbSchema, tableName),
      fetchInfoSchemaColumns(dbSchema, syncTableName),
    ]);
    const columns = dbColumns.filter((c) => c !== 'geom');

    const resolvedKeyDb = resolveSyncedColumn(dbColumns, keyField);
    const resolvedKeySync = resolveSyncedColumn(syncColumns, keyField);
    if (!resolvedKeyDb || !resolvedKeySync) {
      timing.flush({ success: false, error: 'key_column_missing' });
      flushed = true;
      return { ...empty, error: `key 필드 '${keyField}'가 테이블에 존재하지 않습니다.` };
    }

    /**
     * 소규모 공공시설 + 누적 모드: define 키(관리번호) 대신
     * 시설명|안전점검일(연도) 표현식으로 비교 (물리 키 컬럼 추가 없음).
     */
    /** 예전 시설명|연도 누적 키는 폐기 — 키는 시설명 */
    const useSpfAccumKey = false;
    if (useSpfAccumKey) {
      const hasNameSync = syncColumns.some((c) => c.toLowerCase() === 'sisul_name');
      const hasSurvSync = syncColumns.some((c) => c.toLowerCase() === 'surv_date');
      const hasNameDb = dbColumns.some((c) => c.toLowerCase() === 'sisul_name');
      const hasSurvDb = dbColumns.some((c) => c.toLowerCase() === 'surv_date');
      if (!hasNameSync || !hasSurvSync || !hasNameDb || !hasSurvDb) {
        timing.flush({ success: false, error: 'spf_accum_key_cols_missing' });
        flushed = true;
        return {
          ...empty,
          error:
            '소규모 공공시설 누적 비교에는 시설명(sisul_name)·안전점검일(surv_date) 컬럼이 필요합니다.',
        };
      }
    }

    // sync_log.sl_key_value NOT NULL — 키 값이 비어 있으면 비교·저장 전에 막는다.
    const nullKeySyncSql = useSpfAccumKey
      ? `SELECT count(*)::int AS cnt FROM ${dbSchema}."${syncTableName}" t
         WHERE ${spfAccumKeySql('t')} IS NULL`
      : `SELECT count(*)::int AS cnt FROM ${dbSchema}."${syncTableName}"
         WHERE "${resolvedKeySync}" IS NULL OR btrim("${resolvedKeySync}"::text) = ''`;
    const nullKeyDbSql = useSpfAccumKey
      ? `SELECT count(*)::int AS cnt FROM ${dbSchema}."${tableName}" e
         WHERE ${spfAccumKeySql('e')} IS NULL`
      : `SELECT count(*)::int AS cnt FROM ${dbSchema}."${tableName}"
         WHERE "${resolvedKeyDb}" IS NULL OR btrim("${resolvedKeyDb}"::text) = ''`;
    const [nullKeySyncRes, nullKeyDbRes] = await Promise.all([
      db.execute(sql.raw(nullKeySyncSql)),
      db.execute(sql.raw(nullKeyDbSql)),
    ]);
    const nullKeySyncCnt = (nullKeySyncRes.rows as Array<{ cnt: number }>)[0]?.cnt ?? 0;
    const nullKeyDbCnt = (nullKeyDbRes.rows as Array<{ cnt: number }>)[0]?.cnt ?? 0;
    if (nullKeySyncCnt > 0 || nullKeyDbCnt > 0) {
      const parts: string[] = [];
      if (nullKeySyncCnt > 0) parts.push(`SHP ${nullKeySyncCnt}건`);
      if (nullKeyDbCnt > 0) parts.push(`DB ${nullKeyDbCnt}건`);
      const keyLabel = useSpfAccumKey
        ? '시설명|안전점검일(연도)'
        : resolvedKeyDb;
      timing.flush({ success: false, error: 'null_key_value' });
      flushed = true;
      return {
        ...empty,
        error: `key '${keyLabel}'에 빈 값이 있습니다 (${parts.join(', ')}). 키로 쓸 수 없는 행이 있어 정합성 검증을 중단합니다.`,
      };
    }

    /** 소규모 공공시설: 파일 안 같은 시설명은 점검일이 가장 늦은 1건만 남기고, 다른 유형 테이블과 겹치는 시설명은 막는다 */
    if (isSpfAccumTable(tableName)) {
      await db.execute(sql.raw(
        `DELETE FROM ${dbSchema}."${syncTableName}" t
         USING (
           SELECT s.ctid AS cid,
                  row_number() OVER (
                    PARTITION BY btrim(s."${resolvedKeySync}"::text)
                    ORDER BY ${spfSurvNumSql('s')} DESC NULLS LAST, s.ctid DESC
                  ) AS rn
           FROM ${dbSchema}."${syncTableName}" s
         ) d
         WHERE t.ctid = d.cid AND d.rn > 1`
      ));
      const otherDupNames: string[] = [];
      for (const other of SPF_TYPE_TABLES) {
        if (other.table === tableName) continue;
        const dupRes = await db.execute(sql.raw(
          `SELECT btrim(t."${resolvedKeySync}"::text) AS n
           FROM ${dbSchema}."${syncTableName}" t
           JOIN ${dbSchema}."${other.table}" o ON btrim(o.sisul_name::text) = btrim(t."${resolvedKeySync}"::text)
           LIMIT 5`
        )).catch(() => null);
        for (const r of (dupRes?.rows ?? []) as Array<{ n: string }>) otherDupNames.push(`${r.n}(${other.kor})`);
      }
      if (otherDupNames.length > 0) {
        timing.flush({ success: false, error: 'spf_name_duplicate_other_table' });
        flushed = true;
        return {
          ...empty,
          error: `시설명이 다른 시설 유형 테이블에도 있어 업로드할 수 없습니다: ${otherDupNames.slice(0, 5).join(', ')}`,
        };
      }
    }

    await db.execute(sql.raw(
      `CREATE INDEX ON ${dbSchema}."${syncTableName}" ("${resolvedKeySync}")`
    )).catch(() => {});

    let geometryDb: string | null = null;
    try {
      const gCol = await db.execute(sql.raw(
        `SELECT f_geometry_column::text AS col FROM geometry_columns
         WHERE f_table_schema = '${dbSchema}' AND f_table_name = '${tableName}' LIMIT 1`
      ));
      const c = (gCol.rows as Array<{ col: string }>)[0]?.col;
      if (c?.trim()) geometryDb = c.trim();
    } catch {
      geometryDb = null;
    }
    if (!geometryDb && dbColumns.includes('geom')) geometryDb = 'geom';

    const geometrySync = geometryDb ? resolveSyncedColumn(syncColumns, geometryDb) : null;
    const geomPair: SyncColPair | null =
      geometryDb && geometrySync ? { db: geometryDb, sync: geometrySync } : null;

    const colPairs = buildSyncColPairs(dbColumns, syncColumns);
    // ogc_fid는 key일 때만 조인에 쓰고, 속성 변경 비교·sync_log 속성에는 넣지 않는다(재import 시 번호가 달라도 속성 충돌로 보지 않음)
    const attrComparePairs = colPairs.filter(
      (p) =>
        p.db !== resolvedKeyDb
        && (!geometryDb || p.db !== geometryDb)
        && p.db.toLowerCase() !== 'ogc_fid',
    );
    const attrDbNames = attrComparePairs.map((p) => p.db);

    const attrClause =
      attrComparePairs.length > 0
        ? attrComparePairs
          .map((p) => `t."${p.sync}" IS DISTINCT FROM e."${p.db}"`)
          .join(' OR ')
        : 'FALSE';

    const geomClause = geomPair
      ? `(
  (e."${geomPair.db}" IS NULL) IS DISTINCT FROM (t."${geomPair.sync}" IS NULL)
  OR (
    e."${geomPair.db}" IS NOT NULL AND t."${geomPair.sync}" IS NOT NULL
    AND NOT ST_Equals(
      ${geomCompareSnapSql(`e."${geomPair.db}"`)},
      ${geomCompareSnapSql(`t."${geomPair.sync}"`)}
    )
  )
)`
      : 'FALSE';

    /** 소규모 공공시설: 점검일이 더 늦은 업로드만 갱신 대상 (같거나 이르거나 비어 있으면 현재 값 유지) */
    const spfFacilityTable = isSpfAccumTable(tableName);
    const whereClause = spfFacilityTable
      ? `((${attrClause}) OR (${geomClause})) AND ${spfNewerSurvSql('t', 'e')}`
      : `(${attrClause}) OR (${geomClause})`;
    const unchangedWhere = spfFacilityTable
      ? `NOT (${whereClause})`
      : `NOT ((${attrClause}) OR (${geomClause}))`;

    const fidDb = resolveSyncedColumn(dbColumns, 'ogc_fid');
    const fidSync = resolveSyncedColumn(syncColumns, 'ogc_fid');

    const [dupDbRes, dupSyncRes] = await Promise.all([
      db.execute(sql.raw(
        useSpfAccumKey
          ? `SELECT EXISTS (
               SELECT 1 FROM ${dbSchema}."${tableName}" e
               WHERE ${spfAccumKeySql('e')} IS NOT NULL
               GROUP BY ${spfAccumKeySql('e')} HAVING count(*) > 1
             ) AS d`
          : `SELECT EXISTS (
               SELECT 1 FROM ${dbSchema}."${tableName}"
               GROUP BY "${resolvedKeyDb}"::text HAVING count(*) > 1
             ) AS d`
      )),
      db.execute(sql.raw(
        useSpfAccumKey
          ? `SELECT EXISTS (
               SELECT 1 FROM ${dbSchema}."${syncTableName}" t
               WHERE ${spfAccumKeySql('t')} IS NOT NULL
               GROUP BY ${spfAccumKeySql('t')} HAVING count(*) > 1
             ) AS d`
          : `SELECT EXISTS (
               SELECT 1 FROM ${dbSchema}."${syncTableName}"
               GROUP BY "${resolvedKeySync}"::text HAVING count(*) > 1
             ) AS d`
      )),
    ]);
    const keyHasDup =
      (dupDbRes.rows as Array<{ d: boolean | string }>)[0]?.d === true
      || (dupDbRes.rows as Array<{ d: boolean | string }>)[0]?.d === 't'
      || (dupSyncRes.rows as Array<{ d: boolean | string }>)[0]?.d === true
      || (dupSyncRes.rows as Array<{ d: boolean | string }>)[0]?.d === 't';

    const matchFq = `${dbSchema}."${matchTableName}"`;
    if (keyHasDup) {
      if (!geomPair) {
        timing.flush({ success: false, error: 'duplicate_key_no_geom' });
        flushed = true;
        return {
          ...empty,
          error: `key 필드 '${resolvedKeyDb}' 값이 중복인데 geom이 없어 공간 매칭을 할 수 없습니다. 유일 key를 설정하세요.`,
        };
      }
      if (!fidDb || !fidSync) {
        timing.flush({ success: false, error: 'duplicate_key_no_ogc_fid' });
        flushed = true;
        return {
          ...empty,
          error: `key 필드 '${resolvedKeyDb}' 값이 중복입니다. 공간 매칭에는 ogc_fid가 필요합니다.`,
        };
      }
      const built = await buildSpatialKeyMatchTable({
        dbSchema,
        matchTable: matchTableName,
        tableName,
        syncTableName,
        keyDb: resolvedKeyDb,
        keySync: resolvedKeySync,
        geomDb: geomPair.db,
        geomSync: geomPair.sync,
        fidDb,
        fidSync,
      });
      if (!built.success) {
        timing.flush({ success: false, error: 'spatial_match_failed' });
        flushed = true;
        return { ...empty, error: built.error };
      }
      useSpatialMatch = true;
    }

    const joinOnKey = useSpfAccumKey
      ? `${spfAccumKeySql('t')} = ${spfAccumKeySql('e')}`
      : `t."${resolvedKeySync}" = e."${resolvedKeyDb}"`;

    // 추가속성 매핑이 있으면 키(또는 공간매칭) 일치 전 행 extra를 SHP 기준으로 일괄 갱신
    await bulkRefreshExtraFromSyncTemp({
      tableName,
      dbSchema,
      liveTable: tableName,
      syncTable: syncTableName,
      keyDb: resolvedKeyDb,
      keySync: resolvedKeySync,
      syncColumns,
      liveHasExtra: dbColumns.some((c) => c.toLowerCase() === 'extra'),
      useSpatialMatch,
      matchFq,
      fidDb,
      fidSync,
    });
    timing.mark('extraBulkRefresh');

    // 공간 매칭: pair 테이블 기준 1:1. 유일 key: 기존 key 조인(또는 누적 시설명|연도).
    const conflictFrom = useSpatialMatch
      ? `FROM ${matchFq} p
         JOIN ${dbSchema}."${syncTableName}" t ON t."${fidSync}" = p.sync_fid
         JOIN ${dbSchema}."${tableName}" e ON e."${fidDb}" = p.db_fid`
      : `FROM ${dbSchema}."${syncTableName}" t
         JOIN ${dbSchema}."${tableName}" e ON ${joinOnKey}`;
    const appendFrom = useSpatialMatch
      ? `FROM ${dbSchema}."${syncTableName}" t
         WHERE NOT EXISTS (
           SELECT 1 FROM ${matchFq} p WHERE p.sync_fid = t."${fidSync}"
         )`
      : useSpfAccumKey
        ? `FROM ${dbSchema}."${syncTableName}" t
           WHERE NOT EXISTS (
             SELECT 1 FROM ${dbSchema}."${tableName}" e
             WHERE ${spfAccumKeySql('e')} = ${spfAccumKeySql('t')}
               AND ${spfAccumKeySql('t')} IS NOT NULL
           )`
        : `FROM ${dbSchema}."${syncTableName}" t
         LEFT JOIN ${dbSchema}."${tableName}" e ON ${joinOnKey}
         WHERE e."${resolvedKeyDb}" IS NULL`;
    const removeFrom = useSpatialMatch
      ? `FROM ${dbSchema}."${tableName}" e
         WHERE NOT EXISTS (
           SELECT 1 FROM ${matchFq} p WHERE p.db_fid = e."${fidDb}"
         )`
      : useSpfAccumKey
        ? `FROM ${dbSchema}."${tableName}" e
           WHERE NOT EXISTS (
             SELECT 1 FROM ${dbSchema}."${syncTableName}" t
             WHERE ${spfAccumKeySql('t')} = ${spfAccumKeySql('e')}
               AND ${spfAccumKeySql('e')} IS NOT NULL
           )`
        : `FROM ${dbSchema}."${tableName}" e
         LEFT JOIN ${dbSchema}."${syncTableName}" t ON ${joinOnKey}
         WHERE t."${resolvedKeySync}" IS NULL`;

    const keyValConflictSql = useSpatialMatch
      ? `(p.key_val || '#' || p.db_fid::text)`
      : useSpfAccumKey
        ? `${spfAccumKeySql('t')}::text`
        : `t."${resolvedKeySync}"::text`;
    const keyValAppendSql = useSpatialMatch
      ? `(t."${resolvedKeySync}"::text || '#s' || t."${fidSync}"::text)`
      : useSpfAccumKey
        ? `${spfAccumKeySql('t')}::text`
        : `t."${resolvedKeySync}"::text`;
    const keyValRemoveSql = useSpatialMatch
      ? `(e."${resolvedKeyDb}"::text || '#' || e."${fidDb}"::text)`
      : useSpfAccumKey
        ? `${spfAccumKeySql('e')}::text`
        : `e."${resolvedKeyDb}"::text`;

    const tExtra = useSpatialMatch
      ? `jsonb_build_object('${SYNC_MATCH_SYNC_FID}', t."${fidSync}")`
      : null;
    const eExtra = useSpatialMatch
      ? `jsonb_build_object('${SYNC_MATCH_OGC_FID}', e."${fidDb}")`
      : null;

    // geom은 JSON에 GeoJSON 통째 저장. layer는 sync_log_geom에도 병행 적재(공간 조인·폴백).
    const storeFullGeom = shouldStoreFullHistoryGeom(dbSchema);
    const tRowJson = syncLogRowJsonSqlFromPairs('t', attrComparePairs, geomPair, {
      sourceSrs,
      extraJsonbSql: tExtra,
    });
    const eRowJson = syncLogRowJsonSqlFromPairs('e', attrComparePairs, geomPair, {
      sourceSrs,
      extraJsonbSql: eExtra,
    });

    // 유지 인정은 이번 상세 이력(dhKey) 범위만. 테이블 전역 kept는 새 업로드 비교를 막지 않음.
    let hasKept = false;
    if (scopeDhKey != null) {
      try {
        const keptRes = await db.execute(sql.raw(
          `SELECT 1 AS ok FROM sync_log WHERE sl_table_name = '${tableName}'
           AND sl_dh_key = ${scopeDhKey}
           AND sl_operation = 'kept' AND sl_rolled_back = false
           AND sl_applied_at IS NOT NULL LIMIT 1`
        ));
        hasKept = (keptRes.rows as Array<{ ok: number }>).length > 0;
      } catch {
        hasKept = false;
      }
    }
    timing.mark('prepare');

    const keptAttrMatchT = `${syncLogJsonAttrHashSql('sl.sl_new_data', attrDbNames)} = ${syncAttrHashSql('t', attrComparePairs, true)}`;
    const keptAttrMatchE = `${syncLogJsonAttrHashSql('sl.sl_old_data', attrDbNames)} = ${syncAttrHashSql('e', attrComparePairs, false)}`;
    const keptGeomMatchT = syncKeptGeomMatchSql('sl.sl_new_data', 't', geomPair);
    const keptGeomMatchE = syncKeptGeomMatchSql('sl.sl_old_data', 'e', geomPair);
    const keptDhScope = scopeDhKey != null ? `AND sl.sl_dh_key = ${scopeDhKey}` : 'AND FALSE';

    const keptKeyConflictExpr = useSpatialMatch
      ? `sl.sl_key_value = (p.key_val || '#' || p.db_fid::text)`
      : `sl.sl_key_value = t."${resolvedKeySync}"::text`;
    const keptKeyAppendExpr = useSpatialMatch
      ? `sl.sl_key_value = (t."${resolvedKeySync}"::text || '#s' || t."${fidSync}"::text)`
      : `sl.sl_key_value = t."${resolvedKeySync}"::text`;
    const keptKeyRemoveExpr = useSpatialMatch
      ? `sl.sl_key_value = (e."${resolvedKeyDb}"::text || '#' || e."${fidDb}"::text)`
      : `sl.sl_key_value = e."${resolvedKeyDb}"::text`;

    const keptMatchClause = hasKept
      ? `EXISTS (
      SELECT 1 FROM sync_log sl
      WHERE sl.sl_table_name = '${tableName}'
        AND ${keptKeyConflictExpr}
        AND sl.sl_operation = 'kept'
        AND sl.sl_rolled_back = false
        AND sl.sl_applied_at IS NOT NULL
        ${keptDhScope}
        AND ${keptAttrMatchT}
        AND ${keptGeomMatchT}
    )`
      : 'FALSE';

    const keptAppendMatchClause = hasKept
      ? `EXISTS (
      SELECT 1 FROM sync_log sl
      WHERE sl.sl_table_name = '${tableName}'
        AND ${keptKeyAppendExpr}
        AND sl.sl_operation = 'kept'
        AND sl.sl_rolled_back = false
        AND sl.sl_applied_at IS NOT NULL
        ${keptDhScope}
        AND sl.sl_old_data IS NULL
        AND ${keptAttrMatchT}
        AND ${keptGeomMatchT}
    )`
      : 'FALSE';

    const keptRemoveMatchClause = hasKept
      ? `EXISTS (
      SELECT 1 FROM sync_log sl
      WHERE sl.sl_table_name = '${tableName}'
        AND ${keptKeyRemoveExpr}
        AND sl.sl_operation = 'kept'
        AND sl.sl_rolled_back = false
        AND sl.sl_applied_at IS NOT NULL
        ${keptDhScope}
        AND sl.sl_new_data IS NULL
        AND ${keptAttrMatchE}
        AND ${keptGeomMatchE}
    )`
      : 'FALSE';

    const [appendRes, conflictRes, removeRes, unchangedRes] = await Promise.all([
      db.execute(sql.raw(
        `SELECT count(*)::int AS cnt ${appendFrom} AND NOT (${keptAppendMatchClause})`
      )),
      db.execute(sql.raw(
        `SELECT count(*)::int AS cnt ${conflictFrom}
         WHERE (${whereClause}) AND NOT (${keptMatchClause})`
      )),
      db.execute(sql.raw(
        `SELECT count(*)::int AS cnt ${removeFrom} AND NOT (${keptRemoveMatchClause})`
      )),
      db.execute(sql.raw(
        useSpatialMatch
          ? `SELECT count(*)::int AS cnt ${conflictFrom}
             WHERE (${unchangedWhere}) OR ((${whereClause}) AND (${keptMatchClause}))`
          : `SELECT count(*)::int AS cnt FROM ${dbSchema}."${syncTableName}" t
             JOIN ${dbSchema}."${tableName}" e ON ${joinOnKey}
             WHERE (${unchangedWhere}) OR ((${whereClause}) AND (${keptMatchClause}))`
      )),
    ]);
    timing.mark('counts');

    const appendCount = (appendRes.rows as Array<{ cnt: number }>)[0]?.cnt ?? 0;
    const conflictCount = (conflictRes.rows as Array<{ cnt: number }>)[0]?.cnt ?? 0;
    /** 누적 모드에서는 SHP에 없는 DB 행(과거 연도)을 삭제 후보로 취급하지 않는다. */
    const removeCount = accumulate || spfFacilityTable ? 0 : ((removeRes.rows as Array<{ cnt: number }>)[0]?.cnt ?? 0);
    const unchangedCount = (unchangedRes.rows as Array<{ cnt: number }>)[0]?.cnt ?? 0;

    let conflicts: SyncConflictRow[] = [];
    if (conflictCount > 0) {
      const selectCols = attrComparePairs.flatMap((p) => [
        `e."${p.db}" AS "db_${p.db}"`, `t."${p.sync}" AS "shp_${p.db}"`,
      ]).join(', ');
      const geomSelect = geomPair ? `, (${geomClause}) AS _geom_mismatch` : '';
      const geomPairSelect = geomPair
        ? `, e."${geomPair.db}" AS "db_${geomPair.db}", t."${geomPair.sync}" AS "shp_${geomPair.db}"`
        : '';
      const conflictRows = await db.execute(sql.raw(
        `SELECT ${keyValConflictSql} AS key_val${selectCols ? `, ${selectCols}` : ''}${geomPairSelect}${geomSelect}
         ${conflictFrom}
         WHERE (${whereClause}) AND NOT (${keptMatchClause})
         LIMIT 500`
      ));
      conflicts = (conflictRows.rows as Array<Record<string, unknown>>).map((r) => {
        const key = String(r.key_val ?? '');
        const dbValues: Record<string, unknown> = {};
        const shpValues: Record<string, unknown> = {};
        const diffFields: string[] = [];
        for (const p of attrComparePairs) {
          const dbVal = r[`db_${p.db}`];
          const shpVal = r[`shp_${p.db}`];
          dbValues[p.db] = dbVal;
          shpValues[p.db] = shpVal;
          if (JSON.stringify(dbVal) !== JSON.stringify(shpVal)) {
            diffFields.push(p.db);
          }
        }
        if (geomPair) {
          const gm = r._geom_mismatch;
          if (gm === true || gm === 't') {
            diffFields.push(geomPair.db);
            dbValues[geomPair.db] = r[`db_${geomPair.db}`];
            shpValues[geomPair.db] = r[`shp_${geomPair.db}`];
          }
        }
        return { key, diffFields, dbValues, shpValues };
      });
    }
    timing.mark('conflictFetch');

    let removes: SyncRemoveRow[] = [];
    if (removeCount > 0) {
      const removeCols = columns.map((c) => `e."${c}"`).join(', ');
      const removeRows = await db.execute(sql.raw(
        `SELECT ${removeCols} ${removeFrom} AND NOT (${keptRemoveMatchClause})
         LIMIT 500`
      ));
      removes = (removeRows.rows as Array<Record<string, unknown>>).map((r) => ({
        key: String(r[resolvedKeyDb] ?? ''),
        values: Object.fromEntries(columns.map((c) => [c, r[c]])),
      }));
    }
    timing.mark('removeFetch');

    // --- sync_log에 미결(operation=NULL) 상태로 저장 ---
    // 재비교 시 달라진·사라진 미결은 삭제하고, 내용이 동일하면 재삽입하지 않는다.
    // 변경 없는 후보까지 통째로 지운 뒤 재삽입하면 sync_log가 무의미하게 계속 불어난다.

    // append: old=NULL, new=SHP (단, 이미 "유지"로 검토 끝난 동일 SHP 값은 재등록하지 않음)
    // 미결 중복 판정은 JSONB 통째 비교 대신 content_hash(md5 of jsonb::text) 사용 — 저장 값은 그대로.
    const newHash = syncLogJsonbContentHashSql('new_data');
    const oldHash = syncLogJsonbContentHashSql('old_data');
    const slNewHash = syncLogJsonbContentHashSql('sl.sl_new_data');
    const slOldHash = syncLogJsonbContentHashSql('sl.sl_old_data');
    const sl2NewHash = syncLogJsonbContentHashSql('sl2.sl_new_data');
    const sl2OldHash = syncLogJsonbContentHashSql('sl2.sl_old_data');

    if (appendCount > 0) {
      await db.execute(sql.raw(
        `WITH candidate_rows AS (
           SELECT ${keyValAppendSql} AS key_val, (${tRowJson}) AS new_data
           ${appendFrom} AND NOT (${keptAppendMatchClause})
         ),
         candidates AS (
           SELECT key_val, new_data, ${newHash} AS content_hash
           FROM candidate_rows
         ),
         deleted AS (
           DELETE FROM sync_log sl
           WHERE sl.sl_table_name = '${tableName}'
             AND sl.sl_operation IS NULL
             AND sl.sl_old_data IS NULL
             AND (
               NOT EXISTS (SELECT 1 FROM candidates c WHERE c.key_val = sl.sl_key_value)
               OR EXISTS (
                 SELECT 1 FROM candidates c
                 WHERE c.key_val = sl.sl_key_value
                   AND c.content_hash IS DISTINCT FROM ${slNewHash}
               )
             )
           RETURNING 1
         )
         INSERT INTO sync_log (sl_table_name, sl_key_field, sl_key_value, sl_old_data, sl_new_data)
         SELECT '${tableName}', '${resolvedKeyDb}', c.key_val, NULL, c.new_data
         FROM candidates c
         WHERE NOT EXISTS (
           SELECT 1 FROM sync_log sl2
           WHERE sl2.sl_table_name = '${tableName}' AND sl2.sl_operation IS NULL
             AND sl2.sl_old_data IS NULL AND sl2.sl_key_value = c.key_val
             AND ${sl2NewHash} = c.content_hash
         )`
      ));
    } else {
      // 이번 회차에 append 후보가 하나도 없으면, 이전 append 미결 건들은 전부 해소된 것이므로 삭제한다.
      await db.execute(sql.raw(
        `DELETE FROM sync_log
         WHERE sl_table_name = '${tableName}' AND sl_operation IS NULL
           AND sl_old_data IS NULL`
      ));
    }

    if (conflictCount > 0) {
      await db.execute(sql.raw(
        `WITH candidate_rows AS (
           SELECT ${keyValConflictSql} AS key_val, (${eRowJson}) AS old_data, (${tRowJson}) AS new_data
           ${conflictFrom}
           WHERE (${whereClause}) AND NOT (${keptMatchClause})
         ),
         candidates AS (
           SELECT key_val, old_data, new_data,
             ${oldHash} AS old_content_hash,
             ${newHash} AS new_content_hash
           FROM candidate_rows
         ),
         deleted AS (
           DELETE FROM sync_log sl
           WHERE sl.sl_table_name = '${tableName}'
             AND sl.sl_operation IS NULL
             AND sl.sl_old_data IS NOT NULL AND sl.sl_new_data IS NOT NULL
             AND (
               NOT EXISTS (SELECT 1 FROM candidates c WHERE c.key_val = sl.sl_key_value)
               OR EXISTS (
                 SELECT 1 FROM candidates c
                 WHERE c.key_val = sl.sl_key_value
                   AND (
                     c.old_content_hash IS DISTINCT FROM ${slOldHash}
                     OR c.new_content_hash IS DISTINCT FROM ${slNewHash}
                   )
               )
             )
           RETURNING 1
         )
         INSERT INTO sync_log (sl_table_name, sl_key_field, sl_key_value, sl_old_data, sl_new_data)
         SELECT '${tableName}', '${resolvedKeyDb}', c.key_val, c.old_data, c.new_data
         FROM candidates c
         WHERE NOT EXISTS (
           SELECT 1 FROM sync_log sl2
           WHERE sl2.sl_table_name = '${tableName}' AND sl2.sl_operation IS NULL
             AND sl2.sl_old_data IS NOT NULL AND sl2.sl_new_data IS NOT NULL AND sl2.sl_key_value = c.key_val
             AND ${sl2OldHash} = c.old_content_hash
             AND ${sl2NewHash} = c.new_content_hash
         )`
      ));
    } else {
      // 이번 회차에 conflict 후보가 하나도 없으면, 이전 conflict 미결 건들은 전부 해소된 것이므로 삭제한다.
      await db.execute(sql.raw(
        `DELETE FROM sync_log
         WHERE sl_table_name = '${tableName}' AND sl_operation IS NULL
           AND sl_old_data IS NOT NULL AND sl_new_data IS NOT NULL`
      ));
    }

    /** 점검일이 더 이른 업로드 — 현재 값은 두고 이력 전용 로그로만 남긴다(되돌리기 불가) */
    if (spfFacilityTable && attrComparePairs.length > 0) {
      try {
        const histSelect = [
          `e."${resolvedKeyDb}" AS "spf_key"`,
          ...attrComparePairs.flatMap((p) => [`e."${p.db}" AS "db_${p.db}"`, `t."${p.sync}" AS "shp_${p.db}"`]),
        ].join(', ');
        const histRes = await db.execute(sql.raw(
          `SELECT ${histSelect}
           ${conflictFrom}
           WHERE ((${attrClause}) OR (${geomClause})) AND ${spfOlderSurvSql('t', 'e')}
           LIMIT 2000`
        ));
        for (const r of histRes.rows as Array<Record<string, unknown>>) {
          const uploaded: Record<string, string | null> = {};
          const current: Record<string, string | null> = {};
          for (const p of attrComparePairs) {
            const a = r[`db_${p.db}`];
            const b = r[`shp_${p.db}`];
            current[p.db] = a == null ? null : String(a);
            if (JSON.stringify(a) !== JSON.stringify(b) || p.db.toLowerCase() === 'surv_date') {
              uploaded[p.db] = b == null ? null : String(b);
            }
          }
          const name = String(r['spf_key'] ?? '').trim();
          const surv = String(uploaded['surv_date'] ?? '').trim();
          if (!name || !surv) continue;
          await recordSpfHistoryOnly({
            table: tableName,
            sisulName: name,
            survDate: surv,
            uploaded,
            current,
            source: 'SHP 업로드',
            batchKey: scopeDhKey != null ? `shp:dh:${scopeDhKey}` : null,
          });
        }
      } catch {
        /* 이력 전용 기록 실패는 비교 결과에 영향 없음 */
      }
    }
    timing.mark('spfHistoryOnly');

    if (removeCount > 0) {
      await db.execute(sql.raw(
        `WITH candidate_rows AS (
           SELECT ${keyValRemoveSql} AS key_val, (${eRowJson}) AS old_data
           ${removeFrom} AND NOT (${keptRemoveMatchClause})
         ),
         candidates AS (
           SELECT key_val, old_data, ${oldHash} AS content_hash
           FROM candidate_rows
         ),
         deleted AS (
           DELETE FROM sync_log sl
           WHERE sl.sl_table_name = '${tableName}'
             AND sl.sl_operation IS NULL
             AND sl.sl_new_data IS NULL
             AND (
               NOT EXISTS (SELECT 1 FROM candidates c WHERE c.key_val = sl.sl_key_value)
               OR EXISTS (
                 SELECT 1 FROM candidates c
                 WHERE c.key_val = sl.sl_key_value
                   AND c.content_hash IS DISTINCT FROM ${slOldHash}
               )
             )
           RETURNING 1
         )
         INSERT INTO sync_log (sl_table_name, sl_key_field, sl_key_value, sl_old_data, sl_new_data)
         SELECT '${tableName}', '${resolvedKeyDb}', c.key_val, c.old_data, NULL
         FROM candidates c
         WHERE NOT EXISTS (
           SELECT 1 FROM sync_log sl2
           WHERE sl2.sl_table_name = '${tableName}' AND sl2.sl_operation IS NULL
             AND sl2.sl_new_data IS NULL AND sl2.sl_key_value = c.key_val
             AND ${sl2OldHash} = c.content_hash
         )`
      ));
    } else {
      // 이번 회차에 remove 후보가 하나도 없으면, 이전 remove 미결 건들은 전부 해소된 것이므로 삭제한다.
      await db.execute(sql.raw(
        `DELETE FROM sync_log
         WHERE sl_table_name = '${tableName}' AND sl_operation IS NULL
           AND sl_new_data IS NULL AND sl_old_data IS NOT NULL`
      ));
    }
    timing.mark('syncLogWrite');

    if (storeFullGeom && geomPair) {
      await fillPendingSyncLogGeoms({
        tableName,
        dbSchema,
        syncTableName,
        matchTableName,
        useSpatialMatch,
        keyDb: resolvedKeyDb,
        keySync: resolvedKeySync,
        geomDb: geomPair.db,
        geomSync: geomPair.sync,
        fidDb: fidDb ?? 'ogc_fid',
        fidSync: fidSync ?? 'ogc_fid',
      });
      timing.mark('syncLogGeomFill');
    }

    timing.flush({
      success: true,
      hasKept,
      useSpatialMatch,
      appendCount,
      conflictCount,
      removeCount,
      unchangedCount,
      storeFullGeom,
    });
    flushed = true;

    return {
      success: true,
      appendCount,
      conflictCount,
      removeCount,
      unchangedCount,
      conflicts,
      removes,
      keyField: resolvedKeyDb,
      tableName,
      columns,
    };
  } catch (e: unknown) {
    if (!flushed) {
      timing.flush({ success: false, error: formatSyncDbError(e) });
      flushed = true;
    }
    return { ...empty, error: formatSyncDbError(e) };
  } finally {
    if (syncImportAttempted) {
      const cleanupStart = Date.now();
      await dropShpSyncTempTable(dbSchema, syncTableName);
      if (useSpatialMatch) {
        await dropShpSyncTempTable(dbSchema, matchTableName);
      }
      // cleanup은 flush 이후일 수 있어 별도 한 줄로 남김
      console.log(
        '[compareShpWithTable]',
        JSON.stringify({ tableName, stage: 'cleanup', ms: Date.now() - cleanupStart }),
      );
    }
  }
}

/** GeoJSON crs(name)에서 EPSG 코드 추출. 없으면 null */
function parseSridFromGeoJsonCrs(geom: Record<string, unknown>): number | null {
  const crs = geom.crs;
  if (!crs || typeof crs !== 'object' || Array.isArray(crs)) return null;
  const props = (crs as { properties?: unknown }).properties;
  if (!props || typeof props !== 'object' || Array.isArray(props)) return null;
  const name = (props as { name?: unknown }).name;
  if (typeof name !== 'string') return null;
  const m = name.match(/EPSG::?(\d+)/i) ?? name.match(/(\d{3,5})\s*$/);
  if (!m) return null;
  const n = Number(m[1]);
  return Number.isFinite(n) ? n : null;
}

function sqlVal(col: string, v: unknown): string {
  if (v === null || v === undefined) return 'NULL';
  if (col === 'geom') {
    let geomObj: Record<string, unknown> | null = null;
    if (typeof v === 'string') {
      const s = v.trim();
      if (!s || s === '{}') return 'NULL';
      try {
        const parsed = JSON.parse(s) as unknown;
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          geomObj = parsed as Record<string, unknown>;
        }
      } catch {
        return 'NULL';
      }
    } else if (typeof v === 'object' && !Array.isArray(v)) {
      geomObj = v as Record<string, unknown>;
    }
    if (!geomObj || typeof geomObj.type !== 'string') return 'NULL';
    const srid = parseSridFromGeoJsonCrs(geomObj) ?? SHP_UPLOAD_TARGET_SRID;
    const { crs: _crs, ...geomWithoutCrs } = geomObj;
    const json = JSON.stringify(geomWithoutCrs).replace(/'/g, "''");
    return `ST_SetSRID(ST_GeomFromGeoJSON('${json}'), ${srid})`;
  }
  if (typeof v === 'object') return `'${JSON.stringify(v).replace(/'/g, "''")}'`;
  if (typeof v === 'number') return String(v);
  return `'${String(v).replace(/'/g, "''")}'`;
}

/** drizzle Failed query 본문 대신 PG cause/detail을 짧게 반환 (alert용) */
function formatSyncDbError(e: unknown): string {
  const chain: Array<Error & { detail?: string; hint?: string; code?: string }> = [];
  let cur: unknown = e;
  while (cur instanceof Error && chain.length < 6) {
    chain.push(cur as Error & { detail?: string; hint?: string; code?: string });
    cur = (cur as Error & { cause?: unknown }).cause;
  }
  for (let i = chain.length - 1; i >= 0; i--) {
    const err = chain[i]!;
    const msg = (err.message ?? '').trim();
    if (!msg || /^Failed query:/i.test(msg)) continue;
    const bits = [msg];
    if (typeof err.detail === 'string' && err.detail.trim()) bits.push(err.detail.trim());
    if (typeof err.hint === 'string' && err.hint.trim()) bits.push(err.hint.trim());
    const out = bits.join(' — ');
    return out.length > 500 ? `${out.slice(0, 500)}…` : out;
  }
  const top = chain[0]?.message?.trim() || String(e);
  if (/^Failed query:/i.test(top)) {
    return 'DB 반영 실패. 자세한 원인은 서버 로그를 확인해주세요.';
  }
  return top.length > 500 ? `${top.slice(0, 500)}…` : top;
}

/**
 * sync_log의 미결(operation=NULL) 항목을 DB에 반영한다.
 * - old=NULL, new=존재 → append (INSERT)
 * - old=존재, new=존재 → conflict (UPDATE to SHP value)
 * - old=존재, new=NULL → remove (DELETE)
 */
/**
 * 정합성 비교 중: SHP 임시표 → live.extra 전행 일괄 갱신.
 * 키(또는 공간 매칭)로 짝이 맞는 행만 대상. 매핑·extra 컬럼 없으면 no-op.
 */
async function bulkRefreshExtraFromSyncTemp(params: {
  tableName: string;
  dbSchema: string;
  liveTable: string;
  syncTable: string;
  keyDb: string;
  keySync: string;
  syncColumns: string[];
  liveHasExtra: boolean;
  useSpatialMatch: boolean;
  matchFq?: string;
  fidDb?: string | null;
  fidSync?: string | null;
}): Promise<void> {
  if (!params.liveHasExtra) return;
  const map = await readShpExtraSourceMap(params.tableName);
  if (map.length === 0) return;

  const esc = (v: string) => v.replace(/'/g, "''");
  const qIdent = (v: string) => `"${String(v).replace(/"/g, '""')}"`;
  const colByLower = new Map(
    params.syncColumns.map((c) => [c.toLowerCase(), c] as const)
  );
  const pairs: string[] = [];
  for (const m of map) {
    const srcCol = colByLower.get(m.sourceField.toLowerCase());
    if (!srcCol) continue;
    pairs.push(`'${esc(m.fieldName)}', COALESCE(t.${qIdent(srcCol)}::text, '')`);
  }
  if (pairs.length === 0) return;

  const { db } = await import('@/database/db');
  const { sql } = await import('drizzle-orm');
  const liveFq = `${qIdent(params.dbSchema)}.${qIdent(params.liveTable)}`;
  const syncFq = `${qIdent(params.dbSchema)}.${qIdent(params.syncTable)}`;
  const extraExpr = `jsonb_build_array(jsonb_build_object(${pairs.join(', ')}))`;

  if (
    params.useSpatialMatch
    && params.matchFq
    && params.fidDb
    && params.fidSync
  ) {
    await db.execute(
      sql.raw(
        `UPDATE ${liveFq} AS e
         SET ${qIdent('extra')} = s.extra_val
         FROM (
           SELECT p.db_fid, ${extraExpr} AS extra_val
           FROM ${params.matchFq} p
           JOIN ${syncFq} AS t ON t.${qIdent(params.fidSync)} = p.sync_fid
         ) s
         WHERE e.${qIdent(params.fidDb)} = s.db_fid`
      )
    );
    return;
  }

  await db.execute(
    sql.raw(
      `UPDATE ${liveFq} AS e
       SET ${qIdent('extra')} = s.extra_val
       FROM (
         SELECT t.${qIdent(params.keySync)} AS k, ${extraExpr} AS extra_val
         FROM ${syncFq} AS t
       ) s
       WHERE e.${qIdent(params.keyDb)} IS NOT DISTINCT FROM s.k`
    )
  );
}

/** 정합성 반영 시 SHP 임시행 → live.extra jsonb [{"라벨":"값"}] */
async function setRowExtraFromSyncTempByKey(params: {
  tableName: string;
  fq: string;
  colMap: SyncColNameMap;
  whereSql: string;
  syncTemp: SyncHydrateTemp;
  keyValue: string;
}): Promise<void> {
  const map = await readShpExtraSourceMap(params.tableName);
  if (map.length === 0) return;
  const extraCol = params.colMap.get('extra');
  if (!extraCol) return;

  const { db } = await import('@/database/db');
  const { sql } = await import('drizzle-orm');
  const esc = (v: string) => v.replace(/'/g, "''");
  const qIdent = (v: string) => `"${String(v).replace(/"/g, '""')}"`;
  const temp = params.syncTemp;
  const tempFq = `${qIdent(temp.dbSchema)}.${qIdent(temp.syncTableName)}`;

  const colRes = await db.execute(
    sql.raw(
      `SELECT column_name
       FROM information_schema.columns
       WHERE table_schema = '${esc(temp.dbSchema)}'
         AND table_name = '${esc(temp.syncTableName)}'`
    )
  );
  const colByLower = new Map(
    (colRes.rows as Array<{ column_name?: string }>)
      .map((r) => String(r.column_name ?? '').trim())
      .filter(Boolean)
      .map((c) => [c.toLowerCase(), c] as const)
  );

  const pairs: string[] = [];
  for (const m of map) {
    const srcCol = colByLower.get(m.sourceField.toLowerCase());
    if (!srcCol) continue;
    pairs.push(`'${esc(m.fieldName)}', COALESCE(${qIdent(srcCol)}::text, '')`);
  }
  if (pairs.length === 0) return;

  const kvEsc = esc(String(params.keyValue));
  const sel = await db.execute(
    sql.raw(
      `SELECT jsonb_build_array(jsonb_build_object(${pairs.join(', ')}))::text AS extra
       FROM ${tempFq}
       WHERE ${qIdent(temp.keyCol)}::text = '${kvEsc}'
       LIMIT 1`
    )
  );
  const extraText = String((sel.rows as Array<{ extra?: string }>)[0]?.extra ?? '').trim();
  if (!extraText) return;

  await db.execute(
    sql.raw(
      `UPDATE ${params.fq}
       SET ${qIdent(extraCol)} = '${extraText.replace(/'/g, "''")}'::jsonb
       WHERE ${params.whereSql}`
    )
  );
}

export async function applySyncEntries(params: {
  slKeys: number[];
  dhKey?: number;
  shpPath?: string;
  sourceSrsOverride?: string;
  /** true면 레이어 테이블은 건드리지 않고 sync_log에 의도(operation)만 기록. 완료 시 commitSyncIntents로 확정 */
  intentOnly?: boolean;
}): Promise<{ success: boolean; appendedCount: number; updatedCount: number; removedCount: number; error?: string }> {
  const slKeys = params?.slKeys;
  if (!slKeys?.length) return { success: false, appendedCount: 0, updatedCount: 0, removedCount: 0, error: 'slKeys가 필요합니다.' };
  const intentOnly = !!params.intentOnly;

  const syncTemps = new Map<string, SyncHydrateTemp>();
  /** extra 원본 매핑 유무 — 테이블별 1회만 조회 (행마다 DB를 여러 번 왕복하던 부분) */
  const extraMapUsedCache = new Map<string, Promise<boolean>>();
  const hasExtraSourceMap = (tbl: string): Promise<boolean> => {
    const key = tbl.toLowerCase();
    let p = extraMapUsedCache.get(key);
    if (!p) {
      p = readShpExtraSourceMap(tbl).then((items) => items.length > 0);
      extraMapUsedCache.set(key, p);
    }
    return p;
  };
  try {
    const { db } = await import('@/database/db');
    const { sql } = await import('drizzle-orm');

    const keyList = slKeys
      .map((k) => Math.trunc(Number(k)))
      .filter((k) => Number.isFinite(k) && k > 0)
      .join(', ');
    if (!keyList) return { success: false, appendedCount: 0, updatedCount: 0, removedCount: 0, error: 'slKeys가 필요합니다.' };

    // 의도만 기록: geom 하이드레이트·테이블 쓰기 없이 operation만 설정 (applied_at은 NULL 유지).
    // JSONB를 앱으로 읽어 행마다 UPDATE 하면 건수만큼 왕복하므로, 판정과 갱신을 SQL 한 번으로 처리한다.
    // «비어 있지 않음» 판정은 JS 의 `v != null && Object.keys(v).length > 0` 과 같게 맞춘다.
    if (intentOnly) {
      const dhKeyNum = params.dhKey != null ? Math.trunc(Number(params.dhKey)) : NaN;
      const dhKeyVal = Number.isFinite(dhKeyNum) ? String(dhKeyNum) : 'NULL';
      const nonEmpty = (col: string) =>
        `(CASE jsonb_typeof(${col})
            WHEN 'object' THEN ${col} <> '{}'::jsonb
            WHEN 'array' THEN jsonb_array_length(${col}) > 0
            WHEN 'string' THEN ${col} <> '""'::jsonb
            ELSE false END)`;
      const res = await db.execute(sql.raw(
        `WITH t AS (
           SELECT sl_key, ${nonEmpty('sl_old_data')} AS ho, ${nonEmpty('sl_new_data')} AS hn
           FROM sync_log
           WHERE sl_key IN (${keyList}) AND sl_operation IS NULL
         ), v AS (
           SELECT sl_key,
             CASE WHEN NOT ho AND hn THEN 'append'
                  WHEN ho AND hn THEN 'conflict'
                  WHEN ho AND NOT hn THEN 'remove' END AS op
           FROM t
         ), u AS (
           UPDATE sync_log s
           SET sl_operation = v.op, sl_applied_at = NULL, sl_dh_key = ${dhKeyVal}
           FROM v
           WHERE s.sl_key = v.sl_key AND v.op IS NOT NULL
           RETURNING v.op
         )
         SELECT op, COUNT(*)::int AS cnt FROM u GROUP BY op`
      ));
      const cnt = new Map(
        (res.rows as Array<{ op: string; cnt: number }>).map((r) => [r.op, Number(r.cnt) || 0])
      );
      return {
        success: true,
        appendedCount: cnt.get('append') ?? 0,
        updatedCount: cnt.get('conflict') ?? 0,
        removedCount: cnt.get('remove') ?? 0,
      };
    }

    const logRes = await db.execute(sql.raw(
      `SELECT sl_key, sl_table_name, sl_key_field, sl_key_value, sl_old_data, sl_new_data
       FROM sync_log WHERE sl_key IN (${keyList}) AND sl_operation IS NULL ORDER BY sl_key`
    ));
    const logs = logRes.rows as Array<{
      sl_key: number; sl_table_name: string; sl_key_field: string;
      sl_key_value: string;
      sl_old_data: Record<string, unknown> | null; sl_new_data: Record<string, unknown> | null;
    }>;

    if (logs.length === 0) return { success: true, appendedCount: 0, updatedCount: 0, removedCount: 0 };

    // 테이블별 SHP 임시 import (geom 메타 하이드레이트 + extra 원본 컬럼 반영)
    for (const log of logs) {
      const tbl = log.sl_table_name;
      if (syncTemps.has(tbl.toLowerCase())) continue;
      const nd = log.sl_new_data;
      const needsGeom = !!(nd && isSyncGeomMeta(nd.geom));
      const needsExtra = (await hasExtraSourceMap(tbl)) && !!nd;
      if (!needsGeom && !needsExtra) continue;
      const shpPath = await resolveShpPathForSync({
        dhKey: params.dhKey,
        tableName: tbl,
        shpPathHint: params.shpPath,
      });
      if (!shpPath) {
        if (needsGeom) {
          return {
            success: false, appendedCount: 0, updatedCount: 0, removedCount: 0,
            error: `SHP 경로를 찾을 수 없습니다. geom 반영에 필요합니다. (${tbl})`,
          };
        }
        continue;
      }
      const imported = await importShpToSyncTempForHydrate({
        pathOrResult: shpPath,
        tableName: tbl,
        keyField: log.sl_key_field,
        sourceSrsOverride: params.sourceSrsOverride || (needsGeom ? syncGeomMetaSrs(nd!.geom) : undefined),
      });
      if (!imported.success) {
        if (needsGeom) {
          return { success: false, appendedCount: 0, updatedCount: 0, removedCount: 0, error: imported.error };
        }
        continue;
      }
      syncTemps.set(tbl.toLowerCase(), imported.temp);
    }

    let appendedCount = 0;
    let updatedCount = 0;
    let removedCount = 0;
    const dhKeyVal = params.dhKey != null ? String(params.dhKey) : 'NULL';
    const tableCache = new Map<string, { fq: string; colMap: SyncColNameMap }>();

    const resolveTable = async (tbl: string): Promise<{ fq: string; colMap: SyncColNameMap } | { error: string }> => {
      const key = tbl.toLowerCase();
      const cached = tableCache.get(key);
      if (cached) return cached;
      const resolved = await resolveSyncTableForWrite(tbl);
      if ('error' in resolved) return resolved;
      const entry = { fq: resolved.fq, colMap: resolved.colMap };
      tableCache.set(key, entry);
      return entry;
    };

    for (const log of logs) {
      const { sl_table_name: tbl, sl_key_field: kf, sl_key_value: kv } = log;
      const tableOrErr = await resolveTable(tbl);
      if ('error' in tableOrErr) {
        return { success: false, appendedCount: 0, updatedCount: 0, removedCount: 0, error: tableOrErr.error };
      }
      const { fq, colMap } = tableOrErr;
      const keyCol = colMap.get(kf.toLowerCase()) ?? kf;
      const syncTemp = syncTemps.get(tbl.toLowerCase()) ?? null;

      const oldPrepared = await prepareSyncDataForDbWrite({
        data: log.sl_old_data,
        side: 'old',
        keyValue: kv,
        liveFq: fq,
        liveGeomCol: colMap.get('geom') ?? 'geom',
        liveKeyCol: keyCol,
        slKey: log.sl_key,
      });
      const newPrepared = await prepareSyncDataForDbWrite({
        data: log.sl_new_data,
        side: 'new',
        keyValue: kv,
        syncTemp,
        slKey: log.sl_key,
      });
      if (newPrepared.error && log.sl_new_data && isSyncGeomMeta(log.sl_new_data.geom)) {
        return { success: false, appendedCount: 0, updatedCount: 0, removedCount: 0, error: newPrepared.error };
      }
      if (oldPrepared.error && log.sl_old_data && isSyncGeomMeta(log.sl_old_data.geom)
        && log.sl_old_data.__rollback_geom == null) {
        return { success: false, appendedCount: 0, updatedCount: 0, removedCount: 0, error: oldPrepared.error };
      }
      const oldData = oldPrepared.data;
      const newData = newPrepared.data;

      if (!oldData && newData) {
        // 비교 JSON에는 정합성 키가 없다. INSERT 때만 sl_key_value로 채운다.
        const insertData: Record<string, unknown> = { ...newData };
        let cols = filterColsToTable(Object.keys(newData), colMap);
        insertData[keyCol] = syncInsertKeyValue(kf, kv);
        if (!cols.some((c) => c.toLowerCase() === keyCol.toLowerCase())) {
          cols = [...cols, keyCol];
        }
        if (cols.length === 0) {
          return {
            success: false,
            appendedCount: 0,
            updatedCount: 0,
            removedCount: 0,
            error: `반영할 컬럼이 없습니다. (${tbl})`,
          };
        }
        const colNames = cols.map((c) => `"${c}"`).join(', ');
        const vals = cols.map((c) => sqlVal(c, pickSyncDataVal(insertData, c))).join(', ');
        await db.execute(sql.raw(`INSERT INTO ${fq} (${colNames}) VALUES (${vals})`));
        if (syncTemp && (await hasExtraSourceMap(tbl)) && colMap.get('extra')) {
          const whereSql = `"${keyCol}"::text = '${String(kv).replace(/'/g, "''")}'`;
          await setRowExtraFromSyncTempByKey({
            tableName: tbl,
            fq,
            colMap,
            whereSql,
            syncTemp,
            keyValue: kv,
          });
        }
        await db.execute(sql.raw(
          `UPDATE sync_log SET sl_operation = 'append', sl_applied_at = NOW(), sl_dh_key = ${dhKeyVal} WHERE sl_key = ${log.sl_key}`
        ));
        appendedCount++;
      } else if (oldData && newData) {
        const cols = filterColsToTable(Object.keys(newData), colMap, [kf]);
        const whereSql = syncRowTargetWhereSql({
          keyCol, keyValue: kv, oldData: log.sl_old_data, newData: log.sl_new_data,
          ogcFidCol: colMap.get('ogc_fid') ?? 'ogc_fid',
        });
        if (cols.length > 0) {
          const setClauses = cols.map((c) => `"${c}" = ${sqlVal(c, pickSyncDataVal(newData, c))}`).join(', ');
          await db.execute(sql.raw(
            `UPDATE ${fq} SET ${setClauses} WHERE ${whereSql}`
          ));
        }
        if (syncTemp && (await hasExtraSourceMap(tbl)) && colMap.get('extra')) {
          await setRowExtraFromSyncTempByKey({
            tableName: tbl,
            fq,
            colMap,
            whereSql,
            syncTemp,
            keyValue: kv,
          });
        }
        await db.execute(sql.raw(
          `UPDATE sync_log SET sl_operation = 'conflict', sl_applied_at = NOW(), sl_dh_key = ${dhKeyVal} WHERE sl_key = ${log.sl_key}`
        ));
        updatedCount++;
      } else if (oldData && !newData) {
        const whereSql = syncRowTargetWhereSql({
          keyCol, keyValue: kv, oldData: log.sl_old_data, newData: log.sl_new_data,
          ogcFidCol: colMap.get('ogc_fid') ?? 'ogc_fid',
        });
        await db.execute(sql.raw(
          `DELETE FROM ${fq} WHERE ${whereSql}`
        ));
        await db.execute(sql.raw(
          `UPDATE sync_log SET sl_operation = 'remove', sl_applied_at = NOW(), sl_dh_key = ${dhKeyVal} WHERE sl_key = ${log.sl_key}`
        ));
        removedCount++;
      }
    }

    return { success: true, appendedCount, updatedCount, removedCount };
  } catch (e: unknown) {
    return { success: false, appendedCount: 0, updatedCount: 0, removedCount: 0, error: formatSyncDbError(e) };
  } finally {
    for (const temp of syncTemps.values()) {
      await dropShpSyncTempTable(temp.dbSchema, temp.syncTableName);
    }
  }
}

/**
 * sync_log의 미결(operation=NULL) 항목을 '유지(kept)'로 설정한다.
 * DB 레이어 테이블은 변경하지 않는다.
 * intentOnly=true 이면 applied_at을 비워 두고, 완료 시 commitSyncIntents로 확정한다.
 */
export async function keepSyncEntries(params: {
  slKeys: number[];
  dhKey?: number;
  intentOnly?: boolean;
}): Promise<{ success: boolean; keptCount: number; error?: string }> {
  const slKeys = params?.slKeys;
  if (!slKeys?.length) return { success: false, keptCount: 0, error: 'slKeys가 필요합니다.' };

  try {
    const { db } = await import('@/database/db');
    const { sql } = await import('drizzle-orm');

    const keyList = slKeys.join(', ');
    const dhKeyVal = params.dhKey != null ? String(params.dhKey) : 'NULL';
    const appliedSql = params.intentOnly ? 'NULL' : 'NOW()';
    const res = await db.execute(sql.raw(
      `UPDATE sync_log SET sl_operation = 'kept', sl_applied_at = ${appliedSql}, sl_dh_key = ${dhKeyVal}
       WHERE sl_key IN (${keyList}) AND sl_operation IS NULL
       RETURNING sl_key`
    ));
    const keptCount = (res.rows as Array<{ sl_key: number }>).length;
    return { success: true, keptCount };
  } catch (e: unknown) {
    return { success: false, keptCount: 0, error: formatSyncDbError(e) };
  }
}

/** 미반영 의도(operation 있음·applied_at NULL)를 취소해 다시 미결로 되돌린다. */
export async function clearSyncIntents(params: {
  slKeys: number[];
}): Promise<{ success: boolean; clearedCount: number; error?: string }> {
  const slKeys = params?.slKeys;
  if (!slKeys?.length) return { success: false, clearedCount: 0, error: 'slKeys가 필요합니다.' };
  try {
    const { db } = await import('@/database/db');
    const { sql } = await import('drizzle-orm');
    const keyList = slKeys.join(', ');
    const res = await db.execute(sql.raw(
      `UPDATE sync_log
       SET sl_operation = NULL, sl_applied_at = NULL, sl_dh_key = NULL
       WHERE sl_key IN (${keyList})
         AND sl_operation IS NOT NULL
         AND sl_applied_at IS NULL`
    ));
    return { success: true, clearedCount: (res as { rowCount?: number }).rowCount ?? 0 };
  } catch (e: unknown) {
    return { success: false, clearedCount: 0, error: formatSyncDbError(e) };
  }
}

/**
 * 위저드 4단계 완료: 테이블의 미반영 의도(applied_at IS NULL)를 실제 DB에 확정한다.
 * - kept: applied_at·dh_key만 확정
 * - append/conflict/remove: 의도를 미결로 되돌린 뒤 applySyncEntries로 실제 반영
 * - 확정 후 통합 data_log 에 미러 (마지막 완료 시점만)
 */
/** 이력 복사 시 한 페이지에서 읽는 sync_log 행 수 */
const MIRROR_DATA_LOG_PAGE = 1000;

/** sync_log_geom 여러 건을 한 번에 GeoJSON으로 조회 → `${slKey}:${side}` 맵 */
async function fetchSyncLogGeomsBulk(slKeys: number[]): Promise<Map<string, unknown>> {
  const out = new Map<string, unknown>();
  const keys = slKeys.filter((k) => Number.isFinite(k) && k > 0).map((k) => Math.trunc(k));
  if (keys.length === 0) return out;
  try {
    const { db } = await import('@/database/db');
    const { sql } = await import('drizzle-orm');
    const res = await db.execute(sql.raw(
      `SELECT slg_sl_key, slg_side, ST_AsGeoJSON(slg_geom)::jsonb AS g
       FROM sync_log_geom
       WHERE slg_sl_key IN (${keys.join(',')})`
    ));
    for (const r of res.rows as Array<{ slg_sl_key: number; slg_side: string; g: unknown }>) {
      if (r.g != null) out.set(`${r.slg_sl_key}:${r.slg_side}`, r.g);
    }
  } catch {
    /* sync_log_geom 미생성 등 — JSON geom 그대로 사용 */
  }
  return out;
}

/** sync_log JSON geom — 이미 GeoJSON이면 유지, 메타만 있으면 sync_log_geom/rollback으로 치환 */
function hydrateSyncRowWithGeoms(params: {
  oldData: Record<string, unknown> | null;
  newData: Record<string, unknown> | null;
  oldG: unknown;
  newG: unknown;
}): {
  oldData: Record<string, unknown> | null;
  newData: Record<string, unknown> | null;
} {
  const { oldG, newG } = params;
  const oldData = params.oldData && typeof params.oldData === 'object'
    ? { ...params.oldData }
    : null;
  const newData = params.newData && typeof params.newData === 'object'
    ? { ...params.newData }
    : null;

  if (oldData) {
    if (oldG != null) oldData.geom = oldG;
    else if (oldData.__rollback_geom != null) oldData.geom = oldData.__rollback_geom;
    else if (isSyncGeomMeta(oldData.geom)) delete oldData.geom;
    delete oldData.__rollback_geom;
  }
  if (newData) {
    if (newG != null) newData.geom = newG;
    else if (newData.__rollback_geom != null) newData.geom = newData.__rollback_geom;
    else if (isSyncGeomMeta(newData.geom)) delete newData.geom;
    delete newData.__rollback_geom;
  }
  return { oldData, newData };
}

type MirrorShpDataLogParams = {
  dhKey: number;
  tableName: string;
  /** usrId(usrName) 형식 */
  logUser?: string | null;
  group?: string | null;
  tableKorName?: string | null;
};

type ShpMirrorMeta = { logUser: string | null; group: string | null; tableKorName: string | null };

/**
 * 서버 프로세스 단위 SHP 백그라운드 상태.
 * - queue: 통합 이력 복사(테이블 단위 순차)
 * - finalizing: 위저드 «완료» 후 반영이 끝나지 않은 테이블(소문자) → 만료 시각
 * - mirroring: 통합 이력 복사 대기·진행 중 테이블 → 건수
 * - foreground: 업로드 비교·반영 등 사용자 대기 작업 수 (있으면 복사가 양보)
 */
type ShpBackgroundState = {
  queue: Promise<void>;
  finalizing: Map<string, number>;
  mirroring: Map<string, number>;
  foreground: number;
};

const SHP_BACKGROUND_STATE_KEY = '__ggnrShpBackgroundState';
/** 브라우저가 닫혀 반영 종료 신호가 오지 않아도 잠금이 영구히 남지 않게 하는 만료 */
const SHP_FINALIZE_LOCK_TTL_MS = 15 * 60_000;
/** 업로드 작업이 길어도 복사가 무한정 멈추지 않도록 한 페이지당 최대 대기 */
const SHP_MIRROR_YIELD_MAX_MS = 60_000;
/** 백그라운드 복사의 이력 묶음 동시 처리 수 (DB 풀 5개 중 업로드용 여유 확보) */
const SHP_MIRROR_CONCURRENCY = 2;

function shpBackgroundState(): ShpBackgroundState {
  const g = globalThis as unknown as Record<string, ShpBackgroundState | undefined>;
  if (!g[SHP_BACKGROUND_STATE_KEY]) {
    g[SHP_BACKGROUND_STATE_KEY] = {
      queue: Promise.resolve(),
      finalizing: new Map(),
      mirroring: new Map(),
      foreground: 0,
    };
  }
  return g[SHP_BACKGROUND_STATE_KEY]!;
}

function normalizeShpTableNames(names: unknown): string[] {
  const arr = Array.isArray(names) ? names : [];
  return [...new Set(arr.map((n) => String(n ?? '').trim().toLowerCase()).filter(Boolean))];
}

function isShpTableFinalizing(tableName: string): boolean {
  const st = shpBackgroundState();
  const key = tableName.trim().toLowerCase();
  const until = st.finalizing.get(key);
  if (until == null) return false;
  if (until < Date.now()) {
    st.finalizing.delete(key);
    return false;
  }
  return true;
}

function shpFinalizingError(tableName: string): string {
  return `이전 SHP 업로드의 반영이 아직 진행 중인 테이블입니다. 잠시 후 다시 시도하세요. (${tableName})`;
}

/** 위저드 «완료» 직전 — 백그라운드 반영이 끝날 때까지 같은 테이블 비교·정리·재생성 차단 */
export async function beginShpFinalize(params: { tableNames: string[] }) {
  const st = shpBackgroundState();
  const until = Date.now() + SHP_FINALIZE_LOCK_TTL_MS;
  for (const n of normalizeShpTableNames(params?.tableNames)) st.finalizing.set(n, until);
  return { success: true };
}

/** 백그라운드 반영 종료(성공·실패 무관) — 잠금 해제 */
export async function endShpFinalize(params: { tableNames: string[] }) {
  const st = shpBackgroundState();
  for (const n of normalizeShpTableNames(params?.tableNames)) st.finalizing.delete(n);
  return { success: true };
}

/** 반영 중·이력 기록 중 테이블 조회 (tableNames 없으면 전체) */
export async function getShpTableBusyStatus(params: { tableNames?: string[] } = {}) {
  const st = shpBackgroundState();
  const filter = params?.tableNames ? new Set(normalizeShpTableNames(params.tableNames)) : null;
  const pick = (names: Iterable<string>) =>
    [...names].filter((n) => (filter ? filter.has(n) : true));
  return {
    success: true,
    finalizing: pick([...st.finalizing.keys()].filter((n) => isShpTableFinalizing(n))),
    mirroring: pick(st.mirroring.keys()),
  };
}

async function withShpForeground<T>(fn: () => Promise<T>): Promise<T> {
  const st = shpBackgroundState();
  st.foreground += 1;
  try {
    return await fn();
  } finally {
    st.foreground = Math.max(0, st.foreground - 1);
  }
}

async function yieldToShpForeground(): Promise<void> {
  const st = shpBackgroundState();
  const start = Date.now();
  while (st.foreground > 0 && Date.now() - start < SHP_MIRROR_YIELD_MAX_MS) {
    await new Promise((r) => setTimeout(r, 500));
  }
}

async function resolveShpMirrorMeta(params: MirrorShpDataLogParams): Promise<ShpMirrorMeta> {
  const { db } = await import('@/database/db');
  const { sql } = await import('drizzle-orm');
  let logUser = String(params.logUser ?? '').trim() || null;
  let group = String(params.group ?? '').trim() || null;
  let tableKorName = String(params.tableKorName ?? '').trim() || null;
  const metaRes = await db.execute(sql.raw(
    `SELECT
       NULLIF(btrim(lh.lh_create_user), '') AS lh_user,
       NULLIF(btrim(dh.dh_group), '') AS dh_group,
       NULLIF(btrim(dh.dh_kor_name), '') AS dh_kor_name
     FROM layer_detail_history dh
     LEFT JOIN layer_history lh ON lh.lh_key = dh.dh_lh_key
     WHERE dh.dh_key = ${Math.trunc(params.dhKey)}
     LIMIT 1`
  ));
  const meta = (metaRes.rows as Array<{
    lh_user?: string | null;
    dh_group?: string | null;
    dh_kor_name?: string | null;
  }>)?.[0];
  if (!logUser) logUser = String(meta?.lh_user ?? '').trim() || null;
  if (!group) group = String(meta?.dh_group ?? '').trim() || null;
  if (!tableKorName) tableKorName = String(meta?.dh_kor_name ?? '').trim() || null;
  return { logUser, group, tableKorName };
}

/** 회차 스냅샷 — 반영 직후 테이블 상태를 즉시 고정(뒤이은 업로드가 섞이지 않게 백그라운드로 미루지 않음) */
async function captureShpBatchSnapshotNow(params: MirrorShpDataLogParams, meta: ShpMirrorMeta): Promise<void> {
  try {
    const { db } = await import('@/database/db');
    const { sql } = await import('drizzle-orm');
    const safeTbl = params.tableName.replace(/'/g, "''");
    const kfRes = await db.execute(sql.raw(
      `SELECT sl_key_field
       FROM sync_log
       WHERE sl_dh_key = ${Math.trunc(params.dhKey)}
         AND LOWER(sl_table_name) = LOWER('${safeTbl}')
         AND sl_key_field IS NOT NULL
         AND btrim(sl_key_field) <> ''
       LIMIT 1`
    ));
    const keyField = String(
      (kfRes.rows as Array<{ sl_key_field?: string }>)[0]?.sl_key_field ?? ''
    ).trim();
    if (!keyField) return;
    const { captureBatchSnapshot } = await import('./batchSnapshotService');
    await captureBatchSnapshot({
      batchKey: `shp:dh:${params.dhKey}`,
      tableName: params.tableName,
      keyField,
      user: meta.logUser,
      source: 'SHP 업로드',
      group: meta.group,
      tableKorName: meta.tableKorName,
    });
  } catch (snapErr) {
    console.warn('[captureShpBatchSnapshotNow]', snapErr instanceof Error ? snapErr.message : snapErr);
  }
}

/**
 * 반영 확정 후 이력 마무리: 스냅샷은 즉시, 통합 이력(data_log) 복사는 백그라운드 큐(테이블 단위 순차).
 * 위저드 응답은 스냅샷까지만 기다린다.
 */
async function finishShpDhKeyHistory(params: MirrorShpDataLogParams): Promise<void> {
  let meta: ShpMirrorMeta = {
    logUser: String(params.logUser ?? '').trim() || null,
    group: String(params.group ?? '').trim() || null,
    tableKorName: String(params.tableKorName ?? '').trim() || null,
  };
  try {
    meta = await resolveShpMirrorMeta(params);
  } catch (e) {
    console.warn('[finishShpDhKeyHistory] meta', e instanceof Error ? e.message : e);
  }
  await captureShpBatchSnapshotNow(params, meta);

  const st = shpBackgroundState();
  const key = params.tableName.trim().toLowerCase();
  st.mirroring.set(key, (st.mirroring.get(key) ?? 0) + 1);
  st.queue = st.queue
    .then(() => mirrorShpDhKeyToDataLog(params, meta))
    .catch((e) => {
      console.warn('[finishShpDhKeyHistory] mirror', e instanceof Error ? e.message : e);
    })
    .finally(() => {
      const left = (st.mirroring.get(key) ?? 1) - 1;
      if (left <= 0) st.mirroring.delete(key);
      else st.mirroring.set(key, left);
    });
}

async function mirrorShpDhKeyToDataLog(params: MirrorShpDataLogParams, meta: ShpMirrorMeta): Promise<void> {
  try {
    const { db } = await import('@/database/db');
    const { sql } = await import('drizzle-orm');
    const { recordDataLogsFromSyncStyleRows } = await import('./dataLogService');
    const batchKey = `shp:dh:${params.dhKey}`;
    const already = await db.execute(sql.raw(
      `SELECT 1 AS ok FROM data_log WHERE dl_batch_key = '${batchKey.replace(/'/g, "''")}' LIMIT 1`
    ));
    const alreadyMirrored = !!((already.rows as unknown[])?.length);
    const { logUser, group, tableKorName } = meta;

    if (!alreadyMirrored) {
      const safeTbl = params.tableName.replace(/'/g, "''");
      let lastSlKey = 0;
      for (;;) {
        await yieldToShpForeground();
        const res = await db.execute(sql.raw(
          `SELECT sl_key, sl_key_field, sl_key_value, sl_operation, sl_old_data, sl_new_data
           FROM sync_log
           WHERE sl_dh_key = ${Math.trunc(params.dhKey)}
             AND LOWER(sl_table_name) = LOWER('${safeTbl}')
             AND sl_operation IS NOT NULL
             AND sl_operation <> 'kept'
             AND sl_applied_at IS NOT NULL
             AND sl_key > ${lastSlKey}
           ORDER BY sl_key
           LIMIT ${MIRROR_DATA_LOG_PAGE}`
        ));
        const rawRows = res.rows as Array<{
          sl_key: number;
          sl_key_field: string;
          sl_key_value: string;
          sl_operation: string;
          sl_old_data: Record<string, unknown> | null;
          sl_new_data: Record<string, unknown> | null;
        }>;
        if (rawRows.length === 0) break;
        lastSlKey = Number(rawRows[rawRows.length - 1]!.sl_key);

        const geomBySide = await fetchSyncLogGeomsBulk(rawRows.map((r) => Number(r.sl_key)));
        const rows = rawRows.map((r) => {
          const hydrated = hydrateSyncRowWithGeoms({
            oldData: r.sl_old_data,
            newData: r.sl_new_data,
            oldG: geomBySide.get(`${r.sl_key}:old`) ?? null,
            newG: geomBySide.get(`${r.sl_key}:new`) ?? null,
          });
          return {
            keyField: r.sl_key_field,
            keyValue: r.sl_key_value,
            operation: r.sl_operation,
            oldData: hydrated.oldData,
            newData: hydrated.newData,
          };
        });
        const rec = await recordDataLogsFromSyncStyleRows({
          source: 'SHP 업로드',
          tableName: params.tableName,
          tableKorName,
          group,
          batchKey,
          serviceName: 'SHP 업로드',
          user: logUser,
          rows,
          concurrency: SHP_MIRROR_CONCURRENCY,
        });
        if (!rec.success) {
          console.warn('[mirrorShpDhKeyToDataLog] data_log', rec.error);
          break;
        }
        if (rawRows.length < MIRROR_DATA_LOG_PAGE) break;
      }
    }
  } catch (e) {
    console.warn('[mirrorShpDhKeyToDataLog]', e instanceof Error ? e.message : e);
  }
}

/** 빈 테이블 빠른 적재 최소 건수 — 소량은 기존 건별 반영이 더 단순·충분히 빠름 */
const FAST_APPEND_MIN_ROWS = 200;

/**
 * 빈 테이블 + 미반영 의도가 전부 append 인 경우의 빠른 반영.
 * 건별 INSERT 대신 ogr2ogr -append 로 SHP를 한 번에 적재하고, 의도 행은 반영 완료로만 표시한다
 * (sync_log 최종 상태는 건별 반영과 동일 → 이력 조회·롤백 동일).
 *
 * 조건이 안 맞거나 적재 결과 검증(행 수·키·속성 누락)에 실패하면 적재분을 지워 원래(빈 테이블)로
 * 되돌리고 applied=false 를 반환한다 → 호출측이 기존 건별 반영으로 진행.
 */
async function tryFastAppendIntoEmptyTable(params: {
  tableName: string;
  dhKey: number;
  shpPath?: string;
  sourceSrsOverride?: string;
}): Promise<
  | { applied: true; appendedCount: number }
  /** fatal: 적재분을 되돌리지 못함 → 건별 반영으로 넘어가면 중복 적재되므로 실패 처리해야 함 */
  | { applied: false; reason: string; fatal?: boolean }
> {
  const { db } = await import('@/database/db');
  const { sql } = await import('drizzle-orm');
  const esc = (v: string) => v.replace(/'/g, "''");
  const qi = (v: string) => `"${v.replace(/"/g, '""')}"`;
  const { tableName, dhKey } = params;
  const scope = (alias: string) =>
    `LOWER(${alias}sl_table_name) = LOWER('${esc(tableName)}')
     AND ${alias}sl_applied_at IS NULL
     AND (${alias}sl_dh_key IS NULL OR ${alias}sl_dh_key = ${dhKey})`;

  // 1. 의도 구성: 전부 append, 키 필드 1개, 키 값 정상·중복 없음
  const statRes = await db.execute(sql.raw(
    `SELECT
       count(*) FILTER (WHERE sl_operation = 'append')::int AS a,
       count(*) FILTER (WHERE sl_operation IS DISTINCT FROM 'append')::int AS other,
       count(DISTINCT lower(sl_key_field))::int AS kf_cnt,
       min(sl_key_field) AS kf,
       count(*) FILTER (
         WHERE sl_key_value IS NULL OR btrim(sl_key_value) = '' OR sl_key_value ~ '#s[0-9]+$'
       )::int AS bad_key,
       count(DISTINCT btrim(sl_key_value))::int AS distinct_keys
     FROM sync_log
     WHERE ${scope('')}`
  ));
  const st = statRes.rows?.[0] as
    | { a: number; other: number; kf_cnt: number; kf: string | null; bad_key: number; distinct_keys: number }
    | undefined;
  const appendCnt = Number(st?.a ?? 0);
  if (appendCnt < FAST_APPEND_MIN_ROWS) return { applied: false, reason: `append ${appendCnt}건(최소 ${FAST_APPEND_MIN_ROWS})` };
  if (Number(st?.other ?? 0) > 0) return { applied: false, reason: 'append 외 의도 포함' };
  if (Number(st?.kf_cnt ?? 0) !== 1 || !st?.kf) return { applied: false, reason: '키 필드 불명확' };
  if (Number(st.bad_key ?? 0) > 0) return { applied: false, reason: '빈 키·공간중복 키 포함' };
  if (Number(st.distinct_keys ?? 0) !== appendCnt) return { applied: false, reason: '키 중복' };
  const keyField = String(st.kf).trim();
  if (keyField.toLowerCase() === 'ogc_fid') return { applied: false, reason: 'ogc_fid 키' };

  // 2. 대상 테이블: 정규 이름, extra 원본 매핑 없음, 키 컬럼 존재, 비어 있음
  const resolved = await resolveSyncTableForWrite(tableName);
  if ('error' in resolved) return { applied: false, reason: resolved.error };
  const { fq, schema, table, colMap } = resolved;
  if (safeTableName(table) !== table) return { applied: false, reason: '비정규 테이블명' };
  if ((await readShpExtraSourceMap(table)).length > 0) return { applied: false, reason: 'extra 원본 매핑 사용' };
  const keyCol = colMap.get(keyField.toLowerCase());
  if (!keyCol) return { applied: false, reason: '키 컬럼 없음' };
  const nonEmpty = await db.execute(sql.raw(`SELECT 1 AS x FROM ${fq} LIMIT 1`));
  if ((nonEmpty.rows?.length ?? 0) > 0) return { applied: false, reason: '테이블이 비어 있지 않음' };

  const shpPath = await resolveShpPathForSync({ dhKey, tableName: table, shpPathHint: params.shpPath });
  if (!shpPath) return { applied: false, reason: 'SHP 경로 없음' };

  // 3. 검증 대상 속성 컬럼 (비교 JSON 키 → 테이블 컬럼)
  const geomCol = colMap.get('geom') ?? 'geom';
  const keysRes = await db.execute(sql.raw(
    `SELECT DISTINCT k FROM (
       SELECT jsonb_object_keys(sl_new_data) AS k
       FROM sync_log
       WHERE ${scope('')} AND jsonb_typeof(sl_new_data) = 'object'
     ) t`
  ));
  const attrPairs: Array<{ jsonKey: string; col: string }> = [];
  for (const r of keysRes.rows as Array<{ k: string }>) {
    const k = String(r.k ?? '');
    if (!k || k.startsWith('__')) continue;
    const col = colMap.get(k.toLowerCase());
    if (!col) continue;
    const lc = col.toLowerCase();
    if (lc === geomCol.toLowerCase() || lc === 'ogc_fid' || lc === 'extra' || lc === keyCol.toLowerCase()) continue;
    attrPairs.push({ jsonKey: k, col });
  }

  const revert = async (reason: string): Promise<{ applied: false; reason: string; fatal?: boolean }> => {
    // 원래 빈 테이블이었고 반영 잠금 중 → 적재분 전체 삭제로 원상 복구
    try {
      await db.execute(sql.raw(`DELETE FROM ${fq}`));
    } catch (e: unknown) {
      const msg = `빠른 적재 되돌리기 실패 (${schema}.${table}): ${e instanceof Error ? e.message : String(e)} / 원인: ${reason}`;
      console.error(`[fastAppend] ${msg}`);
      return { applied: false, reason: msg, fatal: true };
    }
    console.warn(`[fastAppend] ${schema}.${table} 되돌림 → 건별 반영: ${reason}`);
    return { applied: false, reason };
  };

  // 4. ogr2ogr -append (단일 트랜잭션). define 갱신 방지를 위해 테이블명 지정(override) 사용
  let created: { success: boolean; error?: string };
  try {
    created = await createTableFromShp({
      pathOrResult: shpPath,
      sourceSrsOverride: params.sourceSrsOverride,
      dbSchema: schema,
      tableNameOverride: table,
      writeMode: 'append',
      singleTransaction: true,
    });
  } catch (e: unknown) {
    return revert(`ogr2ogr 오류: ${e instanceof Error ? e.message : String(e)}`);
  }
  if (!created.success) return revert(created.error ?? 'ogr2ogr 실패');

  // 5. 검증: 전체 행 수 = append 수, 키 전부 일치, 비교 JSON에 값이 있던 속성이 비지 않음
  try {
    const totalRes = await db.execute(sql.raw(`SELECT count(*)::int AS n FROM ${fq}`));
    const total = Number((totalRes.rows?.[0] as { n?: number } | undefined)?.n ?? 0);
    if (total !== appendCnt) return revert(`행 수 불일치 (적재 ${total} / 의도 ${appendCnt})`);
    const missingExpr = attrPairs.length
      ? attrPairs
          .map(
            (p) =>
              `(CASE WHEN NULLIF(btrim(sl.sl_new_data->>'${esc(p.jsonKey)}'), '') IS NOT NULL AND e.${qi(p.col)} IS NULL THEN 1 ELSE 0 END)`
          )
          .join(' + ')
      : '0';
    const chkRes = await db.execute(sql.raw(
      `SELECT count(*)::int AS matched, COALESCE(sum(${missingExpr}), 0)::int AS missing
       FROM sync_log sl
       JOIN ${fq} e ON btrim(e.${qi(keyCol)}::text) = btrim(sl.sl_key_value)
       WHERE ${scope('sl.')} AND sl.sl_operation = 'append'`
    ));
    const chk = chkRes.rows?.[0] as { matched?: number; missing?: number } | undefined;
    if (Number(chk?.matched ?? 0) !== appendCnt) return revert(`키 불일치 (일치 ${chk?.matched ?? 0} / ${appendCnt})`);
    if (Number(chk?.missing ?? 0) > 0) return revert(`속성 누락 ${chk?.missing}건`);
  } catch (e: unknown) {
    return revert(`검증 오류: ${e instanceof Error ? e.message : String(e)}`);
  }

  // 6. 의도 확정 — 건별 반영 완료와 같은 상태 (operation=append, applied_at, dh_key)
  let appendedCount: number;
  try {
    const done = await db.execute(sql.raw(
      `UPDATE sync_log SET sl_applied_at = NOW(), sl_dh_key = ${dhKey}
       WHERE ${scope('')} AND sl_operation = 'append'`
    ));
    appendedCount = (done as { rowCount?: number }).rowCount ?? appendCnt;
  } catch (e: unknown) {
    return revert(`의도 확정 오류: ${e instanceof Error ? e.message : String(e)}`);
  }
  console.info(`[fastAppend] ${schema}.${table} ${appendedCount}건 일괄 적재`);
  return { applied: true, appendedCount };
}

async function commitSyncIntentsImpl(params: {
  tableName: string;
  dhKey: number;
  shpPath?: string;
  sourceSrsOverride?: string;
  /** usrId(usrName) — 통합 data_log 작업자 */
  logUser?: string | null;
  group?: string | null;
  tableKorName?: string | null;
}): Promise<{
  success: boolean;
  appendedCount: number;
  updatedCount: number;
  removedCount: number;
  keptCount: number;
  error?: string;
}> {
  const tableName = String(params?.tableName ?? '').trim();
  const dhKey = Math.floor(Number(params?.dhKey));
  if (!tableName || !Number.isFinite(dhKey) || dhKey <= 0) {
    return { success: false, appendedCount: 0, updatedCount: 0, removedCount: 0, keptCount: 0, error: 'tableName과 dhKey가 필요합니다.' };
  }
  try {
    const { db } = await import('@/database/db');
    const { sql } = await import('drizzle-orm');
    const safeTbl = tableName.replace(/'/g, "''");

    // 이번 세션(미배정) 또는 이미 이 dhKey에 묶인 미반영 kept만 확정 — 타 이력/이전 회차 kept를 끌어오지 않음
    const keptRes = await db.execute(sql.raw(
      `UPDATE sync_log
       SET sl_applied_at = NOW(), sl_dh_key = ${dhKey}
       WHERE LOWER(sl_table_name) = LOWER('${safeTbl}')
         AND sl_operation = 'kept'
         AND sl_applied_at IS NULL
         AND (sl_dh_key IS NULL OR sl_dh_key = ${dhKey})
       RETURNING sl_key`
    ));
    const keptCount = (keptRes.rows as Array<{ sl_key: number }>).length;

    // 빈 테이블 + 전부 append → ogr2ogr 일괄 적재 (조건·검증 불충족 시 아래 건별 반영으로 진행)
    if (keptCount === 0) {
      let fast: Awaited<ReturnType<typeof tryFastAppendIntoEmptyTable>>;
      try {
        fast = await tryFastAppendIntoEmptyTable({
          tableName,
          dhKey,
          shpPath: params.shpPath,
          sourceSrsOverride: params.sourceSrsOverride,
        });
      } catch (e: unknown) {
        // 적재 전 단계(조건 확인) 예외만 여기로 온다 — 적재 이후 예외는 함수 내부에서 되돌림 처리
        fast = { applied: false, reason: e instanceof Error ? e.message : String(e) };
        console.warn(`[fastAppend] ${tableName} 건너뜀: ${fast.reason}`);
      }
      if (!fast.applied && fast.fatal) {
        return { success: false, appendedCount: 0, updatedCount: 0, removedCount: 0, keptCount, error: fast.reason };
      }
      if (fast.applied) {
        await finishShpDhKeyHistory({
          dhKey,
          tableName,
          logUser: params.logUser,
          group: params.group,
          tableKorName: params.tableKorName,
        });
        return { success: true, appendedCount: fast.appendedCount, updatedCount: 0, removedCount: 0, keptCount };
      }
    }

    const applyIntentRes = await db.execute(sql.raw(
      `SELECT sl_key FROM sync_log
       WHERE LOWER(sl_table_name) = LOWER('${safeTbl}')
         AND sl_operation IN ('append', 'conflict', 'remove')
         AND sl_applied_at IS NULL
         AND (sl_dh_key IS NULL OR sl_dh_key = ${dhKey})
       ORDER BY sl_key`
    ));
    const applyKeys = (applyIntentRes.rows as Array<{ sl_key: number }>).map((r) => r.sl_key);
    let appendedCount = 0;
    let updatedCount = 0;
    let removedCount = 0;
    if (applyKeys.length > 0) {
      const keyList = applyKeys.join(', ');
      await db.execute(sql.raw(
        `UPDATE sync_log SET sl_operation = NULL, sl_dh_key = NULL
         WHERE sl_key IN (${keyList}) AND sl_applied_at IS NULL`
      ));
      const applied = await applySyncEntries({
        slKeys: applyKeys,
        dhKey,
        shpPath: params.shpPath,
        sourceSrsOverride: params.sourceSrsOverride,
      });
      if (!applied.success) {
        return {
          success: false,
          appendedCount: 0,
          updatedCount: 0,
          removedCount: 0,
          keptCount,
          error: applied.error ?? '의도 반영에 실패했습니다.',
        };
      }
      appendedCount = applied.appendedCount;
      updatedCount = applied.updatedCount;
      removedCount = applied.removedCount;
    }

    await finishShpDhKeyHistory({
      dhKey,
      tableName,
      logUser: params.logUser,
      group: params.group,
      tableKorName: params.tableKorName,
    });

    return { success: true, appendedCount, updatedCount, removedCount, keptCount };
  } catch (e: unknown) {
    return {
      success: false,
      appendedCount: 0,
      updatedCount: 0,
      removedCount: 0,
      keptCount: 0,
      error: formatSyncDbError(e),
    };
  }
}

/** 위저드 취소: 테이블별 미반영(applied_at NULL) sync_log만 삭제. 실제 반영분·SHP 파일은 유지 */
async function clearUnappliedSyncLogsImpl(params: {
  tableNames: string[];
}): Promise<{ success: boolean; deletedCount: number; error?: string }> {
  const tableNames = [...new Set((params?.tableNames ?? []).map((n) => String(n ?? '').trim()).filter(Boolean))];
  if (tableNames.length === 0) return { success: true, deletedCount: 0 };
  try {
    const { db } = await import('@/database/db');
    const { sql } = await import('drizzle-orm');
    const list = tableNames.map((n) => `'${n.replace(/'/g, "''").toLowerCase()}'`).join(', ');
    const res = await db.execute(sql.raw(
      `DELETE FROM sync_log
       WHERE LOWER(sl_table_name) IN (${list})
         AND sl_applied_at IS NULL`
    ));
    return { success: true, deletedCount: (res as { rowCount?: number }).rowCount ?? 0 };
  } catch (e: unknown) {
    return { success: false, deletedCount: 0, error: formatSyncDbError(e) };
  }
}

type SyncLogTab = 'all' | 'pending' | 'update' | 'kept' | 'append' | 'remove';

/** 변경 필드 필터 (목록·건수 공통). 선택된 필드가 목록 열에 나타날 수 있는 행만. */
function buildSyncLogFilterClauses(fieldFilters?: string[]): string {
  const fields = [...new Set((fieldFilters ?? []).map((f) => f.trim()).filter(Boolean))];
  if (fields.length === 0) return '';

  const parts: string[] = [];
  const attrFields = fields.filter((f) => f !== 'geom');
  if (attrFields.length > 0) {
    const attrList = attrFields.map((f) => `'${f.replace(/'/g, "''")}'`).join(', ');
    parts.push(`EXISTS (
      SELECT 1 FROM unnest(ARRAY[${attrList}]::text[]) AS f(key)
      WHERE
        (
          sl_old_data IS NOT NULL AND sl_new_data IS NOT NULL
          AND (sl_old_data -> f.key) IS DISTINCT FROM (sl_new_data -> f.key)
        )
        OR (
          sl_old_data IS NULL AND sl_new_data IS NOT NULL AND (sl_new_data ? f.key)
        )
    )`);
  }
  if (fields.includes('geom')) {
    parts.push(`(
      (sl_old_data -> 'geom') IS DISTINCT FROM (sl_new_data -> 'geom')
    )`);
  }
  return ` AND (${parts.join(' OR ')})`;
}

/** 구분 필터 (목록 열 표시값 기준). 탭 조건과 AND. */
type SyncLogOpFilter =
  | 'new'
  | 'conflict' // 호환: 미결 충돌 + 반영 변경
  | 'pending_conflict'
  | 'changed'
  | 'delete'
  | 'kept' // 호환: kept 전체
  | 'kept_new'
  | 'kept_conflict'
  | 'kept_delete';

const SYNC_LOG_OP_FILTER_IDS = new Set<SyncLogOpFilter>([
  'new',
  'conflict',
  'pending_conflict',
  'changed',
  'delete',
  'kept',
  'kept_new',
  'kept_conflict',
  'kept_delete',
]);

function buildSyncLogOpFilterClauses(opFilters?: string[]): string {
  const ops = [...new Set((opFilters ?? []).map((o) => String(o).trim()).filter(Boolean))];
  const selected = ops.filter((o): o is SyncLogOpFilter => SYNC_LOG_OP_FILTER_IDS.has(o as SyncLogOpFilter));
  if (selected.length === 0) return '';

  const parts: string[] = [];
  if (selected.includes('new')) {
    parts.push(`(sl_operation = 'append' OR (sl_operation IS NULL AND sl_old_data IS NULL AND sl_new_data IS NOT NULL))`);
  }
  if (selected.includes('conflict')) {
    parts.push(`(sl_operation = 'conflict' OR (sl_operation IS NULL AND sl_old_data IS NOT NULL AND sl_new_data IS NOT NULL))`);
  }
  if (selected.includes('pending_conflict')) {
    parts.push(`(sl_operation IS NULL AND sl_old_data IS NOT NULL AND sl_new_data IS NOT NULL)`);
  }
  if (selected.includes('changed')) {
    parts.push(`(sl_operation = 'conflict')`);
  }
  if (selected.includes('delete')) {
    parts.push(`(sl_operation = 'remove' OR (sl_operation IS NULL AND sl_old_data IS NOT NULL AND sl_new_data IS NULL))`);
  }
  if (selected.includes('kept')) {
    parts.push(`(sl_operation = 'kept')`);
  }
  if (selected.includes('kept_new')) {
    parts.push(`(sl_operation = 'kept' AND sl_old_data IS NULL AND sl_new_data IS NOT NULL)`);
  }
  if (selected.includes('kept_conflict')) {
    parts.push(`(sl_operation = 'kept' AND sl_old_data IS NOT NULL AND sl_new_data IS NOT NULL)`);
  }
  if (selected.includes('kept_delete')) {
    parts.push(`(sl_operation = 'kept' AND sl_old_data IS NOT NULL AND sl_new_data IS NULL)`);
  }
  return ` AND (${parts.join(' OR ')})`;
}

function buildSyncLogWhere(params: {
  dhKey?: number;
  tableName?: string;
  pendingOnly?: boolean;
  /**
   * true면 이번 위저드 세션(sl_dh_key IS NULL)만.
   * dhKey 없이 tableName만으로 집계할 때 이전 이력 kept가 합산되지 않게 한다.
   */
  currentSessionOnly?: boolean;
  /** true면 sl_dh_key = dhKey만 (이력 조회). OR NULL로 타 세션 미배정 건을 섞지 않음 */
  strictDhKey?: boolean;
  tab?: SyncLogTab;
  fieldFilters?: string[];
  opFilters?: string[];
}): { where: string; error?: string } {
  const { dhKey, tableName, pendingOnly, currentSessionOnly, strictDhKey, tab, fieldFilters, opFilters } = params;
  if (!dhKey && !tableName) return { where: '', error: 'dhKey 또는 tableName이 필요합니다.' };
  const safeTbl = tableName ? tableName.trim().toLowerCase().replace(/'/g, "''") : '';
  const tableEq = safeTbl ? `LOWER(sl_table_name) = '${safeTbl}'` : '';
  let where: string;
  if (dhKey && strictDhKey) {
    // 이력 조회: dhKey만으로 조회 (테이블명 대소문자·정규화 불일치로 빈 목록 나는 것 방지)
    where = `sl_dh_key = ${dhKey}`;
  } else if (dhKey && tableName) {
    where = `(sl_dh_key = ${dhKey} OR sl_dh_key IS NULL) AND ${tableEq}`;
  } else if (dhKey) {
    where = `sl_dh_key = ${dhKey}`;
  } else {
    where = tableEq;
    if (currentSessionOnly) where += ` AND sl_dh_key IS NULL`;
  }
  if (pendingOnly) where += ` AND sl_operation IS NULL`;

  if (tab && tab !== 'all') {
    if (tab === 'pending') where += ` AND sl_operation IS NULL`;
    else if (tab === 'update') where += ` AND sl_operation = 'conflict'`;
    else if (tab === 'kept') where += ` AND sl_operation = 'kept'`;
    else if (tab === 'append') where += ` AND sl_operation = 'append'`;
    else if (tab === 'remove') where += ` AND sl_operation = 'remove'`;
  }
  where += buildSyncLogFilterClauses(fieldFilters);
  where += buildSyncLogOpFilterClauses(opFilters);
  return { where };
}

/** light 응답: geom 좌표 제거 + 변경 여부/타입만 주입해 목록에서 «좌표 변경» 표시 가능 */
function enrichLightSyncLogRow(row: Record<string, unknown>): Record<string, unknown> {
  const geomChanged = row.geom_changed === true || row.geom_changed === 't';
  const oldType = typeof row.old_geom_type === 'string' ? row.old_geom_type : null;
  const newType = typeof row.new_geom_type === 'string' ? row.new_geom_type : null;
  const oldData = (row.sl_old_data as Record<string, unknown> | null) ?? null;
  const newData = (row.sl_new_data as Record<string, unknown> | null) ?? null;

  if (geomChanged) {
    // old가 원래 없으면 null 유지 (빈 {}를 넣으면 목록 구분이 신규→충돌로 오인됨)
    const nextOld = oldData ? { ...oldData } : null;
    const nextNew = newData ? { ...newData } : null;
    if (nextOld) {
      nextOld.geom = oldType && newType && oldType !== newType
        ? { type: oldType }
        : (oldType ? { type: oldType, _changed: 0 } : '좌표 변경');
    }
    if (nextNew) {
      nextNew.geom = oldType && newType && oldType !== newType
        ? { type: newType }
        : (newType ? { type: newType, _changed: 1 } : '좌표 변경');
    }
    row.sl_old_data = nextOld;
    row.sl_new_data = nextNew;
  }

  delete row.geom_changed;
  delete row.old_geom_type;
  delete row.new_geom_type;
  return row;
}

/**
 * 신규 레이어 일괄 import 후 — 현재 테이블 행을 sync_log에 append(반영 완료)로 남긴다.
 * 이력 탭 «이력 조회»에서 신규 import 내용을 볼 수 있게 한다.
 * 동일 dhKey에 이미 로그가 있으면 재삽입하지 않는다.
 */
async function recordNewLayerImportLogsImpl(params: {
  tableName: string;
  dhKey: number;
  sourceSrs?: string | null;
  /** usrId(usrName) — 통합 data_log 작업자 */
  logUser?: string | null;
  group?: string | null;
  tableKorName?: string | null;
}): Promise<{ success: boolean; appendedCount?: number; error?: string }> {
  const tableName = safeTableName(params?.tableName ?? '');
  const dhKey = Math.floor(Number(params?.dhKey));
  if (!tableName) return { success: false, error: 'tableName이 필요합니다.' };
  if (!Number.isFinite(dhKey) || dhKey <= 0) return { success: false, error: 'dhKey가 필요합니다.' };

  const keyField = getKeyFieldName(tableName);
  if (!keyField) {
    return {
      success: false,
      error: `key 필드가 설정되어 있지 않습니다. 레이어 속성정보에서 key를 설정하세요. (${tableName})`,
    };
  }

  try {
    const { db } = await import('@/database/db');
    const { sql } = await import('drizzle-orm');
    const dbSchema = await resolveDefineTableSchema(tableName);

    const existing = await db.execute(sql.raw(
      `SELECT count(*)::int AS cnt FROM sync_log
       WHERE sl_dh_key = ${dhKey}`
    ));
    const existingCnt = (existing.rows as Array<{ cnt: number }>)[0]?.cnt ?? 0;
    if (existingCnt > 0) {
      await finishShpDhKeyHistory({
        dhKey,
        tableName,
        logUser: params.logUser,
        group: params.group,
        tableKorName: params.tableKorName,
      });
      return { success: true, appendedCount: existingCnt };
    }

    const dbColumns = await fetchInfoSchemaColumns(dbSchema, tableName);
    const resolvedKeyDb = resolveSyncedColumn(dbColumns, keyField);
    if (!resolvedKeyDb) {
      return { success: false, error: `key 필드 '${keyField}'가 테이블에 존재하지 않습니다.` };
    }

    let geometryDb: string | null = null;
    try {
      const gCol = await db.execute(sql.raw(
        `SELECT f_geometry_column::text AS col FROM geometry_columns
         WHERE f_table_schema = '${dbSchema}' AND f_table_name = '${tableName}' LIMIT 1`
      ));
      const c = (gCol.rows as Array<{ col: string }>)[0]?.col;
      if (c?.trim()) geometryDb = c.trim();
    } catch {
      geometryDb = null;
    }
    if (!geometryDb && dbColumns.includes('geom')) geometryDb = 'geom';

    const geomPair: SyncColPair | null = geometryDb
      ? { db: geometryDb, sync: geometryDb }
      : null;
    const attrPairs: SyncColPair[] = dbColumns
      .filter(
        (c) =>
          c !== resolvedKeyDb
          && (!geometryDb || c !== geometryDb)
          && c.toLowerCase() !== 'ogc_fid',
      )
      .map((c) => ({ db: c, sync: c }));

    const storeFullGeom = shouldStoreFullHistoryGeom(dbSchema);
    const rowJson = syncLogRowJsonSqlFromPairs('e', attrPairs, geomPair, {
      sourceSrs: params.sourceSrs ?? null,
    });
    const safeKeyField = resolvedKeyDb.replace(/'/g, "''");

    const inserted = await db.execute(sql.raw(
      `WITH ins AS (
       INSERT INTO sync_log (
         sl_dh_key, sl_table_name, sl_key_field, sl_key_value,
         sl_operation, sl_old_data, sl_new_data, sl_applied_at, sl_rolled_back
       )
       SELECT
         ${dhKey},
         '${tableName.replace(/'/g, "''")}',
         '${safeKeyField}',
         btrim(e."${resolvedKeyDb}"::text),
         'append',
         NULL,
         (${rowJson}),
         NOW(),
         false
       FROM ${dbSchema}."${tableName}" e
       WHERE e."${resolvedKeyDb}" IS NOT NULL
         AND btrim(e."${resolvedKeyDb}"::text) <> ''
       RETURNING 1
       )
       SELECT count(*)::int AS cnt FROM ins`
    ));
    const insertedCnt = (inserted.rows as Array<{ cnt: number }>)[0]?.cnt ?? 0;

    if (storeFullGeom && geomPair && insertedCnt > 0) {
      try {
        await db.execute(sql.raw(
          `INSERT INTO sync_log_geom (slg_sl_key, slg_side, slg_geom)
           SELECT sl.sl_key, 'new', e."${geomPair.db}"
           FROM sync_log sl
           JOIN ${dbSchema}."${tableName}" e
             ON e."${resolvedKeyDb}"::text = sl.sl_key_value
           WHERE sl.sl_dh_key = ${dhKey}
             AND sl.sl_table_name = '${tableName.replace(/'/g, "''")}'
             AND sl.sl_operation = 'append'
             AND e."${geomPair.db}" IS NOT NULL
             AND NOT EXISTS (
               SELECT 1 FROM sync_log_geom g
               WHERE g.slg_sl_key = sl.sl_key AND g.slg_side = 'new'
             )
           ON CONFLICT DO NOTHING`
        ));
      } catch (e) {
        console.warn('[seedAppendSyncLogs geom]', e instanceof Error ? e.message : e);
      }
    }

    await finishShpDhKeyHistory({
      dhKey,
      tableName,
      logUser: params.logUser,
      group: params.group,
      tableKorName: params.tableKorName,
    });
    return { success: true, appendedCount: insertedCnt };
  } catch (e: unknown) {
    return { success: false, error: e instanceof Error ? e.message : String(e) };
  }
}

function normalizeSyncLogFieldFilters(raw: unknown): string[] | undefined {
  if (raw == null) return undefined;
  if (Array.isArray(raw)) {
    return raw.map((f) => String(f).trim()).filter(Boolean);
  }
  if (typeof raw === 'string') {
    const s = raw.trim();
    if (!s) return undefined;
    if (s.startsWith('[')) {
      try {
        const parsed = JSON.parse(s) as unknown;
        if (Array.isArray(parsed)) {
          return parsed.map((f) => String(f).trim()).filter(Boolean);
        }
      } catch { /* fall through */ }
    }
    return [s];
  }
  return undefined;
}

/**
 * drizzle는 "Failed query: ..."만 message에 담고 실제 DB 오류는 cause에 둔다.
 * 원인(timeout·연결 고갈 등)이 로그와 응답에 남도록 cause를 풀어서 기록한다.
 */
function describeSyncLogDbError(label: string, e: unknown): string {
  const err = e as { cause?: { message?: string; code?: string } } | null;
  const head = e instanceof Error ? e.message.split('\n')[0] : String(e);
  const cause = err?.cause;
  const causeMsg = cause?.message ? `${cause.code ? `[${cause.code}] ` : ''}${cause.message}` : '';
  console.error(`[${label}] 실패:`, head, causeMsg ? `| 원인: ${causeMsg}` : '', e);
  return causeMsg ? `${head} — 원인: ${causeMsg}` : (e instanceof Error ? e.message : String(e));
}

export async function getSyncLogs(params: {
  dhKey?: number;
  tableName?: string;
  pendingOnly?: boolean;
  /** dhKey 없을 때 이번 세션(sl_dh_key IS NULL)만 집계 */
  currentSessionOnly?: boolean;
  /** 이력 조회 등 — dhKey 일치 행만 */
  strictDhKey?: boolean;
  tab?: SyncLogTab;
  page?: number;
  limit?: number;
  light?: boolean;
  includeCounts?: boolean;
  /** false면 탭 total COUNT 생략(페이지 이동 시 캐시된 total 사용) */
  includeTotal?: boolean;
  /** true면 목록 SELECT 생략, total COUNT만 (푸터 후속 갱신) */
  countOnly?: boolean;
  fieldFilters?: string[];
  /** 구분 필터: new | pending_conflict | changed | delete | kept_new | kept_conflict | kept_delete (+ 호환 conflict | kept) */
  opFilters?: string[];
}): Promise<{
  success: boolean;
  rows: Array<Record<string, unknown>>;
  total?: number;
  page?: number;
  limit?: number;
  counts?: {
    all: number;
    pending: number;
    updated: number;
    kept: number;
    append: number;
    remove: number;
    rolledBack: number;
  };
  error?: string;
}> {
  const {
    dhKey,
    tableName,
    pendingOnly,
    currentSessionOnly = false,
    strictDhKey = false,
    tab,
    page,
    limit,
    light = false,
    includeCounts = false,
    includeTotal = true,
    countOnly = false,
  } = params ?? {};
  const fieldFilters = normalizeSyncLogFieldFilters(params?.fieldFilters);
  const opFilters = Array.isArray(params?.opFilters)
    ? params.opFilters.map((o) => String(o).trim()).filter(Boolean)
    : undefined;

  const built = buildSyncLogWhere({
    dhKey,
    tableName,
    pendingOnly,
    currentSessionOnly,
    strictDhKey,
    tab,
    fieldFilters,
    opFilters,
  });
  if (built.error) return { success: false, rows: [], error: built.error };
  const { where } = built;

  try {
    const { db } = await import('@/database/db');
    const { sql } = await import('drizzle-orm');

    const usePaging = page != null && limit != null && limit > 0;
    const pageNum = usePaging ? Math.max(1, Math.floor(page!)) : 1;
    const pageSize = usePaging ? Math.min(500, Math.max(1, Math.floor(limit!))) : 0;
    const offset = usePaging ? (pageNum - 1) * pageSize : 0;

    /** 푸터용 건수만 필요할 때 — 목록 재조회 없이 COUNT만 */
    if (countOnly) {
      const totalRes = await db.execute(sql.raw(
        `SELECT count(*)::int AS cnt FROM sync_log WHERE ${where}`
      ));
      const total = (totalRes.rows as Array<{ cnt: number }>)[0]?.cnt ?? 0;
      return {
        success: true,
        rows: [],
        total,
        ...(usePaging ? { page: pageNum, limit: pageSize || 50 } : {}),
      };
    }

    const keyValueOrder = `CASE WHEN sl_key_value ~ '^-?[0-9]+(\\.[0-9]+)?$' THEN 0 ELSE 1 END, CASE WHEN sl_key_value ~ '^-?[0-9]+(\\.[0-9]+)?$' THEN sl_key_value::numeric END, sl_key_value, sl_key`;
    const orderBy = tab === 'update'
      ? `CASE WHEN sl_rolled_back THEN 0 ELSE 1 END, ${keyValueOrder}`
      : `CASE WHEN sl_operation IS NULL THEN 0 WHEN sl_operation = 'kept' THEN 2 ELSE 1 END, ${keyValueOrder}`;

    const selectCols = light
      ? `sl_key, sl_dh_key, sl_table_name, sl_key_field, sl_key_value, sl_operation,
         CASE WHEN sl_old_data IS NULL THEN NULL ELSE (sl_old_data - 'geom') END AS sl_old_data,
         CASE WHEN sl_new_data IS NULL THEN NULL ELSE (sl_new_data - 'geom') END AS sl_new_data,
         (${syncLogGeomMetaComparableSql(`sl_old_data -> 'geom'`)} IS DISTINCT FROM ${syncLogGeomMetaComparableSql(`sl_new_data -> 'geom'`)}) AS geom_changed,
         sl_old_data -> 'geom' ->> 'type' AS old_geom_type,
         sl_new_data -> 'geom' ->> 'type' AS new_geom_type,
         sl_applied_at, sl_rolled_back, sl_rolled_back_at, sl_created_at`
      : `sl_key, sl_dh_key, sl_table_name, sl_key_field, sl_key_value, sl_operation,
         sl_old_data, sl_new_data, sl_applied_at, sl_rolled_back, sl_rolled_back_at, sl_created_at`;

    const limitSql = usePaging ? ` LIMIT ${pageSize} OFFSET ${offset}` : '';
    // 목록을 COUNT보다 먼저 — 필터 시 1페이지 데이터를 건수 집계보다 먼저 확보
    const res = await db.execute(sql.raw(
      `SELECT ${selectCols}
       FROM sync_log WHERE ${where} ORDER BY ${orderBy}${limitSql}`
    ));

    let rows = res.rows as Array<Record<string, unknown>>;
    if (light) rows = rows.map((r) => enrichLightSyncLogRow({ ...r }));

    const colCache = new Map<string, SyncColNameMap | null>();
    const colMapFor = async (tableNameRaw: unknown): Promise<SyncColNameMap | null> => {
      const name = String(tableNameRaw ?? '').trim();
      if (!name) return null;
      const key = name.toLowerCase();
      if (colCache.has(key)) return colCache.get(key) ?? null;
      const resolved = await resolveSyncTableWithColumns(name);
      if ('error' in resolved) {
        colCache.set(key, null);
        return null;
      }
      colCache.set(key, resolved.colMap);
      return resolved.colMap;
    };
    for (const row of rows) {
      const colMap = await colMapFor(row.sl_table_name);
      if (!colMap) continue;
      row.sl_old_data = filterJsonDataToTableColumns(row.sl_old_data, colMap);
      row.sl_new_data = filterJsonDataToTableColumns(row.sl_new_data, colMap);
    }

    let counts: {
      all: number;
      pending: number;
      updated: number;
      kept: number;
      append: number;
      remove: number;
      rolledBack: number;
    } | undefined;

    if (includeCounts) {
      const base = buildSyncLogWhere({
        dhKey,
        tableName,
        pendingOnly,
        currentSessionOnly,
        strictDhKey,
        fieldFilters,
      });
      if (base.error) return { success: false, rows: [], error: base.error };
      const countRes = await db.execute(sql.raw(
        `SELECT
           count(*)::int AS all_cnt,
           count(*) FILTER (WHERE sl_operation IS NULL)::int AS pending,
           count(*) FILTER (WHERE sl_operation = 'conflict')::int AS updated,
           count(*) FILTER (WHERE sl_operation = 'kept')::int AS kept,
           count(*) FILTER (WHERE sl_operation = 'append')::int AS append,
           count(*) FILTER (WHERE sl_operation = 'remove')::int AS remove,
           count(*) FILTER (WHERE sl_rolled_back = true)::int AS rolled_back
         FROM sync_log WHERE ${base.where}`
      ));
      const c = (countRes.rows as Array<Record<string, number>>)[0] ?? {};
      counts = {
        all: c.all_cnt ?? 0,
        pending: c.pending ?? 0,
        updated: c.updated ?? 0,
        kept: c.kept ?? 0,
        append: c.append ?? 0,
        remove: c.remove ?? 0,
        rolledBack: c.rolled_back ?? 0,
      };
    }

    let total: number | undefined;
    if (usePaging && includeTotal) {
      const totalRes = await db.execute(sql.raw(
        `SELECT count(*)::int AS cnt FROM sync_log WHERE ${where}`
      ));
      total = (totalRes.rows as Array<{ cnt: number }>)[0]?.cnt ?? 0;
    }

    return {
      success: true,
      rows,
      ...(usePaging ? { total, page: pageNum, limit: pageSize } : {}),
      ...(counts ? { counts } : {}),
    };
  } catch (e: unknown) {
    return { success: false, rows: [], error: describeSyncLogDbError('getSyncLogs', e) };
  }
}

/** sync_log 단건 (상세·미니맵용 full geom 포함) */
export async function getSyncLogDetail(params: {
  slKey: number;
  shpPath?: string;
  /** 미결 행은 sl_dh_key가 NULL일 수 있어 모달 쪽 이력 키로 경로 해석 */
  dhKey?: number;
  /** 비교 시 사용한 소스 좌표계 (위저드에서 선택). .prj 없을 때 필요 */
  sourceSrsOverride?: string;
}): Promise<{ success: boolean; row?: Record<string, unknown>; error?: string }> {
  const slKey = params?.slKey;
  if (!slKey) return { success: false, error: 'slKey가 필요합니다.' };
  try {
    const { db } = await import('@/database/db');
    const { sql } = await import('drizzle-orm');
    const res = await db.execute(sql.raw(
      `SELECT sl_key, sl_dh_key, sl_table_name, sl_key_field, sl_key_value, sl_operation,
              sl_old_data, sl_new_data, sl_applied_at, sl_rolled_back, sl_rolled_back_at, sl_created_at
       FROM sync_log WHERE sl_key = ${slKey} LIMIT 1`
    ));
    const row = (res.rows as Array<Record<string, unknown>>)[0];
    if (!row) return { success: false, error: '항목을 찾을 수 없습니다.' };
    const tableName = String(row.sl_table_name ?? '').trim();
    if (tableName) {
      const resolved = await resolveSyncTableWithColumns(tableName);
      if (!('error' in resolved)) {
        // __rollback_geom / 공간매칭 메타는 colMap에 없으므로 하이드레이트 전에 보존
        const rawOld = row.sl_old_data;
        const rawNew = row.sl_new_data;
        const pickMeta = (raw: unknown, key: string) =>
          raw && typeof raw === 'object' && !Array.isArray(raw)
            ? (raw as Record<string, unknown>)[key]
            : undefined;
        const oldRollback = pickMeta(rawOld, '__rollback_geom');
        const newRollback = pickMeta(rawNew, '__rollback_geom');
        const oldMatchFid = pickMeta(rawOld, SYNC_MATCH_OGC_FID);
        const newMatchFid = pickMeta(rawNew, SYNC_MATCH_OGC_FID);
        const oldMatchSyncFid = pickMeta(rawOld, SYNC_MATCH_SYNC_FID);
        const newMatchSyncFid = pickMeta(rawNew, SYNC_MATCH_SYNC_FID);
        row.sl_old_data = filterJsonDataToTableColumns(row.sl_old_data, resolved.colMap);
        row.sl_new_data = filterJsonDataToTableColumns(row.sl_new_data, resolved.colMap);
        const restore = (target: unknown, key: string, val: unknown) => {
          if (target && typeof target === 'object' && !Array.isArray(target) && val !== undefined) {
            (target as Record<string, unknown>)[key] = val;
          }
        };
        restore(row.sl_old_data, '__rollback_geom', oldRollback);
        restore(row.sl_new_data, '__rollback_geom', newRollback);
        restore(row.sl_old_data, SYNC_MATCH_OGC_FID, oldMatchFid);
        restore(row.sl_new_data, SYNC_MATCH_OGC_FID, newMatchFid);
        restore(row.sl_old_data, SYNC_MATCH_SYNC_FID, oldMatchSyncFid);
        restore(row.sl_new_data, SYNC_MATCH_SYNC_FID, newMatchSyncFid);
      }
    }
    const hydrated = await hydrateSyncLogRowForDetail({
      row,
      shpPathHint: params.shpPath,
      dhKey: params.dhKey,
      sourceSrsOverride: params.sourceSrsOverride,
    });
    if (hydrated.error) {
      // 속성 상세는 보여 주되, 지도만 실패할 수 있음 — 경고는 error로 반환하지 않고 row만
      console.warn('[getSyncLogDetail] geom hydrate:', hydrated.error);
    }
    return { success: true, row: hydrated.row };
  } catch (e: unknown) {
    return { success: false, error: e instanceof Error ? e.message : String(e) };
  }
}

/** 동기화 범위에 실제로 존재하는 구분(표시값)만 반환 — 구분 필터 옵션 */
export async function getSyncLogOpOptions(params: {
  dhKey?: number;
  tableName?: string;
  strictDhKey?: boolean;
  currentSessionOnly?: boolean;
}): Promise<{ success: boolean; options: Array<{ id: string; label: string }>; error?: string }> {
  const built = buildSyncLogWhere({
    dhKey: params?.dhKey,
    tableName: params?.tableName,
    strictDhKey: params?.strictDhKey,
    currentSessionOnly: params?.currentSessionOnly,
  });
  if (built.error) return { success: false, options: [], error: built.error };
  try {
    const { db } = await import('@/database/db');
    const { sql } = await import('drizzle-orm');
    const res = await db.execute(sql.raw(
      `SELECT
         count(*) FILTER (
           WHERE sl_operation = 'append'
              OR (sl_operation IS NULL AND sl_old_data IS NULL AND sl_new_data IS NOT NULL)
         )::int AS n_new,
         count(*) FILTER (
           WHERE sl_operation IS NULL AND sl_old_data IS NOT NULL AND sl_new_data IS NOT NULL
         )::int AS n_pending_conflict,
         count(*) FILTER (WHERE sl_operation = 'conflict')::int AS n_changed,
         count(*) FILTER (
           WHERE sl_operation = 'remove'
              OR (sl_operation IS NULL AND sl_old_data IS NOT NULL AND sl_new_data IS NULL)
         )::int AS n_delete,
         count(*) FILTER (
           WHERE sl_operation = 'kept' AND sl_old_data IS NULL AND sl_new_data IS NOT NULL
         )::int AS n_kept_new,
         count(*) FILTER (
           WHERE sl_operation = 'kept' AND sl_old_data IS NOT NULL AND sl_new_data IS NOT NULL
         )::int AS n_kept_conflict,
         count(*) FILTER (
           WHERE sl_operation = 'kept' AND sl_old_data IS NOT NULL AND sl_new_data IS NULL
         )::int AS n_kept_delete
       FROM sync_log
       WHERE ${built.where}`
    ));
    const row = (res.rows as Array<Record<string, number>>)[0] ?? {};
    const candidates: Array<{ id: SyncLogOpFilter; label: string; count: number }> = [
      { id: 'new', label: '신규', count: Number(row.n_new ?? 0) },
      { id: 'pending_conflict', label: '충돌', count: Number(row.n_pending_conflict ?? 0) },
      { id: 'changed', label: '변경', count: Number(row.n_changed ?? 0) },
      { id: 'delete', label: '삭제', count: Number(row.n_delete ?? 0) },
      { id: 'kept_new', label: '미추가', count: Number(row.n_kept_new ?? 0) },
      { id: 'kept_conflict', label: '유지', count: Number(row.n_kept_conflict ?? 0) },
      { id: 'kept_delete', label: '미삭제', count: Number(row.n_kept_delete ?? 0) },
    ];
    return {
      success: true,
      options: candidates.filter((c) => c.count > 0).map(({ id, label }) => ({ id, label })),
    };
  } catch (e: unknown) {
    return { success: false, options: [], error: describeSyncLogDbError('getSyncLogOpOptions', e) };
  }
}

/** 동기화 범위 내 목록(변경 필드 열)에 실제로 나타나는 필드명 */
export async function getSyncLogFieldNames(params: {
  dhKey?: number;
  tableName?: string;
}): Promise<{ success: boolean; fields: string[]; error?: string }> {
  const built = buildSyncLogWhere({ dhKey: params?.dhKey, tableName: params?.tableName });
  if (built.error) return { success: false, fields: [], error: built.error };
  const whereS = built.where.replace(/\bsl_/g, 's.sl_');
  try {
    const { db } = await import('@/database/db');
    const { sql } = await import('drizzle-orm');
    // buildFlatRows와 동일: 충돌·유지는 값이 다른 키만, 신규는 new 속성 전부, geom은 좌표/타입 변경 시
    const res = await db.execute(sql.raw(
      `SELECT key FROM (
         SELECT DISTINCT key FROM (
           -- 변경·유지(old+new): 값이 다른 속성만
           SELECT k.key
           FROM sync_log s
           CROSS JOIN LATERAL jsonb_object_keys(
             (COALESCE(s.sl_old_data, '{}'::jsonb) - 'geom' - 'ogc_fid' - '__rollback_geom' - '${SYNC_MATCH_OGC_FID}' - '${SYNC_MATCH_SYNC_FID}')
             || (COALESCE(s.sl_new_data, '{}'::jsonb) - 'geom' - 'ogc_fid' - '__rollback_geom' - '${SYNC_MATCH_OGC_FID}' - '${SYNC_MATCH_SYNC_FID}')
           ) AS k(key)
           WHERE ${whereS}
             AND s.sl_old_data IS NOT NULL
             AND s.sl_new_data IS NOT NULL
             AND (s.sl_old_data -> k.key) IS DISTINCT FROM (s.sl_new_data -> k.key)
           UNION ALL
           -- 신규(append/pending new): new 속성 전부
           SELECT jsonb_object_keys(
             COALESCE(s.sl_new_data, '{}'::jsonb) - 'geom' - 'ogc_fid' - '__rollback_geom' - '${SYNC_MATCH_OGC_FID}' - '${SYNC_MATCH_SYNC_FID}'
           ) AS key
           FROM sync_log s
           WHERE ${whereS}
             AND s.sl_old_data IS NULL
             AND s.sl_new_data IS NOT NULL
         ) keys
         WHERE key IS NOT NULL AND key <> ''
         UNION
         SELECT 'geom' AS key
         WHERE EXISTS (
           SELECT 1 FROM sync_log
           WHERE ${built.where}
             AND (${syncLogGeomMetaComparableSql(`sl_old_data -> 'geom'`)} IS DISTINCT FROM ${syncLogGeomMetaComparableSql(`sl_new_data -> 'geom'`)})
         )
       ) t
       ORDER BY key`
    ));
    const fields = (res.rows as Array<{ key: string }>).map((r) => r.key).filter(Boolean);
    const tableName = String(params?.tableName ?? '').trim();
    if (!tableName) return { success: true, fields };
    const resolved = await resolveSyncTableWithColumns(tableName);
    if ('error' in resolved) return { success: true, fields };
    const filtered = fields.filter((f) => resolved.colMap.has(f.toLowerCase()));
    return { success: true, fields: filtered };
  } catch (e: unknown) {
    return { success: false, fields: [], error: describeSyncLogDbError('getSyncLogFieldNames', e) };
  }
}

/** 미결 sync_log 키만 조회 (전체 반영/유지용, JSONB 제외). 구분·변경 필드 필터 있으면 해당 범위만. */
export async function getSyncLogPendingKeys(params: {
  dhKey?: number;
  tableName?: string;
  fieldFilters?: string[];
  opFilters?: string[];
}): Promise<{ success: boolean; keys: number[]; error?: string }> {
  const fieldFilters = normalizeSyncLogFieldFilters(params?.fieldFilters);
  const opFilters = Array.isArray(params?.opFilters)
    ? params.opFilters.map((o) => String(o).trim()).filter(Boolean)
    : undefined;
  const built = buildSyncLogWhere({
    dhKey: params?.dhKey,
    tableName: params?.tableName,
    pendingOnly: true,
    fieldFilters,
    opFilters,
  });
  if (built.error) return { success: false, keys: [], error: built.error };
  try {
    const { db } = await import('@/database/db');
    const { sql } = await import('drizzle-orm');
    const res = await db.execute(sql.raw(
      `SELECT sl_key FROM sync_log WHERE ${built.where} ORDER BY sl_key`
    ));
    const keys = (res.rows as Array<{ sl_key: number }>).map((r) => r.sl_key);
    return { success: true, keys };
  } catch (e: unknown) {
    return { success: false, keys: [], error: e instanceof Error ? e.message : String(e) };
  }
}

/** 행 단위 롤백: 반영된 sync_log 항목을 되돌림 */
export async function rollbackSyncRows(params: {
  slKeys: number[];
}): Promise<{ success: boolean; rolledBackCount: number; error?: string }> {
  const slKeys = params?.slKeys;
  if (!slKeys?.length) return { success: false, rolledBackCount: 0, error: 'slKeys가 필요합니다.' };

  try {
    const { db } = await import('@/database/db');
    const { sql } = await import('drizzle-orm');

    const keyList = slKeys.join(', ');
    const logRes = await db.execute(sql.raw(
      `SELECT sl_key, sl_table_name, sl_key_field, sl_key_value, sl_operation, sl_old_data, sl_new_data
       FROM sync_log WHERE sl_key IN (${keyList})
         AND sl_rolled_back = false
         AND sl_operation IS NOT NULL
         AND sl_applied_at IS NOT NULL
       ORDER BY sl_key DESC`
    ));
    const logs = logRes.rows as Array<{
      sl_key: number; sl_table_name: string; sl_key_field: string;
      sl_key_value: string; sl_operation: string;
      sl_old_data: Record<string, unknown> | null; sl_new_data: Record<string, unknown> | null;
    }>;

    if (logs.length === 0) return { success: true, rolledBackCount: 0 };

    let rolledBackCount = 0;
    const tableCache = new Map<string, { fq: string; colMap: SyncColNameMap }>();
    const resolveTable = async (tbl: string): Promise<{ fq: string; colMap: SyncColNameMap } | { error: string }> => {
      const key = tbl.toLowerCase();
      const cached = tableCache.get(key);
      if (cached) return cached;
      const resolved = await resolveSyncTableForWrite(tbl);
      if ('error' in resolved) return resolved;
      const entry = { fq: resolved.fq, colMap: resolved.colMap };
      tableCache.set(key, entry);
      return entry;
    };

    for (const log of logs) {
      const { sl_table_name: tbl, sl_key_field: kf, sl_key_value: kv, sl_operation: op } = log;
      if (op === 'kept') continue;
      const tableOrErr = await resolveTable(tbl);
      if ('error' in tableOrErr) {
        return { success: false, rolledBackCount: 0, error: tableOrErr.error };
      }
      const { fq, colMap } = tableOrErr;
      const keyCol = colMap.get(kf.toLowerCase()) ?? kf;

      const oldPrepared = await prepareSyncDataForDbWrite({
        data: log.sl_old_data,
        side: 'old',
        keyValue: kv,
        liveFq: fq,
        liveGeomCol: colMap.get('geom') ?? 'geom',
        liveKeyCol: keyCol,
        slKey: log.sl_key,
      });
      if (oldPrepared.error && log.sl_old_data && isSyncGeomMeta(log.sl_old_data.geom)
        && log.sl_old_data.__rollback_geom == null) {
        return { success: false, rolledBackCount: 0, error: oldPrepared.error };
      }
      const oldData = oldPrepared.data;

      if (op === 'append') {
        const whereSql = syncRowTargetWhereSql({
          keyCol, keyValue: kv, oldData: log.sl_old_data, newData: log.sl_new_data,
          ogcFidCol: colMap.get('ogc_fid') ?? 'ogc_fid',
        });
        await db.execute(sql.raw(
          `DELETE FROM ${fq} WHERE ${whereSql}`
        ));
      } else if (op === 'conflict' && oldData) {
        const cols = filterColsToTable(Object.keys(oldData), colMap, [kf]);
        if (cols.length > 0) {
          const setClauses = cols.map((c) => `"${c}" = ${sqlVal(c, pickSyncDataVal(oldData, c))}`).join(', ');
          const whereSql = syncRowTargetWhereSql({
            keyCol, keyValue: kv, oldData: log.sl_old_data, newData: log.sl_new_data,
            ogcFidCol: colMap.get('ogc_fid') ?? 'ogc_fid',
          });
          await db.execute(sql.raw(
            `UPDATE ${fq} SET ${setClauses} WHERE ${whereSql}`
          ));
        }
      } else if (op === 'remove' && oldData) {
        const cols = filterColsToTable(Object.keys(oldData), colMap);
        if (cols.length === 0) {
          return { success: false, rolledBackCount: 0, error: `롤백(재삽입)할 컬럼이 없습니다. (${tbl})` };
        }
        const colNames = cols.map((c) => `"${c}"`).join(', ');
        const vals = cols.map((c) => sqlVal(c, pickSyncDataVal(oldData, c))).join(', ');
        await db.execute(sql.raw(
          `INSERT INTO ${fq} (${colNames}) VALUES (${vals})`
        ));
      }

      await db.execute(sql.raw(
        `UPDATE sync_log SET sl_rolled_back = true, sl_rolled_back_at = NOW() WHERE sl_key = ${log.sl_key}`
      ));
      rolledBackCount++;
    }

    return { success: true, rolledBackCount };
  } catch (e: unknown) {
    return { success: false, rolledBackCount: 0, error: formatSyncDbError(e) };
  }
}

/**
 * 롤백된(sl_rolled_back=true) 항목을 다시 적용한다.
 * sl_operation 기준으로 INSERT/UPDATE/DELETE 수행 후 sl_rolled_back 해제.
 */
export async function reapplySyncRows(params: {
  slKeys: number[];
  shpPath?: string;
}): Promise<{ success: boolean; reappliedCount: number; error?: string }> {
  const slKeys = params?.slKeys;
  if (!slKeys?.length) return { success: false, reappliedCount: 0, error: 'slKeys가 필요합니다.' };

  const syncTemps = new Map<string, SyncHydrateTemp>();
  try {
    const { db } = await import('@/database/db');
    const { sql } = await import('drizzle-orm');

    const keyList = slKeys.join(', ');
    const logRes = await db.execute(sql.raw(
      `SELECT sl_key, sl_dh_key, sl_table_name, sl_key_field, sl_key_value, sl_operation, sl_old_data, sl_new_data
       FROM sync_log WHERE sl_key IN (${keyList}) AND sl_rolled_back = true AND sl_operation IN ('append','conflict','remove') ORDER BY sl_key`
    ));
    const logs = logRes.rows as Array<{
      sl_key: number; sl_dh_key: number | null; sl_table_name: string; sl_key_field: string;
      sl_key_value: string; sl_operation: string;
      sl_old_data: Record<string, unknown> | null; sl_new_data: Record<string, unknown> | null;
    }>;

    if (logs.length === 0) return { success: true, reappliedCount: 0 };

    for (const log of logs) {
      const nd = log.sl_new_data;
      if (!nd || !isSyncGeomMeta(nd.geom)) continue;
      const tbl = log.sl_table_name;
      if (syncTemps.has(tbl.toLowerCase())) continue;
      const shpPath = await resolveShpPathForSync({
        dhKey: log.sl_dh_key,
        tableName: tbl,
        shpPathHint: params.shpPath,
      });
      if (!shpPath) {
        return { success: false, reappliedCount: 0, error: `SHP 경로를 찾을 수 없습니다. (${tbl})` };
      }
      const imported = await importShpToSyncTempForHydrate({
        pathOrResult: shpPath,
        tableName: tbl,
        keyField: log.sl_key_field,
        sourceSrsOverride: syncGeomMetaSrs(nd.geom),
      });
      if (!imported.success) return { success: false, reappliedCount: 0, error: imported.error };
      syncTemps.set(tbl.toLowerCase(), imported.temp);
    }

    let reappliedCount = 0;
    const tableCache = new Map<string, { fq: string; colMap: SyncColNameMap }>();
    const resolveTable = async (tbl: string): Promise<{ fq: string; colMap: SyncColNameMap } | { error: string }> => {
      const key = tbl.toLowerCase();
      const cached = tableCache.get(key);
      if (cached) return cached;
      const resolved = await resolveSyncTableForWrite(tbl);
      if ('error' in resolved) return resolved;
      const entry = { fq: resolved.fq, colMap: resolved.colMap };
      tableCache.set(key, entry);
      return entry;
    };

    for (const log of logs) {
      const { sl_table_name: tbl, sl_key_field: kf, sl_key_value: kv, sl_operation: op } = log;
      const tableOrErr = await resolveTable(tbl);
      if ('error' in tableOrErr) {
        return { success: false, reappliedCount: 0, error: tableOrErr.error };
      }
      const { fq, colMap } = tableOrErr;
      const keyCol = colMap.get(kf.toLowerCase()) ?? kf;
      const syncTemp = syncTemps.get(tbl.toLowerCase()) ?? null;

      const newPrepared = await prepareSyncDataForDbWrite({
        data: log.sl_new_data,
        side: 'new',
        keyValue: kv,
        syncTemp,
        slKey: log.sl_key,
      });
      if (newPrepared.error && log.sl_new_data && isSyncGeomMeta(log.sl_new_data.geom)) {
        return { success: false, reappliedCount: 0, error: newPrepared.error };
      }
      const newData = newPrepared.data;

      if (op === 'append' && newData) {
        const insertData: Record<string, unknown> = { ...newData };
        let cols = filterColsToTable(Object.keys(newData), colMap);
        insertData[keyCol] = syncInsertKeyValue(kf, kv);
        if (!cols.some((c) => c.toLowerCase() === keyCol.toLowerCase())) {
          cols = [...cols, keyCol];
        }
        if (cols.length === 0) {
          return { success: false, reappliedCount: 0, error: `다시 적용할 컬럼이 없습니다. (${tbl})` };
        }
        const colNames = cols.map((c) => `"${c}"`).join(', ');
        const vals = cols.map((c) => sqlVal(c, pickSyncDataVal(insertData, c))).join(', ');
        await db.execute(sql.raw(`INSERT INTO ${fq} (${colNames}) VALUES (${vals})`));
      } else if (op === 'conflict' && newData) {
        const cols = filterColsToTable(Object.keys(newData), colMap, [kf]);
        if (cols.length > 0) {
          const setClauses = cols.map((c) => `"${c}" = ${sqlVal(c, pickSyncDataVal(newData, c))}`).join(', ');
          const whereSql = syncRowTargetWhereSql({
            keyCol, keyValue: kv, oldData: log.sl_old_data, newData: log.sl_new_data,
            ogcFidCol: colMap.get('ogc_fid') ?? 'ogc_fid',
          });
          await db.execute(sql.raw(
            `UPDATE ${fq} SET ${setClauses} WHERE ${whereSql}`
          ));
        }
      } else if (op === 'remove') {
        const whereSql = syncRowTargetWhereSql({
          keyCol, keyValue: kv, oldData: log.sl_old_data, newData: log.sl_new_data,
          ogcFidCol: colMap.get('ogc_fid') ?? 'ogc_fid',
        });
        await db.execute(sql.raw(
          `DELETE FROM ${fq} WHERE ${whereSql}`
        ));
      }

      await db.execute(sql.raw(
        `UPDATE sync_log SET sl_rolled_back = false, sl_rolled_back_at = NULL WHERE sl_key = ${log.sl_key}`
      ));
      reappliedCount++;
    }

    return { success: true, reappliedCount };
  } catch (e: unknown) {
    return { success: false, reappliedCount: 0, error: formatSyncDbError(e) };
  } finally {
    for (const temp of syncTemps.values()) {
      await dropShpSyncTempTable(temp.dbSchema, temp.syncTableName);
    }
  }
}

/**
 * SHP 파일에서 특정 키 값의 행 데이터를 읽어온다.
 * kept 항목에 sl_new_data가 없을 때 SHP에서 직접 값을 조회하는 용도.
 */
export async function readShpValues(params: {
  shpPath: string;
  tableName: string;
  keyField: string;
  keyValues: string[];
}): Promise<{ success: boolean; rows: Record<string, Record<string, unknown>>; error?: string }> {
  const { shpPath, tableName, keyField, keyValues } = params ?? {};
  if (!shpPath || !tableName || !keyField || !keyValues?.length) {
    return { success: false, rows: {}, error: '필수 파라미터가 누락되었습니다.' };
  }

  const absolutePath = path.join(getGgnrDataDir(), shpPath.replace(/\//g, path.sep));
  const syncTableName = `_sync_shpread_${tableName}`;

  try { await fs.stat(absolutePath); } catch {
    return { success: false, rows: {}, error: 'SHP 파일을 찾을 수 없습니다.' };
  }

  const dir = path.dirname(absolutePath);
  const basename = path.basename(shpPath, '.shp');
  const resolvedSrs = await resolveShpSrs(dir, basename);
  const sourceSrs = resolvedSrs.sourceSrs;
  const targetSrs = shpTargetSrsForTable(tableName, resolvedSrs.targetSrs);
  const sourceSrsError = resolvedSrs.sourceSrsError;
  const srsArgs = ogrSrsTransformArgs(sourceSrs, targetSrs);
  if (!srsArgs) {
    return { success: false, rows: {}, error: sourceSrsError ?? SOURCE_SRS_UNKNOWN_KO };
  }
  const dbfEncoding = resolveShapefileDbfEncoding(dir, basename);

  const dbCfg = getDbConfig();
  const pgConn = `PG:host=${dbCfg.host} port=${dbCfg.port} dbname=${dbCfg.database} user=${dbCfg.user} password=${dbCfg.password}`;

  let syncImportAttempted = false;
  try {
    const prepared = await prepareShpWithValidDbfFieldNames(absolutePath);
    let importRes: { code: number; stderr: string };
    try {
      importRes = await runOgr2ogr([
        '-f', 'PostgreSQL', pgConn, prepared.shpPath,
        '-oo', `ENCODING=${dbfEncoding}`,
        '-nlt', 'PROMOTE_TO_MULTI',
        '-nln', `layer.${syncTableName}`,
        ...srsArgs,
        '-lco', 'GEOMETRY_NAME=geom',
        '-overwrite',
      ]);
    } finally {
      await prepared.cleanup();
    }
    syncImportAttempted = true;

    if (importRes.code !== 0) {
      const stderr = importRes.stderr ?? '';
      const noSourceCrs =
        /no coordinate system|Use -s_srs|Can't transform coordinates/i.test(stderr);
      return {
        success: false,
        rows: {},
        error: noSourceCrs
          ? (sourceSrsError ?? SOURCE_SRS_UNKNOWN_KO)
          : `SHP import 실패: ${stderr}`,
      };
    }

    const { db } = await import('@/database/db');
    const { sql } = await import('drizzle-orm');

    const kvList = keyValues.map((k) => `'${k.replace(/'/g, "''")}'`).join(', ');
    const res = await db.execute(sql.raw(
      `SELECT row_to_json(t.*)::jsonb AS data, t."${keyField}"::text AS kv
       FROM layer."${syncTableName}" t
       WHERE t."${keyField}"::text IN (${kvList})`
    ));

    const result: Record<string, Record<string, unknown>> = {};
    for (const r of res.rows as Array<{ data: Record<string, unknown>; kv: string }>) {
      result[r.kv] = r.data;
    }

    return { success: true, rows: result };
  } catch (e: unknown) {
    return { success: false, rows: {}, error: e instanceof Error ? e.message : String(e) };
  } finally {
    if (syncImportAttempted) {
      await dropShpSyncTempTable('layer', syncTableName);
    }
  }
}

/**
 * layer 스키마 테이블을 Shapefile로 내보낸 뒤 zip 버퍼로 반환.
 * Excel 데이터 상태 탭·레이어 관리·관망조회 등에서 SHP 다운로드용.
 * `sql`이 있으면 해당 SELECT로 필터 내보내기(서버에서만 조립).
 * 기본 출력 좌표계는 EPSG:5181. `targetSrs`로 변경 가능(관망조회 등).
 */
export async function exportLayerTableToShp(params: {
  tableName: string;
  schema?: 'layer' | 'public_layer';
  /** ogr2ogr -sql — 미지정 시 테이블 전체 */
  sql?: string | null;
  /** 출력 SHP 레이어명(-nln). 기본 tableName */
  layerName?: string | null;
  /** ogr2ogr -t_srs. 미지정 시 EPSG:5181 */
  targetSrs?: string | null;
  /**
   * `files`면 zip 대신 SHP 구성 파일 목록 반환(관망조회 다수 레이어 폴더 묶음용).
   * 기본 `zip`.
   */
  output?: 'zip' | 'files';
  /** 진행 안내 — 원문 로그가 아닌 정제 문구를 넘김 */
  onProgress?: (message: string) => void;
  /** 진행 문구에 쓸 한글명 (없으면 tableName) */
  progressLabel?: string | null;
}): Promise<{
  success: boolean;
  zipBuffer?: Buffer;
  files?: Array<{ name: string; buffer: Buffer }>;
  error?: string;
}> {
  const tableName = (params?.tableName ?? '').trim().replace(/[^a-zA-Z0-9_]/g, '_') || undefined;
  if (!tableName) return { success: false, error: 'tableName이 필요합니다.' };
  const schema = params?.schema === 'public_layer' ? 'public_layer' : 'layer';
  const sqlOpt = String(params?.sql ?? '').trim();
  const nln = String(params?.layerName ?? tableName)
    .trim()
    .replace(/[^a-zA-Z0-9_]/g, '_') || tableName;
  const rawTarget = String(params?.targetSrs ?? '').trim().toUpperCase();
  const targetSrs =
    /^EPSG:\d+$/.test(rawTarget) ? rawTarget : 'EPSG:5181';
  const progressName =
    String(params.progressLabel ?? '').trim() || tableName;
  const report = (message: string) => {
    try {
      params.onProgress?.(message);
    } catch {
      /* ignore */
    }
  };

  const tmpBase = path.join(getGgnrDataDir(), 'tmp');
  const tempDir = path.join(tmpBase, `shp_export_${schema}_${nln}_${Date.now()}`);
  const outShp = path.join(tempDir, `${nln}.shp`);

  try {
    await fs.mkdir(tempDir, { recursive: true });
  } catch (e) {
    return { success: false, error: e instanceof Error ? e.message : String(e) };
  }

  report(`${progressName} SHP 변환 중…`);

  const dbCfg = getDbConfig();
  const pgConn = `PG:host=${dbCfg.host} port=${dbCfg.port} dbname=${dbCfg.database} user=${dbCfg.user} password=${dbCfg.password}`;
  const layerTable = `${schema}.${tableName}`;
  /** 국내 SHP·엑셀은 CP949. DBF 헤더 언어 ID 77이 한글 코드페이지다. */
  const dbfEncoding = 'CP949';
  const ogrEnv = { SHAPE_ENCODING: dbfEncoding };

  /**
   * public_layer.jijuk 등: geometry_columns SRID=0인데 실제 좌표는 5181 → -s_srs로 소스 고정.
   * layer 스키마(엑셀 등 4326→5181 저장)는 DB 메타 SRID를 따름.
   */
  const ogrBase: string[] = [
    '--config', 'SHAPE_ENCODING', dbfEncoding,
    '-f', 'ESRI Shapefile',
    '-lco', 'ENCODING=LDID/77',
    '-nln', nln,
    outShp,
    pgConn,
  ];
  if (sqlOpt) {
    ogrBase.push('-sql', sqlOpt);
  } else {
    ogrBase.push(layerTable);
  }
  if (schema === 'public_layer') {
    ogrBase.push('-s_srs', 'EPSG:5181');
  }
  ogrBase.push('-t_srs', targetSrs, '-skipfailures', '-dim', '2');
  const result = await runOgr2ogr(ogrBase, ogrEnv);

  let shpSize = 0;
  try {
    shpSize = (await fs.stat(outShp)).size;
  } catch {
    shpSize = 0;
  }
  if (shpSize < 100) {
    await fs.rm(tempDir, { recursive: true, force: true }).catch(() => {});
    await fs.mkdir(tempDir, { recursive: true }).catch(() => {});
    const sql =
      sqlOpt ||
      `SELECT * FROM ${schema}."${tableName}" WHERE geom IS NOT NULL AND ST_IsValid(geom)`;
    const retryArgs: string[] = [
      '--config', 'SHAPE_ENCODING', dbfEncoding,
      '-f', 'ESRI Shapefile',
      '-lco', 'ENCODING=LDID/77',
      '-nln', nln,
      outShp,
      pgConn,
      '-sql', sql,
    ];
    if (schema === 'public_layer') {
      retryArgs.push('-s_srs', 'EPSG:5181');
    }
    retryArgs.push('-t_srs', targetSrs, '-skipfailures', '-dim', '2');
    const result2 = await runOgr2ogr(retryArgs, ogrEnv);
    try {
      shpSize = (await fs.stat(outShp)).size;
    } catch {
      shpSize = 0;
    }
    if (shpSize < 100) {
      await fs.rm(tempDir, { recursive: true, force: true }).catch(() => {});
      const tail = (result2.stderr ?? result.stderr ?? '').trim() || `ogr2ogr 코드 ${result2.code}`;
      return {
        success: false,
        error: `SHP 생성 실패. ${tail}`,
      };
    }
    if (result2.code !== 0) {
      console.warn(`[exportLayerTableToShp] ${schema}.${nln} 2차(SQL) ogr2ogr exit ${result2.code} (일부 행 생략)`);
    }
  } else if (result.code !== 0) {
    console.warn(`[exportLayerTableToShp] ${schema}.${nln} ogr2ogr exit ${result.code} (일부 행 생략, shp ${shpSize}b)`);
  }

  await fs.writeFile(path.join(tempDir, `${nln}.cpg`), `${dbfEncoding}\n`, 'utf8');

  if (params.output === 'files') {
    const names = await fs.readdir(tempDir);
    const files: Array<{ name: string; buffer: Buffer }> = [];
    for (const name of names) {
      const full = path.join(tempDir, name);
      const st = await fs.stat(full);
      if (!st.isFile()) continue;
      files.push({ name, buffer: await fs.readFile(full) });
    }
    await fs.rm(tempDir, { recursive: true, force: true }).catch(() => {});
    await fs.mkdir(tmpBase, { recursive: true }).catch(() => {});
    if (files.length === 0) {
      return { success: false, error: 'SHP 파일이 비어 있습니다.' };
    }
    console.log(`[exportLayerTableToShp] ${tableName} files ${files.length}`);
    report(`${progressName} SHP 파일 준비됨 (${files.length}개)`);
    return { success: true, files };
  }

  report(`${progressName} 압축 중…`);
  const chunks: Buffer[] = [];
  const archive = archiver('zip', { zlib: { level: 9 } });
  const out = new PassThrough();
  out.on('data', (c: Buffer) => chunks.push(c));
  archive.on('error', (err: unknown) => {
    console.error('[exportLayerTableToShp] archiver error:', err);
  });
  archive.pipe(out);
  archive.directory(tempDir, false);
  await archive.finalize();
  await finished(out);
  const zipBuffer = Buffer.concat(chunks);
  console.log(`[exportLayerTableToShp] ${tableName} zip ${zipBuffer.length} bytes`);
  report(`${progressName} 압축 완료`);

  await fs.rm(tempDir, { recursive: true, force: true }).catch(() => {});
  await fs.mkdir(tmpBase, { recursive: true }).catch(() => {});

  return { success: true, zipBuffer };
}

/*
 * 백그라운드 반영·이력 복사와 겹치지 않도록 감싼 공개 진입점.
 * - 업로드 작업 실행 중에는 통합 이력 복사가 양보
 * - 이전 업로드 반영이 끝나지 않은 테이블은 비교·스키마 재생성 차단, 미반영 정리 제외
 */

export async function processShpBatch(params: Parameters<typeof processShpBatchImpl>[0]) {
  return withShpForeground(() => processShpBatchImpl(params));
}

export async function resolveShpSchemaMismatch(
  params: Parameters<typeof resolveShpSchemaMismatchImpl>[0]
): ReturnType<typeof resolveShpSchemaMismatchImpl> {
  const tableName = shpTableNameFromRelPath(String(params?.pathOrResult ?? '').trim());
  if (tableName && isShpTableFinalizing(tableName)) {
    return { success: false, error: shpFinalizingError(tableName) };
  }
  return withShpForeground(() => resolveShpSchemaMismatchImpl(params));
}

export async function compareShpWithTable(
  params: Parameters<typeof compareShpWithTableImpl>[0]
): Promise<CompareResult> {
  const tableName = shpTableNameFromRelPath(String(params?.pathOrResult ?? '').trim());
  if (tableName && isShpTableFinalizing(tableName)) {
    return {
      success: false,
      appendCount: 0,
      conflictCount: 0,
      removeCount: 0,
      unchangedCount: 0,
      conflicts: [],
      removes: [],
      error: shpFinalizingError(tableName),
    };
  }
  return withShpForeground(() => compareShpWithTableImpl(params));
}

export async function clearUnappliedSyncLogs(params: Parameters<typeof clearUnappliedSyncLogsImpl>[0]) {
  const names = (params?.tableNames ?? []).filter((n) => !isShpTableFinalizing(String(n ?? '')));
  return clearUnappliedSyncLogsImpl({ ...params, tableNames: names });
}

export async function commitSyncIntents(params: Parameters<typeof commitSyncIntentsImpl>[0]) {
  try {
    return await withShpForeground(() => commitSyncIntentsImpl(params));
  } finally {
    await endShpFinalize({ tableNames: [String(params?.tableName ?? '')] });
  }
}

export async function recordNewLayerImportLogs(params: Parameters<typeof recordNewLayerImportLogsImpl>[0]) {
  try {
    return await withShpForeground(() => recordNewLayerImportLogsImpl(params));
  } finally {
    await endShpFinalize({ tableNames: [String(params?.tableName ?? '')] });
  }
}


