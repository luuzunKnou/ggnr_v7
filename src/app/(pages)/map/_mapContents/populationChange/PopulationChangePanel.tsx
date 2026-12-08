'use client';

import { useMemo } from 'react';
import {
  Chart as ChartJS,
  CategoryScale,
  LinearScale,
  BarElement,
  BarController,
  ArcElement,
  DoughnutController,
  Tooltip,
  Legend,
  type ChartData,
  type ChartOptions,
} from 'chart.js';
import { Bar, Doughnut } from 'react-chartjs-2';
import { X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Button } from '@/app/shadcnComponents/ui/button';
import {
  POPULATION_CHANGE_TABS,
  POPULATION_CHANGE_YEAR_VIEWS,
} from './populationChangeConfig';
import { usePopulationChange } from './populationChangeContext';
import {
  AGE_BAND_2025,
  DONG_RESIDENT_ROWS,
  RESIDENT_STAT_GROUPS,
  RESIDENT_STAT_TITLES,
  SUMMARY_KPI_ROWS,
  TAB_STAT_TITLES,
} from './populationChangeMockData';

ChartJS.register(
  CategoryScale,
  LinearScale,
  BarElement,
  BarController,
  ArcElement,
  DoughnutController,
  Tooltip,
  Legend
);

type Props = {
  onClose: () => void;
};

export function PopulationChangePanel({ onClose }: Props) {
  const {
    tab,
    setTab,
    statId,
    selectStat,
    spaceMode,
    setSpaceMode,
    yearView,
    setYearView,
    selectedDong,
    setSelectedDong,
  } = usePopulationChange();

  const titles = TAB_STAT_TITLES[tab];
  const activeTitle = RESIDENT_STAT_TITLES.find((t) => t.id === statId) ?? RESIDENT_STAT_TITLES[0];
  const isCompare = yearView === 'compare';
  const selectedRow = DONG_RESIDENT_ROWS.find((r) => r.name === selectedDong) ?? null;

  const barData: ChartData<'bar'> = useMemo(() => {
    const labels = DONG_RESIDENT_ROWS.map((r) => r.name);
    if (yearView === 'compare') {
      return {
        labels,
        datasets: [
          {
            label: '2023',
            data: DONG_RESIDENT_ROWS.map((r) => r.y2023),
            backgroundColor: 'rgba(148, 163, 184, 0.75)',
          },
          {
            label: '2025',
            data: DONG_RESIDENT_ROWS.map((r) => r.y2025),
            backgroundColor: 'rgba(34, 197, 94, 0.8)',
          },
        ],
      };
    }
    if (yearView === 'y2023') {
      return {
        labels,
        datasets: [
          {
            label: '2023 거주',
            data: DONG_RESIDENT_ROWS.map((r) => r.y2023),
            backgroundColor: 'rgba(100, 116, 139, 0.85)',
          },
        ],
      };
    }
    return {
      labels,
      datasets: [
        {
          label: '2025 거주',
          data: DONG_RESIDENT_ROWS.map((r) => r.y2025),
          backgroundColor: 'rgba(34, 197, 94, 0.85)',
        },
      ],
    };
  }, [yearView]);

  const deltaBarData: ChartData<'bar'> = useMemo(
    () => ({
      labels: DONG_RESIDENT_ROWS.map((r) => r.name),
      datasets: [
        {
          label: '증감(명)',
          data: DONG_RESIDENT_ROWS.map((r) => r.delta),
          backgroundColor: DONG_RESIDENT_ROWS.map((r) =>
            r.delta < 0 ? 'rgba(37, 99, 235, 0.75)' : 'rgba(220, 38, 38, 0.75)'
          ),
        },
      ],
    }),
    []
  );

  const barOptions: ChartOptions<'bar'> = useMemo(
    () => ({
      responsive: true,
      maintainAspectRatio: false,
      plugins: { legend: { position: 'bottom', labels: { boxWidth: 10, font: { size: 11 } } } },
      scales: {
        x: { ticks: { font: { size: 10 }, maxRotation: 45, minRotation: 45 } },
        y: { ticks: { font: { size: 10 } } },
      },
    }),
    []
  );

  const doughnutData: ChartData<'doughnut'> = useMemo(
    () => ({
      labels: AGE_BAND_2025.map((a) => a.label),
      datasets: [
        {
          data: AGE_BAND_2025.map((a) => a.value),
          backgroundColor: [
            '#bbf7d0',
            '#86efac',
            '#4ade80',
            '#22c55e',
            '#16a34a',
            '#15803d',
            '#166534',
            '#14532d',
          ],
          borderWidth: 0,
        },
      ],
    }),
    []
  );

  const doughnutOptions: ChartOptions<'doughnut'> = useMemo(
    () => ({
      responsive: true,
      maintainAspectRatio: false,
      plugins: { legend: { position: 'bottom', labels: { boxWidth: 8, font: { size: 10 } } } },
      cutout: '58%',
    }),
    []
  );

  const yearHint = isCompare
    ? '지도: 증감 색 · 표·그래프로 2023↔2025 비교'
    : yearView === 'y2023'
      ? '지도: 2023년 말 거주 격자/행정동'
      : '지도: 2025년 말 거주 격자/행정동';

  const showCompositionChart =
    !isCompare &&
    (activeTitle.group === '비율·성비' || activeTitle.group === '세대·가구');

  return (
    <div className="flex h-full min-h-0 flex-col bg-white text-slate-800">
      <div className="flex items-center justify-between border-b border-slate-200 px-3 py-2">
        <div>
          <div className="text-sm font-semibold">인구변화</div>
          <div className="text-[11px] text-slate-500">울산 동구 · 프로토</div>
        </div>
        <Button type="button" variant="ghost" size="icon" className="h-8 w-8" onClick={onClose}>
          <X className="h-4 w-4" />
        </Button>
      </div>

      <div className="flex border-b border-slate-200">
        {POPULATION_CHANGE_TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            className={cn(
              'flex-1 px-2 py-2.5 text-xs font-medium transition-colors',
              tab === t.id
                ? 'border-b-2 border-emerald-600 text-emerald-700'
                : 'text-slate-500 hover:bg-slate-50'
            )}
            onClick={() => {
              setTab(t.id);
              if (t.id === 'resident') {
                selectStat('A-1');
                setSpaceMode('grid');
                setYearView('y2025');
              }
            }}
          >
            {t.label}
          </button>
        ))}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto">
        {tab !== 'resident' ? (
          <div className="space-y-2 p-4 text-sm text-slate-600">
            <p className="font-medium text-slate-800">{tab === 'foreigner' ? '외국인' : '유동변화'}</p>
            <p>이 주제는 준비 중입니다. 1차는 거주민 탭만 연결했습니다.</p>
          </div>
        ) : (
          <>
            <div className="border-b border-slate-100 px-3 py-2">
              <div className="mb-1.5 text-[11px] font-medium text-slate-500">
                통계 제목 (부록 A · {titles.length}종)
              </div>
              <select
                className="h-9 w-full rounded-md border border-slate-200 bg-white px-2 text-xs text-slate-800 outline-none focus:border-emerald-500"
                value={statId}
                onChange={(e) => selectStat(e.target.value)}
                aria-label="통계 제목"
              >
                {RESIDENT_STAT_GROUPS.map((group) => (
                  <optgroup key={group} label={group}>
                    {titles
                      .filter((title) => title.group === group)
                      .map((title) => (
                        <option key={title.id} value={title.id}>
                          {title.label}
                        </option>
                      ))}
                  </optgroup>
                ))}
              </select>
              <p className="mt-1.5 text-[10px] text-slate-400">
                {activeTitle.basis} · {activeTitle.group}
              </p>
            </div>

            <div className="flex gap-1 border-b border-slate-100 px-3 py-2">
              {(
                [
                  { id: 'grid' as const, label: '격자 모드' },
                  { id: 'dong' as const, label: '행정동 모드' },
                ] as const
              ).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  className={cn(
                    'flex-1 rounded-md px-2 py-2 text-xs font-medium',
                    spaceMode === m.id
                      ? 'bg-slate-800 text-white'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  )}
                  onClick={() => setSpaceMode(m.id)}
                >
                  {m.label}
                </button>
              ))}
            </div>

            <div
              className={cn(
                'border-b px-3 py-2',
                isCompare ? 'border-rose-100 bg-rose-50/40' : 'border-slate-100'
              )}
            >
              <div className="mb-1.5 text-[11px] font-medium text-slate-500">시점 · 비교</div>
              <div className="flex gap-1">
                {POPULATION_CHANGE_YEAR_VIEWS.map((y) => (
                  <button
                    key={y.id}
                    type="button"
                    className={cn(
                      'flex-1 rounded-md px-2 py-2 text-xs font-medium',
                      yearView === y.id
                        ? y.id === 'compare'
                          ? 'bg-rose-700 text-white'
                          : 'bg-emerald-700 text-white'
                        : y.id === 'compare'
                          ? 'bg-rose-50 text-rose-900 hover:bg-rose-100'
                          : 'bg-emerald-50 text-emerald-900 hover:bg-emerald-100'
                    )}
                    onClick={() => {
                      setYearView(y.id);
                      if (y.id === 'compare') selectStat('A-36');
                    }}
                  >
                    {y.label}
                  </button>
                ))}
              </div>
              <p className="mt-1.5 text-[10px] text-slate-500">{yearHint}</p>
            </div>

            {selectedRow && spaceMode === 'dong' && (
              <div
                className={cn(
                  'mx-3 mt-2 rounded-md border px-2.5 py-2 text-[11px]',
                  isCompare ? 'border-rose-200 bg-white' : 'border-emerald-200 bg-emerald-50/50'
                )}
              >
                <div className="font-semibold text-slate-800">{selectedRow.name}</div>
                <div className="mt-1 grid grid-cols-3 gap-1 tabular-nums text-slate-700">
                  <div>
                    <div className="text-[10px] text-slate-400">2023</div>
                    {selectedRow.y2023.toLocaleString()}
                  </div>
                  <div>
                    <div className="text-[10px] text-slate-400">2025</div>
                    {selectedRow.y2025.toLocaleString()}
                  </div>
                  <div>
                    <div className="text-[10px] text-slate-400">증감</div>
                    <span
                      className={
                        selectedRow.delta < 0
                          ? 'text-blue-600'
                          : selectedRow.delta > 0
                            ? 'text-red-600'
                            : ''
                      }
                    >
                      {selectedRow.delta > 0 ? `+${selectedRow.delta}` : selectedRow.delta}
                    </span>
                  </div>
                </div>
              </div>
            )}

            <div className="space-y-3 px-3 py-3">
              <div>
                <div className="mb-1 text-[11px] font-medium text-slate-500">
                  주요 인구변화 (2023 ↔ 2025)
                </div>
                <div className="overflow-hidden rounded-md border border-slate-200">
                  <table className="w-full text-[11px]">
                    <thead className="bg-slate-50 text-slate-600">
                      <tr>
                        <th className="px-2 py-1.5 text-left font-medium">지표</th>
                        <th className="px-2 py-1.5 text-right font-medium">2023</th>
                        <th className="px-2 py-1.5 text-right font-medium">2025</th>
                        <th
                          className={cn(
                            'px-2 py-1.5 text-right font-medium',
                            isCompare && 'bg-rose-50 text-rose-800'
                          )}
                        >
                          증감
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {SUMMARY_KPI_ROWS.map((row) => (
                        <tr key={row.label} className="border-t border-slate-100">
                          <td className="px-2 py-1.5">{row.label}</td>
                          <td className="px-2 py-1.5 text-right tabular-nums">{row.y2023}</td>
                          <td className="px-2 py-1.5 text-right tabular-nums">{row.y2025}</td>
                          <td
                            className={cn(
                              'px-2 py-1.5 text-right tabular-nums',
                              isCompare && 'bg-rose-50/70 font-medium'
                            )}
                          >
                            {row.delta}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <div>
                <div className="mb-1 text-[11px] font-medium text-slate-500">
                  {showCompositionChart
                    ? '구성 그래프(프로토)'
                    : isCompare
                      ? '행정동별 거주인구 비교 (2023·2025)'
                      : `행정동별 거주인구 (${yearView === 'y2023' ? '2023' : '2025'})`}
                </div>
                <div className="h-44 rounded-md border border-slate-200 bg-slate-50/50 p-2">
                  {showCompositionChart ? (
                    <Doughnut data={doughnutData} options={doughnutOptions} />
                  ) : (
                    <Bar data={barData} options={barOptions} />
                  )}
                </div>
              </div>

              {isCompare && (
                <div>
                  <div className="mb-1 text-[11px] font-medium text-slate-500">행정동별 증감(명)</div>
                  <div className="h-40 rounded-md border border-rose-100 bg-rose-50/30 p-2">
                    <Bar data={deltaBarData} options={barOptions} />
                  </div>
                </div>
              )}

              <div>
                <div className="mb-1 flex items-center justify-between">
                  <div className="text-[11px] font-medium text-slate-500">행정동별 통계 표</div>
                  {selectedDong && spaceMode === 'dong' && (
                    <span className="text-[10px] text-emerald-700">선택: {selectedDong}</span>
                  )}
                </div>
                <div className="overflow-hidden rounded-md border border-slate-200">
                  <table className="w-full text-[11px]">
                    <thead className="bg-slate-50 text-slate-600">
                      <tr>
                        <th className="px-2 py-1.5 text-left font-medium">행정동</th>
                        <th className="px-2 py-1.5 text-right font-medium">2023</th>
                        <th className="px-2 py-1.5 text-right font-medium">2025</th>
                        <th
                          className={cn(
                            'px-2 py-1.5 text-right font-medium',
                            isCompare && 'bg-rose-50 text-rose-800'
                          )}
                        >
                          증감
                        </th>
                        <th className="px-2 py-1.5 text-right font-medium">비중%</th>
                      </tr>
                    </thead>
                    <tbody>
                      {[...DONG_RESIDENT_ROWS]
                        .sort((a, b) => (isCompare ? a.delta - b.delta : b.y2025 - a.y2025))
                        .map((row) => (
                          <tr
                            key={row.name}
                            className={cn(
                              'cursor-pointer border-t border-slate-100 hover:bg-emerald-50/60',
                              selectedDong === row.name && 'bg-emerald-50'
                            )}
                            onClick={() => {
                              if (spaceMode !== 'dong') setSpaceMode('dong');
                              setSelectedDong(selectedDong === row.name ? null : row.name);
                            }}
                          >
                            <td className="px-2 py-1.5 font-medium">{row.name}</td>
                            <td className="px-2 py-1.5 text-right tabular-nums">
                              {row.y2023.toLocaleString()}
                            </td>
                            <td className="px-2 py-1.5 text-right tabular-nums">
                              {row.y2025.toLocaleString()}
                            </td>
                            <td
                              className={cn(
                                'px-2 py-1.5 text-right tabular-nums',
                                isCompare && 'bg-rose-50/60 font-semibold',
                                row.delta < 0
                                  ? 'text-blue-600'
                                  : row.delta > 0
                                    ? 'text-red-600'
                                    : ''
                              )}
                            >
                              {row.delta > 0 ? `+${row.delta}` : row.delta}
                            </td>
                            <td className="px-2 py-1.5 text-right tabular-nums">{row.share2025}</td>
                          </tr>
                        ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
