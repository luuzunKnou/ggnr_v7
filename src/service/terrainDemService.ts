/**
 * 드론 DEM(GeoTIFF) → Cesium CustomHeightmap 타일 샘플링.
 * terrain/<이름>/dem_wgs84.tif (또는 dem.tif) 기준.
 */
import fs from 'node:fs';
import fsPromises from 'node:fs/promises';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { resolveGgnrDataDirBySource, type GgnrDataSource } from '@/lib/ggnrDataSource';
import { GGNR_DATA_PATHS } from '@/lib/ggnrDataPaths';

const TERRAIN_REL = 'terrain';
const CACHE_META = 'dem_wgs84.meta.json';
const CACHE_F32 = 'dem_wgs84.f32';
const WGS84_TIF = 'dem_wgs84.tif';
const SRC_TIF = 'dem.tif';
/** 하천 중심선 (수위 연결 채움 시드). GeoJSON LineString */
const RIVER_CENTERLINE = 'river_centerline.geojson';

export type TerrainDemMeta = {
  name: string;
  west: number;
  south: number;
  east: number;
  north: number;
  width: number;
  height: number;
  xRes: number;
  yRes: number;
  nodata: number | null;
  elevationMin?: number;
  elevationMax?: number;
};

type GridCache = {
  meta: TerrainDemMeta;
  data: Float32Array;
};

const gridCache = new Map<string, GridCache>();

function terrainRoot(source: GgnrDataSource): string {
  return path.join(resolveGgnrDataDirBySource(source), TERRAIN_REL);
}

function datasetDir(source: GgnrDataSource, name: string): string {
  return path.join(terrainRoot(source), name);
}

function cacheKey(source: GgnrDataSource, name: string): string {
  return `${source}::${name}`;
}

function findPython(): string {
  const candidates = [
    path.join(process.cwd(), 'python', 'env', 'python.exe'),
    path.join(process.cwd(), 'python', 'env', 'Scripts', 'python.exe'),
  ];
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  return 'python';
}

function findGdalwarp(): string | null {
  const candidates = [
    path.join(process.cwd(), 'python', 'env', 'Library', 'bin', 'gdalwarp.exe'),
    path.join(process.cwd(), 'python', 'env', 'Scripts', 'gdalwarp.exe'),
  ];
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  return null;
}

function runCmd(
  cmd: string,
  args: string[],
  envExtra?: Record<string, string>
): Promise<{ code: number; stdout: string; stderr: string }> {
  return new Promise((resolve) => {
    const child = spawn(cmd, args, {
      env: {
        ...process.env,
        ...envExtra,
        PROJ_LIB:
          envExtra?.PROJ_LIB ||
          path.join(process.cwd(), 'python', 'env', 'Library', 'share', 'proj'),
        GDAL_DATA:
          envExtra?.GDAL_DATA ||
          path.join(process.cwd(), 'python', 'env', 'Library', 'share', 'gdal'),
      },
      windowsHide: true,
    });
    let stdout = '';
    let stderr = '';
    child.stdout?.on('data', (d) => {
      stdout += String(d);
    });
    child.stderr?.on('data', (d) => {
      stderr += String(d);
    });
    child.on('close', (code) => resolve({ code: code ?? 1, stdout, stderr }));
    child.on('error', (err) =>
      resolve({ code: 1, stdout, stderr: String(err?.message ?? err) })
    );
  });
}

async function ensureWgs84Tif(dir: string): Promise<string> {
  const out = path.join(dir, WGS84_TIF);
  const src = path.join(dir, SRC_TIF);
  if (fs.existsSync(out)) return out;
  if (!fs.existsSync(src)) {
    throw new Error(`dem.tif 없음: ${dir}`);
  }
  const gdalwarp = findGdalwarp();
  if (!gdalwarp) throw new Error('gdalwarp 를 찾을 수 없습니다 (python/env)');
  const r = await runCmd(gdalwarp, [
    '-overwrite',
    '-t_srs',
    'EPSG:4326',
    '-r',
    'bilinear',
    '-dstnodata',
    '-9999',
    '-co',
    'COMPRESS=LZW',
    '-of',
    'GTiff',
    src,
    out,
  ]);
  if (r.code !== 0 || !fs.existsSync(out)) {
    throw new Error(`gdalwarp 실패: ${r.stderr || r.stdout}`);
  }
  return out;
}

async function ensureFloatCache(dir: string, name: string): Promise<GridCache> {
  const metaPath = path.join(dir, CACHE_META);
  const f32Path = path.join(dir, CACHE_F32);
  if (fs.existsSync(metaPath) && fs.existsSync(f32Path)) {
    const meta = JSON.parse(await fsPromises.readFile(metaPath, 'utf8')) as TerrainDemMeta;
    meta.name = name;
    const buf = await fsPromises.readFile(f32Path);
    const data = new Float32Array(buf.buffer, buf.byteOffset, buf.byteLength / 4);
    return { meta, data };
  }

  const tif = await ensureWgs84Tif(dir);
  const py = findPython();
  const dumpScript = path.join(process.cwd(), 'scripts', 'dump-dem-wgs84-cache.py');
  const r = await runCmd(py, [dumpScript, tif, metaPath, f32Path, name]);
  if (r.code !== 0 || !fs.existsSync(metaPath) || !fs.existsSync(f32Path)) {
    throw new Error(`DEM 캐시 생성 실패: ${r.stderr || r.stdout}`);
  }
  const meta = JSON.parse(await fsPromises.readFile(metaPath, 'utf8')) as TerrainDemMeta;
  meta.name = name;
  const buf = await fsPromises.readFile(f32Path);
  const data = new Float32Array(buf.buffer, buf.byteOffset, buf.byteLength / 4);
  return { meta, data };
}

async function loadGrid(source: GgnrDataSource, name: string): Promise<GridCache> {
  const key = cacheKey(source, name);
  const hit = gridCache.get(key);
  if (hit) return hit;
  const dir = datasetDir(source, name);
  const grid = await ensureFloatCache(dir, name);
  gridCache.set(key, grid);
  return grid;
}

/** terrain/ 아래 dem.tif 있는 폴더 목록 */
export async function listTerrainDemDatasets(params?: {
  dataSource?: GgnrDataSource;
}): Promise<{ directories: string[]; dataSource: GgnrDataSource; baseDir: string }> {
  const dataSource = params?.dataSource === 'nas' ? 'nas' : 'local';
  const base = terrainRoot(dataSource);
  const directories: string[] = [];
  try {
    await fsPromises.mkdir(base, { recursive: true });
    const ents = await fsPromises.readdir(base, { withFileTypes: true });
    for (const e of ents) {
      if (!e.isDirectory()) continue;
      const dem = path.join(base, e.name, SRC_TIF);
      const wgs = path.join(base, e.name, WGS84_TIF);
      if (fs.existsSync(dem) || fs.existsSync(wgs)) directories.push(e.name);
    }
  } catch {
    /* empty */
  }
  directories.sort((a, b) => a.localeCompare(b, 'ko'));
  return { directories, dataSource, baseDir: base };
}

export async function getTerrainDemMeta(params: {
  name: string;
  dataSource?: GgnrDataSource;
}): Promise<TerrainDemMeta> {
  const dataSource = params.dataSource === 'nas' ? 'nas' : 'local';
  const name = String(params.name ?? '').trim();
  if (!name) throw new Error('name 필요');
  const grid = await loadGrid(dataSource, name);
  return grid.meta;
}

/** Float32 격자 파일 경로(없으면 생성). 바이너리 서빙용 */
export async function resolveTerrainDemHeightGridFile(params: {
  name: string;
  dataSource?: GgnrDataSource;
}): Promise<{ meta: TerrainDemMeta; filePath: string }> {
  const dataSource = params.dataSource === 'nas' ? 'nas' : 'local';
  const name = String(params.name ?? '').trim();
  if (!name) throw new Error('name 필요');
  const grid = await loadGrid(dataSource, name);
  const filePath = path.join(datasetDir(dataSource, name), CACHE_F32);
  return { meta: grid.meta, filePath };
}

function sampleBilinear(
  data: Float32Array,
  meta: TerrainDemMeta,
  lon: number,
  lat: number
): number {
  const { west, north, xRes, yRes, width, height, nodata } = meta;
  const colF = (lon - west) / xRes;
  const rowF = (lat - north) / yRes;
  if (colF < 0 || rowF < 0 || colF > width - 1 || rowF > height - 1) {
    return Number.NaN;
  }
  const c0 = Math.floor(colF);
  const r0 = Math.floor(rowF);
  const c1 = Math.min(c0 + 1, width - 1);
  const r1 = Math.min(r0 + 1, height - 1);
  const tx = colF - c0;
  const ty = rowF - r0;
  const v00 = data[r0 * width + c0]!;
  const v10 = data[r0 * width + c1]!;
  const v01 = data[r1 * width + c0]!;
  const v11 = data[r1 * width + c1]!;
  const isNd = (v: number) =>
    !Number.isFinite(v) || (nodata != null && Math.abs(v - nodata) < 1e-3);
  if (isNd(v00) || isNd(v10) || isNd(v01) || isNd(v11)) return Number.NaN;
  const a = v00 * (1 - tx) + v10 * tx;
  const b = v01 * (1 - tx) + v11 * tx;
  return a * (1 - ty) + b * ty;
}

/**
 * 타일 사각형(도) → Float32 heightmap (row-major).
 * DEM 밖·nodata 는 NaN (클라이언트가 Ion 지형으로 채움).
 */
export async function getTerrainDemHeightmapTile(params: {
  name: string;
  /** 타일 범위(도). 없으면 x/y/level WebMercator 로 계산 */
  west?: number;
  south?: number;
  east?: number;
  north?: number;
  x?: number;
  y?: number;
  level?: number;
  width?: number;
  height?: number;
  dataSource?: GgnrDataSource;
}): Promise<{
  width: number;
  height: number;
  /** base64 float32 LE (NaN = DEM 밖) */
  heightsBase64: string;
  /** 타일 내 유효 DEM 샘플 수 */
  validCount: number;
  meta: TerrainDemMeta;
}> {
  const dataSource = params.dataSource === 'nas' ? 'nas' : 'local';
  const name = String(params.name ?? '').trim();
  const width = Math.max(2, Math.min(128, Number(params.width) || 65));
  const height = Math.max(2, Math.min(128, Number(params.height) || 65));
  if (!name) throw new Error('name 필요');

  let lonMin = Number(params.west);
  let lonMax = Number(params.east);
  let latMin = Number(params.south);
  let latMax = Number(params.north);

  if (![lonMin, lonMax, latMin, latMax].every(Number.isFinite)) {
    const x = Number(params.x);
    const y = Number(params.y);
    const level = Number(params.level);
    if (![x, y, level].every(Number.isFinite)) {
      throw new Error('west/south/east/north 또는 x/y/level 필요');
    }
    const n = 2 ** level;
    lonMin = (x / n) * 360 - 180;
    lonMax = ((x + 1) / n) * 360 - 180;
    latMax =
      (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / n))) * 180) / Math.PI;
    latMin =
      (Math.atan(Math.sinh(Math.PI * (1 - (2 * (y + 1)) / n))) * 180) / Math.PI;
  }

  const grid = await loadGrid(dataSource, name);
  const { meta, data } = grid;

  const out = new Float32Array(width * height);
  let validCount = 0;

  for (let row = 0; row < height; row++) {
    const v = row / (height - 1);
    const lat = latMax + (latMin - latMax) * v;
    for (let col = 0; col < width; col++) {
      const u = col / (width - 1);
      const lon = lonMin + (lonMax - lonMin) * u;
      const h = sampleBilinear(data, meta, lon, lat);
      if (Number.isFinite(h)) {
        out[row * width + col] = h;
        validCount++;
      } else {
        out[row * width + col] = Number.NaN;
      }
    }
  }

  const heightsBase64 = Buffer.from(out.buffer, out.byteOffset, out.byteLength).toString(
    'base64'
  );
  return { width, height, heightsBase64, validCount, meta };
}

export type RiverCenterline = {
  name: string;
  /** [lon, lat] WGS84 */
  coordinates: [number, number][];
  exists: boolean;
  filePath: string;
};

function normalizeCenterlineCoords(raw: unknown): [number, number][] {
  if (!Array.isArray(raw)) return [];
  const out: [number, number][] = [];
  for (const p of raw) {
    if (!Array.isArray(p) || p.length < 2) continue;
    const lon = Number(p[0]);
    const lat = Number(p[1]);
    if (!Number.isFinite(lon) || !Number.isFinite(lat)) continue;
    out.push([lon, lat]);
  }
  return out;
}

/** DEM 폴더의 하천 중심선 로드 (없으면 exists=false) */
export async function getRiverCenterline(params: {
  name: string;
  dataSource?: GgnrDataSource;
}): Promise<RiverCenterline> {
  const dataSource = params.dataSource === 'nas' ? 'nas' : 'local';
  const name = String(params.name ?? '').trim();
  if (!name) throw new Error('name 필요');
  const filePath = path.join(datasetDir(dataSource, name), RIVER_CENTERLINE);
  if (!fs.existsSync(filePath)) {
    return { name, coordinates: [], exists: false, filePath };
  }
  try {
    const json = JSON.parse(await fsPromises.readFile(filePath, 'utf8')) as {
      type?: string;
      coordinates?: unknown;
      geometry?: { type?: string; coordinates?: unknown };
    };
    let coords: [number, number][] = [];
    if (json?.type === 'Feature' && json.geometry?.type === 'LineString') {
      coords = normalizeCenterlineCoords(json.geometry.coordinates);
    } else if (json?.type === 'FeatureCollection') {
      const feats = (json as { features?: unknown[] }).features;
      const first = Array.isArray(feats) ? feats[0] : null;
      const g = first && typeof first === 'object' ? (first as { geometry?: { type?: string; coordinates?: unknown } }).geometry : null;
      if (g?.type === 'LineString') coords = normalizeCenterlineCoords(g.coordinates);
    } else if (json?.type === 'LineString') {
      coords = normalizeCenterlineCoords(json.coordinates);
    } else if (Array.isArray(json?.coordinates)) {
      coords = normalizeCenterlineCoords(json.coordinates);
    }
    return { name, coordinates: coords, exists: coords.length >= 2, filePath };
  } catch (e) {
    throw new Error(`하천 중심선 읽기 실패: ${e instanceof Error ? e.message : String(e)}`);
  }
}

/** 하천 중심선 저장 (GeoJSON LineString Feature) */
export async function saveRiverCenterline(params: {
  name: string;
  coordinates: [number, number][];
  dataSource?: GgnrDataSource;
}): Promise<RiverCenterline> {
  const dataSource = params.dataSource === 'nas' ? 'nas' : 'local';
  const name = String(params.name ?? '').trim();
  const coordinates = normalizeCenterlineCoords(params.coordinates);
  if (!name) throw new Error('name 필요');
  if (coordinates.length < 2) throw new Error('좌표 2개 이상 필요');
  const dir = datasetDir(dataSource, name);
  await fsPromises.mkdir(dir, { recursive: true });
  const filePath = path.join(dir, RIVER_CENTERLINE);
  const feature = {
    type: 'Feature',
    properties: {
      name,
      purpose: 'river_centerline',
      updatedAt: new Date().toISOString(),
    },
    geometry: {
      type: 'LineString',
      coordinates,
    },
  };
  await fsPromises.writeFile(filePath, `${JSON.stringify(feature, null, 2)}\n`, 'utf8');
  return { name, coordinates, exists: true, filePath };
}

/** 하천 중심선 파일 삭제 */
export async function deleteRiverCenterline(params: {
  name: string;
  dataSource?: GgnrDataSource;
}): Promise<{ deleted: boolean; filePath: string }> {
  const dataSource = params.dataSource === 'nas' ? 'nas' : 'local';
  const name = String(params.name ?? '').trim();
  if (!name) throw new Error('name 필요');
  const filePath = path.join(datasetDir(dataSource, name), RIVER_CENTERLINE);
  if (!fs.existsSync(filePath)) return { deleted: false, filePath };
  await fsPromises.unlink(filePath);
  return { deleted: true, filePath };
}

export const TERRAIN_DEM_FOLDER = TERRAIN_REL;
