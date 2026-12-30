/**
 * 하수도 자산 등록양식(처리장 설비 26종·건물·구축물·토지) — layer.swl_eqp_* / layer.swl_ast_* 읽기.
 * 기술진단: layer.swl_diag_info / swl_diag_asset. 적재: scripts/swl-asset/load_swl_assets.py, load_swl_diag.py.
 * 처리장 상세 탭(lib/swlAsset)이 쓰는 모양으로 돌려준다.
 */
import { sql } from 'drizzle-orm';
import db from '@/database/db';
import { SWL_EQUIP_TYPES, swlEquipTable } from '@/lib/swlAsset/swlAsset';

const AST_TABLES: Record<string, string> = {
  swl_ast_bld: '건물',
  swl_ast_str: '구축물',
  swl_ast_lnd: '토지',
};
/** 칸 목록에서 뺄 관리용 칸 */
const META_COLS = new Set(['ogc_fid', 'dran_idn', 'plant_nam', 'src_file', 'src_row', '소속시설']);

export type SwlAssetTableData = {
  cols: string[];
  /** [처리장 이름, ...cols 순서의 값] */
  rows: Array<Array<string | number | null>>;
};

/**
 * 숫자로만 된 문자열은 숫자로 (자료 JSON 과 같은 모양).
 * 되돌렸을 때 글자가 달라지는 값('2013.10' 같은 연월, 0 으로 시작하는 번호)은 문자열 그대로
 */
function cellValue(v: unknown): string | number | null {
  if (v == null) return null;
  const s = String(v);
  if (/^-?\d{1,15}(\.\d+)?$/.test(s) && String(Number(s)) === s) return Number(s);
  return s;
}

function tableMap(): Record<string, string> {
  const m: Record<string, string> = { ...AST_TABLES };
  for (const e of SWL_EQUIP_TYPES) m[swlEquipTable(e.code)] = e.kor;
  return m;
}

/** 종류(한글 이름) → 표. 테이블이 없으면 그 종류는 빠진다 */
export async function listAll(): Promise<{ assets: Record<string, SwlAssetTableData> }> {
  const map = tableMap();
  const names = Object.keys(map);
  const colRes = await db.execute(
    sql.raw(
      `SELECT table_name AS t, column_name AS c FROM information_schema.columns
       WHERE table_schema = 'layer' AND table_name IN (${names.map((n) => `'${n}'`).join(',')})
       ORDER BY table_name, ordinal_position`
    )
  );
  const colsOf = new Map<string, string[]>();
  for (const r of colRes.rows ?? []) {
    const { t, c } = r as { t: string; c: string };
    if (!colsOf.has(t)) colsOf.set(t, []);
    colsOf.get(t)!.push(c);
  }
  const assets: Record<string, SwlAssetTableData> = {};
  for (const table of names) {
    const all = colsOf.get(table);
    if (!all) continue;
    const cols = all.filter((c) => !META_COLS.has(c));
    const select = ['plant_nam', ...cols].map((c) => `"${c.replace(/"/g, '""')}"`).join(', ');
    const res = await db.execute(
      sql.raw(`SELECT ${select} FROM layer."${table}" ORDER BY ogc_fid`)
    );
    const rows = (res.rows ?? []).map((r) => {
      const rec = r as Record<string, unknown>;
      return [String(rec.plant_nam ?? ''), ...cols.map((c) => cellValue(rec[c]))];
    });
    assets[map[table]] = { cols, rows };
  }
  return { assets };
}

type DiagRow = { sheet: string; at: string | null; meas: unknown; score: unknown };

/** 기술진단 — diag: '처리장|자산코드' → 진단표 목록(진단일 순), diagInfo: 용역 이력 */
export async function listDiag(): Promise<{
  diag: Record<string, DiagRow[]>;
  diagInfo: Array<{
    plant: string;
    name: string | null;
    period: string | null;
    amount: string | null;
    contractor: string | null;
    note: string | null;
  }>;
}> {
  const assetRes = await db.execute(
    sql.raw(
      `SELECT plant_nam AS plant, asset_code AS code, sheet, diag_at AS at, meas, score
       FROM layer.swl_diag_asset ORDER BY ogc_fid`
    )
  );
  const diag: Record<string, DiagRow[]> = {};
  for (const r of assetRes.rows ?? []) {
    const x = r as { plant: string; code: string; sheet: string; at: string | null; meas: unknown; score: unknown };
    (diag[`${x.plant}|${x.code}`] ??= []).push({ sheet: x.sheet, at: x.at, meas: x.meas, score: x.score });
  }
  const infoRes = await db.execute(
    sql.raw(
      `SELECT plant_nam AS plant, svc_name AS name, period, amount, contractor, note
       FROM layer.swl_diag_info ORDER BY ogc_fid`
    )
  );
  const diagInfo = (infoRes.rows ?? []).map((r) => r as {
    plant: string;
    name: string | null;
    period: string | null;
    amount: string | null;
    contractor: string | null;
    note: string | null;
  });
  return { diag, diagInfo };
}
