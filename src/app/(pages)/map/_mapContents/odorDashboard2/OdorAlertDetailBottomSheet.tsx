'use client'

import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { ChevronDown, X } from 'lucide-react'
import { OdorAlertDetailPanel } from './panels/OdorAlertDetailPanel'
import type { OdorAlertItem } from '@/app/(pages)/(index)/odorPh/odorPhDashboardMock'
import { cn } from '@/lib/utils'
import { MAP_LAYER_PANEL_SURFACE_CLASS } from '../../_mapComponents/mapControlPanel/mapLayerPanelLayout'
import {
  ODOR_MAP_FLOAT_SURFACE_OPACITY_RESET_CLASS,
  odorMapFloatBodyOpacityStyle,
  odorMapFloatHeaderOpacityStyle,
} from '../odorMapFloatOpacity'
import {
  ODOR_DASHBOARD2_FLOAT_ALERT_WIDTH,
  ODOR_DASHBOARD2_FLOAT_RIGHT_INSET,
} from './odorDashboard2Config'
import type { OdorStationRow } from './odorDashboard2StationRows'

type Props = {
  alert: OdorAlertItem | null
  /** 상세 모달 left (지점목록 오른쪽) */
  leftPx: number
  /** 우측 inset — 미지정 시 대시보드 경보 패널 기준 */
  rightPx?: number
  /** 주의 경보 목록과 동일 bottom */
  bottomPx?: number
  /** 주의 경보 목록 패널 높이(px) — 있으면 상세 모달 높이로 사용 */
  matchHeightPx?: number | null
  stations?: OdorStationRow[]
  onClose: () => void
  /** 통신 계통도 화면 이동 — 통신 상태 메뉴 연동 후 연결 */
  onOpenCommDiagram?: () => void
}

const EXIT_MS = 280
const DEFAULT_BOTTOM = 12
/** 우측 경보 패널과 간격 */
const RIGHT_GAP = 8

/**
 * 플로팅 대시보드 — 경보·지점 행 클릭 시 플로팅 모달 (아래→위 슬라이드).
 * left~right: 좌측 지점목록과 우측 주의경보 사이 폭.
 * 이미 열린 상태에서 다른 행 선택 시 애니메이션 없이 내용만 교체.
 */
export function OdorAlertDetailBottomSheet({
  alert,
  leftPx,
  rightPx: rightPxProp,
  bottomPx = DEFAULT_BOTTOM,
  matchHeightPx = null,
  stations = [],
  onClose,
  onOpenCommDiagram,
}: Props) {
  const [mountedAlert, setMountedAlert] = useState<OdorAlertItem | null>(null)
  const [entered, setEntered] = useState(false)
  const [bodyOpen, setBodyOpen] = useState(true)
  const wasOpenRef = useRef(false)

  useEffect(() => {
    if (alert) {
      const alreadyOpen = wasOpenRef.current
      wasOpenRef.current = true
      setMountedAlert(alert)
      setBodyOpen(true)
      if (alreadyOpen) {
        setEntered(true)
        return
      }
      setEntered(false)
      const id = requestAnimationFrame(() => {
        requestAnimationFrame(() => setEntered(true))
      })
      return () => cancelAnimationFrame(id)
    }
    wasOpenRef.current = false
    setEntered(false)
    const t = window.setTimeout(() => setMountedAlert(null), EXIT_MS)
    return () => window.clearTimeout(t)
  }, [alert])

  if (typeof document === 'undefined' || !mountedAlert) return null

  /** 괄호: 설비 ID 우선(목록과 동일), 없으면 영문명 */
  const codeInParens =
    (mountedAlert.facilityId ?? '').trim() || mountedAlert.sensorNm
  const title = `${mountedAlert.sensorKorNm}(${codeInParens})`
  const rightPx =
    rightPxProp ??
    ODOR_DASHBOARD2_FLOAT_RIGHT_INSET + ODOR_DASHBOARD2_FLOAT_ALERT_WIDTH + RIGHT_GAP
  const toggleBody = () => setBodyOpen((v) => !v)

  const openHeightStyle =
    bodyOpen && matchHeightPx != null && matchHeightPx > 0
      ? { height: matchHeightPx }
      : undefined

  return createPortal(
    <div
      className={cn(
        'pointer-events-auto fixed flex flex-col overflow-hidden',
        MAP_LAYER_PANEL_SURFACE_CLASS,
        ODOR_MAP_FLOAT_SURFACE_OPACITY_RESET_CLASS,
        /* 우측 메뉴(z-40)보다 아래 */
        'z-30',
        'transition-[transform,opacity] duration-300 ease-out',
        entered ? 'translate-y-0' : 'translate-y-full',
        bodyOpen
          ? matchHeightPx != null && matchHeightPx > 0
            ? null
            : 'h-[48vh]'
          : 'h-auto'
      )}
      style={{
        left: leftPx,
        bottom: bottomPx,
        ...(bodyOpen
          ? { right: rightPx, ...openHeightStyle }
          : { width: 'max-content', maxWidth: 'min(90vw, 22rem)' }),
      }}
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div
        role="button"
        tabIndex={0}
        className="standard-map-float-header h-9 shrink-0 cursor-pointer gap-1 !py-0 border-b border-slate-200 dark:border-white/10"
        style={bodyOpen ? odorMapFloatHeaderOpacityStyle() : undefined}
        title={bodyOpen ? '더블클릭으로 접기' : '클릭으로 펼치기'}
        aria-label={
          bodyOpen ? `${title} 접기 (더블클릭)` : `${title} 펼치기`
        }
        aria-expanded={bodyOpen}
        onClick={(e) => {
          if (bodyOpen) return
          if ((e.target as HTMLElement).closest('[data-no-panel-toggle]')) return
          toggleBody()
        }}
        onDoubleClick={(e) => {
          if (!bodyOpen) return
          if ((e.target as HTMLElement).closest('[data-no-panel-toggle]')) return
          toggleBody()
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault()
            toggleBody()
          }
        }}
      >
        <div className="flex min-w-0 flex-1 items-center gap-1">
          <span
            /* 클릭 범위 확장 — 음수 margin으로 배치는 그대로, 위·아래·왼쪽 8px · 오른쪽 4px(제목 간격) */
            className="-my-2 -ml-2 -mr-1 box-content inline-flex h-3.5 w-3.5 shrink-0 cursor-pointer items-center justify-center py-2 pl-2 pr-1"
            aria-hidden
            onClick={(e) => {
              /* 펼친 상태에서는 화살표 원클릭으로 접기 (접힌 상태는 헤더 클릭이 처리) */
              if (!bodyOpen) return
              e.stopPropagation()
              toggleBody()
            }}
          >
            <ChevronDown
              className={cn(
                'h-3.5 w-3.5 shrink-0 text-slate-500 transition-transform dark:text-white/70',
                !bodyOpen && 'rotate-180'
              )}
            />
          </span>
          <span
            className={cn(
              'standard-map-float-header-title leading-none',
              !bodyOpen && 'max-w-[14rem] truncate'
            )}
            title={title}
          >
            {title}
          </span>
        </div>
        <button
          type="button"
          data-no-panel-toggle
          className="standard-map-float-header-close inline-flex h-7 w-7 items-center justify-center"
          title="닫기"
          aria-label="닫기"
          onClick={(e) => {
            e.stopPropagation()
            onClose()
          }}
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div
        className={cn(
          'flex min-h-0 flex-col overflow-hidden transition-opacity duration-300 ease-out',
          bodyOpen
            ? 'min-h-0 flex-1'
            : 'pointer-events-none h-0 opacity-0'
        )}
        style={bodyOpen ? odorMapFloatBodyOpacityStyle() : undefined}
      >
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden p-[4px] text-[12px]">
          <OdorAlertDetailPanel
            key={mountedAlert.id}
            alert={mountedAlert}
            layout="flex"
            stations={stations}
            onOpenCommDiagram={onOpenCommDiagram}
          />
        </div>
      </div>
    </div>,
    document.body
  )
}
