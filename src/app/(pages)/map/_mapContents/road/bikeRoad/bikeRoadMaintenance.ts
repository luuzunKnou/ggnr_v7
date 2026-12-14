/** 자전거도로 정비내역 — 구간 → 표 줄 변환, 입력값 반영 (표·엑셀 공통) */

import {
  isNewBikeRoadRouteId,
  normalizeBikeRoadKind,
  normalizeBikeRoadPathType,
  type BikeRoadMaintenanceKey,
  type BikeRoadRoute,
} from "./bikeRoadMock";

/** 표·엑셀 열 정의 — 순서가 곧 열 순서 */
export type BikeRoadMaintenanceColumn = {
  id: string;
  label: string;
  /** 직접 입력 열이면 입력 항목 키 */
  editKey?: BikeRoadMaintenanceKey;
  widthPx: number;
  align?: "center" | "left";
};

export const BIKE_ROAD_MAINTENANCE_COLUMNS: BikeRoadMaintenanceColumn[] = [
  { id: "serialNo", label: "일련번호", widthPx: 72, align: "center" },
  { id: "category", label: "구분", editKey: "category", widthPx: 68, align: "center" },
  { id: "segmentName", label: "노선명", widthPx: 96, align: "left" },
  { id: "kindLabel", label: "자전거도로 유형", widthPx: 106, align: "center" },
  { id: "pathLabel", label: "도로 유형", widthPx: 74, align: "center" },
  { id: "installSide", label: "도로 양측 설치 유무", editKey: "installSide", widthPx: 124, align: "center" },
  { id: "lengthKm", label: "연장(km)", widthPx: 74, align: "center" },
  { id: "boundaryPos", label: "분리형 경계 도로 위치", editKey: "boundaryPos", widthPx: 134, align: "center" },
  { id: "priority", label: "정비 우선순위", editKey: "priority", widthPx: 96, align: "center" },
  { id: "goal", label: "정비 목표", editKey: "goal", widthPx: 132, align: "left" },
  { id: "safetyCheck", label: "안전점검", editKey: "safetyCheck", widthPx: 112, align: "left" },
  { id: "history", label: "정비내역", editKey: "history", widthPx: 160, align: "left" },
];

export type BikeRoadMaintenanceRow = {
  key: string;
  routeId: string;
  segmentId: string;
  /** 노선 순서 — 노선이 바뀌는 줄 구분용 */
  routeIndex: number;
  serialNo: string;
  segmentName: string;
  kindLabel: string;
  pathLabel: string;
  lengthKm: string;
  /** 연장 합계용 숫자 (없으면 0) */
  lengthNum: number;
  /** 입력 항목 값 — 양측 설치 유무는 비어 있으면 노선 구분에서 채운 값 */
  values: Record<BikeRoadMaintenanceKey, string>;
};

/** 노선 구분 → «자전거도로 유형» 표기 */
export function bikeRoadKindLabel(kind: string): string {
  return normalizeBikeRoadKind(kind) === "전용도로" ? "전용도로" : "겸용도로";
}

/** 구간 종류 → «도로 유형» 표기 (분리/비분리/전용) */
export function bikeRoadPathLabel(pathType: string): string {
  const t = normalizeBikeRoadPathType(pathType);
  if (t === "겸용(분리)") return "분리";
  if (t === "겸용(비분리)") return "비분리";
  return t;
}

/** 노선 구분에서 채우는 «도로 양측 설치 유무» 기본값 */
export function bikeRoadInstallSideDefault(kind: string): string {
  const k = normalizeBikeRoadKind(kind);
  if (k === "겸용도로(양측)") return "양측";
  if (k === "겸용도로(편측)") return "편측";
  return "";
}

function parseLengthKm(raw: string): number {
  const t = String(raw ?? "").trim();
  if (!/^\d/.test(t)) return 0;
  const n = parseFloat(t.replace(/[^\d.-]/g, ""));
  return Number.isFinite(n) && n > 0 ? n : 0;
}

/**
 * 노선 목록 → 정비내역 줄 (구간 1건 = 1줄).
 * 신규 입력 중인 임시 노선은 뺀다. routeId 가 있으면 그 노선만.
 */
export function buildBikeRoadMaintenanceRows(
  routes: BikeRoadRoute[],
  routeId?: string | null
): BikeRoadMaintenanceRow[] {
  const rows: BikeRoadMaintenanceRow[] = [];
  routes.forEach((route, routeIndex) => {
    if (isNewBikeRoadRouteId(route.id)) return;
    if (routeId && route.id !== routeId) return;
    const kindLabel = bikeRoadKindLabel(route.kind);
    const installDefault = bikeRoadInstallSideDefault(route.kind);
    for (const seg of route.segments) {
      const m = seg.maintenance ?? {};
      rows.push({
        key: `${route.id}:${seg.id}`,
        routeId: route.id,
        segmentId: seg.id,
        routeIndex,
        serialNo: seg.serialNo,
        segmentName: seg.routeName.trim() || route.title,
        kindLabel,
        pathLabel: bikeRoadPathLabel(seg.pathType),
        lengthKm: seg.totalLength.trim(),
        lengthNum: parseLengthKm(seg.totalLength),
        values: {
          category: m.category ?? "",
          installSide: m.installSide?.trim() || installDefault,
          boundaryPos: m.boundaryPos ?? "",
          priority: m.priority ?? "",
          goal: m.goal ?? "",
          safetyCheck: m.safetyCheck ?? "",
          history: m.history ?? "",
        },
      });
    }
  });
  return rows;
}

/** 표 줄에서 열 값 꺼내기 (화면·엑셀 공통) */
export function bikeRoadMaintenanceCellValue(
  row: BikeRoadMaintenanceRow,
  col: BikeRoadMaintenanceColumn
): string {
  if (col.editKey) return row.values[col.editKey];
  switch (col.id) {
    case "serialNo":
      return row.serialNo;
    case "segmentName":
      return row.segmentName;
    case "kindLabel":
      return row.kindLabel;
    case "pathLabel":
      return row.pathLabel;
    case "lengthKm":
      return row.lengthKm;
    default:
      return "";
  }
}

/** 연장 합계 (km, 소수 둘째 자리) */
export function sumBikeRoadMaintenanceLength(rows: BikeRoadMaintenanceRow[]): number {
  const sum = rows.reduce((acc, r) => acc + r.lengthNum, 0);
  return Math.round(sum * 100) / 100;
}

/** 한 구간의 정비 입력값 갱신 — 노선·구간 외 값은 그대로 */
export function patchBikeRoadSegmentMaintenance(
  routes: BikeRoadRoute[],
  routeId: string,
  segmentId: string,
  key: BikeRoadMaintenanceKey,
  value: string
): BikeRoadRoute[] {
  return routes.map((route) =>
    route.id !== routeId
      ? route
      : {
          ...route,
          segments: route.segments.map((seg) =>
            seg.id !== segmentId
              ? seg
              : { ...seg, maintenance: { ...seg.maintenance, [key]: value } }
          ),
        }
  );
}
