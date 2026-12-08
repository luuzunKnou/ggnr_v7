/** 정비내역 샘플 — 담당자 엑셀(1·2번 노선) 기준. 목업 노선 구간에 일련번호로 연결 */

import type {
  BikeRoadRoute,
  BikeRoadSegmentMaintenance,
} from "./bikeRoadMock";

const OPPOSITE_ROAD = "차도 반대쪽";

/** 노선 id → 일련번호 → 정비 입력값 */
const SEED: Record<string, Record<string, BikeRoadSegmentMaintenance>> = {
  "bike-route-1": {
    "1-1": {
      category: "도로",
      boundaryPos: OPPOSITE_ROAD,
      priority: "1단계",
      goal: "위치변경",
      safetyCheck: "22년 하반기, 23년 상반기",
    },
    "1-2": {
      category: "도로",
      boundaryPos: OPPOSITE_ROAD,
      priority: "1단계",
      goal: "위치변경",
      safetyCheck: "22년 하반기, 23년 상반기",
    },
    "1-3": { category: "도로", boundaryPos: OPPOSITE_ROAD, safetyCheck: "21년 하반기" },
    "1-4": { category: "도로", boundaryPos: OPPOSITE_ROAD, safetyCheck: "21년 하반기" },
    "1-5": { category: "도로", boundaryPos: OPPOSITE_ROAD, safetyCheck: "22년 상반기" },
    "1-6": { category: "도로", boundaryPos: OPPOSITE_ROAD, safetyCheck: "22년 상반기" },
    "1-7": { category: "도로", boundaryPos: "차도쪽", safetyCheck: "22년 상반기" },
    "1-8": { category: "도로", boundaryPos: "차도쪽", safetyCheck: "22년 상반기" },
  },
  "bike-route-2": {
    "2-1": { category: "하천", installSide: "편측(우안)" },
    "2-2": { category: "하천", installSide: "편측(우안)" },
    "2-3": { category: "하천", installSide: "편측(우안)" },
    "2-4": { category: "하천", installSide: "편측(우안)" },
    "2-5": {
      category: "하천",
      installSide: "편측(우안)",
      goal: "하양읍 대조리 33-3 일원 자전거도로 설치(데크, 대부잔수교 횡단로 등)",
    },
    "2-6": { category: "하천", installSide: "편측(우안)" },
    "2-7": { category: "하천", installSide: "편측(우안)" },
    "2-8": {
      category: "하천",
      installSide: "편측(우안)",
      safetyCheck: "22년 하반기",
    },
    "2-9": { category: "하천", installSide: "편측(좌안)" },
    "2-10": { category: "하천", installSide: "편측(좌안)" },
    "2-11": { category: "하천", installSide: "편측(좌안)" },
  },
};

/** 샘플 노선 구간에 정비 값 붙이기 (원본 객체는 건드리지 않음) */
export function applyMockMaintenance(route: BikeRoadRoute): BikeRoadRoute {
  const bySerial = SEED[route.id];
  if (!bySerial) return route;
  return {
    ...route,
    segments: route.segments.map((s) => {
      const m = bySerial[s.serialNo];
      return m ? { ...s, maintenance: { ...m } } : s;
    }),
  };
}
