"use client";

import { useEffect, useRef } from "react";
import type { MapBrowserEvent } from "ol";
import type { EventsKey } from "ol/events";
import { unByKey } from "ol/Observable";
import Feature from "ol/Feature";
import type { FeatureLike } from "ol/Feature";
import Point from "ol/geom/Point";
import LineString from "ol/geom/LineString";
import VectorLayer from "ol/layer/Vector";
import VectorSource from "ol/source/Vector";
import { fromLonLat } from "ol/proj";
import { Circle as CircleStyle, Fill, Stroke, Style, Text } from "ol/style";
import { isEmpty as isEmptyExtent } from "ol/extent";
import { scheduleFitMapToExtent3857 } from "../../../_mapComponents/config/mapAutoNavigation";
import { MAP_AUTO_NAV_MAX_ZOOM } from "../../../_mapComponents/config/mapDefaults";
import { useMapContext } from "../../../_mapComponents/MapContext";
import {
  bikeRoadStrokeColor,
  pathStyleFromPathType,
  type BikeRoadRoute,
} from "./bikeRoadMock";
import {
  collectRouteEndpointMarkers,
  collectSegmentLines,
} from "./bikeRoadSegmentGeom";
import { bikeRoadLineStyles } from "./bikeRoadStrokeStyle";
const LAYER_PROP = "bikeRoadMockOverlay";

function createStyle(getSelectedId: () => string | null) {
  return (feature: FeatureLike) => {
    const pathStyle = String(feature.get("pathStyle") ?? "sharedSep");
    const routeId = String(feature.get("routeId") ?? "");
    const role = String(feature.get("role") ?? "line");
    const selectedId = getSelectedId();
    const selected = selectedId != null && routeId === selectedId;
    const dimmed = selectedId != null && !selected;
    const color = bikeRoadStrokeColor(pathStyle);

    if (role === "endpoint") {
      if (!selected) return [];
      const label = String(feature.get("label") ?? "");
      const offsetY = Number(feature.get("labelOffsetY") ?? -14);
      return new Style({
        image: new CircleStyle({
          radius: 6,
          fill: new Fill({ color }),
          stroke: new Stroke({ color: "#fff", width: 2 }),
        }),
        text: new Text({
          text: label,
          font: '11px "Pretendard", sans-serif',
          offsetY,
          fill: new Fill({ color: "#111827" }),
          stroke: new Stroke({ color: "#ffffff", width: 3 }),
          backgroundFill: new Fill({ color: "rgba(255,255,255,0.92)" }),
          padding: [2, 4, 2, 4],
        }),
        zIndex: 6,
      });
    }

    return bikeRoadLineStyles(color, {
      selected,
      opacity: dimmed ? 0.35 : 1,
      zBase: selected ? 4 : 2,
    });
  };
}

function addRouteFeatures(source: VectorSource, route: BikeRoadRoute) {
  const segById = new Map(route.segments.map((s) => [s.id, s]));
  const segLines = collectSegmentLines(route.segments);
  if (segLines.length > 0) {
    for (const line of segLines) {
      const seg = segById.get(line.segmentId);
      const pathStyle = seg
        ? pathStyleFromPathType(seg.pathType)
        : route.pathStyle;
      const mapCoords = line.coords.map((c) => fromLonLat(c));
      const f = new Feature({ geometry: new LineString(mapCoords) });
      f.set("routeId", route.id);
      f.set("pathStyle", pathStyle);
      f.set("role", "line");
      f.set("segmentId", line.segmentId);
      f.set("side", line.side);
      source.addFeature(f);
    }
  } else if (route.lineCoords.length >= 2) {
    const mapCoords = route.lineCoords.map((c) => fromLonLat(c));
    const line = new Feature({ geometry: new LineString(mapCoords) });
    line.set("routeId", route.id);
    line.set("pathStyle", route.pathStyle);
    line.set("role", "line");
    source.addFeature(line);
  }

  // 양측·공통 기점은 1개, 종점이 다르면 종점 라벨 여러 개
  const markers = collectRouteEndpointMarkers(route.segments);
  const endMarkers = markers.filter((m) => m.kind === "end");
  markers.forEach((m, i) => {
    const pathStyle = pathStyleFromPathType(m.pathType) || route.pathStyle;
    const f = new Feature({ geometry: new Point(fromLonLat(m.lonLat)) });
    f.set("routeId", route.id);
    f.set("pathStyle", pathStyle);
    f.set("role", "endpoint");
    const prefix = m.kind === "start" ? "기점" : "종점";
    const labelName = m.name.replace(/@/g, " ").replace(/\s+/g, " ").trim();
    f.set("label", labelName ? `${prefix}: ${labelName}` : prefix);
    // 종점이 여러 개면 라벨이 겹치지 않게 살짝 어긋남
    if (m.kind === "end" && endMarkers.length > 1) {
      const idx = endMarkers.indexOf(m);
      f.set("labelOffsetY", -14 - idx * 16);
    }
    f.set("endpointIndex", i);
    source.addFeature(f);
  });
}

type PickItem = { routeId: string; label: string };

type PickState = {
  left: number;
  top: number;
  items: PickItem[];
};

function routePickLabel(route: BikeRoadRoute): string {
  const serial = route.segments[0]?.serialNo?.trim() ?? "";
  const name = route.segments[0]?.routeName?.trim() || route.title;
  return [serial, name].filter(Boolean).join(" ");
}

type Options = {
  open: boolean;
  selectedId: string | null;
  routes?: BikeRoadRoute[];
  onSelectRoute?: (routeId: string) => void;
  onPickRoutes?: (pick: PickState | null) => void;
};

/** 자전거도로 — 구간별 라인(양측 이중선) 오버레이 */
export function useBikeRoadMapOverlay({
  open,
  selectedId,
  routes = [],
  onSelectRoute,
  onPickRoutes,
}: Options) {
  const mapContext = useMapContext();
  const map = mapContext?.mapInstanceRef?.current ?? null;
  const mapReady = mapContext?.mapReady;
  const sourceRef = useRef<VectorSource | null>(null);
  const layerRef = useRef<VectorLayer<VectorSource> | null>(null);
  const selectedIdRef = useRef<string | null>(selectedId);
  const fittedKeyRef = useRef<string | null>(null);
  const routesRef = useRef(routes);
  const onSelectRouteRef = useRef(onSelectRoute);
  const onPickRoutesRef = useRef(onPickRoutes);
  routesRef.current = routes;
  onSelectRouteRef.current = onSelectRoute;
  onPickRoutesRef.current = onPickRoutes;

  useEffect(() => {
    selectedIdRef.current = selectedId;
    sourceRef.current?.changed();
  }, [selectedId]);

  /** 종류(색)·좌표 포함 — pathType 바뀌면 피처만 다시 그림 */
  const routesPaintKey = routes
    .map(
      (r) =>
        `${r.id}:${r.segments
          .map(
            (s) =>
              `${s.id}:${s.pathType ?? ""}:${(s.lineCoords ?? s.centerLineCoords ?? []).length}`
          )
          .join(",")}`
    )
    .join("|");

  useEffect(() => {
    if (!open || !mapReady || !map) {
      const layer = layerRef.current;
      if (layer && map) map.removeLayer(layer);
      sourceRef.current = null;
      layerRef.current = null;
      fittedKeyRef.current = null;
      return;
    }

    const source = new VectorSource();
    const layer = new VectorLayer({
      source,
      zIndex: 900,
      style: createStyle(() => selectedIdRef.current),
    });
    layer.set(LAYER_PROP, true);
    map.addLayer(layer);
    sourceRef.current = source;
    layerRef.current = layer;

    return () => {
      map.removeLayer(layer);
      if (sourceRef.current === source) sourceRef.current = null;
      if (layerRef.current === layer) layerRef.current = null;
      fittedKeyRef.current = null;
    };
  }, [open, map, mapReady]);

  useEffect(() => {
    if (!open || !mapReady || !map) return;
    const source = sourceRef.current;
    const layer = layerRef.current;
    if (!source || !layer) return;
    source.clear();
    for (const route of routes) {
      addRouteFeatures(source, route);
    }
    source.changed();
    layer.changed();
  }, [open, map, mapReady, routes, routesPaintKey]);

  useEffect(() => {
    if (!open || !mapReady || !map) return;
    const source = sourceRef.current;
    if (!source) return;

    // 종류만 바꿀 때는 지도 fit 하지 않음
    const fitKey = `${selectedId ?? "__all__"}:${routes
      .map((r) => `${r.id}:${r.segments.length}`)
      .join("|")}`;
    if (fittedKeyRef.current === fitKey) return;

    const features = source.getFeatures().filter((f) => {
      if (f.get("role") !== "line") return false;
      if (!selectedId) return true;
      return f.get("routeId") === selectedId;
    });
    if (features.length === 0) return;

    const extent = features
      .map((f) => f.getGeometry()?.getExtent())
      .filter((e): e is number[] => !!e && e.length === 4)
      .reduce<[number, number, number, number] | null>((acc, e) => {
        if (!acc) return [e[0]!, e[1]!, e[2]!, e[3]!];
        return [
          Math.min(acc[0], e[0]!),
          Math.min(acc[1], e[1]!),
          Math.max(acc[2], e[2]!),
          Math.max(acc[3], e[3]!),
        ];
      }, null);

    if (!extent || isEmptyExtent(extent)) return;
    fittedKeyRef.current = fitKey;
    scheduleFitMapToExtent3857(map, extent, {
      maxZoom: Math.min(16, MAP_AUTO_NAV_MAX_ZOOM),
      fitPadding: [80, 80, 80, 80],
      applyMapViewPadding: () => mapContext?.applyMapViewPaddingRef?.current?.(),
    });
  }, [open, selectedId, map, mapReady, mapContext?.applyMapViewPaddingRef, routes]);

  useEffect(() => {
    if (!open || !mapReady || !map) {
      onPickRoutesRef.current?.(null);
      return;
    }
    const onClick = (
      evt: MapBrowserEvent<PointerEvent | KeyboardEvent | WheelEvent>
    ) => {
      const layer = layerRef.current;
      const select = onSelectRouteRef.current;
      if (!layer || !select) return;
      if (mapContext?.mapFeatureIdentifyDisabled || mapContext?.mapDrawInputSuspended) return;
      const hits: string[] = [];
      map.forEachFeatureAtPixel(
        evt.pixel,
        (feature, hitLayer) => {
          if (hitLayer !== layer) return;
          if (String(feature.get("role") ?? "") !== "line") return;
          const id = String(feature.get("routeId") ?? "").trim();
          if (id && !hits.includes(id)) hits.push(id);
        },
        { hitTolerance: 8, layerFilter: (candidate) => candidate === layer }
      );
      if (hits.length === 0) {
        onPickRoutesRef.current?.(null);
        return;
      }
      if (mapContext?.suppressMapIdentifyUntilRef) {
        mapContext.suppressMapIdentifyUntilRef.current = Date.now() + 400;
      }
      if (hits.length === 1) {
        onPickRoutesRef.current?.(null);
        select(hits[0]!);
        return;
      }
      const items = hits.map((routeId) => {
        const route = routesRef.current.find((r) => r.id === routeId);
        return { routeId, label: route ? routePickLabel(route) : routeId };
      });
      const rect = map.getTargetElement()?.getBoundingClientRect();
      onPickRoutesRef.current?.({
        left: (rect?.left ?? 0) + (evt.pixel[0] ?? 0),
        top: (rect?.top ?? 0) + (evt.pixel[1] ?? 0),
        items,
      });
    };
    const key = map.on("singleclick", onClick) as EventsKey;
    return () => {
      unByKey(key);
    };
  }, [
    open,
    map,
    mapReady,
    mapContext?.mapFeatureIdentifyDisabled,
    mapContext?.mapDrawInputSuspended,
    mapContext?.suppressMapIdentifyUntilRef,
  ]);
}

