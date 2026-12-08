'use client'

import '@/app/(pages)/map/_mapComponents/config/projections'
import { useEffect, useRef } from 'react'
import Feature from 'ol/Feature'
import LineString from 'ol/geom/LineString'
import Point from 'ol/geom/Point'
import VectorLayer from 'ol/layer/Vector'
import VectorSource from 'ol/source/Vector'
import { Circle as CircleStyle, Fill, Stroke, Style, Text } from 'ol/style'
import { fromLonLat, transform } from 'ol/proj'
import { insertLayerBelowServiceLayer } from '@/lib/mapDataQueryMapHighlight'
import { useMapContext } from '../../_mapComponents/MapContext'
import {
  ODOR_COMM_STATUS2_INFRA_MARKERS,
  ODOR_COMM_STATUS2_INFRA_SITE_5181,
} from './odorCommStatus2Config'
import { ODOR_COMM_STATUS2_ID } from './odorCommStatus2Mock'
import type { OdorCommNodeView, OdorCommStatus } from './odorCommStatus2Types'

const LAYER_NAME = 'odorCommStatus2MapPoints'

const STATUS_HEX: Record<OdorCommStatus, string> = {
  ok: '#22c55e',
  delayed: '#f59e0b',
  disconnect: '#ef4444',
}
const SELECT_HEX = '#f59e0b'

type PointKind = 'infra' | 'gateway' | 'sensor'
type LineKind = 'lte' | 'lora'

/** 라인이 점 위로 올라오지 않게 스타일 zIndex로 구분 */
const Z_LINE = 1
const Z_POINT = 2

function statusOf(f: Feature): OdorCommStatus {
  return (f.get('status') as OdorCommStatus | undefined) ?? 'ok'
}

function infraStyle(label: string, status: OdorCommStatus, selected: boolean) {
  const abnormal = status !== 'ok'
  return new Style({
    zIndex: Z_POINT,
    image: new CircleStyle({
      radius: selected ? 14 : 12,
      fill: new Fill({ color: 'rgba(37, 99, 235, 0.95)' }),
      stroke: new Stroke({
        color: selected ? SELECT_HEX : abnormal ? STATUS_HEX[status] : '#fff',
        width: selected || abnormal ? 4 : 2.5,
      }),
    }),
    text: new Text({
      text: label,
      font: '700 14px sans-serif',
      offsetY: -22,
      fill: new Fill({ color: '#1e3a8a' }),
      stroke: new Stroke({ color: 'rgba(255,255,255,0.95)', width: 4 }),
    }),
  })
}

/** 게이트웨이 — 실제 설치 좌표가 없어 속이 빈 아이콘 + "추정" 표기 */
function gatewayStyle(label: string, status: OdorCommStatus, selected: boolean) {
  return new Style({
    zIndex: Z_POINT,
    image: new CircleStyle({
      radius: selected ? 14 : 12,
      fill: new Fill({ color: 'rgba(255,255,255,0.92)' }),
      stroke: new Stroke({
        color: selected ? SELECT_HEX : STATUS_HEX[status],
        width: 4,
        lineDash: [4, 3],
      }),
    }),
    text: new Text({
      text: `${label} (추정)`,
      font: '700 14px sans-serif',
      offsetY: -22,
      fill: new Fill({ color: '#334155' }),
      stroke: new Stroke({ color: 'rgba(255,255,255,0.95)', width: 4 }),
    }),
  })
}

function sensorStyle(label: string, status: OdorCommStatus, selected: boolean) {
  return new Style({
    zIndex: Z_POINT,
    image: new CircleStyle({
      radius: selected ? 12 : 9,
      fill: new Fill({ color: STATUS_HEX[status] }),
      stroke: new Stroke({ color: selected ? SELECT_HEX : '#fff', width: selected ? 4 : 2.5 }),
    }),
    text: label
      ? new Text({
          text: label,
          font: '600 13px sans-serif',
          offsetY: -18,
          fill: new Fill({ color: '#0f172a' }),
          stroke: new Stroke({ color: 'rgba(255,255,255,0.95)', width: 4 }),
        })
      : undefined,
  })
}

function lineStyle(kind: LineKind, status: OdorCommStatus, selected: boolean) {
  const base = kind === 'lte' ? 3 : 1.5
  return new Style({
    zIndex: Z_LINE,
    stroke: new Stroke({
      color: selected ? SELECT_HEX : STATUS_HEX[status],
      width: selected ? base + 1.5 : base,
      lineDash: status === 'ok' ? undefined : [8, 6],
      lineCap: 'round',
    }),
  })
}

/** 2차 베지어 곡선(LTE망) — 두 점 사이를 한쪽으로 휘게 샘플링 */
function arcCoords(
  a: [number, number],
  b: [number, number],
  side: 1 | -1,
  bulge = 0.18,
  steps = 28
): [number, number][] {
  const dx = b[0] - a[0]
  const dy = b[1] - a[1]
  const len = Math.hypot(dx, dy) || 1
  const mx = (a[0] + b[0]) / 2
  const my = (a[1] + b[1]) / 2
  const cx = mx + (-dy / len) * len * bulge * side
  const cy = my + (dx / len) * len * bulge * side
  const out: [number, number][] = []
  for (let i = 0; i <= steps; i++) {
    const t = i / steps
    const u = 1 - t
    out.push([
      u * u * a[0] + 2 * u * t * cx + t * t * b[0],
      u * u * a[1] + 2 * u * t * cy + t * t * b[1],
    ])
  }
  return out
}

type Options = {
  enabled: boolean
  /** 하이라이트할 노드 id (센서·게이트웨이·인프라) */
  highlightId?: string | null
  /** 상태가 반영된 노드 뷰 — 점·선 색과 GW 추정 위치 계산에 쓴다 */
  views: OdorCommNodeView[]
}

/**
 * 통신 상태2 — 지도 계통도.
 * 센터 → GW(LTE망, 곡선) → 지점(사설 LoRA, 직선). GW 좌표가 없어 담당 지점 중심에 추정 표시.
 */
export function useOdorCommStatus2MapLayer({ enabled, highlightId = null, views }: Options) {
  const mapContext = useMapContext()
  const map = mapContext?.mapInstanceRef?.current ?? null
  const mapReady = mapContext?.mapReady
  const sourceRef = useRef<VectorSource | null>(null)
  const fittedRef = useRef(false)

  useEffect(() => {
    if (!enabled || !mapReady || !map) return

    const source = new VectorSource()
    sourceRef.current = source
    const layer = new VectorLayer({
      source,
      style: (feature) => {
        const f = feature as Feature
        const label = String(f.get('label') ?? '')
        const selected = Boolean(f.get('selected'))
        const status = statusOf(f)
        const line = f.get('lineKind') as LineKind | undefined
        if (line) return lineStyle(line, status, selected)
        const kind = String(f.get('pointKind') ?? 'sensor') as PointKind
        if (kind === 'infra') return infraStyle(label, status, selected)
        if (kind === 'gateway') return gatewayStyle(label, status, selected)
        return sensorStyle(label, status, selected)
      },
      zIndex: 26,
    })
    layer.set('name', LAYER_NAME)
    insertLayerBelowServiceLayer(map, layer)
    fittedRef.current = false

    return () => {
      map.removeLayer(layer)
      sourceRef.current = null
    }
  }, [enabled, map, mapReady])

  useEffect(() => {
    const source = sourceRef.current
    if (!enabled || !source || views.length === 0) return
    source.clear()

    const byId = new Map(views.map((v) => [v.id, v]))
    const status = (id: string): OdorCommStatus => byId.get(id)?.status ?? 'ok'

    const infraMaster = ODOR_COMM_STATUS2_INFRA_MARKERS.find(
      (m) => m.nodeId === ODOR_COMM_STATUS2_ID.master
    )
    const site3857 = transform(
      [
        ODOR_COMM_STATUS2_INFRA_SITE_5181[0] + (infraMaster?.offsetX ?? 0),
        ODOR_COMM_STATUS2_INFRA_SITE_5181[1] + (infraMaster?.offsetY ?? 0),
      ],
      'EPSG:5181',
      'EPSG:3857'
    ) as [number, number]

    const sensors = views.filter(
      (v) => v.kind === 'sensor' && v.lon != null && v.lat != null
    )
    const gateways = views.filter((v) => v.kind === 'gateway')

    /** 게이트웨이 추정 위치 = 담당 지점 좌표의 중심 */
    const gwPos = new Map<string, [number, number]>()
    for (const gw of gateways) {
      const kids = sensors.filter((s) => s.parentId === gw.id)
      if (kids.length === 0) continue
      const pts = kids.map((k) => fromLonLat([k.lon as number, k.lat as number]))
      gwPos.set(gw.id, [
        pts.reduce((a, p) => a + p[0], 0) / pts.length,
        pts.reduce((a, p) => a + p[1], 0) / pts.length,
      ])
    }

    const add = (f: Feature, id: string) => {
      f.setId(id)
      source.addFeature(f)
    }

    // 1) 센터 → GW (LTE망)
    gateways.forEach((gw, i) => {
      const p = gwPos.get(gw.id)
      if (!p) return
      const f = new Feature({
        geometry: new LineString(arcCoords(site3857, p, i % 2 === 0 ? 1 : -1)),
        lineKind: 'lte' as LineKind,
        status: gw.status,
        nodeId: gw.id,
        selected: highlightId === gw.id,
      })
      add(f, `lte-${gw.id}`)
    })

    // 2) GW → 지점 (사설 LoRA)
    for (const s of sensors) {
      const gp = s.parentId ? gwPos.get(s.parentId) : undefined
      if (!gp) continue
      const f = new Feature({
        geometry: new LineString([gp, fromLonLat([s.lon as number, s.lat as number])]),
        lineKind: 'lora' as LineKind,
        status: s.status,
        nodeId: s.id,
        selected: highlightId === s.id || highlightId === s.parentId,
      })
      add(f, `lora-${s.id}`)
    }

    // 3) 점: 인프라 / GW / 지점
    for (const m of ODOR_COMM_STATUS2_INFRA_MARKERS) {
      const [x, y] = transform(
        [
          ODOR_COMM_STATUS2_INFRA_SITE_5181[0] + m.offsetX,
          ODOR_COMM_STATUS2_INFRA_SITE_5181[1] + m.offsetY,
        ],
        'EPSG:5181',
        'EPSG:3857'
      )
      add(
        new Feature({
          geometry: new Point([x, y]),
          pointKind: 'infra' as PointKind,
          label: m.label,
          nodeId: m.nodeId,
          status: status(m.nodeId),
          selected: highlightId === m.nodeId,
        }),
        m.nodeId
      )
    }
    for (const gw of gateways) {
      const p = gwPos.get(gw.id)
      if (!p) continue
      add(
        new Feature({
          geometry: new Point(p),
          pointKind: 'gateway' as PointKind,
          label: gw.label,
          nodeId: gw.id,
          status: gw.status,
          selected: highlightId === gw.id,
        }),
        gw.id
      )
    }
    for (const s of sensors) {
      add(
        new Feature({
          geometry: new Point(fromLonLat([s.lon as number, s.lat as number])),
          pointKind: 'sensor' as PointKind,
          label: s.label,
          nodeId: s.id,
          sensorKey: s.sensorKey,
          status: s.status,
          selected: highlightId === s.id,
        }),
        s.id
      )
    }

    // 메뉴를 처음 열 때 한 번, 전체 계통이 보이도록 맞춘다 (이후 사용자 조작은 유지)
    if (map && !fittedRef.current) {
      fittedRef.current = true
      const extent = source.getExtent()
      if (extent && Number.isFinite(extent[0])) {
        map.getView().fit(extent, {
          padding: [90, 90, 90, 520],
          maxZoom: 16,
          duration: 500,
        })
      }
    }
  }, [enabled, highlightId, views, map])
}
