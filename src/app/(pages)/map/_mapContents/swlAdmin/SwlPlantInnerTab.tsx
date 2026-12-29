'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { cn } from '@/lib/utils'
import { useMapContext } from '../../_mapComponents/MapContext'
import { FloatingChrome } from '../wtlAdmin/facility/WtlFacilityRelatedDetailFloating'
import type { RelatedChildModalPlacement } from '../layerClickDetail/relatedChildModalPlacement'
import {
  Attr,
  EQUIP_DETAIL_WIDTH_PX,
  overPanelCenter,
  SelectedRowAccent,
  SELECTED_ROW_ACCENT,
  SELECTED_ROW_NO_BORDER,
} from './SwlAssetTabs'
import { swlPlantInnerEquipment, type SwlInnerEquip, type SwlInnerHistory } from './swlPlantInnerSample'

function statusClass(status: string) {
  if (status === '가동') return 'text-emerald-700'
  if (status === '정지') return 'text-slate-500'
  if (status === '점검') return 'text-amber-700'
  return 'text-foreground'
}

type Props = {
  kind: 'plant' | 'pump'
  /** 시설 관리번호·ogc_fid 등 (같은 시설이면 같은 예시) */
  facilityKey: string
  builtYear?: string | null
}

/** 시설관리 상세 — 하수처리장·펌프장 내부시설 탭 (예시 자료) */
export function SwlPlantInnerTab({ kind, facilityKey, builtYear }: Props) {
  const items = useMemo(
    () => swlPlantInnerEquipment(kind, facilityKey, builtYear),
    [kind, facilityKey, builtYear]
  )
  const processes = useMemo(() => [...new Set(items.map((i) => i.process))], [items])
  const [proc, setProc] = useState<string | null>(null)
  const [sel, setSel] = useState<SwlInnerEquip | null>(null)
  /** 내부시설 상세 플로팅 — 처리장 설비 탭과 같은 껍데기, 상세 패널 위에 겹쳐 화면 가운데에 띄움 */
  const [selAnchor, setSelAnchor] = useState<RelatedChildModalPlacement | null>(null)
  const [selCollapsed, setSelCollapsed] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)
  const mapContext = useMapContext()
  const openDetail = (it: SwlInnerEquip) => {
    const host = rootRef.current?.closest('[data-map-side-list-panel]')
    const rect = host?.getBoundingClientRect()
    setSelAnchor(
      overPanelCenter(rect && rect.width > 0 && rect.height > 0 ? rect : { left: 0, width: window.innerWidth })
    )
    setSel(it)
  }

  useEffect(() => {
    setProc(null)
    setSel(null)
  }, [facilityKey])


  const rows = proc ? items.filter((i) => i.process === proc) : items
  const running = items.filter((i) => i.status === '가동').length

  return (
    <div ref={rootRef} className="flex h-full min-h-0 flex-col overflow-hidden">
      <div className="flex shrink-0 flex-wrap items-center gap-1 border-b border-border px-2 py-1">
        {[null, ...processes].map((p) => (
          <button
            key={p ?? 'all'}
            type="button"
            aria-pressed={proc === p}
            className={cn(
              'rounded border px-1.5 text-[11px] leading-5',
              proc === p
                ? 'border-primary bg-primary text-primary-foreground'
                : 'border-border bg-background text-foreground hover:bg-primary/5'
            )}
            onClick={() => setProc(p)}
          >
            {p ?? '전체'}
          </button>
        ))}
        <span className="ml-auto text-[11px] text-muted-foreground">
          {items.length}대 · 가동 {running}
        </span>
      </div>
      <div className="min-h-0 flex-1 overflow-auto">
        <table className="w-full table-fixed border-collapse text-left text-[12px]">
          <thead className="sticky top-0 bg-muted">
            <tr className="border-b border-border">
              <th className="w-[17%] px-2 py-1 font-medium text-muted-foreground">공정</th>
              <th className="px-2 py-1 font-medium text-muted-foreground">설비명</th>
              <th className="w-[26%] px-2 py-1 font-medium text-muted-foreground">용량</th>
              <th className="w-[12%] px-2 py-1 font-medium text-muted-foreground">상태</th>
              <th className="w-[22%] px-2 py-1 font-medium text-muted-foreground">최근점검</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((it) => (
              <tr
                key={it.id}
                className={cn(
                  'cursor-pointer border-b border-border hover:bg-primary/5',
                  sel?.id === it.id && 'standard-list-row-selected'
                )}
                style={sel?.id === it.id ? SELECTED_ROW_NO_BORDER : undefined}
                onClick={() => openDetail(it)}
              >
                <td
                  className="truncate px-2 py-1.5 text-muted-foreground"
                  style={sel?.id === it.id ? SELECTED_ROW_ACCENT : undefined}
                >
                  {sel?.id === it.id ? <SelectedRowAccent /> : null}
                  {it.process}
                </td>
                <td className="truncate px-2 py-1.5 text-foreground" title={it.name}>
                  {it.name}
                </td>
                <td className="truncate px-2 py-1.5 text-foreground" title={it.capacity}>
                  {it.capacity}
                </td>
                <td className={cn('px-2 py-1.5', statusClass(it.status))}>{it.status}</td>
                <td className="px-2 py-1.5 tabular-nums text-muted-foreground">{it.lastCheck}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {sel ? (
        <FloatingChrome
          key={sel.id}
          title={sel.process}
          subtitle={sel.name}
          onClose={() => setSel(null)}
          stackOffset={0}
          left={(mapContext?.mapPaddingLeft ?? 0) + 20}
          anchorPosition={selAnchor}
          zLayer="detailRelated"
          width={`min(${EQUIP_DETAIL_WIDTH_PX}px, calc(100vw - 2rem))`}
          collapsed={selCollapsed}
          onToggleCollapsed={() => setSelCollapsed((v) => !v)}
        >
          <InnerDetail equip={sel} />
        </FloatingChrome>
      ) : null}
    </div>
  )
}

function History({ rows, empty }: { rows: SwlInnerHistory[]; empty: string }) {
  if (rows.length === 0) return <p className="px-3 py-3 text-center text-[12px] text-muted-foreground">{empty}</p>
  return (
    <table className="w-full table-fixed border-collapse text-left text-[12px]">
      <tbody>
        {rows.map((r, i) => (
          <tr key={`${r.date}-${i}`} className="border-b border-border">
            <td className="w-[26%] px-2 py-1 tabular-nums text-foreground">{r.date}</td>
            <td className="truncate px-2 py-1 text-foreground">{r.title}</td>
            <td className="w-[26%] truncate px-2 py-1 text-muted-foreground">{r.party}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

function InnerDetail({ equip }: { equip: SwlInnerEquip }) {
  const [tab, setTab] = useState<'spec' | 'maint' | 'inspect' | 'contract'>('spec')
  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden">
      {/* 탭 — 처리장 설비 상세와 같은 높이·글자 */}
      <div className="flex shrink-0 overflow-x-auto border-b border-border px-2">
        {(
          [
            { id: 'spec', label: '제원' },
            { id: 'maint', label: `유지보수 ${equip.maintenance.length}` },
            { id: 'inspect', label: `정기점검 ${equip.inspection.length}` },
            { id: 'contract', label: `계약 ${equip.contracts.length}` },
          ] as const
        ).map((t) => (
          <button
            key={t.id}
            type="button"
            className={cn(
              'inline-flex h-9 w-22 shrink-0 cursor-pointer items-center justify-center gap-1 border-b-2 px-2 text-[11px] font-medium',
              tab === t.id
                ? 'border-primary bg-primary/5 text-primary'
                : 'border-transparent text-muted-foreground hover:bg-muted/50 hover:text-foreground'
            )}
            onClick={() => setTab(t.id)}
          >
            <span className="truncate">{t.label}</span>
          </button>
        ))}
      </div>
      <div className="standard-detail-scroll">
        {tab === 'spec' && (
          <Attr
            items={[
              ['설비명', equip.name],
              ['구분', equip.kind],
              ['형식', equip.form],
              ['용량', equip.capacity],
              ['제작사', equip.maker],
              ['설치연도', equip.installYear],
              ['최근점검', equip.lastCheck],
              [
                '상태',
                <span key="st" className={statusClass(equip.status)}>
                  {equip.status}
                </span>,
              ],
            ]}
          />
        )}
        {tab !== 'spec' && (
          <div className="-mx-3 -my-2">
            {tab === 'maint' && <History rows={equip.maintenance} empty="유지보수 이력이 없습니다." />}
            {tab === 'inspect' && <History rows={equip.inspection} empty="정기점검 이력이 없습니다." />}
            {tab === 'contract' && <History rows={equip.contracts} empty="계약 정보가 없습니다." />}
          </div>
        )}
      </div>
    </div>
  )
}
