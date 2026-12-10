"use client";

import { call } from "@/lib/api";
import { formatAddressStripSidoSigungu } from "@/lib/formatAddressStripAdmin";
import { transform } from "ol/proj";
import WKT from "ol/format/WKT";
import Point from "ol/geom/Point";
import "../../../_mapComponents/config/projections";
import type { VWorldAddressItem } from "../../../_mapComponents/addressSearch/vworldAddressSearch";
import { formatUnpaidLandArea } from "./unpaidLandCompensationModel";

export type UnpaidLandAddressResolveResult = {
  addr: string;
  jimok: string;
  area: string;
  geometry3857: Record<string, unknown> | null;
  extent3857: [number, number, number, number] | null;
  error?: string;
};

function pickAddressRaw(item: VWorldAddressItem): string {
  const jibun = (item.jibunAddress ?? "").trim();
  const title = (item.title ?? "").trim();
  const fallback = (item.address ?? "").trim();
  const road = (item.roadAddress ?? "").trim();
  if (jibun && /(읍|면|동|리)(\s|$)/u.test(jibun)) return jibun;
  if (title && /(읍|면|동|리)(\s|$)/u.test(title)) return title;
  return jibun || title || fallback || road;
}

function pointWkt5181(lon: number, lat: number): string | null {
  try {
    const [x, y] = transform([lon, lat], "EPSG:4326", "EPSG:5181");
    if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
    return new WKT().writeGeometry(new Point([x, y]));
  } catch {
    return null;
  }
}

function extentFromGeom(
  geometry3857: Record<string, unknown> | null,
  lon: number,
  lat: number
): [number, number, number, number] | null {
  const ext = geometry3857?.bbox;
  if (Array.isArray(ext) && ext.length === 4 && ext.every((v) => Number.isFinite(Number(v)))) {
    return ext.map(Number) as [number, number, number, number];
  }
  try {
    const [x, y] = transform([lon, lat], "EPSG:4326", "EPSG:3857");
    if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
    const pad = 40;
    return [x - pad, y - pad, x + pad, y + pad];
  } catch {
    return null;
  }
}

/**
 * 주소 검색 선택 → 지번 주소·지적 지목·면적·도형 채움
 */
export async function resolveUnpaidLandFromAddress(
  item: VWorldAddressItem
): Promise<UnpaidLandAddressResolveResult> {
  const raw = pickAddressRaw(item);
  const addr = formatAddressStripSidoSigungu(raw) || raw.trim();
  const lon = Number(item.point?.x);
  const lat = Number(item.point?.y);

  if (!Number.isFinite(lon) || !Number.isFinite(lat)) {
    return {
      addr,
      jimok: "",
      area: "",
      geometry3857: null,
      extent3857: null,
      error: addr ? undefined : "주소를 확인할 수 없습니다.",
    };
  }

  const wkt5181 = pointWkt5181(lon, lat);
  if (!wkt5181) {
    return {
      addr,
      jimok: "",
      area: "",
      geometry3857: null,
      extent3857: extentFromGeom(null, lon, lat),
      error: "좌표를 변환하지 못했습니다.",
    };
  }

  try {
    const res = await call("", "POST", {
      service: "layerRowService",
      action: "findJijukParcelsForGeoms5181",
      params: { geoms: [{ key: "addr", wkt5181 }] },
    });
    const data = res?.data ?? res;
    if (res && typeof res === "object" && "success" in res && res.success === false) {
      return {
        addr,
        jimok: "",
        area: "",
        geometry3857: null,
        extent3857: extentFromGeom(null, lon, lat),
        error: String((res as { error?: unknown }).error ?? "지적 조회에 실패했습니다."),
      };
    }

    const parcel = (data?.parcels as Record<string, Record<string, unknown>> | undefined)?.addr;
    if (!parcel) {
      return {
        addr,
        jimok: "",
        area: "",
        geometry3857: null,
        extent3857: extentFromGeom(null, lon, lat),
        error: "해당 위치의 필지를 찾지 못했습니다.",
      };
    }

    const jimok = String(parcel.jimok ?? "").trim();
    const areaSqm = Number(parcel.areaSqm);
    const area =
      Number.isFinite(areaSqm) && areaSqm > 0 ? formatUnpaidLandArea(areaSqm) : "";
    const geometry3857 =
      parcel.geometry3857 != null && typeof parcel.geometry3857 === "object"
        ? (parcel.geometry3857 as Record<string, unknown>)
        : null;
    const extRaw = parcel.extent3857 as unknown;
    const extent3857 =
      Array.isArray(extRaw) &&
      extRaw.length === 4 &&
      extRaw.every((v) => Number.isFinite(Number(v)))
        ? (extRaw.map((v) => Number(v)) as [number, number, number, number])
        : extentFromGeom(geometry3857, lon, lat);

    const parcelAddr = formatAddressStripSidoSigungu(String(parcel.address ?? "").trim());
    return {
      addr: parcelAddr || addr,
      jimok,
      area,
      geometry3857,
      extent3857,
    };
  } catch {
    return {
      addr,
      jimok: "",
      area: "",
      geometry3857: null,
      extent3857: extentFromGeom(null, lon, lat),
      error: "지적 조회 중 오류가 발생했습니다.",
    };
  }
}
