'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Button } from '@/app/shadcnComponents/ui/button';
import { Input } from '@/app/shadcnComponents/ui/input';
import { cn } from '@/lib/utils';
import { call } from '@/lib/api';
import { RefreshCw, Search } from 'lucide-react';
import { USER_MANAGER_UI_STYLE, USER_STATS_HISTORY_TABLE } from './userManagerUiVariants';
import {
  DATE_TYPE_LABEL,
  LoginBarChartSvg as PeriodBarChartSvg,
  rangeForDateType,
  seoulYmd,
  type ChartPoint,
  type DateType,
} from './UserAccessStats';

type PivotRow = {
  serEng: string;
  serKor: string;
  total: number;
  userCount: number;
  counts: Record<string, number>;
};

type SystemOption = { sys_key: string; sys_kor: string };

type Range = { startDate: string; endDate: string; systemKey: string };

const uiStyle = USER_MANAGER_UI_STYLE;
const statsTable = USER_STATS_HISTORY_TABLE;
/** 집계 표 — 가로줄만 (세로 테두리 없음) */
const pivotRowClass = statsTable.tableRowPivot;
const pivotCellClass = cn(statsTable.tableCell, 'border-r-0');

function defaultRange() {
  const end = seoulYmd(new Date());
  return { ...rangeForDateType(end, 'month'), dateType: 'month' as DateType };
}

export function FeatureUsageStats() {
  const initial = defaultRange();
  const [startDate, setStartDate] = useState(initial.startDate);
  const [endDate, setEndDate] = useState(initial.endDate);
  const [dateType, setDateType] = useState<DateType>(initial.dateType);
  const [systemKey, setSystemKey] = useState('');
  const [systems, setSystems] = useState<SystemOption[]>([]);
  const [statsLoading, setStatsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tableMissing, setTableMissing] = useState(false);
  const [dateList, setDateList] = useState<string[]>([]);
  const [chartData, setChartData] = useState<ChartPoint[]>([]);
  const [pivotRows, setPivotRows] = useState<PivotRow[]>([]);
  const [truncated, setTruncated] = useState(false);
  const [userCount, setUserCount] = useState(0);

  const loadStats = useCallback(
    async (override?: Partial<Range> & { dateType?: DateType }) => {
      const range: Range = {
        startDate: override?.startDate ?? startDate,
        endDate: override?.endDate ?? endDate,
        systemKey: override?.systemKey ?? systemKey,
      };
      if (range.startDate > range.endDate) {
        setError('시작일이 종료일보다 늦습니다.');
        return;
      }
      const dt = override?.dateType ?? dateType;
      setStatsLoading(true);
      setError(null);
      try {
        const res = await call('', 'POST', {
          service: 'featureUsageService',
          action: 'listFeatureUsageStats',
          params: {
            startDate: range.startDate.replace(/-/g, ''),
            endDate: range.endDate.replace(/-/g, ''),
            systemKey: range.systemKey || undefined,
            dateType: dt,
          },
        });
        if (!res?.success) throw new Error(res?.error ?? '집계 조회 실패');
        const data = (res.data ?? {}) as {
          dateList?: string[];
          chartData?: ChartPoint[];
          pivotRows?: PivotRow[];
          truncated?: boolean;
          tableMissing?: boolean;
          userCount?: number;
        };
        setDateList(Array.isArray(data.dateList) ? data.dateList : []);
        setChartData(Array.isArray(data.chartData) ? data.chartData : []);
        setPivotRows(Array.isArray(data.pivotRows) ? data.pivotRows : []);
        setTruncated(Boolean(data.truncated));
        setTableMissing(Boolean(data.tableMissing));
        setUserCount(Number(data.userCount ?? 0));
      } catch (e: unknown) {
        setError(e instanceof Error ? e.message : '집계 조회 실패');
        setDateList([]);
        setChartData([]);
        setPivotRows([]);
        setUserCount(0);
      } finally {
        setStatsLoading(false);
      }
    },
    [startDate, endDate, systemKey, dateType]
  );

  useEffect(() => {
    void loadStats();
    call('', 'POST', { service: 'configService', action: 'getSystemListAll', params: {} })
      .then((res) => {
        const data = res?.data ?? res;
        const list = Array.isArray(data?.systems) ? data.systems : [];
        setSystems(
          list
            .map((s: { sys_key?: string; sys_kor?: string }) => ({
              sys_key: String(s.sys_key ?? '').trim(),
              sys_kor: String(s.sys_kor ?? '').trim(),
            }))
            .filter((s: SystemOption) => s.sys_key)
        );
      })
      .catch(() => setSystems([]));
  }, []); // eslint-disable-line react-hooks/exhaustive-deps -- 최초 1회

  const onChangeDateType = (next: DateType) => {
    const nextRange = rangeForDateType(endDate, next);
    setDateType(next);
    setStartDate(nextRange.startDate);
    setEndDate(nextRange.endDate);
    void loadStats({ ...nextRange, dateType: next });
  };

  const sumByDate = useMemo(() => {
    const m = new Map(chartData.map((c) => [c.label, c.count]));
    return dateList.map((d) => m.get(d) ?? 0);
  }, [chartData, dateList]);
  const sumTotal = useMemo(() => sumByDate.reduce((a, b) => a + b, 0), [sumByDate]);

  return (
    <div className="flex flex-col gap-3">
      <div className={cn(uiStyle.toolbar, 'flex-wrap')}>
        <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <span>시작</span>
          <Input
            type="date"
            className="h-8 w-[10.5rem] rounded-none text-xs"
            value={startDate}
            onChange={(e) => setStartDate(e.target.value)}
            title="조회 시작일"
          />
        </label>
        <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <span>종료</span>
          <Input
            type="date"
            className="h-8 w-[10.5rem] rounded-none text-xs"
            value={endDate}
            onChange={(e) => setEndDate(e.target.value)}
            title="조회 종료일"
          />
        </label>
        <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <span>시스템</span>
          <select
            className="h-8 min-w-[8rem] rounded-none border border-input bg-background px-2 text-xs text-foreground"
            value={systemKey}
            onChange={(e) => setSystemKey(e.target.value)}
            title="시스템별로 걸러 보기"
          >
            <option value="">전체</option>
            {systems.map((s) => (
              <option key={s.sys_key} value={s.sys_key}>
                {s.sys_kor || s.sys_key}
              </option>
            ))}
          </select>
        </label>
        <div className="flex items-center gap-1">
          {(['month', 'week', 'day'] as const).map((t) => (
            <Button
              key={t}
              type="button"
              size="sm"
              variant={dateType === t ? 'default' : 'outline'}
              className={cn(
                'h-8 rounded-none px-2.5 text-xs',
                dateType === t ? undefined : uiStyle.secondaryButton
              )}
              onClick={() => onChangeDateType(t)}
              title={`${DATE_TYPE_LABEL[t]} 집계`}
            >
              {DATE_TYPE_LABEL[t]}
            </Button>
          ))}
        </div>
        <Button
          type="button"
          size="sm"
          variant="outline"
          className={cn('shrink-0 gap-1 rounded-none', uiStyle.secondaryButton)}
          onClick={() => void loadStats()}
          disabled={statsLoading}
          title="검색"
        >
          <Search className="h-3.5 w-3.5" />
          검색
        </Button>
        <div className="ml-auto flex items-center gap-2">
          {error ? (
            <span className="max-w-[14rem] truncate text-xs text-destructive" title={error}>
              {error}
            </span>
          ) : null}
          <Button
            type="button"
            size="sm"
            variant="outline"
            className={cn('shrink-0 gap-1 rounded-none', uiStyle.secondaryButton)}
            onClick={() => void loadStats()}
            disabled={statsLoading}
            title="새로고침"
          >
            <RefreshCw className={cn('h-3.5 w-3.5', statsLoading && 'animate-spin')} />
            새로고침
          </Button>
        </div>
      </div>

      {tableMissing ? (
        <p className="rounded-sm border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-300">
          기능 사용 기록 테이블(feature_usage_log)이 DB에 아직 없어 사용 기록이 저장되지 않습니다.
          docs/sql/20261127_1355_feature_usage_log.sql 을 대상 DB에 실행해야 기록이 쌓입니다.
        </p>
      ) : null}

      <div className="grid min-h-0 shrink-0 gap-3 lg:grid-cols-2">
        <section className="rounded-md border border-border bg-card p-3">
          <h3 className="mb-2 text-sm font-medium text-foreground">기간별 사용통계 그래프</h3>
          {statsLoading ? (
            <div className="flex h-[280px] items-center justify-center text-xs text-muted-foreground">
              집계 중…
            </div>
          ) : (
            <PeriodBarChartSvg data={chartData} ariaLabel="기간별 기능 사용 횟수 막대 그래프" />
          )}
        </section>
        <section className="flex min-h-0 flex-col rounded-md border border-border bg-card p-3">
          <h3 className="mb-2 text-sm font-medium text-foreground">기간별 사용통계 집계표</h3>
          {truncated ? (
            <p className="mb-1 text-[11px] text-amber-700 dark:text-amber-400">
              구간이 많아 일부만 표시합니다. 기간을 줄이거나 월·주 단위를 사용하세요.
            </p>
          ) : null}
          <div className="max-h-[22rem] min-h-0 flex-1 overflow-auto">
            <table className={cn(uiStyle.table, 'min-w-max text-[11px] [&_th]:border-r-0 [&_td]:border-r-0')}>
              <thead className={cn('sticky top-0', statsTable.tableHead)}>
                <tr>
                  <th className={cn('whitespace-nowrap text-left', pivotCellClass)}>기능</th>
                  <th className={cn('whitespace-nowrap text-center', pivotCellClass)}>합계</th>
                  <th className={cn('whitespace-nowrap text-center', pivotCellClass)}>사용자 수</th>
                  {dateList.map((d) => (
                    <th key={d} className={cn('whitespace-nowrap text-center', pivotCellClass)}>
                      {d}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                <tr className={cn(pivotRowClass, 'bg-muted/40 font-medium')}>
                  <td className={pivotCellClass}>합계</td>
                  <td className={cn('text-center tabular-nums', pivotCellClass)}>{sumTotal}</td>
                  <td
                    className={cn('text-center tabular-nums', pivotCellClass)}
                    title="기간 내 사용자 (기능 간 중복 제외)"
                  >
                    {userCount}
                  </td>
                  {sumByDate.map((n, i) => (
                    <td key={dateList[i]} className={cn('text-center tabular-nums', pivotCellClass)}>
                      {n}
                    </td>
                  ))}
                </tr>
                {statsLoading ? (
                  <tr className={pivotRowClass}>
                    <td className={cn('text-muted-foreground', pivotCellClass)} colSpan={3 + dateList.length}>
                      집계 중…
                    </td>
                  </tr>
                ) : pivotRows.length === 0 ? (
                  <tr className={pivotRowClass}>
                    <td
                      className={cn('text-muted-foreground', pivotCellClass)}
                      colSpan={3 + Math.max(dateList.length, 1)}
                    >
                      집계 데이터가 없습니다.
                    </td>
                  </tr>
                ) : (
                  pivotRows.map((r) => (
                    <tr key={r.serEng} className={pivotRowClass}>
                      <td
                        className={cn('truncate max-w-[9rem]', pivotCellClass)}
                        title={`${r.serKor} (${r.serEng})`}
                      >
                        {r.serKor}
                      </td>
                      <td className={cn('text-center font-medium tabular-nums', pivotCellClass)}>
                        {r.total}
                      </td>
                      <td className={cn('text-center tabular-nums', pivotCellClass)}>{r.userCount}</td>
                      {dateList.map((d) => (
                        <td key={d} className={cn('text-center tabular-nums', pivotCellClass)}>
                          {r.counts[d] ?? 0}
                        </td>
                      ))}
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </div>
  );
}
