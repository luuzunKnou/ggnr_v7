'use client'

import { useEffect, useMemo } from 'react'
import {
  Chart as ChartJS,
  CategoryScale,
  LinearScale,
  LineElement,
  LineController,
  PointElement,
  ScatterController,
  Filler,
  Tooltip,
  Legend,
  type ChartData,
  type ChartType,
  type ChartOptions,
  type TooltipModel,
} from 'chart.js'
import { Chart } from 'react-chartjs-2'
import annotationPlugin from 'chartjs-plugin-annotation'
import ChartDataLabels from 'chartjs-plugin-datalabels'
import {
  ppmZoneBoxAnnotations,
  thresholdLineAnnotation,
} from '@/app/(pages)/(index)/odorPh/odorAlertChartTheme'
import {
  ppmToOdorGrade,
  type PpmZoneBounds,
  type TrendPoint,
} from '@/app/(pages)/(index)/odorPh/odorAlertDetailMock'
import { ODOR_LIVE_GRADE_HEX } from '@/app/(pages)/(index)/odorPhV2/odorLiveStatusColors'
import { useTheme } from '@/app/(pages)/(index)/theme-provider'

ChartJS.register(
  CategoryScale,
  LinearScale,
  LineElement,
  LineController,
  PointElement,
  ScatterController,
  Filler,
  Tooltip,
  Legend,
  annotationPlugin,
  ChartDataLabels
)

type Props = {
  points: TrendPoint[]
  thresholdPpm: number
  zones: PpmZoneBounds
  className?: string
}

const TOOLTIP_ID = 'odor-alert-trend-tooltip'
const FAN_SPIN_STYLE_ID = 'odor-fan-spin-style'
const FAN_PATH =
  'M10.827 16.379a6.082 6.082 0 0 1-8.618-7.002l5.412 1.45a6.082 6.082 0 0 1 7.002-8.618l-1.45 5.412a6.082 6.082 0 0 1 8.618 7.002l-5.412-1.45a6.082 6.082 0 0 1-7.002 8.618l1.45-5.412Z'

function findPpmExtrema(points: TrendPoint[]) {
  if (points.length === 0) return { maxIdx: -1, minIdx: -1 }
  let maxIdx = 0
  let minIdx = 0
  for (let i = 1; i < points.length; i++) {
    if (points[i]!.ppm > points[maxIdx]!.ppm) maxIdx = i
    if (points[i]!.ppm < points[minIdx]!.ppm) minIdx = i
  }
  return { maxIdx, minIdx }
}

function ensureFanSpinStyle() {
  if (typeof document === 'undefined') return
  if (document.getElementById(FAN_SPIN_STYLE_ID)) return
  const style = document.createElement('style')
  style.id = FAN_SPIN_STYLE_ID
  style.textContent =
    '@keyframes odor-fan-spin{to{transform:rotate(360deg)}}'
  document.head.appendChild(style)
}

function renderExternalTooltip(
  context: { chart: ChartJS; tooltip: TooltipModel<ChartType> },
  points: TrendPoint[]
) {
  const { chart, tooltip } = context
  if (typeof document === 'undefined') return

  let el = document.getElementById(TOOLTIP_ID) as HTMLDivElement | null
  if (!el) {
    el = document.createElement('div')
    el.id = TOOLTIP_ID
    el.style.pointerEvents = 'none'
    el.style.position = 'fixed'
    el.style.zIndex = '9999'
    el.style.transition = 'opacity 0.12s ease'
    el.style.opacity = '0'
    document.body.appendChild(el)
  }

  if (tooltip.opacity === 0) {
    el.style.opacity = '0'
    return
  }

  const dataIndex = tooltip.dataPoints?.[0]?.dataIndex
  const pt = dataIndex != null ? points[dataIndex] : null
  if (!pt) {
    el.style.opacity = '0'
    return
  }

  ensureFanSpinStyle()
  const gradeHex = ODOR_LIVE_GRADE_HEX[ppmToOdorGrade(pt.ppm)]
  const runHex = pt.running ? '#22c55e' : '#eab308'
  const runLabel = pt.running ? '가동' : '대기'
  const spinStyle = pt.running
    ? 'animation:odor-fan-spin 2.4s linear infinite;'
    : ''

  el.innerHTML = `
    <div style="
      background:rgba(15,23,42,0.94);
      border:1px solid rgba(148,163,184,0.35);
      border-radius:6px;
      padding:8px 10px;
      font-size:12px;
      color:#e2e8f0;
      box-shadow:0 4px 12px rgba(0,0,0,0.35);
      display:flex;
      flex-direction:column;
      gap:6px;
      min-width:7rem;
    ">
      <div style="display:flex;align-items:center;gap:8px;">
        <span style="width:10px;height:10px;border-radius:2px;background:${gradeHex};flex-shrink:0;"></span>
        <span style="font-variant-numeric:tabular-nums;font-weight:600;">${pt.ppm.toFixed(1)} ppm</span>
      </div>
      <div style="display:flex;align-items:center;gap:6px;color:${runHex};font-weight:500;">
        <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="12" height="12"
          fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"
          style="flex-shrink:0;${spinStyle}">
          <path d="${FAN_PATH}"></path>
          <path d="M12 12v.01"></path>
        </svg>
        <span>${runLabel}</span>
      </div>
    </div>
  `

  const canvasRect = chart.canvas.getBoundingClientRect()
  el.style.opacity = '1'
  el.style.left = `${canvasRect.left + tooltip.caretX + 12}px`
  el.style.top = `${canvasRect.top + tooltip.caretY + 12}px`
}

/** 경향 — 표7 배경·자동가동 기준선·가동/정지 마커 */
export function OdorAlertTrendChart({
  points,
  thresholdPpm,
  zones,
  className,
}: Props) {
  const { maxIdx, minIdx } = useMemo(() => findPpmExtrema(points), [points])
  const { resolvedTheme } = useTheme()
  /** 라이트: 검정 · 다크(dark/dark_v2): 화이트 */
  const extremaLabelColor =
    resolvedTheme === 'dark' ? 'rgb(255, 255, 255)' : 'rgb(15, 23, 42)'

  useEffect(() => {
    return () => {
      document.getElementById(TOOLTIP_ID)?.remove()
    }
  }, [])

  const chartData = useMemo<ChartData>(() => {
    const labels = points.map((p) => p.label)
    return {
      labels,
      datasets: [
        {
          type: 'line' as const,
          label: 'ppm',
          data: points.map((p) => p.ppm),
          borderColor: 'rgb(59, 130, 246)',
          backgroundColor: 'rgba(59, 130, 246, 0.08)',
          borderWidth: 1.5,
          pointRadius: (ctx: { dataIndex: number }) =>
            ctx.dataIndex === maxIdx || ctx.dataIndex === minIdx ? 2.5 : 0,
          pointHoverRadius: 3,
          tension: 0.25,
          fill: false,
          order: 2,
          datalabels: {
            display: (ctx: { dataIndex: number }) => {
              const i = ctx.dataIndex
              return i === maxIdx || i === minIdx
            },
            /** 위·아래 고정 — 점과 대응. 끝만 x를 아주 살짝 안쪽으로 */
            align: (ctx: { dataIndex: number }) =>
              ctx.dataIndex === maxIdx ? 'top' : 'bottom',
            anchor: (ctx: { dataIndex: number }) =>
              ctx.dataIndex === maxIdx ? 'end' : 'start',
            offset: 4,
            xAdjust: (ctx: { dataIndex: number }) => {
              const i = ctx.dataIndex
              const n = points.length
              if (n > 1 && i === n - 1) return -6
              if (i === 0) return 6
              return 0
            },
            clamp: false,
            clip: false,
            color: extremaLabelColor,
            font: { size: 12, weight: 600 },
            formatter: (v: unknown) =>
              typeof v === 'number' ? v.toFixed(1) : '',
          },
        },
        {
          type: 'scatter' as const,
          label: '가동',
          data: points.map((p) => (p.running ? p.ppm : null)),
          backgroundColor: 'rgb(34, 197, 94)',
          borderColor: 'rgb(34, 197, 94)',
          pointStyle: 'circle',
          radius: 3.5,
          hoverRadius: 4,
          order: 1,
          spanGaps: false,
          datalabels: { display: false },
        },
        {
          type: 'scatter' as const,
          label: '정지',
          data: points.map((p) => (!p.running ? p.ppm : null)),
          backgroundColor: 'rgba(255,255,255,0.9)',
          borderColor: 'rgb(100, 116, 139)',
          borderWidth: 1.5,
          pointStyle: 'circle',
          radius: 3.5,
          hoverRadius: 4,
          order: 1,
          spanGaps: false,
          datalabels: { display: false },
        },
      ],
    }
  }, [points, maxIdx, minIdx, extremaLabelColor])

  const chartOptions = useMemo<ChartOptions>(
    () => ({
      responsive: true,
      maintainAspectRatio: false,
      animation: false,
      interaction: { mode: 'nearest', intersect: false },
      layout: {
        padding: { top: 16, right: 14, bottom: 4, left: 6 },
      },
      plugins: {
        legend: { display: false },
        datalabels: { display: false },
        tooltip: {
          enabled: false,
          external: (ctx) => renderExternalTooltip(ctx, points),
        },
        annotation: {
          annotations: {
            ...ppmZoneBoxAnnotations(zones, 'y'),
            ...thresholdLineAnnotation(thresholdPpm, 'y'),
          },
        },
      },
      scales: {
        x: {
          type: 'category',
          ticks: {
            maxRotation: 0,
            autoSkip: true,
            maxTicksLimit: 6,
            font: { size: 8 },
            color: 'rgb(148, 163, 184)',
          },
          grid: { display: false },
          border: { display: false },
        },
        y: {
          min: 0,
          max: zones.chartMax,
          ticks: {
            font: { size: 8 },
            color: 'rgb(148, 163, 184)',
            maxTicksLimit: 5,
          },
          grid: { color: 'rgba(148, 163, 184, 0.15)' },
          border: { display: false },
        },
      },
    }),
    [zones, thresholdPpm, points]
  )

  return (
    <div className={className ?? 'h-[200px] w-full shrink-0'}>
      <Chart
        key={extremaLabelColor}
        type="line"
        data={chartData}
        options={chartOptions}
      />
    </div>
  )
}
