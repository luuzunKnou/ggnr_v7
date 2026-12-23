'use client'

import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { CheckCircle2, ExternalLink, X } from 'lucide-react'
import {
  OdorCommStatusIcon,
  odorCommStatusHex,
} from '@/app/(pages)/(index)/odorPhV2/OdorControlStatusOverview'
import type { Map as OLMap } from 'ol'
import { fromLonLat } from 'ol/proj'
import { cn } from '@/lib/utils'
import { formatAlertTime } from '@/app/(pages)/(index)/odorPhV2/odorPhDashboardMock'
import {
  ODOR_LIVE_GRADE_HEX,
  odorLiveSeverityColorStyle,
  odorLiveSeverityFromGrade,
  odorLiveSeverityLabel,
} from '@/app/(pages)/(index)/odorPhV2/odorLiveStatusColors'
import { ODOR_ALERT_KIND_LABEL } from './odorAlertConfig'
import { OdorAlertAckDialog } from './OdorAlertAckDialog'
import type { OdorAlertAckInput, OdorAlertWorkRow } from './OdorAlertWorkPanel'

const PANEL_W = 268
const PANEL_H_EST = 280
const EDGE = 8
const ABOVE = 25

type Props = {
  map: OLMap | null | undefined
  /** 지도 좌표·표시명 */
  lon: number
  lat: number
  label: string
  facilityId: string
  alert: OdorAlertWorkRow
  onClose: () => void
  onAck: (id: string, payload: OdorAlertAckInput) => void
  /** 지정하면 제목 줄에 «지점 상세» 버튼 표시 */
  onOpenStationDetail?: () => void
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

function formatCellTime(iso?: string): string {
  if (!iso) return '—'
  return formatAlertTime(iso)
}

/** 경보 목록 — 지점 선택 시 경보 확인용 간략 정보 */
export function OdorAlertMapPopup({
  map,
  lon,
  lat,
  label,
  facilityId,
  alert,
  onClose,
  onAck,
  onOpenStationDetail,
}: Props) {
  const rootRef = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null)
  const [reveal, setReveal] = useState(false)
  const [ackOpen, setAckOpen] = useState(false)
  const freezePosRef = useRef(false)
  /** 지도 이동(드래그·줌) 중 — 팝업 숨김 */
  const [moving, setMoving] = useState(false)

  const grade = alert.grade
  const severity = odorLiveSeverityFromGrade(grade)
  const sevLabel = odorLiveSeverityLabel(grade)
  const gradeBadgeFill =
    grade === 3 ? '#ca8a04' : (ODOR_LIVE_GRADE_HEX[grade] ?? '#22c55e')
  const kindLabel = ODOR_ALERT_KIND_LABEL[alert.kind]
  const title = facilityId ? `${label} · ${facilityId}` : label

  const updatePos = () => {
    if (!map || freezePosRef.current) return
    /** 배경지도에 따라 View 좌표계가 바뀌므로(카카오 5181 등) 현재 View 좌표계로 변환 */
    const coord = fromLonLat([lon, lat], map.getView().getProjection())
    const pixel = map.getPixelFromCoordinate(coord)
    const el = map.getTargetElement()
    if (!pixel || !el) return
    const rect = el.getBoundingClientRect()
    const h = rootRef.current?.offsetHeight || PANEL_H_EST
    const w = rootRef.current?.offsetWidth || PANEL_W
    setPos(placeAbove(rect.left + pixel[0]!, rect.top + pixel[1]!, w, h))
  }

  useLayoutEffect(() => {
    freezePosRef.current = false
    setReveal(false)
    setPos(null)
    updatePos()
    updatePos()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- lon/lat/map
  }, [map, lon, lat, alert.id])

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
    /**
     * 지도를 끌거나 확대·축소하는 동안에는 팝업을 숨기고(따라 움직이지 않음),
     * 이동이 끝나면 새 위치에 다시 띄운다.
     */
    const onResize = () => updatePos()
    const onMoveStart = () => {
      setMoving(true)
    }
    const onMoveEnd = () => {
      freezePosRef.current = false
      updatePos()
      setMoving(false)
    }
    map.on('movestart', onMoveStart)
    map.on('moveend', onMoveEnd)
    map.on('change:size', onResize)
    window.addEventListener('resize', onResize)
    return () => {
      map.un('movestart', onMoveStart)
      map.un('moveend', onMoveEnd)
      map.un('change:size', onResize)
      window.removeEventListener('resize', onResize)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, lon, lat])

  if (typeof document === 'undefined') return null

  return createPortal(
    <>
    <div
      key={alert.id}
      ref={rootRef}
      role="dialog"
      aria-label="경보 정보"
      title="경보 정보"
      className={cn(
        'pointer-events-auto fixed z-[60]',
        (!pos || !reveal || moving) && 'invisible opacity-0',
        reveal && !moving && 'animate-in fade-in-0 duration-150 ease-out fill-mode-both'
      )}
      style={{
        top: pos?.top ?? 0,
        left: pos?.left ?? 0,
        width: PANEL_W,
        maxWidth: 'min(268px, calc(100vw - 1rem))',
      }}
    >
      <div className="standard-map-float-surface flex flex-col overflow-hidden opacity-100">
        <div className="standard-map-float-header cursor-default gap-1.5 !py-1.5 !text-[12px] hover:bg-slate-100 dark:hover:bg-white/10">
          <span
            className="standard-map-float-header-title min-w-0 flex-1 truncate"
            title={title}
          >
            {title}
          </span>
          {onOpenStationDetail ? (
            <button
              type="button"
              title="지점 상세 보기"
              aria-label="지점 상세 보기"
              onClick={onOpenStationDetail}
              className="standard-map-float-header-close cursor-pointer"
            >
              <ExternalLink className="h-3.5 w-3.5" aria-hidden />
            </button>
          ) : null}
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
          <div className="flex flex-wrap items-center gap-1.5">
            {alert.kind === 'odor' ? (
              <>
                <span
                  className="inline-grid h-[18px] w-[18px] shrink-0 place-items-center rounded-full text-[12px] font-normal leading-none tabular-nums text-white"
                  style={{ backgroundColor: gradeBadgeFill }}
                >
                  <span className="-translate-x-[0.5px]">{grade}</span>
                </span>
                <span
                  className="text-[12px] font-normal"
                  style={odorLiveSeverityColorStyle(severity)}
                >
                  {sevLabel}
                </span>
                <span
                  className="tabular-nums font-normal"
                  title="H2S 농도"
                  style={{ color: ODOR_LIVE_GRADE_HEX[grade] ?? undefined }}
                >
                  {alert.ppm.toFixed(1)} ppm
                </span>
              </>
            ) : (
              /* 통신 상태·실시간 통합현황과 같은 공통 통신 아이콘(두절) — 악취 등급 배지와 같은 18px 자리 */
              <span
                className="inline-grid h-[18px] w-[18px] shrink-0 place-items-center"
                style={{ color: odorCommStatusHex('두절') }}
                title="통신장애"
                aria-label="통신장애"
                role="img"
              >
                <OdorCommStatusIcon comm="두절" className="h-4 w-4" />
              </span>
            )}
            <span className="ml-auto flex items-center gap-1">
              <span
                className={cn(
                  'rounded px-1.5 py-0.5 text-[11px] font-normal',
                  alert.kind === 'odor'
                    ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                    : 'bg-slate-500/15 text-slate-700 dark:text-slate-300'
                )}
              >
                {kindLabel}
              </span>
              <span
                className={cn(
                  'rounded px-1.5 py-0.5 text-[11px] font-normal',
                  alert.acked
                    ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                    : 'bg-rose-500/15 text-rose-700 dark:text-rose-300'
                )}
              >
                {alert.acked ? '확인' : '미확인'}
              </span>
            </span>
          </div>

          <div className="grid grid-cols-[4.5rem_1fr] items-start gap-x-1 gap-y-1 text-[12px] leading-snug">
            <span className="text-muted-foreground">발생시각</span>
            <span className="tabular-nums" title={formatAlertTime(alert.occurredAt)}>
              {formatCellTime(alert.occurredAt)}
            </span>
            <span className="text-muted-foreground">종료시각</span>
            <span
              className="tabular-nums"
              title={alert.recoveredAt ? formatAlertTime(alert.recoveredAt) : undefined}
            >
              {formatCellTime(alert.recoveredAt)}
            </span>
            <span className="text-muted-foreground">확인시각</span>
            <span
              className="tabular-nums"
              title={alert.ackedAt ? formatAlertTime(alert.ackedAt) : undefined}
            >
              {formatCellTime(alert.ackedAt)}
            </span>
            <span className="text-muted-foreground">확인자</span>
            <span
              className="min-w-0 break-words"
              title={alert.ackedBy?.trim() || undefined}
            >
              {alert.ackedBy?.trim() ? alert.ackedBy : '—'}
            </span>
            <span className="text-muted-foreground">확인내용</span>
            <span
              className="min-w-0 break-words"
              title={alert.ackReason?.trim() || undefined}
            >
              {alert.ackReason?.trim() ? alert.ackReason : '—'}
            </span>
          </div>

          {!alert.acked ? (
            <button
              type="button"
              title="경보 확인"
              onClick={() => setAckOpen(true)}
              /* 목록 행 확인 버튼과 같은 primary 테두리 — 다크모드에서 채움보다 덜 튀고 눈에 띔 */
              className="mt-1 flex h-8 w-full cursor-pointer items-center justify-center gap-1 rounded-md border border-primary bg-transparent text-[12px] font-normal text-primary transition-colors hover:bg-primary/10"
            >
              <CheckCircle2 className="h-3.5 w-3.5" aria-hidden />
              확인
            </button>
          ) : (
            <div className="mt-0.5 flex h-7 w-full items-center justify-center rounded-md border border-border text-[12px] text-muted-foreground">
              확인 완료
            </div>
          )}
        </div>
      </div>
    </div>
    <OdorAlertAckDialog
      open={ackOpen && !alert.acked}
      title="단건 확인 처리"
      description="확인시각·확인자를 입력하세요"
      onClose={() => setAckOpen(false)}
      onConfirm={(payload) => {
        onAck(alert.id, payload)
        setAckOpen(false)
      }}
    />
    </>,
    document.body
  )
}
