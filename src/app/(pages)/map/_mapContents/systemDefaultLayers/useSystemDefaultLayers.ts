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
 * 시스템 진입·업무 메뉴 없음 → 대표 레이어 묶음을 기본으로 켠다.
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
  } = opts;

  const kind = resolveSystemDefaultLayersKind(systemKey);
  const active = kind != null && String(serviceMenuKey ?? "").trim() === "";
  const sourceMode = useRoadNetworkSourceMode();
  const prevKindRef = useRef<SystemDefaultLayersKind | null>(kind);

  useEffect(() => {
    setSystemDefaultLayersActive?.(active);
    setSystemDefaultLayersKind?.(active ? kind : null);
    setRoadDefaultViewActive?.(active && kind === "road");
  }, [
    active,
    kind,
    setSystemDefaultLayersActive,
    setSystemDefaultLayersKind,
    setRoadDefaultViewActive,
  ]);

  useEffect(() => {
    if (!active) return;
    setLayersOn?.(true);
  }, [active, kind, setLayersOn]);

  useEffect(() => {
    const prev = prevKindRef.current;
    prevKindRef.current = kind;
    if (!setVisibleLayerNames) return;
    if (prev && prev !== kind) {
      clearSystemDefaultLayers(prev, setVisibleLayerNames);
    }
  }, [kind, setVisibleLayerNames]);

  useEffect(() => {
    if (!active || !kind || !setVisibleLayerNames) return;

    const run = () => {
      if (!layersOn) {
        clearSystemDefaultLayers(kind, setVisibleLayerNames);
        return;
      }
      // 도로망 모드 조회 전이면 legacy로라도 먼저 켜서 요청이 나가게 함
      applySystemDefaultLayers(kind, setVisibleLayerNames, {
        roadNetworkSourceMode: sourceMode ?? "legacy",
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
  }, [active, kind, layersOn, sourceMode, setVisibleLayerNames, systemKey]);

  return active;
}
