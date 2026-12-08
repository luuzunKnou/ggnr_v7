'use client'
import { useMemo } from 'react'
import {
  Chart as ChartJS,
  ArcElement,
  DoughnutController,
  Legend,
  Tooltip,
  type ChartData,
  type ChartOptions,
  type Plugin,
} from 'chart.js'
import ChartDataLabels, { type Context } from 'chartjs-plugin-datalabels'
import { Doughnut } from 'react-chartjs-2'
import { cn } from '@/lib/utils'
import type { ReportPieSlice } from '@/app/(pages)/(index)/odorPh/reportView/odorReportViewMock'

ChartJS.register(ArcElement, DoughnutController, Tooltip, Legend)

/** 이 비율(%) 미만 조각은 비율 글자를 숨긴다 — 좁은 조각에 글자가 넘치는 것 방지 (값은 범례·툴팁) */
const MIN_LABEL_PERCENT = 6

/** 도넛 구멍 크기 — 가운데 합계 자리 */
const CUTOUT = '58%'

/** 조각 안 비율 글자색 */
const LABEL_TEXT = '#fff'
const LEGEND_TEXT = 'rgb(100,116,139)'

function formatCount(v: number): string {
  return v.toLocaleString('ko-KR')
}

function percentOf(v: number, total: number): number {
  return total > 0 ? (v / total) * 100 : 0
}

/** 테마 CSS 변수 읽기 (캔버스는 CSS 변수를 직접 못 쓰므로 그릴 때 읽는다) */
function cssVar(el: HTMLElement, name: string, fallback: string): string {
  const v = getComputedStyle(el).getPropertyValue(name).trim()
  return v || fallback
}

/** 도넛 가운데 '합계 / 숫자' — 라이트·다크 테마 글자색을 따른다 */
const centerTotalPlugin: Plugin<'doughnut'> = {
  id: 'odorReportCenterTotal',
  afterDraw(chart) {
    const meta = chart.getDatasetMeta(0)
    const arc = meta.data[0] as unknown as { x: number; y: number } | undefined
    if (!arc) return
    const total = (chart.data.datasets[0]?.data ?? []).reduce<number>(
      (sum, v) => sum + (Number(v) || 0),
      0
    )
    const { ctx, canvas } = chart
    const family = ChartJS.defaults.font.family
    ctx.save()
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillStyle = cssVar(canvas, '--muted-foreground', LEGEND_TEXT)
    ctx.font = `12px ${family}`
    ctx.fillText('합계', arc.x, arc.y - 12)
    ctx.fillStyle = cssVar(canvas, '--foreground', '#0f172a')
    ctx.font = `600 20px ${family}`
    ctx.fillText(formatCount(total), arc.x, arc.y + 10)
    ctx.restore()
  },
}

/** 값 라벨·가운데 합계 플러그인은 이 그래프에만 연결 */
const CHART_PLUGINS: Plugin<'doughnut'>[] = [
  ChartDataLabels as Plugin<'doughnut'>,
  centerTotalPlugin,
]

/**
 * V2 보고서 비율 도넛 그래프.
 * - 조각 안에는 비율만, 모든 조각 흰 글자 (외곽선 없음)
 * - 가운데 합계, 건수는 범례·툴팁
 */
export function OdorReportPieChartV2({
  title,
  slices,
  className,
}: {
  title: string
  slices: ReportPieSlice[]
  className?: string
}) {
  const total = useMemo(() => slices.reduce((sum, s) => sum + s.value, 0), [slices])

  const data = useMemo<ChartData<'doughnut'>>(
    () => ({
      labels: slices.map((s) => s.label),
      datasets: [
        {
          data: slices.map((s) => s.value),
          backgroundColor: slices.map((s) => s.color),
          borderWidth: 2,
          /* 조각 사이 구분선 = 카드 배경색 (라이트 흰색, 다크에서는 어두운 카드색) */
          borderColor: (ctx) => cssVar(ctx.chart.canvas, '--card', '#fff'),
        },
      ],
    }),
    [slices]
  )

  const options = useMemo<ChartOptions<'doughnut'>>(
    () => ({
      responsive: true,
      maintainAspectRatio: false,
      animation: false,
      cutout: CUTOUT,
      layout: { padding: 4 },
      plugins: {
        legend: {
          position: 'right',
          labels: {
            boxWidth: 10,
            font: { size: 11 },
            color: LEGEND_TEXT,
            /* 조각에는 비율만 쓰므로 건수는 범례에 붙인다 */
            generateLabels: (chart) => {
              const base = ChartJS.overrides.doughnut.plugins.legend.labels.generateLabels(chart)
              return base.map((item, i) => ({
                ...item,
                text: `${item.text} ${formatCount(slices[i]?.value ?? 0)}`,
              }))
            },
          },
        },
        tooltip: {
          callbacks: {
            label: (ctx) => {
              const v = Number(ctx.parsed) || 0
              const pct = Math.round(percentOf(v, total) * 10) / 10
              return ` ${ctx.label}: ${formatCount(v)}건 (${pct}%)`
            },
          },
        },
        datalabels: {
          display: (ctx: Context) =>
            percentOf(Number(ctx.dataset.data[ctx.dataIndex]) || 0, total) >= MIN_LABEL_PERCENT,
          /* 모든 조각 흰 글자 (외곽선 없음) */
          color: LABEL_TEXT,
          font: { size: 14, weight: 'normal' },
          formatter: (v: number) => `${Math.round(percentOf(v, total))}%`,
        },
      },
    }),
    [slices, total]
  )

  return (
    <section
      className={cn(
        'flex h-full min-h-0 min-w-0 flex-col overflow-hidden rounded border border-border bg-card',
        className
      )}
    >
      <h3 className="shrink-0 border-b border-border px-2.5 py-1.5 text-[12px] font-semibold text-foreground">
        {title}
      </h3>
      <div className="relative min-h-0 flex-1 p-2">
        <Doughnut data={data} options={options} plugins={CHART_PLUGINS} />
      </div>
    </section>
  )
}
