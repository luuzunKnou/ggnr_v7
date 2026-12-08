'use client'

import { Fragment, useCallback, useEffect, useMemo, useState } from 'react'
import { ListPaginationBar } from '@/app/(pages)/map/_mapComponents/ListPaginationBar'
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Bell,
  CheckCircle2,
  ChevronRight,
  CornerDownRight,
  X,
} from 'lucide-react'
import { formatAlertTime } from '@/app/(pages)/(index)/odorPhV2/odorPhDashboardMock'
import {
  ODOR_LIVE_ACTION_HEX,
  ODOR_LIVE_GRADE_HEX,
  ODOR_LIVE_SEVERITY_HEX,
} from '@/app/(pages)/(index)/odorPhV2/odorLiveStatusColors'
import { cn } from '@/lib/utils'
import type { OdorAlertKind, OdorAlertKindFilter, OdorAlertViewTab } from './odorAlertConfig'
import { OdorAlertAckDialog } from './OdorAlertAckDialog'
import { buildEpisodeReadings } from './odorAlertReadings'
import { OdorFilterChipGroup } from '@/app/(pages)/map/_mapContents/OdorFilterChipGroup'

const TAB_OPTIONS: Array<{ key: OdorAlertViewTab; label: string }> = [
  { key: 'all', label: '전체' },
  { key: 'unacked', label: '미확인' },
  { key: 'unrecovered', label: '진행중' },
]
const KIND_OPTIONS: Array<{ key: OdorAlertKindFilter; label: string }> = [
  { key: 'all', label: '전체' },
  { key: 'odor', label: '악취' },
  { key: 'fault', label: '통신장애' },
]

type SortKey =
  | 'occurredAt'
  | 'kind'
  | 'sensorKorNm'
  | 'ppm'
  | 'grade'
  | 'abatementRunning'
  | 'ackedAt'
  | 'ackedBy'
  | 'ackReason'
  | 'recoveredAt'
type SortDir = 'asc' | 'desc'

/** 경보 목록 한 페이지 묶음 수 */
const ODOR_ALERT_PAGE_SIZE = 20

/** 표 열 순서 = 배열 순서 (colgroup과 맞출 것) */
const SORT_COLUMNS: Array<{ key: SortKey; label: string; align: string; title?: string }> = [
  { key: 'occurredAt', label: '발생시각', align: 'text-left' },
  { key: 'kind', label: '경보유형', align: 'text-center' },
  { key: 'sensorKorNm', label: '지점명', align: 'text-left' },
  { key: 'ppm', label: '농도', align: 'text-center', title: '농도 (발생 시점 값, 펼치면 수신별 값)' },
  { key: 'grade', label: '악취등급', align: 'text-center', title: '악취등급 (발생 시점 값, 펼치면 수신별 값)' },
  { key: 'abatementRunning', label: '가동상태', align: 'text-center' },
  { key: 'ackedAt', label: '확인시각', align: 'text-left' },
  { key: 'ackedBy', label: '확인자', align: 'text-left' },
  { key: 'ackReason', label: '확인내용', align: 'text-left' },
  {
    key: 'recoveredAt',
    label: '종료시각',
    align: 'text-left',
    title: '종료시각 (2등급 이하 하락 또는 통신 정상 수신 시점)',
  },
]

/** 이전 수신 대비 증감 (둘 중 하나라도 값이 없으면 null) */
function trendDelta(cur?: number | null, prev?: number | null): number | null {
  if (cur == null || prev == null) return null
  const d = Math.round((cur - prev) * 10) / 10
  return d === 0 ? null : d
}

/** 증가=빨강(악화) ↑, 하락=초록(개선) ↓ */
/** slot: 셀 우측 여백(pr-5) 안 오른쪽 끝에 고정 — 우측 정렬 수치(농도)용 */
function TrendMark({ delta, slot = false }: { delta: number | null; slot?: boolean }) {
  if (delta == null) return null
  const up = delta > 0
  const Icon = up ? ArrowUp : ArrowDown
  return (
    <Icon
      className={cn(
        "h-3 w-3",
        slot ? "absolute right-1 top-1/2 -translate-y-1/2" : "ml-0.5 inline align-[-1px]"
      )}
      style={{ color: up ? ODOR_LIVE_SEVERITY_HEX.bad : ODOR_LIVE_SEVERITY_HEX.ok }}
      aria-label={up ? '이전 수신 대비 증가' : '이전 수신 대비 하락'}
    />
  )
}

/** 경보 보기 작업 행 (P21 · 대시보드 목업 확장) */
export type OdorAlertWorkRow = {
  id: string
  sensorNm: string
  sensorKorNm: string
  /** 표시용 설비 ID — 예: GRM-001 (관제 지점과 동일) */
  facilityId: string
  agency: string
  grade: 3 | 4 | 5
  occurredAt: string
  ppm: number
  abatementRunning: boolean
  emdNm: string
  kind: OdorAlertKind
  /** 확인(해제) 여부 */
  acked: boolean
  /** 정상 복귀 여부 — false면 미복귀 */
  recovered: boolean
  /** 복귀 시각 */
  recoveredAt?: string
  ackReason?: string
  ackedAt?: string
  /** 확인자 */
  ackedBy?: string
}

export type OdorAlertAckInput = {
  reason: string
  actor: string
  ackedAt: string
}

type Props = {
  rows: OdorAlertWorkRow[]
  selectedId: string | null
  onSelectId: (id: string | null) => void
  onAck: (ids: string[], payload: OdorAlertAckInput) => void
  onClose: () => void
}

function kindLabel(kind: OdorAlertKind): string {
  return kind === 'odor' ? '악취' : '통신'
}

function formatCellTime(iso?: string): string {
  if (!iso) return '—'
  const t = formatAlertTime(iso)
  return t.length > 5 ? t.slice(5) : t
}

/** P21 경보목록 — 관제 지도형 사이드 패널 */
export function OdorAlertWorkPanel({
  rows,
  selectedId,
  onSelectId,
  onAck,
  onClose,
}: Props) {
  const [tab, setTab] = useState<OdorAlertViewTab>('unacked')
  const [kindFilter, setKindFilter] = useState<OdorAlertKindFilter>('all')
  /** null = 정렬 해제(기본: 발생시각 최신순) */
  const [sortKey, setSortKey] = useState<SortKey | null>(null)
  const [sortDir, setSortDir] = useState<SortDir>('asc')
  /** 펼친 경보 묶음 id — 펼치면 10분 주기 수신 이력 표시 */
  const [expanded, setExpanded] = useState<Set<string>>(new Set())
  const toggleExpanded = (id: string) =>
    setExpanded((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  const [selectMode, setSelectMode] = useState(false)
  const [checked, setChecked] = useState<Set<string>>(new Set())
  const [ackMode, setAckMode] = useState<'bulk' | null>(null)
  /** 목록 행의 단건 확인 버튼으로 연 경보 id */
  const [singleAckId, setSingleAckId] = useState<string | null>(null)
  const singleAckRow = singleAckId ? (rows.find((r) => r.id === singleAckId) ?? null) : null

  const todayStart = useMemo(() => {
    const d = new Date()
    d.setHours(0, 0, 0, 0)
    return d.getTime()
  }, [])

  const stats = useMemo(() => {
    const unacked = rows.filter((r) => !r.acked).length
    const today = rows.filter((r) => new Date(r.occurredAt).getTime() >= todayStart).length
    const abatement = rows.filter((r) => r.kind === 'odor' && r.abatementRunning && !r.acked).length
    const recovered = rows.filter((r) => r.recovered).length
    return { unacked, today, abatement, recovered }
  }, [rows, todayStart])

  /** 경보 묶음별 수신 이력 (목업 — 서버 연동 시 API 응답으로 교체) */
  const readingsById = useMemo(
    () => new Map(rows.map((r) => [r.id, buildEpisodeReadings(r)])),
    [rows]
  )

  /** 목록 대표값 = 발생 시점(첫 수신) 값. 발생시각 열과 같은 시점이라 오해가 없도록 고정 */
  const firstValues = useCallback(
    (r: OdorAlertWorkRow): { ppm: number; grade: 3 | 4 | 5 } => {
      const first = readingsById.get(r.id)?.[0]
      const g = first?.grade
      return {
        ppm: first?.ppm ?? r.ppm,
        grade: g === 3 || g === 4 || g === 5 ? g : r.grade,
      }
    },
    [readingsById]
  )

  const filtered = useMemo(() => {
    let list = [...rows]
    if (tab === 'unacked') list = list.filter((r) => !r.acked)
    if (tab === 'unrecovered') list = list.filter((r) => !r.recovered)
    if (kindFilter === 'odor') list = list.filter((r) => r.kind === 'odor')
    if (kindFilter === 'fault') list = list.filter((r) => r.kind === 'fault')
    const byOccurredDesc = (a: OdorAlertWorkRow, b: OdorAlertWorkRow) =>
      new Date(b.occurredAt).getTime() - new Date(a.occurredAt).getTime()
    if (!sortKey) return list.sort(byOccurredDesc)
    const sign = sortDir === 'desc' ? -1 : 1
    const time = (iso?: string) => (iso ? new Date(iso).getTime() : null)
    return list.sort((a, b) => {
      let diff = 0
      /** 통신장애는 농도·등급·가동상태가 없으므로 해당 열 정렬 시 방향과 무관하게 항상 뒤로 */
      if (sortKey === 'ppm' || sortKey === 'grade' || sortKey === 'abatementRunning') {
        const fa = a.kind === 'fault'
        const fb = b.kind === 'fault'
        if (fa !== fb) return fa ? 1 : -1
      }
      switch (sortKey) {
        case 'occurredAt':
          diff = new Date(a.occurredAt).getTime() - new Date(b.occurredAt).getTime()
          break
        case 'kind':
          diff = a.kind.localeCompare(b.kind)
          break
        case 'sensorKorNm':
          diff = a.sensorKorNm.localeCompare(b.sensorKorNm, 'ko')
          break
        case 'ppm':
          diff = firstValues(a).ppm - firstValues(b).ppm
          break
        case 'grade':
          diff = firstValues(a).grade - firstValues(b).grade
          break
        case 'abatementRunning':
          diff = Number(a.abatementRunning) - Number(b.abatementRunning)
          break
        case 'ackedAt':
        case 'recoveredAt': {
          const ta = time(a[sortKey])
          const tb = time(b[sortKey])
          /** 값이 없는 행은 방향과 무관하게 항상 뒤로 */
          if (ta == null && tb == null) diff = 0
          else if (ta == null) return 1
          else if (tb == null) return -1
          else diff = ta - tb
          break
        }
        case 'ackedBy':
          diff = (a.ackedBy ?? '').localeCompare(b.ackedBy ?? '', 'ko')
          break
        case 'ackReason':
          diff = (a.ackReason ?? '').localeCompare(b.ackReason ?? '', 'ko')
          break
      }
      if (diff === 0) return byOccurredDesc(a, b)
      return sign * diff
    })
  }, [rows, tab, kindFilter, sortKey, sortDir, firstValues])

  /** 1회 ASC → 2회 DESC → 3회 정렬 해제(기본: 발생시각 최신순), 다른 열은 ASC로 시작 */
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

  const unackedVisible = useMemo(() => filtered.filter((r) => !r.acked), [filtered])
  const checkedIds = useMemo(
    () => [...checked].filter((id) => unackedVisible.some((r) => r.id === id)),
    [checked, unackedVisible]
  )
  /** 페이지네이션 — 클라이언트 측 분할 (서버 연동 시 offset/limit 조회로 교체) */
  const [page, setPage] = useState(1)
  const pageCount = Math.max(1, Math.ceil(filtered.length / ODOR_ALERT_PAGE_SIZE))
  const safePage = Math.min(page, pageCount)
  const pageRows = useMemo(
    () =>
      filtered.slice((safePage - 1) * ODOR_ALERT_PAGE_SIZE, safePage * ODOR_ALERT_PAGE_SIZE),
    [filtered, safePage]
  )
  const changePage = (next: number) => {
    setPage(next)
    setExpanded(new Set())
  }

  /** 필터·정렬이 바뀌면 1페이지로 */
  useEffect(() => {
    setPage(1)
    setExpanded(new Set())
  }, [tab, kindFilter, sortKey, sortDir])

  /** 지도에서 지점을 골라 선택된 경보가 다른 페이지에 있으면 그 페이지로 이동 */
  useEffect(() => {
    if (!selectedId) return
    const idx = filtered.findIndex((r) => r.id === selectedId)
    if (idx < 0) return
    const target = Math.floor(idx / ODOR_ALERT_PAGE_SIZE) + 1
    setPage((cur) => (cur === target ? cur : target))
    // filtered 변경만으로 페이지를 옮기지 않도록 selectedId 변화에만 반응
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedId])

  /** 헤더 체크박스는 현재 페이지의 미확인 경보만 대상 (다른 페이지 선택은 유지) */
  const pageUnacked = useMemo(() => pageRows.filter((r) => !r.acked), [pageRows])
  const allUnackedChecked =
    pageUnacked.length > 0 && pageUnacked.every((r) => checked.has(r.id))

  const enterSelectMode = () => {
    setSelectMode(true)
    setChecked(new Set())
    onSelectId(null)
  }

  const exitSelectMode = () => {
    setSelectMode(false)
    setChecked(new Set())
    setAckMode(null)
  }

  const changeTab = (next: OdorAlertViewTab) => {
    setTab(next)
    setChecked(new Set())
  }

  const changeKindFilter = (next: OdorAlertKindFilter) => {
    setKindFilter(next)
    setChecked(new Set())
  }

  const toggleChecked = (id: string, acked: boolean) => {
    if (acked) return
    setChecked((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const selectAllUnacked = () => {
    setChecked((prev) => {
      const next = new Set(prev)
      for (const r of pageUnacked) next.add(r.id)
      return next
    })
  }

  const clearPageChecked = () => {
    setChecked((prev) => {
      const next = new Set(prev)
      for (const r of pageUnacked) next.delete(r.id)
      return next
    })
  }

  const clearChecked = () => setChecked(new Set())

  /** 헤더·바디 표가 같은 열 폭을 쓰도록 공유 (순서는 SORT_COLUMNS와 동일) */
  const colGroup = (
      <colgroup>
        {selectMode ? <col style={{ width: 36 }} /> : null}
        {/* 순서는 SORT_COLUMNS와 동일. 정렬 아이콘 포함 헤더가 잘리지 않도록 좁은 열은 px 고정 */}
        <col style={{ width: 112 }} />
        <col style={{ width: 78 }} />
        <col style={{ width: '18%' }} />
        <col style={{ width: 76 }} />
        <col style={{ width: 96 }} />
        <col style={{ width: 82 }} />
        <col style={{ width: 92 }} />
        <col style={{ width: 72 }} />
        <col />
        <col style={{ width: 92 }} />
      </colgroup>
  )

  return (
    /* dark_v2: 실시간 통합현황·통신 상태와 같은 톤 — 바탕 background, 블록 card + 테두리 */
    <div className="flex h-full min-h-0 flex-col overflow-hidden bg-zinc-100 dark:bg-background">
      {/* 타이틀 행: V2 메뉴 공통 높이 40px(h-10) */}
      <div className="flex h-10 shrink-0 items-center justify-between gap-2 border-b border-zinc-300 bg-white px-3 dark:border-border dark:bg-transparent">
        <div className="flex items-center">
          <div className="flex h-8 w-7 shrink-0 items-center justify-start pl-1">
  <Bell className="h-4 w-4 text-primary/80" aria-hidden />
</div>
          <span className="text-[13px] font-semibold text-foreground">경보 목록</span>
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            title="닫기"
            aria-label="닫기"
            onClick={onClose}
            className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* P21 상단 요약 카드 */}
      <div className="grid shrink-0 grid-cols-4 gap-2 px-3 pt-2.5 pb-1.5">
        {(
          [
            { l: '미확인', v: stats.unacked, hex: ODOR_LIVE_SEVERITY_HEX.bad },
            { l: '금일 발생', v: stats.today, hex: ODOR_LIVE_ACTION_HEX },
            { l: '저감 가동', v: stats.abatement, hex: ODOR_LIVE_SEVERITY_HEX.ok },
            { l: '종료', v: stats.recovered, hex: '#0ea5e9' },
          ] as const
        ).map((c) => (
          <div
            key={c.l}
            className="relative overflow-hidden rounded-lg border border-zinc-300 bg-white px-2.5 pb-1.5 pt-2.5 shadow-sm dark:border-border dark:bg-card dark:shadow-none"
          >
            <span
              aria-hidden
              className="absolute inset-x-0 top-0 h-1.5"
              style={{ backgroundColor: c.hex }}
            />
            <div className="text-[12px] text-muted-foreground">{c.l}</div>
            <div className="text-base font-extrabold tabular-nums text-foreground">{c.v}</div>
          </div>
        ))}
      </div>

      <div className="flex shrink-0 flex-col gap-1.5 px-3 py-1.5">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5">
          <OdorFilterChipGroup
            label="상태"
            options={TAB_OPTIONS}
            value={tab}
            onChange={changeTab}
          />
          <OdorFilterChipGroup
            label="유형"
            options={KIND_OPTIONS}
            value={kindFilter}
            onChange={changeKindFilter}
          />
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <span className="shrink-0 text-[12px] tabular-nums text-muted-foreground">
            총 {filtered.length}건
          </span>
          {!selectMode ? (
            <button
              type="button"
              title="선택 모드"
              onClick={enterSelectMode}
              disabled={unackedVisible.length === 0}
              className="ml-auto h-6 cursor-pointer rounded border border-border bg-card px-2 text-[12px] font-normal text-foreground hover:bg-muted disabled:opacity-40"
            >
              선택
            </button>
          ) : (
            <div className="ml-auto flex items-center gap-1.5">
              <button
                type="button"
                title="선택 해제"
                disabled={checkedIds.length === 0}
                onClick={clearChecked}
                className="h-6 cursor-pointer rounded border border-border px-2 text-[12px] text-muted-foreground hover:bg-muted disabled:opacity-40"
              >
                선택해제
              </button>
              <button
                type="button"
                title="선택 경보 일괄 확인"
                disabled={checkedIds.length === 0}
                onClick={() => setAckMode('bulk')}
                className="h-6 cursor-pointer rounded border border-primary bg-primary px-2 text-[12px] font-normal text-white disabled:opacity-40"
              >
                일괄 확인
              </button>
              <button
                type="button"
                title="선택 모드 종료"
                onClick={exitSelectMode}
                className="h-6 cursor-pointer rounded border border-border bg-card px-2 text-[12px] font-normal text-foreground hover:bg-muted"
              >
                완료
              </button>
            </div>
          )}
        </div>
      </div>

      <div className="mx-3 mb-2.5 flex min-h-0 flex-1 flex-col overflow-hidden rounded-lg border border-zinc-300 bg-white shadow-sm dark:border-border dark:bg-card dark:shadow-none">
      {filtered.length === 0 ? (
        <div className="min-h-0 flex-1 px-3 py-6 text-center text-xs text-muted-foreground">해당 경보 없음</div>
      ) : (
        <>
          {/* 헤더: 스크롤 밖에 고정 — 바디와 같은 스크롤바 자리(gutter)를 비워 열 정렬 유지 */}
          <div className="shrink-0 overflow-hidden bg-muted [scrollbar-gutter:stable] [scrollbar-width:thin] [&::-webkit-scrollbar]:!h-[3px] [&::-webkit-scrollbar]:!w-[3px]">
            <table className="standard-list-table !text-[12px]">
              {colGroup}
            <thead className="standard-table-thead">
              <tr>
                {selectMode ? (
                  <th className="standard-table-th !h-[30px] !font-normal text-center">
                    <input
                      type="checkbox"
                      className="cursor-pointer align-middle"
                      title="이 페이지 미확인 전체 선택"
                      aria-label="이 페이지 미확인 전체 선택"
                      checked={allUnackedChecked}
                      disabled={pageUnacked.length === 0}
                      onChange={() => {
                        if (allUnackedChecked) clearPageChecked()
                        else selectAllUnacked()
                      }}
                    />
                  </th>
                ) : null}
                {SORT_COLUMNS.map((col) => {
                  const active = sortKey === col.key
                  const SortIcon = !active ? ArrowUpDown : sortDir === 'asc' ? ArrowUp : ArrowDown
                  return (
                    <th
                      key={col.key}
                      title={col.title ?? col.label}
                      aria-sort={active ? (sortDir === 'asc' ? 'ascending' : 'descending') : 'none'}
                      className={cn(
                        'standard-table-th !h-[30px] !font-normal text-muted-foreground',
                        col.align
                      )}
                    >
                      <button
                        type="button"
                        title={`${col.label} 정렬`}
                        onClick={() => onSortClick(col.key)}
                        className={cn(
                          'inline-flex max-w-full cursor-pointer items-center gap-0.5 border-0 bg-transparent p-0 !font-normal hover:text-foreground',
                          active ? 'text-foreground' : 'text-muted-foreground'
                        )}
                      >
                        <span className="truncate">{col.label}</span>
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
            </table>
          </div>
          {/* 바디만 스크롤 — 관제 지점 목록과 같은 얇은 스크롤바 + 자리 확보(펼침 시 흔들림 방지) */}
          <div className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto [scrollbar-gutter:stable] [scrollbar-width:thin] [&::-webkit-scrollbar]:!h-[3px] [&::-webkit-scrollbar]:!w-[3px]">
            <table className="standard-list-table !text-[12px]">
              {colGroup}
            <tbody>
              {pageRows.map((a) => {
                const isFocus = !selectMode && selectedId === a.id
                const isChecked = checked.has(a.id)
                const isExpanded = expanded.has(a.id)
                const isFault = a.kind === 'fault'
                const readings = isExpanded ? (readingsById.get(a.id) ?? []) : []
                const { ppm: firstPpm, grade: firstGrade } = firstValues(a)
                return (
                  <Fragment key={a.id}>
                  <tr
                    title={a.sensorKorNm}
                    aria-expanded={isExpanded}
                    onClick={() => {
                      toggleExpanded(a.id)
                      if (selectMode) {
                        toggleChecked(a.id, a.acked)
                        return
                      }
                      /** 펼칠 때만 선택(지도 팝업 열림), 접을 때는 선택 해제(팝업 닫힘·재오픈 없음) */
                      if (isExpanded) {
                        if (selectedId === a.id) onSelectId(null)
                      } else {
                        onSelectId(a.id)
                      }
                    }}
                    className={cn(
                      'standard-list-row cursor-pointer border-l-[3px] border-l-transparent',
                      /* 관제 지점과 동일 — 선택 행 좌측 띠 + 배경 */
                      (isFocus || (selectMode && isChecked && !a.acked)) &&
                        'standard-list-row-selected',
                      a.acked && 'opacity-80'
                    )}
                  >
                    {selectMode ? (
                      <td className="px-1.5 py-2 text-center align-middle">
                        <input
                          type="checkbox"
                          className="cursor-pointer align-middle"
                          title="선택"
                          disabled={a.acked}
                          checked={!a.acked && isChecked}
                          onChange={() => toggleChecked(a.id, a.acked)}
                          onClick={(e) => e.stopPropagation()}
                        />
                      </td>
                    ) : null}
                    <td
                      className="max-w-0 truncate px-1.5 py-2 text-left align-middle font-normal tabular-nums text-muted-foreground"
                      title={formatAlertTime(a.occurredAt)}
                    >
                      <span className="inline-flex items-center gap-0.5">
                        <ChevronRight
                          className={cn(
                            'h-3 w-3 shrink-0 transition-transform',
                            isExpanded && 'rotate-90'
                          )}
                          aria-hidden
                        />
                        {formatCellTime(a.occurredAt)}
                      </span>
                    </td>
                    <td
                      className="max-w-0 truncate px-1.5 py-2 text-center align-middle font-normal text-foreground"
                      title={kindLabel(a.kind)}
                    >
                      {kindLabel(a.kind)}
                    </td>
                    <td
                      className="max-w-0 truncate px-1.5 py-2 text-left align-middle font-normal text-foreground"
                      title={`${a.sensorKorNm} · ${a.facilityId}`}
                    >
                      {a.sensorKorNm} · {a.facilityId}
                    </td>
                    <td
                      className="relative max-w-0 truncate py-2 pl-1.5 pr-5 text-right align-middle font-normal tabular-nums text-foreground"
                      title={isFault ? undefined : `발생 시점 ${firstPpm.toFixed(1)}`}
                    >
                      {isFault ? '—' : firstPpm.toFixed(1)}
                    </td>
                    <td
                      className="max-w-0 truncate px-1.5 py-2 text-center align-middle font-normal tabular-nums"
                      style={isFault ? undefined : { color: ODOR_LIVE_GRADE_HEX[firstGrade] }}
                      title={isFault ? undefined : `발생 시점 ${firstGrade}등급`}
                    >
                      {isFault ? '—' : firstGrade}
                    </td>
                    <td
                      className={cn(
                        'max-w-0 truncate px-1.5 py-2 text-center align-middle font-normal',
                        !isFault && a.abatementRunning ? 'text-emerald-500' : 'text-muted-foreground'
                      )}
                      title={isFault ? undefined : a.abatementRunning ? '가동' : '미가동'}
                    >
                      {isFault ? '—' : a.abatementRunning ? '가동' : '미가동'}
                    </td>
                    {!a.acked && !selectMode ? (
                      /* 미확인: 확인시각~확인내용 3칸을 합쳐 단건 확인 버튼 */
                      <td colSpan={3} className="px-1.5 py-1 text-left align-middle">
                        <button
                          type="button"
                          title="경보 확인"
                          onClick={(e) => {
                            e.stopPropagation()
                            setSingleAckId(a.id)
                          }}
                          className="inline-flex h-[22px] cursor-pointer items-center gap-1 rounded border border-primary/50 bg-transparent px-2 text-[12px] font-normal text-primary transition-colors hover:bg-primary/10"
                        >
                          <CheckCircle2 className="h-3 w-3" aria-hidden />
                          확인
                        </button>
                      </td>
                    ) : (
                      <>
                        <td
                          className="max-w-0 truncate px-1.5 py-2 text-left align-middle font-normal tabular-nums text-muted-foreground"
                          title={a.ackedAt ? formatAlertTime(a.ackedAt) : undefined}
                        >
                          {formatCellTime(a.ackedAt)}
                        </td>
                        <td
                          className="max-w-0 truncate px-1.5 py-2 text-left align-middle font-normal text-muted-foreground"
                          title={a.ackedBy?.trim() || undefined}
                        >
                          {a.ackedBy?.trim() ? a.ackedBy : '—'}
                        </td>
                        <td
                          className="max-w-0 truncate px-1.5 py-2 text-left align-middle font-normal text-muted-foreground"
                          title={a.ackReason ?? undefined}
                        >
                          {a.ackReason?.trim() ? a.ackReason : '—'}
                        </td>
                      </>
                    )}
                    <td
                      className="max-w-0 truncate px-1.5 py-2 text-left align-middle font-normal tabular-nums text-muted-foreground"
                      title={a.recoveredAt ? formatAlertTime(a.recoveredAt) : undefined}
                    >
                      {formatCellTime(a.recoveredAt)}
                    </td>
                  </tr>
                  {readings.map((r, idx) => (
                    <tr
                      key={`${a.id}-${r.at}`}
                      className={cn(
                        'border-b border-border/40 bg-muted/20 text-[12px]',
                        a.acked && 'opacity-80'
                      )}
                    >
                      {selectMode ? <td /> : null}
                      <td
                        className="max-w-0 truncate py-1.5 pl-5 pr-1.5 text-left align-middle tabular-nums text-muted-foreground"
                        title={formatAlertTime(r.at)}
                      >
                        {/* 묶음 행과 구분: 연결선 + 시각만 표시(날짜가 다르면 날짜 포함) */}
                        <CornerDownRight
                          aria-hidden
                          strokeWidth={2.25}
                          className="mr-1 inline h-3.5 w-3.5 align-[-2px] text-muted-foreground"
                        />
                        {(() => {
                          const t = formatCellTime(r.at)
                          return t.slice(0, 5) === formatCellTime(a.occurredAt).slice(0, 5)
                            ? t.slice(6)
                            : t
                        })()}
                      </td>
                      <td />
                      <td
                        className={cn(
                          'max-w-0 truncate px-1.5 py-1.5 text-left align-middle',
                          r.normal ? 'text-emerald-500' : 'text-muted-foreground'
                        )}
                      >
                        {r.normal
                          ? a.kind === 'fault'
                            ? '정상 수신 · 경보 종료'
                            : '정상 · 경보 종료'
                          : idx === 0
                            ? a.kind === 'fault'
                              ? '미수신 시작 (경보 발생)'
                              : '경보 발생'
                            : a.kind === 'fault'
                              ? '미수신 지속'
                              : '경보 지속'}
                      </td>
                      <td className="relative max-w-0 truncate py-1.5 pl-1.5 pr-5 text-right align-middle tabular-nums text-foreground">
                        {r.ppm == null ? '—' : r.ppm.toFixed(1)}
                          <TrendMark slot delta={a.kind === 'odor' ? trendDelta(r.ppm, readings[idx - 1]?.ppm) : null} />
                      </td>
                      <td
                        className="max-w-0 truncate px-1.5 py-1.5 text-center align-middle tabular-nums"
                        style={
                          r.grade != null
                            ? { color: ODOR_LIVE_GRADE_HEX[r.grade as 1 | 2 | 3 | 4 | 5] }
                            : undefined
                        }
                      >
                        {r.grade ?? '—'}
                      </td>
                      <td
                        className={cn(
                          'max-w-0 truncate px-1.5 py-1.5 text-center align-middle',
                          r.abatementRunning ? 'text-emerald-500' : 'text-muted-foreground'
                        )}
                      >
                        {a.kind === 'fault' && !r.normal ? '—' : r.abatementRunning ? '가동' : '미가동'}
                      </td>
                      <td colSpan={3} />
                      <td
                        className="max-w-0 truncate px-1.5 py-1.5 text-left align-middle tabular-nums text-muted-foreground"
                      >
                        {r.normal ? formatCellTime(r.at) : ''}
                      </td>
                    </tr>
                  ))}
                  </Fragment>
                )
              })}
            </tbody>
            </table>
          </div>
        </>
      )}

      {filtered.length > 0 ? (
        <ListPaginationBar
          page={safePage}
          pageCount={pageCount}
          onPageChange={changePage}
          className="justify-center gap-3"
        />
      ) : null}
      </div>

      <OdorAlertAckDialog
        open={ackMode === 'bulk' && checkedIds.length > 0}
        title="선택 경보 일괄 확인"
        description={`${checkedIds.length}건 · 확인시각·확인자를 입력하세요`}
        onClose={() => setAckMode(null)}
        onConfirm={(payload) => {
          onAck(checkedIds, payload)
          setChecked(new Set())
          setAckMode(null)
        }}
      />

      <OdorAlertAckDialog
        open={singleAckRow != null && !singleAckRow.acked}
        title="단건 확인 처리"
        description={
          singleAckRow
            ? `${singleAckRow.sensorKorNm} · ${formatAlertTime(singleAckRow.occurredAt)} · 확인시각·확인자를 입력하세요`
            : ''
        }
        onClose={() => setSingleAckId(null)}
        onConfirm={(payload) => {
          if (singleAckId) onAck([singleAckId], payload)
          setSingleAckId(null)
        }}
      />
    </div>
  )
}
