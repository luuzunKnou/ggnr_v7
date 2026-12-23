'use client'

import { call } from '@/lib/api'
import {
  getRowValueByField,
  type DefineFieldLike,
} from '../../_mapComponents/standard/defineLayerRowUtils'
import type { WtlMappedFacilityTarget } from '../wtlAdmin/facility/WtlFacilityRelatedDetailFloating'
import {
  FACILITY_INFO_BY_FTR_IDN_FIELDS_BY_SOURCE,
  facilityNameLookupFieldsForSource,
  isFacilityDetailTargetTable,
  isFacilityInfoByFtrIdnSource,
  isFacilityNameLookupSource,
  resolveFacilityInfoByFieldMatch,
  resolveFacilityInfoByFtrIdn,
  resolveFacilityNameLookupTargetBySuffix,
} from './layerClickDetailRelatedConfig'

type FacilityListRow = {
  name?: string
  record?: Record<string, unknown>
}

function normalizeName(v: unknown): string {
  return String(v ?? '')
    .trim()
    .toLowerCase()
}

function resolveFtrIdnFromRecord(record: Record<string, unknown> | undefined): string {
  if (!record) return ''
  const v = getRowValueByField(record, 'ftr_idn')
  return v != null ? String(v).trim() : ''
}

/**
 * 설비관리와 동일 — 필드가 가압장명·정수장명이면 현재 행 ftr_idn 으로 대상 지정.
 */
export function buildFacilityInfoByFtrIdnTarget(
  fieldName: string,
  korName: unknown,
  ftrIdn: string,
  schema = 'layer'
): WtlMappedFacilityTarget | null {
  const id = String(ftrIdn ?? '').trim()
  if (!id) return null
  const def = resolveFacilityInfoByFtrIdn(fieldName, korName)
  if (!def) return null
  return {
    table: def.table,
    schema,
    title: def.title,
    fieldsTable: def.fieldsTable,
    ftrIdn: id,
  }
}

export type FacilityInfoSearchKind = 'byFtrIdn' | 'byNameLookup' | 'byFieldMatch'

/**
 * 칸 값과 대상 테이블 항목이 같으면 그 상세를 연다.
 * 값이 비어 있으면 대상 없이 안내만 반환한다.
 */
export function buildFacilityInfoByFieldMatchTarget(
  sourceTableKey: string,
  fieldName: string,
  rawValue: unknown,
  schema = 'layer'
): { target: WtlMappedFacilityTarget | null; error: string | null } {
  const def = resolveFacilityInfoByFieldMatch(sourceTableKey, fieldName)
  if (!def) {
    return { target: null, error: '배수설비구역을 찾을 수 없습니다.' }
  }
  const value = rawValue != null ? String(rawValue).trim() : ''
  if (!value) {
    return { target: null, error: '조회할 값이 없습니다.' }
  }
  return {
    target: {
      table: def.table,
      schema,
      title: def.title,
      fieldsTable: def.fieldsTable,
      ftrIdn: '',
      eqField: def.matchField,
      eqValue: value,
    },
    error: null,
  }
}

/**
 * 소스 테이블·필드에 Search(시설 상세보기)를 달지 여부.
 * - 가압장·배수지·정수장 본 시설: 비노출
 * - byFtrIdn: 펌프(가압장명·정수장명)·흡수정(가압장명)
 * - byFieldMatch: 배수설비 배수구역 → 배수설비구역 지형지물부호
 * - byNameLookup: 염소(inf_nam)·수질(mtr_nam) 고정 컬럼
 */
export function shouldShowFacilityInfoSearch(params: {
  sourceTableKey: string
  fieldName: string
  korName: unknown
  fields: readonly DefineFieldLike[]
}): FacilityInfoSearchKind | null {
  const source = String(params.sourceTableKey ?? '')
    .trim()
    .toLowerCase()
  const field = String(params.fieldName ?? '')
    .trim()
    .toLowerCase()
  if (!field || !source) return null
  if (isFacilityDetailTargetTable(source)) return null

  if (isFacilityInfoByFtrIdnSource(source)) {
    const allowed =
      FACILITY_INFO_BY_FTR_IDN_FIELDS_BY_SOURCE[source] ?? []
    const fieldAllowed = allowed.some((f) => f.toLowerCase() === field)
    if (fieldAllowed && resolveFacilityInfoByFtrIdn(field, params.korName)) {
      return 'byFtrIdn'
    }
  }

  if (resolveFacilityInfoByFieldMatch(source, field)) return 'byFieldMatch'

  if (!isFacilityNameLookupSource(source)) return null
  const allowed = facilityNameLookupFieldsForSource(source)
  if (!allowed.some((f) => f.toLowerCase() === field)) return null
  return 'byNameLookup'
}

/**
 * 가압장·배수지·정수장 시설명(목록 name)과 값 일치 1건 조회.
 * 사업장명 접미(정수장·배수지·가압장)가 있으면 해당 시설만 조회.
 */
export async function lookupFacilityByShowTitleValue(params: {
  value: string
  schema?: string
}): Promise<{ target: WtlMappedFacilityTarget | null; error: string | null }> {
  const value = String(params.value ?? '').trim()
  const schema = String(params.schema ?? 'layer').trim() || 'layer'
  if (!value) {
    return { target: null, error: '조회할 값이 없습니다.' }
  }
  const needle = normalizeName(value)
  const bySuffix = resolveFacilityNameLookupTargetBySuffix(value)
  if (!bySuffix) {
    return {
      target: null,
      error: '사업장명이 정수장·배수지·가압장으로 끝나야 합니다.',
    }
  }

  for (const t of [bySuffix]) {
    try {
      const res = await call('', 'POST', {
        service: 'wtlFacilityService',
        action: 'listFacilityRows',
        params: {
          table: t.table,
          schema,
          keyword: value,
          limit: 50,
          offset: 0,
        },
      })
      const data = (res?.data ?? res) as { rows?: FacilityListRow[] } | undefined
      const rows = Array.isArray(data?.rows) ? data.rows : []
      // listFacilityRows 의 name 은 show_title 필드 기반 — 완전 일치만 채택
      const exact = rows.find((r) => normalizeName(r.name) === needle) ?? null
      if (!exact) continue
      const ftrIdn = resolveFtrIdnFromRecord(exact.record)
      if (!ftrIdn) continue
      return {
        target: {
          table: t.table,
          schema,
          title: t.title,
          fieldsTable: t.fieldsTable,
          ftrIdn,
        },
        error: null,
      }
    } catch {
      /* 다음 대상 테이블 계속 */
    }
  }

  return { target: null, error: '일치하는 시설을 찾을 수 없습니다.' }
}
