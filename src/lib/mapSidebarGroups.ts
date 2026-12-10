/**
 * 지도 사이드바 서비스 그룹 — 부모 호버 시 오른쪽 드롭다운에 자녀 표시.
 */

export type MapSidebarGroupDef = {
  id: string
  /** 사이드바에 보이는 그룹 라벨 */
  label: string
  /** 그룹 버튼 아이콘으로 쓸 서비스 (iconKey 없을 때) */
  iconSerEng: string
  /** public/image/serviceListIcon/{iconKey}.svg — 있으면 서비스 아이콘 대신 사용 */
  iconKey?: string
  /** 묶을 ser_eng 순서 */
  members: readonly string[]
}

/** 그룹 UI를 쓰는 시스템(sys_key). 건설행정(build) 등은 개별 메뉴 */
export const MAP_SIDEBAR_GROUP_SYSTEM_KEYS = new Set(['road'])

/**
 * 도로행정 그룹 묶음.
 * 멤버 1개인 항목은 빌더가 개별 메뉴로 둔다(순서 유지용).
 */
export const MAP_SIDEBAR_GROUPS: readonly MapSidebarGroupDef[] = [
  {
    id: 'road',
    label: '도로',
    iconSerEng: 'roadNetwork',
    iconKey: 'sidebarGroupRoad',
    members: ['roadNetwork', 'roadLedger', 'bikeRoad'],
  },
  {
    id: 'traffic',
    label: '교통정보',
    iconSerEng: 'roadCCTV',
    members: ['roadCCTV'],
  },
  {
    id: 'facility',
    label: '시설관리',
    iconSerEng: 'roadInfra',
    members: ['roadInfra'],
  },
  {
    id: 'lighting',
    label: '조명',
    iconSerEng: 'securityLight',
    iconKey: 'sidebarGroupLighting',
    members: ['securityLight', 'streetLight'],
  },
  {
    id: 'safety',
    label: '안전',
    iconSerEng: 'roadFMS',
    iconKey: 'sidebarGroupSafety',
    members: ['roadFMS', 'steepSlopeSafety'],
  },
  {
    id: 'landProperty',
    label: '용지·재산',
    iconSerEng: 'unpaidLandCompensation',
    iconKey: 'sidebarGroupLandProperty',
    members: ['unpaidLandCompensation', 'buildPublicLand'],
  },
  {
    id: 'spatialCadastral',
    label: '공간분석',
    iconSerEng: 'dataQuery',
    iconKey: 'sidebarGroupSpatial',
    members: ['dataQuery', 'changeHistory', 'parcelAnalysis', 'privateLandAnalysis'],
  },
  {
    id: 'workTools',
    label: '업무도구',
    iconSerEng: 'roadDoc',
    iconKey: 'sidebarGroupWorkTools',
    members: ['roadDoc', 'memo', 'complaint'],
  },
  {
    id: 'shapeEditor',
    label: '도형편집기',
    iconSerEng: 'shapeEditor',
    members: ['shapeEditor'],
  },
]

export type MapSidebarNavEntry =
  | { kind: 'service'; serEng: string }
  | { kind: 'group'; group: MapSidebarGroupDef; memberSerEngs: string[] }

/**
 * - 그룹은 정의 순, 멤버는 그룹 members 순(현재 시스템에 있는 것만)
 * - 멤버가 1개뿐이면 그룹 없이 개별 메뉴로 둠
 * - 미분류 서비스는 serviceList 순으로 뒤에 붙임
 */
export function buildMapSidebarNavEntries(
  serviceKeysInOrder: string[],
  groups: readonly MapSidebarGroupDef[] | null | undefined = MAP_SIDEBAR_GROUPS
): MapSidebarNavEntry[] {
  if (!groups?.length) {
    return serviceKeysInOrder.map((serEng) => ({ kind: 'service' as const, serEng }))
  }

  const visible = new Set(serviceKeysInOrder)
  const grouped = new Set<string>()
  const out: MapSidebarNavEntry[] = []

  for (const group of groups) {
    const memberSerEngs = group.members.filter((m) => visible.has(m))
    if (memberSerEngs.length === 0) continue
    if (memberSerEngs.length === 1) {
      out.push({ kind: 'service', serEng: memberSerEngs[0] })
      grouped.add(memberSerEngs[0])
      continue
    }
    for (const m of memberSerEngs) grouped.add(m)
    out.push({ kind: 'group', group, memberSerEngs })
  }

  for (const key of serviceKeysInOrder) {
    if (grouped.has(key)) continue
    out.push({ kind: 'service', serEng: key })
  }

  return out
}
