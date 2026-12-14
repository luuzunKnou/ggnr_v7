"use client";

import { useCallback, useState } from "react";
import { useMapContext } from "../../../_mapComponents/MapContext";
import {
  fitMapToLayerRowParcel,
  getParcelExtent3857,
} from "../../../_mapComponents/layerRowEdit/layerRowParcelUtils";
import { useLayerRowParcelHighlight } from "../../../_mapComponents/layerRowEdit/useLayerRowParcelHighlight";
import type { LayerRowParcelItem } from "../../../_mapComponents/layerRowEdit/types";
import type { UnpaidLandRow } from "./unpaidLandCompensationModel";

/**
 * 미지급용지 목록 행 → 저장된 도형으로 이동·하이라이트
 */
export function useUnpaidLandParcelLocate() {
  const mapContext = useMapContext();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [highlightItem, setHighlightItem] = useState<LayerRowParcelItem | null>(null);
  const [locating, setLocating] = useState(false);
  const [locateError, setLocateError] = useState<string | null>(null);

  useLayerRowParcelHighlight(highlightItem, "blue");

  const clearLocate = useCallback(() => {
    setSelectedId(null);
    setHighlightItem(null);
    setLocateError(null);
  }, []);

  const selectRow = useCallback((id: string) => {
    setSelectedId(id);
    setLocateError(null);
  }, []);

  const locateRow = useCallback(
    async (row: Pick<UnpaidLandRow, "id" | "addr" | "extent3857" | "geometry3857">) => {
      const map = mapContext?.mapInstanceRef?.current;
      setSelectedId(row.id);
      if (!map) {
        setLocateError("지도가 준비되지 않았습니다.");
        return;
      }

      const item: LayerRowParcelItem = {
        address: String(row.addr ?? "").trim() || row.id,
        extent3857: row.extent3857 ?? null,
        geometry3857: row.geometry3857 ?? null,
        showMapGeom: true,
      };

      if (!getParcelExtent3857(item) && !item.geometry3857) {
        setHighlightItem(null);
        setLocateError("이 행에 위치(도형)가 없습니다.");
        return;
      }

      setLocating(true);
      setLocateError(null);
      try {
        setHighlightItem(item);
        fitMapToLayerRowParcel(map, item, {
          applyMapViewPadding: mapContext?.applyMapViewPaddingRef?.current,
          enableWmsLayer: false,
        });
      } catch {
        setHighlightItem(null);
        setLocateError("지도 이동 중 오류가 발생했습니다.");
      } finally {
        setLocating(false);
      }
    },
    [mapContext?.applyMapViewPaddingRef, mapContext?.mapInstanceRef]
  );

  return {
    selectedId,
    locating,
    locateError,
    selectRow,
    locateRow,
    clearLocate,
  };
}
