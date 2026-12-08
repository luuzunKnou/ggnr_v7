/** 내 정보 승인요청 — 휴지통으로 현재 목록에서 숨기고 지난 알림으로 보냄 (신청 자체는 삭제하지 않음) */

const DISMISS_KEY = 'ggnr.proto.shootingInbox.dismissed'
const PAST_GONE_KEY = 'ggnr.proto.shootingInbox.pastGone'
export const SHOOTING_INBOX_CHANGED_EVENT = 'ggnr-proto-shooting-inbox-changed'

const EMPTY = new Set<string>()

let dismissed: Set<string> | null = null
let pastGone: Set<string> | null = null

function loadIds(key: string): Set<string> {
  if (typeof window === 'undefined') return new Set()
  try {
    const raw = window.localStorage.getItem(key)
    const parsed = raw ? (JSON.parse(raw) as unknown) : []
    if (!Array.isArray(parsed)) return new Set()
    return new Set(parsed.map((v) => String(v ?? '').trim()).filter(Boolean))
  } catch {
    return new Set()
  }
}

function saveIds(key: string, ids: Set<string>) {
  if (typeof window === 'undefined') return
  window.localStorage.setItem(key, JSON.stringify([...ids]))
}

function emit() {
  if (typeof window === 'undefined') return
  window.dispatchEvent(new CustomEvent(SHOOTING_INBOX_CHANGED_EVENT))
}

export function getDismissedShootingIds(): Set<string> {
  if (typeof window === 'undefined') return EMPTY
  if (!dismissed) dismissed = loadIds(DISMISS_KEY)
  return dismissed
}

export function getPastGoneShootingIds(): Set<string> {
  if (typeof window === 'undefined') return EMPTY
  if (!pastGone) pastGone = loadIds(PAST_GONE_KEY)
  return pastGone
}

export function subscribeShootingInbox(onChange: () => void) {
  if (typeof window === 'undefined') return () => undefined
  window.addEventListener(SHOOTING_INBOX_CHANGED_EVENT, onChange)
  window.addEventListener('storage', onChange)
  return () => {
    window.removeEventListener(SHOOTING_INBOX_CHANGED_EVENT, onChange)
    window.removeEventListener('storage', onChange)
  }
}

export function dismissShootingInbox(id: string) {
  const key = String(id ?? '').trim()
  if (!key) return
  const prev = getDismissedShootingIds()
  if (prev.has(key)) return
  const next = new Set(prev)
  next.add(key)
  dismissed = next
  saveIds(DISMISS_KEY, next)
  emit()
}

/** 지난 알림에서 휴지통 — 현재·지난 목록 모두에서 숨김 */
export function removeShootingInboxPast(id: string) {
  const key = String(id ?? '').trim()
  if (!key) return
  const prevDismissed = getDismissedShootingIds()
  if (!prevDismissed.has(key)) {
    const nextDismissed = new Set(prevDismissed)
    nextDismissed.add(key)
    dismissed = nextDismissed
    saveIds(DISMISS_KEY, nextDismissed)
  }
  const prevGone = getPastGoneShootingIds()
  if (prevGone.has(key)) return
  const nextGone = new Set(prevGone)
  nextGone.add(key)
  pastGone = nextGone
  saveIds(PAST_GONE_KEY, nextGone)
  emit()
}
