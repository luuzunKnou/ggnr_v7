/**
 * 도엽 색인도 — 데이터조회 «도엽 선택» 탭.
 * 도엽 테이블(bml_i500~bml_i5000, 구 bml_i*_as)은 public_layer → layer 순으로 찾는다. SRID 미지정(0)은 5181로 본다.
 */
import { sql } from 'drizzle-orm';
import { db } from '@/database/db';

export type MapSheetScaleKey = '500' | '1000' | '2500' | '5000';

const MAP_SHEET_SCALES: { key: MapSheetScaleKey; label: string; tables: string[] }[] = [
  { key: '500', label: '1:500', tables: ['bml_i500'] },
  { key: '1000', label: '1:1000', tables: ['bml_i1000', 'bml_i010_as_all', 'bml_i010_as'] },
  { key: '2500', label: '1:2500', tables: ['bml_i2500', 'bml_i025_as'] },
  { key: '5000', label: '1:5000', tables: ['bml_i5000', 'bml_i050_as'] },
];

const MAP_SHEET_SCHEMAS = ['public_layer', 'layer'];
const SHEET_ID_COLUMNS = ['gid', 'ogc_fid', 'fid', 'id'];
const SHEET_NO_COLUMNS = ['sht_num', 'mapidcd_no', 'mapid_no', 'map_no', 'sht_no', 'map_id'];

type SheetTable = {
  schema: string;
  table: string;
  geomCol: string;
  srid: number;
  idCol: string;
  noCol: string | null;
};

const esc = (s: string) => s.replace(/'/g, "''");
const ident = (s: string) => `"${s.replace(/"/g, '""')}"`;

function normalizeSrid(raw: unknown): number {
  const n = Number(raw);
  if (raw == null || !Number.isFinite(n) || n <= 0) return 5181;
  return Math.floor(n);
}

function findScale(key: unknown) {
  return MAP_SHEET_SCALES.find((s) => s.key === String(key ?? '').trim()) ?? null;
}

async function resolveSheetTable(tables: string[]): Promise<SheetTable | null> {
  const gcRes = await db.execute(
    sql.raw(
      `SELECT f_table_schema AS schema, f_table_name AS name, f_geometry_column AS geom, srid
         FROM geometry_columns
        WHERE f_table_schema IN (${MAP_SHEET_SCHEMAS.map((s) => `'${esc(s)}'`).join(',')})
          AND f_table_name IN (${tables.map((t) => `'${esc(t)}'`).join(',')})`
    )
  );
  const rows = gcRes.rows as { schema: string; name: string; geom: string; srid: unknown }[];
  for (const table of tables) {
    for (const schema of MAP_SHEET_SCHEMAS) {
      const hit = rows.find((r) => r.schema === schema && r.name === table);
      if (!hit) continue;
      const colRes = await db.execute(
        sql.raw(
          `SELECT column_name FROM information_schema.columns
            WHERE table_schema = '${esc(schema)}' AND table_name = '${esc(table)}'`
        )
      );
      const cols = new Set((colRes.rows as { column_name: string }[]).map((c) => c.column_name));
      const idCol = SHEET_ID_COLUMNS.find((c) => cols.has(c));
      if (!idCol) continue;
      return {
        schema,
        table,
        geomCol: hit.geom,
        srid: normalizeSrid(hit.srid),
        idCol,
        noCol: SHEET_NO_COLUMNS.find((c) => cols.has(c)) ?? null,
      };
    }
  }
  return null;
}

function geom5181Expr(t: SheetTable): string {
  const col = ident(t.geomCol);
  return t.srid === 5181
    ? `ST_SetSRID(${col}, 5181)`
    : `ST_Transform(ST_SetSRID(${col}, ${t.srid}), 5181)`;
}

function sheetNoExpr(t: SheetTable): string {
  return t.noCol ? `${ident(t.noCol)}::text` : `${ident(t.idCol)}::text`;
}

/** 이 프로젝트 DB에 도엽 테이블이 있는 색인도 목록 */
export async function getMapSheetScales() {
  try {
    const scales: { key: MapSheetScaleKey; label: string }[] = [];
    for (const s of MAP_SHEET_SCALES) {
      if (await resolveSheetTable(s.tables)) scales.push({ key: s.key, label: s.label });
    }
    return { scales };
  } catch (e: unknown) {
    return { scales: [], error: e instanceof Error ? e.message : String(e) };
  }
}

/** 색인도 도엽 전체 — 지도 격자 표시용 GeoJSON(EPSG:3857) */
export async function getMapSheetGrid(params: { scale?: string } = {}) {
  const scale = findScale(params?.scale);
  if (!scale) return { features: [], error: '알 수 없는 색인도입니다.' };
  try {
    const t = await resolveSheetTable(scale.tables);
    if (!t) return { features: [], error: '도엽 데이터가 없습니다.' };
    const res = await db.execute(
      sql.raw(
        `SELECT ${ident(t.idCol)}::text AS id, ${sheetNoExpr(t)} AS no,
                ST_AsGeoJSON(ST_Transform(${geom5181Expr(t)}, 3857), 1) AS geom
           FROM ${ident(t.schema)}.${ident(t.table)}
          WHERE ${ident(t.geomCol)} IS NOT NULL`
      )
    );
    const features = (res.rows as { id: string; no: string | null; geom: string }[]).map((r) => ({
      type: 'Feature' as const,
      properties: { sheetId: String(r.id), sheetNo: String(r.no ?? r.id) },
      geometry: JSON.parse(r.geom) as unknown,
    }));
    return { features };
  } catch (e: unknown) {
    return { features: [], error: e instanceof Error ? e.message : String(e) };
  }
}

/** 선택 도엽(여러 장) 도형 합침 — 공간검색용 WKT(EPSG:5181) */
export async function getMapSheetGeometry(
  params: { scale?: string; sheetId?: string | number; sheetIds?: (string | number)[] } = {}
) {
  const scale = findScale(params?.scale);
  const rawIds = Array.isArray(params?.sheetIds) ? params.sheetIds : [params?.sheetId];
  const sheetIds = [...new Set(rawIds.map((v) => String(v ?? '').trim()).filter((v) => /^\d+$/.test(v)))];
  if (!scale || sheetIds.length === 0) {
    return { wkt: null as string | null, error: '도엽 선택값이 올바르지 않습니다.' };
  }
  try {
    const t = await resolveSheetTable(scale.tables);
    if (!t) return { wkt: null, error: '도엽 데이터가 없습니다.' };
    const res = await db.execute(
      sql.raw(
        `SELECT ST_AsText(ST_Union(${geom5181Expr(t)})) AS wkt
           FROM ${ident(t.schema)}.${ident(t.table)}
          WHERE ${ident(t.idCol)} IN (${sheetIds.join(',')})`
      )
    );
    const row = res.rows?.[0] as { wkt?: string } | undefined;
    const wkt = row?.wkt ? String(row.wkt).trim() : null;
    return { wkt };
  } catch (e: unknown) {
    return { wkt: null, error: e instanceof Error ? e.message : String(e) };
  }
}
