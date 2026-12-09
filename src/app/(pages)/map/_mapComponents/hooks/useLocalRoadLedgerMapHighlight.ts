'use client';

import { useEffect, useRef, useState } from 'react';
import '../config/projections';
import VectorSource from 'ol/source/Vector';
import VectorLayer from 'ol/layer/Vector';
import GeoJSONFormat from 'ol/format/GeoJSON';
import { buffer as bufferExtent } from 'ol/extent';
import { useMapContext } from '../MapContext';
import { fitMapToExtent3857, prepareMapForPanelAwareNavigation } from '../config/mapAutoNavigation';
import { compareFeaturesByGeometryStackOrder } from '@/lib/mapLayerGeometryOrder';
import {
  createDataQuerySelectionRowHighlightStyle,
  DATA_QUERY_SELECTION_PULSE_STEP,
  insertLayerBelowServiceLayer,
} from '@/lib/mapDataQueryMapHighlight';
import { MAP_AUTO_NAV_MAX_ZOOM } from '../config/mapDefaults';

const GEOM_KEY_CANDIDATES = ['geom', 'geometry', 'the_geom', 'wkb_geometry', 'shape'];

function looksLikeGeoJsonGeometry(v: unknown): v is Record<string, unknown> & { type: unknown } {
  if (!v || typeof v !== 'object' || !('type' in v)) return false;
  const t = (v as { type?: unknown }).type;
  if (typeof t !== 'string') return false;
  if (t === 'GeometryCollection') return 'geometries' in v;
  return 'coordinates' in v;
}

function getGeomJsonFromRow(row: Record<string, unknown>): unknown {
  const keys = Object.keys(row);
  const byName = keys.find((k) => GEOM_KEY_CANDIDATES.includes(k.toLowerCase()));
  const key = byName ?? keys.find((k) => looksLikeGeoJsonGeometry(row[k]));
  if (!key) return null;
  const g = row[key];
  if (g == null) return null;
  let geom: unknown = g;
  if (typeof g === 'string') {
    try {
      geom = JSON.parse(g) as unknown;
    } catch {
      return null;
    }
  }
  if (!looksLikeGeoJsonGeometry(geom)) return null;
  return geom;
}

function pickIdentifyGidFromRow(row: Record<string, unknown> | null): number | null {
  if (!row) return null;
  const raw = row.gid ?? row.GID;
  const n = typeof raw === 'string' ? parseInt(raw, 10) : Number(raw);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : null;
}

const DATA_QUERY_HIGHLIGHT_FIT_PADDING = [80, 80, 80, 80] as const;
const DATA_QUERY_HIGHLIGHT_MAX_ZOOM = Math.min(16, MAP_AUTO_NAV_MAX_ZOOM);
const FACILITY_LIST_FIT_PADDING = [40, 40, 40, 40] as const;
const FACILITY_LIST_MAX_ZOOM = MAP_AUTO_NAV_MAX_ZOOM;
const FACILITY_EXTENT_MIN_BUFFER_M = 28;

export function useLocalRoadLedgerMapHighlight(mapReady: boolean) {
  const mapContext = useMapContext();
  const row =
    mapContext?.localRoadLedgerFacilityModal?.row ??
    mapContext?.localRoadLedgerIdentifyRow ??
    null;

  const layerRef = useRef<VectorLayer<VectorSource> | null>(null);
  const sourceRef = useRef<VectorSource | null>(null);
  const pulsePhaseRef = useRef(0);
  const [radarActive, setRadarActive] = useState(false);
  const prevHadFacilityModalRef = useRef(false);
  const prevIdentifyGidRef = useRef<number | null>(null);

  useEffect(() => {
    if (!radarActive) return;
    let rafId: number;
    const loop = () => {
      pulsePhaseRef.current += DATA_QUERY_SELECTION_PULSE_STEP;
      sourceRef.current?.changed();
      rafId = requestAnimationFrame(loop);
    };
    rafId = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(rafId);
  }, [radarActive]);

  useEffect(() => {
    const map = mapContext?.mapInstanceRef?.current;
    if (!mapReady || !map) return;

    const source = new VectorSource();
    sourceRef.current = source;
    const layer = new VectorLayer({
      source,
      renderOrder: compareFeaturesByGeometryStackOrder,
      style: createDataQuerySelectionRowHighlightStyle(() => pulsePhaseRef.current),
    });
    layer.set('localRoadLedgerHighlight', true);
    insertLayerBelowServiceLayer(map, layer);
    layerRef.current = layer;

    return () => {
      map.removeLayer(layer);
      layerRef.current = null;
      sourceRef.current = null;
      setRadarActive(false);
    };
  }, [mapReady, mapContext?.mapInstanceRef]);

  useEffect(() => {
    const map = mapContext?.mapInstanceRef?.current;
    const source = sourceRef.current;
    if (!map || !source) return;

    const facilityModal = mapContext?.localRoadLedgerFacilityModal ?? null;
    const hasFacilityModal = Boolean(facilityModal);
    const closedFacilityModal = prevHadFacilityModalRef.current && !hasFacilityModal;
    prevHadFacilityModalRef.current = hasFacilityModal;

    const identifyRow = mapContext?.localRoadLedgerIdentifyRow ?? null;
    const identifyGid = pickIdentifyGidFromRow(identifyRow);
    const identifyGidUnchanged =
      identifyGid !== null && identifyGid === prevIdentifyGidRef.current;
    prevIdentifyGidRef.current = identifyGid;

    const skipFitAfterFacilityModalClose =
      closedFacilityModal && Boolean(identifyRow) && identifyGidUnchanged;
    const skipFitFacilityFromMap = Boolean(facilityModal?.pickFromMap);

    source.clear();
    setRadarActive(false);
    if (!row || typeof row !== 'object') return;

    const geomJson = getGeomJsonFromRow(row as Record<string, unknown>);
    if (!geomJson) return;

    const viewProj = map.getView().getProjection()?.getCode() || 'EPSG:3857';
    const geojson = {
      type: 'FeatureCollection' as const,
      features: [
        {
          type: 'Feature' as const,
          geometry: geomJson as Record<string, unknown>,
          properties: {},
        },
      ],
    };
    const format = new GeoJSONFormat();
    const features = format.readFeatures(geojson, {
      dataProjection: 'EPSG:4326',
      featureProjection: viewProj,
    });
    if (features.length === 0) return;

    const geomType = features[0].getGeometry()?.getType();
    if (geomType === 'Point' || geomType === 'MultiPoint') {
      features[0].set('isRadarPoint', true);
    }
    source.addFeatures(features);
    setRadarActive(true);

    const ext = source.getExtent();
    if (!ext.every((v) => Number.isFinite(v))) return;

    const shouldRunFit = !skipFitAfterFacilityModalClose && !skipFitFacilityFromMap;
    if (!shouldRunFit) return;

    const isFacilityFromList = facilityModal != null && facilityModal.pickFromMap !== true;

    let fitExt = ext;
    const dx = ext[2] - ext[0];
    const dy = ext[3] - ext[1];
    const maxDim = Math.max(Math.abs(dx), Math.abs(dy));
    if (isFacilityFromList && maxDim < FACILITY_EXTENT_MIN_BUFFER_M * 2) {
      fitExt = bufferExtent(ext, FACILITY_EXTENT_MIN_BUFFER_M);
    }

    const runFit = () => {
      if (!map.getTargetElement()) return;
      prepareMapForPanelAwareNavigation(map, () => mapContext?.applyMapViewPaddingRef?.current?.());
      if (isFacilityFromList) {
        fitMapToExtent3857(map, fitExt as [number, number, number, number], {
          fitPadding: [...FACILITY_LIST_FIT_PADDING],
          maxZoom: FACILITY_LIST_MAX_ZOOM,
          duration: 450,
        });
      } else {
        fitMapToExtent3857(map, fitExt as [number, number, number, number], {
          fitPadding: [...DATA_QUERY_HIGHLIGHT_FIT_PADDING],
          maxZoom: DATA_QUERY_HIGHLIGHT_MAX_ZOOM,
        });
      }
    };

    queueMicrotask(() => {
      requestAnimationFrame(() => {
        requestAnimationFrame(runFit);
      });
    });
  }, [
    row,
    mapReady,
    mapContext?.applyMapViewPaddingRef,
    mapContext?.mapInstanceRef,
    mapContext?.localRoadLedgerFacilityModal,
    mapContext?.localRoadLedgerIdentifyRow,
  ]);
}
