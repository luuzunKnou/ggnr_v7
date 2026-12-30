'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { SpatialDrawSketchControl } from '../../../../_mapComponents/hooks/useSpatialDrawOnMap'
import Feature from 'ol/Feature'
import LineString from 'ol/geom/LineString'
import Point from 'ol/geom/Point'
import Polygon from 'ol/geom/Polygon'
import VectorLayer from 'ol/layer/Vector'
import VectorSource from 'ol/source/Vector'
import { Circle as CircleStyle, Fill, Stroke, Style } from 'ol/style'
import { transform } from 'ol/proj'
import type { FeatureLike } from 'ol/Feature'
import { call } from '@/lib/api'
import { useMapContext } from '../../../../_mapComponents/MapContext'
import { canStartMapDrawInteraction } from '../../../../_mapComponents/mapDrawInteraction'
import {
  isWtlLineLayerKind,
  isWtlPointLayerKind,
} from '@/lib/wtlLayerShapeDefs'
import {
  getWtlNetLayerDef,
  type WtlNetLayerKey,
} from '../wtlNetworkLayerCatalog'
import { getWtlNetPhysicalTable, wtlNetKorNameForTable } from '../wtlNetworkMapSources'
import { logicalSectionCatalogTable } from '@/lib/sectionLegendLayerGroups'
import {
  buildSectionLegendQueryPlan,
  isUnrestrictedSectionTable,
  sectionFeatureLayerGroup,
  type SectionLegendQueryPlan,
} from './wtlNetworkSectionQueryPlan'
import {
  distToLineM,
  lineLengthM,
  parseLineWkt5181,
  pipeCutIntersect3857,
  pipeSpanAlongDepthM,
  projectDistAlongDepthM,
  projectDistAlongLineM,
  sectionCutRectRing3857,
  sectionDepthAxes3857,
  type Pt3857,
} from './wtlNetworkSectionGeom'
import type {
  SectionFeatureMark,
  SectionGroundPt,
  SectionSupplyAreaLine,
} from './wtlNetworkSectionSvg'
import {
  useWtlSectionRoadPreview,
  type SectionRoadPreviewTable,
} from './useWtlSectionRoadPreview'
import { useWtlSectionRoadChordPick } from './useWtlSectionRoadChordPick'

export type SectionTab = 'cross' | 'long' | 'crossChart' | 'longChart' | 'threejs'

/** 단면도 절단선 그리기 방식 */
export type SectionDrawMode = 'free' | 'roadWidth' | 'roadSeg'

/** 단면도 절단선 — 우측 «거리 측정»(#3388ff)과 동일 */
const SECTION_CUT_LINE_STROKE = new Style({
  stroke: new Stroke({ color: '#3388ff', width: 2 }),
})
const SECTION_CUT_VERTEX = new CircleStyle({
  radius: 5,
  fill: new Fill({ color: '#3388ff' }),
  stroke: new Stroke({ color: '#fff', width: 2 }),
})

function sectionCutLineStyle(feature: FeatureLike): Style[] {
  const geom = feature.getGeometry()
  const styles: Style[] = [SECTION_CUT_LINE_STROKE]
  if (geom instanceof LineString) {
    for (const c of geom.getCoordinates()) {
      styles.push(
        new Style({
          geometry: new Point(c),
          image: SECTION_CUT_VERTEX,
        })
      )
    }
  }
  return styles
}

/** ThreeJs 단면도 지형: 절단선 수직 ±2.5m — groundSection 과 동일 */
const SECTION_RECT_HALF_WIDTH_M = 2.5
/** 절단선 밑변 × 깊이 사각형 — ThreeJs 지형 격자와 동일 범위 */
const SECTION_RECT_STROKE = new Style({
  stroke: new Stroke({ color: '#22c55e', width: 2 }),
  fill: new Fill({ color: 'rgba(34, 197, 94, 0.08)' }),
})

type PipeRow = {
  id: string
  label?: string
  saaCde?: string
  color?: string
  coords3857: [number, number][]
  diameterM: number
  depthM: number
  surfaceElevM?: number
  fieldsTable?: string
  ogcFid?: number
}

type PointRow = {
  id: string
  label?: string
  color?: string
  x3857: number
  y3857: number
  diameterM: number
  depthM: number
  surfaceElevM?: number
  styleCode?: string
  fieldsTable?: string
  ogcFid?: number
  /** 하수맨홀 윗면 표고 — 하수맨홀 고도 */
  topElevM?: number
  /** 하수맨홀 바닥 표고 — 하수맨홀 저고 */
  bottomElevM?: number
  /** 단면도용 하수맨홀가로(m) */
  sectionWidthM?: number
  /** 단면도용 하수맨홀세로(m) */
  sectionLengthM?: number
  /** 단면도용 하수맨홀 방향각(도) */
  sectionAngleDeg?: number
  /** 물받이·토구 가로(m) — 각형 가로, 없으면 원형 내경 */
  widthM?: number
  /** 물받이 세로·토구 평면 폭(m) */
  lengthM?: number
  /** 물받이·토구 방향각(도) */
  angleDeg?: number
}

/** 시설목록 pickRow id — `layerKey:ogcFid` */
export function networkIdOf(
  layerKey: string | undefined,
  ogcFid?: number
): string | undefined {
  const key = String(layerKey ?? '').trim()
  if (!key || ogcFid == null || !Number.isFinite(ogcFid)) return undefined
  return `${key}:${Math.trunc(ogcFid)}`
}

export type SectionSupplyAreas = {
  zoneName: string | null
  subzoneName: string | null
  blockName: string | null
}

export type SectionSupplyBandSegment = {
  role: string
  roleLabel?: string
  name: string
  fromM: number
  toM: number
  color: string
}

export type SectionSupplyElevRow = {
  elevM: number
  role: string
  roleLabel?: string
  segs: { name: string; color: string; pct: number }[]
}

type SectionApi = {
  success?: boolean
  ground?: { distM: number; elevM: number; x3857: number; y3857: number }[]
  groundMin?: { distM: number; elevM: number; x3857: number; y3857: number }[]
  groundMax?: { distM: number; elevM: number; x3857: number; y3857: number }[]
  totalLengthM?: number
  pipes?: PipeRow[]
  points?: PointRow[]
  supplyAreas?: SectionSupplyAreas
  supplyAreaBands?: SectionSupplyBandSegment[]
  supplyElevComposition?: SectionSupplyElevRow[]
  error?: string
}

/** 종단 깊이축 halfWidth — ThreeJs 사각형과 동일 */
const LONG_HALF_WIDTH_M = SECTION_RECT_HALF_WIDTH_M
/** 횡단·기존 시설 버퍼 */
const CROSS_HALF_WIDTH_M = 3

function isLongProfileTab(tab: SectionTab): boolean {
  return tab === 'long' || tab === 'longChart'
}

function halfWidthForTab(tab: SectionTab): number {
  return isLongProfileTab(tab) ? LONG_HALF_WIDTH_M : CROSS_HALF_WIDTH_M
}

function profileAxisForTab(tab: SectionTab): 'along' | 'depth' {
  return isLongProfileTab(tab) ? 'depth' : 'along'
}

type SectionAxisCache = {
  ground: SectionGroundPt[]
  groundMin: SectionGroundPt[]
  groundMax: SectionGroundPt[]
  totalLengthM: number
  supplyAreasRaw: SectionSupplyAreas
  supplyAreaBands: SectionSupplyBandSegment[]
  supplyElevComposition: SectionSupplyElevRow[]
  pipes: PipeRow[]
  points: PointRow[]
}

function axisCacheKey(tab: SectionTab): 'cross' | 'long' {
  return isLongProfileTab(tab) ? 'long' : 'cross'
}

function mapGroundPts(
  rows: { distM: number; elevM: number }[] | undefined
): SectionGroundPt[] {
  return (rows ?? [])
    .filter((p) => Number.isFinite(p.elevM))
    .map((p) => ({ distM: p.distM, elevM: p.elevM }))
}

const EMPTY_SUPPLY_AREAS: SectionSupplyAreas = {
  zoneName: null,
  subzoneName: null,
  blockName: null,
}

function groundAtDist(ground: SectionGroundPt[], distM: number): number | null {
  if (!ground.length) return null
  if (distM <= ground[0]!.distM) return ground[0]!.elevM
  const last = ground[ground.length - 1]!
  if (distM >= last.distM) return last.elevM
  for (let i = 1; i < ground.length; i++) {
    const a = ground[i - 1]!
    const b = ground[i]!
    if (distM <= b.distM) {
      const t = (distM - a.distM) / Math.max(1e-6, b.distM - a.distM)
      return a.elevM + (b.elevM - a.elevM) * t
    }
  }
  return last.elevM
}

function resolveTables(enabledKeys: Iterable<string>) {
  const lineTables = new Set<string>()
  const pointTables = new Set<string>()
  const supplyAreaTables = new Set<string>()
  for (const key of enabledKeys) {
    const def = getWtlNetLayerDef(key as WtlNetLayerKey)
    if (!def?.table) continue
    if (def.geomKind === 'line' && isWtlLineLayerKind(def.table)) {
      lineTables.add(def.table)
    } else if (def.geomKind === 'point' && isWtlPointLayerKind(def.table)) {
      pointTables.add(def.table)
    } else if (def.geomKind === 'area') {
      const t = def.table.toLowerCase()
      if (
        t === 'wtl_wtsa_as' ||
        t.endsWith('_wtl_wtsa_as') ||
        t === 'wtl_wtssa_as' ||
        t.endsWith('_wtl_wtssa_as') ||
        t === 'wtl_wtsba_as' ||
        t.endsWith('_wtl_wtsba_as') ||
        [
          'swl_aodp_as',
          'swl_dodp_as',
          'swl_aodr_as',
          'swl_dodr_as',
          'swl_pipe_as',
          'swl_bssb_as',
        ].some((base) => t === base || t.endsWith(`_${base}`))
      ) {
        supplyAreaTables.add(def.table)
      }
    }
  }
  return {
    lineTables: [...lineTables],
    pointTables: [...pointTables],
    supplyAreaTables: [...supplyAreaTables],
  }
}

/** 켜진 급수구역·분구·블록만 횡단 좌측 표기 줄로 */
export function buildSupplyAreaLines(
  areas: SectionSupplyAreas | null | undefined,
  enabledKeys: Iterable<string>
): SectionSupplyAreaLine[] {
  const keys = new Set(
    [...enabledKeys].map((k) => String(k).trim().toLowerCase()).filter(Boolean)
  )
  const has = (base: string) =>
    keys.has(base) || [...keys].some((k) => k === base || k.endsWith(`_${base}`))
  const lines: SectionSupplyAreaLine[] = []
  if (has('wtl_wtsa_as')) {
    lines.push({ label: '급수구역', name: areas?.zoneName?.trim() || '—' })
  }
  if (has('wtl_wtssa_as')) {
    lines.push({ label: '급수분구', name: areas?.subzoneName?.trim() || '—' })
  }
  if (has('wtl_wtsba_as')) {
    lines.push({ label: '급수블록', name: areas?.blockName?.trim() || '—' })
  }
  return lines
}

function pipeTableOf(pipe: PipeRow): string {
  const fromFields = String(pipe.fieldsTable ?? '')
    .trim()
    .toLowerCase()
  if (fromFields) return fromFields
  // getWtlLineLayerInExtent: `{table}-{n}` / getWtlPipesInExtent: `pipe-{n}`
  if (pipe.id.startsWith('pipe-')) return 'wtl_pipe_lm'
  const m = /^((?:[a-z]_)?(?:wtl|swl|ufl)_[a-z0-9_]+)-\d+/i.exec(pipe.id)
  return m?.[1]?.toLowerCase() ?? 'wtl_pipe_lm'
}

function isWtlPipeLmTable(table: string): boolean {
  return logicalSectionCatalogTable(table) === 'wtl_pipe_lm'
}

function splitDefineTable(
  logicalKey: string,
  physicalTable: string,
  sourceIds: readonly string[]
): string {
  for (const sid of sourceIds) {
    const phys = getWtlNetPhysicalTable(logicalKey, sid)
    if (phys) return phys
  }
  const logical = logicalSectionCatalogTable(physicalTable)
  if (logical && logical !== physicalTable && logicalKey.startsWith('wtl_')) {
    return physicalTable.replace(logical, logicalKey)
  }
  return logicalKey
}

function layerKorOf(key: string, table: string): string {
  return (
    LAYER_KOR[key] ||
    LAYER_KOR[table] ||
    wtlNetKorNameForTable(key) ||
    wtlNetKorNameForTable(table) ||
    key
  )
}

const LAYER_KOR: Record<string, string> = {
  wtl_pipe_lm_saa003: '송수관로',
  wtl_pipe_lm_saa004: '배수관로',
  wtl_pipe_lm_etc: '상수관로(기타)',
  wtl_pipe_lm: '상수관로',
  wtl_sply_ls: '급수관로',
  wtl_manh_ps: '상수맨홀',
  wtl_valv_ps: '변류시설',
  wtl_fire_ps: '소방시설',
  wtl_flow_ps: '유량계',
  wtl_prga_ps: '수압계',
  wtl_meta_ps: '급수전계량기',
  wtl_leak_ps: '누수지점 및 복구내역',
  wtl_pres_ps: '가압장',
  wtl_head_ps: '수원지',
  wtl_gain_ps: '취수장',
  wtl_serv_ps: '배수지',
  wtl_rsrv_ps: '저수조',
  wtl_pipe_ps: '상수관로 심도',
  swl_pipe_lm_sba004: '오수관',
  swl_pipe_lm_sba903: '압송관',
  swl_pipe_lm_sba002: '차집관',
  swl_pipe_lm_sba001: '합류관',
  swl_pipe_lm_sba003: '우수관',
  swl_pipe_lm_etc: '하수관거(기타)',
  swl_pipe_lm: '하수관거',
  swl_conn_ls_sba004: '하수연결관(오수)',
  swl_conn_ls_sba003: '하수연결관(우수)',
  swl_conn_ls_etc: '하수연결관(기타)',
  swl_conn_ls: '하수연결관',
  swl_side_ls: '측구',
  swl_manh_ps_smu002: '오수맨홀',
  swl_manh_ps_smu001: '우수맨홀',
  swl_manh_ps_smu005: '차집맨홀',
  swl_manh_ps_smu004: '합류맨홀',
  swl_manh_ps_smu003: '집수맨홀',
  swl_manh_ps_etc: '하수맨홀(기타)',
  swl_manh_ps: '하수맨홀',
  swl_spot_ps_sbd002: '오수받이',
  swl_spot_ps_sbd001: '우수받이',
  swl_spot_ps_etc: '물받이(기타)',
  swl_spot_ps: '물받이',
  swl_spew_ps: '토구',
  swl_rsph_ps: '역사이펀',
  swl_vent_ps: '환기구',
  swl_clay_ps: '우수토실',
  swl_dran_ps: '하수처리장',
  swl_pump_ps: '하수펌프장',
  swl_bssb_ps: '배수설비',
  swl_dept_ps: '하수관거심도',
}

function pointTableOf(pt: PointRow): string {
  const fromFields = String(pt.fieldsTable ?? '')
    .trim()
    .toLowerCase()
  if (fromFields) return fromFields
  const prefix = pt.id.replace(/-\d+$/, '').toLowerCase()
  if (prefix === 'manh') return 'wtl_manh_ps'
  return prefix
}

/** 하수관거 관종(sba) → 분할 키 */
function swlPipeLmKeyOf(sbaCde: string): string {
  const code = String(sbaCde ?? '').toUpperCase()
  if (code === 'SBA004' || code === 'SBA904' || code === 'SBA905') {
    return 'swl_pipe_lm_sba004'
  }
  if (code === 'SBA903') return 'swl_pipe_lm_sba903'
  if (code === 'SBA003' || code === 'SBA906') return 'swl_pipe_lm_sba003'
  if (code === 'SBA002' || code === 'SBA907' || code === 'SBA908') {
    return 'swl_pipe_lm_sba002'
  }
  if (code === 'SBA001' || code === 'SBA913') return 'swl_pipe_lm_sba001'
  return 'swl_pipe_lm_etc'
}

function swlConnLsKeyOf(sbaCde: string): string {
  const code = String(sbaCde ?? '').toUpperCase()
  if (code === 'SBA004') return 'swl_conn_ls_sba004'
  if (code === 'SBA003') return 'swl_conn_ls_sba003'
  return 'swl_conn_ls_etc'
}

function swlManhKeyOf(styleCode: string): string {
  const code = String(styleCode ?? '').toUpperCase()
  if (code === 'SMU002') return 'swl_manh_ps_smu002'
  if (code === 'SMU001') return 'swl_manh_ps_smu001'
  if (code === 'SMU005') return 'swl_manh_ps_smu005'
  if (code === 'SMU004') return 'swl_manh_ps_smu004'
  if (code === 'SMU003') return 'swl_manh_ps_smu003'
  return 'swl_manh_ps_etc'
}

function swlSpotKeyOf(styleCode: string): string {
  const code = String(styleCode ?? '').toUpperCase()
  if (code === 'SBD002') return 'swl_spot_ps_sbd002'
  if (
    code === 'SBD001' ||
    code === 'SBD003' ||
    code === 'SBD900' ||
    code === 'SBD901'
  ) {
    return 'swl_spot_ps_sbd001'
  }
  return 'swl_spot_ps_etc'
}

/** 선택 레이어 키·한글명 (관망조회 켜진 키만. 꺼진 지정 그룹은 전부) */
function resolvePipeLayerMeta(
  table: string,
  saaCde: string | undefined,
  enabledKeys: Set<string>,
  unrestricted = false
): { key: string; kor: string } | null {
  const logical = logicalSectionCatalogTable(table)
  if (isWtlPipeLmTable(table)) {
    const code = String(saaCde ?? '').toUpperCase()
    if (code === 'SAA003') {
      if (!unrestricted && !enabledKeys.has('wtl_pipe_lm_saa003')) return null
      return { key: 'wtl_pipe_lm_saa003', kor: LAYER_KOR.wtl_pipe_lm_saa003! }
    }
    if (code === 'SAA004') {
      if (!unrestricted && !enabledKeys.has('wtl_pipe_lm_saa004')) return null
      return { key: 'wtl_pipe_lm_saa004', kor: LAYER_KOR.wtl_pipe_lm_saa004! }
    }
    if (!unrestricted && !enabledKeys.has('wtl_pipe_lm_etc')) return null
    return { key: 'wtl_pipe_lm_etc', kor: LAYER_KOR.wtl_pipe_lm_etc! }
  }
  if (logical === 'swl_pipe_lm' || table === 'swl_pipe_lm') {
    const key = swlPipeLmKeyOf(String(saaCde ?? ''))
    if (!unrestricted && !enabledKeys.has(key)) return null
    return { key, kor: LAYER_KOR[key] || LAYER_KOR.swl_pipe_lm! }
  }
  if (logical === 'swl_conn_ls' || table === 'swl_conn_ls') {
    const key = swlConnLsKeyOf(String(saaCde ?? ''))
    if (!unrestricted && !enabledKeys.has(key)) return null
    return { key, kor: LAYER_KOR[key] || LAYER_KOR.swl_conn_ls! }
  }
  const keyHit = [...enabledKeys].find((k) => {
    const def = getWtlNetLayerDef(k as WtlNetLayerKey)
    const defTable = String(def?.table ?? '').toLowerCase()
    return (
      defTable === table ||
      defTable === logical ||
      k === table ||
      k === logical
    )
  })
  if (!keyHit) {
    if (!unrestricted) return null
    return { key: table, kor: layerKorOf(table, table) }
  }
  return { key: keyHit, kor: layerKorOf(keyHit, table) }
}

/** 점 시설 — 하수 맨홀·물받이 분할 키 매칭 */
function resolvePointLayerMeta(
  table: string,
  styleCode: string | undefined,
  enabledKeys: Set<string>,
  unrestricted = false
): { key: string; kor: string } | null {
  const logical = logicalSectionCatalogTable(table)
  if (logical === 'swl_manh_ps' || table === 'swl_manh_ps') {
    const key = swlManhKeyOf(String(styleCode ?? ''))
    if (!unrestricted && !enabledKeys.has(key)) return null
    return { key, kor: LAYER_KOR[key] || LAYER_KOR.swl_manh_ps! }
  }
  if (logical === 'swl_spot_ps' || table === 'swl_spot_ps') {
    const key = swlSpotKeyOf(String(styleCode ?? ''))
    if (!unrestricted && !enabledKeys.has(key)) return null
    return { key, kor: LAYER_KOR[key] || LAYER_KOR.swl_spot_ps! }
  }
  if (
    !unrestricted &&
    !enabledKeys.has(table) &&
    !enabledKeys.has(logical) &&
    ![...enabledKeys].some((k) => {
      const defTable = String(
        getWtlNetLayerDef(k as WtlNetLayerKey)?.table ?? ''
      ).toLowerCase()
      return defTable === table || defTable === logical
    })
  ) {
    return null
  }
  const keyHit =
    [...enabledKeys].find((k) => {
      const def = getWtlNetLayerDef(k as WtlNetLayerKey)
      const defTable = String(def?.table ?? '').toLowerCase()
      return defTable === table || defTable === logical || k === table || k === logical
    }) ?? table
  return { key: keyHit, kor: layerKorOf(keyHit, table) }
}

function queriedHasTable(queried: Set<string>, table: string): boolean {
  if (!queried.size) return true
  const t = table.toLowerCase()
  if (queried.has(t)) return true
  const logical = logicalSectionCatalogTable(t)
  if (queried.has(logical)) return true
  for (const q of queried) {
    if (logicalSectionCatalogTable(q) === logical) return true
  }
  return false
}

function buildFeatures(
  mode: SectionTab,
  line3857: Pt3857[],
  ground: SectionGroundPt[],
  pipes: PipeRow[],
  points: PointRow[],
  enabledKeys: Set<string>,
  queriedTables: Set<string> = new Set(),
  unrestrictedTables: Set<string> = new Set(),
  sourceIds: readonly string[] = []
): SectionFeatureMark[] {
  const out: SectionFeatureMark[] = []

  for (const pipe of pipes) {
    const table = pipeTableOf(pipe)
    if (!queriedHasTable(queriedTables, table)) continue
    const unrestricted = isUnrestrictedSectionTable(table, unrestrictedTables)
    const meta = resolvePipeLayerMeta(table, pipe.saaCde, enabledKeys, unrestricted)
    if (!meta) continue

    const label = String(pipe.label ?? '').trim() || `${Math.round(pipe.diameterM * 1000)}mm`
    const depthM = Number.isFinite(pipe.depthM) ? pipe.depthM : 0

    const crossLike = mode === 'cross' || mode === 'crossChart'
    if (crossLike) {
      // 횡단·차트횡단·기존: 절단선 교차 관만
      const cut = pipeCutIntersect3857(line3857, pipe.coords3857)
      if (!cut) continue
      // 관 중점 IDW(surfaceElevM) 금지 — 절단선 등고만 사용(점시설·CAD와 동일).
      // 중점 지표가 교차점 등고보다 높으면 심도를 빼도 지형선 위에 뜸.
      const surface = groundAtDist(ground, cut.distM) ?? undefined
      // 범례·GeoServer 스타일: 부모(wtl_pipe_lm)가 아니라 define_table_name(meta.key)
      const styleLayerKey = splitDefineTable(
        getWtlNetLayerDef(meta.key as WtlNetLayerKey)?.defineTable ?? meta.key,
        table,
        sourceIds
      )
      out.push({
        id: `pipe:${pipe.id}:${cut.distM.toFixed(2)}`,
        distM: cut.distM,
        depthM,
        diameterM: pipe.diameterM,
        label,
        layerKorName: meta.kor,
        color: pipe.color || '#7A7A7A',
        kind: 'pipe',
        surfaceElevM: surface,
        layerKey: styleLayerKey,
        layerGroup: sectionFeatureLayerGroup(styleLayerKey, table),
        networkId: networkIdOf(styleLayerKey, pipe.ogcFid),
      })
      continue
    }

    // 종단·차트종단: 사각형 안 관 → 깊이축(옆면) 구간
    const span = pipeSpanAlongDepthM(line3857, pipe.coords3857, LONG_HALF_WIDTH_M)
    if (!span) continue
    // 종단 도면도 깊이축 등고 기준(중점 IDW 미사용)
    const surface = groundAtDist(ground, span.midM) ?? undefined
    const styleLayerKey = splitDefineTable(
      getWtlNetLayerDef(meta.key as WtlNetLayerKey)?.defineTable ?? meta.key,
      table,
      sourceIds
    )
    out.push({
      id: `pipe:${pipe.id}:${span.midM.toFixed(2)}`,
      distM: span.midM,
      spanFromM: span.fromM,
      spanToM: span.toM,
      depthM,
      diameterM: pipe.diameterM,
      label,
      layerKorName: meta.kor,
      color: pipe.color || '#7A7A7A',
      kind: 'pipe',
      surfaceElevM: surface,
      layerKey: styleLayerKey,
      layerGroup: sectionFeatureLayerGroup(styleLayerKey, table),
      networkId: networkIdOf(styleLayerKey, pipe.ogcFid),
    })
  }

  for (const pt of points) {
    const table = pointTableOf(pt)
    if (table && !queriedHasTable(queriedTables, table)) continue
    const unrestricted = table
      ? isUnrestrictedSectionTable(table, unrestrictedTables)
      : false
    const meta = resolvePointLayerMeta(
      table,
      pt.styleCode,
      enabledKeys,
      unrestricted
    )
    if (!meta) continue
    const crossLike = mode === 'cross' || mode === 'crossChart'
    if (crossLike && distToLineM(line3857, pt.x3857, pt.y3857) > 2) {
      continue
    }

    let distM: number
    if (isLongProfileTab(mode)) {
      const d = projectDistAlongDepthM(line3857, pt.x3857, pt.y3857, LONG_HALF_WIDTH_M)
      if (d == null) continue
      distM = d
    } else {
      distM = projectDistAlongLineM(line3857, pt.x3857, pt.y3857)
    }
    // 관로가 아닌 점형(맨홀 등)은 단면 지표에 둔다.
    // API surfaceElevM(IDW)이 등고와 어긋나면 심도처럼 깊게 보이므로 절단선 등고만 사용.
    // 하수관거심도는 심도값으로 배치.
    // 변류시설은 상수관로와 겹치면 그 관로 중심 깊이로 내린다.
    const isDepthPoint = table === 'swl_dept_ps' || table === 'wtl_pipe_ps'
    const valveOnPipe =
      table === 'wtl_valv_ps' && Number.isFinite(pt.depthM) && pt.depthM > 0
    const surface = groundAtDist(ground, distM) ?? undefined
    const styleLayerKey = splitDefineTable(
      getWtlNetLayerDef(meta.key as WtlNetLayerKey)?.defineTable ?? meta.key,
      table,
      sourceIds
    )
    out.push({
      id: `pt:${pt.id}`,
      distM,
      depthM: isDepthPoint || valveOnPipe
        ? Number.isFinite(pt.depthM)
          ? pt.depthM
          : 0
        : 0,
      diameterM:
        table === 'swl_spew_ps'
          ? Number.isFinite(pt.diameterM) && pt.diameterM > 0
            ? pt.diameterM
            : 0
          : Math.max(0.05, Math.min(0.4, pt.diameterM)),
      label: String(pt.label ?? '').trim() || meta.kor || table,
      layerKorName: meta.kor,
      color: pt.color || '#7A7A7A',
      kind: 'point',
      surfaceElevM: surface,
      styleCode: pt.styleCode
        ? String(pt.styleCode).trim().toUpperCase()
        : undefined,
      layerKey: styleLayerKey,
      layerGroup: sectionFeatureLayerGroup(styleLayerKey, table),
      networkId: networkIdOf(styleLayerKey, pt.ogcFid),
      ...sewerManholeFace(pt, table, line3857, isLongProfileTab(mode), surface),
    })
  }

  return out
}

/**
 * 관망조회 단면도 그래프의 하수맨홀 면.
 * 위아래는 고도·저고, 폭은 가로·세로를 그래프 가로축에 투영한다.
 * 방향각 0이면 가로는 동서, 세로는 남북.
 */
function sewerManholeFace(
  pt: PointRow,
  table: string,
  line3857: Pt3857[],
  longProfile: boolean,
  surfaceElevM?: number
): Pick<
  SectionFeatureMark,
  'manholeTopElevM' | 'manholeBottomElevM' | 'manholeFaceWidthM'
> {
  const isSpot = table === 'swl_spot_ps'
  const isSpew = table === 'swl_spew_ps'
  if (table !== 'swl_manh_ps' && !isSpot && !isSpew) return {}
  let top = pt.topElevM
  let bottom = pt.bottomElevM
  if (isSpot) {
    // 물받이 윗면은 지표, 바닥은 지표에서 물받이깊이만큼 아래
    if (surfaceElevM == null || !Number.isFinite(surfaceElevM)) return {}
    const depth = Number.isFinite(pt.depthM) && pt.depthM > 0 ? pt.depthM : 0
    top = surfaceElevM
    bottom = surfaceElevM - depth
  }
  if (
    isSpew &&
    (top == null || bottom == null || !Number.isFinite(top) || !Number.isFinite(bottom))
  ) {
    // 토구표고가 없으면 지표로 채우지 않는다
    return {}
  }
  if (
    top == null ||
    bottom == null ||
    !Number.isFinite(top) ||
    !Number.isFinite(bottom) ||
    top <= bottom ||
    top - bottom > 20
  ) {
    return {}
  }

  let axisX = 1
  let axisY = 0
  if (longProfile) {
    const axes = sectionDepthAxes3857(line3857, LONG_HALF_WIDTH_M)
    if (axes) {
      axisX = axes.perpX
      axisY = axes.perpY
    }
  } else if (line3857.length >= 2) {
    let best = Infinity
    for (let i = 1; i < line3857.length; i++) {
      const ax = line3857[i - 1]![0]
      const ay = line3857[i - 1]![1]
      const bx = line3857[i]![0]
      const by = line3857[i]![1]
      const dx = bx - ax
      const dy = by - ay
      const len2 = dx * dx + dy * dy
      if (len2 < 1e-12) continue
      let t = ((pt.x3857 - ax) * dx + (pt.y3857 - ay) * dy) / len2
      t = Math.min(1, Math.max(0, t))
      const qx = ax + dx * t
      const qy = ay + dy * t
      const d2 = (pt.x3857 - qx) ** 2 + (pt.y3857 - qy) ** 2
      if (d2 < best) {
        best = d2
        const len = Math.sqrt(len2)
        axisX = dx / len
        axisY = dy / len
      }
    }
  }

  const spotWidth =
    pt.widthM != null && Number.isFinite(pt.widthM) && pt.widthM > 0 ? pt.widthM : 0
  const spotLength =
    pt.lengthM != null && Number.isFinite(pt.lengthM) && pt.lengthM > 0
      ? pt.lengthM
      : isSpew
        ? 0
        : spotWidth
  const sized = isSpot || isSpew
  const w = sized
    ? spotWidth
    : pt.sectionWidthM != null && Number.isFinite(pt.sectionWidthM) && pt.sectionWidthM > 0
      ? pt.sectionWidthM
      : 0
  const l = sized
    ? spotLength
    : pt.sectionLengthM != null && Number.isFinite(pt.sectionLengthM) && pt.sectionLengthM > 0
      ? pt.sectionLengthM
      : w
  const a = (((sized ? pt.angleDeg : pt.sectionAngleDeg) ?? 0) * Math.PI) / 180
  const widthDirX = Math.cos(a)
  const widthDirY = -Math.sin(a)
  const lengthDirX = Math.sin(a)
  const lengthDirY = Math.cos(a)
  const width =
    w * Math.abs(widthDirX * axisX + widthDirY * axisY) +
    l * Math.abs(lengthDirX * axisX + lengthDirY * axisY)

  return {
    manholeTopElevM: top,
    manholeBottomElevM: bottom,
    manholeFaceWidthM: Math.max(0, width),
  }
}

export type WtlNetworkSectionLayerCtx = {
  sourceIds?: string[]
  visibleLayerNames?: string[]
}

const EMPTY_QUERY_PLAN: SectionLegendQueryPlan = {
  lineTables: [],
  pointTables: [],
  supplyAreaTables: [],
  unrestrictedTables: [],
}

export function useWtlNetworkSection(
  enabledLayerKeys: string[],
  layerCtx?: WtlNetworkSectionLayerCtx
) {
  const mapContext = useMapContext()
  const [drawing, setDrawing] = useState(false)
  const [modePickerOpen, setModePickerOpen] = useState(false)
  const [drawMode, setDrawMode] = useState<SectionDrawMode | null>(null)
  const [guideMessage, setGuideMessage] = useState('')
  /** 절단선 초안 — 적용 전(사유지분석 «적용»과 동일) */
  const [pendingLine3857, setPendingLine3857] = useState<Pt3857[] | null>(null)
  const [sketchPointCount, setSketchPointCount] = useState(0)
  const sketchControlRef = useRef<SpatialDrawSketchControl | null>(null)
  const [roadPreviewTable, setRoadPreviewTable] =
    useState<SectionRoadPreviewTable>(null)
  const [roadChordActive, setRoadChordActive] = useState(false)
  const [panelOpen, setPanelOpen] = useState(false)
  const [tab, setTab] = useState<SectionTab>('crossChart')
  const [line3857, setLine3857] = useState<Pt3857[] | null>(null)
  const [ground, setGround] = useState<SectionGroundPt[]>([])
  const [groundMin, setGroundMin] = useState<SectionGroundPt[]>([])
  const [groundMax, setGroundMax] = useState<SectionGroundPt[]>([])
  const [features, setFeatures] = useState<SectionFeatureMark[]>([])
  const [supplyAreasRaw, setSupplyAreasRaw] = useState<SectionSupplyAreas>(EMPTY_SUPPLY_AREAS)
  const [supplyAreaBands, setSupplyAreaBands] = useState<SectionSupplyBandSegment[]>([])
  const [supplyElevComposition, setSupplyElevComposition] = useState<
    SectionSupplyElevRow[]
  >([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [totalLengthM, setTotalLengthM] = useState(0)
  const rawRef = useRef<{ pipes: PipeRow[]; points: PointRow[] }>({ pipes: [], points: [] })
  /** 지도에서 현재 켜진 키 — 조회 시작 시에만 스냅샷으로 복사 */
  const liveKeysRef = useRef(enabledLayerKeys)
  liveKeysRef.current = enabledLayerKeys
  const liveSourceIdsRef = useRef(layerCtx?.sourceIds ?? [])
  liveSourceIdsRef.current = layerCtx?.sourceIds ?? []
  const liveVisibleNamesRef = useRef(layerCtx?.visibleLayerNames ?? [])
  liveVisibleNamesRef.current = layerCtx?.visibleLayerNames ?? []
  const runtimeWordsRef = useRef<string[]>([])
  const [runtimeWords, setRuntimeWords] = useState<string[]>([])
  /** 모달 내용 고정용 — loadSection 시점 레이어 키 */
  const frozenKeysRef = useRef<string[]>([])
  const [frozenKeys, setFrozenKeys] = useState<string[]>([])
  const frozenPlanRef = useRef<SectionLegendQueryPlan>(EMPTY_QUERY_PLAN)
  const [frozenPlan, setFrozenPlan] = useState<SectionLegendQueryPlan>(EMPTY_QUERY_PLAN)
  const frozenSourceIdsRef = useRef<string[]>([])

  useEffect(() => {
    let cancelled = false
    void call('', 'POST', {
      service: 'configService',
      action: 'getSectionLegendLayerGroups',
      params: {},
    }).then((res) => {
      if (cancelled) return
      const data = (res?.data ?? res) as { groups?: unknown }
      const groups = Array.isArray(data?.groups)
        ? data.groups.map((g) => String(g ?? '').trim()).filter(Boolean)
        : []
      runtimeWordsRef.current = groups
      setRuntimeWords(groups)
    })
    return () => {
      cancelled = true
    }
  }, [])
  const tabRef = useRef(tab)
  tabRef.current = tab
  const cutLineSourceRef = useRef<VectorSource | null>(null)
  const sectionRectSourceRef = useRef<VectorSource | null>(null)
  /** 횡·종단 조회 결과 캐시 — 탭 전환 시 재조회 없음 */
  const viewCacheRef = useRef<{
    cross: SectionAxisCache | null
    long: SectionAxisCache | null
  }>({ cross: null, long: null })

  const setMapDrawInputSuspended = mapContext?.setMapDrawInputSuspended

  useWtlSectionRoadPreview(
    mapContext?.mapInstanceRef,
    Boolean(mapContext?.mapReady),
    roadPreviewTable
  )

  useEffect(() => {
    if (!roadChordActive) return
    setMapDrawInputSuspended?.(true)
    return () => setMapDrawInputSuspended?.(false)
  }, [roadChordActive, setMapDrawInputSuspended])

  const supplyAreaLines = useMemo(
    () => buildSupplyAreaLines(supplyAreasRaw, frozenKeys),
    [supplyAreasRaw, frozenKeys]
  )

  /** 조회 당시 켜진 급수구역·분구·블록만 하단 밴드에 표시 */
  const supplyAreaBandsFiltered = useMemo(() => {
    const keys = new Set(
      frozenKeys.map((k) => String(k).trim().toLowerCase()).filter(Boolean)
    )
    const has = (base: string) =>
      keys.has(base) || [...keys].some((k) => k === base || k.endsWith(`_${base}`))
    return supplyAreaBands.filter((s) => {
      if (s.role === 'zone') return has('wtl_wtsa_as')
      if (s.role === 'subzone') return has('wtl_wtssa_as')
      if (s.role === 'block') return has('wtl_wtsba_as')
      return has(s.role)
    })
  }, [supplyAreaBands, frozenKeys])

  const supplyElevCompositionFiltered = useMemo(() => {
    const keys = new Set(
      frozenKeys.map((k) => String(k).trim().toLowerCase()).filter(Boolean)
    )
    const has = (base: string) =>
      keys.has(base) || [...keys].some((k) => k === base || k.endsWith(`_${base}`))
    return supplyElevComposition.filter((s) => {
      if (s.role === 'zone') return has('wtl_wtsa_as')
      if (s.role === 'subzone') return has('wtl_wtssa_as')
      if (s.role === 'block') return has('wtl_wtsba_as')
      return has(s.role)
    })
  }, [supplyElevComposition, frozenKeys])

  const setSpatialDrawRequest = mapContext?.setSpatialDrawRequest

  /** 그린 절단선 + 지형 사각형(초록 테두리)을 지도에 유지 */
  useEffect(() => {
    const map = mapContext?.mapInstanceRef?.current
    if (!map || !mapContext?.mapReady) return
    const cutSource = new VectorSource()
    const cutLayer = new VectorLayer({
      source: cutSource,
      style: sectionCutLineStyle,
      zIndex: 930,
    })
    cutLayer.set('wtlNetworkSectionCutLine', true)
    cutLayer.set('mapSplitNoMirror', true)
    map.addLayer(cutLayer)
    cutLineSourceRef.current = cutSource

    const rectSource = new VectorSource()
    const rectLayer = new VectorLayer({
      source: rectSource,
      style: SECTION_RECT_STROKE,
      zIndex: 925,
    })
    rectLayer.set('wtlNetworkSectionRect', true)
    rectLayer.set('mapSplitNoMirror', true)
    map.addLayer(rectLayer)
    sectionRectSourceRef.current = rectSource

    return () => {
      map.removeLayer(cutLayer)
      map.removeLayer(rectLayer)
      cutLineSourceRef.current = null
      sectionRectSourceRef.current = null
    }
  }, [mapContext?.mapInstanceRef, mapContext?.mapReady])

  useEffect(() => {
    const cutSource = cutLineSourceRef.current
    const rectSource = sectionRectSourceRef.current
    if (!cutSource || !rectSource) return
    cutSource.clear()
    rectSource.clear()
    const preview =
      pendingLine3857 && pendingLine3857.length >= 2
        ? pendingLine3857
        : line3857
    if (!preview || preview.length < 2) return
    cutSource.addFeature(new Feature({ geometry: new LineString(preview) }))

    const start = preview[0]!
    const end = preview[preview.length - 1]!
    const ring = sectionCutRectRing3857(start, end, SECTION_RECT_HALF_WIDTH_M)
    rectSource.addFeature(new Feature({ geometry: new Polygon([ring]) }))
  }, [line3857, pendingLine3857, mapContext?.mapReady])

  const clearRoadPreview = useCallback(() => {
    setRoadPreviewTable(null)
  }, [])

  const stopDrawingSession = useCallback(() => {
    setDrawing(false)
    setRoadChordActive(false)
    setSpatialDrawRequest?.(null)
    clearRoadPreview()
    setDrawMode(null)
    setGuideMessage('')
    setPendingLine3857(null)
    setSketchPointCount(0)
    sketchControlRef.current = null
    // 확정·취소 직후 singleclick이 레이어 선택을 타지 않게
    const suppress = mapContext?.suppressMapIdentifyUntilRef
    if (suppress) suppress.current = Date.now() + 500
    setMapDrawInputSuspended?.(false)
  }, [
    setSpatialDrawRequest,
    clearRoadPreview,
    setMapDrawInputSuspended,
    mapContext?.suppressMapIdentifyUntilRef,
  ])

  const cancelDraw = useCallback(() => {
    stopDrawingSession()
    setModePickerOpen(false)
  }, [stopDrawingSession])

  const clearSectionData = useCallback(() => {
    setLine3857(null)
    setPendingLine3857(null)
    setGround([])
    setGroundMin([])
    setGroundMax([])
    setFeatures([])
    setSupplyAreasRaw(EMPTY_SUPPLY_AREAS)
    setSupplyAreaBands([])
    setSupplyElevComposition([])
    frozenKeysRef.current = []
    setFrozenKeys([])
    frozenPlanRef.current = EMPTY_QUERY_PLAN
    setFrozenPlan(EMPTY_QUERY_PLAN)
    frozenSourceIdsRef.current = []
    setError('')
    viewCacheRef.current = { cross: null, long: null }
    rawRef.current = { pipes: [], points: [] }
  }, [])

  const closeModePicker = useCallback(() => {
    setModePickerOpen(false)
    setDrawMode(null)
    setGuideMessage('')
    setPendingLine3857(null)
    setSketchPointCount(0)
  }, [])

  const closePanel = useCallback(() => {
    setPanelOpen(false)
    clearSectionData()
    stopDrawingSession()
    setModePickerOpen(false)
    setTab('crossChart')
  }, [clearSectionData, stopDrawingSession])

  const applyAxisCache = useCallback(
    (tab: SectionTab, coords: Pt3857[]) => {
      const cached = viewCacheRef.current[axisCacheKey(tab)]
      if (!cached) return false
      rawRef.current = { pipes: cached.pipes, points: cached.points }
      setGround(cached.ground)
      setGroundMin(cached.groundMin)
      setGroundMax(cached.groundMax)
      setTotalLengthM(cached.totalLengthM)
      setSupplyAreasRaw(cached.supplyAreasRaw)
      setSupplyAreaBands(cached.supplyAreaBands)
      setSupplyElevComposition(cached.supplyElevComposition)
      setFeatures(
        buildFeatures(
          tab,
          coords,
          cached.ground,
          cached.pipes,
          cached.points,
          new Set(frozenKeysRef.current),
          new Set([
            ...frozenPlanRef.current.lineTables,
            ...frozenPlanRef.current.pointTables,
          ]),
          new Set(frozenPlanRef.current.unrestrictedTables),
          frozenSourceIdsRef.current
        )
      )
      setError('')
      return true
    },
    []
  )

  const fetchAxisCache = useCallback(
    async (
      coords: Pt3857[],
      tab: SectionTab,
      keysAtLoad: string[]
    ): Promise<SectionAxisCache | null> => {
      const plan = frozenPlanRef.current
      const fallback = resolveTables(keysAtLoad)
      const planReady =
        plan.lineTables.length > 0 ||
        plan.pointTables.length > 0 ||
        plan.supplyAreaTables.length > 0
      const lineTables = planReady ? plan.lineTables : fallback.lineTables
      const pointTables = planReady ? plan.pointTables : fallback.pointTables
      const supplyAreaTables = planReady
        ? plan.supplyAreaTables
        : fallback.supplyAreaTables
      const res = await call('', 'POST', {
        service: 'elevationService',
        action: 'getWtlNetworkSectionData',
        params: {
          coords3857: coords,
          halfWidthM: halfWidthForTab(tab),
          profileAxis: profileAxisForTab(tab),
          sampleCount: 28,
          lineTables,
          pointTables,
          supplyAreaTables,
        },
      })
      const data = (res?.data ?? res) as SectionApi
      if (!data?.success) return null
      const g = mapGroundPts(data.ground)
      const pipes = data.pipes ?? []
      const points = data.points ?? []
      const totalLengthM =
        Number(data.totalLengthM) ||
        g[g.length - 1]?.distM ||
        (isLongProfileTab(tab) ? LONG_HALF_WIDTH_M * 2 : lineLengthM(coords)) ||
        0
      const axes = isLongProfileTab(tab)
        ? sectionDepthAxes3857(coords, LONG_HALF_WIDTH_M)
        : null
      // 서버 깊이축은 원래 방향이므로, 화면 오른쪽으로 맞춘 축과 반대면 지반·구역 거리를 뒤집는다.
      const flipDepth =
        !!axes &&
        coords.length >= 2 &&
        (() => {
          let ax = coords[0]![0]
          let ay = coords[0]![1]
          let bx = coords[coords.length - 1]![0]
          let by = coords[coords.length - 1]![1]
          if (bx < ax || (bx === ax && by < ay)) {
            ;[ax, ay, bx, by] = [bx, by, ax, ay]
          }
          const serverPerpX = -(by - ay)
          return serverPerpX < -1e-9
        })()
      const mirrorGround = (rows: SectionGroundPt[]) =>
        flipDepth
          ? rows
              .map((p) => ({ ...p, distM: totalLengthM - p.distM }))
              .sort((a, b) => a.distM - b.distM)
          : rows
      const bands = Array.isArray(data.supplyAreaBands)
        ? data.supplyAreaBands
        : []
      return {
        ground: mirrorGround(g),
        groundMin: mirrorGround(mapGroundPts(data.groundMin)),
        groundMax: mirrorGround(mapGroundPts(data.groundMax)),
        totalLengthM,
        supplyAreasRaw: data.supplyAreas ?? EMPTY_SUPPLY_AREAS,
        supplyAreaBands: flipDepth
          ? bands.map((b) => ({
              ...b,
              fromM: totalLengthM - b.toM,
              toM: totalLengthM - b.fromM,
            }))
          : bands,
        supplyElevComposition: Array.isArray(data.supplyElevComposition)
          ? data.supplyElevComposition
          : [],
        pipes,
        points,
      }
    },
    []
  )

  /** 절단선 확정 시 횡·종단을 한 번만 조회해 캐시 */
  const loadSectionBoth = useCallback(
    async (coords: Pt3857[], activeTab: SectionTab, keysOverride?: string[]) => {
      setLoading(true)
      setError('')
      const keysAtLoad = [
        ...(keysOverride?.length ? keysOverride : liveKeysRef.current),
      ]
      frozenKeysRef.current = keysAtLoad
      setFrozenKeys(keysAtLoad)
      const sourceIdsAtLoad = [...liveSourceIdsRef.current]
      frozenSourceIdsRef.current = sourceIdsAtLoad
      const plan = buildSectionLegendQueryPlan({
        enabledKeys: keysAtLoad,
        visibleLayerNames: liveVisibleNamesRef.current,
        sourceIds: sourceIdsAtLoad,
        runtimeWords: runtimeWordsRef.current,
      })
      frozenPlanRef.current = plan
      setFrozenPlan(plan)
      viewCacheRef.current = { cross: null, long: null }
      try {
        const [crossCache, longCache] = await Promise.all([
          fetchAxisCache(coords, 'crossChart', keysAtLoad),
          fetchAxisCache(coords, 'longChart', keysAtLoad),
        ])
        if (!crossCache && !longCache) {
          setError('단면도 조회 실패')
          setGround([])
          setGroundMin([])
          setGroundMax([])
          setFeatures([])
          setSupplyAreasRaw(EMPTY_SUPPLY_AREAS)
          setSupplyAreaBands([])
          setSupplyElevComposition([])
          return
        }
        viewCacheRef.current = {
          cross: crossCache,
          long: longCache,
        }
        const showTab =
          activeTab === 'threejs' ? 'crossChart' : activeTab
        if (!applyAxisCache(showTab, coords)) {
          const fallback = crossCache ?? longCache
          if (fallback) {
            viewCacheRef.current[axisCacheKey(showTab)] = fallback
            applyAxisCache(showTab, coords)
          }
        }
      } catch (e) {
        setError(e instanceof Error ? e.message : '단면도 조회 오류')
      } finally {
        setLoading(false)
      }
    },
    [fetchAxisCache, applyAxisCache]
  )

  /** 단면도 왼쪽이 지도 화면의 왼쪽 끝과 맞도록 절단선 순서를 맞춘다. 세로선은 그린 순서를 유지한다. */
  const orientSectionLineLeftToRight = useCallback(
    (coords3857: Pt3857[]): Pt3857[] => {
      if (coords3857.length < 2) return coords3857
      const start = coords3857[0]!
      const end = coords3857[coords3857.length - 1]!
      const map = mapContext?.mapInstanceRef?.current
      const startPx = map?.getPixelFromCoordinate(start)
      const endPx = map?.getPixelFromCoordinate(end)
      const dx = startPx && endPx ? endPx[0] - startPx[0] : end[0] - start[0]
      const dy = startPx && endPx ? endPx[1] - startPx[1] : end[1] - start[1]
      if (Math.abs(dx) < 1e-6 && Math.abs(dy) > 0) return coords3857
      if (Math.abs(dx) <= Math.abs(dy) * 0.05) return coords3857
      if (dx >= 0) return coords3857
      return [...coords3857].reverse()
    },
    [mapContext?.mapInstanceRef]
  )

  const finishWithLine3857 = useCallback(
    (coords3857: Pt3857[]) => {
      stopDrawingSession()
      setModePickerOpen(false)
      if (coords3857.length < 2) {
        setError('라인을 두 점 이상 그려 주세요')
        setPanelOpen(true)
        return
      }
      const oriented = orientSectionLineLeftToRight(coords3857)
      setLine3857(oriented)
      setPanelOpen(true)
      void loadSectionBoth(oriented, tabRef.current)
    },
    [stopDrawingSession, loadSectionBoth, orientSectionLineLeftToRight]
  )

  /** 그리기 완료 → 초안만 보관(적용 전). 패널·조회는 적용 시 */
  const acceptDraftLine3857 = useCallback(
    (coords3857: Pt3857[]) => {
      if (coords3857.length < 2) {
        setGuideMessage('라인을 두 점 이상 그려 주세요')
        return
      }
      setSpatialDrawRequest?.(null)
      setRoadChordActive(false)
      setDrawing(false)
      setSketchPointCount(0)
      sketchControlRef.current = null
      clearRoadPreview()
      setMapDrawInputSuspended?.(false)
      setPendingLine3857(orientSectionLineLeftToRight(coords3857))
      setGuideMessage('')
      const suppress = mapContext?.suppressMapIdentifyUntilRef
      if (suppress) suppress.current = Date.now() + 500
    },
    [
      setSpatialDrawRequest,
      clearRoadPreview,
      setMapDrawInputSuspended,
      mapContext?.suppressMapIdentifyUntilRef,
      orientSectionLineLeftToRight,
    ]
  )

  const flashGuideRef = useRef<(msg: string) => void>(() => undefined)

  useWtlSectionRoadChordPick({
    mapRef: mapContext?.mapInstanceRef,
    mapReady: Boolean(mapContext?.mapReady),
    active: roadChordActive && !pendingLine3857,
    onComplete: acceptDraftLine3857,
    onFlash: (msg) => flashGuideRef.current(msg),
    suppressMapIdentifyUntilRef: mapContext?.suppressMapIdentifyUntilRef,
  })

  /** 직선·도로구간 — spatialDrawRequest 두 점. 실폭도로는 가로지르기 한 번 찍기. */
  const beginLineDraw = useCallback(
    (mode: SectionDrawMode) => {
      if (!canStartMapDrawInteraction(mapContext, 'spatialSearch')) return

      clearSectionData()
      setPanelOpen(false)
      setGuideMessage('')
      setPendingLine3857(null)
      setSketchPointCount(0)
      setDrawMode(mode)
      setModePickerOpen(true)
      setDrawing(true)
      setSpatialDrawRequest?.(null)
      setRoadChordActive(false)

      if (mode === 'roadWidth') {
        // 실폭도로 WMS 미리보기 + 가로지르기 픽
        setRoadPreviewTable('tl_sprd_rw')
        setRoadChordActive(true)
        setMapDrawInputSuspended?.(true)
        return
      }

      setMapDrawInputSuspended?.(false)

      if (!setSpatialDrawRequest) return
      setRoadPreviewTable(mode === 'roadSeg' ? 'tl_sprd_manage' : null)

      setSpatialDrawRequest({
        type: 'line',
        snapLayerName: mode === 'roadSeg' ? 'tl_sprd_manage' : undefined,
        showSnapLayer: mode === 'roadSeg',
        requireSnap: mode === 'roadSeg',
        onSnapReject:
          mode === 'roadSeg'
            ? (msg) => flashGuideRef.current(msg)
            : undefined,
        sketchControlRef,
        onSketchPointCount: setSketchPointCount,
        onComplete: (wkt5181: string) => {
          const w = String(wkt5181 ?? '').trim()
          if (!w) {
            setDrawing(false)
            setSketchPointCount(0)
            return
          }
          const pts5181 = parseLineWkt5181(w)
          const coords3857: Pt3857[] = pts5181.map((p) => {
            const [x, y] = transform(p, 'EPSG:5181', 'EPSG:3857')
            return [x, y]
          })
          acceptDraftLine3857(coords3857)
        },
      })
    },
    [
      mapContext,
      setSpatialDrawRequest,
      clearSectionData,
      acceptDraftLine3857,
      setMapDrawInputSuspended,
    ]
  )

  const chooseDrawMode = useCallback(
    (mode: SectionDrawMode) => {
      beginLineDraw(mode)
    },
    [beginLineDraw]
  )

  const flashGuide = useCallback((msg: string) => {
    setGuideMessage(msg)
    window.setTimeout(() => {
      setGuideMessage((cur) => (cur === msg ? '' : cur))
    }, 2500)
  }, [])
  flashGuideRef.current = flashGuide

  /** 적용 — 초안 절단선으로 단면도 조회 (관로 없으면 confirm) */
  const applyPendingLine = useCallback(() => {
    if (!pendingLine3857 || pendingLine3857.length < 2) return
    const coords = pendingLine3857
    const mode = drawMode
    const start = coords[0]!
    const end = coords[coords.length - 1]!
    const ring = sectionCutRectRing3857(start, end, SECTION_RECT_HALF_WIDTH_M)

    void (async () => {
      let empty = false
      try {
        const res = await call('', 'POST', {
          service: 'elevationService',
          action: 'countSectionPipesInPolygon',
          params: { polygon3857: ring },
        })
        const data = (res?.data ?? res) as
          | { total?: number; success?: boolean }
          | undefined
        empty = Number(data?.total ?? 0) === 0
      } catch {
        empty = false
      }
      if (empty) {
        const ok = window.confirm(
          '현재 선택된 구역에 관로가 없습니다. 진행하시겠습니까?'
        )
        if (!ok) {
          // 취소 → 적용 대기 해제 후 다시 그리기(입력) 상태
          setPendingLine3857(null)
          if (mode) beginLineDraw(mode)
          return
        }
      }
      setPendingLine3857(null)
      finishWithLine3857(coords)
    })()
  }, [pendingLine3857, drawMode, beginLineDraw, finishWithLine3857])

  /** 선 되돌리기 — 초안이면 다시 그리기, 스케치 중이면 마지막 점 제거 */
  const undoLastVertex = useCallback(() => {
    if (pendingLine3857) {
      const mode = drawMode
      setPendingLine3857(null)
      if (mode) beginLineDraw(mode)
      return
    }
    if (sketchPointCount > 0) {
      sketchControlRef.current?.removeLastPoint()
    }
  }, [pendingLine3857, drawMode, beginLineDraw, sketchPointCount])

  /** 다시 지정 — 실폭도로 기본으로 다시 그리기 */
  const respecifyCutLine = useCallback(() => {
    setPendingLine3857(null)
    setSketchPointCount(0)
    setSpatialDrawRequest?.(null)
    setRoadChordActive(false)
    setDrawing(false)
    setDrawMode(null)
    clearRoadPreview()
    setMapDrawInputSuspended?.(false)
    setGuideMessage('')
    beginLineDraw('roadWidth')
  }, [
    setSpatialDrawRequest,
    clearRoadPreview,
    setMapDrawInputSuspended,
    beginLineDraw,
  ])

  /** 도구 버튼 — 그리는 중·초안이면 취소, 선택 중이면 닫기, 아니면 실폭도로 기본 시작 */
  const startSection = useCallback(() => {
    if (drawing || roadChordActive || pendingLine3857) {
      cancelDraw()
      return
    }
    if (modePickerOpen) {
      closeModePicker()
      return
    }
    if (panelOpen) {
      setPanelOpen(false)
      clearSectionData()
    }
    setGuideMessage('')
    beginLineDraw('roadWidth')
  }, [
    drawing,
    roadChordActive,
    pendingLine3857,
    modePickerOpen,
    panelOpen,
    cancelDraw,
    closeModePicker,
    clearSectionData,
    beginLineDraw,
  ])

  /** 패널 «다시 그리기» — 실폭도로 기본 */
  const redrawSection = useCallback(() => {
    setPanelOpen(false)
    clearSectionData()
    stopDrawingSession()
    beginLineDraw('roadWidth')
  }, [clearSectionData, stopDrawingSession, beginLineDraw])

  const setTabAndReload = useCallback(
    (next: SectionTab) => {
      setTab(next)
      if (!line3857) return
      // ThreeJs는 자체 조회 — 차트 캐시는 그대로 둠
      if (next === 'threejs') return
      if (applyAxisCache(next, line3857)) return
      void loadSectionBoth(
        line3857,
        next,
        frozenKeysRef.current.length ? frozenKeysRef.current : undefined
      )
    },
    [line3857, applyAxisCache, loadSectionBoth]
  )

  const lineLonLat = useMemo((): [number, number][] | null => {
    if (!line3857 || line3857.length < 2) return null
    return line3857.map(([x, y]) => {
      const [lon, lat] = transform([x, y], 'EPSG:3857', 'EPSG:4326')
      return [lon, lat] as [number, number]
    })
  }, [line3857])

  const pendingReady =
    pendingLine3857 != null && pendingLine3857.length >= 2
  const canUndoLast =
    pendingReady || sketchPointCount > 0

  return {
    drawing: drawing || roadChordActive || pendingReady,
    modePickerOpen,
    drawMode,
    guideMessage,
    pendingReady,
    canUndoLast,
    panelOpen,
    tab,
    setTab: setTabAndReload,
    ground,
    groundMin,
    groundMax,
    features,
    supplyAreaLines,
    supplyAreaBands: supplyAreaBandsFiltered,
    supplyElevComposition: supplyElevCompositionFiltered,
    loading,
    error,
    totalLengthM,
    lineLonLat,
    line3857,
    enabledKeys: frozenKeys,
    sectionQueryPlan: frozenPlan,
    sectionLegendRuntimeWords: runtimeWords,
    lineReady: line3857 != null && line3857.length >= 2,
    startSection,
    chooseDrawMode,
    closeModePicker,
    redrawSection,
    closePanel,
    cancelDraw,
    applyPendingLine,
    undoLastVertex,
    respecifyCutLine,
  }
}
