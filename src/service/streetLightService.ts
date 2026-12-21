/**
 * 가로등 — 수급(rdl_lamp_ps, 도로과) + 공공(street_lamp, 재난안전) 통합 목록·상세 (조회 전용)
 */
import { pool } from '@/database/db';

type Params = Record<string, unknown>;

export type StreetLightSource = 'supply' | 'public';

export type StreetLightListItem = {
  key: string;
  source: StreetLightSource;
  sourceLabel: string;
  id: string;
  location: string;
  manageNo: string;
  lon: number | null;
  lat: number | null;
};

export type StreetLightSupplyDetail = {
  source: 'supply';
  id: string;
  manageNo: string;
  fcltType: string;
  hangdong: string;
  roadLine: string;
  detailArea: string;
  addr: string;
  panelBox: string;
  branchNo: string;
  lampSeq: string;
  fixtureType: string;
  fixtureVendor: string;
  lampType: string;
  lampWatt: string;
  lampQty: string;
  fixtureInstallYmd: string;
  warrantyYmd: string;
  poleType: string;
  poleShape: string;
  poleHeightM: string;
  installYmd: string;
  removeYmd: string;
  memo: string;
  lon: number | null;
  lat: number | null;
};

export type StreetLightPublicDetail = {
  source: 'public';
  id: string;
  manageNo: string;
  fcltCd: string;
  fcltType: string;
  addr: string;
  roadNmAddr: string;
  stdgCtpvCd: string;
  stdgSggCd: string;
  stdgEmdCd: string;
  sn: string;
  manager: string;
  dataSource: string;
  lon: number | null;
  lat: number | null;
};

const SUPPLY_TABLE = 'rdl_lamp_ps';
const PUBLIC_TABLE = 'street_lamp';

function tx(v: unknown): string {
  return String(v ?? '').trim();
}

function toNum(v: unknown): number | null {
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

async function tableExists(table: string): Promise<boolean> {
  const res = await pool.query<{ r: string | null }>(`SELECT to_regclass($1) AS r`, [
    `layer.${table}`,
  ]);
  return Boolean(res.rows[0]?.r);
}

/** 위치: 행정동(앞 숫자 코드 제거, 00 부서코드 제외) + 세부지역. 없으면 주소 */
function locationOfSupply(hangdong: string, detailArea: string, addr: string): string {
  const hangRaw = tx(hangdong);
  const hang = /^00/.test(hangRaw) ? '' : hangRaw.replace(/^\d+/, '').trim();
  const area = tx(detailArea);
  const joined = [hang, area].filter(Boolean).join(' ');
  return joined || tx(addr) || '-';
}

function locationOfPublic(row: {
  addr?: unknown;
  roadNmAddr?: unknown;
  stdgEmdCd?: unknown;
}): string {
  const addr = tx(row.addr);
  if (addr) return addr;
  const road = tx(row.roadNmAddr);
  if (road) return road;
  const emd = tx(row.stdgEmdCd);
  return emd || '-';
}

function makeKey(source: StreetLightSource, id: string): string {
  return `${source}:${id}`;
}

export function parseStreetLightKey(
  key: string | null | undefined
): { source: StreetLightSource; id: string } | null {
  const s = tx(key);
  const m = /^(supply|public):(.+)$/.exec(s);
  if (!m) return null;
  const source = m[1] as StreetLightSource;
  const id = tx(m[2]);
  if (!id) return null;
  return { source, id };
}

function supplyWhere(keyword: string): { whereSql: string; params: unknown[] } {
  const params: unknown[] = [];
  const whereParts: string[] = ['t.geom IS NOT NULL'];
  if (keyword) {
    params.push(`%${keyword}%`);
    const i = params.length;
    whereParts.push(
      `(t.manage_no ILIKE $${i} OR t.addr ILIKE $${i} OR t.hangdong ILIKE $${i} OR t.detail_area ILIKE $${i})`
    );
  }
  return { whereSql: whereParts.join(' AND '), params };
}

/** 재난안전 목록: 한글로 시작하는 값 먼저, 그다음 숫자. 안의 숫자는 크기 순 */
function hangulThenNumberOrderSql(expr: string, idExpr: string): string {
  const v = `btrim(COALESCE(${expr}, ''))`;
  return `
    CASE
      WHEN ${v} ~ '^[가-힣]' THEN 0
      WHEN ${v} ~ '^[0-9]' THEN 1
      ELSE 2
    END ASC,
    regexp_replace(${v}, '[0-9].*$', '') ASC,
    NULLIF(substring(${v} from '[0-9]+'), '')::bigint ASC NULLS LAST,
    ${v} ASC,
    ${idExpr} ASC
  `;
}

function publicWhere(keyword: string): { whereSql: string; params: unknown[] } {
  const params: unknown[] = [];
  const whereParts: string[] = ['t.geom IS NOT NULL'];
  if (keyword) {
    params.push(`%${keyword}%`);
    const i = params.length;
    whereParts.push(
      `(t.fclt_cd ILIKE $${i} OR t.sn ILIKE $${i} OR t.addr ILIKE $${i} OR t.road_nm_addr ILIKE $${i} OR t.fclt_gvmnfc_nm ILIKE $${i} OR t.stdg_emd_cd ILIKE $${i})`
    );
  }
  return { whereSql: whereParts.join(' AND '), params };
}

async function countSupply(keyword: string): Promise<number> {
  if (!(await tableExists(SUPPLY_TABLE))) return 0;
  const { whereSql, params } = supplyWhere(keyword);
  const res = await pool.query<{ c: string }>(
    `SELECT COUNT(*)::text AS c FROM layer.${SUPPLY_TABLE} t WHERE ${whereSql}`,
    params
  );
  return Number(res.rows[0]?.c ?? 0) || 0;
}

async function countPublic(keyword: string): Promise<number> {
  if (!(await tableExists(PUBLIC_TABLE))) return 0;
  const { whereSql, params } = publicWhere(keyword);
  const res = await pool.query<{ c: string }>(
    `SELECT COUNT(*)::text AS c FROM layer.${PUBLIC_TABLE} t WHERE ${whereSql}`,
    params
  );
  return Number(res.rows[0]?.c ?? 0) || 0;
}

async function listSupply(
  keyword: string,
  limit: number,
  offset: number
): Promise<StreetLightListItem[]> {
  if (!(await tableExists(SUPPLY_TABLE))) return [];

  const { whereSql, params } = supplyWhere(keyword);
  params.push(limit, offset);

  const res = await pool.query<Record<string, unknown>>(
    `SELECT t.id::text AS row_id, t.manage_no, t.hangdong, t.detail_area, t.addr, t.lon, t.lat
     FROM layer.${SUPPLY_TABLE} t
     WHERE ${whereSql}
     ORDER BY t.id ASC
     LIMIT $${params.length - 1} OFFSET $${params.length}`,
    params
  );

  return res.rows.map((row) => {
    const id = tx(row.row_id);
    return {
      key: makeKey('supply', id),
      source: 'supply' as const,
      sourceLabel: '도로과',
      id,
      location: locationOfSupply(tx(row.hangdong), tx(row.detail_area), tx(row.addr)),
      manageNo: tx(row.manage_no) || id,
      lon: toNum(row.lon),
      lat: toNum(row.lat),
    };
  });
}

async function listPublic(
  keyword: string,
  limit: number,
  offset: number
): Promise<StreetLightListItem[]> {
  if (!(await tableExists(PUBLIC_TABLE))) return [];

  const { whereSql, params } = publicWhere(keyword);
  params.push(limit, offset);

  const res = await pool.query<Record<string, unknown>>(
    `SELECT t.id::text AS row_id, t.fclt_cd, t.sn, t.addr, t.road_nm_addr, t.stdg_emd_cd, t.lon, t.lat
     FROM layer.${PUBLIC_TABLE} t
     WHERE ${whereSql}
     ORDER BY ${hangulThenNumberOrderSql(
       `COALESCE(NULLIF(btrim(t.addr), ''), NULLIF(btrim(t.road_nm_addr), ''), NULLIF(btrim(t.fclt_gvmnfc_nm), ''), NULLIF(btrim(t.stdg_emd_cd), ''), '')`,
       't.id'
     )}
     LIMIT $${params.length - 1} OFFSET $${params.length}`,
    params
  );

  return res.rows.map((row) => {
    const id = tx(row.row_id);
    return {
      key: makeKey('public', id),
      source: 'public' as const,
      sourceLabel: '재난안전',
      id,
      location: locationOfPublic({
        addr: row.addr,
        roadNmAddr: row.road_nm_addr,
        stdgEmdCd: row.stdg_emd_cd,
      }),
      manageNo: tx(row.fclt_cd) || tx(row.sn) || id,
      lon: toNum(row.lon),
      lat: toNum(row.lat),
    };
  });
}

/** 분전함 관리번호와 가로등 소속분전함 이름이 같은 도로과 가로등 */
export async function listByPanelBox(
  p: Params
): Promise<{ items: StreetLightListItem[]; total: number }> {
  const manageNo = tx(p.manageNo);
  if (!manageNo || manageNo === '-') return { items: [], total: 0 };
  if (!(await tableExists(SUPPLY_TABLE))) return { items: [], total: 0 };

  const res = await pool.query<Record<string, unknown>>(
    `SELECT t.id::text AS row_id, t.manage_no, t.hangdong, t.detail_area, t.addr, t.lon, t.lat
     FROM layer.${SUPPLY_TABLE} t
     WHERE btrim(t.panel_box) = $1
       AND t.lon IS NOT NULL
       AND t.lat IS NOT NULL
     ORDER BY t.id ASC
     LIMIT 5000`,
    [manageNo]
  );

  const items = res.rows.map((row) => {
    const id = tx(row.row_id);
    return {
      key: makeKey('supply', id),
      source: 'supply' as const,
      sourceLabel: '도로과',
      id,
      location: locationOfSupply(tx(row.hangdong), tx(row.detail_area), tx(row.addr)),
      manageNo: tx(row.manage_no) || id,
      lon: toNum(row.lon),
      lat: toNum(row.lat),
    };
  });
  return { items, total: items.length };
}

async function listMerged(
  keyword: string,
  source: StreetLightSource | 'all' | '',
  limit: number,
  offset: number
): Promise<{ items: StreetLightListItem[]; total: number }> {
  const wantSupply = !source || source === 'all' || source === 'supply';
  const wantPublic = !source || source === 'all' || source === 'public';

  if (wantSupply && !wantPublic) {
    const [items, total] = await Promise.all([
      listSupply(keyword, limit, offset),
      countSupply(keyword),
    ]);
    return { items, total };
  }
  if (wantPublic && !wantSupply) {
    const [items, total] = await Promise.all([
      listPublic(keyword, limit, offset),
      countPublic(keyword),
    ]);
    return { items, total };
  }

  const [supplyTotal, publicTotal] = await Promise.all([
    countSupply(keyword),
    countPublic(keyword),
  ]);
  const total = supplyTotal + publicTotal;
  let items: StreetLightListItem[] = [];
  if (offset < supplyTotal) {
    const supply = await listSupply(keyword, limit, offset);
    items = supply;
    const remain = limit - supply.length;
    if (remain > 0) {
      const pub = await listPublic(keyword, remain, 0);
      items = [...items, ...pub];
    }
  } else {
    items = await listPublic(keyword, limit, offset - supplyTotal);
  }
  return { items, total };
}

export async function list(
  p: Params
): Promise<{ items: StreetLightListItem[]; total: number }> {
  const keyword = tx(p.keyword);
  const source = tx(p.source) as StreetLightSource | 'all' | '';
  const limit = Math.min(2000, Math.max(1, Number(p.limit ?? 200)));
  const offset = Math.max(0, Math.trunc(Number(p.offset ?? 0)));
  return listMerged(keyword, source, limit, offset);
}

/** 지도 점용 — 페이지 없이 좌표·표시용 필드만 최대치까지 */
export async function listPoints(
  p: Params
): Promise<{ items: StreetLightListItem[]; total: number }> {
  const keyword = tx(p.keyword);
  const source = tx(p.source) as StreetLightSource | 'all' | '';
  const limit = Math.min(20000, Math.max(1, Number(p.limit ?? 20000)));
  return listMerged(keyword, source, limit, 0);
}

export async function getSupply(
  p: Params
): Promise<{ item: StreetLightSupplyDetail | null }> {
  const id = tx(p.id);
  if (!id) return { item: null };
  if (!(await tableExists(SUPPLY_TABLE))) return { item: null };

  const res = await pool.query<Record<string, unknown>>(
    `SELECT t.* FROM layer.${SUPPLY_TABLE} t WHERE t.id::text = $1 LIMIT 1`,
    [id]
  );
  const row = res.rows[0];
  if (!row) return { item: null };

  const v = (c: string) => tx(row[c]) || '-';
  return {
    item: {
      source: 'supply',
      id: tx(row.id),
      manageNo: tx(row.manage_no) || tx(row.id),
      fcltType: v('fclt_type'),
      hangdong: v('hangdong'),
      roadLine: v('road_line'),
      detailArea: v('detail_area'),
      addr: v('addr'),
      panelBox: v('panel_box'),
      branchNo: v('branch_no'),
      lampSeq: v('lamp_seq'),
      fixtureType: v('fixture_type'),
      fixtureVendor: v('fixture_vendor'),
      lampType: v('lamp_type'),
      lampWatt: v('lamp_watt'),
      lampQty: v('lamp_qty'),
      fixtureInstallYmd: v('fixture_install_ymd'),
      warrantyYmd: v('warranty_ymd'),
      poleType: v('pole_type'),
      poleShape: v('pole_shape'),
      poleHeightM: v('pole_height_m'),
      installYmd: v('install_ymd'),
      removeYmd: v('remove_ymd'),
      memo: v('memo'),
      lon: toNum(row.lon),
      lat: toNum(row.lat),
    },
  };
}

export async function getPublic(
  p: Params
): Promise<{ item: StreetLightPublicDetail | null }> {
  const id = tx(p.id);
  if (!id) return { item: null };
  if (!(await tableExists(PUBLIC_TABLE))) return { item: null };

  const res = await pool.query<Record<string, unknown>>(
    `SELECT t.* FROM layer.${PUBLIC_TABLE} t WHERE t.id::text = $1 LIMIT 1`,
    [id]
  );
  const row = res.rows[0];
  if (!row) return { item: null };

  const v = (c: string) => tx(row[c]) || '-';
  return {
    item: {
      source: 'public',
      id: tx(row.id),
      manageNo: tx(row.fclt_cd) || tx(row.sn) || tx(row.id),
      fcltCd: v('fclt_cd'),
      fcltType: v('fclt_type'),
      addr: v('addr'),
      roadNmAddr: v('road_nm_addr'),
      stdgCtpvCd: v('stdg_ctpv_cd'),
      stdgSggCd: v('stdg_sgg_cd'),
      stdgEmdCd: v('stdg_emd_cd'),
      sn: v('sn'),
      manager: v('fclt_gvmnfc_nm'),
      dataSource: v('source') === '-' ? '재난안전데이터공유플랫폼' : v('source'),
      lon: toNum(row.lon),
      lat: toNum(row.lat),
    },
  };
}

export async function get(
  p: Params
): Promise<{
  item: StreetLightSupplyDetail | StreetLightPublicDetail | null;
}> {
  const parsed = parseStreetLightKey(tx(p.key)) ?? {
    source: tx(p.source) as StreetLightSource,
    id: tx(p.id),
  };
  if (!parsed.source || !parsed.id) return { item: null };
  if (parsed.source === 'supply') {
    const r = await getSupply({ id: parsed.id });
    return { item: r.item };
  }
  if (parsed.source === 'public') {
    const r = await getPublic({ id: parsed.id });
    return { item: r.item };
  }
  return { item: null };
}
