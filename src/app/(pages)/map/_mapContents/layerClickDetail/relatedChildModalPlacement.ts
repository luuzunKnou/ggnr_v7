/** 현황 행 상세 플로팅 폭 — WtlFacilityRelatedDetailFloating 과 동일 */
export const RELATED_CHILD_MODAL_WIDTH_PX = 420

/** 이력 카드 추가·상세 플로팅 폭 */
export const HISTORY_CARD_MODAL_WIDTH_PX = 480

const EDGE_PAD = 8
const GAP = 8

export type RelatedChildModalPlacement = {
  top: number
  left: number
  /** 우측 배치 시 부모 높이에 맞춰 하단 정렬용 */
  maxHeightPx?: number
}

function defaultChildHeightPx(): number {
  if (typeof window === 'undefined') return 480
  return Math.min(window.innerHeight * 0.7, 480)
}

/**
 * 지도 기본 모달(부모) 기준 — 가능하면 우측(하단 맞춤), 우측 공간 부족 시 위·최대한 우측.
 * 반환값은 자식 모달 좌상단(viewport).
 */
export function computeRelatedChildModalBesideParent(
  parent: DOMRect,
  childW: number = RELATED_CHILD_MODAL_WIDTH_PX,
  childH: number = defaultChildHeightPx()
): RelatedChildModalPlacement {
  const vw = typeof window !== 'undefined' ? window.innerWidth : parent.right
  const vh = typeof window !== 'undefined' ? window.innerHeight : parent.bottom
  const spaceRight = vw - parent.right - EDGE_PAD
  const preferRight = spaceRight >= childW + GAP

  const maxLeft = Math.max(EDGE_PAD, vw - childW - EDGE_PAD)

  if (preferRight) {
    // 부모 높이를 넘지 않게 맞춰 하단을 같게
    const maxH = Math.max(
      120,
      Math.min(Math.round(childH), Math.round(parent.height))
    )
    const left = parent.right + GAP
    const top = parent.bottom - maxH
    const maxTop = Math.max(EDGE_PAD, vh - maxH - EDGE_PAD)
    return {
      left: Math.min(maxLeft, Math.max(EDGE_PAD, left)),
      top: Math.min(maxTop, Math.max(EDGE_PAD, top)),
      maxHeightPx: maxH,
    }
  }

  // 위쪽 + 부모 오른쪽 끝에 맞춰 최대한 우측
  const left = parent.right - childW
  const top = parent.top - childH - GAP
  const maxTop = Math.max(EDGE_PAD, vh - childH - EDGE_PAD)
  return {
    left: Math.min(maxLeft, Math.max(EDGE_PAD, left)),
    top: Math.min(maxTop, Math.max(EDGE_PAD, top)),
  }
}
