/** 하수악취 V2 조치내역 — 메뉴·opened 키 (민원 관리와 같은 기능·UI) */

export const ODOR_ACTION_V2_OPENED_KEY = 'odorActionV2'
export const ODOR_ACTION_V2_SER_ENG = 'odorActionV2'

export const ODOR_ACTION_OPENED_KEY = ODOR_ACTION_V2_OPENED_KEY
export const ODOR_ACTION_SER_ENG = ODOR_ACTION_V2_SER_ENG

/** 첨부 file_data 레이어 세그먼트 */
export const ODOR_ACTION_FILE_LAYER = 'act'

/** 조치 유형 */
export const ODOR_ACTION_TYPE_OPTIONS = ['민원 조치', '현장 조사'] as const

/** 이력 상태 — 점검 대신 지연 */
export const ODOR_ACTION_HISTORY_STATE_OPTIONS = [
  '접수',
  '처리중',
  '지연',
  '완료',
] as const

export const ODOR_ACTION_PANEL_DEFAULT_WIDTH = 420
export const ODOR_ACTION_PANEL_MIN_WIDTH = 340
export const ODOR_ACTION_PANEL_MAX_WIDTH = 560

/** 목업 id(ac-1) → 첨부·이력용 숫자 키 */
export function odorActionNumericKey(id: string): number {
  const m = id.match(/(\d+)$/)
  if (m) {
    const n = Number(m[1])
    if (Number.isInteger(n) && n > 0) return n
  }
  let h = 0
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0
  return h > 0 ? h : 1
}
