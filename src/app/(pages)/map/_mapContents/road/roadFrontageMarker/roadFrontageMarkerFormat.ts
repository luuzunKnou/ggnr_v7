import type { CSSProperties } from 'react';

/** 표주 roadType(한글) → 도로대장 ROAD_RANK 코드 */
const ROAD_TYPE_TO_RANK_CODE: Record<string, string> = {
  국도: '1502',
  지방도: '1504',
  군도: '1506',
};

type RoadTypeKind = 'national' | 'provincial' | 'county' | 'unknown';

function resolveRoadTypeKind(roadType: string): RoadTypeKind {
  const label = String(roadType ?? '').trim();
  if (label === '국도' || label === '1502') return 'national';
  if (label === '지방도' || label === '1504') return 'provincial';
  if (label === '군도' || label === '1506') return 'county';
  const rankCode = ROAD_TYPE_TO_RANK_CODE[label] ?? label;
  if (rankCode === '1502') return 'national';
  if (rankCode === '1504') return 'provincial';
  if (rankCode === '1506') return 'county';
  return 'unknown';
}

/** 둥근 필 + 연한 외곽선. 색은 style로 지정 */
export const ROAD_TYPE_CHIP_CLASS =
  'inline-block max-w-full shrink-0 truncate whitespace-nowrap rounded-full border px-1.5 py-0.5 text-[11px] font-semibold leading-4 outline-none shadow-none';

/** 기존 국도/지방도/군도 색 — CSS 변수(다크모드 포함) + 연한 외곽선 */
export function getRoadFrontageMarkerRoadTypeBadgeStyle(roadType: string): CSSProperties {
  const kind = resolveRoadTypeKind(roadType);
  if (kind === 'national') {
    return {
      backgroundColor: 'color-mix(in oklab, var(--chart-3) 15%, transparent)',
      borderColor: 'color-mix(in oklab, var(--chart-3) 28%, transparent)',
      color: 'var(--chart-3)',
    };
  }
  if (kind === 'provincial') {
    return {
      backgroundColor: 'color-mix(in oklab, var(--primary) 10%, transparent)',
      borderColor: 'color-mix(in oklab, var(--primary) 28%, transparent)',
      color: 'var(--primary)',
    };
  }
  if (kind === 'county') {
    return {
      backgroundColor: 'color-mix(in oklab, var(--chart-2) 15%, transparent)',
      borderColor: 'color-mix(in oklab, var(--chart-2) 28%, transparent)',
      color: 'var(--chart-2)',
    };
  }
  return {
    backgroundColor: 'var(--muted)',
    borderColor: 'color-mix(in oklab, var(--border) 60%, transparent)',
    color: 'var(--muted-foreground)',
  };
}

/** @deprecated class만으로는 색이 빠질 수 있음 — CHIP_CLASS + get…Style 사용 */
export function getRoadFrontageMarkerRoadTypeBadgeClass(roadType: string): string {
  void roadType;
  return ROAD_TYPE_CHIP_CLASS;
}

/** 상단 도로종류 필터 선택 시 — 목록 칩과 같은 색(국도·지방도·군도) */
export function getRoadFrontageRoadTypeFilterActiveClass(roadType: string): string {
  const kind = resolveRoadTypeKind(roadType);
  if (kind === 'national') {
    return 'border-chart-3/40 bg-chart-3/15 text-chart-3 hover:border-chart-3/40 hover:text-chart-3';
  }
  if (kind === 'provincial') {
    return 'border-primary/40 bg-primary/10 text-primary hover:border-primary/40 hover:text-primary';
  }
  if (kind === 'county') {
    return 'border-chart-2/40 bg-chart-2/15 text-chart-2 hover:border-chart-2/40 hover:text-chart-2';
  }
  return 'standard-filter-chip-active';
}
