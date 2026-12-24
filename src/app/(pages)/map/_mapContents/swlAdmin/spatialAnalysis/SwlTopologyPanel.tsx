'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Download, RefreshCw } from 'lucide-react'
import { call } from '@/lib/api'
import { cn } from '@/lib/utils'
import type { SwlPipe } from './SwlTracePanel'
import { downloadSwlCsv, useSwlSpatialMap, type SwlMapPaint } from './useSwlSpatialMap'

const KINDS = ['단절', '하류 끊김', '역경사', '방향 오류', '맨홀 누락', '중복'] as const
type Kind = (typeof KINDS)[number]

type Issue = SwlPipe & { kind: Kind; detail: string }

type TopoResult = {
  total: number
  counts: Record<Kind, number>
  issues: Issue[]
  checkedAt: string
}

const KIND_TONE: Record<Kind, string> = {
  단절: 'text-red-700',
  '하류 끊김': 'text-red-700',
  역경사: 'text-orange-700',
  '방향 오류': 'text-orange-700',
  '맨홀 누락': 'text-amber-700',
  중복: 'text-slate-600',
}

const btn =
  'inline-flex h-7 items-center justify-center gap-1 rounded border border-border bg-background px-2.5 text-[11px] font-medium text-foreground hover:bg-muted/60 disabled:opacity-40'

type Props = { active: boolean; mapLeftPx: number }

/** 하수 관망 위상검증 — 전체 관로에서 끊김·역경사·방향·맨홀 누락·중복 검사 (실제 DB) */
export function SwlTopologyPanel({ active, mapLeftPx }: Props) {
  const [result, setResult] = useState<TopoResult | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [kind, setKind] = useState<Kind | null>(null)
  const [focusId, setFocusId] = useState<number | null>(null)
  const [focusGeom, setFocusGeom] = useState<unknown | null>(null)
  const [fitToken, setFitToken] = useState(0)
  const loadedRef = useRef(false)

  const runCheck = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const res = await call('', 'POST', {
        service: 'swlSpatialService',
        action: 'checkSwlTopology',
        params: {},
      })
      setResult((res?.data ?? res) as TopoResult)
    } catch {
      setError('검사하지 못했습니다.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    if (!active || loadedRef.current) return
    loadedRef.current = true
    void runCheck()
  }, [active, runCheck])

  const rows = useMemo(
    () => (result?.issues ?? []).filter((r) => !kind || r.kind === kind),
    [result, kind]
  )

  const paint = useMemo<SwlMapPaint | null>(() => (focusGeom ? { focus: focusGeom } : null), [focusGeom])
  useSwlSpatialMap(active, paint, fitToken, 'focus', mapLeftPx)

  const focus = async (row: Issue) => {
    setFocusId(row.ogcFid)
    try {
      const res = await call('', 'POST', {
        service: 'swlSpatialService',
        action: 'getSwlPipeGeom',
        params: { ogcFid: row.ogcFid },
      })
      setFocusGeom(((res?.data ?? res) as { geom?: unknown })?.geom ?? null)
      setFitToken((n) => n + 1)
    } catch {
      /* ignore */
    }
  }

  const errTotal = result ? KINDS.reduce((a, k) => a + (result.counts[k] ?? 0), 0) : 0

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
      <div className="grid shrink-0 grid-cols-3 gap-1.5 border-b border-border px-3 py-2">
        {KINDS.map((k) => {
          const on = kind === k
          return (
            <button
              key={k}
              type="button"
              aria-pressed={on}
              className={cn(
                'min-w-0 rounded border px-2 py-1.5 text-left',
                on ? 'border-primary bg-primary/10' : 'border-border bg-muted/30 hover:bg-primary/5'
              )}
              onClick={() => setKind(on ? null : k)}
            >
              <div className="truncate text-[10px] text-muted-foreground">{k}</div>
              <div className={cn('text-[12px] font-semibold tabular-nums', KIND_TONE[k])}>
                {result ? (result.counts[k] ?? 0).toLocaleString() : '-'}
              </div>
            </button>
          )
        })}
      </div>

      <div className="min-h-0 flex-1 overflow-auto">
        {loading ? (
          <p className="px-3 py-4 text-center text-[11px] text-muted-foreground">전체 관로를 검사하는 중…</p>
        ) : error ? (
          <p className="px-3 py-4 text-center text-[11px] text-destructive">{error}</p>
        ) : rows.length === 0 ? (
          <p className="px-3 py-4 text-center text-[11px] text-muted-foreground">오류가 없습니다.</p>
        ) : (
          <table className="w-full table-fixed border-collapse text-left text-[11px]">
            <thead className="sticky top-0 bg-muted">
              <tr className="border-b border-border">
                <th className="w-[17%] px-2 py-1 font-medium text-muted-foreground">오류</th>
                <th className="w-[30%] px-2 py-1 font-medium text-muted-foreground">관리번호</th>
                <th className="w-[13%] px-2 py-1 font-medium text-muted-foreground">구분</th>
                <th className="px-2 py-1 font-medium text-muted-foreground">내용</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr
                  key={`${r.kind}-${r.ogcFid}`}
                  className={cn(
                    'cursor-pointer border-b border-border hover:bg-primary/5',
                    focusId === r.ogcFid && 'bg-primary/12 ring-1 ring-inset ring-primary/25'
                  )}
                  onClick={() => void focus(r)}
                >
                  <td className={cn('truncate px-2 py-1.5 font-medium', KIND_TONE[r.kind])}>{r.kind}</td>
                  <td className="truncate px-2 py-1.5">{r.ftrIdn}</td>
                  <td className="truncate px-2 py-1.5">{r.use}</td>
                  <td className="truncate px-2 py-1.5 text-muted-foreground" title={r.detail}>
                    {r.detail}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <div className="flex shrink-0 items-center gap-2 border-t border-border bg-muted/20 px-3 py-1.5">
        <span className="min-w-0 flex-1 truncate text-[11px] text-muted-foreground">
          {result
            ? `관로 ${result.total.toLocaleString()}개 중 오류 ${errTotal.toLocaleString()}건 · 목록 ${rows.length.toLocaleString()}건`
            : ''}
        </span>
        <button type="button" className={btn} disabled={loading} onClick={() => void runCheck()}>
          <RefreshCw className="h-3.5 w-3.5" aria-hidden />
          다시 검사
        </button>
        <button
          type="button"
          className={btn}
          disabled={rows.length === 0}
          onClick={() =>
            downloadSwlCsv(
              `하수_위상검증${kind ? `_${kind}` : ''}.csv`,
              ['오류', '관리번호', '구분', '관경', '연장(m)', '내용'],
              rows.map((r) => [r.kind, r.ftrIdn, r.use, r.dip, r.len, r.detail])
            )
          }
        >
          <Download className="h-3.5 w-3.5" aria-hidden />
          엑셀
        </button>
      </div>
    </div>
  )
}
