import { useEffect } from 'react';
import type { Map as OLMap } from 'ol';
import ImageLayer from 'ol/layer/Image';
import ImageWMS from 'ol/source/ImageWMS';
import tables from '@/config/defineLayer/tables.json';
import { WORKSPACE } from './serviceLayerFactory';
import { BUILDING_ROAD_LAYER_DEFS } from './buildingRoadLayerConfig';
import { getGeoServerBase } from '@/lib/geoserverUrl';
import { geoserverWmsImageLoadFunction } from '@/lib/geoserverWmsImageLoad';
import {
  GEOM_STACK_LABEL_ZINDEX,
  LAYER_GEOM_STACK_SKIP_KEY,
  markLayerGeomStack,
} from '@/lib/mapLayerGeometryOrder';
import { paintWmsGeomAndLabelLayers } from '@/lib/wmsGeomLabelPaint';

export { BUILDING_ROAD_LAYER_DEFS } from './buildingRoadLayerConfig';

/** defineLayer tables.json 에 등록된 테이블명 (소문자) */
const DEFINE_TABLE_NAMES_LOWER = new Set(
  (tables as Array<{ define_table_name?: string }>)
    .map((t) => String(t.define_table_name ?? '').trim().toLowerCase())
    .filter(Boolean)
);

function isDefinedTable(tableName: string): boolean {
  return DEFINE_TABLE_NAMES_LOWER.has(tableName.trim().toLowerCase());
}

/** GeoServer jijuk.sld — 지번 TextSymbolizer MaxScaleDenominator (이 축척 이하에서만 지번 표시) */
export const JIJUK_JIBUN_LABEL_MAX_SCALE_DENOMINATOR = 2000;

/** GeoServer jijuk.sld — 필지선 Rule MaxScaleDenominator (이 축척 이하에서 지적선 표시) */
export const JIJUK_STROKE_MAX_SCALE_DENOMINATOR = 35000;

/** GeoServer SLD scale (0.28mm 픽셀) 기준 — 지번 라벨이 보이는 줌/해상도인지 */
export function isJijukJibunLabelVisible(resolution: number): boolean {
  if (!Number.isFinite(resolution) || resolution <= 0) return false;
  return resolution / 0.00028 <= JIJUK_JIBUN_LABEL_MAX_SCALE_DENOMINATOR;
}

/** GeoServer SLD scale 기준 — 지적 경계선이 그려지는 해상도인지 */
export function isJijukStrokeVisible(resolution: number): boolean {
  if (!Number.isFinite(resolution) || resolution <= 0) return false;
  return resolution / 0.00028 <= JIJUK_STROKE_MAX_SCALE_DENOMINATOR;
}

/** 지적도 레이어 목록 — 상세 패널·동기화용 export */
export const CADASTRAL_LAYERS: {
  tableName: string;
  layerName: string;
  minZoom: number;
  maxZoom: number;
}[] = [
  { tableName: 'jijuk', layerName: '지적', minZoom: 16, maxZoom: 30 },
  { tableName: 'sgg', layerName: '시군구', minZoom: 6, maxZoom: 18 },
  { tableName: 'emd', layerName: '읍면동', minZoom: 8, maxZoom: 18 },
  { tableName: 'ri', layerName: '리', minZoom: 11, maxZoom: 18 },
];

/**
 * 동일 그룹내 라벨 겹침 회피를 위해 그룹 당 getMap에 여러 Layer 등록함.
 * 그리기 순서(아래→위): 행정경계 위에 지적. maxDisplacement는 GetMap 단위로만 동작.
 */
export const CADASTRAL_MERGED_PAINT_ORDER = ['sgg', 'emd', 'ri', 'jijuk'] as const;

export const CADASTRAL_MERGED_GROUP_ID = 'cadastral';

const CADASTRAL_BY_TABLE = new Map(
  CADASTRAL_LAYERS.map((l) => [l.tableName.toLowerCase(), l] as const)
);

/**
 * 이전 테이블별 ImageLayer minZoom(exclusive)·maxZoom(inclusive)과 동일.
 */
export function isCadastralTableInZoomRange(tableName: string, zoom: number): boolean {
  const def = CADASTRAL_BY_TABLE.get(String(tableName ?? '').trim().toLowerCase());
  if (!def || !Number.isFinite(zoom)) return false;
  return zoom > def.minZoom && zoom <= def.maxZoom;
}

/**
 * 지도에 지적이 실제로 보이는지.
 * OL Layer minZoom은 exclusive(zoom > minZoom)이고, SLD MaxScaleDenominator도 함께 본다.
 */
export function isJijukVisibleAtView(zoom: number, resolution: number): boolean {
  const minZoom =
    CADASTRAL_LAYERS.find((l) => l.tableName === 'jijuk')?.minZoom ?? 16;
  if (!(zoom > minZoom)) return false;
  return isJijukStrokeVisible(resolution);
}
/** 건물·도로 레이어 목록 — tables.json 에 있는 항목만 (패널 후보) */
export const BUILDING_ROAD_LAYERS = BUILDING_ROAD_LAYER_DEFS.filter((l) =>
  isDefinedTable(l.tableName)
);

/** tables.json 기준 건물·도로 가용 테이블명 */
export const BUILDING_ROAD_DEFINED_TABLE_NAMES = new Set(
  BUILDING_ROAD_LAYERS.map((l) => l.tableName)
);

function createCadastralMergedLayer(): ImageLayer<ImageWMS> {
  const geoServerBase = getGeoServerBase();
  const wmsUrl = `${geoServerBase}/${WORKSPACE}/wms`;
  const zoomExtents = CADASTRAL_LAYERS.reduce(
    (acc, l) => ({
      minZoom: Math.min(acc.minZoom, l.minZoom),
      maxZoom: Math.max(acc.maxZoom, l.maxZoom),
    }),
    { minZoom: Number.POSITIVE_INFINITY, maxZoom: Number.NEGATIVE_INFINITY }
  );
  const layer = new ImageLayer({
    // 개별 테이블 줌은 GetMap LAYERS 구성에서 걸러 맞춤
    minZoom: zoomExtents.minZoom,
    maxZoom: zoomExtents.maxZoom,
    visible: false,
    source: new ImageWMS({
      url: wmsUrl,
      params: {
        LAYERS: '',
        STYLES: '',
        TRANSPARENT: 'true',
      },
      serverType: 'geoserver',
      ratio: 1.5,
      imageLoadFunction: geoserverWmsImageLoadFunction,
    }),
  });
  layer.set('name', '지적도');
  layer.set('cadastralLayer', true);
  layer.set('cadastralMergedLayer', true);
  layer.set('cadastralMergedGroupId', CADASTRAL_MERGED_GROUP_ID);
  layer.set('layerTableNames', [] as string[]);
  // 묶음은 layerTableName이 없어 자동 분류되지 않으므로 직접 지정(없으면 높이 0 → 드론영상 등에 가려짐)
  markLayerGeomStack(layer, 'POLYGON');
  return layer;
}

function createCadastralMergedLabelLayer(): ImageLayer<ImageWMS> {
  const layer = createCadastralMergedLayer();
  layer.set('name', '지적도 라벨');
  layer.set('cadastralLayer', false);
  layer.set('cadastralMergedLayer', false);
  layer.set('cadastralMergedLabelLayer', true);
  layer.set(LAYER_GEOM_STACK_SKIP_KEY, true);
  layer.setZIndex(GEOM_STACK_LABEL_ZINDEX + 1);
  return layer;
}

function findCadastralMergedLayer(map: OLMap): ImageLayer<ImageWMS> | null {
  for (const l of map.getLayers().getArray()) {
    if (l.get('cadastralMergedLayer')) return l as ImageLayer<ImageWMS>;
  }
  return null;
}

function findCadastralMergedLabelLayer(map: OLMap): ImageLayer<ImageWMS> | null {
  for (const l of map.getLayers().getArray()) {
    if (l.get('cadastralMergedLabelLayer')) return l as ImageLayer<ImageWMS>;
  }
  return null;
}

/** 켠 테이블·줌·카탈로그에 맞춰 도형 장과 라벨 장을 갱신 */
export async function syncCadastralMergedLayerParams(
  layer: ImageLayer<ImageWMS>,
  activeTables: readonly string[],
  zoom: number,
  labelLayer?: ImageLayer<ImageWMS> | null,
  isStale?: () => boolean,
): Promise<void> {
  const source = layer.getSource();
  if (!source || typeof source.updateParams !== 'function') return;
  source.setImageLoadFunction(geoserverWmsImageLoadFunction);
  labelLayer?.getSource()?.setImageLoadFunction(geoserverWmsImageLoadFunction);

  const activeSet = new Set(
    activeTables.map((t) => String(t ?? '').trim().toLowerCase()).filter(Boolean)
  );
  const ordered = CADASTRAL_MERGED_PAINT_ORDER.filter((t) => {
    if (!activeSet.has(t)) return false;
    return isCadastralTableInZoomRange(t, zoom);
  });
  layer.set('layerTableNames', [...ordered]);
  labelLayer?.set('layerTableNames', [...ordered]);

  await paintWmsGeomAndLabelLayers({
    geomLayer: layer,
    labelLayer: labelLayer ?? null,
    layers: ordered,
    styles: ordered,
    workspace: WORKSPACE,
    isStale,
  });
}

/**
 * 지적도 — 시군구·읍면동·리·지적을 한 ImageWMS(GetMap)로 묶어 라벨 충돌을 같이 처리.
 * 라벨은 데이터조회 도형 위에 따로 올린다.
 */
export function createCadastralLayers(): ImageLayer<ImageWMS>[] {
  return [createCadastralMergedLayer(), createCadastralMergedLabelLayer()];
}

/**
 * 건물·도로 관련 GeoServer WMS 레이어 (건물군, 건물, 실폭도로 등)
 */
export function createBuildingRoadLayers(): ImageLayer<ImageWMS>[] {
  const geoServerBase = getGeoServerBase();
  const wmsUrl = `${geoServerBase}/${WORKSPACE}/wms`;

  return BUILDING_ROAD_LAYERS.map(
    ({ tableName, layerName, minZoom, maxZoom }) => {
      const layer = new ImageLayer({
        minZoom,
        maxZoom,
        visible: false,
        source: new ImageWMS({
          url: wmsUrl,
          params: {
            LAYERS: `${WORKSPACE}:${tableName}`,
            STYLES: tableName,
          },
          serverType: 'geoserver',
          ratio: 1.5,
        }),
      });
      layer.set('name', layerName);
      layer.set('buildingRoadLayer', true);
      layer.set('layerTableName', tableName);
      return layer;
    }
  );
}

function resolveCadastralActiveTables(
  visibleTableNames: Set<string> | null | undefined,
  availableTableNames: Set<string> | null | undefined
): string[] {
  const showAll = visibleTableNames == null;
  const catalogOpen = availableTableNames === undefined;
  const out: string[] = [];
  for (const { tableName } of CADASTRAL_LAYERS) {
    const selected = showAll || (visibleTableNames?.has(tableName) ?? false);
    if (!selected) continue;
    if (catalogOpen) {
      out.push(tableName);
      continue;
    }
    if (availableTableNames != null && availableTableNames.has(tableName)) {
      out.push(tableName);
    }
  }
  return out;
}

/**
 * activeControls + visibleTableNames 기준으로 지적도 묶음 GetMap 표시.
 * availableTableNames 미전달(undefined) = 카탈로그 필터 없음(인쇄 등).
 * null = 카탈로그 로딩 중(전부 끔). Set이면 그 안의 레이어만 가능.
 * visibleTableNames null = 가용분(또는 전체) 표시 후보, 빈 Set = 전체 숨김.
 * 줌이 바뀌면 테이블별 min/max에 맞게 LAYERS만 다시 짠다.
 */
export function useCadastralLayerSync(
  map: OLMap | null,
  mapReady: boolean,
  activeControls: string[],
  visibleTableNames?: Set<string> | null,
  availableTableNames?: Set<string> | null,
) {
  useEffect(() => {
    if (!mapReady || !map) return;

    let seq = 0;
    const apply = () => {
      const layer = findCadastralMergedLayer(map);
      const labelLayer = findCadastralMergedLabelLayer(map);
      if (!layer) return;
      const groupOn = activeControls.includes('cadastral');
      const active = resolveCadastralActiveTables(visibleTableNames, availableTableNames);
      const my = ++seq;
      void (async () => {
        if (!groupOn || active.length === 0) {
          if (my !== seq) return;
          layer.setVisible(false);
          labelLayer?.setVisible(false);
          await syncCadastralMergedLayerParams(
            layer,
            [],
            map.getView().getZoom() ?? 0,
            labelLayer,
            () => my !== seq,
          );
          return;
        }
        const zoom = map.getView().getZoom() ?? 0;
        await syncCadastralMergedLayerParams(layer, active, zoom, labelLayer, () => my !== seq);
        if (my !== seq) return;
        const names = layer.get('layerTableNames');
        const drawing = Array.isArray(names) && names.length > 0;
        layer.setVisible(drawing);
      })();
    };

    apply();
    map.getView().on('change:resolution', apply);
    return () => {
      seq += 1;
      map.getView().un('change:resolution', apply);
    };
  }, [map, mapReady, activeControls, visibleTableNames, availableTableNames]);
}

/**
 * activeControls + visibleTableNames 기준으로 건물·도로 레이어 표시.
 */
export function useBuildingRoadLayerSync(
  map: OLMap | null,
  mapReady: boolean,
  activeControls: string[],
  visibleTableNames?: Set<string> | null,
  availableTableNames?: Set<string> | null,
) {
  useEffect(() => {
    if (!mapReady || !map) return;
    const groupOn = activeControls.includes('building-road');
    const catalogReady = availableTableNames != null;
    const showAll = visibleTableNames == null;

    map.getLayers().getArray().forEach((l) => {
      if (!l.get('buildingRoadLayer')) return;
      const tableName = l.get('layerTableName') as string | undefined;
      if (!tableName) return;

      const inCatalog =
        catalogReady && availableTableNames!.has(tableName);
      const selected =
        showAll || (visibleTableNames?.has(tableName) ?? false);

      l.setVisible(groupOn && inCatalog && selected);
    });
  }, [
    map,
    mapReady,
    activeControls,
    visibleTableNames,
    availableTableNames,
  ]);
}
