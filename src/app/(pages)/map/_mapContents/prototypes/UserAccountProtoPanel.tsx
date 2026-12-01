'use client'

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type RefObject,
} from 'react'
import { createPortal } from 'react-dom'
import { signOut, useSession } from 'next-auth/react'
import { useSearchParams } from 'next/navigation'
import { ChevronDown, ChevronUp, LogOut, Mail, Phone, Trash2, User, X } from 'lucide-react'
import { call } from '@/lib/api'
import { withBasePathNav } from '@/lib/basePath'
import { cn } from '@/lib/utils'
import {
  dismissBizNotif,
  markBizNotifRead,
  PROTO_NOTIF_CHANGED_EVENT,
  refreshBizNotifs,
} from '../bizNotif/bizNotifClient'
import {
  getProtoNotifs,
  getProtoPastNotifs,
  hasProtoUnreadNotifications,
  removeProtoPastNotifs,
  type ProtoNotifItem,
} from '../bizNotif/bizNotifStore'
import { UserAccountMoreTab } from './UserAccountMoreTab'
import { useMyShootingRequests } from '../shootingRequest/MyShootingRequestTab'
import type { ShootingRequestDraft } from '../shootingRequest/shootingRequestMockData'
import {
  dismissShootingInbox,
  getDismissedShootingIds,
  getPastGoneShootingIds,
  removeShootingInboxPast,
  subscribeShootingInbox,
} from '../shootingRequest/shootingInboxArchive'
import { useShootingRequestUiEnabled } from '../shootingRequest/useShootingRequestUiEnabled'

/** 프로토 내 정보 패널 — 높이 고정, 공통은 한 줄 */
const PANEL_SHELL_ROUND = 'rounded-[8px]'
const USER_ACCOUNT_PANEL_HEIGHT = 'h-[570px]'
const PANEL_ROUND = 'rounded-sm'
const BUBBLE_ROUND = 'rounded-[2px]'
const TEXT_BODY = 'text-xs'
const ACCENT = '#0f91b2'
const DIVIDER = 'border-b border-[#e7e7e7]'

/** 더보기 — 즐겨찾기·검색·시스템별 기능 */
export const SHOW_USER_ACCOUNT_MORE_TAB = true

type MyProfileView = {
  usrId: string
  name: string
  dept: string
  phone: string
  email: string
}

function chipDeptLabel(usrId: string, dept: string): string {
  if (usrId === 'su') return '시스템'
  return dept
}

function profileFromSession(session: ReturnType<typeof useSession>['data']): MyProfileView {
  const usrId = String(session?.user?.id ?? '').trim()
  const name = String(session?.user?.name ?? '').trim() || usrId || '사용자'
  return {
    usrId,
    name,
    dept: chipDeptLabel(usrId, ''),
    phone: '',
    email: '',
  }
}

/** 전체 막에서 내 정보 칸만 빼, 알림·촬영요청·바로가기 설정 단추가 눌리게 함 */
function overlayClipExcludingRect(rect: { left: number; top: number; right: number; bottom: number } | null) {
  if (!rect) return undefined
  return `polygon(evenodd, 0px 0px, 100vw 0px, 100vw 100vh, 0px 100vh, 0px 0px, ${rect.left}px ${rect.top}px, ${rect.left}px ${rect.bottom}px, ${rect.right}px ${rect.bottom}px, ${rect.right}px ${rect.top}px, ${rect.left}px ${rect.top}px)`
}

type Props = {
  open: boolean
  onClose: () => void
  onOpenLedger: (item: ProtoNotifItem) => void
  onOpenFee: (item: ProtoNotifItem) => void
  onOpenMissingGeom?: (item: ProtoNotifItem) => void
  /** 내 촬영요청 행 선택 시 (신청서 모달 등) */
  onSelectShootingRequest?: (id: string) => void
  /** 요약에서 승인요청을 누르면 촬영요청 목록으로 */
  onOpenApprovals?: () => void
  /** 패널 위치·크기 클래스 (기본: 지도 좌측 사이드바 옆) */
  panelClassName?: string
  /** 레거시 — 알림을 패널 안에 넣으면서 사용하지 않음 */
  sideModalClassName?: string
}

export function UserAccountProtoPanel({
  open,
  onClose,
  onOpenLedger,
  onOpenFee,
  onOpenMissingGeom,
  onSelectShootingRequest,
  onOpenApprovals: _onOpenApprovals,
  panelClassName,
  sideModalClassName: _sideModalClassName,
}: Props) {
  const { data: session, status } = useSession()
  const searchParams = useSearchParams()
  const system = String(searchParams.get('system') ?? '').trim()
  const shootingUiEnabled = useShootingRequestUiEnabled()
  const [notifItems, setNotifItemsLocal] = useState(getProtoNotifs)
  const [pastNotifItems, setPastNotifItems] = useState(getProtoPastNotifs)
  const [showPastInbox, setShowPastInbox] = useState(false)
  const [profile, setProfile] = useState<MyProfileView>(() => profileFromSession(null))
  const [profileLoading, setProfileLoading] = useState(false)
  const shootingRows = useMyShootingRequests(shootingUiEnabled && open)
  const panelRef = useRef<HTMLDivElement>(null)
  const [panelHeightPx, setPanelHeightPx] = useState<number | null>(null)
  const [panelRect, setPanelRect] = useState<{
    left: number
    top: number
    right: number
    bottom: number
  } | null>(null)
  const overlayClipPath = overlayClipExcludingRect(panelRect)

  useLayoutEffect(() => {
    if (!open) {
      setPanelHeightPx(null)
      setPanelRect(null)
      return
    }
    const el = panelRef.current
    if (!el) return
    const sync = () => {
      const r = el.getBoundingClientRect()
      setPanelHeightPx(Math.round(r.height))
      setPanelRect({ left: r.left, top: r.top, right: r.right, bottom: r.bottom })
    }
    sync()
    const ro = new ResizeObserver(sync)
    ro.observe(el)
    window.addEventListener('resize', sync)
    window.visualViewport?.addEventListener('resize', sync)
    return () => {
      ro.disconnect()
      window.removeEventListener('resize', sync)
      window.visualViewport?.removeEventListener('resize', sync)
    }
  }, [open])

  useEffect(() => {
    if (!open) setShowPastInbox(false)
  }, [open])

  useEffect(() => {
    if (!open || status === 'loading') return
    let cancelled = false
    void call('', 'POST', { service: 'configService', action: 'getSystemList', params: {} })
      .then((res) => {
        if (cancelled) return
        const data = res?.data ?? res
        const systems = Array.isArray(data?.systems) ? data.systems : []
        const serviceList =
          systems.find((s: { sys_key?: string }) => String(s?.sys_key ?? '').trim() === system)
            ?.serviceList ?? null
        void refreshBizNotifs({
          system: system || null,
          serviceList: system && Array.isArray(serviceList) ? serviceList : null,
        })
      })
      .catch(() => {
        if (!cancelled) void refreshBizNotifs({ system: system || null })
      })
    return () => {
      cancelled = true
    }
  }, [open, session?.user?.id, status, system])

  useEffect(() => {
    const sync = () => {
      setNotifItemsLocal(getProtoNotifs())
      setPastNotifItems(getProtoPastNotifs())
    }
    window.addEventListener(PROTO_NOTIF_CHANGED_EVENT, sync)
    return () => window.removeEventListener(PROTO_NOTIF_CHANGED_EVENT, sync)
  }, [])

  useEffect(() => {
    if (!open) return
    let cancelled = false
    setProfileLoading(true)
    void call('', 'POST', {
      service: 'usrService',
      action: 'getMyProfile',
      params: {},
    })
      .then((res) => {
        if (cancelled) return
        const payload = (res?.data ?? res) as {
          success?: boolean
          data?: MyProfileView
        }
        if (payload?.success && payload.data) {
          const data = payload.data
          const usrId = String(data.usrId ?? '').trim()
          setProfile({ ...data, dept: chipDeptLabel(usrId, data.dept) })
          return
        }
        setProfile(profileFromSession(session))
      })
      .catch(() => {
        if (!cancelled) setProfile(profileFromSession(session))
      })
      .finally(() => {
        if (!cancelled) setProfileLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [open, session])

  const handleLogout = useCallback(async () => {
    await signOut({ redirect: false })
    window.location.assign(withBasePathNav('/'))
  }, [])

  const handleDismissNotif = useCallback((item: ProtoNotifItem) => {
    void dismissBizNotif(item)
  }, [])

  const handleMarkNotifRead = useCallback((item: ProtoNotifItem) => {
    void markBizNotifRead(item)
  }, [])

  if (!open) return null

  return createPortal(
    <>
      <button
        type="button"
        className="fixed inset-0 z-[80] cursor-default bg-transparent"
        aria-label="내 정보 닫기"
        onClick={onClose}
      />
      <div
        ref={panelRef}
        className={cn(
          'fixed bottom-[7px] z-[90] flex w-[340px] flex-col overflow-hidden border border-[#e7e7e7] bg-white shadow-2xl',
          USER_ACCOUNT_PANEL_HEIGHT,
          PANEL_SHELL_ROUND,
          panelClassName ?? 'left-[72px]'
        )}
        role="dialog"
        aria-label="내 정보"
      >
        <PanelHeader onClose={onClose} />
        <ProfileSection profile={profile} loading={profileLoading} onLogout={handleLogout} />
        <InlineInbox
          showPast={showPastInbox}
          onTogglePast={() => setShowPastInbox((v) => !v)}
          shootingEnabled={shootingUiEnabled}
          shootingRows={shootingRows}
          notifItems={showPastInbox ? pastNotifItems : notifItems}
          onSelectShooting={(id) => onSelectShootingRequest?.(id)}
          onDismissNotif={
            showPastInbox
              ? (item) => removeProtoPastNotifs([item])
              : handleDismissNotif
          }
          onMarkRead={handleMarkNotifRead}
          onOpenLedger={onOpenLedger}
          onOpenFee={onOpenFee}
          onOpenMissingGeom={onOpenMissingGeom}
        />
        {SHOW_USER_ACCOUNT_MORE_TAB ? (
          <div className="flex shrink-0 flex-col">
            <UserAccountMoreTab
              onClosePanel={onClose}
              matchHeightPx={panelHeightPx}
              overlayClipPath={overlayClipPath}
            />
          </div>
        ) : null}
      </div>
    </>,
    document.body
  )
}

function notifRowLabel(item: ProtoNotifItem): { title: string; kind: string } {
  if (item.category === '위치없음') {
    return { title: item.name || '—', kind: '사진·동영상' }
  }
  if (item.category === '경보') {
    return { title: item.title || item.name || '—', kind: item.listKey || '경보' }
  }
  if (item.listKey) {
    const matched = item.name.match(/^(\S+)\s+(\S+)\s+(.+)$/)
    if (matched) return { title: matched[3], kind: item.listKey }
    return { title: item.name, kind: item.listKey }
  }
  const matched = item.name.match(/^(\S+)\s+(\S+)\s+(.+)$/)
  if (matched) return { title: matched[3], kind: matched[2] }
  return { title: item.name, kind: '—' }
}

function InboxSummaryBar({
  count,
  onClearAll,
  pastOn,
  onTogglePast,
}: {
  count: number
  onClearAll: () => void
  pastOn: boolean
  onTogglePast: () => void
}) {
  return (
    <div className="flex h-10 shrink-0 items-center justify-end gap-[10px] border-b border-[#e7e7e7] bg-white px-[10px]">
      <div className="flex min-w-0 flex-1 items-center justify-between">
        <p className="text-[10px] leading-none text-[#8a8a8a]">
          총 <span className="text-[#1a1a1a]">{count}</span>건
        </p>
        <button
          type="button"
          onClick={onClearAll}
          disabled={count === 0}
          className="px-1 text-[10px] leading-none text-[#8a8a8a] hover:text-[#1a1a1a] disabled:pointer-events-none disabled:opacity-40"
        >
          모두 지우기
        </button>
      </div>
      <PastInboxToggle on={pastOn} onToggle={onTogglePast} />
    </div>
  )
}

function PastInboxToggle({ on, onToggle }: { on: boolean; onToggle: () => void }) {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-pressed={on}
      title={on ? '처리 중인 알림 보기' : '지난 알림 보기'}
      className={cn(
        'inline-flex h-7 shrink-0 cursor-pointer items-center justify-center rounded-[2px] border px-[6px] text-[10px] font-medium leading-none',
        on
          ? 'border-[#0f91b2] bg-[rgba(199,233,242,0.62)] font-medium text-[#0f91b2]'
          : 'border-[#e3e3e3] text-[#0f91b2] hover:bg-muted/40'
      )}
    >
      지난 알림
    </button>
  )
}

function InboxGroupHeader({
  prefix,
  accent,
  count,
  expanded,
  onToggle,
  accentClass,
}: {
  prefix: string
  accent: string
  count: number
  expanded: boolean
  onToggle: () => void
  accentClass: string
}) {
  return (
    <button
      type="button"
      className="flex w-full items-center justify-between border-b border-[#e3e3e3] bg-white px-[10px] py-1 text-left hover:bg-[#fafafa]"
      onClick={onToggle}
      aria-expanded={expanded}
    >
      <p className="min-w-0 flex-1 truncate text-[12px] text-[#696969]">
        {prefix}
        <span className={cn('font-medium', accentClass)}>{accent}</span>
        이 <span className={cn('font-medium tabular-nums', accentClass)}>{count}</span>건 있습니다
      </p>
      {expanded ? (
        <ChevronUp className="h-3.5 w-3.5 shrink-0 text-[#8a8a8a]" />
      ) : (
        <ChevronDown className="h-3.5 w-3.5 shrink-0 text-[#8a8a8a]" />
      )}
    </button>
  )
}

function InboxItemRow({
  title,
  kind,
  onOpen,
  onDelete,
}: {
  title: string
  kind: string
  onOpen: () => void
  onDelete?: () => void
}) {
  return (
    <div className="flex h-[30px] items-center justify-between border-b border-[#e7e7e7] bg-[#fafafa] px-[10px] py-1.5">
      <button
        type="button"
        className="flex min-w-0 flex-1 items-center gap-[5px] text-left"
        onClick={onOpen}
        title={`${title} | ${kind}`}
      >
        <span className="truncate text-[10px] text-[#8a8a8a]">{title}</span>
        <span className="h-[9px] w-px shrink-0 bg-[#e3e3e3]" aria-hidden />
        <span className="shrink-0 text-[10px] text-[#8a8a8a]">{kind}</span>
      </button>
      {onDelete ? (
        <button
          type="button"
          className="shrink-0 p-0.5 text-[#8a8a8a] hover:text-black"
          onClick={onDelete}
          aria-label="삭제"
        >
          <Trash2 className="h-3.5 w-3.5" />
        </button>
      ) : (
        <Trash2 className="h-3.5 w-3.5 shrink-0 text-[#8a8a8a]" aria-hidden />
      )}
    </div>
  )
}

function InlineInbox({
  showPast,
  onTogglePast,
  shootingEnabled,
  shootingRows,
  notifItems,
  onSelectShooting,
  onDismissNotif,
  onMarkRead,
  onOpenLedger,
  onOpenFee,
  onOpenMissingGeom,
}: {
  showPast: boolean
  onTogglePast: () => void
  shootingEnabled: boolean
  shootingRows: ShootingRequestDraft[]
  notifItems: ProtoNotifItem[]
  onSelectShooting: (id: string) => void
  onDismissNotif: (item: ProtoNotifItem) => void
  onMarkRead: (item: ProtoNotifItem) => void
  onOpenLedger: (item: ProtoNotifItem) => void
  onOpenFee: (item: ProtoNotifItem) => void
  onOpenMissingGeom?: (item: ProtoNotifItem) => void
}) {
  const dismissedShooting = useSyncExternalStore(
    subscribeShootingInbox,
    getDismissedShootingIds,
    getDismissedShootingIds
  )
  const pastGoneShooting = useSyncExternalStore(
    subscribeShootingInbox,
    getPastGoneShootingIds,
    getPastGoneShootingIds
  )
  const shootingList = useMemo(
    () =>
      shootingEnabled
        ? shootingRows
            .filter((row) => {
              if (pastGoneShooting.has(row.id)) return false
              if (showPast) {
                return row.status === 'registered' || dismissedShooting.has(row.id)
              }
              return row.status !== 'registered' && !dismissedShooting.has(row.id)
            })
            .sort((a, b) => b.submittedAt.localeCompare(a.submittedAt))
        : [],
    [dismissedShooting, pastGoneShooting, shootingEnabled, shootingRows, showPast]
  )
  const geomList = useMemo(() => notifItems.filter((n) => n.category === '위치없음'), [notifItems])
  const alertList = useMemo(() => notifItems.filter((n) => n.category === '경보'), [notifItems])
  const expiryList = useMemo(() => notifItems.filter((n) => n.category === '만료임박'), [notifItems])
  const feeList = useMemo(() => notifItems.filter((n) => n.category === '미납임박'), [notifItems])
  const consList = useMemo(() => notifItems.filter((n) => n.category === '공사알림'), [notifItems])

  const [openKeys, setOpenKeys] = useState<Record<string, boolean>>({
    shooting: true,
    geom: true,
  })

  const toggle = (key: string) => {
    setOpenKeys((prev) => ({ ...prev, [key]: !prev[key] }))
  }

  const openNotif = (item: ProtoNotifItem) => {
    // 위치 없는 파일은 위치를 넣을 때까지 현재 알림에 남김. 읽음만으로 빼지 않음
    if (item.category !== '위치없음') onMarkRead(item)
    if (item.target === 'fee') onOpenFee(item)
    else if (item.target === 'aerial') onOpenMissingGeom?.(item)
    else onOpenLedger(item)
  }

  const groups: {
    key: string
    prefix: string
    accent: string
    count: number
    accentClass: string
    rows: { id: string; title: string; kind: string; onOpen: () => void; onDelete?: () => void }[]
  }[] = []

  if (shootingEnabled) {
    groups.push({
      key: 'shooting',
      prefix: '무인비행장치 촬영 신청서 ',
      accent: '승인요청',
      count: shootingList.length,
      accentClass: 'text-[#0f91b2]',
      rows: shootingList.map((row) => ({
        id: row.id,
        title: row.purpose || '촬영 신청서',
        kind: '촬영 신청서',
        onOpen: () => onSelectShooting(row.id),
        onDelete: () =>
          showPast ? removeShootingInboxPast(row.id) : dismissShootingInbox(row.id),
      })),
    })
  }
  groups.push({
    key: 'geom',
    prefix: '위치가 없는 사진·동영상 ',
    accent: '알림',
    count: geomList.length,
    accentClass: 'text-[#c70036]',
    rows: geomList.map((item) => {
      const lab = notifRowLabel(item)
      return {
        id: item.id,
        title: lab.title,
        kind: lab.kind,
        onOpen: () => openNotif(item),
        onDelete: () => onDismissNotif(item),
      }
    }),
  })
  const extraBiz: { key: string; list: ProtoNotifItem[]; prefix: string; accent: string }[] = [
    { key: 'alert', list: alertList, prefix: '처리 대기 중인 ', accent: '경보' },
    { key: 'expiry', list: expiryList, prefix: '처리 대기 중인 ', accent: '점용 만료임박' },
    { key: 'fee', list: feeList, prefix: '처리 대기 중인 ', accent: '점사용료 미납임박' },
    { key: 'cons', list: consList, prefix: '처리 대기 중인 ', accent: '공사알림' },
  ]
  for (const g of extraBiz) {
    if (g.list.length === 0) continue
    groups.push({
      key: g.key,
      prefix: g.prefix,
      accent: g.accent,
      count: g.list.length,
      accentClass: 'text-[#0f91b2]',
      rows: g.list.map((item) => {
        const lab = notifRowLabel(item)
        return {
          id: item.id,
          title: lab.title,
          kind: lab.kind,
          onOpen: () => openNotif(item),
          onDelete: () => onDismissNotif(item),
        }
      }),
    })
  }

  const inboxCount = shootingList.length + notifItems.length
  const clearInbox = () => {
    if (inboxCount === 0) return
    for (const row of shootingList) {
      if (showPast) removeShootingInboxPast(row.id)
      else dismissShootingInbox(row.id)
    }
    for (const item of notifItems) onDismissNotif(item)
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <InboxSummaryBar
        count={inboxCount}
        onClearAll={clearInbox}
        pastOn={showPast}
        onTogglePast={onTogglePast}
      />
      <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden border-b border-[#e3e3e3] bg-[#fafafa] scrollbar-thin">
        {groups.map((group) => {
          const expanded = (openKeys[group.key] ?? false) && group.rows.length > 0
          return (
            <section key={group.key}>
              <InboxGroupHeader
                prefix={group.prefix}
                accent={group.accent}
                count={group.count}
                expanded={expanded}
                onToggle={() => toggle(group.key)}
                accentClass={group.accentClass}
              />
              {expanded
                ? group.rows.map((row) => (
                    <InboxItemRow
                      key={row.id}
                      title={row.title}
                      kind={row.kind}
                      onOpen={row.onOpen}
                      onDelete={row.onDelete}
                    />
                  ))
                : null}
            </section>
          )
        })}
      </div>
    </div>
  )
}

function PanelHeader({ onClose }: { onClose: () => void }) {
  return (
    <div className={cn('flex shrink-0 items-center justify-between gap-2 bg-white px-2.5 py-2', DIVIDER)}>
      <span className="text-[12px] font-semibold text-[#1a1a1a]">내 정보</span>
      <button
        type="button"
        className={cn(
          'flex size-4 shrink-0 items-center justify-center text-muted-foreground hover:bg-muted/50 hover:text-foreground',
          PANEL_ROUND
        )}
        onClick={onClose}
        aria-label="닫기"
      >
        <X className="h-3.5 w-3.5" />
      </button>
    </div>
  )
}

function ProfileSection({
  profile,
  loading,
  onLogout,
}: {
  profile: MyProfileView
  loading: boolean
  onLogout: () => void
}) {
  const phone = profile.phone || '—'
  const email = profile.email || '—'

  return (
    <div className={cn('flex shrink-0 items-start justify-between px-2.5 py-2', DIVIDER)}>
      <div className="flex min-w-0 items-center gap-1.5">
        <div
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[4px] text-white"
          style={{ backgroundColor: ACCENT }}
          aria-hidden
        >
          <User className="h-6 w-6" strokeWidth={1.8} />
        </div>
        <div className="flex min-w-0 flex-col gap-2">
          <div className="flex items-center gap-1.5">
            <p className="truncate text-xs font-medium text-[#1a1a1a]">
              {loading ? '불러오는 중…' : profile.name}
            </p>
            {profile.dept ? (
              <span
                className="inline-flex shrink-0 items-center justify-center rounded-[2px] px-1.5 py-1 text-[10px] font-medium leading-none"
                style={{ backgroundColor: 'rgba(199,233,242,0.62)', color: ACCENT }}
              >
                {profile.dept}
              </span>
            ) : null}
          </div>
          <p className="flex min-w-0 items-center gap-1 text-[8px] text-[#b3b3b3]">
            <Phone className="h-2.5 w-2.5 shrink-0 text-[#8a8a8a]" />
            <span className="tabular-nums">{loading ? '…' : phone}</span>
            <span className="mx-0.5 h-1.5 w-px bg-[#e3e3e3]" aria-hidden />
            <Mail className="h-2.5 w-2.5 shrink-0 text-[#8a8a8a]" />
            <span className="truncate">{loading ? '…' : email}</span>
          </p>
        </div>
      </div>
      <button
        type="button"
        onClick={onLogout}
        className="inline-flex shrink-0 items-center gap-1 rounded-[2px] border border-[#e3e3e3] px-1.5 py-1 text-[10px] text-[#b3b3b3] hover:bg-muted/40"
      >
        <LogOut className="h-2.5 w-2.5" />
        로그아웃
      </button>
    </div>
  )
}


export function ImportantNotifSidebarBubble({
  anchorRef,
}: {
  anchorRef: RefObject<HTMLElement | null>
}) {
  const [mounted, setMounted] = useState(false)
  const [dismissed, setDismissed] = useState(false)
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null)
  const [hasUnread, setHasUnread] = useState(false)

  useEffect(() => {
    setMounted(true)
  }, [])

  useEffect(() => {
    const sync = () => setHasUnread(hasProtoUnreadNotifications())
    sync()
    window.addEventListener(PROTO_NOTIF_CHANGED_EVENT, sync)
    return () => window.removeEventListener(PROTO_NOTIF_CHANGED_EVENT, sync)
  }, [])

  useEffect(() => {
    const dismiss = () => setDismissed(true)
    window.addEventListener('ggnr-proto-user-account-toggle', dismiss)
    window.addEventListener('ggnr-proto-user-account-open-notif', dismiss)
    return () => {
      window.removeEventListener('ggnr-proto-user-account-toggle', dismiss)
      window.removeEventListener('ggnr-proto-user-account-open-notif', dismiss)
    }
  }, [])

  useEffect(() => {
    if (!hasUnread) {
      setDismissed(false)
    }
  }, [hasUnread])

  useEffect(() => {
    if (!mounted || !hasUnread || dismissed) return
    const hideTimer = window.setTimeout(() => setDismissed(true), 3000)
    return () => window.clearTimeout(hideTimer)
  }, [dismissed, hasUnread, mounted])

  useEffect(() => {
    if (!hasUnread || dismissed) {
      setPos(null)
      return
    }

    const update = () => {
      const el = anchorRef.current
      if (!el) return
      const rect = el.getBoundingClientRect()
      setPos({
        top: rect.top + rect.height / 2,
        left: rect.right + 18,
      })
    }

    update()
    window.addEventListener('resize', update)
    window.addEventListener('scroll', update, true)
    const timerId = window.setInterval(update, 400)

    return () => {
      window.removeEventListener('resize', update)
      window.removeEventListener('scroll', update, true)
      window.clearInterval(timerId)
    }
  }, [anchorRef, dismissed, hasUnread])

  if (!mounted || !hasUnread || dismissed || !pos) return null

  return createPortal(
    <div
      className="pointer-events-none fixed z-[250] w-max max-w-[calc(100vw-96px)] -translate-y-1/2"
      style={{ top: pos.top, left: pos.left }}
    >
      <div
        className={cn(
          'pointer-events-auto relative inline-flex max-w-full items-center gap-1.5 border border-rose-200/80 bg-rose-100/95 px-3 py-2 text-rose-800 shadow-lg backdrop-blur-sm',
          BUBBLE_ROUND,
          TEXT_BODY
        )}
      >
        <span
          className={cn(
            'absolute -left-1.5 top-1/2 h-2.5 w-2.5 -translate-y-1/2 rotate-45 border-b border-l border-rose-200/80 bg-rose-100/95',
            BUBBLE_ROUND
          )}
          aria-hidden
        />
        <button
          type="button"
          className="whitespace-nowrap text-left font-medium"
          onClick={() => {
            setDismissed(true)
            window.dispatchEvent(new CustomEvent('ggnr-proto-user-account-open-notif'))
          }}
        >
          읽지 않은 알림이 있습니다
        </button>
        <button
          type="button"
          className={cn('shrink-0 p-0.5 text-rose-600/80 hover:bg-rose-200/70 hover:text-rose-800', BUBBLE_ROUND)}
          onClick={() => setDismissed(true)}
          aria-label="닫기"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>,
    document.body
  )
}

/** @deprecated 상단 중앙 배너 — ImportantNotifSidebarBubble 사용 */
export function ImportantNotifBannerProto({
  onOpenNotif,
}: {
  onOpenNotif: () => void
}) {
  const [show, setShow] = useState(true)
  const unreadImportant = hasProtoUnreadNotifications()

  useEffect(() => {
    if (!unreadImportant) return
    setShow(true)
    const t = window.setTimeout(() => setShow(false), 5000)
    return () => window.clearTimeout(t)
  }, [unreadImportant])

  if (!show || !unreadImportant) return null

  return (
    <div className="fixed left-1/2 top-3 z-[100] flex min-w-[420px] max-w-[min(560px,calc(100vw-48px))] -translate-x-1/2 items-center gap-3 rounded-full border border-rose-200/80 bg-rose-100/95 px-6 py-2.5 text-sm text-rose-800 shadow-md backdrop-blur-sm">
      <button type="button" className="min-w-0 flex-1 text-left font-medium" onClick={onOpenNotif}>
        읽지 않은 알림이 있습니다
      </button>
      <button
        type="button"
        className="shrink-0 rounded-full p-0.5 text-rose-600/80 hover:bg-rose-200/70 hover:text-rose-800"
        onClick={() => setShow(false)}
        aria-label="닫기"
      >
        <X className="h-4 w-4" />
      </button>
    </div>
  )
}

/** @deprecated NotificationProtoModal → UserAccountProtoPanel */
export function NotificationProtoModal(props: Omit<Props, never>) {
  return <UserAccountProtoPanel {...props} />
}

export { hasProtoUnreadNotifications }
