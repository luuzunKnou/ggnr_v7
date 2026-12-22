import { useEffect, useRef } from 'react';
import ImageLayer from 'ol/layer/Image';
import ImageWMS from 'ol/source/ImageWMS';
import ImageWrapper from 'ol/Image';
import type { ImageSourceEvent } from 'ol/source/Image';
import { unByKey } from 'ol/Observable';
import type { EventsKey } from 'ol/events';
import type { Map as OLMap } from 'ol';
import {
  sortLayerNamesForWmsStack,
  markLayerGeomStack,
  type LayerDbGeometryKind,
} from '@/lib/mapLayerGeometryOrder';
import { getGeoServerBase } from '@/lib/geoserverUrl';
import { mergeIgnoreScaleEnv } from './iconScaleWmsEnv';
import { withBasePath } from '@/lib/basePath';
import { resolveMapServiceWmsLayerNames } from '@/lib/mapServiceWmsAlias';
import { isOrthoDataQueryLayerId } from '../../_mapContents/aerialView/orthoDataQueryLayerId';

const WORKSPACE = 'ggnr';

/** 뷰포트 bbox 대비 GetMap 요청 여유 (1 = 화면과 동일, 1.5 = 가장자리 라벨·선 잘림 완화) */
const WMS_VIEWPORT_IMAGE_RATIO = 1.5;

/** 검색 도형은 5181. 레이어마다 저장 좌표계가 달라도 지도 서버가 맞춰 읽게 표시한다. */
function spatialWktForLayer(wkt: string): string {
  const trimmed = wkt.trim();
  if (/^SRID=\d+;/i.test(trimmed)) return trimmed;
  return `SRID=5181;${trimmed}`;
}

/**
 * 범례 이미지 — 테이블이 없어도 500이 나지 않도록 앱 프록시를 탄다.
 * primary=1 이면 라벨·화살표가 있어도 대표 선·면·점만 받는다.
 */
export function getLegendGraphicUrl(
  layerName: string,
  styleName?: string,
  /** 지정 시 캐시 구분용 v 파라미터 추가 (개인 스타일 변경 직후 갱신) */
  version?: number | string
): string {
  const layer = String(layerName ?? '').trim();
  if (!layer) return '';
  const params = new URLSearchParams({
    layer,
    width: '20',
    height: '20',
    primary: '1',
  });
  const style = String(styleName ?? '').trim();
  if (style) params.set('style', style);
  if (version != null && version !== '') params.set('v', String(version));
  return withBasePath(`/api/geoserver/legend?${params.toString()}`);
}

export type LayerFilterRow = { field: string; value: string };

function filterRowsToCql(rows: LayerFilterRow[]): string {
  const valid = rows.filter((r) => String(r.field).trim() && String(r.value).trim());
  if (valid.length === 0) return 'INCLUDE';
  return valid.map((r) => {
    const v = String(r.value).replace(/'/g, "''");
    return `${String(r.field).trim()}='${v}'`;
  }).join(' AND ');
}

/** 편집 중 WMS 원본 숨김 — 레이어 PK 컬럼 기준 제외 CQL */
export type HiddenWmsFeatureKey = { keyField: string; keyValue: string };

function escapeCqlString(value: string): string {
  return value.replace(/'/g, "''");
}

/**
 * GeoServer PostGIS는 기본으로 PK를 attribute로 노출하지 않음.
 * `{layer}_key` / ogc_fid 등은 attribute CQL이 실패하므로 FID(`NOT IN ('layer.1')`)로 숨김.
 */
function isFidBasedHideKeyField(layerName: string, keyField: string): boolean {
  const layer = layerName.trim().toLowerCase();
  const field = keyField.trim().toLowerCase();
  if (!layer || !field) return false;
  return (
    field === `${layer}_key` ||
    field === 'ogc_fid' ||
    field === 'fid' ||
    field === 'gid'
  );
}

export function buildExcludeFeatureKeysCql(
  items: HiddenWmsFeatureKey[],
  layerName?: string
): string | null {
  if (items.length === 0) return null;
  const layer = layerName?.trim() ?? '';
  const fidValues: string[] = [];
  const byField = new Map<string, string[]>();
  for (const { keyField, keyValue } of items) {
    const field = String(keyField).trim();
    const val = String(keyValue).trim();
    if (!field || !val) continue;
    if (layer && isFidBasedHideKeyField(layer, field)) {
      fidValues.push(val);
      continue;
    }
    const list = byField.get(field) ?? [];
    list.push(val);
    byField.set(field, list);
  }

  const clauses: string[] = [];
  if (fidValues.length > 0 && layer) {
    const unique = [...new Set(fidValues)];
    const list = unique.map((v) => `'${escapeCqlString(`${layer}.${v}`)}'`).join(',');
    clauses.push(`NOT IN (${list})`);
  }
  for (const [field, values] of byField) {
    const unique = [...new Set(values)];
    if (unique.length === 0) continue;
    const allNumeric = unique.every((v) => /^-?\d+(\.\d+)?$/.test(v));
    if (allNumeric) {
      if (unique.length === 1) clauses.push(`${field} <> ${unique[0]}`);
      else clauses.push(`${field} NOT IN (${unique.join(',')})`);
    } else if (unique.length === 1) {
      clauses.push(`${field} <> '${escapeCqlString(unique[0]!)}'`);
    } else {
      const list = unique.map((v) => `'${escapeCqlString(v)}'`).join(',');
      clauses.push(`${field} NOT IN (${list})`);
    }
  }
  if (clauses.length === 0) return null;
  return clauses.join(' AND ');
}

/** @deprecated ogc_fid 전용 — buildExcludeFeatureKeysCql 사용 */
export function buildExcludeOgcFidsCql(fids: string[]): string | null {
  return buildExcludeFeatureKeysCql(
    fids.map((f) => ({ keyField: 'ogc_fid', keyValue: String(f).trim() })).filter((k) => k.keyValue)
  );
}

function mergeCqlParts(...parts: Array<string | null | undefined>): string {
  const clauses = parts.filter((p): p is string => !!p && p !== 'INCLUDE');
  if (clauses.length === 0) return 'INCLUDE';
  return clauses.join(' AND ');
}

/** fetch 실패 시 empty src 대신 사용 — OL decode 가 Image load error 로 reject 되는 것 방지 */
const TRANSPARENT_PIXEL =
  'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';

/** 이 길이 초과 시에만 POST (CQL 등으로 414 방지). 그 외는 GET — GeoServer가 POST body의 REQUEST를 못 읽는 환경 회피 */
const WMS_GET_URL_MAX_LEN = 1800;

function warnServiceWmsFallback(reason: string, detail?: unknown): void {
  if (detail !== undefined) {
    console.warn('[serviceLayer WMS]', reason, detail);
  } else {
    console.warn('[serviceLayer WMS]', reason);
  }
}

function isRasterImageBytes(bytes: Uint8Array): boolean {
  if (bytes.length < 8) return false;
  let i = 0;
  if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) i = 3;
  // ServiceExceptionReport·HTML 을 img 에 넣으면 EncodingError
  if (bytes[i] === 0x3c) return false;
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return true;
  if (bytes[0] === 0xff && bytes[1] === 0xd8) return true;
  if (bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46) return true;
  return false;
}

async function readWmsImageBytes(res: Response): Promise<{ buffer: ArrayBuffer; mime: string }> {
  const ct = (res.headers.get('content-type') ?? '').toLowerCase();
  if (!res.ok || ct.includes('xml') || ct.includes('text/')) {
    throw new Error(res.statusText || `HTTP ${res.status}`);
  }
  const buffer = await res.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  if (!isRasterImageBytes(bytes)) {
    throw new Error('WMS response is not a decodable image');
  }
  const mime = ct.startsWith('image/') ? ct.split(';')[0]!.trim() : 'image/png';
  return { buffer, mime };
}

function assignWmsImage(
  img: HTMLImageElement,
  buffer: ArrayBuffer,
  mime: string,
  onDecodeFail: () => void
): void {
  const blobUrl = URL.createObjectURL(new Blob([buffer], { type: mime }));
  img.onload = () => URL.revokeObjectURL(blobUrl);
  img.onerror = () => {
    URL.revokeObjectURL(blobUrl);
    onDecodeFail();
  };
  img.src = blobUrl;
}

function loadWmsImage(
  img: HTMLImageElement,
  request: Promise<Response>,
  fail: (reason: string, detail?: unknown) => void
): void {
  request
    .then(readWmsImageBytes)
    .then(({ buffer, mime }) =>
      assignWmsImage(img, buffer, mime, () => fail('image decode failed'))
    )
    .catch((err) => fail('WMS load failed', err));
}

/** 요청한 WMS 이미지별 «레이어·스타일·필터» 조건 — 늦게 도착한 이전 요청 이미지를 가려내는 데 쓴다 */
const wmsImageRequestKey = new WeakMap<object, string>();

/** GetMap URL 에서 레이어 목록 조건 키 (LAYERS|STYLES|CQL_FILTER) */
function wmsRequestKeyFromSrc(src: string): string {
  try {
    const u = new URL(src, typeof window !== 'undefined' ? window.location.href : 'http://localhost');
    const g = (k: string) => u.searchParams.get(k) ?? u.searchParams.get(k.toLowerCase()) ?? '';
    return wmsRequestKey(g('LAYERS'), g('STYLES'), g('CQL_FILTER'));
  } catch {
    return '';
  }
}
function wmsRequestKey(layers: string, styles: string, cql: string): string {
  return `${layers}|${styles}|${cql}`;
}

type StaleHide = { keys: EventsKey[]; timer: ReturnType<typeof setTimeout>; opacity: number };
const staleHideByLayer = new WeakMap<object, StaleHide>();
/** 새 조건의 이미지가 끝내 안 오면 이 시간 뒤 다시 보이게 한다 */
const STALE_HIDE_MAX_MS = 10_000;

/**
 * 켠 레이어 목록이 바뀐 직후, 새 조건의 이미지가 도착할 때까지 serviceLayer 를 투명하게 한다.
 * ImageWMS 는 새 이미지가 올 때까지 직전 이미지를 계속 그려서, 방금 끈 레이어가 잠깐 남아 보이기 때문.
 * 이전 조건으로 요청해 늦게 도착한 이미지는 무시한다. 지도 이동·확대는 이 함수를 거치지 않는다.
 */
function hideServiceLayerUntilImage(layer: ImageLayer<ImageWMS>, expectedKey: string): void {
  const source = layer.getSource();
  if (!source) return;
  const prev = staleHideByLayer.get(layer);
  const opacity = prev ? prev.opacity : layer.getOpacity();
  if (prev) {
    unByKey(prev.keys);
    clearTimeout(prev.timer);
  }
  const restore = () => {
    const cur = staleHideByLayer.get(layer);
    if (cur) {
      unByKey(cur.keys);
      clearTimeout(cur.timer);
    }
    staleHideByLayer.delete(layer);
    layer.setOpacity(opacity);
  };
  const onImage = (e: ImageSourceEvent) => {
    if (wmsImageRequestKey.get(e.image) === expectedKey) restore();
  };
  const keys = [source.on('imageloadend', onImage), source.on('imageloaderror', onImage)];
  const timer = setTimeout(restore, STALE_HIDE_MAX_MS);
  staleHideByLayer.set(layer, { keys, timer, opacity });
  layer.setOpacity(0);
}

/**
 * WMS GetMap 로드 (serviceLayer 전용).
 * - 짧은 URL: GET fetch — `img.src` 직결 시 XML 예외가 EncodingError로 터지는 것 방지
 * - 긴 URL: POST. AdvancedDispatchFilter 대응으로 SERVICE/REQUEST는 쿼리에 유지
 * - 응답 매직바이트를 확인한 뒤에만 img 에 넣음 (XML·HTML 디코드 EncodingError 방지)
 * - 실패 시 투명 픽셀 + console.warn (디버깅용)
 */
function imageLoadFunctionPost(image: ImageWrapper, src: string): void {
  wmsImageRequestKey.set(image, wmsRequestKeyFromSrc(src));
  const img = image.getImage() as HTMLImageElement;
  const fail = (reason: string, detail?: unknown) => {
    warnServiceWmsFallback(reason, detail);
    img.src = TRANSPARENT_PIXEL;
  };

  if (!src) {
    fail('empty WMS src');
    return;
  }

  try {
    let request: Promise<Response>;

    if (src.length <= WMS_GET_URL_MAX_LEN) {
      request = fetch(src, { method: 'GET' });
    } else {
      const url = new URL(src);
      const body = url.search.startsWith('?') ? url.search.slice(1) : url.search;
      if (!body) {
        request = fetch(src, { method: 'GET' });
      } else {
        const params = new URLSearchParams(body);
        const service = params.get('SERVICE') ?? params.get('service') ?? 'WMS';
        const requestName = params.get('REQUEST') ?? params.get('request') ?? 'GetMap';
        const baseUrl =
          `${url.origin}${url.pathname}` +
          `?SERVICE=${encodeURIComponent(service)}&REQUEST=${encodeURIComponent(requestName)}`;
        request = fetch(baseUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body,
        });
      }
    }

    loadWmsImage(img, request, fail);
  } catch (err) {
    fail('WMS load exception', err);
  }
}

/**
 * 단일 GeoServer WMS ImageLayer — 화면(뷰포트) 전체를 GetMap 1회로 요청.
 * CQL 등으로 URL이 길어질 수 있어 이미지 로드는 POST로 전송.
 */
export function createServiceLayer(): ImageLayer<ImageWMS> {
  const geoServerBase = getGeoServerBase();
  const wmsUrl = `${geoServerBase}/${WORKSPACE}/wms`;

  const layer = new ImageLayer({
    visible: false,
    source: new ImageWMS({
      url: wmsUrl,
      params: {
        LAYERS: '',
        STYLES: '',
        // 미설정 시 GeoServer가 흰 배경 이미지를 내려 배경지도·타일을 통째로 가림
        TRANSPARENT: true,
        // inimage 예외는 PNG로 에러 문구가 그려져 실패 감지 불가 → xml로 받아 투명 픽셀로 대체
        EXCEPTIONS: 'application/vnd.ogc.se_xml',
      },
      serverType: 'geoserver',
      ratio: WMS_VIEWPORT_IMAGE_RATIO,
      imageLoadFunction: imageLoadFunctionPost,
    }),
  });

  layer.set('serviceLayer', true);
  markLayerGeomStack(layer, 'POLYGON');
  return layer;
}

/** DB 저장·삭제 후 WMS 뷰포트 이미지 캐시 갱신 */
export function refreshServiceWmsLayer(map: OLMap | null | undefined): void {
  if (!map) return;
  const serviceLayer = map.getLayers().getArray().find((l) => l.get('serviceLayer')) as
    | {
        changed?(): void;
        getSource(): {
          getParams(): Record<string, string | undefined>;
          updateParams?(p: Record<string, string | undefined>): void;
          changed(): void;
        } | null;
      }
    | undefined;
  const source = serviceLayer?.getSource();
  if (!source) return;
  const stamp = String(Date.now());
  if (typeof source.updateParams === 'function') {
    source.updateParams({ ...source.getParams(), _dc: stamp });
  }
  source.changed();
  serviceLayer?.changed?.();
  map.render();
}

/**
 * visibleLayerNames / layerFilterRows / spatialFilterWkt / serviceWmsCqlByLayer /
 * occupationDeptPanelOpen 변경 시 serviceLayer WMS 파라미터를 자동 동기화하는 훅.
 * spatialFilterWkt(5181 WKT)가 있으면 각 레이어 CQL에 INTERSECTS(geom, wkt)를 추가해 도형 내 데이터만 표시.
 * serviceWmsCqlByLayer는 레이어별 추가 속성 CQL(기본계획도 선택 하천 등).
 * 부서업무 점용은 본표·필지 실레이어(테이블명 스타일)만 켠다.
 * layerGeometryTypes가 있으면 WMS LAYERS 순서를 면→선→점→심볼(아래→위)으로 맞춘다.
 */
export function useServiceLayerSync(
  map: OLMap | null,
  mapReady: boolean,
  visibleLayerNames: Set<string>,
  layerFilterRows?: Map<string, LayerFilterRow[]>,
  spatialFilterWkt?: string | null,
  layerGeometryTypes?: Record<string, LayerDbGeometryKind>,
  /** 레이어별 WMS에서 숨길 feature key (도형편집기 등) */
  hiddenFeaturesByLayer?: Map<string, HiddenWmsFeatureKey[]>,
  /** 레이어별 추가 CQL (define_table_name → CQL). null이면 없음 */
  serviceWmsCqlByLayer?: Record<string, string> | null,
  /** 더 이상 부서업무 전용 스타일을 쓰지 않음. 호출부 호환용 */
  _occupationDeptPanelOpen?: boolean,
  /**
   * WMS에서 본표보다 아래에 깔 레이어 id
   * (부서업무 본표는 위, 패널에서 켠 점사용료 등은 아래)
   */
  wmsForceBottomLayerNames?: Iterable<string>,
  /** 레이어별 STYLES 대체 (define_table_name → 스타일명). 없으면 테이블명 */
  serviceWmsStyleByLayer?: Record<string, string> | null,
  /** 켜면 축척 무시(크기 18). 꺼짐이 기본이며 축척에 따라 크기가 변한다. */
  iconScaleSizeOn: boolean = false,
) {
  const filterRef = useRef(layerFilterRows);
  filterRef.current = layerFilterRows;
  const hiddenRef = useRef(hiddenFeaturesByLayer);
  hiddenRef.current = hiddenFeaturesByLayer;
  const extraCqlRef = useRef(serviceWmsCqlByLayer);
  extraCqlRef.current = serviceWmsCqlByLayer;
  const lastSyncKeyRef = useRef<string | null>(null);
  /** 마지막으로 그리게 한 LAYERS (빈 값 제외) — 모두 껐다가 다시 켤 때 남아 있는 옛 이미지 판단용 */
  const lastDrawnLayersRef = useRef<string>('');
  const forceBottomKey = Array.from(wmsForceBottomLayerNames ?? [])
    .map((n) => String(n).trim().toLowerCase())
    .filter(Boolean)
    .sort()
    .join(',');

  useEffect(() => {
    if (!mapReady || !map) return;

    const serviceLayer = map.getLayers().getArray().find((l) => l.get('serviceLayer')) as
      | {
          getVisible(): boolean;
          getSource(): {
            getParams(): Record<string, string | undefined>;
            updateParams?(p: Record<string, string | undefined>): void;
            changed(): void;
          } | null;
          setVisible(v: boolean): void;
        }
      | undefined;
    if (!serviceLayer) return;
    const source = serviceLayer.getSource();
    if (!source) return;
    const params = source.getParams();

    const update =
      typeof source.updateParams === 'function'
        ? (next: Record<string, string | undefined>) => source.updateParams!(next)
        : (next: Record<string, string | undefined>) => {
            Object.assign(params, next);
            source.changed();
          };

    if (visibleLayerNames.size === 0) {
      const syncKey = 'empty';
      if (lastSyncKeyRef.current === syncKey && !serviceLayer.getVisible()) return;
      lastSyncKeyRef.current = syncKey;
      update({ LAYERS: '', STYLES: '', CQL_FILTER: undefined });
      delete params.CQL_FILTER;
      serviceLayer.setVisible(false);
      return;
    }

    const rawNames = resolveMapServiceWmsLayerNames(
      Array.from(visibleLayerNames).filter((n) => !isOrthoDataQueryLayerId(n))
    );
    // 기하 타입 없어도 강제 하단(시설물·보조 레이어) 정렬은 항상 적용
    const names = sortLayerNamesForWmsStack(
      rawNames,
      layerGeometryTypes ?? {},
      wmsForceBottomLayerNames
    );
    const layersParam = names.map((n) => `${WORKSPACE}:${n}`).join(',');
    const styleNames = names.map((n) => serviceWmsStyleByLayer?.[n]?.trim() || n);
    const stylesParam = styleNames.join(',');
    const envParam = mergeIgnoreScaleEnv(
      typeof params.ENV === 'string' ? params.ENV : undefined,
      iconScaleSizeOn,
    );
    const filters = filterRef.current;
    const wkt = typeof spatialFilterWkt === 'string' && spatialFilterWkt.trim() ? spatialFilterWkt.trim() : null;
    const hidden = hiddenRef.current;
    const extraByLayer = extraCqlRef.current;
    const cqlArr = names.map((n) => {
      const base = filterRowsToCql(filters?.get(n) ?? []);
      const spatialCql = wkt ? `INTERSECTS(geom, ${spatialWktForLayer(wkt)})` : null;
      const excludeCql = buildExcludeFeatureKeysCql(hidden?.get(n) ?? [], n);
      const extraRaw =
        extraByLayer?.[n] ??
        extraByLayer?.[n.toLowerCase()] ??
        null;
      const extraCql =
        typeof extraRaw === 'string' && extraRaw.trim() && extraRaw.trim() !== 'INCLUDE'
          ? extraRaw.trim()
          : null;
      return mergeCqlParts(base, spatialCql, excludeCql, extraCql);
    });
    const allInclude = cqlArr.every((c) => c === 'INCLUDE');
    const cqlParam = allInclude ? '' : cqlArr.join(';');
    const syncKey = `${layersParam}|${stylesParam}|${cqlParam}|fb:${forceBottomKey}|env:${envParam}`;

    if (
      lastSyncKeyRef.current === syncKey &&
      params.LAYERS === layersParam &&
      params.STYLES === stylesParam &&
      (params.CQL_FILTER ?? '') === cqlParam &&
      (params.ENV ?? '') === envParam &&
      serviceLayer.getVisible()
    ) {
      return;
    }
    lastSyncKeyRef.current = syncKey;

    // 직전에 그린 레이어 중 하나라도 빠졌으면(=레이어를 끔), 새 이미지가 올 때까지 직전 이미지를 감춘다.
    // 켜기만 했을 때·필터만 바뀌었을 때는 예전처럼 직전 이미지를 유지한다 (잘못된 레이어가 보이지 않으므로)
    const nextLayerSet = new Set(names.map((n) => `${WORKSPACE}:${n}`));
    const layerRemoved = lastDrawnLayersRef.current
      .split(',')
      .filter(Boolean)
      .some((l) => !nextLayerSet.has(l));
    if (layerRemoved) {
      hideServiceLayerUntilImage(
        serviceLayer as unknown as ImageLayer<ImageWMS>,
        wmsRequestKey(layersParam, stylesParam, cqlParam)
      );
    }
    lastDrawnLayersRef.current = layersParam;

    if (allInclude) {
      update({
        LAYERS: layersParam,
        STYLES: stylesParam,
        CQL_FILTER: undefined,
        ENV: envParam || undefined,
        _dc: String(Date.now()),
        TRANSPARENT: 'true',
        EXCEPTIONS: 'application/vnd.ogc.se_xml',
      });
      delete params.CQL_FILTER;
      if (!envParam) delete params.ENV;
    } else {
      update({
        LAYERS: layersParam,
        STYLES: stylesParam,
        CQL_FILTER: cqlParam,
        ENV: envParam || undefined,
        _dc: String(Date.now()),
        TRANSPARENT: 'true',
        EXCEPTIONS: 'application/vnd.ogc.se_xml',
      });
      if (!envParam) delete params.ENV;
    }
    serviceLayer.setVisible(true);
    source.changed();
  }, [
    map,
    mapReady,
    visibleLayerNames,
    spatialFilterWkt,
    layerGeometryTypes,
    hiddenFeaturesByLayer,
    serviceWmsCqlByLayer,
    serviceWmsStyleByLayer,
    forceBottomKey,
    wmsForceBottomLayerNames,
    iconScaleSizeOn,
  ]);
}

export { WORKSPACE };
