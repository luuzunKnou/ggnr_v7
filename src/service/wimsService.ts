import { pool } from '@/database/db';
import {
  getWimsSchema,
  isWimsConfigured,
  WimsNotConfiguredError,
  wimsExecute,
} from '@/lib/wimsOracle';
import {
  calcWimsTotalQty,
  WIMS_PAGE_SIZE,
  type WimsHistoryRow,
  type WimsListQuery,
  type WimsMeter,
  type WimsPair,
  type WimsParcelResult,
  type WimsStatQuery,
  type WimsStatRow,
} from '@/lib/wimsTypes';

/**
 * 검침일 YYYYMMDD 표현식.
 * METER_DAY가 일자(DD)이면 METER_YM(YYYYMM)+DD, 이미 YYYYMMDD(8자)면 그대로.
 */
const METER_DAY_YMD =
  'CASE' +
  ' WHEN TRIM(v.METER_DAY) IS NULL THEN NULL' +
  ' WHEN LENGTH(TRIM(v.METER_DAY)) >= 8 THEN SUBSTR(TRIM(v.METER_DAY), 1, 8)' +
  ' WHEN TRIM(v.METER_YM) IS NOT NULL THEN TRIM(v.METER_YM) || LPAD(TRIM(v.METER_DAY), 2, \'0\')' +
  ' ELSE NULL END';

const SEARCH_COLUMN: Record<string, string> = {
  gojikind: 'v.GOJIKIND',
  meterDay: METER_DAY_YMD,
  nabgiDate: 'v.NABGIDATE',
  ymCustNo: 'v.YM_CUSTNO',
  meterYm: 'v.METER_YM',
  nowgumDate: 'v.NOWGUMDATE',
  customerNo: 'v.CUSTOMER_NO',
  meterNo: 'v.METER_NO',
  dongcode: 'v.DONGCODE',
  suname: 'v.SUNAME',
  suytelno: 'v.SUYTELNO',
  areaCd: 'v.AREA_CD',
  areaCd2: 'v.AREA_CD2',
  admDong: 'v.ADM_DONG',
  lostnoAddr: 'v.LOSTNO_ADDR',
  roadAddr: 'v.ROAD_ADDR',
  befgumchim: 'TO_CHAR(v.BEFGUMCHIM)',
  nowgumchim: 'TO_CHAR(v.NOWGUMCHIM)',
  useQty: 'TO_CHAR(v.USE_QTY)',
  jojQty: 'TO_CHAR(v.JOJ_QTY)',
  freeQty: 'TO_CHAR(v.FREE_QTY)',
  hfreeQty: 'TO_CHAR(v.HFREE_QTY)',
  wfreeQty: 'TO_CHAR(v.WFREE_QTY)',
  gafreeQty: 'TO_CHAR(v.GAFREE_QTY)',
  hgafreeQty: 'TO_CHAR(v.HGAFREE_QTY)',
  wgafreeQty: 'TO_CHAR(v.WGAFREE_QTY)',
  supcode: 'v.SUPCODE',
  induty: 'v.INDUTY',
  sgucode: 'v.SGUCODE',
  diam: 'TO_CHAR(v.DIAM)',
  blockName: 'v.BLOCK_NAME',
  blockName2: 'v.BLOCK_NAME2',
  jocode: 'v.JOCODE',
  delYn: 'v.DEL_YN',
};

/** V_BLOCKINFO 조회 컬럼 (테이블 정의서 반영) */
const SELECT_BLOCK =
  'NABGIDATE, YM_CUSTNO, METER_YM, METER_DAY, NOWGUMDATE, CUSTOMER_NO, METER_NO, ' +
  'DONGCODE, ADM_DONG, SUNAME, SUYTELNO, LOSTNO_ADDR, ROAD_ADDR, ' +
  'BEFGUMCHIM, NOWGUMCHIM, USE_QTY, JOJ_QTY, SUPCODE, INDUTY, ' +
  'SGUCODE, DIAM, BLOCK_NAME, AREA_CD, BLOCK_NAME2, AREA_CD2, JOCODE, DEL_YN, ' +
  'GOJIKIND, FREE_QTY, HFREE_QTY, WFREE_QTY, GAFREE_QTY, HGAFREE_QTY, WGAFREE_QTY';

type BindMap = Record<string, string | number>;

class Sql {
  private chunks: string[] = [];
  readonly binds: BindMap = {};
  private n = 0;

  add(sql: string): void {
    this.chunks.push(sql);
  }

  bind(value: string | number): string {
    const name = `b${this.n++}`;
    this.binds[name] = value;
    return `:${name}`;
  }

  text(): string {
    return this.chunks.join('');
  }
}

function textOf(value: unknown): string {
  if (value == null) return '';
  return String(value).trim();
}

function stripHyphen(value: string): string {
  return value.replace(/-/g, '').trim();
}

function pick(row: Record<string, unknown>, key: string): unknown {
  if (key in row) return row[key];
  const upper = key.toUpperCase();
  if (upper in row) return row[upper];
  return undefined;
}

function cleanPairs(pairs: WimsPair[] | undefined): WimsPair[] {
  const seen = new Set<string>();
  const out: WimsPair[] = [];
  for (const pair of pairs ?? []) {
    const customerNo = stripHyphen(textOf(pair?.customerNo));
    const meterNo = textOf(pair?.meterNo);
    if (!customerNo || !meterNo) continue;
    const key = `${customerNo}\0${meterNo}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ customerNo, meterNo });
    if (out.length >= 1000) break;
  }
  return out;
}

/** 수용가·계량기 쌍을 WITH 절로 올려 조인 — 대량 IN 보다 플랜이 안정적 */
function appendPairCte(sql: Sql, pairs: WimsPair[]): void {
  sql.add('pair_ids(CUSTOMER_NO, METER_NO) AS (\n');
  pairs.forEach((pair, index) => {
    if (index > 0) sql.add('  UNION ALL\n');
    sql.add(
      `  SELECT ${sql.bind(pair.customerNo)} AS CUSTOMER_NO, ${sql.bind(pair.meterNo)} AS METER_NO FROM DUAL\n`
    );
  });
  sql.add(')\n');
}

/** 수용가·계량기 조건. 없으면 false (전체 조회 금지) */
function appendIdFilter(
  sql: Sql,
  query: { pairs?: WimsPair[]; customerNo?: string; meterNo?: string },
  opts?: { usePairJoin?: boolean }
): boolean {
  const pairs = cleanPairs(query.pairs);
  if (pairs.length > 0) {
    if (opts?.usePairJoin) {
      sql.add(
        'AND EXISTS (\n' +
          '  SELECT 1 FROM pair_ids p\n' +
          '  WHERE p.CUSTOMER_NO = v.CUSTOMER_NO AND p.METER_NO = v.METER_NO\n' +
          ')\n'
      );
      return true;
    }
    const tuples = pairs
      .map((pair) => `(${sql.bind(pair.customerNo)}, ${sql.bind(pair.meterNo)})`)
      .join(', ');
    sql.add(`AND (v.CUSTOMER_NO, v.METER_NO) IN (${tuples})\n`);
    return true;
  }
  const customerNo = stripHyphen(textOf(query.customerNo));
  const meterNo = textOf(query.meterNo);
  if (customerNo && meterNo) {
    sql.add(`AND v.CUSTOMER_NO = ${sql.bind(customerNo)}\n`);
    sql.add(`AND v.METER_NO = ${sql.bind(meterNo)}\n`);
    return true;
  }
  if (meterNo) {
    sql.add(`AND v.METER_NO = ${sql.bind(meterNo)}\n`);
    return true;
  }
  if (customerNo) {
    sql.add(`AND v.CUSTOMER_NO = ${sql.bind(customerNo)}\n`);
    return true;
  }
  return false;
}

function appendEq(sql: Sql, column: string, raw: string | undefined): void {
  const value = textOf(raw);
  if (!value) return;
  sql.add(`AND ${column} = ${sql.bind(value.slice(0, 80))}\n`);
}

function appendSearch(
  sql: Sql,
  keywordRaw: string | undefined,
  keys: string[] | undefined
): void {
  const keyword = textOf(keywordRaw);
  if (!keyword || !keys?.length) return;
  const exprs = [...new Set(keys.map((key) => SEARCH_COLUMN[key]).filter(Boolean))];
  if (!exprs.length) return;
  const safe = keyword.slice(0, 80);
  const idSafe = stripHyphen(safe);
  sql.add('AND (\n');
  exprs.forEach((expr, index) => {
    sql.add(index > 0 ? '  OR ' : '  ');
    if (expr.endsWith('CUSTOMER_NO') && idSafe) {
      sql.add(`REPLACE(${expr}, '-', '') LIKE '%' || ${sql.bind(idSafe)} || '%'\n`);
    } else {
      sql.add(`${expr} LIKE '%' || ${sql.bind(safe)} || '%'\n`);
    }
  });
  sql.add(')\n');
}

function appendBlockFilters(
  sql: Sql,
  query: WimsListQuery | WimsStatQuery,
  opts?: {
    usePairJoin?: boolean;
    withSearch?: boolean;
  }
): boolean {
  const hasId = appendIdFilter(sql, query, { usePairJoin: opts?.usePairJoin });
  if (!hasId) return false;
  if ('gojikind' in query && textOf(query.gojikind)) {
    appendEq(sql, 'v.GOJIKIND', query.gojikind);
  }
  if ('jocode' in query) appendEq(sql, 'v.JOCODE', query.jocode);
  if (opts?.withSearch !== false && 'searchKeyword' in query) {
    appendSearch(sql, query.searchKeyword, query.searchKeys);
  }
  return true;
}

/** pairs 가 있으면 문장 선두 WITH pair_ids 를 붙인다. */
function prependPairWith(sql: Sql, query: { pairs?: WimsPair[] }): boolean {
  const pairs = cleanPairs(query.pairs);
  if (!pairs.length) return false;
  sql.add('WITH ');
  appendPairCte(sql, pairs);
  return true;
}

/** V_BLOCKINFO 단일 뷰 FROM 절 (필터 포함). 실패 시 false */
function appendBlockFrom(
  sql: Sql,
  schema: string,
  query: WimsListQuery | WimsStatQuery,
  opts?: { withSearch?: boolean; usePairJoin?: boolean }
): boolean {
  sql.add(`(\nSELECT ${SELECT_BLOCK}\nFROM ${schema}.V_BLOCKINFO v\nWHERE 1=1\n`);
  if (
    !appendBlockFilters(sql, query, {
      usePairJoin: opts?.usePairJoin,
      withSearch: opts?.withSearch,
    })
  ) {
    return false;
  }
  sql.add(') v\n');
  return true;
}

function mapHistory(row: Record<string, unknown>): WimsHistoryRow {
  const cell = (key: string) => textOf(pick(row, key));
  const mapped: WimsHistoryRow = {
    nabgiDate: cell('NABGIDATE'),
    ymCustNo: cell('YM_CUSTNO'),
    meterYm: cell('METER_YM'),
    meterDay: cell('METER_DAY'),
    nowgumDate: cell('NOWGUMDATE'),
    customerNo: cell('CUSTOMER_NO'),
    meterNo: cell('METER_NO'),
    dongcode: cell('DONGCODE'),
    admDong: cell('ADM_DONG'),
    suname: cell('SUNAME'),
    suytelno: cell('SUYTELNO'),
    lostnoAddr: cell('LOSTNO_ADDR'),
    roadAddr: cell('ROAD_ADDR'),
    befgumchim: cell('BEFGUMCHIM'),
    nowgumchim: cell('NOWGUMCHIM'),
    useQty: cell('USE_QTY'),
    jojQty: cell('JOJ_QTY'),
    supcode: cell('SUPCODE'),
    induty: cell('INDUTY'),
    sgucode: cell('SGUCODE'),
    diam: cell('DIAM'),
    blockName: cell('BLOCK_NAME'),
    areaCd: cell('AREA_CD'),
    blockName2: cell('BLOCK_NAME2'),
    areaCd2: cell('AREA_CD2'),
    jocode: cell('JOCODE'),
    delYn: cell('DEL_YN'),
    gojikind: cell('GOJIKIND'),
    freeQty: cell('FREE_QTY'),
    hfreeQty: cell('HFREE_QTY'),
    wfreeQty: cell('WFREE_QTY'),
    gafreeQty: cell('GAFREE_QTY'),
    hgafreeQty: cell('HGAFREE_QTY'),
    wgafreeQty: cell('WGAFREE_QTY'),
    totalQty: '',
  };
  mapped.totalQty = calcWimsTotalQty(mapped);
  return mapped;
}

function mapStat(row: Record<string, unknown>): WimsStatRow {
  const num = (key: string): number | null => {
    const value = pick(row, key);
    if (value == null || value === '') return null;
    const n = Number(value);
    return Number.isFinite(n) ? n : null;
  };
  return {
    customerNo: textOf(pick(row, 'customerNo')),
    meterNo: textOf(pick(row, 'meterNo')),
    induty: textOf(pick(row, 'induty')),
    suname: textOf(pick(row, 'suname')),
    roadAddr: textOf(pick(row, 'roadAddr')),
    avgUseQty: num('avgUseQty'),
    avgTotalQty: num('avgTotalQty'),
    delYn: textOf(pick(row, 'delYn')),
  };
}

function ymdOrEmpty(raw: string | undefined): string {
  const digits = textOf(raw).replace(/\D/g, '');
  return digits.length >= 8 ? digits.slice(0, 8) : '';
}

function requireSchema(): string {
  if (!isWimsConfigured()) throw new WimsNotConfiguredError();
  const schema = getWimsSchema();
  if (!schema || !/^[A-Z0-9_]+$/.test(schema)) throw new WimsNotConfiguredError();
  return schema;
}

function clampPageSize(value: number | undefined): number {
  const n = Math.floor(Number(value));
  if (!Number.isFinite(n) || n < 1) return WIMS_PAGE_SIZE;
  return Math.min(200, n);
}

export async function selectMetersInParcel(pnu: string): Promise<WimsMeter[]> {
  const code = textOf(pnu);
  if (!/^\d{19}$/.test(code)) return [];
  // 필지 1건 + 계량기 GIST(&&) 후보만 Within — 전체 계량기 변환 스캔 방지
  const result = await pool.query(
    `WITH parcel AS (
       SELECT
         CASE
           WHEN ST_SRID(geom) = 0 THEN ST_SetSRID(geom, 5181)
           ELSE geom
         END AS g
       FROM public_layer.jijuk
       WHERE pnu = $1
         AND geom IS NOT NULL
       LIMIT 1
     )
     SELECT
       w.hom_num,
       w.hom_nam,
       w.hom_adr,
       w.met_num,
       ST_AsGeoJSON(
         ST_Transform(
           CASE
             WHEN ST_SRID(w.geom) = 0 THEN ST_SetSRID(w.geom, 5181)
             WHEN ST_SRID(w.geom) = 5181 THEN w.geom
             ELSE ST_Transform(w.geom, 5181)
           END,
           3857
         )
       ) AS geom
     FROM layer.wtl_meta_ps w
     CROSS JOIN parcel p
     WHERE w.geom IS NOT NULL
       AND w.geom && p.g
       AND ST_Within(
         CASE
           WHEN ST_SRID(w.geom) = 0 THEN ST_SetSRID(w.geom, 5181)
           WHEN ST_SRID(w.geom) = 5181 THEN w.geom
           ELSE ST_Transform(w.geom, 5181)
         END,
         p.g
       )
     ORDER BY w.hom_num ASC`,
    [code]
  );
  return result.rows.map((row) => ({
    homNum: textOf(row.hom_num),
    homNam: textOf(row.hom_nam),
    homAdr: textOf(row.hom_adr),
    metNum: textOf(row.met_num),
    geom: row.geom == null ? null : String(row.geom),
  }));
}

export function pairsFromMeters(meters: WimsMeter[]): WimsPair[] {
  return cleanPairs(meters.map((meter) => ({ customerNo: meter.homNum, meterNo: meter.metNum })));
}

/** 목록+총건수 1회 조회 (COUNT(*) OVER) */
export async function selectHistoryPage(
  query: WimsListQuery
): Promise<{ rows: WimsHistoryRow[]; totalCount: number }> {
  const schema = requireSchema();
  const pageSize = clampPageSize(query.pageSize);
  const page = Math.max(1, Math.floor(Number(query.page) || 1));
  const offset = (page - 1) * pageSize;
  const usePairJoin = cleanPairs(query.pairs).length > 0;

  const sql = new Sql();
  if (usePairJoin) prependPairWith(sql, query);
  sql.add('SELECT * FROM (\n');
  sql.add('  SELECT v.*, COUNT(*) OVER() AS TOTAL_CNT\n');
  sql.add('  FROM ');
  if (!appendBlockFrom(sql, schema, query, { usePairJoin })) {
    return { rows: [], totalCount: 0 };
  }
  sql.add(`  ORDER BY ${METER_DAY_YMD} DESC NULLS LAST\n`);
  sql.add(')\n');
  sql.add(`OFFSET ${sql.bind(offset)} ROWS\n`);
  sql.add(`FETCH NEXT ${sql.bind(pageSize)} ROWS ONLY\n`);

  const rows = await wimsExecute(sql.text(), sql.binds);
  const totalRaw = rows[0] ? pick(rows[0], 'TOTAL_CNT') : 0;
  const totalCount = Number(totalRaw);
  return {
    rows: rows.map(mapHistory),
    totalCount: Number.isFinite(totalCount) ? totalCount : 0,
  };
}

export async function selectHistory(
  query: WimsListQuery,
  order: 'page' | 'excel'
): Promise<WimsHistoryRow[]> {
  if (order === 'page') {
    const page = await selectHistoryPage(query);
    return page.rows;
  }
  const schema = requireSchema();
  const usePairJoin = cleanPairs(query.pairs).length > 0;
  const sql = new Sql();
  if (usePairJoin) prependPairWith(sql, query);
  sql.add('SELECT v.*\nFROM ');
  if (!appendBlockFrom(sql, schema, query, { usePairJoin })) return [];
  sql.add(
    `ORDER BY CASE WHEN ${METER_DAY_YMD} IS NULL THEN 1 ELSE 0 END ASC, ${METER_DAY_YMD} DESC\n`
  );
  const rows = await wimsExecute(sql.text(), sql.binds);
  return rows.map(mapHistory);
}

export async function selectHistoryCount(query: WimsListQuery): Promise<number> {
  const schema = requireSchema();
  const usePairJoin = cleanPairs(query.pairs).length > 0;
  const sql = new Sql();
  if (usePairJoin) prependPairWith(sql, query);
  sql.add('SELECT COUNT(*) AS CNT\nFROM ');
  if (!appendBlockFrom(sql, schema, query, { usePairJoin })) return 0;
  const rows = await wimsExecute(sql.text(), sql.binds);
  const raw = rows[0] ? pick(rows[0], 'CNT') : 0;
  const count = Number(raw);
  return Number.isFinite(count) ? count : 0;
}

export async function selectStat(query: WimsStatQuery): Promise<WimsStatRow[]> {
  const schema = requireSchema();
  const pairs = cleanPairs(query.pairs);
  const usePairJoin = pairs.length > 0;
  const start = ymdOrEmpty(query.startYmd);
  const end = ymdOrEmpty(query.endYmd);
  const sql = new Sql();

  if (usePairJoin) {
    sql.add('WITH ');
    appendPairCte(sql, pairs);
  }
  sql.add('SELECT\n');
  sql.add('  v.CUSTOMER_NO AS "customerNo",\n');
  sql.add('  v.METER_NO AS "meterNo",\n');
  sql.add(
    `  MAX(v.INDUTY) KEEP (DENSE_RANK LAST ORDER BY ${METER_DAY_YMD} NULLS FIRST) AS "induty",\n`
  );
  sql.add(
    `  MAX(v.SUNAME) KEEP (DENSE_RANK LAST ORDER BY ${METER_DAY_YMD} NULLS FIRST) AS "suname",\n`
  );
  sql.add(
    `  MAX(v.ROAD_ADDR) KEEP (DENSE_RANK LAST ORDER BY ${METER_DAY_YMD} NULLS FIRST) AS "roadAddr",\n`
  );
  sql.add('  AVG(v.USE_QTY) AS "avgUseQty",\n');
  // 총사용료 = 사용료/가산금 합 (조정량 제외). 전부 NULL이면 평균에서 제외
  sql.add('  AVG(CASE\n');
  sql.add('    WHEN v.FREE_QTY IS NULL AND v.HFREE_QTY IS NULL AND v.WFREE_QTY IS NULL\n');
  sql.add('     AND v.GAFREE_QTY IS NULL AND v.HGAFREE_QTY IS NULL AND v.WGAFREE_QTY IS NULL THEN NULL\n');
  sql.add('    ELSE NVL(v.FREE_QTY,0)+NVL(v.HFREE_QTY,0)+NVL(v.WFREE_QTY,0)\n');
  sql.add('       +NVL(v.GAFREE_QTY,0)+NVL(v.HGAFREE_QTY,0)+NVL(v.WGAFREE_QTY,0)\n');
  sql.add('  END) AS "avgTotalQty",\n');
  sql.add(
    `  MAX(v.DEL_YN) KEEP (DENSE_RANK LAST ORDER BY ${METER_DAY_YMD} NULLS FIRST) AS "delYn"\n`
  );
  sql.add(`FROM ${schema}.V_BLOCKINFO v\n`);
  sql.add('WHERE 1=1\n');
  if (!appendIdFilter(sql, query, { usePairJoin })) return [];
  if (start) sql.add(`AND ${METER_DAY_YMD} >= ${sql.bind(start)}\n`);
  if (end) sql.add(`AND ${METER_DAY_YMD} <= ${sql.bind(end)}\n`);
  sql.add('GROUP BY v.CUSTOMER_NO, v.METER_NO\n');
  sql.add('ORDER BY v.CUSTOMER_NO ASC, v.METER_NO ASC');

  const rows = await wimsExecute(sql.text(), sql.binds);
  return rows.map(mapStat);
}

export async function loadParcelWims(pnu: string): Promise<WimsParcelResult> {
  const meters = await selectMetersInParcel(pnu);
  const pairs = pairsFromMeters(meters);
  if (!pairs.length) {
    return { meters, statList: [], dataList: [], totalCount: 0 };
  }
  const listQuery: WimsListQuery = { pairs, page: 1, pageSize: WIMS_PAGE_SIZE };
  const [statList, page] = await Promise.all([
    selectStat({ pairs }),
    selectHistoryPage(listQuery),
  ]);
  return {
    meters,
    statList,
    dataList: page.rows,
    totalCount: page.totalCount,
  };
}
