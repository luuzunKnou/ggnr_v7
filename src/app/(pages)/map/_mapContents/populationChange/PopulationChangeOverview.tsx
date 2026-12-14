'use client';

import { useMemo } from 'react';
import { cn } from '@/lib/utils';
import type { PopulationGridView, PopulationMapUnit, PopulationTopic } from './populationChangeConfig';
import {
  dongTopicValue,
  type LayerDongStat,
  type LayerGridStat,
} from './populationChangeLayerData';
import { formatNum, formatRate, formatSigned, SPATIAL_TYPES } from './populationChangeMockData';

type MetricTopic = Exclude<PopulationTopic, 'settleType'>;

type Totals = { v2023: number; v2025: number; delta: number; rate: number | null };

function totalsOf(rows: { v2023: number; v2025: number }[]): Totals {
  const v2023 = rows.reduce((sum, r) => sum + r.v2023, 0);
  const v2025 = rows.reduce((sum, r) => sum + r.v2025, 0);
  const delta = v2025 - v2023;
  return { v2023, v2025, delta, rate: v2023 === 0 ? null : (delta / v2023) * 100 };
}

function gridTotals(rows: LayerGridStat[]): Totals {
  return totalsOf(rows);
}

function dongTotals(rows: LayerDongStat[], topic: MetricTopic): Totals {
  return totalsOf(
    rows.map((row) => ({
      v2023: dongTopicValue(row, topic, '2023'),
      v2025: dongTopicValue(row, topic, '2025'),
    }))
  );
}

function tone(n: number) {
  if (n < 0) return 'text-sky-700';
  if (n > 0) return 'text-rose-700';
  return 'text-muted-foreground';
}

function topicLabel(topic: MetricTopic) {
  if (topic === 'resident') return '거주민';
  if (topic === 'foreigner') return '외국인';
  return '유동';
}

function scopeTotals(args: {
  topic: MetricTopic;
  mapUnit: PopulationMapUnit;
  dongRows: LayerDongStat[];
  gridRows: LayerGridStat[];
  selectedDong: string | null;
  selectedGrid: LayerGridStat | null;
}): { place: string; totals: Totals } {
  const { topic, mapUnit, dongRows, gridRows, selectedDong, selectedGrid } = args;
  if (selectedGrid) {
    return {
      place: selectedGrid.addr || selectedGrid.gid,
      totals: {
        v2023: selectedGrid.v2023,
        v2025: selectedGrid.v2025,
        delta: selectedGrid.delta,
        rate: selectedGrid.rate,
      },
    };
  }
  if (selectedDong) {
    const row = dongRows.find((r) => r.name === selectedDong);
    const fromGrid = gridRows.filter((g) => g.dong === selectedDong);
    return {
      place: selectedDong,
      totals: row ? dongTotals([row], topic) : gridTotals(fromGrid),
    };
  }
  void mapUnit;
  void gridRows;
  return { place: '동구 전체', totals: dongTotals(dongRows, topic) };
}

export function PopulationChangeHeadline({
  topic,
  view,
  mapUnit,
  dongRows,
  gridRows,
  selectedDong,
  selectedGrid,
  onViewChange,
}: {
  topic: MetricTopic;
  view: PopulationGridView;
  mapUnit: PopulationMapUnit;
  dongRows: LayerDongStat[];
  gridRows: LayerGridStat[];
  selectedDong: string | null;
  selectedGrid: LayerGridStat | null;
  onViewChange: (view: PopulationGridView) => void;
}) {
  const { place, totals } = scopeTotals({
    topic,
    mapUnit,
    dongRows,
    gridRows,
    selectedDong,
    selectedGrid,
  });

  const cards: { id: PopulationGridView; label: string; value: string; className?: string }[] = [
    { id: 'y2023', label: '2023', value: formatNum(totals.v2023) },
    { id: 'y2025', label: '2025', value: formatNum(totals.v2025) },
    { id: 'delta', label: '증감', value: formatSigned(totals.delta), className: tone(totals.delta) },
    {
      id: 'rate',
      label: '증감율',
      value: totals.rate == null ? '—' : formatRate(totals.rate),
      className: totals.rate == null ? 'text-muted-foreground' : tone(totals.rate),
    },
  ];

  return (
    <div>
      <div className="mb-1.5 text-[11px] text-muted-foreground">
        {place} · {topicLabel(topic)}
      </div>
      <div className="grid grid-cols-4 gap-1">
        {cards.map((card) => (
          <button
            key={card.id}
            type="button"
            onClick={() => onViewChange(card.id)}
            className={cn(
              'rounded-md border px-1.5 py-1.5 text-left',
              view === card.id ? 'border-foreground/25 bg-muted/70' : 'border-border bg-background hover:bg-muted/40'
            )}
          >
            <div className="text-[10px] text-muted-foreground">{card.label}</div>
            <div className={cn('mt-0.5 text-[12px] font-semibold tabular-nums leading-tight', card.className)}>
              {card.value}
            </div>
          </button>
        ))}
      </div>
    </div>
  );
}

export function PopulationChangeDongTable({
  topic,
  view,
  rows,
  selectedDong,
  onSelectDong,
}: {
  topic: MetricTopic;
  view: PopulationGridView;
  rows: LayerDongStat[];
  selectedDong: string | null;
  onSelectDong: (name: string | null) => void;
}) {
  const list = useMemo(() => {
    const mapped = rows.map((row) => ({
      name: row.name,
      v2023: dongTopicValue(row, topic, '2023'),
      v2025: dongTopicValue(row, topic, '2025'),
      delta: dongTopicValue(row, topic, 'delta'),
      rate: dongTopicValue(row, topic, 'rate'),
    }));
    mapped.sort((a, b) => a.delta - b.delta);
    return mapped;
  }, [rows, topic]);

  return (
    <section className="flex h-full min-h-0 flex-col">
      <h3 className="mb-1.5 shrink-0 text-[11px] font-semibold">
        행정동
        <span className="ml-1 font-normal text-muted-foreground">{list.length}곳</span>
      </h3>
      <div className="min-h-0 flex-1 overflow-auto rounded-md border border-border">
        <table className="w-full text-[11px]">
          <thead className="bg-muted/50 text-muted-foreground">
            <tr>
              <th className="px-1.5 py-1.5 text-left font-medium">행정동</th>
              <th className={cn('px-1.5 py-1.5 text-right font-medium', view === 'y2023' && 'text-foreground')}>2023</th>
              <th className={cn('px-1.5 py-1.5 text-right font-medium', view === 'y2025' && 'text-foreground')}>2025</th>
              <th className={cn('px-1.5 py-1.5 text-right font-medium', view === 'delta' && 'text-foreground')}>증감</th>
              <th className={cn('px-1.5 py-1.5 text-right font-medium', view === 'rate' && 'text-foreground')}>증감율</th>
            </tr>
          </thead>
          <tbody>
            {list.map((row) => {
              const active = selectedDong === row.name;
              return (
                <tr
                  key={row.name}
                  className={cn(
                    'cursor-pointer border-t border-border/60 hover:bg-muted/40',
                    active && 'bg-primary/10'
                  )}
                  onClick={() => onSelectDong(active ? null : row.name)}
                >
                  <td className={cn('px-1.5 py-1 font-medium', active && 'text-primary')}>{row.name}</td>
                  <td className="px-1.5 py-1 text-right tabular-nums">{formatNum(row.v2023)}</td>
                  <td className="px-1.5 py-1 text-right tabular-nums">{formatNum(row.v2025)}</td>
                  <td className={cn('px-1.5 py-1 text-right tabular-nums', tone(row.delta))}>
                    {formatSigned(row.delta)}
                  </td>
                  <td className={cn('px-1.5 py-1 text-right tabular-nums', tone(row.rate))}>
                    {formatRate(row.rate)}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}

export function PopulationChangeGridTable({
  view,
  rows,
  selectedDong,
  selectedGridCd,
  onSelectGrid,
}: {
  view: PopulationGridView;
  rows: LayerGridStat[];
  selectedDong: string | null;
  selectedGridCd: string | null;
  onSelectGrid: (gid: string | null, dong?: string | null) => void;
}) {
  const list = useMemo(() => {
    const scoped = selectedDong ? rows.filter((r) => r.dong === selectedDong) : rows;
    const source = scoped.length > 0 ? scoped : rows;
    return [...source].sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta));
  }, [rows, selectedDong]);

  return (
    <section className="flex h-full min-h-0 flex-col">
      <h3 className="mb-1.5 shrink-0 text-[11px] font-semibold">
        격자
        <span className="ml-1 font-normal text-muted-foreground">{list.length}곳</span>
      </h3>
      {list.length === 0 ? (
        <p className="text-[11px] text-muted-foreground">표시할 격자 자료가 없습니다.</p>
      ) : (
        <div className="min-h-0 flex-1 overflow-auto rounded-md border border-border">
          <table className="w-full text-[11px]">
            <thead className="sticky top-0 z-[1] bg-muted/90 text-muted-foreground">
              <tr>
                <th className="px-1.5 py-1.5 text-left font-medium">주소</th>
                <th className={cn('px-1.5 py-1.5 text-right font-medium', view === 'y2023' && 'text-foreground')}>2023</th>
                <th className={cn('px-1.5 py-1.5 text-right font-medium', view === 'y2025' && 'text-foreground')}>2025</th>
                <th className={cn('px-1.5 py-1.5 text-right font-medium', view === 'delta' && 'text-foreground')}>증감</th>
                <th className={cn('px-1.5 py-1.5 text-right font-medium', view === 'rate' && 'text-foreground')}>증감율</th>
              </tr>
            </thead>
            <tbody>
              {list.map((row) => {
                const active = selectedGridCd === row.gid;
                return (
                  <tr
                    key={row.gid}
                    className={cn(
                      'cursor-pointer border-t border-border/60 hover:bg-muted/40',
                      active && 'bg-primary/10'
                    )}
                    onClick={() => onSelectGrid(active ? null : row.gid, row.dong || null)}
                  >
                    <td className={cn('max-w-[7.5rem] truncate px-1.5 py-1', active && 'font-medium text-primary')} title={row.addr}>
                      {row.addr || row.gid}
                    </td>
                    <td className="px-1.5 py-1 text-right tabular-nums">{formatNum(row.v2023)}</td>
                    <td className="px-1.5 py-1 text-right tabular-nums">{formatNum(row.v2025)}</td>
                    <td className={cn('px-1.5 py-1 text-right tabular-nums', tone(row.delta))}>
                      {formatSigned(row.delta)}
                    </td>
                    <td className={cn('px-1.5 py-1 text-right tabular-nums', row.rate == null ? 'text-muted-foreground' : tone(row.rate))}>
                      {row.rate == null ? '—' : formatRate(row.rate)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function viewValue(v2023: number, v2025: number, view: PopulationGridView, rate?: number | null) {
  if (view === 'y2023') return v2023;
  if (view === 'y2025') return v2025;
  if (view === 'rate') {
    if (rate != null && Number.isFinite(rate)) return rate;
    return v2023 === 0 ? 0 : ((v2025 - v2023) / v2023) * 100;
  }
  return v2025 - v2023;
}

function formatView(value: number, view: PopulationGridView) {
  if (view === 'rate') return formatRate(value);
  if (view === 'delta') return formatSigned(value);
  return formatNum(value);
}

function viewCaption(view: PopulationGridView) {
  if (view === 'y2023') return '2023';
  if (view === 'y2025') return '2025';
  if (view === 'rate') return '증감율';
  return '증감';
}

export function PopulationChangeDongChart({
  topic,
  view,
  rows,
  selectedDong,
  onSelectDong,
}: {
  topic: MetricTopic;
  view: PopulationGridView;
  rows: LayerDongStat[];
  selectedDong: string | null;
  onSelectDong: (name: string | null) => void;
}) {
  const list = useMemo(() => {
    return rows
      .map((row) => {
        const v2023 = dongTopicValue(row, topic, '2023');
        const v2025 = dongTopicValue(row, topic, '2025');
        return {
          name: row.name,
          v2023,
          v2025,
          value: viewValue(v2023, v2025, view, dongTopicValue(row, topic, 'rate')),
        };
      })
      .sort((a, b) => a.name.localeCompare(b.name, 'ko'));
  }, [rows, topic, view]);
  const maxVal = Math.max(...list.flatMap((r) => [r.v2023, r.v2025]), 1);

  return (
    <section className="shrink-0 overflow-hidden">
      <div className="mb-1 flex items-center justify-between gap-2">
        <h3 className="text-[11px] font-semibold">행정동별 비교</h3>
        <span className="flex items-center gap-2 text-[10px] text-muted-foreground">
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
      <div className="flex h-[72px] items-stretch gap-0.5 overflow-hidden">
        {list.map((row) => {
          const active = selectedDong === row.name;
          return (
            <button
              key={row.name}
              type="button"
              title={`${row.name} ${formatNum(row.v2023)} / ${formatNum(row.v2025)}`}
              className={cn(
                'flex min-w-0 flex-1 flex-col rounded px-0.5 pt-0.5 text-center',
                active ? 'bg-primary/10' : 'hover:bg-muted/40'
              )}
              onClick={() => onSelectDong(active ? null : row.name)}
            >
              <span className="sr-only">{formatView(row.value, view)}</span>
              <span className="flex min-h-0 flex-1 items-end justify-center gap-0.5 pb-0.5">
                <span
                  className="w-[42%] max-w-[14px] rounded-t-sm bg-teal-300"
                  style={{ height: `${Math.max(row.v2023 > 0 ? 3 : 0, (row.v2023 / maxVal) * 100)}%` }}
                />
                <span
                  className="w-[42%] max-w-[14px] rounded-t-sm bg-teal-700"
                  style={{ height: `${Math.max(row.v2025 > 0 ? 3 : 0, (row.v2025 / maxVal) * 100)}%` }}
                />
              </span>
              <span
                className={cn(
                  'h-4 shrink-0 truncate text-[10px] leading-4',
                  active && 'font-medium text-primary'
                )}
              >
                {row.name}
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}

export function PopulationChangeDongGraph({
  topic,
  view,
  rows,
  selectedDong,
  onSelectDong,
}: {
  topic: MetricTopic;
  view: PopulationGridView;
  rows: LayerDongStat[];
  selectedDong: string | null;
  onSelectDong: (name: string | null) => void;
}) {
  const list = useMemo(() => {
    const mapped = rows.map((row) => ({
      name: row.name,
      value: viewValue(
        dongTopicValue(row, topic, '2023'),
        dongTopicValue(row, topic, '2025'),
        view,
        dongTopicValue(row, topic, 'rate')
      ),
    }));
    mapped.sort((a, b) =>
      view === 'delta' || view === 'rate' ? a.value - b.value : b.value - a.value
    );
    return mapped;
  }, [rows, topic, view]);
  const maxAbs = Math.max(...list.map((r) => Math.abs(r.value)), 1);
  const change = view === 'delta' || view === 'rate';

  return (
    <section className="rounded-md border border-border p-2.5">
      <h3 className="mb-2 text-[11px] font-semibold">행정동별 {viewCaption(view)}</h3>
      <ul className="space-y-1">
        {list.map((row) => {
          const active = selectedDong === row.name;
          const pct = Math.max(3, (Math.abs(row.value) / maxAbs) * (change ? 50 : 100));
          return (
            <li key={row.name}>
              <button
                type="button"
                className={cn(
                  'grid w-full grid-cols-[4.4rem_1fr_4.4rem] items-center gap-1.5 rounded px-1 py-0.5 text-left',
                  active ? 'bg-primary/10' : 'hover:bg-muted/40'
                )}
                onClick={() => onSelectDong(active ? null : row.name)}
              >
                <span className={cn('truncate text-[11px]', active && 'font-medium text-primary')}>
                  {row.name}
                </span>
                {change ? (
                  <span className="relative h-2 rounded-full bg-muted">
                    <span className="absolute inset-y-0 left-1/2 w-px bg-border" />
                    {row.value < 0 ? (
                      <span
                        className="absolute top-0 h-2 rounded-full bg-sky-500/80"
                        style={{ right: '50%', width: `${pct}%` }}
                      />
                    ) : null}
                    {row.value > 0 ? (
                      <span
                        className="absolute top-0 h-2 rounded-full bg-rose-500/80"
                        style={{ left: '50%', width: `${pct}%` }}
                      />
                    ) : null}
                  </span>
                ) : (
                  <span className="h-2 overflow-hidden rounded-full bg-muted">
                    <span
                      className="block h-2 rounded-full bg-teal-700/80"
                      style={{ width: `${pct}%` }}
                    />
                  </span>
                )}
                <span
                  className={cn(
                    'text-right text-[11px] tabular-nums',
                    change ? tone(row.value) : 'text-foreground'
                  )}
                >
                  {formatView(row.value, view)}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

export function PopulationChangeYearCompareGraph({
  topic,
  rows,
  selectedDong,
  onSelectDong,
}: {
  topic: MetricTopic;
  rows: LayerDongStat[];
  selectedDong: string | null;
  onSelectDong: (name: string | null) => void;
}) {
  const list = useMemo(() => {
    return rows
      .map((row) => ({
        name: row.name,
        v2023: dongTopicValue(row, topic, '2023'),
        v2025: dongTopicValue(row, topic, '2025'),
      }))
      .sort((a, b) => b.v2025 - a.v2025);
  }, [rows, topic]);
  const maxVal = Math.max(...list.flatMap((r) => [r.v2023, r.v2025]), 1);

  return (
    <section className="rounded-md border border-border p-2.5">
      <div className="mb-2 flex items-center justify-between">
        <h3 className="text-[11px] font-semibold">행정동 2023·2025 비교</h3>
        <span className="flex items-center gap-2 text-[10px] text-muted-foreground">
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
      <ul className="space-y-1.5">
        {list.map((row) => {
          const active = selectedDong === row.name;
          return (
            <li key={row.name}>
              <button
                type="button"
                className={cn(
                  'w-full rounded px-1 py-0.5 text-left',
                  active ? 'bg-primary/10' : 'hover:bg-muted/40'
                )}
                onClick={() => onSelectDong(active ? null : row.name)}
              >
                <div className="mb-0.5 flex justify-between text-[11px]">
                  <span className={cn(active && 'font-medium text-primary')}>{row.name}</span>
                  <span className="tabular-nums text-muted-foreground">
                    {formatNum(row.v2023)} / {formatNum(row.v2025)}
                  </span>
                </div>
                <div className="space-y-px">
                  <div className="h-1.5 w-full rounded-sm bg-muted">
                    <div
                      className="h-1.5 rounded-sm bg-teal-300"
                      style={{ width: `${Math.max(2, (row.v2023 / maxVal) * 100)}%` }}
                    />
                  </div>
                  <div className="h-1.5 w-full rounded-sm bg-muted">
                    <div
                      className="h-1.5 rounded-sm bg-teal-700"
                      style={{ width: `${Math.max(2, (row.v2025 / maxVal) * 100)}%` }}
                    />
                  </div>
                </div>
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

export function PopulationChangeSettleTypeGraph({
  counts,
  selectedType,
  onSelectType,
}: {
  counts: Map<string, number>;
  selectedType: string | null;
  onSelectType: (id: string | null) => void;
}) {
  const list = SPATIAL_TYPES.map((t) => ({
    ...t,
    count: counts.get(t.id) ?? 0,
  }));
  const maxCount = Math.max(...list.map((t) => t.count), 1);

  return (
    <section className="shrink-0 overflow-hidden">
      <h3 className="mb-1 text-[11px] font-semibold">유형별 후보 건수</h3>
      <ul className="grid grid-cols-5 gap-1.5">
        {list.map((row) => {
          const active = selectedType === row.id;
          return (
            <li key={row.id}>
              <button
                type="button"
                className={cn(
                  'flex h-[72px] w-full flex-col items-center justify-end rounded px-1 py-1',
                  active ? 'bg-primary/10' : 'hover:bg-muted/40'
                )}
                onClick={() => onSelectType(active ? null : row.id)}
              >
                <span className="text-[11px] tabular-nums">{row.count}</span>
                <span className="mt-0.5 flex h-8 w-full items-end justify-center">
                  <span
                    className="w-4 rounded-t-sm"
                    style={{
                      height: `${Math.max(8, (row.count / maxCount) * 100)}%`,
                      backgroundColor: row.color,
                    }}
                  />
                </span>
                <span className={cn('mt-0.5 w-full truncate text-center text-[10px]', active && 'font-medium text-primary')}>
                  {row.label}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

export function PopulationChangeElderlyChange({
  view,
  gridRows,
  selectedGrid,
  selectedDong,
}: {
  view: PopulationGridView;
  gridRows: LayerGridStat[];
  selectedGrid: LayerGridStat | null;
  selectedDong: string | null;
}) {
  const dongScoped = selectedDong ? gridRows.filter((g) => g.dong === selectedDong) : [];
  const rows = selectedGrid ? [selectedGrid] : dongScoped.length > 0 ? dongScoped : gridRows;
  const scopeLabel = selectedGrid
    ? selectedGrid.addr || selectedGrid.gid
    : dongScoped.length > 0
      ? selectedDong
      : '동구 전체';
  const e2023 = rows.reduce((sum, r) => sum + r.e2023, 0);
  const e2025 = rows.reduce((sum, r) => sum + r.e2025, 0);
  const delta = e2025 - e2023;
  const rate = e2023 === 0 ? null : (delta / e2023) * 100;
  const v2023 = rows.reduce((sum, r) => sum + r.v2023, 0);
  const v2025 = rows.reduce((sum, r) => sum + r.v2025, 0);
  const share2023 = v2023 === 0 ? null : (e2023 / v2023) * 100;
  const share2025 = v2025 === 0 ? null : (e2025 / v2025) * 100;

  const cards = [
    { id: 'y2023', label: '2023', value: formatNum(e2023) },
    { id: 'y2025', label: '2025', value: formatNum(e2025) },
    { id: 'delta', label: '증감', value: formatSigned(delta), className: tone(delta) },
    { id: 'rate', label: '증감율', value: rate == null ? '—' : formatRate(rate), className: rate == null ? '' : tone(rate) },
  ];

  return (
    <section className="shrink-0">
      <div className="flex items-center gap-2">
        <h3 className="shrink-0 text-[11px] font-semibold">
          고령 인구
          <span className="ml-1 inline-block max-w-[7.5rem] truncate align-bottom font-normal text-muted-foreground" title={scopeLabel ?? undefined}>
            {scopeLabel}
          </span>
        </h3>
        <div className="grid min-w-0 flex-1 grid-cols-4 gap-1">
        {cards.map((card) => (
          <div
            key={card.id}
            className={cn(
              'rounded-md border px-1.5 py-1.5',
              view === card.id ? 'border-foreground/25 bg-muted/70' : 'border-border'
            )}
          >
            <div className="text-[10px] text-muted-foreground">{card.label}</div>
            <div className={cn('text-[12px] font-semibold tabular-nums leading-tight', card.className)}>{card.value}</div>
          </div>
        ))}
        </div>
        <div className="shrink-0 text-[10px] tabular-nums text-muted-foreground">
          비중 {share2023 == null ? '—' : `${share2023.toFixed(1)}%`} →{' '}
          {share2025 == null ? '—' : `${share2025.toFixed(1)}%`}
        </div>
      </div>
    </section>
  );
}
