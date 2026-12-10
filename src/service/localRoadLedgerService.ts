/**
 * 영덕 로컬 도로대장 — layer.p_mroad + p_* 시설
 */
import { db } from '@/database/db';
import { sql } from 'drizzle-orm';
import {
  getAllLocalRoadLedgerFacilityLayerIds,
  getLocalRoadLedgerTableKor,
  LOCAL_ROAD_LEDGER_FACILITY_GROUPS,
  LOCAL_ROAD_LEDGER_FACILITY_LAYERS,
  LOCAL_ROAD_LEDGER_SUMMARY_LAYER_ID,
  type LocalRoadLedgerFacilityGroupKey,
} from '@/app/(pages)/map/_mapContents/road/localRoadLedger/localRoadLedgerConfig';
import { normalizeLocalRoadLedgerRouteToken } from '@/app/(pages)/map/_mapContents/road/localRoadLedger/localRoadLedgerFormat';
import { LOCAL_ROAD_LEDGER_SUMMARY_STYLE_CSS } from '@/app/(pages)/map/_mapContents/road/localRoadLedger/localRoadLedgerSummaryStyleCss';
import {
  applyDefaultStyleToLayer,
  createOrUpdateGeoServerLayer,
  deleteGeoServerStyle,
  getGeoServerLayerList,
  getGeoServerStyleList,
  putGeoServerCssStyle,
  setLayerDefaultStyle,
} from '@/service/devTestService';

const FACILITY_COUNT_CONCURRENCY = 3;
const FACILITY_GROUP_KEYS = new Set<string>(LOCAL_ROAD_LEDGER_FACILITY_GROUPS);
/** geometry_columns / ST_SRID=0 인 영덕 p_* 좌표 — 프로젝트 관례 EPSG:5181 */
const LOCAL_ROAD_LEDGER_FALLBACK_SRID = 5181;

function esc(value: string): string {
  return value.replace(/'/g, "''");
}

async function mapLimit<T, R>(
  items: T[],
  limit: number,
  fn: (item: T) => Promise<R>
): Promise<R[]> {
  if (items.length === 0) return [];
  const results: R[] = new Array(items.length);
  let next = 0;
  const n = Math.min(Math.max(1, limit), items.length);
  await Promise.all(
    Array.from({ length: n }, async () => {
      for (;;) {
        const i = next++;
        if (i >= items.length) return;
        results[i] = await fn(items[i]!);
      }
    })
  );
  return results;
}

async function resolveLayerTableName(wantedLower: string): Promise<string> {
  const res = await db.execute(
    sql.raw(
      `SELECT table_name
       FROM information_schema.tables
       WHERE table_schema = 'layer' AND lower(table_name) = '${esc(wantedLower)}'
       LIMIT 1`
    )
  );
  const row = res.rows?.[0] as { table_name?: string } | undefined;
  return String(row?.table_name ?? wantedLower);
}

/** SRID 0이면 5181로 간주한 뒤 목표 좌표계로 변환 */
function geomAsSridSql(geomExpr: string, toSrid: number): string {
  return `ST_Transform(
    ST_SetSRID(
      ${geomExpr},
      COALESCE(NULLIF(ST_SRID(${geomExpr}), 0), ${LOCAL_ROAD_LEDGER_FALLBACK_SRID})
    ),
    ${toSrid}
  )`;
}

/**
 * layer 테이블 1건 — 전 컬럼 + geom WGS84 GeoJSON.
 * p_* 는 SRID 메타 0인 경우가 많아 SetSRID(5181) 후 Transform.
 */
async function getLocalRoadLedgerRowByGid(params: {
  table: string;
  gid: number | string;
}): Promise<{ row: Record<string, unknown> | null }> {
  const tableLower = String(params.table ?? '').trim().toLowerCase();
  const gid = Math.floor(Number(params.gid));
  if (!tableLower || !Number.isFinite(gid) || gid <= 0) return { row: null };

  const physical = await resolveLayerTableName(tableLower);
  const safeTbl = physical.replace(/"/g, '""');

  const colRes = await db.execute(
    sql.raw(
      `SELECT column_name AS name
       FROM information_schema.columns
       WHERE table_schema = 'layer' AND table_name = '${esc(physical)}'
       ORDER BY ordinal_position`
    )
  );
  const columns = (colRes.rows as { name?: string }[])
    .map((r) => String(r?.name ?? '').trim())
    .filter(Boolean);
  if (columns.length === 0) return { row: null };

  const geomCol =
    columns.find((c) => c.toLowerCase() === 'geom') ??
    columns.find((c) => /geom|shape/i.test(c)) ??
    null;

  const selectList = columns
    .map((c) => {
      const safe = c.replace(/"/g, '""');
      if (geomCol && c === geomCol) {
        return `ST_AsGeoJSON(${geomAsSridSql(`"${safe}"`, 4326)})::json AS "${safe}"`;
      }
      return `"${safe}"`;
    })
    .join(', ');

  try {
    const dataRes = await db.execute(
      sql.raw(
        `SELECT ${selectList}
         FROM layer."${safeTbl}"
         WHERE gid = ${gid}
         LIMIT 1`
      )
    );
    const raw = dataRes.rows?.[0] as Record<string, unknown> | undefined;
    return { row: raw ?? null };
  } catch {
    return { row: null };
  }
}

/** SQL: 선행 0 무시 비교용 표현식 */
function routeTokenNormSql(col: string): string {
  return `CASE
    WHEN TRIM(BOTH FROM COALESCE(${col}::text, '')) ~ '^[0-9]+$'
    THEN (TRIM(BOTH FROM ${col}::text))::bigint::text
    ELSE TRIM(BOTH FROM COALESCE(${col}::text, ''))
  END`;
}

function buildLocalRoadLedgerKeywordClause(keyword: string): string {
  const k = String(keyword ?? '').trim();
  if (!k) return '';

  const hoseonNums = [...k.matchAll(/(\d+)\s*호선/gi)].map((m) => String(parseInt(m[1]!, 10)));
  const guganNums = [...k.matchAll(/(\d+)\s*구간/gi)].map((m) => String(parseInt(m[1]!, 10)));
  const rest = k
    .replace(/\d+\s*호선/gi, ' ')
    .replace(/\d+\s*구간/gi, ' ')
    .replace(/호선/gi, ' ')
    .replace(/구간/gi, ' ')
    .trim();
  const freeTokens = rest ? rest.split(/\s+/).filter(Boolean) : [];
  const andParts: string[] = [];

  for (const n of hoseonNums) {
    andParts.push(`(${routeTokenNormSql('r_no')} = '${esc(n)}')`);
  }
  for (const n of guganNums) {
    andParts.push(`(${routeTokenNormSql('g_no')} = '${esc(n)}')`);
  }

  for (const t of freeTokens) {
    const e = esc(t);
    const ors = [
      `COALESCE(ftr_no::text, '') ILIKE '%${e}%'`,
      `COALESCE(r_no::text, '') ILIKE '%${e}%'`,
      `COALESCE(g_no::text, '') ILIKE '%${e}%'`,
      `COALESCE(r_type::text, '') ILIKE '%${e}%'`,
      `COALESCE(s_point::text, '') ILIKE '%${e}%'`,
      `COALESCE(e_point::text, '') ILIKE '%${e}%'`,
      `COALESCE(impopass::text, '') ILIKE '%${e}%'`,
      `COALESCE(dsg_day::text, '') ILIKE '%${e}%'`,
      `COALESCE(mroad_len::text, '') ILIKE '%${e}%'`,
    ];
    if (/^\d+$/.test(t)) {
      const nn = String(parseInt(t, 10));
      ors.push(`(${routeTokenNormSql('r_no')} = '${esc(nn)}')`);
      ors.push(`(${routeTokenNormSql('g_no')} = '${esc(nn)}')`);
    }
    andParts.push(`(${ors.join(' OR ')})`);
  }

  if (andParts.length === 0) {
    const e = esc(k);
    return ` AND (
        COALESCE(ftr_no::text, '') ILIKE '%${e}%'
        OR COALESCE(r_no::text, '') ILIKE '%${e}%'
        OR COALESCE(g_no::text, '') ILIKE '%${e}%'
        OR COALESCE(s_point::text, '') ILIKE '%${e}%'
        OR COALESCE(e_point::text, '') ILIKE '%${e}%'
        OR COALESCE(impopass::text, '') ILIKE '%${e}%'
      )`;
  }
  return ` AND (${andParts.join(' AND ')})`;
}

function parseShowSectSuffix(v: unknown): boolean {
  if (v === true) return true;
  if (v === false) return false;
  if (v === 't' || v === 'true') return true;
  if (v === 'f' || v === 'false') return false;
  return true;
}

export type LocalRoadLedgerListRow = {
  gid: number;
  ftrNo: string;
  rType: string;
  rNo: string;
  gNo: string;
  dsgDay: string;
  mroadLen: string;
  sPoint: string;
  ePoint: string;
  impopass: string;
  showSectSuffix: boolean;
};

/**
 * WMS용: p_* geom SRID 0 → 5181 보정 후 GeoServer 미발행 레이어·스타일 확보.
 * 총괄(p_mroad)은 동기, 시설 레이어는 백그라운드.
 */
export async function ensureLocalRoadLedgerWmsLayers(): Promise<{
  success: boolean;
  layerCreated?: string[];
  styleCreated?: string[];
  error?: string;
}> {
  const layerCreated: string[] = [];
  const styleCreated: string[] = [];
  try {
    await ensureLocalRoadLedgerGeomSrids();

    const listRes = await getGeoServerLayerList();
    const layerNames = new Set(
      (listRes.layers ?? []).map((n) => String(n).toLowerCase()).filter(Boolean)
    );
    const styleList = await getGeoServerStyleList();
    const styleNames = new Set(
      (styleList.styles ?? []).map((s) => String(s?.name ?? '').toLowerCase()).filter(Boolean)
    );

    const ensureOne = async (layerName: string) => {
      const id = layerName.trim().toLowerCase();
      if (!id) return;
      if (!(await tableExists(id))) return;

      if (!layerNames.has(id)) {
        const layerRes = await createOrUpdateGeoServerLayer({ layerName: id });
        if (!layerRes.success) {
          throw new Error(layerRes.error ?? `GeoServer 레이어 생성 실패: ${id}`);
        }
        layerCreated.push(id);
        layerNames.add(id);
      }

      if (!styleNames.has(id)) {
        const styleRes = await applyDefaultStyleToLayer({ layerName: id });
        if (!styleRes.success) {
          throw new Error(styleRes.error ?? `GeoServer 스타일 생성 실패: ${id}`);
        }
        styleCreated.push(id);
        styleNames.add(id);
      } else if (layerCreated.includes(id)) {
        await setLayerDefaultStyle({ layerName: id, styleName: id });
      }
    };

    await ensureOne(LOCAL_ROAD_LEDGER_SUMMARY_LAYER_ID);
    const summaryStyle = await applyLocalRoadLedgerSummaryStyle();
    if (!summaryStyle.success) {
      return {
        success: false,
        layerCreated,
        styleCreated,
        error: summaryStyle.error ?? '총괄 스타일 적용 실패',
      };
    }
    if (summaryStyle.created) styleCreated.push(LOCAL_ROAD_LEDGER_SUMMARY_LAYER_ID);

    const facilities = getAllLocalRoadLedgerFacilityLayerIds().filter(
      (id) => id !== LOCAL_ROAD_LEDGER_SUMMARY_LAYER_ID
    );
    void (async () => {
      for (const id of facilities) {
        try {
          await ensureOne(id);
        } catch (e) {
          console.warn('[localRoadLedger] facility WMS ensure fail', id, e);
        }
      }
    })();

    return { success: true, layerCreated, styleCreated };
  } catch (e: unknown) {
    return {
      success: false,
      layerCreated,
      styleCreated,
      error: e instanceof Error ? e.message : String(e),
    };
  }
}

/**
 * 총괄 레이어에 기존 도로대장(a0020000)과 같은 CSS(이중선·시점/종점·등급색)를 올림.
 * 기본 SLD가 있으면 떼고 삭제한 뒤 CSS로 재생성.
 */
export async function applyLocalRoadLedgerSummaryStyle(): Promise<{
  success: boolean;
  created?: boolean;
  error?: string;
}> {
  const layerName = LOCAL_ROAD_LEDGER_SUMMARY_LAYER_ID;
  try {
    const detach = await setLayerDefaultStyle({ layerName, styleName: 'line' });
    if (!detach.success) {
      // builtin line 없을 수 있음 — point/polygon 순으로 재시도
      const alt = await setLayerDefaultStyle({ layerName, styleName: 'generic' });
      if (!alt.success) {
        await setLayerDefaultStyle({ layerName, styleName: 'polygon' });
      }
    }

    const del = await deleteGeoServerStyle({ name: layerName });
    if (!del.success && !/없습니다|not found|404/i.test(String(del.error ?? ''))) {
      // 삭제 실패해도 CSS PUT 시도 (이미 CSS면 덮어쓰기)
    }

    const put = await putGeoServerCssStyle({
      name: layerName,
      cssBody: LOCAL_ROAD_LEDGER_SUMMARY_STYLE_CSS,
    });
    if (!put.success) {
      return { success: false, error: put.error ?? '총괄 CSS 업로드 실패' };
    }

    const link = await setLayerDefaultStyle({ layerName, styleName: layerName });
    if (!link.success) {
      return { success: false, error: link.error ?? '총괄 스타일 연결 실패', created: put.created };
    }
    return { success: true, created: put.created === true };
  } catch (e: unknown) {
    return { success: false, error: e instanceof Error ? e.message : String(e) };
  }
}

/** SRID 메타·도형이 0인 p_* 를 5181로 맞춤 (좌표값은 이미 5181 계열) */
async function ensureLocalRoadLedgerGeomSrids(): Promise<void> {
  if (sridFixOnce) return sridFixOnce;
  sridFixOnce = (async () => {
    const ids = [
      LOCAL_ROAD_LEDGER_SUMMARY_LAYER_ID,
      ...getAllLocalRoadLedgerFacilityLayerIds(),
    ];
    for (const raw of [...new Set(ids)]) {
      const physical = await resolveLayerTableName(raw);
      if (!(await tableExists(physical))) continue;
      const safe = physical.replace(/'/g, "''");
      try {
        const meta = await db.execute(
          sql.raw(
            `SELECT srid::int AS srid
             FROM geometry_columns
             WHERE f_table_schema = 'layer'
               AND lower(f_table_name) = lower('${safe}')
               AND lower(f_geometry_column) = 'geom'
             LIMIT 1`
          )
        );
        const srid = Number((meta.rows?.[0] as { srid?: number } | undefined)?.srid ?? 0);
        if (srid === LOCAL_ROAD_LEDGER_FALLBACK_SRID) continue;
        await db.execute(
          sql.raw(
            `SELECT UpdateGeometrySRID('layer', '${safe}', 'geom', ${LOCAL_ROAD_LEDGER_FALLBACK_SRID})`
          )
        );
      } catch (e) {
        console.warn('[localRoadLedger] UpdateGeometrySRID fail', physical, e);
      }
    }
  })().catch((e) => {
    sridFixOnce = null;
    throw e;
  });
  return sridFixOnce;
}

let sridFixOnce: Promise<void> | null = null;
let wmsEnsureOnce: Promise<void> | null = null;

function ensureLocalRoadLedgerWmsLayersOnce(): Promise<void> {
  if (!wmsEnsureOnce) {
    wmsEnsureOnce = ensureLocalRoadLedgerWmsLayers()
      .then((res) => {
        if (!res.success) wmsEnsureOnce = null;
      })
      .catch(() => {
        wmsEnsureOnce = null;
      });
  }
  return wmsEnsureOnce;
}

export async function getLocalRoadLedgerList(params?: {
  keyword?: string;
}): Promise<{ rows: LocalRoadLedgerListRow[]; error?: string }> {
  const keyword = String(params?.keyword ?? '').trim();
  try {
    /** 목록 SQL은 WMS 발행과 무관 — 발행은 백그라운드로 두고 조회가 막히지 않게 함 */
    void ensureLocalRoadLedgerWmsLayersOnce();
    const tableName = await resolveLayerTableName(LOCAL_ROAD_LEDGER_SUMMARY_LAYER_ID);
    const safeTbl = tableName.replace(/"/g, '""');
    const kwClause = keyword ? buildLocalRoadLedgerKeywordClause(keyword) : '';

    const res = await db.execute(
      sql.raw(
        `WITH route_meta AS (
           SELECT
             ${routeTokenNormSql('t.r_no')} AS gk_no,
             BOOL_OR(
               TRIM(BOTH FROM COALESCE(t.g_no::text, '')) <> ''
               AND TRIM(BOTH FROM COALESCE(t.g_no::text, '')) !~ '^[0-9]+$'
             ) AS has_nonnumeric_sect,
             COUNT(DISTINCT CASE
               WHEN TRIM(BOTH FROM COALESCE(t.g_no::text, '')) ~ '^[0-9]+$'
               THEN (TRIM(BOTH FROM t.g_no::text))::bigint
               ELSE NULL
             END) AS dist_numeric_sect_count,
             MAX(CASE
               WHEN TRIM(BOTH FROM COALESCE(t.g_no::text, '')) ~ '^[0-9]+$'
               THEN (TRIM(BOTH FROM t.g_no::text))::bigint
               ELSE NULL
             END) AS max_numeric_sect,
             MIN(CASE
               WHEN TRIM(BOTH FROM COALESCE(t.g_no::text, '')) ~ '^[0-9]+$'
               THEN (TRIM(BOTH FROM t.g_no::text))::bigint
               ELSE NULL
             END) AS min_numeric_sect
           FROM layer."${safeTbl}" t
           GROUP BY 1
         )
         SELECT
           t.gid AS "gid",
           COALESCE(t.ftr_no::text, '') AS "ftrNo",
           COALESCE(t.r_type::text, '') AS "rType",
           COALESCE(t.r_no::text, '') AS "rNo",
           COALESCE(t.g_no::text, '') AS "gNo",
           COALESCE(NULLIF(trim(both from t.dsg_day::text), ''), '') AS "dsgDay",
           COALESCE(NULLIF(trim(both from t.mroad_len::text), ''), '') AS "mroadLen",
           COALESCE(t.s_point::text, '') AS "sPoint",
           COALESCE(t.e_point::text, '') AS "ePoint",
           COALESCE(t.impopass::text, '') AS "impopass",
           CASE
             WHEN m.has_nonnumeric_sect THEN TRUE
             WHEN COALESCE(m.dist_numeric_sect_count, 0) > 1 THEN TRUE
             WHEN COALESCE(m.dist_numeric_sect_count, 0) = 1
               AND m.max_numeric_sect = 1
               AND m.min_numeric_sect = 1
             THEN FALSE
             ELSE TRUE
           END AS "showSectSuffix"
         FROM layer."${safeTbl}" t
         INNER JOIN route_meta m
           ON m.gk_no = ${routeTokenNormSql('t.r_no')}
         WHERE 1=1 ${kwClause}
         ORDER BY ${routeTokenNormSql('t.r_no')}::bigint NULLS LAST,
                  ${routeTokenNormSql('t.g_no')}::bigint NULLS LAST,
                  t.gid
         LIMIT 5000`
      )
    );

    const rows = (res.rows ?? []).map((r) => {
      const row = r as Record<string, unknown>;
      return {
        gid: Number(row.gid ?? 0) || 0,
        ftrNo: String(row.ftrNo ?? '').trim(),
        rType: String(row.rType ?? '').trim(),
        rNo: String(row.rNo ?? '').trim(),
        gNo: String(row.gNo ?? '').trim(),
        dsgDay: String(row.dsgDay ?? '').trim(),
        mroadLen: String(row.mroadLen ?? '').trim(),
        sPoint: String(row.sPoint ?? '').trim(),
        ePoint: String(row.ePoint ?? '').trim(),
        impopass: String(row.impopass ?? '').trim(),
        showSectSuffix: parseShowSectSuffix(row.showSectSuffix),
      };
    });
    return { rows };
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    return { rows: [], error: msg };
  }
}

export async function getLocalRoadLedgerLayerExtent(): Promise<{
  extent3857: [number, number, number, number] | null;
}> {
  const tableName = await resolveLayerTableName(LOCAL_ROAD_LEDGER_SUMMARY_LAYER_ID);
  const safeTbl = tableName.replace(/"/g, '""');
  try {
    const res = await db.execute(
      sql.raw(
        `SELECT
           ST_XMin(ext)::float8 AS xmin,
           ST_YMin(ext)::float8 AS ymin,
           ST_XMax(ext)::float8 AS xmax,
           ST_YMax(ext)::float8 AS ymax
         FROM (
           SELECT ST_Extent(${geomAsSridSql('geom', 3857)})::box2d AS ext
           FROM layer."${safeTbl}"
           WHERE geom IS NOT NULL
         ) s
         WHERE ext IS NOT NULL`
      )
    );
    const row = res.rows?.[0] as
      | { xmin?: number | string; ymin?: number | string; xmax?: number | string; ymax?: number | string }
      | undefined;
    const xmin = Number(row?.xmin);
    const ymin = Number(row?.ymin);
    const xmax = Number(row?.xmax);
    const ymax = Number(row?.ymax);
    if (![xmin, ymin, xmax, ymax].every((v) => Number.isFinite(v))) {
      return { extent3857: null };
    }
    return { extent3857: [xmin, ymin, xmax, ymax] };
  } catch {
    return { extent3857: null };
  }
}

export async function getLocalRoadLedgerFeatureByGid(params: {
  gid: number | string;
}): Promise<{ row: Record<string, unknown> | null }> {
  const tableName = await resolveLayerTableName(LOCAL_ROAD_LEDGER_SUMMARY_LAYER_ID);
  return getLocalRoadLedgerRowByGid({ table: tableName, gid: params.gid });
}

export async function getLocalRoadLedgerFacilityFeatureByGid(params: {
  tableName: string;
  gid: number | string;
}): Promise<{ row: Record<string, unknown> | null; tableKorName: string }> {
  const tn = String(params.tableName ?? '').trim().toLowerCase();
  if (!tn) return { row: null, tableKorName: '' };
  const allowed = new Set(getAllLocalRoadLedgerFacilityLayerIds());
  if (!allowed.has(tn)) return { row: null, tableKorName: '' };
  const { row } = await getLocalRoadLedgerRowByGid({ table: tn, gid: params.gid });
  return { row, tableKorName: getLocalRoadLedgerTableKor(tn) };
}

/**
 * 시설 행의 r_no/g_no로 총괄 노선 1건 (지도에서 시설만 골랐을 때 상세 오픈용)
 */
export async function getLocalRoadLedgerMasterRowForFacilityRoute(params: {
  rNo?: string;
  gNo?: string;
}): Promise<{ row: Record<string, unknown> | null }> {
  const rNo = normalizeLocalRoadLedgerRouteToken(params?.rNo);
  const gNo = normalizeLocalRoadLedgerRouteToken(params?.gNo);
  if (!rNo || !gNo) return { row: null };
  const tableName = await resolveLayerTableName(LOCAL_ROAD_LEDGER_SUMMARY_LAYER_ID);
  const safeTbl = tableName.replace(/"/g, '""');
  const res = await db.execute(
    sql.raw(
      `SELECT gid
       FROM layer."${safeTbl}"
       WHERE ${routeTokenNormSql('r_no')} = '${esc(rNo)}'
         AND ${routeTokenNormSql('g_no')} = '${esc(gNo)}'
       ORDER BY gid
       LIMIT 1`
    )
  );
  const gid = Number((res.rows?.[0] as { gid?: number } | undefined)?.gid ?? 0);
  if (!Number.isFinite(gid) || gid <= 0) return { row: null };
  return getLocalRoadLedgerFeatureByGid({ gid });
}

function buildFacilityJoinSql(rNo: string, gNo: string): string | null {
  const rn = normalizeLocalRoadLedgerRouteToken(rNo);
  const gn = normalizeLocalRoadLedgerRouteToken(gNo);
  if (!rn || !gn) return null;
  return `(${routeTokenNormSql('"r_no"')} = '${esc(rn)}' AND ${routeTokenNormSql('"g_no"')} = '${esc(gn)}')`;
}

function omitGeomFromRows(rows: Record<string, unknown>[]): Record<string, unknown>[] {
  return rows.map((row) => {
    const o: Record<string, unknown> = { ...row };
    for (const k of Object.keys(o)) {
      if (k.toLowerCase() === 'geom') delete o[k];
    }
    return o;
  });
}

export type LocalRoadLedgerFacilityTableBlock = {
  tableName: string;
  title: string;
  rows: Record<string, unknown>[];
  total: number;
  error?: string;
};

export type LocalRoadLedgerFacilitySection = {
  groupKey: LocalRoadLedgerFacilityGroupKey;
  tables: LocalRoadLedgerFacilityTableBlock[];
};

async function tableExists(tableLower: string): Promise<boolean> {
  const res = await db.execute(
    sql.raw(
      `SELECT 1
       FROM information_schema.tables
       WHERE table_schema = 'layer' AND lower(table_name) = '${esc(tableLower)}'
       LIMIT 1`
    )
  );
  return (res.rows?.length ?? 0) > 0;
}

async function createFacilityFetcher(rNo: string, gNo: string): Promise<{
  fetchCount: (tableName: string) => Promise<{ total: number; error?: string }>;
  fetchRows: (
    tableName: string
  ) => Promise<{ rows: Record<string, unknown>[]; total: number; error?: string }>;
}> {
  const joinSql = buildFacilityJoinSql(rNo, gNo);
  if (!joinSql) throw new Error('노선번호·구간번호가 필요합니다.');

  const countCache = new Map<string, { total: number; error?: string }>();
  const rowCache = new Map<string, { rows: Record<string, unknown>[]; total: number; error?: string }>();

  async function fetchCount(tableName: string): Promise<{ total: number; error?: string }> {
    const tn = tableName.trim().toLowerCase();
    if (countCache.has(tn)) return countCache.get(tn)!;
    const rowHit = rowCache.get(tn);
    if (rowHit) {
      return { total: rowHit.total, ...(rowHit.error ? { error: rowHit.error } : {}) };
    }
    if (!(await tableExists(tn))) {
      const out = { total: 0 };
      countCache.set(tn, out);
      return out;
    }
    const physical = await resolveLayerTableName(tn);
    const safe = physical.replace(/"/g, '""');
    try {
      const res = await db.execute(
        sql.raw(`SELECT COUNT(*)::int AS total FROM layer."${safe}" WHERE ${joinSql}`)
      );
      const total = Number((res.rows?.[0] as { total?: number } | undefined)?.total ?? 0);
      const out = { total: Number.isFinite(total) ? total : 0 };
      countCache.set(tn, out);
      return out;
    } catch (e: unknown) {
      const out = { total: 0, error: e instanceof Error ? e.message : String(e) };
      countCache.set(tn, out);
      return out;
    }
  }

  async function fetchRows(
    tableName: string
  ): Promise<{ rows: Record<string, unknown>[]; total: number; error?: string }> {
    const tn = tableName.trim().toLowerCase();
    const hit = rowCache.get(tn);
    if (hit) return hit;
    if (!(await tableExists(tn))) {
      const out = { rows: [], total: 0 };
      rowCache.set(tn, out);
      return out;
    }
    const physical = await resolveLayerTableName(tn);
    const safe = physical.replace(/"/g, '""');
    try {
      const res = await db.execute(
        sql.raw(
          `SELECT * FROM layer."${safe}"
           WHERE ${joinSql}
           ORDER BY gid
           LIMIT 500`
        )
      );
      const rows = omitGeomFromRows((res.rows ?? []) as Record<string, unknown>[]);
      const countRes = await fetchCount(tn);
      const out = {
        rows,
        total: countRes.total || rows.length,
        ...(countRes.error ? { error: countRes.error } : {}),
      };
      rowCache.set(tn, out);
      return out;
    } catch (e: unknown) {
      const out = { rows: [], total: 0, error: e instanceof Error ? e.message : String(e) };
      rowCache.set(tn, out);
      return out;
    }
  }

  return { fetchCount, fetchRows };
}

export async function getLocalRoadLedgerFacilityFilteredLists(params: {
  rNo?: string;
  gNo?: string;
  activeFacilityGroups?: string[];
}): Promise<{ sections: LocalRoadLedgerFacilitySection[]; error?: string }> {
  const rNo = String(params?.rNo ?? '').trim();
  const gNo = String(params?.gNo ?? '').trim();
  const rawGroups = Array.isArray(params?.activeFacilityGroups) ? params.activeFacilityGroups : [];
  const activeFacilityGroups = rawGroups.filter((g) => FACILITY_GROUP_KEYS.has(String(g)));

  if (activeFacilityGroups.length === 0) return { sections: [] };
  if (!normalizeLocalRoadLedgerRouteToken(rNo) || !normalizeLocalRoadLedgerRouteToken(gNo)) {
    return { sections: [], error: '노선번호·구간번호가 필요합니다.' };
  }

  let fetchRows: (
    tableName: string
  ) => Promise<{ rows: Record<string, unknown>[]; total: number; error?: string }>;
  try {
    const created = await createFacilityFetcher(rNo, gNo);
    fetchRows = created.fetchRows;
  } catch (e: unknown) {
    return { sections: [], error: e instanceof Error ? e.message : String(e) };
  }

  const sections: LocalRoadLedgerFacilitySection[] = [];
  for (const groupKey of activeFacilityGroups as LocalRoadLedgerFacilityGroupKey[]) {
    const layerNames = LOCAL_ROAD_LEDGER_FACILITY_LAYERS[groupKey] ?? [];
    const tables = (
      await Promise.all(
        layerNames.map(async (tableName) => {
          const tn = String(tableName ?? '').trim().toLowerCase();
          if (!tn) return null;
          const { rows, total, error } = await fetchRows(tn);
          return {
            tableName: tn,
            title: getLocalRoadLedgerTableKor(tn),
            rows,
            total,
            ...(error ? { error } : {}),
          } satisfies LocalRoadLedgerFacilityTableBlock;
        })
      )
    )
      .filter((t): t is LocalRoadLedgerFacilityTableBlock => t != null)
      .filter((t) => (t.total ?? 0) > 0 || Boolean(t.error));

    if (tables.length > 0) sections.push({ groupKey, tables });
  }
  return { sections };
}

export async function getLocalRoadLedgerFacilityGroupDataCounts(params: {
  rNo?: string;
  gNo?: string;
}): Promise<{ counts: Partial<Record<LocalRoadLedgerFacilityGroupKey, number>>; error?: string }> {
  const rNo = String(params?.rNo ?? '').trim();
  const gNo = String(params?.gNo ?? '').trim();
  if (!normalizeLocalRoadLedgerRouteToken(rNo) || !normalizeLocalRoadLedgerRouteToken(gNo)) {
    return { counts: {} };
  }

  try {
    const { fetchCount } = await createFacilityFetcher(rNo, gNo);
    const counts: Partial<Record<LocalRoadLedgerFacilityGroupKey, number>> = {};
    for (const groupKey of LOCAL_ROAD_LEDGER_FACILITY_GROUPS) counts[groupKey] = 0;

    const jobs: { groupKey: LocalRoadLedgerFacilityGroupKey; tn: string }[] = [];
    for (const groupKey of LOCAL_ROAD_LEDGER_FACILITY_GROUPS) {
      for (const raw of LOCAL_ROAD_LEDGER_FACILITY_LAYERS[groupKey] ?? []) {
        const tn = String(raw ?? '').trim().toLowerCase();
        if (tn) jobs.push({ groupKey, tn });
      }
    }
    const parts = await mapLimit(jobs, FACILITY_COUNT_CONCURRENCY, (job) => fetchCount(job.tn));
    jobs.forEach((job, i) => {
      const p = parts[i];
      if (p && !p.error) counts[job.groupKey] = (counts[job.groupKey] ?? 0) + p.total;
    });
    return { counts };
  } catch (e: unknown) {
    return { counts: {}, error: e instanceof Error ? e.message : String(e) };
  }
}

export async function getLocalRoadLedgerExistingFacilityLayerIds(): Promise<{ ids: string[] }> {
  const ids: string[] = [];
  for (const id of getAllLocalRoadLedgerFacilityLayerIds()) {
    if (await tableExists(id)) ids.push(id);
  }
  if (await tableExists(LOCAL_ROAD_LEDGER_SUMMARY_LAYER_ID)) {
    ids.push(LOCAL_ROAD_LEDGER_SUMMARY_LAYER_ID);
  }
  return { ids: [...new Set(ids)].sort() };
}
