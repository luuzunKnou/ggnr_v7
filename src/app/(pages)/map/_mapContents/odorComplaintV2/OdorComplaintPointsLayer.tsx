'use client'

import { useEffect, useRef } from 'react'
import type { MapBrowserEvent } from 'ol'
import type { EventsKey } from 'ol/events'
import type { OdorSensorListItem } from '@/service/odorSensorService'
import type { OdorComplaintLinkMock } from '@/app/(pages)/(index)/odorPhV2/odorPhDashboardMock'
import {
  createDataQuerySelectionRowHighlightStyle,
  DATA_QUERY_SELECTION_PULSE_STEP,
} from '@/lib/mapDataQueryMapHighlight'
import { useMapContext } from '@/app/(pages)/map/_mapComponents/MapContext'

/** 입력한 위치 ↔ 선택된 측정지점 연결선 */
export type OdorComplaintSensorLink = {
  lon: number
  lat: number
  sensorLabel: string
}
type Props = {
  items: OdorComplaintLinkMock[]
  sensors?: OdorSensorListItem[]
  link?: OdorComplaintSensorLink | null
  focusId: string | null
  onSelect?: (id: string | null) => void
}

const LAYER_ID = 'odor-complaint-points'

/**
 * 민원 관리 — 저장된 민원 위치를 본지도에 표시.
 */
export function OdorComplaintPointsLayer({
  items,
  sensors,
  link,
  focusId,
  onSelect,
}: Props) {
  const mapContext = useMapContext()
  const mapRef = mapContext?.mapInstanceRef
  const itemsRef = useRef(items)
  const focusRef = useRef(focusId)
  const onSelectRef = useRef(onSelect)
  itemsRef.current = items
  focusRef.current = focusId
  onSelectRef.current = onSelect

  useEffect(() => {
    let cancelled = false
    let layer: import('ol/layer/Vector').default | null = null
    let pulseLayer: import('ol/layer/Vector').default | null = null
    let stopPulse: (() => void) | null = null
    let clickKey: EventsKey | undefined
    let moveKey: EventsKey | undefined
    let unByKeyFn: ((key: EventsKey) => void) | null = null
    let rafWait = 0

    const teardown = () => {
      if (unByKeyFn) {
        if (clickKey) unByKeyFn(clickKey)
        if (moveKey) unByKeyFn(moveKey)
      }
      stopPulse?.()
      const map = mapRef?.current
      if (map && pulseLayer) map.removeLayer(pulseLayer)
      if (map && layer) map.removeLayer(layer)
      const target = map?.getTargetElement()
      if (target) target.style.cursor = ''
      layer = null
      pulseLayer = null
      stopPulse = null
    }

    const boot = async () => {
      const map = mapRef?.current
      if (!map) {
        rafWait = requestAnimationFrame(() => {
          if (!cancelled) void boot()
        })
        return
      }
      const [{ default: Feature }, { default: Point }, { default: VectorLayer }, { default: VectorSource }, { fromLonLat }, { Style, Circle: CircleStyle, Fill, Stroke }, { unByKey }] =
        await Promise.all([
          import('ol/Feature'),
          import('ol/geom/Point'),
          import('ol/layer/Vector'),
          import('ol/source/Vector'),
          import('ol/proj'),
          import('ol/style'),
          import('ol/Observable'),
        ])
      if (cancelled) return
      unByKeyFn = unByKey

      const source = new VectorSource()
      /** 선택된 포인트 pulse — 관제 지점과 같은 효과 */
      const pulseSource = new VectorSource()
      let pulsePhase = 0
      let pulseRaf = 0
      stopPulse = () => {
        if (pulseRaf) {
          cancelAnimationFrame(pulseRaf)
          pulseRaf = 0
        }
      }
      const startPulse = () => {
        if (pulseRaf) return
        const loop = () => {
          pulsePhase += DATA_QUERY_SELECTION_PULSE_STEP
          pulseSource.changed()
          pulseRaf = requestAnimationFrame(loop)
        }
        pulseRaf = requestAnimationFrame(loop)
      }
      pulseLayer = new VectorLayer({
        source: pulseSource,
        zIndex: 619,
        style: createDataQuerySelectionRowHighlightStyle(() => pulsePhase),
      })
      map.addLayer(pulseLayer)
      layer = new VectorLayer({
        source,
        properties: { id: LAYER_ID },
        zIndex: 620,
        style: (f) => {
          const focused = String(f.get('complaintId') ?? '') === focusRef.current
          return new Style({
            image: new CircleStyle({
              radius: focused ? 9 : 7,
              fill: new Fill({ color: focused ? '#f97316' : '#38bdf8' }),
              stroke: new Stroke({ color: '#fff', width: focused ? 2.5 : 2 }),
            }),
          })
        },
      })
      map.addLayer(layer)

      const sync = () => {
        if (!layer) return
        const src = layer.getSource()
        if (!src) return
        src.clear()
        for (const c of itemsRef.current) {
          const lon = Number(c.lon)
          const lat = Number(c.lat)
          if (!Number.isFinite(lon) || !Number.isFinite(lat)) continue
          const feat = new Feature({
            geometry: new Point(fromLonLat([lon, lat])),
            complaintId: c.id,
            label: c.title,
          })
          feat.setId(c.id)
          src.addFeature(feat)
        }
        pulseSource.clear()
        const focus = focusRef.current
        const focused = focus ? src.getFeatureById(focus) : null
        const geom = focused?.getGeometry()
        if (geom) {
          pulseSource.addFeature(new Feature({ geometry: geom.clone(), isRadarPoint: true }))
          startPulse()
        } else {
          stopPulse?.()
        }
        layer.changed()
      }
      sync()

      const onClick = (evt: MapBrowserEvent<PointerEvent>) => {
        const hit = map.forEachFeatureAtPixel(evt.pixel, (f, lyr) =>
          lyr === layer ? f : undefined
        )
        if (!hit) {
          onSelectRef.current?.(null)
          return
        }
        const id = String(hit.get('complaintId') ?? '').trim()
        onSelectRef.current?.(id || null)
      }
      const onPointerMove = (evt: MapBrowserEvent<PointerEvent>) => {
        const target = map.getTargetElement()
        if (!target || evt.dragging) return
        const hit = map.forEachFeatureAtPixel(evt.pixel, (f, lyr) =>
          lyr === layer ? f : undefined
        )
        target.style.cursor = hit ? 'pointer' : ''
      }
      clickKey = map.on('singleclick', onClick as never)
      moveKey = map.on('pointermove', onPointerMove as never)

      /** items/focus 변경 시 재동기화용 */
      ;(layer as unknown as { __odorComplaintSync?: () => void }).__odorComplaintSync = sync
    }

    void boot()
    return () => {
      cancelled = true
      if (rafWait) cancelAnimationFrame(rafWait)
      teardown()
    }
  }, [mapRef])

  useEffect(() => {
    const map = mapRef?.current
    if (!map) return
    const layers = map.getLayers().getArray()
    const layer = layers.find((l) => l.get('id') === LAYER_ID) as
      | (import('ol/layer/Vector').default & { __odorComplaintSync?: () => void })
      | undefined
    layer?.__odorComplaintSync?.()
    layer?.changed()
  }, [items, focusId, mapRef])

  /** 입력 위치와 선택된 측정지점을 점선으로 연결 */
  useEffect(() => {
    const map = mapRef?.current
    if (!map || !link) return
    const label = link.sensorLabel.trim()
    const sensor = (sensors ?? []).find(
      (s) =>
        (s.sensorKorNm || s.sensorNm || '').trim() === label &&
        s.lon != null &&
        s.lat != null &&
        Number.isFinite(s.lon) &&
        Number.isFinite(s.lat)
    )
    if (!sensor || sensor.lon == null || sensor.lat == null) return
    const sLon = sensor.lon
    const sLat = sensor.lat
    let cancelled = false
    let linkLayer: import('ol/layer/Vector').default | null = null
    void (async () => {
      const [
        { default: Feature },
        { default: Point },
        { default: LineString },
        { default: VectorLayer },
        { default: VectorSource },
        { fromLonLat },
        { getDistance },
        { Style, Circle: CircleStyle, Fill, Stroke, Text },
      ] = await Promise.all([
        import('ol/Feature'),
        import('ol/geom/Point'),
        import('ol/geom/LineString'),
        import('ol/layer/Vector'),
        import('ol/source/Vector'),
        import('ol/proj'),
        import('ol/sphere'),
        import('ol/style'),
      ])
      if (cancelled) return
      const meters = getDistance([link.lon, link.lat], [sLon, sLat])
      const distLabel =
        meters >= 1000 ? `약 ${(meters / 1000).toFixed(1)}km` : `약 ${Math.round(meters)}m`
      const from = fromLonLat([link.lon, link.lat])
      const to = fromLonLat([sLon, sLat])
      const color = '#f97316'
      const line = new Feature({ geometry: new LineString([from, to]), kind: 'line' })
      line.setStyle(
        new Style({
          stroke: new Stroke({ color, width: 4, lineDash: [10, 8] }),
          text: new Text({
            text: distLabel,
            font: '12px sans-serif',
            overflow: true,
            offsetY: -10,
            fill: new Fill({ color: '#fff' }),
            stroke: new Stroke({ color: 'rgba(0,0,0,0.75)', width: 3 }),
          }),
        })
      )
      const sensorFeat = new Feature({ geometry: new Point(to), kind: 'sensor' })
      sensorFeat.setStyle(
        new Style({
          image: new CircleStyle({
            radius: 10,
            fill: new Fill({ color: 'rgba(249,115,22,0.18)' }),
            stroke: new Stroke({ color, width: 3 }),
          }),
          text: new Text({
            text: label,
            font: '12px sans-serif',
            offsetY: -18,
            overflow: true,
            fill: new Fill({ color: '#fff' }),
            stroke: new Stroke({ color: 'rgba(0,0,0,0.75)', width: 3 }),
          }),
        })
      )
      linkLayer = new VectorLayer({
        source: new VectorSource({ features: [line, sensorFeat] }),
        zIndex: 618,
      })
      map.addLayer(linkLayer)
    })()
    return () => {
      cancelled = true
      if (linkLayer) map.removeLayer(linkLayer)
    }
  }, [link, sensors, mapRef])
  return null
}
