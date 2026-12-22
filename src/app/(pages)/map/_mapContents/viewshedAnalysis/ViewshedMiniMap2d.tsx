'use client';

import { useEffect, useRef, useState } from 'react';
import 'ol/ol.css';
import { Map, View } from 'ol';
import VectorLayer from 'ol/layer/Vector';
import VectorSource from 'ol/source/Vector';
import Feature from 'ol/Feature';
import Point from 'ol/geom/Point';
import LineString from 'ol/geom/LineString';
import Style from 'ol/style/Style';
import Stroke from 'ol/style/Stroke';
import Fill from 'ol/style/Fill';
import CircleStyle from 'ol/style/Circle';
import { defaults as defaultControls } from 'ol/control';
import '../../_mapComponents/config/projections';
import { createVWorldRasterLayer } from '../../_mapComponents/layerFactory/backgroundLayerFactory';
import { transformCoordinate } from '../../_mapComponents/services/coordinateService';
import { RESOLUTIONS_3857 } from '../../_mapComponents/config/mapDefaults';
import type { ViewshedPoint } from './useViewshedAnalysis';

function to3857(lon: number, lat: number): [number, number] | null {
  const c = transformCoordinate([lon, lat], 'EPSG:4326', 'EPSG:3857');
  if (!c || !Number.isFinite(c[0]) || !Number.isFinite(c[1])) return null;
  return [c[0], c[1]];
}

const EYE_STYLE = new Style({
  image: new CircleStyle({
    radius: 6,
    fill: new Fill({ color: '#3b82f6' }),
    stroke: new Stroke({ color: '#fff', width: 2 }),
  }),
});

const TARGET_STYLE = new Style({
  image: new CircleStyle({
    radius: 6,
    fill: new Fill({ color: '#ef4444' }),
    stroke: new Stroke({ color: '#fff', width: 2 }),
  }),
});

const BUILDING_STYLE = new Style({
  image: new CircleStyle({
    radius: 7,
    fill: new Fill({ color: 'rgba(239,68,68,0.25)' }),
    stroke: new Stroke({ color: '#ef4444', width: 2 }),
  }),
});

const LINE_STYLE = new Style({
  stroke: new Stroke({
    color: 'rgba(29,78,216,0.95)',
    width: 4,
    lineDash: [10, 6],
  }),
});

function syncFeatures(
  source: VectorSource,
  map: Map,
  building: ViewshedPoint | null,
  eye: ViewshedPoint | null,
  target: ViewshedPoint | null
): void {
  source.clear();
  const coords: [number, number][] = [];

  if (building) {
    const c = to3857(building.lon, building.lat);
    if (c) {
      source.addFeature(new Feature({ geometry: new Point(c), kind: 'building' }));
      coords.push(c);
    }
  }
  if (eye) {
    const c = to3857(eye.lon, eye.lat);
    if (c) {
      source.addFeature(new Feature({ geometry: new Point(c), kind: 'eye' }));
      coords.push(c);
    }
  }
  if (target) {
    const c = to3857(target.lon, target.lat);
    if (c) {
      source.addFeature(new Feature({ geometry: new Point(c), kind: 'target' }));
      coords.push(c);
    }
  }
  if (eye && target) {
    const a = to3857(eye.lon, eye.lat);
    const b = to3857(target.lon, target.lat);
    if (a && b) {
      source.addFeature(new Feature({ geometry: new LineString([a, b]), kind: 'line' }));
    }
  }

  if (coords.length === 0) return;
  if (coords.length === 1) {
    map.getView().setCenter(coords[0]);
    map.getView().setZoom(17);
    map.updateSize();
    return;
  }
  const extent = source.getExtent();
  map.getView().fit(extent, { padding: [24, 24, 24, 24], maxZoom: 18, duration: 0 });
  map.updateSize();
}

type Props = {
  building: ViewshedPoint | null;
  eye: ViewshedPoint | null;
  target: ViewshedPoint | null;
  className?: string;
};

/** 조망권 — 우하단 미니 2D (시점·대상·점선) */
export default function ViewshedMiniMap2d({ building, eye, target, className }: Props) {
  const mapDivRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<Map | null>(null);
  const sourceRef = useRef<VectorSource | null>(null);
  const propsRef = useRef({ building, eye, target });
  propsRef.current = { building, eye, target };
  const [mapReady, setMapReady] = useState(false);

  useEffect(() => {
    let cancelled = false;
    let ro: ResizeObserver | null = null;
    let rafInit = 0;
    let t1 = 0;
    let t2 = 0;

    const tryInit = () => {
      if (cancelled) return;
      const el = mapDivRef.current;
      if (!el || mapRef.current) return;
      if (el.clientWidth === 0 || el.clientHeight === 0) {
        rafInit = window.requestAnimationFrame(tryInit);
        return;
      }

      const source = new VectorSource();
      sourceRef.current = source;
      const map = new Map({
        target: el,
        layers: [
          createVWorldRasterLayer('satellite'),
          new VectorLayer({
            source,
            style: (feature) => {
              const kind = feature.get('kind');
              if (kind === 'line') return LINE_STYLE;
              if (kind === 'eye') return EYE_STYLE;
              if (kind === 'target') return TARGET_STYLE;
              if (kind === 'building') return BUILDING_STYLE;
              return EYE_STYLE;
            },
            zIndex: 10,
          }),
        ],
        view: new View({
          resolutions: RESOLUTIONS_3857,
          minZoom: 0,
          maxZoom: RESOLUTIONS_3857.length - 1,
          constrainResolution: true,
          center: [0, 0],
          zoom: 15,
        }),
        controls: defaultControls({ attribution: false, zoom: false }),
        interactions: [],
      });
      mapRef.current = map;
      // 마운트 시점에 이미 건물이 선택된 경우 — 초기화 직후 바로 동기화
      const p = propsRef.current;
      syncFeatures(source, map, p.building, p.eye, p.target);
      map.updateSize();
      t1 = window.setTimeout(() => map.updateSize(), 120);
      t2 = window.setTimeout(() => map.updateSize(), 400);
      ro = new ResizeObserver(() => map.updateSize());
      ro.observe(el);
      if (!cancelled) setMapReady(true);
    };

    rafInit = window.requestAnimationFrame(tryInit);

    return () => {
      cancelled = true;
      window.cancelAnimationFrame(rafInit);
      window.clearTimeout(t1);
      window.clearTimeout(t2);
      ro?.disconnect();
      mapRef.current?.setTarget(undefined);
      mapRef.current = null;
      sourceRef.current = null;
      setMapReady(false);
    };
  }, []);

  useEffect(() => {
    if (!mapReady) return;
    const source = sourceRef.current;
    const map = mapRef.current;
    if (!source || !map) return;
    syncFeatures(source, map, building, eye, target);
  }, [mapReady, building, eye, target]);

  return (
    <div
      className={
        className ??
        'pointer-events-none absolute bottom-4 right-4 z-[80] h-44 w-56 overflow-hidden rounded-md border border-border bg-background/95 shadow-lg'
      }
    >
      <div className="pointer-events-none absolute left-2 top-1.5 z-[1] rounded bg-background/80 px-1.5 py-0.5 text-[10px] font-medium text-foreground">
        조망 위치
      </div>
      <div ref={mapDivRef} className="h-full w-full" />
    </div>
  );
}
