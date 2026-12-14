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

const LAYER_KEY = 'streetLightLinkedPanelBox';

const pointStyle = new Style({
  image: new CircleStyle({
    radius: 7,
    fill: new Fill({ color: 'rgba(124, 58, 237, 0.95)' }),
    stroke: new Stroke({ color: '#fff', width: 2 }),
  }),
});

type BoxPoint = {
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

/** 클릭 위치의 연결 분전함 키. 가로등 점 클릭보다 우선한다. */
export function linkedPanelBoxKeyAt(map: OlMap, pixel: number[]): string | null {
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
    const key = String(feature.get('panelBoxKey') ?? feature.getId() ?? '').trim();
    if (!key) continue;
    if (!best || distSq < best.distSq) best = { key, distSq };
  }
  return best?.key ?? null;
}

/** 선택한 가로등의 소속분전함 한 점을 보라색으로 그린다. */
export function useStreetLightLinkedPanelBox(
  map: OlMap | null | undefined,
  box: BoxPoint | null,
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
      zIndex: 57,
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
    if (!box || box.lon == null || box.lat == null) return;
    if (!Number.isFinite(box.lon) || !Number.isFinite(box.lat)) return;
    const feature = new Feature({ geometry: new Point(fromLonLat([box.lon, box.lat])) });
    feature.setId(box.key);
    feature.set('panelBoxKey', box.key);
    source.addFeature(feature);
  }, [map, box]);

  useEffect(() => {
    if (!map || !onOpen) return;
    const handleClick = (evt: MapBrowserEvent<PointerEvent>) => {
      const key = linkedPanelBoxKeyAt(map, evt.pixel);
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
