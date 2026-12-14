"use client";

import { useEffect, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import { cn } from "@/lib/utils";
import { BIKE_ROAD_PATH_STYLE_LEGEND } from "./bikeRoadMock";

/** 자전거도로 업무 — 지도 왼쪽 아래 범례. 인구변화 범례와 같은 카드 형태 */
export function BikeRoadMapLegend({
  open,
  mapPaddingLeft = 0,
  className,
  style,
}: {
  open: boolean;
  mapPaddingLeft?: number;
  className?: string;
  style?: CSSProperties;
}) {
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  if (!open || !mounted) return null;

  return createPortal(
    <div
      className={cn("pointer-events-none fixed bottom-3.5 z-[31]", className)}
      style={{ left: mapPaddingLeft + 16, ...style }}
      aria-label="자전거도로 범례"
    >
      <div className="pointer-events-auto max-h-[42vh] w-max overflow-y-auto whitespace-nowrap rounded-md border border-border bg-background/95 px-2.5 py-2 shadow-md backdrop-blur-sm">
        <div className="mb-1.5 text-[11px] font-semibold text-foreground">범례</div>
        <ul className="space-y-1">
          {BIKE_ROAD_PATH_STYLE_LEGEND.map((item) => (
            <li
              key={item.key}
              className="flex items-center gap-2 text-[11px] text-foreground/80"
            >
              <span
                className="inline-block h-[3px] w-4 shrink-0 rounded-[1px]"
                style={{ backgroundColor: item.color }}
              />
              <span>{item.label}</span>
            </li>
          ))}
        </ul>
      </div>
    </div>,
    document.body
  );
}
