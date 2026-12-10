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

/** 목록 열 기본 폭(px) — 말줄임 많은 글자 열은 넓게 */
export function unpaidLandColWidthPx(defineFieldName: string): number {
  const n = String(defineFieldName ?? "").trim().toLowerCase();
  if (n === "addr") return 220;
  if (n === "owner") return 130;
  if (n === "usr_cde") return 96;
  if (n === "year") return 48;
  if (n === "jimok") return 44;
  if (n === "area" || n === "a2" || n === "b2" || n === "c2") return 56;
  if (n === "a1" || n === "b1" || n === "c1") return 52;
  if (n === "a3" || n === "b3" || n === "c3" || n === "exp_amt") return 80;
  if (n === "reg_trans" || n === "exp_nm" || n === "remark") return 120;
  if (n === "exp_type") return 96;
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
  /** 화면용 부대비용 묶음 키 (저장 안 함) */
  expenseGroupKey?: string | null;
  /** 화면용 묶음 색 톤 (저장 안 함) */
  expenseGroupTone?: number | null;
  /** 수수료 입력 행 (저장 안 함) */
  isExpenseFee?: boolean;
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
    expenseGroupKey: partial?.expenseGroupKey ?? null,
    expenseGroupTone: partial?.expenseGroupTone ?? null,
    isExpenseFee: partial?.isExpenseFee ?? false,
  };
}

/** 묶음 배경 톤 (0~3) */
export function unpaidLandExpenseGroupTone(groupKey: string): number {
  let h = 0;
  for (let i = 0; i < groupKey.length; i++) {
    h = (h * 31 + groupKey.charCodeAt(i)) >>> 0;
  }
  return h % 4;
}

/** 수수료(부대비용) 입력 행인지 */
export function unpaidLandIsExpenseFeeRow(row: UnpaidLandRow): boolean {
  if (row.isExpenseFee) return true;
  const owner = row.owner.trim();
  const expNm = row.expNm.trim();
  const addr = row.addr.trim();
  const looksFee =
    owner.includes("수수료") ||
    owner.includes("부대비용") ||
    expNm.includes("수수료") ||
    expNm.includes("부대비용") ||
    addr.endsWith("의 부대비용");
  if (!looksFee) return false;
  const hasParcelBits =
    Boolean(row.jimok.trim()) ||
    Boolean(row.area.trim()) ||
    Boolean(row.a1.trim()) ||
    Boolean(row.b1.trim()) ||
    Boolean(row.c1.trim());
  return !hasParcelBits;
}

/** 비고에 묶인 필지 표기. 저장 후에도 자리를 찾기 위해 연번·임시 id를 남긴다 */
export function unpaidLandFeeRemarkForMembers(members: UnpaidLandRow[]): string {
  const labels = members.map((r) => {
    if (r.isNew || !r.mgbsId) return `id:${r.id}`;
    const seq = unpaidLandSeqFromId(r.mgbsId);
    return seq > 0 ? String(seq) : r.mgbsId;
  });
  return `연번 ${labels.join(",")} 부대비용`;
}

/** 부대비용 행 기본 이름 */
export const UNPAID_LAND_FEE_DEFAULT_NAME = "부대비용";

/** 부대비용 행 소유자 칸 — 기본 «부대비용» */
export function unpaidLandFeeOwnerLabel(
  _road?: UnpaidLandRoadType,
  _members?: UnpaidLandRow[]
): string {
  return UNPAID_LAND_FEE_DEFAULT_NAME;
}

/** 부대비용 행 주소 칸 — «344,345의 부대비용» */
export function unpaidLandFeeAddrLabel(members: UnpaidLandRow[]): string {
  const labels = members.map((r) => unpaidLandMemberSeqLabel(r));
  return `${labels.join(",")}의 부대비용`;
}

/** 비고에서 묶인 필지 식별자(연번 숫자 또는 id:…) 추출 */
export function unpaidLandParseFeeRemarkTokens(remark: string): string[] {
  const m = String(remark ?? "").match(/연번\s*(.+?)\s*부대비용/);
  if (!m?.[1]) return [];
  return m[1]
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

/** 주소 정규화 — 같은 필지·소유자 묶음 판별용 */
export function unpaidLandNormalizeAddr(addr: string): string {
  return String(addr ?? "")
    .trim()
    .replace(/\s+/g, " ");
}

/**
 * 연도(최신 우선) → 같은 주소끼리 → 연번 순.
 * 주소가 비면 같은 연도 맨 뒤.
 */
export function unpaidLandSortParcelRowsByAddr(rows: UnpaidLandRow[]): UnpaidLandRow[] {
  return [...rows].sort((a, b) => {
    const ya = a.year ?? Number.NEGATIVE_INFINITY;
    const yb = b.year ?? Number.NEGATIVE_INFINITY;
    if (ya !== yb) return yb - ya;

    const addrA = unpaidLandNormalizeAddr(a.addr);
    const addrB = unpaidLandNormalizeAddr(b.addr);
    if (addrA && addrB && addrA !== addrB) {
      return addrA.localeCompare(addrB, "ko");
    }
    if (addrA !== addrB) return addrA ? -1 : 1;

    const sa = unpaidLandSeqFromId(a.mgbsId);
    const sb = unpaidLandSeqFromId(b.mgbsId);
    if (sa !== sb) return sa - sb;
    return a.id.localeCompare(b.id);
  });
}

/**
 * DB는 고유ID 순이라 수수료 행이 맨 아래로 간다.
 * 필지는 주소끼리 모은 뒤, 비고의 연번·id로 수수료를 묶인 필지 바로 아래에 붙인다.
 */
export function unpaidLandPlaceExpenseFeeRows(rows: UnpaidLandRow[]): UnpaidLandRow[] {
  const fees: UnpaidLandRow[] = [];
  const rest: UnpaidLandRow[] = [];
  for (const row of rows) {
    if (unpaidLandIsExpenseFeeRow(row)) {
      fees.push({ ...row, isExpenseFee: true });
    } else {
      rest.push(row);
    }
  }
  const sortedRest = unpaidLandSortParcelRowsByAddr(rest);
  if (fees.length === 0) return sortedRest;

  const seqIndex = new Map<number, number>();
  const idIndex = new Map<string, number>();
  sortedRest.forEach((row, idx) => {
    idIndex.set(row.id, idx);
    if (row.mgbsId) idIndex.set(row.mgbsId, idx);
    const seq = unpaidLandSeqFromId(row.mgbsId);
    if (seq > 0) seqIndex.set(seq, idx);
  });

  type Place = { fee: UnpaidLandRow; afterIdx: number; memberIdxs: number[] };
  const places: Place[] = fees.map((fee) => {
    const tokens = unpaidLandParseFeeRemarkTokens(fee.remark);
    const memberIdxs: number[] = [];
    for (const token of tokens) {
      if (token.startsWith("id:")) {
        const idx = idIndex.get(token.slice(3));
        if (idx != null) memberIdxs.push(idx);
        continue;
      }
      const seq = Number(String(token).replace(/\D/g, ""));
      if (Number.isFinite(seq) && seq > 0) {
        const idx = seqIndex.get(seq);
        if (idx != null) memberIdxs.push(idx);
      }
    }
    let afterIdx = -1;
    for (const idx of memberIdxs) afterIdx = Math.max(afterIdx, idx);
    if (afterIdx < 0 && fee.year != null) {
      for (let i = 0; i < sortedRest.length; i++) {
        if (sortedRest[i]?.year === fee.year) afterIdx = i;
      }
    }
    if (afterIdx < 0) afterIdx = sortedRest.length - 1;
    return { fee, afterIdx, memberIdxs };
  });

  places.sort((a, b) => b.afterIdx - a.afterIdx);

  const out = [...sortedRest];
  for (const place of places) {
    const groupKey =
      place.fee.expenseGroupKey ||
      `eg-fee-${place.fee.mgbsId || place.fee.id}`;
    const groupTone =
      place.fee.expenseGroupTone ?? unpaidLandExpenseGroupTone(groupKey);
    for (const idx of place.memberIdxs) {
      const cur = out[idx];
      if (!cur) continue;
      out[idx] = {
        ...cur,
        expenseGroupKey: groupKey,
        expenseGroupTone: groupTone,
      };
    }
    out.splice(place.afterIdx + 1, 0, {
      ...place.fee,
      expenseGroupKey: groupKey,
      expenseGroupTone: groupTone,
      isExpenseFee: true,
    });
  }
  return out;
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

/** 금액란에 값이 있는지 (빈칸만 제외. 0도 «값 있음») */
export function unpaidLandHasAmountText(raw: string): boolean {
  return Boolean(String(raw ?? "").replace(/,/g, "").trim());
}

/** 국도·지방도·시군도 칸 중 값이 있는 도로종류 (필지·면적·금액 아무거나) — 묶기 판별에는 쓰지 않음 */
export function unpaidLandRowRoadType(row: UnpaidLandRow): UnpaidLandRoadType | null {
  if (row.a1.trim() || row.a2.trim() || row.a3.trim()) return "국도";
  if (row.b1.trim() || row.b2.trim() || row.b3.trim()) return "지방도";
  if (row.c1.trim() || row.c2.trim() || row.c3.trim()) return "시군도";
  return null;
}

/**
 * 금액란(a3/b3/c3)만 본다. 필지·면적은 보지 않는다.
 * 한 행에 금액란 값이 여러 분야에 있으면 그 분야들을 모두 반환한다.
 */
export function unpaidLandRowAmountRoadTypes(row: UnpaidLandRow): UnpaidLandRoadType[] {
  const out: UnpaidLandRoadType[] = [];
  if (unpaidLandHasAmountText(row.a3)) out.push("국도");
  if (unpaidLandHasAmountText(row.b3)) out.push("지방도");
  if (unpaidLandHasAmountText(row.c3)) out.push("시군도");
  return out;
}

/**
 * 부대비용 묶음용 도로종류 — 금액란만으로 구별한다.
 * 필지·면적 칸은 절대 보지 않는다 (국도 필지 잔여값으로 묶기를 막지 않음).
 * 선택 행들에 적힌 금액란 분야가 하나면 그걸로 묶고,
 * 국도·지방도·시군도 금액란에 값이 둘 이상 섞이면 금액 크기와 상관없이 묶지 않는다.
 */
export function unpaidLandBundleRoadType(
  rows: UnpaidLandRow[]
): { road: UnpaidLandRoadType | null; error?: string } {
  const amountRoads = [
    ...new Set(rows.flatMap((r) => unpaidLandRowAmountRoadTypes(r))),
  ];
  if (amountRoads.length > 1) {
    return {
      road: null,
      error:
        "선택한 행의 금액란이 국도·지방도·시군도에 둘 이상 있습니다. 금액란이 한 분야만 있는 행끼리 묶으세요. (필지·면적 칸은 보지 않습니다)",
    };
  }
  if (amountRoads.length === 1) {
    return { road: amountRoads[0]! };
  }
  return {
    road: null,
    error:
      "선택한 행의 금액란(국도·지방도·시군도)에 값이 없습니다. 금액란 기준으로만 묶습니다.",
  };
}

export function unpaidLandFeeLabelForRoad(_road?: UnpaidLandRoadType): string {
  return UNPAID_LAND_FEE_DEFAULT_NAME;
}

/** 화면용 연번 라벨 */
export function unpaidLandMemberSeqLabel(row: UnpaidLandRow): string {
  if (row.isNew || !row.mgbsId) return "신규";
  const seq = unpaidLandSeqFromId(row.mgbsId);
  return seq > 0 ? String(seq) : row.mgbsId;
}

/**
 * 수수료 행을 지운 뒤, 같은 묶음의 필지 행에서 그룹 배경(매핑)을 해제한다.
 * 묶음 표시는 화면용 매핑이므로 수수료가 없으면 색도 없어야 한다.
 */
export function unpaidLandRemoveFeeAndClearGroup(
  rows: UnpaidLandRow[],
  feeId: string
): UnpaidLandRow[] {
  const fee = rows.find((r) => r.id === feeId);
  if (!fee) return rows;
  if (!fee.isExpenseFee && !unpaidLandIsExpenseFeeRow(fee)) {
    return rows.filter((r) => r.id !== feeId);
  }

  const groupKey = fee.expenseGroupKey ?? null;
  const tokens = unpaidLandParseFeeRemarkTokens(fee.remark);
  const tokenSeqs = new Set<number>();
  const tokenIds = new Set<string>();
  for (const token of tokens) {
    if (token.startsWith("id:")) {
      tokenIds.add(token.slice(3));
      continue;
    }
    const seq = Number(String(token).replace(/\D/g, ""));
    if (Number.isFinite(seq) && seq > 0) tokenSeqs.add(seq);
  }

  const clearMember = (row: UnpaidLandRow): boolean => {
    if (groupKey && row.expenseGroupKey === groupKey) return true;
    if (tokenIds.has(row.id) || (row.mgbsId && tokenIds.has(row.mgbsId))) {
      return true;
    }
    if (tokenSeqs.size > 0) {
      const seq = unpaidLandSeqFromId(row.mgbsId);
      if (seq > 0 && tokenSeqs.has(seq)) return true;
    }
    return false;
  };

  return rows
    .filter((r) => r.id !== feeId)
    .map((row) => {
      if (row.isExpenseFee || !clearMember(row)) return row;
      return {
        ...row,
        expenseGroupKey: null,
        expenseGroupTone: null,
      };
    });
}
