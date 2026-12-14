'use client';

import { useMemo } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { cn } from '@/lib/utils';
import {
  POPULATION_CHANGE_COHORT_KINDS,
  POPULATION_CHANGE_COHORTS,
  POPULATION_CHANGE_GRID_VIEWS,
  POPULATION_CHANGE_MAP_UNITS,
  POPULATION_CHANGE_METRIC_TOPICS,
  POPULATION_CHANGE_STAT_PRESETS,
  allowedCohortsForTopic,
  allowedMapUnits,
  allowedViews,
  cohortMeta,
  findStatSlice,
  nearestStatSlice,
  type PopulationCohortId,
  type PopulationCohortKind,
  type PopulationGridView,
  type PopulationMapUnit,
  type PopulationMetricTopic,
  type PopulationStatSlice,
} from './populationChangeConfig';
import {
  FL_MONTH_SERIES,
  RES_AGE_BANDS,
  RES_SEX_DONG,
  sliceDongRows,
  sliceValue,
  type SliceDongRow,
} from './populationChangeSliceData';
import { formatNum, formatRate, formatSigned } from './populationChangeMockData';

const BTN =
  'rounded-md px-1.5 py-1 text-[10px] font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-35';
const BTN_ON = 'bg-primary text-primary-foreground';
const BTN_OFF = 'bg-muted/60 text-muted-foreground hover:bg-muted hover:text-foreground';
const CHIP =
  'rounded-full px-2 py-0.5 text-[10px] font-medium transition-colors';
const CHIP_ON = 'bg-primary text-primary-foreground';
const CHIP_OFF = 'bg-muted text-muted-foreground hover:bg-muted/80 hover:text-foreground';

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  slice: PopulationStatSlice;
  onSliceChange: (slice: PopulationStatSlice) => void;
  selectedDong: string | null;
  onSelectDong: (name: string | null) => void;
};

function kindOf(cohortId: PopulationCohortId): PopulationCohortKind {
  return cohortMeta(cohortId)?.kind ?? 'all';
}

function firstCohortForKind(
  topic: PopulationMetricTopic,
  kind: PopulationCohortKind
): PopulationCohortId | null {
  const allowed = new Set(allowedCohortsForTopic(topic));
  const hit = POPULATION_CHANGE_COHORTS.find((c) => c.kind === kind && allowed.has(c.id));
  return hit?.id ?? null;
}

export function PopulationChangeDetailStats({
  open,
  onOpenChange,
  slice,
  onSliceChange,
  selectedDong,
  onSelectDong,
}: Props) {
  const cohortKind = kindOf(slice.cohortId);
  const cohortsForKind = useMemo(() => {
    const allowed = new Set(allowedCohortsForTopic(slice.topic));
    return POPULATION_CHANGE_COHORTS.filter(
      (c) => c.kind === cohortKind && allowed.has(c.id)
    );
  }, [slice.topic, cohortKind]);

  const mapUnits = allowedMapUnits({ topic: slice.topic, cohortId: slice.cohortId });
  const views = allowedViews({
    topic: slice.topic,
    cohortId: slice.cohortId,
    mapUnit: slice.mapUnit,
  });

  const activePresetId = POPULATION_CHANGE_STAT_PRESETS.find(
    (p) => p.sliceId === slice.id
  )?.id;

  const applyAxes = (next: {
    topic?: PopulationMetricTopic;
    cohortId?: PopulationCohortId;
    mapUnit?: PopulationMapUnit;
    view?: PopulationGridView;
  }) => {
    const resolved = nearestStatSlice({
      topic: next.topic ?? slice.topic,
      cohortId: next.cohortId ?? slice.cohortId,
      mapUnit: next.mapUnit ?? slice.mapUnit,
      view: next.view ?? slice.view,
    });
    if (resolved) onSliceChange(resolved);
  };

  return (
    <div className="shrink-0 border-t border-border">
      <button
        type="button"
        className="flex w-full items-center gap-1.5 px-2.5 py-2 text-left hover:bg-muted/40"
        onClick={() => onOpenChange(!open)}
        aria-expanded={open}
      >
        {open ? (
          <ChevronDown className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
        ) : (
          <ChevronRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
        )}
        <span className="text-[12px] font-semibold">상세 통계</span>
        <span className="truncate text-[10px] text-muted-foreground">
          연령·성별·월 등 조합
        </span>
      </button>

      {open ? (
        <div className="space-y-2 border-t border-border/60 px-2.5 pb-2.5 pt-2">
          <div className="flex flex-wrap gap-1">
            {POPULATION_CHANGE_STAT_PRESETS.map((p) => (
              <button
                key={p.id}
                type="button"
                className={cn(CHIP, activePresetId === p.id ? CHIP_ON : CHIP_OFF)}
                onClick={() => {
                  const next = findStatSlice(p.sliceId);
                  if (next) onSliceChange(next);
                }}
              >
                {p.label}
              </button>
            ))}
          </div>

          <div className="space-y-1.5">
            <div className="space-y-1">
              <div className="text-[10px] font-medium text-muted-foreground">주제</div>
              <div className="flex flex-wrap gap-1">
                {POPULATION_CHANGE_METRIC_TOPICS.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    className={cn(BTN, slice.topic === t.id ? BTN_ON : BTN_OFF)}
                    onClick={() => {
                      const allowed = allowedCohortsForTopic(t.id);
                      const cohortId = allowed.includes(slice.cohortId)
                        ? slice.cohortId
                        : (allowed[0] ?? 'all');
                      applyAxes({ topic: t.id, cohortId });
                    }}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1">
              <div className="text-[10px] font-medium text-muted-foreground">누구</div>
              <div className="flex flex-wrap gap-1">
                {POPULATION_CHANGE_COHORT_KINDS.map((k) => {
                  const cohortId = firstCohortForKind(slice.topic, k.id);
                  const enabled = cohortId != null;
                  return (
                    <button
                      key={k.id}
                      type="button"
                      disabled={!enabled}
                      className={cn(
                        BTN,
                        cohortKind === k.id && enabled ? BTN_ON : BTN_OFF
                      )}
                      onClick={() => {
                        if (!cohortId) return;
                        applyAxes({ cohortId });
                      }}
                    >
                      {k.label}
                    </button>
                  );
                })}
              </div>
              {cohortsForKind.length > 1 ? (
                <div className="flex flex-wrap gap-1 pt-0.5">
                  {cohortsForKind.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      className={cn(BTN, slice.cohortId === c.id ? BTN_ON : BTN_OFF)}
                      onClick={() => applyAxes({ cohortId: c.id })}
                    >
                      {c.label}
                    </button>
                  ))}
                </div>
              ) : null}
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1">
                <div className="text-[10px] font-medium text-muted-foreground">공간</div>
                <div className="flex flex-wrap gap-1">
                  {POPULATION_CHANGE_MAP_UNITS.map((u) => {
                    const enabled = mapUnits.includes(u.id);
                    return (
                      <button
                        key={u.id}
                        type="button"
                        disabled={!enabled}
                        className={cn(
                          BTN,
                          slice.mapUnit === u.id && enabled ? BTN_ON : BTN_OFF
                        )}
                        onClick={() => applyAxes({ mapUnit: u.id })}
                      >
                        {u.label}
                      </button>
                    );
                  })}
                </div>
              </div>
              <div className="space-y-1">
                <div className="text-[10px] font-medium text-muted-foreground">보기</div>
                <div className="flex flex-wrap gap-1">
                  {POPULATION_CHANGE_GRID_VIEWS.map((v) => {
                    const enabled = views.includes(v.id);
                    return (
                      <button
                        key={v.id}
                        type="button"
                        disabled={!enabled}
                        className={cn(
                          BTN,
                          slice.view === v.id && enabled ? BTN_ON : BTN_OFF
                        )}
                        onClick={() => applyAxes({ view: v.id })}
                      >
                        {v.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>

          <p className="text-[10px] leading-snug text-muted-foreground">
            {slice.appendixRef ? `출처 · ${slice.appendixRef}` : '출처 · 상세 슬라이스'}
            {' · '}
            {slice.hasMap
              ? '지도에 같은 보기로 표시'
              : '지도 자료 없음 — 표·그래프만'}
          </p>

          {!slice.hasMap ? (
            <p className="rounded-md border border-amber-200 bg-amber-50 px-2 py-1.5 text-[10px] text-amber-900">
              이 조합은 배포 격자·행정동에 아직 없어 지도 색은 바꾸지 않습니다.
            </p>
          ) : null}

          <DetailChart
            slice={slice}
            selectedDong={selectedDong}
            onSelectDong={onSelectDong}
          />
        </div>
      ) : (
        <p className="px-2.5 pb-2 text-[10px] text-muted-foreground">
          필요할 때 열어 연령·성별·월 조합을 고릅니다.
        </p>
      )}
    </div>
  );
}

function DetailChart({
  slice,
  selectedDong,
  onSelectDong,
}: {
  slice: PopulationStatSlice;
  selectedDong: string | null;
  onSelectDong: (name: string | null) => void;
}) {
  if (slice.chartKind === 'ageBands') return <AgeBandsChart />;
  if (slice.chartKind === 'sexCompare') {
    return <SexCompareChart selectedDong={selectedDong} onSelectDong={onSelectDong} />;
  }
  if (slice.chartKind === 'monthLine') return <MonthLineChart />;

  const rows = sliceDongRows(slice);
  const sorted = [...rows].sort((a, b) => {
    if (slice.view === 'delta' || slice.view === 'rate') {
      return sliceValue(a, slice.view) - sliceValue(b, slice.view);
    }
    return sliceValue(b, slice.view) - sliceValue(a, slice.view);
  });

  if (slice.chartKind === 'dongCompare') {
    return (
      <DongCompareSlice
        rows={sorted}
        selectedDong={selectedDong}
        onSelectDong={onSelectDong}
      />
    );
  }

  return (
    <DongDeltaSlice
      rows={sorted}
      view={slice.view === 'rate' ? 'rate' : 'delta'}
      selectedDong={selectedDong}
      onSelectDong={onSelectDong}
    />
  );
}

function DongCompareSlice({
  rows,
  selectedDong,
  onSelectDong,
}: {
  rows: SliceDongRow[];
  selectedDong: string | null;
  onSelectDong: (name: string | null) => void;
}) {
  const maxVal = Math.max(...rows.flatMap((r) => [r.v2023, r.v2025]), 1);
  return (
    <div className="max-h-48 space-y-1 overflow-auto rounded-md border border-border p-1.5">
      <div className="mb-1 flex justify-between text-[10px] text-muted-foreground">
        <span>행정동 2023·2025</span>
        <span className="flex gap-2">
          <span>2023</span>
          <span>2025</span>
        </span>
      </div>
      {rows.map((row) => {
        const active = selectedDong === row.name;
        return (
          <button
            key={row.name}
            type="button"
            className={cn(
              'flex w-full flex-col gap-0.5 rounded px-1 py-1 text-left',
              active ? 'bg-primary/10' : 'hover:bg-muted/50'
            )}
            onClick={() => onSelectDong(active ? null : row.name)}
          >
            <div className="flex justify-between text-[11px]">
              <span className={cn('font-medium', active && 'text-primary')}>{row.name}</span>
              <span className="tabular-nums text-muted-foreground">
                {formatNum(row.v2023)} / {formatNum(row.v2025)}
              </span>
            </div>
            <div className="space-y-px">
              <div className="h-1 rounded-sm bg-muted">
                <div
                  className="h-1 rounded-sm bg-teal-300"
                  style={{ width: `${Math.max(2, (row.v2023 / maxVal) * 100)}%` }}
                />
              </div>
              <div className="h-1 rounded-sm bg-muted">
                <div
                  className="h-1 rounded-sm bg-teal-700"
                  style={{ width: `${Math.max(2, (row.v2025 / maxVal) * 100)}%` }}
                />
              </div>
            </div>
          </button>
        );
      })}
    </div>
  );
}

function DongDeltaSlice({
  rows,
  view,
  selectedDong,
  onSelectDong,
}: {
  rows: SliceDongRow[];
  view: 'delta' | 'rate';
  selectedDong: string | null;
  onSelectDong: (name: string | null) => void;
}) {
  const values = rows.map((r) => sliceValue(r, view));
  const maxAbs = Math.max(...values.map((v) => Math.abs(v)), 1);
  return (
    <div className="max-h-48 space-y-0.5 overflow-auto rounded-md border border-border p-1.5">
      <div className="mb-1 text-[10px] text-muted-foreground">
        행정동 {view === 'delta' ? '증감' : '증감율'}
      </div>
      {rows.map((row, i) => {
        const v = values[i]!;
        const pct = (Math.abs(v) / maxAbs) * 50;
        const active = selectedDong === row.name;
        const neg = v < 0;
        const pos = v > 0;
        return (
          <button
            key={row.name}
            type="button"
            className={cn(
              'grid w-full grid-cols-[4.5rem_1fr_3.75rem] items-center gap-1 rounded px-1 py-1 text-left',
              active ? 'bg-primary/10' : 'hover:bg-muted/50'
            )}
            onClick={() => onSelectDong(active ? null : row.name)}
          >
            <span className={cn('truncate text-[11px] font-medium', active && 'text-primary')}>
              {row.name}
            </span>
            <div className="relative h-2.5 w-full rounded-sm bg-muted">
              <div className="absolute inset-y-0 left-1/2 w-px bg-border" />
              {neg ? (
                <div
                  className="absolute top-0 h-2.5 rounded-sm bg-sky-500/80"
                  style={{ right: '50%', width: `${pct}%` }}
                />
              ) : null}
              {pos ? (
                <div
                  className="absolute top-0 h-2.5 rounded-sm bg-rose-500/80"
                  style={{ left: '50%', width: `${pct}%` }}
                />
              ) : null}
            </div>
            <span
              className={cn(
                'text-right text-[10px] tabular-nums',
                neg ? 'text-sky-700' : pos ? 'text-rose-700' : 'text-muted-foreground'
              )}
            >
              {view === 'rate' ? formatRate(v) : formatSigned(v)}
            </span>
          </button>
        );
      })}
    </div>
  );
}

function AgeBandsChart() {
  const maxAbs = Math.max(...RES_AGE_BANDS.map((r) => Math.abs(r.delta)), 1);
  return (
    <div className="space-y-1 rounded-md border border-border p-1.5">
      <div className="text-[10px] text-muted-foreground">연령대 증감 (동구)</div>
      {RES_AGE_BANDS.map((row) => {
        const pct = (Math.abs(row.delta) / maxAbs) * 50;
        const neg = row.delta < 0;
        const pos = row.delta > 0;
        return (
          <div
            key={row.band}
            className="grid grid-cols-[3.5rem_1fr_3.5rem] items-center gap-1 px-1 py-0.5"
          >
            <span className="truncate text-[11px] font-medium">{row.band}</span>
            <div className="relative h-2.5 w-full rounded-sm bg-muted">
              <div className="absolute inset-y-0 left-1/2 w-px bg-border" />
              {neg ? (
                <div
                  className="absolute top-0 h-2.5 rounded-sm bg-sky-500/80"
                  style={{ right: '50%', width: `${pct}%` }}
                />
              ) : null}
              {pos ? (
                <div
                  className="absolute top-0 h-2.5 rounded-sm bg-rose-500/80"
                  style={{ left: '50%', width: `${pct}%` }}
                />
              ) : null}
            </div>
            <span
              className={cn(
                'text-right text-[10px] tabular-nums',
                neg ? 'text-sky-700' : pos ? 'text-rose-700' : 'text-muted-foreground'
              )}
            >
              {formatSigned(row.delta)}
            </span>
          </div>
        );
      })}
    </div>
  );
}

function SexCompareChart({
  selectedDong,
  onSelectDong,
}: {
  selectedDong: string | null;
  onSelectDong: (name: string | null) => void;
}) {
  const maxVal = Math.max(...RES_SEX_DONG.flatMap((r) => [r.m2025, r.f2025]), 1);
  return (
    <div className="max-h-48 space-y-1 overflow-auto rounded-md border border-border p-1.5">
      <div className="mb-1 flex justify-between text-[10px] text-muted-foreground">
        <span>행정동 남·여 (2025)</span>
        <span className="flex gap-2">
          <span className="text-sky-700">남</span>
          <span className="text-rose-700">여</span>
        </span>
      </div>
      {RES_SEX_DONG.map((row) => {
        const active = selectedDong === row.name;
        return (
          <button
            key={row.name}
            type="button"
            className={cn(
              'flex w-full flex-col gap-0.5 rounded px-1 py-1 text-left',
              active ? 'bg-primary/10' : 'hover:bg-muted/50'
            )}
            onClick={() => onSelectDong(active ? null : row.name)}
          >
            <div className="flex justify-between text-[11px]">
              <span className={cn('font-medium', active && 'text-primary')}>{row.name}</span>
              <span className="tabular-nums text-muted-foreground">
                {formatNum(row.m2025)} / {formatNum(row.f2025)}
              </span>
            </div>
            <div className="space-y-px">
              <div className="h-1 rounded-sm bg-muted">
                <div
                  className="h-1 rounded-sm bg-sky-500/80"
                  style={{ width: `${Math.max(2, (row.m2025 / maxVal) * 100)}%` }}
                />
              </div>
              <div className="h-1 rounded-sm bg-muted">
                <div
                  className="h-1 rounded-sm bg-rose-500/80"
                  style={{ width: `${Math.max(2, (row.f2025 / maxVal) * 100)}%` }}
                />
              </div>
            </div>
          </button>
        );
      })}
    </div>
  );
}

function MonthLineChart() {
  const maxVal = Math.max(...FL_MONTH_SERIES.flatMap((p) => [p.v2023, p.v2025]), 1);
  const minVal = Math.min(...FL_MONTH_SERIES.flatMap((p) => [p.v2023, p.v2025]));
  const span = Math.max(maxVal - minVal, 1);
  const h = 72;
  const w = 100;
  const pts = (key: 'v2023' | 'v2025') =>
    FL_MONTH_SERIES.map((p, i) => {
      const x = (i / (FL_MONTH_SERIES.length - 1)) * w;
      const y = h - ((p[key] - minVal) / span) * (h - 8) - 4;
      return `${x},${y}`;
    }).join(' ');

  return (
    <div className="rounded-md border border-border p-1.5">
      <div className="mb-1 flex justify-between text-[10px] text-muted-foreground">
        <span>월별 유동 (일평균 감각)</span>
        <span className="flex gap-2">
          <span className="text-teal-500">2023</span>
          <span className="text-teal-800">2025</span>
        </span>
      </div>
      <svg viewBox={`0 0 ${w} ${h}`} className="h-20 w-full" preserveAspectRatio="none">
        <polyline
          fill="none"
          stroke="rgb(45 212 191)"
          strokeWidth="1.2"
          points={pts('v2023')}
          vectorEffect="non-scaling-stroke"
        />
        <polyline
          fill="none"
          stroke="rgb(15 118 110)"
          strokeWidth="1.5"
          points={pts('v2025')}
          vectorEffect="non-scaling-stroke"
        />
      </svg>
      <div className="mt-0.5 flex justify-between text-[9px] text-muted-foreground">
        <span>1월</span>
        <span>6월</span>
        <span>12월</span>
      </div>
    </div>
  );
}
