import { call } from "@/lib/api";
import {
  unpaidLandPlaceExpenseFeeRows,
  type UnpaidLandRow,
} from "./unpaidLandCompensationModel";

export type UnpaidLandRowDtoClient = {
  id?: string;
  mgbsId?: string;
  ogcFid?: number | null;
  year?: number | null;
  addr?: string;
  jimok?: string;
  area?: string;
  owner?: string;
  usrCde?: string;
  a1?: string;
  a2?: string;
  a3?: string;
  b1?: string;
  b2?: string;
  b3?: string;
  c1?: string;
  c2?: string;
  c3?: string;
  regTrans?: string;
  remark?: string;
  expType?: string;
  expNm?: string;
  expAmt?: number | null;
  match?: string;
  geometry3857?: Record<string, unknown> | null;
  extent3857?: [number, number, number, number] | null;
};

function cell(v: unknown): string {
  return String(v ?? "").trim();
}

function numOrNull(v: unknown): number | null {
  if (v == null || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

export function mapUnpaidLandDtoToRow(dto: UnpaidLandRowDtoClient): UnpaidLandRow {
  const mgbsId = cell(dto.mgbsId || dto.id);
  return {
    id: mgbsId,
    mgbsId,
    ogcFid: numOrNull(dto.ogcFid),
    year: numOrNull(dto.year),
    addr: cell(dto.addr),
    jimok: cell(dto.jimok),
    area: cell(dto.area),
    owner: cell(dto.owner),
    usrCde: cell(dto.usrCde),
    a1: cell(dto.a1),
    a2: cell(dto.a2),
    a3: cell(dto.a3),
    b1: cell(dto.b1),
    b2: cell(dto.b2),
    b3: cell(dto.b3),
    c1: cell(dto.c1),
    c2: cell(dto.c2),
    c3: cell(dto.c3),
    regTrans: cell(dto.regTrans),
    remark: cell(dto.remark),
    expType: cell(dto.expType),
    expNm: cell(dto.expNm),
    expAmt: numOrNull(dto.expAmt),
    match: cell(dto.match) || "N",
    geometry3857: dto.geometry3857 ?? null,
    extent3857: dto.extent3857 ?? null,
    isNew: false,
  };
}

export function unpaidLandRowToSaveValues(row: UnpaidLandRow) {
  return {
    year: row.year,
    addr: row.addr,
    jimok: row.jimok,
    area: row.area,
    owner: row.owner,
    usrCde: row.usrCde,
    a1: row.a1,
    a2: row.a2,
    a3: row.a3,
    b1: row.b1,
    b2: row.b2,
    b3: row.b3,
    c1: row.c1,
    c2: row.c2,
    c3: row.c3,
    regTrans: row.regTrans,
    remark: row.remark,
    expType: row.expType,
    expNm: row.expNm,
    expAmt: row.expAmt,
    match: row.match || "N",
    geometry3857: row.geometry3857 ?? null,
  };
}

export async function fetchUnpaidLandRows(opts?: {
  year?: number | null;
  keyword?: string;
  includeGeom?: boolean;
}): Promise<{ rows: UnpaidLandRow[]; error?: string }> {
  const res = await call("", "POST", {
    service: "unpaidLandCompensationService",
    action: "listRows",
    params: {
      year: opts?.year ?? null,
      keyword: opts?.keyword ?? "",
      includeGeom: opts?.includeGeom !== false,
    },
  });
  const data = res?.data ?? res;
  if (data?.error) return { rows: [], error: String(data.error) };
  const raw = Array.isArray(data?.rows) ? (data.rows as UnpaidLandRowDtoClient[]) : [];
  return { rows: unpaidLandPlaceExpenseFeeRows(raw.map(mapUnpaidLandDtoToRow)) };
}

export async function saveUnpaidLandRows(
  rows: Array<{ mgbsId?: string; row: UnpaidLandRow }>
): Promise<{
  success: boolean;
  saved: number;
  errors: string[];
  results: Array<{ success: boolean; mgbsId?: string; error?: string }>;
}> {
  const res = await call("", "POST", {
    service: "unpaidLandCompensationService",
    action: "saveRows",
    params: {
      rows: rows.map((r) => ({
        mgbsId: r.row.isNew ? undefined : r.mgbsId || r.row.mgbsId,
        values: unpaidLandRowToSaveValues(r.row),
      })),
    },
  });
  const data = res?.data ?? res;
  const results = Array.isArray(data?.results)
    ? (data.results as Array<{ success?: boolean; mgbsId?: string; error?: string }>).map(
        (r) => ({
          success: r?.success !== false,
          mgbsId: r?.mgbsId ? String(r.mgbsId) : undefined,
          error: r?.error ? String(r.error) : undefined,
        })
      )
    : [];
  return {
    success: data?.success !== false && !(Array.isArray(data?.errors) && data.errors.length),
    saved: Number(data?.saved ?? 0) || 0,
    errors: Array.isArray(data?.errors) ? data.errors.map(String) : [],
    results,
  };
}

export async function deleteUnpaidLandRow(mgbsId: string): Promise<{ success: boolean; error?: string }> {
  const res = await call("", "POST", {
    service: "unpaidLandCompensationService",
    action: "deleteRow",
    params: { mgbsId },
  });
  const data = res?.data ?? res;
  if (data?.error) return { success: false, error: String(data.error) };
  return { success: data?.success !== false };
}

export async function fetchUnpaidLandLayerExtent3857(): Promise<[number, number, number, number] | null> {
  const res = await call("", "POST", {
    service: "unpaidLandCompensationService",
    action: "getLayerExtent3857",
    params: {},
  });
  const data = res?.data ?? res;
  const extent = data?.extent3857 as number[] | null | undefined;
  if (!Array.isArray(extent) || extent.length !== 4) return null;
  const nums = extent.map(Number);
  return nums.every((v) => Number.isFinite(v))
    ? (nums as [number, number, number, number])
    : null;
}
