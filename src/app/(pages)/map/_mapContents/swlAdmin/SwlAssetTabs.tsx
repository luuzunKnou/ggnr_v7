'use client'

/**
 * 하수행정 시안 — 시설관리(처리장)·설비관리(처리장 설비) 상세 탭.
 * 자료는 의성 하수도 자산관리 시스템 등록양식(assetMock). 저장 없음.
 */
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { ChevronLeft } from 'lucide-react'
import { cn } from '@/lib/utils'
import {
  SWL_EQUIP_TYPES,
  loadSwlAssets,
  swlAssetDiag,
  swlAssetNum,
  swlAssetOverLife,
  swlAssetsOfPlant,
  swlAssetsSync,
  swlDiagScore,
  swlEquipAssetsOfPlant,
  swlEquipTypeOfTable,
  swlPlantDiagInfo,
  swlPlantShortName,
  type SwlAsset,
  type SwlAssetDiag,
  type SwlAssetValue,
} from '@/lib/swlMock/assetMock'

const PLANT_TABS = [
  { id: 'swlA:site', label: '부지' },
  { id: 'swlA:bld', label: '건물' },
  { id: 'swlA:str', label: '구축물' },
  { id: 'swlA:proc', label: '공정' },
  { id: 'swlA:eq', label: '설비' },
  { id: 'swlA:dhist', label: '기술진단 이력' },
] as const

/** 상세 패널에 붙일 탭 (처리장 6개, 처리장 설비 1개) */
export function swlAssetTabsForTable(table: string): { id: string; label: string }[] {
  const t = String(table ?? '').trim().toLowerCase()
  if (t === 'swl_dran_ps') return [...PLANT_TABS]
  if (swlEquipTypeOfTable(t)) return [{ id: 'swlA:diag', label: '기술진단' }]
  return []
}

export function isSwlAssetTab(id: string): boolean {
  return String(id ?? '').startsWith('swlA:')
}

function useSwlAssetsReady(): boolean {
  const [ready, setReady] = useState(() => swlAssetsSync() != null)
  useEffect(() => {
    if (ready) return
    let alive = true
    void loadSwlAssets().then(() => {
      if (alive) setReady(true)
    })
    return () => {
      alive = false
    }
  }, [ready])
  return ready
}

function txt(v: SwlAssetValue | undefined | unknown): string {
  if (v == null || v === '') return '-'
  return String(v)
}

function won(v: SwlAssetValue | undefined): string {
  const n = swlAssetNum(v)
  return n == null ? '-' : `${n.toLocaleString('ko-KR')}원`
}

function hash(s: string): number {
  let h = 2166136261
  for (let i = 0; i < s.length; i += 1) h = Math.imul(h ^ s.charCodeAt(i), 16777619)
  return h >>> 0
}

function Empty({ text }: { text: string }) {
  return <p className="px-3 py-4 text-center text-[11px] text-muted-foreground">{text}</p>
}

function Table({
  head,
  rows,
  widths,
  onRow,
}: {
  head: string[]
  rows: ReactNode[][]
  widths?: (string | undefined)[]
  onRow?: (i: number) => void
}) {
  return (
    <table className="w-full table-fixed border-collapse text-left text-[11px]">
      <thead className="sticky top-0 z-[1] bg-muted">
        <tr className="border-b border-border">
          {head.map((h, i) => (
            <th key={h} className={cn('px-2 py-1 font-medium text-muted-foreground', widths?.[i])}>
              {h}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((r, i) => (
          <tr
            key={i}
            className={cn('border-b border-border', onRow && 'cursor-pointer hover:bg-primary/5')}
            onClick={onRow ? () => onRow(i) : undefined}
          >
            {r.map((c, j) => (
              <td
                key={j}
                className="truncate px-2 py-1.5 text-foreground"
                title={typeof c === 'string' ? c : undefined}
              >
                {c}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  )
}

function Attr({ items }: { items: [string, ReactNode][] }) {
  return (
    <div className="standard-detail-attr-table">
      {items.map(([k, v]) => (
        <div key={k} className="contents">
          <div className="standard-detail-attr-label standard-detail-attr-cell-border">{k}</div>
          <div className="standard-detail-attr-value standard-detail-attr-cell-border text-foreground">{v}</div>
        </div>
      ))}
    </div>
  )
}

function Chips({
  items,
  value,
  onChange,
  right,
}: {
  items: { key: string; label: string }[]
  value: string | null
  onChange: (v: string | null) => void
  right?: ReactNode
}) {
  return (
    <div className="flex shrink-0 flex-wrap items-center gap-1 border-b border-border px-2 py-1">
      {[{ key: '', label: '전체' }, ...items].map((it) => {
        const on = (value ?? '') === it.key
        return (
          <button
            key={it.key || 'all'}
            type="button"
            aria-pressed={on}
            className={cn(
              'rounded border px-1.5 text-[10px] leading-5',
              on
                ? 'border-primary bg-primary text-primary-foreground'
                : 'border-border bg-background text-foreground hover:bg-primary/5'
            )}
            onClick={() => onChange(it.key || null)}
          >
            {it.label}
          </button>
        )
      })}
      {right ? <span className="ml-auto text-[10px] text-muted-foreground">{right}</span> : null}
    </div>
  )
}

function LifeBadge({ a }: { a: SwlAsset }) {
  const over = swlAssetOverLife(a)
  return <span className={over ? 'text-red-600' : 'text-emerald-700'}>{over ? '경과' : '정상'}</span>
}

/* ───────── 처리장 탭 ───────── */

const LAND_JIMOK = ['잡종지', '공장용지', '대']

function SiteTab({ plant, record }: { plant: string; record: Record<string, unknown> }) {
  const lands = swlAssetsOfPlant(plant, ['토지'])
  const area = Number(record['부지면적(㎡)']) || null
  const emd = String(record['행정읍/면/동'] ?? '')
  const h = hash(plant)
  // 양식에 토지가 없거나 칸이 비면 목업 값으로 채운다
  const mockMain = 100 + (h % 800)
  const base: [string, string, string, string, string, string][] = (lands.length ? lands : [null]).map((a, i) => [
    a ? txt(a.f['자산명']) : '처리시설 부지',
    a?.f['소재지'] ? txt(a.f['소재지']) : `경상북도 의성군 ${emd}`,
    a?.f['본번'] ? `${txt(a.f['본번'])}${a.f['부번'] ? `-${txt(a.f['부번'])}` : ''}` : `${mockMain + i}`,
    a?.f['지목'] ? txt(a.f['지목']) : LAND_JIMOK[h % LAND_JIMOK.length],
    a?.f['지적'] ? `${txt(a.f['지적'])}㎡` : area ? `${area.toLocaleString('ko-KR')}㎡` : '-',
    a?.f['소유권자'] ? txt(a.f['소유권자']) : '의성군',
  ])
  return (
    <div className="min-h-0 flex-1 overflow-auto">
      <Table
        head={['자산명', '소재지', '지번', '지목', '면적', '소유권자']}
        widths={['w-[18%]', undefined, 'w-[11%]', 'w-[11%]', 'w-[14%]', 'w-[12%]']}
        rows={base}
      />
      {lands.length > 0 ? (
        <div className="px-2 py-1 text-[10px] text-muted-foreground">
          토지 자산 {lands.length}건 · 취득일 {lands.map((a) => txt(a.f['설치일자'])).join(', ')}
        </div>
      ) : null}
    </div>
  )
}

function BuildingTab({ plant, type }: { plant: string; type: '건물' | '구축물' }) {
  const list = swlAssetsOfPlant(plant, [type])
  const [fn, setFn] = useState<string | null>(null)
  const fns = useMemo(() => [...new Set(list.map((a) => txt(a.f['세부기능'])))], [list])
  if (list.length === 0) return <Empty text={`등록된 ${type}이(가) 없습니다.`} />
  const rows = fn ? list.filter((a) => txt(a.f['세부기능']) === fn) : list
  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden">
      <Chips
        items={fns.map((f) => ({ key: f, label: f }))}
        value={fn}
        onChange={setFn}
        right={`${list.length}건`}
      />
      <div className="min-h-0 flex-1 overflow-auto">
        <Table
          head={['자산명', '세부기능', '공정 위치', '설치일자', '내용연수', '취득원가', '규격']}
          widths={['w-[22%]', 'w-[12%]', 'w-[16%]', 'w-[13%]', 'w-[9%]', 'w-[14%]', undefined]}
          rows={rows.map((a) => [
            txt(a.f['자산명']),
            txt(a.f['세부기능']),
            txt(a.f['설비위치']),
            txt(a.f['설치일자']),
            a.f['내용연수'] != null ? `${txt(a.f['내용연수'])}년` : '-',
            won(a.f['취득원가']),
            txt(a.f['규격']),
          ])}
        />
      </div>
    </div>
  )
}

function ProcessTab({ plant }: { plant: string }) {
  const all = swlAssetsOfPlant(plant)
  const groups = useMemo(() => {
    const m = new Map<string, Map<string, { n: number; eq: number; over: number }>>()
    for (const a of all) {
      const sub = txt(a.f['세부시스템'])
      const loc = txt(a.f['설비위치'])
      if (!m.has(sub)) m.set(sub, new Map())
      const g = m.get(sub)!
      const cur = g.get(loc) ?? { n: 0, eq: 0, over: 0 }
      cur.n += 1
      if (a.type !== '건물' && a.type !== '구축물' && a.type !== '토지') {
        cur.eq += 1
        if (swlAssetOverLife(a)) cur.over += 1
      }
      g.set(loc, cur)
    }
    return m
  }, [all])
  if (all.length === 0) return <Empty text="등록된 공정이 없습니다." />
  const rows: ReactNode[][] = []
  for (const [sub, g] of groups) {
    let first = true
    for (const [loc, c] of g) {
      rows.push([first ? sub : '', loc, `${c.n}`, `${c.eq}`, c.over ? <span className="text-red-600">{c.over}</span> : '0'])
      first = false
    }
  }
  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden">
      <div className="shrink-0 border-b border-border px-2 py-1 text-[10px] text-muted-foreground">
        처리계통 {groups.size}개 · 공정 위치 {[...groups.values()].reduce((s, g) => s + g.size, 0)}개 · 자산 {all.length}건
      </div>
      <div className="min-h-0 flex-1 overflow-auto">
        <Table
          head={['처리계통', '공정 위치', '자산', '설비', '내용연수 경과']}
          widths={['w-[24%]', undefined, 'w-[11%]', 'w-[11%]', 'w-[18%]']}
          rows={rows}
        />
      </div>
    </div>
  )
}

function EquipTab({ plant }: { plant: string }) {
  const list = swlEquipAssetsOfPlant(plant)
  const [type, setType] = useState<string | null>(null)
  const [sel, setSel] = useState<SwlAsset | null>(null)
  const types = useMemo(
    () => SWL_EQUIP_TYPES.filter((e) => list.some((a) => a.type === e.kor)).map((e) => ({ key: e.kor, label: e.kor })),
    [list]
  )
  if (sel) return <EquipInner asset={sel} onBack={() => setSel(null)} />
  if (list.length === 0) return <Empty text="등록된 설비가 없습니다." />
  const rows = type ? list.filter((a) => a.type === type) : list
  const over = list.filter(swlAssetOverLife).length
  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden">
      <Chips items={types} value={type} onChange={setType} right={`${list.length}대 · 내용연수 경과 ${over}`} />
      <div className="min-h-0 flex-1 overflow-auto">
        <Table
          head={['종류', '자산명', '공정 위치', '설치일자', '내용연수']}
          widths={['w-[18%]', undefined, 'w-[22%]', 'w-[15%]', 'w-[12%]']}
          rows={rows.map((a) => [a.type, txt(a.f['자산명']), txt(a.f['설비위치']), txt(a.f['설치일자']), <LifeBadge key="l" a={a} />])}
          onRow={(i) => setSel(rows[i])}
        />
      </div>
    </div>
  )
}

function EquipInner({ asset, onBack }: { asset: SwlAsset; onBack: () => void }) {
  const [tab, setTab] = useState<'spec' | 'diag'>('spec')
  const diag = swlAssetDiag(asset.plant, String(asset.f['자산Code'] ?? ''))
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
          {asset.type} · {txt(asset.f['자산명'])}
        </span>
        <LifeBadge a={asset} />
      </div>
      <div className="flex shrink-0 border-b border-border">
        {(
          [
            { id: 'spec', label: '제원' },
            { id: 'diag', label: `기술진단 ${diag.length}` },
          ] as const
        ).map((t) => (
          <button
            key={t.id}
            type="button"
            className={cn(
              'flex-1 py-1 text-center text-[11px] font-medium',
              tab === t.id ? 'border-b-2 border-primary bg-primary/5 text-primary' : 'text-muted-foreground hover:text-foreground'
            )}
            onClick={() => setTab(t.id)}
          >
            {t.label}
          </button>
        ))}
      </div>
      <div className="min-h-0 flex-1 overflow-auto">
        {tab === 'spec' ? (
          <Attr
            items={[
              ['자산코드', txt(asset.f['자산Code'])],
              ['처리계통', txt(asset.f['세부시스템'])],
              ['공정 위치', txt(asset.f['설비위치'])],
              ['세부기능', txt(asset.f['세부기능'])],
              ['규격', txt(asset.f['규격'])],
              ['설치일자', txt(asset.f['설치일자'])],
              ['내용연수', asset.f['내용연수'] != null ? `${txt(asset.f['내용연수'])}년` : '-'],
              ['실제사용연수', swlAssetNum(asset.f['실제사용연수']) != null ? `${swlAssetNum(asset.f['실제사용연수'])!.toFixed(1)}년` : '-'],
              ['취득원가', won(asset.f['취득원가'])],
              ['제작업체', txt(asset.f['제작업체명'])],
            ]}
          />
        ) : (
          <DiagList list={diag} />
        )}
      </div>
    </div>
  )
}

function DiagHistTab({ plant }: { plant: string }) {
  const list = swlPlantDiagInfo(plant)
  if (list.length === 0) return <Empty text="기술진단 용역 이력이 없습니다." />
  return (
    <div className="min-h-0 flex-1 overflow-auto">
      <Table
        head={['용역명', '수행기간', '사업금액', '수급사', '비고']}
        widths={[undefined, 'w-[22%]', 'w-[14%]', 'w-[18%]', 'w-[14%]']}
        rows={list.map((d) => [txt(d.name), txt(d.period), txt(d.amount), txt(d.contractor), txt(d.note)])}
      />
    </div>
  )
}

/* ───────── 설비 기술진단 ───────── */

function num(v: SwlAssetValue): string {
  return v == null || v === '' ? '-' : String(v)
}

function DiagCard({ d }: { d: SwlAssetDiag }) {
  const s = swlDiagScore(d)
  const meas = d.meas.filter(([, a, b]) => a != null || b != null)
  return (
    <div className="border-b border-border px-2 py-1.5">
      <div className="flex items-center gap-2 text-[11px]">
        <span className="font-semibold text-foreground">{d.at ? d.at.slice(0, 7) : '진단일 없음'}</span>
        <span className="text-muted-foreground">{d.sheet} 진단표</span>
        <span className="ml-auto tabular-nums text-foreground">
          {s.합계 == null ? (
            '점수 없음'
          ) : (
            <>
              외관 {s.외관 ?? '-'}/40 · 가동 {s.가동 ?? '-'}/40 · 주변 {s.주변 ?? '-'}/20 ·{' '}
              <b className={s.합계 < 70 ? 'text-red-600' : s.합계 < 90 ? 'text-amber-700' : 'text-emerald-700'}>{s.합계}점</b>
            </>
          )}
        </span>
      </div>
      {meas.length > 0 ? (
        <table className="mt-1 w-full table-fixed border-collapse text-left text-[11px]">
          <thead>
            <tr className="text-muted-foreground">
              <th className="w-[40%] px-1 font-medium">측정 항목</th>
              <th className="px-1 font-medium">{d.sheet === '계측기' ? '비교값' : '정격'}</th>
              <th className="px-1 font-medium">{d.sheet === '계측기' ? '측정값' : '실측'}</th>
            </tr>
          </thead>
          <tbody>
            {meas.map(([k, a, b]) => (
              <tr key={k}>
                <td className="truncate px-1 text-foreground">{k}</td>
                <td className="px-1 tabular-nums text-foreground">{num(a)}</td>
                <td className="px-1 tabular-nums text-foreground">{num(b)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : null}
    </div>
  )
}

function DiagList({ list }: { list: SwlAssetDiag[] }) {
  if (list.length === 0) return <Empty text="기술진단 기록이 없습니다." />
  const sorted = [...list].sort((a, b) => String(b.at ?? '').localeCompare(String(a.at ?? '')))
  return (
    <div>
      {sorted.map((d, i) => (
        <DiagCard key={`${d.at}-${i}`} d={d} />
      ))}
    </div>
  )
}

/* ───────── 진입점 ───────── */

type Props = {
  tab: string
  tableName: string
  record: Record<string, unknown>
}

export function SwlAssetTabBody({ tab, tableName, record }: Props) {
  const ready = useSwlAssetsReady()
  if (!ready) return <Empty text="자산 자료를 불러오는 중입니다." />
  const t = String(tableName ?? '').trim().toLowerCase()
  if (t === 'swl_dran_ps') {
    const plant = swlPlantShortName(String(record['하수처리장명'] ?? ''))
    return (
      <div className="flex h-full min-h-0 flex-col overflow-hidden">
        {tab === 'swlA:site' && <SiteTab plant={plant} record={record} />}
        {tab === 'swlA:bld' && <BuildingTab plant={plant} type="건물" />}
        {tab === 'swlA:str' && <BuildingTab plant={plant} type="구축물" />}
        {tab === 'swlA:proc' && <ProcessTab plant={plant} />}
        {tab === 'swlA:eq' && <EquipTab plant={plant} />}
        {tab === 'swlA:dhist' && <DiagHistTab plant={plant} />}
      </div>
    )
  }
  if (tab === 'swlA:diag') {
    const plant = swlPlantShortName(String(record['처리장'] ?? ''))
    const code = String(record['자산코드'] ?? '')
    return (
      <div className="h-full min-h-0 overflow-auto">
        <DiagList list={swlAssetDiag(plant, code)} />
      </div>
    )
  }
  return null
}
