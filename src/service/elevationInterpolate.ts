/** 등고 후보 상·하 거리가중 보간 (고도 측정·수치지형도 공용) */

export type ElevCandidate = {
  elevation: number;
  distanceM: number;
  /**
   * 측정점에서 이 등고선의 최근접점까지 이은 선이 가장 가까운 등고선을 넘어가면 true.
   * 넘어가면 가장 가까운 등고선 건너편의 등고선이다.
   */
  beyondNearest?: boolean;
  /** 측정점에서 뻗은 방향에서 다른 등고선에 가리지 않고 처음 만나는 등고선이면 true */
  onBoundary?: boolean;
};

/** 등고선 위에 있다고 볼 거리(m) — 이내면 보간 없이 cont 그대로 */
export const ON_LINE_EPS_M = 0.5;

/**
 * 등고선 사이 고도는 측정점을 사이에 둔 두 인접 등고선을
 * 점↔선 최근접 거리 비율로 나눈 선형 보간을 따른다.
 * 가장 가까운 등고선은 항상 포함하고, 그 건너편 등고선은 쓰지 않는다.
 */
export function interpolateElevationFromCandidates(
  candidates: ElevCandidate[]
): { elevation: number; method: 'nearest' | 'idw'; distanceM: number } {
  if (!candidates.length) {
    return { elevation: NaN, method: 'nearest', distanceM: NaN };
  }
  const sorted = [...candidates]
    .filter((c) => Number.isFinite(c.elevation) && Number.isFinite(c.distanceM) && c.distanceM >= 0)
    .sort((a, b) => a.distanceM - b.distanceM);
  if (!sorted.length) {
    return { elevation: NaN, method: 'nearest', distanceM: NaN };
  }

  const a = sorted[0];
  if (a.distanceM <= ON_LINE_EPS_M) {
    return { elevation: a.elevation, method: 'nearest', distanceM: a.distanceM };
  }

  const boundary = sorted.filter((c) => c.onBoundary === true);
  if (boundary.length) {
    if (boundary.length === 1) {
      return { elevation: boundary[0].elevation, method: 'nearest', distanceM: a.distanceM };
    }
    const b0 = boundary[0];
    let b1 = boundary[1];
    if (boundary.length > 2) {
      const different = boundary
        .slice(1)
        .filter((c) => Math.abs(c.elevation - b0.elevation) > 0.05)
        .sort((x, y) => {
          const dhX = Math.abs(x.elevation - b0.elevation);
          const dhY = Math.abs(y.elevation - b0.elevation);
          if (dhX !== dhY) return dhX - dhY;
          return x.distanceM - y.distanceM;
        });
      if (different.length) b1 = different[0];
    }
    const d0 = Math.max(b0.distanceM, 1e-6);
    const d1 = Math.max(b1.distanceM, 1e-6);
    const elevation = (b0.elevation * d1 + b1.elevation * d0) / (d0 + d1);
    return { elevation, method: 'idw', distanceM: a.distanceM };
  }

  const hasSideInfo = sorted.some((c) => typeof c.beyondNearest === 'boolean');

  if (hasSideInfo) {
    const sameSide = sorted.filter(
      (c) =>
        c !== a &&
        Math.abs(c.elevation - a.elevation) > 0.05 &&
        c.beyondNearest === false
    );
    if (!sameSide.length) {
      return { elevation: a.elevation, method: 'nearest', distanceM: a.distanceM };
    }
    sameSide.sort((x, y) => {
      const dhX = Math.abs(x.elevation - a.elevation);
      const dhY = Math.abs(y.elevation - a.elevation);
      if (dhX !== dhY) return dhX - dhY;
      return x.distanceM - y.distanceM;
    });
    let b = sameSide[0];

    // 같은 쪽으로 고른 등고선이 바로 옆 높이가 아니면, 높이 차가 가장 작은 옆 등고선을 사용한다.
    const others = sorted.filter((c) => c !== a && Math.abs(c.elevation - a.elevation) > 0.05);
    const minGap = Math.min(...others.map((c) => Math.abs(c.elevation - a.elevation)));
    if (Math.abs(b.elevation - a.elevation) > minGap + 0.05) {
      const adjacent = others
        .filter((c) => Math.abs(Math.abs(c.elevation - a.elevation) - minGap) <= 0.05)
        .sort((x, y) => x.distanceM - y.distanceM);
      if (adjacent.length) b = adjacent[0];
    }
    const d0 = Math.max(a.distanceM, 1e-6);
    const d1 = Math.max(b.distanceM, 1e-6);
    const elevation = (a.elevation * d1 + b.elevation * d0) / (d0 + d1);
    return { elevation, method: 'idw', distanceM: a.distanceM };
  }

  let low: ElevCandidate | null = null;
  let high: ElevCandidate | null = null;
  for (const c of sorted) {
    if (c.elevation < a.elevation - 0.05) {
      if (!low || c.distanceM < low.distanceM) low = c;
    } else if (c.elevation > a.elevation + 0.05) {
      if (!high || c.distanceM < high.distanceM) high = c;
    }
  }

  if (low && high) {
    const d0 = Math.max(low.distanceM, 1e-6);
    const d1 = Math.max(high.distanceM, 1e-6);
    const elevation = (low.elevation * d1 + high.elevation * d0) / (d0 + d1);
    return {
      elevation,
      method: 'idw',
      distanceM: a.distanceM,
    };
  }

  return { elevation: a.elevation, method: 'nearest', distanceM: a.distanceM };
}
