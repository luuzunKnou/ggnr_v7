'use client';

import {
  findMyMapIdentifyHit,
  MY_MAP_IDENTIFY_PICK_EVENT,
  type MyMapIdentifyPickDetail,
} from '../_mapContents/myMap/myMapTableRegistry';
import { useRef, useState, useEffect, useCallback, useMemo, type KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { useRouter, useSearchParams } from 'next/navigation';
import 'ol/ol.css';
import { fromLonLat } from 'ol/proj';
import { call } from '@/lib/api';
import { fetchDefineLayerConfig, waitForFirstServiceWms } from '@/lib/mapBootShare';
import { notifyMapRightClick } from './mapFloatingDetailEvent';
import { isConsLedgerSoloTableName } from '@/lib/consLedgerVariant';
import {
  MapControlPanel,
  mapControlGroupsForSystem,
} from './mapControlPanel/mapControlPanel';
import type { MapControlGroup } from './mapControlPanel/mapControlPanel';
import {
  BackgroundMapSelector,
  defaultBackgroundMapGroups,
  buildCustomAerialBackgroundOptions,
  FALLBACK_BACKGROUND_MAP_ID,
  pickLatestCustomAerialBackgroundId,
  type BackgroundMapGroup,
} from './mapControlPanel/backgroundMapSelector';
import { JimokLandownLayerSelector } from './mapControlPanel/JimokLandownLayerSelector';
import { useUserLayerStyleWms } from '../_mapContents/layerStyle/useUserLayerStyleWms';
import { CadastralZoomHint } from './mapControlPanel/CadastralZoomHint';
import { ThematicMapLayerSelector } from './mapControlPanel/ThematicMapLayerSelector';
import { JIMOK_LAYERS } from './layerFactory/jimokLayerFactory';
import {
  OWNERSHIP_LAYERS,
  useOwnershipLayerSync,
} from './layerFactory/ownershipLayerFactory';
import {
  THEMATIC_MAP_LAYERS,
  filterThematicTreeByAvailable,
  flattenThematicLeafLayers,
  useThematicMapLayerSync,
} from './layerFactory/thematicMapLayerFactory';
import {
  UNDERGROUND_FACILITY_LAYERS,
  useUndergroundFacilityLayerSync,
} from './layerFactory/undergroundFacilityLayerFactory';
import {
  mirrorUndergroundFacilityIntoVisible,
  pickUndergroundFacilityFromVisible,
  sameStringSet,
  stringSetSignature,
} from './layerFactory/undergroundFacilityMapSync';
import { useThematicMapCatalog } from './hooks/useThematicMapCatalog';
import { useOwnershipCatalog } from './hooks/useOwnershipCatalog';
import { useUndergroundFacilityCatalog } from './hooks/useUndergroundFacilityCatalog';
import { useBuildingRoadCatalog } from './hooks/useBuildingRoadCatalog';
import { useCadastralCatalog } from './hooks/useCadastralCatalog';
import { useJimokCatalog } from './hooks/useJimokCatalog';
import { useMapInstance } from './hooks/useMapInstance';
import { MapScaleIndicator } from './hooks/MapScaleIndicator';
import { useMapContext } from './MapContext';
import { useBackgroundLayer } from './hooks/useBackgroundLayer';
import { useBackgroundLabelLayer } from './hooks/useBackgroundLabelLayer';
import { isAerialBackgroundId } from './layerFactory/backgroundLayerFactory';
import {
  useMapStatePersist,
  loadPersistedMapState,
  shouldSkipPersistedLayerRestore,
  readLastMapSystemKey,
  writeLastMapSystemKey,
} from './hooks/useMapStatePersist';
import { useServiceLayerSync } from './layerFactory/serviceLayerFactory';
import {
  applyIconScaleWmsEnv,
  applyIconScaleWmsEnvToLayer,
  getMapIconScaleIgnore,
  mergeIgnoreScaleEnv,
} from './layerFactory/iconScaleWmsEnv';
import {
  useCadastralLayerSync,
  useBuildingRoadLayerSync,
  CADASTRAL_LAYERS,
  BUILDING_ROAD_LAYERS,
} from './layerFactory/boundaryLayerFactory';
import { useSafetyFacBuildingRoadLayerSync } from './layerFactory/safetyFacBuildingRoadLayerFactory';
import { useBasicSectionLayerSync } from './layerFactory/basicSectionLayerFactory';
import { useJimokLayerSync } from './layerFactory/jimokLayerFactory';
import {
  getVisibleSafetyMapGeoTables,
  useSafetydataMapLayerSync,
} from './layerFactory/safetydataMapLayerFactory';
import { useMapInteractions } from './hooks/useMapInteractions';
import { useFeatureIdentify } from './hooks/useFeatureIdentify';
import { useFeatureIdentifyHoverHighlight } from './hooks/useFeatureIdentifyHoverHighlight';
import { FeatureIdentifyPopup } from './FeatureIdentifyPopup';
import { LayerClickDetailFloating } from '../_mapContents/layerClickDetail/LayerClickDetailFloating';
import {
  hasNonMatchCloseBlockedOpened,
  isLayerClickDetailBlockedByPanelFlags,
} from '../_mapContents/layerClickDetail/layerClickDetailGate';
import {
  collectLayerClickDetailMatchCloseOwnedNames,
  filterIdentifyPopupExcludingOwned,
  isIdentifyTableOwned,
  isLayerClickDetailCloseOnMatchOpened,
  layerResultIsOwned,
} from '../_mapContents/layerClickDetail/layerClickDetailMatchClose';
import { useLayerClickDetail } from '../_mapContents/layerClickDetail/useLayerClickDetail';
import {
  LAYER_CLICK_DETAIL_OPEN_EVENT,
  type LayerClickDetailOpenPayload,
} from '../_mapContents/layerClickDetail/layerClickDetailOpenEvent';
import {
  WTL_FACILITY_IDENTIFY_PICK_EVENT,
  type WtlFacilityIdentifyPickDetail,
} from '../_mapContents/wtlAdmin/facility/useWtlFacilityMapClick';
import { useMapContextMenu } from './hooks/useMapContextMenu';
import { findRoadAddressByJibun, getAddressFromCoord } from './addressSearch/vworldAddressSearch';
import { transformCoordinate } from './services/coordinateService';
import { collectOpenScanLayerTableNames } from '@/lib/mapServiceOpened';
import {
  isRiverBasicPlanAsDefineTable,
  isRiverBasicPlanIndexDefineTable,
  isRiverBasicPlanMapAttachmentDefineTable,
  riverBasicPlanIdentifyGeometryRank,
  riverBasicPlanTabFromAsDefineTable,
} from '@/lib/riverBasicPlanMapAttachmentLayers';
import { MAP_AUTO_NAV_MAX_ZOOM } from './config/mapDefaults';
import { scheduleFitMapToExtent3857 } from './config/mapAutoNavigation';
import {
  setMapGeometryStackTypes,
  mergeDefineLayerShpTypesIntoGeometryMap,
  type LayerDbGeometryKind,
} from '@/lib/mapLayerGeometryOrder';
import defineLayerTables from '@/config/defineLayer/tables.json';
import { expandWmsCompanionLayers } from '@/lib/wmsCompanionLayers';
import { useConsoleCapture, useMapViewInfo } from './hooks/useConsoleCapture';
import { useMapVisualCenterPixel } from './hooks/useMapVisualCenterPixel';
import { useMeasure, MeasureType } from './hooks/useMeasure';
import { useAltitudeMeasure } from './hooks/useAltitudeMeasure';
import { useForwardOverlayPointerMoveToMap } from './hooks/useForwardOverlayPointerMoveToMap';
import { useSlopeMeasure } from './hooks/useSlopeMeasure';
import { useSpatialDrawOnMap } from './hooks/useSpatialDrawOnMap';
import { MapPrintModal } from '../_mapContents/mapPrint/MapPrintModal';
import type { MapPrintSnapshot } from '../_mapContents/mapPrint/mapPrintTypes';
import { MapSplitResetMeasurementsPanel } from '../_mapContents/mapSplit/MapSplitResetMeasurementsPanel';
import { DetailWondoMapControl } from '../_mapContents/detailWondo/DetailWondoMapControl';
import {
  DETAIL_WONDO_CONTROL_ID,
  useDetailWondoAvailable,
  withDetailWondoControl,
} from '../_mapContents/detailWondo/detailWondoControl';
import { DigitalMapMapControl } from '../_mapContents/digitalMap/DigitalMapMapControl';
import {
  DIGITAL_MAP_CONTROL_ID,
  useDigitalMapAvailable,
  withDigitalMapControl,
} from '../_mapContents/digitalMap/digitalMapControl';
import { MAP_SPLIT_CONTROL_RIGHT_MENU_RESERVE_PX } from './mapSplit/mapSplitTypes';
import {
  MAP_MEASUREMENTS_RESET_EVENT,
  parseMapMeasurementsResetTarget,
} from '../_mapContents/mapSplit/mapMeasurementsReset';
import { useOfficialLandPriceMapLayer } from './hooks/useOfficialLandPriceMapLayer';
import { useAddressParcelHighlight, parseParcelGeomField } from './hooks/useAddressParcelHighlight';
import { useRoadLedgerMapHighlight } from './hooks/useRoadLedgerMapHighlight';
import { useLocalRoadLedgerMapHighlight } from './hooks/useLocalRoadLedgerMapHighlight';
import { useRoadNetworkMapHighlight } from './hooks/useRoadNetworkMapHighlight';
import { useRoadNetworkOverlayLayer } from './hooks/useRoadNetworkOverlayLayer';
import { useRoadFrontageMarkerPointPickLayer } from './hooks/useRoadFrontageMarkerPointPickLayer';
import { useRiverConstructionLedgerMapHighlight } from './hooks/useRiverConstructionLedgerMapHighlight';
import { useRiverConstructionLedgerOverlayLayer } from './hooks/useRiverConstructionLedgerOverlayLayer';
import { useFmsFacilityOverlayLayer } from '../_mapContents/fmsLinkage/useFmsFacilityOverlayLayer';
import { useRoadCctvMapLayer } from '../_mapContents/road/roadCCTV/useRoadCctvMapLayer';
import { useRoadCctvMapHighlight } from '../_mapContents/road/roadCCTV/useRoadCctvMapHighlight';
import { useItsTrafficTileLayer } from '../_mapContents/road/roadCCTV/useItsTrafficTileLayer';
import { LayerRowGeomEditHandler } from './layerRowEdit/LayerRowGeomEditHandler';
import { canStartMapDrawInteraction, type MapDrawInteractionKind } from './mapDrawInteraction';
import {
  getAllRoadLedgerDocLayerIds,
  isRoadLedgerDrawingLayerId,
  ROAD_LEDGER_RDID_MIN_LEN_FOR_FACILITY_JOIN,
} from '../_mapContents/road/roadLedger/roadLedgerDocLayerMap';
import { pickRoadLedgerField } from '../_mapContents/road/roadLedger/roadLedgerFormat';
import {
  getAllLocalRoadLedgerFacilityLayerIds,
  LOCAL_ROAD_LEDGER_SUMMARY_LAYER_ID,
} from '../_mapContents/road/localRoadLedger/localRoadLedgerConfig';
import {
  pickLocalRoadLedgerField,
  pickLocalRoadLedgerGid,
} from '../_mapContents/road/localRoadLedger/localRoadLedgerFormat';
import {
  USAGE_DATA_AS_WMS_LAYER_ID,
  USAGE_DATA_AS_WMS_LAYER_IDS,
  isUsageDataAsWmsLayerId,
} from '../_mapContents/river/usageDataAs/usageDataAsLayerId';
import {
  buildRoadNetworkRowId,
  isRoadNetworkSignPointLayerId,
  isRoadNetworkWmsLayerId,
} from '../_mapContents/road/roadNetwork/roadNetworkLayerId';
import {
  ROAD_FRONTAGE_BUILDING_WMS_LAYER_ID,
  ROAD_FRONTAGE_MARKER_ITEM_WMS_LAYER_ID,
} from '../_mapContents/road/roadFrontage/roadFrontageLayerId';
import {
  RIVER_ILLEGAL_OCCUPATION_WMS_LAYER_ID,
  isRiverIllegalOccupationWmsLayerId,
} from '../_mapContents/river/riverIllegalOccupation/riverIllegalOccupationLayerId';
import {
  findOpenedOccupationLedgerSerEng,
  getOccupationLedgerBinding,
  getOccupationLedgerWmsLayerIds,
  type OccupationLedgerBinding,
} from '@/lib/occupationLedgerBinding';
import { findOpenedUseFeeSerEng, getUseFeeBinding } from '@/lib/useFeeBinding';
import { getAllUseFeeWmsLayerIds, getUseFeeWmsLayerId } from '../_mapContents/useFee/useFeeLayerId';
import {
  USE_FEE_PUBLIC_OCCUPATION_WMS_LAYER_ID,
  USE_FEE_ROAD_OCCUPATION_WMS_LAYER_ID,
  USE_FEE_WATER_OCCUPATION_WMS_LAYER_ID,
} from '../_mapContents/useFee/useFeeMapSync';
import { Crosshair } from 'lucide-react';
import './config/projections';
import VectorSource from 'ol/source/Vector';
import VectorLayer from 'ol/layer/Vector';
import WKT from 'ol/format/WKT';
import GeoJSON from 'ol/format/GeoJSON';
import Feature from 'ol/Feature';
import { Style, Stroke, Fill } from 'ol/style';
import { isEmpty as isEmptyExtent } from 'ol/extent';
import { AerialViewLayerPanel } from '../_mapContents/aerialView/AerialViewLayerPanel';
import {
  openAerialDroneFileOnMap,
  openAerialPanoFileOnMap,
  useAerialViewCheckedMarkers,
} from '../_mapContents/aerialView/useAerialViewCheckedMarkers';
import { AerialMediaPointPopup } from '../_mapContents/aerialView/AerialMediaPointPopup';
import { AerialPanoPointViewer } from '../_mapContents/aerialView/AerialPanoPointViewer';
import { openAerialFileFromIdentifyHit } from '../_mapContents/aerialView/openAerialFileFromIdentifyHit';
import { useAerialOrthoCheckedTiles } from '../_mapContents/aerialView/useAerialOrthoCheckedTiles';
import { useOrthoExtentBboxLayer } from '../_mapContents/aerialView/useOrthoExtentBboxLayer';
import { useAerialOrthoPanelBbox } from '../_mapContents/aerialView/useAerialOrthoPanelBbox';
import { AerialViewerMetaChip } from '../_mapContents/aerialView/AerialViewerMetaChip';
import { aerialShotMeta } from '../_mapContents/aerialView/aerialMediaTypes';
import { mockUnitsForKind } from '../_mapContents/aerialView/aerialMediaMockData';

/** EWKT(SRID=…;)·3D 키워드(Z/M) 제거 후 ol/format/WKT 파싱용 문자열로 맞춤 */
function normalizeSpatialFilterWktForOl(wkt: string): string {
  let s = wkt.trim();
  s = s.replace(/^SRID=\d+;/i, '');
  s = s.replace(
    /\b(POLYGON|MULTIPOLYGON|POINT|MULTIPOINT|LINESTRING|MULTILINESTRING)(\s+Z(?:M)?|\s+M)\b/gi,
    '$1'
  );
  return s.trim();
}

function pickIdentifyOgcFid(data: Record<string, unknown> | undefined): number | null {
  if (!data) return null;
  const raw =
    data.ogc_fid ??
    data.OGC_FID ??
    data.ogc_Fid ??
    data.gid ??
    data.GID ??
    data.fid ??
    data.FID;
  const n = typeof raw === 'string' ? parseInt(raw, 10) : Number(raw);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : null;
}

function pickIdentifyConsCode(data: Record<string, unknown> | undefined): string | null {
  if (!data) return null;
  for (const [k, v] of Object.entries(data)) {
    if (k.toLowerCase() === 'cons_code') {
      const s = String(v ?? '').trim();
      return s || null;
    }
  }
  return null;
}

function pickIdentifyField(
  data: Record<string, unknown> | undefined,
  fieldName: string
): string | null {
  if (!data) return null;
  const want = fieldName.toLowerCase();
  for (const [k, v] of Object.entries(data)) {
    if (k.toLowerCase() === want) {
      const s = String(v ?? '').trim();
      return s || null;
    }
  }
  return null;
}

const IDENTIFY_GEOM_KEYS = ['geom', 'geometry', 'the_geom', 'wkb_geometry', 'shape'];

/** identify 행의 WGS84 GeoJSON → EPSG:3857 extent (클릭 도형 중앙 맞춤용) */
function pickIdentifyExtent3857(
  data: Record<string, unknown> | undefined
): [number, number, number, number] | null {
  if (!data) return null;
  const keys = Object.keys(data);
  const byName = keys.find((k) => IDENTIFY_GEOM_KEYS.includes(k.toLowerCase()));
  const key =
    byName ??
    keys.find((k) => {
      const v = data[k];
      return v && typeof v === 'object' && 'type' in (v as object) && 'coordinates' in (v as object);
    });
  if (!key) return null;
  let geom: unknown = data[key];
  if (typeof geom === 'string') {
    try {
      geom = JSON.parse(geom) as unknown;
    } catch {
      return null;
    }
  }
  if (!geom || typeof geom !== 'object') return null;
  try {
    const features = new GeoJSON().readFeatures(
      { type: 'Feature', geometry: geom, properties: {} },
      { dataProjection: 'EPSG:4326', featureProjection: 'EPSG:3857' }
    );
    const ext = features[0]?.getGeometry()?.getExtent();
    if (!ext || ext.length !== 4 || !ext.every((v) => Number.isFinite(v))) return null;
    return [ext[0]!, ext[1]!, ext[2]!, ext[3]!];
  } catch {
    return null;
  }
}

type IdentifyOverlapOption = {
  value: string;
  label: string;
  extent3857?: [number, number, number, number] | null;
};

type IdentifyHitLayer = {
  tableName?: string;
  features: { data?: Record<string, unknown> }[];
};

/** 공통 점용대장 identify — 본표 우선, 겹친 도형 전부 (필지·물건지는 연결 칸·예전 허가번호) */
function collectOccupationIdentifyHits(
  withFeat: IdentifyHitLayer[],
  binding: OccupationLedgerBinding
): { rowKey: string; permitNo: string; extent3857: IdentifyOverlapOption['extent3857'] }[] {
  const layerIds = getOccupationLedgerWmsLayerIds(binding);
  const layerSet = new Set(layerIds);
  const jijuk = binding.jijukTable.toLowerCase();
  const mgj = binding.mgjTable.toLowerCase();
  const ranked = withFeat
    .map((r, wi) => {
      const tn = String(r.tableName ?? '')
        .trim()
        .toLowerCase();
      if (!layerSet.has(tn) || r.features.length === 0) return null;
      const rank = tn === jijuk ? 0 : tn === mgj ? 1 : 2;
      return { wi, rank, layer: r };
    })
    .filter((x): x is NonNullable<typeof x> => x != null)
    .sort((a, b) => (a.rank !== b.rank ? a.rank - b.rank : a.wi - b.wi));
  if (ranked.length === 0) return [];

  const keyField = binding.fields.keyField;
  const childParentField = binding.fields.childParentField;
  const permitField = binding.fields.permitField;
  const nameField = binding.fields.nameField;
  const mainId = binding.mainTable.toLowerCase();
  const parentRanked = ranked.filter((x) => {
    const tn = String(x.layer.tableName ?? '')
      .trim()
      .toLowerCase();
    return tn === mainId;
  });
  const scan = parentRanked.length > 0 ? parentRanked : ranked;
  const hits: {
    rowKey: string;
    permitNo: string;
    extent3857: IdentifyOverlapOption['extent3857'];
  }[] = [];
  const seen = new Set<string>();
  for (const { layer } of scan) {
    const tn = String(layer.tableName ?? '')
      .trim()
      .toLowerCase();
    const pickField = tn === mainId ? keyField : childParentField;
    for (const feat of layer.features) {
      // 필지·물건지는 본표 키 칸, 예전 국공유지 필지는 허가번호(permit_no)로도
      const rowKey =
        pickIdentifyField(feat?.data, pickField) ||
        (tn !== mainId ? pickIdentifyField(feat?.data, 'permit_no') : '');
      if (!rowKey || seen.has(rowKey)) continue;
      seen.add(rowKey);
      const permit =
        pickIdentifyField(feat?.data, permitField) ||
        pickIdentifyField(feat?.data, nameField) ||
        rowKey;
      hits.push({
        rowKey,
        permitNo: pickIdentifyField(feat?.data, permitField) || permit,
        extent3857: pickIdentifyExtent3857(feat?.data),
      });
    }
  }
  return hits;
}

// 다중 선택 가능한 아이템 ID 목록
const MULTI_SELECT_IDS = [
  'cadastral',
  'building-road',
  'thematic-map',
  'basic-section',
  'land-category',
  'ownership',
  'underground-facility',
  'street-view',
  'map-split',
  'official-land-price',
  DETAIL_WONDO_CONTROL_ID,
  DIGITAL_MAP_CONTROL_ID,
];

/** 서로 배타 — 지도 분할 보조 칸은 한 종류만 */
const MAP_SPLIT_EXCLUSIVE_IDS = ['street-view', 'map-split'] as const;

/** 좌클릭으로 목록 패널을 여는 레이어 그룹 (체크는 패널에서만) */
const PANEL_LAYER_IDS = [
  'land-category',
  'ownership',
  'cadastral',
  'building-road',
  'thematic-map',
  'underground-facility',
] as const;
type PanelLayerId = (typeof PANEL_LAYER_IDS)[number];

function isPanelLayerId(id: string): id is PanelLayerId {
  return (PANEL_LAYER_IDS as readonly string[]).includes(id);
}

/** 목록 체크가 있는 패널 레이어만 버튼 ON. 없으면 복원에서 제외 */
function syncPanelLayerActiveControls(
  prev: string[],
  hasSelection: Record<PanelLayerId, boolean>
): string[] {
  const next = prev.filter((id) => !isPanelLayerId(id) || hasSelection[id]);
  for (const id of PANEL_LAYER_IDS) {
    if (hasSelection[id] && !next.includes(id)) next.push(id);
  }
  return next;
}

/** visibleLayerNames fallback — 매 렌더 new Set() 금지(effect deps 무한 갱신) */
const EMPTY_LAYER_NAME_SET: Set<string> = new Set();

// 전체 레이어 끄기 버튼에서 제거할 컨트롤 ID (지적도, 건물도로, 기초구간)
const LAYER_IDS_OFF_ON_ALL_OFF = [
  'cadastral',
  'building-road',
  'thematic-map',
  'basic-section',
  'land-category',
  'ownership',
  'underground-facility',
];

// 액션 전용 버튼 (토글 없이 클릭만)
const ACTION_ONLY_IDS = ['print', 'reset-measurements', 'shooting-request'];

// 측정 관련 버튼 ID 목록
const MEASUREMENT_IDS = ['distance', 'area', 'altitude', 'slope'];

export type OpenLayersMapProps = {
  /** 배경지도 버튼과 지적도 버튼 사이에 렌더할 컨트롤 (예: 2D/3D 전환 버튼) */
  extraControls?: React.ReactNode;
  defaultCenter?: { lon: number; lat: number } | null;
  projectName?: string;
};

export default function OpenLayersMap({
  extraControls,
  defaultCenter = null,
  projectName,
}: OpenLayersMapProps = {}) {
  const mapRef = useRef<HTMLDivElement>(null);
  const mapContext = useMapContext();
  const searchParams = useSearchParams();
  const router = useRouter();
  const searchParamsRef = useRef(searchParams);
  searchParamsRef.current = searchParams;
  const systemKeyFromUrl = searchParams.get('system') ?? '';
  /** Provider value는 매 렌더 새 객체 — identify effect deps에 mapContext 넣지 않기 위해 ref 유지 */
  const mapContextRef = useRef(mapContext);
  mapContextRef.current = mapContext;
  const sharedMapRef = mapContext?.mapInstanceRef ?? null;
  const { mapInstanceRef, mapReady } = useMapInstance(
    mapRef,
    sharedMapRef,
    defaultCenter,
    projectName
  );
  const applyMapViewPaddingRef = mapContext?.applyMapViewPaddingRef;

  useEffect(() => {
    mapContextRef.current?.setMapReady?.(mapReady);
    return () => {
      mapContextRef.current?.setMapReady?.(false);
    };
  }, [mapReady]);

  useEffect(() => {
    if (!mapReady) return;
    applyMapViewPaddingRef?.current?.();
  }, [applyMapViewPaddingRef, mapReady]);

  /**
   * 통합현황 등 — 좌측 스트립만 본지도 렌더.
   * 진입 시 왼쪽 지리 경계를 유지하도록 중심 1회 보정.
   */
  const mapRenderStripWidthPx = mapContext?.mapRenderStripWidthPx ?? null;
  const mapChromeSuppressed = mapContext?.mapChromeSuppressed ?? false;
  const mapViewPaddingOverrideRef = mapContext?.mapViewPaddingOverrideRef;
  const mapStripRestoreRef = useRef<{
    center: [number, number];
    paddingOverride: [number, number, number, number] | null;
  } | null>(null);
  useEffect(() => {
    const map = mapInstanceRef.current;
    const el = mapRef.current;
    if (!mapReady || !map || !el) return;

    const clearStripStyles = () => {
      el.style.position = '';
      el.style.left = '';
      el.style.top = '';
      el.style.width = '';
      el.style.height = '';
      el.style.zIndex = '';
      el.style.pointerEvents = '';
    };

    const stripW = mapRenderStripWidthPx;
    if (stripW == null || stripW <= 0) {
      if (mapStripRestoreRef.current) {
        const saved = mapStripRestoreRef.current;
        mapStripRestoreRef.current = null;
        clearStripStyles();
        map.getView().setCenter(saved.center);
        if (mapViewPaddingOverrideRef) {
          mapViewPaddingOverrideRef.current = saved.paddingOverride;
        }
        map.updateSize();
        applyMapViewPaddingRef?.current?.();
      }
      return;
    }

    const view = map.getView();
    if (!mapStripRestoreRef.current) {
      const size = map.getSize();
      const center = view.getCenter();
      const resolution = view.getResolution();
      if (
        size &&
        center &&
        resolution != null &&
        Number.isFinite(resolution) &&
        resolution > 0
      ) {
        mapStripRestoreRef.current = {
          center: [center[0], center[1]],
          paddingOverride: mapViewPaddingOverrideRef?.current ?? null,
        };
        const leftX = center[0] - (size[0] / 2) * resolution;
        view.setCenter([leftX + (stripW / 2) * resolution, center[1]]);
      } else if (center) {
        mapStripRestoreRef.current = {
          center: [center[0], center[1]],
          paddingOverride: mapViewPaddingOverrideRef?.current ?? null,
        };
      }
      if (mapViewPaddingOverrideRef) {
        mapViewPaddingOverrideRef.current = [0, 0, 0, 0];
      }
    }

    el.style.position = 'fixed';
    el.style.left = '0';
    el.style.top = '0';
    el.style.width = `${stripW}px`;
    el.style.height = '100vh';
    el.style.zIndex = '1';
    el.style.pointerEvents = 'none';
    map.updateSize();
    applyMapViewPaddingRef?.current?.();

    return () => {
      const saved = mapStripRestoreRef.current;
      mapStripRestoreRef.current = null;
      clearStripStyles();
      if (saved) {
        map.getView().setCenter(saved.center);
        if (mapViewPaddingOverrideRef) {
          mapViewPaddingOverrideRef.current = saved.paddingOverride;
        }
      }
      map.updateSize();
      applyMapViewPaddingRef?.current?.();
    };
  }, [
    mapRenderStripWidthPx,
    mapReady,
    mapInstanceRef,
    applyMapViewPaddingRef,
    mapViewPaddingOverrideRef,
  ]);

  // 배경지도 등 오버레이 위에서도 Draw/측정 고무줄이 pointermove를 받도록
  useForwardOverlayPointerMoveToMap(mapReady ? mapInstanceRef.current : null, mapReady);

  const showDebugUi = mapContext?.showDebugUi ?? false;
  const iconScaleSizeOn = mapContext?.iconScaleSizeOn ?? false;

  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!mapReady || !map) return;
    // 토글 값이 바뀔 때만 전체 레이어를 갱신한다. 값이 같은 레이어는 다시 요청하지 않는다.
    applyIconScaleWmsEnv(map, iconScaleSizeOn);
    // 레이어가 추가될 때는 추가된 레이어만 처리한다(기존 레이어 전체 재요청 방지).
    const layers = map.getLayers();
    const onAdd = (e: { element: Parameters<typeof applyIconScaleWmsEnvToLayer>[0] }) =>
      applyIconScaleWmsEnvToLayer(e.element, iconScaleSizeOn);
    layers.on('add', onAdd);
    return () => {
      layers.un('add', onAdd);
    };
  }, [mapReady, iconScaleSizeOn, mapInstanceRef]);
  const [activeControls, setActiveControls] = useState<string[]>([]);
  const [isResetPanelExiting, setIsResetPanelExiting] = useState(false);
  /** 초기화 패널이 실제로 열려 입력·측정을 막는 상태 (퇴장 애니메이션 제외) */
  const resetMeasurementsPanelOpen = activeControls.includes('reset-measurements');
  /** 퇴장 애니메이션용 표시 여부 */
  const resetMeasurementsPanelVisible =
    resetMeasurementsPanelOpen || isResetPanelExiting;
  const [selectedBackgroundMap, setSelectedBackgroundMap] = useState(FALLBACK_BACKGROUND_MAP_ID);
  const [backgroundMapGroups, setBackgroundMapGroups] = useState<BackgroundMapGroup[]>(defaultBackgroundMapGroups);
  const [activeInteractions, setActiveInteractions] = useState<string[]>([]);
  const [isBackgroundPanelExiting, setIsBackgroundPanelExiting] = useState(false);
  const [isAerialViewPanelExiting, setIsAerialViewPanelExiting] = useState(false);
  /** 드론영상 목록. 닫아도 체크한 영상은 지도에 남긴다 */
  const [aerialPanelOpen, setAerialPanelOpen] = useState(false);
  const [aerialViewCheckedIds, setAerialViewCheckedIds] = useState<Set<string>>(() => new Set());
  const [aerialListReveal, setAerialListReveal] = useState<{
    id: string;
    kind: 'ortho' | 'drone' | 'panorama';
    n: number;
  } | null>(null);
  const [orthoMetaWuKey, setOrthoMetaWuKey] = useState<number | null>(null);
  /** 임시: 우측 드론영상 범위가 겹칠 때 클릭 위치 목록. 되돌릴 때 이 state와 아래 메뉴만 제거 */
  const [orthoOverlapMenu, setOrthoOverlapMenu] = useState<{
    x: number;
    y: number;
    items: { wuKey: number; label: string; date: string }[];
  } | null>(null);
  const [orthoOverlapHoverWu, setOrthoOverlapHoverWu] = useState<number | null>(null);
  const [openSubPanel, setOpenSubPanel] = useState<
    | 'land-category'
    | 'ownership'
    | 'cadastral'
    | 'building-road'
    | 'thematic-map'
    | 'underground-facility'
    | null
  >(null);

  // 거리뷰·지도분할(보조 칸) ↔ 우측 토글 (상호 배타)
  useEffect(() => {
    const setKind = mapContext?.setMapSplitSecondaryKind;
    if (!setKind) return;
    if (activeControls.includes('map-split')) {
      setKind('map');
    } else if (activeControls.includes('street-view')) {
      setKind('streetView');
    } else {
      setKind(null);
    }
  }, [activeControls, mapContext?.setMapSplitSecondaryKind]);

  // 거터 «분할 종료» 등 Context kind가 먼저 꺼진 경우 activeControls 정리
  useEffect(() => {
    const kind = mapContext?.mapSplitSecondaryKind ?? null;
    if (kind === 'map') return;
    setActiveControls((prev) =>
      prev.includes('map-split') ? prev.filter((id) => id !== 'map-split') : prev
    );
  }, [mapContext?.mapSplitSecondaryKind]);

  useEffect(() => {
    const kind = mapContext?.mapSplitSecondaryKind ?? null;
    if (kind === 'streetView') return;
    setActiveControls((prev) =>
      prev.includes('street-view') ? prev.filter((id) => id !== 'street-view') : prev
    );
  }, [mapContext?.mapSplitSecondaryKind]);

  /** null = 전체 표시, 빈 Set = 전체 숨김 */
  const [visibleJimokLayerNames, setVisibleJimokLayerNames] = useState<Set<string> | null>(null);
  const [visibleLandownLayerNames, setVisibleLandownLayerNames] = useState<Set<string> | null>(null);
  const [visibleCadastralLayerNames, setVisibleCadastralLayerNames] = useState<Set<string> | null>(
    null
  );
  const [visibleBuildingRoadLayerNames, setVisibleBuildingRoadLayerNames] = useState<
    Set<string> | null
  >(null);
  const [printOpen, setPrintOpen] = useState(false);
  const [printSnapshot, setPrintSnapshot] = useState<MapPrintSnapshot | null>(null);
  const [visibleThematicLayerNames, setVisibleThematicLayerNames] = useState<Set<string> | null>(
    null
  );
  const [visibleUndergroundFacilityLayerNames, setVisibleUndergroundFacilityLayerNames] =
    useState<Set<string> | null>(null);
  const {
    groups: thematicGroups,
    availableLayerTableNames: thematicAvailableTableNames,
    loading: thematicCatalogLoading,
  } = useThematicMapCatalog();
  const {
    groups: ownershipGroups,
    availableLayerTableNames: ownershipAvailableTableNames,
    loading: ownershipCatalogLoading,
  } = useOwnershipCatalog();
  const {
    groups: undergroundFacilityGroups,
    availableLayerTableNames: undergroundFacilityAvailableTableNames,
    loading: undergroundFacilityCatalogLoading,
  } = useUndergroundFacilityCatalog(systemKeyFromUrl);
  const {
    layers: buildingRoadPanelLayers,
    availableLayerTableNames: buildingRoadAvailableTableNames,
    loading: buildingRoadCatalogLoading,
  } = useBuildingRoadCatalog();
  const {
    layers: cadastralPanelLayers,
    availableLayerTableNames: cadastralAvailableTableNames,
    loading: cadastralCatalogLoading,
  } = useCadastralCatalog();
  const {
    layers: jimokPanelLayers,
    availableLayerTableNames: jimokAvailableTableNames,
    loading: jimokCatalogLoading,
  } = useJimokCatalog();

  /** 우클릭 패널용 — 가용 레이어만 (주제도·지하시설물은 그룹·부모 폴더 유지) */
  const thematicPanelGroups = useMemo(
    () =>
      thematicGroups
        .map((g) => ({
          ...g,
          layers: filterThematicTreeByAvailable(g.layers, thematicAvailableTableNames),
        }))
        .filter((g) => g.layers.length > 0),
    [thematicGroups, thematicAvailableTableNames]
  );
  const thematicPanelLayers = useMemo(
    () => thematicPanelGroups.flatMap((g) => flattenThematicLeafLayers(g.layers)),
    [thematicPanelGroups]
  );
  const undergroundFacilityPanelGroups = useMemo(
    () =>
      undergroundFacilityGroups
        .map((g) => ({
          ...g,
          layers: filterThematicTreeByAvailable(
            g.layers,
            undergroundFacilityAvailableTableNames
          ),
        }))
        .filter((g) => g.layers.length > 0),
    [undergroundFacilityGroups, undergroundFacilityAvailableTableNames]
  );
  const ownershipPanelLayers = useMemo(
    () =>
      ownershipGroups
        .flatMap((g) => g.layers)
        .filter((l) => ownershipAvailableTableNames.has(l.tableName))
        .map((l) => ({ tableName: l.tableName, layerName: l.layerName })),
    [ownershipGroups, ownershipAvailableTableNames]
  );

  const [geoserverLogLines, setGeoserverLogLines] = useState<string[]>([]);
  const { lines: consoleLines } = useConsoleCapture();
  const consoleLogRef = useRef<HTMLDivElement>(null);

  /** 포커스된 로그 창에서 Ctrl/Cmd+A → 해당 창 내용만 전체 선택 (이후 Ctrl+C로 복사) */
  const onDebugLogPanelKeyDown = useCallback((e: KeyboardEvent<HTMLDivElement>) => {
    if (!(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== 'a') return;
    e.preventDefault();
    e.stopPropagation();
    const range = document.createRange();
    range.selectNodeContents(e.currentTarget);
    const sel = window.getSelection();
    sel?.removeAllRanges();
    sel?.addRange(range);
  }, []);
  const backgroundPanelRef = useRef<HTMLDivElement>(null);
  const mapControlFixedRef = useRef<HTMLDivElement>(null);
  const mapControlOverlayRowRef = useRef<HTMLDivElement>(null);
  const [mapControlPortalReady, setMapControlPortalReady] = useState(false);
  const [backgroundPanelHeight, setBackgroundPanelHeight] = useState<number | null>(null);
  const [restored, setRestored] = useState(false);
  /** 첫 요청부터 면·선·점을 나누기 위해 레이어 정의의 도형 종류로 시작한다. DB 조회 후 보강한다. */
  const [layerGeometryTypes, setLayerGeometryTypes] = useState<
    Record<string, LayerDbGeometryKind>
  >(() => mergeDefineLayerShpTypesIntoGeometryMap({}, defineLayerTables as unknown[]));
  const [dbLayerTableNames, setDbLayerTableNames] = useState<ReadonlySet<string> | null>(null);

  /** 통합현황 등 — 측정·레이어 패널 종료 */
  useEffect(() => {
    if (!mapChromeSuppressed) return;
    setActiveControls([]);
    setOpenSubPanel(null);
    setIsBackgroundPanelExiting(false);
    setIsAerialViewPanelExiting(false);
    setAerialPanelOpen(false);
  }, [mapChromeSuppressed]);

  // 자체항공영상(배경지도) 패널 높이 측정 → 지목/소유구분 maxHeight 기준으로 사용
  const backgroundPanelVisible =
    activeControls.includes('background-map') || isBackgroundPanelExiting;
  useEffect(() => {
    setMapControlPortalReady(true);
  }, []);
  useEffect(() => {
    if (!backgroundPanelVisible || !backgroundPanelRef.current) return;
    const el = backgroundPanelRef.current;
    const ro = new ResizeObserver(() => {
      setBackgroundPanelHeight(el.offsetHeight);
    });
    ro.observe(el);
    setBackgroundPanelHeight(el.offsetHeight);
    return () => ro.disconnect();
  }, [backgroundPanelVisible]);

  /** 우측 메뉴(버튼 열) 폭만 — 상하 분할 거터·방향 전환용.
   * 배경지도·레이어 선택 등 우측에서 뜨는 패널은 전부 오버레이 모달로 보고
   * 지도 가용폭·좌우/상하 전환에 넣지 않음.
   * 메뉴 폭+right-4로 측정(뷰포트 innerWidth-left 방식은 스크롤바·패딩 피드백으로
   * ResizeObserver↔setState 루프가 날 수 있음). activeControls는 RO가 크기 변화를 잡음. */
  useEffect(() => {
    const setPaddingRight = mapContext?.setMapPaddingRight;
    if (!setPaddingRight || !mapControlPortalReady) return;
    const fixed = mapControlFixedRef.current;
    if (!fixed) return;

    /** tailwind `right-4` */
    const RIGHT_INSET_PX = 16;
    let rafId = 0;

    const syncPaddingRight = () => {
      if (rafId) cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(() => {
        rafId = 0;
        const menu = fixed.querySelector('[data-map-control-menu]');
        const menuWidth = menu
          ? menu.getBoundingClientRect().width
          : MAP_SPLIT_CONTROL_RIGHT_MENU_RESERVE_PX - RIGHT_INSET_PX;
        const next = Math.max(
          MAP_SPLIT_CONTROL_RIGHT_MENU_RESERVE_PX,
          Math.ceil(menuWidth + RIGHT_INSET_PX)
        );
        setPaddingRight((prev) => (prev === next ? prev : next));
      });
    };

    syncPaddingRight();
    const ro = new ResizeObserver(syncPaddingRight);
    const menu = fixed.querySelector('[data-map-control-menu]');
    if (menu) ro.observe(menu);
    else ro.observe(fixed);
    window.addEventListener('resize', syncPaddingRight);
    return () => {
      if (rafId) cancelAnimationFrame(rafId);
      ro.disconnect();
      window.removeEventListener('resize', syncPaddingRight);
    };
  }, [mapContext?.setMapPaddingRight, mapControlPortalReady]);

  // 마운트 시 저장된 맵 상태 복원 (버튼 활성화 + 배경지도 + 레이어 목록 + 상세 패널 체크박스)
  // 홈에서 다른 시스템으로 들어오면 이전 시스템 레이어는 복원하지 않음 (지도 내 시스템 전환과 동일)
  useEffect(() => {
    const state = loadPersistedMapState(projectName);
    if (state) {
      if (state.backgroundMap) {
        setSelectedBackgroundMap(state.backgroundMap);
        mapContext?.setMapBackgroundLabelVisible?.(isAerialBackgroundId(state.backgroundMap));
      }
      const skipLayers = shouldSkipPersistedLayerRestore(
        state.systemKey,
        systemKeyFromUrl,
        readLastMapSystemKey()
      );
      if (skipLayers) {
        setActiveControls(
          (state.activeControls ?? []).filter((id) => !LAYER_IDS_OFF_ON_ALL_OFF.includes(id))
        );
        setVisibleJimokLayerNames(new Set());
        setVisibleLandownLayerNames(new Set());
        setVisibleCadastralLayerNames(new Set());
        setVisibleBuildingRoadLayerNames(new Set());
        setVisibleThematicLayerNames(new Set());
        setVisibleUndergroundFacilityLayerNames(new Set());
        mapContext?.setVisibleLayerNames?.(new Set());
      } else {
        const restoredVisible = new Set(
          (state.visibleLayerNames ?? []).filter(
            (n) => !isUsageDataAsWmsLayerId(n) && !isRiverIllegalOccupationWmsLayerId(n)
          )
        );
        const jimokValid = (state.visibleJimokLayerNames ?? []).filter((t) =>
          JIMOK_LAYERS.some((l) => l.tableName === t)
        );
        if (state.visibleJimokLayerNames != null)
          setVisibleJimokLayerNames(jimokValid.length ? new Set(jimokValid) : new Set());
        const landownValid = (state.visibleLandownLayerNames ?? []).filter((t) =>
          OWNERSHIP_LAYERS.some((l) => l.tableName === t)
        );
        if (state.visibleLandownLayerNames != null)
          setVisibleLandownLayerNames(landownValid.length ? new Set(landownValid) : new Set());
        const cadastralValid = (state.visibleCadastralLayerNames ?? []).filter((t) =>
          CADASTRAL_LAYERS.some((l) => l.tableName === t)
        );
        if (state.visibleCadastralLayerNames != null)
          setVisibleCadastralLayerNames(
            cadastralValid.length ? new Set(cadastralValid) : new Set()
          );
        const buildingRoadValid = (state.visibleBuildingRoadLayerNames ?? []).filter((t) =>
          BUILDING_ROAD_LAYERS.some((l) => l.tableName === t)
        );
        if (state.visibleBuildingRoadLayerNames != null)
          setVisibleBuildingRoadLayerNames(
            buildingRoadValid.length ? new Set(buildingRoadValid) : new Set()
          );
        const thematicValid = (state.visibleThematicLayerNames ?? []).filter((t) =>
          THEMATIC_MAP_LAYERS.some((l) => l.tableName === t)
        );
        if (state.visibleThematicLayerNames != null)
          setVisibleThematicLayerNames(
            thematicValid.length ? new Set(thematicValid) : new Set()
          );
        const undergroundLeafLayers = flattenThematicLeafLayers(UNDERGROUND_FACILITY_LAYERS);
        const undergroundValid = (state.visibleUndergroundFacilityLayerNames ?? []).filter((t) =>
          undergroundLeafLayers.some((l) => l.tableName === t)
        );
        // 데이터 조회 ↔ 지하시설물 복원값 병합
        const undergroundTableNames = new Set(
          undergroundLeafLayers.map((l) => l.tableName)
        );
        const mergedUnderground = new Set(undergroundValid);
        for (const t of restoredVisible) {
          if (undergroundTableNames.has(t)) mergedUnderground.add(t);
        }
        for (const t of mergedUnderground) restoredVisible.add(t);
        if (mapContext?.setVisibleLayerNames && restoredVisible.size > 0) {
          mapContext.setVisibleLayerNames(restoredVisible);
        }
        if (
          state.visibleUndergroundFacilityLayerNames != null ||
          mergedUnderground.size > 0
        ) {
          setVisibleUndergroundFacilityLayerNames(
            mergedUnderground.size ? mergedUnderground : new Set()
          );
        }
        const hasSelection: Record<PanelLayerId, boolean> = {
          'land-category': jimokValid.length > 0,
          ownership: landownValid.length > 0,
          cadastral: cadastralValid.length > 0,
          'building-road': buildingRoadValid.length > 0,
          'thematic-map': thematicValid.length > 0,
          'underground-facility': mergedUnderground.size > 0,
        };
        setActiveControls(
          syncPanelLayerActiveControls(state.activeControls ?? [], hasSelection)
        );
      }
    }
    if (systemKeyFromUrl) writeLastMapSystemKey(systemKeyFromUrl);
    setRestored(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- mount-only restore (system from first paint URL)
  }, [projectName]);

  // DB 부모 테이블 기준으로 가용한 주제도 자식만 선택·표시 유지
  useEffect(() => {
    if (thematicCatalogLoading) return;
    setVisibleThematicLayerNames((prev) => {
      if (prev == null) return prev;
      const next = new Set(
        [...prev].filter((t) => thematicAvailableTableNames.has(t))
      );
      if (next.size === prev.size && [...next].every((t) => prev.has(t))) return prev;
      return next;
    });
  }, [thematicCatalogLoading, thematicAvailableTableNames]);

  // 소유구분 가용 목록으로 선택 정리
  useEffect(() => {
    if (ownershipCatalogLoading) return;
    setVisibleLandownLayerNames((prev) => {
      if (prev == null) return prev;
      const next = new Set(
        [...prev].filter((t) => ownershipAvailableTableNames.has(t))
      );
      if (next.size === prev.size && [...next].every((t) => prev.has(t))) return prev;
      return next;
    });
  }, [ownershipCatalogLoading, ownershipAvailableTableNames]);

  // 지하시설물 가용 목록으로 패널 선택·데이터조회 정리 (시스템 필터 반영, catalog 준비 후)
  useEffect(() => {
    if (undergroundFacilityCatalogLoading) return;
    const available = undergroundFacilityAvailableTableNames;
    setVisibleUndergroundFacilityLayerNames((prev) => {
      if (prev == null) return prev;
      const next = new Set([...prev].filter((t) => available.has(t)));
      if (next.size === prev.size && [...next].every((t) => prev.has(t))) return prev;
      return next;
    });
    // 복원·타 시스템에 있던 UF가 visible에 남아 있으면 현재 시스템 가용분만 유지
    const ufAllNames = new Set(
      flattenThematicLeafLayers(UNDERGROUND_FACILITY_LAYERS).map((l) => l.tableName)
    );
    const setVisible = mapContextRef.current?.setVisibleLayerNames;
    if (!setVisible) return;
    setVisible((prev) => {
      let changed = false;
      const next = new Set<string>();
      for (const name of prev) {
        if (ufAllNames.has(name) && !available.has(name)) {
          changed = true;
          continue;
        }
        next.add(name);
      }
      return changed ? next : prev;
    });
  }, [undergroundFacilityCatalogLoading, undergroundFacilityAvailableTableNames]);

  // 건물·도로: tables.json·DB 미등록/무데이터 선택 제거
  useEffect(() => {
    if (buildingRoadCatalogLoading) return;
    setVisibleBuildingRoadLayerNames((prev) => {
      if (prev == null) return prev;
      const next = new Set(
        [...prev].filter((t) => buildingRoadAvailableTableNames.has(t))
      );
      if (next.size === prev.size && [...next].every((t) => prev.has(t))) return prev;
      return next;
    });
  }, [buildingRoadCatalogLoading, buildingRoadAvailableTableNames]);

  // 지적도: DB 무데이터 선택 제거
  useEffect(() => {
    if (cadastralCatalogLoading) return;
    setVisibleCadastralLayerNames((prev) => {
      if (prev == null) return prev;
      const next = new Set(
        [...prev].filter((t) => cadastralAvailableTableNames.has(t))
      );
      if (next.size === prev.size && [...next].every((t) => prev.has(t))) return prev;
      return next;
    });
  }, [cadastralCatalogLoading, cadastralAvailableTableNames]);

  // 지목: tables.json·DB 미등록/무데이터 선택 제거
  useEffect(() => {
    if (jimokCatalogLoading) return;
    setVisibleJimokLayerNames((prev) => {
      if (prev == null) return prev;
      const next = new Set(
        [...prev].filter((t) => jimokAvailableTableNames.has(t))
      );
      if (next.size === prev.size && [...next].every((t) => prev.has(t))) return prev;
      return next;
    });
  }, [jimokCatalogLoading, jimokAvailableTableNames]);

  // 목록 체크가 비면 해당 버튼 선택 해제 (패널 열림 표시는 openSubPanel로 유지)
  // Set 참조 churn·불필요 setState 루프 방지: 비움 여부 + 현재 버튼 ON 여부만 deps
  const emptyPanelClearSignature = [
    visibleJimokLayerNames != null && visibleJimokLayerNames.size === 0 ? '1' : '0',
    visibleLandownLayerNames != null && visibleLandownLayerNames.size === 0 ? '1' : '0',
    visibleCadastralLayerNames != null && visibleCadastralLayerNames.size === 0 ? '1' : '0',
    visibleBuildingRoadLayerNames != null && visibleBuildingRoadLayerNames.size === 0
      ? '1'
      : '0',
    visibleThematicLayerNames != null && visibleThematicLayerNames.size === 0 ? '1' : '0',
    visibleUndergroundFacilityLayerNames != null &&
    visibleUndergroundFacilityLayerNames.size === 0
      ? '1'
      : '0',
    activeControls.includes('land-category') ? '1' : '0',
    activeControls.includes('ownership') ? '1' : '0',
    activeControls.includes('cadastral') ? '1' : '0',
    activeControls.includes('building-road') ? '1' : '0',
    activeControls.includes('thematic-map') ? '1' : '0',
    activeControls.includes('underground-facility') ? '1' : '0',
  ].join('');
  useEffect(() => {
    const emptyIds = new Set<PanelLayerId>();
    if (visibleJimokLayerNames != null && visibleJimokLayerNames.size === 0) {
      emptyIds.add('land-category');
    }
    if (visibleLandownLayerNames != null && visibleLandownLayerNames.size === 0) {
      emptyIds.add('ownership');
    }
    if (visibleCadastralLayerNames != null && visibleCadastralLayerNames.size === 0) {
      emptyIds.add('cadastral');
    }
    if (visibleBuildingRoadLayerNames != null && visibleBuildingRoadLayerNames.size === 0) {
      emptyIds.add('building-road');
    }
    if (visibleThematicLayerNames != null && visibleThematicLayerNames.size === 0) {
      emptyIds.add('thematic-map');
    }
    if (
      visibleUndergroundFacilityLayerNames != null &&
      visibleUndergroundFacilityLayerNames.size === 0
    ) {
      emptyIds.add('underground-facility');
    }
    if (emptyIds.size === 0) return;
    setActiveControls((prev) => {
      if (!prev.some((id) => emptyIds.has(id as PanelLayerId))) return prev;
      return prev.filter((id) => !emptyIds.has(id as PanelLayerId));
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- signature only
  }, [emptyPanelClearSignature]);

  const fetchGeoserverLog = useCallback(async () => {
    try {
      const res = await call('', 'POST', {
        service: 'devTestService',
        action: 'getGeoServerLog',
        params: { maxLines: 500 },
      });
      const d = res?.data ?? res;
      setGeoserverLogLines(Array.isArray(d?.lines) ? d.lines : []);
    } catch {
      setGeoserverLogLines([]);
    }
  }, []);

  // 개발자용 로그화면(showDebugUi)이 켜져 있을 때만 GeoServer 로그 폴링
  useEffect(() => {
    if (!showDebugUi) {
      setGeoserverLogLines([]);
      return;
    }
    fetchGeoserverLog();
    const t = setInterval(fetchGeoserverLog, 2000);
    return () => clearInterval(t);
  }, [showDebugUi, fetchGeoserverLog]);

  // 측정 타입 결정
  const measureType: MeasureType | null = activeControls.includes('distance')
    ? 'distance'
    : activeControls.includes('area')
    ? 'area'
    : null;

  // 배경지도 관리
  useBackgroundLayer(mapInstanceRef.current, selectedBackgroundMap);
  const backgroundLabelVisible = mapContext?.mapBackgroundLabelVisible ?? true;
  useBackgroundLabelLayer(mapInstanceRef.current, backgroundLabelVisible);

  const syncLabelsToBackground = useCallback(
    (id: string) => {
      mapContext?.setMapBackgroundLabelVisible?.(isAerialBackgroundId(id));
    },
    [mapContext]
  );

  useEffect(() => {
    const r = mapContext?.mapBackgroundMapIdRef;
    if (r) r.current = selectedBackgroundMap;
  }, [mapContext?.mapBackgroundMapIdRef, selectedBackgroundMap]);

  useEffect(() => {
    const ref = mapContext?.setMapBackgroundMapIdRef;
    if (!ref) return;
    ref.current = (id: string) => {
      setSelectedBackgroundMap(id);
      const ctx = mapContextRef.current;
      ctx?.setMapBackgroundLabelVisible?.(isAerialBackgroundId(id));
      if (ctx?.mapSplitSecondaryKind === 'map') {
        ctx.setMapSplitSecondaryBackgroundId?.(id);
      }
    };
    return () => {
      ref.current = null;
    };
  }, [mapContext?.setMapBackgroundMapIdRef]);

  // 지도분할 ON: 좌측 맵 클릭 시 배경 포커스 = primary
  useEffect(() => {
    const map = mapReady ? mapInstanceRef.current : null;
    if (!map || mapContext?.mapSplitSecondaryKind !== 'map') return;
    const onPointer = () => {
      mapContext?.setMapSplitBasemapFocus?.('primary');
    };
    map.getViewport().addEventListener('pointerdown', onPointer);
    return () => map.getViewport().removeEventListener('pointerdown', onPointer);
  }, [
    mapReady,
    mapInstanceRef,
    mapContext?.mapSplitSecondaryKind,
    mapContext?.setMapSplitBasemapFocus,
  ]);

  const handleBackgroundMapChange = (id: string) => {
    setSelectedBackgroundMap(id);
    syncLabelsToBackground(id);
    if (mapContext?.mapSplitSecondaryKind === 'map') {
      mapContext?.setMapSplitSecondaryBackgroundId?.(id);
    }
  };

  const handleBackgroundMapLeftChange = (id: string) => {
    setSelectedBackgroundMap(id);
    syncLabelsToBackground(id);
  };

  const handleBackgroundMapRightChange = (id: string) => {
    syncLabelsToBackground(id);
    mapContext?.setMapSplitSecondaryBackgroundId?.(id);
  };

  // 배경 싱크를 다시 켜면 좌 배경을 우에 맞춤
  useEffect(() => {
    if (mapContext?.mapSplitSecondaryKind !== 'map') return;
    if (!(mapContext?.mapSplitBasemapSync ?? true)) return;
    mapContext?.setMapSplitSecondaryBackgroundId?.(selectedBackgroundMap);
  }, [
    mapContext?.mapSplitSecondaryKind,
    mapContext?.mapSplitBasemapSync,
    selectedBackgroundMap,
    mapContext?.setMapSplitSecondaryBackgroundId,
  ]);

  /** 지도분할 — 배경지도 패널만 열고 나머지 우측 메뉴·확장 패널 닫기 */
  const openBackgroundMapPanelExclusive = useCallback(() => {
    setOpenSubPanel(null);
    setIsBackgroundPanelExiting(false);
    setAerialPanelOpen(false);
    setIsAerialViewPanelExiting(false);
    setIsResetPanelExiting(false);
    setActiveControls((prev) => {
      const next = prev.filter(
        (item) =>
          item !== 'reset-measurements' &&
          item !== DETAIL_WONDO_CONTROL_ID &&
          item !== DIGITAL_MAP_CONTROL_ID &&
          !MEASUREMENT_IDS.includes(item)
      );
      return next.includes('background-map') ? next : [...next, 'background-map'];
    });
  }, []);

  /** 지도분할 — 배경 동기화 OFF 전환 시 배경지도 패널 자동 열기 */
  const prevMapSplitBasemapSyncRef = useRef(mapContext?.mapSplitBasemapSync ?? true);
  useEffect(() => {
    const kind = mapContext?.mapSplitSecondaryKind;
    const sync = mapContext?.mapSplitBasemapSync ?? true;
    const wasSync = prevMapSplitBasemapSyncRef.current;
    prevMapSplitBasemapSyncRef.current = sync;

    if (kind !== 'map' || wasSync === sync || sync) return;

    openBackgroundMapPanelExclusive();
  }, [
    mapContext?.mapSplitSecondaryKind,
    mapContext?.mapSplitBasemapSync,
    openBackgroundMapPanelExclusive,
  ]);

  const backgroundSplitSelect =
    mapContext?.mapSplitSecondaryKind === 'map' &&
    !(mapContext?.mapSplitBasemapSync ?? true)
      ? {
          leftValue: selectedBackgroundMap,
          rightValue:
            mapContext?.mapSplitSecondaryBackgroundId ?? selectedBackgroundMap,
          onLeftChange: handleBackgroundMapLeftChange,
          onRightChange: handleBackgroundMapRightChange,
        }
      : undefined;

  useEffect(() => {
    let cancelled = false;
    const run = async () => {
      try {
        const res = await call('', 'POST', {
          service: 'orthophotoService',
          action: 'listOrthophotoTileOutputs',
          params: {},
        });
        if (cancelled) return;
        const d = (res?.data ?? res) as Parameters<typeof buildCustomAerialBackgroundOptions>[0];
        const opts = buildCustomAerialBackgroundOptions(d);
        setBackgroundMapGroups((prev) =>
          prev.map((g) => (g.id === 'custom-aerial' ? { ...g, options: opts } : g))
        );
        const state = loadPersistedMapState(projectName);
        if (!state?.backgroundMap && opts.length > 0) {
          const latest = pickLatestCustomAerialBackgroundId(d);
          if (latest) setSelectedBackgroundMap(latest);
        }
      } catch {
        /* ignore */
      }
    };
    void waitForFirstServiceWms().then(() => {
      if (!cancelled) void run();
    });
    return () => {
      cancelled = true;
    };
  }, [projectName]);

  // 서비스 레이어 WMS 동기화 (visibleLayerNames → serviceLayer 파라미터)
  const visibleLayerNames = mapContext?.visibleLayerNames ?? EMPTY_LAYER_NAME_SET;
  const setVisibleLayerNames = mapContext?.setVisibleLayerNames;

  /** Set 참조 churn으로 양방향 sync가 무한 돌지 않도록 내용 시그니처만 deps */
  const ufAvailableSig = useMemo(
    () => stringSetSignature(undergroundFacilityAvailableTableNames),
    [undergroundFacilityAvailableTableNames]
  );
  /** visible 전체 비움 vs 비-UF만 남음 구분 — 둘 다 pick 이 비어도 시그니처가 같으면 마지막 off 누락 */
  const visibleUfPickSig = useMemo(() => {
    if (visibleLayerNames.size === 0) return '';
    return stringSetSignature(
      pickUndergroundFacilityFromVisible(
        visibleLayerNames,
        undergroundFacilityAvailableTableNames
      )
    );
  }, [visibleLayerNames, undergroundFacilityAvailableTableNames]);
  const undergroundPanelSig = useMemo(
    () =>
      visibleUndergroundFacilityLayerNames == null
        ? ''
        : stringSetSignature(visibleUndergroundFacilityLayerNames),
    [visibleUndergroundFacilityLayerNames]
  );

  const undergroundFacilityAvailableRef = useRef(undergroundFacilityAvailableTableNames);
  undergroundFacilityAvailableRef.current = undergroundFacilityAvailableTableNames;

  // 관망조회 → 지하시설물 패널·visible 직접 반영 (양방향 effect 루프와 분리)
  useEffect(() => {
    const syncRef = mapContextRef.current?.syncUndergroundFromNetworkRef;
    if (!syncRef) return;
    syncRef.current = (wanted, managed) => {
      const available = undergroundFacilityAvailableRef.current;
      setVisibleUndergroundFacilityLayerNames((prev) => {
        const next = new Set(prev ?? []);
        for (const n of managed) {
          if (available.has(n)) next.delete(n);
        }
        for (const n of wanted) {
          if (available.has(n)) next.add(n);
        }
        if (prev != null && sameStringSet(prev, next)) return prev;
        return next;
      });
      const setVisible = mapContextRef.current?.setVisibleLayerNames;
      if (setVisible) {
        setVisible((prev) => {
          const next = new Set(prev);
          for (const n of managed) next.delete(n);
          for (const n of wanted) next.add(n);
          if (sameStringSet(prev, next)) return prev;
          return next;
        });
      }
      const anyOn = [...wanted].some((n) => available.has(n));
      setActiveControls((prev) => {
        if (anyOn) {
          return prev.includes('underground-facility')
            ? prev
            : [...prev, 'underground-facility'];
        }
        if (!prev.includes('underground-facility')) return prev;
        return prev.filter((id) => id !== 'underground-facility');
      });
    };
    return () => {
      syncRef.current = null;
    };
  }, []);

  /** 같은 렌더에서 양방향 sync가 서로의 이전 값을 복사하면 끝없이 맞바뀐다 → visible 우선 */
  const visibleDrivesUfRef = useRef(false);

  // 데이터 조회(·관망조회) visible → 지하시설물 선택 동기화
  useEffect(() => {
    if (!restored || undergroundFacilityCatalogLoading) return;
    // visible 전체 비움(서비스 메뉴 전환 clearServiceMenuLayerState 등):
    // 지하시설물 패널·WMS는 유지하고, visible에도 다시 넣어 메뉴 언마운트 후에도 남긴다.
    // 패널을 비우는 경우는 syncUnderground / allLayersOff 등 직접 호출 경로.
    // null→empty 변환은 하지 않음(미오픈 패널 건드려 루프·부수효과).
    if (visibleLayerNames.size === 0) {
      const selected = visibleUndergroundFacilityLayerNames;
      if (
        selected != null &&
        selected.size > 0 &&
        setVisibleLayerNames
      ) {
        setVisibleLayerNames((prev) => {
          if (prev.size > 0) return prev;
          return mirrorUndergroundFacilityIntoVisible(
            prev,
            undergroundFacilityAvailableTableNames,
            selected
          );
        });
      }
      return;
    }
    const fromVisible = pickUndergroundFacilityFromVisible(
      visibleLayerNames,
      undergroundFacilityAvailableTableNames
    );
    visibleDrivesUfRef.current = true;
    setVisibleUndergroundFacilityLayerNames((prev) => {
      if (prev != null && sameStringSet(prev, fromVisible)) return prev;
      // 카탈로그에 없는 이름만 visible에 남은 경우
      // 빈 집합으로 덮으면 기존 관로·시설 레이어까지 꺼짐 → 기존 선택 유지.
      // 단, visible에서 이전 UF 선택이 이미 빠진 경우(출처 전환 등)는 유지하지 않음.
      if (fromVisible.size === 0 && prev != null && prev.size > 0) {
        let prevStillInVisible = false;
        for (const n of prev) {
          if (visibleLayerNames.has(n)) {
            prevStillInVisible = true;
            break;
          }
        }
        if (prevStillInVisible) return prev;
      }
      return fromVisible;
    });
    if (fromVisible.size === 0) return;
    setActiveControls((prev) =>
      prev.includes('underground-facility') ? prev : [...prev, 'underground-facility']
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps -- content signatures
  }, [restored, undergroundFacilityCatalogLoading, visibleUfPickSig, ufAvailableSig]);

  // 지하시설물 → 데이터 조회 선택 동기화
  useEffect(() => {
    if (!restored || undergroundFacilityCatalogLoading || !setVisibleLayerNames) return;
    if (visibleDrivesUfRef.current) return;
    if (visibleUndergroundFacilityLayerNames == null) return;
    const selected = visibleUndergroundFacilityLayerNames;
    const available = undergroundFacilityAvailableTableNames;
    setVisibleLayerNames((prev) => {
      const next = mirrorUndergroundFacilityIntoVisible(prev, available, selected);
      // 내용 동일하면 prev 반환 — 불필요 setState 로 sync 루프 방지
      return next === prev ? prev : next;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- content signatures
  }, [
    restored,
    undergroundFacilityCatalogLoading,
    undergroundPanelSig,
    ufAvailableSig,
    setVisibleLayerNames,
  ]);

  useEffect(() => {
    visibleDrivesUfRef.current = false;
  });

  /**
   * 켠 레이어는 데이터조회 면·선·점 세 장에 모은다.
   * 관망이 부모 관로를 숨기면 그 이름만 세 장에서 뺀다.
   */
  const serviceVisibleLayerNames = useMemo(() => {
    const suppress = mapContext?.networkMapSuppressUfTableNamesRef?.current;
    if (!suppress || suppress.size === 0) return visibleLayerNames;
    const next = new Set(visibleLayerNames);
    let changed = false;
    for (const name of visibleLayerNames) {
      if (suppress.has(name) || suppress.has(name.toLowerCase())) {
        next.delete(name);
        changed = true;
      }
    }
    return changed ? next : visibleLayerNames;
  }, [
    visibleLayerNames,
    mapContext?.networkMapSuppressUfTableNamesSig,
    mapContext?.networkMapSuppressUfTableNamesRef,
  ]);

  /** 부서업무 본표는 위, 패널에서 켠 보조 레이어(점사용료·타 점용 등)는 아래 */
  const wmsForceBottomLayerNames = useMemo(() => {
    const useFeeOpen = mapContext?.useFeePanelOpen === true;
    const usageOpen = mapContext?.usageDataAsPanelOpen === true;
    const occupationOpen = mapContext?.occupationLedgerPanelOpen === true;
    if (useFeeOpen) {
      return [
        USAGE_DATA_AS_WMS_LAYER_ID,
        USE_FEE_WATER_OCCUPATION_WMS_LAYER_ID,
        USE_FEE_ROAD_OCCUPATION_WMS_LAYER_ID,
        USE_FEE_PUBLIC_OCCUPATION_WMS_LAYER_ID,
      ];
    }
    if (usageOpen || occupationOpen) {
      return getAllUseFeeWmsLayerIds();
    }
    return [];
  }, [
    mapContext?.useFeePanelOpen,
    mapContext?.usageDataAsPanelOpen,
    mapContext?.occupationLedgerPanelOpen,
  ]);

  // 맵 상태 자동 저장 (복원 완료 후에만 저장 시작 — 빈 상태 덮어쓰기 방지)
  const layerPanelSelections = useMemo(
    () => ({
      visibleJimokLayerNames:
        visibleJimokLayerNames != null ? Array.from(visibleJimokLayerNames) : null,
      visibleLandownLayerNames:
        visibleLandownLayerNames != null ? Array.from(visibleLandownLayerNames) : null,
      visibleCadastralLayerNames:
        visibleCadastralLayerNames != null
          ? Array.from(visibleCadastralLayerNames)
          : null,
      visibleBuildingRoadLayerNames:
        visibleBuildingRoadLayerNames != null
          ? Array.from(visibleBuildingRoadLayerNames)
          : null,
      visibleThematicLayerNames:
        visibleThematicLayerNames != null ? Array.from(visibleThematicLayerNames) : null,
      visibleUndergroundFacilityLayerNames:
        visibleUndergroundFacilityLayerNames != null
          ? Array.from(visibleUndergroundFacilityLayerNames)
          : null,
    }),
    [
      visibleJimokLayerNames,
      visibleLandownLayerNames,
      visibleCadastralLayerNames,
      visibleBuildingRoadLayerNames,
      visibleThematicLayerNames,
      visibleUndergroundFacilityLayerNames,
    ]
  );
  useMapStatePersist(
    mapInstanceRef.current,
    mapReady && restored,
    selectedBackgroundMap,
    activeControls,
    visibleLayerNames,
    layerPanelSelections,
    projectName,
    systemKeyFromUrl
  );
  const spatialFilterWkt = mapContext?.spatialFilterWkt ?? null;
  const spatialFilterAutoFit = mapContext?.spatialFilterAutoFit !== false;
  const serviceWmsCqlByLayer = mapContext?.serviceWmsCqlByLayer ?? null;
  const serviceWmsStyleByLayer = mapContext?.serviceWmsStyleByLayer ?? null;

  useEffect(() => {
    if (!mapReady) return;
    let cancelled = false;
    Promise.all([
      call('', 'POST', {
        service: 'devTestService',
        action: 'getLayerTableGeometryTypes',
        params: { schema: 'public_layer' },
      }),
      call('', 'POST', {
        service: 'devTestService',
        action: 'getLayerTableGeometryTypes',
        params: {},
      }),
      fetchDefineLayerConfig(),
    ])
      .then(([pubRes, layerRes, defineBody]) => {
        if (cancelled) return;
        const t0 =
          (pubRes?.data?.types as Record<string, LayerDbGeometryKind> | undefined) ??
          (pubRes?.types as Record<string, LayerDbGeometryKind> | undefined) ??
          {};
        const t1 =
          (layerRes?.data?.types as Record<string, LayerDbGeometryKind> | undefined) ??
          (layerRes?.types as Record<string, LayerDbGeometryKind> | undefined) ??
          {};
        const fromDb: Record<string, LayerDbGeometryKind> = { ...t0, ...t1 };
        const tables = Array.isArray(defineBody?.data) ? defineBody.data : [];
        setLayerGeometryTypes(mergeDefineLayerShpTypesIntoGeometryMap(fromDb, tables));
        setDbLayerTableNames(new Set(Object.keys(fromDb).map((k) => k.toLowerCase())));
      })
      .catch(() => {
        if (!cancelled) {
          setLayerGeometryTypes(
            mergeDefineLayerShpTypesIntoGeometryMap({}, defineLayerTables as unknown[])
          );
          setDbLayerTableNames(null);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [mapReady]);

  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!mapReady || !map) return;
    setMapGeometryStackTypes(map, layerGeometryTypes);
  }, [mapReady, layerGeometryTypes, mapInstanceRef]);

  const serviceWmsLayerNames = useMemo(
    () => expandWmsCompanionLayers(serviceVisibleLayerNames, dbLayerTableNames),
    [serviceVisibleLayerNames, dbLayerTableNames]
  );

  useServiceLayerSync(
    mapInstanceRef.current,
    mapReady,
    serviceWmsLayerNames,
    undefined,
    spatialFilterWkt,
    layerGeometryTypes,
    undefined,
    serviceWmsCqlByLayer,
    false,
    wmsForceBottomLayerNames,
    serviceWmsStyleByLayer,
    iconScaleSizeOn
  );

  // 검색 조건 도형을 지도에 표시 (WKT 5181 → 3857 변환 후 벡터 레이어)
  const spatialFilterLayerRef = useRef<VectorLayer<VectorSource> | null>(null);
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!mapReady || !map) return;

    const existing = spatialFilterLayerRef.current;
    if (existing) {
      map.removeLayer(existing);
      spatialFilterLayerRef.current = null;
    }

    if (!spatialFilterWkt || !spatialFilterWkt.trim()) return;

    try {
      const normalized = normalizeSpatialFilterWktForOl(spatialFilterWkt);
      const format = new WKT();
      const geom = format.readGeometry(normalized, {
        dataProjection: 'EPSG:5181',
        featureProjection: 'EPSG:3857',
      });
      if (!geom) return;
      const source = new VectorSource({ features: [new Feature(geom)] });
      const layer = new VectorLayer({
        source,
        style: new Style({
          stroke: new Stroke({ color: 'rgba(59, 130, 246, 0.9)', width: 2.5 }),
          fill: new Fill({ color: 'rgba(59, 130, 246, 0.15)' }),
        }),
        zIndex: 500,
      });
      layer.set('spatialFilterLayer', true);
      map.addLayer(layer);
      spatialFilterLayerRef.current = layer;

      const extent = geom.getExtent();
      if (spatialFilterAutoFit && !isEmptyExtent(extent)) {
        map.getView().fit(extent, {
          padding: [48, 48, 48, 48],
          maxZoom: 17,
          duration: 350,
        });
      }
    } catch (err) {
      console.error('[SpatialFilter] WKT parse failed', err);
    }

    return () => {
      if (spatialFilterLayerRef.current) {
        map.removeLayer(spatialFilterLayerRef.current);
        spatialFilterLayerRef.current = null;
      }
    };
  }, [mapReady, spatialFilterWkt, spatialFilterAutoFit]);

  // 측정(거리/면적 등) 켜짐 여부를 MapContext에 동기화 (레이어 목록 도형 그리기와 배타 처리용)
  useEffect(() => {
    const tool =
      (MEASUREMENT_IDS.find((id) => activeControls.includes(id)) as
        | 'distance'
        | 'area'
        | 'altitude'
        | 'slope'
        | undefined) ?? null;
    mapContext?.setMapMeasureTool?.(tool);
    mapContext?.setMeasurementActive?.(tool != null && !resetMeasurementsPanelOpen);
  }, [
    activeControls,
    resetMeasurementsPanelOpen,
    mapContext?.setMeasurementActive,
    mapContext?.setMapMeasureTool,
  ]);

  useEffect(() => {
    mapContext?.setMapDrawInputSuspended?.(resetMeasurementsPanelOpen);
  }, [resetMeasurementsPanelOpen, mapContext?.setMapDrawInputSuspended]);

  // 레이어 목록 도형(사각형/다각형/원형) 그리기 — 좌측 맵 (우측은 MapSplitSecondaryMapInputs)
  const spatialDrawRequest = mapContext?.spatialDrawRequest ?? null;
  const setSpatialDrawRequest = mapContext?.setSpatialDrawRequest;
  const layerRowGeomEdit = mapContext?.layerRowGeomEdit ?? null;
  useSpatialDrawOnMap(
    mapReady ? mapInstanceRef.current : null,
    mapReady,
    spatialDrawRequest,
    setSpatialDrawRequest,
    Boolean(layerRowGeomEdit) || resetMeasurementsPanelOpen
  );
  // 지적도 레이어 동기화 (activeControls + 선택 + DB 가용분만)
  useCadastralLayerSync(
    mapInstanceRef.current,
    mapReady,
    activeControls,
    visibleCadastralLayerNames,
    cadastralCatalogLoading ? null : cadastralAvailableTableNames
  );
  // 건물·도로 레이어 동기화 (activeControls + 선택 + tables.json·DB 가용분만)
  useBuildingRoadLayerSync(
    mapInstanceRef.current,
    mapReady,
    activeControls,
    visibleBuildingRoadLayerNames,
    buildingRoadCatalogLoading ? null : buildingRoadAvailableTableNames,
  );
  // 지적도·건물도로·지목·소유구분 WMS 에 개인 스타일 반영
  useUserLayerStyleWms(mapInstanceRef.current, mapReady, serviceWmsStyleByLayer);
  // 계량기위치 — 건물·도로 패널의 건물군만 켜기(전용 WMS 없음). 나갈 때 건물군은 항상 끔
  // 이때만 건물군 fill/stroke를 파란색으로 (SLD ENV)
  const meterLocationForceBuildingGroup = mapContext?.meterLocationForceBuildingGroup ?? false;
  useEffect(() => {
    if (!meterLocationForceBuildingGroup) return;
    const TABLE = 'tl_sgco_rnadr_mst';
    const METER_BLDG_ENV = [
      'tl_sgco_rnadr_mst_fill:1347db',
      'tl_sgco_rnadr_mst_fill_opacity:0.25',
      'tl_sgco_rnadr_mst_stroke:1347db',
      'tl_sgco_rnadr_mst_stroke_width:1',
    ].join(';');

    const applyMeterBldgEnv = (env: string | null) => {
      const map = mapInstanceRef.current;
      if (!map) return;
      for (const layer of map.getLayers().getArray()) {
        if (!layer.get('buildingRoadLayer')) continue;
        if (layer.get('layerTableName') !== TABLE) continue;
        const source = (
          layer as {
            getSource?: () => {
              getParams?: () => Record<string, unknown>;
              updateParams?: (p: Record<string, unknown>) => void;
            } | null;
          }
        ).getSource?.();
        if (!source?.updateParams) continue;
        const params = source.getParams?.() ?? {};
        if (env) {
          // 교체되는 ENV에도 현재 축척 무시 토글 값을 유지한다
          const envWithScale = mergeIgnoreScaleEnv(env, getMapIconScaleIgnore(map));
          source.updateParams({ ...params, ENV: envWithScale, _meterBldg: Date.now() });
        } else {
          const next = { ...params };
          delete next.ENV;
          delete next._meterBldg;
          source.updateParams({ ...next, _meterBldgClear: Date.now() });
        }
      }
    };

    setActiveControls((prev) =>
      prev.includes('building-road') ? prev : [...prev, 'building-road']
    );
    setVisibleBuildingRoadLayerNames((prev) => {
      if (prev == null) return prev; // null = 전체 표시 → 건물군 포함
      if (prev.has(TABLE)) return prev;
      const next = new Set(prev);
      next.add(TABLE);
      return next;
    });

    // 레이어 sync 후 ENV 적용
    const t = window.setTimeout(() => applyMeterBldgEnv(METER_BLDG_ENV), 0);

    return () => {
      window.clearTimeout(t);
      applyMeterBldgEnv(null);
      let remaining = 0;
      setVisibleBuildingRoadLayerNames((prev) => {
        let next: Set<string>;
        if (prev == null) {
          next = new Set(buildingRoadAvailableTableNames ?? []);
          next.delete(TABLE);
        } else {
          next = new Set(prev);
          next.delete(TABLE);
        }
        remaining = next.size;
        return next;
      });
      setActiveControls((prev) =>
        remaining === 0 ? prev.filter((id) => id !== 'building-road') : prev
      );
    };
  }, [meterLocationForceBuildingGroup, buildingRoadAvailableTableNames]);
  useSafetyFacBuildingRoadLayerSync(
    mapInstanceRef.current,
    mapReady,
    mapContext?.safetyFacBuildingRoadLayerState ?? null,
  );
  // 기초구간 레이어 동기화 (activeControls → basic-section 레이어 visibility)
  useBasicSectionLayerSync(mapInstanceRef.current, mapReady, activeControls);
  // 지목 레이어 동기화 (activeControls + 선택 + tables.json·DB 가용분만)
  useJimokLayerSync(
    mapInstanceRef.current,
    mapReady,
    activeControls,
    visibleJimokLayerNames,
    jimokCatalogLoading ? null : jimokAvailableTableNames
  );
  // 소유구분 레이어 동기화 (activeControls + 선택 + DB 가용 목록)
  useOwnershipLayerSync(
    mapInstanceRef.current,
    mapReady,
    activeControls,
    visibleLandownLayerNames,
    ownershipCatalogLoading ? null : ownershipAvailableTableNames
  );
  // 주제도 레이어 동기화 (activeControls + 선택 + DB 부모 존재 가용 목록)
  useThematicMapLayerSync(
    mapInstanceRef.current,
    mapReady,
    activeControls,
    visibleThematicLayerNames,
    thematicCatalogLoading ? null : thematicAvailableTableNames
  );
  const networkMapSuppressUfDraw = useMemo(() => {
    const sig = mapContext?.networkMapSuppressUfTableNamesSig ?? 0;
    void sig;
    const ref = mapContext?.networkMapSuppressUfTableNamesRef;
    if (!ref || ref.current.size === 0) return null;
    return new Set(ref.current);
  }, [
    mapContext?.networkMapSuppressUfTableNamesSig,
    mapContext?.networkMapSuppressUfTableNamesRef,
  ]);
  useUndergroundFacilityLayerSync(
    mapInstanceRef.current,
    mapReady,
    activeControls,
    visibleUndergroundFacilityLayerNames,
    undergroundFacilityCatalogLoading ? null : undergroundFacilityAvailableTableNames,
    networkMapSuppressUfDraw
  );

  const safetyMapLayerVisibility = mapContext?.safetyMapLayerVisibility ?? {};
  const visibleSafetyMapGeoTables = useMemo(
    () => getVisibleSafetyMapGeoTables(safetyMapLayerVisibility),
    [safetyMapLayerVisibility]
  );
  useSafetydataMapLayerSync(mapInstanceRef.current, mapReady, visibleSafetyMapGeoTables);

  // 주소정보 패널이 열려 있을 때 해당 좌표 필지 하이라이트
  const addressInfoDetail = mapContext?.addressInfoDetail ?? null;
  useAddressParcelHighlight(mapReady, addressInfoDetail);
  useRoadLedgerMapHighlight(mapReady);
  useLocalRoadLedgerMapHighlight(mapReady);
  useRoadNetworkMapHighlight(mapReady);
  useRoadNetworkOverlayLayer(mapReady);
  useRoadFrontageMarkerPointPickLayer(mapReady);
  useRiverConstructionLedgerMapHighlight(mapReady);
  useRiverConstructionLedgerOverlayLayer(mapReady);
  useFmsFacilityOverlayLayer(mapReady);

  const roadCctvOverlay = mapContext?.roadCctvOverlay ?? null;
  const setRoadCctvOverlay = mapContext?.setRoadCctvOverlay;
  const roadCctvPanelOpen = mapContext?.roadCctvPanelOpen ?? false;
  const roadCctvUnderlayMode = mapContext?.roadCctvUnderlayMode ?? 'traffic';
  const onRoadCctvSelectKey = useCallback(
    (key: string) => {
      // 지도 객체 클릭 — 선택·강조만 (맵 이동 없음). 목록 클릭 이동은 RoadCctvPanel
      setRoadCctvOverlay?.((prev) => (prev ? { ...prev, selectedKey: key } : null));
    },
    [setRoadCctvOverlay]
  );
  useRoadCctvMapLayer(
    mapReady,
    mapInstanceRef.current,
    roadCctvPanelOpen && Boolean(roadCctvOverlay),
    roadCctvOverlay?.items ?? [],
    roadCctvOverlay?.selectedKey ?? null,
    onRoadCctvSelectKey
  );
  useRoadCctvMapHighlight(
    mapReady,
    mapInstanceRef.current,
    roadCctvPanelOpen && Boolean(roadCctvOverlay),
    roadCctvOverlay?.items ?? [],
    roadCctvOverlay?.selectedKey ?? null
  );

  const roadCctvExtentWgs84 = mapContext?.roadCctvExtentWgs84 ?? null;
  useItsTrafficTileLayer(
    mapReady,
    mapInstanceRef.current,
    roadCctvPanelOpen && roadCctvUnderlayMode === 'traffic' && roadCctvExtentWgs84 != null,
    roadCctvExtentWgs84
  );

  // 전체 레이어 끄기 버튼(검색창 옆)·시스템 전환용: 지적도·건물도로·기초구간 + defineLayer + 패널 체크 모두 끔
  useEffect(() => {
    const offRef = mapContextRef.current?.allLayersOffRef;
    if (!offRef) return;
    offRef.current = () => {
      setActiveControls((prev) => prev.filter((id) => !LAYER_IDS_OFF_ON_ALL_OFF.includes(id)));
      mapContextRef.current?.setVisibleLayerNames?.(new Set());
      /** 검색바 기본 레이어 토글과 지도 상태를 맞춤 (눈가림만 하고 버튼은 켜짐으로 남는 것 방지) */
      mapContextRef.current?.setSystemDefaultLayersOn?.(false);
      // 우측 컨트롤 패널 체크박스 상태 (null=전체표시, 빈 Set=전체숨김)
      setVisibleJimokLayerNames(new Set());
      setVisibleLandownLayerNames(new Set());
      setVisibleCadastralLayerNames(new Set());
      setVisibleBuildingRoadLayerNames(new Set());
      setVisibleThematicLayerNames(new Set());
      setVisibleUndergroundFacilityLayerNames(new Set());
      setAerialViewCheckedIds(new Set());
      setAerialPanelOpen(false);
      setIsAerialViewPanelExiting(false);
      mapContextRef.current?.wtlNetworkLayersOffRef?.current?.();
    };
    return () => {
      if (offRef) offRef.current = null;
    };
  }, []);

  /** 관망조회 보호구역 → 주제도 패널 선택 동기화 */
  useEffect(() => {
    const syncRef = mapContextRef.current?.wtlNetworkThematicSyncRef;
    if (!syncRef) return;
    syncRef.current = {
      applyManaged: (wanted, managed) => {
        setVisibleThematicLayerNames((prev) => {
          const next = new Set(prev ?? []);
          for (const n of managed) next.delete(n);
          for (const n of wanted) next.add(n);
          if (next.size === (prev?.size ?? 0)) {
            let same = true;
            for (const n of next) {
              if (!prev?.has(n)) {
                same = false;
                break;
              }
            }
            if (same) return prev;
          }
          return next;
        });
        if (wanted.size > 0) {
          setActiveControls((prev) =>
            prev.includes('thematic-map') ? prev : [...prev, 'thematic-map']
          );
        }
      },
    };
    return () => {
      syncRef.current = null;
    };
  }, []);

  /** 도로망·표주 점찍기 중에만 identify 비활성 — 배경은 GeoServer WMS 클릭 선택 */
  const roadNetworkPointPickActive =
    Boolean(mapContext?.roadNetworkPointPickActive);
  const roadFrontageMarkerPointPickActive = Boolean(
    mapContext?.roadFrontageMarkerPointPickActive
  );

  // 지도 클릭 → 도형 검색. 측정·도형 그리기·도형편집·CCTV·도로망 점찍기·메모 위치 찍기 중에는 식별 비활성
  const identifyDisabled =
    roadCctvPanelOpen ||
    (mapContext?.safetyFacPanelOpen ?? false) ||
    (mapContext?.complaintPanelOpen ?? false) ||
    (mapContext?.memoPanelOpen ?? false) ||
    (mapContext?.groundwaterPermitPanelOpen ?? false) ||
    (mapContext?.roadRewardPanelOpen ?? false) ||
    (mapContext?.roadLedgerVideoOpen ?? false) ||
    (mapContext?.steepSlopeSafetyPanelOpen ?? false) ||
    !!layerRowGeomEdit ||
    !!spatialDrawRequest ||
    roadNetworkPointPickActive ||
    roadFrontageMarkerPointPickActive ||
    (mapContext?.mapDrawInputSuspended ?? false) ||
    (mapContext?.mapFeatureIdentifyDisabled ?? false) ||
    activeControls.some((id) => MEASUREMENT_IDS.includes(id));
  /** 범례 visible + 공간분석 탭이 켠 레이어(범례 미체크여도 속성조회). 공사대장_개별은 제외 */
  const identifyLayerNames = useMemo(() => {
    const extra = mapContext?.spatialIdentifyTableNames;
    /** extra가 비었거나 visible에 이미 있으면 기존 Set 재사용(참조 안정) */
    let base = visibleLayerNames;
    if (extra && extra.size > 0) {
      let needsMerge = false;
      for (const name of extra) {
        const t = String(name ?? '').trim();
        if (t && !visibleLayerNames.has(t)) {
          needsMerge = true;
          break;
        }
      }
      if (needsMerge) {
        const next = new Set(visibleLayerNames);
        for (const name of extra) {
          const t = String(name ?? '').trim();
          if (t) next.add(t);
        }
        base = next;
      }
    }
    let hasSolo = false;
    for (const name of base) {
      if (isConsLedgerSoloTableName(name)) {
        hasSolo = true;
        break;
      }
    }
    if (!hasSolo) return base;
    const filtered = new Set<string>();
    for (const name of base) {
      if (!isConsLedgerSoloTableName(name)) filtered.add(name);
    }
    return filtered;
  }, [visibleLayerNames, mapContext?.spatialIdentifyTableNames]);

  const { popupState, popupElRef, closePopup } = useFeatureIdentify(
    mapInstanceRef.current,
    mapReady,
    identifyLayerNames,
    identifyDisabled,
    serviceWmsCqlByLayer,
    mapContext?.suppressMapIdentifyUntilRef ?? null,
  );
  const setIdentifyHoverFeature = useFeatureIdentifyHoverHighlight(
    mapInstanceRef.current,
    mapReady,
  );

  // 좌측 새 식별이 오면 우측 대기분 제거(좌측 우선)
  useEffect(() => {
    if (popupState != null) {
      mapContextRef.current?.setMapSplitIdentifyPopup?.(null);
    }
  }, [popupState]);

  // 우측 분할지도 식별 → 좌측과 동일 파이프라인
  const mapSplitIdentifyPopup = mapContext?.mapSplitIdentifyPopup ?? null;
  const identifyIntakePopup = mapSplitIdentifyPopup ?? popupState;

  const rawOpenedForIdentify = searchParams.get('opened')?.split(',').filter(Boolean) || [];
  const openedTokensForIdentify = rawOpenedForIdentify.map((w) =>
    w === 'dataQuery' ? 'standardList' : w
  );
  const isDataQueryIdentifyMenu = openedTokensForIdentify.includes('standardList');
  const isWtlFacilityIdentifyMenu =
    openedTokensForIdentify.includes('wtlFacility') ||
    openedTokensForIdentify.includes('wtlEquipment');
  /** 기존 플로팅은 유지. 신규 오픈만 intake에서 gate로 막음 */
  const layerClickDetail = useLayerClickDetail();
  /** 우클릭이 마지막 지도 클릭이면, 그 전에 시작한 좌클릭 식별 결과로 기본 모달을 다시 열지 않음 */
  const rightClickSupersedesLeftClickRef = useRef(false);
  const openLayerClickDetailRef = useRef(layerClickDetail.openFromIdentify);
  openLayerClickDetailRef.current = (popup, screenAnchor) => {
    if (rightClickSupersedesLeftClickRef.current) return;
    layerClickDetail.openFromIdentify(popup, screenAnchor);
  };
  /** 사진,동영상 등 자체 마커가 겹친 곳 — 기능에서 공통 기본 모달을 직접 연다 */
  useEffect(() => {
    const onOpen = (ev: Event) => {
      const detail = (ev as CustomEvent<LayerClickDetailOpenPayload>).detail;
      if (!detail?.popup) return;
      layerClickFollowPendingRef.current = true;
      setLayerClickFollowCoord(detail.popup.coordinate);
      openLayerClickDetailRef.current(detail.popup, detail.anchor);
    };
    window.addEventListener(LAYER_CLICK_DETAIL_OPEN_EVENT, onOpen);
    return () => window.removeEventListener(LAYER_CLICK_DETAIL_OPEN_EVENT, onOpen);
  }, []);
  /** 기능에서 연 겹침 목록은 처음 클릭한 지도 위치에 붙어 지도와 함께 움직인다 */
  const [layerClickFollowCoord, setLayerClickFollowCoord] = useState<[number, number] | null>(null);
  const layerClickFollowPendingRef = useRef(false);
  useEffect(() => {
    if (!layerClickDetail.open) setLayerClickFollowCoord(null);
  }, [layerClickDetail.open]);
  /** 다른 경로(일반 지도 클릭)로 새로 열린 목록은 따라가지 않는다 */
  useEffect(() => {
    if (layerClickFollowPendingRef.current) {
      layerClickFollowPendingRef.current = false;
      return;
    }
    setLayerClickFollowCoord(null);
  }, [layerClickDetail.placementToken]);
  const layerClickMapFollow = useMemo(
    () =>
      layerClickFollowCoord && mapInstanceRef.current
        ? { map: mapInstanceRef.current, coordinate: layerClickFollowCoord }
        : null,
    // eslint-disable-next-line react-hooks/exhaustive-deps -- 지도 인스턴스는 ref, 좌표가 바뀔 때만 갱신
    [layerClickFollowCoord, mapReady]
  );
  /** 그리기 시작 시 기본 모달만 닫기(고정창 kept 유지) */
  const closeLayerClickPrimaryRef = useRef(layerClickDetail.close);
  closeLayerClickPrimaryRef.current = layerClickDetail.close;
  const closeLayerClickAllRef = useRef(layerClickDetail.closeAll);
  closeLayerClickAllRef.current = layerClickDetail.closeAll;
  /** «데이터 목록»·속성 플로팅을 함께 끄기 — 좌측 업무 패널과 동시에 안 남김 */
  const dismissIdentifyChoosers = useCallback(() => {
    setIdentifyHoverFeature(null);
    closePopup();
    mapContextRef.current?.setMapSplitIdentifyPopup?.(null);
    closeLayerClickPrimaryRef.current?.();
  }, [closePopup, setIdentifyHoverFeature]);
  /** 시설·설비 다건 → 기본 모달 선택 시 getFacilityAtPoint용 클릭 좌표 */
  const layerClickIdentifyCoordRef = useRef<[number, number] | null>(null);
  const [viewportSize, setViewportSize] = useState({ w: 1280, h: 720 });
  useEffect(() => {
    const update = () =>
      setViewportSize({ w: window.innerWidth, h: window.innerHeight });
    update();
    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
  }, []);
  const popupFeatureCount =
    popupState?.results?.reduce((s, r) => s + r.features.length, 0) ?? 0;
  /** 도로 기본 합쳐보기(망도·대장 등) — 메뉴 없이 레이어만 켜진 상태 */
  const isRoadDefaultIdentifyOverlay =
    Boolean(mapContext?.roadDefaultViewActive) &&
    !mapContext?.roadLedgerPanelOpen &&
    !mapContext?.roadNetworkPanelOpen;
  /** 데이터조회·도로 기본 합쳐보기 다건 → 지도 위 «데이터 목록». 시설·설비 다건은 지도 기본 모달 */
  const showIdentifyOverlay =
    ((isDataQueryIdentifyMenu && mapContext?.dataQueryMapPickEnabled !== false) ||
      isRoadDefaultIdentifyOverlay) &&
    popupState != null &&
    popupElRef.current != null &&
    popupFeatureCount > 1;

  useEffect(() => {
    if (!showIdentifyOverlay) {
      setIdentifyHoverFeature(null);
      return;
    }
    setIdentifyHoverFeature(null);
    const map = mapInstanceRef.current;
    if (!map) return;
    for (const layer of map.getLayers().getArray()) {
      if (layer.get('listHighlightLayer') === true || layer.get('listSelectionLayer') === true) {
        const src = (layer as VectorLayer<VectorSource>).getSource();
        src?.clear();
      }
    }
  }, [showIdentifyOverlay, setIdentifyHoverFeature]);

  const openDataQueryListAtRow = useCallback(
    (tableName: string, row: Record<string, unknown>) => {
      const ctx = mapContextRef.current;
      if (!ctx) return;
      ctx.setIdentifyResultList?.(null);
      ctx.setIdentifySelectedRow?.(null);
      ctx.setDataQueryMapPick?.({ tableName, row });
      const sp = searchParamsRef.current;
      const rawOpened = sp.get('opened')?.split(',').filter(Boolean) || [];
      const nextOpened = rawOpened.includes('listView') ? rawOpened : [...rawOpened, 'listView'];
      const next = new URLSearchParams(Array.from(sp.entries()));
      next.set('opened', nextOpened.join(','));
      if (tableName) next.set('dataTable', tableName);
      next.delete('dataKey');
      router.push(`/map?${next.toString()}`);
    },
    [router]
  );

  // 지도 우클릭 → 주소 조회 완료(성공·실패) 후 플로팅 메뉴. «상세보기»에서만 주소정보 패널을 연다.
  const rightClickFetchSeqRef = useRef(0);
  const handleContextMenu = useCallback(
    (payload: {
      coordinate: [number, number];
      viewProjection: string;
      screenX: number;
      screenY: number;
    }) => {
      const setMapRightClickMenu = mapContext?.setMapRightClickMenu;
      if (!setMapRightClickMenu) return;

      const { coordinate, viewProjection, screenX, screenY } = payload;
      const wgs84 = transformCoordinate(coordinate, viewProjection, 'EPSG:4326');
      if (!wgs84) return;

      // 좌클릭 지도 기본 모달과 우클릭 메뉴가 동시에 남지 않게 기본 모달을 닫음
      rightClickSupersedesLeftClickRef.current = true;
      closeLayerClickPrimaryRef.current?.();
      notifyMapRightClick();
      if (mapContext?.addressParcelSeedGeom4326Ref) {
        mapContext.addressParcelSeedGeom4326Ref.current = null;
      }

      const fetchSeq = ++rightClickFetchSeqRef.current;
      setMapRightClickMenu(null);
      const prevCursor = document.body.style.cursor;
      document.body.style.cursor = 'wait';

      void (async () => {
        let pnu: string | null = null;
        let jibun: string | null = null;
        let road: string | null = null;
        let buildingName: string | null = null;
        let geomSeedAt: number | undefined;
        let addressError = false;

        try {
          const coord3857 = transformCoordinate(coordinate, viewProjection, 'EPSG:3857');
          if (coord3857) {
            const [x, y] = coord3857;
            try {
              const res = await call('', 'POST', {
                service: 'standardService',
                action: 'getJijukParcelAtPoint',
                params: { x, y },
              });
              const payloadRes = (res?.data ?? res) as {
                results?: { tableName?: string; features?: { data?: Record<string, unknown> }[] }[];
              };
              const results = Array.isArray(payloadRes?.results) ? payloadRes.results : [];
              const jijukResult = results.find((r) => String(r?.tableName ?? '').trim() === 'jijuk');
              const row = jijukResult?.features?.[0]?.data;
              const rowPnu = row?.pnu != null ? String(row.pnu).trim() : '';
              if (rowPnu) pnu = rowPnu;
              const seedGeom = parseParcelGeomField(row?.geom);
              if (seedGeom && mapContext?.addressParcelSeedGeom4326Ref) {
                mapContext.addressParcelSeedGeom4326Ref.current = seedGeom;
                geomSeedAt = Date.now();
              }
              const parcelJibun = row?.jibun != null ? String(row.jibun).trim() : '';
              const parcelJibunLooksFull =
                parcelJibun.length >= 8 &&
                /(도|특별|광역|자치)/u.test(parcelJibun) &&
                /(읍|면|동|리)/u.test(parcelJibun);
              if (parcelJibunLooksFull) jibun = parcelJibun;
            } catch {
              // 지적 조회 실패 시 브이월드 주소 조회로 이어감
            }
          }

          // 지번·도로명: 내부 DB(필지번호·건물·도로구간) 조합 우선, 비는 값만 브이월드로 보완
          if (coord3857) {
            try {
              const addrRes = await call('', 'POST', {
                service: 'standardService',
                action: 'getAddressAtPoint',
                params: { x: coord3857[0], y: coord3857[1], pnu: pnu ?? '' },
              });
              const addrPayload = (addrRes?.data ?? addrRes) as {
                road?: string | null;
                jibun?: string | null;
              };
              const dbRoad = addrPayload?.road?.trim() || '';
              const dbJibun = addrPayload?.jibun?.trim() || '';
              if (dbRoad) road = dbRoad;
              if (dbJibun) jibun = dbJibun;
            } catch {
              // DB 주소 조합 실패 시 브이월드로 이어감
            }
          }

          const [lon, lat] = wgs84;
          const apiKey = mapContext?.vworldApiKey?.trim();
          // 지적 지번·필지번호·DB 도로명이 모두 있으면 브이월드 호출 생략
          const needVworld = !road || !jibun || !pnu;
          if (!needVworld) {
            // 외부 주소 조회 불필요
          } else if (!apiKey) {
            addressError = true;
          } else {
            try {
              const result = await getAddressFromCoord(lon, lat, { apiKey });
              let roadText = road?.trim() || result?.road?.trim() || '';
              if (!roadText) {
                const roadOnly = await getAddressFromCoord(lon, lat, { apiKey, type: 'ROAD' });
                roadText = roadOnly?.road?.trim() || '';
              }
              if (!roadText) {
                const jibunHint = result?.jibun?.trim() || jibun || '';
                if (jibunHint) {
                  roadText =
                    (await findRoadAddressByJibun(jibunHint, { apiKey, lon, lat }))?.trim() || '';
                }
              }
              pnu = pnu ?? (result?.pnu?.trim() || null);
              jibun = result?.jibun?.trim() || jibun || null;
              road = roadText || null;
              buildingName = result?.buildingName?.trim() || null;
            } catch {
              addressError = true;
            }
          }
        } finally {
          document.body.style.cursor = prevCursor;
        }

        if (fetchSeq !== rightClickFetchSeqRef.current) return;

        setMapRightClickMenu({
          coordinate,
          viewProjection,
          screenX,
          screenY,
          addressError,
          pnu,
          jibun,
          road,
          buildingName,
          ...(geomSeedAt != null ? { geomSeedAt } : {}),
        });
      })();
    },
    [mapContext?.setMapRightClickMenu, mapContext?.vworldApiKey, mapContext?.addressParcelSeedGeom4326Ref]
  );
  useMapContextMenu(mapInstanceRef.current, mapReady, handleContextMenu);

  // 지도 좌클릭 → 우클릭 메뉴·우클릭 필지정보 패널 닫기
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!mapReady || !map) return;

    const onLeftClick = (evt: { originalEvent?: Event }) => {
      const oe = evt.originalEvent as MouseEvent | PointerEvent | undefined;
      if (oe && 'button' in oe && oe.button !== 0) return;

      rightClickSupersedesLeftClickRef.current = false;
      rightClickFetchSeqRef.current += 1;
      mapContextRef.current?.setMapRightClickMenu?.(null);
      mapContextRef.current?.setAddressInfoDetail?.(null);
    };

    map.on('singleclick', onLeftClick as never);
    return () => {
      map.un('singleclick', onLeftClick as never);
    };
  }, [mapReady]);

  const systemKey = systemKeyFromUrl;
  const detailWondoAvailable = useDetailWondoAvailable();
  const [detailWondoCheckedCount, setDetailWondoCheckedCount] = useState(0);
  const digitalMapAvailable = useDigitalMapAvailable();
  const [digitalMapCheckedCount, setDigitalMapCheckedCount] = useState(0);
  const mapControlGroups = useMemo((): MapControlGroup[] => {
    const base = mapControlGroupsForSystem(systemKey);
    return withDigitalMapControl(withDetailWondoControl(base, detailWondoAvailable), digitalMapAvailable);
  }, [systemKey, detailWondoAvailable, digitalMapAvailable]);

  const aerialViewPanelOpen = aerialPanelOpen || isAerialViewPanelExiting;
  const aerialButtonOn = aerialPanelOpen || aerialViewCheckedIds.size > 0;
  const leftOrthoBboxOn = (searchParams.get('opened') ?? '')
    .split(',')
    .some((key) => key.trim() === 'aerialOrtho');
  const activateAerialUnit = (unitId: string) => {
    setAerialViewCheckedIds((prev) => {
      if (prev.has(unitId)) return prev;
      const next = new Set(prev);
      next.add(unitId);
      return next;
    });
  };
  const aerialMarkerPopups = useAerialViewCheckedMarkers({
    enabled: aerialViewCheckedIds.size > 0,
    checkedUnitIds: aerialViewCheckedIds,
    showAll: false,
    fitView: false,
    onActivate: (unitId, kind, fileId) => {
      const id = fileId || unitId;
      activateAerialUnit(id);
      if ((kind === 'drone' || kind === 'panorama') && fileId) {
        setAerialListReveal({ id: fileId, kind, n: Date.now() });
      }
      setOrthoMetaWuKey(null);
    },
    onDeactivate: (id) => {
      setAerialViewCheckedIds((prev) => {
        if (!prev.has(id)) return prev;
        const next = new Set(prev);
        next.delete(id);
        return next;
      });
    },
  });
  const toggleOrthoUnit = (wuKey: number) => {
    const unitId = `wu-${wuKey}`;
    if (aerialViewCheckedIds.has(unitId)) {
      setAerialViewCheckedIds((prev) => {
        if (!prev.has(unitId)) return prev;
        const next = new Set(prev);
        next.delete(unitId);
        return next;
      });
      return;
    }
    for (const photo of aerialMarkerPopups.photos) photo.onClose();
    aerialMarkerPopups.pano?.onClose();
    activateAerialUnit(unitId);
    setAerialListReveal({ id: unitId, kind: 'ortho', n: Date.now() });
    setOrthoMetaWuKey(wuKey);
  };
  const checkedOrthoTuKeys = useMemo(() => {
    const next = new Set<number>();
    for (const id of aerialViewCheckedIds) {
      if (!id.startsWith('tu-')) continue;
      const tuKey = Number(id.slice(3));
      if (Number.isFinite(tuKey)) next.add(tuKey);
    }
    for (const unit of mockUnitsForKind('ortho')) {
      if (!aerialViewCheckedIds.has(unit.id)) continue;
      for (const file of unit.files) {
        if (file.status === 'done' && file.tuKey != null) next.add(file.tuKey);
      }
    }
    return [...next];
  }, [aerialViewCheckedIds]);
  const checkedOrthoWuKeys = useMemo(() => {
    const next = new Set<number>();
    for (const unit of mockUnitsForKind('ortho')) {
      const unitOn = aerialViewCheckedIds.has(unit.id);
      const fileOn = unit.files.some((file) => file.tuKey != null && aerialViewCheckedIds.has(file.id));
      if (!unitOn && !fileOn) continue;
      const wuKey = Number(unit.id.slice(3));
      if (Number.isFinite(wuKey)) next.add(wuKey);
    }
    return next;
  }, [aerialViewCheckedIds]);
  useAerialOrthoPanelBbox({
    enabled: checkedOrthoTuKeys.length > 0 && !leftOrthoBboxOn,
    tuKeys: checkedOrthoTuKeys,
    checkedWuKeys: checkedOrthoWuKeys,
    fitView: false,
    highlightWuKey: orthoOverlapMenu ? orthoOverlapHoverWu : null,
    onPick: (hit) => {
      const byUnit = new Map<number, { wuKey: number; label: string; date: string }>();
      const raw = hit.overlaps && hit.overlaps.length > 1 ? hit.overlaps : [`${hit.wuKey}:${hit.tuKey}`];
      for (const opt of raw) {
        const value = typeof opt === 'string' ? opt : opt.value;
        const wuKey = Number(value.split(':')[0]);
        if (!Number.isFinite(wuKey) || byUnit.has(wuKey)) continue;
        const unit = mockUnitsForKind('ortho').find((row) => row.id === `wu-${wuKey}`);
        byUnit.set(wuKey, {
          wuKey,
          label: unit?.workName?.trim() || (typeof opt === 'string' ? '' : opt.label),
          date: unit?.workDate?.trim() || '',
        });
      }
      const picks = [...byUnit.values()];
      if (picks.length > 1 && hit.clientX != null && hit.clientY != null) {
        const width = 320;
        const height = 36 + picks.length * 52;
        setOrthoOverlapMenu({
          x: Math.max(8, Math.min(hit.clientX + 8, window.innerWidth - width - 8)),
          y: Math.max(8, Math.min(hit.clientY + 8, window.innerHeight - height - 8)),
          items: picks,
        });
        return;
      }
      setOrthoOverlapMenu(null);
      toggleOrthoUnit(picks[0]?.wuKey ?? hit.wuKey);
    },
  });
  const orthoDataQueryTuKeys = mapContext?.orthoDataQueryTuKeys ?? [];
  const orthoDataQueryBboxOn = Boolean(mapContext?.orthoDataQueryBboxOn);
  useAerialOrthoCheckedTiles({
    enabled: aerialViewCheckedIds.size > 0 || orthoDataQueryTuKeys.length > 0,
    checkedUnitIds: aerialViewCheckedIds.size > 0 ? aerialViewCheckedIds : undefined,
    extraTuKeys: orthoDataQueryTuKeys,
    fitView: aerialViewCheckedIds.size === 0,
  });
  useOrthoExtentBboxLayer(orthoDataQueryBboxOn);
  useEffect(() => {
    if (orthoMetaWuKey == null) return;
    const unit = mockUnitsForKind('ortho').find((row) => row.id === `wu-${orthoMetaWuKey}`);
    const stillOn =
      aerialViewCheckedIds.has(`wu-${orthoMetaWuKey}`) ||
      Boolean(unit?.files.some((file) => aerialViewCheckedIds.has(file.id)));
    if (!stillOn) setOrthoMetaWuKey(null);
  }, [aerialViewCheckedIds, orthoMetaWuKey]);
  useEffect(() => {
    if (!aerialViewPanelOpen) setOrthoOverlapMenu(null);
  }, [aerialViewPanelOpen]);
  useEffect(() => {
    if (!orthoOverlapMenu) setOrthoOverlapHoverWu(null);
  }, [orthoOverlapMenu]);
  const photoId = aerialMarkerPopups.photos[0]?.file.id ?? null;
  useEffect(() => {
    if (photoId) setOrthoMetaWuKey(null);
  }, [photoId]);
  const checkedOrthoUnits = mockUnitsForKind('ortho').filter(
    (unit) =>
      aerialViewCheckedIds.has(unit.id) || unit.files.some((file) => aerialViewCheckedIds.has(file.id))
  );
  const orthoMetaUnit =
    (orthoMetaWuKey != null
      ? checkedOrthoUnits.find((unit) => unit.id === `wu-${orthoMetaWuKey}`)
      : null) ?? (checkedOrthoUnits.length === 1 ? checkedOrthoUnits[0] : null);
  const mapMeta =
    aerialMarkerPopups.pano || aerialMarkerPopups.photos.length > 0
      ? null
      : orthoMetaUnit
        ? { kindLabel: '드론영상', dateLabel: '작업일', ...aerialShotMeta(orthoMetaUnit) }
        : null;

  const totalIdentifyCount = identifyIntakePopup?.results?.reduce((s, r) => s + r.features.length, 0) ?? 0;
  const processedIdentifyPopupRef = useRef<typeof identifyIntakePopup>(null);

  // 지도 클릭 시 목록창(팝업) 없이 바로 '지도에서 선택된 항목' 데이터 패널로 열기
  // (좌측 popupState · 우측 mapSplitIdentifyPopup 공통)
  // mapContext는 ref로만 읽음 — options/visibleLayer 갱신으로 effect가 재실행·cancel 되지 않게
  useEffect(() => {
    if (totalIdentifyCount === 0 || !identifyIntakePopup?.results?.length) {
      if (totalIdentifyCount === 0) processedIdentifyPopupRef.current = null;
      return;
    }
    if (!mapContextRef.current) return;
    if (processedIdentifyPopupRef.current === identifyIntakePopup) return;
    let cancelled = false;

    const run = async () => {
      const withFeat = identifyIntakePopup.results.filter((r) => r.features.length > 0);
      if (withFeat.length === 0) return;

      const clearIdentifyIntake = () => {
        processedIdentifyPopupRef.current = identifyIntakePopup;
        closePopup();
        mapContextRef.current?.setMapSplitIdentifyPopup?.(null);
      };

      const rawOpened = searchParamsRef.current.get('opened')?.split(',').filter(Boolean) || [];
      const openedTokens = rawOpened.map((w) => (w === 'dataQuery' ? 'standardList' : w));

      let openScanLayers = new Set<string>();
      try {
        const res = await call('', 'POST', {
          service: 'configService',
          action: 'getServiceList',
          params: {},
        });
        if (cancelled) return;
        const body = res?.data ?? res;
        const ser = Array.isArray(body?.ser) ? body.ser : [];
        openScanLayers = collectOpenScanLayerTableNames(openedTokens, ser);
      } catch {
        if (cancelled) return;
        openScanLayers = new Set();
      }

      // await 이후 최신 panelOpen / setters
      const mapContext = mapContextRef.current;
      if (!mapContext || cancelled) return;

      const hitOpenScan = withFeat.some((r) => openScanLayers.has(String(r.tableName ?? '').trim()));

      /** 패널·하천 기본보기: 색인도 + AS + 종·횡단 + 구조물 — 겹치면 포인트 → 라인 → 폴리곤 */
      if (mapContext?.riverBasicPlanPanelOpen || mapContext?.riverDefaultViewActive) {
        type RbpHit = (typeof withFeat)[number];
        const cands: { tableName: string; rank: number; wi: number; layer: RbpHit }[] = [];
        for (let wi = 0; wi < withFeat.length; wi++) {
          const r = withFeat[wi];
          const tn = String(r.tableName ?? '').trim();
          if (!tn) continue;
          if (isRiverBasicPlanIndexDefineTable(tn)) {
            cands.push({
              tableName: tn,
              rank: riverBasicPlanIdentifyGeometryRank(tn),
              wi,
              layer: r,
            });
          } else if (isRiverBasicPlanMapAttachmentDefineTable(tn)) {
            cands.push({
              tableName: tn,
              rank: riverBasicPlanIdentifyGeometryRank(tn),
              wi,
              layer: r,
            });
          } else if (isRiverBasicPlanAsDefineTable(tn)) {
            cands.push({
              tableName: tn,
              rank: riverBasicPlanIdentifyGeometryRank(tn),
              wi,
              layer: r,
            });
          }
        }
        if (cands.length > 0) {
          cands.sort((a, b) => {
            if (a.rank !== b.rank) return a.rank - b.rank;
            // 폴리곤끼리면 색인도 > 기본계획(AS)
            const aIndex = isRiverBasicPlanIndexDefineTable(a.tableName) ? 0 : 1;
            const bIndex = isRiverBasicPlanIndexDefineTable(b.tableName) ? 0 : 1;
            if (aIndex !== bIndex) return aIndex - bIndex;
            return a.wi - b.wi;
          });
          const best = cands[0]!;
          const hitLayer = best.layer;

          if (isRiverBasicPlanIndexDefineTable(best.tableName)) {
            const fid = pickIdentifyOgcFid(hitLayer.features[0]?.data);
            if (fid == null) {
              if (cancelled) return;
              window.alert('식별된 색인도 도형의 고유 ID(ogc_fid)를 읽을 수 없습니다.');
              clearIdentifyIntake();
              return;
            }
            try {
              const prefer = mapContext.riverBasicPlanSelectedPlanRef?.current;
              const pickRes = await call('', 'POST', {
                service: 'riverBasicPlanService',
                action: 'getRiverBasicPlanPickFromIndex',
                params: {
                  indexOgcFid: fid,
                  indexDefineTable: best.tableName,
                  ...(prefer
                    ? {
                        preferPlanYear: prefer.planYear,
                        preferPlanName: prefer.planName,
                        ...(String(prefer.planLen ?? '').trim()
                          ? { preferPlanLen: prefer.planLen }
                          : {}),
                      }
                    : {}),
                },
              });
              if (cancelled) return;
              const pdata = pickRes?.data ?? pickRes;
              const riverName = String(pdata?.riverName ?? '').trim();
              if (!riverName) {
                window.alert(
                  '클릭한 색인도와 겹치는 기본계획(폴리곤)을 찾지 못했습니다. 하천·연도 데이터를 확인해 주세요.',
                );
                clearIdentifyIntake();
                return;
              }
              const tab = pdata?.tab === 'smallRiver' ? 'smallRiver' : 'river';
              mapContext.applyRiverBasicPlanMapPickRef.current?.({
                riverName,
                tab,
              });
              mapContext.setRiverBasicPlanIndexFromMap({
                indexOgcFid: fid,
                planYear: String(pdata?.planYear ?? '').trim(),
                planName: String(pdata?.planName ?? '').trim(),
                planLen: String(pdata?.planLen ?? '').trim(),
              });
            } catch (e) {
              if (cancelled) return;
              window.alert(e instanceof Error ? e.message : '색인도 연계 정보를 불러오지 못했습니다.');
            }
            clearIdentifyIntake();
            return;
          }

          if (isRiverBasicPlanAsDefineTable(best.tableName)) {
            const row = hitLayer.features[0]?.data;
            const riverName = pickIdentifyField(row, 'river_name');
            if (!riverName) {
              if (cancelled) return;
              window.alert('선택한 기본계획에서 하천명을 읽을 수 없습니다.');
              clearIdentifyIntake();
              return;
            }
            const tab = riverBasicPlanTabFromAsDefineTable(best.tableName);
            mapContext.applyRiverBasicPlanMapPickRef.current?.({ riverName, tab });
            const planYear = pickIdentifyField(row, 'plan_year') ?? '';
            const planName = pickIdentifyField(row, 'plan_name') ?? '';
            const planLen = pickIdentifyField(row, 'plan_len') ?? '';
            if (planYear || planName || planLen) {
              /** indexOgcFid <= 0 → 연도만 맞추고 색인 상세는 열지 않음 */
              mapContext.setRiverBasicPlanIndexFromMap({
                indexOgcFid: 0,
                planYear,
                planName,
                planLen,
              });
            }
            mapContext.riverBasicPlanExitIndexViewToDetailRef?.current?.();
            clearIdentifyIntake();
            return;
          }

          const tableName = String(hitLayer.tableName ?? '').trim();
          const row = hitLayer.features[0]?.data;
          const drawingOgcFid = pickIdentifyOgcFid(row);
          try {
            const pickRes = await call('', 'POST', {
              service: 'riverBasicPlanService',
              action: 'getRiverBasicPlanDrawingPickFromIdentify',
              params: {
                defineTableName: tableName,
                ogcFid: drawingOgcFid ?? undefined,
                row: row ?? null,
              },
            });
            if (cancelled) return;
            const pick = pickRes?.data ?? pickRes;
            const fileLayer = String(pick?.fileLayer ?? '').trim();
            const fileKey = String(pick?.fileKey ?? '').trim();
            if (!fileLayer || !fileKey) {
              window.alert('첨부 경로를 확인할 수 없습니다. 피처 속성·키 필드 설정을 확인해 주세요.');
              clearIdentifyIntake();
              return;
            }
            mapContext.setRiverBasicPlanDrawingFromMap({ fileLayer, fileKey });
          } catch (e) {
            if (cancelled) return;
            window.alert(e instanceof Error ? e.message : '도면 첨부 정보를 불러오지 못했습니다.');
          }
          clearIdentifyIntake();
          return;
        }
      }

      /** 하천점용: usage_data_as / solo / mgj → 목록·상세 선택 */
      if (
        mapContext?.usageDataAsPanelOpen &&
        mapContext.applyUsageDataAsMapPickRef
      ) {
        const usageLayerSet = new Set(
          USAGE_DATA_AS_WMS_LAYER_IDS.map((id) => id.toLowerCase())
        );
        const parentTable = USAGE_DATA_AS_WMS_LAYER_ID.toLowerCase();
        const ranked = withFeat
          .map((r, wi) => {
            const tn = String(r.tableName ?? '')
              .trim()
              .toLowerCase();
            if (!usageLayerSet.has(tn) || r.features.length === 0) return null;
            // 클릭 도형 중앙 맞춤: 필지·물건지(작은 도형)를 부모보다 우선
            const rank = tn === 'usage_data_as_solo' ? 0 : tn === 'usage_data_as_mgj' ? 1 : 2;
            return { wi, rank, layer: r, tn };
          })
          .filter((x): x is NonNullable<typeof x> => x != null)
          .sort((a, b) => (a.rank !== b.rank ? a.rank - b.rank : a.wi - b.wi));
        if (ranked.length > 0) {
          const pushOverlap = (
            overlapOptions: {
              value: string;
              label: string;
              extent3857?: [number, number, number, number] | null;
            }[],
            seen: Set<string>,
            layer: (typeof ranked)[number]['layer']
          ) => {
            for (const feat of layer.features) {
              const consCode = pickIdentifyConsCode(feat?.data);
              if (!consCode || seen.has(consCode)) continue;
              seen.add(consCode);
              const permit =
                pickIdentifyField(feat?.data, 'perm_num') ||
                pickIdentifyField(feat?.data, 'permit_no') ||
                pickIdentifyField(feat?.data, 'usage_name') ||
                consCode;
              overlapOptions.push({
                value: consCode,
                label: permit,
                extent3857: pickIdentifyExtent3857(feat?.data),
              });
            }
          };

          // select 후보: 본표(겹친 점용) 우선 — 자식만 있으면 전체 ranked
          const overlapOptions: {
            value: string;
            label: string;
            extent3857?: [number, number, number, number] | null;
          }[] = [];
          const seen = new Set<string>();
          const parentRanked = ranked.filter((x) => x.tn === parentTable);
          for (const { layer } of parentRanked.length > 0 ? parentRanked : ranked) {
            pushOverlap(overlapOptions, seen, layer);
          }

          // 상세 오픈·줌: 필지/물건지 우선(작은 도형)
          let primary: (typeof overlapOptions)[number] | null = null;
          const primarySeen = new Set<string>();
          const primaryOpts: typeof overlapOptions = [];
          for (const { layer } of ranked) {
            pushOverlap(primaryOpts, primarySeen, layer);
          }
          primary = primaryOpts[0] ?? overlapOptions[0] ?? null;

          if (!primary) {
            if (!cancelled) {
              window.alert('클릭한 점용 도형의 대장번호(cons_code)를 읽을 수 없습니다.');
            }
            clearIdentifyIntake();
            return;
          }
          // 목록 pick 핸들러보다 먼저 옵션 확정 (핸들러가 opts 누락 시 덮어쓰지 않도록)
          mapContext.setUsageDataAsMapHitOptions?.(
            overlapOptions.length > 1 ? overlapOptions : []
          );
          mapContext.applyUsageDataAsMapPickRef.current?.({
            consCode: primary.value,
            extent3857: primary.extent3857,
            overlapOptions,
          });
          clearIdentifyIntake();
          return;
        }
      }

      /**
       * 도로망도: 목록 패널만 열림(기본 합쳐보기 아님).
       * 기본 합쳐보기는 아래에서 대장 우선 후 망도로 처리.
       * 표지 점(rdl_network_ps)은 짝 선으로 풀어 왼쪽 상세 패널을 연다.
       */
      if (
        mapContext?.roadNetworkPanelOpen &&
        !mapContext?.roadDefaultViewActive &&
        mapContext.applyRoadNetworkMapPickRef
      ) {
        const roadHit = withFeat.find((r) => {
          const tn = String(r.tableName ?? '')
            .trim()
            .toLowerCase();
          return isRoadNetworkWmsLayerId(tn) && r.features.length > 0;
        });
        if (roadHit) {
          const tableName = String(roadHit.tableName ?? '')
            .trim()
            .toLowerCase();
          const ogc = pickIdentifyOgcFid(roadHit.features[0]?.data);
          if (ogc == null) {
            if (!cancelled) {
              window.alert('클릭한 도로망 도형의 고유 ID(ogc_fid)를 읽을 수 없습니다.');
            }
            clearIdentifyIntake();
            return;
          }
          mapContext.applyRoadNetworkMapPickRef.current?.({
            rowId: buildRoadNetworkRowId(tableName, ogc),
            extent3857: pickIdentifyExtent3857(roadHit.features[0]?.data),
          });
          clearIdentifyIntake();
          return;
        }
        const signHit = withFeat.find((r) => {
          const tn = String(r.tableName ?? '')
            .trim()
            .toLowerCase();
          return isRoadNetworkSignPointLayerId(tn) && r.features.length > 0;
        });
        if (signHit) {
          const ogc = pickIdentifyOgcFid(signHit.features[0]?.data);
          if (ogc == null) {
            if (!cancelled) {
              window.alert('클릭한 노선번호 표지의 고유 ID를 읽을 수 없습니다.');
            }
            clearIdentifyIntake();
            return;
          }
          try {
            const pickRes = await call('', 'POST', {
              service: 'roadNetworkService',
              action: 'resolveRoadNetworkLineFromSignPoint',
              params: { ogcFid: ogc },
            });
            if (cancelled) return;
            const pdata = pickRes?.data ?? pickRes;
            const rowId = String(pdata?.rowId ?? '').trim();
            if (!rowId) {
              if (!cancelled) {
                window.alert('이 노선번호 표지와 짝이 되는 도로망 선을 찾지 못했습니다.');
              }
              clearIdentifyIntake();
              return;
            }
            mapContext.applyRoadNetworkMapPickRef.current?.({
              rowId,
              extent3857: pickIdentifyExtent3857(signHit.features[0]?.data),
            });
          } catch (e) {
            if (!cancelled) {
              window.alert(
                e instanceof Error ? e.message : '노선번호 표지 정보를 불러오지 못했습니다.'
              );
            }
          }
          clearIdentifyIntake();
          return;
        }
      }

      /** 불법점용 관리카드: illegal_usage_as → 목록·상세 선택 */
      if (
        mapContext?.riverIllegalOccupationPanelOpen &&
        mapContext.applyRiverIllegalOccupationMapPickRef
      ) {
        const illegalLid = RIVER_ILLEGAL_OCCUPATION_WMS_LAYER_ID.toLowerCase();
        const illegalHit = withFeat.find((r) => {
          const tn = String(r.tableName ?? '')
            .trim()
            .toLowerCase();
          return tn === illegalLid && r.features.length > 0;
        });
        if (illegalHit) {
          const overlapOptions: { value: string; label: string }[] = [];
          const seen = new Set<string>();
          let firstMgmtNo = '';
          for (const feat of illegalHit.features) {
            const ogcFid =
              pickIdentifyField(feat?.data, 'ogc_fid') ||
              pickIdentifyField(feat?.data, 'id') ||
              pickIdentifyField(feat?.data, 'gid');
            if (!ogcFid || seen.has(ogcFid)) continue;
            seen.add(ogcFid);
            const mgmtNo =
              pickIdentifyField(feat?.data, 'mgmt_no') ||
              pickIdentifyField(feat?.data, 'MGMT_NO') ||
              '';
            if (!firstMgmtNo && mgmtNo) firstMgmtNo = mgmtNo;
            const label =
              pickIdentifyField(feat?.data, 'seq_no') ||
              pickIdentifyField(feat?.data, 'SEQ_NO') ||
              pickIdentifyField(feat?.data, 'location') ||
              pickIdentifyField(feat?.data, 'LOCATION') ||
              mgmtNo ||
              ogcFid;
            overlapOptions.push({ value: ogcFid, label });
          }
          const first = overlapOptions[0];
          if (!first) {
            // ogc_fid 없으면 관리번호로 목록 매칭
            const mgmtOnly =
              pickIdentifyField(illegalHit.features[0]?.data, 'mgmt_no') ||
              pickIdentifyField(illegalHit.features[0]?.data, 'MGMT_NO');
            if (!mgmtOnly) {
              if (!cancelled) {
                window.alert('클릭한 관리카드의 식별값을 읽을 수 없습니다.');
              }
              clearIdentifyIntake();
              return;
            }
            mapContext.applyRiverIllegalOccupationMapPickRef.current?.({
              ogcFid: '',
              mgmtNo: mgmtOnly,
            });
            clearIdentifyIntake();
            return;
          }
          mapContext.applyRiverIllegalOccupationMapPickRef.current?.({
            ogcFid: first.value,
            mgmtNo: firstMgmtNo || undefined,
            overlapOptions,
          });
          clearIdentifyIntake();
          return;
        }
      }

      /** 접도구역 건축물: road_frontage_building → 목록·상세 선택 */
      if (
        mapContext?.roadFrontageBuildingPanelOpen &&
        mapContext.applyRoadFrontageBuildingMapPickRef
      ) {
        const buildingLid = ROAD_FRONTAGE_BUILDING_WMS_LAYER_ID.toLowerCase();
        const buildingHit = withFeat.find((r) => {
          const tn = String(r.tableName ?? '')
            .trim()
            .toLowerCase();
          return tn === buildingLid && r.features.length > 0;
        });
        if (buildingHit) {
          const overlapOptions: {
            value: string;
            label: string;
            extent3857?: [number, number, number, number] | null;
          }[] = [];
          const seen = new Set<string>();
          for (const feat of buildingHit.features) {
            const ftrIdn =
              pickIdentifyField(feat?.data, 'ftr_idn') ||
              pickIdentifyField(feat?.data, 'ftrIdn');
            if (!ftrIdn || seen.has(ftrIdn)) continue;
            seen.add(ftrIdn);
            const label =
              pickIdentifyField(feat?.data, 'loc_adr') ||
              pickIdentifyField(feat?.data, 'route_nam') ||
              ftrIdn;
            overlapOptions.push({
              value: ftrIdn,
              label,
              extent3857: pickIdentifyExtent3857(feat?.data),
            });
          }
          const first = overlapOptions[0];
          if (!first) {
            if (!cancelled) {
              window.alert('클릭한 건축물의 대장번호를 읽을 수 없습니다.');
            }
            clearIdentifyIntake();
            return;
          }
          mapContext.setRoadFrontageBuildingMapHitOptions?.(
            overlapOptions.length > 1 ? overlapOptions : []
          );
          mapContext.applyRoadFrontageBuildingMapPickRef.current?.({
            ftrIdn: first.value,
            extent3857: first.extent3857,
            overlapOptions,
          });
          clearIdentifyIntake();
          return;
        }
      }

      /** 접도구역 표주: road_frontage_marker_item → 노선 상세 선택 */
      if (
        mapContext?.roadFrontageMarkerPanelOpen &&
        mapContext.applyRoadFrontageMarkerMapPickRef
      ) {
        const markerLid = ROAD_FRONTAGE_MARKER_ITEM_WMS_LAYER_ID.toLowerCase();
        const markerHit = withFeat.find((r) => {
          const tn = String(r.tableName ?? '')
            .trim()
            .toLowerCase();
          return tn === markerLid && r.features.length > 0;
        });
        if (markerHit) {
          const overlapOptions: {
            value: string;
            label: string;
            extent3857?: [number, number, number, number] | null;
          }[] = [];
          const overlapMeta: {
            ledgerId: string;
            markerItemId: string;
            label: string;
            extent3857?: [number, number, number, number] | null;
          }[] = [];
          const seen = new Set<string>();
          for (const feat of markerHit.features) {
            const markerItemId = pickIdentifyField(feat?.data, 'id');
            const parentId =
              pickIdentifyField(feat?.data, 'parent_id') ||
              pickIdentifyField(feat?.data, 'parentId');
            if (!markerItemId || !parentId || seen.has(markerItemId)) continue;
            seen.add(markerItemId);
            const label =
              pickIdentifyField(feat?.data, 'install_location') ||
              pickIdentifyField(feat?.data, 'station_distance') ||
              markerItemId;
            const extent3857 = pickIdentifyExtent3857(feat?.data);
            overlapOptions.push({ value: markerItemId, label, extent3857 });
            overlapMeta.push({ ledgerId: parentId, markerItemId, label, extent3857 });
          }
          const first = overlapMeta[0];
          if (!first) {
            if (!cancelled) {
              window.alert('클릭한 표주의 노선 정보를 읽을 수 없습니다.');
            }
            clearIdentifyIntake();
            return;
          }
          mapContext.setRoadFrontageMarkerMapHitOptions?.(
            overlapOptions.length > 1 ? overlapOptions : []
          );
          mapContext.applyRoadFrontageMarkerMapPickRef.current?.({
            ledgerId: first.ledgerId,
            markerItemId: first.markerItemId,
            extent3857: first.extent3857,
            overlapOptions,
          });
          clearIdentifyIntake();
          return;
        }
      }

      /** 공통 점용대장·하천/건설 기본보기: occupationLedger* → 왼쪽 상세 */
      if (
        (mapContext?.occupationLedgerPanelOpen ||
          mapContext?.riverDefaultViewActive ||
          mapContext?.buildDefaultViewActive) &&
        mapContext.applyOccupationLedgerMapPickRef
      ) {
        const openedRaw = searchParamsRef.current.get('opened')?.split(',').filter(Boolean) || [];
        const openedSerEng = findOpenedOccupationLedgerSerEng(openedRaw);
        const candidateSerEngs: string[] = [];
        if (openedSerEng) candidateSerEngs.push(openedSerEng);
        else if (mapContext.riverDefaultViewActive) {
          candidateSerEngs.push('waterOccupationLedger');
        } else if (mapContext.buildDefaultViewActive) {
          candidateSerEngs.push('roadOccupationLedger', 'publicOccupationLedger');
        }
        let handledOccupation = false;
        for (const serEng of candidateSerEngs) {
          const binding = getOccupationLedgerBinding({ serEng });
          if (!binding) continue;
          const hits = collectOccupationIdentifyHits(withFeat, binding);
          if (hits.length === 0) continue;
          const overlapOptions: IdentifyOverlapOption[] = hits.map((h) => ({
            value: h.rowKey,
            label: h.permitNo || h.rowKey,
            extent3857: h.extent3857,
          }));
          const first = overlapOptions[0];
          if (!first) {
            if (!cancelled) {
              window.alert('클릭한 점용 도형의 대장번호를 읽을 수 없습니다.');
            }
            clearIdentifyIntake();
            return;
          }
          mapContext.setOccupationLedgerMapHitOptions?.(
            overlapOptions.length > 1 ? overlapOptions : []
          );
          mapContext.applyOccupationLedgerMapPickRef.current?.({
            rowKey: first.value,
            extent3857: first.extent3857,
            overlapOptions,
            serEng: binding.serEng,
          });
          clearIdentifyIntake();
          handledOccupation = true;
          break;
        }
        if (handledOccupation) return;
      }

      /** 점사용료: 본표 + 점용 오버레이(공통점용과 동일 겹침 목록) */
      if (mapContext?.useFeePanelOpen && mapContext.applyUseFeeMapPickRef) {
        const openedRaw = searchParamsRef.current.get('opened')?.split(',').filter(Boolean) || [];
        const system = String(searchParamsRef.current.get('system') ?? '').trim();
        const feeSerEng = findOpenedUseFeeSerEng(openedRaw);
        const feeBinding = getUseFeeBinding({
          serEng: feeSerEng,
          system: system || undefined,
        });
        const feeLid = getUseFeeWmsLayerId({
          serEng: feeSerEng,
          system: system || undefined,
        }).toLowerCase();

        const overlapOptions: IdentifyOverlapOption[] = [];
        const seenFeeId = new Set<string>();
        for (const r of withFeat) {
          const tn = String(r.tableName ?? '')
            .trim()
            .toLowerCase();
          if (tn !== feeLid) continue;
          for (const feat of r.features) {
            const feeId = pickIdentifyField(feat?.data, 'id');
            if (!feeId || seenFeeId.has(feeId)) continue;
            seenFeeId.add(feeId);
            const ledger =
              pickIdentifyField(feat?.data, 'ledger_no') ||
              pickIdentifyField(feat?.data, 'ledgerNo') ||
              feeId;
            overlapOptions.push({
              value: feeId,
              label: ledger,
              extent3857: pickIdentifyExtent3857(feat?.data),
            });
          }
        }

        const occBinding = getOccupationLedgerBinding({ system: feeBinding.systemKey });
        const permitNos: string[] = [];
        const permitExtent = new Map<string, IdentifyOverlapOption['extent3857']>();
        if (occBinding) {
          for (const h of collectOccupationIdentifyHits(withFeat, occBinding)) {
            const no = String(h.permitNo ?? '').trim();
            if (!no) continue;
            permitNos.push(no);
            if (!permitExtent.has(no)) permitExtent.set(no, h.extent3857);
          }
        }
        const usageLayerSet = new Set(
          USAGE_DATA_AS_WMS_LAYER_IDS.map((id) => id.toLowerCase())
        );
        for (const r of withFeat) {
          const tn = String(r.tableName ?? '')
            .trim()
            .toLowerCase();
          if (!usageLayerSet.has(tn) || r.features.length === 0) continue;
          for (const feat of r.features) {
            const no =
              pickIdentifyConsCode(feat?.data) ||
              pickIdentifyField(feat?.data, 'perm_num') ||
              pickIdentifyField(feat?.data, 'permit_no');
            if (!no) continue;
            permitNos.push(no);
            if (!permitExtent.has(no)) {
              permitExtent.set(no, pickIdentifyExtent3857(feat?.data));
            }
          }
        }

        const uniquePermits = [...new Set(permitNos)].slice(0, 50);
        if (uniquePermits.length > 0) {
          try {
            const lookupRes = await call('', 'POST', {
              service: 'useFeeService',
              action: 'listUseFeeHitsByLedgerNos',
              params: {
                ledgerNos: uniquePermits,
                serEng: feeSerEng ?? feeBinding.serEng,
                system: system || feeBinding.systemKey,
              },
            });
            if (cancelled) return;
            const lookupData = lookupRes?.data ?? lookupRes;
            const lookupRows = Array.isArray(lookupData?.rows) ? lookupData.rows : [];
            for (const raw of lookupRows) {
              const feeId = String((raw as { id?: unknown })?.id ?? '').trim();
              if (!feeId || seenFeeId.has(feeId)) continue;
              seenFeeId.add(feeId);
              const ledger =
                String((raw as { ledgerNo?: unknown })?.ledgerNo ?? '').trim() || feeId;
              overlapOptions.push({
                value: feeId,
                label: ledger,
                extent3857: permitExtent.get(ledger) ?? null,
              });
            }
          } catch {
            /* 점용→점사용료 조회 실패 시 본표 히트만 사용 */
          }
        }

        const first = overlapOptions[0];
        if (first) {
          mapContext.setUseFeeMapHitOptions?.(
            overlapOptions.length > 1 ? overlapOptions : []
          );
          mapContext.applyUseFeeMapPickRef.current?.({
            id: first.value,
            extent3857: first.extent3857,
            overlapOptions,
          });
          clearIdentifyIntake();
          return;
        }
      }

      /**
       * 도로대장 목록 또는 도로 시스템 기본 합쳐보기.
       * 대장(a0020000) 우선 → 없으면 기본 모드에서만 망도.
       * 시설 define는 대장 목록 패널이 열린 경우만.
       * 기본 합쳐보기에서 다건이면 «데이터 목록»으로 고른 뒤 좌측 패널(대장·망도).
       */
      if (
        (mapContext?.roadLedgerPanelOpen || mapContext?.roadDefaultViewActive) &&
        mapContext.setRoadLedgerIdentifyRow
      ) {
        if (
          mapContext.roadDefaultViewActive &&
          !mapContext.roadLedgerPanelOpen &&
          totalIdentifyCount > 1 &&
          identifyIntakePopup === popupState
        ) {
          mapContext.setMapSplitIdentifyPopup?.(null);
          processedIdentifyPopupRef.current = identifyIntakePopup;
          return;
        }

        if (mapContext.roadLedgerPanelOpen) {
          const facilityIdSet = new Set(getAllRoadLedgerDocLayerIds());
          const facilityHit = withFeat.find((r) => {
            const tn = String(r.tableName ?? '')
              .trim()
              .toLowerCase();
            return facilityIdSet.has(tn) && r.features.length > 0;
          });
          if (facilityHit && mapContext.setRoadLedgerFacilityModal) {
            const shouldOpenRouteDetail = !mapContext.roadLedgerIdentifyRow;
            const tableName = String(facilityHit.tableName ?? '')
              .trim()
              .toLowerCase();
            const raw = facilityHit.features[0]?.data;
            const dataRow =
              raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : null;
            const ogc = pickIdentifyOgcFid(dataRow ?? undefined);
            if (ogc != null) {
              try {
                const pickRes = await call('', 'POST', {
                  service: 'roadLedgerService',
                  action: 'getRoadLedgerFacilityFeatureByOgcFid',
                  params: { defineTableName: tableName, ogcFid: ogc },
                });
                if (cancelled) return;
                const pdata = pickRes?.data ?? pickRes;
                const fullRow = pdata?.row as Record<string, unknown> | null | undefined;
                const kor = String(pdata?.defineTableKorName ?? '').trim();
                if (fullRow && typeof fullRow === 'object') {
                  if (shouldOpenRouteDetail && mapContext.setRoadLedgerIdentifyRow) {
                    const facilityRdid = String(pickRoadLedgerField(fullRow, 'rdid') ?? '').trim();
                    if (facilityRdid.length >= ROAD_LEDGER_RDID_MIN_LEN_FOR_FACILITY_JOIN) {
                      try {
                        const masterRes = await call('', 'POST', {
                          service: 'roadLedgerService',
                          action: 'getRoadLedgerMasterRowForFacilityRdid',
                          params: { facilityRdid },
                        });
                        if (!cancelled) {
                          const mdata = masterRes?.data ?? masterRes;
                          const masterRow = mdata?.row as Record<string, unknown> | null | undefined;
                          if (masterRow && typeof masterRow === 'object') {
                            mapContext.setRoadLedgerIdentifyRow(masterRow);
                          }
                        }
                      } catch {
                        // 노선 상세 없이 시설 모달만
                      }
                    }
                  }
                  mapContext.setRoadLedgerFacilityModal({
                    row: fullRow,
                    defineTableName: tableName,
                    defineTableTitle: kor || tableName,
                    pickFromMap: true,
                    inline: isRoadLedgerDrawingLayerId(tableName),
                  });
                }
              } catch (e) {
                if (!cancelled) {
                  window.alert(
                    e instanceof Error ? e.message : '시설 정보를 불러오지 못했습니다.',
                  );
                }
              }
              clearIdentifyIntake();
              return;
            }
          }
        }

        const roadHit = withFeat.find(
          (r) =>
            String(r.tableName ?? '')
              .trim()
              .toLowerCase() === 'a0020000' && r.features.length > 0
        );
        if (roadHit) {
          mapContext.setRoadLedgerFacilityModal?.(null);
          mapContext.setRoadNetworkSelectedId?.(null);
          mapContext.setRoadNetworkOverlayRows?.([]);
          const row = roadHit.features[0]?.data;
          if (row && typeof row === 'object') {
            mapContext.setRoadLedgerIdentifyRow(row as Record<string, unknown>);
          }
          clearIdentifyIntake();
          return;
        }

        if (
          mapContext.roadDefaultViewActive &&
          mapContext.applyRoadNetworkMapPickRef
        ) {
          const roadNetHit = withFeat.find((r) => {
            const tn = String(r.tableName ?? '')
              .trim()
              .toLowerCase();
            return isRoadNetworkWmsLayerId(tn) && r.features.length > 0;
          });
          if (roadNetHit) {
            const tableName = String(roadNetHit.tableName ?? '')
              .trim()
              .toLowerCase();
            const ogc = pickIdentifyOgcFid(roadNetHit.features[0]?.data);
            if (ogc == null) {
              if (!cancelled) {
                window.alert('클릭한 도로망 도형의 고유 ID(ogc_fid)를 읽을 수 없습니다.');
              }
              clearIdentifyIntake();
              return;
            }
            mapContext.setRoadLedgerIdentifyRow(null);
            mapContext.setRoadLedgerFacilityModal?.(null);
            mapContext.applyRoadNetworkMapPickRef.current?.({
              rowId: buildRoadNetworkRowId(tableName, ogc),
              extent3857: pickIdentifyExtent3857(roadNetHit.features[0]?.data),
            });
            clearIdentifyIntake();
            return;
          }

          const signHit = withFeat.find((r) => {
            const tn = String(r.tableName ?? '')
              .trim()
              .toLowerCase();
            return isRoadNetworkSignPointLayerId(tn) && r.features.length > 0;
          });
          if (signHit) {
            const ogc = pickIdentifyOgcFid(signHit.features[0]?.data);
            if (ogc == null) {
              if (!cancelled) {
                window.alert('클릭한 노선번호 표지의 고유 ID를 읽을 수 없습니다.');
              }
              clearIdentifyIntake();
              return;
            }
            try {
              const pickRes = await call('', 'POST', {
                service: 'roadNetworkService',
                action: 'resolveRoadNetworkLineFromSignPoint',
                params: { ogcFid: ogc },
              });
              if (cancelled) return;
              const pdata = pickRes?.data ?? pickRes;
              const rowId = String(pdata?.rowId ?? '').trim();
              if (!rowId) {
                if (!cancelled) {
                  window.alert('이 노선번호 표지와 짝이 되는 도로망 선을 찾지 못했습니다.');
                }
                clearIdentifyIntake();
                return;
              }
              mapContext.setRoadLedgerIdentifyRow(null);
              mapContext.setRoadLedgerFacilityModal?.(null);
              mapContext.applyRoadNetworkMapPickRef.current?.({
                rowId,
                extent3857: pickIdentifyExtent3857(signHit.features[0]?.data),
              });
            } catch (e) {
              if (!cancelled) {
                window.alert(
                  e instanceof Error
                    ? e.message
                    : '노선번호 표지 정보를 불러오지 못했습니다.'
                );
              }
            }
            clearIdentifyIntake();
            return;
          }
        }
      }

      /** 영덕 로컬 도로대장: p_* 시설 → 모달 / p_mroad 노선 → 상세 */
      if (mapContext?.localRoadLedgerPanelOpen && mapContext.setLocalRoadLedgerIdentifyRow) {
        const facilityIdSet = new Set(getAllLocalRoadLedgerFacilityLayerIds());
        const facilityHit = withFeat.find((r) => {
          const tn = String(r.tableName ?? '')
            .trim()
            .toLowerCase();
          return facilityIdSet.has(tn) && r.features.length > 0;
        });
        if (facilityHit && mapContext.setLocalRoadLedgerFacilityModal) {
          const shouldOpenRouteDetail = !mapContext.localRoadLedgerIdentifyRow;
          const tableName = String(facilityHit.tableName ?? '')
            .trim()
            .toLowerCase();
          const raw = facilityHit.features[0]?.data;
          const dataRow =
            raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : null;
          const gid = pickLocalRoadLedgerGid(dataRow) ?? pickIdentifyOgcFid(dataRow ?? undefined);
          if (gid != null) {
            try {
              const pickRes = await call('', 'POST', {
                service: 'localRoadLedgerService',
                action: 'getLocalRoadLedgerFacilityFeatureByGid',
                params: { tableName, gid },
              });
              if (cancelled) return;
              const pdata = pickRes?.data ?? pickRes;
              const fullRow = pdata?.row as Record<string, unknown> | null | undefined;
              const kor = String(pdata?.tableKorName ?? '').trim();
              if (fullRow && typeof fullRow === 'object') {
                if (shouldOpenRouteDetail && mapContext.setLocalRoadLedgerIdentifyRow) {
                  const rNo = String(pickLocalRoadLedgerField(fullRow, 'r_no') ?? '').trim();
                  const gNo = String(pickLocalRoadLedgerField(fullRow, 'g_no') ?? '').trim();
                  if (rNo && gNo) {
                    try {
                      const masterRes = await call('', 'POST', {
                        service: 'localRoadLedgerService',
                        action: 'getLocalRoadLedgerMasterRowForFacilityRoute',
                        params: { rNo, gNo },
                      });
                      if (!cancelled) {
                        const mdata = masterRes?.data ?? masterRes;
                        const masterRow = mdata?.row as Record<string, unknown> | null | undefined;
                        if (masterRow && typeof masterRow === 'object') {
                          mapContext.setLocalRoadLedgerIdentifyRow(masterRow);
                        }
                      }
                    } catch {
                      // 노선 상세 없이 시설 모달만
                    }
                  }
                }
                mapContext.setLocalRoadLedgerFacilityModal({
                  row: fullRow,
                  defineTableName: tableName,
                  defineTableTitle: kor || tableName,
                  pickFromMap: true,
                });
              }
            } catch (e) {
              if (!cancelled) {
                window.alert(
                  e instanceof Error ? e.message : '시설 정보를 불러오지 못했습니다.',
                );
              }
            }
            clearIdentifyIntake();
            return;
          }
        }

        const localRoadHit = withFeat.find(
          (r) =>
            String(r.tableName ?? '')
              .trim()
              .toLowerCase() === LOCAL_ROAD_LEDGER_SUMMARY_LAYER_ID && r.features.length > 0
        );
        if (localRoadHit) {
          mapContext.setLocalRoadLedgerFacilityModal?.(null);
          const row = localRoadHit.features[0]?.data;
          if (row && typeof row === 'object') {
            mapContext.setLocalRoadLedgerIdentifyRow(row as Record<string, unknown>);
          }
          clearIdentifyIntake();
          return;
        }
      }

      /** 나의지도 레이어 → 공통 상세 모달 대신 나의지도 상세 패널 */
      const myMapHit = await findMyMapIdentifyHit(withFeat);
      if (cancelled) return;
      if (myMapHit) {
        const row = myMapHit.features[0]?.data;
        if (row && typeof row === 'object') {
          const detail: MyMapIdentifyPickDetail = {
            tableName: myMapHit.tableName,
            row: row as Record<string, unknown>,
          };
          window.dispatchEvent(new CustomEvent(MY_MAP_IDENTIFY_PICK_EVENT, { detail }));
        }
        clearIdentifyIntake();
        return;
      }
      if (hitOpenScan) {
        if (cancelled) return;
        window.alert('하천 기본계획 패널이 열린 상태입니다. 스캔 보기는 추후 구현 예정입니다.');
        clearIdentifyIntake();
        return;
      }

      const isDataQueryMenu = openedTokens.includes('standardList');
      const isRoadInfraMenu = openedTokens.includes('roadInfra');
      /** 데이터조회·시설관리에서만 지도 클릭 → 목록/상세 */
      if (isDataQueryMenu) {
        if (mapContext.dataQueryMapPickEnabled === false) {
          clearIdentifyIntake();
          return;
        }
        const layer = withFeat.find((r) => r.isSplitLayer) ?? withFeat[0];
        if (!layer) return;
        /** 여러 건: 지도 위 목록 유지. 좌측 클릭만(우측 분할은 기존 식별 목록). */
        if (totalIdentifyCount > 1 && identifyIntakePopup === popupState) {
          mapContext.setMapSplitIdentifyPopup?.(null);
          processedIdentifyPopupRef.current = identifyIntakePopup;
          return;
        }
        if (totalIdentifyCount > 1) {
          mapContext.setIdentifyResultList(identifyIntakePopup);
          mapContext.setIdentifySelectedRow(null);
          const nextOpened = rawOpened.includes('listView') ? rawOpened : [...rawOpened, 'listView'];
          const next = new URLSearchParams(Array.from(searchParamsRef.current.entries()));
          next.set('opened', nextOpened.join(','));
          next.set('dataTable', layer.tableName);
          next.delete('dataKey');
          router.push(`/map?${next.toString()}`);
          clearIdentifyIntake();
          return;
        }
        const feature = layer.features[0]?.data;
        if (feature && typeof feature === 'object') {
          openDataQueryListAtRow(layer.tableName, feature as Record<string, unknown>);
        }
        clearIdentifyIntake();
        return;
      }

      const isWtlFacilityMenu =
        openedTokens.includes('wtlFacility') || openedTokens.includes('wtlEquipment');
      if (isWtlFacilityMenu) {
        const owned = collectLayerClickDetailMatchCloseOwnedNames(openedTokens);
        const resolveScreenAnchor = (popup: typeof identifyIntakePopup) => {
          let screenAnchor: { top: number; left: number } | null = null;
          const sp = popup.screenPixel;
          if (sp && Number.isFinite(sp.left) && Number.isFinite(sp.top)) {
            screenAnchor = { left: sp.left, top: sp.top };
          } else {
            const map = mapInstanceRef.current;
            const coord = popup.coordinate;
            if (map && Array.isArray(coord) && coord.length >= 2) {
              const pixel = map.getPixelFromCoordinate(coord as [number, number]);
              const el = map.getTargetElement?.() as HTMLElement | null | undefined;
              const rect = el?.getBoundingClientRect?.();
              if (
                pixel &&
                Number.isFinite(pixel[0]) &&
                Number.isFinite(pixel[1]) &&
                rect
              ) {
                screenAnchor = {
                  left: rect.left + pixel[0],
                  top: rect.top + pixel[1],
                };
              }
            }
          }
          return screenAnchor;
        };

        const coord = identifyIntakePopup.coordinate;
        if (
          Array.isArray(coord) &&
          coord.length >= 2 &&
          Number.isFinite(coord[0]) &&
          Number.isFinite(coord[1])
        ) {
          layerClickIdentifyCoordRef.current = [coord[0], coord[1]];
        } else {
          layerClickIdentifyCoordRef.current = null;
        }

        if (totalIdentifyCount === 1) {
          const layer = withFeat.find((r) => r.isSplitLayer) ?? withFeat[0];
          if (!layer) {
            clearIdentifyIntake();
            return;
          }
          if (layerResultIsOwned(layer, owned)) {
            const detail: WtlFacilityIdentifyPickDetail = {
              tableName: layer.tableName,
              physicalTable: layer.physicalTable ?? null,
              coordinate: identifyIntakePopup.coordinate,
              feature: layer.features[0]?.data ?? null,
            };
            window.dispatchEvent(
              new CustomEvent(WTL_FACILITY_IDENTIFY_PICK_EVENT, { detail })
            );
            clearIdentifyIntake();
            return;
          }
          openLayerClickDetailRef.current(
            identifyIntakePopup,
            resolveScreenAnchor(identifyIntakePopup)
          );
          clearIdentifyIntake();
          return;
        }

        /** 다건: 지도 기본 모달(레이어 선택) — FeatureIdentifyPopup과 화면 분리하지 않음 */
        openLayerClickDetailRef.current(
          identifyIntakePopup,
          resolveScreenAnchor(identifyIntakePopup)
        );
        clearIdentifyIntake();
        return;
      }

      if (!isRoadInfraMenu) {
        /** 자체 클릭 모달·identify 가로채기 패널·데이터조회·도로기반이 아니면 목록표시 필드 플로팅.
         * 관망·시설·설비만 열린 경우: 소유 레이어가 아닌 히트만 전역 상세로 연다. */
        const panelBlocked = isLayerClickDetailBlockedByPanelFlags({
          riverBasicPlanPanelOpen: mapContext.riverBasicPlanPanelOpen,
          usageDataAsPanelOpen: mapContext.usageDataAsPanelOpen,
          roadNetworkPanelOpen: mapContext.roadNetworkPanelOpen,
          riverIllegalOccupationPanelOpen: mapContext.riverIllegalOccupationPanelOpen,
          roadFrontageBuildingPanelOpen: mapContext.roadFrontageBuildingPanelOpen,
          roadFrontageMarkerPanelOpen: mapContext.roadFrontageMarkerPanelOpen,
          occupationLedgerPanelOpen: mapContext.occupationLedgerPanelOpen,
          useFeePanelOpen: mapContext.useFeePanelOpen,
          roadLedgerPanelOpen: mapContext.roadLedgerPanelOpen,
          localRoadLedgerPanelOpen: mapContext.localRoadLedgerPanelOpen,
          roadDefaultViewActive: mapContext.roadDefaultViewActive,
          riverDefaultViewActive: mapContext.riverDefaultViewActive,
          buildDefaultViewActive: mapContext.buildDefaultViewActive,
          fmsLinkagePanelOpen: mapContext.fmsLinkagePanelOpen,
        });
        const otherBlocked = hasNonMatchCloseBlockedOpened(openedTokens);
        if (!panelBlocked && !otherBlocked) {
          let popupForDetail = identifyIntakePopup;
          if (isLayerClickDetailCloseOnMatchOpened(openedTokens)) {
            const owned = collectLayerClickDetailMatchCloseOwnedNames(openedTokens);
            const filtered = filterIdentifyPopupExcludingOwned(
              identifyIntakePopup,
              owned
            );
            if (!filtered) {
              clearIdentifyIntake();
              return;
            }
            popupForDetail = filtered;
          }
          const map = mapInstanceRef.current;
          const coord = popupForDetail.coordinate;
          let screenAnchor: { top: number; left: number } | null = null;
          const sp = popupForDetail.screenPixel;
          if (
            sp &&
            Number.isFinite(sp.left) &&
            Number.isFinite(sp.top)
          ) {
            /** 실제 마우스 client 좌표 — 모달 모서리 기준 */
            screenAnchor = { left: sp.left, top: sp.top };
          } else if (map && Array.isArray(coord) && coord.length >= 2) {
            const pixel = map.getPixelFromCoordinate(coord as [number, number]);
            const el = map.getTargetElement?.() as HTMLElement | null | undefined;
            const rect = el?.getBoundingClientRect?.();
            if (
              pixel &&
              Number.isFinite(pixel[0]) &&
              Number.isFinite(pixel[1]) &&
              rect
            ) {
              screenAnchor = {
                left: rect.left + pixel[0],
                top: rect.top + pixel[1],
              };
            }
          }
          openLayerClickDetailRef.current(popupForDetail, screenAnchor);
        }
        clearIdentifyIntake();
        return;
      }

      const layer = withFeat.find((r) => r.isSplitLayer) ?? withFeat[0];
      if (!layer) return;
      const feature = totalIdentifyCount === 1 ? layer.features[0].data : null;
      mapContext.setIdentifyResultList(identifyIntakePopup);
      mapContext.setIdentifySelectedRow(feature);
      const nextOpened = rawOpened.includes('listView') ? rawOpened : [...rawOpened, 'listView'];
      const next = new URLSearchParams(Array.from(searchParamsRef.current.entries()));
      next.set('opened', nextOpened.join(','));
      next.set('dataTable', layer.tableName);
      next.delete('dataKey');
      router.push(`/map?${next.toString()}`);
      clearIdentifyIntake();
    };

    void run();
    return () => {
      cancelled = true;
    };
  }, [
    totalIdentifyCount,
    identifyIntakePopup,
    popupState,
    router,
    closePopup,
    openDataQueryListAtRow,
  ]);

  // 맵 뷰 정보 (줌, 좌표계, 중심 좌표) 실시간 추적
  const viewInfo = useMapViewInfo(mapInstanceRef.current, mapReady);

  // view.padding 반영 "시각적 중심" 픽셀 (크로스헤어 등)
  const mapPaddingLeft = mapContext?.mapPaddingLeft ?? 0;
  const centerPixel = useMapVisualCenterPixel(mapInstanceRef.current, mapReady, mapPaddingLeft);

  // console 로그 auto-scroll
  useEffect(() => {
    const el = consoleLogRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [consoleLines]);

  // 배경지도 패널: exit 애니메이션 끝난 뒤 상태 정리 (duration 400ms)
  useEffect(() => {
    if (!isBackgroundPanelExiting) return;
    const t = setTimeout(() => setIsBackgroundPanelExiting(false), 400);
    return () => clearTimeout(t);
  }, [isBackgroundPanelExiting]);

  useEffect(() => {
    if (!isAerialViewPanelExiting) return;
    const t = setTimeout(() => setIsAerialViewPanelExiting(false), 400);
    return () => clearTimeout(t);
  }, [isAerialViewPanelExiting]);

  useEffect(() => {
    if (!isResetPanelExiting) return;
    const t = setTimeout(() => setIsResetPanelExiting(false), 400);
    return () => clearTimeout(t);
  }, [isResetPanelExiting]);

  const closeResetMeasurementsPanel = useCallback(() => {
    setIsResetPanelExiting(true);
    setActiveControls((prev) => prev.filter((item) => item !== 'reset-measurements'));
  }, []);

  useEffect(() => {
    if (mapContext?.mapSplitSecondaryKind === 'map') return;
    setActiveControls((prev) =>
      prev.includes('reset-measurements')
        ? prev.filter((item) => item !== 'reset-measurements')
        : prev
    );
    setIsResetPanelExiting(false);
  }, [mapContext?.mapSplitSecondaryKind]);

  // 도형 그리기 시작 시 초기화 패널 닫기 (측정·도형 입력과 배타)
  useEffect(() => {
    if (!spatialDrawRequest && !layerRowGeomEdit) return;
    if (!resetMeasurementsPanelOpen) return;
    closeResetMeasurementsPanel();
  }, [
    spatialDrawRequest,
    layerRowGeomEdit,
    resetMeasurementsPanelOpen,
    closeResetMeasurementsPanel,
  ]);

  // 지도 그리기 시작 시 — 고정창(kept) 제외하고 기본·다중선택 모달 닫기
  useEffect(() => {
    const drawingActive =
      !!spatialDrawRequest ||
      !!layerRowGeomEdit ||
      (mapContext?.mapDrawInputSuspended ?? false) ||
      activeControls.some((id) => MEASUREMENT_IDS.includes(id));
    if (!drawingActive) return;
    closeLayerClickPrimaryRef.current();
  }, [
    spatialDrawRequest,
    layerRowGeomEdit,
    mapContext?.mapDrawInputSuspended,
    activeControls,
  ]);

  // 인터랙션 관리 (draw, snap 등)
  useMapInteractions(mapInstanceRef.current, activeInteractions);

  // 측정 기능
  const { clearMeasurements } = useMeasure(
    mapInstanceRef.current,
    resetMeasurementsPanelOpen ? null : measureType,
    (result) => {
      console.log('측정 완료:', result);
    }
  );

  const altitudeActive =
    !resetMeasurementsPanelOpen && activeControls.includes('altitude');
  const stopAltitudeMeasure = useCallback(() => {
    setActiveControls((prev) => prev.filter((id) => id !== 'altitude'));
  }, []);
  const { clearAltitudeMarkers } = useAltitudeMeasure(
    mapInstanceRef.current,
    altitudeActive,
    stopAltitudeMeasure
  );

  const { clearSlopeMeasurements } = useSlopeMeasure(
    mapInstanceRef.current,
    !resetMeasurementsPanelOpen && activeControls.includes('slope')
  );

  const clearAllMeasurements = useCallback(() => {
    clearMeasurements();
    clearAltitudeMarkers();
    clearSlopeMeasurements();
  }, [clearMeasurements, clearAltitudeMarkers, clearSlopeMeasurements]);

  useEffect(() => {
    const onReset = (e: Event) => {
      const target = parseMapMeasurementsResetTarget(e);
      if (!target || target === 'secondary') return;
      if (target === 'both') {
        setActiveControls((prev) => prev.filter((item) => !MEASUREMENT_IDS.includes(item)));
      }
      clearAllMeasurements();
    };
    window.addEventListener(MAP_MEASUREMENTS_RESET_EVENT, onReset);
    return () => window.removeEventListener(MAP_MEASUREMENTS_RESET_EVENT, onReset);
  }, [clearAllMeasurements]);

  const clearMapDrawInteractions = useCallback(
    (except?: MapDrawInteractionKind) => {
      if (except !== 'measure') {
        setActiveControls((prev) => prev.filter((item) => !MEASUREMENT_IDS.includes(item)));
        clearAllMeasurements();
      }
      if (except !== 'spatialSearch') {
        setSpatialDrawRequest?.(null);
      }
    },
    [clearAllMeasurements, setSpatialDrawRequest]
  );

  useEffect(() => {
    const ref = mapContext?.clearMapDrawInteractionsRef;
    if (!ref) return;
    ref.current = clearMapDrawInteractions;
    return () => {
      ref.current = null;
    };
  }, [clearMapDrawInteractions, mapContext?.clearMapDrawInteractionsRef]);

  const { unavailableMessage: officialLandPriceUnavailableMessage } = useOfficialLandPriceMapLayer(
    mapInstanceRef.current,
    mapReady,
    activeControls.includes('official-land-price')
  );

  /** 패널 등에서 지도 컨트롤 ON/OFF (예: 점사용료 이력 → 공시지가, 점용대장 → 지적) */
  useEffect(() => {
    const onSet = (e: Event) => {
      const detail = (
        e as CustomEvent<{ id?: string; active?: boolean; tableNames?: string[] }>
      ).detail;
      const id = detail?.id?.trim();
      if (!id) return;
      const active = detail.active === true;
      const extra =
        id === 'cadastral' && Array.isArray(detail.tableNames)
          ? detail.tableNames.map((t) => String(t ?? '').trim().toLowerCase()).filter(Boolean)
          : [];
      // 지정한 지적도만 끔 — 나머지 선택은 유지, 모두 비면 목록 비움 처리에서 버튼 해제
      if (!active && id === 'cadastral' && extra.length > 0) {
        setVisibleCadastralLayerNames((prev) => {
          if (prev == null || !extra.some((t) => prev.has(t))) return prev;
          const next = new Set(prev);
          for (const t of extra) next.delete(t);
          return next;
        });
        return;
      }
      if (active && id === 'cadastral') {
        setVisibleCadastralLayerNames((prev) => {
          if (extra.length > 0) {
            const next = new Set(prev ?? []);
            for (const t of extra) next.add(t);
            if (prev != null && sameStringSet(prev, next)) return prev;
            return next;
          }
          if (prev != null && prev.size > 0) return prev;
          return new Set(
            CADASTRAL_LAYERS.map((l) => l.tableName).filter((t) =>
              cadastralAvailableTableNames.has(t)
            )
          );
        });
      }
      setActiveControls((prev) => {
        const has = prev.includes(id);
        if (active) return has ? prev : [...prev, id];
        return has ? prev.filter((item) => item !== id) : prev;
      });
    };
    window.addEventListener('ggnr-map-control-set', onSet);
    return () => window.removeEventListener('ggnr-map-control-set', onSet);
  }, [cadastralAvailableTableNames]);

  /** 목록 패널 열기/닫기. 최초(null)면 빈 선택으로 열고, 기존 선택은 유지한다. */
  const togglePanelLayer = (id: PanelLayerId) => {
    const opening = openSubPanel !== id;
    if (opening) {
      // 배경지도·드론영상·세부원도·수치지형도와 배타. 퇴장 애니와 목록 slide-in이 겹치면 두 번 깜빡이므로 즉시 닫음
      setIsBackgroundPanelExiting(false);
      setAerialPanelOpen(false);
      setIsAerialViewPanelExiting(false);
      setActiveControls((prev) =>
        prev.filter(
          (x) =>
            x !== 'background-map' &&
            x !== DETAIL_WONDO_CONTROL_ID &&
            x !== DIGITAL_MAP_CONTROL_ID
        )
      );
    }
    setOpenSubPanel((prev) => (prev === id ? null : id));
    if (id === 'land-category') {
      if (visibleJimokLayerNames == null) {
        setVisibleJimokLayerNames(new Set());
        setActiveControls((prev) => prev.filter((x) => x !== 'land-category'));
      }
    } else if (id === 'ownership') {
      if (visibleLandownLayerNames == null) {
        setVisibleLandownLayerNames(new Set());
        setActiveControls((prev) => prev.filter((x) => x !== 'ownership'));
      }
    } else if (id === 'cadastral') {
      if (visibleCadastralLayerNames == null) {
        setVisibleCadastralLayerNames(new Set());
        setActiveControls((prev) => prev.filter((x) => x !== 'cadastral'));
      }
    } else if (id === 'building-road') {
      if (visibleBuildingRoadLayerNames == null) {
        setVisibleBuildingRoadLayerNames(new Set());
        setActiveControls((prev) => prev.filter((x) => x !== 'building-road'));
      }
    } else if (id === 'thematic-map') {
      if (visibleThematicLayerNames == null) {
        setVisibleThematicLayerNames(new Set());
        setActiveControls((prev) => prev.filter((x) => x !== 'thematic-map'));
      }
    } else if (id === 'underground-facility') {
      if (visibleUndergroundFacilityLayerNames == null) {
        setVisibleUndergroundFacilityLayerNames(new Set());
        setActiveControls((prev) => prev.filter((x) => x !== 'underground-facility'));
      }
    }
  };

  const handleItemRightClick = (id: string) => {
    // 지적도: 우클릭 비활성 (좌클릭으로만 목록 패널)
    if (id === 'cadastral') return;
    if (isPanelLayerId(id)) {
      togglePanelLayer(id);
      return;
    }
    if (id === 'background-map') {
      if (activeControls.includes('background-map')) {
        setIsBackgroundPanelExiting(true);
        setActiveControls((prev) => prev.filter((item) => item !== 'background-map'));
      } else {
        openBackgroundMapPanelExclusive();
      }
      return;
    }
    if (id === 'aerial-view') {
      if (aerialPanelOpen) {
        setIsAerialViewPanelExiting(true);
        setAerialPanelOpen(false);
      } else {
        setOpenSubPanel(null);
        setIsBackgroundPanelExiting(false);
        setIsAerialViewPanelExiting(false);
        setAerialPanelOpen(true);
        setActiveControls((prev) =>
          prev.filter(
            (item) =>
              item !== 'background-map' &&
              item !== DETAIL_WONDO_CONTROL_ID &&
              item !== DIGITAL_MAP_CONTROL_ID
          )
        );
      }
      return;
    }
    setOpenSubPanel(null);
    handleControlClick(id, activeControls.includes(id));
  };

  const handleControlClick = (id: string, isActive: boolean) => {
    if (MEASUREMENT_IDS.includes(id) && !isActive && !canStartMapDrawInteraction(mapContext, 'measure')) {
      return;
    }

    // 초기화: 지도분할 시 우측 확장 패널, 아니면 즉시 좌측 측정 초기화
    if (id === 'reset-measurements') {
      if (mapContext?.mapSplitSecondaryKind === 'map') {
        if (isActive) {
          closeResetMeasurementsPanel();
        } else {
          // 측정·도형 입력과 배타 — 패널 열 때 직접 입력 모드 해제
          setSpatialDrawRequest?.(null);
          setIsResetPanelExiting(false);
          setActiveControls((prev) => {
            const withoutMeasure = prev.filter((item) => !MEASUREMENT_IDS.includes(item));
            return withoutMeasure.includes('reset-measurements')
              ? withoutMeasure
              : [...withoutMeasure, 'reset-measurements'];
          });
        }
        return;
      }
      setActiveControls((prev) => prev.filter((item) => !MEASUREMENT_IDS.includes(item)));
      clearAllMeasurements();
      return;
    }

    // 액션 전용 버튼은 상태 변경 없이 액션만 실행
    if (ACTION_ONLY_IDS.includes(id)) {
      if (id === 'shooting-request') {
        // 신청서 모달만 — 왼쪽 촬영요청 목록 패널은 열지 않음
        const current = new URLSearchParams(Array.from(searchParams.entries()));
        current.set('shotForm', 'new');
        router.push(`/map?${current.toString()}`);
        return;
      }
      if (id === 'print') {
        const map = mapInstanceRef.current;
        const view = map?.getView();
        const center = view?.getCenter();
        const zoom = view?.getZoom();
        if (!map || !center || zoom == null) return;
        const layerControls = [
          'cadastral',
          'building-road',
          'basic-section',
          'land-category',
          'ownership',
          'thematic-map',
          'underground-facility',
        ];
        setPrintSnapshot({
          center: [center[0], center[1]],
          zoom,
          backgroundMapId: selectedBackgroundMap,
          backgroundLabelVisible,
          visibleLayerNames: Array.from(visibleLayerNames),
          activeLayerControls: activeControls.filter((c) => layerControls.includes(c)),
          visibleCadastralLayerNames: visibleCadastralLayerNames
            ? Array.from(visibleCadastralLayerNames)
            : null,
          visibleBuildingRoadLayerNames: visibleBuildingRoadLayerNames
            ? Array.from(visibleBuildingRoadLayerNames)
            : null,
          visibleJimokLayerNames: visibleJimokLayerNames
            ? Array.from(visibleJimokLayerNames)
            : null,
          visibleLandownLayerNames: visibleLandownLayerNames
            ? Array.from(visibleLandownLayerNames)
            : null,
          visibleThematicLayerNames: visibleThematicLayerNames
            ? Array.from(visibleThematicLayerNames)
            : null,
        });
        setPrintOpen(true);
      }
      return;
    }

    // 지목·소유구분·지적도·건물도로·주제도: 좌클릭 = 빈/유지 목록 패널
    if (isPanelLayerId(id)) {
      togglePanelLayer(id);
      return;
    }

    setOpenSubPanel(null);

    // 체크한 원도·수치지형도가 있으면 패널이 닫혀도 버튼이 켜져 보이므로 실제 패널 열림으로 토글
    // 지적도·건물도로·배경지도·드론영상·서로(원도↔수치지형도)와 배타
    if (id === DETAIL_WONDO_CONTROL_ID || id === DIGITAL_MAP_CONTROL_ID) {
      const panelOpen = activeControls.includes(id);
      if (panelOpen) {
        setActiveControls((prev) => prev.filter((item) => item !== id));
      } else {
        const peer =
          id === DETAIL_WONDO_CONTROL_ID ? DIGITAL_MAP_CONTROL_ID : DETAIL_WONDO_CONTROL_ID;
        setIsBackgroundPanelExiting(false);
        setAerialPanelOpen(false);
        setIsAerialViewPanelExiting(false);
        setActiveControls((prev) => {
          const cleaned = prev.filter(
            (item) =>
              item !== id &&
              item !== peer &&
              item !== 'background-map'
          );
          return [...cleaned, id];
        });
      }
      return;
    }

    if (MULTI_SELECT_IDS.includes(id)) {
      setActiveControls((prev) => {
        if (isActive) return prev.filter((item) => item !== id);
        const exclusivePeer = (MAP_SPLIT_EXCLUSIVE_IDS as readonly string[]).includes(id)
          ? MAP_SPLIT_EXCLUSIVE_IDS.filter((x) => x !== id)
          : [];
        const withoutPeer =
          exclusivePeer.length > 0
            ? prev.filter((item) => !exclusivePeer.includes(item as (typeof MAP_SPLIT_EXCLUSIVE_IDS)[number]))
            : prev;
        return withoutPeer.includes(id) ? withoutPeer : [...withoutPeer, id];
      });
    } else if (id === 'background-map') {
      if (isActive) {
        setIsBackgroundPanelExiting(true);
        setActiveControls((prev) => prev.filter((item) => item !== id));
      } else {
        setAerialPanelOpen(false);
        setIsAerialViewPanelExiting(false);
        setActiveControls((prev) => {
          const withoutPeer = prev.filter(
            (item) =>
              item !== 'aerial-view' &&
              item !== DETAIL_WONDO_CONTROL_ID &&
              item !== DIGITAL_MAP_CONTROL_ID
          );
          return withoutPeer.includes(id) ? withoutPeer : [...withoutPeer, id];
        });
      }
    } else if (id === 'aerial-view') {
      if (aerialPanelOpen) {
        setIsAerialViewPanelExiting(true);
        setAerialPanelOpen(false);
      } else {
        setOpenSubPanel(null);
        setIsBackgroundPanelExiting(false);
        setIsAerialViewPanelExiting(false);
        setAerialPanelOpen(true);
        setActiveControls((prev) =>
          prev.filter(
            (item) =>
              item !== 'background-map' &&
              item !== DETAIL_WONDO_CONTROL_ID &&
              item !== DIGITAL_MAP_CONTROL_ID
          )
        );
      }
    } else {
      // 단일 선택 항목: 배타적 토글
      // 측정 도구는 서로 배타적 (거리/면적 동시 선택 불가) · 초기화 패널과도 배타
      if (MEASUREMENT_IDS.includes(id)) {
        if (!isActive && activeControls.includes('reset-measurements')) {
          setIsResetPanelExiting(true);
        }
        setActiveControls((prev) => {
          const withoutMeasurements = prev.filter((item) => !MEASUREMENT_IDS.includes(item));
          if (isActive) return withoutMeasurements;
          return [
            ...withoutMeasurements.filter((item) => item !== 'reset-measurements'),
            id,
          ];
        });
      } else {
        setActiveControls((prev) => {
          const withoutSingle = prev.filter(
            (item) => MULTI_SELECT_IDS.includes(item) || item === 'reset-measurements'
          );
          return isActive ? withoutSingle : [...withoutSingle, id];
        });
      }
    }
  };

  /** 목록 패널은 항상 클릭 가능. 바깥 빈 공간은 상위 pointer-events-none으로 지도 측정·그리기가 받음 */
  const overlayListPointerClass = 'pointer-events-auto';

  const jijukLayerEnabled =
    activeControls.includes('cadastral') &&
    (visibleCadastralLayerNames?.has('jijuk') ?? false);

  const renderMapControlItemPanel = useCallback(
    (itemId: string) => {
      if (itemId !== 'reset-measurements' || !resetMeasurementsPanelVisible) return null;
      return (
        <div
          data-map-control-expand-panel
          className={
            isResetPanelExiting
              ? 'pointer-events-auto animate-out fade-out-0 slide-out-to-right-4 duration-[400ms]'
              : 'pointer-events-auto animate-in fade-in-0 slide-in-from-right-4 duration-[400ms]'
          }
        >
          <MapSplitResetMeasurementsPanel onClose={closeResetMeasurementsPanel} />
        </div>
      );
    },
    [resetMeasurementsPanelVisible, isResetPanelExiting, closeResetMeasurementsPanel]
  );

  return (
    <div className="relative w-full h-full">
      {mapMeta ? <AerialViewerMetaChip place="map" {...mapMeta} /> : null}
      {orthoOverlapMenu
        ? createPortal(
            <>
              <button
                type="button"
                className="fixed inset-0 z-70 cursor-default bg-transparent"
                aria-label="닫기"
                onClick={() => setOrthoOverlapMenu(null)}
              />
              <div
                className="fixed z-80 max-h-80 w-80 overflow-y-auto rounded-md border border-border bg-background py-1 shadow-md"
                style={{ left: orthoOverlapMenu.x, top: orthoOverlapMenu.y }}
              >
                <p className="px-3 py-1.5 text-[11px] text-muted-foreground">
                  이 위치 {orthoOverlapMenu.items.length}건
                </p>
                {orthoOverlapMenu.items.map((item) => {
                  const on = aerialViewCheckedIds.has(`wu-${item.wuKey}`);
                  return (
                    <label
                      key={item.wuKey}
                      className="flex w-full cursor-pointer items-start gap-2 px-3 py-2 text-left hover:bg-muted"
                      onMouseEnter={() => setOrthoOverlapHoverWu(item.wuKey)}
                      onMouseLeave={() => setOrthoOverlapHoverWu(null)}
                    >
                      <input
                        type="checkbox"
                        className="mt-0.5 h-3.5 w-3.5 shrink-0 rounded border-gray-300"
                        checked={on}
                        onChange={() => toggleOrthoUnit(item.wuKey)}
                      />
                      <span className="min-w-0 flex-1">
                        <span className="block whitespace-normal break-words text-xs leading-snug">{item.label}</span>
                        {item.date ? (
                          <span className="mt-0.5 block text-[11px] text-muted-foreground">{item.date}</span>
                        ) : null}
                      </span>
                    </label>
                  );
                })}
              </div>
            </>,
            document.body
          )
        : null}
      {aerialMarkerPopups.photos.map((photo) => (
        <AerialMediaPointPopup
          key={photo.file.id}
          file={photo.file}
          files={photo.files}
          workName={photo.workName}
          workDate={photo.workDate}
          onClose={photo.onClose}
        />
      ))}
      {aerialMarkerPopups.pano ? (
        <AerialPanoPointViewer
          file={aerialMarkerPopups.pano.file}
          files={aerialMarkerPopups.pano.files}
          workName={aerialMarkerPopups.pano.workName}
          shotDate={aerialMarkerPopups.pano.shotDate}
          photographer={aerialMarkerPopups.pano.photographer}
          onClose={aerialMarkerPopups.pano.onClose}
          onSelect={aerialMarkerPopups.pano.onSelect}
          onPickPoint={aerialMarkerPopups.pano.onPickPoint}
        />
      ) : null}
      <div ref={mapRef} className="w-full h-full bg-slate-100 [&_.ol-viewport]:bg-slate-100" />
      {/* 풀오버레이 화면(실시간 통합현황·통신 상태)에서는 맵 크롬과 함께 축척도 숨김 */}
      {!mapChromeSuppressed ? (
        <MapScaleIndicator
          map={mapReady ? mapInstanceRef.current : null}
          mapReady={mapReady}
          editable
          mapPaddingLeft={mapPaddingLeft}
        />
      ) : null}

      <LayerRowGeomEditHandler centerPixel={centerPixel} />

      {/* 지도 중심점 마크 — 맵 로컬 z만(플로팅·모달 map-ui-z-* 아래). 거리뷰 ON 시 숨김 */}
      {!activeControls.includes('street-view') && (
      <div
        className="absolute z-1 -translate-x-1/2 -translate-y-1/2 pointer-events-none flex items-center justify-center"
        style={
          centerPixel
            ? { left: centerPixel.x, top: centerPixel.y }
            : { left: '50%', top: '50%' }
        }
        aria-hidden
      >
        <Crosshair
          className="w-6 h-6 text-orange-600 opacity-80 drop-shadow-md"
          strokeWidth={2}
        />
      </div>
      )}

      {!mapChromeSuppressed ? (
      <CadastralZoomHint
        map={mapReady ? mapInstanceRef.current : null}
        mapReady={mapReady}
        jijukEnabled={jijukLayerEnabled}
        officialLandPriceEnabled={activeControls.includes('official-land-price')}
        officialLandPriceUnavailableMessage={officialLandPriceUnavailableMessage}
      />
      ) : null}

      {/* 오른쪽 맵 컨트롤 — body 포털(목록·상세 z-10 위에 표시). 분할 시에도 화면 오른쪽 고정.
          래퍼 pointer-events-none: 확장 패널이 버튼열보다 짧을 때 flex 빈 영역이 지도 입력을 가로채지 않음 */}
      {mapControlPortalReady && !mapChromeSuppressed &&
        createPortal(
          <div
            ref={mapControlFixedRef}
            className="pointer-events-none fixed right-4 z-40 flex flex-col items-end gap-3"
            style={{ top: '60px' }}
          >
            <div ref={mapControlOverlayRowRef} className="pointer-events-none flex items-start gap-3">
              {/* 배경지도 선택 패널 (등장/퇴장 애니메이션, duration 400ms) */}
              {(activeControls.includes('background-map') || isBackgroundPanelExiting) && (
                <div
                  ref={backgroundPanelRef}
                  data-map-control-expand-panel
                  className={
                    isBackgroundPanelExiting
                      ? `${overlayListPointerClass} animate-out fade-out-0 slide-out-to-right-4 duration-[400ms]`
                      : `${overlayListPointerClass} animate-in fade-in-0 slide-in-from-right-4 duration-[400ms]`
                  }
                >
                  <BackgroundMapSelector
                    groups={backgroundMapGroups}
                    value={selectedBackgroundMap}
                    onValueChange={handleBackgroundMapChange}
                    splitSelect={backgroundSplitSelect}
                    labelVisible={backgroundLabelVisible}
                    onLabelVisibleChange={mapContext?.setMapBackgroundLabelVisible}
                  />
                </div>
              )}

              {aerialViewPanelOpen && (
                <div
                  data-map-control-expand-panel
                  className={
                    isAerialViewPanelExiting
                      ? `${overlayListPointerClass} animate-out fade-out-0 slide-out-to-right-4 duration-[400ms]`
                      : `${overlayListPointerClass} animate-in fade-in-0 slide-in-from-right-4 duration-[400ms]`
                  }
                >
                  <AerialViewLayerPanel
                    checkedUnitIds={aerialViewCheckedIds}
                    reveal={aerialListReveal}
                    onCheckedChange={(next) => {
                      const added = [...next].filter((id) => !aerialViewCheckedIds.has(id));
                      setAerialViewCheckedIds(next);
                      if (added.length !== 1 || !added[0]?.startsWith('fu-')) return;
                      const fileId = added[0];
                      const drone = mockUnitsForKind('drone').find((unit) =>
                        unit.files.some((file) => file.id === fileId)
                      );
                      if (drone) {
                        openAerialDroneFileOnMap(drone.id, fileId);
                        return;
                      }
                      const pano = mockUnitsForKind('panorama').find((unit) =>
                        unit.files.some((file) => file.id === fileId)
                      );
                      if (pano) openAerialPanoFileOnMap(pano.id, fileId);
                    }}
                    onClose={() => {
                      setIsAerialViewPanelExiting(true);
                      setAerialPanelOpen(false);
                    }}
                  />
                </div>
              )}

              {detailWondoAvailable && (
                <DetailWondoMapControl
                  panelOpen={activeControls.includes(DETAIL_WONDO_CONTROL_ID)}
                  onClose={() =>
                    setActiveControls((prev) => prev.filter((x) => x !== DETAIL_WONDO_CONTROL_ID))
                  }
                  onCheckedCountChange={setDetailWondoCheckedCount}
                  panelClassName={`${overlayListPointerClass} animate-in fade-in-0 slide-in-from-right-4 duration-[400ms]`}
                />
              )}

              {digitalMapAvailable && (
                <DigitalMapMapControl
                  panelOpen={activeControls.includes(DIGITAL_MAP_CONTROL_ID)}
                  onClose={() =>
                    setActiveControls((prev) => prev.filter((x) => x !== DIGITAL_MAP_CONTROL_ID))
                  }
                  onCheckedCountChange={setDigitalMapCheckedCount}
                  panelClassName={`${overlayListPointerClass} animate-in fade-in-0 slide-in-from-right-4 duration-[400ms]`}
                />
              )}

              {openSubPanel === 'land-category' && (
                <div data-map-control-expand-panel className={`${overlayListPointerClass} animate-in fade-in-0 slide-in-from-right-4 duration-[400ms] h-fit max-h-[calc(100vh-30px)] overflow-y-auto`}>
                  <JimokLandownLayerSelector
                    title="지목"
                    styleEnabled
                    layers={jimokPanelLayers}
                    selectedTableNames={visibleJimokLayerNames ?? new Set()}
                    onSelectionChange={(next) => {
                      const filtered = new Set(
                        [...next].filter((t) => jimokAvailableTableNames.has(t))
                      );
                      setVisibleJimokLayerNames(filtered);
                      setActiveControls((prev) =>
                        filtered.size === 0
                          ? prev.filter((x) => x !== 'land-category')
                          : prev.includes('land-category')
                            ? prev
                            : [...prev, 'land-category']
                      );
                    }}
                    onClose={() => setOpenSubPanel(null)}
                  />
                </div>
              )}
              {openSubPanel === 'ownership' && (
                <div data-map-control-expand-panel className={`${overlayListPointerClass} animate-in fade-in-0 slide-in-from-right-4 duration-[400ms] h-fit max-h-[calc(100vh-30px)] overflow-y-auto`}>
                  <JimokLandownLayerSelector
                    title="소유구분"
                    styleEnabled
                    layers={ownershipPanelLayers}
                    selectedTableNames={visibleLandownLayerNames ?? new Set()}
                    onSelectionChange={(next) => {
                      const filtered = new Set(
                        [...next].filter((t) => ownershipAvailableTableNames.has(t))
                      );
                      setVisibleLandownLayerNames(filtered);
                      setActiveControls((prev) =>
                        filtered.size === 0
                          ? prev.filter((x) => x !== 'ownership')
                          : prev.includes('ownership')
                            ? prev
                            : [...prev, 'ownership']
                      );
                    }}
                    onClose={() => setOpenSubPanel(null)}
                  />
                </div>
              )}
              {openSubPanel === 'cadastral' && (
                <div data-map-control-expand-panel className={`${overlayListPointerClass} animate-in fade-in-0 slide-in-from-right-4 duration-[400ms] h-fit max-h-[calc(100vh-30px)] overflow-y-auto`}>
                  <JimokLandownLayerSelector
                    title="지적도"
                    styleEnabled
                    layers={cadastralPanelLayers}
                    selectedTableNames={visibleCadastralLayerNames ?? new Set()}
                    onSelectionChange={(next: Set<string>) => {
                      const filtered = new Set(
                        [...next].filter((t) => cadastralAvailableTableNames.has(t))
                      );
                      setVisibleCadastralLayerNames(filtered);
                      setActiveControls((prev) =>
                        filtered.size === 0
                          ? prev.filter((x) => x !== 'cadastral')
                          : prev.includes('cadastral')
                            ? prev
                            : [...prev, 'cadastral']
                      );
                    }}
                    onClose={() => setOpenSubPanel(null)}
                  />
                </div>
              )}
              {openSubPanel === 'building-road' && (
                <div data-map-control-expand-panel className={`${overlayListPointerClass} animate-in fade-in-0 slide-in-from-right-4 duration-[400ms] h-fit max-h-[calc(100vh-30px)] overflow-y-auto`}>
                  <JimokLandownLayerSelector
                    title="건물·도로"
                    styleEnabled
                    layers={buildingRoadPanelLayers}
                    selectedTableNames={visibleBuildingRoadLayerNames ?? new Set()}
                    onSelectionChange={(next: Set<string>) => {
                      const filtered = new Set(
                        [...next].filter((t) => buildingRoadAvailableTableNames.has(t))
                      );
                      setVisibleBuildingRoadLayerNames(filtered);
                      setActiveControls((prev) =>
                        filtered.size === 0
                          ? prev.filter((x) => x !== 'building-road')
                          : prev.includes('building-road')
                            ? prev
                            : [...prev, 'building-road']
                      );
                    }}
                    onClose={() => setOpenSubPanel(null)}
                  />
                </div>
              )}
              {openSubPanel === 'thematic-map' && (
                <div data-map-control-expand-panel className={`${overlayListPointerClass} animate-in fade-in-0 slide-in-from-right-4 duration-[400ms] h-fit max-h-[calc(100vh-30px)] overflow-y-auto`}>
                  <ThematicMapLayerSelector
                    title="주제도"
                    groups={thematicPanelGroups}
                    selectedTableNames={visibleThematicLayerNames ?? new Set()}
                    onSelectionChange={(next) => {
                      const filtered = new Set(
                        [...next].filter((t) => thematicAvailableTableNames.has(t))
                      );
                      setVisibleThematicLayerNames(filtered);
                      setActiveControls((prev) =>
                        filtered.size === 0
                          ? prev.filter((x) => x !== 'thematic-map')
                          : prev.includes('thematic-map')
                            ? prev
                            : [...prev, 'thematic-map']
                      );
                    }}
                    onClose={() => setOpenSubPanel(null)}
                  />
                </div>
              )}
              {openSubPanel === 'underground-facility' && (
                <div data-map-control-expand-panel className={`${overlayListPointerClass} animate-in fade-in-0 slide-in-from-right-4 duration-[400ms] h-fit max-h-[calc(100vh-30px)] overflow-y-auto`}>
                  <ThematicMapLayerSelector
                    title="지하시설물"
                    showIgnoreScaleSwitch
                    groups={undergroundFacilityPanelGroups}
                    selectedTableNames={visibleUndergroundFacilityLayerNames ?? new Set()}
                    onSelectionChange={(next) => {
                      const filtered = new Set(
                        [...next].filter((t) => undergroundFacilityAvailableTableNames.has(t))
                      );
                      setVisibleUndergroundFacilityLayerNames(filtered);
                      setVisibleLayerNames?.((prev) =>
                        mirrorUndergroundFacilityIntoVisible(
                          prev,
                          undergroundFacilityAvailableTableNames,
                          filtered
                        )
                      );
                      setActiveControls((prev) =>
                        filtered.size === 0
                          ? prev.filter((x) => x !== 'underground-facility')
                          : prev.includes('underground-facility')
                            ? prev
                            : [...prev, 'underground-facility']
                      );
                    }}
                    onClose={() => setOpenSubPanel(null)}
                  />
                </div>
              )}

              <div className="pointer-events-auto" data-map-control-menu>
                <MapControlPanel
                  groups={mapControlGroups}
                  activeIds={(() => {
                    const base =
                      openSubPanel && !activeControls.includes(openSubPanel)
                        ? [...activeControls, openSubPanel]
                        : activeControls;
                    const withoutAerial = base.filter((id) => id !== 'aerial-view');
                    const withAerial = aerialButtonOn ? [...withoutAerial, 'aerial-view'] : withoutAerial;
                    let next = withAerial;
                    if (detailWondoCheckedCount > 0 && !next.includes(DETAIL_WONDO_CONTROL_ID)) {
                      next = [...next, DETAIL_WONDO_CONTROL_ID];
                    }
                    if (digitalMapCheckedCount > 0 && !next.includes(DIGITAL_MAP_CONTROL_ID)) {
                      next = [...next, DIGITAL_MAP_CONTROL_ID];
                    }
                    return next;
                  })()}
                  onItemClick={handleControlClick}
                  onItemRightClick={handleItemRightClick}
                  extraAfterFirstGroup={extraControls}
                  renderItemPanel={renderMapControlItemPanel}
                />
              </div>
            </div>
          </div>,
          document.body
        )}

      {/* 하단 디버그 패널 — body 포털(목록·상세 z-10 오버레이 위에 표시) */}
      {showDebugUi &&
        createPortal(
          <div className="pointer-events-auto fixed bottom-4 left-1/2 z-50 flex w-full max-w-2xl -translate-x-1/2 flex-col gap-1 px-2">
            {/* GeoServer 로그 */}
            <div
              tabIndex={0}
              onKeyDown={onDebugLogPanelKeyDown}
              className="select-text font-mono text-xs leading-tight bg-black/70 text-green-400 px-2 py-1 rounded shadow overflow-y-scroll overflow-x-hidden break-words scrollbar-hide outline-none focus:ring-1 focus:ring-white/40"
              style={{ maxHeight: '7.5rem', minHeight: '2.5rem' }}
            >
              {geoserverLogLines.length === 0 ? (
                <span className="text-white/60">GeoServer 로그 없음</span>
              ) : (
                geoserverLogLines.map((line, i) => (
                  <div key={i} className="break-words" title={line}>
                    {line}
                  </div>
                ))
              )}
            </div>

            {/* Console 로그 */}
            <div
              ref={consoleLogRef}
              tabIndex={0}
              onKeyDown={onDebugLogPanelKeyDown}
              className="select-text font-mono text-xs leading-tight bg-black/70 text-cyan-300 px-2 py-1 rounded shadow overflow-y-scroll overflow-x-hidden break-words scrollbar-hide outline-none focus:ring-1 focus:ring-white/40"
              style={{ maxHeight: '7.5rem', minHeight: '2.5rem' }}
            >
              {consoleLines.length === 0 ? (
                <span className="text-white/60">Console 로그 없음</span>
              ) : (
                consoleLines.map((line, i) => (
                  <div
                    key={i}
                    className={`break-words ${
                      line.level === 'error'
                        ? 'text-red-400'
                        : line.level === 'warn'
                          ? 'text-yellow-400'
                          : 'text-cyan-300'
                    }`}
                    title={line.message}
                  >
                    <span className="text-white/50 mr-1">{line.timestamp}</span>
                    {line.message}
                  </div>
                ))
              )}
            </div>

            {/* 줌 레벨, 좌표계, x, y */}
            {viewInfo.zoomLevel !== null && (
              <div className="w-full font-mono text-xs leading-tight bg-black/70 text-white/80 px-2 py-1 rounded shadow flex items-center gap-4">
                <span>zoom: {Number(viewInfo.zoomLevel).toFixed(1)}</span>
                {viewInfo.projectionCode && <span>{viewInfo.projectionCode}</span>}
                {viewInfo.centerX != null && viewInfo.centerY != null && (
                  <span>
                    x: {viewInfo.centerX.toFixed(0)} y: {viewInfo.centerY.toFixed(0)}
                  </span>
                )}
              </div>
            )}
          </div>,
          document.body
        )}

      {showIdentifyOverlay && popupState && popupElRef.current && (
        <FeatureIdentifyPopup
          state={popupState}
          portalTarget={popupElRef.current}
          onClose={() => {
            setIdentifyHoverFeature(null);
            closePopup();
          }}
          onHover={setIdentifyHoverFeature}
          onSelect={(tableName, _featureIndex, feature) => {
            setIdentifyHoverFeature(null);
            if (isWtlFacilityIdentifyMenu) {
              const owned = collectLayerClickDetailMatchCloseOwnedNames(
                openedTokensForIdentify
              );
              const layer =
                popupState.results.find((r) => r.tableName === tableName) ?? null;
              if (
                isIdentifyTableOwned(
                  tableName,
                  layer?.physicalTable,
                  owned
                )
              ) {
                const detail: WtlFacilityIdentifyPickDetail = {
                  tableName,
                  physicalTable: layer?.physicalTable ?? null,
                  coordinate: popupState.coordinate,
                  feature,
                };
                window.dispatchEvent(
                  new CustomEvent(WTL_FACILITY_IDENTIFY_PICK_EVENT, { detail })
                );
                closePopup();
                return;
              }
              const singlePopup = {
                ...popupState,
                results: layer
                  ? [
                      {
                        ...layer,
                        features: [
                          {
                            titleValue:
                              layer.features.find((f) => f.data === feature)
                                ?.titleValue ?? '',
                            data: feature,
                          },
                        ],
                      },
                    ]
                  : [
                      {
                        tableName,
                        korName: tableName,
                        titleField: null,
                        features: [{ titleValue: '', data: feature }],
                      },
                    ],
              };
              let screenAnchor: { top: number; left: number } | null = null;
              const sp = popupState.screenPixel;
              if (sp && Number.isFinite(sp.left) && Number.isFinite(sp.top)) {
                screenAnchor = { left: sp.left, top: sp.top };
              }
              openLayerClickDetailRef.current(singlePopup, screenAnchor);
              closePopup();
              return;
            }
            if (isRoadDefaultIdentifyOverlay) {
              const tn = String(tableName ?? '')
                .trim()
                .toLowerCase();
              if (tn === 'a0020000') {
                dismissIdentifyChoosers();
                closeLayerClickAllRef.current?.();
                mapContext?.setRoadLedgerFacilityModal?.(null);
                mapContext?.setRoadNetworkSelectedId?.(null);
                mapContext?.setRoadNetworkOverlayRows?.([]);
                if (feature && typeof feature === 'object') {
                  mapContext?.setRoadLedgerIdentifyRow?.(feature);
                }
                return;
              }
              if (isRoadNetworkWmsLayerId(tn)) {
                const ogc = pickIdentifyOgcFid(feature);
                if (ogc == null) {
                  window.alert('클릭한 도로망 도형의 고유 ID(ogc_fid)를 읽을 수 없습니다.');
                  dismissIdentifyChoosers();
                  return;
                }
                dismissIdentifyChoosers();
                closeLayerClickAllRef.current?.();
                mapContext?.setRoadLedgerIdentifyRow?.(null);
                mapContext?.setRoadLedgerFacilityModal?.(null);
                mapContext?.applyRoadNetworkMapPickRef?.current?.({
                  rowId: buildRoadNetworkRowId(tn, ogc),
                  extent3857: pickIdentifyExtent3857(feature),
                });
                return;
              }
              if (isRoadNetworkSignPointLayerId(tn)) {
                const ogc = pickIdentifyOgcFid(feature);
                if (ogc == null) {
                  window.alert('클릭한 노선번호 표지의 고유 ID를 읽을 수 없습니다.');
                  dismissIdentifyChoosers();
                  return;
                }
                dismissIdentifyChoosers();
                closeLayerClickAllRef.current?.();
                void (async () => {
                  try {
                    const pickRes = await call('', 'POST', {
                      service: 'roadNetworkService',
                      action: 'resolveRoadNetworkLineFromSignPoint',
                      params: { ogcFid: ogc },
                    });
                    const pdata = pickRes?.data ?? pickRes;
                    const rowId = String(pdata?.rowId ?? '').trim();
                    if (!rowId) {
                      window.alert(
                        '이 노선번호 표지와 짝이 되는 도로망 선을 찾지 못했습니다.'
                      );
                      return;
                    }
                    mapContext?.setRoadLedgerIdentifyRow?.(null);
                    mapContext?.setRoadLedgerFacilityModal?.(null);
                    mapContext?.applyRoadNetworkMapPickRef?.current?.({
                      rowId,
                      extent3857: pickIdentifyExtent3857(feature),
                    });
                  } catch (e) {
                    window.alert(
                      e instanceof Error
                        ? e.message
                        : '노선번호 표지 정보를 불러오지 못했습니다.'
                    );
                  }
                })();
                return;
              }
              const layer =
                popupState.results.find((r) => r.tableName === tableName) ?? null;
              const singlePopup = {
                ...popupState,
                results: layer
                  ? [
                      {
                        ...layer,
                        features: [
                          {
                            titleValue:
                              layer.features.find((f) => f.data === feature)
                                ?.titleValue ?? '',
                            data: feature,
                          },
                        ],
                      },
                    ]
                  : [
                      {
                        tableName,
                        korName: tableName,
                        titleField: null,
                        features: [{ titleValue: '', data: feature }],
                      },
                    ],
              };
              let screenAnchor: { top: number; left: number } | null = null;
              const sp = popupState.screenPixel;
              if (sp && Number.isFinite(sp.left) && Number.isFinite(sp.top)) {
                screenAnchor = { left: sp.left, top: sp.top };
              }
              dismissIdentifyChoosers();
              openLayerClickDetailRef.current(singlePopup, screenAnchor);
              return;
            }
            closePopup();
            openDataQueryListAtRow(tableName, feature);
          }}
        />
      )}

      {(() => {
        const layerClickDockLeft = mapPaddingLeft + 8
        const minimizedDockKeys: string[] = []
        if (layerClickDetail.open && layerClickDetail.minimized) {
          minimizedDockKeys.push('primary')
        }
        for (const kept of layerClickDetail.keptModals) {
          if (kept.minimized) minimizedDockKeys.push(kept.key)
        }
        const dockIndexOf = (key: string) =>
          minimizedDockKeys.indexOf(key)
        return (
          <>
            {layerClickDetail.open ? (
              <LayerClickDetailFloating
                key={layerClickDetail.placementToken}
                open={layerClickDetail.open}
                hits={layerClickDetail.hits}
                selected={layerClickDetail.selected}
                minimized={layerClickDetail.minimized}
                onMinimizedChange={layerClickDetail.setMinimized}
                focusToken={layerClickDetail.focusToken}
                placementAsTopLeft
                mapFollow={layerClickMapFollow}
                anchorLeftPx={
                  layerClickDetail.anchor?.left ?? mapPaddingLeft + 56
                }
                anchorTopPx={layerClickDetail.anchor?.top ?? 72}
                viewportW={viewportSize.w}
                viewportH={viewportSize.h}
                dockIndex={Math.max(0, dockIndexOf('primary'))}
                dockLeftStartPx={layerClickDockLeft}
                undergroundFacilityTableNames={
                  undergroundFacilityAvailableTableNames
                }
                writeSerEng="dataQuery"
                onSelectHit={(hitKey) => {
                  /** 사진,동영상·항공뷰 행은 상세·간략 대신 지도 위 사진 창/뷰어로 연다 */
                  const pickedHit = layerClickDetail.hits.find((h) => h.key === hitKey)
                  if (
                    pickedHit?.tableName === 'file_unit' &&
                    openAerialFileFromIdentifyHit(pickedHit.data)
                  ) {
                    layerClickDetail.close()
                    return
                  }
                  if (isWtlFacilityIdentifyMenu) {
                    const hit = layerClickDetail.hits.find(
                      (h) => h.key === hitKey
                    )
                    if (hit) {
                      const owned =
                        collectLayerClickDetailMatchCloseOwnedNames(
                          openedTokensForIdentify
                        )
                      const physical =
                        hit.fieldsTable &&
                        hit.fieldsTable.toLowerCase() !==
                          hit.tableName.toLowerCase()
                          ? hit.fieldsTable
                          : null
                      if (
                        isIdentifyTableOwned(
                          hit.tableName,
                          physical,
                          owned
                        )
                      ) {
                        const coord = layerClickIdentifyCoordRef.current
                        if (coord) {
                          const detail: WtlFacilityIdentifyPickDetail = {
                            tableName: hit.tableName,
                            physicalTable: physical,
                            coordinate: coord,
                            feature: hit.data,
                          }
                          window.dispatchEvent(
                            new CustomEvent(WTL_FACILITY_IDENTIFY_PICK_EVENT, {
                              detail,
                            })
                          )
                          layerClickDetail.close()
                          return
                        }
                      }
                    }
                  }
                  layerClickDetail.selectHit(hitKey)
                }}
                onBackToList={layerClickDetail.backToList}
                onClose={layerClickDetail.close}
                onDetach={(origin, hitKey) =>
                  layerClickDetail.detachKeep(origin, hitKey)
                }
                onSelectedUpdated={(hit) => {
                  layerClickDetail.patchSelectedHit(hit)
                }}
                onNavigateToHit={(hit) => {
                  layerClickDetail.replaceWithHit(hit)
                }}
              />
            ) : null}
            {layerClickDetail.keptModals.map((kept) => {
              if (kept.hits.length === 0) return null
              const selected = kept.selectedKey
                ? kept.hits.find((h) => h.key === kept.selectedKey) ?? null
                : null
              return (
                <LayerClickDetailFloating
                  key={kept.key}
                  open
                  kept
                  placementAsTopLeft
                  hits={kept.hits}
                  selected={selected}
                  minimized={kept.minimized}
                  onMinimizedChange={(next) =>
                    layerClickDetail.setKeepMinimized(kept.key, next)
                  }
                  focusToken={kept.focusToken}
                  anchorLeftPx={kept.anchor?.left ?? mapPaddingLeft + 56}
                  anchorTopPx={kept.anchor?.top ?? 72}
                  viewportW={viewportSize.w}
                  viewportH={viewportSize.h}
                  dockIndex={Math.max(0, dockIndexOf(kept.key))}
                  dockLeftStartPx={layerClickDockLeft}
                  undergroundFacilityTableNames={
                    undergroundFacilityAvailableTableNames
                  }
                  onSelectHit={(hitKey) =>
                    layerClickDetail.selectKeepHit(kept.key, hitKey)
                  }
                  onBackToList={() =>
                    layerClickDetail.backKeepToList(kept.key)
                  }
                  onClose={() => layerClickDetail.closeKeep(kept.key)}
                  onSelectedUpdated={(hit) => {
                    layerClickDetail.patchKeepHit(kept.key, hit)
                  }}
                  onNavigateToHit={(hit) => {
                    layerClickDetail.replaceKeepWithHit(kept.key, hit)
                  }}
                />
              )
            })}
          </>
        )
      })()}

      <MapPrintModal
        open={printOpen}
        onClose={() => {
          setPrintOpen(false);
          setPrintSnapshot(null);
        }}
        snapshot={printSnapshot}
        backgroundMapGroups={backgroundMapGroups}
      />
    </div>
  );
}
