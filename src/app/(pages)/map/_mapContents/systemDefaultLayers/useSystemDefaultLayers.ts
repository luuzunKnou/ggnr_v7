"use client";

import { useEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";
import { call } from "@/lib/api";
import { useRoadNetworkSourceMode } from "../road/roadNetwork/useRoadNetworkSourceMode";
import {
  fetchRoadSystemDefaultLayerPrefs,
  type RoadSystemDefaultLayerPrefs,
} from "./roadSystemDefaultLayerPrefs";
import {
  applySystemDefaultLayers,
  clearSystemDefaultLayers,
  resolveSystemDefaultLayersKind,
  type SystemDefaultLayersKind,
} from "./systemDefaultLayersConfig";

type SetVisible = Dispatch<SetStateAction<Set<string>>>;

/**
 * 시스템(도로·하천·건축)이면 검색바 토글·기본 레이어를 유지한다.
 * 다른 부서 업무 패널(serviceMenuKey)이 열려도 버튼·켜짐 상태를 유지하고,
 * 시스템이 바뀔 때만 이전 묶음을 정리한다.
 */
export function useSystemDefaultLayers(opts: {
  systemKey: string;
  /** @deprecated 업무 메뉴와 무관하게 유지 — 호출부 호환용 */
  serviceMenuKey?: string;
  setVisibleLayerNames?: SetVisible | null;
  setSystemDefaultLayersActive?: ((active: boolean) => void) | null;
  setSystemDefaultLayersKind?: ((kind: SystemDefaultLayersKind | null) => void) | null;
  setRoadDefaultViewActive?: ((active: boolean) => void) | null;
  setRiverDefaultViewActive?: ((active: boolean) => void) | null;
  setBuildDefaultViewActive?: ((active: boolean) => void) | null;
  layersOn?: boolean;
  setLayersOn?: ((on: boolean | ((prev: boolean) => boolean)) => void) | null;
}): boolean {
  const {
    systemKey,
    setVisibleLayerNames,
    setSystemDefaultLayersActive,
    setSystemDefaultLayersKind,
    setRoadDefaultViewActive,
    setRiverDefaultViewActive,
    setBuildDefaultViewActive,
    layersOn = true,
    setLayersOn,
  } = opts;

  const kind = resolveSystemDefaultLayersKind(systemKey);
  /** 버튼 노출·기본보기 가능 여부 — 업무 메뉴와 무관 */
  const active = kind != null;
  const sourceMode = useRoadNetworkSourceMode();
  const [roadPrefs, setRoadPrefs] = useState<RoadSystemDefaultLayerPrefs | null>(null);
  const prevKindRef = useRef<SystemDefaultLayersKind | null>(kind);

  useEffect(() => {
    let alive = true;
    void fetchRoadSystemDefaultLayerPrefs().then((prefs) => {
      if (alive) setRoadPrefs(prefs);
    });
    return () => {
      alive = false;
    };
  }, [systemKey]);

  useEffect(() => {
    setSystemDefaultLayersActive?.(active);
    setSystemDefaultLayersKind?.(kind);
    const layersLive = active && layersOn;
    setRoadDefaultViewActive?.(layersLive && kind === "road");
    setRiverDefaultViewActive?.(layersLive && kind === "river");
    setBuildDefaultViewActive?.(layersLive && kind === "build");
  }, [
    active,
    kind,
    layersOn,
    setSystemDefaultLayersActive,
    setSystemDefaultLayersKind,
    setRoadDefaultViewActive,
    setRiverDefaultViewActive,
    setBuildDefaultViewActive,
  ]);

  useEffect(() => {
    if (!active) return;
    /** 시스템 재진입 시 기본은 켜짐 */
    setLayersOn?.(true);
  }, [active, kind, setLayersOn]);

  useEffect(() => {
    const prev = prevKindRef.current;
    prevKindRef.current = kind;
    if (!setVisibleLayerNames) return;
    if (prev && prev !== kind) {
      clearSystemDefaultLayers(prev, setVisibleLayerNames, { roadPrefs });
    }
    if (!kind) {
      if (prev) clearSystemDefaultLayers(prev, setVisibleLayerNames, { roadPrefs });
    }
  }, [kind, setVisibleLayerNames, roadPrefs]);

  useEffect(() => {
    if (!active || !kind || !setVisibleLayerNames) return;
    /** 도로 시스템은 prefs 로드 전에는 잘못된 총괄(a0020000)을 켜지 않음 */
    if (kind === "road" && !roadPrefs) return;

    const run = () => {
      if (!layersOn) {
        clearSystemDefaultLayers(kind, setVisibleLayerNames, { roadPrefs });
        return;
      }
      applySystemDefaultLayers(kind, setVisibleLayerNames, {
        roadNetworkSourceMode: sourceMode ?? "legacy",
        roadPrefs,
      });
      if (kind === "road" && roadPrefs?.localRoadLedger) {
        void call("", "POST", {
          service: "localRoadLedgerService",
          action: "ensureLocalRoadLedgerWmsLayers",
          params: {},
        }).catch(() => null);
      }
    };

    run();
    const t0 = window.setTimeout(run, 0);
    const t1 = window.setTimeout(run, 50);
    return () => {
      window.clearTimeout(t0);
      window.clearTimeout(t1);
    };
  }, [active, kind, layersOn, sourceMode, setVisibleLayerNames, systemKey, roadPrefs]);

  return active;
}
