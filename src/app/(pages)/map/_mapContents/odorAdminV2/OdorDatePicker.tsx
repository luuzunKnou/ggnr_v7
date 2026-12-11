'use client'

/**
 * odorAdminV2 공용 날짜 선택 — 브라우저 기본 달력 대신 DayPicker + Radix Popover.
 * dark_v2 / light 테마 토큰(popover·muted·primary·border)만 써서 화면 톤과 맞춘다.
 *
 * - OdorDatePicker  : 하루 — 값 'YYYY-MM-DD' (<input type="date"> 와 같음)
 * - OdorWeekPicker  : 주(월~일) — 값 = 그 주 월요일 'YYYY-MM-DD'
 * - OdorMonthPicker : 월 — 값 'YYYY-MM' (<input type="month"> 와 같음)
 * - OdorDateTimePicker : 날짜+시각 — 값 'YYYY-MM-DDTHH:mm' (<input type="datetime-local"> 와 같음)
 */
import { useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import * as Popover from '@radix-ui/react-popover'
import { DayPicker, type ClassNames } from '@daypicker/react'
import { ko } from '@daypicker/react/locale'
import { CalendarDays, ChevronLeft, ChevronRight } from 'lucide-react'
import { cn } from '@/lib/utils'
import { MAP_UI_Z } from '@/lib/mapUiZIndex'

const WEEKDAY_KO = ['일', '월', '화', '수', '목', '금', '토'] as const

/** YYYY-MM-DD → 로컬 자정 Date (UTC 해석으로 하루 밀리는 것 방지) */
function parseIso(iso: string): Date | undefined {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return undefined
  const d = new Date(`${iso}T00:00:00`)
  return Number.isNaN(d.getTime()) ? undefined : d
}

function toIso(d: Date): string {
  const mm = String(d.getMonth() + 1).padStart(2, '0')
  const dd = String(d.getDate()).padStart(2, '0')
  return `${d.getFullYear()}-${mm}-${dd}`
}

function addDaysDate(d: Date, days: number): Date {
  const n = new Date(d)
  n.setDate(n.getDate() + days)
  return n
}

/** 그 날이 속한 주의 월요일 (주 = 월~일) */
function mondayOfDate(d: Date): Date {
  return addDaysDate(d, -((d.getDay() + 6) % 7))
}

/** 2026-12-08 (월) */
function formatDayLabel(d: Date | undefined): string {
  if (!d) return '날짜 선택'
  return `${toIso(d)} (${WEEKDAY_KO[d.getDay()]})`
}

/** 2026-12-07 (월) ~ 12-13 (일) */
function formatWeekLabel(monday: Date | undefined): string {
  if (!monday) return '주 선택'
  const sun = addDaysDate(monday, 6)
  const mm = String(sun.getMonth() + 1).padStart(2, '0')
  const dd = String(sun.getDate()).padStart(2, '0')
  const end = sun.getFullYear() === monday.getFullYear() ? `${mm}-${dd}` : toIso(sun)
  return `${toIso(monday)} (월) ~ ${end} (일)`
}

const NAV_BTN_CLASS =
  'inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded text-muted-foreground hover:bg-muted hover:text-foreground disabled:pointer-events-none disabled:opacity-40'

/**
 * DayPicker 기본 CSS(style.css)는 쓰지 않고 Tailwind 로만 그린다.
 * selected·today·outside 는 날짜 칸(td)에 붙으므로 안쪽 버튼을 [&>button] 으로 칠한다.
 */
const DAY_PICKER_CLASSNAMES: Partial<ClassNames> = {
  root: 'relative text-foreground',
  months: 'flex flex-col',
  month: 'flex flex-col gap-1',
  month_caption: 'flex h-7 items-center justify-center',
  caption_label: 'text-[12px] font-medium',
  nav: 'absolute inset-x-0 top-0 flex h-7 items-center justify-between',
  button_previous: NAV_BTN_CLASS,
  button_next: NAV_BTN_CLASS,
  month_grid: 'border-collapse',
  weekday: 'h-7 w-8 text-center text-[11px] font-normal text-muted-foreground',
  day: 'p-0 text-center',
  day_button:
    'inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded text-[12px] font-normal tabular-nums transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary',
  /* 선택일 — primary 채움 (탭 밑줄·링크와 같은 «선택» 색) */
  selected:
    '[&>button]:bg-primary [&>button]:text-primary-foreground [&>button]:hover:bg-primary',
  /* 오늘 — 테두리만 (선택일과 겹쳐도 채움이 우선 보이게) */
  today: '[&>button]:ring-1 [&>button]:ring-inset [&>button]:ring-primary/70',
  outside: 'text-muted-foreground/50',
  disabled: 'pointer-events-none opacity-40',
  hidden: 'invisible',
}

/** 주 선택 — 마우스를 올린 줄(주) 전체를 옅게, 선택된 주는 제외 */
const WEEK_PICKER_CLASSNAMES: Partial<ClassNames> = {
  ...DAY_PICKER_CLASSNAMES,
  week: '[&:hover>td:not(.odor-week-sel)>button]:bg-muted',
  day_button:
    'inline-flex h-8 w-8 cursor-pointer items-center justify-center rounded text-[12px] font-normal tabular-nums transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary',
}

/** 선택된 주 — 월~일 한 줄을 primary 띠로 */
const WEEK_MODIFIER_CLASSNAMES = {
  weekSel:
    'odor-week-sel [&>button]:rounded-none [&>button]:bg-primary [&>button]:text-primary-foreground',
  weekSelStart: '[&>button]:rounded-l',
  weekSelEnd: '[&>button]:rounded-r',
}

const CAPTION_FORMATTERS = {
  formatCaption: (d: Date) => `${d.getFullYear()}년 ${d.getMonth() + 1}월`,
}

const CHEVRON_COMPONENTS = {
  Chevron: ({ orientation }: { orientation?: 'up' | 'down' | 'left' | 'right' }) =>
    orientation === 'left' ? (
      <ChevronLeft className="h-3.5 w-3.5" aria-hidden />
    ) : (
      <ChevronRight className="h-3.5 w-3.5" aria-hidden />
    ),
}

/**
 * 트리거 모양
 * - compact: 보고서 조회 검색줄 (h-7, 11px, 내용 폭)
 * - field  : 등록·확인 폼 입력칸 (h-8, 12px, 칸 전체 폭 — standard-detail-input)
 */
type TriggerVariant = 'compact' | 'field'

const TRIGGER_CLASS: Record<TriggerVariant, string> = {
  compact:
    'inline-flex h-7 cursor-pointer items-center gap-3 rounded border border-border bg-background pl-2 pr-1.5 text-[11px] tabular-nums text-foreground hover:bg-muted/50',
  field:
    'standard-detail-input flex h-8 w-full min-w-0 cursor-pointer items-center justify-between gap-3 px-2 text-left text-[12px] tabular-nums',
}

/** 입력칸 모양 트리거 + 팝업 껍데기 (일·주·월·일시 공통) */
function PickerShell({
  title,
  label,
  open,
  onOpenChange,
  className,
  variant = 'compact',
  footer,
  children,
}: {
  title: string
  label: string
  open: boolean
  onOpenChange: (open: boolean) => void
  className?: string
  variant?: TriggerVariant
  footer?: ReactNode
  children: ReactNode
}) {
  return (
    <Popover.Root open={open} onOpenChange={onOpenChange}>
      <Popover.Trigger asChild>
        <button
          type="button"
          title={title}
          aria-label={`${title} ${label}`}
          className={cn(TRIGGER_CLASS[variant], open && 'border-primary', className)}
        >
          <span className="min-w-0 truncate">{label}</span>
          <CalendarDays className="h-3.5 w-3.5 shrink-0 text-primary" aria-hidden />
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          align="start"
          sideOffset={4}
          collisionPadding={8}
          /* 보고서 풀패널(z-55)·민원 등 중첩 모달(10100) 위, 보안서약(22000) 아래 */
          style={{ zIndex: MAP_UI_Z.nestedDialog + 50 }}
          className="rounded-md border border-border bg-popover p-2 text-popover-foreground shadow-lg"
        >
          {children}
          {footer ? (
            <div className="mt-1 flex justify-end gap-1 border-t border-border pt-1.5">{footer}</div>
          ) : null}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  )
}

function FooterButton({
  label,
  title,
  onClick,
}: {
  label: string
  /** 마우스를 올렸을 때 설명 — 없으면 label */
  title?: string
  onClick: () => void
}) {
  return (
    <button
      type="button"
      title={title ?? label}
      onClick={onClick}
      className="inline-flex h-6 cursor-pointer items-center rounded px-2 text-[11px] font-normal text-primary hover:bg-primary/10"
    >
      {label}
    </button>
  )
}

type DayProps = {
  /** 'YYYY-MM-DD' — 비어 있으면 «날짜 선택» */
  value: string
  onChange: (iso: string) => void
  /** 툴팁·스크린리더 이름 (예: 일자, 시작일) */
  title: string
  className?: string
  /** 고를 수 있는 범위 (YYYY-MM-DD) */
  min?: string
  max?: string
}

export function OdorDatePicker({ value, onChange, title, className, min, max }: DayProps) {
  const [open, setOpen] = useState(false)
  const selected = parseIso(value)
  const minDate = min ? parseIso(min) : undefined
  const maxDate = max ? parseIso(max) : undefined
  const disabled = [
    ...(minDate ? [{ before: minDate }] : []),
    ...(maxDate ? [{ after: maxDate }] : []),
  ]

  const pick = (d: Date | undefined) => {
    if (!d) return
    onChange(toIso(d))
    setOpen(false)
  }

  const today = new Date()
  const todayAllowed =
    (!minDate || today >= minDate) && (!maxDate || toIso(today) <= toIso(maxDate))

  return (
    <PickerShell
      title={title}
      label={formatDayLabel(selected)}
      open={open}
      onOpenChange={setOpen}
      className={className}
      footer={todayAllowed ? <FooterButton label="오늘" onClick={() => pick(new Date())} /> : null}
    >
      <DayPicker
        mode="single"
        required
        selected={selected}
        onSelect={pick}
        defaultMonth={selected ?? today}
        disabled={disabled.length > 0 ? disabled : undefined}
        startMonth={minDate}
        endMonth={maxDate}
        locale={ko}
        showOutsideDays
        classNames={DAY_PICKER_CLASSNAMES}
        formatters={CAPTION_FORMATTERS}
        components={CHEVRON_COMPONENTS}
      />
    </PickerShell>
  )
}

type WeekProps = {
  /** 그 주 월요일 'YYYY-MM-DD' */
  value: string
  /** 고른 날이 속한 주의 월요일 'YYYY-MM-DD' */
  onChange: (mondayIso: string) => void
  title: string
  className?: string
}

/** 주(월~일) 선택 — 아무 날이나 누르면 그 날이 속한 주가 선택된다 */
export function OdorWeekPicker({ value, onChange, title, className }: WeekProps) {
  const [open, setOpen] = useState(false)
  const monday = parseIso(value)
  const sunday = monday ? addDaysDate(monday, 6) : undefined

  const pick = (d: Date) => {
    onChange(toIso(mondayOfDate(d)))
    setOpen(false)
  }

  return (
    <PickerShell
      title={title}
      label={formatWeekLabel(monday)}
      open={open}
      onOpenChange={setOpen}
      className={className}
      footer={<FooterButton label="이번 주" onClick={() => pick(new Date())} />}
    >
      <DayPicker
        onDayClick={pick}
        defaultMonth={monday ?? new Date()}
        locale={ko}
        /* 줄 = 월~일 이 되도록 월요일 시작 */
        weekStartsOn={1}
        showOutsideDays
        classNames={WEEK_PICKER_CLASSNAMES}
        modifiers={
          monday && sunday
            ? { weekSel: { from: monday, to: sunday }, weekSelStart: monday, weekSelEnd: sunday }
            : undefined
        }
        modifiersClassNames={WEEK_MODIFIER_CLASSNAMES}
        formatters={CAPTION_FORMATTERS}
        components={CHEVRON_COMPONENTS}
      />
    </PickerShell>
  )
}

type MonthProps = {
  /** 'YYYY-MM' */
  value: string
  onChange: (yyyyMm: string) => void
  title: string
  className?: string
}

function parseYearMonth(v: string): { y: number; m: number } | undefined {
  const match = /^(\d{4})-(\d{2})$/.exec(v)
  if (!match) return undefined
  const y = Number(match[1])
  const m = Number(match[2])
  return m >= 1 && m <= 12 ? { y, m } : undefined
}

function toYearMonth(y: number, m: number): string {
  return `${y}-${String(m).padStart(2, '0')}`
}

/** 월 선택 — 연도 이동 + 12개월 칸 */
export function OdorMonthPicker({ value, onChange, title, className }: MonthProps) {
  const [open, setOpen] = useState(false)
  const selected = parseYearMonth(value)
  const now = new Date()
  const [viewYear, setViewYear] = useState(selected?.y ?? now.getFullYear())

  const onOpenChange = (next: boolean) => {
    /* 열 때마다 선택된 해로 */
    if (next) setViewYear(selected?.y ?? now.getFullYear())
    setOpen(next)
  }

  const pick = (y: number, m: number) => {
    onChange(toYearMonth(y, m))
    setOpen(false)
  }

  /* 일·주 입력과 같은 숫자 표기 (2026-12) */
  const label = selected ? toYearMonth(selected.y, selected.m) : '월 선택'

  return (
    <PickerShell
      title={title}
      label={label}
      open={open}
      onOpenChange={onOpenChange}
      className={className}
      footer={
        <FooterButton
          label="이번 달"
          onClick={() => pick(now.getFullYear(), now.getMonth() + 1)}
        />
      }
    >
      <div className="w-[14.5rem] text-foreground">
        <div className="flex h-7 items-center justify-between">
          <button
            type="button"
            title="이전 해"
            aria-label="이전 해"
            onClick={() => setViewYear((y) => y - 1)}
            className={NAV_BTN_CLASS}
          >
            <ChevronLeft className="h-3.5 w-3.5" aria-hidden />
          </button>
          <span className="text-[12px] font-medium tabular-nums">{viewYear}년</span>
          <button
            type="button"
            title="다음 해"
            aria-label="다음 해"
            onClick={() => setViewYear((y) => y + 1)}
            className={NAV_BTN_CLASS}
          >
            <ChevronRight className="h-3.5 w-3.5" aria-hidden />
          </button>
        </div>
        <div className="mt-1 grid grid-cols-3 gap-1" role="grid" aria-label={`${viewYear}년 월 선택`}>
          {Array.from({ length: 12 }, (_, i) => i + 1).map((m) => {
            const isSel = selected?.y === viewYear && selected.m === m
            const isNow = now.getFullYear() === viewYear && now.getMonth() + 1 === m
            return (
              <button
                key={m}
                type="button"
                title={`${viewYear}년 ${m}월`}
                aria-pressed={isSel}
                onClick={() => pick(viewYear, m)}
                className={cn(
                  'inline-flex h-8 cursor-pointer items-center justify-center rounded text-[12px] font-normal tabular-nums transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary',
                  isSel
                    ? 'bg-primary text-primary-foreground'
                    : 'hover:bg-muted',
                  isNow && !isSel && 'ring-1 ring-inset ring-primary/70'
                )}
              >
                {m}월
              </button>
            )
          })}
        </div>
      </div>
    </PickerShell>
  )
}

/** 'YYYY-MM-DDTHH:mm' → 날짜·시각 */
function splitDateTime(v: string): { date: string; time: string } {
  if (!v) return { date: '', time: '' }
  const [date, time = ''] = v.split('T')
  return { date: date ?? '', time: time.slice(0, 5) }
}

function pad2(n: number): string {
  return String(n).padStart(2, '0')
}

/** 시·분 세로 목록 — 열릴 때 선택 값이 가운데 오도록 스크롤 */
function TimeColumn({
  label,
  count,
  value,
  onPick,
}: {
  label: string
  count: number
  value: number | null
  onPick: (n: number) => void
}) {
  const listRef = useRef<HTMLDivElement>(null)

  useLayoutEffect(() => {
    const list = listRef.current
    if (!list || value == null) return
    const item = list.querySelector<HTMLElement>(`[data-time-value="${value}"]`)
    if (!item) return
    list.scrollTop = item.offsetTop - list.clientHeight / 2 + item.clientHeight / 2
    // 열릴 때(마운트)만 맞춘다 — 고르는 중에 목록이 튀지 않게
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  return (
    <div className="flex w-12 flex-col">
      <div className="flex h-7 items-center justify-center text-[11px] text-muted-foreground">
        {label}
      </div>
      <div
        ref={listRef}
        role="listbox"
        aria-label={label}
        className="relative h-[13.5rem] overflow-y-auto pr-0.5 [scrollbar-width:thin]"
      >
        {Array.from({ length: count }, (_, n) => {
          const sel = value === n
          return (
            <button
              key={n}
              type="button"
              role="option"
              aria-selected={sel}
              data-time-value={n}
              title={`${pad2(n)}${label}`}
              onClick={() => onPick(n)}
              className={cn(
                'flex h-7 w-full cursor-pointer items-center justify-center rounded text-[12px] font-normal tabular-nums transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary',
                sel ? 'bg-primary text-primary-foreground' : 'hover:bg-muted'
              )}
            >
              {pad2(n)}
            </button>
          )
        })}
      </div>
    </div>
  )
}

type DateTimeProps = {
  /** 'YYYY-MM-DDTHH:mm' — 비어 있으면 «날짜·시간 선택» */
  value: string
  onChange: (value: string) => void
  title: string
  className?: string
  /** compact: 검색줄 · field(기본): 폼 입력칸 전체 폭 */
  variant?: TriggerVariant
  /** «삭제» 버튼으로 값 비우기 (기본 true — 네이티브 입력의 삭제와 같음) */
  clearable?: boolean
}

/**
 * 날짜+시각 선택 — 왼쪽 달력, 오른쪽 시·분 목록.
 * 날짜·시각을 고르는 즉시 값이 바뀌고, «확인»으로 닫는다 (기존 필드와 같은 동작).
 */
export function OdorDateTimePicker({
  value,
  onChange,
  title,
  className,
  variant = 'field',
  clearable = true,
}: DateTimeProps) {
  const [open, setOpen] = useState(false)
  const { date, time } = splitDateTime(value)
  const selected = parseIso(date)
  const [hh, mm] = time ? time.split(':').map(Number) : [null, null]
  const hour = Number.isFinite(hh) ? (hh as number) : null
  const minute = Number.isFinite(mm) ? (mm as number) : null

  const emit = (nextDate: string, h: number | null, m: number | null) => {
    if (!nextDate) return
    onChange(`${nextDate}T${pad2(h ?? 0)}:${pad2(m ?? 0)}`)
  }

  const label = date ? (time ? `${date} ${time}` : date) : '날짜·시간 선택'

  return (
    <PickerShell
      title={title}
      label={label}
      open={open}
      onOpenChange={setOpen}
      className={className}
      variant={variant}
      footer={
        <>
          {clearable ? (
            /* 브라우저 기본 달력의 «삭제»와 같은 역할 — 왼쪽 끝, 값이 있을 때만 */
            <button
              type="button"
              title="삭제"
              disabled={!value}
              onClick={() => {
                onChange('')
                setOpen(false)
              }}
              className="mr-auto inline-flex h-6 cursor-pointer items-center rounded px-2 text-[11px] font-normal text-muted-foreground hover:bg-muted hover:text-foreground disabled:pointer-events-none disabled:opacity-40"
            >
              삭제
            </button>
          ) : null}
          <FooterButton
            label="현재"
            title="현재 날짜와 시각으로 설정"
            onClick={() => {
              const now = new Date()
              emit(toIso(now), now.getHours(), now.getMinutes())
            }}
          />
          <FooterButton label="확인" onClick={() => setOpen(false)} />
        </>
      }
    >
      {/* 가로 배치 — 왼쪽 달력, 오른쪽 시·분 목록 */}
      <div className="flex gap-2">
        <DayPicker
          mode="single"
          required
          selected={selected}
          onSelect={(d) => {
            if (d) emit(toIso(d), hour, minute)
          }}
          defaultMonth={selected ?? new Date()}
          locale={ko}
          showOutsideDays
          classNames={DAY_PICKER_CLASSNAMES}
          formatters={CAPTION_FORMATTERS}
          components={CHEVRON_COMPONENTS}
        />
        <div className="flex gap-1 border-l border-border pl-2">
          {/* 날짜 없이 시각부터 고르면 오늘 날짜로 */}
          <TimeColumn
            label="시"
            count={24}
            value={hour}
            onPick={(h) => emit(date || toIso(new Date()), h, minute)}
          />
          <TimeColumn
            label="분"
            count={60}
            value={minute}
            onPick={(m) => emit(date || toIso(new Date()), hour, m)}
          />
        </div>
      </div>
    </PickerShell>
  )
}
