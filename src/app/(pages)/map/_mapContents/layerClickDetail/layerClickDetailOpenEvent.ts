import type { IdentifyPopupState } from '../../_mapComponents/hooks/useFeatureIdentify'
import type { LayerClickScreenAnchor } from './useLayerClickDetail'

/**
 * 지도 공통 «겹친 레이어 선택 목록»(기본 모달)을 기능 쪽에서 직접 열 때 쓰는 이벤트.
 * 자체 벡터 마커(사진,동영상 등)처럼 지도 클릭 식별에 잡히지 않는 점이 겹쳤을 때 사용한다.
 */
export const LAYER_CLICK_DETAIL_OPEN_EVENT = 'ggnr:layer-click-detail-open'

export type LayerClickDetailOpenPayload = {
  popup: IdentifyPopupState
  anchor: LayerClickScreenAnchor | null
}

export function openLayerClickDetailFromIdentify(
  popup: IdentifyPopupState,
  anchor?: LayerClickScreenAnchor | null
): void {
  if (typeof window === 'undefined') return
  window.dispatchEvent(
    new CustomEvent<LayerClickDetailOpenPayload>(LAYER_CLICK_DETAIL_OPEN_EVENT, {
      detail: { popup, anchor: anchor ?? null },
    })
  )
}
