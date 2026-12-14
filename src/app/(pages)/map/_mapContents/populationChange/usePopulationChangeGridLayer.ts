'use client';

import { useEffect, useRef, useState } from 'react';
import Feature from 'ol/Feature';
import GeoJSON from 'ol/format/GeoJSON';
import VectorLayer from 'ol/layer/Vector';
import VectorSource from 'ol/source/Vector';
import { unByKey } from 'ol/Observable';
import type { Geometry } from 'ol/geom';
import { Fill, Stroke, Style } from 'ol/style';
import { withBasePath } from '@/lib/basePath';
import { GEOM_STACK_UI_ZINDEX_MIN } from '@/lib/mapLayerGeometryOrder';
import { useMapContext } from '../../_mapComponents/MapContext';
import '../../_mapComponents/config/projections';
import {
  POPULATION_CHANGE_DATA_PROJECTION,
  gridUrlForTopic,
  type PopulationGridView,
  type PopulationTopic,
} from './populationChangeConfig';
import { colorForChange, colorForCount, colorForRate } from './populationChangeLegend';
import { findRelatedDongNames } from './populationChangeDongRelate';
import { POPULATION_CHANGE_DONG_LAYER_ID } from './usePopulationChangeDongLayer';

const LAYER_ID = 'population-change-grid';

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
  const [loadedUrl, setLoadedUrl] = useState<string | null>(null);
  const fitOnceRef = useRef<string | null>(null);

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

    const clickKey = map.on('singleclick', (evt) => {
      const hit = map.forEachFeatureAtPixel(evt.pixel, (f, lyr) =>
        lyr === layer ? f : undefined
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

    const url = gridUrlForTopic(topic);
    if (!url) return;
    if (loadedUrl === url && sourceRef.current.getFeatures().length > 0) return;

    let cancelled = false;
    const load = async () => {
      try {
        const res = await fetch(withBasePath(url));
        if (!res.ok) throw new Error(`grid ${res.status}`);
        const json = await res.json();
        if (cancelled) return;
        const features = new GeoJSON().readFeatures(json, {
          dataProjection: POPULATION_CHANGE_DATA_PROJECTION,
          featureProjection: map.getView().getProjection(),
        });
        sourceRef.current.clear();
        sourceRef.current.addFeatures(features);
        setLoadedUrl(url);
        /** 격자 선택으로 켠 경우는 선택 fit 이펙트가 담당 — 전체 extent 맞추기 생략 */
        if (fitOnceRef.current !== url && !selectedGridCd) {
          const extent = sourceRef.current.getExtent();
          if (extent && extent.every(Number.isFinite)) {
            map.getView().fit(extent, { padding: [56, 56, 56, 56], maxZoom: 14, duration: 400 });
          }
          fitOnceRef.current = url;
        } else if (selectedGridCd) {
          fitOnceRef.current = url;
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
    const layer = layerRef.current;
    if (!layer) return;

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

      let fill: string | null = null;
      if (valueByGridId && valueByGridId.has(gid)) {
        const value = valueByGridId.get(gid)!;
        if (gridView === 'delta') fill = colorForChange(topic, value);
        else if (gridView === 'rate') fill = colorForRate(value);
        else fill = colorForCount(topic, value);
      } else {
        const v2023 = Number(f.get('v2023'));
        const v2025 = Number(f.get('v2025'));
        const delta = Number(f.get('delta'));
        const rate = f.get('rate');
        if (gridView === 'y2023') fill = colorForCount(topic, v2023);
        else if (gridView === 'y2025') fill = colorForCount(topic, v2025);
        else if (gridView === 'delta') {
          fill = Number.isFinite(delta) ? colorForChange(topic, delta) : null;
        } else {
          const r = typeof rate === 'number' ? rate : Number(rate);
          fill = Number.isFinite(r) ? colorForRate(r) : null;
        }
      }

      if (!fill) {
        return new Style({
          fill: new Fill({ color: 'rgba(0,0,0,0)' }),
          stroke: new Stroke({ color: 'rgba(0,0,0,0)', width: 0 }),
        });
      }
      return new Style({
        fill: new Fill({ color: fill }),
        stroke: new Stroke({
          color: selected ? 'rgba(15, 23, 42, 0.95)' : 'rgba(255,255,255,0.28)',
          width: selected ? 2.2 : 0.35,
        }),
      });
    });
    layer.changed();
  }, [enabled, loadedUrl, topic, gridView, selectedGridCd, valueByGridId, allowedGids]);
}
