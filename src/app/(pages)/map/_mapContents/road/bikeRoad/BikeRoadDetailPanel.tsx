"use client";

import { useEffect, useMemo, useRef, useState, useCallback } from "react";
import {
  Download,
  FileText,
  Plus,
  Trash2,
  X,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { MapSideDetailScroll } from "../../../_mapComponents/MapSideDetailScroll";
import {
  ServiceFileImagePreview,
  type ServiceFilePreviewItem,
} from "../../../_mapComponents/standard/ServiceFileImagePreview";
import { BikeRoadAttrTable, type BikeRoadAttrDraft } from "./BikeRoadAttrTable";
import { BikeRoadLocationMap } from "./BikeRoadLocationMap";
import { captureBikeRoadLocationMap } from "./bikeRoadLocationCapture";
import { BikeRoadSegmentDrawModal } from "./BikeRoadSegmentDrawModal";
import { BikeRoadSegmentListSection } from "./BikeRoadSegmentListSection";
import { exportBikeRoadStatusExcel } from "./exportBikeRoadStatusExcel";
import { titleFromDirection } from "./bikeRoadDirection";
import { fromLonLat } from "ol/proj";
import { call } from "@/lib/api";
import { getAddressFromCoord } from "../../../_mapComponents/addressSearch/vworldAddressSearch";
import { useMapContext } from "../../../_mapComponents/MapContext";
import { FALLBACK_BACKGROUND_MAP_ID } from "../../../_mapComponents/mapControlPanel/backgroundMapSelector";
import {
  bikeRoadPointAddressLabel,
  bikeRoadShortAddress,
  isBikeRoadPlaceholderName,
  mergeRouteLineCoords,
  routeEndsFromSegments,
} from "./bikeRoadSegmentGeom";
import { sumBikeRoadLengthKm } from "./bikeRoadOverlapDisplay";
import { warmBikeRoadNetByBbox } from "./loadBikeRoadNet";
import {
  bikeRoadSerialPrefix,
  isNewBikeRoadRouteId,
  normalizeBikeRoadKind,
  pathStyleFromKind,
  renumberBikeRoadSegments,
  type BikeRoadAttachment,
  type BikeRoadRoute,
  type BikeRoadSegment,
} from "./bikeRoadMock";
import type { DrawSnapAnchor } from "./useBikeRoadSegmentDraw";

function isBikeRoadImageAttachment(att: BikeRoadAttachment): boolean {
  if (!att.url) return false;
  return (
    /\.(png|jpe?g|webp|gif)$/i.test(att.name) ||
    /\.(png|jpe?g|webp|gif)$/i.test(att.url) ||
    att.url.startsWith("blob:") ||
    att.url.includes("/api/service-files/download")
  );
}

/** «기점»«종점» 자리표시면 좌표로 점(지번) 주소 다시 채움 */
async function fillPlaceholderEndNames(
  seg: BikeRoadSegment,
  apiKey?: string
): Promise<BikeRoadSegment> {
  const needS = isBikeRoadPlaceholderName(seg.startName);
  const needE = isBikeRoadPlaceholderName(seg.endName);
  if (!needS && !needE) return seg;
  const coords = seg.centerLineCoords ?? seg.lineCoords;
  if (!coords || coords.length < 2) return seg;
  const s = coords[0]!;
  const e = coords[coords.length - 1]!;
  const opts = apiKey ? { apiKey } : undefined;
  try {
    const [sa, ea] = await Promise.all([
      needS ? getAddressFromCoord(s[0], s[1], opts) : Promise.resolve(null),
      needE ? getAddressFromCoord(e[0], e[1], opts) : Promise.resolve(null),
    ]);
    return {
      ...seg,
      startName: needS
        ? bikeRoadPointAddressLabel(sa) || bikeRoadShortAddress(seg.startName)
        : bikeRoadShortAddress(seg.startName),
      endName: needE
        ? bikeRoadPointAddressLabel(ea) || bikeRoadShortAddress(seg.endName)
        : bikeRoadShortAddress(seg.endName),
    };
  } catch {
    return seg;
  }
}

type Props = {
  route: BikeRoadRoute;
  onClose: () => void;
  onSave: (next: BikeRoadRoute) => void;
  onDelete: (id: string) => void;
  /** 수정·추가 중 여부 — 목록 클릭으로 닫기 여부 판단용 */
  onEditingChange?: (editing: boolean) => void;
};

const actionBtn = "standard-detail-action-btn inline-flex h-7 items-center gap-1";
const actionBtnPrimary =
  "inline-flex h-7 items-center gap-1 rounded border border-primary bg-primary px-2 text-[11px] font-medium text-white hover:bg-primary/90 disabled:opacity-50";
const actionBtnDanger = "standard-detail-action-btn-danger inline-flex h-7 items-center gap-1";

function routeToDraft(route: BikeRoadRoute): BikeRoadAttrDraft {
  return {
    title: route.title,
    kind: normalizeBikeRoadKind(route.kind),
    totalLength: route.totalLength ?? "",
    direction: route.direction,
    startPoint: route.startPoint,
    endPoint: route.endPoint,
    bridges: route.bridges,
    subway: route.subway,
    remark: route.remark,
  };
}

function AttachmentThumb({
  att,
  onPreview,
  onRemove,
}: {
  att: BikeRoadAttachment;
  onPreview?: () => void;
  onRemove?: (id: string) => void;
}) {
  const lower = att.name.toLowerCase();
  const isImage = isBikeRoadImageAttachment(att);
  const isPdf = lower.endsWith(".pdf");
  const isExcel = /\.(xlsx?|csv)$/i.test(lower);
  return (
    <div className="group relative min-w-0">
      <button
        type="button"
        onClick={onPreview}
        disabled={!onPreview}
        className={cn(
          "relative flex aspect-square w-full flex-col items-center justify-center gap-1 overflow-hidden rounded border border-border bg-muted/50 text-muted-foreground",
          onPreview ? "cursor-zoom-in" : "cursor-default"
        )}
        title={onPreview ? `${att.name} 미리보기` : att.name}
      >
        {isImage && att.url ? (
          // eslint-disable-next-line @next/next/no-img-element -- 프로토타입 현장사진 미리보기
          <img src={att.url} alt={att.name} className="h-full w-full object-cover" />
        ) : (
          <>
            <FileText className="h-5 w-5" />
            <span className="text-[10px] font-semibold">
              {isPdf ? "PDF" : isExcel ? "엑셀" : "파일"}
            </span>
          </>
        )}
      </button>
      {onRemove ? (
        <div className="pointer-events-none absolute inset-x-0 top-0 flex justify-end p-0.5 opacity-0 transition-opacity group-hover:opacity-100">
          <button
            type="button"
            className="pointer-events-auto inline-flex h-6 w-6 items-center justify-center rounded-md bg-background text-destructive shadow-md ring-1 ring-border/80 hover:bg-destructive/10"
            title="현장사진 삭제"
            aria-label="현장사진 삭제"
            onClick={(e) => {
              e.stopPropagation();
              onRemove(att.id);
            }}
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </div>
      ) : null}
      <p className="mt-0.5 truncate text-[10px] text-muted-foreground" title={att.name}>
        {att.name}
      </p>
    </div>
  );
}

export function BikeRoadDetailPanel({
  route,
  onClose,
  onSave,
  onDelete,
  onEditingChange,
}: Props) {
  const isNew = isNewBikeRoadRouteId(route.id);
  const mapContext = useMapContext();
  const routeRef = useRef(route);
  routeRef.current = route;
  const draftSegmentsRef = useRef<BikeRoadSegment[]>([]);

  const [attrEditing, setAttrEditing] = useState(isNew);
  const [draft, setDraft] = useState<BikeRoadAttrDraft>(() => routeToDraft(route));
  const [draftSegments, setDraftSegments] = useState<BikeRoadSegment[]>(() =>
    route.segments.map((s) => ({ ...s }))
  );
  const [drawModalOpen, setDrawModalOpen] = useState(false);

  useEffect(() => {
    onEditingChange?.(isNew || attrEditing);
  }, [isNew, attrEditing, onEditingChange]);

  /** 상세 열리면 현재 지도 범위 도로망 미리 받아 두기 — 구간 추가 창이 바로 뜨게 */
  useEffect(() => {
    const map = mapContext?.mapInstanceRef?.current;
    if (!map || !mapContext?.mapReady) return;
    const size = map.getSize();
    if (!size) return;
    const extent = map.getView().calculateExtent(size) as [
      number,
      number,
      number,
      number,
    ];
    const resolution = map.getView().getResolution() ?? undefined;
    void warmBikeRoadNetByBbox(extent, { resolution });
  }, [mapContext, mapContext?.mapReady, route.id]);

  const openDrawModal = () => {
    const map = mapContext?.mapInstanceRef?.current;
    if (map) {
      const size = map.getSize();
      if (size) {
        const extent = map.getView().calculateExtent(size) as [
          number,
          number,
          number,
          number,
        ];
        const resolution = map.getView().getResolution() ?? undefined;
        void warmBikeRoadNetByBbox(extent, { resolution });
      }
    }
    setDrawModalOpen(true);
    const snapshot = draftSegments;
    const apiKey = mapContext?.vworldApiKey?.trim() || undefined;
    void (async () => {
      const filled = await Promise.all(
        snapshot.map((s) => fillPlaceholderEndNames(s, apiKey))
      );
      const changed = filled.some(
        (s, i) =>
          s.startName !== snapshot[i]!.startName ||
          s.endName !== snapshot[i]!.endName
      );
      if (!changed) return;
      setDraftSegments(filled);
      const sum = sumBikeRoadLengthKm(filled);
      setDraft((d) => ({
        ...d,
        totalLength: sum || d.totalLength,
      }));
    })();
  };
  const [filePreview, setFilePreview] = useState<{
    items: ServiceFilePreviewItem[];
    index: number;
  } | null>(null);
  const [locationCapturing, setLocationCapturing] = useState(false);
  const attachInputRef = useRef<HTMLInputElement>(null);

  const displaySegments = attrEditing ? draftSegments : route.segments;
  const attrValues = attrEditing ? draft : routeToDraft(route);
  const drawPrefix = bikeRoadSerialPrefix(draftSegments);
  const drawNextIndex = draftSegments.length + 1;
  draftSegmentsRef.current = draftSegments;

  /** 위치도 표시용 — 저장된 이미지만 보여 줌(저장·등록 시에만 갱신) */
  const locationRoute = useMemo(
    () => ({
      ...route,
      segments: draftSegments.length > 0 ? draftSegments : route.segments,
    }),
    [route, draftSegments]
  );

  const snapAnchors = useMemo((): DrawSnapAnchor[] => {
    const out: DrawSnapAnchor[] = [];
    for (const s of draftSegments) {
      const coords = s.centerLineCoords ?? s.lineCoords;
      if (!coords || coords.length < 2) continue;
      const a = fromLonLat(coords[0]!);
      const b = fromLonLat(coords[coords.length - 1]!);
      out.push({
        point3857: [a[0]!, a[1]!],
        name: s.startName,
      });
      out.push({
        point3857: [b[0]!, b[1]!],
        name: s.endName,
      });
    }
    return out;
  }, [draftSegments]);

  const handleDrawCommit = (result: {
    segments: BikeRoadSegment[];
  }) => {
    setDraftSegments((list) => {
      // 신규 빈 행(선 없음)은 그린 구간으로 교체
      const kept = list.filter(
        (s) =>
          (s.centerLineCoords?.length ?? 0) >= 2 ||
          (s.lineCoords?.length ?? 0) >= 2
      );
      const next = [...kept, ...result.segments];
      const merged = mergeRouteLineCoords(next);
      const ends = routeEndsFromSegments(next);
      const sum = sumBikeRoadLengthKm(next);
      const nextDirection = ends.direction || route.direction;
      const nextTitle = ends.direction
        ? titleFromDirection(ends.direction) || route.title
        : route.title;
      setDraft((d) => ({
        ...d,
        startPoint: ends.startPoint || d.startPoint,
        endPoint: ends.endPoint || d.endPoint,
        direction: ends.direction || d.direction,
        title: ends.direction
          ? titleFromDirection(ends.direction) || d.title
          : d.title,
        totalLength: sum || d.totalLength,
      }));
      const payload = {
        ...route,
        segments: next,
        lineCoords: merged.length >= 2 ? merged : route.lineCoords,
        startPoint: ends.startPoint || route.startPoint,
        endPoint: ends.endPoint || route.endPoint,
        startLabel: ends.startPoint || route.startLabel,
        endLabel: ends.endPoint || route.endLabel,
        direction: nextDirection,
        title: nextTitle,
        totalLength: sum || route.totalLength,
      };
      queueMicrotask(() => {
        onSave(payload);
      });
      return next;
    });
    setDrawModalOpen(false);
  };

  /**
   * 수정 중 총연장만 구간 합으로 맞춘다.
   * 시점·종점·진행방향은 샘플(노선) 값을 유지하고,
   * 구간 추가·삭제·기점/종점 직접 수정·그리기 확정 시에만 그때 갱신한다.
   */
  useEffect(() => {
    if (!attrEditing) return;
    const sum = sumBikeRoadLengthKm(draftSegments);
    setDraft((d) => {
      const nextTotal = sum || d.totalLength;
      if (d.totalLength === nextTotal) return d;
      return { ...d, totalLength: nextTotal };
    });
  }, [
    attrEditing,
    draftSegments.map((s) => `${s.id}:${s.totalLength}`).join("|"),
  ]);

  const imagePreviewItems = useMemo<ServiceFilePreviewItem[]>(
    () =>
      route.attachments
        .filter(isBikeRoadImageAttachment)
        .map((a) => ({
          url: a.url!,
          fileName: a.name,
          kind: "image" as const,
        })),
    [route.attachments]
  );

  useEffect(() => {
    setFilePreview(null);
    setDraft(routeToDraft(route));
    setDraftSegments(route.segments.map((s) => ({ ...s })));
    setAttrEditing(isNewBikeRoadRouteId(route.id));
    setDrawModalOpen(false);
  }, [route.id]);

  const refillSegmentAddresses = (snapshot: BikeRoadSegment[]) => {
    const apiKey = mapContext?.vworldApiKey?.trim() || undefined;
    void (async () => {
      let key = apiKey;
      if (!key) {
        try {
          const res = await call('', 'POST', {
            service: 'configService',
            action: 'getMapConfig',
            params: {},
          });
          const data = res?.data ?? res;
          key = String(data?.VWORLD_API_KEY ?? '').trim() || undefined;
          if (key) mapContext?.setVworldApiKey?.(key);
        } catch {
          /* ignore */
        }
      }
      const filled = await Promise.all(
        snapshot.map((s) => fillPlaceholderEndNames(s, key))
      );
      const shortened = filled.map((s) => ({
        ...s,
        startName: bikeRoadShortAddress(s.startName),
        endName: bikeRoadShortAddress(s.endName),
      }));
      const changed = shortened.some(
        (s, i) =>
          s.startName !== snapshot[i]!.startName ||
          s.endName !== snapshot[i]!.endName
      );
      const sum = sumBikeRoadLengthKm(shortened);
      if (changed) setDraftSegments(shortened);
      /** 속성 시점·종점·진행방향은 노선 샘플 유지 — 구간명만 보강 */
      setDraft((d) => ({
        ...d,
        totalLength: sum || d.totalLength,
      }));
    })();
  };

  const beginEdit = () => {
    const segs = route.segments.map((s) => ({ ...s }));
    setDraft(routeToDraft(route));
    setDraftSegments(segs);
    setAttrEditing(true);
    setDrawModalOpen(false);
    refillSegmentAddresses(segs);
  };

  const cancelEdit = () => {
    if (isNew) {
      onDelete(route.id);
      return;
    }
    setDraft(routeToDraft(route));
    setDraftSegments(route.segments.map((s) => ({ ...s })));
    setAttrEditing(false);
    setDrawModalOpen(false);
  };

  const handleSave = async () => {
    if (locationCapturing) return;
    const title =
      titleFromDirection(draft.direction) ||
      draft.title.trim() ||
      [draft.startPoint.trim(), draft.endPoint.trim()].filter(Boolean).join(" ~ ") ||
      "새 구간현황";
    const kind = normalizeBikeRoadKind(draft.kind || route.kind);
    const prefix = bikeRoadSerialPrefix(draftSegments);
    const segments = renumberBikeRoadSegments(draftSegments, prefix);
    const mergedLine = mergeRouteLineCoords(segments);
    const firstSeg = segments[0];
    const lastSeg = segments[segments.length - 1];
    const next: BikeRoadRoute = {
      ...route,
      title,
      kind,
      totalLength: draft.totalLength.trim(),
      direction: draft.direction.trim(),
      bridges: draft.bridges.trim(),
      subway: draft.subway.trim(),
      remark: draft.remark.trim(),
      startPoint: draft.startPoint.trim() || firstSeg?.startName?.trim() || "",
      endPoint: draft.endPoint.trim() || lastSeg?.endName?.trim() || "",
      startLabel:
        draft.startPoint.trim() ||
        firstSeg?.startName?.trim() ||
        route.startLabel.trim(),
      endLabel:
        draft.endPoint.trim() ||
        lastSeg?.endName?.trim() ||
        route.endLabel.trim(),
      pathStyle: pathStyleFromKind(kind),
      segments,
      lineCoords: mergedLine.length >= 2 ? mergedLine : route.lineCoords,
      id: isNew ? `bike-route-${Date.now()}` : route.id,
    };

    const hasGeom =
      next.lineCoords.length >= 2 ||
      next.segments.some(
        (s) =>
          (s.centerLineCoords?.length ?? 0) >= 2 ||
          (s.lineCoords?.length ?? 0) >= 2
      );

    let locationMapUrl = route.locationMapUrl;
    if (hasGeom) {
      setLocationCapturing(true);
      try {
        const backgroundId =
          mapContext?.mapBackgroundMapIdRef?.current?.trim() ||
          FALLBACK_BACKGROUND_MAP_ID;
        const dataUrl = await captureBikeRoadLocationMap(next, backgroundId);
        if (dataUrl) {
          // 캡처본을 public/mock/bikeRoad 에 파일로 저장 (data URL 유지 X)
          const res = await call("", "POST", {
            service: "bikeRoadNetService",
            action: "saveLocationMap",
            params: {
              routeId: next.id,
              imageBase64: dataUrl,
            },
          });
          const data = (res as { data?: { url?: string }; url?: string })?.data ?? res;
          const fileUrl = String(
            (data as { url?: string })?.url ?? ""
          ).trim();
          locationMapUrl = fileUrl || dataUrl;
        }
      } catch {
        /* 캡처·파일 저장 실패해도 속성 저장은 진행 */
      } finally {
        setLocationCapturing(false);
      }
    } else {
      locationMapUrl = undefined;
    }

    onSave({ ...next, locationMapUrl });
    setDraftSegments(segments.map((s) => ({ ...s })));
    setAttrEditing(false);
    setDrawModalOpen(false);
  };

  const handleRemoveSegment = (segmentId: string) => {
    const target = draftSegments.find((s) => s.id === segmentId);
    const label = target
      ? `${target.serialNo}${target.routeName ? ` · ${target.routeName}` : ""}`
      : "구간";
    if (!window.confirm(`「${label}」을(를) 목록에서 뺄까요?`)) return;
    setDraftSegments((list) => {
      const next = list.filter((s) => s.id !== segmentId);
      const merged = mergeRouteLineCoords(next);
      const ends = routeEndsFromSegments(next);
      queueMicrotask(() => {
        onSave({
          ...route,
          segments: next,
          lineCoords: merged.length >= 2 ? merged : [],
          startPoint: ends.startPoint,
          endPoint: ends.endPoint,
          startLabel: ends.startPoint || route.startLabel,
          endLabel: ends.endPoint || route.endLabel,
          direction: ends.direction || route.direction,
          title: ends.direction
            ? titleFromDirection(ends.direction) || route.title
            : route.title,
          });
      });
      return next;
    });
  };

  const handleChangeSegment = (
    segmentId: string,
    key: Exclude<keyof BikeRoadSegment, "id">,
    value: string
  ) => {
    setDraftSegments((list) => {
      const next = list.map((s) =>
        s.id === segmentId ? { ...s, [key]: value } : s
      );
      const isFirst = list[0]?.id === segmentId;
      const isLast = list[list.length - 1]?.id === segmentId;
      /** 첫·끝 구간 기점·종점을 고치면 속성 시점·종점·진행방향도 맞춤 */
      if ((key === "startName" && isFirst) || (key === "endName" && isLast)) {
        const ends = routeEndsFromSegments(next);
        setDraft((d) => ({
          ...d,
          startPoint: ends.startPoint || d.startPoint,
          endPoint: ends.endPoint || d.endPoint,
          direction: ends.direction || d.direction,
          title: ends.direction
            ? titleFromDirection(ends.direction) || d.title
            : d.title,
        }));
      }
      // 종류 변경 → 지도 레이어·위치도 색 즉시 반영
      if (key === "pathType") {
        const merged = mergeRouteLineCoords(next);
        const ends = routeEndsFromSegments(next);
        const base = routeRef.current;
        queueMicrotask(() => {
          onSave({
            ...base,
            segments: next,
            lineCoords: merged.length >= 2 ? merged : base.lineCoords,
            startPoint: ends.startPoint || base.startPoint,
            endPoint: ends.endPoint || base.endPoint,
            startLabel: ends.startPoint || base.startLabel,
            endLabel: ends.endPoint || base.endLabel,
            direction: ends.direction || base.direction,
            title: ends.direction
              ? titleFromDirection(ends.direction) || base.title
              : base.title,
          });
        });
      }
      return next;
    });
  };

  const persistAttachments = (attachments: BikeRoadAttachment[]) => {
    if (isNew) return;
    onSave({ ...route, attachments });
  };

  const handleAddAttachments = (files: FileList | null) => {
    if (!files || files.length === 0 || isNew) return;
    const added: BikeRoadAttachment[] = Array.from(files).map((file, i) => {
      const isImg =
        /^image\//i.test(file.type) || /\.(png|jpe?g|webp|gif)$/i.test(file.name);
      return {
        id: `att-${Date.now()}-${i}-${Math.random().toString(36).slice(2, 6)}`,
        name: file.name,
        url: isImg ? URL.createObjectURL(file) : undefined,
      };
    });
    persistAttachments([...route.attachments, ...added]);
    if (attachInputRef.current) attachInputRef.current.value = "";
  };

  const handleRemoveAttachment = (id: string) => {
    const target = route.attachments.find((a) => a.id === id);
    const label = target?.name ?? "현장사진";
    if (!window.confirm(`«${label}»을(를) 삭제할까요?`)) return;
    const removed = route.attachments.find((a) => a.id === id);
    if (removed?.url?.startsWith("blob:")) {
      try {
        URL.revokeObjectURL(removed.url);
      } catch {
        /* ignore */
      }
    }
    persistAttachments(route.attachments.filter((a) => a.id !== id));
  };

  const handlePreviewLocationMap = useCallback(
    (dataUrl: string) => {
      const safe = (route.title || "자전거도로")
        .replace(/[\/:*?"<>|]/g, "_")
        .slice(0, 40);
      setFilePreview({
        items: [
          {
            url: dataUrl,
            fileName: `${safe}_위치도.png`,
            kind: "image",
          },
        ],
        index: 0,
      });
    },
    [route.title]
  );

  const handlePreviewAttachment = (att: BikeRoadAttachment) => {
    if (!isBikeRoadImageAttachment(att) || imagePreviewItems.length === 0) return;
    const index = imagePreviewItems.findIndex(
      (item) => item.url === att.url && item.fileName === att.name
    );
    setFilePreview({
      items: imagePreviewItems,
      index: index >= 0 ? index : 0,
    });
  };

  const handleDelete = () => {
    if (isNew) {
      onDelete(route.id);
      return;
    }
    if (!window.confirm(`「${route.title}」을(를) 삭제할까요?`)) return;
    onDelete(route.id);
  };

  const handleClose = () => {
    if (isNew) {
      onDelete(route.id);
      return;
    }
    if (attrEditing) {
      setDraft(routeToDraft(route));
      setDraftSegments(route.segments.map((s) => ({ ...s })));
      setAttrEditing(false);
      setDrawModalOpen(false);
    }
    onClose();
  };

  const routeLabel = attrEditing
    ? titleFromDirection(draft.direction) || draft.title || route.title
    : route.title;
  const title = (() => {
    const label = routeLabel.trim() || "새 구간현황";
    if (label.startsWith("구간별 현황")) return label;
    return `구간별 현황 · ${label.replace(/@/g, " ")}`;
  })();

  return (
    <div className="standard-panel-root relative flex h-full min-h-0 flex-col bg-muted">
      <div className="standard-panel-header h-10 min-h-10 max-h-10 shrink-0 bg-background py-0">
        <span className="standard-panel-title min-w-0 truncate" title={title}>
          {title}
        </span>
        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            className="inline-flex h-7 shrink-0 items-center gap-1 rounded border border-border bg-background px-2 text-[11px] text-foreground hover:bg-muted"
            title="현재 현황을 구간별 현황표 엑셀로 내려받기"
            onClick={() => {
              void exportBikeRoadStatusExcel({
                id: route.id,
                title: attrEditing
                  ? titleFromDirection(draft.direction) || draft.title || route.title
                  : route.title,
                kind: attrValues.kind,
                totalLength: attrValues.totalLength,
                direction: attrValues.direction,
                startPoint: attrValues.startPoint,
                endPoint: attrValues.endPoint,
                bridges: attrValues.bridges,
                remark: attrValues.remark,
                locationMapUrl: route.locationMapUrl,
                attachments: route.attachments,
                segments: displaySegments,
              });
            }}
          >
            <Download className="h-3 w-3" />
            엑셀 다운로드
          </button>
          <button
            type="button"
            onClick={handleClose}
            className="standard-panel-close"
            title="닫기"
            aria-label="닫기"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
        <div className="shrink-0 bg-background">
          <BikeRoadSegmentListSection
            segments={displaySegments}
            isEditing={attrEditing}
            drawActive={drawModalOpen}
            onAdd={openDrawModal}
            onRemove={handleRemoveSegment}
            onChange={handleChangeSegment}
          />
        </div>

        <BikeRoadSegmentDrawModal
          open={drawModalOpen}
          routePrefix={drawPrefix}
          nextIndex1={drawNextIndex}
          snapAnchors={snapAnchors}
          existingSegments={draftSegments}
          onChangeExisting={(segmentId, key, value) =>
            handleChangeSegment(segmentId, key, value)
          }
          onCommit={handleDrawCommit}
          onClose={() => setDrawModalOpen(false)}
        />

        {/* 위치도·현장사진 — 구간·속성정보 제외한 나머지 높이 */}
        <div className="relative flex min-h-[280px] flex-1 flex-col bg-background">
          <div className="grid h-full min-h-0 grid-cols-2 divide-x divide-border">
            <div className="flex min-h-0 min-w-0 flex-col">
              <div className="flex h-9 shrink-0 items-center border-b border-border px-3">
                <span className="text-xs font-semibold text-foreground/90">위치도</span>
              </div>
              <div className="min-h-0 flex-1 p-2">
                <BikeRoadLocationMap
                  route={locationRoute}
                  capturing={locationCapturing}
                  onPreview={handlePreviewLocationMap}
                />
              </div>
            </div>

            <div className="flex min-h-0 min-w-0 flex-col">
              <div className="flex h-9 shrink-0 items-center justify-between gap-2 border-b border-border px-2">
                <div className="flex min-w-0 items-stretch gap-0.5 self-stretch">
                  <span className="relative flex shrink-0 items-center px-2.5 text-[11px] font-medium text-primary">
                    현장사진 ({route.attachments.length})
                    <span className="absolute inset-x-1 bottom-0 h-0.5 rounded-full bg-primary" />
                  </span>
                </div>
                <input
                  ref={attachInputRef}
                  type="file"
                  multiple
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => handleAddAttachments(e.target.files)}
                />
                <button
                  type="button"
                  className={cn(actionBtnPrimary, "shrink-0")}
                  disabled={isNew}
                  title={isNew ? "노선 등록 후 현장사진을 추가할 수 있습니다" : "현장사진 추가"}
                  onClick={() => attachInputRef.current?.click()}
                >
                  <Plus className="h-3 w-3" />
                  사진
                </button>
              </div>

              <MapSideDetailScroll className="min-h-0 flex-1 overflow-auto px-2 py-2 text-xs">
                {route.attachments.length === 0 ? (
                  <p className="py-6 text-center text-[11px] text-muted-foreground">
                    현장사진이 없습니다.
                  </p>
                ) : (
                  <div className="grid grid-cols-3 gap-1.5">
                    {route.attachments.map((a) => (
                      <AttachmentThumb
                        key={a.id}
                        att={a}
                        onPreview={
                          isBikeRoadImageAttachment(a)
                            ? () => handlePreviewAttachment(a)
                            : undefined
                        }
                        onRemove={isNew ? undefined : handleRemoveAttachment}
                      />
                    ))}
                  </div>
                )}
              </MapSideDetailScroll>
            </div>
          </div>

          {filePreview ? (
            <ServiceFileImagePreview
              items={filePreview.items}
              initialIndex={filePreview.index}
              onClose={() => setFilePreview(null)}
            />
          ) : null}
        </div>

        <section className="shrink-0 border-t border-border bg-background">
          <div className="flex shrink-0 items-center gap-2 px-3 py-1.5">
            <span className="text-xs font-semibold text-foreground/90">속성정보</span>
            {attrEditing ? (
              <span className="min-w-0 truncate text-[11px] text-muted-foreground">
                Enter는 줄바꿈, 빨간 글씨는 #내용#처럼 앞뒤에 #을 붙입니다.
              </span>
            ) : null}
          </div>
          <div className="max-h-[28vh] overflow-y-auto px-3 pb-2.5 scrollbar-hide">
            <BikeRoadAttrTable
              editing={attrEditing}
              values={attrValues}
              onChange={(key, value) =>
                setDraft((d) => ({ ...d, [key]: value }))
              }
            />
          </div>
        </section>
      </div>

      <div className="flex h-10.25 min-h-10.25 max-h-10.25 shrink-0 items-center justify-end gap-1 border-t border-border bg-background px-3 py-0">
        {!attrEditing ? (
          <>
            <button type="button" className={actionBtn} onClick={beginEdit}>
              수정
            </button>
            <button type="button" className={actionBtnDanger} onClick={handleDelete}>
              <Trash2 className="h-3 w-3" />
              삭제
            </button>
          </>
        ) : (
          <>
            <button
              type="button"
              className={actionBtnPrimary}
              disabled={locationCapturing}
              onClick={() => void handleSave()}
            >
              {locationCapturing ? "위치도 저장 중…" : isNew ? "등록" : "저장"}
            </button>
            <button type="button" className={actionBtn} onClick={cancelEdit}>
              취소
            </button>
          </>
        )}
      </div>
    </div>
  );
}
