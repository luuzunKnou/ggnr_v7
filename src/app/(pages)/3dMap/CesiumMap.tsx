'use client';

import { useEffect, useRef, useImperativeHandle, forwardRef, useState } from 'react';
import 'cesium/Build/Cesium/Widgets/widgets.css';
import {
  DEFAULT_CENTER_LON,
  DEFAULT_CENTER_LAT,
  DEFAULT_CAMERA_HEIGHT_3D,
  TILESET_CACHE_BYTES,
  TILESET_DYNAMIC_SCREEN_SPACE_ERROR,
  TILESET_FOVEATED_SCREEN_SPACE_ERROR,
  TILESET_HEIGHT_OFFSET_M,
  TILESET_MAX_CACHE_OVERFLOW_BYTES,
  TILESET_MAX_SCREEN_SPACE_ERROR,
  TILESET_POINT_CLOUD_POINT_SIZE,
} from '../map/_mapComponents/config/mapDefaults';
import { call } from '@/lib/api';
import { getCesium } from './cesiumLoader';
import { useCadastralWmsImagery } from './hooks/useCadastralWmsImagery';
import { useCesiumBasemapImagery } from './hooks/useCesiumBasemapImagery';
import {
  useCesiumTileFeaturePick,
  type CesiumWorldPick,
  type TileFeatureLike,
  type TileFeaturePickResult,
} from './hooks/useCesiumTileFeaturePick';
import {
  computeSkylineElevProfile,
  hideBuildingTilesets,
  removeSkylinePolylines,
  restoreBuildingTilesets,
  SKYLINE_COLOR_BUILDINGS,
  SKYLINE_COLOR_TERRAIN,
  SKYLINE_LINE_BUILDINGS_ID,
  SKYLINE_LINE_TERRAIN_ID,
  upsertSkylinePolyline,
  waitSceneSettle,
} from './lib/skylineSample';
import {
  clearWindpathGraphics,
  runWindFlowAnalysis,
  type WindpathResult,
} from './lib/windpathAnalysis';
import {
  clearWindFrontalGraphics,
  runWindFrontalAnalysis,
  type WindFrontalResult,
} from './lib/windpathFrontal';
import {
  clearFloodGraphics,
  clearWaterLevelGridCache,
  runFloodFill,
  runWaterLevelFill,
  showFloodDistrict,
  updateWaterLevelFill,
  type FloodFillResult,
  type WaterLevelDemSource,
} from './lib/floodFill';
import {
  createHybridDemTerrainProvider,
  decodeDemHeightsBase64,
  sampleDemGridToTile,
  type DemGridMeta,
} from './lib/hybridDemTerrain';

export type { WindpathResult, WindFrontalResult, FloodFillResult };

export type { CesiumWorldPick, TileFeaturePickResult };

type CesiumViewer = import('cesium').Viewer;
type Cesium3DTileset = import('cesium').Cesium3DTileset;
type CesiumModule = Awaited<ReturnType<typeof getCesium>>;

function applyTilesetVerticalOffset(
  Cesium: CesiumModule,
  tileset: Cesium3DTileset,
  offsetMeters: number
): void {
  if (!Number.isFinite(offsetMeters) || Math.abs(offsetMeters) < 1e-6) {
    tileset.modelMatrix = Cesium.Matrix4.IDENTITY;
    return;
  }
  const bs = tileset.boundingSphere;
  if (!bs?.center) return;
  const { x, y, z } = bs.center;
  const lenSq = x * x + y * y + z * z;
  if (!Number.isFinite(lenSq) || lenSq < 1e-12) return;
  const up = Cesium.Cartesian3.normalize(bs.center, new Cesium.Cartesian3());
  const translation = Cesium.Cartesian3.multiplyByScalar(
    up,
    offsetMeters,
    new Cesium.Cartesian3()
  );
  tileset.modelMatrix = Cesium.Matrix4.fromTranslation(translation);
}

function getTilesetKindFromLayerKey(layerKey: string): Visible3DTilesetEntry['kind'] | null {
  if (layerKey.startsWith('pnts:')) return 'pnts';
  if (layerKey.startsWith('b3dm:')) return 'b3dm';
  return null;
}

function formatPickPropertyValue(val: unknown): string {
  if (val === null || val === undefined) return String(val);
  if (typeof val === 'object') {
    try {
      return JSON.stringify(val);
    } catch {
      return String(val);
    }
  }
  return String(val);
}

/**
 * [위치이동] 타일셋의 위치로 카메라 이동
 */
async function safeZoomToTileset(
  viewer: CesiumViewer,
  tileset: Cesium3DTileset,
  name?: string
): Promise<void> {
  const label = name ?? 'tileset';
  const Cesium = await getCesium();

  // 1. BoundingSphere가 생길 때까지 잠시 대기 (최신 Cesium 대응)
  // tileset.ready가 true여도 boundingSphere가 즉시 계산되지 않을 수 있음
  const getBounds = (): any => tileset.boundingSphere;

  let bs = getBounds();
  let attempts = 0;

  // 최대 2초 동안 boundingSphere가 잡히는지 확인
  while ((!bs || bs.radius <= 0) && attempts < 10) {
    await new Promise((resolve) => setTimeout(resolve, 200));
    bs = getBounds();
    attempts++;
  }

  if (!bs || !Number.isFinite(bs.radius) || bs.radius <= 0) {
    try {
      void (viewer as import('cesium').Viewer).zoomTo(tileset);
    } catch {
      console.warn('[CesiumMap] 위치이동 스킵: bounding sphere 유효하지 않음', label);
    }
    return;
  }

  const c = bs.center;
  const lenSq = c.x * c.x + c.y * c.y + c.z * c.z;
  if (!Number.isFinite(lenSq) || lenSq < 1e-20) {
    try {
      void (viewer as import('cesium').Viewer).zoomTo(tileset);
    } catch {
      console.warn('[CesiumMap] 위치이동 스킵: center 값이 유효하지 않음', label);
    }
    return;
  }

  try {
    const carto = Cesium.Cartographic.fromCartesian(bs.center);
    const lonDeg = (carto.longitude * 180) / Math.PI;
    const latDeg = (carto.latitude * 180) / Math.PI;
    console.info('[CesiumMap] 이동할 좌표', {
      name: label,
      ECEF: { x: c.x, y: c.y, z: c.z },
      경위도: { longitude: lonDeg, latitude: latDeg, height: carto.height },
      radius: bs.radius,
    });
  } catch (_) {}

  const range = Math.max(bs.radius * 3.5, 500);
  viewer.camera.cancelFlight();
  try {
    viewer.camera.flyToBoundingSphere(bs, {
      duration: 1.5,
      offset: new Cesium.HeadingPitchRange(0, Cesium.Math.toRadians(-45), range),
    });
  } catch (err) {
    console.warn('[CesiumMap] flyToBoundingSphere 실행 중 오류:', err);
    try {
      void (viewer as import('cesium').Viewer).zoomTo(tileset);
    } catch (e2) {
      console.warn('[CesiumMap] zoomTo fallback 실패:', e2);
    }
  }
}

export type Visible3DTilesetEntry = {
  kind: 'pnts' | 'b3dm';
  name: string;
};

/** Cesium primitives 맵 키 (충돌 방지) */
export function tilesetLayerKey(kind: 'pnts' | 'b3dm', name: string): string {
  return `${kind}:${name}`;
}

export type CesiumMapProps = {
  /** 초기 기본 중심 좌표(WGS84). heading/pitch는도 단위. 미지정 시 하드코드 fallback */
  defaultCenter?: {
    lon: number;
    lat: number;
    height?: number;
    headingDeg?: number;
    pitchDeg?: number;
  } | null;
  /** 표시할 3D Tiles — 디스크: 3dtiles_pnts/(이름) 또는 3dtiles_b3dm/(이름) */
  visibleTilesets: Visible3DTilesetEntry[];
  onTilesetLoadError?: (name: string, message: string) => void;
  /** 배경 지도(글로브/이미지) 표시 여부. 기본 true */
  globeVisible?: boolean;
  /** 모든 메시(B3DM)에 일괄 적용할 Z 오프셋(m) */
  meshTilesetZOffsetM?: number;
  /** GeoServer WMS 지적도 오버레이 (2D와 동일 레이어 소스) */
  cadastralWmsEnabled?: boolean;
  /** null 이면 지적도 전 테이블, 아니면 해당 tableName 만 */
  cadastralVisibleTableNames?: readonly string[] | null;
  /** 2D MapContext 배경 id와 맞춤 — 자체항공영상이면 /api/2dtiles XYZ 로 최하단 배경 */
  backgroundMapId?: string;
  /** 3D 타일 파일 루트: local(D드라이브) | nas(UNC). URL에 source 세그먼트 포함 */
  tilesDataSource?: 'local' | 'nas';
  /**
   * 지형(DEM) 소스.
   * null/`ion` = Cesium Ion 월드 지형.
   * 그 외 = terrain/<이름> 드론 dem.tif (CustomHeightmap).
   */
  terrainDemName?: string | null;
  /** 최하단 배경 래스터(항공·XYZ 등). 끄면 글로브만 보임. 지적도 WMS 등 상위 레이어는 유지 */
  basemapImageryVisible?: boolean;
  /** dynamic()으로 로드 시 ref가 전달되지 않으므로, 마운트 후 API를 이 콜백으로 전달 */
  onReady?: (api: CesiumMapRef) => void;
  /** b3dm/pnts 피처 클릭 시 배치 속성(변경될 때마다 호출, 닫기 시 null) */
  onTileFeaturePick?: (detail: TileFeaturePickResult | null) => void;
};

export type CesiumCameraView = {
  lon: number;
  lat: number;
  height: number;
  headingDeg: number;
  pitchDeg: number;
};

export type CesiumAnalysisMarker = {
  id: string;
  lon: number;
  lat: number;
  height: number;
  /** CSS color, 기본 #22c55e */
  color?: string;
  label?: string;
};

export type SunlightHourSample = {
  hour: number;
  /** 시점에서 태양 방향이 막히지 않으면 true */
  sunny: boolean;
  /** 태양 고도각(도). 지평선 이하면 음수 */
  altitudeDeg: number;
};

/** 스카이라인: 방위각-앙각 프로파일(지형 vs 건물) */
export type SkylineSilhouette = {
  headingDeg: number;
  fovDeg: number;
  /** 절대 방위각 */
  azimuths: number[];
  /** 지형만 앙각(도) */
  elevTerrain: number[];
  /** 건물+지형 앙각(도) */
  elevBuildings: number[];
  /** 가림량(도) */
  occlusion: number[];
  elevMin: number;
  elevMax: number;
  /** 미니차트 호환(건물 앙각) */
  pitches: number[];
  pitchMin: number;
  pitchMax: number;
  imageDataUrl: string;
  imageDataUrlTerrain: string;
  imageDataUrlBuildings: string;
  screenCurve: { x: number; y: number }[];
  buildingFlags: boolean[];
};

function destinationCartesian(
  Cesium: CesiumModule,
  eye: { lon: number; lat: number; height: number },
  headingDeg: number,
  rangeM: number,
  heightM: number
) {
  const rad = (headingDeg * Math.PI) / 180;
  const φ1 = (eye.lat * Math.PI) / 180;
  const λ1 = (eye.lon * Math.PI) / 180;
  const δ = rangeM / 6_371_000;
  const φ2 = Math.asin(
    Math.sin(φ1) * Math.cos(δ) + Math.cos(φ1) * Math.sin(δ) * Math.cos(rad)
  );
  const λ2 =
    λ1 +
    Math.atan2(
      Math.sin(rad) * Math.sin(δ) * Math.cos(φ1),
      Math.cos(δ) - Math.sin(φ1) * Math.sin(φ2)
    );
  return Cesium.Cartesian3.fromDegrees((λ2 * 180) / Math.PI, (φ2 * 180) / Math.PI, heightM);
}

type SkylineAimGeom = {
  left: import('cesium').Cartesian3[];
  right: import('cesium').Cartesian3[];
  top: import('cesium').Cartesian3[];
  minH: number[];
  maxH: number[];
};

const SKYLINE_WALL_L = 'ggnr-skyline-wall-l2';
const SKYLINE_WALL_R = 'ggnr-skyline-wall-r2';
const SKYLINE_WALL_TOP = 'ggnr-skyline-wall-top2';

function computeSkylineAimGeom(
  Cesium: CesiumModule,
  eye: { lon: number; lat: number; height: number },
  headingDeg: number,
  halfFovDeg: number,
  rangeM: number
): SkylineAimGeom {
  const maxH = eye.height + 1.6;
  // 산·지형에 파묻히지 않게 시점 아래까지 세로 벽
  const minH = Math.max(0, eye.height - 90);
  const apex = Cesium.Cartesian3.fromDegrees(eye.lon, eye.lat, 0);
  const left = destinationCartesian(Cesium, eye, headingDeg - halfFovDeg, rangeM, 0);
  const right = destinationCartesian(Cesium, eye, headingDeg + halfFovDeg, rangeM, 0);
  return {
    left: [apex, left],
    right: [apex, right],
    top: [
      destinationCartesian(Cesium, eye, headingDeg - halfFovDeg, rangeM, maxH),
      Cesium.Cartesian3.fromDegrees(eye.lon, eye.lat, maxH),
      destinationCartesian(Cesium, eye, headingDeg + halfFovDeg, rangeM, maxH),
    ],
    minH: [minH, minH],
    maxH: [maxH, maxH],
  };
}

function ensureSkylineWallEntities(
  Cesium: CesiumModule,
  viewer: CesiumViewer,
  geomRef: { current: SkylineAimGeom }
) {
  const fill = Cesium.Color.fromCssColorString('#fdba74').withAlpha(0.28);
  const edge = Cesium.Color.fromCssColorString('#fb923c');

  if (!viewer.entities.getById(SKYLINE_WALL_L)) {
    viewer.entities.add({
      id: SKYLINE_WALL_L,
      wall: {
        positions: new Cesium.CallbackProperty(() => geomRef.current.left, false),
        minimumHeights: new Cesium.CallbackProperty(() => geomRef.current.minH, false),
        maximumHeights: new Cesium.CallbackProperty(() => geomRef.current.maxH, false),
        material: fill,
        outline: true,
        outlineColor: edge.withAlpha(0.75),
      },
    });
  }
  if (!viewer.entities.getById(SKYLINE_WALL_R)) {
    viewer.entities.add({
      id: SKYLINE_WALL_R,
      wall: {
        positions: new Cesium.CallbackProperty(() => geomRef.current.right, false),
        minimumHeights: new Cesium.CallbackProperty(() => geomRef.current.minH, false),
        maximumHeights: new Cesium.CallbackProperty(() => geomRef.current.maxH, false),
        material: fill,
        outline: true,
        outlineColor: edge.withAlpha(0.75),
      },
    });
  }
  if (!viewer.entities.getById(SKYLINE_WALL_TOP)) {
    viewer.entities.add({
      id: SKYLINE_WALL_TOP,
      polyline: {
        positions: new Cesium.CallbackProperty(() => geomRef.current.top, false),
        width: 1.5,
        arcType: Cesium.ArcType.NONE,
        material: edge,
        depthFailMaterial: edge.withAlpha(0.7),
      },
    });
  }
}

function updateSkylineChevron(
  Cesium: CesiumModule,
  viewer: CesiumViewer | null,
  eye: { lon: number; lat: number; height: number },
  headingDeg: number,
  halfFovDeg: number,
  rangeM: number,
  _entityId: string,
  geomRef: { current: SkylineAimGeom }
) {
  if (!viewer || viewer.isDestroyed?.()) return;
  geomRef.current = computeSkylineAimGeom(Cesium, eye, headingDeg, halfFovDeg, rangeM);
  ensureSkylineWallEntities(Cesium, viewer, geomRef);
  try {
    viewer.scene.requestRender();
  } catch {
    /* noop */
  }
}

function removeSkylineAimEntities(viewer: CesiumViewer | null) {
  if (!viewer) return;
  for (const id of [
    SKYLINE_WALL_L,
    SKYLINE_WALL_R,
    SKYLINE_WALL_TOP,
    'ggnr-skyline-wall-l',
    'ggnr-skyline-wall-r',
    'ggnr-skyline-wall-top',
    'ggnr-skyline-chevron',
  ]) {
    try {
      viewer.entities.removeById(id);
    } catch {
      /* noop */
    }
  }
}

function applyViewshedSightLine(
  Cesium: CesiumModule,
  viewer: CesiumViewer,
  from: { lon: number; lat: number; height: number } | null,
  to: { lon: number; lat: number; height: number } | null,
  sightLineId: string
): void {
  const glowId = `${sightLineId}-glow`;
  const removeLines = () => {
    try {
      viewer.entities.removeById(sightLineId);
    } catch {
      /* noop */
    }
    try {
      viewer.entities.removeById(glowId);
    } catch {
      /* noop */
    }
  };

  if (!from || !to) {
    removeLines();
    return;
  }

  const eyeH = from.height + 1.6;
  const start = Cesium.Cartesian3.fromDegrees(from.lon, from.lat, eyeH);
  const end = Cesium.Cartesian3.fromDegrees(to.lon, to.lat, to.height);
  const dist = Cesium.Cartesian3.distance(start, end);
  if (!Number.isFinite(dist) || dist < 0.5) {
    removeLines();
    return;
  }

  // 1인칭(시점=카메라)에서 선이 안 보이는 문제 → 시작점을 대상 쪽으로 살짝 이동
  const offsetM = Math.min(Math.max(dist * 0.02, 2.5), 12);
  const dir = Cesium.Cartesian3.normalize(
    Cesium.Cartesian3.subtract(end, start, new Cesium.Cartesian3()),
    new Cesium.Cartesian3()
  );
  const startOffset = Cesium.Cartesian3.add(
    start,
    Cesium.Cartesian3.multiplyByScalar(dir, offsetM, new Cesium.Cartesian3()),
    new Cesium.Cartesian3()
  );
  const positions = [startOffset, end];

  const upsertLine = (
    id: string,
    width: number,
    material: import('cesium').MaterialProperty,
    depthFailMaterial: import('cesium').MaterialProperty
  ) => {
    const existing = viewer.entities.getById(id);
    if (existing?.polyline) {
      existing.polyline.positions = new Cesium.ConstantProperty(positions);
      existing.polyline.width = new Cesium.ConstantProperty(width);
      return;
    }
    viewer.entities.add({
      id,
      polyline: {
        positions,
        width,
        arcType: Cesium.ArcType.NONE,
        material,
        depthFailMaterial,
      },
    });
  };

  upsertLine(
    glowId,
    16,
    new Cesium.PolylineGlowMaterialProperty({
      glowPower: 0.25,
      taperPower: 1.0,
      color: Cesium.Color.fromCssColorString('#38bdf8').withAlpha(0.98),
    }),
    new Cesium.PolylineGlowMaterialProperty({
      glowPower: 0.2,
      taperPower: 1.0,
      color: Cesium.Color.fromCssColorString('#38bdf8').withAlpha(0.85),
    })
  );
  upsertLine(
    sightLineId,
    5,
    new Cesium.PolylineDashMaterialProperty({
      color: Cesium.Color.fromCssColorString('#1d4ed8').withAlpha(0.98),
      dashLength: 18,
    }),
    new Cesium.PolylineDashMaterialProperty({
      color: Cesium.Color.fromCssColorString('#1d4ed8').withAlpha(0.85),
      dashLength: 18,
    })
  );
}

export type CesiumMapRef = {
  /** `tilesetLayerKey(kind, name)` 형식, 예: pnts:mydata / b3dm:mydata */
  flyToTileset: (layerKey: string) => void;
  getCameraView: () => CesiumCameraView | null;
  setCameraView: (view: CesiumCameraView) => void;
  /** 조망권 등 — 클릭 시 월드좌표(+피처) 콜백. null이면 해제 */
  startClickCapture: (onPick: (pick: CesiumWorldPick) => void) => void;
  stopClickCapture: () => void;
  /** 지점 중심으로 건물 규모 확대 (rangeM 기본 70, pitchDeg 기본 -35, headingDeg 기본 0) */
  flyToWorldPosition: (
    lon: number,
    lat: number,
    height: number,
    rangeM?: number,
    pitchDeg?: number,
    headingDeg?: number
  ) => void;
  /** 시점에서 대상을 바라보도록 카메라 맞춤 */
  lookFromTo: (
    from: { lon: number; lat: number; height: number },
    to: { lon: number; lat: number; height: number },
    eyeHeightOffsetM?: number,
    durationSec?: number
  ) => void;
  /** 조망 드래그 모드 잔여 정리 (드래그 방식은 폐기) */
  stopViewshedLookAround: () => void;
  /** 일조량: 4시(어두운 새벽)→21시(밤) 태양·그림자 재생 후 시간대 샘플 반환 */
  startSunlightAnimation: (opts: {
    /** YYYY-MM-DD */
    dateYmd: string;
    eye: { lon: number; lat: number; height: number };
    durationSec?: number;
    onProgress?: (hourFrac: number) => void;
    onComplete?: (samples: SunlightHourSample[]) => void;
  }) => void;
  stopSunlightAnimation: () => void;
  /** 일조 재생만 중단(그림자·조명 유지) */
  pauseSunlightPlayback: () => void;
  /** 선택 날짜·시각으로 태양·그림자 시점을 맞춤 (4~21) */
  seekSunlightTime: (opts: { dateYmd: string; hourFrac: number }) => void;
  setAnalysisMarkers: (markers: CesiumAnalysisMarker[]) => void;
  /** 시점→대상 반투명 파란 점선. null이면 제거 */
  setAnalysisSightLine: (
    from: { lon: number; lat: number; height: number } | null,
    to?: { lon: number; lat: number; height: number } | null
  ) => void;
  /** 마커+점선을 한 프레임에 원자적으로 갱신 (점선 깜빡임 방지) */
  setViewshedOverlay: (
    markers: CesiumAnalysisMarker[],
    eye: { lon: number; lat: number; height: number } | null,
    target: { lon: number; lat: number; height: number } | null
  ) => void;
  /** 직전 캡처 피처를 붉은색으로 강조 + 위치 테두리 링 */
  highlightBuildingSelection: (at?: {
    lon: number;
    lat: number;
    height: number;
  }) => void;
  clearBuildingSelection: () => void;
  clearAnalysisMarkers: () => void;
  /** 스카이라인 방향 조준: 포인터 이동(월드 좌표). null 이면 해제 */
  startMoveCapture: (onMove: (pick: CesiumWorldPick) => void) => void;
  stopMoveCapture: () => void;
  /** 스카이라인 방향 조준 모드(눈높이 평면·부드러운 «<» 선) */
  startSkylineAim: (opts: {
    eye: { lon: number; lat: number; height: number };
    headingDeg?: number;
    halfFovDeg?: number;
    rangeM?: number;
    onHeading?: (headingDeg: number) => void;
  }) => void;
  stopSkylineAim: () => void;
  getSkylineAimHeading: () => number;
  /** 시점 높이 수평 «<» 안내선 (좌·우 시야각) — 정적 표시용 */
  setSkylineAimLines: (
    eye: { lon: number; lat: number; height: number } | null,
    headingDeg?: number,
    halfFovDeg?: number,
    rangeM?: number
  ) => void;
  /** 스카이라인 분석 실행 → 실루엣 + 걸린 건물 강조 */
  runSkylineAnalysis: (opts: {
    eye: { lon: number; lat: number; height: number };
    headingDeg: number;
    fovDeg?: number;
    rangeM?: number;
  }) => Promise<SkylineSilhouette | null>;
  clearSkylineAnalysis: () => void;
  /** 바람길: 높이 격자 → 장애물 우회 간이 흐름장 → 속도 색 유선·입자 (참고용) */
  runWindpathAnalysis: (opts: {
    origin: { lon: number; lat: number; height: number };
    headingDeg: number;
    rangeM?: number;
    onProgress?: (ratio: number) => void;
  }) => Promise<WindpathResult | null>;
  /** 바람길: 정면면적지수 격자 + 최소 저항 경로 (참고용) */
  runWindFrontalAnalysis: (opts: {
    origin: { lon: number; lat: number; height: number };
    headingDeg: number;
    rangeM?: number;
    onProgress?: (ratio: number) => void;
  }) => Promise<WindFrontalResult | null>;
  /** 바람길 표시(흐름·통풍지표) 모두 정리 */
  clearWindpathAnalysis: () => void;
  /** 침수 시뮬레이션: 배수분구 경계 표시·카메라 이동 */
  showFloodDistrict: (rings: [number, number][][]) => void;
  /** 침수 시뮬레이션: 초과 체적만큼 저지대 채우기·수면 표시 (참고용) */
  runFloodFill: (opts: {
    rings: [number, number][][];
    volumeM3: number;
    onProgress?: (ratio: number) => void;
  }) => Promise<FloodFillResult | null>;
  /** DEM 구간 + 절대 수위(m)로 하천·저지대 채움 (첫 샘플 후 격자 캐시) */
  runWaterLevelFill: (opts: {
    west: number;
    south: number;
    east: number;
    north: number;
    levelM: number;
    forceResample?: boolean;
    /** 하천 중심선 시드 (연결 채움) */
    centerline?: [number, number][] | null;
    onProgress?: (ratio: number) => void;
  }) => Promise<FloodFillResult | null>;
  /** 캐시된 격자로 수위만 즉시 갱신 */
  updateWaterLevelFill: (levelM: number) => FloodFillResult | null;
  clearFloodSim: () => void;
  /** 하천 중심선 표시 (없으면 제거) */
  setRiverCenterlineOverlay: (coords: [number, number][] | null) => void;
};

const CesiumMap = forwardRef<CesiumMapRef, CesiumMapProps>(function CesiumMap(
  {
    defaultCenter = null,
    visibleTilesets,
    onTilesetLoadError,
    globeVisible = true,
    meshTilesetZOffsetM = 0,
    cadastralWmsEnabled = false,
    cadastralVisibleTableNames = null,
    backgroundMapId = 'aerial-2022',
    tilesDataSource = 'local',
    terrainDemName = null,
    basemapImageryVisible = true,
    onReady,
    onTileFeaturePick,
  },
  ref
) {
  const containerRef = useRef<HTMLDivElement>(null);
  const viewerRef = useRef<CesiumViewer | null>(null);
  const tilesetsRef = useRef<globalThis.Map<string, Cesium3DTileset>>(new Map());
  const visibleRef = useRef<Set<string>>(new Set());
  const globeVisibleRef = useRef(globeVisible);
  const clickCaptureRef = useRef<((pick: CesiumWorldPick) => void) | null>(null);
  const moveCaptureRef = useRef<((pick: CesiumWorldPick) => void) | null>(null);
  const capturedFeatureRef = useRef<TileFeatureLike | null>(null);
  const buildingHighlightRef = useRef<TileFeatureLike | null>(null);
  const skylineFeatureRefs = useRef<TileFeatureLike[]>([]);
  const skylineHatchIdsRef = useRef<string[]>([]);
  const analysisMarkerIdsRef = useRef<string[]>([]);
  const viewshedLookRemoveRef = useRef<(() => void) | null>(null);
  const viewshedLookCtrlBackupRef = useRef<{ enableInputs: boolean } | null>(null);
  const viewshedOverlayGenRef = useRef(0);
  const cesiumModuleRef = useRef<CesiumModule | null>(null);
  const skylineAimRef = useRef<{
    eye: { lon: number; lat: number; height: number };
    headingDeg: number;
    halfFovDeg: number;
    rangeM: number;
    onHeading?: (headingDeg: number) => void;
  } | null>(null);
  const skylineAimGeomRef = useRef<SkylineAimGeom>({
    left: [],
    right: [],
    top: [],
    minH: [0, 0],
    maxH: [0, 0],
  });
  /** 입체 벽 + 예전 선 id 정리용 */
  const SKYLINE_CHEVRON_ID = 'ggnr-skyline-chevron';
  const SKYLINE_AIM_IDS = [
    SKYLINE_WALL_L,
    SKYLINE_WALL_R,
    SKYLINE_WALL_TOP,
    'ggnr-skyline-wall-l',
    'ggnr-skyline-wall-r',
    'ggnr-skyline-wall-top',
    SKYLINE_CHEVRON_ID,
    'ggnr-skyline-aim-l',
    'ggnr-skyline-aim-r',
    'ggnr-skyline-aim-c',
  ] as const;
  const sunlightAnimCancelRef = useRef(false);
  const sunlightTickHandlerRef = useRef<((...args: unknown[]) => void) | null>(null);
  const sunlightRafRef = useRef<number | null>(null);
  const sunlightEyeRef = useRef<{ lon: number; lat: number; height: number } | null>(null);
  const sunlightLightingBackupRef = useRef<{
    shadows: boolean;
    sunShow: boolean;
    globeLighting: boolean;
    brightnessShift: number;
    dynamicLighting: unknown;
    lightIntensity: number;
    imageryBrightness: number[];
  } | null>(null);
  const SIGHT_LINE_ID = 'ggnr-analysis-sight-line';
  const BUILDING_RING_ID = 'ggnr-analysis-building-ring';
  const skylineCamLockBackupRef = useRef<{ enableInputs: boolean } | null>(null);
  const [viewerReady, setViewerReady] = useState(false);
  const [clickCaptureActive, setClickCaptureActive] = useState(false);
  /** 하이브리드 DEM 격자 — 수위 채움이 건물 메시 대신 DEM 고도를 쓰도록 보관 */
  const demTerrainRef = useRef<{ data: Float32Array; meta: DemGridMeta } | null>(null);
  const RIVER_LINE_ENTITY_ID = 'ggnr-river-centerline';

  const apiRef = useRef<CesiumMapRef>({
    flyToTileset(layerKey: string) {
      const v = viewerRef.current;
      const currentMap = tilesetsRef.current;
      const loadedNames = Array.from(currentMap.keys());
      const t = currentMap.get(layerKey);

      console.info('[CesiumMap] 위치이동 버튼 클릭', {
        로드된_타일_목록: loadedNames,
        이동_대상: layerKey,
        viewer_준비: !!v,
        tileset_존재: !!t,
      });

      if (v && t) {
        safeZoomToTileset(v, t, layerKey);
      } else {
        if (!v) console.warn('[CesiumMap] 위치이동 불가: viewer 미준비');
        if (!t) console.warn('[CesiumMap] 위치이동 불가: 타일 미로드', layerKey);
      }
    },
    getCameraView() {
      const v = viewerRef.current;
      if (!v) return null;
      try {
        const carto = v.camera.positionCartographic;
        if (!carto) return null;
        return {
          lon: (carto.longitude * 180) / Math.PI,
          lat: (carto.latitude * 180) / Math.PI,
          height: carto.height,
          headingDeg: (v.camera.heading * 180) / Math.PI,
          pitchDeg: (v.camera.pitch * 180) / Math.PI,
        };
      } catch {
        return null;
      }
    },
    setCameraView(view) {
      const v = viewerRef.current;
      if (!v) return;
      void getCesium().then((Cesium) => {
        const viewer = viewerRef.current;
        if (!viewer) return;
        viewer.camera.setView({
          destination: Cesium.Cartesian3.fromDegrees(view.lon, view.lat, view.height),
          orientation: {
            heading: Cesium.Math.toRadians(view.headingDeg),
            pitch: Cesium.Math.toRadians(view.pitchDeg),
            roll: 0,
          },
        });
      });
    },
    startClickCapture(onPick) {
      clickCaptureRef.current = onPick;
      setClickCaptureActive(true);
    },
    stopClickCapture() {
      clickCaptureRef.current = null;
      setClickCaptureActive(false);
    },
    flyToWorldPosition(lon, lat, height, rangeM = 70, pitchDeg = -35, headingDeg = 0) {
      void getCesium().then((Cesium) => {
        const viewer = viewerRef.current;
        if (!viewer) return;
        const target = Cesium.Cartesian3.fromDegrees(lon, lat, height);
        const range = Math.max(rangeM, 25);
        viewer.camera.cancelFlight();
        viewer.camera.flyToBoundingSphere(
          new Cesium.BoundingSphere(target, range * 0.35),
          {
            duration: 1.2,
            offset: new Cesium.HeadingPitchRange(
              Cesium.Math.toRadians(headingDeg),
              Cesium.Math.toRadians(pitchDeg),
              range
            ),
          }
        );
      });
    },
    lookFromTo(from, to, eyeHeightOffsetM = 1.6, durationSec = 1.2) {
      void getCesium().then((Cesium) => {
        const viewer = viewerRef.current;
        if (!viewer) return;
        const eyeHeight = from.height + eyeHeightOffsetM;
        const fromC = Cesium.Cartesian3.fromDegrees(from.lon, from.lat, eyeHeight);
        const toC = Cesium.Cartesian3.fromDegrees(to.lon, to.lat, to.height);
        const transform = Cesium.Transforms.eastNorthUpToFixedFrame(fromC);
        const inv = Cesium.Matrix4.inverseTransformation(transform, new Cesium.Matrix4());
        const localTo = Cesium.Matrix4.multiplyByPoint(inv, toC, new Cesium.Cartesian3());
        const heading = Math.atan2(localTo.x, localTo.y);
        const horizontal = Math.sqrt(localTo.x * localTo.x + localTo.y * localTo.y);
        const pitch = Math.atan2(localTo.z, Math.max(horizontal, 1e-6));
        viewer.camera.cancelFlight();
        const duration = Math.max(0, durationSec);
        if (duration <= 0.05) {
          viewer.camera.setView({
            destination: fromC,
            orientation: { heading, pitch, roll: 0 },
          });
          return;
        }
        viewer.camera.flyTo({
          destination: fromC,
          orientation: { heading, pitch, roll: 0 },
          duration,
        });
      });
    },
    stopViewshedLookAround() {
      const viewer = viewerRef.current;
      viewshedLookRemoveRef.current?.();
      viewshedLookRemoveRef.current = null;
      const backup = viewshedLookCtrlBackupRef.current;
      if (viewer && backup && !viewer.isDestroyed?.()) {
        viewer.scene.screenSpaceCameraController.enableInputs = backup.enableInputs;
      }
      viewshedLookCtrlBackupRef.current = null;
    },
    startSunlightAnimation(opts) {
      sunlightAnimCancelRef.current = true;
      if (sunlightRafRef.current != null) {
        cancelAnimationFrame(sunlightRafRef.current);
        sunlightRafRef.current = null;
      }
      void getCesium().then(async (Cesium) => {
        const viewer = viewerRef.current;
        if (!viewer || viewer.isDestroyed?.()) return;
        sunlightAnimCancelRef.current = false;

        if (sunlightTickHandlerRef.current) {
          try {
            viewer.clock.onTick.removeEventListener(sunlightTickHandlerRef.current);
          } catch {
            /* noop */
          }
          sunlightTickHandlerRef.current = null;
        }

        const durationSec = Math.max(opts.durationSec ?? 10, 1);
        const parts = opts.dateYmd.split('-').map(Number);
        const y = parts[0];
        const mo = parts[1];
        const d = parts[2];
        if (!y || !mo || !d) return;

        const scene = viewer.scene;
        sunlightEyeRef.current = opts.eye;

        const imageryBrightness: number[] = [];
        for (let i = 0; i < viewer.imageryLayers.length; i++) {
          imageryBrightness.push(viewer.imageryLayers.get(i).brightness ?? 1);
        }
        if (!sunlightLightingBackupRef.current) {
          sunlightLightingBackupRef.current = {
            shadows: viewer.shadows,
            sunShow: scene.sun?.show ?? false,
            globeLighting: scene.globe.enableLighting,
            brightnessShift: scene.atmosphere?.brightnessShift ?? 0,
            dynamicLighting: scene.atmosphere?.dynamicLighting,
            lightIntensity: scene.light?.intensity ?? 2,
            imageryBrightness,
          };
        }

        viewer.shadows = true;
        viewer.terrainShadows = Cesium.ShadowMode.RECEIVE_ONLY;
        if (viewer.shadowMap) {
          viewer.shadowMap.darkness = 0.45;
          viewer.shadowMap.softShadows = true;
        }
        if (scene.sun) scene.sun.show = true;
        scene.globe.enableLighting = true;
        if (scene.atmosphere) {
          scene.atmosphere.dynamicLighting = Cesium.DynamicAtmosphereLightingType.SUNLIGHT;
        }

        for (const [, tileset] of tilesetsRef.current) {
          try {
            tileset.shadows = Cesium.ShadowMode.ENABLED;
          } catch {
            /* noop */
          }
        }

        const eyePos = Cesium.Cartesian3.fromDegrees(
          opts.eye.lon,
          opts.eye.lat,
          opts.eye.height + 1.6
        );

        const makeLocalDate = (hour: number, minute = 0) =>
          new Date(y, mo - 1, d, hour, minute, 0, 0);

        const sunAltitudeAt = (t: InstanceType<typeof Cesium.JulianDate>): number => {
          try {
            const sunInertial =
              Cesium.Simon1994PlanetaryPositions.computeSunPositionInEarthInertialFrame(t);
            const icrfToFixed = Cesium.Transforms.computeIcrfToFixedMatrix(t);
            if (!icrfToFixed || !sunInertial) return -90;
            const sunFixed = Cesium.Matrix3.multiplyByVector(
              icrfToFixed,
              sunInertial,
              new Cesium.Cartesian3()
            );
            const toSun = Cesium.Cartesian3.normalize(
              Cesium.Cartesian3.subtract(sunFixed, eyePos, new Cesium.Cartesian3()),
              new Cesium.Cartesian3()
            );
            const up = Cesium.Cartesian3.normalize(eyePos, new Cesium.Cartesian3());
            const sinAlt = Cesium.Cartesian3.dot(toSun, up);
            return (Math.asin(Math.max(-1, Math.min(1, sinAlt))) * 180) / Math.PI;
          } catch {
            return -90;
          }
        };

        /** 태양 고도에 따라 밤=깜깜, 일출 후 점점 밝게 */
        const applyDayNightLook = (t: InstanceType<typeof Cesium.JulianDate>) => {
          const alt = sunAltitudeAt(t);
          // 시민박명(~-6°) 아래는 거의 밤, +8° 이상 낮
          let day = 0;
          if (alt <= -6) day = 0;
          else if (alt >= 8) day = 1;
          else day = (alt + 6) / 14;

          if (scene.atmosphere) {
            scene.atmosphere.brightnessShift = -0.95 + day * 0.95;
          }
          if (scene.light) {
            scene.light.intensity = 0.08 + day * 2.2;
          }
          for (let i = 0; i < viewer.imageryLayers.length; i++) {
            const layer = viewer.imageryLayers.get(i);
            layer.brightness = 0.18 + day * 0.82;
          }
          for (const [, tileset] of tilesetsRef.current) {
            try {
              const ibl = (
                tileset as {
                  imageBasedLighting?: {
                    imageBasedLightingFactor?: InstanceType<typeof Cesium.Cartesian2>;
                  };
                }
              ).imageBasedLighting;
              if (ibl) {
                ibl.imageBasedLightingFactor = new Cesium.Cartesian2(0.06 + day * 0.94, 1);
              }
            } catch {
              /* noop */
            }
          }
          if (viewer.shadowMap) {
            viewer.shadowMap.darkness = 0.55 - day * 0.25;
          }
        };

        // 4시(어두운 새벽) → 21시(밤)
        const hourStart = 4;
        const hourEnd = 21;
        const startJd = Cesium.JulianDate.fromDate(makeLocalDate(hourStart, 0));
        const stopJd = Cesium.JulianDate.fromDate(makeLocalDate(hourEnd, 0));
        const spanSec = Math.max(Cesium.JulianDate.secondsDifference(stopJd, startJd), 1);
        const hourSpan = hourEnd - hourStart;

        // 클럭은 시각만 맞추고, 진행은 rAF로 구동 (완료·차트 보장)
        viewer.clock.startTime = startJd.clone();
        viewer.clock.stopTime = stopJd.clone();
        viewer.clock.currentTime = startJd.clone();
        viewer.clock.clockRange = Cesium.ClockRange.CLAMPED;
        viewer.clock.multiplier = 1;
        viewer.clock.shouldAnimate = false;
        viewer.clock.clockStep = Cesium.ClockStep.SYSTEM_CLOCK_MULTIPLIER;
        applyDayNightLook(startJd);

        const sampleAt = (hour: number): SunlightHourSample => {
          // 시계를 바꾸지 않음 — 끝나면 빠른 재재생처럼 보이는 현상 방지
          const t = Cesium.JulianDate.fromDate(makeLocalDate(hour, 0));
          let altitudeDeg = -90;
          let sunny = false;
          try {
            altitudeDeg = sunAltitudeAt(t);
            if (altitudeDeg > 0.5) {
              const sunInertial =
                Cesium.Simon1994PlanetaryPositions.computeSunPositionInEarthInertialFrame(t);
              const icrfToFixed = Cesium.Transforms.computeIcrfToFixedMatrix(t);
              let blocked = false;
              if (icrfToFixed && sunInertial) {
                const sunFixed = Cesium.Matrix3.multiplyByVector(
                  icrfToFixed,
                  sunInertial,
                  new Cesium.Cartesian3()
                );
                const toSun = Cesium.Cartesian3.normalize(
                  Cesium.Cartesian3.subtract(sunFixed, eyePos, new Cesium.Cartesian3()),
                  new Cesium.Cartesian3()
                );
                try {
                  const pickFn = (
                    scene as {
                      pickFromRay?: (
                        r: unknown,
                        objectsToExclude?: unknown,
                        width?: number
                      ) => { position?: import('cesium').Cartesian3 } | undefined;
                    }
                  ).pickFromRay;
                  if (typeof pickFn === 'function') {
                    const ray = new Cesium.Ray(eyePos, toSun);
                    const hit = pickFn.call(scene, ray, undefined, 0.1);
                    if (hit?.position && Cesium.defined(hit.position)) {
                      const hitDist = Cesium.Cartesian3.distance(eyePos, hit.position);
                      if (Number.isFinite(hitDist) && hitDist > 2 && hitDist < 2500) {
                        blocked = true;
                      }
                    }
                  }
                } catch {
                  blocked = false;
                }
              }
              sunny = !blocked;
            }
          } catch {
            altitudeDeg = hour >= 6 && hour <= 18 ? 30 : -10;
            sunny = altitudeDeg > 0;
          }
          return { hour, sunny, altitudeDeg };
        };

        const finishWithSamples = () => {
          if (sunlightAnimCancelRef.current) return;
          // 화면은 21시(밤)에 고정한 채, 차트용 샘플만 조용히 계산
          viewer.clock.currentTime = stopJd.clone();
          applyDayNightLook(stopJd);
          opts.onProgress?.(hourEnd);
          try {
            viewer.scene.requestRender?.();
          } catch {
            /* noop */
          }
          const samples: SunlightHourSample[] = [];
          for (let h = hourStart; h <= hourEnd; h++) {
            samples.push(sampleAt(h));
          }
          if (!sunlightAnimCancelRef.current) {
            opts.onComplete?.(samples);
          }
        };

        const startedAt = performance.now();
        const durationMs = durationSec * 1000;

        const stepFrame = (now: number) => {
          if (sunlightAnimCancelRef.current) {
            sunlightRafRef.current = null;
            return;
          }
          const t01 = Math.min(1, Math.max(0, (now - startedAt) / durationMs));
          const hourFrac = hourStart + t01 * hourSpan;
          const curJd = Cesium.JulianDate.addSeconds(
            startJd,
            t01 * spanSec,
            new Cesium.JulianDate()
          );
          viewer.clock.currentTime = curJd;
          applyDayNightLook(curJd);
          opts.onProgress?.(hourFrac);
          try {
            viewer.scene.requestRender?.();
          } catch {
            /* noop */
          }

          if (t01 >= 1) {
            sunlightRafRef.current = null;
            finishWithSamples();
            return;
          }
          sunlightRafRef.current = requestAnimationFrame(stepFrame);
        };

        opts.onProgress?.(hourStart);
        sunlightRafRef.current = requestAnimationFrame(stepFrame);
      });
    },
    pauseSunlightPlayback() {
      sunlightAnimCancelRef.current = true;
      if (sunlightRafRef.current != null) {
        cancelAnimationFrame(sunlightRafRef.current);
        sunlightRafRef.current = null;
      }
      const viewer = viewerRef.current;
      if (viewer && !viewer.isDestroyed?.()) {
        viewer.clock.shouldAnimate = false;
      }
    },
    seekSunlightTime(opts) {
      void getCesium().then((Cesium) => {
        const viewer = viewerRef.current;
        if (!viewer || viewer.isDestroyed?.()) return;
        const parts = opts.dateYmd.split('-').map(Number);
        const y = parts[0];
        const mo = parts[1];
        const d = parts[2];
        if (!y || !mo || !d) return;
        const hourFrac = Math.min(21, Math.max(4, opts.hourFrac));
        const hour = Math.floor(hourFrac);
        const minute = Math.min(59, Math.round((hourFrac - hour) * 60));
        const jd = Cesium.JulianDate.fromDate(new Date(y, mo - 1, d, hour, minute, 0, 0));
        viewer.clock.currentTime = jd;
        viewer.clock.shouldAnimate = false;

        const eye = sunlightEyeRef.current;
        if (eye && sunlightLightingBackupRef.current) {
          const eyePos = Cesium.Cartesian3.fromDegrees(eye.lon, eye.lat, eye.height + 1.6);
          let alt = -90;
          try {
            const sunInertial =
              Cesium.Simon1994PlanetaryPositions.computeSunPositionInEarthInertialFrame(jd);
            const icrfToFixed = Cesium.Transforms.computeIcrfToFixedMatrix(jd);
            if (icrfToFixed && sunInertial) {
              const sunFixed = Cesium.Matrix3.multiplyByVector(
                icrfToFixed,
                sunInertial,
                new Cesium.Cartesian3()
              );
              const toSun = Cesium.Cartesian3.normalize(
                Cesium.Cartesian3.subtract(sunFixed, eyePos, new Cesium.Cartesian3()),
                new Cesium.Cartesian3()
              );
              const up = Cesium.Cartesian3.normalize(eyePos, new Cesium.Cartesian3());
              alt = (Math.asin(Math.max(-1, Math.min(1, Cesium.Cartesian3.dot(toSun, up)))) * 180) / Math.PI;
            }
          } catch {
            alt = -90;
          }
          let day = 0;
          if (alt <= -6) day = 0;
          else if (alt >= 8) day = 1;
          else day = (alt + 6) / 14;
          const scene = viewer.scene;
          if (scene.atmosphere) scene.atmosphere.brightnessShift = -0.95 + day * 0.95;
          if (scene.light) scene.light.intensity = 0.08 + day * 2.2;
          for (let i = 0; i < viewer.imageryLayers.length; i++) {
            viewer.imageryLayers.get(i).brightness = 0.18 + day * 0.82;
          }
          for (const [, tileset] of tilesetsRef.current) {
            try {
              const ibl = (
                tileset as {
                  imageBasedLighting?: {
                    imageBasedLightingFactor?: InstanceType<typeof Cesium.Cartesian2>;
                  };
                }
              ).imageBasedLighting;
              if (ibl) {
                ibl.imageBasedLightingFactor = new Cesium.Cartesian2(0.06 + day * 0.94, 1);
              }
            } catch {
              /* noop */
            }
          }
          if (viewer.shadowMap) viewer.shadowMap.darkness = 0.55 - day * 0.25;
        }

        try {
          viewer.scene.requestRender?.();
        } catch {
          /* noop */
        }
      });
    },
    stopSunlightAnimation() {
      sunlightAnimCancelRef.current = true;
      if (sunlightRafRef.current != null) {
        cancelAnimationFrame(sunlightRafRef.current);
        sunlightRafRef.current = null;
      }
      void getCesium().then((Cesium) => {
        const viewer = viewerRef.current;
        if (!viewer || viewer.isDestroyed?.()) return;
        viewer.clock.shouldAnimate = false;
        viewer.clock.multiplier = 1;
        if (sunlightTickHandlerRef.current) {
          try {
            viewer.clock.onTick.removeEventListener(sunlightTickHandlerRef.current);
          } catch {
            /* noop */
          }
          sunlightTickHandlerRef.current = null;
        }

        const backup = sunlightLightingBackupRef.current;
        if (backup) {
          viewer.shadows = backup.shadows;
          if (viewer.scene.sun) viewer.scene.sun.show = backup.sunShow;
          viewer.scene.globe.enableLighting = backup.globeLighting;
          if (viewer.scene.atmosphere) {
            viewer.scene.atmosphere.brightnessShift = backup.brightnessShift;
            viewer.scene.atmosphere.dynamicLighting =
              backup.dynamicLighting as typeof viewer.scene.atmosphere.dynamicLighting;
          }
          if (viewer.scene.light) {
            viewer.scene.light.intensity = backup.lightIntensity;
          }
          for (let i = 0; i < viewer.imageryLayers.length; i++) {
            const b = backup.imageryBrightness[i];
            if (typeof b === 'number') viewer.imageryLayers.get(i).brightness = b;
            else viewer.imageryLayers.get(i).brightness = 1;
          }
          for (const [, tileset] of tilesetsRef.current) {
            try {
              const ibl = (
                tileset as {
                  imageBasedLighting?: {
                    imageBasedLightingFactor?: InstanceType<typeof Cesium.Cartesian2>;
                  };
                }
              ).imageBasedLighting;
              if (ibl) {
                ibl.imageBasedLightingFactor = new Cesium.Cartesian2(1, 1);
              }
            } catch {
              /* noop */
            }
          }
          sunlightLightingBackupRef.current = null;
        } else {
          viewer.shadows = false;
          if (viewer.scene.sun) viewer.scene.sun.show = false;
          viewer.scene.globe.enableLighting = false;
        }
        sunlightEyeRef.current = null;

        for (const [, tileset] of tilesetsRef.current) {
          try {
            tileset.shadows = Cesium.ShadowMode.DISABLED;
          } catch {
            /* noop */
          }
        }
      });
    },
    setAnalysisMarkers(markers) {
      void getCesium().then((Cesium) => {
        const viewer = viewerRef.current;
        if (!viewer) return;
        for (const id of analysisMarkerIdsRef.current) {
          try {
            viewer.entities.removeById(id);
          } catch {
            /* noop */
          }
        }
        analysisMarkerIdsRef.current = [];
        for (const m of markers) {
          const id = `ggnr-analysis-${m.id}`;
          viewer.entities.add({
            id,
            position: Cesium.Cartesian3.fromDegrees(m.lon, m.lat, m.height),
            point: {
              pixelSize: 12,
              color: Cesium.Color.fromCssColorString(m.color ?? '#22c55e'),
              outlineColor: Cesium.Color.WHITE,
              outlineWidth: 2,
              disableDepthTestDistance: Number.POSITIVE_INFINITY,
            },
            label: m.label
              ? {
                  text: m.label,
                  font: '12px sans-serif',
                  fillColor: Cesium.Color.WHITE,
                  outlineColor: Cesium.Color.BLACK,
                  outlineWidth: 3,
                  style: Cesium.LabelStyle.FILL_AND_OUTLINE,
                  verticalOrigin: Cesium.VerticalOrigin.BOTTOM,
                  pixelOffset: new Cesium.Cartesian2(0, -14),
                  disableDepthTestDistance: Number.POSITIVE_INFINITY,
                }
              : undefined,
          });
          analysisMarkerIdsRef.current.push(id);
        }
      });
    },
    setAnalysisSightLine(from, to) {
      const gen = ++viewshedOverlayGenRef.current;
      void getCesium().then((Cesium) => {
        if (gen !== viewshedOverlayGenRef.current) return;
        const viewer = viewerRef.current;
        if (!viewer || viewer.isDestroyed?.()) return;
        applyViewshedSightLine(Cesium, viewer, from, to ?? null, SIGHT_LINE_ID);
      });
    },
    setViewshedOverlay(markers, eye, target) {
      const gen = ++viewshedOverlayGenRef.current;
      void getCesium().then((Cesium) => {
        if (gen !== viewshedOverlayGenRef.current) return;
        const viewer = viewerRef.current;
        if (!viewer || viewer.isDestroyed?.()) return;

        for (const id of analysisMarkerIdsRef.current) {
          try {
            viewer.entities.removeById(id);
          } catch {
            /* noop */
          }
        }
        analysisMarkerIdsRef.current = [];
        for (const m of markers) {
          const id = `ggnr-analysis-${m.id}`;
          viewer.entities.add({
            id,
            position: Cesium.Cartesian3.fromDegrees(m.lon, m.lat, m.height),
            point: {
              pixelSize: 12,
              color: Cesium.Color.fromCssColorString(m.color ?? '#22c55e'),
              outlineColor: Cesium.Color.WHITE,
              outlineWidth: 2,
              disableDepthTestDistance: Number.POSITIVE_INFINITY,
            },
            label: m.label
              ? {
                  text: m.label,
                  font: '12px sans-serif',
                  fillColor: Cesium.Color.WHITE,
                  outlineColor: Cesium.Color.BLACK,
                  outlineWidth: 3,
                  style: Cesium.LabelStyle.FILL_AND_OUTLINE,
                  verticalOrigin: Cesium.VerticalOrigin.BOTTOM,
                  pixelOffset: new Cesium.Cartesian2(0, -14),
                  disableDepthTestDistance: Number.POSITIVE_INFINITY,
                }
              : undefined,
          });
          analysisMarkerIdsRef.current.push(id);
        }

        applyViewshedSightLine(Cesium, viewer, eye, target, SIGHT_LINE_ID);
      });
    },
    highlightBuildingSelection(at) {
      void getCesium().then((Cesium) => {
        const viewer = viewerRef.current;
        const prev = buildingHighlightRef.current;
        if (prev && prev !== capturedFeatureRef.current) {
          try {
            prev.color = Cesium.Color.WHITE;
          } catch {
            /* noop */
          }
        }
        if (viewer) {
          try {
            viewer.entities.removeById(BUILDING_RING_ID);
          } catch {
            /* noop */
          }
        }

        // ID 있는 b3dm이면 피처 색도 칠함(향후 배치 ID 타일용). 지금은 원형 링이 기본.
        const feat = capturedFeatureRef.current;
        if (feat && typeof feat.featureId === 'number' && feat.featureId >= 0) {
          try {
            feat.color = Cesium.Color.fromCssColorString('#ef4444').withAlpha(0.9);
          } catch {
            /* noop */
          }
          buildingHighlightRef.current = feat;
        }

        if (viewer && at) {
          try {
            viewer.entities.add({
              id: BUILDING_RING_ID,
              position: Cesium.Cartesian3.fromDegrees(at.lon, at.lat, at.height),
              ellipse: {
                semiMajorAxis: 20,
                semiMinorAxis: 20,
                height: at.height,
                material: Cesium.Color.fromCssColorString('#ef4444').withAlpha(0.28),
                outline: true,
                outlineColor: Cesium.Color.fromCssColorString('#ef4444'),
                outlineWidth: 2,
              },
            });
          } catch {
            /* noop */
          }
          try {
            viewer.scene.requestRender();
          } catch {
            /* noop */
          }
        }
      });
    },
    clearBuildingSelection() {
      void getCesium().then((Cesium) => {
        const feat = buildingHighlightRef.current;
        buildingHighlightRef.current = null;
        capturedFeatureRef.current = null;
        if (feat) {
          try {
            feat.color = Cesium.Color.WHITE;
          } catch {
            /* noop */
          }
        }
        const viewer = viewerRef.current;
        if (!viewer) return;
        try {
          viewer.entities.removeById(BUILDING_RING_ID);
        } catch {
          /* noop */
        }
      });
    },
    clearAnalysisMarkers() {
      const viewer = viewerRef.current;
      if (!viewer) {
        analysisMarkerIdsRef.current = [];
        return;
      }
      for (const id of analysisMarkerIdsRef.current) {
        try {
          viewer.entities.removeById(id);
        } catch {
          /* noop */
        }
      }
      analysisMarkerIdsRef.current = [];
      try {
        viewer.entities.removeById(SIGHT_LINE_ID);
      } catch {
        /* noop */
      }
      try {
        viewer.entities.removeById(`${SIGHT_LINE_ID}-glow`);
      } catch {
        /* noop */
      }
      try {
        viewer.entities.removeById(BUILDING_RING_ID);
      } catch {
        /* noop */
      }
      for (const id of SKYLINE_AIM_IDS) {
        try {
          viewer.entities.removeById(id);
        } catch {
          /* noop */
        }
      }
      void getCesium().then((Cesium) => {
        const feat = buildingHighlightRef.current;
        buildingHighlightRef.current = null;
        capturedFeatureRef.current = null;
        if (feat) {
          try {
            feat.color = Cesium.Color.WHITE;
          } catch {
            /* noop */
          }
        }
      });
    },
    startMoveCapture(onMove) {
      moveCaptureRef.current = onMove;
    },
    stopMoveCapture() {
      moveCaptureRef.current = null;
    },
    startSkylineAim(opts) {
      skylineAimRef.current = {
        eye: opts.eye,
        headingDeg: opts.headingDeg ?? 0,
        halfFovDeg: opts.halfFovDeg ?? 32,
        rangeM: opts.rangeM ?? 320,
        onHeading: opts.onHeading,
      };
      moveCaptureRef.current = null;
      // 조망 점선·글로우 잔여 제거
      try {
        const viewer = viewerRef.current;
        if (viewer) {
          viewer.entities.removeById(SIGHT_LINE_ID);
          viewer.entities.removeById(`${SIGHT_LINE_ID}-glow`);
        }
      } catch {
        /* noop */
      }
      void getCesium().then((Cesium) => {
        cesiumModuleRef.current = Cesium;
        const aim = skylineAimRef.current;
        if (!aim) return;
        updateSkylineChevron(
          Cesium,
          viewerRef.current,
          aim.eye,
          aim.headingDeg,
          aim.halfFovDeg,
          aim.rangeM,
          SKYLINE_CHEVRON_ID,
          skylineAimGeomRef
        );
      });
    },
    stopSkylineAim() {
      // 추적만 중지. 선 제거는 setSkylineAimLines(null) / clear 시
      skylineAimRef.current = null;
    },
    getSkylineAimHeading() {
      return skylineAimRef.current?.headingDeg ?? 0;
    },
    setSkylineAimLines(eye, headingDeg = 0, halfFovDeg = 32, rangeM = 320) {
      void getCesium().then((Cesium) => {
        cesiumModuleRef.current = Cesium;
        const viewer = viewerRef.current;
        if (!viewer || viewer.isDestroyed?.()) return;
        if (!eye) {
          removeSkylineAimEntities(viewer);
          return;
        }
        updateSkylineChevron(
          Cesium,
          viewer,
          eye,
          headingDeg,
          halfFovDeg,
          rangeM,
          SKYLINE_CHEVRON_ID,
          skylineAimGeomRef
        );
      });
    },
    async runSkylineAnalysis(opts) {
      const Cesium = await getCesium();
      const viewer = viewerRef.current;
      if (!viewer || viewer.isDestroyed?.()) return null;

      for (const f of skylineFeatureRefs.current) {
        try {
          f.color = Cesium.Color.WHITE;
        } catch {
          /* noop */
        }
      }
      skylineFeatureRefs.current = [];
      for (const id of skylineHatchIdsRef.current) {
        try {
          viewer.entities.removeById(id);
        } catch {
          /* noop */
        }
      }
      skylineHatchIdsRef.current = [];

      for (const id of SKYLINE_AIM_IDS) {
        try {
          viewer.entities.removeById(id);
        } catch {
          /* noop */
        }
      }
      removeSkylinePolylines(viewer);

      const fovDeg = opts.fovDeg ?? 64;
      const elevMin = -8;
      const elevMax = 55;
      const rangeM = opts.rangeM ?? 20000;
      const eyePos = Cesium.Cartesian3.fromDegrees(
        opts.eye.lon,
        opts.eye.lat,
        opts.eye.height + 1.6
      );
      const lookTarget = destinationCartesian(
        Cesium,
        opts.eye,
        opts.headingDeg,
        120,
        opts.eye.height + 1.6
      );
      const transformLook = Cesium.Transforms.eastNorthUpToFixedFrame(eyePos);
      const invLook = Cesium.Matrix4.inverseTransformation(transformLook, new Cesium.Matrix4());
      const localTo = Cesium.Matrix4.multiplyByPoint(invLook, lookTarget, new Cesium.Cartesian3());
      const camHeading = Math.atan2(localTo.x, localTo.y);
      const horizontal = Math.sqrt(localTo.x * localTo.x + localTo.y * localTo.y);
      const camPitch = Math.atan2(localTo.z, Math.max(horizontal, 1e-6));

      viewer.camera.cancelFlight();
      viewer.camera.setView({
        destination: eyePos,
        orientation: { heading: camHeading, pitch: camPitch, roll: 0 },
      });

      const ctrl = viewer.scene.screenSpaceCameraController;
      if (!skylineCamLockBackupRef.current) {
        skylineCamLockBackupRef.current = { enableInputs: ctrl.enableInputs };
      }
      ctrl.enableInputs = false;

      const tilesBackup = hideBuildingTilesets(tilesetsRef.current.values());

      const profile = await computeSkylineElevProfile(Cesium, viewer, {
        eyePos,
        headingDeg: opts.headingDeg,
        fovDeg,
        rangeM,
        azimuthStepDeg: 1,
        elevMin,
        elevMax,
        sampleTerrain: async () => {
          await waitSceneSettle(viewer, 5);
        },
        sampleBuildings: async () => {
          restoreBuildingTilesets(tilesBackup);
          await waitSceneSettle(viewer, 8);
        },
      });

      // 맵 보조: 히트 점으로 얇은 3D 선(참고용·시점 고정 전제). 본분석은 앙각 차트.
      upsertSkylinePolyline(
        Cesium,
        viewer,
        SKYLINE_LINE_TERRAIN_ID,
        profile.hitsTerrain,
        SKYLINE_COLOR_TERRAIN
      );
      upsertSkylinePolyline(
        Cesium,
        viewer,
        SKYLINE_LINE_BUILDINGS_ID,
        profile.hitsBuildings,
        SKYLINE_COLOR_BUILDINGS
      );

      if (profile.azimuths.length < 2) {
        removeSkylinePolylines(viewer);
        return null;
      }

      const pitches = profile.elevBuildings;
      const screenCurve = profile.elevBuildings.map((p, i) => {
        const t =
          profile.elevBuildings.length <= 1 ? 0.5 : i / (profile.elevBuildings.length - 1);
        const yNorm = 0.55 - ((p - elevMin) / Math.max(elevMax - elevMin, 1e-3)) * 0.4;
        return { x: t, y: Math.min(0.92, Math.max(0.08, yNorm)) };
      });

      return {
        headingDeg: opts.headingDeg,
        fovDeg,
        azimuths: profile.azimuths,
        elevTerrain: profile.elevTerrain,
        elevBuildings: profile.elevBuildings,
        occlusion: profile.occlusion,
        elevMin,
        elevMax,
        pitches,
        pitchMin: elevMin,
        pitchMax: elevMax,
        imageDataUrl: '',
        imageDataUrlTerrain: '',
        imageDataUrlBuildings: '',
        screenCurve,
        buildingFlags: profile.occlusion.map((o) => o > 0.15),
      };
    },
    clearSkylineAnalysis() {
      moveCaptureRef.current = null;
      void getCesium().then((Cesium) => {
        const viewer = viewerRef.current;
        removeSkylinePolylines(viewer);
        for (const f of skylineFeatureRefs.current) {
          try {
            f.color = Cesium.Color.WHITE;
          } catch {
            /* noop */
          }
        }
        skylineFeatureRefs.current = [];
        if (viewer && !viewer.isDestroyed?.()) {
          for (const id of skylineHatchIdsRef.current) {
            try {
              viewer.entities.removeById(id);
            } catch {
              /* noop */
            }
          }
          skylineHatchIdsRef.current = [];
          for (const id of SKYLINE_AIM_IDS) {
            try {
              viewer.entities.removeById(id);
            } catch {
              /* noop */
            }
          }
          const backup = skylineCamLockBackupRef.current;
          if (backup) {
            try {
              viewer.scene.screenSpaceCameraController.enableInputs = backup.enableInputs;
            } catch {
              /* noop */
            }
            skylineCamLockBackupRef.current = null;
          }
        }
      });
    },
    async runWindpathAnalysis(opts) {
      const Cesium = cesiumModuleRef.current;
      const viewer = viewerRef.current;
      if (!Cesium || !viewer || viewer.isDestroyed?.()) return null;
      try {
        viewer.scene.requestRender();
        viewer.render();
      } catch {
        /* noop */
      }
      clearWindFrontalGraphics(viewer);
      try {
        return await runWindFlowAnalysis(Cesium, viewer, opts);
      } catch (e) {
        console.warn('[windpath]', e);
        return null;
      }
    },
    async runWindFrontalAnalysis(opts) {
      const Cesium = cesiumModuleRef.current;
      const viewer = viewerRef.current;
      if (!Cesium || !viewer || viewer.isDestroyed?.()) return null;
      clearWindpathGraphics(viewer);
      try {
        return await runWindFrontalAnalysis(Cesium, viewer, opts);
      } catch (e) {
        console.warn('[windpath-frontal]', e);
        return null;
      }
    },
    clearWindpathAnalysis() {
      const viewer = viewerRef.current;
      clearWindpathGraphics(viewer);
      clearWindFrontalGraphics(viewer);
      try {
        viewer?.scene.requestRender();
      } catch {
        /* noop */
      }
    },
    showFloodDistrict(rings) {
      const Cesium = cesiumModuleRef.current;
      const viewer = viewerRef.current;
      if (!Cesium || !viewer || viewer.isDestroyed?.()) return;
      showFloodDistrict(Cesium, viewer, rings);
    },
    async runFloodFill(opts) {
      const Cesium = cesiumModuleRef.current;
      const viewer = viewerRef.current;
      if (!Cesium || !viewer || viewer.isDestroyed?.()) return null;
      try {
        return await runFloodFill(Cesium, viewer, opts);
      } catch (e) {
        console.warn('[flood-fill]', e);
        return null;
      }
    },
    async runWaterLevelFill(opts) {
      const Cesium = cesiumModuleRef.current;
      const viewer = viewerRef.current;
      if (!Cesium || !viewer || viewer.isDestroyed?.()) return null;
      try {
        const dem = demTerrainRef.current;
        const demSource: WaterLevelDemSource | null = dem
          ? {
              data: dem.data,
              west: dem.meta.west,
              south: dem.meta.south,
              east: dem.meta.east,
              north: dem.meta.north,
              width: dem.meta.width,
              height: dem.meta.height,
              xRes: dem.meta.xRes,
              yRes: dem.meta.yRes,
              nodata: dem.meta.nodata ?? -9999,
            }
          : null;
        return await runWaterLevelFill(Cesium, viewer, { ...opts, demSource });
      } catch (e) {
        console.warn('[water-level-fill]', e);
        return null;
      }
    },
    updateWaterLevelFill(levelM) {
      const Cesium = cesiumModuleRef.current;
      const viewer = viewerRef.current;
      if (!Cesium || !viewer || viewer.isDestroyed?.()) return null;
      try {
        return updateWaterLevelFill(Cesium, viewer, levelM);
      } catch (e) {
        console.warn('[water-level-update]', e);
        return null;
      }
    },
    clearFloodSim() {
      clearFloodGraphics(viewerRef.current);
      clearWaterLevelGridCache(viewerRef.current);
    },
    setRiverCenterlineOverlay(coords) {
      const Cesium = cesiumModuleRef.current;
      const viewer = viewerRef.current;
      if (!viewer || viewer.isDestroyed?.()) return;
      const existing = viewer.entities.getById(RIVER_LINE_ENTITY_ID);
      if (existing) viewer.entities.remove(existing);
      if (!Cesium || !coords || coords.length < 2) {
        viewer.scene.requestRender();
        return;
      }
      const flat = coords.flatMap(([lon, lat]) => [lon, lat]);
      viewer.entities.add({
        id: RIVER_LINE_ENTITY_ID,
        polyline: {
          positions: Cesium.Cartesian3.fromDegreesArray(flat),
          width: 4,
          clampToGround: true,
          material: Cesium.Color.fromCssColorString('#f59e0b').withAlpha(0.95),
        },
      });
      viewer.scene.requestRender();
    },
  });

  globeVisibleRef.current = globeVisible;
  useEffect(() => {
    const v = viewerRef.current;
    if (!v) return;
    v.scene.globe.show = globeVisible;
  }, [globeVisible]);

  /** Ion 월드 지형 유지 + 드론 DEM 구간만 덮어쓰기 (정사 Imagery와 독립) */
  useEffect(() => {
    if (!viewerReady) return;
    const viewer = viewerRef.current;
    if (!viewer) return;
    let cancelled = false;

    const demName = (terrainDemName ?? '').trim();
    const useLocalDem = Boolean(demName) && demName !== 'ion';

    void (async () => {
      try {
        const Cesium = await getCesium();
        if (cancelled || !viewerRef.current) return;

        let baseTerrain: InstanceType<typeof Cesium.TerrainProvider> =
          new Cesium.EllipsoidTerrainProvider();
        try {
          const world = await Promise.race([
            Cesium.createWorldTerrainAsync(),
            new Promise<null>((resolve) => {
              window.setTimeout(() => resolve(null), 4000);
            }),
          ]);
          if (world) baseTerrain = world;
        } catch (err) {
          console.warn('[CesiumMap] Ion 지형 로드 실패:', err);
        }
        if (cancelled || !viewerRef.current) return;

        if (!useLocalDem) {
          demTerrainRef.current = null;
          clearWaterLevelGridCache(viewer);
          viewer.terrainProvider = baseTerrain;
          return;
        }

        const metaRes = await call('', 'POST', {
          service: 'terrainDemService',
          action: 'getTerrainDemMeta',
          params: { name: demName, dataSource: tilesDataSource },
        });
        const meta = (metaRes?.data ?? metaRes) as {
          west?: number;
          south?: number;
          east?: number;
          north?: number;
          width?: number;
          height?: number;
          xRes?: number;
          yRes?: number;
          nodata?: number | null;
        };
        if (
          cancelled ||
          !viewerRef.current ||
          ![meta?.west, meta?.south, meta?.east, meta?.north, meta?.width, meta?.height, meta?.xRes, meta?.yRes].every(
            Number.isFinite
          )
        ) {
          viewer.terrainProvider = baseTerrain;
          return;
        }

        // 격자 1회 바이너리 로드 → 타일마다 /api POST 폭주·Failed to fetch 방지
        let demGrid: Float32Array | null = null;
        try {
          const q = new URLSearchParams({
            name: demName,
            dataSource: tilesDataSource,
          });
          const gridRes = await fetch(`/api/terrain-dem/heightgrid?${q.toString()}`, {
            cache: 'no-store',
          });
          if (gridRes.ok) {
            const ab = await gridRes.arrayBuffer();
            demGrid = new Float32Array(ab);
            const expect = meta.width! * meta.height!;
            if (demGrid.length !== expect) {
              console.warn(
                `[CesiumMap] DEM 격자 길이 불일치 got=${demGrid.length} expect=${expect}`
              );
              demGrid = null;
            }
          } else {
            console.warn('[CesiumMap] DEM 격자 로드 실패', gridRes.status);
          }
        } catch (err) {
          console.warn('[CesiumMap] DEM 격자 로드 오류:', err);
        }
        if (cancelled || !viewerRef.current) return;

        const gridMeta: DemGridMeta = {
          west: meta.west!,
          south: meta.south!,
          east: meta.east!,
          north: meta.north!,
          width: meta.width!,
          height: meta.height!,
          xRes: meta.xRes!,
          yRes: meta.yRes!,
          nodata: meta.nodata ?? -9999,
        };
        demTerrainRef.current = demGrid ? { data: demGrid, meta: gridMeta } : null;
        clearWaterLevelGridCache(viewer);

        const tileW = 65;
        const tileH = 65;
        const hybrid = createHybridDemTerrainProvider({
          Cesium,
          base: baseTerrain,
          demName,
          dataSource: tilesDataSource,
          west: meta.west!,
          south: meta.south!,
          east: meta.east!,
          north: meta.north!,
          tileWidth: tileW,
          tileHeight: tileH,
          fetchDemHeights: async ({ west, south, east, north, width, height }) => {
            if (demGrid) {
              return sampleDemGridToTile(demGrid, gridMeta, {
                west,
                south,
                east,
                north,
                width,
                height,
              });
            }
            // 폴백: 타일 API (드물게만)
            const res = await call('', 'POST', {
              service: 'terrainDemService',
              action: 'getTerrainDemHeightmapTile',
              params: {
                name: demName,
                west,
                south,
                east,
                north,
                width,
                height,
                dataSource: tilesDataSource,
              },
            });
            const payload = (res?.data ?? res) as { heightsBase64?: string };
            const b64 = payload?.heightsBase64;
            if (!b64 || typeof b64 !== 'string') {
              return new Float32Array(width * height).fill(Number.NaN);
            }
            return decodeDemHeightsBase64(b64, width * height);
          },
        });

        if (cancelled || !viewerRef.current) return;
        viewer.terrainProvider = hybrid;

        try {
          await viewer.camera.flyTo({
            destination: Cesium.Rectangle.fromDegrees(
              meta.west!,
              meta.south!,
              meta.east!,
              meta.north!
            ),
            duration: 1.2,
          });
        } catch (err) {
          console.warn('[CesiumMap] DEM 범위 이동 실패:', err);
        }
      } catch (err) {
        console.warn('[CesiumMap] 지형(DEM) 교체 실패:', err);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [viewerReady, terrainDemName, tilesDataSource]);

  useImperativeHandle(ref, () => apiRef.current, []);

  useEffect(() => {
    onReady?.(apiRef.current);
  }, [onReady]);

  /** 스카이라인 조준: canvas pointermove 로 연속 추적 + 일반 moveCapture */
  useEffect(() => {
    if (!viewerReady) return;
    let alive = true;
    let remove: (() => void) | null = null;
    void getCesium().then((Cesium) => {
      cesiumModuleRef.current = Cesium;
      const viewer = viewerRef.current;
      if (!alive || !viewer || viewer.isDestroyed?.()) return;
      const ssh = viewer.screenSpaceEventHandler;
      const canvas = viewer.scene.canvas;

      const headingFromPlane = (
        screenPos: import('cesium').Cartesian2,
        eye: { lon: number; lat: number; height: number }
      ): number | null => {
        const ray = viewer.camera.getPickRay(screenPos);
        if (!ray) return null;
        const eyeH = eye.height + 1.6;
        const eyePos = Cesium.Cartesian3.fromDegrees(eye.lon, eye.lat, eyeH);
        const up = Cesium.Cartesian3.normalize(eyePos, new Cesium.Cartesian3());
        const plane = Cesium.Plane.fromPointNormal(eyePos, up);
        let hit: import('cesium').Cartesian3 | undefined = Cesium.IntersectionTests.rayPlane(
          ray,
          plane
        );
        // 평면과 거의 평행하면 지구 타원체 픽으로 폴백
        if (!hit || !Cesium.defined(hit)) {
          hit = viewer.camera.pickEllipsoid(screenPos, viewer.scene.globe.ellipsoid) ?? undefined;
        }
        if (!hit || !Cesium.defined(hit)) return null;
        const carto = Cesium.Cartographic.fromCartesian(hit);
        const toLon = (carto.longitude * 180) / Math.PI;
        const toLat = (carto.latitude * 180) / Math.PI;
        const φ1 = (eye.lat * Math.PI) / 180;
        const φ2 = (toLat * Math.PI) / 180;
        const Δλ = ((toLon - eye.lon) * Math.PI) / 180;
        const y = Math.sin(Δλ) * Math.cos(φ2);
        const x = Math.cos(φ1) * Math.sin(φ2) - Math.sin(φ1) * Math.cos(φ2) * Math.cos(Δλ);
        if (Math.abs(x) < 1e-12 && Math.abs(y) < 1e-12) return null;
        return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
      };

      const applyAimAtScreen = (screenPos: import('cesium').Cartesian2) => {
        const aim = skylineAimRef.current;
        const v = viewerRef.current;
        if (!aim || !v || v.isDestroyed?.()) return false;
        const hdg = headingFromPlane(screenPos, aim.eye);
        if (hdg == null) return false;
        aim.headingDeg = hdg;
        updateSkylineChevron(
          Cesium,
          v,
          aim.eye,
          hdg,
          aim.halfFovDeg,
          aim.rangeM,
          SKYLINE_CHEVRON_ID,
          skylineAimGeomRef
        );
        aim.onHeading?.(hdg);
        return true;
      };

      const onPointerMove = (e: PointerEvent) => {
        if (!skylineAimRef.current) return;
        const rect = canvas.getBoundingClientRect();
        const x = e.clientX - rect.left;
        const y = e.clientY - rect.top;
        applyAimAtScreen(new Cesium.Cartesian2(x, y));
      };

      const onMove = (movement: { endPosition: import('cesium').Cartesian2 }) => {
        const v = viewerRef.current;
        if (!v || v.isDestroyed?.()) return;

        if (skylineAimRef.current) {
          applyAimAtScreen(movement.endPosition);
          return;
        }

        const cb = moveCaptureRef.current;
        if (!cb) return;
        let cartesian: import('cesium').Cartesian3 | undefined;
        try {
          if (v.scene.pickPositionSupported) {
            cartesian = v.scene.pickPosition(movement.endPosition);
          }
        } catch {
          cartesian = undefined;
        }
        if (!cartesian || !Cesium.defined(cartesian)) {
          const ray = v.camera.getPickRay(movement.endPosition);
          if (ray) {
            cartesian = v.scene.globe.pick(ray, v.scene) ?? undefined;
          }
        }
        if (!cartesian || !Cesium.defined(cartesian)) return;
        try {
          const carto = Cesium.Cartographic.fromCartesian(cartesian);
          cb({
            lon: (carto.longitude * 180) / Math.PI,
            lat: (carto.latitude * 180) / Math.PI,
            height: carto.height,
            feature: null,
          });
        } catch {
          /* noop */
        }
      };

      canvas.addEventListener('pointermove', onPointerMove, { passive: true });
      ssh.setInputAction(onMove, Cesium.ScreenSpaceEventType.MOUSE_MOVE);
      remove = () => {
        canvas.removeEventListener('pointermove', onPointerMove);
        try {
          ssh.removeInputAction(Cesium.ScreenSpaceEventType.MOUSE_MOVE);
        } catch {
          /* noop */
        }
      };
    });
    return () => {
      alive = false;
      remove?.();
    };
  }, [viewerReady]);

  useCesiumBasemapImagery(viewerRef, viewerReady, backgroundMapId, basemapImageryVisible);

  useCadastralWmsImagery(
    viewerRef.current,
    viewerReady,
    cadastralWmsEnabled,
    cadastralVisibleTableNames
  );

  const { pickResult, clearPick } = useCesiumTileFeaturePick(
    viewerRef,
    viewerReady,
    tilesetsRef,
    clickCaptureRef,
    capturedFeatureRef
  );

  useEffect(() => {
    onTileFeaturePick?.(pickResult);
  }, [pickResult, onTileFeaturePick]);

  // ========== 맵 초기화 ==========
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    let cancelled = false;
    /** viewer 생성 직후 · viewerRef 할당 전에 cleanup 이 들어오는 구간 대비 */
    let createdViewer: CesiumViewer | null = null;

    while (container.firstChild) {
      container.removeChild(container.firstChild);
    }

    function destroyViewerInstance(v: CesiumViewer | null | undefined): void {
      if (!v) return;
      try {
        v.destroy();
      } catch {
        /* 이미 destroy 된 인스턴스 등 */
      }
    }

    void (async () => {
      const Cesium = await getCesium();
      if (cancelled) return;

      if (typeof window !== 'undefined' && !(window as any).CESIUM_BASE_URL) {
        const base = (process.env.BASE_PATH ?? '').replace(/\/$/, '');
        (window as any).CESIUM_BASE_URL = `${base}/cesiumStatic`;
      }

      const ionToken = process.env.NEXT_PUBLIC_CESIUM_ION_TOKEN;
      if (ionToken) {
        Cesium.Ion.defaultAccessToken = ionToken;
      }

      // Ion 지형은 네트워크 지연·실패 시 Viewer 생성이 막혀 3D 타일 요청 자체가 안 나간다.
      // 먼저 타원체 지형으로 띄운 뒤, 가능하면 월드 지형으로 교체한다.
      let terrainProvider: InstanceType<typeof Cesium.TerrainProvider> =
        new Cesium.EllipsoidTerrainProvider();
      try {
        const world = await Promise.race([
          Cesium.createWorldTerrainAsync(),
          new Promise<null>((resolve) => {
            window.setTimeout(() => resolve(null), 4000);
          }),
        ]);
        if (world) terrainProvider = world;
      } catch (err) {
        console.warn('[CesiumMap] Ion 지형 생략(타원체 사용):', err);
      }
      if (cancelled) return;

      const viewer = new Cesium.Viewer(container, {
        terrainProvider,
        animation: false,
        timeline: false,
        navigationHelpButton: false,
        sceneModePicker: false,
        baseLayerPicker: false,
        // skyBox 객체가 있으면 backgroundColor가 무시됨(show만 끄는 것으로는 부족). 문서: skyBox false 시 별·태양·달 미추가
        skyBox: false,
        skyAtmosphere: false,
        // 스카이라인 등 canvas 캡처용
        contextOptions: {
          webgl: {
            preserveDrawingBuffer: true,
          },
        },
      });
      createdViewer = viewer;

      if (cancelled) {
        destroyViewerInstance(viewer);
        createdViewer = null;
        return;
      }

      viewerRef.current = viewer;
      const scene = viewer.scene;
      viewer.scene.globe.show = globeVisibleRef.current;
      // 지형/수면(저수지 등)에 가려지지 않도록 끔 → 포인트 클라우드가 지형 아래 있어도 보임
      viewer.scene.globe.depthTestAgainstTerrain = false;

      // 우주/대기: Viewer 옵션으로 skyBox·skyAtmosphere 미생성 → scene.backgroundColor 가 실제로 보임
      scene.backgroundColor = Cesium.Color.BLACK;
      // 타일 사이·해저 등 이미지 없을 때 기본 타일 색이 파란 바다 톤으로 보이는 것 완화
      scene.globe.baseColor = Cesium.Color.BLACK;
      if (scene.skyBox) scene.skyBox.show = false;
      if (scene.skyAtmosphere) scene.skyAtmosphere.show = false;
      if (scene.sun) scene.sun.show = false;
      if (scene.moon) scene.moon.show = false;
      if (scene.fog) scene.fog.enabled = false;
      scene.globe.showGroundAtmosphere = false;
      scene.atmosphere.dynamicLighting = Cesium.DynamicAtmosphereLightingType.NONE;
      scene.atmosphere.brightnessShift = -1.0;
      if (scene.highDynamicRangeSupported) {
        scene.highDynamicRange = false;
      }

      // 포인트 클라우드 최적화
      const pcs = (viewer.scene as any).pointCloudShading;
      if (pcs) {
        pcs.maximumAttenuation = 64;
        pcs.eyeDomeLighting = true;
      }

      const lon = defaultCenter?.lon ?? DEFAULT_CENTER_LON;
      const lat = defaultCenter?.lat ?? DEFAULT_CENTER_LAT;
      const height = defaultCenter?.height ?? DEFAULT_CAMERA_HEIGHT_3D;
      const headingDeg = defaultCenter?.headingDeg;
      const pitchDeg = defaultCenter?.pitchDeg;
      viewer.camera.setView({
        destination: Cesium.Cartesian3.fromDegrees(lon, lat, height),
        ...(typeof headingDeg === 'number' && typeof pitchDeg === 'number'
          ? {
              orientation: {
                heading: Cesium.Math.toRadians(headingDeg),
                pitch: Cesium.Math.toRadians(pitchDeg),
                roll: 0,
              },
            }
          : {}),
      });

      if (cancelled) {
        destroyViewerInstance(viewer);
        if (viewerRef.current === viewer) {
          viewerRef.current = null;
        }
        createdViewer = null;
        return;
      }

      setViewerReady(true);
    })();

    return () => {
      cancelled = true;
      setViewerReady(false);
      viewshedLookRemoveRef.current?.();
      viewshedLookRemoveRef.current = null;
      viewshedLookCtrlBackupRef.current = null;
      const toDestroy = viewerRef.current ?? createdViewer;
      destroyViewerInstance(toDestroy);
      viewerRef.current = null;
      createdViewer = null;

      const el = containerRef.current;
      if (el) {
        while (el.firstChild) {
          el.removeChild(el.firstChild);
        }
      }

      tilesetsRef.current.clear();
    };
    // defaultCenter 변경으로 Viewer 전체를 재생성하지 않음 — 아래 effect에서 카메라만 갱신
    // eslint-disable-next-line react-hooks/exhaustive-deps -- mount once
  }, []);

  /** 기본 시점 변경 시 카메라만 적용 (Viewer 재생성 없음) */
  useEffect(() => {
    if (!viewerReady || !defaultCenter) return;
    const view = {
      lon: defaultCenter.lon,
      lat: defaultCenter.lat,
      height: defaultCenter.height ?? DEFAULT_CAMERA_HEIGHT_3D,
      headingDeg: defaultCenter.headingDeg ?? 0,
      pitchDeg: defaultCenter.pitchDeg ?? -45,
    };
    apiRef.current.setCameraView(view);
  }, [viewerReady, defaultCenter]);

  // ========== 레이어 표시/숨김 및 추가 ==========
  useEffect(() => {
    if (!viewerReady || !viewerRef.current) return;

    const viewer = viewerRef.current;
    const primitives = viewer.scene.primitives;
    const currentMap = tilesetsRef.current;
    const nextVisibleKeys = new Set(
      visibleTilesets.map((e) => tilesetLayerKey(e.kind, e.name))
    );

    viewer.scene.globe.depthTestAgainstTerrain = visibleTilesets.some((entry) => entry.kind === 'b3dm');

    void getCesium().then((Cesium) => {
      for (const [layerKey, tileset] of currentMap) {
        if (getTilesetKindFromLayerKey(layerKey) === 'b3dm') {
          applyTilesetVerticalOffset(Cesium, tileset, meshTilesetZOffsetM);
        }
      }
    });

    // 1. 이미 로드된 타일셋은 show만 토글 (remove/destroy 없이 → 에러 방지, 끄면 화면에서 숨김)
    for (const [layerKey, tileset] of currentMap) {
      const show = nextVisibleKeys.has(layerKey);
      tileset.show = show;
    }
    console.info('[CesiumMap] 타일 표시/숨김', {
      표시할_목록: Array.from(nextVisibleKeys),
      현재_로드된_목록: Array.from(currentMap.keys()),
    });
    visibleRef.current = nextVisibleKeys;

    // 2. 아직 로드 안 된 항목만 추가
    visibleTilesets.forEach(async ({ kind, name }) => {
      const layerKey = tilesetLayerKey(kind, name);
      if (currentMap.has(layerKey)) return;

      const srcSeg = encodeURIComponent(tilesDataSource);
      const url =
        kind === 'pnts'
          ? `/api/3dtiles/${srcSeg}/${encodeURIComponent(name)}/tileset.json`
          : `/api/3dtiles_b3dm/${srcSeg}/${encodeURIComponent(name)}/tileset.json`;

      try {
        const Cesium = await getCesium();
        const tileset = await Cesium.Cesium3DTileset.fromUrl(url, {
          maximumScreenSpaceError: TILESET_MAX_SCREEN_SPACE_ERROR,
          dynamicScreenSpaceError: TILESET_DYNAMIC_SCREEN_SPACE_ERROR,
          foveatedScreenSpaceError: TILESET_FOVEATED_SCREEN_SPACE_ERROR,
          cacheBytes: TILESET_CACHE_BYTES,
          maximumCacheOverflowBytes: TILESET_MAX_CACHE_OVERFLOW_BYTES,
        });

        if (kind === 'pnts') {
          tileset.style = new Cesium.Cesium3DTileStyle({
            pointSize: TILESET_POINT_CLOUD_POINT_SIZE,
          });
        }

        if (!viewerRef.current || !visibleRef.current.has(layerKey)) return;

        primitives.add(tileset);
        currentMap.set(layerKey, tileset);

        console.info('[CesiumMap] 타일 로드 완료', {
          layerKey,
          kind,
          name,
          url,
          로드된_타일_목록: Array.from(currentMap.keys()),
        });

        if (kind === 'b3dm') {
          try {
            // 메시 피처·Model 색 강조가 보이도록
            tileset.colorBlendMode = Cesium.Cesium3DTileColorBlendMode.HIGHLIGHT;
          } catch {
            /* noop */
          }
          const rp = (tileset as { readyPromise?: Promise<Cesium3DTileset> }).readyPromise;
          if (rp) {
            rp.then(() => {
              applyTilesetVerticalOffset(Cesium, tileset, meshTilesetZOffsetM);
            }).catch(() => {});
          } else {
            applyTilesetVerticalOffset(Cesium, tileset, meshTilesetZOffsetM);
          }
        }

        // 포인트 클라우드만 필요 시 지형 위로 조금 올려서 가시성을 확보한다.
        if (kind === 'pnts' && TILESET_HEIGHT_OFFSET_M !== 0) {
          const rp = (tileset as { readyPromise?: Promise<Cesium3DTileset> }).readyPromise;
          if (rp) {
            rp.then(() => {
              const bs = tileset.boundingSphere;
              if (bs?.center) {
                applyTilesetVerticalOffset(Cesium, tileset, TILESET_HEIGHT_OFFSET_M);
                try {
                  const carto = Cesium.Cartographic.fromCartesian(bs.center);
                  const lonDeg = (carto.longitude * 180) / Math.PI;
                  const latDeg = (carto.latitude * 180) / Math.PI;
                  console.info('[CesiumMap] 타일 boundingSphere (로드 검증)', {
                    layerKey,
                    ECEF: { x: bs.center.x, y: bs.center.y, z: bs.center.z },
                    경위도: { longitude: lonDeg, latitude: latDeg, height: carto.height },
                    radius: bs.radius,
                  });
                } catch (_) {}
              }
            }).catch(() => {});
          }
        }
        // 체크 ON 시 카메라 자동 이동 없음 — 십자 버튼(flyToTileset)으로만 이동
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        console.error(`[CesiumMap] ${layerKey} 로드 실패:`, msg);
        onTilesetLoadError?.(layerKey, msg);
      }
    });
  }, [viewerReady, visibleTilesets, meshTilesetZOffsetM, onTilesetLoadError, tilesDataSource]);

  return (
    <div className="relative w-full h-full">
      <div ref={containerRef} style={{ width: '100%', height: '100%' }} />
      {pickResult && !clickCaptureActive && (
        <div
          className="pointer-events-auto absolute bottom-4 right-4 z-[70] max-h-[min(50vh,22rem)] w-[min(22rem,calc(100vw-5rem))] overflow-hidden rounded-md border border-border bg-background/95 text-sm shadow-lg"
          role="dialog"
          aria-label="선택한 3D 객체 속성"
        >
          <div className="flex items-center justify-between gap-2 border-b border-border px-3 py-2">
            <span className="font-medium truncate">
              3D 객체{' '}
              {pickResult.kind === 'b3dm'
                ? '(메시)'
                : pickResult.kind === 'pnts'
                  ? '(포인트)'
                  : ''}
            </span>
            <button
              type="button"
              onClick={() => clearPick()}
              className="shrink-0 rounded px-2 py-0.5 text-xs text-muted-foreground hover:bg-muted hover:text-foreground"
            >
              닫기
            </button>
          </div>
          <div className="max-h-[min(46vh,18rem)] overflow-y-auto px-3 py-2 space-y-2 text-xs">
            {pickResult.datasetName && (
              <p className="text-muted-foreground">
                데이터셋:{' '}
                <span className="font-mono text-foreground">{pickResult.datasetName}</span>
              </p>
            )}
            <p className="text-muted-foreground">
              featureId / batch:{' '}
              <span className="font-mono text-foreground">{pickResult.featureId}</span>
            </p>
            {Object.keys(pickResult.properties).length === 0 ? (
              <p className="text-muted-foreground">
                배치 테이블·메타데이터 속성이 없습니다. (단순 메시 타일일 수 있음)
              </p>
            ) : (
              <dl className="space-y-1.5">
                {Object.entries(pickResult.properties).map(([key, val]) => (
                  <div key={key}>
                    <dt className="font-mono text-[11px] text-muted-foreground">{key}</dt>
                    <dd className="break-all font-mono text-[11px] text-foreground">
                      {formatPickPropertyValue(val)}
                    </dd>
                  </div>
                ))}
              </dl>
            )}
          </div>
          <p className="border-t border-border px-3 py-1.5 text-[10px] text-muted-foreground">
            다른 객체를 클릭하면 선택이 바뀝니다. 하늘·빈 화면 클릭 시 선택이 해제됩니다.
          </p>
        </div>
      )}
    </div>
  );
});

export default CesiumMap;
