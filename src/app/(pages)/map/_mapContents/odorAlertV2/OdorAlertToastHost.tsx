'use client'
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { AlertTriangle, Fan } from 'lucide-react'
import { cn } from '@/lib/utils'
import {
  OdorCommStatusIcon,
  odorCommStatusHex,
} from '@/app/(pages)/(index)/odorPhV2/OdorControlStatusOverview'
import {
  ODOR_LIVE_ACTION_HEX,
  ODOR_LIVE_GRADE_HEX,
  ODOR_LIVE_SEVERITY_HEX,
  odorLiveSeverityColorStyle,
  odorLiveSeverityFromGrade,
  odorLiveSeverityLabel,
} from '@/app/(pages)/(index)/odorPhV2/odorLiveStatusColors'
import {
  getOdorV2Station,
  type OdorGrade,
} from '@/app/(pages)/(index)/odorPhV2/odorPhDashboardMock'
import { useMapContext } from '@/app/(pages)/map/_mapComponents/MapContext'
import { getAddressFromCoord } from '@/app/(pages)/map/_mapComponents/addressSearch/vworldAddressSearch'
import { pushMockNewOdorAlert, useOdorAlertStore } from './odorAlertStore'
import {
  addLocalBizNotif,
  archiveLocalBizNotifByKey,
} from '../bizNotif/bizNotifClient'
import {
  ODOR_ALERT_V2_NOTIF_OPEN_EVENT,
  odorAlertToNotif,
  odorAlertV2NotifKey,
} from './odorAlertNotif'

const LOGIN_TOAST_KEY = 'odor_alert_v2_login_toast_shown'
/** 주의(3)는 자동으로 사라지고, 심각(4·5)과 요약은 닫거나 확인할 때까지 유지 */
const AUTO_HIDE_MS = 8000
const MAX_TOASTS = 4

/** YYYY-MM-DD HH:mm:ss */
function formatToastDateTime(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`
}

/** 좌표 → 도로명주소 캐시 (지점당 1회만 조회) */
const roadAddressCache = new Map<string, string | null>()

/**
 * 센서 좌표의 도로명주소. 조회 전·실패 시 fallback(읍면동)을 반환한다.
 * 도로명이 없으면 지번주소를 쓴다.
 */
function useOdorRoadAddress(
  lon: number | null | undefined,
  lat: number | null | undefined,
  fallback: string
): string {
  const mapContext = useMapContext()
  const apiKey = mapContext?.vworldApiKey ?? ''
  const cacheKey = lon != null && lat != null ? `${lon},${lat}` : ''
  const [address, setAddress] = useState<string | null>(
    cacheKey ? (roadAddressCache.get(cacheKey) ?? null) : null
  )

  useEffect(() => {
    if (!cacheKey || lon == null || lat == null) return
    if (roadAddressCache.has(cacheKey)) {
      setAddress(roadAddressCache.get(cacheKey) ?? null)
      return
    }
    if (!apiKey) return
    let cancelled = false
    void getAddressFromCoord(lon, lat, { apiKey }).then((res) => {
      const text = (res?.road ?? '').trim() || (res?.jibun ?? '').trim() || null
      if (text) roadAddressCache.set(cacheKey, text)
      if (!cancelled) setAddress(text)
    })
    return () => {
      cancelled = true
    }
  }, [cacheKey, lon, lat, apiKey])

  return address || fallback
}

type Toast =
  | { type: 'alert'; id: string; alertId: string }
  | { type: 'summary'; id: string }

type Props = {
  /** odorAdminV2 가 활성일 때만 동작 */
  enabled: boolean
  /** 경보 메뉴 열기 — alertId 가 있으면 해당 경보 행을 선택 */
  onOpenAlertList: (alertId?: string) => void
  /** 목업 단계 — 신규 경보 시뮬 버튼 표시 */
  showSimulateButton?: boolean
}

/**
 * odorAdminV2 전 메뉴 공통 경보 토스트 (목업 스토어 기반).
 * - 로그인(세션 최초) 시 미확인 경보 건수 요약
 * - 스토어에 신규 경보가 추가되면 토스트 표시
 * - 경보가 확인(acked) 처리되면 해당 토스트 자동 제거
 */
export function OdorAlertToastHost({
  enabled,
  onOpenAlertList,
  showSimulateButton = false,
}: Props) {
  const { alerts } = useOdorAlertStore()
  const [toasts, setToasts] = useState<Toast[]>([])
  const seenIdsRef = useRef<Set<string> | null>(null)
  const [mounted, setMounted] = useState(false)

  useEffect(() => {
    setMounted(true)
  }, [])

  useEffect(() => {
    if (!enabled) {
      seenIdsRef.current = null
      setToasts([])
      return
    }
    const unackedCount = alerts.filter((a) => !a.acked).length
    seenIdsRef.current = new Set(alerts.map((a) => a.id))
    try {
      if (sessionStorage.getItem(LOGIN_TOAST_KEY) === '1') return
      sessionStorage.setItem(LOGIN_TOAST_KEY, '1')
    } catch {
      /* ignore */
    }
    if (unackedCount > 0) setToasts([{ type: 'summary', id: 'summary' }])
    // eslint-disable-next-line react-hooks/exhaustive-deps -- 활성화 시점의 스냅샷만 사용
  }, [enabled])

  useEffect(() => {
    const seen = seenIdsRef.current
    if (!enabled || !seen) return
    const fresh = alerts.filter((a) => !seen.has(a.id))
    if (fresh.length === 0) return
    fresh.forEach((a) => seen.add(a.id))
    /* 토스트는 사라지므로 내 정보 알림 목록에 이력으로 남김 */
    fresh.filter((a) => !a.acked).forEach((a) => addLocalBizNotif(odorAlertToNotif(a)))
    const added: Toast[] = fresh
      .filter((a) => !a.acked)
      .map((a) => ({ type: 'alert', id: `t-${a.id}`, alertId: a.id }))
    if (added.length === 0) return
    setToasts((prev) => [...added.reverse(), ...prev].slice(0, MAX_TOASTS))
  }, [alerts, enabled])

  /* 확인 처리된 경보는 내 정보 «처리 대기» 알림에서 빼고 지난 알림으로 이관 */
  useEffect(() => {
    if (!enabled) return
    alerts.filter((a) => a.acked).forEach((a) => archiveLocalBizNotifByKey(odorAlertV2NotifKey(a.id)))
  }, [alerts, enabled])

  /* 내 정보 알림에서 경보를 누르면 경보 메뉴 열기 */
  useEffect(() => {
    if (!enabled) return
    const open = (e: Event) =>
      onOpenAlertList((e as CustomEvent<{ alertId?: string }>).detail?.alertId)
    window.addEventListener(ODOR_ALERT_V2_NOTIF_OPEN_EVENT, open)
    return () => window.removeEventListener(ODOR_ALERT_V2_NOTIF_OPEN_EVENT, open)
  }, [enabled, onOpenAlertList])

  /* 확인 처리된 경보 토스트 제거 */
  useEffect(() => {
    setToasts((prev) => {
      const next = prev.filter((t) => {
        if (t.type !== 'alert') return true
        const row = alerts.find((a) => a.id === t.alertId)
        return !!row && !row.acked
      })
      return next.length === prev.length ? prev : next
    })
  }, [alerts])

  const dismiss = (id: string) => setToasts((prev) => prev.filter((t) => t.id !== id))

  if (!enabled || !mounted) return null

  /* 지도 레이아웃의 stacking context 밖(body)에 렌더해야 우측 컨트롤 버튼 위에 표시됨 */
  return createPortal(
    <div className="pointer-events-none fixed bottom-4 right-4 z-[10000] flex w-[min(100vw-2rem,340px)] flex-col items-end gap-2">
      {toasts.map((t) =>
        t.type === 'summary' ? (
          <SummaryToast
            key={t.id}
            count={alerts.filter((a) => !a.acked).length}
            onView={() => {
              onOpenAlertList()
              dismiss(t.id)
            }}
            onClose={() => dismiss(t.id)}
          />
        ) : (
          <AlertToast
            key={t.id}
            alertId={t.alertId}
            onView={() => {
              onOpenAlertList(t.alertId)
              dismiss(t.id)
            }}
            onClose={() => dismiss(t.id)}
          />
        )
      )}
      {showSimulateButton ? (
        <button
          type="button"
          className="pointer-events-auto rounded border border-dashed border-border bg-card/80 px-2 py-1 text-xs text-muted-foreground hover:text-foreground"
          title="목업: 신규 경보를 발생시켜 토스트를 확인합니다"
          onClick={() => pushMockNewOdorAlert()}
        >
          신규 경보 시뮬(목업)
        </button>
      ) : null}
    </div>,
    document.body
  )
}

function ToastShell({
  accentHex,
  icon,
  title,
  headerRight,
  children,
  actionLabel,
  onAction,
  onClose,
}: {
  /** 테두리·제목 아이콘 강조색 */
  accentHex: string
  icon: React.ReactNode
  title: string
  /** 헤더 우측 끝 (예: 업체명) */
  headerRight?: React.ReactNode
  children: React.ReactNode
  actionLabel: string
  onAction: () => void
  /** 액션 버튼 외 영역을 누르면 호출 */
  onClose: () => void
}) {
  return (
    <div
      role="alert"
      className="pointer-events-auto w-full cursor-pointer rounded-md border-2 bg-card px-3 py-2.5 text-foreground shadow-xl"
      style={{ borderColor: accentHex }}
      onClick={(e) => {
        if ((e.target as HTMLElement).closest('button')) return
        onClose()
      }}
    >
      <div className="flex items-center gap-2">
        <span className="inline-grid h-5 w-5 shrink-0 place-items-center" style={{ color: accentHex }}>
          {icon}
        </span>
        <p className="min-w-0 flex-1 text-[15px] font-medium leading-5">{title}</p>
        {headerRight ? (
          <span className="max-w-[45%] shrink-0 truncate text-xs text-muted-foreground">{headerRight}</span>
        ) : null}
      </div>
      <div className="mt-3 flex flex-col gap-1.5 text-xs text-muted-foreground">{children}</div>
      <div className="mt-2 flex justify-end">
        <button
          type="button"
          className="inline-flex h-7 cursor-pointer items-center rounded border px-3 text-xs transition-[filter] hover:brightness-125"
          /* 토스트 강조색(심각도)과 같은 색의 반투명 배경 + 글자 — 카드 톤과 어울리게 */
          style={{ color: accentHex, borderColor: `${accentHex}66`, backgroundColor: `${accentHex}1f` }}
          onClick={onAction}
        >
          {actionLabel}
        </button>
      </div>
    </div>
  )
}
function SummaryToast({
  count,
  onView,
  onClose,
}: {
  count: number
  onView: () => void
  onClose: () => void
}) {
  return (
    <ToastShell
      accentHex={ODOR_LIVE_SEVERITY_HEX.warn}
      icon={<AlertTriangle className="h-[18px] w-[18px]" strokeWidth={2.2} aria-hidden />}
      title="미확인 경보 안내"
      onClose={onClose}
      actionLabel="경보 보기"
      onAction={onView}
    >
      <span>
        확인하지 않은 경보가 <b className="font-normal text-foreground">{count}건</b> 있습니다.
      </span>
    </ToastShell>
  )
}
function AlertToast({
  alertId,
  onView,
  onClose,
}: {
  alertId: string
  onView: () => void
  onClose: () => void
}) {
  const { alerts } = useOdorAlertStore()
  const row = alerts.find((a) => a.id === alertId)
  const sticky = (row?.grade ?? 0) >= 4 || row?.kind === 'fault'
  useEffect(() => {
    if (sticky) return
    const timer = window.setTimeout(onClose, AUTO_HIDE_MS)
    return () => window.clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- 마운트 시 1회만 타이머 설정
  }, [sticky])
  if (!row) return null
  const isFault = row.kind === 'fault'
  const grade = (row.grade ?? 3) as OdorGrade
  const severity = odorLiveSeverityFromGrade(grade)
  const commHex = odorCommStatusHex('두절')
  const accentHex = isFault ? commHex : ODOR_LIVE_SEVERITY_HEX[severity]
  /* 등급 원형 배지 — 지도 경보 팝업(OdorAlertMapPopup)과 동일 규칙 */
  const gradeBadgeFill = grade === 3 ? '#ca8a04' : (ODOR_LIVE_GRADE_HEX[grade] ?? '#22c55e')
  const station = row.sensorKey != null ? getOdorV2Station(row.sensorKey) : null
  const address = useOdorRoadAddress(station?.lon, station?.lat, row.emdNm)
  const abatementRunning = row.scrubberAutoOn === true
  const abatementGap = row.scrubberAutoOn === false
  return (
    <ToastShell
      accentHex={accentHex}
      icon={
        isFault ? (
          <OdorCommStatusIcon comm="두절" className="h-[18px] w-[18px]" />
        ) : (
          <AlertTriangle className="h-[18px] w-[18px]" strokeWidth={2.2} aria-hidden />
        )
      }
      title={isFault ? '통신 장애 발생' : '악취 경보 발생'}
      onClose={onClose}
      headerRight={row.agency}
      actionLabel="자세히 보기"
      onAction={onView}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="min-w-0 truncate text-sm font-normal text-foreground">{row.sensorLabel}</span>
        {isFault ? (
          <span className="flex shrink-0 items-center gap-1.5 text-sm" style={{ color: commHex }}>
            <OdorCommStatusIcon comm="두절" className="h-4 w-4 shrink-0" />
            <span>통신 두절 (30분 미수신)</span>
          </span>
        ) : (
          <span className="flex shrink-0 items-center gap-1.5 text-sm">
            <span
              className="inline-grid h-[18px] w-[18px] shrink-0 place-items-center rounded-full text-xs font-normal leading-none tabular-nums text-white"
              style={{ backgroundColor: gradeBadgeFill }}
            >
              <span className="-translate-x-[0.5px]">{grade}</span>
            </span>
            <span className="font-normal" style={odorLiveSeverityColorStyle(severity)}>
              {odorLiveSeverityLabel(grade)}
            </span>
            {row.ppm != null ? (
              <span className="font-normal tabular-nums" title="H2S 농도" style={{ color: ODOR_LIVE_GRADE_HEX[grade] }}>
                {row.ppm.toFixed(1)} ppm
              </span>
            ) : null}
          </span>
        )}
      </div>
      <div className="grid grid-cols-[4.5rem_1fr] items-start gap-x-1 gap-y-0.5 leading-snug">
        <span>발생시각</span>
        <span className="tabular-nums text-foreground">{formatToastDateTime(row.occurredAt)}</span>
        <span>발생위치</span>
        <span className="text-foreground" title={address}>
          {address}
        </span>
        {isFault ? (
          <>
            <span>최종수신</span>
            <span className="tabular-nums text-foreground">
              {row.lastRecvAt ? formatToastDateTime(row.lastRecvAt) : '—'}
            </span>
          </>
        ) : (
          <>
            <span>저감설비</span>
            {abatementGap ? (
              <span
                className="inline-flex items-center gap-1"
                style={{ color: ODOR_LIVE_ACTION_HEX }}
                title="주의·경보인데 저감 대기 — 가동 필요"
              >
                <AlertTriangle className="h-3.5 w-3.5 shrink-0" strokeWidth={2.2} aria-hidden />
                가동 필요
              </span>
            ) : (
              <span
                className="inline-flex items-center gap-1"
                style={{ color: abatementRunning ? ODOR_LIVE_SEVERITY_HEX.ok : undefined }}
              >
                <Fan
                  className={cn('h-3.5 w-3.5 shrink-0', abatementRunning && 'animate-spin')}
                  style={abatementRunning ? { animationDuration: '2.4s' } : undefined}
                  aria-hidden
                />
                {abatementRunning ? '가동중' : '정보 없음'}
              </span>
            )}
          </>
        )}
      </div>
    </ToastShell>
  )
}
