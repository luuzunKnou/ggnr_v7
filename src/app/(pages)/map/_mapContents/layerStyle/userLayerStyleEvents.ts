/** 개인 레이어 스타일이 바뀌었을 때 지도 스타일 맵·범례를 다시 맞추라는 window 이벤트 이름 */
export const USER_LAYER_STYLE_CHANGED_EVENT = 'ggnr:user-layer-style-changed';

let styleRevision = 0;

/** 개인 스타일이 바뀔 때마다 증가 — 범례 이미지 캐시 구분용 */
export function getUserLayerStyleRevision(): number {
  return styleRevision;
}

export function notifyUserLayerStyleChanged(layerName?: string): void {
  if (typeof window === 'undefined') return;
  styleRevision += 1;
  window.dispatchEvent(
    new CustomEvent<{ layerName?: string }>(USER_LAYER_STYLE_CHANGED_EVENT, { detail: { layerName } })
  );
}
