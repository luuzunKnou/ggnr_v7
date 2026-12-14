'use client'

/**
 * 정비계획 등에서 후보지 시설 상세로 이동할 때 쓰는 신호.
 * map-layout 이 후보지를 연 뒤, 후보지 shell 이 시설 id 로 상세를 연다.
 */
import { useSyncExternalStore } from 'react'

type OpenReq = { facilityId: string; seq: number }

let seq = 0
let latest: OpenReq | null = null
const listeners = new Set<() => void>()

export function requestOpenSmallPublicFacility(facilityId: string) {
  const id = String(facilityId ?? '').trim()
  if (!id) return
  seq += 1
  latest = { facilityId: id, seq }
  listeners.forEach((l) => l())
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function useSmallPublicOpenFacilityRequest(): OpenReq | null {
  return useSyncExternalStore(
    subscribe,
    () => latest,
    () => null
  )
}
