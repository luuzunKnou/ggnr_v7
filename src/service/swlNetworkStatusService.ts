/**
 * 하수행정 관망조회 현황 통계 — 레거시 uiseong swlFacility/Pipe/ManhStatistics 대응.
 * 관망조회 listFilter(위치·연도·관경·재질·키워드·bbox·레이어)를 추가 반영.
 */
import fs from 'node:fs';
import path from 'node:path';
import { sql } from 'drizzle-orm';
import db from '@/database/db';
import {
  getWtlNetLayerDef,
  type WtlNetLayerDef,
} from '@/app/(pages)/map/_mapContents/wtlAdmin/networkMap/wtlNetworkLayerCatalog';
import type {
  SwlAreaStatRow,
  SwlManhStatRow,
  SwlMopCdeRawRow,
  SwlStdDipStatRow,
  WtlNetworkStatusListFilter,
} from '@/app/(pages)/map/_mapContents/wtlAdmin/networkMap/wtlNetworkTypes';

function esc(s: string): string {
  return String(s ?? '').replace(/'/g, "''");
}

function num(v: unknown): number {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

function str(v: unknown): string {
  return v == null ? '' : String(v).trim();
}

async function tableExists(schema: string, table: string): Promise<boolean> {
  const res = await db.execute(
    sql.raw(
      `SELECT 1 AS ok FROM information_schema.tables
       WHERE table_schema = '${esc(schema)}' AND table_name = '${esc(table)}' LIMIT 1`
    )
  );
  return (res.rows?.length ?? 0) > 0;
}

type EmdSource = {
  schema: 'layer' | 'public_layer';
  nameExpr: string;
  /** true면 ST_Contains 공간조인, false면 hjd_cde 앞 8자리로 읍면동 배정 */
  hasGeom: boolean;
};

async function resolveEmdNameExpr(schema: string): Promise<string> {
  const res = await db.execute(
    sql.raw(
      `SELECT lower(column_name) AS c FROM information_schema.columns
       WHERE table_schema = '${esc(schema)}' AND table_name = 'emd'`
    )
  );
  const cols = new Set(
    (res.rows ?? []).map((r) => String((r as { c?: string }).c ?? ''))
  );
  for (const name of ['adm_nm', 'emd_nm', 'name']) {
    if (cols.has(name)) {
      return `NULLIF(TRIM(e."${name}"::text), '')`;
    }
  }
  return `e.emd_cd::text`;
}

async function emdHasGeomRows(schema: string): Promise<boolean> {
  try {
    const res = await db.execute(
      sql.raw(
        `SELECT 1 AS ok FROM ${schema}.emd WHERE geom IS NOT NULL AND NOT ST_IsEmpty(geom) LIMIT 1`
      )
    );
    return (res.rows?.length ?? 0) > 0;
  } catch {
    return false;
  }
}

/**
 * 읍면동 소스 — 도형이 있는 스키마 우선(public_layer → layer).
 * layer.emd 만 있고 geom이 비면 예전엔 통계가 전부 0건이 됨.
 */
async function resolveEmdSource(): Promise<EmdSource | null> {
  const order: Array<'public_layer' | 'layer'> = ['public_layer', 'layer'];
  let fallback: EmdSource | null = null;
  for (const schema of order) {
    if (!(await tableExists(schema, 'emd'))) continue;
    const nameExpr = await resolveEmdNameExpr(schema);
    const hasGeom = await emdHasGeomRows(schema);
    if (hasGeom) return { schema, nameExpr, hasGeom: true };
    if (!fallback) fallback = { schema, nameExpr, hasGeom: false };
  }
  return fallback;
}

/** 물리 컬럼 실명(대소문자) — 없으면 null */
async function resolveLayerCol(
  table: string,
  logical: string
): Promise<string | null> {
  const want = logical.toLowerCase();
  try {
    const res = await db.execute(
      sql.raw(
        `SELECT column_name AS c FROM information_schema.columns
         WHERE table_schema = 'layer' AND table_name = '${esc(table)}'
           AND lower(column_name) = '${esc(want)}'
         LIMIT 1`
      )
    );
    const c = str((res.rows?.[0] as { c?: string } | undefined)?.c);
    return c || null;
  } catch {
    return null;
  }
}

function loadMopLabelMap(): Map<string, string> {
  const map = new Map<string, string>();
  try {
    const p = path.join(
      process.cwd(),
      'src',
      'config',
      'defineLayer',
      'codes',
      'field_swl_pipe_lm__MOP_CDE.json'
    );
    const raw = JSON.parse(fs.readFileSync(p, 'utf8')) as Array<{
      define_code_name?: string;
      define_code_kor_name?: string;
    }>;
    for (const row of raw) {
      const k = str(row.define_code_name);
      const v = str(row.define_code_kor_name) || k;
      if (k) map.set(k, v);
    }
  } catch {
    /* ignore */
  }
  return map;
}

function parseListFilter(raw: unknown): WtlNetworkStatusListFilter {
  const src =
    raw && typeof raw === 'object' && !Array.isArray(raw)
      ? (raw as WtlNetworkStatusListFilter)
      : ({} as WtlNetworkStatusListFilter);
  const bbox =
    Array.isArray(src.bbox) && src.bbox.length === 4
      ? src.bbox.map(Number)
      : null;
  return {
    layerKeys: Array.isArray(src.layerKeys)
      ? src.layerKeys.map((k) => str(k)).filter(Boolean)
      : null,
    onlyInView: src.onlyInView === true,
    bbox: bbox && bbox.every((n) => Number.isFinite(n)) ? bbox : null,
    keyword: str(src.keyword),
    yearFrom:
      src.yearFrom != null && Number.isFinite(Number(src.yearFrom))
        ? Number(src.yearFrom)
        : null,
    yearTo:
      src.yearTo != null && Number.isFinite(Number(src.yearTo))
        ? Number(src.yearTo)
        : null,
    diameterFrom:
      src.diameterFrom != null && Number.isFinite(Number(src.diameterFrom))
        ? Number(src.diameterFrom)
        : null,
    diameterTo:
      src.diameterTo != null && Number.isFinite(Number(src.diameterTo))
        ? Number(src.diameterTo)
        : null,
    materials: Array.isArray(src.materials)
      ? src.materials.map((m) => str(m)).filter(Boolean)
      : [],
    emdCode: str(src.emdCode) || null,
    riCode: str(src.riCode) || null,
    supplyBlock: str(src.supplyBlock) || null,
    areaWkts5181: Array.isArray(src.areaWkts5181)
      ? src.areaWkts5181.map((w) => str(w)).filter(Boolean)
      : null,
  };
}

type LayerFlags = {
  pipe: boolean;
  manh: boolean;
  spot: boolean;
  clay: boolean;
  pipeConds: string[];
  manhConds: string[];
  spotConds: string[];
};

function resolveLayerFlags(layerKeys: string[] | null): LayerFlags {
  const keys =
    layerKeys == null
      ? null
      : layerKeys.map((k) => k.toLowerCase()).filter(Boolean);
  const allOn = keys == null;
  const pipeConds: string[] = [];
  const manhConds: string[] = [];
  const spotConds: string[] = [];
  let pipe = false;
  let manh = false;
  let spot = false;
  let clay = false;

  const consider = (key: string, def: WtlNetLayerDef | undefined) => {
    const keyLc = key.toLowerCase();
    const tbl = String(def?.table ?? '').toLowerCase();
    const cond = def?.cond ? `(${def.cond})` : null;
    if (tbl === 'swl_pipe_lm' || keyLc.startsWith('swl_pipe_lm')) {
      pipe = true;
      if (cond) pipeConds.push(cond);
    } else if (tbl === 'swl_manh_ps' || keyLc.startsWith('swl_manh_ps')) {
      manh = true;
      if (cond) manhConds.push(cond);
    } else if (tbl === 'swl_spot_ps' || keyLc.startsWith('swl_spot_ps')) {
      spot = true;
      if (cond) spotConds.push(cond);
    } else if (tbl === 'swl_clay_ps' || keyLc.startsWith('swl_clay_ps')) {
      clay = true;
    }
  };

  if (allOn) {
    // 전체: 물리 테이블 전부 (분할 조건 없음)
    pipe = true;
    manh = true;
    spot = true;
    clay = true;
  } else {
    for (const key of keys!) {
      consider(key, getWtlNetLayerDef(key));
    }
  }

  return { pipe, manh, spot, clay, pipeConds, manhConds, spotConds };
}

/** alias t 기준 — 관로/점형 공통 필터 */
function buildFeatureWheres(
  opts: WtlNetworkStatusListFilter,
  kind: 'pipe' | 'point',
  mopLabels: Map<string, string>
): string[] {
  const wheres: string[] = [];

  if (opts.bbox && opts.bbox.length === 4) {
    const [minX, minY, maxX, maxY] = opts.bbox;
    const env = `ST_Transform(ST_MakeEnvelope(${minX},${minY},${maxX},${maxY},3857), ST_SRID(t.geom))`;
    wheres.push(`(t.geom && ${env} AND ST_Intersects(t.geom, ${env}))`);
  }

  if (kind === 'pipe') {
    if (opts.diameterFrom != null && opts.diameterTo != null) {
      wheres.push(
        `(
          NULLIF(regexp_replace(COALESCE(t.std_dip::text,''), '[^0-9.]', '', 'g'),'') IS NULL
          OR (
            NULLIF(regexp_replace(COALESCE(t.std_dip::text,''), '[^0-9.]', '', 'g'),'') ~ '^[0-9]+(\\.[0-9]+)?$'
            AND NULLIF(regexp_replace(COALESCE(t.std_dip::text,''), '[^0-9.]', '', 'g'),'')::numeric
              BETWEEN ${Number(opts.diameterFrom)} AND ${Number(opts.diameterTo)}
          )
        )`
      );
    }
    if (opts.yearFrom != null && opts.yearTo != null) {
      wheres.push(
        `(
          NULLIF(left(regexp_replace(COALESCE(t.ist_ymd::text,''), '[^0-9]', '', 'g'), 4),'') IS NULL
          OR (
            NULLIF(left(regexp_replace(COALESCE(t.ist_ymd::text,''), '[^0-9]', '', 'g'), 4),'') ~ '^[0-9]{4}$'
            AND NULLIF(left(regexp_replace(COALESCE(t.ist_ymd::text,''), '[^0-9]', '', 'g'), 4),'')::int
              BETWEEN ${Number(opts.yearFrom)} AND ${Number(opts.yearTo)}
          )
        )`
      );
    }
    const mats = opts.materials ?? [];
    if (mats.length > 0) {
      const codeSet = new Set<string>();
      const labelToCodes = new Map<string, string[]>();
      for (const [code, label] of mopLabels) {
        const arr = labelToCodes.get(label) ?? [];
        arr.push(code);
        labelToCodes.set(label, arr);
      }
      for (const m of mats) {
        if (mopLabels.has(m)) codeSet.add(m);
        for (const c of labelToCodes.get(m) ?? []) codeSet.add(c);
        if (m === '기타' || m === '미분류') {
          /* 기타는 상위 코드 제외가 필요하나, 여기선 라벨/코드 직접 매칭만 */
        }
      }
      if (codeSet.size > 0) {
        const list = [...codeSet].map((c) => `'${esc(c)}'`).join(',');
        wheres.push(`NULLIF(TRIM(t.mop_cde::text),'') IN (${list})`);
      }
    }
  } else if (opts.yearFrom != null && opts.yearTo != null) {
    wheres.push(
      `(
        NULLIF(left(regexp_replace(COALESCE(t.ist_ymd::text,''), '[^0-9]', '', 'g'), 4),'') IS NULL
        OR (
          NULLIF(left(regexp_replace(COALESCE(t.ist_ymd::text,''), '[^0-9]', '', 'g'), 4),'') ~ '^[0-9]{4}$'
          AND NULLIF(left(regexp_replace(COALESCE(t.ist_ymd::text,''), '[^0-9]', '', 'g'), 4),'')::int
            BETWEEN ${Number(opts.yearFrom)} AND ${Number(opts.yearTo)}
        )
      )`
    );
  }

  const areaWkts = opts.areaWkts5181 ?? [];
  for (const wkt of areaWkts) {
    const g = `ST_Transform(ST_GeomFromText('${esc(wkt)}', 5181), ST_SRID(t.geom))`;
    wheres.push(`(t.geom && ${g} AND ST_Intersects(t.geom, ${g}))`);
  }

  if (areaWkts.length === 0) {
    const hjdPrefix = str(opts.riCode ?? opts.emdCode).replace(/[^0-9]/g, '');
    if (hjdPrefix) {
      wheres.push(`COALESCE(t.hjd_cde::text,'') LIKE '${esc(hjdPrefix)}%'`);
    }
  }

  const kw = str(opts.keyword);
  if (kw) {
    const like = `%${esc(kw)}%`;
    if (kind === 'pipe') {
      wheres.push(
        `(
          COALESCE(t.ftr_idn::text,'') ILIKE '${like}'
          OR COALESCE(t.mop_cde::text,'') ILIKE '${like}'
          OR COALESCE(t.hjd_cde::text,'') ILIKE '${like}'
        )`
      );
    } else {
      wheres.push(
        `(
          COALESCE(t.ftr_idn::text,'') ILIKE '${like}'
          OR COALESCE(t.hjd_cde::text,'') ILIKE '${like}'
        )`
      );
    }
  }

  return wheres;
}

function andExtra(extra: string[]): string {
  return extra.length > 0 ? ` AND ${extra.join(' AND ')}` : '';
}

function emdNormCte(
  emdSchema: string,
  emdCd: string | null,
  emdNameExpr: string
): string {
  const emdFilter =
    emdCd && /^[0-9]+$/.test(emdCd) ? ` AND e.emd_cd = '${esc(emdCd)}'` : '';
  return `
    emd_norm AS MATERIALIZED (
      SELECT
        e.emd_cd,
        COALESCE(${emdNameExpr}, e.emd_cd::text) AS emd_nm,
        g.geom5181
      FROM ${emdSchema}.emd e
      CROSS JOIN LATERAL (
        SELECT
          ST_CollectionExtract(
            CASE
              WHEN e.geom IS NULL OR ST_IsEmpty(e.geom) THEN NULL
              ELSE
                CASE
                  WHEN ST_IsValid(g0.geom0) THEN g0.geom0
                  ELSE ST_MakeValid(g0.geom0)
                END
            END,
            3
          ) AS geom5181
        FROM (
          SELECT
            CASE
              WHEN e.geom IS NULL THEN NULL
              WHEN ST_SRID(e.geom) = 0 THEN ST_SetSRID(e.geom, 5181)
              WHEN ST_SRID(e.geom) = 5181 THEN e.geom
              ELSE ST_Transform(e.geom, 5181)
            END AS geom0
        ) g0
      ) g
      WHERE g.geom5181 IS NOT NULL
        AND NOT ST_IsEmpty(g.geom5181)
        ${emdFilter}
    )`;
}

function singleEmdFromFilter(opts: WtlNetworkStatusListFilter): string | null {
  const code = str(opts.emdCode).replace(/[^0-9]/g, '');
  if (code.length >= 8) return code.slice(0, 8);
  if (code.length > 0) return code;
  return null;
}

/** bbox 미도착 onlyInView — 빈 결과 대신 범위 조건만 생략 */
function relaxOnlyInViewWithoutBbox(opts: WtlNetworkStatusListFilter) {
  if (opts.onlyInView === true && opts.bbox == null) {
    opts.onlyInView = false;
  }
}

function hjdEmdKeySql(hjdCol: string): string {
  const c = hjdCol.replace(/"/g, '""');
  return `NULLIF(LEFT(regexp_replace(COALESCE(t."${c}"::text,''), '[^0-9]', '', 'g'), 8), '')`;
}

/** 읍면동 코드→이름 맵 */
async function loadEmdNameMap(
  schema: string,
  nameExpr: string
): Promise<Map<string, string>> {
  const map = new Map<string, string>();
  try {
    const res = await db.execute(
      sql.raw(
        `SELECT e.emd_cd::text AS code, COALESCE(${nameExpr}, e.emd_cd::text) AS name
         FROM ${schema}.emd e`
      )
    );
    for (const row of res.rows ?? []) {
      const r = row as { code?: string; name?: string };
      const code = str(r.code);
      if (code) map.set(code, str(r.name) || code);
    }
  } catch {
    /* ignore */
  }
  return map;
}

export type SwlAreaStatsResult = {
  rows: SwlAreaStatRow[];
  available: { pipe: boolean; manh: boolean; spot: boolean; clay: boolean };
};

async function getSwlStatusFacilityAreaByHjd(args: {
  opts: WtlNetworkStatusListFilter;
  emd: EmdSource;
  flags: LayerFlags;
  pipeExtra: string[];
  pointExtra: string[];
  hasPipe: boolean;
  hasManh: boolean;
  hasSpot: boolean;
  hasClay: boolean;
  emdCd: string | null;
}): Promise<SwlAreaStatsResult> {
  const { opts, emd, pipeExtra, pointExtra, hasPipe, hasManh, hasSpot, hasClay, emdCd } =
    args;
  const hjdPipe = hasPipe ? await resolveLayerCol('swl_pipe_lm', 'hjd_cde') : null;
  const hjdManh = hasManh ? await resolveLayerCol('swl_manh_ps', 'hjd_cde') : null;
  const hjdSpot = hasSpot ? await resolveLayerCol('swl_spot_ps', 'hjd_cde') : null;
  const hjdClay = hasClay ? await resolveLayerCol('swl_clay_ps', 'hjd_cde') : null;
  const nameMap = await loadEmdNameMap(emd.schema, emd.nameExpr);
  const emdFilterSql = (alias: string) =>
    emdCd && /^[0-9]+$/.test(emdCd)
      ? ` AND ${alias} LIKE '${esc(emdCd)}%'`
      : '';

  type Acc = SwlAreaStatRow;
  const byEmd = new Map<string, Acc>();
  const ensure = (code: string): Acc => {
    let row = byEmd.get(code);
    if (!row) {
      row = {
        emdCd: code,
        emdNm: nameMap.get(code) ?? code,
        hapLen: 0,
        hapCulvertRect: 0,
        hapCulvertRound: 0,
        hapOpen: 0,
        hapGutter: 0,
        osuLen: 0,
        osuCulvertRect: 0,
        osuCulvertRound: 0,
        osuOpen: 0,
        osuGutter: 0,
        usuLen: 0,
        usuCulvertRect: 0,
        usuCulvertRound: 0,
        usuOpen: 0,
        usuGutter: 0,
        hapManh: 0,
        osuManh: 0,
        usuManh: 0,
        osuInlet: 0,
        usuInlet: 0,
        usuChamber: 0,
      };
      byEmd.set(code, row);
    }
    return row;
  };

  try {
    if (hasPipe && hjdPipe) {
      const keySql = hjdEmdKeySql(hjdPipe);
      const q = `
        SELECT
          COALESCE(${keySql}, '미분류') AS "emdCd",
          NULLIF(TRIM(t.sba_cde::text), '') AS sba_cde,
          NULLIF(TRIM(t.ftr_cde::text), '') AS ftr_cde,
          NULLIF(TRIM(t.for_cde::text), '') AS for_cde,
          COALESCE(NULLIF(TRIM(t.byc_len::text), '')::numeric, 0) AS byc_len
        FROM layer.swl_pipe_lm t
        WHERE t.geom IS NOT NULL
        ${andExtra(pipeExtra)}
        ${emdFilterSql(keySql)}
      `;
      const res = await db.execute(sql.raw(q));
      for (const raw of res.rows ?? []) {
        const r = raw as Record<string, unknown>;
        const code = str(r.emdCd) || '미분류';
        const row = ensure(code);
        const len = num(r.byc_len);
        const sba = str(r.sba_cde);
        const ftr = str(r.ftr_cde);
        const forC = str(r.for_cde);
        const isGutter = [
          'FOR905',
          'FOR909',
          'FOR912',
          'FOR916',
          'FOR927',
          'FOR928',
          'FOR929',
          'FOR933',
          'FOR934',
        ].includes(forC);
        const isHap = sba !== '' && sba !== 'SB001' && sba !== 'SB002';
        if (isHap) {
          row.hapLen += len;
          if (ftr === 'SB001' && forC === 'FOR020' && !isGutter) row.hapCulvertRect += len;
          if (ftr === 'SB001' && forC === 'FOR001' && !isGutter) row.hapCulvertRound += len;
          if (ftr === 'SB002' && !isGutter) row.hapOpen += len;
          if (isGutter) row.hapGutter += len;
        }
        if (sba === 'SBA004') {
          row.osuLen += len;
          if (ftr === 'SB001' && forC === 'FOR020' && !isGutter) row.osuCulvertRect += len;
          if (ftr === 'SB001' && forC === 'FOR001' && !isGutter) row.osuCulvertRound += len;
          if (ftr === 'SB002' && !isGutter) row.osuOpen += len;
          if (isGutter) row.osuGutter += len;
        }
        if (sba === 'SBA003') {
          row.usuLen += len;
          if (ftr === 'SB001' && forC === 'FOR020' && !isGutter) row.usuCulvertRect += len;
          if (ftr === 'SB001' && forC === 'FOR001' && !isGutter) row.usuCulvertRound += len;
          if (ftr === 'SB002' && !isGutter) row.usuOpen += len;
          if (isGutter) row.usuGutter += len;
        }
      }
    }

    if (hasManh && hjdManh) {
      const keySql = hjdEmdKeySql(hjdManh);
      const spotExtra = [...pointExtra];
      const q = `
        SELECT
          COALESCE(${keySql}, '미분류') AS "emdCd",
          NULLIF(TRIM(t.smu_cde::text), '') AS smu_cde
        FROM layer.swl_manh_ps t
        WHERE t.geom IS NOT NULL
        ${andExtra(spotExtra)}
        ${emdFilterSql(keySql)}
      `;
      const res = await db.execute(sql.raw(q));
      for (const raw of res.rows ?? []) {
        const r = raw as Record<string, unknown>;
        const row = ensure(str(r.emdCd) || '미분류');
        const smu = str(r.smu_cde);
        if (smu && smu !== 'SMU001' && smu !== 'SMU002') row.hapManh += 1;
        if (smu === 'SMU002') row.osuManh += 1;
        if (smu === 'SMU001') row.usuManh += 1;
      }
    }

    if (hasSpot && hjdSpot) {
      const keySql = hjdEmdKeySql(hjdSpot);
      const spotExtra = [...buildFeatureWheres(opts, 'point', loadMopLabelMap())];
      if (args.flags.spotConds.length > 0) {
        spotExtra.push(`(${args.flags.spotConds.join(' OR ')})`);
      }
      const q = `
        SELECT
          COALESCE(${keySql}, '미분류') AS "emdCd",
          NULLIF(TRIM(t.sbd_cde::text), '') AS sbd_cde
        FROM layer.swl_spot_ps t
        WHERE t.geom IS NOT NULL
        ${andExtra(spotExtra)}
        ${emdFilterSql(keySql)}
      `;
      const res = await db.execute(sql.raw(q));
      for (const raw of res.rows ?? []) {
        const r = raw as Record<string, unknown>;
        const row = ensure(str(r.emdCd) || '미분류');
        const sbd = str(r.sbd_cde);
        if (sbd === 'SBD002') row.osuInlet += 1;
        if (sbd === 'SBD001') row.usuInlet += 1;
      }
    }

    if (hasClay && hjdClay) {
      const keySql = hjdEmdKeySql(hjdClay);
      const clayExtra = buildFeatureWheres(opts, 'point', loadMopLabelMap());
      const q = `
        SELECT COALESCE(${keySql}, '미분류') AS "emdCd"
        FROM layer.swl_clay_ps t
        WHERE t.geom IS NOT NULL
        ${andExtra(clayExtra)}
        ${emdFilterSql(keySql)}
      `;
      const res = await db.execute(sql.raw(q));
      for (const raw of res.rows ?? []) {
        const r = raw as Record<string, unknown>;
        ensure(str(r.emdCd) || '미분류').usuChamber += 1;
      }
    }
  } catch (e) {
    console.error('[swlNetworkStatusService] area by hjd failed', e);
  }

  const rows = [...byEmd.values()].sort((a, b) => a.emdCd.localeCompare(b.emdCd));
  return {
    rows,
    available: { pipe: hasPipe, manh: hasManh, spot: hasSpot, clay: hasClay },
  };
}

/** 지역별 — 레거시 getSwlFacilityStatisticsArea */
export async function getSwlStatusFacilityArea(params: {
  listFilter?: WtlNetworkStatusListFilter | null;
} = {}): Promise<SwlAreaStatsResult> {
  const opts = parseListFilter(params.listFilter);
  relaxOnlyInViewWithoutBbox(opts);

  const emd = await resolveEmdSource();
  if (!emd) {
    return {
      rows: [],
      available: { pipe: false, manh: false, spot: false, clay: false },
    };
  }

  const flags = resolveLayerFlags(opts.layerKeys ?? null);
  const mopLabels = loadMopLabelMap();
  const pipeExtra = buildFeatureWheres(opts, 'pipe', mopLabels);
  const pointExtra = buildFeatureWheres(opts, 'point', mopLabels);
  if (flags.pipeConds.length > 0) {
    pipeExtra.push(`(${flags.pipeConds.join(' OR ')})`);
  }
  if (flags.manhConds.length > 0) {
    pointExtra.push(`(${flags.manhConds.join(' OR ')})`);
  }
  // spot conds applied in spot_norm separately

  const hasPipe = flags.pipe && (await tableExists('layer', 'swl_pipe_lm'));
  const hasManh = flags.manh && (await tableExists('layer', 'swl_manh_ps'));
  const hasSpot = flags.spot && (await tableExists('layer', 'swl_spot_ps'));
  const hasClay = flags.clay && (await tableExists('layer', 'swl_clay_ps'));
  const emdCd = singleEmdFromFilter(opts);
  const emdSchema = emd.schema;
  const emdNameExpr = emd.nameExpr;

  // 도형 없는 emd → 행정코드(hjd)로 읍면동 배정 (시설목록과 동일 계열)
  if (!emd.hasGeom) {
    return getSwlStatusFacilityAreaByHjd({
      opts,
      emd,
      flags,
      pipeExtra,
      pointExtra,
      hasPipe,
      hasManh,
      hasSpot,
      hasClay,
      emdCd,
    });
  }

  const pipeNorm = hasPipe
    ? `pipe_norm AS (
        SELECT
          NULLIF(TRIM(t.sba_cde::text), '') AS sba_cde,
          NULLIF(TRIM(t.ftr_cde::text), '') AS ftr_cde,
          NULLIF(TRIM(t.for_cde::text), '') AS for_cde,
          COALESCE(NULLIF(TRIM(t.byc_len::text), '')::numeric, 0) AS byc_len,
          CASE
            WHEN t.geom IS NULL THEN NULL
            WHEN ST_SRID(t.geom) = 0 THEN ST_SetSRID(t.geom, 5181)
            WHEN ST_SRID(t.geom) = 5181 THEN t.geom
            ELSE ST_Transform(t.geom, 5181)
          END AS geom5181
        FROM layer.swl_pipe_lm t
        WHERE t.geom IS NOT NULL
        ${andExtra(pipeExtra)}
      )`
    : `pipe_norm AS (
        SELECT NULL::text AS sba_cde, NULL::text AS ftr_cde, NULL::text AS for_cde,
               0::numeric AS byc_len, NULL::geometry AS geom5181
        WHERE false
      )`;

  const gutterFor = `('FOR905','FOR909','FOR912','FOR916','FOR927','FOR928','FOR929','FOR933','FOR934')`;
  const notGutter = `(p.for_cde IS NULL OR p.for_cde NOT IN ${gutterFor})`;

  const manhNorm = hasManh
    ? `manh_norm AS (
        SELECT
          NULLIF(TRIM(t.smu_cde::text), '') AS smu_cde,
          CASE
            WHEN t.geom IS NULL THEN NULL
            WHEN ST_SRID(t.geom) = 0 THEN ST_SetSRID(t.geom, 5181)
            WHEN ST_SRID(t.geom) = 5181 THEN t.geom
            ELSE ST_Transform(t.geom, 5181)
          END AS geom5181
        FROM layer.swl_manh_ps t
        WHERE t.geom IS NOT NULL
        ${andExtra(pointExtra)}
      )`
    : `manh_norm AS (
        SELECT NULL::text AS smu_cde, NULL::geometry AS geom5181 WHERE false
      )`;

  const spotExtra = [...buildFeatureWheres(opts, 'point', mopLabels)];
  if (flags.spotConds.length > 0) {
    spotExtra.push(`(${flags.spotConds.join(' OR ')})`);
  }
  const spotNorm = hasSpot
    ? `spot_norm AS (
        SELECT
          NULLIF(TRIM(t.sbd_cde::text), '') AS sbd_cde,
          CASE
            WHEN t.geom IS NULL THEN NULL
            WHEN ST_SRID(t.geom) = 0 THEN ST_SetSRID(t.geom, 5181)
            WHEN ST_SRID(t.geom) = 5181 THEN t.geom
            ELSE ST_Transform(t.geom, 5181)
          END AS geom5181
        FROM layer.swl_spot_ps t
        WHERE t.geom IS NOT NULL
        ${andExtra(spotExtra)}
      )`
    : `spot_norm AS (
        SELECT NULL::text AS sbd_cde, NULL::geometry AS geom5181 WHERE false
      )`;

  const clayNorm = hasClay
    ? `clay_norm AS (
        SELECT
          CASE
            WHEN t.geom IS NULL THEN NULL
            WHEN ST_SRID(t.geom) = 0 THEN ST_SetSRID(t.geom, 5181)
            WHEN ST_SRID(t.geom) = 5181 THEN t.geom
            ELSE ST_Transform(t.geom, 5181)
          END AS geom5181
        FROM layer.swl_clay_ps t
        WHERE t.geom IS NOT NULL
        ${andExtra(buildFeatureWheres(opts, 'point', mopLabels))}
      )`
    : `clay_norm AS (SELECT NULL::geometry AS geom5181 WHERE false)`;

  const q = `
    WITH
    ${emdNormCte(emdSchema, emdCd, emdNameExpr)},
    ${pipeNorm},
    pipe_agg AS (
      SELECT
        e.emd_cd,
        e.emd_nm,
        COALESCE(SUM(p.byc_len) FILTER (
          WHERE p.sba_cde IS NOT NULL AND p.sba_cde NOT IN ('SB001', 'SB002')
        ), 0) AS "hapLen",
        COALESCE(SUM(p.byc_len) FILTER (
          WHERE p.sba_cde IS NOT NULL AND p.sba_cde NOT IN ('SB001', 'SB002')
            AND p.ftr_cde = 'SB001' AND p.for_cde = 'FOR020' AND ${notGutter}
        ), 0) AS "hapCulvertRect",
        COALESCE(SUM(p.byc_len) FILTER (
          WHERE p.sba_cde IS NOT NULL AND p.sba_cde NOT IN ('SB001', 'SB002')
            AND p.ftr_cde = 'SB001' AND p.for_cde = 'FOR001' AND ${notGutter}
        ), 0) AS "hapCulvertRound",
        COALESCE(SUM(p.byc_len) FILTER (
          WHERE p.sba_cde IS NOT NULL AND p.sba_cde NOT IN ('SB001', 'SB002')
            AND p.ftr_cde = 'SB002' AND ${notGutter}
        ), 0) AS "hapOpen",
        COALESCE(SUM(p.byc_len) FILTER (
          WHERE p.sba_cde IS NOT NULL AND p.sba_cde NOT IN ('SB001', 'SB002')
            AND p.for_cde IN ${gutterFor}
        ), 0) AS "hapGutter",
        COALESCE(SUM(p.byc_len) FILTER (WHERE p.sba_cde = 'SBA004'), 0) AS "osuLen",
        COALESCE(SUM(p.byc_len) FILTER (
          WHERE p.sba_cde = 'SBA004' AND p.ftr_cde = 'SB001' AND p.for_cde = 'FOR020' AND ${notGutter}
        ), 0) AS "osuCulvertRect",
        COALESCE(SUM(p.byc_len) FILTER (
          WHERE p.sba_cde = 'SBA004' AND p.ftr_cde = 'SB001' AND p.for_cde = 'FOR001' AND ${notGutter}
        ), 0) AS "osuCulvertRound",
        COALESCE(SUM(p.byc_len) FILTER (
          WHERE p.sba_cde = 'SBA004' AND p.ftr_cde = 'SB002' AND ${notGutter}
        ), 0) AS "osuOpen",
        COALESCE(SUM(p.byc_len) FILTER (
          WHERE p.sba_cde = 'SBA004' AND p.for_cde IN ${gutterFor}
        ), 0) AS "osuGutter",
        COALESCE(SUM(p.byc_len) FILTER (WHERE p.sba_cde = 'SBA003'), 0) AS "usuLen",
        COALESCE(SUM(p.byc_len) FILTER (
          WHERE p.sba_cde = 'SBA003' AND p.ftr_cde = 'SB001' AND p.for_cde = 'FOR020' AND ${notGutter}
        ), 0) AS "usuCulvertRect",
        COALESCE(SUM(p.byc_len) FILTER (
          WHERE p.sba_cde = 'SBA003' AND p.ftr_cde = 'SB001' AND p.for_cde = 'FOR001' AND ${notGutter}
        ), 0) AS "usuCulvertRound",
        COALESCE(SUM(p.byc_len) FILTER (
          WHERE p.sba_cde = 'SBA003' AND p.ftr_cde = 'SB002' AND ${notGutter}
        ), 0) AS "usuOpen",
        COALESCE(SUM(p.byc_len) FILTER (
          WHERE p.sba_cde = 'SBA003' AND p.for_cde IN ${gutterFor}
        ), 0) AS "usuGutter"
      FROM emd_norm e
      LEFT JOIN pipe_norm p
        ON e.geom5181 IS NOT NULL AND p.geom5181 IS NOT NULL
       AND ST_Contains(e.geom5181, p.geom5181)
      GROUP BY e.emd_cd, e.emd_nm
    ),
    ${manhNorm},
    manh_agg AS (
      SELECT
        e.emd_cd,
        COUNT(m.smu_cde) FILTER (
          WHERE m.smu_cde IS NOT NULL AND m.smu_cde NOT IN ('SMU001', 'SMU002')
        ) AS "hapManh",
        COUNT(m.smu_cde) FILTER (WHERE m.smu_cde = 'SMU002') AS "osuManh",
        COUNT(m.smu_cde) FILTER (WHERE m.smu_cde = 'SMU001') AS "usuManh"
      FROM emd_norm e
      LEFT JOIN manh_norm m
        ON e.geom5181 IS NOT NULL AND m.geom5181 IS NOT NULL
       AND ST_Contains(e.geom5181, m.geom5181)
      GROUP BY e.emd_cd
    ),
    ${spotNorm},
    spot_agg AS (
      SELECT
        e.emd_cd,
        COUNT(s.sbd_cde) FILTER (WHERE s.sbd_cde = 'SBD002') AS "osuInlet",
        COUNT(s.sbd_cde) FILTER (WHERE s.sbd_cde = 'SBD001') AS "usuInlet"
      FROM emd_norm e
      LEFT JOIN spot_norm s
        ON e.geom5181 IS NOT NULL AND s.geom5181 IS NOT NULL
       AND ST_Contains(e.geom5181, s.geom5181)
      GROUP BY e.emd_cd
    ),
    ${clayNorm},
    clay_agg AS (
      SELECT e.emd_cd, COUNT(c.geom5181) AS "usuChamber"
      FROM emd_norm e
      LEFT JOIN clay_norm c
        ON e.geom5181 IS NOT NULL AND c.geom5181 IS NOT NULL
       AND ST_Contains(e.geom5181, c.geom5181)
      GROUP BY e.emd_cd
    )
    SELECT
      p.emd_cd AS "emdCd",
      p.emd_nm AS "emdNm",
      p."hapLen", p."hapCulvertRect", p."hapCulvertRound", p."hapOpen", p."hapGutter",
      p."osuLen", p."osuCulvertRect", p."osuCulvertRound", p."osuOpen", p."osuGutter",
      p."usuLen", p."usuCulvertRect", p."usuCulvertRound", p."usuOpen", p."usuGutter",
      COALESCE(m."hapManh", 0) AS "hapManh",
      COALESCE(m."osuManh", 0) AS "osuManh",
      COALESCE(m."usuManh", 0) AS "usuManh",
      COALESCE(s."osuInlet", 0) AS "osuInlet",
      COALESCE(s."usuInlet", 0) AS "usuInlet",
      COALESCE(c."usuChamber", 0) AS "usuChamber"
    FROM pipe_agg p
    LEFT JOIN manh_agg m ON m.emd_cd = p.emd_cd
    LEFT JOIN spot_agg s ON s.emd_cd = p.emd_cd
    LEFT JOIN clay_agg c ON c.emd_cd = p.emd_cd
    ORDER BY p.emd_cd
  `;

  try {
    const res = await db.execute(sql.raw(q));
    const rows: SwlAreaStatRow[] = (res.rows ?? []).map((r) => {
      const row = r as Record<string, unknown>;
      return {
        emdCd: str(row.emdCd),
        emdNm: str(row.emdNm),
        hapLen: num(row.hapLen),
        hapCulvertRect: num(row.hapCulvertRect),
        hapCulvertRound: num(row.hapCulvertRound),
        hapOpen: num(row.hapOpen),
        hapGutter: num(row.hapGutter),
        osuLen: num(row.osuLen),
        osuCulvertRect: num(row.osuCulvertRect),
        osuCulvertRound: num(row.osuCulvertRound),
        osuOpen: num(row.osuOpen),
        osuGutter: num(row.osuGutter),
        usuLen: num(row.usuLen),
        usuCulvertRect: num(row.usuCulvertRect),
        usuCulvertRound: num(row.usuCulvertRound),
        usuOpen: num(row.usuOpen),
        usuGutter: num(row.usuGutter),
        hapManh: num(row.hapManh),
        osuManh: num(row.osuManh),
        usuManh: num(row.usuManh),
        osuInlet: num(row.osuInlet),
        usuInlet: num(row.usuInlet),
        usuChamber: num(row.usuChamber),
      };
    });
    const anyValue = rows.some(
      (r) =>
        r.hapLen +
          r.osuLen +
          r.usuLen +
          r.hapManh +
          r.osuManh +
          r.usuManh +
          r.osuInlet +
          r.usuInlet +
          r.usuChamber >
        0
    );
    if (!anyValue && (hasPipe || hasManh || hasSpot || hasClay)) {
      // 공간조인 불일치(좌표계 등) → 행정코드 집계로 재시도
      return getSwlStatusFacilityAreaByHjd({
        opts,
        emd,
        flags,
        pipeExtra,
        pointExtra,
        hasPipe,
        hasManh,
        hasSpot,
        hasClay,
        emdCd,
      });
    }
    return {
      rows,
      available: { pipe: hasPipe, manh: hasManh, spot: hasSpot, clay: hasClay },
    };
  } catch (e) {
    console.error('[swlNetworkStatusService] area spatial failed, fallback hjd', e);
    return getSwlStatusFacilityAreaByHjd({
      opts,
      emd,
      flags,
      pipeExtra,
      pointExtra,
      hasPipe,
      hasManh,
      hasSpot,
      hasClay,
      emdCd,
    });
  }
}

export type SwlMopCdeStatsResult = {
  rows: SwlMopCdeRawRow[];
  years: string[];
};

async function getSwlStatusPipeMopCdeByHjd(args: {
  opts: WtlNetworkStatusListFilter;
  emd: EmdSource;
  pipeExtra: string[];
  emdCd: string | null;
  mopLabels: Map<string, string>;
}): Promise<SwlMopCdeStatsResult> {
  const { emd, pipeExtra, emdCd, mopLabels } = args;
  const hjdCol = await resolveLayerCol('swl_pipe_lm', 'hjd_cde');
  if (!hjdCol) return { rows: [], years: [] };
  const nameMap = await loadEmdNameMap(emd.schema, emd.nameExpr);
  const keySql = hjdEmdKeySql(hjdCol);
  const emdFilter =
    emdCd && /^[0-9]+$/.test(emdCd) ? ` AND ${keySql} LIKE '${esc(emdCd)}%'` : '';
  try {
    const q = `
      SELECT
        COALESCE(${keySql}, '미분류') AS "emdCd",
        NULLIF(TRIM(t.mop_cde::text), '') AS "mopCde",
        SUBSTRING(NULLIF(TRIM(t.ist_ymd::text), '') FROM 1 FOR 4) AS "year",
        COALESCE(SUM(COALESCE(NULLIF(TRIM(t.byc_len::text), '')::numeric, 0)), 0) AS "bycLen"
      FROM layer.swl_pipe_lm t
      WHERE t.geom IS NOT NULL
        AND t.ist_ymd IS NOT NULL
        AND SUBSTRING(NULLIF(TRIM(t.ist_ymd::text), '') FROM 1 FOR 4) ~ '^[0-9]{4}$'
        ${andExtra(pipeExtra)}
        ${emdFilter}
      GROUP BY 1, 2, 3
      HAVING SUM(COALESCE(NULLIF(TRIM(t.byc_len::text), '')::numeric, 0)) > 0
      ORDER BY 1, 2 NULLS LAST, 3
    `;
    const res = await db.execute(sql.raw(q));
    const yearSet = new Set<string>();
    const rows: SwlMopCdeRawRow[] = (res.rows ?? []).map((raw) => {
      const r = raw as Record<string, unknown>;
      const mopCde = str(r.mopCde);
      const year = str(r.year);
      if (year) yearSet.add(year);
      const emdCode = str(r.emdCd) || '미분류';
      return {
        emdCd: emdCode,
        emdNm: nameMap.get(emdCode) ?? emdCode,
        mopCde,
        mopNm: mopLabels.get(mopCde) ?? (mopCde || '미분류'),
        year,
        bycLen: num(r.bycLen),
      };
    });
    return { rows, years: [...yearSet].sort() };
  } catch (e) {
    console.error('[swlNetworkStatusService] mop by hjd failed', e);
    return { rows: [], years: [] };
  }
}

async function getSwlStatusPipeStdDipByHjd(args: {
  emd: EmdSource;
  pipeExtra: string[];
  emdCd: string | null;
  mopLabels: Map<string, string>;
}): Promise<SwlStdDipStatsResult> {
  const { emd, pipeExtra, emdCd, mopLabels } = args;
  const hjdCol = await resolveLayerCol('swl_pipe_lm', 'hjd_cde');
  if (!hjdCol) return { rows: [] };
  const nameMap = await loadEmdNameMap(emd.schema, emd.nameExpr);
  const keySql = hjdEmdKeySql(hjdCol);
  const emdFilter =
    emdCd && /^[0-9]+$/.test(emdCd) ? ` AND ${keySql} LIKE '${esc(emdCd)}%'` : '';
  try {
    const q = `
      SELECT
        COALESCE(${keySql}, '미분류') AS "emdCd",
        NULLIF(TRIM(t.mop_cde::text), '') AS "mopCde",
        COALESCE(SUM(COALESCE(NULLIF(TRIM(t.byc_len::text), '')::numeric, 0)) FILTER (
          WHERE NULLIF(TRIM(t.for_cde::text),'') = 'FOR001'
            AND NULLIF(TRIM(t.std_dip::text),'') ~ '^[0-9]+(\\.[0-9]+)?$'
            AND NULLIF(TRIM(t.std_dip::text),'')::numeric < 200
        ), 0) AS "roundLt200",
        COALESCE(SUM(COALESCE(NULLIF(TRIM(t.byc_len::text), '')::numeric, 0)) FILTER (
          WHERE NULLIF(TRIM(t.for_cde::text),'') = 'FOR001'
            AND NULLIF(TRIM(t.std_dip::text),'') ~ '^[0-9]+(\\.[0-9]+)?$'
            AND NULLIF(TRIM(t.std_dip::text),'')::numeric >= 200
            AND NULLIF(TRIM(t.std_dip::text),'')::numeric < 300
        ), 0) AS "roundGe200Lt300",
        COALESCE(SUM(COALESCE(NULLIF(TRIM(t.byc_len::text), '')::numeric, 0)) FILTER (
          WHERE NULLIF(TRIM(t.for_cde::text),'') = 'FOR001'
            AND NULLIF(TRIM(t.std_dip::text),'') ~ '^[0-9]+(\\.[0-9]+)?$'
            AND NULLIF(TRIM(t.std_dip::text),'')::numeric >= 300
            AND NULLIF(TRIM(t.std_dip::text),'')::numeric < 500
        ), 0) AS "roundGe300Lt500",
        COALESCE(SUM(COALESCE(NULLIF(TRIM(t.byc_len::text), '')::numeric, 0)) FILTER (
          WHERE NULLIF(TRIM(t.for_cde::text),'') = 'FOR001'
            AND NULLIF(TRIM(t.std_dip::text),'') ~ '^[0-9]+(\\.[0-9]+)?$'
            AND NULLIF(TRIM(t.std_dip::text),'')::numeric >= 500
            AND NULLIF(TRIM(t.std_dip::text),'')::numeric < 800
        ), 0) AS "roundGe500Lt800",
        COALESCE(SUM(COALESCE(NULLIF(TRIM(t.byc_len::text), '')::numeric, 0)) FILTER (
          WHERE NULLIF(TRIM(t.for_cde::text),'') = 'FOR001'
            AND NULLIF(TRIM(t.std_dip::text),'') ~ '^[0-9]+(\\.[0-9]+)?$'
            AND NULLIF(TRIM(t.std_dip::text),'')::numeric >= 800
        ), 0) AS "roundGe800",
        COALESCE(SUM(COALESCE(NULLIF(TRIM(t.byc_len::text), '')::numeric, 0)) FILTER (
          WHERE NULLIF(TRIM(t.for_cde::text),'') IN ('FOR004','FOR020','FOR903')
        ), 0) AS "rectLen",
        COALESCE(SUM(COALESCE(NULLIF(TRIM(t.byc_len::text), '')::numeric, 0)) FILTER (
          WHERE NULLIF(TRIM(t.for_cde::text),'') IS NULL
             OR NULLIF(TRIM(t.for_cde::text),'') NOT IN ('FOR001','FOR004','FOR020','FOR903')
        ), 0) AS "etcLen"
      FROM layer.swl_pipe_lm t
      WHERE t.geom IS NOT NULL
        ${andExtra(pipeExtra)}
        ${emdFilter}
      GROUP BY 1, 2
      ORDER BY 1, 2 NULLS LAST
    `;
    const res = await db.execute(sql.raw(q));
    const rows: SwlStdDipStatRow[] = (res.rows ?? []).map((raw) => {
      const r = raw as Record<string, unknown>;
      const mopCde = str(r.mopCde);
      const emdCode = str(r.emdCd) || '미분류';
      return {
        emdCd: emdCode,
        emdNm: nameMap.get(emdCode) ?? emdCode,
        mopCde,
        mopNm: mopLabels.get(mopCde) ?? (mopCde || '미분류'),
        roundLt200: num(r.roundLt200),
        roundGe200Lt300: num(r.roundGe200Lt300),
        roundGe300Lt500: num(r.roundGe300Lt500),
        roundGe500Lt800: num(r.roundGe500Lt800),
        roundGe800: num(r.roundGe800),
        rectLen: num(r.rectLen),
        etcLen: num(r.etcLen),
      };
    });
    return { rows };
  } catch (e) {
    console.error('[swlNetworkStatusService] stdDip by hjd failed', e);
    return { rows: [] };
  }
}

async function getSwlStatusManhStatsByHjd(args: {
  emd: EmdSource;
  manhExtra: string[];
  emdCd: string | null;
}): Promise<SwlManhStatsResult> {
  const { emd, manhExtra, emdCd } = args;
  const hjdCol = await resolveLayerCol('swl_manh_ps', 'hjd_cde');
  if (!hjdCol) return { rows: [], available: true };
  const nameMap = await loadEmdNameMap(emd.schema, emd.nameExpr);
  const keySql = hjdEmdKeySql(hjdCol);
  const emdFilter =
    emdCd && /^[0-9]+$/.test(emdCd) ? ` AND ${keySql} LIKE '${esc(emdCd)}%'` : '';
  try {
    const q = `
      SELECT
        COALESCE(${keySql}, '미분류') AS "emdCd",
        COUNT(*)::int AS "totalCnt",
        COUNT(*) FILTER (
          WHERE NULLIF(TRIM(t.smu_cde::text),'') IS NOT NULL
            AND NULLIF(TRIM(t.smu_cde::text),'') NOT IN ('SMU001','SMU002')
        )::int AS "hapManh",
        COUNT(*) FILTER (WHERE NULLIF(TRIM(t.smu_cde::text),'') = 'SMU002')::int AS "osuManh",
        COUNT(*) FILTER (WHERE NULLIF(TRIM(t.smu_cde::text),'') = 'SMU001')::int AS "usuManh",
        COUNT(*)::int AS "coverTotal",
        COUNT(*) FILTER (WHERE NULLIF(TRIM(t.sbc_cde::text),'') = 'SBC001')::int AS "coverCastIron",
        COUNT(*) FILTER (WHERE NULLIF(TRIM(t.sbc_cde::text),'') = 'SBC923')::int AS "coverCastIronDecor",
        COUNT(*) FILTER (WHERE NULLIF(TRIM(t.sbc_cde::text),'') = 'SBC003')::int AS "coverConcrete",
        COUNT(*) FILTER (
          WHERE NULLIF(TRIM(t.sbc_cde::text),'') IS NULL
             OR NULLIF(TRIM(t.sbc_cde::text),'') NOT IN ('SBC001','SBC923','SBC003')
        )::int AS "coverEtc"
      FROM layer.swl_manh_ps t
      WHERE t.geom IS NOT NULL AND NOT ST_IsEmpty(t.geom)
        ${andExtra(manhExtra)}
        ${emdFilter}
      GROUP BY 1
      ORDER BY 1
    `;
    const res = await db.execute(sql.raw(q));
    const rows: SwlManhStatRow[] = (res.rows ?? []).map((raw) => {
      const r = raw as Record<string, unknown>;
      const emdCode = str(r.emdCd) || '미분류';
      return {
        emdCd: emdCode,
        emdNm: nameMap.get(emdCode) ?? emdCode,
        totalCnt: num(r.totalCnt),
        hapManh: num(r.hapManh),
        osuManh: num(r.osuManh),
        usuManh: num(r.usuManh),
        coverTotal: num(r.coverTotal),
        coverCastIron: num(r.coverCastIron),
        coverCastIronDecor: num(r.coverCastIronDecor),
        coverConcrete: num(r.coverConcrete),
        coverEtc: num(r.coverEtc),
      };
    });
    return { rows, available: true };
  } catch (e) {
    console.error('[swlNetworkStatusService] manh by hjd failed', e);
    return { rows: [], available: true };
  }
}

/** 관종별(레거시 관재질×연도) — getSwlPipeStatisticsMopCde */
export async function getSwlStatusPipeMopCde(params: {
  listFilter?: WtlNetworkStatusListFilter | null;
} = {}): Promise<SwlMopCdeStatsResult> {
  const opts = parseListFilter(params.listFilter);
  relaxOnlyInViewWithoutBbox(opts);
  const emd = await resolveEmdSource();
  if (!emd || !(await tableExists('layer', 'swl_pipe_lm'))) {
    return { rows: [], years: [] };
  }
  const flags = resolveLayerFlags(opts.layerKeys ?? null);
  if (!flags.pipe) return { rows: [], years: [] };

  const mopLabels = loadMopLabelMap();
  const pipeExtra = buildFeatureWheres(opts, 'pipe', mopLabels);
  if (flags.pipeConds.length > 0) {
    pipeExtra.push(`(${flags.pipeConds.join(' OR ')})`);
  }
  const emdCd = singleEmdFromFilter(opts);

  if (!emd.hasGeom) {
    return getSwlStatusPipeMopCdeByHjd({ opts, emd, pipeExtra, emdCd, mopLabels });
  }

  const emdSchema = emd.schema;
  const emdNameExpr = emd.nameExpr;

  const q = `
    WITH
    ${emdNormCte(emdSchema, emdCd, emdNameExpr)},
    pipe_norm AS MATERIALIZED (
      SELECT
        mop_cde, byc_len, ist_year, geom5181, ST_Length(geom5181) AS pipe_len
      FROM (
        SELECT
          NULLIF(TRIM(t.mop_cde::text), '') AS mop_cde,
          COALESCE(NULLIF(TRIM(t.byc_len::text), '')::numeric, 0) AS byc_len,
          SUBSTRING(NULLIF(TRIM(t.ist_ymd::text), '') FROM 1 FOR 4) AS ist_year,
          CASE
            WHEN NOT ST_IsValid(g0.geom0) THEN ST_CollectionExtract(ST_MakeValid(g0.geom0), 2)
            WHEN GeometryType(g0.geom0) IN ('LINESTRING', 'MULTILINESTRING') THEN g0.geom0
            ELSE ST_CollectionExtract(g0.geom0, 2)
          END AS geom5181
        FROM layer.swl_pipe_lm t
        CROSS JOIN LATERAL (
          SELECT
            CASE
              WHEN ST_SRID(t.geom) = 0 THEN ST_SetSRID(t.geom, 5181)
              WHEN ST_SRID(t.geom) = 5181 THEN t.geom
              ELSE ST_Transform(t.geom, 5181)
            END AS geom0
        ) g0
        WHERE t.geom IS NOT NULL
          AND NOT ST_IsEmpty(t.geom)
          AND t.ist_ymd IS NOT NULL
          AND SUBSTRING(NULLIF(TRIM(t.ist_ymd::text), '') FROM 1 FOR 4) ~ '^[0-9]{4}$'
          ${andExtra(pipeExtra)}
      ) x
      WHERE geom5181 IS NOT NULL AND NOT ST_IsEmpty(geom5181)
    ),
    pipe_cut AS (
      SELECT
        e.emd_cd, e.emd_nm, p.mop_cde, p.ist_year,
        CASE
          WHEN ST_Contains(e.geom5181, p.geom5181) THEN p.byc_len
          WHEN p.pipe_len > 0 THEN
            p.byc_len * (
              ST_Length(ST_CollectionExtract(ST_Intersection(e.geom5181, p.geom5181), 2))
              / p.pipe_len
            )
          ELSE 0
        END AS byc_len
      FROM emd_norm e
      INNER JOIN pipe_norm p
        ON e.geom5181 && p.geom5181 AND ST_Intersects(e.geom5181, p.geom5181)
    ),
    pipe_agg AS (
      SELECT emd_cd, emd_nm, mop_cde, ist_year, COALESCE(SUM(byc_len), 0) AS byc_len
      FROM pipe_cut
      WHERE byc_len > 0
      GROUP BY emd_cd, emd_nm, mop_cde, ist_year
    )
    SELECT
      a.emd_cd AS "emdCd",
      a.emd_nm AS "emdNm",
      a.mop_cde AS "mopCde",
      a.ist_year AS "year",
      a.byc_len AS "bycLen"
    FROM pipe_agg a
    ORDER BY a.emd_cd, a.mop_cde NULLS LAST, a.ist_year
  `;

  try {
    const res = await db.execute(sql.raw(q));
    const yearSet = new Set<string>();
    const rows: SwlMopCdeRawRow[] = (res.rows ?? []).map((r) => {
      const row = r as Record<string, unknown>;
      const mopCde = str(row.mopCde);
      const year = str(row.year);
      if (year) yearSet.add(year);
      return {
        emdCd: str(row.emdCd),
        emdNm: str(row.emdNm),
        mopCde,
        mopNm: mopLabels.get(mopCde) ?? (mopCde || '미분류'),
        year,
        bycLen: num(row.bycLen),
      };
    });
    if (rows.length === 0) {
      return getSwlStatusPipeMopCdeByHjd({ opts, emd, pipeExtra, emdCd, mopLabels });
    }
    return { rows, years: [...yearSet].sort() };
  } catch (e) {
    console.error('[swlNetworkStatusService] mop spatial failed, fallback hjd', e);
    return getSwlStatusPipeMopCdeByHjd({ opts, emd, pipeExtra, emdCd, mopLabels });
  }
}

export type SwlStdDipStatsResult = { rows: SwlStdDipStatRow[] };

/** 관경별 — 레거시 getSwlPipeStatisticsStdDip */
export async function getSwlStatusPipeStdDip(params: {
  listFilter?: WtlNetworkStatusListFilter | null;
} = {}): Promise<SwlStdDipStatsResult> {
  const opts = parseListFilter(params.listFilter);
  relaxOnlyInViewWithoutBbox(opts);
  const emd = await resolveEmdSource();
  if (!emd || !(await tableExists('layer', 'swl_pipe_lm'))) {
    return { rows: [] };
  }
  const flags = resolveLayerFlags(opts.layerKeys ?? null);
  if (!flags.pipe) return { rows: [] };

  const mopLabels = loadMopLabelMap();
  const pipeExtra = buildFeatureWheres(opts, 'pipe', mopLabels);
  if (flags.pipeConds.length > 0) {
    pipeExtra.push(`(${flags.pipeConds.join(' OR ')})`);
  }
  const emdCd = singleEmdFromFilter(opts);

  if (!emd.hasGeom) {
    return getSwlStatusPipeStdDipByHjd({ emd, pipeExtra, emdCd, mopLabels });
  }

  const emdSchema = emd.schema;
  const emdNameExpr = emd.nameExpr;

  const q = `
    WITH
    ${emdNormCte(emdSchema, emdCd, emdNameExpr)},
    pipe_norm AS MATERIALIZED (
      SELECT mop_cde, for_cde, std_dip, byc_len, geom5181, ST_Length(geom5181) AS pipe_len
      FROM (
        SELECT
          NULLIF(TRIM(t.mop_cde::text), '') AS mop_cde,
          NULLIF(TRIM(t.for_cde::text), '') AS for_cde,
          CASE
            WHEN NULLIF(TRIM(t.std_dip::text), '') IS NULL THEN NULL
            WHEN NULLIF(TRIM(t.std_dip::text), '') ~ '^[0-9]+(\\.[0-9]+)?$'
              THEN NULLIF(TRIM(t.std_dip::text), '')::numeric
            ELSE NULL
          END AS std_dip,
          COALESCE(NULLIF(TRIM(t.byc_len::text), '')::numeric, 0) AS byc_len,
          CASE
            WHEN NOT ST_IsValid(g0.geom0) THEN ST_CollectionExtract(ST_MakeValid(g0.geom0), 2)
            WHEN GeometryType(g0.geom0) IN ('LINESTRING', 'MULTILINESTRING') THEN g0.geom0
            ELSE ST_CollectionExtract(g0.geom0, 2)
          END AS geom5181
        FROM layer.swl_pipe_lm t
        CROSS JOIN LATERAL (
          SELECT
            CASE
              WHEN ST_SRID(t.geom) = 0 THEN ST_SetSRID(t.geom, 5181)
              WHEN ST_SRID(t.geom) = 5181 THEN t.geom
              ELSE ST_Transform(t.geom, 5181)
            END AS geom0
        ) g0
        WHERE t.geom IS NOT NULL AND NOT ST_IsEmpty(t.geom)
        ${andExtra(pipeExtra)}
      ) x
      WHERE geom5181 IS NOT NULL AND NOT ST_IsEmpty(geom5181)
    ),
    pipe_cut AS (
      SELECT
        e.emd_cd, e.emd_nm, p.mop_cde, p.for_cde, p.std_dip,
        CASE
          WHEN ST_Contains(e.geom5181, p.geom5181) THEN p.byc_len
          WHEN p.pipe_len > 0 THEN
            p.byc_len * (
              ST_Length(ST_CollectionExtract(ST_Intersection(e.geom5181, p.geom5181), 2))
              / p.pipe_len
            )
          ELSE 0
        END AS byc_len
      FROM emd_norm e
      INNER JOIN pipe_norm p
        ON e.geom5181 && p.geom5181 AND ST_Intersects(e.geom5181, p.geom5181)
    ),
    pipe_agg AS (
      SELECT
        emd_cd, emd_nm, mop_cde,
        COALESCE(SUM(byc_len) FILTER (
          WHERE for_cde = 'FOR001' AND std_dip IS NOT NULL AND std_dip < 200
        ), 0) AS "roundLt200",
        COALESCE(SUM(byc_len) FILTER (
          WHERE for_cde = 'FOR001' AND std_dip >= 200 AND std_dip < 300
        ), 0) AS "roundGe200Lt300",
        COALESCE(SUM(byc_len) FILTER (
          WHERE for_cde = 'FOR001' AND std_dip >= 300 AND std_dip < 500
        ), 0) AS "roundGe300Lt500",
        COALESCE(SUM(byc_len) FILTER (
          WHERE for_cde = 'FOR001' AND std_dip >= 500 AND std_dip < 800
        ), 0) AS "roundGe500Lt800",
        COALESCE(SUM(byc_len) FILTER (
          WHERE for_cde = 'FOR001' AND std_dip >= 800
        ), 0) AS "roundGe800",
        COALESCE(SUM(byc_len) FILTER (
          WHERE for_cde IN ('FOR004', 'FOR020', 'FOR903')
        ), 0) AS "rectLen",
        COALESCE(SUM(byc_len) FILTER (
          WHERE for_cde IS NULL OR for_cde NOT IN ('FOR001', 'FOR004', 'FOR020', 'FOR903')
        ), 0) AS "etcLen"
      FROM pipe_cut
      WHERE byc_len > 0
      GROUP BY emd_cd, emd_nm, mop_cde
    )
    SELECT
      a.emd_cd AS "emdCd",
      a.emd_nm AS "emdNm",
      a.mop_cde AS "mopCde",
      a."roundLt200", a."roundGe200Lt300", a."roundGe300Lt500",
      a."roundGe500Lt800", a."roundGe800", a."rectLen", a."etcLen"
    FROM pipe_agg a
    ORDER BY a.emd_cd, a.mop_cde NULLS LAST
  `;

  try {
    const res = await db.execute(sql.raw(q));
    const rows: SwlStdDipStatRow[] = (res.rows ?? []).map((r) => {
      const row = r as Record<string, unknown>;
      const mopCde = str(row.mopCde);
      return {
        emdCd: str(row.emdCd),
        emdNm: str(row.emdNm),
        mopCde,
        mopNm: mopLabels.get(mopCde) ?? (mopCde || '미분류'),
        roundLt200: num(row.roundLt200),
        roundGe200Lt300: num(row.roundGe200Lt300),
        roundGe300Lt500: num(row.roundGe300Lt500),
        roundGe500Lt800: num(row.roundGe500Lt800),
        roundGe800: num(row.roundGe800),
        rectLen: num(row.rectLen),
        etcLen: num(row.etcLen),
      };
    });
    if (rows.length === 0) {
      return getSwlStatusPipeStdDipByHjd({ emd, pipeExtra, emdCd, mopLabels });
    }
    return { rows };
  } catch (e) {
    console.error('[swlNetworkStatusService] stdDip spatial failed, fallback hjd', e);
    return getSwlStatusPipeStdDipByHjd({ emd, pipeExtra, emdCd, mopLabels });
  }
}

export type SwlManhStatsResult = { rows: SwlManhStatRow[]; available: boolean };

/** 맨홀 — 레거시 getSwlManhStatistics */
export async function getSwlStatusManhStats(params: {
  listFilter?: WtlNetworkStatusListFilter | null;
} = {}): Promise<SwlManhStatsResult> {
  const opts = parseListFilter(params.listFilter);
  relaxOnlyInViewWithoutBbox(opts);
  const emd = await resolveEmdSource();
  if (!emd || !(await tableExists('layer', 'swl_manh_ps'))) {
    return { rows: [], available: false };
  }
  const flags = resolveLayerFlags(opts.layerKeys ?? null);
  if (!flags.manh) return { rows: [], available: true };

  const mopLabels = loadMopLabelMap();
  const manhExtra = buildFeatureWheres(opts, 'point', mopLabels);
  if (flags.manhConds.length > 0) {
    manhExtra.push(`(${flags.manhConds.join(' OR ')})`);
  }
  const emdCd = singleEmdFromFilter(opts);

  if (!emd.hasGeom) {
    return getSwlStatusManhStatsByHjd({ emd, manhExtra, emdCd });
  }

  const emdSchema = emd.schema;
  const emdNameExpr = emd.nameExpr;

  const q = `
    WITH
    ${emdNormCte(emdSchema, emdCd, emdNameExpr)},
    manh_norm AS MATERIALIZED (
      SELECT
        NULLIF(TRIM(t.smu_cde::text), '') AS smu_cde,
        NULLIF(TRIM(t.sbc_cde::text), '') AS sbc_cde,
        CASE
          WHEN ST_SRID(t.geom) = 0 THEN ST_SetSRID(t.geom, 5181)
          WHEN ST_SRID(t.geom) = 5181 THEN t.geom
          ELSE ST_Transform(t.geom, 5181)
        END AS geom5181
      FROM layer.swl_manh_ps t
      WHERE t.geom IS NOT NULL AND NOT ST_IsEmpty(t.geom)
      ${andExtra(manhExtra)}
    )
    SELECT
      e.emd_cd AS "emdCd",
      e.emd_nm AS "emdNm",
      COUNT(m.geom5181) AS "totalCnt",
      COUNT(m.geom5181) FILTER (
        WHERE m.smu_cde IS NOT NULL AND m.smu_cde NOT IN ('SMU001', 'SMU002')
      ) AS "hapManh",
      COUNT(m.geom5181) FILTER (WHERE m.smu_cde = 'SMU002') AS "osuManh",
      COUNT(m.geom5181) FILTER (WHERE m.smu_cde = 'SMU001') AS "usuManh",
      COUNT(m.geom5181) AS "coverTotal",
      COUNT(m.geom5181) FILTER (WHERE m.sbc_cde = 'SBC001') AS "coverCastIron",
      COUNT(m.geom5181) FILTER (WHERE m.sbc_cde = 'SBC923') AS "coverCastIronDecor",
      COUNT(m.geom5181) FILTER (WHERE m.sbc_cde = 'SBC003') AS "coverConcrete",
      COUNT(m.geom5181) FILTER (
        WHERE m.sbc_cde IS NULL OR m.sbc_cde NOT IN ('SBC001', 'SBC923', 'SBC003')
      ) AS "coverEtc"
    FROM emd_norm e
    LEFT JOIN manh_norm m
      ON e.geom5181 && m.geom5181 AND ST_Contains(e.geom5181, m.geom5181)
    GROUP BY e.emd_cd, e.emd_nm
    ORDER BY e.emd_cd
  `;

  try {
    const res = await db.execute(sql.raw(q));
    const rows: SwlManhStatRow[] = (res.rows ?? []).map((r) => {
      const row = r as Record<string, unknown>;
      return {
        emdCd: str(row.emdCd),
        emdNm: str(row.emdNm),
        totalCnt: num(row.totalCnt),
        hapManh: num(row.hapManh),
        osuManh: num(row.osuManh),
        usuManh: num(row.usuManh),
        coverTotal: num(row.coverTotal),
        coverCastIron: num(row.coverCastIron),
        coverCastIronDecor: num(row.coverCastIronDecor),
        coverConcrete: num(row.coverConcrete),
        coverEtc: num(row.coverEtc),
      };
    });
    const any = rows.some((r) => r.totalCnt > 0);
    if (!any) {
      return getSwlStatusManhStatsByHjd({ emd, manhExtra, emdCd });
    }
    return { rows, available: true };
  } catch (e) {
    console.error('[swlNetworkStatusService] manh spatial failed, fallback hjd', e);
    return getSwlStatusManhStatsByHjd({ emd, manhExtra, emdCd });
  }
}
