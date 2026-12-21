"use client";

import { useCallback, useEffect, useState } from "react";
import { call } from "@/lib/api";
import { useMapContext } from "../../../_mapComponents/MapContext";
import type { PanelBoxListItem } from "../panelBox/panelBoxTypes";
import { usePanelBoxMapHighlight } from "../panelBox/usePanelBoxMapHighlight";
import type { StreetLightListItem } from "../streetLight/streetLightTypes";
import { useStreetLightMapHighlight } from "../streetLight/useStreetLightMapHighlight";
import type { RoadLightingTab } from "./RoadLightingListPanel";

type Props = {
  tab: RoadLightingTab;
  streetSelectedKey: string | null;
  panelSelectedKey: string | null;
  onOpenStreetLight?: (key: string | null) => void;
  onOpenPanelBox?: (key: string | null) => void;
};

/**
 * 가로등·분전함 탭에서 상대 쪽 점 레이어도 함께 켠다.
 * 목록 페이지와 무관하게 listPoints로 전체(필터 기준) 점을 올린다.
 */
export function RoadLightingCompanionMapLayers({
  tab,
  streetSelectedKey,
  panelSelectedKey,
  onOpenStreetLight,
  onOpenPanelBox,
}: Props) {
  const mapContext = useMapContext();
  const map = mapContext?.mapInstanceRef?.current ?? null;

  const [panelItems, setPanelItems] = useState<PanelBoxListItem[]>([]);
  const [streetItems, setStreetItems] = useState<StreetLightListItem[]>([]);

  const showPanelCompanion = tab === "street";
  const showStreetCompanion = tab === "panel";

  useEffect(() => {
    if (!showPanelCompanion) {
      setPanelItems([]);
      return;
    }
    let cancelled = false;
    void call("", "POST", {
      service: "panelBoxService",
      action: "listPoints",
      params: { keyword: "" },
    })
      .then((res) => {
        if (cancelled) return;
        const data = res?.data ?? res;
        setPanelItems(
          Array.isArray(data?.items) ? (data.items as PanelBoxListItem[]) : []
        );
      })
      .catch(() => {
        if (!cancelled) setPanelItems([]);
      });
    return () => {
      cancelled = true;
    };
  }, [showPanelCompanion]);

  useEffect(() => {
    if (!showStreetCompanion) {
      setStreetItems([]);
      return;
    }
    let cancelled = false;
    void call("", "POST", {
      service: "streetLightService",
      action: "listPoints",
      params: { keyword: "", source: "supply" },
    })
      .then((res) => {
        if (cancelled) return;
        const data = res?.data ?? res;
        setStreetItems(
          Array.isArray(data?.items) ? (data.items as StreetLightListItem[]) : []
        );
      })
      .catch(() => {
        if (!cancelled) setStreetItems([]);
      });
    return () => {
      cancelled = true;
    };
  }, [showStreetCompanion]);

  const openPanel = useCallback(
    (key: string) => {
      onOpenPanelBox?.(key);
    },
    [onOpenPanelBox]
  );

  const openStreet = useCallback(
    (key: string) => {
      onOpenStreetLight?.(key);
    },
    [onOpenStreetLight]
  );

  usePanelBoxMapHighlight(
    showPanelCompanion ? map : null,
    showPanelCompanion ? panelItems : [],
    showPanelCompanion ? panelSelectedKey : null,
    {
      onMapHits: ({ hits }) => {
        if (hits[0]) openPanel(hits[0].key);
      },
    }
  );

  useStreetLightMapHighlight(
    showStreetCompanion ? map : null,
    showStreetCompanion ? streetItems : [],
    showStreetCompanion ? streetSelectedKey : null,
    {
      onMapHits: ({ hits }) => {
        if (hits[0]) openStreet(hits[0].key);
      },
    }
  );

  return null;
}
