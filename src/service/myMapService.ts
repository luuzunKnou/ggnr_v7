/**
 * 나의지도 — 개인 SHP/Excel 레이어 생성·목록·수정·삭제
 */
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import path from 'node:path';
import { sql } from 'drizzle-orm';
import { getSessionUsrId } from '@/lib/auth/guard';
import { resolveGgnrDataDir } from '@/lib/turbopackFsPath';
import { safeTableName } from '@/lib/shpTableName';
import { reorderDefineLayerTableRow, reorderDefineLayerTablesArray } from '@/lib/defineLayerTableRowOrder';
import { db, pool } from '@/database/db';
import {
  createTableFromExcel,
  createDefineTableAndFieldsForExcel,
  type ExcelColumnDef,
  type ExcelRowInput,
} from '@/service/excelUploadService';
import {
  createTableFromShp,
  createDefineTableAndFieldsByTableName,
  createGeoServerLayerForTableName,
  createGeoServerStyleForTableName,
  exportLayerTableToShp,
  getShpGeometryType,
  type ShpGeometryType,
} from '@/service/shpUploadService';
import { deletePublishedGeoServerLayer, updateGeoServerStyle } from '@/service/devTestService';
import type { GeometryType, StyleProps } from '@/lib/geoserverStyleUtils';
import { resolveParcelsBatch, type MyMapAddrFailReason } from '@/lib/myMapAddressResolve';

const DEFINE_LAYER_TABLES_PATH = path.join(process.cwd(), 'src', 'config', 'defineLayer', 'tables.json');
const DEFINE_LAYER_FIELDS_DIR = path.join(process.cwd(), 'src', 'config', 'defineLayer', 'fields');

function throwHttp(status: number, message: string): never {
  throw Object.assign(new Error(message), { status });
}

async function requireUsr(): Promise<string> {
  const usrId = await getSessionUsrId();
  if (!usrId) throwHttp(401, '로그인이 필요합니다.');
  return usrId;
}

function usrToken(usrId: string): string {
  return safeTableName(usrId).slice(0, 24) || 'user';
}

/** 필지 목록 하위 테이블 접미사 (주소 방식 Excel 레이어) */
const MY_MAP_PARCEL_TABLE_SUFFIX = '_jijuk';
/** PostgreSQL 이름 최대 63자 − 하위 테이블 접미사 */
const MY_MAP_TABLE_NAME_MAX = 63 - MY_MAP_PARCEL_TABLE_SUFFIX.length;

function myMapParcelTableName(tableName: string): string {
  return `${tableName}${MY_MAP_PARCEL_TABLE_SUFFIX}`;
}

function buildTableName(usrId: string, layerKey: string): string {
  const key = safeTableName(layerKey);
  if (!key) throwHttp(400, '영문명이 올바르지 않습니다.');
  // «…_jijuk» 은 필지 목록 하위 테이블 이름과 겹치므로 레이어 영문명으로 쓰지 않는다
  if (key.endsWith(MY_MAP_PARCEL_TABLE_SUFFIX)) {
    throwHttp(400, `영문명은 «${MY_MAP_PARCEL_TABLE_SUFFIX}» 로 끝날 수 없습니다.`);
  }
  const prefix = `user_${usrToken(usrId)}_`;
  const name = `${prefix}${key}`;
  // 이름이 63자를 넘으면 PostgreSQL 이 잘라 하위 테이블과 이름이 겹칠 수 있다
  if (name.length > MY_MAP_TABLE_NAME_MAX) {
    throwHttp(400, `영문명이 너무 깁니다. ${Math.max(1, MY_MAP_TABLE_NAME_MAX - prefix.length)}자 이내로 줄여 주세요.`);
  }
  return name;
}

export type MyMapStyle = {
  stroke?: string;
  strokeWidth?: number;
  /** 선 투명도 0~1 (기본 1) */
  strokeOpacity?: number;
  fill?: string;
  fillOpacity?: number;
  pointRadius?: number;
};

/** 동일 영문명 충돌 시 — drop: 삭제 후 재생성 */
export type MyMapConflictMode = 'drop';

function throwLayerExists(layerKey: string, existingName?: string): never {
  const label = existingName?.trim() ? `${layerKey} / ${existingName.trim()}` : layerKey;
  throwHttp(409, `이미 존재하는 레이어명입니다. (${label})`);
}

function toGeometryType(geomType: string): GeometryType {
  const g = String(geomType ?? '').toUpperCase();
  if (g.includes('POINT')) return 'POINT';
  if (g.includes('LINE')) return 'LINE';
  return 'POLYGON';
}

function myMapStyleToStyleProps(style: MyMapStyle, geomType: string): StyleProps {
  const geometryType = toGeometryType(geomType);
  const stroke = String(style.stroke || '#2563eb');
  const fill = String(style.fill || '#93c5fd');
  const strokeWidth = Number(style.strokeWidth);
  const fillOpacity = Number(style.fillOpacity);
  const pointRadius = Number(style.pointRadius);
  const strokeOpacityRaw = Number(style.strokeOpacity);
  const strokeOpacity = Number.isFinite(strokeOpacityRaw) ? Math.min(1, Math.max(0, strokeOpacityRaw)) : 1;
  if (geometryType === 'LINE') {
    return {
      strokeColor: stroke,
      strokeWidth: Number.isFinite(strokeWidth) ? strokeWidth : 2,
      strokeOpacity,
      opacity: 1,
    };
  }
  if (geometryType === 'POINT') {
    const size = Number.isFinite(pointRadius) && pointRadius > 0 ? pointRadius : 8;
    return {
      fillColor: fill,
      strokeColor: stroke,
      strokeWidth: Number.isFinite(strokeWidth) ? strokeWidth : 1.5,
      strokeOpacity,
      opacity: Number.isFinite(fillOpacity) ? fillOpacity : 0.85,
      size,
      markSize: size,
    };
  }
  return {
    fillColor: fill,
    strokeColor: stroke,
    strokeWidth: Number.isFinite(strokeWidth) ? strokeWidth : 1.5,
    strokeOpacity,
    opacity: Number.isFinite(fillOpacity) ? fillOpacity : 0.7,
  };
}

async function applyMyMapStyleToGeoServer(tableName: string, geomType: string, style: MyMapStyle) {
  const geometryType = toGeometryType(geomType);
  const styleProps = myMapStyleToStyleProps(style, geomType);
  const res = await updateGeoServerStyle({
    name: tableName,
    layerName: tableName,
    geometryType,
    styleProps,
    preserveExtraRules: false,
  });
  if (!res.success) {
    console.warn('[myMapService] GeoServer style update:', res.error);
  }
  return res;
}

export type MyMapLayerRecord = {
  tableName: string;
  usrId: string;
  layerKey: string;
  layerName: string;
  layerGroup: string;
  geomType: 'POINT' | 'LINE' | 'POLYGON' | string;
  source: 'shp' | 'excel';
  coorStand: 'geometry' | 'XY' | 'ADDR';
  style: MyMapStyle;
  /** 주소 방식 Excel: 필지 목록 하위 테이블 (layer.{tableName}_jijuk, parent_id → ogc_fid) */
  parcelTable?: string;
  createdAt: string;
  updatedAt?: string;
};

type RegistryFile = { layers: MyMapLayerRecord[] };

function registryPath(): string {
  return path.join(resolveGgnrDataDir(), 'my_map', 'registry.json');
}

async function readRegistry(): Promise<RegistryFile> {
  const p = registryPath();
  try {
    const raw = await fs.readFile(p, 'utf-8');
    const parsed = JSON.parse(raw) as RegistryFile;
    if (!parsed || !Array.isArray(parsed.layers)) return { layers: [] };
    return { layers: parsed.layers };
  } catch {
    return { layers: [] };
  }
}

async function writeRegistry(data: RegistryFile): Promise<void> {
  const p = registryPath();
  await fs.mkdir(path.dirname(p), { recursive: true });
  await fs.writeFile(p, JSON.stringify({ layers: data.layers }, null, 2), 'utf-8');
}

async function assertOwned(tableName: string, usrId: string): Promise<MyMapLayerRecord> {
  const reg = await readRegistry();
  const hit = reg.layers.find((l) => l.tableName === tableName && l.usrId === usrId);
  if (!hit) throwHttp(404, '레이어를 찾을 수 없습니다.');
  return hit;
}

async function patchTablesJsonGroup(tableName: string, korName: string, group: string, geomType: string) {
  let tables: Record<string, unknown>[] = [];
  try {
    const raw = await fs.readFile(DEFINE_LAYER_TABLES_PATH, 'utf-8');
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) tables = parsed;
  } catch {
    /* missing */
  }
  const name = tableName.toLowerCase();
  const existing = tables.find((r) => String(r.define_table_name ?? '').trim().toLowerCase() === name);
  const shpType =
    geomType.toUpperCase().includes('POINT')
      ? 'POINT'
      : geomType.toUpperCase().includes('LINE')
        ? 'LINE'
        : 'POLYGON';
  if (!existing) {
    tables.push(
      reorderDefineLayerTableRow({
        define_table_name: tableName,
        define_table_kor_name: korName,
        define_table_shp_type: shpType,
        define_table_read_share: 'P',
        define_table_write_share: 'P',
        define_table_group: group || '나의지도',
        define_table_idx: '0',
        define_table_etc: 'mymap',
        define_table_schema: 'layer',
        define_table_source: 'mymap',
      })
    );
  } else {
    existing.define_table_kor_name = korName;
    existing.define_table_group = group || '나의지도';
    existing.define_table_read_share = 'P';
    existing.define_table_write_share = 'P';
    existing.define_table_etc = 'mymap';
    existing.define_table_source = 'mymap';
    existing.define_table_shp_type = shpType;
  }
  await fs.mkdir(path.dirname(DEFINE_LAYER_TABLES_PATH), { recursive: true });
  await fs.writeFile(
    DEFINE_LAYER_TABLES_PATH,
    JSON.stringify(reorderDefineLayerTablesArray(tables), null, 2),
    'utf-8'
  );
}

async function removeTablesJsonEntry(tableName: string) {
  let tables: Record<string, unknown>[] = [];
  try {
    const raw = await fs.readFile(DEFINE_LAYER_TABLES_PATH, 'utf-8');
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) tables = parsed;
  } catch {
    return;
  }
  const name = tableName.toLowerCase();
  const next = tables.filter((r) => String(r.define_table_name ?? '').trim().toLowerCase() !== name);
  if (next.length === tables.length) return;
  await fs.writeFile(
    DEFINE_LAYER_TABLES_PATH,
    JSON.stringify(reorderDefineLayerTablesArray(next), null, 2),
    'utf-8'
  );
  const fieldsPath = path.join(DEFINE_LAYER_FIELDS_DIR, `table_${tableName}.json`);
  try {
    await fs.unlink(fieldsPath);
  } catch {
    /* ignore */
  }
}

const MY_MAP_OGC_FID = 'ogc_fid';

async function writeFieldsJson(
  tableName: string,
  columns: Array<{
    name: string;
    korName: string;
    isKey?: boolean;
    showList?: boolean;
  }>,
  preferredKey?: string
) {
  const fieldsPath = path.join(DEFINE_LAYER_FIELDS_DIR, `table_${tableName}.json`);
  await fs.mkdir(path.dirname(fieldsPath), { recursive: true });

  const preferred = safeTableName(preferredKey || '');
  const keyFromCols = columns.find((c) => c.isKey && safeTableName(c.name));
  const resolvedKey =
    preferred ||
    (keyFromCols ? safeTableName(keyFromCols.name) : '') ||
    MY_MAP_OGC_FID;

  const ogcFromCols = columns.find((c) => safeTableName(c.name) === MY_MAP_OGC_FID);
  let idx = 1;
  const fieldList: Record<string, unknown>[] = [
    {
      define_field_name: MY_MAP_OGC_FID,
      define_field_kor_name: ogcFromCols?.korName || '고유번호',
      define_field_type: 'NUMBER',
      define_field_idx: idx++,
      define_field_show_list: !!ogcFromCols?.showList,
      define_field_show_search: !!ogcFromCols?.showList,
      define_field_show_detail: true,
      define_field_read_only: true,
      define_field_is_key: resolvedKey === MY_MAP_OGC_FID,
    },
    {
      define_field_name: 'geom',
      define_field_kor_name: 'geom',
      define_field_type: 'TEXT',
      define_field_idx: idx++,
      define_field_show_list: false,
      define_field_show_detail: false,
      define_field_is_key: false,
    },
  ];
  for (const col of columns) {
    const n = safeTableName(col.name);
    if (!n || n === 'gid' || n === 'geom' || n === 'id' || n === MY_MAP_OGC_FID) continue;
    fieldList.push({
      define_field_name: n,
      define_field_kor_name: col.korName || n,
      define_field_type: 'TEXT',
      define_field_idx: idx++,
      define_field_show_list: !!col.showList,
      define_field_show_search: !!col.showList,
      define_field_show_detail: true,
      define_field_is_key: n === resolvedKey,
    });
  }
  await fs.writeFile(fieldsPath, JSON.stringify(fieldList, null, 2), 'utf-8');
}

/**
 * dev 엑셀 공용 필드 정의(createDefineTableAndFieldsForExcel)는 PK 를 'id' 로 적는다.
 * 나의지도 엑셀 테이블 PK 는 ogc_fid 이므로 id 항목을 빼고 ogc_fid 를 넣은 뒤 key 를 맞춘다.
 */
async function replaceDefineIdFieldWithOgcFid(
  tableName: string,
  preferredKey?: string,
  ogcFid?: { korName?: string; showList?: boolean }
) {
  const fieldsPath = path.join(DEFINE_LAYER_FIELDS_DIR, `table_${tableName}.json`);
  try {
    const raw = await fs.readFile(fieldsPath, 'utf-8');
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      const next = parsed.filter(
        (f: Record<string, unknown>) => String(f?.define_field_name ?? '').trim().toLowerCase() !== 'id'
      );
      await fs.writeFile(fieldsPath, JSON.stringify(next, null, 2), 'utf-8');
    }
  } catch {
    /* 파일 없으면 ensureDefaultOgcFidKey 가 만든다 */
  }
  await ensureDefaultOgcFidKey(tableName, preferredKey || MY_MAP_OGC_FID);
  if (ogcFid) {
    try {
      const raw = await fs.readFile(fieldsPath, 'utf-8');
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        for (const f of parsed as Record<string, unknown>[]) {
          if (String(f.define_field_name ?? '').trim().toLowerCase() !== MY_MAP_OGC_FID) continue;
          const kor = String(ogcFid.korName ?? '').trim();
          if (kor) f.define_field_kor_name = kor;
          f.define_field_show_list = !!ogcFid.showList;
          f.define_field_show_search = !!ogcFid.showList;
        }
        await fs.writeFile(fieldsPath, JSON.stringify(parsed, null, 2), 'utf-8');
      }
    } catch {
      /* 필드 정의 파일 없음 — 기본값 유지 */
    }
  }
}
/** createDefine 결과 위에 key만 맞출 때 — 속성 필드는 유지하고 ogc_fid를 기본 key로 */
async function ensureDefaultOgcFidKey(tableName: string, preferredKey?: string) {
  const fieldsPath = path.join(DEFINE_LAYER_FIELDS_DIR, `table_${tableName}.json`);
  let existing: Record<string, unknown>[] = [];
  try {
    const raw = await fs.readFile(fieldsPath, 'utf-8');
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) existing = parsed;
  } catch {
    existing = [];
  }

  const preferred = safeTableName(preferredKey || '') || MY_MAP_OGC_FID;
  const names = new Set(
    existing.map((f) => String(f.define_field_name ?? '').trim().toLowerCase()).filter(Boolean)
  );
  if (!names.has(MY_MAP_OGC_FID)) {
    existing.unshift({
      define_field_name: MY_MAP_OGC_FID,
      define_field_kor_name: '고유번호',
      define_field_type: 'NUMBER',
      define_field_idx: 0,
      define_field_show_list: false,
      define_field_show_detail: true,
      define_field_read_only: true,
      define_field_is_key: false,
    });
  }

  const hasPreferred = existing.some(
    (f) => String(f.define_field_name ?? '').trim().toLowerCase() === preferred
  );
  const resolvedKey = hasPreferred ? preferred : MY_MAP_OGC_FID;

  for (const f of existing) {
    const n = String(f.define_field_name ?? '').trim().toLowerCase();
    f.define_field_is_key = n === resolvedKey;
  }

  await fs.mkdir(path.dirname(fieldsPath), { recursive: true });
  await fs.writeFile(fieldsPath, JSON.stringify(existing, null, 2), 'utf-8');
}

async function readFieldsJson(tableName: string): Promise<
  Array<{
    defineFieldName: string;
    defineFieldKorName: string;
    defineFieldIsKey: boolean;
    defineFieldShowList: boolean;
  }>
> {
  const candidates = [
    path.join(DEFINE_LAYER_FIELDS_DIR, `table_${tableName}.json`),
    path.join(DEFINE_LAYER_FIELDS_DIR, `table_${tableName.toLowerCase()}.json`),
  ];
  for (const p of candidates) {
    try {
      const raw = await fs.readFile(p, 'utf-8');
      const arr = JSON.parse(raw);
      if (!Array.isArray(arr)) continue;
      return arr
        .map((r: Record<string, unknown>) => ({
          defineFieldName: String(r.define_field_name ?? ''),
          defineFieldKorName: String(r.define_field_kor_name ?? r.define_field_name ?? ''),
          defineFieldIsKey: !!r.define_field_is_key,
          defineFieldShowList: !!r.define_field_show_list,
        }))
        .filter((f) => f.defineFieldName && f.defineFieldName !== 'geom');
    } catch {
      /* try next */
    }
  }
  return [];
}

async function centroidPointWktFromPolygon(wkt: string): Promise<string | null> {
  try {
    const res = await db.execute(
      sql.raw(
        `SELECT ST_AsText(ST_Centroid(ST_SetSRID(ST_GeomFromText('${wkt.replace(/'/g, "''")}'), 5181))) AS wkt`
      )
    );
    const out = String((res.rows as { wkt?: string }[])[0]?.wkt ?? '').trim();
    return out || null;
  } catch {
    return null;
  }
}

async function transformPointTo5181(
  x: number,
  y: number,
  sourceEpsg: number
): Promise<string | null> {
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  if (sourceEpsg === 5181) return `POINT(${x} ${y})`;
  try {
    const res = await db.execute(
      sql.raw(
        `SELECT ST_AsText(ST_Transform(ST_SetSRID(ST_MakePoint(${x}, ${y}), ${sourceEpsg}), 5181)) AS wkt`
      )
    );
    const out = String((res.rows as { wkt?: string }[])[0]?.wkt ?? '').trim();
    return out || null;
  } catch {
    return null;
  }
}

export async function listMyLayers(params?: { q?: string }) {
  const usrId = await requireUsr();
  const q = String(params?.q ?? '')
    .trim()
    .toLowerCase();
  const reg = await readRegistry();
  let layers = reg.layers.filter((l) => l.usrId === usrId);
  if (q) {
    layers = layers.filter(
      (l) =>
        l.layerName.toLowerCase().includes(q) ||
        l.layerGroup.toLowerCase().includes(q) ||
        l.layerKey.toLowerCase().includes(q) ||
        l.tableName.toLowerCase().includes(q)
    );
  }
  layers.sort((a, b) => {
    const g = a.layerGroup.localeCompare(b.layerGroup, 'ko');
    if (g !== 0) return g;
    return a.layerName.localeCompare(b.layerName, 'ko');
  });
  const groups: Record<string, MyMapLayerRecord[]> = {};
  for (const layer of layers) {
    const g = layer.layerGroup || '나의지도';
    if (!groups[g]) groups[g] = [];
    groups[g].push(layer);
  }
  return { layers, groups };
}

export async function getMyLayer(params: { tableName: string }) {
  const usrId = await requireUsr();
  const tableName = safeTableName(params.tableName);
  const layer = await assertOwned(tableName, usrId);
  const fields = await readFieldsJson(tableName);
  return { layer, fields };
}

/** 필지 목록 조회 최대 건수 (한 행) */
const PARCEL_LIST_MAX = 500;
/**
 * 상세 패널 «필지 목록» — 주소 방식 Excel 레이어의 한 행(ogc_fid)에 속한 필지들.
 * 필지 목록 하위 테이블이 없는 레이어(SHP·좌표 방식·이전에 올린 레이어)는 available=false.
 * 도형은 지도 강조용 GeoJSON(EPSG:3857, 점용대장 필지목록과 같은 형식), 못 찾은 필지는 geom=null.
 */
export async function listMyLayerParcels(params: { tableName: string; parentId: unknown }) {
  const usrId = await requireUsr();
  const tableName = safeTableName(params.tableName);
  const layer = await assertOwned(tableName, usrId);
  const parentId = Number(params.parentId);
  if (!layer.parcelTable) return { success: true as const, available: false as const, parcels: [] };
  if (!Number.isInteger(parentId)) throwHttp(400, '행 번호(ogc_fid)가 올바르지 않습니다.');
  const child = safeTableName(layer.parcelTable);
  if (child !== myMapParcelTableName(tableName)) throwHttp(400, '필지 목록 테이블이 올바르지 않습니다.');
  try {
    const res = await pool.query(
      `SELECT id, parcel_address AS address,
              CASE WHEN geom IS NULL THEN NULL ELSE ST_AsGeoJSON(ST_Transform(geom, 3857)) END AS geom
         FROM layer."${child.replace(/"/g, '""')}"
        WHERE parent_id = $1
        ORDER BY id
        LIMIT ${PARCEL_LIST_MAX}`,
      [parentId]
    );
    const parcels = (res.rows as Array<{ id?: number; address?: string | null; geom?: string | null }>).map((r) => ({
      id: Number(r.id),
      address: String(r.address ?? '').trim(),
      geom: r.geom ? (JSON.parse(r.geom) as unknown) : null,
    }));
    return { success: true as const, available: true as const, parcels };
  } catch (e) {
    // 레지스트리에는 있는데 테이블이 없는 경우(수동 삭제 등)
    console.warn('[myMapService] listMyLayerParcels:', e instanceof Error ? e.message : String(e));
    return { success: true as const, available: false as const, parcels: [] };
  }
}

/** 위치 요약에 쓰는 최대 점 수 */
const REGION_SUMMARY_MAX_POINTS = 500;
type AdminBoundary = { name: string; wkt: string };
let adminBoundaryCache: { sgg: AdminBoundary[] } | null = null;
/**
 * 업로드 미리보기 지도용 — 이 시스템의 시군 경계(경위도 WKT, 단순화).
 * public_layer.sgg 를 읽기만 한다. 테이블이 없으면 빈 목록.
 * 미리보기 가독성을 위해 읍면동 경계·다른 지자체는 내보내지 않는다.
 */
export async function previewAdminBoundaries() {
  await requireUsr();
  if (adminBoundaryCache) return { success: true as const, ...adminBoundaryCache };
  let sgg: AdminBoundary[] = [];
  try {
    const res = await pool.query(
      `SELECT sgg_nm AS name,
              ST_AsText(ST_Transform(ST_SimplifyPreserveTopology(geom, 20), 4326)) AS wkt
         FROM public_layer.sgg
        WHERE geom IS NOT NULL`
    );
    sgg = (res.rows as Array<{ name?: string; wkt?: string }>)
      .map((r) => ({ name: String(r.name ?? '').trim(), wkt: String(r.wkt ?? '').trim() }))
      .filter((r) => r.wkt);
  } catch {
    sgg = [];
  }
  adminBoundaryCache = { sgg };
  return { success: true as const, sgg };
}
/**
 * 업로드 미리보기 — 도형 대표점(경위도)이 이 시스템의 시군 안/밖 어디에 떨어지는지 집계한다.
 * 좌표계를 잘못 고르면 대부분 «시스템 지역 밖»으로 나온다. DB 는 읽기만 한다.
 */
export async function previewRegionSummary(params: { points?: unknown }) {
  await requireUsr();
  const pts = (Array.isArray(params?.points) ? params.points : [])
    .slice(0, REGION_SUMMARY_MAX_POINTS)
    .map((p) => (Array.isArray(p) ? [Number(p[0]), Number(p[1])] : [NaN, NaN]))
    .filter(([x, y]) => Number.isFinite(x) && Number.isFinite(y) && Math.abs(x!) <= 180 && Math.abs(y!) <= 90);
  let systemSgg: string[] = [];
  try {
    const r = await pool.query(`SELECT sgg_nm FROM public_layer.sgg ORDER BY sgg_nm`);
    systemSgg = (r.rows as Array<{ sgg_nm?: string }>).map((x) => String(x.sgg_nm ?? '').trim()).filter(Boolean);
  } catch {
    return { success: true as const, available: false as const, total: pts.length, systemSgg, regions: [], outside: 0 };
  }
  if (pts.length === 0) {
    return { success: true as const, available: true as const, total: 0, systemSgg, regions: [], outside: 0 };
  }
  const res = await pool.query(
    `WITH p AS (
       SELECT ST_Transform(ST_SetSRID(ST_MakePoint(x, y), 4326), 5181) AS g
         FROM unnest($1::float8[], $2::float8[]) AS t(x, y)
     )
     SELECT (SELECT s.sgg_nm FROM public_layer.sgg s WHERE ST_Intersects(s.geom, p.g) LIMIT 1) AS sgg
       FROM p`,
    [pts.map((p) => p[0]), pts.map((p) => p[1])]
  );
  const counts = new Map<string, { sgg: string; count: number }>();
  let outside = 0;
  for (const row of res.rows as Array<{ sgg?: string | null }>) {
    const sgg = String(row.sgg ?? '').trim();
    if (!sgg) {
      outside++;
      continue;
    }
    const cur = counts.get(sgg) ?? { sgg, count: 0 };
    cur.count++;
    counts.set(sgg, cur);
  }
  const regions = [...counts.values()].sort((a, b) => b.count - a.count);
  return { success: true as const, available: true as const, total: pts.length, systemSgg, regions, outside };
}
/** 주소 미리보기에서 매칭 여부를 확인하는 최대 행 수 */
const ADDR_PREVIEW_MAX_ROWS = 5000;
/** 주소 미리보기에서 도형까지 돌려주는 최대 행 수 */
const ADDR_PREVIEW_GEOM_MAX_ROWS = 50;
/**
 * 업로드 2단계 미리보기용 — 주소 후보 목록으로 필지를 찾는다.
 * 모든 행의 매칭 여부·실패 사유를 돌려주고, 도형(EPSG:5181 WKT)은 geomIndexes 행만 돌려준다.
 * DB 를 읽기만 하고 아무것도 저장하지 않는다. 등록(createFromExcel)과 같은 조회 순서를 쓴다.
 * @param params.addresses 행별 후보 주소 배열 (첫 번째가 대표 주소)
 * @param params.geomIndexes 도형이 필요한 행 위치 (addresses 기준, 최대 ADDR_PREVIEW_GEOM_MAX_ROWS 개)
 */
export async function previewAddressGeoms(params: { addresses?: unknown; geomIndexes?: unknown }) {
  await requireUsr();
  const list = Array.isArray(params?.addresses) ? params.addresses.slice(0, ADDR_PREVIEW_MAX_ROWS) : [];
  const rows = list.map((item) =>
    (Array.isArray(item) ? item : [item]).map((a) => String(a ?? '').trim().slice(0, 300))
  );
  const geomIdx = new Set(
    (Array.isArray(params?.geomIndexes) ? params.geomIndexes : [])
      .map((v) => Number(v))
      .filter((v) => Number.isInteger(v) && v >= 0 && v < rows.length)
      .slice(0, ADDR_PREVIEW_GEOM_MAX_ROWS)
  );
  // 행의 주소 목록은 필지 목록 — 저장과 같게 필지마다 찾는다.
  // 미리보기 도형은 0.5m 단순화 (응답 크기·그리기 시간 감소). 등록은 원본 도형
  const resolved = await resolveParcelsBatch(rows, {
    simplifyMeters: 0.5,
    withGeom: (i) => geomIdx.has(i),
  });
  const results = resolved.map((parcels, i) => {
    const found = parcels.filter((p) => p.pnu).length;
    return {
      parcels: parcels.length,
      found,
      // 도형을 요청한 행만 (찾은 필지의 도형)
      wkts: geomIdx.has(i) ? parcels.map((p) => p.wkt).filter((w): w is string => Boolean(w)) : undefined,
      // 하나도 못 찾았을 때의 사유 (첫 필지 기준, 주소가 없으면 empty)
      reason: found > 0 ? null : parcels.length === 0 ? ('empty' as const) : (parcels[0]!.reason ?? 'parse'),
    };
  });
  return { success: true as const, results };
}
/** 클라이언트가 주소 열을 정규화해 행에 실어 보내는 키 (정규화된 후보 주소 배열) */
const MY_MAP_NORM_ADDRS_KEY = '__normAddrs';
/** 클라이언트가 실어 보내는 원본 엑셀 행 번호 (실패 목록 표시용, 저장하지 않음) */
const MY_MAP_ROW_NO_KEY = '__rowNo';
const ADDR_FAILURE_REPORT_MAX = 100;
export async function createFromExcel(params: {
  layerKey: string;
  layerName: string;
  layerGroup?: string;
  keyField: string;
  columns: ExcelColumnDef[];
  /** 고유값(key)이 ogc_fid(기본)일 때 고유번호 필드의 한글명·목록 표시 여부 */
  ogcFid?: { korName?: string; showList?: boolean };
  rows: Array<Record<string, unknown>>;
  coorStand: 'XY' | 'ADDR';
  coorX?: string;
  coorY?: string;
  coorAddr?: string;
  sourceEpsg?: number;
  geomType?: 'POINT' | 'POLYGON';
  style?: MyMapStyle;
  conflictMode?: MyMapConflictMode;
}) {
  const usrId = await requireUsr();
  const layerKey = String(params.layerKey ?? '').trim();
  const layerName = String(params.layerName ?? '').trim();
  const layerGroup = String(params.layerGroup ?? '').trim() || '나의지도';
  const keyField = safeTableName(params.keyField);
  const coorStand = params.coorStand;
  const geomType = params.geomType === 'POLYGON' ? 'POLYGON' : 'POINT';
  const sourceEpsg = Number(params.sourceEpsg) || 5181;
  const conflictMode = params.conflictMode;

  if (!layerKey || !layerName) throwHttp(400, '영문명·한글명이 필요합니다.');
  if (!keyField) throwHttp(400, '고유값 필드가 필요합니다.');
  if (!Array.isArray(params.columns) || params.columns.length === 0) {
    throwHttp(400, '컬럼이 필요합니다.');
  }
  if (coorStand === 'XY' && (!params.coorX || !params.coorY)) {
    throwHttp(400, 'X·Y 컬럼을 지정하세요.');
  }
  if (coorStand === 'ADDR' && !params.coorAddr) {
    throwHttp(400, '주소 컬럼을 지정하세요.');
  }

  const tableName = buildTableName(usrId, layerKey);
  let reg = await readRegistry();
  let existing = reg.layers.find((l) => l.tableName === tableName && l.usrId === usrId) ?? null;

  if (existing && conflictMode === 'drop') {
    await deleteMyLayer({ tableName });
    reg = await readRegistry();
    existing = null;
  } else if (existing) {
    throwLayerExists(layerKey, existing.layerName);
  }

  const columns = params.columns.map((c) => ({
    ...c,
    define_field_name: safeTableName(c.define_field_name),
    define_field_kor_name: String(c.define_field_kor_name || c.define_field_name),
  }));
  {
    const seen = new Map<string, string>();
    for (const c of columns) {
      const prev = seen.get(c.define_field_name);
      if (prev != null) {
        throwHttp(
          400,
          `컬럼 영문명이 겹칩니다: ${c.define_field_name} (${prev}, ${c.define_field_kor_name}). 영문 컬럼명을 서로 다르게 지정하세요.`
        );
      }
      seen.set(c.define_field_name, c.define_field_kor_name);
    }
  }

  const excelRows: ExcelRowInput[] = [];
  /** 주소 매칭 실패 사유별 건수·앞쪽 목록 (4단계 로그용) */
  const addrFailCounts: Partial<Record<MyMapAddrFailReason, number>> = {};
  const addrFailures: Array<{ row: number; address: string; normalized: string; reason: MyMapAddrFailReason }> = [];
  const inputRows = params.rows ?? [];
  /** 주소 방식: 모든 행의 후보 주소를 한꺼번에 필지로 바꾼다 (행마다 DB 조회하지 않음) */
  const tryListOf = (raw: Record<string, unknown>) => {
    const original = String(raw[params.coorAddr!] ?? '').trim();
    // 클라이언트가 정규화한 후보 주소(대표 주소가 첫 번째). 배열이 오면 그대로 쓴다 (빈 배열 = 주소 없음)
    const normalized = Array.isArray(raw[MY_MAP_NORM_ADDRS_KEY])
      ? (raw[MY_MAP_NORM_ADDRS_KEY] as unknown[]).map((a) => String(a ?? '').trim()).filter(Boolean)
      : null;
    return { original, tryList: normalized ?? (original ? [original] : []) };
  };
  // 한 행의 주소 목록은 «필지 목록»이다 (여러 필지면 여러 개). 모든 필지를 한꺼번에 찾고 행별로 다시 묶는다
  const parcelsByRow = coorStand === 'ADDR' ? await resolveParcelsBatch(inputRows.map((r) => tryListOf(r).tryList)) : [];
  /** 일부 필지만 찾은 행 (4단계 로그용) */
  let partialRowCount = 0;
  const partialRows: Array<{ row: number; address: string; missing: string[] }> = [];
  let parcelTotal = 0;
  let parcelMatched = 0;
  for (const [rowIdx, raw] of inputRows.entries()) {
    const attrs: Record<string, unknown> = {};
    for (const col of columns) {
      const n = col.define_field_name;
      attrs[n] = raw[n] ?? raw[col.define_field_name] ?? '';
    }
    if (coorStand === 'XY') {
      const xRaw = raw[params.coorX!];
      const yRaw = raw[params.coorY!];
      const x = Number(xRaw);
      const y = Number(yRaw);
      const geom = await transformPointTo5181(x, y, sourceEpsg);
      excelRows.push({
        attrs,
        parcels: geom
          ? [{ geom, address: '' }]
          : Number.isFinite(x) && Number.isFinite(y)
            ? [{ x, y }]
            : [{}],
      });
    } else {
      const { original } = tryListOf(raw);
      const rowNo = Number(raw[MY_MAP_ROW_NO_KEY]) || excelRows.length + 1;
      const parcels = parcelsByRow[rowIdx] ?? [];
      parcelTotal += parcels.length;
      // 필지마다 자식 행(필지 목록) 하나. 못 찾은 필지는 도형 없이 주소만 남긴다 (추정하지 않음)
      const parcelInputs: NonNullable<ExcelRowInput['parcels']> = [];
      const missing: string[] = [];
      for (const p of parcels) {
        if (p.wkt) {
          parcelMatched++;
          const g = geomType === 'POLYGON' ? p.wkt : await centroidPointWktFromPolygon(p.wkt);
          parcelInputs.push(g ? { geom: g, address: p.address } : { address: p.address });
        } else {
          missing.push(p.address);
          parcelInputs.push({ address: p.address });
        }
      }
      const found = parcels.length - missing.length;
      if (parcels.length === 0 || found === 0) {
        const reason: MyMapAddrFailReason = parcels.length === 0 ? 'empty' : (parcels[0]!.reason ?? 'parse');
        addrFailCounts[reason] = (addrFailCounts[reason] ?? 0) + 1;
        if (addrFailures.length < ADDR_FAILURE_REPORT_MAX) {
          const normalized = parcels.map((p) => p.address).join(' · ');
          addrFailures.push({
            row: rowNo,
            address: original,
            normalized: normalized !== original ? normalized : '',
            reason,
          });
        }
      } else if (missing.length > 0) {
        partialRowCount++;
        if (partialRows.length < ADDR_FAILURE_REPORT_MAX) partialRows.push({ row: rowNo, address: original, missing });
      }
      excelRows.push({ attrs, parcels: parcelInputs.length > 0 ? parcelInputs : [{}] });
    }
  }

  /** 도형이 만들어진 행 수 (주소 매칭 실패·좌표 없음은 도형 없이 저장) */
  const geomFilled = excelRows.filter((r) =>
    r.parcels.some((p) => Boolean(p.geom) || (Number.isFinite(p.x) && Number.isFinite(p.y)))
  ).length;
  const geomStats = {
    geomFilled,
    geomMissing: excelRows.length - geomFilled,
    addrFailCounts,
    addrFailures,
    ...(coorStand === 'ADDR' ? { parcelTotal, parcelMatched, partialRowCount, partialRows } : {}),
  };
  const parcelTable = coorStand === 'ADDR' ? myMapParcelTableName(tableName) : null;
  // ogc_fid 는 테이블 PK 라 속성 컬럼 목록에 없다. createTableFromExcel 의 key 검사용으로 첫 속성 컬럼을 넘긴다
  const tableKeyField = keyField === MY_MAP_OGC_FID ? columns[0]!.define_field_name : keyField;
  const created = await createTableFromExcel({
    tableName,
    tableKorName: layerName,
    keyField: tableKeyField,
    columns,
    geometryType: geomType === 'POLYGON' ? 'Polygon' : 'Point',
    rows: excelRows,
    geomInputSrid: 5181,
    // SHP 레이어와 같게 PK 는 ogc_fid (별도 id 컬럼 없음). parcel_address 는 필지 주소(여러 필지면 «, » 로 이음)
    primaryKeyColumn: 'ogc_fid',
    // 주소 방식: 부모(엑셀 행, 도형 = 필지 합침) + 필지 목록 하위 테이블 {table}_jijuk (필지마다 1행)
    separateJijukTable: Boolean(parcelTable),
    jijukTableComment: `${layerName}_필지목록`,
    // 매칭은 위에서 끝냈다. 못 찾은 필지를 다른 방식으로 다시 찾지 않는다 (데이터 오염 방지)
    noAddressFallback: true,
    // 여러 필지는 녹여 합치지 않고 필지별 면을 묶은 MULTIPOLYGON 으로 (점 방식은 MULTIPOINT)
    parentGeomMerge: 'collect',
  });
  if (!created.success) throwHttp(500, created.error ?? 'Excel 레이어 생성 실패');

  await createDefineTableAndFieldsForExcel({
    tableName,
    tableKorName: layerName,
    geometryType: geomType === 'POLYGON' ? 'Polygon' : 'Point',
    columns,
    group: layerGroup,
  });
  await replaceDefineIdFieldWithOgcFid(tableName, keyField, params.ogcFid);
  await patchTablesJsonGroup(tableName, layerName, layerGroup, geomType);

  const gs = await createGeoServerLayerForTableName({
    tableName,
    geometryType: geomType === 'POLYGON' ? 'POLYGON' : 'POINT',
    group: layerGroup,
  });
  if (!gs.success) {
    console.warn('[myMapService] GeoServer layer:', gs.error);
  } else {
    await createGeoServerStyleForTableName({
      tableName,
      geometryType: geomType === 'POLYGON' ? 'POLYGON' : 'POINT',
      group: layerGroup,
    });
  }

  const style = params.style ?? {};
  if (Object.keys(style).length > 0) {
    await applyMyMapStyleToGeoServer(
      tableName,
      geomType === 'POLYGON' ? 'POLYGON' : 'POINT',
      style
    );
  }

  const now = new Date().toISOString();
  const record: MyMapLayerRecord = {
    tableName,
    usrId,
    layerKey: safeTableName(layerKey),
    layerName,
    layerGroup,
    geomType,
    source: 'excel',
    coorStand,
    style,
    ...(parcelTable ? { parcelTable } : {}),
    createdAt: now,
    updatedAt: now,
  };
  reg.layers.push(record);
  await writeRegistry(reg);
  // created.rowCount 는 필지 목록(자식) 행까지 센다. 로그에는 엑셀 행 수를 쓴다
  return { success: true as const, layer: record, rowCount: excelRows.length, ...geomStats };
}

export async function saveShpBundle(params: {
  layerKey: string;
  files: Array<{ fileName: string; bytes: Buffer }>;
}): Promise<{ pathOrResult: string; absDir: string }> {
  const usrId = await requireUsr();
  const layerKey = safeTableName(params.layerKey);
  if (!layerKey) throwHttp(400, '영문명이 필요합니다.');
  const tableName = buildTableName(usrId, layerKey);
  const relDir = path.posix.join('shp_data', 'mymap', usrToken(usrId), tableName);
  const absDir = path.join(resolveGgnrDataDir(), ...relDir.split('/'));
  await fs.mkdir(absDir, { recursive: true });

  let shpBase = tableName;
  for (const f of params.files) {
    const name = path.basename(f.fileName);
    const lower = name.toLowerCase();
    const dest = path.join(absDir, name);
    await fs.writeFile(dest, f.bytes);
    if (lower.endsWith('.shp')) shpBase = name.replace(/\.shp$/i, '');
  }
  const pathOrResult = path.posix.join(relDir, `${shpBase}.shp`);
  return { pathOrResult, absDir };
}

export async function createFromShp(params: {
  layerKey: string;
  layerName: string;
  layerGroup?: string;
  pathOrResult: string;
  sourceSrsOverride?: string;
  keyField?: string;
  columns?: Array<{ name: string; korName: string; isKey?: boolean; showList?: boolean }>;
  style?: MyMapStyle;
  conflictMode?: MyMapConflictMode;
}) {
  const usrId = await requireUsr();
  const layerKey = String(params.layerKey ?? '').trim();
  const layerName = String(params.layerName ?? '').trim();
  const layerGroup = String(params.layerGroup ?? '').trim() || '나의지도';
  const conflictMode = params.conflictMode;
  if (!layerKey || !layerName) throwHttp(400, '영문명·한글명이 필요합니다.');
  if (!params.pathOrResult?.trim()) throwHttp(400, 'SHP 경로가 필요합니다.');

  const tableName = buildTableName(usrId, layerKey);
  let reg = await readRegistry();
  let existing = reg.layers.find((l) => l.tableName === tableName && l.usrId === usrId) ?? null;

  if (existing && conflictMode === 'drop') {
    await deleteMyLayer({ tableName });
    reg = await readRegistry();
    existing = null;
  } else if (existing) {
    throwLayerExists(layerKey, existing.layerName);
  }

  const created = await createTableFromShp({
    pathOrResult: params.pathOrResult,
    sourceSrsOverride: params.sourceSrsOverride,
    dbSchema: 'layer',
    tableNameOverride: tableName,
    writeMode: 'overwrite',
  });
  if (!created.success) throwHttp(500, created.error ?? 'SHP 레이어 생성 실패');

  const absShp = path.join(resolveGgnrDataDir(), params.pathOrResult.replace(/\//g, path.sep));
  let geomType: ShpGeometryType = 'POLYGON';
  try {
    geomType = await getShpGeometryType(absShp);
  } catch {
    /* default */
  }

  await createDefineTableAndFieldsByTableName({
    tableName,
    geometryType: geomType,
    group: layerGroup,
  });
  await patchTablesJsonGroup(tableName, layerName, layerGroup, geomType);

  // SHP 업로드와 동일 — 기본 key는 ogc_fid, 요청 시 다른 필드로 변경 가능
  if (params.columns?.length) {
    await writeFieldsJson(tableName, params.columns, params.keyField || MY_MAP_OGC_FID);
  } else {
    await ensureDefaultOgcFidKey(tableName, params.keyField || MY_MAP_OGC_FID);
  }

  const gs = await createGeoServerLayerForTableName({
    tableName,
    geometryType: geomType,
    group: layerGroup,
  });
  if (!gs.success) {
    console.warn('[myMapService] GeoServer layer:', gs.error);
  } else {
    await createGeoServerStyleForTableName({
      tableName,
      geometryType: geomType,
      group: layerGroup,
    });
  }

  const style = params.style ?? {};
  if (Object.keys(style).length > 0) {
    await applyMyMapStyleToGeoServer(tableName, geomType, style);
  }

  const now = new Date().toISOString();
  const record: MyMapLayerRecord = {
    tableName,
    usrId,
    layerKey: safeTableName(layerKey),
    layerName,
    layerGroup,
    geomType,
    source: 'shp',
    coorStand: 'geometry',
    style,
    createdAt: now,
    updatedAt: now,
  };
  reg.layers.push(record);
  await writeRegistry(reg);
  return { success: true as const, layer: record };
}

export async function updateMyLayer(params: {
  tableName: string;
  layerName?: string;
  layerGroup?: string;
  fields?: Array<{
    defineFieldName: string;
    defineFieldKorName: string;
    defineFieldIsKey: boolean;
    defineFieldShowList: boolean;
  }>;
  style?: MyMapStyle;
}) {
  const usrId = await requireUsr();
  const tableName = safeTableName(params.tableName);
  const reg = await readRegistry();
  const idx = reg.layers.findIndex((l) => l.tableName === tableName && l.usrId === usrId);
  if (idx < 0) throwHttp(404, '레이어를 찾을 수 없습니다.');
  const prev = reg.layers[idx]!;
  const layerName = String(params.layerName ?? prev.layerName).trim() || prev.layerName;
  const layerGroup = String(params.layerGroup ?? prev.layerGroup).trim() || prev.layerGroup;

  if (params.fields?.length) {
    const keyField =
      params.fields.find((f) => f.defineFieldIsKey)?.defineFieldName || MY_MAP_OGC_FID;
    await writeFieldsJson(
      tableName,
      params.fields
        .filter((f) => f.defineFieldName && f.defineFieldName !== 'gid' && f.defineFieldName !== 'id')
        .map((f) => ({
          name: f.defineFieldName,
          korName: f.defineFieldKorName,
          isKey: f.defineFieldIsKey,
          showList: f.defineFieldShowList,
        })),
      keyField
    );
  }

  await patchTablesJsonGroup(tableName, layerName, layerGroup, prev.geomType);
  // 지도 클릭(identify) 시 표시되는 한글명은 tables.json 메모리 캐시를 쓰므로 즉시 반영
  void import('@/service/standardService')
    .then((m) => m.invalidateTablesJsonCache?.())
    .catch(() => {});

  const nextStyle = params.style ?? prev.style;
  if (params.style) {
    await applyMyMapStyleToGeoServer(tableName, prev.geomType, nextStyle);
  }

  const next: MyMapLayerRecord = {
    ...prev,
    layerName,
    layerGroup,
    style: nextStyle,
    updatedAt: new Date().toISOString(),
  };
  reg.layers[idx] = next;
  await writeRegistry(reg);
  return { success: true as const, layer: next };
}

export async function deleteMyLayer(params: { tableName: string }) {
  const usrId = await requireUsr();
  const tableName = safeTableName(params.tableName);
  await assertOwned(tableName, usrId);

  try {
    await deletePublishedGeoServerLayer({ layerName: tableName });
  } catch (e) {
    console.warn('[myMapService] GeoServer delete:', e);
  }

  // 필지 목록 하위 테이블 먼저 (부모를 CASCADE 로 지워도 자식 테이블은 남는다).
  // 영문명이 «_jijuk» 으로 끝나는 레이어는 만들 수 없으므로 이 이름은 다른 레이어와 겹치지 않는다
  const childTable = myMapParcelTableName(tableName);
  const childIsLayer = (await readRegistry()).layers.some((l) => l.tableName === childTable);
  if (!childIsLayer) {
    try {
      await db.execute(sql.raw(`DROP TABLE IF EXISTS layer."${childTable.replace(/"/g, '""')}"`));
    } catch (e) {
      console.warn('[myMapService] DROP TABLE (필지 목록):', e);
    }
  }
  try {
    await db.execute(sql.raw(`DROP TABLE IF EXISTS layer."${tableName.replace(/"/g, '""')}" CASCADE`));
  } catch (e) {
    console.warn('[myMapService] DROP TABLE:', e);
  }

  await removeTablesJsonEntry(tableName);

  const reg = await readRegistry();
  reg.layers = reg.layers.filter((l) => !(l.tableName === tableName && l.usrId === usrId));
  await writeRegistry(reg);
  return { success: true as const };
}

export async function downloadMyLayerShp(params: { tableName: string }) {
  const usrId = await requireUsr();
  const tableName = safeTableName(params.tableName);
  await assertOwned(tableName, usrId);
  const result = await exportLayerTableToShp({
    tableName,
    layerName: tableName,
    targetSrs: 'EPSG:5181',
  });
  if (!result.success) throwHttp(500, result.error ?? 'SHP 내보내기 실패');
  return result;
}

/** multipart 업로드용 — route에서 Buffer 전달 */
export async function createFromShpUpload(params: {
  layerKey: string;
  layerName: string;
  layerGroup?: string;
  sourceSrsOverride?: string;
  keyField?: string;
  columnsJson?: string;
  styleJson?: string;
  conflictMode?: MyMapConflictMode;
  files: Array<{ fileName: string; bytes: Buffer }>;
}) {
  const { pathOrResult } = await saveShpBundle({
    layerKey: params.layerKey,
    files: params.files,
  });
  let columns: Array<{ name: string; korName: string; isKey?: boolean; showList?: boolean }> | undefined;
  let style: MyMapStyle | undefined;
  try {
    if (params.columnsJson) columns = JSON.parse(params.columnsJson);
  } catch {
    /* ignore */
  }
  try {
    if (params.styleJson) style = JSON.parse(params.styleJson);
  } catch {
    /* ignore */
  }
  const modeRaw = String(params.conflictMode ?? '').trim();
  const conflictMode: MyMapConflictMode | undefined =
    modeRaw === 'drop' ? modeRaw : undefined;
  return createFromShp({
    layerKey: params.layerKey,
    layerName: params.layerName,
    layerGroup: params.layerGroup,
    pathOrResult,
    sourceSrsOverride: params.sourceSrsOverride,
    keyField: params.keyField,
    columns,
    style,
    conflictMode,
  });
}

/** 개발·점검용: 레지스트리 파일 존재 여부 */
export async function getRegistryStatus() {
  await requireUsr();
  const p = registryPath();
  return { path: p, exists: fsSync.existsSync(p) };
}
