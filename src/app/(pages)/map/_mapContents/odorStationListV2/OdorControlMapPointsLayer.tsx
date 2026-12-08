'use client'

import { useEffect, useMemo, useRef } from 'react'
import type { MapBrowserEvent } from 'ol'
import type Feature from 'ol/Feature'
import type { EventsKey } from 'ol/events'
import type { OdorSensorListItem } from '@/service/odorSensorService'
import { useMapContext } from '@/app/(pages)/map/_mapComponents/MapContext'
import {
  buildDashboardGradeMock,
  gradeToStatus,
  type OdorGrade,
  type OdorGradePointMock,
} from '@/app/(pages)/(index)/odorPhV2/odorPhDashboardMock'
import { ODOR_LIVE_GRADE_HEX } from '@/app/(pages)/(index)/odorPhV2/odorLiveStatusColors'
import {
  createDataQuerySelectionRowHighlightStyle,
  DATA_QUERY_SELECTION_PULSE_STEP,
} from '@/lib/mapDataQueryMapHighlight'
import {
  formatOdorMeasuredAtLabel,
  mockPointRuntime,
  type OdorControlMapPointInfo,
} from './odorControlMapPointTypes'
import { formatOdorFacilityId } from './odorStationListRows'

type Props = {
  sensors: OdorSensorListItem[]
  showPoints: boolean
  alertOnly: boolean
  focusKey: string | null
  onPointSelect?: (point: OdorControlMapPointInfo | null) => void
  /**
   * true면 포커스 시 view.setCenter (기본).
   * 하단 상세 등으로 가시 영역을 맞출 때는 false — 셸에서 이동.
   */
  panOnFocus?: boolean
}

type SyncFn = (pts: OdorGradePointMock[], focus: string | null, fit: boolean) => void

function pointSensorKey(p: OdorGradePointMock): string {
  return p.id.startsWith('pt-') ? p.id.slice(3) : p.id
}

/**
 * 지도에 실제로 그리는 측정지점 목록.
 * 대시보드 목업(UI 대수 19)에 포함된 센서만 — 목록·통합 현황과 동일.
 * 실센서 좌표가 있으면 목업 좌표 대신 사용.
 * 지도 이동·팝업 위치도 이 좌표를 써야 점과 어긋나지 않는다.
 */
export function buildOdorControlMapPoints(sensors: OdorSensorListItem[]): OdorGradePointMock[] {
  const { points: mockPts } = buildDashboardGradeMock(sensors)
  const byKey = new Map(mockPts.map((p) => [pointSensorKey(p), p] as const))
  const out: OdorGradePointMock[] = []
  const seen = new Set<string>()
  for (const s of sensors) {
    const lon = s.lon
    const lat = s.lat
    if (lon == null || lat == null || !Number.isFinite(lon) || !Number.isFinite(lat)) {
      continue
    }
    const key = String(s.sensorKey)
    const mock = byKey.get(key)
    /** 통합 현황·목록 기준(UI 대수) 밖 센서는 지도에도 그리지 않음 */
    if (!mock) continue
    seen.add(key)
    const label =
      (s.sensorKorNm ?? '').trim() || (s.sensorNm ?? '').trim() || mock?.label || key
    const grade = (mock?.grade ?? 1) as OdorGrade
    out.push({
      id: `pt-${key}`,
      lon,
      lat,
      grade,
      status: mock?.status ?? gradeToStatus(grade),
      emdNm: (s.emdNm ?? '').trim() || mock?.emdNm || '—',
      label,
      agency: (s.agency ?? '').trim() || mock?.agency || '미지정',
    })
  }
  for (const p of mockPts) {
    const key = pointSensorKey(p)
    if (seen.has(key)) continue
    out.push(p)
  }
  return out
}

function featureToInfo(f: Feature): OdorControlMapPointInfo | null {
  const sensorKey = String(f.get('sensorKey') ?? '').trim()
  if (!sensorKey) return null
  const gradeNum = Number(f.get('odorGrade') ?? 2)
  const grade = ([1, 2, 3, 4, 5].includes(gradeNum) ? gradeNum : 2) as OdorGrade
  const lon = Number(f.get('lon'))
  const lat = Number(f.get('lat'))
  if (!Number.isFinite(lon) || !Number.isFinite(lat)) return null
  const agency = String(f.get('agency') ?? '').trim()
  const runtime = mockPointRuntime(sensorKey, grade, agency)
  const facilityId =
    String(f.get('facilityId') ?? '').trim() ||
    formatOdorFacilityId(
      agency,
      String(f.get('sensorNm') ?? '').trim(),
      Number(sensorKey) || 0
    )
  return {
    sensorKey,
    label: String(f.get('label') ?? '').trim() || sensorKey,
    grade,
    emdNm: String(f.get('emdNm') ?? '').trim(),
    agency,
    lon,
    lat,
    facilityId,
    measuredAtLabel: formatOdorMeasuredAtLabel(),
    abatementRunning: runtime.abatementRunning,
    comm: runtime.comm,
    online: runtime.online,
  }
}

/** 관제 지점 — 본지도에 측정지점 + 4·5등급 레이더 펄스 */
export function OdorControlMapPointsLayer({
  sensors,
  showPoints,
  alertOnly,
  focusKey,
  onPointSelect,
  panOnFocus = true,
}: Props) {
  const mapContext = useMapContext()
  const mapRef = mapContext?.mapInstanceRef
  const onPointSelectRef = useRef(onPointSelect)
  onPointSelectRef.current = onPointSelect
  const panOnFocusRef = useRef(panOnFocus)
  panOnFocusRef.current = panOnFocus
  const sensorsRef = useRef(sensors)
  sensorsRef.current = sensors

  const points = useMemo(() => buildOdorControlMapPoints(sensors), [sensors])

  const visiblePoints = useMemo(() => {
    if (!showPoints) return [] as OdorGradePointMock[]
    if (!alertOnly) return points
    return points.filter(
      (p) =>
        p.grade >= 3 ||
        (focusKey != null && pointSensorKey(p) === focusKey)
    )
  }, [points, showPoints, alertOnly, focusKey])

  const syncRef = useRef<SyncFn | null>(null)
  /** change:view 재그리기용 최신 인자 */
  const latestSyncArgsRef = useRef<{ pts: OdorGradePointMock[]; focus: string | null }>({
    pts: [],
    focus: null,
  })
  const didFitRef = useRef(false)

  useEffect(() => {
    let cancelled = false
    let pointLayer: import('ol/layer/Vector').default | null = null
    let pulseLayer: import('ol/layer/Vector').default | null = null
    let stopPulse: (() => void) | null = null
    let rafWait = 0
    let clickKey: EventsKey | undefined
    let moveKey: EventsKey | undefined
    /** 배경지도 전환으로 View(좌표계)가 바뀌면 점을 새 좌표계로 다시 그림 */
    let viewKey: EventsKey | undefined
    let unByKeyFn: ((key: EventsKey) => void) | null = null

    const teardown = () => {
      stopPulse?.()
      if (unByKeyFn) {
        if (clickKey) unByKeyFn(clickKey)
        if (moveKey) unByKeyFn(moveKey)
        if (viewKey) unByKeyFn(viewKey)
      }
      const map = mapRef?.current
      if (map) {
        const target = map.getTargetElement()
        if (target) target.style.cursor = ''
        if (pointLayer) map.removeLayer(pointLayer)
        if (pulseLayer) map.removeLayer(pulseLayer)
      }
      pointLayer = null
      pulseLayer = null
      stopPulse = null
      syncRef.current = null
      clickKey = undefined
      moveKey = undefined
      viewKey = undefined
    }

    const init = async () => {
      const map = mapRef?.current
      if (!map) {
        rafWait = requestAnimationFrame(() => {
          if (!cancelled) void init()
        })
        return
      }

      const [
        { default: VectorLayer },
        { default: VectorSource },
        { Style, Fill, Stroke, Circle: CircleStyle, Text },
        { default: FeatureCtor },
        { default: Point },
        { fromLonLat },
        { buffer: bufferExtent, isEmpty: isEmptyExtent },
        { unByKey },
      ] = await Promise.all([
        import('ol/layer/Vector'),
        import('ol/source/Vector'),
        import('ol/style'),
        import('ol/Feature'),
        import('ol/geom/Point'),
        import('ol/proj'),
        import('ol/extent'),
        import('ol/Observable'),
      ])
      if (cancelled || !mapRef?.current) return
      unByKeyFn = unByKey

      const pointSource = new VectorSource()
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
      const pulseStyle = createDataQuerySelectionRowHighlightStyle(() => pulsePhase)

      pointLayer = new VectorLayer({
        source: pointSource,
        zIndex: 60,
        style: (feature) => {
          const grade = Number(feature.get('odorGrade') ?? 2) as 1 | 2 | 3 | 4 | 5
          const label = String(feature.get('label') ?? '').trim()
          const fill = ODOR_LIVE_GRADE_HEX[grade] ?? '#22c55e'
          return new Style({
            image: new CircleStyle({
              radius: 7,
              fill: new Fill({ color: fill }),
              stroke: new Stroke({ color: '#fff', width: 1.5 }),
            }),
            text: label
              ? new Text({
                  text: label,
                  font: '12px sans-serif',
                  offsetY: -14,
                  fill: new Fill({ color: '#fff' }),
                  stroke: new Stroke({ color: 'rgba(0,0,0,0.75)', width: 3 }),
                })
              : undefined,
          })
        },
      })
      pointLayer.set('name', 'odorControlMapPoints')

      pulseLayer = new VectorLayer({
        source: pulseSource,
        zIndex: 59,
        style: pulseStyle,
      })
      pulseLayer.set('name', 'odorControlMapPulse')

      map.addLayer(pulseLayer)
      map.addLayer(pointLayer)

      const onClick = (evt: MapBrowserEvent<PointerEvent>) => {
        const hit = map.forEachFeatureAtPixel(
          evt.pixel,
          (feat, layer) => (layer === pointLayer ? feat : undefined),
          { hitTolerance: 8 }
        )
        if (!hit) {
          onPointSelectRef.current?.(null)
          return
        }
        const info = featureToInfo(hit as Feature)
        if (info) {
          evt.stopPropagation()
          onPointSelectRef.current?.(info)
        }
      }
      clickKey = map.on('singleclick', onClick as never)

      const onPointerMove = (evt: MapBrowserEvent<PointerEvent>) => {
        if (evt.dragging) return
        const hit = map.forEachFeatureAtPixel(
          evt.pixel,
          (_feat, layer) => layer === pointLayer,
          { hitTolerance: 8 }
        )
        const target = map.getTargetElement()
        if (target) target.style.cursor = hit ? 'pointer' : ''
      }
      moveKey = map.on('pointermove', onPointerMove as never)

      const sync: SyncFn = (pts, focus, fit) => {
        const olMap = mapRef?.current
        if (!olMap) return
        pointSource.clear()
        pulseSource.clear()
        stopPulse?.()
        const sensorByKey = new Map(
          sensorsRef.current.map((s) => [String(s.sensorKey), s] as const)
        )
        for (const p of pts) {
          const key = pointSensorKey(p)
          const sensor = sensorByKey.get(key)
          const agency = String(p.agency || sensor?.agency || '').trim()
          const sensorNm = String(sensor?.sensorNm ?? '').trim()
          const geom = new Point(fromLonLat([p.lon, p.lat], olMap.getView().getProjection()))
          pointSource.addFeature(
            new FeatureCtor({
              geometry: geom,
              odorGrade: p.grade,
              label: p.label,
              sensorKey: key,
              sensorNm,
              emdNm: p.emdNm,
              agency,
              facilityId: formatOdorFacilityId(
                agency,
                sensorNm,
                Number(key) || 0
              ),
              lon: p.lon,
              lat: p.lat,
            })
          )
        }
        /** 미선택: 경보(4·5) 전부 pulse / 선택: 해당 지점만 */
        if (focus) {
          const found = pointSource
            .getFeatures()
            .find((f) => String(f.get('sensorKey')) === focus)
          const geom = found?.getGeometry()
          if (geom && geom.getType() === 'Point') {
            const coords = (geom as InstanceType<typeof Point>).getCoordinates()
            pulseSource.addFeature(
              new FeatureCtor({
                geometry: geom.clone(),
                isRadarPoint: true,
              })
            )
            if (panOnFocusRef.current) {
              const view = olMap.getView()
              view.setCenter(coords)
              view.setZoom(Math.max(view.getZoom() ?? 15, 15))
            }
          }
        } else {
          for (const p of pts) {
            if (p.grade < 4) continue
            pulseSource.addFeature(
              new FeatureCtor({
                geometry: new Point(fromLonLat([p.lon, p.lat], olMap.getView().getProjection())),
                isRadarPoint: true,
              })
            )
          }
          if (fit && pts.length > 0) {
            const extent = pointSource.getExtent()
            if (!isEmptyExtent(extent) && extent.every((v) => Number.isFinite(v))) {
              olMap.getView().fit(bufferExtent(extent, 200), {
                padding: [48, 48, 48, 48],
                maxZoom: 15,
                duration: 0,
              })
            }
          }
        }
        if (pulseSource.getFeatures().length > 0) startPulse()
      }

      syncRef.current = sync
      viewKey = map.on('change:view', () => {
        const { pts, focus } = latestSyncArgsRef.current
        sync(pts, focus, false)
      })
      sync(visiblePoints, focusKey, !didFitRef.current)
      if (visiblePoints.length > 0) didFitRef.current = true
    }

    void init()

    return () => {
      cancelled = true
      if (rafWait) cancelAnimationFrame(rafWait)
      teardown()
      didFitRef.current = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- open once
  }, [mapRef])

  useEffect(() => {
    latestSyncArgsRef.current = { pts: visiblePoints, focus: focusKey }
    syncRef.current?.(visiblePoints, focusKey, false)
  }, [visiblePoints, focusKey])

  return null
}
