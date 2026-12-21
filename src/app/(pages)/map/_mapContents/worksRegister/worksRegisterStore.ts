/** 발주관리 자료 — 발주관리·사업현황 메뉴 공용 (예시 자료, 새로고침 시 초기화) */

import { useSyncExternalStore } from 'react'
import { markChecklistThrough } from './worksRegisterChecklist'
import {
  getInitialWorksRegisterRows,
  WORKS_REGISTER_DEMO_CHECKLIST_DEFAULT,
  WORKS_REGISTER_DEMO_CHECKLIST_THROUGH,
  type WorksRegisterRecord,
  type WorksRegisterStageId,
} from './worksRegisterMock'

export type WorksRegisterSelectRequest = {
  id: string
  stage: WorksRegisterStageId
  /** 같은 사업·단계 재요청 구분 */
  seq: number
}

let records: WorksRegisterRecord[] | null = null
let selectRequest: WorksRegisterSelectRequest | null = null
let selectSeq = 0
const listeners = new Set<() => void>()

function emit() {
  for (const l of listeners) l()
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

function buildInitialRecords(): WorksRegisterRecord[] {
  return getInitialWorksRegisterRows().map((r) => {
    const through =
      r.id in WORKS_REGISTER_DEMO_CHECKLIST_THROUGH
        ? WORKS_REGISTER_DEMO_CHECKLIST_THROUGH[r.id]
        : WORKS_REGISTER_DEMO_CHECKLIST_DEFAULT
    return through ? markChecklistThrough(r, through) : r
  })
}

export function getWorksRegisterRecords(): WorksRegisterRecord[] {
  if (!records) records = buildInitialRecords()
  return records
}

export function setWorksRegisterRecords(
  next: WorksRegisterRecord[] | ((prev: WorksRegisterRecord[]) => WorksRegisterRecord[])
) {
  const prev = getWorksRegisterRecords()
  records = typeof next === 'function' ? next(prev) : next
  emit()
}

export function useWorksRegisterRecords(): WorksRegisterRecord[] {
  return useSyncExternalStore(subscribe, getWorksRegisterRecords, getWorksRegisterRecords)
}

/** 사업현황 등 다른 메뉴에서 발주관리 상세 열기 요청 */
export function requestWorksRegisterSelect(id: string, stage: WorksRegisterStageId) {
  selectSeq += 1
  selectRequest = { id, stage, seq: selectSeq }
  emit()
}

export function clearWorksRegisterSelectRequest() {
  if (!selectRequest) return
  selectRequest = null
  emit()
}

function getSelectRequest() {
  return selectRequest
}

export function useWorksRegisterSelectRequest(): WorksRegisterSelectRequest | null {
  return useSyncExternalStore(subscribe, getSelectRequest, () => null)
}
