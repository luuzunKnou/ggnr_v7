/** 상수·하수행정 업무 메뉴 — 패널 키·제목 */

export const WTL_ADMIN_EMPTY_SER_ENGS = [
  'wtlAiAgent',
  'wtlNetworkMap',
  'wtlConstructionLedger',
  'wtlFacility',
  'wtlEquipment',
  'wtlSpatialAnalysis',
  'wtlWaterSupply',
  'wtlMeterLocation',
  'swlAiAgent',
  'swlNetworkMap',
  'swlConstructionLedger',
  'swlFacility',
  'swlDrainage',
  'swlPlantOps',
  'swlDrainageWork',
  'swlEquipment',
  'swlSpatialAnalysis',
  'swlConsPermit',
  'swlMaintenance',
  'swlCivil',
  'swlStats',
  'swlHandbook',
] as const

export type WtlAdminEmptySerEng = (typeof WTL_ADMIN_EMPTY_SER_ENGS)[number]
/** Workspace 등에서 쓰는 별칭 */
export type WtlAdminSerEng = WtlAdminEmptySerEng

export type WtlAdminEmptyBinding = {
  serEng: WtlAdminEmptySerEng
  title: string
}

const BINDINGS: Record<WtlAdminEmptySerEng, WtlAdminEmptyBinding> = {
  wtlAiAgent: {
    serEng: 'wtlAiAgent',
    title: 'AI Agent',
  },
  wtlNetworkMap: {
    serEng: 'wtlNetworkMap',
    title: '관망조회',
  },
  wtlConstructionLedger: {
    serEng: 'wtlConstructionLedger',
    title: '공사대장',
  },
  wtlFacility: {
    serEng: 'wtlFacility',
    title: '시설관리',
  },
  wtlEquipment: {
    serEng: 'wtlEquipment',
    title: '설비관리',
  },
  wtlSpatialAnalysis: {
    serEng: 'wtlSpatialAnalysis',
    title: '공간분석',
  },
  wtlWaterSupply: {
    serEng: 'wtlWaterSupply',
    title: '급수공사',
  },
  wtlMeterLocation: {
    serEng: 'wtlMeterLocation',
    title: '계량기위치',
  },
  swlAiAgent: {
    serEng: 'swlAiAgent',
    title: 'AI Agent',
  },
  swlNetworkMap: {
    serEng: 'swlNetworkMap',
    title: '관망조회',
  },
  swlConstructionLedger: {
    serEng: 'swlConstructionLedger',
    title: '공사대장',
  },
  swlFacility: {
    serEng: 'swlFacility',
    title: '처리시설',
  },
  swlDrainage: {
    serEng: 'swlDrainage',
    title: '배수설비',
  },
  swlPlantOps: {
    serEng: 'swlPlantOps',
    title: '처리시설 운영',
  },
  swlDrainageWork: {
    serEng: 'swlDrainageWork',
    title: '배수설비 업무',
  },
  swlEquipment: {
    serEng: 'swlEquipment',
    title: '설비관리',
  },
  swlSpatialAnalysis: {
    serEng: 'swlSpatialAnalysis',
    title: '공간분석',
  },
  swlConsPermit: {
    serEng: 'swlConsPermit',
    title: '인가·사용개시',
  },
  swlMaintenance: {
    serEng: 'swlMaintenance',
    title: '유지관리',
  },
  swlCivil: {
    serEng: 'swlCivil',
    title: '민원관리',
  },
  swlStats: {
    serEng: 'swlStats',
    title: '통계/보고서',
  },
  swlHandbook: {
    serEng: 'swlHandbook',
    title: '업무편람',
  },
}

export function isWtlAdminEmptySerEng(serEng: string): serEng is WtlAdminEmptySerEng {
  return (WTL_ADMIN_EMPTY_SER_ENGS as readonly string[]).includes(serEng)
}

export function isWtlAdminEmptyOpenedToken(token: string): boolean {
  return isWtlAdminEmptySerEng(String(token ?? '').trim())
}

export function findOpenedWtlAdminEmptySerEng(
  openedTokens: string[]
): WtlAdminEmptySerEng | null {
  for (const t of openedTokens) {
    const s = String(t ?? '').trim()
    if (isWtlAdminEmptySerEng(s)) return s
  }
  return null
}

export function getWtlAdminEmptyBinding(serEng: WtlAdminEmptySerEng): WtlAdminEmptyBinding {
  return BINDINGS[serEng]
}
