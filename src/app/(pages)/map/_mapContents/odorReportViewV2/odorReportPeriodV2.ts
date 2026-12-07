/**
 * V2 보고서 기간 단위 — V1(일보/월보/기간)에 주별을 더한다.
 * V1 OdorReportPeriodState 와 필드 호환(mode 확장 + weekStart 추가).
 */
import {
  defaultOdorReportPeriodState,
  type OdorReportPeriodState,
} from '@/app/(pages)/(index)/odorPh/reportView/OdorReportPeriodBar'

export type OdorReportPeriodModeV2 = 'daily' | 'weekly' | 'monthly' | 'range'

export type OdorReportPeriodStateV2 = Omit<OdorReportPeriodState, 'mode' | 'emd'> & {
  mode: OdorReportPeriodModeV2
  /** 주별 — 해당 주 월요일 (YYYY-MM-DD) */
  weekStart: string
  /** 행정동 다중 선택 — 빈 배열이면 전체 (관제 지점 V2 필터와 같은 규칙) */
  emds: string[]
}

export const ODOR_REPORT_PERIOD_OPTIONS_V2: { value: OdorReportPeriodModeV2; label: string }[] = [
  { value: 'daily', label: '일별' },
  { value: 'weekly', label: '주별' },
  { value: 'monthly', label: '월별' },
  { value: 'range', label: '기간별' },
]

const WEEKDAY_KO = ['일', '월', '화', '수', '목', '금', '토'] as const

/** YYYY-MM-DD → 로컬 자정 Date (UTC 해석으로 하루 밀리는 것 방지) */
export function parseIsoDay(iso: string): Date | null {
  const d = new Date(`${iso}T00:00:00`)
  return Number.isNaN(d.getTime()) ? null : d
}

/** Date → YYYY-MM-DD (로컬 기준) */
export function toIsoDay(d: Date): string {
  const mm = String(d.getMonth() + 1).padStart(2, '0')
  const dd = String(d.getDate()).padStart(2, '0')
  return `${d.getFullYear()}-${mm}-${dd}`
}

/** 그 날이 속한 주의 월요일 (주 = 월~일) */
export function mondayOf(iso: string): string {
  const d = parseIsoDay(iso)
  if (!d) return iso
  const offset = (d.getDay() + 6) % 7 // 월=0 … 일=6
  d.setDate(d.getDate() - offset)
  return toIsoDay(d)
}

export function addDays(iso: string, days: number): string {
  const d = parseIsoDay(iso)
  if (!d) return iso
  d.setDate(d.getDate() + days)
  return toIsoDay(d)
}

/** 8/10(월) 형식 */
export function formatDayWithWeekday(d: Date): string {
  return `${d.getMonth() + 1}/${d.getDate()}(${WEEKDAY_KO[d.getDay()]})`
}

/** 주 범위 표기 — 8/10(월) ~ 8/16(일) */
export function formatWeekRange(weekStart: string): string {
  const from = parseIsoDay(weekStart)
  const to = parseIsoDay(addDays(weekStart, 6))
  if (!from || !to) return ''
  return `${formatDayWithWeekday(from)} ~ ${formatDayWithWeekday(to)}`
}

/** 이번 주 월요일 — 오늘(Asia/Seoul, V1 기본값과 같은 기준)이 속한 주 */
export function thisWeekStart(): string {
  return mondayOf(defaultOdorReportPeriodState().day)
}

export function defaultOdorReportPeriodStateV2(): OdorReportPeriodStateV2 {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars -- V1 단일 emd 는 emds 로 대체
  const { emd: _emd, ...base } = defaultOdorReportPeriodState()
  return { ...base, weekStart: thisWeekStart(), emds: [] }
}
