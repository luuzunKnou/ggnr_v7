'use client';

import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { X } from 'lucide-react';
import { cn } from '@/lib/utils';
import {
  POPULATION_CHANGE_GRID_VIEWS,
  POPULATION_CHANGE_MAP_UNITS,
  POPULATION_CHANGE_TOPICS,
  POPULATION_CHANGE_YEARS,
  populationChangeViewSelectOptions,
  viewsForWho,
  whoMeta,
  type PopulationGridView,
  type PopulationWhoId,
} from './populationChangeConfig';
import { usePopulationChange } from './populationChangeContext';
import {
  SPATIAL_TYPES,
  formatNum,
  formatRate,
  formatSigned,
  settleListValueCols,
  type SpatialTypeCandidate,
} from './populationChangeMockData';
import { defaultWhoList, metricOf, queryDongMetrics } from './populationChangeQuery';
import { popChangeCall } from './populationChangeApi';
import { PopulationChangeResultCharts } from './PopulationChangeResultCharts';

type Props = { onClose: () => void };

function tone(n: number) {
  if (n < 0) return 'text-sky-700';
  if (n > 0) return 'text-rose-700';
  return 'text-muted-foreground';
}

/** 대표 목록용 — 유형별 규모(유입·거주 등)·증감 */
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
  /** 증감·증감율 비교 시작·끝 연 (자료 연도 목록 기준) */
  const [compareFrom, setCompareFrom] = useState(
    () => POPULATION_CHANGE_YEARS[0]?.id ?? 'y2023'
  );
  const [compareTo, setCompareTo] = useState(
    () => POPULATION_CHANGE_YEARS[POPULATION_CHANGE_YEARS.length - 1]?.id ?? 'y2025'
  );

  const metricTopic = topic === 'settleType' ? null : topic;
  const whoOptions = metricTopic ? defaultWhoList(metricTopic) : [];
  /** 정주유형도 연도·증감·증감율 선택 (이후 비교기간 연동용) */
  const viewOptions =
    topic === 'settleType' ? (['y2023', 'y2025', 'delta', 'rate'] as PopulationGridView[]) : viewsForWho(who);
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
        const json = await popChangeCall<SpatialTypeCandidate[]>('loadTypeCandidates');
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
            </>
          ) : null}

          <FieldRow label="조회지표">
            <select
              className="h-7 w-full rounded border border-border bg-background px-2 text-[11px]"
              value={gridView}
              onChange={(e) => setGridView(e.target.value as PopulationGridView)}
            >
              {populationChangeViewSelectOptions(viewOptions).map((v) => (
                <option key={v.id} value={v.id} disabled={disabledViews.has(v.id)}>
                  {v.label}
                </option>
              ))}
            </select>
          </FieldRow>

          {gridView === 'delta' || gridView === 'rate' ? (
            <FieldRow label="비교기간">
              <div className="flex items-center gap-1.5">
                <select
                  className="h-7 min-w-0 flex-1 rounded border border-border bg-background px-1.5 text-[11px]"
                  value={compareFrom}
                  onChange={(e) => {
                    const next = e.target.value as typeof compareFrom;
                    setCompareFrom(next);
                    if (next === compareTo) {
                      const other = POPULATION_CHANGE_YEARS.find((y) => y.id !== next);
                      if (other) setCompareTo(other.id);
                    }
                  }}
                >
                  {POPULATION_CHANGE_YEARS.map((y) => (
                    <option key={y.id} value={y.id}>
                      {y.label}
                    </option>
                  ))}
                </select>
                <span className="shrink-0 text-[10px] text-muted-foreground">→</span>
                <select
                  className="h-7 min-w-0 flex-1 rounded border border-border bg-background px-1.5 text-[11px]"
                  value={compareTo}
                  onChange={(e) => {
                    const next = e.target.value as typeof compareTo;
                    setCompareTo(next);
                    if (next === compareFrom) {
                      const other = POPULATION_CHANGE_YEARS.find((y) => y.id !== next);
                      if (other) setCompareFrom(other.id);
                    }
                  }}
                >
                  {POPULATION_CHANGE_YEARS.map((y) => (
                    <option key={y.id} value={y.id}>
                      {y.label}
                    </option>
                  ))}
                </select>
              </div>
            </FieldRow>
          ) : null}

          {metricTopic ? (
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
          ) : null}
        </div>
        {richError ? (
          <p className="mt-1.5 text-[11px] text-destructive">자료 로드 실패</p>
        ) : null}
      </div>

      {metricTopic ? (
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
          {rankedRows.length === 0 ? (
            <p className="px-3 py-4 text-center text-[11px] text-muted-foreground">
              조회 결과가 없습니다.
            </p>
          ) : (
            <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-hidden px-3 py-2">
              <section className="flex h-1/2 min-h-0 flex-col overflow-hidden rounded border border-border bg-background">
                <div className="sticky top-0 z-[1] flex shrink-0 items-center justify-between gap-2 border-b border-border/70 bg-background px-2 py-1.5">
                  <span className="text-[11px] font-semibold text-foreground">행정동 그래프</span>
                  <span className="text-[10px] text-muted-foreground">
                    {dongRows.length}개 · {viewLabel}
                  </span>
                </div>
                <div className="flex min-h-0 flex-1 flex-col overflow-hidden px-1 pb-1 pt-0.5">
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
                          'flex min-h-0 w-full flex-1 items-center gap-2 rounded px-1.5 text-left text-[11px] hover:bg-muted/50',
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
                        <span className="relative h-[55%] min-h-[0.4rem] max-h-2.5 min-w-0 flex-1 rounded-sm bg-slate-100 dark:bg-slate-800">
                          <span
                            className={cn('absolute inset-y-0 left-0 rounded-sm', bar)}
                            style={{ width: `${widthPct}%` }}
                          />
                        </span>
                        <span
                          className={cn(
                            'w-[3.5rem] shrink-0 text-right tabular-nums',
                            value === 0
                              ? 'text-muted-foreground/45'
                              : gridView === 'delta' || gridView === 'rate'
                                ? tone(value)
                                : undefined
                          )}
                        >
                          {formatMetric(row)}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </section>

              <section className="flex h-1/2 min-h-0 flex-col overflow-hidden">
                {metricTopic ? (
                  <PopulationChangeResultCharts
                    topic={metricTopic}
                    who={who}
                    gridView={gridView}
                    dongRows={dongRows}
                    selectedDong={selectedDong}
                    count={dongRows.length}
                  />
                ) : null}
              </section>
            </div>
          )}
        </div>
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
                            const cols = settleListValueCols(settleType, gridView);
                            return (
                              <div className="overflow-hidden rounded border border-border">
                                <table className="w-full text-[11px]">
                                  <thead className="bg-slate-100 text-muted-foreground dark:bg-slate-900">
                                    <tr>
                                      <th className="px-2 py-1.5 text-left font-semibold">격자번호</th>
                                      <th className="px-2 py-1.5 text-left font-semibold">주소</th>
                                      {cols.map((col) => (
                                        <th
                                          key={col.key}
                                          className="px-2 py-1.5 text-right font-semibold"
                                        >
                                          {col.label}
                                        </th>
                                      ))}
                                    </tr>
                                  </thead>
                                  <tbody>
                                    {mains.map((row) => {
                                      const active = selectedGridCd === row.gridCd;
                                      return (
                                        <tr
                                          key={row.gridCd}
                                          className={cn(
                                            'cursor-pointer border-t border-border/70 hover:bg-muted/50',
                                            active && 'bg-primary/10'
                                          )}
                                          onClick={() => selectGrid(row.gridCd, row.dong)}
                                          title={`${row.dong || ''} · ${row.rank}위`}
                                        >
                                          <td
                                            className={cn(
                                              'max-w-[6rem] truncate px-2 py-1.5 tabular-nums',
                                              active
                                                ? 'font-semibold text-primary'
                                                : 'font-medium'
                                            )}
                                          >
                                            {row.gridCd}
                                          </td>
                                          <td
                                            className="max-w-[6.5rem] truncate px-2 py-1.5 text-muted-foreground"
                                            title={row.addr}
                                          >
                                            {row.addr || '—'}
                                          </td>
                                          {cols.map((col) => {
                                            const cell = col.of(row);
                                            const signed =
                                              col.key === 'delta' || col.key === 'rate';
                                            return (
                                              <td
                                                key={col.key}
                                                className={cn(
                                                  'px-2 py-1.5 text-right tabular-nums',
                                                  signed && cell.n != null
                                                    ? tone(cell.n)
                                                    : undefined
                                                )}
                                              >
                                                {cell.text}
                                              </td>
                                            );
                                          })}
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
