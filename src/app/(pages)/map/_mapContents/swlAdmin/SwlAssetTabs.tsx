'use client'

/**
 * 하수행정 시안 — 시설관리(처리장)·설비관리(처리장 설비) 상세 탭.
 * 자료는 의성 하수도 자산관리 시스템 등록양식(assetMock). 저장 없음.
 */
import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { ArrowDown, ArrowUp, ArrowUpDown, ChevronDown, ChevronRight } from 'lucide-react'
import { cn } from '@/lib/utils'
import { useMapContext } from '../../_mapComponents/MapContext'
import { FloatingChrome } from '../wtlAdmin/facility/WtlFacilityRelatedDetailFloating'
import type { RelatedChildModalPlacement } from '../layerClickDetail/relatedChildModalPlacement'
/** 설비 상세 플로팅 너비 — 관망조회 시설상세(LayerClickDetailFloating DETAIL_WIDTH)와 같음 */
const EQUIP_DETAIL_WIDTH_PX = 640
import {
  SWL_EQUIP_SYS_ORDER,
  SWL_EQUIP_TYPES,
  SWL_PLANTS,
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
  swlPlantOfRecord,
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

type SortState = { col: number; dir: 'asc' | 'desc' } | null
type CellAlign = 'left' | 'center' | 'right'
const ALIGN_CLASS: Record<CellAlign, string> = { left: 'text-left', center: 'text-center', right: 'text-right' }
const ALIGN_JUSTIFY: Record<CellAlign, string> = { left: 'justify-start', center: 'justify-center', right: 'justify-end' }
function Table({
  head,
  rows,
  widths,
  aligns,
  onRow,
  selectedIndex,
  sort,
  onSort,
}: {
  head: string[]
  rows: ReactNode[][]
  widths?: (string | undefined)[]
  /** 열별 정렬 (머리글·칸 같이). 없으면 왼쪽 */
  aligns?: (CellAlign | undefined)[]
  onRow?: (i: number) => void
  /** 강조할 행 번호 (rows 기준) */
  selectedIndex?: number
  /** 지정하면 머리글을 눌러 정렬 (오름 → 내림 → 해제) */
  sort?: SortState
  onSort?: (next: SortState) => void
}) {
  return (
    <table className="w-full table-fixed border-collapse text-left text-[12px]">
      <thead className="sticky top-0 z-[1] bg-muted">
        <tr className="border-b border-border">
          {head.map((h, i) => {
            if (!onSort) {
              return (
                <th
                  key={h}
                  className={cn('px-2 py-1 font-medium text-muted-foreground', widths?.[i], aligns?.[i] && ALIGN_CLASS[aligns[i]!])}
                >
                  {h}
                </th>
              )
            }
            const dir = sort?.col === i ? sort.dir : null
            const Icon = dir === 'asc' ? ArrowUp : dir === 'desc' ? ArrowDown : ArrowUpDown
            return (
              <th
                key={h}
                aria-sort={dir === 'asc' ? 'ascending' : dir === 'desc' ? 'descending' : 'none'}
                className={cn('p-0 font-medium', widths?.[i], aligns?.[i] && ALIGN_CLASS[aligns[i]!])}
              >
                <button
                  type="button"
                  className={cn(
                    'flex w-full cursor-pointer items-center gap-0.5 px-2 py-1 text-left hover:text-foreground',
                    aligns?.[i] && ALIGN_JUSTIFY[aligns[i]!],
                    dir ? 'text-foreground' : 'text-muted-foreground'
                  )}
                  onClick={() =>
                    onSort(dir === null ? { col: i, dir: 'asc' } : dir === 'asc' ? { col: i, dir: 'desc' } : null)
                  }
                >
                  <span className="truncate">{h}</span>
                  <Icon className={cn('h-3 w-3 shrink-0', dir ? 'opacity-100' : 'opacity-40')} aria-hidden />
                </button>
              </th>
            )
          })}
        </tr>
      </thead>
      <tbody>
        {rows.map((r, i) => (
          <tr
            key={i}
            aria-selected={selectedIndex === i || undefined}
            className={cn(
              'border-b border-border',
              onRow && 'cursor-pointer hover:bg-primary/5',
              selectedIndex === i && 'standard-list-row-selected'
            )}
            onClick={onRow ? () => onRow(i) : undefined}
          >
            {r.map((c, j) => (
              <td
                key={j}
                className={cn('truncate px-2 py-1.5 text-foreground', aligns?.[j] && ALIGN_CLASS[aligns[j]!])}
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

/** 속성 표 — 관망조회 시설상세와 같은 table 형식, 한 줄에 두 항목 (홀수면 마지막은 한 줄 전체) */
function Attr({ items }: { items: [string, ReactNode][] }) {
  const pairs: [string, ReactNode][][] = []
  for (let i = 0; i < items.length; i += 2) pairs.push(items.slice(i, i + 2))
  return (
    <table className="standard-detail-attr-table">
      <tbody>
        {pairs.map((pair) => (
          <tr key={pair[0][0]}>
            {pair.map(([k, v]) => (
              <Fragment key={k}>
                <th scope="row" className="standard-detail-attr-label standard-detail-attr-cell-border" title={k}>
                  {k}
                </th>
                <td
                  colSpan={pair.length === 1 ? 3 : 1}
                  className="standard-detail-attr-value standard-detail-attr-cell-border"
                >
                  {v}
                </td>
              </Fragment>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  )
}

function Chips({
  items,
  value,
  onChange,
  right,
  allCount,
}: {
  items: { key: string; label: string }[]
  value: string | null
  onChange: (v: string | null) => void
  right?: ReactNode
  /** 있으면 '전체' 칩에 건수 표시 */
  allCount?: number
}) {
  const allLabel = allCount == null ? '전체' : `전체 ${allCount}`
  return (
    <div className="flex shrink-0 flex-wrap items-center gap-1 border-b border-border px-2 py-1">
      {[{ key: '', label: allLabel }, ...items].map((it) => {
        const on = (value ?? '') === it.key
        return (
          <button
            key={it.key || 'all'}
            type="button"
            aria-pressed={on}
            className={cn(
              'rounded border px-1.5 text-[11px] leading-5',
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
      {right ? <span className="ml-auto text-[11px] text-muted-foreground">{right}</span> : null}
    </div>
  )
}

/**
 * 처리장 상세 보고서 — '설비목록' 장. 상세 '설비' 탭과 같은 자산 자료.
 * 순서: 시설구분(하수도설계기준 편) → 설비 종류 → 원래 순서. 내용연수는 'N년 (경과|정상)'
 */
export async function buildSwlPlantEquipReportSection(record: Record<string, unknown>): Promise<{
  title: string
  columns: string[]
  rows: string[][]
  emptyText: string
}> {
  const columns = ['시설구분', '종류', '자산명', '처리계통', '공정 위치', '설치일자', '내용연수']
  const base = { title: '설비목록', columns, rows: [] as string[][] }
  try {
    await loadSwlAssets()
  } catch {
    return { ...base, emptyText: '설비 자료를 불러오지 못했습니다.' }
  }
  const plant = swlPlantOfRecord(record)
  if (!plant) return { ...base, emptyText: '자산 자료와 연결된 처리장을 찾지 못했습니다.' }
  const typeIdx = new Map(SWL_EQUIP_TYPES.map((e, i) => [e.kor, i]))
  const sysOf = new Map(SWL_EQUIP_TYPES.map((e) => [e.kor, e.sys]))
  const sysRank = (t: string) => {
    const i = (SWL_EQUIP_SYS_ORDER as readonly string[]).indexOf(sysOf.get(t) ?? '')
    return i < 0 ? SWL_EQUIP_SYS_ORDER.length : i
  }
  const list = swlEquipAssetsOfPlant(plant)
    .map((a, i) => ({ a, i }))
    .sort(
      (x, y) =>
        sysRank(x.a.type) - sysRank(y.a.type) ||
        (typeIdx.get(x.a.type) ?? 99) - (typeIdx.get(y.a.type) ?? 99) ||
        x.i - y.i
    )
    .map((x) => x.a)
  const rows = list.map((a) => {
    const life = swlAssetNum(a.f['내용연수'])
    const used = swlAssetNum(a.f['실제사용연수'])
    const state = swlAssetOverLife(a) ? '경과' : life != null && used != null ? '정상' : ''
    return [
      sysOf.get(a.type) ?? '-',
      a.type,
      txt(a.f['자산명']),
      txt(a.f['세부시스템']),
      txt(a.f['설비위치']),
      txt(a.f['설치일자']),
      life == null ? '-' : state ? `${life}년 (${state})` : `${life}년`,
    ]
  })
  return { ...base, rows, emptyText: '등록된 설비가 없습니다.' }
}

function LifeBadge({ a }: { a: SwlAsset }) {
  const over = swlAssetOverLife(a)
  return <span className={over ? 'text-red-600' : 'text-emerald-700'}>{over ? '경과' : '정상'}</span>
}

/* ───────── 처리장 탭 ───────── */

const LAND_JIMOK = ['잡종지', '공장용지', '대']

function SiteTab({ plant, record }: { plant: string; record: Record<string, unknown> }) {
  const lands = swlAssetsOfPlant(plant, ['토지'])
  const area = Number(recordText(record, ['부지면적(㎡)', 'drn_ara', 'gai_ara']).replace(/,/g, '')) || null
  // 목업은 '의성읍' 같은 이름, 실제 DB는 hjd_cde 코드(4773025000)라 코드면 자산 자료 처리장의 읍면으로
  const emdRaw = recordText(record, ['행정읍/면/동'])
  const emd = emdRaw && !/^\d+$/.test(emdRaw) ? emdRaw : (SWL_PLANTS.find((p) => p.name === plant)?.emd ?? '')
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
        <div className="px-2 py-1 text-[11px] text-muted-foreground">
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
      <div className="shrink-0 border-b border-border px-2 py-1 text-[11px] text-muted-foreground">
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

/** 설비 공종(등록양식 '공종' 칸) 표시 순서. 없는 값은 뒤에 붙고, 칸이 비면 '미분류' */
const EQUIP_GONGJONG_ORDER = ['기계', '전기', '계측', '통신', '운영']
function gongjong(a: SwlAsset): string {
  return txt(a.f['공종']) === '-' ? '미분류' : String(a.f['공종'])
}
/** [임시] 설비 탭 칩 비교용 — system: 공종→처리계통, systemLoc: 처리계통→공정 위치(공정 탭과 같은 구조) */
export type SwlEquipSubMode = 'system' | 'systemLoc'
type EquipSubMode = SwlEquipSubMode
/** [임시] 상세 패널 탭 줄 빈 칸에 놓는 2단 기준 토글 */
export function SwlEquipModeToggle({
  value,
  onChange,
}: {
  value: SwlEquipSubMode
  onChange: (v: SwlEquipSubMode) => void
}) {
  return (
    <div className="inline-flex h-9 min-w-0 flex-1 items-center justify-end gap-1 border-b-2 border-transparent px-2 text-[10px]">
      <span className="shrink-0 text-amber-800">[임시]</span>
      {(
        [
          { id: 'system', label: '공종→처리계통' },
          { id: 'systemLoc', label: '처리계통→공정 위치' },
        ] as const
      ).map((m) => (
        <button
          key={m.id}
          type="button"
          aria-pressed={value === m.id}
          className={cn(
            'shrink-0 rounded border px-1.5 leading-5',
            value === m.id
              ? 'border-amber-600 bg-amber-600 text-white'
              : 'border-border bg-background text-foreground hover:bg-amber-100'
          )}
          onClick={() => onChange(m.id)}
        >
          {m.label}
        </button>
      ))}
    </div>
  )
}
function processSystem(a: SwlAsset): string {
  return txt(a.f['세부시스템'])
}
/** 모드별 1단·2단 칸 값 */
const EQUIP_LEVELS: Record<EquipSubMode, [(a: SwlAsset) => string, (a: SwlAsset) => string]> = {
  system: [gongjong, processSystem],
  systemLoc: [processSystem, (a) => txt(a.f['설비위치'])],
}
/** 칩 순서 — 공종은 정한 순서, 처리계통·공정 위치는 건수 많은 순 */
function orderChipKeys(count: Map<string, number>, fixed: string[] | null): string[] {
  if (fixed) {
    const known = fixed.filter((k) => count.has(k))
    return [...known, ...[...count.keys()].filter((k) => !fixed.includes(k))]
  }
  return [...count.keys()].sort((x, y) => (count.get(y) ?? 0) - (count.get(x) ?? 0))
}
function chipItems(list: SwlAsset[], key: (a: SwlAsset) => string, fixed: string[] | null) {
  const count = new Map<string, number>()
  for (const a of list) count.set(key(a), (count.get(key(a)) ?? 0) + 1)
  return orderChipKeys(count, fixed).map((k) => ({ key: k, label: `${k} ${count.get(k)}` }))
}
/**
 * 상세 패널 위에 겹쳐 띄우는 위치 — 가로는 패널 가운데, 세로는 화면 가운데.
 * (지도 모달 Dialog가 화면 가운데에 뜨는 것과 맞춤) 최대 높이 500px (화면이 낮으면 위아래 여백만큼 줄임).
 */
const EQUIP_DETAIL_MAX_HEIGHT_PX = 500
function overPanelCenter(panel: { left: number; width: number }): RelatedChildModalPlacement {
  const pad = 8
  const w = Math.min(EQUIP_DETAIL_WIDTH_PX, window.innerWidth - 32)
  const vw = window.innerWidth
  const vh = window.innerHeight
  const h = Math.round(Math.min(EQUIP_DETAIL_MAX_HEIGHT_PX, vh - pad * 2))
  const left = Math.min(Math.max(pad, panel.left + (panel.width - w) / 2), Math.max(pad, vw - w - pad))
  const top = Math.max(pad, (vh - h) / 2)
  return { top: Math.round(top), left: Math.round(left), maxHeightPx: h }
}
function EquipTab({ plant, mode }: { plant: string; mode: EquipSubMode }) {
  const list = swlEquipAssetsOfPlant(plant)
  const [key1, key2] = EQUIP_LEVELS[mode]
  /** 1단·2단에서 고른 값 */
  const [first, setFirst] = useState<string | null>(null)
  const [second, setSecond] = useState<string | null>(null)
  /** 모드가 바뀌면 1단 기준이 달라져 둘 다 초기화 (렌더 중 이전 값 비교) */
  const [prevMode, setPrevMode] = useState(mode)
  if (prevMode !== mode) {
    setPrevMode(mode)
    setFirst(null)
    setSecond(null)
  }
  const [sort, setSort] = useState<SortState>(null)
  const [sel, setSel] = useState<SwlAsset | null>(null)
  /** 설비 상세 플로팅 — 관망도 연관 시설 상세와 같은 껍데기, 상세 패널 위에 겹쳐 화면 가운데에 띄움 */
  const [selAnchor, setSelAnchor] = useState<RelatedChildModalPlacement | null>(null)
  const [selCollapsed, setSelCollapsed] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)
  const mapContext = useMapContext()
  const openDetail = (a: SwlAsset) => {
    const host = rootRef.current?.closest('[data-map-side-list-panel]')
    const rect = host?.getBoundingClientRect()
    setSelAnchor(
      overPanelCenter(rect && rect.width > 0 && rect.height > 0 ? rect : { left: 0, width: window.innerWidth })
    )
    setSel(a)
  }
  /** 1단 칩 — 이 처리장에 설비가 있는 값만, 건수 표시 */
  const firstChips = useMemo(
    () => chipItems(list, key1, mode === 'system' ? EQUIP_GONGJONG_ORDER : null),
    [list, key1, mode]
  )
  /** 2단 칩 — 1단에서 고른 값 안에서 설비가 있는 값만 */
  const secondChips = useMemo(() => {
    if (!first) return []
    return chipItems(
      list.filter((a) => key1(a) === first),
      key2,
      null
    )
  }, [list, first, key1, key2])
  if (list.length === 0) return <Empty text="등록된 설비가 없습니다." />
  const inFirst = first ? list.filter((a) => key1(a) === first) : list
  const filtered = second ? inFirst.filter((a) => key2(a) === second) : inFirst
  const rows = sort ? sortEquip(filtered, sort) : filtered
  const over = rows.filter(swlAssetOverLife).length
  return (
    <div ref={rootRef} className="flex h-full min-h-0 flex-col overflow-hidden">
      <Chips
        items={firstChips}
        allCount={list.length}
        value={first}
        onChange={(v) => {
          setFirst(v)
          setSecond(null)
        }}
        right={`내용연수 경과 ${over}`}
      />
      {first ? (
        <Chips items={secondChips} allCount={inFirst.length} value={second} onChange={setSecond} />
      ) : null}
      <div className="min-h-0 flex-1 overflow-auto">
        <Table
          head={['종류', '자산명', '공정 위치', '설치일자', '내용연수']}
          widths={['w-[17.5%]', undefined, 'w-[22.5%]', 'w-[15.5%]', 'w-[15%]']}
          aligns={[undefined, undefined, undefined, undefined, 'center']}
          rows={rows.map((a) => [a.type, txt(a.f['자산명']), txt(a.f['설비위치']), txt(a.f['설치일자']), <LifeBadge key="l" a={a} />])}
          onRow={(i) => openDetail(rows[i])}
          selectedIndex={sel ? rows.indexOf(sel) : undefined}
          sort={sort}
          onSort={setSort}
        />
      </div>
      {/* 설비 상세 — 하단 탭 높이가 좁아 플로팅으로 띄움 (목록·필터는 그대로 유지) */}
      {sel ? (
        <FloatingChrome
          key={String(sel.f['자산Code'] ?? '') || `${sel.type}-${txt(sel.f['자산명'])}`}
          title={sel.type}
          subtitle={txt(sel.f['자산명'])}
          onClose={() => setSel(null)}
          stackOffset={0}
          left={(mapContext?.mapPaddingLeft ?? 0) + 20}
          anchorPosition={selAnchor}
          zLayer="detailRelated"
          width={`min(${EQUIP_DETAIL_WIDTH_PX}px, calc(100vw - 2rem))`}
          collapsed={selCollapsed}
          onToggleCollapsed={() => setSelCollapsed((v) => !v)}
        >
          <EquipInner asset={sel} />
        </FloatingChrome>
      ) : null}
    </div>
  )
}
/** 설비 목록 칸별 정렬 값 — 칸 순서: 종류·자산명·공정 위치·설치일자·내용연수(경과 여부) */
const EQUIP_SORT_KEYS: ((a: SwlAsset) => string | number)[] = [
  (a) => a.type,
  (a) => txt(a.f['자산명']),
  (a) => txt(a.f['설비위치']),
  (a) => txt(a.f['설치일자']),
  (a) => (swlAssetOverLife(a) ? 1 : 0),
]
/** 빈 값('-')은 방향과 관계없이 맨 뒤 */
function sortEquip(list: SwlAsset[], sort: NonNullable<SortState>): SwlAsset[] {
  const key = EQUIP_SORT_KEYS[sort.col]
  if (!key) return list
  const sign = sort.dir === 'asc' ? 1 : -1
  return [...list].sort((x, y) => {
    const a = key(x)
    const b = key(y)
    if (a === '-' || b === '-') return a === b ? 0 : a === '-' ? 1 : -1
    const c = typeof a === 'number' && typeof b === 'number' ? a - b : String(a).localeCompare(String(b), 'ko')
    return c * sign
  })
}
function EquipInner({ asset }: { asset: SwlAsset }) {
  const [tab, setTab] = useState<'spec' | 'diag'>('spec')
  const diag = swlAssetDiag(asset.plant, String(asset.f['자산Code'] ?? ''))
  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden">
      {/* 탭 — 관망조회 시설상세 하단 탭과 같은 높이·글자 */}
      <div className="flex shrink-0 overflow-x-auto border-b border-border px-2">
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
        {tab === 'spec' ? (
          <Attr
            items={[
              ['자산코드', txt(asset.f['자산Code'])],
              ['처리계통', txt(asset.f['세부시스템'])],
              ['공정 위치', txt(asset.f['설비위치'])],
              ['세부기능', txt(asset.f['세부기능'])],
              ['규격', txt(asset.f['규격'])],
              ['설치일자', txt(asset.f['설치일자'])],
              [
                '내용연수',
                <span key="life" className="inline-flex items-center gap-1.5">
                  {asset.f['내용연수'] != null ? `${txt(asset.f['내용연수'])}년` : '-'}
                  <LifeBadge a={asset} />
                </span>,
              ],
              ['실제사용연수', swlAssetNum(asset.f['실제사용연수']) != null ? `${swlAssetNum(asset.f['실제사용연수'])!.toFixed(1)}년` : '-'],
              ['취득원가', won(asset.f['취득원가'])],
              ['제작업체', txt(asset.f['제작업체명'])],
            ]}
          />
        ) : (
          <div className="-mx-3 -my-2">
            <DiagList list={diag} inset />
          </div>
        )}
      </div>
    </div>
  )
}

/** 용역명에 함께 적힌 처리장 — '공공하수처리시설(의성, 다인, 덕은)' → 의성·다인·덕은 ('의성군'의 '의성'은 빼고) */
function diagInfoPlants(name: string | null): string[] {
  const s = String(name ?? '').replace(/의성군/g, '')
  return SWL_PLANTS.filter((p) => s.includes(p.name)).map((p) => p.name)
}

function DiagHistTab({ plant }: { plant: string }) {
  const list = swlPlantDiagInfo(plant)
  const [sel, setSel] = useState<number | null>(null)
  const [selAnchor, setSelAnchor] = useState<RelatedChildModalPlacement | null>(null)
  const [selCollapsed, setSelCollapsed] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)
  const mapContext = useMapContext()
  /** 다른 처리장으로 바뀌면 상세 닫기 — 행 번호가 다른 용역을 가리키게 되므로 (렌더 중 이전 값 비교) */
  const [prevPlant, setPrevPlant] = useState(plant)
  if (prevPlant !== plant) {
    setPrevPlant(plant)
    setSel(null)
  }
  if (list.length === 0) return <Empty text="기술진단 용역 이력이 없습니다." />
  const openDetail = (i: number) => {
    const host = rootRef.current?.closest('[data-map-side-list-panel]')
    const rect = host?.getBoundingClientRect()
    setSelAnchor(
      overPanelCenter(rect && rect.width > 0 && rect.height > 0 ? rect : { left: 0, width: window.innerWidth })
    )
    setSel(i)
  }
  const d = sel != null ? list[sel] : null
  const others = d ? diagInfoPlants(d.name).filter((p) => p !== plant) : []
  return (
    <div ref={rootRef} className="min-h-0 flex-1 overflow-auto">
      <Table
        head={['용역명', '수행기간', '사업금액', '수급사', '비고']}
        widths={[undefined, 'w-[22%]', 'w-[14%]', 'w-[18%]', 'w-[14%]']}
        rows={list.map((x) => [txt(x.name), txt(x.period), txt(x.amount), txt(x.contractor), txt(x.note)])}
        onRow={openDetail}
        selectedIndex={sel ?? undefined}
      />
      {/* 용역 상세 — 표 칸이 좁아 용역명·수급사가 잘리므로 플로팅으로 전체 내용 */}
      {d ? (
        <FloatingChrome
          key={`${d.name}-${d.period}`}
          title="기술진단 용역"
          subtitle={txt(d.name)}
          onClose={() => setSel(null)}
          stackOffset={0}
          left={(mapContext?.mapPaddingLeft ?? 0) + 20}
          anchorPosition={selAnchor}
          zLayer="detailRelated"
          width={`min(${EQUIP_DETAIL_WIDTH_PX}px, calc(100vw - 2rem))`}
          collapsed={selCollapsed}
          onToggleCollapsed={() => setSelCollapsed((v) => !v)}
        >
          <div className="standard-detail-scroll">
            <Attr
              items={[
                ['용역명', <span key="n" className="break-keep whitespace-normal">{txt(d.name)}</span>],
                ['수행기간', txt(d.period)],
                ['사업금액', txt(d.amount)],
                ['수급사', <span key="c" className="break-keep whitespace-normal">{txt(d.contractor)}</span>],
                ['함께 진단한 처리장', others.length ? others.join(', ') : '-'],
                ['비고', <span key="m" className="break-keep whitespace-normal">{txt(d.note)}</span>],
              ]}
            />
          </div>
        </FloatingChrome>
      ) : null}
    </div>
  )
}

/* ───────── 설비 기술진단 ───────── */

function num(v: SwlAssetValue): string {
  return v == null || v === '' ? '-' : String(v)
}

/** 합계 점수 등급 — 70 미만 불량, 90 미만 보통, 그 이상 양호 */
function diagGrade(sum: number | null): { label: string; text: string; bg: string; bar: string } {
  if (sum == null) return { label: '점수 없음', text: 'text-muted-foreground', bg: 'bg-muted', bar: 'bg-muted-foreground/40' }
  if (sum < 70) return { label: '불량', text: 'text-red-700', bg: 'bg-red-50 border-red-200', bar: 'bg-red-500' }
  if (sum < 90) return { label: '보통', text: 'text-amber-700', bg: 'bg-amber-50 border-amber-200', bar: 'bg-amber-500' }
  return { label: '양호', text: 'text-emerald-700', bg: 'bg-emerald-50 border-emerald-200', bar: 'bg-emerald-500' }
}

function diagDate(d: SwlAssetDiag): string {
  return d.at ? d.at.slice(0, 7) : '진단일 없음'
}

/** 합계 점수 배지 */
function ScorePill({ sum, className }: { sum: number | null; className?: string }) {
  const g = diagGrade(sum)
  return (
    <span
      className={cn(
        'inline-flex shrink-0 items-center gap-1 rounded border px-1.5 py-0.5 text-[11px] leading-none tabular-nums',
        g.bg,
        g.text,
        className
      )}
    >
      {sum == null ? g.label : (
        <>
          <b className="font-semibold">{sum}</b>점 · {g.label}
        </>
      )}
    </span>
  )
}

/** 외관·가동·주변 점수 막대 */
function ScoreBar({ label, value, full }: { label: string; value: number | null; full: number }) {
  const pct = value == null ? 0 : Math.max(0, Math.min(100, (value / full) * 100))
  const g = diagGrade(value == null ? null : (value / full) * 100)
  return (
    <div className="min-w-0">
      <div className="flex items-baseline justify-center gap-1 text-[11px]">
        <span className="text-muted-foreground">{label}</span>
        <span className="tabular-nums text-foreground">
          {value ?? '-'}
          <span className="text-muted-foreground">/{full}</span>
        </span>
      </div>
      <div className="mt-0.5 h-1.5 overflow-hidden rounded-full bg-muted">
        <div className={cn('h-full rounded-full', g.bar)} style={{ width: `${pct}%` }} />
      </div>
    </div>
  )
}

/** inset: 상세 플로팅 안 — 본문 좌우 여백(px-3)에 맞춤 */
function DiagCard({
  d,
  inset = false,
  open,
  onToggle,
  latest,
}: {
  d: SwlAssetDiag
  inset?: boolean
  open: boolean
  onToggle: () => void
  latest: boolean
}) {
  const s = swlDiagScore(d)
  const meas = d.meas.filter(([, a, b]) => a != null || b != null)
  const isMeter = d.sheet === '계측기'
  return (
    <div className="border-b border-border">
      <button
        type="button"
        aria-expanded={open}
        className={cn(
          'flex w-full cursor-pointer items-center gap-2 text-left hover:bg-muted/50',
          inset ? 'px-3 py-2' : 'px-3 py-1.5'
        )}
        onClick={onToggle}
      >
        {open ? (
          <ChevronDown className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden />
        ) : (
          <ChevronRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden />
        )}
        <span className="text-[12px] font-semibold tabular-nums text-foreground">{diagDate(d)}</span>
        <span className="truncate text-[11px] text-muted-foreground">{d.sheet} 진단표</span>
        {latest ? (
          <span className="shrink-0 rounded bg-primary/10 px-1 text-[10px] leading-4 text-primary">최근</span>
        ) : null}
        <ScorePill sum={s.합계} className="ml-auto" />
      </button>
      {open ? (
        <div className="space-y-2 px-3 pb-2.5">
          {/* 좌우 여백을 같게 — 점수·측정표가 펼침 영역 가운데에 오도록 */}
          {s.합계 != null ? (
            <div className="grid grid-cols-3 gap-3">
              <ScoreBar label="외관" value={s.외관} full={40} />
              <ScoreBar label="가동" value={s.가동} full={40} />
              <ScoreBar label="주변" value={s.주변} full={20} />
            </div>
          ) : null}
          {meas.length > 0 ? (
            <div className="overflow-hidden rounded border border-border">
            <table className="w-full table-fixed border-collapse text-center text-[11px]">
              <thead className="bg-muted">
                <tr className="text-muted-foreground">
                  <th className="px-2 py-1 font-medium">측정 항목</th>
                  <th className="w-[26%] px-2 py-1 font-medium">{isMeter ? '비교값' : '정격'}</th>
                  <th className="w-[26%] px-2 py-1 font-medium">{isMeter ? '측정값' : '실측'}</th>
                </tr>
              </thead>
              <tbody>
                {meas.map(([k, a, b]) => (
                  <tr key={k} className="border-t border-border">
                    <td className="truncate px-2 py-1 text-foreground" title={k}>
                      {k}
                    </td>
                    <td className={cn('px-2 py-1 tabular-nums', a == null || a === '' ? 'text-muted-foreground' : 'text-foreground')}>
                      {num(a)}
                    </td>
                    <td className={cn('px-2 py-1 tabular-nums', b == null || b === '' ? 'text-muted-foreground' : 'text-foreground')}>
                      {num(b)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            </div>
          ) : (
            <p className="text-[11px] text-muted-foreground">측정 항목이 없습니다.</p>
          )}
        </div>
      ) : null}
    </div>
  )
}

function DiagList({ list, inset = false }: { list: SwlAssetDiag[]; inset?: boolean }) {
  const sorted = useMemo(
    () => [...list].sort((a, b) => String(b.at ?? '').localeCompare(String(a.at ?? ''))),
    [list]
  )
  /** 펼친 카드 — 처음엔 최근 진단만 */
  const [open, setOpen] = useState<Set<number>>(() => new Set([0]))
  if (sorted.length === 0) return <Empty text="기술진단 기록이 없습니다." />
  const latest = swlDiagScore(sorted[0]).합계
  const toggle = (i: number) =>
    setOpen((prev) => {
      const next = new Set(prev)
      if (next.has(i)) next.delete(i)
      else next.add(i)
      return next
    })
  const allOpen = open.size === sorted.length
  return (
    <div>
      {/* 요약 — 최근 점수와 진단 회차별 점수 추이 (오래된 것 → 최근) */}
      <div className={cn('flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-border bg-muted/40', inset ? 'px-3 py-2' : 'px-2 py-1.5')}>
        <span className="text-[11px] text-muted-foreground">
          진단 <b className="font-semibold text-foreground">{sorted.length}</b>회 · 최근 {diagDate(sorted[0])}
        </span>
        <ScorePill sum={latest} />
        {sorted.length > 1 ? (
          <span className="flex min-w-0 flex-wrap items-center gap-1 text-[11px] tabular-nums">
            {[...sorted].reverse().map((d, i, arr) => {
              const sum = swlDiagScore(d).합계
              return (
                <Fragment key={`${d.at}-${i}`}>
                  <span className={diagGrade(sum).text}>
                    <span className="text-muted-foreground">{d.at ? d.at.slice(2, 4) : '--'}년 </span>
                    {sum ?? '-'}
                  </span>
                  {i < arr.length - 1 ? <span className="text-muted-foreground">→</span> : null}
                </Fragment>
              )
            })}
          </span>
        ) : null}
        {sorted.length > 1 ? (
          <button
            type="button"
            className="ml-auto shrink-0 cursor-pointer text-[11px] text-muted-foreground hover:text-foreground"
            onClick={() => setOpen(allOpen ? new Set([0]) : new Set(sorted.map((_, i) => i)))}
          >
            {allOpen ? '접기' : '모두 펼치기'}
          </button>
        ) : null}
      </div>
      {sorted.map((d, i) => (
        <DiagCard
          key={`${d.at}-${d.sheet}-${i}`}
          d={d}
          inset={inset}
          open={open.has(i)}
          onToggle={() => toggle(i)}
          latest={i === 0}
        />
      ))}
    </div>
  )
}

/* ───────── 진입점 ───────── */

type Props = {
  tab: string
  tableName: string
  record: Record<string, unknown>
  /** [임시] 설비 탭 2단 기준 */
  equipMode?: SwlEquipSubMode
}

/** 목업 레코드는 한글 키, 실제 DB 레코드는 컬럼명(drn_nam 등, 대소문자 무관)이라 둘 다 찾는다 */
function recordText(record: Record<string, unknown>, keys: string[]): string {
  for (const k of keys) {
    const lower = k.toLowerCase()
    const hit = Object.keys(record).find((x) => x === k || x.toLowerCase() === lower)
    const v = hit != null ? record[hit] : undefined
    if (v != null && String(v).trim() !== '') return String(v).trim()
  }
  return ''
}

export function SwlAssetTabBody({ tab, tableName, record, equipMode = 'system' }: Props) {
  const ready = useSwlAssetsReady()
  if (!ready) return <Empty text="자산 자료를 불러오는 중입니다." />
  const t = String(tableName ?? '').trim().toLowerCase()
  if (t === 'swl_dran_ps') {
    const plant = swlPlantOfRecord(record)
    if (!plant) return <Empty text="자산 자료가 연결되지 않은 처리장입니다." />
    return (
      <div className="flex h-full min-h-0 flex-col overflow-hidden">
        {tab === 'swlA:site' && <SiteTab plant={plant} record={record} />}
        {tab === 'swlA:bld' && <BuildingTab plant={plant} type="건물" />}
        {tab === 'swlA:str' && <BuildingTab plant={plant} type="구축물" />}
        {tab === 'swlA:proc' && <ProcessTab plant={plant} />}
        {tab === 'swlA:eq' && <EquipTab plant={plant} mode={equipMode} />}
        {tab === 'swlA:dhist' && <DiagHistTab plant={plant} />}
      </div>
    )
  }
  if (tab === 'swlA:diag') {
    const plant = swlPlantShortName(String(record['소속시설'] ?? record['처리장'] ?? ''))
    const code = String(record['자산코드'] ?? '')
    return (
      <div className="h-full min-h-0 overflow-auto">
        <DiagList list={swlAssetDiag(plant, code)} />
      </div>
    )
  }
  return null
}
