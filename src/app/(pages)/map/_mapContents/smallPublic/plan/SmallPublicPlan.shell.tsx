'use client'

import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { createPortal } from 'react-dom'
import { call } from '@/lib/api'
import { exportSmallPublicPlanExcel } from './exportSmallPublicPlanExcel'
import {
  flattenPlanLeaves,
  parsePlanPeriodLabel,
  planPeriodLabel,
  type PlanDbRow,
  type PlanPeriod,
  type PlanRankEntry,
  type PlanSaveEntry,
  type PlanSheetPayload,
} from './smallPublicPlanDb'
import { useSmallPublicStore } from '../smallPublicStore'
import { requestOpenSmallPublicFacility } from '../smallPublicOpenFacility'
import { useSmallPublicPlanRefreshSeq } from './smallPublicPlanRefresh'
import { SmallPublicPlanSheet, type SmallPublicPlanFilter } from './SmallPublicPlanSheet'

const MIN_WIDTH = 720

function subscribeResize(cb: () => void) {
  window.addEventListener('resize', cb)
  return () => window.removeEventListener('resize', cb)
}

function useViewportWidth(): number {
  return useSyncExternalStore(subscribeResize, () => window.innerWidth, () => 1600)
}

const noopSubscribe = () => () => undefined

function useIsClient(): boolean {
  return useSyncExternalStore(noopSubscribe, () => true, () => false)
}

type Props = {
  leftOffsetPx: number
  onTotalWidthChange: (width: number) => void
  onClose: () => void
  /** 통합행 하위 시설 클릭 시 후보지 화면을 연다 */
  onOpenCandidate?: () => void
}

type ServiceResult<T> = ({ success?: boolean; error?: string } & T) | undefined

async function callPlanService<T>(action: string, params: Record<string, unknown>): Promise<ServiceResult<T>> {
  const res = await call('', 'POST', { service: 'smallPublicPlanService', action, params })
  return (res?.data ?? res) as ServiceResult<T>
}

/**
 * 정비계획 — 5개년 구간 필터(데이터에 있는 구간만) + 시설별 1건. 소교량은 읍면·리·구간 통합 행으로 묶어 접어 둔다.
 */
export function SmallPublicPlanShell({ leftOffsetPx, onTotalWidthChange, onClose, onOpenCandidate }: Props) {
  const viewport = useViewportWidth()
  const isClient = useIsClient()
  const width = Math.max(MIN_WIDTH, viewport - leftOffsetPx)
  const refreshSeq = useSmallPublicPlanRefreshSeq()
  const { facilities } = useSmallPublicStore()

  const [dbRows, setDbRows] = useState<PlanDbRow[]>([])
  const [periods, setPeriods] = useState<PlanPeriod[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [loadSeq, setLoadSeq] = useState(0)
  const [filter, setFilter] = useState<SmallPublicPlanFilter>({ keyword: '', emd: '', period: '' })

  useEffect(() => {
    onTotalWidthChange(width)
  }, [width, onTotalWidthChange])

  useEffect(() => () => onTotalWidthChange(0), [onTotalWidthChange])

  const load = useCallback(async (): Promise<boolean> => {
    try {
      const data = await callPlanService<PlanSheetPayload>('getPlanSheet', {})
      if (!data || data.success === false || !Array.isArray(data.rows)) {
        setLoadError(data?.error ?? '응답 오류')
        setLoading(false)
        return false
      }
      setDbRows(data.rows)
      const list = Array.isArray(data.periods) ? data.periods : []
      setPeriods(list)
      /* 선택한 구간이 없어졌거나 처음이면 가장 최근 구간 */
      setFilter((prev) => {
        const labels = list.map(planPeriodLabel)
        if (prev.period && labels.includes(prev.period)) return prev
        return { ...prev, period: labels[labels.length - 1] ?? '' }
      })
      setLoadError('')
      setLoadSeq((s) => s + 1)
      setLoading(false)
      return true
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : '요청 실패')
      setLoading(false)
      return false
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load, refreshSeq])

  const handleSave = useCallback(
    async (entries: PlanSaveEntry[], ranks: PlanRankEntry[]): Promise<boolean> => {
      try {
        const data = await callPlanService<object>('savePlanRows', { entries, ranks })
        if (!data || data.success === false) return false
        await load()
        return true
      } catch {
        return false
      }
    },
    [load]
  )

  const periodOptions = useMemo(() => periods.map(planPeriodLabel), [periods])
  /** 화면 연차 머리글 시작연도 — 선택한 구간의 시작연도 */
  const startYear = parsePlanPeriodLabel(filter.period)?.startYear ?? new Date().getFullYear()
  /** 선택한 구간의 행 (읍면·검색 조건 전) */
  const periodRows = useMemo(
    () => dbRows.filter((r) => !filter.period || planPeriodLabel(r) === filter.period),
    [dbRows, filter.period]
  )
  const emdOptions = useMemo(
    () =>
      [...new Set(periodRows.map((r) => r.emd).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'ko')),
    [periodRows]
  )
  const rows = useMemo(() => {
    const q = filter.keyword.trim().toLowerCase()
    return periodRows
      .filter((r) => !filter.emd || r.emd === filter.emd)
      .filter(
        (r) =>
          !q ||
          [r.name, r.ri, r.emd, ...(r.memberNames ?? []), ...r.children.map((c) => c.name)]
            .join(' ')
            .toLowerCase()
            .includes(q)
      )
  }, [periodRows, filter.emd, filter.keyword])

  const handleOpenMember = useCallback(
    (sisulName: string) => {
      const name = String(sisulName ?? '').trim()
      if (!name) return
      const local = facilities.find((x) => x.name === name)
      if (local) {
        requestOpenSmallPublicFacility(local.id)
        onOpenCandidate?.()
        return
      }
      void call('', 'POST', {
        service: 'smallPublicService',
        action: 'listFacilities',
        params: { page: 1, pageSize: 20, type: '소교량', keyword: name },
      })
        .then((res) => {
          const data = (res?.data ?? res) as {
            success?: boolean
            rows?: { id?: string; mngNo?: string; name?: string; type?: string }[]
          }
          const rows = Array.isArray(data?.rows) ? data.rows : []
          const hit = rows.find((r) => String(r.name ?? '').trim() === name) ?? rows[0]
          const id = String(hit?.id ?? hit?.mngNo ?? '').trim()
          if (!id) {
            window.alert(`시설 «${name}»을(를) 후보지 목록에서 찾지 못했습니다.`)
            return
          }
          requestOpenSmallPublicFacility(id)
          onOpenCandidate?.()
        })
        .catch(() => {
          window.alert(`시설 «${name}»을(를) 찾지 못했습니다.`)
        })
    },
    [facilities, onOpenCandidate]
  )

  return (
    <>
      {isClient
        ? createPortal(
            <div
              className="pointer-events-auto fixed inset-y-0 right-0 z-[55] flex flex-col border-l border-border bg-background shadow-lg"
              style={{ left: leftOffsetPx }}
            >
              <SmallPublicPlanSheet
                key={`plan-${loadSeq}`}
                filter={filter}
                onFilterChange={(patch) => setFilter((prev) => ({ ...prev, ...patch }))}
                emdOptions={emdOptions}
                periodOptions={periodOptions}
                startYear={startYear}
                rows={rows}
                all={periodRows}
                loading={loading}
                loadError={loadError}
                onSave={handleSave}
                onExport={() => {
                  /* DB 행 기준(소교량 통합 행 1건 포함) */
                  const target = flattenPlanLeaves(
                    filter.emd ? periodRows.filter((r) => r.emd === filter.emd) : periodRows
                  )
                  void exportSmallPublicPlanExcel(target, startYear, filter.emd).catch(() =>
                    window.alert('엑셀 파일을 만들지 못했습니다.')
                  )
                }}
                onClose={onClose}
                onOpenMemberFacility={handleOpenMember}
              />
            </div>,
            document.body
          )
        : null}
    </>
  )
}
