"use client";

import { cn } from "@/lib/utils";

/** 목록 기준 — 노선(목록→상세) / 정비내역(구간별 정비 표) */
export type BikeRoadListView = "route" | "maintenance";

const VIEW_OPTIONS: { view: BikeRoadListView; label: string }[] = [
  { view: "route", label: "노선" },
  { view: "maintenance", label: "정비내역" },
];

type Props = {
  view: BikeRoadListView;
  onChangeView: (view: BikeRoadListView) => void;
  /** 정비내역 패널처럼 넓은 곳에서는 고정 너비로 가운데 둔다 */
  centered?: boolean;
  /** 다른 도구와 한 줄에 놓을 때 — 테두리·여백 없이 버튼만 */
  inline?: boolean;
  /** 가로 너비(px) — 노선 목록의 탭과 같은 크기로 맞출 때 */
  widthPx?: number;
};

/** 노선 / 정비내역 기준 — 한 줄짜리 분할 버튼. 목록 패널·정비내역 패널 공통 */
export function BikeRoadViewTabs({
  view,
  onChangeView,
  centered = false,
  inline = false,
  widthPx,
}: Props) {
  const segment = (
    <div
      role="tablist"
      aria-label="목록 기준"
      style={widthPx ? { width: widthPx } : undefined}
      className={cn(
        "flex h-7 items-stretch rounded-md bg-muted/60 p-0.5",
        widthPx ? "shrink-0" : inline ? "w-44 shrink-0" : centered ? "w-56" : "w-full"
      )}
    >
      {VIEW_OPTIONS.map(({ view: v, label }) => {
        const active = view === v;
        return (
          <button
            key={v}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => {
              if (!active) onChangeView(v);
            }}
            className={cn(
              "flex min-w-0 flex-1 items-center justify-center rounded px-2 text-xs transition-colors",
              active
                ? "bg-background font-semibold text-primary shadow-sm"
                : "font-medium text-muted-foreground hover:text-foreground"
            )}
          >
            <span className="truncate">{label}</span>
          </button>
        );
      })}
    </div>
  );

  if (inline) return segment;
  return (
    <div
      className={cn(
        "shrink-0 border-b border-border px-2.5 py-1.5",
        centered && "flex justify-center"
      )}
    >
      {segment}
    </div>
  );
}
