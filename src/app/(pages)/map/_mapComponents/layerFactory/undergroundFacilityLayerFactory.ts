/**
 * 지하시설물 — 레이어관리 그룹(상수·하수 등)과 동일한 define_table_group 기준.
 * schema: layer
 *
 * 지도 본 표시는 켠 테이블을 면·선·점·심볼 GetMap 으로 묶는다.
 * 그림은 저장 좌표(5181)로 받고, 웹 좌표 화면에 브라우저가 붙인다.
 * 한 장 안에서는 지도 서버가 글자 겹침을 같이 처리한다. 테이블별 그림은 위상분석 전용 복제만 쓴다.
 * - 끄면 해당 모양 묶음에서 빼거나 묶음을 숨긴다 (소스 유지·재요청 최소화)
 * - 관망 검색 CQL은 묶음 레이어 updateParams
 */
import { useEffect } from 'react';
import ImageLayer from 'ol/layer/Image';
import ImageWMS from 'ol/source/ImageWMS';
import type { Map as OlMap } from 'ol';
import tables from '@/config/defineLayer/tables.json';
import {
  applyGeomStackZIndexToLayer,
  GEOM_STACK_ORDER,
  markLayerGeomStack,
  mergeDefineLayerShpTypesIntoGeometryMap,
  wmsLayerStackKind,
  type LayerDbGeometryKind,
  type LayerStackKind,
} from '@/lib/mapLayerGeometryOrder';
import { reapplyStoredServiceLayers, WORKSPACE } from './serviceLayerFactory';
import type {
  ThematicMapLayerGroup,
  ThematicMapLayerOption,
} from './thematicMapLayerFactory';
import { nestThematicLayersByParent } from './thematicMapLayerFactory';
import { getGeoServerBase } from '@/lib/geoserverUrl';
import { geoserverWmsImageLoadFunction } from '@/lib/geoserverWmsImageLoad';
import { applyIconScaleWmsEnvToLayer, getMapIconScaleIgnore } from './iconScaleWmsEnv';
import '../config/projections';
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

/** @deprecated 면·선·점 묶음 WMS 제거 후 호환용. 빈 배열 */
export const UF_SERVICE_WMS_GEOMS: readonly LayerDbGeometryKind[] = [
  'POLYGON',
  'LINE',
  'POINT',
];

/** @deprecated */
export const UF_SERVICE_GEOM_KEY = 'undergroundFacilityServiceGeom';

/** 맵에 두는 동기화 상태 키 (묶음 레이어 없이 본맵이 소유) */
export const UF_MAP_SYNC_SELECTED = 'ufSyncSelected';
export const UF_MAP_SYNC_GROUP_ON = 'ufSyncGroupOn';
export const UF_MAP_TEMP_HIDE = 'ufTempHideTables';
export const UF_MAP_SEARCH_CQL = 'layerSearchCqlByTable';

/**
 * 한 GetMap에 여러 LAYERS로 그려 라벨 충돌을 GeoServer가 같이 처리하는 그룹.
 * 급수구역·분구·블록은 중첩 폴리곤 중심 라벨이 겹치기 쉬워 실험적으로 묶음.
 */
export const UF_MERGED_GETMAP_GROUPS: readonly {
  id: string;
  name: string;
  tables: readonly string[];
}[] = [
  {
    id: 'wtl_supply_zone',
    name: '급수구역',
    tables: ['wtl_wtsa_as', 'wtl_wtssa_as', 'wtl_wtsba_as'],
  },
];

const UF_MERGED_TABLE_TO_GROUP = (() => {
  const m = new Map<string, (typeof UF_MERGED_GETMAP_GROUPS)[number]>();
  for (const g of UF_MERGED_GETMAP_GROUPS) {
    for (const t of g.tables) m.set(t.toLowerCase(), g);
  }
  return m;
})();

export function findUfMergedGetMapGroup(
  tableName: string
): (typeof UF_MERGED_GETMAP_GROUPS)[number] | undefined {
  return UF_MERGED_TABLE_TO_GROUP.get(String(tableName ?? '').trim().toLowerCase());
}

export function isUfMergedGetMapTable(tableName: string): boolean {
  return findUfMergedGetMapGroup(tableName) != null;
}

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
/** 같은 그룹에 분할 자식이 없을 때만 부모를 리프로 남김 (하수도과 «하수관로») */
const UNDERGROUND_FACILITY_KEEP_PARENT_TABLES = new Set(['swl_pipe_lm']);

/** 지하시설물 저장 좌표. 화면이 3857이어도 GetMap은 이 좌표로 요청한다. */
const UF_WMS_DATA_PROJECTION = 'EPSG:5181';

function createUfWmsSource(url: string, params: Record<string, string>): ImageWMS {
  return new ImageWMS({
    url,
    // 1.3.0은 5181의 가로·세로 순서를 서버가 반대로 읽어 위치가 어긋난다.
    params: { VERSION: '1.1.1', ...params },
    serverType: 'geoserver',
    projection: UF_WMS_DATA_PROJECTION,
    ratio: 1,
    imageLoadFunction: geoserverWmsImageLoadFunction,
  });
}

/** 지도 «지하시설물» 목록에서 제외할 테이블 (가압장 펌프/흡수정, 정수장 펌프 현황) */
const UNDERGROUND_FACILITY_EXCLUDE_TABLES = new Set([
  'wtl_pres_pm_ps',
  'wtl_pres_hj_ps',
  'wtl_puri_dt_ps',
]);

/**
 * runtime.env 의 UNDERGROUND_FACILITY_GROUPS 에 정확히 명시된 경우에만 보이는 그룹.
 * (접두 일치 '하수' 로 자동 포함되지 않도록 별도 관리)
 */
export const UNDERGROUND_FACILITY_EXPLICIT_ONLY_GROUPS: ReadonlySet<string> = new Set(['하수도과']);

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
 * 부모는 UI 폴더, 선택·WMS는 자식·단독 리프. 선택적 DB·데이터 필터.
 * KEEP_PARENT(하수도과 하수관로)는 같은 그룹에 분할 자식이 없을 때만 리프로 남긴다.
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

  const parentMetaByGroup = new Map<
    string,
    Map<string, { tableName: string; layerName: string; tableIdx?: number }>
  >();
  const byGroupLeaves = new Map<string, ThematicMapLayerOption[]>();
  const keepParentByGroup = new Map<string, ThematicMapLayerOption[]>();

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
    const tableKey = tableName.toLowerCase();

    if (parentNames.has(tableKey)) {
      const metaMap = parentMetaByGroup.get(group) ?? new Map();
      metaMap.set(tableKey, { tableName, layerName, tableIdx });
      parentMetaByGroup.set(group, metaMap);
      if (UNDERGROUND_FACILITY_KEEP_PARENT_TABLES.has(tableKey)) {
        const parentMissing =
          existingLayerTables != null && !hasLayerTable(existingLayerTables, tableName);
        const parentNoData = dataNamesLower != null && !dataNamesLower.has(tableKey);
        if (!parentMissing && !parentNoData) {
          const keepList = keepParentByGroup.get(group) ?? [];
          keepList.push({
            tableName,
            layerName,
            tableIdx,
            minZoom: 8,
            maxZoom: 30,
          });
          keepParentByGroup.set(group, keepList);
          if (!byGroupLeaves.has(group)) byGroupLeaves.set(group, []);
        }
      }
      continue;
    }
    if (!parentTableName && layerName.startsWith('(연속주제)')) continue;

    if (existingLayerTables) {
      if (parentTableName) {
        if (!hasLayerTable(existingLayerTables, parentTableName)) continue;
      } else if (!hasLayerTable(existingLayerTables, tableName)) {
        continue;
      }
    }

    if (dataNamesLower && !dataNamesLower.has(tableKey)) continue;

    const list = byGroupLeaves.get(group) ?? [];
    list.push({
      tableName,
      layerName,
      parentTableName,
      cqlFilter,
      tableIdx,
      minZoom: 8,
      maxZoom: 30,
    });
    byGroupLeaves.set(group, list);
  }

  return [...byGroupLeaves.entries()]
    .sort(([a], [b]) => {
      const da = groupSortKey(a) - groupSortKey(b);
      if (da !== 0) return da;
      return a.localeCompare(b, 'ko');
    })
    .map(([title, leaves]) => {
      const nested = nestThematicLayersByParent(
        leaves,
        parentMetaByGroup.get(title) ?? new Map(),
        compareUndergroundLayers,
        compareUndergroundLayers
      );
      const folderKeys = new Set(
        nested
          .filter((opt) => opt.isParentFolder)
          .map((opt) => String(opt.tableName ?? '').trim().toLowerCase())
          .filter(Boolean)
      );
      const keepLeaves = (keepParentByGroup.get(title) ?? []).filter(
        (opt) => !folderKeys.has(String(opt.tableName ?? '').trim().toLowerCase())
      );
      const layers =
        keepLeaves.length === 0
          ? nested
          : [...nested, ...keepLeaves].sort(compareUndergroundLayers);
      return { id: title, title, layers };
    })
    .filter((g) => g.layers.length > 0);
}

export const UNDERGROUND_FACILITY_LAYER_GROUPS: ThematicMapLayerGroup[] =
  buildUndergroundFacilityLayerGroups();

export const UNDERGROUND_FACILITY_LAYERS: ThematicMapLayerOption[] =
  UNDERGROUND_FACILITY_LAYER_GROUPS.flatMap((g) => g.layers);

/** 테이블별 div_query(CQL) */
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

const UF_LAYER_OPT_BY_TABLE = new Map<string, ThematicMapLayerOption>(
  UNDERGROUND_FACILITY_LAYERS.map((opt) => [String(opt.tableName).trim(), opt])
);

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

/** 레이어설정 type 기준 면/선/점 (호환·쌓기 보조) */
export function ufServiceWmsGeomBucket(tableName: string): LayerDbGeometryKind {
  const kind = lookupUfShpType(tableName);
  if (kind === 'POLYGON' || kind === 'LINE' || kind === 'POINT') return kind;
  return 'LINE';
}

/** 본 지도 묶음 키. `_ps` 시설은 심볼 장으로 올린다. */
const UF_GEOM_BUNDLE_PREFIX = 'geom:';

const UF_GEOM_BUNDLE_LABEL: Record<LayerStackKind, string> = {
  POLYGON: '지하시설물 면',
  LINE: '지하시설물 선',
  POINT: '지하시설물 점',
  SYMBOL: '지하시설물 심볼',
};

function ufDisplayStackKind(tableName: string): LayerStackKind {
  return wmsLayerStackKind(tableName, UF_GEOM_TYPES) ?? 'LINE';
}

export function ufGeomBundleGroupId(kind: LayerStackKind): string {
  return `${UF_GEOM_BUNDLE_PREFIX}${kind}`;
}

function ufGeomBundleKindFromId(groupId: string): LayerStackKind | null {
  const id = String(groupId ?? '').trim();
  if (!id.startsWith(UF_GEOM_BUNDLE_PREFIX)) return null;
  const kind = id.slice(UF_GEOM_BUNDLE_PREFIX.length);
  return (GEOM_STACK_ORDER as readonly string[]).includes(kind)
    ? (kind as LayerStackKind)
    : null;
}

function sortUfTableNames(names: readonly string[]): string[] {
  return [...names].sort((a, b) =>
    compareUndergroundLayers(resolveUfLayerOption(a), resolveUfLayerOption(b))
  );
}

function resolveUfLayerOption(tableName: string): ThematicMapLayerOption {
  const name = String(tableName ?? '').trim();
  const known = UF_LAYER_OPT_BY_TABLE.get(name);
  if (known) return known;
  for (const [key, opt] of UF_LAYER_OPT_BY_TABLE) {
    if (key.toLowerCase() === name.toLowerCase()) return opt;
  }
  const baseCql = UF_BASE_CQL_BY_TABLE[name] ?? UF_BASE_CQL_BY_TABLE[name.toLowerCase()];
  return {
    tableName: name,
    layerName: name,
    cqlFilter: baseCql,
    minZoom: 8,
    maxZoom: 30,
  };
}

/** 본맵 lazy 지하시설물 테이블·묶음 GetMap 레이어 (위상분석 복제 레이어 제외) */
export function findUndergroundFacilityTableLayers(
  map: OlMap | null | undefined
): ImageLayer<ImageWMS>[] {
  if (!map) return [];
  const out: ImageLayer<ImageWMS>[] = [];
  for (const raw of map.getLayers().getArray()) {
    if (!raw.get('undergroundFacilityLayer')) continue;
    if (raw.get('undergroundFacilityServiceLayer')) continue;
    if (raw.get('wtlTopologyUfClone')) continue;
    if (raw.get('undergroundFacilityMergedLayer')) {
      out.push(raw as ImageLayer<ImageWMS>);
      continue;
    }
    if (!raw.get('layerTableName')) continue;
    out.push(raw as ImageLayer<ImageWMS>);
  }
  return out;
}

export function findUndergroundFacilityMergedLayer(
  map: OlMap | null | undefined,
  groupId: string
): ImageLayer<ImageWMS> | null {
  const want = String(groupId ?? '').trim();
  if (!want || !map) return null;
  for (const layer of findUndergroundFacilityTableLayers(map)) {
    if (!layer.get('undergroundFacilityMergedLayer')) continue;
    if (String(layer.get('ufMergedGroupId') ?? '').trim() === want) return layer;
  }
  return null;
}

export function findUndergroundFacilityTableLayer(
  map: OlMap | null | undefined,
  tableName: string
): ImageLayer<ImageWMS> | null {
  const want = String(tableName ?? '').trim().toLowerCase();
  if (!want || !map) return null;
  for (const layer of findUndergroundFacilityTableLayers(map)) {
    if (layer.get('undergroundFacilityMergedLayer')) {
      const names = layer.get('layerTableNames');
      if (
        Array.isArray(names) &&
        names.some((n) => String(n ?? '').trim().toLowerCase() === want)
      ) {
        return layer;
      }
      continue;
    }
    if (String(layer.get('layerTableName') ?? '').trim().toLowerCase() === want) {
      return layer;
    }
  }
  return null;
}

/** @deprecated 묶음 WMS 제거 — 테이블 레이어 목록으로 대체 */
export function findUndergroundFacilityServiceLayers(
  map: OlMap | null | undefined
): ImageLayer<ImageWMS>[] {
  return findUndergroundFacilityTableLayers(map);
}

/** @deprecated */
export function findUndergroundFacilityServiceLayer(
  map: OlMap | null | undefined
): ImageLayer<ImageWMS> | null {
  return findUndergroundFacilityTableLayers(map)[0] ?? null;
}

function applyCqlToUfLayer(layer: ImageLayer<ImageWMS>, cql: string | undefined): void {
  const source = layer.getSource();
  if (!source || typeof source.updateParams !== 'function') return;
  source.setImageLoadFunction(geoserverWmsImageLoadFunction);
  const prev = String(
    (source.getParams() as { CQL_FILTER?: string } | null)?.CQL_FILTER ?? ''
  );
  const next = cql ? String(cql) : '';
  if (prev === next) return;
  if (cql) source.updateParams({ CQL_FILTER: cql });
  else source.updateParams({ CQL_FILTER: undefined });
}

function createOneUfTableLayer(opt: ThematicMapLayerOption): ImageLayer<ImageWMS> {
  const tableName = String(opt.tableName ?? '').trim();
  const layerName = String(opt.layerName ?? tableName).trim() || tableName;
  const parentTableName = String(opt.parentTableName ?? '').trim() || undefined;
  const cqlFilter = String(opt.cqlFilter ?? '').trim() || undefined;
  const minZoom = opt.minZoom ?? 8;
  const maxZoom = opt.maxZoom ?? 30;

  const geoServerBase = getGeoServerBase();
  const wmsUrl = `${geoServerBase}/${WORKSPACE}/wms`;
  const params: Record<string, string> = {
    LAYERS: `${WORKSPACE}:${tableName}`,
    STYLES: tableName,
    TRANSPARENT: 'true',
    EXCEPTIONS: 'application/vnd.ogc.se_xml',
  };
  if (cqlFilter) params.CQL_FILTER = cqlFilter;

  const layer = new ImageLayer({
    minZoom,
    maxZoom,
    visible: false,
    source: createUfWmsSource(wmsUrl, params),
  });
  layer.set('name', layerName);
  layer.set('undergroundFacilityLayer', true);
  layer.set('layerTableName', tableName);
  if (parentTableName) layer.set('layerParentTableName', parentTableName);
  if (cqlFilter) layer.set('layerCqlFilter', cqlFilter);
  const stackKind =
    wmsLayerStackKind(tableName, UF_GEOM_TYPES) ?? ufServiceWmsGeomBucket(tableName);
  markLayerGeomStack(layer, stackKind);
  return layer;
}

function resolveUfMergedCql(
  tableName: string,
  searchCql: Record<string, string>,
  layerCqlFilter?: string
): string | undefined {
  const name = String(tableName ?? '').trim();
  const fromLayer = String(layerCqlFilter ?? '').trim();
  const base =
    UF_BASE_CQL_BY_TABLE[name] ??
    UF_BASE_CQL_BY_TABLE[name.toLowerCase()] ??
    (fromLayer || undefined);
  const search =
    searchCql[name] ?? searchCql[name.toLowerCase()] ?? undefined;
  const merged = mergeCqlParts(base, search);
  return merged === 'INCLUDE' ? undefined : merged;
}

function createUfMergedGetMapLayer(
  group: (typeof UF_MERGED_GETMAP_GROUPS)[number]
): ImageLayer<ImageWMS> {
  const geoServerBase = getGeoServerBase();
  const wmsUrl = `${geoServerBase}/${WORKSPACE}/wms`;
  const layer = new ImageLayer({
    minZoom: 8,
    maxZoom: 30,
    visible: false,
    source: createUfWmsSource(wmsUrl, {
      LAYERS: '',
      STYLES: '',
      TRANSPARENT: 'true',
      EXCEPTIONS: 'application/vnd.ogc.se_xml',
    }),
  });
  layer.set('name', `${group.name}(묶음)`);
  layer.set('undergroundFacilityLayer', true);
  layer.set('undergroundFacilityMergedLayer', true);
  layer.set('ufMergedGroupId', group.id);
  layer.set('layerTableNames', [] as string[]);
  markLayerGeomStack(layer, 'POLYGON');
  return layer;
}

/** 여러 테이블을 화면 그림 한 장의 LAYERS/STYLES/CQL로 맞춘다. */
function syncUfMultiGetMapParams(
  layer: ImageLayer<ImageWMS>,
  ordered: readonly string[],
  searchCql: Record<string, string>
): void {
  const source = layer.getSource();
  if (!source || typeof source.updateParams !== 'function') return;
  source.setImageLoadFunction(geoserverWmsImageLoadFunction);

  const names = ordered.map((t) => String(t ?? '').trim()).filter(Boolean);
  layer.set('layerTableNames', [...names]);

  if (names.length === 0) {
    source.updateParams({
      LAYERS: '',
      STYLES: '',
      CQL_FILTER: undefined,
    });
    return;
  }

  const layersParam = names.map((n) => `${WORKSPACE}:${n}`).join(',');
  const stylesParam = names.join(',');
  const cqlArr = names.map((n) => {
    const opt = resolveUfLayerOption(n);
    const resolved = resolveUfMergedCql(n, searchCql, opt.cqlFilter);
    return resolved ?? 'INCLUDE';
  });
  const allInclude = cqlArr.every((c) => c === 'INCLUDE');
  const next: Record<string, string | undefined> = {
    LAYERS: layersParam,
    STYLES: stylesParam,
    TRANSPARENT: 'true',
    EXCEPTIONS: 'application/vnd.ogc.se_xml',
  };
  if (allInclude) next.CQL_FILTER = undefined;
  else next.CQL_FILTER = cqlArr.join(';');

  const prev = source.getParams() as Record<string, string | undefined>;
  if (
    prev.LAYERS === next.LAYERS &&
    prev.STYLES === next.STYLES &&
    (prev.CQL_FILTER ?? '') === (next.CQL_FILTER ?? '')
  ) {
    return;
  }
  source.updateParams(next);
}

/** 그룹 정의 순서 유지한 채 켠 테이블만 GetMap LAYERS/STYLES/CQL에 반영 */
function syncUfMergedGetMapLayerParams(
  layer: ImageLayer<ImageWMS>,
  group: (typeof UF_MERGED_GETMAP_GROUPS)[number],
  activeTables: readonly string[],
  searchCql: Record<string, string>
): void {
  const activeSet = new Set(
    activeTables.map((t) => String(t ?? '').trim().toLowerCase()).filter(Boolean)
  );
  const ordered = group.tables.filter((t) => activeSet.has(t.toLowerCase()));
  syncUfMultiGetMapParams(layer, ordered, searchCql);
}

function createUfGeomBundleLayer(kind: LayerStackKind): ImageLayer<ImageWMS> {
  const geoServerBase = getGeoServerBase();
  const wmsUrl = `${geoServerBase}/${WORKSPACE}/wms`;
  const layer = new ImageLayer({
    minZoom: 8,
    maxZoom: 30,
    visible: false,
    source: createUfWmsSource(wmsUrl, {
      LAYERS: '',
      STYLES: '',
      TRANSPARENT: 'true',
      EXCEPTIONS: 'application/vnd.ogc.se_xml',
    }),
  });
  layer.set('name', UF_GEOM_BUNDLE_LABEL[kind]);
  layer.set('undergroundFacilityLayer', true);
  layer.set('undergroundFacilityMergedLayer', true);
  layer.set('undergroundFacilityGeomBundle', true);
  layer.set('ufMergedGroupId', ufGeomBundleGroupId(kind));
  layer.set('layerTableNames', [] as string[]);
  markLayerGeomStack(layer, kind);
  return layer;
}

function ensureUfGeomBundleLayer(
  map: OlMap,
  kind: LayerStackKind
): ImageLayer<ImageWMS> {
  const groupId = ufGeomBundleGroupId(kind);
  const existing = findUndergroundFacilityMergedLayer(map, groupId);
  if (existing) return existing;
  const layer = createUfGeomBundleLayer(kind);
  applyIconScaleWmsEnvToLayer(layer, getMapIconScaleIgnore(map));
  map.addLayer(layer);
  applyGeomStackZIndexToLayer(layer, UF_GEOM_TYPES);
  return layer;
}

export function ensureUndergroundFacilityMergedLayer(
  map: OlMap,
  groupId: string
): ImageLayer<ImageWMS> | null {
  const geomKind = ufGeomBundleKindFromId(groupId);
  if (geomKind) return ensureUfGeomBundleLayer(map, geomKind);
  const group = UF_MERGED_GETMAP_GROUPS.find((g) => g.id === groupId);
  if (!group) return null;
  const existing = findUndergroundFacilityMergedLayer(map, groupId);
  if (existing) return existing;
  const layer = createUfMergedGetMapLayer(group);
  applyIconScaleWmsEnvToLayer(layer, getMapIconScaleIgnore(map));
  map.addLayer(layer);
  applyGeomStackZIndexToLayer(layer, UF_GEOM_TYPES);
  return layer;
}

/**
 * 켠 테이블만 ImageWMS 생성. 이미 있으면 재사용.
 * 급수구역 묶음 대상은 한 GetMap 레이어로 생성.
 * 생성 시 맵의 검색 CQL을 소스에 먼저 넣어 첫 GetMap이 한 번만 나가게 한다.
 */
export function ensureUndergroundFacilityTableLayer(
  map: OlMap,
  tableName: string
): ImageLayer<ImageWMS> | null {
  const name = String(tableName ?? '').trim();
  if (!name) return null;
  const mergeGroup = findUfMergedGetMapGroup(name);
  if (mergeGroup) {
    return ensureUndergroundFacilityMergedLayer(map, mergeGroup.id);
  }
  const existing = findUndergroundFacilityTableLayer(map, name);
  if (existing) return existing;
  const opt = resolveUfLayerOption(name);
  const layer = createOneUfTableLayer(opt);
  const searchCql =
    (map.get(UF_MAP_SEARCH_CQL) as Record<string, string> | undefined) ?? {};
  const merged = resolveUfMergedCql(name, searchCql, opt.cqlFilter);
  if (merged) {
    const source = layer.getSource();
    source?.updateParams({ CQL_FILTER: merged });
  }
  applyIconScaleWmsEnvToLayer(layer, getMapIconScaleIgnore(map));
  map.addLayer(layer);
  applyGeomStackZIndexToLayer(layer, UF_GEOM_TYPES);
  return layer;
}

/**
 * @deprecated 맵 초기화에 묶음 레이어를 넣지 않는다. 빈 배열.
 * lazy `ensureUndergroundFacilityTableLayer` 사용.
 */
export function createUndergroundFacilityServiceLayers(): ImageLayer<ImageWMS>[] {
  return [];
}

/** @deprecated */
export function createUndergroundFacilityServiceLayer(): ImageLayer<ImageWMS> {
  return createOneUfTableLayer(resolveUfLayerOption('_unused_uf_placeholder'));
}

/**
 * 테이블당 ImageWMS — 위상분석 배경 등 일괄 복제용.
 * 지도 본 표시는 ensureUndergroundFacilityTableLayer (lazy).
 */
export function createUndergroundFacilityLayers(
  layers: ThematicMapLayerOption[] = UNDERGROUND_FACILITY_LAYERS
): ImageLayer<ImageWMS>[] {
  return layers.map((opt) => createOneUfTableLayer(opt));
}

/**
 * 선택·그룹 ON에 맞춰 면·선·점·심볼 GetMap 한 장씩만 보이게 한다.
 * 테이블을 끄면 그 모양 그림의 목록에서만 빼고, 모양에 남은 테이블이 없으면 숨긴다.
 */
export function applyUndergroundFacilityServiceWms(
  map: OlMap | null | undefined,
  selectedNames: readonly string[],
  groupOn: boolean
): void {
  if (!map) return;

  map.set(UF_MAP_SYNC_SELECTED, [...selectedNames]);
  map.set(UF_MAP_SYNC_GROUP_ON, groupOn);

  // 본 표시는 데이터조회 면·선·점 세 장. 지하시설물 묶음 그림은 다시 받지 않는다.
  for (const layer of findUndergroundFacilityTableLayers(map)) {
    layer.setVisible(false);
  }
}

/**
 * 관망 검색 CQL만 기존 테이블·묶음 레이어에 반영.
 * visible 토글·전체 reapply를 하지 않아 불필요한 GetMap 중복을 막는다.
 */
export function patchUndergroundFacilityLayerSearchCql(
  map: OlMap | null | undefined
): void {
  if (!map) return;
  reapplyStoredServiceLayers(map);
  const searchCql =
    (map.get(UF_MAP_SEARCH_CQL) as Record<string, string> | undefined) ?? {};
  for (const layer of findUndergroundFacilityTableLayers(map)) {
    if (layer.get('undergroundFacilityMergedLayer')) {
      const gid = String(layer.get('ufMergedGroupId') ?? '').trim();
      const names = layer.get('layerTableNames');
      const active = Array.isArray(names)
        ? names.map((n) => String(n ?? '').trim()).filter(Boolean)
        : [];
      const geomKind = ufGeomBundleKindFromId(gid);
      if (geomKind) {
        syncUfMultiGetMapParams(layer, active, searchCql);
        continue;
      }
      const group = UF_MERGED_GETMAP_GROUPS.find((g) => g.id === gid);
      if (!group) continue;
      syncUfMergedGetMapLayerParams(layer, group, active, searchCql);
      continue;
    }
    const name = String(layer.get('layerTableName') ?? '').trim();
    if (!name) continue;
    const merged = resolveUfMergedCql(
      name,
      searchCql,
      String(layer.get('layerCqlFilter') ?? '').trim() || undefined
    );
    applyCqlToUfLayer(layer, merged);
  }
}

/** 속성(ufTempHideTables·검색 CQL)만 바뀐 뒤 마지막 선택 상태로 다시 맞춤 */
export function reapplyUndergroundFacilityServiceWms(
  map: OlMap | null | undefined
): void {
  if (!map) return;
  const selected = map.get(UF_MAP_SYNC_SELECTED);
  const names = Array.isArray(selected)
    ? selected.map((n) => String(n ?? '').trim()).filter(Boolean)
    : [];
  const groupOn = map.get(UF_MAP_SYNC_GROUP_ON) === true;
  applyUndergroundFacilityServiceWms(map, names, groupOn);
  reapplyStoredServiceLayers(map);
}

/** 검색 CQL·임시 숨김 등을 맵에 저장 (테이블 레이어 전체에 일괄 적용은 reapply) */
export function setUndergroundFacilityServiceShared(
  map: OlMap | null | undefined,
  key: string,
  value: unknown
): void {
  if (!map) return;
  map.set(key, value);
}

export function unsetUndergroundFacilityServiceShared(
  map: OlMap | null | undefined,
  key: string
): void {
  if (!map) return;
  map.unset(key);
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
  reapplyStoredServiceLayers(map, { refresh: true });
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

    const selected: string[] = [];
    if (groupOn && catalogReady && availableTableNames) {
      for (const name of availableTableNames) {
        if (suppressDrawTableNames?.has(name)) continue;
        if (!showAll && !(visibleTableNames?.has(name) ?? false)) continue;
        selected.push(name);
      }
    }
    applyUndergroundFacilityServiceWms(map, selected, groupOn);
  }, [
    map,
    mapReady,
    activeControls,
    visibleTableNames,
    availableTableNames,
    suppressDrawTableNames,
  ]);
}
