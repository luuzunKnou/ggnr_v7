'use client'

import { useCallback, useEffect, useState } from 'react'
import { MapSideListPanel } from '../../_mapComponents/MapSideListPanel'
import { useWorksRegisterDrawSession } from '../worksRegister/useWorksRegisterDrawSession'
import { ConstructionHistoryDrawHost } from './ConstructionHistoryDrawHost'
import { ConstructionHistoryPanel } from './ConstructionHistoryPanel'
import {
  type ConstructionHistoryZone,
} from './constructionHistoryMock'
import { useConstructionHistoryZoneLayer } from './useConstructionHistoryZoneLayer'

export const CONSTRUCTION_HISTORY_DEFAULT_WIDTH = 760
export const CONSTRUCTION_HISTORY_MIN_WIDTH = 640
export const CONSTRUCTION_HISTORY_MAX_WIDTH = 980

type Props = {
  leftOffsetPx: number
  onTotalWidthChange: (width: number) => void
  onClose: () => void
}

export function ConstructionHistoryShell({ leftOffsetPx, onTotalWidthChange, onClose }: Props) {
  const [width, setWidth] = useState(CONSTRUCTION_HISTORY_DEFAULT_WIDTH)
  const [zone, setZone] = useState<ConstructionHistoryZone | null>(null)

  const applyZone = useCallback((next: ConstructionHistoryZone) => {
    setZone(next)
  }, [])

  const draw = useWorksRegisterDrawSession({
    onConfirmArea: (area) => {
      applyZone({
        method: 'draw',
        label: area.summaryLabel,
        wkt: area.wkt,
        areaSqm: area.areaSqm,
      })
    },
  })

  useConstructionHistoryZoneLayer(zone)

  useEffect(() => {
    onTotalWidthChange(width)
  }, [width, onTotalWidthChange])

  useEffect(() => {
    return () => onTotalWidthChange(0)
  }, [onTotalWidthChange])

  const handleClearZone = () => {
    setZone(null)
    draw.clearDrawSession()
    draw.closeToolPicker()
  }

  const handleAdminZone = (adminKey: string) => {
    draw.clearDrawSession()
    draw.closeToolPicker()
    applyZone({
      method: 'admin',
      adminKey,
      label: `${adminKey} 일원`,
      wkt: '',
      areaSqm: 0,
    })
  }

  return (
    <>
      <div className="pointer-events-auto shrink-0">
        <MapSideListPanel
          width={width}
          minWidth={CONSTRUCTION_HISTORY_MIN_WIDTH}
          maxWidth={CONSTRUCTION_HISTORY_MAX_WIDTH}
          leftOffsetPx={leftOffsetPx}
          onWidthChange={setWidth}
          contentClassName="overflow-hidden"
        >
          <ConstructionHistoryPanel
            zone={zone}
            drawingActive={draw.toolPickerOpen || draw.drawTool != null}
            onClose={onClose}
            onStartZoneDraw={() => {
              draw.openToolPicker()
            }}
            onSetAdminZone={handleAdminZone}
            onClearZone={handleClearZone}
          />
        </MapSideListPanel>
      </div>

      <ConstructionHistoryDrawHost
        toolPickerOpen={draw.toolPickerOpen}
        drawTool={draw.drawTool}
        drawPhase={draw.drawPhase}
        drawToolbarAnchor={draw.drawToolbarAnchor}
        onCloseToolPicker={draw.closeToolPicker}
        onStartDraw={draw.startDraw}
        onConfirmDraw={draw.confirmDraw}
        onRedrawShape={draw.redrawShape}
        onCancelDraw={draw.cancelDraw}
      />
    </>
  )
}
