'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { Crosshair, Download, Search } from 'lucide-react'
import { call } from '@/lib/api'
import { cn } from '@/lib/utils'
import { downloadSwlCsv, useSwlMapPick, useSwlSpatialMap, type SwlMapPaint } from './useSwlSpatialMap'

export type SwlPipe = {
  ogcFid: number
  ftrIdn: string
  use: string
  dip: string
  len: number
  hjd: string
}

type TraceRow = SwlPipe & { seq: number; cum: number; depth: number }

type Building = {
  ogcFid: number
  ftrIdn: string
  address: string
  owner: string
  dist: number
  lon: number
  lat: number
}

type TraceResult = {
  direction: 'down' | 'up'
  start: SwlPipe
  rows: TraceRow[]
  totalLen: number
  manholes: number
  truncated: boolean
  arrival: { kind: string; name: string; dist: number } | null
  buildings: Building[]
  buildingCount: number
  geom: unknown | null
  startGeom: unknown | null
}

type Props = {
  /** trace: 상·하류 추적 / impact: 막힘·공사 구간 상류 영향 건물 */
  mode: 'trace' | 'impact'
  active: boolean
  mapLeftPx: number
}

function fmtLen(m: number): string {
  if (m >= 1000) return `${(m / 1000).toFixed(2)}km`
  return `${Math.round(m)}m`
}

const btn =
  'inline-flex h-7 items-center justify-center gap-1 rounded border border-border bg-background px-2.5 text-[11px] font-medium text-foreground hover:bg-muted/60 disabled:opacity-40'

export function SwlTracePanel({ mode, active, mapLeftPx }: Props) {
  const [start, setStart] = useState<SwlPipe | null>(null)
  const [direction, setDirection] = useState<'down' | 'up'>(mode === 'impact' ? 'up' : 'down')
  const [picking, setPicking] = useState(false)
  const [keyword, setKeyword] = useState('')
  const [found, setFound] = useState<SwlPipe[] | null>(null)
  const [result, setResult] = useState<TraceResult | null>(null)
  const [loading, setLoading] = useState(false)
  const [notice, setNotice] = useState('')
  const [listTab, setListTab] = useState<'pipes' | 'buildings'>(mode === 'impact' ? 'buildings' : 'pipes')
  const [focusKey, setFocusKey] = useState<string | null>(null)
  const [focusGeom, setFocusGeom] = useState<unknown | null>(null)
  const [fitToken, setFitToken] = useState(0)
  const [fitTarget, setFitTarget] = useState<'path' | 'focus'>('path')

  const withBuildings = mode === 'impact' || direction === 'up'

  const run = useCallback(
    async (pipe: SwlPipe, dir: 'down' | 'up') => {
      setLoading(true)
      setNotice('')
      setFocusKey(null)
      setFocusGeom(null)
      try {
        const res = await call('', 'POST', {
          service: 'swlSpatialService',
          action: 'analyzeSwlTrace',
          params: { ogcFid: pipe.ogcFid, direction: dir, withBuildings: mode === 'impact' || dir === 'up' },
        })
        const body = (res?.data ?? res) as { result?: TraceResult | null; error?: string }
        if (!body?.result) {
          setResult(null)
          setNotice(body?.error || '추적하지 못했습니다.')
          return
        }
        setResult(body.result)
        setFitTarget('path')
        setFitToken((n) => n + 1)
      } catch {
        setResult(null)
        setNotice('추적하지 못했습니다.')
      } finally {
        setLoading(false)
      }
    },
    [mode]
  )

  const choose = useCallback(
    (pipe: SwlPipe) => {
      setStart(pipe)
      setFound(null)
      void run(pipe, direction)
    },
    [direction, run]
  )

  useSwlMapPick(active && picking, (lon, lat) => {
    setPicking(false)
    void (async () => {
      try {
        const res = await call('', 'POST', {
          service: 'swlSpatialService',
          action: 'findSwlPipeAt',
          params: { lon, lat, tolerance: 20 },
        })
        const pipe = ((res?.data ?? res) as { pipe?: SwlPipe | null })?.pipe
        if (!pipe) {
          setNotice('클릭한 곳 20m 안에 하수관거가 없습니다.')
          return
        }
        choose(pipe)
      } catch {
        setNotice('관로를 찾지 못했습니다.')
      }
    })()
  })

  const search = async () => {
    const kw = keyword.trim()
    if (!kw) return
    try {
      const res = await call('', 'POST', {
        service: 'swlSpatialService',
        action: 'searchSwlPipes',
        params: { keyword: kw },
      })
      const pipes = ((res?.data ?? res) as { pipes?: SwlPipe[] })?.pipes ?? []
      setFound(pipes)
      if (pipes.length === 0) setNotice('일치하는 관리번호가 없습니다.')
    } catch {
      setFound([])
    }
  }

  const paint = useMemo<SwlMapPaint | null>(() => {
    if (!result) return null
    return {
      path: result.geom,
      pathColor: result.direction === 'down' ? '#2563eb' : '#f97316',
      start: result.startGeom,
      points: withBuildings ? result.buildings : [],
      focus: focusGeom,
    }
  }, [result, focusGeom, withBuildings])

  useSwlSpatialMap(active, paint, fitToken, fitTarget, mapLeftPx)

  useEffect(() => {
    if (!active) setPicking(false)
  }, [active])

  const focusPipe = async (row: SwlPipe) => {
    const key = `p${row.ogcFid}`
    setFocusKey(key)
    try {
      const res = await call('', 'POST', {
        service: 'swlSpatialService',
        action: 'getSwlPipeGeom',
        params: { ogcFid: row.ogcFid },
      })
      const geom = ((res?.data ?? res) as { geom?: unknown })?.geom ?? null
      setFocusGeom(geom)
      setFitTarget('focus')
      setFitToken((n) => n + 1)
    } catch {
      /* ignore */
    }
  }

  const focusBuilding = (b: Building) => {
    setFocusKey(`b${b.ogcFid}`)
    setFocusGeom({ type: 'Point', coordinates: [b.lon, b.lat] })
    setFitTarget('focus')
    setFitToken((n) => n + 1)
  }

  const exportCsv = () => {
    if (!result) return
    if (listTab === 'buildings') {
      downloadSwlCsv(
        `하수_영향건물_${result.start.ftrIdn}.csv`,
        ['관리번호', '주소', '소유자', '관로와 거리(m)'],
        result.buildings.map((b) => [b.ftrIdn, b.address, b.owner, b.dist])
      )
    } else {
      downloadSwlCsv(
        `하수_${result.direction === 'down' ? '하류' : '상류'}추적_${result.start.ftrIdn}.csv`,
        ['순서', '관리번호', '구분', '관경', '연장(m)', '누적(m)'],
        result.rows.map((r) => [r.seq, r.ftrIdn, r.use, r.dip, r.len, r.cum])
      )
    }
  }

  const showBuildingsTab = !!result && (mode === 'impact' || result.direction === 'up')
  const curTab = showBuildingsTab ? listTab : 'pipes'

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
      <div className="shrink-0 space-y-2 border-b border-border px-3 py-2">
        <div className="flex items-center gap-2">
          <span className="w-14 shrink-0 text-[11px] font-semibold text-foreground">
            {mode === 'impact' ? '막힘 구간' : '시작 관로'}
          </span>
          <span className="min-w-0 flex-1 truncate text-[11px] text-foreground">
            {start ? `${start.ftrIdn} · ${start.use} · D${start.dip || '-'}` : '선택 안 함'}
          </span>
          <button
            type="button"
            className={cn(btn, picking && 'border-primary bg-primary text-primary-foreground hover:bg-primary')}
            aria-pressed={picking}
            onClick={() => setPicking((v) => !v)}
          >
            <Crosshair className="h-3.5 w-3.5" aria-hidden />
            지도에서 선택
          </button>
        </div>
        <div className="flex items-center gap-1.5">
          <input
            className="h-7 min-w-0 flex-1 rounded border border-border bg-background px-2 text-[11px]"
            placeholder="관리번호 (예: PIPE_0000001645)"
            value={keyword}
            onChange={(e) => setKeyword(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void search()
            }}
          />
          <button type="button" className={btn} onClick={() => void search()}>
            <Search className="h-3.5 w-3.5" aria-hidden />
            검색
          </button>
        </div>
        {found && found.length > 0 && (
          <div className="max-h-28 overflow-auto rounded border border-border">
            {found.map((p) => (
              <button
                key={p.ogcFid}
                type="button"
                className="flex w-full items-center gap-2 border-b border-border px-2 py-1 text-left text-[11px] last:border-b-0 hover:bg-primary/5"
                onClick={() => choose(p)}
              >
                <span className="flex-1 truncate">{p.ftrIdn}</span>
                <span className="text-muted-foreground">{p.use}</span>
                <span className="w-12 text-right text-muted-foreground">D{p.dip || '-'}</span>
              </button>
            ))}
          </div>
        )}
        {mode === 'trace' && (
          <div className="flex items-center gap-1.5" role="group" aria-label="추적 방향">
            {(
              [
                { id: 'down', label: '하류 추적 (처리장 방향)' },
                { id: 'up', label: '상류 추적 (집수 구역)' },
              ] as const
            ).map((d) => (
              <button
                key={d.id}
                type="button"
                disabled={loading}
                aria-pressed={direction === d.id}
                className={cn(
                  'h-7 flex-1 rounded border text-[11px] font-medium disabled:opacity-50',
                  direction === d.id
                    ? 'border-primary bg-primary text-primary-foreground'
                    : 'border-border bg-background text-foreground hover:bg-primary/5'
                )}
                onClick={() => {
                  setDirection(d.id)
                  setListTab(d.id === 'up' ? 'buildings' : 'pipes')
                  if (start) void run(start, d.id)
                }}
              >
                {d.label}
              </button>
            ))}
          </div>
        )}
      </div>

      {result && (
        <div className="grid shrink-0 grid-cols-4 gap-1.5 border-b border-border px-3 py-2">
          {[
            { label: '구간', value: `${result.rows.length.toLocaleString()}개${result.truncated ? '+' : ''}` },
            { label: '연장', value: fmtLen(result.totalLen) },
            { label: '통과 맨홀', value: `${result.manholes.toLocaleString()}개` },
            result.direction === 'down' && mode === 'trace'
              ? {
                  label: '도착',
                  value: result.arrival ? result.arrival.name : '연결 끝',
                  hint: result.arrival ? `${result.arrival.kind} · ${result.arrival.dist}m` : '처리시설 없음',
                }
              : { label: '영향 건물', value: `${result.buildingCount.toLocaleString()}동` },
          ].map((k) => (
            <div key={k.label} className="min-w-0 rounded border border-border bg-muted/30 px-2 py-1.5">
              <div className="text-[10px] text-muted-foreground">{k.label}</div>
              <div className="truncate text-[12px] font-semibold text-foreground" title={k.value}>
                {k.value}
              </div>
              {'hint' in k && k.hint ? (
                <div className="truncate text-[10px] text-muted-foreground" title={k.hint}>
                  {k.hint}
                </div>
              ) : null}
            </div>
          ))}
        </div>
      )}

      {showBuildingsTab && (
        <div className="flex shrink-0 border-b border-border">
          {(
            [
              { id: 'buildings', label: `영향 건물 ${result?.buildingCount ?? 0}` },
              { id: 'pipes', label: `관로 ${result?.rows.length ?? 0}` },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              className={cn(
                'flex-1 py-1.5 text-center text-[11px] font-medium',
                listTab === t.id
                  ? 'border-b-2 border-primary bg-primary/5 text-primary'
                  : 'text-muted-foreground hover:text-foreground'
              )}
              onClick={() => setListTab(t.id)}
            >
              {t.label}
            </button>
          ))}
        </div>
      )}

      <div className="min-h-0 flex-1 overflow-auto">
        {loading ? (
          <p className="px-3 py-4 text-center text-[11px] text-muted-foreground">추적하는 중…</p>
        ) : !result ? (
          <p className="px-3 py-4 text-center text-[11px] text-muted-foreground">
            {notice || (mode === 'impact' ? '막힘·공사 구간 관로를 고르세요.' : '시작 관로를 고르세요.')}
          </p>
        ) : curTab === 'buildings' ? (
          result.buildings.length === 0 ? (
            <p className="px-3 py-4 text-center text-[11px] text-muted-foreground">관로 30m 안 배수설비가 없습니다.</p>
          ) : (
            <table className="w-full table-fixed border-collapse text-left text-[11px]">
              <thead className="sticky top-0 bg-muted">
                <tr className="border-b border-border">
                  <th className="w-[30%] px-2 py-1 font-medium text-muted-foreground">관리번호</th>
                  <th className="px-2 py-1 font-medium text-muted-foreground">주소</th>
                  <th className="w-[16%] px-2 py-1 font-medium text-muted-foreground">소유자</th>
                  <th className="w-[13%] px-2 py-1 text-right font-medium text-muted-foreground">거리</th>
                </tr>
              </thead>
              <tbody>
                {result.buildings.map((b) => (
                  <tr
                    key={b.ogcFid}
                    className={cn(
                      'cursor-pointer border-b border-border hover:bg-primary/5',
                      focusKey === `b${b.ogcFid}` && 'bg-primary/12 ring-1 ring-inset ring-primary/25'
                    )}
                    onClick={() => focusBuilding(b)}
                  >
                    <td className="truncate px-2 py-1.5">{b.ftrIdn || b.ogcFid}</td>
                    <td className="truncate px-2 py-1.5" title={b.address}>
                      {b.address || '-'}
                    </td>
                    <td className="truncate px-2 py-1.5 text-muted-foreground">{b.owner || '-'}</td>
                    <td className="px-2 py-1.5 text-right tabular-nums text-muted-foreground">{b.dist}m</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )
        ) : (
          <table className="w-full table-fixed border-collapse text-left text-[11px]">
            <thead className="sticky top-0 bg-muted">
              <tr className="border-b border-border">
                <th className="w-[11%] px-2 py-1 font-medium text-muted-foreground">순서</th>
                <th className="px-2 py-1 font-medium text-muted-foreground">관리번호</th>
                <th className="w-[15%] px-2 py-1 font-medium text-muted-foreground">구분</th>
                <th className="w-[12%] px-2 py-1 font-medium text-muted-foreground">관경</th>
                <th className="w-[14%] px-2 py-1 text-right font-medium text-muted-foreground">연장</th>
                <th className="w-[15%] px-2 py-1 text-right font-medium text-muted-foreground">누적</th>
              </tr>
            </thead>
            <tbody>
              {result.rows.map((r) => (
                <tr
                  key={r.ogcFid}
                  className={cn(
                    'cursor-pointer border-b border-border hover:bg-primary/5',
                    r.ogcFid === result.start.ogcFid && 'font-semibold text-red-700',
                    focusKey === `p${r.ogcFid}` && 'bg-primary/12 ring-1 ring-inset ring-primary/25'
                  )}
                  onClick={() => void focusPipe(r)}
                >
                  <td className="px-2 py-1.5 tabular-nums">{r.seq}</td>
                  <td className="truncate px-2 py-1.5">{r.ftrIdn}</td>
                  <td className="truncate px-2 py-1.5">{r.use}</td>
                  <td className="px-2 py-1.5 tabular-nums">{r.dip || '-'}</td>
                  <td className="px-2 py-1.5 text-right tabular-nums">{r.len}</td>
                  <td className="px-2 py-1.5 text-right tabular-nums">{r.cum}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <div className="flex shrink-0 items-center gap-2 border-t border-border bg-muted/20 px-3 py-1.5">
        <span className="min-w-0 flex-1 truncate text-[11px] text-muted-foreground">
          {result
            ? `${result.start.ftrIdn}에서 ${result.direction === 'down' ? '하류' : '상류'} ${result.rows.length.toLocaleString()}구간${
                result.truncated ? ' (4,000구간에서 멈춤)' : ''
              }`
            : notice}
        </span>
        <button type="button" className={btn} disabled={!result || loading} onClick={exportCsv}>
          <Download className="h-3.5 w-3.5" aria-hidden />
          엑셀
        </button>
      </div>
    </div>
  )
}
