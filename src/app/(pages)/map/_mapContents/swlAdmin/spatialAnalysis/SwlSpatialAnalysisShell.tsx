'use client'

import { useEffect, useMemo, useState } from 'react'
import { X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { MapSideListPanel } from '../../../_mapComponents/MapSideListPanel'
import { swlSectionBySerEng, swlTone, type SwlScreen } from '../swlAdminMenu'
import { SwlTopologyPanel } from './SwlTopologyPanel'
import { SwlTracePanel } from './SwlTracePanel'
import { useSwlSpatialBackground } from './useSwlSpatialMap'

const LIST_DEFAULT = 480
const LIST_MIN = 400
const LIST_MAX = 720

/** 상수 공간분석 탭과 짝: 단수구역→영향구역, 누수분석→오접·불명수, 송수경로→흐름추적, 위상검증→위상검증 */
const TABS = ['영향구역', '오접·불명수', '흐름추적', '위상검증'] as const
type Tab = (typeof TABS)[number]

/** 실제 DB 자료가 없는 탭 — 하수행정 시안 예시 화면 */
const MOCK_SCREEN_ID: Partial<Record<Tab, string>> = {
  '오접·불명수': 'sp-misconn',
}

type Props = {
  leftOffsetPx: number
  onTotalWidthChange: (width: number) => void
  onClose: () => void
}

/** 하수 공간분석 — 상수 공간분석 화면과 같은 틀(탭 + 지도 분석) */
export function SwlSpatialAnalysisShell({ leftOffsetPx, onTotalWidthChange, onClose }: Props) {
  const [listWidth, setListWidth] = useState(LIST_DEFAULT)
  const [tab, setTab] = useState<Tab>('영향구역')

  useSwlSpatialBackground()

  useEffect(() => {
    onTotalWidthChange(listWidth)
  }, [listWidth, onTotalWidthChange])

  useEffect(() => {
    return () => onTotalWidthChange(0)
  }, [onTotalWidthChange])

  const mapLeftPx = leftOffsetPx + listWidth

  return (
    <div className="pointer-events-auto flex shrink-0">
      <MapSideListPanel
        width={listWidth}
        minWidth={LIST_MIN}
        maxWidth={LIST_MAX}
        leftOffsetPx={leftOffsetPx}
        onWidthChange={setListWidth}
      >
        <div className="standard-panel-root">
          <div className="standard-panel-header">
            <span className="standard-panel-title">공간분석</span>
            <button type="button" className="standard-panel-close" onClick={onClose} aria-label="닫기">
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
            <div className="standard-filter-section shrink-0 border-b-0">
              <div className="flex border-b border-border">
                {TABS.map((name) => {
                  const on = tab === name
                  return (
                    <button
                      key={name}
                      type="button"
                      className={cn(
                        'h-7 min-w-0 flex-1 truncate border-b-2 -mb-px px-0.5 text-center text-[11px]',
                        on
                          ? 'border-primary font-semibold text-primary'
                          : 'border-transparent text-muted-foreground hover:text-foreground'
                      )}
                      onClick={() => setTab(name)}
                    >
                      {name}
                    </button>
                  )
                })}
              </div>
            </div>
            <div className={cn('flex min-h-0 flex-1 flex-col overflow-hidden', tab !== '영향구역' && 'hidden')}>
              <SwlTracePanel mode="impact" active={tab === '영향구역'} mapLeftPx={mapLeftPx} />
            </div>
            <div className={cn('flex min-h-0 flex-1 flex-col overflow-hidden', tab !== '흐름추적' && 'hidden')}>
              <SwlTracePanel mode="trace" active={tab === '흐름추적'} mapLeftPx={mapLeftPx} />
            </div>
            <div className={cn('flex min-h-0 flex-1 flex-col overflow-hidden', tab !== '위상검증' && 'hidden')}>
              <SwlTopologyPanel active={tab === '위상검증'} mapLeftPx={mapLeftPx} />
            </div>
            {MOCK_SCREEN_ID[tab] ? <SwlMockScreenPanel screenId={MOCK_SCREEN_ID[tab]!} /> : null}
          </div>
        </div>
      </MapSideListPanel>
    </div>
  )
}

function toneClass(text: string) {
  const t = swlTone(text)
  if (t === 'ok') return 'text-emerald-700'
  if (t === 'warn') return 'text-amber-700'
  if (t === 'bad') return 'text-red-700'
  return ''
}

/** 오접·불명수 — 예시 자료(시안) 목록 */
function SwlMockScreenPanel({ screenId }: { screenId: string }) {
  const screen: SwlScreen | null = useMemo(
    () => swlSectionBySerEng('swlSpatialAnalysis')?.screens.find((s) => s.id === screenId) ?? null,
    [screenId]
  )
  const [filter, setFilter] = useState<string | null>(null)
  useEffect(() => setFilter(null), [screenId])
  if (!screen) return <div className="min-h-0 flex-1 bg-muted/20" aria-hidden />
  const col = screen.filterCol ?? -1
  const rows = filter && col >= 0 ? screen.rows.filter((r) => r[col] === filter) : screen.rows

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
      <p className="shrink-0 border-b border-border px-3 py-2 text-[11px] text-muted-foreground">{screen.blurb}</p>
      {screen.kpis && screen.kpis.length > 0 && (
        <div className="grid shrink-0 grid-cols-3 gap-1.5 border-b border-border px-3 py-2">
          {screen.kpis.map((k) => (
            <div key={k.label} className="rounded border border-border bg-muted/30 px-2 py-1.5">
              <div className="text-[10px] text-muted-foreground">{k.label}</div>
              <div className="text-[12px] font-semibold text-foreground">{k.value}</div>
            </div>
          ))}
        </div>
      )}
      {screen.filters && screen.filters.length > 0 && (
        <div className="flex shrink-0 flex-wrap gap-1 border-b border-border px-3 py-1.5">
          {[null, ...screen.filters].map((f) => (
            <button
              key={f ?? 'all'}
              type="button"
              aria-pressed={filter === f}
              className={cn(
                'rounded border px-2 py-0.5 text-[11px]',
                filter === f
                  ? 'border-primary bg-primary text-primary-foreground'
                  : 'border-border bg-background hover:bg-primary/5'
              )}
              onClick={() => setFilter(f)}
            >
              {f ?? '전체'}
            </button>
          ))}
        </div>
      )}
      <div className="min-h-0 flex-1 overflow-auto">
        <table className="w-full table-fixed border-collapse text-left text-[11px]">
          <thead className="sticky top-0 bg-muted">
            <tr className="border-b border-border">
              {screen.columns.map((c) => (
                <th key={c} className="truncate px-2 py-1 font-medium text-muted-foreground">
                  {c}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={i} className="border-b border-border hover:bg-primary/5">
                {r.map((v, j) => (
                  <td key={j} className={cn('truncate px-2 py-1.5', toneClass(v))} title={v}>
                    {v}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="shrink-0 border-t border-border bg-muted/20 px-3 py-1.5 text-[11px] text-muted-foreground">
        {rows.length}건
      </div>
    </div>
  )
}
