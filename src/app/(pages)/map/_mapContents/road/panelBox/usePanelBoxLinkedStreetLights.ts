'use client';

import { useEffect, useRef } from 'react';
import Feature from 'ol/Feature';
import Point from 'ol/geom/Point';
import VectorLayer from 'ol/layer/Vector';
import VectorSource from 'ol/source/Vector';
import { Circle as CircleStyle, Fill, Stroke, Style, Text } from 'ol/style';
import { fromLonLat } from 'ol/proj';
import type { Map as OlMap } from 'ol';
import type { MapBrowserEvent } from 'ol';
import { unByKey } from 'ol/Observable';
import { DATA_QUERY_SELECTION_PULSE_STEP } from '@/lib/mapDataQueryMapHighlight';

const LAYER_KEY = 'panelBoxLinkedStreetLights';

type LampPoint = {
  key: string;
  lon: number | null;
  lat: number | null;
  manageNo?: string;
};

function findLayer(map: OlMap): VectorLayer<VectorSource> | null {
  for (const layer of map.getLayers().getArray()) {
    if (layer.get(LAYER_KEY)) return layer as VectorLayer<VectorSource>;
  }
  return null;
}

function hitRadiusPx(zoom: number | undefined): number {
  const z = Number.isFinite(zoom) ? (zoom as number) : 15;
  if (z <= 12) return 26;
  if (z <= 14) return 22;
  if (z <= 16) return 18;
  return 16;
}

function linkedLabel(item: LampPoint): string {
  const no = String(item.manageNo ?? '').trim();
  if (no && no !== '-') return `연결 가로등\n${no}`;
  return '연결 가로등';
}

function linkedStyles(phase: number, label: string): Style[] {
  const t = Math.sin(phase);
  const pulse = 0.7 + 0.4 * t;
  return [
    new Style({
      zIndex: 1,
      image: new CircleStyle({
        radius: 14 + 4 * pulse,
        fill: new Fill({ color: `rgba(245, 158, 11, ${0.14 + 0.1 * t})` }),
        stroke: new Stroke({
          color: `rgba(217, 119, 6, ${0.55 + 0.35 * t})`,
          width: 3,
        }),
      }),
    }),
    new Style({
      zIndex: 2,
      image: new CircleStyle({
        radius: 8,
        fill: new Fill({ color: 'rgba(217, 119, 6, 1)' }),
        stroke: new Stroke({ color: '#ffffff', width: 2.5 }),
      }),
      text: new Text({
        text: label,
        font: '700 11px sans-serif',
        textAlign: 'center',
        fill: new Fill({ color: '#92400e' }),
        stroke: new Stroke({ color: '#ffffff', width: 4 }),
        offsetY: -20,
      }),
    }),
  ];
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

/** 선택한 분전함에 연결된 가로등을 펄스·라벨로 구분 표시한다. 목록이 비면 지운다. */
export function usePanelBoxLinkedStreetLights(
  map: OlMap | null | undefined,
  items: LampPoint[],
  onOpen?: (key: string) => void
) {
  const onOpenRef = useRef(onOpen);
  const pulsePhaseRef = useRef(0);
  useEffect(() => {
    onOpenRef.current = onOpen;
  }, [onOpen]);

  useEffect(() => {
    if (!map) return;
    const layer = new VectorLayer({
      source: new VectorSource(),
      zIndex: 61,
      style: (feature) => {
        const label = String(feature.get('linkedLabel') ?? '연결 가로등');
        return linkedStyles(pulsePhaseRef.current, label);
      },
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
      feature.set('linkedLabel', linkedLabel(item));
      features.push(feature);
    }
    source.addFeatures(features);
  }, [map, items]);

  useEffect(() => {
    if (!map || items.length === 0) return;
    let frame = 0;
    const tick = () => {
      pulsePhaseRef.current += DATA_QUERY_SELECTION_PULSE_STEP;
      findLayer(map)?.changed();
      frame = window.requestAnimationFrame(tick);
    };
    frame = window.requestAnimationFrame(tick);
    return () => {
      window.cancelAnimationFrame(frame);
    };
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
