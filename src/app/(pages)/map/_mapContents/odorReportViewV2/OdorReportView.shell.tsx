'use client'
import { useEffect, useState, useSyncExternalStore } from 'react'
import { FileText, X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useMapContext } from '@/app/(pages)/map/_mapComponents/MapContext'
import { ThemeToggle } from '@/app/(pages)/(index)/theme-toggle'
import { useTheme } from '@/app/(pages)/(index)/theme-provider'
import {
  defaultOdorReportPeriodStateV2,
  type OdorReportPeriodStateV2,
} from './odorReportPeriodV2'
import type { OdorReportTabId } from '@/app/(pages)/(index)/odorPh/reportView/odorReportViewConfig'
import { ODOR_REPORT_TABS_V2, ODOR_REPORT_VIEW_V2_SER_ENG } from './odorReportViewConfig'
import { OdorReportViewWideBody } from './OdorReportViewWideBody'
import { OdorReportPeriodBarV2 } from './OdorReportPeriodBarV2'
import { downloadOdorReportExcelV2 } from './odorReportExcelV2'

type Props = {
  leftOffsetPx: number
  onTotalWidthChange: (width: number) => void
  onClose: () => void
}

const noopSubscribe = () => () => undefined

/**
 * 통신 상태 V2와 같은 라이트 크롬 규칙.
 * SSR·첫 페인트는 다크 크롬(null)으로 그리고, 클라이언트에서만 저장값을 읽는다.
 */
function useLightB(): boolean {
  const { resolvedTheme } = useTheme()
  /** SSR·첫 페인트는 false(다크 크롬) — 하이드레이션 불일치 방지 */
  const isClient = useSyncExternalStore(noopSubscribe, () => true, () => false)
  return isClient && resolvedTheme === 'light'
}

/**
 * 하수악취 V2 보고서 조회 — 지도 영역 풀패널 (P40 보고서).
 * 지도를 쓰지 않는 화면이라 통신 상태 V2처럼 지도 위를 덮는다.
 */
export function OdorReportViewShell({ leftOffsetPx, onTotalWidthChange, onClose }: Props) {
  const lightB = useLightB()
  const mapContext = useMapContext()
  const setMapRenderStripWidthPx = mapContext?.setMapRenderStripWidthPx
  const setMapChromeSuppressed = mapContext?.setMapChromeSuppressed
  const [tab, setTab] = useState<OdorReportTabId>('abatement')
  const [period, setPeriod] = useState<OdorReportPeriodStateV2>(() =>
    defaultOdorReportPeriodStateV2()
  )

  /** 풀오버레이: 지도 패딩 기여 0, 지도 크롬 숨김 */
  useEffect(() => {
    onTotalWidthChange(0)
    return () => onTotalWidthChange(0)
  }, [onTotalWidthChange])

  useEffect(() => {
    const w = Math.round(leftOffsetPx)
    setMapRenderStripWidthPx?.(w > 0 ? w : null)
    return () => setMapRenderStripWidthPx?.(null)
  }, [leftOffsetPx, setMapRenderStripWidthPx])

  useEffect(() => {
    setMapChromeSuppressed?.(true)
    return () => setMapChromeSuppressed?.(false)
  }, [setMapChromeSuppressed])

  return (
    <div
      className={cn(
        'pointer-events-auto fixed inset-y-0 right-0 z-[55] flex min-h-0 flex-col border-l text-foreground shadow-lg',
        lightB ? 'border-zinc-300 bg-zinc-100' : 'border-border bg-background'
      )}
      style={{ left: leftOffsetPx }}
      data-ser-eng={ODOR_REPORT_VIEW_V2_SER_ENG}
    >
      <div
        className={cn(
          'flex h-10 shrink-0 items-center gap-2 border-b px-3',
          lightB ? 'border-zinc-300 bg-white' : 'border-border bg-background'
        )}
      >
        <div className="flex items-center">
          <div className="flex h-8 w-7 shrink-0 items-center justify-start pl-1">
  <FileText className="h-4 w-4 text-primary/80" aria-hidden />
</div>
          <span className="text-[13px] font-medium leading-none text-foreground">보고서 조회</span>
        </div>
        <span className="text-[11px] text-muted-foreground">보고서 · 통계</span>
        <div className="ml-auto flex h-6 items-center gap-1.5">
          <ThemeToggle
            variant="mapIcon"
            iconBtnClassName="inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded text-muted-foreground hover:bg-muted hover:text-foreground"
          />
          <button
            type="button"
            onClick={onClose}
            className="rounded p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            title="닫기"
            aria-label="닫기"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      <div
        className={cn(
          'flex shrink-0 items-center gap-1 overflow-x-auto border-b px-3',
          lightB ? 'border-zinc-300 bg-white' : 'border-border bg-card'
        )}
        role="tablist"
        aria-label="보고서 종류"
      >
        {ODOR_REPORT_TABS_V2.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            title={t.label}
            aria-selected={tab === t.id}
            onClick={() => setTab(t.id)}
            className={cn(
              'shrink-0 cursor-pointer border-b-2 px-3 py-2 text-[12px] font-medium transition-colors',
              tab === t.id
                ? 'border-primary text-primary'
                : 'border-transparent text-muted-foreground hover:text-foreground'
            )}
          >
            {t.label}
          </button>
        ))}
      </div>

      <OdorReportPeriodBarV2
        value={period}
        onChange={setPeriod}
        showEmd={tab === 'abatement'}
        onExcel={() => downloadOdorReportExcelV2(tab, period)}
        className={cn('shrink-0 px-3', lightB ? 'bg-white' : 'bg-card')}
      />

      <OdorReportViewWideBody tab={tab} period={period} lightB={lightB} />
    </div>
  )
}
