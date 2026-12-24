/** 사진,동영상 작업단위 목록 필터 — 좌측 목록과 지도 점이 같은 결과를 쓰도록 한곳에서 계산 */

import type { WorkUnitItem } from './aerialMediaTypes';
import { collectFileLocations5181, fileMissingGeom } from './aerialLocationParse';

export type MediaTypeFilter = 'all' | 'image' | 'video';

export type MediaListFilter = {
  mediaType: MediaTypeFilter;
  /** 작성자 또는 촬영자 이름. 빈 문자열이면 전체 */
  person: string;
  /** 위치가 있는 파일이 하나라도 있는 작업만 */
  geomOnly: boolean;
  /** 현재 지도 화면 안에 촬영 위치가 있는 작업만 */
  inMapView: boolean;
};

export const EMPTY_MEDIA_LIST_FILTER: MediaListFilter = {
  mediaType: 'all',
  person: '',
  geomOnly: false,
  inMapView: false,
};

/** 처음에는 최근 작업 이만큼만 보여 주고, «더 보기»로 늘린다. */
export const MEDIA_LIST_PAGE_SIZE = 30;

/** [minX, minY, maxX, maxY] EPSG:5181 */
export type Extent5181 = [number, number, number, number];

function attrValue(unit: WorkUnitItem, label: string): string {
  const v = unit.attrs.find((a) => a.label === label)?.value?.trim() ?? '';
  return v === '—' ? '' : v;
}

export function isMediaFilterActive(filter: MediaListFilter): boolean {
  return (
    filter.mediaType !== 'all' || filter.person !== '' || filter.geomOnly || filter.inMapView
  );
}

/** 작성자·촬영자 선택지 */
export function listPersons(units: WorkUnitItem[]): string[] {
  const set = new Set<string>();
  for (const u of units) {
    const author = attrValue(u, '작성자');
    const shooter = attrValue(u, '촬영자');
    if (author) set.add(author);
    if (shooter) set.add(shooter);
  }
  return [...set].sort((a, b) => a.localeCompare(b, 'ko'));
}

function inExtent(coord: [number, number], extent: Extent5181): boolean {
  return coord[0] >= extent[0] && coord[0] <= extent[2] && coord[1] >= extent[1] && coord[1] <= extent[3];
}

export function applyMediaListFilter(
  units: WorkUnitItem[],
  params: {
    keyword: string;
    dateFrom?: string;
    dateTo?: string;
    filter: MediaListFilter;
    viewExtent: Extent5181 | null;
  }
): WorkUnitItem[] {
  const { filter, viewExtent } = params;
  const q = params.keyword.trim().toLowerCase();
  return units.filter((u) => {
    if (q && !u.workName.toLowerCase().includes(q) && !u.workDate.includes(q)) return false;
    if (params.dateFrom && u.workDate < params.dateFrom) return false;
    if (params.dateTo && u.workDate > params.dateTo) return false;
    if (filter.mediaType !== 'all' && !u.files.some((f) => f.previewKind === filter.mediaType)) {
      return false;
    }
    if (filter.person) {
      if (attrValue(u, '작성자') !== filter.person && attrValue(u, '촬영자') !== filter.person) return false;
    }
    if (filter.geomOnly && !u.files.some((f) => !fileMissingGeom(f))) return false;
    if (filter.inMapView && viewExtent) {
      const hit = collectFileLocations5181(u.files).some((loc) => inExtent(loc.coord, viewExtent));
      if (!hit) return false;
    }
    return true;
  });
}
