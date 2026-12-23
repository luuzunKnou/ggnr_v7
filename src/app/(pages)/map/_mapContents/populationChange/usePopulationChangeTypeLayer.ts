'use client';

import { useEffect, useRef, useState } from 'react';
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
  type PopulationSpatialTypeId,
} from './populationChangeConfig';
import { popChangeCall } from './populationChangeApi';
import { colorForTypeId, colorForTypeRank } from './populationChangeLegend';
import { settleMetricFromGeoProps } from './populationChangeMockData';
import { findRelatedDongNames } from './populationChangeDongRelate';
import { POPULATION_CHANGE_DONG_LAYER_ID } from './usePopulationChangeDongLayer';

const LAYER_ID = 'population-change-type';
const MAIN_STROKE = 'rgba(30, 64, 175, 0.95)';

/** 축소 시 대표만. 확대할수록 후보 중 수치가 큰 격자 숫자를 더 붙인다 */
function typeCandidateBudget(zoom: number): number {
  if (zoom >= 16) return Number.POSITIVE_INFINITY;
  if (zoom >= 15.2) return 220;
  if (zoom >= 14.2) return 70;
  return 0;
}

function formatSettleLabel(n: number, view: PopulationGridView): string {
  if (view === 'rate') return `${n > 0 ? '+' : ''}${n.toFixed(0)}%`;
  if (view === 'delta') return `${n > 0 ? '+' : ''}${Math.round(n)}`;
  return String(Math.round(n));
}

type Props = {
  enabled: boolean;
  selectedType: PopulationSpatialTypeId | null;
  selectedGridCd: string | null;
  gridView: PopulationGridView;
  onSelectGrid: (gridCd: string | null, dongs?: string[] | string | null) => void;
};

/** 정주유형 후보 격자 — 유형 색·순위 명암 + 조회지표 라벨 */
export function usePopulationChangeTypeLayer({
  enabled,
  selectedType,
  selectedGridCd,
  gridView,
  onSelectGrid,
}: Props) {
  const mapContext = useMapContext();
  const mapRef = mapContext?.mapInstanceRef;
  const sourceRef = useRef(new VectorSource());
  const layerRef = useRef<VectorLayer<VectorSource> | null>(null);
  const onSelectRef = useRef(onSelectGrid);
  onSelectRef.current = onSelectGrid;
  const selectedTypeRef = useRef(selectedType);
  selectedTypeRef.current = selectedType;
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    const map = mapRef?.current;
    if (!map) return;

    if (!layerRef.current) {
      layerRef.current = new VectorLayer({
        source: sourceRef.current,
        zIndex: GEOM_STACK_UI_ZINDEX_MIN + 8,
        properties: { id: LAYER_ID, geomStackSkip: true },
        updateWhileAnimating: false,
        updateWhileInteracting: false,
        declutter: true,
        renderOrder: (a, b) => {
          const aMain = String(a.get('main_yn') ?? '').toUpperCase() === 'Y' ? 1 : 0;
          const bMain = String(b.get('main_yn') ?? '').toUpperCase() === 'Y' ? 1 : 0;
          if (aMain !== bMain) return bMain - aMain;
          return Number(b.get('_mag') ?? 0) - Number(a.get('_mag') ?? 0);
        },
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
        const json = await popChangeCall<{ type: string; features: unknown[] }>('loadTypeGeojson');
        if (cancelled) return;
        const features = new GeoJSON().readFeatures(json, {
          dataProjection: POPULATION_CHANGE_DATA_PROJECTION,
          featureProjection: map.getView().getProjection(),
        });
        sourceRef.current.clear();
        sourceRef.current.addFeatures(features);
        setLoaded(true);
      } catch (e) {
        console.warn('[populationChange] type geojson load failed', e);
      }
    };
    void load();

    const clickKey = map.on('singleclick', (evt) => {
      const hit = map.forEachFeatureAtPixel(evt.pixel, (f, lyr) => (lyr === layer ? f : undefined));
      if (!hit) {
        onSelectRef.current(null);
        return;
      }
      const typeCd = String(hit.get('type_cd') ?? '');
      const curType = selectedTypeRef.current;
      if (curType && typeCd !== curType) {
        onSelectRef.current(null);
        return;
      }
      const gridCd = String(hit.get('grid_cd') ?? '') || null;
      if (!gridCd) {
        onSelectRef.current(null);
        return;
      }
      const adm = String(hit.get('adm_dong') ?? '').trim();
      const dongLyr = map
        .getLayers()
        .getArray()
        .find((l) => l.get?.('id') === POPULATION_CHANGE_DONG_LAYER_ID) as
        | VectorLayer<VectorSource>
        | undefined;
      const related = findRelatedDongNames(
        dongLyr?.getSource() ?? null,
        (hit.getGeometry() as Geometry | null | undefined) ?? null
      );
      const dongs = [...new Set([...(adm ? [adm] : []), ...related])];
      onSelectRef.current(gridCd, dongs);
    });

    return () => {
      cancelled = true;
      unByKey(clickKey);
      map.removeLayer(layer);
    };
  }, [enabled, mapRef]);

  useEffect(() => {
    if (!enabled || !loaded) return;
    const map = mapRef?.current;
    const layer = layerRef.current;
    if (!map || !layer) return;

    const applyStyle = () => {
      const zoom = map.getView().getZoom() ?? 14;
      const size = map.getSize();
      const extent = size && size[0] > 0 ? map.getView().calculateExtent(size) : null;
      const inView: Feature<Geometry>[] = [];
      if (extent && extent.every(Number.isFinite)) {
        sourceRef.current.forEachFeatureInExtent(extent, (ft) => {
          inView.push(ft as Feature<Geometry>);
        });
      } else {
        inView.push(...(sourceRef.current.getFeatures() as Feature<Geometry>[]));
      }

      const candidates: { key: string; abs: number }[] = [];
      for (const f of inView) {
        const gridCd = String(f.get('grid_cd') ?? '');
        const typeCd = String(f.get('type_cd') ?? '');
        const key = `${typeCd}|${gridCd}`;
        const isMain = String(f.get('main_yn') ?? '').toUpperCase() === 'Y';
        const hidden = Boolean(selectedType && typeCd !== selectedType);
        const metric = hidden
          ? null
          : settleMetricFromGeoProps(typeCd, gridView, (prop) => f.get(prop));
        const abs = metric != null && Number.isFinite(metric) ? Math.abs(metric) : 0;
        const selected = selectedGridCd != null && selectedGridCd === gridCd;
        f.set('_mag', (isMain ? 1_000_000 : 0) + (selected ? 1_000_000_000 : 0) + abs, true);
        if (hidden || metric == null || !Number.isFinite(metric)) continue;
        if (isMain || selected) continue;
        if (abs === 0) continue;
        candidates.push({ key, abs });
      }
      candidates.sort((a, b) => b.abs - a.abs);
      const extra = typeCandidateBudget(zoom);
      const extraKeys = new Set<string>();
      const n = Math.min(candidates.length, extra);
      for (let i = 0; i < n; i++) extraKeys.add(candidates[i]!.key);

      layer.setStyle((feature) => {
        const f = feature as Feature<Geometry>;
        const gridCd = String(f.get('grid_cd') ?? '');
        const typeCd = String(f.get('type_cd') ?? '');
        const rank = Number(f.get('rank') ?? 999);
        const isMain = String(f.get('main_yn') ?? '').toUpperCase() === 'Y';
        const selected = selectedGridCd != null && selectedGridCd === gridCd;
        const key = `${typeCd}|${gridCd}`;

        if (selectedType && typeCd !== selectedType) {
          return new Style({
            fill: new Fill({ color: 'rgba(0,0,0,0)' }),
            stroke: new Stroke({ color: 'rgba(0,0,0,0)', width: 0 }),
          });
        }

        /** 전체: 유형 색. 유형 선택: 순위 명암 + 대표 굵은 테두리. 라벨은 조회지표 */
        const overview = !selectedType;
        const fill = overview ? colorForTypeId(typeCd) : colorForTypeRank(typeCd, rank);
        const metric = settleMetricFromGeoProps(typeCd, gridView, (prop) => f.get(prop));

        let label = '';
        if (metric != null && Number.isFinite(metric)) {
          const showLabel = selected || (isMain && metric !== 0) || extraKeys.has(key);
          if (showLabel) label = formatSettleLabel(metric, gridView);
        }

        return new Style({
          fill: new Fill({ color: fill }),
          stroke: new Stroke({
            color: selected
              ? '#0f172a'
              : !overview && isMain
                ? MAIN_STROKE
                : 'rgba(255,255,255,0.45)',
            width: selected ? 3 : !overview && isMain ? 2.6 : 0.6,
          }),
          text: label
            ? new Text({
                text: label,
                font: selected || isMain ? '700 10px sans-serif' : '600 9px sans-serif',
                fill: new Fill({ color: '#0f172a' }),
                stroke: new Stroke({ color: 'rgba(255,255,255,0.9)', width: 2.5 }),
                overflow: true,
                padding: [1, 2, 1, 2],
              })
            : undefined,
        });
      });
      layer.changed();
    };

    applyStyle();
    const resolutionKey = map.getView().on('change:resolution', applyStyle);
    const moveKey = map.on('moveend', applyStyle);
    return () => {
      unByKey(resolutionKey);
      unByKey(moveKey);
    };
  }, [enabled, loaded, selectedType, selectedGridCd, gridView, mapRef]);

  useEffect(() => {
    if (!enabled || !loaded) return;
    const map = mapRef?.current;
    if (!map) return;

    if (selectedGridCd) {
      const feats = sourceRef.current
        .getFeatures()
        .filter((ft) => ft.get('grid_cd') === selectedGridCd);
      if (feats.length === 1) {
        const ext = feats[0].getGeometry()?.getExtent();
        if (ext && ext.every(Number.isFinite)) {
          map.getView().fit(ext, { padding: [120, 120, 120, 120], maxZoom: 16, duration: 400 });
        }
      }
      return;
    }

    const feats = selectedType
      ? sourceRef.current.getFeatures().filter((ft) => ft.get('type_cd') === selectedType)
      : sourceRef.current.getFeatures();
    if (feats.length) {
      const tmp = new VectorSource({ features: feats });
      const extent = tmp.getExtent();
      if (extent && extent.every(Number.isFinite)) {
        map.getView().fit(extent, { padding: [64, 64, 64, 64], maxZoom: 15, duration: 400 });
      }
    }
  }, [enabled, loaded, selectedType, selectedGridCd, mapRef]);
}
