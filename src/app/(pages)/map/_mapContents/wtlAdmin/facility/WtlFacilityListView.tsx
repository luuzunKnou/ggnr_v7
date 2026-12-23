'use client'

import { useCallback, useEffect, useMemo, useRef, useState, type UIEvent } from 'react'
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  FileSpreadsheet,
  Loader2,
  MapPinned,
} from 'lucide-react'
import { formatDefineFieldDisplayValue } from '@/lib/defineLayerCodeDisplay'
import { cn } from '@/lib/utils'
import {
  getDefineFieldDisplayLabel,
  getRowValueByField,
  selectDefineLayerListFields,
  uniqueDefineLayerFields,
  type DefineFieldLike,
} from '../../../_mapComponents/standard/defineLayerRowUtils'
import {
  loadWtlDefineDisplayBundle,
  peekWtlDefineDisplayBundle,
  type WtlDefineDisplayBundle,
} from '../networkMap/wtlNetworkDefineDisplayCache'
import { WtlFacilityTableLoadingRow } from './WtlFacilityTableLoadingRow'
import { isSwlSystemValue, SwlSystemBadge } from '../../swlAdmin/swlSystemBadge'

export type WtlFacilityListRow = {
  id: string
  ogcFid: number | null
  name: string
  record: Record<string, unknown>
  geom: unknown | null
  tableName: string
  fieldsTable: string
  fieldsTableFallback: string | null
  relatedParentKey: string
  layerKey: string
}

export type WtlFacilityListSortDir = 'asc' | 'desc'

export type WtlFacilityListSortSpec = {
  field: string
  dir: WtlFacilityListSortDir
}

type Props = {
  rows: WtlFacilityListRow[]
  total: number
  loading: boolean
  loadingMore?: boolean
  error: string | null
  fieldsTable: string | null
  fieldsTableFallback: string | null
  selectedId: string | null
  onSelect: (row: WtlFacilityListRow | null) => void
  onScrollNearEnd?: () => void
  scrollLoadThresholdPx?: number
  /** 점용허가 목록과 동일 — thead 다중 정렬 */
  sorts?: WtlFacilityListSortSpec[]
  onToggleSort?: (field: string) => void
  onShpDownload?: () => void
  onExcelDownload?: () => void
  shpBusy?: boolean
  excelBusy?: boolean
  /** 설비관리 — 관련 시설 레이어별 건수 (footer, 레이어 한글명) */
  relatedFacilityCounts?: Array<{ label: string; total: number }> | null
  /** 목록에 보일 칸(속성 이름) — 정의 파일 없는 목업용, 상세에는 전부 나옴 */
  listFieldNames?: readonly string[]
  /** 목록에서 뺄 칸(속성 이름) — 상세에는 그대로 나옴 */
  listHiddenFieldNames?: readonly string[]
  /** 칸별 너비(px)·정렬 — 머리글 이름·속성 이름·테이블 이름(소문자, 스키마 뺌)으로 고름. 없으면 균등 너비·왼쪽 정렬 */
  listColumnStyle?: (label: string, key: string, tableName: string) => WtlFacilityListColumnStyle | undefined
  /** 머리글을 모두 이 정렬로 (칸 정렬과 별개). 없으면 칸 정렬을 따름 */
  listHeaderAlign?: 'center'
  /** 테이블별 목록 칸(속성 이름, 이 순서대로). 값이 있으면 show_list 대신 씀 */
  listFieldOrder?: (tableName: string) => readonly string[] | undefined
}
export type WtlFacilityListColumnStyle = { width?: number; align?: 'left' | 'center' | 'right' }
const ALIGN_CLASS = { left: 'text-left', center: 'text-center', right: 'text-right' } as const

function fallbackListFields(
  record: Record<string, unknown> | null,
  only?: readonly string[]
): DefineFieldLike[] {
  if (!record) return []
  // only가 있으면 그 순서대로 (#4159)
  return (only ? only.filter((k) => k in record) : Object.keys(record))
    .filter((k) => {
      const lower = k.toLowerCase()
      return lower !== 'geom' && lower !== 'geometry' && lower !== 'the_geom'
    })
    .slice(0, 6)
    .map((name, idx) => ({
      define_field_name: name,
      define_field_kor_name: name,
      define_field_idx: idx,
      define_field_show_list: true,
      define_field_show_detail: true,
      define_field_type: 'TEXT',
    }))
}

export function initialFacilityListSortDir(_field: string): WtlFacilityListSortDir {
  return 'asc'
}

export function WtlFacilityListView({
  rows,
  total,
  loading,
  loadingMore = false,
  error,
  fieldsTable,
  fieldsTableFallback,
  selectedId,
  onSelect,
  onScrollNearEnd,
  scrollLoadThresholdPx = 240,
  sorts = [],
  onToggleSort,
  onShpDownload,
  onExcelDownload,
  shpBusy = false,
  relatedFacilityCounts = null,
  excelBusy = false,
  listFieldNames,
  listHiddenFieldNames,
  listColumnStyle,
  listHeaderAlign,
  listFieldOrder,
}: Props) {
  const fieldsTableName = String(fieldsTable ?? '').trim()
  const localizeKey = `${fieldsTableName}\0${String(fieldsTableFallback ?? '').trim()}`
  const syncBundle = fieldsTableName
    ? peekWtlDefineDisplayBundle(fieldsTableName, fieldsTableFallback)
    : null
  const [asyncBundle, setAsyncBundle] = useState<{
    key: string
    bundle: WtlDefineDisplayBundle
  } | null>(null)
  const bundle =
    syncBundle ?? (asyncBundle?.key === localizeKey ? asyncBundle.bundle : null)
  /** 필드 한글명·코드 한글이 오기 전에 영문 목록이 먼저 보이지 않게 */
  const waitingLocalize = fieldsTableName.length > 0 && bundle == null
  const listScrollRef = useRef<HTMLDivElement>(null)
  /** 지도 선택 후 페이징으로 아직 안 온 행 — 이어서 받다가 스크롤 */
  const scrollTargetIdRef = useRef<string | null>(null)

  const onListScroll = useCallback(
    (e: UIEvent<HTMLDivElement>) => {
      if (!onScrollNearEnd) return
      const el = e.currentTarget
      const remain = el.scrollHeight - el.scrollTop - el.clientHeight
      if (remain < scrollLoadThresholdPx) onScrollNearEnd()
    },
    [onScrollNearEnd, scrollLoadThresholdPx]
  )

  useEffect(() => {
    if (!selectedId) {
      scrollTargetIdRef.current = null
      return
    }
    scrollTargetIdRef.current = selectedId

    const scrollToSelected = () => {
      if (scrollTargetIdRef.current !== selectedId) return
      const scroller = listScrollRef.current
      if (!scroller) return
      const el = Array.from(
        scroller.querySelectorAll<HTMLElement>('[data-facility-row]')
      ).find((node) => node.getAttribute('data-facility-row') === selectedId)
      if (!el) return
      const scrollerRect = scroller.getBoundingClientRect()
      const elRect = el.getBoundingClientRect()
      const delta =
        elRect.top + elRect.height / 2 - (scrollerRect.top + scrollerRect.height / 2)
      if (Math.abs(delta) < 4) return
      scroller.scrollBy({ top: delta, behavior: 'smooth' })
    }

    if (rows.some((r) => r.id === selectedId)) {
      scrollToSelected()
      const raf = requestAnimationFrame(() => {
        requestAnimationFrame(scrollToSelected)
      })
      return () => cancelAnimationFrame(raf)
    }
    if (loading || loadingMore || waitingLocalize) return
    if (rows.length < total) onScrollNearEnd?.()
  }, [selectedId, rows, total, loading, loadingMore, onScrollNearEnd, waitingLocalize])

  useEffect(() => {
    if (!fieldsTableName) return
    let cancelled = false
    void loadWtlDefineDisplayBundle(fieldsTableName, fieldsTableFallback).then((b) => {
      if (cancelled) return
      setAsyncBundle((prev) =>
        prev?.key === localizeKey && prev.bundle === b
          ? prev
          : { key: localizeKey, bundle: b }
      )
    })
    return () => {
      cancelled = true
    }
  }, [fieldsTableName, fieldsTableFallback, localizeKey])

  const listFields = useMemo(() => {
    if (waitingLocalize) return []
    const pick = (): DefineFieldLike[] => {
      const all = bundle?.fields ?? []
      // 테이블별 칸 지정 — 정의에 있는 칸만, 지정 순서대로 (show_list 무시)
      const norm = (t: unknown) =>
        String(t ?? '')
          .trim()
          .toLowerCase()
          .replace(/^.*\./, '')
      const order =
        listFieldOrder?.(norm(fieldsTableName)) ?? listFieldOrder?.(norm(fieldsTableFallback))
      if (order?.length && all.length > 0) {
        const byName = new Map(
          uniqueDefineLayerFields(all).map((f) => [String(f.define_field_name ?? '').trim().toLowerCase(), f])
        )
        const ordered = order
          .map((n) => byName.get(n.toLowerCase()))
          .filter((f): f is DefineFieldLike => f != null)
        if (ordered.length > 0) return ordered
      }
      const selectedFields = selectDefineLayerListFields(all)
      if (selectedFields.length > 0) return selectedFields
      if (all.length > 0) {
        return uniqueDefineLayerFields(all)
          .filter((f) => {
            const name = String(f.define_field_name ?? '')
              .trim()
              .toLowerCase()
            return name && name !== 'geom' && name !== 'ogc_fid'
          })
          .slice(0, 6)
      }
      return fallbackListFields(rows[0]?.record ?? null, listFieldNames)
    }
    const picked = pick()
    if (!listHiddenFieldNames?.length) return picked
    const hidden = new Set(listHiddenFieldNames.map((n) => n.toLowerCase()))
    return picked.filter((f) => !hidden.has(String(f.define_field_name ?? '').trim().toLowerCase()))
  }, [bundle, rows, waitingLocalize, listFieldNames, listHiddenFieldNames, listFieldOrder, fieldsTableName, fieldsTableFallback])
  /** 칸별 너비·정렬 (listFields 순서) */
  const colStyles = useMemo(() => {
    const table = String(fieldsTableName || fieldsTableFallback || '')
      .trim()
      .toLowerCase()
      .replace(/^.*\./, '')
    return listFields.map((f) => {
      const key = String(f.define_field_name ?? '').trim()
      return listColumnStyle?.(getDefineFieldDisplayLabel(key, f.define_field_kor_name), key, table)
    })
  }, [listFields, listColumnStyle, fieldsTableName, fieldsTableFallback])

  const codesByField = bundle?.codesByField ?? {}
  const colCount = Math.max(1, listFields.length)
  const showLocalizeLoading = waitingLocalize && error == null
  const showInitialLoading = !showLocalizeLoading && loading && rows.length === 0
  const showTable =
    showLocalizeLoading ||
    showInitialLoading ||
    error != null ||
    listFields.length > 0 ||
    rows.length > 0
  const sortEnabled = typeof onToggleSort === 'function'

  const listCountText = showLocalizeLoading || showInitialLoading
    ? '조회 중…'
    : loading && rows.length > 0
      ? `${rows.length} / ${total}건 · 조회 중…`
      : loadingMore
        ? `${rows.length} / ${total}건 · 추가 조회 중…`
        : rows.length < total
          ? `${rows.length} / ${total}건`
          : `${total}건`
  const relatedFacilityText =
    Array.isArray(relatedFacilityCounts) && relatedFacilityCounts.length > 0
      ? relatedFacilityCounts
          .map((c) => `${c.label} ${c.total}건`)
          .join(' · ')
      : ''
  const footerText = relatedFacilityText
    ? `${listCountText} · ${relatedFacilityText}`
    : listCountText

  return (
    <div className="standard-list-body">
      <div ref={listScrollRef} className="standard-list-scroll" onScroll={onListScroll}>
        {showLocalizeLoading ? (
          <div className="standard-table-loading-cell">
            <span className="inline-flex items-center justify-center gap-2">
              <Loader2 className="h-4 w-4 shrink-0 animate-spin" aria-hidden />
              불러오는 중…
            </span>
          </div>
        ) : !showTable ? (
          <p className="standard-table-empty">표시할 필드가 없습니다.</p>
        ) : (
          <table className="standard-list-table">
            <thead className="standard-table-thead">
              <tr>
                {listFields.length > 0 ? (
                  listFields.map((f, i) => {
                    const key = String(f.define_field_name ?? '').trim()
                    const label = getDefineFieldDisplayLabel(key, f.define_field_kor_name)
                    const sortIdx = key
                      ? sorts.findIndex((s) => s.field.toLowerCase() === key.toLowerCase())
                      : -1
                    const active = sortIdx >= 0
                    const sortDir = active ? sorts[sortIdx]!.dir : null
                    const Icon = !active
                      ? ArrowUpDown
                      : sortDir === 'asc'
                        ? ArrowUp
                        : ArrowDown
                    const initial = initialFacilityListSortDir(key)
                    const colStyle = colStyles[i]
                    const headAlign = listHeaderAlign ?? colStyle?.align
                    return (
                      <th
                        key={key || `h-${i}`}
                        className={cn(
                          'standard-table-th standard-table-th-left max-w-none',
                          key === '계통' && 'w-[56px]',
                          headAlign && ALIGN_CLASS[headAlign]
                        )}
                        style={colStyle?.width ? { width: colStyle.width } : undefined}
                        title={label}
                      >
                        {sortEnabled && key ? (
                          <button
                            type="button"
                            onClick={() => onToggleSort(key)}
                            className={cn(
                              'standard-sort-button max-w-none whitespace-nowrap',
                              listHeaderAlign === 'center'
                                ? 'standard-sort-button-center'
                                : 'standard-sort-button-left',
                              active && 'standard-sort-button-active'
                            )}
                            title={
                              !active
                                ? `${label} 정렬 추가`
                                : sortDir === initial
                                  ? `${label} 방향 바꾸기`
                                  : `${label} 정렬 해제`
                            }
                          >
                            <span className="truncate">{label}</span>
                            <Icon className="h-3 w-3 shrink-0 opacity-70" aria-hidden />
                          </button>
                        ) : (
                          label
                        )}
                      </th>
                    )
                  })
                ) : (
                  <th className="standard-table-th standard-table-th-left">—</th>
                )}
              </tr>
            </thead>
            <tbody>
              {showInitialLoading ? (
                <WtlFacilityTableLoadingRow colSpan={colCount} />
              ) : error ? (
                <tr>
                  <td colSpan={colCount} className="standard-table-empty text-destructive">
                    {error}
                  </td>
                </tr>
              ) : rows.length === 0 ? (
                <tr>
                  <td colSpan={colCount} className="standard-table-empty">
                    조회된 시설이 없습니다.
                  </td>
                </tr>
              ) : listFields.length === 0 ? (
                <tr>
                  <td colSpan={colCount} className="standard-table-empty">
                    표시할 필드가 없습니다.
                  </td>
                </tr>
              ) : (
                rows.map((row) => (
                  <tr
                    key={row.id}
                    data-facility-row={row.id}
                    className={cn(
                      'standard-list-row cursor-pointer',
                      selectedId === row.id && 'standard-list-row-selected'
                    )}
                    onClick={() => onSelect(row)}
                  >
                    {listFields.map((f, fi) => {
                      const key = String(f.define_field_name ?? '').trim()
                      const raw = getRowValueByField(row.record, key)
                      const value = formatDefineFieldDisplayValue(
                        raw,
                        f.define_field_type,
                        codesByField[key.toLowerCase()],
                        '—'
                      )
                      return (
                        <td
                          key={`${row.id}-${key || fi}`}
                          className={cn(
                            'standard-table-td-compact',
                            colStyles[fi]?.align && ALIGN_CLASS[colStyles[fi]!.align!]
                          )}
                          title={value}
                        >
                          {key === '계통' && isSwlSystemValue(raw) ? (
                            <SwlSystemBadge value={raw} />
                          ) : (
                            value
                          )}
                        </td>
                      )
                    })}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        )}
      </div>
      <div className="standard-list-footer flex items-center justify-between gap-2">
        <span className="shrink-0 tabular-nums">{footerText}</span>
        <div className="flex min-w-0 items-center gap-1">
          {onShpDownload ? (
            <button
              type="button"
              title={shpBusy ? 'SHP 다운로드 중…' : 'SHP 다운로드'}
              aria-label="SHP 다운로드"
              aria-busy={shpBusy}
              disabled={shpBusy || total === 0}
              onClick={onShpDownload}
              className="inline-flex h-7 cursor-pointer items-center gap-1 rounded border border-border bg-background px-1.5 text-[11px] font-medium text-muted-foreground hover:bg-muted/50 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <MapPinned className="h-3.5 w-3.5 shrink-0" aria-hidden />
              <span className="relative inline-flex items-center justify-center">
                <span className={cn(shpBusy && 'invisible')} aria-hidden={shpBusy}>
                  SHP 다운로드
                </span>
                {shpBusy ? (
                  <Loader2
                    className="absolute h-3.5 w-3.5 animate-spin"
                    strokeWidth={2}
                    aria-hidden
                  />
                ) : null}
              </span>
            </button>
          ) : null}
          {onExcelDownload ? (
            <button
              type="button"
              title={excelBusy ? '엑셀 다운로드 중…' : '엑셀 다운로드'}
              aria-label="엑셀 다운로드"
              aria-busy={excelBusy}
              disabled={excelBusy || total === 0}
              onClick={onExcelDownload}
              className="inline-flex h-7 cursor-pointer items-center gap-1 rounded border border-border bg-background px-1.5 text-[11px] font-medium text-muted-foreground hover:bg-muted/50 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <FileSpreadsheet className="h-3.5 w-3.5 shrink-0" aria-hidden />
              <span className="relative inline-flex items-center justify-center">
                <span
                  className={cn(excelBusy && 'invisible')}
                  aria-hidden={excelBusy}
                >
                  엑셀 다운로드
                </span>
                {excelBusy ? (
                  <Loader2
                    className="absolute h-3.5 w-3.5 animate-spin"
                    strokeWidth={2}
                    aria-hidden
                  />
                ) : null}
              </span>
            </button>
          ) : null}
        </div>
      </div>
    </div>
  )
}
