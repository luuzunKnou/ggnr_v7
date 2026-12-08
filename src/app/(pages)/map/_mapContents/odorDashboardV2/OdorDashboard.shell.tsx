'use client'

import { useCallback, useEffect, useLayoutEffect, useState } from 'react'
import { LayoutDashboard, RefreshCw, X } from 'lucide-react'
import { OdorLiveStatusDashboard } from '@/app/(pages)/(index)/odorPhV2/OdorLiveStatusDashboard'
import { ThemeToggle } from '@/app/(pages)/(index)/theme-toggle'
import { useTheme } from '@/app/(pages)/(index)/theme-provider'
import { useMapContext } from '@/app/(pages)/map/_mapComponents/MapContext'
import type { OdorSensorListItem } from '@/service/odorSensorService'
import { withBasePath } from '@/lib/basePath'
import { cn } from '@/lib/utils'
import { ODOR_DASHBOARD_SER_ENG } from './odorDashboardConfig'

/** 세션 내 센서 목록 짧은 캐시 — 메뉴 재진입 왕복 생략 */
const SENSORS_CACHE_TTL_MS = 60_000
let sensorsCache: { at: number; data: OdorSensorListItem[]; queriedAt: string } | null = null

type Props = {
  leftOffsetPx: number
  onTotalWidthChange: (width: number) => void
  onClose: () => void
  /** 경보 목록 메뉴로 전환 (사이드바 «경보 목록») */
  onOpenAlertList?: () => void
  /** 관제 지점으로 전환. sensorKey 있으면 해당 지점 팝업까지 */
  onOpenControlMap?: (sensorKey?: string) => void
  /** 민원 관리 메뉴로 전환. complaintId 있으면 해당 민원 선택 + 상세 모달까지 */
  onOpenComplaint?: (complaintId?: string) => void
}

function formatQueryBaseTime(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return '—'
  return new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Asia/Seoul',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).format(d)
}

/**
 * 하수악취 실시간 통합 현황 (V2) — 좌측 메뉴 유지, 지도 영역 풀패널.
 */
export function OdorDashboardShell({
  leftOffsetPx,
  onTotalWidthChange,
  onClose,
  onOpenAlertList,
  onOpenControlMap,
  onOpenComplaint,
}: Props) {
  const { resolvedTheme } = useTheme()
  const mapContext = useMapContext()
  const setMapRenderStripWidthPx = mapContext?.setMapRenderStripWidthPx
  const setMapChromeSuppressed = mapContext?.setMapChromeSuppressed
  /** 캐시가 있으면 첫 페인트부터 본문 표시 — 없으면 스켈레톤 */
  const cacheHit =
    sensorsCache != null && Date.now() - sensorsCache.at < SENSORS_CACHE_TTL_MS
  const [sensors, setSensors] = useState<OdorSensorListItem[]>(() =>
    cacheHit ? sensorsCache!.data : []
  )
  const [queriedAt, setQueriedAt] = useState<string | undefined>(() =>
    cacheHit ? sensorsCache!.queriedAt : undefined
  )
  const [loading, setLoading] = useState(false)
  const [dataPending, setDataPending] = useState(() => !cacheHit)
  const [error, setError] = useState<string | null>(null)

  /**
   * 마운트 전에는 다크 크롬 고정(SSR·클라 첫 페인트 일치).
   * 진입 시 테마를 강제하지 않는다 — 시스템 기본 다크는 OdorAdminV2Host 담당.
   */
  const [chromeReady, setChromeReady] = useState(false)
  useLayoutEffect(() => {
    setChromeReady(true)
  }, [])

  /** 좌측 사이드바 폭만큼만 본지도 렌더 — 반투명 메뉴 뒤 비침 유지 */
  useEffect(() => {
    const w = Math.round(leftOffsetPx)
    setMapRenderStripWidthPx?.(w > 0 ? w : null)
    return () => setMapRenderStripWidthPx?.(null)
  }, [leftOffsetPx, setMapRenderStripWidthPx])

  /** 주소검색·우측 레이어/측정 등 맵 크롬 숨김 */
  useEffect(() => {
    setMapChromeSuppressed?.(true)
    return () => setMapChromeSuppressed?.(false)
  }, [setMapChromeSuppressed])

  /**
   * 지도 위를 덮는 풀오버레이 — 사이드 패널 폭으로 잡으면 mapPadding이
   * 거의 화면 전체가 되어 리사이즈·RSC 요청이 폭주한다. 패딩 기여는 0.
   */
  useEffect(() => {
    onTotalWidthChange(0)
  }, [onTotalWidthChange])

  useEffect(() => () => onTotalWidthChange(0), [onTotalWidthChange])

  const loadSensors = useCallback(async (opts?: { force?: boolean }) => {
    const force = opts?.force === true
    const now = Date.now()
    if (
      !force &&
      sensorsCache &&
      now - sensorsCache.at < SENSORS_CACHE_TTL_MS
    ) {
      setSensors(sensorsCache.data)
      setQueriedAt(sensorsCache.queriedAt)
      setError(null)
      setDataPending(false)
      return
    }
    setLoading(true)
    setError(null)
    try {
      const res = await fetch(withBasePath('/api/odor/sensors'), {
        cache: 'no-store',
        credentials: 'same-origin',
      })
      const json = (await res.json()) as {
        success?: boolean
        data?: OdorSensorListItem[]
        error?: string
      }
      if (!res.ok || !json.success) {
        throw new Error(json.error || `센서 조회 실패 (${res.status})`)
      }
      const data = Array.isArray(json.data) ? json.data : []
      const atIso = new Date().toISOString()
      sensorsCache = { at: Date.now(), data, queriedAt: atIso }
      setSensors(data)
      setQueriedAt(atIso)
    } catch (e: unknown) {
      setSensors([])
      setError(e instanceof Error ? e.message : String(e))
      setQueriedAt(new Date().toISOString())
    } finally {
      setLoading(false)
      setDataPending(false)
    }
  }, [])

  useEffect(() => {
    void loadSensors()
  }, [loadSensors])

  /** chromeReady 전엔 lightB=false — 서버 light / 클라 dark bootstrap 하이드레이션 불일치 방지 */
  const lightB = chromeReady && resolvedTheme === 'light'

  /** body 포털 대기(isClient) 없이 트리에 바로 그려 스켈레톤이 첫 페인트에 나오게 함 */
  return (
      <div
        className={cn(
          'pointer-events-auto fixed inset-y-0 right-0 z-[55] flex min-h-0 flex-col border-l text-foreground shadow-lg',
          lightB
            ? 'border-zinc-300 bg-zinc-100 dark:border-border dark:bg-background'
            : 'border-border bg-background'
        )}
        style={{ left: leftOffsetPx }}
        data-ser-eng={ODOR_DASHBOARD_SER_ENG}
      >
        <div
          className={cn(
            'flex h-10 shrink-0 items-center gap-2 border-b px-3',
            lightB
              ? 'border-zinc-300 bg-white dark:border-border dark:bg-background'
              : 'border-border bg-background'
          )}
        >
          <div className="flex items-center">
            <div className="flex h-8 w-7 shrink-0 items-center justify-start pl-1">
<LayoutDashboard className="h-4 w-4 text-primary/80" />
</div>
            <span className="text-[13px] font-medium leading-none text-foreground">
              실시간 통합 현황 (V2)
            </span>
          </div>
          <div className="ml-auto flex h-6 items-center gap-1.5">
            <ThemeToggle
              variant="mapIcon"
              iconBtnClassName="inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded text-muted-foreground hover:bg-muted hover:text-foreground"
            />
            <p className="min-w-[13.5rem] text-[12px] leading-none text-muted-foreground tabular-nums">
              조회 기준 시간:{' '}
              {queriedAt ? formatQueryBaseTime(queriedAt) : '—'}
            </p>
            <button
              type="button"
              title="새로고침"
              onClick={() => void loadSensors({ force: true })}
              disabled={loading}
              className="inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-50"
            >
              <RefreshCw className={cn('h-3.5 w-3.5', loading && 'animate-spin')} aria-hidden />
            </button>
            <button
              type="button"
              onClick={onClose}
              className="rounded p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
              title="닫기"
              aria-label="닫기"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="flex min-h-0 flex-1 flex-col overflow-hidden p-2.5">
          {error ? (
            <p className="mb-2 shrink-0 text-[12px] text-destructive">{error}</p>
          ) : null}
          <div className="min-h-0 min-w-0 flex-1 overflow-hidden">
            <OdorLiveStatusDashboard
              sensors={sensors}
              queriedAt={queriedAt}
              dataPending={dataPending}
              onGoMenu={(menuId, opts) => {
                if (menuId === 'alertList') onOpenAlertList?.()
                if (menuId === 'controlMap') onOpenControlMap?.(opts?.sensorKey)
                if (menuId === 'complaintManage') onOpenComplaint?.(opts?.complaintId)
              }}
            />
          </div>
        </div>
      </div>
  )
}
