"use client";

import { useMemo, useState } from "react";
import { Plus, Search, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { LayerRowPanelButton } from "../../../_mapComponents/layerRowEdit";
import {
  BIKE_ROAD_MOCK_ROUTES,
  normalizeBikeRoadKind,
  type BikeRoadRoute,
} from "./bikeRoadMock";

type KindFilter = "전체" | "전용도로" | "겸용도로(양측)" | "겸용도로(편측)";

type Props = {
  onClose: () => void;
  selectedId: string | null;
  onSelect: (id: string) => void;
  onAdd: () => void;
  routes?: BikeRoadRoute[];
};

function kindBadge(kind: string): {
  short: string;
  bg: string;
  text: string;
  border: string;
} {
  const normalized = normalizeBikeRoadKind(kind);
  if (normalized === "전용도로") {
    return {
      short: "전용",
      bg: "bg-chart-2/15",
      text: "text-chart-2",
      border: "border-chart-2/40",
    };
  }
  if (normalized === "겸용도로(편측)") {
    return {
      short: "편측",
      bg: "bg-amber-500/10",
      text: "text-amber-700 dark:text-amber-400",
      border: "border-amber-500/35",
    };
  }
  return {
    short: "양측",
    bg: "bg-primary/10",
    text: "text-primary",
    border: "border-primary/30",
  };
}

function matchesKindFilter(kind: string, filter: KindFilter): boolean {
  if (filter === "전체") return true;
  return normalizeBikeRoadKind(kind) === filter;
}

export function BikeRoadListPanel({
  onClose,
  selectedId,
  onSelect,
  onAdd,
  routes = BIKE_ROAD_MOCK_ROUTES,
}: Props) {
  const [keyword, setKeyword] = useState("");
  const [kindFilter, setKindFilter] = useState<KindFilter>("전체");

  const filtered = useMemo(() => {
    const q = keyword.trim().toLowerCase();
    return routes.filter((r) => {
      if (!matchesKindFilter(r.kind, kindFilter)) return false;
      if (!q) return true;
      return (
        r.title.toLowerCase().includes(q) ||
        r.kind.toLowerCase().includes(q) ||
        r.direction.toLowerCase().includes(q) ||
        r.startPoint.toLowerCase().includes(q) ||
        r.endPoint.toLowerCase().includes(q) ||
        r.remark.toLowerCase().includes(q) ||
        r.totalLength.toLowerCase().includes(q)
      );
    });
  }, [routes, keyword, kindFilter]);

  const segmentTotal = useMemo(
    () => filtered.reduce((sum, r) => sum + r.segments.length, 0),
    [filtered]
  );

  return (
    <div className="flex h-full min-h-0 flex-col bg-background">
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-border px-3 py-1.5">
        <h2 className="text-sm font-semibold text-foreground">자전거도로</h2>
        <div className="flex items-center gap-1">
          <LayerRowPanelButton
            type="button"
            onClick={onAdd}
            title="노선 추가"
          >
            <Plus className="h-3 w-3 shrink-0" aria-hidden />
            추가
          </LayerRowPanelButton>
          <button
            type="button"
            onClick={onClose}
            className="shrink-0 rounded p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            title="닫기"
            aria-label="닫기"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      <div className="shrink-0 space-y-1.5 border-b border-border px-2.5 py-1.5">
        <div className="flex items-stretch gap-1.5">
          <div className="relative min-w-0 flex-1">
            <Search className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
            <input
              value={keyword}
              onChange={(e) => setKeyword(e.target.value)}
              placeholder="시점·종점·진행방향·비고 검색"
              className="standard-search-input"
            />
          </div>
        </div>
        <div
          className="standard-filter-chips"
          role="group"
          aria-label="구분 필터"
          title="구분"
        >
          {(
            [
              "전체",
              "전용도로",
              "겸용도로(양측)",
              "겸용도로(편측)",
            ] as const
          ).map((filter) => {
            const active = kindFilter === filter;
            const label =
              filter === "전체"
                ? "전체"
                : filter === "전용도로"
                  ? "전용"
                  : filter === "겸용도로(양측)"
                    ? "양측"
                    : "편측";
            return (
              <button
                key={filter}
                type="button"
                onClick={() => setKindFilter(filter)}
                title={filter}
                className={cn(
                  "standard-filter-chip",
                  active &&
                    (filter === "전체"
                      ? "standard-filter-chip-active-all"
                      : "standard-filter-chip-active")
                )}
                aria-pressed={active}
              >
                {label}
              </button>
            );
          })}
        </div>
      </div>

      <div className="standard-list-body">
      <div className="standard-list-scroll">
        {filtered.length === 0 ? (
          <p className="px-3 py-2.5 text-xs text-muted-foreground">검색 결과가 없습니다.</p>
        ) : (
          <table className="w-full table-fixed border-collapse text-xs">
            <colgroup>
              <col />
              <col className="w-[4.5rem]" />
            </colgroup>
            <tbody>
              {filtered.map((r) => {
                const active = r.id === selectedId;
                const badge = kindBadge(r.kind);
                const rightText =
                  r.segments.length > 1 ? `${r.segments.length}구간` : "—";
                return (
                  <tr
                    key={r.id}
                    role="button"
                    tabIndex={0}
                    onClick={() => onSelect(r.id)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        onSelect(r.id);
                      }
                    }}
                    className={cn(
                      "standard-list-row align-middle",
                      active && "standard-list-row-selected"
                    )}
                  >
                    <td className="min-w-0 overflow-hidden px-3 py-1.5">
                      <div className="flex min-w-0 items-center gap-2.5">
                        <div className="flex w-[50px] shrink-0 items-center">
                          <span
                            className={cn(
                              "inline-block max-w-full shrink-0 truncate whitespace-nowrap rounded-full border px-1.5 py-0.5 text-[11px] font-semibold leading-4",
                              badge.bg,
                              badge.text,
                              badge.border
                            )}
                            title={normalizeBikeRoadKind(r.kind)}
                          >
                            {badge.short}
                          </span>
                        </div>
                        <p
                          className="min-w-0 flex-1 truncate text-sm font-normal leading-tight text-[#1a1a1a] dark:text-foreground"
                          title={r.title}
                        >
                          {r.title}
                        </p>
                      </div>
                    </td>
                    <td
                      className="min-w-0 px-3 py-2.5 pl-1.5 text-right text-[11px] text-[#62748e]"
                      title={
                        r.segments.length > 1
                          ? `구간 ${r.segments.length}개`
                          : undefined
                      }
                    >
                      <span className="block truncate">{rightText}</span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
        <div className="standard-list-footer">
          {`목록 ${filtered.length.toLocaleString()}건${
            segmentTotal > 0 ? ` · 구간 ${segmentTotal.toLocaleString()}개` : ""
          }`}
        </div>
      </div>
    </div>
  );
}
