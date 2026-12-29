'use client'

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from 'react'
import { ClipboardList, Gauge, HardHat, History, Map as MapIcon, Paperclip } from 'lucide-react'
import GeoJSON from 'ol/format/GeoJSON'
import VectorLayer from 'ol/layer/Vector'
import VectorSource from 'ol/source/Vector'
import { Circle as CircleStyle, Fill, Stroke, Style } from 'ol/style'
import { call } from '@/lib/api'
import { formatDefineFieldDisplayValue } from '@/lib/defineLayerCodeDisplay'
import { cn } from '@/lib/utils'
import { WtlFacilityRelatedDetailFloating } from '../facility/WtlFacilityRelatedDetailFloating'
import { useMapContext } from '../../../_mapComponents/MapContext'
import {
  findDefineKeyFieldName,
  getDefineFieldDisplayLabel,
  getRowValueByField,
  selectDefineLayerListFields,
  type DefineFieldLike,
} from '../../../_mapComponents/standard/defineLayerRowUtils'
import { DataHistoryCardSection } from '../../../_mapComponents/dataHistoryCard/DataHistoryCardSection'
import { ServiceFileFolderAttachPanel } from '../../../_mapComponents/standard/ServiceFileFolderAttachPanel'
import {
  CONS_LEDGER_KINDS,
  CONS_LEDGER_VARIANTS,
  waterSewerLedgerKindFromTable,
} from '@/lib/consLedgerVariant'
import { WtlFacilityDataHistoryTab } from '../facility/WtlFacilityDataHistoryTab'
import {
  readLayerManageNo,
  resolveWtlNetworkRowKeyTarget,
  WtlNetworkMapAttachmentSection,
} from './WtlNetworkMapAttachmentSection'
import {
  loadWtlDefineDisplayBundle,
  peekWtlDefineDisplayBundle,
  type WtlDefineDisplayBundle,
} from './wtlNetworkDefineDisplayCache'
import { MAP_AUTO_NAV_MAX_ZOOM } from '../../../_mapComponents/config/mapDefaults'
import {
  extent3857FromGeoJson4326,
  scheduleFitMapToExtent3857,
} from '../../../_mapComponents/config/mapAutoNavigation'
import {
  isWtlMetaPsLayer,
  WtlNetworkWimsHistoryTab,
} from './WtlNetworkWimsHistoryTab'
import { loadWimsStatus } from '@/app/(pages)/map/_mapComponents/landInfo/wimsClient'
import { WtlNetworkConsLedgerTab } from './WtlNetworkConsLedgerTab'
import type { LayerClickHit } from '../../layerClickDetail/useLayerClickDetail'
import { isRelatedChildParentKey } from '../../layerClickDetail/layerClickDetailRelatedConfig'
import {
  computeRelatedChildModalBesideParent,
  type RelatedChildModalPlacement,
} from '../../layerClickDetail/relatedChildModalPlacement'
import type { WtlNetworkRow } from './wtlNetworkTypes'

export type WtlNetworkDetailRelatedOverlay = {
  table: string
  ftrIdn: string
} | null

type RelatedTabDef = {
  table: string
  defineTable: string
  label: string
}

type RelatedRow = {
  ogcFid: number | null
  record: Record<string, unknown>
  geom: unknown | null
}

type Props = {
  item: WtlNetworkRow
  fields: DefineFieldLike[]
  onRelatedMapLayer: (next: WtlNetworkDetailRelatedOverlay) => void
  /** 데이터 이력 되돌리기 후 상세·목록 갱신 */
  onHistoryReverted?: () => void
  /** 탭 본문 높이(px). 기본 250 — 지도 기본 모달은 더 낮게 */
  bodyHeightPx?: number
  /** 있으면 맨 앞 「지도」탭 */
  mapTabContent?: ReactNode
  /**
   * true면 현황 목록 행 클릭 시 지도 이동 대신
   * 해당 행 상세를 창 안 모달로 연다 (지도 기본·새 창 상세).
   */
  relatedChildAsModal?: boolean
  /**
   * 지도 기본 모달 루트 — 있으면 자식 상세를 그 우측(공간 없으면 위·최대한 우측)에 배치.
   */
  relatedModalAnchorHostRef?: RefObject<HTMLElement | null>
  /** 데이터 이력관리 조회 서비스명 (펌프현황 등 자식 상세) */
  serviceName?: string | null
  /** 공사대장 설명 «조회» — 부모 상세를 해당 공사로 교체 */
  onNavigateToHit?: (hit: LayerClickHit) => void
}

type ActiveTab =
  | 'map'
  | 'attach'
  | 'historyCard'
  | 'consLedger'
  | 'dataHistory'
  | 'wimsHistory'
  | string

function isBuiltinDetailTab(active: string): boolean {
  return (
    active === 'map' ||
    active === 'attach' ||
    active === 'historyCard' ||
    active === 'consLedger' ||
    active === 'dataHistory' ||
    active === 'wimsHistory'
  )
}

const LIST_SKELETON_COLS = 4
const LIST_SKELETON_ROWS = 5
const LIST_SKELETON_WIDTHS = ['w-[72%]', 'w-[88%]', 'w-[60%]', 'w-[80%]'] as const

/** 현황 목록 로딩 — thead+행 플레이스홀더 */
function RelatedListSkeleton({
  colCount = LIST_SKELETON_COLS,
  rowCount = LIST_SKELETON_ROWS,
}: {
  colCount?: number
  rowCount?: number
}) {
  const cols = Math.max(1, colCount)
  const rows = Math.max(1, rowCount)
  return (
    <table
      className="w-full min-w-0 table-fixed border-separate border-spacing-0 text-left text-[11px]"
      aria-busy
      aria-label="목록 불러오는 중"
      title="목록 불러오는 중"
    >
      <thead className="sticky top-0 z-3">
        <tr>
          {Array.from({ length: cols }, (_, i) => (
            <th
              key={`sk-h-${i}`}
              className="relative h-8 border-b border-t border-border bg-muted px-2 py-0 align-middle"
            >
              <div className="h-3 w-[70%] animate-pulse rounded bg-muted-foreground/20" />
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {Array.from({ length: rows }, (_, ri) => (
          <tr key={`sk-r-${ri}`} className="pointer-events-none" aria-hidden>
            {Array.from({ length: cols }, (_, ci) => (
              <td
                key={`sk-c-${ri}-${ci}`}
                className="border-b border-border px-2 py-1.5 align-middle"
              >
                <div
                  className={cn(
                    'h-3 animate-pulse rounded bg-muted',
                    LIST_SKELETON_WIDTHS[ci % LIST_SKELETON_WIDTHS.length]
                  )}
                />
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  )
}

function resolveOgcFid(item: WtlNetworkRow): number | null {
  const record = item.record
  if (record) {
    const fromRecord = getRowValueByField(record, 'ogc_fid')
    const n = Number(fromRecord)
    if (Number.isFinite(n)) return n
  }
  const raw = String(item.id ?? '').trim()
  const tail = raw.includes(':') ? Number(raw.slice(raw.lastIndexOf(':') + 1)) : Number.NaN
  return Number.isFinite(tail) ? tail : null
}

/** 상세 대상이 공사대장 자신이면 겹침 목록에서 그 공사코드는 뺀다 */
function resolveOpenedConsCode(item: WtlNetworkRow): string {
  const table = String(item.fieldsTable || item.layerKey || '')
    .trim()
    .toLowerCase()
  if (table !== 'wtl_cons_as' && table !== 'swl_cons_as' && table !== 'cons_data_as') return ''
  const fromRecord = item.record ? getRowValueByField(item.record, 'cons_code') : null
  return String(fromRecord ?? '').trim()
}

/** 공사대장 메뉴와 같은 폴더. 도면·조서·CAD·기타, 키는 공사코드 */
const CONS_ATTACH_PRESET_FOLDERS = ['도면', '조서', 'CAD', '기타']

function resolveConsFolderAttach(
  item: WtlNetworkRow,
  fields: readonly DefineFieldLike[]
): {
  serEng: (typeof CONS_LEDGER_VARIANTS)['wtl']['serEng']
  layerSegment: string
  keyValue: string
  zipLabel: string
} | null {
  const table = String(item.fieldsTable || item.layerKey || '')
    .trim()
    .toLowerCase()
  const variant = CONS_LEDGER_KINDS.map((kind) => CONS_LEDGER_VARIANTS[kind]).find(
    (row) => row.mainTable.toLowerCase() === table
  )
  if (!variant) return null
  const keyField = findDefineKeyFieldName(fields) || 'cons_code'
  const code = item.record ? String(getRowValueByField(item.record, keyField) ?? '').trim() : ''
  if (!code) return null
  const name = item.record ? getRowValueByField(item.record, 'cons_name') : null
  return {
    serEng: variant.serEng,
    layerSegment: variant.mainTable,
    keyValue: code,
    // 공사명 → 행 표시 이름(WtlNetworkRow.name) → 공사코드
    zipLabel: String(name ?? item.name ?? code).trim() || code,
  }
}

const RELATED_ROW_HIGHLIGHT = new Style({
  image: new CircleStyle({
    radius: 9,
    fill: new Fill({ color: 'rgba(37, 99, 235, 0.85)' }),
    stroke: new Stroke({ color: '#fff', width: 2 }),
  }),
  stroke: new Stroke({ color: 'rgba(37, 99, 235, 0.95)', width: 2 }),
  fill: new Fill({ color: 'rgba(37, 99, 235, 0.2)' }),
})

function resolveParentFtrIdn(
  item: WtlNetworkRow,
  fields: readonly DefineFieldLike[]
): string {
  const fromManageNo = readLayerManageNo(item.record, fields)
  if (fromManageNo) return fromManageNo
  const record = item.record
  if (record) {
    const fromRecord = getRowValueByField(record, 'ftr_idn')
    if (fromRecord != null && String(fromRecord).trim()) {
      return String(fromRecord).trim()
    }
  }
  const name = String(item.name ?? '').trim()
  return name
}

/** 수질·염소 탭용 — 정수장명·배수지명·가압장명 */
function resolveParentBizName(item: WtlNetworkRow): string {
  const record = item.record
  if (record) {
    for (const field of ['pur_nam', 'srv_nam', 'prs_nam'] as const) {
      const v = getRowValueByField(record, field)
      if (v != null && String(v).trim()) return String(v).trim()
    }
  }
  return String(item.name ?? '').trim()
}

export function WtlNetworkDetailRelatedTabs({
  item,
  fields,
  onRelatedMapLayer,
  onHistoryReverted,
  bodyHeightPx = 250,
  mapTabContent,
  relatedChildAsModal = false,
  relatedModalAnchorHostRef,
  serviceName = '관망조회',
  onNavigateToHit,
}: Props) {
  const hasMapTab = mapTabContent != null
  const consFolderAttach = resolveConsFolderAttach(item, fields)
  const mapContext = useMapContext()
  const [relatedDetail, setRelatedDetail] = useState<RelatedRow | null>(null)
  const [relatedDetailCollapsed, setRelatedDetailCollapsed] = useState(false)
  const [relatedDetailAnchor, setRelatedDetailAnchor] =
    useState<RelatedChildModalPlacement | null>(null)
  const parentKey = useMemo(() => {
    const fromLayer = String(item.layerKey ?? '')
      .trim()
      .toLowerCase()
    if (isRelatedChildParentKey(fromLayer)) return fromLayer
    const fromFields = String(item.fieldsTable ?? '')
      .trim()
      .toLowerCase()
    if (isRelatedChildParentKey(fromFields)) return fromFields
    return fromLayer
  }, [item.layerKey, item.fieldsTable])

  const itemId = String(item.id ?? '')
  const ftrIdn = resolveParentFtrIdn(item, fields)
  const parentBizName = resolveParentBizName(item)
  const [wimsEnabled, setWimsEnabled] = useState(false)
  const showWimsTab = isWtlMetaPsLayer(item) && wimsEnabled
  const showConsLedger = [item.layerKey, item.fieldsTable].some(
    (key) => waterSewerLedgerKindFromTable(key) != null
  )
  const isConsLedgerDetail = [item.layerKey, item.fieldsTable].some((key) => {
    const table = String(key ?? '')
      .trim()
      .replace(/^.*\./, '')
      .toLowerCase()
    return CONS_LEDGER_KINDS.some(
      (kind) => CONS_LEDGER_VARIANTS[kind].mainTable.toLowerCase() === table
    )
  })

  useEffect(() => {
    let alive = true
    void loadWimsStatus().then((status) => {
      if (!alive) return
      setWimsEnabled(status.enabled)
    })
    return () => {
      alive = false
    }
  }, [])

  const historySourceRow = useMemo(() => {
    const keyTarget = resolveWtlNetworkRowKeyTarget(item, fields)
    return {
      id: itemId,
      record: item.record ?? {},
      tableName: keyTarget?.table ?? item.fieldsTable ?? null,
      fieldsTable: item.fieldsTable ?? null,
      ogcFid: resolveOgcFid(item),
    }
  }, [item, itemId, fields])

  const onRelatedMapLayerRef = useRef(onRelatedMapLayer)
  onRelatedMapLayerRef.current = onRelatedMapLayer

  const [relatedTabs, setRelatedTabs] = useState<RelatedTabDef[]>([])
  const [relatedTabsLoading, setRelatedTabsLoading] = useState(false)
  const [active, setActive] = useState<ActiveTab>('')
  const [tabSelectEpoch, setTabSelectEpoch] = useState(0)
  const [listLoading, setListLoading] = useState(false)
  const [listError, setListError] = useState<string | null>(null)
  const [listRows, setListRows] = useState<RelatedRow[]>([])
  const [listTotal, setListTotal] = useState(0)
  const [listBundle, setListBundle] = useState<WtlDefineDisplayBundle | null>(null)
  const [selectedIdx, setSelectedIdx] = useState<number | null>(null)

  const highlightSourceRef = useRef<VectorSource | null>(null)

  const activeRelated = useMemo(
    () => relatedTabs.find((t) => t.table === active) ?? null,
    [relatedTabs, active]
  )
  const activeTable = activeRelated?.table ?? ''
  const activeDefineTable = activeRelated?.defineTable ?? ''

  useEffect(() => {
    const map = mapContext?.mapInstanceRef?.current
    if (!map || !mapContext?.mapReady) return
    const source = new VectorSource()
    const layer = new VectorLayer({
      source,
      style: RELATED_ROW_HIGHLIGHT,
      zIndex: 920,
    })
    layer.set('wtlNetworkRelatedRowHighlight', true)
    map.addLayer(layer)
    highlightSourceRef.current = source
    return () => {
      map.removeLayer(layer)
      highlightSourceRef.current = null
    }
  }, [mapContext?.mapInstanceRef, mapContext?.mapReady])

  const clearRowHighlight = useCallback(() => {
    highlightSourceRef.current?.clear()
    setSelectedIdx(null)
  }, [])

  const focusParentOnMap = useCallback(() => {
    const map = mapContext?.mapInstanceRef?.current
    if (!map) return
    const extent = extent3857FromGeoJson4326(item.geom)
    if (!extent) return
    scheduleFitMapToExtent3857(map, extent, {
      maxZoom: MAP_AUTO_NAV_MAX_ZOOM,
      applyMapViewPadding: () =>
        mapContext?.applyMapViewPaddingRef?.current?.(),
    })
  }, [item.geom, mapContext?.applyMapViewPaddingRef, mapContext?.mapInstanceRef])

  const handleRowClick = useCallback(
    (row: RelatedRow, idx: number) => {
      if (relatedChildAsModal) {
        setSelectedIdx(idx)
        setRelatedDetail(row)
        const host = relatedModalAnchorHostRef?.current
        if (host) {
          const rect = host.getBoundingClientRect()
          if (rect.width > 0 && rect.height > 0) {
            setRelatedDetailAnchor(computeRelatedChildModalBesideParent(rect))
          } else {
            setRelatedDetailAnchor(null)
          }
        } else {
          setRelatedDetailAnchor(null)
        }
        return
      }
      if (selectedIdx === idx) {
        clearRowHighlight()
        focusParentOnMap()
        return
      }
      setSelectedIdx(idx)
      const map = mapContext?.mapInstanceRef?.current
      const source = highlightSourceRef.current
      source?.clear()
      if (row.geom && map && source) {
        try {
          const viewProj = map.getView().getProjection()?.getCode() || 'EPSG:3857'
          const features = new GeoJSON().readFeatures(
            {
              type: 'FeatureCollection',
              features: [{ type: 'Feature', geometry: row.geom, properties: {} }],
            },
            { dataProjection: 'EPSG:4326', featureProjection: viewProj }
          )
          if (features.length > 0) source.addFeatures(features)
        } catch {
          /* ignore */
        }
        const extent = extent3857FromGeoJson4326(row.geom)
        if (extent) {
          scheduleFitMapToExtent3857(map, extent, {
            maxZoom: MAP_AUTO_NAV_MAX_ZOOM,
            applyMapViewPadding: () =>
              mapContext?.applyMapViewPaddingRef?.current?.(),
          })
        }
      }
    },
    [
      clearRowHighlight,
      focusParentOnMap,
      mapContext?.applyMapViewPaddingRef,
      mapContext?.mapInstanceRef,
      relatedChildAsModal,
      relatedModalAnchorHostRef,
      selectedIdx,
    ]
  )

  useEffect(() => {
    let cancelled = false
    setRelatedTabs([])
    setActive('')
    setTabSelectEpoch((n) => n + 1)
    setListRows([])
    setListTotal(0)
    setListBundle(null)
    setListError(null)
    setListLoading(false)
    clearRowHighlight()
    onRelatedMapLayerRef.current(null)

    if (!parentKey || !isRelatedChildParentKey(parentKey)) {
      setRelatedTabsLoading(false)
      return () => {
        cancelled = true
      }
    }

    setRelatedTabsLoading(true)
    void call('', 'POST', {
      service: 'wtlNetworkService',
      action: 'listWtlNetworkRelatedChildTables',
      params: { parentLayerKey: parentKey },
    })
      .then((res) => {
        if (cancelled) return
        const data = (res?.data ?? res) as { tabs?: RelatedTabDef[] } | undefined
        const raw = Array.isArray(data?.tabs) ? data.tabs : []
        const tabs = raw
          .map((t) => {
            const table = String(t.table ?? '')
              .trim()
              .toLowerCase()
            const defineTable =
              String(t.defineTable ?? '')
                .trim()
                .toLowerCase() || table
            return {
              table,
              defineTable,
              label: String(t.label ?? '').trim() || table,
            }
          })
          .filter((t) => t.table)
        setRelatedTabs(tabs)
        setTabSelectEpoch((n) => n + 1)
      })
      .catch(() => {
        if (!cancelled) {
          setRelatedTabs([])
          setTabSelectEpoch((n) => n + 1)
        }
      })
      .finally(() => {
        if (!cancelled) setRelatedTabsLoading(false)
      })

    return () => {
      cancelled = true
      onRelatedMapLayerRef.current(null)
    }
  }, [parentKey, itemId, clearRowHighlight])

  const tabItems = useMemo(() => {
    const out: { id: ActiveTab; label: string }[] = []
    if (hasMapTab) {
      out.push({ id: 'map', label: '지도' })
    }
    out.push({ id: 'attach', label: '첨부파일' })
    for (const tab of relatedTabs) {
      out.push({ id: tab.table, label: tab.label })
    }
    if (showWimsTab) {
      out.push({ id: 'wimsHistory', label: 'WIMS 검침 이력' })
    }
    if (!isConsLedgerDetail) {
      out.push({ id: 'historyCard', label: '이력 카드' })
    }
    if (showConsLedger) {
      out.push({ id: 'consLedger', label: '공사대장' })
    }
    out.push({ id: 'dataHistory', label: '데이터 이력관리' })
    return out
  }, [hasMapTab, relatedTabs, showWimsTab, showConsLedger, isConsLedgerDetail])

  useEffect(() => {
    const first = tabItems[0]?.id
    if (!first) return
    setActive(first)
    // 행·연관탭 전환(epoch) 시에만 첫 탭으로 맞춤
    // eslint-disable-next-line react-hooks/exhaustive-deps -- tabSelectEpoch
  }, [tabSelectEpoch])

  useEffect(() => {
    const first = tabItems[0]?.id
    if (!first) return
    if (!tabItems.some((t) => t.id === active)) {
      setActive(first)
    }
  }, [tabItems, active])

  useEffect(() => {
    if (isBuiltinDetailTab(active) || !activeTable || !ftrIdn) {
      onRelatedMapLayerRef.current(null)
      return
    }
    onRelatedMapLayerRef.current({ table: activeTable, ftrIdn })
  }, [active, activeTable, ftrIdn])

  useEffect(() => {
    clearRowHighlight()
    setRelatedDetail(null)
    if (isBuiltinDetailTab(active) || !activeTable || !ftrIdn) {
      setListRows((prev) => (prev.length === 0 ? prev : []))
      setListTotal((prev) => (prev === 0 ? prev : 0))
      setListBundle((prev) => (prev == null ? prev : null))
      setListError((prev) => (prev == null ? prev : null))
      setListLoading((prev) => (prev ? false : prev))
      return
    }

    let cancelled = false
    setListLoading(true)
    setListError(null)
    setListRows([])
    setListTotal(0)

    const defineTable = activeDefineTable || activeTable
    const peeked = peekWtlDefineDisplayBundle(defineTable, null)
    if (peeked) setListBundle(peeked)

    void Promise.all([
      call('', 'POST', {
        service: 'wtlNetworkService',
        action: 'listWtlNetworkRelatedChildRows',
        params: {
          table: activeTable,
          defineTable,
          ftrIdn,
          parentBizName,
          limit: 200,
        },
      }),
      peeked
        ? Promise.resolve(peeked)
        : loadWtlDefineDisplayBundle(defineTable, null),
    ])
      .then(([res, bundle]) => {
        if (cancelled) return
        const data = (res?.data ?? res) as
          | { rows?: RelatedRow[]; total?: number }
          | undefined
        const rows = Array.isArray(data?.rows)
          ? data.rows.map((r) => ({
              ogcFid:
                r.ogcFid != null && Number.isFinite(Number(r.ogcFid))
                  ? Number(r.ogcFid)
                  : null,
              record:
                r.record && typeof r.record === 'object'
                  ? (r.record as Record<string, unknown>)
                  : {},
              geom: r.geom ?? null,
            }))
          : []
        setListRows(rows)
        setListTotal(Number(data?.total ?? rows.length) || rows.length)
        setListBundle(bundle)
      })
      .catch(() => {
        if (cancelled) return
        setListRows([])
        setListTotal(0)
        setListError('목록을 불러오지 못했습니다.')
      })
      .finally(() => {
        if (!cancelled) setListLoading(false)
      })

    return () => {
      cancelled = true
    }
  }, [
    active,
    activeTable,
    activeDefineTable,
    ftrIdn,
    parentBizName,
    clearRowHighlight,
  ])

  const listFields = useMemo(() => {
    const all = listBundle?.fields ?? []
    const selected = selectDefineLayerListFields(all)
    if (selected.length > 0) return selected
    return all.filter((f) => {
      const name = String(f.define_field_name ?? '')
        .trim()
        .toLowerCase()
      return name && name !== 'geom' && name !== 'ogc_fid'
    })
  }, [listBundle])

  const codesByField = listBundle?.codesByField ?? {}
  const activeRelatedLabel =
    relatedTabs.find((t) => t.table === active)?.label ?? '현황'

  return (
    <div className="flex shrink-0 flex-col border-t border-border">
      <div className="flex shrink-0 overflow-x-auto border-b border-border px-2">
        {hasMapTab ? (
          <button
            type="button"
            title="지도"
            className={cn(
              'inline-flex h-9 w-22 shrink-0 cursor-pointer items-center justify-center gap-1 border-b-2 px-2 text-[11px] font-medium pointer-events-auto',
              active === 'map'
                ? 'border-primary bg-primary/5 text-primary'
                : 'border-transparent text-muted-foreground hover:bg-muted/50 hover:text-foreground'
            )}
            onClick={() => setActive('map')}
          >
            <MapIcon className="h-3 w-3 shrink-0" aria-hidden />
            <span className="truncate">지도</span>
          </button>
        ) : null}
        <button
          type="button"
          title="첨부파일"
          className={cn(
            'inline-flex h-9 w-22 shrink-0 cursor-pointer items-center justify-center gap-1 border-b-2 px-2 text-[11px] font-medium pointer-events-auto',
            active === 'attach'
              ? 'border-primary bg-primary/5 text-primary'
              : 'border-transparent text-muted-foreground hover:bg-muted/50 hover:text-foreground'
          )}
          onClick={() => setActive('attach')}
        >
          <Paperclip className="h-3 w-3 shrink-0" aria-hidden />
          <span className="truncate">첨부파일</span>
        </button>
        {relatedTabs.map((tab) => (
          <button
            key={tab.table}
            type="button"
            title={tab.label}
            className={cn(
              'inline-flex h-9 w-22 shrink-0 cursor-pointer items-center justify-center gap-1 border-b-2 px-2 text-[11px] font-medium pointer-events-auto',
              active === tab.table
                ? 'border-primary bg-primary/5 text-primary'
                : 'border-transparent text-muted-foreground hover:bg-muted/50 hover:text-foreground'
            )}
            onClick={() => setActive(tab.table)}
          >
            <span className="truncate">{tab.label}</span>
          </button>
        ))}
        {showWimsTab ? (
          <button
            type="button"
            title="WIMS 검침 이력"
            className={cn(
              'inline-flex h-9 min-w-[7.5rem] shrink-0 cursor-pointer items-center justify-center gap-1 border-b-2 px-2 text-[11px] font-medium pointer-events-auto',
              active === 'wimsHistory'
                ? 'border-primary bg-primary/5 text-primary'
                : 'border-transparent text-muted-foreground hover:bg-muted/50 hover:text-foreground'
            )}
            onClick={() => setActive('wimsHistory')}
          >
            <Gauge className="h-3 w-3 shrink-0" aria-hidden />
            <span className="truncate">WIMS 검침 이력</span>
          </button>
        ) : null}
        {!isConsLedgerDetail ? (
          <button
            type="button"
            title="이력 카드"
            className={cn(
              'inline-flex h-9 min-w-[7.5rem] shrink-0 cursor-pointer items-center justify-center gap-1 border-b-2 px-2 text-[11px] font-medium pointer-events-auto',
              active === 'historyCard'
                ? 'border-primary bg-primary/5 text-primary'
                : 'border-transparent text-muted-foreground hover:bg-muted/50 hover:text-foreground'
            )}
            onClick={() => setActive('historyCard')}
          >
            <ClipboardList className="h-3 w-3 shrink-0" aria-hidden />
            <span className="truncate">이력 카드</span>
          </button>
        ) : null}
        {showConsLedger ? (
          <button
            type="button"
            title="공사대장"
            className={cn(
              'inline-flex h-9 min-w-[5.5rem] shrink-0 cursor-pointer items-center justify-center gap-1 border-b-2 px-2 text-[11px] font-medium pointer-events-auto',
              active === 'consLedger'
                ? 'border-primary bg-primary/5 text-primary'
                : 'border-transparent text-muted-foreground hover:bg-muted/50 hover:text-foreground'
            )}
            onClick={() => setActive('consLedger')}
          >
            <HardHat className="h-3 w-3 shrink-0" aria-hidden />
            <span className="truncate">공사대장</span>
          </button>
        ) : null}
        <button
          type="button"
          title="데이터 이력관리"
          className={cn(
            'inline-flex h-9 min-w-[7.5rem] shrink-0 cursor-pointer items-center justify-center gap-1 border-b-2 px-2 text-[11px] font-medium pointer-events-auto',
            active === 'dataHistory'
              ? 'border-primary bg-primary/5 text-primary'
              : 'border-transparent text-muted-foreground hover:bg-muted/50 hover:text-foreground'
          )}
          onClick={() => setActive('dataHistory')}
        >
          <History className="h-3 w-3 shrink-0" aria-hidden />
          <span className="truncate">데이터 이력관리</span>
        </button>
      </div>
      <div
        className="shrink-0 overflow-hidden px-3 pb-2 pt-1"
        style={{ height: Math.max(80, bodyHeightPx) }}
      >
        {active === 'map' && hasMapTab ? (
          <div className="flex h-full min-h-0 flex-col overflow-hidden rounded-xl border border-border bg-card p-1">
            {mapTabContent}
          </div>
        ) : active === 'attach' ? (
          <div className="flex h-full min-h-0 flex-col overflow-hidden rounded-xl border border-border bg-card">
            {consFolderAttach ? (
              <ServiceFileFolderAttachPanel
                serEng={consFolderAttach.serEng}
                layerSegment={consFolderAttach.layerSegment}
                keyValue={consFolderAttach.keyValue}
                zipLabel={consFolderAttach.zipLabel}
                hideTitle
                active
                presetFolders={CONS_ATTACH_PRESET_FOLDERS}
              />
            ) : (
              <WtlNetworkMapAttachmentSection item={item} fields={fields} />
            )}
          </div>
        ) : active === 'wimsHistory' ? (
          <div className="flex h-full min-h-0 flex-col overflow-hidden rounded-xl border border-border bg-card">
            <WtlNetworkWimsHistoryTab
              item={item}
              relatedModalAnchorHostRef={relatedModalAnchorHostRef}
              hideCustomerTable={bodyHeightPx <= 200}
            />
          </div>
        ) : active === 'historyCard' ? (
          <div className="flex h-full min-h-0 flex-col overflow-hidden rounded-xl border border-border bg-card">
            <DataHistoryCardSection
              hisGubun={String(
                historySourceRow.tableName ?? item.layerKey ?? ''
              ).trim()}
              ftrIdn={ftrIdn}
              showAgency
              variant="panel"
              relatedModalAnchorHostRef={relatedModalAnchorHostRef}
            />
          </div>
        ) : active === 'consLedger' && showConsLedger ? (
          <WtlNetworkConsLedgerTab
            geom={item.geom}
            table={item.fieldsTable || item.layerKey}
            ogcFid={resolveOgcFid(item)}
            excludeConsCode={resolveOpenedConsCode(item)}
            explainAsNewWindow={hasMapTab}
            onNavigateToHit={onNavigateToHit}
          />
        ) : active === 'dataHistory' ? (
          <div className="flex h-full min-h-0 flex-col overflow-hidden rounded-xl border border-border bg-card">
            <WtlFacilityDataHistoryTab
              row={historySourceRow}
              fields={fields}
              serEng="wtlNetworkMap"
              onReverted={onHistoryReverted}
            />
          </div>
        ) : (
          <div className="flex h-full min-h-0 flex-col overflow-hidden rounded-xl border border-border bg-card">
            <div className="flex shrink-0 items-center justify-end px-2 py-1">
              <span className="text-[11px] text-muted-foreground">
                {listLoading || relatedTabsLoading
                  ? '조회 중…'
                  : `${listTotal}건`}
              </span>
            </div>
            <div className="min-h-0 flex-1 overflow-auto">
              {listLoading || relatedTabsLoading ? (
                <RelatedListSkeleton
                  colCount={
                    listFields.length > 0 ? listFields.length : LIST_SKELETON_COLS
                  }
                />
              ) : listError ? (
                <p className="px-2 py-3 text-xs text-destructive">{listError}</p>
              ) : !ftrIdn ? (
                <p className="standard-table-empty">
                  관리번호를 찾을 수 없어 목록을 표시하지 않습니다.
                </p>
              ) : listRows.length === 0 ? (
                <p className="standard-table-empty">해당 현황 데이터가 없습니다.</p>
              ) : listFields.length === 0 ? (
                <p className="standard-table-empty">표시할 필드가 없습니다.</p>
              ) : (
                /* border-collapse+sticky 는 th 보더·배경이 깨져 tbody가 비침 → separate 고정 */
                <table className="w-full min-w-0 table-fixed border-separate border-spacing-0 text-left text-[11px]">
                  <thead className="sticky top-0 z-3">
                    <tr>
                      {listFields.map((f, i) => {
                        const key = String(f.define_field_name ?? '').trim()
                        return (
                          <th
                            key={key || `h-${i}`}
                            className="standard-table-th-left relative h-8 max-w-0 truncate border-b border-t border-border bg-muted px-2 py-0 align-middle text-[11px] font-semibold leading-none text-foreground/90"
                            title={getDefineFieldDisplayLabel(
                              key,
                              f.define_field_kor_name
                            )}
                          >
                            {getDefineFieldDisplayLabel(key, f.define_field_kor_name)}
                          </th>
                        )
                      })}
                    </tr>
                  </thead>
                  <tbody>
                    {listRows.map((row, ri) => {
                      const selected =
                        relatedChildAsModal && relatedDetail != null
                          ? (row.ogcFid != null &&
                              relatedDetail.ogcFid === row.ogcFid) ||
                            (row.ogcFid == null && relatedDetail === row)
                          : selectedIdx === ri
                      return (
                        <tr
                          key={row.ogcFid ?? `r-${ri}`}
                          className={cn(
                            'standard-list-row',
                            selected && 'standard-list-row-selected'
                          )}
                          title={
                            relatedChildAsModal
                              ? '상세보기'
                              : '지도에서 위치 확인'
                          }
                          onClick={() => handleRowClick(row, ri)}
                        >
                          {listFields.map((f, fi) => {
                            const key = String(f.define_field_name ?? '').trim()
                            const raw = getRowValueByField(row.record, key)
                            const value = formatDefineFieldDisplayValue(
                              raw,
                              f.define_field_type,
                              codesByField[key.toLowerCase()],
                              '—'
                            )
                            return (
                              <td
                                key={`${row.ogcFid ?? ri}-${key || fi}`}
                                className="standard-detail-tab-td border-b border-border"
                                title={value}
                              >
                                {value}
                              </td>
                            )
                          })}
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        )}
      </div>
      {relatedChildAsModal && relatedDetail ? (
        <WtlFacilityRelatedDetailFloating
          key={`related-${activeTable}-${relatedDetail.ogcFid ?? selectedIdx ?? 0}`}
          title={activeRelatedLabel}
          row={relatedDetail}
          bundle={listBundle}
          table={activeTable}
          schema="layer"
          serviceName={serviceName}
          anchorPosition={relatedDetailAnchor}
          onClose={() => {
            setRelatedDetail(null)
            setRelatedDetailAnchor(null)
            setSelectedIdx(null)
          }}
          collapsed={relatedDetailCollapsed}
          onToggleCollapsed={() =>
            setRelatedDetailCollapsed((v) => !v)
          }
        />
      ) : null}
    </div>
  )
}
