'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Button } from '@/app/shadcnComponents/ui/button';
import { Input } from '@/app/shadcnComponents/ui/input';
import { cn } from '@/lib/utils';
import { call } from '@/lib/api';
import { RefreshCw, Search, X } from 'lucide-react';
import { USER_MANAGER_UI_STYLE, USER_STATS_HISTORY_TABLE } from './userManagerUiVariants';
import {
  DATE_TYPE_LABEL,
  LoginBarChartSvg as PeriodBarChartSvg,
  formatDept,
  formatTime,
  rangeForDateType,
  seoulYmd,
  type ChartPoint,
  type DateType,
} from './UserAccessStats';

type FeatureRow = {
  serEng: string;
  serKor: string;
  useCount: number;
  userCount: number;
  lastUsed: string | null;
};

type PivotRow = {
  serEng: string;
  serKor: string;
  total: number;
  counts: Record<string, number>;
};

type LogRow = {
  fuKey: number;
  usedAt: string | null;
  usrId: string | null;
  usrName: string | null;
  ugName: string | null;
  utName: string | null;
  serEng: string;
  serKor: string;
  systemKey: string | null;
};

type UserRow = {
  usrId: string;
  usrName: string | null;
  ugName: string | null;
  useCount: number;
  lastUsed: string | null;
};

type SystemOption = { sys_key: string; sys_kor: string };

type Range = { startDate: string; endDate: string; systemKey: string };

const PAGE_SIZE = 20;

const uiStyle = USER_MANAGER_UI_STYLE;
const statsTable = USER_STATS_HISTORY_TABLE;
const tableRowClass = statsTable.tableRow;
/** 집계 표 — 가로줄만 (세로 테두리 없음) */
const pivotRowClass = statsTable.tableRowPivot;
const pivotCellClass = cn(statsTable.tableCell, 'border-r-0');

function defaultRange() {
  const end = seoulYmd(new Date());
  return { ...rangeForDateType(end, 'month'), dateType: 'month' as DateType };
}

function userDisplayName(id: string | null, name: string | null): string {
  if (id === 'su') return name?.trim() || '슈퍼관리자';
  return name?.trim() || '—';
}

export function FeatureUsageStats() {
  const initial = defaultRange();
  const [startDate, setStartDate] = useState(initial.startDate);
  const [endDate, setEndDate] = useState(initial.endDate);
  const [dateType, setDateType] = useState<DateType>(initial.dateType);
  const [systemKey, setSystemKey] = useState('');
  const [systems, setSystems] = useState<SystemOption[]>([]);
  const [keyword, setKeyword] = useState('');
  const [page, setPage] = useState(1);
  const [logRows, setLogRows] = useState<LogRow[]>([]);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(false);
  const [statsLoading, setStatsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tableMissing, setTableMissing] = useState(false);
  const [dateList, setDateList] = useState<string[]>([]);
  const [chartData, setChartData] = useState<ChartPoint[]>([]);
  const [pivotRows, setPivotRows] = useState<PivotRow[]>([]);
  const [featureRows, setFeatureRows] = useState<FeatureRow[]>([]);
  const [truncated, setTruncated] = useState(false);
  const [selectedEng, setSelectedEng] = useState<string | null>(null);
  const [userRows, setUserRows] = useState<UserRow[]>([]);
  const [usersLoading, setUsersLoading] = useState(false);
  const [usersError, setUsersError] = useState<string | null>(null);
  /** 늦게 도착한 응답이 최신 조회를 덮어쓰지 않게 */
  const usersSeqRef = useRef(0);

  const systemLabel = useMemo(
    () => new Map(systems.map((s) => [s.sys_key, s.sys_kor || s.sys_key])),
    [systems]
  );

  const loadUsers = useCallback(async (serEng: string, range: Range) => {
    const seq = ++usersSeqRef.current;
    setUsersLoading(true);
    setUsersError(null);
    try {
      const res = await call('', 'POST', {
        service: 'featureUsageService',
        action: 'listFeatureUsageUsers',
        params: {
          serEng,
          startDate: range.startDate.replace(/-/g, ''),
          endDate: range.endDate.replace(/-/g, ''),
          systemKey: range.systemKey || undefined,
        },
      });
      if (!res?.success) throw new Error(res?.error ?? '사용자별 조회 실패');
      if (seq !== usersSeqRef.current) return;
      const data = (res.data ?? {}) as { rows?: UserRow[] };
      setUserRows(Array.isArray(data.rows) ? data.rows : []);
    } catch (e: unknown) {
      if (seq !== usersSeqRef.current) return;
      setUsersError(e instanceof Error ? e.message : '사용자별 조회 실패');
      setUserRows([]);
    } finally {
      if (seq === usersSeqRef.current) setUsersLoading(false);
    }
  }, []);

  const loadStats = useCallback(
    async (override?: Partial<Range> & { dateType?: DateType }) => {
      const range: Range = {
        startDate: override?.startDate ?? startDate,
        endDate: override?.endDate ?? endDate,
        systemKey: override?.systemKey ?? systemKey,
      };
      const dt = override?.dateType ?? dateType;
      setStatsLoading(true);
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
          rows?: FeatureRow[];
          truncated?: boolean;
          tableMissing?: boolean;
        };
        setDateList(Array.isArray(data.dateList) ? data.dateList : []);
        setChartData(Array.isArray(data.chartData) ? data.chartData : []);
        setPivotRows(Array.isArray(data.pivotRows) ? data.pivotRows : []);
        setFeatureRows(Array.isArray(data.rows) ? data.rows : []);
        setTruncated(Boolean(data.truncated));
        setTableMissing(Boolean(data.tableMissing));
        if (selectedEng) void loadUsers(selectedEng, range);
      } catch (e: unknown) {
        setError(e instanceof Error ? e.message : '집계 조회 실패');
        setDateList([]);
        setChartData([]);
        setPivotRows([]);
        setFeatureRows([]);
      } finally {
        setStatsLoading(false);
      }
    },
    [startDate, endDate, systemKey, dateType, selectedEng, loadUsers]
  );

  const loadList = useCallback(
    async (
      pageNum: number,
      keywordOverride?: string,
      rangeOverride?: Partial<Range>
    ) => {
      setLoading(true);
      setError(null);
      const kw = keywordOverride !== undefined ? keywordOverride.trim() : keyword.trim();
      const sd = rangeOverride?.startDate ?? startDate;
      const ed = rangeOverride?.endDate ?? endDate;
      const sys = rangeOverride?.systemKey ?? systemKey;
      try {
        const res = await call('', 'POST', {
          service: 'featureUsageService',
          action: 'listFeatureUsageLog',
          params: {
            startDate: sd.replace(/-/g, ''),
            endDate: ed.replace(/-/g, ''),
            systemKey: sys || undefined,
            keyword: kw || undefined,
            page: pageNum,
            pageSize: PAGE_SIZE,
          },
        });
        if (!res?.success) throw new Error(res?.error ?? '조회 실패');
        const data = (res.data ?? {}) as {
          rows?: LogRow[];
          total?: number;
          totalPages?: number;
          page?: number;
        };
        setLogRows(Array.isArray(data.rows) ? data.rows : []);
        setTotal(Number(data.total ?? 0));
        setTotalPages(Math.max(1, Number(data.totalPages ?? 1)));
        setPage(Number(data.page ?? pageNum));
      } catch (e: unknown) {
        setError(e instanceof Error ? e.message : '목록 조회 실패');
        setLogRows([]);
      } finally {
        setLoading(false);
      }
    },
    [startDate, endDate, systemKey, keyword]
  );

  const loadAll = useCallback(
    async (
      pageNum = 1,
      keywordOverride?: string,
      override?: Partial<Range> & { dateType?: DateType }
    ) => {
      if ((override?.startDate ?? startDate) > (override?.endDate ?? endDate)) {
        setError('시작일이 종료일보다 늦습니다.');
        return;
      }
      await Promise.all([loadStats(override), loadList(pageNum, keywordOverride, override)]);
    },
    [loadStats, loadList, startDate, endDate]
  );

  useEffect(() => {
    void loadAll(1);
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
    void loadAll(1, undefined, { ...nextRange, dateType: next });
  };

  const closeUsers = () => {
    usersSeqRef.current += 1;
    setSelectedEng(null);
    setUserRows([]);
    setUsersLoading(false);
  };

  const onFeatureRowClick = (serEng: string) => {
    if (selectedEng === serEng) {
      closeUsers();
      return;
    }
    setSelectedEng(serEng);
    void loadUsers(serEng, { startDate, endDate, systemKey });
  };

  const sumByDate = useMemo(() => {
    const m = new Map(chartData.map((c) => [c.label, c.count]));
    return dateList.map((d) => m.get(d) ?? 0);
  }, [chartData, dateList]);
  const sumTotal = useMemo(() => sumByDate.reduce((a, b) => a + b, 0), [sumByDate]);

  const usedFeatureCount = useMemo(
    () => featureRows.filter((r) => r.useCount > 0).length,
    [featureRows]
  );
  const selectedRow = useMemo(
    () => featureRows.find((r) => r.serEng === selectedEng) ?? null,
    [featureRows, selectedEng]
  );

  const busy = loading || statsLoading;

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
        <div className="relative h-8 max-w-xs min-w-[12rem] flex-1">
          <Input
            className={cn(
              'h-8 w-full rounded-none text-xs',
              keyword.trim() ? 'pr-8' : undefined
            )}
            placeholder="상세 목록: 기능·아이디·이름·부서"
            value={keyword}
            onChange={(e) => setKeyword(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void loadAll(1);
            }}
            title="상세 목록 검색어"
          />
          {keyword.trim() ? (
            <button
              type="button"
              className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded-sm p-0.5 text-muted-foreground hover:bg-muted hover:text-foreground"
              onClick={() => {
                setKeyword('');
                void loadAll(1, '');
              }}
              title="검색어 지우기"
              aria-label="검색어 지우기"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          ) : null}
        </div>
        <Button
          type="button"
          size="sm"
          variant="outline"
          className={cn('shrink-0 gap-1 rounded-none', uiStyle.secondaryButton)}
          onClick={() => void loadAll(1)}
          disabled={busy}
          title="검색"
        >
          <Search className="h-3.5 w-3.5" />
          검색
        </Button>
        <div className="ml-auto flex items-center gap-2">
          <span className="text-xs text-muted-foreground whitespace-nowrap">상세 {total}건</span>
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
            onClick={() => void loadAll(page)}
            disabled={busy}
            title="새로고침"
          >
            <RefreshCw className={cn('h-3.5 w-3.5', busy && 'animate-spin')} />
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
                  {sumByDate.map((n, i) => (
                    <td key={dateList[i]} className={cn('text-center tabular-nums', pivotCellClass)}>
                      {n}
                    </td>
                  ))}
                </tr>
                {statsLoading ? (
                  <tr className={pivotRowClass}>
                    <td className={cn('text-muted-foreground', pivotCellClass)} colSpan={2 + dateList.length}>
                      집계 중…
                    </td>
                  </tr>
                ) : pivotRows.length === 0 ? (
                  <tr className={pivotRowClass}>
                    <td
                      className={cn('text-muted-foreground', pivotCellClass)}
                      colSpan={2 + Math.max(dateList.length, 1)}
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

      <div className="flex shrink-0 items-baseline gap-2">
        <h3 className="text-sm font-medium text-foreground">기능별 사용 현황</h3>
        <span className="text-[11px] text-muted-foreground">
          사용 기능 {usedFeatureCount}/{featureRows.length}개 · 줄을 누르면 사용자별 현황을 봅니다
        </span>
      </div>

      <div className="max-h-[22rem] shrink-0 overflow-auto border border-border">
        <table className={cn(uiStyle.table, 'min-w-[44rem] w-full table-fixed')}>
          <thead className={cn('sticky top-0 z-[1]', statsTable.tableHead)}>
            <tr>
              <th className={cn('w-14 text-left', statsTable.tableCell)}>순번</th>
              <th className={cn('text-left', statsTable.tableCell)}>기능</th>
              <th className={cn('w-28 text-right', statsTable.tableCell)}>사용 횟수</th>
              <th className={cn('w-28 text-right', statsTable.tableCell)}>사용자 수</th>
              <th className={cn('w-44 text-left', statsTable.tableCell)}>마지막 사용</th>
            </tr>
          </thead>
          <tbody>
            {statsLoading && featureRows.length === 0 ? (
              <tr className={tableRowClass}>
                <td className={cn('text-muted-foreground', statsTable.tableCell)} colSpan={5}>
                  불러오는 중…
                </td>
              </tr>
            ) : featureRows.length === 0 ? (
              <tr className={tableRowClass}>
                <td className={cn('text-muted-foreground', statsTable.tableCell)} colSpan={5}>
                  조회된 기능이 없습니다.
                </td>
              </tr>
            ) : (
              featureRows.map((r, idx) => {
                const selected = selectedEng === r.serEng;
                return (
                  <tr
                    key={r.serEng}
                    className={cn(
                      tableRowClass,
                      'cursor-pointer',
                      selected && 'bg-muted font-medium',
                      r.useCount === 0 && !selected && 'text-muted-foreground'
                    )}
                    onClick={() => onFeatureRowClick(r.serEng)}
                    aria-selected={selected}
                  >
                    <td className={cn('whitespace-nowrap', statsTable.tableCell)}>{idx + 1}</td>
                    <td
                      className={cn('truncate', statsTable.tableCell)}
                      title={`${r.serKor} (${r.serEng})`}
                    >
                      {r.serKor}
                      <span className="ml-1.5 font-mono text-[10px] text-muted-foreground">
                        {r.serEng}
                      </span>
                    </td>
                    <td className={cn('text-right tabular-nums', statsTable.tableCell)}>
                      {r.useCount}
                    </td>
                    <td className={cn('text-right tabular-nums', statsTable.tableCell)}>
                      {r.userCount}
                    </td>
                    <td className={cn('whitespace-nowrap', statsTable.tableCell)}>
                      {formatTime(r.lastUsed)}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {selectedEng ? (
        <section className="shrink-0 rounded-md border border-border bg-card p-3">
          <div className="mb-2 flex items-center justify-between gap-2">
            <h3 className="text-sm font-medium text-foreground">
              {selectedRow?.serKor ?? selectedEng} 사용자별 현황
            </h3>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className={cn('h-7 gap-1 rounded-none px-2 text-xs', uiStyle.secondaryButton)}
              onClick={closeUsers}
              title="사용자별 현황 닫기"
            >
              <X className="h-3.5 w-3.5" />
              닫기
            </Button>
          </div>
          {usersError ? <p className="mb-1 text-xs text-destructive">{usersError}</p> : null}
          <div className="max-h-72 overflow-auto border border-border">
            <table className={cn(uiStyle.table, 'min-w-[40rem] w-full table-fixed')}>
              <thead className={cn('sticky top-0 z-[1]', statsTable.tableHead)}>
                <tr>
                  <th className={cn('w-32 text-left', statsTable.tableCell)}>아이디</th>
                  <th className={cn('w-32 text-left', statsTable.tableCell)}>이름</th>
                  <th className={cn('text-left', statsTable.tableCell)}>부서</th>
                  <th className={cn('w-28 text-right', statsTable.tableCell)}>사용 횟수</th>
                  <th className={cn('w-44 text-left', statsTable.tableCell)}>마지막 사용</th>
                </tr>
              </thead>
              <tbody>
                {usersLoading ? (
                  <tr className={tableRowClass}>
                    <td className={cn('text-muted-foreground', statsTable.tableCell)} colSpan={5}>
                      불러오는 중…
                    </td>
                  </tr>
                ) : userRows.length === 0 ? (
                  <tr className={tableRowClass}>
                    <td className={cn('text-muted-foreground', statsTable.tableCell)} colSpan={5}>
                      이 기간에 이 기능을 쓴 사용자가 없습니다.
                    </td>
                  </tr>
                ) : (
                  userRows.map((u) => (
                    <tr key={u.usrId || 'unknown'} className={tableRowClass}>
                      <td
                        className={cn('truncate font-mono text-[11px]', statsTable.tableCell)}
                        title={u.usrId}
                      >
                        {u.usrId || '—'}
                      </td>
                      <td
                        className={cn('truncate', statsTable.tableCell)}
                        title={userDisplayName(u.usrId, u.usrName)}
                      >
                        {userDisplayName(u.usrId, u.usrName)}
                      </td>
                      <td className={cn('truncate', statsTable.tableCell)} title={u.ugName ?? undefined}>
                        {u.ugName?.trim() || '—'}
                      </td>
                      <td className={cn('text-right tabular-nums', statsTable.tableCell)}>
                        {u.useCount}
                      </td>
                      <td className={cn('whitespace-nowrap', statsTable.tableCell)}>
                        {formatTime(u.lastUsed)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}

      <h3 className="shrink-0 text-sm font-medium text-foreground">사용 상세 목록</h3>

      <div className="shrink-0 border border-border">
        <table className={cn(uiStyle.table, 'min-w-[56rem] w-full table-fixed')}>
          <thead className={cn('sticky top-0', statsTable.tableHead)}>
            <tr>
              <th className={cn('w-14 text-left', statsTable.tableCell)}>순번</th>
              <th className={cn('w-40 text-left', statsTable.tableCell)}>일시</th>
              <th className={cn('w-28 text-left', statsTable.tableCell)}>아이디</th>
              <th className={cn('w-28 text-left', statsTable.tableCell)}>이름</th>
              <th className={cn('w-36 text-left', statsTable.tableCell)}>부서</th>
              <th className={cn('text-left', statsTable.tableCell)}>기능</th>
              <th className={cn('w-32 text-left', statsTable.tableCell)}>시스템</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr className={tableRowClass}>
                <td className={cn('text-muted-foreground', statsTable.tableCell)} colSpan={7}>
                  불러오는 중…
                </td>
              </tr>
            ) : logRows.length === 0 ? (
              <tr className={tableRowClass}>
                <td className={cn('text-muted-foreground', statsTable.tableCell)} colSpan={7}>
                  조회된 사용 이력이 없습니다.
                </td>
              </tr>
            ) : (
              logRows.map((r, idx) => {
                const seq = (page - 1) * PAGE_SIZE + idx + 1;
                const dept = formatDept(r.ugName, r.utName);
                const name = userDisplayName(r.usrId, r.usrName);
                const sys = r.systemKey ? (systemLabel.get(r.systemKey) ?? r.systemKey) : '—';
                return (
                  <tr key={r.fuKey} className={tableRowClass}>
                    <td className={cn('whitespace-nowrap', statsTable.tableCell)}>{seq}</td>
                    <td className={cn('whitespace-nowrap', statsTable.tableCell)}>
                      {formatTime(r.usedAt)}
                    </td>
                    <td
                      className={cn('truncate font-mono text-[11px]', statsTable.tableCell)}
                      title={r.usrId ?? undefined}
                    >
                      {r.usrId ?? '—'}
                    </td>
                    <td className={cn('truncate', statsTable.tableCell)} title={name}>
                      {name}
                    </td>
                    <td className={cn('truncate', statsTable.tableCell)} title={dept}>
                      {dept}
                    </td>
                    <td
                      className={cn('truncate', statsTable.tableCell)}
                      title={`${r.serKor} (${r.serEng})`}
                    >
                      {r.serKor}
                    </td>
                    <td className={cn('truncate', statsTable.tableCell)} title={sys}>
                      {sys}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      <div className="shrink-0 flex items-center justify-center gap-2 text-xs">
        <Button
          type="button"
          size="sm"
          variant="outline"
          className={cn('rounded-none', uiStyle.secondaryButton)}
          disabled={busy || page <= 1}
          onClick={() => void loadList(page - 1)}
          title="이전 페이지"
        >
          이전
        </Button>
        <span className="text-muted-foreground">
          {page} / {totalPages}
        </span>
        <Button
          type="button"
          size="sm"
          variant="outline"
          className={cn('rounded-none', uiStyle.secondaryButton)}
          disabled={busy || page >= totalPages}
          onClick={() => void loadList(page + 1)}
          title="다음 페이지"
        >
          다음
        </Button>
      </div>
    </div>
  );
}
