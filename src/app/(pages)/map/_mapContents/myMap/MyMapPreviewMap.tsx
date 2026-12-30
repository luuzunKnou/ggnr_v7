'use client';
/**
 * 나의지도 등록 모달 안에 들어가는 미리보기 지도.
 * 메인 지도를 움직이지 않고, 모달 안의 별도 OpenLayers 지도에 업로드 도형을 그린다.
 * 주목적: 업로드 도형이 실제 어느 행정구역에 그려지는지 확인하고, 필요하면 좌표계를 바꿔 다시 보기.
 *  - 배경: 항공영상(기본) / 일반지도
 *  - 이 시스템의 시군 경계선(DB)만 표시 — 다른 지자체 경계·지명, 읍면 경계는 가독성을 위해 그리지 않는다
 */
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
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
/** 점 레이어 «한 건 확대» 줌 (축척 약 1:2,000 — 주변 점 몇 개가 함께 보인다) */
const FOCUS_POINT_ZOOM = 18;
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
  /**
   * true: 도형 하나(면적이 가장 큰 것, 점이면 첫 점 주변)를 확대해서 시작하고 «한 건 확대 / 전체 보기» 버튼을 둔다.
   * 스타일 미리보기처럼 선 굵기·투명도를 가까이서 봐야 할 때 쓴다
   */
  focusToggle?: boolean;
  /** 점 도형의 반지름(px). 기본 7 */
  pointRadius?: number;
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
  pointRadius,
  focusToggle = false,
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
  const fitPaddingRef = useRef(fitPadding);
  /**
   * 지도가 숨겨진 상태(설정 창의 다른 탭 등, 크기 0)에서 맞추면 엉뚱한 위치가 된다.
   * 그때는 맞추기를 미뤄 두었다가 지도가 보여 크기가 생기면(ResizeObserver) 다시 맞춘다.
   */
  const pendingFitRef = useRef(false);
  const hasSize = (map: OlMap) => {
    map.updateSize();
    const size = map.getSize();
    return Boolean(size && size[0]! > 0 && size[1]! > 0);
  };
  /** 처음 화면: 시군 경계가 있으면 시군 전체, 없으면 도형 범위. 크기가 없으면 미룬다 */
  /** focusToggle 일 때 보기: 한 건 확대 / 전체 */
  const [viewMode, setViewMode] = useState<'focus' | 'all'>('focus');
  const viewModeRef = useRef<'focus' | 'all'>('focus');
  /** 한 건 확대: 면적이 가장 큰 면(모양이 잘 보이게), 점이면 첫 점 주변. 맞출 수 있으면 true */
  const fitFocus = (map: OlMap, animate: boolean): boolean => {
    let best: Geometry | null = null;
    let bestArea = -1;
    let firstPoint: number[] | null = null;
    for (const feat of sourceRef.current.getFeatures()) {
      const g = feat.getGeometry();
      if (!g) continue;
      const t = g.getType();
      if (t === 'Polygon' || t === 'MultiPolygon') {
        const a = (g as Polygon | MultiPolygon).getArea();
        if (a > bestArea) {
          bestArea = a;
          best = g;
        }
      } else if (!firstPoint && (t === 'Point' || t === 'MultiPoint')) {
        const ext = g.getExtent();
        firstPoint = [(ext[0]! + ext[2]!) / 2, (ext[1]! + ext[3]!) / 2];
      }
    }
    const view = map.getView();
    if (best) {
      view.fit(best.getExtent(), { padding: [48, 48, 48, 48], maxZoom: 19, duration: animate ? 250 : 0 });
      return true;
    }
    if (firstPoint) {
      view.animate({ center: firstPoint, zoom: FOCUS_POINT_ZOOM, duration: animate ? 250 : 0 });
      return true;
    }
    return false;
  };
  const fitInitialRef = useRef<(animate: boolean) => void>(() => {});
  // 렌더 중에 ref 를 바꾸지 않도록 effect 에서 최신 값·함수를 넣는다 (아래 도형·경계 effect 보다 먼저 실행)
  useLayoutEffect(() => {
  fitPaddingRef.current = fitPadding;
  viewModeRef.current = viewMode;
  fitInitialRef.current = (animate: boolean) => {
    const map = mapRef.current;
    if (!map) return;
    if (!hasSize(map)) {
      pendingFitRef.current = true;
      return;
    }
    pendingFitRef.current = false;
    if (focusToggle && viewModeRef.current === 'focus' && fitFocus(map, animate)) return;
    const pad = fitPaddingRef.current;
    const sysExt = boundarySourceRef.current.getExtent();
    if (!isEmpty(sysExt) && sysExt.every(Number.isFinite)) {
      map.getView().fit(sysExt, { padding: pad, duration: animate ? 250 : 0 });
      return;
    }
    const ext = extentRef.current;
    if (ext) map.getView().fit(ext, { padding: pad, maxZoom: 18, duration: animate ? 250 : 0 });
  };
  });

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
      // 숨겨져 있다가 보이게 되면 미뤄 둔 처음 화면 맞추기를 한다
      if (pendingFitRef.current) fitInitialRef.current(false);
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
    // 기본 화면: 시군 전체 (지도가 숨겨져 있으면 보일 때 맞춘다)
    fitInitialRef.current(false);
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
        radius: Number.isFinite(pointRadius) && pointRadius! > 0 ? Math.min(20, pointRadius!) : 7,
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
  }, [stroke, fill, strokeWidth, strokeOpacity, fillOpacity, pointRadius]);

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
      // 기본은 시군 전체. 시군 경계가 없으면(스타일 미리보기 등) 도형 범위로. 숨겨져 있으면 보일 때 맞춘다
      fitInitialRef.current(true);
    }
  }, [geometries4326]);

  const goToExtent = () => {
    const map = mapRef.current;
    if (!map) return;
    if (focusToggle && viewMode === 'focus' && fitFocus(map, true)) return;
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
      {focusToggle && (
        <div className="absolute right-1.5 top-1.5 z-10 flex overflow-hidden rounded border border-border bg-background/90 text-[12px] shadow-sm">
          {(
            [
              ['focus', '확대'],
              ['all', '전체 보기'],
            ] as const
          ).map(([m, label]) => (
            <button
              key={m}
              type="button"
              onClick={() => {
                setViewMode(m);
                viewModeRef.current = m;
                pendingFitRef.current = false;
                fitInitialRef.current(true);
              }}
              className={cn(
                'px-2.5 py-1',
                viewMode === m ? 'bg-primary/10 font-medium text-primary' : 'text-muted-foreground hover:bg-muted/60'
              )}
            >
              {label}
            </button>
          ))}
        </div>
      )}
      {/* «처음 화면으로» — 한 건 확대/전체 보기 버튼이 있는 지도(스타일 미리보기)에는 두지 않는다 */}
      {!focusToggle && (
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
      )}
    </div>
  );
}
