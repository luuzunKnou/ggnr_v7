/**
 * 분전함 — 수급 분전함 엑셀 적재 테이블(rdl_panel_box_ps) 목록·상세 (조회 전용)
 */
import { pool } from '@/database/db';

type Params = Record<string, unknown>;

export type PanelBoxListItem = {
  key: string;
  id: string;
  location: string;
  manageNo: string;
  lon: number | null;
  lat: number | null;
};

export type PanelBoxDetail = {
  id: string;
  manageNo: string;
  fcltType: string;
  hangdong: string;
  roadLine: string;
  detailArea: string;
  addr: string;
  boxType: string;
  boxVendor: string;
  ctrlType: string;
  ctrlVendor: string;
  wireBreakerA: string;
  leakBreakerA: string;
  magnetContactor: string;
  surgeProtector: string;
  auxCtrl: string;
  meterNo: string;
  contractKw: string;
  custNo: string;
  openNo: string;
  modemSn: string;
  installVendor: string;
  firstInstallYmd: string;
  removeYmd: string;
  memo: string;
  lon: number | null;
  lat: number | null;
};

const TABLE = 'rdl_panel_box_ps';

function tx(v: unknown): string {
  return String(v ?? '').trim();
}

function toNum(v: unknown): number | null {
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

async function tableExists(): Promise<boolean> {
  const res = await pool.query<{ r: string | null }>(`SELECT to_regclass($1) AS r`, [
    `layer.${TABLE}`,
  ]);
  return Boolean(res.rows[0]?.r);
}

/** 위치: 행정동(앞 숫자 코드 제거, 00 부서코드 제외) + 세부지역. 없으면 주소 */
function locationOf(hangdong: string, detailArea: string, addr: string): string {
  const hangRaw = tx(hangdong);
  const hang = /^00/.test(hangRaw) ? '' : hangRaw.replace(/^\d+/, '').trim();
  const area = tx(detailArea);
  const joined = [hang, area].filter(Boolean).join(' ');
  return joined || tx(addr) || '-';
}

async function listInternal(
  keyword: string,
  limit: number,
  offset: number
): Promise<{ items: PanelBoxListItem[]; total: number }> {
  if (!(await tableExists())) return { items: [], total: 0 };

  const params: unknown[] = [];
  const whereParts: string[] = ['t.geom IS NOT NULL'];
  if (keyword) {
    params.push(`%${keyword}%`);
    const i = params.length;
    whereParts.push(
      `(t.manage_no ILIKE $${i} OR t.addr ILIKE $${i} OR t.hangdong ILIKE $${i} OR t.detail_area ILIKE $${i})`
    );
  }
  const whereSql = whereParts.join(' AND ');
  const countRes = await pool.query<{ c: string }>(
    `SELECT COUNT(*)::text AS c FROM layer.${TABLE} t WHERE ${whereSql}`,
    params
  );
  const total = Number(countRes.rows[0]?.c ?? 0) || 0;

  const listParams = [...params, limit, offset];
  const res = await pool.query<Record<string, unknown>>(
    `SELECT t.id::text AS row_id, t.manage_no, t.hangdong, t.detail_area, t.addr, t.lon, t.lat
     FROM layer.${TABLE} t
     WHERE ${whereSql}
     ORDER BY t.id ASC
     LIMIT $${listParams.length - 1} OFFSET $${listParams.length}`,
    listParams
  );

  const items = res.rows.map((row) => {
    const id = tx(row.row_id);
    return {
      key: id,
      id,
      location: locationOf(tx(row.hangdong), tx(row.detail_area), tx(row.addr)),
      manageNo: tx(row.manage_no) || id,
      lon: toNum(row.lon),
      lat: toNum(row.lat),
    };
  });
  return { items, total };
}

export async function list(
  p: Params
): Promise<{ items: PanelBoxListItem[]; total: number }> {
  const keyword = tx(p.keyword);
  const limit = Math.min(2000, Math.max(1, Number(p.limit ?? 200)));
  const offset = Math.max(0, Math.trunc(Number(p.offset ?? 0)));
  return listInternal(keyword, limit, offset);
}

/** 지도 점용 — 페이지 없이 최대치까지 */
export async function listPoints(
  p: Params
): Promise<{ items: PanelBoxListItem[]; total: number }> {
  const keyword = tx(p.keyword);
  const limit = Math.min(20000, Math.max(1, Number(p.limit ?? 20000)));
  return listInternal(keyword, limit, 0);
}

/** 가로등 소속분전함 이름과 같은 관리번호의 분전함 */
export async function getByManageNo(
  p: Params
): Promise<{ item: PanelBoxListItem | null }> {
  const manageNo = tx(p.manageNo);
  if (!manageNo || manageNo === '-') return { item: null };
  if (!(await tableExists())) return { item: null };

  const res = await pool.query<Record<string, unknown>>(
    `SELECT t.id::text AS row_id, t.manage_no, t.hangdong, t.detail_area, t.addr, t.lon, t.lat
     FROM layer.${TABLE} t
     WHERE btrim(t.manage_no) = $1
     LIMIT 1`,
    [manageNo]
  );
  const row = res.rows[0];
  if (!row) return { item: null };
  const id = tx(row.row_id);
  return {
    item: {
      key: id,
      id,
      location: locationOf(tx(row.hangdong), tx(row.detail_area), tx(row.addr)),
      manageNo: tx(row.manage_no) || id,
      lon: toNum(row.lon),
      lat: toNum(row.lat),
    },
  };
}

export async function get(p: Params): Promise<{ item: PanelBoxDetail | null }> {
  const id = tx(p.id);
  if (!id) return { item: null };
  if (!(await tableExists())) return { item: null };

  const res = await pool.query<Record<string, unknown>>(
    `SELECT t.* FROM layer.${TABLE} t WHERE t.id::text = $1 LIMIT 1`,
    [id]
  );
  const row = res.rows[0];
  if (!row) return { item: null };

  const v = (c: string) => tx(row[c]) || '-';
  return {
    item: {
      id: tx(row.id),
      manageNo: tx(row.manage_no) || tx(row.id),
      fcltType: v('fclt_type'),
      hangdong: v('hangdong'),
      roadLine: v('road_line'),
      detailArea: v('detail_area'),
      addr: v('addr'),
      boxType: v('box_type'),
      boxVendor: v('box_vendor'),
      ctrlType: v('ctrl_type'),
      ctrlVendor: v('ctrl_vendor'),
      wireBreakerA: v('wire_breaker_a'),
      leakBreakerA: v('leak_breaker_a'),
      magnetContactor: v('magnet_contactor'),
      surgeProtector: v('surge_protector'),
      auxCtrl: v('aux_ctrl'),
      meterNo: v('meter_no'),
      contractKw: v('contract_kw'),
      custNo: v('cust_no'),
      openNo: v('open_no'),
      modemSn: v('modem_sn'),
      installVendor: v('install_vendor'),
      firstInstallYmd: v('first_install_ymd'),
      removeYmd: v('remove_ymd'),
      memo: v('memo'),
      lon: toNum(row.lon),
      lat: toNum(row.lat),
    },
  };
}
