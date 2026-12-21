/** 도로조명(보안등·가로등·분전함) 목록 페이지 단위 */
export const ROAD_LIGHTING_PAGE_SIZE = 100;
/** 검색어 디바운스(ms) */
export const ROAD_LIGHTING_SEARCH_DEBOUNCE_MS = 300;

export function roadLightingPageMeta(total: number, page: number, pageSize = ROAD_LIGHTING_PAGE_SIZE) {
  const pageCount = Math.max(1, Math.ceil(total / pageSize) || 1);
  const safePage = Math.min(Math.max(1, page), pageCount);
  const from = total === 0 ? 0 : (safePage - 1) * pageSize + 1;
  const to = Math.min(safePage * pageSize, total);
  return {
    pageCount,
    safePage,
    from,
    to,
    hasPrev: safePage > 1,
    hasNext: safePage < pageCount,
    offset: (safePage - 1) * pageSize,
  };
}
