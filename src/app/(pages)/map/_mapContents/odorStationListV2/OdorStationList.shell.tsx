'use client'

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent,
  type ReactNode,
} from 'react'
import { createPortal } from 'react-dom'
import { fromLonLat } from 'ol/proj'
import { ChevronLeft, RadioTower } from 'lucide-react'
import type { OdorAlertItem as OdorPhAlertItem } from '@/app/(pages)/(index)/odorPh/odorPhDashboardMock'
import {
  buildDashboardGradeMock,
  type OdorAlertItem,
} from '@/app/(pages)/(index)/odorPhV2/odorPhDashboardMock'
import type { OdorSensorListItem } from '@/service/odorSensorService'
import { withBasePath } from '@/lib/basePath'
import { cn } from '@/lib/utils'
import { MapFloatResizableFrame } from '../../_mapComponents/MapFloatResizableFrame'
import { scheduleAnimateMapToCenter3857 } from '../../_mapComponents/config/mapAutoNavigation'
import { useMapContext } from '../../_mapComponents/MapContext'
import { MAP_LAYER_PANEL_SURFACE_CLASS } from '../../_mapComponents/mapControlPanel/mapLayerPanelLayout'
import {
  ODOR_MAP_FLOAT_SURFACE_OPACITY_RESET_CLASS,
  odorMapFloatBodyOpacityStyle,
  odorMapFloatHeaderOpacityStyle,
} from '../odorMapFloatOpacity'
import { OdorAlertDetailBottomSheet } from '../odorDashboard2/OdorAlertDetailBottomSheet'
import { ODOR_DASHBOARD2_FLOAT_RIGHT_INSET } from '../odorDashboard2/odorDashboard2Config'
import { OdorControlMapPointsLayer } from './OdorControlMapPointsLayer'
import { OdorControlMapPointPopup } from './OdorControlMapPointPopup'
import {
  formatOdorMeasuredAtLabel,
  type OdorControlMapPointInfo,
} from './odorControlMapPointTypes'
import { OdorStationListPanel } from './OdorStationListPanel'
import {
  buildOdorStationRows,
  stationRowToAlertItem,
  type OdorStationRow,
} from './odorStationListRows'
import {
  ODOR_STATION_LIST_V2_DETAIL_BOTTOM,
  ODOR_STATION_LIST_V2_DETAIL_GAP,
  ODOR_STATION_LIST_V2_DETAIL_HEIGHT_VH,
  ODOR_STATION_LIST_V2_FLOAT_BOTTOM,
  ODOR_STATION_LIST_V2_FLOAT_LEFT_INSET,
  ODOR_STATION_LIST_V2_FLOAT_MAX_WIDTH,
  ODOR_STATION_LIST_V2_FLOAT_MIN_WIDTH,
  ODOR_STATION_LIST_V2_FLOAT_TOP,
  ODOR_STATION_LIST_V2_FLOAT_WIDTH,
  ODOR_STATION_LIST_V2_SER_ENG,
} from './odorStationListConfig'

type Props = {
  leftOffsetPx: number
  onTotalWidthChange: (width: number) => void
  onClose: () => void
  /** 통합현황 등에서 넘어온 지점 — 진입 시 포커스·팝업 */
  initialFocusKey?: string | null
  onConsumeInitialFocus?: () => void
  /** 상세 «통신 계통도 보기» — 통신 상태 메뉴로 이동해 해당 지점 선택 */
  onOpenCommDiagram?: (sensorKey: string) => void
}

function rowToPointInfo(row: OdorStationRow): OdorControlMapPointInfo {
  return {
    sensorKey: row.id,
    label: row.sensorKorNm,
    grade: row.grade,
    emdNm: row.emdNm,
    agency: row.agency,
    lon: row.lon,
    lat: row.lat,
    facilityId: row.facilityId,
    measuredAtLabel: formatOdorMeasuredAtLabel(row.measuredAt),
    abatementRunning: row.abatementRunning,
    comm: row.comm,
    online: row.online,
    ppm: row.ppm,
  }
}

/**
 * V2 관제 지점 — 플로팅 패널 + 측정지점 표·지도 점·팝업
 */
export function OdorStationListShell({
  leftOffsetPx,
  onTotalWidthChange,
  onClose,
  initialFocusKey = null,
  onConsumeInitialFocus,
  onOpenCommDiagram,
}: Props) {
  const mapContext = useMapContext()
  const [floatWidth, setFloatWidth] = useState(ODOR_STATION_LIST_V2_FLOAT_WIDTH)
  const [sensors, setSensors] = useState<OdorSensorListItem[]>([])
  const [selectedRow, setSelectedRow] = useState<OdorStationRow | null>(null)
  const [selectedPoint, setSelectedPoint] = useState<OdorControlMapPointInfo | null>(null)
  const [detailAlert, setDetailAlert] = useState<OdorAlertItem | null>(null)
  const [headerExport, setHeaderExport] = useState<ReactNode | null>(null)
  const [panelBodyOpen, setPanelBodyOpen] = useState(true)
  const [mounted, setMounted] = useState(false)
  const appliedInitialFocusRef = useRef<string | null>(null)
  /** 연속 선택 시 이전 fly 완료로 팝업이 뜨지 않게 */
  const flyGenRef = useRef(0)
  const detailAlertRef = useRef<OdorAlertItem | null>(null)
  detailAlertRef.current = detailAlert
  const onConsumeInitialFocusRef = useRef(onConsumeInitialFocus)
  onConsumeInitialFocusRef.current = onConsumeInitialFocus

  const { points } = useMemo(() => buildDashboardGradeMock(sensors), [sensors])
  const stationRows = useMemo(
    () => buildOdorStationRows(sensors, points),
    [sensors, points]
  )

  useEffect(() => {
    setMounted(true)
  }, [])

  useEffect(() => {
    onTotalWidthChange(0)
  }, [onTotalWidthChange])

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
    }
  }, [])

  useEffect(() => {
    void loadSensors()
  }, [loadSensors])

  const flyToRow = useCallback(
    (
      row: OdorStationRow,
      opts?: { forDetail?: boolean; onComplete?: () => void }
    ) => {
      const map = mapContext?.mapInstanceRef?.current
      if (!map || !Number.isFinite(row.lon) || !Number.isFinite(row.lat)) {
        opts?.onComplete?.()
        return
      }
      const center = fromLonLat([row.lon, row.lat]) as [number, number]
      const zoom = Math.max(map.getView().getZoom() ?? 14, 15)
      const panelLeftNow = leftOffsetPx + ODOR_STATION_LIST_V2_FLOAT_LEFT_INSET
      const leftInset =
        panelLeftNow + floatWidth + ODOR_STATION_LIST_V2_DETAIL_GAP
      const forDetail = opts?.forDetail === true
      const bottomInset = forDetail
        ? (typeof window !== 'undefined' ? window.innerHeight : 900) *
            (ODOR_STATION_LIST_V2_DETAIL_HEIGHT_VH / 100) +
          ODOR_STATION_LIST_V2_DETAIL_BOTTOM +
          8
        : 96
      const nudgeDownPx = forDetail ? 48 : 24
      scheduleAnimateMapToCenter3857(map, center, zoom, {
        applyMapViewPadding: () => mapContext?.applyMapViewPaddingRef?.current?.(),
        viewportInsets: [
          ODOR_STATION_LIST_V2_FLOAT_TOP + nudgeDownPx,
          ODOR_DASHBOARD2_FLOAT_RIGHT_INSET,
          Math.max(40, bottomInset - nudgeDownPx),
          leftInset,
        ],
        onComplete: opts?.onComplete,
      })
    },
    [mapContext, leftOffsetPx, floatWidth]
  )

  const clearSelection = useCallback(() => {
    flyGenRef.current += 1
    setSelectedRow(null)
    setSelectedPoint(null)
    setDetailAlert(null)
  }, [])

  const applyStation = useCallback(
    (row: OdorStationRow, opts?: { fly?: boolean; openDetail?: boolean }) => {
      const shouldFly = opts?.fly !== false
      /** 자세히 보기가 이미 열려 있으면 닫지 않고 내용만 교체 */
      const stayInDetail =
        opts?.openDetail === true || detailAlertRef.current != null
      const gen = ++flyGenRef.current
      setSelectedRow(row)

      if (stayInDetail) {
        setDetailAlert(stationRowToAlertItem(row))
        setSelectedPoint(null)
        if (shouldFly) flyToRow(row, { forDetail: true })
        return
      }

      setDetailAlert(null)

      if (!shouldFly) {
        setSelectedPoint(rowToPointInfo(row))
        return
      }

      /** 이동 중에는 간략 오버레이 숨김 → 이동 완전 종료 후 표시 */
      setSelectedPoint(null)
      flyToRow(row, {
        forDetail: false,
        onComplete: () => {
          if (flyGenRef.current !== gen) return
          // 마지막 프레임·포지션 안정화 후 팝업
          requestAnimationFrame(() => {
            requestAnimationFrame(() => {
              if (flyGenRef.current !== gen) return
              setSelectedPoint(rowToPointInfo(row))
            })
          })
        },
      })
    },
    [flyToRow]
  )

  const handleOpenDetail = useCallback(() => {
    if (!selectedRow) return
    setDetailAlert(stationRowToAlertItem(selectedRow))
    flyToRow(selectedRow, { forDetail: true })
  }, [selectedRow, flyToRow])

  const handleSelectStation = useCallback(
    (row: OdorStationRow | null) => {
      if (!row) {
        clearSelection()
        return
      }
      if (selectedRow?.id === row.id && !detailAlert) {
        clearSelection()
        return
      }
      applyStation(row)
    },
    [applyStation, clearSelection, selectedRow?.id, detailAlert]
  )

  const handlePointSelect = useCallback(
    (point: OdorControlMapPointInfo | null) => {
      if (!point) {
        clearSelection()
        return
      }
      if (point.sensorKey === selectedRow?.id && !detailAlert) {
        clearSelection()
        return
      }
      const row =
        stationRows.find(
          (r) => r.id === point.sensorKey || String(r.sensorKey) === point.sensorKey
        ) ?? null
      if (row) {
        applyStation(row, { fly: true })
        return
      }
      setSelectedRow(null)
      setSelectedPoint(point)
      setDetailAlert(null)
    },
    [applyStation, clearSelection, selectedRow?.id, stationRows, detailAlert]
  )

  useEffect(() => {
    const key = initialFocusKey?.trim() || null
    if (!key || stationRows.length === 0) return
    if (appliedInitialFocusRef.current === key) return
    appliedInitialFocusRef.current = key
    const row =
      stationRows.find((r) => r.id === key || String(r.sensorKey) === key) ?? null
    if (row) applyStation(row, { openDetail: true })
    onConsumeInitialFocusRef.current?.()
  }, [initialFocusKey, stationRows, applyStation])

  const floatLeft = leftOffsetPx + ODOR_STATION_LIST_V2_FLOAT_LEFT_INSET
  const focusKey = selectedRow?.id ?? selectedPoint?.sensorKey ?? null

  const togglePanelBody = useCallback(() => {
    setPanelBodyOpen((v) => !v)
  }, [])

  /** 접기: 더블클릭 / 펼치기: 원클릭 — 엑셀/PDF 등 data-no-panel-toggle 제외 */
  const onTitleBarToggle = useCallback(
    (e: MouseEvent) => {
      if ((e.target as HTMLElement).closest('[data-no-panel-toggle]')) return
      togglePanelBody()
    },
    [togglePanelBody]
  )

  const collapseIcon = (
    <span
      /* 클릭 범위 확장 — 음수 margin으로 배치는 그대로, 위·아래·왼쪽 8px · 오른쪽 4px(제목 간격) */
      className="-my-2 -ml-2 -mr-1 box-content inline-flex h-3.5 w-3.5 shrink-0 cursor-pointer items-center justify-center py-2 pl-2 pr-1"
      aria-hidden
      onClick={(e) => {
        /* 펼친 상태에서는 화살표 원클릭으로 접기 (접힌 상태는 헤더 클릭이 처리) */
        if (!panelBodyOpen) return
        e.stopPropagation()
        togglePanelBody()
      }}
    >
      <ChevronLeft
        className={cn(
          'h-3.5 w-3.5 shrink-0 text-slate-500 transition-transform dark:text-white/70',
          !panelBodyOpen && '-rotate-90'
        )}
      />
    </span>
  )

  const detailSheet = (
    <OdorAlertDetailBottomSheet
      alert={detailAlert as OdorPhAlertItem | null}
      stations={stationRows}
      onOpenCommDiagram={
        onOpenCommDiagram && detailAlert
          ? () => {
              /* 상세 id = st-{sensorKey} */
              const key = detailAlert.id.startsWith('st-')
                ? detailAlert.id.slice(3)
                : (selectedRow?.id ?? '')
              if (key) onOpenCommDiagram(key)
            }
          : undefined
      }
      leftPx={floatLeft + floatWidth + ODOR_STATION_LIST_V2_DETAIL_GAP}
      rightPx={ODOR_DASHBOARD2_FLOAT_RIGHT_INSET}
      bottomPx={ODOR_STATION_LIST_V2_DETAIL_BOTTOM}
      onClose={() => {
        setDetailAlert(null)
        if (!selectedRow) return
        const gen = ++flyGenRef.current
        const row = selectedRow
        setSelectedPoint(null)
        flyToRow(row, {
          forDetail: false,
          onComplete: () => {
            if (flyGenRef.current !== gen) return
            requestAnimationFrame(() => {
              requestAnimationFrame(() => {
                if (flyGenRef.current !== gen) return
                setSelectedPoint(rowToPointInfo(row))
              })
            })
          },
        })
      }}
    />
  )

  return (
    <>
      {mounted
        ? createPortal(
            <div
              /* 축척(.ggnr-scale-bar-fixed, z-30)보다 위 · 우측 메뉴(z-40)보다 아래 */
              className="pointer-events-none fixed inset-0 z-[31]"
              data-ser-eng={ODOR_STATION_LIST_V2_SER_ENG}
            >
              <div
                className="pointer-events-none absolute flex items-start"
                style={{
                  left: floatLeft,
                  top: ODOR_STATION_LIST_V2_FLOAT_TOP,
                  maxHeight: `calc(100vh - ${ODOR_STATION_LIST_V2_FLOAT_TOP + ODOR_STATION_LIST_V2_FLOAT_BOTTOM}px)`,
                  height: panelBodyOpen
                    ? `calc(100vh - ${ODOR_STATION_LIST_V2_FLOAT_TOP + ODOR_STATION_LIST_V2_FLOAT_BOTTOM}px)`
                    : 'auto',
                }}
              >
                {panelBodyOpen ? (
                  <MapFloatResizableFrame
                    width={floatWidth}
                    minWidth={ODOR_STATION_LIST_V2_FLOAT_MIN_WIDTH}
                    maxWidth={ODOR_STATION_LIST_V2_FLOAT_MAX_WIDTH}
                    onWidthChange={setFloatWidth}
                    resizeEdge="right"
                    className={cn(
                      'pointer-events-auto h-full',
                      MAP_LAYER_PANEL_SURFACE_CLASS,
                      ODOR_MAP_FLOAT_SURFACE_OPACITY_RESET_CLASS,
                      /* 리사이즈 핸들용 목록 mr-10px 불필요 — 스크롤만 얇게 */
                      '[&_.standard-list-scroll]:!mr-0 [&_.scrollbar-thin]:!mr-0'
                    )}
                  >
                    <div
                      role="button"
                      tabIndex={0}
                      className="standard-map-float-header h-10 shrink-0 cursor-pointer gap-1 !py-0 border-b border-slate-200 dark:border-white/10"
                      style={odorMapFloatHeaderOpacityStyle()}
                      title="관제 지점 — 더블클릭으로 접기"
                      aria-label="관제 지점 접기 (더블클릭)"
                      aria-expanded={panelBodyOpen}
                      onDoubleClick={onTitleBarToggle}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault()
                          togglePanelBody()
                        }
                      }}
                    >
                      <div className="flex min-w-0 flex-1 items-center gap-1">
                        {collapseIcon}
                        <div className="flex items-center">
                          <div className="flex h-8 w-7 shrink-0 items-center justify-start pl-1">
                            <RadioTower className="h-4 w-4 text-primary/80" aria-hidden />
                          </div>
                          <span className="standard-map-float-header-title text-[13px] leading-none">관제 지점</span>
                        </div>
                      </div>
                      <div
                        data-no-panel-toggle
                        className="flex h-full shrink-0 items-center gap-1"
                        onClick={(e) => e.stopPropagation()}
                      >
                        {headerExport}
                      </div>
                    </div>
                    <div
                      className="flex min-h-0 flex-1 flex-col overflow-hidden"
                      style={odorMapFloatBodyOpacityStyle()}
                    >
                      <OdorStationListPanel
                        sensors={sensors}
                        points={points}
                        selectedSensorKey={selectedRow?.id ?? null}
                        onSelectStation={handleSelectStation}
                        onClose={onClose}
                        hideClose
                        hideHeader
                        onHeaderRightChange={setHeaderExport}
                      />
                    </div>
                  </MapFloatResizableFrame>
                ) : (
                  <div
                    className={cn(
                      'pointer-events-auto w-[110px]',
                      MAP_LAYER_PANEL_SURFACE_CLASS,
                      ODOR_MAP_FLOAT_SURFACE_OPACITY_RESET_CLASS
                    )}
                  >
                    <div
                      role="button"
                      tabIndex={0}
                      className="standard-map-float-header h-10 shrink-0 cursor-pointer gap-1 !py-0 border-b border-slate-200 dark:border-white/10"
                      title="관제 지점 — 클릭으로 펼치기"
                      aria-label="관제 지점 펼치기"
                      aria-expanded={false}
                      onClick={onTitleBarToggle}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault()
                          togglePanelBody()
                        }
                      }}
                    >
                      <div className="flex min-w-0 flex-1 items-center gap-1">
                        {collapseIcon}
                        <span className="standard-map-float-header-title truncate text-[13px] leading-none">
                          관제 지점
                        </span>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            </div>,
            document.body
          )
        : null}
      {detailSheet}
      <OdorControlMapPointsLayer
        sensors={sensors}
        showPoints
        alertOnly={false}
        focusKey={focusKey}
        onPointSelect={handlePointSelect}
        panOnFocus={false}
      />
      {selectedPoint && !detailAlert ? (
        <OdorControlMapPointPopup
          map={mapContext?.mapInstanceRef?.current ?? null}
          point={selectedPoint}
          onClose={clearSelection}
          onOpenDetail={selectedRow ? handleOpenDetail : undefined}
        />
      ) : null}
    </>
  )
}
