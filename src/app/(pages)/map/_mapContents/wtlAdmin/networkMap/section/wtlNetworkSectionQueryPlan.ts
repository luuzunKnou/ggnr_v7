import { isWtlLineLayerKind, isWtlPointLayerKind } from '@/lib/wtlLayerShapeDefs'
import {
  collectOnLayerGroups,
  listLinePointTablesInLayerGroup,
  logicalSectionCatalogTable,
  resolveVisibleGroupsForWord,
  sectionLegendGroupOfLayerKey,
  sectionLegendPhysicalQueryTable,
  tableAllowedByOnLayers,
} from '@/lib/sectionLegendLayerGroups'
import {
  getWtlNetLayerDef,
  type WtlNetLayerKey,
} from '../wtlNetworkLayerCatalog'
import { getWtlNetPhysicalTable } from '../wtlNetworkMapSources'

export type SectionLegendQueryPlan = {
  lineTables: string[]
  pointTables: string[]
  supplyAreaTables: string[]
  /** 지정 단어 그룹이 모두 꺼져 조회한 테이블 — 분할 키 필터 없이 전부 표시 */
  unrestrictedTables: string[]
}

const SUPPLY_AREA_BASES = [
  'wtl_wtsa_as',
  'wtl_wtssa_as',
  'wtl_wtsba_as',
  'swl_aodp_as',
  'swl_dodp_as',
  'swl_aodr_as',
  'swl_dodr_as',
  'swl_pipe_as',
  'swl_bssb_as',
]

function isSupplyAreaTable(table: string): boolean {
  const t = table.toLowerCase()
  return SUPPLY_AREA_BASES.some((base) => t === base || t.endsWith(`_${base}`))
}

function addLineOrPoint(
  table: string,
  lineTables: Set<string>,
  pointTables: Set<string>
) {
  const raw = String(table ?? '')
    .trim()
    .toLowerCase()
  if (!raw) return
  const t = sectionLegendPhysicalQueryTable(raw) || raw
  if (isWtlLineLayerKind(t) || isWtlLineLayerKind(logicalSectionCatalogTable(t))) {
    lineTables.add(t)
    return
  }
  if (isWtlPointLayerKind(t) || isWtlPointLayerKind(logicalSectionCatalogTable(t))) {
    pointTables.add(t)
  }
}

/** 선택 출처의 물리 테이블. 매핑이 없으면 논리 테이블 */
function physicalTablesForKey(
  key: string,
  logical: string,
  sourceIds: readonly string[]
): string[] {
  const out = new Set<string>()
  for (const sid of sourceIds) {
    const phys =
      getWtlNetPhysicalTable(key, sid) || getWtlNetPhysicalTable(logical, sid)
    if (phys) out.add(phys.toLowerCase())
  }
  if (!out.size && logical) out.add(logical.toLowerCase())
  return [...out]
}

/** 관망 키·지하시설물 표시명 → 켜진 물리 테이블 */
export function collectOnSectionTables(opts: {
  enabledKeys: Iterable<string>
  visibleLayerNames?: Iterable<string>
  sourceIds?: Iterable<string>
}): Set<string> {
  const out = new Set<string>()
  const sourceIds = [...(opts.sourceIds ?? [])]
    .map((s) => String(s ?? '').trim())
    .filter(Boolean)
  for (const raw of opts.enabledKeys) {
    const key = String(raw ?? '').trim()
    if (!key) continue
    const def = getWtlNetLayerDef(key as WtlNetLayerKey)
    const logical = String(def?.table || key).toLowerCase()
    for (const t of physicalTablesForKey(key, logical, sourceIds)) out.add(t)
  }
  for (const raw of opts.visibleLayerNames ?? []) {
    const name = String(raw ?? '')
      .trim()
      .toLowerCase()
    if (name) out.add(name)
  }
  return out
}

function resolveEnabledQueryTables(enabledKeys: Iterable<string>, sourceIds: string[]) {
  const lineTables = new Set<string>()
  const pointTables = new Set<string>()
  const supplyAreaTables = new Set<string>()
  for (const key of enabledKeys) {
    const def = getWtlNetLayerDef(key as WtlNetLayerKey)
    if (!def?.table) continue
    const physicals = physicalTablesForKey(key, def.table, sourceIds)
    if (def.geomKind === 'line') {
      for (const t of physicals) addLineOrPoint(t, lineTables, pointTables)
    } else if (def.geomKind === 'point') {
      for (const t of physicals) addLineOrPoint(t, lineTables, pointTables)
    } else if (def.geomKind === 'area') {
      for (const t of physicals) {
        if (isSupplyAreaTable(t)) supplyAreaTables.add(t)
      }
    }
  }
  return { lineTables, pointTables, supplyAreaTables }
}

export function buildSectionLegendQueryPlan(opts: {
  enabledKeys: Iterable<string>
  visibleLayerNames?: Iterable<string>
  sourceIds?: Iterable<string>
  runtimeWords: readonly string[]
}): SectionLegendQueryPlan {
  const sourceIds = [...(opts.sourceIds ?? [])]
    .map((s) => String(s ?? '').trim())
    .filter(Boolean)
  const enabled = resolveEnabledQueryTables(opts.enabledKeys, sourceIds)
  const lineTables = new Set(enabled.lineTables)
  const pointTables = new Set(enabled.pointTables)
  const supplyAreaTables = new Set(enabled.supplyAreaTables)
  const unrestricted = new Set<string>()

  const onTables = collectOnSectionTables({
    enabledKeys: opts.enabledKeys,
    visibleLayerNames: opts.visibleLayerNames,
    sourceIds,
  })
  const onGroups = collectOnLayerGroups(onTables)

  for (const word of opts.runtimeWords) {
    const { groups, anyOn } = resolveVisibleGroupsForWord(word, onGroups)
    for (const group of groups) {
      const listed = listLinePointTablesInLayerGroup(group)
      if (anyOn) {
        for (const t of listed.lineTables) {
          if (tableAllowedByOnLayers(t, onTables)) {
            addLineOrPoint(t, lineTables, pointTables)
          }
        }
        for (const t of listed.pointTables) {
          if (tableAllowedByOnLayers(t, onTables)) {
            addLineOrPoint(t, lineTables, pointTables)
          }
        }
      } else {
        for (const t of listed.lineTables) {
          addLineOrPoint(t, lineTables, pointTables)
          unrestricted.add(sectionLegendPhysicalQueryTable(t) || t)
        }
        for (const t of listed.pointTables) {
          addLineOrPoint(t, lineTables, pointTables)
          unrestricted.add(sectionLegendPhysicalQueryTable(t) || t)
        }
      }
    }
  }

  return {
    lineTables: [...lineTables],
    pointTables: [...pointTables],
    supplyAreaTables: [...supplyAreaTables],
    unrestrictedTables: [...unrestricted],
  }
}

export function isUnrestrictedSectionTable(
  table: string,
  unrestrictedTables: ReadonlySet<string>
): boolean {
  const t = String(table ?? '')
    .trim()
    .toLowerCase()
  if (!t) return false
  if (unrestrictedTables.has(t)) return true
  const logical = logicalSectionCatalogTable(t)
  if (unrestrictedTables.has(logical)) return true
  for (const u of unrestrictedTables) {
    if (logicalSectionCatalogTable(u) === logical) return true
  }
  return false
}

export function sectionFeatureLayerGroup(
  layerKey: string | undefined,
  table: string | undefined
): string {
  const physical = String(table ?? '')
    .trim()
    .toLowerCase()
  const logical = logicalSectionCatalogTable(physical)
  // 대진 등 물리 테이블이면 논리 키(wtl_*) 그룹보다 실제 출처 그룹을 쓴다.
  if (physical && logical && logical !== physical) {
    return (
      sectionLegendGroupOfLayerKey(physical) ||
      sectionLegendGroupOfLayerKey(layerKey ?? '')
    )
  }
  return (
    sectionLegendGroupOfLayerKey(layerKey ?? '') ||
    sectionLegendGroupOfLayerKey(table ?? '')
  )
}
