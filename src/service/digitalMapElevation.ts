/**
 * 수치지형도 점 고도.
 * 좌표를 덮는 가장 자세한 축척의 근처 표고점을 쓰고, 없으면 다음 축척,
 * 끝까지 없으면 등고선 보간. 도엽별 표고점 목록은 .meta 에 남긴다.
 */
import fs from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import DxfParser, { type IDxf, type IEntity, type ILwpolylineEntity, type IPolylineEntity } from 'dxf-parser';
import proj4 from 'proj4';
import { decodeDxfBytes } from '@/lib/dxfTextEncoding';
import { GGNR_DATA_PATHS } from '@/lib/ggnrDataPaths';
import { resolveGgnrDataDir } from '@/lib/turbopackFsPath';
import { interpolateElevationFromCandidates, type ElevCandidate } from '@/service/elevationInterpolate';
import {
  contourSegmentsFromPolylines,
  nearestContourCandidates,
  type ContourPolyline,
} from '@/service/elevationContourRays';

const SEARCH_RADIUS_M = 300;
const CANDIDATE_DISTINCT_ELEV = 12;
const CONTOUR_LAYER_RE = /^F00171/i;
const SPOT_LAYER_RE = /^F0027217/i;
const MAX_SHEETS = 4;
const CACHE_MAX = 48;
const FOLDER_LIST_TTL_MS = 5_000;
const SPOT_META_VERSION = 1;

type ContourLine = {
  elevation: number;
  coords: Array<[number, number]>;
};

type SheetContourCache = {
  cacheKey: string;
  lines: ContourLine[];
};

type SpotHeight = {
  x: number;
  y: number;
  z: number;
};

type SheetSpotCache = {
  cacheKey: string;
  spots: SpotHeight[];
};

type SpotMetaFile = {
  version: number;
  note: string;
  sheet: string;
  folder: string;
  size: number;
  mtimeMs: number;
  spots: Array<[number, number, number]>;
};

type SheetIndexRow = {
  file: string;
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
};

export type DigitalMapElevationResult = {
  elevation: number;
  distanceM: number;
  method: 'nearest' | 'idw' | 'spot';
  folder: string;
};

/** 근처 표고점. 등고선 보간 폴백 없음 */
export type DigitalMapSpotHit = {
  elevation: number;
  distanceM: number;
  folder: string;
  radiusM: number;
};

let projReady = false;

function ensureProj(): void {
  if (projReady) return;
  proj4.defs(
    'EPSG:3857',
    '+proj=merc +a=6378137 +b=6378137 +lat_ts=0.0 +lon_0=0.0 +x_0=0.0 +y_0=0 +k=1.0 +units=m +nadgrids=@null +no_defs'
  );
  proj4.defs(
    'EPSG:4326',
    '+proj=longlat +datum=WGS84 +no_defs'
  );
  proj4.defs(
    'EPSG:5179',
    '+proj=tmerc +lat_0=38 +lon_0=127.5 +k=0.9996 +x_0=1000000 +y_0=2000000 +ellps=GRS80 +units=m +no_defs'
  );
  proj4.defs(
    'EPSG:5181',
    '+proj=tmerc +lat_0=38 +lon_0=127 +k=1 +x_0=200000 +y_0=500000 +ellps=GRS80 +units=m +no_defs'
  );
  proj4.defs(
    'EPSG:5185',
    '+proj=tmerc +lat_0=38 +lon_0=125 +k=1 +x_0=200000 +y_0=600000 +ellps=GRS80 +units=m +no_defs'
  );
  proj4.defs(
    'EPSG:5186',
    '+proj=tmerc +lat_0=38 +lon_0=127 +k=1 +x_0=200000 +y_0=600000 +ellps=GRS80 +units=m +no_defs'
  );
  proj4.defs(
    'EPSG:5187',
    '+proj=tmerc +lat_0=38 +lon_0=129 +k=1 +x_0=200000 +y_0=600000 +ellps=GRS80 +units=m +no_defs'
  );
  proj4.defs(
    'EPSG:5188',
    '+proj=tmerc +lat_0=38 +lon_0=131 +k=1 +x_0=200000 +y_0=600000 +ellps=GRS80 +units=m +no_defs'
  );
  projReady = true;
}

function rootDir(): string {
  return path.join(resolveGgnrDataDir(), GGNR_DATA_PATHS.digitalMap);
}

function metaDir(): string {
  return path.join(resolveGgnrDataDir(), GGNR_DATA_PATHS.meta, 'digital_map');
}

function safeMetaName(name: string): string {
  return name.replace(/[^\w가-힣().\-_]/gu, '_');
}

function indexPath(folder: string): string {
  return path.join(metaDir(), `${safeMetaName(folder)}.json`);
}

function sheetIdFromFile(file: string): string {
  return file.replace(/\.dxf$/i, '');
}

function spotsMetaPath(folder: string, sheet: string): string {
  return path.join(metaDir(), 'spots', safeMetaName(folder), `${safeMetaName(sheet)}.json`);
}

function nearbyRadiusM(folder: string): number {
  const n = extractFolderNumber(folder);
  if (n == null) return 80;
  if (n <= 1000) return 40;
  if (n <= 5000) return 80;
  return 200;
}

function foldersByDetail(folderNames: string[]): string[] {
  return folderNames
    .map((name) => ({ name, n: extractFolderNumber(name) }))
    .filter((row): row is { name: string; n: number } => row.n != null)
    .sort((a, b) => a.n - b.n)
    .map((row) => row.name);
}

function folderAbs(folder: string): string {
  const abs = path.resolve(rootDir(), folder);
  const base = path.resolve(rootDir());
  const rel = path.relative(base, abs);
  if (rel.startsWith('..') || path.isAbsolute(rel)) {
    throw new Error('폴더 경로가 올바르지 않습니다.');
  }
  return abs;
}

function fileAbs(folder: string, file: string): string {
  const abs = path.resolve(folderAbs(folder), file);
  const base = path.resolve(folderAbs(folder));
  const rel = path.relative(base, abs);
  if (rel.startsWith('..') || path.isAbsolute(rel)) {
    throw new Error('파일 경로가 올바르지 않습니다.');
  }
  return abs;
}

function extractFolderNumber(name: string): number | null {
  const m = String(name).match(/(\d+)/);
  if (!m) return null;
  const n = Number(m[1]);
  return Number.isFinite(n) ? n : null;
}

/** 폴더명 리스트 → 숫자 추출 → 가장 작은 수 폴더 */
export function pickSmallestNumberFolder(folderNames: string[]): string | null {
  let best: { name: string; n: number } | null = null;
  for (const name of folderNames) {
    const n = extractFolderNumber(name);
    if (n == null) continue;
    if (!best || n < best.n) best = { name, n };
  }
  return best?.name ?? null;
}

let folderNameCache: { at: number; names: string[] } | null = null;
const folderIndexCache = new Map<string, { sheets: SheetIndexRow[]; crs?: string }>();

async function listFolderNames(): Promise<string[]> {
  if (folderNameCache && Date.now() - folderNameCache.at < FOLDER_LIST_TTL_MS) {
    return folderNameCache.names;
  }
  const root = rootDir();
  if (!existsSync(root)) {
    folderNameCache = { at: Date.now(), names: [] };
    return [];
  }
  const entries = await fs.readdir(root, { withFileTypes: true });
  const names = entries.filter((e) => e.isDirectory()).map((e) => e.name);
  folderNameCache = { at: Date.now(), names };
  return names;
}

async function loadFolderIndex(folder: string): Promise<{
  sheets: SheetIndexRow[];
  crs?: string;
} | null> {
  const hit = folderIndexCache.get(folder);
  if (hit?.sheets?.length) return hit;
  try {
    const raw = await fs.readFile(indexPath(folder), 'utf8');
    const parsed = JSON.parse(raw) as {
      version?: number;
      folder?: string;
      sheets?: SheetIndexRow[];
      crs?: string;
    };
    if (!Array.isArray(parsed.sheets) || parsed.sheets.length === 0) return null;
    const index = { sheets: parsed.sheets, crs: parsed.crs };
    folderIndexCache.set(folder, index);
    return index;
  } catch {
    return null;
  }
}

async function loadFolderIndexCached(folder: string): Promise<{
  sheets: SheetIndexRow[];
  crs?: string;
} | null> {
  const hit = folderIndexCache.get(folder);
  if (hit?.sheets?.length) return hit;
  let index = await loadFolderIndex(folder);
  if (!index) {
    try {
      const { getFolderIndex } = await import('@/service/digitalMapService');
      const built = await getFolderIndex({ folder });
      index = { sheets: built.sheets, crs: built.crs };
      folderIndexCache.set(folder, index);
    } catch {
      return null;
    }
  }
  return index;
}

function epsgCode(raw: string | undefined | null, fallback = '5186'): string {
  const n = String(raw ?? '').trim();
  if (/^\d{4,5}$/.test(n)) return `EPSG:${n}`;
  if (/^EPSG:\d+$/i.test(n)) return n.toUpperCase();
  return `EPSG:${fallback}`;
}

function transformXy(
  x: number,
  y: number,
  fromEpsg: string,
  toEpsg: string
): [number, number] | null {
  ensureProj();
  if (fromEpsg === toEpsg) return [x, y];
  try {
    const out = proj4(fromEpsg, toEpsg, [x, y]);
    if (!Array.isArray(out) || out.length < 2) return null;
    const ox = Number(out[0]);
    const oy = Number(out[1]);
    if (!Number.isFinite(ox) || !Number.isFinite(oy)) return null;
    return [ox, oy];
  } catch {
    return null;
  }
}

function isSaneElev(e: number): boolean {
  return Number.isFinite(e) && Math.abs(e) < 10_000;
}

function isContourLayer(layer: string | undefined): boolean {
  return CONTOUR_LAYER_RE.test(String(layer ?? '').trim());
}

function closestPointOnSeg(
  px: number,
  py: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number
): [number, number] {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const len2 = dx * dx + dy * dy;
  if (len2 < 1e-18) return [x0, y0];
  let t = ((px - x0) * dx + (py - y0) * dy) / len2;
  if (t < 0) t = 0;
  else if (t > 1) t = 1;
  return [x0 + t * dx, y0 + t * dy];
}

function closestPointOnLine(
  px: number,
  py: number,
  coords: Array<[number, number]>
): { distanceM: number; point: [number, number] } {
  let best = Infinity;
  let point: [number, number] = [px, py];
  if (coords.length === 1) {
    return {
      distanceM: Math.hypot(px - coords[0][0], py - coords[0][1]),
      point: [coords[0][0], coords[0][1]],
    };
  }
  for (let i = 0; i < coords.length - 1; i++) {
    const cp = closestPointOnSeg(px, py, coords[i][0], coords[i][1], coords[i + 1][0], coords[i + 1][1]);
    const d = Math.hypot(px - cp[0], py - cp[1]);
    if (d < best) {
      best = d;
      point = cp;
    }
  }
  return { distanceM: best, point };
}

function orient(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  cx: number,
  cy: number
): number {
  return (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
}

function onSegment(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  cx: number,
  cy: number
): boolean {
  return (
    Math.min(ax, bx) - 1e-9 <= cx &&
    cx <= Math.max(ax, bx) + 1e-9 &&
    Math.min(ay, by) - 1e-9 <= cy &&
    cy <= Math.max(ay, by) + 1e-9
  );
}

function segmentsIntersect(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  cx: number,
  cy: number,
  dx: number,
  dy: number
): boolean {
  const o1 = orient(ax, ay, bx, by, cx, cy);
  const o2 = orient(ax, ay, bx, by, dx, dy);
  const o3 = orient(cx, cy, dx, dy, ax, ay);
  const o4 = orient(cx, cy, dx, dy, bx, by);
  if (o1 * o2 < 0 && o3 * o4 < 0) return true;
  if (Math.abs(o1) <= 1e-9 && onSegment(ax, ay, bx, by, cx, cy)) return true;
  if (Math.abs(o2) <= 1e-9 && onSegment(ax, ay, bx, by, dx, dy)) return true;
  if (Math.abs(o3) <= 1e-9 && onSegment(cx, cy, dx, dy, ax, ay)) return true;
  if (Math.abs(o4) <= 1e-9 && onSegment(cx, cy, dx, dy, bx, by)) return true;
  return false;
}

function intersectionPoint(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  cx: number,
  cy: number,
  dx: number,
  dy: number
): [number, number] | null {
  const rx = bx - ax;
  const ry = by - ay;
  const sx = dx - cx;
  const sy = dy - cy;
  const denom = rx * sy - ry * sx;
  if (Math.abs(denom) < 1e-12) {
    if (!segmentsIntersect(ax, ay, bx, by, cx, cy, dx, dy)) return null;
    // 겹치는 구간은 끝점 중 선분 위에 있는 점을 교차점으로 본다.
    const candidates: [number, number][] = [
      [cx, cy],
      [dx, dy],
      [ax, ay],
      [bx, by],
    ];
    for (const [x, y] of candidates) {
      if (onSegment(ax, ay, bx, by, x, y) && onSegment(cx, cy, dx, dy, x, y)) return [x, y];
    }
    return null;
  }
  const t = ((cx - ax) * sy - (cy - ay) * sx) / denom;
  const u = ((cx - ax) * ry - (cy - ay) * rx) / denom;
  if (t < -1e-9 || t > 1 + 1e-9 || u < -1e-9 || u > 1 + 1e-9) return null;
  return [ax + t * rx, ay + t * ry];
}

/** 교차 횟수가 홀수이면 가장 가까운 등고선 건너편으로 본다. 짝수이면 다시 같은 쪽이다. */
function segmentCrossesLinesOddTimes(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  lines: ContourLine[]
): boolean {
  const minX = Math.min(ax, bx);
  const maxX = Math.max(ax, bx);
  const minY = Math.min(ay, by);
  const maxY = Math.max(ay, by);
  const hits = new Set<string>();
  for (const line of lines) {
    const coords = line.coords;
    for (let i = 0; i < coords.length - 1; i++) {
      const [cx, cy] = coords[i];
      const [dx, dy] = coords[i + 1];
      if (Math.max(cx, dx) < minX || Math.min(cx, dx) > maxX) continue;
      if (Math.max(cy, dy) < minY || Math.min(cy, dy) > maxY) continue;
      const hit = intersectionPoint(ax, ay, bx, by, cx, cy, dx, dy);
      if (!hit) continue;
      if (Math.hypot(hit[0] - ax, hit[1] - ay) <= 0.05) continue;
      if (Math.hypot(hit[0] - bx, hit[1] - by) <= 0.05) continue;
      hits.add(`${Math.round(hit[0] * 100)},${Math.round(hit[1] * 100)}`);
    }
  }
  return hits.size % 2 === 1;
}

function entityContourLines(ent: IEntity): ContourLine[] {
  if (!isContourLayer(ent.layer)) return [];
  if (ent.type === 'LWPOLYLINE') {
    const e = ent as ILwpolylineEntity;
    const elev = Number(e.elevation);
    if (!isSaneElev(elev) || !e.vertices?.length) return [];
    const coords = e.vertices
      .map((v) => [Number(v.x), Number(v.y)] as [number, number])
      .filter(([x, y]) => Number.isFinite(x) && Number.isFinite(y));
    if (coords.length < 2) return [];
    if (e.shape && coords.length > 2) {
      const a = coords[0];
      const b = coords[coords.length - 1];
      if (Math.hypot(a[0] - b[0], a[1] - b[1]) > 1e-6) coords.push([a[0], a[1]]);
    }
    return [{ elevation: elev, coords }];
  }
  if (ent.type === 'POLYLINE') {
    const e = ent as IPolylineEntity;
    const verts = e.vertices;
    if (!verts?.length) return [];
    const zs = verts.map((v) => Number((v as { z?: number }).z)).filter(isSaneElev);
    const elev = zs.length ? zs[0] : NaN;
    if (!isSaneElev(elev)) return [];
    const coords = verts
      .map((v) => [Number(v.x), Number(v.y)] as [number, number])
      .filter(([x, y]) => Number.isFinite(x) && Number.isFinite(y));
    if (coords.length < 2) return [];
    if (e.shape && coords.length > 2) {
      const a = coords[0];
      const b = coords[coords.length - 1];
      if (Math.hypot(a[0] - b[0], a[1] - b[1]) > 1e-6) coords.push([a[0], a[1]]);
    }
    return [{ elevation: elev, coords }];
  }
  if (ent.type === 'LINE') {
    const e = ent as IEntity & { vertices?: Array<{ x: number; y: number; z?: number }> };
    const v = e.vertices;
    if (!v || v.length < 2) return [];
    const z0 = Number(v[0].z);
    const z1 = Number(v[1].z);
    const elev = isSaneElev(z0) ? z0 : isSaneElev(z1) ? z1 : NaN;
    if (!isSaneElev(elev)) return [];
    const coords: Array<[number, number]> = [
      [Number(v[0].x), Number(v[0].y)],
      [Number(v[1].x), Number(v[1].y)],
    ];
    if (!coords.every(([x, y]) => Number.isFinite(x) && Number.isFinite(y))) return [];
    return [{ elevation: elev, coords }];
  }
  return [];
}

function extractContourLines(dxf: IDxf): ContourLine[] {
  const out: ContourLine[] = [];
  for (const ent of dxf.entities ?? []) {
    for (const line of entityContourLines(ent)) out.push(line);
  }
  return out;
}

const sheetCache = new Map<string, SheetContourCache>();
const spotCache = new Map<string, SheetSpotCache>();
const spotLoadJobs = new Map<string, Promise<SpotHeight[]>>();
const contourLoadJobs = new Map<string, Promise<ContourLine[]>>();

function trimCache(): void {
  while (sheetCache.size > CACHE_MAX) {
    const first = sheetCache.keys().next().value;
    if (first == null) break;
    sheetCache.delete(first);
  }
}

function trimSpotCache(): void {
  while (spotCache.size > CACHE_MAX) {
    const first = spotCache.keys().next().value;
    if (first == null) break;
    spotCache.delete(first);
  }
}

async function loadSheetContours(folder: string, file: string): Promise<ContourLine[]> {
  const abs = fileAbs(folder, file);
  const st = await fs.stat(abs);
  const cacheKey = `${folder}/${file}:${st.mtimeMs}:${st.size}`;
  const mapKey = `${folder}/${file}`;
  const hit = sheetCache.get(mapKey);
  if (hit && hit.cacheKey === cacheKey) return hit.lines;

  const pending = contourLoadJobs.get(mapKey);
  if (pending) return pending;

  const job = (async () => {
    const buf = await fs.readFile(abs);
    const text = decodeDxfBytes(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
    const parser = new DxfParser();
    const dxf = parser.parseSync(text);
    const lines = dxf ? extractContourLines(dxf) : [];
    sheetCache.set(mapKey, { cacheKey, lines });
    trimCache();
    return lines;
  })().finally(() => {
    contourLoadJobs.delete(mapKey);
  });
  contourLoadJobs.set(mapKey, job);
  return job;
}

function extractSpotHeightsFromDxfText(text: string): SpotHeight[] {
  const lines = text.split(/\r?\n/);
  const spots: SpotHeight[] = [];
  for (let i = 0; i < lines.length - 1; i++) {
    if (lines[i].trim() !== '0') continue;
    if (lines[i + 1].trim().toUpperCase() !== 'INSERT') continue;
    let layer = '';
    let x = NaN;
    let y = NaN;
    let z = NaN;
    let j = i + 2;
    while (j < lines.length - 1) {
      const code = lines[j].trim();
      if (code === '0') break;
      const val = lines[j + 1];
      if (code === '8') layer = val.trim();
      else if (code === '10') x = Number(val);
      else if (code === '20') y = Number(val);
      else if (code === '30') z = Number(val);
      j += 2;
    }
    if (SPOT_LAYER_RE.test(layer) && Number.isFinite(x) && Number.isFinite(y) && isSaneElev(z)) {
      spots.push({ x, y, z });
    }
    i = j - 1;
  }
  return spots;
}

function spotsFromMeta(parsed: SpotMetaFile): SpotHeight[] | null {
  if (parsed?.version !== SPOT_META_VERSION) return null;
  if (!Array.isArray(parsed.spots)) return null;
  const spots: SpotHeight[] = [];
  for (const row of parsed.spots) {
    if (!Array.isArray(row) || row.length < 3) continue;
    const x = Number(row[0]);
    const y = Number(row[1]);
    const z = Number(row[2]);
    if (!Number.isFinite(x) || !Number.isFinite(y) || !isSaneElev(z)) continue;
    spots.push({ x, y, z });
  }
  return spots;
}

async function writeSpotMeta(
  folder: string,
  sheet: string,
  size: number,
  mtimeMs: number,
  spots: SpotHeight[]
): Promise<void> {
  const dest = spotsMetaPath(folder, sheet);
  await fs.mkdir(path.dirname(dest), { recursive: true });
  const body: SpotMetaFile = {
    version: SPOT_META_VERSION,
    note: `표고점 목록. 도엽 ${sheet}`,
    sheet,
    folder,
    size,
    mtimeMs,
    spots: spots.map((s) => [s.x, s.y, s.z]),
  };
  const tmp = `${dest}.${process.pid}.tmp`;
  await fs.writeFile(tmp, JSON.stringify(body), 'utf8');
  try {
    await fs.rename(tmp, dest);
  } catch {
    try {
      await fs.unlink(dest);
    } catch {
      /* dest 없으면 무시 */
    }
    await fs.rename(tmp, dest);
  }
}

async function loadSheetSpots(folder: string, file: string): Promise<SpotHeight[]> {
  const abs = fileAbs(folder, file);
  const st = await fs.stat(abs);
  const sheet = sheetIdFromFile(file);
  const cacheKey = `${folder}/${file}:${st.mtimeMs}:${st.size}`;
  const mapKey = `${folder}/${file}`;
  const hit = spotCache.get(mapKey);
  if (hit && hit.cacheKey === cacheKey) return hit.spots;

  const pending = spotLoadJobs.get(mapKey);
  if (pending) return pending;

  const job = (async () => {
    const metaFile = spotsMetaPath(folder, sheet);
    try {
      const raw = await fs.readFile(metaFile, 'utf8');
      const parsed = JSON.parse(raw) as SpotMetaFile;
      if (
        parsed.sheet === sheet &&
        parsed.folder === folder &&
        Number(parsed.size) === st.size &&
        Number(parsed.mtimeMs) === st.mtimeMs
      ) {
        const spots = spotsFromMeta(parsed);
        if (spots) {
          spotCache.set(mapKey, { cacheKey, spots });
          trimSpotCache();
          return spots;
        }
      }
    } catch {
      /* meta 없으면 도면에서 뽑는다 */
    }

    const buf = await fs.readFile(abs);
    const text = decodeDxfBytes(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
    const spots = extractSpotHeightsFromDxfText(text);
    try {
      await writeSpotMeta(folder, sheet, st.size, st.mtimeMs, spots);
    } catch {
      /* 디스크 저장 실패해도 이번 조회는 진행 */
    }
    spotCache.set(mapKey, { cacheKey, spots });
    trimSpotCache();
    return spots;
  })().finally(() => {
    spotLoadJobs.delete(mapKey);
  });
  spotLoadJobs.set(mapKey, job);
  return job;
}

function sheetsForSpotSearch(
  sheets: SheetIndexRow[],
  px: number,
  py: number,
  radiusM: number
): SheetIndexRow[] {
  const covering = sheets.filter(
    (s) => px >= s.minX && px <= s.maxX && py >= s.minY && py <= s.maxY
  );
  if (!covering.length) return [];
  const nearEdge = covering.some(
    (s) =>
      px - s.minX <= radiusM ||
      s.maxX - px <= radiusM ||
      py - s.minY <= radiusM ||
      s.maxY - py <= radiusM
  );
  if (!nearEdge) return covering;
  const extra = sheets.filter((s) => sheetIntersectsRadius(s, px, py, radiusM));
  const seen = new Set(covering.map((s) => s.file));
  const out = [...covering];
  for (const s of extra) {
    if (seen.has(s.file)) continue;
    seen.add(s.file);
    out.push(s);
  }
  return out;
}

function nearestSpot(
  px: number,
  py: number,
  spots: SpotHeight[],
  radiusM: number
): { elevation: number; distanceM: number } | null {
  let best: { elevation: number; distanceM: number } | null = null;
  for (const s of spots) {
    const d = Math.hypot(px - s.x, py - s.y);
    if (d > radiusM) continue;
    if (!best || d < best.distanceM) best = { elevation: s.z, distanceM: d };
  }
  return best;
}

function sheetIntersectsRadius(
  sheet: SheetIndexRow,
  x: number,
  y: number,
  radiusM: number
): boolean {
  return (
    x >= sheet.minX - radiusM &&
    x <= sheet.maxX + radiusM &&
    y >= sheet.minY - radiusM &&
    y <= sheet.maxY + radiusM
  );
}

function sheetCenterDist(sheet: SheetIndexRow, x: number, y: number): number {
  const cx = (sheet.minX + sheet.maxX) / 2;
  const cy = (sheet.minY + sheet.maxY) / 2;
  return Math.hypot(x - cx, y - cy);
}

/** 수치지형도 등고선 — 높이별 최근접 거리로 고도 측정과 같이 보간한다. */
function boundaryContoursFromDigitalMap(
  px: number,
  py: number,
  linesByElev: Map<number, ContourLine[]>
): ElevCandidate[] {
  const polylines: ContourPolyline[] = [];
  for (const [elevation, lines] of linesByElev) {
    for (const line of lines) {
      polylines.push({ elevation, coords: line.coords });
    }
  }
  if (!polylines.length) return [];
  return nearestContourCandidates(
    px,
    py,
    contourSegmentsFromPolylines(polylines),
    SEARCH_RADIUS_M
  );
}

type FolderPoint = {
  folder: string;
  index: { sheets: SheetIndexRow[]; crs?: string };
  px: number;
  py: number;
};

async function resolveFolderPoint(
  folder: string,
  x: number,
  y: number,
  inputSrid: number
): Promise<FolderPoint | null> {
  const index = await loadFolderIndexCached(folder);
  if (!index?.sheets?.length) return null;
  const srcEpsg = epsgCode(String(inputSrid));
  const dstEpsg = epsgCode(index.crs, '5186');
  const pt = transformXy(x, y, srcEpsg, dstEpsg);
  if (!pt) return null;
  return { folder, index, px: pt[0], py: pt[1] };
}

function sheetCovers(sheet: SheetIndexRow, px: number, py: number): boolean {
  return px >= sheet.minX && px <= sheet.maxX && py >= sheet.minY && py <= sheet.maxY;
}

async function nearestSpotOnFolder(
  point: FolderPoint
): Promise<{ elevation: number; distanceM: number } | null> {
  const radiusM = nearbyRadiusM(point.folder);
  const sheets = sheetsForSpotSearch(point.index.sheets, point.px, point.py, radiusM);
  if (!sheets.length) return null;
  let best: { elevation: number; distanceM: number } | null = null;
  for (const sheet of sheets) {
    let spots: SpotHeight[];
    try {
      spots = await loadSheetSpots(point.folder, sheet.file);
    } catch {
      continue;
    }
    const hit = nearestSpot(point.px, point.py, spots, radiusM);
    if (hit && (!best || hit.distanceM < best.distanceM)) best = hit;
  }
  return best;
}

async function interpolateFolderContours(
  point: FolderPoint
): Promise<DigitalMapElevationResult | null> {
  const near = point.index.sheets
    .filter((s) => sheetIntersectsRadius(s, point.px, point.py, SEARCH_RADIUS_M))
    .sort((a, b) => sheetCenterDist(a, point.px, point.py) - sheetCenterDist(b, point.px, point.py))
    .slice(0, MAX_SHEETS);
  if (!near.length) return null;

  const elevMinDist = new Map<number, { distanceM: number; point: [number, number] }>();
  const linesByElev = new Map<number, ContourLine[]>();
  for (const sheet of near) {
    let lines: ContourLine[];
    try {
      lines = await loadSheetContours(point.folder, sheet.file);
    } catch {
      continue;
    }
    for (const line of lines) {
      const closest = closestPointOnLine(point.px, point.py, line.coords);
      const d = closest.distanceM;
      if (!(d <= SEARCH_RADIUS_M)) continue;
      const key = Math.round(line.elevation * 1000) / 1000;
      const group = linesByElev.get(key) ?? [];
      group.push(line);
      linesByElev.set(key, group);
      const prev = elevMinDist.get(key);
      if (prev == null || d < prev.distanceM) {
        elevMinDist.set(key, { distanceM: d, point: closest.point });
      }
    }
  }

  if (!elevMinDist.size) return null;

  const boundaryCandidates = boundaryContoursFromDigitalMap(point.px, point.py, linesByElev);
  const candidates: ElevCandidate[] = boundaryCandidates.length
    ? boundaryCandidates
    : [...elevMinDist.entries()]
        .map(([elevation, hit]) => ({ elevation, distanceM: hit.distanceM }))
        .sort((a, b) => a.distanceM - b.distanceM)
        .slice(0, CANDIDATE_DISTINCT_ELEV);

  const { elevation, method, distanceM } = interpolateElevationFromCandidates(candidates);
  if (!Number.isFinite(elevation)) return null;

  return {
    elevation: Math.round(elevation * 10) / 10,
    distanceM: Number.isFinite(distanceM) ? distanceM : NaN,
    method,
    folder: point.folder,
  };
}

/**
 * 클릭 좌표의 수치지형도 고도.
 * 좌표를 덮는 축척을 자세히→넓게 보고 근처 표고점을 쓰며,
 * 끝까지 없으면 가장 자세한 덮는 축척의 등고선으로 보간한다.
 * 실패 시 null. 관망 내보내기용 숫자 최소 폴더 규칙은 바꾸지 않는다.
 */
export async function getDigitalMapElevationAtPoint(params: {
  x: number;
  y: number;
  srid?: number;
}): Promise<DigitalMapElevationResult | null> {
  const x = Number(params.x);
  const y = Number(params.y);
  const inputSrid = Number(params.srid) > 0 ? Number(params.srid) : 3857;
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;

  const folders = foldersByDetail(await listFolderNames());
  if (!folders.length) return null;

  let contourPoint: FolderPoint | null = null;
  for (const folder of folders) {
    const point = await resolveFolderPoint(folder, x, y, inputSrid);
    if (!point) continue;
    if (!point.index.sheets.some((s) => sheetCovers(s, point.px, point.py))) continue;
    if (!contourPoint) contourPoint = point;
    const hit = await nearestSpotOnFolder(point);
    if (!hit) continue;
    return {
      elevation: Math.round(hit.elevation * 10) / 10,
      distanceM: hit.distanceM,
      method: 'spot',
      folder,
    };
  }

  if (!contourPoint) return null;
  return interpolateFolderContours(contourPoint);
}

/**
 * 여러 점의 근처 표고점. 폴더·인덱스·도엽 표고점을 한 번만 준비하고,
 * 점마다 DXF 등고선은 열지 않는다. 근처 표고점이 없으면 해당 칸은 null.
 */
export async function getDigitalMapSpotsAtPoints(params: {
  points: Array<[number, number]>;
  srid?: number;
}): Promise<Array<DigitalMapSpotHit | null>> {
  const points = Array.isArray(params.points) ? params.points : [];
  const out: Array<DigitalMapSpotHit | null> = points.map(() => null);
  if (!points.length) return out;

  const inputSrid = Number(params.srid) > 0 ? Number(params.srid) : 3857;
  const folders = foldersByDetail(await listFolderNames());
  if (!folders.length) return out;

  const srcEpsg = epsgCode(String(inputSrid));

  for (const folder of folders) {
    const pending: number[] = [];
    for (let i = 0; i < out.length; i++) {
      if (out[i] == null) pending.push(i);
    }
    if (!pending.length) break;

    const index = await loadFolderIndexCached(folder);
    if (!index?.sheets?.length) continue;
    const dstEpsg = epsgCode(index.crs, '5186');
    const radiusM = nearbyRadiusM(folder);

    const projected: Array<{ i: number; px: number; py: number }> = [];
    const sheetsByPoint = new Map<number, SheetIndexRow[]>();
    const sheetFiles = new Set<string>();

    for (const i of pending) {
      const xy = points[i];
      if (!xy) continue;
      const x = Number(xy[0]);
      const y = Number(xy[1]);
      if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
      const pt = transformXy(x, y, srcEpsg, dstEpsg);
      if (!pt) continue;
      if (!index.sheets.some((s) => sheetCovers(s, pt[0], pt[1]))) continue;
      const sheets = sheetsForSpotSearch(index.sheets, pt[0], pt[1], radiusM);
      if (!sheets.length) continue;
      projected.push({ i, px: pt[0], py: pt[1] });
      sheetsByPoint.set(i, sheets);
      for (const sheet of sheets) sheetFiles.add(sheet.file);
    }
    if (!sheetFiles.size) continue;

    const spotsByFile = new Map<string, SpotHeight[]>();
    await Promise.all(
      [...sheetFiles].map(async (file) => {
        try {
          spotsByFile.set(file, await loadSheetSpots(folder, file));
        } catch {
          spotsByFile.set(file, []);
        }
      })
    );

    for (const row of projected) {
      const sheets = sheetsByPoint.get(row.i) ?? [];
      let best: { elevation: number; distanceM: number } | null = null;
      for (const sheet of sheets) {
        const spots = spotsByFile.get(sheet.file) ?? [];
        const hit = nearestSpot(row.px, row.py, spots, radiusM);
        if (hit && (!best || hit.distanceM < best.distanceM)) best = hit;
      }
      if (!best) continue;
      out[row.i] = {
        elevation: best.elevation,
        distanceM: best.distanceM,
        folder,
        radiusM,
      };
    }
  }

  return out;
}

/** digital_map 에 숫자 폴더가 하나라도 있는지 */
export async function hasDigitalMapFolders(): Promise<boolean> {
  const folders = await listFolderNames();
  return pickSmallestNumberFolder(folders) != null;
}
