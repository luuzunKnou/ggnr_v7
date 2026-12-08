import {
  formatRoadLedgerAttrValue,
  formatRoadLedgerDsgdateDisplay,
  formatRoadLedgerLenthWithUnit,
  formatRoadLedgerNumericToken,
  formatRoadLedgerRoadRankDisplay,
  pickRoadLedgerField,
} from "./roadLedgerFormat";
import { resolveRoadLedgerFieldLabel } from "./roadLedgerDefineFieldLabels";

/** 구간 속성 1개 항목 (화면 표시값 포함) */
export type RoadLedgerMasterEntry = {
  fieldKey: string;
  label: string;
  /** 화면 표시값 (빈 값은 "—") */
  value: string;
};

/** 속성정보·표에 쓰는 필드(상세정보 접기에서 제외) */
export const PRIMARY_ATTR_KEYS = new Set([
  "road_name",
  "road_no",
  "sect",
  "road_rank",
  "dsgdate",
  "lenth",
  "impopass",
  "s_point",
  "e_point",
]);

export const PRIMARY_TABLE_ROWS: { field: string; label: string }[] = [
  { field: "dsgdate", label: "노선지정(인정)일" },
  { field: "lenth", label: "노선연장" },
  { field: "sect", label: "구간" },
  { field: "road_rank", label: "도로의종류" },
  { field: "impopass", label: "주요 통과지" },
  { field: "s_point", label: "위치_시점" },
  { field: "e_point", label: "위치_종점" },
];

export function roadLedgerCellText(field: string, raw: unknown): string {
  const t = formatRoadLedgerAttrValue(field, raw);
  return t === "" ? "—" : t;
}

/** 속성정보 표(고정 항목) 표시값 */
export function primaryCellDisplay(field: string, raw: unknown, project?: string | null): string {
  if (field === "dsgdate") return formatRoadLedgerDsgdateDisplay(raw);
  if (field === "lenth") return formatRoadLedgerLenthWithUnit(raw);
  if (field === "road_rank") return formatRoadLedgerRoadRankDisplay(raw, project);
  if (field === "sect") {
    const t = formatRoadLedgerNumericToken(raw);
    return t === "" ? "—" : t;
  }
  return roadLedgerCellText(field, raw);
}

const GEOM_KEYS = new Set(["geom", "geometry", "the_geom", "wkb_geometry", "shape"]);

/** 상세정보 접기에 나오는 나머지 항목 (고정 항목·지오메트리 제외, 라벨 가나다순) */
export function buildRoadLedgerOtherEntries(
  row: Record<string, unknown>,
  labels: Record<string, string>
): RoadLedgerMasterEntry[] {
  return Object.entries(row)
    .filter(([k]) => !GEOM_KEYS.has(k.toLowerCase()))
    .filter(([k]) => !PRIMARY_ATTR_KEYS.has(k.toLowerCase()))
    .map(([key, val]) => ({
      fieldKey: key,
      label: resolveRoadLedgerFieldLabel(labels, key),
      value: roadLedgerCellText(key, val),
    }))
    .sort((a, b) => a.label.localeCompare(b.label, "ko"));
}

/** 구간 속성 전체 — 속성정보 표(고정 항목) + 상세정보 항목 */
export function buildRoadLedgerMasterEntries(
  row: Record<string, unknown>,
  labels: Record<string, string>,
  project?: string | null
): RoadLedgerMasterEntry[] {
  return [
    ...PRIMARY_TABLE_ROWS.map(({ field, label }) => ({
      fieldKey: field,
      label,
      value: primaryCellDisplay(field, pickRoadLedgerField(row, field), project),
    })),
    ...buildRoadLedgerOtherEntries(row, labels),
  ];
}
