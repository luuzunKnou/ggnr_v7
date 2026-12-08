'use client'

import type { ReactNode } from 'react'
import { AlertTriangle, RefreshCw, X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { OdorFilterChipGroup } from '@/app/(pages)/map/_mapContents/OdorFilterChipGroup'
import {
  odorMapFloatBodyOpacityStyle,
  odorMapFloatHeaderOpacityStyle,
} from '@/app/(pages)/map/_mapContents/odorMapFloatOpacity'
import { formatCommTime } from './odorCommStatus2Judge'
import { OdorCommStatus2Diagram } from './OdorCommStatus2Diagram'
import { OdorCommStatus2ExpandPanel } from './OdorCommStatus2ExpandPanel'
import type { OdorCommNodeView } from './odorCommStatus2Types'
import {
  ODOR_COMM_EXPAND_DEFAULT_WIDTH,
  type OdorCommStatusFilter,
} from './odorCommStatus2Types'
import {
  useOdorCommStatus2Model,
  type OdorCommStatus2Model,
} from './useOdorCommStatus2Model'

type ViewProps = {
  variant: 'index' | 'map'
  model: OdorCommStatus2Model
  onClose?: () => void
  onGoToStation?: (node: OdorCommNodeView) => void
  /** inline: Index 본문 우측 / none: 지도 셸이 별도 확장 패널 */
  expandMode?: 'inline' | 'none'
  className?: string
  /** 헤더 우측(새로고침·닫기 앞) — UI select 등 */
  headerExtra?: ReactNode
}

const FILTER_OPTIONS: Array<{ key: OdorCommStatusFilter; label: string }> = [
  { key: 'all', label: '전체' },
  { key: 'ok', label: '정상' },
  { key: 'abnormal', label: '이상' },
]

/** 상단 카드 위 — 통신 정상율 원형 게이지 */
function CommOkRateCircle({
  okCount,
  abnormalCount,
  sensorCount,
}: {
  okCount: number
  abnormalCount: number
  sensorCount: number
}) {
  const rate =
    sensorCount > 0 ? Math.round((okCount / sensorCount) * 1000) / 10 : 0
  const size = 88
  const stroke = 8
  const r = (size - stroke) / 2
  const c = 2 * Math.PI * r
  const clamped = Math.max(0, Math.min(100, rate))
  const offset = c - (clamped / 100) * c
  const accent =
    clamped >= 95 ? '#22c55e' : clamped >= 80 ? '#f59e0b' : '#ef4444'
  const rateText = Number.isInteger(clamped)
    ? `${clamped}`
    : clamped.toFixed(1)

  return (
    <div className="flex items-center justify-center gap-4 rounded-[5px] border border-border bg-card px-3 py-2">
      <div
        className="relative shrink-0"
        style={{ width: size, height: size }}
        title={`통신 정상율 ${rateText}%`}
      >
        <svg
          width={size}
          height={size}
          viewBox={`0 0 ${size} ${size}`}
          className="-rotate-90"
          aria-hidden
        >
          <circle
            cx={size / 2}
            cy={size / 2}
            r={r}
            fill="none"
            stroke="currentColor"
            strokeWidth={stroke}
            className="text-muted/40"
          />
          <circle
            cx={size / 2}
            cy={size / 2}
            r={r}
            fill="none"
            stroke={accent}
            strokeWidth={stroke}
            strokeLinecap="round"
            strokeDasharray={c}
            strokeDashoffset={offset}
          />
        </svg>
        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
          <span className="text-lg font-bold leading-none tabular-nums text-foreground">
            {rateText}
            <span className="text-[10px] font-semibold">%</span>
          </span>
          <span className="mt-0.5 text-[9px] text-muted-foreground">정상율</span>
        </div>
      </div>
      <div className="min-w-0 flex-1 space-y-1.5">
        <p className="text-[11px] font-medium text-foreground">통신 정상율</p>
        <div className="flex flex-wrap gap-x-3 gap-y-1 text-[10px] text-muted-foreground">
          <span className="inline-flex items-center gap-1">
            <span
              className="inline-block h-2 w-2 rounded-full"
              style={{ backgroundColor: '#22c55e' }}
              aria-hidden
            />
            정상 {okCount}
          </span>
          <span className="inline-flex items-center gap-1">
            <span
              className="inline-block h-2 w-2 rounded-full"
              style={{ backgroundColor: '#ef4444' }}
              aria-hidden
            />
            이상 {abnormalCount}
          </span>
        </div>
      </div>
    </div>
  )
}

export function OdorCommStatus2PanelView({
  variant,
  model,
  onClose,
  onGoToStation,
  expandMode = 'inline',
  className,
  headerExtra,
}: ViewProps) {
  const {
    graph,
    visibleViews,
    filter,
    setFilter,
    autoRefresh,
    setAutoRefresh,
    refresh,
    selectedId,
    selected,
    sensorDetail,
    agencySensors,
    selectNode,
    selectSensor,
    setSensorDetailId,
    closeExpand,
    disconnectSensors,
    summary,
    setBannerDismissed,
    showBanner,
  } = model

  const summaryCards: Array<{
    key: OdorCommStatusFilter
    title: string
    sub: string
    value: number
    accent: string
  }> = [
    {
      key: 'ok',
      title: '정상장비',
      sub: '통신 정상',
      value: summary.okCount,
      accent: '#22c55e',
    },
    {
      key: 'abnormal',
      title: '통신이상',
      sub: '지연·두절',
      value: summary.abnormalCount,
      accent: '#ef4444',
    },
    {
      key: 'all',
      title: '센서 수',
      sub: '전체',
      value: summary.sensorCount,
      accent: '#3b82f6',
    },
  ]

  const expandPanel =
    selected != null ? (
      <OdorCommStatus2ExpandPanel
        node={selected}
        sensorDetail={sensorDetail}
        agencySensors={agencySensors}
        selectedSensorId={sensorDetail?.id ?? null}
        onSelectSensor={(s) => selectSensor(s.id)}
        onBackToAgencyList={() => setSensorDetailId(null)}
        onGoToStation={onGoToStation}
        onClose={closeExpand}
        className="h-full w-full"
      />
    ) : null

  return (
    <div className={cn('flex h-full min-h-0 flex-1 flex-col overflow-hidden', className)}>
      <div
        className={cn(
          /* 타이틀 행: V2 메뉴 공통 높이 40px(h-10) */
          'flex h-10 shrink-0 items-center justify-between gap-2 border-b border-border px-2',
          variant === 'map' && 'dark:border-white/10'
        )}
        style={variant === 'map' ? odorMapFloatHeaderOpacityStyle() : undefined}
      >
        <div className="min-w-0">
          <p className="truncate text-[13px] font-semibold text-foreground">통신 상태2</p>
          <p className="truncate text-[10px] text-muted-foreground">
            조회 기준: {formatCommTime(graph.judgedAt)}
            {variant === 'map' ? ' · 통신 목록' : ''}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {headerExtra}
          <button
            type="button"
            title="새로고침"
            onClick={refresh}
            className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden />
          </button>
          {onClose ? (
            <button
              type="button"
              title="닫기"
              onClick={onClose}
              className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded text-muted-foreground hover:bg-muted hover:text-foreground"
            >
              <X className="h-3.5 w-3.5" aria-hidden />
            </button>
          ) : null}
        </div>
      </div>

      <div
        className="flex min-h-0 flex-1 flex-col overflow-hidden"
        style={variant === 'map' ? odorMapFloatBodyOpacityStyle() : undefined}
      >
      <div className="flex shrink-0 flex-col gap-1.5 border-b border-border px-2 py-1.5">
        <CommOkRateCircle
          okCount={summary.okCount}
          abnormalCount={summary.abnormalCount}
          sensorCount={summary.sensorCount}
        />
        <div className="grid grid-cols-3 gap-1.5">
          {summaryCards.map((c) => {
            const active = filter === c.key
            return (
              <button
                key={c.key}
                type="button"
                title={`${c.title} ${c.value}`}
                onClick={() => setFilter(c.key)}
                className={cn(
                  'flex cursor-pointer items-center justify-between gap-1.5 rounded-[5px] border border-border bg-card px-2.5 py-2 text-left',
                  active && 'ring-1 ring-primary/40'
                )}
                style={{
                  borderLeftWidth: '4px',
                  borderLeftColor: c.accent,
                }}
              >
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[10px] font-medium tracking-wide text-muted-foreground/55">
                    {c.title}
                    <span className="ml-1 font-normal normal-case opacity-80">({c.sub})</span>
                  </div>
                  <span className="text-xl font-bold leading-none text-foreground tabular-nums">
                    {c.value}
                  </span>
                </div>
              </button>
            )
          })}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <OdorFilterChipGroup
            label="통신상태"
            options={FILTER_OPTIONS}
            value={filter}
            onChange={setFilter}
          />
          <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] text-muted-foreground">
            <input
              type="checkbox"
              className="h-3.5 w-3.5 cursor-pointer accent-primary"
              checked={autoRefresh}
              onChange={(e) => setAutoRefresh(e.target.checked)}
            />
            30초 자동갱신
          </label>
        </div>
      </div>

      {showBanner ? (
        <div className="flex shrink-0 items-start gap-2 border-b border-destructive/30 bg-destructive/10 px-2 py-1.5">
          <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-destructive" aria-hidden />
          <div className="min-w-0 flex-1">
            <p className="text-[11px] font-medium text-destructive">
              통신 두절 {disconnectSensors.length}건 — 장애 경보로 연동됨
            </p>
            <p className="mt-0.5 truncate text-[10px] text-muted-foreground">
              {disconnectSensors
                .slice(0, 4)
                .map((s) => s.label)
                .join(', ')}
              {disconnectSensors.length > 4 ? ' …' : ''}
            </p>
          </div>
          <button
            type="button"
            title="배너 닫기"
            onClick={() => setBannerDismissed(true)}
            className="inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded text-destructive/80 hover:bg-destructive/15"
          >
            <X className="h-3 w-3" aria-hidden />
          </button>
        </div>
      ) : null}

      <div className="flex min-h-0 flex-1 overflow-hidden">
        <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
          <OdorCommStatus2Diagram
            nodes={visibleViews}
            selectedId={selectedId}
            onSelect={selectNode}
          />
          {!selectedId ? (
            <p className="shrink-0 px-3 py-2 text-center text-[10px] text-muted-foreground">
              행을 선택하면 오른쪽에 상세·기기 목록이 열립니다.
            </p>
          ) : null}
        </div>

        {expandMode === 'inline' && expandPanel ? (
          <div
            className="flex h-full shrink-0 flex-col border-l border-border"
            style={{ width: ODOR_COMM_EXPAND_DEFAULT_WIDTH }}
          >
            {expandPanel}
          </div>
        ) : null}
      </div>
      </div>
    </div>
  )
}

/** Index 등 — 내부에서 모델 생성 + 우측 인라인 확장 */
export function OdorCommStatus2Panel({
  variant,
  onClose,
  onGoToStation,
  className,
}: {
  variant: 'index' | 'map'
  onClose?: () => void
  onGoToStation?: (node: OdorCommNodeView) => void
  className?: string
}) {
  const model = useOdorCommStatus2Model()
  return (
    <OdorCommStatus2PanelView
      variant={variant}
      model={model}
      onClose={onClose}
      onGoToStation={onGoToStation}
      expandMode="inline"
      className={className}
    />
  )
}
