/** 업무 알림 인메모리 저장 — OpenLayers/더미지도 코드와 분리 (인덱스 페이지에서도 안전) */

export type ProtoNotifItem = {
  id: string
  category: '만료임박' | '미납임박' | '위치없음' | '공사알림' | '경보' | '데이터요청'
  title: string
  name: string
  listKey?: string
  read: boolean
  important: boolean
  target: 'ledger' | 'fee' | 'aerial' | 'dataRequest' | 'dataRequestApprove'
  targetId: string
  notifKey?: string
  systemScope?: string
  /** 열 패널 ser_eng (메뉴 소속·이동용) */
  serEng?: string
}

export const PROTO_NOTIFS: ProtoNotifItem[] = []

export const PROTO_NOTIF_CHANGED_EVENT = 'ggnr-proto-notifs-changed'

const PAST_STORAGE_KEY = 'ggnr.proto.bizNotif.past'
const PAST_GONE_KEY = 'ggnr.proto.bizNotif.pastGone'

let protoNotifItems: ProtoNotifItem[] = [...PROTO_NOTIFS]
let protoPastNotifItems: ProtoNotifItem[] | null = null
let pastGoneKeys: Set<string> | null = null

function emitNotifsChanged() {
  if (typeof window !== 'undefined') {
    queueMicrotask(() => {
      window.dispatchEvent(new CustomEvent(PROTO_NOTIF_CHANGED_EVENT))
    })
  }
}

function notifKeyOf(item: ProtoNotifItem): string {
  return String(item.notifKey || item.id).trim()
}

function loadPastGone(): Set<string> {
  if (typeof window === 'undefined') return new Set()
  try {
    const raw = window.localStorage.getItem(PAST_GONE_KEY)
    const parsed = raw ? (JSON.parse(raw) as unknown) : []
    if (!Array.isArray(parsed)) return new Set()
    return new Set(parsed.map((v) => String(v ?? '').trim()).filter(Boolean))
  } catch {
    return new Set()
  }
}

function savePastGone(ids: Set<string>) {
  if (typeof window === 'undefined') return
  window.localStorage.setItem(PAST_GONE_KEY, JSON.stringify([...ids]))
}

function loadPastItems(): ProtoNotifItem[] {
  if (typeof window === 'undefined') return []
  try {
    const raw = window.localStorage.getItem(PAST_STORAGE_KEY)
    const parsed = raw ? (JSON.parse(raw) as unknown) : []
    if (!Array.isArray(parsed)) return []
    return parsed.filter((v) => v && typeof v === 'object') as ProtoNotifItem[]
  } catch {
    return []
  }
}

function savePastItems(items: ProtoNotifItem[]) {
  if (typeof window === 'undefined') return
  window.localStorage.setItem(PAST_STORAGE_KEY, JSON.stringify(items))
}

function ensurePastLoaded() {
  if (protoPastNotifItems != null) return
  const gone = loadPastGone()
  pastGoneKeys = gone
  protoPastNotifItems = loadPastItems().filter((n) => {
    const key = notifKeyOf(n)
    return key && !gone.has(key)
  })
}

function getPastGone(): Set<string> {
  ensurePastLoaded()
  return pastGoneKeys ?? new Set()
}

export function getProtoNotifs(): ProtoNotifItem[] {
  return protoNotifItems
}

export function getProtoPastNotifs(): ProtoNotifItem[] {
  ensurePastLoaded()
  return protoPastNotifItems ?? []
}

export function getArchivedBizNotifKeys(): Set<string> {
  ensurePastLoaded()
  const keys = new Set<string>()
  for (const item of protoPastNotifItems ?? []) {
    const key = notifKeyOf(item)
    if (key) keys.add(key)
  }
  for (const key of getPastGone()) keys.add(key)
  return keys
}

/** 휴지통 — 현재 목록에서 빼고 지난 알림으로 이관 (서버 삭제 아님) */
export function archiveProtoNotifs(items: ProtoNotifItem[]) {
  ensurePastLoaded()
  if (items.length === 0) return
  const gone = getPastGone()
  const seen = new Set((protoPastNotifItems ?? []).map(notifKeyOf))
  const next = [...(protoPastNotifItems ?? [])]
  for (const item of items) {
    const key = notifKeyOf(item)
    if (!key || gone.has(key) || seen.has(key)) continue
    seen.add(key)
    next.unshift({ ...item, read: true })
  }
  if (next.length === (protoPastNotifItems ?? []).length) return
  protoPastNotifItems = next
  savePastItems(next)
  emitNotifsChanged()
}

/** 지난 알림에서 휴지통 — 지난·현재 모두에서 숨김 */
export function removeProtoPastNotifs(items: ProtoNotifItem[]) {
  ensurePastLoaded()
  const drop = new Set(items.map(notifKeyOf).filter(Boolean))
  if (drop.size === 0) return
  const gone = new Set(getPastGone())
  for (const key of drop) gone.add(key)
  pastGoneKeys = gone
  savePastGone(gone)
  const next = (protoPastNotifItems ?? []).filter((n) => !drop.has(notifKeyOf(n)))
  protoPastNotifItems = next
  savePastItems(next)
  emitNotifsChanged()
}

export function setProtoNotifs(items: ProtoNotifItem[]) {
  const archived = getArchivedBizNotifKeys()
  const filtered =
    archived.size === 0
      ? items
      : items.filter((n) => !archived.has(notifKeyOf(n)))
  if (filtered === protoNotifItems) return
  // 참조 동일해도 내용이 같으면 스킵
  if (
    filtered.length === protoNotifItems.length &&
    filtered.every((n, i) => notifKeyOf(n) === notifKeyOf(protoNotifItems[i]!))
  ) {
    protoNotifItems = filtered
    return
  }
  protoNotifItems = filtered
  emitNotifsChanged()
}

export function hasProtoUnreadNotifications(): boolean {
  return protoNotifItems.some((n) => !n.read)
}
