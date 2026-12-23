'use client'

import { useMemo, type CSSProperties, type ReactNode } from 'react'
import { cn } from '@/lib/utils'
import type {
  SwlAreaStatRow,
  SwlManhStatRow,
  SwlMopCdeRawRow,
  SwlStdDipStatRow,
} from './wtlNetworkTypes'

/** 도표·그래프 본체 — wtlAdmin CombinedChart와 동일 (h-50 = 200px) */
export const SWL_STATS_PANEL_MIN_H = 'h-50 min-h-50'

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

const AREA_CNT_KEYS = new Set<keyof SwlAreaStatRow>([
  'hapManh',
  'osuManh',
  'usuManh',
  'osuInlet',
  'usuInlet',
  'usuChamber',
])

const DIP_COLS: { key: keyof SwlStdDipStatRow; label: string }[] = [
  { key: 'roundLt200', label: '원형<200' },
  { key: 'roundGe200Lt300', label: '200~300' },
  { key: 'roundGe300Lt500', label: '300~500' },
  { key: 'roundGe500Lt800', label: '500~800' },
  { key: 'roundGe800', label: '≥800' },
  { key: 'rectLen', label: '사각형' },
  { key: 'etcLen', label: '기타' },
]

const ROUND_DIP_HEADERS = [
  '200mm 미만',
  '200mm 이상 ~ 300mm 미만',
  '300mm 이상 ~ 500mm 미만',
  '500mm 이상 ~ 800mm 미만',
  '800mm 이상',
] as const

const MANH_COLS: { key: keyof SwlManhStatRow; label: string }[] = [
  { key: 'totalCnt', label: '총계' },
  { key: 'hapManh', label: '합류' },
  { key: 'osuManh', label: '오수' },
  { key: 'usuManh', label: '우수' },
  { key: 'coverCastIron', label: '주철' },
  { key: 'coverCastIronDecor', label: '주철(조화)' },
  { key: 'coverConcrete', label: '콘크리트' },
  { key: 'coverEtc', label: '기타' },
]

/** 우수 열 오른쪽 — 계통·뚜껑 구간 구분 이중선 */
const manhUsuSplit =
  '[border-right-style:double] border-r-[3px] border-r-foreground/55'

/** 최소 12px */
const tableText = 'text-xs leading-snug'

/** 다단 thead 행 높이(대략) — sticky top 누적용 */
const HEAD_ROW_PX = 28

function headTop(rowIndex: number): CSSProperties {
  return { top: rowIndex * HEAD_ROW_PX }
}

const thGroup =
  'sticky z-[2] whitespace-nowrap border border-border/70 bg-muted/95 px-2 py-1.5 text-center font-medium text-muted-foreground'

const thLeaf =
  'sticky z-[2] whitespace-nowrap border border-border/70 bg-muted/95 px-2 py-1.5 text-center font-medium text-muted-foreground'

const thStickyHead =
  'sticky left-0 z-[3] whitespace-nowrap border border-border/70 bg-muted/95 px-2 py-1.5 text-left font-medium text-muted-foreground'

const thTotalLabel =
  'sticky left-0 z-[3] whitespace-nowrap border border-border/70 bg-muted px-2 py-1.5 text-left font-semibold text-foreground'

const thTotalNum =
  'sticky z-[2] whitespace-nowrap border border-border/70 bg-muted px-2 py-1.5 text-right font-semibold tabular-nums text-foreground'

const tdSticky = 'sticky left-0 z-[1] bg-background px-2 py-1 text-left border border-border/40'

const tdNum = 'whitespace-nowrap border border-border/40 px-2 py-1 text-right tabular-nums'

type PanelProps = {
  pending?: boolean
  /** 모달 상세 — 패널 고정높이 없이 스크롤만 */
  forModal?: boolean
}

function EmptyOrPending({ pending, label }: { pending?: boolean; label: string }) {
  return (
    <p className="px-2 py-3 text-xs text-muted-foreground">
      {pending ? `${label} 집계 중…` : '해당 자료가 없습니다'}
    </p>
  )
}

function PanelShell({
  forModal,
  children,
}: {
  forModal?: boolean
  children: ReactNode
}) {
  return (
    <div
      className={cn(
        'min-w-0 overflow-auto border-t border-border',
        tableText,
        forModal ? 'max-h-full min-h-0 flex-1' : cn(SWL_STATS_PANEL_MIN_H, 'max-h-50')
      )}
    >
      {children}
    </div>
  )
}

function BrLabel({ children }: { children: ReactNode }) {
  return <span className="inline-block text-center leading-tight">{children}</span>
}

/** 도표 탭 간략 — 라벨 가로열 + 값 1행 (상수 LengthTable과 동일 패턴) */
export function SwlBriefStatsStrip({
  rows,
  pending,
  format = 'length',
}: {
  rows: { label: string; meters: number }[]
  pending?: boolean
  format?: 'length' | 'count'
}) {
  if (pending) {
    return <EmptyOrPending pending label="현황" />
  }
  if (rows.length === 0) {
    return <EmptyOrPending label="현황" />
  }
  const fmt = format === 'count' ? fmtCnt : fmtLen
  return (
    <div className={cn(SWL_STATS_PANEL_MIN_H, 'min-w-0 overflow-auto border-t border-border')}>
      <div className="overflow-x-auto p-1">
        <table className={cn('w-max min-w-full border-collapse text-center', tableText)}>
          <thead>
            <tr className="border-b border-border bg-muted/30">
              {rows.map((row) => (
                <th
                  key={row.label}
                  className="whitespace-nowrap border-l border-border px-2 py-1.5 font-medium text-foreground first:border-l-0"
                >
                  {row.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            <tr>
              {rows.map((row) => (
                <td
                  key={row.label}
                  className="whitespace-nowrap border-l border-border px-2 py-1.5 tabular-nums text-foreground first:border-l-0"
                >
                  {fmt(row.meters)}
                </td>
              ))}
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  )
}

export function SwlAreaStatsTable({ rows, pending, forModal }: PanelProps & { rows: SwlAreaStatRow[] }) {
  const columnTotals = useMemo(() => {
    const acc: Record<string, number> = {}
    for (const c of AREA_COLS) acc[c.key] = 0
    for (const row of rows) {
      for (const c of AREA_COLS) {
        acc[c.key] += Number(row[c.key]) || 0
      }
    }
    return acc
  }, [rows])

  if (pending) return <EmptyOrPending pending label="지역별" />
  if (rows.length === 0) return <EmptyOrPending label="지역별" />

  /** 라벨 4행 + 총계 1행 */
  const totalTop = headTop(4)

  return (
    <PanelShell forModal={forModal}>
      <table className={cn('w-max min-w-full border-collapse', tableText)}>
        <thead>
          {/* 1단 */}
          <tr>
            <th className={thStickyHead} style={headTop(0)}>
              행정구역
            </th>
            <th className={thGroup} style={headTop(0)} colSpan={5}>
              합류식
            </th>
            <th className={thGroup} style={headTop(0)} colSpan={10}>
              분류식
            </th>
            <th className={thLeaf} style={headTop(0)} rowSpan={4}>
              <BrLabel>
                합류식 맨홀
                <br />
                (개소)
              </BrLabel>
            </th>
            <th className={thGroup} style={headTop(0)} colSpan={2}>
              분류식 맨홀
            </th>
            <th className={thLeaf} style={headTop(0)} rowSpan={4}>
              <BrLabel>
                오수받이
                <br />
                (개소)
              </BrLabel>
            </th>
            <th className={thLeaf} style={headTop(0)} rowSpan={4}>
              <BrLabel>
                우수받이
                <br />
                (개소)
              </BrLabel>
            </th>
            <th className={thLeaf} style={headTop(0)} rowSpan={4}>
              <BrLabel>
                우수토실
                <br />
                (개소)
              </BrLabel>
            </th>
          </tr>
          {/* 2단 */}
          <tr>
            <th className={thStickyHead} style={headTop(1)} rowSpan={3}>
              읍면동
            </th>
            <th className={thLeaf} style={headTop(1)} rowSpan={3}>
              <BrLabel>
                시설연장
                <br />
                (m)
              </BrLabel>
            </th>
            <th className={thGroup} style={headTop(1)} colSpan={2}>
              암거
            </th>
            <th className={thLeaf} style={headTop(1)} rowSpan={3}>
              <BrLabel>
                개거
                <br />
                (m)
              </BrLabel>
            </th>
            <th className={thLeaf} style={headTop(1)} rowSpan={3}>
              <BrLabel>
                측구
                <br />
                (m)
              </BrLabel>
            </th>
            <th className={thGroup} style={headTop(1)} colSpan={5}>
              오수관로
            </th>
            <th className={thGroup} style={headTop(1)} colSpan={5}>
              우수관로
            </th>
            <th className={thLeaf} style={headTop(1)} rowSpan={3}>
              <BrLabel>
                오수맨홀
                <br />
                (개소)
              </BrLabel>
            </th>
            <th className={thLeaf} style={headTop(1)} rowSpan={3}>
              <BrLabel>
                우수맨홀
                <br />
                (개소)
              </BrLabel>
            </th>
          </tr>
          {/* 3단 */}
          <tr>
            <th className={thLeaf} style={headTop(2)} rowSpan={2}>
              <BrLabel>
                사각형
                <br />
                (m)
              </BrLabel>
            </th>
            <th className={thLeaf} style={headTop(2)} rowSpan={2}>
              <BrLabel>
                원형
                <br />
                (m)
              </BrLabel>
            </th>
            <th className={thLeaf} style={headTop(2)} rowSpan={2}>
              <BrLabel>
                시설연장
                <br />
                (m)
              </BrLabel>
            </th>
            <th className={thGroup} style={headTop(2)} colSpan={2}>
              암거
            </th>
            <th className={thLeaf} style={headTop(2)} rowSpan={2}>
              <BrLabel>
                개거
                <br />
                (m)
              </BrLabel>
            </th>
            <th className={thLeaf} style={headTop(2)} rowSpan={2}>
              <BrLabel>
                측구
                <br />
                (m)
              </BrLabel>
            </th>
            <th className={thLeaf} style={headTop(2)} rowSpan={2}>
              <BrLabel>
                시설연장
                <br />
                (m)
              </BrLabel>
            </th>
            <th className={thGroup} style={headTop(2)} colSpan={2}>
              암거
            </th>
            <th className={thLeaf} style={headTop(2)} rowSpan={2}>
              <BrLabel>
                개거
                <br />
                (m)
              </BrLabel>
            </th>
            <th className={thLeaf} style={headTop(2)} rowSpan={2}>
              <BrLabel>
                측구
                <br />
                (m)
              </BrLabel>
            </th>
          </tr>
          {/* 4단 */}
          <tr>
            <th className={thLeaf} style={headTop(3)}>
              <BrLabel>
                사각형
                <br />
                (m)
              </BrLabel>
            </th>
            <th className={thLeaf} style={headTop(3)}>
              <BrLabel>
                원형
                <br />
                (m)
              </BrLabel>
            </th>
            <th className={thLeaf} style={headTop(3)}>
              <BrLabel>
                사각형
                <br />
                (m)
              </BrLabel>
            </th>
            <th className={thLeaf} style={headTop(3)}>
              <BrLabel>
                원형
                <br />
                (m)
              </BrLabel>
            </th>
          </tr>
          {/* 총계 */}
          <tr>
            <th className={thTotalLabel} style={totalTop}>
              총계
            </th>
            {AREA_COLS.map((c) => {
              const v = columnTotals[c.key] ?? 0
              return (
                <th key={c.key} className={thTotalNum} style={totalTop}>
                  {AREA_CNT_KEYS.has(c.key) ? fmtCnt(v) : fmtLen(v)}
                </th>
              )
            })}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.emdCd}>
              <td className={tdSticky}>{row.emdNm || row.emdCd}</td>
              {AREA_COLS.map((c) => {
                const v = Number(row[c.key]) || 0
                return (
                  <td key={c.key} className={tdNum}>
                    {AREA_CNT_KEYS.has(c.key) ? fmtCnt(v) : fmtLen(v)}
                  </td>
                )
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </PanelShell>
  )
}

export function SwlMopCdeStatsTable({
  rows,
  years,
  pending,
  forModal,
}: PanelProps & { rows: SwlMopCdeRawRow[]; years: string[] }) {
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

  const yearCols = years.length > 0 ? years : []

  const columnTotals = useMemo(() => {
    let total = 0
    const byYear: Record<string, number> = {}
    for (const y of yearCols) byYear[y] = 0
    for (const row of pivoted) {
      total += row.total
      for (const y of yearCols) {
        byYear[y] += row.byYear[y] ?? 0
      }
    }
    return { total, byYear }
  }, [pivoted, yearCols])

  if (pending) return <EmptyOrPending pending label="관종별" />
  if (pivoted.length === 0) return <EmptyOrPending label="관종별" />

  const totalTop = headTop(2)
  const yearGroupLabel = yearCols.length > 0 ? '연도별 연장' : null

  return (
    <PanelShell forModal={forModal}>
      <table className={cn('w-max min-w-full border-collapse', tableText)}>
        <thead>
          <tr>
            <th className={thStickyHead} style={headTop(0)}>
              행정구역
            </th>
            <th className={thLeaf} style={headTop(0)} rowSpan={2}>
              관재질
            </th>
            <th className={thLeaf} style={headTop(0)} rowSpan={2}>
              <BrLabel>
                총계
                <br />
                (m)
              </BrLabel>
            </th>
            {yearGroupLabel ? (
              <th className={thGroup} style={headTop(0)} colSpan={yearCols.length}>
                {yearGroupLabel}
              </th>
            ) : null}
          </tr>
          <tr>
            <th className={thStickyHead} style={headTop(1)}>
              읍면동
            </th>
            {yearCols.map((y) => (
              <th key={y} className={thLeaf} style={headTop(1)}>
                {y}
              </th>
            ))}
          </tr>
          <tr>
            <th className={thTotalLabel} style={totalTop} colSpan={2}>
              총계
            </th>
            <th className={thTotalNum} style={totalTop}>
              {fmtLen(columnTotals.total)}
            </th>
            {yearCols.map((y) => (
              <th key={y} className={thTotalNum} style={totalTop}>
                {fmtLen(columnTotals.byYear[y] ?? 0)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {pivoted.map((row) => (
            <tr key={`${row.emdCd}-${row.mopCde}`}>
              <td className={tdSticky}>{row.emdNm || row.emdCd}</td>
              <td className="whitespace-nowrap border border-border/40 px-2 py-1">{row.mopNm}</td>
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
    </PanelShell>
  )
}

export function SwlStdDipStatsTable({
  rows,
  pending,
  forModal,
}: PanelProps & { rows: SwlStdDipStatRow[] }) {
  const columnTotals = useMemo(() => {
    const acc: Record<string, number> = { total: 0 }
    for (const c of DIP_COLS) acc[c.key] = 0
    for (const row of rows) {
      const total =
        row.roundLt200 +
        row.roundGe200Lt300 +
        row.roundGe300Lt500 +
        row.roundGe500Lt800 +
        row.roundGe800 +
        row.rectLen +
        row.etcLen
      acc.total += total
      for (const c of DIP_COLS) {
        acc[c.key] += Number(row[c.key]) || 0
      }
    }
    return acc
  }, [rows])

  if (pending) return <EmptyOrPending pending label="관경별" />
  if (rows.length === 0) return <EmptyOrPending label="관경별" />

  const totalTop = headTop(2)
  const roundKeys = DIP_COLS.slice(0, 5)

  return (
    <PanelShell forModal={forModal}>
      <table className={cn('w-max min-w-full border-collapse', tableText)}>
        <thead>
          <tr>
            <th className={thStickyHead} style={headTop(0)}>
              행정구역
            </th>
            <th className={thLeaf} style={headTop(0)} rowSpan={2}>
              관재질
            </th>
            <th className={thLeaf} style={headTop(0)} rowSpan={2}>
              <BrLabel>
                총계
                <br />
                (m)
              </BrLabel>
            </th>
            <th className={thGroup} style={headTop(0)} colSpan={5}>
              <BrLabel>
                원형
                <br />
                (m)
              </BrLabel>
            </th>
            <th className={thLeaf} style={headTop(0)} rowSpan={2}>
              <BrLabel>
                사각형
                <br />
                (m)
              </BrLabel>
            </th>
            <th className={thLeaf} style={headTop(0)} rowSpan={2}>
              기타
            </th>
          </tr>
          <tr>
            <th className={thStickyHead} style={headTop(1)}>
              읍면동
            </th>
            {ROUND_DIP_HEADERS.map((label) => (
              <th key={label} className={thLeaf} style={headTop(1)}>
                {label}
              </th>
            ))}
          </tr>
          <tr>
            <th className={thTotalLabel} style={totalTop} colSpan={2}>
              총계
            </th>
            <th className={thTotalNum} style={totalTop}>
              {fmtLen(columnTotals.total)}
            </th>
            {roundKeys.map((c) => (
              <th key={c.key} className={thTotalNum} style={totalTop}>
                {fmtLen(columnTotals[c.key] ?? 0)}
              </th>
            ))}
            <th className={thTotalNum} style={totalTop}>
              {fmtLen(columnTotals.rectLen ?? 0)}
            </th>
            <th className={thTotalNum} style={totalTop}>
              {fmtLen(columnTotals.etcLen ?? 0)}
            </th>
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
              <tr key={`${row.emdCd}-${row.mopCde}`}>
                <td className={tdSticky}>{row.emdNm || row.emdCd}</td>
                <td className="whitespace-nowrap border border-border/40 px-2 py-1">{row.mopNm}</td>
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
    </PanelShell>
  )
}

export function SwlManhStatsTable({
  rows,
  pending,
  forModal,
}: PanelProps & { rows: SwlManhStatRow[] }) {
  const columnTotals = useMemo(() => {
    const acc: Record<string, number> = {}
    for (const c of MANH_COLS) acc[c.key] = 0
    for (const row of rows) {
      for (const c of MANH_COLS) {
        acc[c.key] += Number(row[c.key]) || 0
      }
    }
    return acc
  }, [rows])

  if (pending) return <EmptyOrPending pending label="맨홀" />
  if (rows.length === 0) return <EmptyOrPending label="맨홀" />

  const totalTop = headTop(2)

  return (
    <PanelShell forModal={forModal}>
      <table className={cn('w-max min-w-full border-collapse', tableText)}>
        <thead>
          <tr>
            <th className={thStickyHead} style={headTop(0)}>
              행정구역
            </th>
            <th className={thLeaf} style={headTop(0)} rowSpan={2}>
              <BrLabel>
                총계
                <br />
                (개)
              </BrLabel>
            </th>
            <th className={thLeaf} style={headTop(0)} rowSpan={2}>
              <BrLabel>
                합류식
                <br />
                (개)
              </BrLabel>
            </th>
            <th className={cn(thGroup, manhUsuSplit)} style={headTop(0)} colSpan={2}>
              분류식
            </th>
            <th className={thGroup} style={headTop(0)} colSpan={4}>
              맨홀 뚜껑 재질(개)
            </th>
          </tr>
          <tr>
            <th className={thStickyHead} style={headTop(1)}>
              읍면동
            </th>
            <th className={thLeaf} style={headTop(1)}>
              <BrLabel>
                오수
                <br />
                (개)
              </BrLabel>
            </th>
            <th className={cn(thLeaf, manhUsuSplit)} style={headTop(1)}>
              <BrLabel>
                우수
                <br />
                (개)
              </BrLabel>
            </th>
            <th className={thLeaf} style={headTop(1)}>
              주철
            </th>
            <th className={thLeaf} style={headTop(1)}>
              주철(조화)
            </th>
            <th className={thLeaf} style={headTop(1)}>
              콘크리트
            </th>
            <th className={thLeaf} style={headTop(1)}>
              기타
            </th>
          </tr>
          <tr>
            <th className={thTotalLabel} style={totalTop}>
              총계
            </th>
            {MANH_COLS.map((c) => (
              <th
                key={c.key}
                className={cn(thTotalNum, c.key === 'usuManh' && manhUsuSplit)}
                style={totalTop}
              >
                {fmtCnt(columnTotals[c.key] ?? 0)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.emdCd}>
              <td className={tdSticky}>{row.emdNm || row.emdCd}</td>
              {MANH_COLS.map((c) => (
                <td
                  key={c.key}
                  className={cn(tdNum, c.key === 'usuManh' && manhUsuSplit)}
                >
                  {fmtCnt(Number(row[c.key]) || 0)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </PanelShell>
  )
}

/** 그래프·간략 도표 — 지역별 관로 연장 합 */
export function summarizeAreaBars(rows: SwlAreaStatRow[]) {
  return rows.map((r) => ({
    label: r.emdNm || r.emdCd,
    meters: r.hapLen + r.osuLen + r.usuLen,
  }))
}

/** 지역별 그래프 — 지역별 합류식·오수관로·우수관로 연장. 세 연장이 모두 0인 지역은 제외 */
export function summarizeAreaPipeBars(rows: SwlAreaStatRow[]) {
  return rows
    .map((r) => ({
      label: r.emdNm || r.emdCd,
      hap: Number(r.hapLen) || 0,
      osu: Number(r.osuLen) || 0,
      usu: Number(r.usuLen) || 0,
    }))
    .filter((r) => r.hap + r.osu + r.usu > 0)
}

/** 그래프·간략 도표 — 관재질별 연장 합 */
export function summarizeMopBars(rows: SwlMopCdeRawRow[]) {
  const map = new Map<string, { label: string; meters: number }>()
  for (const r of rows) {
    const cur = map.get(r.mopCde) ?? { label: r.mopNm || r.mopCde, meters: 0 }
    cur.meters += r.bycLen
    map.set(r.mopCde, cur)
  }
  return [...map.values()].sort((a, b) => b.meters - a.meters)
}

/** 그래프·간략 도표 — 관경 밴드 합 */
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

/** 맨홀 그래프 — 읍면동별 합류식·오수·우수 (검색 조건 반영 수치) */
export function summarizeManhBars(rows: SwlManhStatRow[]) {
  return rows
    .map((r) => ({
      label: r.emdNm || r.emdCd,
      hap: r.hapManh || 0,
      osu: r.osuManh || 0,
      usu: r.usuManh || 0,
    }))
    .filter((r) => r.hap + r.osu + r.usu > 0)
}

/** 맨홀 간략 도표 — 전체 합계 열 */
export function summarizeManhBrief(rows: SwlManhStatRow[]) {
  const acc: Record<string, number> = {}
  for (const c of MANH_COLS) acc[c.key] = 0
  for (const r of rows) {
    for (const c of MANH_COLS) {
      acc[c.key] += Number(r[c.key]) || 0
    }
  }
  return MANH_COLS.map((c) => ({
    label: c.label,
    meters: acc[c.key] ?? 0,
  }))
}
