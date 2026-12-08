'use client'

import { OdorFilterChipGroup } from '@/app/(pages)/map/_mapContents/OdorFilterChipGroup'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { AlertTriangle, ChevronRight, Network, RefreshCw, X } from 'lucide-react'
import { useMapContext } from '@/app/(pages)/map/_mapComponents/MapContext'
import { cn } from '@/lib/utils'
import { ThemeToggle } from '@/app/(pages)/(index)/theme-toggle'
import { useTheme } from '@/app/(pages)/(index)/theme-provider'
import { ODOR_LIVE_SEVERITY_HEX } from '@/app/(pages)/(index)/odorPhV2/odorLiveStatusColors'
import {
  OdorCommStatusIcon,
  odorCommStatusHex,
} from '@/app/(pages)/(index)/odorPhV2/OdorControlStatusOverview'
import {
  ODOR_COMM_V2_AUTO_REFRESH_MS,
  ODOR_COMM_V2_DELAY_MINUTES,
  ODOR_COMM_V2_DISCONNECT_MINUTES,
  ODOR_COMM_STATUS_V2_SER_ENG,
} from './odorCommStatusConfig'
import {
  COMM_STATUS_LABEL,
  buildCommViews,
  createCommGraph,
  type CommGraph,
  formatCommDateTime,
  type CommFilter,
} from './odorCommStatusData'
import { OdorCommTopology } from './OdorCommTopology'
import { OdorCommDetailBody } from './OdorCommDetailBody'
import { COMM_BADGE } from './odorCommStatusTone'

type Props = {
  leftOffsetPx: number
  onTotalWidthChange: (width: number) => void
  onClose: () => void
  /** 경보 목록 메뉴로 전환 */
  onOpenAlertList?: () => void
  /** 측정지점을 관제 지점(지도)으로 이동해 선택 */
  onOpenControlMap?: (sensorKey: number) => void
  /** 다른 메뉴(관제 지점 상세 «통신 계통도 보기»)에서 넘어온 지점 — 진입 시 선택 */
  initialFocusSensorKey?: string | null
  onConsumeInitialFocus?: () => void
}

const FILTER_OPTIONS: Array<{ key: CommFilter; label: string }> = [
  { key: 'all', label: '전체' },
  { key: 'ok', label: '정상' },
  { key: 'abnormal', label: '이상' },
]


/**
 * 실시간 통합현황과 같은 라이트 크롬 규칙.
 * 마운트 전에는 다크 크롬(SSR·첫 페인트 일치)으로 그리고, 라이트일 때만 바깥 zinc-100 / 패널 흰색.
 */
function useLightB(): boolean {
  const { resolvedTheme } = useTheme()
  const [ready, setReady] = useState(false)
  useLayoutEffect(() => {
    setReady(true)
  }, [])
  return ready && resolvedTheme === 'light'
}

const panelClass = (lightB: boolean) =>
  lightB ? 'border-zinc-300 bg-white shadow-sm' : 'border-border bg-card'
const panelHeadClass = (lightB: boolean) =>
  lightB ? 'border-zinc-200 bg-zinc-100/90' : 'border-border bg-muted/40'

function SummaryCard({
  title,
  value,
  sub,
  tone,
  lightB,
}: {
  title: string
  value: string
  sub?: string
  tone: 'ok' | 'bad' | 'info' | 'neutral'
  lightB: boolean
}) {
  /** 상단 색상 띠 — 실시간 통합 현황 KPI·경보 목록 카드와 같은 위치·방식 */
  const stripe = {
    ok: ODOR_LIVE_SEVERITY_HEX.ok,
    bad: ODOR_LIVE_SEVERITY_HEX.bad,
    info: '#0ea5e9',
    neutral: 'var(--primary)',
  }[tone]
  return (
    <div
      className={cn(
        'relative overflow-hidden rounded-lg border px-3 pb-2.5 pt-3.5',
        panelClass(lightB)
      )}
    >
      <span
        aria-hidden
        className="absolute inset-x-0 top-0 h-1.5"
        style={{ backgroundColor: stripe }}
      />
      <p className="text-[12px] text-muted-foreground">{title}</p>
      {/* 숫자 왼쪽 · 보조 문구 오른쪽(숫자 기준선에 맞춤) — 오른쪽 빈 공간 활용 */}
      <div className="mt-0.5 flex min-w-0 items-baseline justify-between gap-2">
        <p className="shrink-0 text-[22px] font-bold leading-tight text-foreground tabular-nums">
          {value}
        </p>
        {sub ? (
          <p className="min-w-0 truncate text-[12px] text-muted-foreground" title={sub}>
            {sub}
          </p>
        ) : null}
      </div>
    </div>
  )
}

/**
 * 하수악취 V2 통신 상태 — 지도 영역 풀패널 (P30 시스템상태(통신)).
 * 센터·VPN/방화벽·Gateway·측정지점 연결을 계통도로 보여준다.
 */
export function OdorCommStatusShell({
  leftOffsetPx,
  onTotalWidthChange,
  onClose,
  onOpenAlertList,
  onOpenControlMap,
  initialFocusSensorKey = null,
  onConsumeInitialFocus,
}: Props) {
  const lightB = useLightB()
  const mapContext = useMapContext()
  const setMapRenderStripWidthPx = mapContext?.setMapRenderStripWidthPx
  const setMapChromeSuppressed = mapContext?.setMapChromeSuppressed

  const [tick, setTick] = useState(0)
  const [autoRefresh, setAutoRefresh] = useState(false)
  const [filter, setFilter] = useState<CommFilter>('all')
  const [selectedId, setSelectedId] = useState<string | null>(null)

  const scrollRef = useRef<HTMLDivElement>(null)
  const [viewW, setViewW] = useState(900)
  const [viewH, setViewH] = useState(500)

  /** 풀오버레이: 지도 패딩 기여 0, 크롬 숨김 (대시보드 V2와 동일) */
  useEffect(() => {
    onTotalWidthChange(0)
    return () => onTotalWidthChange(0)
  }, [onTotalWidthChange])

  useEffect(() => {
    const w = Math.round(leftOffsetPx)
    setMapRenderStripWidthPx?.(w > 0 ? w : null)
    return () => setMapRenderStripWidthPx?.(null)
  }, [leftOffsetPx, setMapRenderStripWidthPx])

  useEffect(() => {
    setMapChromeSuppressed?.(true)
    return () => setMapChromeSuppressed?.(false)
  }, [setMapChromeSuppressed])

  useEffect(() => {
    if (!autoRefresh) return
    const id = window.setInterval(() => setTick((t) => t + 1), ODOR_COMM_V2_AUTO_REFRESH_MS)
    return () => window.clearInterval(id)
  }, [autoRefresh])

  useEffect(() => {
    const el = scrollRef.current
    if (!el) return
    const measure = () => {
      setViewW(el.clientWidth)
      setViewH(el.clientHeight)
    }
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    measure()
    return () => ro.disconnect()
  }, [])

  const refresh = useCallback(() => setTick((t) => t + 1), [])

  /**
   * 현재 시각 기반 목업이라 SSR과 값이 달라진다(하이드레이션 불일치).
   * 마운트 이후·갱신 시에만 생성한다.
   */
  const [graph, setGraph] = useState<CommGraph | null>(null)
  useEffect(() => {
    setGraph(createCommGraph(Date.now()))
  }, [tick])
  const allViews = useMemo(() => (graph ? buildCommViews(graph) : []), [graph])

  const summary = useMemo(() => {
    const ok = allViews.filter((v) => v.status === 'ok').length
    const abnormal = allViews.length - ok
    const gateways = allViews.filter((v) => v.kind === 'gateway').length
    const disconnect = allViews.filter((v) => v.status === 'disconnect').length
    return { ok, abnormal, gateways, disconnect }
  }, [allViews])

  const selected = useMemo(
    () => allViews.find((v) => v.id === selectedId) ?? null,
    [allViews, selectedId]
  )

  const handleSelect = useCallback((id: string) => {
    setSelectedId((prev) => (prev === id ? null : id))
  }, [])

  /** 진입 포커스: 계통도 생성 후 해당 측정지점 노드 선택 + 스크롤 */
  const onConsumeInitialFocusRef = useRef(onConsumeInitialFocus)
  onConsumeInitialFocusRef.current = onConsumeInitialFocus
  useEffect(() => {
    const key = initialFocusSensorKey?.trim()
    if (!key || allViews.length === 0) return
    const nodeId = `ph-${key}`
    if (allViews.some((v) => v.id === nodeId)) {
      setFilter('all')
      setSelectedId(nodeId)
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          scrollRef.current
            ?.querySelector<HTMLElement>(`[data-comm-node-id="${CSS.escape(nodeId)}"]`)
            ?.scrollIntoView({ block: 'center', inline: 'center', behavior: 'smooth' })
        })
      })
    }
    onConsumeInitialFocusRef.current?.()
  }, [initialFocusSensorKey, allViews])

  return (
    <div
      className={cn(
        'pointer-events-auto fixed inset-y-0 right-0 z-[55] flex min-h-0 flex-col border-l text-foreground shadow-lg',
        lightB ? 'border-zinc-300 bg-zinc-100' : 'border-border bg-background'
      )}
      style={{ left: leftOffsetPx }}
      data-ser-eng={ODOR_COMM_STATUS_V2_SER_ENG}
    >
      <div
        className={cn(
          'flex h-10 shrink-0 items-center gap-2 border-b px-3',
          lightB ? 'border-zinc-300 bg-white' : 'border-border bg-background'
        )}
      >
        {/* 실시간 통합 현황 헤더와 같은 높이(h-10)·글자(12px) */}
        {/* 제목·보조 문구 기준선 맞춤 — 줄 높이를 같게 두고 baseline 정렬 */}
        <div className="flex min-w-0 items-center">
<div className="flex h-8 w-7 shrink-0 items-center justify-start pl-1">
<Network className="h-4 w-4 text-primary/80" />
</div>
<div className="flex min-w-0 items-baseline gap-2">
          <span className="text-[13px] font-medium leading-none text-foreground">통신 상태</span>
          <span className="truncate text-[12px] leading-none text-muted-foreground">
            시스템 · 통신상태
          </span>
        </div>
</div>
        <div className="ml-auto flex h-6 items-center gap-1.5">
          <ThemeToggle
            variant="mapIcon"
            iconBtnClassName="inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded text-muted-foreground hover:bg-muted hover:text-foreground"
          />
          {/* 실시간 통합 현황과 같은 위치·표기 */}
          <p className="min-w-[13.5rem] text-[12px] leading-none text-muted-foreground tabular-nums">
            조회 기준 시간: {graph ? formatCommDateTime(graph.judgedAt) : '—'}
          </p>
          <button
            type="button"
            title="새로고침"
            aria-label="새로고침"
            onClick={refresh}
            className="inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden />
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

      <div className="flex min-h-0 flex-1 flex-col gap-2.5 overflow-hidden p-3">
        <div className="grid shrink-0 grid-cols-2 gap-2.5 lg:grid-cols-4">
          <SummaryCard
            title="정상 장비"
            lightB={lightB}
            value={String(summary.ok)}
            sub={`전체 ${allViews.length}대`}
            tone="ok"
          />
          <SummaryCard
            title="통신 이상"
            lightB={lightB}
            value={String(summary.abnormal)}
            sub={`두절 ${summary.disconnect}대`}
            tone="bad"
          />
          <SummaryCard
            title="Gateway"
            lightB={lightB}
            value={String(summary.gateways)}
            sub="LoRA 거점"
            tone="info"
          />
          <SummaryCard title="전송 경로"
            lightB={lightB} value="LoRA → LTE-M" tone="neutral" />
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2 text-[12px]">
          <OdorFilterChipGroup
            label="통신상태"
            options={FILTER_OPTIONS}
            value={filter}
            onChange={setFilter}
          />
          <div className="ml-auto flex items-center gap-2">
            <label className="inline-flex cursor-pointer items-center gap-1 text-muted-foreground">
              <input
                type="checkbox"
                checked={autoRefresh}
                onChange={(e) => setAutoRefresh(e.target.checked)}
              />
              자동갱신({ODOR_COMM_V2_AUTO_REFRESH_MS / 1000}초)
            </label>
          </div>
        </div>

        {summary.disconnect > 0 ? (
          <div className="flex shrink-0 items-center gap-2 rounded-md border border-red-500/50 bg-red-500/10 px-3 py-2 text-[12px] text-red-500">
            <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden />
            <span>
              통신 두절 {summary.disconnect}건 — 장애 경보 발생
            </span>
            {onOpenAlertList ? (
              <button
                type="button"
                onClick={onOpenAlertList}
                className="inline-flex cursor-pointer items-center gap-0.5 underline underline-offset-2"
              >
                경보목록 보기
                <ChevronRight className="h-3.5 w-3.5" aria-hidden />
              </button>
            ) : null}
          </div>
        ) : null}

        <div className="flex min-h-0 flex-1 gap-2.5">
          <section
            className={cn(
              'flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-md border',
              panelClass(lightB)
            )}
          >
            <div
              className={cn(
                'flex h-9 shrink-0 items-center gap-3 border-b px-3',
                panelHeadClass(lightB)
              )}
            >
              <h2 className="text-[13px] font-semibold">TM/TC 통신 계통도</h2>
            </div>
            {/* 계통도 바탕 — 패널(카드 색)과 한 톤 달리해 노드가 떠 보이게 */}
            <div
              className={cn(
                'relative min-h-0 flex-1',
                lightB ? 'bg-zinc-50' : 'bg-muted/25'
              )}
            >
              {/* 범례 — 계통도 안 우측 상단(센터 노드 옆 빈 공간). 확대와 무관하게 글자 크기 고정 */}
              <div className="pointer-events-none absolute right-3 top-2 z-20 flex flex-col gap-1.5 rounded-md border border-border bg-card/85 px-3 py-2.5 text-[12px] text-muted-foreground backdrop-blur-sm">
                {/* 상태 + 이상 판정 기준(미수신 시간) */}
                <div className="flex flex-col gap-1">
                  {(
                    [
                      ['정상', `미수신 ${ODOR_COMM_V2_DELAY_MINUTES}분 미만`],
                      ['지연', `미수신 ${ODOR_COMM_V2_DELAY_MINUTES}분 이상`],
                      ['두절', `미수신 ${ODOR_COMM_V2_DISCONNECT_MINUTES}분 이상`],
                    ] as const
                  ).map(([c, rule]) => (
                    <span key={c} className="inline-flex items-center gap-1.5">
                      <span style={{ color: odorCommStatusHex(c) }}>
                        <OdorCommStatusIcon comm={c} className="h-4 w-4" />
                      </span>
                      <b className="font-normal text-foreground">{c}</b>
                      <span>{rule}</span>
                    </span>
                  ))}
                </div>
                <span className="my-0.5 h-px bg-border" aria-hidden />
                <span className="whitespace-nowrap">
                  <b className="font-normal text-foreground">GW-n</b> LPWA 게이트웨이
                  (LTE-M ↑ / 사설 LoRA ↓)
                </span>
                <span className="whitespace-nowrap">
                  <b className="font-normal text-foreground">측정지점</b> 설비 ID / 지점명
                  (TM/TC SLAVE)
                </span>
              </div>
            <div ref={scrollRef} className="h-full min-h-0 overflow-x-hidden overflow-y-auto">
              {graph ? (
              <OdorCommTopology
                views={allViews}
                filter={filter}
                minWidth={viewW}
                minHeight={viewH}
                selectedId={selectedId}
                onSelect={handleSelect}
              />
              ) : null}
            </div>
            </div>
          </section>

          {selected ? (
            <aside
              className={cn(
                'flex w-[260px] shrink-0 flex-col overflow-hidden rounded-md border',
                panelClass(lightB)
              )}
            >
              <div
                className={cn(
                  'flex h-9 shrink-0 items-center gap-2 border-b px-3',
                  panelHeadClass(lightB)
                )}
              >
                <h2
                  className="min-w-0 truncate text-[13px] font-semibold"
                  title={selected.name ? `${selected.label} · ${selected.name}` : selected.label}
                >
                  {selected.label}
                  {selected.name ? (
                    <span className="font-normal text-muted-foreground"> · {selected.name}</span>
                  ) : null}
                </h2>
                <span
                  className={cn(
                    'rounded px-1.5 py-0.5 text-[11px] font-normal',
                    COMM_BADGE[selected.status]
                  )}
                >
                  {COMM_STATUS_LABEL[selected.status]}
                </span>
                <button
                  type="button"
                  onClick={() => setSelectedId(null)}
                  className="ml-auto rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
                  aria-label="상세 닫기"
                  title="상세 닫기"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
              <OdorCommDetailBody
                node={selected}
                views={allViews}
                onSelectNode={setSelectedId}
                onOpenControlMap={onOpenControlMap}
              />
            </aside>
          ) : null}
        </div>
      </div>
    </div>
  )
}
