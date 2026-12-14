'use client'

import { useMemo } from 'react'
import { cn } from '@/lib/utils'
import type {
  SwlAreaStatRow,
  SwlManhStatRow,
  SwlMopCdeRawRow,
  SwlStdDipStatRow,
} from './wtlNetworkTypes'

function fmtLen(n: number) {
  if (!Number.isFinite(n) || n === 0) return '0'
  return n.toLocaleString('ko-KR', { maximumFractionDigits: 2 })
}

function fmtCnt(n: number) {
  return Math.round(n || 0).toLocaleString('ko-KR')
}

const AREA_COLS: { key: keyof SwlAreaStatRow; label: string }[] = [
  { key: 'hapLen', label: '합류연장' },
  { key: 'hapCulvertRect', label: '합류암거사각' },
  { key: 'hapCulvertRound', label: '합류암거원형' },
  { key: 'hapOpen', label: '합류개거' },
  { key: 'hapGutter', label: '합류측구' },
  { key: 'osuLen', label: '오수연장' },
  { key: 'osuCulvertRect', label: '오수암거사각' },
  { key: 'osuCulvertRound', label: '오수암거원형' },
  { key: 'osuOpen', label: '오수개거' },
  { key: 'osuGutter', label: '오수측구' },
  { key: 'usuLen', label: '우수연장' },
  { key: 'usuCulvertRect', label: '우수암거사각' },
  { key: 'usuCulvertRound', label: '우수암거원형' },
  { key: 'usuOpen', label: '우수개거' },
  { key: 'usuGutter', label: '우수측구' },
  { key: 'hapManh', label: '합류맨홀' },
  { key: 'osuManh', label: '오수맨홀' },
  { key: 'usuManh', label: '우수맨홀' },
  { key: 'osuInlet', label: '오수물받이' },
  { key: 'usuInlet', label: '우수물받이' },
  { key: 'usuChamber', label: '우수토실' },
]

const tableWrap =
  'max-h-[220px] min-w-0 overflow-auto border-t border-border text-[10px] leading-tight'

const thSticky =
  'sticky left-0 z-[1] bg-muted/90 px-1.5 py-1 text-left font-medium text-muted-foreground'

const tdSticky = 'sticky left-0 z-[1] bg-background px-1.5 py-0.5 text-left'

const thNum = 'whitespace-nowrap px-1.5 py-1 text-right font-medium text-muted-foreground'
const tdNum = 'whitespace-nowrap px-1.5 py-0.5 text-right tabular-nums'

export function SwlAreaStatsTable({
  rows,
  pending,
}: {
  rows: SwlAreaStatRow[]
  pending?: boolean
}) {
  if (pending) {
    return <p className="px-2 py-3 text-[11px] text-muted-foreground">지역별 집계 중…</p>
  }
  if (rows.length === 0) {
    return (
      <p className="px-2 py-3 text-[11px] text-muted-foreground">해당 자료가 없습니다</p>
    )
  }
  return (
    <div className={tableWrap}>
      <table className="w-max min-w-full border-collapse">
        <thead className="sticky top-0 z-[2] bg-muted/95">
          <tr>
            <th className={thSticky}>읍면동</th>
            {AREA_COLS.map((c) => (
              <th key={c.key} className={thNum}>
                {c.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.emdCd} className="border-t border-border/60">
              <td className={tdSticky}>{row.emdNm || row.emdCd}</td>
              {AREA_COLS.map((c) => {
                const v = Number(row[c.key]) || 0
                const isCnt = ['hapManh', 'osuManh', 'usuManh', 'osuInlet', 'usuInlet', 'usuChamber'].includes(
                  c.key
                )
                return (
                  <td key={c.key} className={tdNum}>
                    {isCnt ? fmtCnt(v) : fmtLen(v)}
                  </td>
                )
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

export function SwlMopCdeStatsTable({
  rows,
  years,
  pending,
}: {
  rows: SwlMopCdeRawRow[]
  years: string[]
  pending?: boolean
}) {
  const pivoted = useMemo(() => {
    type Agg = {
      emdCd: string
      emdNm: string
      mopCde: string
      mopNm: string
      byYear: Record<string, number>
      total: number
    }
    const map = new Map<string, Agg>()
    for (const r of rows) {
      const key = `${r.emdCd}\0${r.mopCde}`
      let agg = map.get(key)
      if (!agg) {
        agg = {
          emdCd: r.emdCd,
          emdNm: r.emdNm,
          mopCde: r.mopCde,
          mopNm: r.mopNm,
          byYear: {},
          total: 0,
        }
        map.set(key, agg)
      }
      agg.byYear[r.year] = (agg.byYear[r.year] ?? 0) + r.bycLen
      agg.total += r.bycLen
    }
    return [...map.values()].sort((a, b) =>
      a.emdCd === b.emdCd
        ? a.mopCde.localeCompare(b.mopCde)
        : a.emdCd.localeCompare(b.emdCd)
    )
  }, [rows])

  if (pending) {
    return <p className="px-2 py-3 text-[11px] text-muted-foreground">관종별 집계 중…</p>
  }
  if (pivoted.length === 0) {
    return (
      <p className="px-2 py-3 text-[11px] text-muted-foreground">해당 자료가 없습니다</p>
    )
  }

  const yearCols = years.length > 0 ? years : []

  return (
    <div className={tableWrap}>
      <table className="w-max min-w-full border-collapse">
        <thead className="sticky top-0 z-[2] bg-muted/95">
          <tr>
            <th className={cn(thSticky, 'min-w-[4.5rem]')}>읍면동</th>
            <th className="whitespace-nowrap px-1.5 py-1 text-left font-medium text-muted-foreground">
              관재질
            </th>
            <th className={thNum}>총계</th>
            {yearCols.map((y) => (
              <th key={y} className={thNum}>
                {y}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {pivoted.map((row) => (
            <tr key={`${row.emdCd}-${row.mopCde}`} className="border-t border-border/60">
              <td className={tdSticky}>{row.emdNm || row.emdCd}</td>
              <td className="whitespace-nowrap px-1.5 py-0.5">{row.mopNm}</td>
              <td className={tdNum}>{fmtLen(row.total)}</td>
              {yearCols.map((y) => (
                <td key={y} className={tdNum}>
                  {fmtLen(row.byYear[y] ?? 0)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

const DIP_COLS: { key: keyof SwlStdDipStatRow; label: string }[] = [
  { key: 'roundLt200', label: '원형<200' },
  { key: 'roundGe200Lt300', label: '200~300' },
  { key: 'roundGe300Lt500', label: '300~500' },
  { key: 'roundGe500Lt800', label: '500~800' },
  { key: 'roundGe800', label: '≥800' },
  { key: 'rectLen', label: '사각형' },
  { key: 'etcLen', label: '기타' },
]

export function SwlStdDipStatsTable({
  rows,
  pending,
}: {
  rows: SwlStdDipStatRow[]
  pending?: boolean
}) {
  if (pending) {
    return <p className="px-2 py-3 text-[11px] text-muted-foreground">관경별 집계 중…</p>
  }
  if (rows.length === 0) {
    return (
      <p className="px-2 py-3 text-[11px] text-muted-foreground">해당 자료가 없습니다</p>
    )
  }
  return (
    <div className={tableWrap}>
      <table className="w-max min-w-full border-collapse">
        <thead className="sticky top-0 z-[2] bg-muted/95">
          <tr>
            <th className={thSticky}>읍면동</th>
            <th className="whitespace-nowrap px-1.5 py-1 text-left font-medium text-muted-foreground">
              관재질
            </th>
            <th className={thNum}>총계</th>
            {DIP_COLS.map((c) => (
              <th key={c.key} className={thNum}>
                {c.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const total =
              row.roundLt200 +
              row.roundGe200Lt300 +
              row.roundGe300Lt500 +
              row.roundGe500Lt800 +
              row.roundGe800 +
              row.rectLen +
              row.etcLen
            return (
              <tr key={`${row.emdCd}-${row.mopCde}`} className="border-t border-border/60">
                <td className={tdSticky}>{row.emdNm || row.emdCd}</td>
                <td className="whitespace-nowrap px-1.5 py-0.5">{row.mopNm}</td>
                <td className={tdNum}>{fmtLen(total)}</td>
                {DIP_COLS.map((c) => (
                  <td key={c.key} className={tdNum}>
                    {fmtLen(Number(row[c.key]) || 0)}
                  </td>
                ))}
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}

const MANH_COLS: { key: keyof SwlManhStatRow; label: string }[] = [
  { key: 'totalCnt', label: '총계' },
  { key: 'hapManh', label: '합류' },
  { key: 'osuManh', label: '오수' },
  { key: 'usuManh', label: '우수' },
  { key: 'coverTotal', label: '뚜껑계' },
  { key: 'coverCastIron', label: '주철' },
  { key: 'coverCastIronDecor', label: '주철(조화)' },
  { key: 'coverConcrete', label: '콘크리트' },
  { key: 'coverEtc', label: '기타' },
]

export function SwlManhStatsTable({
  rows,
  pending,
}: {
  rows: SwlManhStatRow[]
  pending?: boolean
}) {
  if (pending) {
    return <p className="px-2 py-3 text-[11px] text-muted-foreground">맨홀 집계 중…</p>
  }
  if (rows.length === 0) {
    return (
      <p className="px-2 py-3 text-[11px] text-muted-foreground">해당 자료가 없습니다</p>
    )
  }
  return (
    <div className={cn(tableWrap, 'max-h-[180px]')}>
      <table className="w-max min-w-full border-collapse">
        <thead className="sticky top-0 z-[2] bg-muted/95">
          <tr>
            <th className={thSticky}>읍면동</th>
            {MANH_COLS.map((c) => (
              <th key={c.key} className={thNum}>
                {c.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.emdCd} className="border-t border-border/60">
              <td className={tdSticky}>{row.emdNm || row.emdCd}</td>
              {MANH_COLS.map((c) => (
                <td key={c.key} className={tdNum}>
                  {fmtCnt(Number(row[c.key]) || 0)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

/** 그래프용 — 지역별 관로 연장 합 */
export function summarizeAreaBars(rows: SwlAreaStatRow[]) {
  return rows.map((r) => ({
    label: r.emdNm || r.emdCd,
    meters: r.hapLen + r.osuLen + r.usuLen,
  }))
}

/** 그래프용 — 관재질별 연장 합 */
export function summarizeMopBars(rows: SwlMopCdeRawRow[]) {
  const map = new Map<string, { label: string; meters: number }>()
  for (const r of rows) {
    const cur = map.get(r.mopCde) ?? { label: r.mopNm || r.mopCde, meters: 0 }
    cur.meters += r.bycLen
    map.set(r.mopCde, cur)
  }
  return [...map.values()].sort((a, b) => b.meters - a.meters)
}

/** 그래프용 — 관경 밴드 합 */
export function summarizeDipBars(rows: SwlStdDipStatRow[]) {
  const acc = {
    roundLt200: 0,
    roundGe200Lt300: 0,
    roundGe300Lt500: 0,
    roundGe500Lt800: 0,
    roundGe800: 0,
    rectLen: 0,
    etcLen: 0,
  }
  for (const r of rows) {
    acc.roundLt200 += r.roundLt200
    acc.roundGe200Lt300 += r.roundGe200Lt300
    acc.roundGe300Lt500 += r.roundGe300Lt500
    acc.roundGe500Lt800 += r.roundGe500Lt800
    acc.roundGe800 += r.roundGe800
    acc.rectLen += r.rectLen
    acc.etcLen += r.etcLen
  }
  return DIP_COLS.map((c) => ({
    label: c.label,
    meters: acc[c.key as keyof typeof acc] ?? 0,
  }))
}
