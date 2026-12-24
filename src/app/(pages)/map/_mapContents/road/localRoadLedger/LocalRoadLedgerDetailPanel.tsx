"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import type { LucideIcon } from "lucide-react";
import {
  Building2,
  ChevronDown,
  ChevronRight,
  DraftingCompass,
  FileText,
  Layers,
  LayoutGrid,
  Map,
  Package,
  Shield,
  Video,
  Warehouse,
  Waves,
  X,
} from "lucide-react";
import { call } from "@/lib/api";
import { cn } from "@/lib/utils";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/app/shadcnComponents/ui/dialog";
import { MapSideDetailScroll } from "../../../_mapComponents/MapSideDetailScroll";
import { useMapContext, type MapContextValue } from "../../../_mapComponents/MapContext";
import {
  formatRoadLedgerDetailTitleParen,
  formatRoadLedgerRoadRankDisplay,
} from "../roadLedger/roadLedgerFormat";
import {
  fetchRoadLedgerDefineFieldLabels,
  resolveRoadLedgerFieldLabel,
} from "../roadLedger/roadLedgerDefineFieldLabels";
import {
  LOCAL_ROAD_LEDGER_FACILITY_GROUPS,
  LOCAL_ROAD_LEDGER_FACILITY_LAYERS,
  LOCAL_ROAD_LEDGER_SUMMARY_LAYER_ID,
  isLocalRoadLedgerDocGroupActive,
  toggleLocalRoadLedgerDocLayers,
  type LocalRoadLedgerFacilityGroupKey,
} from "./localRoadLedgerConfig";
import {
  formatLocalRoadLedgerAttrValue,
  formatLocalRoadLedgerDsgdayDisplay,
  formatLocalRoadLedgerLengthM,
  formatLocalRoadLedgerNumericToken,
  pickLocalRoadLedgerField,
} from "./localRoadLedgerFormat";
import { LocalRoadLedgerFacilityListSection } from "./LocalRoadLedgerFacilityListSection";

type DocButtonKey =
  | "보고서"
  | "도로영상"
  | "매설물도"
  | "종평면도"
  | "용지도"
  | LocalRoadLedgerFacilityGroupKey;

const DOC_ACTION_BUTTONS_PRIMARY: { label: DocButtonKey; icon: LucideIcon }[] = [
  { label: "보고서", icon: FileText },
  { label: "도로영상", icon: Video },
  { label: "매설물도", icon: Layers },
  { label: "종평면도", icon: LayoutGrid },
  { label: "용지도", icon: Map },
];

const DOC_ACTION_BUTTONS_REST: { label: LocalRoadLedgerFacilityGroupKey; icon: LucideIcon }[] = [
  { label: "주요시설", icon: Building2 },
  { label: "안전시설", icon: Shield },
  { label: "부대시설", icon: Warehouse },
  { label: "배수시설", icon: Waves },
  { label: "기타시설", icon: Package },
  { label: "기하구조", icon: DraftingCompass },
];

const PRIMARY_ATTR_KEYS = new Set([
  "r_no",
  "g_no",
  "r_type",
  "dsg_day",
  "mroad_len",
  "impopass",
  "s_point",
  "e_point",
  "ftr_no",
  "gid",
  "geom",
  "mco_type",
]);

/** 폴백 라벨 — defineLayer 한글명이 있으면 그걸로 덮어씀 */
const PRIMARY_TABLE_ROWS: { field: string; label: string }[] = [
  { field: "dsg_day", label: "노선지정(인정)연월일" },
  { field: "mroad_len", label: "노선연장" },
  { field: "g_no", label: "구간번호" },
  { field: "r_type", label: "도로종류" },
  { field: "impopass", label: "주요경과지" },
  { field: "s_point", label: "노선시점위치(주소)" },
  { field: "e_point", label: "노선종점위치(주소)" },
];

function str(v: unknown): string {
  if (v == null) return "";
  return String(v).trim();
}

function DetailInfoRow({
  field,
  labelClassName,
  className,
}: {
  field: { fieldKey: string; label: string; value: string };
  labelClassName: string;
  className?: string;
}) {
  return (
    <div className={cn("flex h-full min-h-0 min-w-0", className)}>
      <div
        className={cn(
          "flex shrink-0 items-start self-stretch bg-muted px-2 py-1.5",
          labelClassName
        )}
      >
        <span className="min-w-0 w-full whitespace-normal break-words text-[11px] leading-snug text-muted-foreground [word-break:keep-all]">
          {field.label}
        </span>
      </div>
      <div className="flex min-w-0 flex-1 items-start self-stretch px-2 py-1.5">
        <span className="break-all text-[11px] leading-snug text-muted-foreground">{field.value}</span>
      </div>
    </div>
  );
}

function DetailInfoEmptyCell({ labelClassName }: { labelClassName: string }) {
  return (
    <div className="flex h-full min-w-0" aria-hidden>
      <div className={cn("shrink-0 self-stretch bg-muted px-2 py-1.5", labelClassName)} />
      <div className="min-w-0 flex-1 self-stretch px-2 py-1.5" />
    </div>
  );
}

export function LocalRoadLedgerDetailInfoTable({
  entries,
}: {
  entries: { fieldKey: string; label: string; value: string }[];
}) {
  if (entries.length === 0) {
    return <p className="text-[11px] text-muted-foreground">표시할 항목이 없습니다.</p>;
  }
  const labelW = "w-[min(7.5rem,40%)]";
  const rows: Array<{
    left: (typeof entries)[number];
    right: (typeof entries)[number] | null;
  }> = [];
  for (let i = 0; i < entries.length; i += 2) {
    rows.push({ left: entries[i]!, right: entries[i + 1] ?? null });
  }
  return (
    <div className="overflow-hidden rounded-[5px] border border-border">
      {rows.map((row, rowIndex) => {
        const isLast = rowIndex === rows.length - 1;
        return (
          <div
            key={`${row.left.fieldKey}-${row.right?.fieldKey ?? "empty"}`}
            className={cn(
              "grid grid-cols-2 items-stretch divide-x divide-border",
              !isLast && "border-b border-border"
            )}
          >
            <DetailInfoRow field={row.left} labelClassName={labelW} />
            {row.right ? (
              <DetailInfoRow field={row.right} labelClassName={labelW} />
            ) : (
              <DetailInfoEmptyCell labelClassName={labelW} />
            )}
          </div>
        );
      })}
    </div>
  );
}

function LocalRoadLedgerDocActionGrid({
  items,
  gridClassName,
  visibleLayerNames,
  setVisibleLayerNames,
  onDocClick,
  getLayersForKey,
  facilityDataCounts,
  facilityCountsLoading,
  hasRouteForFacility,
}: {
  items: { label: DocButtonKey; icon: LucideIcon }[];
  gridClassName: string;
  visibleLayerNames: Set<string>;
  setVisibleLayerNames: NonNullable<MapContextValue>["setVisibleLayerNames"] | undefined;
  onDocClick: (key: DocButtonKey) => void;
  getLayersForKey: (key: DocButtonKey) => string[];
  facilityDataCounts: Partial<Record<LocalRoadLedgerFacilityGroupKey, number>> | null;
  facilityCountsLoading: boolean;
  hasRouteForFacility: boolean;
}) {
  return (
    <div className={cn("grid gap-1.5", gridClassName)}>
      {items.map(({ label, icon: Icon }) => {
        const isPrimaryStub = DOC_ACTION_BUTTONS_PRIMARY.some((b) => b.label === label);
        const layers = getLayersForKey(label);
        const hasLayers = layers.length > 0;
        const active =
          !isPrimaryStub &&
          hasLayers &&
          isLocalRoadLedgerDocGroupActive(visibleLayerNames, layers);
        const showCount = (LOCAL_ROAD_LEDGER_FACILITY_GROUPS as readonly string[]).includes(label);
        const dataN =
          showCount && label in (facilityDataCounts ?? {})
            ? facilityDataCounts?.[label as LocalRoadLedgerFacilityGroupKey]
            : undefined;
        const layerButtonDisabled = isPrimaryStub || !setVisibleLayerNames || !hasLayers;
        const displayLabel =
          showCount && hasRouteForFacility
            ? `${label} (${facilityCountsLoading ? "…" : typeof dataN === "number" ? dataN : "—"})`
            : label;
        return (
          <button
            key={label}
            type="button"
            title={
              isPrimaryStub
                ? "준비 중"
                : layerButtonDisabled
                  ? undefined
                  : "클릭: 해당 공간정보 레이어 켜기 / 다시 클릭: 끄기"
            }
            onClick={() => onDocClick(label)}
            disabled={layerButtonDisabled}
            className={cn(
              "h-7 text-[11px] rounded border min-w-0 inline-flex items-center justify-center gap-0.5 px-1 leading-none whitespace-nowrap",
              layerButtonDisabled
                ? "border-border bg-muted/50 text-muted-foreground opacity-50 cursor-not-allowed"
                : active
                  ? "border-primary/45 bg-primary/[0.08] text-foreground ring-1 ring-inset ring-primary/15 hover:bg-primary/[0.11]"
                  : "border-border bg-muted/50 text-foreground/90 hover:bg-muted"
            )}
          >
            <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden />
            <span className="min-w-0 truncate [word-break:keep-all]">{displayLabel}</span>
          </button>
        );
      })}
    </div>
  );
}

type Props = {
  row: Record<string, unknown>;
  onClose: () => void;
};

export function LocalRoadLedgerDetailPanel({ row, onClose }: Props) {
  const [attrOpen, setAttrOpen] = useState(true);
  const [detailModalOpen, setDetailModalOpen] = useState(false);
  const [facilityDataCounts, setFacilityDataCounts] = useState<Partial<
    Record<LocalRoadLedgerFacilityGroupKey, number>
  > | null>(null);
  const [facilityCountsLoading, setFacilityCountsLoading] = useState(false);
  const [existingIds, setExistingIds] = useState<Set<string>>(new Set());
  const [detailFieldLabels, setDetailFieldLabels] = useState<Record<string, string>>({});
  const mapContext = useMapContext();
  const visibleLayerNames = mapContext?.visibleLayerNames ?? new Set<string>();
  const setVisibleLayerNames = mapContext?.setVisibleLayerNames;

  const rNo = str(pickLocalRoadLedgerField(row, "r_no"));
  const gNo = str(pickLocalRoadLedgerField(row, "g_no"));
  const rType = str(pickLocalRoadLedgerField(row, "r_type"));
  const displayName =
    str(pickLocalRoadLedgerField(row, "impopass")) ||
    str(pickLocalRoadLedgerField(row, "s_point")) ||
    str(pickLocalRoadLedgerField(row, "ftr_no")) ||
    "—";
  const hasRouteForFacility = Boolean(rNo && gNo);
  const titleParen = formatRoadLedgerDetailTitleParen(rType, rNo, gNo);

  useEffect(() => {
    let cancelled = false;
    void call("", "POST", {
      service: "localRoadLedgerService",
      action: "getLocalRoadLedgerExistingFacilityLayerIds",
      params: {},
    }).then((res) => {
      if (cancelled) return;
      const data = res?.data ?? res;
      const ids = Array.isArray(data?.ids)
        ? data.ids.map((x: string) => String(x).toLowerCase())
        : [];
      setExistingIds(new Set(ids));
    });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    void fetchRoadLedgerDefineFieldLabels(LOCAL_ROAD_LEDGER_SUMMARY_LAYER_ID).then((labels) => {
      if (!cancelled) setDetailFieldLabels(labels);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!hasRouteForFacility) {
      setFacilityDataCounts(null);
      setFacilityCountsLoading(false);
      return;
    }
    let cancelled = false;
    setFacilityCountsLoading(true);
    call("", "POST", {
      service: "localRoadLedgerService",
      action: "getLocalRoadLedgerFacilityGroupDataCounts",
      params: { rNo, gNo },
    })
      .then((res) => {
        if (cancelled) return;
        const data = res?.data ?? res;
        const counts = data?.counts as
          | Partial<Record<LocalRoadLedgerFacilityGroupKey, number>>
          | undefined;
        setFacilityDataCounts(counts && typeof counts === "object" ? counts : {});
        setFacilityCountsLoading(false);
      })
      .catch(() => {
        if (cancelled) return;
        setFacilityDataCounts(null);
        setFacilityCountsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [hasRouteForFacility, rNo, gNo]);

  const getLayersForKey = useCallback(
    (key: DocButtonKey) => {
      if (!(LOCAL_ROAD_LEDGER_FACILITY_GROUPS as readonly string[]).includes(key)) return [];
      return (LOCAL_ROAD_LEDGER_FACILITY_LAYERS[key as LocalRoadLedgerFacilityGroupKey] ?? []).filter(
        (id) => existingIds.has(id.toLowerCase())
      );
    },
    [existingIds]
  );

  const handleDocClick = useCallback(
    (key: DocButtonKey) => {
      if (!(LOCAL_ROAD_LEDGER_FACILITY_GROUPS as readonly string[]).includes(key)) return;
      if (!setVisibleLayerNames) return;
      const layers = getLayersForKey(key);
      if (layers.length === 0) return;
      setVisibleLayerNames((prev) => {
        const next = toggleLocalRoadLedgerDocLayers(prev, layers);
        const summary = LOCAL_ROAD_LEDGER_SUMMARY_LAYER_ID.toLowerCase();
        if (!next.has(summary)) next.add(summary);
        return next;
      });
      mapContext?.setLocalRoadLedgerFacilityModal?.(null);
    },
    [getLayersForKey, mapContext, setVisibleLayerNames]
  );

  const otherEntries = useMemo(
    () =>
      Object.entries(row)
        .filter(([k]) => {
          const lk = k.toLowerCase();
          return (
            lk !== "geom" &&
            lk !== "geometry" &&
            lk !== "the_geom" &&
            lk !== "wkb_geometry" &&
            lk !== "shape"
          );
        })
        .filter(([k]) => !PRIMARY_ATTR_KEYS.has(k.toLowerCase()))
        .map(([key, val]) => ({
          fieldKey: key,
          label: resolveRoadLedgerFieldLabel(detailFieldLabels, key),
          value: formatLocalRoadLedgerAttrValue(key, val) || "—",
        }))
        .sort((a, b) => a.label.localeCompare(b.label, "ko")),
    [row, detailFieldLabels]
  );

  return (
    <div className="flex h-full min-h-0 w-full min-w-0 flex-col bg-background">
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-border px-4 py-2.5">
        <div className="min-w-0 flex-1">
          <p className="break-words text-sm font-semibold leading-snug text-foreground">
            {displayName}
            {titleParen ? (
              <span className="font-medium text-muted-foreground"> {titleParen}</span>
            ) : null}
          </p>
        </div>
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

      <div className="flex min-h-0 w-full min-w-0 flex-1 flex-col">
        <div className="shrink-0 border-border bg-background px-3 py-2 pb-0">
          <div className="space-y-1.5">
            <LocalRoadLedgerDocActionGrid
              items={DOC_ACTION_BUTTONS_PRIMARY}
              gridClassName="grid-cols-5"
              visibleLayerNames={visibleLayerNames}
              setVisibleLayerNames={setVisibleLayerNames}
              onDocClick={handleDocClick}
              getLayersForKey={getLayersForKey}
              facilityDataCounts={facilityDataCounts}
              facilityCountsLoading={facilityCountsLoading}
              hasRouteForFacility={hasRouteForFacility}
            />
            <LocalRoadLedgerDocActionGrid
              items={DOC_ACTION_BUTTONS_REST}
              gridClassName="grid-cols-4"
              visibleLayerNames={visibleLayerNames}
              setVisibleLayerNames={setVisibleLayerNames}
              onDocClick={handleDocClick}
              getLayersForKey={getLayersForKey}
              facilityDataCounts={facilityDataCounts}
              facilityCountsLoading={facilityCountsLoading}
              hasRouteForFacility={hasRouteForFacility}
            />
          </div>
        </div>

        <div className="relative flex min-h-0 flex-1 flex-col">
          <MapSideDetailScroll className="flex min-h-0 flex-1 flex-col overflow-auto border-border p-3 pt-0">
            <div className="mt-3 border-t border-border">
              <div className="mt-1 flex items-center justify-between gap-2">
                <button
                  type="button"
                  className="flex min-w-0 flex-1 items-center gap-1.5 py-1.5 text-left transition-colors hover:bg-muted/50"
                  onClick={() => setAttrOpen(!attrOpen)}
                >
                  {attrOpen ? (
                    <ChevronDown className="h-3.5 w-3.5 shrink-0 text-primary" />
                  ) : (
                    <ChevronRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                  )}
                  <span className="text-[12px] font-semibold text-muted-foreground">속성정보</span>
                </button>
                {otherEntries.length > 0 ? (
                  <button
                    type="button"
                    onClick={() => setDetailModalOpen(true)}
                    className="shrink-0 border border-border bg-background px-2.5 py-1 text-[11px] font-medium text-foreground/90 shadow-sm transition-colors hover:bg-muted/50"
                  >
                    상세정보
                  </button>
                ) : null}
              </div>
              {attrOpen ? (
                <div className="mt-2 px-0 pb-1">
                  <div className="overflow-hidden border border-border">
                    {PRIMARY_TABLE_ROWS.flatMap(({ field, label: fallbackLabel }) => {
                      const label =
                        resolveRoadLedgerFieldLabel(detailFieldLabels, field) || fallbackLabel;
                      const raw = pickLocalRoadLedgerField(row, field);
                      let display = "—";
                      if (field === "dsg_day") {
                        display = formatLocalRoadLedgerDsgdayDisplay(raw);
                        /** 연월일 데이터 없으면 행 자체를 빼 둠 */
                        if (!display) return [];
                      } else if (field === "mroad_len") {
                        display = formatLocalRoadLedgerLengthM(raw) || "—";
                      } else if (field === "g_no") {
                        display = formatLocalRoadLedgerNumericToken(raw) || "—";
                      } else if (field === "r_type") {
                        display = formatRoadLedgerRoadRankDisplay(raw);
                      } else {
                        display = formatLocalRoadLedgerAttrValue(field, raw) || "—";
                      }
                      return [{ field, label, display }];
                    }).map(({ field, label, display }, idx, rows) => (
                      <div
                        key={field}
                        className={`flex ${idx !== rows.length - 1 ? "border-b border-border" : ""}`}
                      >
                        <div className="w-[130px] shrink-0 bg-muted px-2.5 py-1.5 text-[11px] text-muted-foreground">
                          {label}
                        </div>
                        <div className="min-w-0 flex-1 break-all px-2.5 py-1.5 text-[11px] text-muted-foreground">
                          {display}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ) : null}
            </div>

            <Dialog open={detailModalOpen} onOpenChange={setDetailModalOpen}>
              <DialogContent
                showCloseButton
                className="!flex max-h-[min(85vh,720px)] w-[min(36rem,calc(100vw-2rem))] max-w-none flex-col gap-0 overflow-hidden rounded-[5px] p-0 sm:max-w-none"
              >
                <DialogHeader className="shrink-0 border-b border-border px-4 py-3 text-left">
                  <DialogTitle className="text-base font-semibold text-foreground">
                    상세정보
                  </DialogTitle>
                </DialogHeader>
                <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-3">
                  <LocalRoadLedgerDetailInfoTable entries={otherEntries} />
                </div>
              </DialogContent>
            </Dialog>

            <LocalRoadLedgerFacilityListSection
              row={row}
              visibleLayerNames={visibleLayerNames}
              getLayersForGroup={(key) => getLayersForKey(key)}
            />
          </MapSideDetailScroll>
        </div>
      </div>
    </div>
  );
}
