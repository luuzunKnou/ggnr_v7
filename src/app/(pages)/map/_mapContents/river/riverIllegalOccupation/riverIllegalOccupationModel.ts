/**
 * 불법점용 관리카드 — 서버·클라이언트 공용 타입·순수 헬퍼 (`use client` 금지)
 */
import {
  RIVER_ILLEGAL_LINE_SEPARATOR,
  RIVER_ILLEGAL_MAINTENANCE_FIELDS,
  RIVER_ILLEGAL_MAINTENANCE_GROUP_LABEL,
  RIVER_ILLEGAL_STATUS_KINDS,
  type RiverIllegalMaintenanceKey,
  type RiverIllegalOccupationFieldKey,
  type RiverIllegalStatusKindKey,
  type RiverIllegalStatusRowKey,
} from "./riverIllegalOccupationConfig";

export type RiverIllegalStatus = Record<RiverIllegalStatusKindKey, Record<RiverIllegalStatusRowKey, string>>;

/** 조치현황 합계 (DET_TOT / ACT_TOT / UNA_TOT) — DB 조회용. 화면·저장은 항목 합산 */
export type RiverIllegalStatusTotals = Record<RiverIllegalStatusRowKey, string>;

/** 정비실적(목록용) — 관리카드 상세 UI에는 미표시 */
export type RiverIllegalMaintenance = Record<RiverIllegalMaintenanceKey, string>;

export type RiverIllegalOccupationCard = Record<RiverIllegalOccupationFieldKey, string> & {
  id: string;
  status: RiverIllegalStatus;
  statusTotals: RiverIllegalStatusTotals;
  /** 중점관리지역여부 — 목록(버전2)용 */
  focusYn: string;
  /** 자진철거 접수여부 — 목록(버전2)용 */
  selfRcv: string;
  maintenance: RiverIllegalMaintenance;
};

export const RIVER_ILLEGAL_OCCUPATION_NEW_ID = "__new_river_illegal_occupation__";

export function isNewRiverIllegalOccupationId(id: string | null | undefined): boolean {
  return String(id ?? "") === RIVER_ILLEGAL_OCCUPATION_NEW_ID;
}

export function emptyRiverIllegalStatus(): RiverIllegalStatus {
  const out = {} as RiverIllegalStatus;
  for (const kind of RIVER_ILLEGAL_STATUS_KINDS) {
    out[kind.key] = { detected: "", acted: "", notActed: "" };
  }
  return out;
}

export function emptyRiverIllegalStatusTotals(): RiverIllegalStatusTotals {
  return { detected: "", acted: "", notActed: "" };
}

export function emptyRiverIllegalMaintenance(): RiverIllegalMaintenance {
  const out = {} as RiverIllegalMaintenance;
  for (const f of RIVER_ILLEGAL_MAINTENANCE_FIELDS) {
    out[f.key] = "";
  }
  return out;
}

type MaintenanceGroup = keyof typeof RIVER_ILLEGAL_MAINTENANCE_GROUP_LABEL;

/** 정비실적 한 그룹(완료·중·유예) — 값이 있는 항목만 줄바꿈 */
export function formatRiverIllegalMaintenanceGroup(
  maintenance: RiverIllegalMaintenance | null | undefined,
  group: MaintenanceGroup
): string {
  const m = maintenance ?? emptyRiverIllegalMaintenance();
  const items: string[] = [];
  for (const f of RIVER_ILLEGAL_MAINTENANCE_FIELDS) {
    if (f.group !== group) continue;
    const digits = String(m[f.key] ?? "").replace(/[^0-9]/g, "");
    if (!digits || digits === "0") continue;
    items.push(`${f.label} ${digits}`);
  }
  return items.join("\n");
}

/** 정비실적 전체 요약(한 줄) — 엑셀·검색용 */
export function formatRiverIllegalMaintenanceSummary(
  maintenance: RiverIllegalMaintenance | null | undefined
): string {
  const parts: string[] = [];
  for (const group of ["done", "ing", "defer"] as const) {
    const body = formatRiverIllegalMaintenanceGroup(maintenance, group);
    if (!body) continue;
    const flat = body.replace(/\n/g, " · ");
    if (group === "defer") parts.push(flat);
    else parts.push(`${RIVER_ILLEGAL_MAINTENANCE_GROUP_LABEL[group]} ${flat}`);
  }
  return parts.join(" / ");
}

export function createEmptyRiverIllegalOccupationCard(): RiverIllegalOccupationCard {
  return {
    id: RIVER_ILLEGAL_OCCUPATION_NEW_ID,
    mgmtNo: "",
    serialNo: "",
    riverType: "",
    firstCheckYmd: "",
    completeYmd: "",
    completeYn: "N",
    location: "",
    pnu: "",
    lon: "",
    lat: "",
    recurrence: "",
    actor: "",
    violation: "",
    relatedLaw: "",
    actionContent: "",
    actionPlan: "",
    manager: "",
    locationMapUrl: "",
    photo1Url: "",
    photo2Url: "",
    completePhotoUrl: "",
    status: emptyRiverIllegalStatus(),
    statusTotals: emptyRiverIllegalStatusTotals(),
    focusYn: "",
    selfRcv: "",
    maintenance: emptyRiverIllegalMaintenance(),
  };
}

/** «@» 구분 값 → 화면 줄 목록 (빈 줄 제외) */
export function splitRiverIllegalLines(value: string | null | undefined): string[] {
  return String(value ?? "")
    .split(RIVER_ILLEGAL_LINE_SEPARATOR)
    .map((s) => s.trim())
    .filter(Boolean);
}

/** «@» 구분 값 → 입력칸 문자열(줄바꿈) */
export function riverIllegalLinesToText(value: string | null | undefined): string {
  return splitRiverIllegalLines(value).join("\n");
}

/** 입력칸 줄바꿈 → 저장 값(«@» 구분) */
export function riverIllegalTextToLines(text: string): string {
  return String(text ?? "")
    .split(/\r?\n/)
    .flatMap((line) => line.split(RIVER_ILLEGAL_LINE_SEPARATOR))
    .map((s) => s.trim())
    .filter(Boolean)
    .join(RIVER_ILLEGAL_LINE_SEPARATOR);
}

function statusCellNumber(raw: string | null | undefined): number {
  const digits = String(raw ?? "").replace(/[^0-9]/g, "");
  if (!digits) return 0;
  const n = Number(digits);
  return Number.isFinite(n) ? n : 0;
}

export function riverIllegalStatusTotal(
  status: RiverIllegalStatus,
  row: RiverIllegalStatusRowKey,
  kinds: readonly { key: RiverIllegalStatusKindKey }[] = RIVER_ILLEGAL_STATUS_KINDS
): number {
  return kinds.reduce((sum, kind) => sum + statusCellNumber(status[kind.key]?.[row]), 0);
}

/**
 * 합계 표시·DB용 문자열.
 * 조치·미조치 합계는 항상 `#N#` (빨간 표시). 적발 합계는 숫자만.
 * kinds 를 주면 해당 열만 합산(하천구분별 화면용).
 */
export function riverIllegalStatusTotalMarked(
  status: RiverIllegalStatus,
  row: RiverIllegalStatusRowKey,
  kinds: readonly { key: RiverIllegalStatusKindKey }[] = RIVER_ILLEGAL_STATUS_KINDS
): string {
  const n = riverIllegalStatusTotal(status, row, kinds);
  if (!n) return "";
  if (row === "acted" || row === "notActed") return `#${n}#`;
  return String(n);
}

/** 관리번호 숫자부 (HCBJ_000474 → 474). 없으면 0 */
export function riverIllegalMgmtNoRank(mgmtNo: string | null | undefined): number {
  const m = /HCBJ_?(\d+)/i.exec(String(mgmtNo ?? "").trim());
  if (!m) return 0;
  const n = Number(m[1]);
  return Number.isFinite(n) ? n : 0;
}
