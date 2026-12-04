"use client";

import { useEffect } from "react";
import { call } from "@/lib/api";
import { useMapContext } from "../../../_mapComponents/MapContext";
import { scheduleFitMapToExtent3857 } from "../../../_mapComponents/config/mapAutoNavigation";
import { MAP_AUTO_NAV_MAX_ZOOM } from "../../../_mapComponents/config/mapDefaults";
import { extent3857FromRoadNetworkGeoms } from "../roadNetwork/roadNetworkGroup";
import type { RoadNetworkRow } from "../roadNetwork/roadNetworkMock";

const FIT_PADDING = [80, 80, 80, 80] as const;
const FIT_MAX_ZOOM = Math.min(16, MAP_AUTO_NAV_MAX_ZOOM);

/**
 * 기본 합쳐보기 — 목록 패널 없이 망도 WMS 클릭 → 1건 조회 후 상세·강조.
 * 도로망도 목록이 열려 있으면 ListPanel이 pickRef를 차지하므로 등록하지 않는다.
 */
export function useRoadDefaultNetworkPick(active: boolean) {
  const mapContext = useMapContext();
  const panelOpen = mapContext?.roadNetworkPanelOpen ?? false;

  useEffect(() => {
    const pickRef = mapContext?.applyRoadNetworkMapPickRef;
    if (!pickRef) return;
    if (!active || panelOpen) return;

    pickRef.current = (pick) => {
      const rowId = String(pick?.rowId ?? "").trim();
      if (!rowId) return;

      void (async () => {
        try {
          const res = await call("", "POST", {
            service: "roadNetworkService",
            action: "getRoadNetworkRowById",
            params: { id: rowId },
          });
          const data = res?.data ?? res;
          const row = data?.row as RoadNetworkRow | null | undefined;
          if (!row || typeof row !== "object") {
            window.alert("선택한 도로망 정보를 불러오지 못했습니다.");
            return;
          }

          mapContext?.setRoadLedgerIdentifyRow?.(null);
          mapContext?.setRoadLedgerFacilityModal?.(null);
          mapContext?.setRoadNetworkRows?.((prev) => {
            if (prev.some((r) => r.id === row.id)) {
              return prev.map((r) => (r.id === row.id ? row : r));
            }
            return [...prev, row];
          });
          mapContext?.setRoadNetworkSelectedId?.(row.id);
          mapContext?.setRoadNetworkWholeRoad?.(false);
          mapContext?.setRoadNetworkOverlayRows?.([row]);

          const map = mapContext?.mapInstanceRef?.current;
          const fromPick = pick?.extent3857;
          const ext =
            fromPick && fromPick.length === 4
              ? fromPick
              : extent3857FromRoadNetworkGeoms([row.geom]);
          if (!map || !ext) return;
          scheduleFitMapToExtent3857(map, ext, {
            fitPadding: [...FIT_PADDING],
            maxZoom: FIT_MAX_ZOOM,
            applyMapViewPadding: () => mapContext?.applyMapViewPaddingRef?.current?.(),
          });
        } catch (e: unknown) {
          window.alert(
            e instanceof Error ? e.message : "도로망 정보를 불러오지 못했습니다."
          );
        }
      })();
    };

    return () => {
      if (pickRef.current) pickRef.current = null;
    };
  }, [
    active,
    panelOpen,
    mapContext,
    mapContext?.applyRoadNetworkMapPickRef,
    mapContext?.setRoadLedgerIdentifyRow,
    mapContext?.setRoadLedgerFacilityModal,
    mapContext?.setRoadNetworkRows,
    mapContext?.setRoadNetworkSelectedId,
    mapContext?.setRoadNetworkWholeRoad,
    mapContext?.setRoadNetworkOverlayRows,
    mapContext?.mapInstanceRef,
    mapContext?.applyMapViewPaddingRef,
  ]);
}
