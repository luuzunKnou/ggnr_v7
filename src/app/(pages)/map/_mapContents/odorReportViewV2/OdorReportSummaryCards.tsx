'use client'
import { cn } from '@/lib/utils'
import type { ReportStatCard } from '@/app/(pages)/(index)/odorPh/reportView/odorReportViewMock'

/**
 * 보고서 요약 카드 — 실시간 통합현황 KPI·통신 상태 요약 카드와 같은 상단 색 띠 형태.
 * 띠 색은 카드별 accent 를 쓴다.
 */
export function OdorReportSummaryCards({
  cards,
  lightB,
  className,
}: {
  cards: ReportStatCard[]
  lightB: boolean
  className?: string
}) {
  return (
    <div className={cn('grid shrink-0 grid-cols-2 gap-2.5 lg:grid-cols-4', className)}>
      {cards.map((c) => (
        <div
          key={c.key}
          title={`${c.title} ${c.value}${c.sub ? ` ${c.sub}` : ''}`}
          className={cn(
            'relative box-border flex min-w-0 flex-col justify-center overflow-hidden rounded-lg border px-3.5',
            lightB ? 'border-zinc-300 bg-white shadow-sm' : 'border-border bg-card'
          )}
          style={{ height: 80, minHeight: 80 }}
        >
          <span
            aria-hidden
            className="absolute inset-x-0 top-0 h-1.5"
            style={{ backgroundColor: c.accent }}
          />
          <div className="truncate text-[12px] text-muted-foreground">{c.title}</div>
          <div className="mt-1 truncate text-2xl font-extrabold tracking-tight text-foreground tabular-nums">
            {c.value}
            {c.sub ? (
              <small className="ml-0.5 text-[12px] font-medium text-muted-foreground">
                {c.sub}
              </small>
            ) : null}
          </div>
        </div>
      ))}
    </div>
  )
}
