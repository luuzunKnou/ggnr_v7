/**
 * 침수 시뮬레이션 3D 표시(참고용).
 *
 * 배수분구 경계를 지면·메시에 드리우고, 초과 체적만큼 가장 낮은 칸부터 연결된 저지대를
 * 채워(우선순위 채움) 수위를 구한 뒤 반투명 수면으로 그린다. 물 흐름 경로는 반영하지 않는다.
 */

type CesiumLike = typeof import('cesium');
type Viewer = import('cesium').Viewer;

const PREFIX = 'ggnr-flood-';
const GRID_MAX = 72;
const CELL_MIN_M = 4;
export const FLOOD_WATER_COLOR = '#2563eb';
export const FLOOD_BOUNDARY_COLOR = '#0ea5e9';

export type FloodFillResult = {
  /** 예상 수위(타원체 높이 m) */
  levelM: number;
  /** 최저 지점 대비 최대 수심 m */
  maxDepthM: number;
  floodedAreaM2: number;
  cellM: number;
};

const waterByViewer = new WeakMap<Viewer, import('cesium').Primitive>();

type WaterLevelGridCache = {
  west: number;
  south: number;
  east: number;
  north: number;
  nx: number;
  ny: number;
  dx: number;
  dy: number;
  cellArea: number;
  cellM: number;
  /** 지형 고도. Infinity = 무효 */
  h: Float64Array;
  minGround: number;
  /** DEM 격자에서 샘플했는지 (장면 메시 샘플과 구분) */
  fromDem: boolean;
  /** 하천 중심선 [lon,lat] — 연결 채움 시드 */
  centerline: [number, number][] | null;
};

const waterGridByViewer = new WeakMap<Viewer, WaterLevelGridCache>();

function nextFrame() {
  return new Promise<void>((r) => requestAnimationFrame(() => r()));
}

function pointInRing(x: number, y: number, ring: [number, number][]) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i]!;
    const [xj, yj] = ring[j]!;
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

function removeWater(viewer: Viewer) {
  const prim = waterByViewer.get(viewer);
  if (prim) {
    try {
      viewer.scene.primitives.remove(prim);
    } catch {
      /* noop */
    }
    waterByViewer.delete(viewer);
  }
}

export function clearFloodGraphics(viewer: Viewer | null | undefined) {
  if (!viewer || viewer.isDestroyed?.()) return;
  removeWater(viewer);
  const ids: string[] = [];
  for (const e of viewer.entities.values) {
    if (String(e.id).startsWith(PREFIX)) ids.push(String(e.id));
  }
  for (const id of ids) viewer.entities.removeById(id);
  viewer.scene.requestRender();
}

/** 하천 수위용 지형 격자 캐시 제거 (DEM 전환 시) */
export function clearWaterLevelGridCache(viewer: Viewer | null | undefined) {
  if (!viewer || viewer.isDestroyed?.()) return;
  waterGridByViewer.delete(viewer);
}

/** 격자 인덱스 Bresenham */
function lineCells(i0: number, j0: number, i1: number, j1: number): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  let x0 = Math.round(i0);
  let y0 = Math.round(j0);
  const x1 = Math.round(i1);
  const y1 = Math.round(j1);
  const dx = Math.abs(x1 - x0);
  const dy = Math.abs(y1 - y0);
  const sx = x0 < x1 ? 1 : -1;
  const sy = y0 < y1 ? 1 : -1;
  let err = dx - dy;
  for (;;) {
    out.push([x0, y0]);
    if (x0 === x1 && y0 === y1) break;
    const e2 = 2 * err;
    if (e2 > -dy) {
      err -= dy;
      x0 += sx;
    }
    if (e2 < dx) {
      err += dx;
      y0 += sy;
    }
  }
  return out;
}

/** 점–선분 최단거리(m). lon/lat → 로컬 m */
function distPointToSegM(
  lon: number,
  lat: number,
  a: [number, number],
  b: [number, number],
  mPerDegX: number,
  mPerDegY: number
): number {
  const ax = (a[0] - lon) * mPerDegX;
  const ay = (a[1] - lat) * mPerDegY;
  const bx = (b[0] - lon) * mPerDegX;
  const by = (b[1] - lat) * mPerDegY;
  const abx = bx - ax;
  const aby = by - ay;
  // 벡터 A→P = -A (원점을 P에 둠), A→B = (bx-ax,...)
  // P 기준: A=(ax,ay)는 A-P, 거리 |proj|
  const apx = -ax;
  const apy = -ay;
  const abLen2 = abx * abx + aby * aby;
  if (abLen2 < 1e-6) return Math.hypot(ax, ay);
  let t = (apx * abx + apy * aby) / abLen2;
  t = Math.max(0, Math.min(1, t));
  const qx = ax + t * abx;
  const qy = ay + t * aby;
  return Math.hypot(qx, qy);
}

function minDistToCenterlineM(
  lon: number,
  lat: number,
  centerline: [number, number][],
  mPerDegX: number,
  mPerDegY: number
): number {
  let best = Infinity;
  for (let s = 0; s < centerline.length - 1; s++) {
    const d = distPointToSegM(lon, lat, centerline[s]!, centerline[s + 1]!, mPerDegX, mPerDegY);
    if (d < best) best = d;
  }
  return best;
}

/** 수위에 따른 하천 반폭(m). 얕으면 선 따라 좁게, 깊어지면 서서히 넓어짐 */
function channelHalfWidthM(levelM: number, bedM: number): number {
  const depth = Math.max(0, levelM - bedM);
  return Math.min(55, 8 + depth * 1.6);
}

/**
 * 중심선 시드 + 하천 폭 안에서만, 수위 미만·연결 칸 채움.
 * (폭 제한 없으면 평지 논밭이 DEM상 이어져 통째로 참)
 */
function markConnectedFlood(
  cache: WaterLevelGridCache,
  levelM: number
): { flooded: Uint8Array; floodedCount: number; minFloodZ: number } | null {
  const { west, south, nx, ny, dx, dy, h, centerline } = cache;
  if (!centerline || centerline.length < 2) return null;

  const midLat = ((south + (south + ny * dy)) / 2) * (Math.PI / 180);
  const mPerDegX = 111320 * Math.cos(midLat);
  const mPerDegY = 111320;

  const toIJ = (lon: number, lat: number): [number, number] | null => {
    const i = Math.floor((lon - west) / dx);
    const j = Math.floor((lat - south) / dy);
    if (i < 0 || j < 0 || i >= nx || j >= ny) return null;
    return [i, j];
  };

  const seedIdx = new Set<number>();
  for (let s = 0; s < centerline.length - 1; s++) {
    const a = centerline[s]!;
    const b = centerline[s + 1]!;
    const ia = toIJ(a[0], a[1]);
    const ib = toIJ(b[0], b[1]);
    if (!ia || !ib) continue;
    for (const [i, j] of lineCells(ia[0], ia[1], ib[0], ib[1])) {
      if (i < 0 || j < 0 || i >= nx || j >= ny) continue;
      seedIdx.add(j * nx + i);
    }
  }
  for (const [lon, lat] of centerline) {
    const ij = toIJ(lon, lat);
    if (ij) seedIdx.add(ij[1] * nx + ij[0]);
  }
  if (!seedIdx.size) return null;

  let bedM = Infinity;
  for (const idx of seedIdx) {
    const z = h[idx]!;
    if (Number.isFinite(z) && z !== Infinity && z < bedM) bedM = z;
  }
  if (!Number.isFinite(bedM)) {
    // 시드가 모두 무효면 주변 탐색
    for (const idx of seedIdx) {
      const i0 = idx % nx;
      const j0 = Math.floor(idx / nx);
      for (let dj = -3; dj <= 3; dj++) {
        for (let di = -3; di <= 3; di++) {
          const i = i0 + di;
          const j = j0 + dj;
          if (i < 0 || j < 0 || i >= nx || j >= ny) continue;
          const z = h[j * nx + i]!;
          if (Number.isFinite(z) && z !== Infinity && z < bedM) bedM = z;
        }
      }
    }
  }
  if (!Number.isFinite(bedM)) return null;

  const halfW = channelHalfWidthM(levelM, bedM);
  const inChannel = new Uint8Array(nx * ny);
  for (let j = 0; j < ny; j++) {
    const lat = south + (j + 0.5) * dy;
    for (let i = 0; i < nx; i++) {
      const lon = west + (i + 0.5) * dx;
      const d = minDistToCenterlineM(lon, lat, centerline, mPerDegX, mPerDegY);
      if (d <= halfW) inChannel[j * nx + i] = 1;
    }
  }

  const canEnter = (k: number) => {
    if (!inChannel[k]) return false;
    const z = h[k]!;
    return Number.isFinite(z) && z !== Infinity && z < levelM;
  };

  const flooded = new Uint8Array(nx * ny);
  let floodedCount = 0;
  let minFloodZ = Infinity;
  const q: number[] = [];

  const pushSeed = (k: number) => {
    if (flooded[k] || !canEnter(k)) return;
    flooded[k] = 1;
    floodedCount++;
    const z = h[k]!;
    if (z < minFloodZ) minFloodZ = z;
    q.push(k);
  };

  for (const idx of seedIdx) pushSeed(idx);
  if (!q.length) {
    for (const idx of seedIdx) {
      const i0 = idx % nx;
      const j0 = Math.floor(idx / nx);
      for (let dj = -2; dj <= 2; dj++) {
        for (let di = -2; di <= 2; di++) {
          const i = i0 + di;
          const j = j0 + dj;
          if (i < 0 || j < 0 || i >= nx || j >= ny) continue;
          pushSeed(j * nx + i);
        }
      }
    }
  }
  if (!q.length) return { flooded, floodedCount: 0, minFloodZ: bedM };

  const dirs = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ] as const;
  let head = 0;
  while (head < q.length) {
    const cur = q[head++]!;
    const ci = cur % nx;
    const cj = Math.floor(cur / nx);
    for (const [di, dj] of dirs) {
      const i = ci + di;
      const j = cj + dj;
      if (i < 0 || j < 0 || i >= nx || j >= ny) continue;
      const k = j * nx + i;
      if (flooded[k] || !canEnter(k)) continue;
      flooded[k] = 1;
      floodedCount++;
      const z = h[k]!;
      if (z < minFloodZ) minFloodZ = z;
      q.push(k);
    }
  }
  return { flooded, floodedCount, minFloodZ };
}

function paintWaterFromGrid(
  Cesium: CesiumLike,
  viewer: Viewer,
  cache: WaterLevelGridCache,
  levelM: number
): FloodFillResult | null {
  removeWater(viewer);
  const { west, south, nx, ny, dx, dy, cellArea, cellM, minGround } = cache;
  if (!Number.isFinite(levelM) || !Number.isFinite(minGround)) return null;

  const connected = markConnectedFlood(cache, levelM);
  if (!connected) {
    viewer.scene.requestRender();
    return null;
  }
  const { flooded, floodedCount, minFloodZ } = connected;
  if (!floodedCount) {
    viewer.scene.requestRender();
    return null;
  }

  const instances: import('cesium').GeometryInstance[] = [];
  const color = Cesium.ColorGeometryInstanceAttribute.fromColor(
    Cesium.Color.fromCssColorString(FLOOD_WATER_COLOR).withAlpha(0.55)
  );
  for (let j = 0; j < ny; j++) {
    let i = 0;
    while (i < nx) {
      if (!flooded[j * nx + i]) {
        i++;
        continue;
      }
      const i0 = i;
      while (i < nx && flooded[j * nx + i]) i++;
      instances.push(
        new Cesium.GeometryInstance({
          geometry: new Cesium.RectangleGeometry({
            rectangle: Cesium.Rectangle.fromDegrees(
              west + i0 * dx,
              south + j * dy,
              west + i * dx,
              south + (j + 1) * dy
            ),
            height: levelM,
            vertexFormat: Cesium.PerInstanceColorAppearance.VERTEX_FORMAT,
          }),
          attributes: { color },
        })
      );
    }
  }
  if (instances.length) {
    const prim = viewer.scene.primitives.add(
      new Cesium.Primitive({
        geometryInstances: instances,
        appearance: new Cesium.PerInstanceColorAppearance({ translucent: true, flat: true }),
        asynchronous: false,
      })
    ) as import('cesium').Primitive;
    waterByViewer.set(viewer, prim);
  }
  viewer.scene.requestRender();
  const depthBase = Number.isFinite(minFloodZ) ? minFloodZ : minGround;
  return {
    levelM,
    maxDepthM: Math.max(0, levelM - depthBase),
    floodedAreaM2: floodedCount * cellArea,
    cellM,
  };
}

/** 배수분구 경계 표시 후 경계로 카메라 이동 */
export function showFloodDistrict(
  Cesium: CesiumLike,
  viewer: Viewer,
  rings: [number, number][][]
) {
  clearFloodGraphics(viewer);
  const color = Cesium.Color.fromCssColorString(FLOOD_BOUNDARY_COLOR);
  rings.forEach((ring, i) => {
    const flat = ring.flatMap(([x, y]) => [x, y]);
    viewer.entities.add({
      id: `${PREFIX}boundary-${i}`,
      polyline: {
        positions: Cesium.Cartesian3.fromDegreesArray([...flat, ring[0]![0], ring[0]![1]]),
        width: 4,
        clampToGround: true,
        classificationType: Cesium.ClassificationType.BOTH,
        material: color,
      },
    });
    viewer.entities.add({
      id: `${PREFIX}fill-${i}`,
      polygon: {
        hierarchy: Cesium.Cartesian3.fromDegreesArray(flat),
        material: color.withAlpha(0.08),
        classificationType: Cesium.ClassificationType.BOTH,
      },
    });
  });
  const all = rings.flat();
  if (all.length) {
    const xs = all.map((p) => p[0]);
    const ys = all.map((p) => p[1]);
    viewer.camera.flyTo({
      destination: Cesium.Rectangle.fromDegrees(
        Math.min(...xs),
        Math.min(...ys),
        Math.max(...xs),
        Math.max(...ys)
      ),
      orientation: { heading: 0, pitch: Cesium.Math.toRadians(-60), roll: 0 },
      duration: 1.2,
    });
  }
  viewer.scene.requestRender();
}

/** 최소 힙 (높이 기준) */
class MinHeap {
  private idx: number[] = [];
  constructor(private key: Float64Array) {}
  get size() {
    return this.idx.length;
  }
  push(i: number) {
    const a = this.idx;
    a.push(i);
    let c = a.length - 1;
    while (c > 0) {
      const p = (c - 1) >> 1;
      if (this.key[a[p]!]! <= this.key[a[c]!]!) break;
      [a[p], a[c]] = [a[c]!, a[p]!];
      c = p;
    }
  }
  pop() {
    const a = this.idx;
    const top = a[0]!;
    const last = a.pop()!;
    if (a.length) {
      a[0] = last;
      let c = 0;
      for (;;) {
        const l = c * 2 + 1;
        const r = l + 1;
        let m = c;
        if (l < a.length && this.key[a[l]!]! < this.key[a[m]!]!) m = l;
        if (r < a.length && this.key[a[r]!]! < this.key[a[m]!]!) m = r;
        if (m === c) break;
        [a[m], a[c]] = [a[c]!, a[m]!];
        c = m;
      }
    }
    return top;
  }
}

export async function runFloodFill(
  Cesium: CesiumLike,
  viewer: Viewer,
  opts: {
    rings: [number, number][][];
    volumeM3: number;
    onProgress?: (ratio: number) => void;
  }
): Promise<FloodFillResult | null> {
  removeWater(viewer);
  const all = opts.rings.flat();
  if (!all.length || !(opts.volumeM3 > 0)) return null;

  const scene = viewer.scene;
  const minX = Math.min(...all.map((p) => p[0]));
  const maxX = Math.max(...all.map((p) => p[0]));
  const minY = Math.min(...all.map((p) => p[1]));
  const maxY = Math.max(...all.map((p) => p[1]));
  const midLat = Cesium.Math.toRadians((minY + maxY) / 2);
  const mPerDegX = 111320 * Math.cos(midLat);
  const mPerDegY = 111320;
  const widthM = (maxX - minX) * mPerDegX;
  const heightM = (maxY - minY) * mPerDegY;
  const cellM = Math.max(CELL_MIN_M, Math.max(widthM, heightM) / GRID_MAX);
  const nx = Math.max(2, Math.ceil(widthM / cellM));
  const ny = Math.max(2, Math.ceil(heightM / cellM));
  const dx = (maxX - minX) / nx;
  const dy = (maxY - minY) / ny;
  const cellArea = (dx * mPerDegX) * (dy * mPerDegY);

  const inside = new Uint8Array(nx * ny);
  const h = new Float64Array(nx * ny).fill(Infinity);
  const canSample =
    typeof scene.sampleHeight === 'function' &&
    (scene as { sampleHeightSupported?: boolean }).sampleHeightSupported !== false;

  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      const x = minX + (i + 0.5) * dx;
      const y = minY + (j + 0.5) * dy;
      if (!opts.rings.some((r) => pointInRing(x, y, r))) continue;
      const carto = Cesium.Cartographic.fromDegrees(x, y);
      let z: number | undefined;
      if (canSample) {
        try {
          z = scene.sampleHeight(carto);
        } catch {
          z = undefined;
        }
      }
      if (z == null || !Number.isFinite(z)) z = scene.globe.getHeight(carto);
      if (z == null || !Number.isFinite(z)) continue;
      inside[j * nx + i] = 1;
      h[j * nx + i] = z;
    }
    opts.onProgress?.(((j + 1) / ny) * 0.9);
    if (j % 6 === 5) await nextFrame();
  }

  let start = -1;
  for (let k = 0; k < h.length; k++) {
    if (inside[k] && (start < 0 || h[k]! < h[start]!)) start = k;
  }
  if (start < 0) return null;

  // 최저점부터 연결된 칸을 낮은 순으로 편입하며 체적이 찰 때까지 수위를 올린다
  const visited = new Uint8Array(nx * ny);
  const region: number[] = [];
  const heap = new MinHeap(h);
  heap.push(start);
  visited[start] = 1;
  let level = h[start]!;
  let vol = 0;
  const V = opts.volumeM3;
  let done = false;
  while (heap.size) {
    const c = heap.pop();
    const hc = h[c]!;
    if (hc > level && region.length) {
      const need = (hc - level) * region.length * cellArea;
      if (vol + need >= V) {
        level += (V - vol) / (region.length * cellArea);
        done = true;
        break;
      }
      vol += need;
      level = hc;
    } else if (hc < level) {
      vol += (level - hc) * cellArea;
      if (vol >= V) {
        region.push(c);
        done = true;
        break;
      }
    }
    region.push(c);
    const ci = c % nx;
    const cj = (c - ci) / nx;
    const nbs = [
      ci > 0 ? c - 1 : -1,
      ci < nx - 1 ? c + 1 : -1,
      cj > 0 ? c - nx : -1,
      cj < ny - 1 ? c + nx : -1,
    ];
    for (const nb of nbs) {
      if (nb < 0 || visited[nb] || !inside[nb]) continue;
      visited[nb] = 1;
      heap.push(nb);
    }
  }
  if (!done && region.length) level += (V - vol) / (region.length * cellArea);

  const flooded = new Uint8Array(nx * ny);
  let floodedCount = 0;
  for (const c of region) {
    if (h[c]! < level) {
      flooded[c] = 1;
      floodedCount++;
    }
  }

  // 행마다 연속 칸을 하나의 사각형으로 묶어 수면 표시
  const instances: import('cesium').GeometryInstance[] = [];
  const color = Cesium.ColorGeometryInstanceAttribute.fromColor(
    Cesium.Color.fromCssColorString(FLOOD_WATER_COLOR).withAlpha(0.55)
  );
  for (let j = 0; j < ny; j++) {
    let i = 0;
    while (i < nx) {
      if (!flooded[j * nx + i]) {
        i++;
        continue;
      }
      const i0 = i;
      while (i < nx && flooded[j * nx + i]) i++;
      instances.push(
        new Cesium.GeometryInstance({
          geometry: new Cesium.RectangleGeometry({
            rectangle: Cesium.Rectangle.fromDegrees(
              minX + i0 * dx,
              minY + j * dy,
              minX + i * dx,
              minY + (j + 1) * dy
            ),
            height: level,
            vertexFormat: Cesium.PerInstanceColorAppearance.VERTEX_FORMAT,
          }),
          attributes: { color },
        })
      );
    }
  }
  if (instances.length) {
    const prim = scene.primitives.add(
      new Cesium.Primitive({
        geometryInstances: instances,
        appearance: new Cesium.PerInstanceColorAppearance({ translucent: true, flat: true }),
      })
    ) as import('cesium').Primitive;
    waterByViewer.set(viewer, prim);
  }
  opts.onProgress?.(1);
  scene.requestRender();

  return {
    levelM: level,
    maxDepthM: Math.max(0, level - h[start]!),
    floodedAreaM2: floodedCount * cellArea,
    cellM,
  };
}

function boundsKey(west: number, south: number, east: number, north: number) {
  return `${west.toFixed(6)},${south.toFixed(6)},${east.toFixed(6)},${north.toFixed(6)}`;
}

export type WaterLevelDemSource = {
  data: Float32Array;
  west: number;
  south: number;
  east: number;
  north: number;
  width: number;
  height: number;
  xRes: number;
  yRes: number;
  nodata?: number | null;
};

function sampleWaterDemSource(src: WaterLevelDemSource, lon: number, lat: number): number {
  const nodata = src.nodata ?? null;
  const isNd = (v: number) =>
    !Number.isFinite(v) || (nodata != null && Math.abs(v - nodata) < 1e-3);
  const colF = (lon - src.west) / src.xRes;
  const rowF = (lat - src.north) / src.yRes;
  if (colF < 0 || rowF < 0 || colF > src.width - 1 || rowF > src.height - 1) {
    return Number.NaN;
  }
  const c0 = Math.floor(colF);
  const r0 = Math.floor(rowF);
  const c1 = Math.min(c0 + 1, src.width - 1);
  const r1 = Math.min(r0 + 1, src.height - 1);
  const tx = colF - c0;
  const ty = rowF - r0;
  const v00 = src.data[r0 * src.width + c0]!;
  const v10 = src.data[r0 * src.width + c1]!;
  const v01 = src.data[r1 * src.width + c0]!;
  const v11 = src.data[r1 * src.width + c1]!;
  if (isNd(v00) || isNd(v10) || isNd(v01) || isNd(v11)) return Number.NaN;
  const a = v00 * (1 - tx) + v10 * tx;
  const b = v01 * (1 - tx) + v11 * tx;
  return a * (1 - ty) + b * ty;
}

/**
 * 지정 수위(타원체 고도 m) 이하 DEM 칸을 반투명 수면으로 채운다.
 * demSource 가 있으면 장면(건물 메시)이 아니라 DEM 격자 고도만 사용한다.
 */
export async function runWaterLevelFill(
  Cesium: CesiumLike,
  viewer: Viewer,
  opts: {
    west: number;
    south: number;
    east: number;
    north: number;
    /** 수면 절대고도(m) */
    levelM: number;
    /** true 이면 격자 캐시를 버리고 다시 샘플 */
    forceResample?: boolean;
    /** 드론 DEM Float32 격자 (우선) */
    demSource?: WaterLevelDemSource | null;
    /** 하천 중심선 — 연결 채움 시드 (2점 이상) */
    centerline?: [number, number][] | null;
    onProgress?: (ratio: number) => void;
  }
): Promise<FloodFillResult | null> {
  const { west, south, east, north, levelM } = opts;
  if (
    ![west, south, east, north, levelM].every(Number.isFinite) ||
    east <= west ||
    north <= south
  ) {
    return null;
  }

  const centerline =
    opts.centerline && opts.centerline.length >= 2
      ? opts.centerline.map(([lon, lat]) => [lon, lat] as [number, number])
      : null;
  if (!centerline) {
    opts.onProgress?.(1);
    return null;
  }

  const existing = waterGridByViewer.get(viewer);
  const sameBounds =
    existing &&
    boundsKey(existing.west, existing.south, existing.east, existing.north) ===
      boundsKey(west, south, east, north);
  const wantDem = !!opts.demSource;
  const sameLine =
    existing?.centerline &&
    existing.centerline.length === centerline.length &&
    existing.centerline.every(
      (p, i) => p[0] === centerline[i]![0] && p[1] === centerline[i]![1]
    );

  // DEM 격자가 생겼는데 캐시가 장면 샘플이면 반드시 재샘플
  if (
    existing &&
    sameBounds &&
    sameLine &&
    !opts.forceResample &&
    existing.fromDem === wantDem
  ) {
    existing.centerline = centerline;
    opts.onProgress?.(1);
    return paintWaterFromGrid(Cesium, viewer, existing, levelM);
  }

  const midLat = Cesium.Math.toRadians((south + north) / 2);
  const mPerDegX = 111320 * Math.cos(midLat);
  const mPerDegY = 111320;
  const widthM = (east - west) * mPerDegX;
  const heightM = (north - south) * mPerDegY;
  // 장면 샘플 대신 DEM을 쓸 때는 더 촘촘히 (성기면 하천이 끊겨 보임)
  const targetDiv = opts.demSource ? 220 : GRID_MAX;
  const cellM = Math.max(opts.demSource ? 2 : CELL_MIN_M, Math.max(widthM, heightM) / targetDiv);
  const nx = Math.max(2, Math.min(280, Math.ceil(widthM / cellM)));
  const ny = Math.max(2, Math.min(280, Math.ceil(heightM / cellM)));
  const dx = (east - west) / nx;
  const dy = (north - south) / ny;
  const cellArea = dx * mPerDegX * (dy * mPerDegY);

  const h = new Float64Array(nx * ny).fill(Infinity);
  let minGround = Infinity;
  const dem = opts.demSource;
  const scene = viewer.scene;
  const canSample =
    !dem &&
    typeof scene.sampleHeight === 'function' &&
    (scene as { sampleHeightSupported?: boolean }).sampleHeightSupported !== false;

  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      const lon = west + (i + 0.5) * dx;
      const lat = south + (j + 0.5) * dy;
      let z: number | undefined;
      if (dem) {
        const s = sampleWaterDemSource(dem, lon, lat);
        z = Number.isFinite(s) ? s : undefined;
      } else {
        const carto = Cesium.Cartographic.fromDegrees(lon, lat);
        if (canSample) {
          try {
            // objectsToExclude 로 3D 타일·엔티티 제외 시도 (지형만)
            z = scene.sampleHeight(carto, []);
          } catch {
            z = undefined;
          }
        }
        if (z == null || !Number.isFinite(z)) z = scene.globe.getHeight(carto) ?? undefined;
      }
      if (z == null || !Number.isFinite(z)) continue;
      const idx = j * nx + i;
      h[idx] = z;
      if (z < minGround) minGround = z;
    }
    opts.onProgress?.(((j + 1) / ny) * 0.95);
    if (j % 8 === 7) await nextFrame();
  }

  if (!Number.isFinite(minGround)) {
    opts.onProgress?.(1);
    return null;
  }

  const cache: WaterLevelGridCache = {
    west,
    south,
    east,
    north,
    nx,
    ny,
    dx,
    dy,
    cellArea,
    cellM,
    h,
    minGround,
    fromDem: wantDem,
    centerline,
  };
  waterGridByViewer.set(viewer, cache);
  opts.onProgress?.(1);
  return paintWaterFromGrid(Cesium, viewer, cache, levelM);
}

/** 캐시된 지형 격자로 수위만 즉시 갱신 (슬라이더용) */
export function updateWaterLevelFill(
  Cesium: CesiumLike,
  viewer: Viewer,
  levelM: number
): FloodFillResult | null {
  const cache = waterGridByViewer.get(viewer);
  if (!cache || !Number.isFinite(levelM)) return null;
  return paintWaterFromGrid(Cesium, viewer, cache, levelM);
}
