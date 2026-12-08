/**
 * 하수 공간분석 — 상·하류 추적, 역류·공사 영향 건물, 관망 위상검증 (layer.swl_pipe_lm 실제 DB)
 * 관로는 흐름 방향(시점→종점)으로 그려져 있다고 보고, 끝점이 0.5m 안에서 만나면 이어진 것으로 본다.
 * 관로 끝점은 메모리에 10분 캐시해 추적·검사를 JS로 돈다(읽기 전용).
 */
import { sql } from 'drizzle-orm';
import db from '@/database/db';

const SNAP = 0.5;
const CACHE_MS = 10 * 60 * 1000;
const MAX_TRACE = 4000;
const MAX_ISSUE_ROWS = 400;

type PipeNode = {
  id: number;
  ftr: string;
  use: string;
  dip: string;
  len: number;
  sx: number;
  sy: number;
  tx: number;
  ty: number;
  sbk: number | null;
  sbl: number | null;
  bom: string;
  eom: string;
  hjd: string;
};

type Net = {
  at: number;
  pipes: Map<number, PipeNode>;
  /** 격자 키 → 그 칸에 시점이 있는 관 */
  startGrid: Map<string, number[]>;
  endGrid: Map<string, number[]>;
  /** 처리장·펌프장·토구 위치(하류 끝 판정) */
  outlets: { kind: string; name: string; x: number; y: number }[];
};

let netCache: Net | null = null;
let netLoading: Promise<Net> | null = null;

function str(v: unknown): string {
  return v == null ? '' : String(v).trim();
}

function num(v: unknown): number | null {
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

/** 하수관거 용도 코드(field_swl_pipe_lm sba_cde) */
export function swlPipeUseName(code: string): string {
  const c = str(code).toUpperCase();
  if (c === 'SBA001') return '합류관';
  if (c === 'SBA003') return '우수관';
  if (c === 'SBA004') return '오수관';
  return c ? '기타' : '미상';
}

function cellKey(x: number, y: number): string {
  return `${Math.floor(x / SNAP)}:${Math.floor(y / SNAP)}`;
}

function addGrid(grid: Map<string, number[]>, x: number, y: number, id: number) {
  const k = cellKey(x, y);
  const arr = grid.get(k);
  if (arr) arr.push(id);
  else grid.set(k, [id]);
}

/** (x,y) 0.5m 안에 점이 있는 관 id */
function nearIn(
  net: Net,
  grid: Map<string, number[]>,
  x: number,
  y: number,
  which: 's' | 't'
): number[] {
  const cx = Math.floor(x / SNAP);
  const cy = Math.floor(y / SNAP);
  const out: number[] = [];
  for (let dx = -1; dx <= 1; dx++) {
    for (let dy = -1; dy <= 1; dy++) {
      const arr = grid.get(`${cx + dx}:${cy + dy}`);
      if (!arr) continue;
      for (const id of arr) {
        const p = net.pipes.get(id);
        if (!p) continue;
        const px = which === 's' ? p.sx : p.tx;
        const py = which === 's' ? p.sy : p.ty;
        if (Math.hypot(px - x, py - y) <= SNAP) out.push(id);
      }
    }
  }
  return out;
}

async function tableColumns(table: string): Promise<Set<string>> {
  const res = await db.execute(
    sql.raw(
      `SELECT lower(column_name) AS c FROM information_schema.columns WHERE table_schema = 'layer' AND table_name = '${table.replace(/'/g, "''")}'`
    )
  );
  return new Set(((res.rows ?? []) as Record<string, unknown>[]).map((r) => str(r.c)));
}

/** 후보 칸 중 있는 것을 text 로 (없으면 NULL) — 지자체 DB마다 칸 이름이 다름 */
function colExpr(cols: Set<string>, cands: string[], alias: string, cast = 'text'): string {
  const hit = cands.find((c) => cols.has(c));
  return hit ? `"${hit}"::${cast} AS ${alias}` : `NULL::${cast} AS ${alias}`;
}

function nameExpr(cols: Set<string>, nameCands: string[]): string {
  const parts = nameCands.filter((c) => cols.has(c)).map((c) => `NULLIF(trim("${c}"::text), '')`);
  if (cols.has('ftr_idn')) parts.push(`NULLIF(trim(ftr_idn::text), '')`);
  parts.push('ogc_fid::text');
  return `COALESCE(${parts.join(', ')})`;
}

async function loadNet(): Promise<Net> {
  const pc = await tableColumns('swl_pipe_lm');
  const lenCol = ['byc_len', 'pip_len'].find((c) => pc.has(c));
  const res = await db.execute(
    sql.raw(`
      SELECT ogc_fid AS id,
             ${colExpr(pc, ['ftr_idn'], 'ftr_idn')},
             ${colExpr(pc, ['sba_cde'], 'sba_cde')},
             ${colExpr(pc, ['std_dip', 'pip_dip'], 'std_dip')},
             ${colExpr(pc, ['hjd_cde'], 'hjd_cde')},
             ${colExpr(pc, ['bom_idn'], 'bom_idn')},
             ${colExpr(pc, ['eom_idn'], 'eom_idn')},
             ${colExpr(pc, ['sbk_hsl', 'sbk_alt'], 'sbk_hsl', 'float8')},
             ${colExpr(pc, ['sbl_hsl', 'sbl_alt'], 'sbl_hsl', 'float8')},
             COALESCE(NULLIF(${lenCol ? `"${lenCol}"::float8` : 'NULL::float8'}, 0), ST_Length(geom)) AS len,
             ST_X(ST_StartPoint(ST_GeometryN(geom, 1))) AS sx,
             ST_Y(ST_StartPoint(ST_GeometryN(geom, 1))) AS sy,
             ST_X(ST_EndPoint(ST_GeometryN(geom, ST_NumGeometries(geom)))) AS tx,
             ST_Y(ST_EndPoint(ST_GeometryN(geom, ST_NumGeometries(geom)))) AS ty
        FROM layer.swl_pipe_lm
       WHERE geom IS NOT NULL AND NOT ST_IsEmpty(geom)`)
  );
  const net: Net = {
    at: Date.now(),
    pipes: new Map(),
    startGrid: new Map(),
    endGrid: new Map(),
    outlets: [],
  };
  for (const r of (res.rows ?? []) as Record<string, unknown>[]) {
    const id = Number(r.id);
    const sx = num(r.sx);
    const sy = num(r.sy);
    const tx = num(r.tx);
    const ty = num(r.ty);
    if (!Number.isFinite(id) || sx == null || sy == null || tx == null || ty == null) continue;
    const p: PipeNode = {
      id,
      ftr: str(r.ftr_idn) || String(id),
      use: swlPipeUseName(str(r.sba_cde)),
      dip: str(r.std_dip),
      len: num(r.len) ?? 0,
      sx,
      sy,
      tx,
      ty,
      sbk: num(r.sbk_hsl),
      sbl: num(r.sbl_hsl),
      bom: str(r.bom_idn),
      eom: str(r.eom_idn),
      hjd: str(r.hjd_cde),
    };
    net.pipes.set(id, p);
    addGrid(net.startGrid, sx, sy, id);
    addGrid(net.endGrid, tx, ty, id);
  }
  const outletDefs: { kind: string; table: string; names: string[] }[] = [
    { kind: '처리장', table: 'swl_dran_ps', names: ['drn_nam'] },
    { kind: '펌프장', table: 'swl_pump_ps', names: ['pmp_nam'] },
    { kind: '토구', table: 'swl_spew_ps', names: [] },
  ];
  for (const d of outletDefs) {
    try {
      const oc = await tableColumns(d.table);
      if (!oc.has('geom')) continue;
      const o = await db.execute(
        sql.raw(
          `SELECT '${d.kind}' AS kind, ${nameExpr(oc, d.names)} AS name, ST_X(ST_Centroid(geom)) x, ST_Y(ST_Centroid(geom)) y FROM layer."${d.table}" WHERE geom IS NOT NULL`
        )
      );
      for (const r of (o.rows ?? []) as Record<string, unknown>[]) {
        const x = num(r.x);
        const y = num(r.y);
        if (x == null || y == null) continue;
        net.outlets.push({ kind: str(r.kind), name: str(r.name), x, y });
      }
    } catch {
      /* 테이블이 없는 지자체는 건너뜀 */
    }
  }
  return net;
}

async function getNet(): Promise<Net> {
  if (netCache && Date.now() - netCache.at < CACHE_MS) return netCache;
  if (!netLoading) {
    netLoading = loadNet()
      .then((n) => {
        netCache = n;
        return n;
      })
      .finally(() => {
        netLoading = null;
      });
  }
  return netLoading;
}

/** 하류로 이어지는 관(내 끝점 = 다음 관 시점) */
function downOf(net: Net, p: PipeNode): number[] {
  return nearIn(net, net.startGrid, p.tx, p.ty, 's').filter((id) => id !== p.id);
}

/** 상류에서 들어오는 관(남의 끝점 = 내 시점) */
function upOf(net: Net, p: PipeNode): number[] {
  return nearIn(net, net.endGrid, p.sx, p.sy, 't').filter((id) => id !== p.id);
}

export type SwlPipeDto = {
  ogcFid: number;
  ftrIdn: string;
  use: string;
  dip: string;
  len: number;
  hjd: string;
};

function toDto(p: PipeNode): SwlPipeDto {
  return {
    ogcFid: p.id,
    ftrIdn: p.ftr,
    use: p.use,
    dip: p.dip,
    len: Math.round(p.len * 10) / 10,
    hjd: p.hjd,
  };
}

/** 지도 클릭 위치(경위도)에서 가장 가까운 하수관거 */
export async function findSwlPipeAt(params: {
  lon?: number;
  lat?: number;
  tolerance?: number;
} = {}): Promise<{ pipe: (SwlPipeDto & { geom: unknown }) | null }> {
  const lon = Number(params.lon);
  const lat = Number(params.lat);
  if (!Number.isFinite(lon) || !Number.isFinite(lat)) return { pipe: null };
  const tol = Math.min(60, Math.max(2, Number(params.tolerance) || 15));
  const res = await db.execute(
    sql.raw(`
      WITH pt AS (SELECT ST_Transform(ST_SetSRID(ST_MakePoint(${lon}, ${lat}), 4326), 5181) g)
      SELECT t.ogc_fid AS id, ST_AsGeoJSON(ST_Transform(t.geom, 4326))::json AS geom
        FROM layer.swl_pipe_lm t, pt
       WHERE t.geom IS NOT NULL AND ST_DWithin(t.geom, pt.g, ${tol})
       ORDER BY ST_Distance(t.geom, pt.g)
       LIMIT 1`)
  );
  const r = (res.rows?.[0] ?? null) as Record<string, unknown> | null;
  if (!r) return { pipe: null };
  const net = await getNet();
  const p = net.pipes.get(Number(r.id));
  if (!p) return { pipe: null };
  return { pipe: { ...toDto(p), geom: r.geom } };
}

/** 관리번호로 관로 찾기 */
export async function searchSwlPipes(params: { keyword?: string } = {}): Promise<{
  pipes: SwlPipeDto[];
}> {
  const kw = str(params.keyword).toLowerCase();
  if (!kw) return { pipes: [] };
  const net = await getNet();
  const out: SwlPipeDto[] = [];
  for (const p of net.pipes.values()) {
    if (p.ftr.toLowerCase().includes(kw) || String(p.id) === kw) {
      out.push(toDto(p));
      if (out.length >= 30) break;
    }
  }
  return { pipes: out };
}

/** 관로 하나의 지도 도형(경위도 GeoJSON) */
export async function getSwlPipeGeom(params: { ogcFid?: number } = {}): Promise<{
  geom: unknown | null;
}> {
  const id = Math.trunc(Number(params.ogcFid));
  if (!Number.isFinite(id)) return { geom: null };
  const res = await db.execute(
    sql.raw(
      `SELECT ST_AsGeoJSON(ST_Transform(geom, 4326))::json AS geom FROM layer.swl_pipe_lm WHERE ogc_fid = ${id}`
    )
  );
  return { geom: (res.rows?.[0] as Record<string, unknown> | undefined)?.geom ?? null };
}

export type SwlTraceRow = SwlPipeDto & { seq: number; cum: number; depth: number };

export type SwlBuildingDto = {
  ogcFid: number;
  ftrIdn: string;
  address: string;
  owner: string;
  dist: number;
  lon: number;
  lat: number;
};

export type SwlTraceResult = {
  direction: 'down' | 'up';
  start: SwlPipeDto;
  rows: SwlTraceRow[];
  totalLen: number;
  manholes: number;
  truncated: boolean;
  /** 하류 끝 도착 시설 (하류 추적만) */
  arrival: { kind: string; name: string; dist: number } | null;
  buildings: SwlBuildingDto[];
  buildingCount: number;
  /** 경위도 GeoJSON — 추적 관로 전체(MultiLineString) */
  geom: unknown | null;
  /** 시작 관로 도형 */
  startGeom: unknown | null;
};

function maskOwner(name: string): string {
  const n = str(name);
  if (!n) return '';
  if (n.length <= 1) return n;
  if (n.length === 2) return `${n[0]}○`;
  return `${n[0]}${'○'.repeat(n.length - 2)}${n[n.length - 1]}`;
}

/**
 * 상·하류 추적. direction=down 은 처리장 쪽으로, up 은 집수 구역 쪽으로.
 * withBuildings 면 추적 관로 30m 안 배수설비(건물)를 (의성 DB에서 건물의 90%가 관로 27m 안) 영향 건물로 모은다.
 */
export async function analyzeSwlTrace(params: {
  ogcFid?: number;
  direction?: string;
  withBuildings?: boolean;
} = {}): Promise<{ result: SwlTraceResult | null; error?: string }> {
  const id = Math.trunc(Number(params.ogcFid));
  const direction = params.direction === 'up' ? 'up' : 'down';
  const net = await getNet();
  const start = net.pipes.get(id);
  if (!start) return { result: null, error: '시작 관로를 찾지 못했습니다.' };

  const seen = new Map<number, { depth: number; cum: number }>();
  const order: number[] = [];
  let frontier: number[] = [start.id];
  seen.set(start.id, { depth: 0, cum: start.len });
  order.push(start.id);
  let truncated = false;
  let depth = 0;
  while (frontier.length > 0 && !truncated) {
    depth++;
    const next: number[] = [];
    for (const fid of frontier) {
      const p = net.pipes.get(fid)!;
      const base = seen.get(fid)!.cum;
      const nbrs = direction === 'down' ? downOf(net, p) : upOf(net, p);
      for (const nid of nbrs) {
        if (seen.has(nid)) continue;
        const n = net.pipes.get(nid)!;
        seen.set(nid, { depth, cum: base + n.len });
        order.push(nid);
        next.push(nid);
        if (order.length >= MAX_TRACE) {
          truncated = true;
          break;
        }
      }
      if (truncated) break;
    }
    frontier = next;
  }

  const rows: SwlTraceRow[] = order.map((pid, i) => {
    const p = net.pipes.get(pid)!;
    const s = seen.get(pid)!;
    return { ...toDto(p), seq: i + 1, depth: s.depth, cum: Math.round(s.cum * 10) / 10 };
  });
  const totalLen = Math.round(rows.reduce((a, r) => a + r.len, 0) * 10) / 10;

  let arrival: SwlTraceResult['arrival'] = null;
  if (direction === 'down') {
    // 더 내려갈 관이 없는 끝점들 중 시설과 가장 가까운 것
    let best: SwlTraceResult['arrival'] = null;
    for (const pid of order) {
      const p = net.pipes.get(pid)!;
      if (downOf(net, p).length > 0) continue;
      for (const o of net.outlets) {
        const d = Math.hypot(o.x - p.tx, o.y - p.ty);
        if (d <= 150 && (!best || d < best.dist)) {
          best = { kind: o.kind, name: o.name, dist: Math.round(d) };
        }
      }
    }
    arrival = best;
  }

  const idList = order.join(',');
  const geoRes = await db.execute(
    sql.raw(`
      WITH sel AS (SELECT geom FROM layer.swl_pipe_lm WHERE ogc_fid IN (${idList}))
      SELECT ST_AsGeoJSON(ST_Transform(ST_Multi(ST_CollectionExtract(ST_Collect(geom), 2)), 4326), 7)::json AS geom,
             (SELECT count(*)::int FROM layer.swl_manh_ps m
               WHERE ST_DWithin(m.geom, (SELECT ST_Collect(geom) FROM sel), 1.5)) AS manholes,
             (SELECT ST_AsGeoJSON(ST_Transform(geom, 4326))::json FROM layer.swl_pipe_lm WHERE ogc_fid = ${start.id}) AS start_geom
        FROM sel`)
  );
  const g = (geoRes.rows?.[0] ?? {}) as Record<string, unknown>;

  let buildings: SwlBuildingDto[] = [];
  let buildingCount = 0;
  if (params.withBuildings) {
    try {
      const bRes = await db.execute(
        sql.raw(`
          WITH sel AS (SELECT ST_Collect(geom) g FROM layer.swl_pipe_lm WHERE ogc_fid IN (${idList}))
          SELECT b.ogc_fid AS id, b.ftr_idn::text AS ftr_idn, COALESCE(NULLIF(b.do_adr::text,''), b.jibun_adr::text) AS adr, b.own_name::text AS own_name,
                 ST_Distance(b.geom, sel.g) AS dist,
                 ST_X(ST_Transform(ST_Centroid(b.geom), 4326)) AS lon,
                 ST_Y(ST_Transform(ST_Centroid(b.geom), 4326)) AS lat
            FROM layer.swl_bssb_ps b, sel
           WHERE b.geom IS NOT NULL AND ST_DWithin(b.geom, sel.g, 30)
           ORDER BY dist`)
      );
      const all = (bRes.rows ?? []) as Record<string, unknown>[];
      buildingCount = all.length;
      buildings = all.slice(0, 2000).map((r) => ({
        ogcFid: Number(r.id),
        ftrIdn: str(r.ftr_idn),
        address: str(r.adr),
        owner: maskOwner(str(r.own_name)),
        dist: Math.round((num(r.dist) ?? 0) * 10) / 10,
        lon: num(r.lon) ?? 0,
        lat: num(r.lat) ?? 0,
      }));
    } catch {
      buildings = [];
    }
  }

  return {
    result: {
      direction,
      start: toDto(start),
      rows,
      totalLen,
      manholes: Number(g.manholes ?? 0) || 0,
      truncated,
      arrival,
      buildings,
      buildingCount,
      geom: g.geom ?? null,
      startGeom: g.start_geom ?? null,
    },
  };
}

export type SwlTopoKind = '단절' | '하류 끊김' | '역경사' | '방향 오류' | '맨홀 누락' | '중복';

export const SWL_TOPO_KINDS: SwlTopoKind[] = ['단절', '하류 끊김', '역경사', '방향 오류', '맨홀 누락', '중복'];

export type SwlTopoIssue = SwlPipeDto & { kind: SwlTopoKind; detail: string };

/** 관망 위상검증 — 끊김·역경사·방향·맨홀 누락·중복을 전체 관로에서 찾는다 */
export async function checkSwlTopology(): Promise<{
  total: number;
  counts: Record<SwlTopoKind, number>;
  issues: SwlTopoIssue[];
  checkedAt: string;
}> {
  const net = await getNet();
  const counts = Object.fromEntries(SWL_TOPO_KINDS.map((k) => [k, 0])) as Record<SwlTopoKind, number>;
  const issues: SwlTopoIssue[] = [];
  const kept = Object.fromEntries(SWL_TOPO_KINDS.map((k) => [k, 0])) as Record<SwlTopoKind, number>;
  const push = (p: PipeNode, kind: SwlTopoKind, detail: string) => {
    counts[kind]++;
    if (kept[kind] >= MAX_ISSUE_ROWS) return;
    kept[kind]++;
    issues.push({ ...toDto(p), kind, detail });
  };
  const nearOutlet = (x: number, y: number) =>
    net.outlets.some((o) => Math.hypot(o.x - x, o.y - y) <= 60);
  const dupSeen = new Set<string>();

  for (const p of net.pipes.values()) {
    const ds = downOf(net, p);
    const us = upOf(net, p);
    const endEnds = nearIn(net, net.endGrid, p.tx, p.ty, 't').filter((id) => id !== p.id);
    const startStarts = nearIn(net, net.startGrid, p.sx, p.sy, 's').filter((id) => id !== p.id);
    const touchStart = us.length + startStarts.length;
    const touchEnd = ds.length + endEnds.length;

    if (touchStart === 0 && touchEnd === 0) {
      push(p, '단절', '양 끝 모두 다른 관로와 떨어져 있음');
    } else if (ds.length === 0 && endEnds.length === 0 && !nearOutlet(p.tx, p.ty)) {
      push(p, '하류 끊김', '종점 아래로 이어지는 관로·처리시설·토구 없음');
    }
    if (ds.length === 0 && us.length === 0 && endEnds.length > 0 && startStarts.length > 0) {
      push(p, '방향 오류', '종점이 다른 관 종점과, 시점이 다른 관 시점과 만남(그린 방향 반대 의심)');
    }
    if (p.sbk != null && p.sbl != null && p.sbk > 0 && p.sbl > 0 && p.sbl - p.sbk > 0.05) {
      push(
        p,
        '역경사',
        `시점 관저고 ${p.sbk.toFixed(2)}m < 종점 ${p.sbl.toFixed(2)}m`
      );
    }
    if (!p.bom || !p.eom) {
      push(p, '맨홀 누락', !p.bom && !p.eom ? '시·종점 맨홀 번호 없음' : !p.bom ? '시점 맨홀 번호 없음' : '종점 맨홀 번호 없음');
    }
    const a = cellKey(p.sx, p.sy);
    const b = cellKey(p.tx, p.ty);
    const key = a < b ? `${a}|${b}` : `${b}|${a}`;
    if (dupSeen.has(key)) push(p, '중복', '같은 시·종점을 가진 관로가 또 있음');
    else dupSeen.add(key);
  }

  return {
    total: net.pipes.size,
    counts,
    issues,
    checkedAt: new Date(net.at).toISOString(),
  };
}
