/**
 * 통풍지표 분석(진단·참고용).
 *
 * 정면면적지수(λf): 칸마다 풍향 쪽에서 본 건물 투영 면적 ÷ 칸 면적.
 * 최소 저항 경로: λf를 통과 비용으로 풍상→풍하 누적 비용이 가장 낮은 경로를 바람길 후보로 본다.
 * 참고: Wong et al. (2010) Building and Environment — 홍콩 도시 통풍 통로 지정 방법.
 */

type CesiumLike = typeof import('cesium');
type Viewer = import('cesium').Viewer;
type Cartographic = import('cesium').Cartographic;

const PREFIX = 'ggnr-windfai-';
const BUILDING_MIN_M = 2.5;
const PATH_MAX_MEAN_LF = 0.3;
const MAX_PATHS = 3;

/** λf 색 구간 (낮을수록 통풍 원활) */
export const WIND_LF_STOPS: [number, string][] = [
  [0, '#22c55e'],
  [0.2, '#eab308'],
  [0.35, '#f97316'],
  [0.5, '#dc2626'],
];
export const WIND_PATH_COLOR = '#06b6d4';

export type WindFrontalResult = {
  kind: 'frontal';
  headingDeg: number;
  rangeM: number;
  cellM: number;
  cellCount: number;
  /** 칸 평균 정면면적지수 */
  meanLambdaF: number;
  /** λf < 0.2 칸 비율 */
  goodRatio: number;
  /** λf ≥ 0.35 칸 비율 */
  poorRatio: number;
  /** 건물 평면 피복률 0~1 */
  buildingCoverage: number;
  pathCount: number;
  pathMeanLambdaF: number[];
  /** 가장 상세한 타일 기준 샘플 여부 */
  mostDetailed: boolean;
  grade: '양호' | '보통' | '불량';
};

type FrontalGraphics = {
  ground?: import('cesium').GroundPrimitive;
  points?: import('cesium').PointPrimitiveCollection;
  raf?: number;
};

const graphicsByViewer = new WeakMap<Viewer, FrontalGraphics>();

function lfColor(Cesium: CesiumLike, lf: number, alpha: number) {
  const stops = WIND_LF_STOPS;
  if (lf <= stops[0]![0]) return Cesium.Color.fromCssColorString(stops[0]![1]).withAlpha(alpha);
  for (let k = 1; k < stops.length; k++) {
    const [v1, c1] = stops[k]!;
    const [v0, c0] = stops[k - 1]!;
    if (lf <= v1) {
      return Cesium.Color.lerp(
        Cesium.Color.fromCssColorString(c0),
        Cesium.Color.fromCssColorString(c1),
        (lf - v0) / (v1 - v0),
        new Cesium.Color()
      ).withAlpha(alpha);
    }
  }
  return Cesium.Color.fromCssColorString(stops[stops.length - 1]![1]).withAlpha(alpha);
}

function nextFrame() {
  return new Promise<void>((r) => requestAnimationFrame(() => r()));
}

function percentile(values: number[], p: number) {
  if (!values.length) return NaN;
  const s = values.slice().sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.max(0, Math.floor(p * (s.length - 1))))]!;
}

function chaikin(pts: [number, number][], iterations: number) {
  let out = pts;
  for (let it = 0; it < iterations; it++) {
    if (out.length < 3) return out;
    const next: [number, number][] = [out[0]!];
    for (let k = 0; k < out.length - 1; k++) {
      const [x0, y0] = out[k]!;
      const [x1, y1] = out[k + 1]!;
      next.push([x0 * 0.75 + x1 * 0.25, y0 * 0.75 + y1 * 0.25]);
      next.push([x0 * 0.25 + x1 * 0.75, y0 * 0.25 + y1 * 0.75]);
    }
    next.push(out[out.length - 1]!);
    out = next;
  }
  return out;
}

export function clearWindFrontalGraphics(viewer: Viewer | null | undefined) {
  if (!viewer || viewer.isDestroyed?.()) return;
  const g = graphicsByViewer.get(viewer);
  if (g) {
    if (g.raf != null) cancelAnimationFrame(g.raf);
    try {
      if (g.ground) viewer.scene.groundPrimitives.remove(g.ground);
    } catch {
      /* noop */
    }
    try {
      if (g.points) viewer.scene.primitives.remove(g.points);
    } catch {
      /* noop */
    }
    graphicsByViewer.delete(viewer);
  }
  const ids: string[] = [];
  for (const e of viewer.entities.values) {
    if (String(e.id).startsWith(PREFIX)) ids.push(String(e.id));
  }
  for (const id of ids) viewer.entities.removeById(id);
  try {
    viewer.scene.requestRender();
  } catch {
    /* noop */
  }
}

async function sampleSurface(
  Cesium: CesiumLike,
  viewer: Viewer,
  cartos: Cartographic[],
  onProgress: (r: number) => void
): Promise<{ heights: Float64Array; mostDetailed: boolean }> {
  const scene = viewer.scene;
  const heights = new Float64Array(cartos.length).fill(NaN);
  const supported = (scene as { sampleHeightSupported?: boolean }).sampleHeightSupported !== false;
  if (!supported) return { heights, mostDetailed: false };

  const BATCH = 1500;
  let mostDetailed = typeof scene.sampleHeightMostDetailed === 'function';
  for (let start = 0; start < cartos.length; start += BATCH) {
    const batch = cartos.slice(start, start + BATCH).map((c) => Cesium.Cartographic.clone(c));
    if (mostDetailed) {
      try {
        const out = await scene.sampleHeightMostDetailed(batch);
        out.forEach((c, k) => {
          if (c && c.height != null && Number.isFinite(c.height)) heights[start + k] = c.height;
        });
      } catch {
        mostDetailed = false;
      }
    }
    if (!mostDetailed) {
      batch.forEach((c, k) => {
        try {
          const h = scene.sampleHeight(c);
          if (h != null && Number.isFinite(h)) heights[start + k] = h;
        } catch {
          /* noop */
        }
      });
      await nextFrame();
    }
    onProgress(Math.min(1, (start + BATCH) / cartos.length));
  }
  return { heights, mostDetailed };
}

async function sampleTerrain(Cesium: CesiumLike, viewer: Viewer, cartos: Cartographic[]) {
  const out = new Float64Array(cartos.length).fill(0);
  const provider = viewer.terrainProvider;
  if (!provider || provider instanceof Cesium.EllipsoidTerrainProvider) return out;
  try {
    const clones = cartos.map((c) => Cesium.Cartographic.clone(c));
    const res = await Cesium.sampleTerrainMostDetailed(provider, clones);
    res.forEach((c, k) => {
      if (c && Number.isFinite(c.height)) out[k] = c.height;
    });
  } catch {
    cartos.forEach((c, k) => {
      const h = viewer.scene.globe.getHeight(c);
      if (h != null && Number.isFinite(h)) out[k] = h;
    });
  }
  return out;
}

export async function runWindFrontalAnalysis(
  Cesium: CesiumLike,
  viewer: Viewer,
  opts: {
    origin: { lon: number; lat: number; height: number };
    headingDeg: number;
    rangeM?: number;
    onProgress?: (ratio: number) => void;
  }
): Promise<WindFrontalResult> {
  clearWindFrontalGraphics(viewer);

  const scene = viewer.scene;
  const rangeM = opts.rangeM ?? 400;
  const half = rangeM / 2;
  const M = Math.max(4, Math.round(rangeM / Math.max(25, Math.min(50, rangeM / 12))));
  const cellM = rangeM / M;
  const s = Math.max(2.5, rangeM / 200);
  const F = Math.floor(rangeM / s) + 1;

  const az = Cesium.Math.toRadians(opts.headingDeg);
  const wE = Math.sin(az);
  const wN = Math.cos(az);
  const cE = Math.cos(az);
  const cN = -Math.sin(az);
  const mPerDegLat = 111320;
  const mPerDegLon = 111320 * Math.max(Math.cos(Cesium.Math.toRadians(opts.origin.lat)), 0.2);
  const toLonLat = (u: number, v: number) => ({
    lon: opts.origin.lon + (u * wE + v * cE) / mPerDegLon,
    lat: opts.origin.lat + (u * wN + v * cN) / mPerDegLat,
  });

  // 1) 촘촘한 표면·지형 높이 샘플 (u: 풍하, v: 풍하 기준 오른쪽)
  const cartos: Cartographic[] = [];
  for (let i = 0; i < F; i++) {
    for (let j = 0; j < F; j++) {
      const ll = toLonLat(-half + i * s, -half + j * s);
      cartos.push(Cesium.Cartographic.fromDegrees(ll.lon, ll.lat));
    }
  }
  const { heights: surf, mostDetailed } = await sampleSurface(Cesium, viewer, cartos, (r) =>
    opts.onProgress?.(r * 0.75)
  );
  const terrain = await sampleTerrain(Cesium, viewer, cartos);
  opts.onProgress?.(0.85);

  const cellOf = (fi: number) => Math.min(M - 1, Math.floor((fi * s) / cellM));

  // 2) 칸별 지면 보정: (표면 − 지형) 하위 10% → 메시 오프셋·지형 불일치 흡수
  const resid: number[][] = Array.from({ length: M * M }, () => []);
  for (let i = 0; i < F; i++) {
    for (let j = 0; j < F; j++) {
      const k = i * F + j;
      if (!Number.isFinite(surf[k]!)) continue;
      resid[cellOf(i) * M + cellOf(j)]!.push(surf[k]! - terrain[k]!);
    }
  }
  const offset = new Float64Array(M * M).fill(NaN);
  for (let ci = 0; ci < M; ci++) {
    for (let cj = 0; cj < M; cj++) {
      const pool: number[] = [];
      for (let di = -1; di <= 1; di++) {
        for (let dj = -1; dj <= 1; dj++) {
          const a = ci + di;
          const b = cj + dj;
          if (a < 0 || b < 0 || a >= M || b >= M) continue;
          pool.push(...resid[a * M + b]!);
        }
      }
      offset[ci * M + cj] = percentile(pool, 0.1);
    }
  }

  // 3) 칸별 λf·피복률
  const lf = new Float64Array(M * M).fill(NaN);
  const coverage = new Float64Array(M * M).fill(0);
  const groundAbs = new Float64Array(M * M).fill(0);
  const colMax = new Float64Array(M * F);
  const cellSamples = new Uint32Array(M * M);
  const cellBuilding = new Uint32Array(M * M);
  const cellGroundSum = new Float64Array(M * M);
  for (let i = 0; i < F; i++) {
    const ci = cellOf(i);
    for (let j = 0; j < F; j++) {
      const k = i * F + j;
      const cj = cellOf(j);
      const c = ci * M + cj;
      const off = offset[c]!;
      if (!Number.isFinite(off)) continue;
      const g = terrain[k]! + off;
      cellGroundSum[c] += g;
      cellSamples[c]++;
      if (!Number.isFinite(surf[k]!)) continue;
      const hag = surf[k]! - g;
      if (hag > BUILDING_MIN_M) {
        cellBuilding[c]++;
        const ck = ci * F + j;
        if (hag > colMax[ck]!) colMax[ck] = hag;
      }
    }
  }
  for (let ci = 0; ci < M; ci++) {
    const frontal = new Float64Array(M);
    for (let j = 0; j < F; j++) frontal[cellOf(j)] += colMax[ci * F + j]! * s;
    for (let cj = 0; cj < M; cj++) {
      const c = ci * M + cj;
      if (!cellSamples[c]) continue;
      lf[c] = frontal[cj]! / (cellM * cellM);
      coverage[c] = cellBuilding[c]! / cellSamples[c]!;
      groundAbs[c] = cellGroundSum[c]! / cellSamples[c]!;
    }
  }

  // 4) 최소 저항 경로 (풍하 방향으로만 전진, 측면 ±1칸 이동 허용)
  const cost = new Float64Array(M * M);
  for (let c = 0; c < M * M; c++) cost[c] = 0.05 + (Number.isFinite(lf[c]!) ? Math.min(lf[c]!, 1.5) : 0.6);
  const paths: { cells: number[]; meanLf: number }[] = [];
  for (let p = 0; p < MAX_PATHS; p++) {
    const cum = new Float64Array(M * M).fill(Infinity);
    const from = new Int32Array(M * M).fill(-1);
    for (let cj = 0; cj < M; cj++) cum[cj] = cost[cj]!;
    for (let ci = 1; ci < M; ci++) {
      for (let cj = 0; cj < M; cj++) {
        const c = ci * M + cj;
        for (let d = -1; d <= 1; d++) {
          const pj = cj + d;
          if (pj < 0 || pj >= M) continue;
          const prev = (ci - 1) * M + pj;
          const v = cum[prev]! + cost[c]! * (d ? Math.SQRT2 : 1);
          if (v < cum[c]!) {
            cum[c] = v;
            from[c] = prev;
          }
        }
      }
    }
    let end = -1;
    for (let cj = 0; cj < M; cj++) {
      const c = (M - 1) * M + cj;
      if (end < 0 || cum[c]! < cum[end]!) end = c;
    }
    const cells: number[] = [];
    for (let c = end; c >= 0; c = from[c]!) cells.unshift(c);
    const lfs = cells.map((c) => (Number.isFinite(lf[c]!) ? lf[c]! : 0));
    const meanLf = lfs.reduce((a, b) => a + b, 0) / Math.max(1, lfs.length);
    if (meanLf > PATH_MAX_MEAN_LF) break;
    paths.push({ cells, meanLf });
    for (const c of cells) {
      const ci = Math.floor(c / M);
      const cj = c % M;
      for (let d = -1; d <= 1; d++) {
        const nj = cj + d;
        if (nj >= 0 && nj < M) cost[ci * M + nj] += d ? 0.25 : 0.6;
      }
    }
  }
  opts.onProgress?.(0.95);

  // 5) 표시: λf 색 격자(건물·지면에 드리움) + 바람길 후보 화살 + 흐르는 입자
  const instances: import('cesium').GeometryInstance[] = [];
  for (let ci = 0; ci < M; ci++) {
    for (let cj = 0; cj < M; cj++) {
      const c = ci * M + cj;
      if (!Number.isFinite(lf[c]!)) continue;
      const u0 = -half + ci * cellM;
      const v0 = -half + cj * cellM;
      const gap = Math.min(1.5, cellM * 0.04);
      const corners = [
        toLonLat(u0 + gap, v0 + gap),
        toLonLat(u0 + cellM - gap, v0 + gap),
        toLonLat(u0 + cellM - gap, v0 + cellM - gap),
        toLonLat(u0 + gap, v0 + cellM - gap),
      ];
      instances.push(
        new Cesium.GeometryInstance({
          geometry: new Cesium.PolygonGeometry({
            polygonHierarchy: new Cesium.PolygonHierarchy(
              Cesium.Cartesian3.fromDegreesArray(corners.flatMap((p) => [p.lon, p.lat]))
            ),
          }),
          attributes: {
            color: Cesium.ColorGeometryInstanceAttribute.fromColor(lfColor(Cesium, lf[c]!, 0.42)),
          },
        })
      );
    }
  }

  const g: FrontalGraphics = {};
  if (instances.length) {
    g.ground = scene.groundPrimitives.add(
      new Cesium.GroundPrimitive({
        geometryInstances: instances,
        appearance: new Cesium.PerInstanceColorAppearance({ flat: true, translucent: true }),
        classificationType: Cesium.ClassificationType.BOTH,
      })
    ) as import('cesium').GroundPrimitive;
  }

  const pathColor = Cesium.Color.fromCssColorString(WIND_PATH_COLOR);
  const pathPositions: import('cesium').Cartesian3[][] = [];
  paths.forEach((path, pi) => {
    const pts2d: [number, number][] = path.cells.map((c) => {
      const ci = Math.floor(c / M);
      const cj = c % M;
      return [-half + (ci + 0.5) * cellM, -half + (cj + 0.5) * cellM];
    });
    const first = pts2d[0]!;
    const last = pts2d[pts2d.length - 1]!;
    pts2d.unshift([-half, first[1]]);
    pts2d.push([half, last[1]]);
    const smooth = chaikin(pts2d, 3);
    const positions = smooth.map(([u, v]) => {
      const ci = Math.max(0, Math.min(M - 1, Math.floor((u + half) / cellM)));
      const cj = Math.max(0, Math.min(M - 1, Math.floor((v + half) / cellM)));
      const ll = toLonLat(u, v);
      return Cesium.Cartesian3.fromDegrees(ll.lon, ll.lat, groundAbs[ci * M + cj]! + 10);
    });
    pathPositions.push(positions);
    viewer.entities.add({
      id: `${PREFIX}path-${pi}`,
      polyline: {
        positions,
        width: 18,
        arcType: Cesium.ArcType.NONE,
        material: new Cesium.PolylineArrowMaterialProperty(pathColor.withAlpha(0.9)),
        depthFailMaterial: new Cesium.PolylineArrowMaterialProperty(pathColor.withAlpha(0.45)),
      },
    });
  });

  if (pathPositions.length) {
    const points = scene.primitives.add(
      new Cesium.PointPrimitiveCollection()
    ) as import('cesium').PointPrimitiveCollection;
    type Particle = { path: number; t: number; point: import('cesium').PointPrimitive };
    const particles: Particle[] = [];
    pathPositions.forEach((pos, pi) => {
      const count = Math.max(4, Math.round(pos.length / 6));
      for (let p = 0; p < count; p++) {
        particles.push({
          path: pi,
          t: ((pos.length - 1) * p) / count,
          point: points.add({
            position: pos[0]!,
            pixelSize: 6,
            color: Cesium.Color.WHITE,
            outlineColor: pathColor,
            outlineWidth: 1.5,
            disableDepthTestDistance: Number.POSITIVE_INFINITY,
          }),
        });
      }
    });
    g.points = points;
    const scratch = new Cesium.Cartesian3();
    const tick = () => {
      if (viewer.isDestroyed?.()) return;
      for (const pt of particles) {
        const pos = pathPositions[pt.path]!;
        pt.t += 0.06;
        if (pt.t >= pos.length - 1) pt.t = 0;
        const k0 = Math.floor(pt.t);
        const k1 = Math.min(pos.length - 1, k0 + 1);
        pt.point.position = Cesium.Cartesian3.lerp(pos[k0]!, pos[k1]!, pt.t - k0, scratch);
      }
      scene.requestRender();
      g.raf = requestAnimationFrame(tick);
    };
    g.raf = requestAnimationFrame(tick);
  }
  graphicsByViewer.set(viewer, g);

  // 풍향 안내
  const midCell = Math.floor(M / 2);
  const guideH = groundAbs[midCell]! + 30;
  const gFrom = toLonLat(-half - 20, 0);
  const gTo = toLonLat(-half + Math.min(80, rangeM * 0.2), 0);
  viewer.entities.add({
    id: `${PREFIX}guide`,
    polyline: {
      positions: [
        Cesium.Cartesian3.fromDegrees(gFrom.lon, gFrom.lat, guideH),
        Cesium.Cartesian3.fromDegrees(gTo.lon, gTo.lat, guideH),
      ],
      width: 16,
      arcType: Cesium.ArcType.NONE,
      material: new Cesium.PolylineArrowMaterialProperty(Cesium.Color.fromCssColorString('#2563eb')),
    },
    position: Cesium.Cartesian3.fromDegrees(gFrom.lon, gFrom.lat, guideH + 6),
    label: {
      text: '풍향',
      font: '12px sans-serif',
      fillColor: Cesium.Color.WHITE,
      outlineColor: Cesium.Color.BLACK,
      outlineWidth: 2,
      style: Cesium.LabelStyle.FILL_AND_OUTLINE,
      disableDepthTestDistance: Number.POSITIVE_INFINITY,
    },
  });

  // 지표
  let n = 0;
  let sum = 0;
  let good = 0;
  let poor = 0;
  let covSum = 0;
  for (let c = 0; c < M * M; c++) {
    if (!Number.isFinite(lf[c]!)) continue;
    n++;
    sum += lf[c]!;
    covSum += coverage[c]!;
    if (lf[c]! < 0.2) good++;
    else if (lf[c]! >= 0.35) poor++;
  }
  if (!n) throw new Error('no samples');
  const meanLambdaF = sum / n;

  opts.onProgress?.(1);
  scene.requestRender();

  return {
    kind: 'frontal',
    headingDeg: opts.headingDeg,
    rangeM,
    cellM,
    cellCount: n,
    meanLambdaF,
    goodRatio: good / n,
    poorRatio: poor / n,
    buildingCoverage: covSum / n,
    pathCount: paths.length,
    pathMeanLambdaF: paths.map((p) => p.meanLf),
    mostDetailed,
    grade: meanLambdaF < 0.2 ? '양호' : meanLambdaF < 0.35 ? '보통' : '불량',
  };
}
