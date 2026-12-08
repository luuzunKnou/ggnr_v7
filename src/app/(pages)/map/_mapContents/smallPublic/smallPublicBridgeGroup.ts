/**
 * 소교량 리 묶음 — 화면·이관용 헬퍼.
 * 정비계획 DB에는 소교량도 시설별 1건(구간별)이며, «○○리_소교량_통합»(예: 고성리_소교량_통합)은 화면 표시용 묶음 이름이다.
 * 안전점검 이관 목록에서는 같은 리를 묶음 한 줄로 보여 주고, 서버가 하위 소교량 시설로 풀어 넣는다.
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
