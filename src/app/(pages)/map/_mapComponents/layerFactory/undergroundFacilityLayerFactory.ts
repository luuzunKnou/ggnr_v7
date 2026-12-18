/**
 * 지하시설물 — 레이어관리 그룹(상수·하수 등)과 동일한 define_table_group 기준.
 * schema: layer
 *
 * 동일 그룹내 라벨 겹침 회피를 위해 그룹 당 getMap에 여러 Layer 등록함.
 * (maxDisplacement는 GetMap 단위로만 동작 → 테이블별 개별 GetMap이면 그룹 내 교차 회피 불가)
 *
 * 스타일(VendorOption) 주의 — 배수지·정수장 등 일부 SLD는 예전 관망조회 라벨 작업 때
 * conflictResolution=false 로 «겹쳐도 무조건 표시»였다. false면 maxDisplacement가 있어도
 * 레이어 간 라벨을 밀어내지 않으므로, 그룹 GetMap 겹침 회피를 쓰려면 true + maxDisplacement
 * 가 필요하다(자리 없으면 라벨이 빠질 수 있음). 2026-12 조회 라벨 겹침 대응으로 true·100 맞춤.
 *
 * 켠 테이블만 LAYERS에 넣고, 관망 검색 CQL은 테이블별 CQL_FILTER(; 구분)로 유지.
 * - 끄기 = setVisible(false) (소스 유지·재요청 최소화)
 * - 관망 suppress·검색 패치는 apply / patchUndergroundFacilityLayerSearchCql 경로
 */
import { useEffect } from 'react';
import ImageLayer from 'ol/layer/Image';
import ImageWMS from 'ol/source/ImageWMS';
import type { Map as OlMap } from 'ol';
import tables from '@/config/defineLayer/tables.json';
import {
  applyGeomStackZIndexToLayer,
  markLayerGeomStack,
  mergeDefineLayerShpTypesIntoGeometryMap,
  wmsLayerSortRank,
  wmsLayerStackKind,
  type LayerDbGeometryKind,
  type LayerStackKind,
} from '@/lib/mapLayerGeometryOrder';
import { WORKSPACE } from './serviceLayerFactory';
import type {
  ThematicMapLayerGroup,
  ThematicMapLayerOption,
} from './thematicMapLayerFactory';
import {
  flattenThematicLeafLayers,
  nestThematicLayersByParent,
} from './thematicMapLayerFactory';
import { getGeoServerBase } from '@/lib/geoserverUrl';
import { geoserverWmsImageLoadFunction } from '@/lib/geoserverWmsImageLoad';
import { applyIconScaleWmsEnvToLayer, getMapIconScaleIgnore } from './iconScaleWmsEnv';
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

export type UfMergedGetMapGroup = {
  id: string;
  name: string;
  tables: readonly string[];
};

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
 * 부모는 UI 폴더, 선택·WMS는 자식·단독 리프. 선택적 DB·데이터 필터.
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
    .map(([title, leaves]) => ({
      id: title,
      title,
      layers: nestThematicLayersByParent(
        leaves,
        parentMetaByGroup.get(title) ?? new Map(),
        compareUndergroundLayers,
        compareUndergroundLayers
      ),
    }))
    .filter((g) => g.layers.length > 0);
}

export const UNDERGROUND_FACILITY_LAYER_GROUPS: ThematicMapLayerGroup[] =
  buildUndergroundFacilityLayerGroups();

export const UNDERGROUND_FACILITY_LAYERS: ThematicMapLayerOption[] =
  UNDERGROUND_FACILITY_LAYER_GROUPS.flatMap((g) => flattenThematicLeafLayers(g.layers));

/**
 * 동일 그룹내 라벨 겹침 회피를 위해 그룹 당 getMap에 여러 Layer 등록함.
 * 켠 테이블만 LAYERS/STYLES에 넣고, 검색·div CQL은 테이블별 `;` 결합.
 */
export const UF_MERGED_GETMAP_GROUPS: readonly UfMergedGetMapGroup[] =
  UNDERGROUND_FACILITY_LAYER_GROUPS.map((g) => ({
    id: g.id,
    name: g.title,
    tables: flattenThematicLeafLayers(g.layers).map((l) => l.tableName),
  }));

const UF_MERGED_TABLE_TO_GROUP = (() => {
  const m = new Map<string, UfMergedGetMapGroup>();
  for (const g of UF_MERGED_GETMAP_GROUPS) {
    for (const t of g.tables) m.set(t.toLowerCase(), g);
  }
  return m;
})();

export function findUfMergedGetMapGroup(
  tableName: string
): UfMergedGetMapGroup | undefined {
  return UF_MERGED_TABLE_TO_GROUP.get(String(tableName ?? '').trim().toLowerCase());
}

export function isUfMergedGetMapTable(tableName: string): boolean {
  return findUfMergedGetMapGroup(tableName) != null;
}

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
  // 같은 함수를 다시 넣어도 OL이 changed()를 내보내 같은 URL을 다시 받는다. 다를 때만 설정
  if (source.getImageLoadFunction() !== geoserverWmsImageLoadFunction) {
    source.setImageLoadFunction(geoserverWmsImageLoadFunction);
  }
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
    source: new ImageWMS({
      url: wmsUrl,
      params,
      serverType: 'geoserver',
      ratio: 1.5,
      // 긴 CQL(관망 검색·행정경계) POST 전송용. 건물·도로와 달리 필터 URL이 길어질 수 있음
      imageLoadFunction: geoserverWmsImageLoadFunction,
    }),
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

/** 그룹 활성 테이블 중 가장 위 쌓기 종류(면→선→점) — 묶음 이미지 z-index */
function ufMergedStackKindForTables(tables: readonly string[]): LayerStackKind {
  let best: LayerStackKind = 'POLYGON';
  let bestRank = -1;
  for (const t of tables) {
    const kind = (ufServiceWmsGeomBucket(t) ?? 'LINE') as LayerStackKind;
    const rank = wmsLayerSortRank(kind);
    if (rank > bestRank) {
      bestRank = rank;
      best = kind;
    }
  }
  return best;
}

/** GetMap 내부 그리기: 면→선→점, 동일 기하면 그룹 정의 순 */
function orderUfMergedTablesForPaint(
  group: UfMergedGetMapGroup,
  activeSet: Set<string>
): string[] {
  const index = new Map(group.tables.map((t, i) => [t.toLowerCase(), i]));
  return group.tables
    .filter((t) => activeSet.has(t.toLowerCase()))
    .slice()
    .sort((a, b) => {
      const ra = wmsLayerSortRank(ufServiceWmsGeomBucket(a));
      const rb = wmsLayerSortRank(ufServiceWmsGeomBucket(b));
      if (ra !== rb) return ra - rb;
      return (index.get(a.toLowerCase()) ?? 0) - (index.get(b.toLowerCase()) ?? 0);
    });
}

function createUfMergedGetMapLayer(group: UfMergedGetMapGroup): ImageLayer<ImageWMS> {
  const geoServerBase = getGeoServerBase();
  const wmsUrl = `${geoServerBase}/${WORKSPACE}/wms`;
  const layer = new ImageLayer({
    minZoom: 8,
    maxZoom: 30,
    visible: false,
    source: new ImageWMS({
      url: wmsUrl,
      params: {
        LAYERS: '',
        STYLES: '',
        TRANSPARENT: 'true',
        EXCEPTIONS: 'application/vnd.ogc.se_xml',
      },
      serverType: 'geoserver',
      ratio: 1.5,
      imageLoadFunction: geoserverWmsImageLoadFunction,
    }),
  });
  layer.set('name', `${group.name}(묶음)`);
  layer.set('undergroundFacilityLayer', true);
  layer.set('undergroundFacilityMergedLayer', true);
  layer.set('ufMergedGroupId', group.id);
  layer.set('layerTableNames', [] as string[]);
  markLayerGeomStack(layer, ufMergedStackKindForTables(group.tables));
  return layer;
}

/** 켠 테이블만 GetMap LAYERS/STYLES/CQL에 반영 (관망 검색 CQL 테이블별 유지) */
function syncUfMergedGetMapLayerParams(
  layer: ImageLayer<ImageWMS>,
  group: UfMergedGetMapGroup,
  activeTables: readonly string[],
  searchCql: Record<string, string>
): void {
  const source = layer.getSource();
  if (!source || typeof source.updateParams !== 'function') return;
  // 같은 함수를 다시 넣어도 OL이 changed()를 내보내 같은 URL을 다시 받는다. 다를 때만 설정
  if (source.getImageLoadFunction() !== geoserverWmsImageLoadFunction) {
    source.setImageLoadFunction(geoserverWmsImageLoadFunction);
  }

  const activeSet = new Set(
    activeTables.map((t) => String(t ?? '').trim().toLowerCase()).filter(Boolean)
  );
  const ordered = orderUfMergedTablesForPaint(group, activeSet);
  layer.set('layerTableNames', [...ordered]);
  markLayerGeomStack(layer, ufMergedStackKindForTables(ordered));

  if (ordered.length === 0) {
    source.updateParams({
      LAYERS: '',
      STYLES: '',
      CQL_FILTER: undefined,
    });
    return;
  }

  const layersParam = ordered.map((n) => `${WORKSPACE}:${n}`).join(',');
  const stylesParam = ordered.join(',');
  const cqlArr = ordered.map((n) => {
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

export function ensureUndergroundFacilityMergedLayer(
  map: OlMap,
  groupId: string
): ImageLayer<ImageWMS> | null {
  const group = UF_MERGED_GETMAP_GROUPS.find((g) => g.id === groupId);
  if (!group) return null;
  const existing = findUndergroundFacilityMergedLayer(map, groupId);
  if (existing) return existing;
  const layer = createUfMergedGetMapLayer(group);
  // 축척 무시 ENV를 추가 전에 넣어, 추가 후 ENV 변경으로 재요청이 나가지 않게 한다
  applyIconScaleWmsEnvToLayer(layer, getMapIconScaleIgnore(map));
  map.addLayer(layer);
  applyGeomStackZIndexToLayer(layer, UF_GEOM_TYPES);
  return layer;
}

/**
 * 켠 테이블 → 소속 그룹 묶음 GetMap 레이어(없으면 생성).
 * 생성·동기화 시 맵의 검색 CQL을 먼저 넣어 첫 GetMap이 한 번만 나가게 한다.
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
  // 카탈로그 밖 테이블만 개별 ImageWMS (위상·임시 등)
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
  // 축척 무시 ENV를 추가 전에 넣어, 추가 후 ENV 변경으로 재요청이 나가지 않게 한다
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
 * 선택·그룹 ON에 맞춰 그룹 묶음 GetMap visible / LAYERS / CQL 맞춤.
 * 끄기 = setVisible(false) (소스 유지). 켜기 = lazy 생성 후 visible true.
 * 관망 suppress는 selectedNames에서 빠진 채 들어오고, 검색 CQL은 map 공유키 사용.
 */
export function applyUndergroundFacilityServiceWms(
  map: OlMap | null | undefined,
  selectedNames: readonly string[],
  groupOn: boolean
): void {
  if (!map) return;

  map.set(UF_MAP_SYNC_SELECTED, [...selectedNames]);
  map.set(UF_MAP_SYNC_GROUP_ON, groupOn);

  const hideRaw = map.get(UF_MAP_TEMP_HIDE);
  const hide = new Set(
    (Array.isArray(hideRaw) ? hideRaw : [])
      .map((n) => String(n ?? '').trim())
      .filter(Boolean)
  );
  const searchCql =
    (map.get(UF_MAP_SEARCH_CQL) as Record<string, string> | undefined) ?? {};

  const wanted = new Set<string>();
  if (groupOn) {
    for (const raw of selectedNames) {
      const n = String(raw ?? '').trim();
      if (!n || hide.has(n)) continue;
      wanted.add(n);
    }
  }

  const wantedLower = new Set([...wanted].map((n) => n.toLowerCase()));
  const activeByMergeGroup = new Map<string, string[]>();
  const standaloneWanted: string[] = [];
  for (const name of wanted) {
    const g = findUfMergedGetMapGroup(name);
    if (!g) {
      standaloneWanted.push(name);
      continue;
    }
    const list = activeByMergeGroup.get(g.id) ?? [];
    list.push(name);
    activeByMergeGroup.set(g.id, list);
  }

  for (const layer of findUndergroundFacilityTableLayers(map)) {
    if (layer.get('undergroundFacilityMergedLayer')) {
      const gid = String(layer.get('ufMergedGroupId') ?? '').trim();
      if (!activeByMergeGroup.has(gid)) layer.setVisible(false);
      continue;
    }
    const t = String(layer.get('layerTableName') ?? '').trim();
    // 묶음 대상은 개별 ImageWMS로 그리지 않음(이전 lazy 잔여분 숨김)
    if (isUfMergedGetMapTable(t) || !wantedLower.has(t.toLowerCase())) {
      layer.setVisible(false);
    }
  }

  for (const group of UF_MERGED_GETMAP_GROUPS) {
    const active = activeByMergeGroup.get(group.id) ?? [];
    if (active.length === 0) {
      const existing = findUndergroundFacilityMergedLayer(map, group.id);
      if (existing) existing.setVisible(false);
      continue;
    }
    const layer = ensureUndergroundFacilityMergedLayer(map, group.id);
    if (!layer) continue;
    syncUfMergedGetMapLayerParams(layer, group, active, searchCql);
    layer.setVisible(true);
  }

  // 카탈로그 밖·미매핑 테이블만 개별 유지
  for (const name of standaloneWanted) {
    const layer = ensureUndergroundFacilityTableLayer(map, name);
    if (!layer || layer.get('undergroundFacilityMergedLayer')) continue;
    const merged = resolveUfMergedCql(
      name,
      searchCql,
      String(layer.get('layerCqlFilter') ?? '').trim() || undefined
    );
    applyCqlToUfLayer(layer, merged);
    layer.setVisible(true);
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
  const searchCql =
    (map.get(UF_MAP_SEARCH_CQL) as Record<string, string> | undefined) ?? {};
  for (const layer of findUndergroundFacilityTableLayers(map)) {
    if (layer.get('undergroundFacilityMergedLayer')) {
      const gid = String(layer.get('ufMergedGroupId') ?? '').trim();
      const group = UF_MERGED_GETMAP_GROUPS.find((g) => g.id === gid);
      if (!group) continue;
      const names = layer.get('layerTableNames');
      const active = Array.isArray(names)
        ? names.map((n) => String(n ?? '').trim()).filter(Boolean)
        : [];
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
