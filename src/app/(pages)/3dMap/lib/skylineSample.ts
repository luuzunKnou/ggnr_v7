/**
 * 스카이라인 분석(앙각 기반):
 * 관측점에서 방위각마다 앙각 최댓값(이분탐색)을 구한다.
 * 지형만(globe.pick) vs 건물+지형(pickFromRay) 차이를 가림량으로 본다.
 * 화면 픽셀 스캔·캡처 합성·pickEllipsoid 사용 안 함.
 */

type CesiumLike = typeof import('cesium');

export const SKYLINE_COLOR_TERRAIN = '#2563eb';
export const SKYLINE_COLOR_BUILDINGS = '#f97316';

export const SKYLINE_LINE_TERRAIN_ID = 'ggnr-skyline-line-terrain';
export const SKYLINE_LINE_BUILDINGS_ID = 'ggnr-skyline-line-buildings';

export type SkylineElevProfile = {
  /** 절대 방위각(도) */
  azimuths: number[];
  /** 지형만 앙각(도) */
  elevTerrain: number[];
  /** 건물+지형 앙각(도) */
  elevBuildings: number[];
  /** max(0, 건물-지형) */
  occlusion: number[];
  /** 맵 보조 표시용 히트(선택) */
  hitsTerrain: import('cesium').Cartesian3[];
  hitsBuildings: import('cesium').Cartesian3[];
};

export function hideBuildingTilesets(
  tilesets: Iterable<import('cesium').Cesium3DTileset>
): { tileset: import('cesium').Cesium3DTileset; show: boolean }[] {
  const backup: { tileset: import('cesium').Cesium3DTileset; show: boolean }[] = [];
  for (const tileset of tilesets) {
    backup.push({ tileset, show: tileset.show });
    tileset.show = false;
  }
  return backup;
}

export function restoreBuildingTilesets(
  backup: { tileset: import('cesium').Cesium3DTileset; show: boolean }[]
) {
  for (const b of backup) {
    try {
      b.tileset.show = b.show;
    } catch {
      /* noop */
    }
  }
}

export function removeSkylinePolylines(viewer: import('cesium').Viewer | null | undefined) {
  if (!viewer || viewer.isDestroyed?.()) return;
  for (const id of [SKYLINE_LINE_TERRAIN_ID, SKYLINE_LINE_BUILDINGS_ID]) {
    try {
      viewer.entities.removeById(id);
    } catch {
      /* noop */
    }
  }
}

export function upsertSkylinePolyline(
  Cesium: CesiumLike,
  viewer: import('cesium').Viewer,
  id: string,
  positions: import('cesium').Cartesian3[],
  cssColor: string
) {
  if (positions.length < 2) {
    try {
      viewer.entities.removeById(id);
    } catch {
      /* noop */
    }
    return;
  }
  const color = Cesium.Color.fromCssColorString(cssColor);
  const existing = viewer.entities.getById(id);
  const polyline = {
    positions,
    width: 2.5,
    material: color,
    clampToGround: false,
    arcType: Cesium.ArcType.NONE,
    depthFailMaterial: color.withAlpha(0.9),
    disableDepthTestDistance: Number.POSITIVE_INFINITY,
  };
  if (existing) {
    existing.polyline = polyline as never;
  } else {
    viewer.entities.add({ id, polyline: polyline as never });
  }
}

type HitMode = 'terrain' | 'scene';

function rayHit(
  Cesium: CesiumLike,
  viewer: import('cesium').Viewer,
  eyePos: import('cesium').Cartesian3,
  enu: import('cesium').Matrix4,
  azDeg: number,
  elevDeg: number,
  rangeM: number,
  mode: HitMode
): import('cesium').Cartesian3 | null {
  const az = Cesium.Math.toRadians(azDeg);
  const elev = Cesium.Math.toRadians(elevDeg);
  const local = new Cesium.Cartesian3(
    Math.sin(az) * Math.cos(elev),
    Math.cos(az) * Math.cos(elev),
    Math.sin(elev)
  );
  const dir = Cesium.Matrix4.multiplyByPointAsVector(enu, local, new Cesium.Cartesian3());
  Cesium.Cartesian3.normalize(dir, dir);
  const ray = new Cesium.Ray(eyePos, dir);
  const scene = viewer.scene;

  if (mode === 'terrain') {
    try {
      const g = scene.globe.pick(ray, scene) as import('cesium').Cartesian3 | undefined;
      if (!g || !Cesium.defined(g)) return null;
      const dist = Cesium.Cartesian3.distance(eyePos, g);
      if (!Number.isFinite(dist) || dist <= 1.5 || dist >= rangeM) return null;
      return g;
    } catch {
      return null;
    }
  }

  const pickFn = (
    scene as {
      pickFromRay?: (
        r: unknown,
        exclude?: unknown,
        width?: number
      ) => { position?: import('cesium').Cartesian3 } | undefined;
    }
  ).pickFromRay;
  if (typeof pickFn === 'function') {
    try {
      const hit = pickFn.call(scene, ray, undefined, 0.25);
      if (hit?.position && Cesium.defined(hit.position)) {
        const dist = Cesium.Cartesian3.distance(eyePos, hit.position);
        if (Number.isFinite(dist) && dist > 1.5 && dist < rangeM) {
          return hit.position;
        }
      }
    } catch {
      /* noop */
    }
  }
  // 씬 히트 없으면 지형 폴백
  try {
    const g = scene.globe.pick(ray, scene) as import('cesium').Cartesian3 | undefined;
    if (!g || !Cesium.defined(g)) return null;
    const dist = Cesium.Cartesian3.distance(eyePos, g);
    if (!Number.isFinite(dist) || dist <= 1.5 || dist >= rangeM) return null;
    return g;
  } catch {
    return null;
  }
}

/** 한 방위각에서 앙각 최댓값(히트 있는 가장 높은 앙각) — 이분탐색 */
function maxElevAtAzimuth(
  Cesium: CesiumLike,
  viewer: import('cesium').Viewer,
  eyePos: import('cesium').Cartesian3,
  enu: import('cesium').Matrix4,
  azDeg: number,
  elevMin: number,
  elevMax: number,
  rangeM: number,
  mode: HitMode,
  iters = 12
): { elevDeg: number; hit: import('cesium').Cartesian3 | null } {
  let lo = elevMin;
  let hi = elevMax;
  let best = elevMin;
  let bestHit: import('cesium').Cartesian3 | null = null;
  for (let i = 0; i < iters; i++) {
    const mid = (lo + hi) / 2;
    const hit = rayHit(Cesium, viewer, eyePos, enu, azDeg, mid, rangeM, mode);
    if (hit) {
      best = mid;
      bestHit = hit;
      lo = mid;
    } else {
      hi = mid;
    }
  }
  return { elevDeg: best, hit: bestHit };
}

/** 타일 show 전환 후 몇 프레임 렌더 대기 */
export async function waitSceneSettle(
  viewer: import('cesium').Viewer,
  frames = 6
): Promise<void> {
  for (let i = 0; i < frames; i++) {
    await new Promise<void>((r) => requestAnimationFrame(() => r()));
    try {
      viewer.scene.requestRender();
      viewer.render();
    } catch {
      /* noop */
    }
  }
}

/**
 * 시야(FOV) 방위각 구간에서 지형/건물 앙각 프로파일 산출.
 * 관측·heading 고정. 화면 해상도·카메라 회전에 의존하지 않는 수치.
 */
export async function computeSkylineElevProfile(
  Cesium: CesiumLike,
  viewer: import('cesium').Viewer,
  opts: {
    eyePos: import('cesium').Cartesian3;
    headingDeg: number;
    fovDeg: number;
    rangeM?: number;
    azimuthStepDeg?: number;
    elevMin?: number;
    elevMax?: number;
    /** 지형 패스 전: 건물 이미 숨긴 상태여야 함 */
    sampleTerrain: () => Promise<void> | void;
    /** 건물 패스 전: 건물 복구·로딩 대기 */
    sampleBuildings: () => Promise<void> | void;
  }
): Promise<SkylineElevProfile> {
  const rangeM = opts.rangeM ?? 20000;
  const step = Math.max(0.5, opts.azimuthStepDeg ?? 1);
  const elevMin = opts.elevMin ?? -8;
  const elevMax = opts.elevMax ?? 55;
  const half = opts.fovDeg / 2;
  const enu = Cesium.Transforms.eastNorthUpToFixedFrame(opts.eyePos);

  try {
    viewer.scene.globe.depthTestAgainstTerrain = true;
  } catch {
    /* noop */
  }

  const azimuths: number[] = [];
  for (let a = opts.headingDeg - half; a <= opts.headingDeg + half + 1e-6; a += step) {
    azimuths.push(a);
  }

  await opts.sampleTerrain();
  const elevTerrain: number[] = [];
  const hitsTerrain: import('cesium').Cartesian3[] = [];
  for (const az of azimuths) {
    const { elevDeg, hit } = maxElevAtAzimuth(
      Cesium,
      viewer,
      opts.eyePos,
      enu,
      az,
      elevMin,
      elevMax,
      rangeM,
      'terrain'
    );
    elevTerrain.push(elevDeg);
    if (hit) hitsTerrain.push(Cesium.Cartesian3.clone(hit));
  }

  await opts.sampleBuildings();
  const elevBuildings: number[] = [];
  const hitsBuildings: import('cesium').Cartesian3[] = [];
  for (const az of azimuths) {
    const { elevDeg, hit } = maxElevAtAzimuth(
      Cesium,
      viewer,
      opts.eyePos,
      enu,
      az,
      elevMin,
      elevMax,
      rangeM,
      'scene'
    );
    elevBuildings.push(elevDeg);
    if (hit) hitsBuildings.push(Cesium.Cartesian3.clone(hit));
  }

  const occlusion = elevBuildings.map((b, i) => Math.max(0, b - (elevTerrain[i] ?? elevMin)));

  return {
    azimuths,
    elevTerrain,
    elevBuildings,
    occlusion,
    hitsTerrain,
    hitsBuildings,
  };
}
