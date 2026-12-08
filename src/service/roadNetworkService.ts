/**
 * 도로망도 — layer.rdl_* 종류·개설별 LINE 테이블 통합 목록
 */
import { db } from '@/database/db';
import { sql } from 'drizzle-orm';
import type {
  RoadNetworkGeom,
  RoadNetworkOpenStatus,
  RoadNetworkPoint,
  RoadNetworkRow,
  RoadNetworkType,
} from '@/app/(pages)/map/_mapContents/road/roadNetwork/roadNetworkMock';
import {
  cleanRoadNetworkDisplayText,
  formatRoadNetworkNumericAttr,
} from '@/app/(pages)/map/_mapContents/road/roadNetwork/roadNetworkFormat';
import {
  ROAD_NETWORK_GRADES,
  ROAD_NETWORK_UNIFIED_LS,
  ROAD_NETWORK_UNIFIED_PS,
  baseRoadNetworkGrade,
  roadNetworkLineAttrsForSave,
  roadNetworkOpenStatusFromLine,
  roadNetworkTypeFromGrade,
  roadNetworkTypeFromSignLayer,
  type RoadNetworkSignIndexItem,
} from '@/app/(pages)/map/_mapContents/road/roadNetwork/roadNetworkGrade';
import {
  deleteTableRowByKey,
  insertTableRow,
  updateTableRowByKey,
} from './layerRowService';

function esc(value: string): string {
  return value.replace(/'/g, "''");
}

async function resolveLayerTableName(wantedLower: string): Promise<string | null> {
  const res = await db.execute(
    sql.raw(
      `SELECT table_name
       FROM information_schema.tables
       WHERE table_schema = 'layer' AND lower(table_name) = '${esc(wantedLower)}'
       LIMIT 1`
    )
  );
  const row = res.rows?.[0] as { table_name?: string } | undefined;
  const name = String(row?.table_name ?? '').trim();
  return name || null;
}

type SourceDef = {
  table: string;
  roadType: RoadNetworkType;
  openStatus: RoadNetworkOpenStatus;
  /** SQL expression for road name (aliases t) */
  nameExpr: string;
  /** SQL expression for road no */
  noExpr: string;
  /** SQL expression for dept/admin */
  deptExpr: string;
  /** 입체교차로 등 — 길이·방위·굴곡도 (없으면 빈 문자열) */
  lengthAttrExpr?: string;
  defenseExpr?: string;
  sinuosityExpr?: string;
  detailReasonExpr?: string;
  addressExpr?: string;
  /** 행마다 도로종류가 다른 표 — 군도 표에는 면도·리도·농도가 구분값으로 섞여 있다 */
  roadTypeExpr?: string;
};

/** 군도 표 구분값(admin_clas) → 도로종류. 면도·리도·농도 외에는 군도 */
const COUNTY_ROAD_TYPE_EXPR = `CASE trim(both from COALESCE(t.admin_clas::text, ''))
      WHEN '면도' THEN '면도'
      WHEN '리도' THEN '리도'
      WHEN '농도' THEN '농도'
      ELSE '군도'
    END`;
const COUNTY_TABLE_ROAD_TYPES: readonly RoadNetworkType[] = ['군도', '면도', '리도'];

const LENGTH_ATTR_EXPR = `COALESCE(NULLIF(trim(both from t.length::text), ''), '')`;
const DEFENSE_EXPR = `COALESCE(NULLIF(trim(both from t.defense::text), ''), '')`;
const SINUOSITY_EXPR = `COALESCE(NULLIF(trim(both from t.sinuosity::text), ''), '')`;
const DETAIL_REASON_EXPR = `COALESCE(NULLIF(trim(both from t.alwnc_resn::text), ''), '')`;

const SOURCES: SourceDef[] = [
  {
    table: 'rdl_national1_ls',
    roadType: '국도',
    openStatus: '개설',
    // 원본 도로명만 — 번호·ogc_fid로 임의 생성하지 않음
    nameExpr: `COALESCE(NULLIF(trim(both from t.road_name::text), ''), '')`,
    noExpr: `COALESCE(NULLIF(trim(both from t.road_no::text), ''), '')`,
    deptExpr: `''`,
  },
  {
    table: 'rdl_national2_interc_ls',
    roadType: '입체교차로',
    openStatus: '개설',
    // 원본 name만 — 플레이스홀더는 빈 값 (연장·ogc_fid로 채우지 않음)
    nameExpr: `CASE
      WHEN NULLIF(trim(both from COALESCE(t.name::text, '')), '') IS NULL
        OR trim(both from t.name::text) ~ '^[-–—\\\\/.]+$'
      THEN ''
      ELSE trim(both from t.name::text)
    END`,
    noExpr: `''`,
    deptExpr: `''`,
    lengthAttrExpr: LENGTH_ATTR_EXPR,
    defenseExpr: DEFENSE_EXPR,
    sinuosityExpr: SINUOSITY_EXPR,
  },
  {
    table: 'rdl_nsprov_0610_ls',
    roadType: '국지도',
    openStatus: '개설',
    nameExpr: `COALESCE(NULLIF(trim(both from t.rn::text), ''), '')`,
    noExpr: `COALESCE(NULLIF(trim(both from t.road_no::text), ''), '')`,
    deptExpr: `''`,
    lengthAttrExpr: LENGTH_ATTR_EXPR,
    defenseExpr: DEFENSE_EXPR,
    sinuosityExpr: SINUOSITY_EXPR,
    detailReasonExpr: DETAIL_REASON_EXPR,
  },
  {
    table: 'rdl_prov_0610_ls',
    roadType: '지방도',
    openStatus: '개설',
    nameExpr: `COALESCE(NULLIF(trim(both from t.rn::text), ''), '')`,
    noExpr: `COALESCE(NULLIF(trim(both from t.road_no::text), ''), '')`,
    deptExpr: `''`,
    lengthAttrExpr: LENGTH_ATTR_EXPR,
    defenseExpr: DEFENSE_EXPR,
  },
  {
    table: 'rdl_county_opn_ls',
    roadType: '군도',
    openStatus: '개설',
    nameExpr: `COALESCE(NULLIF(trim(both from t.name::text), ''), '')`,
    noExpr: `COALESCE(NULLIF(trim(both from t.no::text), ''), NULLIF(trim(both from t.admin_no::text), ''), '')`,
    deptExpr: `COALESCE(NULLIF(trim(both from t.admin::text), ''), '')`,
    lengthAttrExpr: LENGTH_ATTR_EXPR,
    defenseExpr: DEFENSE_EXPR,
    sinuosityExpr: SINUOSITY_EXPR,
    roadTypeExpr: COUNTY_ROAD_TYPE_EXPR,
  },
  {
    table: 'rdl_county_uopn_ls',
    roadType: '군도',
    openStatus: '미개설',
    nameExpr: `COALESCE(NULLIF(trim(both from t.name::text), ''), '')`,
    noExpr: `COALESCE(NULLIF(trim(both from t.no::text), ''), NULLIF(trim(both from t.admin_no::text), ''), '')`,
    deptExpr: `COALESCE(NULLIF(trim(both from t.admin::text), ''), '')`,
    lengthAttrExpr: LENGTH_ATTR_EXPR,
    defenseExpr: DEFENSE_EXPR,
    sinuosityExpr: SINUOSITY_EXPR,
    roadTypeExpr: COUNTY_ROAD_TYPE_EXPR,
  },
  {
    table: 'rdl_perch_opn_ls',
    roadType: '농도',
    openStatus: '개설',
    nameExpr: `COALESCE(NULLIF(trim(both from t.name::text), ''), '')`,
    noExpr: `COALESCE(NULLIF(trim(both from t.no::text), ''), NULLIF(trim(both from t.admin_no::text), ''), '')`,
    deptExpr: `COALESCE(NULLIF(trim(both from t.admin::text), ''), '')`,
    lengthAttrExpr: LENGTH_ATTR_EXPR,
    defenseExpr: DEFENSE_EXPR,
    sinuosityExpr: SINUOSITY_EXPR,
  },
  {
    table: 'rdl_perch_uopn_ls',
    roadType: '농도',
    openStatus: '미개설',
    nameExpr: `COALESCE(NULLIF(trim(both from t.name::text), ''), '')`,
    noExpr: `COALESCE(NULLIF(trim(both from t.no::text), ''), NULLIF(trim(both from t.admin_no::text), ''), '')`,
    deptExpr: `COALESCE(NULLIF(trim(both from t.admin::text), ''), '')`,
    lengthAttrExpr: LENGTH_ATTR_EXPR,
    defenseExpr: DEFENSE_EXPR,
    sinuosityExpr: SINUOSITY_EXPR,
  },
];

function parseLengthM(raw: unknown): number {
  if (raw == null) return 0;
  const n = typeof raw === 'number' ? raw : Number(String(raw).trim());
  return Number.isFinite(n) ? Math.max(0, Math.round(n)) : 0;
}

function parseGeom(raw: unknown): RoadNetworkGeom | null {
  if (raw == null) return null;
  let obj: unknown = raw;
  if (typeof raw === 'string') {
    try {
      obj = JSON.parse(raw);
    } catch {
      return null;
    }
  }
  if (!obj || typeof obj !== 'object') return null;
  const g = obj as { type?: string; coordinates?: unknown };
  if (g.type === 'LineString' && Array.isArray(g.coordinates)) {
    return { type: 'LineString', coordinates: g.coordinates as [number, number][] };
  }
  if (g.type === 'MultiLineString' && Array.isArray(g.coordinates)) {
    return { type: 'MultiLineString', coordinates: g.coordinates as [number, number][][] };
  }
  return null;
}

function endpointFromGeom(
  geom: RoadNetworkGeom | null,
  which: 'start' | 'end'
): RoadNetworkPoint | null {
  if (!geom) return null;
  let coords: [number, number][] | null = null;
  if (geom.type === 'LineString') {
    coords = geom.coordinates;
  } else if (geom.type === 'MultiLineString' && geom.coordinates.length > 0) {
    coords = which === 'start' ? geom.coordinates[0]! : geom.coordinates[geom.coordinates.length - 1]!;
  }
  if (!coords?.length) return null;
  const pt = which === 'start' ? coords[0]! : coords[coords.length - 1]!;
  const lon = Number(pt[0]);
  const lat = Number(pt[1]);
  if (!Number.isFinite(lon) || !Number.isFinite(lat)) return null;
  return { lon, lat };
}

function buildSelect(src: SourceDef, safeTbl: string): string {
  const roadTypeLit = esc(src.roadType);
  const openLit = esc(src.openStatus);
  const tableLit = esc(src.table);
  const lengthAttrExpr = src.lengthAttrExpr ?? `''`;
  const defenseExpr = src.defenseExpr ?? `''`;
  const sinuosityExpr = src.sinuosityExpr ?? `''`;
  const detailReasonExpr = src.detailReasonExpr ?? `''`;
  const addressExpr = src.addressExpr ?? `''`;
  return `SELECT
    '${tableLit}' || ':' || t.ogc_fid::text AS id,
    ${src.nameExpr} AS "roadName",
    ${src.noExpr} AS "roadNo",
    ${src.roadTypeExpr ?? `'${roadTypeLit}'::text`} AS "roadType",
    '${openLit}'::text AS "openStatus",
    ROUND(ST_Length(ST_Transform(t.geom, 5186))::numeric, 1)::float8 AS "lengthM",
    ${src.deptExpr} AS dept,
    ${lengthAttrExpr} AS "lengthAttr",
    ${defenseExpr} AS defense,
    ${sinuosityExpr} AS sinuosity,
    ${detailReasonExpr} AS "detailReason",
    ${addressExpr} AS address,
    ST_AsGeoJSON(ST_Transform(t.geom, 4326))::json AS geom
  FROM layer."${safeTbl}" t`;
}

/** 통합 도로망 선 테이블이 있으면 실제 테이블명 */
async function resolveUnifiedTableName(): Promise<string | null> {
  return resolveLayerTableName(ROAD_NETWORK_UNIFIED_LS);
}

/** 통합 도로망(rdl_network_ls) 사용 여부 — 있으면 기존 rdl_* 10종 대신 사용 */
export async function getRoadNetworkSourceMode(): Promise<{ mode: 'unified' | 'legacy' }> {
  return { mode: (await resolveUnifiedTableName()) ? 'unified' : 'legacy' };
}

/**
 * 표지 점과 짝이 되는 선 — 같은 등급·번호 중 가장 가까운 선 (면리농도는 같은 읍면동 우선).
 * 표지 점 테이블에는 개설여부·선 번호가 없어 선 필터를 표지에 적용하려면 필요하다.
 */
function buildSignLineJoin(safeLs: string, lsTypes: Map<string, string>): string {
  if (!lsTypes.has('num') || !lsTypes.has('layer')) return 'NULL::int AS line_fid';
  const base = `regexp_replace(COALESCE(x.layer::text, ''), '\\(파선\\)$', '')`;
  const emdOrder = lsTypes.has('emd')
    ? `CASE WHEN p.layer::text LIKE '면리농도%' AND trim(x.emd::text) = substr(p.layer::text, 6) THEN 0 ELSE 1 END,`
    : '';
  return `(
    SELECT x.ogc_fid FROM layer."${safeLs}" x
    WHERE trim(x.num::text) = trim(p.num::text)
      AND CASE
        WHEN p.layer::text LIKE '면리농도%' THEN ${base} IN ('면도', '리도', '농도')
        WHEN p.layer::text = '시군구' THEN ${base} = '시군도'
        ELSE ${base} = p.layer::text
      END
    ORDER BY ${emdOrder} x.geom <-> p.geom
    LIMIT 1
  ) AS line_fid`;
}

/** 노선번호 표지 점 — 지도 필터용 (ogc_fid·도로종류·짝 선) */
export async function getRoadNetworkSignIndex(): Promise<{ signs: RoadNetworkSignIndexItem[] }> {
  const tableName = await resolveLayerTableName(ROAD_NETWORK_UNIFIED_PS);
  if (!tableName) return { signs: [] };
  const safeTbl = tableName.replace(/"/g, '""');
  const lsTable = await resolveUnifiedTableName();
  const psTypes = await getColumnTypeMap(tableName);
  const lineExpr =
    lsTable && psTypes.has('num')
      ? buildSignLineJoin(lsTable.replace(/"/g, '""'), await getColumnTypeMap(lsTable))
      : 'NULL::int AS line_fid';
  const res = await db.execute(
    sql.raw(
      `SELECT p.ogc_fid, p.layer::text AS layer, ${lineExpr}
       FROM layer."${safeTbl}" p ORDER BY p.ogc_fid LIMIT 20000`
    )
  );
  return {
    signs: (res.rows ?? []).map((r) => {
      const row = r as { ogc_fid?: unknown; layer?: unknown; line_fid?: unknown };
      const lineFid = row.line_fid == null ? null : Number(row.line_fid);
      return {
        ogcFid: Number(row.ogc_fid),
        roadType: roadNetworkTypeFromSignLayer(row.layer),
        lineFid: lineFid != null && Number.isFinite(lineFid) ? lineFid : null,
      };
    }).filter((s) => Number.isFinite(s.ogcFid)),
  };
}

function optionalColExpr(typeMap: Map<string, string>, col: string): string {
  return typeMap.has(col) ? `COALESCE(NULLIF(trim(both from t.${col}::text), ''), '')` : `''`;
}

const UNIFIED_GRADE_ORDER_SQL = `CASE regexp_replace(COALESCE(t.layer::text, ''), '\\(파선\\)$', '')
  ${ROAD_NETWORK_GRADES.map((g, i) => `WHEN '${esc(g)}' THEN ${i + 1}`).join('\n  ')}
  ELSE ${ROAD_NETWORK_GRADES.length + 1}
END`;

function buildUnifiedSelect(safeTbl: string, typeMap: Map<string, string>): string {
  return `SELECT
    '${ROAD_NETWORK_UNIFIED_LS}' || ':' || t.ogc_fid::text AS id,
    ${optionalColExpr(typeMap, 'layer')} AS layer,
    ${optionalColExpr(typeMap, 'linetype')} AS linetype,
    ${optionalColExpr(typeMap, 'num')} AS "roadNo",
    ${optionalColExpr(typeMap, 'emd')} AS address,
    ${typeMap.has('layer') ? UNIFIED_GRADE_ORDER_SQL : '1'} AS grade_order,
    ROUND(ST_Length(ST_Transform(t.geom, 5186))::numeric, 1)::float8 AS "lengthM",
    ST_AsGeoJSON(ST_Transform(t.geom, 4326))::json AS geom
  FROM layer."${safeTbl}" t`;
}

function unifiedRowFromDb(row: Record<string, unknown>): RoadNetworkRow {
  const geom = parseGeom(row.geom);
  const grade = baseRoadNetworkGrade(row.layer);
  return {
    id: String(row.id ?? '').trim(),
    roadName: '',
    roadNo: cleanRoadNetworkDisplayText(row.roadNo),
    roadType: roadNetworkTypeFromGrade(grade),
    roadGrade: grade,
    openStatus: roadNetworkOpenStatusFromLine(row.layer, row.linetype),
    lengthM: parseLengthM(row.lengthM),
    sect: '',
    dept: '',
    manager: '',
    startPoint: '',
    endPoint: '',
    startPointCoord: endpointFromGeom(geom, 'start'),
    endPointCoord: endpointFromGeom(geom, 'end'),
    lengthAttr: '',
    defense: '',
    sinuosity: '',
    detailReason: '',
    address: String(row.address ?? '').trim(),
    designateDate: '',
    geom,
    maintenance: [],
    complaints: [],
    attachments: [],
    history: [],
  };
}

async function getUnifiedRoadNetworkList(
  tableName: string,
  keyword: string
): Promise<{ rows: RoadNetworkRow[] }> {
  const safeTbl = tableName.replace(/"/g, '""');
  const typeMap = await getColumnTypeMap(tableName);
  const kwClause = keyword
    ? ` WHERE (
        u.layer ILIKE '%${esc(keyword)}%'
        OR u."roadNo" ILIKE '%${esc(keyword)}%'
        OR u.address ILIKE '%${esc(keyword)}%'
      )`
    : '';
  const res = await db.execute(
    sql.raw(
      `SELECT * FROM (${buildUnifiedSelect(safeTbl, typeMap)}) u
       ${kwClause}
       ORDER BY
         u.grade_order,
         CASE WHEN u."roadNo" ~ '^[0-9]+$' THEN u."roadNo"::bigint ELSE NULL END NULLS LAST,
         u."roadNo",
         u.id
       LIMIT 8000`
    )
  );
  return {
    rows: (res.rows ?? []).map((r) => unifiedRowFromDb(r as Record<string, unknown>)),
  };
}

async function fetchUnifiedRowById(ogcFid: number): Promise<RoadNetworkRow | null> {
  const tableName = await resolveUnifiedTableName();
  if (!tableName) return null;
  const safeTbl = tableName.replace(/"/g, '""');
  const typeMap = await getColumnTypeMap(tableName);
  const res = await db.execute(
    sql.raw(
      `SELECT * FROM (${buildUnifiedSelect(safeTbl, typeMap)}) u
       WHERE u.id = '${ROAD_NETWORK_UNIFIED_LS}:${ogcFid}' LIMIT 1`
    )
  );
  const row = res.rows?.[0] as Record<string, unknown> | undefined;
  return row ? unifiedRowFromDb(row) : null;
}

/**
 * 도로망도 통합 목록 (국도·지방도·군도·면도·리도·농도 등).
 * 통합 도로망 테이블이 있으면 그것만 사용한다.
 * 유지보수·민원·첨부·이력은 빈 배열 — 화면 세션에서만 편집.
 */
export async function getRoadNetworkList(params?: {
  keyword?: string;
}): Promise<{ rows: RoadNetworkRow[] }> {
  const keyword = String(params?.keyword ?? '').trim();
  const unifiedTable = await resolveUnifiedTableName();
  if (unifiedTable) return getUnifiedRoadNetworkList(unifiedTable, keyword);
  const parts: string[] = [];

  for (const src of SOURCES) {
    const tableName = await resolveLayerTableName(src.table);
    if (!tableName) continue;
    const safeTbl = tableName.replace(/"/g, '""');
    parts.push(buildSelect(src, safeTbl));
  }

  if (parts.length === 0) {
    return { rows: [] };
  }

  const kwClause = keyword
    ? ` WHERE (
        COALESCE(u."roadName", '') ILIKE '%${esc(keyword)}%'
        OR COALESCE(u."roadNo", '') ILIKE '%${esc(keyword)}%'
        OR COALESCE(u."roadType", '') ILIKE '%${esc(keyword)}%'
        OR COALESCE(u.dept, '') ILIKE '%${esc(keyword)}%'
      )`
    : '';

  const res = await db.execute(
    sql.raw(
      `SELECT * FROM (
         ${parts.join('\nUNION ALL\n')}
       ) u
       ${kwClause}
       ORDER BY
         CASE u."roadType"
           WHEN '국도' THEN 1
           WHEN '지방도' THEN 2
           WHEN '국지도' THEN 3
           WHEN '군도' THEN 4
           WHEN '면도' THEN 5
           WHEN '리도' THEN 6
           WHEN '농도' THEN 7
           WHEN '입체교차로' THEN 8
           ELSE 9
         END,
         CASE
           WHEN NULLIF(trim(both from COALESCE(u."roadNo", '')), '') ~ '^[0-9]+$'
           THEN (trim(both from u."roadNo"))::bigint
           ELSE NULL
         END NULLS LAST,
         CASE
           WHEN NULLIF(trim(both from COALESCE(u."roadNo", '')), '') ~ '^[0-9]+$'
           THEN 0 ELSE 1
         END,
         u."roadNo",
         CASE
           WHEN u."roadName" ~ '[0-9]+'
           THEN (substring(u."roadName" from '[0-9]+'))::bigint
           ELSE NULL
         END NULLS LAST,
         u."roadName",
         u.id
       LIMIT 8000`
    )
  );

  const rows: RoadNetworkRow[] = (res.rows ?? []).map((r) => {
    const row = r as Record<string, unknown>;
    const geom = parseGeom(row.geom);
    const roadType = String(row.roadType ?? '군도').trim() as RoadNetworkType;
    const openStatus = (String(row.openStatus ?? '개설').trim() || '개설') as RoadNetworkOpenStatus;
    return {
      id: String(row.id ?? '').trim(),
      roadName: cleanRoadNetworkDisplayText(row.roadName),
      roadNo: cleanRoadNetworkDisplayText(row.roadNo),
      roadType,
      openStatus,
      lengthM: parseLengthM(row.lengthM),
      sect: '',
      dept: String(row.dept ?? '').trim(),
      manager: '',
      startPoint: '',
      endPoint: '',
      startPointCoord: endpointFromGeom(geom, 'start'),
      endPointCoord: endpointFromGeom(geom, 'end'),
      lengthAttr: String(row.lengthAttr ?? '').trim(),
      defense: String(row.defense ?? '').trim(),
      sinuosity: formatRoadNetworkNumericAttr(row.sinuosity),
      detailReason: String(row.detailReason ?? '').trim(),
      address: String(row.address ?? '').trim(),
      designateDate: '',
      geom,
      maintenance: [],
      complaints: [],
      attachments: [],
      history: [],
    };
  });

  return { rows };
}

function resolveTargetSource(
  roadType: RoadNetworkType,
  openStatus: RoadNetworkOpenStatus,
  currentTable?: string
): SourceDef | null {
  const open = openStatus === '미개설' ? '미개설' : '개설';
  const inCountyTable = SOURCES.some((s) => s.table === currentTable && s.roadTypeExpr);
  // 면도·리도는 군도 표에 구분값으로 저장. 군도 표에 있던 농도 행은 그 표에 둔다
  const tableType: RoadNetworkType =
    COUNTY_TABLE_ROAD_TYPES.includes(roadType) || (inCountyTable && roadType === '농도')
      ? '군도'
      : roadType;
  const hit = SOURCES.find((s) => s.roadType === tableType && s.openStatus === open);
  if (hit) return hit;
  // 개설/미개설 테이블이 없는 종류는 개설 테이블로
  return SOURCES.find((s) => s.roadType === tableType) ?? null;
}

function parseStoredId(id: string): { table: string; ogcFid: number } | null {
  const raw = String(id ?? '').trim();
  const m = /^([a-z0-9_]+):(\d+)$/i.exec(raw);
  if (!m) return null;
  return { table: m[1]!.toLowerCase(), ogcFid: Number(m[2]) };
}

function isClientOnlyId(id: string): boolean {
  const s = String(id ?? '').trim();
  return s === '__new__' || s.startsWith('local-') || s.startsWith('new-') || !parseStoredId(s);
}

type AttrSqlValue = { col: string; sql: string };

async function getColumnTypeMap(table: string): Promise<Map<string, string>> {
  const res = await db.execute(
    sql.raw(
      `SELECT lower(column_name) AS name, data_type
       FROM information_schema.columns
       WHERE table_schema = 'layer' AND lower(table_name) = lower('${esc(table)}')`
    )
  );
  const map = new Map<string, string>();
  for (const r of res.rows ?? []) {
    const row = r as { name?: string; data_type?: string };
    const n = String(row.name ?? '').trim();
    if (n) map.set(n, String(row.data_type ?? '').toLowerCase());
  }
  return map;
}

function isNumericDataType(dataType: string): boolean {
  return (
    dataType.includes('numeric') ||
    dataType.includes('double') ||
    dataType.includes('real') ||
    dataType.includes('integer') ||
    dataType.includes('bigint') ||
    dataType.includes('smallint') ||
    dataType.includes('decimal')
  );
}

function toSqlLiteral(raw: string, dataType: string): { ok: true; sql: string } | { ok: false; error: string } {
  const v = raw.trim();
  if (!v) return { ok: true, sql: 'NULL' };
  if (isNumericDataType(dataType)) {
    if (!/^-?\d+(\.\d+)?$/.test(v)) {
      return { ok: false, error: `숫자만 입력하세요: ${v}` };
    }
    return { ok: true, sql: v };
  }
  return { ok: true, sql: `'${esc(v)}'` };
}

function buildAttrSqlValues(
  table: string,
  typeMap: Map<string, string>,
  input: {
    roadName: string;
    roadNo: string;
    roadType: RoadNetworkType;
    dept: string;
    lengthAttr?: string;
    defense?: string;
    sinuosity?: string;
    detailReason?: string;
    address?: string;
    isNew?: boolean;
  }
): { ok: true; values: AttrSqlValue[] } | { ok: false; error: string } {
  const name = input.roadName.trim();
  const no = input.roadNo.trim();
  const dept = input.dept.trim();
  const lengthAttr = String(input.lengthAttr ?? '').trim();
  const defense = String(input.defense ?? '').trim();
  const sinuosity = String(input.sinuosity ?? '').trim();
  const detailReason = String(input.detailReason ?? '').trim();
  const planned: { col: string; val: string }[] = [];
  const add = (col: string, val: string) => {
    if (typeMap.has(col.toLowerCase())) planned.push({ col, val });
  };

  switch (table) {
    case 'rdl_national1_ls':
      add('road_name', name);
      add('road_no', no);
      add('road_type', '국도');
      break;
    case 'rdl_national2_interc_ls':
      // name varchar(1) — 컬럼 길이만큼만 저장
      add('name', name.slice(0, 1));
      add('length', lengthAttr);
      add('defense', defense);
      add('sinuosity', sinuosity);
      break;
    case 'rdl_nsprov_0610_ls':
      add('rn', name.slice(0, 80));
      add('road_no', no);
      add('road_type', '국가지원지방');
      add('length', lengthAttr);
      add('defense', defense);
      add('sinuosity', sinuosity);
      add('alwnc_resn', detailReason);
      break;
    case 'rdl_prov_0610_ls':
      add('rn', name.slice(0, 10));
      add('road_no', no);
      add('road_type', '지방도');
      add('length', lengthAttr);
      add('defense', defense);
      break;
    case 'rdl_county_opn_ls':
    case 'rdl_county_uopn_ls': {
      const clas =
        COUNTY_TABLE_ROAD_TYPES.includes(input.roadType) || input.roadType === '농도'
          ? input.roadType
          : '군도';
      add('name', name.slice(0, 16));
      add('no', no);
      add('admin_no', no ? `${clas}${no}` : '');
      add('admin', dept);
      add('admin_clas', clas);
      add('length', lengthAttr);
      add('defense', defense);
      add('sinuosity', sinuosity);
      break;
    }
    case 'rdl_perch_opn_ls':
    case 'rdl_perch_uopn_ls':
      add('name', name.slice(0, 16));
      add('no', no);
      add('admin_no', no);
      add('admin', dept);
      // 면도·리도·농도 구분 — 수정 시 기존 값 유지
      if (input.isNew) add('admin_clas', '농도');
      add('length', lengthAttr);
      add('defense', defense);
      add('sinuosity', sinuosity);
      break;
    default:
      add('road_name', name);
      add('rn', name);
      add('name', name);
      add('road_no', no);
      add('no', no);
      add('admin', dept);
      break;
  }

  const values: AttrSqlValue[] = [];
  for (const p of planned) {
    const dt = typeMap.get(p.col.toLowerCase()) ?? 'text';
    const lit = toSqlLiteral(p.val, dt);
    if (!lit.ok) {
      return { ok: false, error: `${p.col}: ${lit.error}` };
    }
    values.push({ col: p.col, sql: lit.sql });
  }
  return { ok: true, values };
}

async function readGeomGeoJson4326(
  table: string,
  ogcFid: number
): Promise<RoadNetworkGeom | null> {
  const tableName = await resolveLayerTableName(table);
  if (!tableName) return null;
  const safeTbl = tableName.replace(/"/g, '""');
  const res = await db.execute(
    sql.raw(
      `SELECT ST_AsGeoJSON(ST_Transform(geom, 4326))::json AS g
       FROM layer."${safeTbl}"
       WHERE ogc_fid = ${ogcFid} AND geom IS NOT NULL
       LIMIT 1`
    )
  );
  return parseGeom((res.rows?.[0] as { g?: unknown } | undefined)?.g);
}

function geomSqlExpr(geom: RoadNetworkGeom | null | undefined): string | null {
  if (!geom) return null;
  // MultiLineString / LineString 모두 허용
  const normalized: RoadNetworkGeom =
    geom.type === 'MultiLineString'
      ? geom
      : { type: 'LineString', coordinates: geom.coordinates };
  const json = JSON.stringify(normalized).replace(/'/g, "''");
  return `ST_Multi(ST_Transform(ST_SetSRID(ST_GeomFromGeoJSON('${json}'), 4326), 5181))`;
}

function attrSqlValuesToRecord(values: AttrSqlValue[]): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const v of values) {
    if (v.sql === 'NULL') {
      out[v.col] = null;
      continue;
    }
    if (v.sql.startsWith("'") && v.sql.endsWith("'")) {
      out[v.col] = v.sql.slice(1, -1).replace(/''/g, "'");
      continue;
    }
    out[v.col] = v.sql;
  }
  return out;
}

async function geomToWkt5181(geom: RoadNetworkGeom | null | undefined): Promise<string | null> {
  const expr = geomSqlExpr(geom);
  if (!expr) return null;
  try {
    const res = await db.execute(sql.raw(`SELECT ST_AsText(${expr}) AS wkt`));
    const wkt = String((res.rows?.[0] as { wkt?: string } | undefined)?.wkt ?? '').trim();
    return wkt || null;
  } catch {
    return null;
  }
}

async function fetchOneRowById(id: string): Promise<RoadNetworkRow | null> {
  const parsed = parseStoredId(id);
  if (!parsed) return null;
  if (parsed.table === ROAD_NETWORK_UNIFIED_LS) return fetchUnifiedRowById(parsed.ogcFid);
  const src = SOURCES.find((s) => s.table === parsed.table);
  if (!src) return null;
  const tableName = await resolveLayerTableName(src.table);
  if (!tableName) return null;
  const safeTbl = tableName.replace(/"/g, '""');
  const select = buildSelect(src, safeTbl);
  const res = await db.execute(
    sql.raw(
      `SELECT * FROM (${select}) u WHERE u.id = '${esc(id)}' LIMIT 1`
    )
  );
  const row = res.rows?.[0] as Record<string, unknown> | undefined;
  if (!row) return null;
  const geom = parseGeom(row.geom);
  return {
    id: String(row.id ?? '').trim(),
    roadName: cleanRoadNetworkDisplayText(row.roadName),
    roadNo: cleanRoadNetworkDisplayText(row.roadNo),
    roadType: String(row.roadType ?? src.roadType).trim() as RoadNetworkType,
    openStatus: (String(row.openStatus ?? src.openStatus).trim() || '개설') as RoadNetworkOpenStatus,
    lengthM: parseLengthM(row.lengthM),
    sect: '',
    dept: String(row.dept ?? '').trim(),
    manager: '',
    startPoint: '',
    endPoint: '',
    startPointCoord: endpointFromGeom(geom, 'start'),
    endPointCoord: endpointFromGeom(geom, 'end'),
    lengthAttr: String(row.lengthAttr ?? '').trim(),
    defense: String(row.defense ?? '').trim(),
    sinuosity: formatRoadNetworkNumericAttr(row.sinuosity),
    detailReason: String(row.detailReason ?? '').trim(),
    address: String(row.address ?? '').trim(),
    designateDate: '',
    geom,
    maintenance: [],
    complaints: [],
    attachments: [],
    history: [],
  };
}

/** 지도 클릭(기본 합쳐보기) — 목록 없이 1건 상세용 */
export async function getRoadNetworkRowById(params: {
  id?: string;
}): Promise<{ row: RoadNetworkRow | null }> {
  const id = String(params?.id ?? '').trim();
  if (!id) return { row: null };
  return { row: await fetchOneRowById(id) };
}

/**
 * 노선번호 표지 점(ogc_fid) → 짝이 되는 통합 선 행 id.
 * 왼쪽 도로망 상세 패널을 열 때 사용 (가운데 속성 모달 대신).
 */
export async function resolveRoadNetworkLineFromSignPoint(params: {
  ogcFid?: number;
}): Promise<{ rowId: string | null }> {
  const ogcFid = Number(params?.ogcFid);
  if (!Number.isFinite(ogcFid)) return { rowId: null };
  const psTable = await resolveLayerTableName(ROAD_NETWORK_UNIFIED_PS);
  const lsTable = await resolveUnifiedTableName();
  if (!psTable || !lsTable) return { rowId: null };
  const safePs = psTable.replace(/"/g, '""');
  const safeLs = lsTable.replace(/"/g, '""');
  const lsTypes = await getColumnTypeMap(lsTable);
  const lineExpr = buildSignLineJoin(safeLs, lsTypes);
  if (!lineExpr.includes('line_fid')) return { rowId: null };
  const res = await db.execute(
    sql.raw(
      `SELECT ${lineExpr}
       FROM layer."${safePs}" p
       WHERE p.ogc_fid = ${Math.trunc(ogcFid)}
       LIMIT 1`
    )
  );
  const raw = (res.rows?.[0] as { line_fid?: unknown } | undefined)?.line_fid;
  const lineFid = raw == null ? NaN : Number(raw);
  if (!Number.isFinite(lineFid)) return { rowId: null };
  return { rowId: `${ROAD_NETWORK_UNIFIED_LS}:${Math.trunc(lineFid)}` };
}

export type SaveRoadNetworkInput = {
  id?: string;
  roadName?: string;
  roadNo?: string;
  roadType?: RoadNetworkType;
  /** 통합 도로망 등급 (고속도로·리도 등) */
  roadGrade?: string;
  openStatus?: RoadNetworkOpenStatus;
  dept?: string;
  manager?: string;
  startPoint?: string;
  endPoint?: string;
  lengthAttr?: string;
  defense?: string;
  sinuosity?: string;
  detailReason?: string;
  address?: string;
  geom?: RoadNetworkGeom | null;
};

/** 통합 도로망 저장 — layer(등급)·num·emd·linetype */
async function saveUnifiedRoadNetworkRow(
  tableName: string,
  params: SaveRoadNetworkInput
): Promise<{ success: boolean; row?: RoadNetworkRow; error?: string }> {
  const grade = baseRoadNetworkGrade(params.roadGrade);
  if (!(ROAD_NETWORK_GRADES as readonly string[]).includes(grade)) {
    return { success: false, error: '도로등급을 선택하세요.' };
  }
  const openStatus: RoadNetworkOpenStatus = params.openStatus === '미개설' ? '미개설' : '개설';
  const id = String(params.id ?? '').trim();
  const parsed = parseStoredId(id);
  const existing = parsed && parsed.table === ROAD_NETWORK_UNIFIED_LS && !isClientOnlyId(id) ? parsed : null;
  const safeTbl = tableName.replace(/"/g, '""');
  const typeMap = await getColumnTypeMap(tableName);

  let prevLinetype: string | null = null;
  if (existing && typeMap.has('linetype')) {
    const res = await db.execute(
      sql.raw(`SELECT linetype::text AS lt FROM layer."${safeTbl}" WHERE ogc_fid = ${existing.ogcFid} LIMIT 1`)
    );
    prevLinetype = (res.rows?.[0] as { lt?: string } | undefined)?.lt ?? null;
  }
  const lineAttrs = roadNetworkLineAttrsForSave(grade, openStatus, prevLinetype);
  const planned: { col: string; val: string }[] = [
    { col: 'layer', val: lineAttrs.layer },
    { col: 'linetype', val: lineAttrs.linetype },
    { col: 'num', val: String(params.roadNo ?? '').trim() },
    { col: 'emd', val: String(params.address ?? '').trim() },
  ].filter((p) => typeMap.has(p.col));
  const values: AttrSqlValue[] = [];
  for (const p of planned) {
    const lit = toSqlLiteral(p.val, typeMap.get(p.col) ?? 'text');
    if (!lit.ok) return { success: false, error: `${p.col}: ${lit.error}` };
    values.push({ col: p.col, sql: lit.sql });
  }
  const attrValues = attrSqlValuesToRecord(values);
  const geomWkt5181 = await geomToWkt5181(params.geom ?? null);

  try {
    if (!existing) {
      const inserted = await insertTableRow({
        table: ROAD_NETWORK_UNIFIED_LS,
        schema: 'layer',
        keyField: 'ogc_fid',
        values: attrValues,
        allowPhysicalColumns: true,
        geomWkt5181,
      });
      if (!inserted.success) {
        return { success: false, error: inserted.error ?? '등록에 실패했습니다.' };
      }
      const ogcFid = Number(inserted.keyValue);
      if (!Number.isFinite(ogcFid)) {
        return { success: false, error: '등록 후 식별자를 확인하지 못했습니다.' };
      }
      const row = await fetchUnifiedRowById(ogcFid);
      return row ? { success: true, row } : { success: false, error: '등록 후 조회에 실패했습니다.' };
    }

    const updated = await updateTableRowByKey({
      table: ROAD_NETWORK_UNIFIED_LS,
      schema: 'layer',
      keyField: 'ogc_fid',
      keyValue: existing.ogcFid,
      changes: attrValues,
      allowPhysicalColumns: true,
      geomWkt5181,
      geomClear: params.geom === null,
    });
    if (!updated.success && updated.error !== '변경할 항목이 없습니다.') {
      return { success: false, error: updated.error ?? '수정에 실패했습니다.' };
    }
    const row = await fetchUnifiedRowById(existing.ogcFid);
    return row ? { success: true, row } : { success: false, error: '수정 후 조회에 실패했습니다.' };
  } catch (e) {
    const msg = e instanceof Error ? e.message : '저장에 실패했습니다.';
    const cause =
      e && typeof e === 'object' && 'cause' in e
        ? (e as { cause?: { message?: string } }).cause?.message
        : undefined;
    return { success: false, error: cause || msg };
  }
}

/**
 * 도로망도 저장 — 종류·개설여부에 맞는 layer.rdl_* 테이블에 INSERT/UPDATE
 */
export async function saveRoadNetworkRow(
  params: SaveRoadNetworkInput
): Promise<{ success: boolean; row?: RoadNetworkRow; error?: string }> {
  const unifiedTable = await resolveUnifiedTableName();
  if (unifiedTable) return saveUnifiedRoadNetworkRow(unifiedTable, params);
  const roadType = (String(params.roadType ?? '군도').trim() || '군도') as RoadNetworkType;
  const openStatus = (String(params.openStatus ?? '개설').trim() || '개설') as RoadNetworkOpenStatus;
  const roadName = String(params.roadName ?? '').trim();
  if (roadType !== '입체교차로' && !roadName) {
    return { success: false, error: '도로명을 입력하세요.' };
  }

  const target = resolveTargetSource(
    roadType,
    openStatus,
    parseStoredId(String(params.id ?? ''))?.table
  );
  if (!target) return { success: false, error: '저장할 도로종류 테이블을 찾지 못했습니다.' };

  const tableName = await resolveLayerTableName(target.table);
  if (!tableName) return { success: false, error: `테이블이 없습니다: ${target.table}` };
  const typeMap = await getColumnTypeMap(tableName);
  const id = String(params.id ?? '').trim();
  const parsed = parseStoredId(id);
  const moveInsert = Boolean(parsed && parsed.table !== target.table);
  const isNew = !parsed || moveInsert || isClientOnlyId(id);
  const built = buildAttrSqlValues(target.table, typeMap, {
    roadName,
    roadNo: String(params.roadNo ?? '').trim(),
    roadType,
    dept: String(params.dept ?? '').trim(),
    lengthAttr: String(params.lengthAttr ?? '').trim(),
    defense: String(params.defense ?? '').trim(),
    sinuosity: String(params.sinuosity ?? '').trim(),
    detailReason: String(params.detailReason ?? '').trim(),
    address: String(params.address ?? '').trim(),
    isNew,
  });
  if (!built.ok) return { success: false, error: built.error };

  let geom = params.geom ?? null;
  const attrValues = attrSqlValuesToRecord(built.values);

  try {
    if (parsed && parsed.table !== target.table) {
      if (!geom) {
        geom = await readGeomGeoJson4326(parsed.table, parsed.ogcFid);
      }
      const oldTbl = await resolveLayerTableName(parsed.table);
      if (oldTbl) {
        const deleted = await deleteTableRowByKey({
          table: parsed.table,
          schema: 'layer',
          keyField: 'ogc_fid',
          keyValue: parsed.ogcFid,
        });
        if (!deleted.success) {
          return { success: false, error: deleted.error ?? '기존 행 삭제에 실패했습니다.' };
        }
      }
    }

    const geomWkt5181 = await geomToWkt5181(geom);
    const geomClear = params.geom === null;

    if (isNew) {
      if (Object.keys(attrValues).length === 0 && !geomWkt5181) {
        return { success: false, error: '저장할 도형 또는 속성이 없습니다.' };
      }
      const inserted = await insertTableRow({
        table: target.table,
        schema: 'layer',
        keyField: 'ogc_fid',
        values: attrValues,
        allowPhysicalColumns: true,
        geomWkt5181,
      });
      if (!inserted.success) {
        return { success: false, error: inserted.error ?? '등록에 실패했습니다.' };
      }
      const ogcFid = Number(inserted.keyValue);
      if (!Number.isFinite(ogcFid)) {
        return { success: false, error: '등록 후 식별자를 확인하지 못했습니다.' };
      }
      const row = await fetchOneRowById(`${target.table}:${ogcFid}`);
      if (!row) return { success: false, error: '등록 후 조회에 실패했습니다.' };
      return { success: true, row };
    }

    const updated = await updateTableRowByKey({
      table: target.table,
      schema: 'layer',
      keyField: 'ogc_fid',
      keyValue: parsed.ogcFid,
      changes: attrValues,
      allowPhysicalColumns: true,
      geomWkt5181,
      geomClear,
    });
    if (!updated.success) {
      if (updated.error === '변경할 항목이 없습니다.') {
        const row = await fetchOneRowById(id);
        return row ? { success: true, row } : { success: false, error: '수정할 행이 없습니다.' };
      }
      return { success: false, error: updated.error ?? '수정에 실패했습니다.' };
    }
    const row = await fetchOneRowById(`${target.table}:${parsed.ogcFid}`);
    if (!row) return { success: false, error: '수정 후 조회에 실패했습니다.' };
    return { success: true, row };
  } catch (e) {
    const msg = e instanceof Error ? e.message : '저장에 실패했습니다.';
    const cause =
      e && typeof e === 'object' && 'cause' in e
        ? (e as { cause?: { message?: string } }).cause?.message
        : undefined;
    return { success: false, error: cause || msg };
  }
}

/** 군도·농어촌 기점·종점 — 도로망도 «시종점» 토글 마커 */
export type RoadNetworkEndpointMarkerItem = {
  id: string;
  kind: 'start' | 'end';
  lon: number;
  lat: number;
};

const ENDPOINT_POINT_SOURCES: readonly {
  table: string;
  kind: 'start' | 'end';
}[] = [
  { table: 'rdl_startpoint_ps', kind: 'start' },
  { table: 'rdl_endpoint_ps', kind: 'end' },
  { table: 'rdl_perch_startpoint_ps', kind: 'start' },
  { table: 'rdl_perch_endpoint_ps', kind: 'end' },
];

/**
 * 도로망도 기점·종점 점 레이어 좌표(4326) 목록
 */
export async function listRoadNetworkEndpointMarkers(): Promise<{
  markers: RoadNetworkEndpointMarkerItem[];
}> {
  const markers: RoadNetworkEndpointMarkerItem[] = [];
  for (const src of ENDPOINT_POINT_SOURCES) {
    const tableName = await resolveLayerTableName(src.table);
    if (!tableName) continue;
    const tableLit = esc(src.table);
    try {
      const res = await db.execute(
        sql.raw(
          `SELECT
             '${tableLit}' || ':' || t.ogc_fid::text AS id,
             ST_X(ST_Transform(ST_Centroid(t.geom), 4326))::float8 AS lon,
             ST_Y(ST_Transform(ST_Centroid(t.geom), 4326))::float8 AS lat
           FROM layer."${tableName.replace(/"/g, '""')}" t
           WHERE t.geom IS NOT NULL`
        )
      );
      for (const row of res.rows ?? []) {
        const r = row as { id?: string; lon?: number; lat?: number };
        const lon = Number(r.lon);
        const lat = Number(r.lat);
        const id = String(r.id ?? '').trim();
        if (!id || !Number.isFinite(lon) || !Number.isFinite(lat)) continue;
        markers.push({ id, kind: src.kind, lon, lat });
      }
    } catch {
      // 테이블·geom 없으면 해당 소스만 건너뜀
    }
  }
  return { markers };
}

/**
 * 도로망도 1건 삭제 (layer.rdl_* ogc_fid)
 */
export async function deleteRoadNetworkRow(params: {
  id?: string;
}): Promise<{ success: boolean; error?: string }> {
  const id = String(params.id ?? '').trim();
  if (isClientOnlyId(id) && !parseStoredId(id)) {
    return { success: true };
  }
  const parsed = parseStoredId(id);
  if (!parsed) return { success: false, error: '삭제할 식별자가 올바르지 않습니다.' };
  if (parsed.table !== ROAD_NETWORK_UNIFIED_LS && !SOURCES.some((s) => s.table === parsed.table)) {
    return { success: false, error: '삭제할 수 없는 테이블입니다.' };
  }
  const tableName = await resolveLayerTableName(parsed.table);
  if (!tableName) return { success: false, error: '테이블이 없습니다.' };
  return deleteTableRowByKey({
    table: parsed.table,
    schema: 'layer',
    keyField: 'ogc_fid',
    keyValue: parsed.ogcFid,
  });
}
