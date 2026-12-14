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

const LAYER_KEY = 'streetLightLinkedPanelBox';

type BoxPoint = {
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

function linkedLabel(box: BoxPoint): string {
  const no = String(box.manageNo ?? '').trim();
  if (no && no !== '-') return `소속 분전함\n${no}`;
  return '소속 분전함';
}

function linkedStyles(phase: number, label: string): Style[] {
  const t = Math.sin(phase);
  const pulse = 0.7 + 0.4 * t;
  return [
    new Style({
      zIndex: 1,
      image: new CircleStyle({
        radius: 16 + 5 * pulse,
        fill: new Fill({ color: `rgba(124, 58, 237, ${0.14 + 0.1 * t})` }),
        stroke: new Stroke({
          color: `rgba(124, 58, 237, ${0.55 + 0.35 * t})`,
          width: 3,
        }),
      }),
    }),
    new Style({
      zIndex: 2,
      image: new CircleStyle({
        radius: 9,
        fill: new Fill({ color: 'rgba(109, 40, 217, 1)' }),
        stroke: new Stroke({ color: '#ffffff', width: 3 }),
      }),
      text: new Text({
        text: label,
        font: '700 12px sans-serif',
        textAlign: 'center',
        fill: new Fill({ color: '#5b21b6' }),
        stroke: new Stroke({ color: '#ffffff', width: 4 }),
        offsetY: -22,
      }),
    }),
  ];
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

/** 선택한 가로등의 소속분전함 한 점을 펄스·라벨로 구분 표시한다. */
export function useStreetLightLinkedPanelBox(
  map: OlMap | null | undefined,
  box: BoxPoint | null,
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
      zIndex: 62,
      style: (feature) => {
        const label = String(feature.get('linkedLabel') ?? '소속 분전함');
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
    if (!box || box.lon == null || box.lat == null) return;
    if (!Number.isFinite(box.lon) || !Number.isFinite(box.lat)) return;
    const feature = new Feature({ geometry: new Point(fromLonLat([box.lon, box.lat])) });
    feature.setId(box.key);
    feature.set('panelBoxKey', box.key);
    feature.set('linkedLabel', linkedLabel(box));
    source.addFeature(feature);
  }, [map, box]);

  useEffect(() => {
    if (!map || !box) return;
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
