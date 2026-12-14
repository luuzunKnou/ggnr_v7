'use client';

import { useEffect, useMemo, useRef } from 'react';
import Feature from 'ol/Feature';
import Point from 'ol/geom/Point';
import VectorLayer from 'ol/layer/Vector';
import VectorSource from 'ol/source/Vector';
import { Circle as CircleStyle, Fill, Stroke, Style } from 'ol/style';
import { fromLonLat } from 'ol/proj';
import type { Map as OlMap } from 'ol';
import type { MapBrowserEvent } from 'ol';
import { unByKey } from 'ol/Observable';
import {
  createDataQuerySelectionRowHighlightStyle,
  DATA_QUERY_SELECTION_PULSE_STEP,
} from '@/lib/mapDataQueryMapHighlight';
import { scheduleAnimateMapToCenter3857 } from '../../../_mapComponents/config/mapAutoNavigation';
import type { StreetLightListItem } from './streetLightTypes';
import { linkedPanelBoxKeyAt } from './useStreetLightLinkedPanelBox';

/** 전체 가로등 점 */
const POINT_LAYER_KEY = 'streetLightPoints';
/** 선택 1건 레이더 펄스 */
const SELECTION_LAYER_KEY = 'streetLightSelection';
const HIT_RADIUS_MAX_PX = 22;
const HIT_RADIUS_MIN_PX = 12;
const HIT_LIST_CAP = 40;

export type StreetLightMapHit = {
  key: string;
  label: string;
};

export type StreetLightMapHitEvent = {
  hits: StreetLightMapHit[];
  coordinate: [number, number];
};

/** 가로등은 노란 계열 점 — 보안등(파랑·초록)과 구분 */
const pointStyle = new Style({
  zIndex: 1,
  image: new CircleStyle({
    radius: 4,
    fill: new Fill({ color: 'rgba(245, 158, 11, 0.9)' }),
    stroke: new Stroke({ color: '#fff', width: 1 }),
  }),
});

function hitRadiusPx(zoom: number | undefined): number {
  const z = Number.isFinite(zoom) ? (zoom as number) : 15;
  if (z <= 12) return HIT_RADIUS_MAX_PX;
  if (z <= 14) return 18;
  if (z <= 16) return 14;
  return HIT_RADIUS_MIN_PX;
}

function findLayer(map: OlMap, key: string): VectorLayer<VectorSource> | null {
  for (const layer of map.getLayers().getArray()) {
    if (layer.get(key)) return layer as VectorLayer<VectorSource>;
  }
  return null;
}

function hitLabel(item: StreetLightListItem): string {
  const loc = item.location.trim() && item.location !== '-' ? item.location : '(위치 없음)';
  const src = item.sourceLabel?.trim() || '가로등';
  return `[${src}] ${loc} · ${item.manageNo || item.id}`;
}

export function useStreetLightMapHighlight(
  map: OlMap | null | undefined,
  items: StreetLightListItem[],
  selectedKey: string | null,
  options?: {
    /** 클릭 건(1건 이상). 겹치면 여러 건 + 클릭 좌표 */
    onMapHits?: (evt: StreetLightMapHitEvent) => void;
  }
) {
  const onMapHits = options?.onMapHits;
  const onMapHitsRef = useRef(onMapHits);
  const itemsByKeyRef = useRef(new Map<string, StreetLightListItem>());
  const selectionSourceRef = useRef<VectorSource | null>(null);
  const pulsePhaseRef = useRef(0);
  /** 선택 건이 목록에 있을 때만 레이더 표시 (상태 없이 파생) */
  const selectedItem = useMemo(
    () => (selectedKey ? (items.find((it) => it.key === selectedKey) ?? null) : null),
    [items, selectedKey]
  );
  const radarActive =
    selectedItem != null &&
    selectedItem.lon != null &&
    selectedItem.lat != null &&
    Number.isFinite(selectedItem.lon) &&
    Number.isFinite(selectedItem.lat);

  useEffect(() => {
    onMapHitsRef.current = onMapHits;
  }, [onMapHits]);

  useEffect(() => {
    itemsByKeyRef.current = new Map(items.map((it) => [it.key, it]));
  }, [items]);

  // 전체 점 레이어 (목록 기준)
  useEffect(() => {
    if (!map) return;
    const source = new VectorSource();
    const layer = new VectorLayer({
      source,
      zIndex: 55,
      style: pointStyle,
      properties: { [POINT_LAYER_KEY]: true },
    });
    map.addLayer(layer);
    return () => {
      map.removeLayer(layer);
    };
  }, [map]);

  // 점 데이터 갱신
  useEffect(() => {
    if (!map) return;
    const layer = findLayer(map, POINT_LAYER_KEY);
    const source = layer?.getSource();
    if (!source) return;
    source.clear();
    const features: Feature[] = [];
    for (const item of items) {
      if (item.lon == null || item.lat == null) continue;
      if (!Number.isFinite(item.lon) || !Number.isFinite(item.lat)) continue;
      const feature = new Feature({ geometry: new Point(fromLonLat([item.lon, item.lat])) });
      feature.setId(item.key);
      feature.set('streetLightKey', item.key);
      feature.set('hitLabel', hitLabel(item));
      features.push(feature);
    }
    source.addFeatures(features);
  }, [map, items]);

  // 레이더 펄스 애니메이션
  useEffect(() => {
    if (!radarActive) return;
    let rafId: number;
    const loop = () => {
      pulsePhaseRef.current += DATA_QUERY_SELECTION_PULSE_STEP;
      selectionSourceRef.current?.changed();
      rafId = requestAnimationFrame(loop);
    };
    rafId = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(rafId);
  }, [radarActive]);

  // 선택 강조 전용 레이어
  useEffect(() => {
    if (!map) return;
    const source = new VectorSource();
    selectionSourceRef.current = source;
    const selectionLayer = new VectorLayer({
      source,
      zIndex: 56,
      style: createDataQuerySelectionRowHighlightStyle(() => pulsePhaseRef.current),
      properties: { [SELECTION_LAYER_KEY]: true },
    });
    map.addLayer(selectionLayer);
    return () => {
      map.removeLayer(selectionLayer);
      selectionSourceRef.current = null;
    };
  }, [map]);

  // 선택 건 레이더 피처 갱신
  useEffect(() => {
    const source = selectionSourceRef.current;
    if (!source) return;
    source.clear();
    if (!radarActive || !selectedItem || selectedItem.lon == null || selectedItem.lat == null) {
      return;
    }
    const feature = new Feature({
      geometry: new Point(fromLonLat([selectedItem.lon, selectedItem.lat])),
    });
    feature.set('isRadarPoint', true);
    source.addFeature(feature);
  }, [map, radarActive, selectedItem]);

  // 지도 클릭 → 근처 점 목록
  useEffect(() => {
    if (!map || !onMapHits) return;
    const handleClick = (evt: MapBrowserEvent<PointerEvent>) => {
      if (linkedPanelBoxKeyAt(map, evt.pixel)) return;
      const layer = findLayer(map, POINT_LAYER_KEY);
      const source = layer?.getSource();
      if (!source) return;

      const [px, py] = evt.pixel;
      const radius = hitRadiusPx(map.getView().getZoom());
      const radiusSq = radius * radius;
      const ranked: Array<StreetLightMapHit & { distSq: number }> = [];
      const seen = new Set<string>();

      for (const feature of source.getFeatures()) {
        const geom = feature.getGeometry();
        if (!(geom instanceof Point)) continue;
        const featurePixel = map.getPixelFromCoordinate(geom.getCoordinates());
        if (!featurePixel) continue;
        const dx = featurePixel[0] - px;
        const dy = featurePixel[1] - py;
        const distSq = dx * dx + dy * dy;
        if (distSq > radiusSq) continue;

        const key = String(feature.get('streetLightKey') ?? feature.getId() ?? '').trim();
        if (!key || seen.has(key)) continue;
        seen.add(key);
        const label =
          String(feature.get('hitLabel') ?? '').trim() ||
          (itemsByKeyRef.current.get(key) ? hitLabel(itemsByKeyRef.current.get(key)!) : key);
        ranked.push({ key, label, distSq });
      }

      if (ranked.length === 0) return;
      ranked.sort((a, b) => a.distSq - b.distSq);
      const hits: StreetLightMapHit[] = ranked
        .slice(0, HIT_LIST_CAP)
        .map(({ key, label }) => ({ key, label }));
      evt.stopPropagation();
      onMapHitsRef.current?.({
        hits,
        coordinate: evt.coordinate as [number, number],
      });
    };
    const key = map.on('singleclick', handleClick as never);
    return () => {
      if (key) unByKey(key);
    };
  }, [map, onMapHits]);
}

/** 선택 지점으로 이동. 패널 폭 변화를 반영한 뒤 이동한다 */
export function flyToStreetLight(
  map: OlMap | null | undefined,
  item: Pick<StreetLightListItem, 'lon' | 'lat'> | null,
  options?: {
    minZoom?: number;
    duration?: number;
    applyMapViewPadding?: () => void;
  }
) {
  if (!map || !item || item.lon == null || item.lat == null) return;
  if (!Number.isFinite(item.lon) || !Number.isFinite(item.lat)) return;
  const minZoom = options?.minZoom ?? 17;
  const duration = options?.duration ?? 400;
  const center = fromLonLat([item.lon, item.lat]) as [number, number];
  const current = map.getView().getZoom() ?? minZoom;
  scheduleAnimateMapToCenter3857(map, center, Math.max(current, minZoom), {
    duration,
    applyMapViewPadding: options?.applyMapViewPadding,
  });
}
