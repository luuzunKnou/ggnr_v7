/**
 * 소규모 공공시설 엑셀 — 표 칸에 가는 구분선(테두리)을 넣는다.
 * xlsx-js-style로 만든 시트에만 스타일이 살아 있다.
 */

type BorderSide = { style: 'thin'; color: { rgb: string } }

const SIDE: BorderSide = { style: 'thin', color: { rgb: '000000' } }
const BORDER = { top: SIDE, bottom: SIDE, left: SIDE, right: SIDE }

type Cell = { t?: string; v?: unknown; s?: Record<string, unknown> }

type SheetUtils = {
  encode_cell: (c: { r: number; c: number }) => string
  decode_range: (ref: string) => { s: { r: number; c: number }; e: { r: number; c: number } }
}

type FitAddr = { r: number; c: number }
type FitSheet = {
  [key: string]: unknown
  '!ref'?: string
  '!merges'?: { s: FitAddr; e: FitAddr }[]
  '!cols'?: unknown[]
}

const FIT_MIN_WCH = 8
const FIT_MAX_WCH = 48
const FIT_PAD_WCH = 2

/** 칸 글자 폭 — 한글·전각 문자는 2, 그 밖은 1 */
export function excelTextWidth(v: unknown): number {
  const s = v == null ? '' : String(v)
  let w = 0
  for (const ch of s) w += ch.charCodeAt(0) > 0x7f ? 2 : 1
  return w
}

/**
 * 열 너비를 칸 글자에 맞춘다(머리글·본문 전체 기준, 최소 8 · 최대 48).
 * 여러 열에 걸친 병합 칸은 그 열들의 합이 글자 폭을 넘도록 마지막 열을 넓힌다.
 */
export function fitSheetColumns(ws: FitSheet, utils: SheetUtils): void {
  const ref = ws['!ref']
  if (!ref) return
  const range = utils.decode_range(ref)
  const widths: number[] = Array.from({ length: range.e.c + 1 }, () => FIT_MIN_WCH)
  const wideMerges = (ws['!merges'] ?? []).filter((m) => m.e.c > m.s.c)
  const topLeftOf = (R: number, C: number) => wideMerges.some((m) => m.s.r === R && m.s.c === C)
  const insideWide = (R: number, C: number) =>
    wideMerges.some((m) => R >= m.s.r && R <= m.e.r && C >= m.s.c && C <= m.e.c && !(m.s.r === R && m.s.c === C))

  for (let R = range.s.r; R <= range.e.r; R++) {
    for (let C = range.s.c; C <= range.e.c; C++) {
      if (insideWide(R, C) || topLeftOf(R, C)) continue
      const cell = ws[utils.encode_cell({ r: R, c: C })] as Cell | undefined
      if (!cell || cell.v == null || cell.v === '') continue
      widths[C] = Math.max(widths[C]!, excelTextWidth(cell.v) + FIT_PAD_WCH)
    }
  }
  for (let C = 0; C < widths.length; C++) widths[C] = Math.min(FIT_MAX_WCH, widths[C]!)

  for (const m of wideMerges) {
    const cell = ws[utils.encode_cell(m.s)] as Cell | undefined
    if (!cell || cell.v == null || cell.v === '') continue
    const need = excelTextWidth(cell.v) + FIT_PAD_WCH
    let sum = 0
    for (let C = m.s.c; C <= m.e.c; C++) sum += widths[C]!
    if (sum < need) widths[m.e.c] = widths[m.e.c]! + (need - sum)
  }
  ws['!cols'] = widths.map((wch) => ({ wch }))
}

/** 시트의 사용 범위(!ref) 안 모든 칸에 가는 테두리. 빈 칸은 채워 넣는다. */
export function applyThinBorders(
  ws: { [key: string]: unknown; '!ref'?: string },
  utils: SheetUtils
): void {
  const ref = ws['!ref']
  if (!ref) return
  const range = utils.decode_range(ref)
  for (let R = range.s.r; R <= range.e.r; R++) {
    for (let C = range.s.c; C <= range.e.c; C++) {
      const addr = utils.encode_cell({ r: R, c: C })
      const cell = (ws[addr] as Cell | undefined) ?? { t: 's', v: '' }
      ws[addr] = cell
      cell.s = { ...(cell.s ?? {}), border: BORDER }
    }
  }
}
