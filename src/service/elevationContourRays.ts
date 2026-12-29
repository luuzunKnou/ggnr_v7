import type { ElevCandidate } from '@/service/elevationInterpolate';

export type ContourSegment = {
  elevation: number;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
};

export type ContourPolyline = {
  elevation: number;
  coords: Array<[number, number]>;
};

const ANGLE_STEP_DEG = 5;
const RAY_COUNT = 360 / ANGLE_STEP_DEG;

const RAY_DIRS: Array<[number, number]> = Array.from({ length: RAY_COUNT }, (_, k) => {
  const rad = (k * ANGLE_STEP_DEG * Math.PI) / 180;
  return [Math.cos(rad), Math.sin(rad)];
});

export function contourSegmentsFromPolylines(lines: ContourPolyline[]): ContourSegment[] {
  const segments: ContourSegment[] = [];
  for (const line of lines) {
    if (!Number.isFinite(line.elevation)) continue;
    const coords = line.coords;
    for (let i = 0; i < coords.length - 1; i++) {
      const [x1, y1] = coords[i]!;
      const [x2, y2] = coords[i + 1]!;
      if (![x1, y1, x2, y2].every(Number.isFinite)) continue;
      if (x1 === x2 && y1 === y2) continue;
      segments.push({
        elevation: line.elevation,
        x1,
        y1,
        x2,
        y2,
        minX: Math.min(x1, x2),
        minY: Math.min(y1, y2),
        maxX: Math.max(x1, x2),
        maxY: Math.max(y1, y2),
      });
    }
  }
  return segments;
}

export function contourPolylinesFromGeoJson(
  elevation: number,
  geojson: string | { type?: string; coordinates?: unknown } | null | undefined
): ContourPolyline[] {
  if (geojson == null || !Number.isFinite(elevation)) return [];
  let parsed: { type?: string; coordinates?: unknown };
  try {
    parsed = typeof geojson === 'string' ? JSON.parse(geojson) : geojson;
  } catch {
    return [];
  }
  const out: ContourPolyline[] = [];
  const pushLine = (coords: unknown) => {
    if (!Array.isArray(coords)) return;
    const pts: Array<[number, number]> = [];
    for (const c of coords) {
      if (!Array.isArray(c) || c.length < 2) continue;
      const x = Number(c[0]);
      const y = Number(c[1]);
      if (Number.isFinite(x) && Number.isFinite(y)) pts.push([x, y]);
    }
    if (pts.length >= 2) out.push({ elevation, coords: pts });
  };
  if (parsed.type === 'LineString') {
    pushLine(parsed.coordinates);
  } else if (parsed.type === 'MultiLineString' && Array.isArray(parsed.coordinates)) {
    for (const line of parsed.coordinates) pushLine(line);
  } else if (parsed.type === 'GeometryCollection' && Array.isArray((parsed as { geometries?: unknown }).geometries)) {
    for (const g of (parsed as { geometries: Array<{ type?: string; coordinates?: unknown }> }).geometries) {
      out.push(...contourPolylinesFromGeoJson(elevation, g));
    }
  }
  return out;
}

/** 선분과 방향선이 만나는 지점 중 측정점에 가장 가까운 거리. 만나지 않으면 -1 */
function raySegmentDistance(
  px: number,
  py: number,
  ux: number,
  uy: number,
  seg: ContourSegment,
  radius: number
): number {
  const sx = seg.x2 - seg.x1;
  const sy = seg.y2 - seg.y1;
  const qx = seg.x1 - px;
  const qy = seg.y1 - py;
  const denom = ux * sy - uy * sx;
  const scale = Math.max(1, Math.hypot(sx, sy));

  if (Math.abs(denom) > 1e-12 * scale) {
    const t = (qx * sy - qy * sx) / denom;
    const s = (qx * uy - qy * ux) / denom;
    if (t < -1e-9 || t > radius + 1e-9) return -1;
    if (s < -1e-9 || s > 1 + 1e-9) return -1;
    return Math.max(0, t);
  }

  // 방향선과 선분이 평행하면, 같은 직선 위에 겹치는 구간이 있을 때만 만난다.
  const cross = qx * uy - qy * ux;
  if (Math.abs(cross) > 1e-7 * scale) return -1;
  const t1 = qx * ux + qy * uy;
  const t2 = (seg.x2 - px) * ux + (seg.y2 - py) * uy;
  const lo = Math.max(0, Math.min(t1, t2));
  const hi = Math.min(radius, Math.max(t1, t2));
  if (lo > hi + 1e-9) return -1;
  return lo;
}

type SegmentIndex = {
  cell: number;
  minX: number;
  minY: number;
  cols: number;
  rows: number;
  cells: number[][];
  seen: Int32Array;
  stamp: number;
};

const indexCache = new WeakMap<ContourSegment[], SegmentIndex>();

function segmentIndex(segments: ContourSegment[]): SegmentIndex {
  const cached = indexCache.get(segments);
  if (cached) return cached;

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const s of segments) {
    if (s.minX < minX) minX = s.minX;
    if (s.minY < minY) minY = s.minY;
    if (s.maxX > maxX) maxX = s.maxX;
    if (s.maxY > maxY) maxY = s.maxY;
  }
  if (!segments.length) {
    minX = minY = maxX = maxY = 0;
  }

  const cell = 25;
  const cols = Math.max(1, Math.ceil((maxX - minX) / cell) + 1);
  const rows = Math.max(1, Math.ceil((maxY - minY) / cell) + 1);
  const cells: number[][] = Array.from({ length: cols * rows }, () => []);
  for (let k = 0; k < segments.length; k++) {
    const s = segments[k]!;
    const c0 = Math.max(0, Math.min(cols - 1, Math.floor((s.minX - minX) / cell)));
    const c1 = Math.max(0, Math.min(cols - 1, Math.floor((s.maxX - minX) / cell)));
    const r0 = Math.max(0, Math.min(rows - 1, Math.floor((s.minY - minY) / cell)));
    const r1 = Math.max(0, Math.min(rows - 1, Math.floor((s.maxY - minY) / cell)));
    for (let r = r0; r <= r1; r++) {
      for (let c = c0; c <= c1; c++) cells[r * cols + c]!.push(k);
    }
  }

  const index: SegmentIndex = {
    cell,
    minX,
    minY,
    cols,
    rows,
    cells,
    seen: new Int32Array(segments.length),
    stamp: 0,
  };
  indexCache.set(segments, index);
  return index;
}

/**
 * 측정점에서 5도 간격으로 둘레 방향의 선을 뻗어,
 * 각 방향에서 처음 만나는 등고선의 높이와 거리를 모은다.
 * 선분을 격자에 나누어 담고, 방향선이 지나는 칸을 가까운 순서로 살펴
 * 처음 만난 등고선보다 먼 칸은 건너뛴다.
 */
export function visibleContourCandidates(
  px: number,
  py: number,
  segments: ContourSegment[],
  radiusM: number
): ElevCandidate[] {
  const byElevation = new Map<number, number>();
  const index = segmentIndex(segments);
  const { cell, minX, minY, cols, rows, cells, seen } = index;

  for (const [ux, uy] of RAY_DIRS) {
    index.stamp++;
    const stamp = index.stamp;
    let bestDist = Infinity;
    let bestElev = NaN;

    let cx = Math.floor((px - minX) / cell);
    let cy = Math.floor((py - minY) / cell);
    const stepX = ux > 0 ? 1 : ux < 0 ? -1 : 0;
    const stepY = uy > 0 ? 1 : uy < 0 ? -1 : 0;
    const tDeltaX = stepX === 0 ? Infinity : Math.abs(cell / ux);
    const tDeltaY = stepY === 0 ? Infinity : Math.abs(cell / uy);
    let tMaxX =
      stepX === 0
        ? Infinity
        : ((minX + (cx + (stepX > 0 ? 1 : 0)) * cell) - px) / ux;
    let tMaxY =
      stepY === 0
        ? Infinity
        : ((minY + (cy + (stepY > 0 ? 1 : 0)) * cell) - py) / uy;

    const visit = (col: number, row: number) => {
      if (col < 0 || row < 0 || col >= cols || row >= rows) return;
      const list = cells[row * cols + col]!;
      for (let n = 0; n < list.length; n++) {
        const k = list[n]!;
        if (seen[k] === stamp) continue;
        seen[k] = stamp;
        const d = raySegmentDistance(px, py, ux, uy, segments[k]!, radiusM);
        if (d < 0 || d >= bestDist) continue;
        bestDist = d;
        bestElev = segments[k]!.elevation;
      }
    };

    let travelled = 0;
    while (travelled <= radiusM) {
      visit(cx, cy);

      if (
        (cx < 0 && stepX <= 0) ||
        (cx >= cols && stepX >= 0) ||
        (cy < 0 && stepY <= 0) ||
        (cy >= rows && stepY >= 0)
      ) {
        const outsideX = cx < 0 || cx >= cols;
        const outsideY = cy < 0 || cy >= rows;
        if (outsideX || outsideY) {
          const movingAwayX = (cx < 0 && stepX <= 0) || (cx >= cols && stepX >= 0);
          const movingAwayY = (cy < 0 && stepY <= 0) || (cy >= rows && stepY >= 0);
          if ((outsideX && movingAwayX) || (outsideY && movingAwayY)) break;
        }
      }

      const next = Math.min(tMaxX, tMaxY);
      if (next > radiusM || next > bestDist + 1e-9) break;
      if (Math.abs(tMaxX - tMaxY) <= 1e-9) {
        // 칸의 모서리를 지나면 모서리에 닿는 옆 칸도 함께 본다.
        visit(cx + stepX, cy);
        visit(cx, cy + stepY);
        cx += stepX;
        cy += stepY;
        tMaxX += tDeltaX;
        tMaxY += tDeltaY;
      } else if (tMaxX < tMaxY) {
        cx += stepX;
        tMaxX += tDeltaX;
      } else {
        cy += stepY;
        tMaxY += tDeltaY;
      }
      travelled = next;
    }

    if (!Number.isFinite(bestElev)) continue;
    const prev = byElevation.get(bestElev);
    if (prev == null || bestDist < prev) byElevation.set(bestElev, bestDist);
  }

  return [...byElevation.entries()]
    .map(([elevation, distanceM]) => ({ elevation, distanceM, onBoundary: true }))
    .sort((a, b) => a.distanceM - b.distanceM);
}

function closestPointOnSegment(
  px: number,
  py: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number
): { distanceM: number; x: number; y: number } {
  const vx = x2 - x1;
  const vy = y2 - y1;
  const c2 = vx * vx + vy * vy;
  let t = c2 <= 1e-18 ? 0 : ((px - x1) * vx + (py - y1) * vy) / c2;
  if (t < 0) t = 0;
  else if (t > 1) t = 1;
  const x = x1 + t * vx;
  const y = y1 + t * vy;
  return { distanceM: Math.hypot(px - x, py - y), x, y };
}

function bboxDistanceM(
  px: number,
  py: number,
  minX: number,
  minY: number,
  maxX: number,
  maxY: number
): number {
  const dx = px < minX ? minX - px : px > maxX ? px - maxX : 0;
  const dy = py < minY ? minY - py : py > maxY ? py - maxY : 0;
  return Math.hypot(dx, dy);
}

function visitSegmentsInBox(
  segments: ContourSegment[],
  minX: number,
  minY: number,
  maxX: number,
  maxY: number,
  visit: (seg: ContourSegment, idx: number) => void
): void {
  const index = segmentIndex(segments);
  const { cell, cols, rows, cells, seen } = index;
  const indexMaxX = index.minX + cols * cell;
  const indexMaxY = index.minY + rows * cell;
  if (maxX < index.minX || minX > indexMaxX || maxY < index.minY || minY > indexMaxY) return;
  index.stamp++;
  const stamp = index.stamp;
  const c0 = Math.max(0, Math.min(cols - 1, Math.floor((minX - index.minX) / cell)));
  const c1 = Math.max(0, Math.min(cols - 1, Math.floor((maxX - index.minX) / cell)));
  const r0 = Math.max(0, Math.min(rows - 1, Math.floor((minY - index.minY) / cell)));
  const r1 = Math.max(0, Math.min(rows - 1, Math.floor((maxY - index.minY) / cell)));
  for (let r = r0; r <= r1; r++) {
    for (let c = c0; c <= c1; c++) {
      const list = cells[r * cols + c]!;
      for (let n = 0; n < list.length; n++) {
        const k = list[n]!;
        if (seen[k] === stamp) continue;
        seen[k] = stamp;
        visit(segments[k]!, k);
      }
    }
  }
}

function segmentIntersectionPoint(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  cx: number,
  cy: number,
  dx: number,
  dy: number
): { x: number; y: number } | null {
  const sx = bx - ax;
  const sy = by - ay;
  const rx = dx - cx;
  const ry = dy - cy;
  const denom = sx * ry - sy * rx;
  if (Math.abs(denom) < 1e-12) return null;
  const t = ((cx - ax) * ry - (cy - ay) * rx) / denom;
  const u = ((cx - ax) * sy - (cy - ay) * sx) / denom;
  if (t <= 1e-9 || t >= 1 - 1e-9) return null;
  if (u <= 1e-9 || u >= 1 - 1e-9) return null;
  return { x: ax + t * sx, y: ay + t * sy };
}

/** 측정점→다른 등고 최근접점 선이 가장 가까운 등고선을 홀수 번 넘으면 건너편 */
function crossesNearestOddTimes(
  px: number,
  py: number,
  qx: number,
  qy: number,
  nearestElev: number,
  segments: ContourSegment[]
): boolean {
  const hits = new Set<string>();
  visitSegmentsInBox(
    segments,
    Math.min(px, qx),
    Math.min(py, qy),
    Math.max(px, qx),
    Math.max(py, qy),
    (s) => {
      if (Math.abs(s.elevation - nearestElev) > 0.05) return;
      const hit = segmentIntersectionPoint(px, py, qx, qy, s.x1, s.y1, s.x2, s.y2);
      if (!hit) return;
      hits.add(`${Math.round(hit.x * 100)},${Math.round(hit.y * 100)}`);
    }
  );
  return hits.size % 2 === 1;
}

/**
 * 높이(cont)별 최근접 등고선 후보.
 * 방향선 첫 교차 거리는 가까운 등고에 가려 실제보다 멀어질 수 있어,
 * 보간에는 점↔선 최근접 거리를 쓴다.
 */
export function nearestContourCandidates(
  px: number,
  py: number,
  segments: ContourSegment[],
  radiusM: number
): ElevCandidate[] {
  type Hit = { elevation: number; distanceM: number; x: number; y: number };
  const byElevation = new Map<number, Hit>();
  if (!segments.length) return [];
  visitSegmentsInBox(segments, px - radiusM, py - radiusM, px + radiusM, py + radiusM, (s) => {
    if (bboxDistanceM(px, py, s.minX, s.minY, s.maxX, s.maxY) > radiusM) return;
    const hit = closestPointOnSegment(px, py, s.x1, s.y1, s.x2, s.y2);
    if (hit.distanceM > radiusM) return;
    const prev = byElevation.get(s.elevation);
    if (prev && prev.distanceM <= hit.distanceM) return;
    byElevation.set(s.elevation, {
      elevation: s.elevation,
      distanceM: hit.distanceM,
      x: hit.x,
      y: hit.y,
    });
  });
  if (!byElevation.size) return [];

  const hits = [...byElevation.values()].sort((a, b) => a.distanceM - b.distanceM);
  const nearest = hits[0]!;

  return hits.map((h) => ({
    elevation: h.elevation,
    distanceM: h.distanceM,
    beyondNearest:
      Math.abs(h.elevation - nearest.elevation) <= 0.05
        ? false
        : crossesNearestOddTimes(px, py, h.x, h.y, nearest.elevation, segments),
  }));
}
