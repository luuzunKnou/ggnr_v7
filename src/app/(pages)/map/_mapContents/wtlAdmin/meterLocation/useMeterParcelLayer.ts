'use client'

import { useEffect, useRef } from 'react'
import type Map from 'ol/Map'
import Feature from 'ol/Feature'
import Polygon from 'ol/geom/Polygon'
import VectorLayer from 'ol/layer/Vector'
import { fromLonLat } from 'ol/proj'
import VectorSource from 'ol/source/Vector'
import { Fill, Stroke, Style } from 'ol/style'
import {
  prepareMapForPanelAwareNavigation,
  scheduleFitMapToExtent3857,
} from '../../../_mapComponents/config/mapAutoNavigation'
import { SCALE_BAR_PX } from '../../../_mapComponents/hooks/mapScale'
import { useMapContext } from '../../../_mapComponents/MapContext'
import type { MeterZone } from './clusterMeterZones'
import type { MeterLocateResult } from './locateMeterAddresses'

/** 구역 이동 시 목표 축척막대(m) — 한 구역 = 35m 화면 */
const ZONE_TARGET_SCALE_M = 35
const ZONE_MIN_SCALE_M = 30
const ZONE_MAX_SCALE_M = 40

/** 구역 테두리 — 하천기본계획 색인도(river_*_index) stroke #5aa8cf */
const ZONE_STROKE = '#5aa8cf'
const zonePolygonStyle = new Style({
  stroke: new Stroke({ color: ZONE_STROKE, width: 3 }),
  fill: new Fill({ color: 'rgba(90, 168, 207, 0)' }),
})

function normalizeZoneExtent(extent: number[]): [number, number, number, number] | null {
  if (extent.length !== 4 || !extent.every((v) => Number.isFinite(v))) return null
  let [xmin, ymin, xmax, ymax] = extent as [number, number, number, number]
  if (xmax < xmin) [xmin, xmax] = [xmax, xmin]
  if (ymax < ymin) [ymin, ymax] = [ymax, ymin]
  const w = xmax - xmin
  const h = ymax - ymin
  if (w < 2 && h < 2) {
    const cx = (xmin + xmax) / 2
    const cy = (ymin + ymax) / 2
    const pad = 40
    return [cx - pad, cy - pad, cx + pad, cy + pad]
  }
  return [xmin, ymin, xmax, ymax]
}

function fitZoneExtentWithScaleBand(
  map: Map,
  extentRaw: number[],
  applyMapViewPadding?: (() => void) | null
): void {
  const extent = normalizeZoneExtent(extentRaw)
  if (!extent) return
  prepareMapForPanelAwareNavigation(map, applyMapViewPadding)
  const view = map.getView()
  const size = map.getSize()
  if (!size || size[0] <= 0 || size[1] <= 0) return

  const fitPadding: [number, number, number, number] = [80, 80, 80, 80]
  const availW = Math.max(1, size[0] - fitPadding[1] - fitPadding[3])
  const availH = Math.max(1, size[1] - fitPadding[0] - fitPadding[2])
  let resolution = view.getResolutionForExtent(extent, [availW, availH])
  if (!Number.isFinite(resolution) || resolution <= 0) {
    resolution = ZONE_TARGET_SCALE_M / SCALE_BAR_PX
  }

  const scaleAtFit = resolution * SCALE_BAR_PX
  const maxRes = ZONE_MAX_SCALE_M / SCALE_BAR_PX
  const minRes = ZONE_MIN_SCALE_M / SCALE_BAR_PX
  const targetRes = ZONE_TARGET_SCALE_M / SCALE_BAR_PX

  if (scaleAtFit > ZONE_MAX_SCALE_M) {
    // fit 유지
  } else if (scaleAtFit < ZONE_MIN_SCALE_M) {
    resolution = targetRes
  } else {
    resolution = Math.min(maxRes, Math.max(minRes, resolution))
  }

  const cx = (extent[0] + extent[2]) / 2
  const cy = (extent[1] + extent[3]) / 2
  view.animate({
    center: [cx, cy],
    resolution,
    duration: 500,
  })
}

/**
 * 구역 박스(벡터) + 포커스·구역 이동.
 * 건물군은 건물·도로 패널과 동기화(MapContext meterLocationForceBuildingGroup).
 * 계량기 심볼·수용가주소 라벨은 useWtlMeterIndexLayer(wtl_meta_ps WMS).
 */
export function useMeterParcelLayer(
  rows: MeterLocateResult[],
  focusId: string | null,
  zoneFocusKey: string | null,
  zoneExtent3857: [number, number, number, number] | null,
  _selectedZoneId: string | null,
  zones: MeterZone[]
) {
  const mapContext = useMapContext()
  const zoneSourceRef = useRef<VectorSource | null>(null)

  useEffect(() => {
    const map = mapContext?.mapInstanceRef?.current
    if (!map) return

    const zoneSource = new VectorSource()
    zoneSourceRef.current = zoneSource
    const zoneLayer = new VectorLayer({
      source: zoneSource,
      style: zonePolygonStyle,
      zIndex: 865,
    })
    zoneLayer.set('wtlMeterZones', true)
    map.addLayer(zoneLayer)

    return () => {
      zoneSourceRef.current = null
      map.removeLayer(zoneLayer)
    }
  }, [mapContext?.mapInstanceRef, mapContext?.mapReady])

  useEffect(() => {
    const source = zoneSourceRef.current
    if (!source) return
    source.clear()
    for (const zone of zones) {
      const extent = zone.extent3857
      if (!zone.navigable || !extent) continue
      const [xmin, ymin, xmax, ymax] = extent
      const feature = new Feature({
        geometry: new Polygon([
          [
            [xmin, ymin],
            [xmax, ymin],
            [xmax, ymax],
            [xmin, ymax],
            [xmin, ymin],
          ],
        ]),
      })
      feature.setId(zone.zoneId)
      source.addFeature(feature)
    }
  }, [zones, mapContext?.mapReady])

  useEffect(() => {
    const map = mapContext?.mapInstanceRef?.current
    if (!map || !focusId) return
    const row = rows.find((item) => item.id === focusId)
    const point = row?.point4326
    if (!point) return
    const [x, y] = fromLonLat(point)
    const pad = 30
    scheduleFitMapToExtent3857(map, [x - pad, y - pad, x + pad, y + pad], {
      maxZoom: 19,
      applyMapViewPadding: mapContext?.applyMapViewPaddingRef?.current,
    })
  }, [focusId, rows, mapContext?.applyMapViewPaddingRef, mapContext?.mapInstanceRef])

  useEffect(() => {
    if (!zoneFocusKey || !zoneExtent3857) return
    const map = mapContext?.mapInstanceRef?.current
    if (!map) return
    const extent = [...zoneExtent3857]

    const run = () => {
      fitZoneExtentWithScaleBand(map, extent, mapContext?.applyMapViewPaddingRef?.current)
    }
    queueMicrotask(() => {
      requestAnimationFrame(() => {
        requestAnimationFrame(run)
      })
    })
  }, [
    zoneFocusKey,
    zoneExtent3857,
    mapContext?.applyMapViewPaddingRef,
    mapContext?.mapInstanceRef,
  ])
}
