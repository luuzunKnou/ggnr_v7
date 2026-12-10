'use client';

import { useCallback, useEffect, useRef } from 'react';
import Feature from 'ol/Feature';
import type { FeatureLike } from 'ol/Feature';
import GeoJSON from 'ol/format/GeoJSON';
import Point from 'ol/geom/Point';
import VectorLayer from 'ol/layer/Vector';
import VectorSource from 'ol/source/Vector';
import type { Map as OLMap } from 'ol';
import { Fill, Stroke, Style, Circle as CircleStyle } from 'ol/style';
import type { StyleFunction } from 'ol/style/Style';
import {
  createDataQuerySelectionRowHighlightStyle,
  DATA_QUERY_SELECTION_PULSE_STEP,
} from '@/lib/mapDataQueryMapHighlight';
import { useMapContext } from '../../../_mapComponents/MapContext';
import { scheduleAnimateMapToCenter3857 } from '../../../_mapComponents/config/mapAutoNavigation';
import { MAP_AUTO_NAV_MAX_ZOOM } from '../../../_mapComponents/config/mapDefaults';
import { scheduleFitMapToExtent3857 } from '../../../_mapComponents/config/mapAutoNavigation';
import {
  lonLatTo3857,
  type PublicPropertyPermit,
} from './publicPropertyPermitMock';

const LAYER_PROP = 'publicPropertyPermitHighlight';

function createHighlightStyle(getPulsePhase: () => number): StyleFunction {
  const radarStyleFn = createDataQuerySelectionRowHighlightStyle(getPulsePhase);
  return (feature: FeatureLike, resolution: number) => {
    const radar = radarStyleFn(feature, resolution);
    const area = new Style({
      stroke: new Stroke({ color: '#0e7490', width: 2 }),
      fill: new Fill({ color: 'rgba(14, 116, 144, 0.28)' }),
      zIndex: 1,
    });
    const center = new Style({
      image: new CircleStyle({
        radius: 7,
        fill: new Fill({ color: 'rgba(14, 116, 144, 0.95)' }),
        stroke: new Stroke({ color: '#ffffff', width: 2 }),
      }),
      zIndex: 2,
    });
    const base = [area, center];
    if (!radar) return base;
    if (Array.isArray(radar)) return [...radar, ...base];
    return [radar, ...base];
  };
}

let sharedMap: OLMap | null = null;
let sharedSource: VectorSource | null = null;
let sharedLayer: VectorLayer<VectorSource> | null = null;
let sharedMountCount = 0;
let sharedPulsePhase = 0;
let sharedRadarRaf: number | null = null;
let sharedRadarConsumers = 0;

function startSharedRadar() {
  sharedRadarConsumers += 1;
  if (sharedRadarRaf != null) return;
  const loop = () => {
    sharedPulsePhase += DATA_QUERY_SELECTION_PULSE_STEP;
    sharedSource?.changed();
    sharedRadarRaf = requestAnimationFrame(loop);
  };
  sharedRadarRaf = requestAnimationFrame(loop);
}

function stopSharedRadar() {
  sharedRadarConsumers = Math.max(0, sharedRadarConsumers - 1);
  if (sharedRadarConsumers > 0) return;
  if (sharedRadarRaf != null) {
    cancelAnimationFrame(sharedRadarRaf);
    sharedRadarRaf = null;
  }
  sharedPulsePhase = 0;
}

function ensureSharedLayer(map: OLMap): VectorSource {
  if (sharedSource && sharedLayer && sharedMap === map) return sharedSource;
  if (sharedLayer && sharedMap) sharedMap.removeLayer(sharedLayer);
  const source = new VectorSource();
  const layer = new VectorLayer({
    source,
    style: createHighlightStyle(() => sharedPulsePhase),
    zIndex: 9600,
  });
  layer.set(LAYER_PROP, true);
  map.addLayer(layer);
  sharedMap = map;
  sharedSource = source;
  sharedLayer = layer;
  return source;
}

function disposeSharedLayerIfUnused() {
  if (sharedMountCount > 0) return;
  stopSharedRadar();
  if (sharedLayer && sharedMap) sharedMap.removeLayer(sharedLayer);
  sharedMap = null;
  sharedSource = null;
  sharedLayer = null;
}

export function usePublicPropertyPermitMapHighlight() {
  const mapContext = useMapContext();
  const mapRef = useRef(mapContext?.mapInstanceRef);
  mapRef.current = mapContext?.mapInstanceRef;

  useEffect(() => {
    sharedMountCount += 1;
    startSharedRadar();
    return () => {
      sharedMountCount = Math.max(0, sharedMountCount - 1);
      stopSharedRadar();
      disposeSharedLayerIfUnused();
    };
  }, []);

  const clearHighlight = useCallback(() => {
    sharedSource?.clear();
  }, []);

  const highlightRow = useCallback(
    (
      row: PublicPropertyPermit | null,
      opts?: { fly?: boolean; geometry?: unknown }
    ) => {
      const map = mapRef.current?.current;
      if (!map || !row) {
        clearHighlight();
        return;
      }
      const source = ensureSharedLayer(map);
      source.clear();
      if (opts?.geometry) {
        try {
          const geom = new GeoJSON().readGeometry(opts.geometry, {
            dataProjection: 'EPSG:3857',
            featureProjection: 'EPSG:3857',
          });
          const poly = new Feature({ geometry: geom });
          poly.setId(`${row.id}-geom`);
          source.addFeature(poly);
        } catch {
          /* 점 강조로 대체 */
        }
      }
      const lon = Number(row.lon);
      const lat = Number(row.lat);
      const hasPoint = Number.isFinite(lon) && Number.isFinite(lat) && (lon !== 0 || lat !== 0);
      if (hasPoint) {
        const coord = lonLatTo3857(lon, lat);
        const f = new Feature({ geometry: new Point(coord) });
        f.setId(row.id);
        source.addFeature(f);
      }
      if (opts?.fly !== false) {
        const ext = row.extent3857;
        if (ext && ext.every((n) => Number.isFinite(n) && n !== 0)) {
          scheduleFitMapToExtent3857(map, ext, {
            maxZoom: Math.min(17, MAP_AUTO_NAV_MAX_ZOOM),
            applyMapViewPadding: () =>
              mapContext?.applyMapViewPaddingRef?.current?.(),
          });
        } else if (hasPoint) {
          scheduleAnimateMapToCenter3857(
            map,
            lonLatTo3857(lon, lat),
            Math.min(16, MAP_AUTO_NAV_MAX_ZOOM),
            {
              applyMapViewPadding: () =>
                mapContext?.applyMapViewPaddingRef?.current?.(),
            }
          );
        }
      }
    },
    [clearHighlight, mapContext?.applyMapViewPaddingRef]
  );

  return { highlightRow, clearHighlight };
}
