'use client'

import { useMemo, useState } from 'react'
import { ChevronDown, ChevronRight, ChevronUp, Trash2 } from 'lucide-react'
import { cn } from '@/lib/utils'
import { BIZ_NOTIF_WITHIN_DAYS } from '../bizNotif/bizNotifClient'
import type { ProtoNotifItem } from '../bizNotif/bizNotifStore'

const NOTIF_ROW =
  'flex items-center gap-2 border-b border-border/80 py-2 pl-4 pr-3 last:border-b-0 hover:bg-muted/50'
const BTN_CLEAR =
  'shrink-0 rounded-sm px-1.5 py-0.5 text-xs leading-none text-muted-foreground hover:text-black'

function parseNotifListFields(item: ProtoNotifItem): { useName: string; key: string } {
  if (item.category === '위치없음') {
    return { useName: item.name, key: item.listKey || '위치 없음' }
  }
  if (item.category === '경보') {
    return { useName: item.title || item.name, key: item.listKey || item.name || '경보' }
  }
  if (item.listKey) {
    const matched = item.name.match(/^(\S+)\s+(\S+)\s+(.+)$/)
    if (matched) return { useName: matched[3], key: item.listKey }
    return { useName: item.name, key: item.listKey }
  }

  const matched = item.name.match(/^(\S+)\s+(\S+)\s+(.+)$/)
  if (matched) return { useName: matched[3], key: matched[2] }
  return { useName: item.name, key: '—' }
}

type Props = {
  items: ProtoNotifItem[]
  onDismiss: (item: ProtoNotifItem) => void
  onDismissAll: () => void
  onMarkRead: (item: ProtoNotifItem) => void
  onOpenLedger: (item: ProtoNotifItem) => void
  onOpenFee: (item: ProtoNotifItem) => void
  onOpenMissingGeom?: (item: ProtoNotifItem) => void
  /** 내 정보 안쪽 — 상단 총건수 막 숨김 */
  embedded?: boolean
  emptyMessage?: string
}

export function UserAccountProtoNotifTab({
  items,
  onDismiss,
  onDismissAll,
  onMarkRead,
  onOpenLedger,
  onOpenFee,
  onOpenMissingGeom,
  embedded = false,
  emptyMessage = '받은 알림이 없습니다.',
}: Props) {
  const [expiryExpanded, setExpiryExpanded] = useState(true)
  const [feeExpanded, setFeeExpanded] = useState(true)
  const [geomExpanded, setGeomExpanded] = useState(true)
  const [consExpanded, setConsExpanded] = useState(true)
  const [alertExpanded, setAlertExpanded] = useState(true)

  const expiryList = useMemo(
    () => items.filter((item) => item.category === '만료임박'),
    [items]
  )
  const feeList = useMemo(
    () => items.filter((item) => item.category === '미납임박'),
    [items]
  )
  const geomList = useMemo(
    () => items.filter((item) => item.category === '위치없음'),
    [items]
  )
  const consList = useMemo(
    () => items.filter((item) => item.category === '공사알림'),
    [items]
  )
  const alertList = useMemo(
    () => items.filter((item) => item.category === '경보'),
    [items]
  )

  const totalCount =
    expiryList.length + feeList.length + geomList.length + consList.length + alertList.length
  const unreadCount = items.filter((n) => !n.read).length

  const openItem = (item: ProtoNotifItem) => {
    if (item.category !== '위치없음') onMarkRead(item)
    if (item.target === 'fee') onOpenFee(item)
    else if (item.target === 'aerial') onOpenMissingGeom?.(item)
    else onOpenLedger(item)
  }

  const handleDismissAll = () => {
    if (totalCount === 0) return
    onDismissAll()
  }

  const groups = [
    {
      key: 'alert',
      list: alertList,
      summary: `미인지 경보가 ${alertList.length}건입니다`,
      expanded: alertExpanded,
      onToggle: () => setAlertExpanded((prev) => !prev),
    },
    {
      key: 'geom',
      list: geomList,
      summary: `위치가 없는 사진·동영상이 ${geomList.length}건입니다`,
      expanded: geomExpanded,
      onToggle: () => setGeomExpanded((prev) => !prev),
    },
    {
      key: 'expiry',
      list: expiryList,
      summary: embedded
        ? `점용 만료임박이 ${expiryList.length}건입니다`
        : `점용종료일이 ${BIZ_NOTIF_WITHIN_DAYS}일 이내인 건이 ${expiryList.length}건입니다`,
      expanded: expiryExpanded,
      onToggle: () => setExpiryExpanded((prev) => !prev),
    },
    {
      key: 'fee',
      list: feeList,
      summary: embedded
        ? `점사용료 미납임박이 ${feeList.length}건입니다`
        : `납기일이 ${BIZ_NOTIF_WITHIN_DAYS}일 이내인 미납이 ${feeList.length}건입니다`,
      expanded: feeExpanded,
      onToggle: () => setFeeExpanded((prev) => !prev),
    },
    {
      key: 'cons',
      list: consList,
      summary: embedded
        ? `상·하수도 공사대장 공사알림이 ${consList.length}건입니다`
        : `공사 알림이 ${consList.length}건입니다`,
      expanded: consExpanded,
      onToggle: () => setConsExpanded((prev) => !prev),
    },
  ]

  const body = (
    <>
      {groups.map((group) =>
        group.list.length === 0 ? null : (
          <NotifGroup
            key={group.key}
            summary={group.summary}
            expanded={group.expanded}
            onToggle={group.onToggle}
            compact={embedded}
          >
            {group.list.map((item) => (
              <NotifListRow
                key={item.id}
                item={item}
                onOpen={() => openItem(item)}
                onDelete={() => onDismiss(item)}
                compact={embedded}
              />
            ))}
          </NotifGroup>
        )
      )}
    </>
  )

  if (embedded) {
    return (
      <div className="flex h-full min-h-full flex-col bg-white">
        <div className="flex h-8 shrink-0 items-center justify-between border-b border-[#e7e7e7] px-2.5">
          <p className="text-xs text-[#8a8a8a]">
            총 <span className="font-medium tabular-nums text-[#0f91b2]">{totalCount}</span>건
          </p>
          <button
            type="button"
            className="px-1 py-1 text-xs text-[#8a8a8a] hover:text-black"
            onClick={handleDismissAll}
          >
            모두 지우기
          </button>
        </div>
        {totalCount === 0 ? (
          <div className="flex min-h-0 flex-1 items-center justify-center px-3 text-center text-xs text-[#8a8a8a]">
            {emptyMessage}
          </div>
        ) : (
          <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden scrollbar-thin">{body}</div>
        )}
      </div>
    )
  }

  if (totalCount === 0) {
    return (
      <div className="flex min-h-[120px] flex-col items-center justify-center px-3 py-10 text-center text-xs text-muted-foreground">
        받은 알림이 없습니다.
      </div>
    )
  }

  return (
    <>
      <div className="flex shrink-0 items-center justify-between border-b border-border bg-muted/50 px-3 py-2">
        <span className="text-xs text-muted-foreground">
          총 <span className="font-medium tabular-nums text-foreground">{totalCount}</span>건
          {unreadCount > 0 ? (
            <>
              {' '}
              · 미읽음{' '}
              <span className="font-medium tabular-nums text-red-600">{unreadCount}</span>
            </>
          ) : null}
        </span>
        <button type="button" className={BTN_CLEAR} onClick={handleDismissAll}>
          모두 지우기
        </button>
      </div>
      <div className="scrollbar-thin min-h-0 flex-1 divide-y divide-border overflow-y-auto overflow-x-hidden bg-background">
        {body}
      </div>
    </>
  )
}

function NotifGroup({
  summary,
  expanded,
  onToggle,
  children,
  compact = false,
}: {
  summary: string
  expanded: boolean
  onToggle: () => void
  children: React.ReactNode
  compact?: boolean
}) {
  return (
    <section>
      <button
        type="button"
        className={cn(
          'flex w-full items-center justify-between border-b border-[#e7e7e7] text-left hover:bg-muted/30',
          compact ? 'px-2.5 py-1.5' : 'gap-2 bg-background px-3 py-2'
        )}
        onClick={onToggle}
        aria-expanded={expanded}
      >
        <span
          className={cn(
            'min-w-0 flex-1 text-left leading-snug',
            compact ? 'text-xs font-normal text-[#1a1a1a]' : 'text-xs font-medium text-foreground'
          )}
        >
          {summary}
        </span>
        {compact ? (
          expanded ? (
            <ChevronDown className="h-3.5 w-3.5 shrink-0 text-[#8a8a8a]" />
          ) : (
            <ChevronUp className="h-3.5 w-3.5 shrink-0 text-[#8a8a8a]" />
          )
        ) : expanded ? (
          <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground" />
        ) : (
          <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
        )}
      </button>
      {expanded ? (
        <ul className={compact ? 'bg-white' : 'border-t border-border/80 bg-background pb-1'}>{children}</ul>
      ) : null}
    </section>
  )
}

function NotifListRow({
  item,
  onOpen,
  onDelete,
  compact = false,
}: {
  item: ProtoNotifItem
  onOpen: () => void
  onDelete: () => void
  compact?: boolean
}) {
  const { useName, key } = parseNotifListFields(item)

  if (compact) {
    return (
      <li className="flex items-center gap-1.5 border-b border-[#e7e7e7] px-2.5 py-1.5">
        <button
          type="button"
          className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
          onClick={onOpen}
          title={`${useName} | ${key}`}
        >
          <span className="truncate text-xs text-[#8a8a8a]">{useName}</span>
          <span className="h-2 w-px shrink-0 bg-[#e3e3e3]" aria-hidden />
          <span className="shrink-0 truncate text-xs text-[#8a8a8a]">{key}</span>
        </button>
        <button
          type="button"
          className="shrink-0 p-0.5 text-[#8a8a8a] hover:text-black"
          onClick={onDelete}
          aria-label="삭제"
        >
          <Trash2 className="h-3.5 w-3.5" />
        </button>
      </li>
    )
  }

  return (
    <li className={cn(NOTIF_ROW, item.read ? 'bg-sky-50/30' : 'bg-background')}>
      <span
        className={cn(
          'shrink-0 select-none text-base leading-none',
          item.read ? 'text-muted-foreground/40/70' : 'text-muted-foreground'
        )}
        aria-hidden
      >
        ·
      </span>
      <button
        type="button"
        className="flex min-w-0 max-w-[calc(100%-2rem)] shrink items-center gap-1.5 text-left"
        onClick={onOpen}
        title={`${useName} | ${key}`}
      >
        <span
          className={cn(
            'truncate text-xs font-medium leading-snug tracking-tight',
            item.read ? 'text-muted-foreground/80' : 'text-muted-foreground'
          )}
        >
          {useName}
        </span>
        <span className="shrink-0 text-muted-foreground/40" aria-hidden>
          |
        </span>
        <span
          className={cn(
            'shrink-0 truncate text-xs tabular-nums leading-snug',
            item.read ? 'text-muted-foreground/80' : 'text-muted-foreground'
          )}
        >
          {key}
        </span>
      </button>
      <span className="min-w-2 flex-1" aria-hidden />
      <button
        type="button"
        className="shrink-0 rounded-sm p-1 text-muted-foreground hover:text-black"
        onClick={onDelete}
        aria-label="삭제"
      >
        <Trash2 className="h-3.5 w-3.5" />
      </button>
    </li>
  )
}
