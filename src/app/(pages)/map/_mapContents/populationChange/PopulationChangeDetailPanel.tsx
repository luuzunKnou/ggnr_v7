'use client';

import { useEffect, useMemo, useState } from 'react';
import { Search, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { MapSideDetailScroll } from '../../_mapComponents/MapSideDetailScroll';
import {
  populationChangeMetricColumns,
  populationChangeYearLabel,
  whoMeta,
  type PopulationGridView,
  type PopulationMetricColumn,
  type PopulationWhoId,
} from './populationChangeConfig';
import { usePopulationChange } from './populationChangeContext';
import {
  formatNum,
  formatRate,
  formatSigned,
  settleListValueCols,
  SPATIAL_TYPES,
  type SpatialTypeCandidate,
} from './populationChangeMockData';
import {
  metricOf,
  queryBreakdown,
  queryGridMetrics,
  queryScopeTotals,
  type PlaceMetric,
} from './populationChangeQuery';
import { PopulationGridDetailModal } from './PopulationGridDetailModal';
import { popChangeCall } from './populationChangeApi';

const GRID_ROW_ATTR = 'data-popchg-grid-row';

function scrollSelectedGridRowIntoView(gridCd: string) {
  const escaped =
    typeof CSS !== 'undefined' && typeof CSS.escape === 'function'
      ? CSS.escape(gridCd)
      : gridCd.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
  const el = document.querySelector<HTMLElement>(`[${GRID_ROW_ATTR}="${escaped}"]`);
  el?.scrollIntoView({ block: 'start', inline: 'nearest', behavior: 'smooth' });
}

function tone(n: number) {
  if (n < 0) return 'text-sky-700';
  if (n > 0) return 'text-rose-700';
  return 'text-muted-foreground';
}

function BreakdownBars({
  rows,
  view,
}: {
  rows: { id: string; label: string; v2023: number; v2025: number; delta: number }[];
  view: PopulationGridView;
}) {
  const values = rows.map((r) => {
    if (view === 'y2023') return r.v2023;
    if (view === 'y2025') return r.v2025;
    if (view === 'delta') return r.delta;
    if (view === 'rate') return r.v2023 === 0 ? 0 : (r.delta / r.v2023) * 100;
    return r.v2025;
  });
  const max = Math.max(...values.map((v) => Math.abs(v)), 1);
  const signed = view === 'delta' || view === 'rate';
  return (
    <div className="space-y-1">
      {rows.map((row, i) => {
        const value = values[i]!;
        const widthPct = Math.max(3, (Math.abs(value) / max) * 100);
        const bar = signed
          ? value < 0
            ? 'bg-sky-500/80'
            : value > 0
              ? 'bg-rose-500/80'
              : 'bg-muted-foreground/40'
          : 'bg-teal-600/85';
        return (
          <div key={row.id} className="flex items-center gap-2 text-[11px]">
            <span className="w-14 shrink-0 truncate text-muted-foreground">{row.label}</span>
            <span className="relative h-3 min-w-0 flex-1 overflow-hidden rounded-sm bg-muted">
              <span
                className={cn('absolute inset-y-0 left-0 rounded-sm', bar)}
                style={{ width: `${widthPct}%` }}
              />
            </span>
            <span
              className={cn(
                'w-12 shrink-0 text-right tabular-nums',
                signed ? tone(value) : undefined
              )}
            >
              {view === 'rate'
                ? formatRate(value)
                : view === 'delta'
                  ? formatSigned(value)
                  : formatNum(value)}
            </span>
          </div>
        );
      })}
    </div>
  );
}

function formatMetricCol(
  row: PlaceMetric,
  col: PopulationMetricColumn
): { text: string; n: number | null } {
  if (col.key === 'year' || col.key === 'from' || col.key === 'to') {
    const n = metricOf(row, col.view);
    return { text: formatNum(n), n };
  }
  if (col.key === 'month') return { text: formatNum(row.v2025), n: row.v2025 };
  if (col.key === 'delta') return { text: formatSigned(row.delta), n: row.delta };
  return {
    text: row.rate == null ? '—' : formatRate(row.rate),
    n: row.rate,
  };
}

export function PopulationChangeDetailPanel() {
  const {
    topic,
    who,
    gridView,
    richData,
    selectedDong,
    selectedGridCd,
    selectGrid,
    gridListScrollKey,
    setSelectedDong,
    settleType,
    setSettleType,
  } = usePopulationChange();

  const [typeCandidates, setTypeCandidates] = useState<SpatialTypeCandidate[]>([]);

  const [gridAddrQuery, setGridAddrQuery] = useState('');
  const [gridModalOpen, setGridModalOpen] = useState(false);

  /** 지도에서 격자 선택 시 — 목록 스크롤(+ 인구 주제만 상세 모달) */
  useEffect(() => {
    if (!selectedGridCd || gridListScrollKey <= 0) return;
    if (topic !== 'settleType') setGridModalOpen(true);
    const id = window.setTimeout(() => scrollSelectedGridRowIntoView(selectedGridCd), 0);
    return () => window.clearTimeout(id);
  }, [gridListScrollKey, selectedGridCd, topic]);

  useEffect(() => {
    setGridAddrQuery('');
  }, [selectedDong]);

  useEffect(() => {
    if (!selectedGridCd) setGridModalOpen(false);
  }, [selectedGridCd]);

  useEffect(() => {
    if (topic !== 'settleType') return;
    let cancelled = false;
    void (async () => {
      try {
        const json = await popChangeCall<SpatialTypeCandidate[]>('loadTypeCandidates');
        if (!cancelled) setTypeCandidates(json);
      } catch {
        if (!cancelled) setTypeCandidates([]);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [topic]);

  const clear = () => {
    setSelectedDong(null);
    selectGrid(null);
    if (topic === 'settleType') setSettleType(null);
  };

  const selectedGrid = useMemo(() => {
    if (!richData || topic === 'settleType' || !selectedGridCd) return null;
    return (
      queryGridMetrics({
        data: richData,
        topic,
        who,
        dongFilter: selectedDong,
      }).find((r) => r.id === selectedGridCd) ?? null
    );
  }, [richData, topic, who, selectedGridCd, selectedDong]);

  /** 상세 제목은 행정동 기준 (격자 클릭은 지도 이동·강조용) */
  const placeName = selectedDong || selectedGrid?.addr1 || selectedGrid?.name || null;

  const totals = useMemo(() => {
    if (!richData || topic === 'settleType') return null;
    if (!selectedDong) return selectedGrid;
    return queryScopeTotals({
      data: richData,
      topic,
      who,
      mapUnit: 'dong',
      selectedDong,
    });
  }, [richData, topic, who, selectedDong, selectedGrid]);

  const breakdown = useMemo(() => {
    if (!richData || topic === 'settleType') return [];
    if (!selectedDong && !selectedGridCd) return [];
    return queryBreakdown({
      data: richData,
      topic,
      selectedDong,
      selectedGridId: selectedGridCd,
    });
  }, [richData, topic, selectedDong, selectedGridCd]);

  const scopedGrids = useMemo(() => {
    if (!richData || topic === 'settleType' || !selectedDong) return [];
    const rows = queryGridMetrics({
      data: richData,
      topic,
      who,
      dongFilter: selectedDong,
    });
    rows.sort((a, b) => {
      const aHas = a.v2023 !== 0 || a.v2025 !== 0;
      const bHas = b.v2023 !== 0 || b.v2025 !== 0;
      if (aHas !== bHas) return aHas ? -1 : 1;
      const av = Math.abs(metricOf(a, gridView));
      const bv = Math.abs(metricOf(b, gridView));
      if (av !== bv) return bv - av;
      return a.id.localeCompare(b.id, 'ko');
    });
    return rows;
  }, [richData, topic, who, selectedDong, gridView]);

  const filteredGrids = useMemo(() => {
    const q = gridAddrQuery.trim().toLowerCase();
    if (!q) return scopedGrids;
    return scopedGrids.filter(
      (r) => r.id.toLowerCase().includes(q) || r.name.toLowerCase().includes(q)
    );
  }, [scopedGrids, gridAddrQuery]);

  const settleRows = useMemo(() => {
    const rows = settleType
      ? typeCandidates.filter((c) => c.typeCd === settleType)
      : typeCandidates;
    return rows.sort((a, b) => a.rank - b.rank);
  }, [typeCandidates, settleType]);

  /** 상세 목록 — 행정동별 그룹 (대표 우선·순위순) */
  const settleByDong = useMemo(() => {
    const map = new Map<string, typeof settleRows>();
    for (const row of settleRows) {
      const key = row.dong?.trim() || '미분류';
      const list = map.get(key) ?? [];
      list.push(row);
      map.set(key, list);
    }
    for (const list of map.values()) {
      list.sort((a, b) => {
        if (a.mainYn !== b.mainYn) return a.mainYn ? -1 : 1;
        return a.rank - b.rank;
      });
    }
    return [...map.entries()].sort((a, b) => a[0].localeCompare(b[0], 'ko'));
  }, [settleRows]);

  const selectedSettle = selectedGridCd
    ? typeCandidates.find((c) => c.gridCd === selectedGridCd) ?? null
    : null;

  if (topic === 'settleType') {
    if (!settleType && !selectedSettle) return null;
    const typeMeta = selectedSettle
      ? SPATIAL_TYPES.find((t) => t.id === selectedSettle.typeCd)
      : SPATIAL_TYPES.find((t) => t.id === settleType);
    const title = typeMeta?.label || '정주유형';
    const mainCount = settleRows.filter((r) => r.mainYn).length;

    return (
      <div className="flex h-full min-h-0 flex-col bg-background">
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-border px-3 py-1.5">
          <div className="min-w-0">
            <div className="truncate text-sm font-semibold" title={title}>
              {title}
            </div>
            <div className="truncate text-[11px] text-muted-foreground">
              대표 {mainCount}곳 · 후보 {settleRows.length}곳 · 행정동 {settleByDong.length}개
              {selectedSettle ? (
                <span className="ml-1.5 text-foreground">
                  · {selectedSettle.gridCd}
                  {selectedSettle.addr ? ` · ${selectedSettle.addr}` : ''}
                </span>
              ) : null}
            </div>
          </div>
          <button
            type="button"
            onClick={clear}
            className="shrink-0 rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
            title="닫기"
            aria-label="닫기"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <MapSideDetailScroll className="min-h-0 flex-1 space-y-3 p-3">
          <section className="space-y-2">
            <p className="text-xs font-semibold">행정동별 목록</p>
            {settleByDong.map(([dong, rows]) => {
              const mains = rows.filter((r) => r.mainYn).length;
              const cols = settleListValueCols(
                settleType || rows[0]?.typeCd || 'SETTLE',
                gridView
              );
              return (
                <div key={dong} className="overflow-hidden rounded border border-border">
                  <div className="flex items-center justify-between gap-2 border-b border-border bg-muted/40 px-2.5 py-1.5">
                    <span className="text-[11px] font-semibold">{dong}</span>
                    <span className="text-[10px] tabular-nums text-muted-foreground">
                      대표 {mains} · {rows.length}곳
                    </span>
                  </div>
                  <table className="w-full text-[11px]">
                    <thead className="sticky top-0 z-[1] bg-muted/80 text-muted-foreground backdrop-blur-sm">
                      <tr>
                        <th className="px-2 py-1 text-left font-medium">격자번호</th>
                        <th className="px-2 py-1 text-left font-medium">주소</th>
                        {cols.map((col) => (
                          <th key={col.key} className="px-2 py-1 text-right font-medium">
                            {col.label}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {rows.map((row) => {
                        const active = selectedGridCd === row.gridCd;
                        return (
                          <tr
                            key={`${row.typeCd}-${row.gridCd}`}
                            data-popchg-grid-row={row.gridCd}
                            className={cn(
                              'scroll-mt-8 cursor-pointer border-t border-border/60 hover:bg-muted/40',
                              active && 'bg-primary/10'
                            )}
                            onClick={() => selectGrid(row.gridCd, row.dong)}
                            title={`${row.mainYn ? '대표' : '후보'} · ${row.rank}위`}
                          >
                            <td
                              className={cn(
                                'max-w-[5.5rem] truncate px-2 py-1.5 tabular-nums',
                                active
                                  ? 'font-semibold text-primary'
                                  : 'font-medium text-foreground'
                              )}
                              title={row.gridCd}
                            >
                              {row.gridCd}
                            </td>
                            <td
                              className="max-w-[5.5rem] truncate px-2 py-1.5 text-muted-foreground"
                              title={row.addr}
                            >
                              {row.addr || '—'}
                            </td>
                            {cols.map((col) => {
                              const cell = col.of(row);
                              const signed = col.key === 'delta' || col.key === 'rate';
                              return (
                                <td
                                  key={col.key}
                                  className={cn(
                                    'px-2 py-1.5 text-right tabular-nums',
                                    signed && cell.n != null
                                      ? tone(cell.n)
                                      : 'text-muted-foreground'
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
            })}
          </section>
        </MapSideDetailScroll>
      </div>
    );
  }

  if (!placeName || !totals) return null;

  const whoLabel = whoMeta(who)?.label ?? '전체';
  const showBreakdown = breakdown.length > 0 && (who === 'all' || who.startsWith('month_') === false);
  const monthMode = who.startsWith('month_');
  const metricCols = populationChangeMetricColumns(gridView, { monthMode });

  const summaryNode = (() => {
    if (monthMode) {
      return (
        <span className="ml-1.5 tabular-nums text-foreground">{formatNum(totals.v2025)}</span>
      );
    }
    if (gridView === 'y2023' || gridView === 'y2025') {
      const n = metricOf(totals, gridView);
      return (
        <span className="ml-1.5 tabular-nums text-foreground">
          {populationChangeYearLabel(gridView)} {formatNum(n)}
        </span>
      );
    }
    if (gridView === 'rate') {
      return (
        <span className="ml-1.5 tabular-nums text-foreground">
          {formatNum(totals.v2023)}→{formatNum(totals.v2025)}
          <span className={cn('ml-1', totals.rate == null ? 'text-muted-foreground' : tone(totals.rate))}>
            {totals.rate == null ? '—' : formatRate(totals.rate)}
          </span>
        </span>
      );
    }
    return (
      <span className="ml-1.5 tabular-nums text-foreground">
        {formatNum(totals.v2023)}→{formatNum(totals.v2025)}
        <span className={cn('ml-1', tone(totals.delta))}>{formatSigned(totals.delta)}</span>
      </span>
    );
  })();

  const openGridDetail = (rowId: string) => {
    selectGrid(rowId, selectedDong);
    setGridModalOpen(true);
  };

  return (
    <div className="flex h-full min-h-0 flex-col bg-background">
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-border px-3 py-1.5">
        <div className="min-w-0">
          <div className="truncate text-sm font-semibold" title={placeName}>
            {placeName}
          </div>
          <div className="truncate text-[11px] text-muted-foreground">
            {whoLabel}
            {summaryNode}
            {selectedGrid ? (
              <span className="ml-1.5 text-primary">
                · {selectedGrid.id}
                {selectedGrid.addr1 ? ` · ${selectedGrid.addr1}` : ''}
              </span>
            ) : null}
          </div>
        </div>
        <button
          type="button"
          onClick={clear}
          className="shrink-0 rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
          title="닫기"
          aria-label="닫기"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
        {(showBreakdown && who === 'all' && !who.startsWith('month_')) ||
        (topic === 'floating' && who.startsWith('month_')) ? (
          <section className="flex min-h-[8rem] max-h-[40%] flex-col overflow-hidden border-b border-border">
            <div className="shrink-0 px-3 py-1.5 text-sm font-semibold">
              {topic === 'floating' ? '월별 구성' : '연령별 구성'}
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 pb-2 scrollbar-thin">
              {showBreakdown && who === 'all' && !who.startsWith('month_') ? (
                <BreakdownBars rows={breakdown} view={gridView} />
              ) : null}
              {topic === 'floating' && who.startsWith('month_') ? (
                <BreakdownBars rows={breakdown} view="y2025" />
              ) : null}
            </div>
          </section>
        ) : null}

        {selectedDong ? (
          <section className="flex min-h-0 flex-1 flex-col overflow-hidden">
            <div className="flex shrink-0 items-center justify-between gap-2 px-3 py-1.5">
              <span className="text-sm font-semibold">
                격자 목록 ·{' '}
                {gridAddrQuery.trim()
                  ? `${filteredGrids.length}/${scopedGrids.length}곳`
                  : `${scopedGrids.length}곳`}
              </span>
              <span className="text-[11px] text-muted-foreground">클릭 → 상세</span>
            </div>
            {scopedGrids.length === 0 ? (
              <p className="px-3 text-[11px] text-muted-foreground">표시할 격자가 없습니다.</p>
            ) : (
              <>
                <div className="shrink-0 px-3 pb-1.5">
                  <div className="relative">
                    <Search
                      className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground"
                      aria-hidden
                    />
                    <input
                      type="search"
                      value={gridAddrQuery}
                      onChange={(e) => setGridAddrQuery(e.target.value)}
                      placeholder="격자번호·주소 검색"
                      className="h-7 w-full rounded border border-border bg-background pl-7 pr-2 text-[12px] outline-none placeholder:text-muted-foreground focus:border-primary/50 focus:ring-1 focus:ring-primary/25"
                    />
                  </div>
                </div>
                <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 pb-2 scrollbar-thin">
                  {filteredGrids.length === 0 ? (
                    <p className="py-3 text-center text-[11px] text-muted-foreground">
                      검색 결과가 없습니다.
                    </p>
                  ) : (
                    <div className="rounded border border-border">
                      <table className="w-full border-collapse text-[11px]">
                        <thead className="sticky top-0 z-[1]">
                          <tr className="border-b border-border bg-slate-100 text-muted-foreground shadow-sm dark:bg-slate-900">
                            <th className="bg-slate-100 px-2 py-1.5 text-left font-semibold dark:bg-slate-900">
                              격자번호
                            </th>
                            {metricCols.map((col) => (
                              <th
                                key={
                                  col.key === 'year' || col.key === 'from' || col.key === 'to'
                                    ? `${col.key}-${col.view}`
                                    : col.key
                                }
                                className="bg-slate-100 px-2 py-1.5 text-right font-semibold dark:bg-slate-900"
                              >
                                {col.label}
                              </th>
                            ))}
                          </tr>
                        </thead>
                        <tbody>
                          {filteredGrids.map((row) => {
                            const active = selectedGridCd === row.id;
                            return (
                              <tr
                                key={row.id}
                                data-popchg-grid-row={row.id}
                                className={cn(
                                  'scroll-mt-8 cursor-pointer border-t border-border/60 hover:bg-muted/40',
                                  active && 'bg-primary/10'
                                )}
                                onClick={() => {
                                  if (active && gridModalOpen) {
                                    selectGrid(null);
                                    setGridModalOpen(false);
                                    return;
                                  }
                                  openGridDetail(row.id);
                                }}
                              >
                                <td
                                  className={cn(
                                    'truncate px-2 py-1.5 tabular-nums',
                                    active
                                      ? 'font-semibold text-primary'
                                      : 'font-medium text-foreground'
                                  )}
                                  title={row.name ? `${row.id} · ${row.name}` : row.id}
                                >
                                  {row.id}
                                </td>
                                {metricCols.map((col) => {
                                  const cell = formatMetricCol(row, col);
                                  const signed = col.key === 'delta' || col.key === 'rate';
                                  return (
                                    <td
                                      key={
                                        col.key === 'year' ||
                                        col.key === 'from' ||
                                        col.key === 'to'
                                          ? `${col.key}-${col.view}`
                                          : col.key
                                      }
                                      className={cn(
                                        'px-2 py-1.5 text-right tabular-nums',
                                        cell.n === 0
                                          ? 'text-muted-foreground/45'
                                          : signed && cell.n != null
                                            ? tone(cell.n)
                                            : signed
                                              ? 'text-muted-foreground'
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
                  )}
                </div>
              </>
            )}
          </section>
        ) : null}
      </div>

      {gridModalOpen && selectedGrid ? (
        <PopulationGridDetailModal
          grid={selectedGrid}
          dong={selectedDong}
          whoLabel={whoLabel}
          gridView={gridView}
          onClose={() => {
            setGridModalOpen(false);
            selectGrid(null);
          }}
        />
      ) : null}
    </div>
  );
}

/** layout에서 상세 폭 반영용 */
export function usePopulationChangeDetailOpen() {
  const { selectedDong, selectedGridCd, topic, settleType } = usePopulationChange();
  if (topic === 'settleType') return Boolean(settleType || selectedGridCd);
  /** 행정동을 고르면 상세 열림 (격자만 고른 경우도 유지) */
  return Boolean(selectedDong || selectedGridCd);
}

export type { PopulationWhoId };
