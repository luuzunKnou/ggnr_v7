"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";
import {
  RIVER_ILLEGAL_FOCUS_YN,
  RIVER_ILLEGAL_MAINTENANCE_FIELDS,
  RIVER_ILLEGAL_MAINTENANCE_GROUP_LABEL,
  RIVER_ILLEGAL_SELF_RCV,
  RIVER_ILLEGAL_YN_OPTIONS,
  type RiverIllegalMaintenanceKey,
} from "./riverIllegalOccupationConfig";
import type { RiverIllegalExtraFields } from "./riverIllegalOccupationStore";
import type { RiverIllegalOccupationCard } from "./riverIllegalOccupationModel";

/** 관리카드와 동일 서식(인쇄 제외) — 촘촘한 실적 표 */
const BORDER = "border-[1px] border-solid border-foreground/80";
const FORM_TH_BG = "bg-[#F5F5F5] dark:bg-zinc-600";
const FORM_LABEL_W = "5.5rem";
const formTableClass = "w-full table-fixed border-collapse leading-none";
const thClass = `box-border ${BORDER} ${FORM_TH_BG} px-1 py-1 text-center align-middle text-[10px] font-semibold leading-tight text-foreground`;
const tdClass = `box-border h-[32px] ${BORDER} bg-background px-1 py-1 align-middle text-[11px] leading-snug text-foreground`;
const fieldClass =
  "h-[22px] w-full min-w-0 border-0 bg-transparent px-0.5 text-center text-[11px] leading-none text-foreground outline-none focus:bg-primary/10";

/** 머리칸 — 조치현황처럼 두 줄(축약 금지, 읽기 쉽게) */
const HEADER_LINES: Record<RiverIllegalMaintenanceKey, string[]> = {
  cmpSelf: ["자진철거"],
  cmpExec: ["행정대집행"],
  cmpEtc: ["기타", "(양성화 등)"],
  ingOrd1: ["원상복구명령", "1차"],
  ingOrd2: ["원상복구명령", "2차"],
  ingPen: ["행정처분", "(변상금 등)"],
  ingAcc: ["고발"],
  ingExec: ["행정대집행", "예정"],
  ingWarn: ["구두계고"],
  ingEtc: ["기타"],
  defer: ["유예"],
};

function Th({
  children,
  className,
  colSpan,
  rowSpan,
  title,
}: {
  children?: ReactNode;
  className?: string;
  colSpan?: number;
  rowSpan?: number;
  title?: string;
}) {
  return (
    <th
      rowSpan={rowSpan}
      colSpan={colSpan}
      title={title}
      className={cn(thClass, className)}
    >
      {children}
    </th>
  );
}

function Td({
  children,
  className,
  colSpan,
}: {
  children?: ReactNode;
  className?: string;
  colSpan?: number;
}) {
  return (
    <td colSpan={colSpan} className={cn(tdClass, className)}>
      {children}
    </td>
  );
}

type Props = {
  card: RiverIllegalOccupationCard;
  editing: boolean;
  extraFields: RiverIllegalExtraFields;
  onFocusYn: (value: string) => void;
  onSelfRcv: (value: string) => void;
  onMaintenance: (key: RiverIllegalMaintenanceKey, value: string) => void;
};

/** 관리카드 위 — 접는 «정비실적» 표(인쇄 제외) */
export function RiverIllegalOccupationAttrSection({
  card,
  editing,
  extraFields,
  onFocusYn,
  onSelfRcv,
  onMaintenance,
}: Props) {
  const show =
    extraFields.focusYn || extraFields.selfRcv || extraFields.maintenance;
  const [open, setOpen] = useState(editing);

  useEffect(() => {
    if (editing) setOpen(true);
  }, [editing]);

  /** 접힘 한 줄 — 항목마다 옆으로 띄워 읽기 쉽게 */
  const summaryParts = useMemo(() => {
    const parts: { label: string; value: string }[] = [];
    if (extraFields.focusYn) {
      parts.push({ label: RIVER_ILLEGAL_FOCUS_YN.label, value: card.focusYn || "—" });
    }
    if (extraFields.selfRcv) {
      parts.push({ label: RIVER_ILLEGAL_SELF_RCV.label, value: card.selfRcv || "—" });
    }
    if (extraFields.maintenance) {
      let sum = 0;
      for (const f of RIVER_ILLEGAL_MAINTENANCE_FIELDS) {
        const n = Number(String(card.maintenance?.[f.key] ?? "").replace(/[^0-9]/g, ""));
        if (Number.isFinite(n)) sum += n;
      }
      if (sum > 0) parts.push({ label: "합계", value: String(sum) });
    }
    return parts;
  }, [card.focusYn, card.selfRcv, card.maintenance, extraFields]);

  if (!show) return null;

  const ynCell = (value: string, onChange: (v: string) => void, label: string) => {
    if (!editing) {
      return (
        <span className="block truncate text-center" title={value || undefined}>
          {value || "—"}
        </span>
      );
    }
    return (
      <select
        className={fieldClass}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        aria-label={label}
      >
        <option value="">선택</option>
        {RIVER_ILLEGAL_YN_OPTIONS.map((o) => (
          <option key={o} value={o}>
            {o}
          </option>
        ))}
      </select>
    );
  };

  const numCell = (key: RiverIllegalMaintenanceKey, label: string) => {
    const value = String(card.maintenance?.[key] ?? "").replace(/[^0-9]/g, "");
    if (!editing) {
      return <span className="block text-center tabular-nums">{value || ""}</span>;
    }
    return (
      <input
        type="text"
        inputMode="numeric"
        className={cn(fieldClass, "tabular-nums")}
        value={value}
        onChange={(e) => onMaintenance(key, e.target.value)}
        aria-label={label}
        title="숫자만"
      />
    );
  };

  /** 조치현황처럼: 머리칸 한 줄 + 값 한 줄. 유예는 항목 1개라 라벨 중복 없이 한 줄 */
  const groupBlock = (group: "done" | "ing" | "defer") => {
    const fields = RIVER_ILLEGAL_MAINTENANCE_FIELDS.filter((f) => f.group === group);
    const groupLabel = RIVER_ILLEGAL_MAINTENANCE_GROUP_LABEL[group];

    if (group === "defer" && fields.length === 1) {
      const f = fields[0]!;
      return (
        <table key={group} className={formTableClass}>
          <colgroup>
            <col style={{ width: FORM_LABEL_W }} />
            <col />
          </colgroup>
          <tbody>
            <tr>
              <Th className="px-1 text-[11px]">{groupLabel}</Th>
              <Td className="text-center tabular-nums">{numCell(f.key, f.label)}</Td>
            </tr>
          </tbody>
        </table>
      );
    }

    return (
      <table key={group} className={formTableClass}>
        <colgroup>
          <col style={{ width: FORM_LABEL_W }} />
          {fields.map((f) => (
            <col key={f.key} />
          ))}
        </colgroup>
        <tbody>
          <tr>
            <Th rowSpan={2} className="px-1 text-[11px]">
              {groupLabel}
            </Th>
            {fields.map((f) => (
              <Th key={f.key} className="px-0.5 text-[10px]" title={f.label}>
                {HEADER_LINES[f.key].map((part, i) => (
                  <span key={i} className="block whitespace-nowrap">
                    {part}
                  </span>
                ))}
              </Th>
            ))}
          </tr>
          <tr>
            {fields.map((f) => (
              <Td key={f.key} className="text-center tabular-nums">
                {numCell(f.key, f.label)}
              </Td>
            ))}
          </tr>
        </tbody>
      </table>
    );
  };

  return (
    <section className="mb-2 rounded-sm border border-border bg-background text-xs shadow-sm">
      <div className="flex min-h-10 items-center gap-3 border-b border-border px-3 py-1.5">
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          className="flex shrink-0 items-center gap-1.5 text-left text-xs font-semibold text-foreground/90"
          title={open ? "정비실적 접기" : "정비실적 펼치기"}
          aria-expanded={open}
          aria-label={open ? "정비실적 접기" : "정비실적 펼치기"}
        >
          {open ? (
            <ChevronDown className="h-3.5 w-3.5 shrink-0" />
          ) : (
            <ChevronRight className="h-3.5 w-3.5 shrink-0" />
          )}
          <span>정비실적</span>
        </button>

        {!open && summaryParts.length > 0 ? (
          <div className="flex min-w-0 flex-1 items-center gap-x-4 overflow-hidden text-[11px] leading-none">
            {summaryParts.map((part) => (
              <span key={part.label} className="inline-flex min-w-0 items-center gap-1.5">
                <span className="truncate text-muted-foreground">{part.label}</span>
                <span className="shrink-0 font-medium tabular-nums text-foreground">{part.value}</span>
              </span>
            ))}
          </div>
        ) : null}
      </div>

      {open ? (
        <div className="p-3 [&_table+table]:-mt-px">
          {extraFields.focusYn || extraFields.selfRcv ? (
            <table className={formTableClass}>
              <colgroup>
                <col style={{ width: FORM_LABEL_W }} />
                <col />
                <col style={{ width: FORM_LABEL_W }} />
                <col />
              </colgroup>
              <tbody>
                <tr>
                  <Th className="text-[10px]">{RIVER_ILLEGAL_FOCUS_YN.label}</Th>
                  <Td className="text-center">
                    {extraFields.focusYn
                      ? ynCell(card.focusYn, onFocusYn, RIVER_ILLEGAL_FOCUS_YN.label)
                      : "—"}
                  </Td>
                  <Th className="text-[10px]">{RIVER_ILLEGAL_SELF_RCV.label}</Th>
                  <Td className="text-center">
                    {extraFields.selfRcv
                      ? ynCell(card.selfRcv, onSelfRcv, RIVER_ILLEGAL_SELF_RCV.label)
                      : "—"}
                  </Td>
                </tr>
              </tbody>
            </table>
          ) : null}

          {extraFields.maintenance
            ? (["done", "ing", "defer"] as const).map((g) => groupBlock(g))
            : null}
        </div>
      ) : null}
    </section>
  );
}
