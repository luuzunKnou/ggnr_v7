/**
 * 고도 측정 — public_layer.elevation 상·하 인접 등고 보간, 시군구(sgg) 범위 검사.
 * 수치지형도 근처 표고점이 있으면 등고선 고도와 거리 가중으로 섞는다.
 */
import { db } from '@/database/db';
import { sql } from 'drizzle-orm';
import {
  readWtlLayerLineColor,
  readGeoServerCssFillColor,
  readWtlLayerPointColor,
  readWtlManhPsSymbolColor,
  readWtlPipeLmStrokeColor,
} from '@/lib/geoserverStyleFillColor';
import {
  getWtlLayerShapeDef,
  isBuriedLineLayerTable,
  type WtlLayerShapeDef,
} from '@/lib/wtlLayerShapeDefs';
import { sectionLegendPhysicalQueryTable } from '@/lib/sectionLegendLayerGroups';
import {
  interpolateElevationFromCandidates,
  type ElevCandidate,
} from '@/service/elevationInterpolate';
import {
  contourPolylinesFromGeoJson,
  contourSegmentsFromPolylines,
  nearestContourCandidates,
  type ContourPolyline,
} from '@/service/elevationContourRays';

export { interpolateElevationFromCandidates } from '@/service/elevationInterpolate';

const ELEVATION_SCHEMA = 'public_layer';
const ELEVATION_TABLE = 'elevation';
const SGG_SCHEMA = 'public_layer';
const SGG_TABLE = 'sgg';

/** 점 주변에서만 등고 후보를 모을 반경(m) */
const SEARCH_RADIUS_M = 300;
/** 보간에 쓸 서로 다른 높이 후보 개수 */
const CANDIDATE_DISTINCT_ELEV = 12;

export type ElevationAtPointCode = 'NO_ELEVATION_DATA' | 'OUT_OF_SGG' | 'OK';

export type ElevationAtPointResult = {
  success: boolean;
  code: ElevationAtPointCode;
  message: string;
  elevation?: number;
  /** 최근접 등고선까지 거리(m) */
  distanceM?: number;
  /** nearest=한 선만, idw=상·하 등고 거리가중 보간 */
  method?: 'nearest' | 'idw';
};

function esc(value: string): string {
  return value.replace(/'/g, "''");
}

/** geometry_columns.srid 가 0·NULL 이면 프로젝트 기본(EPSG:5181) */
function normalizedSrid(catalogSrid: unknown): number {
  const n = Number(catalogSrid);
  if (catalogSrid == null || !Number.isFinite(n) || n <= 0) return 5181;
  return Math.floor(n);
}

function asBool(value: unknown): boolean {
  return value === true || value === 't' || value === 'true' || value === 1;
}

/**
 * catalog SRID 로 스탬프 (SRID 0 컬럼 ↔ Transform 점 mixed-SRID 방지).
 * 좌표값은 그대로 두고 메타만 맞춤 — jijuk/emd 등과 동일 패턴.
 */
function geomStamped(geomIdent: string, catalogSrid: number): string {
  return `ST_SetSRID(${geomIdent}, ${catalogSrid})`;
}

async function getGeomMeta(
  schema: string,
  table: string
): Promise<{ geomCol: string; srid: number } | null> {
  try {
    const res = await db.execute(
      sql.raw(
        `SELECT f_geometry_column AS name, srid
         FROM geometry_columns
         WHERE f_table_schema = '${esc(schema)}' AND f_table_name = '${esc(table)}'
         LIMIT 1`
      )
    );
    const row = res.rows?.[0] as { name?: string; srid?: number } | undefined;
    if (!row?.name) return null;
    return {
      geomCol: String(row.name).trim(),
      srid: normalizedSrid(row.srid),
    };
  } catch {
    return null;
  }
}

async function tableExists(schema: string, table: string): Promise<boolean> {
  try {
    const res = await db.execute(
      sql.raw(`SELECT to_regclass('${esc(schema)}.${esc(table)}') IS NOT NULL AS ok`)
    );
    const row = res.rows?.[0] as { ok?: boolean } | undefined;
    return row?.ok === true;
  } catch {
    return false;
  }
}

/**
 * 지도 좌표(기본 EPSG:3857)에서 고도 조회 — 상·하 인접 등고 보간
 */
export async function getElevationAtPoint(params: {
  x?: number;
  y?: number;
  srid?: number;
}): Promise<ElevationAtPointResult> {
  const x = Number(params?.x);
  const y = Number(params?.y);
  const inputSrid = Number(params?.srid) > 0 ? Number(params.srid) : 3857;

  if (!Number.isFinite(x) || !Number.isFinite(y)) {
    return {
      success: false,
      code: 'NO_ELEVATION_DATA',
      message: '고도 관련 데이터가 없습니다',
    };
  }

  const elevExists = await tableExists(ELEVATION_SCHEMA, ELEVATION_TABLE);
  const elevMeta = elevExists
    ? await getGeomMeta(ELEVATION_SCHEMA, ELEVATION_TABLE)
    : null;
  if (!elevExists || !elevMeta) {
    return {
      success: false,
      code: 'NO_ELEVATION_DATA',
      message: '고도 관련 데이터가 없습니다',
    };
  }

  const elevGeomCol = `"${elevMeta.geomCol.replace(/"/g, '""')}"`;
  const elevGeom = geomStamped(elevGeomCol, elevMeta.srid);
  const elevFrom = `"${ELEVATION_SCHEMA.replace(/"/g, '""')}"."${ELEVATION_TABLE.replace(/"/g, '""')}"`;
  const pointSql = `ST_Transform(ST_SetSRID(ST_MakePoint(${x}, ${y}), ${inputSrid}), ${elevMeta.srid})`;

  const outOfSgg = (): ElevationAtPointResult => ({
    success: false,
    code: 'OUT_OF_SGG',
    message: '지원 지역을 벗어남',
  });

  let insideSgg = true;
  let boundaryChecked = false;
  const sggExists = await tableExists(SGG_SCHEMA, SGG_TABLE);
  const sggMeta = sggExists ? await getGeomMeta(SGG_SCHEMA, SGG_TABLE) : null;
  if (sggMeta) {
    boundaryChecked = true;
    const sggGeomCol = `"${sggMeta.geomCol.replace(/"/g, '""')}"`;
    const sggGeom = geomStamped(sggGeomCol, sggMeta.srid);
    const sggFrom = `"${SGG_SCHEMA.replace(/"/g, '""')}"."${SGG_TABLE.replace(/"/g, '""')}"`;
    const sggPoint = `ST_Transform(ST_SetSRID(ST_MakePoint(${x}, ${y}), ${inputSrid}), ${sggMeta.srid})`;
    try {
      const sggRes = await db.execute(
        sql.raw(
          `SELECT EXISTS (
             SELECT 1 FROM ${sggFrom}
             WHERE ${sggGeomCol} IS NOT NULL
               AND ST_Intersects(${sggGeom}, ${sggPoint})
           ) AS inside`
        )
      );
      insideSgg = asBool((sggRes.rows?.[0] as { inside?: unknown } | undefined)?.inside);
    } catch {
      return outOfSgg();
    }
  } else {
    const emdExists = await tableExists('public_layer', 'emd');
    const emdMeta = emdExists ? await getGeomMeta('public_layer', 'emd') : null;
    if (emdMeta) {
      boundaryChecked = true;
      const emdGeomCol = `"${emdMeta.geomCol.replace(/"/g, '""')}"`;
      const emdGeom = geomStamped(emdGeomCol, emdMeta.srid);
      const emdPoint = `ST_Transform(ST_SetSRID(ST_MakePoint(${x}, ${y}), ${inputSrid}), ${emdMeta.srid})`;
      try {
        const emdRes = await db.execute(
          sql.raw(
            `SELECT EXISTS (
               SELECT 1 FROM "public_layer"."emd"
               WHERE ${emdGeomCol} IS NOT NULL
                 AND ST_Intersects(${emdGeom}, ${emdPoint})
             ) AS inside`
          )
        );
        insideSgg = asBool((emdRes.rows?.[0] as { inside?: unknown } | undefined)?.inside);
      } catch {
        return outOfSgg();
      }
    }
  }

  if (boundaryChecked && !insideSgg) {
    return outOfSgg();
  }

  try {
    // 검색 반경 내, 높이(cont)별 최근접 선 → 가까운 순 후보
    const res = await db.execute(
      sql.raw(
        `WITH box AS (
           SELECT ${pointSql} AS p,
             ST_SetSRID(ST_Expand(${pointSql}, ${SEARCH_RADIUS_M}), ${elevMeta.srid}) AS b
         )
         SELECT 'line' AS kind, cont::double precision AS elevation,
           ST_AsGeoJSON((ST_Dump(ST_Intersection(${elevGeom}, box.b))).geom) AS geojson,
           NULL::double precision AS px, NULL::double precision AS py
         FROM ${elevFrom}, box
         WHERE ${elevGeomCol} IS NOT NULL AND cont IS NOT NULL
           AND ${elevGeom} && box.b
           AND ST_Intersects(${elevGeom}, box.b)
         UNION ALL
         SELECT 'point', NULL, NULL, ST_X(p), ST_Y(p)
         FROM box`
      )
    );

    const polylines: ContourPolyline[] = [];
    let px = NaN;
    let py = NaN;
    for (const raw of res.rows ?? []) {
      const row = raw as {
        kind?: string;
        elevation?: number | string | null;
        geojson?: string | null;
        px?: number | string | null;
        py?: number | string | null;
      };
      if (row.kind === 'point') {
        px = Number(row.px);
        py = Number(row.py);
        continue;
      }
      polylines.push(...contourPolylinesFromGeoJson(Number(row.elevation), row.geojson));
    }
    const candidates: ElevCandidate[] =
      Number.isFinite(px) && Number.isFinite(py)
        ? nearestContourCandidates(px, py, contourSegmentsFromPolylines(polylines), SEARCH_RADIUS_M)
        : [];

    if (!candidates.length) {
      return {
        success: false,
        code: 'NO_ELEVATION_DATA',
        message: '고도 관련 데이터가 없습니다',
      };
    }

    const { elevation, method, distanceM } = interpolateElevationFromCandidates(candidates);
    if (!Number.isFinite(elevation)) {
      return {
        success: false,
        code: 'NO_ELEVATION_DATA',
        message: '고도 관련 데이터가 없습니다',
      };
    }

    const blended = await blendContourElevationAtPoint(elevation, x, y, inputSrid);
    return {
      success: true,
      code: 'OK',
      message: `고도 : ${formatElevationM(blended)}`,
      elevation: blended,
      distanceM: Number.isFinite(distanceM) ? distanceM : undefined,
      method,
    };
  } catch {
    return {
      success: false,
      code: 'NO_ELEVATION_DATA',
      message: '고도 관련 데이터가 없습니다',
    };
  }
}

function formatElevationM(value: number): string {
  // 보간값은 소수 1자리까지 (5m 등고 간격보다 세밀하게)
  const rounded = Math.round(value * 10) / 10;
  if (Number.isInteger(rounded)) return `${rounded} m`;
  return `${rounded.toFixed(1)} m`;
}

/** 근처 표고점이 가까울수록 수치지형도 값에 가깝게 섞고, 소수 1자리로 맞춘다 */
function blendContourAndSpot(
  contourElev: number,
  spot: { elevation: number; distanceM: number; radiusM: number }
): number {
  const radius = spot.radiusM > 0 ? spot.radiusM : 80;
  const w = Math.max(0, Math.min(1, 1 - spot.distanceM / radius));
  return Math.round(((1 - w) * contourElev + w * spot.elevation) * 10) / 10;
}

async function blendContourElevationAtPoint(
  contourElev: number,
  x: number,
  y: number,
  srid: number
): Promise<number> {
  const [blended] = await blendContourElevationsWithDigitalMapSpots(
    [[x, y]],
    [contourElev],
    srid
  );
  return blended != null && Number.isFinite(blended) ? blended : contourElev;
}

/** 등고선 고도 배열에 근처 표고점을 거리 가중. 실패·표고점 없음이면 등고선 값 유지 */
async function blendContourElevationsWithDigitalMapSpots(
  points: [number, number][],
  contourElevs: Array<number | null>,
  srid = 3857
): Promise<Array<number | null>> {
  if (!points.length) return contourElevs;
  try {
    const { getDigitalMapSpotsAtPoints } = await import('@/service/digitalMapElevation');
    const spots = await getDigitalMapSpotsAtPoints({ points, srid });
    return contourElevs.map((elev, i) => {
      if (elev == null || !Number.isFinite(elev)) return elev;
      const spot = spots[i];
      if (!spot || !Number.isFinite(spot.elevation)) return elev;
      return blendContourAndSpot(elev, spot);
    });
  } catch {
    return contourElevs;
  }
}

async function blendPipeSurfaceElevations(pipes: WtlPipeInExtent[]): Promise<void> {
  const points: [number, number][] = [];
  const idxs: number[] = [];
  const elevs: Array<number | null> = [];
  for (let i = 0; i < pipes.length; i++) {
    const pipe = pipes[i]!;
    const elev = pipe.surfaceElevM;
    if (elev == null || !Number.isFinite(elev)) continue;
    const coords = pipe.coords3857;
    if (!coords?.length) continue;
    const mid = coords[Math.floor(coords.length / 2)];
    if (!mid) continue;
    points.push(mid);
    idxs.push(i);
    elevs.push(elev);
  }
  if (!points.length) return;
  const blended = await blendContourElevationsWithDigitalMapSpots(points, elevs);
  for (let k = 0; k < idxs.length; k++) {
    const next = blended[k];
    if (next != null && Number.isFinite(next)) pipes[idxs[k]!]!.surfaceElevM = next;
  }
}

async function blendPointSurfaceElevations(pointsIn: WtlManholeInExtent[]): Promise<void> {
  const points: [number, number][] = [];
  const idxs: number[] = [];
  const elevs: Array<number | null> = [];
  for (let i = 0; i < pointsIn.length; i++) {
    const pt = pointsIn[i]!;
    const elev = pt.surfaceElevM;
    if (elev == null || !Number.isFinite(elev)) continue;
    if (!Number.isFinite(pt.x3857) || !Number.isFinite(pt.y3857)) continue;
    points.push([pt.x3857, pt.y3857]);
    idxs.push(i);
    elevs.push(elev);
  }
  if (!points.length) return;
  const blended = await blendContourElevationsWithDigitalMapSpots(points, elevs);
  for (let k = 0; k < idxs.length; k++) {
    const next = blended[k];
    if (next != null && Number.isFinite(next)) pointsIn[idxs[k]!]!.surfaceElevM = next;
  }
}

/** 등고 레벨 이하로 양자화(간격 사이 평지) */
function quantizeToLowerLevel(elev: number, levels: number[]): number {
  if (!levels.length) return Math.floor(elev / 5) * 5;
  const sorted = [...levels].filter((n) => Number.isFinite(n)).sort((a, b) => a - b);
  if (!sorted.length) return Math.floor(elev / 5) * 5;
  let best = sorted[0];
  for (const lv of sorted) {
    if (lv <= elev + 0.05) best = lv;
    else break;
  }
  return best;
}

/**
 * 지형 격자용 고도 조회 (지표 결정 = 고도 측정과 동일):
 * 1) 격자 bbox(+여유)로 등고선 MATERIALIZED
 * 2) 격자점마다 cont별 최근접 후보 → 상·하 등고 거리가중 보간(IDW)
 */
async function fetchElevationGridIdwBatch(opts: {
  elevFrom: string;
  elevGeomCol: string;
  elevGeom: string;
  elevSrid: number;
  inputSrid: number;
  centerX: number;
  centerY: number;
  stepProj: number;
  mid: number;
  size: number;
  /** 격자 밖 후보 탐색 여유(m, elev CRS) */
  padM: number;
}): Promise<Map<string, number>> {
  const {
    elevFrom,
    elevGeomCol,
    elevGeom,
    elevSrid,
    inputSrid,
    centerX,
    centerY,
    stepProj,
    mid,
    size,
    padM,
  } = opts;
  const last = size - 1;
  const halfExtent = mid * stepProj;
  // DWithin 탐색 반경 — elev_local 적재 범위도 동일해야 함.
  // (이전: ST_Expand는 padM≈40m만 써서 작은 격자에서 등고가 안 실리고
  //  점 탐색 300m과 어긋나 «고도 샘플 없음»이 났음. 측정 API는 300m 사용.)
  const searchR = Math.max(padM, SEARCH_RADIUS_M);
  const res = await db.execute(
    sql.raw(
      `WITH grid_env AS (
         SELECT ST_Expand(
           ST_Transform(
             ST_SetSRID(
               ST_MakeEnvelope(
                 ${centerX - halfExtent},
                 ${centerY - halfExtent},
                 ${centerX + halfExtent},
                 ${centerY + halfExtent},
                 ${inputSrid}
               ),
               ${inputSrid}
             ),
             ${elevSrid}
           ),
           ${searchR}
         ) AS env
       ),
       elev_local AS MATERIALIZED (
         SELECT cont::double precision AS elevation,
           (ST_Dump(ST_Intersection(${elevGeom}, (SELECT env FROM grid_env)))).geom AS geom
         FROM ${elevFrom}
         WHERE ${elevGeomCol} IS NOT NULL
           AND cont IS NOT NULL
           AND ST_Intersects(${elevGeom}, (SELECT env FROM grid_env))
       ),
       grid AS (
         SELECT
           i::integer AS i,
           j::integer AS j,
           ST_Transform(
             ST_SetSRID(
               ST_MakePoint(
                 ${centerX} + (i - ${mid}) * ${stepProj},
                 ${centerY} + (j - ${mid}) * ${stepProj}
               ),
               ${inputSrid}
             ),
             ${elevSrid}
           ) AS pt
         FROM generate_series(0, ${last}) AS i
         CROSS JOIN generate_series(0, ${last}) AS j
       )
       SELECT 'line' AS kind, elevation, ST_AsGeoJSON(geom) AS geojson,
         NULL::integer AS i, NULL::integer AS j,
         NULL::double precision AS px, NULL::double precision AS py
       FROM elev_local
       UNION ALL
       SELECT 'point', NULL, NULL, i, j, ST_X(pt), ST_Y(pt)
       FROM grid`
    )
  );

  const polylines: ContourPolyline[] = [];
  const gridPoints: Array<{ key: string; x: number; y: number }> = [];
  for (const raw of res.rows ?? []) {
    const row = raw as {
      kind?: string;
      i?: number;
      j?: number;
      elevation?: number | string | null;
      geojson?: string | null;
      px?: number | string | null;
      py?: number | string | null;
    };
    if (row.kind === 'point') {
      const i = Number(row.i);
      const j = Number(row.j);
      const x = Number(row.px);
      const y = Number(row.py);
      if (!Number.isInteger(i) || !Number.isInteger(j)) continue;
      if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
      gridPoints.push({ key: `${i},${j}`, x, y });
      continue;
    }
    if (row.elevation == null) continue;
    polylines.push(...contourPolylinesFromGeoJson(Number(row.elevation), row.geojson));
  }

  const segments = contourSegmentsFromPolylines(polylines);
  const candByCell = new Map<string, ElevCandidate[]>();
  for (const pt of gridPoints) {
    const candidates = nearestContourCandidates(pt.x, pt.y, segments, searchR);
    if (candidates.length) candByCell.set(pt.key, candidates);
  }

  const map = new Map<string, number>();
  for (const [key, candidates] of candByCell) {
    const { elevation } = interpolateElevationFromCandidates(candidates);
    if (!Number.isFinite(elevation)) continue;
    // 측정 고도와 동일 — 소수 1자리
    map.set(key, Math.round(elevation * 10) / 10);
  }
  return map;
}

/** 범위로 클립된 실제 등고선 (평면도 elevation.cont) */
export type ElevationContourInExtent = {
  elevM: number;
  coords3857: [number, number][];
};

/** 범위로 클립된 하천구역 (지방·소하천) */
export type ElevationRiverInExtent = {
  kind: 'local' | 'small';
  /** rings[0]=외곽, 이후 홀 */
  rings3857: [number, number][][];
};

export type ElevationGridResult = {
  success: boolean;
  error?: string;
  size: number;
  stepM: number;
  radiusM: number;
  centerX: number;
  centerY: number;
  /** 입력 좌표계 */
  srid: number;
  baseElevM: number;
  /** row-major, 원 밖 null, 값은 양자화된 고도(m) */
  heights: (number | null)[];
  /** 격자 내 등장하는 등고 고도(m) */
  levels: number[];
  /** 범위와 교차하는 실제 등고선 (평면도와 동일 cont) */
  contours: ElevationContourInExtent[];
  /** 지방하천·소하천 구역 */
  rivers: ElevationRiverInExtent[];
};

type LayerExtentCenter = {
  success: boolean;
  centerX?: number;
  centerY?: number;
  extent?: [number, number, number, number];
  error?: string;
};

async function getPublicLayerExtentCenter3857(
  schema: string,
  table: string,
  label: string
): Promise<LayerExtentCenter> {
  const exists = await tableExists(schema, table);
  const meta = exists ? await getGeomMeta(schema, table) : null;
  if (!meta) {
    return { success: false, error: `${label} 데이터가 없습니다` };
  }
  const geomCol = `"${meta.geomCol.replace(/"/g, '""')}"`;
  const geom = geomStamped(geomCol, meta.srid);
  const from = `"${schema.replace(/"/g, '""')}"."${table.replace(/"/g, '""')}"`;
  try {
    const res = await db.execute(
      sql.raw(
        `SELECT
           ST_XMin(e) AS minx, ST_YMin(e) AS miny,
           ST_XMax(e) AS maxx, ST_YMax(e) AS maxy,
           ST_X(ST_Centroid(e)) AS cx, ST_Y(ST_Centroid(e)) AS cy
         FROM (
           SELECT ST_Transform(ST_SetSRID(ST_Extent(${geom}), ${meta.srid}), 3857) AS e
           FROM ${from}
           WHERE ${geomCol} IS NOT NULL
         ) t`
      )
    );
    const row = res.rows?.[0] as
      | { minx?: number; miny?: number; maxx?: number; maxy?: number; cx?: number; cy?: number }
      | undefined;
    const cx = Number(row?.cx);
    const cy = Number(row?.cy);
    const minx = Number(row?.minx);
    const miny = Number(row?.miny);
    const maxx = Number(row?.maxx);
    const maxy = Number(row?.maxy);
    if (![cx, cy, minx, miny, maxx, maxy].every(Number.isFinite)) {
      return { success: false, error: `${label} 범위를 계산하지 못했습니다` };
    }
    return {
      success: true,
      centerX: cx,
      centerY: cy,
      extent: [minx, miny, maxx, maxy],
    };
  } catch (e) {
    return {
      success: false,
      error: e instanceof Error ? e.message : `${label} 범위 조회 오류`,
    };
  }
}

/**
 * public_layer.sgg 전체 extent 중심 (EPSG:3857)
 */
export async function getSggCenter3857(): Promise<LayerExtentCenter> {
  return getPublicLayerExtentCenter3857(SGG_SCHEMA, SGG_TABLE, '시군구(sgg)');
}

/**
 * public_layer.emd 전체 extent 중심 (EPSG:3857) — 지형·관로 선택 지도 초기 위치.
 */
export async function getEmdCenter3857(): Promise<LayerExtentCenter> {
  return getPublicLayerExtentCenter3857('public_layer', 'emd', '읍면동(emd)');
}

/**
 * 클릭 중심 반경 내 격자 고도 — 등고 상·하 거리가중 보간(지표 = 고도 측정과 동일).
 * ThreeJs 지형(GROUND)·관로 지표용. (5m 양자화/최근접 1건만 쓰지 않음)
 */
export async function getElevationGrid(params: {
  x?: number;
  y?: number;
  srid?: number;
  radiusM?: number;
  stepM?: number;
  /** 관망조회 단면도 3D만 true. 지형 편집 격자는 등고선 그대로 */
  blendDigitalMap?: boolean;
}): Promise<ElevationGridResult> {
  const x = Number(params?.x);
  const y = Number(params?.y);
  const inputSrid = Number(params?.srid) > 0 ? Number(params.srid) : 3857;
  const radiusM = Math.max(1, Math.min(2000, Number(params?.radiusM) || 10));
  let stepM = Math.max(0.5, Math.min(100, Number(params?.stepM) || 5));
  // 작은 범위: step이 반경보다 크면 줄여 요청 크기를 유지
  if (stepM > radiusM) stepM = Math.max(0.5, radiusM);

  const empty = (error: string): ElevationGridResult => ({
    success: false,
    error,
    size: 0,
    stepM,
    radiusM,
    centerX: x,
    centerY: y,
    srid: inputSrid,
    baseElevM: 0,
    heights: [],
    levels: [],
    contours: [],
    rivers: [],
  });

  if (!Number.isFinite(x) || !Number.isFinite(y)) {
    return empty('중심 좌표가 올바르지 않습니다');
  }

  const elevExists = await tableExists(ELEVATION_SCHEMA, ELEVATION_TABLE);
  const elevMeta = elevExists ? await getGeomMeta(ELEVATION_SCHEMA, ELEVATION_TABLE) : null;
  if (!elevExists || !elevMeta) {
    return empty('고도 관련 데이터가 없습니다');
  }

  const elevGeomCol = `"${elevMeta.geomCol.replace(/"/g, '""')}"`;
  const elevGeom = geomStamped(elevGeomCol, elevMeta.srid);
  const elevFrom = `"${ELEVATION_SCHEMA.replace(/"/g, '""')}"."${ELEVATION_TABLE.replace(/"/g, '""')}"`;

  // 정사각 격자: 홀수 격자로 중심 셀 포함. 반경은 요청값 유지, step만 맞춤
  // (이전: ceil×step으로 반경이 커지며 작은 선택이 강제 확대됨)
  const halfSteps = Math.max(1, Math.ceil(radiusM / stepM));
  const size = halfSteps * 2 + 1;
  const gridRadiusM = radiusM;
  const stepActual = radiusM / halfSteps;
  const heights: (number | null)[] = new Array(size * size).fill(null);
  const mid = halfSteps;

  // EPSG:3857은 위도에 따라 지표 m ≠ 투영 m → 격자 오프셋에 보정
  let meterToProj = 1;
  if (inputSrid === 3857) {
    const latRad = 2 * Math.atan(Math.exp(y / 6378137)) - Math.PI / 2;
    const cosLat = Math.cos(latRad);
    if (Number.isFinite(cosLat) && cosLat >= 0.2) meterToProj = 1 / cosLat;
  }
  const stepProj = stepActual * meterToProj;

  let elevByCell: Map<string, number>;
  try {
    elevByCell = await fetchElevationGridIdwBatch({
      elevFrom,
      elevGeomCol,
      elevGeom,
      elevSrid: elevMeta.srid,
      inputSrid,
      centerX: x,
      centerY: y,
      stepProj,
      mid,
      size,
      padM: Math.max(SEARCH_RADIUS_M, stepActual * 8),
    });
  } catch (e) {
    return empty(e instanceof Error ? e.message : '격자 고도 배치 조회 실패');
  }

  const levelSet = new Set<number>();
  for (let j = 0; j < size; j++) {
    for (let i = 0; i < size; i++) {
      const elev = elevByCell.get(`${i},${j}`);
      if (elev == null || !Number.isFinite(elev)) continue;
      heights[j * size + i] = elev;
      levelSet.add(elev);
    }
  }

  if (params?.blendDigitalMap) {
    const gridPts: [number, number][] = [];
    const gridIdx: number[] = [];
    const gridElevs: Array<number | null> = [];
    for (let j = 0; j < size; j++) {
      for (let i = 0; i < size; i++) {
        const idx = j * size + i;
        const elev = heights[idx];
        if (elev == null || !Number.isFinite(elev)) continue;
        gridPts.push([x + (i - mid) * stepProj, y + (j - mid) * stepProj]);
        gridIdx.push(idx);
        gridElevs.push(elev);
      }
    }
    const blended = await blendContourElevationsWithDigitalMapSpots(
      gridPts,
      gridElevs,
      inputSrid
    );
    levelSet.clear();
    for (let k = 0; k < gridIdx.length; k++) {
      const next = blended[k];
      if (next == null || !Number.isFinite(next)) continue;
      heights[gridIdx[k]!] = next;
    }
    for (const h of heights) {
      if (h != null && Number.isFinite(h)) levelSet.add(h);
    }
  }

  const levels = [...levelSet].sort((a, b) => a - b);
  const valid = heights.filter((h): h is number => h != null && Number.isFinite(h));
  if (!valid.length) {
    return empty('범위 내 고도 샘플을 만들지 못했습니다');
  }
  const baseElevM = Math.min(...valid);

  // 평면도와 동일한 실제 등고선(cont) — 메시와 동일 정사각 범위 클립
  let contours: ElevationContourInExtent[] = [];
  try {
    contours = await fetchElevationContoursInExtent({
      elevFrom,
      elevGeomCol,
      elevGeom,
      centerX: x,
      centerY: y,
      radiusM: gridRadiusM,
      meterToProj,
    });
  } catch {
    contours = [];
  }

  let rivers: ElevationRiverInExtent[] = [];
  try {
    rivers = await fetchRiversInExtent({
      centerX: x,
      centerY: y,
      radiusM: gridRadiusM,
      meterToProj,
    });
  } catch {
    rivers = [];
  }

  return {
    success: true,
    size,
    stepM: stepActual,
    radiusM: gridRadiusM,
    centerX: x,
    centerY: y,
    srid: inputSrid,
    baseElevM,
    heights,
    levels,
    contours,
    rivers,
  };
}

const RIVER_LOCAL_SCHEMA = 'layer';
const RIVER_LOCAL_TABLE = 'river_plan_as';
const RIVER_SMALL_SCHEMA = 'layer';
const RIVER_SMALL_TABLE = 'river_plan_s_as';

/**
 * 정사각 범위와 교차하는 지방하천·소하천 구역(폴리곤) 클립.
 */
async function fetchRiversInExtent(opts: {
  centerX: number;
  centerY: number;
  radiusM: number;
  meterToProj: number;
}): Promise<ElevationRiverInExtent[]> {
  const half = opts.radiusM * opts.meterToProj;
  const minx = opts.centerX - half;
  const maxx = opts.centerX + half;
  const miny = opts.centerY - half;
  const maxy = opts.centerY + half;
  const env3857 = `ST_MakeEnvelope(${minx}, ${miny}, ${maxx}, ${maxy}, 3857)`;

  const out: ElevationRiverInExtent[] = [];
  const sources: { kind: 'local' | 'small'; schema: string; table: string }[] = [
    { kind: 'local', schema: RIVER_LOCAL_SCHEMA, table: RIVER_LOCAL_TABLE },
    { kind: 'small', schema: RIVER_SMALL_SCHEMA, table: RIVER_SMALL_TABLE },
  ];

  for (const src of sources) {
    const exists = await tableExists(src.schema, src.table);
    const meta = exists ? await getGeomMeta(src.schema, src.table) : null;
    if (!meta) continue;

    const geomCol = `"${meta.geomCol.replace(/"/g, '""')}"`;
    const geom = geomStamped(geomCol, meta.srid);
    const from = `"${src.schema.replace(/"/g, '""')}"."${src.table.replace(/"/g, '""')}"`;
    const in3857 = `ST_Transform(${geom}, 3857)`;

    try {
      const res = await db.execute(
        sql.raw(
          `WITH hits AS (
             SELECT
               ST_CollectionExtract(
                 ST_MakeValid(ST_Intersection(${in3857}, ${env3857})),
                 3
               ) AS clip
             FROM ${from}
             WHERE ${geomCol} IS NOT NULL
               AND ST_Intersects(${in3857}, ${env3857})
             LIMIT 200
           )
           SELECT ST_AsGeoJSON(clip) AS geojson
           FROM hits
           WHERE clip IS NOT NULL AND NOT ST_IsEmpty(clip)`
        )
      );
      for (const raw of res.rows ?? []) {
        const geojson = String((raw as { geojson?: string }).geojson ?? '');
        const polys = parsePolygonRingsParts3857(geojson);
        for (const rings3857 of polys) {
          if (!rings3857.length || rings3857[0].length < 3) continue;
          out.push({ kind: src.kind, rings3857 });
        }
      }
    } catch {
      /* 테이블·교차 실패 시 해당 종류만 스킵 */
    }
  }

  return out;
}

/** GeoJSON Polygon / MultiPolygon → 폴리곤별 링 배열 */
function parsePolygonRingsParts3857(geojson: string): [number, number][][][] {
  try {
    const g = JSON.parse(geojson) as {
      type?: string;
      coordinates?: unknown;
    };
    const toRing = (ring: unknown): [number, number][] => {
      const out: [number, number][] = [];
      if (!Array.isArray(ring)) return out;
      for (const c of ring) {
        if (!Array.isArray(c) || c.length < 2) continue;
        const x = Number(c[0]);
        const y = Number(c[1]);
        if (Number.isFinite(x) && Number.isFinite(y)) out.push([x, y]);
      }
      return out;
    };
    const polys: [number, number][][][] = [];
    if (g.type === 'Polygon' && Array.isArray(g.coordinates)) {
      const rings = (g.coordinates as unknown[]).map(toRing).filter((r) => r.length >= 3);
      if (rings.length) polys.push(rings);
    } else if (g.type === 'MultiPolygon' && Array.isArray(g.coordinates)) {
      for (const poly of g.coordinates) {
        if (!Array.isArray(poly)) continue;
        const rings = (poly as unknown[]).map(toRing).filter((r) => r.length >= 3);
        if (rings.length) polys.push(rings);
      }
    }
    return polys;
  } catch {
    return [];
  }
}

/**
 * 정사각 범위와 교차하는 elevation 등고선(cont)을 3857로 클립해 반환.
 * 평면 지도 등고선과 동일 간격·형상.
 */
async function fetchElevationContoursInExtent(opts: {
  elevFrom: string;
  elevGeomCol: string;
  elevGeom: string;
  centerX: number;
  centerY: number;
  radiusM: number;
  meterToProj: number;
}): Promise<ElevationContourInExtent[]> {
  const half = opts.radiusM * opts.meterToProj;
  const minx = opts.centerX - half;
  const maxx = opts.centerX + half;
  const miny = opts.centerY - half;
  const maxy = opts.centerY + half;
  const env3857 = `ST_MakeEnvelope(${minx}, ${miny}, ${maxx}, ${maxy}, 3857)`;
  const elevIn3857 = `ST_Transform(${opts.elevGeom}, 3857)`;

  const res = await db.execute(
    sql.raw(
      `WITH hits AS (
         SELECT
           cont::double precision AS elev,
           ST_CollectionExtract(
             ST_MakeValid(ST_Intersection(${elevIn3857}, ${env3857})),
             2
           ) AS clip
         FROM ${opts.elevFrom}
         WHERE ${opts.elevGeomCol} IS NOT NULL
           AND cont IS NOT NULL
           AND ${opts.elevGeomCol} && ST_Transform(${env3857}, ST_SRID(${opts.elevGeom}))
           AND ST_Intersects(${opts.elevGeom}, ST_Transform(${env3857}, ST_SRID(${opts.elevGeom})))
         LIMIT 800
       )
       SELECT elev, ST_AsGeoJSON(clip) AS geojson
       FROM hits
       WHERE clip IS NOT NULL AND NOT ST_IsEmpty(clip)`
    )
  );

  const out: ElevationContourInExtent[] = [];
  for (const raw of res.rows ?? []) {
    const row = raw as { elev?: number | string; geojson?: string };
    const elevM = Number(row.elev);
    if (!Number.isFinite(elevM)) continue;
    const parts = parseLineCoordsParts3857(String(row.geojson ?? ''));
    for (const coords3857 of parts) {
      if (coords3857.length < 2) continue;
      out.push({ elevM, coords3857 });
    }
  }
  return out;
}

/** GeoJSON LineString / MultiLineString → 라인별 좌표 배열 */
function parseLineCoordsParts3857(geojson: string): [number, number][][] {
  try {
    const g = JSON.parse(geojson) as {
      type?: string;
      coordinates?: unknown;
    };
    const parts: [number, number][][] = [];
    const toRing = (ring: unknown): [number, number][] => {
      const out: [number, number][] = [];
      if (!Array.isArray(ring)) return out;
      for (const c of ring) {
        if (!Array.isArray(c) || c.length < 2) continue;
        const x = Number(c[0]);
        const y = Number(c[1]);
        if (Number.isFinite(x) && Number.isFinite(y)) out.push([x, y]);
      }
      return out;
    };
    if (g.type === 'LineString') {
      const ring = toRing(g.coordinates);
      if (ring.length >= 2) parts.push(ring);
    } else if (g.type === 'MultiLineString' && Array.isArray(g.coordinates)) {
      for (const line of g.coordinates) {
        const ring = toRing(line);
        if (ring.length >= 2) parts.push(ring);
      }
    } else if (g.type === 'GeometryCollection' && Array.isArray((g as { geometries?: unknown }).geometries)) {
      // ST_Intersection 결과가 Collection 인 경우 AsGeoJSON 은 보통 단일 clip
      /* handled by CollectionExtract type 2 */
    }
    return parts;
  } catch {
    return [];
  }
}

const PIPE_LM_SCHEMA = 'layer';
const PIPE_LM_TABLE = 'wtl_pipe_lm';
const PIPE_PS_SCHEMA = 'layer';
const PIPE_PS_TABLE = 'wtl_pipe_ps';
const SWL_PIPE_LM_TABLE = 'swl_pipe_lm';
const SWL_DEPT_PS_TABLE = 'swl_dept_ps';

/** 하수관거 관종(sba_cde) 기본 색 — 관망조회 범례와 맞춤 */
const SWL_PIPE_SBA_COLORS: Record<string, string> = {
  SBA004: '#d33115',
  SBA904: '#d33115',
  SBA905: '#d33115',
  SBA903: '#E06500',
  SBA002: '#990000',
  SBA907: '#990000',
  SBA908: '#990000',
  SBA001: '#7c3aed',
  SBA913: '#7c3aed',
  SBA003: '#0033FF',
  SBA906: '#0033FF',
  SBA000: '#45BEFF',
  SBA900: '#45BEFF',
  SBA999: '#45BEFF',
};

function readSwlPipeSbaColor(sbaCde: string | null | undefined, fallback = '#0d9488'): string {
  const code = String(sbaCde ?? '')
    .trim()
    .toUpperCase();
  if (!code) return fallback;
  return SWL_PIPE_SBA_COLORS[code] ?? fallback;
}

function depthPointTableForLine(lineTable: string): string {
  const t = String(lineTable ?? '')
    .trim()
    .toLowerCase();
  if (t.startsWith('swl_') || t.endsWith('_swl_pipe_lm') || t.endsWith('_swl_conn_ls')) {
    const m = /^([a-z])_swl_/.exec(t);
    return m ? `${m[1]}_swl_dept_ps` : SWL_DEPT_PS_TABLE;
  }
  if (t.endsWith('_wtl_pipe_lm') || t.endsWith('_wtl_sply_ls')) {
    return t.replace(/_(?:pipe_lm|sply_ls)$/, '_pipe_ps');
  }
  if (t.startsWith('ufl_') && t.includes('pip')) {
    return t.replace(/_lm$/, '_ps').replace(/_ls$/, '_ps');
  }
  return PIPE_PS_TABLE;
}

export type WtlPipeInExtent = {
  id: string;
  /** 관라벨 (pip_lbl) */
  label?: string;
  /** 상수관용도 (saa_cde) */
  saaCde?: string;
  /** GeoServer CSS stroke 색 */
  color?: string;
  coords3857: [number, number][];
  /** 관경 m (std_dip: mm면 /1000) */
  diameterM: number;
  /**
   * 심도 m — CrossSectionController 와 동일 우선순위:
   * 최근접 pip_dep → (low+hgh)/2 → (beg+end)/2 → std_dep → dep_avg → lay_dep → 기본
   */
  depthM: number;
  /**
   * 꼭짓점별 심도(m). 근처 wtl_pipe_ps.pip_dep(10m) 최근접, 없으면 depthM.
   * coords3857 과 동일 길이.
   */
  depthsM?: number[];
  /** 지표 해발(m) — 관 중점 등고 상·하 보간(고도 측정과 동일) */
  surfaceElevM?: number;
  /** define 목록 표시용 원본 속성(geom 제외) */
  props?: Record<string, unknown>;
  /** define_field 테이블명 */
  fieldsTable?: string;
  /** 관망 시설목록·상세와 동일 식별 (layer.ogc_fid) */
  ogcFid?: number;
  /**
   * true면 관 중심을 지표에 둠(지상·지하 50%).
   * 측구·폐관 등 비지하 LINE. 3D minBurial 클램프 우회용.
   */
  gradeCentered?: boolean;
  /** 높이 계산에 근처 심도점 값이 적용됐는지 */
  depthPointApplied?: boolean;
  /** 깊이 자료가 없어 관 윗면을 지표에 맞췄는지 */
  surfaceContact?: boolean;
};

type PipeDepthSample = { x: number; y: number; depthM: number };

/** 관경 숫자 → m. 10 초과는 mm. 실패 시 null */
function parseStdDipNumberToMeters(n: number): number | null {
  if (!Number.isFinite(n) || n <= 0) return null;
  // 관경 정의: 통상 mm (100, 150, 200…) — 10 초과면 mm로 간주
  if (n > 10) return n / 1000;
  return n;
}

/**
 * 관경(std_dip 등) → m.
 * 숫자·「200」「D200」「200mm」 등 문자열에서 첫 숫자를 추출.
 */
function parseStdDipToMeters(raw: unknown, fallbackM = 0.1): number {
  const parsed = parseStdDipToMetersOrNull(raw);
  return parsed ?? fallbackM;
}

function parseStdDipToMetersOrNull(raw: unknown): number | null {
  if (raw == null || raw === '') return null;
  if (typeof raw === 'string') {
    const m = raw.replace(/,/g, '').match(/(\d+(?:\.\d+)?)/);
    if (!m) return null;
    return parseStdDipNumberToMeters(Number(m[1]));
  }
  return parseStdDipNumberToMeters(Number(raw));
}

/** 행·props에서 관경(m) 해석. 없으면 fallbackM */
function resolvePipeDiameterM(
  row: { std_dip?: unknown },
  props: Record<string, unknown> | undefined,
  fallbackM: number
): number {
  const direct = parseStdDipToMetersOrNull(row.std_dip);
  if (direct != null) return Math.max(0.02, direct);
  if (props) {
    const prefer = [
      'std_dip',
      'STD_DIP',
      'pip_dip',
      'PIP_DIP',
      'dip',
      'DIP',
    ];
    for (const k of prefer) {
      const v = parseStdDipToMetersOrNull(props[k]);
      if (v != null) return Math.max(0.02, v);
    }
    for (const [k, v] of Object.entries(props)) {
      if (!/(dip|관경)/i.test(k)) continue;
      const parsed = parseStdDipToMetersOrNull(v);
      if (parsed != null) return Math.max(0.02, parsed);
    }
  }
  return Math.max(0.02, fallbackM);
}

function parseDepthMeters(raw: unknown): number | null {
  const n = Number(raw);
  // 0·음수는 심도 미기재로 본다(지면 위·지표 붙음 방지)
  if (!Number.isFinite(n) || n <= 0) return null;
  return n;
}

/**
 * 레거시 CrossSectionController 심도 폴백.
 * low_dep 있으면 (low+hgh)/2, beg_dep 있으면 (beg+end)/2.
 * 값이 없거나 0이면 fallbackDefault(관은 지면 아래).
 */
function resolveLegacyPipeDepthM(
  row: {
    nearest_pip_dep?: unknown;
    low_dep?: unknown;
    hgh_dep?: unknown;
    beg_dep?: unknown;
    end_dep?: unknown;
    std_dep?: unknown;
    dep_avg?: unknown;
    lay_dep?: unknown;
  },
  fallbackDefault: number
): number {
  const nearest = parseDepthMeters(row.nearest_pip_dep);
  if (nearest != null) return nearest;

  const low = parseDepthMeters(row.low_dep);
  const high = parseDepthMeters(row.hgh_dep);
  if (low != null) {
    return high != null ? (low + high) / 2 : low;
  }

  const beg = parseDepthMeters(row.beg_dep);
  const end = parseDepthMeters(row.end_dep);
  if (beg != null) {
    return end != null ? (beg + end) / 2 : beg;
  }

  const std = parseDepthMeters(row.std_dep);
  if (std != null) return std;
  const avg = parseDepthMeters(row.dep_avg);
  if (avg != null) return avg;
  const lay = parseDepthMeters(row.lay_dep);
  if (lay != null) return lay;
  return Math.max(0.05, fallbackDefault);
}

/** 범위(+여유) 안 심도점 — 꼭짓점별 최근접 pip_dep 용 (상수 wtl_pipe_ps / 하수 swl_dept_ps) */
async function fetchPipeDepthSamplesInEnv(
  env3857Sql: string,
  padProj: number,
  depthTable: string = PIPE_PS_TABLE
): Promise<PipeDepthSample[]> {
  const table = String(depthTable ?? '')
    .trim()
    .toLowerCase() || PIPE_PS_TABLE;
  const psExists = await tableExists(PIPE_PS_SCHEMA, table);
  const psMeta = psExists ? await getGeomMeta(PIPE_PS_SCHEMA, table) : null;
  if (!psMeta) return [];

  // ST_DumpPoints 결과에도 geom 열이 있어 원본 열은 테이블 별칭으로 구분한다.
  const psGeomCol = `d."${psMeta.geomCol.replace(/"/g, '""')}"`;
  const psGeom = geomStamped(psGeomCol, psMeta.srid);
  const safeTable = table.replace(/"/g, '""');
  const psFrom = `"${PIPE_PS_SCHEMA.replace(/"/g, '""')}"."${safeTable}"`;
  const psIn3857 = `ST_Transform(${psGeom}, 3857)`;
  const buf = `ST_Buffer(${env3857Sql}, ${padProj})`;

  try {
    const res = await db.execute(
      sql.raw(
        `SELECT
           ST_X(dp.geom) AS x,
           ST_Y(dp.geom) AS y,
           d.pip_dep::double precision AS pip_dep
         FROM ${psFrom} d
         CROSS JOIN LATERAL ST_DumpPoints(${psIn3857}) AS dp
         WHERE ${psGeomCol} IS NOT NULL
           AND d.pip_dep IS NOT NULL
           AND ST_Intersects(${psIn3857}, ${buf})
         LIMIT 4000`
      )
    );
    const out: PipeDepthSample[] = [];
    for (const raw of res.rows ?? []) {
      const row = raw as { x?: unknown; y?: unknown; pip_dep?: unknown };
      const x = Number(row.x);
      const y = Number(row.y);
      const depthM = parseDepthMeters(row.pip_dep);
      if (!Number.isFinite(x) || !Number.isFinite(y) || depthM == null) continue;
      out.push({ x, y, depthM });
    }
    return out;
  } catch {
    return [];
  }
}

function propValue(
  props: Record<string, unknown> | undefined,
  names: string[]
): unknown {
  if (!props) return undefined;
  for (const name of names) {
    if (props[name] != null) return props[name];
    const key = Object.keys(props).find((k) => k.toLowerCase() === name.toLowerCase());
    if (key && props[key] != null) return props[key];
  }
  return undefined;
}

/** 선 위 위치 비율(0=시점, 1=종점). 원본 선의 진행 방향을 따른다. */
function fractionsAlongLine3857(
  coords: [number, number][],
  originalParts: [number, number][][]
): number[] {
  const segs: { ax: number; ay: number; bx: number; by: number; start: number; len: number }[] = [];
  let total = 0;
  for (const part of originalParts) {
    for (let i = 1; i < part.length; i++) {
      const [ax, ay] = part[i - 1]!;
      const [bx, by] = part[i]!;
      const len = Math.hypot(bx - ax, by - ay);
      if (len <= 0) continue;
      segs.push({ ax, ay, bx, by, start: total, len });
      total += len;
    }
  }
  if (!segs.length || total <= 0) {
    const n = coords.length;
    return coords.map((_, i) => (n <= 1 ? 0 : i / (n - 1)));
  }
  return coords.map(([x, y]) => {
    let bestD = Infinity;
    let bestAlong = 0;
    for (const s of segs) {
      const dx = s.bx - s.ax;
      const dy = s.by - s.ay;
      const t = Math.max(0, Math.min(1, ((x - s.ax) * dx + (y - s.ay) * dy) / (s.len * s.len)));
      const px = s.ax + dx * t;
      const py = s.ay + dy * t;
      const d = (px - x) ** 2 + (py - y) ** 2;
      if (d < bestD) {
        bestD = d;
        bestAlong = s.start + s.len * t;
      }
    }
    return bestAlong / total;
  });
}

function interpolateEnds(start: number | null, end: number | null, t: number): number | null {
  if (start != null && end != null) return start + (end - start) * t;
  return start ?? end;
}

/**
 * 하수관로 꼭짓점 심도.
 * 우선순위: 근처 심도점 → 시점·종점 깊이 → 시점·종점 관저고 → 기본 심도.
 * 관저고는 관 바닥 표고이다. 깊이 = 지반고 - 관저고 - 관 높이.
 * 지반고는 시점·종점의 맨홀 지반고(없으면 근처 관 끝점 추정)를 선을 따라 보간한다.
 */
function swlPipeVertexDepths(opts: {
  coords: [number, number][];
  originalParts: [number, number][][];
  samples: PipeDepthSample[];
  searchProj: number;
  begDep: number | null;
  endDep: number | null;
  begInv: number | null;
  endInv: number | null;
  heightM: number;
  startGround: number | null;
  endGround: number | null;
  fallback: number;
}): number[] {
  const { coords, samples, searchProj } = opts;
  const fractions = fractionsAlongLine3857(coords, opts.originalParts);
  const r2 = searchProj * searchProj;
  const fallbacks = coords.map((_, i) => {
    const t = fractions[i] ?? 0;
    const depth = interpolateEnds(opts.begDep, opts.endDep, t);
    if (depth != null) return depth;
    const inv = interpolateEnds(opts.begInv, opts.endInv, t);
    const ground = interpolateEnds(opts.startGround, opts.endGround, t);
    if (inv != null && ground != null) {
      const fromInvert = ground - inv - opts.heightM;
      // 관 윗면이 지표에 닿거나 조금 위인 얕은 관은 3D의 최소 매설 깊이로 맞춰진다.
      if (fromInvert > -opts.heightM && fromInvert <= 30) return Math.max(fromInvert, 0.01);
    }
    return opts.fallback;
  });

  const raw = coords.map(([x, y], i) => {
    let bestD = Infinity;
    let bestDep: number | null = null;
    for (const s of samples) {
      const d2 = (s.x - x) ** 2 + (s.y - y) ** 2;
      if (d2 <= r2 && d2 < bestD) {
        bestD = d2;
        bestDep = s.depthM;
      }
    }
    return bestDep ?? fallbacks[i]!;
  });

  return smoothDepthsAlongCoords(coords, raw);
}

type GroundRef = { x: number; y: number; ground: number };

/** 관 높이(m). 원형관은 관경, 박스관은 세로길이. */
function swlPipeHeightM(props: Record<string, unknown> | undefined, diameterFromDip: number | null): number {
  if (diameterFromDip != null && diameterFromDip > 0) return diameterFromDip;
  const vel = parseStdDipToMetersOrNull(propValue(props, ['std_vel']));
  return vel ?? 0;
}

function nearestGroundRef(
  x: number,
  y: number,
  refs: GroundRef[],
  maxDist: number
): number | null {
  let best = maxDist * maxDist;
  let ground: number | null = null;
  for (const r of refs) {
    const d2 = (r.x - x) ** 2 + (r.y - y) ** 2;
    if (d2 <= best) {
      best = d2;
      ground = r.ground;
    }
  }
  return ground;
}

/**
 * 관저고 환산용 지반고.
 * 맨홀 지반고를 우선하고, 없으면 깊이와 관저고가 모두 있는 근처 관 끝점에서
 * 지반고 = 관저고 + 깊이 + 관 높이를 추정한다.
 */
async function fetchSwlGroundRefs(
  env3857: string,
  padProj: number
): Promise<{ manholes: GroundRef[]; pipes: GroundRef[] }> {
  const manholes: GroundRef[] = [];
  const pipes: GroundRef[] = [];
  const num = (expr: string) =>
    `CASE WHEN trim((${expr})::text) ~ '^-?[0-9]+(\\.[0-9]+)?$' THEN trim((${expr})::text)::numeric END`;

  if (await tableExists(PIPE_LM_SCHEMA, 'swl_manh_ps')) {
    const meta = await getGeomMeta(PIPE_LM_SCHEMA, 'swl_manh_ps');
    const groundCol = await resolveLayerColumnName('swl_manh_ps', ['mos_hsl', 'MOS_HSL']);
    if (meta && groundCol) {
      const g = `"${meta.geomCol.replace(/"/g, '""')}"`;
      const in3857 = `ST_Transform(${geomStamped(g, meta.srid)}, 3857)`;
      try {
        const res = await db.execute(
          sql.raw(
            `SELECT ST_X(ST_PointOnSurface(${in3857})) AS x, ST_Y(ST_PointOnSurface(${in3857})) AS y, ${num(`m.${quoteIdent(groundCol)}`)} AS ground
             FROM "layer"."swl_manh_ps" m
             WHERE ${g} IS NOT NULL
               AND ${num(`m.${quoteIdent(groundCol)}`)} > 0
               AND ST_DWithin(${in3857}, ${env3857}, ${padProj})`
          )
        );
        for (const raw of res.rows ?? []) {
          const row = raw as { x?: unknown; y?: unknown; ground?: unknown };
          const x = Number(row.x);
          const y = Number(row.y);
          const ground = Number(row.ground);
          if (Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(ground) && ground > 0) {
            manholes.push({ x, y, ground });
          }
        }
      } catch {
        /* 맨홀 지반고 없으면 관 끝점 추정 */
      }
    }
  }

  try {
    const res = await db.execute(
      sql.raw(
        `WITH src AS (
           SELECT ST_Transform(geom, 3857) AS g,
                  beg_dep::double precision AS beg_dep,
                  end_dep::double precision AS end_dep,
                  sbk_hsl::double precision AS sbk_hsl,
                  sbl_hsl::double precision AS sbl_hsl,
                  ${num('std_dip')} AS dip,
                  ${num('std_vel')} AS vel
           FROM "layer"."swl_pipe_lm"
           WHERE geom IS NOT NULL
             AND ST_DWithin(ST_Transform(geom, 3857), ${env3857}, ${padProj})
         ), ends AS (
           SELECT ST_StartPoint(ST_GeometryN(g, 1)) AS pt, beg_dep AS dep, sbk_hsl AS inv, dip, vel FROM src
           UNION ALL
           SELECT ST_EndPoint(ST_GeometryN(g, ST_NumGeometries(g))), end_dep, sbl_hsl, dip, vel FROM src
         )
         SELECT ST_X(pt) AS x, ST_Y(pt) AS y,
                inv + dep + CASE
                  WHEN dip > 10 THEN dip / 1000
                  WHEN dip > 0 THEN dip
                  WHEN vel > 10 THEN vel / 1000
                  WHEN vel > 0 THEN vel
                  ELSE 0
                END AS ground
         FROM ends
         WHERE pt IS NOT NULL AND dep > 0 AND inv > 0`
      )
    );
    for (const raw of res.rows ?? []) {
      const row = raw as { x?: unknown; y?: unknown; ground?: unknown };
      const x = Number(row.x);
      const y = Number(row.y);
      const ground = Number(row.ground);
      if (Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(ground)) {
        pipes.push({ x, y, ground });
      }
    }
  } catch {
    /* 추정 지반고 없음 */
  }
  return { manholes, pipes };
}

function smoothDepthsAlongCoords(coords: [number, number][], raw: number[]): number[] {
  if (raw.length < 3) return raw;
  const dist: number[] = [0];
  for (let i = 1; i < coords.length; i++) {
    const [x0, y0] = coords[i - 1]!;
    const [x1, y1] = coords[i]!;
    dist.push(dist[i - 1]! + Math.hypot(x1 - x0, y1 - y0));
  }
  const MAX_GRAD = 0.08;
  const FLOOR = 0.08;
  const out = raw.slice();
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 1; i < out.length; i++) {
      const seg = Math.max(0.05, dist[i]! - dist[i - 1]!);
      const maxDelta = MAX_GRAD * seg + FLOOR;
      const d = out[i]! - out[i - 1]!;
      if (Math.abs(d) > maxDelta) out[i] = out[i - 1]! + Math.sign(d) * maxDelta;
    }
    for (let i = out.length - 2; i >= 0; i--) {
      const seg = Math.max(0.05, dist[i + 1]! - dist[i]!);
      const maxDelta = MAX_GRAD * seg + FLOOR;
      const d = out[i]! - out[i + 1]!;
      if (Math.abs(d) > maxDelta) out[i] = out[i + 1]! + Math.sign(d) * maxDelta;
    }
  }
  return out;
}

const PIPE_JOIN_TABLES = new Set([
  'wtl_pipe_lm',
  'wtl_sply_ls',
  'swl_pipe_lm',
  'swl_conn_ls',
]);

function pipeTableBase(table: string | undefined): string {
  const t = String(table ?? '').trim().toLowerCase();
  for (const base of PIPE_JOIN_TABLES) {
    if (t === base || t.endsWith(`_${base}`)) return base;
  }
  return t;
}

function pipeHasOwnDepthSource(pipe: WtlPipeInExtent): boolean {
  const props = pipe.props;
  const keys = [
    'beg_dep',
    'end_dep',
    'sbk_hsl',
    'sbl_hsl',
    'sbk_alt',
    'sbl_alt',
    'low_dep',
    'hgh_dep',
    'std_dep',
    'dep_avg',
    'lay_dep',
  ];
  if (pipe.depthPointApplied || propValue(props, ['depthPointApplied']) === true) {
    return true;
  }
  if (propValue(props, ['coverInherited']) === true) return true;
  if (keys.some((key) => parseDepthMeters(propValue(props, [key])) != null)) {
    return true;
  }
  return propValue(props, ['coverFromConnectedPipe']) === true;
}

/**
 * 끝점이 맞닿는 관로의 접합 깊이를 맞춘다.
 * 깊이 자료가 없는 관은 맞닿은 관의 끝점 깊이를 따르고,
 * 양쪽 모두 자료가 있으면 평균으로 이어 높이 단차를 없앤다.
 */
function connectPipeEndpointDepths(pipes: WtlPipeInExtent[]): void {
  type End = {
    pipe: WtlPipeInExtent;
    atStart: boolean;
    x: number;
    y: number;
    depth: number;
    known: boolean;
  };
  const ends: End[] = [];
  for (const pipe of pipes) {
    if (pipe.gradeCentered) continue;
    if (!PIPE_JOIN_TABLES.has(pipeTableBase(pipe.fieldsTable))) continue;
    const coords = pipe.coords3857;
    if (!coords || coords.length < 2) continue;
    const depths =
      pipe.depthsM && pipe.depthsM.length === coords.length
        ? pipe.depthsM
        : coords.map(() => pipe.depthM);
    pipe.depthsM = depths.slice();
    const known = pipeHasOwnDepthSource(pipe);
    const start = coords[0]!;
    const end = coords[coords.length - 1]!;
    ends.push({
      pipe,
      atStart: true,
      x: start[0],
      y: start[1],
      depth: pipe.depthsM[0]!,
      known,
    });
    ends.push({
      pipe,
      atStart: false,
      x: end[0],
      y: end[1],
      depth: pipe.depthsM[pipe.depthsM.length - 1]!,
      known,
    });
  }
  if (ends.length < 2) return;

  const parent = ends.map((_, i) => i);
  const find = (i: number): number => {
    let r = i;
    while (parent[r] !== r) r = parent[r]!;
    while (parent[i] !== r) {
      const next = parent[i]!;
      parent[i] = r;
      i = next;
    }
    return r;
  };
  const tol = 0.3;
  for (let i = 0; i < ends.length; i++) {
    for (let j = i + 1; j < ends.length; j++) {
      const a = ends[i]!;
      const b = ends[j]!;
      if (a.pipe === b.pipe) continue;
      if (Math.hypot(a.x - b.x, a.y - b.y) > tol) continue;
      const ra = find(i);
      const rb = find(j);
      if (ra !== rb) parent[rb] = ra;
    }
  }

  const groups = new Map<number, End[]>();
  ends.forEach((end, i) => {
    const root = find(i);
    const list = groups.get(root) ?? [];
    list.push(end);
    groups.set(root, list);
  });

  const targetStart = new Map<WtlPipeInExtent, number>();
  const targetEnd = new Map<WtlPipeInExtent, number>();
  const inherited = new Set<WtlPipeInExtent>();

  const applyGroups = () => {
    for (const group of groups.values()) {
      const pipeIds = new Set(group.map((e) => e.pipe));
      if (pipeIds.size < 2) continue;
      const sources = group.filter((e) => e.known || inherited.has(e.pipe));
      const basis = sources.length ? sources : group;
      const target =
        basis.reduce((sum, e) => sum + e.depth, 0) / basis.length;
      for (const e of group) {
        if (e.atStart) targetStart.set(e.pipe, target);
        else targetEnd.set(e.pipe, target);
        e.depth = target;
        if (sources.length && !e.known) {
          inherited.add(e.pipe);
          e.pipe.props = { ...(e.pipe.props ?? {}), coverInherited: true };
        }
      }
    }
  };

  for (let pass = 0; pass < Math.max(8, ends.length); pass++) {
    const snapshot = ends.map((e) => e.depth).join(',');
    applyGroups();
    for (const pipe of new Set(ends.map((e) => e.pipe))) {
      const depths = pipe.depthsM!;
      const coords = pipe.coords3857;
      const n = depths.length;
      const startTarget = targetStart.get(pipe);
      const endTarget = targetEnd.get(pipe);
      const dStart = startTarget != null ? startTarget - depths[0]! : 0;
      const dEnd = endTarget != null ? endTarget - depths[n - 1]! : 0;
      if (Math.abs(dStart) < 1e-9 && Math.abs(dEnd) < 1e-9) continue;
      const dist = [0];
      for (let i = 1; i < n; i++) {
        dist.push(
          dist[i - 1]! +
            Math.hypot(
              coords[i]![0] - coords[i - 1]![0],
              coords[i]![1] - coords[i - 1]![1]
            )
        );
      }
      const total = dist[n - 1] || 1;
      for (let i = 0; i < n; i++) {
        const t = dist[i]! / total;
        depths[i] = depths[i]! + dStart * (1 - t) + dEnd * t;
      }
      for (const e of ends) {
        if (e.pipe !== pipe) continue;
        e.depth = e.atStart ? depths[0]! : depths[n - 1]!;
      }
    }
    if (pass > 0 && ends.map((e) => e.depth).join(',') === snapshot) break;
  }

  for (const pipe of new Set(ends.map((e) => e.pipe))) {
    const depths = pipe.depthsM;
    if (!depths?.length) continue;
    pipe.depthM = depths.reduce((s, d) => s + d, 0) / depths.length;
  }

  // 깊이 자료도 없고 맞닿은 관에서 깊이를 받지도 않은 관은 윗면을 지표에 맞춘다.
  for (const pipe of pipes) {
    if (pipe.gradeCentered) continue;
    if (!PIPE_JOIN_TABLES.has(pipeTableBase(pipe.fieldsTable))) continue;
    const used = Array.isArray(pipe.props?.coverUsedFields)
      ? (pipe.props!.coverUsedFields as unknown[]).map(String)
      : [];
    if (propValue(pipe.props, ['coverInherited']) === true && !used.includes('connectedPipe')) {
      used.push('connectedPipe');
    }
    if (pipeHasOwnDepthSource(pipe)) {
      pipe.surfaceContact = false;
      pipe.props = { ...(pipe.props ?? {}), surfaceContact: false, coverUsedFields: used };
      continue;
    }
    pipe.props = {
      ...(pipe.props ?? {}),
      coverUsedFields: coverSizeFields(pipe.props),
    };
    const contactDepth = Math.max(0.01, (Number(pipe.diameterM) || 0.1) / 2);
    pipe.depthM = contactDepth;
    pipe.depthsM = pipe.coords3857.map(() => contactDepth);
    pipe.surfaceContact = true;
    pipe.props = { ...(pipe.props ?? {}), surfaceContact: true };
  }

  // 디버그용: 구경·깊이에 기본값이 쓰였는지, 최소 매설 깊이가 적용됐는지 남긴다.
  for (const pipe of pipes) {
    const props = pipe.props ?? {};
    const hasDiameter = Object.entries(props).some(
      ([key, value]) =>
        /(dip|관경)/i.test(key) &&
        key.toLowerCase() !== 'man_dip' &&
        parseStdDipToMetersOrNull(value) != null
    );
    const diameterM =
      Number.isFinite(pipe.diameterM) && pipe.diameterM > 0 ? pipe.diameterM : 0.1;
    const outerR = diameterM / 2;
    const depths =
      pipe.depthsM && pipe.depthsM.length
        ? pipe.depthsM
        : [pipe.depthM];
    const defaultDepth = depths.some((d) => !Number.isFinite(Number(d)) || Number(d) <= 0);
    const minBurialM = outerR + 0.05;
    const minBurial =
      !pipe.gradeCentered &&
      pipe.surfaceContact !== true &&
      !defaultDepth &&
      depths.some((d) => Number(d) < minBurialM);
    pipe.props = {
      ...props,
      debugDefaultDiameterM: hasDiameter ? null : diameterM,
      debugDefaultDepthM:
        !pipe.gradeCentered && pipe.surfaceContact !== true && defaultDepth ? 1.2 : null,
      debugMinBurialM:
        minBurial ? minBurialM : null,
    };
  }
}

/** 물받이·배수설비 점 (연결관 수직 연결용) */
type TopAtGradePoint = { x: number; y: number; depthM: number };

/** 범위 안 물받이·배수설비 좌표(EPSG:3857) */
async function fetchTopAtGradePointsInEnv(
  env3857Sql: string
): Promise<TopAtGradePoint[]> {
  const tables = ['swl_spot_ps', 'swl_bssb_ps'] as const;
  const out: TopAtGradePoint[] = [];
  for (const table of tables) {
    const exists = await tableExists(PIPE_LM_SCHEMA, table);
    const meta = exists ? await getGeomMeta(PIPE_LM_SCHEMA, table) : null;
    if (!meta) continue;
    const geomCol = `"${meta.geomCol.replace(/"/g, '""')}"`;
    const geom = geomStamped(geomCol, meta.srid);
    const from = `"${PIPE_LM_SCHEMA}"."${table.replace(/"/g, '""')}"`;
    const in3857 = `ST_Transform(${geom}, 3857)`;
    const depCol =
      table === 'swl_spot_ps'
        ? await resolveLayerColumnName(table, ['spt_dep', 'SPT_DEP'])
        : null;
    try {
      const res = await db.execute(
        sql.raw(
          `SELECT ST_X(${in3857}) AS x, ST_Y(${in3857}) AS y,
             ${depCol ? `${quoteIdent(depCol)} AS dep` : `NULL::double precision AS dep`}
           FROM ${from} t
           WHERE ${geomCol} IS NOT NULL
             AND ST_Intersects(${in3857}, ${env3857Sql})
           LIMIT 2000`
        )
      );
      for (const raw of res.rows ?? []) {
        const row = raw as { x?: unknown; y?: unknown; dep?: unknown };
        const x = Number(row.x);
        const y = Number(row.y);
        if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
        const dep = parseDepthMeters(row.dep);
        out.push({ x, y, depthM: dep ?? (table === 'swl_spot_ps' ? 0.35 : 0.3) });
      }
    } catch {
      /* ignore */
    }
  }
  return out;
}

/**
 * 급수전계량기와 겹치는 급수관로의 매설 심도.
 * 겹치는 지점의 급수관로 심도를 수직관 끝으로 쓴다.
 */
async function fetchSupplyPipeDepthAtMeter(
  x3857: number,
  y3857: number,
  searchProj: number
): Promise<{ depthM: number; color?: string } | null> {
  if (!Number.isFinite(x3857) || !Number.isFinite(y3857) || searchProj <= 0) return null;
  const pad = searchProj;
  const res = await getWtlLineLayerInExtent({
    table: 'wtl_sply_ls',
    srid: 3857,
    polygon3857: [
      [x3857 - pad, y3857 - pad],
      [x3857 + pad, y3857 - pad],
      [x3857 + pad, y3857 + pad],
      [x3857 - pad, y3857 + pad],
      [x3857 - pad, y3857 - pad],
    ],
  });
  if (!res.success || !res.pipes.length) return null;

  let best: { dist2: number; depthM: number; color?: string } | null = null;
  for (const pipe of res.pipes) {
    const coords = pipe.coords3857;
    if (!coords || coords.length < 2) continue;
    const depths =
      pipe.depthsM && pipe.depthsM.length === coords.length
        ? pipe.depthsM
        : coords.map(() => pipe.depthM);
    for (let i = 1; i < coords.length; i++) {
      const ax = coords[i - 1]![0];
      const ay = coords[i - 1]![1];
      const bx = coords[i]![0];
      const by = coords[i]![1];
      const dx = bx - ax;
      const dy = by - ay;
      const len2 = dx * dx + dy * dy;
      let t = len2 > 1e-12 ? ((x3857 - ax) * dx + (y3857 - ay) * dy) / len2 : 0;
      t = Math.min(1, Math.max(0, t));
      const qx = ax + dx * t;
      const qy = ay + dy * t;
      const dist2 = (x3857 - qx) ** 2 + (y3857 - qy) ** 2;
      if (dist2 > searchProj * searchProj) continue;
      const depthM = depths[i - 1]! * (1 - t) + depths[i]! * t;
      if (!Number.isFinite(depthM)) continue;
      if (!best || dist2 < best.dist2) {
        best = { dist2, depthM, color: pipe.color };
      }
    }
  }
  return best ? { depthM: best.depthM, color: best.color } : null;
}

/**
 * 물받이·배수설비와 겹치는 하수연결관의 매설 심도.
 * 시설 몸통을 그 심도까지 내려 연결관과 맞닿게 한다.
 */
async function fetchConnDepthAtPointM(
  x3857: number,
  y3857: number,
  searchProj: number
): Promise<number | null> {
  if (!Number.isFinite(x3857) || !Number.isFinite(y3857) || searchProj <= 0) return null;
  const exists = await tableExists(PIPE_LM_SCHEMA, 'swl_conn_ls');
  const meta = exists ? await getGeomMeta(PIPE_LM_SCHEMA, 'swl_conn_ls') : null;
  if (!meta) return null;

  const geomCol = `"${meta.geomCol.replace(/"/g, '""')}"`;
  const geom = geomStamped(geomCol, meta.srid);
  const in3857 = `ST_Transform(${geom}, 3857)`;
  const pt = `ST_SetSRID(ST_MakePoint(${x3857}, ${y3857}), 3857)`;
  try {
    const res = await db.execute(
      sql.raw(
        `SELECT ST_X(ST_ClosestPoint(${in3857}, ${pt})) AS x,
                ST_Y(ST_ClosestPoint(${in3857}, ${pt})) AS y
         FROM "${PIPE_LM_SCHEMA}"."swl_conn_ls" t
         WHERE ${geomCol} IS NOT NULL
           AND ST_DWithin(${in3857}, ${pt}, ${searchProj})
         ORDER BY ${in3857} <-> ${pt}
         LIMIT 1`
      )
    );
    const row = (res.rows ?? [])[0] as { x?: unknown; y?: unknown } | undefined;
    if (!row) return null;
    const cx = Number(row.x);
    const cy = Number(row.y);
    if (!Number.isFinite(cx) || !Number.isFinite(cy)) return null;

    const pipeDepth = await fetchNearestSwlPipeLmDepthM(cx, cy, 30 * searchProj / 3);
    if (pipeDepth != null) return pipeDepth;

    const samples = await fetchPipeDepthSamplesInEnv(
      `ST_Buffer(${pt}, ${searchProj})`,
      searchProj,
      SWL_DEPT_PS_TABLE
    );
    const sampleDepth = nearestSampleDepth(cx, cy, samples, 10 * searchProj / 3);
    if (sampleDepth != null) return sampleDepth;

    return getWtlLayerShapeDef('swl_conn_ls')?.defaultDisplayDepthM ?? 1.2;
  } catch {
    return null;
  }
}

function propNumber(props: Record<string, unknown>, keys: string[]): number | null {
  for (const key of Object.keys(props)) {
    if (!keys.some((k) => k.toLowerCase() === key.toLowerCase())) continue;
    const n = Number(props[key]);
    if (Number.isFinite(n) && n > 0) return n;
  }
  return null;
}

function lengthToMeters(n: number): number {
  return n > 10 ? n / 1000 : n;
}

/** 물받이 정의: 원형은 내경, 각형은 가로·세로 */
function spotBodyShape(props: Record<string, unknown>): {
  widthM?: number;
  lengthM?: number;
  circular?: boolean;
  diameterM?: number;
  angleDeg?: number;
} {
  const form = String(
    Object.entries(props).find(([k]) => k.toLowerCase() === 'for_cde')?.[1] ?? ''
  )
    .trim()
    .toUpperCase();
  const dip = propNumber(props, ['spt_dip']);
  const hol = propNumber(props, ['spt_hol']);
  const vel = propNumber(props, ['spt_vel']);
  const ang = propNumber(props, ['ang_dir']);
  const circular = form === 'FOR001' || (dip != null && hol == null && vel == null);
  // 물받이 형태는 직육면체로 유지. 크기는 각형물받이가로길이·세로길이
  if (hol != null || vel != null) {
    const w = Math.min(2, Math.max(0, lengthToMeters(hol ?? vel ?? 0)));
    const l = Math.min(2, Math.max(0, lengthToMeters(vel ?? hol ?? 0)));
    return { circular: false, widthM: w, lengthM: l, angleDeg: ang ?? undefined };
  }
  if (circular && dip != null) {
    const d = Math.min(2, Math.max(0, lengthToMeters(dip)));
    return { circular: false, widthM: d, lengthM: d, diameterM: d, angleDeg: ang ?? undefined };
  }
  return { circular: false, widthM: 0, lengthM: 0, angleDeg: ang ?? undefined };
}

/**
 * 토구 정의.
 * 각형은 가로가 폭, 세로가 개구 높이. 가로·세로가 둘 다 없을 때만 원형 내경을 쓴다.
 * 가로·세로·내경·토구표고가 없으면 0. 한쪽 값을 다른 쪽으로 채우지 않는다.
 * 토구표고는 개구 윗면이고, 바닥은 윗면에서 높이만큼 아래.
 */
function spewBodyShape(props: Record<string, unknown>): {
  widthM: number;
  lengthM: number;
  diameterM: number;
  depthM: number;
  circular: boolean;
  angleDeg?: number;
  topElevM?: number;
  bottomElevM?: number;
} {
  const holRaw = propNumber(props, ['spw_hol']);
  const velRaw = propNumber(props, ['spw_vel']);
  const dip = parseStdDipToMetersOrNull(propValue(props, ['spw_dip']));
  const hol = holRaw != null ? lengthToMeters(holRaw) : 0;
  const vel = velRaw != null ? lengthToMeters(velRaw) : 0;
  const angRaw = propValue(props, ['ang_dir']);
  const ang = angRaw == null || String(angRaw).trim() === '' ? NaN : Number(angRaw);
  const rectangular = hol > 0 || vel > 0;
  const widthM = rectangular ? hol : (dip ?? 0);
  const heightM = rectangular ? vel : (dip ?? 0);
  const hslRaw = propValue(props, ['spw_hsl']);
  const hsl = hslRaw == null || String(hslRaw).trim() === '' ? NaN : Number(hslRaw);
  const hasTop = Number.isFinite(hsl) && hsl > 0 && heightM > 0;
  return {
    widthM,
    // 평면 길이 자료가 없어 가로와 같은 폭으로 둔다. 가로가 없으면 0.
    lengthM: widthM,
    diameterM: widthM,
    depthM: heightM,
    circular: !rectangular && dip != null,
    angleDeg: Number.isFinite(ang) ? ang : undefined,
    ...(hasTop ? { topElevM: hsl, bottomElevM: hsl - heightM } : {}),
  };
}

/**
 * 우수받이·오수받이·배수설비(오수)와 선이 겹치는 하수연결관(우수/오수).
 * 시작점·끝점만이 아니라 연결관 선 전체와 겹치면 대상.
 * 수직관 끝은 하수관로 심도.
 */
async function fetchConnStartAtSpot(
  x3857: number,
  y3857: number,
  sbaCde: string,
  searchProj: number
): Promise<{ depthM: number } | null> {
  const exists = await tableExists(PIPE_LM_SCHEMA, 'swl_conn_ls');
  const meta = exists ? await getGeomMeta(PIPE_LM_SCHEMA, 'swl_conn_ls') : null;
  if (!meta) return null;
  const sbaCol = await resolveLayerColumnName('swl_conn_ls', ['sba_cde', 'SBA_CDE']);
  const geomCol = `"${meta.geomCol.replace(/"/g, '""')}"`;
  const geom = geomStamped(geomCol, meta.srid);
  const in3857 = `ST_Transform(${geom}, 3857)`;
  const pt = `ST_SetSRID(ST_MakePoint(${x3857}, ${y3857}), 3857)`;
  const endPt = `ST_EndPoint(ST_GeometryN(${in3857}, ST_NumGeometries(${in3857})))`;
  const sbaFilter = sbaCol
    ? `AND upper(trim(${quoteIdent(sbaCol)}::text)) = '${sbaCde.replace(/'/g, "''")}'`
    : '';
  try {
    const res = await db.execute(
      sql.raw(
        `SELECT ST_X(${endPt}) AS ex, ST_Y(${endPt}) AS ey
         FROM "${PIPE_LM_SCHEMA}"."swl_conn_ls" t
         WHERE ${geomCol} IS NOT NULL
           ${sbaFilter}
           AND ST_DWithin(${in3857}, ${pt}, ${searchProj})
         ORDER BY ${in3857} <-> ${pt}
         LIMIT 1`
      )
    );
    const row = (res.rows ?? [])[0] as { ex?: unknown; ey?: unknown } | undefined;
    if (!row) return null;
    const ex = Number(row.ex);
    const ey = Number(row.ey);
    const atEnd =
      Number.isFinite(ex) && Number.isFinite(ey)
        ? await fetchNearestSwlPipeLmDepthM(ex, ey, 30 * searchProj)
        : null;
    if (atEnd != null) return { depthM: atEnd };
    const samples = await fetchPipeDepthSamplesInEnv(
      `ST_Buffer(${pt}, ${30 * searchProj})`,
      10 * searchProj,
      SWL_DEPT_PS_TABLE
    );
    const sampleDepth = nearestSampleDepth(
      Number.isFinite(ex) ? ex : x3857,
      Number.isFinite(ey) ? ey : y3857,
      samples,
      10 * searchProj
    );
    return {
      depthM:
        sampleDepth ??
        getWtlLayerShapeDef('swl_conn_ls')?.defaultDisplayDepthM ??
        1.2,
    };
  } catch {
    return null;
  }
}

function nearestTopAtGradeDist2(
  x: number,
  y: number,
  points: TopAtGradePoint[],
  maxDist2: number
): number | null {
  let best: number | null = null;
  for (const p of points) {
    const d2 = (p.x - x) ** 2 + (p.y - y) ** 2;
    if (d2 > maxDist2) continue;
    if (best == null || d2 < best) best = d2;
  }
  return best;
}

/**
 * 하수연결관 심도 — 근처 swl_pipe_lm의 심도점·beg/end.
 * 오수관 접합 높이 맞춤용.
 */
/**
 * 지점에 맞닿은 하수관거가 화면에 그려지는 깊이. 맞닿은 관이 없으면 null.
 * pipes 는 getSwlPipesInExtent 결과라 관거 도형과 같은 깊이를 쓴다.
 */
function touchingPipeDepthM(
  x: number,
  y: number,
  pipes: WtlPipeInExtent[],
  maxDist: number
): number | null {
  let best = maxDist * maxDist;
  let depth: number | null = null;
  for (const pipe of pipes) {
    const coords = pipe.coords3857;
    for (let i = 1; i < coords.length; i++) {
      const [ax, ay] = coords[i - 1]!;
      const [bx, by] = coords[i]!;
      const dx = bx - ax;
      const dy = by - ay;
      const len2 = dx * dx + dy * dy;
      const t = len2 > 0 ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / len2)) : 0;
      const d2 = (x - ax - dx * t) ** 2 + (y - ay - dy * t) ** 2;
      if (d2 > best) continue;
      const a = pipe.depthsM?.[i - 1] ?? pipe.depthM;
      const b = pipe.depthsM?.[i] ?? pipe.depthM;
      best = d2;
      depth = a * (1 - t) + b * t;
    }
  }
  return depth;
}

/** 맞닿음으로 보는 거리(m) */
const PIPE_TOUCH_TOL_M = 0.1;
/** 변류시설이 상수관로와 겹친다고 보는 거리(m). 계량기와 같다. */
const VALVE_PIPE_OVERLAP_M = 1;
/** 변류시설 높이를 겹친 관경보다 크게 두는 여유(m) */
const VALVE_OVER_PIPE_M = 0.05;

/**
 * 지점 1m 안의 상수관로. 중심 깊이와 관경. 없으면 null.
 */
function overlappingWaterPipe(
  x: number,
  y: number,
  pipes: WtlPipeInExtent[],
  maxDist: number
): { depthM: number; diameterM: number } | null {
  let best = maxDist * maxDist;
  let hit: { depthM: number; diameterM: number } | null = null;
  for (const pipe of pipes) {
    const coords = pipe.coords3857;
    for (let i = 1; i < coords.length; i++) {
      const [ax, ay] = coords[i - 1]!;
      const [bx, by] = coords[i]!;
      const dx = bx - ax;
      const dy = by - ay;
      const len2 = dx * dx + dy * dy;
      const t = len2 > 0 ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / len2)) : 0;
      const d2 = (x - ax - dx * t) ** 2 + (y - ay - dy * t) ** 2;
      if (d2 > best) continue;
      const a = pipe.depthsM?.[i - 1] ?? pipe.depthM;
      const b = pipe.depthsM?.[i] ?? pipe.depthM;
      const diameterM =
        Number.isFinite(pipe.diameterM) && pipe.diameterM > 0 ? pipe.diameterM : 0.1;
      best = d2;
      hit = { depthM: a * (1 - t) + b * t, diameterM };
    }
  }
  return hit;
}

async function fetchNearestSwlPipeLmDepthM(
  x3857: number,
  y3857: number,
  searchProj: number,
  sbaCodes?: string[]
): Promise<number | null> {
  if (!Number.isFinite(x3857) || !Number.isFinite(y3857) || searchProj <= 0) {
    return null;
  }
  const exists = await tableExists(PIPE_LM_SCHEMA, SWL_PIPE_LM_TABLE);
  const meta = exists ? await getGeomMeta(PIPE_LM_SCHEMA, SWL_PIPE_LM_TABLE) : null;
  if (!meta) return null;

  const begCol = await resolveLayerColumnName(SWL_PIPE_LM_TABLE, ['beg_dep', 'BEG_DEP']);
  const endCol = await resolveLayerColumnName(SWL_PIPE_LM_TABLE, ['end_dep', 'END_DEP']);
  const highCol = await resolveLayerColumnName(SWL_PIPE_LM_TABLE, ['hgh_dep', 'HGH_DEP']);
  const lowCol = await resolveLayerColumnName(SWL_PIPE_LM_TABLE, ['low_dep', 'LOW_DEP']);
  // 심도점 서브쿼리에도 같은 이름의 도형 열이 있어 별칭으로 구분한다.
  const geomCol = `p."${meta.geomCol.replace(/"/g, '""')}"`;
  const geom = geomStamped(geomCol, meta.srid);
  const from = `"${PIPE_LM_SCHEMA}"."${SWL_PIPE_LM_TABLE.replace(/"/g, '""')}" p`;
  const in3857 = `ST_Transform(${geom}, 3857)`;
  const pt = `ST_SetSRID(ST_MakePoint(${x3857}, ${y3857}), 3857)`;

  let sbaFilter = '';
  if (sbaCodes?.length) {
    const sbaCol = await resolveLayerColumnName(SWL_PIPE_LM_TABLE, ['sba_cde', 'SBA_CDE']);
    if (!sbaCol) return null;
    const list = sbaCodes.map((c) => `'${c.replace(/'/g, "''")}'`).join(',');
    sbaFilter = `AND upper(trim(${quoteIdent(sbaCol)}::text)) IN (${list})`;
  }

  const psExists = await tableExists(PIPE_PS_SCHEMA, SWL_DEPT_PS_TABLE);
  const psMeta = psExists ? await getGeomMeta(PIPE_PS_SCHEMA, SWL_DEPT_PS_TABLE) : null;
  let nearestPipDepSql = 'NULL::double precision AS nearest_pip_dep';
  if (psMeta) {
    const psGeomCol = `d."${psMeta.geomCol.replace(/"/g, '""')}"`;
    const psGeom = geomStamped(psGeomCol, psMeta.srid);
    const psFrom = `"${PIPE_PS_SCHEMA}"."${SWL_DEPT_PS_TABLE.replace(/"/g, '""')}"`;
    const psIn3857 = `ST_Transform(${psGeom}, 3857)`;
    nearestPipDepSql = `(
         SELECT d.pip_dep::double precision
         FROM ${psFrom} d
         WHERE ${psGeomCol} IS NOT NULL
           AND d.pip_dep IS NOT NULL
           AND ST_DWithin(${psIn3857}, ST_ClosestPoint(${in3857}, ${pt}), ${searchProj})
         ORDER BY ${psIn3857} <-> ST_ClosestPoint(${in3857}, ${pt})
         LIMIT 1
       ) AS nearest_pip_dep`;
  }

  try {
    const res = await db.execute(
      sql.raw(
        `SELECT
           ${highCol ? `${quoteIdent(highCol)} AS hgh_dep` : `NULL::double precision AS hgh_dep`},
           ${lowCol ? `${quoteIdent(lowCol)} AS low_dep` : `NULL::double precision AS low_dep`},
           ${begCol ? `${quoteIdent(begCol)} AS beg_dep` : `NULL::double precision AS beg_dep`},
           ${endCol ? `${quoteIdent(endCol)} AS end_dep` : `NULL::double precision AS end_dep`},
           ${nearestPipDepSql}
         FROM ${from} t
         WHERE ${geomCol} IS NOT NULL
           ${sbaFilter}
           AND ST_DWithin(${in3857}, ${pt}, ${searchProj})
         ORDER BY ${in3857} <-> ${pt}
         LIMIT 1`
      )
    );
    const row = (res.rows ?? [])[0] as
      | {
          nearest_pip_dep?: unknown;
          low_dep?: unknown;
          hgh_dep?: unknown;
          beg_dep?: unknown;
          end_dep?: unknown;
        }
      | undefined;
    if (!row) return null;
    const nearest = parseDepthMeters(row.nearest_pip_dep);
    if (nearest != null) return nearest;
    const low = parseDepthMeters(row.low_dep);
    const high = parseDepthMeters(row.hgh_dep);
    if (low != null) return high != null ? (low + high) / 2 : low;
    const beg = parseDepthMeters(row.beg_dep);
    const end = parseDepthMeters(row.end_dep);
    if (beg != null) return end != null ? (beg + end) / 2 : beg;
    return null;
  } catch {
    return null;
  }
}

function nearestSampleDepth(
  x: number,
  y: number,
  samples: PipeDepthSample[],
  searchProj: number
): number | null {
  if (!samples.length || searchProj <= 0) return null;
  const r2 = searchProj * searchProj;
  let bestD = Infinity;
  let best: number | null = null;
  for (const s of samples) {
    const d2 = (s.x - x) ** 2 + (s.y - y) ** 2;
    if (d2 <= r2 && d2 < bestD) {
      bestD = d2;
      best = s.depthM;
    }
  }
  return best;
}

/** 꼭짓점 중 하나라도 검색 범위 안의 심도점을 쓰면 true */
function depthSampleAppliedToCoords(
  coords: [number, number][],
  samples: PipeDepthSample[],
  searchProj: number
): boolean {
  return coords.some(([x, y]) => nearestSampleDepth(x, y, samples, searchProj) != null);
}

/** 꼭짓점 심도점 또는 관 근처 심도점이 대체값으로 쓰였는지 */
function lineDepthPointApplied(
  coords: [number, number][],
  samples: PipeDepthSample[],
  searchProj: number,
  nearestPipDep: unknown
): boolean {
  if (depthSampleAppliedToCoords(coords, samples, searchProj)) return true;
  const anyVertexWithoutSample = coords.some(
    ([x, y]) => nearestSampleDepth(x, y, samples, searchProj) == null
  );
  return anyVertexWithoutSample && parseDepthMeters(nearestPipDep) != null;
}

/** 레거시 깊이 대체값으로 실제 선택된 속성 */
function legacyDepthSourceFields(row: {
  nearest_pip_dep?: unknown;
  low_dep?: unknown;
  hgh_dep?: unknown;
  beg_dep?: unknown;
  end_dep?: unknown;
  std_dep?: unknown;
  dep_avg?: unknown;
  lay_dep?: unknown;
}): string[] {
  if (parseDepthMeters(row.nearest_pip_dep) != null) return ['depthPoint'];
  if (parseDepthMeters(row.low_dep) != null) {
    return parseDepthMeters(row.hgh_dep) != null ? ['low_dep', 'hgh_dep'] : ['low_dep'];
  }
  if (parseDepthMeters(row.beg_dep) != null) {
    return parseDepthMeters(row.end_dep) != null ? ['beg_dep', 'end_dep'] : ['beg_dep'];
  }
  if (parseDepthMeters(row.end_dep) != null) return ['end_dep'];
  if (parseDepthMeters(row.std_dep) != null) return ['std_dep'];
  if (parseDepthMeters(row.dep_avg) != null) return ['dep_avg'];
  if (parseDepthMeters(row.lay_dep) != null) return ['lay_dep'];
  return [];
}

function coverSizeFields(props: Record<string, unknown> | undefined): string[] {
  const out: string[] = [];
  const dip = Number(propValue(props, ['std_dip']));
  if (Number.isFinite(dip) && dip > 0) out.push('std_dip');
  const vel = Number(propValue(props, ['std_vel']));
  if ((!Number.isFinite(dip) || dip <= 0) && Number.isFinite(vel) && vel > 0) {
    out.push('std_vel');
  }
  return out;
}

function withCoverUsedFields(
  props: Record<string, unknown>,
  fields: string[]
): Record<string, unknown> {
  return { ...props, coverUsedFields: [...new Set(fields)] };
}

function withDepthPointApplied(
  props: Record<string, unknown> | undefined,
  applied: boolean
): Record<string, unknown> {
  return { ...(props ?? {}), depthPointApplied: applied };
}

/**
 * 꼭짓점마다 10m(투영) 안 최근접 심도점. 없으면 fallback.
 * 인접 꼭짓점 심도 급변은 완화해 3D·종단에서 관이 뚝 끊겨 보이지 않게 한다.
 */
function depthsAlongCoords(
  coords: [number, number][],
  samples: PipeDepthSample[],
  searchProj: number,
  fallback: number
): number[] {
  if (!coords.length) return [];
  const r2 = searchProj * searchProj;
  const raw = !samples.length
    ? coords.map(() => fallback)
    : coords.map(([x, y]) => {
        let bestD = Infinity;
        let bestDep = fallback;
        for (const s of samples) {
          const dx = s.x - x;
          const dy = s.y - y;
          const d2 = dx * dx + dy * dy;
          if (d2 <= r2 && d2 < bestD) {
            bestD = d2;
            bestDep = s.depthM;
          }
        }
        return bestDep;
      });
  if (raw.length < 3) return raw;

  const dist: number[] = [0];
  for (let i = 1; i < coords.length; i++) {
    const [x0, y0] = coords[i - 1]!;
    const [x1, y1] = coords[i]!;
    dist.push(dist[i - 1]! + Math.hypot(x1 - x0, y1 - y0));
  }
  // m 심도 / m 수평 + 절대 여유 — 최근접 pip_dep 전환 시 급강하 완화
  const MAX_GRAD = 0.08;
  const FLOOR = 0.08;
  const out = raw.slice();
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 1; i < out.length; i++) {
      const seg = Math.max(0.05, dist[i]! - dist[i - 1]!);
      const maxDelta = MAX_GRAD * seg + FLOOR;
      const d = out[i]! - out[i - 1]!;
      if (Math.abs(d) > maxDelta) {
        out[i] = out[i - 1]! + Math.sign(d) * maxDelta;
      }
    }
    for (let i = out.length - 2; i >= 0; i--) {
      const seg = Math.max(0.05, dist[i + 1]! - dist[i]!);
      const maxDelta = MAX_GRAD * seg + FLOOR;
      const d = out[i]! - out[i + 1]!;
      if (Math.abs(d) > maxDelta) {
        out[i] = out[i + 1]! + Math.sign(d) * maxDelta;
      }
    }
  }
  return out;
}

/**
 * LineString/MultiLineString → 단일 좌표열.
 * Multi는 이어붙이지 않고 최장 파트만(하위 호환). 관로는 parts API 사용.
 */
function parseLineCoords3857(geojson: string): [number, number][] {
  const parts = parseLineCoordsParts3857(geojson);
  if (!parts.length) return [];
  let best = parts[0]!;
  for (let i = 1; i < parts.length; i++) {
    if (parts[i]!.length > best.length) best = parts[i]!;
  }
  return best;
}

/**
 * 정사각 범위(중심·절반 m, EPSG:3857)와 교차하는 상수관로(wtl_pipe_lm).
 * 심도: CrossSectionController 폴백 + 꼭짓점별 최근접 pip_dep(10m).
 */
export async function getWtlPipesInExtent(params: {
  x?: number;
  y?: number;
  srid?: number;
  radiusM?: number;
  /**
   * 단면도 등 — 정사각 envelope 대신 폴리곤으로 클립.
   * EPSG:3857 링(닫힘 권장). 유효하면 radius 정사각 대신 사용.
   */
  polygon3857?: [number, number][] | number[][];
  blendDigitalMap?: boolean;
}): Promise<{ success: boolean; pipes: WtlPipeInExtent[]; error?: string }> {
  const x = Number(params?.x);
  const y = Number(params?.y);
  const inputSrid = Number(params?.srid) > 0 ? Number(params.srid) : 3857;
  const radiusM = Math.max(1, Math.min(2000, Number(params?.radiusM) || 10));

  const polyRaw = Array.isArray(params?.polygon3857) ? params.polygon3857 : null;
  const polyPts: [number, number][] = [];
  if (polyRaw) {
    for (const p of polyRaw) {
      if (!Array.isArray(p) || p.length < 2) continue;
      const px = Number(p[0]);
      const py = Number(p[1]);
      if (!Number.isFinite(px) || !Number.isFinite(py)) continue;
      polyPts.push([px, py]);
    }
  }
  const usePolygon = polyPts.length >= 3;

  if (!usePolygon && (!Number.isFinite(x) || !Number.isFinite(y))) {
    return { success: false, pipes: [], error: '중심 좌표가 올바르지 않습니다' };
  }

  const lmExists = await tableExists(PIPE_LM_SCHEMA, PIPE_LM_TABLE);
  const lmMeta = lmExists ? await getGeomMeta(PIPE_LM_SCHEMA, PIPE_LM_TABLE) : null;
  if (!lmMeta) {
    return { success: false, pipes: [], error: '상수관로(wtl_pipe_lm) 데이터가 없습니다' };
  }

  const cyForLat = usePolygon
    ? polyPts.reduce((s, p) => s + p[1], 0) / polyPts.length
    : y;
  let meterToProj = 1;
  if (inputSrid === 3857) {
    const latRad = 2 * Math.atan(Math.exp(cyForLat / 6378137)) - Math.PI / 2;
    const cosLat = Math.cos(latRad);
    if (Number.isFinite(cosLat) && cosLat >= 0.2) meterToProj = 1 / cosLat;
  }
  /** 횡단면도 DWithin 10m 와 동일 (3857 보정) */
  const depSearchProj = 10 * meterToProj;

  const lmGeomCol = `"${lmMeta.geomCol.replace(/"/g, '""')}"`;
  const lmGeom = geomStamped(lmGeomCol, lmMeta.srid);
  const lmFrom = `"${PIPE_LM_SCHEMA.replace(/"/g, '""')}"."${PIPE_LM_TABLE.replace(/"/g, '""')}"`;

  const begCol = await resolveLayerColumnName(PIPE_LM_TABLE, ['beg_dep', 'BEG_DEP']);
  const endCol = await resolveLayerColumnName(PIPE_LM_TABLE, ['end_dep', 'END_DEP']);
  const stdDepCol = await resolveLayerColumnName(PIPE_LM_TABLE, ['std_dep', 'STD_DEP']);
  const depAvgCol = await resolveLayerColumnName(PIPE_LM_TABLE, ['dep_avg', 'DEP_AVG']);
  const layCol = await resolveLayerColumnName(PIPE_LM_TABLE, ['lay_dep', 'LAY_DEP']);

  let env3857: string;
  if (usePolygon) {
    const ring = [...polyPts];
    const first = ring[0]!;
    const last = ring[ring.length - 1]!;
    if (first[0] !== last[0] || first[1] !== last[1]) {
      ring.push([first[0], first[1]]);
    }
    const wkt = `POLYGON((${ring.map(([px, py]) => `${px} ${py}`).join(',')}))`;
    env3857 = `ST_MakeValid(ST_GeomFromText('${wkt}', 3857))`;
  } else {
    const half = radiusM * meterToProj;
    const minx = x - half;
    const maxx = x + half;
    const miny = y - half;
    const maxy = y + half;
    env3857 = `ST_MakeEnvelope(${minx}, ${miny}, ${maxx}, ${maxy}, 3857)`;
  }
  const lmIn3857 = `ST_Transform(${lmGeom}, 3857)`;

  const psExists = await tableExists(PIPE_PS_SCHEMA, PIPE_PS_TABLE);
  const psMeta = psExists ? await getGeomMeta(PIPE_PS_SCHEMA, PIPE_PS_TABLE) : null;

  let nearestPipDepSql = 'NULL::double precision AS nearest_pip_dep';
  if (psMeta) {
    const psGeomCol = `"${psMeta.geomCol.replace(/"/g, '""')}"`;
    const psGeom = geomStamped(psGeomCol, psMeta.srid);
    const psFrom = `"${PIPE_PS_SCHEMA.replace(/"/g, '""')}"."${PIPE_PS_TABLE.replace(/"/g, '""')}"`;
    const psIn3857 = `ST_Transform(${psGeom}, 3857)`;
    // 관 클립 라인에 가장 가까운 심도점 1건 (선 bbox 전체 AVG 금지 — 횡단면도와 동일)
    nearestPipDepSql = `(
         SELECT d.pip_dep::double precision
         FROM ${psFrom} d
         WHERE ${psGeomCol} IS NOT NULL
           AND d.pip_dep IS NOT NULL
           AND ST_DWithin(${psIn3857}, h.clip, ${depSearchProj})
         ORDER BY ${psIn3857} <-> h.clip
         LIMIT 1
       ) AS nearest_pip_dep`;
  }

  const hitExtra = [
    begCol ? `${quoteIdent(begCol)} AS beg_dep` : `NULL::double precision AS beg_dep`,
    endCol ? `${quoteIdent(endCol)} AS end_dep` : `NULL::double precision AS end_dep`,
    stdDepCol ? `${quoteIdent(stdDepCol)} AS std_dep` : `NULL::double precision AS std_dep`,
    depAvgCol ? `${quoteIdent(depAvgCol)} AS dep_avg` : `NULL::double precision AS dep_avg`,
    layCol ? `${quoteIdent(layCol)} AS lay_dep` : `NULL::double precision AS lay_dep`,
  ];
  const lmGeomName = lmMeta.geomCol.replace(/"/g, '');

  try {
    const res = await db.execute(
      sql.raw(
        `WITH hits AS (
           SELECT
             t.ogc_fid,
             t.pip_lbl,
             t.saa_cde,
             t.std_dip,
             t.hgh_dep,
             t.low_dep,
             ${hitExtra.join(',\n             ')},
             ${propsJsonSql('t', lmGeomName)},
             ST_CollectionExtract(
               ST_MakeValid(ST_Intersection(${lmIn3857}, ${env3857})),
               2
             ) AS clip
           FROM ${lmFrom} t
           WHERE ${lmGeomCol} IS NOT NULL
             AND ST_Intersects(${lmIn3857}, ${env3857})
           LIMIT 300
         )
         SELECT
           h.ogc_fid,
           h.pip_lbl,
           h.saa_cde,
           h.std_dip,
           h.hgh_dep,
           h.low_dep,
           h.beg_dep,
           h.end_dep,
           h.std_dep,
           h.dep_avg,
           h.lay_dep,
           h.props,
           ST_AsGeoJSON(h.clip) AS geojson,
           ${nearestPipDepSql}
         FROM hits h
         WHERE h.clip IS NOT NULL AND NOT ST_IsEmpty(h.clip)`
      )
    );

    const depthSamples = await fetchPipeDepthSamplesInEnv(env3857, depSearchProj);

    const pipes: WtlPipeInExtent[] = [];
    const midPoints: [number, number][] = [];
    for (const raw of res.rows ?? []) {
      const row = raw as {
        ogc_fid?: unknown;
        pip_lbl?: unknown;
        saa_cde?: unknown;
        std_dip?: unknown;
        hgh_dep?: unknown;
        low_dep?: unknown;
        beg_dep?: unknown;
        end_dep?: unknown;
        std_dep?: unknown;
        dep_avg?: unknown;
        lay_dep?: unknown;
        nearest_pip_dep?: unknown;
        props?: unknown;
        geojson?: string;
      };
      // ST_Intersection MultiLineString — 파트별 관으로 분리(이어붙이면 중간이 끊기거나 가짜 연결)
      const parts = parseLineCoordsParts3857(String(row.geojson ?? ''));
      if (!parts.length) continue;

      const depthM = resolveLegacyPipeDepthM(row, 1.2);
      const labelRaw = row.pip_lbl != null ? String(row.pip_lbl).trim() : '';
      const saaCde =
        row.saa_cde != null ? String(row.saa_cde).trim().toUpperCase() : '';
      const props = parseRowProps(row.props);
      const ogcFid = ogcFidFromRow(row, props);
      const diameterM = resolvePipeDiameterM(row, props, 0.1);
      const color = readWtlPipeLmStrokeColor(saaCde || null);

      for (let pi = 0; pi < parts.length; pi++) {
        const coords = parts[pi]!;
        if (coords.length < 2) continue;
        const depthsM = depthsAlongCoords(
          coords,
          depthSamples,
          depSearchProj,
          depthM
        );
        const mid = coords[Math.floor(coords.length / 2)]!;
        midPoints.push(mid);
        pipes.push({
          id:
            parts.length > 1
              ? `pipe-${pipes.length}#${pi}`
              : `pipe-${pipes.length}`,
          label: labelRaw || undefined,
          saaCde: saaCde || undefined,
          color,
          coords3857: coords,
          diameterM,
          depthM,
          depthsM,
          depthPointApplied: lineDepthPointApplied(
            coords,
            depthSamples,
            depSearchProj,
            row.nearest_pip_dep
          ),
          props: withCoverUsedFields(
            withDepthPointApplied(
              props,
              lineDepthPointApplied(
                coords,
                depthSamples,
                depSearchProj,
                row.nearest_pip_dep
              )
            ),
            [
              ...(depthSampleAppliedToCoords(coords, depthSamples, depSearchProj)
                ? ['depthPoint']
                : []),
              ...(coords.some(
                ([x, y]) => nearestSampleDepth(x, y, depthSamples, depSearchProj) == null
              )
                ? legacyDepthSourceFields(row)
                : []),
              ...coverSizeFields(props),
            ]
          ),
          fieldsTable: PIPE_LM_TABLE,
          ogcFid,
        });
      }
    }

    // 지표: 관 중점 등고 상·하 보간 (지도 고도 측정과 동일)
    try {
      const surfaces = await fetchSurfaceElevIdwAtPoints3857(midPoints);
      for (let i = 0; i < pipes.length; i++) {
        const elev = surfaces[i];
        if (elev != null) pipes[i].surfaceElevM = elev;
      }
    } catch {
      /* 지표 실패 시 depth만으로 배치(Y=0 기준) */
    }

    connectPipeEndpointDepths(pipes);
    if (params?.blendDigitalMap) await blendPipeSurfaceElevations(pipes);
    return { success: true, pipes };
  } catch (e) {
    return {
      success: false,
      pipes: [],
      error: e instanceof Error ? e.message : '상수관로 조회 오류',
    };
  }
}

/**
 * 정사각·폴리곤 범위와 교차하는 하수관거(swl_pipe_lm).
 * 심도: 최근접 swl_dept_ps.pip_dep + beg/end 폴백. 관종은 sba_cde → saaCde.
 */
export async function getSwlPipesInExtent(params: {
  x?: number;
  y?: number;
  srid?: number;
  radiusM?: number;
  polygon3857?: [number, number][] | number[][];
  blendDigitalMap?: boolean;
}): Promise<{ success: boolean; pipes: WtlPipeInExtent[]; error?: string }> {
  const x = Number(params?.x);
  const y = Number(params?.y);
  const inputSrid = Number(params?.srid) > 0 ? Number(params.srid) : 3857;
  const radiusM = Math.max(1, Math.min(2000, Number(params?.radiusM) || 10));

  const polyRaw = Array.isArray(params?.polygon3857) ? params.polygon3857 : null;
  const polyPts: [number, number][] = [];
  if (polyRaw) {
    for (const p of polyRaw) {
      if (!Array.isArray(p) || p.length < 2) continue;
      const px = Number(p[0]);
      const py = Number(p[1]);
      if (!Number.isFinite(px) || !Number.isFinite(py)) continue;
      polyPts.push([px, py]);
    }
  }
  const usePolygon = polyPts.length >= 3;

  if (!usePolygon && (!Number.isFinite(x) || !Number.isFinite(y))) {
    return { success: false, pipes: [], error: '중심 좌표가 올바르지 않습니다' };
  }

  const lmExists = await tableExists(PIPE_LM_SCHEMA, SWL_PIPE_LM_TABLE);
  const lmMeta = lmExists ? await getGeomMeta(PIPE_LM_SCHEMA, SWL_PIPE_LM_TABLE) : null;
  if (!lmMeta) {
    return { success: false, pipes: [], error: '하수관거(swl_pipe_lm) 데이터가 없습니다' };
  }

  const cyForLat = usePolygon
    ? polyPts.reduce((s, p) => s + p[1], 0) / polyPts.length
    : y;
  let meterToProj = 1;
  if (inputSrid === 3857) {
    const latRad = 2 * Math.atan(Math.exp(cyForLat / 6378137)) - Math.PI / 2;
    const cosLat = Math.cos(latRad);
    if (Number.isFinite(cosLat) && cosLat >= 0.2) meterToProj = 1 / cosLat;
  }
  const depSearchProj = 10 * meterToProj;

  const lmGeomCol = `"${lmMeta.geomCol.replace(/"/g, '""')}"`;
  const lmGeom = geomStamped(lmGeomCol, lmMeta.srid);
  const lmFrom = `"${PIPE_LM_SCHEMA.replace(/"/g, '""')}"."${SWL_PIPE_LM_TABLE.replace(/"/g, '""')}"`;

  const begCol = await resolveLayerColumnName(SWL_PIPE_LM_TABLE, ['beg_dep', 'BEG_DEP']);
  const endCol = await resolveLayerColumnName(SWL_PIPE_LM_TABLE, ['end_dep', 'END_DEP']);
  const stdDepCol = await resolveLayerColumnName(SWL_PIPE_LM_TABLE, ['std_dep', 'STD_DEP']);
  const depAvgCol = await resolveLayerColumnName(SWL_PIPE_LM_TABLE, ['dep_avg', 'DEP_AVG']);
  const layCol = await resolveLayerColumnName(SWL_PIPE_LM_TABLE, ['lay_dep', 'LAY_DEP']);
  const sbaCol = await resolveLayerColumnName(SWL_PIPE_LM_TABLE, ['sba_cde', 'SBA_CDE']);
  const lblCol = await resolveLayerColumnName(SWL_PIPE_LM_TABLE, ['pip_lbl', 'PIP_LBL']);
  const dipCol = await resolveLayerColumnName(SWL_PIPE_LM_TABLE, ['std_dip', 'STD_DIP']);
  const highCol = await resolveLayerColumnName(SWL_PIPE_LM_TABLE, ['hgh_dep', 'HGH_DEP']);
  const lowCol = await resolveLayerColumnName(SWL_PIPE_LM_TABLE, ['low_dep', 'LOW_DEP']);

  let env3857: string;
  if (usePolygon) {
    const ring = [...polyPts];
    const first = ring[0]!;
    const last = ring[ring.length - 1]!;
    if (first[0] !== last[0] || first[1] !== last[1]) {
      ring.push([first[0], first[1]]);
    }
    const wkt = `POLYGON((${ring.map(([px, py]) => `${px} ${py}`).join(',')}))`;
    env3857 = `ST_MakeValid(ST_GeomFromText('${wkt}', 3857))`;
  } else {
    const half = radiusM * meterToProj;
    env3857 = `ST_MakeEnvelope(${x - half}, ${y - half}, ${x + half}, ${y + half}, 3857)`;
  }
  const lmIn3857 = `ST_Transform(${lmGeom}, 3857)`;

  const psExists = await tableExists(PIPE_PS_SCHEMA, SWL_DEPT_PS_TABLE);
  const psMeta = psExists ? await getGeomMeta(PIPE_PS_SCHEMA, SWL_DEPT_PS_TABLE) : null;

  let nearestPipDepSql = 'NULL::double precision AS nearest_pip_dep';
  if (psMeta) {
    const psGeomCol = `"${psMeta.geomCol.replace(/"/g, '""')}"`;
    const psGeom = geomStamped(psGeomCol, psMeta.srid);
    const psFrom = `"${PIPE_PS_SCHEMA.replace(/"/g, '""')}"."${SWL_DEPT_PS_TABLE.replace(/"/g, '""')}"`;
    const psIn3857 = `ST_Transform(${psGeom}, 3857)`;
    nearestPipDepSql = `(
         SELECT d.pip_dep::double precision
         FROM ${psFrom} d
         WHERE ${psGeomCol} IS NOT NULL
           AND d.pip_dep IS NOT NULL
           AND ST_DWithin(${psIn3857}, h.clip, ${depSearchProj})
         ORDER BY ${psIn3857} <-> h.clip
         LIMIT 1
       ) AS nearest_pip_dep`;
  }

  const sbkCol = await resolveLayerColumnName(SWL_PIPE_LM_TABLE, ['sbk_hsl', 'SBK_HSL', 'sbk_alt', 'SBK_ALT']);
  const sblCol = await resolveLayerColumnName(SWL_PIPE_LM_TABLE, ['sbl_hsl', 'SBL_HSL', 'sbl_alt', 'SBL_ALT']);

  const hitExtra = [
    begCol ? `${quoteIdent(begCol)} AS beg_dep` : `NULL::double precision AS beg_dep`,
    endCol ? `${quoteIdent(endCol)} AS end_dep` : `NULL::double precision AS end_dep`,
    stdDepCol ? `${quoteIdent(stdDepCol)} AS std_dep` : `NULL::double precision AS std_dep`,
    depAvgCol ? `${quoteIdent(depAvgCol)} AS dep_avg` : `NULL::double precision AS dep_avg`,
    layCol ? `${quoteIdent(layCol)} AS lay_dep` : `NULL::double precision AS lay_dep`,
    sbkCol ? `${quoteIdent(sbkCol)}::double precision AS sbk_hsl` : `NULL::double precision AS sbk_hsl`,
    sblCol ? `${quoteIdent(sblCol)}::double precision AS sbl_hsl` : `NULL::double precision AS sbl_hsl`,
  ];
  const lmGeomName = lmMeta.geomCol.replace(/"/g, '');

  try {
    const res = await db.execute(
      sql.raw(
        `WITH hits AS (
           SELECT
             t.ogc_fid,
             ${lblCol ? `${quoteIdent(lblCol)} AS pip_lbl` : `NULL::text AS pip_lbl`},
             ${sbaCol ? `${quoteIdent(sbaCol)} AS sba_cde` : `NULL::text AS sba_cde`},
             ${dipCol ? `${quoteIdent(dipCol)}::text AS std_dip` : `NULL::text AS std_dip`},
             ${highCol ? `${quoteIdent(highCol)} AS hgh_dep` : `NULL::double precision AS hgh_dep`},
             ${lowCol ? `${quoteIdent(lowCol)} AS low_dep` : `NULL::double precision AS low_dep`},
             ${hitExtra.join(',\n             ')},
             ${propsJsonSql('t', lmGeomName)},
             ST_AsGeoJSON(${lmIn3857}) AS full_geojson,
             ST_X(ST_StartPoint(ST_GeometryN(${lmIn3857}, 1))) AS start_x,
             ST_Y(ST_StartPoint(ST_GeometryN(${lmIn3857}, 1))) AS start_y,
             ST_X(ST_EndPoint(ST_GeometryN(${lmIn3857}, ST_NumGeometries(${lmIn3857})))) AS end_x,
             ST_Y(ST_EndPoint(ST_GeometryN(${lmIn3857}, ST_NumGeometries(${lmIn3857})))) AS end_y,
             ST_CollectionExtract(
               ST_MakeValid(ST_Intersection(${lmIn3857}, ${env3857})),
               2
             ) AS clip
           FROM ${lmFrom} t
           WHERE ${lmGeomCol} IS NOT NULL
             AND ST_Intersects(${lmIn3857}, ${env3857})
           LIMIT 300
         )
         SELECT
           h.ogc_fid,
           h.pip_lbl,
           h.sba_cde,
           h.std_dip,
           h.hgh_dep,
           h.low_dep,
           h.beg_dep,
           h.end_dep,
           h.std_dep,
           h.dep_avg,
           h.lay_dep,
           h.sbk_hsl,
           h.sbl_hsl,
           h.props,
           h.full_geojson,
           h.start_x,
           h.start_y,
           h.end_x,
           h.end_y,
           ST_AsGeoJSON(h.clip) AS geojson,
           ${nearestPipDepSql}
         FROM hits h
         WHERE h.clip IS NOT NULL AND NOT ST_IsEmpty(h.clip)`
      )
    );

    const depthSamples = await fetchPipeDepthSamplesInEnv(
      env3857,
      depSearchProj,
      SWL_DEPT_PS_TABLE
    );

    type SwlRow = {
      ogc_fid?: unknown;
      pip_lbl?: unknown;
      sba_cde?: unknown;
      std_dip?: unknown;
      hgh_dep?: unknown;
      low_dep?: unknown;
      beg_dep?: unknown;
      end_dep?: unknown;
      std_dep?: unknown;
      dep_avg?: unknown;
      lay_dep?: unknown;
      sbk_hsl?: unknown;
      sbl_hsl?: unknown;
      nearest_pip_dep?: unknown;
      props?: unknown;
      geojson?: string;
      full_geojson?: string;
      start_x?: unknown;
      start_y?: unknown;
      end_x?: unknown;
      end_y?: unknown;
    };
    const rows = (res.rows ?? []) as SwlRow[];

    const needsInvertGround = (row: SwlRow) =>
      parseDepthMeters(row.beg_dep) == null &&
      parseDepthMeters(row.end_dep) == null &&
      (parseDepthMeters(row.sbk_hsl) != null ||
        parseDepthMeters(row.sbl_hsl) != null ||
        parseDepthMeters(propValue(parseRowProps(row.props), ['sbk_alt'])) != null ||
        parseDepthMeters(propValue(parseRowProps(row.props), ['sbl_alt'])) != null);
    const groundRefs = rows.some(needsInvertGround)
      ? await fetchSwlGroundRefs(env3857, 10 * meterToProj)
      : { manholes: [] as GroundRef[], pipes: [] as GroundRef[] };
    const groundAt = (x: unknown, y: unknown): number | null => {
      const px = Number(x);
      const py = Number(y);
      if (!Number.isFinite(px) || !Number.isFinite(py)) return null;
      return (
        nearestGroundRef(px, py, groundRefs.manholes, 1 * meterToProj) ??
        nearestGroundRef(px, py, groundRefs.pipes, 5 * meterToProj)
      );
    };

    const pipes: WtlPipeInExtent[] = [];
    const midPoints: [number, number][] = [];
    for (const row of rows) {
      const parts = parseLineCoordsParts3857(String(row.geojson ?? ''));
      if (!parts.length) continue;

      const legacyDepthM = resolveLegacyPipeDepthM(row, 1.5);
      const labelRaw = row.pip_lbl != null ? String(row.pip_lbl).trim() : '';
      const sbaCde =
        row.sba_cde != null ? String(row.sba_cde).trim().toUpperCase() : '';
      const props = parseRowProps(row.props);
      const ogcFid = ogcFidFromRow(row, props);
      const diameterM = resolvePipeDiameterM(row, props, 0.2);
      const color = readSwlPipeSbaColor(sbaCde || null);
      const originalParts = parseLineCoordsParts3857(String(row.full_geojson ?? ''));
      const begDep = parseDepthMeters(row.beg_dep);
      const endDep = parseDepthMeters(row.end_dep);
      const begInv =
        parseDepthMeters(row.sbk_hsl) ?? parseDepthMeters(propValue(props, ['sbk_alt']));
      const endInv =
        parseDepthMeters(row.sbl_hsl) ?? parseDepthMeters(propValue(props, ['sbl_alt']));
      const useInvert = begDep == null && endDep == null && (begInv != null || endInv != null);
      const startGround = useInvert ? groundAt(row.start_x, row.start_y) : null;
      const endGround = useInvert ? groundAt(row.end_x, row.end_y) : null;
      const heightM = swlPipeHeightM(props, parseStdDipToMetersOrNull(row.std_dip));

      for (let pi = 0; pi < parts.length; pi++) {
        const coords = parts[pi]!;
        if (coords.length < 2) continue;
        const depthsM = swlPipeVertexDepths({
          coords,
          originalParts: originalParts.length ? originalParts : parts,
          samples: depthSamples,
          searchProj: depSearchProj,
          begDep,
          endDep,
          begInv,
          endInv,
          heightM,
          startGround,
          endGround,
          fallback: legacyDepthM,
        });
        const depthM =
          depthsM.length > 0
            ? depthsM.reduce((s, d) => s + d, 0) / depthsM.length
            : legacyDepthM;
        const fractions = fractionsAlongLine3857(
          coords,
          originalParts.length ? originalParts : parts
        );
        const swlUsedFields = new Set<string>(coverSizeFields(props));
        coords.forEach(([x, y], i) => {
          if (nearestSampleDepth(x, y, depthSamples, depSearchProj) != null) {
            swlUsedFields.add('depthPoint');
            return;
          }
          const t = fractions[i] ?? 0;
          if (interpolateEnds(begDep, endDep, t) != null) {
            if (begDep != null) swlUsedFields.add('beg_dep');
            if (endDep != null) swlUsedFields.add('end_dep');
            return;
          }
          const inv = interpolateEnds(begInv, endInv, t);
          const ground = interpolateEnds(startGround, endGround, t);
          if (inv != null && ground != null) {
            const fromInvert = ground - inv - heightM;
            if (fromInvert > -heightM && fromInvert <= 30) {
              if (begInv != null) swlUsedFields.add('sbk_hsl');
              if (endInv != null) swlUsedFields.add('sbl_hsl');
              return;
            }
          }
          for (const field of legacyDepthSourceFields(row)) swlUsedFields.add(field);
        });
        const swlDepthPointApplied = coords.some(([x, y], i) => {
          if (nearestSampleDepth(x, y, depthSamples, depSearchProj) != null) return true;
          const t = fractions[i] ?? 0;
          if (interpolateEnds(begDep, endDep, t) != null) return false;
          const inv = interpolateEnds(begInv, endInv, t);
          const ground = interpolateEnds(startGround, endGround, t);
          if (inv != null && ground != null) {
            const fromInvert = ground - inv - heightM;
            if (fromInvert > -heightM && fromInvert <= 30) return false;
          }
          return parseDepthMeters(row.nearest_pip_dep) != null;
        });
        const mid = coords[Math.floor(coords.length / 2)]!;
        midPoints.push(mid);
        pipes.push({
          id:
            parts.length > 1
              ? `swl_pipe_lm-${pipes.length}#${pi}`
              : `swl_pipe_lm-${pipes.length}`,
          label: labelRaw || undefined,
          saaCde: sbaCde || undefined,
          color,
          coords3857: coords,
          diameterM,
          depthM,
          depthsM,
          depthPointApplied: swlDepthPointApplied,
          props: withCoverUsedFields(
            withDepthPointApplied(props, swlDepthPointApplied),
            [...swlUsedFields]
          ),
          fieldsTable: SWL_PIPE_LM_TABLE,
          ogcFid,
        });
      }
    }

    try {
      const surfaces = await fetchSurfaceElevIdwAtPoints3857(midPoints);
      for (let i = 0; i < pipes.length; i++) {
        const elev = surfaces[i];
        if (elev != null) pipes[i].surfaceElevM = elev;
      }
    } catch {
      /* 지표 실패 시 depth만으로 배치 */
    }

    connectPipeEndpointDepths(pipes);
    if (params?.blendDigitalMap) await blendPipeSurfaceElevations(pipes);
    return { success: true, pipes };
  } catch (e) {
    return {
      success: false,
      pipes: [],
      error: e instanceof Error ? e.message : '하수관거 조회 오류',
    };
  }
}

/**
 * 단면도 적용 전 — 선택 구역(EPSG:3857 폴리곤)에
 * 상수관로(wtl_pipe_lm)·하수관로(swl_pipe_lm)가 있는지 건수만 조회.
 */
export async function countSectionPipesInPolygon(params: {
  polygon3857?: [number, number][] | number[][];
} = {}): Promise<{
  success: boolean;
  wtlCount: number;
  swlCount: number;
  total: number;
  error?: string;
}> {
  const polyRaw = Array.isArray(params?.polygon3857) ? params.polygon3857 : null;
  const polyPts: [number, number][] = [];
  if (polyRaw) {
    for (const p of polyRaw) {
      if (!Array.isArray(p) || p.length < 2) continue;
      const px = Number(p[0]);
      const py = Number(p[1]);
      if (!Number.isFinite(px) || !Number.isFinite(py)) continue;
      polyPts.push([px, py]);
    }
  }
  if (polyPts.length < 3) {
    return {
      success: false,
      wtlCount: 0,
      swlCount: 0,
      total: 0,
      error: '선택 구역 좌표가 올바르지 않습니다',
    };
  }
  const ring = [...polyPts];
  const first = ring[0]!;
  const last = ring[ring.length - 1]!;
  if (first[0] !== last[0] || first[1] !== last[1]) {
    ring.push([first[0], first[1]]);
  }
  const wkt = `POLYGON((${ring.map(([px, py]) => `${px} ${py}`).join(',')}))`;
  const env3857 = `ST_MakeValid(ST_GeomFromText('${wkt}', 3857))`;

  async function countOne(table: string): Promise<number> {
    const exists = await tableExists('layer', table);
    if (!exists) return 0;
    const meta = await getGeomMeta('layer', table);
    if (!meta) return 0;
    const geomCol = `"${meta.geomCol.replace(/"/g, '""')}"`;
    const geom = geomStamped(geomCol, meta.srid);
    const from = `"layer"."${table.replace(/"/g, '""')}"`;
    const in3857 = `ST_Transform(${geom}, 3857)`;
    try {
      const res = await db.execute(
        sql.raw(
          `SELECT count(*)::int AS c
           FROM ${from} t
           WHERE t.${geomCol} IS NOT NULL
             AND ST_Intersects(${in3857}, ${env3857})`
        )
      );
      return Number((res.rows?.[0] as { c?: number } | undefined)?.c ?? 0) || 0;
    } catch {
      return 0;
    }
  }

  try {
    const [wtlCount, swlCount] = await Promise.all([
      countOne('wtl_pipe_lm'),
      countOne('swl_pipe_lm'),
    ]);
    return {
      success: true,
      wtlCount,
      swlCount,
      total: wtlCount + swlCount,
    };
  } catch (e) {
    return {
      success: false,
      wtlCount: 0,
      swlCount: 0,
      total: 0,
      error: e instanceof Error ? e.message : '관로 존재 조회 오류',
    };
  }
}

const MANH_SCHEMA = 'layer';
const MANH_TABLE = 'wtl_manh_ps';

export type WtlManholeInExtent = {
  id: string;
  label?: string;
  color?: string;
  x3857: number;
  y3857: number;
  /** 외경 m (MAN_STD 규격) */
  diameterM: number;
  /**
   * 표시용 원통 높이(m).
   * 상수맨홀 테이블에 심도 필드 없음 — 고정 표고.
   * 변류시설이 상수관로와 겹치면 그 관로 중심 깊이(m).
   */
  depthM: number;
  /** 관로와 겹친 변류시설 몸통 높이(m). 관경보다 약간 크다. */
  bodyHeightM?: number;
  surfaceElevM?: number;
  /** SLD 조건 심볼용 (ftr_cde 등) */
  styleCode?: string;
  /** define 목록 표시용 원본 속성(geom 제외) */
  props?: Record<string, unknown>;
  /** define_field 테이블명 */
  fieldsTable?: string;
  /** 관망 시설목록·상세와 동일 식별 (layer.ogc_fid) */
  ogcFid?: number;
};

const GEOM_PROP_KEYS = new Set([
  'geom',
  'geometry',
  'the_geom',
  'wkb_geometry',
  'shape',
  'geojson',
  'clip',
]);

/** SQL: 행 JSON에서 geom 컬럼 제거 */
function propsJsonSql(alias: string, geomColRaw: string): string {
  const g = String(geomColRaw ?? 'geom').replace(/"/g, '').replace(/'/g, "''");
  return `(to_jsonb(${alias}) - '${g}') AS props`;
}

function parseRowProps(raw: unknown): Record<string, unknown> | undefined {
  let obj: unknown = raw;
  if (typeof raw === 'string') {
    try {
      obj = JSON.parse(raw);
    } catch {
      return undefined;
    }
  }
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return undefined;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
    if (GEOM_PROP_KEYS.has(k.toLowerCase())) continue;
    if (v != null && typeof v === 'object') continue;
    out[k] = v;
  }
  return Object.keys(out).length ? out : undefined;
}

/** props·행에서 ogc_fid 추출 — 관망 시설목록 id(`layerKey:ogcFid`)용 */
function ogcFidFromRow(
  row: { ogc_fid?: unknown; ogcFid?: unknown; props?: unknown },
  props?: Record<string, unknown>
): number | undefined {
  const direct = Number(row.ogc_fid ?? row.ogcFid);
  if (Number.isFinite(direct)) return Math.trunc(direct);
  const p = props ?? parseRowProps(row.props);
  if (!p) return undefined;
  for (const key of ['ogc_fid', 'ogcFid', 'OGC_FID']) {
    const n = Number(p[key]);
    if (Number.isFinite(n)) return Math.trunc(n);
  }
  return undefined;
}

/** 상수맨홀 3D 표시용 기본 높이(심도 컬럼 없음) */
const MANHOLE_DISPLAY_DEPTH_M = 0.4;

function parseManStdToMeters(raw: unknown): number {
  return parseStdDipToMeters(raw, 0.6);
}

/** layer 스키마 실제 컬럼명(대소문자 유지). 없으면 null */
async function resolveLayerColumnName(
  table: string,
  candidates: string[]
): Promise<string | null> {
  const t = table.toLowerCase().replace(/"/g, '""');
  for (const cand of candidates) {
    const c = cand.toLowerCase().replace(/"/g, '""');
    const res = await db.execute(
      sql.raw(
        `SELECT column_name
         FROM information_schema.columns
         WHERE table_schema = 'layer'
           AND lower(table_name) = '${esc(t)}'
           AND lower(column_name) = '${esc(c)}'
         LIMIT 1`
      )
    );
    const name = (res.rows?.[0] as { column_name?: unknown } | undefined)?.column_name;
    if (typeof name === 'string' && name.length) return name;
  }
  return null;
}

function quoteIdent(name: string): string {
  return `"${name.replace(/"/g, '""')}"`;
}

function parsePointCoords3857(geojson: string): [number, number] | null {
  try {
    const g = JSON.parse(geojson) as {
      type?: string;
      coordinates?: unknown;
    };
    if (g.type === 'Point' && Array.isArray(g.coordinates) && g.coordinates.length >= 2) {
      const x = Number(g.coordinates[0]);
      const y = Number(g.coordinates[1]);
      if (Number.isFinite(x) && Number.isFinite(y)) return [x, y];
    }
    if (
      g.type === 'MultiPoint' &&
      Array.isArray(g.coordinates) &&
      Array.isArray(g.coordinates[0]) &&
      (g.coordinates[0] as unknown[]).length >= 2
    ) {
      const c = g.coordinates[0] as number[];
      const x = Number(c[0]);
      const y = Number(c[1]);
      if (Number.isFinite(x) && Number.isFinite(y)) return [x, y];
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * 정사각 또는 폴리곤 범위의 상수맨홀(wtl_manh_ps).
 * 필드: FTR_IDN(관리번호), MAN_STD(규격) — 심도 컬럼 없음.
 */
export async function getWtlManholesInExtent(params: {
  x?: number;
  y?: number;
  srid?: number;
  radiusM?: number;
  polygon3857?: [number, number][] | number[][];
  blendDigitalMap?: boolean;
}): Promise<{ success: boolean; manholes: WtlManholeInExtent[]; error?: string }> {
  const x = Number(params?.x);
  const y = Number(params?.y);
  const inputSrid = Number(params?.srid) > 0 ? Number(params.srid) : 3857;
  const radiusM = Math.max(1, Math.min(2000, Number(params?.radiusM) || 10));

  const polyRaw = Array.isArray(params?.polygon3857) ? params.polygon3857 : null;
  const polyPts: [number, number][] = [];
  if (polyRaw) {
    for (const p of polyRaw) {
      if (!Array.isArray(p) || p.length < 2) continue;
      const px = Number(p[0]);
      const py = Number(p[1]);
      if (!Number.isFinite(px) || !Number.isFinite(py)) continue;
      polyPts.push([px, py]);
    }
  }
  const usePolygon = polyPts.length >= 3;

  if (!usePolygon && (!Number.isFinite(x) || !Number.isFinite(y))) {
    return { success: false, manholes: [], error: '중심 좌표가 올바르지 않습니다' };
  }

  const exists = await tableExists(MANH_SCHEMA, MANH_TABLE);
  const meta = exists ? await getGeomMeta(MANH_SCHEMA, MANH_TABLE) : null;
  if (!meta) {
    return { success: false, manholes: [], error: '상수맨홀(wtl_manh_ps) 데이터가 없습니다' };
  }

  const idCol = await resolveLayerColumnName(MANH_TABLE, ['FTR_IDN', 'ftr_idn']);
  const stdCol = await resolveLayerColumnName(MANH_TABLE, ['MAN_STD', 'man_std']);
  if (!idCol && !stdCol) {
    // 최소한 geom만으로도 점은 조회
  }

  const cyForLat = usePolygon
    ? polyPts.reduce((s, p) => s + p[1], 0) / polyPts.length
    : y;
  let meterToProj = 1;
  if (inputSrid === 3857) {
    const latRad = 2 * Math.atan(Math.exp(cyForLat / 6378137)) - Math.PI / 2;
    const cosLat = Math.cos(latRad);
    if (Number.isFinite(cosLat) && cosLat >= 0.2) meterToProj = 1 / cosLat;
  }

  const geomCol = `"${meta.geomCol.replace(/"/g, '""')}"`;
  const geom = geomStamped(geomCol, meta.srid);
  const from = `"${MANH_SCHEMA.replace(/"/g, '""')}"."${MANH_TABLE.replace(/"/g, '""')}"`;
  const in3857 = `ST_Transform(${geom}, 3857)`;

  let env3857: string;
  if (usePolygon) {
    const ring = [...polyPts];
    const first = ring[0]!;
    const last = ring[ring.length - 1]!;
    if (first[0] !== last[0] || first[1] !== last[1]) {
      ring.push([first[0], first[1]]);
    }
    const wkt = `POLYGON((${ring.map(([px, py]) => `${px} ${py}`).join(',')}))`;
    env3857 = `ST_MakeValid(ST_GeomFromText('${wkt}', 3857))`;
  } else {
    const half = radiusM * meterToProj;
    env3857 = `ST_MakeEnvelope(${x - half}, ${y - half}, ${x + half}, ${y + half}, 3857)`;
  }

  const manhGeomName = meta.geomCol.replace(/"/g, '');
  const selectParts = [
    `t.ogc_fid AS ogc_fid`,
    idCol ? `${quoteIdent(idCol)} AS ftr_idn` : `NULL::text AS ftr_idn`,
    stdCol ? `${quoteIdent(stdCol)} AS man_std` : `NULL::text AS man_std`,
    propsJsonSql('t', manhGeomName),
    `ST_AsGeoJSON(${in3857}) AS geojson`,
  ];

  try {
    const res = await db.execute(
      sql.raw(
        `SELECT
           ${selectParts.join(',\n           ')}
         FROM ${from} t
         WHERE ${geomCol} IS NOT NULL
           AND ST_Intersects(${in3857}, ${env3857})
         LIMIT 500`
      )
    );

    const manholes: WtlManholeInExtent[] = [];
    const pts: [number, number][] = [];
    for (const raw of res.rows ?? []) {
      const row = raw as {
        ogc_fid?: unknown;
        ftr_idn?: unknown;
        man_std?: unknown;
        props?: unknown;
        geojson?: string;
      };
      const xy = parsePointCoords3857(String(row.geojson ?? ''));
      if (!xy) continue;
      const labelRaw = row.ftr_idn != null ? String(row.ftr_idn).trim() : '';
      pts.push(xy);
      const props = parseRowProps(row.props);
      manholes.push({
        id: `${MANH_TABLE}-${manholes.length}`,
        label: labelRaw || undefined,
        color: readWtlManhPsSymbolColor(),
        x3857: xy[0],
        y3857: xy[1],
        diameterM: Math.max(0.2, parseManStdToMeters(row.man_std)),
        depthM: MANHOLE_DISPLAY_DEPTH_M,
        props,
        fieldsTable: MANH_TABLE,
        ogcFid: ogcFidFromRow(row, props),
      });
    }

    try {
      const surfaces = await fetchSurfaceElevIdwAtPoints3857(pts);
      for (let i = 0; i < manholes.length; i++) {
        const elev = surfaces[i];
        if (elev != null) manholes[i].surfaceElevM = elev;
      }
    } catch {
      /* ignore */
    }

    if (params?.blendDigitalMap) await blendPointSurfaceElevations(manholes);
    return { success: true, manholes };
  } catch (e) {
    return {
      success: false,
      manholes: [],
      error: e instanceof Error ? e.message : '상수맨홀 조회 오류',
    };
  }
}

/**
 * EPSG:3857 점들의 지표 해발 — cont별 최근접 후 상·하 등고 IDW (getElevationAtPoint와 동일).
 */
export async function fetchSurfaceElevIdwAtPoints3857(
  points: [number, number][],
  inputSrid = 3857,
  roundToTenth = true
): Promise<(number | null)[]> {
  const out: (number | null)[] = points.map(() => null);
  if (!points.length) return out;

  const elevExists = await tableExists(ELEVATION_SCHEMA, ELEVATION_TABLE);
  const elevMeta = elevExists ? await getGeomMeta(ELEVATION_SCHEMA, ELEVATION_TABLE) : null;
  if (!elevMeta) return out;

  const elevGeomCol = `"${elevMeta.geomCol.replace(/"/g, '""')}"`;
  const elevGeom = geomStamped(elevGeomCol, elevMeta.srid);
  const elevFrom = `"${ELEVATION_SCHEMA.replace(/"/g, '""')}"."${ELEVATION_TABLE.replace(/"/g, '""')}"`;

  let minx = Infinity;
  let miny = Infinity;
  let maxx = -Infinity;
  let maxy = -Infinity;
  for (const [px, py] of points) {
    if (px < minx) minx = px;
    if (py < miny) miny = py;
    if (px > maxx) maxx = px;
    if (py > maxy) maxy = py;
  }
  const pad = SEARCH_RADIUS_M * 1.2;
  const valuesSql = points
    .map(([px, py], idx) => `(${idx}::integer, ${px}::double precision, ${py}::double precision)`)
    .join(',\n');

  const res = await db.execute(
    sql.raw(
      `WITH pts AS (
         SELECT * FROM (VALUES ${valuesSql}) AS t(idx, x, y)
       ),
       elev_local AS MATERIALIZED (
         SELECT cont::double precision AS elevation,
           (ST_Dump(
             ST_Intersection(
               ${elevGeom},
               ST_Transform(
                 ST_Expand(ST_MakeEnvelope(${minx}, ${miny}, ${maxx}, ${maxy}, ${inputSrid}), ${pad}),
                 ${elevMeta.srid}
               )
             )
           )).geom AS geom
         FROM ${elevFrom}
         WHERE ${elevGeomCol} IS NOT NULL
           AND cont IS NOT NULL
           AND ST_Intersects(
             ${elevGeom},
             ST_Transform(
               ST_Expand(ST_MakeEnvelope(${minx}, ${miny}, ${maxx}, ${maxy}, ${inputSrid}), ${pad}),
               ${elevMeta.srid}
             )
           )
       ),
       qpts AS (
         SELECT p.idx,
           ST_Transform(ST_SetSRID(ST_MakePoint(p.x, p.y), ${inputSrid}), ${elevMeta.srid}) AS pt
         FROM pts p
       )
       SELECT 'line' AS kind, elevation, ST_AsGeoJSON(geom) AS geojson,
         NULL::integer AS idx,
         NULL::double precision AS px, NULL::double precision AS py
       FROM elev_local
       UNION ALL
       SELECT 'point', NULL, NULL, idx, ST_X(pt), ST_Y(pt)
       FROM qpts`
    )
  );

  const polylines: ContourPolyline[] = [];
  const queryPoints: Array<{ idx: number; x: number; y: number }> = [];
  for (const raw of res.rows ?? []) {
    const row = raw as {
      kind?: string;
      idx?: number;
      elevation?: number | string | null;
      geojson?: string | null;
      px?: number | string | null;
      py?: number | string | null;
    };
    if (row.kind === 'point') {
      const idx = Number(row.idx);
      const x = Number(row.px);
      const y = Number(row.py);
      if (!Number.isInteger(idx) || !Number.isFinite(x) || !Number.isFinite(y)) continue;
      queryPoints.push({ idx, x, y });
      continue;
    }
    if (row.elevation == null) continue;
    polylines.push(...contourPolylinesFromGeoJson(Number(row.elevation), row.geojson));
  }

  const segments = contourSegmentsFromPolylines(polylines);
  const candByIdx = new Map<number, ElevCandidate[]>();
  for (const pt of queryPoints) {
    const candidates = nearestContourCandidates(pt.x, pt.y, segments, SEARCH_RADIUS_M);
    if (candidates.length) candByIdx.set(pt.idx, candidates);
  }

  for (const [idx, candidates] of candByIdx) {
    const { elevation } = interpolateElevationFromCandidates(candidates);
    if (!Number.isFinite(elevation)) continue;
    out[idx] = roundToTenth ? Math.round(elevation * 10) / 10 : elevation;
  }
  return out;
}

type ExtentParams = {
  x?: number;
  y?: number;
  srid?: number;
  radiusM?: number;
  polygon3857?: [number, number][] | number[][];
  blendDigitalMap?: boolean;
};

/** 채움색 없을 때 POINT 기본색 */
const POINT_NO_FILL_GRAY = '#D6D6D6';

function resolveLayerColor(def: WtlLayerShapeDef, saaCde?: string | null): string {
  if (def.colorMode === 'pipe_saa') {
    return readWtlPipeLmStrokeColor(saaCde, def.fallbackColor);
  }
  if (def.geom === 'line') {
    return readWtlLayerLineColor(def.styleName, def.fallbackColor);
  }
  // POINT: 스타일 채움색만 사용. 없으면 회색(레이어별 임의 기본색 금지)
  return (
    readWtlLayerPointColor(def.styleName, '') ||
    readWtlLayerLineColor(def.styleName, '') ||
    POINT_NO_FILL_GRAY
  );
}

function buildExtentEnv3857(params: ExtentParams): {
  ok: true;
  env3857: string;
  x: number;
  y: number;
  radiusM: number;
} | { ok: false; error: string } {
  const x = Number(params?.x);
  const y = Number(params?.y);
  const inputSrid = Number(params?.srid) > 0 ? Number(params.srid) : 3857;
  const radiusM = Math.max(1, Math.min(2000, Number(params?.radiusM) || 10));

  const polyRaw = Array.isArray(params?.polygon3857) ? params.polygon3857 : null;
  const polyPts: [number, number][] = [];
  if (polyRaw) {
    for (const p of polyRaw) {
      if (!Array.isArray(p) || p.length < 2) continue;
      const px = Number(p[0]);
      const py = Number(p[1]);
      if (!Number.isFinite(px) || !Number.isFinite(py)) continue;
      polyPts.push([px, py]);
    }
  }
  const usePolygon = polyPts.length >= 3;
  if (!usePolygon && (!Number.isFinite(x) || !Number.isFinite(y))) {
    return { ok: false, error: '중심 좌표가 올바르지 않습니다' };
  }

  const cyForLat = usePolygon
    ? polyPts.reduce((s, p) => s + p[1], 0) / polyPts.length
    : y;
  let meterToProj = 1;
  if (inputSrid === 3857) {
    const latRad = 2 * Math.atan(Math.exp(cyForLat / 6378137)) - Math.PI / 2;
    const cosLat = Math.cos(latRad);
    if (Number.isFinite(cosLat) && cosLat >= 0.2) meterToProj = 1 / cosLat;
  }

  let env3857: string;
  if (usePolygon) {
    const ring = [...polyPts];
    const first = ring[0]!;
    const last = ring[ring.length - 1]!;
    if (first[0] !== last[0] || first[1] !== last[1]) {
      ring.push([first[0], first[1]]);
    }
    const wkt = `POLYGON((${ring.map(([px, py]) => `${px} ${py}`).join(',')}))`;
    env3857 = `ST_MakeValid(ST_GeomFromText('${wkt}', 3857))`;
  } else {
    const half = radiusM * meterToProj;
    env3857 = `ST_MakeEnvelope(${x - half}, ${y - half}, ${x + half}, ${y + half}, 3857)`;
  }
  return {
    ok: true,
    env3857,
    x: usePolygon ? polyPts.reduce((s, p) => s + p[0], 0) / polyPts.length : x,
    y: cyForLat,
    radiusM,
  };
}

/**
 * LINE 레이어(wtl_pipe_lm·swl_pipe_lm 제외 폐관·급수·연결관 등) 범위 조회.
 * wtl_pipe_lm → getWtlPipesInExtent, swl_pipe_lm → getSwlPipesInExtent.
 * 심도: CrossSectionController 폴백 + 꼭짓점별 최근접 pip_dep (상수/하수 심도점).
 */
export async function getWtlLineLayerInExtent(
  params: ExtentParams & { table?: string }
): Promise<{ success: boolean; pipes: WtlPipeInExtent[]; error?: string }> {
  const table = String(params?.table ?? '').trim().toLowerCase();
  if (!table) {
    return { success: false, pipes: [], error: '레이어 테이블이 없습니다' };
  }
  if (table === 'wtl_pipe_lm') {
    return getWtlPipesInExtent(params);
  }
  if (table === 'swl_pipe_lm') {
    return getSwlPipesInExtent(params);
  }

  const def = getWtlLayerShapeDef(table);
  if (!def || def.geom !== 'line') {
    return { success: false, pipes: [], error: `지원하지 않는 관로 레이어: ${table}` };
  }

  const extent = buildExtentEnv3857(params);
  if (!extent.ok) return { success: false, pipes: [], error: extent.error };

  const exists = await tableExists('layer', def.table);
  const meta = exists ? await getGeomMeta('layer', def.table) : null;
  if (!meta) {
    return { success: false, pipes: [], error: `${def.label}(${def.table}) 데이터가 없습니다` };
  }

  const buried = isBuriedLineLayerTable(def.table);
  const labelCol = await resolveLayerColumnName(def.table, def.labelCols);
  const dipCol = await resolveLayerColumnName(def.table, def.diameterCols);
  const highCol = buried
    ? await resolveLayerColumnName(def.table, def.depthHighCols)
    : null;
  const lowCol = buried
    ? await resolveLayerColumnName(def.table, def.depthLowCols)
    : null;
  const depthCol = buried
    ? await resolveLayerColumnName(def.table, def.depthCols)
    : null;
  const begCol = buried
    ? await resolveLayerColumnName(def.table, ['beg_dep', 'BEG_DEP'])
    : null;
  const endCol = buried
    ? await resolveLayerColumnName(def.table, ['end_dep', 'END_DEP'])
    : null;
  const stdDepCol = buried
    ? await resolveLayerColumnName(def.table, ['std_dep', 'STD_DEP'])
    : null;
  const depAvgCol = buried
    ? await resolveLayerColumnName(def.table, ['dep_avg', 'DEP_AVG'])
    : null;
  const sbaCol = await resolveLayerColumnName(def.table, ['sba_cde', 'SBA_CDE']);
  const saaCol = await resolveLayerColumnName(def.table, ['saa_cde', 'SAA_CDE']);

  const geomCol = `"${meta.geomCol.replace(/"/g, '""')}"`;
  const geom = geomStamped(geomCol, meta.srid);
  const from = `"layer"."${def.table.replace(/"/g, '""')}"`;
  const in3857 = `ST_Transform(${geom}, 3857)`;

  let meterToProj = 1;
  {
    const latRad = 2 * Math.atan(Math.exp(extent.y / 6378137)) - Math.PI / 2;
    const cosLat = Math.cos(latRad);
    if (Number.isFinite(cosLat) && cosLat >= 0.2) meterToProj = 1 / cosLat;
  }
  const depSearchProj = 10 * meterToProj;
  /** 연결관 → 근처 관거 폴백 검색(투영) */
  const connSnapProj = 30 * meterToProj;

  const depthTable = buried ? depthPointTableForLine(def.table) : '';
  const psExists = buried
    ? await tableExists(PIPE_PS_SCHEMA, depthTable)
    : false;
  const psMeta = psExists ? await getGeomMeta(PIPE_PS_SCHEMA, depthTable) : null;
  let nearestPipDepSql = 'NULL::double precision AS nearest_pip_dep';
  if (psMeta) {
    const psGeomCol = `"${psMeta.geomCol.replace(/"/g, '""')}"`;
    const psGeom = geomStamped(psGeomCol, psMeta.srid);
    const safeDepth = depthTable.replace(/"/g, '""');
    const psFrom = `"${PIPE_PS_SCHEMA.replace(/"/g, '""')}"."${safeDepth}"`;
    const psIn3857 = `ST_Transform(${psGeom}, 3857)`;
    nearestPipDepSql = `(
         SELECT d.pip_dep::double precision
         FROM ${psFrom} d
         WHERE ${psGeomCol} IS NOT NULL
           AND d.pip_dep IS NOT NULL
           AND ST_DWithin(${psIn3857}, h.clip, ${depSearchProj})
         ORDER BY ${psIn3857} <-> h.clip
         LIMIT 1
       ) AS nearest_pip_dep`;
  }

  const lineGeomName = meta.geomCol.replace(/"/g, '');
  const hitSelect = [
    `t.ogc_fid AS ogc_fid`,
    labelCol ? `${quoteIdent(labelCol)} AS pip_lbl` : `NULL::text AS pip_lbl`,
    dipCol ? `${quoteIdent(dipCol)}::text AS std_dip` : `NULL::text AS std_dip`,
    highCol ? `${quoteIdent(highCol)} AS hgh_dep` : `NULL::double precision AS hgh_dep`,
    lowCol ? `${quoteIdent(lowCol)} AS low_dep` : `NULL::double precision AS low_dep`,
    begCol ? `${quoteIdent(begCol)} AS beg_dep` : `NULL::double precision AS beg_dep`,
    endCol ? `${quoteIdent(endCol)} AS end_dep` : `NULL::double precision AS end_dep`,
    stdDepCol ? `${quoteIdent(stdDepCol)} AS std_dep` : `NULL::double precision AS std_dep`,
    depAvgCol ? `${quoteIdent(depAvgCol)} AS dep_avg` : `NULL::double precision AS dep_avg`,
    depthCol ? `${quoteIdent(depthCol)} AS lay_dep` : `NULL::double precision AS lay_dep`,
    sbaCol
      ? `${quoteIdent(sbaCol)} AS sba_cde`
      : `NULL::text AS sba_cde`,
    saaCol
      ? `${quoteIdent(saaCol)} AS saa_cde`
      : `NULL::text AS saa_cde`,
    propsJsonSql('t', lineGeomName),
    `ST_CollectionExtract(
       ST_MakeValid(ST_Intersection(${in3857}, ${extent.env3857})),
       2
     ) AS clip`,
  ];

  try {
    const res = await db.execute(
      sql.raw(
        `WITH hits AS (
           SELECT
             ${hitSelect.join(',\n             ')}
           FROM ${from} t
           WHERE ${geomCol} IS NOT NULL
             AND ST_Intersects(${in3857}, ${extent.env3857})
           LIMIT 300
         )
         SELECT
           h.ogc_fid,
           h.pip_lbl,
           h.std_dip,
           h.hgh_dep,
           h.low_dep,
           h.beg_dep,
           h.end_dep,
           h.std_dep,
           h.dep_avg,
           h.lay_dep,
           h.sba_cde,
           h.saa_cde,
           h.props,
           ST_AsGeoJSON(h.clip) AS geojson,
           ${nearestPipDepSql}
         FROM hits h
         WHERE h.clip IS NOT NULL AND NOT ST_IsEmpty(h.clip)`
      )
    );

    const depthSamples = buried
      ? await fetchPipeDepthSamplesInEnv(
          extent.env3857,
          depSearchProj,
          depthTable
        )
      : [];

    const isConn = def.table === 'swl_conn_ls';
    const topAtGradePts = isConn
      ? await fetchTopAtGradePointsInEnv(extent.env3857)
      : [];
    /** 물받이·배수설비 겹침 판정(투영) — 약 3m */
    const spotHitProj2 = (3 * meterToProj) ** 2;
    const mainPipes = isConn ? (await getSwlPipesInExtent(params)).pipes : [];
    const touchTolProj = PIPE_TOUCH_TOL_M * meterToProj;

    const pipes: WtlPipeInExtent[] = [];
    const midPoints: [number, number][] = [];
    const layerColor = resolveLayerColor(def);

    for (const raw of res.rows ?? []) {
      const row = raw as {
        ogc_fid?: unknown;
        pip_lbl?: unknown;
        std_dip?: unknown;
        hgh_dep?: unknown;
        low_dep?: unknown;
        beg_dep?: unknown;
        end_dep?: unknown;
        std_dep?: unknown;
        dep_avg?: unknown;
        lay_dep?: unknown;
        sba_cde?: unknown;
        saa_cde?: unknown;
        nearest_pip_dep?: unknown;
        props?: unknown;
        geojson?: string;
      };
      // ST_Intersection MultiLineString — 파트별 관으로 분리(이어붙이면 중간이 끊기거나 가짜 연결)
      const parts = parseLineCoordsParts3857(String(row.geojson ?? ''));
      if (!parts.length) continue;

      const labelRaw = row.pip_lbl != null ? String(row.pip_lbl).trim() : '';
      const props = parseRowProps(row.props);
      const ogcFid = ogcFidFromRow(row, props);
      const diameterM = resolvePipeDiameterM(row, props, def.defaultDiameterM);
      const sbaCde =
        row.sba_cde != null ? String(row.sba_cde).trim().toUpperCase() : '';
      const saaCde =
        row.saa_cde != null ? String(row.saa_cde).trim().toUpperCase() : '';
      const codeForMeta = sbaCde || saaCde || undefined;
      const color =
        def.table.startsWith('swl_') && sbaCde
          ? readSwlPipeSbaColor(sbaCde, layerColor)
          : layerColor;

      let depthM: number;
      let gradeCentered = false;
      if (!buried) {
        // 측구·폐관 등 — 관 중심=지표(지상·지하 각 50%)
        depthM = 0;
        gradeCentered = true;
      } else {
        depthM = resolveLegacyPipeDepthM(row, def.defaultDisplayDepthM);
      }

      for (let pi = 0; pi < parts.length; pi++) {
        let coords = parts[pi]!;
        if (coords.length < 2) continue;

        let depthsM: number[];
        let outDepthM = gradeCentered ? 0 : depthM;
        let connDepthPointApplied = false;
        let connUsedPipeDepth = false;
        let connDebugSource: string | null = null;
        const startTouch = isConn
          ? touchingPipeDepthM(coords[0]![0], coords[0]![1], mainPipes, touchTolProj)
          : null;
        const endTouch = isConn
          ? touchingPipeDepthM(
              coords[coords.length - 1]![0],
              coords[coords.length - 1]![1],
              mainPipes,
              touchTolProj
            )
          : null;
        const touchDepth = startTouch ?? endTouch;

        if (gradeCentered) {
          depthsM = coords.map(() => 0);
        } else if (touchDepth != null) {
          // 맞닿은 관거가 그려지는 깊이를 따른다. 양끝이 닿으면 두 깊이를 잇는다.
          const from = startTouch ?? touchDepth;
          const to = endTouch ?? touchDepth;
          const n = coords.length;
          depthsM = coords.map((_, i) => {
            const t = n <= 1 ? 0 : i / (n - 1);
            return from * (1 - t) + to * t;
          });
          outDepthM = Math.max(from, to);
          connUsedPipeDepth = true;
          connDebugSource = 'connectedPipe';
        } else if (isConn) {
          // 끝점마다 근처 관거 심도 스냅 — 중점·기본값만 쓰면 오수관과 어긋남
          const start = coords[0]!;
          const end = coords[coords.length - 1]!;
          const startPipeDeep = await fetchNearestSwlPipeLmDepthM(
            start[0],
            start[1],
            connSnapProj
          );
          const endPipeDeep = await fetchNearestSwlPipeLmDepthM(
            end[0],
            end[1],
            connSnapProj
          );
          const startSampleDeep =
            startPipeDeep == null
              ? nearestSampleDepth(start[0], start[1], depthSamples, depSearchProj)
              : null;
          const endSampleDeep =
            endPipeDeep == null
              ? nearestSampleDepth(end[0], end[1], depthSamples, depSearchProj)
              : null;
          const nearestDepthPoint = parseDepthMeters(row.nearest_pip_dep) != null;
          const startUsedDepthPoint =
            startPipeDeep == null && (startSampleDeep != null || nearestDepthPoint);
          const endUsedDepthPoint =
            endPipeDeep == null && (endSampleDeep != null || nearestDepthPoint);
          const startDeep = startPipeDeep ?? startSampleDeep ?? depthM;
          const endDeep = endPipeDeep ?? endSampleDeep ?? depthM;
          connUsedPipeDepth = startPipeDeep != null || endPipeDeep != null;
          const startNearSpot =
            nearestTopAtGradeDist2(
              start[0],
              start[1],
              topAtGradePts,
              spotHitProj2
            ) != null;
          const endNearSpot =
            nearestTopAtGradeDist2(end[0], end[1], topAtGradePts, spotHitProj2) !=
            null;
          // 관거 접합쪽 심도 = 매설 기준
          const buriedDepth = startNearSpot
            ? endDeep
            : endNearSpot
              ? startDeep
              : Math.max(startDeep, endDeep);
          outDepthM = buriedDepth;
          const n = coords.length;
          // 수평 연결관은 관거 심도에 유지하고, 시설과는 별도 수직 연결로 잇는다.
          depthsM = coords.map(() => buriedDepth);
          if (!startNearSpot && !endNearSpot) {
            depthsM = coords.map((_, i) => {
              const t = n <= 1 ? 0 : i / (n - 1);
              return startDeep * (1 - t) + endDeep * t;
            });
          }
          connDepthPointApplied = startNearSpot
            ? endUsedDepthPoint
            : endNearSpot
              ? startUsedDepthPoint
              : startUsedDepthPoint || endUsedDepthPoint;
          connDebugSource = depthsM.some((d) => d === startPipeDeep || d === endPipeDeep)
            ? 'nearbyPipe'
            : 'connDefault';
        } else {
          depthsM = depthsAlongCoords(
            coords,
            depthSamples,
            depSearchProj,
            depthM
          );
        }

        const mid = coords[Math.floor(coords.length / 2)]!;
        midPoints.push(mid);
        pipes.push({
          id:
            parts.length > 1
              ? `${def.table}-${pipes.length}#${pi}`
              : `${def.table}-${pipes.length}`,
          label: labelRaw || undefined,
          saaCde: codeForMeta,
          color,
          coords3857: coords,
          diameterM,
          depthM: outDepthM,
          depthsM,
          depthPointApplied:
            !gradeCentered &&
            (isConn
              ? connDepthPointApplied
              : lineDepthPointApplied(
                  coords,
                  depthSamples,
                  depSearchProj,
                  row.nearest_pip_dep
                )),
          props: withCoverUsedFields(
            {
              ...withDepthPointApplied(
                props,
                !gradeCentered &&
                  (isConn
                    ? connDepthPointApplied
                    : lineDepthPointApplied(
                        coords,
                        depthSamples,
                        depSearchProj,
                        row.nearest_pip_dep
                      ))
              ),
              ...(isConn ? { coverFromConnectedPipe: connUsedPipeDepth } : {}),
            },
            gradeCentered
              ? []
              : [
                  ...(isConn
                    ? [
                        ...(connDebugSource ? [connDebugSource] : []),
                        ...(connDepthPointApplied ? ['depthPoint'] : []),
                      ]
                    : [
                        ...(depthSampleAppliedToCoords(
                          coords,
                          depthSamples,
                          depSearchProj
                        )
                          ? ['depthPoint']
                          : []),
                        ...(coords.some(
                          ([x, y]) =>
                            nearestSampleDepth(x, y, depthSamples, depSearchProj) == null
                        )
                          ? legacyDepthSourceFields(row)
                          : []),
                      ]),
                  ...coverSizeFields(props),
                ]
          ),
          fieldsTable: def.table,
          ogcFid,
          gradeCentered: gradeCentered || undefined,
        });

      }
    }

    try {
      const surfaces = await fetchSurfaceElevIdwAtPoints3857(midPoints);
      for (let i = 0; i < pipes.length; i++) {
        const elev = surfaces[i];
        if (elev != null) pipes[i].surfaceElevM = elev;
      }
    } catch {
      /* ignore */
    }

    connectPipeEndpointDepths(pipes);
    if (params?.blendDigitalMap) await blendPipeSurfaceElevations(pipes);
    return { success: true, pipes };
  } catch (e) {
    return {
      success: false,
      pipes: [],
      error: e instanceof Error ? e.message : `${def.label} 조회 오류`,
    };
  }
}

/**
 * POINT 레이어(맨홀·밸브·심도점 등) 범위 조회.
 */
export async function getWtlPointLayerInExtent(
  params: ExtentParams & { table?: string }
): Promise<{ success: boolean; manholes: WtlManholeInExtent[]; error?: string }> {
  const table = String(params?.table ?? '').trim().toLowerCase();
  if (!table) {
    return { success: false, manholes: [], error: '레이어 테이블이 없습니다' };
  }

  const def = getWtlLayerShapeDef(table);
  if (!def || def.geom !== 'point_std') {
    return { success: false, manholes: [], error: `지원하지 않는 점 레이어: ${table}` };
  }

  if (table === 'wtl_manh_ps') {
    return getWtlManholesInExtent(params);
  }

  const extent = buildExtentEnv3857(params);
  if (!extent.ok) return { success: false, manholes: [], error: extent.error };

  const exists = await tableExists('layer', def.table);
  const meta = exists ? await getGeomMeta('layer', def.table) : null;
  if (!meta) {
    return {
      success: false,
      manholes: [],
      error: `${def.label}(${def.table}) 데이터가 없습니다`,
    };
  }

  const labelCol = await resolveLayerColumnName(def.table, def.labelCols);
  const dipCol = await resolveLayerColumnName(def.table, def.diameterCols);
  const depthCol = await resolveLayerColumnName(def.table, def.depthCols);
  const styleCodeCol = await resolveLayerColumnName(def.table, [
    'SMU_CDE',
    'smu_cde',
    'SBD_CDE',
    'sbd_cde',
    'FTR_CDE',
    'ftr_cde',
    'HOM_CDE',
    'hom_cde',
  ]);

  const geomCol = `"${meta.geomCol.replace(/"/g, '""')}"`;
  const geom = geomStamped(geomCol, meta.srid);
  const from = `"layer"."${def.table.replace(/"/g, '""')}"`;
  const in3857 = `ST_Transform(${geom}, 3857)`;

  const pointGeomName = meta.geomCol.replace(/"/g, '');
  const selectParts = [
    `t.ogc_fid AS ogc_fid`,
    labelCol ? `${quoteIdent(labelCol)} AS ftr_idn` : `NULL::text AS ftr_idn`,
    dipCol ? `${quoteIdent(dipCol)} AS man_std` : `NULL::text AS man_std`,
    depthCol
      ? `${quoteIdent(depthCol)} AS pip_dep`
      : `NULL::double precision AS pip_dep`,
    styleCodeCol
      ? `${quoteIdent(styleCodeCol)} AS style_code`
      : `NULL::text AS style_code`,
    propsJsonSql('t', pointGeomName),
    `ST_AsGeoJSON(${in3857}) AS geojson`,
  ];

  try {
    const res = await db.execute(
      sql.raw(
        `SELECT ${selectParts.join(',\n           ')}
         FROM ${from} t
         WHERE ${geomCol} IS NOT NULL
           AND ST_Intersects(${in3857}, ${extent.env3857})
         LIMIT 500`
      )
    );

    const manholes: WtlManholeInExtent[] = [];
    const pts: [number, number][] = [];
    const layerColor = resolveLayerColor(def);
    // 수직관 끝을 연결관·관거 도형과 같은 깊이에 맞춘다.
    const hasRiser = def.table === 'swl_spot_ps' || def.table === 'swl_bssb_ps';
    const connPipes = hasRiser
      ? (await getWtlLineLayerInExtent({ ...params, table: 'swl_conn_ls' })).pipes
      : [];
    const mainPipes = hasRiser ? (await getSwlPipesInExtent(params)).pipes : [];
    // 변류시설 높이에 쓸 상수관로. 조회 범위의 관로를 한 번만 읽는다.
    const waterPipes =
      def.table === 'wtl_valv_ps' ? (await getWtlPipesInExtent(params)).pipes : [];
    let valveMeterToProj = 1;
    const valveLatRad = (2 * Math.atan(Math.exp(extent.y / 6378137)) - Math.PI / 2);
    const valveCos = Math.cos(valveLatRad);
    if (Number.isFinite(valveCos) && valveCos >= 0.2) valveMeterToProj = 1 / valveCos;
    const overlapProj = VALVE_PIPE_OVERLAP_M * valveMeterToProj;
    for (const raw of res.rows ?? []) {
      const row = raw as {
        ogc_fid?: unknown;
        ftr_idn?: unknown;
        man_std?: unknown;
        pip_dep?: unknown;
        style_code?: unknown;
        props?: unknown;
        geojson?: string;
      };
      const xy = parsePointCoords3857(String(row.geojson ?? ''));
      if (!xy) continue;

      const props = parseRowProps(row.props);
      const noSizeDefault =
        def.table === 'swl_manh_ps' || def.table === 'swl_spot_ps' || def.table === 'swl_spew_ps';
      let diameterM = dipCol
        ? noSizeDefault
          ? (parseStdDipToMetersOrNull(row.man_std) ?? 0)
          : Math.max(0.08, parseManStdToMeters(row.man_std))
        : noSizeDefault
          ? 0
          : def.defaultDiameterM;

      // 심도점(wtl_pipe_ps·swl_dept_ps)은 pip_dep 사용. 그 외 점형은 지표(0).
      let depthM = 0;
      let sewerShape: {
        widthM?: number;
        lengthM?: number;
        circular?: boolean;
        angleDeg?: number;
        topElevM?: number;
        bottomElevM?: number;
      } = {};
      let sewerSectionSize: {
        sectionWidthM?: number;
        sectionLengthM?: number;
        sectionAngleDeg?: number;
      } = {};
      if (def.table === 'swl_manh_ps') {
        // 하수맨홀: 구경 → 가로·세로. 값이 없거나 0이면 0. 높이 = 하수맨홀 고도 - 하수맨홀 저고
        const dip = parseStdDipToMetersOrNull(propValue(props, ['man_dip']));
        const hol = parseStdDipToMetersOrNull(propValue(props, ['man_hol']));
        const vel = parseStdDipToMetersOrNull(propValue(props, ['man_vel']));
        if (dip != null) {
          diameterM = dip;
          sewerShape = { circular: true };
        } else if (hol != null || vel != null) {
          // 가로·세로가 있어도 원형으로 표시. 지름은 가로·세로 중 큰 값
          const widthM = hol ?? vel!;
          const lengthM = vel ?? hol!;
          diameterM = Math.max(widthM, lengthM);
          sewerShape = { circular: true };
        } else {
          diameterM = 0;
          sewerShape = { circular: true };
        }
        // 단면도 면의 가로 폭: 하수맨홀가로·세로. 없으면 구경. 둘 다 없으면 0
        const angRaw = propValue(props, ['ang_dir']);
        const ang = angRaw == null || String(angRaw).trim() === '' ? NaN : Number(angRaw);
        const holRaw = propValue(props, ['man_hol']);
        const velRaw = propValue(props, ['man_vel']);
        const hasSide =
          (holRaw != null && String(holRaw).trim() !== '') ||
          (velRaw != null && String(velRaw).trim() !== '');
        sewerSectionSize = {
          sectionWidthM: hasSide ? (hol ?? vel ?? 0) : diameterM,
          sectionLengthM: hasSide ? (vel ?? hol ?? 0) : diameterM,
          sectionAngleDeg: Number.isFinite(ang) ? ang : 0,
        };
        const top = Number(propValue(props, ['mos_hsl']));
        const bottom = Number(propValue(props, ['lms_hsl']));
        const topRaw = propValue(props, ['mos_hsl']);
        const bottomRaw = propValue(props, ['lms_hsl']);
        if (
          topRaw != null &&
          bottomRaw != null &&
          String(topRaw).trim() !== '' &&
          String(bottomRaw).trim() !== '' &&
          Number.isFinite(top) &&
          Number.isFinite(bottom) &&
          top > 0 &&
          bottom > 0
        ) {
          const bodyH = top - bottom;
          if (bodyH > 0 && bodyH <= 20) {
            depthM = bodyH;
            sewerShape = { ...sewerShape, topElevM: top, bottomElevM: bottom };
          }
        }
      }
      if (depthCol) {
        const d = parseDepthMeters(row.pip_dep);
        if (d != null) depthM = Math.max(0, d);
        else depthM = def.table === 'swl_spot_ps' ? 0 : def.defaultDisplayDepthM;
      } else if (!def.fromGround) {
        depthM = def.defaultDisplayDepthM;
      }

      // 변류시설: 상수관로와 1m 안에서 겹치면 관로 중심에 두고, 높이는 관경보다 약간 크게.
      let valveBodyHeightM: number | undefined;
      if (def.table === 'wtl_valv_ps') {
        const hit = overlappingWaterPipe(xy[0], xy[1], waterPipes, overlapProj);
        if (hit && hit.depthM > 0) {
          depthM = hit.depthM;
          valveBodyHeightM = hit.diameterM + VALVE_OVER_PIPE_M;
        }
      }

      if (def.table === 'swl_bssb_ps' && depthM <= 0) {
        depthM = def.defaultDisplayDepthM;
      }

      // 토구: 가로·세로·내경·토구표고. 수직관은 만들지 않는다.
      let spewShape: ReturnType<typeof spewBodyShape> | null = null;
      if (def.table === 'swl_spew_ps') {
        spewShape = spewBodyShape(props ?? {});
        diameterM = spewShape.diameterM;
        depthM = spewShape.depthM;
      }

      let riserToDepthM: number | undefined;
      let riserColor: string | undefined;
      let riserLayer: string | undefined;
      if (def.table === 'swl_spot_ps' || def.table === 'swl_bssb_ps') {
        if (def.table === 'swl_bssb_ps' && depthM <= 0) depthM = def.defaultDisplayDepthM;
        const code = String(row.style_code ?? '').trim().toUpperCase();
        const wantSba =
          code === 'SBD002'
            ? 'SBA004'
            : def.table === 'swl_spot_ps' &&
                (code === 'SBD001' || code === 'SBD003' || code === 'SBD900' || code === 'SBD901')
              ? 'SBA003'
              : '';
        if (wantSba) {
          let meterToProj = 1;
          const latRad = 2 * Math.atan(Math.exp(xy[1] / 6378137)) - Math.PI / 2;
          const cosLat = Math.cos(latRad);
          if (Number.isFinite(cosLat) && cosLat >= 0.2) meterToProj = 1 / cosLat;
          const drawnConnDepth = touchingPipeDepthM(
            xy[0],
            xy[1],
            connPipes.filter((p) => p.saaCde === wantSba),
            1 * meterToProj
          );
          const hit =
            drawnConnDepth != null
              ? { depthM: drawnConnDepth }
              : await fetchConnStartAtSpot(xy[0], xy[1], wantSba, 1 * meterToProj);
          if (hit) {
            const target = hit.depthM;
            if (target > depthM + 0.05) {
              riserToDepthM = target;
              riserColor = wantSba === 'SBA004' ? '#F08B5A' : '#5B93F5';
              riserLayer = '하수연결관';
            }
          } else if (def.table === 'swl_spot_ps') {
            // 2순위: 하수연결관이 없으면 용도가 맞는 하수관거. 우수관은 우수받이, 오수관은 오수받이
            const pipeCodes =
              wantSba === 'SBA004' ? ['SBA004', 'SBA904', 'SBA905'] : ['SBA003', 'SBA906'];
            const pipeDepth =
              touchingPipeDepthM(
                xy[0],
                xy[1],
                mainPipes.filter((p) => pipeCodes.includes(p.saaCde ?? '')),
                1 * meterToProj
              ) ??
              (await fetchNearestSwlPipeLmDepthM(xy[0], xy[1], 1 * meterToProj, pipeCodes));
            if (pipeDepth != null && pipeDepth > depthM + 0.05) {
              riserToDepthM = pipeDepth;
              riserColor = wantSba === 'SBA004' ? '#F08B5A' : '#5B93F5';
              riserLayer = wantSba === 'SBA004' ? '오수관' : '우수관';
            }
          }
        }
      }

      // 급수전계량기: 급수관로와 겹치면 계량기 바닥(지표)에서 그 관로 심도까지 수직관
      if (def.table === 'wtl_meta_ps') {
        let meterToProj = 1;
        const latRad = 2 * Math.atan(Math.exp(xy[1] / 6378137)) - Math.PI / 2;
        const cosLat = Math.cos(latRad);
        if (Number.isFinite(cosLat) && cosLat >= 0.2) meterToProj = 1 / cosLat;
        const hit = await fetchSupplyPipeDepthAtMeter(xy[0], xy[1], 1 * meterToProj);
        if (hit && hit.depthM > 0.05) {
          riserToDepthM = hit.depthM;
          riserColor =
            hit.color || getWtlLayerShapeDef('wtl_sply_ls')?.fallbackColor || '#26A3D1';
        }
      }

      const labelRaw = row.ftr_idn != null ? String(row.ftr_idn).trim() : '';
      const styleCode =
        row.style_code != null ? String(row.style_code).trim().toUpperCase() : '';

      pts.push(xy);
      manholes.push({
        id: `${def.table}-${manholes.length}`,
        label: labelRaw || undefined,
        color: layerColor,
        x3857: xy[0],
        y3857: xy[1],
        diameterM,
        depthM,
        ...(valveBodyHeightM != null ? { bodyHeightM: valveBodyHeightM } : {}),
        styleCode: styleCode || undefined,
        props,
        fieldsTable: def.table,
        ogcFid: ogcFidFromRow(row, props),
        ...(def.table === 'swl_spot_ps' ? spotBodyShape(props ?? {}) : {}),
        ...(spewShape
          ? {
              widthM: spewShape.widthM,
              lengthM: spewShape.lengthM,
              circular: spewShape.circular,
              angleDeg: spewShape.angleDeg,
              ...(spewShape.topElevM != null && spewShape.bottomElevM != null
                ? { topElevM: spewShape.topElevM, bottomElevM: spewShape.bottomElevM }
                : {}),
            }
          : {}),
        ...sewerShape,
        ...sewerSectionSize,
        ...(riserToDepthM != null ? { riserToDepthM, riserColor, riserLayer } : {}),
      });
    }

    try {
      const surfaces = await fetchSurfaceElevIdwAtPoints3857(pts);
      for (let i = 0; i < manholes.length; i++) {
        const elev = surfaces[i];
        if (elev != null) manholes[i].surfaceElevM = elev;
      }
    } catch {
      /* ignore */
    }

    if (params?.blendDigitalMap) await blendPointSurfaceElevations(manholes);
    return { success: true, manholes };
  } catch (e) {
    return {
      success: false,
      manholes: [],
      error: e instanceof Error ? e.message : `${def.label} 조회 오류`,
    };
  }
}

export type ElevationAlongPoint = {
  distM: number;
  elevM: number;
  x3857: number;
  y3857: number;
};

/** 라인 좌표를 거리 비율로 샘플링 (EPSG:3857, 지표 m 근사) */
function sampleCoordsAlongLine3857(
  coords: [number, number][],
  sampleCount: number
): ElevationAlongPoint[] {
  if (coords.length < 2) return [];
  const n = Math.max(2, Math.min(80, Math.floor(sampleCount) || 24));
  const midY = coords.reduce((s, c) => s + c[1], 0) / coords.length;
  let meterToProj = 1;
  {
    const latRad = 2 * Math.atan(Math.exp(midY / 6378137)) - Math.PI / 2;
    const cosLat = Math.cos(latRad);
    if (Number.isFinite(cosLat) && cosLat >= 0.2) meterToProj = 1 / cosLat;
  }
  const segLens: number[] = [];
  let total = 0;
  for (let i = 1; i < coords.length; i++) {
    const dx = coords[i]![0] - coords[i - 1]![0];
    const dy = coords[i]![1] - coords[i - 1]![1];
    const len = Math.hypot(dx, dy) / meterToProj;
    segLens.push(len);
    total += len;
  }
  const out: ElevationAlongPoint[] = [];
  for (let i = 0; i < n; i++) {
    const target = total * (i / (n - 1));
    let walked = 0;
    let x = coords[0]![0];
    let y = coords[0]![1];
    for (let s = 0; s < segLens.length; s++) {
      const len = segLens[s]!;
      if (walked + len >= target || s === segLens.length - 1) {
        const t = len > 0 ? Math.min(1, (target - walked) / len) : 0;
        x = coords[s]![0] + (coords[s + 1]![0] - coords[s]![0]) * t;
        y = coords[s]![1] + (coords[s + 1]![1] - coords[s]![1]) * t;
        break;
      }
      walked += len;
    }
    out.push({ distM: target, elevM: NaN, x3857: x, y3857: y });
  }
  return out;
}

/**
 * 절단선(EPSG:3857)을 따라 등고 보간 고도 샘플.
 * 관망조회 횡·종단면도 지반고용.
 */
export async function getElevationAlongLine(params: {
  coords3857?: [number, number][] | number[][];
  sampleCount?: number;
}): Promise<{
  success: boolean;
  points: ElevationAlongPoint[];
  totalLengthM: number;
  error?: string;
}> {
  const raw = Array.isArray(params?.coords3857) ? params.coords3857 : [];
  const coords: [number, number][] = [];
  for (const p of raw) {
    if (!Array.isArray(p) || p.length < 2) continue;
    const x = Number(p[0]);
    const y = Number(p[1]);
    if (Number.isFinite(x) && Number.isFinite(y)) coords.push([x, y]);
  }
  if (coords.length < 2) {
    return { success: false, points: [], totalLengthM: 0, error: '라인이 올바르지 않습니다' };
  }

  const elevExists = await tableExists(ELEVATION_SCHEMA, ELEVATION_TABLE);
  if (!elevExists) {
    return { success: false, points: [], totalLengthM: 0, error: '고도 관련 데이터가 없습니다' };
  }

  const samples = sampleCoordsAlongLine3857(coords, Number(params?.sampleCount) || 24);
  if (!samples.length) {
    return { success: false, points: [], totalLengthM: 0, error: '샘플을 만들지 못했습니다' };
  }

  try {
    const samplePts = samples.map((s) => [s.x3857, s.y3857] as [number, number]);
    const contourElevs = await fetchSurfaceElevIdwAtPoints3857(samplePts);
    const elevs = await blendContourElevationsWithDigitalMapSpots(samplePts, contourElevs);
    const points: ElevationAlongPoint[] = [];
    for (let i = 0; i < samples.length; i++) {
      const elev = elevs[i];
      if (elev == null || !Number.isFinite(elev)) continue;
      points.push({ ...samples[i]!, elevM: elev });
    }
    if (!points.length) {
      return { success: false, points: [], totalLengthM: 0, error: '라인 위 고도를 읽지 못했습니다' };
    }
    return {
      success: true,
      points,
      totalLengthM: samples[samples.length - 1]?.distM ?? 0,
    };
  } catch (e) {
    return {
      success: false,
      points: [],
      totalLengthM: 0,
      error: e instanceof Error ? e.message : '라인 고도 조회 오류',
    };
  }
}

/**
 * 관망조회 단면도 — 절단선 버퍼 내 관로·점시설 + 라인 등고.
 */
/** 단면도 — 절단선 위치의 급수구역·분구·블록 명칭 */
export type WtlSectionSupplyAreas = {
  zoneName: string | null;
  subzoneName: string | null;
  blockName: string | null;
};

type SupplyAreaRole = string;

/** 하수 면형 레이어 — 단면도 하단 구간 표시 */
const SEWER_SECTION_AREAS: Array<{
  table: string;
  label: string;
  nameCols: string[];
  idCols: string[];
}> = [
  { table: 'swl_aodp_as', label: '처리구역', nameCols: ['adp_nam'], idCols: ['ftr_idn', 'ogc_fid'] },
  { table: 'swl_dodp_as', label: '처리분구', nameCols: ['ddp_nam'], idCols: ['ftr_idn', 'ogc_fid'] },
  { table: 'swl_aodr_as', label: '배수구역', nameCols: ['adr_nam'], idCols: ['ftr_idn', 'ogc_fid'] },
  { table: 'swl_dodr_as', label: '배수분구', nameCols: ['ddr_nam'], idCols: ['ftr_idn', 'ogc_fid'] },
  { table: 'swl_pipe_as', label: '면형하수관거', nameCols: [], idCols: ['ftr_idn', 'ogc_fid'] },
  { table: 'swl_bssb_as', label: '배수설비구역', nameCols: ['cons_name'], idCols: ['ftr_cde', 'ogc_fid'] },
];

function sewerSectionAreaOf(table: string) {
  const t = String(table ?? '').trim().toLowerCase();
  return (
    SEWER_SECTION_AREAS.find(
      (a) => t === a.table || t.endsWith(`_${a.table}`)
    ) ?? null
  );
}

function supplyAreaRoleOfTable(table: string): SupplyAreaRole | null {
  const t = String(table ?? '')
    .trim()
    .toLowerCase();
  if (!t) return null;
  if (t === 'wtl_wtsba_as' || t.endsWith('_wtl_wtsba_as')) return 'block';
  if (t === 'wtl_wtssa_as' || t.endsWith('_wtl_wtssa_as')) return 'subzone';
  if (t === 'wtl_wtsa_as' || t.endsWith('_wtl_wtsa_as')) return 'zone';
  return sewerSectionAreaOf(t)?.table ?? null;
}

function supplyAreaNameColumn(role: SupplyAreaRole): string {
  if (role === 'zone') return 'wsg_nam';
  if (role === 'subzone') return 'wsb_nam';
  return 'wbb_nam';
}

/** 하수 면형은 테두리가 흰색인 경우가 있어 면 채움색을 구간 색으로 사용 */
function supplyAreaBandColor(table: string): string {
  if (sewerSectionAreaOf(table)) {
    const fill = readGeoServerCssFillColor(table);
    if (fill && !/^#(?:fff|ffffff)$/i.test(fill)) return fill;
  }
  const line = readWtlLayerLineColor(table, '#888888');
  if (sewerSectionAreaOf(table) && /^#(?:fff|ffffff)$/i.test(line)) {
    return '#888888';
  }
  return line;
}

/** 구간 명칭 SQL — 하수 면형은 이름이 없으면 관리번호, 그것도 없으면 레이어명 */
async function supplyAreaNameExpr(
  table: string,
  role: SupplyAreaRole
): Promise<string> {
  const sewer = sewerSectionAreaOf(table);
  if (!sewer) {
    const col =
      (await resolveLayerColumnName(table, [supplyAreaNameColumn(role)])) ??
      supplyAreaNameColumn(role);
    return `t.${quoteIdent(col)}`;
  }
  const parts: string[] = [];
  for (const cand of [...sewer.nameCols, ...sewer.idCols]) {
    const col = await resolveLayerColumnName(table, [cand]);
    if (col) parts.push(`NULLIF(trim(t.${quoteIdent(col)}::text), '')`);
  }
  parts.push(`'${sewer.label.replace(/'/g, "''")}'`);
  return `COALESCE(${parts.join(', ')})`;
}

/** 단면도 X축 하단 — 급수구역·분구·블록 구간 밴드 */
export type WtlSectionSupplyBandSegment = {
  role: SupplyAreaRole;
  /** 행 이름 — 하수 면형 레이어명 */
  roleLabel?: string;
  /** 표시명 (구역/분구/블록명) */
  name: string;
  fromM: number;
  toM: number;
  /** 레이어 stroke 색 */
  color: string;
};

/** 종단 — 표고별 구역·분구·블록 구성 비율(띠 격자 2D 집계) */
export type WtlSectionSupplyElevSeg = {
  name: string;
  color: string;
  pct: number;
};
export type WtlSectionSupplyElevRow = {
  elevM: number;
  role: SupplyAreaRole;
  roleLabel?: string;
  segs: WtlSectionSupplyElevSeg[];
};

function supplyElevStepsOf(ymin: number, ymax: number): number[] {
  const lo = Math.min(ymin, ymax);
  const hi = Math.max(ymin, ymax);
  const span = Math.max(hi - lo, 1);
  const step = span > 40 ? 10 : span > 20 ? 5 : span > 10 ? 2 : 1;
  const start = Math.ceil(lo / step) * step;
  const out: number[] = [];
  for (let e = start; e <= hi + 1e-6; e += step) out.push(Number(e.toFixed(4)));
  if (!out.length) {
    out.push(Number(lo.toFixed(2)), Number(hi.toFixed(2)));
  }
  return out;
}

/** 격자 점마다 급수 폴리곤 명칭 1건 */
async function lookupSupplyNamesAtPoints3857(
  pts: [number, number][],
  table: string,
  nameCol: string,
  geomCol: string,
  srid: number
): Promise<(string | null)[]> {
  const out: (string | null)[] = pts.map(() => null);
  if (!pts.length) return out;
  const valuesSql = pts
    .map(
      (p, idx) =>
        `(${idx}::integer, ${p[0]}::double precision, ${p[1]}::double precision)`
    )
    .join(',\n');
  const safeTable = table.replace(/"/g, '""');
  const safeGeom = geomCol.replace(/"/g, '""');
  try {
    const res = await db.execute(
      sql.raw(
        `WITH pts AS (
           SELECT * FROM (VALUES ${valuesSql}) AS t(idx, x, y)
         )
         SELECT p.idx,
                NULLIF(trim(hit.nam::text), '') AS nam
         FROM pts p
         LEFT JOIN LATERAL (
           SELECT ${nameCol} AS nam
           FROM layer."${safeTable}" t
           WHERE t."${safeGeom}" IS NOT NULL
             AND ST_Intersects(
               ${geomStamped(`t."${safeGeom}"`, srid)},
               ST_Transform(ST_SetSRID(ST_MakePoint(p.x, p.y), 3857), ${srid})
             )
           ORDER BY ST_Distance(
             ${geomStamped(`t."${safeGeom}"`, srid)},
             ST_Transform(ST_SetSRID(ST_MakePoint(p.x, p.y), 3857), ${srid})
           )
           LIMIT 1
         ) hit ON true
         ORDER BY p.idx`
      )
    );
    for (const raw of res.rows ?? []) {
      const row = raw as { idx?: number; nam?: string | null };
      const idx = Number(row.idx);
      if (!Number.isFinite(idx) || idx < 0 || idx >= out.length) continue;
      const nam = String(row.nam ?? '').trim();
      out[idx] = nam || null;
    }
  } catch {
    /* keep nulls */
  }
  return out;
}

/**
 * 종단 띠(깊이×절단방향) 격자에서 표고 e 이상인 칸만 모아
 * 구역·분구·블록 명칭 비율을 계산.
 */
async function buildSupplyElevCompositionFromGrid(params: {
  queryPts: [number, number][];
  elevs: (number | null)[];
  elevMin: number;
  elevMax: number;
  supplyAreaTables: string[];
}): Promise<WtlSectionSupplyElevRow[]> {
  const { queryPts, elevs, supplyAreaTables } = params;
  if (!queryPts.length || queryPts.length !== elevs.length) return [];
  const elevSteps = supplyElevStepsOf(params.elevMin, params.elevMax);
  if (!elevSteps.length) return [];

  const out: WtlSectionSupplyElevRow[] = [];
  const seenRole = new Set<SupplyAreaRole>();
  for (const rawTable of supplyAreaTables) {
    const table = String(rawTable ?? '')
      .trim()
      .toLowerCase();
    const role = supplyAreaRoleOfTable(table);
    if (!role || seenRole.has(role)) continue;
    seenRole.add(role);
    if (!(await tableExists('layer', table))) continue;
    const meta = await getGeomMeta('layer', table);
    if (!meta) continue;
    const names = await lookupSupplyNamesAtPoints3857(
      queryPts,
      table,
      await supplyAreaNameExpr(table, role),
      meta.geomCol,
      meta.srid
    );
    const color = supplyAreaBandColor(table);
    for (const elevM of elevSteps) {
      const acc = new Map<string, number>();
      let total = 0;
      for (let i = 0; i < elevs.length; i++) {
        const e = elevs[i];
        if (e == null || !Number.isFinite(e) || e < elevM - 1e-6) continue;
        const nam = names[i];
        if (!nam) continue;
        total += 1;
        acc.set(nam, (acc.get(nam) ?? 0) + 1);
      }
      if (total < 1) continue;
      const segs = [...acc.entries()]
        .map(([name, n]) => ({
          name,
          color,
          pct: (n / total) * 100,
        }))
        .sort((a, b) => b.pct - a.pct || a.name.localeCompare(b.name, 'ko'));
      if (!segs.length) continue;
      out.push({
        elevM,
        role,
        roleLabel: sewerSectionAreaOf(table)?.label,
        segs,
      });
    }
  }
  out.sort((a, b) => a.elevM - b.elevM || a.role.localeCompare(b.role));
  return out;
}

/**
 * 샘플 점열을 따라 급수구역·분구·블록 연속 구간 조회.
 * 동일 명칭이 이어지면 하나의 세그먼트로 병합.
 */
async function lookupSupplyAreaBandsAlongSamples(
  samples: { distM: number; x3857: number; y3857: number }[],
  supplyAreaTables: string[]
): Promise<WtlSectionSupplyBandSegment[]> {
  const out: WtlSectionSupplyBandSegment[] = [];
  if (samples.length < 1 || supplyAreaTables.length === 0) return out;

  const pts = samples.filter(
    (s) =>
      Number.isFinite(s.distM) &&
      Number.isFinite(s.x3857) &&
      Number.isFinite(s.y3857)
  );
  if (!pts.length) return out;

  const valuesSql = pts
    .map(
      (p, idx) =>
        `(${idx}::integer, ${p.distM}::double precision, ${p.x3857}::double precision, ${p.y3857}::double precision)`
    )
    .join(',\n');

  const seenRole = new Set<SupplyAreaRole>();
  for (const rawTable of supplyAreaTables) {
    const table = String(rawTable ?? '')
      .trim()
      .toLowerCase();
    const role = supplyAreaRoleOfTable(table);
    if (!role || seenRole.has(role)) continue;
    seenRole.add(role);
    if (!(await tableExists('layer', table))) continue;
    const meta = await getGeomMeta('layer', table);
    if (!meta) continue;
    const safeTable = table.replace(/"/g, '""');
    const safeGeom = meta.geomCol.replace(/"/g, '""');
    const nameExpr = await supplyAreaNameExpr(table, role);
    const srid = meta.srid;
    const color = supplyAreaBandColor(table);

    try {
      const res = await db.execute(
        sql.raw(
          `WITH pts AS (
             SELECT * FROM (VALUES ${valuesSql}) AS t(idx, dist_m, x, y)
           )
           SELECT p.idx, p.dist_m,
                  NULLIF(trim(hit.nam::text), '') AS nam
           FROM pts p
           LEFT JOIN LATERAL (
             SELECT ${nameExpr} AS nam
             FROM layer."${safeTable}" t
             WHERE t."${safeGeom}" IS NOT NULL
               AND ST_Intersects(
                 ${geomStamped(`t."${safeGeom}"`, srid)},
                 ST_Transform(ST_SetSRID(ST_MakePoint(p.x, p.y), 3857), ${srid})
               )
             ORDER BY ST_Distance(
               ${geomStamped(`t."${safeGeom}"`, srid)},
               ST_Transform(ST_SetSRID(ST_MakePoint(p.x, p.y), 3857), ${srid})
             )
             LIMIT 1
           ) hit ON true
           ORDER BY p.idx`
        )
      );

      type Row = { idx?: number; dist_m?: number; nam?: string | null };
      const rows = (res.rows ?? []) as Row[];
      let cur: { name: string; fromM: number; toM: number } | null = null;
      const flush = () => {
        if (!cur || !cur.name) return;
        out.push({
          role,
          roleLabel: sewerSectionAreaOf(table)?.label,
          name: cur.name,
          fromM: cur.fromM,
          toM: Math.max(cur.fromM, cur.toM),
          color,
        });
        cur = null;
      };
      for (const row of rows) {
        const dist = Number(row.dist_m);
        const nam = String(row.nam ?? '').trim();
        if (!Number.isFinite(dist)) continue;
        if (!nam) {
          flush();
          continue;
        }
        if (!cur) {
          cur = { name: nam, fromM: dist, toM: dist };
        } else if (cur.name === nam) {
          cur.toM = dist;
        } else {
          flush();
          cur = { name: nam, fromM: dist, toM: dist };
        }
      }
      flush();
    } catch {
      /* skip table */
    }
  }

  // 점 샘플이면 최소 폭 부여 (절단선 스타일 보이게)
  for (const seg of out) {
    if (seg.toM - seg.fromM < 0.05) {
      const mid = (seg.fromM + seg.toM) / 2;
      seg.fromM = mid - 0.25;
      seg.toM = mid + 0.25;
    }
  }
  return out;
}

/**
 * 절단선 중점에서 켜진 급수구역·분구·블록 명칭 조회.
 */
async function lookupSupplyAreasAtLineMid(
  coords: [number, number][],
  supplyAreaTables: string[]
): Promise<WtlSectionSupplyAreas> {
  const out: WtlSectionSupplyAreas = {
    zoneName: null,
    subzoneName: null,
    blockName: null,
  };
  if (coords.length < 2 || supplyAreaTables.length === 0) return out;

  const midIdx = Math.floor((coords.length - 1) / 2);
  const a = coords[midIdx]!;
  const b = coords[Math.min(midIdx + 1, coords.length - 1)]!;
  const mx = (a[0] + b[0]) / 2;
  const my = (a[1] + b[1]) / 2;
  if (!Number.isFinite(mx) || !Number.isFinite(my)) return out;

  const seenRole = new Set<SupplyAreaRole>();
  for (const rawTable of supplyAreaTables) {
    const table = String(rawTable ?? '')
      .trim()
      .toLowerCase();
    const role = supplyAreaRoleOfTable(table);
    if (!role || seenRole.has(role)) continue;
    seenRole.add(role);
    if (!(await tableExists('layer', table))) continue;
    const meta = await getGeomMeta('layer', table);
    if (!meta) continue;
    const nameExpr = await supplyAreaNameExpr(table, role);
    const safeTable = table.replace(/"/g, '""');
    const safeGeom = meta.geomCol.replace(/"/g, '""');
    const srid = meta.srid;
    try {
      const res = await db.execute(
        sql.raw(
          `SELECT NULLIF(trim((${nameExpr})::text), '') AS nam
           FROM layer."${safeTable}" t
           WHERE t."${safeGeom}" IS NOT NULL
             AND ST_Intersects(
               ${geomStamped(`t."${safeGeom}"`, srid)},
               ST_Transform(ST_SetSRID(ST_MakePoint(${mx}, ${my}), 3857), ${srid})
             )
           ORDER BY ST_Distance(
             ${geomStamped(`t."${safeGeom}"`, srid)},
             ST_Transform(ST_SetSRID(ST_MakePoint(${mx}, ${my}), 3857), ${srid})
           )
           LIMIT 1`
        )
      );
      const nam = String(
        (res.rows?.[0] as { nam?: unknown } | undefined)?.nam ?? ''
      ).trim();
      if (!nam) continue;
      if (role === 'zone') out.zoneName = nam;
      else if (role === 'subzone') out.subzoneName = nam;
      else out.blockName = nam;
    } catch {
      /* skip table */
    }
  }
  return out;
}

/**
 * 종단(깊이축) — 절단선 중심 ±halfWidth 띠의 옆면 방향으로 표고 샘플.
 * distM: 0…2×halfWidth (절단선=halfWidth). groundMin/Max는 각 깊이에서 LINE 방향 격자 표고.
 */
async function sampleElevationAlongDepthAxis(params: {
  coords: [number, number][];
  halfWidthM: number;
  sampleCount?: number;
}): Promise<{
  success: boolean;
  ground: ElevationAlongPoint[];
  groundMin: ElevationAlongPoint[];
  groundMax: ElevationAlongPoint[];
  totalLengthM: number;
  /** 표고·급수 2D 집계용 격자 */
  gridPts?: [number, number][];
  gridElevs?: (number | null)[];
  error?: string;
}> {
  const coords = params.coords;
  let ax = coords[0]![0];
  let ay = coords[0]![1];
  let bx = coords[coords.length - 1]![0];
  let by = coords[coords.length - 1]![1];
  if (bx < ax || (bx === ax && by < ay)) {
    ;[ax, ay, bx, by] = [bx, by, ax, ay];
  }
  const midY = (ay + by) / 2;
  let meterToProj = 1;
  {
    const latRad = 2 * Math.atan(Math.exp(midY / 6378137)) - Math.PI / 2;
    const cosLat = Math.cos(latRad);
    if (Number.isFinite(cosLat) && cosLat >= 0.2) meterToProj = 1 / cosLat;
  }
  let dx = bx - ax;
  let dy = by - ay;
  const lenProj = Math.hypot(dx, dy);
  if (lenProj < 1e-6) {
    return {
      success: false,
      ground: [],
      groundMin: [],
      groundMax: [],
      totalLengthM: 0,
      gridPts: [],
      gridElevs: [],
      error: '라인이 올바르지 않습니다',
    };
  }
  dx /= lenProj;
  dy /= lenProj;
  const perpX = -dy;
  const perpY = dx;
  const halfLenM = lenProj / meterToProj / 2;
  const halfWidthM = Math.max(1, params.halfWidthM);
  const depthSpanM = halfWidthM * 2;
  const midX = (ax + bx) / 2;
  const midY2 = (ay + by) / 2;

  const depthN = Math.max(3, Math.min(40, Math.floor(Number(params.sampleCount) || 24)));
  const alongN = Math.max(3, Math.min(16, Math.floor(halfLenM / 2) + 3));

  const queryPts: [number, number][] = [];
  /** depthIdx → along 샘플 시작 인덱스 */
  const rowStarts: number[] = [];
  for (let di = 0; di < depthN; di++) {
    rowStarts.push(queryPts.length);
    const vM = -halfWidthM + (depthSpanM * di) / (depthN - 1);
    for (let ai = 0; ai < alongN; ai++) {
      const uM = -halfLenM + ((2 * halfLenM) * ai) / (alongN - 1);
      const x = midX + dx * uM * meterToProj + perpX * vM * meterToProj;
      const y = midY2 + dy * uM * meterToProj + perpY * vM * meterToProj;
      queryPts.push([x, y]);
    }
  }

  const elevExists = await tableExists(ELEVATION_SCHEMA, ELEVATION_TABLE);
  if (!elevExists) {
    return {
      success: false,
      ground: [],
      groundMin: [],
      groundMax: [],
      totalLengthM: depthSpanM,
      gridPts: [],
      gridElevs: [],
      error: '고도 관련 데이터가 없습니다',
    };
  }

  try {
    const contourElevs = await fetchSurfaceElevIdwAtPoints3857(queryPts);
    const elevs = await blendContourElevationsWithDigitalMapSpots(queryPts, contourElevs);
    const ground: ElevationAlongPoint[] = [];
    const groundMin: ElevationAlongPoint[] = [];
    const groundMax: ElevationAlongPoint[] = [];
    const midAlong = Math.floor((alongN - 1) / 2);
    const gridElevs: (number | null)[] = elevs.map((e) =>
      e != null && Number.isFinite(e) ? e : null
    );

    for (let di = 0; di < depthN; di++) {
      const distM = (depthSpanM * di) / (depthN - 1);
      const row0 = rowStarts[di]!;
      let minE = Infinity;
      let maxE = -Infinity;
      let midElev = NaN;
      let midX3857 = queryPts[row0 + midAlong]![0];
      let midY3857 = queryPts[row0 + midAlong]![1];

      for (let ai = 0; ai < alongN; ai++) {
        const elev = elevs[row0 + ai];
        if (elev == null || !Number.isFinite(elev)) continue;
        if (elev < minE) minE = elev;
        if (elev > maxE) maxE = elev;
        if (ai === midAlong) {
          midElev = elev;
          midX3857 = queryPts[row0 + ai]![0];
          midY3857 = queryPts[row0 + ai]![1];
        }
      }
      if (!Number.isFinite(minE) || !Number.isFinite(maxE)) continue;
      if (!Number.isFinite(midElev)) midElev = (minE + maxE) / 2;

      ground.push({ distM, elevM: midElev, x3857: midX3857, y3857: midY3857 });
      groundMin.push({
        distM,
        elevM: minE,
        x3857: midX3857,
        y3857: midY3857,
      });
      groundMax.push({
        distM,
        elevM: maxE,
        x3857: midX3857,
        y3857: midY3857,
      });
    }

    if (!ground.length) {
      return {
        success: false,
        ground: [],
        groundMin: [],
        groundMax: [],
        totalLengthM: depthSpanM,
        gridPts: queryPts,
        gridElevs,
        error: '깊이축 고도를 읽지 못했습니다',
      };
    }
    return {
      success: true,
      ground,
      groundMin,
      groundMax,
      totalLengthM: depthSpanM,
      gridPts: queryPts,
      gridElevs,
    };
  } catch (e) {
    return {
      success: false,
      ground: [],
      groundMin: [],
      groundMax: [],
      totalLengthM: depthSpanM,
      gridPts: [],
      gridElevs: [],
      error: e instanceof Error ? e.message : '깊이축 고도 조회 오류',
    };
  }
}

export async function getWtlNetworkSectionData(params: {
  coords3857?: [number, number][] | number[][];
  /** 종단·시설 조회용 사각형 깊이(m). 횡단 시설도 동일 버퍼 사용 */
  halfWidthM?: number;
  /**
   * along: 절단선 진행 거리 등고(횡단·기존).
   * depth: 옆면(깊이축) 등고 + min/max 격자(종단).
   */
  profileAxis?: 'along' | 'depth';
  sampleCount?: number;
  lineTables?: string[];
  pointTables?: string[];
  /** 켜진 급수구역·분구·블록 테이블(정의명) — 단면도 좌측 위치 표기용 */
  supplyAreaTables?: string[];
}): Promise<{
  success: boolean;
  ground: ElevationAlongPoint[];
  /** 종단(depth) — 깊이 스테이션별 격자 최소 표고 */
  groundMin?: ElevationAlongPoint[];
  /** 종단(depth) — 깊이 스테이션별 격자 최대 표고 */
  groundMax?: ElevationAlongPoint[];
  totalLengthM: number;
  pipes: WtlPipeInExtent[];
  points: WtlManholeInExtent[];
  polygon3857: [number, number][];
  supplyAreas: WtlSectionSupplyAreas;
  /** X축 하단 밴드 — 구역·분구·블록 구간(켜진 테이블만) */
  supplyAreaBands?: WtlSectionSupplyBandSegment[];
  /** 종단(depth) — 표고별 구역·분구·블록 구성 비율(띠 격자 2D) */
  supplyElevComposition?: WtlSectionSupplyElevRow[];
  error?: string;
}> {
  const raw = Array.isArray(params?.coords3857) ? params.coords3857 : [];
  const coords: [number, number][] = [];
  for (const p of raw) {
    if (!Array.isArray(p) || p.length < 2) continue;
    const x = Number(p[0]);
    const y = Number(p[1]);
    if (Number.isFinite(x) && Number.isFinite(y)) coords.push([x, y]);
  }
  const emptySupply: WtlSectionSupplyAreas = {
    zoneName: null,
    subzoneName: null,
    blockName: null,
  };
  if (coords.length < 2) {
    return {
      success: false,
      ground: [],
      totalLengthM: 0,
      pipes: [],
      points: [],
      polygon3857: [],
      supplyAreas: emptySupply,
      error: '라인이 올바르지 않습니다',
    };
  }

  const halfWidthM = Math.max(1, Math.min(50, Number(params?.halfWidthM) || 5));
  const profileAxis = params?.profileAxis === 'depth' ? 'depth' : 'along';
  const start = coords[0]!;
  const end = coords[coords.length - 1]!;
  const midY = (start[1] + end[1]) / 2;
  let meterToProj = 1;
  {
    const latRad = 2 * Math.atan(Math.exp(midY / 6378137)) - Math.PI / 2;
    const cosLat = Math.cos(latRad);
    if (Number.isFinite(cosLat) && cosLat >= 0.2) meterToProj = 1 / cosLat;
  }
  let dx = end[0] - start[0];
  let dy = end[1] - start[1];
  const len = Math.hypot(dx, dy);
  const polygon3857: [number, number][] = [];
  if (len < 1e-6) {
    const h = halfWidthM * meterToProj;
    polygon3857.push(
      [start[0] - h, start[1] - h],
      [start[0] + h, start[1] - h],
      [start[0] + h, start[1] + h],
      [start[0] - h, start[1] + h],
      [start[0] - h, start[1] - h]
    );
  } else {
    dx /= len;
    dy /= len;
    const depthProj = halfWidthM * meterToProj;
    const ox = -dy * depthProj;
    const oy = dx * depthProj;
    // ThreeJs·지도 사각형과 동일 — 절단선 중심 ±halfWidth 띠
    const left: [number, number][] = [];
    const right: [number, number][] = [];
    for (const c of coords) {
      left.push([c[0] + ox, c[1] + oy]);
      right.push([c[0] - ox, c[1] - oy]);
    }
    polygon3857.push(...left, ...right.reverse(), left[0]!);
  }

  const elevRes =
    profileAxis === 'depth'
      ? await sampleElevationAlongDepthAxis({
          coords,
          halfWidthM,
          sampleCount: params?.sampleCount,
        })
      : await getElevationAlongLine({
          coords3857: coords,
          sampleCount: params?.sampleCount,
        }).then((r) => ({
          success: r.success,
          ground: r.points,
          groundMin: [] as ElevationAlongPoint[],
          groundMax: [] as ElevationAlongPoint[],
          totalLengthM: r.totalLengthM,
          gridPts: [] as [number, number][],
          gridElevs: [] as (number | null)[],
          error: r.error,
        }));

  const lineTables = [
    ...new Set(
      (Array.isArray(params?.lineTables) ? params.lineTables : [])
        .map((t) => sectionLegendPhysicalQueryTable(String(t ?? '')))
        .filter(Boolean)
    ),
  ];
  const pointTables = [
    ...new Set(
      (Array.isArray(params?.pointTables) ? params.pointTables : [])
        .map((t) => sectionLegendPhysicalQueryTable(String(t ?? '')))
        .filter(Boolean)
    ),
  ];

  const pipes: WtlPipeInExtent[] = [];
  const points: WtlManholeInExtent[] = [];

  for (const table of lineTables) {
    const res = await getWtlLineLayerInExtent({
      polygon3857,
      table,
      srid: 3857,
    });
    if (res.success && res.pipes.length) pipes.push(...res.pipes);
  }
  // 하수연결관·급수관로처럼 서로 다른 관로 레이어가 끝점에서 만나는 경우도 접합
  connectPipeEndpointDepths(pipes);
  for (const table of pointTables) {
    const res = await getWtlPointLayerInExtent({
      polygon3857,
      table,
      srid: 3857,
    });
    if (res.success && res.manholes.length) points.push(...res.manholes);
  }
  await blendPipeSurfaceElevations(pipes);
  await blendPointSurfaceElevations(points);

  const supplyAreaTables = [
    ...new Set(
      (Array.isArray(params?.supplyAreaTables) ? params.supplyAreaTables : [])
        .map((t) => String(t ?? '').trim().toLowerCase())
        .filter(Boolean)
    ),
  ];
  const supplyAreas =
    supplyAreaTables.length > 0
      ? await lookupSupplyAreasAtLineMid(coords, supplyAreaTables)
      : emptySupply;

  const bandSamples = (elevRes.ground ?? [])
    .filter(
      (p) =>
        Number.isFinite(p.distM) &&
        Number.isFinite(p.x3857) &&
        Number.isFinite(p.y3857)
    )
    .map((p) => ({
      distM: p.distM,
      x3857: p.x3857,
      y3857: p.y3857,
    }));
  const supplyAreaBands =
    supplyAreaTables.length > 0 && bandSamples.length > 0
      ? await lookupSupplyAreaBandsAlongSamples(bandSamples, supplyAreaTables)
      : [];

  let supplyElevComposition: WtlSectionSupplyElevRow[] = [];
  if (
    profileAxis === 'depth' &&
    supplyAreaTables.length > 0 &&
    (elevRes.gridPts?.length ?? 0) > 0 &&
    (elevRes.gridElevs?.length ?? 0) > 0
  ) {
    const elevPool = [
      ...(elevRes.groundMin ?? []).map((g) => g.elevM),
      ...(elevRes.groundMax ?? []).map((g) => g.elevM),
    ].filter((e) => Number.isFinite(e));
    const elevMin = elevPool.length ? Math.min(...elevPool) : 0;
    const elevMax = elevPool.length ? Math.max(...elevPool) : elevMin + 1;
    supplyElevComposition = await buildSupplyElevCompositionFromGrid({
      queryPts: elevRes.gridPts ?? [],
      elevs: elevRes.gridElevs ?? [],
      elevMin,
      elevMax,
      supplyAreaTables,
    });
  }

  if (!elevRes.success && !pipes.length && !points.length) {
    return {
      success: false,
      ground: [],
      groundMin: elevRes.groundMin,
      groundMax: elevRes.groundMax,
      totalLengthM: elevRes.totalLengthM || 0,
      pipes: [],
      points: [],
      polygon3857,
      supplyAreas,
      supplyAreaBands,
      supplyElevComposition,
      error: elevRes.error ?? '단면도 데이터를 만들지 못했습니다',
    };
  }

  return {
    success: true,
    ground: elevRes.ground,
    groundMin: profileAxis === 'depth' ? elevRes.groundMin : undefined,
    groundMax: profileAxis === 'depth' ? elevRes.groundMax : undefined,
    totalLengthM: elevRes.totalLengthM,
    pipes,
    points,
    polygon3857,
    supplyAreas,
    supplyAreaBands,
    supplyElevComposition:
      profileAxis === 'depth' ? supplyElevComposition : undefined,
    error: elevRes.success ? undefined : elevRes.error,
  };
}
