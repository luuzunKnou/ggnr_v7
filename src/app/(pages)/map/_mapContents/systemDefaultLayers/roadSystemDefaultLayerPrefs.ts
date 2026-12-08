"use client";

import { call } from "@/lib/api";

export type RoadSystemDefaultLayerPrefs = {
  roadLedger: boolean;
  localRoadLedger: boolean;
  roadNetwork: boolean;
};

const DEFAULT_PREFS: RoadSystemDefaultLayerPrefs = {
  roadLedger: true,
  localRoadLedger: false,
  roadNetwork: true,
};

let cached: RoadSystemDefaultLayerPrefs | null = null;
let pending: Promise<RoadSystemDefaultLayerPrefs> | null = null;

export function getCachedRoadSystemDefaultLayerPrefs(): RoadSystemDefaultLayerPrefs | null {
  return cached;
}

export function fetchRoadSystemDefaultLayerPrefs(): Promise<RoadSystemDefaultLayerPrefs> {
  if (cached) return Promise.resolve(cached);
  pending ??= call("", "POST", {
    service: "configService",
    action: "getRoadSystemDefaultLayerPrefs",
    params: {},
  })
    .then((res) => {
      const data = (res?.data ?? res) as Partial<RoadSystemDefaultLayerPrefs> | undefined;
      cached = {
        roadLedger: data?.roadLedger === true,
        localRoadLedger: data?.localRoadLedger === true,
        roadNetwork: data?.roadNetwork === true,
      };
      // 둘 다 false면 표준 총괄만 폴백 (버튼이 아무 것도 안 켜는 상태 방지)
      if (!cached.roadLedger && !cached.localRoadLedger) {
        cached = { ...cached, roadLedger: true };
      }
      return cached;
    })
    .catch(() => {
      cached = DEFAULT_PREFS;
      return cached;
    })
    .finally(() => {
      pending = null;
    });
  return pending;
}
