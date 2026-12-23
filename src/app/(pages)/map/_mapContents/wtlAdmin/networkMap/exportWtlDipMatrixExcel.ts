import * as XLSX from 'xlsx-js-style'
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate'
import { downloadExcelWithPledge } from '@/app/(pages)/_components/securityPledge/excelPledgeGate'
import {
  agedCriteriaMemoLines,
  formatAxisColumnLabel,
  type WtlNetworkDipMatrix,
} from './wtlNetworkTypes'

/** 화면 교차표와 동일(틀고정: 관재질·계 열 + 헤더·총계 행) */
const STICKY_COLS = 2

function fmtMeters(n: number) {
  return n.toLocaleString('ko-KR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

function fmtRatio(n: number) {
  return n.toLocaleString('ko-KR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

type CellStyle = NonNullable<XLSX.CellObject['s']>

function thinBorder(): CellStyle['border'] {
  const side = { style: 'thin' as const, color: { rgb: 'CBD5E1' } }
  return { top: side, bottom: side, left: side, right: side }
}

function headerStyle(): CellStyle {
  return {
    font: { name: '맑은 고딕', sz: 10, bold: true, color: { rgb: '0F172A' } },
    fill: { fgColor: { rgb: 'F1F5F9' } },
    alignment: { horizontal: 'center', vertical: 'center', wrapText: true },
    border: thinBorder(),
  }
}

function cellStyle(opts?: { bold?: boolean; align?: 'left' | 'center' | 'right' }): CellStyle {
  return {
    font: {
      name: '맑은 고딕',
      sz: 10,
      bold: opts?.bold ?? false,
      color: { rgb: '0F172A' },
    },
    alignment: {
      horizontal: opts?.align ?? 'center',
      vertical: 'center',
    },
    border: thinBorder(),
  }
}

function setCell(
  ws: XLSX.WorkSheet,
  r: number,
  c: number,
  v: string | number,
  style: CellStyle
) {
  const addr = XLSX.utils.encode_cell({ r, c })
  ws[addr] = { t: typeof v === 'number' ? 'n' : 's', v, s: style }
}

/**
 * 라이브러리의 메모 상자는 작고 연녹색 고정 — 글이 잘리지 않게 키우고 Excel 기본 메모 색으로 바꾼다.
 * anchor = [왼쪽열, 여백, 위행, 여백, 오른쪽열, 여백, 아래행, 여백]
 */
function resizeMemoShape(vml: string, memoCol: number, lineCount: number): string {
  const anchor = [memoCol + 1, 15, 0, 2, memoCol + 5, 15, lineCount + 1, 0]
  return vml
    .replace(/<x:Anchor>[^<]*<\/x:Anchor>/, `<x:Anchor>${anchor.join(',')}</x:Anchor>`)
    .replace(/width:[\d.]+pt;height:[\d.]+pt/, `width:230pt;height:${(lineCount + 1) * 15}pt`)
    .replace(/fillcolor="[^"]*" strokecolor="[^"]*"/, 'fillcolor="#ffffe1" strokecolor="#808080"')
    .replace(/<v:fill\b[^>]*>[\s\S]*?<\/v:fill>/g, '<v:fill color2="#ffffe1"/>')
}

/** SheetJS는 freeze를 쓰지 않으므로 xlsx zip의 sheetViews에 pane 주입 (메모 상자 보정 포함) */
function injectFrozenPanes(
  xlsxBytes: Uint8Array,
  xSplit: number,
  ySplit: number,
  topLeftCell: string,
  memo: { col: number; lineCount: number }
): Uint8Array {
  const files = unzipSync(xlsxBytes)
  const paneXml =
    `<sheetViews>` +
    `<sheetView workbookViewId="0">` +
    `<pane xSplit="${xSplit}" ySplit="${ySplit}" topLeftCell="${topLeftCell}" activePane="bottomRight" state="frozen"/>` +
    `<selection pane="bottomRight" activeCell="${topLeftCell}" sqref="${topLeftCell}"/>` +
    `</sheetView>` +
    `</sheetViews>`

  for (const name of Object.keys(files)) {
    const raw = files[name]
    if (!raw) continue
    if (/^xl\/drawings\/vmlDrawing\d+\.vml$/i.test(name)) {
      files[name] = strToU8(resizeMemoShape(strFromU8(raw), memo.col, memo.lineCount))
      continue
    }
    if (!/^xl\/worksheets\/sheet\d+\.xml$/i.test(name)) continue
    let xml = strFromU8(raw)
    if (/<sheetViews[\s\S]*?<\/sheetViews>/.test(xml)) {
      xml = xml.replace(/<sheetViews[\s\S]*?<\/sheetViews>/, paneXml)
    } else {
      xml = xml.replace(/(<dimension\b[^>]*\/>)/, `$1${paneXml}`)
    }
    files[name] = strToU8(xml)
  }
  return zipSync(files, { level: 6 })
}

function downloadXlsxBytes(data: Uint8Array, filename: string, domain: 'wtl' | 'swl'): void {
  downloadExcelWithPledge({
    data,
    fileName: filename,
    tableKorName: filename.replace(/\.xlsx?$/i, '') || '관로연장',
    // 관로 교차표 — 부모 상수·하수관로 SHP/엑셀 권한 적용
    tableNames: [`${domain}_pipe_lm`],
  })
}

function buildSheet(matrix: WtlNetworkDipMatrix, domain: 'wtl' | 'swl'): XLSX.WorkSheet {
  /** 비내식성 비율은 상수 전용 */
  const showNonCorrosion = domain === 'wtl'
  const ws: XLSX.WorkSheet = {}
  const isYear = matrix.axis === 'year'
  const headers = [
    matrix.axis === 'year' ? '관재질\\연도' : '관재질\\관경',
    '계',
    ...matrix.columns.map(formatAxisColumnLabel),
    '경년관 연장',
    '경년관 비율(%)',
    ...(isYear ? ['연장가중 평균연령'] : []),
    ...(showNonCorrosion ? ['비내식성 관로 비율(%)'] : []),
  ]
  const colCount = headers.length
  const hs = headerStyle()
  const headerRows = isYear ? 2 : 1

  headers.forEach((h, c) => setCell(ws, 0, c, h, hs))

  /** «경년관 연장» 칸 — 마우스를 올릴 때만 보이는 판정 기준 메모 */
  const agedHeader = ws[
    XLSX.utils.encode_cell({ r: 0, c: STICKY_COLS + matrix.columns.length })
  ] as XLSX.CellObject
  const memo: XLSX.Comments = [{ a: 'ggnr', t: agedCriteriaMemoLines(domain).join('\n') }]
  memo.hidden = true
  agedHeader.c = memo

  if (isYear) {
    setCell(ws, 1, 0, '사용연수', hs)
    setCell(ws, 1, 1, '', hs)
    matrix.columns.forEach((col, ci) => {
      const age = matrix.serviceYears[ci]
      setCell(ws, 1, STICKY_COLS + ci, age != null ? age : '', hs)
    })
    for (let c = STICKY_COLS + matrix.columns.length; c < colCount; c++) {
      setCell(ws, 1, c, '', hs)
    }
  }

  matrix.rows.forEach((row, i) => {
    const r = headerRows + i
    const bold = row.isTotal
    const left = cellStyle({ bold, align: 'left' })
    const num = cellStyle({ bold, align: 'right' })
    const center = cellStyle({ bold })

    setCell(ws, r, 0, row.label, left)
    setCell(ws, r, 1, fmtMeters(row.total), num)
    matrix.columns.forEach((col, ci) => {
      setCell(ws, r, STICKY_COLS + ci, fmtMeters(row.lengths[col] ?? 0), num)
    })
    let c = STICKY_COLS + matrix.columns.length
    setCell(ws, r, c++, fmtMeters(row.agedLength), num)
    setCell(ws, r, c++, fmtRatio(row.agedRatio), num)
    if (isYear) {
      setCell(ws, r, c++, row.avgAge != null ? fmtRatio(row.avgAge) : '', center)
    }
    if (showNonCorrosion) {
      setCell(
        ws,
        r,
        c,
        row.nonCorrosionRatio != null ? fmtRatio(row.nonCorrosionRatio) : '',
        center
      )
    }
  })

  const lastRow = headerRows + matrix.rows.length - 1
  ws['!ref'] = XLSX.utils.encode_range({
    s: { r: 0, c: 0 },
    e: { r: Math.max(lastRow, 0), c: colCount - 1 },
  })
  ws['!cols'] = headers.map((_, idx) => {
    if (idx === 0) return { wch: 16 }
    if (idx === 1) return { wch: 12 }
    if (idx >= STICKY_COLS + matrix.columns.length) return { wch: 14 }
    return { wch: 10 }
  })
  return ws
}

/** 현재 화면에 보이는 교차표(검색 조건 반영분)를 틀고정 포함 엑셀로 저장 */
export function exportWtlDipMatrixExcel(
  matrix: WtlNetworkDipMatrix,
  domain: 'wtl' | 'swl' = 'wtl'
): void {
  if (!matrix.rows.length) return

  const isYear = matrix.axis === 'year'
  const wb = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(wb, buildSheet(matrix, domain), isYear ? '연도별연장' : '관경별연장')

  const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, '')
  const filename = `${isYear ? '연도별' : '관경별'}_관로연장_${stamp}.xlsx`

  const raw = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as Uint8Array
  const headerRows = isYear ? 2 : 1
  const hasTotal = matrix.rows[0]?.isTotal
  const ySplit = headerRows + (hasTotal ? 1 : 0)
  const topLeft = XLSX.utils.encode_cell({ r: ySplit, c: STICKY_COLS })
  const frozen = injectFrozenPanes(new Uint8Array(raw), STICKY_COLS, ySplit, topLeft, {
    col: STICKY_COLS + matrix.columns.length,
    lineCount: agedCriteriaMemoLines(domain).length,
  })
  downloadXlsxBytes(frozen, filename, domain)
}
