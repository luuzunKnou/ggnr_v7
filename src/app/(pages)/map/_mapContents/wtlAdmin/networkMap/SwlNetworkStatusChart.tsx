'use client'

import { useMemo } from 'react'
import { Scaling } from 'lucide-react'
import {
  BarController,
  BarElement,
  CategoryScale,
  Chart as ChartJS,
  LinearScale,
  Tooltip,
  type ChartData,
  type ChartOptions,
} from 'chart.js'
import { Bar } from 'react-chartjs-2'
import { cn } from '@/lib/utils'
import { useResolvedThemeSafe } from '@/app/(pages)/(index)/theme-provider'
import type { SwlPipeStatsTab } from './wtlNetworkTypes'
import {
  summarizeAreaBars,
  summarizeDipBars,
  summarizeManhBars,
  summarizeMopBars,
} from './SwlNetworkStatusTables'
import type {
  SwlAreaStatRow,
  SwlManhStatRow,
  SwlMopCdeRawRow,
  SwlStdDipStatRow,
} from './wtlNetworkTypes'

ChartJS.register(CategoryScale, LinearScale, BarElement, BarController, Tooltip)

const TAB_OPTS: { id: SwlPipeStatsTab; label: string }[] = [
  { id: 'area', label: '지역별' },
  { id: 'mop', label: '관종별' },
  { id: 'dip', label: '관경별' },
  { id: 'manh', label: '맨홀' },
]

const COLOR = '#3b82f6'

function formatLengthMeters(meters: number) {
  if (meters >= 1000) {
    const km = meters / 1000
    const text = Number.isInteger(km) ? String(km) : km.toFixed(1)
    return `${text}㎞`
  }
  return `${Math.round(meters)}m`
}

function formatCount(n: number) {
  return Math.round(n || 0).toLocaleString('ko-KR')
}

function ExpandStatsButton({ onClick }: { onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="cursor-pointer shrink-0 rounded p-0.5 text-muted-foreground/70 transition-colors hover:bg-muted hover:text-foreground/90"
      title="통계 도표 보기"
      aria-label="통계 도표 보기"
    >
      <Scaling className="h-3.5 w-3.5" />
    </button>
  )
}

type Props = {
  tab: SwlPipeStatsTab
  onTabChange: (t: SwlPipeStatsTab) => void
  areaRows: SwlAreaStatRow[]
  mopRows: SwlMopCdeRawRow[]
  dipRows: SwlStdDipStatRow[]
  manhRows: SwlManhStatRow[]
  loading?: boolean
  className?: string
  onExpand?: () => void
}

export function SwlNetworkStatusChart({
  tab,
  onTabChange,
  areaRows,
  mopRows,
  dipRows,
  manhRows,
  loading,
  className,
  onExpand,
}: Props) {
  const theme = useResolvedThemeSafe()
  const isDark = theme === 'dark'
  const isManh = tab === 'manh'

  const bars = useMemo(() => {
    if (tab === 'area') return summarizeAreaBars(areaRows).filter((r) => r.meters > 0)
    if (tab === 'mop') return summarizeMopBars(mopRows).filter((r) => r.meters > 0)
    if (tab === 'dip') return summarizeDipBars(dipRows).filter((r) => r.meters > 0)
    return summarizeManhBars(manhRows).filter((r) => r.meters > 0)
  }, [tab, areaRows, mopRows, dipRows, manhRows])

  const chartData = useMemo<ChartData<'bar'> | null>(() => {
    if (bars.length === 0) return null
    return {
      labels: bars.map((b) => b.label),
      datasets: [
        {
          label: '총계',
          data: bars.map((b) => b.meters),
          backgroundColor: COLOR,
          borderWidth: 0,
          barPercentage: 0.65,
          categoryPercentage: 0.8,
        },
      ],
    }
  }, [bars])

  const tickColor = isDark ? 'rgba(255,255,255,0.7)' : 'rgba(15,23,42,0.65)'
  const gridColor = isDark ? 'rgba(255,255,255,0.08)' : 'rgba(15,23,42,0.08)'
  const xTitle =
    tab === 'area'
      ? '지역별 총계'
      : tab === 'mop'
        ? '관종별 총계'
        : tab === 'dip'
          ? '관경별 총계'
          : '지역별 맨홀'
  const yTitle = isManh ? '개수' : '연장'

  const chartOptions = useMemo<ChartOptions<'bar'>>(
    () => ({
      responsive: true,
      maintainAspectRatio: false,
      animation: { duration: 650, easing: 'easeOutQuart' },
      plugins: {
        datalabels: { display: false },
        legend: { display: false },
        tooltip: {
          callbacks: {
            label: (ctx) => {
              const v = typeof ctx.parsed.y === 'number' ? ctx.parsed.y : 0
              return isManh ? `${formatCount(v)}개` : formatLengthMeters(v)
            },
          },
        },
      },
      scales: {
        x: {
          ticks: { color: tickColor, font: { size: 10 }, maxRotation: 45 },
          grid: { color: gridColor },
          title: { display: true, text: xTitle, color: tickColor, font: { size: 11 } },
        },
        y: {
          beginAtZero: true,
          ticks: {
            color: tickColor,
            font: { size: 10 },
            callback: (value) => {
              const n = typeof value === 'number' ? value : Number(value)
              return isManh ? formatCount(n) : formatLengthMeters(n)
            },
          },
          grid: { color: gridColor },
          title: { display: true, text: yTitle, color: tickColor, font: { size: 11 } },
        },
      },
    }),
    [tickColor, gridColor, xTitle, yTitle, isManh]
  )

  return (
    <div className={cn('flex shrink-0 flex-col overflow-hidden bg-background', className)}>
      <div className="standard-filter-chips shrink-0 items-center overflow-x-auto px-1.5 py-1">
        {TAB_OPTS.map((opt) => {
          const on = opt.id === tab
          return (
            <button
              key={opt.id}
              type="button"
              title={opt.label}
              className={cn(
                'standard-filter-chip cursor-pointer',
                on && 'standard-filter-chip-active'
              )}
              onClick={() => onTabChange(opt.id)}
            >
              {opt.label}
            </button>
          )
        })}
        {onExpand ? (
          <div className="ml-auto flex shrink-0 items-center">
            <ExpandStatsButton onClick={onExpand} />
          </div>
        ) : null}
      </div>
      <div className="relative h-50 min-h-50 w-full min-w-0 shrink-0 overflow-hidden px-1 pt-1">
        {loading ? (
          <p className="flex h-full items-center justify-center text-xs text-muted-foreground">
            그래프 집계 중…
          </p>
        ) : !chartData ? (
          <p className="flex h-full items-center justify-center text-xs text-muted-foreground">
            해당 자료가 없습니다.
          </p>
        ) : (
          <Bar data={chartData} options={chartOptions} />
        )}
      </div>
    </div>
  )
}
