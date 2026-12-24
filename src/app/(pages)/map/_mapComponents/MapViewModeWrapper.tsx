'use client';

import { useState, useCallback, useRef, useEffect, useLayoutEffect, useMemo, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import dynamic from 'next/dynamic';
import { useRouter, useSearchParams } from 'next/navigation';
import { cn } from '@/lib/utils';
import { Box, Crosshair, Globe } from 'lucide-react';
import OpenLayersMap from './OpenLayersMap';
import { MapControlPanel, mapControlGroupsForSystem } from './mapControlPanel/mapControlPanel';
import type { MapControlGroup } from './mapControlPanel/mapControlPanel';
import {
  tilesetLayerKey,
  type CesiumMapRef,
  type Visible3DTilesetEntry,
} from '../../3dMap/CesiumMap';
import { useSearchBarOffset } from '../searchBarOffsetContext';
import { call } from '@/lib/api';
import { useMapContext } from './MapContext';
import {
  BackgroundMapSelector,
  defaultBackgroundMapGroups,
  type BackgroundMapGroup,
} from './mapControlPanel/backgroundMapSelector';
import { isAerialBackgroundId } from './layerFactory/backgroundLayerFactory';
import { patchPersistedBackgroundMap } from './hooks/useMapStatePersist';
import { DEFAULT_CAMERA_HEIGHT_3D } from './config/mapDefaults';
import {
  getBuiltin3dDefaultState,
  load3dDefaultState,
  save3dDefaultState,
  type Persisted3dMapState,
} from './config/3dMapDefaultState';
import { MapSplitLayout } from './mapSplit/MapSplitLayout';
import { MAP_SPLIT_CONTROL_RIGHT_MENU_RESERVE_PX } from './mapSplit/mapSplitTypes';
import { useSplitGutterControlOffset } from './mapSplit/useSplitGutterControlOffset';
import { useStreetViewSecondary } from '../_mapContents/streetView/useStreetViewSecondary';
import { useMapSplitSecondary } from '../_mapContents/mapSplit/useMapSplitSecondary';
import { AerialViewLayerPanel } from '../_mapContents/aerialView/AerialViewLayerPanel';
import type { GgnrDataSource } from '@/lib/ggnrDataSource';
import ViewshedAnalysisPanel from '../_mapContents/viewshedAnalysis/ViewshedAnalysisPanel';
import ViewshedMiniMap2d from '../_mapContents/viewshedAnalysis/ViewshedMiniMap2d';
import { useViewshedAnalysis } from '../_mapContents/viewshedAnalysis/useViewshedAnalysis';
import SunlightAnalysisPanel from '../_mapContents/sunlightAnalysis/SunlightAnalysisPanel';
import SunlightDateModal from '../_mapContents/sunlightAnalysis/SunlightDateModal';
import SunlightChartPanel from '../_mapContents/sunlightAnalysis/SunlightChartPanel';
import SunlightTimelinePanel from '../_mapContents/sunlightAnalysis/SunlightTimelinePanel';
import { useSunlightAnalysis } from '../_mapContents/sunlightAnalysis/useSunlightAnalysis';
import SkylineAnalysisPanel from '../_mapContents/skylineAnalysis/SkylineAnalysisPanel';
import SkylineSilhouettePanel from '../_mapContents/skylineAnalysis/SkylineSilhouettePanel';
import { useSkylineAnalysis } from '../_mapContents/skylineAnalysis/useSkylineAnalysis';
import WindpathAnalysisPanel from '../_mapContents/windpathAnalysis/WindpathAnalysisPanel';
import WindpathResultPanel from '../_mapContents/windpathAnalysis/WindpathResultPanel';
import { useWindpathAnalysis } from '../_mapContents/windpathAnalysis/useWindpathAnalysis';
import FloodSimPanel from '../_mapContents/floodSim/FloodSimPanel';
import FloodSimResultPanel from '../_mapContents/floodSim/FloodSimResultPanel';
import { useFloodSim } from '../_mapContents/floodSim/useFloodSim';
import { useShootingRequestUiEnabled } from '../_mapContents/shootingRequest/useShootingRequestUiEnabled';
import {
  ODOR_ADMIN_V2_SYSTEM_KEY,
  ODOR_DASHBOARD_V2_OPENED_KEY,
} from '../_mapContents/odorDashboardV2/odorDashboardConfig';
import { OdorSidebarMapPeek } from '../_mapContents/odorDashboardV2/OdorSidebarMapPeek';

/** 3D 오른쪽 패널에서 다중 토글 허용 id (OpenLayers MULTI_SELECT_IDS 와 동일 계열) */
const MULTI_SELECT_CONTROLS_3D = ['cadastral', 'thematic-map'] as const;

const TILES_DATA_SOURCE_LS_KEY = 'ggnr_3d_tiles_data_source';

/** 3D 패널 하단 분석 메뉴 (기능 본문은 추후) */
const ANALYSIS_MENU_3D = [
  { id: 'viewshed', label: '조망권분석' },
  { id: 'sunlight', label: '일조량분석' },
  { id: 'skyline', label: '스카이라인 분석' },
  { id: 'windpath', label: '바람길분석' },
  { id: 'flood', label: '침수 시뮬레이션' },
  { id: 'earthwork', label: '토공량분석' },
] as const;

type AnalysisMenu3dId = (typeof ANALYSIS_MENU_3D)[number]['id'];

function readInitialTilesDataSource(): GgnrDataSource {
  if (typeof window === 'undefined') return 'local';
  try {
    const v = window.localStorage.getItem(TILES_DATA_SOURCE_LS_KEY);
    return v === 'nas' ? 'nas' : 'local';
  } catch {
    return 'local';
  }
}

/** odorAdminV2 통합현황 기본 진입 — opened 비어 있어도 곧 대시보드로 채워짐 */
function isOdorLiveDashboardOpen(systemKey: string, openedParam: string | null): boolean {
  if (systemKey !== ODOR_ADMIN_V2_SYSTEM_KEY) return false;
  const opened = (openedParam ?? '').split(',').filter(Boolean);
  return opened.length === 0 || opened.includes(ODOR_DASHBOARD_V2_OPENED_KEY);
}

const CesiumMap = dynamic(() => import('../../3dMap/CesiumMap'), { ssr: false });

/** 3D 타일: 3dtiles_pnts/<데이터셋> | 3dtiles_b3dm/<데이터셋> */

type MapStartView = {
  lon: number;
  lat: number;
  height?: number;
  headingDeg?: number;
  pitchDeg?: number;
};

export default function MapViewModeWrapper({
  defaultCenter = null,
  projectName,
  show3dMap = true,
}: {
  defaultCenter?: { lon: number; lat: number } | null;
  projectName?: string;
  /** 3D 전환 버튼·Cesium 모드 노출 (기본 true — 기존 master 동작 유지) */
  show3dMap?: boolean;
}) {
  const [viewMode, setViewMode] = useState<'2d' | '3d'>('2d');
  /** 3D 타일 루트: local(D:) / nas(UNC) — 목록·타일 URL 공통 */
  const [tilesDataSource, setTilesDataSource] = useState<GgnrDataSource>('local');
  /** 서버가 실제로 읽은 데이터 루트 (선택 동작 확인용) */
  const [tilesDataBaseDir, setTilesDataBaseDir] = useState<string>('');
  /** 지형 DEM: ion | terrain/<이름> */
  const [terrainDemName, setTerrainDemName] = useState<string>('ion');
  const [terrainDemNames, setTerrainDemNames] = useState<string[]>([]);
  const [terrainDemLoading, setTerrainDemLoading] = useState(false);
  const [terrainDemMeta, setTerrainDemMeta] = useState<{
    west: number;
    south: number;
    east: number;
    north: number;
    elevationMin?: number;
    elevationMax?: number;
  } | null>(null);
  const [waterLevelM, setWaterLevelM] = useState<number>(55);
  const waterLevelRef = useRef(waterLevelM);
  waterLevelRef.current = waterLevelM;
  /** 하천 중심선 [lon,lat] — 연결 채움 시드 */
  const [riverCenterline, setRiverCenterline] = useState<[number, number][]>([]);
  const riverCenterlineRef = useRef<[number, number][]>([]);
  riverCenterlineRef.current = riverCenterline;
  const [riverLineDrawing, setRiverLineDrawing] = useState(false);
  const [riverLineSaving, setRiverLineSaving] = useState(false);
  const [riverLineHint, setRiverLineHint] = useState<string | null>(null);
  const [waterFillBusy, setWaterFillBusy] = useState(false);
  const [waterFillHint, setWaterFillHint] = useState<string | null>(null);
  /** 3D 분석 메뉴 선택 (메뉴만 — 동작은 추후) */
  const [activeAnalysis3d, setActiveAnalysis3d] = useState<AnalysisMenu3dId | null>(null);
  const [pntsTilesetNames, setPntsTilesetNames] = useState<string[]>([]);
  const [meshTilesetNames, setMeshTilesetNames] = useState<string[]>([]);
  const [tilesetNamesLoading, setTilesetNamesLoading] = useState(false);
  const [pntsTilesetEnabled, setPntsTilesetEnabled] = useState<Record<string, boolean>>({});
  const [meshTilesetEnabled, setMeshTilesetEnabled] = useState<Record<string, boolean>>({});
  const [tilesetError, setTilesetError] = useState<string | null>(null);
  const [globeVisible, setGlobeVisible] = useState(true);
  const [pointCloudCategoryEnabled, setPointCloudCategoryEnabled] = useState(true);
  const [meshCategoryEnabled, setMeshCategoryEnabled] = useState(true);
  const [meshTilesetZOffsetM, setMeshTilesetZOffsetM] = useState(0);
  const [meshTilesetZOffsetInput, setMeshTilesetZOffsetInput] = useState('0');
  const [default3dSavedHint, setDefault3dSavedHint] = useState<string | null>(null);
  /** 3D 오른쪽 패널 활성 컨트롤 id (지적도 WMS 등) */
  const [activeControls3d, setActiveControls3d] = useState<string[]>([]);
  /** 3D 배경: 2D에서 마지막으로 쓴 mapBackgroundMapIdRef 와 동기화 */
  const [cesiumBackgroundMapId, setCesiumBackgroundMapId] = useState('aerial-2022');
  const [backgroundMapGroups3d, setBackgroundMapGroups3d] =
    useState<BackgroundMapGroup[]>(defaultBackgroundMapGroups);
  const [isBackgroundPanelExiting3d, setIsBackgroundPanelExiting3d] = useState(false);
  const [isAerialViewPanelExiting3d, setIsAerialViewPanelExiting3d] = useState(false);
  const [mapControlPortalReady3d, setMapControlPortalReady3d] = useState(false);
  const [aerialViewCheckedIds3d, setAerialViewCheckedIds3d] = useState<Set<string>>(() => new Set());
  const [default3dView, setDefault3dView] = useState<MapStartView | null>(
    defaultCenter ? { ...defaultCenter, height: DEFAULT_CAMERA_HEIGHT_3D } : null
  );
  const cesiumMapRef = useRef<CesiumMapRef>(null);
  const [cesiumApiEpoch, setCesiumApiEpoch] = useState(0);
  const preferredMeshNamesRef = useRef<string[]>([]);
  const preferredPntsNamesRef = useRef<string[]>([]);
  const default3dViewRef = useRef<MapStartView | null>(default3dView);
  const appliedInitial3dCameraRef = useRef(false);
  default3dViewRef.current = default3dView;
  const viewshedActive = viewMode === '3d' && activeAnalysis3d === 'viewshed';
  const sunlightActive = viewMode === '3d' && activeAnalysis3d === 'sunlight';
  const skylineActive = viewMode === '3d' && activeAnalysis3d === 'skyline';
  const windpathActive = viewMode === '3d' && activeAnalysis3d === 'windpath';
  const viewshed = useViewshedAnalysis(viewshedActive, cesiumMapRef, cesiumApiEpoch);
  const sunlight = useSunlightAnalysis(sunlightActive, cesiumMapRef, cesiumApiEpoch);
  const skyline = useSkylineAnalysis(skylineActive, cesiumMapRef, cesiumApiEpoch);
  const windpath = useWindpathAnalysis(windpathActive, cesiumMapRef, cesiumApiEpoch);
  const floodActive = viewMode === '3d' && activeAnalysis3d === 'flood';
  const flood = useFloodSim(floodActive, cesiumMapRef, cesiumApiEpoch);
  const { leftPx, topPx } = useSearchBarOffset();
  const mapContext = useMapContext();
  const router = useRouter();
  const searchParams = useSearchParams();
  const systemKey = searchParams.get('system') ?? '';
  /**
   * 통합현황 콜드 스타트 — 본지도 마운트 지연.
   * 다른 메뉴로 한 번이라도 나가면 이후에는 유지(스트립 비침용).
   */
  const odorLiveDashboardOpen = isOdorLiveDashboardOpen(
    systemKey,
    searchParams.get('opened')
  );
  const mainMapBootedRef = useRef(!odorLiveDashboardOpen);
  if (!odorLiveDashboardOpen) {
    mainMapBootedRef.current = true;
  }
  const showMainMap = mainMapBootedRef.current;
  const mapChromeSuppressed = mapContext?.mapChromeSuppressed ?? false;
  const uavEnabledInProject = useShootingRequestUiEnabled();
  const mapControlGroups3d = useMemo(
    (): MapControlGroup[] => mapControlGroupsForSystem(systemKey, uavEnabledInProject),
    [systemKey, uavEnabledInProject]
  );

  /** 프로젝트 3D 기본상태(로컬스토리지·내장) 적용 */
  useEffect(() => {
    const saved = load3dDefaultState(projectName);
    if (!saved) {
      setTilesDataSource(readInitialTilesDataSource());
      setDefault3dView(defaultCenter ? { ...defaultCenter, height: DEFAULT_CAMERA_HEIGHT_3D } : null);
      return;
    }
    preferredMeshNamesRef.current = saved.enabledMeshNames;
    preferredPntsNamesRef.current = saved.enabledPntsNames;
    setTilesDataSource(saved.tilesDataSource);
    setPointCloudCategoryEnabled(saved.pointCloudCategoryEnabled);
    setMeshCategoryEnabled(saved.meshCategoryEnabled);
    setMeshTilesetZOffsetM(saved.meshTilesetZOffsetM);
    setMeshTilesetZOffsetInput(String(saved.meshTilesetZOffsetM));
    setDefault3dView({ ...saved.camera });
    try {
      window.localStorage.setItem(TILES_DATA_SOURCE_LS_KEY, saved.tilesDataSource);
    } catch {
      /* ignore */
    }
  }, [projectName]);

  useEffect(() => {
    const saved = load3dDefaultState(projectName);
    if (saved?.camera) return;
    setDefault3dView(defaultCenter ? { ...defaultCenter, height: DEFAULT_CAMERA_HEIGHT_3D } : null);
  }, [defaultCenter, projectName]);

  /** 프로젝트에서 3D 미사용이면 항상 2D */
  useEffect(() => {
    if (!show3dMap && viewMode === '3d') setViewMode('2d');
  }, [show3dMap, viewMode]);

  useEffect(() => {
    setMapControlPortalReady3d(true);
  }, []);

  useEffect(() => {
    if (!isAerialViewPanelExiting3d) return;
    const t = setTimeout(() => setIsAerialViewPanelExiting3d(false), 400);
    return () => clearTimeout(t);
  }, [isAerialViewPanelExiting3d]);

  const fetch3DTilesetDirs = useCallback(async () => {
    setTilesetNamesLoading(true);
    setTilesetError(null);
    try {
      const [pntsRes, b3dmRes] = await Promise.all([
        call('', 'POST', {
          service: 'fileManagerService',
          action: 'list3DTilesetDirs',
          params: { dataSource: tilesDataSource },
        }),
        call('', 'POST', {
          service: 'fileManagerService',
          action: 'list3DB3dmTilesetDirs',
          params: { dataSource: tilesDataSource },
        }),
      ]);
      const pntsData = pntsRes?.data ?? pntsRes;
      const b3dmData = b3dmRes?.data ?? b3dmRes;
      const pntsDirs = Array.isArray(pntsData?.directories) ? pntsData.directories : [];
      const b3dmDirs = Array.isArray(b3dmData?.directories) ? b3dmData.directories : [];
      const baseFromApi =
        (typeof b3dmData?.baseDir === 'string' && b3dmData.baseDir) ||
        (typeof pntsData?.baseDir === 'string' && pntsData.baseDir) ||
        '';
      setTilesDataBaseDir(baseFromApi);
      setPntsTilesetNames(pntsDirs);
      setMeshTilesetNames(b3dmDirs);
      setPntsTilesetEnabled(() => {
        const preferred = new Set(preferredPntsNamesRef.current);
        const next: Record<string, boolean> = {};
        pntsDirs.forEach((name: string) => {
          next[name] = preferred.size > 0 ? preferred.has(name) : false;
        });
        return next;
      });
      setMeshTilesetEnabled(() => {
        const preferred = new Set(preferredMeshNamesRef.current);
        const next: Record<string, boolean> = {};
        b3dmDirs.forEach((name: string) => {
          next[name] = preferred.size > 0 ? preferred.has(name) : false;
        });
        return next;
      });
    } catch {
      setPntsTilesetNames([]);
      setMeshTilesetNames([]);
      setTilesDataBaseDir('');
    } finally {
      setTilesetNamesLoading(false);
    }
  }, [tilesDataSource]);

  const fetchTerrainDemDirs = useCallback(async () => {
    setTerrainDemLoading(true);
    try {
      const res = await call('', 'POST', {
        service: 'terrainDemService',
        action: 'listTerrainDemDatasets',
        params: { dataSource: tilesDataSource },
      });
      const data = res?.data ?? res;
      const dirs = Array.isArray(data?.directories) ? data.directories : [];
      setTerrainDemNames(dirs);
      setTerrainDemName((prev) =>
        prev !== 'ion' && dirs.includes(prev) ? prev : prev === 'ion' ? 'ion' : 'ion'
      );
    } catch {
      setTerrainDemNames([]);
    } finally {
      setTerrainDemLoading(false);
    }
  }, [tilesDataSource]);

  useEffect(() => {
    if (terrainDemName === 'ion') {
      setTerrainDemMeta(null);
      setWaterFillHint(null);
      return;
    }
    let cancelled = false;
    void (async () => {
      try {
        const res = await call('', 'POST', {
          service: 'terrainDemService',
          action: 'getTerrainDemMeta',
          params: { name: terrainDemName, dataSource: tilesDataSource },
        });
        if (cancelled) return;
        const meta = (res?.data ?? res) as {
          west?: number;
          south?: number;
          east?: number;
          north?: number;
          elevationMin?: number;
          elevationMax?: number;
        };
        if (
          ![meta?.west, meta?.south, meta?.east, meta?.north].every((v) =>
            Number.isFinite(v as number)
          )
        ) {
          setTerrainDemMeta(null);
          return;
        }
        setTerrainDemMeta({
          west: meta.west!,
          south: meta.south!,
          east: meta.east!,
          north: meta.north!,
          elevationMin: meta.elevationMin,
          elevationMax: meta.elevationMax,
        });
        if (Number.isFinite(meta.elevationMin)) {
          setWaterLevelM(Math.round((meta.elevationMin! + 3) * 10) / 10);
        }
      } catch {
        if (!cancelled) setTerrainDemMeta(null);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [terrainDemName, tilesDataSource]);

  const applyWaterLevelHint = useCallback((result: { levelM: number; maxDepthM: number; floodedAreaM2: number } | null | undefined) => {
    if (!result) {
      if (riverCenterlineRef.current.length < 2) {
        setWaterFillHint('하천 중심선을 그린 뒤 저장하면, 선을 따라 연결 채움됩니다.');
        return;
      }
      setWaterFillHint('채울 구간이 없습니다. 수위를 높이거나 중심선 위치를 확인하세요.');
      return;
    }
    setWaterFillHint(
      `수위 ${result.levelM.toFixed(1)} m · 최대수심 ${result.maxDepthM.toFixed(1)} m · 면적 약 ${Math.round(result.floodedAreaM2)} ㎡`
    );
  }, []);

  const handleWaterLevelFill = useCallback(
    async (opts?: { forceResample?: boolean; level?: number }) => {
      if (!terrainDemMeta) return;
      const line = riverCenterlineRef.current;
      if (line.length < 2) {
        setWaterFillHint('하천 중심선을 그린 뒤 저장하면, 선을 따라 연결 채움됩니다.');
        return;
      }
      const level = opts?.level ?? waterLevelRef.current;
      if (!Number.isFinite(level)) return;
      setWaterFillBusy(true);
      try {
        await cesiumMapRef.current?.runWaterLevelFill({
          west: terrainDemMeta.west,
          south: terrainDemMeta.south,
          east: terrainDemMeta.east,
          north: terrainDemMeta.north,
          levelM: level,
          forceResample: opts?.forceResample,
          centerline: line,
        });
        const latest = waterLevelRef.current;
        const painted =
          Number.isFinite(latest) && latest !== level
            ? cesiumMapRef.current?.updateWaterLevelFill(latest)
            : cesiumMapRef.current?.updateWaterLevelFill(level);
        applyWaterLevelHint(painted);
      } catch {
        setWaterFillHint('수면 표시에 실패했습니다.');
      } finally {
        setWaterFillBusy(false);
      }
    },
    [terrainDemMeta, applyWaterLevelHint]
  );

  const handleWaterLevelLive = useCallback(
    (level: number) => {
      setWaterLevelM(level);
      if (!terrainDemMeta || !Number.isFinite(level)) return;
      if (riverCenterlineRef.current.length < 2) {
        setWaterFillHint('하천 중심선을 그린 뒤 저장하면, 선을 따라 연결 채움됩니다.');
        return;
      }
      const fast = cesiumMapRef.current?.updateWaterLevelFill(level);
      if (fast) {
        applyWaterLevelHint(fast);
        return;
      }
      if (!waterFillBusy) void handleWaterLevelFill({ level });
    },
    [terrainDemMeta, applyWaterLevelHint, handleWaterLevelFill, waterFillBusy]
  );

  const handleWaterLevelClear = useCallback(() => {
    cesiumMapRef.current?.clearFloodSim();
    setWaterFillHint(null);
  }, []);

  const stopRiverLineDraw = useCallback(() => {
    cesiumMapRef.current?.stopClickCapture();
    setRiverLineDrawing(false);
  }, []);

  const startRiverLineDraw = useCallback(() => {
    setRiverLineHint('지도를 클릭해 하천 중심점을 찍으세요. 완료 후 «저장»을 누르세요.');
    setRiverCenterline([]);
    riverCenterlineRef.current = [];
    cesiumMapRef.current?.setRiverCenterlineOverlay(null);
    cesiumMapRef.current?.clearFloodSim();
    setWaterFillHint(null);
    setRiverLineDrawing(true);
    cesiumMapRef.current?.startClickCapture((pick) => {
      const next: [number, number] = [pick.lon, pick.lat];
      const merged = [...riverCenterlineRef.current, next];
      riverCenterlineRef.current = merged;
      setRiverCenterline(merged);
      cesiumMapRef.current?.setRiverCenterlineOverlay(merged);
      setRiverLineHint(`점 ${merged.length}개 · 완료 후 «저장»`);
    });
  }, []);

  const undoRiverLinePoint = useCallback(() => {
    const merged = riverCenterlineRef.current.slice(0, -1);
    riverCenterlineRef.current = merged;
    setRiverCenterline(merged);
    cesiumMapRef.current?.setRiverCenterlineOverlay(merged.length >= 2 ? merged : null);
    setRiverLineHint(merged.length ? `점 ${merged.length}개` : '점을 찍어 주세요.');
  }, []);

  const saveRiverCenterline = useCallback(async () => {
    if (terrainDemName === 'ion') return;
    const coords = riverCenterlineRef.current;
    if (coords.length < 2) {
      setRiverLineHint('점 2개 이상 필요합니다.');
      return;
    }
    setRiverLineSaving(true);
    try {
      await call('', 'POST', {
        service: 'terrainDemService',
        action: 'saveRiverCenterline',
        params: {
          name: terrainDemName,
          coordinates: coords,
          dataSource: tilesDataSource,
        },
      });
      stopRiverLineDraw();
      setRiverLineHint(`저장됨 · terrain/…/river_centerline.geojson (${coords.length}점)`);
      void handleWaterLevelFill({ forceResample: true });
    } catch {
      setRiverLineHint('저장에 실패했습니다.');
    } finally {
      setRiverLineSaving(false);
    }
  }, [terrainDemName, tilesDataSource, stopRiverLineDraw, handleWaterLevelFill]);

  const deleteRiverCenterline = useCallback(async () => {
    if (terrainDemName === 'ion') return;
    stopRiverLineDraw();
    try {
      await call('', 'POST', {
        service: 'terrainDemService',
        action: 'deleteRiverCenterline',
        params: { name: terrainDemName, dataSource: tilesDataSource },
      });
    } catch {
      /* ignore */
    }
    setRiverCenterline([]);
    riverCenterlineRef.current = [];
    cesiumMapRef.current?.setRiverCenterlineOverlay(null);
    cesiumMapRef.current?.clearFloodSim();
    setRiverLineHint('하천 중심선을 삭제했습니다.');
    setWaterFillHint('하천 중심선을 그린 뒤 저장하면, 선을 따라 연결 채움됩니다.');
  }, [terrainDemName, tilesDataSource, stopRiverLineDraw]);

  // DEM 선택 시 저장된 하천 중심선 로드
  useEffect(() => {
    if (terrainDemName === 'ion') {
      stopRiverLineDraw();
      setRiverCenterline([]);
      riverCenterlineRef.current = [];
      cesiumMapRef.current?.setRiverCenterlineOverlay(null);
      cesiumMapRef.current?.clearFloodSim();
      setWaterFillHint(null);
      setRiverLineHint(null);
      return;
    }
    let cancelled = false;
    void (async () => {
      try {
        const res = await call('', 'POST', {
          service: 'terrainDemService',
          action: 'getRiverCenterline',
          params: { name: terrainDemName, dataSource: tilesDataSource },
        });
        if (cancelled) return;
        const data = (res?.data ?? res) as { coordinates?: [number, number][]; exists?: boolean };
        const coords = Array.isArray(data?.coordinates) ? data.coordinates : [];
        const ok = coords.length >= 2;
        setRiverCenterline(ok ? coords : []);
        riverCenterlineRef.current = ok ? coords : [];
        cesiumMapRef.current?.setRiverCenterlineOverlay(ok ? coords : null);
        setRiverLineHint(
          ok
            ? `저장된 중심선 ${coords.length}점`
            : '하천 바닥을 따라 중심선을 그려 저장하세요.'
        );
      } catch {
        if (!cancelled) {
          setRiverCenterline([]);
          riverCenterlineRef.current = [];
          setRiverLineHint('중심선 로드 실패');
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [terrainDemName, tilesDataSource, stopRiverLineDraw]);

  // 중심선·DEM 준비 후 수위 미리보기
  useEffect(() => {
    if (viewMode !== '3d' || terrainDemName === 'ion' || !terrainDemMeta) return;
    if (riverCenterline.length < 2) return;
    cesiumMapRef.current?.clearFloodSim();
    const t = window.setTimeout(() => {
      void handleWaterLevelFill({ forceResample: true });
    }, 2500);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- DEM·중심선 전환 시
  }, [
    viewMode,
    terrainDemName,
    terrainDemMeta?.west,
    terrainDemMeta?.south,
    terrainDemMeta?.east,
    terrainDemMeta?.north,
    riverCenterline,
  ]);

  useEffect(() => {
    if (viewMode === '3d') {
      fetch3DTilesetDirs();
      fetchTerrainDemDirs();
    }
  }, [viewMode, fetch3DTilesetDirs, fetchTerrainDemDirs]);

  /** 현재 3D 패널·카메라 상태를 프로젝트 기본으로 저장 */
  const handleSaveCurrentAs3dDefault = useCallback(() => {
    const cam =
      cesiumMapRef.current?.getCameraView() ??
      (default3dView
        ? {
            lon: default3dView.lon,
            lat: default3dView.lat,
            height: default3dView.height ?? DEFAULT_CAMERA_HEIGHT_3D,
            headingDeg: default3dView.headingDeg ?? 0,
            pitchDeg: default3dView.pitchDeg ?? -45,
          }
        : getBuiltin3dDefaultState(projectName)?.camera);
    if (!cam) {
      setDefault3dSavedHint('카메라 정보를 읽을 수 없습니다.');
      return;
    }
    const state: Persisted3dMapState = {
      tilesDataSource,
      pointCloudCategoryEnabled,
      meshCategoryEnabled,
      meshTilesetZOffsetM,
      enabledMeshNames: meshTilesetNames.filter((n) => meshTilesetEnabled[n]),
      enabledPntsNames: pntsTilesetNames.filter((n) => pntsTilesetEnabled[n]),
      camera: cam,
    };
    preferredMeshNamesRef.current = state.enabledMeshNames;
    preferredPntsNamesRef.current = state.enabledPntsNames;
    save3dDefaultState(projectName, state);
    setDefault3dView({ ...cam });
    try {
      window.localStorage.setItem(TILES_DATA_SOURCE_LS_KEY, state.tilesDataSource);
    } catch {
      /* ignore */
    }
    setDefault3dSavedHint('현재 상태를 3D 기본으로 저장했습니다.');
    window.setTimeout(() => setDefault3dSavedHint(null), 2500);
  }, [
    default3dView,
    projectName,
    tilesDataSource,
    pointCloudCategoryEnabled,
    meshCategoryEnabled,
    meshTilesetZOffsetM,
    meshTilesetNames,
    meshTilesetEnabled,
    pntsTilesetNames,
    pntsTilesetEnabled,
  ]);

  const handleTilesDataSourceChange = useCallback((next: GgnrDataSource) => {
    setTilesDataSource(next);
    try {
      window.localStorage.setItem(TILES_DATA_SOURCE_LS_KEY, next);
    } catch {
      /* ignore */
    }
    setPntsTilesetNames([]);
    setMeshTilesetNames([]);
    setTilesetError(null);
  }, []);

  useEffect(() => {
    if (viewMode !== '3d') {
      cesiumMapRef.current = null;
      appliedInitial3dCameraRef.current = false;
    }
  }, [viewMode]);

  const handleCesiumReady = useCallback((api: CesiumMapRef) => {
    cesiumMapRef.current = api;
    setCesiumApiEpoch((n) => n + 1);
    const view = default3dViewRef.current;
    if (!view) return;
    appliedInitial3dCameraRef.current = true;
    api.setCameraView({
      lon: view.lon,
      lat: view.lat,
      height: view.height ?? DEFAULT_CAMERA_HEIGHT_3D,
      headingDeg: view.headingDeg ?? 0,
      pitchDeg: view.pitchDeg ?? -45,
    });
  }, []);

  /** 기본 시점 state가 늦게 로드돼도 카메라·고도 반영 */
  useEffect(() => {
    if (viewMode !== '3d' || !default3dView) return;
    const api = cesiumMapRef.current;
    if (!api) return;
    api.setCameraView({
      lon: default3dView.lon,
      lat: default3dView.lat,
      height: default3dView.height ?? DEFAULT_CAMERA_HEIGHT_3D,
      headingDeg: default3dView.headingDeg ?? 0,
      pitchDeg: default3dView.pitchDeg ?? -45,
    });
  }, [viewMode, default3dView]);

  useEffect(() => {
    if (viewMode !== '3d') setActiveControls3d([]);
  }, [viewMode]);

  useEffect(() => {
    if (viewMode !== '3d') return;
    const id = mapContext?.mapBackgroundMapIdRef?.current ?? 'aerial-2022';
    setCesiumBackgroundMapId(id);
  }, [viewMode, mapContext]);

  useEffect(() => {
    if (!isBackgroundPanelExiting3d) return;
    const t = setTimeout(() => setIsBackgroundPanelExiting3d(false), 400);
    return () => clearTimeout(t);
  }, [isBackgroundPanelExiting3d]);

  // 자체항공영상 목록 — OpenLayersMap 과 동일 orthophotoService 연동
  useEffect(() => {
    let cancelled = false;
    const buildLabelFromOrthoFolder = (id: string): string | null => {
      const m = /^satellite_(\d{4})(?:_([^_]+)(?:_(.+))?)?$/i.exec(id);
      if (!m) return null;
      const year = m[1];
      const seg3 = (m[2] ?? '').trim();
      const seg4 = (m[3] ?? '').trim();
      if (/^\d+$/.test(seg3)) {
        return seg4 || `항공영상(${year})`;
      }
      return seg3 || `항공영상(${year})`;
    };
    const run = async () => {
      try {
        const res = await call('', 'POST', {
          service: 'orthophotoService',
          action: 'listOrthophotoTileOutputs',
          params: {},
        });
        if (cancelled) return;
        const d = (res?.data ?? res) as {
          groups?: { groupName: string; tileSetIds: string[] }[];
          legacyTileSetIds?: string[];
        };
        const idSet = new Set<string>();
        for (const id of d.legacyTileSetIds ?? []) idSet.add(id);
        for (const g of d.groups ?? []) idSet.add(g.groupName);
        const opts = Array.from(idSet)
          .map((id) => ({ id, label: buildLabelFromOrthoFolder(id) }))
          .filter((x): x is { id: string; label: string } => !!x.label)
          .sort((a, b) => b.id.localeCompare(a.id))
          .map((x) => ({ id: x.id, label: x.label }));
        setBackgroundMapGroups3d((prev) =>
          prev.map((g) => (g.id === 'custom-aerial' ? { ...g, options: opts } : g))
        );
      } catch {
        /* ignore */
      }
    };
    void run();
    return () => {
      cancelled = true;
    };
  }, []);

  const applyBackgroundChoice = useCallback(
    (value: string) => {
      setCesiumBackgroundMapId(value);
      if (mapContext?.mapBackgroundMapIdRef) {
        mapContext.mapBackgroundMapIdRef.current = value;
      }
      mapContext?.setMapBackgroundLabelVisible?.(isAerialBackgroundId(value));
      patchPersistedBackgroundMap(value, projectName);
    },
    [mapContext, projectName]
  );

  const visibleTilesets = useMemo((): Visible3DTilesetEntry[] => {
    const out: Visible3DTilesetEntry[] = [];
    if (pointCloudCategoryEnabled) {
      for (const name of pntsTilesetNames) {
        if (pntsTilesetEnabled[name] ?? false) out.push({ kind: 'pnts', name });
      }
    }
    if (meshCategoryEnabled) {
      for (const name of meshTilesetNames) {
        if (meshTilesetEnabled[name] ?? false) out.push({ kind: 'b3dm', name });
      }
    }
    return out;
  }, [
    pointCloudCategoryEnabled,
    meshCategoryEnabled,
    pntsTilesetNames,
    meshTilesetNames,
    pntsTilesetEnabled,
    meshTilesetEnabled,
  ]);

  const handleMeshFlyTo = useCallback((name: string) => {
    setMeshCategoryEnabled(true);
    setMeshTilesetEnabled((prev) => {
      const alreadyEnabled = prev[name] ?? false;
      if (alreadyEnabled) {
        queueMicrotask(() => {
          cesiumMapRef.current?.flyToTileset(tilesetLayerKey('b3dm', name));
        });
        return prev;
      }
      return {
        ...prev,
        [name]: true,
      };
    });
    setTilesetError(null);
  }, []);

  const handleTilesetLoadError = useCallback((_name: string, message: string) => {
    setTilesetError(message);
  }, []);

  const adjustMeshTilesetZOffset = useCallback((delta: number) => {
    const next = Number((meshTilesetZOffsetM + delta).toFixed(2));
    setMeshTilesetZOffsetM(next);
    setMeshTilesetZOffsetInput(String(next));
  }, [meshTilesetZOffsetM]);

  const secondaryKind = mapContext?.mapSplitSecondaryKind ?? null;
  const mapSync = mapContext?.mapSplitMapSync ?? true;
  const streetViewActive = secondaryKind === 'streetView';
  const mapSplitActive = secondaryKind === 'map';

  const streetView = useStreetViewSecondary({
    active: streetViewActive && viewMode === '2d',
    mapSync,
    projectName,
  });

  const mapSplit = useMapSplitSecondary({
    active: mapSplitActive && viewMode === '2d',
    projectName,
  });

  const {
    controlOffsetRatio: splitControlOffsetRatio,
    setControlOffsetRatio: onSplitControlOffsetChange,
  } = useSplitGutterControlOffset(projectName);

  // 보조 칸 스위치 — streetView | map
  let secondaryPanel = null as ReactNode;
  let gutterControls: ReturnType<typeof useStreetViewSecondary>['controls'] = undefined;
  let splitControlsExpanded: boolean | undefined;
  let onSplitControlsExpandedChange: ((expanded: boolean) => void) | undefined;
  if (secondaryKind === 'streetView') {
    secondaryPanel = streetView.panel;
    gutterControls = streetView.controls;
    splitControlsExpanded = streetView.controlsExpanded;
    onSplitControlsExpandedChange = streetView.onControlsExpandedChange;
  } else if (secondaryKind === 'map') {
    secondaryPanel = mapSplit.panel;
    gutterControls = mapSplit.controls;
    splitControlsExpanded = mapSplit.controlsExpanded;
    onSplitControlsExpandedChange = mapSplit.onControlsExpandedChange;
  }

  const onSplitSizeTick = useCallback(() => {
    mapContext?.mapInstanceRef?.current?.updateSize();
    mapContext?.mapSplitSecondaryMapRef?.current?.updateSize();
  }, [mapContext?.mapInstanceRef, mapContext?.mapSplitSecondaryMapRef]);

  const [splitOrientation, setSplitOrientation] = useState<'horizontal' | 'vertical'>(
    'horizontal'
  );

  useEffect(() => {
    if (viewMode !== '3d') return;
    mapContext?.setMapSplitSecondaryKind?.(null);
  }, [viewMode, mapContext]);

  // 상하 분할: 레이아웃 왼쪽 스페이서만 쓰고 view 왼쪽 패딩은 0.
  // override로 부모 apply가 다시 왼쪽 패딩을 넣지 않게 함(워커 소실 방지).
  useLayoutEffect(() => {
    const map = mapContext?.mapInstanceRef?.current;
    if (!map || viewMode !== '2d') return;
    const view = map.getView();
    const overrideRef = mapContext?.mapViewPaddingOverrideRef;
    const center = view.getCenter();
    const preserved = center ? [...center] : null;

    const verticalInset = secondaryKind != null && splitOrientation === 'vertical';
    if (overrideRef) {
      overrideRef.current = verticalInset ? [0, 0, 0, 0] : null;
    }

    if (verticalInset) {
      view.padding = [0, 0, 0, 0];
      map.updateSize();
      if (preserved) view.setCenter(preserved);
    } else {
      mapContext?.applyMapViewPaddingRef?.current?.();
      map.updateSize();
      if (preserved && secondaryKind !== 'streetView') {
        view.setCenter(preserved);
      }
    }

    return () => {
      if (overrideRef && verticalInset) {
        overrideRef.current = null;
      }
    };
  }, [
    secondaryKind,
    splitOrientation,
    viewMode,
    mapContext?.mapInstanceRef,
    mapContext?.applyMapViewPaddingRef,
    mapContext?.mapViewPaddingOverrideRef,
    mapContext?.mapPaddingLeft,
  ]);

  return (
    <div className="relative w-full h-full">
      {/* 통합현황 콜드 스타트: 본지도 대신 좌측 경량 스트립만 (사이드바 비침) */}
      {viewMode === '2d' && !showMainMap ? (
        <OdorSidebarMapPeek center={defaultCenter} />
      ) : null}
      {viewMode === '2d' && (
        <MapSplitLayout
          splitActive={secondaryKind != null}
          primary={
            showMainMap ? (
              <OpenLayersMap
                defaultCenter={defaultCenter}
                projectName={projectName}
                extraControls={
                  show3dMap ? (
                    <button
                      type="button"
                      onClick={() => setViewMode('3d')}
                      className={cn(
                        'flex h-[45px] w-full min-w-0 flex-col items-center justify-center gap-1 overflow-hidden box-border p-0 transition-colors cursor-pointer',
                        'hover:bg-slate-100 hover:text-primary',
                        'dark:text-white/90 dark:hover:bg-white/10 dark:hover:text-primary'
                      )}
                      title="3D 지도"
                      aria-label="3D 지도"
                    >
                      <Box className="h-4 w-4 shrink-0" strokeWidth={1.5} />
                      <span className="max-w-full whitespace-nowrap overflow-hidden truncate px-0.5 text-center leading-tight text-[9px]">
                        3D지도
                      </span>
                    </button>
                  ) : undefined
                }
              />
            ) : (
              <div className="h-full w-full bg-background" aria-hidden />
            )
          }
          secondary={secondaryPanel}
          gutterControls={gutterControls}
          controlOffsetRatio={splitControlOffsetRatio}
          onControlOffsetRatioChange={onSplitControlOffsetChange}
          controlOffsetDraggable={Boolean(onSplitControlOffsetChange)}
          controlsExpanded={splitControlsExpanded}
          onControlsExpandedChange={onSplitControlsExpandedChange}
          onSizeTick={onSplitSizeTick}
          mapPaddingLeft={mapContext?.mapPaddingLeft ?? 0}
          mapPaddingRight={
            mapContext?.mapPaddingRight ?? MAP_SPLIT_CONTROL_RIGHT_MENU_RESERVE_PX
          }
          onOrientationChange={setSplitOrientation}
        />
      )}

      {viewMode === '3d' && show3dMap && (
        <>
          <CesiumMap
            key={`cesium-${tilesDataSource}`}
            ref={cesiumMapRef}
            onReady={handleCesiumReady}
            defaultCenter={default3dView}
            visibleTilesets={visibleTilesets}
            onTilesetLoadError={handleTilesetLoadError}
            globeVisible={globeVisible}
            meshTilesetZOffsetM={meshTilesetZOffsetM}
            cadastralWmsEnabled={activeControls3d.includes('cadastral')}
            cadastralVisibleTableNames={null}
            backgroundMapId={cesiumBackgroundMapId}
            tilesDataSource={tilesDataSource}
            terrainDemName={terrainDemName === 'ion' ? null : terrainDemName}
            basemapImageryVisible
          />
          {viewshedActive && viewshed.showMiniMap ? (
            <ViewshedMiniMap2d
              building={viewshed.building}
              eye={viewshed.eye}
              target={viewshed.target}
            />
          ) : null}
          {sunlightActive && sunlight.playHour != null ? (
            <SunlightTimelinePanel
              dateYmd={sunlight.selectedDate}
              hourFrac={sunlight.playHour}
              playing={sunlight.playing}
              onSeek={sunlight.seekHour}
              onReplay={sunlight.replaySimulation}
            />
          ) : null}
          {sunlightActive && sunlight.showChart && sunlight.chartSamples ? (
            <SunlightChartPanel
              samples={sunlight.chartSamples}
              dateYmd={sunlight.selectedDate}
              onClose={() => setActiveAnalysis3d(null)}
            />
          ) : null}
          {skylineActive && skyline.showSilhouette && skyline.silhouette ? (
            <SkylineSilhouettePanel
              silhouette={skyline.silhouette}
              onClose={() => setActiveAnalysis3d(null)}
            />
          ) : null}
          {windpathActive && windpath.showResult && windpath.result ? (
            <WindpathResultPanel
              result={windpath.result}
              onClose={() => setActiveAnalysis3d(null)}
            />
          ) : null}
          {floodActive && flood.showResult && flood.result ? (
            <FloodSimResultPanel
              result={flood.result}
              fill={flood.fill}
              busy={flood.busy}
              onClose={() => setActiveAnalysis3d(null)}
            />
          ) : null}
          <SunlightDateModal
            open={sunlightActive && sunlight.dateModalOpen}
            dateYmd={sunlight.selectedDate}
            onDateChange={sunlight.setSelectedDate}
            onOpenChange={(open) => {
              if (!open && sunlight.playing) return;
              sunlight.setDateModalOpen(open);
            }}
            onStart={() => sunlight.startPlayback(sunlight.selectedDate)}
          />
          {/* 2D와 동일: 우측 맵 컨트롤 body 포털(목록·상세 z-10 위). 래퍼 pointer-events-none */}
          {mapControlPortalReady3d && !mapChromeSuppressed &&
            createPortal(
              <div
                className="pointer-events-none fixed right-4 z-40 flex flex-col items-end gap-3"
                style={{ top: '60px' }}
              >
                <div className="pointer-events-none flex items-start gap-3">
                  {(activeControls3d.includes('background-map') || isBackgroundPanelExiting3d) && (
                    <div
                      className={
                        isBackgroundPanelExiting3d
                          ? 'pointer-events-auto animate-out fade-out-0 slide-out-to-right-4 duration-[400ms]'
                          : 'pointer-events-auto animate-in fade-in-0 slide-in-from-right-4 duration-[400ms]'
                      }
                    >
                      <BackgroundMapSelector
                        groups={backgroundMapGroups3d}
                        value={cesiumBackgroundMapId}
                        onValueChange={applyBackgroundChoice}
                        labelVisible={mapContext?.mapBackgroundLabelVisible ?? true}
                        onLabelVisibleChange={mapContext?.setMapBackgroundLabelVisible}
                      />
                    </div>
                  )}
                  {(activeControls3d.includes('aerial-view') || isAerialViewPanelExiting3d) && (
                    <div
                      className={
                        isAerialViewPanelExiting3d
                          ? 'pointer-events-auto animate-out fade-out-0 slide-out-to-right-4 duration-[400ms]'
                          : 'pointer-events-auto animate-in fade-in-0 slide-in-from-right-4 duration-[400ms]'
                      }
                    >
                      <AerialViewLayerPanel
                        checkedUnitIds={aerialViewCheckedIds3d}
                        onCheckedChange={setAerialViewCheckedIds3d}
                        onClose={() => {
                          setIsAerialViewPanelExiting3d(true);
                          setActiveControls3d((prev) => prev.filter((x) => x !== 'aerial-view'));
                        }}
                      />
                    </div>
                  )}
                  <div className="pointer-events-auto">
                    <MapControlPanel
                      groups={mapControlGroups3d}
                      activeIds={activeControls3d}
                      onItemClick={(id, isActive) => {
                        if (id === 'shooting-request') {
                          const current = new URLSearchParams(Array.from(searchParams.entries()));
                          current.set('shotForm', 'new');
                          router.push(`/map?${current.toString()}`);
                          return;
                        }
                        if (id === 'cadastral' || id === 'thematic-map') {
                          setActiveControls3d((prev) =>
                            prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
                          );
                          return;
                        }
                        if (id === 'background-map') {
                          if (isActive) {
                            setIsBackgroundPanelExiting3d(true);
                            setActiveControls3d((prev) =>
                              prev.filter((item) =>
                                MULTI_SELECT_CONTROLS_3D.includes(
                                  item as (typeof MULTI_SELECT_CONTROLS_3D)[number]
                                )
                              )
                            );
                          } else {
                            setIsBackgroundPanelExiting3d(false);
                            setIsAerialViewPanelExiting3d(false);
                            setActiveControls3d((prev) => {
                              const withoutSingle = prev.filter((item) =>
                                MULTI_SELECT_CONTROLS_3D.includes(
                                  item as (typeof MULTI_SELECT_CONTROLS_3D)[number]
                                )
                              );
                              return [...withoutSingle, 'background-map'];
                            });
                          }
                          return;
                        }
                        if (id === 'aerial-view') {
                          if (isActive) {
                            setIsAerialViewPanelExiting3d(true);
                            setActiveControls3d((prev) =>
                              prev.filter((item) =>
                                MULTI_SELECT_CONTROLS_3D.includes(
                                  item as (typeof MULTI_SELECT_CONTROLS_3D)[number]
                                )
                              )
                            );
                          } else {
                            setIsAerialViewPanelExiting3d(false);
                            setIsBackgroundPanelExiting3d(false);
                            setActiveControls3d((prev) => {
                              const withoutSingle = prev.filter((item) =>
                                MULTI_SELECT_CONTROLS_3D.includes(
                                  item as (typeof MULTI_SELECT_CONTROLS_3D)[number]
                                )
                              );
                              return [...withoutSingle, 'aerial-view'];
                            });
                          }
                        }
                      }}
                      onItemRightClick={(id) => {
                        if (id === 'background-map') {
                          if (activeControls3d.includes('background-map')) {
                            setIsBackgroundPanelExiting3d(true);
                            setActiveControls3d((p) => p.filter((x) => x !== 'background-map'));
                          } else {
                            setActiveControls3d((p) => {
                              const next = p.filter((x) => x !== 'aerial-view');
                              return next.includes('background-map')
                                ? next
                                : [...next, 'background-map'];
                            });
                          }
                        }
                        if (id === 'aerial-view') {
                          if (activeControls3d.includes('aerial-view')) {
                            setIsAerialViewPanelExiting3d(true);
                            setActiveControls3d((p) => p.filter((x) => x !== 'aerial-view'));
                          } else {
                            setActiveControls3d((p) => {
                              const next = p.filter((x) => x !== 'background-map');
                              return next.includes('aerial-view') ? next : [...next, 'aerial-view'];
                            });
                          }
                        }
                      }}
                    />
                  </div>
                </div>
              </div>,
              document.body
            )}
          {/* 3D 전용 플로팅: 배경지도 + 타일셋 켜기/끄기 */}
          <div
            className={cn(
              'absolute z-20 w-[min(22rem,calc(100vw-2rem))]',
              'max-h-[min(92vh,calc(100vh-3.5rem))] overflow-y-auto',
              'rounded border border-border bg-background/95 shadow-lg p-3'
            )}
            style={{ left: leftPx, top: topPx + 50 }}
          >
            <button
              type="button"
              onClick={() => setGlobeVisible((v) => !v)}
              className={cn(
                'w-full flex items-center justify-center gap-2 py-2 px-3 rounded-md text-sm font-medium transition-colors mb-3',
                globeVisible
                  ? 'text-muted-foreground hover:text-foreground hover:bg-muted'
                  : 'text-blue-600 bg-blue-50 hover:bg-blue-100'
              )}
              title={globeVisible ? '배경지도 끄기' : '배경지도 켜기'}
              aria-label={globeVisible ? '배경지도 끄기' : '배경지도 켜기'}
            >
              <Globe className="w-4 h-4 shrink-0" />
              {globeVisible ? '배경지도 끄기' : '배경지도 켜기'}
            </button>
            <div className="flex items-center justify-between gap-2 mb-2">
              <span className="font-medium text-sm">3D 데이터</span>
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={fetch3DTilesetDirs}
                  disabled={tilesetNamesLoading}
                  className="text-xs text-muted-foreground hover:text-foreground underline disabled:opacity-50"
                  title="목록 새로고침 (3dtiles_pnts · 3dtiles_b3dm)"
                >
                  새로고침
                </button>
                <span className="text-muted-foreground">·</span>
                <button
                  type="button"
                  onClick={() => setViewMode('2d')}
                  className="text-xs text-muted-foreground hover:text-foreground underline"
                >
                  2D 지도
                </button>
              </div>
            </div>
            <div className="mb-2 flex flex-col gap-1">
              <button
                type="button"
                onClick={handleSaveCurrentAs3dDefault}
                className="w-full rounded-md border border-border bg-muted/60 px-2 py-1.5 text-xs font-medium hover:bg-muted"
                title="현재 카메라·레이어·Z오프셋·데이터 위치를 3D 기본 상태로 저장"
              >
                현재 상태를 기본으로 저장
              </button>
              {default3dSavedHint ? (
                <span className="text-[10px] text-emerald-700 dark:text-emerald-400 leading-snug">
                  {default3dSavedHint}
                </span>
              ) : null}
            </div>

            <label className="mb-3 flex flex-col gap-1">
              <span className="text-xs text-muted-foreground">데이터 위치</span>
              <select
                className="h-8 w-full rounded border border-input bg-background px-2 text-sm"
                value={tilesDataSource}
                onChange={(e) =>
                  handleTilesDataSourceChange(e.target.value === 'nas' ? 'nas' : 'local')
                }
                aria-label="3D 데이터 위치 (로컬 D드라이브 / NAS)"
              >
                <option value="local">로컬 (D 드라이브)</option>
                <option value="nas">NAS</option>
              </select>
              {tilesDataBaseDir ? (
                <span
                  className="text-[10px] text-muted-foreground break-all leading-snug"
                  title={tilesDataBaseDir}
                >
                  실제 경로: {tilesDataBaseDir}
                </span>
              ) : null}
            </label>

            <label className="mb-3 flex flex-col gap-1">
              <span className="text-xs text-muted-foreground">지형 (DEM)</span>
              <select
                className="h-8 w-full rounded border border-input bg-background px-2 text-sm"
                value={terrainDemName}
                onChange={(e) => setTerrainDemName(e.target.value)}
                disabled={terrainDemLoading}
                aria-label="지형 DEM (Ion / 드론 DEM)"
              >
                <option value="ion">Ion 글로벌 지형</option>
                {terrainDemNames.map((name) => (
                  <option key={name} value={name}>
                    {name}
                  </option>
                ))}
              </select>
              <span className="text-[10px] text-muted-foreground leading-snug">
                드론 DEM은 해당 구간만 Ion 지형 위에 덮습니다. 파일: terrain/…/dem.tif
              </span>
            </label>

            {terrainDemName !== 'ion' && terrainDemMeta ? (
              <div className="mb-3 rounded-md border border-blue-200 bg-blue-50/70 p-2.5 space-y-2 dark:border-blue-900 dark:bg-blue-950/40">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-medium text-blue-800 dark:text-blue-200">
                    하천 수위 채우기
                  </span>
                  <span className="text-[10px] text-muted-foreground">연결 채움</span>
                </div>
                <p className="text-[10px] text-muted-foreground leading-snug">
                  DEM 고도 약 {terrainDemMeta.elevationMin?.toFixed(1) ?? '?'} ~
                  {terrainDemMeta.elevationMax?.toFixed(1) ?? '?'} m. 중심선 근처 하천 폭
                  안에서만, 수위보다 낮은·이어진 칸이 찹니다. (평지 논밭으로 통째 확산 방지)
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {!riverLineDrawing ? (
                    <button
                      type="button"
                      onClick={startRiverLineDraw}
                      className="rounded border border-amber-500 bg-amber-500/90 px-2 py-1.5 text-xs font-medium text-white"
                    >
                      {riverCenterline.length >= 2 ? '중심선 다시 그리기' : '중심선 그리기'}
                    </button>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={undoRiverLinePoint}
                        disabled={riverCenterline.length === 0}
                        className="rounded border border-border bg-background px-2 py-1.5 text-xs disabled:opacity-40"
                      >
                        점 취소
                      </button>
                      <button
                        type="button"
                        disabled={riverLineSaving || riverCenterline.length < 2}
                        onClick={() => void saveRiverCenterline()}
                        className="rounded border border-amber-600 bg-amber-600 px-2 py-1.5 text-xs font-medium text-white disabled:opacity-40"
                      >
                        {riverLineSaving ? '저장 중…' : '저장'}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          stopRiverLineDraw();
                          // 저장본 다시 표시
                          void (async () => {
                            try {
                              const res = await call('', 'POST', {
                                service: 'terrainDemService',
                                action: 'getRiverCenterline',
                                params: { name: terrainDemName, dataSource: tilesDataSource },
                              });
                              const data = (res?.data ?? res) as {
                                coordinates?: [number, number][];
                              };
                              const coords = Array.isArray(data?.coordinates)
                                ? data.coordinates
                                : [];
                              const ok = coords.length >= 2;
                              setRiverCenterline(ok ? coords : []);
                              riverCenterlineRef.current = ok ? coords : [];
                              cesiumMapRef.current?.setRiverCenterlineOverlay(
                                ok ? coords : null
                              );
                              setRiverLineHint(
                                ok
                                  ? `저장된 중심선 ${coords.length}점`
                                  : '하천 바닥을 따라 중심선을 그려 저장하세요.'
                              );
                            } catch {
                              setRiverLineHint('그리기 취소됨');
                            }
                          })();
                        }}
                        className="rounded border border-border bg-background px-2 py-1.5 text-xs"
                      >
                        그리기 취소
                      </button>
                    </>
                  )}
                  {riverCenterline.length >= 2 && !riverLineDrawing ? (
                    <button
                      type="button"
                      onClick={() => void deleteRiverCenterline()}
                      className="rounded border border-border bg-background px-2 py-1.5 text-xs text-muted-foreground"
                    >
                      선 삭제
                    </button>
                  ) : null}
                </div>
                {riverLineHint ? (
                  <p className="text-[10px] text-amber-800 dark:text-amber-200 leading-snug">
                    {riverLineHint}
                  </p>
                ) : null}
                <label className="flex flex-col gap-1 text-[11px]">
                  <span className="flex items-center justify-between gap-2">
                    <span>수위 (실시간)</span>
                    <span className="flex items-center gap-1 tabular-nums">
                      <input
                        type="number"
                        step={0.5}
                        value={Number.isFinite(waterLevelM) ? waterLevelM : ''}
                        onChange={(e) => handleWaterLevelLive(Number(e.target.value))}
                        className="w-20 rounded border border-border bg-background px-1.5 py-0.5 text-right"
                        aria-label="하천 수위 절대고도 m"
                      />
                      <span className="w-6 text-muted-foreground">m</span>
                    </span>
                  </span>
                  <input
                    type="range"
                    min={
                      Number.isFinite(terrainDemMeta.elevationMin)
                        ? Math.floor(terrainDemMeta.elevationMin! * 2) / 2
                        : 40
                    }
                    max={
                      Number.isFinite(terrainDemMeta.elevationMax)
                        ? Math.ceil(terrainDemMeta.elevationMax! * 2) / 2
                        : 120
                    }
                    step={0.5}
                    value={Number.isFinite(waterLevelM) ? waterLevelM : 55}
                    onChange={(e) => handleWaterLevelLive(Number(e.target.value))}
                    className="w-full accent-blue-600"
                    aria-label="하천 수위 슬라이더"
                  />
                </label>
                <div className="flex gap-1.5">
                  <button
                    type="button"
                    disabled={waterFillBusy || riverCenterline.length < 2}
                    onClick={() => void handleWaterLevelFill({ forceResample: true })}
                    className="flex-1 rounded border border-border bg-background px-2 py-1.5 text-xs disabled:opacity-40"
                    title="지형 격자를 다시 샘플링"
                  >
                    {waterFillBusy ? '준비 중…' : '지형 다시 읽기'}
                  </button>
                  <button
                    type="button"
                    disabled={waterFillBusy}
                    onClick={handleWaterLevelClear}
                    className="rounded border border-border bg-background px-2 py-1.5 text-xs disabled:opacity-40"
                  >
                    물 지우기
                  </button>
                </div>
                {waterFillHint ? (
                  <p className="text-[10px] text-blue-800 dark:text-blue-200 leading-snug">
                    {waterFillHint}
                  </p>
                ) : null}
              </div>
            ) : null}

            <div className="space-y-3">
              {/* 포인트 클라우드 */}
              <div className="rounded-md border border-border p-2.5 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-medium">포인트 클라우드</span>
                  <input
                    type="checkbox"
                    checked={pointCloudCategoryEnabled}
                    onChange={() => setPointCloudCategoryEnabled((v) => !v)}
                    className="rounded shrink-0"
                    title="포인트 클라우드 타일 전체 표시"
                    aria-label="포인트 클라우드 표시"
                  />
                </div>
                <div
                  className={cn(
                    'space-y-2',
                    !pointCloudCategoryEnabled && 'opacity-50 pointer-events-none'
                  )}
                >
                  {tilesetNamesLoading ? (
                    <p className="text-xs text-muted-foreground">목록 불러오는 중…</p>
                  ) : pntsTilesetNames.length === 0 ? (
                    <p className="text-xs text-muted-foreground">PNTS 없음 (3dtiles_pnts/…/pnts)</p>
                  ) : (
                    pntsTilesetNames.map((name) => (
                      <div key={`pnts-${name}`} className="flex items-center gap-2">
                        <input
                          type="checkbox"
                          id={`tileset-pnts-${name}`}
                          checked={pntsTilesetEnabled[name] ?? false}
                          onChange={() => {
                            setPntsTilesetEnabled((prev) => ({
                              ...prev,
                              [name]: !(prev[name] ?? false),
                            }));
                            setTilesetError(null);
                          }}
                          className="rounded"
                        />
                        <label
                          htmlFor={`tileset-pnts-${name}`}
                          className="text-sm cursor-pointer flex-1 min-w-0 truncate"
                        >
                          {name}
                        </label>
                        {(pntsTilesetEnabled[name] ?? false) && pointCloudCategoryEnabled && (
                          <button
                            type="button"
                            onClick={() =>
                              cesiumMapRef.current?.flyToTileset(tilesetLayerKey('pnts', name))
                            }
                            className="shrink-0 p-1 rounded text-muted-foreground hover:text-foreground hover:bg-muted"
                            title="해당 위치로 이동"
                          >
                            <Crosshair className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    ))
                  )}
                </div>
              </div>

              {/* 메시 (3dtiles_b3dm) */}
              <div className="rounded-md border border-border p-2.5 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-medium">메시 데이터</span>
                  <input
                    type="checkbox"
                    checked={meshCategoryEnabled}
                    onChange={() => setMeshCategoryEnabled((v) => !v)}
                    className="rounded shrink-0"
                    title="메시 타일 전체 표시"
                    aria-label="메시 데이터 표시"
                  />
                </div>
                <div className="rounded-md border border-border/60 bg-muted/30 p-2 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs text-muted-foreground">전체 Z 오프셋</span>
                    <button
                      type="button"
                      onClick={() => {
                        setMeshTilesetZOffsetM(0);
                        setMeshTilesetZOffsetInput('0');
                      }}
                      className="text-[11px] text-muted-foreground hover:text-foreground underline"
                    >
                      초기화
                    </button>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => adjustMeshTilesetZOffset(-1)}
                      className="h-7 w-7 shrink-0 rounded border border-border text-sm text-muted-foreground hover:text-foreground hover:bg-background"
                      title="메시 전체 높이 1m 내리기"
                    >
                      -
                    </button>
                    <input
                      type="number"
                      step="0.1"
                      value={meshTilesetZOffsetInput}
                      onChange={(e) => {
                        const raw = e.target.value;
                        setMeshTilesetZOffsetInput(raw);
                        const next = Number(raw);
                        if (Number.isFinite(next)) {
                          setMeshTilesetZOffsetM(next);
                        }
                      }}
                      onBlur={() => setMeshTilesetZOffsetInput(String(meshTilesetZOffsetM))}
                      className="h-7 w-full rounded border border-input bg-background px-2 text-xs"
                      aria-label="전체 메시 Z 오프셋 미터"
                    />
                    <span className="shrink-0 text-xs text-muted-foreground">m</span>
                    <button
                      type="button"
                      onClick={() => adjustMeshTilesetZOffset(1)}
                      className="h-7 w-7 shrink-0 rounded border border-border text-sm text-muted-foreground hover:text-foreground hover:bg-background"
                      title="메시 전체 높이 1m 올리기"
                    >
                      +
                    </button>
                  </div>
                  <p className="text-[11px] text-muted-foreground">
                    모든 메시 데이터에 일괄 적용됩니다.
                  </p>
                </div>
                <div
                  className={cn(
                    'space-y-2',
                    !meshCategoryEnabled && 'opacity-50 pointer-events-none'
                  )}
                >
                  {tilesetNamesLoading ? (
                    <p className="text-xs text-muted-foreground">목록 불러오는 중…</p>
                  ) : meshTilesetNames.length === 0 ? (
                    <p className="text-xs text-muted-foreground">메시 없음 (3dtiles_b3dm)</p>
                  ) : (
                    meshTilesetNames.map((name) => (
                      <div key={`b3dm-${name}`} className="flex items-center gap-2">
                        <input
                          type="checkbox"
                          id={`tileset-b3dm-${name}`}
                          checked={meshTilesetEnabled[name] ?? false}
                          onChange={() => {
                            setMeshTilesetEnabled((prev) => ({
                              ...prev,
                              [name]: !(prev[name] ?? false),
                            }));
                            setTilesetError(null);
                          }}
                          className="rounded"
                        />
                        <label
                          htmlFor={`tileset-b3dm-${name}`}
                          className="text-sm cursor-pointer flex-1 min-w-0 truncate"
                        >
                          {name}
                        </label>
                        <button
                          type="button"
                          onClick={() => handleMeshFlyTo(name)}
                          className="shrink-0 p-1 rounded text-muted-foreground hover:text-foreground hover:bg-muted"
                          title="해당 위치로 이동"
                        >
                          <Crosshair className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ))
                  )}
                </div>
              </div>

              {/* 3D 분석 메뉴 */}
              <div className="rounded-md border border-border p-2.5 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-medium">분석</span>
                  <span className="text-[10px] text-muted-foreground">
                    {activeAnalysis3d === 'viewshed'
                      ? '조망권'
                      : activeAnalysis3d === 'sunlight'
                        ? '일조량'
                        : activeAnalysis3d === 'skyline'
                          ? '스카이라인'
                          : activeAnalysis3d === 'windpath'
                            ? '바람길'
                            : activeAnalysis3d === 'flood'
                              ? '침수'
                              : '메뉴'}
                  </span>
                </div>
                <ul className="space-y-1">
                  {ANALYSIS_MENU_3D.map((item) => {
                    const selected = activeAnalysis3d === item.id;
                    return (
                      <li key={item.id}>
                        <button
                          type="button"
                          onClick={() =>
                            setActiveAnalysis3d((prev) => (prev === item.id ? null : item.id))
                          }
                          className={cn(
                            'w-full rounded px-2.5 py-2 text-left text-sm transition-colors',
                            selected
                              ? 'bg-blue-50 text-blue-700 font-medium'
                              : 'text-foreground hover:bg-muted'
                          )}
                          aria-pressed={selected}
                        >
                          {item.label}
                        </button>
                      </li>
                    );
                  })}
                </ul>
                {viewshedActive ? (
                  <ViewshedAnalysisPanel
                    step={viewshed.step}
                    hint={viewshed.hint}
                    hintError={viewshed.hintError}
                    canGoPrev={viewshed.canGoPrev}
                    canLookFromEye={viewshed.canLookFromEye}
                    onPrev={viewshed.goPrev}
                    onReset={viewshed.reset}
                    onLookFromEye={viewshed.lookFromEye}
                    onClose={() => setActiveAnalysis3d(null)}
                  />
                ) : sunlightActive ? (
                  <SunlightAnalysisPanel
                    step={sunlight.step}
                    hint={sunlight.hint}
                    hintError={sunlight.hintError}
                    canGoPrev={sunlight.canGoPrev}
                    playing={sunlight.playing}
                    playHour={sunlight.playHour}
                    onPrev={sunlight.goPrev}
                    onReset={sunlight.reset}
                    onClose={() => setActiveAnalysis3d(null)}
                    onOpenDate={() => sunlight.setDateModalOpen(true)}
                  />
                ) : skylineActive ? (
                  <SkylineAnalysisPanel
                    step={skyline.step}
                    hint={skyline.hint}
                    hintError={skyline.hintError}
                    canGoPrev={skyline.canGoPrev}
                    busy={skyline.busy}
                    onPrev={skyline.goPrev}
                    onReset={skyline.reset}
                    onClose={() => setActiveAnalysis3d(null)}
                  />
                ) : windpathActive ? (
                  <WindpathAnalysisPanel
                    step={windpath.step}
                    hint={windpath.hint}
                    hintError={windpath.hintError}
                    canGoPrev={windpath.canGoPrev}
                    canRun={windpath.canRun}
                    busy={windpath.busy}
                    headingDeg={windpath.headingDeg}
                    rangeM={windpath.rangeM}
                    onHeadingChange={windpath.setHeadingDeg}
                    onRangeChange={windpath.setRangeM}
                    onPrev={windpath.goPrev}
                    onReset={windpath.reset}
                    onRunFrontal={windpath.runFrontal}
                    onRunFlow={windpath.runFlow}
                    runningMode={windpath.runningMode}
                    onClose={() => setActiveAnalysis3d(null)}
                  />
                ) : floodActive ? (
                  <FloodSimPanel sim={flood} onClose={() => setActiveAnalysis3d(null)} />
                ) : activeAnalysis3d ? (
                  <p className="text-[11px] text-muted-foreground pt-0.5">
                    준비 중 — 기능은 이후 연결합니다.
                  </p>
                ) : null}
              </div>
            </div>

            {tilesetError && (
              <p className="text-xs text-red-600 dark:text-red-400 mt-2">{tilesetError}</p>
            )}
          </div>
        </>
      )}
    </div>
  );
}
