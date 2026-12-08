"use client";

import { useCallback, useEffect, useId, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { MAP_UI_Z_CLASS } from "@/lib/mapUiZIndex";
import { cn } from "@/lib/utils";
import { BikeRoadDetailPanel } from "./BikeRoadDetailPanel";
import { isNewBikeRoadRouteId, type BikeRoadRoute } from "./bikeRoadMock";

/** 상세 모달 기본 너비 — 예전 상세 패널과 동일 */
const DETAIL_SHEET_WIDTH = 980;
/** 왼쪽에 남겨 목록이 비치게 할 최소 폭 */
const LIST_PEEK_MIN = 260;

type Props = {
  route: BikeRoadRoute;
  /** 정비내역 패널 왼쪽 */
  overlayLeftPx: number;
  /** 정비내역 패널 너비 — 이 영역 안 오른쪽에 맞춰 모달이 겹침 */
  overlayWidthPx: number;
  onClose: () => void;
  onSave: (next: BikeRoadRoute) => void;
  onDelete: (id: string) => void;
};

/**
 * 정비내역 목록 위·오른쪽에 맞춰 겹치는 상세 모달.
 * 조회만 열린 때는 왼쪽 목록을 누르면 닫히고, 수정·추가 중·지도 클릭은 유지.
 */
export function BikeRoadDetailOverlay({
  route,
  overlayLeftPx,
  overlayWidthPx,
  onClose,
  onSave,
  onDelete,
}: Props) {
  const titleId = useId();
  const isNew = isNewBikeRoadRouteId(route.id);
  const [editing, setEditing] = useState(isNew);
  const dismissOnListClick = !editing && !isNew;

  useEffect(() => {
    setEditing(isNewBikeRoadRouteId(route.id));
  }, [route.id]);

  const handleEditingChange = useCallback((next: boolean) => {
    setEditing(next);
  }, []);

  const sheet = useMemo(() => {
    const peek = Math.min(
      LIST_PEEK_MIN,
      Math.max(48, overlayWidthPx - DETAIL_SHEET_WIDTH)
    );
    const width = Math.max(640, Math.min(DETAIL_SHEET_WIDTH, overlayWidthPx - peek));
    const left = overlayLeftPx + (overlayWidthPx - width);
    return { left, width, peekWidth: left - overlayLeftPx };
  }, [overlayLeftPx, overlayWidthPx]);

  useEffect(() => {
    if (!dismissOnListClick) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [dismissOnListClick, onClose]);

  if (typeof document === "undefined" || overlayWidthPx <= 0) return null;

  return createPortal(
    <>
      {dismissOnListClick && sheet.peekWidth > 0 ? (
        <div
          className={cn(
            "pointer-events-auto fixed top-0",
            MAP_UI_Z_CLASS.detailFloating
          )}
          style={{
            left: overlayLeftPx,
            width: sheet.peekWidth,
            height: "100dvh",
          }}
          aria-hidden
          onClick={onClose}
        />
      ) : null}
      <div
        className={cn(
          "pointer-events-auto fixed top-0 box-border flex min-h-0 flex-col overflow-hidden border border-border bg-background",
          "rounded-sm shadow-[-8px_0_16px_rgba(0,0,0,0.22)]",
          MAP_UI_Z_CLASS.detailFloating
        )}
        style={{
          left: sheet.left,
          width: sheet.width,
          height: "100dvh",
          maxHeight: "100dvh",
        }}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
      >
        <span id={titleId} className="sr-only">
          {route.title}
        </span>
        <BikeRoadDetailPanel
          route={route}
          onClose={onClose}
          onSave={onSave}
          onDelete={onDelete}
          onEditingChange={handleEditingChange}
        />
      </div>
    </>,
    document.body
  );
}
