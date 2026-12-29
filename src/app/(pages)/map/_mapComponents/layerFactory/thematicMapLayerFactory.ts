import { useEffect } from 'react';
import ImageLayer from 'ol/layer/Image';
import ImageWMS from 'ol/source/ImageWMS';
import type { Map as OlMap } from 'ol';
import tables from '@/config/defineLayer/tables.json';
import { WORKSPACE } from './serviceLayerFactory';
import { getGeoServerBase } from '@/lib/geoserverUrl';
import { geoserverWmsImageLoadFunction } from '@/lib/geoserverWmsImageLoad';
import {
  GEOM_STACK_LABEL_ZINDEX,
  LAYER_GEOM_STACK_SKIP_KEY,
  markLayerGeomStack,
} from '@/lib/mapLayerGeometryOrder';
import { paintWmsGeomAndLabelLayers } from '@/lib/wmsGeomLabelPaint';

type DefineTableRow = {
  define_table_name?: string;
  define_table_kor_name?: string;
  define_table_group?: string;
  define_table_schema?: string;
  define_table_parents_layer?: string;
  define_table_div_query?: string;
};

export type ThematicMapLayerOption = {
  tableName: string;
  layerName: string;
  /** 분할 시 부모 물리 테이블 (WMS native) */
  parentTableName?: string;
  /** DB 분할 조건 → WMS CQL_FILTER */
  cqlFilter?: string;
  /** 목록 범례 고정 색 (CSS fill). 없으면 회색 */
  legendColor?: string;
  /** define_table_idx — 목록 정렬용 (없으면 이름순 뒤로) */
  tableIdx?: number;
  /** UI 전용 — 부모 폴더(범례·WMS 대상 아님) */
  isParentFolder?: boolean;
  /** isParentFolder일 때 하위 선택 레이어 */
  children?: ThematicMapLayerOption[];
  minZoom: number;
  maxZoom: number;
};

export type ThematicMapLayerGroup = {
  id: string;
  title: string;
  layers: ThematicMapLayerOption[];
};

/** 그룹 트리에서 선택·WMS 대상 리프만 */
export function flattenThematicLeafLayers(
  layers: readonly ThematicMapLayerOption[]
): ThematicMapLayerOption[] {
  const out: ThematicMapLayerOption[] = [];
  for (const opt of layers) {
    if (opt.isParentFolder) {
      if (Array.isArray(opt.children)) out.push(...opt.children);
      continue;
    }
    out.push(opt);
  }
  return out;
}

export function thematicLeafTableNames(
  layers: readonly ThematicMapLayerOption[]
): string[] {
  return flattenThematicLeafLayers(layers).map((l) => l.tableName);
}

/** 가용 테이블만 남기며 부모 폴더는 자식이 있을 때만 유지 */
export function filterThematicTreeByAvailable(
  layers: readonly ThematicMapLayerOption[],
  available: ReadonlySet<string>
): ThematicMapLayerOption[] {
  const out: ThematicMapLayerOption[] = [];
  for (const opt of layers) {
    if (opt.isParentFolder) {
      const children = (opt.children ?? []).filter((c) => available.has(c.tableName));
      if (children.length === 0) continue;
      out.push({ ...opt, children });
      continue;
    }
    if (available.has(opt.tableName)) out.push(opt);
  }
  return out;
}

type ParentFolderMeta = {
  tableName: string;
  layerName: string;
  tableIdx?: number;
};

/**
 * 리프를 부모 폴더 아래로 묶음. 같은 그룹 부모 메타가 없거나 자식 0이면 2뎁스 단독.
 */
export function nestThematicLayersByParent(
  leaves: readonly ThematicMapLayerOption[],
  parentMetaByLower: ReadonlyMap<string, ParentFolderMeta>,
  compareLeaf: (a: ThematicMapLayerOption, b: ThematicMapLayerOption) => number,
  compareTop: (a: ThematicMapLayerOption, b: ThematicMapLayerOption) => number
): ThematicMapLayerOption[] {
  const byParent = new Map<string, ThematicMapLayerOption[]>();
  const standalone: ThematicMapLayerOption[] = [];

  for (const leaf of leaves) {
    const parentKey = String(leaf.parentTableName ?? '')
      .trim()
      .toLowerCase();
    if (parentKey && parentMetaByLower.has(parentKey)) {
      const list = byParent.get(parentKey) ?? [];
      list.push(leaf);
      byParent.set(parentKey, list);
      continue;
    }
    standalone.push(leaf);
  }

  const folders: ThematicMapLayerOption[] = [];
  for (const [key, children] of byParent) {
    if (children.length === 0) continue;
    const meta = parentMetaByLower.get(key);
    if (!meta) {
      standalone.push(...children);
      continue;
    }
    folders.push({
      tableName: meta.tableName,
      layerName: meta.layerName,
      tableIdx: meta.tableIdx,
      isParentFolder: true,
      children: [...children].sort(compareLeaf),
      minZoom: 8,
      maxZoom: 30,
    });
  }

  return [...folders, ...standalone].sort(compareTop);
}

/**
 * 지도 «주제도»에 노출할 define_table_group.
 * public_layer 중 지목·소유·행정경계 등 전용 컨트롤이 있는 그룹은 제외.
 * «주제도»로 시작하는 그룹은 추후 추가분도 자동 포함.
 */
const THEMATIC_MAP_GROUP_ALLOW = new Set([
  '도시계획시설',
  '용도구역',
  '용도지구',
  '용도지역',
  '주제도(기타)',
  '지구단위계획구역',
  '행정제한/특별고시',
]);

function isThematicMapGroup(group: string): boolean {
  if (!group) return false;
  if (THEMATIC_MAP_GROUP_ALLOW.has(group)) return true;
  return group.startsWith('주제도');
}

/** 패널에 표시할 그룹 순서 */
const THEMATIC_MAP_GROUP_ORDER = [
  '용도지역',
  '용도지구',
  '용도구역',
  '도시계획시설',
  '지구단위계획구역',
  '행정제한/특별고시',
  '주제도(기타)',
];

function groupSortKey(title: string): number {
  const i = THEMATIC_MAP_GROUP_ORDER.indexOf(title);
  return i >= 0 ? i : THEMATIC_MAP_GROUP_ORDER.length;
}

function hasPublicTable(existing: Set<string>, name: string): boolean {
  return existing.has(name.trim().toLowerCase());
}

function compareThematicLayerName(
  a: ThematicMapLayerOption,
  b: ThematicMapLayerOption
): number {
  return a.layerName.localeCompare(b.layerName, 'ko');
}

/**
 * tables.json public_layer 중 주제도 대상 그룹을 묶어 패널·WMS 목록 생성.
 * - 부모는 UI 폴더로만 노출(선택·WMS는 자식·단독 리프).
 * - `existingPublicTables`가 있으면: 분할은 부모 테이블 존재 시에만, 비분할은 자기 테이블 존재 시에만.
 * - `layersWithData`가 있으면: 해당 define 테이블명만 남김(분할 조건에 실제 행이 있는 자식).
 * - 둘 다 없으면: 정의 기준 전체 후보.
 */
export function buildThematicMapLayerGroups(
  existingPublicTables?: Set<string> | null,
  layersWithData?: Set<string> | null,
  legendColors?: Record<string, string> | null
): ThematicMapLayerGroup[] {
  const rows = tables as DefineTableRow[];

  /** 다른 레이어의 parents_layer로 쓰이는 원본 테이블명 */
  const parentNames = new Set<string>();
  for (const t of rows) {
    const parent = String(t.define_table_parents_layer ?? '').trim();
    if (parent) parentNames.add(parent.toLowerCase());
  }

  const dataNamesLower =
    layersWithData != null
      ? new Set([...layersWithData].map((n) => n.trim().toLowerCase()).filter(Boolean))
      : null;

  /** 그룹 → 부모 폴더 메타 (같은 그룹 define 행) */
  const parentMetaByGroup = new Map<string, Map<string, ParentFolderMeta>>();
  const byGroupLeaves = new Map<string, ThematicMapLayerOption[]>();

  for (const t of rows) {
    const schema = String(t.define_table_schema ?? '').trim();
    if (schema && schema !== 'public_layer') continue;

    const group = String(t.define_table_group ?? '').trim();
    if (!isThematicMapGroup(group)) continue;

    const tableName = String(t.define_table_name ?? '').trim();
    if (!tableName) continue;

    const layerName = String(t.define_table_kor_name ?? tableName).trim();
    const parentTableName = String(t.define_table_parents_layer ?? '').trim() || undefined;
    const cqlFilter = String(t.define_table_div_query ?? '').trim() || undefined;
    const tableKey = tableName.toLowerCase();

    if (parentNames.has(tableKey)) {
      const metaMap = parentMetaByGroup.get(group) ?? new Map();
      metaMap.set(tableKey, { tableName, layerName });
      parentMetaByGroup.set(group, metaMap);
      continue;
    }

    // 연속주제 원본 표기(자식 정의가 아직 없어도) 제외
    if (!parentTableName && layerName.startsWith('(연속주제)')) continue;

    // 시스템별: DB public_layer에 부모(또는 자기) 테이블이 있을 때만 노출
    if (existingPublicTables) {
      if (parentTableName) {
        if (!hasPublicTable(existingPublicTables, parentTableName)) continue;
      } else if (!hasPublicTable(existingPublicTables, tableName)) {
        continue;
      }
    }

    // 분할 조건(또는 비분할 테이블)에 실제 데이터가 있는 항목만
    if (dataNamesLower && !dataNamesLower.has(tableKey)) continue;

    const list = byGroupLeaves.get(group) ?? [];
    const legendColor = legendColors?.[tableKey];
    list.push({
      tableName,
      layerName,
      parentTableName,
      cqlFilter,
      ...(legendColor ? { legendColor } : {}),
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
        compareThematicLayerName,
        compareThematicLayerName
      ),
    }))
    .filter((g) => g.layers.length > 0);
}

/** 정의 기준 전체 후보(DB 필터 없음) — flat은 리프만 */
export const THEMATIC_MAP_LAYER_GROUPS: ThematicMapLayerGroup[] = buildThematicMapLayerGroups();

export const THEMATIC_MAP_LAYERS: ThematicMapLayerOption[] = THEMATIC_MAP_LAYER_GROUPS.flatMap(
  (g) => flattenThematicLeafLayers(g.layers)
);

const THEMATIC_OPTION_BY_TABLE = new Map(
  THEMATIC_MAP_LAYERS.map((opt) => [opt.tableName.toLowerCase(), opt] as const)
);

function createThematicMergedGroupLayer(group: ThematicMapLayerGroup): ImageLayer<ImageWMS> {
  const geoServerBase = getGeoServerBase();
  const wmsUrl = `${geoServerBase}/${WORKSPACE}/wms`;
  const leaves = flattenThematicLeafLayers(group.layers);
  const minZoom = leaves.reduce((m, l) => Math.min(m, l.minZoom), 8);
  const maxZoom = leaves.reduce((m, l) => Math.max(m, l.maxZoom), 30);
  const layer = new ImageLayer({
    minZoom,
    maxZoom,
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
  layer.set('name', `주제도·${group.title}`);
  layer.set('thematicMapLayer', true);
  layer.set('thematicMergedLayer', true);
  layer.set('thematicMergedGroupId', group.id);
  layer.set('layerTableNames', [] as string[]);
  // 묶음은 layerTableName이 없어 자동 분류되지 않으므로 직접 지정
  markLayerGeomStack(layer, 'POLYGON');
  return layer;
}

function createThematicMergedGroupLabelLayer(group: ThematicMapLayerGroup): ImageLayer<ImageWMS> {
  const layer = createThematicMergedGroupLayer(group);
  layer.set('name', `주제도·${group.title} 라벨`);
  layer.set('thematicMergedLayer', false);
  layer.set('thematicMergedLabelLayer', true);
  layer.set(LAYER_GEOM_STACK_SKIP_KEY, true);
  layer.setZIndex(GEOM_STACK_LABEL_ZINDEX + 2);
  return layer;
}

function findThematicMergedLabelLayer(
  map: OlMap,
  groupId: string,
): ImageLayer<ImageWMS> | null {
  for (const l of map.getLayers().getArray()) {
    if (!l.get('thematicMergedLabelLayer')) continue;
    if (String(l.get('thematicMergedGroupId') ?? '').trim() === groupId) {
      return l as ImageLayer<ImageWMS>;
    }
  }
  return null;
}

/** 그룹 목록 순서 유지한 채 켠 테이블만 도형 장·라벨 장에 반영 */
export async function syncThematicMergedLayerParams(
  layer: ImageLayer<ImageWMS>,
  group: ThematicMapLayerGroup,
  activeTables: readonly string[],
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
  const ordered = thematicLeafTableNames(group.layers).filter((t) =>
    activeSet.has(t.toLowerCase())
  );
  layer.set('layerTableNames', [...ordered]);
  labelLayer?.set('layerTableNames', [...ordered]);

  const cqlArr = ordered.map((n) => {
    const opt = THEMATIC_OPTION_BY_TABLE.get(n.toLowerCase());
    const cql = String(opt?.cqlFilter ?? '').trim();
    return cql && cql !== 'INCLUDE' ? cql : 'INCLUDE';
  });

  await paintWmsGeomAndLabelLayers({
    geomLayer: layer,
    labelLayer: labelLayer ?? null,
    layers: ordered,
    styles: ordered,
    workspace: WORKSPACE,
    cqlArr,
    isStale,
  });
}

/**
 * 주제도 — 동일 그룹내 라벨 겹침 회피를 위해 그룹 당 getMap에 여러 Layer 등록함.
 * 켠 테이블만 LAYERS로 모은다. (maxDisplacement는 GetMap 단위 → 개별 호출이면 그룹 내 교차 회피 불가)
 */
export function createThematicMapLayers(
  groups: ThematicMapLayerGroup[] = THEMATIC_MAP_LAYER_GROUPS
): ImageLayer<ImageWMS>[] {
  return groups.flatMap((g) => [
    createThematicMergedGroupLayer(g),
    createThematicMergedGroupLabelLayer(g),
  ]);
}

export function useThematicMapLayerSync(
  map: OlMap | null,
  mapReady: boolean,
  activeControls: string[],
  /** null = 전체 표시, 빈 Set = 전체 숨김, 비어 있지 않은 Set = 선택된 것만 */
  visibleTableNames?: Set<string> | null,
  /**
   * DB 기준 가용 자식 테이블명. null/undefined = 아직 미조회(전부 끔).
   * Set이면 그 안의 레이어만 켤 수 있음.
   */
  availableTableNames?: Set<string> | null
) {
  useEffect(() => {
    if (!mapReady || !map) return;
    let seq = 0;
    const my = ++seq;
    const groupOn = activeControls.includes('thematic-map');
    const catalogReady = availableTableNames != null;
    const showAll = visibleTableNames == null;

    const groupsById = new Map(THEMATIC_MAP_LAYER_GROUPS.map((g) => [g.id, g] as const));

    map.getLayers().getArray().forEach((l) => {
      if (!l.get('thematicMergedLayer')) return;
      const gid = String(l.get('thematicMergedGroupId') ?? '').trim();
      const group = groupsById.get(gid);
      const labelLayer = findThematicMergedLabelLayer(map, gid);
      if (!group) {
        l.setVisible(false);
        labelLayer?.setVisible(false);
        return;
      }

      const active: string[] = [];
      for (const opt of group.layers) {
        const inCatalog =
          catalogReady && availableTableNames!.has(opt.tableName);
        const selected =
          showAll || (visibleTableNames?.has(opt.tableName) ?? false);
        if (groupOn && inCatalog && selected) active.push(opt.tableName);
      }

      void syncThematicMergedLayerParams(
        l as ImageLayer<ImageWMS>,
        group,
        active,
        labelLayer,
        () => my !== seq,
      );
    });
    return () => {
      seq += 1;
    };
  }, [map, mapReady, activeControls, visibleTableNames, availableTableNames]);
}
