'use client';

import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { withBasePath } from '@/lib/basePath';
import {
  POPULATION_CHANGE_GRID_VIEWS,
  POPULATION_CHANGE_MAP_UNITS,
  POPULATION_CHANGE_TOPICS,
  POPULATION_CHANGE_TYPE_CANDIDATES_URL,
  viewsForWho,
  whoMeta,
  type PopulationWhoId,
} from './populationChangeConfig';
import { usePopulationChange } from './populationChangeContext';
import {
  SPATIAL_TYPES,
  formatNum,
  formatRate,
  formatSigned,
  type SpatialTypeCandidate,
} from './populationChangeMockData';
import { defaultWhoList, metricOf, queryDongMetrics } from './populationChangeQuery';

type Props = { onClose: () => void };

function tone(n: number) {
  if (n < 0) return 'text-sky-700';
  if (n > 0) return 'text-rose-700';
  return 'text-muted-foreground';
}

/** 대표 목록용 — 유형별 규모(유입·거주 등)·증감 */
function mainMetricCols(typeCd: string): { scaleLabel: string; deltaLabel: string } {
  if (typeCd === 'ACTIVE') return { scaleLabel: '유입', deltaLabel: '증감' };
  if (typeCd === 'FOREIGN') return { scaleLabel: '외국인', deltaLabel: '증감' };
  if (typeCd === 'AGING') return { scaleLabel: '고령률', deltaLabel: '증감' };
  return { scaleLabel: '정주', deltaLabel: '증감' };
}

function mainScaleValue(row: SpatialTypeCandidate): string {
  if (row.typeCd === 'ACTIVE') return row.in25 != null ? formatNum(row.in25) : '—';
  if (row.typeCd === 'FOREIGN') return row.f25c != null ? formatNum(row.f25c) : '—';
  if (row.typeCd === 'AGING') return row.ageRtn != null ? formatRate(row.ageRtn) : '—';
  return row.r25n != null ? formatNum(row.r25n) : '—';
}

function mainDeltaValue(row: SpatialTypeCandidate): { text: string; n: number | null } {
  if (row.typeCd === 'ACTIVE') {
    return { text: row.inchg != null ? formatSigned(row.inchg) : '—', n: row.inchg };
  }
  if (row.typeCd === 'FOREIGN') {
    return { text: row.fchgc != null ? formatSigned(row.fchgc) : '—', n: row.fchgc };
  }
  if (row.typeCd === 'AGING') {
    return { text: '—', n: null };
  }
  return {
    text: row.rchgn != null ? formatSigned(row.rchgn) : '—',
    n: row.rchgn,
  };
}

/** 표형: 왼쪽 항목명 | 오른쪽 컨트롤(가로 꽉 채움) */
function FieldRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[4.5rem_minmax(0,1fr)] items-center gap-x-2 border-b border-border/70 py-1.5 last:border-b-0">
      <div className="text-[11px] font-medium text-muted-foreground">{label}</div>
      <div className="min-w-0 w-full">{children}</div>
    </div>
  );
}

function ChipGroup({
  options,
  value,
  onChange,
  disabledIds,
  layout = 'row',
}: {
  options: { id: string; label: string }[];
  value: string;
  onChange: (id: string) => void;
  disabledIds?: Set<string>;
  /** row: 가로 균등, stack: 세로 한 줄씩(긴 라벨) */
  layout?: 'row' | 'stack';
}) {
  const wrap = layout === 'row' && options.length > 5;
  return (
    <div
      className={cn(
        'w-full gap-1',
        layout === 'stack' ? 'flex flex-col' : cn('grid', wrap && 'grid-cols-4')
      )}
      style={
        layout === 'stack' || wrap
          ? undefined
          : { gridTemplateColumns: `repeat(${Math.max(options.length, 1)}, minmax(0, 1fr))` }
      }
    >
      {options.map((opt) => {
        const disabled = disabledIds?.has(opt.id);
        const active = value === opt.id;
        return (
          <button
            key={opt.id}
            type="button"
            disabled={disabled}
            aria-pressed={active}
            onClick={() => onChange(opt.id)}
            className={cn(
              'w-full rounded border px-2 py-1.5 text-[11px] disabled:cursor-not-allowed disabled:opacity-35',
              layout === 'stack' ? 'text-left' : 'truncate text-center px-1 py-1',
              active
                ? 'border-slate-800 bg-slate-800 font-medium text-white dark:border-slate-100 dark:bg-slate-100 dark:text-slate-900'
                : 'border-border bg-background text-muted-foreground hover:text-foreground'
            )}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}

export function PopulationChangePanel({ onClose }: Props) {
  const {
    topic,
    setTopic,
    who,
    setWho,
    mapUnit,
    setMapUnit,
    gridView,
    setGridView,
    settleType,
    setSettleType,
    selectedDong,
    setSelectedDong,
    selectedGridCd,
    selectGrid,
    richData,
    richError,
  } = usePopulationChange();

  const [typeCandidates, setTypeCandidates] = useState<SpatialTypeCandidate[]>([]);
  const [typeLoadError, setTypeLoadError] = useState(false);

  const metricTopic = topic === 'settleType' ? null : topic;
  const whoOptions = metricTopic ? defaultWhoList(metricTopic) : [];
  const viewOptions = viewsForWho(who);
  const disabledViews = useMemo(
    () => new Set(POPULATION_CHANGE_GRID_VIEWS.map((v) => v.id).filter((id) => !viewOptions.includes(id))),
    [viewOptions]
  );

  const sexOptions = whoOptions.filter((w) => w.group === 'sex' || w.id === 'all');
  const ageOptions = whoOptions.filter((w) => w.group === 'age');
  const monthOptions = whoOptions.filter((w) => w.group === 'month');
  const whoGroup = whoMeta(who)?.group ?? 'all';

  useEffect(() => {
    let cancelled = false;
    void (async () => {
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
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const clearSelection = () => {
    setSelectedDong(null);
    selectGrid(null);
  };

  /** 좌측 결과는 항상 행정동 단위 */
  const dongRows = useMemo(() => {
    if (!richData || !metricTopic) return [];
    return queryDongMetrics({ data: richData, topic: metricTopic, who });
  }, [richData, metricTopic, who]);

  /** 가나다 고정 순 — 지표 바꿔도 위치 유지 */
  const rankedRows = useMemo(() => {
    const rows = [...dongRows];
    rows.sort((a, b) => a.name.localeCompare(b.name, 'ko'));
    return rows;
  }, [dongRows]);

  const chartMax = Math.max(...rankedRows.map((r) => Math.abs(metricOf(r, gridView))), 1);

  const formatMetric = (row: (typeof dongRows)[number]) => {
    if (gridView === 'rate') return row.rate == null ? '—' : formatRate(row.rate);
    if (gridView === 'delta') return formatSigned(metricOf(row, gridView));
    return formatNum(metricOf(row, gridView));
  };

  const typeCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const c of typeCandidates) map.set(c.typeCd, (map.get(c.typeCd) ?? 0) + 1);
    return map;
  }, [typeCandidates]);

  const viewLabel = POPULATION_CHANGE_GRID_VIEWS.find((v) => v.id === gridView)?.label ?? '';

  const pickDong = (name: string) => {
    setSelectedDong(selectedDong === name ? null : name);
  };

  return (
    <div className="flex h-full min-h-0 flex-col bg-background text-foreground">
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-border px-3 py-1.5">
        <div className="min-w-0 text-sm font-semibold">인구변화 통계</div>
        <button
          type="button"
          onClick={onClose}
          className="shrink-0 rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
          title="닫기"
          aria-label="닫기"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="shrink-0 border-b border-border px-3 py-2">
        <div className="mb-1 text-[12px] font-semibold">검색조건</div>
        <div className="rounded border border-border bg-muted/15 px-2">
          <FieldRow label="통계구분">
            <ChipGroup
              options={POPULATION_CHANGE_TOPICS.map((t) => ({ id: t.id, label: t.label }))}
              value={topic}
              onChange={(id) => setTopic(id as typeof topic)}
            />
          </FieldRow>

          {metricTopic ? (
            <>
              {monthOptions.length > 0 ? (
                <FieldRow label="월">
                  <ChipGroup
                    options={[
                      { id: 'all', label: '연간' },
                      ...monthOptions.map((m) => ({ id: m.id, label: m.label })),
                    ]}
                    value={who}
                    onChange={(id) => setWho(id as PopulationWhoId)}
                  />
                </FieldRow>
              ) : (
                <>
                  <FieldRow label="성별">
                    <ChipGroup
                      options={sexOptions.map((o) => ({ id: o.id, label: o.label }))}
                      value={whoGroup === 'age' ? '' : who}
                      onChange={(id) => setWho(id as PopulationWhoId)}
                    />
                  </FieldRow>
                  {ageOptions.length > 0 ? (
                    <FieldRow label="연령">
                      <select
                        className="h-7 w-full rounded border border-border bg-background px-2 text-[11px]"
                        value={whoGroup === 'age' ? who : ''}
                        onChange={(e) => {
                          const v = e.target.value as PopulationWhoId | '';
                          setWho(v || 'all');
                        }}
                      >
                        <option value="">전체</option>
                        {ageOptions.map((o) => (
                          <option key={o.id} value={o.id}>
                            {o.label}
                          </option>
                        ))}
                      </select>
                    </FieldRow>
                  ) : null}
                </>
              )}

              <FieldRow label="조회지표">
                <ChipGroup
                  options={POPULATION_CHANGE_GRID_VIEWS.map((v) => ({ id: v.id, label: v.label }))}
                  value={gridView}
                  onChange={(id) => setGridView(id as typeof gridView)}
                  disabledIds={disabledViews}
                />
              </FieldRow>

              <FieldRow label="지도표현">
                <ChipGroup
                  options={POPULATION_CHANGE_MAP_UNITS.map((u) => ({
                    id: u.id,
                    label: u.label,
                  }))}
                  value={mapUnit}
                  onChange={(id) => setMapUnit(id as typeof mapUnit)}
                />
              </FieldRow>
            </>
          ) : null}
        </div>
        {richError ? (
          <p className="mt-1.5 text-[11px] text-destructive">자료 로드 실패</p>
        ) : null}
      </div>

      {metricTopic ? (
        <>
          <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
            <div className="flex shrink-0 items-center justify-between gap-2 border-b border-border px-3 py-1.5">
              <span className="text-sm font-semibold">행정동 결과</span>
              <span className="text-[11px] text-muted-foreground">
                {dongRows.length}개 · {viewLabel}
              </span>
            </div>

            {rankedRows.length === 0 ? (
              <p className="px-3 py-4 text-center text-[11px] text-muted-foreground">
                조회 결과가 없습니다.
              </p>
            ) : (
              <div className="flex min-h-0 flex-1 flex-col overflow-hidden px-3 pb-2.5 pt-1.5">
                {/* 남은 높이를 그래프·표가 절반씩 채움 */}
                <section className="flex min-h-0 flex-1 flex-col overflow-hidden border-b border-border pb-1.5">
                  <div className="shrink-0 pb-1 text-sm font-semibold text-foreground">
                    결과 그래프
                  </div>
                  <div className="flex min-h-0 flex-1 flex-col">
                    {rankedRows.map((row) => {
                      const value = metricOf(row, gridView);
                      const active = selectedDong === row.name;
                      const widthPct = Math.max(2, (Math.abs(value) / chartMax) * 100);
                      const bar =
                        gridView === 'delta' || gridView === 'rate'
                          ? value < 0
                            ? 'bg-sky-500'
                            : value > 0
                              ? 'bg-rose-500'
                              : 'bg-slate-400'
                          : 'bg-teal-700';
                      return (
                        <button
                          key={`c-${row.id}`}
                          type="button"
                          className={cn(
                            'flex min-h-0 w-full flex-1 items-center gap-2 rounded px-1 text-left text-[11px] hover:bg-muted/60',
                            active && 'bg-primary/10'
                          )}
                          onClick={() => pickDong(row.name)}
                        >
                          <span
                            className={cn(
                              'w-[4.5rem] shrink-0 truncate',
                              active ? 'font-semibold text-primary' : 'font-medium'
                            )}
                          >
                            {row.name}
                          </span>
                          <span className="relative h-[55%] min-h-[0.5rem] max-h-3.5 min-w-0 flex-1 rounded-sm bg-slate-100 dark:bg-slate-800">
                            <span
                              className={cn('absolute inset-y-0 left-0 rounded-sm', bar)}
                              style={{ width: `${widthPct}%` }}
                            />
                          </span>
                          <span
                            className={cn(
                              'w-[3.5rem] shrink-0 text-right tabular-nums',
                              gridView === 'delta' || gridView === 'rate' ? tone(value) : undefined
                            )}
                          >
                            {formatMetric(row)}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </section>

                <section className="flex min-h-0 flex-1 flex-col overflow-hidden pt-1.5">
                  <div className="shrink-0 pb-1 text-sm font-semibold text-foreground">결과 표</div>
                  <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded border border-border text-[11px]">
                    <div
                      className={cn(
                        'grid shrink-0 bg-slate-100 text-muted-foreground dark:bg-slate-900',
                        who.startsWith('month_')
                          ? 'grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]'
                          : 'grid-cols-[minmax(0,1.2fr)_repeat(4,minmax(0,1fr))]'
                      )}
                    >
                      <div className="px-1.5 py-1.5 font-semibold">행정동</div>
                      {!who.startsWith('month_') ? (
                        <>
                          <div
                            className={cn(
                              'px-1.5 py-1.5 text-right font-semibold',
                              gridView === 'y2023' &&
                                'bg-amber-100 text-foreground dark:bg-amber-950/50'
                            )}
                          >
                            2023
                          </div>
                          <div
                            className={cn(
                              'px-1.5 py-1.5 text-right font-semibold',
                              gridView === 'y2025' &&
                                'bg-amber-100 text-foreground dark:bg-amber-950/50'
                            )}
                          >
                            2025
                          </div>
                          <div
                            className={cn(
                              'px-1.5 py-1.5 text-right font-semibold',
                              gridView === 'delta' &&
                                'bg-amber-100 text-foreground dark:bg-amber-950/50'
                            )}
                          >
                            증감
                          </div>
                          <div
                            className={cn(
                              'px-1.5 py-1.5 text-right font-semibold',
                              gridView === 'rate' &&
                                'bg-amber-100 text-foreground dark:bg-amber-950/50'
                            )}
                          >
                            증감율
                          </div>
                        </>
                      ) : (
                        <div className="bg-amber-100 px-1.5 py-1.5 text-right font-semibold text-foreground dark:bg-amber-950/50">
                          인구
                        </div>
                      )}
                    </div>
                    <div className="flex min-h-0 flex-1 flex-col">
                      {rankedRows.map((row) => {
                        const active = selectedDong === row.name;
                        return (
                          <button
                            key={row.id}
                            type="button"
                            className={cn(
                              'grid min-h-0 w-full flex-1 items-center border-t border-border/70 text-left hover:bg-muted/50',
                              who.startsWith('month_')
                                ? 'grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]'
                                : 'grid-cols-[minmax(0,1.2fr)_repeat(4,minmax(0,1fr))]',
                              active && 'bg-primary/10'
                            )}
                            onClick={() => pickDong(row.name)}
                          >
                            <span
                              className={cn(
                                'truncate px-1.5 font-medium',
                                active && 'text-primary'
                              )}
                            >
                              {row.name}
                            </span>
                            {!who.startsWith('month_') ? (
                              <>
                                <span
                                  className={cn(
                                    'h-full px-1.5 text-right tabular-nums leading-[inherit]',
                                    'flex items-center justify-end',
                                    gridView === 'y2023' && 'bg-amber-50 dark:bg-amber-950/30'
                                  )}
                                >
                                  {formatNum(row.v2023)}
                                </span>
                                <span
                                  className={cn(
                                    'flex h-full items-center justify-end px-1.5 text-right tabular-nums',
                                    gridView === 'y2025' && 'bg-amber-50 dark:bg-amber-950/30'
                                  )}
                                >
                                  {formatNum(row.v2025)}
                                </span>
                                <span
                                  className={cn(
                                    'flex h-full items-center justify-end px-1.5 text-right tabular-nums',
                                    tone(row.delta),
                                    gridView === 'delta' && 'bg-amber-50 dark:bg-amber-950/30'
                                  )}
                                >
                                  {formatSigned(row.delta)}
                                </span>
                                <span
                                  className={cn(
                                    'flex h-full items-center justify-end px-1.5 text-right tabular-nums',
                                    row.rate == null
                                      ? 'text-muted-foreground'
                                      : tone(row.rate),
                                    gridView === 'rate' && 'bg-amber-50 dark:bg-amber-950/30'
                                  )}
                                >
                                  {row.rate == null ? '—' : formatRate(row.rate)}
                                </span>
                              </>
                            ) : (
                              <span className="flex h-full items-center justify-end bg-amber-50 px-1.5 text-right tabular-nums dark:bg-amber-950/30">
                                {formatNum(row.v2025)}
                              </span>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </section>
              </div>
            )}
          </div>
        </>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
          <div className="shrink-0 border-b border-border px-3 py-1.5 text-[11px] font-semibold">
            유형 결과
          </div>
          <div className="min-h-0 flex-1 space-y-3 overflow-auto px-3 py-2 scrollbar-thin">
            {typeLoadError ? (
              <p className="text-[11px] text-destructive">후보 목록을 불러오지 못했습니다.</p>
            ) : (
              <>
                <div className="overflow-hidden rounded border border-border">
                  <table className="w-full text-[11px]">
                    <thead className="bg-slate-100 text-muted-foreground dark:bg-slate-900">
                      <tr>
                        <th className="px-2 py-1.5 text-left font-semibold">유형</th>
                        <th className="px-2 py-1.5 text-right font-semibold">후보</th>
                        <th className="px-2 py-1.5 text-right font-semibold">대표</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(() => {
                        const totalMains = typeCandidates.filter((c) => c.mainYn).length;
                        const allActive = settleType == null;
                        return (
                          <tr
                            className={cn(
                              'cursor-pointer border-t border-border/70 hover:bg-muted/50',
                              allActive && 'bg-primary/10'
                            )}
                            onClick={() => {
                              setSettleType(null);
                              clearSelection();
                            }}
                          >
                            <td className="px-2 py-1.5 font-medium">전체</td>
                            <td className="px-2 py-1.5 text-right tabular-nums">
                              {typeCandidates.length}
                            </td>
                            <td className="px-2 py-1.5 text-right tabular-nums">{totalMains}</td>
                          </tr>
                        );
                      })()}
                      {SPATIAL_TYPES.map((t) => {
                        const active = settleType === t.id;
                        const mains = typeCandidates.filter(
                          (c) => c.typeCd === t.id && c.mainYn
                        ).length;
                        return (
                          <tr
                            key={t.id}
                            className={cn(
                              'cursor-pointer border-t border-border/70 hover:bg-muted/50',
                              active && 'bg-primary/10'
                            )}
                            onClick={() => {
                              setSettleType(t.id);
                              clearSelection();
                            }}
                          >
                            <td className="px-2 py-1.5">
                              <span className="inline-flex items-center gap-1.5">
                                <span
                                  className="inline-block h-2.5 w-2.5 rounded-[2px]"
                                  style={{ backgroundColor: t.color }}
                                />
                                {t.label}
                              </span>
                            </td>
                            <td className="px-2 py-1.5 text-right tabular-nums">
                              {typeCounts.get(t.id) ?? 0}
                            </td>
                            <td className="px-2 py-1.5 text-right tabular-nums">{mains}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {settleType ? (
                  (() => {
                    const meta = SPATIAL_TYPES.find((t) => t.id === settleType);
                    const rows = typeCandidates.filter((c) => c.typeCd === settleType);
                    const mains = [...rows.filter((c) => c.mainYn)].sort(
                      (a, b) => a.rank - b.rank
                    );
                    const dongSet = new Set(rows.map((c) => c.dong).filter(Boolean));
                    const mainDongs = [...new Set(mains.map((m) => m.dong).filter(Boolean))];
                    return (
                      <>
                        <section className="space-y-1.5">
                          <div className="text-[11px] font-semibold">유형 정보</div>
                          <div className="overflow-hidden rounded border border-border text-[11px]">
                            <dl className="divide-y divide-border/70">
                              <div className="grid grid-cols-[4.5rem_1fr] gap-x-2 px-2.5 py-1.5">
                                <dt className="text-muted-foreground">유형</dt>
                                <dd className="inline-flex items-center gap-1.5 font-medium">
                                  {meta ? (
                                    <span
                                      className="inline-block h-2.5 w-2.5 rounded-[2px]"
                                      style={{ backgroundColor: meta.color }}
                                    />
                                  ) : null}
                                  {meta?.label ?? '—'}
                                </dd>
                              </div>
                              <div className="grid grid-cols-[4.5rem_1fr] gap-x-2 px-2.5 py-1.5">
                                <dt className="text-muted-foreground">후보</dt>
                                <dd className="tabular-nums">{rows.length}곳</dd>
                              </div>
                              <div className="grid grid-cols-[4.5rem_1fr] gap-x-2 px-2.5 py-1.5">
                                <dt className="text-muted-foreground">대표</dt>
                                <dd className="tabular-nums">{mains.length}곳</dd>
                              </div>
                              <div className="grid grid-cols-[4.5rem_1fr] gap-x-2 px-2.5 py-1.5">
                                <dt className="text-muted-foreground">행정동</dt>
                                <dd className="tabular-nums">
                                  {dongSet.size}개
                                  {mainDongs.length ? (
                                    <span className="ml-1 text-muted-foreground">
                                      (대표 {mainDongs.join('·')})
                                    </span>
                                  ) : null}
                                </dd>
                              </div>
                            </dl>
                          </div>
                        </section>

                        <section className="space-y-1.5">
                          <div className="text-[11px] font-semibold">대표 목록</div>
                          {(() => {
                            const cols = mainMetricCols(settleType);
                            return (
                              <div className="overflow-hidden rounded border border-border">
                                <table className="w-full text-[11px]">
                                  <thead className="bg-slate-100 text-muted-foreground dark:bg-slate-900">
                                    <tr>
                                      <th className="px-2 py-1.5 text-left font-semibold">순위</th>
                                      <th className="px-2 py-1.5 text-left font-semibold">행정동</th>
                                      <th className="px-2 py-1.5 text-right font-semibold">
                                        {cols.scaleLabel}
                                      </th>
                                      <th className="px-2 py-1.5 text-right font-semibold">
                                        {cols.deltaLabel}
                                      </th>
                                    </tr>
                                  </thead>
                                  <tbody>
                                    {mains.map((row, i) => {
                                      const active = selectedGridCd === row.gridCd;
                                      const delta = mainDeltaValue(row);
                                      return (
                                        <tr
                                          key={row.gridCd}
                                          className={cn(
                                            'cursor-pointer border-t border-border/70 hover:bg-muted/50',
                                            active && 'bg-primary/10'
                                          )}
                                          onClick={() => selectGrid(row.gridCd, row.dong)}
                                          title={row.addr}
                                        >
                                          <td className="whitespace-nowrap px-2 py-1.5 tabular-nums text-muted-foreground">
                                            대표{i + 1}
                                            <span className="ml-1 text-[10px]">({row.rank}위)</span>
                                          </td>
                                          <td className="whitespace-nowrap px-2 py-1.5">
                                            {row.dong || '—'}
                                          </td>
                                          <td className="px-2 py-1.5 text-right tabular-nums">
                                            {mainScaleValue(row)}
                                          </td>
                                          <td
                                            className={cn(
                                              'px-2 py-1.5 text-right tabular-nums',
                                              delta.n != null
                                                ? tone(delta.n)
                                                : 'text-muted-foreground'
                                            )}
                                          >
                                            {delta.text}
                                          </td>
                                        </tr>
                                      );
                                    })}
                                  </tbody>
                                </table>
                              </div>
                            );
                          })()}
                        </section>
                      </>
                    );
                  })()
                ) : null}
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
