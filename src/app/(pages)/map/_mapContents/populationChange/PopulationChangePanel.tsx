'use client';

import { useEffect, useMemo, useState } from 'react';
import { X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { withBasePath } from '@/lib/basePath';
import { Button } from '@/app/shadcnComponents/ui/button';
import {
  POPULATION_CHANGE_GRID_VIEWS,
  POPULATION_CHANGE_MAP_UNITS,
  POPULATION_CHANGE_TOPICS,
  POPULATION_CHANGE_TYPE_CANDIDATES_URL,
  type PopulationGridView,
  type PopulationTopic,
} from './populationChangeConfig';
import { usePopulationChange } from './populationChangeContext';
import {
  DONG_STAT_ROWS,
  SPATIAL_TYPES,
  dongMetric,
  formatNum,
  formatRate,
  formatSigned,
  typeDef,
  type DongStatRow,
  type SpatialTypeCandidate,
} from './populationChangeMockData';
import { SettleTypeDetailSheet } from './SettleTypeDetailSheet';
import { PopulationChangeDetailStats } from './PopulationChangeDetailStats';

type Props = {
  onClose: () => void;
};

/** 1단 주제 — 사이트 목록 패널과 같은 세그먼트 */
const BTN_MAIN =
  'flex-1 rounded px-1 py-1.5 text-[11px] font-medium transition-colors';
const BTN_MAIN_ON = 'bg-background text-primary shadow-sm';
const BTN_MAIN_OFF = 'text-muted-foreground hover:text-foreground';

/** 2단 격자·행정동 */
const BTN_SUB =
  'flex-1 rounded px-1 py-1.5 text-[11px] font-medium transition-colors';
const BTN_SUB_ON = 'bg-background text-foreground shadow-sm';
const BTN_SUB_OFF = 'text-muted-foreground hover:text-foreground';

/** 3단 보기 — 연도 / 증감만 색 구분 */
const BTN_VIEW =
  'rounded-md px-1 py-2 text-[11px] font-semibold leading-tight transition-colors';
const BTN_YEAR_ON = 'bg-teal-700 text-white';
const BTN_YEAR_OFF = 'bg-teal-50 text-teal-800 hover:bg-teal-100';
const BTN_CHG_ON = 'bg-rose-700 text-white';
const BTN_CHG_OFF = 'bg-rose-50 text-rose-800 hover:bg-rose-100';

function sortKey(view: PopulationGridView): '2023' | '2025' | 'delta' | 'rate' {
  if (view === 'y2023') return '2023';
  if (view === 'y2025') return '2025';
  if (view === 'delta') return 'delta';
  return 'rate';
}

function compactNum(n: number): string {
  if (!Number.isFinite(n)) return '—';
  const abs = Math.abs(n);
  const sign = n < 0 ? '−' : '';
  if (abs >= 10_000) return `${sign}${(abs / 10_000).toFixed(1)}만`;
  if (abs >= 1_000) return `${sign}${Math.round(abs).toLocaleString()}`;
  return `${sign}${Math.round(abs).toLocaleString()}`;
}

function compactSigned(n: number): string {
  if (!Number.isFinite(n)) return '—';
  if (n === 0) return '0';
  const body = compactNum(Math.abs(n)).replace(/^−/, '');
  return n > 0 ? `+${body}` : `−${body}`;
}

function DongCompareBars({
  rows,
  topic,
  selectedDong,
  onSelect,
}: {
  rows: DongStatRow[];
  topic: Exclude<PopulationTopic, 'settleType'>;
  selectedDong: string | null;
  onSelect: (name: string | null) => void;
}) {
  const maxVal = Math.max(
    ...rows.flatMap((r) => [dongMetric(r, topic, '2023'), dongMetric(r, topic, '2025')]),
    1
  );

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="mb-1 flex shrink-0 items-center justify-between text-[10px] text-muted-foreground">
        <span>행정동 규모 (2023·2025)</span>
        <span className="flex items-center gap-2">
          <span className="inline-flex items-center gap-1">
            <span className="inline-block h-2 w-2 rounded-[1px] bg-teal-300" />
            2023
          </span>
          <span className="inline-flex items-center gap-1">
            <span className="inline-block h-2 w-2 rounded-[1px] bg-teal-700" />
            2025
          </span>
        </span>
      </div>
      <ul className="flex min-h-0 flex-1 flex-col justify-between gap-0">
        {rows.map((row) => {
          const v2023 = dongMetric(row, topic, '2023');
          const v2025 = dongMetric(row, topic, '2025');
          const w2023 = Math.max(2, (v2023 / maxVal) * 100);
          const w2025 = Math.max(2, (v2025 / maxVal) * 100);
          const active = selectedDong === row.name;
          return (
            <li key={row.name} className="min-h-0 flex-1">
              <button
                type="button"
                className={cn(
                  'flex h-full w-full flex-col justify-center rounded px-1.5 text-left transition-colors',
                  active ? 'bg-primary/10' : 'hover:bg-muted/50'
                )}
                onClick={() => onSelect(active ? null : row.name)}
              >
                <div className="mb-0.5 flex items-baseline justify-between gap-2 leading-none">
                  <span
                    className={cn(
                      'truncate text-[11px] font-medium',
                      active ? 'text-primary' : 'text-foreground'
                    )}
                  >
                    {row.name}
                  </span>
                  <span className="shrink-0 text-[10px] tabular-nums text-muted-foreground">
                    {compactNum(v2023)}
                    <span className="mx-0.5 text-border">/</span>
                    {compactNum(v2025)}
                  </span>
                </div>
                <div className="space-y-px">
                  <div className="h-1 w-full rounded-sm bg-muted">
                    <div
                      className="h-1 rounded-sm bg-teal-300"
                      style={{ width: `${w2023}%` }}
                    />
                  </div>
                  <div className="h-1 w-full rounded-sm bg-muted">
                    <div
                      className="h-1 rounded-sm bg-teal-700"
                      style={{ width: `${w2025}%` }}
                    />
                  </div>
                </div>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function DongDeltaBars({
  rows,
  topic,
  mode,
  selectedDong,
  onSelect,
}: {
  rows: DongStatRow[];
  topic: Exclude<PopulationTopic, 'settleType'>;
  mode: 'delta' | 'rate';
  selectedDong: string | null;
  onSelect: (name: string | null) => void;
}) {
  const values = rows.map((r) => dongMetric(r, topic, mode));
  const maxAbs = Math.max(...values.map((v) => Math.abs(v)), 1);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="mb-1 shrink-0 text-[10px] text-muted-foreground">
        행정동 {mode === 'delta' ? '증감' : '증감율'} (가운데 기준)
      </div>
      <ul className="flex min-h-0 flex-1 flex-col justify-between">
        {rows.map((row, i) => {
          const v = values[i]!;
          const pct = (Math.abs(v) / maxAbs) * 50;
          const active = selectedDong === row.name;
          const neg = v < 0;
          const pos = v > 0;
          return (
            <li key={row.name} className="min-h-0 flex-1">
              <button
                type="button"
                className={cn(
                  'grid h-full w-full grid-cols-[4.5rem_1fr_4.25rem] items-center gap-1 rounded px-1.5 text-left transition-colors',
                  active ? 'bg-primary/10' : 'hover:bg-muted/50'
                )}
                onClick={() => onSelect(active ? null : row.name)}
              >
                <span
                  className={cn(
                    'truncate text-[11px] font-medium',
                    active ? 'text-primary' : 'text-foreground'
                  )}
                >
                  {row.name}
                </span>
                <div className="relative h-3 w-full rounded-sm bg-muted">
                  <div className="absolute inset-y-0 left-1/2 w-px bg-border" />
                  {neg ? (
                    <div
                      className="absolute top-0 h-3 rounded-sm bg-sky-500/80"
                      style={{ right: '50%', width: `${pct}%` }}
                    />
                  ) : null}
                  {pos ? (
                    <div
                      className="absolute top-0 h-3 rounded-sm bg-rose-500/80"
                      style={{ left: '50%', width: `${pct}%` }}
                    />
                  ) : null}
                </div>
                <span
                  className={cn(
                    'text-right text-[10px] font-medium tabular-nums',
                    neg ? 'text-sky-700' : pos ? 'text-rose-700' : 'text-muted-foreground'
                  )}
                >
                  {mode === 'rate' ? formatRate(v) : compactSigned(v)}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

export function PopulationChangePanel({ onClose }: Props) {
  const {
    topic,
    setTopic,
    mapUnit,
    setMapUnit,
    gridView,
    setGridView,
    settleType,
    setSettleType,
    selectedGridCd,
    selectGrid,
    selectedDong,
    setSelectedDong,
    detailOpen,
    setDetailOpen,
    detailSlice,
    applyDetailSlice,
    mapChoroplethEnabled,
  } = usePopulationChange();

  const topicMeta = POPULATION_CHANGE_TOPICS.find((t) => t.id === topic);

  const dongRows = useMemo(() => {
    if (topic === 'settleType') return [];
    const key = sortKey(gridView);
    const rows = [...DONG_STAT_ROWS];
    rows.sort((a, b) => {
      const av = dongMetric(a, topic, key);
      const bv = dongMetric(b, topic, key);
      if (key === 'delta' || key === 'rate') return av - bv;
      return bv - av;
    });
    return rows;
  }, [topic, gridView]);

  const compareRows = useMemo(() => {
    if (topic === 'settleType') return [];
    return [...DONG_STAT_ROWS].sort(
      (a, b) => dongMetric(b, topic, '2025') - dongMetric(a, topic, '2025')
    );
  }, [topic]);

  const deltaRows = useMemo(() => {
    if (topic === 'settleType') return [];
    const key = gridView === 'rate' ? 'rate' : 'delta';
    return [...DONG_STAT_ROWS].sort(
      (a, b) => dongMetric(a, topic, key) - dongMetric(b, topic, key)
    );
  }, [topic, gridView]);

  const settleDef = typeDef(settleType);
  const metricTopic = topic === 'settleType' ? null : topic;

  const [typeCandidates, setTypeCandidates] = useState<SpatialTypeCandidate[]>([]);
  const [typeLoadError, setTypeLoadError] = useState(false);

  useEffect(() => {
    if (topic !== 'settleType') return;
    let cancelled = false;
    const load = async () => {
      try {
        const res = await fetch(withBasePath(POPULATION_CHANGE_TYPE_CANDIDATES_URL));
        if (!res.ok) throw new Error(String(res.status));
        const json = (await res.json()) as SpatialTypeCandidate[];
        if (!cancelled) {
          setTypeCandidates(json);
          setTypeLoadError(false);
        }
      } catch {
        if (!cancelled) setTypeLoadError(true);
      }
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, [topic]);

  const settleRows = useMemo(() => {
    const rows = settleType
      ? typeCandidates.filter((c) => c.typeCd === settleType)
      : [...typeCandidates];
    return rows.sort((a, b) => {
      if (a.typeCd !== b.typeCd) return a.typeCd.localeCompare(b.typeCd);
      return a.rank - b.rank;
    });
  }, [typeCandidates, settleType]);

  const settleShowTypeCol = settleType == null;

  const settleDetail = useMemo(() => {
    if (!selectedGridCd) return null;
    return typeCandidates.find((c) => c.gridCd === selectedGridCd) ?? null;
  }, [typeCandidates, selectedGridCd]);

  const [settleDetailOpen, setSettleDetailOpen] = useState(false);

  useEffect(() => {
    if (topic !== 'settleType') {
      setSettleDetailOpen(false);
      return;
    }
    if (selectedGridCd && settleDetail) setSettleDetailOpen(true);
    else if (!selectedGridCd) setSettleDetailOpen(false);
  }, [topic, selectedGridCd, settleDetail]);

  const openSettleDetail = (row: SpatialTypeCandidate) => {
    selectGrid(row.gridCd, row.dong);
    setSettleDetailOpen(true);
  };

  const closeSettleDetail = () => {
    setSettleDetailOpen(false);
    selectGrid(null);
  };

  const typeCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const c of typeCandidates) {
      map.set(c.typeCd, (map.get(c.typeCd) ?? 0) + 1);
    }
    return map;
  }, [typeCandidates]);

  return (
    <div className="flex h-full min-h-0 flex-col bg-background text-foreground">
      <div className="flex h-[42px] shrink-0 items-center justify-between border-b border-border px-2.5">
        <div className="min-w-0">
          <div className="truncate text-[13px] font-semibold leading-tight">인구변화</div>
          <div className="truncate text-[10px] text-muted-foreground">{topicMeta?.source}</div>
        </div>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="h-7 w-7 shrink-0 text-muted-foreground hover:text-foreground"
          onClick={onClose}
        >
          <X className="h-4 w-4" />
        </Button>
      </div>

      <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
        <div className="shrink-0 space-y-2 border-b border-border px-2.5 py-2">
          <div className="flex rounded-md border border-border bg-muted/50 p-0.5">
            {POPULATION_CHANGE_TOPICS.map((t) => (
              <button
                key={t.id}
                type="button"
                className={cn(BTN_MAIN, topic === t.id ? BTN_MAIN_ON : BTN_MAIN_OFF)}
                onClick={() => setTopic(t.id)}
              >
                {t.label}
              </button>
            ))}
          </div>

          {metricTopic ? (
            <div className="space-y-1">
              <div className="text-[10px] font-medium text-muted-foreground">지도 단위</div>
              <div
                className="flex rounded-md border border-border bg-muted/50 p-0.5"
                role="group"
                aria-label="지도 단위"
              >
                {POPULATION_CHANGE_MAP_UNITS.map((u) => (
                  <button
                    key={u.id}
                    type="button"
                    aria-pressed={mapUnit === u.id}
                    className={cn(BTN_SUB, mapUnit === u.id ? BTN_SUB_ON : BTN_SUB_OFF)}
                    onClick={() => setMapUnit(u.id)}
                  >
                    {u.label}
                  </button>
                ))}
              </div>
            </div>
          ) : null}
        </div>

        <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
        {metricTopic ? (
          <>
            <div className="shrink-0 border-b border-border px-2.5 py-2">
              <div className="grid grid-cols-4 gap-1">
                {POPULATION_CHANGE_GRID_VIEWS.map((v) => {
                  const isChg = v.id === 'delta' || v.id === 'rate';
                  const on = gridView === v.id;
                  return (
                    <button
                      key={v.id}
                      type="button"
                      className={cn(
                        BTN_VIEW,
                        isChg
                          ? on
                            ? BTN_CHG_ON
                            : BTN_CHG_OFF
                          : on
                            ? BTN_YEAR_ON
                            : BTN_YEAR_OFF
                      )}
                      onClick={() => setGridView(v.id)}
                    >
                      {v.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="min-h-0 flex-1 overflow-hidden border-b border-border px-3 py-2">
              {gridView === 'delta' || gridView === 'rate' ? (
                <DongDeltaBars
                  rows={deltaRows}
                  topic={metricTopic}
                  mode={gridView}
                  selectedDong={selectedDong}
                  onSelect={setSelectedDong}
                />
              ) : (
                <DongCompareBars
                  rows={compareRows}
                  topic={metricTopic}
                  selectedDong={selectedDong}
                  onSelect={setSelectedDong}
                />
              )}
            </div>

            <div className="flex max-h-[280px] min-h-[160px] shrink-0 flex-col px-3 py-2">
              <div className="mb-1.5 shrink-0 text-[11px] font-medium text-muted-foreground">
                행정동 통계
              </div>
              <div className="min-h-0 flex-1 overflow-auto rounded-md border border-border">
                <table className="w-full text-[11px]">
                  <thead className="bg-muted/50 text-muted-foreground">
                    <tr>
                      <th className="px-2 py-1.5 text-left font-medium">행정동</th>
                      <th
                        className={cn(
                          'px-2 py-1.5 text-right font-medium',
                          gridView === 'y2023' && 'bg-teal-50 text-teal-900'
                        )}
                      >
                        2023
                      </th>
                      <th
                        className={cn(
                          'px-2 py-1.5 text-right font-medium',
                          gridView === 'y2025' && 'bg-teal-50 text-teal-900'
                        )}
                      >
                        2025
                      </th>
                      <th
                        className={cn(
                          'px-2 py-1.5 text-right font-medium',
                          gridView === 'delta' && 'bg-rose-50 text-rose-900'
                        )}
                      >
                        증감
                      </th>
                      <th
                        className={cn(
                          'px-2 py-1.5 text-right font-medium',
                          gridView === 'rate' && 'bg-rose-50 text-rose-900'
                        )}
                      >
                        증감율
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {dongRows.map((row) => {
                      const v2023 = dongMetric(row, metricTopic, '2023');
                      const v2025 = dongMetric(row, metricTopic, '2025');
                      const delta = dongMetric(row, metricTopic, 'delta');
                      const rate = dongMetric(row, metricTopic, 'rate');
                      return (
                        <tr
                          key={row.name}
                          className={cn(
                            'cursor-pointer border-t border-border/60 hover:bg-muted/40',
                            selectedDong === row.name && 'bg-primary/10'
                          )}
                          onClick={() =>
                            setSelectedDong(selectedDong === row.name ? null : row.name)
                          }
                        >
                          <td
                            className={cn(
                              'px-2 py-1.5 font-medium',
                              selectedDong === row.name && 'text-primary'
                            )}
                          >
                            {row.name}
                          </td>
                          <td
                            className={cn(
                              'px-2 py-1.5 text-right tabular-nums',
                              gridView === 'y2023' && 'bg-teal-50/70 font-semibold'
                            )}
                          >
                            {formatNum(v2023)}
                          </td>
                          <td
                            className={cn(
                              'px-2 py-1.5 text-right tabular-nums',
                              gridView === 'y2025' && 'bg-teal-50/70 font-semibold'
                            )}
                          >
                            {formatNum(v2025)}
                          </td>
                          <td
                            className={cn(
                              'px-2 py-1.5 text-right tabular-nums',
                              gridView === 'delta' && 'bg-rose-50/70 font-semibold',
                              delta < 0 ? 'text-sky-700' : delta > 0 ? 'text-rose-700' : ''
                            )}
                          >
                            {formatSigned(delta)}
                          </td>
                          <td
                            className={cn(
                              'px-2 py-1.5 text-right tabular-nums',
                              gridView === 'rate' && 'bg-rose-50/70 font-semibold',
                              rate < 0 ? 'text-sky-700' : rate > 0 ? 'text-rose-700' : ''
                            )}
                          >
                            {formatRate(rate)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          </>
        ) : (
          <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden">
            <div className="shrink-0 space-y-1 border-b border-border px-2.5 py-2">
              <button
                type="button"
                className={cn(
                  'flex w-full items-center gap-2 rounded-md px-2 py-2 text-left text-[12px] font-medium transition-colors',
                  settleType == null
                    ? 'bg-primary/10 text-primary'
                    : 'text-foreground hover:bg-muted/50'
                )}
                onClick={() => {
                  setSettleType(null);
                  closeSettleDetail();
                }}
              >
                <span className="inline-block h-2.5 w-2.5 shrink-0 rounded-[2px] bg-foreground/40" />
                <span className="min-w-0 flex-1">전체</span>
                <span className="shrink-0 text-[10px] tabular-nums text-muted-foreground">
                  {typeCandidates.length}건
                </span>
              </button>
              {SPATIAL_TYPES.map((t) => {
                const active = settleType === t.id;
                const count = typeCounts.get(t.id) ?? 0;
                return (
                  <button
                    key={t.id}
                    type="button"
                    className={cn(
                      'flex w-full items-center gap-2 rounded-md px-2 py-2 text-left text-[12px] font-medium transition-colors',
                      active
                        ? 'bg-primary/10 text-primary'
                        : 'text-foreground hover:bg-muted/50'
                    )}
                    onClick={() => {
                      setSettleType(active ? null : t.id);
                      closeSettleDetail();
                    }}
                  >
                    <span
                      className="inline-block h-2.5 w-2.5 shrink-0 rounded-[2px]"
                      style={{ backgroundColor: t.color }}
                    />
                    <span className="min-w-0 flex-1 truncate">{t.label}</span>
                    <span className="shrink-0 text-[10px] tabular-nums text-muted-foreground">
                      {count}건
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="flex min-h-0 flex-1 flex-col overflow-hidden px-2.5 py-2">
              <div className="mb-1.5 shrink-0 text-[11px] font-medium text-muted-foreground">
                후보 격자
                {settleDef ? ` · ${settleDef.label}` : ' · 전체'}
                <span className="ml-1 tabular-nums">({settleRows.length})</span>
              </div>
              {typeLoadError ? (
                <p className="text-[11px] text-destructive">후보 목록을 불러오지 못했습니다.</p>
              ) : (
                <div className="min-h-0 flex-1 overflow-auto rounded-md border border-border">
                  <table className="w-full table-fixed text-[11px]">
                    <colgroup>
                      {settleShowTypeCol ? <col className="w-[22%]" /> : null}
                      <col className="w-[12%]" />
                      <col className="w-[14%]" />
                      <col className="w-[18%]" />
                      <col />
                    </colgroup>
                    <thead className="sticky top-0 z-[1] bg-muted/90 text-muted-foreground backdrop-blur-sm">
                      <tr>
                        {settleShowTypeCol ? (
                          <th className="px-1.5 py-1.5 text-left font-medium">유형</th>
                        ) : null}
                        <th className="px-1.5 py-1.5 text-right font-medium">순위</th>
                        <th className="px-1.5 py-1.5 text-center font-medium">대표</th>
                        <th className="px-1.5 py-1.5 text-left font-medium">행정동</th>
                        <th className="px-1.5 py-1.5 text-left font-medium">주소</th>
                      </tr>
                    </thead>
                    <tbody>
                      {settleRows.map((m) => {
                        const typeMeta = SPATIAL_TYPES.find((t) => t.id === m.typeCd);
                        return (
                          <tr
                            key={`${m.typeCd}-${m.gridCd}`}
                            className={cn(
                              'cursor-pointer border-t border-border/60 hover:bg-muted/40',
                              selectedGridCd === m.gridCd && settleDetailOpen && 'bg-primary/10'
                            )}
                            onClick={() => openSettleDetail(m)}
                          >
                            {settleShowTypeCol ? (
                              <td className="px-1.5 py-1.5">
                                <span className="inline-flex max-w-full items-center gap-1">
                                  <span
                                    className="inline-block h-2 w-2 shrink-0 rounded-[2px]"
                                    style={{ backgroundColor: typeMeta?.color }}
                                  />
                                  <span className="truncate text-[10px]">
                                    {typeMeta?.label ?? m.typeNm}
                                  </span>
                                </span>
                              </td>
                            ) : null}
                            <td className="px-1.5 py-1.5 text-right tabular-nums text-muted-foreground">
                              {m.rank}
                            </td>
                            <td className="px-1.5 py-1.5 text-center">
                              {m.mainYn ? (
                                <span className="rounded bg-muted px-1 py-0.5 text-[10px] font-medium text-foreground">
                                  대표
                                </span>
                              ) : (
                                <span className="text-muted-foreground">—</span>
                              )}
                            </td>
                            <td className="truncate px-1.5 py-1.5">{m.dong}</td>
                            <td
                              className="truncate px-1.5 py-1.5 text-muted-foreground"
                              title={m.addr}
                            >
                              {m.addr}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {settleDetailOpen && settleDetail ? (
              <SettleTypeDetailSheet item={settleDetail} onClose={closeSettleDetail} />
            ) : null}
          </div>
        )}
        </div>

        {detailOpen && !mapChoroplethEnabled ? (
          <div className="shrink-0 border-t border-amber-200 bg-amber-50 px-2.5 py-1.5 text-[10px] text-amber-900">
            상세 통계 조합에 지도 자료가 없어 격자·행정동 색칠을 잠시 끕니다. 접으면 다시
            켜집니다.
          </div>
        ) : null}

        <div className={cn('min-h-0 shrink-0', detailOpen && 'max-h-[46%] overflow-auto')}>
          <PopulationChangeDetailStats
            open={detailOpen}
            onOpenChange={setDetailOpen}
            slice={detailSlice}
            onSliceChange={applyDetailSlice}
            selectedDong={selectedDong}
            onSelectDong={setSelectedDong}
          />
        </div>
      </div>
    </div>
  );
}
