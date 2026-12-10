/**
 * 자전거도로 — layer.gsan_jjg_lm 구간을 노선으로 묶고,
 * 정비내역은 layer.gsan_jjg_excel 에 일련번호+노선코드로 둔다.
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { pool } from '@/database/db';
import { withBasePath } from '@/lib/basePath';
import { encodeServiceFileDataPathB64, shouldHideServiceFileDataFileName } from '@/lib/serviceFileData';
import { resolveGgnrDataDir } from '@/lib/turbopackFsPath';
import { ensureGsanJjgExcelTable } from './ensureLayerAppTables';
import { bikeRoadMaintenanceSeedOf } from './bikeRoadMaintenanceSeed';

const BIKE_ROAD_FILE_LAYER = 'gsan_jjg_lm';

type Params = Record<string, unknown>;

type LonLat = [number, number];

type SegmentMaintenance = {
  category?: string;
  installSide?: string;
  boundaryPos?: string;
  priority?: string;
  goal?: string;
  safetyCheck?: string;
  history?: string;
};

type BikeRoadSegment = {
  id: string;
  serialNo: string;
  routeName: string;
  startName: string;
  endName: string;
  totalLength: string;
  roadLink: string;
  pathType: string;
  dedicatedRoad: string;
  dedicatedLane: string;
  priorityRoad: string;
  sharedSepBike: string;
  sharedSepWalk: string;
  sharedSepEffective: string;
  sharedNonSepRoad: string;
  sharedNonSepEffective: string;
  note: string;
  side?: 'C' | 'R' | 'L';
  lineCoords?: LonLat[];
  maintenance?: SegmentMaintenance;
};

type BikeRoadRoute = {
  id: string;
  title: string;
  kind: string;
  totalLength: string;
  direction: string;
  startPoint: string;
  endPoint: string;
  bridges: string;
  subway: string;
  sidePath: string;
  remark: string;
  attachments: { id: string; name: string; url?: string }[];
  segments: BikeRoadSegment[];
  history: { id: string; action: string; at: string; user: string; detail: string }[];
  locationMapUrl?: string;
  lineCoords: LonLat[];
  startLabel: string;
  endLabel: string;
  pathStyle: 'dedicated' | 'sharedSep' | 'sharedNonSep';
};

type LayerRow = {
  ogc_fid: number;
  seq_no: string | null;
  code: string | null;
  route_nm: string | null;
  start_pt: string | null;
  end_pt: string | null;
  road_link: string | null;
  road_type: string | null;
  length_km: string | null;
  a1: string | null;
  b1: string | null;
  c1: string | null;
  d1: string | null;
  d2: string | null;
  d3: string | null;
  e1: string | null;
  e2: string | null;
  remark1: string | null;
  remark2: string | null;
  remark3: string | null;
  remark4: string | null;
  remark5: string | null;
  geojson: string | null;
};

type ExcelRow = {
  id: number;
  ogc_fid: number | null;
  seq_no: string;
  code: string;
  category: string | null;
  install_side: string | null;
  boundary_pos: string | null;
  priority: string | null;
  goal: string | null;
  safety_check: string | null;
  history: string | null;
};

function text(v: unknown): string {
  return v == null ? '' : String(v).trim();
}

/** 입력 줄바꿈은 DB에 @ 로 남긴다. */
function storedText(v: unknown): string {
  return text(v == null ? '' : String(v).replace(/\r\n/g, '\n').replace(/\n/g, '@'));
}

/** 원본 @ 는 줄바꿈 구분자. 화면에서 줄바꿈으로 보여 주도록 그대로 둔다. */
function cleanText(v: unknown): string {
  return text(v).replace(/[ \t]+/g, ' ').trim();
}

function filled(v: unknown): boolean {
  return cleanText(v).length > 0;
}

function normalizeKind(kind: string): string {
  const t = kind.trim();
  if (t === '전용도로' || t === '전용' || t.includes('전용')) return '전용도로';
  if (t.includes('편측')) return '겸용도로(편측)';
  if (t.includes('양측') || t.includes('겸용')) return '겸용도로(양측)';
  return '겸용도로(양측)';
}

function kindFromRemark(remark1: string, roadType: string): string {
  const t = cleanText(remark1);
  if (t.includes('전용') && !t.includes('겸용')) return '전용도로';
  if (t.includes('편측')) return '겸용도로(편측)';
  if (t.includes('양측')) return '겸용도로(양측)';
  if (t.includes('전용')) return '전용도로';
  if (text(roadType).includes('전용')) return '전용도로';
  if (t.includes('겸용') || text(roadType).includes('겸용')) return '겸용도로(양측)';
  return normalizeKind(t || roadType);
}

function pathTypeOf(row: LayerRow): string {
  const roadType = text(row.road_type);
  const remark4 = cleanText(row.remark4);
  if (roadType.includes('전용') || filled(row.a1)) return '전용';
  if (remark4.includes('비분리')) return '겸용(비분리)';
  if ((filled(row.e1) || filled(row.e2)) && !filled(row.d1)) return '겸용(비분리)';
  if (roadType.includes('겸용') || filled(row.d1) || filled(row.d2) || filled(row.d3)) return '겸용(분리)';
  if (filled(row.e1) || filled(row.e2)) return '겸용(비분리)';
  return roadType.includes('전용') ? '전용' : '겸용(분리)';
}

function kindLabel(kind: string): string {
  return normalizeKind(kind) === '전용도로' ? '전용도로' : '겸용도로';
}

function pathLabel(pathType: string): string {
  const t = pathType.trim();
  if (t.includes('비분리')) return '비분리';
  if (t.includes('분리') || t.includes('겸용')) return '분리';
  if (t.includes('전용') || t === '전용') return '전용';
  return t;
}

function installSideDefault(kind: string): string {
  const k = normalizeKind(kind);
  if (k === '겸용도로(양측)') return '양측';
  if (k === '겸용도로(편측)') return '편측';
  return '';
}

function pathStyleOf(kind: string, segments: BikeRoadSegment[]): BikeRoadRoute['pathStyle'] {
  if (segments.some((s) => s.pathType.includes('비분리')) && segments.every((s) => !s.pathType.includes('분리') && s.pathType !== '전용')) {
    return 'sharedNonSep';
  }
  if (normalizeKind(kind) === '전용도로' && segments.every((s) => s.pathType === '전용' || !s.pathType)) {
    return 'dedicated';
  }
  if (segments.length > 0 && segments.every((s) => s.pathType === '전용')) return 'dedicated';
  if (segments.length > 0 && segments.every((s) => s.pathType.includes('비분리'))) return 'sharedNonSep';
  return 'sharedSep';
}

function sideOf(routeNm: string): 'C' | 'R' | 'L' {
  const t = cleanText(routeNm);
  if (/R$/i.test(t)) return 'R';
  if (/L$/i.test(t)) return 'L';
  return 'C';
}

function seqSortKey(seq: string): [number, number, string] {
  const t = seq.trim();
  const m = /^(\d+)\s*-\s*(\d+)/.exec(t);
  if (m) return [Number(m[1]), Number(m[2]), t];
  const bare = /^(\d+)$/.exec(t);
  if (bare) return [Number(bare[1]), 0, t];
  return [Number.MAX_SAFE_INTEGER, 0, t];
}

function codeSortKey(code: string): number {
  const m = /(\d+)/.exec(code);
  return m ? Number(m[1]) : Number.MAX_SAFE_INTEGER;
}

function parseRemark1Length(remark1: string): string {
  const m = /총\s*L\s*=\s*([0-9]+(?:\.[0-9]+)?)\s*km/i.exec(remark1);
  return m?.[1] ?? '';
}

function parseDirection(remark2: string): string {
  return cleanText(remark2).replace(/^진행방향\s*[:：]\s*/, '').trim();
}

function parseStartEnd(remark3: string): { startPoint: string; endPoint: string } {
  const t = cleanText(remark3);
  const starts = [...t.matchAll(/시점\s*[:：]\s*([^,，]+?)(?=\s*[,，]?\s*(?:시점|종점)|$)/g)].map((m) => m[1]!.trim());
  const ends = [...t.matchAll(/종점\s*[:：]\s*([^,，]+?)(?=\s*[,，]?\s*(?:시점|종점)|$)/g)].map((m) => m[1]!.trim());
  return {
    startPoint: starts[0] ?? '',
    endPoint: ends[ends.length - 1] ?? '',
  };
}

function lineLength(coords: LonLat[]): number {
  let n = 0;
  for (let i = 1; i < coords.length; i++) {
    const a = coords[i - 1]!;
    const b = coords[i]!;
    n += Math.hypot(b[0] - a[0], b[1] - a[1]);
  }
  return n;
}

function toLonLat(pt: unknown): LonLat | null {
  if (!Array.isArray(pt) || pt.length < 2) return null;
  const x = Number(pt[0]);
  const y = Number(pt[1]);
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  return [x, y];
}

function partsFromGeoJson(raw: string | null): LonLat[][] {
  if (!raw) return [];
  let geom: { type?: string; coordinates?: unknown; geometries?: unknown[] };
  try {
    geom = JSON.parse(raw) as typeof geom;
  } catch {
    return [];
  }
  const parts: LonLat[][] = [];
  const pushLine = (coords: unknown) => {
    if (!Array.isArray(coords)) return;
    const line = coords.map(toLonLat).filter((p): p is LonLat => p != null);
    if (line.length >= 2) parts.push(line);
  };
  if (geom.type === 'LineString') pushLine(geom.coordinates);
  else if (geom.type === 'MultiLineString' && Array.isArray(geom.coordinates)) {
    for (const part of geom.coordinates) pushLine(part);
  } else if (geom.type === 'GeometryCollection' && Array.isArray(geom.geometries)) {
    for (const g of geom.geometries) {
      parts.push(...partsFromGeoJson(JSON.stringify(g)));
    }
  }
  return parts;
}

/** 여러 조각이면 끝점이 가까운 것끼리 잇고, 아니면 가장 긴 조각을 쓴다. */
function lineFromParts(parts: LonLat[][]): LonLat[] {
  if (parts.length === 0) return [];
  if (parts.length === 1) return parts[0]!;
  const unused = parts.map((p) => p.slice());
  const chain = unused.shift()!;
  let joined = true;
  while (joined && unused.length > 0) {
    joined = false;
    const head = chain[0]!;
    const tail = chain[chain.length - 1]!;
    let best = -1;
    let bestDist = 0.00003;
    let mode: 'tail' | 'head' = 'tail';
    let reverse = false;
    unused.forEach((part, i) => {
      const a = part[0]!;
      const b = part[part.length - 1]!;
      const cands: { d: number; mode: 'tail' | 'head'; reverse: boolean }[] = [
        { d: Math.hypot(tail[0] - a[0], tail[1] - a[1]), mode: 'tail', reverse: false },
        { d: Math.hypot(tail[0] - b[0], tail[1] - b[1]), mode: 'tail', reverse: true },
        { d: Math.hypot(head[0] - b[0], head[1] - b[1]), mode: 'head', reverse: false },
        { d: Math.hypot(head[0] - a[0], head[1] - a[1]), mode: 'head', reverse: true },
      ];
      for (const c of cands) {
        if (c.d < bestDist) {
          bestDist = c.d;
          best = i;
          mode = c.mode;
          reverse = c.reverse;
        }
      }
    });
    if (best >= 0) {
      const part = unused.splice(best, 1)[0]!;
      const seq = reverse ? part.slice().reverse() : part;
      if (mode === 'tail') chain.push(...seq);
      else chain.unshift(...seq);
      joined = true;
    }
  }
  if (unused.length === 0) return chain;
  return parts.slice().sort((a, b) => lineLength(b) - lineLength(a))[0]!;
}

function mapSegment(row: LayerRow, maintenance?: SegmentMaintenance): BikeRoadSegment {
  const routeName = cleanText(row.route_nm);
  const line = lineFromParts(partsFromGeoJson(row.geojson));
  return {
    id: String(row.ogc_fid),
    serialNo: text(row.seq_no),
    routeName,
    startName: cleanText(row.start_pt),
    endName: cleanText(row.end_pt),
    totalLength: text(row.length_km),
    roadLink: cleanText(row.road_link),
    pathType: pathTypeOf(row),
    dedicatedRoad: cleanText(row.a1),
    dedicatedLane: cleanText(row.b1),
    priorityRoad: cleanText(row.c1),
    sharedSepBike: cleanText(row.d1),
    sharedSepWalk: cleanText(row.d2),
    sharedSepEffective: cleanText(row.d3),
    sharedNonSepRoad: cleanText(row.e1),
    sharedNonSepEffective: cleanText(row.e2),
    note: '',
    side: sideOf(routeName),
    lineCoords: line,
    maintenance,
  };
}

function maintenanceOf(row: ExcelRow | undefined): SegmentMaintenance | undefined {
  if (!row) return undefined;
  return {
    category: text(row.category),
    installSide: text(row.install_side),
    boundaryPos: text(row.boundary_pos),
    priority: text(row.priority),
    goal: text(row.goal),
    safetyCheck: text(row.safety_check),
    history: text(row.history),
  };
}

async function layerExists(): Promise<boolean> {
  const res = await pool.query<{ ok: string | null }>(
    `SELECT to_regclass('layer.gsan_jjg_lm') AS ok`
  );
  return Boolean(res.rows[0]?.ok);
}

async function loadLayerRows(): Promise<LayerRow[]> {
  const res = await pool.query<LayerRow>(
    `SELECT ogc_fid, seq_no, code, route_nm, start_pt, end_pt, road_link, road_type, length_km,
            a1, b1, c1, d1, d2, d3, e1, e2, remark1, remark2, remark3, remark4, remark5,
            CASE WHEN geom IS NULL THEN NULL ELSE ST_AsGeoJSON(
              ST_Transform(
                CASE WHEN ST_SRID(geom) = 0 THEN ST_SetSRID(geom, 5181) ELSE geom END,
                4326
              )
            ) END AS geojson
       FROM layer.gsan_jjg_lm`
  );
  return res.rows;
}

async function loadExcelRows(): Promise<ExcelRow[]> {
  const res = await pool.query<ExcelRow>(
    `SELECT id, ogc_fid, seq_no, code, category, install_side, boundary_pos, priority, goal, safety_check, history
       FROM layer.gsan_jjg_excel`
  );
  return res.rows;
}

function derivedOf(row: LayerRow, kind: string) {
  const pathType = pathTypeOf(row);
  return {
    routeNm: cleanText(row.route_nm),
    bikeKind: kindLabel(kind),
    roadKind: pathLabel(pathType),
    lengthKm: text(row.length_km),
  };
}

async function syncExcel(rows: LayerRow[]): Promise<ExcelRow[]> {
  const excel = await loadExcelRows();
  const byFid = new Map<number, ExcelRow>();
  const byKey = new Map<string, ExcelRow>();
  for (const row of excel) {
    if (row.ogc_fid != null) byFid.set(Number(row.ogc_fid), row);
    byKey.set(`${text(row.seq_no)}|${text(row.code)}`, row);
  }
  const liveFids = new Set(rows.map((r) => Number(r.ogc_fid)));

  for (const row of rows) {
    const seq = text(row.seq_no);
    const code = text(row.code);
    if (!seq || !code) continue;
    const kind = kindFromRemark(text(row.remark1), text(row.road_type));
    const derived = derivedOf(row, kind);
    const found = byFid.get(Number(row.ogc_fid)) ?? byKey.get(`${seq}|${code}`);
    if (found) {
      await pool.query(
        `UPDATE layer.gsan_jjg_excel
            SET ogc_fid = $1, seq_no = $2, code = $3, route_nm = $4, bike_kind = $5, road_kind = $6, length_km = $7
          WHERE id = $8`,
        [row.ogc_fid, seq, code, derived.routeNm, derived.bikeKind, derived.roadKind, derived.lengthKm, found.id]
      );
      continue;
    }
    const seed = bikeRoadMaintenanceSeedOf(seq);
    await pool.query(
      `INSERT INTO layer.gsan_jjg_excel
         (ogc_fid, seq_no, code, route_nm, category, bike_kind, road_kind, install_side, length_km, boundary_pos, priority, goal, safety_check, history)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)
       ON CONFLICT (seq_no, code) DO UPDATE SET
         ogc_fid = EXCLUDED.ogc_fid,
         route_nm = EXCLUDED.route_nm,
         bike_kind = EXCLUDED.bike_kind,
         road_kind = EXCLUDED.road_kind,
         length_km = EXCLUDED.length_km`,
      [
        row.ogc_fid,
        seq,
        code,
        derived.routeNm,
        seed.category ?? '',
        derived.bikeKind,
        derived.roadKind,
        seed.installSide ?? '',
        derived.lengthKm,
        seed.boundaryPos ?? '',
        seed.priority ?? '',
        seed.goal ?? '',
        seed.safetyCheck ?? '',
        seed.history ?? '',
      ]
    );
  }

  await pool.query(
    `DELETE FROM layer.gsan_jjg_excel
      WHERE ogc_fid IS NOT NULL AND NOT (ogc_fid = ANY($1::int[]))`,
    [rows.map((r) => Number(r.ogc_fid))]
  );
  void liveFids;
  return loadExcelRows();
}

function buildRoutes(rows: LayerRow[], excel: ExcelRow[]): BikeRoadRoute[] {
  const byFid = new Map<number, ExcelRow>();
  const byKey = new Map<string, ExcelRow>();
  for (const row of excel) {
    if (row.ogc_fid != null) byFid.set(Number(row.ogc_fid), row);
    byKey.set(`${text(row.seq_no)}|${text(row.code)}`, row);
  }

  const groups = new Map<string, LayerRow[]>();
  for (const row of rows) {
    const code = text(row.code) || `FID${row.ogc_fid}`;
    const list = groups.get(code) ?? [];
    list.push(row);
    groups.set(code, list);
  }

  const routes: BikeRoadRoute[] = [];
  for (const [code, list] of groups) {
    list.sort((a, b) => {
      const ka = seqSortKey(text(a.seq_no));
      const kb = seqSortKey(text(b.seq_no));
      return ka[0] - kb[0] || ka[1] - kb[1] || ka[2].localeCompare(kb[2], 'ko') || a.ogc_fid - b.ogc_fid;
    });
    const head = list[0]!;
    const kind = kindFromRemark(text(head.remark1), text(head.road_type));
    const segments = list.map((row) => {
      const excelRow = byFid.get(Number(row.ogc_fid)) ?? byKey.get(`${text(row.seq_no)}|${text(row.code)}`);
      return mapSegment(row, maintenanceOf(excelRow));
    });
    const direction = parseDirection(text(head.remark2));
    const ends = parseStartEnd(text(head.remark3));
    const remark4 = cleanText(head.remark4);
    const remark5 = cleanText(head.remark5);
    const title =
      direction.replace(/\s*→\s*/g, ' ~ ') ||
      [ends.startPoint, ends.endPoint].filter(Boolean).join(' ~ ') ||
      cleanText(head.route_nm) ||
      code;
    const lineCoords = segments.flatMap((s) => (s.side === 'L' ? [] : s.lineCoords ?? []));
    routes.push({
      id: code,
      title,
      kind,
      totalLength: parseRemark1Length(cleanText(head.remark1)),
      direction,
      startPoint: ends.startPoint,
      endPoint: ends.endPoint,
      bridges: remark4,
      subway: '',
      sidePath: '',
      remark: remark5,
      attachments: [],
      segments,
      history: [],
      lineCoords: lineCoords.length >= 2 ? lineCoords : segments.flatMap((s) => s.lineCoords ?? []),
      startLabel: segments[0]?.startName ?? '',
      endLabel: segments[segments.length - 1]?.endName ?? '',
      pathStyle: pathStyleOf(kind, segments),
    });
  }

  routes.sort((a, b) => codeSortKey(a.id) - codeSortKey(b.id) || a.id.localeCompare(b.id));
  return routes;
}

function bikeRoadFileUrl(code: string, fileName: string): string {
  const rel = `file_data/${BIKE_ROAD_FILE_LAYER}/${code}/${fileName}`;
  const qs = new URLSearchParams({
    serEng: 'bikeRoad',
    pathB64: encodeServiceFileDataPathB64(rel),
  });
  return withBasePath(`/api/service-files/download?${qs.toString()}`);
}

function photoOrder(name: string): number {
  const m = /현장사진\s*(\d+)/.exec(name);
  return m ? Number(m[1]) : Number.MAX_SAFE_INTEGER;
}

/** file_data/gsan_jjg_lm/{노선코드}/ 의 위치도·현장사진을 노선에 붙인다 */
async function attachRouteFiles(routes: BikeRoadRoute[]): Promise<void> {
  const root = path.join(resolveGgnrDataDir(), 'file_data', BIKE_ROAD_FILE_LAYER);
  await Promise.all(
    routes.map(async (route) => {
      let names: string[] = [];
      try {
        names = await fs.readdir(path.join(root, route.id));
      } catch {
        return;
      }
      const files = names.filter(
        (name) =>
          !shouldHideServiceFileDataFileName(name) && /\.(jpe?g|png|webp|gif)$/i.test(name)
      );
      const location = files.find((name) => name.startsWith('위치도'));
      if (location) route.locationMapUrl = bikeRoadFileUrl(route.id, location);
      route.attachments = files
        .filter((name) => !name.startsWith('위치도'))
        .sort((a, b) => photoOrder(a) - photoOrder(b) || a.localeCompare(b, 'ko'))
        .map((name) => ({
          id: `${route.id}:${name}`,
          name,
          url: bikeRoadFileUrl(route.id, name),
        }));
    })
  );
}

export async function listRoutes(): Promise<{ routes: BikeRoadRoute[] }> {
  if (!(await layerExists())) return { routes: [] };
  await ensureGsanJjgExcelTable();
  const rows = await loadLayerRows();
  const excel = await syncExcel(rows);
  const routes = buildRoutes(rows, excel);
  await attachRouteFiles(routes);
  return { routes };
}

function asRoute(raw: unknown): BikeRoadRoute | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as BikeRoadRoute;
  if (!Array.isArray(r.segments)) return null;
  return r;
}

function isLonLatLine(coords: unknown): coords is LonLat[] {
  if (!Array.isArray(coords) || coords.length < 2) return false;
  return coords.every((c) => {
    if (!Array.isArray(c) || c.length < 2) return false;
    const x = Number(c[0]);
    const y = Number(c[1]);
    return Number.isFinite(x) && Number.isFinite(y) && Math.abs(x) <= 180 && Math.abs(y) <= 90;
  });
}

function roadTypeOf(seg: BikeRoadSegment): string {
  return text(seg.pathType).includes('전용') ? '전용도로' : '겸용도로';
}

function composeRemark1(kind: string, totalLength: string): string {
  const k = normalizeKind(kind);
  const label =
    k === '전용도로' ? '자전거 전용도로' : k === '겸용도로(편측)' ? '자전거 겸용도로(편측)' : '자전거 겸용도로(양측)';
  const len = text(totalLength);
  return len ? `${label} 총 L=${len}km` : label;
}

function composeRemark3(startPoint: string, endPoint: string): string {
  const a = text(startPoint);
  const b = text(endPoint);
  if (!a && !b) return '';
  return `시점 : ${a}, 종점 : ${b}`;
}

async function nextCode(): Promise<string> {
  const res = await pool.query<{ code: string | null }>(`SELECT code FROM layer.gsan_jjg_lm`);
  let max = 0;
  for (const row of res.rows) {
    const n = codeSortKey(text(row.code));
    if (n < Number.MAX_SAFE_INTEGER) max = Math.max(max, n);
  }
  return `JJG${String(max + 1).padStart(4, '0')}`;
}

async function usedSerials(): Promise<Set<string>> {
  const res = await pool.query<{ seq_no: string | null }>(`SELECT seq_no FROM layer.gsan_jjg_lm`);
  return new Set(res.rows.map((r) => text(r.seq_no)).filter(Boolean));
}

function serialPrefixOf(route: BikeRoadRoute, code: string): string {
  for (const s of route.segments) {
    const m = /^(\d+)\s*-/.exec(text(s.serialNo));
    if (m) return m[1]!;
    const bare = /^(\d+)$/.exec(text(s.serialNo));
    if (bare) return bare[1]!;
  }
  const n = codeSortKey(code);
  return n < Number.MAX_SAFE_INTEGER ? String(n) : '1';
}

function nextSerial(prefix: string, used: Set<string>, own: Set<string>): string {
  let n = 1;
  let serial = `${prefix}-${n}`;
  while (used.has(serial) && !own.has(serial)) {
    n += 1;
    serial = `${prefix}-${n}`;
  }
  while (used.has(serial)) {
    n += 1;
    serial = `${prefix}-${n}`;
  }
  used.add(serial);
  return serial;
}

async function writeGeom(fid: number, coords: LonLat[] | undefined): Promise<void> {
  if (!isLonLatLine(coords)) return;
  const geo = JSON.stringify({ type: 'LineString', coordinates: coords.map((c) => [c[0], c[1]]) });
  await pool.query(
    `UPDATE layer.gsan_jjg_lm
        SET geom = ST_Multi(ST_Transform(ST_SetSRID(ST_GeomFromGeoJSON($1), 4326), 5181))
      WHERE ogc_fid = $2`,
    [geo, fid]
  );
}

async function insertSegment(
  code: string,
  seq: string,
  route: BikeRoadRoute,
  seg: BikeRoadSegment,
  remarks: { remark1: string; remark2: string; remark3: string; remark4: string; remark5: string }
): Promise<number> {
  const res = await pool.query<{ ogc_fid: number }>(
    `INSERT INTO layer.gsan_jjg_lm
       (seq_no, code, route_nm, start_pt, end_pt, road_link, road_type, length_km,
        a1, b1, c1, d1, d2, d3, e1, e2, remark1, remark2, remark3, remark4, remark5)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21)
     RETURNING ogc_fid`,
    [
      seq,
      code,
      storedText(seg.routeName),
      storedText(seg.startName),
      storedText(seg.endName),
      storedText(seg.roadLink),
      roadTypeOf(seg),
      storedText(seg.totalLength),
      storedText(seg.dedicatedRoad),
      storedText(seg.dedicatedLane),
      storedText(seg.priorityRoad),
      storedText(seg.sharedSepBike),
      storedText(seg.sharedSepWalk),
      storedText(seg.sharedSepEffective),
      storedText(seg.sharedNonSepRoad),
      storedText(seg.sharedNonSepEffective),
      remarks.remark1,
      remarks.remark2,
      remarks.remark3,
      remarks.remark4,
      remarks.remark5,
    ]
  );
  const fid = Number(res.rows[0]?.ogc_fid);
  await writeGeom(fid, seg.lineCoords);
  return fid;
}

export async function saveRoute(params: Params = {}): Promise<{ routes: BikeRoadRoute[]; id: string }> {
  const route = asRoute(params.route);
  if (!route) throw new Error('저장할 노선이 없습니다.');
  if (!(await layerExists())) throw new Error('자전거도로 레이어가 없습니다.');
  await ensureGsanJjgExcelTable();

  const existingId = text(route.id);
  const existing = await pool.query<{ ogc_fid: number; code: string | null; remark1: string | null; remark2: string | null; remark3: string | null; remark4: string | null; remark5: string | null }>(
    `SELECT ogc_fid, code, remark1, remark2, remark3, remark4, remark5
       FROM layer.gsan_jjg_lm
      WHERE code = $1`,
    [existingId]
  );
  const isExisting = existing.rows.length > 0;
  const code = isExisting ? existingId : await nextCode();
  const head = existing.rows[0];

  const parsedHead = head
    ? {
        kind: '',
        direction: parseDirection(text(head.remark2)),
        ends: parseStartEnd(text(head.remark3)),
        remark4Text: cleanText(head.remark4),
        remark5Text: cleanText(head.remark5),
        totalLength: parseRemark1Length(cleanText(head.remark1)),
        remark1: text(head.remark1),
        remark2: text(head.remark2),
        remark3: text(head.remark3),
        remark4: text(head.remark4),
        remark5: text(head.remark5),
      }
    : null;

  const remark1 =
    parsedHead && text(route.kind) === kindFromRemark(parsedHead.remark1, '') && storedText(route.totalLength) === parsedHead.totalLength
      ? parsedHead.remark1
      : composeRemark1(route.kind, storedText(route.totalLength));
  const remark2 =
    parsedHead && storedText(route.direction) === parsedHead.direction
      ? parsedHead.remark2
      : storedText(route.direction)
        ? `진행방향 : ${storedText(route.direction)}`
        : '';
  const remark3 =
    parsedHead && storedText(route.startPoint) === parsedHead.ends.startPoint && storedText(route.endPoint) === parsedHead.ends.endPoint
      ? parsedHead.remark3
      : composeRemark3(storedText(route.startPoint), storedText(route.endPoint));
  const remark4 =
    parsedHead && storedText(route.bridges) === parsedHead.remark4Text
      ? parsedHead.remark4
      : storedText(route.bridges);
  const remark5 =
    parsedHead && storedText(route.remark) === parsedHead.remark5Text
      ? parsedHead.remark5
      : storedText(route.remark);

  const remarks = { remark1, remark2, remark3, remark4, remark5 };
  const used = await usedSerials();
  const own = new Set(
    existing.rows.length
      ? (
          await pool.query<{ seq_no: string | null }>(`SELECT seq_no FROM layer.gsan_jjg_lm WHERE code = $1`, [code])
        ).rows.map((r) => text(r.seq_no))
      : []
  );
  const prefix = serialPrefixOf(route, code);
  const kept = new Set<number>();
  const existingFids = new Set(existing.rows.map((r) => Number(r.ogc_fid)));

  for (const seg of route.segments) {
    const fid = Number(seg.id);
    const serial = text(seg.serialNo);
    const isExistingSeg = Number.isInteger(fid) && existingFids.has(fid);
    const seq =
      serial && (isExistingSeg || !used.has(serial) || own.has(serial))
        ? serial
        : nextSerial(prefix, used, own);
    if (seq) used.add(seq);

    if (Number.isInteger(fid) && existingFids.has(fid)) {
      await pool.query(
        `UPDATE layer.gsan_jjg_lm SET
            seq_no = $1, code = $2, route_nm = $3, start_pt = $4, end_pt = $5, road_link = $6,
            road_type = $7, length_km = $8, a1 = $9, b1 = $10, c1 = $11, d1 = $12, d2 = $13, d3 = $14,
            e1 = $15, e2 = $16, remark1 = $17, remark2 = $18, remark3 = $19, remark4 = $20, remark5 = $21
          WHERE ogc_fid = $22`,
        [
          seq,
          code,
          storedText(seg.routeName),
          storedText(seg.startName),
          storedText(seg.endName),
          storedText(seg.roadLink),
          roadTypeOf(seg),
          storedText(seg.totalLength),
          storedText(seg.dedicatedRoad),
          storedText(seg.dedicatedLane),
          storedText(seg.priorityRoad),
          storedText(seg.sharedSepBike),
          storedText(seg.sharedSepWalk),
          storedText(seg.sharedSepEffective),
          storedText(seg.sharedNonSepRoad),
          storedText(seg.sharedNonSepEffective),
          remarks.remark1,
          remarks.remark2,
          remarks.remark3,
          remarks.remark4,
          remarks.remark5,
          fid,
        ]
      );
      await writeGeom(fid, seg.lineCoords);
      kept.add(fid);
      await upsertExcel(fid, seq, code, route, seg);
    } else {
      const newFid = await insertSegment(code, seq, route, seg, remarks);
      kept.add(newFid);
      await upsertExcel(newFid, seq, code, route, seg);
    }
  }

  if (isExisting) {
    const drop = existing.rows.map((r) => Number(r.ogc_fid)).filter((fid) => !kept.has(fid));
    if (drop.length > 0) {
      await pool.query(`DELETE FROM layer.gsan_jjg_lm WHERE ogc_fid = ANY($1::int[])`, [drop]);
      await pool.query(`DELETE FROM layer.gsan_jjg_excel WHERE ogc_fid = ANY($1::int[])`, [drop]);
    }
  }

  const listed = await listRoutes();
  return { routes: listed.routes, id: code };
}

async function upsertExcel(
  fid: number,
  seq: string,
  code: string,
  route: BikeRoadRoute,
  seg: BikeRoadSegment
): Promise<void> {
  const m = seg.maintenance ?? {};
  const kind = kindLabel(route.kind);
  const road = pathLabel(seg.pathType);
  const install = text(m.installSide) || installSideDefault(route.kind);
  const existingExcel = await pool.query<{ id: number }>(
    `SELECT id FROM layer.gsan_jjg_excel WHERE ogc_fid = $1 LIMIT 1`,
    [fid]
  );
  if (existingExcel.rows[0]) {
    await pool.query(
      `UPDATE layer.gsan_jjg_excel SET
         seq_no = $2, code = $3, route_nm = $4, category = $5, bike_kind = $6, road_kind = $7,
         install_side = $8, length_km = $9, boundary_pos = $10, priority = $11, goal = $12,
         safety_check = $13, history = $14
       WHERE id = $1`,
      [
        existingExcel.rows[0].id,
        seq,
        code,
        storedText(seg.routeName),
        storedText(m.category),
        kind,
        road,
        install,
        storedText(seg.totalLength),
        storedText(m.boundaryPos),
        storedText(m.priority),
        storedText(m.goal),
        storedText(m.safetyCheck),
        storedText(m.history),
      ]
    );
    return;
  }
  await pool.query(
    `INSERT INTO layer.gsan_jjg_excel
       (ogc_fid, seq_no, code, route_nm, category, bike_kind, road_kind, install_side, length_km, boundary_pos, priority, goal, safety_check, history)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)
     ON CONFLICT (seq_no, code) DO UPDATE SET
       ogc_fid = EXCLUDED.ogc_fid,
       route_nm = EXCLUDED.route_nm,
       bike_kind = EXCLUDED.bike_kind,
       road_kind = EXCLUDED.road_kind,
       length_km = EXCLUDED.length_km,
       category = EXCLUDED.category,
       install_side = EXCLUDED.install_side,
       boundary_pos = EXCLUDED.boundary_pos,
       priority = EXCLUDED.priority,
       goal = EXCLUDED.goal,
       safety_check = EXCLUDED.safety_check,
       history = EXCLUDED.history`,
    [
      fid,
      seq,
      code,
      storedText(seg.routeName),
      storedText(m.category),
      kind,
      road,
      install,
      storedText(seg.totalLength),
      storedText(m.boundaryPos),
      storedText(m.priority),
      storedText(m.goal),
      storedText(m.safetyCheck),
      storedText(m.history),
    ]
  );
  await pool.query(
    `UPDATE layer.gsan_jjg_excel
        SET ogc_fid = $1, seq_no = $2, code = $3
      WHERE ogc_fid = $1`,
    [fid, seq, code]
  );
}

export async function saveMaintenance(params: Params = {}): Promise<{ ok: true }> {
  const routeId = text(params.routeId);
  const segmentId = Number(params.segmentId);
  const key = text(params.key);
  const value = params.value == null ? '' : storedText(params.value);
  const column: Record<string, string> = {
    category: 'category',
    installSide: 'install_side',
    boundaryPos: 'boundary_pos',
    priority: 'priority',
    goal: 'goal',
    safetyCheck: 'safety_check',
    history: 'history',
  };
  const col = column[key];
  if (!col || !routeId || !Number.isInteger(segmentId)) throw new Error('정비내역 저장 값이 올바르지 않습니다.');
  await ensureGsanJjgExcelTable();

  const layer = await pool.query<LayerRow>(
    `SELECT ogc_fid, seq_no, code, route_nm, start_pt, end_pt, road_link, road_type, length_km,
            a1, b1, c1, d1, d2, d3, e1, e2, remark1, remark2, remark3, remark4, remark5, NULL AS geojson
       FROM layer.gsan_jjg_lm WHERE ogc_fid = $1 AND code = $2`,
    [segmentId, routeId]
  );
  const row = layer.rows[0];
  if (!row) throw new Error('해당 구간을 찾을 수 없습니다.');
  const kind = kindFromRemark(text(row.remark1), text(row.road_type));
  const derived = derivedOf(row, kind);
  await pool.query(
    `INSERT INTO layer.gsan_jjg_excel
       (ogc_fid, seq_no, code, route_nm, bike_kind, road_kind, length_km, ${col})
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
     ON CONFLICT (seq_no, code) DO UPDATE SET ${col} = EXCLUDED.${col}, ogc_fid = EXCLUDED.ogc_fid`,
    [row.ogc_fid, text(row.seq_no), text(row.code), derived.routeNm, derived.bikeKind, derived.roadKind, derived.lengthKm, value]
  );
  return { ok: true };
}

export async function deleteRoute(params: Params = {}): Promise<{ ok: true }> {
  const id = text(params.id);
  if (!id || id.startsWith('bike-new-')) return { ok: true };
  if (!(await layerExists())) return { ok: true };
  await ensureGsanJjgExcelTable();
  await pool.query(`DELETE FROM layer.gsan_jjg_excel WHERE code = $1`, [id]);
  await pool.query(`DELETE FROM layer.gsan_jjg_lm WHERE code = $1`, [id]);
  return { ok: true };
}
