/**
 * 지도에 떠 있는 상세 플로팅(민원·메모·관망조회 최소화 바 등)을 닫으라는 알림.
 * 도형편집기·사이드바 메뉴 전환처럼 현재 업무 route를 벗어날 때 사용.
 */
export const MAP_FLOATING_DETAIL_CLOSE_EVENT = 'ggnr-map-floating-detail-close';

export function requestCloseMapFloatingDetail(): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new Event(MAP_FLOATING_DETAIL_CLOSE_EVENT));
}

/** 지도 우클릭 — 관망조회 등 자체 좌클릭 상세를 닫기 위한 알림 */
export const MAP_RIGHT_CLICK_EVENT = 'ggnr-map-right-click';

let mapRightClickSeq = 0;

export function getMapRightClickSeq(): number {
  return mapRightClickSeq;
}

export function notifyMapRightClick(): void {
  mapRightClickSeq += 1;
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new Event(MAP_RIGHT_CLICK_EVENT));
}
