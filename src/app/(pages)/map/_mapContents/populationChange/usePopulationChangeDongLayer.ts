'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import Feature from 'ol/Feature';
import GeoJSON from 'ol/format/GeoJSON';
import VectorLayer from 'ol/layer/Vector';
import VectorSource from 'ol/source/Vector';
import { unByKey } from 'ol/Observable';
import type { Geometry } from 'ol/geom';
import { Fill, Stroke, Style, Text } from 'ol/style';
import { GEOM_STACK_UI_ZINDEX_MIN } from '@/lib/mapLayerGeometryOrder';
import { useMapContext } from '../../_mapComponents/MapContext';
import '../../_mapComponents/config/projections';
import {
  POPULATION_CHANGE_DATA_PROJECTION,
  type PopulationGridView,
  type PopulationTopic,
} from './populationChangeConfig';
import { popChangeCall } from './populationChangeApi';
import {
  colorForChange,
  colorForDongCount,
  colorForRate,
} from './populationChangeLegend';
import { loadPopulationDongStats, dongTopicValue, type LayerDongStat } from './populationChangeLayerData';

export const POPULATION_CHANGE_DONG_LAYER_ID = 'population-change-dong';
const GRID_LAYER_ID = 'population-change-grid';
const TYPE_LAYER_ID = 'population-change-type';

type Props = {
  enabled: boolean;
  /** 윤곽만(격자 위) vs 행정동 면 색칠 */
  choropleth: boolean;
  topic: Exclude<PopulationTopic, 'settleType'> | null;
  gridView: PopulationGridView;
  selectedDongs: string[];
  onSelectDong: (name: string | null) => void;
  /** 선택 행정동으로 지도 이동 (격자 선택 시에는 끔) */
  autoFitSelected?: boolean;
  /** 행정동명 → 현재 조합 표시값 */
  valueByDongName?: Map<string, number>;
};

function metricKey(view: PopulationGridView): '2023' | '2025' | 'delta' | 'rate' {
  if (view === 'y2023') return '2023';
  if (view === 'y2025') return '2025';
  if (view === 'delta') return 'delta';
  return 'rate';
}

function formatDongMetric(n: number, view: PopulationGridView): string {
  if (view === 'rate') return `${n > 0 ? '+' : ''}${n.toFixed(1)}%`;
  if (view === 'delta') return `${n > 0 ? '+' : ''}${Math.round(n).toLocaleString('ko-KR')}`;
  return Math.round(n).toLocaleString('ko-KR');
}

/**
 * 행정동 경계·이름. 기본 라인은 연하게, 선택 시 강조.
 * 격자 모드에서도 클릭·패널 선택으로 강조 가능.
 */
export function usePopulationChangeDongLayer({
  enabled,
  choropleth,
  topic,
  gridView,
  selectedDongs,
  onSelectDong,
  autoFitSelected = true,
  valueByDongName,
}: Props) {
  const mapContext = useMapContext();
  const mapRef = mapContext?.mapInstanceRef;
  const sourceRef = useRef(new VectorSource());
  const layerRef = useRef<VectorLayer<VectorSource> | null>(null);
  const onSelectRef = useRef(onSelectDong);
  onSelectRef.current = onSelectDong;
  const choroplethRef = useRef(choropleth);
  choroplethRef.current = choropleth;
  const [loaded, setLoaded] = useState(false);
  const [dongStats, setDongStats] = useState<LayerDongStat[]>([]);
  const lastFitChoroplethRef = useRef(false);
  const selectedSet = useMemo(() => new Set(selectedDongs), [selectedDongs]);

  useEffect(() => {
    const map = mapRef?.current;
    if (!map) return;

    if (!layerRef.current) {
      layerRef.current = new VectorLayer({
        source: sourceRef.current,
        zIndex: GEOM_STACK_UI_ZINDEX_MIN + (choropleth ? 9 : 11),
        properties: { id: POPULATION_CHANGE_DONG_LAYER_ID, geomStackSkip: true },
        updateWhileAnimating: false,
        updateWhileInteracting: false,
      });
    }
    const layer = layerRef.current;
    /** 격자 모드에서는 격자 위에 행정동 이름·연한 경계를 올림 */
    layer.setZIndex(GEOM_STACK_UI_ZINDEX_MIN + (choropleth ? 9 : 11));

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
        const json = await popChangeCall<{ type: string; features: unknown[] }>('loadDongGeojson');
        if (cancelled) return;
        const features = new GeoJSON().readFeatures(json, {
          dataProjection: POPULATION_CHANGE_DATA_PROJECTION,
          featureProjection: map.getView().getProjection(),
        });
        sourceRef.current.clear();
        sourceRef.current.addFeatures(features);
        setLoaded(true);
      } catch (e) {
        console.warn('[populationChange] dong geojson load failed', e);
      }
    };
    void load();

    const clickKey = map.on('singleclick', (evt) => {
      /** 격자 모드 — 행정동 클릭 선택 안 함. 격자가 먼저 처리 */
      if (!choroplethRef.current) return;

      const hitCell = map.forEachFeatureAtPixel(
        evt.pixel,
        (_f, lyr) => {
          const id = lyr?.get?.('id');
          return id === GRID_LAYER_ID || id === TYPE_LAYER_ID ? true : undefined;
        },
        { hitTolerance: 2 }
      );
      // 격자·유형 셀을 누른 경우 — 해당 레이어가 처리
      if (hitCell) return;

      const hit = map.forEachFeatureAtPixel(evt.pixel, (f, lyr) =>
        lyr === layer ? f : undefined
      );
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
  }, [enabled, mapRef, choropleth]);

  useEffect(() => {
    if (!enabled || !loaded || !choropleth) {
      if (!choropleth) lastFitChoroplethRef.current = false;
      return;
    }
    if (lastFitChoroplethRef.current) return;
    const map = mapRef?.current;
    if (!map) return;
    const extent = sourceRef.current.getExtent();
    if (extent && extent.every(Number.isFinite)) {
      map.getView().fit(extent, { padding: [56, 56, 56, 56], maxZoom: 14, duration: 400 });
      lastFitChoroplethRef.current = true;
    }
  }, [enabled, loaded, choropleth, mapRef]);

  useEffect(() => {
    if (!autoFitSelected || !enabled || !loaded || selectedDongs.length === 0) return;
    const map = mapRef?.current;
    if (!map) return;
    const feats = sourceRef.current
      .getFeatures()
      .filter((ft) => selectedSet.has(String(ft.get('행정동명') ?? '')));
    if (!feats.length) return;
    const tmp = new VectorSource({ features: feats });
    const ext = tmp.getExtent();
    if (ext && ext.every(Number.isFinite)) {
      map.getView().fit(ext, { padding: [80, 80, 80, 80], maxZoom: 15, duration: 350 });
    }
  }, [autoFitSelected, enabled, loaded, selectedDongs, selectedSet, mapRef]);

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    void loadPopulationDongStats()
      .then((rows) => {
        if (!cancelled) setDongStats(rows);
      })
      .catch(() => {
        if (!cancelled) setDongStats([]);
      });
    return () => {
      cancelled = true;
    };
  }, [enabled]);

  useEffect(() => {
    if (!enabled || !loaded) return;
    const layer = layerRef.current;
    if (!layer) return;

    const byName = new Map(dongStats.map((r) => [r.name, r]));

    layer.setStyle((feature) => {
      const f = feature as Feature<Geometry>;
      const name = String(f.get('행정동명') ?? '');
      const selected = selectedSet.has(name);
      const row = byName.get(name);

      /** 격자 지도표현 — 이름은 유지하고 경계선은 연하게 */
      if (!choropleth) {
        return new Style({
          fill: new Fill({
            color: 'rgba(0,0,0,0)',
          }),
          stroke: new Stroke({
            color: selected ? 'rgba(15, 23, 42, 0.28)' : 'rgba(71, 85, 105, 0.22)',
            width: selected ? 1.3 : 0.9,
          }),
          text: new Text({
            text: name,
            font: selected ? '700 12px sans-serif' : '500 11px sans-serif',
            fill: new Fill({
              color: selected ? '#0f172a' : 'rgba(15, 23, 42, 0.75)',
            }),
            stroke: new Stroke({
              color: 'rgba(255,255,255,0.95)',
              width: selected ? 3.5 : 2.5,
            }),
            overflow: true,
          }),
        });
      }

      let fill = 'rgba(0,0,0,0)';
      let value: number | null = null;
      if (topic) {
        if (valueByDongName?.has(name)) value = valueByDongName.get(name)!;
        else if (row) value = dongTopicValue(row, topic, metricKey(gridView));
        if (value != null && Number.isFinite(value)) {
          if (gridView === 'y2023' || gridView === 'y2025') {
            fill = colorForDongCount(topic, value) ?? 'rgba(226,232,240,0.45)';
          } else if (gridView === 'delta') {
            fill = colorForChange(topic, value);
          } else {
            fill = colorForRate(value);
          }
        }
      }

      const metricText =
        value != null && Number.isFinite(value) && value !== 0
          ? formatDongMetric(value, gridView)
          : '';
      const label = metricText ? `${name}\n${metricText}` : name;

      return new Style({
        fill: new Fill({ color: fill }),
        stroke: new Stroke({
          color: selected ? 'rgba(15, 23, 42, 0.92)' : 'rgba(15, 23, 42, 0.35)',
          width: selected ? 2.6 : 1,
        }),
        text: new Text({
          text: label,
          font: selected ? '700 12px sans-serif' : '600 11px sans-serif',
          fill: new Fill({
            color: selected ? '#0f172a' : 'rgba(15, 23, 42, 0.85)',
          }),
          stroke: new Stroke({
            color: 'rgba(255,255,255,0.95)',
            width: selected ? 3.5 : 3,
          }),
          textAlign: 'center',
          textBaseline: 'middle',
          overflow: true,
        }),
      });
    });
    layer.changed();
  }, [enabled, loaded, choropleth, topic, gridView, selectedSet, dongStats, valueByDongName]);
}
