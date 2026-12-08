/**
 * 데이터요청·보안서약 진행 — (완료/전체) 진행바용
 */

export type DataRequestProgressState = {
  done: number
  total: number
  message?: string
  /** true면 분모 미확정 — UI는 숫자 대신 집계 안내 */
  aggregating?: boolean
}

export type DataRequestProgressLine =
  | ({ type: 'progress' } & DataRequestProgressState & { _pad?: string })
  | { type: 'keepalive'; _pad?: string }
  | {
      type: 'done'
      success: boolean
      error?: string
      code?: string
      warning?: string | null
      fileGroupKey?: number
      auth?: string
      immediateDownload?: boolean
    }
  | { type: 'error'; error: string }

/** 관망 SHP 요청 body 기준 총 신청 자료 수(레이어+부가자료) */
export function countWtlNetworkExportItems(body: Record<string, unknown>): number {
  const layerKeys = Array.isArray(body.layerKeys)
    ? body.layerKeys.map((k) => String(k ?? '').trim()).filter(Boolean)
    : []
  const digitalMapFolders = Array.isArray(body.digitalMapFolders)
    ? body.digitalMapFolders.map((n) => String(n ?? '').trim()).filter(Boolean)
    : []
  const backgroundAerialIds = Array.isArray(body.backgroundAerialIds)
    ? body.backgroundAerialIds.map((n) => String(n ?? '').trim()).filter(Boolean)
    : []
  const includeDigitalMap =
    Boolean(body.includeDigitalMap) || digitalMapFolders.length > 0
  const includeBackgroundImage =
    Boolean(body.includeBackgroundImage) || backgroundAerialIds.length > 0

  let total = layerKeys.length
  if (includeDigitalMap) {
    total += digitalMapFolders.length > 0 ? digitalMapFolders.length : 1
  }
  if (includeBackgroundImage) {
    total += backgroundAerialIds.length > 0 ? backgroundAerialIds.length : 1
  }
  return Math.max(1, total)
}

export function clampProgress(
  done: number,
  total: number
): { done: number; total: number } {
  const t = Math.max(1, Math.floor(Number(total) || 1))
  const d = Math.min(t, Math.max(0, Math.floor(Number(done) || 0)))
  return { done: d, total: t }
}
