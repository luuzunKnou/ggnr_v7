/**
 * 바람길 시각화(진단·참고용, CFD 아님).
 *
 * 1. 분석 범위를 풍향 정렬 격자로 나눠 표면 높이를 샘플링한다.
 * 2. 국소 최저면을 지면으로 보고, 지면보다 충분히 높은 칸을 장애물(건물·수목)로 둔다.
 * 3. 장애물을 피해 흐르는 포텐셜 흐름(라플라스, SOR)을 풀어 상대 흐름 세기를 얻는다.
 * 4. 풍상 쪽에서 유선을 추적해 속도 색 폴리라인 + 흐르는 입자로 표시한다.
 *
 * 값은 자유류 대비 상대 세기이며 풍속(m/s)이 아니다.
 */

type CesiumLike = typeof import('cesium');
type Viewer = import('cesium').Viewer;

const PREFIX = 'ggnr-windpath-';

/** 상대 흐름 세기 색 구간 (0=정체, 1=자유류, 1.7↑=가속) */
export const WIND_SPEED_STOPS: [number, string][] = [
  [0, '#1e3a8a'],
  [0.4, '#0284c7'],
  [0.75, '#06b6d4'],
  [1.0, '#22c55e'],
  [1.25, '#eab308'],
  [1.5, '#f97316'],
  [1.8, '#dc2626'],
];

export const WIND_GUIDE_COLOR = '#2563eb';

export type WindpathResult = {
  kind: 'flow';
  headingDeg: number;
  rangeM: number;
  gridStepM: number;
  lineCount: number;
  /** 장애물 칸 비율 0~1 */
  obstacleRatio: number;
  /** 정체(상대 세기 0.5 미만) 비율 0~1 */
  stagnantRatio: number;
  /** 가속(상대 세기 1.25 초과) 비율 0~1 */
  fastRatio: number;
  grade: '양호' | '보통' | '불량';
};

type WindGraphics = {
  primitive?: import('cesium').Primitive;
  points?: import('cesium').PointPrimitiveCollection;
  raf?: number;
};

const graphicsByViewer = new WeakMap<Viewer, WindGraphics>();

function hexToRgb(hex: string): [number, number, number] {
  const h = hex.replace('#', '');
  return [
    parseInt(h.slice(0, 2), 16) / 255,
    parseInt(h.slice(2, 4), 16) / 255,
    parseInt(h.slice(4, 6), 16) / 255,
  ];
}

const STOP_RGB = WIND_SPEED_STOPS.map(([v, c]) => [v, hexToRgb(c)] as const);

function speedColor(Cesium: CesiumLike, s: number, alpha = 0.95) {
  const first = STOP_RGB[0]!;
  const last = STOP_RGB[STOP_RGB.length - 1]!;
  if (s <= first[0]) return new Cesium.Color(...first[1], alpha);
  if (s >= last[0]) return new Cesium.Color(...last[1], alpha);
  for (let k = 1; k < STOP_RGB.length; k++) {
    const [v1, c1] = STOP_RGB[k]!;
    const [v0, c0] = STOP_RGB[k - 1]!;
    if (s <= v1) {
      const t = (s - v0) / (v1 - v0);
      return new Cesium.Color(
        c0[0] + (c1[0] - c0[0]) * t,
        c0[1] + (c1[1] - c0[1]) * t,
        c0[2] + (c1[2] - c0[2]) * t,
        alpha
      );
    }
  }
  return new Cesium.Color(...last[1], alpha);
}

function nextFrame() {
  return new Promise<void>((r) => requestAnimationFrame(() => r()));
}

export function clearWindpathGraphics(viewer: Viewer | null | undefined) {
  if (!viewer || viewer.isDestroyed?.()) return;
  const g = graphicsByViewer.get(viewer);
  if (g) {
    if (g.raf != null) cancelAnimationFrame(g.raf);
    try {
      if (g.primitive) viewer.scene.primitives.remove(g.primitive);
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

export async function runWindFlowAnalysis(
  Cesium: CesiumLike,
  viewer: Viewer,
  opts: {
    origin: { lon: number; lat: number; height: number };
    headingDeg: number;
    rangeM?: number;
    onProgress?: (ratio: number) => void;
  }
): Promise<WindpathResult> {
  clearWindpathGraphics(viewer);

  const scene = viewer.scene;
  const globe = scene.globe;
  const rangeM = opts.rangeM ?? 400;
  const N = Math.max(36, Math.min(64, Math.round(rangeM / 8) + 1));
  const step = rangeM / (N - 1);
  const half = rangeM / 2;
  const az = Cesium.Math.toRadians(opts.headingDeg);
  // u: 풍하 방향, v: 풍하 기준 오른쪽
  const wE = Math.sin(az);
  const wN = Math.cos(az);
  const cE = Math.cos(az);
  const cN = -Math.sin(az);
  const lat0Rad = Cesium.Math.toRadians(opts.origin.lat);
  const mPerDegLat = 111320;
  const mPerDegLon = 111320 * Math.max(Math.cos(lat0Rad), 0.2);

  const toLonLat = (u: number, v: number) => {
    const e = u * wE + v * cE;
    const n = u * wN + v * cN;
    return { lon: opts.origin.lon + e / mPerDegLon, lat: opts.origin.lat + n / mPerDegLat };
  };
  const idx = (i: number, j: number) => i * N + j;

  // 1) 표면 높이 샘플 (3D 타일 포함)
  const surf = new Float64Array(N * N).fill(NaN);
  const canSample =
    typeof scene.sampleHeight === 'function' &&
    (scene as { sampleHeightSupported?: boolean }).sampleHeightSupported !== false;
  for (let i = 0; i < N; i++) {
    for (let j = 0; j < N; j++) {
      const ll = toLonLat(-half + i * step, -half + j * step);
      const carto = Cesium.Cartographic.fromDegrees(ll.lon, ll.lat);
      let h: number | undefined;
      if (canSample) {
        try {
          h = scene.sampleHeight(carto);
        } catch {
          h = undefined;
        }
      }
      if (h == null || !Number.isFinite(h)) {
        h = globe.getHeight(carto);
      }
      if (h != null && Number.isFinite(h)) surf[idx(i, j)] = h;
    }
    opts.onProgress?.(((i + 1) / N) * 0.7);
    if (i % 4 === 3) await nextFrame();
  }

  let validMin = Infinity;
  for (const h of surf) if (Number.isFinite(h) && h < validMin) validMin = h;
  if (!Number.isFinite(validMin)) throw new Error('no height samples');
  for (let k = 0; k < surf.length; k++) if (!Number.isFinite(surf[k]!)) surf[k] = validMin;

  // 2) 지면 = 국소 최저(분리형 최소 필터), 장애물 = 지면 + 3.5m 초과
  const R = Math.max(2, Math.round(30 / step));
  const rowMin = new Float64Array(N * N);
  for (let i = 0; i < N; i++) {
    for (let j = 0; j < N; j++) {
      let m = Infinity;
      for (let d = -R; d <= R; d++) {
        const jj = j + d;
        if (jj < 0 || jj >= N) continue;
        const h = surf[idx(i, jj)]!;
        if (h < m) m = h;
      }
      rowMin[idx(i, j)] = m;
    }
  }
  const ground = new Float64Array(N * N);
  for (let i = 0; i < N; i++) {
    for (let j = 0; j < N; j++) {
      let m = Infinity;
      for (let d = -R; d <= R; d++) {
        const ii = i + d;
        if (ii < 0 || ii >= N) continue;
        const h = rowMin[idx(ii, j)]!;
        if (h < m) m = h;
      }
      ground[idx(i, j)] = m;
    }
  }

  const obs = new Uint8Array(N * N);
  for (let k = 0; k < obs.length; k++) obs[k] = surf[k]! - ground[k]! > 3.5 ? 1 : 0;
  // 고립된 단일 칸(노이즈) 제거
  const obsClean = obs.slice();
  for (let i = 0; i < N; i++) {
    for (let j = 0; j < N; j++) {
      if (!obs[idx(i, j)]) continue;
      let nb = 0;
      if (i > 0 && obs[idx(i - 1, j)]) nb++;
      if (i < N - 1 && obs[idx(i + 1, j)]) nb++;
      if (j > 0 && obs[idx(i, j - 1)]) nb++;
      if (j < N - 1 && obs[idx(i, j + 1)]) nb++;
      if (nb === 0) obsClean[idx(i, j)] = 0;
    }
  }
  // 풍상·풍하 경계는 유입·유출 칸으로 비워 둔다
  for (let j = 0; j < N; j++) {
    obsClean[idx(0, j)] = 0;
    obsClean[idx(N - 1, j)] = 0;
  }

  // 3) 포텐셜 흐름: 유입/유출 경계 고정, 장애물·측면은 무유속
  const phi = new Float64Array(N * N);
  for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) phi[idx(i, j)] = i;
  const omega = 1.85;
  const iters = 700;
  for (let it = 0; it < iters; it++) {
    for (let i = 1; i < N - 1; i++) {
      for (let j = 0; j < N; j++) {
        const k = idx(i, j);
        if (obsClean[k]) continue;
        const self = phi[k]!;
        const up = obsClean[k - N] ? self : phi[k - N]!;
        const dn = obsClean[k + N] ? self : phi[k + N]!;
        const lf = j === 0 || obsClean[k - 1] ? self : phi[k - 1]!;
        const rt = j === N - 1 || obsClean[k + 1] ? self : phi[k + 1]!;
        phi[k] = self + omega * ((up + dn + lf + rt) * 0.25 - self);
      }
    }
    if (it % 140 === 139) {
      opts.onProgress?.(0.7 + ((it + 1) / iters) * 0.2);
      await nextFrame();
    }
  }

  const velU = new Float64Array(N * N);
  const velV = new Float64Array(N * N);
  const free = (i: number, j: number) => i >= 0 && i < N && j >= 0 && j < N && !obsClean[idx(i, j)];
  for (let i = 0; i < N; i++) {
    for (let j = 0; j < N; j++) {
      const k = idx(i, j);
      if (obsClean[k]) continue;
      const p = phi[k]!;
      const fp = free(i + 1, j);
      const fm = free(i - 1, j);
      velU[k] = fp && fm ? (phi[k + N]! - phi[k - N]!) / 2 : fp ? phi[k + N]! - p : fm ? p - phi[k - N]! : 0;
      const gp = free(i, j + 1);
      const gm = free(i, j - 1);
      velV[k] = gp && gm ? (phi[k + 1]! - phi[k - 1]!) / 2 : gp ? phi[k + 1]! - p : gm ? p - phi[k - 1]! : 0;
    }
  }

  const sampleVel = (fi: number, fj: number): [number, number] => {
    const i0 = Math.max(0, Math.min(N - 2, Math.floor(fi)));
    const j0 = Math.max(0, Math.min(N - 2, Math.floor(fj)));
    const ti = Math.min(1, Math.max(0, fi - i0));
    const tj = Math.min(1, Math.max(0, fj - j0));
    const k00 = idx(i0, j0);
    const k10 = idx(i0 + 1, j0);
    const k01 = idx(i0, j0 + 1);
    const k11 = idx(i0 + 1, j0 + 1);
    const w00 = (1 - ti) * (1 - tj);
    const w10 = ti * (1 - tj);
    const w01 = (1 - ti) * tj;
    const w11 = ti * tj;
    return [
      velU[k00]! * w00 + velU[k10]! * w10 + velU[k01]! * w01 + velU[k11]! * w11,
      velV[k00]! * w00 + velV[k10]! * w10 + velV[k01]! * w01 + velV[k11]! * w11,
    ];
  };
  const sampleGround = (fi: number, fj: number) => {
    const i = Math.max(0, Math.min(N - 1, Math.round(fi)));
    const j = Math.max(0, Math.min(N - 1, Math.round(fj)));
    return ground[idx(i, j)]!;
  };

  // 4) 유선 추적
  const visited = new Uint8Array(N * N);
  type Line = { pts: [number, number][]; speeds: number[] };
  const lines: Line[] = [];
  const h = 0.35;
  const maxSteps = N * 7;

  const trace = (si: number, sj: number) => {
    const c = idx(Math.round(si), Math.round(sj));
    if (obsClean[c] || visited[c]) return;
    let fi = si;
    let fj = sj;
    const pts: [number, number][] = [];
    const speeds: number[] = [];
    for (let s = 0; s < maxSteps; s++) {
      const [u1, v1] = sampleVel(fi, fj);
      const m1 = Math.hypot(u1, v1);
      if (m1 < 0.02) break;
      const mi = fi + (u1 / m1) * h * 0.5;
      const mj = fj + (v1 / m1) * h * 0.5;
      const [u2, v2] = sampleVel(mi, mj);
      const m2 = Math.hypot(u2, v2);
      if (m2 < 0.02) break;
      if (s % 2 === 0) {
        pts.push([fi, fj]);
        speeds.push(m1);
      }
      fi += (u2 / m2) * h;
      fj += (v2 / m2) * h;
      if (fi < 0 || fi > N - 1 || fj < 0 || fj > N - 1) break;
      const cell = idx(Math.round(fi), Math.round(fj));
      if (obsClean[cell]) break;
      visited[cell] = 1;
    }
    if (pts.length >= 6) lines.push({ pts, speeds });
  };

  for (let j = 1; j < N - 1; j += 2) trace(0.5, j);
  for (const frac of [0.3, 0.55, 0.8]) {
    for (let j = 1; j < N - 1; j += 3) trace(N * frac, j + 0.5);
  }
  opts.onProgress?.(0.95);

  // 5) 표시: 속도 색 유선(Primitive) + 흐르는 입자
  const LINE_LIFT = 4;
  const instances: import('cesium').GeometryInstance[] = [];
  const linePositions: import('cesium').Cartesian3[][] = [];
  const lineSpeeds: number[][] = [];
  for (const line of lines) {
    const positions = line.pts.map(([fi, fj]) => {
      const ll = toLonLat(-half + fi * step, -half + fj * step);
      return Cesium.Cartesian3.fromDegrees(ll.lon, ll.lat, sampleGround(fi, fj) + LINE_LIFT);
    });
    const colors = line.speeds.map((s) => speedColor(Cesium, s));
    linePositions.push(positions);
    lineSpeeds.push(line.speeds);
    instances.push(
      new Cesium.GeometryInstance({
        geometry: new Cesium.PolylineGeometry({
          positions,
          width: 2.5,
          vertexFormat: Cesium.PolylineColorAppearance.VERTEX_FORMAT,
          colors,
          colorsPerVertex: true,
          arcType: Cesium.ArcType.NONE,
        }),
      })
    );
  }

  const g: WindGraphics = {};
  if (instances.length) {
    g.primitive = scene.primitives.add(
      new Cesium.Primitive({
        geometryInstances: instances,
        appearance: new Cesium.PolylineColorAppearance({ translucent: true }),
        asynchronous: false,
      })
    ) as import('cesium').Primitive;

    const points = scene.primitives.add(
      new Cesium.PointPrimitiveCollection()
    ) as import('cesium').PointPrimitiveCollection;
    type Particle = { line: number; t: number; point: import('cesium').PointPrimitive };
    const particles: Particle[] = [];
    linePositions.forEach((pos, li) => {
      const count = Math.max(1, Math.round(pos.length / 25));
      for (let p = 0; p < count; p++) {
        particles.push({
          line: li,
          t: (pos.length - 1) * (p / count + Math.random() * 0.2),
          point: points.add({
            position: pos[0]!,
            pixelSize: 4,
            color: Cesium.Color.WHITE.withAlpha(0.9),
          }),
        });
      }
    });
    g.points = points;

    const scratch = new Cesium.Cartesian3();
    const tick = () => {
      if (viewer.isDestroyed?.()) return;
      for (const pt of particles) {
        const pos = linePositions[pt.line]!;
        const sp = lineSpeeds[pt.line]!;
        const k = Math.floor(pt.t);
        pt.t += 0.12 + 0.28 * Math.min(1.8, sp[k] ?? 1);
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

  // 풍향 안내 화살 (풍상 경계 중앙)
  const guideFrom = toLonLat(-half - 10, 0);
  const guideTo = toLonLat(-half + Math.min(80, rangeM * 0.2), 0);
  const guideH = sampleGround(0, (N - 1) / 2) + 25;
  const guideColor = Cesium.Color.fromCssColorString(WIND_GUIDE_COLOR);
  viewer.entities.add({
    id: `${PREFIX}guide`,
    polyline: {
      positions: [
        Cesium.Cartesian3.fromDegrees(guideFrom.lon, guideFrom.lat, guideH),
        Cesium.Cartesian3.fromDegrees(guideTo.lon, guideTo.lat, guideH),
      ],
      width: 16,
      material: new Cesium.PolylineArrowMaterialProperty(guideColor),
      arcType: Cesium.ArcType.NONE,
    },
    position: Cesium.Cartesian3.fromDegrees(guideFrom.lon, guideFrom.lat, guideH + 6),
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
  let fluid = 0;
  let stagnant = 0;
  let fast = 0;
  let obstacles = 0;
  for (let k = 0; k < N * N; k++) {
    if (obsClean[k]) {
      obstacles++;
      continue;
    }
    fluid++;
    const s = Math.hypot(velU[k]!, velV[k]!);
    if (s < 0.5) stagnant++;
    else if (s > 1.25) fast++;
  }
  const stagnantRatio = fluid ? stagnant / fluid : 0;
  const grade: WindpathResult['grade'] =
    stagnantRatio < 0.2 ? '양호' : stagnantRatio < 0.4 ? '보통' : '불량';

  opts.onProgress?.(1);
  scene.requestRender();

  return {
    kind: 'flow',
    headingDeg: opts.headingDeg,
    rangeM,
    gridStepM: step,
    lineCount: lines.length,
    obstacleRatio: obstacles / (N * N),
    stagnantRatio,
    fastRatio: fluid ? fast / fluid : 0,
    grade,
  };
}
