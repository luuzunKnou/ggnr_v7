'use client'

import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { AlertTriangle, Fan, PanelBottomOpen, X } from 'lucide-react'
import type { Map as OLMap } from 'ol'
import { fromLonLat } from 'ol/proj'
import { cn } from '@/lib/utils'
import { mockPpmFromGrade } from '@/app/(pages)/(index)/odorPhV2/odorPhDashboardMock'
import {
  OdorCommStatusIcon,
  odorCommStatusHex,
} from '@/app/(pages)/(index)/odorPhV2/OdorControlStatusOverview'
import {
  ODOR_LIVE_ACTION_HEX,
  ODOR_LIVE_GRADE_HEX,
  ODOR_LIVE_SEVERITY_HEX,
  odorLiveSeverityFromGrade,
  odorLiveSeverityLabel,
} from '@/app/(pages)/(index)/odorPhV2/odorLiveStatusColors'
import type { OdorControlMapPointInfo } from './odorControlMapPointTypes'

const PANEL_W = 248
const PANEL_H_EST = 220
const EDGE = 8
/** 지점 마커 위쪽 여백 — 클수록 팝업이 위로 */
const ABOVE = 25

type Props = {
  map: OLMap | null | undefined
  point: OdorControlMapPointInfo
  onClose: () => void
  /** 있으면 «자세히 보기» — 하단 상세 시트 */
  onOpenDetail?: () => void
}

function placeAbove(
  x: number,
  y: number,
  w: number,
  h: number
): { top: number; left: number } {
  const vw = window.innerWidth
  const vh = window.innerHeight
  let left = x - w / 2
  let top = y - h - ABOVE
  left = Math.min(Math.max(EDGE, left), Math.max(EDGE, vw - w - EDGE))
  top = Math.min(Math.max(EDGE, top), Math.max(EDGE, vh - h - EDGE))
  return { top, left }
}

/** 관제 지점 — 측정지점 클릭 시 간략 정보 */
export function OdorControlMapPointPopup({
  map,
  point,
  onClose,
  onOpenDetail,
}: Props) {
  const rootRef = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null)
  /** 좌표 확정 후에만 fade — 아니면 (0,0)에서 날아오는 것처럼 보임 */
  const [reveal, setReveal] = useState(false)
  /** fade 중 지도 postrender로 위치가 흔들리지 않게 */
  const freezePosRef = useRef(false)

  const updatePos = () => {
    if (!map || freezePosRef.current) return
    const coord = fromLonLat([point.lon, point.lat])
    const pixel = map.getPixelFromCoordinate(coord)
    const el = map.getTargetElement()
    if (!pixel || !el) return
    const rect = el.getBoundingClientRect()
    const h = rootRef.current?.offsetHeight || PANEL_H_EST
    const w = rootRef.current?.offsetWidth || PANEL_W
    setPos(
      placeAbove(rect.left + pixel[0]!, rect.top + pixel[1]!, w, h)
    )
  }

  useLayoutEffect(() => {
    freezePosRef.current = false
    setReveal(false)
    setPos(null)
    updatePos()
    // 실제 높이로 한 번 더 맞춰 fade 중 점프 방지
    updatePos()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- point/map
  }, [map, point.lon, point.lat, point.sensorKey])

  useEffect(() => {
    if (!pos || reveal) return
    const id = requestAnimationFrame(() => {
      freezePosRef.current = true
      setReveal(true)
    })
    return () => cancelAnimationFrame(id)
  }, [pos, reveal])

  useEffect(() => {
    if (!reveal) return
    const t = window.setTimeout(() => {
      freezePosRef.current = false
    }, 180)
    return () => window.clearTimeout(t)
  }, [reveal])

  useEffect(() => {
    if (!map) return
    const onMove = () => updatePos()
    map.on('postrender', onMove)
    window.addEventListener('resize', onMove)
    return () => {
      map.un('postrender', onMove)
      window.removeEventListener('resize', onMove)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, point.lon, point.lat])

  const grade = point.grade
  const severity = odorLiveSeverityFromGrade(grade)
  const sevLabel = odorLiveSeverityLabel(grade)
  /** 주의(3) 원 채우기만 어둡게 — 흰 숫자 대비 */
  const gradeBadgeFill =
    grade === 3 ? '#ca8a04' : (ODOR_LIVE_GRADE_HEX[grade] ?? '#22c55e')
  const ppm =
    point.ppm != null && Number.isFinite(point.ppm)
      ? point.ppm
      : mockPpmFromGrade(grade, Number(point.sensorKey) || 0)
  const running = point.abatementRunning
  const online = point.online
  const comm = point.comm
  /** 통합 현황과 동일 — 주의·경보인데 저감 미가동(통신 가능) */
  const abatementGap = online && severity !== 'ok' && !running
  const abatementHex = running ? '#22c55e' : ODOR_LIVE_SEVERITY_HEX.warn
  const commHex = odorCommStatusHex(comm)

  if (typeof document === 'undefined') return null

  return createPortal(
    <div
      key={point.sensorKey}
      ref={rootRef}
      role="dialog"
      aria-label="측정지점 정보"
      title="측정지점 정보"
      className={cn(
        'pointer-events-auto fixed z-[60]',
        (!pos || !reveal) && 'invisible opacity-0',
        reveal &&
          'animate-in fade-in-0 duration-150 ease-out fill-mode-both'
      )}
      style={{
        top: pos?.top ?? 0,
        left: pos?.left ?? 0,
        width: PANEL_W,
        maxWidth: 'min(248px, calc(100vw - 1rem))',
      }}
    >
      <div className="standard-map-float-surface flex flex-col overflow-hidden opacity-100">
      <div className="standard-map-float-header cursor-default gap-1.5 !py-1.5 !text-[12px] hover:bg-slate-100 dark:hover:bg-white/10">
        <span
          className="standard-map-float-header-title min-w-0 flex-1 truncate"
          title={point.label}
        >
          {point.label}
        </span>
        <button
          type="button"
          title="닫기"
          aria-label="닫기"
          onClick={onClose}
          className="standard-map-float-header-close cursor-pointer"
        >
          <X className="h-3.5 w-3.5" aria-hidden />
        </button>
      </div>
      <div className="flex flex-col gap-1.5 px-2.5 py-2 text-[12px] text-slate-700 dark:text-white/85">
        <div className="flex items-center gap-1.5">
          <span
            className="inline-grid h-[18px] w-[18px] shrink-0 place-items-center rounded-full text-[12px] font-normal leading-none tabular-nums text-white"
            style={{ backgroundColor: gradeBadgeFill }}
          >
            <span className="-translate-x-[0.5px]">{grade}</span>
          </span>
          <span
            className="text-[12px] font-normal"
            style={{ color: ODOR_LIVE_GRADE_HEX[grade] ?? undefined }}
          >
            {sevLabel}
          </span>
          <span
            className="ml-auto tabular-nums font-medium"
            title="H2S 농도"
            style={{ color: ODOR_LIVE_GRADE_HEX[grade] ?? undefined }}
          >
            {ppm} ppm
          </span>
        </div>
        <div className="grid grid-cols-[4.5rem_1fr] items-center gap-x-1 gap-y-1 text-[12px] leading-none">
          <span className="text-muted-foreground">설비 ID</span>
          <span className="truncate font-normal leading-snug" title={point.facilityId}>
            {point.facilityId || '—'}
          </span>
          <span className="text-muted-foreground">시각</span>
          <span className="truncate tabular-nums leading-snug" title="상태 측정 시각">
            {point.measuredAtLabel || '—'}
          </span>
          <span className="text-muted-foreground">운행상태</span>
          {!online ? (
            <span
              className="inline-flex h-[18px] min-w-0 items-center gap-1 font-normal"
              style={{ color: ODOR_LIVE_SEVERITY_HEX.bad }}
              title="통신 두절로 저감 제어 불가"
            >
              <AlertTriangle className="h-3 w-3 shrink-0" strokeWidth={2.2} aria-hidden />
              <span className="truncate leading-none">제어 불가</span>
            </span>
          ) : abatementGap ? (
            <span
              className="inline-flex h-[18px] min-w-0 items-center gap-1 font-normal"
              style={{ color: ODOR_LIVE_ACTION_HEX }}
              title="주의·경보인데 저감 대기 — 가동 필요"
            >
              <AlertTriangle className="h-3 w-3 shrink-0" strokeWidth={2.2} aria-hidden />
              <span className="truncate leading-none">가동 필요</span>
            </span>
          ) : (
            <span
              className="inline-flex h-[18px] min-w-0 items-center gap-1 font-normal"
              style={{ color: abatementHex }}
              title={running ? '가동중' : '대기'}
            >
              <Fan
                className={cn('h-3 w-3 shrink-0', running && 'animate-spin')}
                style={running ? { animationDuration: '2.4s' } : undefined}
                strokeWidth={2.2}
                aria-hidden
              />
              <span className="truncate leading-none">{running ? '가동중' : '대기'}</span>
            </span>
          )}
          <span className="text-muted-foreground">통신상태</span>
          <span
            className="inline-flex h-[18px] min-w-0 items-center gap-1 font-normal"
            style={{ color: commHex }}
            title={`통신 ${comm}`}
          >
            <OdorCommStatusIcon comm={comm} className="h-3 w-3 shrink-0" />
            <span className="truncate leading-none">{comm}</span>
          </span>
        </div>
        {onOpenDetail ? (
          <button
            type="button"
            title="자세히 보기"
            onClick={onOpenDetail}
            /* 경보 목록 지도 팝업 «확인» 버튼과 같은 primary 테두리 스타일 */
            className="mt-1 flex h-8 w-full cursor-pointer items-center justify-center gap-1 rounded-md border border-primary bg-transparent text-[12px] font-normal text-primary transition-colors hover:bg-primary/10"
          >
            <PanelBottomOpen className="h-3.5 w-3.5" aria-hidden />
            자세히 보기
          </button>
        ) : null}
      </div>
      </div>
    </div>,
    document.body
  )
}
