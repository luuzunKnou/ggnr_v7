'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { ChevronDown, ChevronRight } from 'lucide-react'
import { cn } from '@/lib/utils'
import { call } from '@/lib/api'
import {
  groupMatchesRuntimeWord,
  matchingGroupsForWord,
  sectionLegendGroupOfLayerKey,
} from '@/lib/sectionLegendLayerGroups'
import type { SectionFeatureMark } from './wtlNetworkSectionSvg'
import { useWtlSectionLayerStyles } from './useWtlSectionLayerStyles'
import { SECTION_FEATURE_LEGEND_WIDTH_PX } from './wtlNetworkSectionLayout'

const SECTION_LEGEND_GROUND_ID = '__wtl_section_ground__'

function featureLayerGroup(f: SectionFeatureMark): string {
  const fromMark = String(f.layerGroup ?? '').trim()
  if (fromMark) return fromMark
  return sectionLegendGroupOfLayerKey(f.layerKey ?? '')
}

function isPinnedLegendFeature(f: SectionFeatureMark): boolean {
  return f.id === SECTION_LEGEND_GROUND_ID || f.layerKorName === '지형'
}

let cachedRuntimeWords: string[] | null = null
let runtimeWordsInflight: Promise<string[]> | null = null

function fetchSectionLegendRuntimeWords(): Promise<string[]> {
  if (cachedRuntimeWords) return Promise.resolve(cachedRuntimeWords)
  if (runtimeWordsInflight) return runtimeWordsInflight
  runtimeWordsInflight = call('', 'POST', {
    service: 'configService',
    action: 'getSectionLegendLayerGroups',
    params: {},
  })
    .then((res) => {
      const data = (res?.data ?? res) as { groups?: unknown }
      const groups = Array.isArray(data?.groups)
        ? data.groups.map((g) => String(g ?? '').trim()).filter(Boolean)
        : []
      cachedRuntimeWords = groups
      return groups
    })
    .catch(() => {
      cachedRuntimeWords = []
      return [] as string[]
    })
    .finally(() => {
      runtimeWordsInflight = null
    })
  return runtimeWordsInflight
}

export function sectionLegendTabGroups(
  features: SectionFeatureMark[],
  runtimeWords: readonly string[]
): string[] {
  if (!runtimeWords.length) return []
  const present = new Set<string>()
  for (const f of features) {
    if (isPinnedLegendFeature(f)) continue
    const g = featureLayerGroup(f)
    if (!g) continue
    if (runtimeWords.some((w) => groupMatchesRuntimeWord(g, w))) present.add(g)
  }
  const ordered: string[] = []
  const seen = new Set<string>()
  for (const word of runtimeWords) {
    for (const g of matchingGroupsForWord(word, present)) {
      if (seen.has(g)) continue
      seen.add(g)
      ordered.push(g)
    }
  }
  return ordered
}

export type LongPipeLegendItem = {
  key: string
  label: string
  color: string
  kind?: 'pipe' | 'point'
  layerKey?: string
  styleCode?: string
  /** 시설목록 선택과 동일 — getWtlNetworkDetail id */
  networkId?: string
}

export type LongPipeLegendGroup = {
  layerName: string
  items: LongPipeLegendItem[]
}

function layerLegendName(f: SectionFeatureMark): string {
  return String(f.layerKorName || f.label || '레이어').trim() || '레이어'
}

function normalizeStroke(stroke?: string | null): string {
  if (!stroke) return '#888888'
  const value = String(stroke).trim()
  if (!value || value === '#' || value.toLowerCase() === 'undefined') {
    return '#888888'
  }
  const withHash = value.startsWith('#') ? value : `#${value}`
  if (!/^#[0-9A-Fa-f]{6}$/.test(withHash)) return '#888888'
  return withHash.toUpperCase()
}

/** 횡·종단 우측 데이터 범례 — 관로·점시설 등 켜진 레이어 전부 */
export function buildLongFeatureLegendGroups(
  features: SectionFeatureMark[]
): LongPipeLegendGroup[] {
  const used = new Map<string, number>()
  const byLayer = new Map<string, LongPipeLegendItem[]>()
  for (const f of features) {
    const layerName = layerLegendName(f)
    const baseName = (f.label || layerName).trim() || layerName
    const n = (used.get(baseName) ?? 0) + 1
    used.set(baseName, n)
    const label = n === 1 ? baseName : `${baseName} (${n})`
    const arr = byLayer.get(layerName)
    const item: LongPipeLegendItem = {
      key: f.id || `${layerName}-${label}`,
      label,
      color: normalizeStroke(f.color),
      kind: f.kind,
      layerKey: f.layerKey,
      styleCode: f.styleCode,
      networkId: f.networkId,
    }
    if (arr) arr.push(item)
    else byLayer.set(layerName, [item])
  }
  return [...byLayer.entries()].map(([layerName, items]) => ({
    layerName,
    items,
  }))
}

export function legendLabelByFeatureId(
  groups: LongPipeLegendGroup[]
): Map<string, string> {
  const map = new Map<string, string>()
  for (const g of groups) {
    for (const it of g.items) map.set(it.key, it.label)
  }
  return map
}

/** 로딩 중 데이터 범례 자리 — 본문 로딩과 분리 */
export function SectionFeatureLegendSkeleton({
  rows = 5,
}: {
  rows?: number
}) {
  return (
    <div
      className="flex h-full min-h-0 shrink-0 flex-col self-stretch overflow-hidden rounded border border-border bg-background"
      style={{ width: SECTION_FEATURE_LEGEND_WIDTH_PX }}
      title="데이터 범례"
      aria-busy
      aria-label="데이터 범례 불러오는 중"
    >
      <div className="shrink-0 border-b-2 border-border bg-muted px-1.5 py-1 text-xs font-semibold text-muted-foreground">
        데이터 범례
      </div>
      <div className="min-h-0 flex-1 space-y-2 overflow-hidden bg-background p-2">
        {Array.from({ length: Math.max(1, rows) }, (_, i) => (
          <div key={i} className="space-y-1.5">
            <div className="flex items-center gap-1.5">
              <div className="h-3.5 w-3.5 shrink-0 animate-pulse rounded bg-muted" />
              <div className="h-3 flex-1 animate-pulse rounded bg-muted" />
              <div className="h-3.5 w-3.5 shrink-0 animate-pulse rounded bg-muted" />
            </div>
            <div className="ml-5 space-y-1">
              <div className="h-2.5 w-[88%] animate-pulse rounded bg-muted/80" />
              <div className="h-2.5 w-[72%] animate-pulse rounded bg-muted/80" />
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}

/** 횡·종단 공통 — 레이어/하위 항목 체크박스로 표시 토글 */
export function SectionFeatureLegendPanel({
  groups,
  stylesByKey,
  hiddenKeys,
  onToggleItem,
  onToggleLayer,
  onItemClick,
  selectedKey = null,
  groupTabs = [],
  selectedGroup = null,
  onSelectGroup,
  groupCheckState,
  onToggleGroup,
}: {
  groups: LongPipeLegendGroup[]
  stylesByKey: Record<
    string,
    {
      strokeColor: string
      fillColor: string
      strokeWidth: number
      legendSrc: string
      symbolByCode?: Record<
        string,
        { symbolImg: HTMLImageElement | HTMLCanvasElement | null; legendSrc: string }
      >
    }
  >
  hiddenKeys: Set<string>
  onToggleItem: (key: string) => void
  onToggleLayer: (group: LongPipeLegendGroup) => void
  /** 항목 라벨 클릭(체크와 별도) — 지도 선택·이동·ThreeJs 강조 등 */
  onItemClick?: (item: LongPipeLegendItem) => void
  /** 외부(3D 클릭 등)에서 맞춘 선택 행 */
  selectedKey?: string | null
  groupTabs?: string[]
  selectedGroup?: string | null
  onSelectGroup?: (group: string) => void
  groupCheckState?: Record<string, { checked: boolean; indeterminate: boolean }>
  onToggleGroup?: (group: string) => void
}) {
  const [collapsedLayers, setCollapsedLayers] = useState<Set<string>>(
    () => new Set()
  )
  const [activeKey, setActiveKey] = useState<string | null>(null)
  const groupsSig = useMemo(
    () => groups.flatMap((g) => g.items.map((it) => it.key)).join('|'),
    [groups]
  )

  useEffect(() => {
    setActiveKey(null)
  }, [groupsSig])

  useEffect(() => {
    setActiveKey(selectedKey ?? null)
  }, [selectedKey])

  const toggleCollapse = (layerName: string) => {
    setCollapsedLayers((prev) => {
      const next = new Set(prev)
      if (next.has(layerName)) next.delete(layerName)
      else next.add(layerName)
      return next
    })
  }

  if (!groups.length && !groupTabs.length) return null

  return (
    <div
      className="flex h-full min-h-0 shrink-0 flex-col self-stretch overflow-hidden rounded border border-border bg-background"
      style={{ width: SECTION_FEATURE_LEGEND_WIDTH_PX }}
      title="데이터 범례"
    >
      <div className="shrink-0 border-b-2 border-border bg-muted px-1.5 py-1 text-xs font-semibold text-muted-foreground">
        데이터 범례
      </div>
      {groupTabs.length > 0 ? (
        <div
          className="flex shrink-0 flex-wrap border-b border-border bg-background px-0.5"
          role="tablist"
          aria-label="레이어 그룹"
        >
          {groupTabs.map((g) => {
            const st = groupCheckState?.[g]
            const checked = st?.checked ?? true
            const indeterminate = st?.indeterminate ?? false
            const selected = selectedGroup === g
            return (
              <div
                key={g}
                className={cn(
                  'inline-flex max-w-full items-center gap-0.5 border-b-2 -mb-px px-1 py-1',
                  selected ? 'border-primary' : 'border-transparent'
                )}
              >
                <input
                  type="checkbox"
                  className="h-3.5 w-3.5 shrink-0 cursor-pointer accent-primary"
                  checked={checked}
                  ref={(el) => {
                    if (el) el.indeterminate = indeterminate
                  }}
                  title={checked && !indeterminate ? `${g} 숨기기` : `${g} 표시`}
                  onChange={() => onToggleGroup?.(g)}
                />
                <button
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  className={cn(
                    'min-w-0 cursor-pointer truncate text-[11px]',
                    selected
                      ? 'font-semibold text-primary'
                      : 'font-medium text-muted-foreground hover:text-foreground'
                  )}
                  title={g}
                  onClick={() => onSelectGroup?.(g)}
                >
                  {g}
                </button>
              </div>
            )
          })}
        </div>
      ) : null}
      <div className="min-h-0 flex-1 overflow-y-auto bg-background">
        {groups.map((g, gi) => {
          const allHidden =
            g.items.length > 0 && g.items.every((it) => hiddenKeys.has(it.key))
          const someVisible = g.items.some((it) => !hiddenKeys.has(it.key))
          const someHidden = g.items.some((it) => hiddenKeys.has(it.key))
          const collapsed = collapsedLayers.has(g.layerName)
          const isLast = gi === groups.length - 1
          return (
            <div key={g.layerName}>
              <div
                className={
                  isLast
                    ? 'flex items-center gap-1 border-t border-b border-border bg-muted px-1.5 py-0.5'
                    : 'flex items-center gap-1 border-t border-border bg-muted px-1.5 py-0.5'
                }
              >
                <button
                  type="button"
                  className="inline-flex h-5 w-5 shrink-0 cursor-pointer items-center justify-center rounded text-muted-foreground hover:bg-accent"
                  title={
                    collapsed ? `${g.layerName} 펼치기` : `${g.layerName} 접기`
                  }
                  aria-label={
                    collapsed ? `${g.layerName} 펼치기` : `${g.layerName} 접기`
                  }
                  aria-expanded={!collapsed}
                  onClick={() => toggleCollapse(g.layerName)}
                >
                  {collapsed ? (
                    <ChevronRight className="h-3.5 w-3.5" aria-hidden />
                  ) : (
                    <ChevronDown className="h-3.5 w-3.5" aria-hidden />
                  )}
                </button>
                <span
                  className="min-w-0 flex-1 truncate text-xs font-semibold text-foreground"
                  title={g.layerName}
                >
                  {g.layerName}
                </span>
                <input
                  type="checkbox"
                  className="h-3.5 w-3.5 shrink-0 cursor-pointer accent-primary"
                  checked={someVisible}
                  ref={(el) => {
                    if (el) el.indeterminate = someHidden && someVisible
                  }}
                  title={
                    allHidden
                      ? `${g.layerName} 표시`
                      : `${g.layerName} 숨기기`
                  }
                  onChange={() => onToggleLayer(g)}
                />
              </div>
              {!collapsed ? (
                <ul className="space-y-0.5 bg-background py-0.5">
                  {g.items.map((it) => {
                    const hidden = hiddenKeys.has(it.key)
                    const isPoint = it.kind === 'point'
                    const baseSt = it.layerKey
                      ? stylesByKey[String(it.layerKey).toLowerCase()]
                      : undefined
                    const code = String(it.styleCode ?? '').trim().toUpperCase()
                    const codeSym =
                      code && baseSt?.symbolByCode?.[code]
                        ? baseSt.symbolByCode[code]
                        : undefined
                    const stroke = baseSt?.strokeColor ?? it.color
                    const fill = baseSt?.fillColor ?? stroke
                    const legendSrc =
                      codeSym?.legendSrc || baseSt?.legendSrc || ''
                    const selected = activeKey === it.key
                    return (
                      <li
                        key={it.key}
                        className={cn(
                          'flex items-center gap-1 px-1.5 py-0.5',
                          selected
                            ? 'bg-primary/15 ring-1 ring-inset ring-primary/25'
                            : 'hover:bg-muted'
                        )}
                      >
                        <div
                          className={`flex min-w-0 flex-1 items-center gap-1 ${hidden ? 'text-muted-foreground opacity-55' : 'text-foreground'}`}
                        >
                          {isPoint && legendSrc ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                              src={legendSrc}
                              alt=""
                              width={14}
                              height={14}
                              className="h-3.5 w-3.5 shrink-0 object-contain"
                              style={{ opacity: hidden ? 0.3 : 1 }}
                              aria-hidden
                            />
                          ) : isPoint ? (
                            <span
                              className="inline-block h-3 w-3 shrink-0 rounded-full"
                              style={{
                                backgroundColor: fill,
                                border: `${Math.max(1, baseSt?.strokeWidth ?? 1.5)}px solid ${stroke}`,
                                opacity: hidden ? 0.3 : 1,
                              }}
                              aria-hidden
                            />
                          ) : (
                            <svg
                              width="14"
                              height="14"
                              viewBox="0 0 14 14"
                              className="shrink-0"
                              aria-hidden
                              style={{ opacity: hidden ? 0.3 : 1 }}
                            >
                              <line
                                x1="1"
                                y1="7"
                                x2="13"
                                y2="7"
                                stroke={stroke}
                                strokeWidth={2}
                                strokeLinecap="round"
                              />
                            </svg>
                          )}
                          {onItemClick && it.networkId ? (
                            <button
                              type="button"
                              className="min-w-0 flex-1 cursor-pointer truncate text-left text-xs hover:underline"
                              style={{
                                textDecoration: hidden ? 'line-through' : undefined,
                              }}
                              title={`${it.label} 선택`}
                              onClick={() => {
                                setActiveKey(it.key)
                                onItemClick(it)
                              }}
                            >
                              {it.label}
                            </button>
                          ) : (
                            <span
                              className="min-w-0 flex-1 truncate text-xs"
                              style={{
                                textDecoration: hidden ? 'line-through' : 'none',
                              }}
                              title={it.label}
                            >
                              {it.label}
                            </span>
                          )}
                        </div>
                        <input
                          type="checkbox"
                          className="h-3.5 w-3.5 shrink-0 cursor-pointer accent-primary"
                          checked={!hidden}
                          title={
                            hidden ? `${it.label} 표시` : `${it.label} 숨기기`
                          }
                          onChange={() => onToggleItem(it.key)}
                        />
                      </li>
                    )
                  })}
                </ul>
              ) : null}
            </div>
          )
        })}
      </div>
    </div>
  )
}

/** 차트·SVG 공통 — 범례 그룹·숨김·스타일 */
export function useSectionFeatureLegend(features: SectionFeatureMark[]) {
  const { stylesByKey, revision: styleRevision } =
    useWtlSectionLayerStyles(features)
  const [hiddenKeys, setHiddenKeys] = useState<Set<string>>(() => new Set())
  const [runtimeWords, setRuntimeWords] = useState<string[]>(
    () => cachedRuntimeWords ?? []
  )
  const [selectedGroupPick, setSelectedGroupPick] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    void fetchSectionLegendRuntimeWords().then((groups) => {
      if (!cancelled) setRuntimeWords(groups)
    })
    return () => {
      cancelled = true
    }
  }, [])

  const groupTabs = useMemo(
    () => sectionLegendTabGroups(features, runtimeWords),
    [features, runtimeWords]
  )

  const selectedGroup =
    selectedGroupPick && groupTabs.includes(selectedGroupPick)
      ? selectedGroupPick
      : (groupTabs[0] ?? null)

  const legendFeatures = useMemo(() => {
    if (!groupTabs.length || !selectedGroup) return features
    return features.filter((f) => {
      if (isPinnedLegendFeature(f)) return true
      return featureLayerGroup(f) === selectedGroup
    })
  }, [features, groupTabs, selectedGroup])

  const featureLegendGroups = useMemo(
    () => buildLongFeatureLegendGroups(legendFeatures),
    [legendFeatures]
  )
  const featureLegendKey = useMemo(
    () => features.map((f) => f.id).join('|'),
    [features]
  )

  useEffect(() => {
    setHiddenKeys(new Set())
  }, [featureLegendKey])

  const visibleFeatures = useMemo(
    () => features.filter((f) => !hiddenKeys.has(f.id)),
    [features, hiddenKeys]
  )

  const groupCheckState = useMemo(() => {
    const out: Record<string, { checked: boolean; indeterminate: boolean }> = {}
    for (const g of groupTabs) {
      const ids = features
        .filter((f) => !isPinnedLegendFeature(f) && featureLayerGroup(f) === g)
        .map((f) => f.id)
      const someVisible = ids.some((id) => !hiddenKeys.has(id))
      const someHidden = ids.some((id) => hiddenKeys.has(id))
      out[g] = {
        checked: someVisible,
        indeterminate: someVisible && someHidden,
      }
    }
    return out
  }, [features, groupTabs, hiddenKeys])

  const toggleLegendItem = useCallback((key: string) => {
    setHiddenKeys((prev) => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }, [])

  const toggleLegendLayer = useCallback((group: LongPipeLegendGroup) => {
    setHiddenKeys((prev) => {
      const next = new Set(prev)
      const allHidden =
        group.items.length > 0 && group.items.every((it) => next.has(it.key))
      for (const it of group.items) {
        if (allHidden) next.delete(it.key)
        else next.add(it.key)
      }
      return next
    })
  }, [])

  const toggleLegendGroup = useCallback(
    (groupName: string) => {
      setHiddenKeys((prev) => {
        const next = new Set(prev)
        const ids = features
          .filter(
            (f) => !isPinnedLegendFeature(f) && featureLayerGroup(f) === groupName
          )
          .map((f) => f.id)
        const allHidden = ids.length > 0 && ids.every((id) => next.has(id))
        for (const id of ids) {
          if (allHidden) next.delete(id)
          else next.add(id)
        }
        return next
      })
    },
    [features]
  )

  return {
    stylesByKey,
    styleRevision,
    hiddenKeys,
    featureLegendGroups,
    visibleFeatures,
    toggleLegendItem,
    toggleLegendLayer,
    groupTabs,
    selectedGroup,
    setSelectedGroup: setSelectedGroupPick,
    groupCheckState,
    toggleLegendGroup,
  }
}
