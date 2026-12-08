'use client';

import { useEffect, useRef, useState } from 'react';
import Feature from 'ol/Feature';
import GeoJSON from 'ol/format/GeoJSON';
import VectorLayer from 'ol/layer/Vector';
import VectorSource from 'ol/source/Vector';
import { unByKey } from 'ol/Observable';
import type { Geometry } from 'ol/geom';
import { Fill, Stroke, Style, Text } from 'ol/style';
import { withBasePath } from '@/lib/basePath';
import { GEOM_STACK_UI_ZINDEX_MIN } from '@/lib/mapLayerGeometryOrder';
import { useMapContext } from '../../_mapComponents/MapContext';
import '../../_mapComponents/config/projections';
import {
  POPULATION_CHANGE_DATA_PROJECTION,
  POPULATION_CHANGE_DONG_GEOJSON_URL,
  type PopulationChangeSpaceMode,
  type PopulationChangeYearView,
} from './populationChangeConfig';
import { colorForChangeBreaks, colorForCountBreaks } from './populationChangeLegend';

const LAYER_ID = 'population-change-dong';

type Props = {
  enabled: boolean;
  spaceMode: PopulationChangeSpaceMode;
  yearView: PopulationChangeYearView;
  selectedDong: string | null;
  onSelectDong: (name: string | null) => void;
};

function fieldForYearView(yearView: PopulationChangeYearView): string {
  if (yearView === 'y2023') return '23말거주';
  if (yearView === 'y2025') return '25거주수';
  return '거주증감';
}

/**
 * 행정동 경계.
 * - 행정동 모드: 단계색 채움 + 라벨
 * - 격자 모드: 테두리·동이름만 (격자가 색을 담당)
 */
export function usePopulationChangeDongLayer({
  enabled,
  spaceMode,
  yearView,
  selectedDong,
  onSelectDong,
}: Props) {
  const mapContext = useMapContext();
  const mapRef = mapContext?.mapInstanceRef;
  const sourceRef = useRef(new VectorSource());
  const layerRef = useRef<VectorLayer<VectorSource> | null>(null);
  const onSelectRef = useRef(onSelectDong);
  onSelectRef.current = onSelectDong;
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    const map = mapRef?.current;
    if (!map) return;

    if (!layerRef.current) {
      layerRef.current = new VectorLayer({
        source: sourceRef.current,
        zIndex: GEOM_STACK_UI_ZINDEX_MIN + 9,
        properties: { id: LAYER_ID, geomStackSkip: true },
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
        const res = await fetch(withBasePath(POPULATION_CHANGE_DONG_GEOJSON_URL));
        if (!res.ok) throw new Error(`geojson ${res.status}`);
        const json = await res.json();
        if (cancelled) return;
        const features = new GeoJSON().readFeatures(json, {
          dataProjection: POPULATION_CHANGE_DATA_PROJECTION,
          featureProjection: map.getView().getProjection(),
        });
        sourceRef.current.clear();
        sourceRef.current.addFeatures(features);
        setLoaded(true);
        if (spaceMode === 'dong') {
          const extent = sourceRef.current.getExtent();
          if (extent && extent.every(Number.isFinite)) {
            map.getView().fit(extent, { padding: [48, 48, 48, 48], maxZoom: 14, duration: 400 });
          }
        }
      } catch (e) {
        console.warn('[populationChange] dong geojson load failed', e);
      }
    };
    void load();

    const clickKey = map.on('singleclick', (evt) => {
      if (spaceMode === 'grid') return;
      const hit = map.forEachFeatureAtPixel(evt.pixel, (f, lyr) => (lyr === layer ? f : undefined));
      if (!hit) {
        onSelectRef.current(null);
        return;
      }
      const name = String(hit.get('행정동명') ?? '') || null;
      onSelectRef.current(name);
    });

    return () => {
      cancelled = true;
      unByKey(clickKey);
      map.removeLayer(layer);
    };
  }, [enabled, mapRef, spaceMode]);

  useEffect(() => {
    if (!enabled || !loaded) return;
    const field = fieldForYearView(yearView);
    const layer = layerRef.current;
    if (!layer) return;

    layer.setStyle((feature) => {
      const f = feature as Feature<Geometry>;
      const name = String(f.get('행정동명') ?? '');
      const selected = selectedDong != null && selectedDong === name;
      const raw = Number(f.get(field));

      if (spaceMode === 'grid') {
        return new Style({
          fill: new Fill({ color: 'rgba(0,0,0,0)' }),
          stroke: new Stroke({
            color: 'rgba(80, 80, 80, 0.55)',
            width: 1.1,
          }),
          text: new Text({
            text: name,
            font: '600 12px sans-serif',
            fill: new Fill({ color: '#111827' }),
            stroke: new Stroke({ color: 'rgba(255,255,255,0.95)', width: 3.5 }),
            overflow: true,
          }),
        });
      }

      const fill =
        yearView === 'compare' ? colorForChangeBreaks(raw) : colorForCountBreaks(raw);
      return new Style({
        fill: new Fill({ color: fill ?? 'rgba(241, 245, 249, 0.35)' }),
        stroke: new Stroke({
          color: selected ? '#0f172a' : 'rgba(15, 23, 42, 0.5)',
          width: selected ? 2.5 : 1.2,
        }),
        text: new Text({
          text: name,
          font: selected ? '700 12px sans-serif' : '600 11px sans-serif',
          fill: new Fill({ color: '#0f172a' }),
          stroke: new Stroke({ color: 'rgba(255,255,255,0.92)', width: 3 }),
          overflow: true,
        }),
      });
    });
    layer.changed();
  }, [yearView, selectedDong, spaceMode, enabled, loaded]);
}
