'use client'

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type Ref } from 'react'
import { Bell, History, Pencil, RefreshCw, Search, X } from 'lucide-react'
import { call } from '@/lib/api'
import { appFetch } from '@/lib/basePath'
import { getConsLedgerVariant, type ConsLedgerKind } from '@/lib/consLedgerVariant'
import { recordDataViewLog } from '@/lib/recordDataViewLog'
import { cn } from '@/lib/utils'
import type { DefineFieldLike } from '../../../_mapComponents/standard/defineLayerRowUtils'
import { Switch } from '@/app/shadcnComponents/ui/switch'
import { claimMapLayerClickDetailHighlight } from '@/lib/mapLayerClickDetailHighlight'
import { MapSideListPanel } from '../../../_mapComponents/MapSideListPanel'
import { useMapContext } from '../../../_mapComponents/MapContext'
import { ServiceFileFolderAttachPanel } from '../../../_mapComponents/standard/ServiceFileFolderAttachPanel'
import {
  groupWtlConsProjects,
  matchProjectFilters,
  WTL_CONS_FIELD_LABEL,
  WTL_CONS_SUPPLY_BLOCKS,
  workAmountLabel,
  workHasChange,
  workListDisplayName,
  workPeriodLabel,
  type WtlConsProject,
  type WtlConsWork,
} from './wtlConsUtils'
import {
  geom4326ToWkt5181,
  loadWtlConsDetail,
  loadWtlConsGeoms,
  loadWtlConsInMapView,
  loadWtlConsLedger,
  loadWtlConsZones,
  type WtlConsGeom4326,
  type WtlConsLedgerItem,
  type WtlConsZoneItem,
} from './wtlConsLedgerApi'
import {
  extentOfVisibleMap,
  useWtlConsMapLayer,
  type WtlConsMapFocus,
  type WtlConsRelatedFacility,
} from './useWtlConsMapLayer'
import { invalidateRelatedFacilityStyleCache } from './wtlConsRelatedStyle'
import { WtlConsAlertSettingsDialog } from './WtlConsAlertSettingsDialog'
import {
  CONS_ALERT_OPEN_EVENT,
  clearPendingConsAlert,
  peekPendingConsAlert,
} from './wtlConsAlertNotif'
import {
  CONS_LEDGER_JUMP_EVENT,
  CONS_LEDGER_ROW_REFRESH_EVENT,
  clearPendingConsLedgerJump,
  peekPendingConsLedgerJump,
} from './wtlConsLedgerJump'
import { WtlConsRelatedTabs, type RelatedTab } from './WtlConsRelatedTabs'
import {
  WtlConsWorkAttrTable,
  type WtlConsWorkEditActions,
} from './WtlConsWorkAttrTable'
import {
  clearWtlConsLedgerWmsLayers,
  ensureWtlConsLedgerWmsLayersVisible,
} from './wtlConsLedgerMapSync'

/** 공사대장 첨부 하위 탭 — 파일 없어도 표시. 업로드 시 해당 폴더 자동 생성 */
const CONS_ATTACH_PRESET_FOLDERS: string[] = ['도면', '조서', 'CAD', '기타']

const LIST_DEFAULT = 460
const LIST_MIN = 380
const LIST_MAX = 700
const DETAIL_DEFAULT = 420
const DETAIL_MIN = 340
const DETAIL_MAX = 580

type LedgerKind = Extract<ConsLedgerKind, 'wtl' | 'swl'>

/**
 * 관련시설에서 뺀 급수 구역·분구·블록.
 * 형태: 얇은 테두리 칩. 색: SLD 계열 가독색 + dark: 대비.
 */
const SUPPLY_ZONE_COLUMNS = [
  {
    key: 'wtl_wtsa_as',
    label: '급수구역',
    chipClass:
      'border-[#F0B8A0] bg-[#FFF3EE] text-[#9A3412] dark:border-[#E85D2C]/70 dark:bg-[#E85D2C]/20 dark:text-[#FDBA74]',
  },
  {
    key: 'wtl_wtssa_as',
    label: '급수분구',
    chipClass:
      'border-[#F0D48A] bg-[#FFF8E7] text-[#92400E] dark:border-[#D97706]/70 dark:bg-[#D97706]/20 dark:text-[#FCD34D]',
  },
  {
    key: 'wtl_wtsba_as',
    label: '급수블록',
    chipClass:
      'border-[#B7D98A] bg-[#F3FAE8] text-[#3F6212] dark:border-[#65A30D]/70 dark:bg-[#65A30D]/20 dark:text-[#BEF264]',
  },
] as const

function splitSupplyNames(raw: string | undefined): string[] {
  if (!raw?.trim()) return []
  return raw
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean)
}

function SupplyZoneChips({
  text,
  className,
}: {
  text: Record<string, string>
  className?: string
}) {
  /** 종류당 1칩 — 이름은 «가음, 춘산(임시)»처럼 묶음 */
  const chips = SUPPLY_ZONE_COLUMNS.flatMap((col) => {
    const names = splitSupplyNames(text[col.key])
    if (names.length === 0) return []
    return [
      {
        key: col.key,
        label: col.label,
        names: names.join(', '),
        chipClass: col.chipClass,
      },
    ]
  })
  if (chips.length === 0) {
    return (
      <p className={cn('px-0.5 py-1 text-[11px] text-muted-foreground', className)}>
        급수구역·분구·블록 없음
      </p>
    )
  }
  return (
    <div className={cn('flex flex-wrap gap-1', className)}>
      {chips.map((chip) => (
        <span
          key={chip.key}
          title={`${chip.label}: ${chip.names}`}
          className={cn(
            'inline-flex max-w-full items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] leading-tight',
            chip.chipClass
          )}
        >
          <span className="shrink-0 opacity-80">{chip.label}</span>
          <span className="min-w-0 truncate font-medium">{chip.names}</span>
        </span>
      ))}
    </div>
  )
}

type Props = {
  kind?: LedgerKind
  leftOffsetPx: number
  onTotalWidthChange: (width: number) => void
  onClose: () => void
}

function AttrRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="grid grid-cols-[96px_1fr] border-b border-border text-[11px] last:border-b-0">
      <div className="bg-muted/50 px-2 py-1.5 font-medium text-muted-foreground">{label}</div>
      <div className="px-2 py-1.5 text-foreground break-words">{value?.trim() ? value : '—'}</div>
    </div>
  )
}


/** 선택 행. 불투명. 내리면 칸 위, 올리면 칸 아래에 고정 */
const SELECTED_STICKY_ROW =
  'sticky top-0 bottom-0 z-20 bg-[color-mix(in_srgb,var(--primary)_24%,var(--background))] shadow-[0_1px_0_0_var(--border),0_-1px_0_0_var(--border)]'

/** 필터에 없는 선택만 원래 순서로 끼운다. 목록 맨 앞으로 올리지 않는다. */
function keepSelectedInOrder<T extends { id: string }>(
  ordered: readonly T[],
  visible: readonly T[],
  selectedId: string | null
): T[] {
  if (!selectedId || visible.some((item) => item.id === selectedId)) return [...visible]
  const selected = ordered.find((item) => item.id === selectedId)
  if (!selected) return [...visible]
  const indexOf = new Map(ordered.map((item, index) => [item.id, index]))
  const selectedIndex = indexOf.get(selectedId) ?? ordered.length
  const insertAt = visible.findIndex((item) => (indexOf.get(item.id) ?? 0) > selectedIndex)
  if (insertAt < 0) return [...visible, selected]
  return [...visible.slice(0, insertAt), selected, ...visible.slice(insertAt)]
}

function workMatchesConsQuery(work: WtlConsWork, query: string): boolean {
  const q = query.trim().toLowerCase()
  if (!q) return true
  return (
    work.name.toLowerCase().includes(q) ||
    work.location.toLowerCase().includes(q) ||
    work.consCode.toLowerCase().includes(q) ||
    work.company.toLowerCase().includes(q)
  )
}

export function WtlConstructionLedgerShell({
  kind = 'wtl',
  leftOffsetPx,
  onTotalWidthChange,
  onClose,
}: Props) {
  const mapContext = useMapContext()
  const mapContextRef = useRef(mapContext)
  mapContextRef.current = mapContext

  /**
   * 메뉴 진입 시 본표 WMS만 ON (개별은 identify·레이어선택에서 제외).
   * deps 에 setVisibleLayerNames 넣지 않음 — 넣으면 clear/ensure 가 sync 와 루프를 탄다.
   * 공사·사업 선택해도 끄지 않음 — 패널 종료(언마운트) 시에만 clear.
   */
  useEffect(() => {
    ensureWtlConsLedgerWmsLayersVisible(kind, mapContextRef.current?.setVisibleLayerNames)
    return () => {
      clearWtlConsLedgerWmsLayers(kind, mapContextRef.current?.setVisibleLayerNames)
    }
  }, [kind])

  const [rows, setRows] = useState<WtlConsLedgerItem[]>([])
  const [listLoading, setListLoading] = useState(true)
  const [listError, setListError] = useState<string | null>(null)
  const [listWidth, setListWidth] = useState(LIST_DEFAULT)
  const [detailWidth, setDetailWidth] = useState(DETAIL_DEFAULT)
  const [projectQuery, setProjectQuery] = useState('')
  const [emdSelected, setEmdSelected] = useState('')
  const [riSelected, setRiSelected] = useState('')
  const [supplyBlock, setSupplyBlock] = useState('')
  const [projectId, setProjectId] = useState<string | null>(null)
  const [fitToken, setFitToken] = useState(0)
  /** 알림으로 연 fitToken. 이 값과 같으면 지도가 그 공사로 이동한다 */
  const [alertFitToken, setAlertFitToken] = useState(0)
  const [alertJump, setAlertJump] = useState(0)
  const [mapJump, setMapJump] = useState(0)
  const pinProjectRef = useRef<string | null>(null)
  /**
   * 첫 행 자동 선택 금지 플래그.
   * 진입·해제·필터로 목록 이탈 시 true → 사업행을 직접 누를 때만 선택·shp 맞춤.
   */
  const skipAutoProjectRef = useRef(true)
  const keepWorkRef = useRef<string | null>(null)
  const [emdOptions, setEmdOptions] = useState<{ code: string; name: string }[]>([])
  const [riOptions, setRiOptions] = useState<{ code: string; name: string }[]>([])
  const [workId, setWorkId] = useState<string | null>(null)
  const [zones, setZones] = useState<WtlConsZoneItem[]>([])
  const [zoneLoading, setZoneLoading] = useState(false)
  const [zoneId, setZoneId] = useState<string | null>(null)
  const [geomByCode, setGeomByCode] = useState<Record<string, WtlConsGeom4326 | null>>({})
  const [mapFocus, setMapFocus] = useState<WtlConsMapFocus | null>(null)
  const [relatedFacilities, setRelatedFacilities] = useState<WtlConsRelatedFacility[]>([])
  const [alertOpen, setAlertOpen] = useState(false)
  const [attachCount, setAttachCount] = useState(0)
  /** 공사정보 define 필드 — 데이터 이력관리 탭 공유 */
  const [detailFields, setDetailFields] = useState<DefineFieldLike[]>([])
  /** 공사정보 수정 버튼 — 알림설정 옆 */
  const [workEditActions, setWorkEditActions] = useState<WtlConsWorkEditActions | null>(null)
  const [supplyZoneText, setSupplyZoneText] = useState<Record<string, string>>({})
  const [showAllProjectGeoms, setShowAllProjectGeoms] = useState(false)
  const [workScrollToken, setWorkScrollToken] = useState(0)
  /** 공사이력 «조회» 후 관련탭을 공사위치로 강제 */
  const [relatedTabLand, setRelatedTabLand] = useState<{ tab: RelatedTab; token: number } | null>(
    null
  )
  /** 조회 직후 구역 목록이 오면 첫 행(가능하면) 선택 */
  const pendingSelectZoneFromHistoryRef = useRef(false)
  const activeProjectRef = useRef<HTMLButtonElement>(null)

  /** 공사대장 패널을 열 때마다 이전 세션 스타일·심볼 캐시 비움 */
  useEffect(() => {
    invalidateRelatedFacilityStyleCache()
    return () => {
      invalidateRelatedFacilityStyleCache()
    }
  }, [])

  /** 지하시설물 클릭 선택 하이라이트를 공사대장 레이어보다 위로 다시 올림 */
  useEffect(() => {
    const map = mapContext?.mapInstanceRef?.current
    if (!map || !mapContext?.mapReady) return
    claimMapLayerClickDetailHighlight(map, 'layerClickDetail')
  }, [mapContext?.mapInstanceRef, mapContext?.mapReady])

  useEffect(() => {
    let cancelled = false
    void call('', 'POST', {
      service: 'devTestService',
      action: 'getEmdRiOptions',
      params: {},
    })
      .then((res) => {
        if (cancelled) return
        const data = res?.data ?? res
        setEmdOptions(Array.isArray(data?.emd) ? data.emd : [])
      })
      .catch(() => {
        if (!cancelled) setEmdOptions([])
      })
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    if (!emdSelected) {
      setRiOptions([])
      setRiSelected('')
      return
    }
    let cancelled = false
    void call('', 'POST', {
      service: 'devTestService',
      action: 'getRiOptionsByEmd',
      params: { emdCode: emdSelected },
    })
      .then((res) => {
        if (cancelled) return
        const data = res?.data ?? res
        setRiOptions(Array.isArray(data?.ri) ? data.ri : [])
        setRiSelected('')
      })
      .catch(() => {
        if (!cancelled) {
          setRiOptions([])
          setRiSelected('')
        }
      })
    return () => {
      cancelled = true
    }
  }, [emdSelected])

  useEffect(() => {
    let cancelled = false
    setListLoading(true)
    setListError(null)
    void loadWtlConsLedger(kind)
      .then((result) => {
        if (cancelled) return
        setRows(result.rows)
        setListError(result.error ?? null)
      })
      .catch((e: unknown) => {
        if (!cancelled) setListError(e instanceof Error ? e.message : '공사 목록을 불러오지 못했습니다.')
      })
      .finally(() => {
        if (!cancelled) setListLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [kind])

  const emdName = emdOptions.find((o) => o.code === emdSelected)?.name ?? ''
  const riName = riOptions.find((o) => o.code === riSelected)?.name ?? ''

  const projects = useMemo(() => groupWtlConsProjects(rows), [rows])

  /** 사업·공사목록 «화면에 보이는 사업만» — 기본 OFF (요청: 진입 시 전체 사업 목록) */
  const [projectOnlyInView, setProjectOnlyInView] = useState(false)
  /** null = 조회 전·OFF / Set = 화면과 겹치는 공사코드 */
  const [inViewConsCodes, setInViewConsCodes] = useState<Set<string> | null>(null)
  const [inViewLoading, setInViewLoading] = useState(false)

  /** 화면만 ON → 지도 이동 끝마다 공사위치 교차 공사코드 갱신. 사업·공사목록이 이 코드를 씀 */
  useEffect(() => {
    if (!projectOnlyInView) {
      setInViewConsCodes(null)
      setInViewLoading(false)
      return
    }
    const map = mapContext?.mapInstanceRef?.current
    if (!map || !mapContext?.mapReady) return

    let cancelled = false
    let timer = 0
    let seq = 0

    const run = () => {
      window.clearTimeout(timer)
      timer = window.setTimeout(() => {
        const extent = extentOfVisibleMap(map)
        if (!extent || extent.length < 4) {
          if (!cancelled) {
            setInViewConsCodes(new Set())
            setInViewLoading(false)
          }
          return
        }
        const my = ++seq
        setInViewLoading(true)
        void loadWtlConsInMapView(kind, extent)
          .then((result) => {
            if (cancelled || my !== seq) return
            setInViewConsCodes(new Set(result.consCodes))
          })
          .catch(() => {
            if (cancelled || my !== seq) return
            setInViewConsCodes(new Set())
          })
          .finally(() => {
            if (cancelled || my !== seq) return
            setInViewLoading(false)
          })
      }, 280)
    }

    run()
    map.on('moveend', run)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
      map.un('moveend', run)
    }
  }, [projectOnlyInView, kind, mapContext?.mapInstanceRef, mapContext?.mapReady])

  const filteredProjects = useMemo(() => {
    const base = projects.filter((project) =>
      matchProjectFilters(project, {
        query: projectQuery,
        emdName,
        riName,
        supplyBlock,
      })
    )
    if (!projectOnlyInView || !inViewConsCodes) return base
    return base.filter((project) =>
      project.works.some((workItem) => inViewConsCodes.has(workItem.consCode))
    )
  }, [
    projects,
    projectQuery,
    emdName,
    riName,
    supplyBlock,
    projectOnlyInView,
    inViewConsCodes,
  ])

  /**
   * 선택 사업은 원래 순서를 유지한다.
   * 화면만·검색에서 빠질 때만 그 순서 자리에 남긴다.
   */
  const displayProjects = useMemo(
    () => keepSelectedInOrder(projects, filteredProjects, projectId),
    [filteredProjects, projectId, projects]
  )

  const project = projects.find((item) => item.id === projectId) ?? null
  /** 검색·필터와 무관. 클릭으로 연 공사만 우측 패널에 유지 */
  const work = workId ? (rows.find((item) => item.id === workId) ?? null) : null

  const ledgerVariant = getConsLedgerVariant(kind)

  /** 첨부 배지 — 패널 숨김 마운트 없이 summary API 1회 */
  useEffect(() => {
    const consCode = String(work?.consCode ?? '').trim()
    if (!consCode) {
      setAttachCount(0)
      return
    }
    let cancelled = false
    const qs = new URLSearchParams({
      serEng: ledgerVariant.serEng,
      layer: ledgerVariant.mainTable,
      key: consCode,
      summary: '1',
    })
    void appFetch(`/api/service-files?${qs.toString()}`, { credentials: 'include' })
      .then(async (r) => {
        if (!r.ok) return { total: 0 }
        return r.json() as Promise<{ total?: number }>
      })
      .then((data) => {
        if (!cancelled) setAttachCount(Number(data.total) || 0)
      })
      .catch(() => {
        if (!cancelled) setAttachCount(0)
      })
    return () => {
      cancelled = true
    }
  }, [work?.consCode, ledgerVariant.serEng, ledgerVariant.mainTable])

  // 데이터 이력관리에 조회 저장
  useEffect(() => {
    const code = String(work?.consCode ?? '').trim()
    if (!code) return
    recordDataViewLog({
      tableName: ledgerVariant.mainTable,
      keyField: 'cons_code',
      keyValue: code,
      serviceName: ledgerVariant.title,
      tableKorName: ledgerVariant.title,
    })
  }, [work?.consCode, ledgerVariant.mainTable, ledgerVariant.title])

  const workGeom = work ? geomByCode[work.consCode] ?? null : null
  useEffect(() => {
    if (kind === 'swl' || !workGeom) {
      setSupplyZoneText({})
      return
    }
    const wkt = geom4326ToWkt5181(workGeom)
    if (!wkt) {
      setSupplyZoneText({})
      return
    }
    let cancelled = false
    void call('', 'POST', {
      service: 'wtlNetworkService',
      action: 'getWtlNetworkList',
      params: {
        areaWkts5181: [wkt],
        /** 급수블록은 기본(대표점∈행정)이 아니라 공사 도형과 겹침으로 조회 */
        areaMatch: 'intersects',
        layerKeys: SUPPLY_ZONE_COLUMNS.map((col) => col.key),
        withGeom: false,
        limit: 200,
      },
    })
      .then((res) => {
        if (cancelled) return
        const body = (res?.data ?? res) as { rows?: Array<{ layerKey?: string; name?: string }> }
        const grouped: Record<string, string[]> = {}
        for (const row of Array.isArray(body?.rows) ? body.rows : []) {
          const key = String(row.layerKey ?? '')
          const name = String(row.name ?? '').trim()
          if (!key || !name) continue
          const list = grouped[key] ?? []
          if (!list.includes(name)) list.push(name)
          grouped[key] = list
        }
        setSupplyZoneText(
          Object.fromEntries(SUPPLY_ZONE_COLUMNS.map((col) => [col.key, (grouped[col.key] ?? []).join(', ')]))
        )
      })
      .catch(() => {
        if (!cancelled) setSupplyZoneText({})
      })
    return () => {
      cancelled = true
    }
  }, [kind, workGeom])

  const activeZone = zones.find((z) => z.id === zoneId) ?? null
  const projectGeomKey = project?.works.map((item) => item.consCode).join(',') ?? ''

  useEffect(() => {
    if (!projectGeomKey) {
      setGeomByCode({})
      return
    }
    const codes = projectGeomKey.split(',').filter(Boolean)
    let cancelled = false
    void loadWtlConsGeoms(kind, codes).then((result) => {
      if (cancelled) return
      const next: Record<string, WtlConsGeom4326 | null> = {}
      for (const row of result.rows) next[row.consCode] = row.geom4326
      setGeomByCode(next)
    })
    return () => {
      cancelled = true
    }
  }, [kind, projectGeomKey])

  const projectGeoms = useMemo(
    () =>
      (project?.works ?? []).map((item) => ({
        id: item.consCode,
        geom4326: geomByCode[item.consCode] ?? null,
      })),
    [project, geomByCode]
  )
  const visibleProjectGeoms = useMemo(() => {
    if (!work || showAllProjectGeoms) return projectGeoms
    return projectGeoms.filter((item) => item.id === work.consCode)
  }, [projectGeoms, work, showAllProjectGeoms])

  /**
   * «화면에 보이는 시설만» — 공사이력 목록·건수만.
   * 탭을 옮겨도 체크를 끄지 않는다. 다른 탭 건수는 공사 전체 기준.
   */
  const [onlyInView, setOnlyInView] = useState(false)

  useWtlConsMapLayer({
    projectGeoms: visibleProjectGeoms,
    selectedId: work?.consCode ?? null,
    zones,
    zoneId,
    focus: mapFocus,
    relatedFacilities,
    fitToken,
    bottomInset: 0,
    suppressListFit: onlyInView,
    forceFit: alertFitToken > 0 && alertFitToken === fitToken,
  })

  useEffect(() => {
    if (workScrollToken === 0) return
    activeProjectRef.current?.scrollIntoView({ block: 'nearest' })
  }, [workScrollToken])

  const detailOpen = Boolean(work)
  const total = listWidth + (detailOpen ? detailWidth : 0)

  /** layout에서 통지·해제 — useEffect(0) cleanup이 형제(관망조회) layout 통지를 덮어 left 고정되던 문제 방지 */
  useLayoutEffect(() => {
    onTotalWidthChange(total)
    return () => onTotalWidthChange(0)
  }, [total, onTotalWidthChange])

  useEffect(() => {
    const keep = keepWorkRef.current
    keepWorkRef.current = null
    setMapFocus(null)
    setAlertOpen(false)
    if (keep) {
      setWorkId(keep)
      return
    }
    setWorkId(null)
  }, [projectId])

  useEffect(() => {
    const pinned = pinProjectRef.current
    if (pinned && projects.some((item) => item.id === pinned)) {
      skipAutoProjectRef.current = false
      if (projectId !== pinned) setProjectId(pinned)
      return
    }
    // 선택 사업이 전체 데이터에 있으면 유지 — 화면만·검색으로 목록에서 빠져도 해제하지 않음(상단 고정)
    if (projectId && projects.some((item) => item.id === projectId)) return
    // 데이터에서 사라진 경우만 해제 (첫 행 자동 선택 금지)
    if (projectId) {
      skipAutoProjectRef.current = true
      setProjectId(null)
    }
  }, [projectId, projects])

  useEffect(() => {
    const ledgerKind = kind === 'swl' ? 'swl' : 'wtl'
    const take = () => {
      if (peekPendingConsAlert(ledgerKind)) setAlertJump((n) => n + 1)
    }
    take()
    window.addEventListener(CONS_ALERT_OPEN_EVENT, take)
    return () => window.removeEventListener(CONS_ALERT_OPEN_EVENT, take)
  }, [kind])

  useEffect(() => {
    const ledgerKind = kind === 'swl' ? 'swl' : 'wtl'
    const code = peekPendingConsAlert(ledgerKind)
    if (!code || projects.length === 0) return
    const hit = projects.find((item) =>
      item.works.some((workItem) => workItem.consCode === code || workItem.id === code)
    )
    const workItem = hit?.works.find((item) => item.consCode === code || item.id === code)
    if (!hit || !workItem) return
    clearPendingConsAlert(ledgerKind)
    pinProjectRef.current = hit.id
    if (projectId !== hit.id) {
      keepWorkRef.current = workItem.id
      setProjectId(hit.id)
    } else {
      setWorkId(workItem.id)
    }
    setFitToken((token) => token + 1)
    setAlertFitToken((token) => token + 1)
  }, [alertJump, projects, projectId, kind])

  /** DB 최신 속성으로 목록 한 행만 맞춤 — 레이어 상세 수정·조회 직후 */
  const refreshLedgerRow = useCallback(
    (consCodeRaw: string) => {
      const code = consCodeRaw.trim()
      if (!code) return
      void loadWtlConsDetail(kind === 'swl' ? 'swl' : 'wtl', code).then((result) => {
        const next = result.row
        if (!next) return
        setRows((prev) => {
          const idx = prev.findIndex(
            (item) => item.consCode === code || item.id === code
          )
          if (idx < 0) return prev
          const merged: WtlConsLedgerItem = { ...prev[idx]!, ...next, id: prev[idx]!.id }
          if (prev[idx] === merged) return prev
          const copy = prev.slice()
          copy[idx] = merged
          return copy
        })
      })
    },
    [kind]
  )

  /** 공사정보 저장·이력 되돌리기 — 즉시 반영 후 DB 재조회 */
  const applyWorkUpdate = useCallback(
    (next: WtlConsWork) => {
      const code = next.consCode.trim()
      if (!code) return
      setRows((prev) => {
        const idx = prev.findIndex(
          (item) => item.consCode === code || item.id === next.id || item.id === code
        )
        if (idx < 0) return prev
        const copy = prev.slice()
        copy[idx] = { ...prev[idx]!, ...next, id: prev[idx]!.id }
        return copy
      })
      refreshLedgerRow(code)
    },
    [refreshLedgerRow]
  )

  useEffect(() => {
    const ledgerKind = kind === 'swl' ? 'swl' : 'wtl'
    const take = () => {
      if (peekPendingConsLedgerJump(ledgerKind)) setMapJump((n) => n + 1)
    }
    take()
    window.addEventListener(CONS_LEDGER_JUMP_EVENT, take)
    return () => window.removeEventListener(CONS_LEDGER_JUMP_EVENT, take)
  }, [kind])

  useEffect(() => {
    const ledgerKind = kind === 'swl' ? 'swl' : 'wtl'
    const onRefresh = (evt: Event) => {
      const detail = (evt as CustomEvent<{ kind?: string; consCode?: string }>).detail
      if (detail?.kind !== ledgerKind) return
      const code = String(detail?.consCode ?? '').trim()
      if (code) refreshLedgerRow(code)
    }
    window.addEventListener(CONS_LEDGER_ROW_REFRESH_EVENT, onRefresh)
    return () => window.removeEventListener(CONS_LEDGER_ROW_REFRESH_EVENT, onRefresh)
  }, [kind, refreshLedgerRow])

  /** 지도 설명 모달 «조회» — 해당 사업·공사 행 선택 후 목록 스크롤 */
  useEffect(() => {
    const ledgerKind = kind === 'swl' ? 'swl' : 'wtl'
    const code = peekPendingConsLedgerJump(ledgerKind)
    if (!code || projects.length === 0) return
    const hit = projects.find((item) =>
      item.works.some((workItem) => workItem.consCode === code || workItem.id === code)
    )
    const workItem = hit?.works.find((item) => item.consCode === code || item.id === code)
    clearPendingConsLedgerJump(ledgerKind)
    if (!hit || !workItem) return
    pinProjectRef.current = hit.id
    skipAutoProjectRef.current = false
    setMapFocus(null)
    if (projectId !== hit.id) {
      keepWorkRef.current = workItem.id
      setProjectId(hit.id)
    } else {
      setWorkId(workItem.id)
    }
    setFitToken((token) => token + 1)
    setWorkScrollToken((token) => token + 1)
    refreshLedgerRow(code)
  }, [mapJump, projects, projectId, kind, refreshLedgerRow])

  /** 공사이력 정보박스 «조회» — 해당 공사 패널 + 관련탭 공사위치 */
  const openHistoryWork = useCallback(
    (codeRaw: string) => {
      const code = codeRaw.trim()
      if (!code || projects.length === 0) return
      const hit = projects.find((item) =>
        item.works.some((workItem) => workItem.consCode === code || workItem.id === code)
      )
      const workItem = hit?.works.find((item) => item.consCode === code || item.id === code)
      if (!hit || !workItem) return
      pinProjectRef.current = hit.id
      skipAutoProjectRef.current = false
      setMapFocus(null)
      setZoneId(null)
      pendingSelectZoneFromHistoryRef.current = true
      setRelatedTabLand({ tab: 'zone', token: Date.now() })
      if (projectId !== hit.id) {
        keepWorkRef.current = workItem.id
        setProjectId(hit.id)
      } else if (workId === workItem.id) {
        // 이미 같은 공사 — 구역 재로드 없음 → 현재 목록 첫 행 선택
        pendingSelectZoneFromHistoryRef.current = false
        setZoneId(zones[0]?.id ?? null)
        setFitToken((token) => token + 1)
        setWorkScrollToken((token) => token + 1)
        return
      } else {
        setWorkId(workItem.id)
      }
      setFitToken((token) => token + 1)
      setWorkScrollToken((token) => token + 1)
    },
    [projects, projectId, workId, zones]
  )

  const searchText = projectQuery.trim()
  const searchActive = searchText.length > 0
  const viewFilterActive = projectOnlyInView && inViewConsCodes != null
  /**
   * 선택 공사는 원래 순서를 유지한다. 검색·화면만에서 빠질 때만 그 순서 자리에 남긴다.
   * 선택 사업은 지도 이동으로 화면에서 빠져도 유지한다. 그 동안 화면 안 공사가 없으면
   * 다른 사업을 고르기 전까지 이 사업 공사를 남겨, 사업만 있고 공사목록이 비는 상태를 막는다.
   */
  const listedWorks = useMemo(() => {
    if (!project) return []
    const searched = !searchActive
      ? project.works
      : project.works.filter((item) => workMatchesConsQuery(item, searchText))
    let base = searched
    if (viewFilterActive && inViewConsCodes) {
      const inView = searched.filter((item) => inViewConsCodes.has(item.consCode))
      base = inView.length > 0 ? inView : searched
    }
    return keepSelectedInOrder(project.works, base, workId)
  }, [project, searchActive, searchText, workId, viewFilterActive, inViewConsCodes])

  useEffect(() => {
    setAlertOpen(false)
    setZoneId(null)
    setZones([])
    if (!workId) {
      setZoneLoading(false)
      return
    }
    // API는 공사코드 기준. work.id 가 코드와 다를 수 있음(샘플 w-gid)
    const consCode =
      projects.flatMap((p) => p.works).find((w) => w.id === workId)?.consCode?.trim() || workId
    setZoneLoading(true)
    let cancelled = false
    void loadWtlConsZones(consCode, kind)
      .then((zoneResult) => {
        if (cancelled) return
        setZones(zoneResult.zones)
        // 공사이력 «조회»로 들어온 경우 → 공사위치 첫 행 선택(지도·목록 맞춤)
        if (pendingSelectZoneFromHistoryRef.current) {
          pendingSelectZoneFromHistoryRef.current = false
          const firstId = zoneResult.zones[0]?.id ?? null
          setZoneId(firstId)
        }
      })
      .catch(() => {
        if (!cancelled) {
          setZones([])
          pendingSelectZoneFromHistoryRef.current = false
        }
      })
      .finally(() => {
        if (!cancelled) setZoneLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [workId, kind, projects])

  return (
    <>
      <div className="pointer-events-auto shrink-0">
        <MapSideListPanel
          width={listWidth}
          minWidth={LIST_MIN}
          maxWidth={LIST_MAX}
          leftOffsetPx={leftOffsetPx}
          onWidthChange={setListWidth}
        >
          <div className="standard-panel-root">
            <div className="standard-panel-header">
              <span className="standard-panel-title">{getConsLedgerVariant(kind).title}</span>
              <button type="button" className="standard-panel-close" onClick={onClose} aria-label="닫기">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="flex min-h-0 flex-1 flex-col">
              <div className="flex min-h-0 flex-[0.95] flex-col border-b border-border">
                <div className="shrink-0 space-y-1.5 border-b border-border px-3 py-2">
                  <div className="flex items-center justify-between gap-2">
                    <div className="text-[11px] font-semibold text-foreground">사업목록</div>
                    {projectOnlyInView && inViewLoading ? (
                      <span className="text-[10px] text-muted-foreground">화면 조회 중…</span>
                    ) : null}
                  </div>
                  <label className="flex cursor-pointer items-center gap-1.5 text-[11px] text-foreground">
                    <input
                      type="checkbox"
                      className="cursor-pointer"
                      checked={projectOnlyInView}
                      onChange={(e) => setProjectOnlyInView(e.target.checked)}
                    />
                    화면에 보이는 사업만 표시합니다
                  </label>
                  <div className="flex items-center gap-1.5">
                    <div className="relative min-w-0 flex-1">
                      <Search className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                      <input
                        type="search"
                        value={projectQuery}
                        onChange={(e) => setProjectQuery(e.target.value)}
                        placeholder="통합검색"
                        className="h-8 w-full rounded border border-border bg-background pl-7 pr-2 text-[11px] text-foreground outline-none placeholder:text-muted-foreground focus:border-primary"
                      />
                    </div>
                    <button
                      type="button"
                      title="검색·필터 초기화"
                      onClick={() => {
                        setProjectQuery('')
                        setEmdSelected('')
                        setRiSelected('')
                        setSupplyBlock('')
                      }}
                      className="inline-flex h-8 shrink-0 items-center gap-1 rounded border border-border bg-background px-2 text-[11px] font-medium text-foreground hover:bg-muted/50"
                    >
                      <RefreshCw className="h-3.5 w-3.5 shrink-0" strokeWidth={2} aria-hidden />
                      초기화
                    </button>
                  </div>
                  <div className="grid grid-cols-3 gap-1.5">
                    <select
                      value={emdSelected}
                      onChange={(e) => setEmdSelected(e.target.value)}
                      className="h-8 min-w-0 rounded border border-border bg-background px-1.5 text-[11px] text-foreground outline-none focus:border-primary"
                      aria-label="읍면동"
                    >
                      <option value="">읍면동</option>
                      {emdOptions.map((opt) => (
                        <option key={opt.code} value={opt.code}>
                          {opt.name}
                        </option>
                      ))}
                    </select>
                    <select
                      value={riSelected}
                      onChange={(e) => setRiSelected(e.target.value)}
                      disabled={!emdSelected}
                      className="h-8 min-w-0 rounded border border-border bg-background px-1.5 text-[11px] text-foreground outline-none focus:border-primary disabled:cursor-not-allowed disabled:opacity-60"
                      aria-label="리"
                    >
                      <option value="">리</option>
                      {riOptions.map((opt) => (
                        <option key={opt.code} value={opt.code}>
                          {opt.name}
                        </option>
                      ))}
                    </select>
                    <select
                      value={supplyBlock}
                      onChange={(e) => setSupplyBlock(e.target.value)}
                      className="h-8 min-w-0 rounded border border-border bg-background px-1.5 text-[11px] text-foreground outline-none focus:border-primary"
                      aria-label="급수블록"
                    >
                      <option value="">급수블록</option>
                      {WTL_CONS_SUPPLY_BLOCKS.map((block) => (
                        <option key={block} value={block}>
                          {block}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
                <ul className="min-h-0 flex-1 overflow-y-auto">
                  {listLoading ? (
                    <li className="px-3 py-8 text-center text-xs text-muted-foreground">사업 목록을 불러오는 중…</li>
                  ) : listError ? (
                    <li className="px-3 py-8 text-center text-xs text-muted-foreground">{listError}</li>
                  ) : projectOnlyInView && inViewConsCodes == null ? (
                    <li className="px-3 py-8 text-center text-xs text-muted-foreground">화면 범위 조회 중…</li>
                  ) : displayProjects.length === 0 ? (
                    <li className="px-3 py-8 text-center text-xs text-muted-foreground">
                      {projectOnlyInView
                        ? '화면에 보이는 사업이 없습니다.'
                        : '검색 결과가 없습니다.'}
                    </li>
                  ) : (
                    displayProjects.map((item) => (
                      <ProjectRow
                        key={item.id}
                        project={item}
                        active={item.id === projectId}
                        buttonRef={item.id === projectId ? activeProjectRef : undefined}
                        onSelect={() => {
                          pinProjectRef.current = null
                          setMapFocus(null)
                          setWorkId(null)
                          // 같은 사업 다시 선택 → 사업·공사 모두 해제(초기)
                          if (item.id === projectId) {
                            skipAutoProjectRef.current = true
                            setProjectId(null)
                            setFitToken((token) => token + 1)
                            return
                          }
                          skipAutoProjectRef.current = false
                          setProjectId(item.id)
                          setFitToken((token) => token + 1)
                        }}
                      />
                    ))
                  )}
                </ul>
              </div>

              {project && (
                <div className="flex min-h-0 flex-[1.2] flex-col overflow-hidden">
                  <div className="shrink-0 border-b border-border px-3 py-1.5 text-[11px] font-semibold text-foreground">
                    사업 상세정보
                  </div>
                  <div className="shrink-0 max-h-[38%] overflow-y-auto border-b border-border p-2">
                    <ProjectInfo project={project} />
                  </div>
                  <div className="flex shrink-0 items-center justify-between gap-2 px-3 py-1.5 text-[11px] font-semibold text-foreground">
                    <div className="min-w-0 truncate">
                      공사목록
                      <span className="ml-1 font-normal text-muted-foreground">
                        {searchActive
                          ? `검색 ${listedWorks.length}건`
                          : viewFilterActive
                            ? `${listedWorks.length}건`
                            : `${project.workCount}건${project.changeCount > 0 ? ` · 변경 ${project.changeCount}` : ''}`}
                      </span>
                    </div>
                    <label className="flex shrink-0 items-center gap-1 font-normal text-muted-foreground">
                      사업 전체 도형
                      <Switch
                        checked={!work || showAllProjectGeoms}
                        disabled={!work}
                        onCheckedChange={setShowAllProjectGeoms}
                        aria-label="사업 전체 도형"
                        title="같은 사업의 다른 공사 도형을 함께 표시합니다"
                      />
                    </label>
                  </div>
                  <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-2">
                    <WorkList
                      works={listedWorks}
                      projectName={project.name}
                      selectedId={workId}
                      scrollToken={workScrollToken}
                      empty={
                        searchActive
                          ? '검색된 공사가 없습니다.'
                          : viewFilterActive
                            ? '화면에 보이는 공사가 없습니다.'
                            : '공사가 없습니다.'
                      }
                      onSelect={(item) => {
                        setMapFocus(null)
                        // 같은 공사 다시 선택 → 공사 해제, 사업만 남은 상태
                        if (item.id === workId) {
                          setWorkId(null)
                          // 여러 공사 사업만 사업 전체 범위로 다시 맞춤. 단건은 shp 동일
                          if ((project?.works.length ?? 0) > 1) {
                            setFitToken((token) => token + 1)
                          }
                          return
                        }
                        const fromProjectOnly = !workId
                        const singleWork = (project?.works.length ?? 0) === 1
                        setWorkId(item.id)
                        // 단건 사업: 사업 선택 때 이미 같은 shp로 맞춤 → 공사행에서 또 안 옮김
                        if (fromProjectOnly && singleWork) return
                        setFitToken((token) => token + 1)
                      }}
                    />
                  </div>
                </div>
              )}
            </div>
          </div>
        </MapSideListPanel>
      </div>

      {detailOpen && work && (
        <div className="pointer-events-auto shrink-0">
          <MapSideListPanel
            width={detailWidth}
            minWidth={DETAIL_MIN}
            maxWidth={DETAIL_MAX}
            leftOffsetPx={leftOffsetPx + listWidth}
            onWidthChange={setDetailWidth}
            contentClassName="overflow-hidden"
          >
            <div className="standard-panel-root">
              <div className="standard-panel-header">
                <span className="standard-panel-title truncate pr-2">{work.name}</span>
                <button
                  type="button"
                  className="standard-panel-close"
                  aria-label="닫기"
                  onClick={() => {
                    setMapFocus(null)
                    setWorkId(null)
                  }}
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <div className="flex min-h-0 flex-1 flex-col">
                <div className="min-h-0 flex-1 overflow-y-auto p-2">
                  <div className="mb-1.5 flex items-center justify-between gap-2">
                    <p className="text-[11px] font-semibold text-foreground">공사정보</p>
                    <div className="flex shrink-0 items-center gap-1">
                      {workEditActions?.canEdit ? (
                        !workEditActions.editing ? (
                          <button
                            type="button"
                            className="inline-flex h-7 items-center gap-1 rounded border border-border bg-background px-2 text-[11px] text-foreground hover:bg-muted/50"
                            title="수정"
                            onClick={workEditActions.beginEdit}
                          >
                            <Pencil className="h-3.5 w-3.5 text-primary" aria-hidden />
                            수정
                          </button>
                        ) : (
                          <>
                            <button
                              type="button"
                              className="inline-flex h-7 items-center rounded border border-border bg-background px-2 text-[11px] text-foreground hover:bg-muted/50 disabled:opacity-50"
                              title="취소"
                              disabled={workEditActions.saving}
                              onClick={workEditActions.cancelEdit}
                            >
                              취소
                            </button>
                            <button
                              type="button"
                              className="inline-flex h-7 items-center rounded border border-primary bg-primary px-2 text-[11px] text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
                              title={workEditActions.saving ? '저장 중…' : '저장'}
                              disabled={workEditActions.saving}
                              onClick={workEditActions.save}
                            >
                              {workEditActions.saving ? '저장 중…' : '저장'}
                            </button>
                          </>
                        )
                      ) : null}
                      <button
                        type="button"
                        className="inline-flex h-7 items-center gap-1 rounded border border-border bg-background px-2 text-[11px] text-foreground hover:bg-muted/50"
                        title="데이터 이력관리"
                        onClick={() =>
                          setRelatedTabLand({ tab: 'dataHistory', token: Date.now() })
                        }
                      >
                        <History className="h-3.5 w-3.5 text-primary" aria-hidden />
                        이력
                      </button>
                      <button
                        type="button"
                        className="inline-flex h-7 items-center gap-1 rounded border border-border bg-background px-2 text-[11px] text-foreground hover:bg-muted/50"
                        onClick={() => setAlertOpen(true)}
                      >
                        <Bell className="h-3.5 w-3.5 text-primary" aria-hidden />
                        알림설정
                      </button>
                    </div>
                  </div>
                  {kind !== 'swl' ? (
                    <SupplyZoneChips text={supplyZoneText} className="mb-1.5" />
                  ) : null}
                  <WtlConsWorkAttrTable
                    work={work}
                    kind={kind}
                    onUpdated={applyWorkUpdate}
                    onFieldsReady={setDetailFields}
                    onEditActionsChange={setWorkEditActions}
                  />
                </div>
                <WtlConsRelatedTabs
                  zones={zones}
                  zoneId={zoneId}
                  onSelectZone={(id) => {
                    setMapFocus(null)
                    setZoneId((prev) => (prev === id ? null : id))
                  }}
                  onFocus={(focus) => {
                    // zoneId 유지 필수 — 지우면 조회 범위가 흔들림(관련탭 UX 의도).
                    // 포커스 중 구역 검정 스타일만 지도 훅에서 끔.
                    setMapFocus(focus)
                  }}
                  onRelatedFacilities={setRelatedFacilities}
                  onlyInView={onlyInView}
                  onOnlyInViewChange={setOnlyInView}
                  workGeom4326={work ? geomByCode[work.consCode] ?? null : null}
                  kind={kind}
                  consCode={work?.consCode ?? null}
                  activeZone={activeZone}
                  zoneLoading={zoneLoading}
                  onOpenHistoryWork={openHistoryWork}
                  tabLand={relatedTabLand}
                  attachCount={attachCount}
                  attachPanel={
                    <ServiceFileFolderAttachPanel
                      serEng={ledgerVariant.serEng}
                      layerSegment={ledgerVariant.mainTable}
                      keyValue={work.consCode}
                      zipLabel={work.name || work.consCode}
                      hideTitle
                      presetFolders={CONS_ATTACH_PRESET_FOLDERS}
                      onCountChange={setAttachCount}
                    />
                  }
                  historyWork={work}
                  historyFields={detailFields}
                  onHistoryReverted={() => {
                    if (work?.consCode) refreshLedgerRow(work.consCode)
                  }}
                />
              </div>
            </div>
          </MapSideListPanel>
          <WtlConsAlertSettingsDialog
            open={alertOpen}
            onOpenChange={setAlertOpen}
            workId={work.id}
            workName={work.name}
            kind={kind === 'swl' ? 'swl' : 'wtl'}
            startDate={work.startDate}
            doneDate={work.doneDate || work.sdoneDate}
          />
        </div>
      )}
    </>
  )
}

function ProjectRow({
  project,
  active,
  buttonRef,
  onSelect,
}: {
  project: WtlConsProject
  active: boolean
  buttonRef?: Ref<HTMLButtonElement>
  onSelect: () => void
}) {
  return (
    <li className={cn(active && SELECTED_STICKY_ROW)}>
      <button
        ref={buttonRef}
        type="button"
        onClick={onSelect}
        className={cn(
          'flex w-full items-center gap-2 border-b border-border px-3 py-1.5 text-left text-[11px]',
          active ? SELECTED_STICKY_ROW : 'hover:bg-muted/50'
        )}
      >
        <span className="min-w-0 flex-1 truncate font-medium text-foreground" title={project.name}>
          {project.name}
        </span>
        <span className="shrink-0 tabular-nums text-muted-foreground" title="기간">
          {project.periodLabel}
        </span>
        <span className="w-[7.5rem] shrink-0 truncate text-right tabular-nums text-muted-foreground" title="총괄금액">
          {project.totalAmountLabel}
        </span>
      </button>
    </li>
  )
}

function ProjectInfo({ project }: { project: WtlConsProject }) {
  return (
    <div className="overflow-hidden rounded border border-border">
      <AttrRow label={WTL_CONS_FIELD_LABEL.projectName} value={project.name} />
      <AttrRow label={WTL_CONS_FIELD_LABEL.location} value={project.location} />
      <AttrRow label={WTL_CONS_FIELD_LABEL.amountPre} value={project.amountPreLabel} />
      <AttrRow label={WTL_CONS_FIELD_LABEL.amountAft} value={project.amountAftLabel} />
      <AttrRow label={WTL_CONS_FIELD_LABEL.startDate} value={project.startDate} />
      <AttrRow label={WTL_CONS_FIELD_LABEL.doneDate} value={project.doneDate} />
      <AttrRow label={WTL_CONS_FIELD_LABEL.descript} value={project.descript} />
    </div>
  )
}

function WorkList({
  works,
  projectName,
  selectedId,
  scrollToken = 0,
  onSelect,
  empty = '공사가 없습니다.',
}: {
  works: WtlConsWork[]
  projectName: string
  selectedId: string | null
  scrollToken?: number
  onSelect: (work: WtlConsWork) => void
  empty?: string
}) {
  const selectedRef = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    selectedRef.current?.scrollIntoView({ block: 'nearest' })
  }, [selectedId, scrollToken, works])
  if (works.length === 0) {
    return <p className="py-8 text-center text-xs text-muted-foreground">{empty}</p>
  }
  return (
    <ul className="rounded border border-border">
      {works.map((w) => {
        const label = works.length === 1 ? w.name.trim() || '—' : workListDisplayName(w.name, projectName)
        const selected = selectedId === w.id
        return (
          <li key={w.id} className={cn(selected && SELECTED_STICKY_ROW)}>
            <button
              ref={selected ? selectedRef : undefined}
              type="button"
              onClick={() => onSelect(w)}
              className={cn(
                'flex w-full items-center gap-2 border-b border-border px-2 py-1.5 text-left text-[11px] last:border-b-0',
                selected ? SELECTED_STICKY_ROW : 'hover:bg-muted/50'
              )}
            >
              <span className="min-w-0 flex-1 truncate font-medium text-foreground" title={w.name}>
                {workHasChange(w) ? (
                  <span className="mr-1 inline-block rounded bg-amber-100 px-1 text-[9px] font-semibold text-amber-800">
                    변경
                  </span>
                ) : null}
                {label}
              </span>
              <span className="w-[4.5rem] shrink-0 truncate tabular-nums text-muted-foreground" title={workPeriodLabel(w)}>
                {workPeriodLabel(w)}
              </span>
              <span className="w-[6.5rem] shrink-0 truncate text-right tabular-nums text-muted-foreground" title={workAmountLabel(w)}>
                {workAmountLabel(w)}
              </span>
            </button>
          </li>
        )
      })}
    </ul>
  )
}
