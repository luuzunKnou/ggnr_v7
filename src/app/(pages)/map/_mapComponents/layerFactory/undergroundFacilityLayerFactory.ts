/**
 * 지하시설물 — 레이어관리 그룹(상수·하수 등)과 동일한 define_table_group 기준.
 * schema: layer
 *
 * 지도 본 표시는 기하 타입별 ImageWMS 3개(POLYGON / LINE / POINT).
 * 체크 변경 시 해당 타입 레이어만 GetMap을 다시 받아 깜빡임을 줄이고,
 * 세 레이어는 동기 루프에서 소스를 갱신해 브라우저가 GetMap을 병렬로 보낸다.
 */
import { useEffect } from 'react';
import ImageLayer from 'ol/layer/Image';
import ImageWMS from 'ol/source/ImageWMS';
import type { Map as OlMap } from 'ol';
import tables from '@/config/defineLayer/tables.json';
import {
  markLayerGeomStack,
  mergeDefineLayerShpTypesIntoGeometryMap,
  sortLayerNamesForWmsStack,
  type LayerDbGeometryKind,
} from '@/lib/mapLayerGeometryOrder';
import { WORKSPACE } from './serviceLayerFactory';
import type {
  ThematicMapLayerGroup,
  ThematicMapLayerOption,
} from './thematicMapLayerFactory';
import { getGeoServerBase } from '@/lib/geoserverUrl';
import { geoserverWmsImageLoadFunction } from '@/lib/geoserverWmsImageLoad';
import { compareDefineTableOrder, parseDefineTableIdx } from '@/lib/defineTableOrder';

type DefineTableRow = {
  define_table_name?: string;
  define_table_kor_name?: string;
  define_table_group?: string;
  define_table_schema?: string;
  define_table_parents_layer?: string;
  define_table_div_query?: string;
  define_table_idx?: string | number;
  define_table_shp_type?: string;
};

/** 지하시설물 묶음 WMS 기하 버킷 — 쌓기 아래→위 순 */
export const UF_SERVICE_WMS_GEOMS: readonly LayerDbGeometryKind[] = [
  'POLYGON',
  'LINE',
  'POINT',
];

export const UF_SERVICE_GEOM_KEY = 'undergroundFacilityServiceGeom';

function compareUndergroundLayers(a: ThematicMapLayerOption, b: ThematicMapLayerOption): number {
  return compareDefineTableOrder(a.tableIdx, a.layerName, b.tableIdx, b.layerName);
}

/** 지도 «지하시설물» — 레이어관리 그룹명과 동일 */
export const UNDERGROUND_FACILITY_GROUP_ALLOW = new Set([
  '상수',
  '급수구역',
  '하수',
  '배수설비',
  '광역상수',
  '가스',
  '도시가스',
  'LPG배관',
  '전기',
  '통신',
]);

const UNDERGROUND_FACILITY_GROUP_ORDER = [
  '상수',
  '급수구역',
  '하수',
  '배수설비',
  '광역상수',
  '가스',
  '도시가스',
  'LPG배관',
  '전기',
  '통신',
];

const UNDERGROUND_FACILITY_SCHEMA = 'layer';

/** 지도 «지하시설물» 목록에서 제외할 테이블 (가압장 펌프/흡수정, 정수장 펌프 현황) */
const UNDERGROUND_FACILITY_EXCLUDE_TABLES = new Set([
  'wtl_pres_pm_ps',
  'wtl_pres_hj_ps',
  'wtl_puri_dt_ps',
]);

/** 그룹명 접두 일치 (LIKE '허용그룹%') */
export function isUndergroundFacilityGroup(group: string): boolean {
  const g = String(group ?? '').trim();
  if (!g) return false;
  for (const allowed of UNDERGROUND_FACILITY_GROUP_ALLOW) {
    if (g === allowed || g.startsWith(allowed)) return true;
  }
  return false;
}

function groupSortKey(title: string): number {
  const t = String(title ?? '').trim();
  let best = UNDERGROUND_FACILITY_GROUP_ORDER.length;
  let bestLen = -1;
  for (let i = 0; i < UNDERGROUND_FACILITY_GROUP_ORDER.length; i++) {
    const allowed = UNDERGROUND_FACILITY_GROUP_ORDER[i];
    if (t === allowed || t.startsWith(allowed)) {
      if (allowed.length > bestLen) {
        bestLen = allowed.length;
        best = i;
      }
    }
  }
  return best;
}

function hasLayerTable(existing: Set<string>, name: string): boolean {
  return existing.has(name.trim().toLowerCase());
}

/**
 * tables.json(또는 프로젝트 분할 merge 결과) `layer` 스키마 중 지하시설물 대상 그룹을 묶어 패널·WMS 목록 생성.
 * 주제도와 동일: 부모 제외, 선택적 DB·데이터 필터.
 */
export function buildUndergroundFacilityLayerGroups(
  existingLayerTables?: Set<string> | null,
  layersWithData?: Set<string> | null,
  defineTables?: DefineTableRow[] | null
): ThematicMapLayerGroup[] {
  const rows = (defineTables ?? (tables as DefineTableRow[])) as DefineTableRow[];

  const parentNames = new Set<string>();
  for (const t of rows) {
    const parent = String(t.define_table_parents_layer ?? '').trim();
    if (parent) parentNames.add(parent.toLowerCase());
  }

  const dataNamesLower =
    layersWithData != null
      ? new Set([...layersWithData].map((n) => n.trim().toLowerCase()).filter(Boolean))
      : null;

  const byGroup = new Map<string, ThematicMapLayerOption[]>();

  for (const t of rows) {
    const schema = String(t.define_table_schema ?? '').trim();
    if (schema && schema !== UNDERGROUND_FACILITY_SCHEMA) continue;

    const group = String(t.define_table_group ?? '').trim();
    if (!isUndergroundFacilityGroup(group)) continue;

    const tableName = String(t.define_table_name ?? '').trim();
    if (!tableName) continue;
    if (UNDERGROUND_FACILITY_EXCLUDE_TABLES.has(tableName.toLowerCase())) continue;

    const layerName = String(t.define_table_kor_name ?? tableName).trim();
    const parentTableName = String(t.define_table_parents_layer ?? '').trim() || undefined;
    const cqlFilter = String(t.define_table_div_query ?? '').trim() || undefined;
    const tableIdx = parseDefineTableIdx(t.define_table_idx);

    if (parentNames.has(tableName.toLowerCase())) continue;
    if (!parentTableName && layerName.startsWith('(연속주제)')) continue;

    if (existingLayerTables) {
      if (parentTableName) {
        if (!hasLayerTable(existingLayerTables, parentTableName)) continue;
      } else if (!hasLayerTable(existingLayerTables, tableName)) {
        continue;
      }
    }

    if (dataNamesLower && !dataNamesLower.has(tableName.toLowerCase())) continue;

    const list = byGroup.get(group) ?? [];
    list.push({
      tableName,
      layerName,
      parentTableName,
      cqlFilter,
      tableIdx,
      minZoom: 8,
      maxZoom: 30,
    });
    byGroup.set(group, list);
  }

  return [...byGroup.entries()]
    .sort(([a], [b]) => {
      const da = groupSortKey(a) - groupSortKey(b);
      if (da !== 0) return da;
      return a.localeCompare(b, 'ko');
    })
    .map(([title, layers]) => ({
      id: title,
      title,
      layers: layers.sort(compareUndergroundLayers),
    }));
}

export const UNDERGROUND_FACILITY_LAYER_GROUPS: ThematicMapLayerGroup[] =
  buildUndergroundFacilityLayerGroups();

export const UNDERGROUND_FACILITY_LAYERS: ThematicMapLayerOption[] =
  UNDERGROUND_FACILITY_LAYER_GROUPS.flatMap((g) => g.layers);

/** 테이블별 div_query(CQL) — 묶음 GetMap 시 레이어 순과 맞춤 */
function buildBaseCqlByTable(
  layers: ThematicMapLayerOption[] = UNDERGROUND_FACILITY_LAYERS
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const opt of layers) {
    const t = String(opt.tableName ?? '').trim();
    const cql = String(opt.cqlFilter ?? '').trim();
    if (t && cql) out[t] = cql;
  }
  return out;
}

/** 레이어설정 define_table_shp_type 기준. SYMBOL은 UI상 점으로 취급 */
function buildUfShpTypeMap(): Record<string, LayerDbGeometryKind> {
  const fromDefine = mergeDefineLayerShpTypesIntoGeometryMap({}, tables as unknown[]);
  const out: Record<string, LayerDbGeometryKind> = { ...fromDefine };
  for (const row of tables as DefineTableRow[]) {
    const name = String(row.define_table_name ?? '').trim();
    if (!name) continue;
    const shp = String(row.define_table_shp_type ?? '').trim().toUpperCase();
    if (shp === 'SYMBOL' || shp === 'MULTIPOINT' || shp === 'POINT') out[name] = 'POINT';
    else if (shp === 'LINE' || shp === 'LINESTRING' || shp === 'MULTILINESTRING') {
      out[name] = 'LINE';
    } else if (
      shp === 'POLYGON' ||
      shp === 'MULTIPOLYGON' ||
      shp === 'AREA' ||
      shp === 'SURFACE'
    ) {
      out[name] = 'POLYGON';
    }
  }
  return out;
}

const UF_GEOM_TYPES: Record<string, LayerDbGeometryKind> = buildUfShpTypeMap();

const UF_BASE_CQL_BY_TABLE = buildBaseCqlByTable();

function mergeCqlParts(...parts: Array<string | null | undefined>): string {
  const clauses = parts
    .map((p) => String(p ?? '').trim())
    .filter((p) => p && p !== 'INCLUDE');
  if (clauses.length === 0) return 'INCLUDE';
  if (clauses.length === 1) return clauses[0]!;
  return clauses.map((c) => `(${c})`).join(' AND ');
}

function lookupUfShpType(tableName: string): LayerDbGeometryKind | undefined {
  const name = String(tableName ?? '').trim();
  if (!name) return undefined;
  if (UF_GEOM_TYPES[name]) return UF_GEOM_TYPES[name];
  const lower = name.toLowerCase();
  if (UF_GEOM_TYPES[lower]) return UF_GEOM_TYPES[lower];
  for (const [key, kind] of Object.entries(UF_GEOM_TYPES)) {
    if (key.toLowerCase() === lower) return kind;
  }
  return undefined;
}

/**
 * 레이어설정의 type(define_table_shp_type)만으로 면/선/점 버킷 결정.
 * `_ps` 심볼 승격은 쓰지 않는다(설정이 POLYGON인 변류·저수조 등이 점 WMS로 새지 않게).
 */
export function ufServiceWmsGeomBucket(tableName: string): LayerDbGeometryKind {
  const kind = lookupUfShpType(tableName);
  if (kind === 'POLYGON' || kind === 'LINE' || kind === 'POINT') return kind;
  return 'LINE';
}

function readUfServiceGeom(layer: ImageLayer<ImageWMS>): LayerDbGeometryKind {
  const raw = String(layer.get(UF_SERVICE_GEOM_KEY) ?? '').trim().toUpperCase();
  if (raw === 'POLYGON' || raw === 'LINE' || raw === 'POINT') return raw;
  return 'LINE';
}

/** 기하 타입별 지하시설물 묶음 WMS (0~3개) */
export function findUndergroundFacilityServiceLayers(
  map: OlMap | null | undefined
): ImageLayer<ImageWMS>[] {
  if (!map) return [];
  const byGeom = new Map<LayerDbGeometryKind, ImageLayer<ImageWMS>>();
  for (const raw of map.getLayers().getArray()) {
    if (!raw.get('undergroundFacilityServiceLayer')) continue;
    const layer = raw as ImageLayer<ImageWMS>;
    byGeom.set(readUfServiceGeom(layer), layer);
  }
  return UF_SERVICE_WMS_GEOMS.map((g) => byGeom.get(g)).filter(
    (l): l is ImageLayer<ImageWMS> => Boolean(l)
  );
}

/** 호환용 — 첫 번째(또는 레거시 단일) 묶음 레이어 */
export function findUndergroundFacilityServiceLayer(
  map: OlMap | null | undefined
): ImageLayer<ImageWMS> | null {
  return findUndergroundFacilityServiceLayers(map)[0] ?? null;
}

function setUfServiceSharedProp(
  layers: ImageLayer<ImageWMS>[],
  key: string,
  value: unknown
): void {
  for (const layer of layers) {
    layer.set(key, value);
  }
}

function createUfImageWmsSource(
  params: Record<string, string | boolean | undefined>
): ImageWMS {
  const geoServerBase = getGeoServerBase();
  const wmsUrl = `${geoServerBase}/${WORKSPACE}/wms`;
  const next: Record<string, string | boolean> = {
    TRANSPARENT: true,
    EXCEPTIONS: 'application/vnd.ogc.se_xml',
  };
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined) continue;
    next[k] = v;
  }
  return new ImageWMS({
    url: wmsUrl,
    params: next,
    serverType: 'geoserver',
    ratio: 1.5,
    imageLoadFunction: geoserverWmsImageLoadFunction,
  });
}

function createUfServiceLayerForGeom(geom: LayerDbGeometryKind): ImageLayer<ImageWMS> {
  const layer = new ImageLayer({
    minZoom: 8,
    maxZoom: 30,
    visible: false,
    source: createUfImageWmsSource({
      LAYERS: '',
      STYLES: '',
    }),
  });
  const label =
    geom === 'POLYGON' ? '면' : geom === 'LINE' ? '선' : '점';
  layer.set('name', `지하시설물(${label})`);
  layer.set('undergroundFacilityLayer', true);
  layer.set('undergroundFacilityServiceLayer', true);
  layer.set(UF_SERVICE_GEOM_KEY, geom);
  layer.set('layerCqlByTable', { ...UF_BASE_CQL_BY_TABLE });
  markLayerGeomStack(layer, geom);
  return layer;
}

/**
 * 지도 본용 — POLYGON / LINE / POINT 각 1개 ImageWMS.
 * 켜진 테이블을 기하별로 나눠 GetMap 한다(병렬 요청).
 */
export function createUndergroundFacilityServiceLayers(): ImageLayer<ImageWMS>[] {
  return UF_SERVICE_WMS_GEOMS.map((geom) => createUfServiceLayerForGeom(geom));
}

/**
 * @deprecated `createUndergroundFacilityServiceLayers` 사용.
 * 호환용으로 점(POINT) 버킷 하나만 반환한다 — 맵 초기화는 layers 배열을 쓸 것.
 */
export function createUndergroundFacilityServiceLayer(): ImageLayer<ImageWMS> {
  return createUfServiceLayerForGeom('POINT');
}

/**
 * 테이블당 ImageWMS — 위상분석 배경 등 개별 스타일/SLD가 필요할 때.
 * 지도 기본 지하시설물 표시는 createUndergroundFacilityServiceLayers 사용.
 */
export function createUndergroundFacilityLayers(
  layers: ThematicMapLayerOption[] = UNDERGROUND_FACILITY_LAYERS
): ImageLayer<ImageWMS>[] {
  const geoServerBase = getGeoServerBase();
  const wmsUrl = `${geoServerBase}/${WORKSPACE}/wms`;

  return layers.map(({ tableName, layerName, parentTableName, cqlFilter, minZoom, maxZoom }) => {
    const params: Record<string, string> = {
      LAYERS: `${WORKSPACE}:${tableName}`,
      STYLES: tableName,
    };
    if (cqlFilter) {
      params.CQL_FILTER = cqlFilter;
    }

    const layer = new ImageLayer({
      minZoom,
      maxZoom,
      visible: false,
      source: new ImageWMS({
        url: wmsUrl,
        params,
        serverType: 'geoserver',
        ratio: 1.5,
        imageLoadFunction: geoserverWmsImageLoadFunction,
      }),
    });
    layer.set('name', layerName);
    layer.set('undergroundFacilityLayer', true);
    layer.set('layerTableName', tableName);
    if (parentTableName) layer.set('layerParentTableName', parentTableName);
    if (cqlFilter) layer.set('layerCqlFilter', cqlFilter);
    return layer;
  });
}

/**
 * LAYERS 교체 후 새 이미지가 올 때까지 숨김.
 * 리스너는 setSource 전에 붙일 것 — 점 WMS처럼 빨리 끝나면 end가 등록 전에 나가 opacity 0에 고정됨.
 */
function hideUfUntilImageReady(
  layer: ImageLayer<ImageWMS>,
  source: ImageWMS
): void {
  const gen = ((layer.get('ufWmsGen') as number | undefined) ?? 0) + 1;
  layer.set('ufWmsGen', gen);
  layer.setOpacity(0);
  let settled = false;
  const finish = () => {
    if (settled || layer.get('ufWmsGen') !== gen) return;
    settled = true;
    layer.setOpacity(1);
    source.un('imageloadend', finish);
    source.un('imageloaderror', finish);
    const t = layer.get('ufWmsRevealTimer') as ReturnType<typeof setTimeout> | undefined;
    if (t != null) {
      clearTimeout(t);
      layer.unset('ufWmsRevealTimer');
    }
  };
  source.on('imageloadend', finish);
  source.on('imageloaderror', finish);
  const prevTimer = layer.get('ufWmsRevealTimer') as
    | ReturnType<typeof setTimeout>
    | undefined;
  if (prevTimer != null) clearTimeout(prevTimer);
  // imageloadend 누락 시에도 영구 투명 방지
  layer.set(
    'ufWmsRevealTimer',
    setTimeout(finish, 12_000)
  );
}

function clearUfServiceBucket(
  map: OlMap,
  layer: ImageLayer<ImageWMS>
): void {
  const emptySig = 'off';
  if (layer.get('ufWmsSig') === emptySig && !layer.getVisible() && !layer.getSource()) {
    return;
  }
  layer.set('ufWmsSig', emptySig);
  layer.set('ufWmsGen', ((layer.get('ufWmsGen') as number | undefined) ?? 0) + 1);
  const prevTimer = layer.get('ufWmsRevealTimer') as
    | ReturnType<typeof setTimeout>
    | undefined;
  if (prevTimer != null) {
    clearTimeout(prevTimer);
    layer.unset('ufWmsRevealTimer');
  }
  layer.setVisible(false);
  layer.setOpacity(1);
  layer.setSource(null);
  map.render();
}

/**
 * 한 기하 버킷 ImageWMS에 LAYERS/STYLES/CQL 반영.
 * 다른 버킷과 독립 — 이 버킷 LAYERS만 바뀌면 이 레이어만 깜빡임.
 */
function applyUfServiceBucketWms(
  map: OlMap,
  layer: ImageLayer<ImageWMS>,
  names: readonly string[],
  baseCql: Record<string, string>,
  searchCql: Record<string, string>
): void {
  if (names.length === 0) {
    clearUfServiceBucket(map, layer);
    return;
  }

  const layersParam = names.map((n) => `${WORKSPACE}:${n}`).join(',');
  const stylesParam = names.join(',');
  const cqlArr = names.map((n) =>
    mergeCqlParts(baseCql[n], searchCql[n] ?? searchCql[n.toLowerCase()])
  );
  const allInclude = cqlArr.every((c) => c === 'INCLUDE');
  const cqlParam = allInclude ? '' : cqlArr.join(';');
  const onSig = `on|${layersParam}|${stylesParam}|${cqlParam}`;
  if (layer.get('ufWmsSig') === onSig && layer.getSource()) {
    return;
  }
  layer.set('ufWmsSig', onSig);

  const nextParams: Record<string, string | boolean | undefined> = {
    LAYERS: layersParam,
    STYLES: stylesParam,
    TRANSPARENT: 'true',
    EXCEPTIONS: 'application/vnd.ogc.se_xml',
    _dc: String(Date.now()),
  };
  if (!allInclude) nextParams.CQL_FILTER = cqlParam;

  const prevSource = layer.getSource();
  const prevLayers = prevSource
    ? String((prevSource.getParams() as Record<string, string | undefined>).LAYERS ?? '')
    : '';
  const layersChanged = prevLayers !== layersParam || !prevSource;

  // LAYERS가 바뀌거나 소스가 없으면 새 소스(이전 그림 삭제). 로드 전엔 opacity 0.
  // 리스너를 setSource보다 먼저 등록 — 빠른 GetMap(점) end 유실 방지
  if (layersChanged) {
    const newSource = createUfImageWmsSource(nextParams);
    hideUfUntilImageReady(layer, newSource);
    layer.setSource(newSource);
    layer.setVisible(true);
    map.render();
    return;
  }

  const source = layer.getSource();
  if (!source || typeof source.updateParams !== 'function') return;
  const cur = source.getParams() as Record<string, string | undefined>;
  if (allInclude) {
    source.updateParams({
      LAYERS: layersParam,
      STYLES: stylesParam,
      TRANSPARENT: 'true',
      EXCEPTIONS: 'application/vnd.ogc.se_xml',
      _dc: String(Date.now()),
    });
    delete cur.CQL_FILTER;
  } else {
    source.updateParams({
      LAYERS: layersParam,
      STYLES: stylesParam,
      CQL_FILTER: cqlParam,
      TRANSPARENT: 'true',
      EXCEPTIONS: 'application/vnd.ogc.se_xml',
      _dc: String(Date.now()),
    });
  }
  layer.setOpacity(1);
  layer.setVisible(true);
  source.changed();
}

/**
 * 지도 본 지하시설물 — 기하별 GetMap 파라미터 반영.
 * 세 버킷을 동기 루프에서 갱신 → ImageWMS GetMap이 병렬로 나간다.
 * 체크 해제 = 해당 버킷 소스 제거. 새 LAYERS = 그 버킷만 로드 완료 후 표시.
 */
export function applyUndergroundFacilityServiceWms(
  map: OlMap | null | undefined,
  selectedNames: readonly string[],
  groupOn: boolean
): void {
  const serviceLayers = findUndergroundFacilityServiceLayers(map);
  if (!map || serviceLayers.length === 0) return;

  setUfServiceSharedProp(serviceLayers, 'ufSyncSelected', [...selectedNames]);
  setUfServiceSharedProp(serviceLayers, 'ufSyncGroupOn', groupOn);

  const stateLayer = serviceLayers[0]!;
  const hideRaw = stateLayer.get('ufTempHideTables');
  const hide = new Set(
    (Array.isArray(hideRaw) ? hideRaw : [])
      .map((n) => String(n ?? '').trim())
      .filter(Boolean)
  );
  const names = sortLayerNamesForWmsStack(
    selectedNames.filter((n) => n && !hide.has(n)),
    UF_GEOM_TYPES
  );

  const baseCql =
    (stateLayer.get('layerCqlByTable') as Record<string, string> | undefined) ??
    UF_BASE_CQL_BY_TABLE;
  const searchCql =
    (stateLayer.get('layerSearchCqlByTable') as Record<string, string> | undefined) ??
    {};

  const byGeom: Record<LayerDbGeometryKind, string[]> = {
    POLYGON: [],
    LINE: [],
    POINT: [],
  };
  if (groupOn) {
    for (const n of names) {
      byGeom[ufServiceWmsGeomBucket(n)].push(n);
    }
  }

  // await 없이 연속 갱신 → 각 ImageLayer가 독립 GetMap (병렬)
  for (const layer of serviceLayers) {
    const geom = readUfServiceGeom(layer);
    const bucketNames = sortLayerNamesForWmsStack(byGeom[geom], UF_GEOM_TYPES);
    applyUfServiceBucketWms(map, layer, bucketNames, baseCql, searchCql);
  }
}

/** 속성(ufTempHideTables·검색 CQL)만 바뀐 뒤 마지막 선택 상태로 다시 그림 */
export function reapplyUndergroundFacilityServiceWms(
  map: OlMap | null | undefined
): void {
  const layer = findUndergroundFacilityServiceLayer(map);
  if (!layer) return;
  const selected = layer.get('ufSyncSelected');
  const names = Array.isArray(selected)
    ? selected.map((n) => String(n ?? '').trim()).filter(Boolean)
    : [];
  const groupOn = layer.get('ufSyncGroupOn') === true;
  applyUndergroundFacilityServiceWms(map, names, groupOn);
}

/** 검색 CQL 등 공유 속성을 기하별 묶음 레이어 전부에 복사 */
export function setUndergroundFacilityServiceShared(
  map: OlMap | null | undefined,
  key: string,
  value: unknown
): void {
  setUfServiceSharedProp(findUndergroundFacilityServiceLayers(map), key, value);
}

export function unsetUndergroundFacilityServiceShared(
  map: OlMap | null | undefined,
  key: string
): void {
  for (const layer of findUndergroundFacilityServiceLayers(map)) {
    layer.unset(key);
  }
}

/** DB 도형 변경 후 지하시설물 WMS 이미지를 바로 다시 받는다. */
export function refreshUndergroundFacilityWmsLayers(map: OlMap | null | undefined): void {
  if (!map) return;
  const stamp = String(Date.now());
  for (const raw of map.getLayers().getArray()) {
    if (!raw.get('undergroundFacilityLayer')) continue;
    const source = (raw as ImageLayer<ImageWMS>).getSource();
    if (!source || typeof source.updateParams !== 'function') continue;
    source.updateParams({ ...source.getParams(), _dc: stamp });
    source.changed();
    raw.changed();
  }
  map.render();
}

export function useUndergroundFacilityLayerSync(
  map: OlMap | null,
  mapReady: boolean,
  activeControls: string[],
  visibleTableNames?: Set<string> | null,
  availableTableNames?: Set<string> | null,
  suppressDrawTableNames?: ReadonlySet<string> | null
) {
  useEffect(() => {
    if (!mapReady || !map) return;
    const groupOn = activeControls.includes('underground-facility');
    const catalogReady = availableTableNames != null;
    const showAll = visibleTableNames == null;

    const serviceLayers = findUndergroundFacilityServiceLayers(map);
    if (serviceLayers.length > 0) {
      const selected: string[] = [];
      if (groupOn && catalogReady && availableTableNames) {
        for (const name of availableTableNames) {
          if (suppressDrawTableNames?.has(name)) continue;
          if (!showAll && !(visibleTableNames?.has(name) ?? false)) continue;
          selected.push(name);
        }
      }
      applyUndergroundFacilityServiceWms(map, selected, groupOn);
      return;
    }

    // 레거시: 테이블당 ImageWMS (맵 분할 구버전 등)
    map.getLayers().getArray().forEach((l) => {
      if (!l.get('undergroundFacilityLayer')) return;
      if (l.get('undergroundFacilityServiceLayer')) return;
      const tableName = l.get('layerTableName') as string | undefined;
      if (tableName != null && suppressDrawTableNames?.has(tableName)) {
        l.setVisible(false);
        return;
      }
      const inCatalog =
        catalogReady && tableName != null && availableTableNames!.has(tableName);
      const selected =
        showAll || (tableName != null && (visibleTableNames?.has(tableName) ?? false));
      l.setVisible(groupOn && inCatalog && selected);
    });
  }, [
    map,
    mapReady,
    activeControls,
    visibleTableNames,
    availableTableNames,
    suppressDrawTableNames,
  ]);
}
