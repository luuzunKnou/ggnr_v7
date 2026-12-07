'use client'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { cn } from '@/lib/utils'
import { OdorReportExportButtons } from '@/app/(pages)/(index)/odorPh/reportView/OdorReportExportButtons'
import { CheckboxSelectDropdown } from '@/app/(pages)/map/_mapContents/wtlAdmin/networkMap/CheckboxSelectDropdown'
import { useOdorReportEmdOptions } from './useOdorReportEmdOptions'
import {
  ODOR_REPORT_PERIOD_OPTIONS_V2,
  addDays,
  formatWeekRange,
  mondayOf,
  thisWeekStart,
  type OdorReportPeriodStateV2,
} from './odorReportPeriodV2'

const DATE_INPUT_CLASS =
  'h-7 cursor-pointer rounded border border-border bg-background px-1.5 text-[11px] text-foreground'

const WEEK_STEP_BTN_CLASS =
  'inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded border border-border bg-background text-muted-foreground hover:bg-muted hover:text-foreground'

/**
 * 기간 단위 칩(일별/주별/월별/기간별) + 달력 입력(+행정동·엑셀/PDF).
 * 주별: 날짜 하나를 고르면 그 날이 속한 주(월~일)로 맞추고, 이전·다음 주로 이동할 수 있다.
 */
export function OdorReportPeriodBarV2({
  value,
  onChange,
  showEmd = false,
  className,
}: {
  value: OdorReportPeriodStateV2
  onChange: (next: OdorReportPeriodStateV2) => void
  showEmd?: boolean
  className?: string
}) {
  const set = (patch: Partial<OdorReportPeriodStateV2>) => onChange({ ...value, ...patch })
  const emdOptions = useOdorReportEmdOptions()

  return (
    <div
      data-odor-report-search
      className={cn(
        'flex flex-wrap items-center gap-2 border-b border-border bg-muted/20 px-2 py-1.5',
        className
      )}
    >
      <div className="standard-filter-chips">
        {ODOR_REPORT_PERIOD_OPTIONS_V2.map((opt) => (
          <button
            key={opt.value}
            type="button"
            title={opt.label}
            onClick={() =>
              /* 주별은 누를 때마다 이번 주로 — 이전에 옮겨 둔 주가 남지 않게 */
              set(
                opt.value === 'weekly'
                  ? { mode: 'weekly', weekStart: thisWeekStart() }
                  : { mode: opt.value }
              )
            }
            className={cn(
              'standard-filter-chip cursor-pointer',
              value.mode === opt.value && 'standard-filter-chip-active'
            )}
          >
            {opt.label}
          </button>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-1.5">
        {value.mode === 'daily' ? (
          <input
            type="date"
            title="일자"
            value={value.day}
            onChange={(e) => set({ day: e.target.value })}
            className={DATE_INPUT_CLASS}
          />
        ) : null}
        {value.mode === 'weekly' ? (
          <>
            <button
              type="button"
              title="이전 주"
              aria-label="이전 주"
              onClick={() => set({ weekStart: addDays(value.weekStart, -7) })}
              className={WEEK_STEP_BTN_CLASS}
            >
              <ChevronLeft className="h-3.5 w-3.5" aria-hidden />
            </button>
            <input
              type="date"
              title="주 선택 (고른 날짜가 속한 주)"
              value={value.weekStart}
              onChange={(e) => {
                if (e.target.value) set({ weekStart: mondayOf(e.target.value) })
              }}
              className={DATE_INPUT_CLASS}
            />
            <button
              type="button"
              title="다음 주"
              aria-label="다음 주"
              onClick={() => set({ weekStart: addDays(value.weekStart, 7) })}
              className={WEEK_STEP_BTN_CLASS}
            >
              <ChevronRight className="h-3.5 w-3.5" aria-hidden />
            </button>
            <span className="text-[11px] text-muted-foreground tabular-nums">
              {formatWeekRange(value.weekStart)}
            </span>
          </>
        ) : null}
        {value.mode === 'monthly' ? (
          <input
            type="month"
            title="월"
            value={value.month}
            onChange={(e) => set({ month: e.target.value })}
            className={DATE_INPUT_CLASS}
          />
        ) : null}
        {value.mode === 'range' ? (
          <>
            <input
              type="date"
              title="시작일"
              value={value.from}
              onChange={(e) => set({ from: e.target.value })}
              className={DATE_INPUT_CLASS}
            />
            <span className="text-[11px] text-muted-foreground">~</span>
            <input
              type="date"
              title="종료일"
              value={value.to}
              onChange={(e) => set({ to: e.target.value })}
              className={DATE_INPUT_CLASS}
            />
          </>
        ) : null}
      </div>
      {showEmd ? (
        /* 관제 지점 V2와 같은 체크박스 다중 선택 — 미선택 = 전체 */
        <CheckboxSelectDropdown
          className="w-[7.5rem] shrink-0"
          label="행정동"
          title="행정동"
          placeholder="행정동"
          options={emdOptions}
          value={value.emds}
          onChange={(emds) => set({ emds })}
        />
      ) : null}
      <div className="ml-auto">
        <OdorReportExportButtons />
      </div>
    </div>
  )
}
