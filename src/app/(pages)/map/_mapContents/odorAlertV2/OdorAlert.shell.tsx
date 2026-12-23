'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { fromLonLat } from 'ol/proj'
import { MapSideListPanel } from '@/app/(pages)/map/_mapComponents/MapSideListPanel'
import { useMapContext } from '@/app/(pages)/map/_mapComponents/MapContext'
import type { OdorSensorListItem } from '@/service/odorSensorService'
import { withBasePath } from '@/lib/basePath'
import {
  MOCK_CAUTION_ALERTS,
  MOCK_RECENT_ALERTS,
  type OdorAlertItem,
} from '@/app/(pages)/(index)/odorPhV2/odorPhDashboardMock'
import {
  buildOdorControlMapPoints,
  OdorControlMapPointsLayer,
} from '@/app/(pages)/map/_mapContents/odorStationListV2/OdorControlMapPointsLayer'
import {
  formatOdorMeasuredAtLabel,
  mockPointRuntime,
  type OdorControlMapPointInfo,
} from '@/app/(pages)/map/_mapContents/odorStationListV2/odorControlMapPointTypes'
import { formatOdorFacilityId } from '@/app/(pages)/map/_mapContents/odorStationListV2/odorStationListRows'
import {
  ODOR_ALERT_PANEL_DEFAULT_WIDTH,
  ODOR_ALERT_PANEL_MAX_WIDTH,
  ODOR_ALERT_PANEL_MIN_WIDTH,
  ODOR_ALERT_SER_ENG,
  type OdorAlertKind,
} from './odorAlertConfig'
import { OdorAlertMapPopup } from './OdorAlertMapPopup'
import { acknowledgeOdorAlerts, useOdorAlertStore } from './odorAlertStore'
import { isLiveOdorAlertId, liveAlertToWorkRow } from './odorAlertLiveRow'
import {
  OdorAlertWorkPanel,
  type OdorAlertAckInput,
  type OdorAlertWorkRow,
} from './OdorAlertWorkPanel'

/** 지도 이동 판단용 팝업 크기 (OdorAlertMapPopup: 폭 268, 높이 약 280, 지점 위 25px) */
const POPUP_HALF_W = 134
const POPUP_ABOVE_H = 280 + 25
const REVEAL_MARGIN = 16

/** 이미 확인된 목업 행용 확인자 표시명 */
const ACK_ACTOR_SAMPLES = ['김하수', '이맑은', '박관측', '최관제'] as const

type Props = {
  leftOffsetPx: number
  onTotalWidthChange: (width: number) => void
  onClose: () => void
  /** 토스트·내 정보 알림에서 열 때 선택할 경보 id */
  initialFocusId?: string | null
  onConsumeInitialFocus?: () => void
  /** 팝업 «지점 상세» — 관제 지점 메뉴로 이동해 해당 지점 상세를 연다 */
  onOpenStationDetail?: (sensorKey: string) => void
}

const ACK_REASON_SAMPLES = [
  '현장 확인',
  '농도 하향',
  '통신 복구 확인',
  '오경보',
  '자동 복귀 후 확인',
] as const

function toWorkRows(items: OdorAlertItem[]): OdorAlertWorkRow[] {
  return items.map((a, i) => {
    const grade = (a.grade >= 3 ? a.grade : 3) as 3 | 4 | 5
    /** 일부는 장애(통신) 목업 — P21-09 */
    const kind: OdorAlertKind = i % 7 === 0 ? 'fault' : 'odor'
    const sensorKey = Number.parseInt(a.sensorNm.replace(/\D/g, ''), 10) || i + 1
    /** 목업: 확인 행은 일부 복귀, 미확인도 일부 복귀로 복귀/확인 열 채움 */
    const recovered = a.confirmed ? a.grade <= 3 || i % 2 === 0 : i % 3 === 0
    const occurredMs = new Date(a.occurredAt).getTime()
    const ackedAt = a.confirmed
      ? new Date(occurredMs + (30 + (i % 4) * 15) * 60 * 1000).toISOString()
      : undefined
    const recoveredAt = recovered
      ? new Date(occurredMs + (60 + (i % 5) * 20) * 60 * 1000).toISOString()
      : undefined
    return {
      id: a.id,
      sensorNm: a.sensorNm,
      sensorKorNm: a.sensorKorNm,
      facilityId: formatOdorFacilityId(a.agency, a.sensorNm, sensorKey),
      agency: a.agency,
      grade,
      occurredAt: a.occurredAt,
      ppm: a.ppm,
      abatementRunning: a.abatementRunning,
      emdNm: a.emdNm,
      kind,
      acked: a.confirmed,
      recovered,
      ackedAt,
      recoveredAt,
      ackReason: a.confirmed
        ? ACK_REASON_SAMPLES[i % ACK_REASON_SAMPLES.length]
        : undefined,
      ackedBy: a.confirmed
        ? ACK_ACTOR_SAMPLES[i % ACK_ACTOR_SAMPLES.length]
        : undefined,
    }
  })
}

/**
 * P21 경보목록 — 좌측 사이드 패널 + 본지도.
 * 간략 보기는 경보 전용 팝업(OdorAlertMapPopup) 사용.
 */
export function OdorAlertShell({
  leftOffsetPx,
  onTotalWidthChange,
  onClose,
  initialFocusId = null,
  onConsumeInitialFocus,
  onOpenStationDetail,
}: Props) {
  const mapContext = useMapContext()
  const { alerts: storeAlerts } = useOdorAlertStore()
  const [sensorsLoaded, setSensorsLoaded] = useState(false)
  const [panelWidth, setPanelWidth] = useState(ODOR_ALERT_PANEL_DEFAULT_WIDTH)
  const [sensors, setSensors] = useState<OdorSensorListItem[]>([])
  const [rows, setRows] = useState<OdorAlertWorkRow[]>(() =>
    toWorkRows([...MOCK_RECENT_ALERTS, ...MOCK_CAUTION_ALERTS])
  )
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [focusKey, setFocusKey] = useState<string | null>(null)
  const [selectedPoint, setSelectedPoint] = useState<OdorControlMapPointInfo | null>(null)
  /** 패널 오른쪽 끝 — 지도 중 패널에 가려진 영역 판단용 */
  const panelWrapRef = useRef<HTMLDivElement>(null)

  /** 지도에 그려진 점과 같은 좌표(실센서 좌표 우선) — 이동·팝업 위치가 점과 일치하도록 */
  const points = useMemo(() => buildOdorControlMapPoints(sensors), [sensors])

  useEffect(() => {
    onTotalWidthChange(panelWidth)
  }, [panelWidth, onTotalWidthChange])

  useEffect(() => () => onTotalWidthChange(0), [onTotalWidthChange])

  const loadSensors = useCallback(async () => {
    try {
      const res = await fetch(withBasePath('/api/odor/sensors'), {
        cache: 'no-store',
        credentials: 'same-origin',
      })
      const json = (await res.json()) as {
        success?: boolean
        data?: OdorSensorListItem[]
      }
      if (!res.ok || !json.success) {
        setSensors([])
        return
      }
      setSensors(Array.isArray(json.data) ? json.data : [])
    } catch {
      setSensors([])
    } finally {
      setSensorsLoaded(true)
    }
  }, [])

  useEffect(() => {
    void loadSensors()
  }, [loadSensors])

  /**
   * 선택 지점이 패널 뒤에 가려지거나 화면 밖이면 지도를 옮겨 팝업까지 보이게 한다.
   * 이미 보이는 위치면 지도는 그대로 둔다.
   * @returns 지도를 이동시켰으면 true — 이동이 끝나면(또는 중단되면) onDone 호출
   */
  const mapInstanceRef = mapContext?.mapInstanceRef
  const revealOnMap = useCallback(
    (lon: number, lat: number, onDone: () => void): boolean => {
      const map = mapInstanceRef?.current
      const target = map?.getTargetElement()
      if (!map || !target) return false
      const view = map.getView()
      const size = map.getSize()
      const res = view.getResolution()
      if (!size || !res) return false
      /** 진행 중인 이동이 있으면 멈추고, 지금 실제 중심 기준으로 다시 계산 */
      if (view.getAnimating()) view.cancelAnimations()
      const center = view.getCenter()
      if (!center) return false

      /**
       * 지점 화면 좌표를 view 중심·해상도로 직접 계산.
       * - 좌표계: 배경지도에 따라 View 좌표계가 바뀜(카카오 5181, 그 외 3857) → 현재 View 좌표계로 변환
       * - padding: 지도 View에 사이드바·패널 폭만큼 padding이 있어 getCenter()는 화면 정중앙이 아니라
       *   padding을 뺀 영역의 중앙 픽셀에 대응
       * (지도 회전은 쓰지 않음 — rotation 0 가정)
       */
      const pc = fromLonLat([lon, lat], view.getProjection())
      const pad = view.padding ?? [0, 0, 0, 0]
      const padTop = pad[0] ?? 0
      const padRight = pad[1] ?? 0
      const padBottom = pad[2] ?? 0
      const padLeft = pad[3] ?? 0
      const centerPxX = padLeft + (size[0] - padLeft - padRight) / 2
      const centerPxY = padTop + (size[1] - padTop - padBottom) / 2
      const px = centerPxX + (pc[0]! - center[0]!) / res
      const py = centerPxY - (pc[1]! - center[1]!) / res

      /** 지도 중 패널에 가려지지 않은 영역 (지도 픽셀 좌표) — padding과 실제 패널 끝 중 큰 쪽 */
      const mapRect = target.getBoundingClientRect()
      const panelEl =
        panelWrapRef.current?.querySelector<HTMLElement>('[data-map-side-list-panel]') ??
        panelWrapRef.current
      const panelRight = panelEl?.getBoundingClientRect().right ?? mapRect.left
      const visLeft = Math.min(size[0], Math.max(padLeft, panelRight - mapRect.left))
      const visRight = size[0] - padRight
      const visTop = padTop
      const visBottom = size[1] - padBottom

      /** 팝업은 지점 위쪽·가로 중앙에 뜸 — 팝업까지 들어갈 여백 확보 */
      const minX = visLeft + POPUP_HALF_W + REVEAL_MARGIN
      const maxX = visRight - POPUP_HALF_W - REVEAL_MARGIN
      const minY = visTop + POPUP_ABOVE_H + REVEAL_MARGIN
      const maxY = visBottom - REVEAL_MARGIN * 2
      if (px >= minX && px <= maxX && py >= minY && py <= maxY) return false

      /** 보이는 영역 안의 목표 위치 (공간이 좁으면 영역 중앙) */
      const goalX = minX <= maxX ? (minX + maxX) / 2 : (visLeft + visRight) / 2
      const goalY = minY <= maxY ? (minY + maxY) / 2 : (visTop + visBottom) / 2
      /** 지점이 goal 픽셀에 오도록 하는 새 중심 (padding 반영 중심 픽셀 기준) */
      const nextCenter = [
        pc[0]! - (goalX - centerPxX) * res,
        pc[1]! + (goalY - centerPxY) * res,
      ]
      /** 완료·중단 모두 onDone — 팝업이 영영 안 뜨는 일이 없도록 */
      view.animate({ center: nextCenter, duration: 350 }, () => onDone())
      return true
    },
    [mapInstanceRef]
  )

  /**
   * 지도 이동 중에는 팝업을 띄우지 않는다(이동이 끝난 뒤 표시).
   * 값 = 이동 대기 중인 요청 번호, null = 팝업 표시 가능
   */
  const [popupHoldToken, setPopupHoldToken] = useState<number | null>(null)
  const popupHoldSeqRef = useRef(0)

  const syncFocusFromAlert = useCallback(
    (id: string | null) => {
      setSelectedId(id)
      if (!id) {
        setFocusKey(null)
        setSelectedPoint(null)
        setPopupHoldToken(null)
        return
      }
      const row = rows.find((r) => r.id === id)
      if (!row) return

      const pointKey = (p: (typeof points)[number]) =>
        p.id.startsWith('pt-') ? p.id.slice(3) : p.id

      const sensor = sensors.find(
        (s) =>
          (s.sensorKorNm ?? '').trim() === row.sensorKorNm ||
          (s.sensorNm ?? '').trim() === row.sensorNm
      )
      const p =
        (sensor
          ? points.find((x) => pointKey(x) === String(sensor.sensorKey))
          : undefined) ??
        points.find(
          (x) =>
            x.label === row.sensorKorNm ||
            x.label.includes(row.sensorKorNm) ||
            pointKey(x) === row.sensorNm
        )

      if (p) {
        const sensorKey = pointKey(p)
        const runtime = mockPointRuntime(sensorKey, row.grade, p.agency)
        setFocusKey(sensorKey)
        setSelectedPoint({
          sensorKey,
          label: p.label,
          grade: row.grade,
          emdNm: p.emdNm,
          agency: p.agency,
          lon: p.lon,
          lat: p.lat,
          facilityId: formatOdorFacilityId(
            row.agency,
            row.sensorNm,
            Number(sensorKey) || 0
          ),
          measuredAtLabel: formatOdorMeasuredAtLabel(),
          abatementRunning: row.abatementRunning,
          comm: runtime.comm,
          online: runtime.online,
          ppm: row.ppm,
        })
        /** 지도 이동이 필요하면 이동이 끝난 뒤 팝업 표시 */
        const token = ++popupHoldSeqRef.current
        const panning = revealOnMap(p.lon, p.lat, () =>
          setPopupHoldToken((cur) => (cur === token ? null : cur))
        )
        setPopupHoldToken(panning ? token : null)
      } else {
        setFocusKey(null)
        setSelectedPoint(null)
        setPopupHoldToken(null)
      }
    },
    [rows, points, sensors, revealOnMap]
  )

  /* 실시간(토스트) 경보를 목록에 병합 — 맨 앞에 추가 */
  useEffect(() => {
    setRows((prev) => {
      const have = new Set(prev.map((r) => r.id))
      const added = storeAlerts
        .filter((a) => isLiveOdorAlertId(a.id) && !have.has(a.id))
        .map(liveAlertToWorkRow)
      return added.length > 0 ? [...added, ...prev] : prev
    })
  }, [storeAlerts])

  const handleAck = useCallback((ids: string[], payload: OdorAlertAckInput) => {
    const reason = payload.reason.trim()
    const actor = payload.actor.trim()
    const at =
      payload.ackedAt && !Number.isNaN(new Date(payload.ackedAt).getTime())
        ? payload.ackedAt
        : new Date().toISOString()
    if (!actor || ids.length === 0) return
    /* 실시간 경보는 스토어에도 반영 — 토스트 제거·내 정보 알림 읽음 처리 */
    const liveIds = ids.filter(isLiveOdorAlertId)
    if (liveIds.length > 0) {
      acknowledgeOdorAlerts({
        alertIds: liveIds,
        reason,
        mode: liveIds.length > 1 ? 'bulk' : 'single',
        actor,
      })
    }
    setRows((prev) =>
      prev.map((r) => {
        if (!ids.includes(r.id)) return r
        const recovered = r.recovered || r.grade <= 3
        return {
          ...r,
          acked: true,
          recovered,
          ackReason: reason,
          ackedBy: actor,
          ackedAt: at,
          recoveredAt: recovered ? (r.recoveredAt ?? at) : r.recoveredAt,
        }
      })
    )
  }, [])

  const handlePointSelect = useCallback(
    (point: OdorControlMapPointInfo | null) => {
      /** 지도에서 직접 고른 지점은 이미 보이는 위치 — 이동 없이 바로 팝업 */
      setPopupHoldToken(null)
      setFocusKey(point?.sensorKey ?? null)
      if (!point) {
        setSelectedPoint(null)
        setSelectedId(null)
        return
      }
      const match = rows.find(
        (r) => r.sensorNm === point.sensorKey || r.sensorKorNm === point.label
      )
      setSelectedId(match?.id ?? null)
      if (match) {
        setSelectedPoint({
          ...point,
          grade: match.grade,
          ppm: match.ppm,
          abatementRunning: match.abatementRunning,
          facilityId: match.facilityId || point.facilityId,
        })
      } else {
        /** 경보 목록에 없는 지점 — 팝업 없이 pulse만 */
        setSelectedPoint(null)
      }
    },
    [rows]
  )

  /* 토스트·알림에서 열린 경우 해당 경보 행을 선택(목록 이동·지도 포커스) */
  useEffect(() => {
    if (!initialFocusId || !sensorsLoaded) return
    if (!rows.some((r) => r.id === initialFocusId)) return
    syncFocusFromAlert(initialFocusId)
    onConsumeInitialFocus?.()
  }, [initialFocusId, sensorsLoaded, rows, syncFocusFromAlert, onConsumeInitialFocus])

  const selectedAlert = selectedId
    ? (rows.find((r) => r.id === selectedId) ?? null)
    : null


  return (
    <>
      <div ref={panelWrapRef} className="pointer-events-auto shrink-0">
        <MapSideListPanel
          width={panelWidth}
          minWidth={ODOR_ALERT_PANEL_MIN_WIDTH}
          maxWidth={ODOR_ALERT_PANEL_MAX_WIDTH}
          leftOffsetPx={leftOffsetPx}
          onWidthChange={setPanelWidth}
          contentClassName="overflow-hidden"
          serEng={ODOR_ALERT_SER_ENG}
        >
          <OdorAlertWorkPanel
            rows={rows}
            selectedId={selectedId}
            onSelectId={syncFocusFromAlert}
            onAck={handleAck}
            onClose={onClose}
          />
        </MapSideListPanel>
      </div>
      <OdorControlMapPointsLayer
        sensors={sensors}
        showPoints
        alertOnly
        focusKey={focusKey}
        panOnFocus={false}
        onPointSelect={handlePointSelect}
      />
      {selectedPoint && selectedAlert && popupHoldToken == null ? (
        <OdorAlertMapPopup
          map={mapContext?.mapInstanceRef?.current ?? null}
          lon={selectedPoint.lon}
          lat={selectedPoint.lat}
          label={selectedPoint.label || selectedAlert.sensorKorNm}
          facilityId={selectedAlert.facilityId || selectedPoint.facilityId}
          alert={selectedAlert}
          onAck={(id, payload) => handleAck([id], payload)}
          onOpenStationDetail={
            onOpenStationDetail
              ? () => onOpenStationDetail(selectedPoint.sensorKey)
              : undefined
          }
          onClose={() => {
            setSelectedPoint(null)
            setSelectedId(null)
            setFocusKey(null)
          }}
        />
      ) : null}
    </>
  )
}
