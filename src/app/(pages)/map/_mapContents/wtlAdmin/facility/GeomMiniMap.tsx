'use client'
/**
 * 데이터 이력 상세의 도형(geom) 행 — 변경 전(회색)·변경 후(주황)를 미니지도로 바로 보여준다.
 */
import { useEffect, useMemo, useRef } from 'react'
import { Map as OlMap, View } from 'ol'
import VectorSource from 'ol/source/Vector'
import VectorLayer from 'ol/layer/Vector'
import GeoJSON from 'ol/format/GeoJSON'
import { Style, Stroke, Fill, Circle as CircleStyle } from 'ol/style'
import '../../../_mapComponents/config/projections'
import { createVWorldRasterLayer } from '../../../_mapComponents/layerFactory/backgroundLayerFactory'

type DetailLike = { colName?: string; name?: string }

/** 속성이 도형(geom)인지 */
export function isGeomDetail(d: DetailLike): boolean {
  return /geom|geometry|shape|도형|지오메트리/i.test(`${d.colName ?? ''} ${d.name ?? ''}`)
}

/** GeoJSON 문자열 → 도형과 좌표계. 도(°) 범위면 4326, 아니면 DB 기본 5181 */
function parseGeomJson(
  raw: string | undefined
): { geometry: Record<string, unknown>; projection: string } | null {
  const s = String(raw ?? '').trim()
  if (!s.startsWith('{')) return null
  try {
    const g = JSON.parse(s) as Record<string, unknown>
    if (!g || typeof g.type !== 'string' || !('coordinates' in g || 'geometries' in g)) return null
    const first = /-?\d+(\.\d+)?/.exec(JSON.stringify(g.coordinates ?? g.geometries))
    const v = first ? Math.abs(Number(first[0])) : 0
    return { geometry: g, projection: v <= 180 ? 'EPSG:4326' : 'EPSG:5181' }
  } catch {
    return null
  }
}

const BEFORE_STYLE = new Style({
  stroke: new Stroke({ color: 'rgb(107,114,128)', width: 3, lineDash: [8, 6] }),
  fill: new Fill({ color: 'rgba(107,114,128,0.15)' }),
  image: new CircleStyle({
    radius: 7,
    fill: new Fill({ color: 'rgba(107,114,128,0.6)' }),
    stroke: new Stroke({ color: 'rgb(75,85,99)', width: 2 }),
  }),
})
const AFTER_STYLE = new Style({
  stroke: new Stroke({ color: 'rgb(234,88,12)', width: 3 }),
  fill: new Fill({ color: 'rgba(251,146,60,0.4)' }),
  image: new CircleStyle({
    radius: 7,
    fill: new Fill({ color: 'rgba(251,146,60,0.8)' }),
    stroke: new Stroke({ color: 'rgb(234,88,12)', width: 2 }),
  }),
})

/** 범례 견본 — 지도와 같은 선/점 모양 (변경 전: 회색 점선, 변경 후: 주황 실선) */
function LegendItem({ kind, before, label }: { kind: unknown; before?: boolean; label: string }) {
  const color = before ? 'rgb(107,114,128)' : 'rgb(234,88,12)'
  const isPoint = /point/i.test(String(kind))
  return (
    <span className="inline-flex items-center gap-1">
      {isPoint ? (
        <span
          className="inline-block h-2.5 w-2.5 rounded-full border-2"
          style={{ borderColor: color, background: before ? 'rgba(107,114,128,0.6)' : 'rgba(251,146,60,0.8)' }}
        />
      ) : (
        <span
          className="inline-block w-6"
          style={{ borderTop: `3px ${before ? 'dashed' : 'solid'} ${color}` }}
        />
      )}
      {label}
    </span>
  )
}

type Props = {
  before?: string
  after?: string
  height?: number
}

export function GeomMiniMap({ before, after, height = 220 }: Props) {
  const ref = useRef<HTMLDivElement>(null)
  const hasGeom = useMemo(() => !!(parseGeomJson(before) || parseGeomJson(after)), [before, after])

  useEffect(() => {
    const el = ref.current
    if (!el || !hasGeom) return
    const format = new GeoJSON()
    const source = new VectorSource()
    const add = (raw: string | undefined, side: 'before' | 'after') => {
      const parsed = parseGeomJson(raw)
      if (!parsed) return
      const feats = format.readFeatures(
        { type: 'FeatureCollection', features: [{ type: 'Feature', geometry: parsed.geometry, properties: {} }] },
        { dataProjection: parsed.projection, featureProjection: 'EPSG:3857' }
      )
      feats.forEach((f) => f.set('side', side))
      source.addFeatures(feats)
    }
    add(before, 'before')
    add(after, 'after')
    if (source.getFeatures().length === 0) return
    const map = new OlMap({
      target: el,
      // 고정 미리보기: 이동·확대/축소·컨트롤 없음
      controls: [],
      interactions: [],
      layers: [
        createVWorldRasterLayer('base'),
        new VectorLayer({
          source,
          style: (f) => (f.get('side') === 'before' ? BEFORE_STYLE : AFTER_STYLE),
        }),
      ],
      view: new View({ center: [0, 0], zoom: 2 }),
    })
    // 모달 열림 애니메이션 후 크기가 확정되므로 한 프레임 뒤 맞춘다
    const fitAll = () =>
      map.getView().fit(source.getExtent(), { padding: [30, 30, 30, 30], maxZoom: 19 })
    const raf = requestAnimationFrame(() => {
      map.updateSize()
      fitAll()
    })
    return () => {
      cancelAnimationFrame(raf)
      map.setTarget(undefined)
    }
  }, [before, after, hasGeom])

  const pBefore = parseGeomJson(before)
  const pAfter = parseGeomJson(after)
  const note =
    before === undefined || (pBefore && pAfter)
      ? ''
      : pAfter
        ? '변경 전에는 도형이 없습니다.'
        : '변경 후에는 도형이 없습니다.'
  if (!hasGeom) {
    return <span className="text-muted-foreground">지도에 표시할 수 있는 도형 값이 없습니다.</span>
  }
  return (
    <div>
      <div ref={ref} className="w-full overflow-hidden rounded border border-border" style={{ height }} />
      {before !== undefined ? (
        <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-muted-foreground">
          {pBefore ? <LegendItem kind={pBefore.geometry.type} before label="변경 전" /> : null}
          {pAfter ? <LegendItem kind={pAfter.geometry.type} label="변경 후" /> : null}
          {note ? <span>{note}</span> : null}
        </div>
      ) : null}
    </div>
  )
}
