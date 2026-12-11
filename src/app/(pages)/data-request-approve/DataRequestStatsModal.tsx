'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Chart as ChartJS,
  CategoryScale,
  LinearScale,
  BarElement,
  BarController,
  Tooltip,
  type ChartData,
  type ChartOptions,
  type Chart,
  type TooltipModel,
} from 'chart.js'
import { Bar } from 'react-chartjs-2'
import { ChevronDown, ChevronRight, Loader2 } from 'lucide-react'
import { call } from '@/lib/api'
import { cn } from '@/lib/utils'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/app/shadcnComponents/ui/dialog'

ChartJS.register(CategoryScale, LinearScale, BarElement, BarController, Tooltip)

type StatsRange = 'day' | 'week' | 'month' | 'all'
type StatsKind = 'all' | 'shp' | 'excel' | 'attach'
type StatsAccept = 'all' | 'Y' | 'N' | 'P'

type SeriesRow = {
  id: string
  layer: string
  layerKey: string
  group: string
  counts: number[]
}

type StatsData = {
  range: StatsRange
  kind: StatsKind
  buckets: string[]
  labels: string[]
  series: SeriesRow[]
  groupOrder: string[]
  totalCnt: number
}

type StatsDatasetMeta = {
  ggnrStatsId?: string
  ggnrStatsGroup?: string
}

/** 범례와 같은 위계 — 그룹 헤더 + 들여쓴 레이어 행 */
function renderGroupedStatsTooltip(
  context: { chart: Chart; tooltip: TooltipModel<'bar'> },
  opts: {
    series: SeriesRow[]
    groupOrder: string[]
    hiddenIds: Set<string>
    /** 차트 영역 루트 — canvas보다 위에 툴팁을 붙임 */
    host: HTMLElement | null
  }
) {
  const { chart, tooltip } = context
  const parent = opts.host ?? (chart.canvas.parentNode as HTMLElement | null)
  if (!parent) return

  let el = parent.querySelector(
    '[data-ggnr-stats-tooltip]'
  ) as HTMLDivElement | null
  if (!el) {
    el = document.createElement('div')
    el.setAttribute('data-ggnr-stats-tooltip', '1')
    el.dataset.hovering = '0'
    el.style.position = 'absolute'
    el.style.pointerEvents = 'none'
    el.style.zIndex = '100'
    el.style.minWidth = '160px'
    el.style.maxWidth = '280px'
    el.style.maxHeight = '320px'
    el.style.overflowY = 'auto'
    el.style.overscrollBehavior = 'contain'
    el.style.borderRadius = '6px'
    el.style.boxShadow = '0 8px 24px rgba(0,0,0,0.18)'
    el.style.fontSize = '12px'
    el.style.lineHeight = '1.35'
    el.style.opacity = '0'
    el.style.transition = 'opacity 80ms ease'
    el.addEventListener('mouseenter', () => {
      const t = Number(el!.dataset.hideTimer || 0)
      if (t) window.clearTimeout(t)
      el!.dataset.hideTimer = ''
      el!.dataset.hovering = '1'
      el!.style.pointerEvents = 'auto'
      el!.style.opacity = '1'
    })
    el.addEventListener('mouseleave', () => {
      el!.dataset.hovering = '0'
      el!.style.opacity = '0'
      el!.style.pointerEvents = 'none'
    })
    // 차트 영역 가로 스크롤로 휠이 새지 않게
    el.addEventListener(
      'wheel',
      (e) => {
        e.stopPropagation()
      },
      { passive: true }
    )
    parent.appendChild(el)
  }
  // globals.css — --muted/--border 등은 이미 hex·rgba (hsl() 감싸면 무효)
  el.style.border = '1px solid var(--border)'
  el.style.background = 'var(--popover)'
  el.style.color = 'var(--foreground)'

  const hovering = el.dataset.hovering === '1'
  const clearHideTimer = () => {
    const t = Number(el.dataset.hideTimer || 0)
    if (t) window.clearTimeout(t)
    el.dataset.hideTimer = ''
  }

  if (tooltip.opacity === 0 || !tooltip.dataPoints?.length) {
    // 툴팁 위에서 스크롤 중이면 유지
    if (hovering) {
      clearHideTimer()
      el.style.opacity = '1'
      el.style.pointerEvents = 'auto'
      return
    }
    // 차트→툴팁 이동 여유 (바로 사라지면 휠 불가)
    if (!el.dataset.hideTimer) {
      const timer = window.setTimeout(() => {
        if (el.dataset.hovering === '1') return
        el.style.opacity = '0'
        el.style.pointerEvents = 'none'
        el.dataset.hideTimer = ''
      }, 220)
      el.dataset.hideTimer = String(timer)
    }
    return
  }

  clearHideTimer()

  // 호버 중 innerHTML 갱신하면 스크롤 위치가 리셋됨
  if (hovering) {
    el.style.opacity = '1'
    el.style.pointerEvents = 'auto'
    return
  }

  const title = tooltip.title?.[0] ?? ''
  const byGroup = new Map<string, { layer: string; value: number; color: string }[]>()
  for (const dp of tooltip.dataPoints) {
    const idx = dp.datasetIndex
    const s = opts.series[idx]
    if (!s || opts.hiddenIds.has(s.id)) continue
    const value =
      typeof dp.parsed?.y === 'number'
        ? dp.parsed.y
        : Number(dp.raw ?? 0) || 0
    if (value <= 0) continue
    const ds = dp.dataset as typeof dp.dataset & StatsDatasetMeta
    const group =
      ds.ggnrStatsGroup || s.group || '기타'
    const color = String(
      Array.isArray(dp.dataset.backgroundColor)
        ? dp.dataset.backgroundColor[0]
        : dp.dataset.backgroundColor ?? '#64748b'
    )
    const list = byGroup.get(group) ?? []
    list.push({ layer: s.layer, value, color })
    byGroup.set(group, list)
  }

  const order =
    opts.groupOrder.length > 0
      ? opts.groupOrder
      : [...byGroup.keys()].sort((a, b) => a.localeCompare(b, 'ko'))
  const groups = order
    .filter((g) => (byGroup.get(g)?.length ?? 0) > 0)
    .map((g) => ({ group: g, items: byGroup.get(g)! }))

  if (groups.length === 0) {
    el.style.opacity = '0'
    el.style.pointerEvents = 'none'
    return
  }

  const esc = (t: string) =>
    t
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')

  // 그룹 헤더 = 범례 `bg-muted` + border-t 과 동일 토큰
  let html = `<div style="padding:6px 10px 4px;border-bottom:1px solid var(--border);font-weight:600">${esc(title)}</div>`
  for (const g of groups) {
    const sum = g.items.reduce((n, it) => n + it.value, 0)
    html += `<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-top:0;padding:4px 10px;border-top:1px solid var(--border);background:var(--muted);font-weight:600;font-size:11px;color:var(--foreground)"><span>${esc(g.group)}</span><span style="color:var(--muted-foreground);font-variant-numeric:tabular-nums">${sum.toLocaleString('ko-KR')}</span></div>`
    for (const it of g.items) {
      html += `<div style="display:flex;align-items:center;gap:6px;padding:3px 10px 3px 18px;background:var(--background)"><span style="width:8px;height:8px;border-radius:2px;background:${esc(it.color)};flex-shrink:0"></span><span style="flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(it.layer)}</span><span style="flex-shrink:0;font-variant-numeric:tabular-nums;color:var(--muted-foreground)">${it.value.toLocaleString('ko-KR')}</span></div>`
    }
  }
  el.innerHTML = html
  el.style.opacity = '1'
  el.style.pointerEvents = 'auto'

  const hostRect = parent.getBoundingClientRect()
  const canvasRect = chart.canvas.getBoundingClientRect()
  const caretX = tooltip.caretX
  const caretY = tooltip.caretY
  const tipW = el.offsetWidth
  const tipH = el.offsetHeight
  // canvas 좌표 → host 상대 좌표
  let left = canvasRect.left - hostRect.left + caretX + 12
  let top = canvasRect.top - hostRect.top + caretY - tipH / 2
  if (left + tipW > hostRect.width) left = canvasRect.left - hostRect.left + caretX - tipW - 12
  if (top < 0) top = 4
  if (top + tipH > hostRect.height) top = Math.max(4, hostRect.height - tipH - 4)
  el.style.left = `${Math.max(0, left)}px`
  el.style.top = `${Math.max(0, top)}px`
}

const RANGE_OPTS: { id: StatsRange; label: string }[] = [
  { id: 'all', label: '전체' },
  { id: 'day', label: '일간' },
  { id: 'week', label: '주간' },
  { id: 'month', label: '월간' },
]

const ACCEPT_OPTS: { id: StatsAccept; label: string }[] = [
  { id: 'all', label: '전체' },
  { id: 'Y', label: '승인' },
  { id: 'N', label: '반려' },
  { id: 'P', label: '대기중' },
]

const KIND_OPTS: { id: StatsKind; label: string }[] = [
  { id: 'all', label: '전체' },
  { id: 'shp', label: 'SHP' },
  { id: 'excel', label: '엑셀' },
  { id: 'attach', label: '첨부파일' },
]

const LEGEND_WIDTH_PX = 220

function layerColor(index: number, total: number): string {
  const hue = total <= 1 ? 210 : Math.round((index * 360) / total)
  return `hsl(${hue} 65% 48%)`
}

type Props = {
  open: boolean
  onOpenChange: (open: boolean) => void
}

export function DataRequestStatsModal({ open, onOpenChange }: Props) {
  const [range, setRange] = useState<StatsRange>('week')
  const [accept, setAccept] = useState<StatsAccept>('all')
  const [kind, setKind] = useState<StatsKind>('all')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [data, setData] = useState<StatsData | null>(null)
  const [hiddenIds, setHiddenIds] = useState<Set<string>>(() => new Set())
  const [collapsedGroups, setCollapsedGroups] = useState<Set<string>>(
    () => new Set()
  )
  const chartRef = useRef<Chart<'bar'> | null>(null)
  const chartHostRef = useRef<HTMLDivElement | null>(null)
  const tooltipCtxRef = useRef({
    series: [] as SeriesRow[],
    groupOrder: [] as string[],
    hiddenIds: new Set<string>(),
    host: null as HTMLElement | null,
  })
  tooltipCtxRef.current = {
    series: data?.series ?? [],
    groupOrder: data?.groupOrder ?? [],
    hiddenIds,
    host: chartHostRef.current,
  }

  const load = useCallback(async (r: StatsRange, a: StatsAccept, k: StatsKind) => {
    setLoading(true)
    setError(null)
    try {
      const res = await call('', 'POST', {
        service: 'dataRequestService',
        action: 'getDataRequestStats',
        params: { range: r, accept: a, kind: k },
      })
      const d = res?.data ?? res
      if (!d?.success) {
        setError(d?.error ?? '통계를 불러오지 못했습니다.')
        setData(null)
        return
      }
      const next = d.data as StatsData
      setData(next)
      setHiddenIds(new Set())
      setCollapsedGroups(new Set())
    } catch (e) {
      setError(e instanceof Error ? e.message : '통계를 불러오지 못했습니다.')
      setData(null)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    if (!open) return
    void load(range, accept, kind)
  }, [open, range, accept, kind, load])

  const colorById = useMemo(() => {
    const map = new Map<string, string>()
    if (!data) return map
    const n = data.series.length
    data.series.forEach((s, i) => {
      map.set(s.id, layerColor(i, n))
    })
    return map
  }, [data])

  const legendGroups = useMemo(() => {
    if (!data) return [] as { group: string; items: SeriesRow[] }[]
    const order =
      Array.isArray(data.groupOrder) && data.groupOrder.length > 0
        ? data.groupOrder
        : [...new Set(data.series.map((s) => s.group))]
    return order
      .map((group) => ({
        group,
        items: data.series.filter((s) => s.group === group),
      }))
      .filter((g) => g.items.length > 0)
  }, [data])

  const chartData = useMemo<ChartData<'bar'> | null>(() => {
    if (!data || data.series.length === 0) return null
    return {
      labels: data.labels,
      datasets: data.series.map((s, i) => ({
        label: s.layer,
        data: s.counts,
        backgroundColor: layerColor(i, data.series.length),
        borderWidth: 0,
        barPercentage: 0.85,
        categoryPercentage: 0.7,
        hidden: hiddenIds.has(s.id),
        ggnrStatsId: s.id,
        ggnrStatsGroup: s.group,
      })),
    }
  }, [data, hiddenIds])

  const chartOptions = useMemo<ChartOptions<'bar'>>(
    () => ({
      responsive: true,
      maintainAspectRatio: false,
      animation: false,
      plugins: {
        legend: { display: false },
        /** 단면 등에서 전역 등록된 ChartDataLabels — 막대 위 숫자 숨김 */
        datalabels: { display: false },
        tooltip: {
          enabled: false,
          mode: 'index',
          intersect: false,
          external: (ctx) =>
            renderGroupedStatsTooltip(ctx, tooltipCtxRef.current),
        },
      },
      scales: {
        x: {
          stacked: false,
          ticks: { maxRotation: 45, minRotation: 0, font: { size: 11 } },
          grid: { display: false },
        },
        y: {
          beginAtZero: true,
          ticks: {
            precision: 0,
            font: { size: 11 },
            stepSize: 1,
          },
        },
      },
    }),
    []
  )

  const toggleLayer = (id: string) => {
    setHiddenIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
    requestAnimationFrame(() => chartRef.current?.update('none'))
  }

  const toggleGroup = (items: SeriesRow[]) => {
    const ids = items.map((it) => it.id)
    const allHidden = ids.every((id) => hiddenIds.has(id))
    setHiddenIds((prev) => {
      const next = new Set(prev)
      for (const id of ids) {
        if (allHidden) next.delete(id)
        else next.add(id)
      }
      return next
    })
    requestAnimationFrame(() => chartRef.current?.update('none'))
  }

  const toggleCollapse = (group: string) => {
    setCollapsedGroups((prev) => {
      const next = new Set(prev)
      if (next.has(group)) next.delete(group)
      else next.add(group)
      return next
    })
  }

  const empty =
    !loading && !error && (!data || data.series.length === 0 || data.totalCnt === 0)

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className={cn(
          'flex h-[min(760px,84vh)] w-[min(1100px,88vw)] max-w-[calc(100%-2rem)] flex-col gap-3 overflow-hidden p-5',
          'sm:max-w-[min(1100px,88vw)]'
        )}
      >
        <DialogHeader>
          <DialogTitle>데이터 요청 통계</DialogTitle>
        </DialogHeader>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <div className="flex flex-wrap gap-1">
              {RANGE_OPTS.map((o) => (
                <button
                  key={o.id}
                  type="button"
                  onClick={() => setRange(o.id)}
                  className={cn(
                    'h-7 rounded-md border px-2.5 text-[12px]',
                    range === o.id
                      ? 'border-primary bg-primary/10 font-semibold text-foreground dark_v2:border-sky-400/70 dark_v2:bg-sky-400/15 dark_v2:text-sky-200'
                      : 'border-border text-muted-foreground hover:bg-muted'
                  )}
                >
                  {o.label}
                </button>
              ))}
            </div>
            <div
              className="flex flex-wrap items-center gap-1"
              title="승인상태 — 승인은 자동승인 포함"
            >
              <span className="shrink-0 text-[11px] text-muted-foreground">
                승인상태
              </span>
              {ACCEPT_OPTS.map((o) => (
                <button
                  key={o.id}
                  type="button"
                  onClick={() => setAccept(o.id)}
                  className={cn(
                    'h-7 rounded-md border px-2.5 text-[12px]',
                    accept === o.id
                      ? 'border-primary bg-primary/10 font-semibold text-foreground dark_v2:border-sky-400/70 dark_v2:bg-sky-400/15 dark_v2:text-sky-200'
                      : 'border-border text-muted-foreground hover:bg-muted'
                  )}
                >
                  {o.label}
                </button>
              ))}
            </div>
          </div>
          <div className="flex flex-wrap gap-1">
            {KIND_OPTS.map((o) => (
              <button
                key={o.id}
                type="button"
                onClick={() => setKind(o.id)}
                className={cn(
                  'h-7 rounded-md border px-2.5 text-[12px]',
                  kind === o.id
                    ? 'border-primary bg-primary/10 font-semibold text-foreground dark_v2:border-sky-400/70 dark_v2:bg-sky-400/15 dark_v2:text-sky-200'
                    : 'border-border text-muted-foreground hover:bg-muted'
                )}
              >
                {o.label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex min-h-0 flex-1 gap-2 overflow-hidden">
          <div
            ref={chartHostRef}
            className="relative z-0 min-h-0 min-w-0 flex-1 overflow-x-auto overflow-y-hidden rounded-md border border-border/70 bg-card"
          >
            {loading ? (
              <div className="absolute inset-0 z-[1] flex items-center justify-center gap-2 text-muted-foreground">
                <Loader2 className="h-5 w-5 animate-spin" aria-hidden />
                <span className="text-[13px]">불러오는 중…</span>
              </div>
            ) : error ? (
              <div className="absolute inset-0 z-[1] flex items-center justify-center px-4 text-center text-[13px] text-destructive">
                {error}
              </div>
            ) : empty ? (
              <div className="absolute inset-0 z-[1] flex items-center justify-center px-4 text-center text-[13px] text-muted-foreground">
                표시할 요청 이력이 없습니다.
              </div>
            ) : chartData ? (
              <div
                className="relative z-0 h-full min-h-[360px] min-w-full px-3 py-3"
                style={{
                  minWidth: Math.max(720, (data?.labels.length ?? 0) * 56),
                }}
              >
                <Bar ref={chartRef} data={chartData} options={chartOptions} />
              </div>
            ) : null}
          </div>

          {!loading && !error && data && data.series.length > 0 ? (
            <aside
              className="flex h-full min-h-0 shrink-0 flex-col overflow-hidden rounded border border-border bg-background"
              style={{ width: LEGEND_WIDTH_PX }}
              title="데이터 범례"
            >
              <div className="shrink-0 border-b-2 border-border bg-muted px-1.5 py-1 text-xs font-semibold text-muted-foreground">
                데이터 범례
              </div>
              <div className="min-h-0 flex-1 overflow-y-auto bg-background">
                {legendGroups.map((g, gi) => {
                  const collapsed = collapsedGroups.has(g.group)
                  const allHidden =
                    g.items.length > 0 &&
                    g.items.every((it) => hiddenIds.has(it.id))
                  const someVisible = g.items.some((it) => !hiddenIds.has(it.id))
                  const someHidden = g.items.some((it) => hiddenIds.has(it.id))
                  const isLast = gi === legendGroups.length - 1
                  return (
                    <div key={g.group}>
                      <div
                        className={
                          isLast
                            ? 'flex items-center gap-1 border-t border-b border-border bg-muted px-1.5 py-0.5'
                            : 'flex items-center gap-1 border-t border-border bg-muted px-1.5 py-0.5'
                        }
                      >
                        <button
                          type="button"
                          className="inline-flex h-5 w-5 shrink-0 cursor-pointer items-center justify-center rounded text-muted-foreground hover:bg-accent"
                          title={
                            collapsed
                              ? `${g.group} 펼치기`
                              : `${g.group} 접기`
                          }
                          aria-expanded={!collapsed}
                          onClick={() => toggleCollapse(g.group)}
                        >
                          {collapsed ? (
                            <ChevronRight className="h-3.5 w-3.5" aria-hidden />
                          ) : (
                            <ChevronDown className="h-3.5 w-3.5" aria-hidden />
                          )}
                        </button>
                        <span
                          className="min-w-0 flex-1 truncate text-xs font-semibold text-foreground"
                          title={g.group}
                        >
                          {g.group}
                        </span>
                        <input
                          type="checkbox"
                          className="h-3.5 w-3.5 shrink-0 cursor-pointer accent-primary"
                          checked={someVisible}
                          ref={(el) => {
                            if (el)
                              el.indeterminate = someHidden && someVisible
                          }}
                          title={
                            allHidden
                              ? `${g.group} 표시`
                              : `${g.group} 숨기기`
                          }
                          onChange={() => toggleGroup(g.items)}
                        />
                      </div>
                      {!collapsed ? (
                        <ul className="space-y-0.5 bg-background py-0.5">
                          {g.items.map((s) => {
                            const hidden = hiddenIds.has(s.id)
                            const color = colorById.get(s.id) ?? '#64748b'
                            return (
                              <li
                                key={s.id}
                                className={cn(
                                  'flex items-center gap-1.5 px-1.5 py-1 hover:bg-muted',
                                  hidden
                                    ? 'text-muted-foreground opacity-55'
                                    : 'text-foreground'
                                )}
                              >
                                <span
                                  className="inline-block h-3 w-3 shrink-0 rounded-sm border border-border/60"
                                  style={{
                                    backgroundColor: color,
                                    opacity: hidden ? 0.35 : 1,
                                  }}
                                  aria-hidden
                                />
                                <span
                                  className="min-w-0 flex-1 truncate text-xs"
                                  title={s.layer}
                                >
                                  {s.layer}
                                </span>
                                <input
                                  type="checkbox"
                                  className="h-3.5 w-3.5 shrink-0 cursor-pointer accent-primary"
                                  checked={!hidden}
                                  title={
                                    hidden
                                      ? `${s.layer} 표시`
                                      : `${s.layer} 숨기기`
                                  }
                                  onChange={() => toggleLayer(s.id)}
                                />
                              </li>
                            )
                          })}
                        </ul>
                      ) : null}
                    </div>
                  )
                })}
              </div>
            </aside>
          ) : null}
        </div>

        {data && data.totalCnt > 0 ? (
          <p className="shrink-0 text-[11px] text-muted-foreground">
            총 {data.totalCnt.toLocaleString('ko-KR')}건 · 레이어{' '}
            {data.series.length}종
          </p>
        ) : null}
      </DialogContent>
    </Dialog>
  )
}
