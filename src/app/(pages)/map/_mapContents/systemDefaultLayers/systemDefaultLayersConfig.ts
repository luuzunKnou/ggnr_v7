import type { Dispatch, SetStateAction } from "react";
import {
  ensureLocalRoadLedgerSummaryLayer,
  ensureRoadLedgerSummaryLayer,
} from "@/lib/mapServiceMenuLayers";
import {
  RIVER_BASIC_PLAN_INDEX_DEFINE_TABLE,
  riverBasicPlanAsDefineTable,
} from "@/lib/riverBasicPlanMapAttachmentLayers";
import { ROAD_LEDGER_SUMMARY_LAYER_ID } from "../road/roadLedger/roadLedgerDocLayerMap";
import { LOCAL_ROAD_LEDGER_SUMMARY_LAYER_ID } from "../road/localRoadLedger/localRoadLedgerConfig";
import {
  clearRoadNetworkWmsLayers,
  ensureRoadNetworkWmsLayers,
} from "../road/roadNetwork/roadNetworkMapSync";
import type { RoadNetworkSourceMode } from "../road/roadNetwork/roadNetworkLayerId";
import {
  clearOccupationLedgerWmsLayers,
  ensureOccupationLedgerWmsLayers,
} from "../occupationLedger/occupationLedgerMapSync";
import { BUILD_PUBLIC_LAND_WMS_LAYER_ID } from "../buildPublicLand/buildPublicLandLayerId";
import type { RoadSystemDefaultLayerPrefs } from "./roadSystemDefaultLayerPrefs";

export type SystemDefaultLayersKind = "road" | "river" | "build";

type SetVisible = Dispatch<SetStateAction<Set<string>>>;

/** 기본 레이어 묶음이 있는 시스템만. UAV 등은 null → 버튼 없음 */
export function resolveSystemDefaultLayersKind(
  systemKey: string
): SystemDefaultLayersKind | null {
  const key = String(systemKey ?? "").trim();
  if (key === "road") return "road";
  if (key === "river") return "river";
  if (key === "build") return "build";
  return null;
}

function roadDefaultLabel(prefs?: RoadSystemDefaultLayerPrefs | null): string {
  const parts: string[] = [];
  if (!prefs || prefs.roadNetwork) parts.push("도로망도");
  if (!prefs || prefs.roadLedger || prefs.localRoadLedger) parts.push("도로대장");
  return parts.length > 0 ? parts.join("·") : "도로대장";
}

export function systemDefaultLayersTitle(
  kind: SystemDefaultLayersKind,
  on: boolean,
  prefs?: RoadSystemDefaultLayerPrefs | null
): string {
  if (kind === "road") {
    const label = roadDefaultLabel(prefs);
    return on ? `${label} 끄기` : `${label} 켜기`;
  }
  if (kind === "river") {
    return on ? "하천기본계획·점용 끄기" : "하천기본계획·점용 켜기";
  }
  return on ? "도로점용·국공유지 끄기" : "도로점용·국공유지 켜기";
}

function patchVisibleIds(
  setVisibleLayerNames: SetVisible,
  ids: readonly string[],
  on: boolean
) {
  const want = ids.map((id) => id.trim().toLowerCase()).filter(Boolean);
  if (want.length === 0) return;
  setVisibleLayerNames((prev) => {
    const next = new Set(prev);
    let changed = false;
    for (const id of want) {
      if (on) {
        if (!next.has(id)) {
          next.add(id);
          changed = true;
        }
      } else if (next.delete(id)) {
        changed = true;
      }
    }
    return changed ? next : prev;
  });
}

const RIVER_DEFAULT_LAYER_IDS = [
  RIVER_BASIC_PLAN_INDEX_DEFINE_TABLE,
  riverBasicPlanAsDefineTable("river"),
] as const;

function resolveRoadSummaryIds(prefs?: RoadSystemDefaultLayerPrefs | null): string[] {
  if (!prefs) return [ROAD_LEDGER_SUMMARY_LAYER_ID];
  const ids: string[] = [];
  if (prefs.roadLedger) ids.push(ROAD_LEDGER_SUMMARY_LAYER_ID);
  if (prefs.localRoadLedger) ids.push(LOCAL_ROAD_LEDGER_SUMMARY_LAYER_ID);
  return ids.length > 0 ? ids : [ROAD_LEDGER_SUMMARY_LAYER_ID];
}

/**
 * 시스템 기본 묶음 ON.
 * road: 망도+대장 / river: 색인+기본계획도+하천점용 / build: 도로점용+국공유지
 */
export function applySystemDefaultLayers(
  kind: SystemDefaultLayersKind,
  setVisibleLayerNames: SetVisible,
  opts?: {
    roadNetworkSourceMode?: RoadNetworkSourceMode | null;
    roadPrefs?: RoadSystemDefaultLayerPrefs | null;
  }
): void {
  if (kind === "road") {
    const prefs = opts?.roadPrefs ?? null;
    if (prefs) {
      if (!prefs.roadLedger) {
        patchVisibleIds(setVisibleLayerNames, [ROAD_LEDGER_SUMMARY_LAYER_ID], false);
      }
      if (!prefs.localRoadLedger) {
        patchVisibleIds(setVisibleLayerNames, [LOCAL_ROAD_LEDGER_SUMMARY_LAYER_ID], false);
      }
      if (!prefs.roadNetwork) {
        clearRoadNetworkWmsLayers(setVisibleLayerNames);
      }
    }
    const summaryIds = resolveRoadSummaryIds(prefs);
    for (const id of summaryIds) {
      if (id.toLowerCase() === LOCAL_ROAD_LEDGER_SUMMARY_LAYER_ID.toLowerCase()) {
        ensureLocalRoadLedgerSummaryLayer({ setVisibleLayerNames });
      } else {
        ensureRoadLedgerSummaryLayer({ setVisibleLayerNames });
      }
    }
    const wantNetwork = !prefs || prefs.roadNetwork;
    const mode = opts?.roadNetworkSourceMode;
    if (wantNetwork && mode) {
      ensureRoadNetworkWmsLayers(
        setVisibleLayerNames,
        { typeFilter: [], openStatusFilter: "전체", showSigns: true },
        mode
      );
    }
    return;
  }
  if (kind === "river") {
    patchVisibleIds(setVisibleLayerNames, RIVER_DEFAULT_LAYER_IDS, true);
    ensureOccupationLedgerWmsLayers(setVisibleLayerNames, {
      serEng: "waterOccupationLedger",
    });
    return;
  }
  ensureOccupationLedgerWmsLayers(setVisibleLayerNames, {
    serEng: "roadOccupationLedger",
  });
  patchVisibleIds(setVisibleLayerNames, [BUILD_PUBLIC_LAND_WMS_LAYER_ID], true);
}

/** 시스템 기본 묶음 OFF (해당 시스템 소유 레이어만) */
export function clearSystemDefaultLayers(
  kind: SystemDefaultLayersKind,
  setVisibleLayerNames: SetVisible,
  opts?: { roadPrefs?: RoadSystemDefaultLayerPrefs | null }
): void {
  if (kind === "road") {
    const prefs = opts?.roadPrefs ?? null;
    if (!prefs || prefs.roadNetwork) {
      clearRoadNetworkWmsLayers(setVisibleLayerNames);
    }
    patchVisibleIds(
      setVisibleLayerNames,
      [ROAD_LEDGER_SUMMARY_LAYER_ID, LOCAL_ROAD_LEDGER_SUMMARY_LAYER_ID],
      false
    );
    return;
  }
  if (kind === "river") {
    patchVisibleIds(setVisibleLayerNames, RIVER_DEFAULT_LAYER_IDS, false);
    clearOccupationLedgerWmsLayers(setVisibleLayerNames, {
      serEng: "waterOccupationLedger",
    });
    return;
  }
  clearOccupationLedgerWmsLayers(setVisibleLayerNames, {
    serEng: "roadOccupationLedger",
  });
  patchVisibleIds(setVisibleLayerNames, [BUILD_PUBLIC_LAND_WMS_LAYER_ID], false);
}
