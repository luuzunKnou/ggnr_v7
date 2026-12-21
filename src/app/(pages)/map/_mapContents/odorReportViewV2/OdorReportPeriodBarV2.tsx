'use client'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { cn } from '@/lib/utils'
import { OdorReportExportButtons } from '@/app/(pages)/(index)/odorPh/reportView/OdorReportExportButtons'
import { CheckboxSelectDropdown } from '@/app/(pages)/map/_mapContents/wtlAdmin/networkMap/CheckboxSelectDropdown'
import {
  OdorDatePicker,
  OdorMonthPicker,
  OdorWeekPicker,
} from '@/app/(pages)/map/_mapContents/odorAdminV2/OdorDatePicker'
import { useOdorReportEmdOptions } from './useOdorReportEmdOptions'
import {
  ODOR_REPORT_PERIOD_OPTIONS_V2,
  addDays,
  thisWeekStart,
  type OdorReportPeriodStateV2,
} from './odorReportPeriodV2'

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
  onExcel,
  className,
}: {
  value: OdorReportPeriodStateV2
  onChange: (next: OdorReportPeriodStateV2) => void
  showEmd?: boolean
  /** 엑셀 — 보안서약 후 다운로드 */
  onExcel?: () => void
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
          <OdorDatePicker
            title="일자"
            value={value.day}
            onChange={(day) => set({ day })}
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
            {/* 입력칸에 주 범위(월~일)를 바로 표시 — 별도 범위 글자는 생략 */}
            <OdorWeekPicker
              title="주 선택 (고른 날짜가 속한 주)"
              value={value.weekStart}
              onChange={(weekStart) => set({ weekStart })}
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
          </>
        ) : null}
        {value.mode === 'monthly' ? (
          <OdorMonthPicker
            title="월"
            value={value.month}
            onChange={(month) => set({ month })}
          />
        ) : null}
        {value.mode === 'range' ? (
          <>
            {/* 시작일 ≤ 종료일 — 반대쪽 날짜를 넘는 날은 고를 수 없게 */}
            <OdorDatePicker
              title="시작일"
              value={value.from}
              max={value.to || undefined}
              onChange={(from) => set({ from })}
            />
            <span className="text-[11px] text-muted-foreground">~</span>
            <OdorDatePicker
              title="종료일"
              value={value.to}
              min={value.from || undefined}
              onChange={(to) => set({ to })}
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
        <OdorReportExportButtons showPdf={false} accentExcel onExcel={onExcel} />
      </div>
    </div>
  )
}
