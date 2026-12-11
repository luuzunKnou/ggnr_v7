/**
 * 침수 시뮬레이션(참고용) — 배수분구 단위 빗물 유입량 vs 인공배수량
 *
 * 유입량: 합리식 Q = C·I·A / 360 (A: ha, I: mm/hr) — 하수도 설계 기준
 * 관로 능력: 매닝 공식, 만관 — 배수분구 밖으로 나가는 관 합계
 * 유입구 능력: (우수·합류·집수 맨홀 수 × 맨홀당) + (빗물받이 수 × 개당) — 가정값
 * 인공배수량 = min(관로, 유입구) + 펌프
 */
import { sql } from 'drizzle-orm';
import db from '@/database/db';
import type {
  FloodDistrict,
  FloodPipeSummary,
  FloodSimParams,
  FloodSimResult,
} from '@/app/(pages)/map/_mapContents/floodSim/floodSimTypes';

export type { FloodDistrict, FloodSimParams, FloodSimResult };

const SCHEMA = 'layer';
const DISTRICT_TABLE = 'swl_dodr_as';
const PIPE_TABLE = 'swl_pipe_lm';
const MANHOLE_TABLE = 'swl_manh_ps';
const INLET_TABLE = 'swl_spot_ps';

/** 빗물이 흐르는 관: 합류관·우수관·우수불탐관로·합류불탐관로 */
const STORM_PIPE_CODES = ['SBA001', 'SBA003', 'SBA906', 'SBA913'];
/** 빗물 맨홀: 우수·집수·합류 */
const STORM_MANHOLE_CODES = ['SMU001', 'SMU003', 'SMU004'];
/** 사각 단면 형태 */
const BOX_SHAPE_CODES = new Set(['FOR020', 'FOR021', 'FOR024', 'FOR901', 'FOR903', 'FOR923', 'FOR931']);

const DEFAULT_SLOPE = 0.005;
const MAX_PIPES = 50000;

/** 관 재질별 매닝 조도계수 (하수도 설계 기준 관종별 값 범위의 대표값) */
const PLASTIC = new Set([
  'MOP004', 'MOP005', 'MOP016', 'MOP025', 'MOP026', 'MOP028', 'MOP032', 'MOP041', 'MOP800',
  'MOP801', 'MOP808', 'MOP809', 'MOP810', 'MOP811', 'MOP812', 'MOP817', 'MOP818', 'MOP819',
  'MOP850', 'MOP851', 'MOP875', 'MOP876', 'MOP880', 'MOP881', 'MOP882', 'MOP883', 'MOP885',
  'MOP888', 'MOP889', 'MOP890', 'MOP919', 'MOP920', 'MOP928', 'MOP929', 'MOP930', 'MOP940',
]);
const METAL = new Set([
  'MOP001', 'MOP002', 'MOP003', 'MOP006', 'MOP010', 'MOP014', 'MOP015', 'MOP019', 'MOP021',
  'MOP027', 'MOP030', 'MOP031', 'MOP039', 'MOP815',
]);
const CORRUGATED = new Set(['MOP825', 'MOP846', 'MOP856', 'MOP872', 'MOP873', 'MOP874', 'MOP899']);
const STONE = new Set(['MOP018', 'MOP822', 'MOP827', 'MOP828', 'MOP894', 'MOP943']);

function manningN(mop: string): number {
  const code = mop.trim().toUpperCase();
  if (PLASTIC.has(code)) return 0.01;
  if (METAL.has(code)) return 0.012;
  if (CORRUGATED.has(code)) return 0.024;
  if (STONE.has(code)) return 0.025;
  return 0.013;
}

function esc(v: string) {
  return v.replace(/'/g, "''");
}

function num(v: unknown): number | null {
  if (v == null) return null;
  const s = String(v).replace(/[^0-9.\-]/g, '');
  if (!s) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

function str(v: unknown) {
  return v == null ? '' : String(v).trim();
}

type ColMap = Map<string, string>;

const columnCache = new Map<string, ColMap | null>();

async function columnsOf(table: string): Promise<ColMap | null> {
  const key = table.toLowerCase();
  if (columnCache.has(key)) return columnCache.get(key)!;
  const res = await db.execute(
    sql.raw(
      `SELECT column_name FROM information_schema.columns
       WHERE table_schema = '${SCHEMA}' AND lower(table_name) = '${esc(key)}'`
    )
  );
  const rows = (res.rows ?? []) as { column_name?: string }[];
  const map: ColMap | null = rows.length
    ? new Map(rows.map((r) => [String(r.column_name).toLowerCase(), String(r.column_name)]))
    : null;
  columnCache.set(key, map);
  return map;
}

/** 후보 중 존재하는 첫 컬럼을 `alias."실제명"`으로 */
function col(cols: ColMap, alias: string, ...candidates: string[]): string | null {
  for (const c of candidates) {
    const real = cols.get(c.toLowerCase());
    if (real) return `${alias}."${real.replace(/"/g, '""')}"`;
  }
  return null;
}

function sel(expr: string | null, as: string) {
  return `${expr ? `${expr}::text` : 'NULL'} AS "${as}"`;
}

function keyExpr(cols: ColMap, alias: string) {
  return col(cols, alias, 'ogc_fid', 'gid', 'fid') ?? `${alias}.ctid`;
}

function parseRings(raw: unknown): [number, number][][] {
  let g: { type?: string; coordinates?: unknown } | null = null;
  try {
    g = typeof raw === 'string' ? JSON.parse(raw) : (raw as typeof g);
  } catch {
    return [];
  }
  if (!g?.coordinates) return [];
  const polys: unknown[] =
    g.type === 'Polygon'
      ? [g.coordinates]
      : g.type === 'MultiPolygon'
        ? (g.coordinates as unknown[])
        : [];
  const out: [number, number][][] = [];
  for (const poly of polys) {
    const outer = (poly as unknown[])?.[0];
    if (!Array.isArray(outer)) continue;
    const ring = outer
      .map((p) => [Number((p as number[])[0]), Number((p as number[])[1])] as [number, number])
      .filter(([x, y]) => Number.isFinite(x) && Number.isFinite(y));
    if (ring.length >= 3) out.push(ring);
  }
  return out;
}

async function districtColumns() {
  const cols = await columnsOf(DISTRICT_TABLE);
  if (!cols) return null;
  return {
    cols,
    key: keyExpr(cols, 't'),
    name: col(cols, 't', 'ddr_nam', 'ftr_idn'),
    siz: col(cols, 't', 'ddr_siz'),
    cnt: col(cols, 't', 'drn_cnt'),
    r5: col(cols, 't', 'ddr_sby'),
    r10: col(cols, 't', 'ddr_sbz'),
    riv: col(cols, 't', 'riv_nam'),
  };
}

function rowToDistrict(row: Record<string, unknown>): FloodDistrict {
  const coef = num(row.cnt);
  return {
    key: str(row.key),
    name: str(row.name) || `배수분구 ${str(row.key)}`,
    ledgerArea: num(row.siz),
    areaM2: Number(row.area_m2) || 0,
    runoffCoef: coef != null && coef > 0 && coef <= 1 ? coef : null,
    rain5y: (num(row.r5) ?? 0) > 0 ? num(row.r5) : null,
    rain10y: (num(row.r10) ?? 0) > 0 ? num(row.r10) : null,
    riverName: str(row.riv),
    rings: parseRings(row.geojson),
  };
}

/** 지점(경위도)이 속한 배수분구 */
export async function findFloodDistrictAt(params: {
  lon?: number;
  lat?: number;
}): Promise<{ success: boolean; message?: string; district?: FloodDistrict }> {
  const lon = Number(params?.lon);
  const lat = Number(params?.lat);
  if (!Number.isFinite(lon) || !Number.isFinite(lat)) {
    return { success: false, message: '좌표가 올바르지 않습니다' };
  }
  const dc = await districtColumns();
  if (!dc) return { success: false, message: '배수분구 데이터가 없습니다' };

  const pt = `ST_Transform(ST_SetSRID(ST_MakePoint(${lon}, ${lat}), 4326), ST_SRID(t.geom))`;
  const res = await db.execute(
    sql.raw(`
      SELECT
        ${dc.key}::text AS "key",
        ${sel(dc.name, 'name')}, ${sel(dc.siz, 'siz')}, ${sel(dc.cnt, 'cnt')},
        ${sel(dc.r5, 'r5')}, ${sel(dc.r10, 'r10')}, ${sel(dc.riv, 'riv')},
        ST_Area(ST_Transform(t.geom, 4326)::geography) AS area_m2,
        ST_AsGeoJSON(ST_Transform(t.geom, 4326)) AS geojson
      FROM ${SCHEMA}."${DISTRICT_TABLE}" t
      WHERE t.geom IS NOT NULL AND ST_Intersects(t.geom, ${pt})
      ORDER BY ST_Area(t.geom) ASC
      LIMIT 1
    `)
  );
  const row = res.rows?.[0] as Record<string, unknown> | undefined;
  if (!row) return { success: false, message: '배수분구를 찾을 수 없습니다' };
  return { success: true, district: rowToDistrict(row) };
}

type PipeRow = {
  dip: string | null;
  hol: string | null;
  vel: string | null;
  for_cde: string | null;
  mop: string | null;
  slp: string | null;
  h_beg: string | null;
  h_end: string | null;
  lin: string | null;
  length_m: number | string | null;
  start_in: boolean | null;
  end_in: boolean | null;
};

/** 길이 값: 20 초과면 mm로 보고 m로 변환 */
function toMeters(v: number | null) {
  if (v == null || v <= 0) return null;
  return v > 20 ? v / 1000 : v;
}

/** 구경: 50 이상은 mm, 3 미만 소수는 m. 그 외(정수 1 등)는 오입력으로 보고 제외 */
function diameterMeters(v: number | null) {
  if (v == null || v <= 0) return null;
  if (v >= 50) return v / 1000;
  if (v < 3 && !Number.isInteger(v)) return v;
  return null;
}

function pipeCapacity(p: PipeRow): {
  q: number | null;
  slopeFallback: boolean;
  diameterMm: number | null;
  /** 관저고로 본 흐름이 도형 방향과 반대 */
  reversed: boolean;
} {
  const len = Number(p.length_m) || 0;
  const hBeg = num(p.h_beg);
  const hEnd = num(p.h_end);
  let slope: number | null = null;
  let reversed = false;
  if (hBeg != null && hEnd != null && len > 0 && hBeg !== hEnd) {
    slope = Math.abs(hBeg - hEnd) / len;
    reversed = hBeg < hEnd;
  }
  let slopeFallback = false;
  if (slope == null) {
    const raw = str(p.slp);
    if (raw.includes('/')) {
      const [a, b] = raw.split('/').map((x) => num(x));
      if (a && b) slope = a / b;
    } else {
      const v = num(raw);
      if (v != null && v > 0) slope = v <= 0.05 ? v : v / 1000;
    }
  }
  if (slope == null || !(slope > 0)) {
    slope = DEFAULT_SLOPE;
    slopeFallback = true;
  }
  slope = Math.min(0.15, Math.max(0.0005, slope));

  const d = diameterMeters(num(p.dip));
  const b = toMeters(num(p.hol));
  const h = toMeters(num(p.vel));
  const forCde = str(p.for_cde).toUpperCase();
  let area: number;
  let radius: number;
  if (b && h && (BOX_SHAPE_CODES.has(forCde) || !d)) {
    area = b * h;
    radius = area / (2 * b + 2 * h);
  } else if (d) {
    area = (Math.PI * d * d) / 4;
    radius = d / 4;
  } else {
    return { q: null, slopeFallback, diameterMm: null, reversed };
  }
  const barrels = Math.min(10, Math.max(1, Math.round(num(p.lin) ?? 1)));
  const n = manningN(str(p.mop));
  const q = barrels * area * (1 / n) * Math.pow(radius, 2 / 3) * Math.sqrt(slope);
  return { q, slopeFallback, diameterMm: d ? d * 1000 : null, reversed };
}

async function countInDistrict(
  table: string,
  districtCte: string,
  filter: (cols: ColMap) => string | null,
  notes: string[],
  label: string
): Promise<number> {
  const cols = await columnsOf(table);
  if (!cols) {
    notes.push(`${label} 데이터가 없어 0개로 집계했습니다.`);
    return 0;
  }
  const where = filter(cols);
  const res = await db.execute(
    sql.raw(`
      ${districtCte}
      SELECT COUNT(*)::int AS n
      FROM ${SCHEMA}."${table}" t, d
      WHERE t.geom IS NOT NULL
        AND ST_Intersects(t.geom, ST_Transform(d.geom, ST_SRID(t.geom)))
        ${where ? `AND ${where}` : ''}
    `)
  );
  return Number((res.rows?.[0] as { n?: number } | undefined)?.n) || 0;
}

/** 배수분구 집계·계산 */
export async function runFloodSim(
  params: FloodSimParams
): Promise<{ success: boolean; message?: string; result?: FloodSimResult }> {
  const p: FloodSimParams = {
    districtKey: str(params?.districtKey),
    rainMmHr: Number(params?.rainMmHr),
    durationMin: Number(params?.durationMin),
    runoffCoef: Number(params?.runoffCoef),
    perManholeM3s: Math.max(0, Number(params?.perManholeM3s) || 0),
    perInletM3s: Math.max(0, Number(params?.perInletM3s) || 0),
    pumpM3s: Math.max(0, Number(params?.pumpM3s) || 0),
  };
  if (!p.districtKey) return { success: false, message: '배수분구를 먼저 선택하세요' };
  if (!(p.rainMmHr > 0)) return { success: false, message: '강우강도를 입력하세요' };
  if (!(p.durationMin > 0 && p.durationMin <= 1440)) {
    return { success: false, message: '지속시간이 올바르지 않습니다' };
  }
  if (!(p.runoffCoef > 0 && p.runoffCoef <= 1)) {
    return { success: false, message: '유출계수는 0~1 사이여야 합니다' };
  }

  const dc = await districtColumns();
  if (!dc) return { success: false, message: '배수분구 데이터가 없습니다' };

  const districtCte = `WITH d AS (
    SELECT t.geom, ${sel(dc.name, 'name')}, ST_Area(ST_Transform(t.geom, 4326)::geography) AS area_m2
    FROM ${SCHEMA}."${DISTRICT_TABLE}" t
    WHERE ${dc.key}::text = '${esc(p.districtKey)}'
    LIMIT 1
  )`;
  const dRes = await db.execute(sql.raw(`${districtCte} SELECT name, area_m2 FROM d`));
  const dRow = dRes.rows?.[0] as { name?: string; area_m2?: number } | undefined;
  if (!dRow) return { success: false, message: '배수분구를 찾을 수 없습니다' };
  const areaM2 = Number(dRow.area_m2) || 0;

  const notes: string[] = [];

  // 관로
  const pipes: FloodPipeSummary = {
    count: 0,
    totalLengthM: 0,
    maxDiameterMm: null,
    outletCount: 0,
    outletMethod: 'none',
    slopeFallbackCount: 0,
    noSectionCount: 0,
  };
  let pipeCapacityM3s = 0;
  const pc = await columnsOf(PIPE_TABLE);
  if (!pc) {
    notes.push('하수관거 데이터가 없어 관로 능력을 계산하지 못했습니다.');
  } else {
    const sba = col(pc, 't', 'sba_cde');
    if (!sba) notes.push('하수관 용도 컬럼이 없어 모든 관을 빗물 관으로 보았습니다.');
    const line = `ST_GeometryN(ST_Multi(t.geom), 1)`;
    const lastLine = `ST_GeometryN(ST_Multi(t.geom), ST_NumGeometries(ST_Multi(t.geom)))`;
    const dGeom = `ST_Transform(d.geom, ST_SRID(t.geom))`;
    const res = await db.execute(
      sql.raw(`
        ${districtCte}
        SELECT
          ${sel(col(pc, 't', 'pip_dip', 'std_dip'), 'dip')},
          ${sel(col(pc, 't', 'pip_hol', 'std_hol'), 'hol')},
          ${sel(col(pc, 't', 'pip_vel', 'std_vel'), 'vel')},
          ${sel(col(pc, 't', 'for_cde'), 'for_cde')},
          ${sel(col(pc, 't', 'mop_cde'), 'mop')},
          ${sel(col(pc, 't', 'pip_slp'), 'slp')},
          ${sel(col(pc, 't', 'sbk_hsl', 'sbk_alt'), 'h_beg')},
          ${sel(col(pc, 't', 'sbl_hsl', 'sbl_alt'), 'h_end')},
          ${sel(col(pc, 't', 'pip_lin', 'sph_lin'), 'lin')},
          ST_Length(ST_Transform(t.geom, 4326)::geography) AS length_m,
          ST_Intersects(${dGeom}, ST_StartPoint(${line})) AS start_in,
          ST_Intersects(${dGeom}, ST_EndPoint(${lastLine})) AS end_in
        FROM ${SCHEMA}."${PIPE_TABLE}" t, d
        WHERE t.geom IS NOT NULL
          AND ST_Intersects(t.geom, ${dGeom})
          ${sba ? `AND upper(${sba}::text) IN (${STORM_PIPE_CODES.map((c) => `'${c}'`).join(',')})` : ''}
        LIMIT ${MAX_PIPES}
      `)
    );
    const rows = (res.rows ?? []) as PipeRow[];
    pipes.count = rows.length;
    let largest = 0;
    let outletSum = 0;
    for (const row of rows) {
      pipes.totalLengthM += Number(row.length_m) || 0;
      const cap = pipeCapacity(row);
      if (cap.diameterMm != null) {
        pipes.maxDiameterMm = Math.max(pipes.maxDiameterMm ?? 0, cap.diameterMm);
      }
      if (cap.q == null) {
        pipes.noSectionCount++;
        continue;
      }
      if (cap.slopeFallback) pipes.slopeFallbackCount++;
      if (cap.q > largest) largest = cap.q;
      const fromIn = cap.reversed ? row.end_in : row.start_in;
      const toIn = cap.reversed ? row.start_in : row.end_in;
      if (fromIn === true && toIn === false) {
        pipes.outletCount++;
        outletSum += cap.q;
      }
    }
    if (pipes.outletCount > 0) {
      pipes.outletMethod = 'boundary';
      pipeCapacityM3s = outletSum;
    } else if (largest > 0) {
      pipes.outletMethod = 'largest';
      pipeCapacityM3s = largest;
      notes.push('배수분구 밖으로 나가는 관을 찾지 못해 가장 큰 관의 능력으로 대신했습니다.');
    }
    if (rows.length >= MAX_PIPES) notes.push(`관로가 많아 ${MAX_PIPES}개까지만 집계했습니다.`);
    if (pipes.slopeFallbackCount) {
      notes.push(`구배 정보가 없는 관 ${pipes.slopeFallbackCount}개는 기본 구배 5‰를 적용했습니다.`);
    }
    if (pipes.noSectionCount) {
      notes.push(`구경·단면 정보가 없는 관 ${pipes.noSectionCount}개는 능력 계산에서 뺐습니다.`);
    }
  }

  // 맨홀·빗물받이
  const manholeCount = await countInDistrict(
    MANHOLE_TABLE,
    districtCte,
    (cols) => {
      const smu = col(cols, 't', 'smu_cde');
      return smu
        ? `upper(${smu}::text) IN (${STORM_MANHOLE_CODES.map((c) => `'${c}'`).join(',')})`
        : null;
    },
    notes,
    '하수맨홀'
  );
  const inletCount = await countInDistrict(INLET_TABLE, districtCte, () => null, notes, '물받이');

  // 계산
  const inflowM3s = (p.runoffCoef * p.rainMmHr * (areaM2 / 10000)) / 360;
  const inletCapacityM3s = manholeCount * p.perManholeM3s + inletCount * p.perInletM3s;
  const hasPipe = pipeCapacityM3s > 0;
  const hasInlet = inletCapacityM3s > 0;
  if (!hasInlet) notes.push('유입구(맨홀·빗물받이) 능력이 0이라 관로 능력만으로 계산했습니다.');
  let gravity: number;
  let bottleneck: FloodSimResult['bottleneck'];
  if (hasPipe && hasInlet) {
    bottleneck = inletCapacityM3s < pipeCapacityM3s ? 'inlet' : 'pipe';
    gravity = Math.min(pipeCapacityM3s, inletCapacityM3s);
  } else if (hasPipe) {
    bottleneck = 'pipe';
    gravity = pipeCapacityM3s;
  } else {
    bottleneck = 'inlet';
    gravity = inletCapacityM3s;
  }
  const drainM3s = gravity + p.pumpM3s;
  const marginRatio = inflowM3s > 0 ? Math.min(9.99, drainM3s / inflowM3s) : 9.99;
  const excessM3s = Math.max(0, inflowM3s - drainM3s);

  return {
    success: true,
    result: {
      district: { key: p.districtKey, name: str(dRow.name) || p.districtKey, areaM2 },
      params: p,
      inflowM3s,
      pipeCapacityM3s,
      inletCapacityM3s,
      pumpM3s: p.pumpM3s,
      drainM3s,
      bottleneck,
      marginRatio,
      grade: marginRatio >= 1 ? '안전' : marginRatio >= 0.8 ? '주의' : '위험',
      excessM3s,
      excessVolumeM3: excessM3s * p.durationMin * 60,
      pipes,
      manholeCount,
      inletCount,
      notes,
    },
  };
}
