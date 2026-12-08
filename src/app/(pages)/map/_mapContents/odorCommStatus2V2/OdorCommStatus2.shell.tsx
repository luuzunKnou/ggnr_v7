'use client'

import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { fromLonLat } from 'ol/proj'
import { MapFloatResizableFrame } from '../../_mapComponents/MapFloatResizableFrame'
import { MapSideListPanel } from '../../_mapComponents/MapSideListPanel'
import { scheduleAnimateMapToCenter3857 } from '../../_mapComponents/config/mapAutoNavigation'
import { useMapContext } from '../../_mapComponents/MapContext'
import { MAP_LAYER_PANEL_SURFACE_CLASS } from '../../_mapComponents/mapControlPanel/mapLayerPanelLayout'
import {
  ODOR_MAP_FLOAT_SURFACE_OPACITY_RESET_CLASS,
  odorMapFloatBodyOpacityStyle,
} from '../odorMapFloatOpacity'
import { OdorCommStatus2ExpandPanel } from './OdorCommStatus2ExpandPanel'
import { OdorCommStatus2PanelView } from './OdorCommStatus2Panel'
import { useOdorCommStatus2Model } from './useOdorCommStatus2Model'
import type { OdorCommNodeView } from './odorCommStatus2Types'
import { cn } from '@/lib/utils'
import {
  ODOR_COMM_STATUS2_DEFAULT_WIDTH,
  ODOR_COMM_STATUS2_EXPAND_DEFAULT_WIDTH,
  ODOR_COMM_STATUS2_EXPAND_MAX_WIDTH,
  ODOR_COMM_STATUS2_EXPAND_MIN_WIDTH,
  ODOR_COMM_STATUS2_FLOAT_EXPAND_WIDTH,
  ODOR_COMM_STATUS2_FLOAT_GAP,
  ODOR_COMM_STATUS2_FLOAT_LEFT_INSET,
  ODOR_COMM_STATUS2_FLOAT_MAX_WIDTH,
  ODOR_COMM_STATUS2_FLOAT_MIN_WIDTH,
  ODOR_COMM_STATUS2_FLOAT_WIDTH,
  ODOR_COMM_STATUS2_MAX_WIDTH,
  ODOR_COMM_STATUS2_MIN_WIDTH,
  ODOR_COMM_STATUS2_SER_ENG,
  ODOR_COMM_STATUS2_UI_MODE_OPTIONS,
  ODOR_COMM_STATUS2_UI_MODE_STORAGE_KEY,
  type OdorCommStatus2UiMode,
} from './odorCommStatus2Config'
import { useOdorCommStatus2MapLayer } from './useOdorCommStatus2MapLayer'

type Props = {
  leftOffsetPx: number
  onTotalWidthChange: (width: number) => void
  onClose: () => void
}

function readStoredUiMode(): OdorCommStatus2UiMode {
  if (typeof window === 'undefined') return 'floating'
  try {
    const raw = window.localStorage.getItem(ODOR_COMM_STATUS2_UI_MODE_STORAGE_KEY)
    if (raw === 'legacy' || raw === 'floating') return raw
  } catch {
    /* ignore */
  }
  return 'floating'
}

function UiModeSelect({
  id,
  value,
  onChange,
  className,
}: {
  id: string
  value: OdorCommStatus2UiMode
  onChange: (v: OdorCommStatus2UiMode) => void
  className?: string
}) {
  return (
    <>
      <label className="sr-only" htmlFor={id}>
        통신 상태2 UI
      </label>
      <select
        id={id}
        title="통신 상태2 UI"
        value={value}
        onChange={(e) => onChange(e.target.value as OdorCommStatus2UiMode)}
        className={cn(
          'h-7 max-w-[9.5rem] cursor-pointer rounded border px-1.5 text-[11px]',
          className
        )}
      >
        {ODOR_COMM_STATUS2_UI_MODE_OPTIONS.map((opt) => (
          <option key={opt.value} value={opt.value}>
            {opt.label}
          </option>
        ))}
      </select>
    </>
  )
}

export function OdorCommStatus2Shell({
  leftOffsetPx,
  onTotalWidthChange,
  onClose,
}: Props) {
  const mapContext = useMapContext()
  const model = useOdorCommStatus2Model()
  const [uiMode, setUiMode] = useState<OdorCommStatus2UiMode>('floating')
  /**
   * 주소로 직접 진입하면 서버가 HTML을 만든다. 플로팅 모드는 body 포털이라
   * 서버(렌더 없음)와 첫 클라이언트 렌더가 어긋나므로 마운트 이후에만 그린다.
   */
  const [mounted, setMounted] = useState(false)
  const [listWidth, setListWidth] = useState(ODOR_COMM_STATUS2_DEFAULT_WIDTH)
  const [expandWidth, setExpandWidth] = useState(ODOR_COMM_STATUS2_EXPAND_DEFAULT_WIDTH)
  const [floatWidth, setFloatWidth] = useState(ODOR_COMM_STATUS2_FLOAT_WIDTH)

  const isFloating = uiMode === 'floating'
  const legacyTotal = listWidth + (model.expandOpen ? expandWidth : 0)
  const highlightId = model.sensorDetail?.id ?? model.selectedId

  useOdorCommStatus2MapLayer({ enabled: true, highlightId, views: model.allViews })

  useEffect(() => {
    setMounted(true)
    setUiMode(readStoredUiMode())
  }, [])

  useEffect(() => {
    try {
      window.localStorage.setItem(ODOR_COMM_STATUS2_UI_MODE_STORAGE_KEY, uiMode)
    } catch {
      /* ignore */
    }
  }, [uiMode])

  useEffect(() => {
    onTotalWidthChange(isFloating ? 0 : legacyTotal)
  }, [isFloating, legacyTotal, onTotalWidthChange])

  useEffect(() => () => onTotalWidthChange(0), [onTotalWidthChange])

  /** 서비스 내 지도 이동만 — 대시보드 등 다른 창으로 전환하지 않음 */
  const handleGoToStation = (node: OdorCommNodeView) => {
    const map = mapContext?.mapInstanceRef?.current
    if (!map || node.lon == null || node.lat == null) return
    const center = fromLonLat([node.lon, node.lat]) as [number, number]
    const zoom = Math.max(map.getView().getZoom() ?? 14, 15)
    scheduleAnimateMapToCenter3857(map, center, zoom, {
      applyMapViewPadding: () => mapContext?.applyMapViewPaddingRef?.current?.(),
    })
  }

  const uiSelectClass = isFloating
    ? 'border-slate-200 bg-white text-slate-800 dark:border-white/20 dark:bg-black/40 dark:text-white/90'
    : 'border-border bg-background text-foreground'

  const headerExtra = (
    <UiModeSelect
      id={isFloating ? 'odor-system-status-ui-float' : 'odor-system-status-ui-legacy'}
      value={uiMode}
      onChange={setUiMode}
      className={uiSelectClass}
    />
  )

  if (!mounted) return null

  if (isFloating) {
    const floatLeft = leftOffsetPx + ODOR_COMM_STATUS2_FLOAT_LEFT_INSET
    return createPortal(
      <div
        className="pointer-events-none fixed inset-0 z-30"
        data-ser-eng={ODOR_COMM_STATUS2_SER_ENG}
      >
        <div
          className="pointer-events-none absolute flex items-stretch gap-2"
          style={{
            left: floatLeft,
            top: 60,
            maxHeight: 'calc(100vh - 70px)',
            height: 'calc(100vh - 70px)',
          }}
        >
          <MapFloatResizableFrame
            width={floatWidth}
            minWidth={ODOR_COMM_STATUS2_FLOAT_MIN_WIDTH}
            maxWidth={ODOR_COMM_STATUS2_FLOAT_MAX_WIDTH}
            onWidthChange={setFloatWidth}
            resizeEdge="right"
            className={cn(
              'pointer-events-auto h-full',
              MAP_LAYER_PANEL_SURFACE_CLASS,
              ODOR_MAP_FLOAT_SURFACE_OPACITY_RESET_CLASS
            )}
          >
            <OdorCommStatus2PanelView
              variant="map"
              model={model}
              onClose={onClose}
              onGoToStation={handleGoToStation}
              expandMode="none"
              headerExtra={headerExtra}
              className="h-full"
            />
          </MapFloatResizableFrame>
          {model.expandOpen && model.selected ? (
            <div
              className={cn(
                'pointer-events-auto flex min-h-0 flex-col overflow-hidden',
                MAP_LAYER_PANEL_SURFACE_CLASS,
                ODOR_MAP_FLOAT_SURFACE_OPACITY_RESET_CLASS
              )}
              style={{
                width: ODOR_COMM_STATUS2_FLOAT_EXPAND_WIDTH,
                marginLeft: ODOR_COMM_STATUS2_FLOAT_GAP - 8,
                ...odorMapFloatBodyOpacityStyle(),
              }}
            >
              <OdorCommStatus2ExpandPanel
                node={model.selected}
                sensorDetail={model.sensorDetail}
                agencySensors={model.agencySensors}
                selectedSensorId={model.sensorDetail?.id ?? null}
                onSelectSensor={(s) => {
                  const same = model.sensorDetail?.id === s.id
                  model.selectSensor(s.id)
                  if (!same) handleGoToStation(s)
                }}
                onBackToAgencyList={() => model.setSensorDetailId(null)}
                onGoToStation={handleGoToStation}
                onClose={model.closeExpand}
                className="h-full w-full"
              />
            </div>
          ) : null}
        </div>
      </div>,
      document.body
    )
  }

  return (
    <>
      <div className="pointer-events-auto shrink-0">
        <MapSideListPanel
          width={listWidth}
          minWidth={ODOR_COMM_STATUS2_MIN_WIDTH}
          maxWidth={ODOR_COMM_STATUS2_MAX_WIDTH}
          leftOffsetPx={leftOffsetPx}
          onWidthChange={setListWidth}
          contentClassName="overflow-hidden"
          serEng={ODOR_COMM_STATUS2_SER_ENG}
        >
          <OdorCommStatus2PanelView
            variant="map"
            model={model}
            onClose={onClose}
            onGoToStation={handleGoToStation}
            expandMode="none"
            headerExtra={headerExtra}
          />
        </MapSideListPanel>
      </div>
      {model.expandOpen && model.selected ? (
        <div className="pointer-events-auto shrink-0">
          <MapSideListPanel
            width={expandWidth}
            minWidth={ODOR_COMM_STATUS2_EXPAND_MIN_WIDTH}
            maxWidth={ODOR_COMM_STATUS2_EXPAND_MAX_WIDTH}
            leftOffsetPx={leftOffsetPx + listWidth}
            onWidthChange={setExpandWidth}
            contentClassName="overflow-hidden"
            serEng={ODOR_COMM_STATUS2_SER_ENG}
          >
            <OdorCommStatus2ExpandPanel
              node={model.selected}
              sensorDetail={model.sensorDetail}
              agencySensors={model.agencySensors}
              selectedSensorId={model.sensorDetail?.id ?? null}
              onSelectSensor={(s) => {
                const same = model.sensorDetail?.id === s.id
                model.selectSensor(s.id)
                if (!same) handleGoToStation(s)
              }}
              onBackToAgencyList={() => model.setSensorDetailId(null)}
              onGoToStation={handleGoToStation}
              onClose={model.closeExpand}
              className="h-full w-full"
            />
          </MapSideListPanel>
        </div>
      ) : null}
    </>
  )
}
