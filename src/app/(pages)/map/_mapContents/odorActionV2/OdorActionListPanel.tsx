'use client'

import { useMemo, useState, type ReactNode } from 'react'
import {
  formatAlertTime,
  odorComplaintStatusLabel,
  type OdorComplaintLinkMock,
  type OdorComplaintStatus,
} from '@/app/(pages)/(index)/odorPhV2/odorPhDashboardMock'
import { Input } from '@/app/shadcnComponents/ui/input'
import { Button } from '@/app/shadcnComponents/ui/button'
import { getStateStyle as getStateStyleBase } from '@/app/(pages)/map/_mapComponents/complaint/state-options'
import { cn } from '@/lib/utils'
import { ListPaginationBar } from '@/app/(pages)/map/_mapComponents/ListPaginationBar'
import { ODOR_ACTION_TYPE_OPTIONS } from './odorActionConfig'
import {
  Calendar,
  CheckCircle2,
  ChevronRight,
  CircleDot,
  ClipboardCheck,
  ClipboardList,
  Clock,
  MapPin,
  Plus,
  Search,
  User,
  Wrench,
  X,
} from 'lucide-react'

/** 한 페이지에 보여줄 건수 */
const PAGE_SIZE = 7
type StatusFilter = 'all' | OdorComplaintStatus

const STATUS_FILTERS: { key: StatusFilter; label: string }[] = [
  { key: 'all', label: '전체' },
  { key: '접수', label: '접수' },
  { key: '처리중', label: '처리중' },
  { key: '지연', label: '지연' },
  { key: '완료', label: '완료' },
]

type TypeFilter = 'all' | (typeof ODOR_ACTION_TYPE_OPTIONS)[number]
const TYPE_CARD_HEX: Record<TypeFilter, string> = {
  /** 전체 — 글자색(테마별 자동). 상태 필터의 «전체» 활성 버튼(bg-foreground)과 같은 색 */
  all: 'var(--foreground)',
  '민원 조치': '#8b5cf6',
  '현장 조사': '#ec4899',
}
const STATUS_SORT: Record<OdorComplaintStatus, number> = {
  지연: 0,
  접수: 1,
  처리중: 2,
  완료: 3,
}

function getStateStyle(state: string) {
  const style = getStateStyleBase(state)
  const iconMap: Record<string, ReactNode> = {
    접수: <ClipboardList className="h-3 w-3 text-[#1D6AE3] dark:text-blue-300" />,
    처리중: <Wrench className="h-3 w-3 text-orange-600 dark:text-orange-300" />,
    지연: <Clock className="h-3 w-3 text-red-600 dark:text-red-300" />,
    완료: <CheckCircle2 className="h-3 w-3 text-green-600 dark:text-green-300" />,
  }
  return {
    ...style,
    icon: iconMap[state] ?? <CircleDot className="h-3 w-3 text-muted-foreground" />,
  }
}

type Props = {
  items: OdorComplaintLinkMock[]
  selectedId: string | null
  onSelect: (id: string) => void
  onAdd: () => void
  onClose?: () => void
}

/** 좌측 사이드 — 조치내역 목록 (민원 관리와 동일 형태) */
export function OdorActionListPanel({
  items,
  selectedId,
  onSelect,
  onAdd,
  onClose,
}: Props) {
  const [searchQuery, setSearchQuery] = useState('')
  const [filter, setFilter] = useState<StatusFilter>('all')
  const [typeFilter, setTypeFilter] = useState<TypeFilter>('all')
  /** 구분 카드 — 검색어와 무관한 전체 건수 */
  const typeCards = useMemo(
    () =>
      [{ key: 'all' as TypeFilter, label: '전체' }, ...ODOR_ACTION_TYPE_OPTIONS.map((t) => ({ key: t as TypeFilter, label: t }))].map((o) => ({
        ...o,
        hex: TYPE_CARD_HEX[o.key],
        count: o.key === 'all' ? items.length : items.filter((c) => c.type === o.key).length,
      })),
    [items]
  )

  const rows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    let list = [...items]

    if (filter !== 'all') list = list.filter((c) => c.status === filter)
    if (typeFilter !== 'all') list = list.filter((c) => c.type === typeFilter)

    if (q) {
      list = list.filter((c) => {
        const hay = [
          c.id,
          c.title,
          c.emdNm,
          c.complainant ?? '',
          c.locationNote ?? '',
          c.sensorLabel ?? '',
          c.content ?? '',
          c.type ?? '',
        ]
          .join(' ')
          .toLowerCase()
        return hay.includes(q)
      })
    }

    return list.sort((a, b) => {
      const as = STATUS_SORT[a.status] ?? 9
      const bs = STATUS_SORT[b.status] ?? 9
      if (as !== bs) return as - bs
      return new Date(b.receivedAt).getTime() - new Date(a.receivedAt).getTime()
    })
  }, [items, filter, typeFilter, searchQuery])
  /**
   * 페이지 — 필터·검색이 바뀌면 1쪽으로, 선택(목록·지도)이 바뀌면 그 항목이 있는 쪽으로 이동.
   * (effect 없이 파생값으로 계산)
   */
  const filterKey = `${filter}|${typeFilter}|${searchQuery}`
  const [pageState, setPageState] = useState<{ key: string; sel: string | null; page: number }>({
    key: '',
    sel: null,
    page: 1,
  })
  const pageCount = Math.max(1, Math.ceil(rows.length / PAGE_SIZE))
  let page = pageState.key === filterKey ? pageState.page : 1
  if (selectedId && selectedId !== pageState.sel) {
    const idx = rows.findIndex((r) => r.id === selectedId)
    if (idx >= 0) page = Math.floor(idx / PAGE_SIZE) + 1
  }
  page = Math.min(Math.max(1, page), pageCount)
  const pagedRows = rows.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE)
  const changePage = (next: number) =>
    setPageState({ key: filterKey, sel: selectedId, page: next })

  return (
    <div className="flex h-full min-h-0 flex-col bg-zinc-100 dark:bg-background">
      <div className="flex-shrink-0 border-b border-zinc-300 bg-white dark:border-border dark:bg-transparent">
        {/* 타이틀 행: V2 메뉴 공통 높이 40px(h-10) */}
        <div className="flex h-10 items-center justify-between px-3">
          <div className="flex h-full items-center">
            <div className="flex h-8 w-7 shrink-0 items-center justify-start pl-1">
              <ClipboardCheck className="h-4 w-4 text-primary/80" />
            </div>
            {/* 제목과 건수를 한 줄로 — 40px 행에 두 줄은 비좁다 */}
            <div className="flex min-w-0 items-baseline gap-1.5">
              <h1 className="truncate text-[13px] font-semibold text-foreground/90">조치내역</h1>
            </div>
          </div>
          <div className="flex h-full items-center gap-1">
            <Button
              size="sm"
              className="h-[26px] min-h-[26px] gap-1 rounded-lg border border-border bg-muted/50 px-2.5 text-[12px] font-light text-muted-foreground hover:border-primary hover:bg-primary/15 hover:text-primary"
              onClick={onAdd}
            >
              <Plus className="h-3 w-3" />
              조치 추가
            </Button>
            {onClose ? (
              <button
                type="button"
                onClick={onClose}
                className="shrink-0 rounded p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                title="닫기"
                aria-label="닫기"
              >
                <X className="h-4 w-4" />
              </button>
            ) : null}
          </div>
        </div>

        <div className="px-3 pb-2">
          <div className="relative">
            <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
            <Input
              placeholder="제목, 유형, 주소 검색..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="h-8 rounded-lg border-border bg-background pl-8 text-xs shadow-xs focus:border-primary"
            />
          </div>
        </div>

        <div className="px-3 pb-2">
          <div className="grid gap-1.5" style={{ gridTemplateColumns: 'repeat(3, minmax(0, 1fr))' }}>
            {typeCards.map((c) => {
              const isActive = typeFilter === c.key
              return (
                <button
                  key={c.key}
                  type="button"
                  aria-pressed={isActive}
                  title={`${c.label} ${c.count}건`}
                  onClick={() => setTypeFilter(isActive ? 'all' : c.key)}
                  className={cn(
                    'relative overflow-hidden rounded-md border px-2 py-1.5 text-left transition-colors',
                    isActive
                      ? 'border-primary/50 bg-primary/10 ring-1 ring-primary/40'
                      : 'border-border bg-card hover:bg-muted/40'
                  )}
                >
                  <span aria-hidden className="absolute inset-x-0 top-0 h-1" style={{ backgroundColor: c.hex }} />
                  <div className="truncate text-[12px] text-muted-foreground">{c.label}</div>
                  <div className="text-base font-extrabold tabular-nums text-foreground">{c.count}</div>
                </button>
              )
            })}
          </div>
        </div>
        <div className="px-3 pb-2">
          <div className="flex flex-wrap gap-1.5">
            {STATUS_FILTERS.map((opt) => {
              const isActive = filter === opt.key
              const stateStyle = opt.key !== 'all' ? getStateStyle(opt.key) : null
              return (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() => setFilter(opt.key)}
                  className={cn(
                    'inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-normal transition-colors',
                    isActive && opt.key === 'all'
                      ? 'border-transparent bg-foreground text-background'
                      : null,
                    isActive && stateStyle
                      ? `${stateStyle.bg} ${stateStyle.text} ${stateStyle.border}`
                      : null,
                    !isActive
                      ? 'border-transparent bg-muted text-muted-foreground hover:bg-muted/80'
                      : null
                  )}
                >
                  {stateStyle?.icon}
                  {opt.label}
                </button>
              )
            })}
          </div>
        </div>
      </div>

      <div className="!mr-0 min-h-0 flex-1 overflow-y-auto scrollbar-thin ![scrollbar-width:auto] ![scrollbar-color:auto] [&::-webkit-scrollbar]:!w-[3px]">
        <div className="flex flex-col gap-2 py-3 pl-3 pr-3">
          {rows.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-16 text-muted-foreground/80">
              <Search className="mb-3 h-10 w-10 opacity-25" />
              <p className="text-sm font-medium text-foreground/70">검색 결과가 없습니다</p>
              <p className="mt-1 text-xs">다른 검색어를 입력해보세요</p>
            </div>
          ) : (
            pagedRows.map((c) => {
              const selected = selectedId === c.id
              const stateStyle = getStateStyle(c.status)
              const dateLabel = formatAlertTime(c.receivedAt).slice(0, 10)
              const address = c.locationNote || c.emdNm || '-'

              return (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => onSelect(c.id)}
                  className={cn(
                    'w-full rounded-lg border px-3 py-2 text-left transition-colors',
                    /* 관제 지점·경보 목록과 동일 — 선택 시 좌측 3px 띠(inset, 레이아웃 이동 없음) + 배경 */
                    selected
                      ? 'border-primary/30 bg-primary/11 shadow-[inset_3px_0_0_var(--primary)] hover:bg-primary/14 dark:border-primary/50 dark:bg-primary/20 dark:hover:bg-primary/25'
                      : 'border-zinc-300 bg-white shadow-sm hover:border-zinc-400 hover:bg-zinc-50 dark:border-border/80 dark:bg-card dark:shadow-none dark:hover:border-border dark:hover:bg-muted/20'
                  )}
                >
                  <div className="flex items-center gap-2">
                  <div className="flex min-w-0 flex-1 flex-col gap-1">
                    <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground/90">
                      <div className="flex min-w-0 flex-1 items-center gap-2.5 overflow-hidden">
                        <span
                          className={cn(
                            'inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium',
                            stateStyle.bg,
                            stateStyle.text,
                            stateStyle.border
                          )}
                        >
                          {stateStyle.icon}
                          {odorComplaintStatusLabel(c.status)}
                        </span>
                        <span className="inline-flex shrink-0 items-center gap-1 text-[11px]">
                          <User className="h-3 w-3" />
                          <span className="max-w-[4rem] truncate">
                            {c.complainant || '-'}
                          </span>
                        </span>
                        <span className="inline-flex shrink-0 items-center gap-1 text-[11px]">
                          <Calendar className="h-3 w-3" />
                          {dateLabel || '-'}
                        </span>
                      </div>
                    </div>
                    <div className="flex min-w-0 items-center gap-1.5 overflow-hidden text-[11px] leading-snug">
                      <MapPin className="h-3 w-3 shrink-0 text-muted-foreground/90" />
                      <span className="shrink-0 text-muted-foreground/90">{address}</span>
                      <span className="shrink-0 text-muted-foreground/35" aria-hidden>
                        ·
                      </span>
                      <span className="min-w-0 flex-1 truncate text-foreground/90">
                        {c.title || c.content || '-'}
                      </span>
                    </div>
                    {c.type || c.sensorLabel ? (
                      <div className="mt-0.5 flex flex-wrap gap-1">
                        {c.type ? (
                          <span className="inline-flex items-center rounded border border-border bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">
                            #{c.type}
                          </span>
                        ) : null}
                        {c.sensorLabel ? (
                          <span className="inline-flex items-center rounded border border-border bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">
                            #{c.sensorLabel}
                          </span>
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                  <ChevronRight
                    className={cn(
                      'h-4 w-4 shrink-0 transition-colors',
                      selected ? 'text-primary/80' : 'text-muted-foreground/40'
                    )}
                  />
                  </div>
                </button>
              )
            })
          )}
        </div>
      </div>
      {rows.length > 0 ? (
        <ListPaginationBar
          page={page}
          pageCount={pageCount}
          onPageChange={changePage}
          className="justify-center gap-3"
        />
      ) : null}
    </div>
  )
}
