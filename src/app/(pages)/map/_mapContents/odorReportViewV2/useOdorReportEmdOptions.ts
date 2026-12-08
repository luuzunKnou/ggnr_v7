'use client'
import { useEffect, useMemo, useState } from 'react'
import type { OdorSensorListItem } from '@/service/odorSensorService'
import { withBasePath } from '@/lib/basePath'
import { buildDashboardGradeMock } from '@/app/(pages)/(index)/odorPhV2/odorPhDashboardMock'
import { buildOdorStationRows } from '@/app/(pages)/map/_mapContents/odorStationListV2/odorStationListRows'

export type EmdOption = { value: string; label: string }

/**
 * 보고서 행정동 선택지 — 관제 지점 V2와 같은 출처.
 * /api/odor/sensors → 관제 지점 행(buildOdorStationRows) → 행정동 중복 제거·가나다순.
 * 불러오는 중이거나 실패하면 빈 목록.
 */
export function useOdorReportEmdOptions(): EmdOption[] {
  const [sensors, setSensors] = useState<OdorSensorListItem[]>([])

  useEffect(() => {
    const ctrl = new AbortController()
    void (async () => {
      try {
        const res = await fetch(withBasePath('/api/odor/sensors'), {
          cache: 'no-store',
          credentials: 'same-origin',
          signal: ctrl.signal,
        })
        const json = (await res.json()) as { success?: boolean; data?: OdorSensorListItem[] }
        if (res.ok && json.success && Array.isArray(json.data)) setSensors(json.data)
      } catch {
        /* 중단·네트워크 오류 — 빈 목록 유지 */
      }
    })()
    return () => ctrl.abort()
  }, [])

  return useMemo(() => {
    const { points } = buildDashboardGradeMock(sensors)
    const names = new Set(
      buildOdorStationRows(sensors, points)
        .map((r) => r.emdNm.trim())
        .filter((nm) => nm && nm !== '—' && nm !== '-')
    )
    return [...names]
      .sort((a, b) => a.localeCompare(b, 'ko'))
      .map((nm) => ({ value: nm, label: nm }))
  }, [sensors])
}
