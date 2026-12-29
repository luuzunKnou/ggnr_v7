'use client';

import { useEffect, useRef } from 'react';
import type OlMap from 'ol/Map';
import ImageLayer from 'ol/layer/Image';
import ImageWMS from 'ol/source/ImageWMS';
import { call } from '@/lib/api';
import { useMapContext } from '../../_mapComponents/MapContext';
import { USER_LAYER_STYLE_CHANGED_EVENT } from './userLayerStyleEvents';
import { invalidateWmsSplitSldCache } from '@/lib/wmsGeomLabelSld';

type ListResult = {
  success?: boolean;
  items?: { layerName: string; styleName: string }[];
};

/** 같은 스타일 이름으로 내용만 바뀐 경우 지도가 다시 요청하지 않으므로, 해당 레이어 WMS 를 새로 그린다 */
function refreshLayerImages(map: OlMap | null, layerName: string) {
  if (!map) return;
  const target = layerName.toLowerCase();
  map.getLayers().getArray().forEach((layer) => {
    if (!(layer instanceof ImageLayer)) return;
    const source = layer.getSource();
    if (!(source instanceof ImageWMS)) return;
    const names = String((source.getParams() as Record<string, unknown>).LAYERS ?? '')
      .split(',')
      .map((s) => (s.split(':').pop() ?? '').trim().toLowerCase());
    if (names.includes(target)) source.refresh();
  });
}

/**
 * 로그인 사용자의 개인 레이어 스타일을 지도 스타일 맵(serviceWmsStyleByLayer)에 반영.
 * 다른 기능(하천 기본계획 등)이 넣은 키는 건드리지 않고, 이 훅이 넣은 키만 교체한다.
 */
export function useUserLayerStyleSync() {
  const mapContext = useMapContext();
  const setStyles = mapContext?.setServiceWmsStyleByLayer;
  const mapInstanceRef = mapContext?.mapInstanceRef;
  const managedRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    if (!setStyles) return;

    const sync = async (changedLayer?: string) => {
      try {
        const res = await call('', 'POST', {
          service: 'userLayerStyleService',
          action: 'listMyLayerStyles',
          params: {},
        });
        if (!res?.success) return;
        const d = (res.data ?? {}) as ListResult;
        if (!d.success) return;

        const next = new Map((d.items ?? []).map((i) => [i.layerName, i.styleName]));
        const previous = managedRef.current;
        managedRef.current = new Set(next.keys());

        setStyles((prev) => {
          const base: Record<string, string> = { ...(prev ?? {}) };
          for (const key of previous) delete base[key];
          for (const [layerName, styleName] of next) base[layerName] = styleName;
          return base;
        });
        invalidateWmsSplitSldCache();
        if (changedLayer) refreshLayerImages(mapInstanceRef?.current ?? null, changedLayer);
      } catch {
        /* 네트워크 오류 시 기존 스타일 유지 */
      }
    };

    void sync();
    const onChanged = (e: Event) =>
      void sync((e as CustomEvent<{ layerName?: string }>).detail?.layerName);
    window.addEventListener(USER_LAYER_STYLE_CHANGED_EVENT, onChanged);
    return () => window.removeEventListener(USER_LAYER_STYLE_CHANGED_EVENT, onChanged);
  }, [setStyles, mapInstanceRef]);
}
