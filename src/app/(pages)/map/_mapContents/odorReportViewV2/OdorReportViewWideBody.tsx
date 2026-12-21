'use client'
import dynamic from 'next/dynamic'
import { cn } from '@/lib/utils'
import { OdorReportDataTable } from '@/app/(pages)/(index)/odorPh/reportView/OdorReportDataTable'
import { OdorReportSummaryCards } from './OdorReportSummaryCards'
import type { OdorReportTabId } from '@/app/(pages)/(index)/odorPh/reportView/odorReportViewConfig'
import { buildTrendChartData, scaleCardsForPeriodV2 } from './odorReportTrendData'
import {
  buildAbatementStationRows,
  buildAlertStationRows,
  withActionStations,
  withTopAlertStationCard,
} from './odorReportStationRows'
import type { OdorReportPeriodStateV2 } from './odorReportPeriodV2'
import {
  buildAbatementReportMock,
  buildActionReportMock,
  buildAlertReportMock,
  buildComplaintReportMock,
  type ReportPieSlice,
  type ReportStatCard,
  type ReportTableCol,
  type ReportTableRow,
} from '@/app/(pages)/(index)/odorPh/reportView/odorReportViewMock'

const chartLoading = () => (
  <div className="h-full min-h-[200px] flex-1 animate-pulse rounded border border-border bg-muted/30" />
)
const OdorReportTrendChart = dynamic(
  () => import('./OdorReportTrendChart').then((m) => m.OdorReportTrendChart),
  { ssr: false, loading: chartLoading }
)
const OdorReportPieChart = dynamic(
  () => import('./OdorReportPieChartV2').then((m) => m.OdorReportPieChartV2),
  { ssr: false, loading: chartLoading }
)

export type WideData = {
  cards: ReportStatCard[]
  pie?: { title: string; slices: ReportPieSlice[] }
  tableTitle: string
  tableCols: ReportTableCol[]
  tableRows: ReportTableRow[]
}

/** 탭별 화면 데이터 — 엑셀 내보내기(odorReportExcelV2)도 같은 값을 쓴다 */
export function buildWideData(tab: OdorReportTabId): WideData {
  if (tab === 'alert') {
    const d = buildAlertReportMock()
    return {
      cards: withTopAlertStationCard(d.cards),
      pie: { title: '등급별 경보 비율', slices: d.gradePie },
      tableTitle: '지점별 경보 집계표',
      tableCols: d.stationCols,
      tableRows: buildAlertStationRows(),
    }
  }
  if (tab === 'complaint') {
    const d = buildComplaintReportMock()
    return {
      cards: d.cards,
      pie: { title: '유형별 민원 비율', slices: d.typePie },
      tableTitle: '민원 접수 목록',
      tableCols: d.listCols,
      tableRows: d.listRows,
    }
  }
  if (tab === 'action') {
    const d = buildActionReportMock()
    return {
      cards: d.cards,
      tableTitle: '조치내역(현장 조사) 목록표',
      tableCols: d.listCols,
      tableRows: withActionStations(d.listRows),
    }
  }
  const d = buildAbatementReportMock()
  return {
    cards: d.cards,
    tableTitle: '지점별 저감장치 동작 집계표',
    tableCols: d.stationCols,
    tableRows: buildAbatementStationRows(),
  }
}

/**
 * 풀패널용 본문 — 카드 1행(4열) → 추이 그래프(+비율 원그래프) → 집계표.
 * 데이터·부품은 V1 reportView 것을 그대로 쓰고 배치만 넓은 화면에 맞춘다.
 */
export function OdorReportViewWideBody({
  tab,
  period,
  lightB,
  className,
}: {
  tab: OdorReportTabId
  period: OdorReportPeriodStateV2
  lightB: boolean
  className?: string
}) {
  const data = buildWideData(tab)
  const cards = scaleCardsForPeriodV2(data.cards, period.mode)
  const chart = buildTrendChartData(data.cards, period)

  return (
    <div className={cn('flex min-h-0 flex-1 flex-col gap-2.5 overflow-auto p-3', className)}>
      <OdorReportSummaryCards cards={cards} lightB={lightB} />
      <div className="flex h-[300px] min-h-[240px] shrink-0 gap-2.5">
        <OdorReportTrendChart
          data={chart}
          className="h-full min-h-0 min-w-0 flex-[2]"
        />
        {data.pie ? (
          <OdorReportPieChart
            title={data.pie.title}
            slices={data.pie.slices}
            className="h-full min-h-0 min-w-[240px] flex-1"
          />
        ) : null}
      </div>
      <OdorReportDataTable
        title={data.tableTitle}
        cols={data.tableCols}
        rows={data.tableRows}
        /*
         * V1 공용 표는 건드리지 않고 V2에서만 머리글을 덮어씀.
         * - 가운데 정렬
         * - 라이트: 배경은 표와 같은 흰색, 진한 굵은 글자 + 하단 2px 구분선으로만 구분.
         *   (스크롤 시 본문이 비치지 않게 sticky 머리글도 불투명 흰색)
         * - 다크: 기존 톤 유지.
         */
        className={cn(
          'min-h-[260px] flex-1 [&_th]:text-center',
          '[&_thead]:bg-white [&_thead]:backdrop-blur-none',
          '[&_th]:font-semibold [&_th]:text-slate-700',
          '[&_th]:shadow-[inset_0_-2px_0_0_var(--color-slate-300)]',
          'dark:[&_thead]:bg-muted/90 dark:[&_th]:text-muted-foreground',
          'dark:[&_th]:shadow-[inset_0_-2px_0_0_var(--border)]'
        )}
      />
    </div>
  )
}
