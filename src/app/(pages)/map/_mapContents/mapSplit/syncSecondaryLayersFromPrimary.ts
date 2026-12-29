import type OlMap from 'ol/Map';
import type BaseLayer from 'ol/layer/Base';
import type Layer from 'ol/layer/Layer';
import type Source from 'ol/source/Source';
import {
  ensureUndergroundFacilityMergedLayer,
  ensureUndergroundFacilityTableLayer,
} from '../../_mapComponents/layerFactory/undergroundFacilityLayerFactory';
import {
  syncDynamicLayerMirrors,
  type DynamicMirrorRegistry,
  MAP_SPLIT_MIRROR_TWIN,
} from './mirrorPrimaryDynamicLayers';

type ParamsSource = Source & {
  getParams?: () => Record<string, unknown>;
  updateParams?: (params: Record<string, unknown>) => void;
};

function propString(layer: BaseLayer, key: string): string | undefined {
  const v = layer.get(key);
  return typeof v === 'string' && v.length > 0 ? v : undefined;
}

/** define_table_name 우선, 급수구역·지적도·주제도 묶음 GetMap, 없으면 한글 name */
function layerMatchKey(layer: BaseLayer): string | undefined {
  if (layer.get('undergroundFacilityMergedLayer')) {
    const gid = propString(layer, 'ufMergedGroupId');
    if (gid) return `ufMerged:${gid}`;
  }
  if (layer.get('cadastralMergedLayer')) {
    return 'cadastralMerged';
  }
  if (layer.get('cadastralMergedLabelLayer')) {
    return 'cadastralMergedLabel';
  }
  if (layer.get('thematicMergedLayer')) {
    const gid = propString(layer, 'thematicMergedGroupId');
    if (gid) return `thematicMerged:${gid}`;
  }
  if (layer.get('thematicMergedLabelLayer')) {
    const gid = propString(layer, 'thematicMergedGroupId');
    if (gid) return `thematicMergedLabel:${gid}`;
  }
  const table = propString(layer, 'layerTableName');
  if (table) return `table:${table}`;
  const name = propString(layer, 'name');
  if (name && name !== 'background') return `name:${name}`;
  return undefined;
}

function wmsParamText(value: unknown): string {
  return value == null ? '' : String(value);
}

function sameWmsParams(
  current: Record<string, unknown>,
  next: Record<string, unknown>,
): boolean {
  const keys = new Set([...Object.keys(current), ...Object.keys(next)]);
  for (const key of keys) {
    if (wmsParamText(current[key]) !== wmsParamText(next[key])) return false;
  }
  return true;
}

function copySourceParams(from: BaseLayer, to: BaseLayer): void {
  const pAsLayer = from as Layer<Source>;
  const sAsLayer = to as Layer<Source>;
  const pSource = pAsLayer.getSource?.() as ParamsSource | null;
  const sSource = sAsLayer.getSource?.() as ParamsSource | null;
  if (
    pSource &&
    sSource &&
    typeof pSource.getParams === 'function' &&
    typeof sSource.updateParams === 'function'
  ) {
    const next = { ...pSource.getParams() };
    const current =
      typeof sSource.getParams === 'function' ? sSource.getParams() : {};
    // 값이 같아도 updateParams는 그림을 버리고 GetMap을 다시 보낸다.
    if (sameWmsParams(current, next)) return;
    sSource.updateParams(next);
  }
}

function copyVisibility(from: BaseLayer, to: BaseLayer): void {
  to.setVisible(from.getVisible());
  to.setOpacity(from.getOpacity());
}

/**
 * 주 맵의 비-배경 레이어 visible·opacity·WMS params를 보조 맵에 맞춤.
 * factory 공통 레이어 + 좌측 전용 동적 레이어(미러) 모두 처리.
 * 지하시설물 lazy 테이블 레이어는 보조맵에 없으면 생성 후 맞춤.
 * 매칭 키: layerTableName(define_table_name) → name.
 */
export function syncSecondaryLayersFromPrimary(
  primary: OlMap,
  secondary: OlMap,
  mirrorRegistry?: DynamicMirrorRegistry
): void {
  const secondaryByKey = new globalThis.Map<string, BaseLayer>();
  const secondaryServiceByGeom = new globalThis.Map<string, BaseLayer>();
  for (const layer of secondary.getLayers().getArray()) {
    if (layer.get(MAP_SPLIT_MIRROR_TWIN)) continue;
    if (layer.get('serviceLayer')) {
      secondaryServiceByGeom.set(String(layer.get('serviceLayerGeom') ?? 'POLYGON'), layer);
      continue;
    }
    const key = layerMatchKey(layer);
    if (!key) continue;
    secondaryByKey.set(key, layer);
  }

  for (const pLayer of primary.getLayers().getArray()) {
    if (pLayer.get('serviceLayer')) {
      const secondaryService = secondaryServiceByGeom.get(
        String(pLayer.get('serviceLayerGeom') ?? 'POLYGON'),
      );
      if (secondaryService) {
        copyVisibility(pLayer, secondaryService);
        copySourceParams(pLayer, secondaryService);
      }
      continue;
    }

    // 지하시설물 lazy — 보조맵에 없으면 같은 테이블·묶음 레이어 생성
    if (
      pLayer.get('undergroundFacilityLayer') &&
      !pLayer.get('undergroundFacilityServiceLayer') &&
      !pLayer.get('wtlTopologyUfClone')
    ) {
      if (pLayer.get('undergroundFacilityMergedLayer')) {
        const gid = propString(pLayer, 'ufMergedGroupId');
        if (!gid) continue;
        const key = `ufMerged:${gid}`;
        let sLayer = secondaryByKey.get(key);
        if (!sLayer) {
          const created = ensureUndergroundFacilityMergedLayer(secondary, gid);
          if (created) {
            sLayer = created;
            secondaryByKey.set(key, created);
          }
        }
        if (!sLayer) continue;
        copyVisibility(pLayer, sLayer);
        copySourceParams(pLayer, sLayer);
        const names = pLayer.get('layerTableNames');
        if (Array.isArray(names)) sLayer.set('layerTableNames', [...names]);
        continue;
      }
      const table = propString(pLayer, 'layerTableName');
      if (!table) continue;
      const key = `table:${table}`;
      let sLayer = secondaryByKey.get(key);
      if (!sLayer) {
        const created = ensureUndergroundFacilityTableLayer(secondary, table);
        if (created) {
          sLayer = created;
          secondaryByKey.set(key, created);
        }
      }
      if (!sLayer) continue;
      copyVisibility(pLayer, sLayer);
      copySourceParams(pLayer, sLayer);
      continue;
    }

    if (pLayer.get('cadastralMergedLayer')) {
      const key = 'cadastralMerged';
      const sLayer = secondaryByKey.get(key);
      if (!sLayer) continue;
      copyVisibility(pLayer, sLayer);
      copySourceParams(pLayer, sLayer);
      const names = pLayer.get('layerTableNames');
      if (Array.isArray(names)) sLayer.set('layerTableNames', [...names]);
      continue;
    }

    if (pLayer.get('thematicMergedLayer')) {
      const gid = propString(pLayer, 'thematicMergedGroupId');
      if (!gid) continue;
      const key = `thematicMerged:${gid}`;
      const sLayer = secondaryByKey.get(key);
      if (!sLayer) continue;
      copyVisibility(pLayer, sLayer);
      copySourceParams(pLayer, sLayer);
      const names = pLayer.get('layerTableNames');
      if (Array.isArray(names)) sLayer.set('layerTableNames', [...names]);
      continue;
    }

    const key = layerMatchKey(pLayer);
    if (!key) continue;
    const sLayer = secondaryByKey.get(key);
    if (!sLayer) continue;
    copyVisibility(pLayer, sLayer);
    copySourceParams(pLayer, sLayer);
  }

  if (mirrorRegistry) {
    syncDynamicLayerMirrors(primary, secondary, mirrorRegistry);
  }
}
