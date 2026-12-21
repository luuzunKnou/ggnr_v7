"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import type { BikeRoadRoute } from "./bikeRoadMock";
import { useBikeRoadMapOverlay } from "./useBikeRoadMapOverlay";

type PickItem = { routeId: string; label: string };

type PickState = {
  left: number;
  top: number;
  items: PickItem[];
};

/** map-layout — 노선 오버레이. 지도에서 노선을 누르면 상세를 연다. */
export function BikeRoadMapOverlay({
  open,
  selectedId,
  routes,
  onSelectRoute,
}: {
  open: boolean;
  selectedId: string | null;
  routes?: BikeRoadRoute[];
  onSelectRoute?: (routeId: string) => void;
}) {
  const [pick, setPick] = useState<PickState | null>(null);

  useBikeRoadMapOverlay({
    open,
    selectedId,
    routes,
    onSelectRoute,
    onPickRoutes: setPick,
  });

  useEffect(() => {
    if (!open) setPick(null);
  }, [open]);

  useEffect(() => {
    if (!pick) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setPick(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [pick]);

  if (!pick || typeof document === "undefined") return null;

  return createPortal(
    <div
      className="fixed z-[10060] min-w-[10rem] overflow-hidden rounded-md border border-border bg-background py-1 shadow-md"
      style={{ left: pick.left + 8, top: pick.top + 8 }}
      role="listbox"
      aria-label="레이어 선택"
    >
      <div className="px-2 py-1 text-[11px] font-semibold text-muted-foreground">레이어 선택</div>
      {pick.items.map((item) => (
        <button
          key={item.routeId}
          type="button"
          role="option"
          className="block w-full px-2 py-1 text-left text-[11px] text-foreground hover:bg-muted"
          onClick={() => {
            onSelectRoute?.(item.routeId);
            setPick(null);
          }}
        >
          {item.label}
        </button>
      ))}
    </div>,
    document.body
  );
}
