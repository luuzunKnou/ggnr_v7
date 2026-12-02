/**
 * tiles_jpg 폴더명(satellite_YYYY[_…]) → 화면·이력 표시 라벨
 * (배경지도 선택·관망 배경영상 데이터요청 이력 공통)
 */
export function buildLabelFromOrthoFolder(id: string): string | null {
  const m = /^satellite_(\d{4})(?:_([^_]+)(?:_(.+))?)?$/i.exec(String(id ?? '').trim())
  if (!m) return null
  const year = m[1]
  const seg3 = (m[2] ?? '').trim()
  const seg4 = (m[3] ?? '').trim()
  if (/^\d+$/.test(seg3)) return seg4 || `항공영상(${year})`
  return seg3 || `항공영상(${year})`
}

/** 데이터요청 이력용 배경영상 레이어명 — 영문키·이중 감싸기 없이 표시명만 */
export function backgroundAerialLayerKor(aerialId: string): string {
  const id = String(aerialId ?? '').trim()
  if (!id || id === 'wms') return '배경영상'
  if (/^(배경영상|항공영상)\(.+\)$/.test(id)) return id
  const fromRule = buildLabelFromOrthoFolder(id)
  if (fromRule) return fromRule
  return `배경영상(${id})`
}
