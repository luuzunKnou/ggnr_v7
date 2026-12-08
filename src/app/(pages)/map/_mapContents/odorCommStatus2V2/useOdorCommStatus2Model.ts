'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  buildNodeViews,
  expandFilterWithAncestors,
  filterNodeViews,
} from './odorCommStatus2Judge'
import { createOdorCommStatus2Graph } from './odorCommStatus2Mock'
import type { OdorCommNodeView, OdorCommStatusFilter } from './odorCommStatus2Types'
import { ODOR_COMM_AUTO_REFRESH_MS } from './odorCommStatus2Types'

function sensorsUnderGateway(
  all: OdorCommNodeView[],
  gatewayId: string
): OdorCommNodeView[] {
  return all.filter((n) => n.kind === 'sensor' && n.parentId === gatewayId)
}

export function useOdorCommStatus2Model() {
  const [tick, setTick] = useState(0)
  const [autoRefresh, setAutoRefresh] = useState(true)
  const [filter, setFilter] = useState<OdorCommStatusFilter>('all')
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [sensorDetailId, setSensorDetailId] = useState<string | null>(null)
  const [bannerDismissed, setBannerDismissed] = useState(false)

  const refresh = useCallback(() => setTick((t) => t + 1), [])

  useEffect(() => {
    if (!autoRefresh) return
    const id = window.setInterval(() => setTick((t) => t + 1), ODOR_COMM_AUTO_REFRESH_MS)
    return () => window.clearInterval(id)
  }, [autoRefresh])

  const graph = useMemo(() => createOdorCommStatus2Graph(Date.now()), [tick])
  const allViews = useMemo(() => buildNodeViews(graph), [graph])

  const visibleViews = useMemo(() => {
    const filtered = filterNodeViews(allViews, filter)
    return expandFilterWithAncestors(allViews, filtered)
  }, [allViews, filter])

  const visibleLinks = useMemo(() => {
    const ids = new Set(visibleViews.map((v) => v.id))
    return graph.links.filter((l) => ids.has(l.fromId) && ids.has(l.toId))
  }, [graph.links, visibleViews])

  const selected = useMemo(
    () => allViews.find((v) => v.id === selectedId) ?? null,
    [allViews, selectedId]
  )

  const sensorDetail = useMemo(
    () => allViews.find((v) => v.id === sensorDetailId) ?? null,
    [allViews, sensorDetailId]
  )

  const agencySensors = useMemo(() => {
    if (!selected || selected.kind !== 'gateway') return []
    return sensorsUnderGateway(allViews, selected.id)
  }, [allViews, selected])

  const disconnectSensors = useMemo(
    () => allViews.filter((v) => v.kind === 'sensor' && v.status === 'disconnect'),
    [allViews]
  )

  /** 상단 카드 — 센서 기준 정상장비·통신이상·센서 수 */
  const summary = useMemo(() => {
    const sensors = allViews.filter((v) => v.kind === 'sensor')
    let ok = 0
    let abnormal = 0
    for (const s of sensors) {
      if (s.status === 'ok') ok += 1
      else abnormal += 1
    }
    return {
      sensorCount: sensors.length,
      okCount: ok,
      abnormalCount: abnormal,
    }
  }, [allViews])

  const selectNode = useCallback((id: string) => {
    setSelectedId((prev) => {
      if (prev === id) {
        setSensorDetailId(null)
        return null
      }
      setSensorDetailId(null)
      return id
    })
  }, [])

  /** 동일 센서 재선택 시 상세 닫기 */
  const selectSensor = useCallback((id: string) => {
    setSensorDetailId((prev) => (prev === id ? null : id))
  }, [])

  const closeExpand = useCallback(() => {
    setSelectedId(null)
    setSensorDetailId(null)
  }, [])

  return {
    graph,
    allViews,
    visibleViews,
    visibleLinks,
    filter,
    setFilter,
    autoRefresh,
    setAutoRefresh,
    refresh,
    selectedId,
    selected,
    sensorDetail,
    agencySensors,
    selectNode,
    selectSensor,
    setSensorDetailId,
    closeExpand,
    expandOpen: selectedId != null,
    disconnectSensors,
    summary,
    bannerDismissed,
    setBannerDismissed,
    showBanner: !bannerDismissed && disconnectSensors.length > 0,
  }
}

export type OdorCommStatus2Model = ReturnType<typeof useOdorCommStatus2Model>
