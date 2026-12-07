import { useSyncExternalStore } from 'react'
import {
  ensureOdorComplaintHistoriesForStatus,
  type OdorComplaintLinkMock,
} from '@/app/(pages)/(index)/odorPhV2/odorPhDashboardMock'
import { buildOdorComplaintSeedItems } from '@/app/(pages)/(index)/odorPhV2/odorComplaintSeed'
import { odorComplaintNumericKey } from '../odorComplaintV2/odorComplaintConfig'
import { MOCK_ODOR_ACTION_ITEMS } from './odorActionMock'
import { ODOR_ACTION_TYPE_OPTIONS, odorActionNumericKey } from './odorActionConfig'

/**
 * 민원관리 ↔ 조치내역 공유 저장소.
 *
 * «민원 조치» 유형의 조치내역은 relatedComplaintId 로 원 민원과 묶이며,
 * 아래 SHARED_KEYS 항목은 어느 쪽에서 저장해도 상대편에 즉시 반영된다.
 * 두 메뉴는 닫았다 열어도 같은 데이터를 본다(실 연동 시 API 호출로 교체).
 */
type Row = OdorComplaintLinkMock
type State = { complaints: Row[]; actions: Row[] }

const CIVIL_ACTION_TYPE = ODOR_ACTION_TYPE_OPTIONS[0]

/** 민원 ↔ 민원 조치 사이에서 같이 움직이는 필드 */
const SHARED_KEYS = [
  'title',
  'emdNm',
  'status',
  'receivedAt',
  'dueAt',
  'sensorLabel',
  'complainant',
  'phone',
  'content',
  'locationNote',
  'lon',
  'lat',
  'histories',
] as const satisfies readonly (keyof Row)[]

function pickShared(src: Row): Partial<Row> {
  const out: Partial<Row> = {}
  for (const k of SHARED_KEYS) (out as Record<string, unknown>)[k] = src[k]
  return out
}

function isLinkedCivilAction(a: Row, complaintId: string): boolean {
  return a.type === CIVIL_ACTION_TYPE && a.relatedComplaintId === complaintId
}

function normalize(row: Row, seedKey: number): Row {
  return {
    ...row,
    histories: ensureOdorComplaintHistoriesForStatus(row.status, row.histories, {
      receivedAt: row.receivedAt,
      seedKey,
    }),
  }
}

function buildInitialState(): State {
  const complaints = buildOdorComplaintSeedItems()
  const actions = MOCK_ODOR_ACTION_ITEMS.map((a) => {
    const base = normalize(a, odorActionNumericKey(a.id))
    const origin =
      a.type === CIVIL_ACTION_TYPE && a.relatedComplaintId
        ? complaints.find((c) => c.id === a.relatedComplaintId)
        : undefined
    return origin ? { ...base, ...pickShared(origin) } : base
  })
  return { complaints, actions }
}

let state: State = buildInitialState()
const listeners = new Set<() => void>()

function commit(next: State) {
  state = next
  listeners.forEach((l) => l())
}

function upsert(list: Row[], row: Row): Row[] {
  const idx = list.findIndex((c) => c.id === row.id)
  if (idx < 0) return [row, ...list]
  const next = [...list]
  next[idx] = row
  return next
}

/** 민원 저장 — 연결된 민원 조치에도 공통 필드를 반영 */
export function saveOdorComplaintShared(row: Row): Row {
  const saved = normalize(row, odorComplaintNumericKey(row.id))
  const shared = pickShared(saved)
  commit({
    complaints: upsert(state.complaints, saved),
    actions: state.actions.map((a) => (isLinkedCivilAction(a, saved.id) ? { ...a, ...shared } : a)),
  })
  return saved
}

/** 민원 삭제 — 연결된 민원 조치는 남기되 연결만 해제 */
export function deleteOdorComplaintShared(id: string) {
  commit({
    complaints: state.complaints.filter((c) => c.id !== id),
    actions: state.actions.map((a) =>
      a.relatedComplaintId === id ? { ...a, relatedComplaintId: undefined } : a
    ),
  })
}

/** 조치내역 저장 — 민원 조치면 연결된 민원에도 공통 필드를 반영 */
export function saveOdorActionShared(row: Row): Row {
  const saved = normalize(row, odorActionNumericKey(row.id))
  const relId = saved.type === CIVIL_ACTION_TYPE ? saved.relatedComplaintId : undefined
  const shared = pickShared(saved)
  commit({
    actions: upsert(state.actions, saved),
    complaints: relId
      ? state.complaints.map((c) => (c.id === relId ? { ...c, ...shared } : c))
      : state.complaints,
  })
  return saved
}

export function deleteOdorActionShared(id: string) {
  commit({ ...state, actions: state.actions.filter((a) => a.id !== id) })
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}
const getSnapshot = () => state

export function useOdorComplaintActionStore(): State {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot)
}
