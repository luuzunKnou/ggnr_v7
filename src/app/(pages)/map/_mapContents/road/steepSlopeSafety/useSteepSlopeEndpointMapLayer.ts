"use client";

import { useEffect, useRef } from "react";
import Feature from "ol/Feature";
import LineString from "ol/geom/LineString";
import MultiLineString from "ol/geom/MultiLineString";
import Point from "ol/geom/Point";
import VectorLayer from "ol/layer/Vector";
import VectorSource from "ol/source/Vector";
import { Fill, Stroke, Style, Circle as CircleStyle, Text } from "ol/style";
import type { FeatureLike } from "ol/Feature";
import type { Map as OLMap } from "ol";
import type { MapBrowserEvent } from "ol";
import type { EventsKey } from "ol/events";
import { unByKey } from "ol/Observable";
import type { EventsKey } from "ol/events";
import { useMapContext } from "../../../_mapComponents/MapContext";
import { lonLatTo3857 } from "./steepSlopeSafetyMock";
import {
  STEEP_SLOPE_ENDPOINT_POINTS,
  type SteepSlopeEndpointKind,
} from "./steepSlopeEndpointPoints";
import { STEEP_SLOPE_LINE_GEOMETRIES } from "./steepSlopeLineGeometries";

const ENDPOINT_LAYER_PROP = "steepSlopeSafetyEndpoints";
const LINE_LAYER_PROP = "steepSlopeSafetyLines";
const LINE_Z = 53;
const POINT_Z = 54;

const STYLE_LINE = new Style({
  stroke: new Stroke({
    color: "rgba(234, 88, 12, 0.9)",
    width: 3,
  }),
});

const STYLE_LINE_SEL = new Style({
  stroke: new Stroke({
    color: "rgba(220, 38, 38, 1)",
    width: 5,
  }),
});

const STYLE_START = new Style({
  zIndex: 1,
  image: new CircleStyle({
    radius: 6,
    fill: new Fill({ color: "rgba(37, 99, 235, 0.9)" }),
    stroke: new Stroke({ color: "#ffffff", width: 2 }),
  }),
  text: new Text({
    text: "시점",
    font: "600 10px sans-serif",
    fill: new Fill({ color: "#1e3a8a" }),
    stroke: new Stroke({ color: "#ffffff", width: 3 }),
    offsetY: 14,
  }),
});

const STYLE_END = new Style({
  zIndex: 1,
  image: new CircleStyle({
    radius: 6,
    fill: new Fill({ color: "rgba(220, 38, 38, 0.9)" }),
    stroke: new Stroke({ color: "#ffffff", width: 2 }),
  }),
  text: new Text({
    text: "종점",
    font: "600 10px sans-serif",
    fill: new Fill({ color: "#7f1d1d" }),
    stroke: new Stroke({ color: "#ffffff", width: 3 }),
    offsetY: 14,
  }),
});

const STYLE_START_SEL = new Style({
  zIndex: 20,
  image: new CircleStyle({
    radius: 9,
    fill: new Fill({ color: "rgba(37, 99, 235, 1)" }),
    stroke: new Stroke({ color: "#ffffff", width: 3 }),
  }),
  text: new Text({
    text: "시점",
    font: "700 11px sans-serif",
    fill: new Fill({ color: "#1e3a8a" }),
    stroke: new Stroke({ color: "#ffffff", width: 3 }),
    offsetY: 16,
  }),
});

const STYLE_END_SEL = new Style({
  zIndex: 20,
  image: new CircleStyle({
    radius: 9,
    fill: new Fill({ color: "rgba(220, 38, 38, 1)" }),
    stroke: new Stroke({ color: "#ffffff", width: 3 }),
  }),
  text: new Text({
    text: "종점",
    font: "700 11px sans-serif",
    fill: new Fill({ color: "#7f1d1d" }),
    stroke: new Stroke({ color: "#ffffff", width: 3 }),
    offsetY: 16,
  }),
});

function endpointStyle(feature: FeatureLike): Style {
  const kind = feature.get("kind") as SteepSlopeEndpointKind;
  const selected = Boolean(feature.get("selected"));
  if (kind === "end") return selected ? STYLE_END_SEL : STYLE_END;
  return selected ? STYLE_START_SEL : STYLE_START;
}

function lineStyle(feature: FeatureLike): Style {
  return feature.get("selected") ? STYLE_LINE_SEL : STYLE_LINE;
}

function pathTo3857(path: [number, number][]): [number, number][] {
  return path.map(([lon, lat]) => lonLatTo3857(lon, lat));
}

/**
 * 급경사지 안전점검 ON 시 선(GSAN_GGSJ_LM) + 시점·종점 표시.
 * selectedGgsjId가 있으면 해당 건 선·시·종 강조.
 * 선·시점·종점 클릭 시 onSelectId로 사이드 상세 패널을 연다 (지도 간략보기 아님).
 */
export function useSteepSlopeEndpointMapLayer(
  enabled: boolean,
  selectedGgsjId: string | null,
  onSelectId?: (ggsjId: string) => void
) {
  const mapContext = useMapContext();
  const mapRef = useRef(mapContext?.mapInstanceRef);
  mapRef.current = mapContext?.mapInstanceRef;
  const onSelectIdRef = useRef(onSelectId);
  onSelectIdRef.current = onSelectId;
  const lineLayerRef = useRef<VectorLayer<VectorSource> | null>(null);
  const lineSourceRef = useRef<VectorSource | null>(null);
  const pointLayerRef = useRef<VectorLayer<VectorSource> | null>(null);
  const pointSourceRef = useRef<VectorSource | null>(null);

  useEffect(() => {
    const removeAll = () => {
      const map = mapRef.current?.current as OLMap | null | undefined;
      if (pointLayerRef.current && map) map.removeLayer(pointLayerRef.current);
      if (lineLayerRef.current && map) map.removeLayer(lineLayerRef.current);
      pointLayerRef.current = null;
      pointSourceRef.current = null;
      lineLayerRef.current = null;
      lineSourceRef.current = null;
    };

    if (!enabled) {
      removeAll();
      return;
    }

    let cancelled = false;
    let tries = 0;

    const mount = () => {
      if (cancelled) return;
      const map = mapRef.current?.current as OLMap | null | undefined;
      if (!map) {
        if (tries++ < 40) requestAnimationFrame(mount);
        return;
      }
      if (lineLayerRef.current && pointLayerRef.current) return;

      const lineSource = new VectorSource();
      for (const line of STEEP_SLOPE_LINE_GEOMETRIES) {
        const paths3857 = line.paths.map(pathTo3857).filter((p) => p.length >= 2);
        if (paths3857.length === 0) continue;
        const geometry =
          paths3857.length === 1
            ? new LineString(paths3857[0]!)
            : new MultiLineString(paths3857);
        const f = new Feature({
          geometry,
          ggsjId: line.ggsjId,
          selected: false,
        });
        f.setId(`line:${line.ggsjId}`);
        lineSource.addFeature(f);
      }
      const lineLayer = new VectorLayer({
        source: lineSource,
        style: lineStyle,
        zIndex: LINE_Z,
      });
      lineLayer.set(LINE_LAYER_PROP, true);

      const pointSource = new VectorSource();
      for (const p of STEEP_SLOPE_ENDPOINT_POINTS) {
        const f = new Feature({
          geometry: new Point(lonLatTo3857(p.lon, p.lat)),
          ggsjId: p.ggsjId,
          kind: p.kind,
          selected: false,
        });
        f.setId(`${p.ggsjId}:${p.kind}`);
        pointSource.addFeature(f);
      }
      const pointLayer = new VectorLayer({
        source: pointSource,
        style: endpointStyle,
        zIndex: POINT_Z,
      });
      pointLayer.set(ENDPOINT_LAYER_PROP, true);

      map.addLayer(lineLayer);
      map.addLayer(pointLayer);
      lineLayerRef.current = lineLayer;
      lineSourceRef.current = lineSource;
      pointLayerRef.current = pointLayer;
      pointSourceRef.current = pointSource;
    };

    mount();

    return () => {
      cancelled = true;
      removeAll();
    };
  }, [enabled]);

  useEffect(() => {
    if (!enabled) return;
    const sel = String(selectedGgsjId ?? "").trim();
    for (const source of [lineSourceRef.current, pointSourceRef.current]) {
      if (!source) continue;
      for (const f of source.getFeatures()) {
        const id = String(f.get("ggsjId") ?? "");
        f.set("selected", Boolean(sel) && id === sel);
      }
      source.changed();
    }
  }, [enabled, selectedGgsjId]);

  useEffect(() => {
    if (!enabled || !onSelectId) return;
    let cancelled = false;
    let tries = 0;
    let key: EventsKey | null = null;

    const attach = () => {
      if (cancelled) return;
      const map = mapRef.current?.current as OLMap | null | undefined;
      if (!map) {
        if (tries++ < 40) requestAnimationFrame(attach);
        return;
      }
      const handleClick = (evt: MapBrowserEvent<PointerEvent>) => {
        const lineLayer = lineLayerRef.current;
        const pointLayer = pointLayerRef.current;
        if (!lineLayer && !pointLayer) return;
        const hits = map.getFeaturesAtPixel(evt.pixel, {
          layerFilter: (lyr) => lyr === lineLayer || lyr === pointLayer,
          hitTolerance: 8,
        });
        const f = hits[0] as Feature | undefined;
        if (!f || typeof f.get !== "function") return;
        const id = String(f.get("ggsjId") ?? "").trim();
        if (!id) return;
        evt.stopPropagation();
        onSelectIdRef.current?.(id);
      };
      key = map.on("singleclick", handleClick as never);
    };

    attach();

    return () => {
      cancelled = true;
      if (key) unByKey(key);
    };
  }, [enabled, onSelectId]);
}
