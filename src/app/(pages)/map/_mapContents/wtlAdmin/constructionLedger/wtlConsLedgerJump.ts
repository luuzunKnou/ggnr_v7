'use client'

type LedgerKind = 'wtl' | 'swl'
type PendingJump = { kind: LedgerKind; consCode: string }

export const CONS_LEDGER_JUMP_EVENT = 'ggnr-cons-ledger-jump'
/** 레이어 상세 저장 후 — 열린 공사대장 목록의 해당 행 속성만 DB에서 다시 맞춤 */
export const CONS_LEDGER_ROW_REFRESH_EVENT = 'ggnr-cons-ledger-row-refresh'

let pendingJump: PendingJump | null = null

/** 지도 설명 모달 «조회» — 공사대장이 열린 뒤 해당 공사 행을 고른다 */
export function requestConsLedgerJump(kind: LedgerKind, consCode: string) {
  const code = consCode.trim()
  if (!code) return
  pendingJump = { kind, consCode: code }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent(CONS_LEDGER_JUMP_EVENT, { detail: { kind, consCode: code } })
    )
  }
}

export function peekPendingConsLedgerJump(kind: LedgerKind): string | null {
  if (!pendingJump || pendingJump.kind !== kind) return null
  return pendingJump.consCode
}

export function clearPendingConsLedgerJump(kind: LedgerKind) {
  if (pendingJump?.kind === kind) pendingJump = null
}

export function requestConsLedgerRowRefresh(kind: LedgerKind, consCode: string) {
  const code = consCode.trim()
  if (!code || typeof window === 'undefined') return
  window.dispatchEvent(
    new CustomEvent(CONS_LEDGER_ROW_REFRESH_EVENT, { detail: { kind, consCode: code } })
  )
}

export function consLedgerOpenedKey(kind: LedgerKind): string {
  return kind === 'swl' ? 'swlConstructionLedger' : 'wtlConstructionLedger'
}

export function consLedgerSystemKey(kind: LedgerKind): string {
  return kind === 'swl' ? 'swlAdmin' : 'wtlAdmin'
}
