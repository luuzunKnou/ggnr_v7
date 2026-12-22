'use client';
/**
 * 나의지도 등록 모달 안에 들어가는 미리보기 지도.
 * 메인 지도를 움직이지 않고, 모달 안의 별도 OpenLayers 지도에 업로드 도형을 그린다.
 * 주목적: 업로드 도형이 실제 어느 행정구역에 그려지는지 확인하고, 필요하면 좌표계를 바꿔 다시 보기.
 *  - 배경: 항공영상(기본) / 일반지도
 *  - 이 시스템의 시군 경계선(DB)만 표시 — 다른 지자체 경계·지명, 읍면 경계는 가독성을 위해 그리지 않는다
 */
import { useEffect, useRef } from 'react';
import { Locate } from 'lucide-react';
import { Map as OlMap, View, Feature } from 'ol';
import VectorSource from 'ol/source/Vector';
import VectorLayer from 'ol/layer/Vector';
import WKT from 'ol/format/WKT';
import { Point, type Geometry, type MultiPolygon, type Polygon } from 'ol/geom';
import { createEmpty, extend, isEmpty } from 'ol/extent';
import { Circle as CircleStyle, Fill, Stroke, Style, Text } from 'ol/style';
import type { FeatureLike } from 'ol/Feature';
import { defaults as defaultControls } from 'ol/control';
import { fromLonLat } from 'ol/proj';
import '@/app/(pages)/map/_mapComponents/config/projections';
import { createVWorldLayer } from '@/app/(pages)/map/_mapComponents/layerFactory/backgroundLayerFactory';
import { RESOLUTIONS_3857 } from '@/app/(pages)/map/_mapComponents/config/mapDefaults';
import { cn } from '@/lib/utils';
import 'ol/ol.css';

const VIEW_PROJECTION = 'EPSG:3857';
const DEFAULT_CENTER = fromLonLat([128.7229, 36.5664]);
const DEFAULT_ZOOM = 7;
const FIT_PADDING = [32, 32, 32, 32];
/** 스타일을 고르기 전 강조색 (항공영상 위에서도 잘 보이는 주황·빨강) */
const HIGHLIGHT_STROKE = '#ff3b1f';
const HIGHLIGHT_FILL = '#ff7a00';


export type PreviewAdminBoundaries = {
  /** 이 시스템의 시군 경계 */
  sgg: Array<{ name: string; wkt: string }>;
};

function hexToRgba(hex: string, alpha: number): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(String(hex ?? '').trim());
  if (!m) return `rgba(249, 115, 22, ${alpha})`;
  const n = parseInt(m[1]!, 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
}

const wktFormat = new WKT();

/** 시군 이름 라벨을 놓을 위치 — 폴리곤 안쪽 점 (가장 큰 폴리곤). 모양이 휘어도 경계 밖으로 나가지 않는다 */
function labelPoint(geom: Geometry | undefined | null): Point | null {
  if (!geom) return null;
  const type = geom.getType();
  if (type === 'Polygon') return new Point((geom as Polygon).getInteriorPoint().getCoordinates().slice(0, 2));
  if (type === 'MultiPolygon') {
    // getInteriorPoints() 는 폴리곤마다 [x, y, 너비]. 너비가 가장 큰 점 = 가장 큰 폴리곤의 중심
    const flat = (geom as MultiPolygon).getInteriorPoints().getFlatCoordinates();
    let best = -1;
    let bx = 0;
    let by = 0;
    for (let i = 0; i + 2 < flat.length; i += 3) {
      if (flat[i + 2]! > best) {
        best = flat[i + 2]!;
        bx = flat[i]!;
        by = flat[i + 1]!;
      }
    }
    return best >= 0 ? new Point([bx, by]) : null;
  }
  return null;
}

type Props = {
  /** 경위도(EPSG:4326)로 바뀐 도형 */
  geometries4326: Geometry[];
  /** 선·면 색. 넘기지 않으면 눈에 잘 띄는 강조색 (3단계에서 색을 고르면 그 색으로 미리 본다) */
  stroke?: string;
  fill?: string;
  /** 선 굵기(px)·선 투명도·면 투명도(0~1). 넘기지 않으면 강조 기본값 */
  strokeWidth?: number;
  strokeOpacity?: number;
  fillOpacity?: number;
  /** 이 시스템의 시군 경계 (경위도 WKT) */
  boundaries?: PreviewAdminBoundaries | null;
  /** 지도 위에 겹쳐 놓은 요약 상자 높이(px). 지도를 맞출 때 위쪽 여백에 더해 도형이 가려지지 않게 한다 */
  topInset?: number;
  className?: string;
};

export function MyMapPreviewMap({
  geometries4326,
  stroke,
  fill,
  strokeWidth,
  strokeOpacity,
  fillOpacity,
  boundaries,
  topInset = 0,
  className,
}: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<OlMap | null>(null);
  const sourceRef = useRef(new VectorSource());
  const boundarySourceRef = useRef(new VectorSource());
  const baseLayerRef = useRef<ReturnType<typeof createVWorldLayer> | null>(null);
  const boundaryLayerRef = useRef<VectorLayer<VectorSource> | null>(null);
  const vectorLayerRef = useRef<VectorLayer<VectorSource> | null>(null);
  const extentRef = useRef<number[] | null>(null);
  const fitPadding = [FIT_PADDING[0]! + topInset, FIT_PADDING[1]!, FIT_PADDING[2]!, FIT_PADDING[3]!];

  /** 시군 경계 범위로 맞춘다. 경계가 없으면 false */
  const fitSystemArea = (animate: boolean): boolean => {
    const map = mapRef.current;
    if (!map) return false;
    const ext = boundarySourceRef.current.getExtent();
    if (isEmpty(ext) || !ext.every(Number.isFinite)) return false;
    map.updateSize();
    map.getView().fit(ext, { padding: fitPadding, duration: animate ? 250 : 0 });
    return true;
  };

  // 지도는 한 번만 만든다
  useEffect(() => {
    if (!containerRef.current) return;
    const base = createVWorldLayer('satellite');
    base.set('name', 'background');
    baseLayerRef.current = base;
    // 시군 경계: 빨간 점선 (항공영상·일반지도 모두 같은 표시. 일반지도의 베이지 바탕·노란 도로와 구분)
    // 흰 바탕선(불투명)을 깔아 항공영상 어두운 곳에서도 점선이 보이게 한다
    const boundaryLine = [
      new Style({ stroke: new Stroke({ color: '#ffffff', width: 4.5 }) }),
      new Style({ stroke: new Stroke({ color: '#dc2626', width: 2.5, lineDash: [10, 6] }) }),
    ];
    const boundary = new VectorLayer({
      source: boundarySourceRef.current,
      zIndex: 2,
      style: (feature: FeatureLike) => {
        const name = String(feature.get('name') ?? '').trim();
        if (!name) return boundaryLine;
        // 시군 이름: 경계 안쪽에 빨간 글씨 + 흰 테두리 (항공영상·일반지도 모두에서 읽히게)
        const label = new Style({
          geometry: (f) => labelPoint(f.getGeometry() as Geometry | undefined) ?? undefined,
          text: new Text({
            text: name,
            font: 'bold 18px sans-serif',
            fill: new Fill({ color: '#b91c1c' }),
            stroke: new Stroke({ color: '#ffffff', width: 4 }),
            overflow: true,
          }),
        });
        return [...boundaryLine, label];
      },
    });
    boundaryLayerRef.current = boundary;
    const vector = new VectorLayer({ source: sourceRef.current, zIndex: 3 });
    vectorLayerRef.current = vector;
    const map = new OlMap({
      target: containerRef.current,
      layers: [base, boundary, vector],
      view: new View({
        center: DEFAULT_CENTER,
        zoom: DEFAULT_ZOOM,
        resolutions: RESOLUTIONS_3857,
        minZoom: 0,
        maxZoom: 20,
      }),
      controls: defaultControls({ zoom: true, attribution: false, rotate: false }),
    });
    mapRef.current = map;
    const ro = new ResizeObserver(() => {
      map.updateSize();
    });
    ro.observe(containerRef.current);
    return () => {
      ro.disconnect();
      map.setTarget(undefined);
      mapRef.current = null;
      baseLayerRef.current = null;
      boundaryLayerRef.current = null;
      vectorLayerRef.current = null;
    };
  }, []);

  // 행정경계 도형
  useEffect(() => {
    const source = boundarySourceRef.current;
    source.clear();
    if (!boundaries) return;
    const features: Feature[] = [];
    for (const b of boundaries.sgg ?? []) {
      try {
        const geom = wktFormat.readGeometry(b.wkt, {
          dataProjection: 'EPSG:4326',
          featureProjection: VIEW_PROJECTION,
        });
        features.push(new Feature({ geometry: geom, name: b.name }));
      } catch {
        /* 읽지 못한 경계는 건너뛴다 */
      }
    }
    source.addFeatures(features);
    // 기본 화면: 시군 전체
    fitSystemArea(false);
  }, [boundaries]);

  // 업로드 도형 스타일 (스타일 미지정이면 강조색)
  useEffect(() => {
    const custom = Boolean(stroke || fill);
    const strokeColor = stroke || HIGHLIGHT_STROKE;
    const fillColor = fill || HIGHLIGHT_FILL;
    const width = Number.isFinite(strokeWidth) ? Math.max(0.5, strokeWidth!) : 2.5;
    const sOpacity = Number.isFinite(strokeOpacity) ? strokeOpacity! : 1;
    const fOpacity = Number.isFinite(fillOpacity) ? fillOpacity! : 0.35;
    // 강조 기본값일 때만 흰 테두리를 깐다 (사용자 스타일은 등록 결과와 같게)
    const halo = new Stroke({ color: 'rgba(255,255,255,0.95)', width: width + 2.5 });
    const line = new Stroke({ color: hexToRgba(strokeColor, sOpacity), width });
    const polygonFill = new Fill({ color: hexToRgba(fillColor, fOpacity) });
    const pointStyle = new Style({
      image: new CircleStyle({
        radius: 7,
        fill: new Fill({ color: custom ? hexToRgba(fillColor, fOpacity) : strokeColor }),
        stroke: new Stroke({ color: custom ? hexToRgba(strokeColor, sOpacity) : '#ffffff', width: custom ? width : 2 }),
      }),
    });
    const polygonStyles = custom
      ? [new Style({ stroke: line, fill: polygonFill })]
      : [new Style({ stroke: halo }), new Style({ stroke: line, fill: polygonFill })];
    vectorLayerRef.current?.setStyle((feature: FeatureLike) => {
      const t = feature.getGeometry()?.getType() ?? '';
      return t === 'Point' || t === 'MultiPoint' ? pointStyle : polygonStyles;
    });
  }, [stroke, fill, strokeWidth, strokeOpacity, fillOpacity]);

  // 도형 갱신 + 범위로 이동 (이 지도 안에서만 움직인다). 시군 경계가 있으면 시군 전체, 없으면 도형 범위
  useEffect(() => {
    const map = mapRef.current;
    const source = sourceRef.current;
    source.clear();
    extentRef.current = null;
    if (!map || geometries4326.length === 0) return;
    const extent = createEmpty();
    const features = geometries4326.map((g) => {
      const geom = g.clone().transform('EPSG:4326', VIEW_PROJECTION);
      extend(extent, geom.getExtent());
      return new Feature({ geometry: geom });
    });
    source.addFeatures(features);
    if (!isEmpty(extent) && extent.every(Number.isFinite)) {
      extentRef.current = extent;
      map.updateSize();
      // 기본은 시군 전체. 시군 경계가 없는 시스템이면 도형 범위로
      if (!fitSystemArea(true)) {
        map.getView().fit(extent, { padding: fitPadding, maxZoom: 18, duration: 250 });
      }
    }
  }, [geometries4326]);

  const goToExtent = () => {
    const map = mapRef.current;
    if (!map) return;
    // 처음 화면과 같은 위치·확대 수준: 시군 전체 → 없으면 도형 범위 → 없으면 기본 위치
    if (fitSystemArea(true)) return;
    const ext = extentRef.current;
    if (ext) map.getView().fit(ext, { padding: fitPadding, maxZoom: 18, duration: 250 });
    else {
      map.getView().setCenter(DEFAULT_CENTER);
      map.getView().setZoom(DEFAULT_ZOOM);
    }
  };


  return (
    <div className={cn('relative min-h-[260px] overflow-hidden rounded border border-border bg-muted/20', className)}>
      <div ref={containerRef} className="absolute inset-0" />
      <div className="absolute bottom-1.5 right-1.5 z-10 flex gap-1.5">
        <button
          type="button"
          onClick={goToExtent}
          className="rounded-full border border-border bg-background/90 p-1.5 text-muted-foreground shadow-sm hover:bg-background hover:text-foreground"
          title="처음 화면으로"
        >
          <Locate className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
}
