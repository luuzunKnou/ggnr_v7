'use client';

import { useMemo } from 'react';
import {
  Chart as ChartJS,
  CategoryScale,
  LinearScale,
  LineElement,
  LineController,
  PointElement,
  Filler,
  Tooltip,
  type ChartData,
  type ChartOptions,
  type TooltipItem,
} from 'chart.js';
import { Line } from 'react-chartjs-2';
import { cn } from '@/lib/utils';
import {
  populationChangeYearLabel,
  whoMeta,
  type PopulationGridView,
  type PopulationMetricTopic,
  type PopulationWhoId,
} from './populationChangeConfig';
import { metricOf, type PlaceMetric } from './populationChangeQuery';

ChartJS.register(
  CategoryScale,
  LinearScale,
  LineElement,
  LineController,
  PointElement,
  Filler,
  Tooltip
);

const TEAL = '#0f766e';
const PRIMARY = '#2563eb';
const ROSE = '#f43f5e';
const SKY = '#0ea5e9';

const hideLabels = {
  datalabels: { display: false },
} as const;

function tipLabel(ctx: TooltipItem<'line'>) {
  const label = ctx.label ? `${ctx.label}: ` : '';
  const n =
    typeof ctx.parsed === 'object' && ctx.parsed != null && 'y' in ctx.parsed
      ? ctx.parsed.y
      : Number(ctx.raw);
  return `${label}${Number.isFinite(n) ? Number(n).toLocaleString() : '—'}`;
}

type Props = {
  topic: PopulationMetricTopic;
  who: PopulationWhoId;
  gridView: PopulationGridView;
  dongRows: PlaceMetric[];
  selectedDong: string | null;
  count?: number;
};

/**
 * 행정동 비교 — 위 «결과 그래프»(가로 막대)와 구분되도록
 * 라인(+영역)으로 같은 지표를 보여 준다.
 */
export function PopulationChangeResultCharts({
  who,
  gridView,
  dongRows,
  selectedDong,
  count,
}: Props) {
  const whoLabel = whoMeta(who)?.label ?? '전체';
  const viewLabel =
    gridView === 'delta'
      ? '증감'
      : gridView === 'rate'
        ? '증감율'
        : populationChangeYearLabel(gridView);
  const signed = gridView === 'delta' || gridView === 'rate';
  const n = count ?? dongRows.length;
  const sub =
    whoLabel !== '전체' ? `${n}개 · ${whoLabel} · ${viewLabel}` : `${n}개 · ${viewLabel}`;

  const rows = useMemo(
    () => [...dongRows].sort((a, b) => a.name.localeCompare(b.name, 'ko')),
    [dongRows]
  );

  const lineData = useMemo<ChartData<'line'>>(() => {
    const values = rows.map((d) => metricOf(d, gridView));
    return {
      labels: rows.map((d) => d.name),
      datasets: [
        {
          label: viewLabel,
          data: values,
          borderColor: TEAL,
          backgroundColor: 'rgba(15,118,110,0.12)',
          fill: true,
          tension: 0.35,
          borderWidth: 2,
          pointRadius: rows.map((d) => (selectedDong === d.name ? 5 : 3)),
          pointHoverRadius: 6,
          pointBackgroundColor: rows.map((d) => {
            if (selectedDong === d.name) return PRIMARY;
            const v = metricOf(d, gridView);
            if (!signed) return TEAL;
            if (v < 0) return SKY;
            if (v > 0) return ROSE;
            return TEAL;
          }),
          pointBorderColor: '#fff',
          pointBorderWidth: 1.5,
        },
      ],
    };
  }, [rows, gridView, viewLabel, selectedDong, signed]);

  const options = useMemo<ChartOptions<'line'>>(
    () => ({
      responsive: true,
      maintainAspectRatio: false,
      layout: { padding: { top: 6, right: 8, bottom: 2, left: 2 } },
      plugins: {
        legend: { display: false },
        tooltip: { enabled: true, callbacks: { label: tipLabel } },
        ...hideLabels,
      },
      scales: {
        x: {
          ticks: {
            font: { size: 10 },
            maxRotation: 40,
            minRotation: 0,
            autoSkip: true,
            maxTicksLimit: 9,
            color: '#64748b',
          },
          grid: { display: false },
          border: { display: false },
        },
        y: {
          grace: '12%',
          ticks: {
            callback: (v) => Number(v).toLocaleString(),
            font: { size: 10 },
            maxTicksLimit: 5,
            color: '#64748b',
          },
          grid: { color: 'rgba(148,163,184,0.22)' },
          border: { display: false },
        },
      },
    }),
    []
  );

  if (dongRows.length === 0) {
    return (
      <p className="py-4 text-center text-[11px] text-muted-foreground">표시할 행정동이 없습니다.</p>
    );
  }

  return (
    <div className="flex h-full min-h-0 w-full flex-col overflow-hidden rounded border border-border bg-background">
      <div
        className={cn(
          'sticky top-0 z-[1] flex shrink-0 items-center justify-between gap-2 border-b border-border/70 bg-background px-2 py-1.5'
        )}
      >
        <span className="text-[11px] font-semibold text-foreground">행정동 추이</span>
        <span className="text-[10px] text-muted-foreground">{sub}</span>
      </div>
      <div className="relative min-h-0 flex-1">
        <div className="absolute inset-0 px-1.5 py-1.5">
          <Line data={lineData} options={options} />
        </div>
      </div>
    </div>
  );
}
