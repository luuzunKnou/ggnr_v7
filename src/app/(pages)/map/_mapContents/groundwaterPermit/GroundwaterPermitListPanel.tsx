'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Search, X } from 'lucide-react'
import { SortArrowDown, SortArrowUp, SortArrowUpDown } from '../../_mapComponents/SortArrowIcons'
import { call } from '@/lib/api'
import { cn } from '@/lib/utils'
import {
  groundwaterPermitStatusClass,
  type GroundwaterPermitStatusCode,
} from '@/lib/groundwaterPermitStatus'
import { useMapContext } from '../../_mapComponents/MapContext'
import {
  setGroundwaterPermitHighlightFit,
  useGroundwaterPermitMapHighlight,
} from './useGroundwaterPermitMapHighlight'
import { useGroundwaterPermitMapClick } from './useGroundwaterPermitMapClick'
import { GROUNDWATER_PERMIT_WMS_LAYER_ID } from './groundwaterPermitLayerId'
import {
  initialGroundwaterPermitSortDir,
  sortGroundwaterPermitListRows,
  type GroundwaterPermitListSortKey,
  type GroundwaterPermitListSortSpec,
} from './groundwaterPermitListSort'

type ListRow = {
  id: string
  nameOrTrade: string
  developLocation: string
  permitStartDate: string
  permitEndDate: string
  statusCode: GroundwaterPermitStatusCode
  statusLabel: string
}

type SortDir = GroundwaterPermitListSortSpec['dir']
type StatusFilter = '' | GroundwaterPermitStatusCode

const STATUS_FILTER_OPTIONS: { value: StatusFilter; label: string }[] = [
  { value: '', label: '전체' },
  { value: 'inUse', label: '사용중' },
  { value: 'pendingCompletion', label: '준공대기' },
  { value: 'expired', label: '유효기간만료' },
  { value: 'ended', label: '종료' },
  { value: 'abandoned', label: '폐공' },
  { value: 'cancelled', label: '허가취소' },
]

const SORT_COLUMNS: {
  key: GroundwaterPermitListSortKey
  label: string
  align?: 'left' | 'center'
}[] = [
  { key: 'statusLabel', label: '상태', align: 'left' },
  { key: 'nameOrTrade', label: '상호또는성명' },
  { key: 'developLocation', label: '개발위치' },
  { key: 'permitStartDate', label: '허가유효시작일' },
  { key: 'permitEndDate', label: '허가유효종료일' },
]

/** 열 폭 계산 — 한글 12·그 밖 7 + 여백 */
function listTextMinPx(text: string, extraPx = 16): number {
  let w = 0
  for (const ch of String(text ?? '')) {
    w += /[\u3131-\uD79D]/.test(ch) ? 12 : 7
  }
  return Math.ceil(w + extraPx)
}

const STATUS_COL_PX = 96
const DATE_COL_PX = 112
/** 줄일 때도 개발위치가 너무 안 죽지 않게 남기는 최소 폭 */
const LOC_MIN_RESERVE_PX = 140
const NAME_COL_MIN_PX = listTextMinPx('상호또는성명', 40)

type Props = {
  onClose: () => void
  selectedDetailId: string | null
  onSelectDetailId: (id: string) => void
}

export function GroundwaterPermitListPanel({
  onClose,
  selectedDetailId,
  onSelectDetailId,
}: Props) {
  const mapContext = useMapContext()
  const setVisibleLayerNames = mapContext?.setVisibleLayerNames

  const [keyword, setKeyword] = useState('')
  const [debouncedKeyword, setDebouncedKeyword] = useState('')
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('')
  const [sorts, setSorts] = useState<GroundwaterPermitListSortSpec[]>([])
  const [rows, setRows] = useState<ListRow[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [listWidthPx, setListWidthPx] = useState(0)
  const listScrollRef = useRef<HTMLDivElement | null>(null)
  const { clearHighlight } = useGroundwaterPermitMapHighlight()

  useEffect(() => {
    const el = listScrollRef.current
    if (!el) return
    const sync = () => setListWidthPx(Math.round(el.clientWidth))
    sync()
    const ro = new ResizeObserver(sync)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  useGroundwaterPermitMapClick({
    enabled: true,
    onSelectId: (id) => {
      onSelectDetailId(id)
    },
  })

  /** 패널이 열려 있으면 지하수 개발허가 레이어를 항상 켠다. 닫을 때 끄지 않는다. */
  useEffect(() => {
    if (!setVisibleLayerNames) return
    const lid = GROUNDWATER_PERMIT_WMS_LAYER_ID.toLowerCase()
    setVisibleLayerNames((prev) => {
      for (const n of prev) {
        if (n.toLowerCase() === lid) return prev
      }
      return new Set(prev).add(lid)
    })
  }, [setVisibleLayerNames])

  const handleClose = useCallback(() => {
    clearHighlight()
    onClose()
  }, [clearHighlight, onClose])

  const handleRowSelect = useCallback(
    (id: string) => {
      setGroundwaterPermitHighlightFit(id, true)
      onSelectDetailId(id)
    },
    [onSelectDetailId]
  )

  useEffect(() => {
    const t = window.setTimeout(() => setDebouncedKeyword(keyword.trim()), 300)
    return () => window.clearTimeout(t)
  }, [keyword])

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError(null)
    void call('', 'POST', {
      service: 'groundwaterPermitService',
      action: 'getGroundwaterPermitList',
      params: { keyword: debouncedKeyword },
    })
      .then((res) => {
        if (cancelled) return
        const data = (res?.data ?? res) as { rows?: ListRow[]; error?: string }
        if (data?.error) setError(data.error)
        setRows(Array.isArray(data?.rows) ? data.rows : [])
      })
      .catch((e: unknown) => {
        if (cancelled) return
        setError(e instanceof Error ? e.message : String(e))
        setRows([])
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [debouncedKeyword])

  const filteredRows = useMemo(
    () => (statusFilter ? rows.filter((row) => row.statusCode === statusFilter) : rows),
    [rows, statusFilter]
  )

  const sortedRows = useMemo(
    () => sortGroundwaterPermitListRows(filteredRows, sorts),
    [filteredRows, sorts]
  )

  /** 상호명 상한(가장 긴 상호). 패널이 좁으면 이보다 줄여 … 표시 */
  const nameColMaxPx = useMemo(() => {
    let nameW = NAME_COL_MIN_PX
    for (const r of rows) {
      nameW = Math.max(nameW, listTextMinPx(String(r.nameOrTrade || '—').trim() || '—', 16))
    }
    return nameW
  }, [rows])

  const nameColWidthPx = useMemo(() => {
    if (listWidthPx <= 0) return nameColMaxPx
    const room =
      listWidthPx - STATUS_COL_PX - DATE_COL_PX * 2 - LOC_MIN_RESERVE_PX
    return Math.max(NAME_COL_MIN_PX, Math.min(nameColMaxPx, room))
  }, [listWidthPx, nameColMaxPx])

  const toggleSort = (key: GroundwaterPermitListSortKey) => {
    const initial = initialGroundwaterPermitSortDir(key)
    setSorts((prev) => {
      const idx = prev.findIndex((s) => s.key === key)
      if (idx < 0) return [...prev, { key, dir: initial }]
      const cur = prev[idx]
      if (cur.dir === initial) {
        const next = [...prev]
        next[idx] = { key, dir: initial === 'asc' ? 'desc' : 'asc' }
        return next
      }
      return prev.filter((s) => s.key !== key)
    })
  }

  return (
    <div className="standard-panel-root">
      <div className="standard-panel-header">
        <span className="standard-panel-title">지하수 개발허가</span>
        <button
          type="button"
          onClick={handleClose}
          className="standard-panel-close"
          title="닫기"
          aria-label="닫기"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="standard-filter-section">
        <div className="standard-search-wrap">
          <Search className="standard-search-icon" />
          <input
            type="search"
            value={keyword}
            onChange={(e) => setKeyword(e.target.value)}
            placeholder="검색 (상호, 위치, 상태…)"
            className="standard-search-input"
          />
        </div>
        <div className="standard-filter-chips" role="group" aria-label="상태 필터">
          {STATUS_FILTER_OPTIONS.map((opt) => {
            const active = statusFilter === opt.value
            return (
              <button
                key={opt.value || '__all__'}
                type="button"
                onClick={() => setStatusFilter(opt.value)}
                className={cn(
                  'standard-filter-chip',
                  active &&
                    (opt.value === ''
                      ? 'standard-filter-chip-active-all'
                      : cn(groundwaterPermitStatusClass(opt.value)))
                )}
              >
                {opt.label}
              </button>
            )
          })}
        </div>
      </div>

      <div className="standard-list-body">
        {error ? (
          <div className="shrink-0 border-b border-destructive/20 bg-destructive/10 px-3 py-2 text-xs text-destructive">
            {error}
          </div>
        ) : null}
        <div ref={listScrollRef} className="standard-list-scroll">
          <table className="standard-list-table min-w-0 w-full table-fixed">
            <colgroup>
              <col style={{ width: STATUS_COL_PX }} />
              <col style={{ width: nameColWidthPx }} />
              <col />
              <col style={{ width: DATE_COL_PX }} />
              <col style={{ width: DATE_COL_PX }} />
            </colgroup>
            <thead className="standard-table-thead">
              <tr>
                {SORT_COLUMNS.map((col) => {
                  const sortIdx = sorts.findIndex((s) => s.key === col.key)
                  const active = sortIdx >= 0
                  const sortDir: SortDir | null = active ? sorts[sortIdx].dir : null
                  const Icon = !active ? SortArrowUpDown : sortDir === 'asc' ? SortArrowUp : SortArrowDown
                  const initial = initialGroundwaterPermitSortDir(col.key)
                  const isStatus = col.key === 'statusLabel'
                  return (
                    <th
                      key={col.key}
                      className={cn(
                        'standard-table-th standard-table-th-left',
                        isStatus && '!pl-3'
                      )}
                    >
                      <button
                        type="button"
                        onClick={() => toggleSort(col.key)}
                        className={cn(
                          'standard-sort-button standard-sort-button-left',
                          active && 'standard-sort-button-active'
                        )}
                        title={
                          !active
                            ? `${col.label} 정렬 추가`
                            : sortDir === initial
                              ? `${col.label} 방향 바꾸기`
                              : `${col.label} 정렬 해제`
                        }
                      >
                        <span className="truncate">{col.label}</span>
                        <Icon className="h-3 w-3 shrink-0 opacity-70" aria-hidden />
                      </button>
                    </th>
                  )
                })}
              </tr>
            </thead>
            <tbody>
              {loading && sortedRows.length === 0 ? (
                <tr>
                  <td colSpan={5} className="standard-table-empty">
                    불러오는 중…
                  </td>
                </tr>
              ) : sortedRows.length === 0 ? (
                <tr>
                  <td colSpan={5} className="standard-table-empty">
                    {error ? '데이터를 표시할 수 없습니다.' : '조회된 항목이 없습니다.'}
                  </td>
                </tr>
              ) : (
                sortedRows.map((row) => {
                  const isSelected = selectedDetailId === row.id
                  return (
                    <tr
                      key={row.id}
                      role="button"
                      tabIndex={0}
                      onClick={() => handleRowSelect(row.id)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault()
                          handleRowSelect(row.id)
                        }
                      }}
                      className={cn(
                        'standard-list-row',
                        isSelected && 'standard-list-row-selected'
                      )}
                    >
                      <td className="standard-table-td-compact !pl-3 text-left">
                        <span
                          className={cn(
                            'inline-block max-w-full truncate whitespace-nowrap rounded-full px-1.5 py-0.5 text-[11px] font-semibold leading-4',
                            groundwaterPermitStatusClass(row.statusCode)
                          )}
                        >
                          {row.statusLabel}
                        </span>
                      </td>
                      <td className="standard-table-td-text" title={row.nameOrTrade}>
                        {row.nameOrTrade || '—'}
                      </td>
                      <td className="standard-table-td-text" title={row.developLocation}>
                        {row.developLocation || '—'}
                      </td>
                      <td className="standard-table-td-date">{row.permitStartDate || '—'}</td>
                      <td className="standard-table-td-date">{row.permitEndDate || '—'}</td>
                    </tr>
                  )
                })
              )}
            </tbody>
          </table>
        </div>
        <div className="standard-list-footer">
          {sortedRows.length.toLocaleString()}건
          {statusFilter ? ` / 전체 ${rows.length.toLocaleString()}건` : ''}
        </div>
      </div>
    </div>
  )
}
