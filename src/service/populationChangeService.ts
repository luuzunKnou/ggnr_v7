/**
 * 인구변화 — shp_data 적재 테이블 조회.
 * 주제 접두어(pop_resident 등) + 연도 접미사(_2023)로 표를 찾고, 화면용 칸으로 맞춘다.
 */
import { pool } from '@/database/db';

const SCHEMA = 'layer';
const OUT_SRID = 5187;
const FALLBACK_SRID = 5181;

const YEAR_PREFIX = {
  resident: 'pop_resident',
  foreigner: 'pop_foreigner',
  floating: 'pop_floating',
} as const;

const ADMIN_PREFIX = 'pop_admin_dong';
const TYPE_PREFIX = 'pop_settle_type';

export type PopulationResidentRow = {
  gid: string;
  addr: string;
  addr1: string;
  addr2: string;
  dong: string;
  v23: number;
  v25: number;
  m23: number;
  m25: number;
  f23: number;
  f25: number;
  a0_23: number;
  a0_25: number;
  a10_23: number;
  a10_25: number;
  a20_23: number;
  a20_25: number;
  a30_23: number;
  a30_25: number;
  a40_23: number;
  a40_25: number;
  a50_23: number;
  a50_25: number;
  a60_23: number;
  a60_25: number;
  a70_23: number;
  a70_25: number;
  e23: number;
  e25: number;
};

export type PopulationForeignerRow = {
  gid: string;
  addr: string;
  addr1: string;
  addr2: string;
  dong: string;
  v23: number;
  v25: number;
  m23: number;
  m25: number;
  f23: number;
  f25: number;
  u20_23: number;
  u20_25: number;
  a20_23: number;
  a20_25: number;
  a30_23: number;
  a30_25: number;
  a40_23: number;
  a40_25: number;
  a50_23: number;
  a50_25: number;
  a60_23: number;
  a60_25: number;
};

export type PopulationFloatingRow = {
  gid: string;
  addr: string;
  addr1: string;
  addr2: string;
  dong: string;
  v23: number;
  v25: number;
  m01: number;
  m02: number;
  m03: number;
  m04: number;
  m05: number;
  m06: number;
  m07: number;
  m08: number;
  m09: number;
  m10: number;
  m11: number;
  m12: number;
};

export type PopulationAdminRow = {
  name: string;
  r23: number;
  r25: number;
  rm23: number;
  rm25: number;
  rf23: number;
  rf25: number;
  f23: number;
  f25: number;
  fm23: number;
  fm25: number;
  ff23: number;
  ff25: number;
  fl23: number;
  fl25: number;
};

export type PopulationRichPayload = {
  resident: PopulationResidentRow[];
  foreigner: PopulationForeignerRow[];
  floating: PopulationFloatingRow[];
  admin: PopulationAdminRow[];
};

type YearTable = { year: number; table: string };

function quoteIdent(name: string): string {
  return `"${name.replace(/"/g, '""')}"`;
}

function qTable(table: string): string {
  return `${quoteIdent(SCHEMA)}.${quoteIdent(table)}`;
}

function num(value: unknown): number {
  if (value == null || value === '') return 0;
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
  const s = String(value).trim();
  if (!s || /^\*+$/.test(s)) return 0;
  const n = Number(s.replace(/,/g, ''));
  return Number.isFinite(n) ? n : 0;
}

function str(value: unknown): string {
  return value == null ? '' : String(value).trim();
}

function pick(row: Record<string, unknown>, names: string[]): unknown {
  const keys = Object.keys(row);
  for (const name of names) {
    if (Object.prototype.hasOwnProperty.call(row, name) && row[name] != null && row[name] !== '') {
      return row[name];
    }
    const hit = keys.find((k) => k.toLowerCase() === name.toLowerCase());
    if (hit && row[hit] != null && row[hit] !== '') return row[hit];
  }
  return null;
}

function addr1Of(row: Record<string, unknown>): string {
  return str(pick(row, ['주소1', 'addr', 'lot_addr', '주소']));
}

function addr2Of(row: Record<string, unknown>): string {
  return str(pick(row, ['주소2']));
}

function addrFields(row: Record<string, unknown>) {
  const addr1 = addr1Of(row);
  const addr2 = addr2Of(row);
  return {
    addr1,
    addr2,
    addr: [addr1, addr2].filter(Boolean).join(' '),
  };
}

function gidOf(row: Record<string, unknown>): string {
  return str(pick(row, ['gid', 'grid_cd', '격자번호']));
}

async function listTables(): Promise<string[]> {
  const res = await pool.query<{ table_name: string }>(
    `SELECT table_name
     FROM information_schema.tables
     WHERE table_schema = $1 AND table_type = 'BASE TABLE'`,
    [SCHEMA]
  );
  return res.rows.map((r) => r.table_name);
}

function yearTables(all: string[], prefix: string): YearTable[] {
  const re = new RegExp(`^${prefix}_(\\d{4})$`);
  return all
    .map((table) => {
      const m = table.match(re);
      return m ? { year: Number(m[1]), table } : null;
    })
    .filter((x): x is YearTable => x != null)
    .sort((a, b) => a.year - b.year);
}

function latestNamed(all: string[], prefix: string): string | null {
  if (all.includes(prefix)) return prefix;
  const years = yearTables(all, prefix);
  return years.length ? years[years.length - 1]!.table : null;
}

function tableForYear(years: YearTable[], year: number): string | null {
  return years.find((y) => y.year === year)?.table ?? null;
}

async function geomColumn(table: string): Promise<string> {
  const res = await pool.query<{ f_geometry_column: string }>(
    `SELECT f_geometry_column
     FROM geometry_columns
     WHERE f_table_schema = $1 AND f_table_name = $2
     ORDER BY CASE WHEN lower(f_geometry_column) = 'geom' THEN 0 ELSE 1 END
     LIMIT 1`,
    [SCHEMA, table]
  );
  const name = res.rows[0]?.f_geometry_column;
  if (!name) throw new Error(`${table} 도형 칸이 없습니다.`);
  return name;
}

async function readRows(table: string): Promise<Record<string, unknown>[]> {
  const res = await pool.query(`SELECT * FROM ${qTable(table)}`);
  return res.rows as Record<string, unknown>[];
}

async function dongByGid(gridTable: string, adminTable: string | null): Promise<Map<string, string>> {
  const map = new Map<string, string>();
  if (!adminTable) return map;
  const gGeom = await geomColumn(gridTable);
  const dGeom = await geomColumn(adminTable);
  const sql = `
    SELECT g.*, d.*
    FROM ${qTable(gridTable)} g
    JOIN ${qTable(adminTable)} d
      ON ST_Intersects(
        ST_PointOnSurface(g.${quoteIdent(gGeom)}),
        d.${quoteIdent(dGeom)}
      )
  `;
  const res = await pool.query(sql);
  for (const row of res.rows as Record<string, unknown>[]) {
    const gid = gidOf(row);
    const dong = str(pick(row, ['행정동명', 'adm_dong', 'dong']));
    if (gid && dong && !map.has(gid)) map.set(gid, dong);
  }
  return map;
}

function indexByGid(rows: Record<string, unknown>[]): Map<string, Record<string, unknown>> {
  const map = new Map<string, Record<string, unknown>>();
  for (const row of rows) {
    const gid = gidOf(row);
    if (gid) map.set(gid, row);
  }
  return map;
}

function unionGids(...maps: Map<string, Record<string, unknown>>[]): string[] {
  const set = new Set<string>();
  for (const m of maps) for (const k of m.keys()) set.add(k);
  return [...set];
}

function dongOf(
  gid: string,
  a: Record<string, unknown> | undefined,
  b: Record<string, unknown> | undefined,
  joined: Map<string, string>
): string {
  return (
    str(pick(a ?? {}, ['행정동명', 'adm_dong', 'dong'])) ||
    str(pick(b ?? {}, ['행정동명', 'adm_dong', 'dong'])) ||
    joined.get(gid) ||
    ''
  );
}

async function loadYearPair(prefix: string): Promise<{
  y2023: Map<string, Record<string, unknown>>;
  y2025: Map<string, Record<string, unknown>>;
  latestTable: string;
}> {
  const all = await listTables();
  const years = yearTables(all, prefix);
  const t23 = tableForYear(years, 2023);
  const t25 = tableForYear(years, 2025);
  if (!t23 && !t25) {
    throw new Error(`${prefix}_2023 또는 ${prefix}_2025 표가 없습니다. SHP를 DB에 올려 주세요.`);
  }
  const [rows23, rows25] = await Promise.all([
    t23 ? readRows(t23) : Promise.resolve([]),
    t25 ? readRows(t25) : Promise.resolve([]),
  ]);
  return {
    y2023: indexByGid(rows23),
    y2025: indexByGid(rows25),
    latestTable: t25 ?? t23!,
  };
}

function residentSlice(row: Record<string, unknown> | undefined) {
  const r = row ?? {};
  return {
    v: num(pick(r, ['전체인구', '전체', 'v'])),
    m: num(pick(r, ['남자인구', '남자'])),
    f: num(pick(r, ['여자인구', '여자'])),
    a0: num(pick(r, ['10세미만'])),
    a10: num(pick(r, ['10대'])),
    a20: num(pick(r, ['20대'])),
    a30: num(pick(r, ['30대'])),
    a40: num(pick(r, ['40대'])),
    a50: num(pick(r, ['50대'])),
    a60: num(pick(r, ['60대'])),
    a70: num(pick(r, ['70세이상'])),
    e: num(pick(r, ['65세초과', '고령인구'])),
  };
}

function foreignerSlice(row: Record<string, unknown> | undefined) {
  const r = row ?? {};
  return {
    v: num(pick(r, ['외국인수', '전체인구'])),
    m: num(pick(r, ['남자인구', '남자'])),
    f: num(pick(r, ['여자인구', '여자'])),
    u20: num(pick(r, ['20세미만'])),
    a20: num(pick(r, ['20대'])),
    a30: num(pick(r, ['30대'])),
    a40: num(pick(r, ['40대'])),
    a50: num(pick(r, ['50대'])),
    a60: num(pick(r, ['60세이상', '60대'])),
  };
}

function floatingValue(row: Record<string, unknown> | undefined): number {
  return num(pick(row ?? {}, ['전체유동', '전체유입', '전체인구', '유동인구']));
}

function monthValue(row: Record<string, unknown> | undefined, month: number): number {
  const mm = String(month).padStart(2, '0');
  return num(pick(row ?? {}, [`${mm}월전체`, `${month}월전체`, `m${mm}`]));
}

export async function loadRichData(): Promise<PopulationRichPayload> {
  const all = await listTables();
  const adminTable = latestNamed(all, ADMIN_PREFIX);
  const adminRows = adminTable ? await readRows(adminTable) : [];

  const residentPair = await loadYearPair(YEAR_PREFIX.resident);
  const foreignerPair = await loadYearPair(YEAR_PREFIX.foreigner);
  const floatingPair = await loadYearPair(YEAR_PREFIX.floating);

  const [residentDong, foreignerDong] = await Promise.all([
    dongByGid(residentPair.latestTable, adminTable),
    dongByGid(foreignerPair.latestTable, adminTable),
  ]);

  const resident: PopulationResidentRow[] = unionGids(residentPair.y2023, residentPair.y2025).map(
    (gid) => {
      const a = residentPair.y2023.get(gid);
      const b = residentPair.y2025.get(gid);
      const s23 = residentSlice(a);
      const s25 = residentSlice(b);
      return {
        gid,
        ...addrFields(b ?? a ?? {}),
        dong: dongOf(gid, a, b, residentDong),
        v23: s23.v,
        v25: s25.v,
        m23: s23.m,
        m25: s25.m,
        f23: s23.f,
        f25: s25.f,
        a0_23: s23.a0,
        a0_25: s25.a0,
        a10_23: s23.a10,
        a10_25: s25.a10,
        a20_23: s23.a20,
        a20_25: s25.a20,
        a30_23: s23.a30,
        a30_25: s25.a30,
        a40_23: s23.a40,
        a40_25: s25.a40,
        a50_23: s23.a50,
        a50_25: s25.a50,
        a60_23: s23.a60,
        a60_25: s25.a60,
        a70_23: s23.a70,
        a70_25: s25.a70,
        e23: s23.e,
        e25: s25.e,
      };
    }
  );

  const foreigner: PopulationForeignerRow[] = unionGids(
    foreignerPair.y2023,
    foreignerPair.y2025
  ).map((gid) => {
    const a = foreignerPair.y2023.get(gid);
    const b = foreignerPair.y2025.get(gid);
    const s23 = foreignerSlice(a);
    const s25 = foreignerSlice(b);
    return {
      gid,
      ...addrFields(b ?? a ?? {}),
      dong: dongOf(gid, a, b, foreignerDong),
      v23: s23.v,
      v25: s25.v,
      m23: s23.m,
      m25: s25.m,
      f23: s23.f,
      f25: s25.f,
      u20_23: s23.u20,
      u20_25: s25.u20,
      a20_23: s23.a20,
      a20_25: s25.a20,
      a30_23: s23.a30,
      a30_25: s25.a30,
      a40_23: s23.a40,
      a40_25: s25.a40,
      a50_23: s23.a50,
      a50_25: s25.a50,
      a60_23: s23.a60,
      a60_25: s25.a60,
    };
  });

  const floating: PopulationFloatingRow[] = unionGids(floatingPair.y2023, floatingPair.y2025).map(
    (gid) => {
      const a = floatingPair.y2023.get(gid);
      const b = floatingPair.y2025.get(gid);
      return {
        gid,
        ...addrFields(b ?? a ?? {}),
        dong: dongOf(gid, a, b, new Map()),
        v23: floatingValue(a),
        v25: floatingValue(b),
        m01: monthValue(b, 1),
        m02: monthValue(b, 2),
        m03: monthValue(b, 3),
        m04: monthValue(b, 4),
        m05: monthValue(b, 5),
        m06: monthValue(b, 6),
        m07: monthValue(b, 7),
        m08: monthValue(b, 8),
        m09: monthValue(b, 9),
        m10: monthValue(b, 10),
        m11: monthValue(b, 11),
        m12: monthValue(b, 12),
      };
    }
  );

  const admin: PopulationAdminRow[] = adminRows
    .map((row) => ({
      name: str(pick(row, ['행정동명', 'name'])),
      r23: num(pick(row, ['23말거주', '23거주수', 'r2023'])),
      r25: num(pick(row, ['25거주수', 'r2025'])),
      rm23: num(pick(row, ['23말거남', '23거주남'])),
      rm25: num(pick(row, ['25거주남'])),
      rf23: num(pick(row, ['23말거여', '23거주여'])),
      rf25: num(pick(row, ['25거주여'])),
      f23: num(pick(row, ['23외국수'])),
      f25: num(pick(row, ['25외국수'])),
      fm23: num(pick(row, ['23외국남'])),
      fm25: num(pick(row, ['25외국남'])),
      ff23: num(pick(row, ['23외국여'])),
      ff25: num(pick(row, ['25외국여'])),
      fl23: num(pick(row, ['23유동수'])),
      fl25: num(pick(row, ['25유동수'])),
    }))
    .filter((r) => r.name);

  return { resident, foreigner, floating, admin };
}

async function toFeatureCollection(
  table: string,
  mapProps: (row: Record<string, unknown>) => Record<string, unknown>
): Promise<{ type: 'FeatureCollection'; features: unknown[] }> {
  const geom = await geomColumn(table);
  const geomSql = `CASE
    WHEN ST_SRID(t.${quoteIdent(geom)}) IS NULL OR ST_SRID(t.${quoteIdent(geom)}) = 0
      THEN ST_Transform(ST_SetSRID(t.${quoteIdent(geom)}, ${FALLBACK_SRID}), ${OUT_SRID})
    WHEN ST_SRID(t.${quoteIdent(geom)}) = ${OUT_SRID}
      THEN t.${quoteIdent(geom)}
    ELSE ST_Transform(t.${quoteIdent(geom)}, ${OUT_SRID})
  END`;
  const res = await pool.query(
    `SELECT t.*, ST_AsGeoJSON(${geomSql}) AS __geojson
     FROM ${qTable(table)} t
     WHERE t.${quoteIdent(geom)} IS NOT NULL`
  );
  const features = (res.rows as Record<string, unknown>[]).map((row) => {
    const gj = row.__geojson;
    const geometry = typeof gj === 'string' ? JSON.parse(gj) : gj;
    const props = { ...row };
    delete props.__geojson;
    delete props[geom];
    return {
      type: 'Feature',
      properties: mapProps(props),
      geometry,
    };
  });
  return { type: 'FeatureCollection', features };
}

export async function loadGridGeojson(params: { topic?: string }) {
  const topic = String(params.topic ?? '');
  const prefix =
    topic === 'foreigner'
      ? YEAR_PREFIX.foreigner
      : topic === 'floating'
        ? YEAR_PREFIX.floating
        : YEAR_PREFIX.resident;
  const all = await listTables();
  const years = yearTables(all, prefix);
  const table = tableForYear(years, 2025) ?? tableForYear(years, 2023) ?? latestNamed(all, prefix);
  if (!table) throw new Error(`${prefix} 격자 표가 없습니다.`);
  const adminTable = latestNamed(all, ADMIN_PREFIX);
  const dongMap = await dongByGid(table, adminTable);
  return toFeatureCollection(table, (row) => {
    const gid = gidOf(row);
    return {
      gid,
      ...addrFields(row),
      dong: str(pick(row, ['행정동명', 'dong'])) || dongMap.get(gid) || '',
    };
  });
}

export async function loadDongGeojson() {
  const all = await listTables();
  const table = latestNamed(all, ADMIN_PREFIX);
  if (!table) throw new Error('pop_admin_dong 표가 없습니다. SHP를 DB에 올려 주세요.');
  return toFeatureCollection(table, (row) => ({
    행정동명: str(pick(row, ['행정동명', 'name'])),
  }));
}

export async function loadTypeGeojson() {
  const all = await listTables();
  const table = latestNamed(all, TYPE_PREFIX);
  if (!table) throw new Error('pop_settle_type 표가 없습니다. SHP를 DB에 올려 주세요.');
  return toFeatureCollection(table, (row) => ({ ...row }));
}

export async function loadTypeCandidates() {
  const all = await listTables();
  const table = latestNamed(all, TYPE_PREFIX);
  if (!table) throw new Error('pop_settle_type 표가 없습니다. SHP를 DB에 올려 주세요.');
  const rows = await readRows(table);
  return rows.map((row) => ({
    gridCd: gidOf(row),
    typeCd: str(pick(row, ['type_cd'])),
    typeNm: str(pick(row, ['type_nm'])),
    rank: num(pick(row, ['rank'])),
    score: num(pick(row, ['score'])),
    mainYn: str(pick(row, ['main_yn'])).toUpperCase() === 'Y',
    dong: str(pick(row, ['adm_dong', '행정동명'])),
    addr: str(pick(row, ['lot_addr', '주소1', 'addr'])),
    basis: str(pick(row, ['basis'])),
    r23c: pick(row, ['r23_c']) == null ? null : num(pick(row, ['r23_c'])),
    r25c: pick(row, ['r25_c']) == null ? null : num(pick(row, ['r25_c'])),
    rchgc: pick(row, ['rchg_c']) == null ? null : num(pick(row, ['rchg_c'])),
    r23n: pick(row, ['r23_n']) == null ? null : num(pick(row, ['r23_n'])),
    r25n: pick(row, ['r25_n']) == null ? null : num(pick(row, ['r25_n'])),
    rchgn: pick(row, ['rchg_n']) == null ? null : num(pick(row, ['rchg_n'])),
    rchgrtn: pick(row, ['rchgrt_n']) == null ? null : num(pick(row, ['rchgrt_n'])),
    f23c: pick(row, ['f23_c']) == null ? null : num(pick(row, ['f23_c'])),
    f25c: pick(row, ['f25_c']) == null ? null : num(pick(row, ['f25_c'])),
    fchgc: pick(row, ['fchg_c']) == null ? null : num(pick(row, ['fchg_c'])),
    in23: pick(row, ['in23']) == null ? null : num(pick(row, ['in23'])),
    in25: pick(row, ['in25']) == null ? null : num(pick(row, ['in25'])),
    inchg: pick(row, ['inchg']) == null ? null : num(pick(row, ['inchg'])),
    ageRtn: pick(row, ['age_rt_n']) == null ? null : num(pick(row, ['age_rt_n'])),
    actRes: pick(row, ['act_res']) == null ? null : num(pick(row, ['act_res'])),
  }));
}

export async function loadDongStats() {
  const data = await loadRichData();
  const rateOf = (a: number, b: number) => (a === 0 ? 0 : ((b - a) / a) * 100);
  return data.admin.map((row) => ({
    name: row.name,
    r2023: row.r23,
    r2025: row.r25,
    rDelta: row.r25 - row.r23,
    rRate: rateOf(row.r23, row.r25),
    f2023: row.f23,
    f2025: row.f25,
    fDelta: row.f25 - row.f23,
    fRate: rateOf(row.f23, row.f25),
    fl2023: row.fl23,
    fl2025: row.fl25,
    flDelta: row.fl25 - row.fl23,
    flRate: rateOf(row.fl23, row.fl25),
  }));
}
