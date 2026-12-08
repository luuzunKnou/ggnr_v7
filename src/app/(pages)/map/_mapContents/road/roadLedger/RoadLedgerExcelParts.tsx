"use client";

import { type ReactNode } from "react";
import type { RoadLedgerExcelGroup } from "./roadLedgerExcelSheet";

export type MasterPickField = { key: string; label: string };

/** 저장된 구간 속성 선택 복원 — 저장값이 없으면 전체 선택 */
export function loadMasterSelection(storageKey: string, allKeys: string[]): Set<string> {
  if (typeof window === "undefined") return new Set(allKeys);
  try {
    const raw = localStorage.getItem(storageKey);
    if (raw === null) return new Set(allKeys);
    const saved = JSON.parse(raw) as unknown;
    if (!Array.isArray(saved)) return new Set(allKeys);
    const set = new Set(allKeys);
    return new Set((saved as unknown[]).map((k) => String(k)).filter((k) => set.has(k)));
  } catch {
    return new Set(allKeys);
  }
}

export function saveMasterSelection(storageKey: string, selected: Set<string>) {
  try {
    localStorage.setItem(storageKey, JSON.stringify([...selected]));
  } catch {
    /* ignore */
  }
}

/** 구간 속성 항목 선택 (체크박스 목록 + 전체 선택/해제) */
export function MasterFieldPicker({
  fields,
  selected,
  disabled,
  onChange,
}: {
  fields: MasterPickField[];
  selected: Set<string>;
  disabled: boolean;
  onChange: (next: Set<string>) => void;
}) {
  const allOn = fields.length > 0 && fields.every((f) => selected.has(f.key));
  const toggle = (key: string) => {
    const next = new Set(selected);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    onChange(next);
  };
  return (
    <section className="overflow-hidden rounded border border-border">
      <div className="flex items-center justify-between gap-2 bg-muted/50 px-2 py-1.5">
        <span className="text-[12px] font-semibold text-foreground">
          구간 속성
          <span className="ml-1.5 text-[11px] font-normal text-muted-foreground">
            ({selected.size}/{fields.length})
          </span>
        </span>
        <div className="flex gap-1.5">
          <button
            type="button"
            disabled={disabled || allOn}
            onClick={() => onChange(new Set(fields.map((f) => f.key)))}
            className="rounded border border-border bg-background px-2 py-0.5 text-[11px] hover:bg-muted/50 disabled:opacity-50"
          >
            전체 선택
          </button>
          <button
            type="button"
            disabled={disabled || selected.size === 0}
            onClick={() => onChange(new Set())}
            className="rounded border border-border bg-background px-2 py-0.5 text-[11px] hover:bg-muted/50 disabled:opacity-50"
          >
            전체 해제
          </button>
        </div>
      </div>
      {fields.length === 0 ? (
        <p className="px-2 py-2 text-[11px] text-muted-foreground">항목이 없습니다.</p>
      ) : (
        <ul className="grid grid-cols-2 gap-x-3 gap-y-0.5 px-2 py-1.5">
          {fields.map((f) => (
            <li key={f.key}>
              <label className="flex cursor-pointer items-center gap-1.5 rounded px-1 py-0.5 text-[12px] hover:bg-muted/50">
                <input
                  type="checkbox"
                  checked={selected.has(f.key)}
                  disabled={disabled}
                  onChange={() => toggle(f.key)}
                  className="h-3.5 w-3.5 shrink-0 cursor-pointer rounded border-border text-primary focus:ring-primary/30"
                />
                <span className="min-w-0 truncate" title={f.label}>
                  {f.label}
                </span>
              </label>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** 시설 구분별 시트 안내 (선택 없음 — 레이어 설정 체크 항목 전체) */
export function FacilityInfoSection({
  groups,
  loading,
  hint,
  emptyText,
}: {
  groups: RoadLedgerExcelGroup[];
  loading: boolean;
  hint: ReactNode;
  emptyText: string;
}) {
  return (
    <section className="overflow-hidden rounded border border-border">
      <div className="bg-muted/50 px-2 py-1.5">
        <span className="text-[12px] font-semibold text-foreground">시설</span>
        <span className="ml-1.5 text-[11px] text-muted-foreground">{hint}</span>
      </div>
      {loading ? (
        <p className="px-2 py-2 text-[11px] text-muted-foreground">불러오는 중…</p>
      ) : groups.length === 0 ? (
        <p className="px-2 py-2 text-[11px] text-muted-foreground">{emptyText}</p>
      ) : (
        <ul className="divide-y divide-border">
          {groups.map((g) => (
            <li key={g.groupKey} className="flex gap-2 px-2 py-1.5 text-[12px]">
              <span className="w-16 shrink-0 font-medium text-foreground">{g.groupKey}</span>
              <span className="min-w-0 text-muted-foreground">
                {g.tables.map((t) => `${t.title} ${t.total.toLocaleString()}건`).join(" · ")}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
