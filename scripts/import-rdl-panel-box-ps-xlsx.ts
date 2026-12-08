/**
 * 분전함 엑셀(위경도) → layer.rdl_panel_box_ps
 * - 테이블이 이미 있으면 중단 (DROP 없음)
 * - 한 트랜잭션: CREATE → INSERT 전부 성공 시 COMMIT, 실패 시 ROLLBACK
 * - 위경도(4326) → geom(5181)
 *
 * 사용: GGNR_PROJECT=road_gs GGNR_ENV=dev npx tsx scripts/import-rdl-panel-box-ps-xlsx.ts <xlsx경로>
 */
import { Pool, type PoolClient } from 'pg';
import * as XLSX from 'xlsx';
import { getProjectEnvVars, loadProjectEnv } from './load-project-env';

const TABLE = 'rdl_panel_box_ps';
const SHEET = 'default';
const BATCH = 400;

/** 엑셀 헤더 → DB 컬럼 */
const COLUMN_MAP: [string, string][] = [
  ['관리번호', 'manage_no'],
  ['시설종류', 'fclt_type'],
  ['행정동', 'hangdong'],
  ['노선', 'road_line'],
  ['세부지역', 'detail_area'],
  ['주소', 'addr'],
  ['분전함형태', 'box_type'],
  ['분전함업체', 'box_vendor'],
  ['제어기종류', 'ctrl_type'],
  ['제어기업체', 'ctrl_vendor'],
  ['배선차단기(A)', 'wire_breaker_a'],
  ['누전차단기(A)', 'leak_breaker_a'],
  ['전자접촉기', 'magnet_contactor'],
  ['서지보호기', 'surge_protector'],
  ['보조제어기', 'aux_ctrl'],
  ['계량기번호', 'meter_no'],
  ['계약전력(kW)', 'contract_kw'],
  ['고객번호', 'cust_no'],
  ['개통번호', 'open_no'],
  ['모뎀S/N', 'modem_sn'],
  ['설치업체', 'install_vendor'],
  ['최초설치일자', 'first_install_ymd'],
  ['철거일자', 'remove_ymd'],
  ['메모', 'memo'],
];
const TEXT_COLS = COLUMN_MAP.map(([, c]) => c);

function tx(v: unknown): string | null {
  if (v == null) return null;
  const s = String(v).trim();
  return s === '' ? null : s;
}

function toNum(v: unknown): number | null {
  const n = Number(String(v ?? '').trim());
  return Number.isFinite(n) ? n : null;
}

function makePool(): Pool {
  const project = (process.env.GGNR_PROJECT ?? 'road_gs').trim() || 'road_gs';
  const env = (process.env.GGNR_ENV ?? 'dev').trim() || 'dev';
  loadProjectEnv(project, env);
  const vars = getProjectEnvVars(project, env);
  return new Pool({
    host: vars.DATABASE_HOST || process.env.DATABASE_HOST,
    port: Number(vars.DATABASE_PORT || process.env.DATABASE_PORT || 5432),
    database: vars.DATABASE_NAME || process.env.DATABASE_NAME,
    user: vars.DATABASE_USER || process.env.DATABASE_USER,
    password: vars.DATABASE_PASSWORD || process.env.DATABASE_PASSWORD,
    max: 1,
  });
}

async function createTable(client: PoolClient): Promise<void> {
  const textCols = TEXT_COLS.map((c) => `  ${c} text`).join(',\n');
  await client.query(`
    CREATE TABLE layer.${TABLE} (
      id serial PRIMARY KEY,
${textCols},
      lat double precision,
      lon double precision,
      geom geometry(Point, 5181)
    )
  `);
  await client.query(`CREATE INDEX ${TABLE}_geom_gix ON layer.${TABLE} USING GIST (geom)`);
  await client.query(`CREATE INDEX ${TABLE}_manage_no_idx ON layer.${TABLE} (manage_no)`);
}

type Row = { values: (string | null)[]; lat: number | null; lon: number | null };

function readRows(xlsxPath: string): Row[] {
  const wb = XLSX.readFile(xlsxPath);
  const ws = wb.Sheets[SHEET];
  if (!ws) throw new Error(`시트 없음: ${SHEET}`);
  const raw = XLSX.utils.sheet_to_json<Record<string, unknown>>(ws, { defval: '' });
  return raw.map((r) => ({
    values: COLUMN_MAP.map(([head]) => tx(r[head])),
    lat: toNum(r['위도']),
    lon: toNum(r['경도']),
  }));
}

async function insertBatch(client: PoolClient, rows: Row[]): Promise<void> {
  if (rows.length === 0) return;
  const cols = [...TEXT_COLS, 'lat', 'lon'];
  const params: unknown[] = [];
  const valueSql: string[] = [];
  let p = 1;
  for (const r of rows) {
    const ph: string[] = [];
    for (let i = 0; i < cols.length; i++) ph.push(`$${p++}`);
    // geom: 위경도(4326) → 5181. 좌표가 없으면 NULL
    const geomSql =
      r.lat != null && r.lon != null
        ? `ST_Transform(ST_SetSRID(ST_MakePoint($${p++}, $${p++}), 4326), 5181)`
        : `NULL`;
    if (r.lat != null && r.lon != null) {
      params.push(...r.values, r.lat, r.lon, r.lon, r.lat);
    } else {
      params.push(...r.values, r.lat, r.lon);
    }
    valueSql.push(`(${ph.join(',')},${geomSql})`);
  }
  await client.query(
    `INSERT INTO layer.${TABLE} (${cols.join(',')}, geom) VALUES ${valueSql.join(',')}`,
    params
  );
}

async function main(): Promise<void> {
  const xlsxPath = process.argv[2];
  if (!xlsxPath) throw new Error('엑셀 경로를 인자로 주세요.');

  const rows = readRows(xlsxPath);
  console.log(`[read] ${rows.length}행 (${xlsxPath})`);
  const noCoord = rows.filter((r) => r.lat == null || r.lon == null).length;
  console.log(`[read] 좌표 없음 ${noCoord}행 (geom NULL로 저장)`);

  const pool = makePool();
  const client = await pool.connect();
  try {
    const exists = await client.query<{ r: string | null }>(
      `SELECT to_regclass($1) AS r`,
      [`layer.${TABLE}`]
    );
    if (exists.rows[0]?.r) {
      throw new Error(`layer.${TABLE} 이미 존재 — 중단 (덮어쓰지 않음)`);
    }

    await client.query('BEGIN');
    await createTable(client);
    for (let i = 0; i < rows.length; i += BATCH) {
      await insertBatch(client, rows.slice(i, i + BATCH));
    }
    const cnt = await client.query<{ n: number }>(`SELECT count(*)::int AS n FROM layer.${TABLE}`);
    if (cnt.rows[0]?.n !== rows.length) {
      throw new Error(`건수 불일치: 엑셀 ${rows.length} / DB ${cnt.rows[0]?.n}`);
    }
    await client.query('COMMIT');
    console.log(`[done] layer.${TABLE} ${cnt.rows[0].n}건 저장`);
  } catch (e) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw e;
  } finally {
    client.release();
    await pool.end();
  }
}

main().catch((e) => {
  console.error('[error]', e instanceof Error ? e.message : e);
  process.exit(1);
});
