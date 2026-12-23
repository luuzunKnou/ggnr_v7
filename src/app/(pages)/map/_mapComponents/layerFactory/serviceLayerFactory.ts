import { useEffect, useRef, useState } from 'react';
import ImageLayer from 'ol/layer/Image';
import ImageWMS from 'ol/source/ImageWMS';
import ImageWrapper from 'ol/Image';
import type { Map as OLMap } from 'ol';
import { transformExtent } from 'ol/proj';
import {
  sortLayerNamesForWmsStack,
  markLayerGeomStack,
  wmsLayerStackKind,
  type LayerDbGeometryKind,
} from '@/lib/mapLayerGeometryOrder';
import { getGeoServerBase } from '@/lib/geoserverUrl';
import { mergeIgnoreScaleEnv } from './iconScaleWmsEnv';
import { withBasePath } from '@/lib/basePath';
import { resolveMapServiceWmsLayerNames } from '@/lib/mapServiceWmsAlias';
import { markFirstServiceWmsReady } from '@/lib/mapBootShare';
import { isOrthoDataQueryLayerId } from '../../_mapContents/aerialView/orthoDataQueryLayerId';
import defineLayerTables from '@/config/defineLayer/tables.json';
import '../config/projections';

const WORKSPACE = 'ggnr';

/** 데이터조회 저장 좌표. 화면이 3857이어도 그림 요청은 이 좌표로 한다. */
const SERVICE_WMS_DATA_PROJECTION = 'EPSG:5181';

/** GeoServer SLD 축척. 0.28mm 픽셀. */
const SLD_PIXEL_SIZE_M = 0.00028;
/**
 * 스타일이 1:3,000부터 기호를 숨긴다. 경계 근처에서 아직 그려질 점을 빼지 않도록
 * 이 값 이상일 때만 요청에서 제외한다.
 */
const POINT_SYMBOL_SKIP_SCALE = 3100;

/**
 * 축척 무시가 꺼져 있고 1:3,000 밖이면 기호·글자가 모두 숨는 점 스타일.
 * 펌프·배수·우물처럼 멀리서도 남는 점, 크기만 바뀌는 점은 넣지 않는다.
 */
const POINT_STYLES_HIDDEN_BEYOND_3000 = new Set([
  'd_wtl_clos_ps',
  'd_wtl_fire_ps',
  'd_wtl_flow_ps',
  'd_wtl_gain_ps',
  'd_wtl_leak_ps',
  'd_wtl_manh_ps',
  'd_wtl_pipe_ps_gsg',
  'd_wtl_prga_ps',
  'd_wtl_rsrv_ps',
  'd_wtl_valv_ps',
  'swl_bssb_ps',
  'swl_clay_ps',
  'swl_dept_ps',
  'swl_manh_ps',
  'swl_manh_ps_etc',
  'swl_manh_ps_old',
  'swl_manh_ps_smu001',
  'swl_manh_ps_smu002',
  'swl_rsph_ps',
  'swl_setank_ps',
  'swl_spew_ps',
  'swl_spot_ps',
  'swl_spot_ps_bak',
  'swl_spot_ps_etc',
  'swl_spot_ps_sbd001',
  'swl_spot_ps_sbd002',
  'swl_vent_ps',
  'wtl_clos_ps',
  'wtl_epip_ps',
  'wtl_fire_ps',
  'wtl_fire_ps_watertop',
  'wtl_flow_ps',
  'wtl_gain_ps',
  'wtl_gupsu_ps',
  'wtl_hydr_ps',
  'wtl_infeed_ps',
  'wtl_leak_ps',
  'wtl_manh_ps',
  'wtl_meta_ps',
  'wtl_meta_ps_close',
  'wtl_meter_ps',
  'wtl_photo_ps',
  'wtl_pipe_ps',
  'wtl_pipe_ps_gsg',
  'wtl_pres_hj_ps',
  'wtl_pres_pm_ps',
  'wtl_prga_ps',
  'wtl_puri_dt_ps',
  'wtl_rsrv_ps',
  'wtl_tank_ps',
  'wtl_valv_ps',
  'wtl_valv_ps_bak',
  'wtl_valv_ps_sa200',
  'wtl_valv_ps_sa201',
  'wtl_valv_ps_sa202',
  'wtl_valv_ps_sa203',
  'wtl_valv_ps_sa204',
  'wtl_valv_ps_sa205',
]);

/** 그림 요청과 같은 5181 범위로 현재 축척 분모를 구한다. */
function serviceWmsScaleDenominator(map: OLMap): number | null {
  const size = map.getSize();
  if (!size || size[0] <= 0 || size[1] <= 0) return null;
  const view = map.getView();
  const projection = view.getProjection();
  if (!projection) return null;
  const viewExtent = view.calculateExtent(size);
  const dataExtent =
    projection.getCode() === SERVICE_WMS_DATA_PROJECTION
      ? viewExtent
      : transformExtent(viewExtent, projection, SERVICE_WMS_DATA_PROJECTION);
  const widthM = dataExtent[2] - dataExtent[0];
  const heightM = dataExtent[3] - dataExtent[1];
  if (!(widthM > 0) || !(heightM > 0)) return null;
  const resolution = Math.max(widthM / size[0], heightM / size[1]);
  return resolution / SLD_PIXEL_SIZE_M;
}

function serviceIgnoreScaleOn(map: OLMap): boolean {
  const env = serviceLayersOnMap(map)[0]?.getSource()?.getParams()?.ENV;
  return typeof env === 'string' && /(?:^|;)ignore_scale:1(?:;|$)/.test(env);
}

function pointStyleHiddenBeyond3000(layerName: string, styleName: string | undefined): boolean {
  const style = (styleName?.trim() || layerName).trim().toLowerCase();
  return POINT_STYLES_HIDDEN_BEYOND_3000.has(style);
}

/** 멀리서 기호가 숨는 점만 그림 요청에서 뺀다. 축척을 모르면 그대로 둔다. */
function filterPointLayersForScale(
  kind: ServiceGeomKind,
  bucket: string[],
  styles: Record<string, string> | null | undefined,
  map: OLMap,
  ignoreScale: boolean,
): string[] {
  if (kind !== 'POINT' || ignoreScale || bucket.length === 0) return bucket;
  const scale = serviceWmsScaleDenominator(map);
  if (scale == null || scale < POINT_SYMBOL_SKIP_SCALE) return bucket;
  return bucket.filter((name) => !pointStyleHiddenBeyond3000(name, styles?.[name]));
}

function pointScaleSkipBand(map: OLMap, ignoreScale: boolean): number {
  if (ignoreScale) return 0;
  const scale = serviceWmsScaleDenominator(map);
  return scale != null && scale >= POINT_SYMBOL_SKIP_SCALE ? 1 : 0;
}

const UF_DIV_QUERY_GROUPS = ['상수', '급수구역', '하수', '배수설비', '광역상수', '가스', '도시가스', 'LPG배관', '전기', '통신'];

/** 지하시설물 분할 레이어의 구분 조건. 세 장으로 합쳐도 우수·오수 관이 섞이지 않게 한다. */
const UF_DIV_QUERY_BY_TABLE = (() => {
  const out = new Map<string, string>();
  for (const row of defineLayerTables as Array<Record<string, unknown>>) {
    const group = String(row.define_table_group ?? '').trim();
    if (!UF_DIV_QUERY_GROUPS.some((allowed) => group === allowed || group.startsWith(allowed))) continue;
    const name = String(row.define_table_name ?? '').trim().toLowerCase();
    const query = String(row.define_table_div_query ?? '').trim();
    if (name && query) out.set(name, query);
  }
  return out;
})();

function readLowerNameSet(map: OLMap, key: string): Set<string> {
  const raw = map.get(key);
  const out = new Set<string>();
  if (!Array.isArray(raw)) return out;
  for (const item of raw) {
    const name = String(item ?? '').trim().toLowerCase();
    if (name) out.add(name);
  }
  return out;
}

function readSearchCqlByTable(map: OLMap): Record<string, string> {
  const raw = map.get('layerSearchCqlByTable');
  if (!raw || typeof raw !== 'object') return {};
  return raw as Record<string, string>;
}

function mergedLayerCql(
  name: string,
  extraByLayer: Record<string, string> | null | undefined,
  searchByTable: Record<string, string>,
): string | null {
  const key = name.trim().toLowerCase();
  const div = UF_DIV_QUERY_BY_TABLE.get(key) ?? null;
  const searchRaw = searchByTable[name] ?? searchByTable[key] ?? '';
  const search = searchRaw.trim() && searchRaw.trim() !== 'INCLUDE' ? searchRaw.trim() : null;
  const extraRaw = extraByLayer?.[name] ?? extraByLayer?.[key] ?? '';
  const extra = extraRaw.trim() && extraRaw.trim() !== 'INCLUDE' ? extraRaw.trim() : null;
  const merged = mergeCqlParts(div, search, extra);
  return merged === 'INCLUDE' ? null : merged;
}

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
    .then(({ buffer, mime }) => {
      markFirstServiceWmsReady();
      assignWmsImage(img, buffer, mime, () => fail('image decode failed'));
    })
    .catch((err) => fail('WMS load failed', err));
}

/**
 * WMS GetMap 로드 (serviceLayer 전용).
 * - 짧은 URL: GET fetch — `img.src` 직결 시 XML 예외가 EncodingError로 터지는 것 방지
 * - 긴 URL: POST. AdvancedDispatchFilter 대응으로 SERVICE/REQUEST는 쿼리에 유지
 * - 응답 매직바이트를 확인한 뒤에만 img 에 넣음 (XML·HTML 디코드 EncodingError 방지)
 * - 실패 시 투명 픽셀 + console.warn (디버깅용)
 */
function wmsLayersParam(src: string): string {
  const qIndex = src.indexOf('?');
  const query = qIndex >= 0 ? src.slice(qIndex + 1) : src;
  const params = new URLSearchParams(query);
  return params.get('LAYERS') ?? params.get('layers') ?? '';
}

function isHeavyServiceWms(src: string): boolean {
  return /(?:^|,)(?:[\w]+:)?(?:[\w]+_cons_as|swl_pipe_lm[\w]*|swl_conn_ls|swl_side_ls)(?:,|$)/i.test(
    wmsLayersParam(src),
  );
}

function isConsServiceWms(src: string): boolean {
  return /(?:^|,)(?:[\w]+:)?[\w]+_cons_as(?:,|$)/i.test(wmsLayersParam(src));
}

function isLineServiceWms(src: string): boolean {
  return isHeavyServiceWms(src) && !isConsServiceWms(src);
}

function isPointServiceWms(src: string): boolean {
  return /(?:^|,)(?:[\w]+:)?[\w]+_ps(?:_[\w]+)?(?:,|$)/i.test(wmsLayersParam(src));
}

/** 공사면·관로·점 글자 안티앨리어스를 글자에만 두어, 새로고침 때 그림 대기를 줄인다. */
function withHeavyRenderHints(src: string): string {
  if (
    (!isConsServiceWms(src) && !isLineServiceWms(src) && !isPointServiceWms(src)) ||
    /(?:^|[?&])FORMAT_OPTIONS=/i.test(src)
  ) {
    return src;
  }
  return `${src}${src.includes('?') ? '&' : '?'}FORMAT_OPTIONS=${encodeURIComponent('antialias:text')}`;
}

function startServiceWmsFetch(src: string, signal?: AbortSignal): Promise<Response> {
  if (src.length <= WMS_GET_URL_MAX_LEN) {
    return fetch(src, { method: 'GET', priority: 'high', signal } as RequestInit);
  }
  const url = new URL(src);
  const body = url.search.startsWith('?') ? url.search.slice(1) : url.search;
  if (!body) return fetch(src, { method: 'GET', priority: 'high', signal } as RequestInit);
  const params = new URLSearchParams(body);
  const service = params.get('SERVICE') ?? params.get('service') ?? 'WMS';
  const requestName = params.get('REQUEST') ?? params.get('request') ?? 'GetMap';
  const baseUrl =
    `${url.origin}${url.pathname}` +
    `?SERVICE=${encodeURIComponent(service)}&REQUEST=${encodeURIComponent(requestName)}`;
  return fetch(baseUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
    priority: 'high',
    signal,
  } as RequestInit);
}

type ServiceWmsJob = {
  src: string;
  sourceKey: string;
  resolve: (res: Response) => void;
  reject: (err: unknown) => void;
};

const pendingServiceWmsJobs: ServiceWmsJob[] = [];
const inflightServiceWms = new Map<string, AbortController>();
let serviceWmsPumpRunning = false;
let serviceWmsLoaderSeq = 0;

async function runServiceWmsGroup(jobs: ServiceWmsJob[]): Promise<void> {
  await Promise.all(
    jobs.map(async (job) => {
      // 레이어 이름만 쓰면 분할 좌·우가 같은 장을 서로 취소한다.
      const key = job.sourceKey || wmsLayersParam(job.src) || job.src;
      inflightServiceWms.get(key)?.abort();
      const ac = new AbortController();
      inflightServiceWms.set(key, ac);
      try {
        const res = await startServiceWmsFetch(withHeavyRenderHints(job.src), ac.signal);
        if (inflightServiceWms.get(key) === ac) inflightServiceWms.delete(key);
        job.resolve(res);
      } catch (err) {
        if (inflightServiceWms.get(key) === ac) inflightServiceWms.delete(key);
        job.reject(err);
      }
    }),
  );
}

async function pumpServiceWmsJobs(): Promise<void> {
  if (serviceWmsPumpRunning) return;
  serviceWmsPumpRunning = true;
  try {
    await new Promise((resolve) => setTimeout(resolve, 0));
    while (pendingServiceWmsJobs.length > 0) {
      const jobs = pendingServiceWmsJobs.splice(0);
      const cons = jobs.filter((job) => isConsServiceWms(job.src));
      const line = jobs.filter((job) => isHeavyServiceWms(job.src) && !isConsServiceWms(job.src));
      const light = jobs.filter((job) => !isHeavyServiceWms(job.src));
      if (cons.length > 0) await runServiceWmsGroup(cons);
      if (line.length > 0) await runServiceWmsGroup(line);
      if (light.length > 0) await runServiceWmsGroup(light);
    }
  } finally {
    serviceWmsPumpRunning = false;
    if (pendingServiceWmsJobs.length > 0) void pumpServiceWmsJobs();
  }
}

/** 같은 화면의 그림 요청을 모아 공사면 → 관로 → 나머지 순으로 보낸다. */
function enqueueServiceWmsFetch(src: string, sourceKey: string): Promise<Response> {
  return new Promise((resolve, reject) => {
    pendingServiceWmsJobs.push({ src, sourceKey, resolve, reject });
    void pumpServiceWmsJobs();
  });
}

function createServiceWmsImageLoadFunction(): (image: ImageWrapper, src: string) => void {
  const sourceKey = `svc-wms:${++serviceWmsLoaderSeq}`;
  return (image, src) => {
    const img = image.getImage() as HTMLImageElement;
    const fail = (reason: string, detail?: unknown) => {
      warnServiceWmsFallback(reason, detail);
      img.src = TRANSPARENT_PIXEL;
    };

    if (!src) {
      fail('empty WMS src');
      return;
    }

    loadWmsImage(img, enqueueServiceWmsFetch(src, sourceKey), fail);
  };
}

/** 데이터조회 그림 장. 예전 지도와 같이 면·선·점만 나눈다. 점형심볼은 점 장에 넣는다. */
export const SERVICE_GEOM_KINDS = ['POLYGON', 'LINE', 'POINT'] as const;
export type ServiceGeomKind = (typeof SERVICE_GEOM_KINDS)[number];

/**
 * 공사면이 다른 면과 한 장에 있으면 그림 대기가 길다.
 * 쌓임 순서를 지키려고 공사면 앞·공사면·뒤를 나눈다. 선은 한 장, 점은 두 장.
 */
const SERVICE_LAYER_SLOTS = [
  { key: 'POLYGON', kind: 'POLYGON' },
  { key: 'POLYGON_CONS', kind: 'POLYGON' },
  { key: 'POLYGON_TOP', kind: 'POLYGON' },
  { key: 'LINE', kind: 'LINE' },
  { key: 'POINT', kind: 'POINT' },
  { key: 'POINT_TOP', kind: 'POINT' },
] as const;
type ServiceLayerSlotKey = (typeof SERVICE_LAYER_SLOTS)[number]['key'];

function isHeavyConsPolygon(name: string): boolean {
  return /_cons_as$/i.test(name);
}

function serviceLayerGeomBucket(
  name: string,
  types: Record<string, LayerDbGeometryKind>,
): ServiceGeomKind {
  const kind = wmsLayerStackKind(name, types);
  if (kind === 'POLYGON' || kind === 'LINE') return kind;
  if (kind === 'POINT' || kind === 'SYMBOL') return 'POINT';
  return 'LINE';
}

function namesForServiceSlot(
  slotKey: ServiceLayerSlotKey,
  kind: ServiceGeomKind,
  names: string[],
  types: Record<string, LayerDbGeometryKind>,
): string[] {
  const bucket = names.filter((n) => serviceLayerGeomBucket(n, types) === kind);
  if (kind === 'POINT') {
    const mid = Math.ceil(bucket.length / 2);
    if (slotKey === 'POINT') return bucket.slice(0, mid);
    if (slotKey === 'POINT_TOP') return bucket.slice(mid);
    return [];
  }
  if (kind !== 'POLYGON') return bucket;
  const consIndex = bucket.findIndex((name) => isHeavyConsPolygon(name));
  if (consIndex < 0) return slotKey === 'POLYGON' ? bucket : [];
  if (slotKey === 'POLYGON') return bucket.slice(0, consIndex);
  if (slotKey === 'POLYGON_CONS') return bucket.slice(consIndex, consIndex + 1);
  if (slotKey === 'POLYGON_TOP') return bucket.slice(consIndex + 1);
  return [];
}

function createServiceGeomLayer(kind: ServiceGeomKind, slotKey: ServiceLayerSlotKey): ImageLayer<ImageWMS> {
  const geoServerBase = getGeoServerBase();
  const wmsUrl = `${geoServerBase}/${WORKSPACE}/wms`;

  const layer = new ImageLayer({
    visible: false,
    source: new ImageWMS({
      url: wmsUrl,
      // 1.3.0은 5181 가로·세로 순서를 서버가 반대로 읽어 위치가 어긋난다.
      params: {
        VERSION: '1.1.1',
        LAYERS: '',
        STYLES: '',
        // 미설정 시 GeoServer가 흰 배경 이미지를 내려 배경지도·타일을 통째로 가림
        TRANSPARENT: true,
        // inimage 예외는 PNG로 에러 문구가 그려져 실패 감지 불가 → xml로 받아 투명 픽셀로 대체
        EXCEPTIONS: 'application/vnd.ogc.se_xml',
      },
      serverType: 'geoserver',
      projection: SERVICE_WMS_DATA_PROJECTION,
      // 1 미만이면 요청 그림이 화면보다 작아 관로·공사면이 상하좌우에서 잘린다.
      ratio: 1,
      imageLoadFunction: createServiceWmsImageLoadFunction(),
    }),
  });

  layer.set('serviceLayer', true);
  layer.set('serviceLayerGeom', slotKey);
  markLayerGeomStack(layer, kind);
  return layer;
}

/**
 * 데이터조회 WMS — 면은 공사면 기준, 점은 두 장으로 나눈다. 화면 전체를 장마다 GetMap 1회.
 * CQL 등으로 URL이 길어질 수 있어 이미지 로드는 POST로 전송.
 */
export function createServiceLayers(): ImageLayer<ImageWMS>[] {
  return SERVICE_LAYER_SLOTS.map((slot) => createServiceGeomLayer(slot.kind, slot.key));
}

type ServiceWmsLayer = {
  get(key: string): unknown;
  getVisible(): boolean;
  setVisible(v: boolean): void;
  changed?(): void;
  getSource(): {
    getParams(): Record<string, string | undefined>;
    updateParams?(p: Record<string, string | undefined>): void;
    changed(): void;
  } | null;
};

function serviceLayersOnMap(map: OLMap): ServiceWmsLayer[] {
  return map.getLayers().getArray().filter((layer) => layer.get('serviceLayer')) as unknown as ServiceWmsLayer[];
}

/** DB 저장·삭제 후 WMS 뷰포트 이미지 캐시 갱신 */
export function refreshServiceWmsLayer(map: OLMap | null | undefined): void {
  if (!map) return;
  const stamp = String(Date.now());
  for (const serviceLayer of serviceLayersOnMap(map)) {
    const source = serviceLayer.getSource();
    if (!source) continue;
    if (typeof source.updateParams === 'function') {
      source.updateParams({ ...source.getParams(), _dc: stamp });
    }
    source.changed();
    serviceLayer.changed?.();
  }
  map.render();
}

/**
 * 위상분석 임시 숨김·관망 검색 조건이 바뀌면, 마지막 데이터조회 장 구성을 다시 맞춘다.
 * React 동기화가 다시 돌기 전에도 그림 장만 다시 받게 한다.
 */
export function reapplyStoredServiceLayers(
  map: OLMap | null | undefined,
  options?: { refresh?: boolean },
): void {
  if (!map) return;
  const stored = map.get('serviceLayerSyncNames');
  if (!Array.isArray(stored)) {
    refreshServiceWmsLayer(map);
    return;
  }
  const hide = readLowerNameSet(map, 'ufTempHideTables');
  const types = (map.get('serviceLayerSyncTypes') ?? {}) as Record<string, LayerDbGeometryKind>;
  const styles = (map.get('serviceLayerSyncStyles') ?? null) as Record<string, string> | null;
  const extra = (map.get('serviceLayerSyncExtraCql') ?? null) as Record<string, string> | null;
  const searchByTable = readSearchCqlByTable(map);
  const names = sortLayerNamesForWmsStack(
    stored.map((n) => String(n ?? '').trim()).filter((n) => n && !hide.has(n.toLowerCase())),
    types,
  );
  const forceRefresh = options?.refresh === true;
  const serviceLayers = serviceLayersOnMap(map);
  const ignoreScale = serviceIgnoreScaleOn(map);
  for (const slot of SERVICE_LAYER_SLOTS) {
    const layer = serviceLayers.find((item) => item.get('serviceLayerGeom') === slot.key);
    const source = layer?.getSource();
    if (!layer || !source) continue;
    const params = source.getParams();
    const bucket = filterPointLayersForScale(
      slot.kind,
      namesForServiceSlot(slot.key, slot.kind, names, types),
      styles,
      map,
      ignoreScale,
    );
    if (bucket.length === 0) {
      if (!forceRefresh && !layer.getVisible() && (params.LAYERS ?? '') === '') continue;
      source.updateParams?.({ LAYERS: '', STYLES: '', CQL_FILTER: undefined });
      layer.setVisible(false);
      continue;
    }
    const cqlArr = bucket.map((n) => mergedLayerCql(n, extra, searchByTable) ?? 'INCLUDE');
    const allInclude = cqlArr.every((c) => c === 'INCLUDE');
    const layersParam = bucket.map((n) => `${WORKSPACE}:${n}`).join(',');
    const stylesParam = bucket.map((n) => styles?.[n]?.trim() || n).join(',');
    const cqlParam = allInclude ? '' : cqlArr.join(';');
    const same =
      layer.getVisible() &&
      params.LAYERS === layersParam &&
      params.STYLES === stylesParam &&
      (params.CQL_FILTER ?? '') === cqlParam;
    if (same && !forceRefresh) continue;
    source.updateParams?.({
      LAYERS: layersParam,
      STYLES: stylesParam,
      CQL_FILTER: allInclude ? undefined : cqlParam,
      _dc: String(Date.now()),
      TRANSPARENT: 'true',
      EXCEPTIONS: 'application/vnd.ogc.se_xml',
    });
    layer.setVisible(true);
  }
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
  const [pointScaleBand, setPointScaleBand] = useState(0);
  const forceBottomKey = Array.from(wmsForceBottomLayerNames ?? [])
    .map((n) => String(n).trim().toLowerCase())
    .filter(Boolean)
    .sort()
    .join(',');

  useEffect(() => {
    if (!mapReady || !map) return;
    const updateBand = () => {
      const next = pointScaleSkipBand(map, iconScaleSizeOn);
      setPointScaleBand((prev) => (prev === next ? prev : next));
    };
    updateBand();
    map.on('moveend', updateBand);
    map.on('change:size', updateBand);
    return () => {
      map.un('moveend', updateBand);
      map.un('change:size', updateBand);
    };
  }, [map, mapReady, iconScaleSizeOn]);

  useEffect(() => {
    if (!mapReady || !map) return;

    const serviceLayers = serviceLayersOnMap(map);
    if (serviceLayers.length === 0) return;

    const hideAll = () => {
      for (const serviceLayer of serviceLayers) {
        const source = serviceLayer.getSource();
        if (!source) continue;
        const params = source.getParams();
        if (typeof source.updateParams === 'function') {
          source.updateParams({ LAYERS: '', STYLES: '', CQL_FILTER: undefined });
        }
        delete params.CQL_FILTER;
        serviceLayer.setVisible(false);
      }
    };

    if (visibleLayerNames.size === 0) {
      const syncKey = 'empty';
      if (lastSyncKeyRef.current === syncKey && serviceLayers.every((layer) => !layer.getVisible())) return;
      lastSyncKeyRef.current = syncKey;
      map.set('serviceLayerSyncNames', []);
      hideAll();
      return;
    }

    const hide = readLowerNameSet(map, 'ufTempHideTables');
    const resolvedNames = resolveMapServiceWmsLayerNames(
      Array.from(visibleLayerNames).filter((n) => !isOrthoDataQueryLayerId(n))
    );
    map.set('serviceLayerSyncNames', resolvedNames);
    map.set('serviceLayerSyncTypes', layerGeometryTypes ?? {});
    map.set('serviceLayerSyncStyles', serviceWmsStyleByLayer ?? null);
    map.set('serviceLayerSyncExtraCql', serviceWmsCqlByLayer ?? null);
    const rawNames = resolvedNames.filter((n) => !hide.has(n.trim().toLowerCase()));
    // 기하 타입 없어도 강제 하단(시설물·보조 레이어) 정렬은 항상 적용
    const names = sortLayerNamesForWmsStack(
      rawNames,
      layerGeometryTypes ?? {},
      wmsForceBottomLayerNames
    );
    const searchByTable = readSearchCqlByTable(map);
    const filters = filterRef.current;
    const wkt = typeof spatialFilterWkt === 'string' && spatialFilterWkt.trim() ? spatialFilterWkt.trim() : null;
    const hidden = hiddenRef.current;
    const extraByLayer = extraCqlRef.current;
    const types = layerGeometryTypes ?? {};

    const bucketParams = SERVICE_LAYER_SLOTS.map((slot) => {
      const bucket = filterPointLayersForScale(
        slot.kind,
        namesForServiceSlot(slot.key, slot.kind, names, types),
        serviceWmsStyleByLayer,
        map,
        iconScaleSizeOn,
      );
      const layersParam = bucket.map((n) => `${WORKSPACE}:${n}`).join(',');
      const stylesParam = bucket.map((n) => serviceWmsStyleByLayer?.[n]?.trim() || n).join(',');
      const cqlArr = bucket.map((n) => {
        const base = filterRowsToCql(filters?.get(n) ?? []);
        const spatialCql = wkt ? `INTERSECTS(geom, ${spatialWktForLayer(wkt)})` : null;
        const excludeCql = buildExcludeFeatureKeysCql(hidden?.get(n) ?? [], n);
        const extraCql = mergedLayerCql(n, extraByLayer, searchByTable);
        return mergeCqlParts(base, spatialCql, excludeCql, extraCql);
      });
      const allInclude = cqlArr.length === 0 || cqlArr.every((c) => c === 'INCLUDE');
      const cqlParam = allInclude ? '' : cqlArr.join(';');
      return { kind: slot.key, bucket, layersParam, stylesParam, cqlParam, allInclude };
    });

    const envSource = serviceLayers[0]?.getSource();
    const envParam = mergeIgnoreScaleEnv(
      typeof envSource?.getParams().ENV === 'string' ? envSource.getParams().ENV : undefined,
      iconScaleSizeOn,
    );
    const syncKey = `${bucketParams.map((b) => `${b.kind}:${b.layersParam}|${b.stylesParam}|${b.cqlParam}`).join(';')}|fb:${forceBottomKey}|env:${envParam}`;

    if (lastSyncKeyRef.current === syncKey) {
      const already = bucketParams.every((bucket) => {
        const layer = serviceLayers.find((item) => item.get('serviceLayerGeom') === bucket.kind);
        const params = layer?.getSource()?.getParams();
        if (!layer || !params) return false;
        if (bucket.bucket.length === 0) return !layer.getVisible();
        return (
          layer.getVisible() &&
          params.LAYERS === bucket.layersParam &&
          params.STYLES === bucket.stylesParam &&
          (params.CQL_FILTER ?? '') === bucket.cqlParam &&
          (params.ENV ?? '') === envParam
        );
      });
      if (already) return;
    }
    lastSyncKeyRef.current = syncKey;

    for (const bucket of bucketParams) {
      const serviceLayer = serviceLayers.find((item) => item.get('serviceLayerGeom') === bucket.kind);
      const source = serviceLayer?.getSource();
      if (!serviceLayer || !source) continue;
      const params = source.getParams();
      const update =
        typeof source.updateParams === 'function'
          ? (next: Record<string, string | undefined>) => source.updateParams!(next)
          : (next: Record<string, string | undefined>) => {
              Object.assign(params, next);
              source.changed();
            };

      if (bucket.bucket.length === 0) {
        if (!serviceLayer.getVisible() && (params.LAYERS ?? '') === '') continue;
        update({ LAYERS: '', STYLES: '', CQL_FILTER: undefined });
        delete params.CQL_FILTER;
        serviceLayer.setVisible(false);
        continue;
      }

      const currentEnv = typeof params.ENV === 'string' ? params.ENV : '';
      const alreadySame =
        serviceLayer.getVisible() &&
        params.LAYERS === bucket.layersParam &&
        params.STYLES === bucket.stylesParam &&
        (params.CQL_FILTER ?? '') === bucket.cqlParam &&
        currentEnv === (envParam || '');
      if (alreadySame) continue;

      if (bucket.allInclude) {
        update({
          LAYERS: bucket.layersParam,
          STYLES: bucket.stylesParam,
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
          LAYERS: bucket.layersParam,
          STYLES: bucket.stylesParam,
          CQL_FILTER: bucket.cqlParam,
          ENV: envParam || undefined,
          _dc: String(Date.now()),
          TRANSPARENT: 'true',
          EXCEPTIONS: 'application/vnd.ogc.se_xml',
        });
        if (!envParam) delete params.ENV;
      }
      serviceLayer.setVisible(true);
    }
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
    pointScaleBand,
  ]);
}

export { WORKSPACE };
