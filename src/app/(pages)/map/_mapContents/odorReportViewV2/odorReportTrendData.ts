/**
 * V2 보고서 추이 그래프·카드 수치 (목업).
 * V1 buildCardMetricChartMock 과 같은 값 생성 방식이지만 X축을 건너뛰지 않는다.
 * - 일별: 0~23시 (1시간 단위)
 * - 주별: 월~일 7칸 (요일 표시)
 * - 월별: 1일~말일 (매일)
 * - 기간별: 시작일~종료일 (매일, 최대 TREND_RANGE_MAX_DAYS)
 */
import type { ReportStatCard } from '@/app/(pages)/(index)/odorPh/reportView/odorReportViewMock'
import {
  addDays,
  formatDayWithWeekday,
  parseIsoDay,
  type OdorReportPeriodModeV2,
  type OdorReportPeriodStateV2,
} from './odorReportPeriodV2'

/** 기간별 최대 일수 — 1년 */
export const TREND_RANGE_MAX_DAYS = 366

export type TrendSeries = {
  key: string
  label: string
  color: string
  values: number[]
}

export type TrendChartData = {
  title: string
  labels: string[]
  series: TrendSeries[]
  /** 기간별에서 TREND_RANGE_MAX_DAYS 를 넘어 뒤쪽이 잘렸는지 */
  truncated: boolean
}

const TITLE_BY_MODE: Record<OdorReportPeriodModeV2, string> = {
  daily: '일별 지표 추이',
  weekly: '주별 지표 추이',
  monthly: '월별 지표 추이',
  range: '기간별 지표 추이',
}

/** 카드 값 기간 스케일 (목업). 일·월·기간은 V1 scaleCardsForPeriod 와 동일, 주는 그 사이 */
const MODE_SCALE: Record<OdorReportPeriodModeV2, number> = {
  daily: 0.22,
  weekly: 0.35,
  monthly: 1,
  range: 0.55,
}

const INTEGER_UNITS = new Set(['개소', '건', '회', '부'])

function parseCardNumber(value: string): number {
  const n = Number(String(value).replace(/,/g, '').trim())
  if (Number.isFinite(n)) return n
  // 지점명 등 비숫자 — 시리즈용 목업 수치
  let h = 0
  for (let i = 0; i < value.length; i++) h = (h + value.charCodeAt(i) * (i + 1)) % 97
  return 12 + (h % 40)
}

function waveAt(i: number, n: number, seed: number): number {
  const t = n <= 1 ? 0 : i / (n - 1)
  const w =
    0.72 +
    0.18 * Math.sin(t * Math.PI * 2 + seed) +
    0.1 * Math.sin(t * Math.PI * 4 + seed * 1.7)
  return Math.max(0.35, w)
}

export function buildTrendLabels(period: OdorReportPeriodStateV2): string[] {
  if (period.mode === 'daily') {
    return Array.from({ length: 24 }, (_, h) => `${h}시`)
  }
  if (period.mode === 'weekly') {
    const labels: string[] = []
    for (let i = 0; i < 7; i++) {
      const d = parseIsoDay(addDays(period.weekStart, i))
      if (d) labels.push(formatDayWithWeekday(d))
    }
    return labels
  }
  if (period.mode === 'monthly') {
    const [y, m] = period.month.split('-').map((x) => Number(x))
    const now = new Date()
    const daysInMonth = new Date(y || now.getFullYear(), m || now.getMonth() + 1, 0).getDate()
    return Array.from({ length: daysInMonth }, (_, i) => `${i + 1}일`)
  }
  const from = parseIsoDay(period.from)
  const to = parseIsoDay(period.to)
  if (!from || !to || to < from) return []
  /** 해를 넘기면 같은 월/일이 겹치므로 연도(2자리)를 붙인다 */
  const crossYear = from.getFullYear() !== to.getFullYear()
  const labels: string[] = []
  const cursor = new Date(from)
  while (cursor <= to && labels.length < TREND_RANGE_MAX_DAYS) {
    const md = `${cursor.getMonth() + 1}/${cursor.getDate()}`
    labels.push(crossYear ? `${String(cursor.getFullYear()).slice(2)}/${md}` : md)
    cursor.setDate(cursor.getDate() + 1)
  }
  return labels
}

function rangeDays(period: OdorReportPeriodStateV2): number {
  const from = parseIsoDay(period.from)
  const to = parseIsoDay(period.to)
  if (!from || !to || to < from) return 0
  return Math.round((to.getTime() - from.getTime()) / 86_400_000) + 1
}

export function buildTrendChartData(
  cards: ReportStatCard[],
  period: OdorReportPeriodStateV2
): TrendChartData {
  const labels = buildTrendLabels(period)
  const n = labels.length
  const scale = MODE_SCALE[period.mode]
  const series = cards.map((c, idx) => {
    const base = Math.max(0.1, parseCardNumber(c.value) * scale)
    return {
      key: c.key,
      label: `${c.title}${c.sub ? ` (${c.sub})` : ''}`,
      color: c.accent,
      values: labels.map((_, i) => {
        const v = base * waveAt(i, n, idx + 1)
        return INTEGER_UNITS.has(c.sub ?? '')
          ? Math.max(0, Math.round(v))
          : Math.round(v * 10) / 10
      }),
    }
  })
  return {
    title: TITLE_BY_MODE[period.mode],
    labels,
    series,
    truncated: period.mode === 'range' && n >= TREND_RANGE_MAX_DAYS && rangeDays(period) > n,
  }
}

/** 기간 단위에 맞춘 카드 표시값 (목업) — V1 scaleCardsForPeriod 에 주별 추가 */
export function scaleCardsForPeriodV2(
  cards: ReportStatCard[],
  mode: OdorReportPeriodModeV2
): ReportStatCard[] {
  const scale = MODE_SCALE[mode]
  return cards.map((c) => {
    const n = Number(String(c.value).replace(/,/g, '').trim())
    if (!Number.isFinite(n)) return c
    const scaled = n * scale
    const display =
      c.sub === 'ppm' || c.sub === '일'
        ? (Math.round(scaled * 10) / 10).toString()
        : Math.round(scaled).toLocaleString('ko-KR')
    return { ...c, value: display }
  })
}
