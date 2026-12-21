'use client'

import { useEffect, useState } from 'react'
import { X } from 'lucide-react'
import { MapSideListPanel } from '../../_mapComponents/MapSideListPanel'
import type { WorksRegisterStageId } from '../worksRegister/worksRegisterMock'
import { getCivilBoardTitle, type CivilBoardSerEng } from './civilBoardBinding'
import { CivilDashboardPanel } from './CivilDashboardPanel'
import { CivilManualPanel } from './CivilManualPanel'
import { CivilModulePanel } from './CivilModulePanel'

const CIVIL_BOARD_DEFAULT_WIDTH = 720
const CIVIL_BOARD_MIN_WIDTH = 560
const CIVIL_BOARD_MAX_WIDTH = 960

type Props = {
  serEng: CivilBoardSerEng
  leftOffsetPx: number
  onTotalWidthChange: (width: number) => void
  onClose: () => void
  onOpenProject: (id: string, stage: WorksRegisterStageId) => void
}

export function CivilBoardShell({ serEng, leftOffsetPx, onTotalWidthChange, onClose, onOpenProject }: Props) {
  const [width, setWidth] = useState(CIVIL_BOARD_DEFAULT_WIDTH)

  useEffect(() => {
    onTotalWidthChange(width)
  }, [width, onTotalWidthChange])

  useEffect(() => {
    return () => onTotalWidthChange(0)
  }, [onTotalWidthChange])

  return (
    <div className="pointer-events-auto shrink-0">
      <MapSideListPanel
        width={width}
        minWidth={CIVIL_BOARD_MIN_WIDTH}
        maxWidth={CIVIL_BOARD_MAX_WIDTH}
        leftOffsetPx={leftOffsetPx}
        onWidthChange={setWidth}
        contentClassName="overflow-hidden"
      >
        <div className="flex h-full min-h-0 flex-col bg-white">
          <div className="flex shrink-0 items-center justify-between border-b border-slate-200 px-3 py-1.5">
            <span className="text-sm font-semibold text-slate-800">{getCivilBoardTitle(serEng)}</span>
            <button
              type="button"
              onClick={onClose}
              className="shrink-0 rounded p-1 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-600"
              title="닫기"
              aria-label="닫기"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          {serEng === 'civilDashboard' ? (
            <CivilDashboardPanel onOpenProject={onOpenProject} />
          ) : serEng === 'civilManual' ? (
            <CivilManualPanel />
          ) : (
            <CivilModulePanel serEng={serEng} />
          )}
        </div>
      </MapSideListPanel>
    </div>
  )
}
