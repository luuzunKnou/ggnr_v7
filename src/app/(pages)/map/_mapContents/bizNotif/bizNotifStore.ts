/** 업무 알림 인메모리 저장 — OpenLayers/더미지도 코드와 분리 (인덱스 페이지에서도 안전) */

export type ProtoNotifItem = {
  id: string
  category: '만료임박' | '미납임박' | '위치없음' | '공사알림' | '경보'
  title: string
  name: string
  listKey?: string
  read: boolean
  important: boolean
  target: 'ledger' | 'fee' | 'aerial'
  targetId: string
  notifKey?: string
  systemScope?: string
  /** 열 패널 ser_eng (메뉴 소속·이동용) */
  serEng?: string
}

export const PROTO_NOTIFS: ProtoNotifItem[] = []

export const PROTO_NOTIF_CHANGED_EVENT = 'ggnr-proto-notifs-changed'

let protoNotifItems: ProtoNotifItem[] = [...PROTO_NOTIFS]
let protoPastNotifItems: ProtoNotifItem[] = []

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

export function getProtoNotifs(): ProtoNotifItem[] {
  return protoNotifItems
}

export function getProtoPastNotifs(): ProtoNotifItem[] {
  return protoPastNotifItems
}

export function archiveProtoNotifs(items: ProtoNotifItem[]) {
  if (items.length === 0) return
  const seen = new Set(protoPastNotifItems.map(notifKeyOf))
  const next = [...protoPastNotifItems]
  for (const item of items) {
    const key = notifKeyOf(item)
    if (!key || seen.has(key)) continue
    seen.add(key)
    next.unshift(item)
  }
  if (next.length === protoPastNotifItems.length) return
  protoPastNotifItems = next
  emitNotifsChanged()
}

export function removeProtoPastNotifs(items: ProtoNotifItem[]) {
  const drop = new Set(items.map(notifKeyOf).filter(Boolean))
  if (drop.size === 0) return
  const next = protoPastNotifItems.filter((n) => !drop.has(notifKeyOf(n)))
  if (next.length === protoPastNotifItems.length) return
  protoPastNotifItems = next
  emitNotifsChanged()
}

export function setProtoNotifs(items: ProtoNotifItem[]) {
  if (items === protoNotifItems) return
  protoNotifItems = items
  emitNotifsChanged()
}

export function hasProtoUnreadNotifications(): boolean {
  return protoNotifItems.some((n) => !n.read)
}
