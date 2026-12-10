'use client'

import { useEffect, useRef } from 'react'
import type { Map as OlMap } from 'ol'
import type MapBrowserEvent from 'ol/MapBrowserEvent'
import GeoJSON from 'ol/format/GeoJSON'
import VectorLayer from 'ol/layer/Vector'
import VectorSource from 'ol/source/Vector'
import { Circle, Fill, Stroke, Style } from 'ol/style'
import { createEmpty, extend, isEmpty } from 'ol/extent'
import { transform } from 'ol/proj'
import '../../../_mapComponents/config/projections'
import { useMapContext } from '../../../_mapComponents/MapContext'

/** 공간분석이 켜 두는 하수 배경 레이어 (지하시설물 visible) */
export const SWL_SPATIAL_BG_LAYERS = [
  'swl_pipe_lm_sba004',
  'swl_pipe_lm_sba002',
  'swl_pipe_lm_sba001',
  'swl_pipe_lm_sba003',
  'swl_pipe_lm_etc',
  'swl_manh_ps',
] as const

export type SwlMapPaint = {
  /** 추적 경로 등 (경위도 GeoJSON) */
  path?: unknown | null
  pathColor?: string
  /** 시작 관로 */
  start?: unknown | null
  /** 목록에서 고른 관로·건물 */
  focus?: unknown | null
  /** 영향 건물 점 */
  points?: { lon: number; lat: number }[]
}

const Z = 11500

function readGeom(fmt: GeoJSON, geom: unknown, viewProj: string, role: string) {
  if (geom == null) return []
  let g = geom
  if (typeof g === 'string') {
    try {
      g = JSON.parse(g)
    } catch {
      return []
    }
  }
  if (!g || typeof g !== 'object' || !('type' in (g as object))) return []
  const feats = fmt.readFeatures(
    { type: 'FeatureCollection', features: [{ type: 'Feature', geometry: g, properties: { role } }] },
    { dataProjection: 'EPSG:4326', featureProjection: viewProj }
  )
  return feats
}

/** 하수 공간분석 결과를 지도 벡터로 그림 · fitToken 이 바뀌면 그 범위로 이동 */
export function useSwlSpatialMap(
  active: boolean,
  paint: SwlMapPaint | null,
  fitToken: number,
  fitTarget: 'path' | 'focus',
  mapLeftPx: number
) {
  const mapContext = useMapContext()
  const layerRef = useRef<VectorLayer<VectorSource> | null>(null)
  const map = mapContext?.mapInstanceRef?.current ?? null
  const ready = !!mapContext?.mapReady

  useEffect(() => {
    if (!map || !ready) return
    const source = new VectorSource()
    const layer = new VectorLayer({
      source,
      zIndex: Z,
      style: (feature) => {
        const role = String(feature.get('role') ?? '')
        const color = String(feature.get('color') ?? '#2563eb')
        if (role === 'point') {
          return new Style({
            image: new Circle({
              radius: 4,
              fill: new Fill({ color: 'rgba(147, 51, 234, 0.85)' }),
              stroke: new Stroke({ color: '#ffffff', width: 1.5 }),
            }),
          })
        }
        if (role === 'start') {
          return [
            new Style({ stroke: new Stroke({ color: '#ffffff', width: 10 }) }),
            new Style({ stroke: new Stroke({ color: '#dc2626', width: 6 }) }),
          ]
        }
        if (role === 'focus') {
          const t = feature.getGeometry()?.getType()
          if (t === 'Point' || t === 'MultiPoint') {
            return new Style({
              image: new Circle({
                radius: 9,
                fill: new Fill({ color: 'rgba(250, 204, 21, 0.5)' }),
                stroke: new Stroke({ color: '#ca8a04', width: 3 }),
              }),
            })
          }
          return [
            new Style({ stroke: new Stroke({ color: '#ffffff', width: 11 }) }),
            new Style({ stroke: new Stroke({ color: '#eab308', width: 7 }) }),
          ]
        }
        return [
          new Style({ stroke: new Stroke({ color: 'rgba(255,255,255,0.9)', width: 8 }) }),
          new Style({ stroke: new Stroke({ color, width: 4.5 }) }),
        ]
      },
    })
    map.addLayer(layer)
    layerRef.current = layer
    return () => {
      map.removeLayer(layer)
      layerRef.current = null
    }
  }, [map, ready])

  useEffect(() => {
    const layer = layerRef.current
    if (!layer || !map) return
    layer.setVisible(active)
    const source = layer.getSource()
    if (!source) return
    source.clear()
    if (!paint) return
    const viewProj = map.getView().getProjection()?.getCode() || 'EPSG:3857'
    const fmt = new GeoJSON()
    const path = readGeom(fmt, paint.path, viewProj, 'path')
    for (const f of path) f.set('color', paint.pathColor ?? '#2563eb')
    const start = readGeom(fmt, paint.start, viewProj, 'start')
    const pts = (paint.points ?? []).flatMap((p) =>
      readGeom(fmt, { type: 'Point', coordinates: [p.lon, p.lat] }, viewProj, 'point')
    )
    const focus = readGeom(fmt, paint.focus, viewProj, 'focus')
    source.addFeatures([...path, ...pts, ...start, ...focus])
  }, [paint, active, map])

  useEffect(() => {
    if (!fitToken || !map || !paint) return
    const viewProj = map.getView().getProjection()?.getCode() || 'EPSG:3857'
    const fmt = new GeoJSON()
    const feats =
      fitTarget === 'focus'
        ? readGeom(fmt, paint.focus, viewProj, 'focus')
        : [
            ...readGeom(fmt, paint.path, viewProj, 'path'),
            ...readGeom(fmt, paint.start, viewProj, 'start'),
          ]
    const ext = createEmpty()
    for (const f of feats) {
      const g = f.getGeometry()
      if (g) extend(ext, g.getExtent())
    }
    if (isEmpty(ext)) return
    map.getView().fit(ext, {
      padding: [80, 80, 80, Math.max(80, mapLeftPx + 60)],
      maxZoom: fitTarget === 'focus' ? 19 : 18,
      duration: 450,
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps -- fitToken 기준으로만 이동
  }, [fitToken])
}

/** 지도 클릭 한 번으로 위치(경위도)를 받음 */
export function useSwlMapPick(enabled: boolean, onPick: (lon: number, lat: number) => void) {
  const mapContext = useMapContext()
  const map: OlMap | null = mapContext?.mapInstanceRef?.current ?? null
  const ready = !!mapContext?.mapReady
  const cbRef = useRef(onPick)
  cbRef.current = onPick

  useEffect(() => {
    if (!enabled || !map || !ready) return
    const el = map.getTargetElement() as HTMLElement | null
    const prevCursor = el?.style.cursor ?? ''
    if (el) el.style.cursor = 'crosshair'
    const handler = (evt: MapBrowserEvent<PointerEvent>) => {
      const viewProj = map.getView().getProjection()?.getCode() || 'EPSG:3857'
      const [lon, lat] = transform(evt.coordinate, viewProj, 'EPSG:4326')
      cbRef.current(lon, lat)
    }
    map.on('singleclick', handler as never)
    return () => {
      map.un('singleclick', handler as never)
      if (el) el.style.cursor = prevCursor
    }
  }, [enabled, map, ready])
}

/** 하수 배경 레이어를 켜 두고, 닫을 때 내가 켠 것만 끈다 */
export function useSwlSpatialBackground() {
  const mapContext = useMapContext()
  const setVisible = mapContext?.setVisibleLayerNames
  useEffect(() => {
    if (!setVisible) return
    const added: string[] = []
    setVisible((prev) => {
      const next = new Set(prev)
      for (const n of SWL_SPATIAL_BG_LAYERS) {
        if (!next.has(n)) {
          next.add(n)
          added.push(n)
        }
      }
      return added.length > 0 ? next : prev
    })
    return () => {
      if (added.length === 0) return
      setVisible((prev) => {
        const next = new Set(prev)
        for (const n of added) next.delete(n)
        return next
      })
    }
  }, [setVisible])
}

/** 표를 CSV(엑셀에서 열림)로 내려받음 */
export function downloadSwlCsv(fileName: string, columns: string[], rows: (string | number)[][]) {
  const esc = (v: string | number) => {
    const s = String(v ?? '')
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
  }
  const body = [columns, ...rows].map((r) => r.map(esc).join(',')).join('\r\n')
  const blob = new Blob(['﻿' + body], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = fileName
  document.body.appendChild(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
