"use client";

import { useEffect, useRef, type Dispatch, type SetStateAction } from "react";
import { useRoadNetworkSourceMode } from "../road/roadNetwork/useRoadNetworkSourceMode";
import {
  applySystemDefaultLayers,
  clearSystemDefaultLayers,
  resolveSystemDefaultLayersKind,
  type SystemDefaultLayersKind,
} from "./systemDefaultLayersConfig";

type SetVisible = Dispatch<SetStateAction<Set<string>>>;

/**
 * 시스템 진입 시 대표 레이어 묶음 버튼을 둔다. 업무 메뉴가 열려도 버튼은 남긴다.
 * 메뉴가 없을 때 처음 들어오면 묶음을 켜고, 지도 클릭 상세를 연다.
 * 도로망도 목록을 닫아 메뉴가 비어도 묶음을 다시 켜지 않는다.
 * 시스템 전환 시 allLayersOff가 같은 틱에 visible을 비우므로,
 * 즉시 적용 + macrotask에서 한 번 더 적용해 WMS 요청이 나가게 한다.
 */
export function useSystemDefaultLayers(opts: {
  systemKey: string;
  serviceMenuKey: string;
  setVisibleLayerNames?: SetVisible | null;
  setSystemDefaultLayersActive?: ((active: boolean) => void) | null;
  setSystemDefaultLayersKind?: ((kind: SystemDefaultLayersKind | null) => void) | null;
  setRoadDefaultViewActive?: ((active: boolean) => void) | null;
  layersOn?: boolean;
  setLayersOn?: ((on: boolean | ((prev: boolean) => boolean)) => void) | null;
  /** 도로망도 목록이 켜져 있으면 망도 레이어는 그 목록이 유지한다 */
  roadNetworkPanelOpen?: boolean;
}): boolean {
  const {
    systemKey,
    serviceMenuKey,
    setVisibleLayerNames,
    setSystemDefaultLayersActive,
    setSystemDefaultLayersKind,
    setRoadDefaultViewActive,
    layersOn = true,
    setLayersOn,
    roadNetworkPanelOpen = false,
  } = opts;

  const kind = resolveSystemDefaultLayersKind(systemKey);
  const menuOpen = String(serviceMenuKey ?? "").trim() !== "";
  /** 검색바 버튼은 업무 메뉴가 열려도 유지 */
  const buttonActive = kind != null;
  /** 메뉴가 없을 때만 지도 클릭으로 도로대장·도로망 상세를 연다 */
  const defaultView = buttonActive && !menuOpen;
  const sourceMode = useRoadNetworkSourceMode();
  const prevKindRef = useRef<SystemDefaultLayersKind | null>(kind);
  /** 시스템을 처음 들어올 때만 묶음을 켠다. 메뉴를 닫았다고 다시 켜지 않는다. */
  const autoOnKindRef = useRef<SystemDefaultLayersKind | null>(null);

  useEffect(() => {
    setSystemDefaultLayersActive?.(buttonActive);
    setSystemDefaultLayersKind?.(buttonActive ? kind : null);
    setRoadDefaultViewActive?.(defaultView && kind === "road");
  }, [
    buttonActive,
    defaultView,
    kind,
    setSystemDefaultLayersActive,
    setSystemDefaultLayersKind,
    setRoadDefaultViewActive,
  ]);

  useEffect(() => {
    if (!kind) {
      autoOnKindRef.current = null;
      return;
    }
    if (!defaultView) return;
    if (autoOnKindRef.current === kind) return;
    autoOnKindRef.current = kind;
    setLayersOn?.(true);
  }, [defaultView, kind, setLayersOn]);

  useEffect(() => {
    const prev = prevKindRef.current;
    prevKindRef.current = kind;
    if (!setVisibleLayerNames) return;
    if (prev && prev !== kind) {
      clearSystemDefaultLayers(prev, setVisibleLayerNames);
    }
  }, [kind, setVisibleLayerNames]);

  useEffect(() => {
    if (!buttonActive || !kind || !setVisibleLayerNames) return;

    const run = () => {
      if (!layersOn) {
        clearSystemDefaultLayers(kind, setVisibleLayerNames);
        return;
      }
      // 도로망 모드 조회 전이면 legacy로라도 먼저 켜서 요청이 나가게 함
      applySystemDefaultLayers(kind, setVisibleLayerNames, {
        roadNetworkSourceMode: sourceMode ?? "legacy",
        skipRoadNetwork: roadNetworkPanelOpen && kind === "road",
      });
    };

    run();
    /** allLayersOff(시스템 전환)가 같은 commit의 뒤쪽 effect에서 visible을 비움 → 그 다음 틱에 재적용 */
    const t0 = window.setTimeout(run, 0);
    const t1 = window.setTimeout(run, 50);
    return () => {
      window.clearTimeout(t0);
      window.clearTimeout(t1);
    };
  }, [buttonActive, kind, layersOn, sourceMode, setVisibleLayerNames, systemKey, roadNetworkPanelOpen]);

  return defaultView;
}
