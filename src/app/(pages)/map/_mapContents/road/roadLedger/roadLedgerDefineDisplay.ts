/**
 * 도로대장 시설 목록·속성 모달 — 레이어설정 필드 타입·CODE 한글명 표시.
 * 엑셀과 동일하게 define 번들(필드+코드표)을 재사용한다.
 */
import {
  formatDefineFieldDisplayValue,
  isDefineFieldCodeType,
  type DefineCodeRow,
} from "@/lib/defineLayerCodeDisplay";
import type { DefineFieldLike } from "../../../_mapComponents/standard/defineLayerRowUtils";
import {
  loadWtlDefineDisplayBundle,
  type WtlDefineDisplayBundle,
} from "../../wtlAdmin/networkMap/wtlNetworkDefineDisplayCache";
import {
  formatRoadLedgerAddressStripAdminPrefix,
  formatRoadLedgerAttrNumericDisplay,
  formatRoadLedgerAttrValue,
  pickRoadLedgerField,
} from "./roadLedgerFormat";

export type RoadLedgerDefineDisplayBundle = WtlDefineDisplayBundle;

export function loadRoadLedgerDefineDisplayBundle(
  tableName: string | null | undefined
): Promise<RoadLedgerDefineDisplayBundle> {
  return loadWtlDefineDisplayBundle(tableName, null);
}

/** 필드명(소문자) → define_field_type */
export function roadLedgerFieldTypeByName(
  fields: DefineFieldLike[] | null | undefined
): Record<string, unknown> {
  const map: Record<string, unknown> = {};
  for (const f of fields ?? []) {
    const name = String(f.define_field_name ?? "").trim().toLowerCase();
    if (!name) continue;
    map[name] = f.define_field_type;
  }
  return map;
}

/** 필드명(소문자) → 한글 라벨 */
export function roadLedgerFieldLabelByName(
  fields: DefineFieldLike[] | null | undefined
): Record<string, string> {
  const map: Record<string, string> = {};
  for (const f of fields ?? []) {
    const name = String(f.define_field_name ?? "").trim().toLowerCase();
    if (!name) continue;
    const kor = String(f.define_field_kor_name ?? "").trim();
    map[name] = kor || name;
  }
  return map;
}

/**
 * 속성 1칸 표시.
 * CODE → 레이어설정 한글명(콤마 없음). 그 외는 기존 숫자·원문 규칙.
 */
export function formatRoadLedgerDefineAttrValue(
  fieldKey: string,
  raw: unknown,
  opts?: {
    fieldType?: unknown;
    codes?: DefineCodeRow[];
  }
): string {
  const key = String(fieldKey ?? "").trim();
  if (key.toUpperCase() === "ADDRESS") {
    const t = formatRoadLedgerAddressStripAdminPrefix(raw);
    return t || "—";
  }
  if (opts && isDefineFieldCodeType(opts.fieldType)) {
    return formatDefineFieldDisplayValue(raw, opts.fieldType, opts.codes, "—");
  }
  if (opts?.fieldType != null && String(opts.fieldType).trim() !== "") {
    return formatDefineFieldDisplayValue(raw, opts.fieldType, opts.codes, "—");
  }
  return formatRoadLedgerAttrValue(key, raw);
}

/** 시설 목록 셀 — CODE면 한글명, ADDRESS는 행정구역 접두 제거 */
export function formatRoadLedgerFacilityDefineCellValue(
  fieldKey: string,
  row: Record<string, unknown>,
  opts?: {
    fieldType?: unknown;
    codes?: DefineCodeRow[];
  }
): string {
  const raw = pickRoadLedgerField(row, fieldKey);
  const text = formatRoadLedgerDefineAttrValue(fieldKey, raw, opts);
  if (text.length > 80) return `${text.slice(0, 80)}…`;
  return text || "—";
}

/** 번들에서 필드 타입·코드 조회 */
export function resolveRoadLedgerDefineFieldMeta(
  bundle: RoadLedgerDefineDisplayBundle | null | undefined,
  fieldKey: string
): { fieldType?: unknown; codes?: DefineCodeRow[] } {
  const k = String(fieldKey ?? "").trim().toLowerCase();
  if (!k || !bundle) return {};
  const typeMap = roadLedgerFieldTypeByName(bundle.fields);
  return {
    fieldType: typeMap[k],
    codes: bundle.codesByField[k],
  };
}

/** 타입 모를 때 숫자 표시만 (레거시 폴백) */
export function formatRoadLedgerFacilityNumericOnly(
  fieldKey: string,
  row: Record<string, unknown>
): string {
  const raw = pickRoadLedgerField(row, fieldKey);
  if (fieldKey.toUpperCase() === "ADDRESS") {
    const t = formatRoadLedgerAddressStripAdminPrefix(raw);
    return t.length > 80 ? `${t.slice(0, 80)}…` : t || "—";
  }
  const t = formatRoadLedgerAttrNumericDisplay(raw);
  return t.length > 80 ? `${t.slice(0, 80)}…` : t || "—";
}
