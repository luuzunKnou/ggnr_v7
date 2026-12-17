'use client';

import '@/app/(pages)/map/_mapComponents/config/projections';
import { useEffect, useMemo, useRef, useState } from 'react';
import Feature, { type FeatureLike } from 'ol/Feature';
import type MapBrowserEvent from 'ol/MapBrowserEvent';
import Point from 'ol/geom/Point';
import VectorLayer from 'ol/layer/Vector';
import VectorSource from 'ol/source/Vector';
import { getTransform } from 'ol/proj';
import Overlay from 'ol/Overlay';
import ClusterSource from 'ol/source/Cluster';
import { Fill, Stroke, Style, Text, Circle as CircleStyle, RegularShape } from 'ol/style';
import { boundingExtent } from 'ol/extent';
import type OlMap from 'ol/Map';
import { useMapContext } from '../../_mapComponents/MapContext';
import { aerialShotMeta, type AerialKind, type WorkFileItem, type WorkUnitItem } from './aerialMediaTypes';
import { mockUnitsForKind, subscribeMockWorkUnits } from './aerialMediaMockData';
import { collectFileLocations5181 } from './aerialLocationParse';

const LAYER_ID = 'aerial-view-checked-units';

type OpenDroneFileOnMap = (unitId: string, fileId: string) => void;
let openDroneFileOnMap: OpenDroneFileOnMap | null = null;

/** 작업단위 상세에서 고른 사진·동영상을 지도의 사진,동영상 레이어 카드로 연다. */
export function openAerialDroneFileOnMap(unitId: string, fileId: string): void {
  openDroneFileOnMap?.(unitId, fileId);
}

let openPanoFileOnMap: OpenDroneFileOnMap | null = null;

/** 항공뷰 파일 하나만 지도 카드로 연다. */
export function openAerialPanoFileOnMap(unitId: string, fileId: string): void {
  openPanoFileOnMap?.(unitId, fileId);
}
const to3857 = getTransform('EPSG:5181', 'EPSG:3857');

const ALL_KINDS: AerialKind[] = ['ortho', 'drone', 'panorama', 'satellite'];

const MARKER_FILL: Record<string, string> = {
  drone: 'rgba(14, 165, 233, 0.95)',
  panorama: 'rgba(234, 88, 12, 0.95)',
};

const KIND_LABEL: Record<string, string> = {
  drone: '사진,동영상',
  panorama: '항공뷰',
};

const markerStyleCache = new globalThis.Map<string, Style>();
const clusterStyleCache = new globalThis.Map<string, Style[]>();

/** 이 픽셀 거리 안의 점은 하나의 숫자 원으로 묶는다. */
const CLUSTER_DISTANCE_PX = 45;
/** 이 줌 이상 확대하면 묶지 않고 개별 점을 그린다. */
const CLUSTER_MAX_ZOOM = 18;

function innerFeatures(feature: FeatureLike): Feature[] {
  const list = feature.get('features');
  return Array.isArray(list) ? (list as Feature[]) : [];
}

function clusterOrMarkerStyle(feature: FeatureLike) {
  const members = innerFeatures(feature);
  if (members.length <= 1) {
    return markerStyle(members[0] ?? feature);
  }
  const kinds = new Set(members.map((m) => String(m.get('kind') ?? 'drone')));
  const kindKey = kinds.size === 1 ? [...kinds][0] : 'mixed';
  const size = members.length;
  const radius = size >= 100 ? 20 : size >= 30 ? 17 : size >= 10 ? 15 : 13;
  const cacheKey = `${kindKey}|${size}`;
  const cached = clusterStyleCache.get(cacheKey);
  if (cached) return cached;
  const base = kindKey === 'mixed' ? 'rgba(71, 85, 105, 0.95)' : MARKER_FILL[kindKey] ?? MARKER_FILL.drone;
  const halo = new Style({
    image: new CircleStyle({
      radius: radius + 4,
      fill: new Fill({ color: base.replace(/[\d.]+\)$/, '0.3)') }),
    }),
  });
  const inner = new Style({
    image: new CircleStyle({
      radius,
      fill: new Fill({ color: base }),
      stroke: new Stroke({ color: '#fff', width: 2 }),
    }),
    text: new Text({
      text: size > 999 ? '999+' : String(size),
      fill: new Fill({ color: '#fff' }),
      font: '600 12px sans-serif',
    }),
  });
  const styles = [halo, inner];
  clusterStyleCache.set(cacheKey, styles);
  return styles;
}

function markerStyle(feature: FeatureLike) {
  const kind = String(feature.get('kind') ?? 'drone');
  const cached = markerStyleCache.get(kind);
  if (cached) return cached;
  const fill = new Fill({ color: MARKER_FILL[kind] ?? MARKER_FILL.drone });
  const stroke = new Stroke({ color: '#fff', width: 2 });
  const style = new Style({
    image:
      kind === 'panorama'
        ? new RegularShape({ points: 4, radius: 8, angle: Math.PI / 4, fill, stroke })
        : new CircleStyle({ radius: 7, fill, stroke }),
  });
  markerStyleCache.set(kind, style);
  return style;
}

/** 사진,동영상 체크 시 그 작업의 파일 위치가 모두 지도에 들어오게 맞춘다. */
export function fitDroneUnitFiles(map: OlMap, unitId: string) {
  const unit = mockUnitsForKind('drone').find((row) => row.id === unitId);
  if (!unit) return;
  const coords = collectFileLocations5181(unit.files)
    .map((loc) => to3857(loc.coord, undefined, undefined) as [number, number])
    .filter((xy) => Number.isFinite(xy[0]) && Number.isFinite(xy[1]));
  if (coords.length === 0) return;
  if (coords.length === 1) {
    map.getView().animate({ center: coords[0], duration: 350 });
    return;
  }
  map.getView().fit(boundingExtent(coords), {
    padding: [80, 80, 80, 80],
    maxZoom: 17,
    duration: 350,
  });
}

function allStoreUnits(): WorkUnitItem[] {
  return ALL_KINDS.flatMap((k) => mockUnitsForKind(k));
}

/**
 * 영상조회 패널에서 체크한 작업단위의 촬영 위치를 지도에 표시.
 * 사진,동영상 점을 누르면 목록 없이 그 자리 위에 미리보기를 연다.
 */
export type AerialCheckedPhotoPopup = {
  file: WorkFileItem;
  files: WorkFileItem[];
  workName: string;
  workDate: string;
  shotDate: string;
  photographer: string;
  onClose: () => void;
};

export type AerialCheckedPanoPopup = {
  file: WorkFileItem;
  files: WorkFileItem[];
  workName: string;
  shotDate: string;
  photographer: string;
  onClose: () => void;
  onSelect: (fileId: string) => void;
  onPickPoint: (unitId: string, fileId: string) => void;
};

export type AerialCheckedMarkerPopups = {
  photos: AerialCheckedPhotoPopup[];
  pano: AerialCheckedPanoPopup | null;
  /** 사진,동영상 체크 시 그 작업의 파일이 있는 위치를 모두 연다 */
  showDroneUnitFiles: (unitId: string) => void;
};

export function useAerialViewCheckedMarkers(params: {
  enabled: boolean;
  checkedUnitIds: Set<string>;
  /** true면 체크 전 사진·항공뷰 위치도 보여 준다. 오른쪽 목록은 켠 파일만 그린다 */
  showAll?: boolean;
  /** 체크한 작업만 그릴 때 화면을 맞출지. 오른쪽 목록은 체크 쪽에서 따로 맞춘다 */
  fitView?: boolean;
  onActivate?: (unitId: string, kind?: AerialKind, fileId?: string) => void;
  /** 사진 미리보기를 닫으면 같은 작업의 체크를 푼다 */
  onDeactivate?: (unitId: string) => void;
}): AerialCheckedMarkerPopups {
  const { enabled, checkedUnitIds, showAll = false, fitView = true, onActivate, onDeactivate } = params;
  const onActivateRef = useRef(onActivate);
  onActivateRef.current = onActivate;
  const onDeactivateRef = useRef(onDeactivate);
  onDeactivateRef.current = onDeactivate;
  const mapContext = useMapContext();
  const layerRef = useRef<VectorLayer<VectorSource> | null>(null);
  const sourceRef = useRef<VectorSource | null>(null);
  const clusterSourceRef = useRef<ClusterSource | null>(null);
  const lastKeyRef = useRef<string>('');
  const [listTick, setListTick] = useState(0);
  const [photoPopups, setPhotoPopups] = useState<{ unitId: string; fileId: string }[]>([]);
  const [panoPopup, setPanoPopup] = useState<{ unitId: string; fileId: string } | null>(null);

  useEffect(() => subscribeMockWorkUnits(() => setListTick((t) => t + 1)), []);

  useEffect(() => {
    openDroneFileOnMap = (unitId, fileId) => {
      onActivateRef.current?.(unitId, 'drone', fileId);
      setPanoPopup(null);
      setPhotoPopups((prev) =>
        prev.some((row) => row.unitId === unitId && row.fileId === fileId)
          ? prev
          : [...prev, { unitId, fileId }]
      );
    };
    openPanoFileOnMap = (unitId, fileId) => {
      onActivateRef.current?.(unitId, 'panorama', fileId);
      setPhotoPopups([]);
      setPanoPopup({ unitId, fileId });
    };
    return () => {
      openDroneFileOnMap = null;
      openPanoFileOnMap = null;
    };
  }, []);

  const markerKey = useMemo(
    () =>
      showAll
        ? `all|${listTick}`
        : `${Array.from(checkedUnitIds).sort().join(',')}|${listTick}`,
    [showAll, checkedUnitIds, listTick]
  );

  useEffect(() => {
    if (!enabled) {
      const m = mapContext?.mapInstanceRef?.current;
      const layer = layerRef.current;
      if (m && layer) m.removeLayer(layer);
      layerRef.current = null;
      sourceRef.current = null;
      clusterSourceRef.current = null;
      lastKeyRef.current = '';
      return;
    }
    const map = mapContext?.mapInstanceRef?.current;
    if (!map) return;

    if (!sourceRef.current) {
      const source = new VectorSource();
      const clusterSource = new ClusterSource({ source, distance: CLUSTER_DISTANCE_PX, minDistance: 12 });
      const layer = new VectorLayer({
        source: clusterSource,
        properties: { id: LAYER_ID, geomStackSkip: true },
        zIndex: 9500,
        style: clusterOrMarkerStyle,
      });
      map.addLayer(layer);
      sourceRef.current = source;
      clusterSourceRef.current = clusterSource;
      layerRef.current = layer;
    }

    /** 충분히 확대하면 묶지 않고 개별 점으로 보여 준다. */
    const syncClusterDistance = () => {
      const zoom = map.getView().getZoom() ?? 0;
      const want = zoom >= CLUSTER_MAX_ZOOM ? 0 : CLUSTER_DISTANCE_PX;
      const cs = clusterSourceRef.current;
      if (cs && cs.getDistance() !== want) cs.setDistance(want);
    };
    syncClusterDistance();
    map.on('moveend', syncClusterDistance);

    const hitMembers = (evt: MapBrowserEvent): Feature[] => {
      if (!layerRef.current) return [];
      const hits = map.getFeaturesAtPixel(evt.pixel, {
        layerFilter: (candidate) => candidate === layerRef.current,
        hitTolerance: 8,
      }) as Feature[];
      return hits.flatMap((feat) => innerFeatures(feat) as Feature[]);
    };

    const onClick = (evt: MapBrowserEvent) => {
      if (!layerRef.current) return;
      const members = hitMembers(evt);
      if (members.length > 1) {
        evt.stopPropagation();
        const coords = members
          .map((m) => (m.getGeometry() as Point | undefined)?.getCoordinates())
          .filter((c): c is number[] => Array.isArray(c));
        const view = map.getView();
        const extent = boundingExtent(coords);
        if (extent[0] === extent[2] && extent[1] === extent[3]) {
          view.animate({ center: coords[0], zoom: CLUSTER_MAX_ZOOM + 1, duration: 300 });
        } else {
          view.fit(extent, { padding: [90, 90, 90, 90], maxZoom: CLUSTER_MAX_ZOOM + 1, duration: 350 });
        }
        return;
      }
      const picked = members.find((feat) => feat.get('unitId') && feat.get('fileId'));
      if (!picked) return;
      const kind = picked.get('kind');
      if (kind !== 'drone' && kind !== 'panorama') return;
      evt.stopPropagation();
      const hit = {
        unitId: String(picked.get('unitId')),
        fileId: String(picked.get('fileId')),
      };
      onActivateRef.current?.(hit.unitId, kind, hit.fileId);
      if (kind === 'drone') {
        setPanoPopup(null);
        setPhotoPopups((prev) =>
          prev.some((row) => row.unitId === hit.unitId && row.fileId === hit.fileId) ? prev : [...prev, hit]
        );
        return;
      }
      setPhotoPopups([]);
      setPanoPopup(hit);
    };
    const tip = document.createElement('div');
    tip.className =
      'pointer-events-none rounded bg-black/75 px-1.5 py-0.5 text-[11px] font-medium text-white shadow';
    const tipOverlay = new Overlay({
      element: tip,
      offset: [12, -10],
      positioning: 'bottom-left',
      stopEvent: false,
    });
    map.addOverlay(tipOverlay);

    const onMove = (evt: MapBrowserEvent) => {
      if (!layerRef.current) return;
      const members = hitMembers(evt);
      const picked = members.find((feat) => feat.get('kind'));
      const el = map.getTargetElement();
      if (el) el.style.cursor = picked ? 'pointer' : '';
      if (!picked) {
        tipOverlay.setPosition(undefined);
        return;
      }
      tip.textContent =
        members.length > 1
          ? `${members.length}건 — 클릭하면 확대`
          : KIND_LABEL[String(picked.get('kind'))] ?? '';
      tipOverlay.setPosition(tip.textContent ? evt.coordinate : undefined);
    };
    map.on('singleclick', onClick as never);
    map.on('pointermove', onMove as never);

    return () => {
      map.un('singleclick', onClick as never);
      map.un('pointermove', onMove as never);
      map.un('moveend', syncClusterDistance);
      map.removeOverlay(tipOverlay);
      const m = mapContext?.mapInstanceRef?.current;
      const layer = layerRef.current;
      if (m && layer) m.removeLayer(layer);
      layerRef.current = null;
      sourceRef.current = null;
      clusterSourceRef.current = null;
      lastKeyRef.current = '';
      const el = map.getTargetElement();
      if (el) el.style.cursor = '';
    };
  }, [enabled, mapContext?.mapInstanceRef]);

  useEffect(() => {
    if (!enabled) return;
    const source = sourceRef.current;
    const map = mapContext?.mapInstanceRef?.current;
    if (!source || !map) return;
    if (markerKey === lastKeyRef.current) return;
    lastKeyRef.current = markerKey;

    source.clear();
    const fileChecked = (unitId: string, fileId: string) =>
      checkedUnitIds.has(unitId) || checkedUnitIds.has(fileId);
    const units = allStoreUnits().filter((u) => {
      if (u.kind !== 'drone' && u.kind !== 'panorama') return false;
      if (showAll) return true;
      return u.files.some((file) => fileChecked(u.id, file.id));
    });
    const coords3857: number[][] = [];

    for (const unit of units) {
      if (unit.kind === 'satellite' || unit.kind === 'ortho') continue;
      const locs = collectFileLocations5181(unit.files).filter((loc) =>
        showAll ? true : fileChecked(unit.id, loc.fileId)
      );
      for (const loc of locs) {
        const [x, y] = to3857(loc.coord, undefined, undefined);
        if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
        coords3857.push([x, y]);
        source.addFeature(
          new Feature({
            geometry: new Point([x, y]),
            unitId: unit.id,
            fileId: loc.fileId,
            kind: unit.kind,
          })
        );
      }
    }

    if (showAll || !fitView || coords3857.length === 0) return;
    if (coords3857.length === 1) {
      map.getView().animate({ center: coords3857[0], duration: 350 });
      return;
    }
    const extent = boundingExtent(coords3857);
    map.getView().fit(extent, { padding: [80, 80, 80, 80], maxZoom: 17, duration: 350 });
  }, [enabled, markerKey, showAll, fitView, checkedUnitIds, mapContext?.mapInstanceRef]);

  useEffect(() => {
    const stillOn = (unitId: string, fileId: string) =>
      checkedUnitIds.has(unitId) || checkedUnitIds.has(fileId);
    setPhotoPopups((prev) => prev.filter((row) => stillOn(row.unitId, row.fileId)));
    setPanoPopup((prev) => (prev && stillOn(prev.unitId, prev.fileId) ? prev : null));
  }, [checkedUnitIds]);

  const showDroneUnitFiles = (unitId: string) => {
    const unit = mockUnitsForKind('drone').find((row) => row.id === unitId);
    if (!unit) return;
    const fileIds = [
      ...new Set(collectFileLocations5181(unit.files).map((loc) => loc.fileId)),
    ];
    setPhotoPopups((prev) => [
      ...prev.filter((row) => row.unitId !== unitId),
      ...fileIds.map((fileId) => ({ unitId, fileId })),
    ]);
  };

  const photos: AerialCheckedPhotoPopup[] = photoPopups.flatMap((item) => {
    if (!checkedUnitIds.has(item.unitId) && !checkedUnitIds.has(item.fileId)) return [];
    const unit = mockUnitsForKind('drone').find((row) => row.id === item.unitId);
    const file = unit?.files.find((row) => row.id === item.fileId);
    if (!unit || !file) return [];
    return [
      {
        file,
        files: [file],
        workDate: unit.workDate,
        ...aerialShotMeta(unit),
        onClose: () => {
          setPhotoPopups((prev) => {
            const next = prev.filter((row) => !(row.unitId === item.unitId && row.fileId === item.fileId));
            if (!next.some((row) => row.fileId === item.fileId)) onDeactivateRef.current?.(item.fileId);
            return next;
          });
        },
      },
    ];
  });

  const panoUnit = panoPopup
    ? mockUnitsForKind('panorama').find((unit) => unit.id === panoPopup.unitId) ?? null
    : null;
  const panoFile = panoUnit?.files.find((file) => file.id === panoPopup?.fileId) ?? null;
  const pano =
    panoPopup &&
    (checkedUnitIds.has(panoPopup.unitId) || checkedUnitIds.has(panoPopup.fileId)) &&
    panoUnit &&
    panoFile
      ? {
          file: panoFile,
          files: [panoFile],
          ...aerialShotMeta(panoUnit),
          onClose: () => {
            setPanoPopup(null);
            onDeactivateRef.current?.(panoPopup.fileId);
          },
          onSelect: (fileId: string) => {
            onActivateRef.current?.(panoUnit.id, 'panorama', fileId);
            setPanoPopup({ unitId: panoUnit.id, fileId });
          },
          onPickPoint: (unitId: string, fileId: string) => {
            onActivateRef.current?.(unitId, 'panorama', fileId);
            setPanoPopup({ unitId, fileId });
          },
        }
      : null;

  return { photos, pano, showDroneUnitFiles };
}
