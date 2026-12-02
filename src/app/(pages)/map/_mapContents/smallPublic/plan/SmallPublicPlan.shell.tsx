'use client'

import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { createPortal } from 'react-dom'
import { call } from '@/lib/api'
import { exportSmallPublicPlanExcel } from './exportSmallPublicPlanExcel'
import type { PlanDbRow, PlanSaveEntry, PlanSheetPayload } from './smallPublicPlanDb'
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
}

type ServiceResult<T> = ({ success?: boolean; error?: string } & T) | undefined

async function callPlanService<T>(action: string, params: Record<string, unknown>): Promise<ServiceResult<T>> {
  const res = await call('', 'POST', { service: 'smallPublicPlanService', action, params })
  return (res?.data ?? res) as ServiceResult<T>
}

/**
 * 정비계획 — spf_plan_fac 단일 테이블. 연도구간 등록 없음. 소교량은 통합시설명으로 한 줄.
 */
export function SmallPublicPlanShell({ leftOffsetPx, onTotalWidthChange, onClose }: Props) {
  const viewport = useViewportWidth()
  const isClient = useIsClient()
  const width = Math.max(MIN_WIDTH, viewport - leftOffsetPx)
  const refreshSeq = useSmallPublicPlanRefreshSeq()

  const [dbRows, setDbRows] = useState<PlanDbRow[]>([])
  const [startYear, setStartYear] = useState(2026)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [loadSeq, setLoadSeq] = useState(0)
  const [filter, setFilter] = useState<SmallPublicPlanFilter>({ keyword: '', emd: '' })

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
      setStartYear(Number(data.startYear) || 2026)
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
    async (entries: PlanSaveEntry[]): Promise<boolean> => {
      try {
        const data = await callPlanService<object>('savePlanRows', { entries })
        if (!data || data.success === false) return false
        await load()
        return true
      } catch {
        return false
      }
    },
    [load]
  )

  const emdOptions = useMemo(
    () =>
      [...new Set(dbRows.map((r) => r.emd).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'ko')),
    [dbRows]
  )
  const rows = useMemo(() => {
    const q = filter.keyword.trim().toLowerCase()
    return dbRows
      .filter((r) => !filter.emd || r.emd === filter.emd)
      .filter((r) => !q || [r.name, r.ri, r.emd].join(' ').toLowerCase().includes(q))
  }, [dbRows, filter])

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
                startYear={startYear}
                rows={rows}
                all={dbRows}
                loading={loading}
                loadError={loadError}
                onSave={handleSave}
                onExport={() => {
                  const target = filter.emd ? dbRows.filter((r) => r.emd === filter.emd) : dbRows
                  void exportSmallPublicPlanExcel(target, startYear, filter.emd).catch(() =>
                    window.alert('엑셀 파일을 만들지 못했습니다.')
                  )
                }}
                onClose={onClose}
              />
            </div>,
            document.body
          )
        : null}
    </>
  )
}
