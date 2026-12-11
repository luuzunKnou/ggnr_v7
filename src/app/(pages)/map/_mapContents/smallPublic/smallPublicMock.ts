/**
 * 소규모 공공시설 — 화면·스토어 공통 타입.
 * (목업 시드·예시 PDF 경로는 제거. 실데이터는 DB·첨부 API.)
 */

import type {
  SmallPublicCandidate,
  SmallPublicClass,
  SmallPublicFacType,
  SmallPublicGrade,
} from './smallPublicConfig'
import type { SmallPublicCheckForm, SmallPublicCheckValues } from './smallPublicCheckForms'
import type { SmallPublicClassForm, SmallPublicClassValues } from './smallPublicClassForms'
import type { SmallPublicCandidateResult } from './smallPublicCandidateForms'

/** 첨부 용도 — 후보지평가 / 안전점검 / 그 외 */
export type SmallPublicFileKind = 'candidate' | 'safety' | 'other'

export type SmallPublicFile = {
  id: string
  name: string
  url?: string
  kind: SmallPublicFileKind
}

/** @deprecated 피해이력 전용 UI 폐기 — 타입만 호환 유지 */
export type SmallPublicDamageEvent = {
  id: string
  occurredOn: string
  itemCode: string | null
  qty: number | null
  overrideSupportIndex: number | null
  note?: string
}

export type SmallPublicFacility = {
  id: string
  mngNo: string
  name: string
  geomCode: string
  type: SmallPublicFacType
  emd: string
  ri: string
  address: string
  startXy: string
  endXy: string
  /** @deprecated 화면 미표시 — 점검은 SmallPublicInspection */
  riskRank: string
  /** @deprecated 화면 미표시 */
  riskScore: string
  benefitArea: string
  riskDate: string
  /** @deprecated 화면 미표시 */
  surveyDate: string
  /** @deprecated 화면 미표시 */
  surveyor: string
  candidate: SmallPublicCandidate
  length: string
  width: string
  height: string
  parentFacId: string | null
  parentFacName: string
  /** EPSG:5187 — 선은 좌표 목록, 점은 한 좌표 */
  coords: [number, number] | [number, number][] | null
  /** 첨부파일 탭 */
  planFiles: SmallPublicFile[]
  /** @deprecated 피해이력 탭 제거 — 빈 배열 유지 */
  damageEvents: SmallPublicDamageEvent[]
  /** 계속 점검 대상(예외) */
  inspectionTarget: boolean
}

export type SmallPublicInspection = {
  id: string
  facilityId: string
  date: string
  inspector: string
  score: number
  grade: SmallPublicGrade
  classResult: SmallPublicClass
  classEval: { form: SmallPublicClassForm; values: SmallPublicClassValues; total: number } | null
  reportId?: string | null
  remark: string
  form: SmallPublicCheckForm
  values: SmallPublicCheckValues
  file?: SmallPublicFile | null
  classFile?: SmallPublicFile | null
  fieldFile?: SmallPublicFile | null
  files?: SmallPublicFile[]
}

export function smallPublicInspectionFiles(i: SmallPublicInspection | null | undefined): SmallPublicFile[] {
  if (!i) return []
  if (i.files) return i.files
  return [i.file, i.classFile, i.fieldFile].filter((f): f is SmallPublicFile => !!f)
}

export type SmallPublicCandidateEval = {
  id: string
  facilityId: string
  date: string
  evaluator: string
  result: SmallPublicCandidateResult
  remark: string
  file: SmallPublicFile | null
}

/** @deprecated 안전자료 전용 UI 폐기 — 시드 호환용 타입만 유지 */
export type SmallPublicSafetyDoc = {
  id: string
  facilityId: string
  date: string
  person: string
  remark: string
  files: SmallPublicFile[]
  includes: { risk: boolean; field: boolean; class: boolean }
}

export function isSmallPublicLine(coords: SmallPublicFacility['coords']): coords is [number, number][] {
  return Array.isArray(coords?.[0])
}
