/**
 * 도로 사이드바 — 단층 레이어 메뉴(보안등·가로등·급경사지).
 * 클릭 시 LayerDataPanel + 해당 WMS 레이어를 연다.
 */

export type RoadSingleLayerMenuDef = {
  serEng: string
  tableName: string
  title: string
}

export const ROAD_SINGLE_LAYER_MENUS: readonly RoadSingleLayerMenuDef[] = [
  {
    serEng: 'steepSlopeSafety',
    tableName: 'sfl_stsl_ps',
    title: '급경사지 안전점검',
  },
  {
    serEng: 'securityLight',
    tableName: 'rdl_sclt_ps',
    title: '보안등',
  },
  {
    serEng: 'streetLight',
    tableName: 'rdl_stlt_ps',
    title: '가로등',
  },
]

export const ROAD_SINGLE_LAYER_MENU_KEYS = new Set(
  ROAD_SINGLE_LAYER_MENUS.map((m) => m.serEng)
)

export function getRoadSingleLayerMenu(
  openedTokens: string[]
): RoadSingleLayerMenuDef | null {
  for (const m of ROAD_SINGLE_LAYER_MENUS) {
    if (openedTokens.includes(m.serEng)) return m
  }
  return null
}
