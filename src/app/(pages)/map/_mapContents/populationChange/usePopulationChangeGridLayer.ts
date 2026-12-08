'use client';

import { useEffect, useRef, useState } from 'react';
import Feature from 'ol/Feature';
import GeoJSON from 'ol/format/GeoJSON';
import VectorLayer from 'ol/layer/Vector';
import VectorSource from 'ol/source/Vector';
import type { Geometry } from 'ol/geom';
import { Fill, Stroke, Style } from 'ol/style';
import { withBasePath } from '@/lib/basePath';
import { GEOM_STACK_UI_ZINDEX_MIN } from '@/lib/mapLayerGeometryOrder';
import { useMapContext } from '../../_mapComponents/MapContext';
import '../../_mapComponents/config/projections';
import {
  POPULATION_CHANGE_DATA_PROJECTION,
  POPULATION_CHANGE_GRID_GEOJSON_URL,
  type PopulationChangeYearView,
} from './populationChangeConfig';
import { colorForChangeBreaks, colorForCountBreaks } from './populationChangeLegend';

const LAYER_ID = 'population-change-grid';

type Props = {
  enabled: boolean;
  yearView: PopulationChangeYearView;
};

function fieldForYearView(yearView: PopulationChangeYearView): string {
  if (yearView === 'y2023') return 'pop2023';
  if (yearView === 'y2025') return 'pop2025';
  return 'popDelta';
}

/**
 * 100m 거주 격자 주제도 — 부록처럼 인구>0 격자만 단계색.
 */
export function usePopulationChangeGridLayer({ enabled, yearView }: Props) {
  const mapContext = useMapContext();
  const mapRef = mapContext?.mapInstanceRef;
  const sourceRef = useRef(new VectorSource());
  const layerRef = useRef<VectorLayer<VectorSource> | null>(null);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    const map = mapRef?.current;
    if (!map) return;

    if (!layerRef.current) {
      layerRef.current = new VectorLayer({
        source: sourceRef.current,
        zIndex: GEOM_STACK_UI_ZINDEX_MIN + 7,
        properties: { id: LAYER_ID, geomStackSkip: true },
        updateWhileAnimating: false,
        updateWhileInteracting: false,
      });
    }
    const layer = layerRef.current;

    if (!enabled) {
      map.removeLayer(layer);
      return;
    }
    if (!map.getLayers().getArray().includes(layer)) map.addLayer(layer);

    let cancelled = false;
    const load = async () => {
      if (sourceRef.current.getFeatures().length > 0) {
        setLoaded(true);
        return;
      }
      try {
        const res = await fetch(withBasePath(POPULATION_CHANGE_GRID_GEOJSON_URL));
        if (!res.ok) throw new Error(`grid geojson ${res.status}`);
        const json = await res.json();
        if (cancelled) return;
        const features = new GeoJSON().readFeatures(json, {
          dataProjection: POPULATION_CHANGE_DATA_PROJECTION,
          featureProjection: map.getView().getProjection(),
        });
        sourceRef.current.clear();
        sourceRef.current.addFeatures(features);
        setLoaded(true);
        const extent = sourceRef.current.getExtent();
        if (extent && extent.every(Number.isFinite)) {
          map.getView().fit(extent, { padding: [56, 56, 56, 56], maxZoom: 14, duration: 450 });
        }
      } catch (e) {
        console.warn('[populationChange] grid geojson load failed', e);
      }
    };
    void load();

    return () => {
      cancelled = true;
      map.removeLayer(layer);
    };
  }, [enabled, mapRef]);

  useEffect(() => {
    if (!enabled || !loaded) return;
    const field = fieldForYearView(yearView);
    const layer = layerRef.current;
    if (!layer) return;

    layer.setStyle((feature) => {
      const f = feature as Feature<Geometry>;
      const raw = Number(f.get(field));
      const fill =
        yearView === 'compare' ? colorForChangeBreaks(raw) : colorForCountBreaks(raw);
      if (!fill) {
        return new Style({
          fill: new Fill({ color: 'rgba(0,0,0,0)' }),
          stroke: new Stroke({ color: 'rgba(0,0,0,0)', width: 0 }),
        });
      }
      return new Style({
        fill: new Fill({ color: fill }),
        stroke: new Stroke({ color: 'rgba(255,255,255,0.25)', width: 0.4 }),
      });
    });
    layer.changed();
  }, [yearView, enabled, loaded]);
}
