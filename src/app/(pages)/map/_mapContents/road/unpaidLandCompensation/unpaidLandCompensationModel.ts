/** 미지급용지 보상 — 화면 모델 (layer.gsan_mgbs_as) */

export const UNPAID_LAND_ROAD_TYPES = ["국도", "지방도", "시군도"] as const;
export type UnpaidLandRoadType = (typeof UNPAID_LAND_ROAD_TYPES)[number];

export type UnpaidLandEditField =
  | "year"
  | "addr"
  | "jimok"
  | "area"
  | "owner"
  | "usrCde"
  | "a1"
  | "a2"
  | "a3"
  | "b1"
  | "b2"
  | "b3"
  | "c1"
  | "c2"
  | "c3"
  | "regTrans"
  | "remark"
  | "expType"
  | "expNm"
  | "expAmt"
  | "match";

/** defineLayer 필드명(snake) → 화면 행 키 */
export const UNPAID_LAND_DEFINE_TO_EDIT: Record<string, UnpaidLandEditField> = {
  year: "year",
  addr: "addr",
  jimok: "jimok",
  area: "area",
  owner: "owner",
  usr_cde: "usrCde",
  a1: "a1",
  a2: "a2",
  a3: "a3",
  b1: "b1",
  b2: "b2",
  b3: "b3",
  c1: "c1",
  c2: "c2",
  c3: "c3",
  reg_trans: "regTrans",
  remark: "remark",
  exp_type: "expType",
  exp_nm: "expNm",
  exp_amt: "expAmt",
  match: "match",
};

/** 2단 엑셀 배치 — 왼쪽 기본열 (레이어설정 목록 체크된 것만 표시) */
export const UNPAID_LAND_EXCEL_LEFT = [
  "year",
  "mgbs_id",
  "addr",
  "jimok",
  "area",
  "owner",
  "usr_cde",
] as const;

/** 2단 엑셀 배치 — 국도·지방도·시군도 */
export const UNPAID_LAND_EXCEL_ROAD_GROUPS = [
  {
    key: "a",
    label: "국도",
    fields: ["a1", "a2", "a3"] as const,
    subLabels: ["필지", "면적", "금액"] as const,
  },
  {
    key: "b",
    label: "지방도",
    fields: ["b1", "b2", "b3"] as const,
    subLabels: ["필지", "면적", "금액"] as const,
  },
  {
    key: "c",
    label: "시군도",
    fields: ["c1", "c2", "c3"] as const,
    subLabels: ["필지", "면적", "금액"] as const,
  },
] as const;

/** 2단 엑셀 배치 — 오른쪽 기본열 */
export const UNPAID_LAND_EXCEL_RIGHT = [
  "reg_trans",
  "remark",
  "exp_type",
  "exp_nm",
  "exp_amt",
  "match",
] as const;

export function unpaidLandExcelBaseLabel(
  defineName: string,
  korName?: string | null
): string {
  const n = String(defineName ?? "").trim().toLowerCase();
  const kor = String(korName ?? "").trim();
  if (n === "mgbs_id") return kor || "연번";
  if (n === "year") return kor || "연도";
  if (n === "addr") return kor || "주소";
  if (n === "jimok") return kor || "지목";
  if (n === "area") return kor || "면적";
  if (n === "owner") return kor || "소유자";
  if (n === "usr_cde") return kor || "소유자코드";
  if (n === "reg_trans") return kor || "소유권이전";
  if (n === "remark") return kor || "비고";
  if (n === "exp_type") return kor || "부대비용코드";
  if (n === "exp_nm") return kor || "부대비용";
  if (n === "exp_amt") return kor || "부대금액";
  if (n === "match") return kor || "지적매칭";
  return kor || defineName;
}

export function unpaidLandEditFieldFromDefine(name: string): UnpaidLandEditField | null {
  const key = String(name ?? "").trim().toLowerCase();
  return UNPAID_LAND_DEFINE_TO_EDIT[key] ?? null;
}

/** 목록 열 기본 폭(px) */
export function unpaidLandColWidthPx(defineFieldName: string): number {
  const n = String(defineFieldName ?? "").trim().toLowerCase();
  if (n === "addr") return 140;
  if (n === "owner") return 90;
  if (n === "year") return 48;
  if (n === "jimok") return 40;
  if (n === "area" || n === "a2" || n === "b2" || n === "c2") return 56;
  if (n === "a1" || n === "b1" || n === "c1") return 48;
  if (n === "a3" || n === "b3" || n === "c3" || n === "exp_amt") return 72;
  if (n === "reg_trans" || n === "exp_nm" || n === "remark") return 80;
  return 72;
}

export function unpaidLandIsMoneyField(defineFieldName: string): boolean {
  const n = String(defineFieldName ?? "").trim().toLowerCase();
  return n === "a3" || n === "b3" || n === "c3" || n === "exp_amt";
}

export function unpaidLandIsAreaField(defineFieldName: string): boolean {
  const n = String(defineFieldName ?? "").trim().toLowerCase();
  return n === "area" || n === "a2" || n === "b2" || n === "c2";
}

export type UnpaidLandRow = {
  id: string;
  mgbsId: string;
  ogcFid: number | null;
  year: number | null;
  addr: string;
  jimok: string;
  area: string;
  owner: string;
  usrCde: string;
  a1: string;
  a2: string;
  a3: string;
  b1: string;
  b2: string;
  b3: string;
  c1: string;
  c2: string;
  c3: string;
  regTrans: string;
  remark: string;
  expType: string;
  expNm: string;
  expAmt: number | null;
  match: string;
  geometry3857?: Record<string, unknown> | null;
  extent3857?: [number, number, number, number] | null;
  /** 아직 DB에 없는 신규 행 */
  isNew?: boolean;
};

export function unpaidLandCellRaw(
  row: UnpaidLandRow,
  editField: UnpaidLandEditField
): string {
  const v = row[editField];
  if (v == null) return "";
  return String(v);
}

/** MGBS0007 → 7 */
export function unpaidLandSeqFromId(mgbsId: string): number {
  const digits = String(mgbsId ?? "").replace(/\D/g, "");
  const n = Number(digits);
  return Number.isFinite(n) ? n : 0;
}

export function formatUnpaidLandArea(raw: string | number | null | undefined): string {
  if (raw == null || raw === "") return "";
  const n = typeof raw === "number" ? raw : Number(String(raw).replace(/,/g, ""));
  if (!Number.isFinite(n)) return String(raw);
  if (Number.isInteger(n)) return String(n);
  return String(n);
}

export function formatUnpaidLandMoney(raw: string | number | null | undefined): string {
  if (raw == null || raw === "") return "";
  const n = typeof raw === "number" ? raw : Number(String(raw).replace(/,/g, ""));
  if (!Number.isFinite(n)) return String(raw);
  return n.toLocaleString("ko-KR");
}

export function parseUnpaidLandMoney(raw: string): number | null {
  const t = raw.replace(/,/g, "").trim();
  if (!t) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

export function emptyUnpaidLandRow(partial?: Partial<UnpaidLandRow>): UnpaidLandRow {
  return {
    id: partial?.id ?? `new-${Date.now().toString(36)}`,
    mgbsId: partial?.mgbsId ?? "",
    ogcFid: partial?.ogcFid ?? null,
    year: partial?.year ?? new Date().getFullYear(),
    addr: partial?.addr ?? "",
    jimok: partial?.jimok ?? "",
    area: partial?.area ?? "",
    owner: partial?.owner ?? "",
    usrCde: partial?.usrCde ?? "",
    a1: partial?.a1 ?? "",
    a2: partial?.a2 ?? "",
    a3: partial?.a3 ?? "",
    b1: partial?.b1 ?? "",
    b2: partial?.b2 ?? "",
    b3: partial?.b3 ?? "",
    c1: partial?.c1 ?? "",
    c2: partial?.c2 ?? "",
    c3: partial?.c3 ?? "",
    regTrans: partial?.regTrans ?? "",
    remark: partial?.remark ?? "",
    expType: partial?.expType ?? "",
    expNm: partial?.expNm ?? "",
    expAmt: partial?.expAmt ?? null,
    match: partial?.match ?? "N",
    geometry3857: partial?.geometry3857 ?? null,
    extent3857: partial?.extent3857 ?? null,
    isNew: partial?.isNew ?? true,
  };
}

export function unpaidLandRowValueKey(row: UnpaidLandRow): string {
  return JSON.stringify({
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
    match: row.match,
  });
}
