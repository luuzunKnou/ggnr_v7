'use client'

import { useEffect, useState } from 'react'
import { X } from 'lucide-react'
import { MapSideListPanel } from '../../_mapComponents/MapSideListPanel'
import { WtlAiAgentShell } from './aiAgent/WtlAiAgentShell'
import { SwlAiAgentShell } from '../swlAdmin/aiAgent/SwlAiAgentShell'
import { SwlAdminWorkspace } from '../swlAdmin/SwlAdminWorkspace'
import { SwlAdminTabShell } from '../swlAdmin/SwlAdminTabShell'
import { SwlSpatialAnalysisShell } from '../swlAdmin/spatialAnalysis/SwlSpatialAnalysisShell'
import { SWL_MOCK_SER_ENGS } from '../swlAdmin/swlAdminMenu'
import { WtlConstructionLedgerShell } from './constructionLedger/WtlConstructionLedgerShell'
import { WtlEquipmentShell } from './equipment/WtlEquipmentShell'
import { WtlFacilityShell } from './facility/WtlFacilityShell'
import { WtlMeterLocationShell } from './meterLocation/WtlMeterLocationShell'
import { WtlNetworkMapShell } from './networkMap/WtlNetworkMapShell'
import { WtlSpatialAnalysisShell } from './spatialAnalysis/WtlSpatialAnalysisShell'
import {
  getWtlAdminEmptyBinding,
  type WtlAdminEmptySerEng,
} from './wtlAdminBinding'

export const WTL_ADMIN_EMPTY_DEFAULT_WIDTH = 420
export const WTL_ADMIN_EMPTY_MIN_WIDTH = 320
export const WTL_ADMIN_EMPTY_MAX_WIDTH = 720

type Props = {
  serEng: WtlAdminEmptySerEng
  leftOffsetPx: number
  onTotalWidthChange: (width: number) => void
  onClose: () => void
}

export function WtlAdminEmptyShell(props: Props) {
  const base = {
    leftOffsetPx: props.leftOffsetPx,
    onTotalWidthChange: props.onTotalWidthChange,
    onClose: props.onClose,
  }
  if (props.serEng === 'swlAiAgent') return <SwlAiAgentShell {...base} />
  // 하수 관망조회·시설관리·설비관리·공사대장 = 상수 화면 그대로 (하수 레이어·목업 자료)
  if (props.serEng === 'swlNetworkMap') return <WtlNetworkMapShell {...base} domain="swl" />
  if (props.serEng === 'swlSpatialAnalysis') return <SwlSpatialAnalysisShell {...base} />
  if (props.serEng === 'swlFacility') {
    return <SwlAdminTabShell {...base} tabKey="swlFacility" title="시설관리" noun="시설" />
  }
  if (props.serEng === 'swlEquipment') {
    return <SwlAdminTabShell {...base} tabKey="swlEquipment" title="설비관리" noun="설비" />
  }
  if (props.serEng === 'swlManhole') {
    return <SwlAdminTabShell {...base} tabKey="swlManhole" title="하수맨홀" noun="맨홀" />
  }
  // 배수설비(상수 급수공사 자리)·원인자부담금 = 단계별 목업 화면
  if ((SWL_MOCK_SER_ENGS as string[]).includes(props.serEng)) {
    return <SwlAdminWorkspace {...base} serEng={props.serEng} />
  }
  if (props.serEng === 'swlConstructionLedger') {
    return <WtlConstructionLedgerShell {...base} kind="swl" />
  }
  if (props.serEng === 'wtlAiAgent') {
    return (
      <WtlAiAgentShell
        leftOffsetPx={props.leftOffsetPx}
        onTotalWidthChange={props.onTotalWidthChange}
        onClose={props.onClose}
      />
    )
  }
  if (props.serEng === 'wtlMeterLocation') {
    return (
      <WtlMeterLocationShell
        leftOffsetPx={props.leftOffsetPx}
        onTotalWidthChange={props.onTotalWidthChange}
        onClose={props.onClose}
      />
    )
  }
  if (props.serEng === 'wtlNetworkMap') {
    return (
      <WtlNetworkMapShell
        leftOffsetPx={props.leftOffsetPx}
        onTotalWidthChange={props.onTotalWidthChange}
        onClose={props.onClose}
      />
    )
  }
  if (props.serEng === 'wtlFacility') {
    return (
      <WtlFacilityShell
        leftOffsetPx={props.leftOffsetPx}
        onTotalWidthChange={props.onTotalWidthChange}
        onClose={props.onClose}
      />
    )
  }
  if (props.serEng === 'wtlEquipment') {
    return (
      <WtlEquipmentShell
        leftOffsetPx={props.leftOffsetPx}
        onTotalWidthChange={props.onTotalWidthChange}
        onClose={props.onClose}
      />
    )
  }
  if (props.serEng === 'wtlSpatialAnalysis') {
    return (
      <WtlSpatialAnalysisShell
        leftOffsetPx={props.leftOffsetPx}
        onTotalWidthChange={props.onTotalWidthChange}
        onClose={props.onClose}
      />
    )
  }
  if (props.serEng === 'wtlConstructionLedger') {
    return (
      <WtlConstructionLedgerShell
        leftOffsetPx={props.leftOffsetPx}
        onTotalWidthChange={props.onTotalWidthChange}
        onClose={props.onClose}
      />
    )
  }
  return <WtlAdminEmptyBody {...props} />
}

function WtlAdminEmptyBody({
  serEng,
  leftOffsetPx,
  onTotalWidthChange,
  onClose,
}: Props) {
  const [width, setWidth] = useState(WTL_ADMIN_EMPTY_DEFAULT_WIDTH)
  const { title } = getWtlAdminEmptyBinding(serEng)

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
        minWidth={WTL_ADMIN_EMPTY_MIN_WIDTH}
        maxWidth={WTL_ADMIN_EMPTY_MAX_WIDTH}
        leftOffsetPx={leftOffsetPx}
        onWidthChange={setWidth}
      >
        <div className="flex h-full min-h-0 flex-col bg-white">
          <div className="flex shrink-0 items-center justify-between border-b border-slate-200 px-3 py-2.5">
            <h2 className="text-sm font-semibold text-slate-800">{title}</h2>
            <button
              type="button"
              className="rounded p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-800"
              aria-label="닫기"
              onClick={onClose}
            >
              <X className="h-4 w-4" aria-hidden />
            </button>
          </div>
          <div className="min-h-0 flex-1 bg-slate-50" />
        </div>
      </MapSideListPanel>
    </div>
  )
}
