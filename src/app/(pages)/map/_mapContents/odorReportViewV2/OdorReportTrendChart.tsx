'use client'
import { useMemo } from 'react'
import {
  Chart as ChartJS,
  BarController,
  BarElement,
  CategoryScale,
  Legend,
  LinearScale,
  LineController,
  LineElement,
  PointElement,
  Tooltip,
  type ChartData,
  type ChartOptions,
  type Plugin,
} from 'chart.js'
import ChartDataLabels, { type Context } from 'chartjs-plugin-datalabels'
import { Chart } from 'react-chartjs-2'
import { cn } from '@/lib/utils'
import { TREND_RANGE_MAX_DAYS, type TrendChartData } from './odorReportTrendData'

ChartJS.register(
  CategoryScale,
  LinearScale,
  BarElement,
  BarController,
  LineElement,
  LineController,
  PointElement,
  Tooltip,
  Legend
)

/**
 * X축 한 칸 최소 폭(px). 그래프 영역이 (칸 수 × 이 값)보다 좁을 때만 좌우 스크롤.
 * 그 이상이면 모든 칸을 한 화면에 그리고, 글자만 Chart.js 자동 생략으로 줄인다.
 */
const MIN_SLOT_PX = 24

const AXIS_TEXT = 'rgb(100,116,139)'

/**
 * 값 라벨 플러그인을 이 그래프 인스턴스에만 연결.
 * 다른 화면의 전역 등록 여부와 상관없이 최고·최저가 항상 표시된다(중복 등록은 Chart.js가 제거).
 */
/* datalabels 는 모든 차트 타입용으로 선언돼 있어 bar 차트 plugins 타입에 맞춰 준다 */
const CHART_PLUGINS: Plugin<'bar'>[] = [ChartDataLabels as Plugin<'bar'>]

/** V1 멀티차트와 같은 규칙 — 파란 지표는 꺾은선, 나머지는 막대 */
function isBlueSeriesColor(color: string): boolean {
  const c = color.trim().toLowerCase().replace(/\s+/g, '')
  return c === '#3b82f6' || c === 'rgb(59,130,246)' || c === 'rgba(59,130,246,1)'
}

/**
 * 최고·최저 인덱스. 같은 값이 여러 번이면 앞쪽.
 * 모든 값이 같으면 최저는 표시하지 않도록 min = -1.
 */
function findExtremes(values: number[]): { max: number; min: number } {
  if (values.length === 0) return { max: -1, min: -1 }
  let max = 0
  let min = 0
  for (let i = 1; i < values.length; i++) {
    if (values[i] > values[max]) max = i
    if (values[i] < values[min]) min = i
  }
  return { max, min: values[max] === values[min] ? -1 : min }
}

function formatValue(v: number): string {
  return v.toLocaleString('ko-KR', { maximumFractionDigits: 1 })
}

export function OdorReportTrendChart({
  data,
  className,
}: {
  data: TrendChartData
  className?: string
}) {
  const { title, labels, series, truncated } = data

  const chartData = useMemo(
    () => ({
      labels,
      datasets: series.map((s) => {
        if (!isBlueSeriesColor(s.color)) {
          return {
            type: 'bar' as const,
            label: s.label,
            data: s.values,
            backgroundColor: s.color,
            borderWidth: 0,
            borderRadius: 2,
            maxBarThickness: 18,
            order: 1,
            datalabels: { display: false },
          }
        }
        const ext = findExtremes(s.values)
        const isExtreme = (i: number) => i === ext.max || i === ext.min
        /* 칸이 많으면 일반 점은 숨기고 최고·최저 점만 남긴다 */
        const baseRadius = labels.length > 40 ? 0 : 2.5
        return {
          type: 'line' as const,
          label: s.label,
          data: s.values,
          borderColor: s.color,
          backgroundColor: 'transparent',
          borderWidth: 2,
          pointRadius: s.values.map((_, i) => (isExtreme(i) ? 4.5 : baseRadius)),
          pointHoverRadius: 5,
          pointBackgroundColor: s.color,
          pointBorderColor: s.values.map((_, i) => (isExtreme(i) ? '#fff' : s.color)),
          pointBorderWidth: s.values.map((_, i) => (isExtreme(i) ? 1.5 : 0)),
          tension: 0.3,
          fill: false,
          order: 0,
          datalabels: {
            display: (ctx: Context) => isExtreme(ctx.dataIndex),
            /* 최고는 점 위, 최저는 점 아래 */
            anchor: (ctx: Context) => (ctx.dataIndex === ext.max ? 'end' : 'start'),
            align: (ctx: Context) => (ctx.dataIndex === ext.max ? 'top' : 'bottom'),
            offset: 6,
            clamp: true,
            /* 배지형 — 지표 색 배경 + 흰 굵은 글씨 (라이트·다크·막대 위 모두 대비 확보) */
            backgroundColor: s.color,
            borderColor: '#fff',
            borderWidth: 1,
            borderRadius: 4,
            padding: { top: 3, bottom: 3, left: 6, right: 6 },
            color: '#fff',
            font: { size: 12, weight: 'bold' as const },
            formatter: (v: number, ctx: Context) =>
              `${ctx.dataIndex === ext.max ? '최고' : '최저'} ${formatValue(v)}`,
          },
        }
      }),
    }),
    [labels, series]
  )

  const options = useMemo<ChartOptions<'bar'>>(
    () => ({
      responsive: true,
      maintainAspectRatio: false,
      animation: false,
      /* 최고 배지가 그래프 위쪽에서 잘리지 않도록 여백 (배지 높이 약 22px + 간격) */
      layout: { padding: { top: 30 } },
      plugins: {
        /**
         * 값 라벨은 기본 끔 — 칸이 최대 31~366개라 전부 쓰면 겹친다.
         * 꺾은선 데이터셋에서만 최고·최저를 켜고, 나머지 값은 툴팁(같은 X축 전체 지표)으로 본다.
         */
        datalabels: { display: false },
        legend: {
          position: 'bottom',
          labels: { boxWidth: 10, font: { size: 10 }, color: AXIS_TEXT },
        },
        tooltip: { mode: 'index', intersect: false },
      },
      scales: {
        x: {
          grid: { display: false },
          ticks: {
            font: { size: 10 },
            color: AXIS_TEXT,
            maxRotation: 0,
            /* 데이터는 전부 그리고, 글자가 겹칠 때만 라벨을 건너뛴다 */
            autoSkip: true,
            autoSkipPadding: 6,
          },
        },
        y: {
          beginAtZero: true,
          ticks: { font: { size: 10 }, color: AXIS_TEXT },
          grid: { color: 'rgba(148,163,184,0.25)' },
        },
      },
    }),
    []
  )

  return (
    <section
      className={cn(
        'flex h-full min-h-0 min-w-0 flex-col overflow-hidden rounded border border-border bg-card',
        className
      )}
    >
      <h3 className="flex shrink-0 items-baseline gap-2 border-b border-border px-2.5 py-1.5 text-[12px] font-semibold text-foreground">
        {title}
        <span className="text-[11px] font-normal text-muted-foreground">
          {labels.length > 0 ? `${labels[0]} ~ ${labels[labels.length - 1]}` : ''}
        </span>
        {truncated ? (
          <span className="text-[11px] font-normal text-amber-600 dark:text-amber-400">
            최대 {TREND_RANGE_MAX_DAYS}일까지 표시합니다
          </span>
        ) : null}
      </h3>
      {labels.length === 0 ? (
        <div className="flex min-h-0 flex-1 items-center justify-center text-[12px] text-muted-foreground">
          조회 기간을 확인해 주세요.
        </div>
      ) : (
        /* 제목은 고정, 그래프만 좌우 스크롤 (폭이 충분하면 스크롤 없음) */
        <div className="min-h-0 flex-1 overflow-x-auto overflow-y-hidden">
          <div
            className="relative h-full p-2"
            style={{ minWidth: labels.length * MIN_SLOT_PX }}
          >
            <Chart
              type="bar"
              data={chartData as ChartData<'bar'>}
              options={options}
              plugins={CHART_PLUGINS}
            />
          </div>
        </div>
      )}
    </section>
  )
}
