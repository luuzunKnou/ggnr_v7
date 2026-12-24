'use client'

import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from 'react'
import { createPortal } from 'react-dom'
import { Download, Scaling, X } from 'lucide-react'
import { call } from '@/lib/api'
import { cn } from '@/lib/utils'
import { CheckboxSelectDropdown } from './CheckboxSelectDropdown'
export type WtlNetworkStatsViewMode = 'table' | 'graph'
import { WtlNetworkStatusCombinedChart } from './WtlNetworkStatusCombinedChart'
import { SwlNetworkStatusChart } from './SwlNetworkStatusChart'
import {
  SwlAreaStatsTable,
  SwlManhStatsTable,
  SwlMopCdeStatsTable,
  SwlStdDipStatsTable,
  summarizeAreaBars,
  summarizeDipBars,
  summarizeManhBrief,
  summarizeMopBars,
} from './SwlNetworkStatusTables'
import { wtlNetworkStatusListFilterReloadSig } from './wtlNetworkMapSources'
import type {
  SwlAreaStatRow,
  SwlManhStatRow,
  SwlMopCdeRawRow,
  SwlPipeStatsTab,
  SwlStdDipStatRow,
  WtlNetworkAxisMode,
  WtlNetworkDipFilterOption,
  WtlNetworkDipFilterOptions,
  WtlNetworkDipMatrix,
  WtlNetworkFilterMeta,
  WtlNetworkSaaMatrix,
  WtlNetworkStatusListFilter,
  WtlNetworkStatusStats,
} from './wtlNetworkTypes'
import { saaWord } from './wtlNetworkTypes'

/** 메뉴 이탈 등 상위 abort 시 자식 요청도 끊는다. */
function followAbortSignal(
  parent: AbortSignal | undefined,
  child: AbortController
): () => void {
  if (!parent) return () => {}
  if (parent.aborted) {
    child.abort()
    return () => {}
  }
  const onAbort = () => child.abort()
  parent.addEventListener('abort', onAbort)
  return () => parent.removeEventListener('abort', onAbort)
}

function useRise(duration = 1600, resetKey = '') {
  // 진행도를 resetKey와 함께 저장한다. 키가 바뀌면 effect에서 0으로 되돌리지 않아도
  // 아래 progress 계산에서 곧바로 0으로 취급된다.
  const [rise, setRise] = useState({ key: resetKey, value: 0 })
  const progress = rise.key === resetKey ? rise.value : 0
  const rootRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const node = rootRef.current
    let frame = 0
    let started = false

    const play = () => {
      if (started) return
      started = true
      setRise({ key: resetKey, value: 0 })
      const start = performance.now()
      const tick = (now: number) => {
        const t = Math.min(1, (now - start) / duration)
        setRise({ key: resetKey, value: 1 - (1 - t) ** 3 })
        if (t < 1) frame = requestAnimationFrame(tick)
      }
      frame = requestAnimationFrame(tick)
    }

    if (!node) {
      play()
      return () => cancelAnimationFrame(frame)
    }

    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) play()
    })
    observer.observe(node)
    const fallback = window.setTimeout(play, 500)

    return () => {
      observer.disconnect()
      window.clearTimeout(fallback)
      cancelAnimationFrame(frame)
    }
  }, [duration, resetKey])

  return { progress, rootRef }
}

function risen(target: number, progress: number) {
  if (progress >= 1) return target
  return Math.round(target * progress)
}

function StatsViewModeSwitch({
  value,
  onChange,
}: {
  value: WtlNetworkStatsViewMode
  onChange: (v: WtlNetworkStatsViewMode) => void
}) {
  return (
    <div
      className="inline-flex shrink-0 overflow-hidden rounded border border-border"
      role="group"
      aria-label="통계 표시"
    >
      {(
        [
          { id: 'graph' as const, label: '그래프' },
          { id: 'table' as const, label: '도표' },
        ] as const
      ).map((opt) => {
        const on = value === opt.id
        return (
          <button
            key={opt.id}
            type="button"
            title={opt.label}
            aria-label={opt.label}
            aria-pressed={on}
            onClick={() => onChange(opt.id)}
            className={cn(
              'cursor-pointer px-1.5 py-0.5 text-[10px] font-medium leading-none transition-colors',
              on
                ? 'bg-primary text-primary-foreground'
                : 'bg-background text-muted-foreground hover:bg-muted/60 hover:text-foreground'
            )}
          >
            {opt.label}
          </button>
        )
      })}
    </div>
  )
}

function SectionTitle({
  children,
  onExpand,
  solidHeader = false,
  end,
  nested = false,
}: {
  children: string
  onExpand?: () => void
  /** 플로팅 UI — 지도 플로팅 헤더와 동일 톤 */
  solidHeader?: boolean
  /** 우측 — 그래프|도표 스위치 등 */
  end?: ReactNode
  /** 외곽 «관로 통계» 안쪽 소제목 */
  nested?: boolean
}) {
  const headerClass = solidHeader
    ? cn(
        'standard-map-float-header gap-1.5 px-2 py-1',
        nested ? 'text-[11px]' : 'text-xs'
      )
    : cn(
        'flex items-center justify-between gap-1.5 border-b border-border bg-muted/50 px-2 py-1 font-medium text-foreground',
        nested ? 'text-[11px]' : 'text-xs'
      )

  return (
    <div className={headerClass}>
      <div className="flex min-w-0 items-center gap-1.5">
        {!nested ? (
          <span className="h-3 w-0.5 shrink-0 rounded-sm bg-primary" aria-hidden />
        ) : null}
        <span className="truncate">{children}</span>
      </div>
      <div className="flex shrink-0 items-center gap-1">
        {end}
        {onExpand ? (
          <button
            type="button"
            onClick={onExpand}
            className="cursor-pointer shrink-0 rounded p-0.5 text-muted-foreground/70 transition-colors hover:bg-muted hover:text-foreground/90"
            title="크게 보기"
            aria-label="크게 보기"
          >
            <Scaling className="h-3.5 w-3.5" />
          </button>
        ) : null}
      </div>
    </div>
  )
}

function formatLength(meters: number) {
  if (meters >= 1000) {
    const km = meters / 1000
    const text = Number.isInteger(km) ? String(km) : km.toFixed(1)
    return `${text}㎞`
  }
  return `${meters}m`
}

function formatCount(n: number) {
  return Math.round(n || 0).toLocaleString('ko-KR')
}

function LengthTableBody({
  rows,
  progress,
  textClassName = 'text-xs',
  valueFormat = 'length',
}: {
  rows: { label: string; meters: number }[]
  progress: number
  textClassName?: string
  valueFormat?: 'length' | 'count'
}) {
  return (
      <div className="overflow-x-auto">
      <table className={`w-max min-w-full border-collapse text-center ${textClassName}`}>
          <thead>
          <tr className="border-b border-border bg-muted/30">
              {rows.map((row) => (
                <th
                  key={row.label}
                className="whitespace-nowrap border-l border-border px-2 py-1 font-medium text-foreground first:border-l-0"
                >
                  {row.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            <tr>
              {rows.map((row) => (
                <td
                  key={row.label}
                  className="whitespace-nowrap border-l border-border px-2 py-1 tabular-nums text-foreground first:border-l-0"
                >
                  {valueFormat === 'count'
                    ? formatCount(risen(row.meters, progress))
                    : formatLength(risen(row.meters, progress))}
                </td>
              ))}
            </tr>
          </tbody>
        </table>
      </div>
  )
}

function LengthTable({
  title,
  rows,
  progress,
  onExpand,
  pending = false,
  solidHeader = false,
  nested = false,
  valueFormat = 'length',
}: {
  title: string
  rows: { label: string; meters: number }[]
  progress: number
  onExpand?: () => void
  pending?: boolean
  solidHeader?: boolean
  /** «관로 통계» 외곽 안쪽에 둘 때 */
  nested?: boolean
  valueFormat?: 'length' | 'count'
}) {
  const body =
    rows.length === 0 ? (
      <p className="px-2 py-2 text-[11px] text-muted-foreground">
        {pending ? '현황 집계 중…' : '해당 자료가 없습니다.'}
      </p>
    ) : (
      <LengthTableBody rows={rows} progress={progress} valueFormat={valueFormat} />
    )

  if (nested) {
    return (
      <div className="shrink-0 overflow-hidden border-b border-border last:border-b-0">
        <SectionTitle onExpand={onExpand} solidHeader={solidHeader} nested>
          {title}
        </SectionTitle>
        {body}
      </div>
    )
  }

  return (
    <section className="shrink-0 overflow-hidden rounded border border-border bg-background">
      <SectionTitle onExpand={onExpand} solidHeader={solidHeader}>
        {title}
      </SectionTitle>
      {body}
    </section>
  )
}

function StatsExpandFloatingModal({
  open,
  onClose,
  title,
  children,
  defaultSize = { width: 720, height: 320 },
}: {
  open: boolean
  onClose: () => void
  title: string
  children: ReactNode
  defaultSize?: { width: number; height: number }
}) {
  const [pos, setPos] = useState({ x: 80, y: 60 })
  const [size, setSize] = useState(defaultSize)
  const dragRef = useRef<{ ox: number; oy: number; px: number; py: number } | null>(null)
  const resizeRef = useRef<{ ox: number; oy: number; w: number; h: number } | null>(null)

  // 열릴 때(또는 기본 크기가 바뀔 때) 기본 크기로 되돌린다. 열려 있는 동안 사용자가 바꾼 크기는 유지.
  const resetSig = open ? `${defaultSize.width}x${defaultSize.height}` : null
  const [appliedResetSig, setAppliedResetSig] = useState<string | null>(resetSig)
  if (resetSig !== appliedResetSig) {
    setAppliedResetSig(resetSig)
    if (resetSig !== null) setSize(defaultSize)
  }

  useEffect(() => {
    if (!open) return
    const onMove = (e: globalThis.MouseEvent) => {
      if (dragRef.current) {
        const d = dragRef.current
        setPos({
          x: Math.max(0, d.px + e.clientX - d.ox),
          y: Math.max(0, d.py + e.clientY - d.oy),
        })
      }
      if (resizeRef.current) {
        const r = resizeRef.current
        setSize({
          width: Math.max(420, r.w + e.clientX - r.ox),
          height: Math.max(240, r.h + e.clientY - r.oy),
        })
      }
    }
    const onUp = () => {
      dragRef.current = null
      resizeRef.current = null
      document.body.style.userSelect = ''
      document.body.style.cursor = ''
    }
    window.addEventListener('mousemove', onMove)
    window.addEventListener('mouseup', onUp)
    return () => {
      window.removeEventListener('mousemove', onMove)
      window.removeEventListener('mouseup', onUp)
    }
  }, [open])

  if (!open || typeof document === 'undefined') return null

  return createPortal(
    <div
      className="pointer-events-auto fixed z-80 flex flex-col overflow-hidden rounded-md border border-border bg-card shadow-xl"
      style={{ left: pos.x, top: pos.y, width: size.width, height: size.height }}
      role="dialog"
      aria-label={title}
    >
      <div
        className="flex h-10 shrink-0 cursor-move items-center justify-between gap-2 border-b border-border bg-muted/40 px-3"
        onMouseDown={(e) => {
          if ((e.target as HTMLElement).closest('button')) return
          dragRef.current = { ox: e.clientX, oy: e.clientY, px: pos.x, py: pos.y }
          document.body.style.userSelect = 'none'
          document.body.style.cursor = 'move'
        }}
      >
        <span className="truncate text-[13px] font-semibold text-foreground">{title}</span>
        <button
          type="button"
          onClick={onClose}
          className="cursor-pointer rounded p-1 text-muted-foreground/70 hover:bg-muted hover:text-foreground/90"
          title="닫기"
          aria-label="닫기"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden p-3">{children}</div>
      <div
        className="absolute bottom-0 right-0 h-4 w-4 cursor-se-resize"
        onMouseDown={(e) => {
          e.preventDefault()
          e.stopPropagation()
          resizeRef.current = { ox: e.clientX, oy: e.clientY, w: size.width, h: size.height }
          document.body.style.userSelect = 'none'
          document.body.style.cursor = 'se-resize'
        }}
        title="크기 조절"
        aria-label="크기 조절"
      />
    </div>,
    document.body
  )
}

const DIP_STICKY_LABEL_W = 140
const DIP_COL_W = 88
const DIP_METRIC_W = 118

function fmtMeters(n: number) {
  return n.toLocaleString('ko-KR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

function fmtRatio(n: number) {
  return n.toLocaleString('ko-KR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

/** 관재질·계 가로 틀고정. 반투명 방지용 불투명 배경은 class(bg-slate-100 dark:bg-muted 등)로 */
function dipStickyStyle(
  kind: 'label' | 'total',
  opts: { isHead?: boolean; isTotalRow?: boolean; top?: number } = {}
): CSSProperties {
  const w = kind === 'label' ? DIP_STICKY_LABEL_W : DIP_COL_W
  const { isHead = false, isTotalRow = false, top } = opts
  let zIndex = 3
  if (isHead) zIndex = 5
  if (isTotalRow) zIndex = kind === 'label' || kind === 'total' ? 6 : 4
  return {
    position: 'sticky',
    left: kind === 'label' ? 0 : DIP_STICKY_LABEL_W,
    ...(top != null ? { top } : {}),
    zIndex,
    minWidth: w,
    width: w,
    maxWidth: w,
    ...(kind === 'total'
      ? { boxShadow: 'inset -1px 0 0 0 var(--border)' }
      : {}),
  }
}

/** thead 모서리 — 대각선 분할 (행라벨 \ 열라벨) */
function DiagonalCornerLabel({
  rowLabel,
  colLabel,
}: {
  rowLabel: string
  colLabel: string
}) {
  return (
    <div
      className="relative h-[2.75rem] w-full overflow-hidden"
      title={`${rowLabel}\\${colLabel}`}
    >
      <span
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            'linear-gradient(to top right, transparent calc(50% - 0.6px), var(--border) calc(50% - 0.6px), var(--border) calc(50% + 0.6px), transparent calc(50% + 0.6px))',
        }}
        aria-hidden
      />
      <span className="absolute bottom-1 left-1.5 text-[10px] font-medium leading-none text-foreground">
        {rowLabel}
      </span>
      <span className="absolute right-1.5 top-1 text-[10px] font-medium leading-none text-foreground">
        {colLabel}
      </span>
    </div>
  )
}

const EMPTY_MAP_SOURCES: string[] = []

type DipFilters = {
  /** null=전체, []=미선택, 값=부분 */
  pipeTables: string[] | null
  emdCodes: string[] | null
  years: string[] | null
  saaCodes: string[] | null
}

type SaaFilters = {
  pipeTables: string[] | null
  emdCodes: string[] | null
  years: string[] | null
  diameterFrom: number | null
  diameterTo: number | null
}

/** 전체↔부분↔미선택. 미선택([])을 전체로 되돌리지 않음 */
function toFilterValue(selected: string[], all: string[]): string[] | null {
  if (selected.length === 0) return []
  if (all.length > 0 && selected.length === all.length) return null
  return selected
}

function filterDisplayValue(stored: string[] | null, all: string[]): string[] {
  if (stored === null) return all
  return stored
}

function AxisMatrixTable({
  axis,
  matrix,
  filters,
  filterOptions,
  onFiltersChange,
}: {
  axis: WtlNetworkAxisMode
  matrix: WtlNetworkDipMatrix | null
  filters: DipFilters
  filterOptions: {
    pipeKinds: WtlNetworkDipFilterOption[]
    emds: WtlNetworkDipFilterOption[]
    years: WtlNetworkDipFilterOption[]
    saas: WtlNetworkDipFilterOption[]
  }
  onFiltersChange: (next: DipFilters) => void
}) {
  const isYear = axis === 'year'
  const setPipe = (pipeTables: string[] | null) => onFiltersChange({ ...filters, pipeTables })
  const setEmd = (emdCodes: string[] | null) => onFiltersChange({ ...filters, emdCodes })
  const setYears = (years: string[] | null) => onFiltersChange({ ...filters, years })
  const setSaa = (saaCodes: string[] | null) => onFiltersChange({ ...filters, saaCodes })

  const pipeAll = filterOptions.pipeKinds.map((o) => o.value)
  const emdAll = filterOptions.emds.map((o) => o.value)
  const yearAll = filterOptions.years.map((o) => o.value)
  const saaAll = filterOptions.saas.map((o) => o.value)

  const theadRef = useRef<HTMLTableSectionElement>(null)
  const [theadH, setTheadH] = useState(0)
  const [headerRow0H, setHeaderRow0H] = useState(0)
  const totalRow = matrix?.rows.find((r) => r.isTotal) ?? null
  const bodyRows = useMemo(
    () => (matrix?.rows ?? []).filter((r) => !r.isTotal),
    [matrix]
  )
  const serviceYears = matrix?.serviceYears ?? []

  useEffect(() => {
    const el = theadRef.current
    if (!el) {
      setTheadH(0)
      setHeaderRow0H(0)
      return
    }
    const measure = () => {
      setTheadH(el.getBoundingClientRect().height)
      const first = el.querySelector('tr')
      setHeaderRow0H(first ? first.getBoundingClientRect().height : 0)
    }
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [matrix, axis])

  return (
    <div className="flex h-full min-h-0 flex-col gap-2">
      <div className="flex shrink-0 flex-wrap items-end gap-x-3 gap-y-2">
        <div className="flex max-w-[140px] flex-1 flex-col gap-0.5">
          <span className="standard-detail-hit-label text-[11px]">관로 종류</span>
          <CheckboxSelectDropdown
            placeholder="미선택"
            options={filterOptions.pipeKinds}
            value={filterDisplayValue(filters.pipeTables, pipeAll)}
            onChange={(v) => setPipe(toFilterValue(v, pipeAll))}
            title="관로 종류"
          />
        </div>
        <div className="flex max-w-[140px] flex-1 flex-col gap-0.5">
          <span className="standard-detail-hit-label text-[11px]">읍면동</span>
          <CheckboxSelectDropdown
            placeholder="미선택"
            options={filterOptions.emds}
            value={filterDisplayValue(filters.emdCodes, emdAll)}
            onChange={(v) => setEmd(toFilterValue(v, emdAll))}
            title="읍면동"
          />
        </div>
        {!isYear ? (
          <div className="flex max-w-[140px] flex-1 flex-col gap-0.5">
            <span className="standard-detail-hit-label text-[11px]">매설년도</span>
            <CheckboxSelectDropdown
              placeholder="미선택"
              options={filterOptions.years}
              value={filterDisplayValue(filters.years, yearAll)}
              onChange={(v) => setYears(toFilterValue(v, yearAll))}
              title="매설년도"
            />
          </div>
        ) : null}
        <div className="flex max-w-[140px] flex-1 flex-col gap-0.5">
          <span className="standard-detail-hit-label text-[11px]">{saaWord()}</span>
          <CheckboxSelectDropdown
            placeholder="미선택"
            options={filterOptions.saas}
            value={filterDisplayValue(filters.saaCodes, saaAll)}
            onChange={(v) => setSaa(toFilterValue(v, saaAll))}
            title={saaWord()}
          />
        </div>
        <div className="ml-auto flex shrink-0 items-center gap-3 pb-0.5 text-[11px] text-muted-foreground">
          <span>단위: m</span>
          <span>비율: (%)</span>
          {isYear ? <span>연령: 년</span> : null}
          <button
            type="button"
            disabled={!matrix || matrix.rows.length === 0}
            onClick={() => {
              if (!matrix || matrix.rows.length === 0) return
              void import('./exportWtlDipMatrixExcel').then(({ exportWtlDipMatrixExcel }) => {
                exportWtlDipMatrixExcel(matrix)
              })
            }}
            className="inline-flex cursor-pointer items-center gap-1 rounded border border-border bg-background px-1.5 py-1 text-[11px] font-medium text-foreground hover:bg-muted disabled:cursor-not-allowed disabled:opacity-50"
            title="엑셀 다운로드"
          >
            <Download className="h-3 w-3 shrink-0" aria-hidden />
            엑셀 다운로드
          </button>
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-auto rounded border border-border">
        {!matrix || matrix.rows.length === 0 ? (
          <p className="p-3 text-[11px] text-muted-foreground">표시할 자료가 없습니다.</p>
        ) : (
          <table
            className="border-separate border-spacing-0 text-center text-xs"
            style={{ width: 'max-content', minWidth: '100%' }}
          >
            <colgroup>
              <col style={{ width: DIP_STICKY_LABEL_W }} />
              <col style={{ width: DIP_COL_W }} />
              {matrix.columns.map((col) => (
                <col key={`c-${col}`} style={{ width: DIP_COL_W }} />
              ))}
              <col style={{ width: DIP_METRIC_W }} />
              <col style={{ width: DIP_METRIC_W }} />
              {isYear ? <col style={{ width: DIP_METRIC_W }} /> : null}
              <col style={{ width: DIP_METRIC_W }} />
            </colgroup>
            <thead ref={theadRef}>
              <tr>
                <th
                  className="sticky border-b border-border bg-slate-100 dark:bg-muted p-0 font-medium text-foreground"
                  style={dipStickyStyle('label', { isHead: true, top: 0 })}
                >
                  <DiagonalCornerLabel
                    rowLabel="관재질"
                    colLabel={isYear ? '연도' : '관경'}
                  />
                </th>
                <th
                  className="sticky border-b border-l border-border bg-slate-100 dark:bg-muted p-[6px] font-medium text-foreground"
                  style={dipStickyStyle('total', { isHead: true, top: 0 })}
                >
                  계
                </th>
                {matrix.columns.map((col) => (
                  <th
                    key={col}
                    className="sticky z-4 border-b border-l border-border bg-muted p-[6px] font-medium text-foreground"
                    style={{
                      top: 0,
                      minWidth: DIP_COL_W,
                      width: DIP_COL_W,
                      maxWidth: DIP_COL_W,
                    }}
                  >
                    {col}
                  </th>
                ))}
                <th
                  className="sticky z-4 whitespace-nowrap border-b border-l border-border bg-muted p-[6px] font-medium text-foreground"
                  style={{ top: 0, minWidth: DIP_METRIC_W, width: DIP_METRIC_W }}
                >
                  경년관 연장
                </th>
                <th
                  className="sticky z-4 whitespace-nowrap border-b border-l border-border bg-muted p-[6px] font-medium text-foreground"
                  style={{ top: 0, minWidth: DIP_METRIC_W, width: DIP_METRIC_W }}
                >
                  경년관 비율(%)
                </th>
                {isYear ? (
                  <th
                    className="sticky z-4 whitespace-nowrap border-b border-l border-border bg-muted p-[6px] font-medium text-foreground"
                    style={{ top: 0, minWidth: DIP_METRIC_W, width: DIP_METRIC_W }}
                  >
                    연장가중 평균연령
                  </th>
                ) : null}
                <th
                  className="sticky z-4 whitespace-nowrap border-b border-l border-border bg-muted p-[6px] font-medium text-foreground"
                  style={{ top: 0, minWidth: DIP_METRIC_W, width: DIP_METRIC_W }}
                >
                  비내식성 관로 비율(%)
                </th>
              </tr>
              {isYear ? (
                <tr>
                  <th
                    className="sticky border-b border-border bg-slate-100 dark:bg-muted p-[6px] font-medium text-foreground"
                    style={dipStickyStyle('label', { isHead: true, top: headerRow0H })}
                  >
                    사용연수
                  </th>
                  <th
                    className="sticky border-b border-l border-border bg-slate-100 dark:bg-muted p-[6px] font-medium text-foreground"
                    style={dipStickyStyle('total', { isHead: true, top: headerRow0H })}
                  />
                  {matrix.columns.map((col, idx) => (
                    <th
                      key={`age-${col}`}
                      className="sticky z-4 border-b border-l border-border bg-muted p-[6px] tabular-nums font-medium text-foreground"
                      style={{
                        top: headerRow0H,
                        minWidth: DIP_COL_W,
                        width: DIP_COL_W,
                        maxWidth: DIP_COL_W,
                      }}
                    >
                      {serviceYears[idx] != null ? serviceYears[idx] : ''}
                    </th>
                  ))}
                  <th
                    className="sticky z-4 border-b border-l border-border bg-muted p-[6px]"
                    style={{ top: headerRow0H, minWidth: DIP_METRIC_W, width: DIP_METRIC_W }}
                  />
                  <th
                    className="sticky z-4 border-b border-l border-border bg-muted p-[6px]"
                    style={{ top: headerRow0H, minWidth: DIP_METRIC_W, width: DIP_METRIC_W }}
                  />
                  <th
                    className="sticky z-4 border-b border-l border-border bg-muted p-[6px]"
                    style={{ top: headerRow0H, minWidth: DIP_METRIC_W, width: DIP_METRIC_W }}
                  />
                  <th
                    className="sticky z-4 border-b border-l border-border bg-muted p-[6px]"
                    style={{ top: headerRow0H, minWidth: DIP_METRIC_W, width: DIP_METRIC_W }}
                  />
                </tr>
              ) : null}
            </thead>
            <tbody>
              {totalRow ? (
                <tr className="font-semibold">
                  <th
                    scope="row"
                    className="border-b border-border bg-slate-100 dark:bg-muted p-[6px] text-left font-medium text-foreground"
                    style={dipStickyStyle('label', { isTotalRow: true, top: theadH })}
                  >
                    {totalRow.label}
                  </th>
                  <td
                    className="border-b border-l border-border bg-slate-100 dark:bg-muted p-[6px] tabular-nums text-foreground"
                    style={dipStickyStyle('total', { isTotalRow: true, top: theadH })}
                  >
                    {fmtMeters(totalRow.total)}
                  </td>
                  {matrix.columns.map((col) => (
                    <td
                      key={`total-${col}`}
                      className="sticky z-4 border-b border-l border-border bg-muted p-[6px] tabular-nums text-foreground"
                      style={{
                        top: theadH,
                        minWidth: DIP_COL_W,
                        width: DIP_COL_W,
                        maxWidth: DIP_COL_W,
                      }}
                    >
                      {fmtMeters(totalRow.lengths[col] ?? 0)}
                    </td>
                  ))}
                  <td
                    className="sticky z-4 border-b border-l border-border bg-muted p-[6px] tabular-nums text-foreground"
                    style={{ top: theadH, minWidth: DIP_METRIC_W, width: DIP_METRIC_W }}
                  >
                    {fmtMeters(totalRow.agedLength)}
                  </td>
                  <td
                    className="sticky z-4 border-b border-l border-border bg-muted p-[6px] tabular-nums text-foreground"
                    style={{ top: theadH, minWidth: DIP_METRIC_W, width: DIP_METRIC_W }}
                  >
                    {fmtRatio(totalRow.agedRatio)}
                  </td>
                  {isYear ? (
                    <td
                      className="sticky z-4 border-b border-l border-border bg-muted p-[6px] tabular-nums text-foreground"
                      style={{ top: theadH, minWidth: DIP_METRIC_W, width: DIP_METRIC_W }}
                    >
                      {totalRow.avgAge != null ? fmtRatio(totalRow.avgAge) : ''}
                    </td>
                  ) : null}
                  <td
                    className="sticky z-4 border-b border-l border-border bg-muted p-[6px] tabular-nums text-foreground"
                    style={{ top: theadH, minWidth: DIP_METRIC_W, width: DIP_METRIC_W }}
                  >
                    {totalRow.nonCorrosionRatio != null
                      ? fmtRatio(totalRow.nonCorrosionRatio)
                      : ''}
                  </td>
                </tr>
              ) : null}
              {bodyRows.map((row) => (
                <tr key={row.mopCode}>
                  <th
                    scope="row"
                    className="border-b border-border bg-background p-[6px] text-left font-medium text-foreground"
                    style={dipStickyStyle('label')}
                  >
                    {row.label}
                  </th>
                  <td
                    className="border-b border-l border-border bg-background p-[6px] tabular-nums text-foreground"
                    style={dipStickyStyle('total')}
                  >
                    {fmtMeters(row.total)}
                  </td>
                  {matrix.columns.map((col) => (
                    <td
                      key={`${row.mopCode}-${col}`}
                      className="border-b border-l border-border bg-background p-[6px] tabular-nums text-foreground"
                      style={{ minWidth: DIP_COL_W, width: DIP_COL_W, maxWidth: DIP_COL_W }}
                    >
                      {fmtMeters(row.lengths[col] ?? 0)}
                    </td>
                  ))}
                  <td className="border-b border-l border-border bg-background p-[6px] tabular-nums text-foreground">
                    {fmtMeters(row.agedLength)}
                  </td>
                  <td className="border-b border-l border-border bg-background p-[6px] tabular-nums text-foreground">
                    {fmtRatio(row.agedRatio)}
                  </td>
                  {isYear ? (
                    <td className="border-b border-l border-border bg-background p-[6px] tabular-nums text-foreground">
                      {row.avgAge != null ? fmtRatio(row.avgAge) : ''}
                    </td>
                  ) : null}
                  <td className="border-b border-l border-border bg-background p-[6px] tabular-nums text-foreground">
                    {row.nonCorrosionRatio != null ? fmtRatio(row.nonCorrosionRatio) : ''}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  )
}

/** 관용도별 확대 — mop × saa, 셀=연장 */
function SaaMatrixTable({
  matrix,
  filters,
  filterOptions,
  onFiltersChange,
}: {
  matrix: WtlNetworkSaaMatrix | null
  filters: SaaFilters
  filterOptions: {
    pipeKinds: WtlNetworkDipFilterOption[]
    emds: WtlNetworkDipFilterOption[]
    years: WtlNetworkDipFilterOption[]
  }
  onFiltersChange: (next: SaaFilters) => void
}) {
  const setPipe = (pipeTables: string[] | null) => onFiltersChange({ ...filters, pipeTables })
  const setEmd = (emdCodes: string[] | null) => onFiltersChange({ ...filters, emdCodes })
  const setYears = (years: string[] | null) => onFiltersChange({ ...filters, years })
  const pipeAll = filterOptions.pipeKinds.map((o) => o.value)
  const emdAll = filterOptions.emds.map((o) => o.value)
  const yearAll = filterOptions.years.map((o) => o.value)

  const theadRef = useRef<HTMLTableSectionElement>(null)
  const [theadH, setTheadH] = useState(0)
  const totalRow = matrix?.rows.find((r) => r.isTotal) ?? null
  const bodyRows = useMemo(
    () => (matrix?.rows ?? []).filter((r) => !r.isTotal),
    [matrix]
  )

  useEffect(() => {
    const el = theadRef.current
    if (!el) {
      setTheadH(0)
      return
    }
    const measure = () => setTheadH(el.getBoundingClientRect().height)
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [matrix])

  return (
    <div className="flex h-full min-h-0 flex-col gap-2">
      <div className="flex shrink-0 flex-wrap items-end gap-x-3 gap-y-2">
        <div className="flex max-w-[140px] flex-1 flex-col gap-0.5">
          <span className="standard-detail-hit-label text-[11px]">관로</span>
          <CheckboxSelectDropdown
            placeholder="미선택"
            options={filterOptions.pipeKinds}
            value={filterDisplayValue(filters.pipeTables, pipeAll)}
            onChange={(v) => setPipe(toFilterValue(v, pipeAll))}
            title="관로"
          />
        </div>
        <div className="flex max-w-[140px] flex-1 flex-col gap-0.5">
          <span className="standard-detail-hit-label text-[11px]">읍면동</span>
          <CheckboxSelectDropdown
            placeholder="미선택"
            options={filterOptions.emds}
            value={filterDisplayValue(filters.emdCodes, emdAll)}
            onChange={(v) => setEmd(toFilterValue(v, emdAll))}
            title="읍면동"
          />
        </div>
        <div className="flex max-w-[140px] flex-1 flex-col gap-0.5">
          <span className="standard-detail-hit-label text-[11px]">매설년도</span>
          <CheckboxSelectDropdown
            placeholder="미선택"
            options={filterOptions.years}
            value={filterDisplayValue(filters.years, yearAll)}
            onChange={(v) => setYears(toFilterValue(v, yearAll))}
            title="매설년도"
          />
        </div>
        <div className="flex min-w-0 flex-col gap-0.5">
          <span className="standard-detail-hit-label text-[11px]">관경</span>
          <div className="flex items-center gap-1">
            <input
              type="number"
              inputMode="decimal"
              className="standard-detail-input h-7 w-[4.5rem] px-1 text-[11px] tabular-nums"
              title="관경 최소"
              aria-label="관경 최소"
              placeholder="최소"
              value={filters.diameterFrom ?? ''}
              onChange={(e) => {
                const raw = e.target.value.trim()
                onFiltersChange({
                  ...filters,
                  diameterFrom: raw === '' ? null : Number(raw),
                })
              }}
            />
            <span className="text-[11px] text-muted-foreground">~</span>
            <input
              type="number"
              inputMode="decimal"
              className="standard-detail-input h-7 w-[4.5rem] px-1 text-[11px] tabular-nums"
              title="관경 최대"
              aria-label="관경 최대"
              placeholder="최대"
              value={filters.diameterTo ?? ''}
              onChange={(e) => {
                const raw = e.target.value.trim()
                onFiltersChange({
                  ...filters,
                  diameterTo: raw === '' ? null : Number(raw),
                })
              }}
            />
          </div>
        </div>
        <div className="ml-auto flex shrink-0 items-center gap-3 pb-0.5 text-[11px] text-muted-foreground">
          <span>단위: m</span>
          <button
            type="button"
            disabled={!matrix || matrix.rows.length === 0}
            onClick={() => {
              if (!matrix || matrix.rows.length === 0) return
              void import('./exportWtlSaaMatrixExcel').then(({ exportWtlSaaMatrixExcel }) => {
                exportWtlSaaMatrixExcel(matrix)
              })
            }}
            className="inline-flex cursor-pointer items-center gap-1 rounded border border-border bg-background px-1.5 py-1 text-[11px] font-medium text-foreground hover:bg-muted disabled:cursor-not-allowed disabled:opacity-50"
            title="엑셀 다운로드"
          >
            <Download className="h-3 w-3 shrink-0" aria-hidden />
            엑셀 다운로드
          </button>
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-auto rounded border border-border">
        {!matrix || matrix.rows.length === 0 ? (
          <p className="p-3 text-[11px] text-muted-foreground">표시할 자료가 없습니다.</p>
        ) : (
          <table
            className="border-separate border-spacing-0 text-center text-xs"
            style={{ width: 'max-content', minWidth: '100%' }}
          >
            <colgroup>
              <col style={{ width: DIP_STICKY_LABEL_W }} />
              <col style={{ width: DIP_COL_W }} />
              {matrix.columns.map((col) => (
                <col key={`saa-c-${col}`} style={{ width: DIP_COL_W }} />
              ))}
            </colgroup>
            <thead ref={theadRef}>
              <tr>
                <th
                  className="sticky border-b border-border bg-slate-100 dark:bg-muted p-0 font-medium text-foreground"
                  style={dipStickyStyle('label', { isHead: true, top: 0 })}
                >
                  <DiagonalCornerLabel rowLabel="관재질" colLabel={saaWord()} />
                </th>
                <th
                  className="sticky border-b border-l border-border bg-slate-100 dark:bg-muted p-[6px] font-medium text-foreground"
                  style={dipStickyStyle('total', { isHead: true, top: 0 })}
                >
                  계
                </th>
                {matrix.columns.map((col) => (
                  <th
                    key={col}
                    className="sticky z-4 border-b border-l border-border bg-muted p-[6px] font-medium text-foreground"
                    style={{
                      top: 0,
                      minWidth: DIP_COL_W,
                      width: DIP_COL_W,
                      maxWidth: DIP_COL_W,
                    }}
                    title={col}
                  >
                    {matrix.columnLabels[col] ?? col}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {totalRow ? (
                <tr className="font-semibold">
                  <th
                    scope="row"
                    className="border-b border-border bg-slate-100 dark:bg-muted p-[6px] text-left font-medium text-foreground"
                    style={dipStickyStyle('label', { isTotalRow: true, top: theadH })}
                  >
                    {totalRow.label}
                  </th>
                  <td
                    className="border-b border-l border-border bg-slate-100 dark:bg-muted p-[6px] tabular-nums text-foreground"
                    style={dipStickyStyle('total', { isTotalRow: true, top: theadH })}
                  >
                    {fmtMeters(totalRow.total)}
                  </td>
                  {matrix.columns.map((col) => (
                    <td
                      key={`saa-total-${col}`}
                      className="sticky z-4 border-b border-l border-border bg-muted p-[6px] tabular-nums text-foreground"
                      style={{
                        top: theadH,
                        minWidth: DIP_COL_W,
                        width: DIP_COL_W,
                        maxWidth: DIP_COL_W,
                      }}
                    >
                      {fmtMeters(totalRow.lengths[col] ?? 0)}
                    </td>
                  ))}
                </tr>
              ) : null}
              {bodyRows.map((row) => (
                <tr key={row.mopCode}>
                  <th
                    scope="row"
                    className="border-b border-border bg-background p-[6px] text-left font-medium text-foreground"
                    style={dipStickyStyle('label')}
                  >
                    {row.label}
                  </th>
                  <td
                    className="border-b border-l border-border bg-background p-[6px] tabular-nums text-foreground"
                    style={dipStickyStyle('total')}
                  >
                    {fmtMeters(row.total)}
                  </td>
                  {matrix.columns.map((col) => (
                    <td
                      key={`${row.mopCode}-${col}`}
                      className="border-b border-l border-border bg-background p-[6px] tabular-nums text-foreground"
                      style={{ minWidth: DIP_COL_W, width: DIP_COL_W, maxWidth: DIP_COL_W }}
                    >
                      {fmtMeters(row.lengths[col] ?? 0)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  )
}

const EMPTY_STATS: WtlNetworkStatusStats = {
  byDiameter: [],
  byMaterial: [],
  byYear: [],
  bySaa: [],
  facilityCounts: [],
}

type WtlExpandKind = 'byDiameter' | 'byMaterial' | 'byYear' | 'bySaa'
type SwlExpandKind = 'swlArea' | 'swlMop' | 'swlDip' | 'swlManh'
type ExpandKind = WtlExpandKind | SwlExpandKind | null

const EXPAND_META: Record<
  WtlExpandKind,
  { title: string; rowsKey: 'byDiameter' | 'byMaterial' | 'byYear' | 'bySaa' }
> = {
  byDiameter: { title: '관경별 관로 연장', rowsKey: 'byDiameter' },
  byMaterial: { title: '관재질별 관로 연장', rowsKey: 'byMaterial' },
  byYear: { title: '연도별 관로 연장', rowsKey: 'byYear' },
  bySaa: {
    get title() {
      return `${saaWord()}별 관로 연장`
    },
    rowsKey: 'bySaa',
  },
}

const SWL_EXPAND_TITLE: Record<SwlExpandKind, string> = {
  swlArea: '지역별 하수 관로 통계',
  swlMop: '관종별 하수 관로 통계',
  swlDip: '관경별 하수 관로 통계',
  swlManh: '맨홀 통계',
}

function isWtlExpandKind(k: ExpandKind): k is WtlExpandKind {
  return k === 'byDiameter' || k === 'byMaterial' || k === 'byYear' || k === 'bySaa'
}

function isSwlExpandKind(k: ExpandKind): k is SwlExpandKind {
  return k === 'swlArea' || k === 'swlMop' || k === 'swlDip' || k === 'swlManh'
}

/** null = 전체(레거시 기본) */
const EMPTY_DIP_FILTERS: DipFilters = {
  pipeTables: null,
  emdCodes: null,
  years: null,
  saaCodes: null,
}

const EMPTY_SAA_FILTERS: SaaFilters = {
  pipeTables: null,
  emdCodes: null,
  years: null,
  diameterFrom: null,
  diameterTo: null,
}

const EMPTY_DIP_FILTER_OPTIONS: WtlNetworkDipFilterOptions = {
  pipeKinds: [],
  emds: [],
  years: [],
  saas: [],
}

const EMPTY_LIST_FILTER: WtlNetworkStatusListFilter = {}

/** 리스트 읍면동·리 → 모달 읍면동 초기값 */
function listEmdCodesForModal(listFilter: WtlNetworkStatusListFilter): string[] | null {
  const ri = String(listFilter.riCode ?? '').trim()
  const emd = String(listFilter.emdCode ?? '').trim()
  const code = ri || emd
  return code ? [code] : null
}

/** 리스트 연도 구간 → 모달 매설년도 다중선택 초기값 */
function listYearsForModal(
  listFilter: WtlNetworkStatusListFilter,
  yearOptions: WtlNetworkDipFilterOption[],
  meta: WtlNetworkFilterMeta | null
): string[] | null {
  const from =
    listFilter.yearFrom != null && Number.isFinite(Number(listFilter.yearFrom))
      ? Number(listFilter.yearFrom)
      : null
  const to =
    listFilter.yearTo != null && Number.isFinite(Number(listFilter.yearTo))
      ? Number(listFilter.yearTo)
      : null
  if (from == null || to == null) return null
  if (
    meta &&
    from <= meta.yearMin &&
    to >= meta.yearMax
  ) {
    return null
  }
  const lo = Math.min(from, to)
  const hi = Math.max(from, to)
  const picked = yearOptions
    .map((o) => o.value)
    .filter((y) => {
      if (y === '연도미상') return true
      const n = Number(y)
      return Number.isFinite(n) && n >= lo && n <= hi
    })
  if (picked.length === 0) return []
  if (yearOptions.length > 0 && picked.length === yearOptions.length) return null
  return picked
}

/** 리스트 관경 구간 → 관용도 모달 관경 초기값 */
function listDiameterForModal(
  listFilter: WtlNetworkStatusListFilter,
  meta: WtlNetworkFilterMeta | null
): { from: number | null; to: number | null } {
  const from =
    listFilter.diameterFrom != null && Number.isFinite(Number(listFilter.diameterFrom))
      ? Number(listFilter.diameterFrom)
      : null
  const to =
    listFilter.diameterTo != null && Number.isFinite(Number(listFilter.diameterTo))
      ? Number(listFilter.diameterTo)
      : null
  if (from == null && to == null) return { from: null, to: null }
  if (
    meta &&
    from != null &&
    to != null &&
    from <= meta.diameterMin &&
    to >= meta.diameterMax
  ) {
    return { from: null, to: null }
  }
  return { from, to }
}

/** 현황·확대 통계 — 선택 레이어 그룹 + 리스트 검색·화면 범위 */
export function WtlNetworkMapStatus({
  mapSources = EMPTY_MAP_SOURCES,
  listFilter = EMPTY_LIST_FILTER,
  filterMeta = null,
  domain = 'wtl',
  className,
  solidSectionHeader = false,
  queryEnabled = true,
  abortSignal,
  onInitialLoaded,
}: {
  mapSources?: string[]
  listFilter?: WtlNetworkStatusListFilter
  filterMeta?: WtlNetworkFilterMeta | null
  /** 상수(wtl) | 하수(swl). 하수면 관로 통계·시설개수가 swl_pipe_lm / swlFacility 기준 */
  domain?: 'wtl' | 'swl'
  className?: string
  /** 플로팅 UI — 관경/연도/관용도/시설개수 제목을 플로팅 헤더와 동일하게 */
  solidSectionHeader?: boolean
  /** false면 집계 API 호출 안 함 (레이어 WMS 우선 표시용) */
  queryEnabled?: boolean
  /** 메뉴 전환·닫기 시 상위가 abort — 통계 요청 커넥션을 즉시 해제 */
  abortSignal?: AbortSignal
  /** 통계 조회가 끝났을 때(취소된 조회는 제외) — 상위가 후순위 작업을 시작하는 신호 */
  onInitialLoaded?: () => void
}) {
  const onInitialLoadedRef = useRef(onInitialLoaded)
  onInitialLoadedRef.current = onInitialLoaded
  /** 기본 그래프 — «관로 통계»/«하수 통계» 헤더 [그래프|도표]로 전환 */
  const [viewMode, setViewMode] = useState<WtlNetworkStatsViewMode>('graph')
  const showGraph = viewMode === 'graph'
  const showTables = viewMode === 'table'
  const [stats, setStats] = useState<WtlNetworkStatusStats>(EMPTY_STATS)
  /** 하수 통계 탭 — 지역별 | 관종별 | 관경별 | 맨홀 */
  const [swlPipeTab, setSwlPipeTab] = useState<SwlPipeStatsTab>('area')
  const [swlAreaRows, setSwlAreaRows] = useState<SwlAreaStatRow[]>([])
  const [swlMopRows, setSwlMopRows] = useState<SwlMopCdeRawRow[]>([])
  const [swlMopYears, setSwlMopYears] = useState<string[]>([])
  const [swlDipRows, setSwlDipRows] = useState<SwlStdDipStatRow[]>([])
  const [swlManhRows, setSwlManhRows] = useState<SwlManhStatRow[]>([])
  const [swlLoading, setSwlLoading] = useState(true)
  /** 첫 집계 전에 «해당 자료가 없습니다»가 먼저 뜨지 않도록 true로 시작 */
  const [loading, setLoading] = useState(true)
  const isSwl = domain === 'swl'
  const [expandKind, setExpandKind] = useState<ExpandKind>(null)
  const [dipMatrix, setDipMatrix] = useState<WtlNetworkDipMatrix | null>(null)
  const [dipLoading, setDipLoading] = useState(false)
  const [dipFilters, setDipFilters] = useState(EMPTY_DIP_FILTERS)
  const [dipFilterOptions, setDipFilterOptions] =
    useState<WtlNetworkDipFilterOptions>(EMPTY_DIP_FILTER_OPTIONS)
  const [saaMatrix, setSaaMatrix] = useState<WtlNetworkSaaMatrix | null>(null)
  const [saaLoading, setSaaLoading] = useState(false)
  const [saaFilters, setSaaFilters] = useState(EMPTY_SAA_FILTERS)
  const [saaFilterOptions, setSaaFilterOptions] = useState({
    pipeKinds: [] as WtlNetworkDipFilterOption[],
    emds: [] as WtlNetworkDipFilterOption[],
    years: [] as WtlNetworkDipFilterOption[],
  })
  const { progress, rootRef } = useRise(1600, String(stats.byDiameter.length))
  const mapSourcesSig = [...mapSources].map(String).sort().join('\u0001')
  const mapSourcesParam = useMemo(
    () => mapSources.map(String).filter(Boolean),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- 서명으로 안정화
    [mapSourcesSig]
  )
  /** 상수·급수관로(%wtl_pipe_lm%·%wtl_sply_ls%) 계열 키·검색조건만 — 타 레이어 토글은 통계 리로드하지 않음 */
  const listFilterReloadSig = wtlNetworkStatusListFilterReloadSig(listFilter)
  const listFilterParam = useMemo(
    () => listFilter ?? EMPTY_LIST_FILTER,
    // eslint-disable-next-line react-hooks/exhaustive-deps -- 관로 계열 서명으로 안정화
    [listFilterReloadSig]
  )

  useEffect(() => {
    /** 상위가 이미 abort 한 죽은 signal 이면 조회하지 않고 새 signal 을 기다린다 */
    if (!queryEnabled || abortSignal?.aborted) {
      setLoading(true)
      if (domain === 'swl') setSwlLoading(true)
      return
    }
    const ac = new AbortController()
    const unfollow = followAbortSignal(abortSignal, ac)
    setLoading(true)
    if (domain === 'swl') setSwlLoading(true)
    ;(async () => {
      try {
        if (domain === 'swl') {
          const settled = await Promise.allSettled([
            call(
              '',
              'POST',
              {
                service: 'wtlNetworkService',
                action: 'getWtlNetworkStatusStats',
                params: {
                  mapSources: mapSourcesParam,
                  listFilter: listFilterParam,
                  domain: 'swl',
                },
              },
              { signal: ac.signal }
            ),
            call(
              '',
              'POST',
              {
                service: 'swlNetworkStatusService',
                action: 'getSwlStatusFacilityArea',
                params: { listFilter: listFilterParam },
              },
              { signal: ac.signal }
            ),
            call(
              '',
              'POST',
              {
                service: 'swlNetworkStatusService',
                action: 'getSwlStatusPipeMopCde',
                params: { listFilter: listFilterParam },
              },
              { signal: ac.signal }
            ),
            call(
              '',
              'POST',
              {
                service: 'swlNetworkStatusService',
                action: 'getSwlStatusPipeStdDip',
                params: { listFilter: listFilterParam },
              },
              { signal: ac.signal }
            ),
            call(
              '',
              'POST',
              {
                service: 'swlNetworkStatusService',
                action: 'getSwlStatusManhStats',
                params: { listFilter: listFilterParam },
              },
              { signal: ac.signal }
            ),
          ])
          if (ac.signal.aborted) return
          const pick = <T,>(i: number): T | undefined => {
            const s = settled[i]
            if (!s || s.status !== 'fulfilled') return undefined
            return (s.value?.data ?? s.value) as T
          }
          const data = pick<Partial<WtlNetworkStatusStats>>(0)
          setStats({
            byDiameter: [],
            byMaterial: [],
            byYear: [],
            bySaa: [],
            facilityCounts: Array.isArray(data?.facilityCounts) ? data!.facilityCounts : [],
          })
          const areaData = pick<{ rows?: SwlAreaStatRow[] }>(1)
          const mopData = pick<{ rows?: SwlMopCdeRawRow[]; years?: string[] }>(2)
          const dipData = pick<{ rows?: SwlStdDipStatRow[] }>(3)
          const manhData = pick<{ rows?: SwlManhStatRow[] }>(4)
          setSwlAreaRows(Array.isArray(areaData?.rows) ? areaData!.rows : [])
          setSwlMopRows(Array.isArray(mopData?.rows) ? mopData!.rows : [])
          setSwlMopYears(Array.isArray(mopData?.years) ? mopData!.years : [])
          setSwlDipRows(Array.isArray(dipData?.rows) ? dipData!.rows : [])
          setSwlManhRows(Array.isArray(manhData?.rows) ? manhData!.rows : [])
        } else {
          const res = await call(
            '',
            'POST',
            {
              service: 'wtlNetworkService',
              action: 'getWtlNetworkStatusStats',
              params: {
                mapSources: mapSourcesParam,
                listFilter: listFilterParam,
                domain,
              },
            },
            { signal: ac.signal }
          )
          if (ac.signal.aborted) return
          const data = (res?.data ?? res) as Partial<WtlNetworkStatusStats> | undefined
          setStats({
            byDiameter: Array.isArray(data?.byDiameter) ? data!.byDiameter : [],
            byMaterial: Array.isArray(data?.byMaterial) ? data!.byMaterial : [],
            byYear: Array.isArray(data?.byYear) ? data!.byYear : [],
            bySaa: Array.isArray(data?.bySaa) ? data!.bySaa : [],
            facilityCounts: Array.isArray(data?.facilityCounts) ? data!.facilityCounts : [],
          })
        }
      } catch {
        if (!ac.signal.aborted) {
          setStats(EMPTY_STATS)
          setSwlAreaRows([])
          setSwlMopRows([])
          setSwlMopYears([])
          setSwlDipRows([])
          setSwlManhRows([])
        }
      } finally {
        if (!ac.signal.aborted) {
          setLoading(false)
          setSwlLoading(false)
          onInitialLoadedRef.current?.()
        }
      }
    })()
    return () => {
      unfollow()
      ac.abort()
    }
  }, [queryEnabled, mapSourcesParam, listFilterParam, domain, abortSignal])

  const isAxisExpand = expandKind === 'byDiameter' || expandKind === 'byYear'
  const isSaaExpand = expandKind === 'bySaa'
  const axisMode: WtlNetworkAxisMode = expandKind === 'byYear' ? 'year' : 'dip'

  useEffect(() => {
    if (!queryEnabled || !isAxisExpand || abortSignal?.aborted) return
    const ac = new AbortController()
    const unfollow = followAbortSignal(abortSignal, ac)
    setDipMatrix(null)
    setDipFilters(EMPTY_DIP_FILTERS)
    ;(async () => {
      try {
        const [optRes, emdRes] = await Promise.all([
          call(
            '',
            'POST',
            {
              service: 'wtlNetworkService',
              action: 'getWtlNetworkStatusDipFilterOptions',
              params: {
                mapSources: mapSourcesParam,
                listFilter: listFilterParam,
                domain,
              },
            },
            { signal: ac.signal }
          ),
          call(
            '',
            'POST',
            {
              service: 'devTestService',
              action: 'getEmdRiOptions',
              params: {},
            },
            { signal: ac.signal }
          ),
        ])
        if (ac.signal.aborted) return
        const opt = (optRes?.data ?? optRes) as Partial<WtlNetworkDipFilterOptions> | undefined
        const emdData = emdRes?.data ?? emdRes
        const emds: WtlNetworkDipFilterOption[] = Array.isArray(emdData?.emd)
          ? emdData.emd.map((o: { code?: string; name?: string }) => ({
              value: String(o.code ?? ''),
              label: String(o.name ?? o.code ?? ''),
            })).filter((o: WtlNetworkDipFilterOption) => o.value && o.label)
          : []
        const years = Array.isArray(opt?.years) ? opt!.years : []
        const saas = Array.isArray(opt?.saas) ? opt!.saas : []
        setDipFilterOptions({
          pipeKinds: Array.isArray(opt?.pipeKinds) ? opt!.pipeKinds : [],
          emds,
          years,
          saas,
        })
        setDipFilters({
          pipeTables: null,
          emdCodes: listEmdCodesForModal(listFilterParam),
          years:
            axisMode === 'dip'
              ? listYearsForModal(listFilterParam, years, filterMeta)
              : null,
          saaCodes: null,
        })
      } catch {
        if (!ac.signal.aborted) setDipFilterOptions(EMPTY_DIP_FILTER_OPTIONS)
      }
    })()
    return () => {
      unfollow()
      ac.abort()
    }
  }, [queryEnabled, expandKind, isAxisExpand, axisMode, mapSourcesParam, listFilterParam, filterMeta, domain, abortSignal])

  useEffect(() => {
    if (!queryEnabled || !isAxisExpand || abortSignal?.aborted) return
    const ac = new AbortController()
    const unfollow = followAbortSignal(abortSignal, ac)
    setDipLoading(true)
    ;(async () => {
      try {
        const res = await call(
          '',
          'POST',
          {
            service: 'wtlNetworkService',
            action:
              axisMode === 'year'
                ? 'getWtlNetworkStatusYearMatrix'
                : 'getWtlNetworkStatusDipMatrix',
            params: {
              mapSources: mapSourcesParam,
              listFilter: listFilterParam,
              pipeTables: dipFilters.pipeTables,
              emdCodes: dipFilters.emdCodes,
              ...(axisMode === 'dip' ? { years: dipFilters.years } : {}),
              saaCodes: dipFilters.saaCodes,
              domain,
            },
          },
          { signal: ac.signal }
        )
        if (ac.signal.aborted) return
        const data = (res?.data ?? res) as WtlNetworkDipMatrix | undefined
        setDipMatrix(
          data && Array.isArray(data.columns) && Array.isArray(data.rows) ? data : null
        )
      } catch {
        if (!ac.signal.aborted) setDipMatrix(null)
      } finally {
        if (!ac.signal.aborted) setDipLoading(false)
      }
    })()
    return () => {
      unfollow()
      ac.abort()
    }
  }, [queryEnabled, expandKind, isAxisExpand, axisMode, dipFilters, mapSourcesParam, listFilterParam, domain, abortSignal])

  useEffect(() => {
    if (!queryEnabled || !isSaaExpand || abortSignal?.aborted) return
    const ac = new AbortController()
    const unfollow = followAbortSignal(abortSignal, ac)
    setSaaMatrix(null)
    setSaaFilters(EMPTY_SAA_FILTERS)
    ;(async () => {
      try {
        const [optRes, emdRes] = await Promise.all([
          call(
            '',
            'POST',
            {
              service: 'wtlNetworkService',
              action: 'getWtlNetworkStatusDipFilterOptions',
              params: {
                mapSources: mapSourcesParam,
                listFilter: listFilterParam,
                domain,
              },
            },
            { signal: ac.signal }
          ),
          call(
            '',
            'POST',
            {
              service: 'devTestService',
              action: 'getEmdRiOptions',
              params: {},
            },
            { signal: ac.signal }
          ),
        ])
        if (ac.signal.aborted) return
        const opt = (optRes?.data ?? optRes) as Partial<WtlNetworkDipFilterOptions> | undefined
        const emdData = emdRes?.data ?? emdRes
        const emds: WtlNetworkDipFilterOption[] = Array.isArray(emdData?.emd)
          ? emdData.emd
              .map((o: { code?: string; name?: string }) => ({
                value: String(o.code ?? ''),
                label: String(o.name ?? o.code ?? ''),
              }))
              .filter((o: WtlNetworkDipFilterOption) => o.value && o.label)
          : []
        const years = Array.isArray(opt?.years) ? opt!.years : []
        setSaaFilterOptions({
          pipeKinds: Array.isArray(opt?.pipeKinds) ? opt!.pipeKinds : [],
          emds,
          years,
        })
        const dip = listDiameterForModal(listFilterParam, filterMeta)
        setSaaFilters({
          pipeTables: null,
          emdCodes: listEmdCodesForModal(listFilterParam),
          years: listYearsForModal(listFilterParam, years, filterMeta),
          diameterFrom: dip.from,
          diameterTo: dip.to,
        })
      } catch {
        if (!ac.signal.aborted) {
          setSaaFilterOptions({ pipeKinds: [], emds: [], years: [] })
        }
      }
    })()
    return () => {
      unfollow()
      ac.abort()
    }
  }, [queryEnabled, expandKind, isSaaExpand, mapSourcesParam, listFilterParam, filterMeta, domain, abortSignal])

  useEffect(() => {
    if (!queryEnabled || !isSaaExpand || abortSignal?.aborted) return
    const ac = new AbortController()
    const unfollow = followAbortSignal(abortSignal, ac)
    setSaaLoading(true)
    ;(async () => {
      try {
        const res = await call(
          '',
          'POST',
          {
            service: 'wtlNetworkService',
            action: 'getWtlNetworkStatusSaaMatrix',
            params: {
              mapSources: mapSourcesParam,
              listFilter: listFilterParam,
              pipeTables: saaFilters.pipeTables,
              emdCodes: saaFilters.emdCodes,
              years: saaFilters.years,
              diameterFrom: saaFilters.diameterFrom,
              diameterTo: saaFilters.diameterTo,
              domain,
            },
          },
          { signal: ac.signal }
        )
        if (ac.signal.aborted) return
        const data = (res?.data ?? res) as WtlNetworkSaaMatrix | undefined
        setSaaMatrix(
          data && Array.isArray(data.columns) && Array.isArray(data.rows) ? data : null
        )
      } catch {
        if (!ac.signal.aborted) setSaaMatrix(null)
      } finally {
        if (!ac.signal.aborted) setSaaLoading(false)
      }
    })()
    return () => {
      unfollow()
      ac.abort()
    }
  }, [queryEnabled, expandKind, isSaaExpand, saaFilters, mapSourcesParam, listFilterParam, domain, abortSignal])

  const expandMeta = isWtlExpandKind(expandKind) ? EXPAND_META[expandKind] : null
  const expandRows = expandMeta ? stats[expandMeta.rowsKey] : []
  const modalOpen = expandKind != null
  const modalTitle = isSwlExpandKind(expandKind)
    ? SWL_EXPAND_TITLE[expandKind]
    : (expandMeta?.title ?? '')
  const waitingViewBbox = Boolean(listFilterParam.onlyInView && !listFilterParam.bbox)
  const pending = loading || waitingViewBbox

  const openSwlPipeExpand = () =>
    setExpandKind(
      swlPipeTab === 'area'
        ? 'swlArea'
        : swlPipeTab === 'mop'
          ? 'swlMop'
          : swlPipeTab === 'dip'
            ? 'swlDip'
            : 'swlManh'
    )

  const swlAreaBriefRows = useMemo(
    () => summarizeAreaBars(swlAreaRows),
    [swlAreaRows]
  )
  const swlMopBriefRows = useMemo(() => summarizeMopBars(swlMopRows), [swlMopRows])
  const swlDipBriefRows = useMemo(() => summarizeDipBars(swlDipRows), [swlDipRows])

  const swlManhBriefRows = useMemo(
    () => summarizeManhBrief(swlManhRows),
    [swlManhRows]
  )

  /** 시설 개수 도표는 항상 표시 */
  const facilityBlock = (
    <section className="shrink-0 overflow-hidden rounded border border-border bg-background">
      <SectionTitle solidHeader={solidSectionHeader}>시설 개수</SectionTitle>
      {stats.facilityCounts.length === 0 ? (
        <p className="px-2 py-2 text-[11px] text-muted-foreground">
          {pending ? '현황 집계 중…' : '해당 자료가 없습니다.'}
        </p>
      ) : (
        <div className="grid grid-cols-3 gap-1 p-1.5">
          {stats.facilityCounts.map((item) => (
            <div
              key={item.label}
              className="flex min-w-0 items-center justify-between gap-1 rounded border border-border px-1.5 py-1"
            >
              <span className="min-w-0 truncate text-xs text-muted-foreground">
                {item.label}
              </span>
              <span className="shrink-0 text-xs font-semibold tabular-nums text-foreground">
                {risen(item.count, progress).toLocaleString()}
              </span>
            </div>
          ))}
        </div>
      )}
    </section>
  )

  const pipeStatsBlock = (
    <section className="flex shrink-0 flex-col overflow-hidden rounded border border-border bg-background">
      <SectionTitle
        solidHeader={solidSectionHeader}
        end={<StatsViewModeSwitch value={viewMode} onChange={setViewMode} />}
      >
        {isSwl ? '하수 통계' : '관로 통계'}
      </SectionTitle>
      {isSwl ? (
        <>
          {showGraph ? (
            <SwlNetworkStatusChart
              tab={swlPipeTab}
              onTabChange={setSwlPipeTab}
              areaRows={swlAreaRows}
              mopRows={swlMopRows}
              dipRows={swlDipRows}
              manhRows={swlManhRows}
              loading={swlLoading}
              onExpand={openSwlPipeExpand}
            />
          ) : null}
          {showTables ? (
            <div className="flex min-h-0 min-w-0 flex-col">
              <LengthTable
                title="지역별 관로 연장"
                rows={swlAreaBriefRows}
                progress={progress}
                pending={swlLoading}
                solidHeader={solidSectionHeader}
                nested
                onExpand={() => setExpandKind('swlArea')}
              />
              <LengthTable
                title="관종별 관로 연장"
                rows={swlMopBriefRows}
                progress={progress}
                pending={swlLoading}
                solidHeader={solidSectionHeader}
                nested
                onExpand={() => setExpandKind('swlMop')}
              />
              <LengthTable
                title="관경별 관로 연장"
                rows={swlDipBriefRows}
                progress={progress}
                pending={swlLoading}
                solidHeader={solidSectionHeader}
                nested
                onExpand={() => setExpandKind('swlDip')}
              />
              <LengthTable
                title="맨홀 개수"
                rows={swlManhBriefRows}
                progress={progress}
                pending={swlLoading}
                solidHeader={solidSectionHeader}
                nested
                valueFormat="count"
                onExpand={() => setExpandKind('swlManh')}
              />
            </div>
          ) : null}
        </>
      ) : (
        <>
          {showGraph ? (
            <WtlNetworkStatusCombinedChart
              mapSources={mapSourcesParam}
              listFilter={listFilterParam}
              filterMeta={filterMeta}
              seriesMode="total"
              embedded
              queryEnabled={queryEnabled}
              abortSignal={abortSignal}
              onExpand={(chartKind) =>
                setExpandKind(
                  chartKind === 'year'
                    ? 'byYear'
                    : chartKind === 'saa'
                      ? 'bySaa'
                      : 'byDiameter'
                )
              }
            />
          ) : null}
          {showTables ? (
            <div className="flex min-h-0 min-w-0 flex-col">
              <LengthTable
                title="관경별 관로 연장"
                rows={stats.byDiameter}
                progress={progress}
                pending={pending}
                solidHeader={solidSectionHeader}
                nested
                onExpand={() => setExpandKind('byDiameter')}
              />
              <LengthTable
                title="연도별 관로 연장"
                rows={stats.byYear}
                progress={progress}
                pending={pending}
                solidHeader={solidSectionHeader}
                nested
                onExpand={() => setExpandKind('byYear')}
              />
              <LengthTable
                title={`${saaWord()}별 관로 연장`}
                rows={stats.bySaa}
                progress={progress}
                pending={pending}
                solidHeader={solidSectionHeader}
                nested
                onExpand={() => setExpandKind('bySaa')}
              />
            </div>
          ) : null}
        </>
      )}
    </section>
  )

  return (
    <div
      ref={rootRef}
      className={
        className ??
        'min-h-0 flex-1 space-y-[13px] overflow-auto border-t border-border px-3 pb-2 pt-[13px]'
      }
    >
      <div className="flex min-h-0 min-w-0 flex-col gap-[13px]">
        {pipeStatsBlock}
        {facilityBlock}
      </div>
      <StatsExpandFloatingModal
        open={modalOpen}
        onClose={() => setExpandKind(null)}
        title={modalTitle}
        defaultSize={
          isSwlExpandKind(expandKind)
            ? { width: 1000, height: 640 }
            : isAxisExpand || isSaaExpand
              ? { width: 1000, height: 640 }
              : { width: 720, height: 320 }
        }
      >
        {isSwlExpandKind(expandKind) ? (
          <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
            {expandKind === 'swlArea' ? (
              <SwlAreaStatsTable
                rows={swlAreaRows}
                pending={swlLoading}
                forModal
              />
            ) : null}
            {expandKind === 'swlMop' ? (
              <SwlMopCdeStatsTable
                rows={swlMopRows}
                years={swlMopYears}
                pending={swlLoading}
                forModal
              />
            ) : null}
            {expandKind === 'swlDip' ? (
              <SwlStdDipStatsTable
                rows={swlDipRows}
                pending={swlLoading}
                forModal
              />
            ) : null}
            {expandKind === 'swlManh' ? (
              <SwlManhStatsTable
                rows={swlManhRows}
                pending={swlLoading}
                forModal
              />
            ) : null}
          </div>
        ) : isAxisExpand ? (
          <div className="flex min-h-0 flex-1 flex-col">
            {dipLoading && !dipMatrix ? (
              <p className="text-[11px] text-muted-foreground">
                {axisMode === 'year' ? '연도별' : '관경별'} 교차표 집계 중…
              </p>
            ) : (
              <AxisMatrixTable
                axis={axisMode}
                matrix={dipMatrix}
                filters={dipFilters}
                filterOptions={dipFilterOptions}
                onFiltersChange={setDipFilters}
              />
            )}
            {dipLoading && dipMatrix ? (
              <p className="mt-1 shrink-0 text-[10px] text-muted-foreground">필터 적용 중…</p>
            ) : null}
          </div>
        ) : isSaaExpand ? (
          <div className="flex min-h-0 flex-1 flex-col">
            {saaLoading && !saaMatrix ? (
              <p className="text-[11px] text-muted-foreground">{saaWord()}별 교차표 집계 중…</p>
            ) : (
              <SaaMatrixTable
                matrix={saaMatrix}
                filters={saaFilters}
                filterOptions={saaFilterOptions}
                onFiltersChange={setSaaFilters}
              />
            )}
            {saaLoading && saaMatrix ? (
              <p className="mt-1 shrink-0 text-[10px] text-muted-foreground">필터 적용 중…</p>
            ) : null}
          </div>
        ) : (
          <div className="min-h-0 flex-1 overflow-auto">
            {expandRows.length === 0 ? (
              <p className="p-2 text-[11px] text-muted-foreground">해당 자료가 없습니다.</p>
            ) : (
              <LengthTableBody rows={expandRows} progress={1} textClassName="text-sm" />
            )}
          </div>
        )}
      </StatsExpandFloatingModal>
    </div>
  )
}
