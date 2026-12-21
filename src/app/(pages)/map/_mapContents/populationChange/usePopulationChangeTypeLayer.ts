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
  POPULATION_CHANGE_TYPE_GEOJSON_URL,
  type PopulationSpatialTypeId,
} from './populationChangeConfig';
import { colorForTypeId, colorForTypeRank } from './populationChangeLegend';
import { findRelatedDongNames } from './populationChangeDongRelate';
import { POPULATION_CHANGE_DONG_LAYER_ID } from './usePopulationChangeDongLayer';

const LAYER_ID = 'population-change-type';
const MAIN_STROKE = 'rgba(30, 64, 175, 0.95)';

type Props = {
  enabled: boolean;
  selectedType: PopulationSpatialTypeId | null;
  selectedGridCd: string | null;
  onSelectGrid: (gridCd: string | null, dongs?: string[] | string | null) => void;
};

/** 정주유형 후보 격자 — 유형 내 순위 3단계 명암 + 본문 대표 굵은 테두리·라벨 */
export function usePopulationChangeTypeLayer({
  enabled,
  selectedType,
  selectedGridCd,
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
        declutter: false,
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
        const res = await fetch(withBasePath(POPULATION_CHANGE_TYPE_GEOJSON_URL));
        if (!res.ok) throw new Error(`type geojson ${res.status}`);
        const json = await res.json();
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
    const layer = layerRef.current;
    if (!layer) return;

    layer.setStyle((feature) => {
      const f = feature as Feature<Geometry>;
      const gridCd = String(f.get('grid_cd') ?? '');
      const typeCd = String(f.get('type_cd') ?? '');
      const rank = Number(f.get('rank') ?? 999);
      const isMain = String(f.get('main_yn') ?? '').toUpperCase() === 'Y';
      const selected = selectedGridCd != null && selectedGridCd === gridCd;

      if (selectedType && typeCd !== selectedType) {
        return new Style({
          fill: new Fill({ color: 'rgba(0,0,0,0)' }),
          stroke: new Stroke({ color: 'rgba(0,0,0,0)', width: 0 }),
        });
      }

      /** 전체: 유형 색만. 유형 선택: 순위 명암 + 대표 굵은 테두리(라벨 없음) */
      const overview = !selectedType;
      const fill = overview ? colorForTypeId(typeCd) : colorForTypeRank(typeCd, rank);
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
      });
    });
    layer.changed();
  }, [enabled, loaded, selectedType, selectedGridCd]);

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
