'use client'

import { useEffect, useMemo, useState } from 'react'
import { ChevronLeft } from 'lucide-react'
import { cn } from '@/lib/utils'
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

  useEffect(() => {
    setProc(null)
    setSel(null)
  }, [facilityKey])

  if (sel) return <InnerDetail equip={sel} onBack={() => setSel(null)} />

  const rows = proc ? items.filter((i) => i.process === proc) : items
  const running = items.filter((i) => i.status === '가동').length

  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden">
      <div className="flex shrink-0 flex-wrap items-center gap-1 border-b border-border px-2 py-1">
        {[null, ...processes].map((p) => (
          <button
            key={p ?? 'all'}
            type="button"
            aria-pressed={proc === p}
            className={cn(
              'rounded border px-1.5 text-[10px] leading-5',
              proc === p
                ? 'border-primary bg-primary text-primary-foreground'
                : 'border-border bg-background text-foreground hover:bg-primary/5'
            )}
            onClick={() => setProc(p)}
          >
            {p ?? '전체'}
          </button>
        ))}
        <span className="ml-auto text-[10px] text-muted-foreground">
          {items.length}대 · 가동 {running}
        </span>
      </div>
      <div className="min-h-0 flex-1 overflow-auto">
        <table className="w-full table-fixed border-collapse text-left text-[11px]">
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
                className="cursor-pointer border-b border-border hover:bg-primary/5"
                onClick={() => setSel(it)}
              >
                <td className="truncate px-2 py-1.5 text-muted-foreground">{it.process}</td>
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
    </div>
  )
}

function History({ rows, empty }: { rows: SwlInnerHistory[]; empty: string }) {
  if (rows.length === 0) return <p className="px-3 py-3 text-center text-[11px] text-muted-foreground">{empty}</p>
  return (
    <table className="w-full table-fixed border-collapse text-left text-[11px]">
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

function InnerDetail({ equip, onBack }: { equip: SwlInnerEquip; onBack: () => void }) {
  const [tab, setTab] = useState<'spec' | 'maint' | 'inspect' | 'contract'>('spec')
  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden">
      <div className="flex shrink-0 items-center gap-1 border-b border-border px-1.5 py-1">
        <button
          type="button"
          className="inline-flex h-6 items-center rounded px-1 text-[11px] text-muted-foreground hover:bg-muted hover:text-foreground"
          onClick={onBack}
        >
          <ChevronLeft className="h-3.5 w-3.5" aria-hidden />
          목록
        </button>
        <span className="min-w-0 flex-1 truncate text-[11px] font-semibold text-foreground">
          {equip.process} · {equip.name}
        </span>
        <span className={cn('text-[11px]', statusClass(equip.status))}>{equip.status}</span>
      </div>
      <div className="flex shrink-0 border-b border-border">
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
              'flex-1 py-1 text-center text-[11px] font-medium',
              tab === t.id
                ? 'border-b-2 border-primary bg-primary/5 text-primary'
                : 'text-muted-foreground hover:text-foreground'
            )}
            onClick={() => setTab(t.id)}
          >
            {t.label}
          </button>
        ))}
      </div>
      <div className="min-h-0 flex-1 overflow-auto">
        {tab === 'spec' && (
          <div className="standard-detail-attr-table">
            {[
              ['설비명', equip.name],
              ['구분', equip.kind],
              ['형식', equip.form],
              ['용량', equip.capacity],
              ['제작사', equip.maker],
              ['설치연도', equip.installYear],
              ['최근점검', equip.lastCheck],
            ].map(([k, v]) => (
              <div key={k} className="contents">
                <div className="standard-detail-attr-label standard-detail-attr-cell-border">{k}</div>
                <div className="standard-detail-attr-value standard-detail-attr-cell-border text-foreground">{v}</div>
              </div>
            ))}
          </div>
        )}
        {tab === 'maint' && <History rows={equip.maintenance} empty="유지보수 이력이 없습니다." />}
        {tab === 'inspect' && <History rows={equip.inspection} empty="정기점검 이력이 없습니다." />}
        {tab === 'contract' && <History rows={equip.contracts} empty="계약 정보가 없습니다." />}
      </div>
    </div>
  )
}
