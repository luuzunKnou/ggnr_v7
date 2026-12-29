/**
 * 단면도 데이터 범례 — runtime 지정 레이어 그룹.
 * 완전 일치 / 접두(LIKE) 판정과 tables.json 그룹·도형 조회.
 */

import tablesJson from '@/config/defineLayer/tables.json'

type TablesJsonRow = {
  define_table_name?: string
  define_table_kor_name?: string
  define_table_group?: string
  define_table_shp_type?: string
  define_table_parents_layer?: string
}

const TABLES_ROWS = (Array.isArray(tablesJson) ? tablesJson : []) as TablesJsonRow[]

const ROW_BY_TABLE = new Map<string, TablesJsonRow>()
const GROUPS = new Set<string>()
for (const row of TABLES_ROWS) {
  const name = String(row.define_table_name ?? '')
    .trim()
    .toLowerCase()
  if (!name) continue
  ROW_BY_TABLE.set(name, row)
  const group = String(row.define_table_group ?? '').trim()
  if (group) GROUPS.add(group)
}

export function parseSectionLegendLayerGroups(raw: string | undefined | null): string[] {
  return String(raw ?? '')
    .split(',')
    .map((g) => g.trim())
    .filter(Boolean)
}

export function sectionLegendRowOfTable(table: string): TablesJsonRow | null {
  const name = String(table ?? '')
    .trim()
    .toLowerCase()
  if (!name) return null
  return ROW_BY_TABLE.get(name) ?? null
}

export function sectionLegendGroupOfTable(table: string): string {
  return String(sectionLegendRowOfTable(table)?.define_table_group ?? '').trim()
}

export function sectionLegendKorOfTable(table: string): string {
  const row = sectionLegendRowOfTable(table)
  return String(row?.define_table_kor_name ?? '').trim()
}

export function sectionLegendShpType(table: string): string {
  return String(sectionLegendRowOfTable(table)?.define_table_shp_type ?? '')
    .trim()
    .toUpperCase()
}

/** 분할 자식이면 부모 물리 테이블. 단면도 조회는 부모만 한 번 읽는다 */
export function sectionLegendPhysicalQueryTable(table: string): string {
  const name = String(table ?? '')
    .trim()
    .toLowerCase()
  if (!name) return ''
  const parent = String(
    sectionLegendRowOfTable(name)?.define_table_parents_layer ?? ''
  )
    .trim()
    .toLowerCase()
  return parent || name
}

export function isSectionLegendLineShp(shp: string): boolean {
  const t = String(shp ?? '')
    .trim()
    .toUpperCase()
  return t === 'LINE' || t === 'LINESTRING' || t === 'MULTILINESTRING'
}

export function isSectionLegendPointShp(shp: string): boolean {
  const t = String(shp ?? '')
    .trim()
    .toUpperCase()
  return t === 'POINT' || t === 'MULTIPOINT'
}

/** `{a}_wtl_*` / `{a}_swl_*` → 논리 테이블. 그 외는 그대로 */
export function logicalSectionCatalogTable(table: string): string {
  const t = String(table ?? '')
    .trim()
    .toLowerCase()
  if (!t) return ''
  if (t.startsWith('wtl_') || t.startsWith('swl_')) return t
  const m = /^[a-z]_((?:wtl|swl)_.+)$/.exec(t)
  return m?.[1] ?? t
}

export function groupMatchesRuntimeWord(group: string, word: string): boolean {
  const g = String(group ?? '').trim()
  const w = String(word ?? '').trim()
  if (!g || !w) return false
  return g === w || g.startsWith(w)
}

export function listKnownLayerGroups(): string[] {
  return [...GROUPS]
}

export function listTablesInLayerGroup(group: string): string[] {
  const want = String(group ?? '').trim()
  if (!want) return []
  const out: string[] = []
  for (const row of TABLES_ROWS) {
    if (String(row.define_table_group ?? '').trim() !== want) continue
    const name = String(row.define_table_name ?? '')
      .trim()
      .toLowerCase()
    if (name) out.push(name)
  }
  return out
}

export function listLinePointTablesInLayerGroup(group: string): {
  lineTables: string[]
  pointTables: string[]
} {
  const lineTables: string[] = []
  const pointTables: string[] = []
  for (const name of listTablesInLayerGroup(group)) {
    // 분할 자식은 부모와 같은 행을 가진 별도 테이블이라, 같이 조회하면 단면도가 두 번 나온다
    if (sectionLegendPhysicalQueryTable(name) !== name) continue
    const shp = sectionLegendShpType(name)
    if (isSectionLegendLineShp(shp)) lineTables.push(name)
    else if (isSectionLegendPointShp(shp)) pointTables.push(name)
  }
  return { lineTables, pointTables }
}

/** 분할 자식·부모 테이블 — 그룹 판정용 */
export function sectionLegendGroupOfLayerKey(layerKey: string): string {
  const key = String(layerKey ?? '')
    .trim()
    .toLowerCase()
  if (!key) return ''
  const direct = sectionLegendGroupOfTable(key)
  if (direct) return direct
  const logical = logicalSectionCatalogTable(key)
  if (logical !== key) {
    const g = sectionLegendGroupOfTable(logical)
    if (g) return g
  }
  const parent = String(sectionLegendRowOfTable(key)?.define_table_parents_layer ?? '')
    .trim()
    .toLowerCase()
  if (parent) return sectionLegendGroupOfTable(parent)
  return ''
}

export function matchingGroupsForWord(word: string, groups: Iterable<string> = GROUPS): string[] {
  const w = String(word ?? '').trim()
  if (!w) return []
  const exact: string[] = []
  const like: string[] = []
  for (const g of groups) {
    const name = String(g ?? '').trim()
    if (!name || !groupMatchesRuntimeWord(name, w)) continue
    if (name === w) exact.push(name)
    else like.push(name)
  }
  like.sort((a, b) => a.localeCompare(b, 'ko'))
  return [...exact, ...like]
}

/**
 * 지정 단어마다 보여 줄 그룹.
 * - 완전 일치 또는 LIKE 그룹이 하나라도 켜져 있으면 켜진 그룹만
 * - 모두 꺼져 있으면 해당 단어의 모든 매칭 그룹 (구역 데이터는 호출측에서 조회)
 */
export function resolveVisibleGroupsForWord(
  word: string,
  onGroups: ReadonlySet<string>
): { groups: string[]; anyOn: boolean } {
  const matching = matchingGroupsForWord(word)
  const onMatching = matching.filter((g) => onGroups.has(g))
  if (onMatching.length > 0) return { groups: onMatching, anyOn: true }
  return { groups: matching, anyOn: false }
}

export function collectOnLayerGroups(onTables: Iterable<string>): Set<string> {
  const groups = new Set<string>()
  for (const table of onTables) {
    const g = sectionLegendGroupOfLayerKey(table)
    if (g) groups.add(g)
  }
  return groups
}

export function tableAllowedByOnLayers(
  table: string,
  onTables: ReadonlySet<string>
): boolean {
  const t = String(table ?? '')
    .trim()
    .toLowerCase()
  if (!t) return false
  if (onTables.has(t)) return true
  for (const on of onTables) {
    if (on === t || on.startsWith(`${t}_`) || t.startsWith(`${on}_`)) return true
  }
  return false
}
