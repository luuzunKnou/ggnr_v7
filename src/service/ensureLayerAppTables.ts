/**
 * 서버 기동 시 앱 필수 테이블 확보 (없으면 생성, public에만 있으면 layer로 이동).
 * - 추가속성 정의: public.layer_extra_def
 * - 추가속성 SHP 원본 이력: public.layer_extra_source
 * - 도로점용: road_use_ledger, road_use_ledger_jijuk
 * - 접도구역 건축물: road_frontage_building(+_detail|_confirm)
 * - 접도구역 표주: road_frontage_marker(+_item)
 * - 공통점용: 하천 usage_data_as·도로 rdl_occ_as(공통 칸, +필지·물건지) + 국공유지 public_occupationledger(+_jijuk|_mgj) — 9개
 * - 점사용료: water|road|public_ngl_fee_list — 3개
 * - FMS: road_fms_facility + road_fms_inspection — 2개 (상하수도·건축물도 시설물구분으로 함께)
 * - 소규모 공공시설: 유형 시설 6(spf_creek…)·spf_plan_fac·spf_insp_year(+ *_latest 뷰)
 * - 차세대 연계: next_gen_linkage.ngl_error_log, ngl_query_table
 * - 토지행정망 파일: land_linkage (목록·토지기본·공시지가)
 * - 메모: memo 및 memo_* 계열
 * - 민원: comp, compd
 * - 영상: work_unit, file_unit
 * - 보상편입: road_reward, road_reward_parcel
 * - 공사대장: cons_data_as, cons_data_solo_as
 * - 마을순찰대: village_patrol
 * - 공사 알림설정: cons_alert_setting
 * - 도로 업무편람: rd_work_target_review, rd_hbook_mat
 * - 개별공시지가 필지 메모: land_price_memo
 * - 자전거도로 정비내역: gsan_jjg_excel
 * - 시설 이력: public.data_history (구 safedata_history rename)
 * - 악취 연계(odor_ph): odor_linkage 12개 (odor_sensor, _latest, measure, control_*, maintenance, alert(+_ack), complaint(+_action), grade_rule, fault_code)
 */
import { db, pool } from '@/database/db';
import { sql } from 'drizzle-orm';
import { MEMO_TABLES } from '@/lib/memoConfig';
import { KRAS_LAYER_CATALOG_SCHEMA } from '@/integrations/krasLayerSync.config';
import { FMS_FACILITY_TABLE, FMS_INSPECTION_TABLE } from '@/lib/fmsLinkage/fmsBinding';
import {
  ROAD_FRONTAGE_BUILDING_CONFIRM_LAYER_COLUMNS,
  ROAD_FRONTAGE_BUILDING_DETAIL_LAYER_COLUMNS,
  ROAD_FRONTAGE_BUILDING_LAYER_COLUMNS,
  type RoadFrontageBuildingLayerColumnDef,
} from '@/database/schema/road_frontage_building';
import { getOccupationLedgerBinding, type OccupationLedgerBinding } from '@/lib/occupationLedgerBinding';
import { applyOccupationRepeatFeaturesToBinding } from '@/lib/occupationLedgerRepeatFeatures';
import { getOccupationRepeatFeatures } from './configService';

type EnsureResult = {
  created: string[];
  moved: string[];
  existed: string[];
  errors: string[];
};

const OCCUPATION_PREFIXES = ['water', 'road', 'public'] as const;

async function tableExists(schema: string, table: string): Promise<'BASE TABLE' | 'VIEW' | null> {
  const res = await db.execute(
    sql.raw(
      `SELECT table_type
       FROM information_schema.tables
       WHERE table_schema = '${schema.replace(/'/g, "''")}'
         AND table_name = '${table.replace(/'/g, "''")}'
       LIMIT 1`
    )
  );
  const t = String((res.rows?.[0] as { table_type?: string } | undefined)?.table_type ?? '');
  if (t === 'BASE TABLE' || t === 'VIEW') return t;
  return null;
}

async function columnExists(schema: string, table: string, column: string): Promise<boolean> {
  const res = await db.execute(
    sql.raw(
      `SELECT 1
       FROM information_schema.columns
       WHERE table_schema = '${schema.replace(/'/g, "''")}'
         AND table_name = '${table.replace(/'/g, "''")}'
         AND column_name = '${column.replace(/'/g, "''")}'
       LIMIT 1`
    )
  );
  return (res.rows?.length ?? 0) > 0;
}

/** 구형 영문 컬럼 → DBF 축약명. 대상 컬럼이 이미 있으면 값 병합 후 구형 컬럼 제거 */
function legacyColumnRenameSql(table: string, fromCol: string, toCol: string): string {
  const t = table.replace(/'/g, "''");
  return `
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'layer' AND table_name = '${t}' AND column_name = '${fromCol}'
  ) AND NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'layer' AND table_name = '${t}' AND column_name = '${toCol}'
  ) THEN
    ALTER TABLE layer.${table} RENAME COLUMN ${fromCol} TO ${toCol};
  ELSIF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'layer' AND table_name = '${t}' AND column_name = '${fromCol}'
  ) AND EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'layer' AND table_name = '${t}' AND column_name = '${toCol}'
  ) THEN
    UPDATE layer.${table}
    SET ${toCol} = COALESCE(NULLIF(btrim(${toCol}), ''), ${fromCol})
    WHERE ${fromCol} IS NOT NULL;
    ALTER TABLE layer.${table} DROP COLUMN ${fromCol};
  END IF;`;
}

const ROAD_FRONTAGE_BUILDING_LEGACY_RENAMES: Array<[string, string]> = [
  ['route_name', 'route_nam'],
  ['prepared_date', 'pre_ymd'],
  ['location_address', 'loc_adr'],
  ['resident_name', 'resi_nam'],
  ['resident_phone', 'resi_num'],
  ['building_owner_name', 'build_onam'],
  ['building_owner_phone', 'build_onum'],
  ['building_owner_address', 'build_oadr'],
  ['land_owner_name', 'land_onam'],
  ['land_owner_phone', 'land_onum'],
  ['land_owner_address', 'land_oadr'],
  ['writer_dept', 'write_dept'],
  ['writer_name', 'write_nam'],
  ['written_at', 'write_ymd'],
  ['attach_shot_before', 'before_ymd'],
  ['attach_shot_after', 'after_ymd'],
  ['create_date', 'crea_ymd'],
  ['create_user', 'crea_nam'],
  ['update_date', 'upd_ymd'],
  ['update_user', 'upd_nam'],
];

async function schemaExists(schema: string): Promise<boolean> {
  const res = await pool.query(
    `SELECT 1 FROM information_schema.schemata WHERE schema_name = $1 LIMIT 1`,
    [schema]
  );
  return (res.rowCount ?? res.rows.length) > 0;
}

function pgErrCode(e: unknown): string {
  if (e && typeof e === 'object' && 'code' in e) return String((e as { code?: unknown }).code ?? '');
  const cause = e instanceof Error ? (e as Error & { cause?: unknown }).cause : undefined;
  if (cause && typeof cause === 'object' && 'code' in cause) {
    return String((cause as { code?: unknown }).code ?? '');
  }
  return '';
}

async function ensureSchemaLayer(): Promise<void> {
  if (await schemaExists('layer')) return;
  try {
    await pool.query('CREATE SCHEMA IF NOT EXISTS layer');
  } catch (e: unknown) {
    if (await schemaExists('layer')) return;
    const code = pgErrCode(e);
    if (code === '42P06' || code === '42501') return;
    throw e;
  }
}

async function ensureSchemaNextGenLinkage(): Promise<void> {
  if (await schemaExists('next_gen_linkage')) return;
  await db.execute(sql.raw(`CREATE SCHEMA IF NOT EXISTS next_gen_linkage`));
}

async function ensureSchemaOdorLinkage(): Promise<void> {
  if (await schemaExists('odor_linkage')) return;
  try {
    await pool.query(`CREATE SCHEMA IF NOT EXISTS odor_linkage AUTHORIZATION odor_ph`);
  } catch (e: unknown) {
    if (await schemaExists('odor_linkage')) return;
    const code = pgErrCode(e);
    if (code === '42P06' || code === '42501') return;
    throw e;
  }
  try {
    await db.execute(sql.raw(`COMMENT ON SCHEMA odor_linkage IS '악취 관련 연계 정보'`));
  } catch {
    /* comment optional */
  }
}

async function ensureSchemaLandLinkage(): Promise<void> {
  if (await schemaExists(KRAS_LAYER_CATALOG_SCHEMA)) return;
  try {
    await pool.query(`CREATE SCHEMA IF NOT EXISTS "${KRAS_LAYER_CATALOG_SCHEMA.replace(/"/g, '""')}"`);
  } catch (e: unknown) {
    if (await schemaExists(KRAS_LAYER_CATALOG_SCHEMA)) return;
    const code = pgErrCode(e);
    if (code === '42P06' || code === '42501') return;
    throw e;
  }
}

async function execSqlStatements(raw: string): Promise<void> {
  const parts = raw
    .split(';')
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
  for (const part of parts) {
    await db.execute(sql.raw(part));
  }
}

async function copyLegacyColumnData(
  table: string,
  targetCol: string,
  def: RoadFrontageBuildingLayerColumnDef
): Promise<void> {
  if (def.legacyCopyExpr) {
    if (def.legacyCopyExpr.includes('ftr_idn') && !(await columnExists('layer', table, 'ftr_idn'))) {
      return;
    }
    if (
      def.legacyCopyExpr.includes('loc_adr_r') &&
      !(await columnExists('layer', table, 'loc_adr_r')) &&
      !(await columnExists('layer', table, 'loc_adr_c'))
    ) {
      return;
    }
    const expr = def.legacyCopyExpr.includes('ftr_idn')
      ? `CASE WHEN TRIM(ftr_idn::text) ~ '^[0-9]+$' THEN TRIM(ftr_idn::text)::integer ELSE NULL END`
      : def.legacyCopyExpr;
    await db.execute(
      sql.raw(
        `UPDATE layer.${table}
         SET ${targetCol} = ${expr}
         WHERE ${targetCol} IS NULL`
      )
    );
    return;
  }
  if (!def.legacyFrom) return;
  if (!(await columnExists('layer', table, def.legacyFrom))) return;
  await db.execute(
    sql.raw(
      `UPDATE layer.${table}
       SET ${targetCol} = ${def.legacyFrom}
       WHERE ${targetCol} IS NULL AND ${def.legacyFrom} IS NOT NULL`
    )
  );
}

/** 기존 테이블에 누락 컬럼 ADD + 구형 컬럼 값 복사 */
async function ensureLayerTableColumns(
  table: string,
  columns: RoadFrontageBuildingLayerColumnDef[],
  result: EnsureResult
): Promise<void> {
  const fq = `layer.${table}`;
  try {
    if ((await tableExists('layer', table)) !== 'BASE TABLE') return;

    for (const col of columns) {
      if (await columnExists('layer', table, col.name)) continue;
      await db.execute(sql.raw(`ALTER TABLE layer.${table} ADD COLUMN ${col.name} ${col.ddl}`));
      try {
        await copyLegacyColumnData(table, col.name, col);
      } catch (copyErr: unknown) {
        const msg = copyErr instanceof Error ? copyErr.message : String(copyErr);
        result.errors.push(`${fq}.${col.name}.legacyCopy: ${msg}`);
      }
      if (col.comment) {
        await db.execute(
          sql.raw(
            `COMMENT ON COLUMN layer.${table}.${col.name} IS '${col.comment.replace(/'/g, "''")}'`
          )
        );
      }
      result.created.push(`${fq}.${col.name}`);
    }
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    result.errors.push(`${fq}.columns: ${msg}`);
  }
}

async function ensureRoadFrontageBuildingColumns(result: EnsureResult): Promise<void> {
  await ensureLayerTableColumns('road_frontage_building', ROAD_FRONTAGE_BUILDING_LAYER_COLUMNS, result);
  await ensureLayerTableColumns(
    'road_frontage_building_detail',
    ROAD_FRONTAGE_BUILDING_DETAIL_LAYER_COLUMNS,
    result
  );
  await ensureLayerTableColumns(
    'road_frontage_building_confirm',
    ROAD_FRONTAGE_BUILDING_CONFIRM_LAYER_COLUMNS,
    result
  );

  try {
    await db.execute(
      sql.raw(`
        CREATE INDEX IF NOT EXISTS road_frontage_building_geom_gix
          ON layer.road_frontage_building USING GIST (geom);
        CREATE INDEX IF NOT EXISTS road_frontage_building_detail_parent_id_idx
          ON layer.road_frontage_building_detail (parent_id);
        CREATE INDEX IF NOT EXISTS road_frontage_building_confirm_parent_id_idx
          ON layer.road_frontage_building_confirm (parent_id);
      `)
    );
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    result.errors.push(`layer.road_frontage_building.indexes: ${msg}`);
  }
}

/**
 * layer에 실테이블이 있으면 유지.
 * VIEW만 있으면 제거하고 public 실테이블을 옮기거나 새로 만든다.
 */
async function ensureBaseTable(params: {
  table: string;
  createSql: string;
  result: EnsureResult;
}): Promise<void> {
  const { table, createSql, result } = params;
  const fq = `layer.${table}`;

  try {
    const layerType = await tableExists('layer', table);
    if (layerType === 'BASE TABLE') {
      result.existed.push(fq);
      return;
    }
    if (layerType === 'VIEW') {
      await db.execute(sql.raw(`DROP VIEW IF EXISTS layer."${table}" CASCADE`));
    }

    const publicType = await tableExists('public', table);
    if (publicType === 'BASE TABLE') {
      await db.execute(sql.raw(`ALTER TABLE public."${table}" SET SCHEMA layer`));
      result.moved.push(fq);
      return;
    }

    await execSqlStatements(createSql);
    result.created.push(fq);
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    result.errors.push(`${fq}: ${msg}`);
  }
}

/** layer가 아닌 스키마 — 없으면 생성만 (public에서 이동하지 않음) */
async function ensureNamedSchemaTable(params: {
  schema: string;
  table: string;
  createSql: string;
  result: EnsureResult;
}): Promise<void> {
  const { schema, table, createSql, result } = params;
  const fq = `${schema}.${table}`;
  try {
    const existing = await tableExists(schema, table);
    if (existing === 'BASE TABLE') {
      result.existed.push(fq);
      return;
    }
    if (existing === 'VIEW') {
      await db.execute(sql.raw(`DROP VIEW IF EXISTS ${schema}."${table}" CASCADE`));
    }
    await execSqlStatements(createSql);
    result.created.push(fq);
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    result.errors.push(`${fq}: ${msg}`);
  }
}

const ROAD_USE_LEDGER_SQL = `
CREATE TABLE IF NOT EXISTS layer.road_use_ledger (
  id SERIAL PRIMARY KEY,
  geom geometry(Polygon, 5181),
  parcel_address text,
  use_no text,
  use_permit_date text,
  use_road_type text,
  use_road_name text,
  use_addr text,
  use_mgj text,
  use_why text,
  use_lic_addr text,
  use_lic_tel text,
  use_lic_name text,
  use_area double precision,
  use_start text,
  use_end text
);
CREATE INDEX IF NOT EXISTS road_use_ledger_geom_gix ON layer.road_use_ledger USING GIST (geom);
COMMENT ON TABLE layer.road_use_ledger IS '도로점용 대장';
`;

const ROAD_USE_LEDGER_JIJUK_SQL = `
CREATE TABLE IF NOT EXISTS layer.road_use_ledger_jijuk (
  id SERIAL PRIMARY KEY,
  parent_id integer NOT NULL REFERENCES layer.road_use_ledger (id) ON DELETE CASCADE,
  geom geometry(Polygon, 5181),
  parcel_address text
);
CREATE INDEX IF NOT EXISTS road_use_ledger_jijuk_parent_id_idx
  ON layer.road_use_ledger_jijuk (parent_id);
CREATE INDEX IF NOT EXISTS road_use_ledger_jijuk_geom_gix
  ON layer.road_use_ledger_jijuk USING GIST (geom);
COMMENT ON TABLE layer.road_use_ledger_jijuk IS '도로점용 대장 필지목록';
`;

const ROAD_FRONTAGE_BUILDING_SQL = `
CREATE TABLE IF NOT EXISTS layer.road_frontage_building (
  id SERIAL PRIMARY KEY,
  geom geometry(Point, 5181),
  lon double precision,
  lat double precision,
  ftr_idn text,
  road_type text,
  route_no text,
  route_nam text,
  serial_no text,
  pre_ymd text,
  loc_adr text,
  resi_nam text,
  resi_num text,
  build_onam text,
  build_onum text,
  build_oadr text,
  land_onam text,
  land_onum text,
  land_oadr text,
  write_dept text,
  write_nam text,
  write_ymd text,
  before_ymd text,
  after_ymd text,
  is_del boolean NOT NULL DEFAULT false,
  crea_ymd text,
  crea_nam text,
  upd_ymd text,
  upd_nam text
);
CREATE INDEX IF NOT EXISTS road_frontage_building_geom_gix
  ON layer.road_frontage_building USING GIST (geom);
CREATE UNIQUE INDEX IF NOT EXISTS road_frontage_building_ftr_idn_uidx
  ON layer.road_frontage_building (ftr_idn)
  WHERE ftr_idn IS NOT NULL AND btrim(ftr_idn) <> '';
COMMENT ON TABLE layer.road_frontage_building IS '접도구역 기존 건축물 관리대장';
`;

/** 기존 풀어쓴 영문 컬럼 → DBF 축약명 (한 번만 적용) */
const ROAD_FRONTAGE_BUILDING_ALIGN_SQL = `
DO $align$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'layer' AND table_name = 'road_frontage_building' AND column_name = 'route_name'
  ) THEN
    ALTER TABLE layer.road_frontage_building RENAME COLUMN route_name TO route_nam;
  END IF;
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'layer' AND table_name = 'road_frontage_building' AND column_name = 'prepared_date'
  ) THEN
    ALTER TABLE layer.road_frontage_building RENAME COLUMN prepared_date TO pre_ymd;
  END IF;
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'layer' AND table_name = 'road_frontage_building' AND column_name = 'location_address'
  ) THEN
    ALTER TABLE layer.road_frontage_building RENAME COLUMN location_address TO loc_adr;
  END IF;
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'layer' AND table_name = 'road_frontage_building' AND column_name = 'resident_name'
  ) THEN
    ALTER TABLE layer.road_frontage_building RENAME COLUMN resident_name TO resi_nam;
  END IF;
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'layer' AND table_name = 'road_frontage_building' AND column_name = 'resident_phone'
  ) THEN
    ALTER TABLE layer.road_frontage_building RENAME COLUMN resident_phone TO resi_num;
  END IF;
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'layer' AND table_name = 'road_frontage_building' AND column_name = 'building_owner_name'
  ) THEN
    ALTER TABLE layer.road_frontage_building RENAME COLUMN building_owner_name TO build_onam;
  END IF;
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'layer' AND table_name = 'road_frontage_building' AND column_name = 'building_owner_phone'
  ) THEN
    ALTER TABLE layer.road_frontage_building RENAME COLUMN building_owner_phone TO build_onum;
  END IF;
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'layer' AND table_name = 'road_frontage_building' AND column_name = 'building_owner_address'
  ) THEN
    ALTER TABLE layer.road_frontage_building RENAME COLUMN building_owner_address TO build_oadr;
  END IF;
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'layer' AND table_name = 'road_frontage_building' AND column_name = 'land_owner_name'
  ) THEN
    ALTER TABLE layer.road_frontage_building RENAME COLUMN land_owner_name TO land_onam;
  END IF;
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'layer' AND table_name = 'road_frontage_building' AND column_name = 'land_owner_phone'
  ) THEN
    ALTER TABLE layer.road_frontage_building RENAME COLUMN land_owner_phone TO land_onum;
  END IF;
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'layer' AND table_name = 'road_frontage_building' AND column_name = 'land_owner_address'
  ) THEN
    ALTER TABLE layer.road_frontage_building RENAME COLUMN land_owner_address TO land_oadr;
  END IF;
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'layer' AND table_name = 'road_frontage_building' AND column_name = 'writer_dept'
  ) THEN
    ALTER TABLE layer.road_frontage_building RENAME COLUMN writer_dept TO write_dept;
  END IF;
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'layer' AND table_name = 'road_frontage_building' AND column_name = 'writer_name'
  ) THEN
    ALTER TABLE layer.road_frontage_building RENAME COLUMN writer_name TO write_nam;
  END IF;
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'layer' AND table_name = 'road_frontage_building' AND column_name = 'written_at'
  ) THEN
    ALTER TABLE layer.road_frontage_building RENAME COLUMN written_at TO write_ymd;
  END IF;
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'layer' AND table_name = 'road_frontage_building' AND column_name = 'attach_shot_before'
  ) THEN
    ALTER TABLE layer.road_frontage_building RENAME COLUMN attach_shot_before TO before_ymd;
  END IF;
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'layer' AND table_name = 'road_frontage_building' AND column_name = 'attach_shot_after'
  ) THEN
    ALTER TABLE layer.road_frontage_building RENAME COLUMN attach_shot_after TO after_ymd;
  END IF;
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'layer' AND table_name = 'road_frontage_building' AND column_name = 'create_date'
  ) THEN
    ALTER TABLE layer.road_frontage_building RENAME COLUMN create_date TO crea_ymd;
  END IF;
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'layer' AND table_name = 'road_frontage_building' AND column_name = 'create_user'
  ) THEN
    ALTER TABLE layer.road_frontage_building RENAME COLUMN create_user TO crea_nam;
  END IF;
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'layer' AND table_name = 'road_frontage_building' AND column_name = 'update_date'
  ) THEN
    ALTER TABLE layer.road_frontage_building RENAME COLUMN update_date TO upd_ymd;
  END IF;
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'layer' AND table_name = 'road_frontage_building' AND column_name = 'update_user'
  ) THEN
    ALTER TABLE layer.road_frontage_building RENAME COLUMN update_user TO upd_nam;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'layer' AND table_name = 'road_frontage_building' AND column_name = 'ftr_idn'
  ) THEN
    ALTER TABLE layer.road_frontage_building ADD COLUMN ftr_idn text;
  END IF;
  UPDATE layer.road_frontage_building
  SET ftr_idn = 'JD' || lpad(id::text, 4, '0')
  WHERE ftr_idn IS NULL OR btrim(ftr_idn) = '';
END
$align$;
`;

const ROAD_FRONTAGE_BUILDING_FTR_IDN_INDEX_SQL = `
CREATE UNIQUE INDEX IF NOT EXISTS road_frontage_building_ftr_idn_uidx
  ON layer.road_frontage_building (ftr_idn)
  WHERE ftr_idn IS NOT NULL AND btrim(ftr_idn) <> '';
`;

const ROAD_FRONTAGE_BUILDING_DETAIL_SQL = `
CREATE TABLE IF NOT EXISTS layer.road_frontage_building_detail (
  id SERIAL PRIMARY KEY,
  ftr_idn text NOT NULL,
  dong_no text,
  inst_ymd text,
  structure text,
  usage_type text,
  area_sqm text,
  loc_adr_r text,
  loc_adr_c text,
  bad_marks text,
  sort_no integer NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS road_frontage_building_detail_ftr_idn_idx
  ON layer.road_frontage_building_detail (ftr_idn);
COMMENT ON TABLE layer.road_frontage_building_detail IS '접도구역 건축물 내용';
`;

/** 건축물내용 컬럼을 수급 DBF명으로 맞춤 */
const ROAD_FRONTAGE_BUILDING_DETAIL_ALIGN_SQL = `
DO $align$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'layer' AND table_name = 'road_frontage_building_detail' AND column_name = 'installed_date'
  ) THEN
    ALTER TABLE layer.road_frontage_building_detail RENAME COLUMN installed_date TO inst_ymd;
  END IF;
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'layer' AND table_name = 'road_frontage_building_detail'
      AND column_name = 'dong_no' AND data_type = 'integer'
  ) THEN
    ALTER TABLE layer.road_frontage_building_detail
      ALTER COLUMN dong_no TYPE text USING NULLIF(dong_no::text, '');
  END IF;
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'layer' AND table_name = 'road_frontage_building_detail'
      AND column_name = 'area_sqm' AND data_type = 'double precision'
  ) THEN
    ALTER TABLE layer.road_frontage_building_detail
      ALTER COLUMN area_sqm TYPE text USING NULLIF(trim(to_char(area_sqm, 'FM999999999.999999')), '');
  END IF;
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'layer' AND table_name = 'road_frontage_building_detail' AND column_name = 'location_kind'
  ) THEN
    IF NOT EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'layer' AND table_name = 'road_frontage_building_detail' AND column_name = 'loc_adr_r'
    ) THEN
      ALTER TABLE layer.road_frontage_building_detail ADD COLUMN loc_adr_r text;
    END IF;
    IF NOT EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'layer' AND table_name = 'road_frontage_building_detail' AND column_name = 'loc_adr_c'
    ) THEN
      ALTER TABLE layer.road_frontage_building_detail ADD COLUMN loc_adr_c text;
    END IF;
    UPDATE layer.road_frontage_building_detail
    SET loc_adr_r = CASE WHEN location_kind = '도로예정지' THEN 'Y' ELSE loc_adr_r END,
        loc_adr_c = CASE WHEN location_kind = '접도구역' THEN 'Y' ELSE loc_adr_c END
    WHERE location_kind IS NOT NULL AND btrim(location_kind) <> '';
    ALTER TABLE layer.road_frontage_building_detail DROP COLUMN location_kind;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'layer' AND table_name = 'road_frontage_building_detail' AND column_name = 'ftr_idn'
  ) THEN
    ALTER TABLE layer.road_frontage_building_detail ADD COLUMN ftr_idn text;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'layer' AND table_name = 'road_frontage_building_detail' AND column_name = 'loc_adr_r'
  ) THEN
    ALTER TABLE layer.road_frontage_building_detail ADD COLUMN loc_adr_r text;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'layer' AND table_name = 'road_frontage_building_detail' AND column_name = 'loc_adr_c'
  ) THEN
    ALTER TABLE layer.road_frontage_building_detail ADD COLUMN loc_adr_c text;
  END IF;
  -- parent_id → ftr_idn 키로 전환
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'layer' AND table_name = 'road_frontage_building_detail' AND column_name = 'parent_id'
  ) THEN
    UPDATE layer.road_frontage_building_detail d
    SET ftr_idn = p.ftr_idn
    FROM layer.road_frontage_building p
    WHERE d.parent_id = p.id
      AND (d.ftr_idn IS NULL OR btrim(d.ftr_idn) = '')
      AND p.ftr_idn IS NOT NULL AND btrim(p.ftr_idn) <> '';
    ALTER TABLE layer.road_frontage_building_detail DROP CONSTRAINT IF EXISTS road_frontage_building_detail_parent_id_fkey;
    ALTER TABLE layer.road_frontage_building_detail DROP COLUMN parent_id;
  END IF;
  DELETE FROM layer.road_frontage_building_detail WHERE ftr_idn IS NULL OR btrim(ftr_idn) = '';
  BEGIN
    ALTER TABLE layer.road_frontage_building_detail ALTER COLUMN ftr_idn SET NOT NULL;
  EXCEPTION WHEN others THEN
    NULL;
  END;
END
$align$;
CREATE INDEX IF NOT EXISTS road_frontage_building_detail_ftr_idn_idx
  ON layer.road_frontage_building_detail (ftr_idn);
`;

const ROAD_FRONTAGE_BUILDING_CONFIRM_SQL = `
CREATE TABLE IF NOT EXISTS layer.road_frontage_building_confirm (
  id SERIAL PRIMARY KEY,
  ftr_idn text NOT NULL,
  check_ymd text,
  check_nam text,
  app_nam text,
  sort_no integer NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS road_frontage_building_confirm_ftr_idn_idx
  ON layer.road_frontage_building_confirm (ftr_idn);
COMMENT ON TABLE layer.road_frontage_building_confirm IS '접도구역 건축물 확인 결과';
`;

const ROAD_FRONTAGE_MARKER_SQL = `
CREATE TABLE IF NOT EXISTS layer.road_frontage_marker (
  id SERIAL PRIMARY KEY,
  road_type text,
  route_name text,
  geom geometry(MultiPoint, 5181)
);
CREATE INDEX IF NOT EXISTS road_frontage_marker_geom_gix
  ON layer.road_frontage_marker USING GIST (geom);
COMMENT ON TABLE layer.road_frontage_marker IS '접도구역 표주 관리대장';
`;

const ROAD_FRONTAGE_MARKER_ITEM_SQL = `
CREATE TABLE IF NOT EXISTS layer.road_frontage_marker_item (
  id SERIAL PRIMARY KEY,
  parent_id integer NOT NULL REFERENCES layer.road_frontage_marker (id) ON DELETE CASCADE,
  station_distance text,
  owner_name text,
  owner_address text,
  sign text,
  remark text,
  install_location text,
  land_category text,
  pnu text,
  geom geometry(Point, 5181)
);
CREATE INDEX IF NOT EXISTS road_frontage_marker_item_parent_id_idx
  ON layer.road_frontage_marker_item (parent_id);
CREATE INDEX IF NOT EXISTS road_frontage_marker_item_geom_gix
  ON layer.road_frontage_marker_item USING GIST (geom);
COMMENT ON TABLE layer.road_frontage_marker_item IS '접도구역 표주 점';
`;

/** 확인결과 컬럼을 수급 DBF명으로 맞춤 + ftr_idn 키 */
const ROAD_FRONTAGE_BUILDING_CONFIRM_ALIGN_SQL = `
DO $align$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'layer' AND table_name = 'road_frontage_building_confirm' AND column_name = 'confirm_date'
  ) THEN
    ALTER TABLE layer.road_frontage_building_confirm RENAME COLUMN confirm_date TO check_ymd;
  END IF;
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'layer' AND table_name = 'road_frontage_building_confirm' AND column_name = 'confirmer_name'
  ) THEN
    ALTER TABLE layer.road_frontage_building_confirm RENAME COLUMN confirmer_name TO check_nam;
  END IF;
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'layer' AND table_name = 'road_frontage_building_confirm' AND column_name = 'approver_name'
  ) THEN
    ALTER TABLE layer.road_frontage_building_confirm RENAME COLUMN approver_name TO app_nam;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'layer' AND table_name = 'road_frontage_building_confirm' AND column_name = 'ftr_idn'
  ) THEN
    ALTER TABLE layer.road_frontage_building_confirm ADD COLUMN ftr_idn text;
  END IF;
  IF EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'layer' AND table_name = 'road_frontage_building_confirm' AND column_name = 'parent_id'
  ) THEN
    UPDATE layer.road_frontage_building_confirm c
    SET ftr_idn = p.ftr_idn
    FROM layer.road_frontage_building p
    WHERE c.parent_id = p.id
      AND (c.ftr_idn IS NULL OR btrim(c.ftr_idn) = '')
      AND p.ftr_idn IS NOT NULL AND btrim(p.ftr_idn) <> '';
    ALTER TABLE layer.road_frontage_building_confirm DROP CONSTRAINT IF EXISTS road_frontage_building_confirm_parent_id_fkey;
    ALTER TABLE layer.road_frontage_building_confirm DROP COLUMN parent_id;
  END IF;
  DELETE FROM layer.road_frontage_building_confirm WHERE ftr_idn IS NULL OR btrim(ftr_idn) = '';
  BEGIN
    ALTER TABLE layer.road_frontage_building_confirm ALTER COLUMN ftr_idn SET NOT NULL;
  EXCEPTION WHEN others THEN
    NULL;
  END;
END
$align$;
CREATE INDEX IF NOT EXISTS road_frontage_building_confirm_ftr_idn_idx
  ON layer.road_frontage_building_confirm (ftr_idn);
`;

const WORK_UNIT_SQL = `
CREATE TABLE IF NOT EXISTS layer.work_unit (
  wu_key SERIAL PRIMARY KEY,
  work_name varchar NOT NULL,
  kind varchar NOT NULL,
  folder_name varchar NOT NULL,
  sr_key integer,
  wu_is_del boolean NOT NULL DEFAULT false,
  wu_create_date timestamp,
  wu_create_user varchar,
  wu_update_date timestamp,
  wu_update_user varchar
);
COMMENT ON TABLE layer.work_unit IS '영상작업단위';
`;

const FILE_UNIT_SQL = `
CREATE TABLE IF NOT EXISTS layer.file_unit (
  fu_key SERIAL PRIMARY KEY,
  wu_key integer NOT NULL,
  file_name varchar NOT NULL,
  relative_path varchar NOT NULL,
  media_type varchar NOT NULL,
  file_size bigint,
  x_5181 double precision,
  y_5181 double precision,
  geom geometry(Geometry, 5181),
  fu_is_del boolean NOT NULL DEFAULT false,
  fu_create_date timestamp,
  fu_create_user varchar,
  fu_update_date timestamp,
  fu_update_user varchar
);
CREATE INDEX IF NOT EXISTS file_unit_wu_key_idx ON layer.file_unit (wu_key);
CREATE INDEX IF NOT EXISTS file_unit_geom_gix ON layer.file_unit USING GIST (geom);
COMMENT ON TABLE layer.file_unit IS '영상작업단위파일';
`;

/** QGIS WFS 권한 — 사용자 키 + 레이어별 읽기·쓰기 */
const USER_LAYER_CONTROL_SQL = `
CREATE TABLE IF NOT EXISTS layer.user_layer_control (
  control_id SERIAL PRIMARY KEY,
  usr_id varchar NOT NULL,
  qgis_key varchar,
  CONSTRAINT user_layer_control_usr_id_unique UNIQUE (usr_id),
  CONSTRAINT user_layer_control_usr_id_fkey
    FOREIGN KEY (usr_id) REFERENCES public.usr(usr_id) ON DELETE CASCADE
);
CREATE UNIQUE INDEX IF NOT EXISTS user_layer_control_qgis_key_uidx
  ON layer.user_layer_control (qgis_key)
  WHERE qgis_key IS NOT NULL;
COMMENT ON TABLE layer.user_layer_control IS '사용자별 QGIS 레이어 권한 묶음';
`;

const LAYER_CONTROL_SQL = `
CREATE TABLE IF NOT EXISTS layer.layer_control (
  layer_control_id SERIAL PRIMARY KEY,
  control_id integer,
  layer_name varchar NOT NULL,
  can_read varchar,
  can_write varchar,
  CONSTRAINT uq_layer_control UNIQUE (control_id, layer_name)
);
CREATE INDEX IF NOT EXISTS layer_control_control_id_idx
  ON layer.layer_control (control_id);
COMMENT ON TABLE layer.layer_control IS 'QGIS 레이어별 읽기·쓰기 권한';
`;

/** scripts/sql/road_reward.sql 과 동일 컬럼 */
const ROAD_REWARD_SQL = `
CREATE TABLE IF NOT EXISTS layer.road_reward (
  ogc_fid SERIAL PRIMARY KEY,
  geom geometry(Geometry, 5181),
  name text,
  org text,
  policy text,
  unit text,
  detail text,
  budget_item text,
  stat_item text,
  appraisal1_name text,
  appraisal2_name text
);
CREATE INDEX IF NOT EXISTS road_reward_geom_idx
  ON layer.road_reward USING GIST (geom);
COMMENT ON TABLE layer.road_reward IS '보상편입용지';
`;

const ROAD_REWARD_PARCEL_SQL = `
CREATE TABLE IF NOT EXISTS layer.road_reward_parcel (
  ogc_fid SERIAL PRIMARY KEY,
  geom geometry(Geometry, 5181),
  reward_key integer NOT NULL,
  pnu text,
  eupmyeon_dong text,
  jibun_original text,
  jibun_included text,
  area_original double precision,
  area_included double precision,
  jimok text,
  appraisal1_value double precision,
  appraisal2_value double precision,
  applied_unit_price double precision,
  compensation_amount double precision,
  farming_compensation_amount double precision,
  obstacle_compensation_amount double precision,
  owner_address text,
  owner_name text,
  actual_owner text,
  actual_cultivator text,
  note text,
  CONSTRAINT road_reward_parcel_reward_ogc_fid_fkey
    FOREIGN KEY (reward_key) REFERENCES layer.road_reward (ogc_fid)
    ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS road_reward_parcel_reward_ogc_fid_idx
  ON layer.road_reward_parcel (reward_key);
CREATE INDEX IF NOT EXISTS road_reward_parcel_pnu_idx
  ON layer.road_reward_parcel (pnu);
CREATE INDEX IF NOT EXISTS road_reward_parcel_geom_idx
  ON layer.road_reward_parcel USING GIST (geom);
COMMENT ON TABLE layer.road_reward_parcel IS '보상편입용지 필지목록';
COMMENT ON COLUMN layer.road_reward_parcel.compensation_amount IS '토지보상금액(원)';
COMMENT ON COLUMN layer.road_reward_parcel.farming_compensation_amount IS '영농보상금액(원)';
COMMENT ON COLUMN layer.road_reward_parcel.obstacle_compensation_amount IS '지장물보상금액(원)';
COMMENT ON COLUMN layer.road_reward_parcel.actual_owner IS '실소유자';
COMMENT ON COLUMN layer.road_reward_parcel.actual_cultivator IS '실경작자';
`;

const CONS_DATA_AS_SQL = `
CREATE TABLE IF NOT EXISTS layer.cons_data_as (
  ogc_fid serial PRIMARY KEY,
  geom geometry(MultiPolygon, 5181),
  gkey_code text,
  cons_code text,
  river_type text,
  river_code text,
  river_name text,
  cons_name text,
  cons_locat text,
  cons_volum text,
  amount_pre text,
  amount_var text,
  amount_cha text,
  amount_aft text,
  cont_date text,
  start_date text,
  done_date text,
  sdone_date text,
  busin_name text,
  ceo_name text,
  busin_addr text,
  busin_phon text,
  direct_pos text,
  direct_nam text,
  reason text,
  descript text
);
CREATE INDEX IF NOT EXISTS cons_data_as_geom_gix ON layer.cons_data_as USING GIST (geom);
CREATE INDEX IF NOT EXISTS cons_data_as_cons_code_idx ON layer.cons_data_as (cons_code);
COMMENT ON TABLE layer.cons_data_as IS '공사대장';
`;

const CONS_DATA_SOLO_AS_SQL = `
CREATE TABLE IF NOT EXISTS layer.cons_data_solo_as (
  ogc_fid serial PRIMARY KEY,
  geom geometry(MultiPolygon, 5181),
  cons_code text,
  address text
);
CREATE INDEX IF NOT EXISTS cons_data_solo_as_geom_gix ON layer.cons_data_solo_as USING GIST (geom);
CREATE INDEX IF NOT EXISTS cons_data_solo_as_cons_code_idx ON layer.cons_data_solo_as (cons_code);
COMMENT ON TABLE layer.cons_data_solo_as IS '공사대장_개별';
COMMENT ON COLUMN layer.cons_data_solo_as.address IS '주소';
`;

const RADIATION_SHELTER_SQL = `
CREATE TABLE IF NOT EXISTS layer.radiation_shelter (
  id SERIAL PRIMARY KEY,
  ftn_nm text,
  addr text,
  actc_tnop integer,
  remark text,
  geom geometry(Point, 5181)
);
CREATE INDEX IF NOT EXISTS radiation_shelter_ftn_nm_idx ON layer.radiation_shelter (ftn_nm);
CREATE INDEX IF NOT EXISTS radiation_shelter_addr_idx ON layer.radiation_shelter (addr);
COMMENT ON TABLE layer.radiation_shelter IS '방사선 대피소';
`;

const WATER_PLAY_SIGN_SQL = `
CREATE TABLE IF NOT EXISTS layer.water_play_sign (
  id SERIAL PRIMARY KEY,
  sido text,
  sgg text,
  addr text,
  addr_detail text,
  gubun text,
  is_warnig text,
  safebox_cnt integer,
  sign_cnt integer,
  remark text,
  geom public.geometry(MultiPolygon, 5181)
);
CREATE INDEX IF NOT EXISTS water_play_sign_addr_idx ON layer.water_play_sign (addr);
CREATE INDEX IF NOT EXISTS water_play_sign_geom_gix ON layer.water_play_sign USING GIST (geom);
COMMENT ON TABLE layer.water_play_sign IS '물놀이 표지판';
`;

const WATER_PLAY_BOX_LIST_SQL = `
CREATE TABLE IF NOT EXISTS layer.water_play_box_list (
  fid SERIAL PRIMARY KEY,
  id integer NOT NULL REFERENCES layer.water_play_sign (id) ON DELETE CASCADE,
  addr text,
  geom geometry(Point, 5181)
);
CREATE INDEX IF NOT EXISTS water_play_box_list_parent_idx ON layer.water_play_box_list (id);
CREATE INDEX IF NOT EXISTS water_play_box_list_geom_gix ON layer.water_play_box_list USING GIST (geom);
COMMENT ON TABLE layer.water_play_box_list IS '물놀이 구조함';
COMMENT ON COLUMN layer.water_play_box_list.fid IS '키';
COMMENT ON COLUMN layer.water_play_box_list.id IS '관리 구간';
COMMENT ON COLUMN layer.water_play_box_list.addr IS '주소';
COMMENT ON COLUMN layer.water_play_box_list.geom IS '위치';
`;

const WATER_PLAY_SIGN_LIST_SQL = `
CREATE TABLE IF NOT EXISTS layer.water_play_sign_list (
  fid SERIAL PRIMARY KEY,
  id integer NOT NULL REFERENCES layer.water_play_sign (id) ON DELETE CASCADE,
  addr text,
  geom geometry(Point, 5181)
);
CREATE INDEX IF NOT EXISTS water_play_sign_list_parent_idx ON layer.water_play_sign_list (id);
CREATE INDEX IF NOT EXISTS water_play_sign_list_geom_gix ON layer.water_play_sign_list USING GIST (geom);
COMMENT ON TABLE layer.water_play_sign_list IS '물놀이 표지판 위치';
COMMENT ON COLUMN layer.water_play_sign_list.fid IS '키';
COMMENT ON COLUMN layer.water_play_sign_list.id IS '관리 구간';
COMMENT ON COLUMN layer.water_play_sign_list.addr IS '주소';
COMMENT ON COLUMN layer.water_play_sign_list.geom IS '위치';
`;

const WATER_PLAY_SIGN_LAYER_COLUMNS: Array<{ name: string; ddl: string }> = [
  { name: 'sido', ddl: 'text' },
  { name: 'sgg', ddl: 'text' },
  { name: 'addr_detail', ddl: 'text' },
  { name: 'gubun', ddl: 'text' },
  { name: 'is_warnig', ddl: 'text' },
  { name: 'safebox_cnt', ddl: 'integer' },
  { name: 'sign_cnt', ddl: 'integer' },
];

const CONS_ALERT_SETTING_SQL = `
CREATE TABLE IF NOT EXISTS layer.cons_alert_setting (
  id SERIAL PRIMARY KEY,
  kind varchar(8) NOT NULL,
  cons_code varchar(64) NOT NULL,
  cycle_on boolean NOT NULL DEFAULT true,
  cycle_years integer NOT NULL DEFAULT 1,
  cycle_end varchar(10) NOT NULL DEFAULT '',
  done_before_days integer NOT NULL DEFAULT 30,
  done_before_on boolean NOT NULL DEFAULT true,
  done_after_days integer NOT NULL DEFAULT 7,
  done_after_on boolean NOT NULL DEFAULT false,
  start_before_days integer NOT NULL DEFAULT 14,
  start_before_on boolean NOT NULL DEFAULT true,
  start_after_days integer NOT NULL DEFAULT 7,
  start_after_on boolean NOT NULL DEFAULT false,
  updated_by varchar(64) NOT NULL DEFAULT '',
  updated_at timestamp NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS cons_alert_setting_kind_code_uidx
  ON layer.cons_alert_setting (kind, cons_code);
COMMENT ON TABLE layer.cons_alert_setting IS '상하수도 공사대장 알림설정';
`;

const VILLAGE_PATROL_SQL = `
CREATE TABLE IF NOT EXISTS layer.village_patrol (
  id SERIAL PRIMARY KEY,
  eup text NOT NULL DEFAULT '',
  village text NOT NULL DEFAULT '',
  team text NOT NULL DEFAULT 'A조',
  name text NOT NULL DEFAULT '',
  affiliation text NOT NULL DEFAULT '',
  phone text NOT NULL DEFAULT '',
  note text NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS village_patrol_place_idx
  ON layer.village_patrol (eup, village, team);
CREATE INDEX IF NOT EXISTS village_patrol_phone_idx
  ON layer.village_patrol (phone);
COMMENT ON TABLE layer.village_patrol IS '마을순찰대 편성 명단';
`;

const RD_WORK_TARGET_REVIEW_SQL = `
CREATE TABLE IF NOT EXISTS layer.rd_work_target_review (
  id serial4 PRIMARY KEY,
  seq_no integer,
  title varchar,
  criteria varchar,
  law varchar,
  timing varchar,
  tgt_content varchar,
  impl_org varchar,
  remark varchar,
  formula jsonb
);
CREATE INDEX IF NOT EXISTS rd_work_target_review_seq_no_idx
  ON layer.rd_work_target_review (seq_no);
COMMENT ON TABLE layer.rd_work_target_review IS '대상여부 검토';
COMMENT ON COLUMN layer.rd_work_target_review.id IS '키';
COMMENT ON COLUMN layer.rd_work_target_review.seq_no IS '번호';
COMMENT ON COLUMN layer.rd_work_target_review.title IS '제목';
COMMENT ON COLUMN layer.rd_work_target_review.criteria IS '기준';
COMMENT ON COLUMN layer.rd_work_target_review.law IS '법령';
COMMENT ON COLUMN layer.rd_work_target_review.timing IS '수행시기';
COMMENT ON COLUMN layer.rd_work_target_review.tgt_content IS '대상기준 내용';
COMMENT ON COLUMN layer.rd_work_target_review.impl_org IS '시행주체';
COMMENT ON COLUMN layer.rd_work_target_review.remark IS '비고';
COMMENT ON COLUMN layer.rd_work_target_review.formula IS '계산식';
`;

const RD_HBOOK_MAT_SQL = `
CREATE TABLE IF NOT EXISTS layer.rd_hbook_mat (
  id serial4 PRIMARY KEY,
  seq_no integer,
  category varchar,
  title varchar,
  remark varchar,
  mat_url varchar,
  xml_url varchar,
  orig_url varchar
);
CREATE INDEX IF NOT EXISTS rd_hbook_mat_seq_no_idx
  ON layer.rd_hbook_mat (seq_no);
COMMENT ON TABLE layer.rd_hbook_mat IS '설계실무요령 자료';
COMMENT ON COLUMN layer.rd_hbook_mat.id IS '키';
COMMENT ON COLUMN layer.rd_hbook_mat.seq_no IS '번호';
COMMENT ON COLUMN layer.rd_hbook_mat.category IS '분류';
COMMENT ON COLUMN layer.rd_hbook_mat.title IS '제목';
COMMENT ON COLUMN layer.rd_hbook_mat.remark IS '비고';
COMMENT ON COLUMN layer.rd_hbook_mat.mat_url IS '자료 링크';
COMMENT ON COLUMN layer.rd_hbook_mat.xml_url IS '자료 xml';
COMMENT ON COLUMN layer.rd_hbook_mat.orig_url IS '원문';
`;

const GSAN_JJG_EXCEL_SQL = `
CREATE TABLE IF NOT EXISTS layer.gsan_jjg_excel (
  id SERIAL PRIMARY KEY,
  ogc_fid integer,
  seq_no text NOT NULL,
  code text NOT NULL,
  route_nm text,
  category text,
  bike_kind text,
  road_kind text,
  install_side text,
  length_km text,
  boundary_pos text,
  priority text,
  goal text,
  safety_check text,
  history text
);
CREATE UNIQUE INDEX IF NOT EXISTS gsan_jjg_excel_seq_code_uidx ON layer.gsan_jjg_excel (seq_no, code);
CREATE INDEX IF NOT EXISTS gsan_jjg_excel_fid_idx ON layer.gsan_jjg_excel (ogc_fid);
COMMENT ON TABLE layer.gsan_jjg_excel IS '자전거도로 정비내역';
COMMENT ON COLUMN layer.gsan_jjg_excel.ogc_fid IS '자전거도로 구간 번호';
COMMENT ON COLUMN layer.gsan_jjg_excel.seq_no IS '일련번호';
COMMENT ON COLUMN layer.gsan_jjg_excel.code IS '노선코드';
COMMENT ON COLUMN layer.gsan_jjg_excel.route_nm IS '노선명';
COMMENT ON COLUMN layer.gsan_jjg_excel.category IS '구분';
COMMENT ON COLUMN layer.gsan_jjg_excel.bike_kind IS '자전거도로 유형';
COMMENT ON COLUMN layer.gsan_jjg_excel.road_kind IS '도로 유형';
COMMENT ON COLUMN layer.gsan_jjg_excel.install_side IS '도로 양측 설치 유무';
COMMENT ON COLUMN layer.gsan_jjg_excel.length_km IS '연장(km)';
COMMENT ON COLUMN layer.gsan_jjg_excel.boundary_pos IS '분리형 경계 도로 위치';
COMMENT ON COLUMN layer.gsan_jjg_excel.priority IS '정비 우선순위';
COMMENT ON COLUMN layer.gsan_jjg_excel.goal IS '정비 목표';
COMMENT ON COLUMN layer.gsan_jjg_excel.safety_check IS '안전점검';
COMMENT ON COLUMN layer.gsan_jjg_excel.history IS '정비내역';
`;

const LAND_PRICE_MEMO_SQL = `
CREATE TABLE IF NOT EXISTS layer.land_price_memo (
  memo_key SERIAL PRIMARY KEY,
  pnu text NOT NULL,
  memo_contents text NOT NULL DEFAULT '',
  memo_create_date timestamp NOT NULL DEFAULT now(),
  memo_create_user text,
  memo_is_del boolean NOT NULL DEFAULT false
);
CREATE INDEX IF NOT EXISTS land_price_memo_pnu_idx ON layer.land_price_memo (pnu);
COMMENT ON TABLE layer.land_price_memo IS '개별공시지가 필지 메모';
COMMENT ON COLUMN layer.land_price_memo.pnu IS '필지번호';
COMMENT ON COLUMN layer.land_price_memo.memo_contents IS '내용';
COMMENT ON COLUMN layer.land_price_memo.memo_create_date IS '작성일시';
COMMENT ON COLUMN layer.land_price_memo.memo_create_user IS '작성자 아이디';
COMMENT ON COLUMN layer.land_price_memo.memo_is_del IS '삭제여부';
`;

/** 기존 중복 정리 후 편성 유니크 인덱스 확보 */
async function ensureVillagePatrolAssignmentUnique(result: EnsureResult): Promise<void> {
  const fq = 'layer.village_patrol';
  try {
    if ((await tableExists('layer', 'village_patrol')) !== 'BASE TABLE') return;

    await db.execute(
      sql.raw(`
        DELETE FROM layer.village_patrol a
        USING layer.village_patrol b
        WHERE a.id > b.id
          AND a.eup = b.eup
          AND a.village = b.village
          AND a.team = b.team
          AND a.name = b.name
          AND a.phone = b.phone
      `)
    );

    await db.execute(
      sql.raw(`
        CREATE UNIQUE INDEX IF NOT EXISTS village_patrol_assignment_uidx
          ON layer.village_patrol (eup, village, team, name, phone)
      `)
    );
    result.created.push(`${fq}.village_patrol_assignment_uidx`);
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    result.errors.push(`${fq}.assignment_uidx: ${msg}`);
  }
}

function memoCreateSql(tableName: string): string {
  const t = tableName.replace(/"/g, '""');
  return `
CREATE TABLE IF NOT EXISTS layer."${t}" (
  memo_key SERIAL PRIMARY KEY,
  geom geometry(Point, 5181),
  address text,
  memo_title text,
  memo_contents text,
  memo_create_date text,
  memo_create_user text,
  memo_create_group text,
  memo_is_del boolean DEFAULT false
);
CREATE INDEX IF NOT EXISTS "${t}_geom_gix" ON layer."${t}" USING GIST (geom);
COMMENT ON TABLE layer."${t}" IS '메모';
`;
}

function quoteSqlIdent(name: string): string {
  return `"${String(name).replace(/"/g, '""')}"`;
}

/** 하천·도로 공통 점용 본표 — 연결 설정의 공통 칸(글자) + 추가속성(extra) */
function occupationCommonMainSql(binding: OccupationLedgerBinding): string {
  const t = binding.mainTable;
  const f = binding.fields;
  const cols = [
    f.mgmtField,
    f.permitField,
    f.permitDateField,
    f.nameField,
    f.placeField,
    f.purposeField,
    f.startField,
    f.endField,
    f.areaField,
    f.ownerNameField,
    f.ownerAddrField,
    f.stateField,
    f.remarkField,
  ].filter((c): c is string => Boolean(c) && c !== 'ogc_fid');
  return `
CREATE TABLE IF NOT EXISTS layer.${quoteSqlIdent(t)} (
  ogc_fid serial PRIMARY KEY,
${[...new Set(cols)].map((c) => `  ${quoteSqlIdent(c)} text,`).join('\n')}
  extra jsonb,
  geom geometry(MultiPolygon, 5181)
);
CREATE INDEX IF NOT EXISTS ${quoteSqlIdent(`${t}_geom_gix`)} ON layer.${quoteSqlIdent(t)} USING GIST (geom);
CREATE INDEX IF NOT EXISTS ${quoteSqlIdent(`${t}_${f.keyField}_idx`)} ON layer.${quoteSqlIdent(t)} (${quoteSqlIdent(f.keyField)});
CREATE INDEX IF NOT EXISTS ${quoteSqlIdent(`${t}_${f.permitField}_idx`)} ON layer.${quoteSqlIdent(t)} (${quoteSqlIdent(f.permitField)});
COMMENT ON TABLE layer.${quoteSqlIdent(t)} IS '공통 점용대장 (${binding.title})';
`;
}

/** 하천·도로 공통 점용 필지·물건지 — 본표 키(관리번호) 연결 칸 + 주소(또는 읍면동·리·지번) + 추가속성 */
function occupationCommonChildSql(
  binding: OccupationLedgerBinding,
  tableName: string,
  comment: string
): string {
  const f = binding.fields;
  const addressCols =
    f.childAddressPartFields && f.childAddressPartFields.length > 0
      ? f.childAddressPartFields
      : [f.childAddressField];
  return `
CREATE TABLE IF NOT EXISTS layer.${quoteSqlIdent(tableName)} (
  ogc_fid serial PRIMARY KEY,
  ${quoteSqlIdent(f.childParentField)} text,
${addressCols.map((c) => `  ${quoteSqlIdent(c)} text,`).join('\n')}
  extra jsonb,
  geom geometry(MultiPolygon, 5181)
);
CREATE INDEX IF NOT EXISTS ${quoteSqlIdent(`${tableName}_${f.childParentField}_idx`)} ON layer.${quoteSqlIdent(tableName)} (${quoteSqlIdent(f.childParentField)});
CREATE INDEX IF NOT EXISTS ${quoteSqlIdent(`${tableName}_geom_gix`)} ON layer.${quoteSqlIdent(tableName)} USING GIST (geom);
COMMENT ON TABLE layer.${quoteSqlIdent(tableName)} IS '${comment.replace(/'/g, "''")}';
`;
}

/** 점용 변동사항 — 일자·구분·내용 (도형 없음) */
function occupationChangeChildSql(
  binding: OccupationLedgerBinding,
  tableName: string
): string {
  const parent = binding.fields.childParentField;
  return `
CREATE TABLE IF NOT EXISTS layer.${quoteSqlIdent(tableName)} (
  ogc_fid serial PRIMARY KEY,
  ${quoteSqlIdent(parent)} text,
  chg_ymd text,
  chg_gbn text,
  chg_cnt text,
  sort_no integer
);
CREATE INDEX IF NOT EXISTS ${quoteSqlIdent(`${tableName}_${parent}_idx`)} ON layer.${quoteSqlIdent(tableName)} (${quoteSqlIdent(parent)});
COMMENT ON TABLE layer.${quoteSqlIdent(tableName)} IS '${`${binding.title} 변동사항`.replace(/'/g, "''")}';
`;
}

/** 점용 허가조건·이행상황 (도형 없음) */
function occupationConditionChildSql(
  binding: OccupationLedgerBinding,
  tableName: string
): string {
  const parent = binding.fields.childParentField;
  return `
CREATE TABLE IF NOT EXISTS layer.${quoteSqlIdent(tableName)} (
  ogc_fid serial PRIMARY KEY,
  ${quoteSqlIdent(parent)} text,
  cnd_txt text,
  impl_txt text,
  sort_no integer
);
CREATE INDEX IF NOT EXISTS ${quoteSqlIdent(`${tableName}_${parent}_idx`)} ON layer.${quoteSqlIdent(tableName)} (${quoteSqlIdent(parent)});
COMMENT ON TABLE layer.${quoteSqlIdent(tableName)} IS '${`${binding.title} 허가조건·이행상황`.replace(/'/g, "''")}';
`;
}


function occupationLedgerMainSql(prefix: string): string {
  const t = `${prefix}_occupationledger`;
  return `
CREATE TABLE IF NOT EXISTS layer.${t} (
  ogc_fid serial PRIMARY KEY,
  id text,
  work_name text,
  occup_place text,
  occup_purpose text,
  perm_start_date date,
  perm_end_date date,
  perm_area text,
  permit_no text,
  permit_date date,
  occup_name text,
  occup_phone text,
  applicant_addr text,
  manage_name text,
  state text,
  remark text,
  geom geometry(MultiPolygon, 5181)
);
CREATE INDEX IF NOT EXISTS ${t}_geom_gix ON layer.${t} USING GIST (geom);
CREATE INDEX IF NOT EXISTS ${t}_permit_no_idx ON layer.${t} (permit_no);
COMMENT ON TABLE layer.${t} IS '공통 점용대장';
`;
}

function occupationLedgerChildSql(tableName: string, comment: string): string {
  const t = tableName.replace(/"/g, '');
  return `
CREATE TABLE IF NOT EXISTS layer.${t} (
  ogc_fid serial PRIMARY KEY,
  permit_no text,
  id text,
  occup_place text,
  geom geometry(MultiPolygon, 5181)
);
CREATE INDEX IF NOT EXISTS ${t}_permit_no_idx ON layer.${t} (permit_no);
CREATE INDEX IF NOT EXISTS ${t}_geom_gix ON layer.${t} USING GIST (geom);
COMMENT ON TABLE layer.${t} IS '${comment.replace(/'/g, "''")}';
`;
}

/** scripts/sql/ngl_fee_list.sql 과 동일 컬럼 — water|road|public 접두 */
function nglFeeListSql(tableName: string): string {
  const t = tableName.replace(/"/g, '');
  const uq = `${t}_lvy_rcvmt_key`;
  return `
CREATE TABLE IF NOT EXISTS layer.${t} (
  id bigserial PRIMARY KEY,
  fee_status text NOT NULL CHECK (fee_status IN ('미납', '수납')),
  geom geometry(MultiPolygon, 5181),
  sgb_cd text,
  lvy_key text,
  dpt_nm text,
  dpt_cd text,
  fyr text,
  act_se_cd text,
  rprs_txm_cd text,
  rprs_txm_nm text,
  lvy_no text,
  itm_sn text,
  pyr_no text,
  pyr_nm text,
  pyr_addr text,
  lvy_ymd text,
  frst_pid_ymd text,
  gl_nm text,
  gl_mng_no text,
  gl_addr text,
  vtlac_bank_nm1 text,
  vr_actno1 text,
  vtlac_bank_nm2 text,
  vr_actno2 text,
  vtlac_bank_nm3 text,
  vr_actno3 text,
  vtlac_bank_nm4 text,
  vr_actno4 text,
  vtlac_bank_nm5 text,
  vr_actno5 text,
  vtlac_bank_nm6 text,
  vr_actno6 text,
  vtlac_bank_nm7 text,
  vr_actno7 text,
  vtlac_bank_nm8 text,
  vr_actno8 text,
  vtlac_bank_nm9 text,
  vr_actno9 text,
  vtlac_bank_nm10 text,
  vr_actno10 text,
  vtlac_bank_nm11 text,
  vr_actno11 text,
  vtlac_bank_nm12 text,
  vr_actno12 text,
  vtlac_bank_nm13 text,
  vr_actno13 text,
  vtlac_bank_nm14 text,
  vr_actno14 text,
  vtlac_bank_nm15 text,
  vr_actno15 text,
  vtlac_bank_nm16 text,
  vr_actno16 text,
  vtlac_bank_nm17 text,
  vr_actno17 text,
  vtlac_bank_nm18 text,
  vr_actno18 text,
  vtlac_bank_nm19 text,
  vr_actno19 text,
  vtlac_bank_nm20 text,
  vr_actno20 text,
  epay_no text,
  ledger_no text,
  acct_itm_cd text,
  sgb_nm text,
  rcvmt_se_nm text,
  szr_se_nm text,
  pyr_se_cd text,
  pyr_mng_no text,
  pyr_addr_sn text,
  pyr_stt_cd text,
  pyr_stt_nm text,
  zip text,
  lotno_road_addr_se_cd text,
  pyr_cnpc_no text,
  pyr_mbl_cnpc_no text,
  lvy_se_cd text,
  last_pid_ymd text,
  pid_af_ymd text,
  pid_af_amt bigint,
  frst_pct_amt bigint,
  lvy_stt_se_nm text,
  last_pct_amt bigint,
  last_adtn_amt bigint,
  last_itm_intr_amt bigint,
  itm_se_nm text,
  unty_lvy_data_se_nm text,
  gl_lotno_road_addr_se_cd text,
  gl_zip text,
  mng_item_sn1 text,
  mng_item_sn2 text,
  mng_item_sn3 text,
  mng_item_sn4 text,
  mng_item_sn5 text,
  mng_item_sn6 text,
  arr_rsn_cd text,
  arr_rsn_nm text,
  dft_se_nm text,
  pyr_eml_addr text,
  auto_pay_se_cd text,
  rdt_se_nm text,
  rpm_szr_vhrno text,
  unty_rprs_key text,
  spac_biz_cd text,
  rcvmt_sn text,
  rcvmt_ymd text,
  rcvmt_pct_amt bigint,
  rcvmt_adtn_amt bigint,
  itm_intr_amt bigint,
  rcvmt_bank text,
  rcvmt_ty_cd text,
  rcvmt_ty_nm text,
  act_ymd text,
  pmk_ymd text,
  rcvmt_se_cd text,
  rcvmt_stt_se_cd text,
  taxn_no text,
  sync_status text,
  synced_at timestamptz,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now(),
  CONSTRAINT ${uq} UNIQUE (lvy_key, rcvmt_sn)
);
CREATE INDEX IF NOT EXISTS ${t}_fee_status_idx ON layer.${t} (fee_status);
CREATE INDEX IF NOT EXISTS ${t}_geom_gix ON layer.${t} USING GIST (geom);
CREATE INDEX IF NOT EXISTS ${t}_lvy_no_idx ON layer.${t} (lvy_no);
CREATE INDEX IF NOT EXISTS ${t}_ledger_no_idx ON layer.${t} (ledger_no);
COMMENT ON TABLE layer.${t} IS '점사용료 미납·수납 통합';
`;
}

function fmsFacilitySql(tableName: string): string {
  const t = tableName.replace(/"/g, '');
  const uq = `${t}_facil_no_key`;
  return `
CREATE TABLE IF NOT EXISTS layer.${t} (
  id bigserial PRIMARY KEY,
  facil_no text,
  facil_nm text,
  mng_no text,
  mng_main_cd text,
  permit_org_cd text,
  facil_owner text,
  route_class text,
  route_detail text,
  facil_class text,
  facil_gbn text,
  facil_kind text,
  facil_desc_cd text,
  addr_sido text,
  addr_gugun text,
  addr_dong text,
  addr_detail text,
  cpl_ymd text,
  temp_ymd text,
  rsp_to_ymd text,
  design_ymd_from text,
  design_ymd_to text,
  designer_nm text,
  const_ymd_from text,
  const_ymd_to text,
  constractor_cd text,
  constractor_nm text,
  const_amt text,
  spv_ymd_from text,
  spv_ymd_to text,
  supervisor_nm text,
  const_order_cd text,
  const_order_nm text,
  const_nm text,
  const_spvsr_nm text,
  dsn_book_st_yn text,
  eq_dsn_app_yn text,
  gam_reason_cd text,
  whl_pht_file_ct text,
  etc_pht_file_ct text,
  upper_no text,
  lnk_facil_no text,
  etc_remark text,
  addr_full text,
  geom geometry(MultiPolygon, 5181),
  sync_status text,
  synced_at timestamptz,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now(),
  CONSTRAINT ${uq} UNIQUE (facil_no)
);
CREATE INDEX IF NOT EXISTS ${t}_facil_no_idx ON layer.${t} (facil_no);
CREATE INDEX IF NOT EXISTS ${t}_facil_nm_idx ON layer.${t} (facil_nm);
CREATE INDEX IF NOT EXISTS ${t}_geom_gix ON layer.${t} USING GIST (geom);
COMMENT ON TABLE layer.${t} IS 'FMS 시설물관리대장';
`;
}

function fmsInspectionSql(tableName: string): string {
  const t = tableName.replace(/"/g, '');
  const uq = `${t}_facil_dign_key`;
  return `
CREATE TABLE IF NOT EXISTS layer.${t} (
  id bigserial PRIMARY KEY,
  facil_no text,
  dign_seq text,
  start_ymd text,
  end_ymd text,
  dign_gbn text,
  regular_gbn text,
  rep_engineer_nm text,
  dign_amt text,
  state_grade text,
  dign_content text,
  amend_content text,
  wrt_ymd text,
  wrt_person_nm text,
  sync_status text,
  synced_at timestamptz,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now(),
  CONSTRAINT ${uq} UNIQUE (facil_no, dign_seq)
);
CREATE INDEX IF NOT EXISTS ${t}_facil_no_idx ON layer.${t} (facil_no);
COMMENT ON TABLE layer.${t} IS 'FMS 점검진단실적';
`;
}

/** public→layer 이동 후 geom 컬럼·인덱스·좌표 백필 */
async function ensureFileUnitGeom(result: EnsureResult): Promise<void> {
  const fq = 'layer.file_unit';
  try {
    if ((await tableExists('layer', 'file_unit')) !== 'BASE TABLE') return;

    if (!(await columnExists('layer', 'file_unit', 'geom'))) {
      await db.execute(
        sql.raw(`ALTER TABLE layer.file_unit ADD COLUMN geom geometry(Geometry, 5181)`)
      );
      result.created.push(`${fq}.geom`);
    }

    await db.execute(
      sql.raw(`
        DO $$
        BEGIN
          IF EXISTS (
            SELECT 1 FROM geometry_columns
            WHERE f_table_schema = 'layer'
              AND f_table_name = 'file_unit'
              AND f_geometry_column = 'geom'
              AND upper(type) = 'POINT'
          ) THEN
            EXECUTE 'DROP INDEX IF EXISTS layer.file_unit_geom_gix';
            EXECUTE 'DROP INDEX IF EXISTS public.file_unit_geom_gix';
            EXECUTE 'ALTER TABLE layer.file_unit ALTER COLUMN geom TYPE geometry(Geometry, 5181) USING geom::geometry(Geometry, 5181)';
            EXECUTE 'CREATE INDEX IF NOT EXISTS file_unit_geom_gix ON layer.file_unit USING GIST (geom)';
          END IF;
        END $$;
      `)
    );

    await db.execute(
      sql.raw(`
        UPDATE layer.file_unit
        SET geom = ST_SetSRID(ST_MakePoint(x_5181, y_5181), 5181)
        WHERE geom IS NULL
          AND x_5181 IS NOT NULL
          AND y_5181 IS NOT NULL
      `)
    );

    await db.execute(
      sql.raw(`CREATE INDEX IF NOT EXISTS file_unit_wu_key_idx ON layer.file_unit (wu_key)`)
    );
    await db.execute(
      sql.raw(`CREATE INDEX IF NOT EXISTS file_unit_geom_gix ON layer.file_unit USING GIST (geom)`)
    );
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    result.errors.push(`${fq}.geom: ${msg}`);
  }
}

export async function ensureRoadUseLedgerTables(result?: EnsureResult): Promise<EnsureResult> {
  const out: EnsureResult = result ?? { created: [], moved: [], existed: [], errors: [] };
  await ensureSchemaLayer();
  await ensureBaseTable({
    table: 'road_use_ledger',
    createSql: ROAD_USE_LEDGER_SQL,
    result: out,
  });
  await ensureBaseTable({
    table: 'road_use_ledger_jijuk',
    createSql: ROAD_USE_LEDGER_JIJUK_SQL,
    result: out,
  });
  return out;
}

export async function ensureRoadFrontageBuildingTables(result?: EnsureResult): Promise<EnsureResult> {
  const out: EnsureResult = result ?? { created: [], moved: [], existed: [], errors: [] };
  await ensureSchemaLayer();
  await ensureBaseTable({
    table: 'road_frontage_building',
    createSql: ROAD_FRONTAGE_BUILDING_SQL,
    result: out,
  });
  try {
    // DO 블록은 ';' 분할하면 깨지므로 pool로 한 번에 실행
    await pool.query(ROAD_FRONTAGE_BUILDING_ALIGN_SQL);
    await pool.query(ROAD_FRONTAGE_BUILDING_FTR_IDN_INDEX_SQL);
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    out.errors.push(`layer.road_frontage_building align: ${msg}`);
  }
  await ensureBaseTable({
    table: 'road_frontage_building_detail',
    createSql: ROAD_FRONTAGE_BUILDING_DETAIL_SQL,
    result: out,
  });
  try {
    await pool.query(ROAD_FRONTAGE_BUILDING_DETAIL_ALIGN_SQL);
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    out.errors.push(`layer.road_frontage_building_detail align: ${msg}`);
  }
  await ensureBaseTable({
    table: 'road_frontage_building_confirm',
    createSql: ROAD_FRONTAGE_BUILDING_CONFIRM_SQL,
    result: out,
  });
  await ensureRoadFrontageBuildingColumns(out);
  try {
    await pool.query(ROAD_FRONTAGE_BUILDING_CONFIRM_ALIGN_SQL);
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    out.errors.push(`layer.road_frontage_building_confirm align: ${msg}`);
  }
  try {
    await pool.query(`DROP TABLE IF EXISTS layer.road_frontage_building_attach`);
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    out.errors.push(`layer.road_frontage_building_attach drop: ${msg}`);
  }
  return out;
}

export async function ensureRoadFrontageMarkerTables(result?: EnsureResult): Promise<EnsureResult> {
  const out: EnsureResult = result ?? { created: [], moved: [], existed: [], errors: [] };
  await ensureSchemaLayer();
  await ensureBaseTable({
    table: 'road_frontage_marker',
    createSql: ROAD_FRONTAGE_MARKER_SQL,
    result: out,
  });
  await ensureBaseTable({
    table: 'road_frontage_marker_item',
    createSql: ROAD_FRONTAGE_MARKER_ITEM_SQL,
    result: out,
  });
  const markerParentCols: Array<{ name: string; ddl: string }> = [
    { name: 'geom', ddl: 'geometry(MultiPoint, 5181)' },
  ];
  for (const col of markerParentCols) {
    try {
      if (await columnExists('layer', 'road_frontage_marker', col.name)) continue;
      await db.execute(
        sql.raw(`ALTER TABLE layer.road_frontage_marker ADD COLUMN ${col.name} ${col.ddl}`)
      );
      out.created.push(`layer.road_frontage_marker.${col.name}`);
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      out.errors.push(`layer.road_frontage_marker.${col.name}: ${msg}`);
    }
  }
  try {
    await db.execute(
      sql.raw(
        `CREATE INDEX IF NOT EXISTS road_frontage_marker_geom_gix
         ON layer.road_frontage_marker USING GIST (geom)`
      )
    );
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    out.errors.push(`layer.road_frontage_marker_geom_gix: ${msg}`);
  }
  const markerItemCols: Array<{ name: string; ddl: string }> = [
    { name: 'install_location', ddl: 'text' },
    { name: 'land_category', ddl: 'text' },
    { name: 'pnu', ddl: 'text' },
    { name: 'geom', ddl: 'geometry(Point, 5181)' },
  ];
  for (const col of markerItemCols) {
    try {
      if (await columnExists('layer', 'road_frontage_marker_item', col.name)) continue;
      await db.execute(
        sql.raw(`ALTER TABLE layer.road_frontage_marker_item ADD COLUMN ${col.name} ${col.ddl}`)
      );
      out.created.push(`layer.road_frontage_marker_item.${col.name}`);
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      out.errors.push(`layer.road_frontage_marker_item.${col.name}: ${msg}`);
    }
  }
  try {
    await db.execute(
      sql.raw(
        `CREATE INDEX IF NOT EXISTS road_frontage_marker_item_geom_gix
         ON layer.road_frontage_marker_item USING GIST (geom)`
      )
    );
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    out.errors.push(`layer.road_frontage_marker_item_geom_gix: ${msg}`);
  }
  return out;
}

/** 국공유지(예전 칸 이름 그대로 쓰는 점용대장) 접두 */
const LEGACY_OCCUPATION_PREFIXES = ['public'] as const;
/** 받은 원천자료 기준 공통 칸 점용대장 */
const COMMON_OCCUPATION_SER_ENGS = ['waterOccupationLedger', 'roadOccupationLedger'] as const;

/** 기존 필지·물건지 테이블에 허가번호 컬럼 보강 (CREATE IF NOT EXISTS 로는 안 붙음) — 국공유지만 */
async function ensureOccupationLedgerChildPermitNo(result: EnsureResult): Promise<void> {
  for (const prefix of LEGACY_OCCUPATION_PREFIXES) {
    const base = `${prefix}_occupationledger`;
    for (const suffix of ['_jijuk', '_mgj'] as const) {
      const table = `${base}${suffix}`;
      const fq = `layer.${table}`;
      try {
        if ((await tableExists('layer', table)) !== 'BASE TABLE') continue;
        if (!(await columnExists('layer', table, 'permit_no'))) {
          await db.execute(
            sql.raw(`ALTER TABLE layer.${table} ADD COLUMN IF NOT EXISTS permit_no text`)
          );
          result.created.push(`${fq}.permit_no`);
        }
        await db.execute(
          sql.raw(
            `CREATE INDEX IF NOT EXISTS ${table}_permit_no_idx ON layer.${table} (permit_no)`
          )
        );
        await db.execute(
          sql.raw(`COMMENT ON COLUMN layer.${table}.permit_no IS '본표 허가번호(예전 연결, 참고용)'`)
        );
        // 필지·물건지 연결 = 본표 ogc_fid 값을 담는 id
        await db.execute(
          sql.raw(`CREATE INDEX IF NOT EXISTS ${table}_id_idx ON layer.${table} (id)`)
        );
        await db.execute(sql.raw(`COMMENT ON COLUMN layer.${table}.id IS '본표 고유키(ogc_fid)'`));
      } catch (e: unknown) {
        const msg = e instanceof Error ? e.message : String(e);
        result.errors.push(`${fq}.permit_no: ${msg}`);
      }
    }
  }
}

/**
 * 점용 시작·종료 — 날짜 칸이던 기존 본표를 글자 칸으로 (영구·허가일로부터 ○개월 등).
 * 기존 날짜는 YYYY-MM-DD 글자로 남는다.
 */
async function ensureOccupationLedgerPeriodText(result: EnsureResult): Promise<void> {
  for (const prefix of LEGACY_OCCUPATION_PREFIXES) {
    const table = `${prefix}_occupationledger`;
    try {
      if ((await tableExists('layer', table)) !== 'BASE TABLE') continue;
      const res = await pool.query<{ column_name: string }>(
        `SELECT column_name FROM information_schema.columns
          WHERE table_schema = 'layer' AND table_name = $1
            AND column_name IN ('perm_start_date', 'perm_end_date') AND data_type = 'date'`,
        [table]
      );
      for (const { column_name: col } of res.rows) {
        await pool.query(
          `ALTER TABLE layer.${table} ALTER COLUMN ${col} TYPE text USING to_char(${col}, 'YYYY-MM-DD')`
        );
        result.created.push(`layer.${table}.${col}(text)`);
      }
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      result.errors.push(`layer.${table}.period_text: ${msg}`);
    }
  }
}

/**
 * 공통 점용대장 본표·필지·물건지 — 없을 때만 만든다(있으면 칸을 바꾸지 않음).
 * 하천 usage_data_as·도로 rdl_occ_as 계열은 공통 칸으로, 국공유지는 예전 칸 이름 그대로.
 */
export async function ensureOccupationLedgerTables(result?: EnsureResult): Promise<EnsureResult> {
  const out: EnsureResult = result ?? { created: [], moved: [], existed: [], errors: [] };
  await ensureSchemaLayer();
  const repeatFeatures = getOccupationRepeatFeatures();
  for (const serEng of COMMON_OCCUPATION_SER_ENGS) {
    const raw = getOccupationLedgerBinding({ serEng });
    if (!raw) continue;
    const binding = applyOccupationRepeatFeaturesToBinding(raw, repeatFeatures);
    await ensureBaseTable({
      table: binding.mainTable,
      createSql: occupationCommonMainSql(binding),
      result: out,
    });
    await ensureBaseTable({
      table: binding.jijukTable,
      createSql: occupationCommonChildSql(binding, binding.jijukTable, `${binding.title} 필지`),
      result: out,
    });
    await ensureBaseTable({
      table: binding.mgjTable,
      createSql: occupationCommonChildSql(binding, binding.mgjTable, `${binding.title} 물건지`),
      result: out,
    });
    if (binding.changeTable) {
      await ensureBaseTable({
        table: binding.changeTable,
        createSql: occupationChangeChildSql(binding, binding.changeTable),
        result: out,
      });
    }
    if (binding.conditionTable) {
      await ensureBaseTable({
        table: binding.conditionTable,
        createSql: occupationConditionChildSql(binding, binding.conditionTable),
        result: out,
      });
    }
  }
  for (const prefix of LEGACY_OCCUPATION_PREFIXES) {
    const base = `${prefix}_occupationledger`;
    const rawLegacy = getOccupationLedgerBinding({
      serEng: prefix === 'public' ? 'publicOccupationLedger' : undefined,
      prefix,
    });
    const legacyBinding = rawLegacy
      ? applyOccupationRepeatFeaturesToBinding(rawLegacy, repeatFeatures)
      : null;
    await ensureBaseTable({
      table: base,
      createSql: occupationLedgerMainSql(prefix),
      result: out,
    });
    await ensureBaseTable({
      table: `${base}_jijuk`,
      createSql: occupationLedgerChildSql(`${base}_jijuk`, '공통 점용대장 필지'),
      result: out,
    });
    await ensureBaseTable({
      table: `${base}_mgj`,
      createSql: occupationLedgerChildSql(`${base}_mgj`, '공통 점용대장 물건지'),
      result: out,
    });
    if (legacyBinding?.changeTable) {
      await ensureBaseTable({
        table: legacyBinding.changeTable,
        createSql: occupationChangeChildSql(legacyBinding, legacyBinding.changeTable),
        result: out,
      });
    }
    if (legacyBinding?.conditionTable) {
      await ensureBaseTable({
        table: legacyBinding.conditionTable,
        createSql: occupationConditionChildSql(legacyBinding, legacyBinding.conditionTable),
        result: out,
      });
    }
  }
  await ensureOccupationLedgerChildPermitNo(out);
  await ensureOccupationLedgerPeriodText(out);
  return out;
}

/** 유형별 후보지 공통 컬럼 (geom 타입만 다름). RISK_RANK·SCORE·SURV_* 제외 */
function spfTypeFacSql(table: string, geomType: 'LineString' | 'Point'): string {
  return `
CREATE TABLE IF NOT EXISTS layer.${table} (
  id bigserial PRIMARY KEY,
  cons_code text,
  sisul_name text,
  shp_code text,
  emd text,
  ri text,
  address text,
  start_xy text,
  end_xy text,
  ben_area text,
  risk_date text,
  candidate text,
  lne text,
  width text,
  hight text,
  parent_cons_code text,
  parent_fac_name text,
  geom geometry(${geomType}, 5181)
);
CREATE INDEX IF NOT EXISTS ${table}_geom_gix ON layer.${table} USING GIST (geom);
CREATE INDEX IF NOT EXISTS ${table}_cons_idx ON layer.${table} (cons_code);
`;
}

const SPF_TYPE_FAC_SPECS: { table: string; geom: 'LineString' | 'Point'; kor: string }[] = [
  { table: 'spf_creek', geom: 'LineString', kor: '세천' },
  { table: 'spf_bridge', geom: 'Point', kor: '소교량' },
  { table: 'spf_intake', geom: 'Point', kor: '취입보' },
  { table: 'spf_village', geom: 'LineString', kor: '마을진입로' },
  { table: 'spf_farm', geom: 'LineString', kor: '농로' },
  { table: 'spf_drop', geom: 'Point', kor: '낙차공' },
];

const SPF_EVAL_SQL = `
CREATE TABLE IF NOT EXISTS layer.spf_eval (
  id bigserial PRIMARY KEY,
  cons_code text,
  eval_date text,
  evaluator text,
  result text,
  remark text
);
CREATE INDEX IF NOT EXISTS spf_eval_cons_idx ON layer.spf_eval (cons_code);
`

const SPF_REPORT_SQL = `
CREATE TABLE IF NOT EXISTS layer.spf_report (
  id bigserial PRIMARY KEY,
  year integer NOT NULL,
  write_date text,
  title text,
  agency text,
  author text,
  target_count integer,
  summary text,
  CONSTRAINT spf_report_year_key UNIQUE (year)
);
`

/**
 * 점검결과 + 보고서 대상. 대상은 status='대상'(미점검)으로, 점검을 마치면 status='점검완료'로 바뀐다.
 * prev_class·prev_date 는 보고서 작성 시점의 직전 평가구분·점검일(대상 스냅샷).
 */
const SPF_CHECK_SQL = `
CREATE TABLE IF NOT EXISTS layer.spf_check (
  id bigserial PRIMARY KEY,
  cons_code text NOT NULL,
  report_id integer NOT NULL,
  status text NOT NULL DEFAULT '점검완료',
  prev_class text,
  prev_date text,
  risk_score integer,
  surv_date text,
  surv_name text,
  risk_rank text,
  candidate text,
  remark text,
  CONSTRAINT spf_check_report_cons_key UNIQUE (report_id, cons_code)
);
CREATE INDEX IF NOT EXISTS spf_check_cons_idx ON layer.spf_check (cons_code);
`

/** 구형 spf_check 에 대상 상태·직전 구분 컬럼 추가 (기존 행은 점검완료로 본다) */
const SPF_CHECK_PENDING_SQL = `
ALTER TABLE layer.spf_check ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT '점검완료';
ALTER TABLE layer.spf_check ADD COLUMN IF NOT EXISTS prev_class text;
ALTER TABLE layer.spf_check ADD COLUMN IF NOT EXISTS prev_date text;
`

/** 구형 점검결과 컬럼 → 레이어 영문 코드 */
const SPF_CHECK_LEGACY_RENAMES: Array<[string, string]> = [
  ['score', 'risk_score'],
  ['check_date', 'surv_date'],
  ['inspector', 'surv_name'],
  ['grade', 'risk_rank'],
  ['class_result', 'candidate'],
];

const SPF_PLAN_SQL = `
CREATE TABLE IF NOT EXISTS layer.spf_plan (
  id bigserial PRIMARY KEY,
  start_year integer NOT NULL,
  end_year integer NOT NULL,
  CONSTRAINT spf_plan_years_key UNIQUE (start_year, end_year)
);
`

const SPF_PLAN_FAC_SQL = `
CREATE TABLE IF NOT EXISTS layer.spf_plan_fac (
  id bigserial PRIMARY KEY,
  plan_id integer NOT NULL,
  cons_code text,
  final_rank integer,
  workload_m double precision,
  cost_mil double precision,
  done_rate double precision,
  after5_qty double precision,
  after5_cost_mil double precision,
  y1_qty double precision,
  y1_cost_mil double precision,
  y2_qty double precision,
  y2_cost_mil double precision,
  y3_qty double precision,
  y3_cost_mil double precision,
  y4_qty double precision,
  y4_cost_mil double precision,
  y5_qty double precision,
  y5_cost_mil double precision,
  effect_people text,
  effect_farm_ha text,
  effect_building text,
  status text
);
CREATE INDEX IF NOT EXISTS spf_plan_fac_plan_idx ON layer.spf_plan_fac (plan_id);
CREATE INDEX IF NOT EXISTS spf_plan_fac_cons_idx ON layer.spf_plan_fac (cons_code);
`

/** 소교량 리 묶음 매핑 — group_code 는 정비계획(spf_plan_fac.cons_code)에, cons_code 는 spf_bridge 에 대응 */
const SPF_BRIDGE_GROUP_SQL = `
CREATE TABLE IF NOT EXISTS layer.spf_bridge_group (
  id bigserial PRIMARY KEY,
  group_code text NOT NULL,
  ri text NOT NULL,
  cons_code text NOT NULL,
  CONSTRAINT spf_bridge_group_cons_key UNIQUE (cons_code)
);
CREATE INDEX IF NOT EXISTS spf_bridge_group_code_idx ON layer.spf_bridge_group (group_code);
`

/** ERD 한글명 → PostgreSQL COMMENT (테이블 존재 후에도 매번 맞춤) */
const SPF_COMMENTS_SQL = `
COMMENT ON TABLE layer.spf_creek IS '세천';
COMMENT ON TABLE layer.spf_bridge IS '소교량';
COMMENT ON TABLE layer.spf_intake IS '취입보';
COMMENT ON TABLE layer.spf_village IS '마을진입로';
COMMENT ON TABLE layer.spf_farm IS '농로';
COMMENT ON TABLE layer.spf_drop IS '낙차공';

COMMENT ON TABLE layer.spf_eval IS '후보지평가';
COMMENT ON COLUMN layer.spf_eval.id IS '키';
COMMENT ON COLUMN layer.spf_eval.cons_code IS '관리번호';
COMMENT ON COLUMN layer.spf_eval.eval_date IS '평가일';
COMMENT ON COLUMN layer.spf_eval.evaluator IS '평가자';
COMMENT ON COLUMN layer.spf_eval.result IS '선정결과';
COMMENT ON COLUMN layer.spf_eval.remark IS '비고';

COMMENT ON TABLE layer.spf_report IS '안전점검 보고서';
COMMENT ON COLUMN layer.spf_report.id IS '키';
COMMENT ON COLUMN layer.spf_report.year IS '점검년도';
COMMENT ON COLUMN layer.spf_report.write_date IS '작성일';
COMMENT ON COLUMN layer.spf_report.title IS '제목(보고서명)';
COMMENT ON COLUMN layer.spf_report.agency IS '점검기관';
COMMENT ON COLUMN layer.spf_report.author IS '작성자';
COMMENT ON COLUMN layer.spf_report.target_count IS '대상 수';

COMMENT ON TABLE layer.spf_check IS '점검결과(보고서 대상 포함)';
COMMENT ON COLUMN layer.spf_check.id IS '키';
COMMENT ON COLUMN layer.spf_check.cons_code IS '관리번호';
COMMENT ON COLUMN layer.spf_check.report_id IS '보고서키';
COMMENT ON COLUMN layer.spf_check.status IS '상태(대상·점검완료)';
COMMENT ON COLUMN layer.spf_check.prev_class IS '직전 평가구분(보고서 작성 시점)';
COMMENT ON COLUMN layer.spf_check.prev_date IS '직전 점검일(보고서 작성 시점)';
COMMENT ON COLUMN layer.spf_check.risk_score IS '합계점수';
COMMENT ON COLUMN layer.spf_check.surv_date IS '점검일';
COMMENT ON COLUMN layer.spf_check.surv_name IS '점검자';
COMMENT ON COLUMN layer.spf_check.risk_rank IS '등급';
COMMENT ON COLUMN layer.spf_check.candidate IS '평가구분';
COMMENT ON COLUMN layer.spf_check.remark IS '기타의견';

COMMENT ON TABLE layer.spf_plan IS '정비계획 연도';
COMMENT ON COLUMN layer.spf_plan.id IS '키';
COMMENT ON COLUMN layer.spf_plan.start_year IS '시작연도';
COMMENT ON COLUMN layer.spf_plan.end_year IS '종료연도';

COMMENT ON TABLE layer.spf_plan_fac IS '정비계획 목록';
COMMENT ON COLUMN layer.spf_plan_fac.id IS '키';
COMMENT ON COLUMN layer.spf_plan_fac.sisul_name IS '시설명(매핑키, 소교량은 통합명)';
COMMENT ON COLUMN layer.spf_plan_fac.start_year IS '시작연도';
COMMENT ON COLUMN layer.spf_plan_fac.end_year IS '종료연도';
COMMENT ON COLUMN layer.spf_plan_fac.final_rank IS '최종(우선순위)';
COMMENT ON COLUMN layer.spf_plan_fac.workload_m IS '사업량(m)';
COMMENT ON COLUMN layer.spf_plan_fac.cost_mil IS '사업비';
COMMENT ON COLUMN layer.spf_plan_fac.done_rate IS '정비율(%)';
COMMENT ON COLUMN layer.spf_plan_fac.after5_qty IS '5개년 후 사업량';
COMMENT ON COLUMN layer.spf_plan_fac.after5_cost_mil IS '5개년 후 사업비';
COMMENT ON COLUMN layer.spf_plan_fac.y1_qty IS '1년차 사업량';
COMMENT ON COLUMN layer.spf_plan_fac.y1_cost_mil IS '1년차 사업비';
COMMENT ON COLUMN layer.spf_plan_fac.y2_qty IS '2년차 사업량';
COMMENT ON COLUMN layer.spf_plan_fac.y2_cost_mil IS '2년차 사업비';
COMMENT ON COLUMN layer.spf_plan_fac.y3_qty IS '3년차 사업량';
COMMENT ON COLUMN layer.spf_plan_fac.y3_cost_mil IS '3년차 사업비';
COMMENT ON COLUMN layer.spf_plan_fac.y4_qty IS '4년차 사업량';
COMMENT ON COLUMN layer.spf_plan_fac.y4_cost_mil IS '4년차 사업비';
COMMENT ON COLUMN layer.spf_plan_fac.y5_qty IS '5년차 사업량';
COMMENT ON COLUMN layer.spf_plan_fac.y5_cost_mil IS '5년차 사업비';
COMMENT ON COLUMN layer.spf_plan_fac.effect_pp IS '수혜자';
COMMENT ON COLUMN layer.spf_plan_fac.effect_farm_ha IS '농경지';
COMMENT ON COLUMN layer.spf_plan_fac.effect_building IS '건물';
COMMENT ON COLUMN layer.spf_plan_fac.sisul_fac_name IS '통합시설물명';
COMMENT ON COLUMN layer.spf_plan_fac.sisul_list IS '통합시설물 목록(시설명 쉼표 구분)';

COMMENT ON TABLE layer.spf_bridge_group IS '소교량 리 묶음 매핑';
COMMENT ON COLUMN layer.spf_bridge_group.id IS '키';
COMMENT ON COLUMN layer.spf_bridge_group.group_code IS '묶음 관리번호(정비계획 관리번호)';
COMMENT ON COLUMN layer.spf_bridge_group.ri IS '리';
COMMENT ON COLUMN layer.spf_bridge_group.cons_code IS '소교량 관리번호';
`

/** fac_id → cons_code (구 spf_fac 조인 후 fac_id 제거) */
async function ensureSpfConsCodeFromFacId(
  table: 'spf_check' | 'spf_eval' | 'spf_plan_fac',
  out: EnsureResult
): Promise<void> {
  try {
    if (!(await columnExists('layer', table, 'cons_code'))) {
      await db.execute(sql.raw(`ALTER TABLE layer.${table} ADD COLUMN cons_code text`));
      out.moved.push(`layer.${table}.cons_code(added)`);
    }
    if (await columnExists('layer', table, 'fac_id')) {
      const hasLegacyFac = await pool.query<{ n: number }>(`
        SELECT count(*)::int AS n FROM information_schema.tables
        WHERE table_schema = 'layer' AND table_name = 'spf_fac'
      `);
      if ((hasLegacyFac.rows[0]?.n ?? 0) > 0) {
        await db.execute(
          sql.raw(`
            UPDATE layer.${table} t
            SET cons_code = f.cons_code
            FROM layer.spf_fac f
            WHERE t.fac_id = f.id
              AND (t.cons_code IS NULL OR btrim(t.cons_code) = '')
          `)
        );
      }
      if (table === 'spf_check') {
        try {
          await db.execute(sql.raw(`ALTER TABLE layer.spf_check DROP CONSTRAINT IF EXISTS spf_check_report_fac_key`));
        } catch {
          /* ignore */
        }
        await db.execute(
          sql.raw(`
            DO $$ BEGIN
              IF NOT EXISTS (
                SELECT 1 FROM pg_constraint WHERE conname = 'spf_check_report_cons_key'
              ) THEN
                ALTER TABLE layer.spf_check
                  ADD CONSTRAINT spf_check_report_cons_key UNIQUE (report_id, cons_code);
              END IF;
            END $$;
          `)
        );
        await db.execute(sql.raw(`ALTER TABLE layer.spf_check ALTER COLUMN cons_code SET NOT NULL`)).catch(() => {
          /* 빈 행 있으면 스킵 — import 가 채움 */
        });
      }
      await db.execute(sql.raw(`ALTER TABLE layer.${table} DROP COLUMN fac_id`));
      out.moved.push(`layer.${table}.fac_id(dropped)`);
    }
    if (table === 'spf_plan_fac') {
      for (const col of ['unit_name', 'location'] as const) {
        if (await columnExists('layer', 'spf_plan_fac', col)) {
          await db.execute(sql.raw(`ALTER TABLE layer.spf_plan_fac DROP COLUMN ${col}`));
          out.moved.push(`layer.spf_plan_fac.${col}(dropped)`);
        }
      }
    }
  } catch (e: unknown) {
    out.errors.push(`spf ${table} cons_code: ${e instanceof Error ? e.message : String(e)}`);
  }
}

/** 구형 spf_report 에 개요(summary) 컬럼 추가 */
async function ensureSpfReportSummaryColumn(out: EnsureResult): Promise<void> {
  try {
    await db.execute(sql.raw(`ALTER TABLE layer.spf_report ADD COLUMN IF NOT EXISTS summary text`));
    await db.execute(sql.raw(`COMMENT ON COLUMN layer.spf_report.summary IS '개요'`));
  } catch (e: unknown) {
    out.errors.push(`spf_report summary: ${e instanceof Error ? e.message : String(e)}`);
  }
}

/** spf_check 대상 상태·직전 구분 컬럼 보장 */
async function ensureSpfCheckPendingColumns(out: EnsureResult): Promise<void> {
  try {
    await execSqlStatements(SPF_CHECK_PENDING_SQL);
  } catch (e: unknown) {
    out.errors.push(`spf_check pending columns: ${e instanceof Error ? e.message : String(e)}`);
  }
}

/** 중기계획 — 통합시설물명·목록 컬럼 보강(파괴적 변경 없음). 통합 행은 시설명 NULL 가능 */
async function ensureSpfPlanFacBridgeColumns(out: EnsureResult): Promise<void> {
  try {
    if ((await tableExists('layer', 'spf_plan_fac')) !== 'BASE TABLE') return;
    await db.execute(sql.raw(`ALTER TABLE layer.spf_plan_fac ADD COLUMN IF NOT EXISTS sisul_fac_name text`));
    await db.execute(sql.raw(`ALTER TABLE layer.spf_plan_fac ADD COLUMN IF NOT EXISTS sisul_list text`));
    await db.execute(sql.raw(`ALTER TABLE layer.spf_plan_fac ALTER COLUMN sisul_name DROP NOT NULL`));
    await db.execute(sql.raw(`COMMENT ON COLUMN layer.spf_plan_fac.sisul_fac_name IS '통합시설물명'`));
    await db.execute(sql.raw(`COMMENT ON COLUMN layer.spf_plan_fac.sisul_list IS '통합시설물 목록(시설명 쉼표 구분)'`));
    await db.execute(
      sql.raw(`
CREATE UNIQUE INDEX IF NOT EXISTS spf_plan_fac_fac_period_key
ON layer.spf_plan_fac (sisul_fac_name, start_year, end_year)
WHERE NULLIF(btrim(sisul_fac_name), '') IS NOT NULL
`)
    );
    await db.execute(sql.raw(`CREATE INDEX IF NOT EXISTS spf_plan_fac_fac_idx ON layer.spf_plan_fac (sisul_fac_name)`));
    out.existed.push('layer.spf_plan_fac.sisul_fac_name', 'layer.spf_plan_fac.sisul_list');
  } catch (e: unknown) {
    out.errors.push(`spf_plan_fac bridge cols: ${e instanceof Error ? e.message : String(e)}`);
  }
}

/** 소규모 부가 보강 — 중기계획 통합 컬럼 등 */
export async function ensureSpfReportExtras(result?: EnsureResult): Promise<EnsureResult> {
  const out: EnsureResult = result ?? { created: [], moved: [], existed: [], errors: [] };
  await ensureSchemaLayer();
  await ensureSpfPlanFacBridgeColumns(out);
  return out;
}

/**
 * 예전 동부원점(5187) 소규모 도형을 다른 레이어와 같은 중부원점(5181)으로 옮긴다.
 * 좌표 숫자만 바꾸지 않고 실제 위치를 유지한 채 변환한다.
 */
async function ensureSpfGeomSrid5181(out: EnsureResult): Promise<void> {
  for (const spec of SPF_TYPE_FAC_SPECS) {
    const table = spec.table;
    try {
      if ((await tableExists('layer', table)) !== 'BASE TABLE') continue;
      const meta = await db.execute(
        sql.raw(
          `SELECT srid, type
           FROM geometry_columns
           WHERE f_table_schema = 'layer'
             AND f_table_name = '${table.replace(/'/g, "''")}'
             AND f_geometry_column = 'geom'
           LIMIT 1`
        )
      );
      const row = meta.rows?.[0] as { srid?: unknown; type?: unknown } | undefined;
      const srid = Number(row?.srid);
      if (srid === 5181) {
        out.existed.push(`layer.${table}.geom`);
        continue;
      }
      const rawType = String(row?.type ?? spec.geom).trim() || spec.geom;
      const geomType =
        rawType.toUpperCase() === 'POINT'
          ? 'Point'
          : rawType.toUpperCase() === 'LINESTRING'
            ? 'LineString'
            : rawType.toUpperCase() === 'MULTILINESTRING'
              ? 'MultiLineString'
              : rawType.toUpperCase() === 'MULTIPOINT'
                ? 'MultiPoint'
                : spec.geom;
      const sourceSrid = Number.isFinite(srid) && srid > 0 ? Math.floor(srid) : 5187;
      const viewName = `${table}_latest`;
      await db.execute(sql.raw(`DROP VIEW IF EXISTS layer.${quoteSqlIdent(viewName)}`));
      await db.execute(
        sql.raw(
          `ALTER TABLE layer.${quoteSqlIdent(table)}
           ALTER COLUMN geom TYPE geometry(${geomType}, 5181)
           USING CASE
             WHEN geom IS NULL THEN NULL
             ELSE ST_Transform(ST_SetSRID(geom, ${sourceSrid}), 5181)
           END`
        )
      );
      out.moved.push(`layer.${table}.geom ${sourceSrid}→5181`);
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      out.errors.push(`layer.${table}.geom 5181: ${msg}`);
    }
  }
}

/**
 * 시설 6종 — 시설명별 최신 점검년도 뷰(GeoServer nativeName용).
 * 베이스 테이블 생성은 SHP 업로드에 맡긴다.
 */
export async function ensureSpfTables(result?: EnsureResult): Promise<EnsureResult> {
  const out: EnsureResult = result ?? { created: [], moved: [], existed: [], errors: [] };
  await ensureSchemaLayer();
  await ensureSpfGeomSrid5181(out);
  for (const spec of SPF_TYPE_FAC_SPECS) {
    const table = spec.table;
    try {
      if ((await tableExists('layer', table)) !== 'BASE TABLE') continue;
      /** 시설명(없으면 관리번호)당 최신 점검일 연도 1행 + 제외 숨김 */
      const viewName = `${table}_latest`;
      await db.execute(
        sql.raw(`
CREATE OR REPLACE VIEW layer.${viewName} AS
SELECT DISTINCT ON (
  COALESCE(NULLIF(btrim(sisul_name), ''), NULLIF(btrim(cons_code), ''), ogc_fid::text)
) *
FROM layer.${table}
WHERE COALESCE(NULLIF(btrim(candidate), ''), '') <> '제외'
ORDER BY
  COALESCE(NULLIF(btrim(sisul_name), ''), NULLIF(btrim(cons_code), ''), ogc_fid::text),
  NULLIF(btrim(COALESCE(surv_date::text, '')), '') DESC NULLS LAST,
  ogc_fid DESC
`)
      );
      out.existed.push(`layer.${viewName}`);
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      out.errors.push(`layer.${table}: ${msg}`);
    }
  }
  /** GeoServer FeatureType nativeName → *_latest (실패해도 앱 기동은 계속) */
  try {
    const { republishSpfLatestNativeNames } = await import('./smallPublicGeoServerLatest');
    const gs = await republishSpfLatestNativeNames();
    for (const e of gs.errors) out.errors.push(`spf_latest_geoserver: ${e}`);
    for (const u of gs.updated) out.moved.push(`geoserver:${u}`);
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    out.errors.push(`spf_latest_geoserver: ${msg}`);
  }
  /** 저장된 좌표계와 지도 서버 선언이 다른 레이어를 맞춘다 */
  try {
    const { syncPublishedLayerSrsFromStored } = await import('./devTestService');
    const srsSync = await syncPublishedLayerSrsFromStored();
    for (const e of srsSync.errors) out.errors.push(`layer_srs_sync: ${e}`);
    for (const u of srsSync.updated) out.moved.push(`geoserver-srs:${u}`);
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    out.errors.push(`layer_srs_sync: ${msg}`);
  }
  await ensureSpfPlanFacBridgeColumns(out);
  try {
    await db.execute(
      sql.raw(`
CREATE TABLE IF NOT EXISTS layer.spf_insp_year (
  year integer PRIMARY KEY,
  write_date text,
  title text,
  agency text,
  author text,
  summary text
);
COMMENT ON TABLE layer.spf_insp_year IS '안전점검 연도 메타(보고서명)';
`)
    );
    out.existed.push('layer.spf_insp_year');
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    out.errors.push(`layer.spf_insp_year: ${msg}`);
  }
  return out;
}

/** FMS water|road|public × facility·inspection (6개) */
export async function ensureFmsTables(result?: EnsureResult): Promise<EnsureResult> {
  const out: EnsureResult = result ?? { created: [], moved: [], existed: [], errors: [] };
  await ensureSchemaLayer();
  const facility = FMS_FACILITY_TABLE;
  const inspection = FMS_INSPECTION_TABLE;
  await ensureBaseTable({
    table: facility,
    createSql: fmsFacilitySql(facility),
    result: out,
  });
  try {
    if (!(await columnExists('layer', facility, 'geom'))) {
      await db.execute(
        sql.raw(`
          ALTER TABLE layer.${facility}
            ADD COLUMN IF NOT EXISTS geom geometry(MultiPolygon, 5181);
          CREATE INDEX IF NOT EXISTS ${facility}_geom_gix
            ON layer.${facility} USING GIST (geom);
        `)
      );
    }
  } catch (e) {
    out.errors.push(
      `layer.${facility}.geom: ${e instanceof Error ? e.message : String(e)}`
    );
  }
  await ensureBaseTable({
    table: inspection,
    createSql: fmsInspectionSql(inspection),
    result: out,
  });
  return out;
}

/** 점사용료 water|road|public_ngl_fee_list (3개) */
export async function ensureNglFeeListTables(result?: EnsureResult): Promise<EnsureResult> {
  const out: EnsureResult = result ?? { created: [], moved: [], existed: [], errors: [] };
  await ensureSchemaLayer();
  for (const prefix of OCCUPATION_PREFIXES) {
    const table = `${prefix}_ngl_fee_list`;
    await ensureBaseTable({
      table,
      createSql: nglFeeListSql(table),
      result: out,
    });
  }
  return out;
}

const NGL_ERROR_LOG_SQL = `
CREATE TABLE IF NOT EXISTS next_gen_linkage.ngl_error_log (
  id serial4 NOT NULL,
  lvy_no varchar(6) NULL,
  itm_sn varchar(2) NULL,
  interface_id varchar(100) NULL,
  rprs_txm_cd varchar(6) NULL,
  rprs_txm_nm varchar(100) NULL,
  error_code varchar(20) NULL,
  error_message varchar NULL,
  created_at timestamp DEFAULT now() NULL,
  CONSTRAINT ngl_error_log_pkey PRIMARY KEY (id)
)
`;

const NGL_QUERY_TABLE_SQL = `
CREATE TABLE IF NOT EXISTS next_gen_linkage.ngl_query_table (
  ngl_key serial4 NOT NULL,
  interface_id varchar(10) NOT NULL,
  interface_nm varchar(200) NULL,
  rprs_txm_cd varchar(6) NOT NULL,
  rprs_txm_nm varchar(100) NULL,
  spac_biz_cd varchar(4) NULL,
  act_se_cd varchar(2) NOT NULL,
  is_active varchar(1) DEFAULT 'Y'::character varying NULL,
  if_id varchar(50) NULL,
  dpt_cd varchar(7) NULL,
  CONSTRAINT ngl_query_table_pkey PRIMARY KEY (ngl_key)
)
`;

/** 차세대 연계 next_gen_linkage.ngl_error_log · ngl_query_table */
export async function ensureNextGenLinkageTables(result?: EnsureResult): Promise<EnsureResult> {
  const out: EnsureResult = result ?? { created: [], moved: [], existed: [], errors: [] };
  try {
    await ensureSchemaNextGenLinkage();
    await ensureNamedSchemaTable({
      schema: 'next_gen_linkage',
      table: 'ngl_error_log',
      createSql: NGL_ERROR_LOG_SQL,
      result: out,
    });
    await ensureNamedSchemaTable({
      schema: 'next_gen_linkage',
      table: 'ngl_query_table',
      createSql: NGL_QUERY_TABLE_SQL,
      result: out,
    });
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    out.errors.push(`next_gen_linkage: ${msg}`);
  }
  return out;
}

/*
 * 악취 연계 odor_linkage (odor_ph 전용)
 * 설계안: odorAdminV2_테이블설계안 (2026-12-02)
 * 주의: execSqlStatements 가 ';' 로 문장을 나누므로 COMMENT 문자열에 ';' 를 쓰지 않는다.
 */
const ODOR_SENSOR_SQL = `
CREATE TABLE IF NOT EXISTS odor_linkage.odor_sensor (
  sensor_key serial4 NOT NULL,
  agency_nm varchar NOT NULL,
  sensor_nm varchar NOT NULL,
  sensor_kor_nm varchar NOT NULL,
  facility_id varchar NOT NULL,
  emd_nm varchar NULL,
  model varchar NULL,
  zone_id varchar NULL,
  machine_no varchar NULL,
  install_dt date NULL,
  use_yn boolean NOT NULL DEFAULT true,
  geom geometry(Point, 5181) NOT NULL,
  CONSTRAINT odor_sensor_pk PRIMARY KEY (sensor_key),
  CONSTRAINT odor_sensor_facility_id_uk UNIQUE (facility_id)
);
CREATE INDEX IF NOT EXISTS odor_sensor_geom_gix ON odor_linkage.odor_sensor USING GIST (geom);
${ODOR_SENSOR_COMMENT_SQL()}
`;

function ODOR_SENSOR_COMMENT_SQL(): string {
  const t = 'odor_linkage.odor_sensor';
  return [
    `COMMENT ON TABLE ${t} IS '악취 측정지점'`,
    `COMMENT ON COLUMN ${t}.sensor_key IS '지점 키'`,
    `COMMENT ON COLUMN ${t}.agency_nm IS '공법사명'`,
    `COMMENT ON COLUMN ${t}.sensor_nm IS '센서명'`,
    `COMMENT ON COLUMN ${t}.sensor_kor_nm IS '지점 한글명'`,
    `COMMENT ON COLUMN ${t}.facility_id IS '설비 ID (공법사 부여, 수신 데이터 매칭 기준)'`,
    `COMMENT ON COLUMN ${t}.emd_nm IS '행정동'`,
    `COMMENT ON COLUMN ${t}.model IS '측정기 모델'`,
    `COMMENT ON COLUMN ${t}.zone_id IS '설치 구역 번호'`,
    `COMMENT ON COLUMN ${t}.machine_no IS '저감장치 번호'`,
    `COMMENT ON COLUMN ${t}.install_dt IS '설치일'`,
    `COMMENT ON COLUMN ${t}.use_yn IS '사용 여부'`,
    `COMMENT ON COLUMN ${t}.geom IS '위치 (EPSG:5181)'`,
  ].join(';\n');
}

const ODOR_GRADE_RULE_SQL = `
CREATE TABLE IF NOT EXISTS odor_linkage.odor_grade_rule (
  grade int2 NOT NULL,
  max_ppm numeric NOT NULL,
  status varchar NOT NULL,
  CONSTRAINT odor_grade_rule_pk PRIMARY KEY (grade)
);
COMMENT ON TABLE odor_linkage.odor_grade_rule IS '악취 등급 기준';
COMMENT ON COLUMN odor_linkage.odor_grade_rule.grade IS '등급 (1~5)';
COMMENT ON COLUMN odor_linkage.odor_grade_rule.max_ppm IS '등급 상한(ppm)';
COMMENT ON COLUMN odor_linkage.odor_grade_rule.status IS '상태 구분 (정상/주의/경보)';
`;

const ODOR_FAULT_CODE_SQL = `
CREATE TABLE IF NOT EXISTS odor_linkage.odor_fault_code (
  fault_code varchar NOT NULL,
  fault_nm varchar NOT NULL,
  description text NULL,
  CONSTRAINT odor_fault_code_pk PRIMARY KEY (fault_code)
);
COMMENT ON TABLE odor_linkage.odor_fault_code IS '고장 코드';
COMMENT ON COLUMN odor_linkage.odor_fault_code.fault_code IS '고장 코드';
COMMENT ON COLUMN odor_linkage.odor_fault_code.fault_nm IS '고장명';
COMMENT ON COLUMN odor_linkage.odor_fault_code.description IS '설명';
`;

const ODOR_SENSOR_LATEST_SQL = `
CREATE TABLE IF NOT EXISTS odor_linkage.odor_sensor_latest (
  sensor_key int4 NOT NULL,
  h2s_ppm numeric NULL,
  grade int2 NULL,
  run_status varchar NULL,
  fault_yn boolean NULL,
  comm_status varchar NULL,
  measured_at timestamptz NULL,
  last_recv_at timestamptz NULL,
  CONSTRAINT odor_sensor_latest_pk PRIMARY KEY (sensor_key),
  CONSTRAINT odor_sensor_latest_sensor_fk FOREIGN KEY (sensor_key)
    REFERENCES odor_linkage.odor_sensor (sensor_key) ON DELETE CASCADE
);
COMMENT ON TABLE odor_linkage.odor_sensor_latest IS '지점별 현재값';
COMMENT ON COLUMN odor_linkage.odor_sensor_latest.sensor_key IS '지점 키';
COMMENT ON COLUMN odor_linkage.odor_sensor_latest.h2s_ppm IS '황화수소 농도(ppm)';
COMMENT ON COLUMN odor_linkage.odor_sensor_latest.grade IS '악취 등급 (1~5)';
COMMENT ON COLUMN odor_linkage.odor_sensor_latest.run_status IS '운전 상태 (run/stop)';
COMMENT ON COLUMN odor_linkage.odor_sensor_latest.fault_yn IS '고장 여부';
COMMENT ON COLUMN odor_linkage.odor_sensor_latest.comm_status IS '통신 상태 (정상/지연/두절)';
COMMENT ON COLUMN odor_linkage.odor_sensor_latest.measured_at IS '측정 시각';
COMMENT ON COLUMN odor_linkage.odor_sensor_latest.last_recv_at IS '마지막 수신 시각';
`;

const ODOR_MEASURE_SQL = `
CREATE TABLE IF NOT EXISTS odor_linkage.odor_measure (
  measure_key bigserial NOT NULL,
  sensor_key int4 NOT NULL,
  measured_at timestamptz NOT NULL,
  h2s_ppm numeric NOT NULL,
  grade int2 NULL,
  run_status varchar NOT NULL,
  fault_yn boolean NOT NULL,
  comm_status varchar NULL,
  collect_cycle_min int2 NULL,
  bat_v numeric NULL,
  valve_on boolean NULL,
  temp_c numeric NULL,
  command_0 varchar NULL,
  fault_code varchar NULL,
  raw_payload jsonb NULL,
  recv_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT odor_measure_pk PRIMARY KEY (measure_key),
  CONSTRAINT odor_measure_sensor_time_uk UNIQUE (sensor_key, measured_at),
  CONSTRAINT odor_measure_sensor_fk FOREIGN KEY (sensor_key)
    REFERENCES odor_linkage.odor_sensor (sensor_key),
  CONSTRAINT odor_measure_fault_code_fk FOREIGN KEY (fault_code)
    REFERENCES odor_linkage.odor_fault_code (fault_code)
);
COMMENT ON TABLE odor_linkage.odor_measure IS '측정값 수신 이력';
COMMENT ON COLUMN odor_linkage.odor_measure.measure_key IS '수신 키';
COMMENT ON COLUMN odor_linkage.odor_measure.sensor_key IS '지점 키';
COMMENT ON COLUMN odor_linkage.odor_measure.measured_at IS '측정 시각';
COMMENT ON COLUMN odor_linkage.odor_measure.h2s_ppm IS '황화수소 농도(ppm)';
COMMENT ON COLUMN odor_linkage.odor_measure.grade IS '악취 등급 (1~5, odor_grade_rule 기준)';
COMMENT ON COLUMN odor_linkage.odor_measure.run_status IS '운전 상태 (run/stop)';
COMMENT ON COLUMN odor_linkage.odor_measure.fault_yn IS '고장 여부';
COMMENT ON COLUMN odor_linkage.odor_measure.comm_status IS '통신 상태 (정상/지연/두절)';
COMMENT ON COLUMN odor_linkage.odor_measure.collect_cycle_min IS '수집 주기(분)';
COMMENT ON COLUMN odor_linkage.odor_measure.bat_v IS '입력 전압(V)';
COMMENT ON COLUMN odor_linkage.odor_measure.valve_on IS '분사 작동 여부';
COMMENT ON COLUMN odor_linkage.odor_measure.temp_c IS '온도(℃)';
COMMENT ON COLUMN odor_linkage.odor_measure.command_0 IS '명령 값 (의미 확인 필요)';
COMMENT ON COLUMN odor_linkage.odor_measure.fault_code IS '고장 코드';
COMMENT ON COLUMN odor_linkage.odor_measure.raw_payload IS '수신 원문';
COMMENT ON COLUMN odor_linkage.odor_measure.recv_at IS '서버 수신 시각';
`;

const ODOR_CONTROL_SETTING_SQL = `
CREATE TABLE IF NOT EXISTS odor_linkage.odor_control_setting (
  sensor_key int4 NOT NULL,
  start_ppm numeric NULL,
  stop_ppm numeric NULL,
  duration_min int2 NULL DEFAULT 1,
  collect_cycle_min int2 NULL DEFAULT 10,
  manual_min int2 NULL,
  updated_at timestamptz NULL DEFAULT now(),
  updated_by varchar NULL,
  CONSTRAINT odor_control_setting_pk PRIMARY KEY (sensor_key),
  CONSTRAINT odor_control_setting_sensor_fk FOREIGN KEY (sensor_key)
    REFERENCES odor_linkage.odor_sensor (sensor_key) ON DELETE CASCADE
);
COMMENT ON TABLE odor_linkage.odor_control_setting IS '제어 설정 (지점당 1행)';
COMMENT ON COLUMN odor_linkage.odor_control_setting.sensor_key IS '지점 키';
COMMENT ON COLUMN odor_linkage.odor_control_setting.start_ppm IS '농도제어 시작 농도';
COMMENT ON COLUMN odor_linkage.odor_control_setting.stop_ppm IS '농도제어 정지 농도';
COMMENT ON COLUMN odor_linkage.odor_control_setting.duration_min IS '농도제어 지속 시간(분)';
COMMENT ON COLUMN odor_linkage.odor_control_setting.collect_cycle_min IS '수집 주기(분)';
COMMENT ON COLUMN odor_linkage.odor_control_setting.manual_min IS '수동제어 동작 시간(분)';
COMMENT ON COLUMN odor_linkage.odor_control_setting.updated_at IS '수정 일시';
COMMENT ON COLUMN odor_linkage.odor_control_setting.updated_by IS '수정자';
`;

const ODOR_CONTROL_COMMAND_SQL = `
CREATE TABLE IF NOT EXISTS odor_linkage.odor_control_command (
  command_key bigserial NOT NULL,
  sensor_key int4 NOT NULL,
  mode varchar NOT NULL,
  params jsonb NOT NULL,
  requested_by varchar NULL,
  requested_at timestamptz NOT NULL DEFAULT now(),
  sent_at timestamptz NULL,
  result varchar NULL,
  setting_echo varchar NULL,
  status varchar NOT NULL DEFAULT '대기',
  CONSTRAINT odor_control_command_pk PRIMARY KEY (command_key),
  CONSTRAINT odor_control_command_sensor_fk FOREIGN KEY (sensor_key)
    REFERENCES odor_linkage.odor_sensor (sensor_key)
);
CREATE INDEX IF NOT EXISTS odor_control_command_sensor_idx
  ON odor_linkage.odor_control_command (sensor_key, requested_at DESC);
COMMENT ON TABLE odor_linkage.odor_control_command IS '제어 송신 이력';
COMMENT ON COLUMN odor_linkage.odor_control_command.command_key IS '송신 키';
COMMENT ON COLUMN odor_linkage.odor_control_command.sensor_key IS '지점 키';
COMMENT ON COLUMN odor_linkage.odor_control_command.mode IS '제어 모드 (농도제어/수집주기/수동제어)';
COMMENT ON COLUMN odor_linkage.odor_control_command.params IS '설정값';
COMMENT ON COLUMN odor_linkage.odor_control_command.requested_by IS '요청자';
COMMENT ON COLUMN odor_linkage.odor_control_command.requested_at IS '요청 일시';
COMMENT ON COLUMN odor_linkage.odor_control_command.sent_at IS '전송 일시';
COMMENT ON COLUMN odor_linkage.odor_control_command.result IS '응답 결과 (result TAG)';
COMMENT ON COLUMN odor_linkage.odor_control_command.setting_echo IS '설정 응답 (setting TAG)';
COMMENT ON COLUMN odor_linkage.odor_control_command.status IS '처리 상태 (대기/전송/성공/실패)';
`;

const ODOR_MAINTENANCE_SQL = `
CREATE TABLE IF NOT EXISTS odor_linkage.odor_maintenance (
  maint_key serial4 NOT NULL,
  sensor_key int4 NOT NULL,
  maint_at timestamptz NOT NULL,
  worker_nm varchar NULL,
  summary text NULL,
  CONSTRAINT odor_maintenance_pk PRIMARY KEY (maint_key),
  CONSTRAINT odor_maintenance_sensor_fk FOREIGN KEY (sensor_key)
    REFERENCES odor_linkage.odor_sensor (sensor_key)
);
CREATE INDEX IF NOT EXISTS odor_maintenance_sensor_idx
  ON odor_linkage.odor_maintenance (sensor_key, maint_at DESC);
COMMENT ON TABLE odor_linkage.odor_maintenance IS '점검 이력';
COMMENT ON COLUMN odor_linkage.odor_maintenance.maint_key IS '점검 키';
COMMENT ON COLUMN odor_linkage.odor_maintenance.sensor_key IS '지점 키';
COMMENT ON COLUMN odor_linkage.odor_maintenance.maint_at IS '점검 일시';
COMMENT ON COLUMN odor_linkage.odor_maintenance.worker_nm IS '점검자';
COMMENT ON COLUMN odor_linkage.odor_maintenance.summary IS '점검 내용';
`;

const ODOR_ALERT_SQL = `
CREATE TABLE IF NOT EXISTS odor_linkage.odor_alert (
  alert_key bigserial NOT NULL,
  kind varchar NOT NULL,
  sensor_key int4 NOT NULL,
  grade int2 NULL,
  peak_ppm numeric NULL,
  occurred_at timestamptz NOT NULL,
  recovered_at timestamptz NULL,
  last_recv_at timestamptz NULL,
  scrubber_auto_on boolean NULL,
  fault_code varchar NULL,
  ack_yn boolean NOT NULL DEFAULT false,
  acked_at timestamptz NULL,
  CONSTRAINT odor_alert_pk PRIMARY KEY (alert_key),
  CONSTRAINT odor_alert_sensor_fk FOREIGN KEY (sensor_key)
    REFERENCES odor_linkage.odor_sensor (sensor_key),
  CONSTRAINT odor_alert_fault_code_fk FOREIGN KEY (fault_code)
    REFERENCES odor_linkage.odor_fault_code (fault_code)
);
CREATE INDEX IF NOT EXISTS odor_alert_occurred_idx ON odor_linkage.odor_alert (occurred_at DESC);
CREATE INDEX IF NOT EXISTS odor_alert_sensor_idx ON odor_linkage.odor_alert (sensor_key, occurred_at DESC);
COMMENT ON TABLE odor_linkage.odor_alert IS '경보';
COMMENT ON COLUMN odor_linkage.odor_alert.alert_key IS '경보 키';
COMMENT ON COLUMN odor_linkage.odor_alert.kind IS '경보 유형 (odor 악취, fault 통신장애)';
COMMENT ON COLUMN odor_linkage.odor_alert.sensor_key IS '지점 키';
COMMENT ON COLUMN odor_linkage.odor_alert.grade IS '악취 등급 (3~5, 통신장애는 NULL)';
COMMENT ON COLUMN odor_linkage.odor_alert.peak_ppm IS '발생 구간 최대 농도';
COMMENT ON COLUMN odor_linkage.odor_alert.occurred_at IS '발생 시각';
COMMENT ON COLUMN odor_linkage.odor_alert.recovered_at IS '복귀 시각 (NULL 이면 미복귀)';
COMMENT ON COLUMN odor_linkage.odor_alert.last_recv_at IS '마지막 수신 시각 (통신장애)';
COMMENT ON COLUMN odor_linkage.odor_alert.scrubber_auto_on IS '저감설비 자동 가동 여부';
COMMENT ON COLUMN odor_linkage.odor_alert.fault_code IS '고장 코드';
COMMENT ON COLUMN odor_linkage.odor_alert.ack_yn IS '확인 여부';
COMMENT ON COLUMN odor_linkage.odor_alert.acked_at IS '최종 확인 시각';
`;

const ODOR_ALERT_ACK_SQL = `
CREATE TABLE IF NOT EXISTS odor_linkage.odor_alert_ack (
  ack_key bigserial NOT NULL,
  alert_key int8 NOT NULL,
  mode varchar NOT NULL,
  batch_id varchar NULL,
  acked_at timestamptz NOT NULL,
  acker_id varchar NOT NULL,
  acker_nm varchar NOT NULL,
  content text NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT odor_alert_ack_pk PRIMARY KEY (ack_key),
  CONSTRAINT odor_alert_ack_alert_fk FOREIGN KEY (alert_key)
    REFERENCES odor_linkage.odor_alert (alert_key)
);
CREATE INDEX IF NOT EXISTS odor_alert_ack_alert_idx ON odor_linkage.odor_alert_ack (alert_key);
COMMENT ON TABLE odor_linkage.odor_alert_ack IS '경보 확인 이력';
COMMENT ON COLUMN odor_linkage.odor_alert_ack.ack_key IS '확인 키';
COMMENT ON COLUMN odor_linkage.odor_alert_ack.alert_key IS '경보 키';
COMMENT ON COLUMN odor_linkage.odor_alert_ack.mode IS '처리 방식 (single 단건, bulk 일괄)';
COMMENT ON COLUMN odor_linkage.odor_alert_ack.batch_id IS '일괄 처리 ID';
COMMENT ON COLUMN odor_linkage.odor_alert_ack.acked_at IS '확인 시각';
COMMENT ON COLUMN odor_linkage.odor_alert_ack.acker_id IS '확인자 ID';
COMMENT ON COLUMN odor_linkage.odor_alert_ack.acker_nm IS '확인자 이름';
COMMENT ON COLUMN odor_linkage.odor_alert_ack.content IS '확인 내용';
COMMENT ON COLUMN odor_linkage.odor_alert_ack.created_at IS '등록 일시';
`;

const ODOR_COMPLAINT_SQL = `
CREATE TABLE IF NOT EXISTS odor_linkage.odor_complaint (
  complaint_key serial4 NOT NULL,
  complaint_no varchar NULL,
  received_at timestamptz NOT NULL,
  complaint_type varchar NULL,
  title varchar NOT NULL,
  content text NULL,
  complainant_nm varchar NULL,
  phone varchar NULL,
  sensor_key int4 NULL,
  emd_nm varchar NULL,
  location_note varchar NULL,
  geom geometry(Point, 5181) NULL,
  due_at timestamptz NULL,
  status varchar NOT NULL DEFAULT '접수',
  created_by varchar NULL,
  CONSTRAINT odor_complaint_pk PRIMARY KEY (complaint_key),
  CONSTRAINT odor_complaint_sensor_fk FOREIGN KEY (sensor_key)
    REFERENCES odor_linkage.odor_sensor (sensor_key) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS odor_complaint_received_idx ON odor_linkage.odor_complaint (received_at DESC);
CREATE INDEX IF NOT EXISTS odor_complaint_geom_gix ON odor_linkage.odor_complaint USING GIST (geom);
COMMENT ON TABLE odor_linkage.odor_complaint IS '악취 민원';
COMMENT ON COLUMN odor_linkage.odor_complaint.complaint_key IS '민원 키';
COMMENT ON COLUMN odor_linkage.odor_complaint.complaint_no IS '민원 번호';
COMMENT ON COLUMN odor_linkage.odor_complaint.received_at IS '접수일';
COMMENT ON COLUMN odor_linkage.odor_complaint.complaint_type IS '민원 유형';
COMMENT ON COLUMN odor_linkage.odor_complaint.title IS '제목';
COMMENT ON COLUMN odor_linkage.odor_complaint.content IS '내용';
COMMENT ON COLUMN odor_linkage.odor_complaint.complainant_nm IS '민원인';
COMMENT ON COLUMN odor_linkage.odor_complaint.phone IS '연락처';
COMMENT ON COLUMN odor_linkage.odor_complaint.sensor_key IS '연관 지점';
COMMENT ON COLUMN odor_linkage.odor_complaint.emd_nm IS '행정동';
COMMENT ON COLUMN odor_linkage.odor_complaint.location_note IS '위치 메모';
COMMENT ON COLUMN odor_linkage.odor_complaint.geom IS '위치 (EPSG:5181)';
COMMENT ON COLUMN odor_linkage.odor_complaint.due_at IS '처리기한';
COMMENT ON COLUMN odor_linkage.odor_complaint.status IS '처리 상태 (접수/처리중/완료)';
COMMENT ON COLUMN odor_linkage.odor_complaint.created_by IS '등록자';
`;

const ODOR_COMPLAINT_ACTION_SQL = `
CREATE TABLE IF NOT EXISTS odor_linkage.odor_complaint_action (
  action_key serial4 NOT NULL,
  complaint_key int4 NOT NULL,
  action_dt timestamptz NOT NULL,
  handler_nm varchar NULL,
  action_type varchar NULL,
  action_class varchar NULL,
  action_state varchar NULL,
  content text NULL,
  CONSTRAINT odor_complaint_action_pk PRIMARY KEY (action_key),
  CONSTRAINT odor_complaint_action_complaint_fk FOREIGN KEY (complaint_key)
    REFERENCES odor_linkage.odor_complaint (complaint_key) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS odor_complaint_action_complaint_idx
  ON odor_linkage.odor_complaint_action (complaint_key, action_dt DESC);
COMMENT ON TABLE odor_linkage.odor_complaint_action IS '악취 민원 조치 현황';
COMMENT ON COLUMN odor_linkage.odor_complaint_action.action_key IS '조치 키';
COMMENT ON COLUMN odor_linkage.odor_complaint_action.complaint_key IS '민원 키';
COMMENT ON COLUMN odor_linkage.odor_complaint_action.action_dt IS '조치 일시';
COMMENT ON COLUMN odor_linkage.odor_complaint_action.handler_nm IS '처리자';
COMMENT ON COLUMN odor_linkage.odor_complaint_action.action_type IS '조치 유형';
COMMENT ON COLUMN odor_linkage.odor_complaint_action.action_class IS '조치 분류';
COMMENT ON COLUMN odor_linkage.odor_complaint_action.action_state IS '조치 상태';
COMMENT ON COLUMN odor_linkage.odor_complaint_action.content IS '조치 내용';
`;

/** 생성 순서 = FK 의존 순서 */
const ODOR_LINKAGE_TABLES: ReadonlyArray<{ table: string; createSql: string }> = [
  { table: 'odor_grade_rule', createSql: ODOR_GRADE_RULE_SQL },
  { table: 'odor_fault_code', createSql: ODOR_FAULT_CODE_SQL },
  { table: 'odor_sensor_latest', createSql: ODOR_SENSOR_LATEST_SQL },
  { table: 'odor_measure', createSql: ODOR_MEASURE_SQL },
  { table: 'odor_control_setting', createSql: ODOR_CONTROL_SETTING_SQL },
  { table: 'odor_control_command', createSql: ODOR_CONTROL_COMMAND_SQL },
  { table: 'odor_maintenance', createSql: ODOR_MAINTENANCE_SQL },
  { table: 'odor_alert', createSql: ODOR_ALERT_SQL },
  { table: 'odor_alert_ack', createSql: ODOR_ALERT_ACK_SQL },
  { table: 'odor_complaint', createSql: ODOR_COMPLAINT_SQL },
  { table: 'odor_complaint_action', createSql: ODOR_COMPLAINT_ACTION_SQL },
];

/** odor_sensor 기존(구형) 테이블 보강: agency → agency_nm, 설계안 컬럼·제약 추가 */
const ODOR_SENSOR_ADD_COLUMNS: ReadonlyArray<{ column: string; ddl: string }> = [
  { column: 'facility_id', ddl: 'varchar NULL' },
  { column: 'emd_nm', ddl: 'varchar NULL' },
  { column: 'model', ddl: 'varchar NULL' },
  { column: 'zone_id', ddl: 'varchar NULL' },
  { column: 'machine_no', ddl: 'varchar NULL' },
  { column: 'install_dt', ddl: 'date NULL' },
  { column: 'use_yn', ddl: 'boolean NOT NULL DEFAULT true' },
];

/** 설계안 필수 컬럼. 기존 행에 NULL 이 있으면 NOT NULL 적용을 미룬다(데이터 입력 후 다음 기동 때 적용). */
const ODOR_SENSOR_REQUIRED_COLUMNS = ['agency_nm', 'sensor_nm', 'sensor_kor_nm', 'facility_id', 'geom'] as const;

async function upgradeOdorSensorTable(result: EnsureResult): Promise<void> {
  const schema = 'odor_linkage';
  const table = 'odor_sensor';
  const fq = `${schema}.${table}`;
  try {
    if ((await tableExists(schema, table)) !== 'BASE TABLE') return;

    if ((await columnExists(schema, table, 'agency')) && !(await columnExists(schema, table, 'agency_nm'))) {
      await db.execute(sql.raw(`ALTER TABLE ${fq} RENAME COLUMN agency TO agency_nm`));
      result.created.push(`${fq}.agency → agency_nm`);
    }
    for (const c of ODOR_SENSOR_ADD_COLUMNS) {
      if (await columnExists(schema, table, c.column)) continue;
      await db.execute(sql.raw(`ALTER TABLE ${fq} ADD COLUMN ${c.column} ${c.ddl}`));
      result.created.push(`${fq}.${c.column}`);
    }

    const uk = await db.execute(
      sql.raw(
        `SELECT 1 FROM pg_constraint
         WHERE conname = 'odor_sensor_facility_id_uk'
           AND conrelid = 'odor_linkage.odor_sensor'::regclass
         LIMIT 1`
      )
    );
    if ((uk.rows?.length ?? 0) === 0) {
      await db.execute(
        sql.raw(`ALTER TABLE ${fq} ADD CONSTRAINT odor_sensor_facility_id_uk UNIQUE (facility_id)`)
      );
      result.created.push(`${fq}.odor_sensor_facility_id_uk`);
    }

    for (const col of ODOR_SENSOR_REQUIRED_COLUMNS) {
      const info = await db.execute(
        sql.raw(
          `SELECT is_nullable FROM information_schema.columns
           WHERE table_schema = '${schema}' AND table_name = '${table}' AND column_name = '${col}'`
        )
      );
      const nullable = (info.rows?.[0] as { is_nullable?: string } | undefined)?.is_nullable;
      if (nullable !== 'YES') continue;
      const nulls = await db.execute(sql.raw(`SELECT 1 FROM ${fq} WHERE ${col} IS NULL LIMIT 1`));
      if ((nulls.rows?.length ?? 0) > 0) continue;
      await db.execute(sql.raw(`ALTER TABLE ${fq} ALTER COLUMN ${col} SET NOT NULL`));
      result.created.push(`${fq}.${col} NOT NULL`);
    }

    await execSqlStatements(ODOR_SENSOR_COMMENT_SQL());
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    result.errors.push(`${fq} upgrade: ${msg}`);
  }
}

/** 악취 연계 odor_linkage 12개 테이블 (odor_ph 전용) */
export async function ensureOdorLinkageTables(result?: EnsureResult): Promise<EnsureResult> {
  const out: EnsureResult = result ?? { created: [], moved: [], existed: [], errors: [] };
  try {
    await ensureSchemaOdorLinkage();
    await ensureNamedSchemaTable({
      schema: 'odor_linkage',
      table: 'odor_sensor',
      createSql: ODOR_SENSOR_SQL,
      result: out,
    });
    await upgradeOdorSensorTable(out);
    for (const t of ODOR_LINKAGE_TABLES) {
      await ensureNamedSchemaTable({
        schema: 'odor_linkage',
        table: t.table,
        createSql: t.createSql,
        result: out,
      });
    }
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    out.errors.push(`odor_linkage: ${msg}`);
  }
  return out;
}

/** 기존 memo_* 테이블에 주소 컬럼 보강 */
async function ensureMemoAddressColumn(tableName: string, result: EnsureResult): Promise<void> {
  const fq = `layer.${tableName}`;
  try {
    if ((await tableExists('layer', tableName)) !== 'BASE TABLE') return;
    if (await columnExists('layer', tableName, 'address')) return;
    await db.execute(sql.raw(`ALTER TABLE layer."${tableName.replace(/"/g, '""')}" ADD COLUMN address text`));
    await db.execute(
      sql.raw(`COMMENT ON COLUMN layer."${tableName.replace(/"/g, '""')}".address IS '주소'`)
    );
    result.created.push(`${fq}.address`);
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    result.errors.push(`${fq}.address: ${msg}`);
  }
}

export async function ensureMemoTables(result?: EnsureResult): Promise<EnsureResult> {
  const out: EnsureResult = result ?? { created: [], moved: [], existed: [], errors: [] };
  await ensureSchemaLayer();
  for (const m of MEMO_TABLES) {
    await ensureBaseTable({
      table: m.tableName,
      createSql: memoCreateSql(m.tableName),
      result: out,
    });
    await ensureMemoAddressColumn(m.tableName, out);
  }
  return out;
}

const COMP_SQL = `
CREATE TABLE IF NOT EXISTS layer.comp (
  comp_key SERIAL PRIMARY KEY,
  comp_date timestamp,
  comp_cu varchar,
  comp_ct varchar,
  comp_cg varchar,
  comp_adr varchar,
  comp_name varchar,
  comp_tel varchar,
  comp_content varchar,
  comp_extra json,
  geom geometry(Point, 5181)
);
CREATE INDEX IF NOT EXISTS comp_geom_gix ON layer.comp USING GIST (geom);
COMMENT ON TABLE layer.comp IS '민원 접수';
COMMENT ON COLUMN layer.comp.comp_key IS '접수번호';
COMMENT ON COLUMN layer.comp.comp_date IS '접수일자';
COMMENT ON COLUMN layer.comp.comp_cu IS '접수자';
COMMENT ON COLUMN layer.comp.comp_ct IS '접수팀';
COMMENT ON COLUMN layer.comp.comp_cg IS '접수부서';
COMMENT ON COLUMN layer.comp.comp_adr IS '주소';
COMMENT ON COLUMN layer.comp.comp_name IS '민원인';
COMMENT ON COLUMN layer.comp.comp_tel IS '연락처';
COMMENT ON COLUMN layer.comp.comp_content IS '민원내용';
COMMENT ON COLUMN layer.comp.comp_extra IS '확장컬럼';
COMMENT ON COLUMN layer.comp.geom IS '민원 위치 (주소 기반 Point, EPSG:5181)';
`;

const COMPD_SQL = `
CREATE TABLE IF NOT EXISTS layer.compd (
  compd_key SERIAL PRIMARY KEY,
  comp_key integer NOT NULL REFERENCES layer.comp(comp_key) ON DELETE CASCADE,
  compd_date timestamp,
  compd_cu varchar,
  compd_ct varchar,
  compd_cg varchar,
  compd_state varchar,
  compd_contents varchar,
  compd_extra json
);
CREATE INDEX IF NOT EXISTS compd_comp_key_idx ON layer.compd (comp_key);
COMMENT ON TABLE layer.compd IS '민원 처리내역';
COMMENT ON COLUMN layer.compd.compd_key IS '처리내역 번호';
COMMENT ON COLUMN layer.compd.comp_key IS '접수번호';
COMMENT ON COLUMN layer.compd.compd_date IS '처리일';
COMMENT ON COLUMN layer.compd.compd_cu IS '처리자';
COMMENT ON COLUMN layer.compd.compd_ct IS '처리팀';
COMMENT ON COLUMN layer.compd.compd_cg IS '처리부서';
COMMENT ON COLUMN layer.compd.compd_state IS '처리상태';
COMMENT ON COLUMN layer.compd.compd_contents IS '처리내용';
COMMENT ON COLUMN layer.compd.compd_extra IS '확장컬럼';
`;

/** 기존 layer.comp 에 geom 없으면 추가 */
async function ensureCompGeom(result: EnsureResult): Promise<void> {
  const fq = 'layer.comp';
  try {
    if ((await tableExists('layer', 'comp')) !== 'BASE TABLE') return;
    if (!(await columnExists('layer', 'comp', 'geom'))) {
      await db.execute(
        sql.raw(`ALTER TABLE layer.comp ADD COLUMN geom geometry(Point, 5181)`)
      );
      await db.execute(
        sql.raw(`COMMENT ON COLUMN layer.comp.geom IS '민원 위치 (주소 기반 Point, EPSG:5181)'`)
      );
      result.created.push(`${fq}.geom`);
    }
    await db.execute(
      sql.raw(`CREATE INDEX IF NOT EXISTS comp_geom_gix ON layer.comp USING GIST (geom)`)
    );
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    result.errors.push(`${fq}.geom: ${msg}`);
  }
}

/** 민원 접수·처리내역 layer.comp / layer.compd */
export async function ensureComplaintTables(result?: EnsureResult): Promise<EnsureResult> {
  const out: EnsureResult = result ?? { created: [], moved: [], existed: [], errors: [] };
  await ensureSchemaLayer();
  await ensureBaseTable({
    table: 'comp',
    createSql: COMP_SQL,
    result: out,
  });
  await ensureCompGeom(out);
  await ensureBaseTable({
    table: 'compd',
    createSql: COMPD_SQL,
    result: out,
  });
  return out;
}

export async function ensureAerialWorkUnitTables(result?: EnsureResult): Promise<EnsureResult> {
  const out: EnsureResult = result ?? { created: [], moved: [], existed: [], errors: [] };
  await ensureSchemaLayer();
  await ensureBaseTable({
    table: 'work_unit',
    createSql: WORK_UNIT_SQL,
    result: out,
  });
  await ensureBaseTable({
    table: 'file_unit',
    createSql: FILE_UNIT_SQL,
    result: out,
  });
  await ensureFileUnitGeom(out);
  return out;
}

export async function ensureQgisLayerControlTables(result?: EnsureResult): Promise<EnsureResult> {
  const out: EnsureResult = result ?? { created: [], moved: [], existed: [], errors: [] };
  await ensureSchemaLayer();
  await ensureBaseTable({
    table: 'user_layer_control',
    createSql: USER_LAYER_CONTROL_SQL,
    result: out,
  });
  await ensureBaseTable({
    table: 'layer_control',
    createSql: LAYER_CONTROL_SQL,
    result: out,
  });
  return out;
}

/** 기존 필지 테이블에 토지 외 금액·실소유자·실경작자 컬럼 보강 */
async function ensureRoadRewardParcelColumns(result: EnsureResult): Promise<void> {
  const table = 'road_reward_parcel';
  const fq = `layer.${table}`;
  try {
    if ((await tableExists('layer', table)) !== 'BASE TABLE') return;

    if (await columnExists('layer', table, 'compensation_amount')) {
      await db.execute(
        sql.raw(`COMMENT ON COLUMN layer.road_reward_parcel.compensation_amount IS '토지보상금액(원)'`)
      );
    }

    const extras: { name: string; ddl: string; comment: string }[] = [
      { name: 'farming_compensation_amount', ddl: 'double precision', comment: '영농보상금액(원)' },
      { name: 'obstacle_compensation_amount', ddl: 'double precision', comment: '지장물보상금액(원)' },
      { name: 'actual_owner', ddl: 'text', comment: '실소유자' },
      { name: 'actual_cultivator', ddl: 'text', comment: '실경작자' },
    ];
    for (const col of extras) {
      if (await columnExists('layer', table, col.name)) continue;
      await db.execute(sql.raw(`ALTER TABLE layer.${table} ADD COLUMN ${col.name} ${col.ddl}`));
      await db.execute(
        sql.raw(`COMMENT ON COLUMN layer.${table}.${col.name} IS '${col.comment.replace(/'/g, "''")}'`)
      );
      result.created.push(`${fq}.${col.name}`);
    }
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    result.errors.push(`${fq}.columns: ${msg}`);
  }
}

/** 보상편입용지 · 필지목록 */
export async function ensureRoadRewardTables(result?: EnsureResult): Promise<EnsureResult> {
  const out: EnsureResult = result ?? { created: [], moved: [], existed: [], errors: [] };
  await ensureSchemaLayer();
  await ensureBaseTable({
    table: 'road_reward',
    createSql: ROAD_REWARD_SQL,
    result: out,
  });
  await ensureBaseTable({
    table: 'road_reward_parcel',
    createSql: ROAD_REWARD_PARCEL_SQL,
    result: out,
  });
  await ensureRoadRewardParcelColumns(out);
  return out;
}

/** 공사대장 필지 — 주소 컬럼 보강·구형 컬럼 제거 */
async function ensureConsDataSoloAsSchema(result: EnsureResult): Promise<void> {
  const table = 'cons_data_solo_as';
  const fq = `layer.${table}`;
  try {
    if ((await tableExists('layer', table)) !== 'BASE TABLE') return;

    if (!(await columnExists('layer', table, 'address'))) {
      await db.execute(sql.raw(`ALTER TABLE layer.${table} ADD COLUMN address text`));
      await db.execute(sql.raw(`COMMENT ON COLUMN layer.${table}.address IS '주소'`));
      result.created.push(`${fq}.address`);
    }

    if (await columnExists('layer', table, 'remark')) {
      await db.execute(
        sql.raw(
          `UPDATE layer.${table}
           SET address = COALESCE(
             NULLIF(btrim(address), ''),
             NULLIF(btrim(remark), ''),
             NULLIF(btrim(river_name), ''),
             NULLIF(btrim(solo_code), '')
           )
           WHERE address IS NULL OR btrim(address) = ''`
        )
      );
    } else if (await columnExists('layer', table, 'river_name')) {
      await db.execute(
        sql.raw(
          `UPDATE layer.${table}
           SET address = COALESCE(
             NULLIF(btrim(address), ''),
             NULLIF(btrim(river_name), ''),
             NULLIF(btrim(solo_code), '')
           )
           WHERE address IS NULL OR btrim(address) = ''`
        )
      );
    }

    for (const col of ['river_type', 'river_code', 'river_name', 'solo_code', 'remark'] as const) {
      if (!(await columnExists('layer', table, col))) continue;
      await db.execute(sql.raw(`ALTER TABLE layer.${table} DROP COLUMN ${col}`));
      result.moved.push(`${fq}.${col}(dropped)`);
    }
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    result.errors.push(`${fq}: ${msg}`);
  }
}

/** 공사대장 · 개별(필지) */
export async function ensureConsDataAsTables(result?: EnsureResult): Promise<EnsureResult> {
  const out: EnsureResult = result ?? { created: [], moved: [], existed: [], errors: [] };
  await ensureSchemaLayer();
  await ensureBaseTable({
    table: 'cons_data_as',
    createSql: CONS_DATA_AS_SQL,
    result: out,
  });
  await ensureBaseTable({
    table: 'cons_data_solo_as',
    createSql: CONS_DATA_SOLO_AS_SQL,
    result: out,
  });
  await ensureConsDataSoloAsSchema(out);
  return out;
}

export async function ensureRadiationShelterTable(result?: EnsureResult): Promise<EnsureResult> {
  const out: EnsureResult = result ?? { created: [], moved: [], existed: [], errors: [] };
  await ensureSchemaLayer();
  await ensureBaseTable({
    table: 'radiation_shelter',
    createSql: RADIATION_SHELTER_SQL,
    result: out,
  });
  return out;
}

export async function ensureWaterPlaySignTable(result?: EnsureResult): Promise<EnsureResult> {
  const out: EnsureResult = result ?? { created: [], moved: [], existed: [], errors: [] };
  await ensureSchemaLayer();
  await ensureBaseTable({
    table: 'water_play_sign',
    createSql: WATER_PLAY_SIGN_SQL,
    result: out,
  });
  for (const col of WATER_PLAY_SIGN_LAYER_COLUMNS) {
    try {
      if (await columnExists('layer', 'water_play_sign', col.name)) continue;
      await db.execute(
        sql.raw(`ALTER TABLE layer.water_play_sign ADD COLUMN ${col.name} ${col.ddl}`)
      );
      out.created.push(`layer.water_play_sign.${col.name}`);
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      out.errors.push(`layer.water_play_sign.${col.name}: ${msg}`);
    }
  }
  try {
    const geomTypeRes = await db.execute(
      sql.raw(`
        SELECT type
        FROM geometry_columns
        WHERE f_table_schema = 'layer' AND f_table_name = 'water_play_sign'
        LIMIT 1
      `)
    );
    const geomType = String(
      (geomTypeRes.rows?.[0] as { type?: string } | undefined)?.type ?? ''
    ).toUpperCase();
    if (!geomType.includes('MULTIPOLYGON')) {
      await db.execute(sql.raw(`
        ALTER TABLE layer.water_play_sign
          ALTER COLUMN geom TYPE public.geometry(MultiPolygon,5181)
          USING NULL::public.geometry
      `));
    }
    await db.execute(sql.raw(`
      UPDATE layer.water_play_sign
      SET geom = NULL
      WHERE EXISTS (
        SELECT 1
        FROM layer.water_play_sign x
        WHERE x.geom IS NOT NULL
          AND GeometryType(x.geom) IN ('POINT', 'MULTIPOINT')
      )
    `));
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    if (!/already|same type|cannot be cast/i.test(msg)) {
      out.errors.push(`layer.water_play_sign.geom: ${msg}`);
    }
  }
  await ensureBaseTable({
    table: 'water_play_box_list',
    createSql: WATER_PLAY_BOX_LIST_SQL,
    result: out,
  });
  await ensureBaseTable({
    table: 'water_play_sign_list',
    createSql: WATER_PLAY_SIGN_LIST_SQL,
    result: out,
  });
  return out;
}

/** 상·하수도 공사대장 알림설정. 공사 하나당 한 행 */
export async function ensureConsAlertSettingTable(result?: EnsureResult): Promise<EnsureResult> {
  const out: EnsureResult = result ?? { created: [], moved: [], existed: [], errors: [] };
  await ensureSchemaLayer();
  await ensureBaseTable({
    table: 'cons_alert_setting',
    createSql: CONS_ALERT_SETTING_SQL,
    result: out,
  });
  await ensureConsAlertCycleEndColumn(out);
  await ensureConsAlertCycleOnColumn(out);
  return out;
}

/** 이미 만들어진 알림설정 테이블에 반복 종료일 칸이 없으면 추가 */
async function ensureConsAlertCycleEndColumn(result: EnsureResult): Promise<void> {
  const fq = 'layer.cons_alert_setting.cycle_end';
  try {
    if ((await tableExists('layer', 'cons_alert_setting')) !== 'BASE TABLE') return;
    if (await columnExists('layer', 'cons_alert_setting', 'cycle_end')) return;
    await db.execute(
      sql.raw(
        `ALTER TABLE layer.cons_alert_setting ADD COLUMN cycle_end varchar(10) NOT NULL DEFAULT ''`
      )
    );
    await db.execute(
      sql.raw(
        `COMMENT ON COLUMN layer.cons_alert_setting.cycle_end IS '주기 알림 종료일(YYYY-MM-DD). 비어 있으면 주기 알림 없음'`
      )
    );
    result.created.push(fq);
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    result.errors.push(`${fq}: ${msg}`);
  }
}

/** 이미 만들어진 알림설정 테이블에 반복 사용 칸이 없으면 추가. 주기가 0이던 행은 끔으로 둔다 */
async function ensureConsAlertCycleOnColumn(result: EnsureResult): Promise<void> {
  const fq = 'layer.cons_alert_setting.cycle_on';
  try {
    if ((await tableExists('layer', 'cons_alert_setting')) !== 'BASE TABLE') return;
    if (await columnExists('layer', 'cons_alert_setting', 'cycle_on')) return;
    await db.execute(
      sql.raw(
        `ALTER TABLE layer.cons_alert_setting ADD COLUMN cycle_on boolean NOT NULL DEFAULT true`
      )
    );
    await db.execute(
      sql.raw(`UPDATE layer.cons_alert_setting SET cycle_on = false WHERE cycle_years = 0`)
    );
    await db.execute(
      sql.raw(`COMMENT ON COLUMN layer.cons_alert_setting.cycle_on IS '반복 알림 사용'`)
    );
    result.created.push(fq);
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    result.errors.push(`${fq}: ${msg}`);
  }
}

export async function ensureVillagePatrolTable(result?: EnsureResult): Promise<EnsureResult> {
  const out: EnsureResult = result ?? { created: [], moved: [], existed: [], errors: [] };
  await ensureSchemaLayer();
  await ensureBaseTable({
    table: 'village_patrol',
    createSql: VILLAGE_PATROL_SQL,
    result: out,
  });
  await ensureVillagePatrolAssignmentUnique(out);
  return out;
}

export async function ensureRoadWorkHandbookTables(result?: EnsureResult): Promise<EnsureResult> {
  const out: EnsureResult = result ?? { created: [], moved: [], existed: [], errors: [] };
  await ensureSchemaLayer();
  await ensureBaseTable({
    table: 'rd_work_target_review',
    createSql: RD_WORK_TARGET_REVIEW_SQL,
    result: out,
  });
  await ensureBaseTable({
    table: 'rd_hbook_mat',
    createSql: RD_HBOOK_MAT_SQL,
    result: out,
  });
  return out;
}

/** 자전거도로 정비내역. 원본 레이어가 있는 DB에만 만든다. */
export async function ensureGsanJjgExcelTable(result?: EnsureResult): Promise<EnsureResult> {
  const out: EnsureResult = result ?? { created: [], moved: [], existed: [], errors: [] };
  const layerType = await tableExists('layer', 'gsan_jjg_lm');
  if (layerType !== 'BASE TABLE') return out;
  await ensureSchemaLayer();
  await ensureBaseTable({
    table: 'gsan_jjg_excel',
    createSql: GSAN_JJG_EXCEL_SQL,
    result: out,
  });
  return out;
}

/** 개별공시지가 필지 메모 */
export async function ensureLandPriceMemoTable(result?: EnsureResult): Promise<EnsureResult> {
  const out: EnsureResult = result ?? { created: [], moved: [], existed: [], errors: [] };
  await ensureSchemaLayer();
  await ensureBaseTable({
    table: 'land_price_memo',
    createSql: LAND_PRICE_MEMO_SQL,
    result: out,
  });
  return out;
}

const DATA_HISTORY_CREATE_SQL = `
CREATE TABLE IF NOT EXISTS public.data_history (
  history_key serial PRIMARY KEY NOT NULL,
  his_gubun varchar NOT NULL,
  ftr_idn varchar NOT NULL,
  his_contents text NOT NULL,
  agency varchar,
  his_extra jsonb,
  created_at timestamp DEFAULT now() NOT NULL,
  created_by varchar NOT NULL
);
CREATE INDEX IF NOT EXISTS data_history_gubun_ftr_idx
  ON public.data_history (his_gubun, ftr_idn);
COMMENT ON TABLE public.data_history IS '시설 이력';
COMMENT ON COLUMN public.data_history.agency IS '업체';
COMMENT ON COLUMN public.data_history.his_extra IS '확장 속성(JSONB)';
`;

/** data_history.agency 컬럼 확보 (구 safedata_history rename 후 포함) */
async function ensureDataHistoryAgencyColumn(result: EnsureResult): Promise<void> {
  const fq = 'public.data_history.agency';
  try {
    if (await columnExists('public', 'data_history', 'agency')) return;
    await db.execute(sql.raw(`ALTER TABLE public.data_history ADD COLUMN agency varchar`));
    await db.execute(sql.raw(`COMMENT ON COLUMN public.data_history.agency IS '업체'`));
    result.created.push(fq);
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    result.errors.push(`${fq}: ${msg}`);
  }
}

/** data_history.his_extra 컬럼 확보 (테이블·컬럼 IF EXISTS / IF NOT EXISTS) */
async function ensureDataHistoryExtraColumn(result: EnsureResult): Promise<void> {
  const fq = 'public.data_history.his_extra';
  try {
    const existed = await columnExists('public', 'data_history', 'his_extra');
    await db.execute(sql.raw(`
      DO $his_extra$
      BEGIN
        IF EXISTS (
          SELECT 1
          FROM information_schema.tables
          WHERE table_schema = 'public'
            AND table_name = 'data_history'
            AND table_type = 'BASE TABLE'
        ) AND NOT EXISTS (
          SELECT 1
          FROM information_schema.columns
          WHERE table_schema = 'public'
            AND table_name = 'data_history'
            AND column_name = 'his_extra'
        ) THEN
          ALTER TABLE public.data_history ADD COLUMN his_extra jsonb;
          COMMENT ON COLUMN public.data_history.his_extra IS '확장 속성(JSONB)';
        END IF;
      END
      $his_extra$;
    `));
    if (!existed && (await columnExists('public', 'data_history', 'his_extra'))) {
      result.created.push(fq);
    }
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    result.errors.push(`${fq}: ${msg}`);
  }
}

/**
 * public.data_history 확보.
 * safedata_history 가 있고 data_history 가 없으면 rename, 없으면 생성.
 * agency 는 data_history 에만 추가(구 테이블 이관 시 값 이관 없음).
 */
export async function ensureDataHistoryTable(result?: EnsureResult): Promise<EnsureResult> {
  const out: EnsureResult = result ?? { created: [], moved: [], existed: [], errors: [] };
  const fq = 'public.data_history';
  const legacyFq = 'public.safedata_history';
  try {
    const hasNew = await tableExists('public', 'data_history');
    const hasLegacy = await tableExists('public', 'safedata_history');

    if (hasNew === 'BASE TABLE') {
      out.existed.push(fq);
      // 구 인덱스명이 남아 있으면 정리
      try {
        await db.execute(sql.raw(`
          DO $$
          BEGIN
            IF EXISTS (
              SELECT 1 FROM pg_class c
              JOIN pg_namespace n ON n.oid = c.relnamespace
              WHERE n.nspname = 'public' AND c.relkind = 'i'
                AND c.relname = 'safedata_history_gubun_ftr_idx'
            ) AND NOT EXISTS (
              SELECT 1 FROM pg_class c
              JOIN pg_namespace n ON n.oid = c.relnamespace
              WHERE n.nspname = 'public' AND c.relkind = 'i'
                AND c.relname = 'data_history_gubun_ftr_idx'
            ) THEN
              ALTER INDEX public.safedata_history_gubun_ftr_idx RENAME TO data_history_gubun_ftr_idx;
            END IF;
            IF EXISTS (
              SELECT 1 FROM pg_class c
              JOIN pg_namespace n ON n.oid = c.relnamespace
              WHERE n.nspname = 'public' AND c.relkind = 'i'
                AND c.relname = 'safedata_history_pkey'
            ) AND NOT EXISTS (
              SELECT 1 FROM pg_class c
              JOIN pg_namespace n ON n.oid = c.relnamespace
              WHERE n.nspname = 'public' AND c.relkind = 'i'
                AND c.relname = 'data_history_pkey'
            ) THEN
              ALTER INDEX public.safedata_history_pkey RENAME TO data_history_pkey;
            END IF;
            IF EXISTS (
              SELECT 1 FROM pg_class c
              JOIN pg_namespace n ON n.oid = c.relnamespace
              WHERE n.nspname = 'public' AND c.relkind = 'S'
                AND c.relname = 'safedata_history_history_key_seq'
            ) AND NOT EXISTS (
              SELECT 1 FROM pg_class c
              JOIN pg_namespace n ON n.oid = c.relnamespace
              WHERE n.nspname = 'public' AND c.relkind = 'S'
                AND c.relname = 'data_history_history_key_seq'
            ) THEN
              ALTER SEQUENCE public.safedata_history_history_key_seq RENAME TO data_history_history_key_seq;
            END IF;
          END $$;
        `));
      } catch (e: unknown) {
        const msg = e instanceof Error ? e.message : String(e);
        out.errors.push(`${fq} index/seq rename: ${msg}`);
      }
      await ensureDataHistoryAgencyColumn(out);
      await ensureDataHistoryExtraColumn(out);
      return out;
    }

    if (hasLegacy === 'BASE TABLE') {
      await db.execute(sql.raw(`ALTER TABLE public.safedata_history RENAME TO data_history`));
      try {
        await db.execute(sql.raw(`
          DO $$
          BEGIN
            IF EXISTS (
              SELECT 1 FROM pg_class c
              JOIN pg_namespace n ON n.oid = c.relnamespace
              WHERE n.nspname = 'public' AND c.relkind = 'i'
                AND c.relname = 'safedata_history_gubun_ftr_idx'
            ) THEN
              ALTER INDEX public.safedata_history_gubun_ftr_idx RENAME TO data_history_gubun_ftr_idx;
            END IF;
            IF EXISTS (
              SELECT 1 FROM pg_class c
              JOIN pg_namespace n ON n.oid = c.relnamespace
              WHERE n.nspname = 'public' AND c.relkind = 'i'
                AND c.relname = 'safedata_history_pkey'
            ) THEN
              ALTER INDEX public.safedata_history_pkey RENAME TO data_history_pkey;
            END IF;
            IF EXISTS (
              SELECT 1 FROM pg_class c
              JOIN pg_namespace n ON n.oid = c.relnamespace
              WHERE n.nspname = 'public' AND c.relkind = 'S'
                AND c.relname = 'safedata_history_history_key_seq'
            ) THEN
              ALTER SEQUENCE public.safedata_history_history_key_seq RENAME TO data_history_history_key_seq;
            END IF;
          END $$;
        `));
      } catch (e: unknown) {
        const msg = e instanceof Error ? e.message : String(e);
        out.errors.push(`${fq} index/seq rename: ${msg}`);
      }
      try {
        await db.execute(sql.raw(`COMMENT ON TABLE public.data_history IS '시설 이력'`));
      } catch {
        /* ignore */
      }
      out.moved.push(`${legacyFq}→${fq}`);
      await ensureDataHistoryAgencyColumn(out);
      await ensureDataHistoryExtraColumn(out);
      return out;
    }

    await execSqlStatements(DATA_HISTORY_CREATE_SQL);
    out.created.push(fq);
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    out.errors.push(`${fq}: ${msg}`);
  }
  return out;
}

/** public.layer_extra_def — 추가속성 정의 (점용 본대 extra 컬럼과는 별개) */
export async function ensureLayerExtraDefTable(result?: EnsureResult): Promise<EnsureResult> {
  const out: EnsureResult = result ?? { created: [], moved: [], existed: [], errors: [] };
  const fq = 'public.layer_extra_def';
  try {
    const { ensureLayerExtraDefTable: ensureDef } = await import('@/service/layerExtraService');
    const r = await ensureDef();
    if (!r.ok) {
      out.errors.push(`${fq}: ${r.error ?? 'failed'}`);
      return out;
    }
    const exists = await tableExists('public', 'layer_extra_def');
    if (exists === 'BASE TABLE') out.existed.push(fq);
    else out.created.push(fq);
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    out.errors.push(`${fq}: ${msg}`);
  }
  return out;
}

/** public.layer_extra_source — SHP 추가속성 원본 필드 이력 */
export async function ensureLayerExtraSourceTable(result?: EnsureResult): Promise<EnsureResult> {
  const out: EnsureResult = result ?? { created: [], moved: [], existed: [], errors: [] };
  const fq = 'public.layer_extra_source';
  try {
    const { ensureLayerExtraSourceTable: ensureSrc } = await import('@/service/layerExtraService');
    const r = await ensureSrc();
    if (!r.ok) {
      out.errors.push(`${fq}: ${r.error ?? 'failed'}`);
      return out;
    }
    const exists = await tableExists('public', 'layer_extra_source');
    if (exists === 'BASE TABLE') out.existed.push(fq);
    else out.created.push(fq);
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    out.errors.push(`${fq}: ${msg}`);
  }
  return out;
}

const LAYER_DOWNLOAD_AUTH_SQL = `
CREATE TABLE IF NOT EXISTS public.layer_download_auth (
  table_schema varchar NOT NULL,
  table_name varchar NOT NULL,
  auth_type varchar NOT NULL DEFAULT 'auto',
  auth_detail jsonb,
  updated_at timestamp NOT NULL DEFAULT now(),
  PRIMARY KEY (table_schema, table_name)
);
`;

/** 레이어 다운로드 권한 테이블 확보 — 멱등(RENAME 우선·재백필 금지·IF NOT EXISTS) */
export async function ensureLayerDownloadAuthTable(
  result?: EnsureResult
): Promise<EnsureResult> {
  const out: EnsureResult = result ?? { created: [], moved: [], existed: [], errors: [] };
  const fq = 'public.layer_download_auth';
  const ggnrEnv = (process.env.GGNR_ENV ?? '').trim().toLowerCase();

  const safeExec = async (label: string, fn: () => Promise<void>) => {
    try {
      await fn();
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      out.errors.push(`${fq}.${label}: ${msg}`);
    }
  };

  try {
    const existed = await tableExists('public', 'layer_download_auth');
    await safeExec('create', async () => {
      await db.execute(sql.raw(LAYER_DOWNLOAD_AUTH_SQL));
    });
    if (existed === 'BASE TABLE') out.existed.push(fq);
    else out.created.push(fq);

    // auth_type 확보: shp만 → RENAME / 둘 다 없음 → ADD / auth 있음 → 스킵(재복사 금지)
    const hasShp = await columnExists('public', 'layer_download_auth', 'shp_excel');
    const hasAuth = await columnExists('public', 'layer_download_auth', 'auth_type');
    if (hasShp && !hasAuth) {
      await safeExec('rename_shp_excel', async () => {
        await db.execute(
          sql.raw(
            `ALTER TABLE public.layer_download_auth RENAME COLUMN shp_excel TO auth_type`
          )
        );
        out.moved.push(`${fq}.shp_excel->auth_type`);
      });
    } else if (!hasShp && !hasAuth) {
      await safeExec('add_auth_type', async () => {
        await db.execute(
          sql.raw(
            `ALTER TABLE public.layer_download_auth ADD COLUMN IF NOT EXISTS auth_type varchar NOT NULL DEFAULT 'auto'`
          )
        );
        out.created.push(`${fq}.auth_type`);
      });
    }

    if (!(await columnExists('public', 'layer_download_auth', 'auth_detail'))) {
      await safeExec('add_auth_detail', async () => {
        await db.execute(
          sql.raw(
            `ALTER TABLE public.layer_download_auth ADD COLUMN IF NOT EXISTS auth_detail jsonb`
          )
        );
        out.created.push(`${fq}.auth_detail`);
      });
    }

    if (!(await columnExists('public', 'layer_download_auth', 'updated_at'))) {
      await safeExec('add_updated_at', async () => {
        await db.execute(
          sql.raw(
            `ALTER TABLE public.layer_download_auth ADD COLUMN IF NOT EXISTS updated_at timestamp NOT NULL DEFAULT now()`
          )
        );
        out.created.push(`${fq}.updated_at`);
      });
    }

    // 구 attachment 제거 — dig/demo
    if (
      (ggnrEnv === 'dev' || ggnrEnv === 'demo') &&
      (await columnExists('public', 'layer_download_auth', 'attachment'))
    ) {
      await safeExec('drop_attachment', async () => {
        await db.execute(
          sql.raw(`ALTER TABLE public.layer_download_auth DROP COLUMN IF EXISTS attachment`)
        );
        out.moved.push(`${fq}.attachment`);
      });
    }

    // 옛 shp_excel 정리 — dig/demo만 (prod는 방치)
    if (
      (ggnrEnv === 'dev' || ggnrEnv === 'demo') &&
      (await columnExists('public', 'layer_download_auth', 'shp_excel'))
    ) {
      await safeExec('drop_shp_excel', async () => {
        await db.execute(
          sql.raw(`ALTER TABLE public.layer_download_auth DROP COLUMN IF EXISTS shp_excel`)
        );
        out.moved.push(`${fq}.shp_excel`);
      });
    }

    await safeExec('comments', async () => {
      await db.execute(
        sql.raw(`COMMENT ON TABLE public.layer_download_auth IS '레이어 다운로드 승인권한(SHP·엑셀·첨부)'`)
      );
      await db.execute(
        sql.raw(
          `COMMENT ON COLUMN public.layer_download_auth.table_schema IS '스키마(layer|public_layer)'`
        )
      );
      await db.execute(
        sql.raw(`COMMENT ON COLUMN public.layer_download_auth.table_name IS '테이블명'`)
      );
      if (await columnExists('public', 'layer_download_auth', 'auth_type')) {
        await db.execute(
          sql.raw(
            `COMMENT ON COLUMN public.layer_download_auth.auth_type IS '승인유형(auto|admin|team|none)'`
          )
        );
      }
      if (await columnExists('public', 'layer_download_auth', 'auth_detail')) {
        await db.execute(
          sql.raw(
            `COMMENT ON COLUMN public.layer_download_auth.auth_detail IS 'team 시 승인 부서 ug_name 배열(jsonb)'`
          )
        );
      }
      if (await columnExists('public', 'layer_download_auth', 'updated_at')) {
        await db.execute(
          sql.raw(`COMMENT ON COLUMN public.layer_download_auth.updated_at IS '수정시각'`)
        );
      }
    });

    // geometry_columns 기준 미등록 레이어 시드
    if (await columnExists('public', 'layer_download_auth', 'auth_type')) {
      await safeExec('seed', async () => {
        await db.execute(
          sql.raw(`
            INSERT INTO public.layer_download_auth (table_schema, table_name, auth_type, auth_detail, updated_at)
            SELECT g.f_table_schema, g.f_table_name, 'auto', NULL, now()
            FROM geometry_columns g
            WHERE g.f_table_schema IN ('layer', 'public_layer')
              AND g.f_table_name !~* '_bak[0-9]*$'
              AND g.f_table_name !~* '^_(cmp_|sync_|rctmp_)'
            ON CONFLICT (table_schema, table_name) DO NOTHING
          `)
        );
      });
    }
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    out.errors.push(`${fq}: ${msg}`);
  }
  return out;
}

/** instrumentation / 수동 호출용 */
export async function ensureLayerAppTables(): Promise<EnsureResult> {
  const result: EnsureResult = { created: [], moved: [], existed: [], errors: [] };
  try {
    await ensureSchemaLayer();
    await ensureSchemaLandLinkage();
    await ensureLayerExtraDefTable(result);
    await ensureDataHistoryTable(result);
    await ensureLayerExtraSourceTable(result);
    await ensureRoadUseLedgerTables(result);
    await ensureRoadFrontageBuildingTables(result);
    await ensureRoadFrontageMarkerTables(result);
    await ensureOccupationLedgerTables(result);
    await ensureNglFeeListTables(result);
    await ensureFmsTables(result);
    await ensureSpfTables(result);
    await ensureNextGenLinkageTables(result);
    await ensureMemoTables(result);
    await ensureComplaintTables(result);
    await ensureAerialWorkUnitTables(result);
    await ensureQgisLayerControlTables(result);
    await ensureRoadRewardTables(result);
    await ensureConsDataAsTables(result);
    await ensureRadiationShelterTable(result);
    await ensureWaterPlaySignTable(result);
    await ensureVillagePatrolTable(result);
    await ensureConsAlertSettingTable(result);
    await ensureRoadWorkHandbookTables(result);
    await ensureLandPriceMemoTable(result);
    await ensureGsanJjgExcelTable(result);
    await ensureLayerDownloadAuthTable(result);
    await ensureDataRequestFileTable(result);
    if ((process.env.GGNR_PROJECT ?? '').trim() === 'odor_ph') {
      await ensureOdorLinkageTables(result);
    }
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    result.errors.push(msg);
  }
  return result;
}

const DATA_REQUEST_FILE_CREATE_SQL = `
CREATE TABLE IF NOT EXISTS public.data_request_file (
  drf_key serial PRIMARY KEY,
  file_group_key integer NOT NULL,
  file_user_id varchar NOT NULL,
  file_user_name varchar,
  file_ug_name varchar,
  file_accept varchar NOT NULL DEFAULT 'Y',
  file_accept_author varchar NOT NULL DEFAULT '',
  file_accept_date timestamp,
  file_accept_user varchar,
  file_path varchar NOT NULL,
  file_type varchar NOT NULL,
  file_date timestamp NOT NULL,
  file_pledge boolean NOT NULL DEFAULT true,
  file_layer varchar,
  file_layer_kor varchar,
  file_layer_key varchar,
  file_success varchar NOT NULL DEFAULT 'Y',
  file_is_del boolean NOT NULL DEFAULT false,
  user_ip varchar,
  file_zip_name varchar,
  file_etc text
)
`;

/** data_request_file 확보 + file_layer_key 등 누락 컬럼 IF NOT EXISTS */
export async function ensureDataRequestFileTable(
  result?: EnsureResult
): Promise<EnsureResult> {
  const out: EnsureResult = result ?? { created: [], moved: [], existed: [], errors: [] };
  const fq = 'public.data_request_file';
  try {
    const existed = await tableExists('public', 'data_request_file');
    await db.execute(sql.raw(DATA_REQUEST_FILE_CREATE_SQL));
    if (existed === 'BASE TABLE') out.existed.push(fq);
    else out.created.push(fq);

    try {
      await db.execute(
        sql.raw(`COMMENT ON TABLE public.data_request_file IS '데이터요청(보안서약·다운로드)'`)
      );
    } catch {
      /* comment optional */
    }

    const cols: Array<{ name: string; ddl: string; comment?: string }> = [
      { name: 'file_layer_key', ddl: 'varchar', comment: '첨부폴더명(pk)' },
      { name: 'file_layer', ddl: 'varchar', comment: '레이어영문명(부모 우선)' },
      { name: 'file_layer_kor', ddl: 'varchar' },
      { name: 'file_accept_date', ddl: 'timestamp', comment: '승인일시' },
      { name: 'file_etc', ddl: 'text' },
    ];
    for (const col of cols) {
      if (await columnExists('public', 'data_request_file', col.name)) continue;
      await db.execute(
        sql.raw(
          `ALTER TABLE public.data_request_file ADD COLUMN IF NOT EXISTS ${col.name} ${col.ddl}`
        )
      );
      if (col.comment) {
        try {
          await db.execute(
            sql.raw(
              `COMMENT ON COLUMN public.data_request_file.${col.name} IS '${col.comment.replace(/'/g, "''")}'`
            )
          );
        } catch {
          /* comment optional */
        }
      }
      out.created.push(`${fq}.${col.name}`);
    }

    // 기존 테이블에 file_layer_key가 이미 있어도 코멘트만 보강
    if (await columnExists('public', 'data_request_file', 'file_layer_key')) {
      try {
        await db.execute(
          sql.raw(
            `COMMENT ON COLUMN public.data_request_file.file_layer_key IS '첨부폴더명(pk)'`
          )
        );
      } catch {
        /* ignore */
      }
    }

    // 과거 표기 레이어(SHP) → SHP 통일 (best-effort)
    try {
      await db.execute(
        sql.raw(
          `UPDATE public.data_request_file SET file_type = 'SHP' WHERE file_type = '레이어(SHP)'`
        )
      );
    } catch {
      /* ignore */
    }
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    out.errors.push(`${fq}: ${msg}`);
  }
  return out;
}
