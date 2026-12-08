'use client'

/**
 * 경보 목업 저장소 — 새로고침 전까지만 유지
 */

import { useSyncExternalStore } from 'react'
import type { OdorAckMode, OdorAlertGrade } from './odorAlertConfig'
import { getOdorV2Stations } from '@/app/(pages)/(index)/odorPhV2/odorPhDashboardMock'
import {
  createOdorAckHistoryMock,
  createOdorAlertMockRows,
  stationFields,
  type OdorAckHistoryRow,
  type OdorAlertRow,
} from './odorAlertMock'

type State = {
  alerts: OdorAlertRow[]
  history: OdorAckHistoryRow[]
  /** 팝업용 — 방금 추가된 신규 경보 id */
  latestPopupAlertId: string | null
}

function initialState(): State {
  return {
    alerts: createOdorAlertMockRows(),
    history: createOdorAckHistoryMock(),
    latestPopupAlertId: null,
  }
}

let state: State | null = null
const listeners = new Set<() => void>()
let histSeq = 100
let alertSeq = 100

function getState(): State {
  if (!state) state = initialState()
  return state
}

function setState(next: State) {
  state = next
  listeners.forEach((l) => l())
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function useOdorAlertStore(): State {
  return useSyncExternalStore(subscribe, getState, getState)
}

export function acknowledgeOdorAlerts(params: {
  alertIds: string[]
  reason: string
  mode: OdorAckMode
  actor?: string
}): void {
  const reason = params.reason.trim()
  if (params.alertIds.length === 0) return
  const actor = params.actor?.trim() || '목업사용자'
  const at = new Date().toISOString()
  const cur = getState()
  const idSet = new Set(params.alertIds)
  const nextAlerts = cur.alerts.map((a) => (idSet.has(a.id) ? { ...a, acked: true } : a))
  const added: OdorAckHistoryRow[] = []
  for (const id of params.alertIds) {
    const row = cur.alerts.find((a) => a.id === id)
    if (!row || row.acked) continue
    histSeq += 1
    added.push({
      id: `ah-${histSeq}`,
      alertId: row.id,
      sensorLabel: row.sensorLabel,
      mode: params.mode,
      reason,
      actor,
      at,
      kind: row.kind,
      grade: row.grade,
    })
  }
  setState({
    ...cur,
    alerts: nextAlerts,
    history: [...added, ...cur.history],
  })
}

/** 신규 경보 시뮬레이션 (자동 팝업용) */
export function pushMockNewOdorAlert(): string {
  const cur = getState()
  alertSeq += 1
  const id = `oa-new-${alertSeq}`
  /* 3건 중 1건은 통신장애, 나머지는 악취(주의·심각 번갈아) */
  const isFault = alertSeq % 3 === 0
  const grade = (alertSeq % 2 === 0 ? 4 : 3) as OdorAlertGrade
  /* 공통 측정지점 19곳을 차례로 돌며 신규 경보 지점으로 사용 */
  const stations = getOdorV2Stations()
  const station = stations[alertSeq % stations.length]
  const row: OdorAlertRow = {
    id,
    kind: isFault ? 'fault' : 'odor',
    grade: isFault ? null : grade,
    ...stationFields(station?.sensorKey ?? 0),
    occurredAt: new Date().toISOString(),
    acked: false,
    recovered: false,
    sensorKey: station?.sensorKey ?? 0,
    ppm: grade === 3 ? 3.2 : 8.4,
    scrubberAutoOn: isFault ? null : grade === 3,
    /* 통신 두절 기준(30분 미수신) 직전의 마지막 수신 시각 */
    lastRecvAt: isFault ? new Date(Date.now() - 30 * 60 * 1000).toISOString() : null,
  }
  setState({
    ...cur,
    alerts: [row, ...cur.alerts],
    latestPopupAlertId: id,
  })
  return id
}

export function clearOdorAlertPopup(): void {
  const cur = getState()
  if (!cur.latestPopupAlertId) return
  setState({ ...cur, latestPopupAlertId: null })
}

export function resetOdorAlertMockStore(): void {
  state = initialState()
  listeners.forEach((l) => l())
}
