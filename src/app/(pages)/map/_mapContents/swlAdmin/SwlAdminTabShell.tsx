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
import { SWL_SYSTEM_VALUES } from './swlSystemBadge'

/** 하수맨홀 목록 위 계통 칩 (#4155) */
const MANHOLE_FILTER = { field: '계통', label: '계통', options: SWL_SYSTEM_VALUES }
/** 하수맨홀 목록 칸 — 상태·관리기관·읍면동은 상세에만 (#4157 #4158) */
/** 칸 순서: 계통·설치일자·맨홀종류·재질 (#4159) */
const MANHOLE_LIST_FIELDS = ['계통', '설치일자', '맨홀종류', '재질'] as const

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
      tabs,
      isTabEnabled: (name: string) => enabledSet.has(String(name ?? '').trim()),
      listGroupOptions: listFacilityGroupOptions,
      listUndergroundTableNames: () => listAllFacilityUndergroundTableNames(tabs),
      tabLabel: swlTabLabel,
      tabsLoading,
      emptyNoTab: `활성화된 ${noun} 레이어가 없습니다.`,
      emptyNoLayer: `선택한 탭에 등록된 ${noun} 레이어가 없습니다.`,
      emptyNoQuery: `${noun}을(를) 조회할 수 없습니다.`,
      valueFilter: tabKey === 'swlManhole' ? MANHOLE_FILTER : undefined,
      listFieldNames: tabKey === 'swlManhole' ? MANHOLE_LIST_FIELDS : undefined,
      viewFilter: tabKey === 'swlManhole' || tabKey === 'swlDrainage',
      hideGroupSelect: true,
    }),
    [enabledSet, tabs, tabsLoading, noun, tabKey]
  )

  return <WtlFacilityShell {...props} title={title} catalog={catalog} layerGroupsMode="facility" />
}
