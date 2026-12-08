'use client';

import { useEffect } from 'react';
import type OlMap from 'ol/Map';
import type BaseLayer from 'ol/layer/Base';
import ImageLayer from 'ol/layer/Image';
import ImageWMS from 'ol/source/ImageWMS';
import type { Source } from 'ol/source';

/** 개인 스타일 GeoServer 이름 접두 (userLayerStyleName 과 동일) */
const USER_STYLE_PREFIX = 'ugs_';

function isUserStyle(v: unknown): v is string {
  return typeof v === 'string' && v.startsWith(USER_STYLE_PREFIX);
}

/**
 * 지적도·건물도로·지목·소유구분 등 «레이어 1개 = WMS 1개» 로 만든 지도 레이어에 개인 스타일을 입힌다.
 * (서비스 합성 WMS 는 serviceLayerFactory 가 이미 스타일 맵을 읽으므로 LAYERS 가 단일 레이어일 때만 처리)
 * 개인 스타일이 없어지면 원래 스타일(테이블명)로 되돌린다.
 */
export function useUserLayerStyleWms(
  map: OlMap | null,
  mapReady: boolean,
  styleByLayer: Record<string, string> | null
) {
  useEffect(() => {
    if (!mapReady || !map) return;
    const layers = map.getLayers();

    const apply = (layer: BaseLayer) => {
      if (!(layer instanceof ImageLayer)) return;
      const source = layer.getSource() as Source | null;
      if (!(source instanceof ImageWMS)) return;
      const params = source.getParams() as Record<string, unknown>;
      const layersParam = String(params.LAYERS ?? '');
      if (!layersParam || layersParam.includes(',')) return;
      const table = layersParam.split(':').pop() ?? '';
      if (!table) return;

      const want = styleByLayer?.[table];
      if (isUserStyle(want)) {
        if (params.STYLES !== want) source.updateParams({ STYLES: want });
      } else if (isUserStyle(params.STYLES)) {
        source.updateParams({ STYLES: table });
      }
    };

    layers.getArray().forEach(apply);
    const onAdd = (e: { element: BaseLayer }) => apply(e.element);
    layers.on('add', onAdd as never);
    return () => {
      layers.un('add', onAdd as never);
    };
  }, [map, mapReady, styleByLayer]);
}
