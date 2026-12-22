import { Fill, Stroke, Style } from 'ol/style'

export type MapSheetScaleOption = { key: string; label: string }

export type MapSheetSelection = { sheetId: string; sheetNo: string }

export const MAP_SHEET_LAYER_PROP = 'mapSheetSelectLayer'

export const MAP_SHEET_SEARCH_HEADER = '도엽 검색 결과'

export const MAP_SHEET_GRID_STYLE = new Style({
  fill: new Fill({ color: 'rgba(96, 165, 250, 0.28)' }),
  stroke: new Stroke({ color: 'rgba(37, 99, 235, 0.55)', width: 1 }),
})

export const MAP_SHEET_SELECTED_STYLE = new Style({
  fill: new Fill({ color: 'rgba(239, 68, 68, 0.55)' }),
  stroke: new Stroke({ color: 'rgba(220, 38, 38, 1)', width: 2 }),
  zIndex: 1,
})

/** 검색 후 — 안의 시설을 가리지 않게 테두리만 */
export const MAP_SHEET_RESULT_STYLE = new Style({
  stroke: new Stroke({ color: 'rgba(220, 38, 38, 1)', width: 2.5 }),
})
