'use client'

import { useEffect, useMemo, useState } from 'react'
import { Check, ChevronRight, FileText, Search, X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { MapSideListPanel } from '../../_mapComponents/MapSideListPanel'
import {
  defaultFiles,
  defaultHistory,
  swlSectionBySerEng,
  swlTone,
  type SwlScreen,
} from './swlAdminMenu'

const LIST_DEFAULT = 760
const LIST_MIN = 560
const LIST_MAX = 1100
const DETAIL_DEFAULT = 400
const DETAIL_MIN = 320
const DETAIL_MAX = 640

const btn =
  'inline-flex h-7 items-center gap-1 rounded border border-border bg-background px-2 text-[11px] font-medium text-foreground/90 hover:bg-muted/50'
const btnPrimary =
  'inline-flex h-7 items-center gap-1 rounded border border-primary bg-primary px-2 text-[11px] font-medium text-white hover:bg-primary/90'

function Badge({ text }: { text: string }) {
  const tone = swlTone(text)
  if (!tone) return <span>{text}</span>
  return (
    <span
      className={cn(
        'inline-flex items-center rounded px-1.5 py-0.5 text-[10px] font-semibold',
        tone === 'ok' && 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300',
        tone === 'warn' && 'bg-amber-50 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300',
        tone === 'bad' && 'bg-rose-50 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300'
      )}
    >
      {text}
    </span>
  )
}

type Props = {
  serEng: string
  leftOffsetPx: number
  onTotalWidthChange: (width: number) => void
  onClose: () => void
}

/** 하수행정 시안 화면 — 왼쪽 기능 목록, 오른쪽 목록, 행 선택 시 상세. 목업 데이터, 저장 없음 */
export function SwlAdminWorkspace({ serEng, leftOffsetPx, onTotalWidthChange, onClose }: Props) {
  const section = swlSectionBySerEng(serEng)
  const screens = section?.screens ?? []
  const [listWidth, setListWidth] = useState(LIST_DEFAULT)
  const [detailWidth, setDetailWidth] = useState(DETAIL_DEFAULT)
  const [screenId, setScreenId] = useState(screens[0]?.id ?? '')
  const [filter, setFilter] = useState<string | null>(null)
  const [keyword, setKeyword] = useState('')
  const [rowIndex, setRowIndex] = useState<number | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  useEffect(() => {
    setScreenId(swlSectionBySerEng(serEng)?.screens[0]?.id ?? '')
    setFilter(null)
    setKeyword('')
    setRowIndex(null)
    setNotice(null)
  }, [serEng])

  const screen: SwlScreen | undefined = screens.find((s) => s.id === screenId) ?? screens[0]
  const detailOpen = rowIndex != null && screen != null
  const total = listWidth + (detailOpen ? detailWidth : 0)

  useEffect(() => {
    onTotalWidthChange(total)
  }, [total, onTotalWidthChange])

  useEffect(() => {
    return () => onTotalWidthChange(0)
  }, [onTotalWidthChange])

  const rows = useMemo(() => {
    if (!screen) return []
    const q = keyword.trim()
    return screen.rows
      .map((cells, index) => ({ cells, index }))
      .filter(({ cells }) => !filter || screen.filterCol == null || cells[screen.filterCol] === filter)
      .filter(({ cells }) => !q || cells.some((c) => c.includes(q)))
  }, [screen, filter, keyword])

  const filterCounts = useMemo(() => {
    const m = new Map<string, number>()
    if (!screen?.filters || screen.filterCol == null) return m
    for (const f of screen.filters) m.set(f, 0)
    for (const r of screen.rows) {
      const v = r[screen.filterCol]
      if (m.has(v)) m.set(v, (m.get(v) ?? 0) + 1)
    }
    return m
  }, [screen])

  const pickScreen = (id: string) => {
    setScreenId(id)
    setFilter(null)
    setKeyword('')
    setRowIndex(null)
    setNotice(null)
  }

  const act = (name: string) => setNotice(`'${name}'은(는) 시안 동작입니다. 서버에는 저장하지 않습니다.`)

  if (!section || !screen) return null
  const row = rowIndex == null ? null : (screen.rows[rowIndex] ?? null)
  const maxBar = Math.max(1, ...(screen.bars ?? []).map((b) => b.value))

  return (
    <>
      <div className="pointer-events-auto shrink-0">
        <MapSideListPanel
          width={listWidth}
          minWidth={LIST_MIN}
          maxWidth={LIST_MAX}
          leftOffsetPx={leftOffsetPx}
          onWidthChange={setListWidth}
          contentClassName="overflow-hidden"
        >
          <div className="standard-panel-root">
            <div className="standard-panel-header">
              <span className="standard-panel-title">{section.label}</span>
              <button type="button" className="standard-panel-close" onClick={onClose} aria-label="닫기">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="flex min-h-0 flex-1">
              <nav className="w-[150px] shrink-0 overflow-y-auto border-r border-border bg-muted/30 py-1">
                {screens.map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => pickScreen(s.id)}
                    className={cn(
                      'flex w-full items-center justify-between gap-1 px-2.5 py-2 text-left text-[12px] leading-tight',
                      s.id === screen.id
                        ? 'bg-background font-semibold text-primary shadow-[inset_3px_0_0_0_hsl(var(--primary))]'
                        : 'text-foreground/80 hover:bg-background/70'
                    )}
                  >
                    <span>{s.label}</span>
                    {s.id === screen.id && <ChevronRight className="h-3 w-3 shrink-0" aria-hidden />}
                  </button>
                ))}
              </nav>

              <div className="flex min-w-0 flex-1 flex-col">
                <div className="shrink-0 space-y-2 border-b border-border px-3 py-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-[13px] font-semibold text-foreground">{screen.label}</div>
                      <p className="mt-0.5 text-[11px] leading-snug text-muted-foreground">{screen.blurb}</p>
                    </div>
                    {screen.actions && screen.actions.length > 0 && (
                      <div className="flex shrink-0 flex-wrap justify-end gap-1">
                        {screen.actions.map((a, i) => (
                          <button key={a} type="button" className={i === 0 ? btnPrimary : btn} onClick={() => act(a)}>
                            {a}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>

                  {screen.kpis && screen.kpis.length > 0 && (
                    <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
                      {screen.kpis.map((k) => (
                        <div key={k.label} className="rounded-md border border-border bg-background px-2.5 py-1.5">
                          <div className="text-[10px] text-muted-foreground">{k.label}</div>
                          <div className="text-[15px] font-bold leading-tight text-foreground">{k.value}</div>
                          {k.hint && <div className="truncate text-[10px] text-muted-foreground">{k.hint}</div>}
                        </div>
                      ))}
                    </div>
                  )}

                  {screen.steps && screen.steps.length > 0 && (
                    <ol className="flex items-stretch gap-1">
                      {screen.steps.map((st, i) => (
                        <li
                          key={st.title}
                          className={cn(
                            'flex min-w-0 flex-1 items-start gap-1.5 rounded-md border px-2 py-1.5',
                            st.state === 'done' && 'border-emerald-200 bg-emerald-50/60 dark:border-emerald-500/30 dark:bg-emerald-500/10',
                            st.state === 'now' && 'border-primary bg-primary/5',
                            st.state === 'wait' && 'border-border bg-background'
                          )}
                        >
                          <span
                            className={cn(
                              'mt-px flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-[9px] font-bold',
                              st.state === 'done' && 'bg-emerald-500 text-white',
                              st.state === 'now' && 'bg-primary text-white',
                              st.state === 'wait' && 'bg-muted text-muted-foreground'
                            )}
                          >
                            {st.state === 'done' ? <Check className="h-2.5 w-2.5" /> : i + 1}
                          </span>
                          <span className="min-w-0">
                            <span className="block truncate text-[11px] font-semibold text-foreground">{st.title}</span>
                            <span className="block truncate text-[10px] text-muted-foreground">{st.desc}</span>
                          </span>
                        </li>
                      ))}
                    </ol>
                  )}

                  {screen.bars && screen.bars.length > 0 && (
                    <div className="space-y-1 rounded-md border border-border bg-background px-2.5 py-2">
                      {screen.bars.map((b) => (
                        <div key={b.label} className="grid grid-cols-[96px_minmax(0,1fr)_96px] items-center gap-2">
                          <span className="truncate text-[11px] text-foreground/80">{b.label}</span>
                          <span className="h-2 overflow-hidden rounded-full bg-muted">
                            <span
                              className="block h-full rounded-full bg-primary/80 transition-[width] duration-700"
                              style={{ width: `${Math.max(2, (b.value / maxBar) * 100)}%` }}
                            />
                          </span>
                          <span className="truncate text-right text-[11px] text-muted-foreground">{b.text}</span>
                        </div>
                      ))}
                    </div>
                  )}

                  {screen.filters && screen.filters.length > 0 && (
                    <div className="standard-filter-chips">
                      <button
                        type="button"
                        className={cn('standard-filter-chip', filter == null && 'standard-filter-chip-active')}
                        onClick={() => setFilter(null)}
                      >
                        전체 {screen.rows.length}
                      </button>
                      {screen.filters.map((f) => (
                        <button
                          key={f}
                          type="button"
                          className={cn('standard-filter-chip', filter === f && 'standard-filter-chip-active')}
                          onClick={() => setFilter(filter === f ? null : f)}
                        >
                          {f} {filterCounts.get(f) ?? 0}
                        </button>
                      ))}
                    </div>
                  )}

                  <div className="standard-search-wrap">
                    <Search className="standard-search-icon" />
                    <input
                      type="search"
                      value={keyword}
                      onChange={(e) => setKeyword(e.target.value)}
                      placeholder="검색"
                      className="standard-search-input"
                    />
                  </div>
                  {notice && <p className="text-[11px] text-primary">{notice}</p>}
                </div>

                <div className="standard-list-body">
                  <div className="standard-list-scroll">
                    <table className="standard-list-table min-w-[560px]">
                      <thead className="standard-table-thead">
                        <tr>
                          {screen.columns.map((col) => (
                            <th key={col} className="standard-table-th standard-table-th-left">
                              <span className="truncate">{col}</span>
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {rows.length === 0 ? (
                          <tr>
                            <td className="standard-table-empty" colSpan={screen.columns.length}>
                              조회된 항목이 없습니다.
                            </td>
                          </tr>
                        ) : (
                          rows.map(({ cells, index }) => (
                            <tr
                              key={`${screen.id}-${index}`}
                              className={cn('standard-list-row', rowIndex === index && 'standard-list-row-selected')}
                              onClick={() => {
                                setRowIndex(index)
                                setNotice(null)
                              }}
                            >
                              {cells.map((cell, i) => (
                                <td key={String(i)} className="standard-table-td-text">
                                  <Badge text={cell} />
                                </td>
                              ))}
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                  <div className="standard-list-footer">{rows.length.toLocaleString()}건</div>
                </div>
              </div>
            </div>
          </div>
        </MapSideListPanel>
      </div>

      {detailOpen && row && (
        <div className="pointer-events-auto shrink-0">
          <MapSideListPanel
            width={detailWidth}
            minWidth={DETAIL_MIN}
            maxWidth={DETAIL_MAX}
            leftOffsetPx={leftOffsetPx + listWidth}
            onWidthChange={setDetailWidth}
            contentClassName="overflow-hidden"
          >
            <SwlDetail
              key={`${screen.id}-${rowIndex}`}
              screen={screen}
              row={row}
              onAct={act}
              onClose={() => setRowIndex(null)}
            />
          </MapSideListPanel>
        </div>
      )}
    </>
  )
}

function SwlDetail({
  screen,
  row,
  onAct,
  onClose,
}: {
  screen: SwlScreen
  row: string[]
  onAct: (name: string) => void
  onClose: () => void
}) {
  const [tab, setTab] = useState<'base' | 'history' | 'files'>('base')
  const [editing, setEditing] = useState(false)
  const base: [string, string][] = [...screen.columns.map((c, i) => [c, row[i] ?? ''] as [string, string]), ...(screen.detail?.(row) ?? [])]
  const history = screen.history?.(row) ?? defaultHistory(row)
  const files = defaultFiles(row)

  return (
    <div className="standard-panel-root">
      <div className="standard-panel-header">
        <span className="standard-panel-title truncate">{row[0]}</span>
        <button type="button" className="standard-panel-close" onClick={onClose} aria-label="닫기">
          <X className="h-4 w-4" />
        </button>
      </div>
      <div className="standard-filter-section">
        <div className="standard-filter-chips">
          {(
            [
              ['base', '기본정보'],
              ['history', '처리 이력'],
              ['files', '첨부'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              className={cn('standard-filter-chip', tab === id && 'standard-filter-chip-active')}
              onClick={() => setTab(id)}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      <div className="standard-detail-scroll">
        {tab === 'base' && (
          <div className="standard-detail-attr-table">
            {base.map(([label, value]) => (
              <div key={label} className="contents">
                <div className="standard-detail-attr-label standard-detail-attr-cell-border">{label}</div>
                <div className="standard-detail-attr-value standard-detail-attr-cell-border">
                  {editing ? (
                    <input className="standard-detail-input w-full" defaultValue={value} />
                  ) : (
                    <span className="text-foreground">{value ? <Badge text={value} /> : '—'}</span>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
        {tab === 'history' && (
          <ol className="relative ml-1.5 space-y-3 border-l border-border pl-3">
            {history.map(([date, text]) => (
              <li key={`${date}-${text}`} className="relative">
                <span className="absolute -left-[17px] top-1 h-2 w-2 rounded-full bg-primary" />
                <div className="text-[10px] text-muted-foreground">{date}</div>
                <div className="text-[12px] text-foreground">{text}</div>
              </li>
            ))}
          </ol>
        )}
        {tab === 'files' && (
          <ul className="divide-y divide-border overflow-hidden rounded border border-border">
            {files.map(([name, size]) => (
              <li key={name} className="flex items-center justify-between gap-2 bg-background px-2.5 py-2">
                <span className="flex min-w-0 items-center gap-1.5 text-[12px] text-foreground">
                  <FileText className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                  <span className="truncate">{name}</span>
                </span>
                <span className="shrink-0 text-[11px] text-muted-foreground">{size}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
      <div className="standard-detail-edit-footer">
        {editing ? (
          <>
            <button type="button" className={btn} onClick={() => setEditing(false)}>
              취소
            </button>
            <button
              type="button"
              className={btnPrimary}
              onClick={() => {
                setEditing(false)
                onAct('저장')
              }}
            >
              저장
            </button>
          </>
        ) : (
          <>
            <button type="button" className={btn} onClick={() => onAct('지도에서 보기')}>
              지도에서 보기
            </button>
            <button type="button" className={btn} onClick={() => setEditing(true)}>
              수정
            </button>
          </>
        )}
      </div>
    </div>
  )
}
