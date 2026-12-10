'use client';

import { useEffect, useRef } from 'react';
import Feature from 'ol/Feature';
import Point from 'ol/geom/Point';
import VectorLayer from 'ol/layer/Vector';
import VectorSource from 'ol/source/Vector';
import { Circle as CircleStyle, Fill, Stroke, Style } from 'ol/style';
import { fromLonLat } from 'ol/proj';
import type { Map as OlMap } from 'ol';
import type { MapBrowserEvent } from 'ol';
import { unByKey } from 'ol/Observable';

const LAYER_KEY = 'panelBoxLinkedStreetLights';

const pointStyle = new Style({
  image: new CircleStyle({
    radius: 5,
    fill: new Fill({ color: 'rgba(245, 158, 11, 0.95)' }),
    stroke: new Stroke({ color: '#fff', width: 1.5 }),
  }),
});

type LampPoint = {
  key: string;
  lon: number | null;
  lat: number | null;
};

function findLayer(map: OlMap): VectorLayer<VectorSource> | null {
  for (const layer of map.getLayers().getArray()) {
    if (layer.get(LAYER_KEY)) return layer as VectorLayer<VectorSource>;
  }
  return null;
}

function hitRadiusPx(zoom: number | undefined): number {
  const z = Number.isFinite(zoom) ? (zoom as number) : 15;
  if (z <= 12) return 22;
  if (z <= 14) return 18;
  if (z <= 16) return 14;
  return 12;
}

/** 클릭 위치의 연결 가로등 키. 없으면 null. 분전함 클릭보다 우선한다. */
export function linkedStreetLightKeyAt(map: OlMap, pixel: number[]): string | null {
  const source = findLayer(map)?.getSource();
  if (!source) return null;
  const [px, py] = pixel;
  const radius = hitRadiusPx(map.getView().getZoom());
  const radiusSq = radius * radius;
  let best: { key: string; distSq: number } | null = null;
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
    if (!key) continue;
    if (!best || distSq < best.distSq) best = { key, distSq };
  }
  return best?.key ?? null;
}

/** 선택한 분전함에 연결된 가로등만 노란 점으로 그린다. 목록이 비면 지운다. */
export function usePanelBoxLinkedStreetLights(
  map: OlMap | null | undefined,
  items: LampPoint[],
  onOpen?: (key: string) => void
) {
  const onOpenRef = useRef(onOpen);
  useEffect(() => {
    onOpenRef.current = onOpen;
  }, [onOpen]);
  useEffect(() => {
    if (!map) return;
    const layer = new VectorLayer({
      source: new VectorSource(),
      zIndex: 54,
      style: pointStyle,
      properties: { [LAYER_KEY]: true },
    });
    map.addLayer(layer);
    return () => {
      map.removeLayer(layer);
    };
  }, [map]);

  useEffect(() => {
    if (!map) return;
    const source = findLayer(map)?.getSource();
    if (!source) return;
    source.clear();
    const features: Feature[] = [];
    for (const item of items) {
      if (item.lon == null || item.lat == null) continue;
      if (!Number.isFinite(item.lon) || !Number.isFinite(item.lat)) continue;
      const feature = new Feature({ geometry: new Point(fromLonLat([item.lon, item.lat])) });
      feature.setId(item.key);
      feature.set('streetLightKey', item.key);
      features.push(feature);
    }
    source.addFeatures(features);
  }, [map, items]);

  useEffect(() => {
    if (!map || !onOpen) return;
    const handleClick = (evt: MapBrowserEvent<PointerEvent>) => {
      const key = linkedStreetLightKeyAt(map, evt.pixel);
      if (!key) return;
      evt.stopPropagation();
      onOpenRef.current?.(key);
    };
    const listener = map.on('singleclick', handleClick as never);
    return () => {
      if (listener) unByKey(listener);
    };
  }, [map, onOpen]);
}
