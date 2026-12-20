'use client'

/**
 * 하수행정(system=swlAdmin) 시안 — GeoServer 대신 목업 관망을 OpenLayers 벡터 레이어로 직접 그린다.
 * 데이터는 networkMock(목록·지도 클릭 조회와 같은 피처). 화면 범위·축척에 따라 레이어를 줄여 가볍게.
 * 관망조회 패널의 레이어 켜고 끄기는 setSwlMockNetworkVisibleKeys 로 연결된다.
 */
import { useEffect, useRef } from 'react'
import { useSearchParams } from 'next/navigation'
import Feature from 'ol/Feature'
import type { FeatureLike } from 'ol/Feature'
import Point from 'ol/geom/Point'
import LineString from 'ol/geom/LineString'
import Polygon from 'ol/geom/Polygon'
import VectorLayer from 'ol/layer/Vector'
import VectorSource from 'ol/source/Vector'
import { unByKey } from 'ol/Observable'
import { containsCoordinate } from 'ol/extent'
import { Circle as CircleStyle, Fill, RegularShape, Stroke, Style, Text } from 'ol/style'
import { useMapContext } from '../../_mapComponents/MapContext'
import { scheduleFitMapToExtent3857 } from '../../_mapComponents/config/mapAutoNavigation'
import {
  getSwlMockNetworkVisibleKeys,
  setSwlMockNetworkVisibleKeys,
  subscribeSwlMockNetworkVisibleKeys,
  SWL_MOCK_NETWORK_LAYER_KEYS,
  swlMockNetworkFeatures,
  type SwlMockNetworkFeature,
} from '@/lib/swlMock/networkMock'
import { swlRectTo3857Extent } from '@/lib/swlMock/commonMock'
import { SWL_MOCK_EXTENT_5181 } from '@/lib/swlMock/types'
import { SWL_ADMIN_MOCK_ENABLED } from '@/lib/swlMock/swlMockEnabled'

const LAYER_PROP = 'swlMockNetworkOverlay'
const MAX_FEATURES = 20000

/** 3857 해상도(m/px) 기준 — 1:20,000 ≈ 5.6, 1:5,000 ≈ 1.4, 1:80,000 ≈ 22 */
const RES_FAR = 22
const RES_MID = 5.6
const RES_NEAR = 1.4

const MAIN_PIPES = [
  'swl_pipe_lm_sba004', 'swl_pipe_lm_sba903', 'swl_pipe_lm_sba002', 'swl_pipe_lm_sba001', 'swl_pipe_lm_sba003', 'swl_pipe_lm_etc',
]
const PLANTS = ['swl_dran_ps', 'swl_pump_ps']
const ZONES = ['swl_aodp_as', 'swl_dodp_as', 'swl_aodr_as', 'swl_dodr_as']
const MID_EXTRA = [
  'swl_conn_ls_sba004', 'swl_conn_ls_sba003', 'swl_conn_ls_etc', 'swl_side_ls',
  'swl_manh_ps_smu002', 'swl_manh_ps_smu005', 'swl_manh_ps_smu004', 'swl_manh_ps_smu001', 'swl_manh_ps_smu003', 'swl_manh_ps_etc',
  'swl_spew_ps', 'swl_rsph_ps', 'swl_vent_ps', 'swl_clay_ps',
  'swl_bssb_as', 'swl_task_as', 'swl_pipe_as',
]
const NEAR_EXTRA = [
  'swl_spot_ps_sbd002', 'swl_spot_ps_sbd001', 'swl_spot_ps_etc',
  'swl_bssb_ps', 'swl_dept_ps',
]

function keysForResolution(res: number): string[] {
  const keys = [...MAIN_PIPES, ...PLANTS, ...ZONES]
  if (res <= RES_MID) keys.push(...MID_EXTRA)
  if (res <= RES_NEAR) keys.push(...NEAR_EXTRA)
  return keys
}

const PIPE_COLOR: Record<string, string> = {
  SBA004: '#c2410c', // 오수 
  SBA003: '#2563eb', // 우수
  SBA001: '#7c3aed', // 합류 
  SBA002: '#990000', // 차집
  SBA903: '#E06500', // 압송
  SBA904: '#c2410c', // 오수불탐
  SBA906: '#2563eb', // 우수불탐
  SBA907: '#990000', // 차집불탐
  SBA908: '#990000', // 차집중심선
  SBA913: '#7c3aed', // 합류불탐
}
const ZONE_COLOR: Record<string, string> = {
  swl_aodp_as: '#16a34a',
  swl_dodp_as: '#22c55e',
  swl_aodr_as: '#0ea5e9',
  swl_dodr_as: '#38bdf8',
  swl_bssb_as: '#84cc16',
  swl_task_as: '#f97316',
  swl_pipe_as: '#FF6B9D',
}

const styleCache = new Map<string, Style>()
function cached(key: string, make: () => Style): Style {
  const hit = styleCache.get(key)
  if (hit) return hit
  const s = make()
  styleCache.set(key, s)
  return s
}

function hexA(hex: string, a: number): string {
  const n = parseInt(hex.slice(1), 16)
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`
}

function styleOf(feature: FeatureLike, resolution: number): Style | Style[] {
  const key = String(feature.get('layerKey') ?? '')
  const code = String(feature.get('code') ?? '')
  const dia = Number(feature.get('dia') ?? 0)

  if (key.startsWith('swl_pipe_lm')) {
    const w = dia >= 600 ? 3.5 : dia >= 300 ? 2.5 : 1.8
    const color = PIPE_COLOR[code] ?? '#6b7280'
    // 불탐 점선(904·906·907·913), 중심선 일점쇄선(905·908). 압송은 실선
    const lineDash =
      code === 'SBA904' || code === 'SBA906' || code === 'SBA907' || code === 'SBA913'
        ? [5, 10]
        : code === 'SBA905' || code === 'SBA908'
          ? [10, 4, 2, 4]
          : undefined
    return cached(`pipe|${color}|${w}|${lineDash?.join(',') ?? 'solid'}`, () =>
      new Style({ stroke: new Stroke({ color, width: w, lineDash }), zIndex: 3 })
    )
  }
  if (key.startsWith('swl_conn_ls')) {
    // 오수연결관 밝은 주황, 우수연결관 밝은 파랑, 기타 연결관 남색
    const color =
      key === 'swl_conn_ls_sba003' ? '#5B93F5' : key === 'swl_conn_ls_etc' ? '#4d4d84' : '#F08B5A'
    return cached(`conn|${color}`, () => new Style({ stroke: new Stroke({ color, width: 2.2 }), zIndex: 2 }))
  }
  if (key === 'swl_side_ls') {
    return cached('side', () => new Style({ stroke: new Stroke({ color: '#0d9488', width: 1.5, lineDash: [6, 4] }), zIndex: 2 }))
  }
  if (key in ZONE_COLOR) {
    const color = ZONE_COLOR[key]!
    const dashed = key === 'swl_dodp_as' || key === 'swl_dodr_as'
    return cached(`zone|${key}`, () =>
      new Style({
        stroke: new Stroke({ color, width: 1.5, lineDash: dashed ? [8, 6] : undefined }),
        fill: new Fill({ color: hexA(color, key === 'swl_pipe_as' ? 0.45 : key === 'swl_task_as' || key === 'swl_bssb_as' ? 0.18 : 0.06) }),
        zIndex: 1,
      })
    )
  }
  if (key.startsWith('swl_manh_ps')) {
    const color =
      code === 'SMU002'
        ? '#c2410c'
        : code === 'SMU003'
          ? '#0d9488'
          : code === 'SMU001'
            ? '#2563eb'
            : code === 'SMU004'
              ? '#7c3aed'
              : code === 'SMU005'
                ? '#990000'
                : '#6b7280'
    return cached(`manh|${color}`, () =>
      new Style({
        image: new CircleStyle({ radius: 3.5, fill: new Fill({ color }), stroke: new Stroke({ color: '#ffffff', width: 1 }) }),
        zIndex: 5,
      })
    )
  }
  if (key.startsWith('swl_spot_ps')) {
    const color =
      code === 'SBD002'
        ? '#ea580c'
        : code === 'SBD001' || code === 'SBD003' || code === 'SBD900' || code === 'SBD901'
          ? '#3b82f6'
          : '#87CEEB'
    return cached(`spot|${color}`, () =>
      new Style({
        image: new RegularShape({ points: 4, radius: 3.2, angle: Math.PI / 4, fill: new Fill({ color }), stroke: new Stroke({ color: '#ffffff', width: 0.8 }) }),
        zIndex: 4,
      })
    )
  }
  if (key === 'swl_dran_ps') {
    const base = cached('dran', () =>
      new Style({
        image: new CircleStyle({ radius: 8, fill: new Fill({ color: '#15803d' }), stroke: new Stroke({ color: '#ffffff', width: 2 }) }),
        zIndex: 8,
      })
    )
    if (resolution > RES_FAR) return base
    return [
      base,
      new Style({
        text: new Text({
          text: String(feature.get('name') ?? ''),
          font: '600 11px "Pretendard", sans-serif',
          offsetY: -16,
          fill: new Fill({ color: '#14532d' }),
          stroke: new Stroke({ color: '#ffffff', width: 3 }),
        }),
        zIndex: 9,
      }),
    ]
  }
  if (key === 'swl_pump_ps') {
    return cached('pump', () =>
      new Style({
        image: new RegularShape({ points: 3, radius: 7, fill: new Fill({ color: '#f59e0b' }), stroke: new Stroke({ color: '#ffffff', width: 1.5 }) }),
        zIndex: 7,
      })
    )
  }
  if (key === 'swl_bssb_ps') {
    return cached('bssb', () =>
      new Style({ image: new CircleStyle({ radius: 2.5, fill: new Fill({ color: '#65a30d' }) }), zIndex: 4 })
    )
  }
  return cached('etcPoint', () =>
    new Style({
      image: new CircleStyle({ radius: 3, fill: new Fill({ color: '#0891b2' }), stroke: new Stroke({ color: '#ffffff', width: 1 }) }),
      zIndex: 5,
    })
  )
}

function toOlFeature(item: SwlMockNetworkFeature): Feature {
  const geom =
    item.geomKind === 'line'
      ? new LineString(item.coords3857)
      : item.geomKind === 'area'
        ? new Polygon([item.coords3857])
        : new Point(item.coords3857[0] ?? [0, 0])
  const f = new Feature({ geometry: geom })
  f.setId(item.id)
  f.set('layerKey', item.layerKey)
  f.set('code', item.code)
  f.set('dia', item.dia)
  f.set('name', item.name)
  f.set('ogcFid', item.ogcFid)
  return f
}

function useSwlMockNetworkLayer(active: boolean) {
  const mapContext = useMapContext()
  const map = mapContext?.mapInstanceRef?.current ?? null
  const mapReady = mapContext?.mapReady
  const fittedRef = useRef(false)

  useEffect(() => {
    if (!active || !mapReady || !map) return
    const source = new VectorSource()
    const layer = new VectorLayer({ source, zIndex: 880, style: styleOf })
    layer.set(LAYER_PROP, true)
    map.addLayer(layer)
    const featCache = new Map<string, Feature>()
    let timer: number | null = null

    const refresh = () => {
      timer = null
      const size = map.getSize()
      if (!size) return
      const view = map.getView()
      const extent = view.calculateExtent(size)
      const res = view.getResolution() ?? RES_FAR
      const visible = new Set(getSwlMockNetworkVisibleKeys())
      const keys = keysForResolution(res).filter((k) => visible.has(k))
      const items = swlMockNetworkFeatures(keys, extent, {
        minDiameter: res > RES_FAR ? 300 : undefined,
        limit: MAX_FEATURES,
      })
      const feats = items.map((item) => {
        let f = featCache.get(item.id)
        if (!f) {
          f = toOlFeature(item)
          featCache.set(item.id, f)
        }
        return f
      })
      source.clear(true)
      source.addFeatures(feats)
    }
    const schedule = () => {
      if (timer != null) window.clearTimeout(timer)
      timer = window.setTimeout(refresh, 80)
    }
    const moveKey = map.on('moveend', schedule)
    const unsubscribe = subscribeSwlMockNetworkVisibleKeys(schedule)
    schedule()

    return () => {
      if (timer != null) window.clearTimeout(timer)
      unByKey(moveKey)
      unsubscribe()
      map.removeLayer(layer)
      source.clear(true)
    }
  }, [active, map, mapReady])

  /** 처음 열 때 지도가 목업 범위 밖이면 그 범위로 한 번 이동 */
  useEffect(() => {
    if (!active || !mapReady || !map || fittedRef.current) return
    const t = window.setTimeout(() => {
      fittedRef.current = true
      const extent = swlRectTo3857Extent(SWL_MOCK_EXTENT_5181)
      const center = map.getView().getCenter()
      if (center && containsCoordinate(extent, center)) return
      scheduleFitMapToExtent3857(map, extent, {
        fitPadding: [40, 40, 40, 40],
        applyMapViewPadding: () => mapContext?.applyMapViewPaddingRef?.current?.(),
      })
    }, 700)
    return () => window.clearTimeout(t)
  }, [active, map, mapReady, mapContext?.applyMapViewPaddingRef])
}

/** map-layout — system=swlAdmin 일 때만 목업 관망 벡터 레이어 */
export function SwlMockNetworkOverlay() {
  const searchParams = useSearchParams()
  const mapContext = useMapContext()
  const active =
    SWL_ADMIN_MOCK_ENABLED && searchParams.get('system') === 'swlAdmin'
  const opened = searchParams.get('opened') ?? ''
  /** 관망조회가 켜져 있으면 그쪽이 visible keys 소유 */
  const networkOwns = opened
    .split(',')
    .map((s) => s.trim())
    .some((t) => t === 'swlNetworkMap' || t.startsWith('swlNetworkMap:'))
  const visibleLayerNames = mapContext?.visibleLayerNames

  useSwlMockNetworkLayer(active)

  /**
   * 목업 모드일 때만: GeoServer WMS 대신 지하시설물 선택을 목업 벡터에 반영.
   */
  useEffect(() => {
    if (!active || networkOwns) return
    const keys = [...(visibleLayerNames ?? [])].filter((n) =>
      (SWL_MOCK_NETWORK_LAYER_KEYS as readonly string[]).includes(n)
    )
    setSwlMockNetworkVisibleKeys(keys.length > 0 ? keys : null)
  }, [active, networkOwns, visibleLayerNames])

  return null
}
