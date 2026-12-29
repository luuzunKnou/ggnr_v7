"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Search, X } from "lucide-react";
import { call } from "@/lib/api";
import { cn } from "@/lib/utils";
import { fromLonLat } from "ol/proj";
import { useMapContext } from "../../../_mapComponents/MapContext";
import {
  DEFAULT_CENTER_LAT,
  DEFAULT_CENTER_LON,
  DEFAULT_ZOOM_2D,
} from "../../../_mapComponents/config/mapDefaults";
import { scheduleFitMapToExtent3857 } from "../../../_mapComponents/config/mapAutoNavigation";
import {
  formatRoadLedgerNameSectLabel,
  formatRoadLedgerParenRoadNoSectOnly,
  formatRoadLedgerRoadRankForTitle,
  getRoadLedgerRankBadgeStyle,
} from "../roadLedger/roadLedgerFormat";
import {
  formatLocalRoadLedgerDsgdayDisplay,
  formatLocalRoadLedgerLengthM,
  pickLocalRoadLedgerGid,
} from "./localRoadLedgerFormat";
import { ensureLocalRoadLedgerSummaryLayer } from "@/lib/mapServiceMenuLayers";

function getDefaultMapCenter3857(): [number, number] {
  return fromLonLat([DEFAULT_CENTER_LON, DEFAULT_CENTER_LAT]) as [number, number];
}

type LocalRoadLedgerListRow = {
  gid: number;
  ftrNo: string;
  rType: string;
  rNo: string;
  gNo: string;
  dsgDay: string;
  mroadLen: string;
  sPoint: string;
  ePoint: string;
  impopass: string;
  showSectSuffix: boolean;
};

type Props = {
  onClose: () => void;
};

/** 목록 제목용 표시명 — 도로명 컬럼이 없어 통과지·시점·시설번호 순 */
function listDisplayName(item: LocalRoadLedgerListRow): string {
  return (
    String(item.impopass ?? "").trim() ||
    String(item.sPoint ?? "").trim() ||
    String(item.ftrNo ?? "").trim() ||
    ""
  );
}

let listExtentFitted = false;

export function LocalRoadLedgerListPanel({ onClose }: Props) {
  const mapContext = useMapContext();
  const mapContextRef = useRef(mapContext);
  mapContextRef.current = mapContext;
  const [keyword, setKeyword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [items, setItems] = useState<LocalRoadLedgerListRow[]>([]);
  const [loadingGid, setLoadingGid] = useState<number | null>(null);

  const selectedGid = pickLocalRoadLedgerGid(mapContext?.localRoadLedgerIdentifyRow ?? null);

  /** 목록을 닫았다 다시 열 때 메뉴 전환 clear 로 꺼진 총괄을 패널 쪽에서 다시 켬 */
  useEffect(() => {
    ensureLocalRoadLedgerSummaryLayer({
      setVisibleLayerNames: mapContextRef.current?.setVisibleLayerNames,
    });
  }, []);

  const handleRowClick = useCallback(
    async (gid: number) => {
      if (!mapContext?.setLocalRoadLedgerIdentifyRow || gid <= 0) return;
      setLoadingGid(gid);
      try {
        const res = await call("", "POST", {
          service: "localRoadLedgerService",
          action: "getLocalRoadLedgerFeatureByGid",
          params: { gid },
        });
        const data = res?.data ?? res;
        const row = data?.row as Record<string, unknown> | null | undefined;
        if (row && typeof row === "object") {
          mapContext.setLocalRoadLedgerFacilityModal?.(null);
          mapContext.setLocalRoadLedgerIdentifyRow(row);
        }
      } catch {
        // 목록 유지
      } finally {
        setLoadingGid(null);
      }
    },
    [mapContext]
  );

  useEffect(() => {
    if (listExtentFitted) return;
    listExtentFitted = true;
    let cancelled = false;
    void (async () => {
      const c = mapContextRef.current;
      try {
        const res = await call("", "POST", {
          service: "localRoadLedgerService",
          action: "getLocalRoadLedgerLayerExtent",
          params: {},
        });
        if (cancelled) return;
        const data = res?.data ?? res;
        const ext = data?.extent3857 as unknown;
        const map = c?.mapInstanceRef?.current;
        const view = map?.getView();
        if (!view) return;
        if (Array.isArray(ext) && ext.length === 4) {
          const [xmin, ymin, xmax, ymax] = ext.map((v) => Number(v));
          if (![xmin, ymin, xmax, ymax].every((v) => Number.isFinite(v))) {
            view.animate({
              center: getDefaultMapCenter3857(),
              zoom: DEFAULT_ZOOM_2D,
              duration: 450,
            });
            return;
          }
          const width = Math.abs(xmax - xmin);
          const height = Math.abs(ymax - ymin);
          if (width < 2 && height < 2) {
            if (!map) return;
            scheduleFitMapToExtent3857(map, [xmin, ymin, xmax, ymax], {
              maxZoom: 12,
              pointZoom: 12,
              applyMapViewPadding: () => c?.applyMapViewPaddingRef?.current?.(),
            });
            return;
          }
          if (!map) return;
          scheduleFitMapToExtent3857(map, [xmin, ymin, xmax, ymax], {
            maxZoom: 13,
            applyMapViewPadding: () => c?.applyMapViewPaddingRef?.current?.(),
          });
          return;
        }
        view.animate({
          center: getDefaultMapCenter3857(),
          zoom: DEFAULT_ZOOM_2D,
          duration: 450,
        });
      } catch {
        if (cancelled) return;
        mapContextRef.current?.mapInstanceRef?.current?.getView()?.animate({
          center: getDefaultMapCenter3857(),
          zoom: DEFAULT_ZOOM_2D,
          duration: 450,
        });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const t = setTimeout(async () => {
      setLoading(true);
      setError(null);
      try {
        const res = await call("", "POST", {
          service: "localRoadLedgerService",
          action: "getLocalRoadLedgerList",
          params: { keyword },
        });
        const data = res?.data ?? res;
        if (typeof data?.error === "string" && data.error) {
          setItems([]);
          setError(data.error);
          return;
        }
        setItems(Array.isArray(data?.rows) ? data.rows : []);
      } catch (e: unknown) {
        setItems([]);
        setError(e instanceof Error ? e.message : "목록을 불러오지 못했습니다.");
      } finally {
        setLoading(false);
      }
    }, 250);
    return () => clearTimeout(t);
  }, [keyword]);

  /** 연월일이 한 건도 없으면 일자 열을 빼 앞(이름) 열 너비를 확보 */
  const showDsgCol = items.some((item) =>
    Boolean(formatLocalRoadLedgerDsgdayDisplay(item.dsgDay ?? ""))
  );

  return (
    <div className="flex min-h-0 h-full flex-col bg-background">
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-border px-3 py-1.5">
        <span className="text-sm font-semibold text-foreground">도로대장</span>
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

      <div className="shrink-0 border-b border-border px-2.5 py-1.5">
        <div className="relative">
          <Search className="absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
          <input
            value={keyword}
            onChange={(e) => setKeyword(e.target.value)}
            placeholder="도로명·노선번호·구간·일자·연장 검색"
            className="h-8 w-full rounded border border-border pl-7 pr-2.5 text-xs outline-none focus:border-primary focus:ring-2 focus:ring-primary/25"
          />
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-auto scrollbar-thin">
        {loading ? (
          <p className="px-3 py-2.5 text-xs text-muted-foreground">불러오는 중...</p>
        ) : error ? (
          <p className="px-3 py-2.5 text-xs text-destructive">{error}</p>
        ) : items.length === 0 ? (
          <p className="px-3 py-2.5 text-xs text-muted-foreground">검색 결과가 없습니다.</p>
        ) : (
          <table className="w-full table-fixed border-collapse text-xs">
            <colgroup>
              <col />
              {showDsgCol ? <col className="w-[5.75rem]" /> : null}
              <col className="w-[5.25rem]" />
            </colgroup>
            <tbody>
              {items.map((item) => {
                const showSectSuffix = item.showSectSuffix !== false;
                const sectToken = String(item.gNo ?? "").trim();
                const sectInTitle = showSectSuffix && Boolean(sectToken);
                const name = listDisplayName(item);
                const baseLine = formatRoadLedgerNameSectLabel(name, item.gNo, {
                  showSectSuffix,
                });
                const parenNums = formatRoadLedgerParenRoadNoSectOnly(item.rNo, item.gNo, {
                  sectInTitle,
                });
                const rankLabel = formatRoadLedgerRoadRankForTitle(item.rType);
                const titleLine = [baseLine, parenNums].filter(Boolean).join(" ");
                const dsgDisplay = formatLocalRoadLedgerDsgdayDisplay(item.dsgDay ?? "");
                const lenM = formatLocalRoadLedgerLengthM(item.mroadLen ?? "");
                const hasMeta = Boolean(dsgDisplay || lenM);
                const isSelected = selectedGid != null && selectedGid === item.gid;
                const isBusy = loadingGid === item.gid;

                return (
                  <tr
                    key={item.gid}
                    role="button"
                    tabIndex={0}
                    onClick={() => void handleRowClick(item.gid)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        void handleRowClick(item.gid);
                      }
                    }}
                    className={cn(
                      "cursor-pointer border-b border-border align-middle transition-colors",
                      isSelected
                        ? "border-l-[3px] border-l-primary bg-primary/[0.11] ring-1 ring-inset ring-primary/20 hover:bg-primary/[0.14]"
                        : "border-l-[3px] border-l-transparent hover:bg-muted/50",
                      isBusy && "opacity-70"
                    )}
                  >
                    <td className="min-w-0 overflow-hidden px-3 py-2.5">
                      <div className="flex min-w-0 items-center gap-1.5">
                        {rankLabel ? (
                          <span
                            className="shrink-0 rounded px-1.5 py-0.5 text-[10px] font-semibold leading-none"
                            style={getRoadLedgerRankBadgeStyle(item.rType)}
                          >
                            {rankLabel}
                          </span>
                        ) : null}
                        <p
                          className={cn(
                            "min-w-0 truncate text-sm font-medium leading-tight",
                            titleLine !== "—" ? "text-foreground" : "text-muted-foreground"
                          )}
                          title={titleLine !== "—" ? titleLine : undefined}
                        >
                          {titleLine}
                        </p>
                      </div>
                    </td>
                    {showDsgCol ? (
                      <td className="px-1 py-2.5 text-right text-[11px] tabular-nums text-muted-foreground whitespace-nowrap">
                        {dsgDisplay}
                      </td>
                    ) : null}
                    <td className="px-3 py-2.5 pl-1.5 text-right text-[11px] tabular-nums text-muted-foreground whitespace-nowrap">
                      {hasMeta ? lenM || "—" : ""}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
