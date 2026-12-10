/** 브라우저 새로고침(F5·Ctrl+R) 여부 — 사이드 패널 URL 복원 차단용 */
export function isBrowserReload(): boolean {
  if (typeof window === 'undefined') return false
  try {
    const nav = performance.getEntriesByType('navigation')[0] as
      | PerformanceNavigationTiming
      | undefined
    if (nav?.type === 'reload') return true
  } catch {
    /* ignore */
  }
  return false
}

/** 새로고침 시 URL에서 제거할 지도 패널 관련 쿼리 */
export const MAP_PANEL_RELOAD_CLEAR_KEYS = ['opened', 'dataTable', 'dataKey'] as const
