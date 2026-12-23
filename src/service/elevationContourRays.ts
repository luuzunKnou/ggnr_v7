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
