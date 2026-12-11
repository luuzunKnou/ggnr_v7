/**
 * 미지급용지 보상 — layer.gsan_mgbs_as
 * 레이어 정의서(GSAN_MGBS_AS) 평면 행 ↔ 지급대장 목록
 */
import { db } from '@/database/db';
import { sql } from 'drizzle-orm';
import {
  deleteTableRowByKey,
  insertTableRow,
  updateTableRowByKey,
} from './layerRowService';

const TABLE = 'gsan_mgbs_as';
const DEFAULT_SCHEMA = 'layer';
const SEARCH_SCHEMAS = ['layer', 'public'] as const;
const KEY_FIELD = 'mgbs_id';

export type UnpaidLandRowDto = {
  id: string;
  mgbsId: string;
  ogcFid: number | null;
  year: number | null;
  addr: string;
  jimok: string;
  area: string;
  owner: string;
  usrCde: string;
  a1: string;
  a2: string;
  a3: string;
  b1: string;
  b2: string;
  b3: string;
  c1: string;
  c2: string;
  c3: string;
  regTrans: string;
  remark: string;
  expType: string;
  expNm: string;
  expAmt: number | null;
  match: string;
  geometry3857?: Record<string, unknown> | null;
  extent3857?: [number, number, number, number] | null;
};

export type UnpaidLandRowInput = {
  mgbsId?: string;
  year?: number | null;
  addr?: string;
  jimok?: string;
  area?: string | number | null;
  owner?: string;
  usrCde?: string;
  a1?: string;
  a2?: string;
  a3?: string;
  b1?: string;
  b2?: string;
  b3?: string;
  c1?: string;
  c2?: string;
  c3?: string;
  regTrans?: string;
  remark?: string;
  expType?: string;
  expNm?: string;
  expAmt?: number | null;
  match?: string;
  /** 주소 검색으로 채운 지적 도형 (EPSG:3857 GeoJSON) */
  geometry3857?: Record<string, unknown> | null;
};

function esc(value: string): string {
  return value.replace(/'/g, "''");
}

function quoteIdent(name: string): string {
  return `"${String(name).replace(/"/g, '""')}"`;
}

function cell(raw: unknown): string {
  return String(raw ?? '').trim();
}

function numOrNull(raw: unknown): number | null {
  if (raw == null || raw === '') return null;
  const n = Number(raw);
  return Number.isFinite(n) ? n : null;
}

async function resolveTableWithSchema(
  wantedLower: string
): Promise<{ tableName: string; schema: string } | null> {
  const schemasIn = SEARCH_SCHEMAS.map((s) => `'${esc(s)}'`).join(',');
  const res = await db.execute(
    sql.raw(
      `SELECT table_schema, table_name
       FROM information_schema.tables
       WHERE table_schema IN (${schemasIn}) AND lower(table_name) = '${esc(wantedLower)}'
       ORDER BY CASE table_schema WHEN 'layer' THEN 0 ELSE 1 END
       LIMIT 1`
    )
  );
  const row = res.rows?.[0] as { table_schema?: string; table_name?: string } | undefined;
  if (!row?.table_name) return null;
  return {
    tableName: String(row.table_name).trim(),
    schema: String(row.table_schema ?? DEFAULT_SCHEMA).trim(),
  };
}

async function getTableColumns(schema: string, table: string): Promise<string[]> {
  const res = await db.execute(
    sql.raw(
      `SELECT column_name AS name
       FROM information_schema.columns
       WHERE table_schema = '${esc(schema)}' AND table_name = '${esc(table)}'
       ORDER BY ordinal_position`
    )
  );
  return (res.rows as { name?: string }[])
    .map((r) => String(r?.name ?? '').trim())
    .filter(Boolean);
}

function findColumn(columns: string[], name: string): string | null {
  const lower = name.toLowerCase();
  return columns.find((c) => c.toLowerCase() === lower) ?? null;
}

function selectTextCol(alias: string, columns: string[], name: string): string {
  const col = findColumn(columns, name);
  return col
    ? `COALESCE(${alias}.${quoteIdent(col)}::text, '') AS ${name}`
    : `''::text AS ${name}`;
}

function selectNumCol(alias: string, columns: string[], name: string): string {
  const col = findColumn(columns, name);
  return col
    ? `${alias}.${quoteIdent(col)}::float8 AS ${name}`
    : `NULL::float8 AS ${name}`;
}

function parseGeom3857(raw: unknown): Record<string, unknown> | null {
  if (raw == null) return null;
  if (typeof raw === 'object') return raw as Record<string, unknown>;
  if (typeof raw === 'string' && raw.trim()) {
    try {
      return JSON.parse(raw) as Record<string, unknown>;
    } catch {
      return null;
    }
  }
  return null;
}

function extentFromRow(row: Record<string, unknown>): [number, number, number, number] | null {
  if (row.xmin == null || row.ymin == null || row.xmax == null || row.ymax == null) return null;
  const coords = [Number(row.xmin), Number(row.ymin), Number(row.xmax), Number(row.ymax)];
  return coords.every((v) => Number.isFinite(v))
    ? (coords as [number, number, number, number])
    : null;
}

function mapRow(row: Record<string, unknown>): UnpaidLandRowDto | null {
  const mgbsId = cell(row.mgbs_id);
  if (!mgbsId) return null;
  const ogcFid = numOrNull(row.ogc_fid);
  return {
    id: mgbsId,
    mgbsId,
    ogcFid,
    year: numOrNull(row.year),
    addr: cell(row.addr),
    jimok: cell(row.jimok),
    area: cell(row.area),
    owner: cell(row.owner),
    usrCde: cell(row.usr_cde),
    a1: cell(row.a1),
    a2: cell(row.a2),
    a3: cell(row.a3),
    b1: cell(row.b1),
    b2: cell(row.b2),
    b3: cell(row.b3),
    c1: cell(row.c1),
    c2: cell(row.c2),
    c3: cell(row.c3),
    regTrans: cell(row.reg_trans),
    remark: cell(row.remark),
    expType: cell(row.exp_type),
    expNm: cell(row.exp_nm),
    expAmt: numOrNull(row.exp_amt),
    match: cell(row.match) || 'N',
    geometry3857: parseGeom3857(row.geom3857),
    extent3857: extentFromRow(row),
  };
}

function toDbChanges(input: UnpaidLandRowInput): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (input.year !== undefined) out.year = input.year;
  if (input.addr !== undefined) out.addr = input.addr;
  if (input.jimok !== undefined) out.jimok = input.jimok;
  if (input.area !== undefined) out.area = input.area == null ? '' : String(input.area);
  if (input.owner !== undefined) out.owner = input.owner;
  if (input.usrCde !== undefined) out.usr_cde = input.usrCde;
  if (input.a1 !== undefined) out.a1 = input.a1;
  if (input.a2 !== undefined) out.a2 = input.a2;
  if (input.a3 !== undefined) out.a3 = input.a3;
  if (input.b1 !== undefined) out.b1 = input.b1;
  if (input.b2 !== undefined) out.b2 = input.b2;
  if (input.b3 !== undefined) out.b3 = input.b3;
  if (input.c1 !== undefined) out.c1 = input.c1;
  if (input.c2 !== undefined) out.c2 = input.c2;
  if (input.c3 !== undefined) out.c3 = input.c3;
  if (input.regTrans !== undefined) out.reg_trans = input.regTrans;
  if (input.remark !== undefined) out.remark = input.remark;
  if (input.expType !== undefined) out.exp_type = input.expType;
  if (input.expNm !== undefined) out.exp_nm = input.expNm;
  if (input.expAmt !== undefined) out.exp_amt = input.expAmt;
  if (input.match !== undefined) out.match = input.match;
  return out;
}

/** MGBS + 4자리 채번 */
export async function getNextMgbsId(): Promise<{ mgbsId: string; error?: string }> {
  try {
    const meta = await resolveTableWithSchema(TABLE);
    if (!meta) return { mgbsId: 'MGBS0001', error: '테이블을 찾을 수 없습니다.' };
    const cols = await getTableColumns(meta.schema, meta.tableName);
    const keyCol = findColumn(cols, KEY_FIELD);
    if (!keyCol) return { mgbsId: 'MGBS0001', error: '고유ID 컬럼이 없습니다.' };

    const res = await db.execute(
      sql.raw(
        `SELECT ${quoteIdent(keyCol)}::text AS mgbs_id
         FROM ${quoteIdent(meta.schema)}.${quoteIdent(meta.tableName)}
         WHERE ${quoteIdent(keyCol)}::text ~* '^MGBS[0-9]+$'
         ORDER BY NULLIF(regexp_replace(${quoteIdent(keyCol)}::text, '[^0-9]', '', 'g'), '')::int DESC NULLS LAST
         LIMIT 1`
      )
    );
    const last = cell((res.rows?.[0] as { mgbs_id?: unknown } | undefined)?.mgbs_id);
    const digits = last.replace(/\D/g, '');
    const next = (Number(digits) || 0) + 1;
    return { mgbsId: `MGBS${String(next).padStart(4, '0')}` };
  } catch (e: unknown) {
    return {
      mgbsId: `MGBS${Date.now().toString().slice(-4)}`,
      error: e instanceof Error ? e.message : String(e),
    };
  }
}

export async function listRows(params?: {
  year?: number | null;
  keyword?: string;
  includeGeom?: boolean;
}): Promise<{ rows: UnpaidLandRowDto[]; error?: string }> {
  try {
    const meta = await resolveTableWithSchema(TABLE);
    if (!meta) return { rows: [], error: '미지급용지 보상 테이블을 찾을 수 없습니다.' };
    const cols = await getTableColumns(meta.schema, meta.tableName);
    const keyCol = findColumn(cols, KEY_FIELD);
    if (!keyCol) return { rows: [], error: '고유ID 컬럼이 없습니다.' };

    const geomCol = findColumn(cols, 'geom');
    const includeGeom = params?.includeGeom !== false && !!geomCol;
    const alias = 'r';

    const selectParts = [
      findColumn(cols, 'ogc_fid')
        ? `${alias}.${quoteIdent(findColumn(cols, 'ogc_fid')!)}::float8 AS ogc_fid`
        : `NULL::float8 AS ogc_fid`,
      `${alias}.${quoteIdent(keyCol)}::text AS mgbs_id`,
      selectNumCol(alias, cols, 'year'),
      selectTextCol(alias, cols, 'addr'),
      selectTextCol(alias, cols, 'jimok'),
      selectTextCol(alias, cols, 'area'),
      selectTextCol(alias, cols, 'owner'),
      selectTextCol(alias, cols, 'usr_cde'),
      selectTextCol(alias, cols, 'a1'),
      selectTextCol(alias, cols, 'a2'),
      selectTextCol(alias, cols, 'a3'),
      selectTextCol(alias, cols, 'b1'),
      selectTextCol(alias, cols, 'b2'),
      selectTextCol(alias, cols, 'b3'),
      selectTextCol(alias, cols, 'c1'),
      selectTextCol(alias, cols, 'c2'),
      selectTextCol(alias, cols, 'c3'),
      selectTextCol(alias, cols, 'reg_trans'),
      selectTextCol(alias, cols, 'remark'),
      selectTextCol(alias, cols, 'exp_type'),
      selectTextCol(alias, cols, 'exp_nm'),
      selectNumCol(alias, cols, 'exp_amt'),
      selectTextCol(alias, cols, 'match'),
    ];

    if (includeGeom && geomCol) {
      selectParts.push(
        `ST_XMin(ST_Envelope(ST_Transform(${alias}.${quoteIdent(geomCol)}, 3857)))::float8 AS xmin`,
        `ST_YMin(ST_Envelope(ST_Transform(${alias}.${quoteIdent(geomCol)}, 3857)))::float8 AS ymin`,
        `ST_XMax(ST_Envelope(ST_Transform(${alias}.${quoteIdent(geomCol)}, 3857)))::float8 AS xmax`,
        `ST_YMax(ST_Envelope(ST_Transform(${alias}.${quoteIdent(geomCol)}, 3857)))::float8 AS ymax`,
        `ST_AsGeoJSON(ST_Transform(${alias}.${quoteIdent(geomCol)}, 3857))::text AS geom3857`
      );
    } else {
      selectParts.push(
        `NULL::float8 AS xmin`,
        `NULL::float8 AS ymin`,
        `NULL::float8 AS xmax`,
        `NULL::float8 AS ymax`,
        `NULL::text AS geom3857`
      );
    }

    const where: string[] = [];
    const year = params?.year;
    if (year != null && Number.isFinite(Number(year)) && findColumn(cols, 'year')) {
      where.push(`${alias}.${quoteIdent(findColumn(cols, 'year')!)} = ${Number(year)}`);
    }
    const keyword = cell(params?.keyword);
    if (keyword) {
      const like = `'%${esc(keyword)}%'`;
      const kwParts: string[] = [];
      for (const name of ['addr', 'owner', 'jimok', 'remark', 'exp_nm', KEY_FIELD]) {
        const col = findColumn(cols, name);
        if (col) kwParts.push(`${alias}.${quoteIdent(col)}::text ILIKE ${like}`);
      }
      if (kwParts.length) where.push(`(${kwParts.join(' OR ')})`);
    }

    const yearCol = findColumn(cols, 'year');
    const addrCol = findColumn(cols, 'addr');
    // 연도 → 주소(같은 주소끼리) → 고유ID. 화면에서도 주소 묶음 정렬을 한 번 더 맞춤
    const orderBy = [
      yearCol ? `${alias}.${quoteIdent(yearCol)} DESC NULLS LAST` : null,
      addrCol
        ? `NULLIF(btrim(${alias}.${quoteIdent(addrCol)}::text), '') ASC NULLS LAST`
        : null,
      `${alias}.${quoteIdent(keyCol)} ASC`,
    ]
      .filter(Boolean)
      .join(', ');

    const sqlText = `
      SELECT ${selectParts.join(',\n             ')}
      FROM ${quoteIdent(meta.schema)}.${quoteIdent(meta.tableName)} ${alias}
      ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
      ORDER BY ${orderBy}`;

    const res = await db.execute(sql.raw(sqlText));
    const rows = (res.rows as Record<string, unknown>[])
      .map(mapRow)
      .filter((r): r is UnpaidLandRowDto => r != null);
    return { rows };
  } catch (e: unknown) {
    return { rows: [], error: e instanceof Error ? e.message : String(e) };
  }
}

export async function getDetailByMgbsId(params: {
  mgbsId?: string;
  includeGeom?: boolean;
}): Promise<{ row: UnpaidLandRowDto | null; error?: string }> {
  const mgbsId = cell(params?.mgbsId);
  if (!mgbsId) return { row: null, error: '고유ID가 필요합니다.' };
  const listed = await listRows({ includeGeom: params?.includeGeom !== false, keyword: mgbsId });
  if (listed.error) return { row: null, error: listed.error };
  const row = listed.rows.find((r) => r.mgbsId === mgbsId) ?? null;
  return { row, error: row ? undefined : '행을 찾을 수 없습니다.' };
}

export async function getLayerExtent3857(): Promise<{
  extent3857: [number, number, number, number] | null;
  error?: string;
}> {
  try {
    const meta = await resolveTableWithSchema(TABLE);
    if (!meta) return { extent3857: null, error: '테이블을 찾을 수 없습니다.' };
    const cols = await getTableColumns(meta.schema, meta.tableName);
    const geomCol = findColumn(cols, 'geom');
    if (!geomCol) return { extent3857: null, error: '도형 컬럼이 없습니다.' };

    const sqlText = `
      SELECT ST_XMin(ext)::float8 AS xmin, ST_YMin(ext)::float8 AS ymin,
             ST_XMax(ext)::float8 AS xmax, ST_YMax(ext)::float8 AS ymax
      FROM (
        SELECT ST_Extent(ST_Transform(t.${quoteIdent(geomCol)}, 3857))::box2d AS ext
        FROM ${quoteIdent(meta.schema)}.${quoteIdent(meta.tableName)} t
        WHERE t.${quoteIdent(geomCol)} IS NOT NULL
      ) s
      WHERE ext IS NOT NULL`;
    const res = await db.execute(sql.raw(sqlText));
    const row = res.rows?.[0] as {
      xmin?: unknown;
      ymin?: unknown;
      xmax?: unknown;
      ymax?: unknown;
    } | undefined;
    const coords = [Number(row?.xmin), Number(row?.ymin), Number(row?.xmax), Number(row?.ymax)];
    if (!coords.every((v) => Number.isFinite(v))) {
      return { extent3857: null, error: '위치(도형)를 찾을 수 없습니다.' };
    }
    return { extent3857: coords as [number, number, number, number] };
  } catch (e: unknown) {
    return { extent3857: null, error: e instanceof Error ? e.message : String(e) };
  }
}

async function geomWkt5181FromGeometry3857(
  geometry3857: Record<string, unknown> | null | undefined
): Promise<string | null> {
  if (!geometry3857 || typeof geometry3857 !== 'object') return null;
  try {
    const json = JSON.stringify(geometry3857).replace(/'/g, "''");
    const res = await db.execute(
      sql.raw(
        `SELECT ST_AsText(
           ST_Multi(
             ST_CollectionExtract(
               ST_MakeValid(
                 ST_Transform(ST_SetSRID(ST_GeomFromGeoJSON('${json}'), 3857), 5181)
               ),
               3
             )
           )
         ) AS wkt`
      )
    );
    const wkt = String((res.rows?.[0] as { wkt?: string } | undefined)?.wkt ?? '').trim();
    return wkt || null;
  } catch {
    return null;
  }
}

export async function saveRow(params: {
  mgbsId?: string;
  values?: UnpaidLandRowInput;
}): Promise<{ success: boolean; mgbsId?: string; error?: string }> {
  const values = params?.values ?? {};
  let mgbsId = cell(params?.mgbsId || values.mgbsId);
  const changes = toDbChanges(values);
  /** 주소검색으로 채운 도형만 저장 — null이면 기존 geom 유지 */
  const geomWkt5181 = await geomWkt5181FromGeometry3857(values.geometry3857);

  try {
    if (!mgbsId) {
      const next = await getNextMgbsId();
      mgbsId = next.mgbsId;
      const inserted = await insertTableRow({
        table: TABLE,
        keyField: KEY_FIELD,
        allowPhysicalColumns: true,
        values: {
          ...changes,
          mgbs_id: mgbsId,
          match: cell(values.match) || 'N',
        },
        ...(geomWkt5181 ? { geomWkt5181 } : {}),
      });
      if (!inserted.success) {
        return { success: false, error: inserted.error ?? '등록에 실패했습니다.' };
      }
      return { success: true, mgbsId: String(inserted.keyValue ?? mgbsId) };
    }

    const updated = await updateTableRowByKey({
      table: TABLE,
      keyField: KEY_FIELD,
      keyValue: mgbsId,
      allowPhysicalColumns: true,
      changes,
      ...(geomWkt5181 ? { geomWkt5181 } : {}),
    });
    if (!updated.success) {
      return { success: false, mgbsId, error: updated.error ?? '수정에 실패했습니다.' };
    }
    return { success: true, mgbsId };
  } catch (e: unknown) {
    return { success: false, mgbsId, error: e instanceof Error ? e.message : String(e) };
  }
}

export async function saveRows(params: {
  rows?: Array<{ mgbsId?: string; values: UnpaidLandRowInput }>;
}): Promise<{
  success: boolean;
  saved: number;
  errors: string[];
  /** 요청 행 순서와 동일 — 신규 채번 고유ID 포함 */
  results: Array<{ success: boolean; mgbsId?: string; error?: string }>;
}> {
  const rows = Array.isArray(params?.rows) ? params.rows : [];
  let saved = 0;
  const errors: string[] = [];
  const results: Array<{ success: boolean; mgbsId?: string; error?: string }> = [];
  for (const row of rows) {
    const res = await saveRow({ mgbsId: row.mgbsId, values: row.values });
    results.push({
      success: res.success,
      mgbsId: res.mgbsId,
      error: res.error,
    });
    if (res.success) saved += 1;
    else errors.push(res.error ?? '저장 실패');
  }
  return { success: errors.length === 0, saved, errors, results };
}

export async function deleteRow(params: {
  mgbsId?: string;
}): Promise<{ success: boolean; error?: string }> {
  const mgbsId = cell(params?.mgbsId);
  if (!mgbsId) return { success: false, error: '고유ID가 필요합니다.' };
  try {
    const deleted = await deleteTableRowByKey({
      table: TABLE,
      keyField: KEY_FIELD,
      keyValue: mgbsId,
    });
    if (!deleted.success) {
      return { success: false, error: deleted.error ?? '삭제에 실패했습니다.' };
    }
    return { success: true };
  } catch (e: unknown) {
    return { success: false, error: e instanceof Error ? e.message : String(e) };
  }
}
