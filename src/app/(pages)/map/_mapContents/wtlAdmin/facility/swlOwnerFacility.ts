/**
 * 하수 설비의 소속시설(하수처리장) 찾기 — 상세 '소속시설' 바로보기·보고서·목록 행 선택 시 지도 이동 공용
 */
import { call } from '@/lib/api'
import { swlPlantOfRecord, swlPlantShortName } from '@/lib/swlAsset/swlAsset'
import { getRowValueByField } from '../../../_mapComponents/standard/defineLayerRowUtils'
import type { WtlMappedFacilityTarget } from './WtlFacilityRelatedDetailFloating'
import { facilityTabLabel, listFacilityGroupOptions } from './wtlFacilityCatalog'

/** 하수 설비의 소속시설 테이블 — 지금은 하수처리장만 (펌프장 설비가 생기면 소속시설 테이블 칸으로) */
const SWL_PLANT_TABLE = 'swl_dran_ps'

export type SwlOwnerFacility = {
  target: WtlMappedFacilityTarget
  record: Record<string, unknown>
  name: string
  /** 소속시설 도형(GeoJSON, EPSG:4326) — 목록에서 설비 행을 고르면 이 위치로 지도 이동 */
  geom: unknown | null
}
/** 소속시설 이름(짧은 이름) → 조회 결과. 처리장 목록은 바뀌지 않아 화면 동안 재사용 */
const swlOwnerCache = new Map<string, Promise<SwlOwnerFacility | null>>()
/**
 * 하수 설비 '소속시설' 값 → 하수처리장 레코드·상세 플로팅 대상.
 * 처리장은 십여 곳이라 모두 받아 이름(띄어쓰기·꼬리말 무시, 이름 없는 곳은 관리번호)으로 맞춤. 없으면 null
 */
export function resolveSwlOwnerFacility(ownerRaw: string): Promise<SwlOwnerFacility | null> {
  const owner = swlPlantShortName(String(ownerRaw ?? '').trim())
  const plantOpt = listFacilityGroupOptions(SWL_PLANT_TABLE)[0]
  if (!owner || !plantOpt) return Promise.resolve(null)
  const hit = swlOwnerCache.get(owner)
  if (hit) return hit
  const p = (async (): Promise<SwlOwnerFacility | null> => {
    const res = await call('', 'POST', {
      service: 'wtlFacilityService',
      action: 'listFacilityRows',
      params: { table: plantOpt.tableName, schema: plantOpt.schema, limit: 200, offset: 0 },
    })
    const data = (res?.data ?? res) as
      | { rows?: Array<{ record?: Record<string, unknown>; name?: string; geom?: unknown }> }
      | undefined
    const found = (Array.isArray(data?.rows) ? data.rows : []).find(
      (r) => r.record && swlPlantOfRecord(r.record) === owner
    )
    const record = found?.record
    const ftr = record ? String(getRowValueByField(record, 'ftr_idn') ?? '').trim() : ''
    if (!record || !ftr) return null
    return {
      record,
      name: String(found?.name ?? '').trim() || owner,
      geom: found?.geom ?? null,
      target: {
        table: plantOpt.tableName,
        schema: plantOpt.schema,
        title: facilityTabLabel(SWL_PLANT_TABLE) || '하수처리장',
        fieldsTable: plantOpt.tableName,
        ftrIdn: ftr,
      },
    }
  })()
  // 실패(네트워크 등)는 다음에 다시 시도하도록 캐시에서 뺌
  p.catch(() => swlOwnerCache.delete(owner))
  swlOwnerCache.set(owner, p)
  return p
}
