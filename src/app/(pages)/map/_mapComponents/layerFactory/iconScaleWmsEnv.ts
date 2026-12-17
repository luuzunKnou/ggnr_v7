import type Map from 'ol/Map'
import type BaseLayer from 'ol/layer/Base'

/** 스타일 크기 식의 버튼 값. 1이면 축척을 무시하고 18, 0이면 축척 단계 */
export const IGNORE_SCALE_ENV_KEY = 'ignore_scale'

/**
 * 공간분석 등 — 지하시설물 «점 레이어 축적 제한 해제»와 무관하게 항상 ignore_scale=1.
 * 레이어에 `layer.set(FORCE_IGNORE_SCALE_LAYER_KEY, true)` 로 표시.
 */
export const FORCE_IGNORE_SCALE_LAYER_KEY = 'forceIgnoreScaleEnv'

function isLayerSizeEnvKey(key: string): boolean {
  if (key === 'Default Styler_size') return true
  if (key.endsWith('_label_size')) return false
  return key.endsWith('_size')
}

/** ignore_scale만 0/1로 바꾸고 나머지 ENV(크기 등)는 유지 */
export function setIgnoreScaleFlag(current: string | undefined, ignoreScale: boolean): string {
  const parts = String(current ?? '')
    .split(';')
    .map((part) => part.trim())
    .filter((part) => {
      if (!part) return false
      const key = part.split(':')[0]?.trim() ?? ''
      return key !== IGNORE_SCALE_ENV_KEY && key !== 'icon_scale'
    })
  parts.push(`${IGNORE_SCALE_ENV_KEY}:${ignoreScale ? '1' : '0'}`)
  return parts.join(';')
}

/** 레이어별 크기 값은 빼고, 버튼 여부만 0/1로 남긴다. */
export function mergeIgnoreScaleEnv(current: string | undefined, ignoreScale: boolean): string {
  const parts = String(current ?? '')
    .split(';')
    .map((part) => part.trim())
    .filter((part) => {
      if (!part) return false
      const key = part.split(':')[0]?.trim() ?? ''
      if (key === IGNORE_SCALE_ENV_KEY || key === 'icon_scale') return false
      return !isLayerSizeEnvKey(key)
    })
  parts.push(`${IGNORE_SCALE_ENV_KEY}:${ignoreScale ? '1' : '0'}`)
  return parts.join(';')
}

type WmsSource = {
  getParams?: () => Record<string, unknown>
  updateParams?: (params: Record<string, unknown>) => void
}

/** 맵에 현재 축척 무시 토글 값을 보관하는 키. 레이어를 새로 만들 때 ENV를 처음부터 넣는 데 쓴다. */
export const ICON_SCALE_IGNORE_MAP_KEY = 'iconScaleIgnoreScale'

/**
 * WMS 소스 하나에 축척 무시 ENV를 맞춘다. ENV가 이미 같으면 아무것도 하지 않는다(재요청 방지).
 * bustCache: 토글을 바꾼 경우에만 true. 새 레이어 추가 때는 false로 두어 불필요한 재요청을 만들지 않는다.
 */
function applyToLayer(layer: BaseLayer, ignoreScale: boolean, bustCache: boolean): void {
  const source = (layer as BaseLayer & { getSource?: () => WmsSource | null }).getSource?.()
  if (!source?.getParams || !source.updateParams) return
  const params = source.getParams()
  if (!params || !('LAYERS' in params)) return
  const current = typeof params.ENV === 'string' ? params.ENV : undefined
  const forceAlways = layer.get(FORCE_IGNORE_SCALE_LAYER_KEY) === true
  // 공간분석: 크기 ENV 유지 + 항상 ignore_scale=1. 일반: 점 레이어 축적 제한 해제 스위치(크기 키 제거)
  const next = forceAlways
    ? setIgnoreScaleFlag(current, true)
    : mergeIgnoreScaleEnv(current, ignoreScale)
  if (next === (current ?? '')) return
  source.updateParams(bustCache ? { ENV: next, _dc: String(Date.now()) } : { ENV: next })
}

function visitLayer(layer: BaseLayer, ignoreScale: boolean, bustCache: boolean): void {
  const group = layer as BaseLayer & {
    getLayers?: () => { forEach: (cb: (child: BaseLayer) => void) => void }
  }
  if (typeof group.getLayers === 'function') {
    group.getLayers().forEach((child) => visitLayer(child, ignoreScale, bustCache))
  }
  applyToLayer(layer, ignoreScale, bustCache)
}

/** 토글 값이 바뀔 때 — 지도의 모든 WMS 레이어에 ENV를 맞추고, 값이 달라진 레이어만 다시 받는다. */
export function applyIconScaleWmsEnv(map: Map, ignoreScale: boolean): void {
  map.set(ICON_SCALE_IGNORE_MAP_KEY, ignoreScale)
  map.getLayers().forEach((layer) => visitLayer(layer, ignoreScale, true))
}

/** 레이어가 추가될 때 — 추가된 레이어(그룹이면 자식 포함)만 처리한다. 기존 레이어는 건드리지 않는다. */
export function applyIconScaleWmsEnvToLayer(layer: BaseLayer, ignoreScale: boolean): void {
  visitLayer(layer, ignoreScale, false)
}

/** 맵에 보관된 현재 토글 값(없으면 false) */
export function getMapIconScaleIgnore(map: Map | null | undefined): boolean {
  return map?.get(ICON_SCALE_IGNORE_MAP_KEY) === true
}
