/**
 * 소교량 리 묶음 — 화면·이관용 헬퍼.
 * 정비계획 DB에는 읍면·리·구간마다 통합 1건(시설명 비움, sisul_fac_name·sisul_list)을 둔다.
 * 안전점검 이관 목록에서는 같은 리를 묶음 한 줄로 보여 주고, 서버가 통합 행에 시설명을 목록으로 넣는다.
 * 리는 시설명 앞부분(고성리_소교량_001 → 고성리)으로 정한다.
 */
export const BRIDGE_GROUP_SUFFIX = '_소교량_통합'

/** 이관 목록에서 묶음 줄을 구분하는 행 id 접두 */
export const BRIDGE_GROUP_ROW_PREFIX = 'bridge-group:'

export function bridgeRiOfName(name: string): string {
  return String(name ?? '').split('_')[0]?.trim() ?? ''
}

export function bridgeGroupCodeOfRi(ri: string): string {
  return `${ri}${BRIDGE_GROUP_SUFFIX}`
}

/** 소교량 시설명 → 묶음 관리번호 */
export function bridgeGroupCodeOfName(name: string): string {
  return bridgeGroupCodeOfRi(bridgeRiOfName(name))
}

/** 묶음 관리번호 → 리 */
export function bridgeRiOfGroupCode(groupCode: string): string {
  return groupCode.endsWith(BRIDGE_GROUP_SUFFIX) ? groupCode.slice(0, -BRIDGE_GROUP_SUFFIX.length) : groupCode
}

export function bridgeGroupRowId(groupCode: string): string {
  return `${BRIDGE_GROUP_ROW_PREFIX}${groupCode}`
}

export function groupCodeOfRowId(rowId: string): string | null {
  return rowId.startsWith(BRIDGE_GROUP_ROW_PREFIX) ? rowId.slice(BRIDGE_GROUP_ROW_PREFIX.length) : null
}

/** 통합시설물 목록(varchar 쉼표 구분) → 시설명 배열 */
export function parseSisulList(raw: string | null | undefined): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const part of String(raw ?? '').split(',')) {
    const name = part.trim()
    if (!name || seen.has(name)) continue
    seen.add(name)
    out.push(name)
  }
  return out
}

/** 기존 목록에 시설명을 중복 없이 이어 붙인다 */
export function mergeSisulList(existing: string | null | undefined, names: string[]): string {
  return parseSisulList([...parseSisulList(existing), ...names].join(',')).join(',')
}

export function isBridgeGroupName(name: string): boolean {
  return String(name ?? '').trim().endsWith(BRIDGE_GROUP_SUFFIX)
}
