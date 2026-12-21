/**
 * 하수악취 V2 보고서 조회 — 엑셀 내보내기 (보안서약 → 데이터요청 접수 → 다운로드).
 * 화면과 같은 데이터(buildWideData·scaleCardsForPeriodV2)를 쓴다.
 */
import * as XLSX from 'xlsx'
import { writeExcelWorkbookWithPledge } from '@/app/(pages)/_components/securityPledge/excelPledgeGate'
import type { OdorReportTabId } from '@/app/(pages)/(index)/odorPh/reportView/odorReportViewConfig'
import { buildWideData } from './OdorReportViewWideBody'
import { scaleCardsForPeriodV2 } from './odorReportTrendData'
import {
  ODOR_REPORT_PERIOD_OPTIONS_V2,
  addDays,
  type OdorReportPeriodStateV2,
} from './odorReportPeriodV2'
import { ODOR_REPORT_TABS_V2 } from './odorReportViewConfig'

/** 조회 기간 표기 — 일별 2026-12-08 · 주별 2026-12-07 ~ 2026-12-13 · 월별 2026-12 · 기간별 from ~ to */
function periodLabel(p: OdorReportPeriodStateV2): string {
  if (p.mode === 'daily') return p.day
  if (p.mode === 'weekly') return `${p.weekStart} ~ ${addDays(p.weekStart, 6)}`
  if (p.mode === 'monthly') return p.month
  return `${p.from} ~ ${p.to}`
}

/** 파일명용 기간 — 공백·물결 없이 */
function periodFileToken(p: OdorReportPeriodStateV2): string {
  if (p.mode === 'daily') return p.day
  if (p.mode === 'weekly') return `${p.weekStart}_주`
  if (p.mode === 'monthly') return p.month
  return `${p.from}_${p.to}`
}

/** 시트 이름 — 엑셀 금지문자 제거, 31자 제한 */
function sheetName(name: string): string {
  return name.replace(/[\\/?*[\]:]/g, ' ').slice(0, 31) || 'Sheet'
}

export function downloadOdorReportExcelV2(
  tab: OdorReportTabId,
  period: OdorReportPeriodStateV2
): void {
  const data = buildWideData(tab)
  const cards = scaleCardsForPeriodV2(data.cards, period.mode)
  const tabLabel = ODOR_REPORT_TABS_V2.find((t) => t.id === tab)?.label ?? '보고서'
  const modeLabel =
    ODOR_REPORT_PERIOD_OPTIONS_V2.find((o) => o.value === period.mode)?.label ?? ''

  /* 1) 요약 — 조회 조건 + 요약 카드 */
  const summaryAoa: (string | number)[][] = [
    ['보고서', tabLabel],
    ['기간 단위', modeLabel],
    ['조회 기간', periodLabel(period)],
    [],
    ['항목', '값', '비고'],
    ...cards.map((c) => [c.title, c.value, c.sub ?? '']),
  ]
  const summaryWs = XLSX.utils.aoa_to_sheet(summaryAoa)
  summaryWs['!cols'] = [{ wch: 18 }, { wch: 24 }, { wch: 24 }]

  /* 2) 집계표·목록 — 화면 표와 같은 열 순서·머리글 */
  const tableAoa: (string | number)[][] = [
    data.tableCols.map((c) => c.label),
    ...data.tableRows.map((r) => data.tableCols.map((c) => r[c.key] ?? '')),
  ]
  const tableWs = XLSX.utils.aoa_to_sheet(tableAoa)
  tableWs['!cols'] = data.tableCols.map((c) => ({ wch: Math.max(10, c.label.length * 2 + 4) }))

  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, summaryWs, '요약')
  XLSX.utils.book_append_sheet(wb, tableWs, sheetName(data.tableTitle))

  const baseName = `악취_${tabLabel.replace(/\s+/g, '')}_${periodFileToken(period)}`
  writeExcelWorkbookWithPledge(XLSX, wb, `${baseName}.xlsx`, `악취 ${tabLabel}`)
}
