'use client'

/**
 * =============================================================================
 * [공사대장 · 관련탭 UX 의도 — 임의로 바꾸지 말 것]
 * =============================================================================
 *
 * ■ 맵무브 흐름 (지도 훅 useWtlConsMapLayer 와 한 세트)
 * 1. 공사 선택 → 전체 줌아웃(맞춤)
 * 2. 공사위치 선택 → (전체가 작으면) 줌인 / 이미 가까우면 유지
 * 3. 관련시설·필지 등 클릭 → 맵무브·줌 없음(강조만)
 *
 * ■ 탭 조회 범위 (필지·관련시설·건물·수용가·공사위치 목록 · 첨부파일은 별도)
 * - «선택한 공사위치 1개»가 아님. 해당 공사 공사위치 전체.
 * - 공사위치 행 선택 = 줌·강조만. zoneId 를 지워 조회 범위를 바꾸지 말 것.
 * - «화면에 보이는 시설만»은 이 탭들의 건수·목록을 바꾸지 않는다.
 *
 * ■ «화면에 보이는 시설만» 체크
 * - UI·필터 모두 공사이력만. 다른 탭으로 옮겨도 체크 상태는 유지하고 그 탭 건수는 그대로.
 * - ON → 지금 지도에 겹치는 공사위치와 교차하는 공사이력만. OFF → 공사 전체.
 * - 휠 중엔 moveend 후 공사이력만 갱신.
 *
 * ■ 관련시설 API areaWkts5181
 * - 구역 여러 개를 배열로 넣으면 서버가 AND(동시 교차) → 시설 전부 탈락.
 * - 합친 WKT(컬렉션) 1건으로 넣을 것.
 *
 * ■ 관련시설 아이콘 (wtlConsRelatedStyle)
 * - GeoServer 해당 레이어 SLD에 적힌 ExternalGraphic만 사용.
 * - ftr_cde 마다 아이콘 파일이 있는 게 아님 → `{layer}_{ftr_cde}.svg` 임의 조합 금지.
 * - SLD 조건에 코드가 있으면 styleCode로 고르고, 없으면 스타일 기본 심볼.
 *
 * 지도 맞춤 상세: useWtlConsMapLayer 파일 상단 주석.
 * =============================================================================
 */

import {
  cloneElement,
  isValidElement,
  useEffect,
  useMemo,
  useState,
  type ReactElement,
  type ReactNode,
} from 'react'
import type { Extent } from 'ol/extent'
import OlGeoJSON from 'ol/format/GeoJSON'
import WKT from 'ol/format/WKT'
import { call } from '@/lib/api'
import { getConsLedgerVariant, type ConsLedgerKind } from '@/lib/consLedgerVariant'
import { ownGbnLabel } from '@/lib/privateLandAnalysisLayers'
import type { DefineFieldLike } from '../../../_mapComponents/standard/defineLayerRowUtils'
import {
  WtlFacilityDataHistoryTab,
  type WtlDataHistorySourceRow,
} from '../facility/WtlFacilityDataHistoryTab'
import { workToHistoryRecord } from './WtlConsWorkAttrTable'
import { cn } from '@/lib/utils'
import { useMapContext } from '../../../_mapComponents/MapContext'
import { getRowValueByField } from '../../../_mapComponents/standard/defineLayerRowUtils'
import { MAP_AUTO_NAV_MAX_ZOOM } from '../../../_mapComponents/config/mapDefaults'
import { scheduleFitMapToExtent3857 } from '../../../_mapComponents/config/mapAutoNavigation'
import { getParcelExtent3857 } from '../../../_mapComponents/layerRowEdit/layerRowParcelUtils'
import { useLayerRowParcelHighlight } from '../../../_mapComponents/layerRowEdit/useLayerRowParcelHighlight'
import type { LayerRowParcelItem } from '../../../_mapComponents/layerRowEdit/types'
import { WtlConsParcelListVariants } from './WtlConsParcelListVariants'
import { useWtlConsParcelOwnGbnLayer } from './useWtlConsParcelOwnGbnLayer'
import { getWtlNetLayerDef, WTL_NET_LAYER_DEFS, WTL_NET_ZONE_LAYER_KEYS } from '../networkMap/wtlNetworkLayerCatalog'
import { wtlNetKorNameForTable } from '../networkMap/wtlNetworkMapSources'
import type { WtlNetworkRow } from '../networkMap/wtlNetworkTypes'
import { wkt5181ToRing4326 } from '../spatialAnalysis/outage/wtlOutageGeom'
import { geom4326ToWkt5181, loadWtlConsIntersecting, type WtlConsGeom4326 } from './wtlConsLedgerApi'
import {
  shortYearDate,
  workAmountLabel,
  WTL_CONS_FIELD_LABEL,
  type WtlConsWork,
} from './wtlConsUtils'
import { WtlConsHistoryFocusFloating } from './WtlConsHistoryFocusFloating'
import {
  extentOfVisibleMap,
  type WtlConsMapFocus,
  type WtlConsMapFocusTooltip,
  type WtlConsRelatedFacility,
} from './useWtlConsMapLayer'

export type WtlConsZone = {
  id: string
  location: string
  note: string
  geomWkt5181: string | null
}

export type RelatedTab =
  | 'zone'
  | 'facility'
  | 'parcel'
  | 'building'
  | 'customer'
  | 'cons'
  | 'attach'
  | 'dataHistory'

type ParcelRow = {
  address: string
  pnu: string
  jimok?: string
  /** 소유구분(개인·국유지 등) — 사유지분석 목록과 동일 */
  ownGbn?: string
  areaSqm?: number
  geometry3857?: Record<string, unknown> | null
}

type BuildingRow = {
  id: string
  kind?: 'building' | 'buildingGroup'
  pnu?: string
  bldNm: string
  jimok: string
  addr: string
  jibun: string
  platLoc: string
  geometry3857?: Record<string, unknown> | null
}

type CustomerRow = {
  id: string
  name: string
  address: string
  meterNo: string
  point?: [number, number] | null
}

type ConsRow = {
  id: string
  name: string
  location: string
  doneDate: string
  amount: string
  geom?: GeoJSON.Geometry | null
}

/** 관망조회 시설. 급수전계량기·업데이트 내역·급수구역·분구·블록은 제외 */
const FACILITY_LAYER_SKIP = new Set<string>([
  'wtl_meta_ps',
  'wtl_task_as',
  ...WTL_NET_ZONE_LAYER_KEYS,
])
const FACILITY_LAYER_KEYS = WTL_NET_LAYER_DEFS.filter(
  (d) => d.table && !FACILITY_LAYER_SKIP.has(d.key) && !d.key.startsWith('swl_')
).map((d) => d.key)

/** 하수 공사대장 관련시설: 하수 관망 레이어(처리분구·배수구역·업데이트 영역 제외) */
const SWL_FACILITY_SKIP = new Set<string>(['swl_aodp_as', 'swl_dodp_as', 'swl_aodr_as', 'swl_dodr_as', 'swl_bssb_as', 'swl_task_as'])
const SWL_FACILITY_LAYER_KEYS = WTL_NET_LAYER_DEFS.filter(
  (d) => d.key.startsWith('swl_') && !SWL_FACILITY_SKIP.has(d.key)
).map((d) => d.key)

/** 하수 관련시설 — 방류·차집 등 대장과 무관한 레이어 제외 */
const SWL_FACILITY_SKIP = new Set<string>([
  'swl_aodp_as',
  'swl_dodp_as',
  'swl_aodr_as',
  'swl_dodr_as',
  'swl_bssb_as',
  'swl_task_as',
])
const SWL_FACILITY_LAYER_KEYS = WTL_NET_LAYER_DEFS.filter(
  (d) => d.key.startsWith('swl_') && !SWL_FACILITY_SKIP.has(d.key)
).map((d) => d.key)

/** 관련탭 배지 미리조회 — 첫 페인트 후 살짝 미룸 */
const RELATED_PREFETCH_MS = 80

function facilityStyleCode(row: WtlNetworkRow): string | null {
  const record = row.record
  if (!record || typeof record !== 'object') return null
  const lower: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(record)) {
    lower[k.toLowerCase()] = v
  }
  const raw =
    getRowValueByField(record, 'ftr_cde') ??
    record.ftr_cde ??
    record.FTR_CDE ??
    lower.ftr_cde ??
    null
  const code = String(raw ?? '')
    .trim()
    .toUpperCase()
  return code || null
}

/** GeoServer 스타일명 = layerKey (코드별 스타일명으로 치환하지 않음 — 파일 상단 아이콘 의도) */
function facilityStyleName(row: WtlNetworkRow): string {
  return String(row.layerKey ?? '').trim()
}

function facilitiesToMapItems(rows: WtlNetworkRow[]): WtlConsRelatedFacility[] {
  const items: WtlConsRelatedFacility[] = []
  for (const row of rows) {
    const geom = row.geom
    if (!geom || typeof geom !== 'object' || !('type' in geom)) continue
    const styleName = facilityStyleName(row)
    if (!styleName) continue
    items.push({
      id: row.id,
      geom: geom as unknown as Record<string, unknown>,
      projection: 'EPSG:4326',
      styleName,
      styleCode: facilityStyleCode(row),
    })
  }
  return items
}

/** 구분 칸은 테이블 키가 아니라 레이어 한글명 */
function facilityKindLabel(layerKey: string): string {
  return wtlNetKorNameForTable(layerKey) || layerKey
}

/** 이름 칸에 실제로 들어온 필드의 한글명. 관라벨 → 관리번호 → 행번호 순 */
const NAME_FIELD_LABEL: Record<string, string> = {
  pip_lbl: '관라벨',
  ftr_idn: '관리번호',
  ogc_fid: '행번호',
  gai_nam: '취수장명',
  pur_nam: '정수장명',
  srv_nam: '배수지명',
  prs_nam: '가압장명',
  met_num: '계량기기물번호',
  hom_num: '수용가번호',
}

function nameFieldsInOrder(layerKey: string): string[] {
  const expr =
    getWtlNetLayerDef(layerKey)?.nameExpr ??
    `COALESCE(NULLIF(trim(ftr_idn::text),''), ogc_fid::text)`
  const skip = new Set(['coalesce', 'nullif', 'trim', 'text'])
  const fields: string[] = []
  for (const match of expr.matchAll(/\b([a-z][a-z0-9_]*)\b/gi)) {
    const field = match[1].toLowerCase()
    if (skip.has(field) || fields.includes(field)) continue
    fields.push(field)
  }
  if (!fields.includes('ogc_fid')) fields.push('ogc_fid')
  return fields
}

function facilityNameTitle(row: WtlNetworkRow): string {
  const record = row.record ?? null
  for (const field of nameFieldsInOrder(row.layerKey)) {
    if (field === 'ogc_fid') return '행번호'
    const text = String(record ? (getRowValueByField(record, field) ?? '') : '').trim()
    if (text) return NAME_FIELD_LABEL[field] ?? '관리번호'
  }
  return '행번호'
}

const TABS: { id: RelatedTab; label: string }[] = [
  { id: 'zone', label: '공사위치' },
  { id: 'facility', label: '관련시설' },
  { id: 'parcel', label: '필지목록' },
  { id: 'building', label: '관련건물' },
  { id: 'customer', label: '수용가' },
  { id: 'cons', label: '공사이력' },
  { id: 'attach', label: '첨부파일' },
  { id: 'dataHistory', label: '데이터 이력관리' },
]

const geoJsonFormat = new OlGeoJSON()
const wktFormat = new WKT()

function geomIntersectsView(
  geom: Record<string, unknown> | GeoJSON.Geometry | null | undefined,
  dataProjection: string,
  viewExtent: Extent | null
): boolean {
  if (!viewExtent || !geom || typeof geom !== 'object' || !('type' in geom)) return false
  try {
    const geometry = geoJsonFormat.readGeometry(geom, {
      dataProjection,
      featureProjection: 'EPSG:3857',
    })
    // bbox끼리 비교하면 멀리 있는 큰 도형도 걸려 오탐 — 실제 교차만
    return geometry.intersectsExtent(viewExtent)
  } catch {
    return false
  }
}

function wkt5181IntersectsView(wkt: string | null | undefined, viewExtent: Extent | null): boolean {
  if (!viewExtent || !wkt?.trim()) return false
  try {
    const geometry = wktFormat.readGeometry(wkt, {
      dataProjection: 'EPSG:5181',
      featureProjection: 'EPSG:3857',
    })
    return geometry.intersectsExtent(viewExtent)
  } catch {
    return false
  }
}

/** 여러 공사위치 WKT(5181)를 한 검색 범위로 */
function collectWkt5181(wkts: Array<string | null | undefined>): string | null {
  const list = wkts.map((w) => String(w ?? '').trim()).filter(Boolean)
  if (list.length === 0) return null
  if (list.length === 1) return list[0]!
  return `GEOMETRYCOLLECTION(${list.join(',')})`
}

type Tone = {
  tabWrap: string
  tabOn: string
  tabOff: string
  count: string
  body: string
  card: string
  head: string
  headPad: string
  row: string
  rowOn: string
  rowOff: string
  cell: string
  empty: string
}

const TONE_V0: Tone = {
  /** 4열 기준 줄바꿈 — 둘째 줄(3칸)도 flex-1로 가로 full 균등 */
  tabWrap: 'flex shrink-0 flex-wrap border-b border-border',
  tabOn:
    'h-8 min-w-0 flex-1 basis-1/4 border-b-2 border-primary bg-primary/5 px-1 text-[11px] -mb-px font-semibold text-primary',
  tabOff:
    'h-8 min-w-0 flex-1 basis-1/4 border-b-2 border-transparent px-1 text-[11px] -mb-px text-muted-foreground hover:bg-muted/40 hover:text-foreground',
  count: 'ml-0.5 text-[10px]',
  body: 'min-h-0 flex-1 overflow-y-auto px-2 pb-2 pt-1.5',
  card: 'overflow-hidden rounded border border-border',
  head: 'flex border-b border-border bg-muted/50 text-xs font-semibold text-foreground',
  headPad: 'px-2 py-1.5',
  row: 'flex w-full items-center border-b border-border text-left text-xs last:border-b-0',
  rowOn: 'bg-primary/10 text-primary',
  rowOff: 'text-foreground hover:bg-muted/50',
  cell: 'px-2 py-1.5',
  empty: 'py-8 text-center text-xs text-muted-foreground',
}

type Props = {
  zones: WtlConsZone[]
  zoneId: string | null
  onSelectZone: (id: string) => void
  onFocus?: (focus: WtlConsMapFocus | null) => void
  /** 관련시설 도형 → 공사대장 전용 벡터(지하시설물 패널과 무관) */
  onRelatedFacilities?: (items: WtlConsRelatedFacility[]) => void
  /** «화면에 보이는 시설만» — 부모(Shell)가 소유. 목록 필터·맵무브 억제 동기 */
  onlyInView: boolean
  onOnlyInViewChange: (onlyInView: boolean) => void
  /** 선택한 공사의 본표 도형. 필지·공사대장 겹침은 이 도형 기준 */
  workGeom4326?: WtlConsGeom4326 | null
  kind?: Extract<ConsLedgerKind, 'wtl' | 'swl'>
  consCode?: string | null
  activeZone: WtlConsZone | null
  zoneLoading?: boolean
  /** 공사이력 정보박스 «조회» → 해당 공사 패널 */
  onOpenHistoryWork?: (consCode: string) => void
  /** 외부에서 관련탭 강제(조회 후 공사위치 등) */
  tabLand?: { tab: RelatedTab; token: number } | null
  /** 첨부파일 탭 건수·본문 (2번째 패널 하단 탭) */
  attachCount?: number
  attachPanel?: ReactNode
  /** 데이터 이력관리 — 선택 공사 행·define 필드 */
  historyWork?: WtlConsWork | null
  historyFields?: DefineFieldLike[]
  onHistoryReverted?: () => void
}

export function WtlConsRelatedTabs({
  zones,
  zoneId,
  onSelectZone,
  onFocus,
  onRelatedFacilities,
  onlyInView,
  onOnlyInViewChange,
  workGeom4326 = null,
  kind = 'wtl',
  consCode = null,
  activeZone: _activeZone,
  zoneLoading = false,
  onOpenHistoryWork,
  tabLand = null,
  attachCount = 0,
  attachPanel = null,
  historyWork = null,
  historyFields = [],
  onHistoryReverted,
}: Props) {
  void _activeZone // 선택=줌·강조만. 탭 조회 범위에는 쓰지 않음
  const tone = TONE_V0
  const mapContext = useMapContext()
  const [tab, setTab] = useState<RelatedTab>('zone')
  const [pickedId, setPickedId] = useState<string | null>(null)
  const [parcelIdx, setParcelIdx] = useState<number | null>(null)
  const [highlightParcel, setHighlightParcel] = useState<LayerRowParcelItem | null>(null)
  const [facilities, setFacilities] = useState<WtlNetworkRow[]>([])
  const [parcels, setParcels] = useState<ParcelRow[]>([])
  const [buildings, setBuildings] = useState<BuildingRow[]>([])
  const [customers, setCustomers] = useState<CustomerRow[]>([])
  const [consRows, setConsRows] = useState<ConsRow[]>([])
  const [viewExtent, setViewExtent] = useState<Extent | null>(null)
  /** 공사이력 드래그 상세 창 */
  const [historyFocus, setHistoryFocus] = useState<WtlConsMapFocus | null>(null)

  const workWkt = useMemo(() => geom4326ToWkt5181(workGeom4326), [workGeom4326])

  /** 지도 화면 범위 — 이동·줌·패널 패딩 변경 시 즉시 반영(체크 ON 카운트용) */
  useEffect(() => {
    const map = mapContext?.mapInstanceRef?.current
    if (!map || !mapContext?.mapReady) return
    const view = map.getView()
    let raf = 0
    const refresh = () => {
      if (raf) cancelAnimationFrame(raf)
      raf = requestAnimationFrame(() => {
        raf = 0
        const next = extentOfVisibleMap(map)
        setViewExtent((prev) => {
          if (!next) return null
          if (
            prev &&
            prev[0] === next[0] &&
            prev[1] === next[1] &&
            prev[2] === next[2] &&
            prev[3] === next[3]
          ) {
            return prev
          }
          return next as Extent
        })
      })
    }
    const onPadding = (evt: { key?: string }) => {
      if (evt.key === 'padding') refresh()
    }
    refresh()
    // 줌·드래그 중에는 갱신하지 않음 — 휠 조작 중 목록/조회가 끼어들면 맵이 다시 맞춰지는 것처럼 보임
    map.on('moveend', refresh)
    view.on('propertychange', onPadding)
    return () => {
      if (raf) cancelAnimationFrame(raf)
      map.un('moveend', refresh)
      view.un('propertychange', onPadding)
    }
  }, [mapContext?.mapInstanceRef, mapContext?.mapReady])

  // 체크 ON으로 돌아올 때 현재 화면 범위로 한 번 더 맞춤
  useEffect(() => {
    if (!onlyInView) return
    const map = mapContext?.mapInstanceRef?.current
    if (!map || !mapContext?.mapReady) return
    const next = extentOfVisibleMap(map)
    setViewExtent(next ? (next as Extent) : null)
  }, [onlyInView, mapContext?.mapInstanceRef, mapContext?.mapReady])

  /**
   * 공사위치·관련시설·필지·건물·수용가 = 이 공사 구역 전체.
   * 화면 체크는 공사이력 WKT만 좁힌다.
   */
  const scopeWktList = useMemo(
    () =>
      zones
        .map((z) => z.geomWkt5181?.trim())
        .filter((w): w is string => Boolean(w)),
    [zones]
  )

  const consScopeWktList = useMemo(() => {
    if (!onlyInView || !viewExtent) return scopeWktList
    return zones
      .filter((z) => wkt5181IntersectsView(z.geomWkt5181, viewExtent))
      .map((z) => z.geomWkt5181?.trim())
      .filter((w): w is string => Boolean(w))
  }, [onlyInView, viewExtent, zones, scopeWktList])

  /**
   * 관련 탭 조회 WKT: 이 공사 공사위치 전체 합집합.
   * 구역 데이터가 아예 없을 때만 공사 본표로 대체.
   */
  const scopeWktLive = useMemo(() => {
    const fromZones = collectWkt5181(scopeWktList)
    if (fromZones) return fromZones
    if (zones.length === 0) return workWkt
    return null
  }, [scopeWktList, workWkt, zones.length])

  /**
   * 수용가용 개별 WKT 목록(링 변환). 관련시설 API에는 넣지 않음 —
   * 배열로 넘기면 서버가 AND(모든 구역에 동시 교차)로 묶어 시설이 전부 탈락함.
   */
  const customerWktsLive = useMemo(() => {
    if (scopeWktList.length > 0) return scopeWktList
    if (zones.length === 0 && workWkt) return [workWkt]
    return [] as string[]
  }, [scopeWktList, zones.length, workWkt])

  const consWktLive = useMemo(() => {
    const fromZones = collectWkt5181(consScopeWktList)
    if (fromZones) return fromZones
    if (!onlyInView && zones.length === 0) return workWkt
    return null
  }, [consScopeWktList, onlyInView, workWkt, zones.length])

  const [parcelWkt, setParcelWkt] = useState<string | null>(scopeWktLive)
  const [customerAreaWkts, setCustomerAreaWkts] = useState<string[]>(customerWktsLive)
  const [consHistoryWkt, setConsHistoryWkt] = useState<string | null>(consWktLive)

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setParcelWkt((prev) => (prev === scopeWktLive ? prev : scopeWktLive))
      setCustomerAreaWkts((prev) =>
        prev.length === customerWktsLive.length && prev.every((w, i) => w === customerWktsLive[i])
          ? prev
          : customerWktsLive
      )
    }, 350)
    return () => window.clearTimeout(timer)
  }, [scopeWktLive, customerWktsLive])

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setConsHistoryWkt((prev) => (prev === consWktLive ? prev : consWktLive))
    }, 350)
    return () => window.clearTimeout(timer)
  }, [consWktLive])

  const visibleConsRows = useMemo(() => {
    if (!onlyInView || !viewExtent) return consRows
    return consRows.filter((row) => geomIntersectsView(row.geom, 'EPSG:4326', viewExtent))
  }, [consRows, onlyInView, viewExtent])

  const visibleParcelSelectedIdx = useMemo(() => {
    if (parcelIdx == null) return null
    const target = parcels[parcelIdx]
    if (!target) return null
    const i = parcels.findIndex(
      (row) => row.pnu === target.pnu && row.address === target.address
    )
    return i >= 0 ? i : null
  }, [parcelIdx, parcels])

  /** 필지 탭은 소유구분 색 레이어 사용. 건물 등만 기존 파란 하이라이트 */
  useLayerRowParcelHighlight(tab === 'parcel' ? null : highlightParcel, 'blue')
  useWtlConsParcelOwnGbnLayer({
    active: tab === 'parcel',
    parcels,
    selectedIdx: visibleParcelSelectedIdx,
  })

  /** 관련시설 탭일 때만 지도에 그림. 다른 탭·탭 진입 전에는 그리지 않음 */
  useEffect(() => {
    if (tab !== 'facility') {
      onRelatedFacilities?.([])
      return
    }
    onRelatedFacilities?.(facilitiesToMapItems(facilities))
  }, [facilities, onRelatedFacilities, tab])

  useEffect(() => {
    return () => onRelatedFacilities?.([])
  }, [onRelatedFacilities])

  /** 공사 바뀌면 목록 비움 — 이전 공사 건수·목록이 잠깐 남지 않게 */
  useEffect(() => {
    setParcels([])
    setFacilities([])
    setBuildings([])
    setCustomers([])
    setConsRows([])
    setParcelIdx(null)
  }, [consCode])

  /**
   * 관련 탭 배지용 미리 조회 — 화면·공사위치는 먼저 그리고,
   * 한 박자 뒤에 필지·시설·건물·수용가·공사이력을 백그라운드로 불러 건수를 채운다.
   * (탭 열 때만 조회하면 배지가 전부 0으로 보임)
   */
  useEffect(() => {
    if (!parcelWkt) {
      setParcels([])
      return
    }
    let cancelled = false
    const timer = window.setTimeout(() => {
      void (async () => {
        try {
          const res = await call('', 'POST', {
            service: 'layerRowService',
            action: 'listJijukParcelsByGeomWkt5181',
            params: { wkt5181: parcelWkt, limit: 500, clipToSearchGeom: true },
          })
          const body = (res?.data ?? res) as { parcels?: ParcelRow[]; error?: string }
          const baseParcels = (Array.isArray(body?.parcels) ? body.parcels : []).map((row) => ({
            address: row.address,
            pnu: row.pnu,
            jimok: row.jimok,
            areaSqm: row.areaSqm,
            geometry3857: row.geometry3857 ?? null,
          }))
          // 사유지분석과 동일 — PNU로 소유구분(own_gbn) 보강
          let byPnu: Record<string, string> = {}
          const pnus = baseParcels.map((row) => row.pnu).filter(Boolean)
          if (pnus.length > 0) {
            try {
              const ownRes = await call('', 'POST', {
                service: 'riverBasicPlanService',
                action: 'getJijukOwnGbnByPnus',
                params: { pnus },
              })
              const ownBody = (ownRes?.data ?? ownRes) as { byPnu?: Record<string, string> }
              byPnu = ownBody?.byPnu && typeof ownBody.byPnu === 'object' ? ownBody.byPnu : {}
            } catch {
              byPnu = {}
            }
          }
          const nextParcels = baseParcels.map((row) => ({
            ...row,
            ownGbn: ownGbnLabel(byPnu[row.pnu] || '미상'),
          }))
          if (!cancelled) setParcels(nextParcels)
        } catch {
          if (!cancelled) setParcels([])
        }
      })()
    }, RELATED_PREFETCH_MS)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [parcelWkt])

  /**
   * 관련시설 — 배지·목록용 미리 조회.
   * areaWkts 배열 복수 전달 금지(서버 AND → 변류 등 시설 전부 탈락).
   * 지도 표시는 위 tab===facility effect에서만.
   */
  useEffect(() => {
    if (!parcelWkt) {
      setFacilities([])
      return
    }
    let cancelled = false
    const timer = window.setTimeout(() => {
      void (async () => {
        try {
          const res = await call('', 'POST', {
            service: 'wtlNetworkService',
            action: 'getWtlNetworkList',
            params: {
              areaWkts5181: [parcelWkt],
              layerKeys: kind === 'swl' ? SWL_FACILITY_LAYER_KEYS : FACILITY_LAYER_KEYS,
              ...(kind === 'swl' ? { mapSources: ['하수'] } : {}),
              withGeom: true,
              limit: 600,
            },
          })
          if (cancelled) return
          const body = (res?.data ?? res) as { rows?: WtlNetworkRow[] }
          setFacilities(Array.isArray(body?.rows) ? body.rows : [])
        } catch {
          if (!cancelled) setFacilities([])
        }
      })()
    }, RELATED_PREFETCH_MS)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
    // onRelatedFacilities는 setState라 안정. deps에 넣으면 콜백 교체 시 목록이 비워질 수 있음
    // eslint-disable-next-line react-hooks/exhaustive-deps -- parcelWkt·kind만
  }, [parcelWkt, kind])

  /** 수용가/배수설비 — 배지용 미리 조회. 구역 WKT마다 조회 후 id 합침 */
  useEffect(() => {
    if (customerAreaWkts.length === 0) {
      setCustomers([])
      return
    }
    let cancelled = false
    const timer = window.setTimeout(() => {
      void (async () => {
        try {
          const merged = new Map<string, CustomerRow>()
          if (kind === 'swl') {
            const res = await call('', 'POST', {
              service: 'consDataAsService',
              action: 'listDrainageByWkt5181',
              params: { wkts5181: customerAreaWkts, limit: 500 },
            })
            if (cancelled) return
            const body = (res?.data ?? res) as { customers?: CustomerRow[] }
            for (const row of Array.isArray(body?.customers) ? body.customers : []) {
              const id = String(row.id ?? '').trim()
              if (!id || merged.has(id)) continue
              merged.set(id, {
                id: row.id,
                name: row.name,
                address: row.address,
                meterNo: row.meterNo,
                point: row.point ?? null,
              })
            }
          } else {
            for (const wkt of customerAreaWkts) {
              const ring = wkt5181ToRing4326(wkt)
              if (ring.length < 3) continue
              const res = await call('', 'POST', {
                service: 'wtlOutageService',
                action: 'refreshWtlOutageZone',
                params: { ring },
              })
              if (cancelled) return
              const body = (res?.data ?? res) as { customers?: CustomerRow[] }
              for (const row of Array.isArray(body?.customers) ? body.customers : []) {
                const id = String(row.id ?? '').trim()
                if (!id || merged.has(id)) continue
                merged.set(id, {
                  id: row.id,
                  name: row.name,
                  address: row.address,
                  meterNo: row.meterNo,
                  point: row.point ?? null,
                })
              }
            }
          }
          if (!cancelled) setCustomers([...merged.values()])
        } catch {
          if (!cancelled) setCustomers([])
        }
      })()
    }, RELATED_PREFETCH_MS)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [customerAreaWkts, kind])

  useEffect(() => {
    const code = consCode?.trim() || ''
    if (!consHistoryWkt || !code) {
      setConsRows([])
      return
    }
    let cancelled = false
    const timer = window.setTimeout(() => {
      void loadWtlConsIntersecting(kind, code, consHistoryWkt).then((result) => {
        if (cancelled) return
        // 화면 안 공사구역과 겹치는 다른 공사대장만
        setConsRows(
          result.rows
            .filter((row) => row.geom4326 && typeof row.geom4326 === 'object' && 'type' in row.geom4326)
            .map((row) => ({
              id: row.consCode,
              name: row.consName || row.consCode,
              location: row.consLocat || '—',
              doneDate: shortYearDate(row.doneDate || row.sdoneDate),
              amount: workAmountLabel({ amountAft: row.amountAft, amountPre: row.amountPre } as WtlConsWork),
              geom: row.geom4326,
            }))
        )
      })
    }, RELATED_PREFETCH_MS)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [consHistoryWkt, kind, consCode])

  useEffect(() => {
    if (!parcelWkt) {
      setBuildings([])
      return
    }
    let cancelled = false
    const timer = window.setTimeout(() => {
      void (async () => {
        try {
          const res = await call('', 'POST', {
            service: 'privateLandAnalysisService',
            action: 'listBuildingsIntersectingWkt5181',
            params: { wkt5181: parcelWkt },
          })
          const body = (res?.data ?? res) as {
            buildings?: Array<{
              key?: string
              kind?: 'building' | 'buildingGroup'
              name?: string
              address?: string
              pnu?: string
              jimok?: string
              geometry3857?: Record<string, unknown> | null
            }>
          }
          if (cancelled) return
          setBuildings(
            (Array.isArray(body?.buildings) ? body.buildings : []).map((row, index) => ({
              id: String(row.key ?? '').trim() || `building-${index}`,
              kind: row.kind,
              pnu: row.pnu,
              bldNm: String(row.name ?? '').trim() || (row.kind === 'buildingGroup' ? '건물군' : '건물'),
              jimok: String(row.jimok ?? '').trim(),
              addr: String(row.address ?? '').trim(),
              jibun: '',
              platLoc: '',
              geometry3857: row.geometry3857 ?? null,
            }))
          )
        } catch {
          if (!cancelled) setBuildings([])
        }
      })()
    }, RELATED_PREFETCH_MS)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [parcelWkt])

  const ledgerVariant = getConsLedgerVariant(kind)
  const historySourceRow = useMemo((): WtlDataHistorySourceRow | null => {
    if (!historyWork?.consCode) return null
    return {
      id: historyWork.id || historyWork.consCode,
      record: workToHistoryRecord(historyWork),
      tableName: ledgerVariant.mainTable,
      fieldsTable: ledgerVariant.mainTable,
      ogcFid: null,
    }
  }, [historyWork, ledgerVariant.mainTable])

  /** 탭 배지 = 목록과 동일. 화면 체크는 공사이력 건수만 바꾼다 */
  const counts: Record<RelatedTab, number | null> = {
    zone: zones.length,
    facility: facilities.length,
    parcel: parcels.length,
    building: buildings.length,
    customer: customers.length,
    cons: visibleConsRows.length,
    attach: attachCount,
    dataHistory: null,
  }

  const parcelItems = useMemo<LayerRowParcelItem[]>(
    () =>
      parcels.map((row) => ({
        address: row.address || row.pnu || '—',
        pnu: row.pnu || undefined,
        geometry3857: row.geometry3857 ?? null,
        extent3857: null,
        showMapGeom: true,
      })),
    [parcels]
  )

  const changeTab = (next: RelatedTab) => {
    if (next === tab) return
    setPickedId(null)
    setParcelIdx(null)
    setHighlightParcel(null)
    setHistoryFocus(null)
    onFocus?.(null)
    setTab(next)
  }

  const panToParcel = (item: LayerRowParcelItem) => {
    if (tab === 'cons' && onlyInView) return
    const map = mapContext?.mapInstanceRef?.current
    const extent = getParcelExtent3857(item)
    if (!map || !extent) return
    const applyPadding = () => mapContext?.applyMapViewPaddingRef?.current?.()
    scheduleFitMapToExtent3857(map, extent, {
      maxZoom: MAP_AUTO_NAV_MAX_ZOOM,
      applyMapViewPadding: applyPadding,
    })
  }

  /** 필지·건물도 mapFocus 로 올려 본표·공사위치 반짝이를 끈다(탭 간 배타) */
  const focusFromHighlight = (id: string, item: LayerRowParcelItem | null) => {
    const geom = item?.geometry3857
    if (!geom || typeof geom !== 'object' || !('type' in geom)) {
      onFocus?.(null)
      return
    }
    onFocus?.({
      id,
      geom: geom as Record<string, unknown>,
      projection: 'EPSG:3857',
      skipFit: tab === 'cons' && onlyInView,
    })
  }

  const handleParcelClick = (item: LayerRowParcelItem, visibleIdx: number) => {
    const visible = parcels[visibleIdx]
    const resolvedIdx = visible
      ? parcels.findIndex((row) => row.pnu === visible.pnu && row.address === visible.address)
      : -1
    if (resolvedIdx < 0) return
    if (parcelIdx === resolvedIdx) {
      setParcelIdx(null)
      setHighlightParcel(null)
      onFocus?.(null)
      return
    }
    setParcelIdx(resolvedIdx)
    setPickedId(null)
    setHighlightParcel(item)
    focusFromHighlight(`parcel:${item.pnu ?? resolvedIdx}`, item)
    panToParcel(item)
  }

  const handleBuildingClick = (row: BuildingRow, index: number) => {
    const id = buildingRowId(row, index)
    if (pickedId === id) {
      setPickedId(null)
      setHighlightParcel(null)
      onFocus?.(null)
      return
    }
    setPickedId(id)
    setParcelIdx(null)
    const own = row.geometry3857
      ? {
          address: row.addr || row.bldNm || '—',
          pnu: row.pnu || undefined,
          geometry3857: row.geometry3857,
          extent3857: null,
          showMapGeom: true,
        }
      : null
    const parcel = own ? null : parcelForBuilding(row, parcels)
    const item = own ?? (parcel ? parcelToHighlightItem(parcel) : null)
    setHighlightParcel(item)
    focusFromHighlight(`building:${id}`, item)
    if (item) panToParcel(item)
  }

  /** 같은 행을 다시 누르면 선택과 지도 강조를 끈다 */
  const toggleRow = (
    id: string,
    geom: Record<string, unknown> | GeoJSON.Geometry | null | undefined,
    projection: 'EPSG:4326' | 'EPSG:3857',
    style?: { styleName?: string; styleCode?: string | null },
    tooltip?: WtlConsMapFocusTooltip | null
  ) => {
    if (pickedId === id) {
      setPickedId(null)
      setHistoryFocus(null)
      onFocus?.(null)
      return
    }
    setPickedId(id)
    if (!geom || typeof geom !== 'object' || !('type' in geom)) {
      setHistoryFocus(null)
      onFocus?.(null)
      return
    }
    const nextFocus: WtlConsMapFocus = {
      id,
      geom: geom as unknown as Record<string, unknown>,
      projection,
      styleName: style?.styleName,
      styleCode: style?.styleCode,
      // 화면만 ON → 맵 고정·강조만(목록 흔들림 방지). OFF → 맞춤 허용
      skipFit: tab === 'cons' && onlyInView,
      tooltip: tooltip ?? null,
    }
    setHistoryFocus(tooltip?.consCode ? nextFocus : null)
    onFocus?.(nextFocus)
  }

  useEffect(() => {
    setPickedId(null)
    setParcelIdx(null)
    setHighlightParcel(null)
    setHistoryFocus(null)
  }, [zoneId])

  useEffect(() => {
    if (tab !== 'cons') setHistoryFocus(null)
  }, [tab])

  /** 공사이력 «조회» 등 — 관련탭을 지정 탭(기본 공사위치)으로 */
  useEffect(() => {
    if (!tabLand) return
    const next = tabLand.tab
    setPickedId(null)
    setParcelIdx(null)
    setHighlightParcel(null)
    setHistoryFocus(null)
    onFocus?.(null)
    setTab(next)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- tabLand.token
  }, [tabLand?.token])

  return (
    <div className="flex min-h-0 flex-1 flex-col border-t border-border">
      <div className={tone.tabWrap}>
        {TABS.map((item) => (
          <button
            key={item.id}
            type="button"
            className={tab === item.id ? tone.tabOn : tone.tabOff}
            onClick={() => changeTab(item.id)}
          >
            {kind === 'swl' && item.id === 'customer' ? '배수설비' : item.label}
            {counts[item.id] != null ? (
              <span className={tone.count}>({counts[item.id]})</span>
            ) : null}
          </button>
        ))}
      </div>
      {tab === 'cons' ? (
        <label className="flex shrink-0 cursor-pointer items-center gap-1 border-b border-border px-2 py-1.5 text-[11px] text-foreground">
          <input
            type="checkbox"
            className="cursor-pointer"
            checked={onlyInView}
            onChange={(e) => onOnlyInViewChange(e.target.checked)}
          />
          화면에 보이는 시설만 표시합니다
        </label>
      ) : null}
      <div
        className={cn(
          tone.body,
          tab !== 'parcel' && 'scrollbar-thin',
          tab === 'parcel' && 'flex flex-col overflow-hidden',
          (tab === 'attach' || tab === 'dataHistory') && 'hidden'
        )}
      >
        {tab === 'zone' ? (
          <ZoneTable
            tone={tone}
            zones={zones}
            zoneId={zoneId}
            onSelectZone={onSelectZone}
            loading={zoneLoading}
          />
        ) : tab === 'facility' ? (
          <FacilityTable tone={tone} rows={facilities} pickedId={pickedId} onToggle={toggleRow} />
        ) : tab === 'parcel' ? (
          <WtlConsParcelListVariants
            parcels={parcels}
            parcelItems={parcelItems}
            selectedIdx={visibleParcelSelectedIdx}
            onClick={handleParcelClick}
          />
        ) : tab === 'building' ? (
          <BuildingTable
            tone={tone}
            rows={buildings}
            pickedId={pickedId}
            onClick={handleBuildingClick}
          />
        ) : tab === 'customer' ? (
          <CustomerTable tone={tone} rows={visibleCustomers} pickedId={pickedId} onToggle={toggleRow} swl={kind === 'swl'} />
        ) : tab === 'cons' ? (
          <ConsTable tone={tone} rows={visibleConsRows} pickedId={pickedId} onToggle={toggleRow} />
        ) : null}
      </div>
      {/* 첨부 패널 — 탭 선택 시에만 마운트. 배지 건수는 부모 summary 조회 */}
      {attachPanel && tab === 'attach' ? (
        <div className={cn(tone.body, 'flex flex-col overflow-hidden p-2 scrollbar-thin')}>
          {isValidElement(attachPanel)
            ? cloneElement(attachPanel as ReactElement<{ active?: boolean }>, {
                active: true,
              })
            : attachPanel}
        </div>
      ) : null}
      {tab === 'dataHistory' && historySourceRow ? (
        <div className={cn(tone.body, 'flex flex-col overflow-hidden')}>
          <WtlFacilityDataHistoryTab
            row={historySourceRow}
            fields={historyFields}
            serEng={ledgerVariant.serEng}
            onReverted={onHistoryReverted}
            historyKeyField="cons_code"
            extraKeyValues={[historyWork?.consCode ?? ''].filter(Boolean)}
          />
        </div>
      ) : null}
      {kind === 'wtl' || kind === 'swl' ? (
        <WtlConsHistoryFocusFloating
          kind={kind}
          focus={historyFocus}
          onOpenWork={onOpenHistoryWork}
          onClose={() => {
            setPickedId(null)
            setHistoryFocus(null)
            onFocus?.(null)
          }}
        />
      ) : null}
    </div>
  )
}

function pnuDigits(value: string | undefined): string {
  return String(value ?? '').replace(/\D/g, '')
}

function parcelForBuilding(row: BuildingRow, parcels: ParcelRow[]): ParcelRow | null {
  const pnu = pnuDigits(row.pnu)
  if (pnu) {
    const byPnu = parcels.find((parcel) => pnuDigits(parcel.pnu) === pnu && parcel.geometry3857)
    if (byPnu) return byPnu
  }
  const lot = row.jibun?.trim()
  if (!lot || lot === '-') return null
  return (
    parcels.find((parcel) => {
      if (!parcel.geometry3857) return false
      const address = (parcel.address || '').replace(/\s+/g, ' ').trim()
      return address === lot || address.endsWith(` ${lot}`)
    }) ?? null
  )
}

function parcelToHighlightItem(parcel: ParcelRow): LayerRowParcelItem {
  return {
    address: parcel.address || parcel.pnu || '—',
    pnu: parcel.pnu || undefined,
    geometry3857: parcel.geometry3857 ?? null,
    extent3857: null,
    showMapGeom: true,
  }
}

function buildingRowId(row: BuildingRow, index: number) {
  return row.id || `${row.bldNm}-${row.jibun}-${index}`
}

type RowToggle = (
  id: string,
  geom: Record<string, unknown> | GeoJSON.Geometry | null | undefined,
  projection: 'EPSG:4326' | 'EPSG:3857',
  style?: { styleName?: string; styleCode?: string | null },
  tooltip?: WtlConsMapFocusTooltip | null
) => void

function ZoneTable({
  tone,
  zones,
  zoneId,
  onSelectZone,
  loading = false,
}: {
  tone: Tone
  zones: WtlConsZone[]
  zoneId: string | null
  onSelectZone: (id: string) => void
  loading?: boolean
}) {
  return (
    <div className={tone.card}>
      <div className={tone.head}>
        <span className={cn('min-w-0 flex-[1.1]', tone.headPad)}>공사위치</span>
        <span className={cn('min-w-0 flex-1', tone.headPad)}>비고</span>
      </div>
      <ul>
        {zones.length === 0 ? (
          <li className={tone.empty}>{loading ? '공사위치를 불러오는 중…' : '공사위치가 없습니다.'}</li>
        ) : null}
        {zones.map((z) => {
          const on = zoneId === z.id
          return (
            <li key={z.id}>
              <button
                type="button"
                onClick={() => onSelectZone(z.id)}
                className={cn(tone.row, on ? tone.rowOn : tone.rowOff)}
              >
                <span className={cn('min-w-0 flex-[1.1] truncate', tone.cell)} title={z.location}>
                  {z.location}
                </span>
                <span className={cn('min-w-0 flex-1 truncate text-muted-foreground', tone.cell)} title={z.note}>
                  {z.note}
                </span>
              </button>
            </li>
          )
        })}
      </ul>
    </div>
  )
}

function FacilityTable({
  tone,
  rows,
  pickedId,
  onToggle,
}: {
  tone: Tone
  rows: WtlNetworkRow[]
  pickedId: string | null
  onToggle: RowToggle
}) {
  if (rows.length === 0) {
    return <p className={tone.empty}>교차하는 관련시설이 없습니다.</p>
  }
  return (
    <div className={tone.card}>
      <div className={tone.head}>
        <span className={cn('w-[5.5rem] shrink-0', tone.headPad)}>구분</span>
        {/* 속성명+값 2칸을 헤더 «속성» 하나로 병합 */}
        <span className={cn('min-w-0 flex-[2]', tone.headPad)}>속성</span>
        <span className={cn('w-14 shrink-0', tone.headPad)}>연도</span>
      </div>
      <ul>
        {rows.map((r) => {
          const attrLabel = facilityNameTitle(r)
          const attrValue = String(r.name ?? '').trim() || '—'
          return (
            <li key={r.id}>
              <button
                type="button"
                className={cn(tone.row, pickedId === r.id ? tone.rowOn : tone.rowOff)}
                onClick={() =>
                  onToggle(r.id, r.geom, 'EPSG:4326', {
                    styleName: facilityStyleName(r),
                    styleCode: facilityStyleCode(r),
                  })
                }
              >
                <span
                  className={cn('w-[5.5rem] shrink-0 truncate text-muted-foreground', tone.cell)}
                  title={facilityKindLabel(r.layerKey)}
                >
                  {facilityKindLabel(r.layerKey)}
                </span>
                <span
                  className={cn('w-[4.25rem] shrink-0 truncate text-muted-foreground', tone.cell)}
                  title={attrLabel}
                >
                  {attrLabel}
                </span>
                <span className={cn('min-w-0 flex-1 truncate', tone.cell)} title={attrValue}>
                  {attrValue}
                </span>
                <span className={cn('w-14 shrink-0 truncate text-muted-foreground', tone.cell)}>{r.year}</span>
              </button>
            </li>
          )
        })}
      </ul>
    </div>
  )
}

function BuildingTable({
  tone,
  rows,
  pickedId,
  onClick,
}: {
  tone: Tone
  rows: BuildingRow[]
  pickedId: string | null
  onClick: (row: BuildingRow, index: number) => void
}) {
  if (rows.length === 0) {
    return <p className={tone.empty}>교차하는 관련건물이 없습니다.</p>
  }
  return (
    <div className={tone.card}>
      <div className={tone.head}>
        <span className={cn('w-20 shrink-0', tone.headPad)}>건물명</span>
        <span className={cn('w-10 shrink-0', tone.headPad)}>지목</span>
        <span className={cn('min-w-0 flex-1', tone.headPad)}>주소</span>
      </div>
      <ul>
        {rows.map((r, i) => (
          <li key={buildingRowId(r, i)}>
            <button
              type="button"
              className={cn(tone.row, pickedId === buildingRowId(r, i) ? tone.rowOn : tone.rowOff)}
              onClick={() => onClick(r, i)}
            >
              <span className={cn('w-20 shrink-0 truncate', tone.cell)} title={r.bldNm}>
                {r.bldNm || '—'}
              </span>
              <span className={cn('w-10 shrink-0 truncate text-muted-foreground', tone.cell)} title={r.jimok || '—'}>
                {r.jimok || '—'}
              </span>
              <span className={cn('min-w-0 flex-1 truncate text-muted-foreground', tone.cell)} title={r.addr || r.platLoc || r.jibun}>
                {r.addr || r.platLoc || r.jibun || '—'}
              </span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  )
}

function CustomerTable({
  tone,
  rows,
  pickedId,
  onToggle,
  swl = false,
}: {
  tone: Tone
  rows: CustomerRow[]
  pickedId: string | null
  onToggle: RowToggle
  /** 하수: 수용가 대신 건물 배수설비(소유자·관리번호) */
  swl?: boolean
}) {
  if (rows.length === 0) {
    return <p className={tone.empty}>{swl ? '교차하는 배수설비가 없습니다.' : '교차하는 수용가가 없습니다.'}</p>
  }
  return (
    <div className={tone.card}>
      <div className={tone.head}>
        <span className={cn('min-w-0 flex-[0.9]', tone.headPad)}>{swl ? '소유자' : '수용가'}</span>
        <span className={cn('min-w-0 flex-1', tone.headPad)}>주소</span>
        <span className={cn('w-[4.5rem] shrink-0', tone.headPad)}>{swl ? '관리번호' : '기물번호'}</span>
      </div>
      <ul>
        {rows.map((r) => (
          <li key={r.id}>
            <button
              type="button"
              className={cn(tone.row, pickedId === r.id ? tone.rowOn : tone.rowOff)}
              onClick={() => onToggle(r.id, r.point ? { type: 'Point', coordinates: r.point } : null, 'EPSG:4326')}
            >
              <span className={cn('min-w-0 flex-[0.9] truncate', tone.cell)} title={r.name}>
                {r.name}
              </span>
              <span className={cn('min-w-0 flex-1 truncate text-muted-foreground', tone.cell)} title={r.address}>
                {r.address || '—'}
              </span>
              <span className={cn('w-[4.5rem] shrink-0 truncate text-muted-foreground', tone.cell)}>{r.meterNo || '—'}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  )
}

function ConsTable({
  tone,
  rows,
  pickedId,
  onToggle,
}: {
  tone: Tone
  rows: ConsRow[]
  pickedId: string | null
  onToggle: RowToggle
}) {
  if (rows.length === 0) {
    return <p className={tone.empty}>교차하는 공사이력이 없습니다.</p>
  }
  return (
    <div className={tone.card}>
      <div className={tone.head}>
        <span className={cn('min-w-0 flex-1', tone.headPad)}>공사명</span>
        <span className={cn('w-[4.5rem] shrink-0', tone.headPad)}>준공</span>
        <span className={cn('w-[5.5rem] shrink-0 text-right', tone.headPad)}>금액</span>
      </div>
      <ul>
        {rows.map((r) => (
          <li key={r.id}>
            <button
              type="button"
              className={cn(tone.row, pickedId === r.id ? tone.rowOn : tone.rowOff)}
              onClick={() => {
                onToggle(r.id, r.geom, 'EPSG:4326', undefined, {
                  consCode: r.id,
                  title: r.name || r.id || '공사이력',
                  summary: [
                    { label: WTL_CONS_FIELD_LABEL.name, value: r.name || '—' },
                    { label: WTL_CONS_FIELD_LABEL.location, value: r.location || '—' },
                    { label: WTL_CONS_FIELD_LABEL.doneDate, value: r.doneDate || '—' },
                    { label: WTL_CONS_FIELD_LABEL.amountAft, value: r.amount || '—' },
                  ],
                })
              }}
            >
              <span className={cn('min-w-0 flex-1 truncate', tone.cell)} title={r.name}>
                {r.name}
              </span>
              <span className={cn('w-[4.5rem] shrink-0 truncate text-muted-foreground', tone.cell)}>{r.doneDate}</span>
              <span className={cn('w-[5.5rem] shrink-0 truncate text-right text-muted-foreground', tone.cell)}>{r.amount}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  )
}
