'use client'

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { ArrowDown, ArrowUp, ArrowUpDown, FileDown, FileText, X } from 'lucide-react'
import * as XLSX from 'xlsx'
import { writeExcelWorkbookWithPledge } from '@/app/(pages)/_components/securityPledge/excelPledgeGate'
import type { OdorGradeStatus } from '@/app/(pages)/(index)/odorPhV2/odorPhDashboardMock'
import { ODOR_LIVE_GRADE_HEX } from '@/app/(pages)/(index)/odorPhV2/odorLiveStatusColors'
import type { OdorSensorListItem } from '@/service/odorSensorService'
import { cn } from '@/lib/utils'
import { OdorFilterChipGroup } from '@/app/(pages)/map/_mapContents/OdorFilterChipGroup'
import { CheckboxSelectDropdown } from '@/app/(pages)/map/_mapContents/wtlAdmin/networkMap/CheckboxSelectDropdown'
import {
  buildOdorStationRows,
  odorStatusLabel,
  type OdorStationRow,
} from './odorStationListRows'
import type { OdorGradePointMock } from '@/app/(pages)/(index)/odorPhV2/odorPhDashboardMock'

/** 악취등급 필터 — 전체 | 경보 | 주의 | 정상 */
type GradeFilter = 'all' | OdorGradeStatus

/** 정렬 기준 */
type SortKey = 'name' | 'grade' | 'ppm' | 'run' | 'comm'
type SortDir = 'asc' | 'desc'

const COMM_ORDER: Record<OdorStationRow['comm'], number> = {
  정상: 0,
  지연: 1,
  두절: 2,
}

const SORT_COLUMNS: Array<{ key: SortKey; label: string; className: string }> = [
  { key: 'name', label: '지점', className: '' },
  { key: 'grade', label: '악취등급', className: 'w-[17%]' },
  { key: 'ppm', label: '농도', className: 'w-[15%]' },
  { key: 'run', label: '운행상태', className: 'w-[18%]' },
  { key: 'comm', label: '통신상태', className: 'w-[17%]' },
]

type Props = {
  sensors: OdorSensorListItem[]
  points: OdorGradePointMock[]
  selectedSensorKey?: string | null
  onSelectStation?: (row: OdorStationRow | null) => void
  onClose: () => void
  /** 헤더 우측(닫기 앞) — UI select 등 */
  headerExtra?: ReactNode
  hideClose?: boolean
  hideHeader?: boolean
  /** 플로팅 헤더에 엑셀·PDF 슬롯 전달 */
  onHeaderRightChange?: (node: ReactNode | null) => void
}

const GRADE_CHIPS: Array<{ key: GradeFilter; label: string }> = [
  { key: 'all', label: '전체' },
  { key: 'warning', label: '경보' },
  { key: 'caution', label: '주의' },
  { key: 'normal', label: '정상' },
]

function downloadStationExcel(rows: OdorStationRow[]) {
  const data = rows.map((r) => ({
    지점한글명: r.sensorKorNm,
    설비ID: r.facilityId,
    지점영문명: r.sensorNm,
    업체: r.agency,
    행정동: r.emdNm,
    악취등급: odorStatusLabel(r.status),
    등급: r.grade,
    '농도(ppm)': r.ppm,
    운행상태: r.abatementRunning ? '가동중' : '대기',
    통신상태: r.comm,
  }))
  const ws = XLSX.utils.json_to_sheet(data)
  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, ws, '지점목록')
  const fileName = `악취_지점목록_${new Date().toISOString().slice(0, 10)}.xlsx`
  writeExcelWorkbookWithPledge(XLSX, wb, fileName, '악취 지점목록')
}

function printStationPdf(rows: OdorStationRow[]) {
  const escape = (s: string) =>
    s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  const body = rows
    .map(
      (r) =>
        `<tr>
          <td>${escape(r.sensorKorNm)}</td>
          <td>${escape(r.facilityId)}</td>
          <td>${escape(r.agency)}</td>
          <td>${escape(r.emdNm)}</td>
          <td>${odorStatusLabel(r.status)}</td>
          <td>${r.ppm.toFixed(1)}</td>
          <td>${r.abatementRunning ? '가동중' : '대기'}</td>
          <td>${r.comm}</td>
        </tr>`
    )
    .join('')
  const html = `<!doctype html><html><head><meta charset="utf-8"/><title>지점 목록</title>
    <style>
      body{font-family:'Malgun Gothic',sans-serif;font-size:11px;color:#0f172a;margin:24px}
      h1{font-size:16px;margin:0 0 12px}
      table{width:100%;border-collapse:collapse}
      th,td{border:1px solid #cbd5e1;padding:4px 6px;text-align:left}
      th{background:#f1f5f9}
    </style></head><body>
    <h1>지점 목록 및 기기 상태</h1>
    <table>
      <thead><tr>
        <th>지점한글명</th><th>설비ID</th><th>업체</th><th>행정동</th>
        <th>악취등급</th><th>농도(ppm)</th><th>운행상태</th><th>통신상태</th>
      </tr></thead>
      <tbody>${body || '<tr><td colspan="8">데이터 없음</td></tr>'}</tbody>
    </table>
    <script>window.onload=function(){window.print()}</script>
    </body></html>`
  /* noopener 를 주면 window.open 이 null 을 돌려줘 내용을 쓸 수 없다 — 열고 나서 opener 만 끊는다 */
  const w = window.open('', '_blank', 'width=960,height=720')
  if (!w) {
    window.alert('팝업이 차단되었습니다. 브라우저에서 이 사이트의 팝업을 허용해 주세요.')
    return
  }
  w.opener = null
  w.document.write(html)
  w.document.close()
}

/**
 * PDF(인쇄) 버튼 — 숨김. 엑셀은 보안서약·데이터요청을 거치는데 PDF는 거치지 않아 흐름이 어긋남.
 * 인쇄 기능(printStationPdf)은 남겨 두며, 다시 쓰려면 true.
 */
const SHOW_PDF_EXPORT = false

function ExportButtons({
  disabled,
  onExcel,
  onPdf,
}: {
  disabled: boolean
  onExcel: () => void
  onPdf: () => void
}) {
  return (
    <div className="flex shrink-0 items-center gap-1">
      <button
        type="button"
        title="엑셀"
        onClick={onExcel}
        disabled={disabled}
        /*
         * dark_v2 팔레트 안에서 한 단계 밝은 남색 — 배경 --input(#263041) · 테두리 slate-700(#334155).
         * 헤더(--muted #1e2734)보다 한 단계 위라 구분되고, 흰 채움처럼 튀지 않는다. 보고서 조회 엑셀 버튼과 동일.
         */
        className="inline-flex h-7 cursor-pointer items-center gap-1 rounded border border-slate-300 bg-white px-2 text-[12px] font-normal text-foreground transition-colors hover:bg-slate-100 active:bg-slate-200 dark:border-slate-700 dark:bg-input dark:hover:bg-slate-700 dark:active:bg-slate-600 disabled:cursor-not-allowed disabled:opacity-50"
      >
        <FileDown className="h-3 w-3" aria-hidden />
        엑셀
      </button>
      {SHOW_PDF_EXPORT ? (
        <button
          type="button"
          title="PDF 인쇄"
          onClick={onPdf}
          disabled={disabled}
          className="standard-detail-hdr-btn cursor-pointer !font-normal disabled:opacity-50"
        >
          <FileText className="h-3 w-3" aria-hidden />
          PDF
        </button>
      ) : null}
    </div>
  )
}

/**
 * V2 지점 목록 — AlertView2 패널 헤더 패턴 + 측정지점 표
 */
export function OdorStationListPanel({
  sensors,
  points,
  selectedSensorKey = null,
  onSelectStation,
  onClose,
  headerExtra,
  hideClose = false,
  hideHeader = false,
  onHeaderRightChange,
}: Props) {
  const rows = useMemo(() => buildOdorStationRows(sensors, points), [sensors, points])
  const [gradeFilter, setGradeFilter] = useState<GradeFilter>('all')
  /** 빈 배열·전체 선택 = 행정동 제한 없음 */
  const [emdSelected, setEmdSelected] = useState<string[]>([])
  /** null = 정렬 해제(기본 순서: 지점명 가나다) */
  const [sortKey, setSortKey] = useState<SortKey | null>(null)
  const [sortDir, setSortDir] = useState<SortDir>('asc')
  const filteredRef = useRef<OdorStationRow[]>([])

  const emdOptions = useMemo(() => {
    const set = new Set(
      rows
        .map((r) => r.emdNm.trim())
        .filter((nm) => nm && nm !== '—' && nm !== '-')
    )
    return [...set].sort((a, b) => a.localeCompare(b, 'ko'))
  }, [rows])

  const emdSelectOptions = useMemo(
    () => emdOptions.map((emd) => ({ value: emd, label: emd })),
    [emdOptions]
  )

  const emdFilterActive =
    emdSelected.length > 0 && emdSelected.length < emdOptions.length

  /** 행정동 선택 시 해당 동 등록 지점만 (찾기 셀렉트용) */
  const stationOptions = useMemo(() => {
    const list = emdFilterActive
      ? rows.filter((r) => emdSelected.includes(r.emdNm))
      : rows
    return [...list].sort((a, b) =>
      a.sensorKorNm.localeCompare(b.sensorKorNm, 'ko')
    )
  }, [rows, emdFilterActive, emdSelected])

  /** 목록 필터 — 악취등급·행정동만 (지점 선택은 포커스만, 목록 유지) */
  const filtered = useMemo(() => {
    const list = rows.filter((r) => {
      if (gradeFilter !== 'all' && r.status !== gradeFilter) return false
      if (emdFilterActive && !emdSelected.includes(r.emdNm)) return false
      return true
    })
    const sign = sortKey && sortDir === 'desc' ? -1 : 1
    return [...list].sort((a, b) => {
      let diff = 0
      if (sortKey === 'grade') diff = a.grade - b.grade
      else if (sortKey === 'ppm') diff = a.ppm - b.ppm
      else if (sortKey === 'run')
        diff = Number(a.abatementRunning) - Number(b.abatementRunning)
      else if (sortKey === 'comm') diff = COMM_ORDER[a.comm] - COMM_ORDER[b.comm]
      else diff = a.sensorKorNm.localeCompare(b.sensorKorNm, 'ko')
      if (diff === 0) diff = a.sensorKorNm.localeCompare(b.sensorKorNm, 'ko')
      return sign * diff
    })
  }, [rows, gradeFilter, emdFilterActive, emdSelected, sortKey, sortDir])

  filteredRef.current = filtered

  /** 행정동 변경 시 선택 지점이 범위 밖이면 선택 해제 */
  useEffect(() => {
    if (!selectedSensorKey) return
    if (!stationOptions.some((r) => r.id === selectedSensorKey)) {
      onSelectStation?.(null)
    }
  }, [stationOptions, selectedSensorKey, onSelectStation])

  /** 사라진 행정동은 선택에서 제거 */
  useEffect(() => {
    setEmdSelected((prev) => {
      if (prev.length === 0) return prev
      const next = prev.filter((e) => emdOptions.includes(e))
      return next.length === prev.length ? prev : next
    })
  }, [emdOptions])

  const exportExcel = () => downloadStationExcel(filteredRef.current)
  const exportPdf = () => printStationPdf(filteredRef.current)
  const exportDisabled = filtered.length === 0

  useEffect(() => {
    if (!onHeaderRightChange) return
    onHeaderRightChange(
      <ExportButtons disabled={exportDisabled} onExcel={exportExcel} onPdf={exportPdf} />
    )
    return () => onHeaderRightChange(null)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- export는 ref 경유
  }, [onHeaderRightChange, exportDisabled])

  /** 1회 ASC → 2회 DESC → 3회 정렬 해제, 다른 열 → ASC로 시작 */
  const onSortClick = (key: SortKey) => {
    if (key === sortKey) {
      if (sortDir === 'asc') {
        setSortDir('desc')
      } else {
        setSortKey(null)
        setSortDir('asc')
      }
      return
    }
    setSortKey(key)
    setSortDir('asc')
  }

  const pickStation = (row: OdorStationRow) => {
    const same = selectedSensorKey === row.id
    onSelectStation?.(same ? null : row)
  }

  const onEmdSelectedChange = (next: string[]) => {
    setEmdSelected(next)
  }

  /** 지점 셀렉트는 찾기(점프)만 — 필터 아님, 표시는 항상 «지점 전체» */
  const onStationChange = (value: string) => {
    if (value === 'all') {
      onSelectStation?.(null)
      return
    }
    const row = rows.find((r) => r.id === value)
    if (row) onSelectStation?.(row)
  }

  const exportSlot = (
    <ExportButtons disabled={exportDisabled} onExcel={exportExcel} onPdf={exportPdf} />
  )

  return (
    <div className="standard-panel-root">
      {!hideHeader ? (
        <div className="standard-panel-header">
          <span className="standard-panel-title">관제 지점</span>
          <div className="flex items-center gap-1">
            {headerExtra}
            {exportSlot}
            {!hideClose ? (
              <button
                type="button"
                onClick={onClose}
                className="standard-panel-close cursor-pointer"
                title="닫기"
                aria-label="닫기"
              >
                <X className="h-4 w-4" />
              </button>
            ) : null}
          </div>
        </div>
      ) : null}

      <div
        className={cn(
          'flex min-h-0 flex-1 flex-col overflow-hidden bg-zinc-100 p-2 text-[12px] dark:bg-transparent',
          '[&_.standard-filter-chip]:!text-[12px]',
          '[&_.standard-list-table]:!text-[12px]',
          '[&_th]:!text-[12px] [&_td]:!text-[12px]',
          '[&_.standard-list-footer]:!text-[12px]',
          '[&_.standard-detail-action-btn]:!text-[12px]',
          '[&_.standard-detail-input]:!text-[12px]',
          '[&_label]:!text-[12px] [&_button]:!text-[12px]'
        )}
      >
        {/* 라이트: 필터 영역을 흰 카드로 — 다크는 contents 로 기존 배치 유지 */}
        <div className="mb-2 shrink-0 rounded border border-zinc-300 bg-white p-2 shadow-sm dark:contents">
        <div className="mb-1.5 flex shrink-0 items-center justify-between gap-2">
          <OdorFilterChipGroup
            label="악취등급"
            options={GRADE_CHIPS}
            value={gradeFilter}
            onChange={setGradeFilter}
          />
          <div className="shrink-0 text-[12px] text-muted-foreground">
            총{' '}
            <span className="font-normal tabular-nums text-foreground">
              {filtered.length.toLocaleString()}
            </span>
            개
          </div>
        </div>

        <div className="mb-0 flex shrink-0 items-center gap-1.5 dark:mb-1.5">
          <CheckboxSelectDropdown
            className="w-[7.5rem] shrink-0"
            label="행정동"
            title="행정동"
            placeholder="행정동"
            options={emdSelectOptions}
            value={emdSelected}
            onChange={onEmdSelectedChange}
          />
          <label className="sr-only" htmlFor="odor-station-list-v2-station">
            지점 찾기
          </label>
          <select
            id="odor-station-list-v2-station"
            title="지점 찾기"
            value="all"
            onChange={(e) => onStationChange(e.target.value)}
            className="h-7 min-w-0 flex-1 cursor-pointer rounded border border-border bg-background px-1.5 text-[12px] text-foreground"
          >
            <option value="all">지점 전체</option>
            {stationOptions.map((s) => (
              <option key={s.id} value={s.id}>
                {s.sensorKorNm} ({s.facilityId})
              </option>
            ))}
          </select>
        </div>
        </div>

        <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded border border-zinc-300 bg-white shadow-sm dark:border-border dark:bg-transparent dark:shadow-none">
          <div className="standard-list-scroll min-h-0 flex-1 [scrollbar-width:thin] [&::-webkit-scrollbar]:!h-[3px] [&::-webkit-scrollbar]:!w-[3px]">
            <table className="standard-list-table">
              <thead className="standard-table-thead">
                <tr>
                  {SORT_COLUMNS.map((col) => {
                    const active = sortKey === col.key
                    const SortIcon = !active
                      ? ArrowUpDown
                      : sortDir === 'asc'
                        ? ArrowUp
                        : ArrowDown
                    return (
                      <th
                        key={col.key}
                        aria-sort={
                          active ? (sortDir === 'asc' ? 'ascending' : 'descending') : 'none'
                        }
                        className={cn(
                          'standard-table-th standard-table-th-left !h-[30px] !font-normal text-muted-foreground',
                          col.className
                        )}
                      >
                        <button
                          type="button"
                          title={`${col.label} 정렬`}
                          onClick={() => onSortClick(col.key)}
                          className={cn(
                            'inline-flex cursor-pointer items-center gap-0.5 border-0 bg-transparent p-0 !font-normal hover:text-foreground',
                            active ? 'text-foreground' : 'text-muted-foreground'
                          )}
                        >
                          {col.label}
                          <SortIcon
                            className={cn('h-3 w-3 shrink-0', !active && 'opacity-50')}
                            aria-hidden
                          />
                        </button>
                      </th>
                    )
                  })}
                </tr>
              </thead>
              <tbody>
                {filtered.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="standard-table-empty">
                      조건에 맞는 지점이 없습니다.
                    </td>
                  </tr>
                ) : (
                  filtered.map((row) => {
                    const selected = selectedSensorKey === row.id
                    return (
                      <tr
                        key={row.id}
                        role="button"
                        tabIndex={0}
                        title={`${row.sensorKorNm} 선택`}
                        onClick={() => pickStation(row)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault()
                            pickStation(row)
                          }
                        }}
                        className={cn(
                          'standard-list-row cursor-pointer',
                          selected && 'standard-list-row-selected'
                        )}
                      >
                        <td className="standard-table-td-text" title={row.sensorKorNm}>
                          <span className="block truncate text-[12px] font-medium text-foreground">
                            {row.sensorKorNm}
                          </span>
                          <span className="block truncate text-[12px] font-normal text-muted-foreground">
                            {row.facilityId} · {row.emdNm}
                          </span>
                        </td>
                        <td className="standard-table-td-compact">
                          <span
                            className="text-[12px] font-normal"
                            style={{
                              color: ODOR_LIVE_GRADE_HEX[row.grade] ?? undefined,
                            }}
                          >
                            {odorStatusLabel(row.status)}
                          </span>
                        </td>
                        <td
                          className="standard-table-td-date text-[12px] font-normal tabular-nums"
                          style={{
                            color: ODOR_LIVE_GRADE_HEX[row.grade] ?? undefined,
                          }}
                        >
                          {row.ppm.toFixed(1)}
                        </td>
                        <td className="standard-table-td-compact text-[12px] font-normal">
                          {row.abatementRunning ? '가동중' : '대기'}
                        </td>
                        <td className="standard-table-td-compact text-[12px] font-normal">
                          {row.comm}
                        </td>
                      </tr>
                    )
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  )
}
