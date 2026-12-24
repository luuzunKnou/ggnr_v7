/**
 * 관망조회 — layer.wtl_* 조회 전용 (목록·상세·필터 옵션)
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { PassThrough } from 'node:stream';
import { finished } from 'node:stream/promises';
import archiver from 'archiver';
import { sql } from 'drizzle-orm';
import db from '@/database/db';
import { getEmdGeometry, getRiGeometry } from './devTestService';
import {
  RELATED_CHILD_BY_PARENT,
  RELATED_CHILD_BIZ_NAME_FIELD_BY_TABLE,
  relatedChildMatchByBizName,
} from '@/app/(pages)/map/_mapContents/layerClickDetail/layerClickDetailRelatedConfig';
import {
  getWtlNetLayerDef,
  isWtlNetZoneLayerKey,
  isWtlSupplyZoneOrSubzoneLayerDef,
  keywordColsFromNameExpr,
  wtlNetSaaSql,
  type WtlNetGeomKind,
  type WtlNetLayerDef,
} from '@/app/(pages)/map/_mapContents/wtlAdmin/networkMap/wtlNetworkLayerCatalog';
import {
  buildWtlNetMapSourcesFromRows,
  isWtlNetMapGroup,
  toWtlNetMapSourceDef,
  listWtlNetSameKorTables,
  listWtlNetSameKorTablesInGroup,
  wtlNetKorNameForTable,
  type WtlNetMapSourceDef,
  type WtlNetMapSourceId,
  type WtlNetMapSourcePayload,
} from '@/app/(pages)/map/_mapContents/wtlAdmin/networkMap/wtlNetworkMapSources';
import type {
  WtlNetworkAxisMode,
  WtlNetworkDipFilterOptions,
  WtlNetworkDipMatrix,
  WtlNetworkDipMatrixParams,
  WtlNetworkDipMatrixRow,
  WtlNetworkFilterMeta,
  WtlNetworkRow,
  WtlNetworkSaaMatrix,
  WtlNetworkSaaMatrixParams,
  WtlNetworkSaaMatrixRow,
  WtlNetworkStatusListFilter,
  WtlNetworkStatusStats,
  WtlNetworkYearMatrixParams,
} from '@/app/(pages)/map/_mapContents/wtlAdmin/networkMap/wtlNetworkTypes';
import adminTabsJson from '@/config/wtlAdmin/adminTabs.json';
import { COORDINATE_SYSTEM_OPTIONS } from '@/app/(pages)/map/_mapComponents/landInfo/shared';
import { exportLayerTableToShp } from '@/service/shpUploadService';
import {
  buildCodeKeywordCqlInClauses,
  buildCodeKeywordInClauses,
} from '@/lib/defineLayerCodeKeyword';
import { isDefineFieldFlagTrue } from '@/app/(pages)/map/_mapComponents/standard/defineLayerRowUtils';

const WTL_SHP_ALLOWED_SRS = new Set(
  COORDINATE_SYSTEM_OPTIONS.map((o) => o.code)
);
const WTL_SHP_DEFAULT_SRS = 'EPSG:5179';

function resolveWtlShpTargetSrs(raw: string | null | undefined): string {
  const code = String(raw ?? '').trim().toUpperCase();
  if (WTL_SHP_ALLOWED_SRS.has(code)) return code;
  // short "5179" 형태도 허용
  const asEpsg = code.startsWith('EPSG:') ? code : `EPSG:${code}`;
  if (WTL_SHP_ALLOWED_SRS.has(asEpsg)) return asEpsg;
  return WTL_SHP_DEFAULT_SRS;
}

export type {
  WtlNetworkAxisMode,
  WtlNetworkDipFilterOptions,
  WtlNetworkDipMatrix,
  WtlNetworkDipMatrixParams,
  WtlNetworkDipMatrixRow,
  WtlNetworkFilterMeta,
  WtlNetworkRow,
  WtlNetworkSaaMatrix,
  WtlNetworkSaaMatrixParams,
  WtlNetworkSaaMatrixRow,
  WtlNetworkStatusListFilter,
  WtlNetworkStatusStats,
  WtlNetworkYearMatrixParams,
};

/** 관망조회 시스템 — 상수(wtl) / 하수(swl). 관로 통계 물리 테이블·용도코드 분기 */
type NetworkDomain = 'wtl' | 'swl';

function parseNetworkDomain(raw: unknown): NetworkDomain {
  return String(raw ?? '')
    .trim()
    .toLowerCase() === 'swl'
    ? 'swl'
    : 'wtl';
}

/**
 * «시설 개수»에만 더하는 레이어 — adminTabs.json은 시설관리 탭이 함께 써서 그대로 둔다.
 * 합류맨홀은 tables.json에 없어 한글명을 여기서 지정(관망조회 레이어 버튼과 동일).
 */
const WTL_STATUS_EXTRA_LAYERS = [{ key: 'wtl_manh_ps', label: '상수맨홀' }] as const;

const SWL_STATUS_EXTRA_LAYERS = [
  { key: 'swl_manh_ps_smu002', label: '오수맨홀' },
  { key: 'swl_manh_ps_smu005', label: '차집맨홀' },
  { key: 'swl_manh_ps_smu004', label: '합류맨홀' },
  { key: 'swl_manh_ps_smu001', label: '우수맨홀' },
  { key: 'swl_manh_ps_smu003', label: '집수맨홀' },
  { key: 'swl_manh_ps_etc', label: '하수맨홀(기타)' },
  { key: 'swl_spot_ps_sbd002', label: '오수받이' },
  { key: 'swl_spot_ps_sbd001', label: '우수받이' },
  { key: 'swl_spot_ps_etc', label: '물받이(기타)' },
] as const;

function statusFacilityLayers(
  domain: NetworkDomain
): readonly { key: string; label: string }[] {
  const rawList =
    domain === 'swl'
      ? Array.isArray(adminTabsJson.swlFacility)
        ? adminTabsJson.swlFacility
        : []
      : Array.isArray(adminTabsJson.wtlFacility)
        ? adminTabsJson.wtlFacility
        : [];
  const facilities = rawList.map((raw) => {
    const key = String(raw ?? '')
      .trim()
      .toLowerCase();
    return { key, label: wtlNetKorNameForTable(key) || key };
  });
  return [
    ...facilities,
    ...(domain === 'swl' ? SWL_STATUS_EXTRA_LAYERS : WTL_STATUS_EXTRA_LAYERS),
  ];
}

/** 하수 관로 통계 — mapSources(상수 그룹) remap 없이 논리 테이블명 그대로 */
const SWL_IDENTITY_MAP_SOURCE: WtlNetMapSourceDef = {
  id: '하수',
  label: '하수',
  tables: [],
  remapTable: (baseTable: string) =>
    String(baseTable ?? '')
      .trim()
      .toLowerCase(),
};

const FALLBACK_PIPE_KEYS_WTL = [
  'wtl_pipe_lm_etc',
  'wtl_pipe_lm_saa004',
  'wtl_pipe_lm_saa003',
  'wtl_sply_ls',
] as const;

const FALLBACK_PIPE_KEYS_SWL = [
  'swl_pipe_lm_sba004',
  'swl_pipe_lm_sba903',
  'swl_pipe_lm_sba003',
  'swl_pipe_lm_sba002',
  'swl_pipe_lm_sba001',
  'swl_pipe_lm_etc',
] as const;

/** 용도/관종 물리 컬럼 — 상수 saa_cde, 하수 sba_cde (UNION 별칭은 saa_cde 유지) */
function purposeColName(domain: NetworkDomain): 'saa_cde' | 'sba_cde' {
  return domain === 'swl' ? 'sba_cde' : 'saa_cde';
}

const TABLES_JSON_PATH = path.join(
  process.cwd(),
  'src',
  'config',
  'defineLayer',
  'tables.json'
);

/** 요청마다 tables.json을 읽어 그룹 후보 생성 */
let mapSourcesCache: WtlNetMapSourceDef[] | null = null;
function loadWtlNetMapSourcesFromTablesJson(): WtlNetMapSourceDef[] {
  if (mapSourcesCache) return mapSourcesCache;
  try {
    const raw = fs.readFileSync(TABLES_JSON_PATH, 'utf8');
    const rows = JSON.parse(raw) as Array<{
      define_table_group?: string;
      define_table_name?: string;
    }>;
    mapSourcesCache = buildWtlNetMapSourcesFromRows(rows);
  } catch {
    mapSourcesCache = [];
  }
  return mapSourcesCache;
}

/** 공사대장 관련시설용 하수 출처. 상수 관망 출처 목록(listWtlNetMapSources)에는 넣지 않는다 */
let sewerMapSourceCache: WtlNetMapSourceDef | null | undefined;
function loadSwlNetMapSource(): WtlNetMapSourceDef | null {
  if (sewerMapSourceCache !== undefined) return sewerMapSourceCache;
  try {
    const raw = fs.readFileSync(TABLES_JSON_PATH, 'utf8');
    const rows = JSON.parse(raw) as Array<{
      define_table_group?: string;
      define_table_name?: string;
    }>;
    const names: string[] = [];
    for (const row of rows) {
      if (String(row.define_table_group ?? '').trim() !== '하수') continue;
      const name = String(row.define_table_name ?? '').trim();
      if (name && !names.includes(name)) names.push(name);
    }
    sewerMapSourceCache =
      names.length > 0 ? toWtlNetMapSourceDef({ id: '하수', label: '하수', tables: names }) : null;
  } catch {
    sewerMapSourceCache = null;
  }
  return sewerMapSourceCache;
}

function resolveWtlNetMapSource(id: string): WtlNetMapSourceDef | undefined {
  const key = String(id ?? '').trim();
  if (!key) return undefined;
  const water = loadWtlNetMapSourcesFromTablesJson().find((s) => s.id === key);
  if (water) return water;
  const sewer = loadSwlNetMapSource();
  return sewer && sewer.id === key ? sewer : undefined;
}

function parseMapSourceIds(raw: unknown): WtlNetMapSourceId[] {
  const all = loadWtlNetMapSourcesFromTablesJson();
  const sewer = loadSwlNetMapSource();
  const byId = new Map(all.map((s) => [s.id, s]));
  if (sewer) byId.set(sewer.id, sewer);
  const fallback = byId.has('상수')
    ? (['상수'] as WtlNetMapSourceId[])
    : all[0]
      ? [all[0].id]
      : [];
  if (!Array.isArray(raw)) return fallback;
  const out: WtlNetMapSourceId[] = [];
  for (const v of raw) {
    const id = String(v ?? '').trim();
    if (byId.has(id) && !out.includes(id)) out.push(id);
  }
  return out.length > 0 ? out : fallback;
}

/**
 * 한글명(tables.json) → 후보 define_table_name 묶음 →
 * DB에 geom 데이터가 있는 테이블 우선, 없으면 테이블만 있는 것.
 * (저수조: wtl_tank_ps / wtl_rsrv_ps)
 */
/** 출처×논리테이블 → 물리 테이블 (프로세스 수명 캐시) */
const physicalTableBySourceCache = new Map<string, string | null>();

async function resolvePhysicalTableInSource(
  source: WtlNetMapSourceDef,
  baseTable: string
): Promise<string | null> {
  const base = String(baseTable ?? '')
    .trim()
    .toLowerCase();
  if (!base) return null;
  const cacheKey = `${source.id}\0${base}`;
  if (physicalTableBySourceCache.has(cacheKey)) {
    return physicalTableBySourceCache.get(cacheKey)!;
  }
  const remapped = String(source.remapTable(base) ?? '')
    .trim()
    .toLowerCase();
  const sameKorInGroup = listWtlNetSameKorTablesInGroup(source.tables, base);
  const sameKorAll = listWtlNetSameKorTables(base);
  const ordered = [
    ...new Set(
      [...sameKorInGroup, remapped, ...sameKorAll, base]
        .map((n) => String(n ?? '').trim().toLowerCase())
        .filter(Boolean)
    ),
  ];
  if (ordered.length === 0) {
    physicalTableBySourceCache.set(cacheKey, null);
    return null;
  }
  const existing = await existingLayerTables(ordered);
  if (existing.size === 0) {
    physicalTableBySourceCache.set(cacheKey, null);
    return null;
  }
  const withData = await layerTablesWithGeomRows([...existing]);
  for (const name of ordered) {
    if (withData.has(name)) {
      physicalTableBySourceCache.set(cacheKey, name);
      return name;
    }
  }
  for (const name of ordered) {
    if (existing.has(name)) {
      physicalTableBySourceCache.set(cacheKey, name);
      return name;
    }
  }
  physicalTableBySourceCache.set(cacheKey, null);
  return null;
}

/** tables.json에 나온 테이블명 중 layer 스키마에 실제 존재하는 것 */
async function existingLayerTables(tableNames: readonly string[]): Promise<Set<string>> {
  const names = [
    ...new Set(
      tableNames.map((t) => String(t ?? '').trim().toLowerCase()).filter(Boolean)
    ),
  ];
  if (names.length === 0) return new Set();
  const inList = names.map((n) => `'${esc(n)}'`).join(',');
  const res = await db.execute(
    sql.raw(
      `SELECT lower(table_name) AS t
       FROM information_schema.tables
       WHERE table_schema = 'layer'
         AND lower(table_name) IN (${inList})`
    )
  );
  return new Set((res.rows ?? []).map((r) => String((r as { t?: string }).t ?? '')));
}

/** layer 스키마 — geom 행이 1건 이상인 테이블 */
async function layerTablesWithGeomRows(
  tableNames: readonly string[]
): Promise<Set<string>> {
  const names = [
    ...new Set(
      tableNames.map((t) => String(t ?? '').trim().toLowerCase()).filter(Boolean)
    ),
  ];
  if (names.length === 0) return new Set();
  const out = new Set<string>();
  await Promise.all(
    names.map(async (name) => {
      const tbl = name.replace(/"/g, '""');
      try {
        const res = await db.execute(
          sql.raw(
            `SELECT 1 AS ok FROM layer."${tbl}" WHERE geom IS NOT NULL LIMIT 1`
          )
        );
        if ((res.rows?.length ?? 0) > 0) out.add(name);
      } catch {
        /* 컬럼/권한 등 — 스킵 */
      }
    })
  );
  return out;
}

type ListParams = {
  layerKeys?: string[];
  /** 관망도 출처(define_table_group) */
  mapSources?: string[];
  /** EPSG:3857 [minX,minY,maxX,maxY] */
  bbox?: number[] | null;
  keyword?: string;
  yearFrom?: number | null;
  yearTo?: number | null;
  diameterFrom?: number | null;
  diameterTo?: number | null;
  materials?: string[];
  /** 읍면동 코드(hjd 접두) — areaWkts5181 있으면 공간필터 우선 */
  emdCode?: string | null;
  /** 리 코드(hjd 접두, 우선) */
  riCode?: string | null;
  /** 급수블록 이름 — areaWkts5181 있으면 공간필터 우선 */
  supplyBlock?: string | null;
  /** EPSG:5181 위치 도형(읍면동·리·급수블록). 있으면 ST_Intersects */
  areaWkts5181?: string[] | null;
  /**
   * areaWkts5181 공간 판정.
   * - containPoint(기본): 급수블록은 대표점이 영역 안(행정경계 필터용)
   * - intersects: 도형 겹침(공사 본표↔급수구역·분구·블록)
   */
  areaMatch?: 'intersects' | 'containPoint';
  /** 행 도형 포함. 공사대장 관련시설 지도 강조용 */
  withGeom?: boolean;
  limit?: number;
  page?: number;
  pageSize?: number;
};

const FIELDS_DIR = path.join(process.cwd(), 'src', 'config', 'defineLayer', 'fields');

const fieldRowsCache = new Map<string, Record<string, unknown>[]>();

function loadDefineFieldRows(tableName: string): Record<string, unknown>[] {
  const safe = String(tableName ?? '')
    .replace(/[^a-zA-Z0-9_-]/g, '')
    .toLowerCase();
  if (!safe) return [];
  const hit = fieldRowsCache.get(safe);
  if (hit) return hit;
  const filePath = path.join(FIELDS_DIR, `table_${safe}.json`);
  let rows: Record<string, unknown>[] = [];
  try {
    if (fs.existsSync(filePath)) {
      const parsed = JSON.parse(fs.readFileSync(filePath, 'utf-8'));
      rows = Array.isArray(parsed) ? parsed : [];
    }
  } catch {
    rows = [];
  }
  fieldRowsCache.set(safe, rows);
  return rows;
}

/** defineLayer 필드 JSON 조회 키 (물리 remap 전 기준 테이블) */
function resolveFieldsTableKeys(
  def: WtlNetLayerDef,
  physicalTable: string
): { fieldsTable: string; fieldsTableFallback: string | null } {
  const base = String(def.table ?? '').trim();
  const defineTable = String(def.defineTable ?? '').trim();
  const physical = String(physicalTable ?? '').trim();
  // 물리 테이블 필드 우선(한글명 remap: 저수조 tank 등). 없으면 논리·define 폴백
  const primary =
    (physical && loadDefineFieldRows(physical).length > 0 && physical) ||
    (base && loadDefineFieldRows(base).length > 0 && base) ||
    (defineTable && loadDefineFieldRows(defineTable).length > 0 && defineTable) ||
    base ||
    physical;
  const fallbacks = [physical, base, defineTable].filter(
    (t) => t && t.toLowerCase() !== primary.toLowerCase()
  );
  return { fieldsTable: primary, fieldsTableFallback: fallbacks[0] ?? null };
}

function parseJsonRecord(raw: unknown): Record<string, unknown> | null {
  if (raw == null) return null;
  if (typeof raw === 'object' && !Array.isArray(raw)) {
    return raw as Record<string, unknown>;
  }
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw) as unknown;
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
    } catch {
      return null;
    }
  }
  return null;
}

function esc(s: string): string {
  return s.replace(/'/g, "''");
}

function asStr(v: unknown): string {
  if (v == null) return '';
  return String(v).trim();
}

function yearOf(ymd: unknown): string {
  const s = asStr(ymd).replace(/\D/g, '');
  if (s.length >= 4) return s.slice(0, 4);
  return '';
}

function lengthLabel(v: unknown): string {
  const n = Number(v);
  if (!Number.isFinite(n)) return asStr(v) || '—';
  return `${n} m`;
}

let mopLabelCache: Map<string, string> | null = null;
let mopLabelSwlCache: Map<string, string> | null = null;
let mofLabelCache: Map<string, string> | null = null;
let saaLabelCache: Map<string, string> | null = null;
let sbaLabelCache: Map<string, string> | null = null;

function loadCodeMap(fileName: string): Map<string, string> {
  const map = new Map<string, string>();
  try {
    const p = path.join(process.cwd(), 'src', 'config', 'defineLayer', 'codes', fileName);
    const raw = JSON.parse(fs.readFileSync(p, 'utf8')) as Array<{
      define_code_name?: string;
      define_code_kor_name?: string;
    }>;
    for (const row of raw) {
      const k = String(row.define_code_name ?? '').trim();
      const v = String(row.define_code_kor_name ?? '').trim();
      if (k) map.set(k, v || k);
    }
  } catch {
    /* ignore */
  }
  return map;
}

function mopLabel(code: string): string {
  if (!mopLabelCache) mopLabelCache = loadCodeMap('field_wtl_pipe_lm__mop_cde.json');
  if (!code) return '—';
  return mopLabelCache.get(code) ?? code;
}

function mopLabelForDomain(domain: NetworkDomain, code: string): string {
  if (domain === 'swl') {
    if (!mopLabelSwlCache) {
      mopLabelSwlCache = loadCodeMap('field_swl_pipe_lm__MOP_CDE.json');
    }
    if (!code) return '—';
    return mopLabelSwlCache.get(code) ?? code;
  }
  return mopLabel(code);
}

function mofLabel(code: string): string {
  if (!mofLabelCache) {
    mofLabelCache = loadCodeMap('field_wtl_fire_ps__MOF_CDE.json');
  }
  if (!code) return '—';
  return mofLabelCache.get(code) ?? code;
}

function saaLabel(code: string): string {
  if (!saaLabelCache) saaLabelCache = loadCodeMap('field_wtl_pipe_lm__saa_cde.json');
  if (!code) return '—';
  return saaLabelCache.get(code) ?? code;
}

function sbaLabel(code: string): string {
  if (!sbaLabelCache) sbaLabelCache = loadCodeMap('field_swl_pipe_lm__SBA_CDE.json');
  if (!code) return '—';
  return sbaLabelCache.get(code) ?? code;
}

function purposeLabel(domain: NetworkDomain, code: string): string {
  return domain === 'swl' ? sbaLabel(code) : saaLabel(code);
}

const MATERIAL_OTHER = '기타';
const MATERIAL_TOP_N = 5;
/** 상위 재질 집계에서 제외(미분류·기타 코드) */
const MATERIAL_RANK_SKIP = new Set(['MOP000', 'MOP999', '미분류', '기타']);

type MaterialTopBundle = {
  /** UI에 보일 라벨 (빈도순, 기타 제외) */
  labels: string[];
  /** 상위 라벨 → 코드들 */
  labelToCodes: Map<string, string[]>;
  /** 상위 코드 전체 */
  topCodes: Set<string>;
};

let materialTopBundle: MaterialTopBundle | null = null;

function materialLabel(col: string | null | undefined, code: string): string {
  if (!code) return '—';
  if (col === 'mof_cde') return mofLabel(code);
  return mopLabel(code);
}

/** 목록·상세 표시용 — 상위 재질만 이름, 나머지는 기타 */
function materialDisplayLabel(col: string | null | undefined, code: string): string {
  if (!code) return MATERIAL_OTHER;
  if (col === 'mof_cde') return mofLabel(code);
  const full = mopLabel(code);
  if (!materialTopBundle) return full;
  if (materialTopBundle.topCodes.has(code)) return full;
  return MATERIAL_OTHER;
}

function isSkippedMaterialRank(code: string, label: string): boolean {
  return MATERIAL_RANK_SKIP.has(code) || MATERIAL_RANK_SKIP.has(label);
}

/**
 * 관로·급수관·변류시설 mop_cde 빈도 기준 상위 N개 (+ UI용 기타)
 */
async function ensureMaterialTopBundle(): Promise<MaterialTopBundle> {
  if (materialTopBundle) return materialTopBundle;
  if (!mopLabelCache) mopLabelCache = loadCodeMap('field_wtl_pipe_lm__mop_cde.json');

  const tables = ['wtl_pipe_lm', 'wtl_sply_ls', 'wtl_valv_ps'];
  const existing: string[] = [];
  for (const t of tables) {
    if (await tableExists(t)) existing.push(t);
  }

  const countByCode = new Map<string, number>();
  if (existing.length > 0) {
    const unions = existing
      .map(
        (t) =>
          `SELECT mop_cde::text AS code FROM layer."${t.replace(/"/g, '""')}"
           WHERE mop_cde IS NOT NULL AND trim(mop_cde::text) <> ''`
      )
      .join('\nUNION ALL\n');
    const res = await db.execute(
      sql.raw(
        `SELECT code, COUNT(*)::int AS n FROM (${unions}) u GROUP BY code ORDER BY n DESC`
      )
    );
    for (const row of res.rows ?? []) {
      const code = asStr((row as { code?: string }).code);
      const n = Number((row as { n?: number }).n) || 0;
      if (code) countByCode.set(code, n);
    }
  }

  const ranked = [...countByCode.entries()]
    .map(([code, n]) => ({ code, n, label: mopLabel(code) }))
    .filter((r) => !isSkippedMaterialRank(r.code, r.label))
    .sort((a, b) => b.n - a.n || a.label.localeCompare(b.label, 'ko'));

  const top = ranked.slice(0, MATERIAL_TOP_N);
  const labelToCodes = new Map<string, string[]>();
  const topCodes = new Set<string>();
  const labels: string[] = [];
  for (const row of top) {
    topCodes.add(row.code);
    const list = labelToCodes.get(row.label) ?? [];
    list.push(row.code);
    labelToCodes.set(row.label, list);
    if (!labels.includes(row.label)) labels.push(row.label);
  }

  materialTopBundle = { labels, labelToCodes, topCodes };
  return materialTopBundle;
}

/** 관로 재질 버튼 — 관로 테이블의 관재질을 값별로 묶은 상위 5개 + «기타» */
const materialFilterBundles = new Map<NetworkDomain, MaterialTopBundle>();
/** 관재질이 비어 있는 행을 매핑에 담는 표시 */
const MATERIAL_BLANK_CODE = '\u0000blank';

function materialDomainOfTable(table: string | null | undefined): NetworkDomain {
  return String(table ?? '')
    .trim()
    .toLowerCase()
    .startsWith('swl_')
    ? 'swl'
    : 'wtl';
}

async function ensureMaterialFilterBundle(
  domain: NetworkDomain
): Promise<MaterialTopBundle> {
  const cached = materialFilterBundles.get(domain);
  if (cached) return cached;

  const table = domain === 'swl' ? 'swl_pipe_lm' : 'wtl_pipe_lm';
  const countByCode = new Map<string, number>();
  if ((await tableExists(table)) && (await tableHasColumn(table, 'mop_cde'))) {
    const res = await db.execute(
      sql.raw(
        `SELECT CASE
                  WHEN mop_cde IS NULL OR trim(mop_cde::text) = '' THEN ''
                  ELSE trim(mop_cde::text)
                END AS code,
                COUNT(*)::int AS n
         FROM layer."${table}"
         GROUP BY 1
         ORDER BY n DESC`
      )
    );
    for (const row of res.rows ?? []) {
      const code = asStr((row as { code?: string }).code);
      const n = Number((row as { n?: number }).n) || 0;
      countByCode.set(code, (countByCode.get(code) ?? 0) + n);
    }
  }

  const byLabel = new Map<string, { n: number; codes: string[] }>();
  for (const [code, n] of countByCode) {
    let label = code === '' ? '미분류' : mopLabelForDomain(domain, code);
    // 하수 코드표에 없는 코드는 상수 관재질 코드표의 한글명을 사용
    if (domain === 'swl' && code !== '' && label === code) label = mopLabel(code);
    const display = !label || label === '—' ? code || '미분류' : label;
    const cur = byLabel.get(display) ?? { n: 0, codes: [] };
    cur.n += n;
    cur.codes.push(code === '' ? MATERIAL_BLANK_CODE : code);
    byLabel.set(display, cur);
  }

  const ranked = [...byLabel.entries()]
    .sort((a, b) => b[1].n - a[1].n || a[0].localeCompare(b[0], 'ko'))
    .slice(0, MATERIAL_TOP_N);
  const labelToCodes = new Map<string, string[]>();
  const topCodes = new Set<string>();
  const labels: string[] = [];
  for (const [label, row] of ranked) {
    labels.push(label);
    labelToCodes.set(label, row.codes);
    for (const c of row.codes) topCodes.add(c);
  }
  if (!labels.includes(MATERIAL_OTHER)) labels.push(MATERIAL_OTHER);

  const bundle: MaterialTopBundle = { labels, labelToCodes, topCodes };
  materialFilterBundles.set(domain, bundle);
  return bundle;
}

/** 재질 필터 선택 → SQL용 (버튼 한글 라벨 → 관재질 코드) */
function buildMaterialWhere(
  mopCol: string,
  selected: string[] | undefined,
  bundle: MaterialTopBundle
): string | null {
  if (!selected?.length) return null;
  const parts: string[] = [];
  let wantOther = false;
  let wantBlank = false;
  const codes = new Set<string>();

  for (const raw of selected) {
    const m = raw.trim();
    if (!m) continue;
    const mapped = bundle.labelToCodes.get(m);
    if (m === MATERIAL_OTHER && !mapped?.length) {
      wantOther = true;
      continue;
    }
    if (mapped?.length) {
      for (const c of mapped) {
        if (c === MATERIAL_BLANK_CODE) wantBlank = true;
        else codes.add(c);
      }
    } else {
      codes.add(m);
      for (const [label, cs] of bundle.labelToCodes) {
        if (label === m) for (const c of cs) codes.add(c);
      }
    }
  }

  if (codes.size > 0) {
    const inList = [...codes].map((c) => `'${esc(c)}'`).join(',');
    parts.push(`COALESCE(t."${mopCol}"::text,'') IN (${inList})`);
  }
  if (wantBlank) {
    parts.push(
      `(t."${mopCol}" IS NULL OR trim(COALESCE(t."${mopCol}"::text,'')) = '')`
    );
  }
  if (wantOther) {
    const topList = [...bundle.topCodes]
      .filter((c) => c !== MATERIAL_BLANK_CODE)
      .map((c) => `'${esc(c)}'`)
      .join(',');
    const blankIsTop = bundle.topCodes.has(MATERIAL_BLANK_CODE);
    const blankPart = blankIsTop
      ? `t."${mopCol}" IS NOT NULL AND trim(COALESCE(t."${mopCol}"::text,'')) <> ''`
      : 'TRUE';
    if (topList) {
      parts.push(
        `(${blankPart} AND (t."${mopCol}" IS NULL OR trim(COALESCE(t."${mopCol}"::text,'')) = '' OR COALESCE(t."${mopCol}"::text,'') NOT IN (${topList})))`
      );
    } else if (blankIsTop) {
      parts.push(`(${blankPart})`);
    } else {
      parts.push(`TRUE`);
    }
  }
  if (parts.length === 0) return null;
  return `(${parts.join(' OR ')})`;
}

function parseGeom(raw: unknown): GeoJSON.Geometry | null {
  if (!raw) return null;
  if (typeof raw === 'object') return raw as GeoJSON.Geometry;
  if (typeof raw === 'string') {
    try {
      return JSON.parse(raw) as GeoJSON.Geometry;
    } catch {
      return null;
    }
  }
  return null;
}

const tableExistsCache = new Map<string, boolean>();
const columnExistsCache = new Map<string, boolean>();
/** layer 테이블 geom SRID (프로세스 수명 캐시) */
const tableSridCache = new Map<string, number | null>();

async function resolveTableSrid(physicalTable: string): Promise<number | null> {
  const key = String(physicalTable ?? '')
    .trim()
    .toLowerCase();
  if (!key) return null;
  if (tableSridCache.has(key)) return tableSridCache.get(key)!;
  const tbl = key.replace(/"/g, '""');
  try {
    const res = await db.execute(
      sql.raw(
        `SELECT ST_SRID(geom) AS srid FROM layer."${tbl}" WHERE geom IS NOT NULL LIMIT 1`
      )
    );
    const srid = Number((res.rows?.[0] as { srid?: number } | undefined)?.srid);
    const val = Number.isFinite(srid) && srid > 0 ? srid : null;
    tableSridCache.set(key, val);
    return val;
  } catch {
    tableSridCache.set(key, null);
    return null;
  }
}

async function tableExists(table: string): Promise<boolean> {
  const key = table.toLowerCase();
  if (tableExistsCache.has(key)) return tableExistsCache.get(key)!;
  const res = await db.execute(
    sql.raw(
      `SELECT 1 FROM information_schema.tables
       WHERE table_schema = 'layer' AND lower(table_name) = '${esc(key)}' LIMIT 1`
    )
  );
  const ok = (res.rows?.length ?? 0) > 0;
  tableExistsCache.set(key, ok);
  return ok;
}

type ListFilterOpts = {
  bbox?: number[] | null;
  keyword?: string;
  yearFrom?: number | null;
  yearTo?: number | null;
  diameterFrom?: number | null;
  diameterTo?: number | null;
  materials?: string[];
  materialBundle?: MaterialTopBundle | null;
  emdCode?: string | null;
  riCode?: string | null;
  supplyBlock?: string | null;
  areaWkts5181?: string[] | null;
  areaMatch?: 'intersects' | 'containPoint';
};

const GEOM_LIKE_COLS = new Set([
  'geom',
  'geometry',
  'the_geom',
  'wkb_geometry',
  'shape',
  'geojson',
]);

const physicalColsCache = new Map<string, string[]>();

async function listLayerPhysicalColumns(table: string): Promise<string[]> {
  const key = String(table ?? '')
    .trim()
    .toLowerCase();
  if (!key) return [];
  const hit = physicalColsCache.get(key);
  if (hit) return hit;
  const res = await db.execute(
    sql.raw(
      `SELECT column_name AS name
       FROM information_schema.columns
       WHERE table_schema = 'layer' AND lower(table_name) = '${esc(key)}'
       ORDER BY ordinal_position`
    )
  );
  const cols = (res.rows ?? [])
    .map((r) => String((r as { name?: string }).name ?? '').trim())
    .filter(Boolean);
  physicalColsCache.set(key, cols);
  return cols;
}

function resolvePhysicalColumn(
  physicalCols: string[],
  fieldName: string
): string | null {
  const want = String(fieldName ?? '')
    .trim()
    .toLowerCase();
  if (!want || GEOM_LIKE_COLS.has(want)) return null;
  return physicalCols.find((c) => c.toLowerCase() === want) ?? null;
}

/** nameExpr SQL 토큰 중 컬럼 후보 (함수명·ogc_fid 제외) */
const NAME_EXPR_SQL_TOKENS = new Set([
  'coalesce',
  'nullif',
  'trim',
  'text',
  'null',
  'true',
  'false',
  'ogc_fid',
]);

function nameExprColumnRefs(nameExpr: string): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const m of String(nameExpr).matchAll(/\b([a-z_][a-z0-9_]*)\b/gi)) {
    const col = m[1]!.toLowerCase();
    if (NAME_EXPR_SQL_TOKENS.has(col) || seen.has(col)) continue;
    seen.add(col);
    out.push(col);
  }
  return out;
}

function buildSafeNameExpr(physicalCols: Set<string>, preferredRefs: string[]): string {
  const parts: string[] = [];
  const seen = new Set<string>();
  const push = (col: string) => {
    const c = col.toLowerCase();
    if (!physicalCols.has(c) || seen.has(c)) return;
    seen.add(c);
    parts.push(
      c === 'ftr_idn' || c.endsWith('_idn') || c.endsWith('_num') || c.endsWith('_cde')
        ? `NULLIF(trim(${c}::text),'')`
        : `NULLIF(trim(${c}),'')`
    );
  };
  for (const col of preferredRefs) push(col);
  // 한글명 remap(저수조 tank 등) — 논리 nameExpr 컬럼이 없을 때 물리 *_nam 폴백
  if (parts.length === 0) {
    for (const col of physicalCols) {
      if (col.endsWith('_nam') || col === 'bld_nam') push(col);
    }
  }
  push('ftr_idn');
  if (parts.length === 0) return `ogc_fid::text`;
  return `COALESCE(${parts.join(', ')}, ogc_fid::text)`;
}

/**
 * 논리 레이어 def → 물리 테이블 컬럼에 맞춘 SELECT/WHERE용 식.
 * (저수조: wtl_rsrv_ps nameExpr의 rsr_nam 이 wtl_tank_ps 에 없으면 보정)
 */
async function resolveDefSqlAgainstPhysical(
  def: WtlNetLayerDef,
  physicalTable: string
): Promise<{
  nameExpr: string;
  diameterCol: string | null;
  materialCol: string | null;
  lengthCol: string | null;
  yearCol: string | null;
  hasHjd: boolean;
}> {
  const cols = await listLayerPhysicalColumns(physicalTable);
  const colSet = new Set(cols.map((c) => c.toLowerCase()));
  const rawName =
    def.nameExpr ?? `COALESCE(NULLIF(trim(ftr_idn::text),''), ogc_fid::text)`;
  const refs = nameExprColumnRefs(rawName);
  const missing = refs.some((c) => !colSet.has(c));
  const nameExpr = missing ? buildSafeNameExpr(colSet, refs) : rawName;

  const pickCol = (col: string | null | undefined): string | null => {
    const c = String(col ?? '').trim();
    if (!c) return null;
    return colSet.has(c.toLowerCase()) ? c : null;
  };

  return {
    nameExpr,
    diameterCol: pickCol(def.diameterCol),
    materialCol: pickCol(def.materialCol),
    lengthCol: pickCol(def.lengthCol),
    yearCol: pickCol(def.yearCol),
    hasHjd: def.hasHjd === false ? false : colSet.has('hjd_cde'),
  };
}

/** 목록·SHP 내보내기 공통 WHERE (alias t) */
async function collectListWheres(
  def: WtlNetLayerDef,
  opts: ListFilterOpts,
  physicalTable?: string
): Promise<string[]> {
  const phys = String(physicalTable ?? def.table ?? '').trim();
  const shaped = phys
    ? await resolveDefSqlAgainstPhysical(def, phys)
    : {
        nameExpr: def.nameExpr ?? `COALESCE(NULLIF(trim(ftr_idn::text),''), ogc_fid::text)`,
        diameterCol: def.diameterCol ?? null,
        materialCol: def.materialCol ?? null,
        lengthCol: def.lengthCol ?? null,
        yearCol: def.yearCol ?? null,
        hasHjd: def.hasHjd !== false,
      };
  const nameExpr = shaped.nameExpr;
  const dipCol = shaped.diameterCol;
  const mopCol = shaped.materialCol;
  const yearCol = shaped.yearCol;

  const wheres: string[] = ['t.geom IS NOT NULL'];
  const saa = wtlNetSaaSql(def);
  // alias t 기준 — 목록·통계 공통 (WMS CQL용 saa 절은 테이블 접두 없음)
  if (saa) {
    wheres.push(saa.includes('t.saa_cde') ? saa : saa.split('saa_cde').join('t.saa_cde'));
  }

  if (opts.bbox && opts.bbox.length === 4) {
    const [minX, minY, maxX, maxY] = opts.bbox;
    const tbl = String(physicalTable ?? def.table ?? '').replace(/"/g, '""');
    // ST_SRID(t.geom) 행마다 계산 금지 → 테이블 SRID 캐시(없으면 서브쿼리 폴백)
    const cachedSrid = tbl ? await resolveTableSrid(tbl) : null;
    const env =
      cachedSrid != null
        ? `ST_Transform(ST_MakeEnvelope(${minX},${minY},${maxX},${maxY},3857), ${cachedSrid})`
        : tbl
          ? `ST_Transform(ST_MakeEnvelope(${minX},${minY},${maxX},${maxY},3857), (SELECT ST_SRID(geom) FROM layer."${tbl}" WHERE geom IS NOT NULL LIMIT 1))`
          : `ST_Transform(ST_MakeEnvelope(${minX},${minY},${maxX},${maxY},3857), 5181)`;
    wheres.push(`(t.geom && ${env} AND ST_Intersects(t.geom, ${env}))`);
  }

  if (dipCol && opts.diameterFrom != null && opts.diameterTo != null) {
    // 빈값·비숫자는 제외하지 않고 통과(필터는 유효 숫자만 비교)
    wheres.push(
      `(
        NULLIF(regexp_replace(COALESCE(t."${dipCol}"::text,''), '[^0-9.]', '', 'g'),'') IS NULL
        OR (
          NULLIF(regexp_replace(COALESCE(t."${dipCol}"::text,''), '[^0-9.]', '', 'g'),'') ~ '^[0-9]+(\\.[0-9]+)?$'
          AND NULLIF(regexp_replace(COALESCE(t."${dipCol}"::text,''), '[^0-9.]', '', 'g'),'')::numeric
            BETWEEN ${Number(opts.diameterFrom)} AND ${Number(opts.diameterTo)}
        )
      )`
    );
  }

  if (yearCol && opts.yearFrom != null && opts.yearTo != null) {
    wheres.push(
      `(
        NULLIF(left(regexp_replace(COALESCE(t."${yearCol}"::text,''), '[^0-9]', '', 'g'), 4),'') IS NULL
        OR (
          NULLIF(left(regexp_replace(COALESCE(t."${yearCol}"::text,''), '[^0-9]', '', 'g'), 4),'') ~ '^[0-9]{4}$'
          AND NULLIF(left(regexp_replace(COALESCE(t."${yearCol}"::text,''), '[^0-9]', '', 'g'), 4),'')::int
            BETWEEN ${Number(opts.yearFrom)} AND ${Number(opts.yearTo)}
        )
      )`
    );
  }

  if (mopCol && opts.materials && opts.materials.length > 0) {
    const bundle = await ensureMaterialFilterBundle(materialDomainOfTable(def.table));
    const mw = buildMaterialWhere(mopCol, opts.materials, bundle);
    if (mw) wheres.push(mw);
  }

  const areaWkts = (opts.areaWkts5181 ?? [])
    .map((w) => String(w ?? '').trim())
    .filter(Boolean);
  const supplyBlockName = String(opts.supplyBlock ?? '').trim();
  const isSupplyBlockTable =
    String(def.table ?? '')
      .trim()
      .toLowerCase() === 'wtl_wtsba_as' ||
    String(def.defineTable ?? '')
      .trim()
      .toLowerCase() === 'wtl_wtsba_as' ||
    String(def.key ?? '')
      .trim()
      .toLowerCase() === 'wtl_wtsba_as';
  const isDrainageZoneTable = [def.table, def.defineTable, def.key].some(
    (v) => String(v ?? '').trim().toLowerCase() === LOCATION_BLOCK_SOURCE.swl.table
  );
  if (supplyBlockName && (isSupplyBlockTable || isDrainageZoneTable)) {
    // 급수블록·처리분구 레이어: 이름·부호 속성필터 (옵션 목록·도형조회와 동일)
    const blockSource = LOCATION_BLOCK_SOURCE[isDrainageZoneTable ? 'swl' : 'wtl'];
    const physCols = physicalTable
      ? await listLayerPhysicalColumns(physicalTable)
      : [];
    const namCol = resolvePhysicalColumn(physCols, blockSource.namCol);
    const cdeCol = blockSource.cdeCol
      ? resolvePhysicalColumn(physCols, blockSource.cdeCol)
      : null;
    const nameParts: string[] = [];
    if (namCol) {
      nameParts.push(`NULLIF(trim(t."${namCol}"::text),'') = '${esc(supplyBlockName)}'`);
    }
    if (cdeCol) {
      nameParts.push(`NULLIF(trim(t."${cdeCol}"::text),'') = '${esc(supplyBlockName)}'`);
    }
    if (nameParts.length > 0) {
      wheres.push(`(${nameParts.join(' OR ')})`);
    } else {
      wheres.push(`NULLIF(trim(t.${blockSource.namCol}::text),'') = '${esc(supplyBlockName)}'`);
    }
  } else if (areaWkts.length > 0 && isWtlSupplyZoneOrSubzoneLayerDef(def)) {
    // 급수구역·분구: 블록보다 큼 → ST_Within(구역, 블록) 불가.
    // Shell 적재 순서 [행정?][블록?] — 블록 선택 시 마지막 WKT가 블록.
    const geomOf = (wkt: string) =>
      `ST_Transform(ST_GeomFromText('${esc(wkt)}', 5181), ST_SRID(t.geom))`;
    if (supplyBlockName) {
      for (const wkt of areaWkts.slice(0, -1)) {
        wheres.push(`ST_Intersects(t.geom, ${geomOf(wkt)})`);
      }
      const blockWkt = areaWkts[areaWkts.length - 1]!;
      wheres.push(`ST_Contains(t.geom, ${geomOf(blockWkt)})`);
    } else {
      for (const wkt of areaWkts) {
        wheres.push(`ST_Intersects(t.geom, ${geomOf(wkt)})`);
      }
    }
  } else if (areaWkts.length > 0 && isSupplyBlockTable) {
    const geomOf = (wkt: string) =>
      `ST_Transform(ST_GeomFromText('${esc(wkt)}', 5181), ST_SRID(t.geom))`;
    if (opts.areaMatch === 'intersects') {
      // 공사 본표 등과 겹치는 급수블록 (대표점∈영역이면 부분겹침 블록 탈락)
      for (const wkt of areaWkts) {
        wheres.push(`(t.geom && ${geomOf(wkt)} AND ST_Intersects(t.geom, ${geomOf(wkt)}))`);
      }
    } else {
      // 급수블록 + 읍면동/리(기본):
      // - ST_Within(블록, 행정) → 경계 미세차로 본인 블록도 탈락
      // - ST_Intersects / NOT TOUCHES → 인접 블록 미세 중첩까지 남음
      // → 블록 대표점(PointOnSurface)이 행정경계 안이면 소속
      for (const wkt of areaWkts) {
        wheres.push(`ST_Within(ST_PointOnSurface(t.geom), ${geomOf(wkt)})`);
      }
    }
  } else if (areaWkts.length > 0) {
    for (const wkt of areaWkts) {
      // ST_Intersects: 관로처럼 구역을 가로지르는 선도 포함 (ST_Within 이면 점만 남고 관로는 탈락)
      const geomOf = `ST_Transform(ST_GeomFromText('${esc(wkt)}', 5181), ST_SRID(t.geom))`;
      wheres.push(`(t.geom && ${geomOf} AND ST_Intersects(t.geom, ${geomOf}))`);
    }
  } else {
    if (shaped.hasHjd) {
      const hjdPrefix = String(opts.riCode ?? opts.emdCode ?? '')
        .trim()
        .replace(/[^0-9]/g, '');
      if (hjdPrefix) {
        wheres.push(`COALESCE(t.hjd_cde::text,'') LIKE '${esc(hjdPrefix)}%'`);
      }
    }

    const block = String(opts.supplyBlock ?? '').trim();
    if (block) {
      const like = `%${esc(block)}%`;
      // nameExpr 에 ftr_idn 포함 레이어는 그것으로 충분. 없는 테이블(wtl_pipe_ps 등)은 컬럼 참조 금지
      wheres.push(`(${nameExpr}) ILIKE '${like}'`);
    }
  }

  const kw = String(opts.keyword ?? '').trim();
  if (kw) {
    const like = `%${esc(kw)}%`;
    /**
     * 통합검색 — define show_detail=true 필드를 전부 ::text ILIKE.
     * CODE는 저장값 문자 검색 + 한글명→코드 IN 매칭.
     */
    const phys =
      String(physicalTable ?? def.table ?? '')
        .trim() || '';
    const physicalCols = phys ? await listLayerPhysicalColumns(phys) : [];
    const fieldsTable = resolveFieldsTableKeys(
      def,
      phys || String(def.table ?? def.defineTable ?? '')
    ).fieldsTable;
    const defineFields = loadDefineFieldRows(fieldsTable);
    const detailFields = defineFields.filter((f) =>
      isDefineFieldFlagTrue(f.define_field_show_detail)
    );
    const parts: string[] = [];
    const seenCols = new Set<string>();
    for (const f of detailFields) {
      const fn = String(f.define_field_name ?? '').trim();
      if (!fn) continue;
      const fnLc = fn.toLowerCase();
      if (GEOM_LIKE_COLS.has(fnLc)) continue;
      if (!shaped.hasHjd && fnLc === 'hjd_cde') continue;
      const col = resolvePhysicalColumn(physicalCols, fn);
      if (!col) continue;
      const colLc = col.toLowerCase();
      if (seenCols.has(colLc)) continue;
      seenCols.add(colLc);
      parts.push(
        `COALESCE(t."${col.replace(/"/g, '""')}"::text,'') ILIKE '${like}'`
      );
    }
    const codeParts = buildCodeKeywordInClauses({
      fieldsTable,
      defineFields: detailFields,
      keyword: kw,
      esc,
      resolveCol: (fn) => {
        if (def.hasHjd === false && fn.toLowerCase() === 'hjd_cde') return null;
        return resolvePhysicalColumn(physicalCols, fn);
      },
      skipField: (fnLc) => GEOM_LIKE_COLS.has(fnLc),
    });
    parts.push(...codeParts);
    if (parts.length === 0) {
      parts.push(`(${nameExpr}) ILIKE '${like}'`);
    }
    wheres.push(`(${parts.join(' OR ')})`);
  }

  return wheres;
}

async function buildSelect(
  def: WtlNetLayerDef,
  opts: {
    physicalTable: string;
    sourceId: WtlNetMapSourceId;
    bbox?: number[] | null;
    keyword?: string;
    yearFrom?: number | null;
    yearTo?: number | null;
    diameterFrom?: number | null;
    diameterTo?: number | null;
    materials?: string[];
    materialBundle?: MaterialTopBundle | null;
    emdCode?: string | null;
    riCode?: string | null;
    supplyBlock?: string | null;
    areaWkts5181?: string[] | null;
    areaMatch?: 'intersects' | 'containPoint';
    withGeom: boolean;
    /** null이면 내부 LIMIT 생략(바깥 페이지 처리) */
    limit?: number | null;
    offset?: number;
    ogcFids?: number[];
  }
): Promise<{
  dataSql: string;
  countSql: string;
  tbl: string;
  whereSql: string;
  sourceId: string;
  layerKey: string;
} | null> {
  const tbl = opts.physicalTable.replace(/"/g, '""');
  const shaped = await resolveDefSqlAgainstPhysical(def, opts.physicalTable);
  const nameExpr = shaped.nameExpr;
  const dipCol = shaped.diameterCol;
  const mopCol = shaped.materialCol;
  const lenCol = shaped.lengthCol;
  const yearCol = shaped.yearCol;
  const { fieldsTable, fieldsTableFallback } = resolveFieldsTableKeys(def, opts.physicalTable);
  const wheres = await collectListWheres(
    def,
    {
      bbox: opts.bbox,
      keyword: opts.keyword,
      yearFrom: opts.yearFrom,
      yearTo: opts.yearTo,
      diameterFrom: opts.diameterFrom,
      diameterTo: opts.diameterTo,
      materials: opts.materials,
      materialBundle: opts.materialBundle,
      emdCode: opts.emdCode,
      riCode: opts.riCode,
      supplyBlock: opts.supplyBlock,
      areaWkts5181: opts.areaWkts5181,
      areaMatch: opts.areaMatch,
    },
    opts.physicalTable
  );
  const fidList = (opts.ogcFids ?? []).filter((n) => Number.isFinite(n));
  if (fidList.length > 0) {
    wheres.push(`t.ogc_fid IN (${fidList.map((n) => Math.trunc(n)).join(',')})`);
  }

  const diamSel = dipCol ? `t."${dipCol}"::text` : `NULL`;
  const matSel = mopCol ? `t."${mopCol}"::text` : `NULL`;
  const lenSel = lenCol ? `t."${lenCol}"::text` : `NULL`;
  const yearSel = yearCol ? `t."${yearCol}"::text` : `NULL`;
  const hjdSel = shaped.hasHjd ? `COALESCE(t.hjd_cde::text,'')` : `''`;
  const geomSel = opts.withGeom
    ? `ST_AsGeoJSON(ST_Transform(t.geom, 4326))::json`
    : `NULL`;
  const recordSel = `(to_jsonb(t) - 'geom')`;
  const fieldsTableSel = `'${esc(fieldsTable)}'`;
  const fieldsFallbackSel = fieldsTableFallback
    ? `'${esc(fieldsTableFallback)}'`
    : `NULL`;
  const whereSql = wheres.length > 0 ? wheres.join(' AND ') : 'TRUE';
  const selectList = `
      '${esc(opts.sourceId)}' AS "sourceId",
      '${esc(def.key)}' AS "layerKey",
      '${esc(def.geomKind)}' AS "geomKind",
      t.ogc_fid AS "ogcFid",
      (${nameExpr}) AS name,
      ${diamSel} AS diameter,
      ${matSel} AS material,
      ${lenSel} AS length,
      ${yearSel} AS year,
      ${hjdSel} AS hjd,
      ${geomSel} AS geom,
      ${recordSel} AS record,
      ${fieldsTableSel} AS "fieldsTable",
      ${fieldsFallbackSel} AS "fieldsTableFallback"`;
  // ORDER BY 를 본 SELECT 에 두면 화면 안 전체 행의 to_jsonb 를 만든 뒤 LIMIT 한다.
  // 번호만 먼저 고르고, 그 행만 JSON 으로 만든다.
  const lim =
    opts.limit == null
      ? null
      : Math.max(1, Math.min(Number(opts.limit) || 1, 3000));
  const off = opts.offset != null && opts.offset > 0 ? Math.floor(opts.offset) : 0;
  const dataSql =
    lim == null
      ? `SELECT ${selectList}
         FROM layer."${tbl}" t
         WHERE ${whereSql}`
      : `WITH page AS (
           SELECT t.ogc_fid AS fid
           FROM layer."${tbl}" t
           WHERE ${whereSql}
           ORDER BY t.ogc_fid
           LIMIT ${lim}${off ? ` OFFSET ${off}` : ''}
         )
         SELECT ${selectList}
         FROM layer."${tbl}" t
         JOIN page p ON p.fid = t.ogc_fid
         ORDER BY t.ogc_fid`;
  const countSql = `SELECT COUNT(*)::int AS cnt FROM layer."${tbl}" t WHERE ${whereSql}`;
  return {
    dataSql,
    countSql,
    tbl,
    whereSql,
    sourceId: opts.sourceId,
    layerKey: def.key,
  };
}

/** SHP용 — 동일 필터로 원본 행 SELECT */
async function buildShpExportSql(
  def: WtlNetLayerDef,
  physicalTable: string,
  opts: ListFilterOpts
): Promise<string> {
  const tbl = physicalTable.replace(/"/g, '""');
  const wheres = await collectListWheres(def, opts, physicalTable);
  return `SELECT t.* FROM layer."${tbl}" t WHERE ${wheres.join(' AND ')}`;
}

function mapRow(row: Record<string, unknown>, collapseMaterial = true): WtlNetworkRow {
  const layerKey = asStr(row.layerKey);
  const sourceId = asStr(row.sourceId);
  const sourceLabel = sourceId ? resolveWtlNetMapSource(sourceId)?.label ?? sourceId : '';
  const def = getWtlNetLayerDef(layerKey);
  const matRaw = asStr(row.material);
  const materialFull = materialLabel(def?.materialCol, matRaw);
  const material = collapseMaterial
    ? materialDisplayLabel(def?.materialCol, matRaw)
    : materialFull || '—';
  const diameter = asStr(row.diameter) || '—';
  const length = lengthLabel(row.length);
  const year = yearOf(row.year) || '—';
  const name = asStr(row.name) || String(row.ogcFid ?? '');
  const ogcFid = Number(row.ogcFid);
  const id = sourceId ? `${sourceId}:${layerKey}:${ogcFid}` : `${layerKey}:${ogcFid}`;
  const attrs: Array<{ label: string; value: string }> = [];
  if (sourceLabel) attrs.push({ label: '관망도', value: sourceLabel });
  attrs.push(
    { label: '구분', value: layerKey },
    { label: '관리번호', value: name },
    { label: '구경', value: diameter },
    { label: '재질', value: materialFull || '—' },
    { label: '연장', value: length || '—' },
    { label: '설치연도', value: year },
    { label: '행정동코드', value: asStr(row.hjd) || '—' }
  );
  const fieldsTable = asStr(row.fieldsTable) || def?.table || null;
  const fieldsTableFallback = asStr(row.fieldsTableFallback) || null;
  return {
    id,
    layerKey,
    geomKind: (asStr(row.geomKind) as WtlNetGeomKind) || 'point',
    name,
    diameter,
    material: material || '—',
    length: length || '—',
    year,
    status: '—',
    hjd: asStr(row.hjd),
    attrs,
    geom: parseGeom(row.geom),
    record: parseJsonRecord(row.record),
    fieldsTable,
    fieldsTableFallback: fieldsTableFallback || null,
  };
}

function parseNetworkRowId(id: string): {
  sourceId?: WtlNetMapSourceId;
  layerKey: string;
  ogcFid: number;
} | null {
  const raw = String(id ?? '').trim();
  if (!raw.includes(':')) return null;
  const parts = raw.split(':');
  if (parts.length >= 3 && resolveWtlNetMapSource(parts[0]!)) {
    const ogcFid = Number(parts[parts.length - 1]);
    if (!Number.isFinite(ogcFid)) return null;
    return {
      sourceId: parts[0] as WtlNetMapSourceId,
      layerKey: parts.slice(1, -1).join(':'),
      ogcFid,
    };
  }
  const idx = raw.lastIndexOf(':');
  const layerKey = raw.slice(0, idx);
  const ogcFid = Number(raw.slice(idx + 1));
  if (!layerKey || !Number.isFinite(ogcFid)) return null;
  return { layerKey, ogcFid };
}

/**
 * 화면 범위·필터 기준 관망 목록 (조회 전용)
 */
export async function getWtlNetworkList(params: ListParams = {}): Promise<{
  rows: WtlNetworkRow[];
  total: number;
  page: number;
  pageSize: number;
}> {
  const keys = (params.layerKeys ?? []).map((k) => String(k).trim()).filter(Boolean);
  const empty = { rows: [] as WtlNetworkRow[], total: 0, page: 1, pageSize: 7 };
  if (keys.length === 0) return empty;
  const sources = parseMapSourceIds(params.mapSources)
    .map((id) => resolveWtlNetMapSource(id))
    .filter((s): s is WtlNetMapSourceDef => Boolean(s));
  if (sources.length === 0) return empty;

  const usePaging = params.pageSize != null || params.page != null;
  const pageSize = usePaging
    ? Math.max(1, Math.min(Math.floor(params.pageSize ?? 7), 100))
    : Math.max(1, Math.min(Math.floor(params.limit ?? 1500), 5000));
  const page = usePaging ? Math.max(1, Math.floor(params.page ?? 1)) : 1;
  const offset = usePaging ? (page - 1) * pageSize : 0;

  const slotCount = Math.max(keys.length * sources.length, 1);
  const limitPer = usePaging
    ? null
    : Math.max(30, Math.floor((params.limit ?? 1500) / slotCount));
  const materialBundle = await ensureMaterialTopBundle();
  const parts: NonNullable<Awaited<ReturnType<typeof buildSelect>>>[] = [];

  for (const source of sources) {
    for (const key of keys) {
      const def = getWtlNetLayerDef(key);
      if (!def?.table) continue;
      const physicalTable = await resolvePhysicalTableInSource(source, def.table);
      if (!physicalTable) continue;
      const sel = await buildSelect(def, {
        physicalTable,
        sourceId: source.id,
        bbox: params.bbox,
        keyword: params.keyword,
        yearFrom: params.yearFrom,
        yearTo: params.yearTo,
        diameterFrom: params.diameterFrom,
        diameterTo: params.diameterTo,
        materials: params.materials,
        materialBundle,
        emdCode: params.emdCode,
        riCode: params.riCode,
        supplyBlock: params.supplyBlock,
        areaWkts5181: params.areaWkts5181,
        areaMatch: params.areaMatch,
        withGeom: params.withGeom === true,
        limit: usePaging && slotCount === 1 ? pageSize : limitPer,
        offset: usePaging && slotCount === 1 ? offset : undefined,
      });
      if (sel) parts.push(sel);
    }
  }

  if (parts.length === 0) return { ...empty, page, pageSize };

  if (usePaging && parts.length === 1) {
    const only = parts[0]!;
    const [countRes, dataRes] = await Promise.all([
      db.execute(sql.raw(only.countSql)),
      db.execute(sql.raw(only.dataSql)),
    ]);
    const total = Number((countRes.rows?.[0] as { cnt?: number } | undefined)?.cnt ?? 0);
    const rows = (dataRes.rows ?? []).map((r) => mapRow(r as Record<string, unknown>, true));
    return { rows, total, page, pageSize };
  }

  const countRows = await Promise.all(
    parts.map((p) => db.execute(sql.raw(p.countSql)))
  );
  const total = countRows.reduce((sum, res) => {
    return sum + Number((res.rows?.[0] as { cnt?: number } | undefined)?.cnt ?? 0);
  }, 0);

  if (!usePaging) {
    const unionBody = parts.map((p) => `(${p.dataSql})`).join('\nUNION ALL\n');
    const res = await db.execute(
      sql.raw(`SELECT * FROM (${unionBody}) u LIMIT ${pageSize}`)
    );
    const rows = (res.rows ?? []).map((r) => mapRow(r as Record<string, unknown>, true));
    return { rows, total, page, pageSize };
  }

  const idUnion = parts
    .map(
      (p) =>
        `(SELECT '${esc(p.sourceId)}' AS sid, '${esc(p.layerKey)}' AS lk, t.ogc_fid AS fid FROM layer."${p.tbl}" t WHERE ${p.whereSql})`
    )
    .join('\nUNION ALL\n');
  const idRes = await db.execute(
    sql.raw(
      `SELECT sid, lk, fid FROM (${idUnion}) u ORDER BY fid LIMIT ${pageSize} OFFSET ${offset}`
    )
  );
  const fidGroups = new Map<string, number[]>();
  for (const row of idRes.rows ?? []) {
    const r = row as { sid?: unknown; lk?: unknown; fid?: unknown };
    const sid = String(r.sid ?? '');
    const lk = String(r.lk ?? '');
    const fid = Number(r.fid);
    if (!sid || !lk || !Number.isFinite(fid)) continue;
    const gkey = `${sid}\0${lk}`;
    const list = fidGroups.get(gkey) ?? [];
    list.push(fid);
    fidGroups.set(gkey, list);
  }
  const pageParts = await Promise.all(
    parts.map(async (p) => {
      const fids = fidGroups.get(`${p.sourceId}\0${p.layerKey}`);
      if (!fids || fids.length === 0) return [] as WtlNetworkRow[];
      const def = getWtlNetLayerDef(p.layerKey);
      if (!def) return [] as WtlNetworkRow[];
      const picked = await buildSelect(def, {
        physicalTable: p.tbl,
        sourceId: p.sourceId as WtlNetMapSourceId,
        bbox: params.bbox,
        keyword: params.keyword,
        yearFrom: params.yearFrom,
        yearTo: params.yearTo,
        diameterFrom: params.diameterFrom,
        diameterTo: params.diameterTo,
        materials: params.materials,
        materialBundle,
        emdCode: params.emdCode,
        riCode: params.riCode,
        supplyBlock: params.supplyBlock,
        areaWkts5181: params.areaWkts5181,
        areaMatch: params.areaMatch,
        withGeom: false,
        ogcFids: fids,
      });
      if (!picked) return [] as WtlNetworkRow[];
      const res = await db.execute(sql.raw(picked.dataSql));
      return (res.rows ?? []).map((r) => mapRow(r as Record<string, unknown>, true));
    })
  );
  const order = new Map<string, number>();
  (idRes.rows ?? []).forEach((row, i) => {
    const r = row as { sid?: unknown; lk?: unknown; fid?: unknown };
    order.set(`${String(r.sid ?? '')}\0${String(r.lk ?? '')}\0${Number(r.fid)}`, i);
  });
  const rows = pageParts.flat().sort((a, b) => {
    const pa = parseNetworkRowId(a.id);
    const pb = parseNetworkRowId(b.id);
    const ka = `${pa?.sourceId ?? ''}\0${a.layerKey}\0${pa?.ogcFid ?? 0}`;
    const kb = `${pb?.sourceId ?? ''}\0${b.layerKey}\0${pb?.ogcFid ?? 0}`;
    return (order.get(ka) ?? 0) - (order.get(kb) ?? 0);
  });
  return { rows, total, page, pageSize };
}

export type WtlNetworkListBatchSlot = {
  /** 클라이언트 슬롯 키 (출처:레이어 등) */
  key: string;
  layerKey: string;
  mapSources?: string[];
};

export type WtlNetworkListBatchBox = {
  rows: WtlNetworkRow[];
  total: number;
  page: number;
  pageSize: number;
};

/**
 * 시설목록 배치 — 슬롯(레이어×출처) N개를 한 요청으로 조회.
 * 슬롯마다 getWtlNetworkList(page)와 동일 결과. 빈 슬롯은 boxes에 넣지 않음.
 */
export async function getWtlNetworkListBatch(
  params: Omit<ListParams, 'layerKeys' | 'mapSources' | 'limit'> & {
    slots?: WtlNetworkListBatchSlot[];
  } = {}
): Promise<{ boxes: Record<string, WtlNetworkListBatchBox> }> {
  const slots = (params.slots ?? [])
    .map((s) => ({
      key: String(s?.key ?? '').trim(),
      layerKey: String(s?.layerKey ?? '').trim(),
      mapSources: Array.isArray(s?.mapSources)
        ? s.mapSources.map((id) => String(id).trim()).filter(Boolean)
        : [],
    }))
    .filter((s) => s.key && s.layerKey);
  const boxes: Record<string, WtlNetworkListBatchBox> = {};
  if (slots.length === 0) return { boxes };

  // 재질 번들·물리테이블 캐시를 한 워커에서 공유
  await ensureMaterialTopBundle();

  const shared: Omit<ListParams, 'layerKeys' | 'mapSources'> = {
    bbox: params.bbox,
    keyword: params.keyword,
    yearFrom: params.yearFrom,
    yearTo: params.yearTo,
    diameterFrom: params.diameterFrom,
    diameterTo: params.diameterTo,
    materials: params.materials,
    emdCode: params.emdCode,
    riCode: params.riCode,
    supplyBlock: params.supplyBlock,
    areaWkts5181: params.areaWkts5181,
    withGeom: params.withGeom === true,
    page: params.page,
    pageSize: params.pageSize,
  };

  await Promise.all(
    slots.map(async (slot) => {
      try {
        const result = await getWtlNetworkList({
          ...shared,
          layerKeys: [slot.layerKey],
          mapSources: slot.mapSources.length > 0 ? slot.mapSources : undefined,
        });
        if (result.total <= 0 && result.rows.length === 0) return;
        boxes[slot.key] = {
          rows: result.rows,
          total: result.total,
          page: result.page,
          pageSize: result.pageSize,
        };
      } catch (e) {
        console.error('[getWtlNetworkListBatch]', slot.key, e);
      }
    })
  );

  return { boxes };
}

/**
 * 1건 상세 (+ geom WGS84)
 */
export async function getWtlNetworkDetail(params: {
  id?: string;
  layerKey?: string;
  ogcFid?: number;
  mapSource?: string;
}): Promise<{ row: WtlNetworkRow | null }> {
  let layerKey = String(params.layerKey ?? '').trim();
  let ogcFid = Number(params.ogcFid);
  let sourceId = String(params.mapSource ?? '').trim() as WtlNetMapSourceId | '';
  const id = String(params.id ?? '').trim();
  if (id) {
    const parsed = parseNetworkRowId(id);
    if (parsed) {
      layerKey = parsed.layerKey;
      ogcFid = parsed.ogcFid;
      if (parsed.sourceId) sourceId = parsed.sourceId;
    }
  }
  if (!layerKey || !Number.isFinite(ogcFid)) return { row: null };

  const def = getWtlNetLayerDef(layerKey);
  if (!def?.table) return { row: null };
  const source =
    resolveWtlNetMapSource(sourceId) ??
    resolveWtlNetMapSource('상수') ??
    loadWtlNetMapSourcesFromTablesJson()[0];
  if (!source) return { row: null };
  const physicalTable = await resolvePhysicalTableInSource(source, def.table);
  if (!physicalTable) return { row: null };

  const tbl = physicalTable.replace(/"/g, '""');
  const shaped = await resolveDefSqlAgainstPhysical(def, physicalTable);
  const nameExpr = shaped.nameExpr;
  const dipCol = shaped.diameterCol;
  const mopCol = shaped.materialCol;
  const lenCol = shaped.lengthCol;
  const yearCol = shaped.yearCol;
  const diamSel = dipCol ? `t."${dipCol}"::text` : `NULL`;
  const matSel = mopCol ? `t."${mopCol}"::text` : `NULL`;
  const lenSel = lenCol ? `t."${lenCol}"::text` : `NULL`;
  const yearSel = yearCol ? `t."${yearCol}"::text` : `NULL`;
  const hjdSel = shaped.hasHjd ? `COALESCE(t.hjd_cde::text,'')` : `''`;
  const { fieldsTable, fieldsTableFallback } = resolveFieldsTableKeys(def, physicalTable);
  const fieldsFallbackSel = fieldsTableFallback
    ? `'${esc(fieldsTableFallback)}'`
    : `NULL`;

  const res = await db.execute(
    sql.raw(
      `SELECT
        '${esc(source.id)}' AS "sourceId",
        '${esc(def.key)}' AS "layerKey",
        '${esc(def.geomKind)}' AS "geomKind",
        t.ogc_fid AS "ogcFid",
        (${nameExpr}) AS name,
        ${diamSel} AS diameter,
        ${matSel} AS material,
        ${lenSel} AS length,
        ${yearSel} AS year,
        ${hjdSel} AS hjd,
        ST_AsGeoJSON(ST_Transform(t.geom, 4326))::json AS geom,
        (to_jsonb(t) - 'geom') AS record,
        '${esc(fieldsTable)}' AS "fieldsTable",
        ${fieldsFallbackSel} AS "fieldsTableFallback"
      FROM layer."${tbl}" t
      WHERE t.ogc_fid = ${ogcFid}
      LIMIT 1`
    )
  );
  const raw = res.rows?.[0] as Record<string, unknown> | undefined;
  if (!raw) return { row: null };
  return { row: mapRow(raw, true) };
}

/**
 * 지도 클릭(3857) 근처 1건
 */
/**
 * 클릭 우선순위 — tables.json define_table_shp_type 기준.
 * POINT(1) > LINE(2) > POLYGON(3). 작을수록 우선.
 */
function atPointGeomRank(shpOrKind: string | undefined): number {
  const k = String(shpOrKind ?? '')
    .trim()
    .toUpperCase();
  if (k === 'POINT' || k === 'MULTIPOINT') return 0;
  if (k === 'LINE' || k === 'LINESTRING' || k === 'MULTILINESTRING') return 1;
  if (
    k === 'POLYGON' ||
    k === 'MULTIPOLYGON' ||
    k === 'AREA' ||
    k === 'SURFACE'
  ) {
    return 2;
  }
  const low = k.toLowerCase();
  if (low === 'point') return 0;
  if (low === 'line') return 1;
  if (low === 'area' || low === 'polygon') return 2;
  return 1;
}

/** 물리 테이블 → define_table_shp_type (없으면 null) */
function shpTypeForTable(tableName: string): string | null {
  const want = String(tableName ?? '')
    .trim()
    .toLowerCase();
  if (!want) return null;
  return loadTablesJsonShpByName().get(want) ?? null;
}

function geomKindFromShp(
  shpOrKind: string | undefined,
  fallback: WtlNetGeomKind
): WtlNetGeomKind {
  const rank = atPointGeomRank(shpOrKind);
  if (rank === 0) return 'point';
  if (rank === 1) return 'line';
  if (rank === 2) return 'area';
  return fallback;
}

export async function getWtlNetworkAtPoint(params: {
  x: number;
  y: number;
  layerKeys?: string[];
  mapSources?: string[];
  /** 미터 단위 대략 버퍼 (3857) */
  tolerance?: number;
  keyword?: string;
  yearFrom?: number | null;
  yearTo?: number | null;
  diameterFrom?: number | null;
  diameterTo?: number | null;
  materials?: string[];
}): Promise<{ row: WtlNetworkRow | null; rows: WtlNetworkRow[] }> {
  const keys = (params.layerKeys ?? []).map((k) => String(k).trim()).filter(Boolean);
  const sources = parseMapSourceIds(params.mapSources)
    .map((id) => resolveWtlNetMapSource(id))
    .filter((s): s is WtlNetMapSourceDef => Boolean(s));
  const x = Number(params.x);
  const y = Number(params.y);
  if (!Number.isFinite(x) || !Number.isFinite(y) || keys.length === 0 || sources.length === 0) {
    return { row: null, rows: [] };
  }
  const tol = Math.max(1, Number(params.tolerance) || 8);
  const materialBundle = await ensureMaterialTopBundle();

  type Hit = { row: WtlNetworkRow; rank: number; idx: number; dist: number };
  const hits: Hit[] = [];

  for (const source of sources) {
    for (const key of keys) {
      const def = getWtlNetLayerDef(key);
      if (!def?.table) continue;
      const physicalTable = await resolvePhysicalTableInSource(source, def.table);
      if (!physicalTable) continue;
      try {
        const tbl = physicalTable.replace(/"/g, '""');
        const saa = wtlNetSaaSql(def);
        const saaClause = saa ? `AND ${saa}` : '';
        const shaped = await resolveDefSqlAgainstPhysical(def, physicalTable);
        const nameExpr = shaped.nameExpr;
        const dipCol = shaped.diameterCol;
        const mopCol = shaped.materialCol;
        const lenCol = shaped.lengthCol;
        const yearCol = shaped.yearCol;
        const diamSel = dipCol ? `t."${dipCol}"::text` : `NULL`;
        const matSel = mopCol ? `t."${mopCol}"::text` : `NULL`;
        const lenSel = lenCol ? `t."${lenCol}"::text` : `NULL`;
        const yearSel = yearCol ? `t."${yearCol}"::text` : `NULL`;
        const hjdSel = shaped.hasHjd ? `COALESCE(t.hjd_cde::text,'')` : `''`;
        const { fieldsTable, fieldsTableFallback } = resolveFieldsTableKeys(
          def,
          physicalTable
        );
        const fieldsFallbackSel = fieldsTableFallback
          ? `'${esc(fieldsTableFallback)}'`
          : `NULL`;
        // 물리 테이블 shp_type 우선 (POINT > LINE > POLYGON)
        const shp =
          shpTypeForTable(physicalTable) ||
          shpTypeForTable(def.table) ||
          def.geomKind;
        const geomKindOut = geomKindFromShp(shp, def.geomKind);
        const physCols = await listLayerPhysicalColumns(physicalTable);
        const physColSet = new Set(physCols.map((c) => c.toLowerCase()));

        const attrParts: string[] = [];
        if (dipCol && params.diameterFrom != null && params.diameterTo != null) {
          attrParts.push(
            `(
            NULLIF(regexp_replace(COALESCE(t."${dipCol}"::text,''), '[^0-9.]', '', 'g'),'') IS NULL
            OR (
              NULLIF(regexp_replace(COALESCE(t."${dipCol}"::text,''), '[^0-9.]', '', 'g'),'') ~ '^[0-9]+(\\.[0-9]+)?$'
              AND NULLIF(regexp_replace(COALESCE(t."${dipCol}"::text,''), '[^0-9.]', '', 'g'),'')::numeric
                BETWEEN ${Number(params.diameterFrom)} AND ${Number(params.diameterTo)}
            )
          )`
          );
        }
        if (yearCol && params.yearFrom != null && params.yearTo != null) {
          attrParts.push(
            `(
            NULLIF(left(regexp_replace(COALESCE(t."${yearCol}"::text,''), '[^0-9]', '', 'g'), 4),'') IS NULL
            OR (
              NULLIF(left(regexp_replace(COALESCE(t."${yearCol}"::text,''), '[^0-9]', '', 'g'), 4),'') ~ '^[0-9]{4}$'
              AND NULLIF(left(regexp_replace(COALESCE(t."${yearCol}"::text,''), '[^0-9]', '', 'g'), 4),'')::int
                BETWEEN ${Number(params.yearFrom)} AND ${Number(params.yearTo)}
            )
          )`
          );
        }
        if (mopCol && params.materials && params.materials.length > 0) {
          const bundle = await ensureMaterialFilterBundle(materialDomainOfTable(def.table));
          const mw = buildMaterialWhere(mopCol, params.materials, bundle);
          if (mw) attrParts.push(mw);
        }
        const kw = String(params.keyword ?? '').trim();
        if (kw) {
          const like = `%${esc(kw)}%`;
          const parts = [`${nameExpr} ILIKE '${like}'`];
          if (physColSet.has('ftr_idn')) {
            parts.push(`COALESCE(t.ftr_idn::text,'') ILIKE '${like}'`);
          }
          if (dipCol) parts.push(`COALESCE(t."${dipCol}"::text,'') ILIKE '${like}'`);
          if (mopCol) parts.push(`COALESCE(t."${mopCol}"::text,'') ILIKE '${like}'`);
          attrParts.push(`(${parts.join(' OR ')})`);
        }
        const attrSql = attrParts.map((w) => `AND ${w}`).join('\n            ');

        const res = await db.execute(
          sql.raw(
            `SELECT
            '${esc(source.id)}' AS "sourceId",
            '${esc(def.key)}' AS "layerKey",
            '${esc(geomKindOut)}' AS "geomKind",
            t.ogc_fid AS "ogcFid",
            (${nameExpr}) AS name,
            ${diamSel} AS diameter,
            ${matSel} AS material,
            ${lenSel} AS length,
            ${yearSel} AS year,
            ${hjdSel} AS hjd,
            ST_AsGeoJSON(ST_Transform(t.geom, 4326))::json AS geom,
            (to_jsonb(t) - 'geom') AS record,
            '${esc(fieldsTable)}' AS "fieldsTable",
            ${fieldsFallbackSel} AS "fieldsTableFallback",
            ST_Distance(
              ST_Transform(t.geom, 3857),
              ST_SetSRID(ST_MakePoint(${x}, ${y}), 3857)
            ) AS dist
          FROM layer."${tbl}" t
          WHERE t.geom IS NOT NULL
            ${saaClause}
            ${attrSql}
            AND ST_DWithin(
              ST_Transform(t.geom, 3857),
              ST_SetSRID(ST_MakePoint(${x}, ${y}), 3857),
              ${tol}
            )
          ORDER BY dist
          LIMIT 1`
          )
        );
        const raw = res.rows?.[0] as Record<string, unknown> | undefined;
        if (!raw) continue;
        const dist = Number(raw.dist);
        hits.push({
          row: mapRow(raw, true),
          rank: atPointGeomRank(shp),
          // 분할 키(defineTable)·layerKey 우선 — 동일 LINE끼리 idx 순서
          idx: defineTableIdxForSort([
            def.defineTable,
            def.key,
            def.table,
            physicalTable,
          ]),
          dist: Number.isFinite(dist) ? dist : Number.POSITIVE_INFINITY,
        });
      } catch (e) {
        // 한글명 remap 등으로 한 레이어 SQL이 깨져도 다른 레이어 클릭은 유지
        console.warn(
          '[getWtlNetworkAtPoint]',
          key,
          physicalTable,
          e instanceof Error ? e.message : e
        );
      }
    }
  }

  if (hits.length === 0) return { row: null, rows: [] };
  // POINT → LINE → POLYGON, 이후 define_table_idx, 동률이면 거리
  hits.sort((a, b) => a.rank - b.rank || a.idx - b.idx || a.dist - b.dist);
  const rows = hits.map((h) => h.row);
  return { row: rows[0] ?? null, rows };
}

/** 위치 검색 블록 원천 — 상수=급수블록, 하수=처리분구 */
const LOCATION_BLOCK_SOURCE = {
  wtl: { table: 'wtl_wtsba_as', namCol: 'wbb_nam', cdeCol: 'wbb_cde' },
  swl: { table: 'swl_dodp_as', namCol: 'ddp_nam', cdeCol: null },
} as const;

/** layer 스키마에서 해당 이름 계열 테이블명 */
async function discoverLocationBlockTables(table: string): Promise<string[]> {
  const disco = await db.execute(
    sql.raw(
      `SELECT lower(table_name) AS t
       FROM information_schema.tables
       WHERE table_schema = 'layer'
         AND lower(table_name) LIKE '%${esc(table)}'`
    )
  );
  return [
    ...new Set(
      (disco.rows ?? [])
        .map((r) => String((r as { t?: string }).t ?? '').trim())
        .filter(Boolean)
    ),
  ];
}

/**
 * 급수블록(domain=swl: 처리분구) 도형 WKT(EPSG:5181) — 동일 이름/부호 면 합침
 */
export async function getWtlSupplyBlockGeometry(params: {
  block?: string;
  domain?: string;
} = {}): Promise<{ wkt: string | null; error?: string }> {
  const block = String(params.block ?? '').trim();
  if (!block) return { wkt: null, error: 'block required' };
  const { table, namCol, cdeCol } = LOCATION_BLOCK_SOURCE[parseNetworkDomain(params.domain)];
  const tables = await discoverLocationBlockTables(table);
  if (tables.length === 0) return { wkt: null, error: `${table} not found` };

  const safeBlock = esc(block);
  for (const tbl of tables) {
    const hasNam = await tableHasColumn(tbl, namCol);
    const hasCde = cdeCol ? await tableHasColumn(tbl, cdeCol) : false;
    if (!hasNam && !hasCde) continue;
    const whereParts: string[] = [];
    if (hasNam) whereParts.push(`NULLIF(trim(${namCol}::text),'') = '${safeBlock}'`);
    if (hasCde) whereParts.push(`NULLIF(trim(${cdeCol}::text),'') = '${safeBlock}'`);
    const safe = tbl.replace(/"/g, '""');
    try {
      const res = await db.execute(
        sql.raw(
          `SELECT ST_AsText(ST_Transform(ST_UnaryUnion(ST_Collect(geom)), 5181)) AS wkt
           FROM layer."${safe}"
           WHERE geom IS NOT NULL AND (${whereParts.join(' OR ')})`
        )
      );
      const wkt = asStr((res.rows?.[0] as { wkt?: unknown } | undefined)?.wkt);
      if (wkt) return { wkt };
    } catch {
      /* try next table */
    }
  }
  return { wkt: null, error: 'supply block geometry not found' };
}

/** 행정경계와 겹친 면적이 작은 쪽의 이 비율 이하면 경계만 맞닿은 옆 블록으로 보고 목록에서 뺌 */
const LOCATION_BLOCK_MIN_OVERLAP = 0.01;

/**
 * 급수블록 검색 옵션 — layer.wtl_wtsba_as(및 *_wtl_wtsba_as) 블록명 목록.
 * domain=swl 이면 layer.swl_dodp_as 처리분구명 목록.
 * 읍면동·리 코드가 오면 그 행정경계 안에 걸친 것만 (리 우선)
 */
export async function listWtlSupplyBlockOptions(params: {
  domain?: string;
  emdCode?: string;
  riCode?: string;
} = {}): Promise<{
  options: { value: string; label: string }[];
}> {
  const { table, namCol, cdeCol } = LOCATION_BLOCK_SOURCE[parseNetworkDomain(params.domain)];
  const tables = await discoverLocationBlockTables(table);
  if (tables.length === 0) return { options: [] };

  const riCode = String(params.riCode ?? '').trim();
  const emdCode = String(params.emdCode ?? '').trim();
  let areaWkt: string | null = null;
  if (riCode || emdCode) {
    const area = riCode ? await getRiGeometry({ riCode }) : await getEmdGeometry({ emdCode });
    areaWkt = area.wkt;
    if (!areaWkt) return { options: [] };
  }

  const unions: string[] = [];
  for (const tbl of tables) {
    const hasNam = await tableHasColumn(tbl, namCol);
    const hasCde = cdeCol ? await tableHasColumn(tbl, cdeCol) : false;
    if (!hasNam && !hasCde) continue;
    const labelExpr = hasNam
      ? hasCde
        ? `COALESCE(NULLIF(trim(${namCol}::text),''), NULLIF(trim(${cdeCol}::text),''))`
        : `NULLIF(trim(${namCol}::text),'')`
      : `NULLIF(trim(${cdeCol}::text),'')`;
    const safe = tbl.replace(/"/g, '""');
    const geomSelect = areaWkt ? ', ST_MakeValid(ST_Transform(geom, 5181)) AS geom' : '';
    unions.push(
      `SELECT ${labelExpr} AS label${geomSelect} FROM layer."${safe}" WHERE ${labelExpr} IS NOT NULL`
    );
  }
  if (unions.length === 0) return { options: [] };

  const source = `(${unions.join(' UNION ALL ')}) u`;
  const res = await db.execute(
    sql.raw(
      areaWkt
        ? `WITH area AS (SELECT ST_MakeValid(ST_GeomFromText('${esc(areaWkt)}', 5181)) AS g),
           blk AS (SELECT label, ST_UnaryUnion(ST_Collect(geom)) AS g FROM ${source} GROUP BY label)
           SELECT blk.label FROM blk, area
           WHERE trim(blk.label) <> ''
             AND ST_Intersects(blk.g, area.g)
             AND ST_Area(ST_Intersection(blk.g, area.g))
               > ${LOCATION_BLOCK_MIN_OVERLAP} * LEAST(ST_Area(blk.g), ST_Area(area.g))
           ORDER BY blk.label`
        : `SELECT DISTINCT label FROM ${source}
           WHERE label IS NOT NULL AND trim(label) <> ''
           ORDER BY label`
    )
  );
  const options: { value: string; label: string }[] = [];
  const seen = new Set<string>();
  for (const row of res.rows ?? []) {
    const label = asStr((row as { label?: unknown }).label);
    if (!label || seen.has(label)) continue;
    seen.add(label);
    options.push({ value: label, label });
  }
  return { options };
}

/**
 * tables.json 그룹 후보를 읽고, define_table_name이 layer에 실제로 있는 그룹만 반환
 */
export async function listWtlNetMapSources(): Promise<{
  sources: WtlNetMapSourcePayload[];
}> {
  const candidates = loadWtlNetMapSourcesFromTablesJson();
  const allNames = candidates.flatMap((s) => [...s.tables]);
  const existing = await existingLayerTables(allNames);
  const metaByName = loadTablesJsonMetaByName();

  const sources: WtlNetMapSourcePayload[] = [];
  for (const source of candidates) {
    const liveTables = source.tables.filter((t) =>
      existing.has(String(t).toLowerCase())
    );
    if (liveTables.length === 0) continue;
    const liveSet = new Set(liveTables.map((t) => String(t).toLowerCase()));
    // 분할 레이어(wtl_pipe_lm_etc 등)는 DB에 없고 부모만 있는 경우가 많음.
    // parents_layer가 실테이블이면 그룹 tables에 분할명도 유지 (가용·WMS·버튼용)
    const tables: string[] = [];
    const seen = new Set<string>();
    for (const raw of source.tables) {
      const name = String(raw ?? '').trim();
      const low = name.toLowerCase();
      if (!name || seen.has(low)) continue;
      if (liveSet.has(low)) {
        seen.add(low);
        tables.push(name);
        continue;
      }
      const parents = metaByName.get(low)?.parentsLayer ?? '';
      if (parents && liveSet.has(parents)) {
        seen.add(low);
        tables.push(name);
      }
    }
    sources.push({
      id: source.id,
      label: source.label,
      tables,
    });
  }
  return { sources };
}

type TablesJsonMetaRow = {
  define_table_name?: string;
  define_table_schema?: string;
  define_table_parents_layer?: string;
  define_table_shp_type?: string;
  define_table_idx?: string | number;
};

function loadTablesJsonMetaByName(): Map<
  string,
  { schema: 'layer' | 'public_layer'; parentsLayer: string | null }
> {
  const map = new Map<
    string,
    { schema: 'layer' | 'public_layer'; parentsLayer: string | null }
  >();
  try {
    const raw = fs.readFileSync(TABLES_JSON_PATH, 'utf8');
    const rows = JSON.parse(raw) as TablesJsonMetaRow[];
    for (const row of rows) {
      const name = String(row.define_table_name ?? '')
        .trim()
        .toLowerCase();
      if (!name) continue;
      const schema =
        String(row.define_table_schema ?? '')
          .trim()
          .toLowerCase() === 'public_layer'
          ? ('public_layer' as const)
          : ('layer' as const);
      const parents = String(row.define_table_parents_layer ?? '')
        .trim()
        .toLowerCase();
      map.set(name, { schema, parentsLayer: parents || null });
    }
  } catch {
    /* empty */
  }
  return map;
}

/** define_table_name → define_table_shp_type (UPPER) */
let tablesJsonShpCache: Map<string, string> | null = null;
function loadTablesJsonShpByName(): Map<string, string> {
  if (tablesJsonShpCache) return tablesJsonShpCache;
  const map = new Map<string, string>();
  try {
    const raw = fs.readFileSync(TABLES_JSON_PATH, 'utf8');
    const rows = JSON.parse(raw) as TablesJsonMetaRow[];
    for (const row of rows) {
      const name = String(row.define_table_name ?? '')
        .trim()
        .toLowerCase();
      const shp = String(row.define_table_shp_type ?? '')
        .trim()
        .toUpperCase();
      if (!name || !shp || map.has(name)) continue;
      map.set(name, shp);
    }
  } catch {
    /* empty */
  }
  tablesJsonShpCache = map;
  return map;
}

/** define_table_name → define_table_idx (숫자, 없으면 999999) */
let tablesJsonIdxCache: Map<string, number> | null = null;
function loadTablesJsonIdxByName(): Map<string, number> {
  if (tablesJsonIdxCache) return tablesJsonIdxCache;
  const map = new Map<string, number>();
  try {
    const raw = fs.readFileSync(TABLES_JSON_PATH, 'utf8');
    const rows = JSON.parse(raw) as TablesJsonMetaRow[];
    for (const row of rows) {
      const name = String(row.define_table_name ?? '')
        .trim()
        .toLowerCase();
      if (!name || map.has(name)) continue;
      const idxRaw = parseInt(String(row.define_table_idx ?? ''), 10);
      map.set(name, Number.isFinite(idxRaw) ? idxRaw : 999999);
    }
  } catch {
    /* empty */
  }
  tablesJsonIdxCache = map;
  return map;
}

function defineTableIdxForSort(names: readonly (string | null | undefined)[]): number {
  const map = loadTablesJsonIdxByName();
  for (const n of names) {
    const key = String(n ?? '')
      .trim()
      .toLowerCase();
    if (!key) continue;
    const idx = map.get(key);
    if (idx != null) return idx;
  }
  return 999999;
}

/** 스키마 테이블 목록·가용키 API 프로세스 캐시 TTL (DDL 드묾) */
const WTL_NET_SCHEMA_TABLES_TTL_MS = 90_000;

type SchemaTablesCacheEntry = { at: number; tables: Set<string> };
const schemaTablesCache = new Map<'layer' | 'public_layer', SchemaTablesCacheEntry>();

type AvailableLayerKeysCacheEntry = {
  at: number;
  value: {
    availableKeys: string[];
    physicalBySource: Record<string, Record<string, string>>;
  };
};
const availableLayerKeysCache = new Map<string, AvailableLayerKeysCacheEntry>();

/** pg_tables 스키마 전체 (소문자) — TTL 내 재사용 */
async function loadSchemaTableNames(
  schema: 'layer' | 'public_layer'
): Promise<Set<string>> {
  const hit = schemaTablesCache.get(schema);
  if (hit && Date.now() - hit.at < WTL_NET_SCHEMA_TABLES_TTL_MS) {
    return hit.tables;
  }
  const res = await db.execute(
    sql.raw(
      `SELECT lower(tablename) AS t
       FROM pg_catalog.pg_tables
       WHERE schemaname = '${schema}'`
    )
  );
  const tables = new Set(
    (res.rows ?? [])
      .map((r) => String((r as { t?: string }).t ?? '').trim().toLowerCase())
      .filter(Boolean)
  );
  schemaTablesCache.set(schema, { at: Date.now(), tables });
  return tables;
}

/** layer·public_layer 실테이블 존재 여부 (소문자 테이블명 Set) */
async function existingTablesInSchema(
  schema: 'layer' | 'public_layer',
  tableNames: readonly string[]
): Promise<Set<string>> {
  const names = [
    ...new Set(
      tableNames.map((t) => String(t ?? '').trim().toLowerCase()).filter(Boolean)
    ),
  ];
  if (names.length === 0) return new Set();
  const all = await loadSchemaTableNames(schema);
  const out = new Set<string>();
  for (const n of names) {
    if (all.has(n)) out.add(n);
  }
  return out;
}

function availableLayerKeysCacheKey(
  sourceIds: string[],
  keys: string[]
): string {
  return `${[...sourceIds].sort().join('\0')}\n${[...keys].sort().join('\0')}`;
}

/**
 * 관망조회 탭 레이어 — 선택 출처 기준 DB에 실제 있는 키만.
 * (saa 분할 키는 부모 물리 테이블 존재 시 가능)
 */
export async function listWtlNetworkAvailableLayerKeys(params: {
  mapSources?: string[];
  layerKeys?: string[];
} = {}): Promise<{
  availableKeys: string[];
  /** 출처별 논리키 → 한글명·데이터 실존 기준 물리 테이블 (범례·WMS·조회) */
  physicalBySource: Record<string, Record<string, string>>;
}> {
  const keys = (params.layerKeys ?? [])
    .map((k) => String(k ?? '').trim())
    .filter(Boolean);
  if (keys.length === 0) return { availableKeys: [], physicalBySource: {} };

  const sourceIds = parseMapSourceIds(params.mapSources);
  const cacheKey = availableLayerKeysCacheKey(sourceIds, keys);
  const cached = availableLayerKeysCache.get(cacheKey);
  if (cached && Date.now() - cached.at < WTL_NET_SCHEMA_TABLES_TTL_MS) {
    return {
      availableKeys: [...cached.value.availableKeys],
      physicalBySource: Object.fromEntries(
        Object.entries(cached.value.physicalBySource).map(([sid, byKey]) => [
          sid,
          { ...byKey },
        ])
      ),
    };
  }
  const sources = sourceIds
    .map((id) => resolveWtlNetMapSource(id))
    .filter((s): s is WtlNetMapSourceDef => Boolean(s));
  const metaByName = loadTablesJsonMetaByName();

  const layerCandidates = new Set<string>();
  const publicCandidates = new Set<string>();

  type KeyPlan = {
    key: string;
    layerNames: string[];
    publicNames: string[];
  };
  const plans: KeyPlan[] = [];

  for (const key of keys) {
    const def = getWtlNetLayerDef(key);
    const meta = metaByName.get(key.toLowerCase());
    const layerNames = new Set<string>();
    const publicNames = new Set<string>();

    const add = (name: string | null | undefined, schemaHint?: 'layer' | 'public_layer') => {
      const n = String(name ?? '')
        .trim()
        .toLowerCase();
      if (!n) return;
      const schema = schemaHint ?? metaByName.get(n)?.schema ?? 'layer';
      if (schema === 'public_layer') publicNames.add(n);
      else layerNames.add(n);
    };

    const baseTable = String(def?.table ?? '').trim();
    const defineName = String(def?.defineTable ?? '').trim();
    const keyName = String(key ?? '').trim();
    const isVirtualSplit =
      !!baseTable &&
      ((!!keyName && keyName.toLowerCase() !== baseTable.toLowerCase()) ||
        (!!defineName && defineName.toLowerCase() !== baseTable.toLowerCase()));

    const isSwlKey =
      keyName.toLowerCase().startsWith('swl_') ||
      baseTable.toLowerCase().startsWith('swl_') ||
      defineName.toLowerCase().startsWith('swl_');

    if (isWtlNetZoneLayerKey(key) || isSwlKey) {
      // 급수구역·하수 — 출처(상수/광역) tables와 무관, layer 스키마 실존만 검사
      // (하수는 상수 그룹 tables에 없어 기존 경로면 가용키가 전부 탈락함)
      add(def?.table);
      add(def?.defineTable);
      add(key);
      for (const base of [def?.table, def?.defineTable, key]) {
        for (const n of listWtlNetSameKorTables(String(base ?? ''))) add(n);
      }
      if (meta?.parentsLayer) add(meta.parentsLayer, meta.schema);
      if (meta) add(key, meta.schema);
    } else if (def?.table && sources.length > 0) {
      // 출처가 있으면 해당 그룹 테이블만 후보 — 상수 wtl_pipe_lm 이 대진 가용을 오염시키지 않음
      for (const source of sources) {
        if (isVirtualSplit) {
          // 관로 분할: 그룹 내 parents_layer가 부모 관로(wtl_pipe_lm 등)인 레이어만 후보.
          // DB에는 부모만 있는 경우가 많아 parents/부모 remap도 존재 검사에 포함.
          let splitInGroup = false;
          const keyLow = keyName.toLowerCase();
          const defineLow = defineName.toLowerCase();
          const baseLow = baseTable.toLowerCase();
          for (const raw of source.tables) {
            const table = String(raw ?? '')
              .trim()
              .toLowerCase();
            if (!table) continue;
            const parents = metaByName.get(table)?.parentsLayer ?? '';
            const parentOk =
              (!!baseLow &&
                (parents === baseLow || parents.endsWith(baseLow))) ||
              parents.endsWith('wtl_pipe_lm');
            if (!parentOk) continue;
            const matchesKey =
              table === keyLow ||
              table.endsWith(`_${keyLow}`) ||
              table.endsWith(keyLow) ||
              (!!defineLow &&
                (table === defineLow ||
                  table.endsWith(`_${defineLow}`) ||
                  table.endsWith(defineLow))) ||
              listWtlNetSameKorTablesInGroup(source.tables, keyName).includes(table) ||
              (!!defineName &&
                listWtlNetSameKorTablesInGroup(source.tables, defineName).includes(table));
            if (!matchesKey) continue;
            add(table, 'layer');
            add(parents, 'layer');
            splitInGroup = true;
          }
          if (splitInGroup) {
            add(source.remapTable(baseTable), 'layer');
          }
        } else {
          // remap이 그룹에 없으면 원명(wtl_prga_ps)을 그대로 돌려 DB 실존만으로
          // 대진 가용 처리되는 것을 막음 — 그룹 tables에 속한 후보만 추가
          const addIfInSource = (name: string | null | undefined) => {
            const n = String(name ?? '')
              .trim()
              .toLowerCase();
            if (!n) return;
            if (source.tables.some((t) => String(t).toLowerCase() === n)) {
              add(n, 'layer');
            }
          };
          addIfInSource(source.remapTable(def.table));
          if (def.defineTable) addIfInSource(source.remapTable(def.defineTable));
          addIfInSource(source.remapTable(key));
          for (const n of listWtlNetSameKorTablesInGroup(source.tables, def.table)) {
            add(n, 'layer');
          }
          if (def.defineTable) {
            for (const n of listWtlNetSameKorTablesInGroup(source.tables, def.defineTable)) {
              add(n, 'layer');
            }
          }
          for (const n of listWtlNetSameKorTablesInGroup(source.tables, key)) {
            add(n, 'layer');
          }
        }
      }
    } else {
      add(def?.table);
      add(def?.defineTable);
      add(key);
      for (const base of [def?.table, def?.defineTable, key]) {
        for (const n of listWtlNetSameKorTables(String(base ?? ''))) add(n);
      }
      if (meta?.parentsLayer) add(meta.parentsLayer, meta.schema);
      if (meta) add(key, meta.schema);
    }

    for (const n of layerNames) layerCandidates.add(n);
    for (const n of publicNames) publicCandidates.add(n);
    plans.push({ key, layerNames: [...layerNames], publicNames: [...publicNames] });
  }

  const [layerExist, publicExist] = await Promise.all([
    existingTablesInSchema('layer', [...layerCandidates]),
    existingTablesInSchema('public_layer', [...publicCandidates]),
  ]);

  const availableKeys: string[] = [];
  for (const plan of plans) {
    const ok =
      plan.layerNames.some((n) => layerExist.has(n)) ||
      plan.publicNames.some((n) => publicExist.has(n));
    if (ok) availableKeys.push(plan.key);
  }

  /**
   * 출처×키 → 물리 테이블.
   * 테이블 존재(layerExist)만으로 고른다 — 키마다 geom LIMIT 1을 치면
   * 가용키 API가 레이어 WMS 표시를 가로막는다.
   * (geom 우선 해석은 상세·목록 등 resolvePhysicalTableInSource 경로 유지)
   */
  const physicalBySource: Record<string, Record<string, string>> = {};
  for (const source of sources) {
    const byKey: Record<string, string> = {};
    for (const key of availableKeys) {
      const def = getWtlNetLayerDef(key);
      const base = String(def?.table ?? key)
        .trim()
        .toLowerCase();
      if (!base) continue;
      const keyLow = String(key ?? '')
        .trim()
        .toLowerCase();
      // 하수 — 상수 출처 remap/그룹과 무관. 분할 논리키는 DB에 없고 부모만 있음
      if (keyLow.startsWith('swl_') || base.startsWith('swl_')) {
        const defineLow = String(def?.defineTable ?? '')
          .trim()
          .toLowerCase();
        const ordered = [...new Set([base, defineLow, keyLow].filter(Boolean))];
        const pick = ordered.find((n) => layerExist.has(n)) ?? null;
        if (pick) byKey[key] = pick;
        continue;
      }
      const remapped = String(source.remapTable(base) ?? '')
        .trim()
        .toLowerCase();
      const sameKorInGroup = listWtlNetSameKorTablesInGroup(source.tables, base);
      const ordered = [
        ...new Set(
          [...sameKorInGroup, remapped, base]
            .map((n) => String(n ?? '').trim().toLowerCase())
            .filter(Boolean)
        ),
      ];
      const pick = ordered.find((n) => layerExist.has(n)) ?? null;
      // physicalTableBySourceCache(geom 우선)와 별개 — 목록·상세는 resolve 경로 유지
      if (pick) byKey[key] = pick;
    }
    if (Object.keys(byKey).length > 0) physicalBySource[source.id] = byKey;
  }

  const value = { availableKeys, physicalBySource };
  availableLayerKeysCache.set(cacheKey, {
    at: Date.now(),
    value: {
      availableKeys: [...availableKeys],
      physicalBySource: Object.fromEntries(
        Object.entries(physicalBySource).map(([sid, byKey]) => [sid, { ...byKey }])
      ),
    },
  });
  return value;
}

/** 가압장·정수장 상세 하단 연관 탭 후보 */
export type WtlNetworkRelatedChildTab = {
  /** WMS·조회용 물리 테이블명 */
  table: string;
  /** defineLayer 필드용 논리 테이블명 */
  defineTable: string;
  label: string;
};

/** layer 스키마 — 본명 또는 `*_본명` 접두 테이블 */
async function resolveRelatedChildPhysicalTable(
  baseTable: string
): Promise<string | null> {
  const key = String(baseTable ?? '')
    .trim()
    .toLowerCase();
  if (!key) return null;
  if (await tableExists(key)) return key;
  const res = await db.execute(
    sql.raw(
      `SELECT lower(table_name) AS t
       FROM information_schema.tables
       WHERE table_schema = 'layer'
         AND (
           lower(table_name) = '${esc(key)}'
           OR right(lower(table_name), ${key.length + 1}) = '_${esc(key)}'
         )
       ORDER BY length(table_name) ASC
       LIMIT 1`
    )
  );
  const t = String((res.rows?.[0] as { t?: string } | undefined)?.t ?? '').trim();
  return t || null;
}

async function resolveRelatedFtrIdnColumn(
  physicalTable: string
): Promise<string | null> {
  const res = await db.execute(
    sql.raw(
      `SELECT column_name AS c
       FROM information_schema.columns
       WHERE table_schema = 'layer'
         AND lower(table_name) = '${esc(physicalTable.toLowerCase())}'
         AND lower(column_name) = 'ftr_idn'
       LIMIT 1`
    )
  );
  const c = String((res.rows?.[0] as { c?: string } | undefined)?.c ?? '').trim();
  return c || null;
}

/**
 * 부모 시설 상세 — DB에 실제 있는 자식 테이블만 탭으로.
 * table 은 WMS·조회용 물리 테이블명.
 */
export async function listWtlNetworkRelatedChildTables(params: {
  parentLayerKey?: string;
} = {}): Promise<{ tabs: WtlNetworkRelatedChildTab[] }> {
  const key = String(params.parentLayerKey ?? '')
    .trim()
    .toLowerCase();
  const candidates = RELATED_CHILD_BY_PARENT[key] ?? [];
  if (candidates.length === 0) return { tabs: [] };
  const tabs: WtlNetworkRelatedChildTab[] = [];
  for (const c of candidates) {
    const physical = await resolveRelatedChildPhysicalTable(c.defineTable);
    if (physical) {
      tabs.push({
        table: physical,
        defineTable: c.defineTable,
        label: c.label,
      });
    }
  }
  return { tabs };
}

export type WtlNetworkRelatedChildRow = {
  ogcFid: number | null;
  record: Record<string, unknown>;
  /** EPSG:4326 GeoJSON geometry (목록 클릭·지도 이동용) */
  geom: unknown | null;
};

async function resolveRelatedColumnExact(
  physicalTable: string,
  columnName: string
): Promise<string | null> {
  const colWant = String(columnName ?? '')
    .trim()
    .toLowerCase();
  if (!colWant) return null;
  const res = await db.execute(
    sql.raw(
      `SELECT column_name AS c
       FROM information_schema.columns
       WHERE table_schema = 'layer'
         AND lower(table_name) = '${esc(physicalTable.toLowerCase())}'
         AND lower(column_name) = '${esc(colWant)}'
       LIMIT 1`
    )
  );
  const c = String((res.rows?.[0] as { c?: string } | undefined)?.c ?? '').trim();
  return c || null;
}

/**
 * 부모 ftr_idn 또는 사업장명과 같은 값의 자식 현황 행 목록.
 * 수질계측기·염소투입설비는 parentBizName ↔ mtr_nam/inf_nam 매칭.
 */
export async function listWtlNetworkRelatedChildRows(params: {
  table?: string;
  defineTable?: string;
  ftrIdn?: string;
  /** 사업장명 매칭용 — 정수장명·배수지명·가압장명 */
  parentBizName?: string;
  limit?: number;
} = {}): Promise<{
  rows: WtlNetworkRelatedChildRow[];
  total: number;
  table: string;
  defineTable: string;
}> {
  const physical = String(params.table ?? '')
    .trim()
    .toLowerCase();
  const defineTable =
    String(params.defineTable ?? '').trim().toLowerCase() || physical;
  const ftrIdn = String(params.ftrIdn ?? '').trim();
  const parentBizName = String(params.parentBizName ?? '').trim();
  const limit = Math.max(1, Math.min(Number(params.limit) || 200, 500));
  const byBizName = relatedChildMatchByBizName(defineTable);
  const matchValue = byBizName ? parentBizName || ftrIdn : ftrIdn;
  if (!physical || !matchValue) {
    return { rows: [], total: 0, table: physical, defineTable };
  }
  const resolved =
    (await resolveRelatedChildPhysicalTable(physical)) ??
    (await resolveRelatedChildPhysicalTable(defineTable));
  if (!resolved) {
    return { rows: [], total: 0, table: physical, defineTable };
  }

  let matchCol: string | null = null;
  if (byBizName) {
    const wantField =
      RELATED_CHILD_BIZ_NAME_FIELD_BY_TABLE[defineTable] ||
      Object.entries(RELATED_CHILD_BIZ_NAME_FIELD_BY_TABLE).find(([k]) =>
        resolved.endsWith(k)
      )?.[1];
    matchCol = wantField
      ? await resolveRelatedColumnExact(resolved, wantField)
      : null;
  } else {
    matchCol = await resolveRelatedFtrIdnColumn(resolved);
  }
  if (!matchCol) {
    return { rows: [], total: 0, table: resolved, defineTable };
  }
  const tbl = resolved.replace(/"/g, '""');
  const col = matchCol.replace(/"/g, '""');
  const hasOgc = await tableHasColumn(resolved, 'ogc_fid');
  const hasGeom = await tableHasColumn(resolved, 'geom');
  const countRes = await db.execute(
    sql.raw(
      `SELECT count(*)::int AS c
       FROM layer."${tbl}" t
       WHERE lower(trim(t."${col}"::text)) = lower(trim('${esc(matchValue)}'))`
    )
  );
  const total = Number((countRes.rows?.[0] as { c?: number } | undefined)?.c ?? 0);
  const ogcSel = hasOgc ? `t.ogc_fid` : `NULL`;
  const geomSel = hasGeom
    ? `ST_AsGeoJSON(ST_Transform(t.geom, 4326))::json`
    : `NULL`;
  const res = await db.execute(
    sql.raw(
      `SELECT
         ${ogcSel} AS "ogcFid",
         (to_jsonb(t) - 'geom') AS record,
         ${geomSel} AS geom
       FROM layer."${tbl}" t
       WHERE lower(trim(t."${col}"::text)) = lower(trim('${esc(matchValue)}'))
       ORDER BY ${hasOgc ? 't.ogc_fid' : '1'}
       LIMIT ${limit}`
    )
  );
  const rows: WtlNetworkRelatedChildRow[] = (res.rows ?? []).map((raw) => {
    const r = raw as Record<string, unknown>;
    const ogc = Number(r.ogcFid);
    return {
      ogcFid: Number.isFinite(ogc) ? ogc : null,
      record: parseJsonRecord(r.record) ?? {},
      geom: parseGeom(r.geom),
    };
  });
  return { rows, total, table: resolved, defineTable };
}

function diameterStatLabel(raw: unknown): string {
  const s = asStr(raw);
  if (!s) return '미상';
  const n = Number(String(s).replace(/[^\d.]/g, ''));
  if (Number.isFinite(n) && n > 0) return `${Math.round(n * 100) / 100}㎜`;
  return s;
}

const MATERIAL_SORT_LAST = 1e9;

/** mop_cde 숫자 순 (MOP000·미분류·기타는 뒤) */
function mopCdeSortKey(code: string, label: string): number {
  if (!code || label === '기타' || label === '미상' || code === 'MOP999') {
    return MATERIAL_SORT_LAST;
  }
  if (label === '미분류' || code === 'MOP000') return MATERIAL_SORT_LAST - 1;
  const n = Number(code.replace(/\D/g, ''));
  return Number.isFinite(n) && n > 0 ? n : MATERIAL_SORT_LAST - 1;
}

async function tableHasColumn(table: string, column: string): Promise<boolean> {
  const t = table.toLowerCase().replace(/"/g, '""');
  const c = column.toLowerCase().replace(/"/g, '""');
  const cacheKey = `${t}\0${c}`;
  const cached = columnExistsCache.get(cacheKey);
  if (cached != null) return cached;
  const res = await db.execute(
    sql.raw(
      `SELECT 1 FROM information_schema.columns
       WHERE table_schema = 'layer'
         AND lower(table_name) = '${esc(t)}'
         AND lower(column_name) = '${esc(c)}'
       LIMIT 1`
    )
  );
  const ok = (res.rows?.length ?? 0) > 0;
  columnExistsCache.set(cacheKey, ok);
  return ok;
}

/** MapStatisticsController — byc_len 없으면 pip_len */
async function resolvePipeLengthCol(table: string): Promise<string> {
  if (await tableHasColumn(table, 'byc_len')) return 'byc_len';
  if (await tableHasColumn(table, 'pip_len')) return 'pip_len';
  return 'byc_len';
}

async function resolvePipeDiameterCol(table: string): Promise<string> {
  if (await tableHasColumn(table, 'std_dip')) return 'std_dip';
  if (await tableHasColumn(table, 'pip_dip')) return 'pip_dip';
  return 'std_dip';
}

type StatusPipeSource = {
  physicalTable: string;
  def: WtlNetLayerDef;
};

/**
 * 켜진 레이어 키 → 관로(연장) 집계 소스.
 * 상수: 그룹 remap + saa WHERE. 하수(domain=swl): swl_pipe_lm + sba(cond) WHERE.
 * pipeTablesModal: 모달 «관로 종류»(wtl_pipe_lm|wtl_sply_ls 또는 swl_pipe_lm).
 */
async function resolveStatusPipeSources(
  mapSources: string[] | undefined,
  layerKeys: string[] | null | undefined,
  pipeTablesModal?: string[] | null,
  domain: NetworkDomain = 'wtl'
): Promise<StatusPipeSource[]> {
  if (layerKeys !== null && layerKeys !== undefined && layerKeys.length === 0) {
    return [];
  }
  if (pipeTablesModal !== null && pipeTablesModal !== undefined && pipeTablesModal.length === 0) {
    return [];
  }

  const sourceDefs: WtlNetMapSourceDef[] =
    domain === 'swl'
      ? [SWL_IDENTITY_MAP_SOURCE]
      : parseMapSourceIds(mapSources)
          .map((id) => resolveWtlNetMapSource(id))
          .filter((s): s is WtlNetMapSourceDef => Boolean(s));
  if (sourceDefs.length === 0) return [];

  const modalLogical =
    pipeTablesModal == null
      ? null
      : new Set(
          pipeTablesModal
            .map((t) => String(t ?? '').trim().toLowerCase())
            .filter(Boolean)
        );

  /** 미전달 시 관로 분할 키 전부 */
  const fallbackPipeKeys =
    domain === 'swl' ? [...FALLBACK_PIPE_KEYS_SWL] : [...FALLBACK_PIPE_KEYS_WTL];
  const keys =
    layerKeys == null
      ? fallbackPipeKeys
      : layerKeys.map((k) => String(k ?? '').trim()).filter(Boolean);

  const out: StatusPipeSource[] = [];
  const seen = new Set<string>();

  for (const key of keys) {
    const def = getWtlNetLayerDef(key);
    if (!def?.table) continue;
    // 연장 통계는 관로(선)만. 급수관·상수/하수관로 분할 포함
    if (def.geomKind !== 'line' || !def.lengthCol) continue;

    const logicalTable = String(def.table).trim().toLowerCase();
    // 하수 관로 통계는 swl_pipe_lm만 (연결관·측구 제외)
    if (domain === 'swl' && logicalTable !== 'swl_pipe_lm') continue;
    if (modalLogical && !modalLogical.has(logicalTable)) continue;

    for (const src of sourceDefs) {
      const phys = String(src.remapTable(def.table) ?? def.table)
        .trim()
        .toLowerCase();
      if (!phys) continue;
      if (!(await tableExists(phys))) continue;
      const dedupe = `${phys}\0${def.key}\0${String(def.saa ?? '')}\0${String(def.cond ?? '')}`;
      if (seen.has(dedupe)) continue;
      seen.add(dedupe);
      out.push({
        physicalTable: phys,
        def: {
          ...def,
          table: phys,
          // 물리 컬럼명 확정(std_dip|pip_dip 등). saa/sba 분할 조건은 def 유지
          diameterCol: await resolvePipeDiameterCol(phys),
          lengthCol: await resolvePipeLengthCol(phys),
          materialCol: def.materialCol
            ? (await tableHasColumn(phys, def.materialCol))
              ? def.materialCol
              : null
            : null,
          yearCol: def.yearCol
            ? (await tableHasColumn(phys, def.yearCol))
              ? def.yearCol
              : null
            : null,
          hasHjd: await tableHasColumn(phys, 'hjd_cde'),
        },
      });
    }
  }
  return out;
}

function parseStatusListFilter(raw: unknown): ListFilterOpts & {
  layerKeys: string[] | null;
} {
  const src =
    raw && typeof raw === 'object' && !Array.isArray(raw)
      ? (raw as WtlNetworkStatusListFilter)
      : ({} as WtlNetworkStatusListFilter);
  const bbox = Array.isArray(src.bbox) && src.bbox.length === 4
    ? src.bbox.map(Number)
    : null;
  const materials = Array.isArray(src.materials)
    ? src.materials.map((m) => String(m ?? '').trim()).filter(Boolean)
    : [];
  const areaWkts5181 = Array.isArray(src.areaWkts5181)
    ? src.areaWkts5181.map((w) => String(w ?? '').trim()).filter(Boolean)
    : [];
  const layerKeys = Array.isArray(src.layerKeys)
    ? src.layerKeys.map((k) => String(k ?? '').trim()).filter(Boolean)
    : null;
  return {
    layerKeys,
    bbox: bbox && bbox.every((n) => Number.isFinite(n)) ? bbox : null,
    keyword: String(src.keyword ?? '').trim(),
    yearFrom: src.yearFrom != null && Number.isFinite(Number(src.yearFrom)) ? Number(src.yearFrom) : null,
    yearTo: src.yearTo != null && Number.isFinite(Number(src.yearTo)) ? Number(src.yearTo) : null,
    diameterFrom:
      src.diameterFrom != null && Number.isFinite(Number(src.diameterFrom))
        ? Number(src.diameterFrom)
        : null,
    diameterTo:
      src.diameterTo != null && Number.isFinite(Number(src.diameterTo))
        ? Number(src.diameterTo)
        : null,
    materials,
    emdCode: String(src.emdCode ?? '').trim() || null,
    riCode: String(src.riCode ?? '').trim() || null,
    supplyBlock: String(src.supplyBlock ?? '').trim() || null,
    areaWkts5181: areaWkts5181.length > 0 ? areaWkts5181 : null,
  };
}

async function resolveListFilterOpts(
  listFilter: unknown
): Promise<ListFilterOpts & { layerKeys: string[] | null }> {
  const opts = parseStatusListFilter(listFilter);
  if (opts.materials && opts.materials.length > 0) {
    opts.materialBundle = await ensureMaterialTopBundle();
  }
  return opts;
}

function emptyStatusStats(): WtlNetworkStatusStats {
  return {
    byDiameter: [],
    byMaterial: [],
    byYear: [],
    bySaa: [],
    facilityCounts: [],
  };
}

/**
 * 현황 집계 — 켜진 레이어(상수 saa / 하수 sba·swl_pipe_lm) + 리스트 검색·화면 범위.
 */
export async function getWtlNetworkStatusStats(params: {
  mapSources?: string[];
  listFilter?: WtlNetworkStatusListFilter | null;
  /** 상수(wtl) | 하수(swl). 하수면 swl_pipe_lm·sba_cde·swlFacility */
  domain?: string;
} = {}): Promise<WtlNetworkStatusStats> {
  const domain = parseNetworkDomain(params.domain);
  const facilityLayers = statusFacilityLayers(domain);
  const selectedSources: WtlNetMapSourceDef[] =
    domain === 'swl'
      ? [SWL_IDENTITY_MAP_SOURCE]
      : parseMapSourceIds(params.mapSources)
          .map((id) => resolveWtlNetMapSource(id))
          .filter((s): s is WtlNetMapSourceDef => Boolean(s));

  const listOpts = await resolveListFilterOpts(params.listFilter);
  /** «화면에 보이는 시설만» 인데 bbox 미수신 → 목록과 동일하게 bbox 조건 없이 두지 않고 대기(빈 결과) */
  if (params.listFilter?.onlyInView === true && listOpts.bbox == null) {
    // 클라이언트에서 bbox 도착 전 호출. 항목은 UI가 유지하고 값은 비움
    const enabledKeySet =
      listOpts.layerKeys == null
        ? null
        : new Set(listOpts.layerKeys.map((k) => k.toLowerCase()));
    return {
      ...emptyStatusStats(),
      facilityCounts: facilityLayers
        .filter((fac) => !enabledKeySet || enabledKeySet.has(fac.key.toLowerCase()))
        .map((fac) => ({ label: fac.label, count: 0 })),
    };
  }

  const pipeSources = await resolveStatusPipeSources(
    params.mapSources,
    listOpts.layerKeys,
    null,
    domain
  );
  const enabledKeySet =
    listOpts.layerKeys == null ? null : new Set(listOpts.layerKeys.map((k) => k.toLowerCase()));
  const purposeCol = purposeColName(domain);

  /** 관로 통계(구경·재질·연도·관용도/관종)와 시설 개수를 병렬로 — 서로 직렬 대기하지 않음 */
  const [pipeAgg, facilityCounts] = await Promise.all([
    (async () => {
      const dipMap = new Map<string, number>();
      const mopMap = new Map<string, { label: string; meters: number }>();
      const yearMap = new Map<string, number>();
      const saaMap = new Map<string, { label: string; meters: number }>();

      await Promise.all(
        pipeSources.map(async ({ physicalTable: base, def }) => {
          const lenCol = String(def.lengthCol ?? (await resolvePipeLengthCol(base))).replace(
            /"/g,
            '""'
          );
          const dipCol = String(
            def.diameterCol ?? (await resolvePipeDiameterCol(base))
          ).replace(/"/g, '""');
          const tbl = base.replace(/"/g, '""');
          const whereParts = await collectListWheres(def, listOpts, base);
          const whereSql = whereParts.length > 0 ? whereParts.join(' AND ') : 'TRUE';
          const [hasDip, hasMop, hasYear, hasPurpose] = await Promise.all([
            dipCol ? tableHasColumn(base, dipCol) : Promise.resolve(false),
            tableHasColumn(base, 'mop_cde'),
            tableHasColumn(base, 'ist_ymd'),
            tableHasColumn(base, purposeCol),
          ]);
          const dipExpr = hasDip ? `t."${dipCol}"::text` : `NULL::text`;
          const mopExpr = hasMop ? `t.mop_cde::text` : `NULL::text`;
          const yearExpr = hasYear
            ? `NULLIF(SUBSTRING(TRIM(t.ist_ymd::text), 1, 4), '')`
            : `NULL::text`;
          const saaExpr = hasPurpose
            ? `CASE WHEN t.${purposeCol} IS NULL OR TRIM(t.${purposeCol}::text) = '' THEN '미분류' ELSE TRIM(t.${purposeCol}::text) END`
            : `NULL::text`;
          try {
            const res = await db.execute(
              sql.raw(
                `SELECT
               CASE
                 WHEN GROUPING(dip_code) = 0 AND GROUPING(mop_code) = 1 AND GROUPING(yr) = 1 AND GROUPING(saa) = 1 THEN 'dip'
                 WHEN GROUPING(mop_code) = 0 AND GROUPING(dip_code) = 1 AND GROUPING(yr) = 1 AND GROUPING(saa) = 1 THEN 'mop'
                 WHEN GROUPING(yr) = 0 AND GROUPING(dip_code) = 1 AND GROUPING(mop_code) = 1 AND GROUPING(saa) = 1 THEN 'year'
                 WHEN GROUPING(saa) = 0 AND GROUPING(dip_code) = 1 AND GROUPING(mop_code) = 1 AND GROUPING(yr) = 1 THEN 'saa'
               END AS kind,
               COALESCE(dip_code, mop_code, yr, saa) AS code,
               SUM(len) AS byc_len
             FROM (
               SELECT
                 ${dipExpr} AS dip_code,
                 ${mopExpr} AS mop_code,
                 ${yearExpr} AS yr,
                 ${saaExpr} AS saa,
                 COALESCE(NULLIF(TRIM(t."${lenCol}"::text), '')::numeric, 0) AS len
               FROM layer."${tbl}" t
               WHERE ${whereSql}
             ) s
             GROUP BY GROUPING SETS ((dip_code), (mop_code), (yr), (saa))`
              )
            );
            for (const row of res.rows ?? []) {
              const r = row as { kind?: unknown; code?: unknown; byc_len?: number };
              const kind = asStr(r.kind);
              const meters = Number(r.byc_len) || 0;
              const code = asStr(r.code);
              if (!kind || !code) continue;
              if (kind === 'dip') {
                const label = diameterStatLabel(code);
                dipMap.set(label, (dipMap.get(label) ?? 0) + meters);
              } else if (kind === 'mop') {
                const label = mopLabelForDomain(domain, code);
                const display = label === '—' ? code : label;
                const prev = mopMap.get(code);
                mopMap.set(code, { label: display, meters: (prev?.meters ?? 0) + meters });
              } else if (kind === 'year') {
                if (!/^\d{4}$/.test(code)) continue;
                yearMap.set(code, (yearMap.get(code) ?? 0) + meters);
              } else if (kind === 'saa') {
                const kor = code === '미분류' ? '미분류' : purposeLabel(domain, code);
                const display = kor === '—' ? code : kor;
                const prev = saaMap.get(code);
                saaMap.set(code, { label: display, meters: (prev?.meters ?? 0) + meters });
              }
            }
          } catch (e) {
            console.error('[getWtlNetworkStatusStats]', def.key, base, e);
          }
        })
      );

      return {
        byDiameter: [...dipMap.entries()].map(([label, meters]) => {
          const n = Number(String(label).replace(/[^\d.]/g, ''));
          return {
            label,
            meters,
            sort: Number.isFinite(n) ? n : MATERIAL_SORT_LAST,
          };
        }),
        byMaterial: [...mopMap.entries()].map(([code, row]) => ({
          label: row.label,
          meters: row.meters,
          sort: mopCdeSortKey(code, row.label),
        })),
        byYear: [...yearMap.entries()].map(([label, meters]) => ({
          label,
          meters,
          sort: Number(label) || 0,
        })),
        bySaa: [...saaMap.entries()].map(([code, row]) => ({
          label: row.label,
          meters: row.meters,
          code,
        })),
      };
    })(),
    Promise.all(
      facilityLayers
        .filter((fac) => !enabledKeySet || enabledKeySet.has(fac.key.toLowerCase()))
        .map(async (fac) => {
        const def = getWtlNetLayerDef(fac.key);
        let count = 0;
        const logicalTable = def?.table ? String(def.table).trim() : ''
        if (def && logicalTable) {
          const resolved = await Promise.all(
            selectedSources.map((source) => resolvePhysicalTableInSource(source, logicalTable))
          );
          const seen = new Set<string>();
          const jobs: Promise<number>[] = [];
          for (const physicalTable of resolved) {
            if (!physicalTable || seen.has(physicalTable)) continue;
            seen.add(physicalTable);
            jobs.push(
              (async () => {
                const tbl = physicalTable.replace(/"/g, '""');
                const whereParts = await collectListWheres(def, listOpts, physicalTable);
                const whereSql = whereParts.length > 0 ? whereParts.join(' AND ') : 'TRUE';
                try {
                  const res = await db.execute(
                    sql.raw(
                      `SELECT COUNT(*)::int AS n FROM layer."${tbl}" t WHERE ${whereSql}`
                    )
                  );
                  return Number((res.rows?.[0] as { n?: number } | undefined)?.n) || 0;
                } catch {
                  return 0;
                }
              })()
            );
          }
          const parts = await Promise.all(jobs);
          count = parts.reduce((sum, n) => sum + n, 0);
        }
        return { label: fac.label, count };
      })
    ),
  ]);

  const { byDiameter, byMaterial, byYear, bySaa } = pipeAgg;
  const roundMeters = (m: number) => Math.round(m * 1000) / 1000;

  return {
    byDiameter: byDiameter
      .map((r) => ({ label: r.label, meters: roundMeters(r.meters) }))
      .sort((a, b) => {
        const na = Number(a.label.replace(/[^\d.]/g, ''));
        const nb = Number(b.label.replace(/[^\d.]/g, ''));
        if (Number.isFinite(na) && Number.isFinite(nb) && na !== nb) return na - nb;
        return a.label.localeCompare(b.label, 'ko');
      }),
    byMaterial: byMaterial
      .map((r) => ({
        label: r.label,
        meters: roundMeters(r.meters),
        sort: r.sort,
      }))
      .sort((a, b) => a.sort - b.sort || a.label.localeCompare(b.label, 'ko'))
      .map(({ label, meters }) => ({ label, meters })),
    byYear: byYear
      .map((r) => ({ label: r.label, meters: roundMeters(r.meters), sort: r.sort }))
      .sort((a, b) => a.sort - b.sort)
      .map(({ label, meters }) => ({ label, meters })),
    bySaa: bySaa
      .map((r) => ({
        label: r.label,
        meters: roundMeters(r.meters),
        code: r.code,
      }))
      .sort((a, b) => compareSaaCde(a.code, b.code))
      .map(({ label, meters }) => ({ label, meters })),
    facilityCounts,
  };
}

/** 관재질 그룹 → 내용년수 (경년관 판정) */
const MOP_USEFUL_LIFE: Record<string, number> = {
  '에나멜코팅 도복장강관': 30,
  '액상에폭시 도복장강관': 30,
  주철관: 30,
  덕타일주철관: 30,
  PVC관: 20,
  내충격수도관: 20,
  PE관: 20,
  흄관: 30,
  기타: 30,
};

const CAST_IRON_MOPS = new Set(['MOP010', 'MOP015', 'MOP027', 'MOP100', 'MOP898']);

function categoryOfMop(mopKey: string): string {
  if (!mopKey || mopKey === '미분류') return '기타';
  const m = mopKey.trim().toUpperCase();
  const inMops = (...codes: string[]) => codes.some((c) => c === m);
  if (inMops('MOP031', 'MOP831')) return '액상에폭시 도복장강관';
  if (
    inMops(
      'MOP002',
      'MOP014',
      'MOP019',
      'MOP030',
      'MOP039',
      'MOP042',
      'MOP802',
      'MOP803',
      'MOP804',
      'MOP805',
      'MOP806',
      'MOP815',
      'MOP839',
      'MOP844',
      'MOP868',
      'MOP869',
      'MOP879',
      'MOP893',
      'MOP896',
      'MOP897'
    )
  ) {
    return '에나멜코팅 도복장강관';
  }
  if (inMops('MOP010', 'MOP015', 'MOP027', 'MOP100', 'MOP898')) return '주철관';
  if (inMops('MOP001')) return '덕타일주철관';
  if (
    inMops(
      'MOP004',
      'MOP016',
      'MOP049',
      'MOP809',
      'MOP810',
      'MOP829',
      'MOP830',
      'MOP928',
      'MOP929',
      'MOP930',
      'MOP968'
    )
  ) {
    return 'PVC관';
  }
  if (
    inMops(
      'MOP032',
      'MOP046',
      'MOP808',
      'MOP816',
      'MOP817',
      'MOP818',
      'MOP819',
      'MOP909',
      'MOP910',
      'MOP940'
    )
  ) {
    return '내충격수도관';
  }
  if (
    inMops(
      'MOP005',
      'MOP026',
      'MOP028',
      'MOP800',
      'MOP801',
      'MOP811',
      'MOP812',
      'MOP880',
      'MOP881',
      'MOP882',
      'MOP883',
      'MOP884',
      'MOP885',
      'MOP919',
      'MOP920',
      'MOP938'
    )
  ) {
    return 'PE관';
  }
  if (inMops('MOP012', 'MOP020', 'MOP040', 'MOP849', 'MOP952', 'MOP953')) return '흄관';
  return '기타';
}

function usefulLifeForMop(mopKey: string): number {
  return MOP_USEFUL_LIFE[categoryOfMop(mopKey)] ?? 30;
}

/** 하수관거 합성수지관 (PVC·PE·GRP 등) */
const SWL_RESIN_MOPS = new Set(
  [
    4, 5, 16, 26, 28, 32, 41, 800, 801, 807, 808, 809, 810, 811, 812, 816, 817, 818, 819,
    829, 830, 850, 851, 875, 878, 880, 881, 882, 883, 884, 885, 886, 888, 889, 890, 909,
    910, 919, 920, 928, 929, 930, 938, 940, 968,
  ].map((n) => `MOP${String(n).padStart(3, '0')}`)
);

/** 하수관거 콘크리트관 — 원형관만 해당, 박스 형태는 콘크리트 박스 기준 */
const SWL_CONCRETE_PIPE_MOPS = new Set(
  [8, 12, 13, 20, 25, 823, 849, 854, 858, 859, 864, 865, 877, 887, 891, 892].map(
    (n) => `MOP${String(n).padStart(3, '0')}`
  )
);

/** 하수관거 내용년수 — 콘크리트 원형관·합성수지관 20년, 그 외(주철·강관, 콘크리트 박스, 분류 불가) 30년 */
function usefulLifeForSwlMop(mopKey: string, isBox: boolean): number {
  const m = mopKey.trim().toUpperCase();
  if (SWL_RESIN_MOPS.has(m)) return 20;
  if (SWL_CONCRETE_PIPE_MOPS.has(m) && !isBox) return 20;
  return 30;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function serviceYearOf(col: string, statYear: number): number | null {
  if (!col || col === '연도미상') return null;
  const y = Number(col);
  if (!Number.isFinite(y)) return null;
  return Math.max(0, statYear - y + 1);
}

/** 연장가중 평균연령 = Σ(연장×사용연수) / Σ(연장). 연도미상 제외 */
function calcAvgAge(byYear: Map<string, number>, statYear: number): number {
  let weighted = 0;
  let total = 0;
  for (const [col, len] of byYear) {
    const age = serviceYearOf(col, statYear);
    if (age == null || len <= 0) continue;
    weighted += len * age;
    total += len;
  }
  return total > 0 ? round2(weighted / total) : 0;
}

function sortYearColumns(years: string[]): string[] {
  const known: string[] = [];
  const unknown: string[] = [];
  for (const y of years) {
    if (/^\d{4}$/.test(y)) known.push(y);
    else unknown.push(y);
  }
  known.sort((a, b) => Number(a) - Number(b));
  unknown.sort((a, b) => String(a).localeCompare(String(b), 'ko'));
  return [...known, ...unknown];
}

function sortDipColumns(dips: string[]): string[] {
  const numeric: string[] = [];
  const other: string[] = [];
  for (const d of dips) {
    if (d == null) continue;
    if (Number.isFinite(Number(String(d).trim()))) {
      if (!numeric.includes(d)) numeric.push(d);
    } else if (!other.includes(d)) {
      other.push(d);
    }
  }
  numeric.sort((a, b) => Number(a.trim()) - Number(b.trim()));
  other.sort((a, b) => a.localeCompare(b, 'ko'));
  return [...numeric, ...other];
}

function sortMopKeys(keys: string[]): string[] {
  return [...keys].sort((a, b) => {
    const aMop = /^MOP\d+$/i.test(a);
    const bMop = /^MOP\d+$/i.test(b);
    if (aMop && bMop) return a.localeCompare(b, undefined, { sensitivity: 'base' });
    if (aMop) return -1;
    if (bMop) return 1;
    if (a === '미분류') return 1;
    if (b === '미분류') return -1;
    return String(a).localeCompare(String(b), 'ko');
  });
}

/**
 * 교차표 관재질(행) — 검색·화면 조건과 무관하게 전체 관로 테이블 mop group by.
 * pipeTables: 모달 관로 종류(null=상수·급수 전체).
 */
async function listAllMopKeysForMatrix(
  mapSources?: string[],
  pipeTables?: string[] | null,
  domain: NetworkDomain = 'wtl'
): Promise<string[]> {
  const bases = await resolvePipePhysicalTables(mapSources, pipeTables, domain);
  if (bases.length === 0) return [];
  const keys = new Set<string>();
  for (const base of bases) {
    if (!(await tableHasColumn(base, 'mop_cde'))) continue;
    const tbl = base.replace(/"/g, '""');
    try {
      const res = await db.execute(
        sql.raw(
          `SELECT DISTINCT (${MOP_KEY_SQL}) AS mop_key
           FROM layer."${tbl}"`
        )
      );
      for (const row of res.rows ?? []) {
        const k = asStr((row as { mop_key?: unknown }).mop_key) || '미분류';
        keys.add(k);
      }
    } catch (e) {
      console.error('[listAllMopKeysForMatrix]', base, e);
    }
  }
  return sortMopKeys([...keys]);
}

/** saa/sba 코드순 (000·미분류는 뒤) */
function compareSaaCde(a: string, b: string): number {
  const aLast = a === '미분류' || /^SAA000$/i.test(a) || /^SBA000$/i.test(a);
  const bLast = b === '미분류' || /^SAA000$/i.test(b) || /^SBA000$/i.test(b);
  if (aLast !== bLast) return aLast ? 1 : -1;
  const aSaa = /^(SAA|SBA)\d+$/i.test(a);
  const bSaa = /^(SAA|SBA)\d+$/i.test(b);
  if (aSaa && bSaa) {
    const na = Number(a.replace(/\D/g, ''));
    const nb = Number(b.replace(/\D/g, ''));
    if (Number.isFinite(na) && Number.isFinite(nb) && na !== nb) return na - nb;
    return a.localeCompare(b, undefined, { sensitivity: 'base' });
  }
  if (aSaa) return -1;
  if (bSaa) return 1;
  return String(a).localeCompare(String(b), 'ko');
}

function sortSaaKeys(keys: string[]): string[] {
  return [...keys].sort(compareSaaCde);
}

const DIP_KEY_SQL = `CASE
  WHEN std_dip IS NULL THEN '관경미상'
  WHEN NULLIF(TRIM(BOTH FROM std_dip::text), '') IS NULL THEN '관경미상'
  WHEN LOWER(TRIM(BOTH FROM std_dip::text)) IN ('null','none','nan','-') THEN '관경미상'
  ELSE TRIM(BOTH FROM std_dip::text)
END`;

const YEAR_KEY_SQL = `CASE
  WHEN ist_ymd IS NULL OR TRIM(ist_ymd::text) = ''
    OR LENGTH(TRIM(ist_ymd::text)) < 4
    OR SUBSTRING(TRIM(ist_ymd::text), 1, 4) !~ '^[0-9]{4}$'
  THEN '연도미상'
  ELSE SUBSTRING(TRIM(ist_ymd::text), 1, 4)
END`;

const MOP_KEY_SQL = `CASE
  WHEN mop_cde IS NULL OR TRIM(mop_cde::text) = '' THEN '미분류'
  ELSE mop_cde::text
END`;

const SAA_KEY_SQL = `CASE
  WHEN saa_cde IS NULL OR TRIM(saa_cde::text) = '' THEN '미분류'
  ELSE TRIM(saa_cde::text)
END`;

/** 관로 종류 논리 키 — UI·필터용. 물리 테이블은 mapSources remap(상수) 또는 동일명(하수) */
const PIPE_KIND_LOGICAL_WTL = [
  { value: 'wtl_pipe_lm', label: '상수관로' },
  { value: 'wtl_sply_ls', label: '급수관로' },
] as const;

const PIPE_KIND_LOGICAL_SWL = [
  { value: 'swl_pipe_lm', label: '하수관로' },
] as const;

function listPipeKindOptionsFromTablesJson(
  domain: NetworkDomain = 'wtl'
): Array<{ value: string; label: string }> {
  const defaults =
    domain === 'swl' ? [...PIPE_KIND_LOGICAL_SWL] : [...PIPE_KIND_LOGICAL_WTL];
  try {
    const raw = JSON.parse(fs.readFileSync(TABLES_JSON_PATH, 'utf8')) as Array<{
      define_table_name?: string;
      define_table_kor_name?: string;
      define_table_group?: string;
    }>;
    const byExact = new Map<string, string>();
    for (const row of raw) {
      const name = String(row.define_table_name ?? '').trim().toLowerCase();
      const kor = String(row.define_table_kor_name ?? '').trim();
      const group = String(row.define_table_group ?? '').trim();
      if (!name || !kor) continue;
      if (domain === 'swl') {
        if (name === 'swl_pipe_lm') byExact.set(name, kor);
        continue;
      }
      if (group && !isWtlNetMapGroup(group)) continue;
      if (name === 'wtl_pipe_lm' || name === 'wtl_sply_ls') {
        byExact.set(name, kor);
      }
    }
    return defaults.map((d) => ({
      value: d.value,
      label: byExact.get(d.value) || d.label,
    }));
  } catch {
    return defaults.map((d) => ({ value: d.value, label: d.label }));
  }
}

/**
 * 선택 레이어 그룹(mapSources) × 관로 종류(논리 키) → 물리 테이블.
 * 예: 상수(대진) + wtl_pipe_lm → d_wtl_pipe_lm / 하수 → swl_pipe_lm
 */
async function resolvePipePhysicalTables(
  mapSources: string[] | undefined,
  logicalKinds: string[] | null | undefined,
  domain: NetworkDomain = 'wtl'
): Promise<string[]> {
  if (logicalKinds !== null && logicalKinds !== undefined && logicalKinds.length === 0) {
    return [];
  }
  const kinds = listPipeKindOptionsFromTablesJson(domain);
  const allowed = new Set(kinds.map((k) => k.value.toLowerCase()));
  const requested = (logicalKinds ?? kinds.map((k) => k.value))
    .map((t) => String(t).trim().toLowerCase())
    .filter((t) => t && allowed.has(t));
  if (requested.length === 0) return [];

  if (domain === 'swl') {
    const physical = new Set<string>();
    for (const logical of requested) {
      if (await tableExists(logical)) physical.add(logical);
    }
    return [...physical];
  }

  const sourceIds = parseMapSourceIds(mapSources);
  const sourceDefs = sourceIds
    .map((id) => resolveWtlNetMapSource(id))
    .filter((s): s is WtlNetMapSourceDef => Boolean(s));
  if (sourceDefs.length === 0) return [];

  const physical = new Set<string>();
  for (const src of sourceDefs) {
    for (const logical of requested) {
      const phys = String(src.remapTable(logical) ?? logical)
        .trim()
        .toLowerCase();
      if (!phys) continue;
      if (await tableExists(phys)) physical.add(phys);
    }
  }
  return [...physical];
}

/**
 * 교차표용 UNION.
 * - layerKeys(listFilter): 켜진 관로 분할(기타·배수 등) + saa/sba WHERE
 * - tableNames: 모달 관로 종류. null=전체, []=없음
 * - 하수 purpose 컬럼(sba_cde)은 UNION 별칭 saa_cde 로 맞춤
 */
async function buildPipeUnionSql(
  tableNames?: string[] | null,
  mapSources?: string[],
  listFilter?: WtlNetworkStatusListFilter | null,
  domain: NetworkDomain = 'wtl'
): Promise<string | null> {
  const listOpts = await resolveListFilterOpts(listFilter);
  /** 화면 범위 대기 중이면 UNION 없음(교차표 빈 결과) */
  if (listFilter?.onlyInView === true && listOpts.bbox == null) return null;

  const sources = await resolveStatusPipeSources(
    mapSources,
    listOpts.layerKeys,
    tableNames,
    domain
  );
  if (sources.length === 0) return null;

  const purposeCol = purposeColName(domain);
  const parts: string[] = [];
  for (const { physicalTable: base, def } of sources) {
    const lenCol = String(def.lengthCol ?? (await resolvePipeLengthCol(base))).replace(
      /"/g,
      '""'
    );
    const dipCol = String(
      def.diameterCol ?? (await resolvePipeDiameterCol(base))
    ).replace(/"/g, '""');
    const tbl = base.replace(/"/g, '""');
    const hasMop = await tableHasColumn(base, 'mop_cde');
    const hasIst = await tableHasColumn(base, 'ist_ymd');
    const hasHjd = await tableHasColumn(base, 'hjd_cde');
    const hasPurpose = await tableHasColumn(base, purposeCol);
    // 테이블마다 numeric/varchar 혼재 → UNION 시 전부 text로 맞춤
    const mopSel = hasMop ? 't.mop_cde::text AS mop_cde' : 'NULL::text AS mop_cde';
    const istSel = hasIst ? 't.ist_ymd::text AS ist_ymd' : 'NULL::text AS ist_ymd';
    const hjdSel = hasHjd ? 't.hjd_cde::text AS hjd_cde' : 'NULL::text AS hjd_cde';
    const saaSel = hasPurpose
      ? `t.${purposeCol}::text AS saa_cde`
      : 'NULL::text AS saa_cde';
    /** 하수 내용년수 판정용 — 가로·세로 값이 있으면 박스 형태 */
    const hasBoxSize =
      domain === 'swl' &&
      (await tableHasColumn(base, 'std_hol')) &&
      (await tableHasColumn(base, 'std_vel'));
    const positive = (col: string) =>
      `(CASE WHEN TRIM(t.${col}::text) ~ '^[0-9]+(\\.[0-9]+)?$' THEN TRIM(t.${col}::text)::numeric ELSE 0 END) > 0`;
    const boxSel = hasBoxSize
      ? `(${positive('std_hol')} AND ${positive('std_vel')}) AS is_box`
      : 'FALSE AS is_box';
    const whereSql = (await collectListWheres(def, listOpts, base)).join(' AND ');
    parts.push(
      `SELECT ${mopSel}, ${istSel}, ${hjdSel}, ${saaSel}, ${boxSel}, t."${dipCol}"::text AS std_dip, t."${lenCol}"::text AS byc_len FROM layer."${tbl}" t WHERE ${whereSql}`
    );
  }
  if (parts.length === 0) return null;
  return parts.join(' UNION ALL ');
}

/** null/omit = 전체, [] = 결과 없음(1=0), 값 = IN 필터 */
function buildDipFilterSql(params: WtlNetworkDipMatrixParams): string {
  const parts: string[] = [];

  const applyList = (
    raw: string[] | null | undefined,
    build: (values: string[]) => string
  ) => {
    if (raw === null || raw === undefined) return;
    if (raw.length === 0) {
      parts.push(' AND 1=0');
      return;
    }
    parts.push(build(raw));
  };

  applyList(params.emdCodes, (emds) => {
    const codes = emds.map((c) => String(c).trim()).filter((c) => /^[0-9]+$/.test(c));
    if (codes.length === 0) return ' AND 1=0';
    const ors = codes.map((c) => `COALESCE(hjd_cde::text,'') LIKE '${esc(c)}%'`);
    return ` AND (${ors.join(' OR ')})`;
  });

  applyList(params.years, (years) => {
    const list = years
      .map((y) => String(y).trim())
      .filter((y) => /^\d{4}$/.test(y) || y === '연도미상');
    if (list.length === 0) return ' AND 1=0';
    return ` AND (${YEAR_KEY_SQL}) IN (${list.map((y) => `'${esc(y)}'`).join(',')})`;
  });

  applyList(params.saaCodes, (saas) => {
    const list = saas.map((s) => String(s).trim()).filter(Boolean);
    if (list.length === 0) return ' AND 1=0';
    return ` AND (${SAA_KEY_SQL}) IN (${list.map((s) => `'${esc(s)}'`).join(',')})`;
  });

  return parts.join('');
}

/** 관용도 모달 — 읍면동·연도·관경 구간 */
function buildSaaMatrixFilterSql(params: WtlNetworkSaaMatrixParams): string {
  const base = buildDipFilterSql({
    emdCodes: params.emdCodes,
    years: params.years,
    saaCodes: null,
  });
  const parts: string[] = [base];
  const from =
    params.diameterFrom != null && Number.isFinite(Number(params.diameterFrom))
      ? Number(params.diameterFrom)
      : null;
  const to =
    params.diameterTo != null && Number.isFinite(Number(params.diameterTo))
      ? Number(params.diameterTo)
      : null;
  if (from != null && to != null) {
    const lo = Math.min(from, to);
    const hi = Math.max(from, to);
    parts.push(
      ` AND (
        NULLIF(regexp_replace(COALESCE(std_dip::text,''), '[^0-9.]', '', 'g'),'') IS NULL
        OR (
          NULLIF(regexp_replace(COALESCE(std_dip::text,''), '[^0-9.]', '', 'g'),'') ~ '^[0-9]+(\\.[0-9]+)?$'
          AND NULLIF(regexp_replace(COALESCE(std_dip::text,''), '[^0-9.]', '', 'g'),'')::numeric
            BETWEEN ${lo} AND ${hi}
        )
      )`
    );
  } else if (from != null || to != null) {
    const v = from != null ? from : to!;
    parts.push(
      ` AND (
        NULLIF(regexp_replace(COALESCE(std_dip::text,''), '[^0-9.]', '', 'g'),'') ~ '^[0-9]+(\\.[0-9]+)?$'
        AND NULLIF(regexp_replace(COALESCE(std_dip::text,''), '[^0-9.]', '', 'g'),'')::numeric = ${v}
      )`
    );
  }
  return parts.join('');
}

/**
 * 관경별 확대 모달 — 검색 옵션 (관로종류·읍면동·매설년도·관용도/관종)
 */
export async function getWtlNetworkStatusDipFilterOptions(params: {
  mapSources?: string[];
  listFilter?: WtlNetworkStatusListFilter | null;
  domain?: string;
} = {}): Promise<WtlNetworkDipFilterOptions> {
  const domain = parseNetworkDomain(params.domain);
  const pipeKinds = listPipeKindOptionsFromTablesJson(domain);
  /** 읍면동은 클라이언트에서 getEmdRiOptions와 동일 소스 사용 */
  const emds: WtlNetworkDipFilterOptions['emds'] = [];
  const years: WtlNetworkDipFilterOptions['years'] = [];
  const saas: WtlNetworkDipFilterOptions['saas'] = [];
  const union = await buildPipeUnionSql(
    null,
    params.mapSources,
    params.listFilter,
    domain
  );
  if (union) {
    try {
      const yearRes = await db.execute(
        sql.raw(
          `SELECT DISTINCT (${YEAR_KEY_SQL}) AS y
           FROM (${union}) src
           ORDER BY 1`
        )
      );
      for (const row of yearRes.rows ?? []) {
        const y = asStr((row as { y?: unknown }).y);
        if (!y) continue;
        years.push({ value: y, label: y });
      }
    } catch (e) {
      console.error('[getWtlNetworkStatusDipFilterOptions] years', e);
    }
    try {
      const saaRes = await db.execute(
        sql.raw(
          `SELECT DISTINCT
             CASE WHEN saa_cde IS NULL OR TRIM(saa_cde::text) = '' THEN '미분류'
                  ELSE TRIM(saa_cde::text) END AS code
           FROM (${union}) src
           ORDER BY 1`
        )
      );
      for (const row of saaRes.rows ?? []) {
        const code = asStr((row as { code?: unknown }).code);
        if (!code) continue;
        const kor = code === '미분류' ? '미분류' : purposeLabel(domain, code);
        saas.push({ value: code, label: kor === '—' ? code : kor });
      }
      saas.sort((a, b) => compareSaaCde(a.value, b.value));
    } catch (e) {
      console.error('[getWtlNetworkStatusDipFilterOptions] saas', e);
    }
  }

  return { pipeKinds, emds, years, saas };
}

function emptyAxisMatrix(axis: WtlNetworkAxisMode, statYear: number): WtlNetworkDipMatrix {
  return {
    axis,
    statYear,
    columns: [],
    serviceYears: [],
    rows: [
      {
        mopCode: '',
        label: '총계',
        isTotal: true,
        total: 0,
        lengths: {},
        agedLength: 0,
        agedRatio: 0,
        nonCorrosionRatio: 0,
        usefulLife: null,
        avgAge: axis === 'year' ? 0 : null,
      },
    ],
  };
}

/**
 * mop × (관경|연도) 교차표 + 경년관·비내식·(연도축)연장가중 평균연령
 * (ggnr WtlPipeStatisticsController axisMode=dip|year 와 동일 규칙)
 */
async function buildWtlNetworkStatusAxisMatrix(
  axis: WtlNetworkAxisMode,
  params: WtlNetworkDipMatrixParams = {}
): Promise<WtlNetworkDipMatrix> {
  const domain = parseNetworkDomain(params.domain);
  const statYear = new Date().getFullYear();
  const empty = emptyAxisMatrix(axis, statYear);
  const logTag =
    axis === 'year' ? 'getWtlNetworkStatusYearMatrix' : 'getWtlNetworkStatusDipMatrix';

  /** 연도축에서는 매설년도 필터를 쓰지 않음(열이 연도) */
  const filterParams: WtlNetworkDipMatrixParams =
    axis === 'year' ? { ...params, years: null } : params;

  const union = await buildPipeUnionSql(
    filterParams.pipeTables,
    filterParams.mapSources,
    filterParams.listFilter,
    domain
  );
  if (!union) return empty;
  const filterSql = buildDipFilterSql(filterParams);

  const lenExpr = `SUM(COALESCE(NULLIF(TRIM(byc_len::text), '')::numeric, 0))`;
  const axisKeySql = axis === 'year' ? YEAR_KEY_SQL : DIP_KEY_SQL;

  type AxisRawRow = { mop_key?: unknown; col_key?: unknown; is_box?: unknown; byc_len?: number };
  let axisRaw: AxisRawRow[] = [];
  let yearRaw: AxisRawRow[] = [];
  try {
    const axisRes = await db.execute(
      sql.raw(
        `SELECT mop_key, col_key, is_box, ${lenExpr} AS byc_len
         FROM (
           SELECT ${MOP_KEY_SQL} AS mop_key, ${axisKeySql} AS col_key, is_box, byc_len, hjd_cde, saa_cde, ist_ymd
           FROM (${union}) src
         ) t
         WHERE 1=1 ${filterSql}
         GROUP BY mop_key, col_key, is_box`
      )
    );
    axisRaw = (axisRes.rows ?? []) as typeof axisRaw;
  } catch (e) {
    console.error(`[${logTag}] mop×${axis}`, e);
    return empty;
  }

  if (axis === 'dip') {
    try {
      const yearRes = await db.execute(
        sql.raw(
          `SELECT mop_key, col_key, is_box, ${lenExpr} AS byc_len
           FROM (
             SELECT ${MOP_KEY_SQL} AS mop_key, ${YEAR_KEY_SQL} AS col_key, is_box, byc_len, hjd_cde, saa_cde, ist_ymd
             FROM (${union}) src
           ) t
           WHERE 1=1 ${filterSql}
           GROUP BY mop_key, col_key, is_box`
        )
      );
      yearRaw = (yearRes.rows ?? []) as typeof yearRaw;
    } catch (e) {
      console.error(`[${logTag}] mop×year(경년)`, e);
    }
  } else {
    yearRaw = axisRaw;
  }

  const axisCols =
    axis === 'year'
      ? sortYearColumns([...new Set(axisRaw.map((r) => asStr(r.col_key)).filter(Boolean))])
      : sortDipColumns([...new Set(axisRaw.map((r) => asStr(r.col_key)).filter(Boolean))]);

  const axisMatrix = new Map<string, Map<string, number>>();
  for (const row of axisRaw) {
    const mop = asStr(row.mop_key) || '미분류';
    const col = asStr(row.col_key);
    if (!col || !axisCols.includes(col)) continue;
    const len = Number(row.byc_len) || 0;
    if (!axisMatrix.has(mop)) axisMatrix.set(mop, new Map());
    const m = axisMatrix.get(mop)!;
    m.set(col, (m.get(col) ?? 0) + len);
  }

  const yearMatrix = new Map<string, Map<string, number>>();
  /** 관재질별 경년관 연장 — 하수는 박스 형태에 따라 내용년수가 달라 행 단위로 판정 */
  const agedByMop = new Map<string, number>();
  for (const row of yearRaw) {
    const mop = asStr(row.mop_key) || '미분류';
    const col = asStr(row.col_key);
    if (!col) continue;
    const len = Number(row.byc_len) || 0;
    const life =
      domain === 'swl' ? usefulLifeForSwlMop(mop, row.is_box === true) : usefulLifeForMop(mop);
    const age = serviceYearOf(col, statYear);
    if (age != null && age > life) agedByMop.set(mop, (agedByMop.get(mop) ?? 0) + len);
    if (!yearMatrix.has(mop)) yearMatrix.set(mop, new Map());
    const m = yearMatrix.get(mop)!;
    m.set(col, (m.get(col) ?? 0) + len);
  }

  /** 관재질 행 = 전체 관로 테이블 mop (검색 조건과 무관). 셀 값만 현재 조건 */
  const allMops = await listAllMopKeysForMatrix(
    filterParams.mapSources,
    filterParams.pipeTables,
    domain
  );
  const mopOrder = sortMopKeys([
    ...new Set([...allMops, ...axisMatrix.keys(), ...yearMatrix.keys()]),
  ]);

  const totalByCol = new Map<string, number>();
  for (const col of axisCols) totalByCol.set(col, 0);
  for (const mop of mopOrder) {
    const cols = axisMatrix.get(mop);
    if (!cols) continue;
    for (const col of axisCols) {
      totalByCol.set(col, (totalByCol.get(col) ?? 0) + (cols.get(col) ?? 0));
    }
  }

  const buildLengths = (src: Map<string, number> | undefined): Record<string, number> => {
    const out: Record<string, number> = {};
    for (const col of axisCols) out[col] = round2(src?.get(col) ?? 0);
    return out;
  };

  const sumMap = (src: Map<string, number> | undefined) => {
    let s = 0;
    if (!src) return 0;
    for (const v of src.values()) s += v;
    return s;
  };

  const bodyRows: WtlNetworkDipMatrixRow[] = mopOrder.map((mop) => {
    const lengthsMap = axisMatrix.get(mop);
    const total = sumMap(lengthsMap);
    /** 하수 콘크리트는 박스 구간만 30년 — 행 대표값은 원형 기준 */
    const life = domain === 'swl' ? usefulLifeForSwlMop(mop, false) : usefulLifeForMop(mop);
    const byYear = yearMatrix.get(mop) ?? new Map();
    const aged = agedByMop.get(mop) ?? 0;
    const kor = mop === '미분류' ? '미분류' : mopLabelForDomain(domain, mop);
    return {
      mopCode: mop,
      label: kor === '—' ? mop : kor,
      isTotal: false,
      total: round2(total),
      lengths: buildLengths(lengthsMap),
      agedLength: round2(aged),
      agedRatio: total > 0 ? round2((aged / total) * 100) : 0,
      nonCorrosionRatio: null,
      usefulLife: life,
      avgAge: axis === 'year' ? calcAvgAge(byYear, statYear) : null,
    };
  });

  let castIron = 0;
  let agedSum = 0;
  const totalYearMap = new Map<string, number>();
  for (const mop of mopOrder) {
    const rowTotal = sumMap(axisMatrix.get(mop));
    if (CAST_IRON_MOPS.has(mop.trim().toUpperCase()) || categoryOfMop(mop) === '주철관') {
      castIron += rowTotal;
    }
    for (const [y, len] of yearMatrix.get(mop) ?? []) {
      totalYearMap.set(y, (totalYearMap.get(y) ?? 0) + len);
    }
  }
  for (const row of bodyRows) agedSum += row.agedLength;

  const grand = sumMap(totalByCol);
  const totalRow: WtlNetworkDipMatrixRow = {
    mopCode: '',
    label: '총계',
    isTotal: true,
    total: round2(grand),
    lengths: buildLengths(totalByCol),
    agedLength: round2(agedSum),
    agedRatio: grand > 0 ? round2((agedSum / grand) * 100) : 0,
    nonCorrosionRatio: grand > 0 ? round2((castIron / grand) * 100) : 0,
    usefulLife: null,
    avgAge: axis === 'year' ? calcAvgAge(totalYearMap, statYear) : null,
  };

  const serviceYears =
    axis === 'year' ? axisCols.map((col) => serviceYearOf(col, statYear)) : [];

  return {
    axis,
    statYear,
    columns: axisCols,
    serviceYears,
    rows: [totalRow, ...bodyRows],
  };
}

/** 관경별 확대 모달 — mop × std_dip */
export async function getWtlNetworkStatusDipMatrix(
  params: WtlNetworkDipMatrixParams = {}
): Promise<WtlNetworkDipMatrix> {
  return buildWtlNetworkStatusAxisMatrix('dip', params);
}

/** 연도별 확대 모달 — mop × 매설년도 (+사용연수·연장가중 평균연령) */
export async function getWtlNetworkStatusYearMatrix(
  params: WtlNetworkYearMatrixParams = {}
): Promise<WtlNetworkDipMatrix> {
  return buildWtlNetworkStatusAxisMatrix('year', params);
}

function emptySaaMatrix(): WtlNetworkSaaMatrix {
  return {
    columns: [],
    columnLabels: {},
    rows: [
      {
        mopCode: '',
        label: '총계',
        isTotal: true,
        total: 0,
        lengths: {},
      },
    ],
  };
}

/** 관용도/관종별 확대 — mop_cde × saa_cde(하수: sba→saa 별칭), 셀=연장 합 */
export async function getWtlNetworkStatusSaaMatrix(
  params: WtlNetworkSaaMatrixParams = {}
): Promise<WtlNetworkSaaMatrix> {
  const domain = parseNetworkDomain(params.domain);
  const empty = emptySaaMatrix();
  const union = await buildPipeUnionSql(
    params.pipeTables,
    params.mapSources,
    params.listFilter,
    domain
  );
  if (!union) return empty;
  const filterSql = buildSaaMatrixFilterSql(params);
  const lenExpr = `SUM(COALESCE(NULLIF(TRIM(byc_len::text), '')::numeric, 0))`;

  let raw: Array<{ mop_key?: unknown; saa_key?: unknown; byc_len?: number }> = [];
  try {
    const res = await db.execute(
      sql.raw(
        `SELECT mop_key, saa_key, ${lenExpr} AS byc_len
         FROM (
           SELECT ${MOP_KEY_SQL} AS mop_key, ${SAA_KEY_SQL} AS saa_key, byc_len, hjd_cde, ist_ymd, std_dip
           FROM (${union}) src
         ) t
         WHERE 1=1 ${filterSql}
         GROUP BY mop_key, saa_key`
      )
    );
    raw = (res.rows ?? []) as typeof raw;
  } catch (e) {
    console.error('[getWtlNetworkStatusSaaMatrix]', e);
    return empty;
  }

  const matrix = new Map<string, Map<string, number>>();
  const saaCodes = new Set<string>();
  for (const row of raw) {
    const mop = asStr(row.mop_key) || '미분류';
    const saa = asStr(row.saa_key) || '미분류';
    const len = Number(row.byc_len) || 0;
    saaCodes.add(saa);
    if (!matrix.has(mop)) matrix.set(mop, new Map());
    const m = matrix.get(mop)!;
    m.set(saa, (m.get(saa) ?? 0) + len);
  }

  const columns = sortSaaKeys([...saaCodes]);
  const columnLabels: Record<string, string> = {};
  for (const c of columns) {
    if (c === '미분류') columnLabels[c] = '미분류';
    else {
      const kor = purposeLabel(domain, c);
      columnLabels[c] = kor === '—' ? c : kor;
    }
  }

  /** 관재질 행 = 전체 관로 테이블 mop (검색 조건과 무관). 셀 값만 현재 조건 */
  const allMops = await listAllMopKeysForMatrix(
    params.mapSources,
    params.pipeTables,
    domain
  );
  const mopOrder = sortMopKeys([...new Set([...allMops, ...matrix.keys()])]);

  const buildLengths = (src: Map<string, number> | undefined): Record<string, number> => {
    const out: Record<string, number> = {};
    for (const col of columns) out[col] = round2(src?.get(col) ?? 0);
    return out;
  };
  const sumMap = (src: Map<string, number> | undefined) => {
    let s = 0;
    if (!src) return 0;
    for (const v of src.values()) s += v;
    return s;
  };

  const bodyRows: WtlNetworkSaaMatrixRow[] = mopOrder.map((mop) => {
    const lengthsMap = matrix.get(mop);
    const total = sumMap(lengthsMap);
    const kor = mop === '미분류' ? '미분류' : mopLabelForDomain(domain, mop);
    return {
      mopCode: mop,
      label: kor === '—' ? mop : kor,
      isTotal: false,
      total: round2(total),
      lengths: buildLengths(lengthsMap),
    };
  });

  const totalByCol = new Map<string, number>();
  for (const col of columns) totalByCol.set(col, 0);
  for (const mop of mopOrder) {
    const cols = matrix.get(mop);
    if (!cols) continue;
    for (const col of columns) {
      totalByCol.set(col, (totalByCol.get(col) ?? 0) + (cols.get(col) ?? 0));
    }
  }
  const grand = sumMap(totalByCol);
  const totalRow: WtlNetworkSaaMatrixRow = {
    mopCode: '',
    label: '총계',
    isTotal: true,
    total: round2(grand),
    lengths: buildLengths(totalByCol),
  };

  return { columns, columnLabels, rows: [totalRow, ...bodyRows] };
}

/**
 * 연도·관경 범위·재질 목록 (필터 UI)
 */
export async function getWtlNetworkFilterMeta(params: {
  layerKeys?: string[];
} = {}): Promise<WtlNetworkFilterMeta> {
  const keys = (params.layerKeys ?? []).map((k) => String(k).trim()).filter(Boolean);
  const defs = (keys.length
    ? keys.map((k) => getWtlNetLayerDef(k)).filter(Boolean)
    : [
        getWtlNetLayerDef('배수관로'),
        getWtlNetLayerDef('송수관로'),
        getWtlNetLayerDef('급수관로'),
        getWtlNetLayerDef('상수관로(기타)'),
      ]
  ) as WtlNetLayerDef[];

  let yearMin: number | null = null;
  let yearMax: number | null = null;
  let diameterMin: number | null = null;
  let diameterMax: number | null = null;

  for (const def of defs) {
    if (!def?.table || !(await tableExists(def.table))) continue;
    const tbl = def.table.replace(/"/g, '""');
    const saa = wtlNetSaaSql(def);
    const saaClause = saa ? `WHERE ${saa}` : '';

    if (def.yearCol) {
      const r = await db.execute(
        sql.raw(
          `SELECT
             MIN(NULLIF(left(regexp_replace(COALESCE("${def.yearCol}"::text,''), '[^0-9]', '', 'g'), 4),'')::int) AS ymin,
             MAX(NULLIF(left(regexp_replace(COALESCE("${def.yearCol}"::text,''), '[^0-9]', '', 'g'), 4),'')::int) AS ymax
           FROM layer."${tbl}"
           ${saaClause}`
        )
      );
      const row = r.rows?.[0] as { ymin?: number; ymax?: number } | undefined;
      if (row?.ymin != null && Number.isFinite(Number(row.ymin))) {
        yearMin = yearMin == null ? Number(row.ymin) : Math.min(yearMin, Number(row.ymin));
      }
      if (row?.ymax != null && Number.isFinite(Number(row.ymax))) {
        yearMax = yearMax == null ? Number(row.ymax) : Math.max(yearMax, Number(row.ymax));
      }
    }

    if (def.diameterCol) {
      const r = await db.execute(
        sql.raw(
          `SELECT
             MIN(NULLIF(regexp_replace(COALESCE("${def.diameterCol}"::text,''), '[^0-9.]', '', 'g'),'')::numeric) AS dmin,
             MAX(NULLIF(regexp_replace(COALESCE("${def.diameterCol}"::text,''), '[^0-9.]', '', 'g'),'')::numeric) AS dmax
           FROM layer."${tbl}"
           ${saaClause}`
        )
      );
      const row = r.rows?.[0] as { dmin?: number; dmax?: number } | undefined;
      if (row?.dmin != null && Number.isFinite(Number(row.dmin))) {
        const v = Math.floor(Number(row.dmin));
        diameterMin = diameterMin == null ? v : Math.min(diameterMin, v);
      }
      if (row?.dmax != null && Number.isFinite(Number(row.dmax))) {
        const v = Math.ceil(Number(row.dmax));
        diameterMax = diameterMax == null ? v : Math.max(diameterMax, v);
      }
    }
  }

  const domain: NetworkDomain = keys.some(
    (k) =>
      k.toLowerCase().startsWith('swl_') ||
      String(getWtlNetLayerDef(k)?.table ?? '')
        .toLowerCase()
        .startsWith('swl_')
  )
    ? 'swl'
    : 'wtl';
  const bundle = await ensureMaterialFilterBundle(domain);
  const yMin = yearMin ?? 1970;
  const yMax = yearMax ?? new Date().getFullYear();
  const dMin = diameterMin ?? 0;
  const dMax = diameterMax ?? 2000;

  const materialLabelToCodes: Record<string, string[]> = {};
  for (const [label, codes] of bundle.labelToCodes) {
    materialLabelToCodes[label] = [...codes];
  }

  return {
    yearMin: Math.min(yMin, yMax),
    yearMax: Math.max(yMin, yMax),
    diameterMin: Math.min(dMin, dMax),
    diameterMax: Math.max(dMin, dMax),
    materials: [...bundle.labels],
    materialLabelToCodes,
    materialTopCodes: [...bundle.topCodes],
  };
}

function escCqlLiteral(s: string): string {
  return String(s ?? '').replace(/'/g, "''");
}

/** ECQL LIKE — GeoServer는 concatenate 미지원. 문자/코드 컬럼에만 strToLowerCase 사용 */
function cqlStrLowerLike(col: string, likeLiteral: string): string {
  const safe = String(col).replace(/[^a-zA-Z0-9_]/g, '');
  if (!safe) return '';
  return `strToLowerCase(${safe}) LIKE ${likeLiteral}`;
}

function isWtlNetKeywordTextLikeFieldType(typeRaw: unknown): boolean {
  const t = String(typeRaw ?? '')
    .trim()
    .toUpperCase();
  if (!t) return true;
  if (t === 'TEXT' || t === 'STRING' || t === 'VARCHAR' || t === 'DATE') return true;
  // CODE 저장값은 LIKE로도 검색(한글명은 IN 절). NUMBER·GEOM 제외
  if (t === 'CODE' || t.startsWith('CODE:')) return true;
  return false;
}

/**
 * 물리 테이블 컬럼만 참조하는 키워드 ECQL.
 * (저수조 rsrv→tank 등 한글명 remap 시 없는 컬럼 참조로 묶음 GetMap 전체가 실패하지 않게)
 */
async function buildWtlNetKeywordCqlForPhysicalTable(
  def: WtlNetLayerDef,
  physicalTable: string,
  kw: string,
  like: string
): Promise<string | null> {
  const physical = String(physicalTable ?? '').trim();
  if (!physical) return null;
  const { fieldsTable } = resolveFieldsTableKeys(def, physical);
  const defineFields = loadDefineFieldRows(fieldsTable);
  const detailFields = defineFields.filter((f) =>
    isDefineFieldFlagTrue(f.define_field_show_detail)
  );
  const physicalCols = await listLayerPhysicalColumns(physical);
  const ors: string[] = [];
  const seenCols = new Set<string>();

  const codeParts = buildCodeKeywordCqlInClauses({
    fieldsTable,
    defineFields: detailFields,
    keyword: kw,
    esc: escCqlLiteral,
    resolveCol: (fn) => {
      if (def.hasHjd === false && fn.toLowerCase() === 'hjd_cde') return null;
      return resolvePhysicalColumn(physicalCols, fn);
    },
    skipField: (fnLc) => GEOM_LIKE_COLS.has(fnLc),
  });
  ors.push(...codeParts);

  for (const f of detailFields) {
    const fn = String(f.define_field_name ?? '').trim();
    if (!fn) continue;
    const fnLc = fn.toLowerCase();
    if (GEOM_LIKE_COLS.has(fnLc)) continue;
    if (def.hasHjd === false && fnLc === 'hjd_cde') continue;
    if (!isWtlNetKeywordTextLikeFieldType(f.define_field_type)) continue;
    const col = resolvePhysicalColumn(physicalCols, fn);
    if (!col) continue;
    const colLc = col.toLowerCase();
    if (seenCols.has(colLc)) continue;
    seenCols.add(colLc);
    const part = cqlStrLowerLike(col, like);
    if (part) ors.push(part);
  }

  if (ors.length === 0) {
    for (const col of keywordColsFromNameExpr(def.nameExpr)) {
      // nameExpr 컬럼도 물리 테이블에 있을 때만 (rsr_nam on tank 등 방지)
      if (!resolvePhysicalColumn(physicalCols, col)) continue;
      const part = cqlStrLowerLike(col, like);
      if (part) ors.push(part);
    }
    if (def.diameterCol && /^\d/.test(kw)) {
      if (resolvePhysicalColumn(physicalCols, def.diameterCol)) {
        const part = cqlStrLowerLike(def.diameterCol, like);
        if (part) ors.push(part);
      }
    }
    if (def.materialCol && resolvePhysicalColumn(physicalCols, def.materialCol)) {
      const part = cqlStrLowerLike(def.materialCol, like);
      if (part) ors.push(part);
    }
  }
  if (ors.length === 0) return null;
  return ors.join(' OR ');
}

/**
 * 통합검색 키워드 → 레이어별 WMS ECQL (목록과 동일: show_detail 텍스트 + CODE 한글명→코드 IN).
 * 논리키 + 한글명 remap 물리테이블(예: wtl_tank_ps)별로 컬럼을 다시 맞춰 키잉.
 */
export async function resolveWtlNetKeywordSearchCql(params: {
  keyword?: string;
  layerKeys?: string[];
} = {}): Promise<{ byLayerKey: Record<string, string> }> {
  const kw = String(params.keyword ?? '').trim();
  const keys = (params.layerKeys ?? [])
    .map((k) => String(k ?? '').trim())
    .filter(Boolean);
  const byLayerKey: Record<string, string> = {};
  if (!kw || keys.length === 0) return { byLayerKey };

  const like = `'%${escCqlLiteral(kw.toLowerCase())}%'`;

  for (const key of keys) {
    const def = getWtlNetLayerDef(key);
    if (!def?.table) continue;
    const base = String(def.table ?? '').trim();
    const defineTable = String(def.defineTable ?? '').trim();

    const cqlBase = await buildWtlNetKeywordCqlForPhysicalTable(
      def,
      base,
      kw,
      like
    );
    if (cqlBase) {
      byLayerKey[key] = cqlBase;
      if (base) byLayerKey[base] = cqlBase;
    }

    if (defineTable && defineTable.toLowerCase() !== base.toLowerCase()) {
      const cqlDef =
        (await buildWtlNetKeywordCqlForPhysicalTable(
          def,
          defineTable,
          kw,
          like
        )) ?? cqlBase;
      if (cqlDef) byLayerKey[defineTable] = cqlDef;
    }

    // 한글명 remap (저수조 wtl_rsrv_ps → wtl_tank_ps) — 발행 테이블 컬럼으로 따로 생성
    for (const alias of listWtlNetSameKorTables(base)) {
      const a = String(alias ?? '').trim();
      if (!a || a.toLowerCase() === base.toLowerCase()) continue;
      if (byLayerKey[a]) continue;
      const cqlAlias = await buildWtlNetKeywordCqlForPhysicalTable(
        def,
        a,
        kw,
        like
      );
      if (cqlAlias) byLayerKey[a] = cqlAlias;
    }
  }

  return { byLayerKey };
}

export type WtlNetworkExportScope = 'all' | 'filtered';

export type ExportWtlNetworkShpParams = {
  /** all=선택 레이어 전체(saa만), filtered=목록과 동일 검색조건 */
  scope?: WtlNetworkExportScope | string | null;
  layerKeys?: string[];
  mapSources?: string[];
  bbox?: number[] | null;
  keyword?: string;
  yearFrom?: number | null;
  yearTo?: number | null;
  diameterFrom?: number | null;
  diameterTo?: number | null;
  materials?: string[];
  emdCode?: string | null;
  riCode?: string | null;
  supplyBlock?: string | null;
  areaWkts5181?: string[] | null;
  /**
   * 부가자료(수치지형도·배경)용 도형 EPSG:5181.
   * 읍면동·리·급수블록·구역설정 등 검색조건 도형(시설 areaWkts와 동일 계열).
   */
  extrasAreaWkts5181?: string[] | null;
  /**
   * 부가자료(수치지형도·배경)용 화면 범위 EPSG:3857.
   * 검색 도형이 없을 때 사용.
   */
  extrasBbox?: number[] | null;
  /** ogr2ogr -t_srs (EPSG:xxxx). 미지정·비허용이면 5179 */
  targetSrs?: string | null;
  /** 구역·화면 범위와 겹치는 수치지형도 DXF 동봉 */
  includeDigitalMap?: boolean | null;
  /** 선택할 수치지형도 폴더명 — 없으면 기존(최소 축척 폴더) */
  digitalMapFolders?: string[] | null;
  /** 수치지형도 형식 — original=DXF, png=범위 래스터 */
  digitalMapFormat?: 'original' | 'png' | string | null;
  /** 구역·화면 범위 자체항공영상 PNG 동봉 */
  includeBackgroundImage?: boolean | null;
  /** 선택할 자체항공영상 id(tiles_jpg) */
  backgroundAerialIds?: string[] | null;
  /**
   * 부가자료 원본 전부(도형·화면 범위 없음).
   * «전체»이거나 검색조건+위치·구역 도형 없음+화면제한 끔일 때 클라이언트가 true.
   */
  extrasFullDownload?: boolean | null;
  /** 보안서약 등 UI 진행 안내 — done/total은 신청 자료 기준 */
  onProgress?: (p: {
    done: number;
    total: number;
    message?: string;
    aggregating?: boolean;
  }) => void;
  /** 클라이언트 취소(보안서약 «취소») — tmp ZIP·수집 중단 */
  abortSignal?: AbortSignal;
};

function safeShpEntryName(raw: string): string {
  return (
    String(raw ?? '')
      .replace(/[\\/:*?"<>|]+/g, '_')
      .replace(/\s+/g, '_')
      .replace(/_+/g, '_')
      .replace(/^_|_$/g, '')
      .slice(0, 80) || 'layer'
  );
}

/** ZIP 폴더명 — 경로 금지문자만 제거(한글 출처명 유지) */
function safeZipFolderName(raw: string): string {
  return safeShpEntryName(raw) || 'source';
}

/** WKT 좌표열에서 envelope (EPSG:5181 가정) */
function envelopeFromWkt5181(wkt: string): [number, number, number, number] | null {
  const nums = String(wkt ?? '')
    .match(/[-+]?\d*\.?\d+(?:[eE][-+]?\d+)?/g)
    ?.map(Number)
    .filter((n) => Number.isFinite(n));
  if (!nums || nums.length < 4) return null;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (let i = 0; i + 1 < nums.length; i += 2) {
    const x = nums[i]!;
    const y = nums[i + 1]!;
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  }
  if (!(maxX > minX) || !(maxY > minY)) return null;
  return [minX, minY, maxX, maxY];
}

async function bbox3857To5181(
  bbox: number[]
): Promise<[number, number, number, number] | null> {
  if (bbox.length !== 4 || !bbox.every((n) => Number.isFinite(n))) return null;
  const { default: proj4 } = await import('proj4');
  proj4.defs(
    'EPSG:3857',
    '+proj=merc +a=6378137 +b=6378137 +lat_ts=0.0 +lon_0=0.0 +x_0=0.0 +y_0=0 +k=1.0 +units=m +nadgrids=@null +no_defs'
  );
  proj4.defs(
    'EPSG:5181',
    '+proj=tmerc +lat_0=38 +lon_0=127 +k=1 +x_0=200000 +y_0=500000 +ellps=GRS80 +units=m +no_defs'
  );
  const corners: Array<[number, number]> = [
    [bbox[0]!, bbox[1]!],
    [bbox[0]!, bbox[3]!],
    [bbox[2]!, bbox[1]!],
    [bbox[2]!, bbox[3]!],
  ];
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const c of corners) {
    const p = proj4('EPSG:3857', 'EPSG:5181', c) as [number, number];
    minX = Math.min(minX, p[0]);
    minY = Math.min(minY, p[1]);
    maxX = Math.max(maxX, p[0]);
    maxY = Math.max(maxY, p[1]);
  }
  if (!(maxX > minX) || !(maxY > minY)) return null;
  return [minX, minY, maxX, maxY];
}

/** 여러 envelope AND(교집합) — 시설 공간필터(다중 WKT AND)와 맞춤 */
function intersectEnvelopes5181(
  boxes: Array<[number, number, number, number]>
): [number, number, number, number] | null {
  if (boxes.length === 0) return null;
  let minX = boxes[0]![0];
  let minY = boxes[0]![1];
  let maxX = boxes[0]![2];
  let maxY = boxes[0]![3];
  for (let i = 1; i < boxes.length; i++) {
    const b = boxes[i]!;
    minX = Math.max(minX, b[0]);
    minY = Math.max(minY, b[1]);
    maxX = Math.min(maxX, b[2]);
    maxY = Math.min(maxY, b[3]);
  }
  if (!(maxX > minX) || !(maxY > minY)) return null;
  return [minX, minY, maxX, maxY];
}

type ExportExtentFailReason =
  | 'no_input'
  | 'area_parse'
  | 'area_disjoint'
  | 'area_view_disjoint';

async function resolveExportExtent5181(params: ExportWtlNetworkShpParams): Promise<{
  extent: [number, number, number, number] | null;
  failReason: ExportExtentFailReason | null;
}> {
  /** 부가자료 도형 — extrasArea 우선, 없으면 시설용 areaWkts(행정·급수·구역) */
  const wkts = [
    ...(params.extrasAreaWkts5181 ?? []),
    ...((params.extrasAreaWkts5181?.length ?? 0) > 0
      ? []
      : (params.areaWkts5181 ?? [])),
  ]
    .map((w) => String(w ?? '').trim())
    .filter(Boolean);
  const areaBoxes: Array<[number, number, number, number]> = [];
  for (const w of wkts) {
    const box = envelopeFromWkt5181(w);
    if (box) areaBoxes.push(box);
  }
  if (wkts.length > 0 && areaBoxes.length === 0) {
    return { extent: null, failReason: 'area_parse' };
  }
  /** 다중 도형은 AND(교집합 envelope). 합집합이면 읍면동+블록 선택 시 블록 밖까지 포함됨 */
  const fromArea =
    areaBoxes.length > 0 ? intersectEnvelopes5181(areaBoxes) : null;
  if (areaBoxes.length > 1 && !fromArea) {
    return { extent: null, failReason: 'area_disjoint' };
  }
  const extrasRaw = Array.isArray(params.extrasBbox)
    ? params.extrasBbox.map(Number)
    : null;
  const fromBbox =
    extrasRaw && extrasRaw.length === 4
      ? await bbox3857To5181(extrasRaw)
      : null;

  // 도형·화면 모두 있으면 교집합(시설 «화면 내»+위치와 동일). 한쪽만 있으면 그 범위.
  if (fromArea && fromBbox) {
    const both = intersectEnvelopes5181([fromArea, fromBbox]);
    if (!both) return { extent: null, failReason: 'area_view_disjoint' };
    return { extent: both, failReason: null };
  }
  const extent = fromArea ?? fromBbox ?? null;
  return {
    extent,
    failReason: extent ? null : 'no_input',
  };
}

function shpExtrasAreaWkts(params: ExportWtlNetworkShpParams): string[] {
  const extras = (params.extrasAreaWkts5181 ?? [])
    .map((w) => String(w ?? '').trim())
    .filter(Boolean);
  if (extras.length > 0) return extras;
  return (params.areaWkts5181 ?? [])
    .map((w) => String(w ?? '').trim())
    .filter(Boolean);
}

function hasShpExtrasExtentHint(params: ExportWtlNetworkShpParams): boolean {
  if (shpExtrasAreaWkts(params).length > 0) return true;
  const bbox = Array.isArray(params.extrasBbox) ? params.extrasBbox.map(Number) : null;
  return Boolean(bbox && bbox.length === 4 && bbox.every((n) => Number.isFinite(n)));
}

function extrasExtentErrorMessage(
  kind: 'background' | 'digital',
  failReason: ExportExtentFailReason | null
): string {
  const label = kind === 'background' ? '배경영상' : '수치지형도';
  if (failReason === 'area_view_disjoint') {
    return `${label}(검색 조건): 검색 도형과 현재 화면이 겹치지 않습니다. 화면을 해당 위치로 옮기거나 «화면에 보이는 시설만»을 끈 뒤 다시 시도하세요.`;
  }
  if (failReason === 'area_disjoint') {
    return `${label}(검색 조건): 선택한 위치·구역 범위가 서로 겹치지 않습니다. 조건을 조정하세요.`;
  }
  if (failReason === 'area_parse') {
    return `${label}(검색 조건): 위치·구역 경계를 해석하지 못했습니다. 읍면동·리·급수블록·구역설정을 다시 지정하세요.`;
  }
  return `${label}(검색 조건)은 위치·구역 도형 또는 화면 범위가 필요합니다.`;
}

/** 수치지형도 DXF 동봉 상한 — 초과 시 범위 축소 안내 */
const WTL_SHP_DIGITAL_MAP_MAX_FILES = 40;

/** 선택 범위와 겹치는 수치지형도 없음 — 클라이언트 confirm 후 제외 재시도 */
export const WTL_SHP_DIGITAL_MAP_EMPTY_CODE = 'DIGITAL_MAP_EMPTY';
const WTL_SHP_DIGITAL_MAP_EMPTY_MSG =
  '선택 범위와 겹치는 수치지형도가 없습니다.\n 화면을 해당 도엽 위로 옮기거나 다른 축척 폴더를 선택하세요.';
const WTL_SHP_DIGITAL_MAP_EMPTY_ALL_MSG =
  '선택한 수치지형도 폴더에 내려받을 DXF가 없습니다.\n 다른 축척 폴더를 선택하세요.';

/** V6 데이터요청과 동일 — GeoServer WMS GetMap PNG (배경영상) */
async function fetchBackgroundWmsPngs(
  bbox5181: [number, number, number, number]
): Promise<Array<{ entryName: string; buffer: Buffer }>> {
  const { getGeoServerInternalBase } = await import('@/lib/geoserverUrl');
  const base = getGeoServerInternalBase();
  let layerNames: string[] = [];
  try {
    const res = await fetch(`${base}/rest/workspaces/ggnr/layers.json`, {
      headers: {
        Authorization:
          'Basic ' +
          Buffer.from(
            `${process.env.GEOSERVER_USER ?? 'admin'}:${process.env.GEOSERVER_PASSWORD ?? 'geoserver'}`
          ).toString('base64'),
      },
    });
    if (res.ok) {
      const json = (await res.json()) as {
        layers?: { layer?: Array<{ name?: string }> | { name?: string } };
      };
      const raw = json.layers?.layer;
      const list = Array.isArray(raw) ? raw : raw ? [raw] : [];
      layerNames = list
        .map((l) => String(l.name ?? '').trim())
        .filter(Boolean)
        .filter((n) =>
          /ortho|aerial|satellite|항공|영상|drone|정사/i.test(n)
        )
        .slice(0, 8);
    }
  } catch (e) {
    console.warn(
      '[exportWtlNetworkShpZip] layers.json',
      e instanceof Error ? e.message : e
    );
  }

  if (layerNames.length === 0) {
    // 폴백 — VWorld 위성 (단일 GetMap 대체로 타일 서비스 JPEG 1장 근사 불가 → 안내용 빈)
    return [];
  }

  const [minX, minY, maxX, maxY] = bbox5181;
  const width = 1024;
  const height = Math.max(
    256,
    Math.round(width * ((maxY - minY) / Math.max(1e-6, maxX - minX)))
  );
  const out: Array<{ entryName: string; buffer: Buffer }> = [];
  for (const name of layerNames) {
    const layerParam = name.includes(':') ? name : `ggnr:${name}`;
    const qs = new URLSearchParams({
      SERVICE: 'WMS',
      VERSION: '1.1.1',
      REQUEST: 'GetMap',
      FORMAT: 'image/png',
      TRANSPARENT: 'TRUE',
      SRS: 'EPSG:5181',
      WIDTH: String(width),
      HEIGHT: String(Math.min(2048, height)),
      LAYERS: layerParam,
      STYLES: '',
      BBOX: `${minX},${minY},${maxX},${maxY}`,
    });
    try {
      const imgRes = await fetch(`${base}/ggnr/wms?${qs.toString()}`);
      if (!imgRes.ok) continue;
      const ct = imgRes.headers.get('content-type') ?? '';
      if (!ct.includes('image')) continue;
      const buf = Buffer.from(await imgRes.arrayBuffer());
      if (buf.length < 800) continue;
      const safe = safeShpEntryName(name.replace(/:/g, '_'));
      out.push({ entryName: `배경영상/${safe}.png`, buffer: buf });
    } catch (e) {
      console.warn(
        '[exportWtlNetworkShpZip] GetMap',
        name,
        e instanceof Error ? e.message : e
      );
    }
  }
  return out;
}

/**
 * 관망조회 SHP — 레이어관리 `/api/download/shp`와 동일 ogr 경로.
 * - 레이어 1개: 해당 레이어 SHP zip
 * - 레이어 여러 개: 바깥 zip 안에 레이어별 폴더(SHP 파일)
 */
/** ZIP entry `수치지형도/{folder}/{file.dxf}` → 폴더·도엽번호 */
function parseDigitalMapDxfEntry(entryName: string): {
  folder: string;
  sheetNo: string;
} | null {
  const parts = String(entryName ?? '')
    .replace(/\\/g, '/')
    .split('/')
    .filter(Boolean);
  if (parts.length < 3 || parts[0] !== '수치지형도') return null;
  const folder = String(parts[1] ?? '').trim();
  const file = String(parts[2] ?? '').trim();
  if (!folder || !file) return null;
  const sheetNo = file.replace(/\.[^.]+$/i, '').trim();
  if (!sheetNo) return null;
  return { folder, sheetNo };
}

/** JPEG/PNG 등 이미 압축된 항목은 ZIP 재압축 생략(속·메모리) */
function shouldStoreZipEntry(entryName: string): boolean {
  return /\.(jpe?g|png|gif|webp|zip)$/i.test(entryName);
}

export async function exportWtlNetworkShpZip(
  params: ExportWtlNetworkShpParams = {}
): Promise<{
  success: boolean;
  zipBuffer?: Buffer;
  /** 대용량(배경 전체 타일 등) — 디스크 ZIP. 호출측에서 이동·삭제 */
  zipAbsPath?: string;
  fileName?: string;
  error?: string;
  errorCode?: string;
  warning?: string;
  /** 동봉된 수치지형도 도엽 — 데이터요청 이력(레이어명·관리번호)용 */
  digitalMapSheets?: Array<{ folder: string; sheetNo: string }>;
  /** 동봉된 배경영상 id */
  backgroundAerialIdsIncluded?: string[];
}> {
  const scope: WtlNetworkExportScope =
    String(params.scope ?? 'filtered').trim() === 'all' ? 'all' : 'filtered';
  const keys = (params.layerKeys ?? []).map((k) => String(k).trim()).filter(Boolean);
  const digitalMapFolders = (params.digitalMapFolders ?? [])
    .map((n) => String(n ?? '').trim())
    .filter(Boolean);
  /** 배경영상은 「지금 조회한 자료만」에서만 — 전체 범위 요청은 무시 */
  const backgroundAerialIds =
    scope === 'all'
      ? []
      : (params.backgroundAerialIds ?? [])
          .map((n) => String(n ?? '').trim())
          .filter(Boolean);
  const includeDigitalMap =
    Boolean(params.includeDigitalMap) || digitalMapFolders.length > 0;
  const includeBackgroundImage =
    scope !== 'all' &&
    (Boolean(params.includeBackgroundImage) || backgroundAerialIds.length > 0);
  const wantExtras = includeDigitalMap || includeBackgroundImage;

  /** 진행률 분모 — 레이어 + 수치지형도 폴더 + 배경영상. 실제 exportTargets는 아래에서 확정 */
  let progressDone = 0;
  let progressTotal = Math.max(
    1,
    keys.length +
      (includeDigitalMap
        ? digitalMapFolders.length > 0
          ? digitalMapFolders.length
          : 1
        : 0) +
      (includeBackgroundImage
        ? backgroundAerialIds.length > 0
          ? backgroundAerialIds.length
          : 1
        : 0)
  );
  const abortSignal = params.abortSignal;
  const throwIfAborted = () => {
    abortSignal?.throwIfAborted();
  };
  const yieldEventLoop = () => new Promise<void>((r) => setImmediate(r));
  const emitProgress = (message?: string, aggregating = false) => {
    throwIfAborted();
    try {
      params.onProgress?.({
        done: progressDone,
        total: Math.max(1, progressTotal),
        message,
        ...(aggregating ? { aggregating: true } : {}),
      });
    } catch {
      /* ignore */
    }
  };
  const report = (message?: string, bump = false) => {
    throwIfAborted();
    if (bump) progressDone = Math.min(progressTotal, progressDone + 1);
    emitProgress(message);
  };
  /** 타일·압축 등 세분 진행 — 분모가 확정된 뒤 done/total 갱신 */
  const reportHeavy = (done: number, total: number, message?: string) => {
    throwIfAborted();
    progressTotal = Math.max(1, Math.floor(total));
    progressDone = Math.min(progressTotal, Math.max(0, Math.floor(done)));
    emitProgress(message);
  };

  throwIfAborted();

  if (keys.length === 0 && !wantExtras) {
    return { success: false, error: '내보낼 레이어가 없습니다.' };
  }

  /**
   * 부가자료 원본 전부 — «전체»이거나 클라이언트가 full이면서
   * 위치·구역·화면 범위 힌트가 없을 때만. 도형/화면이 있으면 조건 범위 강제.
   */
  const locationCodesPresent =
    Boolean(String(params.emdCode ?? '').trim()) ||
    Boolean(String(params.riCode ?? '').trim()) ||
    Boolean(String(params.supplyBlock ?? '').trim());
  const areaWktsPresent = shpExtrasAreaWkts(params).length > 0;
  /**
   * 원본 전부 — 수치지형도용. 배경영상은 항상 검색·화면 범위만(원본 전부 금지).
   * scope=all 이어도 배경영상은 위에서 이미 제거됨.
   */
  const extrasFullDownload =
    !includeBackgroundImage &&
    (scope === 'all' ||
      (Boolean(params.extrasFullDownload) &&
        !hasShpExtrasExtentHint(params) &&
        !locationCodesPresent));
  /** 위치 코드가 있으면 화면 bbox만으로 우회하지 않음 — 경계 WKT 필수 */
  if (
    wantExtras &&
    scope === 'filtered' &&
    locationCodesPresent &&
    !areaWktsPresent
  ) {
    return {
      success: false,
      error:
        '검색 조건에 위치가 있으나 경계 도형이 없습니다. 읍면동·리·급수블록을 다시 선택한 뒤 요청하세요.',
    };
  }
  const digitalMapFullFolder = includeDigitalMap && extrasFullDownload;
  /** 배경영상은 원본 폴더 전체 동봉 없음 */
  const backgroundFullFolder = false;
  const extrasNeedExtent =
    (includeBackgroundImage && !backgroundFullFolder) ||
    (includeDigitalMap && !digitalMapFullFolder);

  let extent5181: [number, number, number, number] | null = null;
  if (extrasNeedExtent) {
    const resolved = await resolveExportExtent5181(params);
    extent5181 = resolved.extent;
    if (!extent5181) {
      return {
        success: false,
        error: extrasExtentErrorMessage(
          includeBackgroundImage && !backgroundFullFolder
            ? 'background'
            : 'digital',
          resolved.failReason
        ),
      };
    }
  } else if (wantExtras) {
    extent5181 = (await resolveExportExtent5181(params)).extent;
  }

  const sources = parseMapSourceIds(params.mapSources)
    .map((id) => resolveWtlNetMapSource(id))
    .filter((s): s is WtlNetMapSourceDef => Boolean(s));
  if (keys.length > 0 && sources.length === 0) {
    return { success: false, error: '레이어 그룹이 없습니다.' };
  }

  const materialBundle =
    scope === 'filtered' && (params.materials?.length ?? 0) > 0
      ? await ensureMaterialTopBundle()
      : null;

  const filterOpts: ListFilterOpts =
    scope === 'all'
      ? {}
      : {
          bbox: params.bbox,
          keyword: params.keyword,
          yearFrom: params.yearFrom,
          yearTo: params.yearTo,
          diameterFrom: params.diameterFrom,
          diameterTo: params.diameterTo,
          materials: params.materials,
          materialBundle,
          emdCode: params.emdCode,
          riCode: params.riCode,
          supplyBlock: params.supplyBlock,
          areaWkts5181: params.areaWkts5181,
        };

  type ShpPart = {
    folderName: string;
    zipBuffer?: Buffer;
    files?: Array<{ name: string; buffer: Buffer }>;
  };
  const parts: ShpPart[] = [];
  const errors: string[] = [];
  const targetSrs = resolveWtlShpTargetSrs(params.targetSrs);

  /** 실제 내보내기 대상 수 — 1개면 zip, 여러 개면 files→폴더 */
  const exportTargets: Array<{
    source: WtlNetMapSourceDef;
    key: string;
    physicalTable: string;
    def: NonNullable<ReturnType<typeof getWtlNetLayerDef>>;
  }> = [];
  for (const source of sources) {
    for (const key of keys) {
      const def = getWtlNetLayerDef(key);
      if (!def?.table) continue;
      const physicalTable = await resolvePhysicalTableInSource(source, def.table);
      if (!physicalTable) continue;
      exportTargets.push({ source, key, physicalTable, def });
    }
  }

  if (keys.length > 0 && exportTargets.length === 0) {
    return { success: false, error: '내보낼 SHP가 없습니다.' };
  }

  progressTotal = Math.max(
    1,
    exportTargets.length +
      (includeDigitalMap
        ? digitalMapFolders.length > 0
          ? digitalMapFolders.length
          : 1
        : 0) +
      (includeBackgroundImage
        ? backgroundAerialIds.length > 0
          ? backgroundAerialIds.length
          : 1
        : 0)
  );
  report('준비 중…', false);

  const extraFiles: Array<{ name: string; buffer?: Buffer; absPath?: string }> =
    [];
  const digitalMapSheets: Array<{ folder: string; sheetNo: string }> = [];
  const backgroundAerialIdsIncluded: string[] = [];
  let warning: string | undefined;
  const digitalMapFormat =
    String(params.digitalMapFormat ?? 'original').trim().toLowerCase() === 'png'
      ? 'png'
      : 'original';

  /** 수치지형도 — SHP 생성 전에 검사. 없으면 레이어 ZIP을 만들지 않고 중단 */
  if (includeDigitalMap && (digitalMapFullFolder || extent5181)) {
    throwIfAborted();
    report('수치지형도 수집 중…', false);
    try {
      const {
        collectDigitalMapFilesInFoldersDetailed,
        collectDigitalMapFilesIntersectingBbox5181Detailed,
        formatDigitalMapFolderLabel,
      } = await import('@/service/digitalMapService');
      const folderOpts = {
        folderNames:
          digitalMapFolders.length > 0 ? digitalMapFolders : null,
      };
      const collected = digitalMapFullFolder
        ? await collectDigitalMapFilesInFoldersDetailed(folderOpts)
        : await collectDigitalMapFilesIntersectingBbox5181Detailed(
            extent5181!,
            folderOpts
          );
      const dxfs = collected.files;
      const dmSkipNotes: string[] = [];
      for (const name of collected.unresolvedFolders) {
        dmSkipNotes.push(
          `${formatDigitalMapFolderLabel(name)}(DXF 폴더 없음)`
        );
      }
      for (const name of collected.emptyFolders) {
        dmSkipNotes.push(
          digitalMapFullFolder
            ? `${formatDigitalMapFolderLabel(name)}(도엽 없음)`
            : `${formatDigitalMapFolderLabel(name)}(범위 내 도엽 없음)`
        );
      }
      if (dxfs.length === 0) {
        const detail =
          dmSkipNotes.length > 0 ? `\n제외: ${dmSkipNotes.join(', ')}` : '';
        return {
          success: false,
          error: `${
            digitalMapFullFolder
              ? WTL_SHP_DIGITAL_MAP_EMPTY_ALL_MSG
              : WTL_SHP_DIGITAL_MAP_EMPTY_MSG
          }${detail}`,
          errorCode: WTL_SHP_DIGITAL_MAP_EMPTY_CODE,
        };
      }

      /** 폴더별 상한 — «전체»는 폴더 전부, 조건 다운로드만 상한 적용 */
      const byFolder = new Map<string, typeof dxfs>();
      for (const f of dxfs) {
        const parsed = parseDigitalMapDxfEntry(f.entryName);
        const folder = parsed?.folder ?? '_';
        const list = byFolder.get(folder) ?? [];
        list.push(f);
        byFolder.set(folder, list);
      }
      const accepted: typeof dxfs = [];
      for (const [folder, files] of byFolder) {
        if (
          !digitalMapFullFolder &&
          files.length > WTL_SHP_DIGITAL_MAP_MAX_FILES
        ) {
          dmSkipNotes.push(
            `${formatDigitalMapFolderLabel(folder)}(${files.length}건>상한${WTL_SHP_DIGITAL_MAP_MAX_FILES})`
          );
          continue;
        }
        accepted.push(...files);
      }
      if (accepted.length === 0) {
        return {
          success: false,
          error: `범위와 겹치는 수치지형도가 폴더당 ${WTL_SHP_DIGITAL_MAP_MAX_FILES}건을 초과합니다. 화면 범위를 좁히거나 구역을 작게 지정하세요.${
            dmSkipNotes.length ? `\n제외: ${dmSkipNotes.join(', ')}` : ''
          }`,
        };
      }

      for (const f of accepted) {
        const parsed = parseDigitalMapDxfEntry(f.entryName);
        if (parsed) digitalMapSheets.push(parsed);
      }
      /** «전체»·원본 — DXF 동봉. 범위 PNG는 조건 다운로드+extent 일 때만 */
      const usePng =
        !digitalMapFullFolder &&
        digitalMapFormat === 'png' &&
        extent5181 != null;
      if (usePng) {
        const acceptedFolders = [
          ...new Set(
            accepted
              .map((f) => parseDigitalMapDxfEntry(f.entryName)?.folder)
              .filter((n): n is string => Boolean(n))
          ),
        ];
        const { renderDigitalMapPngForBbox5181 } = await import(
          '@/service/digitalMapPngRender'
        );
        const pngs = await renderDigitalMapPngForBbox5181(extent5181!, {
          folderNames:
            acceptedFolders.length > 0
              ? acceptedFolders
              : digitalMapFolders.length > 0
                ? digitalMapFolders
                : null,
          width: 2048,
        });
        if (pngs.length === 0) {
          return {
            success: false,
            error: WTL_SHP_DIGITAL_MAP_EMPTY_MSG,
            errorCode: WTL_SHP_DIGITAL_MAP_EMPTY_CODE,
          };
        }
        for (const f of pngs) {
          extraFiles.push({ name: f.entryName, buffer: f.buffer });
        }
        const dmSteps =
          digitalMapFolders.length > 0 ? digitalMapFolders.length : 1;
        for (let i = 0; i < dmSteps; i += 1) report(undefined, true);
      } else {
        /** DXF는 경로만 넣고 ZIP 시 스트리밍 — 전체 폴더 시 메모리 폭주 방지 */
        for (const f of accepted) {
          extraFiles.push({
            name: f.entryName,
            absPath: f.absPath,
          });
        }
        const dmSteps =
          digitalMapFolders.length > 0 ? digitalMapFolders.length : 1;
        for (let i = 0; i < dmSteps; i += 1) report(undefined, true);
        if (digitalMapFullFolder && digitalMapFormat === 'png') {
          const note =
            '전체 다운로드에서는 수치지형도 범위 PNG 대신 원본 DXF를 담았습니다.';
          warning = warning ? `${warning}\n${note}` : note;
        }
      }
      if (dmSkipNotes.length > 0) {
        const note = `수치지형도 일부 제외: ${dmSkipNotes.join(', ')}`;
        warning = warning ? `${warning}\n${note}` : note;
      }
    } catch (e) {
      if (
        e &&
        typeof e === 'object' &&
        String((e as { name?: unknown }).name ?? '') === 'AbortError'
      ) {
        throw e;
      }
      const msg = e instanceof Error ? e.message : String(e);
      console.warn('[exportWtlNetworkShpZip] digitalMap', msg);
      return {
        success: false,
        error: `수치지형도를 담지 못했습니다. ${msg}`,
      };
    }
  }

  const multi = exportTargets.length > 1 || wantExtras || exportTargets.length === 0;
  const multiSource =
    new Set(exportTargets.map((t) => t.source.id)).size > 1;

  for (const { source, physicalTable, def } of exportTargets) {
    throwIfAborted();
    const sqlText = await buildShpExportSql(def, physicalTable, filterOpts);
    /** SHP 본명 — 레이어 키만 (출처 id를 붙이면 한글 출처가 __레이어명 으로 깨짐) */
    const shpBaseName = safeShpEntryName(
      def.defineTable || def.key || physicalTable
    );
    const folderName = multiSource
      ? safeZipFolderName(source.label || source.id)
      : shpBaseName;
    const layerKor =
      wtlNetKorNameForTable(def.defineTable || def.key || physicalTable) ||
      def.key ||
      physicalTable;
    report(layerKor, false);
    const result = await exportLayerTableToShp({
      tableName: physicalTable,
      schema: 'layer',
      sql: sqlText,
      layerName: shpBaseName,
      targetSrs,
      output: multi ? 'files' : 'zip',
      progressLabel: layerKor,
    });
    throwIfAborted();
    if (!result.success) {
      errors.push(`${shpBaseName}: ${result.error ?? '실패'}`);
      report(undefined, true);
      continue;
    }
    if (multi) {
      if (!result.files?.length) {
        errors.push(`${shpBaseName}: 파일이 비어 있습니다.`);
        report(undefined, true);
        continue;
      }
      parts.push({ folderName, files: result.files });
    } else if (result.zipBuffer) {
      parts.push({ folderName: shpBaseName, zipBuffer: result.zipBuffer });
    } else {
      errors.push(`${shpBaseName}: ZIP이 비어 있습니다.`);
    }
    report(layerKor, true);
  }

  const stamp = (() => {
    const d = new Date();
    const p = (n: number) => String(n).padStart(2, '0');
    return (
      `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}` +
      `${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`
    );
  })();
  const scopeTag = scope === 'all' ? '전체' : '조건';
  if (
    includeBackgroundImage &&
    (backgroundFullFolder || extent5181)
  ) {
    throwIfAborted();
    report('배경영상 생성 중…', false);
    try {
      let bgCount = 0;
      if (backgroundFullFolder) {
        const { collectCustomAerialTileFiles } = await import(
          '@/service/orthophotoService'
        );
        const collectBase = progressDone;
        let tilesAccum = 0;
        for (const aerialId of backgroundAerialIds) {
          throwIfAborted();
          let walked = 0;
          const collected = await collectCustomAerialTileFiles(aerialId, {
            abortSignal,
            onWalkProgress: async (done, totalHint) => {
              throwIfAborted();
              walked = done;
              const knownTotal =
                totalHint != null && Number.isFinite(totalHint) && totalHint > 0
                  ? Math.floor(totalHint)
                  : 0;
              if (done === 1 || done % 100 === 0 || (knownTotal > 0 && done >= knownTotal)) {
                if (knownTotal <= 0) {
                  /** 분모 미확정 — 가짜 total 부풀리기 금지, 집계 안내만 */
                  emitProgress('전체 작업량 집계중…', true);
                } else {
                  reportHeavy(
                    collectBase + tilesAccum + done,
                    collectBase + tilesAccum + knownTotal,
                    `배경영상 타일 수집 ${done}/${knownTotal}…`
                  );
                }
                await yieldEventLoop();
              }
            },
          });
          throwIfAborted();
          if (!collected.ok) {
            console.warn(
              '[exportWtlNetworkShpZip] background aerial full',
              aerialId,
              collected.error
            );
            report(undefined, true);
            continue;
          }
          for (const f of collected.files) {
            extraFiles.push({ name: f.entryName, absPath: f.absPath });
          }
          tilesAccum += collected.files.length;
          backgroundAerialIdsIncluded.push(aerialId);
          bgCount += 1;
          reportHeavy(
            collectBase + tilesAccum,
            Math.max(progressTotal, collectBase + tilesAccum),
            walked > 0
              ? `배경영상 타일 ${walked}건 준비`
              : '배경영상 준비 완료'
          );
          await yieldEventLoop();
        }
      } else if (backgroundAerialIds.length > 0 && extent5181) {
        const { renderCustomAerialPngForBbox5181 } = await import(
          '@/service/orthophotoService'
        );
        for (const aerialId of backgroundAerialIds) {
          const rendered = await renderCustomAerialPngForBbox5181({
            aerialId,
            bbox5181: extent5181,
          });
          if (!rendered.ok) {
            console.warn(
              '[exportWtlNetworkShpZip] background aerial',
              aerialId,
              rendered.error
            );
            report(undefined, true);
            continue;
          }
          extraFiles.push({
            name: rendered.entryName,
            buffer: rendered.buffer,
          });
          backgroundAerialIdsIncluded.push(aerialId);
          bgCount += 1;
          report(undefined, true);
        }
      } else if (extent5181) {
        const imgs = await fetchBackgroundWmsPngs(extent5181);
        for (const img of imgs) {
          extraFiles.push({ name: img.entryName, buffer: img.buffer });
          bgCount += 1;
        }
        if (bgCount > 0) backgroundAerialIdsIncluded.push('wms');
        report(undefined, true);
      }
      if (bgCount === 0 && backgroundAerialIds.length > 0) {
        const msg = backgroundFullFolder
          ? '선택한 배경영상(자체항공) 타일을 담지 못했습니다.'
          : '선택 범위와 겹치는 배경영상(자체항공)이 없습니다.';
        if (exportTargets.length === 0 && !includeDigitalMap) {
          return { success: false, error: msg };
        }
        warning = warning ? `${warning}\n${msg}` : msg;
      }
    } catch (e) {
      if (
        e &&
        typeof e === 'object' &&
        String((e as { name?: unknown }).name ?? '') === 'AbortError'
      ) {
        throw e;
      }
      const msg = e instanceof Error ? e.message : String(e);
      console.warn('[exportWtlNetworkShpZip] background', msg);
      return {
        success: false,
        error: `배경영상을 담지 못했습니다. ${msg}`,
      };
    }
  }

  if (parts.length === 0 && extraFiles.length === 0) {
    return {
      success: false,
      error: errors[0] ?? warning ?? '내보낼 파일이 없습니다.',
    };
  }

  throwIfAborted();

  if (multi || extraFiles.length > 0) {
    report('압축 중…', false);
  }

  if (!multi && parts.length === 1 && extraFiles.length === 0) {
    throwIfAborted();
    const only = parts[0]!;
    return {
      success: true,
      zipBuffer: only.zipBuffer,
      fileName: `관망조회_${scopeTag}_${only.folderName}_${stamp}.zip`,
      warning,
      digitalMapSheets,
      backgroundAerialIdsIncluded,
    };
  }

  const fileName =
    parts.length === 0
      ? `관망조회_${scopeTag}_부가자료_${stamp}.zip`
      : `관망조회_${scopeTag}_SHP_${stamp}.zip`;

  const absPathExtras = extraFiles.filter((f) => Boolean(f.absPath));
  /** 배경 전체 타일 등 대용량 — 메모리 Buffer.concat 대신 디스크 ZIP */
  const useDiskZip = absPathExtras.length > 0;

  const appendArchiveEntries = (
    archive: ReturnType<typeof archiver>,
    onEntry?: (n: number) => void
  ) => {
    let n = 0;
    for (const part of parts) {
      for (const file of part.files ?? []) {
        const name = `${part.folderName}/${file.name}`;
        if (shouldStoreZipEntry(name)) {
          archive.append(file.buffer, { name, store: true } as never);
        } else {
          archive.append(file.buffer, { name });
        }
        n += 1;
        onEntry?.(n);
      }
    }
    for (const file of extraFiles) {
      if (file.absPath) {
        const opts = shouldStoreZipEntry(file.name)
          ? ({ name: file.name, store: true } as never)
          : { name: file.name };
        archive.file(file.absPath, opts);
        n += 1;
        onEntry?.(n);
      } else if (file.buffer) {
        if (shouldStoreZipEntry(file.name)) {
          archive.append(file.buffer, {
            name: file.name,
            store: true,
          } as never);
        } else {
          archive.append(file.buffer, { name: file.name });
        }
        n += 1;
        onEntry?.(n);
      }
    }
    return n;
  };

  if (useDiskZip) {
    throwIfAborted();
    const tmpDir = await fs.promises.mkdtemp(
      path.join(os.tmpdir(), 'ggnr-wtl-shp-')
    );
    const zipAbsPath = path.join(tmpDir, fileName.replace(/[^\w가-힣._-]+/g, '_') || 'export.zip');
    const output = fs.createWriteStream(zipAbsPath);
    const archive = archiver('zip', { zlib: { level: 1 } });
    let cleaned = false;
    let committed = false;
    let settleDone: ((err?: unknown) => void) | null = null;
    const isAbortish = (err: unknown) => {
      if (!err || typeof err !== 'object') return false;
      const name = String((err as { name?: unknown }).name ?? '');
      if (name === 'AbortError') return true;
      const code = (err as { code?: unknown }).code;
      if (code === 'ABORTED' || code === 20 || code === 'ECONNRESET') return true;
      const msg = String((err as { message?: unknown }).message ?? '').toLowerCase();
      return msg.includes('aborted') || msg.includes('ecancelled');
    };
    const cleanupTmp = async () => {
      if (cleaned || committed) return;
      cleaned = true;
      try {
        archive.abort();
      } catch {
        /* ignore */
      }
      try {
        output.destroy();
      } catch {
        /* ignore */
      }
      await fs.promises.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
    };
    const onAbort = () => {
      void cleanupTmp().finally(() => {
        settleDone?.(new DOMException('Aborted', 'AbortError'));
      });
    };
    if (abortSignal) {
      if (abortSignal.aborted) {
        await cleanupTmp();
        throw new DOMException('Aborted', 'AbortError');
      }
      abortSignal.addEventListener('abort', onAbort, { once: true });
    }
    let packed = 0;
    const totalHint = Math.max(
      1,
      parts.reduce((s, p) => s + (p.files?.length ?? 0), 0) + extraFiles.length
    );
    const zipBase = progressDone;
    try {
      reportHeavy(zipBase, zipBase + totalHint, `압축 0/${totalHint}…`);
      let lastYield = Date.now();
      archive.on('entry', () => {
        if (abortSignal?.aborted || cleaned) return;
        packed += 1;
        if (packed === 1 || packed % 50 === 0 || packed >= totalHint) {
          try {
            reportHeavy(
              zipBase + packed,
              zipBase + totalHint,
              `압축 ${packed}/${totalHint}…`
            );
          } catch {
            /* aborted */
          }
          const now = Date.now();
          if (now - lastYield >= 200) {
            lastYield = now;
            setImmediate(() => {});
          }
        }
      });
      const done = new Promise<void>((resolve, reject) => {
        let settled = false;
        settleDone = (err?: unknown) => {
          if (settled) return;
          settled = true;
          if (err == null) resolve();
          else if (cleaned || abortSignal?.aborted || isAbortish(err)) {
            reject(new DOMException('Aborted', 'AbortError'));
          } else {
            reject(err instanceof Error ? err : new Error(String(err)));
          }
        };
        output.on('close', () => settleDone?.());
        /** destroy/abort 시 ECONNRESET 등이 uncaught 되지 않게 항상 처리 */
        output.on('error', (err) => settleDone?.(err));
        archive.on('error', (err) => settleDone?.(err));
      });
      archive.pipe(output);
      let queued = 0;
      for (const part of parts) {
        for (const file of part.files ?? []) {
          throwIfAborted();
          const name = `${part.folderName}/${file.name}`;
          if (shouldStoreZipEntry(name)) {
            archive.append(file.buffer, { name, store: true } as never);
          } else {
            archive.append(file.buffer, { name });
          }
          queued += 1;
          if (queued % 100 === 0) await yieldEventLoop();
        }
      }
      for (const file of extraFiles) {
        throwIfAborted();
        if (file.absPath) {
          const opts = shouldStoreZipEntry(file.name)
            ? ({ name: file.name, store: true } as never)
            : { name: file.name };
          archive.file(file.absPath, opts);
        } else if (file.buffer) {
          if (shouldStoreZipEntry(file.name)) {
            archive.append(file.buffer, {
              name: file.name,
              store: true,
            } as never);
          } else {
            archive.append(file.buffer, { name: file.name });
          }
        }
        queued += 1;
        if (queued % 200 === 0) await yieldEventLoop();
      }
      throwIfAborted();
      await archive.finalize();
      await done;
      throwIfAborted();
      reportHeavy(zipBase + totalHint, zipBase + totalHint, '압축 완료');
      await yieldEventLoop();
      throwIfAborted();
      /**
       * 성공 확정은 반환 직전만. committed 이후 throwIfAborted 하면
       * catch의 cleanupTmp가 committed 때문에 tmp를 못 지우는 버그가 난다.
       */
      committed = true;
      abortSignal?.removeEventListener('abort', onAbort);
      return {
        success: true,
        zipAbsPath,
        fileName,
        warning,
        digitalMapSheets,
        backgroundAerialIdsIncluded,
      };
    } catch (e) {
      await cleanupTmp();
      if (cleaned || abortSignal?.aborted || isAbortish(e)) {
        throw new DOMException('Aborted', 'AbortError');
      }
      throw e;
    } finally {
      abortSignal?.removeEventListener('abort', onAbort);
    }
  }

  throwIfAborted();
  const chunks: Buffer[] = [];
  const archive = archiver('zip', { zlib: { level: 9 } });
  const out = new PassThrough();
  out.on('data', (c: Buffer) => chunks.push(c));
  archive.on('error', (err: unknown) => {
    console.error('[exportWtlNetworkShpZip] archiver', err);
  });
  archive.pipe(out);
  appendArchiveEntries(archive);
  await archive.finalize();
  await finished(out);
  throwIfAborted();

  return {
    success: true,
    zipBuffer: Buffer.concat(chunks),
    fileName,
    warning,
    digitalMapSheets,
    backgroundAerialIdsIncluded,
  };
}
