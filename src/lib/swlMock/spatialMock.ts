/**
 * 하수 공간분석 목업 — swlSpatialService 와 같은 응답 모양.
 * SWL_MOCK_EXTENT_5181 중심 근처에 간선 1개 + 지선·세지선으로 이뤄진 가짜 관망(관로 70여 개)을
 * 결정적으로 만들고, 상·하류 추적·영향 건물·위상검증을 그 관망에서 계산한다.
 * 위상오류(단절·하류 끊김·역경사·방향 오류·맨홀 누락·중복)는 일부러 몇 건 심어 둔다.
 */
import type { SwlMockHandler } from './types';
import { SWL_MOCK_EXTENT_5181, swlSeeded } from './types';
import { swl4326To5181, swl5181To4326, swlLocateRi, type SwlXY } from './commonMock';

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

type MockBuilding = {
  ogcFid: number;
  ftrIdn: string;
  address: string;
  owner: string;
  dist: number;
  lon: number;
  lat: number;
};

type Net = {
  pipes: Map<number, PipeNode>;
  starts: Map<string, number[]>;
  ends: Map<string, number[]>;
  outlets: { kind: string; name: string; x: number; y: number }[];
  /** 관로마다 30m 안 배수설비(건물) */
  buildings: Map<number, MockBuilding[]>;
  at: number;
};

type SwlPipeDto = { ogcFid: number; ftrIdn: string; use: string; dip: string; len: number; hjd: string };
type SwlTopoKind = '단절' | '하류 끊김' | '역경사' | '방향 오류' | '맨홀 누락' | '중복';
const SWL_TOPO_KINDS: SwlTopoKind[] = ['단절', '하류 끊김', '역경사', '방향 오류', '맨홀 누락', '중복'];

const OWNERS = ['김영수', '이순자', '박정호', '최미경', '정상철', '강은희', '조병훈', '윤말순', '장동민', '임경자', '한성우', '오정숙'] as const;

function key(x: number, y: number): string {
  return `${Math.round(x * 100)}:${Math.round(y * 100)}`;
}

function maskOwner(n: string): string {
  if (n.length <= 1) return n;
  if (n.length === 2) return `${n[0]}○`;
  return `${n[0]}${'○'.repeat(n.length - 2)}${n[n.length - 1]}`;
}

function r2(n: number): number {
  return Math.round(n * 100) / 100;
}

function buildNet(): Net {
  const rnd = swlSeeded(5959);
  const cx = SWL_MOCK_EXTENT_5181.centerX;
  const cy = SWL_MOCK_EXTENT_5181.centerY;
  const pipes = new Map<number, PipeNode>();
  /** 노드 → 처리장까지 흐름 거리 (관저고 계산용) */
  const flowDist = new Map<string, number>();
  let seq = 0;
  let mh = 0;
  const mhByNode = new Map<string, string>();
  const manhole = (x: number, y: number) => {
    const k = key(x, y);
    let id = mhByNode.get(k);
    if (!id) {
      mh += 1;
      id = `MH-${String(3200 + mh)}`;
      mhByNode.set(k, id);
    }
    return id;
  };
  const addPipe = (a: SwlXY, b: SwlXY, use: string, dip: string): PipeNode => {
    seq += 1;
    const loc = swlLocateRi((a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
    const p: PipeNode = {
      id: seq,
      ftr: String(20400 + seq * 3),
      use,
      dip,
      len: Math.hypot(b[0] - a[0], b[1] - a[1]),
      sx: r2(a[0]),
      sy: r2(a[1]),
      tx: r2(b[0]),
      ty: r2(b[1]),
      sbk: null,
      sbl: null,
      bom: manhole(a[0], a[1]),
      eom: manhole(b[0], b[1]),
      hjd: `${loc.riCode.slice(0, 8)}00`,
    };
    pipes.set(p.id, p);
    return p;
  };

  // 간선: 북서쪽에서 남동쪽 처리장으로 16구간
  const plant: SwlXY = [cx + 1300, cy - 1000];
  const t0: SwlXY = [cx - 1400, cy + 1100];
  const trunkN = 16;
  const ux = (plant[0] - t0[0]) / trunkN;
  const uy = (plant[1] - t0[1]) / trunkN;
  const segLen = Math.hypot(ux, uy);
  const nx = -uy / segLen;
  const ny = ux / segLen;
  const trunk: SwlXY[] = [];
  for (let i = 0; i <= trunkN; i++) {
    const j = i === 0 || i === trunkN ? 0 : (rnd() - 0.5) * 50;
    trunk.push([t0[0] + ux * i + nx * j, t0[1] + uy * i + ny * j]);
  }
  for (let i = trunkN; i >= 0; i--) {
    const next = trunk[i + 1];
    const d = next ? flowDist.get(key(next[0], next[1]))! + Math.hypot(next[0] - trunk[i]![0], next[1] - trunk[i]![1]) : 0;
    flowDist.set(key(trunk[i]![0], trunk[i]![1]), d);
  }
  for (let i = 0; i < trunkN; i++) {
    addPipe(trunk[i]!, trunk[i + 1]!, i < 6 ? '합류관' : '오수관', i < 5 ? '450' : i < 11 ? '500' : '600');
  }

  /** 지선: 끝(far)에서 합류점(to)으로 흐르는 n구간. 노드 목록(상류→하류) */
  const addBranch = (to: SwlXY, dirX: number, dirY: number, n: number, step: number, use: string, dip: string) => {
    const nodes: SwlXY[] = [to];
    for (let k = 1; k <= n; k++) {
      const prev = nodes[k - 1]!;
      const wob = (rnd() - 0.5) * 0.5;
      const len = step * (0.8 + rnd() * 0.4);
      nodes.push([prev[0] + (dirX + -dirY * wob) * len, prev[1] + (dirY + dirX * wob) * len]);
    }
    nodes.reverse(); // 상류 → 하류
    const baseD = flowDist.get(key(to[0], to[1])) ?? 0;
    for (let k = nodes.length - 1; k >= 0; k--) {
      const nxt = nodes[k + 1];
      const d = nxt
        ? flowDist.get(key(nxt[0], nxt[1]))! + Math.hypot(nxt[0] - nodes[k]![0], nxt[1] - nodes[k]![1])
        : baseD;
      if (!flowDist.has(key(nodes[k]![0], nodes[k]![1]))) flowDist.set(key(nodes[k]![0], nodes[k]![1]), d);
    }
    const made: PipeNode[] = [];
    for (let k = 0; k < nodes.length - 1; k++) made.push(addPipe(nodes[k]!, nodes[k + 1]!, use, dip));
    return { nodes, pipes: made };
  };

  const branches: { nodes: SwlXY[]; pipes: PipeNode[] }[] = [];
  [2, 4, 6, 8, 10, 12, 14].forEach((ti, bi) => {
    const side = bi % 2 === 0 ? 1 : -1;
    const n = 3 + Math.floor(rnd() * 4);
    const br = addBranch(trunk[ti]!, nx * side, ny * side, n, 85, bi < 3 ? '합류관' : '오수관', bi < 4 ? '300' : '250');
    branches.push(br);
    if (br.nodes.length >= 5) {
      // 세지선: 지선 셋째 노드로 들어옴
      const at = br.nodes[br.nodes.length - 3]!;
      addBranch(at, ux / segLen, uy / segLen, 2 + Math.floor(rnd() * 2), 70, '오수관', '200');
    }
  });

  // 관저고: 처리장 쪽으로 낮아지게 (경사 약 3‰)
  for (const p of pipes.values()) {
    p.sbk = r2(52 + (flowDist.get(key(p.sx, p.sy)) ?? 0) * 0.003);
    p.sbl = r2(52 + (flowDist.get(key(p.tx, p.ty)) ?? 0) * 0.003);
  }

  // 우수관로 4구간 → 우수토구
  const stormOut: SwlXY = [cx + 900, cy + 700];
  const storm: SwlXY[] = [0, 1, 2, 3, 4].map((k) => [stormOut[0] - 95 * (4 - k), stormOut[1] + 40 * (4 - k)] as SwlXY);
  for (let k = 0; k < 4; k++) {
    const p = addPipe(storm[k]!, storm[k + 1]!, '우수관', '800');
    p.sbk = r2(58 - k * 0.35);
    p.sbl = r2(58 - (k + 1) * 0.35);
  }

  // ── 위상오류 심기 ──
  // 하류 끊김: 둘째 지선 마지막 관 종점을 간선 6m 앞에서 끊음
  {
    const br = branches[1]!;
    const last = br.pipes[br.pipes.length - 1]!;
    const k = 6 / last.len;
    last.tx = r2(last.tx - (last.tx - last.sx) * k);
    last.ty = r2(last.ty - (last.ty - last.sy) * k);
    last.len -= 6;
    last.eom = '';
  }
  // 방향 오류: 다섯째 지선 가운데 관을 거꾸로 그림(관저고도 그린 방향대로라 역경사로도 잡힘)
  {
    const br = branches[4]!;
    const p = br.pipes[Math.floor(br.pipes.length / 2)]!;
    [p.sx, p.tx] = [p.tx, p.sx];
    [p.sy, p.ty] = [p.ty, p.sy];
    [p.bom, p.eom] = [p.eom, p.bom];
    [p.sbk, p.sbl] = [p.sbl, p.sbk];
  }
  // 역경사: 관저고 입력 오류
  for (const b of [0, 3, 6]) {
    const p = branches[b]!.pipes[0]!;
    const hi = Math.max(p.sbk ?? 0, p.sbl ?? 0);
    p.sbk = r2(hi - 0.25);
    p.sbl = r2(hi + 0.08);
  }
  // 맨홀 누락
  for (const [b, which] of [
    [2, 'bom'],
    [5, 'eom'],
    [6, 'both'],
  ] as const) {
    const p = branches[b]!.pipes[1]!;
    if (which !== 'eom') p.bom = '';
    if (which !== 'bom') p.eom = '';
  }
  // 단절: 떨어진 관 2개
  addPipe([cx + 520, cy + 980], [cx + 610, cy + 1010], '오수관', '200');
  addPipe([cx - 900, cy - 700], [cx - 840, cy - 770], '우수관', '300');
  // 중복: 같은 시·종점 관을 한 번 더 입력
  for (const src of [pipes.get(9)!, branches[3]!.pipes[0]!]) {
    const p = addPipe([src.sx, src.sy], [src.tx, src.ty], src.use, src.dip);
    p.sbk = src.sbk;
    p.sbl = src.sbl;
  }

  const starts = new Map<string, number[]>();
  const ends = new Map<string, number[]>();
  for (const p of pipes.values()) {
    const ks = key(p.sx, p.sy);
    const ke = key(p.tx, p.ty);
    starts.set(ks, [...(starts.get(ks) ?? []), p.id]);
    ends.set(ke, [...(ends.get(ke) ?? []), p.id]);
  }

  // 배수설비(건물): 관로 양옆 8~28m
  const brnd = swlSeeded(8181);
  const buildings = new Map<number, MockBuilding[]>();
  let bseq = 0;
  for (const p of pipes.values()) {
    if (p.use === '우수관') continue;
    const count = Math.floor(brnd() * 4);
    const list: MockBuilding[] = [];
    const dx = (p.tx - p.sx) / (p.len || 1);
    const dy = (p.ty - p.sy) / (p.len || 1);
    for (let i = 0; i < count; i++) {
      bseq += 1;
      const t = 0.15 + brnd() * 0.7;
      const off = (8 + brnd() * 20) * (brnd() < 0.5 ? 1 : -1);
      const x = p.sx + (p.tx - p.sx) * t - dy * off;
      const y = p.sy + (p.ty - p.sy) * t + dx * off;
      const loc = swlLocateRi(x, y);
      const [lon, lat] = swl5181To4326(x, y);
      list.push({
        ogcFid: 70000 + bseq,
        ftrIdn: String(91000 + bseq),
        address: `경상북도 의성군 ${loc.emd} ${loc.ri} ${100 + Math.floor(brnd() * 700)}${brnd() < 0.35 ? `-${1 + Math.floor(brnd() * 9)}` : ''}`,
        owner: maskOwner(OWNERS[Math.floor(brnd() * OWNERS.length)]!),
        dist: Math.round(Math.abs(off) * 10) / 10,
        lon,
        lat,
      });
    }
    buildings.set(p.id, list);
  }

  return {
    pipes,
    starts,
    ends,
    outlets: [
      { kind: '처리장', name: '의성공공하수처리시설', x: plant[0], y: plant[1] },
      { kind: '토구', name: '우수토구 3호', x: stormOut[0], y: stormOut[1] },
    ],
    buildings,
    at: Date.now(),
  };
}

let netCache: Net | null = null;
function net(): Net {
  if (!netCache) netCache = buildNet();
  return netCache;
}

function downOf(n: Net, p: PipeNode): number[] {
  return (n.starts.get(key(p.tx, p.ty)) ?? []).filter((id) => id !== p.id);
}

function upOf(n: Net, p: PipeNode): number[] {
  return (n.ends.get(key(p.sx, p.sy)) ?? []).filter((id) => id !== p.id);
}

function toDto(p: PipeNode): SwlPipeDto {
  return { ogcFid: p.id, ftrIdn: p.ftr, use: p.use, dip: p.dip, len: Math.round(p.len * 10) / 10, hjd: p.hjd };
}

function lineCoords(p: PipeNode): SwlXY[] {
  return [swl5181To4326(p.sx, p.sy), swl5181To4326(p.tx, p.ty)];
}

function lineGeom(p: PipeNode) {
  return { type: 'LineString', coordinates: lineCoords(p) };
}

function distToSegment(x: number, y: number, p: PipeNode): number {
  const vx = p.tx - p.sx;
  const vy = p.ty - p.sy;
  const l2 = vx * vx + vy * vy;
  const t = l2 > 0 ? Math.max(0, Math.min(1, ((x - p.sx) * vx + (y - p.sy) * vy) / l2)) : 0;
  return Math.hypot(x - (p.sx + vx * t), y - (p.sy + vy * t));
}

export const swlSpatialMockHandlers: Record<string, SwlMockHandler> = {
  'swlSpatialService.findSwlPipeAt': (params) => {
    const lon = Number(params.lon);
    const lat = Number(params.lat);
    if (!Number.isFinite(lon) || !Number.isFinite(lat)) return { pipe: null };
    const tol = Math.min(60, Math.max(2, Number(params.tolerance) || 15));
    const [x, y] = swl4326To5181(lon, lat);
    let best: PipeNode | null = null;
    let bestD = Infinity;
    for (const p of net().pipes.values()) {
      const d = distToSegment(x, y, p);
      if (d <= tol && d < bestD) {
        best = p;
        bestD = d;
      }
    }
    return { pipe: best ? { ...toDto(best), geom: lineGeom(best) } : null };
  },

  'swlSpatialService.searchSwlPipes': (params) => {
    const kw = String(params.keyword ?? '').trim().toLowerCase();
    if (!kw) return { pipes: [] };
    const out: SwlPipeDto[] = [];
    for (const p of net().pipes.values()) {
      if (p.ftr.toLowerCase().includes(kw) || String(p.id) === kw) {
        out.push(toDto(p));
        if (out.length >= 30) break;
      }
    }
    return { pipes: out };
  },

  'swlSpatialService.getSwlPipeGeom': (params) => {
    const p = net().pipes.get(Math.trunc(Number(params.ogcFid)));
    return { geom: p ? lineGeom(p) : null };
  },

  'swlSpatialService.analyzeSwlTrace': (params) => {
    const n = net();
    const direction = params.direction === 'up' ? 'up' : 'down';
    const start = n.pipes.get(Math.trunc(Number(params.ogcFid)));
    if (!start) return { result: null, error: '시작 관로를 찾지 못했습니다.' };

    const seen = new Map<number, { depth: number; cum: number }>([[start.id, { depth: 0, cum: start.len }]]);
    const order: number[] = [start.id];
    let frontier = [start.id];
    let depth = 0;
    while (frontier.length > 0) {
      depth++;
      const next: number[] = [];
      for (const fid of frontier) {
        const p = n.pipes.get(fid)!;
        const base = seen.get(fid)!.cum;
        for (const nid of direction === 'down' ? downOf(n, p) : upOf(n, p)) {
          if (seen.has(nid)) continue;
          seen.set(nid, { depth, cum: base + n.pipes.get(nid)!.len });
          order.push(nid);
          next.push(nid);
        }
      }
      frontier = next;
    }

    const rows = order.map((pid, i) => {
      const s = seen.get(pid)!;
      return { ...toDto(n.pipes.get(pid)!), seq: i + 1, depth: s.depth, cum: Math.round(s.cum * 10) / 10 };
    });
    const totalLen = Math.round(rows.reduce((a, r) => a + r.len, 0) * 10) / 10;

    let arrival: { kind: string; name: string; dist: number } | null = null;
    if (direction === 'down') {
      for (const pid of order) {
        const p = n.pipes.get(pid)!;
        if (downOf(n, p).length > 0) continue;
        for (const o of n.outlets) {
          const d = Math.hypot(o.x - p.tx, o.y - p.ty);
          if (d <= 150 && (!arrival || d < arrival.dist)) arrival = { kind: o.kind, name: o.name, dist: Math.round(d) };
        }
      }
    }

    const nodes = new Set<string>();
    for (const pid of order) {
      const p = n.pipes.get(pid)!;
      if (p.bom) nodes.add(key(p.sx, p.sy));
      if (p.eom) nodes.add(key(p.tx, p.ty));
    }

    let buildings: MockBuilding[] = [];
    if (params.withBuildings) {
      const byId = new Map<number, MockBuilding>();
      for (const pid of order) for (const b of n.buildings.get(pid) ?? []) byId.set(b.ogcFid, b);
      buildings = [...byId.values()].sort((a, b) => a.dist - b.dist);
    }

    return {
      result: {
        direction,
        start: toDto(start),
        rows,
        totalLen,
        manholes: nodes.size,
        truncated: false,
        arrival,
        buildings: buildings.slice(0, 2000),
        buildingCount: buildings.length,
        geom: { type: 'MultiLineString', coordinates: order.map((pid) => lineCoords(n.pipes.get(pid)!)) },
        startGeom: lineGeom(start),
      },
    };
  },

  'swlSpatialService.checkSwlTopology': () => {
    const n = net();
    const counts = Object.fromEntries(SWL_TOPO_KINDS.map((k) => [k, 0])) as Record<SwlTopoKind, number>;
    const issues: (SwlPipeDto & { kind: SwlTopoKind; detail: string })[] = [];
    const push = (p: PipeNode, kind: SwlTopoKind, detail: string) => {
      counts[kind]++;
      issues.push({ ...toDto(p), kind, detail });
    };
    const nearOutlet = (x: number, y: number) => n.outlets.some((o) => Math.hypot(o.x - x, o.y - y) <= 60);
    const dupSeen = new Set<string>();

    for (const p of n.pipes.values()) {
      const ds = downOf(n, p);
      const us = upOf(n, p);
      const endEnds = (n.ends.get(key(p.tx, p.ty)) ?? []).filter((id) => id !== p.id);
      const startStarts = (n.starts.get(key(p.sx, p.sy)) ?? []).filter((id) => id !== p.id);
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
        push(p, '역경사', `시점 관저고 ${p.sbk.toFixed(2)}m < 종점 ${p.sbl.toFixed(2)}m`);
      }
      if (!p.bom || !p.eom) {
        push(p, '맨홀 누락', !p.bom && !p.eom ? '시·종점 맨홀 번호 없음' : !p.bom ? '시점 맨홀 번호 없음' : '종점 맨홀 번호 없음');
      }
      const a = key(p.sx, p.sy);
      const b = key(p.tx, p.ty);
      const k = a < b ? `${a}|${b}` : `${b}|${a}`;
      if (dupSeen.has(k)) push(p, '중복', '같은 시·종점을 가진 관로가 또 있음');
      else dupSeen.add(k);
    }

    return { total: n.pipes.size, counts, issues, checkedAt: new Date(n.at).toISOString() };
  },
};
