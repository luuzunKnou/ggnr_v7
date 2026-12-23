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
  type PopulationTopic,
} from './populationChangeConfig';
import { popChangeCall } from './populationChangeApi';
import { colorForChange, colorForCount, colorForRate } from './populationChangeLegend';
import { findRelatedDongNames } from './populationChangeDongRelate';
import { POPULATION_CHANGE_DONG_LAYER_ID } from './usePopulationChangeDongLayer';

const LAYER_ID = 'population-change-grid';

/** 화면에 보이는 격자 중, 축소할수록 절대값이 큰 숫자만 남긴다 */
function gridLabelBudget(zoom: number): number {
  if (zoom >= 16) return Number.POSITIVE_INFINITY;
  if (zoom >= 15.2) return 420;
  if (zoom >= 14.2) return 160;
  if (zoom >= 13.2) return 64;
  return 28;
}

type Props = {
  enabled: boolean;
  topic: Exclude<PopulationTopic, 'settleType'>;
  gridView: PopulationGridView;
  selectedGridCd: string | null;
  onSelectGrid: (gridCd: string | null, dongs?: string[] | string | null) => void;
  /** gid → 현재 조합 표시값 (없으면 geojson 기본 필드) */
  valueByGridId?: Map<string, number>;
  /** 지정 시 해당 격자만 표시 (행정동 선택 후 상세 범위) */
  allowedGids?: Set<string> | null;
};

export function usePopulationChangeGridLayer({
  enabled,
  topic,
  gridView,
  selectedGridCd,
  onSelectGrid,
  valueByGridId,
  allowedGids = null,
}: Props) {
  const mapContext = useMapContext();
  const mapRef = mapContext?.mapInstanceRef;
  const sourceRef = useRef(new VectorSource());
  const layerRef = useRef<VectorLayer<VectorSource> | null>(null);
  const onSelectRef = useRef(onSelectGrid);
  onSelectRef.current = onSelectGrid;
  const allowedGidsRef = useRef(allowedGids);
  const [loadedUrl, setLoadedUrl] = useState<string | null>(null);
  const fitOnceRef = useRef<string | null>(null);

  useEffect(() => {
    allowedGidsRef.current = allowedGids;
  }, [allowedGids]);

  useEffect(() => {
    const map = mapRef?.current;
    if (!map) return;

    if (!layerRef.current) {
      layerRef.current = new VectorLayer({
        source: sourceRef.current,
        /** 행정동(+9)보다 위 — 격자 모드 클릭·표시 우선 */
        zIndex: GEOM_STACK_UI_ZINDEX_MIN + 10,
        properties: { id: LAYER_ID, geomStackSkip: true },
        declutter: true,
        updateWhileAnimating: false,
        updateWhileInteracting: false,
        renderOrder: (a, b) => Number(b.get('_mag') ?? 0) - Number(a.get('_mag') ?? 0),
      });
    }
    const layer = layerRef.current;
    layer.setZIndex(GEOM_STACK_UI_ZINDEX_MIN + 10);

    if (!enabled) {
      map.removeLayer(layer);
      return;
    }
    if (!map.getLayers().getArray().includes(layer)) map.addLayer(layer);

    const clickKey = map.on('singleclick', (evt) => {
      const hit = map.forEachFeatureAtPixel(
        evt.pixel,
        (f, lyr) => (lyr === layer ? f : undefined),
        { hitTolerance: 2 }
      );
      if (!hit) {
        onSelectRef.current(null);
        return;
      }
      const gid = String(hit.get('gid') ?? '') || null;
      if (!gid) {
        onSelectRef.current(null);
        return;
      }
      const allowed = allowedGidsRef.current;
      if (allowed && !allowed.has(gid)) {
        onSelectRef.current(null);
        return;
      }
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
      const propDong = hit.get('dong');
      const fromProp = typeof propDong === 'string' && propDong.trim() ? [propDong.trim()] : [];
      onSelectRef.current(gid, [...new Set([...fromProp, ...related])]);
    });

    return () => {
      unByKey(clickKey);
      map.removeLayer(layer);
    };
  }, [enabled, mapRef]);

  useEffect(() => {
    if (!enabled) return;
    const map = mapRef?.current;
    if (!map) return;

    const loadKey = `db:${topic}`;
    if (loadedUrl === loadKey && sourceRef.current.getFeatures().length > 0) return;

    let cancelled = false;
    const load = async () => {
      try {
        const json = await popChangeCall<{ type: string; features: unknown[] }>('loadGridGeojson', {
          topic,
        });
        if (cancelled) return;
        const features = new GeoJSON().readFeatures(json, {
          dataProjection: POPULATION_CHANGE_DATA_PROJECTION,
          featureProjection: map.getView().getProjection(),
        });
        sourceRef.current.clear();
        sourceRef.current.addFeatures(features);
        setLoadedUrl(loadKey);
        /** 격자 선택으로 켠 경우는 선택 fit 이펙트가 담당 — 전체 extent 맞추기 생략 */
        if (fitOnceRef.current !== loadKey && !selectedGridCd) {
          const extent = sourceRef.current.getExtent();
          if (extent && extent.every(Number.isFinite)) {
            map.getView().fit(extent, { padding: [56, 56, 56, 56], maxZoom: 14, duration: 400 });
          }
          fitOnceRef.current = loadKey;
        } else if (selectedGridCd) {
          fitOnceRef.current = loadKey;
        }
      } catch (e) {
        console.warn('[populationChange] grid load failed', topic, e);
      }
    };
    void load();

    return () => {
      cancelled = true;
    };
  }, [enabled, mapRef, topic, loadedUrl]);

  useEffect(() => {
    if (!enabled || loadedUrl == null || !selectedGridCd) return;
    const map = mapRef?.current;
    if (!map) return;
    const feat = sourceRef.current
      .getFeatures()
      .find((ft) => String(ft.get('gid') ?? '') === selectedGridCd);
    const ext = feat?.getGeometry()?.getExtent();
    if (ext && ext.every(Number.isFinite)) {
      map.getView().fit(ext, { padding: [100, 100, 100, 100], maxZoom: 16, duration: 350 });
    }
  }, [enabled, loadedUrl, selectedGridCd, mapRef]);

  /** 지도표현 «격자» + 행정동 선택 시 — 해당 동 격자 범위로 이동 */
  useEffect(() => {
    if (!enabled || loadedUrl == null || selectedGridCd) return;
    if (!allowedGids || allowedGids.size === 0) return;
    const map = mapRef?.current;
    if (!map) return;
    const feats = sourceRef.current
      .getFeatures()
      .filter((ft) => allowedGids.has(String(ft.get('gid') ?? '')));
    if (!feats.length) return;
    const tmp = new VectorSource({ features: feats });
    const ext = tmp.getExtent();
    if (ext && ext.every(Number.isFinite)) {
      map.getView().fit(ext, { padding: [80, 80, 80, 80], maxZoom: 15, duration: 350 });
    }
  }, [enabled, loadedUrl, allowedGids, selectedGridCd, mapRef]);

  useEffect(() => {
    if (!enabled || loadedUrl == null) return;
    const map = mapRef?.current;
    const layer = layerRef.current;
    if (!map || !layer) return;

    const readValue = (f: Feature<Geometry>, gid: string): { value: number | null; fill: string | null } => {
      if (valueByGridId && valueByGridId.has(gid)) {
        const value = valueByGridId.get(gid)!;
        if (gridView === 'delta') return { value, fill: colorForChange(topic, value) };
        if (gridView === 'rate') return { value, fill: colorForRate(value) };
        return { value, fill: colorForCount(topic, value) };
      }
      const v2023 = Number(f.get('v2023'));
      const v2025 = Number(f.get('v2025'));
      const delta = Number(f.get('delta'));
      const rate = f.get('rate');
      if (gridView === 'y2023') {
        const value = Number.isFinite(v2023) ? v2023 : null;
        return { value, fill: value != null ? colorForCount(topic, value) : null };
      }
      if (gridView === 'y2025') {
        const value = Number.isFinite(v2025) ? v2025 : null;
        return { value, fill: value != null ? colorForCount(topic, value) : null };
      }
      if (gridView === 'delta') {
        const value = Number.isFinite(delta) ? delta : null;
        return { value, fill: value != null ? colorForChange(topic, value) : null };
      }
      const r = typeof rate === 'number' ? rate : Number(rate);
      const value = Number.isFinite(r) ? r : null;
      return { value, fill: value != null ? colorForRate(value) : null };
    };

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

      /** 겹치면 절대값이 큰 라벨이 먼저 남도록 순위 */
      const ranked: { gid: string; abs: number }[] = [];
      const magByGid = new Map<string, number>();
      for (const f of inView) {
        const gid = String(f.get('gid') ?? '');
        if (!gid || (allowedGids && !allowedGids.has(gid))) continue;
        const selected = selectedGridCd != null && selectedGridCd === gid;
        const { value } = readValue(f, gid);
        const abs = value != null && Number.isFinite(value) ? Math.abs(value) : 0;
        magByGid.set(gid, (selected ? 1_000_000_000 : 0) + abs);
        if (!selected && abs === 0) continue;
        ranked.push({ gid, abs: selected ? Number.POSITIVE_INFINITY : abs });
      }
      ranked.sort((a, b) => b.abs - a.abs);
      const budget = gridLabelBudget(zoom);
      const showGids = new Set<string>();
      const n = Math.min(ranked.length, budget);
      for (let i = 0; i < n; i++) showGids.add(ranked[i]!.gid);
      for (const f of inView) {
        const gid = String(f.get('gid') ?? '');
        f.set('_mag', magByGid.get(gid) ?? 0, true);
      }
      layer.setRenderOrder((a, b) => Number(b.get('_mag') ?? 0) - Number(a.get('_mag') ?? 0));

      layer.setStyle((feature) => {
        const f = feature as Feature<Geometry>;
        const gid = String(f.get('gid') ?? '');
        if (allowedGids && !allowedGids.has(gid)) {
          return new Style({
            fill: new Fill({ color: 'rgba(0,0,0,0)' }),
            stroke: new Stroke({ color: 'rgba(0,0,0,0)', width: 0 }),
          });
        }
        const selected = selectedGridCd != null && selectedGridCd === gid;
        const { value, fill } = readValue(f, gid);

        if (!fill || value == null || !Number.isFinite(value)) {
          return new Style({
            fill: new Fill({ color: 'rgba(0,0,0,0)' }),
            stroke: new Stroke({ color: 'rgba(0,0,0,0)', width: 0 }),
          });
        }

        let label = '';
        const showLabel = selected || (value !== 0 && showGids.has(gid));
        if (showLabel) {
          if (gridView === 'rate') label = `${value > 0 ? '+' : ''}${value.toFixed(0)}%`;
          else if (gridView === 'delta')
            label = `${value > 0 ? '+' : ''}${Math.round(value)}`;
          else label = String(Math.round(value));
        }

        return new Style({
          fill: new Fill({ color: fill }),
          stroke: new Stroke({
            color: selected
              ? 'rgba(15, 23, 42, 0.95)'
              : value === 0
                ? 'rgba(255,255,255,0.1)'
                : 'rgba(255,255,255,0.28)',
            width: selected ? 2.2 : 0.35,
          }),
          text: label
            ? new Text({
                text: label,
                font: selected ? '700 10px sans-serif' : '600 9px sans-serif',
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
  }, [enabled, loadedUrl, topic, gridView, selectedGridCd, valueByGridId, allowedGids, mapRef]);
}
