import {
  STEEP_SLOPE_ENDPOINT_POINTS,
  type SteepSlopeEndpointPoint,
} from "./steepSlopeEndpointPoints";

const byId = new Map<string, { start?: SteepSlopeEndpointPoint; end?: SteepSlopeEndpointPoint }>();

for (const p of STEEP_SLOPE_ENDPOINT_POINTS) {
  const row = byId.get(p.ggsjId) ?? {};
  if (p.kind === "start") row.start = p;
  else row.end = p;
  byId.set(p.ggsjId, row);
}

/** 카드 lon/lat가 비었을 때 시점·종점 중점(또는 한쪽)으로 대체 */
export function resolveSteepSlopeCardLonLat(
  id: string,
  lon: number | null | undefined,
  lat: number | null | undefined
): { lon: number; lat: number } | null {
  const nLon = Number(lon);
  const nLat = Number(lat);
  if (
    Number.isFinite(nLon) &&
    Number.isFinite(nLat) &&
    !(nLon === 0 && nLat === 0)
  ) {
    return { lon: nLon, lat: nLat };
  }
  const pair = byId.get(String(id ?? "").trim());
  if (!pair) return null;
  const { start, end } = pair;
  if (start && end) {
    return {
      lon: (start.lon + end.lon) / 2,
      lat: (start.lat + end.lat) / 2,
    };
  }
  const one = start ?? end;
  if (!one) return null;
  return { lon: one.lon, lat: one.lat };
}
