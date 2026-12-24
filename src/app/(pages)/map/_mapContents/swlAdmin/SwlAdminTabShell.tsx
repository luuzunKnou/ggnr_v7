'use client'

import { useEffect, useMemo, useState } from 'react'
import { call } from '@/lib/api'
import {
  WtlFacilityShell,
  type WtlFacilityShellCatalog,
} from '../wtlAdmin/facility/WtlFacilityShell'
import {
  facilityTabLabel,
  listAllFacilityUndergroundTableNames,
  listFacilityGroupOptions,
} from '../wtlAdmin/facility/wtlFacilityCatalog'
import { swlMockTableKor } from '@/lib/swlMock/facilityMock'
import {
  SWL_EQUIP_PLANTS,
  SWL_EQUIP_SYS_ORDER,
  swlEquipSysOfTable,
  swlPlantFullName,
} from '@/lib/swlMock/assetMock'
import { SWL_SYSTEM_VALUES } from './swlSystemBadge'
import { NetworkLayerMark, type NetworkLayerGeomKind } from '@/app/(pages)/map/_mapComponents/NetworkLayerMark'
import tablesJson from '@/config/defineLayer/tables.json'
import type { WtlFacilityListColumnStyle } from '../wtlAdmin/facility/WtlFacilityListView'

/** 하수맨홀 목록 위 계통 칩 (#4155) */
const MANHOLE_FILTER = { field: '계통', label: '계통', options: SWL_SYSTEM_VALUES }
/** 하수맨홀 목록 칸 — 상태·관리기관·읍면동은 상세에만 (#4157 #4158) */
/** 칸 순서: 계통·설치일자·맨홀종류·재질 (#4159) */
const MANHOLE_LIST_FIELDS = ['계통', '설치일자', '맨홀종류', '재질'] as const
/**
 * 설비관리 소속시설 선택 — 목록 속성 '소속시설'(시설 정식 이름) 값으로 거름. 종류 탭을 바꿔도 유지, 초기화로 해제.
 * 선택 상자는 시설 종류별로 묶음(지금은 하수처리장만). 펌프장·맨홀펌프장 설비가 들어오면 묶음을 추가.
 * 실제 DB 연동 시 설비 테이블마다 소속 시설 칸(시설 테이블 + 관리번호)이 있어야 함
 */
const EQUIP_PLANT_NAMES = SWL_EQUIP_PLANTS.map((p) => swlPlantFullName(p.name))
const EQUIP_OWNER_FILTER = {
  field: '소속시설',
  label: '소속시설',
  options: EQUIP_PLANT_NAMES,
  optionGroups: [{ label: '하수처리장', options: EQUIP_PLANT_NAMES }],
  display: 'select',
} as const
/** 시설·설비관리 위치 필터 — 참조 고정(카탈로그 memo가 매번 바뀌지 않도록) */
const LOCATION_FILTER = { supplyBlock: false } as const
/** 설비관리 탭 1단 — 시설 구분(하수도설계기준 편) → 설비 종류 */
const EQUIP_TAB_GROUP = { label: '시설구분', of: swlEquipSysOfTable, order: SWL_EQUIP_SYS_ORDER }
/** 시설 구분 순서대로 탭을 세움 (같은 구분 안에서는 원래 순서) — 처음 열 때 첫 구분의 첫 종류가 골라지도록 */
function sortBySys(tabs: string[]): string[] {
  const rank = (t: string) => {
    const i = (SWL_EQUIP_SYS_ORDER as readonly string[]).indexOf(swlEquipSysOfTable(t) ?? '')
    return i < 0 ? SWL_EQUIP_SYS_ORDER.length : i
  }
  return tabs
    .map((t, i) => ({ t, i }))
    .sort((a, b) => rank(a.t) - rank(b.t) || a.i - b.i)
    .map((x) => x.t)
}
/** 시설관리 목록에서 뺄 칸 — 상세에는 그대로 */
const FACILITY_LIST_HIDDEN = [
  '소재지',
  // 실제 DB 필드명 (swl_dran_ps 등) — 처리구역면적·설계유입수·설계유출수·name·비고
  'adp_ara',
  'adp_siz',
  'qw1_exp',
  'qw2_exp',
  'drn_sb1',
  'drn_sb2',
  'name',
  'remark',
  // 목업 필드명
  '처리구역면적',
  '설계유입수',
  '설계유출수',
  '비고',
] as const
/** 시설관리 목록 칸 너비·정렬 — 머리글 이름(괄호·공백 뺌)으로 고름. 실제 테이블·목업 이름이 달라 둘 다 */
const FACILITY_LIST_COLUMNS: Record<string, WtlFacilityListColumnStyle> = {
  '행정읍/면/동': { width: 85, align: 'center' },
  읍면동: { width: 80, align: 'center' },
  부지면적: { width: 90, align: 'right' },
  하수처리방식: { width: 90, align: 'center' },
  설치일자: { width: 90, align: 'left' },
  토구용도: { width: 80, align: 'center' },
  토구표고: { align: 'right' },
  역사이펀연장: { align: 'right' },
  stp_hsl: { align: 'right' },
  // 하수처리장명은 너비를 주지 않아 남는 폭을 모두 씀
}
/** 시설관리 테이블별 목록 칸 (실제 DB 필드명, 이 순서대로). 없는 테이블은 정의의 show_list 대로 */
const FACILITY_LIST_FIELD_ORDER: Record<string, readonly string[]> = {
  // 칸 순서 규칙: 이름 → 읍면동 → 분류(용도·형태·방식) → 주요 수치 → 설치일자
  // 관리번호는 칸 없이 기본 정렬(defaultSortField)로만
  // 하수처리장명·읍면동·하수처리방식·부지면적·설치일자
  swl_dran_ps: ['DRN_NAM', 'HJD_CDE', 'SBB_CDE', 'gai_ara', 'IST_YMD'],
  // 하수펌프장명·읍면동·펌프장용도·stp_hsl·설치일자
  swl_pump_ps: ['PMP_NAM', 'HJD_CDE', 'SBE_CDE', 'stp_hsl', 'IST_YMD'],
  // 방류천명·읍면동·토구용도·토구표고·설치일자
  swl_spew_ps: ['RIV_NAM', 'HJD_CDE', 'VMT_CDE', 'SPW_HSL', 'IST_YMD'],
  // 읍면동·우수토실형태·맨홀존재여부·월류턱높이·설치일자
  swl_clay_ps: ['HJD_CDE', 'FOR_CDE', 'MAH_CDE', 'WOL_HIT', 'IST_YMD'],
  // 읍면동·역사이펀형태·역사이펀용도·역사이펀연장·설치일자
  swl_rsph_ps: ['HJD_CDE', 'FOR_CDE', 'SBA_CDE', 'SPH_LEN', 'IST_YMD'],
  // 읍면동·환기구재질·흡출기재질·환기구구경·설치일자
  swl_vent_ps: ['hjd_cde', 'mop_cde', 'hmp_cde', 'vnt_dip', 'ist_ymd'],
}
function facilityListFieldOrder(tableName: string): readonly string[] | undefined {
  return FACILITY_LIST_FIELD_ORDER[tableName]
}
/** 필드명(소문자)으로 고르는 칸 — 한글명이 서버 정의에서 달라도 맞도록. 머리글 이름 설정보다 먼저 */
const FACILITY_LIST_COLUMNS_BY_FIELD: Record<string, WtlFacilityListColumnStyle> = {
  hjd_cde: { width: 80, align: 'center' },
  // 우수토실 — 형태·맨홀존재여부 가운데, 월류턱높이 오른쪽
  mah_cde: { align: 'center' },
  wol_hit: { align: 'right' },
}
/** 테이블마다 뜻이 다른 필드명 (for_cde 등) — 'table.field' 로 */
const FACILITY_LIST_COLUMNS_BY_TABLE_FIELD: Record<string, WtlFacilityListColumnStyle> = {
  'swl_clay_ps.for_cde': { align: 'center' },
  // 역사이펀 — 형태·용도 가운데
  'swl_rsph_ps.for_cde': { align: 'center' },
  'swl_rsph_ps.sba_cde': { align: 'center' },
  // 환기구 — 구경 오른쪽
  'swl_vent_ps.vnt_dip': { align: 'right' },
}
function facilityListColumnStyle(
  label: string,
  key: string,
  tableName: string
): WtlFacilityListColumnStyle | undefined {
  const field = String(key ?? '').trim().toLowerCase()
  const byTable = FACILITY_LIST_COLUMNS_BY_TABLE_FIELD[`${tableName}.${field}`]
  if (byTable) return byTable
  const byField = FACILITY_LIST_COLUMNS_BY_FIELD[field]
  if (byField) return byField
  const name = String(label ?? '')
    .replace(/\(.*?\)/g, '')
    .replace(/\s+/g, '')
  return FACILITY_LIST_COLUMNS[name]
}

/** 시설관리 탭 버튼 앞 범례 — 테이블 도형 종류(tables.json)에 맞춰 GeoServer 스타일(테이블 이름과 같음)로 그림 */
function facilityTabGeomKind(table: string): NetworkLayerGeomKind {
  const row = (Array.isArray(tablesJson) ? tablesJson : []).find(
    (r: { define_table_name?: string }) => String(r.define_table_name ?? '').toLowerCase() === table.toLowerCase()
  ) as { define_table_shp_type?: string } | undefined
  const shp = String(row?.define_table_shp_type ?? '').toUpperCase()
  if (shp.includes('LINE')) return 'line'
  if (shp.includes('POLYGON')) return 'area'
  return 'point'
}
function facilityTabMark(table: string) {
  return <NetworkLayerMark styleName={table.toLowerCase()} geomKind={facilityTabGeomKind(table)} />
}
/** tables.json에 없는 목업 테이블(설비관리 처리장 설비 26종)은 목업 이름으로 */
function swlTabLabel(name: string): string {
  const kor = swlMockTableKor(name)
  const base = facilityTabLabel(name)
  return kor && (!base || base === String(name ?? '').trim()) ? kor : base
}

/** adminTabs.json 의 하수행정 탭 키 */
export type SwlAdminTabKey = 'swlNetwork' | 'swlFacility' | 'swlEquipment' | 'swlManhole' | 'swlDrainage'

type Props = {
  leftOffsetPx: number
  onTotalWidthChange: (width: number) => void
  onClose: () => void
  tabKey: SwlAdminTabKey
  title: string
  /** 목록 대상 이름 (빈 화면 문구용: 관로·시설·배수설비) */
  noun: string
}

/** 하수행정 목록 화면 — 상수 시설관리 셸을 하수 테이블 탭으로 재사용 */
export function SwlAdminTabShell({ tabKey, title, noun, ...props }: Props) {
  const [tabs, setTabs] = useState<string[]>([])
  const [enabledTabs, setEnabledTabs] = useState<string[]>([])
  const [tabsLoading, setTabsLoading] = useState(true)

  useEffect(() => {
    let cancelled = false
    setTabsLoading(true)
    void call('', 'POST', {
      service: 'wtlFacilityService',
      action: 'listAdminTabs',
      params: { key: tabKey },
    })
      .then((res) => {
        if (cancelled) return
        const data = res?.data ?? res
        const next = Array.isArray(data?.tabs)
          ? data.tabs.map((t: unknown) => String(t ?? '').trim()).filter(Boolean)
          : []
        const enabled = Array.isArray(data?.enabledTabs)
          ? data.enabledTabs.map((t: unknown) => String(t ?? '').trim()).filter(Boolean)
          : []
        setTabs((prev) => (prev.join('\0') === next.join('\0') ? prev : next))
        setEnabledTabs((prev) => (prev.join('\0') === enabled.join('\0') ? prev : enabled))
      })
      .catch(() => {
        if (!cancelled) {
          setTabs((prev) => (prev.length === 0 ? prev : []))
          setEnabledTabs((prev) => (prev.length === 0 ? prev : []))
        }
      })
      .finally(() => {
        if (!cancelled) setTabsLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [tabKey])

  const enabledSet = useMemo(() => new Set(enabledTabs), [enabledTabs])

  const catalog = useMemo<WtlFacilityShellCatalog>(
    () => ({
      tabs: tabKey === 'swlEquipment' ? sortBySys(tabs) : tabs,
      tabGroup: tabKey === 'swlEquipment' ? EQUIP_TAB_GROUP : undefined,
      // 위치(읍면동·리)·구역설정 — 상수 설비관리와 같은 필터, 급수블록은 상수 전용이라 뺌
      locationFilter:
        tabKey === 'swlFacility' || tabKey === 'swlEquipment' ? LOCATION_FILTER : undefined,
      isTabEnabled: (name: string) => enabledSet.has(String(name ?? '').trim()),
      listGroupOptions: listFacilityGroupOptions,
      listUndergroundTableNames: () => listAllFacilityUndergroundTableNames(tabs),
      tabLabel: swlTabLabel,
      tabsLoading,
      emptyNoTab: `활성화된 ${noun} 레이어가 없습니다.`,
      emptyNoLayer: `선택한 탭에 등록된 ${noun} 레이어가 없습니다.`,
      emptyNoQuery: `${noun}을(를) 조회할 수 없습니다.`,
      valueFilter:
        tabKey === 'swlManhole'
          ? MANHOLE_FILTER
          : tabKey === 'swlEquipment'
            ? EQUIP_OWNER_FILTER
            : undefined,
      listFieldNames: tabKey === 'swlManhole' ? MANHOLE_LIST_FIELDS : undefined,
      listHiddenFieldNames: tabKey === 'swlFacility' ? FACILITY_LIST_HIDDEN : undefined,
      listColumnStyle: tabKey === 'swlFacility' ? facilityListColumnStyle : undefined,
      listHeaderAlign: tabKey === 'swlFacility' ? 'center' : undefined,
      listFieldOrder: tabKey === 'swlFacility' ? facilityListFieldOrder : undefined,
      // 시설관리 목록 기본 정렬 — 관리번호 오름차순 (서버가 대소문자 맞춰 칸을 찾음)
      defaultSortField: tabKey === 'swlFacility' ? 'ftr_idn' : undefined,
      viewFilter: tabKey === 'swlManhole' || tabKey === 'swlDrainage',
      hideGroupSelect: true,
      compactTabs: tabKey === 'swlFacility',
      tabMark: tabKey === 'swlFacility' ? facilityTabMark : undefined,
      detailDefaultWidth: tabKey === 'swlFacility' ? 585 : undefined,
      detailMinWidth: tabKey === 'swlFacility' ? 420 : undefined,
    }),
    [enabledSet, tabs, tabsLoading, noun, tabKey]
  )

  return <WtlFacilityShell {...props} title={title} catalog={catalog} layerGroupsMode="facility" />
}
