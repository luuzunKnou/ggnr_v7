'use client'

import { useEffect, useMemo, useState } from 'react'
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
  type ChartDataset,
  type ChartOptions,
} from 'chart.js'
import { Chart } from 'react-chartjs-2'
import annotationPlugin from 'chartjs-plugin-annotation'
import ChartDataLabels from 'chartjs-plugin-datalabels'
import { thresholdLineAnnotation } from '@/app/(pages)/(index)/odorPh/odorAlertChartTheme'
import type { PpmZoneBounds } from '@/app/(pages)/(index)/odorPh/odorAlertDetailMock'
import { useTheme } from '@/app/(pages)/(index)/theme-provider'
import {
  gradeBandBoxAnnotations,
  type CompareSeries,
} from '../odorDashboard2TrendCompareMock'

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
  series: CompareSeries[]
  thresholdPpm: number
  zones: PpmZoneBounds
}

/** 마커 아이콘 크기(px) — 지점 색 원 배경 + 흰 아이콘 */
const MARKER_ICON_PX = 18

/** lucide `fan` / `pause` 경로 (viewBox 24) — 팝업·목록 운행상태 아이콘과 동일 계열 */
const MARKER_ICON_PATH = {
  start:
    '<path d="M10.827 16.379a6.082 6.082 0 0 1-8.618-7.002l5.412 1.45a6.082 6.082 0 0 1 7.002-8.618l-1.45 5.412a6.082 6.082 0 0 1 8.618 7.002l-5.412-1.45a6.082 6.082 0 0 1-7.002 8.618l1.45-5.412Z"/><path d="M12 12v.01"/>',
  end: '<rect x="14" y="4" width="4" height="16" rx="1"/><rect x="6" y="4" width="4" height="16" rx="1"/>',
} as const

type MarkerKind = keyof typeof MARKER_ICON_PATH

const markerIconCache = new Map<string, HTMLImageElement>()

/**
 * 저감 가동 시작(팬)·완료(일시정지) 마커 이미지 — 지점 선 색으로 칠해 지점 구분 유지.
 * SVG 이미지라 차트 HiDPI 배율에서도 선명하게 그려진다.
 */
function getMarkerIcon(kind: MarkerKind, color: string): HTMLImageElement | null {
  if (typeof window === 'undefined') return null
  const key = `${kind}|${color}`
  const cached = markerIconCache.get(key)
  if (cached) return cached
  /* 지점 색 원 + 흰 아이콘 — 흰 원에 색 아이콘은 작은 크기에서 모양이 묻힘 */
  const iconFill = kind === 'end' ? '#ffffff' : 'none'
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${MARKER_ICON_PX}" height="${MARKER_ICON_PX}" viewBox="0 0 24 24">` +
    `<circle cx="12" cy="12" r="11.25" fill="${color}" stroke="#ffffff" stroke-width="1.5"/>` +
    `<g transform="translate(4 4) scale(0.6667)" fill="${iconFill}" stroke="#ffffff" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">` +
    MARKER_ICON_PATH[kind] +
    `</g></svg>`
  const img = new Image(MARKER_ICON_PX, MARKER_ICON_PX)
  img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
  markerIconCache.set(key, img)
  return img
}

/** 최댓/최솟값 라벨이 들어갈 여유(px) — 글자 12px + offset 4 + 점 여백 */
const EXTREMA_LABEL_ROOM_PX = 22

type ExtremaLabelCtx = {
  dataIndex: number
  datasetIndex: number
  chart: {
    chartArea?: { top: number; bottom: number }
    getDatasetMeta: (i: number) => { data: Array<{ y?: number } | undefined> }
  }
}

/** 라벨을 점 위('up')/아래('down') 중 어디에 둘지 — 그래프 끝에 닿으면 안쪽으로 */
function extremaLabelSide(ctx: ExtremaLabelCtx, isMax: boolean): 'up' | 'down' {
  const area = ctx.chart.chartArea
  const y = ctx.chart.getDatasetMeta(ctx.datasetIndex).data[ctx.dataIndex]?.y
  if (!area || typeof y !== 'number') return isMax ? 'up' : 'down'
  if (isMax) return y - area.top < EXTREMA_LABEL_ROOM_PX ? 'down' : 'up'
  return area.bottom - y < EXTREMA_LABEL_ROOM_PX ? 'up' : 'down'
}

/** 가동 시작·완료 인덱스 */
function abatementMarkers(points: { ppm: number; running: boolean }[]) {
  const starts: number[] = []
  const ends: number[] = []
  for (let i = 0; i < points.length; i++) {
    const prev = i > 0 ? points[i - 1].running : false
    const cur = points[i].running
    if (!prev && cur) starts.push(i)
    if (prev && !cur) ends.push(i)
  }
  return { starts, ends }
}

/** 추이비교 — 다중 선 + 등급 배경 + 저감 시작(팬)/완료(일시정지) + 가동 구간 굵은 선 */
export function OdorTrendCompareChart({ series, thresholdPpm, zones }: Props) {
  const { resolvedTheme } = useTheme()
  /** 마커 SVG 로드 완료 시 다시 그리기 */
  const [iconTick, setIconTick] = useState(0)
  /**
   * 이번 렌더에서 마커 이미지가 모두 준비됐는지 — chartData가 이 값으로 아이콘/삼각형을 고른다.
   * (이미지가 렌더와 effect 사이에 로드되면 load 이벤트를 놓치므로, effect에서 이 값과 비교해 다시 그린다)
   */
  const iconsReady =
    typeof window !== 'undefined' &&
    series.every((s) =>
      (['start', 'end'] as const).every((kind) => getMarkerIcon(kind, s.color)?.complete === true)
    )
  useEffect(() => {
    if (iconsReady) return
    let alive = true
    const pending: HTMLImageElement[] = []
    for (const s of series) {
      for (const kind of ['start', 'end'] as const) {
        const img = getMarkerIcon(kind, s.color)
        if (img && !img.complete) pending.push(img)
      }
    }
    /* 렌더 때는 미완료였는데 지금은 완료 — 이벤트는 이미 지나갔으니 바로 다시 그림 */
    if (pending.length === 0) {
      setIconTick((t) => t + 1)
      return
    }
    let left = pending.length
    const done = () => {
      left -= 1
      if (left === 0 && alive) setIconTick((t) => t + 1)
    }
    for (const img of pending) {
      img.addEventListener('load', done, { once: true })
      img.addEventListener('error', done, { once: true })
    }
    return () => {
      alive = false
      for (const img of pending) {
        img.removeEventListener('load', done)
        img.removeEventListener('error', done)
      }
    }
  }, [series, iconsReady])
  /** 라이트: 검정 · 다크(dark/dark_v2): 화이트 */
  const extremaLabelColor =
    resolvedTheme === 'dark' ? 'rgb(255, 255, 255)' : 'rgb(15, 23, 42)'

  const chartData = useMemo(() => {
    const labels = series[0]?.points.map((p) => p.label) ?? []
    const datasets: ChartDataset[] = []

    series.forEach((s) => {
      const runningFlags = s.points.map((p) => p.running)
      const ppms = s.points.map((p) => p.ppm)
      let maxIdx = 0
      let minIdx = 0
      for (let i = 1; i < ppms.length; i++) {
        if (ppms[i]! > ppms[maxIdx]!) maxIdx = i
        if (ppms[i]! < ppms[minIdx]!) minIdx = i
      }
      datasets.push({
        type: 'line',
        label: s.label,
        data: ppms,
        borderColor: s.color,
        backgroundColor: s.color,
        borderWidth: 1.5,
        pointRadius: 0,
        pointHoverRadius: 3,
        tension: 0.25,
        fill: false,
        order: 3,
        segment: {
          borderWidth: (ctx) => {
            const i = ctx.p0DataIndex
            return runningFlags[i] ? 3.25 : 1.5
          },
        },
        datalabels: {
          display: (ctx: { dataIndex: number }) =>
            ctx.dataIndex === maxIdx || ctx.dataIndex === minIdx,
          /**
           * 최댓값은 점 위·최솟값은 점 아래가 기본.
           * 점이 그래프 위·아래 끝에 붙어 있으면(예: y축 표시 상한) 라벨이 잘리므로 안쪽으로 뒤집는다.
           */
          align: (ctx: ExtremaLabelCtx) =>
            extremaLabelSide(ctx, ctx.dataIndex === maxIdx) === 'up' ? 'top' : 'bottom',
          anchor: (ctx: ExtremaLabelCtx) =>
            extremaLabelSide(ctx, ctx.dataIndex === maxIdx) === 'up' ? 'end' : 'start',
          offset: 4,
          xAdjust: (ctx: { dataIndex: number }) => {
            const i = ctx.dataIndex
            const n = ppms.length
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
      } as ChartDataset)

      const { starts, ends } = abatementMarkers(s.points)
      const startIcon = getMarkerIcon('start', s.color)
      const endIcon = getMarkerIcon('end', s.color)
      const startReady = startIcon?.complete === true
      const endReady = endIcon?.complete === true
      datasets.push({
        type: 'scatter',
        label: `${s.label}·시작`,
        data: s.points.map((p, i) => (starts.includes(i) ? p.ppm : null)),
        backgroundColor: s.color,
        borderColor: '#fff',
        borderWidth: 1,
        /** 이미지 로드 전·SSR은 마커를 그리지 않음(대체 도형 없음) — 로드 후 아이콘으로 표시 */
        pointStyle: startReady ? startIcon : 'circle',
        radius: startReady ? MARKER_ICON_PX / 2 : 0,
        hoverRadius: startReady ? MARKER_ICON_PX / 2 + 1 : 0,
        order: 1,
        spanGaps: false,
        datalabels: { display: false },
      } as ChartDataset)
      datasets.push({
        type: 'scatter',
        label: `${s.label}·완료`,
        data: s.points.map((p, i) => (ends.includes(i) ? p.ppm : null)),
        backgroundColor: s.color,
        borderColor: '#fff',
        borderWidth: 1,
        pointStyle: endReady ? endIcon : 'circle',
        radius: endReady ? MARKER_ICON_PX / 2 : 0,
        hoverRadius: endReady ? MARKER_ICON_PX / 2 + 1 : 0,
        order: 1,
        spanGaps: false,
        datalabels: { display: false },
      } as ChartDataset)
    })

    return { labels, datasets } satisfies ChartData
    // iconTick: 마커 SVG 로드 후 이미지로 교체
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [series, extremaLabelColor, iconTick, iconsReady])

  const chartOptions = useMemo<ChartOptions>(
    () => ({
      responsive: true,
      maintainAspectRatio: false,
      animation: false,
      /** 같은 x(시각)의 모든 지점 값을 한 툴팁에 */
      interaction: { mode: 'index', intersect: false },
      layout: {
        padding: { top: 16, right: 14, bottom: 4, left: 6 },
      },
      plugins: {
        legend: {
          display: true,
          position: 'bottom',
          labels: {
            boxWidth: 10,
            boxHeight: 2,
            font: { size: 9 },
            filter: (item) =>
              !String(item.text ?? '').includes('·시작') &&
              !String(item.text ?? '').includes('·완료'),
          },
        },
        /** 타 화면 전역 등록 시 점 옆 ppm 표시 차단 — hover 툴팁만 */
        datalabels: { display: false },
        tooltip: {
          boxPadding: 6,
          filter: (item) => {
            const name = String(item.dataset.label ?? '')
            if (name.includes('·시작') || name.includes('·완료')) return false
            const parsed = item.parsed as { y?: number | null }
            return typeof parsed.y === 'number'
          },
          callbacks: {
            /** 여러 지점 구분 — 색 칸은 지점 선 색 */
            labelColor: (ctx) => {
              const hex = String(ctx.dataset.borderColor ?? '#94a3b8')
              return {
                borderColor: hex,
                backgroundColor: hex,
                borderWidth: 1,
                borderRadius: 2,
              }
            },
            label: (ctx) => {
              const name = ctx.dataset.label ?? ''
              const parsed = ctx.parsed as { y?: number }
              const v = typeof parsed.y === 'number' ? parsed.y : 0
              return `${name}: ${v.toFixed(1)} ppm`
            },
          },
        },
        annotation: {
          annotations: {
            ...gradeBandBoxAnnotations(zones),
            /** 기준 점선은 지점 선·마커 아래에 — 저감 아이콘이 가려지지 않게 */
            ...Object.fromEntries(
              Object.entries(thresholdLineAnnotation(thresholdPpm, 'y')).map(
                ([k, v]) => [k, { ...v, drawTime: 'beforeDatasetsDraw' as const }]
              )
            ),
          },
        },
      },
      scales: {
        x: {
          type: 'category',
          ticks: {
            maxRotation: 0,
            autoSkip: true,
            maxTicksLimit: 8,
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
            maxTicksLimit: 6,
          },
          grid: { color: 'rgba(148, 163, 184, 0.15)' },
          border: { display: false },
        },
      },
    }),
    [zones, thresholdPpm]
  )

  return (
    <div className="h-full min-h-[140px] w-full">
      <Chart
        key={extremaLabelColor}
        type="line"
        data={chartData}
        options={chartOptions}
      />
    </div>
  )
}
