"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { LucideIcon } from "lucide-react";
import {
  Building2,
  ChevronDown,
  ChevronRight,
  DraftingCompass,
  FileText,
  Layers,
  LayoutGrid,
  Loader2,
  Map,
  Package,
  Shield,
  Video,
  Warehouse,
  Waves,
  X,
} from "lucide-react";
import { call } from "@/lib/api";
import { recordDataViewLog } from "@/lib/recordDataViewLog";
import { SER_FILE_ENG } from "@/lib/serviceFileDataSerEng";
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
  ServiceFilePdfPreview,
  type ServiceFilePdfPreviewItem,
} from "../../../_mapComponents/standard/ServiceFilePdfPreview";
import {
  isPdfServiceFileName,
  serviceFileDataDownloadUrl,
  useServiceFileData,
} from "../../../_mapComponents/standard/useServiceFileData";
import {
  formatRoadLedgerAttrValue,
  formatRoadLedgerDsgdateDisplay,
  formatRoadLedgerDetailTitleParen,
  formatRoadLedgerLenthWithUnit,
  formatRoadLedgerNumericToken,
  formatRoadLedgerRoadRankDisplay,
  pickRoadLedgerField,
  pickRoadLedgerOgcFid,
} from "./roadLedgerFormat";
import {
  getAllRoadLedgerDocLayerIds,
  isRoadLedgerDocGroupActive,
  ROAD_LEDGER_DOC_LAYERS,
  ROAD_LEDGER_DOC_LABELS_WITH_LAYER_COUNT,
  ROAD_LEDGER_RDID_MIN_LEN_FOR_FACILITY_JOIN,
  ROAD_LEDGER_SUMMARY_LAYER_ID,
  type RoadLedgerDocButtonKey,
  toggleRoadLedgerDocLayers,
} from "./roadLedgerDocLayerMap";
import {
  fetchRoadLedgerDefineFieldLabels,
  resolveRoadLedgerFieldLabel,
} from "./roadLedgerDefineFieldLabels";
import { RoadLedgerFacilityListSection } from "./RoadLedgerFacilityListSection";
import dynamic from "next/dynamic";
import type { RoadLedgerVideoItem } from "./RoadLedgerVideoViewer";

const RoadLedgerVideoSync = dynamic(
  () => import("./RoadLedgerVideoSync").then((m) => m.RoadLedgerVideoSync),
  { ssr: false }
);

const ROAD_LEDGER_VIDEO_EXT_RE = /\.(mp4|mov|webm)$/i;

/** 하천 기본계획 상세와 동일 버튼 스타일 + 라벨별 아이콘 (라벨 키는 roadLedgerDocLayerMap 과 일치) */
const DOC_ACTION_BUTTONS: { label: RoadLedgerDocButtonKey; icon: LucideIcon }[] = [
  { label: "보고서", icon: FileText },
  { label: "도로영상", icon: Video },
  { label: "매설물도", icon: Layers },
  { label: "종평면도", icon: LayoutGrid },
  { label: "용지도", icon: Map },
  { label: "주요시설", icon: Building2 },
  { label: "안전시설", icon: Shield },
  { label: "부대시설", icon: Warehouse },
  { label: "배수시설", icon: Waves },
  { label: "기타시설", icon: Package },
  { label: "기하구조", icon: DraftingCompass },
];

/** 보고서 ~ 용지도: 한 줄 5칸 / 그 아래 시설 구분: 한 줄 4칸 */
const DOC_ACTION_BUTTONS_PRIMARY = DOC_ACTION_BUTTONS.slice(0, 5);
const DOC_ACTION_BUTTONS_REST = DOC_ACTION_BUTTONS.slice(5);

/** 속성정보·표에 쓰는 필드(상세정보 접기에서 제외) */
const PRIMARY_ATTR_KEYS = new Set([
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

const PRIMARY_TABLE_ROWS: { field: string; label: string }[] = [
  { field: "dsgdate", label: "노선지정(인정)일" },
  { field: "lenth", label: "노선연장" },
  { field: "sect", label: "구간" },
  { field: "road_rank", label: "도로의종류" },
  { field: "impopass", label: "주요 통과지" },
  { field: "s_point", label: "위치_시점" },
  { field: "e_point", label: "위치_종점" },
];

function str(v: unknown): string {
  if (v == null) return "";
  return String(v).trim();
}

function cellText(field: string, raw: unknown): string {
  const t = formatRoadLedgerAttrValue(field, raw);
  return t === "" ? "—" : t;
}

function primaryCellDisplay(field: string, raw: unknown, project?: string | null): string {
  if (field === "dsgdate") {
    return formatRoadLedgerDsgdateDisplay(raw);
  }
  if (field === "lenth") {
    return formatRoadLedgerLenthWithUnit(raw);
  }
  if (field === "road_rank") {
    return formatRoadLedgerRoadRankDisplay(raw, project);
  }
  if (field === "sect") {
    const t = formatRoadLedgerNumericToken(raw);
    return t === "" ? "—" : t;
  }
  return cellText(field, raw);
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
          "flex shrink-0 items-start self-stretch bg-slate-100 px-2 py-1.5 dark:bg-muted",
          labelClassName,
        )}
      >
        <span className="min-w-0 w-full whitespace-normal break-words text-[11px] font-medium leading-snug text-slate-500 [word-break:keep-all] dark:text-muted-foreground">
          {field.label}
        </span>
      </div>
      <div className="flex min-w-0 flex-1 items-start self-stretch px-2 py-1.5">
        <span className="break-all text-[11px] leading-snug text-[#1a1a1a] dark:text-foreground">
          {field.value}
        </span>
      </div>
    </div>
  );
}

function DetailInfoEmptyCell({ labelClassName }: { labelClassName: string }) {
  return (
    <div className="flex h-full min-w-0" aria-hidden>
      <div className={cn("shrink-0 self-stretch bg-slate-100 px-2 py-1.5 dark:bg-muted", labelClassName)} />
      <div className="min-w-0 flex-1 self-stretch px-2 py-1.5" />
    </div>
  );
}

export function DetailInfoTable({
  entries,
}: {
  entries: { fieldKey: string; label: string; value: string }[];
}) {
  if (entries.length === 0) {
    return <p className="text-[11px] text-muted-foreground">표시할 항목이 없습니다.</p>;
  }

  /** 한글 라벨 줄바꿈 대비 — 한 줄(좌·우 쌍) 높이를 같이 맞춤 */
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
              !isLast && "border-b border-border",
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

type Props = {
  row: Record<string, unknown>;
  onClose: () => void;
};

function RoadLedgerDocActionGrid({
  items,
  gridClassName,
  visibleLayerNames,
  setVisibleLayerNames,
  onDocClick,
  getLayersForKey,
  facilityDataCounts,
  facilityCountsLoading,
  hasRdidForFacility,
  reportPdfLoading,
  reportPdfActive,
  reportFileListLoading,
  reportPdfAvailable,
  videoAvailable,
  videoActive,
}: {
  items: { label: RoadLedgerDocButtonKey; icon: LucideIcon }[];
  gridClassName: string;
  visibleLayerNames: Set<string>;
  setVisibleLayerNames: NonNullable<MapContextValue>["setVisibleLayerNames"] | undefined;
  onDocClick: (key: RoadLedgerDocButtonKey) => void;
  getLayersForKey: (key: RoadLedgerDocButtonKey) => string[];
  facilityDataCounts: Partial<Record<RoadLedgerDocButtonKey, number>> | null;
  facilityCountsLoading: boolean;
  hasRdidForFacility: boolean;
  reportPdfLoading: boolean;
  reportPdfActive: boolean;
  reportFileListLoading: boolean;
  reportPdfAvailable: boolean;
  videoAvailable: boolean;
  videoActive: boolean;
}) {
  return (
    <div className={cn("grid gap-1.5", gridClassName)}>
      {items.map(({ label, icon: Icon }) => {
        const layers = getLayersForKey(label);
        const isReport = label === "보고서";
        const isVideo = label === "도로영상";
        const isReportOnly = isReport || isVideo;
        const hasLayers = layers.length > 0;
        const active =
          !isReportOnly && hasLayers && isRoadLedgerDocGroupActive(visibleLayerNames, layers);
        const reportDisabled = isReport
          ? reportFileListLoading || reportPdfLoading || !reportPdfAvailable
          : isVideo && (reportFileListLoading || !videoAvailable);
        const fileActive = isReport ? reportPdfActive : videoActive;
        const showCount = ROAD_LEDGER_DOC_LABELS_WITH_LAYER_COUNT.includes(label);
        const dataN = facilityDataCounts?.[label];
        const layerButtonDisabled = !setVisibleLayerNames || !hasLayers;
        const displayLabel =
          showCount && hasRdidForFacility
            ? `${label} (${facilityCountsLoading ? "…" : typeof dataN === "number" ? dataN : "—"})`
            : label;
        const disabledLook = isReportOnly ? reportDisabled : layerButtonDisabled;
        return (
          <button
            key={label}
            type="button"
            title={
              isReportOnly
                ? reportFileListLoading
                  ? `${label} 확인 중`
                  : isVideo
                    ? videoAvailable
                      ? "360° 도로영상 보기"
                      : "도로영상 없음"
                    : reportPdfAvailable
                      ? "보고서 PDF 보기"
                      : "보고서 PDF 없음"
                : layerButtonDisabled
                  ? undefined
                  : "클릭: 해당 공간정보 레이어 켜기 / 다시 클릭: 끄기"
            }
            onClick={() => onDocClick(label)}
            disabled={isReportOnly ? reportDisabled : layerButtonDisabled}
            className={cn(
              "h-7 text-[11px] rounded border min-w-0 inline-flex items-center justify-center gap-0.5 px-1 leading-none whitespace-nowrap",
              disabledLook
                ? "border-border bg-muted/50 text-muted-foreground opacity-50 cursor-not-allowed"
                : isReportOnly
                  ? fileActive
                    ? "border-primary/45 bg-primary/[0.08] text-foreground ring-1 ring-inset ring-primary/15 hover:bg-primary/[0.11]"
                    : "border-border bg-muted/50 text-foreground/90 hover:bg-muted"
                  : active
                    ? "border-primary/45 bg-primary/[0.08] text-foreground ring-1 ring-inset ring-primary/15 hover:bg-primary/[0.11]"
                    : "border-border bg-muted/50 text-foreground/90 hover:bg-muted",
            )}
          >
            {isReportOnly && (reportFileListLoading || (isReport && reportPdfLoading)) ? (
              <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" aria-hidden />
            ) : (
              <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden />
            )}
            <span className="min-w-0 truncate [word-break:keep-all]">{displayLabel}</span>
          </button>
        );
      })}
    </div>
  );
}

export function RoadLedgerDetailPanel({ row, onClose }: Props) {
  const [attrOpen, setAttrOpen] = useState(true);
  const [detailModalOpen, setDetailModalOpen] = useState(false);
  const [drawingOverlayHost, setDrawingOverlayHost] = useState<HTMLDivElement | null>(null);
  const [detailFieldLabels, setDetailFieldLabels] = useState<Record<string, string>>({});
  const [facilityDataCounts, setFacilityDataCounts] = useState<Partial<
    Record<RoadLedgerDocButtonKey, number>
  > | null>(null);
  const [facilityCountsLoading, setFacilityCountsLoading] = useState(false);
  const [existingDocLayerIds, setExistingDocLayerIds] = useState<Set<string> | null>(null);
  const [reportPdfPreview, setReportPdfPreview] = useState<{
    items: ServiceFilePdfPreviewItem[];
    initialIndex: number;
  } | null>(null);
  const [reportPdfLoading, setReportPdfLoading] = useState(false);
  const [videoViewerOpen, setVideoViewerOpen] = useState(false);
  const [bootProject, setBootProject] = useState("");
  const reportPdfBusyRef = useRef(false);
  const mapContext = useMapContext();
  const visibleLayerNames = mapContext?.visibleLayerNames ?? new Set<string>();
  const setVisibleLayerNames = mapContext?.setVisibleLayerNames;

  useEffect(() => {
    call("", "POST", { service: "configService", action: "getBootProject", params: {} })
      .then((res) => {
        const data = res?.data ?? res;
        setBootProject(String(data?.project ?? "").trim());
      })
      .catch(() => setBootProject(""));
  }, []);
  /** 보고서 첨부 폴더 키: file_data/a0020000/{rdid} (rdid 없으면 ogc_fid) */
  const reportFileKey = useMemo((): string | number | null => {
    const rdid = String(pickRoadLedgerField(row, "rdid") ?? "").trim();
    return rdid || pickRoadLedgerOgcFid(row);
  }, [row]);

  const reportFileQuery = useServiceFileData({
    serEng: SER_FILE_ENG.roadLedger,
    enabled: reportFileKey != null,
    layerSegment: ROAD_LEDGER_SUMMARY_LAYER_ID,
    keyValue: reportFileKey,
    includeMeta: true,
  });

  const reportPdfItems = useMemo((): ServiceFilePdfPreviewItem[] => {
    if (reportFileKey == null) return [];
    return reportFileQuery.files
      .filter((f) => isPdfServiceFileName(f.name))
      .map((f) => ({
        url: serviceFileDataDownloadUrl(
          SER_FILE_ENG.roadLedger,
          ROAD_LEDGER_SUMMARY_LAYER_ID,
          reportFileKey,
          f.name
        ),
        fileName: f.name,
      }));
  }, [reportFileQuery.files, reportFileKey]);

  const videoItems = useMemo((): RoadLedgerVideoItem[] => {
    if (reportFileKey == null) return [];
    return reportFileQuery.files
      .filter((f) => ROAD_LEDGER_VIDEO_EXT_RE.test(f.name))
      .map((f) => ({
        url: serviceFileDataDownloadUrl(
          SER_FILE_ENG.roadLedger,
          ROAD_LEDGER_SUMMARY_LAYER_ID,
          reportFileKey,
          f.name
        ),
        fileName: f.name,
        modified: f.modified,
      }))
      .sort((a, b) => a.fileName.localeCompare(b.fileName, "ko"));
  }, [reportFileQuery.files, reportFileKey]);

  const reportPdfAvailable = reportPdfItems.length > 0;
  const reportButtonDisabled =
    reportFileKey == null || reportFileQuery.loading || !reportPdfAvailable || reportPdfLoading;

  // 데이터 이력관리에 조회 저장을 위해 추가
  useEffect(() => {
    const rdid = String(pickRoadLedgerField(row, "rdid") ?? "").trim();
    const ogcFid = String(
      pickRoadLedgerField(row, "ogc_fid") ??
        pickRoadLedgerField(row, "roadLedgerOgcFid") ??
        ""
    ).trim();
    const keyValue = rdid || ogcFid;
    if (!keyValue) return;
    recordDataViewLog({
      tableName: "a0020000",
      keyField: rdid ? "rdid" : "ogc_fid",
      keyValue,
      serviceName: "도로대장",
    });
  }, [row]);

  const getEffectiveDocLayers = useCallback(
    (key: RoadLedgerDocButtonKey) => {
      const raw = ROAD_LEDGER_DOC_LAYERS[key];
      if (existingDocLayerIds == null) return raw;
      return raw.filter((id) => existingDocLayerIds.has(id.toLowerCase()));
    },
    [existingDocLayerIds]
  );

  const openReportPdfViewer = useCallback(async () => {
    if (reportPdfBusyRef.current || reportButtonDisabled) return;
    if (reportFileKey == null || reportPdfItems.length === 0) return;
    reportPdfBusyRef.current = true;
    setReportPdfLoading(true);
    try {
      setReportPdfPreview({ items: reportPdfItems, initialIndex: 0 });
    } finally {
      reportPdfBusyRef.current = false;
      setReportPdfLoading(false);
    }
  }, [reportFileKey, reportPdfItems, reportButtonDisabled]);

  const handleDocButtonClick = useCallback(
    (key: RoadLedgerDocButtonKey) => {
      if (key === "보고서") {
        void openReportPdfViewer();
        return;
      }
      if (key === "도로영상") {
        if (videoItems.length > 0) setVideoViewerOpen((open) => !open);
        return;
      }
      const layers = getEffectiveDocLayers(key);
      if (layers.length === 0) {
        window.alert("해당 항목에 연결된 공간정보 레이어가 아직 없습니다. (준비 중)");
        return;
      }
      if (!setVisibleLayerNames) return;
      setVisibleLayerNames((prev) => toggleRoadLedgerDocLayers(prev, layers));
    },
    [getEffectiveDocLayers, setVisibleLayerNames, openReportPdfViewer, videoItems.length]
  );

  useEffect(() => {
    let cancelled = false;
    call("", "POST", {
      service: "roadLedgerService",
      action: "getRoadLedgerExistingDefineLayerIds",
      params: {},
    })
      .then((res) => {
        if (cancelled) return;
        const data = res?.data ?? res;
        const ids = data?.ids;
        setExistingDocLayerIds(
          new Set(
            Array.isArray(ids) ? ids.map((x: string) => String(x).trim().toLowerCase()).filter(Boolean) : []
          )
        );
      })
      .catch(() => {
        if (cancelled) return;
        setExistingDocLayerIds(null);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!setVisibleLayerNames || existingDocLayerIds == null) return;
    const allConfigured = new Set(getAllRoadLedgerDocLayerIds());
    setVisibleLayerNames((prev) => {
      const next = new Set(prev);
      let changed = false;
      for (const name of prev) {
        const ln = name.toLowerCase();
        if (allConfigured.has(ln) && !existingDocLayerIds.has(ln)) {
          next.delete(name);
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [existingDocLayerIds, setVisibleLayerNames]);

  const roadName = str(pickRoadLedgerField(row, "road_name"));
  const rdid = str(pickRoadLedgerField(row, "rdid"));
  const hasRdidForFacility = rdid.length >= ROAD_LEDGER_RDID_MIN_LEN_FOR_FACILITY_JOIN;

  const titleParen = formatRoadLedgerDetailTitleParen(
    pickRoadLedgerField(row, "road_rank"),
    pickRoadLedgerField(row, "road_no"),
    pickRoadLedgerField(row, "sect"),
    bootProject
  );

  useEffect(() => {
    if (!hasRdidForFacility) {
      setFacilityDataCounts(null);
      setFacilityCountsLoading(false);
      return;
    }
    let cancelled = false;
    setFacilityCountsLoading(true);
    call("", "POST", {
      service: "roadLedgerService",
      action: "getRoadLedgerFacilityGroupDataCounts",
      params: { rdid },
    })
      .then((res) => {
        if (cancelled) return;
        const data = res?.data ?? res;
        const counts = data?.counts as Partial<Record<RoadLedgerDocButtonKey, number>> | undefined;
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
  }, [hasRdidForFacility, rdid]);

  useEffect(() => {
    let cancelled = false;
    void fetchRoadLedgerDefineFieldLabels(ROAD_LEDGER_SUMMARY_LAYER_ID).then((labels) => {
      if (!cancelled) setDetailFieldLabels(labels);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const otherEntries = Object.entries(row)
    .filter(([k]) => {
      const lk = k.toLowerCase();
      return lk !== "geom" && lk !== "geometry" && lk !== "the_geom" && lk !== "wkb_geometry" && lk !== "shape";
    })
    .filter(([k]) => !PRIMARY_ATTR_KEYS.has(k.toLowerCase()))
    .map(([key, val]) => ({
      fieldKey: key,
      label: resolveRoadLedgerFieldLabel(detailFieldLabels, key),
      value: cellText(key, val),
    }))
    .sort((a, b) => a.label.localeCompare(b.label, "ko"));

  return (
    <>
    <div className="flex h-full min-h-0 w-full min-w-0 flex-col bg-background">
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-border px-4 py-2.5">
        <div className="min-w-0 flex-1">
          <p className="break-words text-sm font-semibold leading-snug text-[#1a1a1a] dark:text-foreground">
            {roadName || "—"}
            {titleParen ? (
              <span className="font-medium text-[#8a8a8a]"> {titleParen}</span>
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
            <RoadLedgerDocActionGrid
              items={DOC_ACTION_BUTTONS_PRIMARY}
              gridClassName="grid-cols-5"
              visibleLayerNames={visibleLayerNames}
              setVisibleLayerNames={setVisibleLayerNames}
              onDocClick={handleDocButtonClick}
              getLayersForKey={getEffectiveDocLayers}
              facilityDataCounts={facilityDataCounts}
              facilityCountsLoading={facilityCountsLoading}
              hasRdidForFacility={hasRdidForFacility}
              reportPdfLoading={reportPdfLoading}
              reportPdfActive={reportPdfPreview != null}
              reportFileListLoading={reportFileQuery.loading}
              reportPdfAvailable={reportPdfAvailable}
              videoAvailable={videoItems.length > 0}
              videoActive={videoViewerOpen}
            />
            <RoadLedgerDocActionGrid
              items={DOC_ACTION_BUTTONS_REST}
              gridClassName="grid-cols-4"
              visibleLayerNames={visibleLayerNames}
              setVisibleLayerNames={setVisibleLayerNames}
              onDocClick={handleDocButtonClick}
              getLayersForKey={getEffectiveDocLayers}
              facilityDataCounts={facilityDataCounts}
              facilityCountsLoading={facilityCountsLoading}
              hasRdidForFacility={hasRdidForFacility}
              reportPdfLoading={reportPdfLoading}
              reportPdfActive={reportPdfPreview != null}
              reportFileListLoading={reportFileQuery.loading}
              reportPdfAvailable={reportPdfAvailable}
              videoAvailable={videoItems.length > 0}
              videoActive={videoViewerOpen}
            />
          </div>
        </div>

        <div className="relative flex min-h-0 flex-1 flex-col">
        <MapSideDetailScroll className="flex min-h-0 flex-1 flex-col overflow-auto border-border p-3 pt-0">
          <div className="mt-3 border-t border-border">
            <div className="flex items-center justify-between gap-2 mt-1">
              <button
                type="button"
                className="flex min-w-0 flex-1 items-center gap-1.5 py-1.5 text-left transition-colors hover:bg-muted/50"
                onClick={() => setAttrOpen(!attrOpen)}
              >
                {attrOpen ? (
                  <ChevronDown className="h-3.5 w-3.5 shrink-0 text-[#1a1a1a] dark:text-foreground" />
                ) : (
                  <ChevronRight className="h-3.5 w-3.5 shrink-0 text-[#1a1a1a] dark:text-foreground" />
                )}
                <span className="text-[12px] font-semibold text-[#1a1a1a] dark:text-foreground">
                  속성정보
                </span>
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
                  {PRIMARY_TABLE_ROWS.map(({ field, label }, idx) => {
                    const raw = pickRoadLedgerField(row, field);
                    const display = primaryCellDisplay(field, raw, bootProject);
                    return (
                      <div
                        key={field}
                        className={`flex ${idx !== PRIMARY_TABLE_ROWS.length - 1 ? "border-b border-border" : ""}`}
                      >
                        <div className="w-[130px] shrink-0 bg-slate-100 px-2.5 py-1.5 text-[11px] font-medium text-slate-500 dark:bg-muted dark:text-muted-foreground">
                          {label}
                        </div>
                        <div className="min-w-0 flex-1 break-all px-2.5 py-1.5 text-[11px] text-[#1a1a1a] dark:text-foreground">
                          {display}
                        </div>
                      </div>
                    );
                  })}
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
                <DialogTitle className="text-base font-semibold text-foreground">상세정보</DialogTitle>
              </DialogHeader>
              <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-3">
                <DetailInfoTable entries={otherEntries} />
              </div>
            </DialogContent>
          </Dialog>

          <RoadLedgerFacilityListSection
            row={row}
            visibleLayerNames={visibleLayerNames}
            getLayersForGroup={getEffectiveDocLayers}
            overlayHost={drawingOverlayHost}
          />
        </MapSideDetailScroll>
        <div ref={setDrawingOverlayHost} className="absolute inset-0 z-10 empty:hidden" />
        </div>
      </div>
    </div>
    {reportPdfPreview != null && (
      <ServiceFilePdfPreview
        items={reportPdfPreview.items}
        initialIndex={reportPdfPreview.initialIndex}
        onClose={() => setReportPdfPreview(null)}
      />
    )}
    {videoViewerOpen && videoItems.length > 0 && reportFileKey != null && (
      <RoadLedgerVideoSync
        items={videoItems}
        roadKey={reportFileKey}
        roadName={[roadName, titleParen].filter(Boolean).join(" ")}
        onClose={() => setVideoViewerOpen(false)}
      />
    )}
    </>
  );
}
