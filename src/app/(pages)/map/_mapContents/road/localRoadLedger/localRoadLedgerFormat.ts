import { formatFiniteNumberKoTrimZeros } from "@/lib/formatDetailScalar";
import { LOCAL_ROAD_LEDGER_TABLE_DISPLAY_FIELDS } from "./localRoadLedgerConfig";

/** 노선번호·구간 조인용 — 선행 0 제거 (빈 문자열은 유지) */
export function normalizeLocalRoadLedgerRouteToken(raw: unknown): string {
  const s = String(raw ?? "").trim();
  if (!s) return "";
  if (/^\d+$/.test(s)) {
    const n = String(parseInt(s, 10));
    return n === "NaN" ? s : n;
  }
  return s.replace(/^0+(?=\d)/, "") || "0";
}

export function formatLocalRoadLedgerNumericToken(raw: unknown): string {
  const s = String(raw ?? "").trim();
  if (!s) return "";
  if (/^\d+$/.test(s)) return String(parseInt(s, 10));
  return s;
}

export function formatLocalRoadLedgerDecimalKo(n: number): string {
  if (!Number.isFinite(n)) return String(n);
  return formatFiniteNumberKoTrimZeros(n);
}

export function formatLocalRoadLedgerLengthM(raw: unknown): string {
  const s = String(raw ?? "").trim();
  if (!s) return "";
  const n = Number(String(s).replace(/,/g, ""));
  if (Number.isFinite(n)) return `${formatLocalRoadLedgerDecimalKo(n)}m`;
  return `${s}m`;
}

/** YYYYMMDD / 부분 날짜 → YYYY-MM-DD. 데이터 없으면 빈 문자열 */
export function formatLocalRoadLedgerDsgdayDisplay(raw: unknown): string {
  const s = String(raw ?? "").trim();
  if (!s) return "";
  const datePart = s.includes("T") ? (s.split("T")[0] ?? s) : s;
  const digitsOnly = datePart.replace(/\D/g, "");
  if (!digitsOnly || /^0+$/.test(digitsOnly)) return "";
  if (digitsOnly.length === 8 && /^\d{8}$/.test(digitsOnly)) {
    return `${digitsOnly.slice(0, 4)}-${digitsOnly.slice(4, 6)}-${digitsOnly.slice(6, 8)}`;
  }
  const parts = datePart.split(/[-/.]/).map((p) => p.trim()).filter(Boolean);
  const nums = parts.map((p) => (/^\d+$/.test(p) ? p : ""));
  if (!nums.some((n) => n && !/^0+$/.test(n))) return "";
  const y = nums[0] ? nums[0].padStart(4, "0").slice(-4) : "";
  const mo = nums[1] ? nums[1].padStart(2, "0").slice(-2) : "";
  const d = nums[2] ? nums[2].padStart(2, "0").slice(-2) : "";
  if (!y || /^0+$/.test(y)) return "";
  if (!mo && !d) return y;
  if (!d) return `${y}-${mo || "00"}`;
  return `${y}-${mo || "00"}-${d}`;
}

export function formatLocalRoadLedgerNameSectLabel(
  roadNo: string,
  gNo: string,
  opts?: { showSectSuffix?: boolean }
): string {
  const show = opts?.showSectSuffix !== false;
  const no = formatLocalRoadLedgerNumericToken(roadNo);
  const sect = formatLocalRoadLedgerNumericToken(gNo);
  if (!show) {
    if (!no && !sect) return "—";
    return no ? `노선 ${no}` : "—";
  }
  if (!no && !sect) return "—";
  if (!sect) return no ? `노선 ${no}` : "—";
  if (!no) return `${sect}구간`;
  return `노선 ${no} ${sect}구간`;
}

export function pickLocalRoadLedgerField(
  row: Record<string, unknown> | null | undefined,
  field: string
): unknown {
  if (!row) return undefined;
  const lk = field.toLowerCase();
  if (Object.prototype.hasOwnProperty.call(row, field)) return row[field];
  for (const k of Object.keys(row)) {
    if (k.toLowerCase() === lk) return row[k];
  }
  return undefined;
}

export function pickLocalRoadLedgerGid(
  row: Record<string, unknown> | null | undefined
): number | null {
  const raw = pickLocalRoadLedgerField(row, "gid");
  const n = typeof raw === "string" ? parseInt(raw, 10) : Number(raw);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : null;
}

export function formatLocalRoadLedgerAttrValue(field: string, raw: unknown): string {
  if (raw === null || raw === undefined) return "";
  if (typeof raw === "number" && Number.isFinite(raw)) {
    return formatFiniteNumberKoTrimZeros(raw);
  }
  const s = String(raw).trim();
  if (!s) return "";
  const fl = field.toLowerCase();
  if (fl === "dsg_day" || fl.endsWith("_day") || fl.endsWith("day")) {
    if (/^\d{8}$/.test(s)) {
      return `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}`;
    }
  }
  if (/^-?\d+(\.\d+)?$/.test(s.replace(/,/g, ""))) {
    const n = Number(s.replace(/,/g, ""));
    if (Number.isFinite(n) && !/^0\d+$/.test(s) && !/^-?\d{8}$/.test(s)) {
      return formatFiniteNumberKoTrimZeros(n);
    }
  }
  return s;
}

export function getLocalRoadLedgerFacilityColumnKeys(
  tableName: string,
  row: Record<string, unknown>
): string[] {
  const tn = tableName.trim().toLowerCase();
  const fields = LOCAL_ROAD_LEDGER_TABLE_DISPLAY_FIELDS[tn];
  if (!fields || fields.length === 0) {
    return Object.keys(row)
      .filter((k) => {
        const lk = k.toLowerCase();
        return lk !== "geom" && lk !== "gid";
      })
      .slice(0, 5);
  }
  return [...fields];
}

export function formatLocalRoadLedgerFacilityCellValue(
  fieldKey: string,
  row: Record<string, unknown>
): string {
  const raw = pickLocalRoadLedgerField(row, fieldKey);
  const t = formatLocalRoadLedgerAttrValue(fieldKey, raw);
  if (!t) return "—";
  return t.length > 80 ? `${t.slice(0, 80)}…` : t;
}
