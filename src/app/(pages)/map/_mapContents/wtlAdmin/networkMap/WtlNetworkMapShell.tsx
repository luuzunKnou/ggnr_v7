'use client'

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type FocusEvent,
} from 'react'
import { useSession } from 'next-auth/react'
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Loader2,
  RefreshCw,
  X,
} from 'lucide-react'
import { call } from '@/lib/api'
import {
  SecurityPledgeModal,
  postDataRequestJson,
} from '@/app/(pages)/_components/securityPledge/SecurityPledgeModal'
import { countWtlNetworkExportItems } from '@/lib/dataRequestProgress'
import { useConsoleMenuAccess } from '@/hooks/useConsoleMenuAccess'
import { hasAnyDevConsoleAccess } from '@/lib/consoleMenuAccess/client'
import { isSuperUser } from '@/lib/auth/superUser'
import {
  formatDefineFieldDisplayValue,
  isDefineFieldCodeType,
  type DefineCodeRow,
} from '@/lib/defineLayerCodeDisplay'
import { formatDetailScalarValue } from '@/lib/formatDetailScalar'
import { claimMapLayerClickDetailHighlight } from '@/lib/mapLayerClickDetailHighlight'
import { cn } from '@/lib/utils'
import { useMapContext } from '../../../_mapComponents/MapContext'
import { canStartMapDrawInteraction } from '../../../_mapComponents/mapDrawInteraction'
import { computeMapDetailDockPin } from '../../../_mapComponents/mapDetailFloatingDock'
import {
  MAP_FLOATING_DETAIL_CLOSE_EVENT,
  MAP_RIGHT_CLICK_EVENT,
  getMapRightClickSeq,
} from '../../../_mapComponents/mapFloatingDetailEvent'
import { notifyLayerClickDetailMatchClose } from '../../layerClickDetail/notifyLayerClickDetailMatchClose'
import { LayerClickDetailFloating } from '../../layerClickDetail/LayerClickDetailFloating'
import { layerClickHitToNetworkRow } from '../../layerClickDetail/layerClickHitToNetworkRow'
import type {
  LayerClickHit,
  LayerClickKeptEntry,
} from '../../layerClickDetail/useLayerClickDetail'
import { MapSideListPanel } from '../../../_mapComponents/MapSideListPanel'
import {
  getDefineFieldDisplayLabel,
  getRowValueByField,
  selectDefineLayerListFields,
  type DefineFieldLike,
} from '../../../_mapComponents/standard/defineLayerRowUtils'
import {
  useWtlNetworkMapLayer,
  type WtlNetworkDetailRelatedLayer,
} from './useWtlNetworkMapLayer'
import {
  loadWtlDefineDisplayBundle,
  peekWtlDefineDisplayBundle,
  prefetchWtlDefineDisplayBundles,
} from './wtlNetworkDefineDisplayCache'
import { WtlNetworkMapStatus } from './WtlNetworkMapStatus'
import { exportWtlNetworkMapExcel } from './exportWtlNetworkMapExcel'
import {
  WtlNetworkExportMenu,
  type WtlNetworkExportLayerOption,
  type WtlNetworkExportScope,
} from './WtlNetworkExportMenu'
import { useEnsureMapCenterInSggOnMount } from '../useEnsureMapCenterInSggOnMount'
import { MAP_AUTO_NAV_MAX_ZOOM } from '../../../_mapComponents/config/mapDefaults'
import {
  extent3857FromGeoJson4326,
  scheduleAnimateMapToCenter3857,
  scheduleFitMapToExtent3857,
} from '../../../_mapComponents/config/mapAutoNavigation'
import { WtlNetworkSectionPanel } from './section/WtlNetworkSectionPanel'
import { WtlNetworkSectionDrawGuide } from './section/WtlNetworkSectionDrawGuide'
import { useWtlNetworkSection } from './section/useWtlNetworkSection'
import { WtlLayerMark } from './WtlLayerMark'
import { getWtlNetLayerDef, isWtlNetZoneLayerKey } from './wtlNetworkLayerCatalog'
import {
  getWtlNetMapSource,
  getWtlNetMapSources,
  getWtlNetPhysicalTable,
  isWtlNetMapGroupedTable,
  listWtlPipeSplitItemsInGroup,
  pickDefaultWtlNetMapSourceId,
  setWtlNetMapSources,
  setWtlNetPhysicalBySource,
  wtlNetKorNameForTable,
  WTL_PIPE_SPLIT_LOGICAL_KEYS,
  type WtlNetMapSourceId,
  type WtlNetMapSourcePayload,
} from './wtlNetworkMapSources'
import { facilityTabLabel } from '../facility/wtlFacilityCatalog'
import adminTabsJson from '@/config/wtlAdmin/adminTabs.json'
import { setSwlMockNetworkVisibleKeys } from '@/lib/swlMock/networkMock'
import { SWL_ADMIN_MOCK_ENABLED } from '@/lib/swlMock/swlMockEnabled'
import tablesJson from '@/config/defineLayer/tables.json'
import type {
  WtlNetworkFilterMeta,
  WtlNetworkRow,
  WtlNetworkStatusListFilter,
} from './wtlNetworkTypes'
import { setNetSaaWord } from './wtlNetworkTypes'


const LIST_DEFAULT = 440
const LIST_MIN = 360
const LIST_MAX = 720
const RESULT_DEFAULT = 420
const RESULT_MIN = 320
const RESULT_MAX = 680
/** 테이블 나열 페이지 건수 */
const LIST_PAGE_SIZE = 7
/** 목록 표 — 행 7개 이상일 때만 적용 (미만은 내용 높이) */
const LIST_TABLE_MIN_HEIGHT_PX = 206
function networkRowToLayerClickHit(row: WtlNetworkRow): LayerClickHit {
  const tableName = String(row.layerKey ?? '').trim()
  const fieldsTable = String(row.fieldsTable ?? tableName).trim() || tableName
  const kor =
    wtlNetKorNameForTable(tableName) ||
    wtlNetKorNameForTable(fieldsTable) ||
    tableName
  const data: Record<string, unknown> = {
    ...(row.record && typeof row.record === 'object' ? { ...row.record } : {}),
  }
  if (row.geom != null) data.geom = row.geom
  return {
    key: String(row.id),
    tableName,
    fieldsTable,
    korName: kor,
    titleValue: String(row.name ?? '').trim(),
    data,
  }
}

let networkKeepModalKeySeq = 0
function nextNetworkKeepModalKey(): string {
  networkKeepModalKeySeq += 1
  return `wtl-network-keep-${networkKeepModalKeySeq}`
}

/** 상세 탭·Search용 — hit 테이블명 집합 */
function undergroundTablesFromHits(hits: LayerClickHit[]): Set<string> {
  const s = new Set<string>()
  for (const hit of hits) {
    for (const v of [hit.tableName, hit.fieldsTable]) {
      const t = String(v ?? '')
        .trim()
        .toLowerCase()
      if (t) s.add(t)
    }
  }
  return s
}

type CommonDetailState = {
  /** null = 다중 hit 레이어 선택 목록 단계 */
  item: WtlNetworkRow | null
  hitRows: WtlNetworkRow[]
  placement: 'listCenter' | 'mapClick'
  anchor?: { top: number; left: number } | null
}

type LayerBoxSlot = {
  key: string
  layerKey: string
  label: string
  geomKind: 'point' | 'line' | 'area'
  mapSources: string[]
}

type LayerBoxData = {
  rows: WtlNetworkRow[]
  total: number
  page: number
}

/** tables.json 행에서 버튼에 쓰는 필드. name이 조회·범례 키 */
type DisplayItem = {
  define_table_name: string
  define_table_kor_name: string
}

/**
 * 상단 밑줄 탭.
 * define_table_name = 조회·범례 키 (tables.json, 소문자)
 * define_table_kor_name = 버튼 한글명
 *
 * 지도 표시 경로
 * - 지하시설물 동기화: 관로·상수시설·급수구역·계량기·기타
 * - 주제도 동기화: 보호구역
 */
/** 관로 탭 — 분할관로(parents %wtl_pipe_lm) 외 고정 항목 */
const GWANRO_FIXED_ITEMS: DisplayItem[] = [
  { define_table_name: 'wtl_sply_ls', define_table_kor_name: '급수관로' },
  { define_table_name: 'wtl_valv_ps', define_table_kor_name: '변류시설' },
  { define_table_name: 'wtl_manh_ps', define_table_kor_name: '상수맨홀' },
]

const GWANRO_PIPE_FALLBACK_ITEMS: DisplayItem[] = WTL_PIPE_SPLIT_LOGICAL_KEYS.map((key) => ({
  define_table_name: key,
  define_table_kor_name: wtlNetKorNameForTable(key) || key,
}))

/** 선택 출처 그룹 내 parents_layer LIKE '%wtl_pipe_lm' + 고정 항목 */
function buildGwanroItems(sourceId: string): DisplayItem[] {
  const src = getWtlNetMapSource(sourceId)
  const pipe = listWtlPipeSplitItemsInGroup(src?.tables ?? []).map((it) => ({
    define_table_name: it.key,
    define_table_kor_name: it.kor,
  }))
  return [...(pipe.length > 0 ? pipe : GWANRO_PIPE_FALLBACK_ITEMS), ...GWANRO_FIXED_ITEMS]
}

const WTL_DISPLAY_GROUPS: { title: string; items: DisplayItem[] }[] = [
  {
    title: '관로',
    items: [...GWANRO_PIPE_FALLBACK_ITEMS, ...GWANRO_FIXED_ITEMS],
  },
  {
    title: '상수시설',
    /** 시설관리 adminTabs.wtlFacility — 한글명은 tables.json */
    items: (Array.isArray(adminTabsJson.wtlFacility) ? adminTabsJson.wtlFacility : []).map(
      (raw) => {
        const name = String(raw ?? '')
          .trim()
          .toLowerCase()
        return {
          define_table_name: name,
          define_table_kor_name:
            facilityTabLabel(name) || wtlNetKorNameForTable(name) || name,
        }
      }
    ),
  },
  {
    title: '급수구역',
    items: [
      { define_table_name: 'wtl_wtsa_as', define_table_kor_name: '급수구역' },
      { define_table_name: 'wtl_wtssa_as', define_table_kor_name: '급수분구' },
      { define_table_name: 'wtl_wtsba_as', define_table_kor_name: '급수블록' },
    ],
  },
  {
    title: '계량기',
    items: [{ define_table_name: 'wtl_meta_ps', define_table_kor_name: '급수전계량기' }],
  },
  {
    title: '보호구역',
    items: [
      {
        define_table_name: 'lsmd_cont_um710_umi100',
        define_table_kor_name: '상수원 보호구역',
      },
      {
        define_table_name: 'lsmd_cont_um711_um1100',
        define_table_kor_name: '공장설립 제한지역',
      },
    ],
  },
  {
    title: '기타',
    items: [
      { define_table_name: 'wtl_leak_ps', define_table_kor_name: '누수지점 및 복구내역' },
      { define_table_name: 'wtl_task_as', define_table_kor_name: '상수 업데이트 내역' },
    ],
  },
]

/** 하수행정 관망조회 — 같은 화면, 하수 레이어 묶음 (DB에 없는 레이어 탭은 자동 숨김) */
const SWL_DISPLAY_GROUPS: { title: string; items: DisplayItem[] }[] = [
  {
    title: '관로',
    items: [
      { define_table_name: 'swl_pipe_lm_sba004', define_table_kor_name: '오수관' },
      { define_table_name: 'swl_pipe_lm_sba903', define_table_kor_name: '압송관' },
      { define_table_name: 'swl_pipe_lm_sba002', define_table_kor_name: '차집관' },
      { define_table_name: 'swl_pipe_lm_sba001', define_table_kor_name: '합류관' },
      { define_table_name: 'swl_pipe_lm_sba003', define_table_kor_name: '우수관' },
      { define_table_name: 'swl_pipe_lm_etc', define_table_kor_name: '하수관거(기타)' },
      { define_table_name: 'swl_pipe_as', define_table_kor_name: '면형하수관거' },
      { define_table_name: 'swl_conn_ls_sba004', define_table_kor_name: '하수연결관(오수)' },
      { define_table_name: 'swl_conn_ls_sba003', define_table_kor_name: '하수연결관(우수)' },
      { define_table_name: 'swl_conn_ls_etc', define_table_kor_name: '하수연결관(기타)' },
      { define_table_name: 'swl_side_ls', define_table_kor_name: '측구' },
    ],
  },
  {
    title: '맨홀',
    items: [
      { define_table_name: 'swl_manh_ps_smu002', define_table_kor_name: '오수맨홀' },
      { define_table_name: 'swl_manh_ps_smu005', define_table_kor_name: '차집맨홀' },
      { define_table_name: 'swl_manh_ps_smu004', define_table_kor_name: '합류맨홀' },
      { define_table_name: 'swl_manh_ps_smu001', define_table_kor_name: '우수맨홀' },
      { define_table_name: 'swl_manh_ps_smu003', define_table_kor_name: '집수맨홀' },
      { define_table_name: 'swl_manh_ps_etc', define_table_kor_name: '하수맨홀(기타)' },
    ],
  },
  {
    title: '물받이',
    items: [
      { define_table_name: 'swl_bssb_ps', define_table_kor_name: '배수설비' },
      { define_table_name: 'swl_bssb_as', define_table_kor_name: '배수설비구역' },
      { define_table_name: 'swl_spot_ps_sbd002', define_table_kor_name: '오수받이' },
      { define_table_name: 'swl_spot_ps_sbd001', define_table_kor_name: '우수받이' },
      { define_table_name: 'swl_spot_ps_etc', define_table_kor_name: '물받이(기타)' },
    ],
  },
  {
    title: '부속시설',
    items: [
      { define_table_name: 'swl_spew_ps', define_table_kor_name: '토구' },
      { define_table_name: 'swl_clay_ps', define_table_kor_name: '우수토실' },
      { define_table_name: 'swl_rsph_ps', define_table_kor_name: '역사이펀' },
      { define_table_name: 'swl_vent_ps', define_table_kor_name: '환기구' },
      { define_table_name: 'swl_pump_ps', define_table_kor_name: '하수펌프장' },
      { define_table_name: 'swl_dran_ps', define_table_kor_name: '하수처리장' },
    ],
  },
  {
    title: '구역',
    items: [
      { define_table_name: 'swl_aodp_as', define_table_kor_name: '처리구역' },
      { define_table_name: 'swl_dodp_as', define_table_kor_name: '처리분구' },
      { define_table_name: 'swl_aodr_as', define_table_kor_name: '배수구역' },
      { define_table_name: 'swl_dodr_as', define_table_kor_name: '배수분구' },
    ],
  },
  {
    title: '기타',
    items: [
      { define_table_name: 'swl_dept_ps', define_table_kor_name: '하수관거심도' },
      { define_table_name: 'swl_task_as', define_table_kor_name: '하수 업데이트 내역' },
    ],
  },
]

/** 하수 레이어 버튼 — tables.json define_table_idx 오름차순. 같은 순번은 정의 파일 순서 */
const SWL_DEFINE_TABLE_ORDER = (() => {
  const map = new Map<string, { idx: number; pos: number }>()
  const rows = (Array.isArray(tablesJson) ? tablesJson : []) as {
    define_table_name?: string
    define_table_idx?: string | number
  }[]
  rows.forEach((row, pos) => {
    const name = String(row.define_table_name ?? '')
      .trim()
      .toLowerCase()
    if (!name || map.has(name)) return
    const raw = String(row.define_table_idx ?? '').trim()
    const idx = raw === '' ? Number.NaN : Number(raw)
    map.set(name, { idx: Number.isFinite(idx) ? idx : Number.MAX_SAFE_INTEGER, pos })
  })
  return map
})()

for (const group of SWL_DISPLAY_GROUPS) {
  group.items.sort((a, b) => {
    const oa = SWL_DEFINE_TABLE_ORDER.get(a.define_table_name.toLowerCase())
    const ob = SWL_DEFINE_TABLE_ORDER.get(b.define_table_name.toLowerCase())
    const ia = oa?.idx ?? Number.MAX_SAFE_INTEGER
    const ib = ob?.idx ?? Number.MAX_SAFE_INTEGER
    if (ia !== ib) return ia - ib
    return (oa?.pos ?? Number.MAX_SAFE_INTEGER) - (ob?.pos ?? Number.MAX_SAFE_INTEGER)
  })
}

/**
 * 하수 [오수계]·[우수계] — 업무 단위로 한 번에 켜는 레이어.
 * 오수계 = 처리장 쪽, 우수계 = 하천 쪽.
 * 합류관·합류맨홀·처리분구·하수관거심도·부속 공통(우수토실·역사이펀·환기구·하수펌프장)은 양쪽.
 * 연결관·받이는 오수/우수로 나눔. 미지정(처리구역·배수구역·배수분구·업데이트 내역 등)은 «전체»만.
 */
const SWL_SYSTEM_PRESETS = {
  sewage: {
    label: '오수계',
    keys: [
      // 관로
      'swl_pipe_lm_sba004',
      'swl_pipe_lm_sba903',
      'swl_pipe_lm_sba002',
      'swl_pipe_lm_sba001',
      'swl_pipe_as',
      'swl_conn_ls_sba004',
      // 맨홀
      'swl_manh_ps_smu002',
      'swl_manh_ps_smu005',
      'swl_manh_ps_smu004',
      // 물받이
      'swl_spot_ps_sbd002',
      'swl_bssb_ps',
      'swl_bssb_as',
      // 부속 (오수 전용 + 공통)
      'swl_dran_ps',
      'swl_clay_ps',
      'swl_rsph_ps',
      'swl_vent_ps',
      'swl_pump_ps',
      // 구역·기타 공통
      'swl_dodp_as',
      'swl_dept_ps',
    ],
  },
  rain: {
    label: '우수계',
    keys: [
      // 관로 (합류관 포함)
      'swl_pipe_lm_sba003',
      'swl_pipe_lm_sba001',
      'swl_conn_ls_sba003',
      'swl_side_ls',
      // 맨홀
      'swl_manh_ps_smu001',
      'swl_manh_ps_smu003',
      'swl_manh_ps_smu004',
      // 물받이
      'swl_spot_ps_sbd001',
      'swl_spot_ps_etc',
      // 부속 (우수 전용 + 공통)
      'swl_spew_ps',
      'swl_clay_ps',
      'swl_rsph_ps',
      'swl_vent_ps',
      'swl_pump_ps',
      // 구역·기타 공통
      'swl_dodp_as',
      'swl_dept_ps',
    ],
  },
} as const
/** 'all' = 하수 레이어 전체 (#4120) */
type SwlSystemPresetId = keyof typeof SWL_SYSTEM_PRESETS | 'all'
const SWL_SYSTEM_PRESET_IDS: SwlSystemPresetId[] = ['sewage', 'rain', 'all']
const swlPresetLabel = (id: SwlSystemPresetId) => (id === 'all' ? '전체' : SWL_SYSTEM_PRESETS[id].label)

/** 필터 범위(연도·관경·재질) 계산용 관로 키 */
const SWL_FILTER_META_KEYS = [
  'swl_pipe_lm_sba004',
  'swl_pipe_lm_sba903',
  'swl_pipe_lm_sba002',
  'swl_pipe_lm_sba001',
  'swl_pipe_lm_sba003',
  'swl_pipe_lm_etc',
  'swl_conn_ls_sba004',
  'swl_conn_ls_sba003',
  'swl_conn_ls_etc',
]

export type WtlNetworkDomain = 'wtl' | 'swl'

/** 지금 열린 관망조회의 레이어 묶음. 상수·하수 패널은 동시에 열리지 않는다 */
let DISPLAY_GROUPS = WTL_DISPLAY_GROUPS

type WtlNetLayerShowMode = 'underground' | 'thematic'

const LAYER_SHOW_MODE_BY_GROUP: Record<string, WtlNetLayerShowMode> = {
  관로: 'underground',
  상수시설: 'underground',
  급수구역: 'underground',
  계량기: 'underground',
  기타: 'underground',
  보호구역: 'thematic',
}

function getLayerShowMode(key: string): WtlNetLayerShowMode {
  for (const g of DISPLAY_GROUPS) {
    if (g.items.some((i) => i.define_table_name === key)) {
      return LAYER_SHOW_MODE_BY_GROUP[g.title] ?? 'underground'
    }
  }
  return 'underground'
}

const SEARCH_TOOLS = ['구역설정', '단면도', 'SHP 다운로드', '엑셀 다운로드'] as const

function allKeysOfAllDisplayGroups(): string[] {
  const keys = new Set<string>()
  for (const g of DISPLAY_GROUPS) {
    if (g.title === '관로' && DISPLAY_GROUPS === WTL_DISPLAY_GROUPS) {
      for (const k of WTL_PIPE_SPLIT_LOGICAL_KEYS) keys.add(k)
      for (const it of GWANRO_FIXED_ITEMS) keys.add(it.define_table_name)
      continue
    }
    for (const it of g.items) keys.add(it.define_table_name)
  }
  return [...keys]
}

/** 다운로드/Excel 모달 — 전체 레이어 목록 */
function buildExportLayerOptions(): WtlNetworkExportLayerOption[] {
  return DISPLAY_GROUPS.flatMap((g) =>
    g.items.map((item) => ({
      key: item.define_table_name,
      label: item.define_table_kor_name,
      group: g.title,
    }))
  )
}
let EXPORT_LAYER_OPTIONS: WtlNetworkExportLayerOption[] = buildExportLayerOptions()

let INITIAL_GROUP = DISPLAY_GROUPS[0]?.title ?? '관로'
/** 전체 탭 레이어 기본 ON */
let INITIAL_LAYER_KEYS = allKeysOfAllDisplayGroups()

/** 상수·하수 레이어 묶음 전환 (렌더 첫머리에서 호출) */
function applyNetDomain(domain: WtlNetworkDomain) {
  setNetSaaWord(domain === 'swl' ? '관종' : '관용도')
  const next = domain === 'swl' ? SWL_DISPLAY_GROUPS : WTL_DISPLAY_GROUPS
  if (DISPLAY_GROUPS === next) return
  DISPLAY_GROUPS = next
  EXPORT_LAYER_OPTIONS = buildExportLayerOptions()
  INITIAL_GROUP = DISPLAY_GROUPS[0]?.title ?? '관로'
  INITIAL_LAYER_KEYS = allKeysOfAllDisplayGroups()
}

/**
 * 관망 레이어 키 → 지하시설물 패널 tableName
 *
 * - 관로 saa 분할(wtl_pipe_lm_saa004 등): 패널·GeoServer 발행명은 분할 키.
 *   부모 물리테이블(wtl_pipe_lm)을 visible에 넣으면 serviceLayer가 전체 관로를
 *   추가로 그려 배수·송수가 겹쳐 보인다 → 부모명은 넣지 않는다.
 * - 대진 등 remap 물리명(d_wtl_pipe_lm)만 있는 출처는 분할 자식이 없으므로 물리명 사용.
 */
function resolveUndergroundTableNames(key: string, sourceId: string): string[] {
  if (getLayerShowMode(key) !== 'underground') return []
  const def = getWtlNetLayerDef(key)
  if (!def?.table) return []

  const keyName = String(key ?? '').trim()
  const defineName = String(def.defineTable ?? '').trim()
  const baseTable = String(def.table ?? '').trim()
  // 하수 — 분할(오수관·우수맨홀 등)은 분할 레이어명, 나머지는 물리명
  if (keyName.toLowerCase().startsWith('swl_')) {
    return [def.cond ? keyName : baseTable].filter(Boolean)
  }
  // 급수구역·분구·블록 — 출처(상수/대진) 그룹 밖. 물리명으로 지하시설물 동기화
  if (isWtlNetZoneLayerKey(key)) {
    return [...new Set([baseTable, defineName, keyName].filter(Boolean))]
  }

  const isVirtualSplit =
    !!baseTable &&
    ((!!keyName && keyName.toLowerCase() !== baseTable.toLowerCase()) ||
      (!!defineName && defineName.toLowerCase() !== baseTable.toLowerCase()))

  const src = getWtlNetMapSource(sourceId)
  const out: string[] = []

  // 한글명·DB 데이터 실존 기준 물리 테이블 (저수조 tank/rsrv 등)
  // 선택 출처 그룹 tables에 있을 때만 — 타 출처 전용(수압계 등) 잔존 방지
  if (!isVirtualSplit) {
    const phys = getWtlNetPhysicalTable(key, sourceId)
    if (phys) {
      const physLow = phys.toLowerCase()
      const inSrc =
        !src ||
        src.tables.some((t) => String(t).toLowerCase() === physLow)
      if (inSrc) return [phys]
    }
  }

  if (isVirtualSplit) {
    if (src) {
      // 그룹 소속 테이블만 — 상수 논리키(wtl_pipe_lm_etc)를 대진 wanted에 넣지 않음
      for (const c of [keyName, defineName]) {
        if (!c) continue
        const remapped = src.remapTable(c)
        const hit =
          src.tables.find((t) => t.toLowerCase() === remapped.toLowerCase()) ??
          src.tables.find((t) => t.toLowerCase() === c.toLowerCase())
        if (hit) out.push(hit)
      }
      // 분할 자식이 tables에 없을 때: 대진→remap 부모, 상수→부모 실존 시 분할 논리키(WMS명)
      if (out.length === 0) {
        const remappedBase = src.remapTable(baseTable)
        const physical =
          src.tables.find((t) => t.toLowerCase() === remappedBase.toLowerCase()) ??
          src.tables.find((t) => t.toLowerCase() === baseTable.toLowerCase())
        if (physical) {
          if (physical.toLowerCase() !== baseTable.toLowerCase()) {
            out.push(physical)
          } else if (keyName) {
            out.push(keyName)
          } else if (defineName) {
            out.push(defineName)
          }
        }
      }
    } else {
      if (keyName) out.push(keyName)
      if (defineName && defineName.toLowerCase() !== keyName.toLowerCase()) {
        out.push(defineName)
      }
    }
    return [...new Set(out.filter(Boolean))]
  }

  if (src) {
    const remapped = src.remapTable(baseTable)
    const hit =
      src.tables.find((t) => t.toLowerCase() === remapped.toLowerCase()) ??
      src.tables.find((t) => t.toLowerCase() === baseTable.toLowerCase())
    if (hit) {
      out.push(hit)
    } else if (baseTable) {
      // 관망 출처 그룹(상수/대진)에 속한 테이블은 이 그룹에 없으면 동기화하지 않음
      // (수압계 등 상수 전용이 대진 전환 후에도 남는 문제 방지)
      // CCTV 등 그룹 밖 레이어만 물리명 그대로 유지
      const grouped =
        isWtlNetMapGroupedTable(baseTable) ||
        isWtlNetMapGroupedTable(keyName) ||
        isWtlNetMapGroupedTable(defineName)
      if (!grouped) out.push(baseTable)
    }
  } else if (baseTable) {
    out.push(baseTable)
  } else if (keyName) {
    out.push(keyName)
  }
  return [...new Set(out.filter(Boolean))]
}

/** 보호구역 → 주제도 tableName */
function resolveThematicTableNames(key: string): string[] {
  if (getLayerShowMode(key) !== 'thematic') return []
  const name = String(key ?? '').trim()
  return name ? [name] : []
}

/** 개발자 title용 — 선택 출처 remap·주제도·지하시설물 물리명 */
function resolveLayerEngName(key: string, sourceId: string): string {
  const mode = getLayerShowMode(key)
  if (mode === 'thematic') return resolveThematicTableNames(key)[0] ?? key
  const resolved = resolveUndergroundTableNames(key, sourceId)
  if (resolved[0]) return resolved[0]
  const def = getWtlNetLayerDef(key)
  return String(def?.defineTable ?? def?.table ?? key).trim() || key
}

function collectManagedUndergroundNames(sourceIds: readonly string[]): Set<string> {
  const managed = new Set<string>()
  for (const g of DISPLAY_GROUPS) {
    for (const item of g.items) {
      const key = item.define_table_name
      if (getLayerShowMode(key) !== 'underground') continue
      for (const sid of sourceIds) {
        for (const n of resolveUndergroundTableNames(key, sid)) managed.add(n)
        // 분할 시 wanted에는 안 넣는 부모 물리명도 관리 — 잔여 serviceLayer 전체관로 제거
        const base = String(getWtlNetLayerDef(key)?.table ?? '').trim()
        if (!base) continue
        managed.add(base)
        const src = getWtlNetMapSource(sid)
        if (!src) continue
        const remapped = src.remapTable(base)
        const hit =
          src.tables.find((t) => t.toLowerCase() === remapped.toLowerCase()) ??
          src.tables.find((t) => t.toLowerCase() === base.toLowerCase())
        if (hit) managed.add(hit)
      }
    }
  }
  return managed
}

function collectManagedThematicNames(): Set<string> {
  const managed = new Set<string>()
  for (const g of DISPLAY_GROUPS) {
    for (const item of g.items) {
      for (const n of resolveThematicTableNames(item.define_table_name)) managed.add(n)
    }
  }
  return managed
}

const GROUP_BTN = 'standard-layer-toggle-chip cursor-pointer'
const GROUP_BTN_ON = 'standard-layer-toggle-chip-active'
const GROUP_BTN_OFF = 'standard-layer-toggle-chip-inactive'

type Props = {
  leftOffsetPx: number
  onTotalWidthChange: (width: number) => void
  onClose: () => void
  /** 'swl' = 하수행정 관망조회 (같은 화면, 하수 레이어) */
  domain?: WtlNetworkDomain
}

const RANGE_THUMB =
  'pointer-events-none absolute inset-x-0 top-0 h-full w-full appearance-none bg-transparent [&::-webkit-slider-runnable-track]:bg-transparent [&::-webkit-slider-thumb]:pointer-events-auto [&::-webkit-slider-thumb]:mt-0 [&::-webkit-slider-thumb]:h-7 [&::-webkit-slider-thumb]:w-1.5 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:cursor-ew-resize [&::-webkit-slider-thumb]:rounded-sm [&::-webkit-slider-thumb]:border-0 [&::-webkit-slider-thumb]:bg-primary [&::-moz-range-track]:bg-transparent [&::-moz-range-thumb]:pointer-events-auto [&::-moz-range-thumb]:h-7 [&::-moz-range-thumb]:w-1.5 [&::-moz-range-thumb]:cursor-ew-resize [&::-moz-range-thumb]:rounded-sm [&::-moz-range-thumb]:border-none [&::-moz-range-thumb]:bg-primary'

function MaterialChoices({
  names,
  selected,
  onToggle,
}: {
  names: string[]
  selected: Set<string>
  onToggle: (name: string) => void
}) {
  return (
    <div className="standard-filter-chips min-w-0 flex-1">
      {names.map((name) => {
        const on = selected.has(name)
        return (
          <button
            key={name}
            type="button"
            title={name}
            className={cn('standard-filter-chip cursor-pointer', on && 'standard-filter-chip-active')}
            onClick={() => onToggle(name)}
          >
            {name}
          </button>
        )
      })}
    </div>
  )
}

function parseRangeEnds(
  fromRaw: string,
  toRaw: string,
  min: number,
  max: number
): { from: number; to: number } | null {
  const start = Number(String(fromRaw).replace(/[^\d.]/g, ''))
  const end = Number(String(toRaw).replace(/[^\d.]/g, ''))
  if (!Number.isFinite(start) && !Number.isFinite(end)) return null
  const a = Number.isFinite(start) ? start : min
  const b = Number.isFinite(end) ? end : max
  const from = Math.min(max, Math.max(min, Math.round(Math.min(a, b))))
  const to = Math.min(max, Math.max(min, Math.round(Math.max(a, b))))
  return { from, to }
}

function DualRange({
  label,
  unit,
  min,
  max,
  from,
  to,
  onChange,
}: {
  label: string
  unit: string
  min: number
  max: number
  from: number
  to: number
  onChange: (from: number, to: number) => void
}) {
  const [editing, setEditing] = useState(false)
  const [draftFrom, setDraftFrom] = useState('')
  const [draftTo, setDraftTo] = useState('')
  const cancelEdit = useRef(false)
  const editWrapRef = useRef<HTMLDivElement>(null)
  const span = Math.max(max - min, 1)
  const left = ((from - min) / span) * 100
  const width = ((to - from) / span) * 100
  const text = unit ? `${from}${unit} ~ ${to}${unit}` : `${from} ~ ${to}`
  const isYearLabel = label === '연도' || label === '관로 연도'
  const startLabel = isYearLabel ? '시작년도' : `${label} 시작`
  const endLabel = isYearLabel ? '종료년도' : `${label} 종료`

  function commitDraft() {
    if (cancelEdit.current) {
      cancelEdit.current = false
      setEditing(false)
      return
    }
    const parsed = parseRangeEnds(draftFrom, draftTo, min, max)
    if (parsed) onChange(parsed.from, parsed.to)
    setEditing(false)
  }

  function onEditBlur(e: FocusEvent<HTMLInputElement>) {
    const next = e.relatedTarget
    if (next instanceof Node && editWrapRef.current?.contains(next)) return
    commitDraft()
  }

  return (
    <div className="flex items-center gap-1">
      <span className="standard-detail-hit-label w-[4.5rem] shrink-0 text-foreground!">{label}</span>
      <div
        className="relative h-7 min-w-0 flex-1"
        title={`${label} 범위 · 클릭하면 직접 입력`}
        onClick={(e) => {
          if (editing) return
          if ((e.target as HTMLElement).closest('input[type="range"]')) return
          setDraftFrom(String(from))
          setDraftTo(String(to))
          setEditing(true)
        }}
      >
        <div className="pointer-events-none absolute inset-0 overflow-hidden rounded border border-border bg-muted/40">
          <div
            className="absolute inset-y-0 bg-primary/20"
            style={{ left: `${left}%`, width: `${width}%` }}
          />
          {!editing && (
            <span className="absolute inset-0 flex items-center justify-center px-1 text-[11px] text-foreground">
              {text}
            </span>
          )}
        </div>
        {editing ? (
          <div
            ref={editWrapRef}
            className="absolute inset-0 z-20 flex items-center gap-1 rounded border border-border bg-background px-1"
          >
            <input
              autoFocus
              inputMode="numeric"
              value={draftFrom}
              aria-label={startLabel}
              title={startLabel}
              placeholder={startLabel}
              className="h-full min-w-0 flex-1 bg-transparent text-center text-[11px] text-foreground outline-none"
              onChange={(e) => setDraftFrom(e.target.value.replace(/[^\d]/g, ''))}
              onBlur={onEditBlur}
              onKeyDown={(e) => {
                if (e.key === 'Enter') e.currentTarget.blur()
                if (e.key === 'Escape') {
                  cancelEdit.current = true
                  e.currentTarget.blur()
                }
              }}
            />
            <span className="shrink-0 text-[11px] text-muted-foreground" aria-hidden>
              ~
            </span>
            <input
              inputMode="numeric"
              value={draftTo}
              aria-label={endLabel}
              title={endLabel}
              placeholder={endLabel}
              className="h-full min-w-0 flex-1 bg-transparent text-center text-[11px] text-foreground outline-none"
              onChange={(e) => setDraftTo(e.target.value.replace(/[^\d]/g, ''))}
              onBlur={onEditBlur}
              onKeyDown={(e) => {
                if (e.key === 'Enter') e.currentTarget.blur()
                if (e.key === 'Escape') {
                  cancelEdit.current = true
                  e.currentTarget.blur()
                }
              }}
            />
          </div>
        ) : (
          <>
            <input
              type="range"
              min={min}
              max={max}
              value={from}
              aria-label={`${label} 부터`}
              className={RANGE_THUMB}
              onChange={(e) => onChange(Math.min(Number(e.target.value), to), to)}
            />
            <input
              type="range"
              min={min}
              max={max}
              value={to}
              aria-label={`${label} 까지`}
              className={RANGE_THUMB}
              onChange={(e) => onChange(from, Math.max(Number(e.target.value), from))}
            />
          </>
        )}
      </div>
    </div>
  )
}

type ListColumn = {
  key: string
  label: string
  field?: DefineFieldLike
}

/** 관리 도구(로그 보기)와 동일 권한: title에 한글·영문 병기 */
function dualTitle(korOrLabel: string, engName: string, showFieldKeys: boolean): string {
  const primary = String(korOrLabel ?? '').trim()
  const eng = String(engName ?? '').trim()
  if (!showFieldKeys) return primary || eng
  if (primary && eng && primary.toLowerCase() !== eng.toLowerCase()) {
    return primary + ' (' + eng + ')'
  }
  return primary || eng
}

function listHeaderTitle(col: ListColumn, showFieldKeys: boolean): string {
  const label = String(col.label ?? '').trim()
  const name = String(col.field?.define_field_name ?? col.key ?? '').trim()
  const kor = String(col.field?.define_field_kor_name ?? '').trim()
  return dualTitle(kor || label, name, showFieldKeys)
}


/** define 없을 때 임시 헤더 (show_list 로드 전·미설정) */
function fallbackListColumns(geomKind: string): ListColumn[] {
  const cols: ListColumn[] = [
    { key: 'name', label: '번호' },
    { key: 'diameter', label: '구경' },
    { key: 'material', label: '재질' },
  ]
  if (geomKind === 'line') cols.push({ key: 'length', label: '연장' })
  cols.push({ key: 'year', label: '연도' })
  return cols
}

/** define_field_show_list + define_field_idx 순 헤더. 한글화 전이면 null */
function resolveListColumns(
  sample: WtlNetworkRow | undefined,
  geomKind: string
): { columns: ListColumn[]; codesByField: Record<string, DefineCodeRow[]> } | null {
  const fieldsTable = String(sample?.fieldsTable ?? '').trim()
  const fallback = String(sample?.fieldsTableFallback ?? '').trim() || null
  if (fieldsTable) {
    const bundle = peekWtlDefineDisplayBundle(fieldsTable, fallback)
    if (!bundle) return null
      const listFields = selectDefineLayerListFields(bundle.fields)
      if (listFields.length > 0) {
        return {
          columns: listFields.map((f) => {
            const key = String(f.define_field_name ?? '').trim()
            return {
              key,
              label: getDefineFieldDisplayLabel(key, f.define_field_kor_name),
              field: f,
            }
          }),
          codesByField: bundle.codesByField,
      }
    }
  }
  return { columns: fallbackListColumns(geomKind), codesByField: {} }
}

function listCellParts(
  item: WtlNetworkRow,
  col: ListColumn,
  codesByField: Record<string, DefineCodeRow[]>,
  showFieldKeys: boolean
): { text: string; title: string } {
  if (col.field) {
    const record = item.record
    if (record) {
      const raw = getRowValueByField(record, col.key)
      const text = formatDefineFieldDisplayValue(
        raw,
        col.field.define_field_type,
        codesByField[col.key.toLowerCase()],
        '—'
      )
      if (showFieldKeys && isDefineFieldCodeType(col.field.define_field_type)) {
        const rawText = formatDetailScalarValue(raw, { empty: '—', asLiteral: true })
        if (rawText !== '—' && text !== '—' && rawText !== text) {
          return { text, title: text + ' (' + rawText + ')' }
        }
      }
      return { text, title: text }
    }
  }
  const legacyKey = col.key as keyof WtlNetworkRow
  const value = item[legacyKey]
  if (typeof value !== 'string' || value === '') return { text: '—', title: '—' }
  return { text: value, title: value }
}


const DEFAULT_META: WtlNetworkFilterMeta = {
  yearMin: 1970,
  yearMax: new Date().getFullYear(),
  diameterMin: 0,
  diameterMax: 2000,
  materials: [],
  materialLabelToCodes: {},
  materialTopCodes: [],
}

/** 슬라이더가 전체 구간이면 조건에서 빼서 지도·통계가 불필요한 비교를 하지 않게 한다. */
function narrowedRange(
  from: number,
  to: number,
  min: number,
  max: number
): { from: number | null; to: number | null } {
  if (!Number.isFinite(from) || !Number.isFinite(to)) return { from: null, to: null }
  if (from <= min && to >= max) return { from: null, to: null }
  return { from, to }
}

/** 지도 범위의 소수점 흔들림은 같은 화면으로 본다. */
function bboxKey(bbox: [number, number, number, number] | null | undefined): string {
  if (!bbox || bbox.length !== 4) return ''
  return bbox.map((n) => Math.round(n)).join(',')
}

export function WtlNetworkMapShell({
  leftOffsetPx,
  onTotalWidthChange,
  onClose,
  domain = 'wtl',
}: Props) {
  applyNetDomain(domain)
  const mapContext = useMapContext()
  useEnsureMapCenterInSggOnMount()

  const { data: session } = useSession()
  const { levels: consoleMenuLevels, loading: consoleAccessLoading } = useConsoleMenuAccess()
  /** 우측 «로그 보기» 버튼과 동일: 슈퍼유저 또는 개발자 콘솔 접근 */
  const showFieldKeys = useMemo(() => {
    if (isSuperUser(session?.user?.id)) return true
    if (consoleAccessLoading) return false
    return hasAnyDevConsoleAccess(consoleMenuLevels)
  }, [session?.user?.id, consoleAccessLoading, consoleMenuLevels])
  const [listWidth, setListWidth] = useState(LIST_DEFAULT)
  const [resultWidth, setResultWidth] = useState(RESULT_DEFAULT)
  const [extraOn, setExtraOn] = useState<Set<string>>(() => new Set(INITIAL_LAYER_KEYS))
  useEffect(() => {
    const offRef = mapContext?.wtlNetworkLayersOffRef
    if (!offRef) return
    offRef.current = () => setExtraOn(new Set())
    return () => {
      offRef.current = null
    }
  }, [mapContext?.wtlNetworkLayersOffRef])
  const [mapSources, setMapSources] = useState<Set<WtlNetMapSourceId>>(() => new Set())
  const [availableSourceIds, setAvailableSourceIds] = useState<string[]>([])
  /** null=미확인(잠깐 전체 허용), Set=선택 출처 기준 실테이블 있는 키만 */
  const [availableLayerKeys, setAvailableLayerKeys] = useState<Set<string> | null>(null)
  /** 출처×논리키 → 물리 테이블 (범례·지하시설물). 서버 한글명·데이터 실존 resolve */
  const [physicalBySource, setPhysicalBySource] = useState<
    Record<string, Record<string, string>>
  >({})
  /** 단면도 데이터 범례로 켠 선택자 — 패널 닫을 때 하이라이트 제거용 */
  const sectionLegendSelectionRef = useRef(false)
  /** 공통 상세 플로팅 (목록 클릭·지도 클릭 공용) */
  const [commonDetail, setCommonDetail] = useState<CommonDetailState | null>(null)
  const [commonDetailMinimized, setCommonDetailMinimized] = useState(false)
  const commonDetailRef = useRef<CommonDetailState | null>(null)
  commonDetailRef.current = commonDetail
  /** 새 창으로 분리된 킵 모달 (기본 모달과 동일) */
  const [keptModals, setKeptModals] = useState<LayerClickKeptEntry[]>([])
  
  const listPageSize = LIST_PAGE_SIZE
  const [group, setGroup] = useState(INITIAL_GROUP)
  const [keyword, setKeyword] = useState('')
  const [keywordDraft, setKeywordDraft] = useState('')
  /** 통합검색 한글 코드 → WMS ECQL (목록과 동일, 서버 resolve) */
  const [keywordCqlByLayerKey, setKeywordCqlByLayerKey] = useState<
    Record<string, string>
  >({})
  /** false = resolve 대기·키워드 변경 직후 (WMS 키워드 조건 보류) */
  const [keywordCqlReady, setKeywordCqlReady] = useState(true)
  const [meta, setMeta] = useState<WtlNetworkFilterMeta>(DEFAULT_META)
  const [diameterFrom, setDiameterFrom] = useState(DEFAULT_META.diameterMin)
  const [diameterTo, setDiameterTo] = useState(DEFAULT_META.diameterMax)
  const [materials, setMaterials] = useState<Set<string>>(() => new Set())
  const [yearFrom, setYearFrom] = useState(DEFAULT_META.yearMin)
  const [yearTo, setYearTo] = useState(DEFAULT_META.yearMax)
  const [emdSelected, setEmdSelected] = useState('')
  const [riSelected, setRiSelected] = useState('')
  const [supplyBlock, setSupplyBlock] = useState('')
  /** 읍면동·리·급수블록 경계 WKT (5181) */
  const [areaWkts5181, setAreaWkts5181] = useState<string[]>([])
  /** 위치 경계 WKT 조회 중 — SHP 부가자료가 원본 전부로 빠지지 않게 */
  const [areaWktsLoading, setAreaWktsLoading] = useState(false)
  /** 구역설정(다각형 그리기) WKT — standardList 도형검색과 동일 경로 */
  const [zoneWkt5181, setZoneWkt5181] = useState<string | null>(null)
  const [zoneDrawing, setZoneDrawing] = useState(false)
  const [emdOptions, setEmdOptions] = useState<{ code: string; name: string }[]>([])
  const [supplyBlockOptions, setSupplyBlockOptions] = useState<{ value: string; label: string }[]>([])
  const [riOptions, setRiOptions] = useState<{ code: string; name: string }[]>([])
  /** 지도 하이라이트·범례 전용 선택 (활성 상세 item과 동기) */
  const [selected, setSelected] = useState<WtlNetworkRow | null>(null)
  const [detailRelatedLayer, setDetailRelatedLayer] =
    useState<WtlNetworkDetailRelatedLayer>(null)
  const [onlyInView, setOnlyInView] = useState(true)
  const bboxRef = useRef<[number, number, number, number] | null>(null)
  /** 현황 통계용 화면 범위 — onlyInView 일 때만 */
  const [statsBbox, setStatsBbox] = useState<[number, number, number, number] | null>(null)
  const listAbortRef = useRef<AbortController | null>(null)
  const moveFetchTimerRef = useRef<number | null>(null)
  const onlyInViewRef = useRef(onlyInView)
  onlyInViewRef.current = onlyInView
  const availableLayerKeysRef = useRef(availableLayerKeys)
  availableLayerKeysRef.current = availableLayerKeys
  /** 출처별 가용 레이어·물리테이블 — 패널 생애 동안 출처당 1회만 조회 */
  const layerAvailCacheRef = useRef(
    new Map<string, { keys: string[]; physical: Record<string, string> }>()
  )
  /** 선택 출처 시그니처 — 변경 시 ON 집합 재계산 */
  const appliedMapSourcesSigRef = useRef('')
  /** 직전 출처의 가용 키(A) — B 전환 시 (ON∩B)∪(B\A) 계산용 */
  const prevAvailableLayerKeysRef = useRef<Set<string> | null>(null)
  /** 같은 화면 범위·같은 검색 조건으로 목록을 두 번 돌리지 않음 */
  const listRequestKeyRef = useRef('')
  const extentKeyRef = useRef('')
  /** 행정경계·급수블록 + 구역설정 다각형 — 목록·지도 CQL 공통 */
  const effectiveAreaWkts5181 = useMemo(() => {
    const list = [...areaWkts5181]
    const zone = String(zoneWkt5181 ?? '').trim()
    if (zone) list.push(zone)
    return list
  }, [areaWkts5181, zoneWkt5181])
  /** 시설목록 기본 접힘 — 열릴 때만 목록 조회 (레이어 표시 부하 완화) */
  const [resultOpen, setResultOpen] = useState(false)
  const listPanelOpen = resultOpen
  const listPanelOpenRef = useRef(listPanelOpen)
  listPanelOpenRef.current = listPanelOpen
  /** 시설목록 레이어 박스 접힘 (key = box.key) */
  const [collapsedBoxKeys, setCollapsedBoxKeys] = useState<Set<string>>(() => new Set())
  const [excelExporting, setExcelExporting] = useState(false)
  const [shpExporting, setShpExporting] = useState(false)
  const [shpPledgeOpen, setShpPledgeOpen] = useState(false)
  const [shpPledgeBody, setShpPledgeBody] = useState<Record<string, unknown> | null>(
    null
  )
  const [shpPledgeKor, setShpPledgeKor] = useState('관망조회')
  /** 제공 매체 — 다건이면 «공간정보 SHP…», 단건이면 모달 기본(레이어명 SHP) */
  const [shpPledgeMediaLabel, setShpPledgeMediaLabel] = useState<string | undefined>(
    undefined
  )
  const [boxData, setBoxData] = useState<Record<string, LayerBoxData>>({})
  /** 시설목록이 열릴 때 scheduleListFetch가 true로 올림 */
  const [listLoading, setListLoading] = useState(false)
  const [listError, setListError] = useState('')
  /** define 목록 헤더 캐시 로드 후 재렌더 */
  const [defineListTick, setDefineListTick] = useState(0)

  const total = listWidth + (resultOpen ? resultWidth : 0)
  const enabledKeys = useMemo(() => [...extraOn], [extraOn])
  const enabledKeySet = useMemo(() => new Set(enabledKeys), [enabledKeys])

  /** 하수행정 목업 모드일 때만 — 켠 레이어를 목업 벡터에 반영 (실제 WMS 사용 시 생략) */
  useEffect(() => {
    if (domain !== 'swl' || !SWL_ADMIN_MOCK_ENABLED) return
    setSwlMockNetworkVisibleKeys(enabledKeys)
  }, [domain, enabledKeys])
  useEffect(() => {
    if (domain !== 'swl' || !SWL_ADMIN_MOCK_ENABLED) return
    return () => setSwlMockNetworkVisibleKeys(null)
  }, [domain])
  const sectionVisibleLayerNames = useMemo(
    () => [...(mapContext?.visibleLayerNames ?? [])],
    [mapContext?.visibleLayerNames]
  )
  const sectionSourceIds = useMemo(() => [...mapSources], [mapSources])
  const section = useWtlNetworkSection(enabledKeys, {
    sourceIds: sectionSourceIds,
    visibleLayerNames: sectionVisibleLayerNames,
  })
  /** 단면도 최소화 — 상세 도킹 뒤에 이어서 배치 */
  const [sectionMinimized, setSectionMinimized] = useState(false)
  useEffect(() => {
    if (!section.panelOpen) setSectionMinimized(false)
  }, [section.panelOpen])

  /** 부모 setter 참조만 ref — deps에 넣으면 리렌더 루프. 페인트 전 통지해 주소검색 지연 밀림 방지 */
  const onTotalWidthChangeRef = useRef(onTotalWidthChange)
  onTotalWidthChangeRef.current = onTotalWidthChange

  const notifyTotalWidth = useCallback((open: boolean, lw = listWidth, rw = resultWidth) => {
    onTotalWidthChangeRef.current(lw + (open ? rw : 0))
  }, [listWidth, resultWidth])

  /**
   * 폭 통지·해제를 둘 다 layout에서 처리.
   * useEffect cleanup(0)은 형제 메뉴(공사대장 등)가 layout으로 폭을 잡은 뒤에 돌아
   * 주소검색·축척 left가 0에 고정된다 (관망↔공사대장, next start에서 특히).
   */
  useLayoutEffect(() => {
    onTotalWidthChangeRef.current(total)
    return () => onTotalWidthChangeRef.current(0)
  }, [total])

  /**
   * 관망 전용 WMS는 쓰지 않고 지하시설물 WMS만 표시한다.
   * (예전 suppress는 관망 WMS 대체용인데, 관망 WMS가 꺼진 뒤에도 suppress가 남아 레이어가 안 보였음)
   */
  useEffect(() => {
    const setSuppress = mapContext?.setNetworkMapSuppressUfTableNames
    if (!setSuppress) return
    setSuppress(null)
    return () => setSuppress(null)
  }, [mapContext?.setNetworkMapSuppressUfTableNames])

  useEffect(() => {
    return () => {
      mapContext?.setSpatialFilterWkt?.(null)
    }
  }, [mapContext?.setSpatialFilterWkt])

  /** 상세·단면도 플로팅 일괄 닫기 (패널 X · 다른 메뉴 전환 직전) */
  const dismissDetailUi = useCallback(() => {
    setCommonDetail(null)
    setCommonDetailMinimized(false)
    setKeptModals([])
    setSelected(null)
    setSectionMinimized(false)
    section.closePanel()
  }, [section.closePanel])

  /** 기본 상세만 닫기 — 고정창(kept) 유지 */
  const dismissPrimaryDetail = useCallback(() => {
    setCommonDetail(null)
    setCommonDetailMinimized(false)
    setSelected(null)
  }, [])

  /** 지도 우클릭 시 관망조회 레이어 선택·기본 상세 닫기(고정창 유지) */
  useEffect(() => {
    const onMapRightClick = () => {
      dismissPrimaryDetail()
    }
    window.addEventListener(MAP_RIGHT_CLICK_EVENT, onMapRightClick)
    return () => {
      window.removeEventListener(MAP_RIGHT_CLICK_EVENT, onMapRightClick)
    }
  }, [dismissPrimaryDetail])

  // 단면도 그리기 시작 시 지도 기본 모달은 닫지 않고 최소화한다.
  // 구역 등 다른 지도 그리기 시작 시 레이어선택·기본 상세 닫기(고정창 유지)
  useEffect(() => {
    const sectionDrawingActive = section.drawing || section.modePickerOpen
    if (sectionDrawingActive) {
      if (commonDetailRef.current) setCommonDetailMinimized(true)
      return
    }
    const drawingActive =
      zoneDrawing ||
      Boolean(mapContext?.spatialDrawRequest) ||
      Boolean(mapContext?.mapDrawInputSuspended) ||
      Boolean(mapContext?.layerRowGeomEdit) ||
      Boolean(mapContext?.measurementActive)
    if (!drawingActive) return
    dismissPrimaryDetail()
  }, [
    section.drawing,
    section.modePickerOpen,
    zoneDrawing,
    mapContext?.spatialDrawRequest,
    mapContext?.mapDrawInputSuspended,
    mapContext?.layerRowGeomEdit,
    mapContext?.measurementActive,
    dismissPrimaryDetail,
  ])

  /** origin = 기본 모달 좌상단 — 같은 자리에서 고정창으로 전환 후 기본 모달 닫음 */
  const detachKeepDetail = useCallback(
    (
      origin?: { top: number; left: number } | null,
      /** 레이어 선택 목록 행 핀 — 목록 단계에서는 item이 null */
      hitKey?: string | null
    ) => {
      const cur = commonDetailRef.current
      if (!cur) return
      const wantKey = hitKey != null ? String(hitKey).trim() : ''
      const fromList =
        wantKey && cur.hitRows.length > 0
          ? cur.hitRows.find((r) => String(r.id) === wantKey) ?? null
          : null
      const curItem = fromList ?? cur.item
      if (!curItem) return
      const hit = networkRowToLayerClickHit(curItem)
      const facilityKey = String(curItem.id)
      const base = origin ?? cur.anchor ?? null
      const sameAnchor = base
        ? { left: base.left, top: base.top }
        : { left: 80, top: 72 }
      setKeptModals((prev) => {
        // 같은 시설 고정창이 있으면 앞으로 — 목록 전체 hit를 넣으면 형제 핀이 덮어쓰기 됨
        const existing = prev.find((m) => m.selectedKey === facilityKey)
        if (existing) {
          return prev.map((m) =>
            m.key === existing.key
              ? {
                  ...m,
                  selectedKey: facilityKey,
                  focusToken: m.focusToken + 1,
                }
              : m
          )
        }
        const stackIndex =
          prev.reduce((max, m) => Math.max(max, m.stackIndex), -1) + 1
        return [
          ...prev,
          {
            key: nextNetworkKeepModalKey(),
            hits: [{ ...hit, data: { ...hit.data } }],
            selectedKey: facilityKey,
            anchor: sameAnchor,
            stackIndex,
            focusToken: 0,
            minimized: false,
          },
        ]
      })
      dismissPrimaryDetail()
    },
    [dismissPrimaryDetail]
  )

  const closeKeepDetail = useCallback((modalKey: string) => {
    setKeptModals((prev) => prev.filter((m) => m.key !== modalKey))
  }, [])

  const setKeepDetailMinimized = useCallback(
    (modalKey: string, next: boolean) => {
      setKeptModals((prev) =>
        prev.map((m) =>
          m.key === modalKey ? { ...m, minimized: next } : m
        )
      )
    },
    []
  )

  const selectKeepDetailHit = useCallback(
    (modalKey: string, hitKey: string) => {
      setKeptModals((prev) =>
        prev.map((m) =>
          m.key === modalKey
            ? {
                ...m,
                selectedKey: hitKey,
                focusToken: m.focusToken + 1,
              }
            : m
        )
      )
    },
    []
  )

  const backKeepDetailToList = useCallback((modalKey: string) => {
    setKeptModals((prev) =>
      prev.map((m) =>
        m.key === modalKey
          ? {
              ...m,
              selectedKey: null,
              focusToken: m.focusToken + 1,
            }
          : m
      )
    )
  }, [])

  /**
   * 통계·목록 등 진행 중 fetch — 메뉴 전환 시 동기 abort로 브라우저 커넥션을
   * 풀어 사이드바 이동이 조회 완료까지 막히지 않게 한다.
   *
   * 메뉴 이탈 abort 때는 신호만 끊고(armed=false), 새 live 컨트롤러는 만들지 않는다.
   * abort 직후 바로 교체하면 자식 effect 가 산 신호로 조회를 다시 시작해
   * 메뉴 이동이 또 막힌다. 새 컨트롤러는 마운트·재무장 때만 만든다.
   */
  const sessionAbortRef = useRef(new AbortController())
  const [sessionSignal, setSessionSignal] = useState(
    () => sessionAbortRef.current.signal
  )
  const cancelListFetchRef = useRef<() => void>(() => {})
  const [queriesArmed, setQueriesArmed] = useState(true)
  const queriesArmedRef = useRef(true)
  queriesArmedRef.current = queriesArmed
  const filterMetaFetchedRef = useRef(false)

  /** 진행 중 요청만 끊음. live 신호로 교체하지 않음 */
  const abortSessionQueries = useCallback(() => {
    cancelListFetchRef.current()
    if (!sessionAbortRef.current.signal.aborted) {
      sessionAbortRef.current.abort()
    }
    setQueriesArmed(false)
  }, [])

  const handleClose = useCallback(() => {
    dismissDetailUi()
    abortSessionQueries()
    onClose()
  }, [dismissDetailUi, abortSessionQueries, onClose])

  /** 사이드바 메뉴 전환 등 — opened 바뀌기 전에 최소화 상세·단면 플로팅 제거 + 조회 중단 */
  useEffect(() => {
    const onCloseFloating = () => {
      dismissDetailUi()
      abortSessionQueries()
    }
    window.addEventListener(MAP_FLOATING_DETAIL_CLOSE_EVENT, onCloseFloating)
    return () => {
      window.removeEventListener(MAP_FLOATING_DETAIL_CLOSE_EVENT, onCloseFloating)
    }
  }, [dismissDetailUi, abortSessionQueries])

  /**
   * 마운트(·Strict Mode 재실행) 시 죽은 신호면 교체 후 조회 재무장.
   * cleanup 은 abort 만 — 여기서 live 교체하면 이탈 직후 재조회가 뜬다.
   */
  useEffect(() => {
    if (sessionAbortRef.current.signal.aborted) {
      const next = new AbortController()
      sessionAbortRef.current = next
      setSessionSignal(next.signal)
    }
    filterMetaFetchedRef.current = false
    setQueriesArmed(true)
    return () => {
      cancelListFetchRef.current()
      if (!sessionAbortRef.current.signal.aborted) {
        sessionAbortRef.current.abort()
      }
      setQueriesArmed(false)
    }
  }, [])

  /**
   * 필터 메타(연도·구경 MIN/MAX) — 가용키·레이어 WMS 반영 뒤로 미룸.
   * 오픈 직후 DB 전수 집계가 가용키·GetMap과 경쟁하지 않게.
   */
  const [heavyQueryReady, setHeavyQueryReady] = useState(false)
  useEffect(() => {
    if (availableLayerKeys == null) {
      setHeavyQueryReady(false)
      return
    }
    const t = window.setTimeout(() => setHeavyQueryReady(true), 500)
    return () => window.clearTimeout(t)
  }, [availableLayerKeys])

  /**
   * 통계는 화면 범위(bbox)가 있을 때만 조회한다.
   * bbox 없이 나간 요청은 서버가 빈 값만 돌려주고, bbox가 정해지면 취소 후 다시 나가기 때문.
   * 대기 중에는 통계 패널이 «현황 집계 중…»을 보여 준다. bbox가 끝내 안 오면 3초 뒤 조회를 허용한다.
   */
  const [statsBboxWaitExpired, setStatsBboxWaitExpired] = useState(false)
  useEffect(() => {
    if (!heavyQueryReady || !onlyInView || statsBbox != null) {
      setStatsBboxWaitExpired(false)
      return
    }
    const t = window.setTimeout(() => setStatsBboxWaitExpired(true), 3000)
    return () => window.clearTimeout(t)
  }, [heavyQueryReady, onlyInView, statsBbox])
  const statsQueryReady =
    heavyQueryReady &&
    queriesArmed &&
    (!onlyInView || statsBbox != null || statsBboxWaitExpired)
  /**
   * 상세 CODE 한글화용 정의 미리 받기 — 지도 이미지·통계 조회와 같은 연결을 쓰므로
   * 통계 첫 조회가 끝나고 지도 렌더가 끝난 뒤(최대 1.5초 대기)에 시작한다.
   */
  const [prefetchTables, setPrefetchTables] = useState<string[] | null>(null)
  const [statsFirstLoaded, setStatsFirstLoaded] = useState(false)
  const handleStatsInitialLoaded = useCallback(() => setStatsFirstLoaded(true), [])
  useEffect(() => {
    if (!queriesArmed || !statsFirstLoaded || !prefetchTables?.length) return
    const map = mapContext?.mapInstanceRef?.current ?? null
    let started = false
    let timer = 0
    const start = () => {
      if (started) return
      started = true
      window.clearTimeout(timer)
      map?.un('rendercomplete', start)
      prefetchWtlDefineDisplayBundles(prefetchTables)
    }
    timer = window.setTimeout(start, 1500)
    map?.on('rendercomplete', start)
    return () => {
      started = true
      window.clearTimeout(timer)
      map?.un('rendercomplete', start)
    }
  }, [queriesArmed, statsFirstLoaded, prefetchTables, mapContext?.mapInstanceRef])
  useEffect(() => {
    if (!queriesArmed || !heavyQueryReady || filterMetaFetchedRef.current) return
    const ac = new AbortController()
    const onSessionAbort = () => ac.abort()
    if (sessionSignal.aborted) {
      ac.abort()
    } else {
      sessionSignal.addEventListener('abort', onSessionAbort)
    }
    ;(async () => {
      try {
        const res = await call(
          '',
          'POST',
          {
            service: 'wtlNetworkService',
            action: 'getWtlNetworkFilterMeta',
            params: {
              layerKeys:
                domain === 'swl'
                  ? SWL_FILTER_META_KEYS
                  : [
                      'wtl_pipe_lm_saa004',
                      'wtl_pipe_lm_saa003',
                      'wtl_sply_ls',
                      'wtl_pipe_lm_etc',
                      'wtl_valv_ps',
                    ],
            },
          },
          { signal: ac.signal }
        )
        const data = (res?.data ?? res) as WtlNetworkFilterMeta | undefined
        if (ac.signal.aborted || !data) return
        /** 성공 후에만 잠금 — abort·Strict Mode 재실행 시 재조회 가능 */
        filterMetaFetchedRef.current = true
        setMeta({
          ...DEFAULT_META,
          ...data,
          materialLabelToCodes: data.materialLabelToCodes ?? {},
          materialTopCodes: data.materialTopCodes ?? [],
          materials: Array.isArray(data.materials) ? data.materials : [],
        })
        setYearFrom(data.yearMin)
        setYearTo(data.yearMax)
        setDiameterFrom(data.diameterMin)
        setDiameterTo(data.diameterMax)
      } catch {
        /* keep defaults */
      }
    })()
    return () => {
      sessionSignal.removeEventListener('abort', onSessionAbort)
      ac.abort()
    }
  }, [heavyQueryReady, queriesArmed, sessionSignal])

  useEffect(() => {
    if (!queriesArmed) return
    const ac = new AbortController()
    const onSessionAbort = () => ac.abort()
    if (sessionSignal.aborted) {
      ac.abort()
    } else {
      sessionSignal.addEventListener('abort', onSessionAbort)
    }
    ;(async () => {
      try {
        const res = await call(
          '',
          'POST',
          {
            service: 'wtlNetworkService',
            action: 'listWtlNetMapSources',
            params: {},
          },
          { signal: ac.signal }
        )
        const data = (res?.data ?? res) as { sources?: WtlNetMapSourcePayload[] } | undefined
        if (ac.signal.aborted) return
        const payloads = (data?.sources ?? [])
          .map((s) => ({
            id: String(s.id ?? '').trim(),
            label: String(s.label ?? s.id ?? '').trim(),
            tables: Array.isArray(s.tables) ? s.tables.map(String) : [],
          }))
          .filter((s) => s.id)
        setWtlNetMapSources(payloads)
        const ids = getWtlNetMapSources().map((src) => src.id)
        setAvailableSourceIds(ids)
        setMapSources(() => {
          const pick = pickDefaultWtlNetMapSourceId(ids)
          return pick ? new Set([pick]) : new Set()
        })
        /** 상세 CODE 한글화 — 패널 마운트 시 테이블별 한 번만 미리 로드 */
        const tables = new Set<string>()
        for (const p of payloads) {
          for (const t of p.tables) tables.add(t)
        }
        for (const g of DISPLAY_GROUPS) {
          for (const item of g.items) {
            const def = getWtlNetLayerDef(item.define_table_name)
            if (def?.table) tables.add(def.table)
            if (def?.defineTable) tables.add(def.defineTable)
            tables.add(item.define_table_name)
          }
        }
        // 지도 이미지·통계가 끝난 뒤 받도록 대상만 보관한다(아래 effect에서 시작)
        setPrefetchTables([...tables])
      } catch {
        if (!ac.signal.aborted) {
          setWtlNetMapSources([])
          setAvailableSourceIds([])
          setMapSources(new Set())
          setAvailableLayerKeys(new Set())
        }
      }
    })()
    return () => {
      sessionSignal.removeEventListener('abort', onSessionAbort)
      ac.abort()
    }
  }, [queriesArmed, sessionSignal])

  /** 선택 출처 기준 — DB에 없는 탭 레이어는 비활성. 출처당 1회 조회 후 캐시 */
  useEffect(() => {
    /** 전체 UI: 탭 목록용으로 가용 출처 전체 키 로드 (출처 라디오와 무관) */
    const sourceIds = availableSourceIds.filter((id) => mapSources.has(id))
    if (availableSourceIds.length === 0) {
      setAvailableLayerKeys(new Set())
      setPhysicalBySource({})
      setWtlNetPhysicalBySource({})
      return
    }
    if (sourceIds.length === 0) return

    const sourceSig = `src:${[...sourceIds].sort().join('\0')}`
    const sourceChanged = sourceSig !== appliedMapSourcesSigRef.current

    /**
     * 출처 A→B 전환 ON =
     * (A에서 켜짐 ∩ B 가용) ∪ (B에만 있는 키) + 보호구역 유지
     * 동일 출처 재조회: 비가용만 제거
     * 전체 UI: 지하시설물이 ON 소스 — 출처 전환형 자동 ON 안 함
     */
    const applyExtraOnForKeys = (next: Set<string>) => {
      if (sourceChanged) {
        const availA = prevAvailableLayerKeysRef.current
        appliedMapSourcesSigRef.current = sourceSig
        setExtraOn((prev) => {
          const on = new Set<string>()
          for (const k of prev) {
            if (getLayerShowMode(k) === 'thematic') on.add(k)
          }
          for (const k of next) {
            if (getLayerShowMode(k) === 'thematic') {
              on.add(k)
              continue
            }
            const wasOn = prev.has(k)
            // 출처 A→B 전환 시에만 «B에만 있는 키» 자동 ON.
            // 첫 로드(availA null)에만InB=true면 전 레이어가 켜져 WMS가 폭주함.
            const onlyInB = availA != null && !availA.has(k)
            if (wasOn || onlyInB) on.add(k)
          }
          return on
        })
        prevAvailableLayerKeysRef.current = new Set(next)
        return
      }
      prevAvailableLayerKeysRef.current = new Set(next)
      setExtraOn((prev) => {
        // 보호구역은 주제도 경로 — DB 가용키와 무관하게 유지
        const pruned = new Set(
          [...prev].filter((k) => {
            if (getLayerShowMode(k) === 'thematic') return true
            return next.has(k)
          })
        )
        if (pruned.size === prev.size) {
          let same = true
          for (const k of prev) {
            if (!pruned.has(k)) {
              same = false
              break
            }
          }
          if (same) return prev
        }
        // 지하 가용키가 비어도 보호구역은 남을 수 있음
        if (pruned.size > 0) return pruned
        return next
      })
    }

    /** 서버·캐시 키가 그룹에 없어도 남는 경우 대비 — 현재 출처에 매핑되는 키만 유지 */
    const filterKeysInSources = (keys: Iterable<string>, ids: string[]) => {
      const next = new Set<string>()
      for (const raw of keys) {
        const k = String(raw ?? '').trim()
        if (!k) continue
        if (getLayerShowMode(k) === 'thematic' || isWtlNetZoneLayerKey(k)) {
          next.add(k)
          continue
        }
        if (ids.some((sid) => resolveUndergroundTableNames(k, sid).length > 0)) {
          next.add(k)
        }
      }
      return next
    }

    const applyFromCache = (ids: string[]) => {
      const keys = new Set<string>()
      const phys: Record<string, Record<string, string>> = {}
      for (const id of ids) {
        const hit = layerAvailCacheRef.current.get(id)
        if (!hit) return false
        for (const k of hit.keys) keys.add(k)
        if (Object.keys(hit.physical).length > 0) phys[id] = hit.physical
      }
      const filtered = filterKeysInSources(keys, ids)
      setAvailableLayerKeys(filtered)
      setPhysicalBySource(phys)
      setWtlNetPhysicalBySource(phys)
      applyExtraOnForKeys(filtered)
      return true
    }

    if (applyFromCache(sourceIds)) return

    if (!queriesArmed) return

    const ac = new AbortController()
    const onSessionAbort = () => ac.abort()
    if (sessionSignal.aborted) {
      ac.abort()
    } else {
      sessionSignal.addEventListener('abort', onSessionAbort)
    }
    /** 첫 로드만 null(스켈레톤). 재조회는 이전 키 유지해 동기화·WMS가 다시 막히지 않음 */
    if (availableLayerKeysRef.current == null) {
      setAvailableLayerKeys(null)
    }
    const layerKeys = allKeysOfAllDisplayGroups()
    void call(
      '',
      'POST',
      {
        service: 'wtlNetworkService',
        action: 'listWtlNetworkAvailableLayerKeys',
        params: { mapSources: sourceIds, layerKeys },
      },
      { signal: ac.signal }
    )
      .then((res) => {
        if (ac.signal.aborted) return
        const data = res?.data ?? res
        const keys = Array.isArray(data?.availableKeys)
          ? data.availableKeys.map((k: unknown) => String(k).trim()).filter(Boolean)
          : []
        const next = filterKeysInSources(keys, sourceIds)
        const physRaw =
          data?.physicalBySource && typeof data.physicalBySource === 'object'
            ? (data.physicalBySource as Record<string, Record<string, string>>)
            : {}
        for (const id of sourceIds) {
          layerAvailCacheRef.current.set(id, {
            keys: [...next],
            physical: physRaw[id] ?? {},
          })
        }
        setPhysicalBySource(physRaw)
        setWtlNetPhysicalBySource(physRaw)
        setAvailableLayerKeys(next)
        applyExtraOnForKeys(next)
      })
      .catch(() => {
        if (!ac.signal.aborted) {
          setAvailableLayerKeys(new Set())
          setPhysicalBySource({})
          setWtlNetPhysicalBySource({})
        }
      })
    return () => {
      sessionSignal.removeEventListener('abort', onSessionAbort)
      ac.abort()
    }
  }, [availableSourceIds, mapSources, queriesArmed, sessionSignal])

  /** 선택 키×출처별 목록/내보내기 슬롯 */
  const buildSlotsForKeys = useCallback(
    (
      selected: Iterable<string>,
      opts?: {
        sourceIds?: string[]
        /** 출처별 visible에 실제로 켜진 경우만 슬롯 (전체 UI) */
        visibleBySource?: Set<string> | null
      }
    ): LayerBoxSlot[] => {
      const on = new Set(
        [...selected].map((k) => String(k).trim().toLowerCase()).filter(Boolean)
      )
      const order = DISPLAY_GROUPS.flatMap((g) => g.items)
      const slots: LayerBoxSlot[] = []
      const sourceIds =
        opts?.sourceIds ??
        availableSourceIds.filter((id) => mapSources.has(id))
      const visible = opts?.visibleBySource
      const primarySource = sourceIds[0] ?? ''
      for (const item of order) {
        if (!on.has(item.define_table_name.toLowerCase())) continue
        const key = item.define_table_name
        const mode = getLayerShowMode(key)
        if (mode === 'thematic') continue
        if (!getWtlNetLayerDef(key)?.table) continue
        // 급수구역 — 출처와 무관, 슬롯 1개 (지하시설물 동기화)
        if (isWtlNetZoneLayerKey(key)) {
          const sid = primarySource || availableSourceIds[0]
          if (!sid) continue
          const zoneNames = resolveUndergroundTableNames(key, sid)
          if (zoneNames.length === 0) continue
          if (visible && !zoneNames.some((n) => visible.has(n))) continue
          slots.push({
            key: `zone:${key}`,
            layerKey: key,
            label: item.define_table_kor_name,
            geomKind: getWtlNetLayerDef(key)?.geomKind ?? 'area',
            mapSources: [sid],
          })
          continue
        }
        for (const id of sourceIds) {
          const names = resolveUndergroundTableNames(key, id)
          if (names.length === 0) continue
          if (visible && !names.some((n) => visible.has(n))) continue
          slots.push({
            key: `${id}:${key}`,
            layerKey: key,
            label: item.define_table_kor_name,
            geomKind: getWtlNetLayerDef(key)?.geomKind ?? 'point',
            mapSources: [id],
          })
        }
      }
      return slots
    },
    [availableSourceIds, mapSources]
  )

  /** 켜진 출처×레이어별 박스 (같은 카테고리도 테이블 분리) */
  const listSlots = useMemo(() => {
    return buildSlotsForKeys(extraOn)
  }, [buildSlotsForKeys, extraOn])

  const cancelListFetch = useCallback(() => {
    listAbortRef.current?.abort()
    listAbortRef.current = null
    if (moveFetchTimerRef.current != null) {
      window.clearTimeout(moveFetchTimerRef.current)
      moveFetchTimerRef.current = null
    }
  }, [])
  cancelListFetchRef.current = cancelListFetch

  const fetchBoxPage = useCallback(
    async (
      slot: LayerBoxSlot,
      page: number,
      viewBbox?: [number, number, number, number] | null,
      signal?: AbortSignal,
      pageSize = listPageSize,
      scope: WtlNetworkExportScope = 'filtered'
    ) => {
      const all = scope === 'all'
      const year = narrowedRange(yearFrom, yearTo, meta.yearMin, meta.yearMax)
      const diameter = narrowedRange(
        diameterFrom,
        diameterTo,
        meta.diameterMin,
        meta.diameterMax
      )
      const res = await call(
        '',
        'POST',
        {
          service: 'wtlNetworkService',
          action: 'getWtlNetworkList',
          params: {
            layerKeys: [slot.layerKey],
            mapSources: slot.mapSources,
            bbox: all ? null : (viewBbox ?? null),
            keyword: all ? '' : keyword,
            yearFrom: all ? null : year.from,
            yearTo: all ? null : year.to,
            diameterFrom: all ? null : diameter.from,
            diameterTo: all ? null : diameter.to,
            materials: all ? [] : [...materials],
            emdCode: all ? null : emdSelected || null,
            riCode: all ? null : riSelected || null,
            supplyBlock: all ? null : supplyBlock || null,
            areaWkts5181:
              all || effectiveAreaWkts5181.length === 0 ? null : effectiveAreaWkts5181,
            page,
            pageSize,
          },
        },
        { signal }
      )
      const data = res?.data ?? res
      const rows = Array.isArray(data?.rows) ? (data.rows as WtlNetworkRow[]) : []
      const total = Number(data?.total ?? rows.length) || 0
      const resolvedPage = Number(data?.page ?? page) || page
      return { rows, total, page: resolvedPage } satisfies LayerBoxData
    },
    [
      keyword,
      yearFrom,
      yearTo,
      diameterFrom,
      diameterTo,
      meta.yearMin,
      meta.yearMax,
      meta.diameterMin,
      meta.diameterMax,
      materials,
      emdSelected,
      riSelected,
      supplyBlock,
      effectiveAreaWkts5181,
      listPageSize,
    ]
  )

  const buildExportFilterBody = useCallback(
    (
      scope: WtlNetworkExportScope,
      exportSlots: LayerBoxSlot[],
      targetSrs?: string,
      extras?: {
        includeDigitalMap?: boolean
        includeBackgroundImage?: boolean
        digitalMapFolders?: string[]
        backgroundAerialIds?: string[]
        digitalMapFormat?: 'original' | 'png'
      }
    ) => {
      const all = scope === 'all'
      const digitalMapFolders = (extras?.digitalMapFolders ?? [])
        .map((n) => String(n ?? '').trim())
        .filter(Boolean)
      /** 배경영상은 「지금 조회한 자료만」에서만 — 전체 범위에서는 무시 */
      const backgroundAerialIds = all
        ? []
        : (extras?.backgroundAerialIds ?? [])
            .map((n) => String(n ?? '').trim())
            .filter(Boolean)
      const digitalMapFormat =
        extras?.digitalMapFormat === 'png' ? 'png' : 'original'
      const wantDigital =
        Boolean(extras?.includeDigitalMap) || digitalMapFolders.length > 0
      const wantAerial =
        Boolean(extras?.includeBackgroundImage) ||
        backgroundAerialIds.length > 0
      const wantExtras = wantDigital || wantAerial
      const year = narrowedRange(yearFrom, yearTo, meta.yearMin, meta.yearMax)
      const diameter = narrowedRange(
        diameterFrom,
        diameterTo,
        meta.diameterMin,
        meta.diameterMax
      )
      const layerKeys = [...new Set(exportSlots.map((s) => s.layerKey))]
      const mapSourceIds = [
        ...new Set(exportSlots.flatMap((s) => s.mapSources).filter(Boolean)),
      ]
      const viewBbox =
        onlyInViewRef.current && bboxRef.current != null
          ? bboxRef.current
          : null
      /**
       * 부가자료 범위
       * - 수치지형도: 전체=원본 / 검색조건=도형·화면(없으면 원본)
       * - 배경영상: 검색조건만. 도형+화면교집합, 도형 없으면 현재 화면(원본 전부 금지)
       */
      const areaWkts =
        effectiveAreaWkts5181.length > 0 ? effectiveAreaWkts5181 : null
      const hasAreaGeom = Boolean(areaWkts?.length)
      const inView = onlyInViewRef.current
      /** 배경영상이 있으면 원본 전부 금지 — 수치지형도만 있을 때만 full 허용 */
      const extrasFullDownload =
        wantExtras &&
        !wantAerial &&
        (all || (!hasAreaGeom && !inView))
      const extrasNeedExtent =
        !all && wantExtras && !extrasFullDownload
      const extrasAreaWkts =
        extrasNeedExtent && hasAreaGeom ? [...(areaWkts as string[])] : null
      /**
       * 화면 bbox — «화면에 보이는 시설만»이거나,
       * 배경영상인데 위치·구역 도형이 없으면 현재 화면 강제
       */
      const aerialForceView = wantAerial && !hasAreaGeom
      const extrasBbox =
        extrasNeedExtent &&
        (aerialForceView || inView) &&
        bboxRef.current != null
          ? bboxRef.current
          : null
      return {
        scope,
        layerKeys,
        mapSources: mapSourceIds,
        bbox: all ? null : viewBbox,
        extrasBbox,
        extrasAreaWkts5181: extrasAreaWkts,
        extrasFullDownload,
        keyword: all ? '' : keyword,
        yearFrom: all ? null : year.from,
        yearTo: all ? null : year.to,
        diameterFrom: all ? null : diameter.from,
        diameterTo: all ? null : diameter.to,
        materials: all ? [] : [...materials],
        emdCode: all ? null : emdSelected || null,
        riCode: all ? null : riSelected || null,
        supplyBlock: all ? null : supplyBlock || null,
        /** 시설·부가자료 공통 도형(행정·급수·구역). 부가는 extrasArea/extrasBbox도 전달 */
        areaWkts5181: all ? null : areaWkts,
        ...(targetSrs ? { targetSrs } : {}),
        includeDigitalMap: wantDigital && digitalMapFolders.length > 0,
        includeBackgroundImage: wantAerial && backgroundAerialIds.length > 0,
        digitalMapFolders: wantDigital ? digitalMapFolders : [],
        backgroundAerialIds: wantAerial ? backgroundAerialIds : [],
        digitalMapFormat:
          wantDigital && digitalMapFolders.length > 0
            ? digitalMapFormat
            : 'original',
      }
    },
    [
      keyword,
      yearFrom,
      yearTo,
      diameterFrom,
      diameterTo,
      meta.yearMin,
      meta.yearMax,
      meta.diameterMin,
      meta.diameterMax,
      materials,
      emdSelected,
      riSelected,
      supplyBlock,
      effectiveAreaWkts5181,
    ]
  )

  const handleExcelExport = useCallback(
    async (scope: WtlNetworkExportScope, layerKeys: string[]) => {
      if (excelExporting) return
      const exportSlots = buildSlotsForKeys(layerKeys)
      if (exportSlots.length === 0) {
        window.alert('내보낼 시설목록이 없습니다.')
        return
      }
      setExcelExporting(true)
      try {
        const bbox =
          scope === 'all' ? null : onlyInViewRef.current ? bboxRef.current : null
        const pageSize = 100
        const sheets: Array<{
          sheetName: string
          rows: WtlNetworkRow[]
          fields: DefineFieldLike[]
          codesByField: Record<string, DefineCodeRow[]>
        }> = []

        for (const slot of exportSlots) {
          const allRows: WtlNetworkRow[] = []
          let page = 1
          let total = Number.POSITIVE_INFINITY
          while (allRows.length < total) {
            const data = await fetchBoxPage(
              slot,
              page,
              bbox,
              undefined,
              pageSize,
              scope
            )
            total = data.total
            if (data.rows.length === 0) break
            allRows.push(...data.rows)
            if (allRows.length >= total) break
            page += 1
          }
          if (allRows.length === 0) continue

          const sample = allRows[0]
          const bundle = await loadWtlDefineDisplayBundle(
            sample?.fieldsTable,
            sample?.fieldsTableFallback
          )
          const sourceLabel = getWtlNetMapSource(slot.mapSources[0] ?? '')?.label ?? ''
          const sheetName = sourceLabel ? `${sourceLabel}_${slot.label}` : slot.label
          sheets.push({
            sheetName,
            rows: allRows,
            fields: bundle.fields,
            codesByField: bundle.codesByField,
          })
        }

        if (sheets.length === 0) {
          window.alert('내보낼 시설목록이 없습니다.')
          return
        }
        exportWtlNetworkMapExcel(sheets, undefined, {
          tableNames: layerKeys,
          tableKorName: '관망조회',
          isMulti: layerKeys.length > 1,
        })
      } catch (e) {
        window.alert(e instanceof Error ? e.message : 'Excel 내려받기에 실패했습니다.')
      } finally {
        setExcelExporting(false)
      }
    },
    [excelExporting, buildSlotsForKeys, fetchBoxPage]
  )

  const handleShpExport = useCallback(
    async (
      scope: WtlNetworkExportScope,
      layerKeys: string[],
      targetSrs?: string,
      extras?: {
        includeDigitalMap?: boolean
        includeBackgroundImage?: boolean
        digitalMapFolders?: string[]
        backgroundAerialIds?: string[]
        digitalMapFormat?: 'original' | 'png'
      }
    ) => {
      if (shpExporting) return
      const exportSlots = buildSlotsForKeys(layerKeys)
      const dmFolders = (extras?.digitalMapFolders ?? []).filter(Boolean)
      /** 배경영상은 「지금 조회한 자료만」에서만 */
      const aerialIds =
        scope === 'all'
          ? []
          : (extras?.backgroundAerialIds ?? []).filter(Boolean)
      const wantDigital =
        dmFolders.length > 0 || Boolean(extras?.includeDigitalMap)
      const wantAerial =
        aerialIds.length > 0 ||
        (scope !== 'all' && Boolean(extras?.includeBackgroundImage))
      const wantExtras = wantDigital || wantAerial
      if (exportSlots.length === 0 && !wantExtras) {
        window.alert('내보낼 시설목록이 없습니다.')
        return
      }
      if (wantExtras && scope !== 'all') {
        const locSelected =
          Boolean(emdSelected.trim()) ||
          Boolean(riSelected.trim()) ||
          Boolean(supplyBlock.trim())
        if (areaWktsLoading) {
          window.alert(
            '선택한 위치 경계를 불러오는 중입니다. 잠시 후 다시 시도하세요.'
          )
          return
        }
        if (locSelected && areaWkts5181.length === 0) {
          window.alert(
            domain === 'swl'
              ? '선택한 위치 경계를 찾지 못했습니다. 읍면동·리·처리분구를 다시 선택하세요.'
              : '선택한 위치 경계를 찾지 못했습니다. 읍면동·리·급수블록을 다시 선택하세요.'
          )
          return
        }
        const hasAreaGeom = effectiveAreaWkts5181.length > 0
        const inView = onlyInViewRef.current
        /** 배경영상은 도형 없으면 화면 필수. 수치지형도는 «화면만» 켠 경우만 */
        const needViewBbox =
          (!hasAreaGeom && wantAerial) ||
          (!hasAreaGeom && inView && wantExtras)
        if (needViewBbox && bboxRef.current == null) {
          window.alert(
            wantAerial && !hasAreaGeom
              ? '배경영상은 현재 화면 범위가 필요합니다. 지도를 표시한 뒤 다시 시도하세요.'
              : '화면에 보이는 시설만 켠 상태에서는 수치지형도·배경영상에 현재 화면 범위가 필요합니다.'
          )
          return
        }
      }
      const body = buildExportFilterBody(scope, exportSlots, targetSrs, extras) as Record<
        string,
        unknown
      >
      const kor =
        exportSlots.length === 0
          ? '관망조회'
          : exportSlots.length === 1
            ? String(exportSlots[0]?.label ?? exportSlots[0]?.key ?? '관망조회')
            : exportSlots
                .map((s) => String(s.label ?? s.layerKey ?? '').trim())
                .filter(Boolean)
                .join(', ') || '관망조회'
      setShpPledgeKor(kor)
      setShpPledgeMediaLabel(
        exportSlots.length === 1 ? undefined : '공간정보 SHP 파일 다운로드'
      )
      setShpPledgeBody(body)
      setShpPledgeOpen(true)
    },
    [
      shpExporting,
      buildSlotsForKeys,
      buildExportFilterBody,
      effectiveAreaWkts5181,
      areaWkts5181,
      areaWktsLoading,
      emdSelected,
      riSelected,
      supplyBlock,
    ]
  )

  const fetchList = useCallback(
    async (
      viewBbox?: [number, number, number, number] | null
    ): Promise<'done' | 'skip' | 'aborted'> => {
      if (!queriesArmedRef.current) return 'aborted'
      if (onlyInViewRef.current && (!viewBbox || viewBbox.length !== 4)) return 'skip'
      const year = narrowedRange(yearFrom, yearTo, meta.yearMin, meta.yearMax)
      const diameter = narrowedRange(
        diameterFrom,
        diameterTo,
        meta.diameterMin,
        meta.diameterMax
      )
      const requestKey = [
        onlyInViewRef.current ? bboxKey(viewBbox) : 'all',
        keyword,
        year.from ?? '',
        year.to ?? '',
        diameter.from ?? '',
        diameter.to ?? '',
        [...materials].sort().join(','),
        emdSelected,
        riSelected,
        supplyBlock,
        effectiveAreaWkts5181.join('|'),
        listSlots.map((slot) => slot.key).join('|'),
        String(listPageSize),
      ].join('\u0001')
      if (listRequestKeyRef.current === requestKey) return 'skip'
      listRequestKeyRef.current = requestKey
      if (listSlots.length === 0) {
        cancelListFetch()
        setBoxData({})
        setListLoading(false)
        return 'done'
      }
      cancelListFetch()
      const ac = new AbortController()
      listAbortRef.current = ac
      setListLoading(true)
      setListError('')
      // 슬롯 N회 → 1회 배치. 조회 중 기존 rows 유지, 완료 시 일괄 교체
      try {
        const res = await call(
          '',
          'POST',
          {
            service: 'wtlNetworkService',
            action: 'getWtlNetworkListBatch',
            params: {
              slots: listSlots.map((slot) => ({
                key: slot.key,
                layerKey: slot.layerKey,
                mapSources: slot.mapSources,
              })),
              bbox: viewBbox ?? null,
              keyword,
              yearFrom: year.from,
              yearTo: year.to,
              diameterFrom: diameter.from,
              diameterTo: diameter.to,
              materials: [...materials],
              emdCode: emdSelected || null,
              riCode: riSelected || null,
              supplyBlock: supplyBlock || null,
              areaWkts5181:
                effectiveAreaWkts5181.length === 0 ? null : effectiveAreaWkts5181,
              page: 1,
              pageSize: listPageSize,
            },
          },
          { signal: ac.signal }
        )
        if (ac.signal.aborted || listAbortRef.current !== ac) {
          if (listRequestKeyRef.current === requestKey) listRequestKeyRef.current = ''
          return 'aborted'
        }
        const data = res?.data ?? res
        const rawBoxes =
          data?.boxes && typeof data.boxes === 'object'
            ? (data.boxes as Record<string, LayerBoxData>)
            : {}
        const nextBoxData: Record<string, LayerBoxData> = {}
        for (const slot of listSlots) {
          const box = rawBoxes[slot.key]
          if (!box) continue
          const rows = Array.isArray(box.rows) ? (box.rows as WtlNetworkRow[]) : []
          const total = Number(box.total ?? rows.length) || 0
          if (total <= 0 && rows.length === 0) continue
          nextBoxData[slot.key] = {
            rows,
            total,
            page: Number(box.page ?? 1) || 1,
          }
        }
        setBoxData(nextBoxData)
        setListLoading(false)
        return 'done'
      } catch (e) {
        if (ac.signal.aborted || listAbortRef.current !== ac) {
          if (listRequestKeyRef.current === requestKey) listRequestKeyRef.current = ''
          return 'aborted'
        }
        if (e instanceof DOMException && e.name === 'AbortError') {
          if (listRequestKeyRef.current === requestKey) listRequestKeyRef.current = ''
          return 'aborted'
        }
        setListError(e instanceof Error ? e.message : '목록 조회 실패')
        setListLoading(false)
        return 'done'
      }
    },
    [
      listSlots,
      cancelListFetch,
      keyword,
      yearFrom,
      yearTo,
      diameterFrom,
      diameterTo,
      meta.yearMin,
      meta.yearMax,
      meta.diameterMin,
      meta.diameterMax,
      materials,
      emdSelected,
      riSelected,
      supplyBlock,
      effectiveAreaWkts5181,
      listPageSize,
    ]
  )

  /** fetchList 최신본 — schedule 콜백 identity 고정(마운트 시 effect 중복 방지) */
  const fetchListRef = useRef(fetchList)
  fetchListRef.current = fetchList

  const scheduleListFetch = useCallback(() => {
    if (moveFetchTimerRef.current != null) {
      window.clearTimeout(moveFetchTimerRef.current)
    }
    if (!queriesArmedRef.current) {
      setListLoading(false)
      return
    }
    const listOpen = listPanelOpenRef.current
    // 시설목록이 꺼져 있으면 목록 조회·로딩 표시 없음 (통계 bbox만 갱신)
    if (listOpen) {
      // 디바운스·bbox 대기 구간에도 «조회된 항목이 없습니다» 대신 로딩 표시
      setListLoading(true)
    }
    moveFetchTimerRef.current = window.setTimeout(() => {
      moveFetchTimerRef.current = null
      if (!queriesArmedRef.current) {
        setListLoading(false)
        return
      }
      // 헤더가 availableLayerKeys==null 로 «조회 중»을 이미 표시하므로
      // listLoading만 켠 채 return 하면 이후 고착된다. (onExtentChange 조기 호출 등)
      if (availableLayerKeysRef.current == null) {
        setListLoading(false)
        return
      }
      const inView = onlyInViewRef.current
      const bbox = bboxRef.current
      // 화면 내: 지도 범위 확정 전엔 조회하지 않음 (extent 도착 시 다시 예약).
      // 빈목록 플래시 방지를 위해 로딩은 유지 — onExtentChange가 이어서 schedule.
      if (inView && !bbox) return
      // 시설목록·통계를 직렬로 두지 않음 — bbox 확정 즉시 통계도 함께 시작
      if (inView && bbox) setStatsBbox(bbox)
      if (!listPanelOpenRef.current) {
        setListLoading(false)
        return
      }
      void (async () => {
        const result = await fetchListRef.current(inView ? bbox : null)
        if (result === 'skip') {
          setListLoading(false)
          return
        }
        // aborted: 후속 fetch/예약이 없으면 고착 방지. 새 fetch면 ref/timer가 있어 유지.
        if (
          result === 'aborted' &&
          listAbortRef.current == null &&
          moveFetchTimerRef.current == null
        ) {
          setListLoading(false)
        }
      })()
    }, 450)
  }, [])

  const goBoxPage = useCallback(
    async (slot: LayerBoxSlot, page: number) => {
      const cur = boxData[slot.key]
      const totalPages = Math.max(1, Math.ceil((cur?.total ?? 0) / listPageSize))
      const nextPage = Math.min(Math.max(1, page), totalPages)
      if (cur && cur.page === nextPage && cur.rows.length > 0) return
      cancelListFetch()
      const ac = new AbortController()
      listAbortRef.current = ac
      setListLoading(true)
      setListError('')
      try {
        const bbox = onlyInViewRef.current ? bboxRef.current : null
        const data = await fetchBoxPage(slot, nextPage, bbox, ac.signal, listPageSize)
        if (ac.signal.aborted) return
        setBoxData((prev) => ({ ...prev, [slot.key]: data }))
      } catch (e) {
        if (ac.signal.aborted || (e instanceof DOMException && e.name === 'AbortError')) return
        setListError(e instanceof Error ? e.message : '목록 조회 실패')
      } finally {
        if (!ac.signal.aborted) setListLoading(false)
      }
    },
    [boxData, fetchBoxPage, cancelListFetch, listPageSize]
  )

  /** 필터·켜진 레이어 슬롯 — 이 값이 바뀔 때만 재조회(콜백 identity와 분리) */
  const listQuerySig = useMemo(() => {
    const year = narrowedRange(yearFrom, yearTo, meta.yearMin, meta.yearMax)
    const diameter = narrowedRange(
      diameterFrom,
      diameterTo,
      meta.diameterMin,
      meta.diameterMax
    )
    return [
      keyword,
      year.from ?? '',
      year.to ?? '',
      diameter.from ?? '',
      diameter.to ?? '',
      [...materials].sort().join(','),
      emdSelected,
      riSelected,
      supplyBlock,
      effectiveAreaWkts5181.join('|'),
      listSlots.map((slot) => slot.key).join('|'),
      String(listPageSize),
    ].join('\u0001')
  }, [
    keyword,
    yearFrom,
    yearTo,
    diameterFrom,
    diameterTo,
    meta.yearMin,
    meta.yearMax,
    meta.diameterMin,
    meta.diameterMax,
    materials,
    emdSelected,
    riSelected,
    supplyBlock,
    effectiveAreaWkts5181,
    listSlots,
    listPageSize,
  ])

  /**
   * 가용 레이어·화면내·검색조건 준비 시 예약.
   * 시설목록이 열려 있을 때만 목록 조회(꺼짐 = scheduleListFetch가 스킵).
   * scheduleListFetch identity는 고정 → 마운트 중 메타/콜백 재생성으로 이중 조회하지 않음.
   * 화면 내는 bbox 있을 때만(없으면 onExtentChange가 이어서 예약).
   */
  useEffect(() => {
    if (!queriesArmed) return
    if (availableLayerKeys == null) return
    if (onlyInView && !bboxRef.current) return
    scheduleListFetch()
  }, [
    queriesArmed,
    availableLayerKeys,
    onlyInView,
    listQuerySig,
    listPanelOpen,
    scheduleListFetch,
  ])

  /** 시설목록 접으면 진행 중 목록 요청만 중단 (통계용 예약 타이머는 유지) */
  useEffect(() => {
    if (listPanelOpen) return
    listAbortRef.current?.abort()
    listAbortRef.current = null
    setListLoading(false)
  }, [listPanelOpen])

  useEffect(() => () => cancelListFetch(), [cancelListFetch])

  useEffect(() => {
    const pairs: Array<{ table: string; fallback: string | null }> = []
    const seen = new Set<string>()
    for (const data of Object.values(boxData)) {
      for (const row of data.rows) {
        const table = String(row.fieldsTable ?? '').trim()
        if (!table) continue
        const fallback = String(row.fieldsTableFallback ?? '').trim() || null
        const key = `${table.toLowerCase()}\0${(fallback ?? '').toLowerCase()}`
        if (seen.has(key)) continue
        seen.add(key)
        pairs.push({ table, fallback })
      }
    }
    if (pairs.length === 0) return
    let cancelled = false
    void Promise.all(
      pairs.map(({ table, fallback }) => loadWtlDefineDisplayBundle(table, fallback))
    ).then(() => {
      if (!cancelled) setDefineListTick((n) => n + 1)
    })
    return () => {
      cancelled = true
    }
  }, [boxData])

  /**
   * 시설목록 행·지도 클릭·단면도 범례 공통.
   * fly=true: extent fit / center=true: 도형 중심으로 맵 센터 이동.
   * openDetail=false 이면 상세 모달 없이 선택·하이라이트만.
   * screenAnchor 있으면 지도 클릭 위치(mapClick), 없으면 목록 중앙(listCenter).
   */
  const pickRow = async (
    item: WtlNetworkRow,
    opts?: {
      fly?: boolean
      center?: boolean
      openDetail?: boolean
      hitRows?: WtlNetworkRow[]
      screenAnchor?: { top: number; left: number } | null
      /** 지도 좌클릭에서 시작한 경우 — 이후 우클릭이 있으면 상세를 열지 않음 */
      rightClickSeq?: number
    }
  ) => {
    const openDetail = opts?.openDetail !== false
    const hitRows = opts?.hitRows ?? []
    if (openDetail) sectionLegendSelectionRef.current = false
    let next: WtlNetworkRow = item
    try {
      const res = await call('', 'POST', {
        service: 'wtlNetworkService',
        action: 'getWtlNetworkDetail',
        params: { id: item.id },
      })
      const row = (res?.data ?? res)?.row as WtlNetworkRow | null | undefined
      next = row ?? item
    } catch {
      next = item
    }
    if (
      openDetail &&
      opts?.rightClickSeq != null &&
      opts.rightClickSeq !== getMapRightClickSeq()
    ) {
      return
    }
    if (openDetail) {
      notifyLayerClickDetailMatchClose({
        tableNames: [next.layerKey, next.fieldsTable, next.fieldsTableFallback],
        fieldsTable: next.fieldsTable,
        fieldsTableFallback: next.fieldsTableFallback,
        record:
          next.record && typeof next.record === 'object'
            ? (next.record as Record<string, unknown>)
            : null,
      })
      const screenAnchor = opts?.screenAnchor ?? null
      const fromMap = screenAnchor != null
      const prevDetail = commonDetailRef.current
      // 지도 클릭으로 이미 떠 있는 모달은 목록 행으로 내용만 바꾸고 위치는 유지
      const keepMapPlacement =
        !fromMap && prevDetail?.placement === 'mapClick' && prevDetail.anchor != null
      // 최소화 유지 — 선택·데이터만 바뀌어도 자동 펼침 금지
      setCommonDetail({
        item: next,
        hitRows: sortNetworkHitRows(hitRows),
        placement: fromMap || keepMapPlacement ? 'mapClick' : 'listCenter',
        anchor: fromMap
          ? screenAnchor
          : keepMapPlacement
            ? prevDetail.anchor
            : {
                top: Math.max(72, Math.round(viewportSize.h / 2 - 100)),
                left: panelCenterLeftPx,
              },
      })
    }
    setSelected(next)
    const map = mapContext?.mapInstanceRef?.current
    const applyPad = () => mapContext?.applyMapViewPaddingRef?.current?.()
    const extent = extent3857FromGeoJson4326(next.geom)
    if (!map || !extent) return
    if (opts?.center) {
      const center: [number, number] = [
        (extent[0] + extent[2]) / 2,
        (extent[1] + extent[3]) / 2,
      ]
      const zoom = map.getView().getZoom() ?? MAP_AUTO_NAV_MAX_ZOOM
      scheduleAnimateMapToCenter3857(map, center, zoom, {
        duration: 450,
        applyMapViewPadding: applyPad,
      })
    } else if (opts?.fly) {
      scheduleFitMapToExtent3857(map, extent, {
        maxZoom: MAP_AUTO_NAV_MAX_ZOOM,
        applyMapViewPadding: applyPad,
      })
    }
  }
  /** 통합검색 Enter 후 — 목록과 같이 CODE 한글명·상세필드 WMS CQL 준비 */
  useEffect(() => {
    const kw = String(keyword ?? '').trim()
    if (!kw) {
      setKeywordCqlByLayerKey({})
      setKeywordCqlReady(true)
      return
    }
    // 이전 키워드 CQL이 새 키워드와 섞이지 않게 즉시 비우고, resolve 전까지 WMS 키워드 보류
    setKeywordCqlByLayerKey({})
    setKeywordCqlReady(false)
    const ac = new AbortController()
    void call(
      '',
      'POST',
      {
        service: 'wtlNetworkService',
        action: 'resolveWtlNetKeywordSearchCql',
        params: {
          keyword: kw,
          layerKeys: allKeysOfAllDisplayGroups(),
        },
      },
      { signal: ac.signal }
    )
      .then((res) => {
        if (ac.signal.aborted) return
        const data = (res?.data ?? res) as
          | { byLayerKey?: Record<string, string> }
          | undefined
        setKeywordCqlByLayerKey(
          data?.byLayerKey && typeof data.byLayerKey === 'object'
            ? data.byLayerKey
            : {}
        )
        setKeywordCqlReady(true)
      })
      .catch(() => {
        if (ac.signal.aborted) return
        setKeywordCqlByLayerKey({})
        setKeywordCqlReady(true)
      })
    return () => ac.abort()
  }, [keyword, domain])

  const searchFilter = useMemo(() => {
    const year = narrowedRange(yearFrom, yearTo, meta.yearMin, meta.yearMax)
    const diameter = narrowedRange(
      diameterFrom,
      diameterTo,
      meta.diameterMin,
      meta.diameterMax
    )
    return {
      yearFrom: year.from,
      yearTo: year.to,
      yearMin: meta.yearMin,
      yearMax: meta.yearMax,
      diameterFrom: diameter.from,
      diameterTo: diameter.to,
      diameterMin: meta.diameterMin,
      diameterMax: meta.diameterMax,
      materials: [...materials],
      materialLabelToCodes: meta.materialLabelToCodes,
      materialTopCodes: meta.materialTopCodes,
      keyword,
      keywordCqlByLayerKey,
      keywordCqlReady,
      supplyBlock,
      areaWkts5181: effectiveAreaWkts5181,
    }
  }, [
      yearFrom,
      yearTo,
      diameterFrom,
      diameterTo,
    meta.yearMin,
    meta.yearMax,
    meta.diameterMin,
    meta.diameterMax,
      materials,
    meta.materialLabelToCodes,
    meta.materialTopCodes,
      keyword,
      keywordCqlByLayerKey,
      keywordCqlReady,
      supplyBlock,
      effectiveAreaWkts5181,
  ])

  /** 현황·교차표 — 켜진 레이어 + 리스트 검색 + 화면에 보이는 시설만 */
  const statusListFilter = useMemo((): WtlNetworkStatusListFilter => {
    const year = narrowedRange(yearFrom, yearTo, meta.yearMin, meta.yearMax)
    const diameter = narrowedRange(
      diameterFrom,
      diameterTo,
      meta.diameterMin,
      meta.diameterMax
    )
    return {
      layerKeys: availableLayerKeys == null ? [] : enabledKeys,
      onlyInView,
      bbox: onlyInView ? statsBbox : null,
      keyword,
      yearFrom: year.from,
      yearTo: year.to,
      diameterFrom: diameter.from,
      diameterTo: diameter.to,
      materials: [...materials],
      emdCode: emdSelected || null,
      riCode: riSelected || null,
      supplyBlock: supplyBlock || null,
      areaWkts5181:
        effectiveAreaWkts5181.length > 0 ? effectiveAreaWkts5181 : null,
    }
  }, [
    enabledKeys,
    availableLayerKeys,
    onlyInView,
    statsBbox,
    keyword,
    yearFrom,
    yearTo,
    diameterFrom,
    diameterTo,
    meta.yearMin,
    meta.yearMax,
    meta.diameterMin,
    meta.diameterMax,
    materials,
    emdSelected,
    riSelected,
    supplyBlock,
    effectiveAreaWkts5181,
  ])

  useEffect(() => {
    if (!onlyInView) setStatsBbox(null)
  }, [onlyInView])

  useWtlNetworkMapLayer({
    enabledLayerKeys: enabledKeySet,
    mapSources,
    availableSourceIds,
    selected,
    searchFilter,
    detailRelatedLayer,
    onSelect: (row, hits, screenAnchor) => {
      const hitRows =
        Array.isArray(hits) && hits.length > 0 ? sortNetworkHitRows(hits) : []
      // 다중 → 목록 먼저 (상세 fetch 없이)
      if (hitRows.length > 1 && screenAnchor != null) {
        setCommonDetail({
          item: null,
          hitRows,
          placement: 'mapClick',
          anchor: screenAnchor,
        })
        setSelected(null)
        return
      }
      const primary = hitRows[0] ?? row
      void pickRow(primary, {
        hitRows,
        screenAnchor,
        rightClickSeq: screenAnchor != null ? getMapRightClickSeq() : undefined,
      })
    },
    onMapMoveStart: () => {
      // 화면 체크가 켜져 있어도 이동 시작만으로 조회를 끊지 않는다.
      // 범위가 실제로 바뀌면 아래 예약 조회가 이전 요청을 대체한다.
    },
    onExtentChange: (next) => {
      bboxRef.current = next
      if (!onlyInViewRef.current) {
        setStatsBbox(null)
        return
      }
      const key = bboxKey(next)
      if (!key || key === extentKeyRef.current) return
      extentKeyRef.current = key
      scheduleListFetch()
    },
  })

  useEffect(() => {
    if (!commonDetail) setDetailRelatedLayer(null)
  }, [commonDetail])

  /** 단면도 패널 닫힘(언마운트) 시 데이터 범례로 켠 선택자 레이어 제거 */
  useEffect(() => {
    if (section.panelOpen) return
    if (!sectionLegendSelectionRef.current) return
    sectionLegendSelectionRef.current = false
    /** 범례 전용 하이라이트만 제거 — 열린 상세 모달은 유지 */
    setSelected(commonDetailRef.current?.item ?? null)
  }, [section.panelOpen])

  useEffect(() => {
    setCommonDetail((prev) => {
      if (!prev) return prev
      if (!prev.item) {
        const still = prev.hitRows.some((r) => {
          const key = String(r.layerKey)
          const sourceId = String(r.id).split(':')[0] as WtlNetMapSourceId
          if (!extraOn.has(key)) return false
          if (
            getWtlNetMapSource(sourceId) &&
            !mapSources.has(sourceId)
          ) {
            return false
          }
          return true
        })
        return still ? prev : null
      }
      const key = String(prev.item.layerKey)
      const sourceId = String(prev.item.id).split(':')[0] as WtlNetMapSourceId
      if (!extraOn.has(key)) return null
      if (
        getWtlNetMapSource(sourceId) &&
        !mapSources.has(sourceId)
      ) {
        return null
      }
      return prev
    })
    setSelected((prevSel) => {
      if (!prevSel) return prevSel
      const key = String(prevSel.layerKey)
      const sourceId = String(prevSel.id).split(':')[0] as WtlNetMapSourceId
      if (!extraOn.has(key)) return null
      if (
        getWtlNetMapSource(sourceId) &&
        !mapSources.has(sourceId)
      ) {
        return null
      }
      return prevSel
    })
  }, [extraOn, mapSources])

  const [viewportSize, setViewportSize] = useState(() => ({
    w: typeof window !== 'undefined' ? window.innerWidth : 1280,
    h: typeof window !== 'undefined' ? window.innerHeight : 800,
  }))
  useEffect(() => {
    const onResize = () =>
      setViewportSize({ w: window.innerWidth, h: window.innerHeight })
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])

  /** 단면도 최소화 도킹 — 공통 상세가 최소화돼 있으면 한 칸 뒤 */
  const dockLeftStartPx =
    leftOffsetPx +
    (listWidth + (resultOpen ? resultWidth : 0)) +
    8
  /** 전체 UI는 통계 플로팅 중앙, 그 외는 사이드 패널 중앙 */
  const panelCenterLeftPx =
    leftOffsetPx +
    Math.round(listWidth / 2)

  const layerBoxes = useMemo(() => {
    return listSlots
      .map((slot) => {
        const data = boxData[slot.key]
        if (!data || (data.total <= 0 && data.rows.length === 0)) return null
        return { ...slot, items: data.rows, total: data.total, page: data.page }
      })
      .filter((b): b is NonNullable<typeof b> => Boolean(b))
  }, [listSlots, boxData])

  const listCount = useMemo(
    () => layerBoxes.reduce((n, box) => n + box.total, 0),
    [layerBoxes]
  )

  const toggleMaterial = (name: string) => {
    setMaterials((prev) => {
      const next = new Set(prev)
      if (next.has(name)) next.delete(name)
      else next.add(name)
      return next
    })
  }

  const resetFilters = () => {
    setExtraOn(
      availableLayerKeys && availableLayerKeys.size > 0
        ? new Set(availableLayerKeys)
        : new Set(allKeysOfAllDisplayGroups())
    )
    setYearFrom(meta.yearMin)
    setYearTo(meta.yearMax)
    setDiameterFrom(meta.diameterMin)
    setDiameterTo(meta.diameterMax)
    setMaterials(new Set())
    setEmdSelected('')
    setRiSelected('')
    setSupplyBlock('')
    // 위치 WKT·지도 공간필터를 동기 초기화해야 자체 WMS CQL이 바로 해제됨
    setAreaWkts5181([])
    setZoneWkt5181(null)
    setZoneDrawing(false)
    mapContext?.setSpatialDrawRequest?.(null)
    mapContext?.setSpatialFilterWkt?.(null)
    setKeywordDraft('')
    setKeyword('')
    setKeywordCqlByLayerKey({})
    setKeywordCqlReady(true)
    setSelected(null)
    setCommonDetail(null)
    setCommonDetailMinimized(false)
    setKeptModals([])
  }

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
    let cancelled = false
    void call('', 'POST', {
      service: 'wtlNetworkService',
      action: 'listWtlSupplyBlockOptions',
      params: { domain, emdCode: emdSelected, riCode: riSelected },
    })
      .then((res) => {
        if (cancelled) return
        const data = res?.data ?? res
        const options: { value: string; label: string }[] = Array.isArray(data?.options)
          ? data.options
          : []
        setSupplyBlockOptions(options)
        // 바뀐 읍면동·리에 없는 선택은 해제 — 칸은 비었는데 조건만 남지 않게
        setSupplyBlock((prev) => (options.some((o) => o.value === prev) ? prev : ''))
      })
      .catch(() => {
        if (!cancelled) setSupplyBlockOptions([])
      })
    return () => {
      cancelled = true
    }
  }, [domain, emdSelected, riSelected])

  /** 읍면동·리·급수블록 → 5181 WKT (목록·CQL). 지도 오버레이는 effectiveAreaWkts 효과에서 처리 */
  useEffect(() => {
    let cancelled = false
    const emd = emdSelected.trim()
    const ri = riSelected.trim()
    const block = supplyBlock.trim()
    if (!emd && !ri && !block) {
      setAreaWkts5181([])
      setAreaWktsLoading(false)
      return
    }
    setAreaWktsLoading(true)
    ;(async () => {
      const wkts: string[] = []
      try {
        if (ri) {
          const res = await call('', 'POST', {
            service: 'devTestService',
            action: 'getRiGeometry',
            params: { riCode: ri },
          })
          const w = String((res?.data ?? res)?.wkt ?? '').trim()
          if (w) wkts.push(w)
        } else if (emd) {
          const res = await call('', 'POST', {
            service: 'devTestService',
            action: 'getEmdGeometry',
            params: { emdCode: emd },
          })
          const w = String((res?.data ?? res)?.wkt ?? '').trim()
          if (w) wkts.push(w)
        }
        if (block) {
          const res = await call('', 'POST', {
            service: 'wtlNetworkService',
            action: 'getWtlSupplyBlockGeometry',
            params: { block, domain },
          })
          const w = String((res?.data ?? res)?.wkt ?? '').trim()
          if (w) wkts.push(w)
        }
      } catch {
        /* keep partial */
      }
      if (!cancelled) {
        setAreaWkts5181(wkts)
        setAreaWktsLoading(false)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [emdSelected, riSelected, supplyBlock, domain])

  /** 행정경계·구역설정 합본 → 지도 공간필터 오버레이 */
  useEffect(() => {
    let cancelled = false
    const wkts = effectiveAreaWkts5181
    if (wkts.length === 0) {
      mapContext?.setSpatialFilterWkt?.(null)
      return
    }
    ;(async () => {
      let filterWkt: string | null = wkts[0] ?? null
      if (wkts.length > 1) {
        try {
          const ures = await call('', 'POST', {
            service: 'devTestService',
            action: 'unionWkts5181',
            params: { wkts },
          })
          const uw = String((ures?.data ?? ures)?.wkt ?? '').trim()
          if (uw) filterWkt = uw
        } catch {
          /* keep first */
        }
      }
      if (cancelled) return
      const skipFit = skipZoneFitRef.current
      skipZoneFitRef.current = false
      mapContext?.setSpatialFilterAutoFit?.(!skipFit)
      mapContext?.setSpatialFilterWkt?.(filterWkt)
    })()
    return () => {
      cancelled = true
    }
  }, [effectiveAreaWkts5181, mapContext?.setSpatialFilterWkt])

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

  /** 관망→지하시설물 반영 직후 역방향 effect가 되울림하지 않도록 */
  const skipUfToNetworkSyncRef = useRef(false)
  /** 출처 로드 후 관망→UF 동기화를 한 번 이상 수행한 뒤에만 UF→관망 반영 */
  const networkUfForwardReadyRef = useRef(false)

  /**
   * 관로·상수시설·급수구역·계량기·기타 ↔ 지하시설물 양방향 동기화
   * (1) 관망 탭 → visibleLayerNames → 지하시설물 패널
   * (2) 지하시설물 패널 → visibleLayerNames → 관망 탭(extraOn)
   * 보호구역은 주제도 경로로 별도 처리
   * 전체 UI: (1) 생략 — 지하시설물이 ON 소스. (2)는 가용 출처 전체 기준
   */
  useEffect(() => {
    if (availableLayerKeys == null) return
    const sourceIds = availableSourceIds.filter((id) => mapSources.has(id))
    if (sourceIds.length === 0) return
    // 가용 출처 전체 managed — 상수→상수(대진) 전환 시 이전 출처 물리 레이어 제거
    const managed = collectManagedUndergroundNames(availableSourceIds)
    const wanted = new Set<string>()
    for (const key of extraOn) {
      if (getLayerShowMode(key) !== 'underground') continue
      for (const sid of sourceIds) {
        for (const n of resolveUndergroundTableNames(key, sid)) wanted.add(n)
      }
    }
    skipUfToNetworkSyncRef.current = true
    const sync = mapContext?.syncUndergroundFromNetworkRef?.current
    if (sync) {
      // 패널 선택·visible·지하시설물 그룹 on을 한 번에
      sync(wanted, managed)
    } else {
      const setVisible = mapContext?.setVisibleLayerNames
      if (!setVisible) return
    setVisible((prev) => {
      const next = new Set(prev)
      for (const n of managed) next.delete(n)
      for (const n of wanted) next.add(n)
      if (next.size === prev.size) {
        let same = true
        for (const n of next) {
          if (!prev.has(n)) {
            same = false
            break
          }
        }
        if (same) return prev
      }
      return next
    })
    }
    networkUfForwardReadyRef.current = true
    const t = window.setTimeout(() => {
      skipUfToNetworkSyncRef.current = false
    }, 0)
    return () => {
      window.clearTimeout(t)
      skipUfToNetworkSyncRef.current = false
    }
  }, [
    mapContext?.syncUndergroundFromNetworkRef,
    mapContext?.setVisibleLayerNames,
    availableSourceIds,
    mapSources,
    extraOn,
    availableLayerKeys,
    physicalBySource,
  ])

  /** 지하시설물 → 관망 탭 (visibleLayerNames 기준, 보호구역 제외) */
  useEffect(() => {
    if (!networkUfForwardReadyRef.current) return
    if (skipUfToNetworkSyncRef.current) return
    const visible = mapContext?.visibleLayerNames
    if (!visible) return
    /** 전체 UI: 출처 라디오와 무관하게 가용 출처 전체에서 ON 반영 */
    const sourceIds = availableSourceIds.filter((id) => mapSources.has(id))
    if (sourceIds.length === 0) return

    setExtraOn((prev) => {
      const next = new Set(prev)
      let changed = false
      for (const g of DISPLAY_GROUPS) {
        for (const item of g.items) {
          const key = item.define_table_name
          if (getLayerShowMode(key) !== 'underground') continue
          if (availableLayerKeys && !availableLayerKeys.has(key)) continue

          const def = getWtlNetLayerDef(key)
          const names: string[] = []
          for (const sid of sourceIds) {
            for (const n of resolveUndergroundTableNames(key, sid)) names.push(n)
          }
          if (names.length === 0) continue

          const keyLow = key.toLowerCase()
          const defineLow = String(def?.defineTable ?? '')
            .trim()
            .toLowerCase()
          const baseLow = String(def?.table ?? '')
            .trim()
            .toLowerCase()
          const isVirtualSplit =
            !!baseLow && keyLow !== baseLow && (!defineLow || defineLow !== baseLow)

          let on = false
          if (isVirtualSplit) {
            // 상수 분할: 패널 키명이 visible에 있을 때만
            on = names.some((n) => {
              const low = n.toLowerCase()
              return (
                (low === keyLow || low === defineLow) && visible.has(n)
              )
            })
            if (!on) {
              // 대진: 분할 키는 UF에 없고 remap 물리명만 있음
              for (const sid of sourceIds) {
                const src = getWtlNetMapSource(sid)
                if (!src || !baseLow) continue
                const remapped = src.remapTable(baseLow)
                if (remapped.toLowerCase() === baseLow) continue
                if (visible.has(remapped)) {
                  on = true
                  break
                }
                if (names.some((n) => n.toLowerCase() === remapped.toLowerCase() && visible.has(n))) {
                  on = true
                  break
                }
              }
            }
          } else {
            on = names.some((n) => visible.has(n))
          }

          if (on) {
            if (!next.has(key)) {
              next.add(key)
              changed = true
            }
          } else if (next.has(key)) {
            next.delete(key)
            changed = true
          }
        }
      }
      return changed ? next : prev
    })
  }, [
    mapContext?.visibleLayerNames,
    availableSourceIds,
    mapSources,
    availableLayerKeys,
  ])

  /** 보호구역 → 주제도 동기화 */
  useEffect(() => {
    if (!mapContext?.mapReady) return
    const apply = mapContext.wtlNetworkThematicSyncRef?.current?.applyManaged
    if (!apply) return
    const managed = collectManagedThematicNames()
    const wanted = new Set<string>()
    for (const key of extraOn) {
      for (const n of resolveThematicTableNames(key)) wanted.add(n)
    }
    apply(wanted, managed)
  }, [mapContext?.mapReady, mapContext?.wtlNetworkThematicSyncRef, extraOn])

  /** 구역설정 완료 직후 1회 — 공간필터 fit(줌·이동) 생략 */
  const skipZoneFitRef = useRef(false)
  useEffect(() => {
    const syncRef = mapContext?.wtlNetworkThematicSyncRef
    return () => {
      const managed = collectManagedThematicNames()
      syncRef?.current?.applyManaged(new Set(), managed)
    }
  }, [mapContext?.wtlNetworkThematicSyncRef])

  /** 언마운트 시 구역 그리기·공간필터 정리 */
  useEffect(() => {
    const setDraw = mapContext?.setSpatialDrawRequest
    const setFilter = mapContext?.setSpatialFilterWkt
    const setAutoFit = mapContext?.setSpatialFilterAutoFit
    return () => {
      setDraw?.(null)
      setFilter?.(null)
      setAutoFit?.(true)
    }
  }, [mapContext?.setSpatialDrawRequest, mapContext?.setSpatialFilterWkt, mapContext?.setSpatialFilterAutoFit])

  const handleZoneTool = useCallback(() => {
    const setDraw = mapContext?.setSpatialDrawRequest
    if (zoneDrawing) {
      setDraw?.(null)
      setZoneDrawing(false)
      return
    }
    if (zoneWkt5181) {
      setZoneWkt5181(null)
      return
    }
    if (!setDraw) return
    if (!canStartMapDrawInteraction(mapContext, 'spatialSearch')) return
    setZoneDrawing(true)
    setDraw({
      // standardList «도형 선택» > 다각형 그리기와 동일 (useSpatialDrawOnMap)
      type: 'polygon',
      onComplete: (wkt5181: string) => {
        const w = String(wkt5181 ?? '').trim()
        setZoneDrawing(false)
        if (w) {
          skipZoneFitRef.current = true
          setZoneWkt5181(w)
        }
      },
    })
  }, [mapContext, zoneDrawing, zoneWkt5181])

  const zoneToolLabel = zoneDrawing ? '구역취소' : zoneWkt5181 ? '구역해제' : '구역설정'

  const isLayerSelectable = useCallback(
    (name: string) => {
      if (availableLayerKeys == null) return true
      if (!availableLayerKeys.has(name)) return false
      // 주제도·급수구역·하수 — 출처(상수/광역) 그룹 밖. 가용키만으로 버튼 유지
      if (
        getLayerShowMode(name) === 'thematic' ||
        isWtlNetZoneLayerKey(name) ||
        String(name).toLowerCase().startsWith('swl_')
      ) {
        return true
      }
      // 선택 출처 그룹에 실제 매핑 테이블이 없으면 미보유(버튼 숨김)
      const sid =
        availableSourceIds.find((id) => mapSources.has(id)) ?? availableSourceIds[0] ?? ''
      if (!sid) return true
      return resolveUndergroundTableNames(name, sid).length > 0
    },
    [availableLayerKeys, availableSourceIds, mapSources]
  )

  /** DB에 레이어가 하나라도 있는 카테고리만 탭 표시. 관로는 출처 그룹 parents %wtl_pipe_lm 반영 */
  const visibleDisplayGroups = useMemo(() => {
    const sid =
      availableSourceIds.find((id) => mapSources.has(id)) ?? availableSourceIds[0] ?? ''
    const groups = DISPLAY_GROUPS.map((g) =>
      g.title === '관로' && domain !== 'swl' ? { ...g, items: buildGwanroItems(sid) } : g
    )
    if (availableLayerKeys == null) return groups
    return groups.filter((g) =>
      g.items.some((item) => availableLayerKeys.has(item.define_table_name))
    )
  }, [availableLayerKeys, availableSourceIds, mapSources])

  useEffect(() => {
    if (visibleDisplayGroups.length === 0) return
    if (visibleDisplayGroups.some((g) => g.title === group)) return
    setGroup(visibleDisplayGroups[0]!.title)
  }, [visibleDisplayGroups, group])

  const toggleLayer = (name: string) => {
    if (!isLayerSelectable(name)) return
    setExtraOn((prev) => {
      const next = new Set(prev)
      if (next.has(name)) next.delete(name)
      else next.add(name)
      return next
    })
  }

  /** 레이어 그룹(출처)은 라디오 — 한 개만 선택 · 가용 키는 출처 변경 effect에서 맞춤 */
  const toggleMapSource = (id: WtlNetMapSourceId) => {
    setMapSources((prev) => {
      if (prev.size === 1 && prev.has(id)) return prev
      return new Set([id])
    })
  }

  const currentGroup =
    visibleDisplayGroups.find((item) => item.title === group) ??
    visibleDisplayGroups[0]
  /** 가용 레이어 키 조회 전 — 탭 내 레이어 버튼 스켈레톤 */
  const layerButtonsLoading = availableLayerKeys == null

  /** 탭(그룹)별 선택 가능 레이어 — 탭 라벨 옆 일괄 켜기·끄기 대상 */
  const selectableKeysForGroupItems = useCallback(
    (items: { define_table_name: string }[]) => {
      if (layerButtonsLoading) return [] as string[]
      return items
        .map((it) => it.define_table_name)
        .filter((name) => isLayerSelectable(name))
    },
    [isLayerSelectable, layerButtonsLoading]
  )

  const toggleGroupAll = (keys: string[], on: boolean) => {
    if (keys.length === 0) return
    setExtraOn((prev) => {
      const next = new Set(prev)
      for (const k of keys) {
        if (on) next.add(k)
        else next.delete(k)
      }
      return next
    })
  }
  /** 하수 계통 단추 [오수계]·[우수계]·[전체]: 누른 단추의 레이어만 켬. 켜진 단추를 다시 누르면 그 레이어를 끔 */
  const swlPresetKeys = (id: SwlSystemPresetId): string[] =>
    layerButtonsLoading
      ? []
      : (id === 'all' ? allKeysOfAllDisplayGroups() : [...SWL_SYSTEM_PRESETS[id].keys]).filter((k) =>
          isLayerSelectable(k)
        )
  const isSwlPresetOn = (id: SwlSystemPresetId) => {
    const keys = swlPresetKeys(id)
    return keys.length > 0 && extraOn.size === keys.length && keys.every((k) => extraOn.has(k))
  }
  const applySwlPreset = (id: SwlSystemPresetId) => {
    const keys = swlPresetKeys(id)
    if (keys.length === 0) return
    if (isSwlPresetOn(id)) {
      setExtraOn((prev) => {
        const next = new Set(prev)
        for (const k of keys) next.delete(k)
        return next
      })
      return
    }
    setExtraOn(new Set(keys))
  }
  const sourceButtons = availableSourceIds
    .map((id) => getWtlNetMapSource(id))
    .filter((s): s is NonNullable<typeof s> => Boolean(s))
  const activeSourceId =
    availableSourceIds.find((id) => mapSources.has(id)) ?? availableSourceIds[0] ?? ''
  /** 현황 통계·교차표 — 선택 레이어 그룹(출처) */
  const statusMapSources = useMemo(() => {
    const selected = availableSourceIds.filter((id) => mapSources.has(id))
    if (selected.length > 0) return selected
    return activeSourceId ? [activeSourceId] : []
  }, [availableSourceIds, mapSources, activeSourceId])

  const searchToolsBar = (
    <div className="flex shrink-0 gap-1 border-t border-border bg-background p-2">
      {SEARCH_TOOLS.map((label) => {
        if (label === '구역설정') {
          const zoneActive = zoneDrawing || Boolean(zoneWkt5181)
          return (
            <button
              key={label}
              type="button"
              title={zoneToolLabel}
              aria-label={zoneToolLabel}
              aria-pressed={zoneActive}
              className={cn(
                'flex h-7 min-w-0 flex-1 cursor-pointer items-center justify-center gap-0.5 whitespace-nowrap rounded-[5px] px-0.5 text-[11px] font-semibold leading-none',
                zoneActive
                  ? 'bg-[#14607a] text-white hover:bg-[#0f4d62] dark:bg-[#d7ebf1] dark:text-[#14607a] dark:hover:bg-[#c5e3eb]'
                  : 'bg-[#d7ebf1] text-[#14607a] hover:bg-[#c5e3eb] dark:bg-[#14607a] dark:text-[#d7ebf1] dark:hover:bg-[#0f4d62]'
              )}
              onClick={handleZoneTool}
            >
              {zoneToolLabel}
            </button>
          )
        }
        if (label === 'SHP 다운로드') {
          return (
            <WtlNetworkExportMenu
              key={label}
              label="SHP"
              title="SHP 다운로드"
              busy={shpExporting}
              busyLabel="SHP…"
              variant="legacy"
              domain={domain}
              layers={EXPORT_LAYER_OPTIONS}
              selectedKeys={enabledKeys}
              availableKeys={availableLayerKeys}
              showCrsSelect
              showExtraAssets
              hasSearchAreaGeom={
                effectiveAreaWkts5181.length > 0 ||
                areaWktsLoading ||
                Boolean(emdSelected.trim()) ||
                Boolean(riSelected.trim()) ||
                Boolean(supplyBlock.trim())
              }
              onlyInViewFacilities={onlyInView}
              onConfirm={(scope, keys, targetSrs, extras) =>
                void handleShpExport(scope, keys, targetSrs, extras)
              }
            />
          )
        }
        if (label === '엑셀 다운로드') {
          return (
            <WtlNetworkExportMenu
              key={label}
              label="Excel"
              title="엑셀 다운로드"
              busy={excelExporting}
              busyLabel="엑셀…"
              variant="legacy"
              domain={domain}
              layers={EXPORT_LAYER_OPTIONS}
              selectedKeys={enabledKeys}
              availableKeys={availableLayerKeys}
              onConfirm={(scope, keys) => void handleExcelExport(scope, keys)}
            />
          )
        }
        const isSection = label === '단면도'
        const sectionActive =
          section.modePickerOpen || section.drawing || section.panelOpen
        const title =
          isSection && section.drawing ? '단면취소' : label
        const sectionLabel = isSection && section.drawing ? '단면취소' : label
        return (
          <button
            key={label}
            type="button"
            title={title}
            className={cn(
              'flex h-7 min-w-0 flex-1 cursor-pointer items-center justify-center whitespace-nowrap rounded-[5px] px-0.5 text-[11px] font-semibold leading-none',
              isSection && sectionActive
                ? 'bg-[#14607a] text-white hover:bg-[#0f4d62] dark:bg-[#d7ebf1] dark:text-[#14607a] dark:hover:bg-[#c5e3eb]'
                : 'bg-[#d7ebf1] text-[#14607a] hover:bg-[#c5e3eb] dark:bg-[#14607a] dark:text-[#d7ebf1] dark:hover:bg-[#0f4d62]'
            )}
            onClick={() => {
              if (isSection) section.startSection()
            }}
          >
            {sectionLabel}
          </button>
        )
      })}
      <button
        type="button"
        title={resultOpen ? '시설목록 접기' : '시설목록 펼치기'}
        aria-label={resultOpen ? '시설목록 접기' : '시설목록 펼치기'}
        aria-pressed={resultOpen}
        onClick={() => {
          const next = !resultOpen
          // 패널·주소검색 left를 같은 클릭 배치에서 갱신 (useEffect면 한 프레임 늦게 밀림)
          notifyTotalWidth(next)
          setResultOpen(next)
        }}
        className={cn(
          'flex h-7 min-w-0 flex-1 cursor-pointer items-center justify-center gap-0.5 whitespace-nowrap rounded-[5px] px-0.5 text-[11px] font-semibold leading-none',
          resultOpen
            ? 'bg-[#14607a] text-white hover:bg-[#0f4d62] dark:bg-[#d7ebf1] dark:text-[#14607a] dark:hover:bg-[#c5e3eb]'
            : 'bg-[#d7ebf1] text-[#14607a] hover:bg-[#c5e3eb] dark:bg-[#14607a] dark:text-[#d7ebf1] dark:hover:bg-[#0f4d62]'
        )}
      >
        {resultOpen ? (
          <ChevronLeft className="h-3 w-3 shrink-0" aria-hidden />
        ) : (
          <ChevronRight className="h-3 w-3 shrink-0" aria-hidden />
        )}
        시설목록
      </button>
    </div>
  )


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
              <span className="standard-panel-title">관망조회</span>
              <button
                type="button"
                className="standard-panel-close"
                onClick={handleClose}
                title="닫기"
                aria-label="닫기"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
              <div
                className={cn(
                  'shrink-0',
                  domain === 'swl'
                    ? 'overflow-visible'
                    : 'scrollbar-thin max-h-[58%] overflow-y-auto'
                )}
              >
                <div className="standard-filter-section border-b-0 pb-[13px]!">
                  {domain === 'swl' ? null : (
                  <div className="grid grid-cols-3 gap-1">
                    {sourceButtons.map((src) => {
                      const on = mapSources.has(src.id)
                      const srcLabel = src.label
                      return (
                        <button
                          key={src.id}
                          type="button"
                          className={cn(
                            'standard-layer-toggle-chip cursor-pointer truncate font-medium',
                            on ? GROUP_BTN_ON : GROUP_BTN_OFF
                          )}
                          title={srcLabel}
                          onClick={() => toggleMapSource(src.id)}
                        >
                          {srcLabel}
                        </button>
                      )
                    })}
                  </div>
                  )}
                  {domain === 'swl' ? (
                    <div className="grid grid-cols-3 gap-1">
                      {SWL_SYSTEM_PRESET_IDS.map((id) => {
                        const on = isSwlPresetOn(id)
                        return (
                          <button
                            key={id}
                            type="button"
                            aria-pressed={on}
                            className={cn(
                              'standard-layer-toggle-chip cursor-pointer truncate font-medium',
                              on ? GROUP_BTN_ON : GROUP_BTN_OFF
                            )}
                            title={swlPresetLabel(id)}
                            onClick={() => applySwlPreset(id)}
                          >
                            {swlPresetLabel(id)}
                          </button>
                        )
                      })}
                    </div>
                  ) : null}
                  {visibleDisplayGroups.length > 0 ? (
                  <div className="flex border-b border-border">
                      {visibleDisplayGroups.map(({ title, items }) => {
                      const on = group === title
                      const selectableKeys = selectableKeysForGroupItems(items)
                      const allOn =
                        selectableKeys.length > 0 &&
                        selectableKeys.every((k) => extraOn.has(k))
                      const someOn = selectableKeys.some((k) => extraOn.has(k))
                      return (
                        <div
                          key={title}
                          className={cn(
                            'flex h-7 min-w-0 flex-1 items-center justify-center gap-0.5 border-b-2 -mb-px px-0.5',
                            on
                              ? 'border-primary'
                              : 'border-transparent'
                          )}
                        >
                          {selectableKeys.length > 0 ? (
                            <input
                              type="checkbox"
                              className="h-3 w-3 shrink-0 cursor-pointer rounded border-border text-primary focus:ring-primary/30"
                              title={`${title} 레이어 전체 켜기/끄기`}
                              aria-label={`${title} 레이어 전체 켜기/끄기`}
                              checked={allOn}
                              ref={(el) => {
                                if (el) {
                                  el.indeterminate = someOn && !allOn
                                }
                              }}
                              onChange={(e) =>
                                toggleGroupAll(selectableKeys, e.target.checked)
                              }
                              onClick={(e) => e.stopPropagation()}
                            />
                          ) : null}
                          <button
                            type="button"
                            className={cn(
                              'min-w-0 truncate rounded-sm px-0.5 text-center text-[11px]',
                              on
                                ? 'font-semibold text-primary'
                                : 'text-muted-foreground hover:bg-muted/40 hover:text-foreground'
                            )}
                            onClick={() => {
                              if (title === group) return
                              // 탭은 목록만 전환 — 이미 켠 레이어는 유지
                              setGroup(title)
                            }}
                          >
                            {title}
                          </button>
                        </div>
                      )
                    })}
                  </div>
                  ) : null}
                  {currentGroup && (
                    <div
                      className="grid grid-cols-3 gap-1.5"
                      aria-busy={layerButtonsLoading || undefined}
                      aria-label={
                        layerButtonsLoading ? '레이어 목록 불러오는 중' : undefined
                      }
                    >
                      {layerButtonsLoading
                        ? currentGroup.items.map((item) => (
                            <div
                              key={item.define_table_name}
                              className="standard-layer-toggle-chip pointer-events-none border-transparent bg-muted/70 animate-pulse"
                              aria-hidden
                            />
                          ))
                        : currentGroup.items.map((item) => {
                            const selectable = isLayerSelectable(
                              item.define_table_name
                            )
                            if (!selectable) return null
                            const on = extraOn.has(item.define_table_name)
                            const eng = resolveLayerEngName(
                              item.define_table_name,
                              activeSourceId
                            )
                            const titleBase = dualTitle(
                              item.define_table_kor_name,
                              eng,
                              showFieldKeys
                            )
                            return (
                              <button
                                key={item.define_table_name}
                                type="button"
                                title={titleBase}
                                className={cn(
                                  GROUP_BTN,
                                  on ? GROUP_BTN_ON : GROUP_BTN_OFF
                                )}
                                onClick={() =>
                                  toggleLayer(item.define_table_name)
                                }
                              >
                                <WtlLayerMark
                                  layerKey={item.define_table_name}
                                  sourceId={activeSourceId}
                                  physicalTable={
                                    physicalBySource[activeSourceId]?.[
                                      item.define_table_name
                                    ] ?? null
                                  }
                                />
                                <span className="min-w-0 truncate break-keep">
                                  {item.define_table_kor_name}
                                </span>
                              </button>
                            )
                          })}
                    </div>
                  )}
                  <div className="space-y-2 mt-[13px]! border-t border-border pt-[13px]">
                    <div className="flex items-center gap-1">
                      <span className="standard-detail-hit-label w-[4.5rem] shrink-0 text-foreground!">위치</span>
                      <div className="grid min-w-0 flex-1 grid-cols-3 gap-1">
                        <select
                          value={emdSelected}
                          onChange={(e) => setEmdSelected(e.target.value)}
                          className="standard-detail-input h-7 min-w-0 cursor-pointer px-1 text-[11px]"
                          title="읍면동"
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
                          className="standard-detail-input h-7 min-w-0 cursor-pointer px-1 text-[11px] disabled:cursor-not-allowed disabled:opacity-60"
                          title={emdSelected ? '리' : '읍면동을 먼저 선택하세요'}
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
                          className="standard-detail-input h-7 min-w-0 cursor-pointer px-1 text-[11px]"
                          title={domain === 'swl' ? '처리분구' : '급수블록'}
                          aria-label={domain === 'swl' ? '처리분구' : '급수블록'}
                        >
                          <option value="">{domain === 'swl' ? '처리분구' : '급수블록'}</option>
                          {supplyBlockOptions.map((opt) => (
                            <option key={opt.value} value={opt.value}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>
                    <DualRange
                      label="관로 연도"
                      unit=""
                      min={meta.yearMin}
                      max={meta.yearMax}
                      from={yearFrom}
                      to={yearTo}
                      onChange={(from, to) => {
                        setYearFrom(from)
                        setYearTo(to)
                      }}
                    />
                    <DualRange
                      label="관로 관경"
                      unit="mm"
                      min={meta.diameterMin}
                      max={meta.diameterMax}
                      from={diameterFrom}
                      to={diameterTo}
                      onChange={(from, to) => {
                        setDiameterFrom(from)
                        setDiameterTo(to)
                      }}
                    />
                    <div className="flex items-start gap-1">
                      <span className="standard-detail-hit-label w-[4.5rem] shrink-0 pt-0.5 text-foreground!">
                        관로 재질
                      </span>
                      <MaterialChoices
                        names={meta.materials}
                        selected={materials}
                        onToggle={toggleMaterial}
                      />
                    </div>
                    <div className="flex items-center gap-1">
                      <span className="standard-detail-hit-label w-[4.5rem] shrink-0 text-foreground!">통합검색</span>
                      <input
                        type="search"
                        value={keywordDraft}
                        onChange={(e) => {
                          const next = e.target.value
                          setKeywordDraft(next)
                          // type=search 우측 X(및 전부 삭제): 제어 입력에선 search 이벤트가 안 오는 경우 있음
                          // 통합검색만 빈 값 재적용 — 연도·관경·재질 등은 유지
                          if (next === '' && keyword !== '') {
                            setKeyword('')
                          }
                        }}
                        onKeyDown={(e) => {
                          if (e.key !== 'Enter') return
                          e.preventDefault()
                          setKeyword(e.currentTarget.value.trim())
                        }}
                        placeholder="통합검색 · Enter로 검색"
                        title="통합검색 · Enter로 검색"
                        aria-label="통합검색"
                        className="standard-detail-input h-7 min-w-0 flex-1 py-0 text-[11px]"
                      />
                      <button
                        type="button"
                        title="필터 초기화"
                        onClick={resetFilters}
                        className="standard-detail-action-btn inline-flex h-7 shrink-0 cursor-pointer items-center gap-0.5 px-1.5"
                      >
                        <RefreshCw className="h-3 w-3 shrink-0" strokeWidth={2} aria-hidden />
                        초기화
                      </button>
                    </div>
                    <label className="-mx-3 flex cursor-pointer items-center gap-1 border-t border-border px-3 pt-2 text-[11px] text-red-600">
                      <input
                        type="checkbox"
                        className="cursor-pointer"
                        checked={onlyInView}
                        onChange={(e) => setOnlyInView(e.target.checked)}
                      />
                      화면에 보이는 시설만 표시합니다
                    </label>
                  </div>
                </div>
              </div>
              <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
                <WtlNetworkMapStatus
                  mapSources={statusMapSources}
                  listFilter={statusListFilter}
                  filterMeta={meta}
                  domain={domain}
                  queryEnabled={statsQueryReady}
                  abortSignal={sessionSignal}
                  onInitialLoaded={handleStatsInitialLoaded}
                />
              </div>
            </div>
            {searchToolsBar}
          </div>
        </MapSideListPanel>
      </div>
      {resultOpen && (
        <div className="pointer-events-auto shrink-0">
          <MapSideListPanel
            width={resultWidth}
            minWidth={RESULT_MIN}
            maxWidth={RESULT_MAX}
            leftOffsetPx={leftOffsetPx + listWidth}
            onWidthChange={setResultWidth}
            contentClassName="overflow-hidden"
          >
            <div className="standard-panel-root">
              <div className="standard-panel-header">
                <button
                  type="button"
                  className="standard-detail-section-toggle"
                  title="시설목록 접기"
                  onClick={() => {
                    notifyTotalWidth(false)
                    setResultOpen(false)
                  }}
                >
                  <ChevronLeft className="standard-detail-section-chevron" />
                  <span className="standard-detail-section-toggle-label">시설목록</span>
                </button>
                <span className="text-[11px] text-muted-foreground">
                  {(listLoading || availableLayerKeys == null) &&
                  layerBoxes.length === 0
                    ? '조회 중…'
                    : listLoading || availableLayerKeys == null
                      ? `조회 중… · 레이어 ${layerBoxes.length} · 총 ${listCount.toLocaleString()}건`
                      : `레이어 ${layerBoxes.length} · 총 ${listCount.toLocaleString()}건`}
                </span>
              </div>
              {listError && (
                <p className="standard-detail-error mx-3 my-2 shrink-0">{listError}</p>
              )}
              <div className="standard-list-body">
                <div className="standard-list-scroll space-y-2 p-2">
                  {layerBoxes.length === 0 ? (
                    <p className="standard-table-empty">
                      {listLoading || availableLayerKeys == null
                        ? '조회 중…'
                        : '조회된 항목이 없습니다.'}
                    </p>
                  ) : (
                    <>
                    {layerBoxes.map((box) => {
                      void defineListTick
                      const resolved = resolveListColumns(box.items[0], box.geomKind)
                      const columns = resolved?.columns ?? []
                      const codesByField = resolved?.codesByField ?? {}
                      const page = box.page
                      const from = box.total === 0 ? 0 : (page - 1) * listPageSize + 1
                      const to = (page - 1) * listPageSize + box.items.length
                      const hasNext = page * listPageSize < box.total
                      const boxCollapsed = collapsedBoxKeys.has(box.key)
                      return (
                        <div
                          key={box.key}
                          className="overflow-hidden rounded border border-border bg-background"
                        >
                          <div
                            className={cn(
                              'flex min-w-0 items-center gap-1.5 bg-muted/50 px-2 py-1.5',
                              !boxCollapsed && 'border-b border-border'
                            )}
                          >
                            <WtlLayerMark
                              layerKey={box.layerKey}
                              sourceId={box.mapSources[0] ?? activeSourceId}
                              physicalTable={
                                physicalBySource[
                                  box.mapSources[0] ?? activeSourceId
                                ]?.[box.layerKey] ?? null
                              }
                            />
                            <span
                              className="min-w-0 truncate text-[11px] font-medium text-foreground"
                              title={dualTitle(
                                box.label,
                                resolveLayerEngName(
                                  box.layerKey,
                                  box.mapSources[0] ?? activeSourceId
                                ),
                                showFieldKeys
                              )}
                            >
                              {box.label}
                            </span>
                            <span className="standard-detail-hint shrink-0">
                              · {box.total.toLocaleString()}건
                            </span>
                            <button
                              type="button"
                              className="ml-auto inline-flex h-6 w-6 shrink-0 cursor-pointer items-center justify-center rounded text-muted-foreground hover:bg-muted hover:text-foreground"
                              title={boxCollapsed ? '펼치기' : '접기'}
                              aria-label={boxCollapsed ? '펼치기' : '접기'}
                              aria-expanded={!boxCollapsed}
                              onClick={() => {
                                setCollapsedBoxKeys((prev) => {
                                  const next = new Set(prev)
                                  if (next.has(box.key)) next.delete(box.key)
                                  else next.add(box.key)
                                  return next
                                })
                              }}
                            >
                              <ChevronDown
                                className={cn(
                                  'h-3.5 w-3.5 transition-transform',
                                  boxCollapsed && '-rotate-90'
                                )}
                                aria-hidden
                              />
                            </button>
                          </div>
                          {!boxCollapsed ? (
                            resolved == null ? (
                              <div className="standard-table-loading-cell">
                                <span className="inline-flex items-center justify-center gap-2">
                                  <Loader2 className="h-4 w-4 shrink-0 animate-spin" aria-hidden />
                                  불러오는 중…
                                </span>
                              </div>
                            ) : (
                            <>
                          <div
                            className="overflow-x-auto"
                                style={
                                  box.items.length >= LIST_PAGE_SIZE
                                    ? { minHeight: LIST_TABLE_MIN_HEIGHT_PX }
                                    : undefined
                                }
                          >
                            <table className="standard-list-table">
                              <thead className="standard-table-thead">
                                <tr>
                                  {columns.map((col) => (
                                    <th
                                      key={col.key}
                                      className="standard-table-th standard-table-th-left"
                                      title={listHeaderTitle(col, showFieldKeys)}
                                    >
                                      {col.label}
                                    </th>
                                  ))}
                                </tr>
                              </thead>
                              <tbody>
                                    {box.items.map((item, rowIdx) => (
                                  <tr
                                    key={item.id}
                                    className={cn(
                                      'standard-list-row',
                                          selected?.id === item.id &&
                                            'standard-list-row-selected',
                                          box.items.length >= LIST_PAGE_SIZE &&
                                            rowIdx === box.items.length - 1 &&
                                            'border-b-0'
                                        )}
                                        onClick={() => {
                                          void pickRow(item, {
                                            fly: !onlyInView,
                                            hitRows: [],
                                          })
                                        }}
                                  >
                                    {columns.map((col) => {
                                      const cell = listCellParts(
                                        item,
                                        col,
                                        codesByField,
                                        showFieldKeys
                                      )
                                      return (
                                        <td
                                          key={col.key}
                                          className="standard-table-td-compact"
                                          title={cell.title}
                                        >
                                          {cell.text}
                                        </td>
                                      )
                                    })}
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                          <div className="flex items-center justify-between gap-2 border-t border-border bg-muted/30 px-2 py-1.5">
                            <span className="text-[11px] text-muted-foreground">
                              {box.total === 0
                                ? '0건'
                                : `${from}–${to} / ${box.total.toLocaleString()}건`}
                            </span>
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                title="이전"
                                disabled={page <= 1 || listLoading}
                                className="cursor-pointer rounded border border-border bg-background px-2 py-0.5 text-[11px] text-muted-foreground hover:bg-muted/50 disabled:cursor-not-allowed disabled:opacity-50"
                                onClick={() => void goBoxPage(box, page - 1)}
                              >
                                이전
                              </button>
                              <span className="px-1.5 text-[11px] text-muted-foreground">
                                {page}페이지
                              </span>
                              <button
                                type="button"
                                title="다음"
                                disabled={!hasNext || listLoading}
                                className="cursor-pointer rounded border border-border bg-background px-2 py-0.5 text-[11px] text-muted-foreground hover:bg-muted/50 disabled:cursor-not-allowed disabled:opacity-50"
                                onClick={() => void goBoxPage(box, page + 1)}
                              >
                                다음
                              </button>
                            </div>
                          </div>
                            </>
                            )
                          ) : null}
                        </div>
                      )
                    })}
                    {listLoading ? (
                      <p className="standard-table-empty">나머지 시설 조회 중…</p>
                    ) : null}
                    </>
                  )}
                </div>
              </div>
            </div>
          </MapSideListPanel>
        </div>
      )}
      {(() => {
        const minimizedDockKeys: string[] = []
        if (commonDetail && commonDetailMinimized) {
          minimizedDockKeys.push('primary')
        }
        for (const kept of keptModals) {
          if (kept.minimized) minimizedDockKeys.push(kept.key)
        }
        const dockIndexOf = (key: string) =>
          Math.max(0, minimizedDockKeys.indexOf(key))
        const sectionDockIndex =
          section.panelOpen && sectionMinimized
            ? minimizedDockKeys.length
            : 0
        return (
          <>
            {commonDetail ? (
              <LayerClickDetailFloating
                key="wtl-network-map-detail"
                open
                startAsSimple
                placementAsTopLeft={commonDetail.placement === 'listCenter'}
                hits={(commonDetail.hitRows.length > 0
                  ? commonDetail.hitRows.map((r) =>
                      commonDetail.item && r.id === commonDetail.item.id
                        ? commonDetail.item
                        : r
                    )
                  : commonDetail.item
                    ? [commonDetail.item]
                    : []
                ).map(networkRowToLayerClickHit)}
                selected={
                  commonDetail.item
                    ? networkRowToLayerClickHit(commonDetail.item)
                    : null
                }
                minimized={commonDetailMinimized}
                onMinimizedChange={setCommonDetailMinimized}
                focusToken={0}
                anchorLeftPx={
                  commonDetail.anchor?.left ??
                  panelCenterLeftPx
                }
                anchorTopPx={
                  commonDetail.anchor?.top ??
                  Math.max(72, Math.round(viewportSize.h / 2 - 100))
                }
                viewportW={viewportSize.w}
                viewportH={viewportSize.h}
                dockIndex={dockIndexOf('primary')}
                dockLeftStartPx={dockLeftStartPx}
                writeSerEng="wtlNetworkMap"
                undergroundFacilityTableNames={(() => {
                  const s = new Set<string>()
                  const rows =
                    commonDetail.hitRows.length > 0
                      ? commonDetail.hitRows
                      : commonDetail.item
                        ? [commonDetail.item]
                        : []
                  for (const item of rows) {
                    for (const v of [
                      item.layerKey,
                      item.fieldsTable,
                      getWtlNetLayerDef(String(item.layerKey ?? ''))?.table,
                    ]) {
                      const t = String(v ?? '')
                        .trim()
                        .toLowerCase()
                      if (t) s.add(t)
                    }
                  }
                  return s
                })()}
                onSelectHit={(key) => {
                  const row = commonDetail.hitRows.find(
                    (r) => String(r.id) === key
                  )
                  if (!row) return
                  void (async () => {
                    let next: WtlNetworkRow = row
                    try {
                      const res = await call('', 'POST', {
                        service: 'wtlNetworkService',
                        action: 'getWtlNetworkDetail',
                        params: { id: row.id },
                      })
                      const fetched = (res?.data ?? res)?.row as
                        | WtlNetworkRow
                        | null
                        | undefined
                      next = fetched ?? row
                    } catch {
                      next = row
                    }
                    setCommonDetail((prev) =>
                      prev ? { ...prev, item: next } : prev
                    )
                    setSelected(next)
                  })()
                }}
                onBackToList={() => {
                  setCommonDetail((prev) =>
                    prev ? { ...prev, item: null } : prev
                  )
                  setSelected(null)
                }}
                onClose={() => {
                  setCommonDetail(null)
                  setCommonDetailMinimized(false)
                  setSelected(null)
                }}
                onDetach={(origin, hitKey) =>
                  detachKeepDetail(origin, hitKey)
                }
                onActivate={() => {
                  if (commonDetail.item) setSelected(commonDetail.item)
                  const map = mapContext?.mapInstanceRef?.current
                  if (map) claimMapLayerClickDetailHighlight(map, 'wtlNetwork')
                }}
                onSelectedUpdated={(hit) => {
                  const record: Record<string, unknown> = {
                    ...(hit.data ?? {}),
                  }
                  delete record.geom
                  const mergeRow = (row: WtlNetworkRow): WtlNetworkRow => ({
                    ...row,
                    record: {
                      ...(row.record && typeof row.record === 'object'
                        ? row.record
                        : {}),
                      ...record,
                    },
                  })
                  const id = hit.key
                  setCommonDetail((prev) =>
                    prev && prev.item && String(prev.item.id) === id
                      ? {
                          ...prev,
                          item: mergeRow(prev.item),
                          hitRows: prev.hitRows.map((r) =>
                            String(r.id) === id ? mergeRow(r) : r
                          ),
                        }
                      : prev
                  )
                  setBoxData((prev) => {
                    let changed = false
                    const out: Record<string, LayerBoxData> = {}
                    for (const [key, data] of Object.entries(prev)) {
                      const idx = data.rows.findIndex(
                        (r) => String(r.id) === id
                      )
                      if (idx < 0) {
                        out[key] = data
                        continue
                      }
                      changed = true
                      const rows = data.rows.slice()
                      rows[idx] = mergeRow(rows[idx])
                      out[key] = { ...data, rows }
                    }
                    return changed ? out : prev
                  })
                }}
                onNavigateToHit={(hit) => {
                  const row = layerClickHitToNetworkRow(hit)
                  setCommonDetail((prev) =>
                    prev
                      ? {
                          ...prev,
                          item: row,
                          hitRows: [row],
                        }
                      : {
                          item: row,
                          hitRows: [row],
                          placement: 'listCenter',
                          anchor: null,
                        }
                  )
                  setSelected(row)
                  setCommonDetailMinimized(false)
                }}
              />
            ) : null}
            {keptModals.map((kept) => {
              if (kept.hits.length === 0) return null
              const selected = kept.selectedKey
                ? kept.hits.find((h) => h.key === kept.selectedKey) ?? null
                : null
              return (
                <LayerClickDetailFloating
                  key={kept.key}
                  open
                  kept
                  startAsSimple
                  placementAsTopLeft
                  hits={kept.hits}
                  selected={selected}
                  minimized={kept.minimized}
                  onMinimizedChange={(next) =>
                    setKeepDetailMinimized(kept.key, next)
                  }
                  focusToken={kept.focusToken}
                  anchorLeftPx={
                    kept.anchor?.left ?? panelCenterLeftPx
                  }
                  anchorTopPx={
                    kept.anchor?.top ??
                    Math.max(72, Math.round(viewportSize.h / 2 - 100))
                  }
                  viewportW={viewportSize.w}
                  viewportH={viewportSize.h}
                  dockIndex={dockIndexOf(kept.key)}
                  dockLeftStartPx={dockLeftStartPx}
                  undergroundFacilityTableNames={undergroundTablesFromHits(
                    kept.hits
                  )}
                  onSelectHit={(hitKey) =>
                    selectKeepDetailHit(kept.key, hitKey)
                  }
                  onBackToList={() => backKeepDetailToList(kept.key)}
                  onClose={() => closeKeepDetail(kept.key)}
                />
              )
            })}
            <WtlNetworkSectionDrawGuide
              open={section.modePickerOpen || section.drawing}
              drawMode={section.drawMode}
              drawing={section.drawing}
              pendingReady={section.pendingReady}
              canUndoLast={section.canUndoLast}
              message={section.guideMessage}
              onChoose={section.chooseDrawMode}
              onUndoLast={section.undoLastVertex}
              onApply={section.applyPendingLine}
              onRespecify={section.respecifyCutLine}
              onCancel={section.cancelDraw}
            />
            <WtlNetworkSectionPanel
              open={section.panelOpen}
              tab={section.tab}
              onTabChange={section.setTab}
              lineReady={section.lineReady}
              loading={section.loading}
              error={section.error}
              ground={section.ground}
              groundMin={section.groundMin}
              groundMax={section.groundMax}
              features={section.features}
              totalLengthM={section.totalLengthM}
              lineLonLat={section.lineLonLat}
              line3857={section.line3857}
              enabledKeys={section.enabledKeys}
              sectionQueryPlan={section.sectionQueryPlan}
              supplyAreaLines={section.supplyAreaLines}
              supplyAreaBands={section.supplyAreaBands}
              supplyElevComposition={section.supplyElevComposition}
              minimized={sectionMinimized}
              pinPosition={
                section.panelOpen && sectionMinimized
                  ? computeMapDetailDockPin({
                      dockIndex: sectionDockIndex,
                      dockLeftStart: dockLeftStartPx,
                      viewportW: viewportSize.w,
                      viewportH: viewportSize.h,
                    })
                  : null
              }
              onMinimizedChange={setSectionMinimized}
              onClose={section.closePanel}
              onRedraw={section.redrawSection}
              onLegendItemSelect={(item) => {
                const id = String(item.networkId ?? '').trim()
                if (!id) return
                sectionLegendSelectionRef.current = true
                void pickRow(
                  {
                    id,
                    layerKey:
                      String(item.layerKey ?? '').trim() ||
                      id.split(':')[0] ||
                      '',
                    geomKind: item.kind === 'point' ? 'point' : 'line',
                    name: item.label,
                    diameter: '',
                    material: '',
                    length: '',
                    year: '',
                    status: '',
                    hjd: '',
                    attrs: [],
                  },
                  { openDetail: false }
                )
              }}
              onLegendHighlightClear={() => {
                sectionLegendSelectionRef.current = false
                setSelected(null)
              }}
            />
          </>
        )
      })()}

      <SecurityPledgeModal
        open={shpPledgeOpen}
        onOpenChange={(open) => {
          setShpPledgeOpen(open)
          if (!open) {
            setShpPledgeBody(null)
            setShpPledgeMediaLabel(undefined)
          }
        }}
        tableKorName={shpPledgeKor}
        mediaLabel={shpPledgeMediaLabel}
        onSubmit={async (pledgeName, ctx) => {
          if (!shpPledgeBody) return { success: false, error: '대상 없음' }
          setShpExporting(true)
          try {
            ctx.onProgress({
              done: 0,
              total: countWtlNetworkExportItems(shpPledgeBody),
            })
            const submitOnce = async (
              body: Record<string, unknown>
            ): Promise<{
              success: boolean
              error?: string
              code?: string
              warning?: string | null
              fileGroupKey?: number
            }> => {
              ctx.onProgress({
                done: 0,
                total: countWtlNetworkExportItems(body),
              })
              const result = await postDataRequestJson(
                '/api/data-request/submit-wtl-network-shp',
                {
                  ...body,
                  pledgeName,
                  tableKorName: shpPledgeKor,
                  cancelId: ctx.cancelId,
                },
                {
                  onProgress: ctx.onProgress,
                  signal: ctx.signal,
                  disconnectSignal: ctx.disconnectSignal,
                  cancelId: ctx.cancelId,
                  keepConnectionOnCancel: true,
                }
              )
              if (
                !result.success &&
                (result.code === 'DIGITAL_MAP_EMPTY' ||
                  String(result.error ?? '').includes('겹치는 수치지형도가 없습니다'))
              ) {
                const askedDm =
                  Boolean(body.includeDigitalMap) ||
                  (Array.isArray(body.digitalMapFolders) &&
                    body.digitalMapFolders.length > 0)
                const hasOther =
                  (Array.isArray(body.layerKeys) && body.layerKeys.length > 0) ||
                  Boolean(body.includeBackgroundImage) ||
                  (Array.isArray(body.backgroundAerialIds) &&
                    body.backgroundAerialIds.length > 0)
                if (askedDm && hasOther) {
                  const ok = window.confirm(
                    `${result.error}\n\n수치지형도를 제외하고 관망·배경만 요청할까요?`
                  )
                  if (!ok) return result
                  return submitOnce({
                    ...body,
                    includeDigitalMap: false,
                    digitalMapFolders: [],
                  })
                }
              }
              return result
            }
            return await submitOnce(shpPledgeBody)
          } finally {
            setShpExporting(false)
          }
        }}
      />
    </>
  )
}

/** 다건 select option — POINT → LINE → POLYGON */
/** tables.json define_table_shp_type — POINT → LINE → POLYGON */
function networkHitShpRank(shpOrKind: string | undefined): number {
  const k = String(shpOrKind ?? '')
    .trim()
    .toUpperCase()
  if (k === 'POINT' || k === 'MULTIPOINT') return 0
  if (k === 'LINE' || k === 'LINESTRING' || k === 'MULTILINESTRING') return 1
  if (
    k === 'POLYGON' ||
    k === 'MULTIPOLYGON' ||
    k === 'AREA' ||
    k === 'SURFACE'
  ) {
    return 2
  }
  const low = k.toLowerCase()
  if (low === 'point') return 0
  if (low === 'line') return 1
  if (low === 'area' || low === 'polygon') return 2
  return 9
}

type NetworkHitSortMeta = { shpRank: number; idx: number }

const NETWORK_HIT_SORT_META = (() => {
  const map = new Map<string, NetworkHitSortMeta>()
  const rows = (
    Array.isArray(tablesJson) ? tablesJson : []
  ) as {
    define_table_name?: string
    define_table_shp_type?: string
    define_table_idx?: string | number
  }[]
  for (const row of rows) {
    const name = String(row.define_table_name ?? '')
      .trim()
      .toLowerCase()
    if (!name || map.has(name)) continue
    const idxRaw = parseInt(String(row.define_table_idx ?? ''), 10)
    map.set(name, {
      shpRank: networkHitShpRank(row.define_table_shp_type),
      idx: Number.isFinite(idxRaw) ? idxRaw : 999999,
    })
  }
  return map
})()

function networkHitSortMeta(row: WtlNetworkRow): NetworkHitSortMeta {
  const def = getWtlNetLayerDef(String(row.layerKey ?? ''))
  const candidates = [
    row.layerKey,
    def?.defineTable,
    row.fieldsTable,
    def?.table,
  ]
  for (const c of candidates) {
    const key = String(c ?? '')
      .trim()
      .toLowerCase()
    if (!key) continue
    const meta = NETWORK_HIT_SORT_META.get(key)
    if (meta) return meta
  }
  const geomType = row.geom?.type
  let fallbackShp = String(row.geomKind ?? '')
  if (geomType === 'Point' || geomType === 'MultiPoint') fallbackShp = 'POINT'
  else if (geomType === 'LineString' || geomType === 'MultiLineString') {
    fallbackShp = 'LINE'
  } else if (geomType === 'Polygon' || geomType === 'MultiPolygon') {
    fallbackShp = 'POLYGON'
  }
  return { shpRank: networkHitShpRank(fallbackShp), idx: 999999 }
}

/** 다중 선택 options — shp_type(POINT→LINE→POLYGON) 후 define_table_idx */
function sortNetworkHitRows(rows: WtlNetworkRow[]): WtlNetworkRow[] {
  if (rows.length < 2) return rows
  return rows.slice().sort((a, b) => {
    const ma = networkHitSortMeta(a)
    const mb = networkHitSortMeta(b)
    return ma.shpRank - mb.shpRank || ma.idx - mb.idx
  })
}
