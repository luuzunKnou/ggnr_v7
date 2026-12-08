/** 하수악취 관제 다크 팔레트 — B(미드나잇 운영, 내부 id 'c') 고정 */
export type OdorScadaPaletteId = 'c'
export const ODOR_SCADA_PALETTE_ATTR = 'data-odor-scada-palette'
export function readOdorScadaPalette(): OdorScadaPaletteId {
  return 'c'
}
/** html.dark_v2 에 팔레트 data 속성 반영 (사이드바·패널 CSS 변수 공유) */
export function applyOdorScadaPalette(id: OdorScadaPaletteId) {
  if (typeof document === 'undefined') return
  document.documentElement.setAttribute(ODOR_SCADA_PALETTE_ATTR, id)
}
export function clearOdorScadaPaletteAttr() {
  if (typeof document === 'undefined') return
  document.documentElement.removeAttribute(ODOR_SCADA_PALETTE_ATTR)
}
