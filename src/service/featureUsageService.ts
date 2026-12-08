import { and, desc, eq, gte, ilike, inArray, lte, or, sql, type SQL } from 'drizzle-orm';
import { db } from '@/database/db';
import { featureUsageLog } from '@/database/schema/feature_usage_log';
import { usr } from '@/database/schema/usr';
import { getSessionUsrId } from '@/lib/auth/guard';
import {
  createStatsBuckets,
  parseStatsDateType,
  type StatsDateType,
} from '@/lib/statsDateBuckets';
import { getServiceList } from '@/service/configService';

type Params = Record<string, unknown>;

export type FeatureUsageRow = {
  serEng: string;
  serKor: string;
  useCount: number;
  userCount: number;
  lastUsed: string | null;
};

export type FeatureUsagePivotRow = {
  serEng: string;
  serKor: string;
  total: number;
  /** 기간 전체 사용자 수 (기능별, 중복 제거) */
  userCount: number;
  counts: Record<string, number>;
};

export type FeatureUsageUserRow = {
  usrId: string;
  usrName: string | null;
  ugName: string | null;
  useCount: number;
  lastUsed: string | null;
};

async function requireLoggedIn(): Promise<string> {
  const id = await getSessionUsrId();
  if (!id) throw Object.assign(new Error('Unauthorized'), { status: 401 });
  return id;
}

/** yyyyMMdd 또는 yyyy-MM-dd → Date (시작/끝) */
function parseDayBound(raw: unknown, endOfDay: boolean): Date | null {
  if (raw == null) return null;
  const s = String(raw).trim().replace(/-/g, '');
  if (!/^\d{8}$/.test(s)) return null;
  const y = Number(s.slice(0, 4));
  const m = Number(s.slice(4, 6)) - 1;
  const d = Number(s.slice(6, 8));
  if (endOfDay) return new Date(y, m, d, 23, 59, 59, 999);
  return new Date(y, m, d, 0, 0, 0, 0);
}

/** ser_eng 는 영문·숫자·_ 만 허용 (임의 문자열 기록 방지) */
function normalizeSerEng(raw: unknown): string {
  const s = String(raw ?? '').trim();
  return /^[A-Za-z0-9_]{1,100}$/.test(s) ? s : '';
}

function normalizeSystemKey(raw: unknown): string {
  return String(raw ?? '').trim().slice(0, 100);
}

/** 테이블 미생성(42P01) 여부 — drizzle 이 원본 오류를 cause 에 감싼다 */
function isUndefinedTableError(e: unknown): boolean {
  const err = e as { code?: string; cause?: { code?: string } } | null;
  return err?.code === '42P01' || err?.cause?.code === '42P01';
}

/** 사용 기록 대상 기능 목록 (serviceList.config, 삭제 표시 제외) */
function listConfigFeatures(): { serEng: string; serKor: string }[] {
  const { ser } = getServiceList();
  const out: { serEng: string; serKor: string }[] = [];
  const seen = new Set<string>();
  for (const s of ser) {
    const serEng = String(s.ser_eng ?? '').trim();
    if (!serEng || s.ser_is_del === true || seen.has(serEng)) continue;
    seen.add(serEng);
    out.push({ serEng, serKor: String(s.ser_kor ?? '').trim() || serEng });
  }
  return out;
}

/** 서울 시각 기준 구간 라벨 (월: yy-MM / 주: 월요일 MM-DD / 일: MM-DD) */
function bucketExpr(dateType: StatsDateType) {
  const seoul = sql`(${featureUsageLog.fuDate} AT TIME ZONE 'UTC' AT TIME ZONE 'Asia/Seoul')`;
  if (dateType === 'month') return sql`to_char(date_trunc('month', ${seoul}), 'YY-MM')`;
  if (dateType === 'week') return sql`to_char(date_trunc('week', ${seoul}), 'MM-DD')`;
  return sql`to_char(date_trunc('day', ${seoul}), 'MM-DD')`;
}

const SEOUL_LAST_USED = sql<string>`to_char(max(${featureUsageLog.fuDate}) AT TIME ZONE 'UTC' AT TIME ZONE 'Asia/Seoul', 'YYYY-MM-DD HH24:MI:SS')`;

/**
 * 지도 좌측 메뉴에서 기능을 열 때 호출 (닫기는 호출하지 않음).
 * 로그인 사용자만 기록하고, 실패해도 화면 동작을 막지 않도록 예외를 던지지 않는다.
 */
export async function recordFeatureUse(p: Params = {}): Promise<{ ok: boolean }> {
  const serEng = normalizeSerEng(p.serEng);
  if (!serEng) return { ok: false };
  const usrId = await getSessionUsrId();
  if (!usrId) return { ok: false };
  const systemKey = normalizeSystemKey(p.systemKey);
  try {
    await db.insert(featureUsageLog).values({
      fuSerEng: serEng,
      fuUser: usrId,
      fuSystem: systemKey || null,
      fuDate: new Date().toISOString(),
    });
    return { ok: true };
  } catch (e) {
    if (!isUndefinedTableError(e)) {
      console.warn('[recordFeatureUse]', e instanceof Error ? e.message : e);
    }
    return { ok: false };
  }
}

/**
 * 기능별 사용 현황.
 * - rows: 기능 목록(serviceList.config) 전체 + 기간 내 집계 (미사용 기능 0회)
 * - chartData·pivotRows·dateList: 월/주/일 구간별 합계와 기능×구간 집계표
 * 기록 테이블이 아직 없으면 tableMissing=true 와 0회 목록을 반환.
 */
export async function listFeatureUsageStats(p: Params = {}): Promise<{
  dateType: StatsDateType;
  dateList: string[];
  chartData: { label: string; count: number }[];
  pivotRows: FeatureUsagePivotRow[];
  rows: FeatureUsageRow[];
  totalCount: number;
  /** 기간 전체 사용자 수 (기능 간 중복 제거) */
  userCount: number;
  truncated: boolean;
  tableMissing: boolean;
}> {
  await requireLoggedIn();
  const features = listConfigFeatures();
  const dateType = parseStatsDateType(p.dateType);
  const start = parseDayBound(p.startDate, false);
  const end = parseDayBound(p.endDate, true);
  const systemKey = normalizeSystemKey(p.systemKey);

  const zeroRows = (): FeatureUsageRow[] =>
    features.map((f) => ({ ...f, useCount: 0, userCount: 0, lastUsed: null }));
  const empty = (tableMissing: boolean) => ({
    dateType,
    dateList: [] as string[],
    chartData: [] as { label: string; count: number }[],
    pivotRows: [] as FeatureUsagePivotRow[],
    rows: zeroRows(),
    totalCount: 0,
    userCount: 0,
    truncated: false,
    tableMissing,
  });

  if (!start || !end) return empty(false);

  const { labels: dateList, truncated } = createStatsBuckets(p.startDate, p.endDate, dateType);

  const conds: SQL[] = [
    gte(featureUsageLog.fuDate, start.toISOString()),
    lte(featureUsageLog.fuDate, end.toISOString()),
  ];
  if (systemKey) conds.push(eq(featureUsageLog.fuSystem, systemKey));
  const where = and(...conds);
  const bucket = bucketExpr(dateType);

  let agg: { serEng: string; useCount: number; userCount: number; lastUsed: string | null }[];
  let pivotAgg: { serEng: string; label: string; count: number }[];
  let userCount = 0;
  try {
    const [userTotal] = await db
      .select({
        userCount: sql<number>`count(distinct ${featureUsageLog.fuUser})::int`,
      })
      .from(featureUsageLog)
      .where(where);
    userCount = Number(userTotal?.userCount ?? 0);
    agg = await db
      .select({
        serEng: featureUsageLog.fuSerEng,
        useCount: sql<number>`count(*)::int`,
        userCount: sql<number>`count(distinct ${featureUsageLog.fuUser})::int`,
        lastUsed: SEOUL_LAST_USED,
      })
      .from(featureUsageLog)
      .where(where)
      .groupBy(featureUsageLog.fuSerEng);
    pivotAgg = await db
      .select({
        serEng: featureUsageLog.fuSerEng,
        label: sql<string>`${bucket}`,
        count: sql<number>`count(*)::int`,
      })
      .from(featureUsageLog)
      .where(where)
      .groupBy(featureUsageLog.fuSerEng, sql`${bucket}`);
  } catch (e) {
    if (isUndefinedTableError(e)) return { ...empty(true), dateList };
    throw e;
  }

  const korByEng = new Map(features.map((f) => [f.serEng, f.serKor]));
  const korOf = (serEng: string) => korByEng.get(serEng) ?? serEng;

  // 기능 표: 설정 기능 전체 + 설정에서 빠졌지만 기록이 남은 기능
  const byEng = new Map(agg.map((r) => [r.serEng, r]));
  const rows: FeatureUsageRow[] = features.map((f) => {
    const a = byEng.get(f.serEng);
    return {
      ...f,
      useCount: Number(a?.useCount ?? 0),
      userCount: Number(a?.userCount ?? 0),
      lastUsed: a?.lastUsed ?? null,
    };
  });
  for (const a of agg) {
    if (korByEng.has(a.serEng)) continue;
    rows.push({
      serEng: a.serEng,
      serKor: a.serEng,
      useCount: Number(a.useCount ?? 0),
      userCount: Number(a.userCount ?? 0),
      lastUsed: a.lastUsed ?? null,
    });
  }
  rows.sort((a, b) => b.useCount - a.useCount || a.serKor.localeCompare(b.serKor, 'ko'));

  // 집계표·그래프: 구간 라벨에 든 건만 (구간이 너무 많아 잘린 뒷부분은 제외)
  const labelSet = new Set(dateList);
  const pivotMap = new Map<string, FeatureUsagePivotRow>();
  const chartMap = new Map<string, number>(dateList.map((l) => [l, 0]));
  for (const r of pivotAgg) {
    const label = String(r.label ?? '').trim();
    if (!label || !labelSet.has(label)) continue;
    const n = Number(r.count ?? 0);
    let row = pivotMap.get(r.serEng);
    if (!row) {
      row = {
        serEng: r.serEng,
        serKor: korOf(r.serEng),
        total: 0,
        userCount: Number(byEng.get(r.serEng)?.userCount ?? 0),
        counts: Object.fromEntries(dateList.map((l) => [l, 0])),
      };
      pivotMap.set(r.serEng, row);
    }
    row.counts[label] = n;
    row.total += n;
    chartMap.set(label, (chartMap.get(label) ?? 0) + n);
  }
  const pivotRows = [...pivotMap.values()].sort(
    (a, b) => b.total - a.total || a.serKor.localeCompare(b.serKor, 'ko')
  );

  return {
    dateType,
    dateList,
    chartData: dateList.map((label) => ({ label, count: chartMap.get(label) ?? 0 })),
    pivotRows,
    rows,
    totalCount: rows.reduce((sum, r) => sum + r.useCount, 0),
    userCount,
    truncated,
    tableMissing: false,
  };
}

/** 사용 상세 목록 (최신순, 페이지 단위) */
export async function listFeatureUsageLog(p: Params = {}) {
  await requireLoggedIn();
  const page = Math.max(1, Number(p.page) || 1);
  const pageSize = Math.min(100, Math.max(1, Number(p.pageSize) || 20));
  const keyword = p.keyword != null ? String(p.keyword).trim() : '';
  const start = parseDayBound(p.startDate, false);
  const end = parseDayBound(p.endDate, true);
  const systemKey = normalizeSystemKey(p.systemKey);

  const conds: SQL[] = [];
  if (start) conds.push(gte(featureUsageLog.fuDate, start.toISOString()));
  if (end) conds.push(lte(featureUsageLog.fuDate, end.toISOString()));
  if (systemKey) conds.push(eq(featureUsageLog.fuSystem, systemKey));

  const features = listConfigFeatures();
  const korByEng = new Map(features.map((f) => [f.serEng, f.serKor]));

  if (keyword) {
    const q = `%${keyword}%`;
    const kw = keyword.toLowerCase();
    // 기능 한글명으로도 찾을 수 있게, 이름이 맞는 기능 키를 모아 함께 비교
    const matchedEng = features
      .filter((f) => f.serKor.toLowerCase().includes(kw))
      .map((f) => f.serEng);
    conds.push(
      or(
        ilike(featureUsageLog.fuUser, q),
        ilike(featureUsageLog.fuSerEng, q),
        ilike(featureUsageLog.fuSystem, q),
        ilike(usr.usrName, q),
        ilike(usr.ugName, q),
        ilike(usr.utName, q),
        matchedEng.length ? inArray(featureUsageLog.fuSerEng, matchedEng) : undefined
      )!
    );
  }

  const where = conds.length ? and(...conds) : undefined;
  const emptyResult = (tableMissing: boolean) => ({
    rows: [] as {
      fuKey: number;
      usedAt: string | null;
      usrId: string | null;
      usrName: string | null;
      ugName: string | null;
      utName: string | null;
      serEng: string;
      serKor: string;
      systemKey: string | null;
    }[],
    total: 0,
    page,
    pageSize,
    totalPages: 1,
    tableMissing,
  });

  try {
    const [countRow] = await db
      .select({ c: sql<number>`count(*)::int` })
      .from(featureUsageLog)
      .leftJoin(usr, eq(featureUsageLog.fuUser, usr.usrId))
      .where(where);

    const total = Number(countRow?.c ?? 0);
    const offset = (page - 1) * pageSize;

    const rows = await db
      .select({
        fuKey: featureUsageLog.fuKey,
        usedAt: sql<string>`to_char(${featureUsageLog.fuDate} AT TIME ZONE 'UTC' AT TIME ZONE 'Asia/Seoul', 'YYYY-MM-DD HH24:MI:SS')`,
        usrId: featureUsageLog.fuUser,
        usrName: usr.usrName,
        ugName: usr.ugName,
        utName: usr.utName,
        serEng: featureUsageLog.fuSerEng,
        systemKey: featureUsageLog.fuSystem,
      })
      .from(featureUsageLog)
      .leftJoin(usr, eq(featureUsageLog.fuUser, usr.usrId))
      .where(where)
      .orderBy(desc(featureUsageLog.fuKey))
      .limit(pageSize)
      .offset(offset);

    return {
      rows: rows.map((r) => ({ ...r, serKor: korByEng.get(r.serEng) ?? r.serEng })),
      total,
      page,
      pageSize,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
      tableMissing: false,
    };
  } catch (e) {
    if (isUndefinedTableError(e)) return emptyResult(true);
    throw e;
  }
}

/** 선택 기능을 쓴 사용자별 횟수·마지막 사용일시 */
export async function listFeatureUsageUsers(p: Params = {}): Promise<{
  rows: FeatureUsageUserRow[];
}> {
  await requireLoggedIn();
  const serEng = normalizeSerEng(p.serEng);
  const start = parseDayBound(p.startDate, false);
  const end = parseDayBound(p.endDate, true);
  if (!serEng || !start || !end) return { rows: [] };
  const systemKey = normalizeSystemKey(p.systemKey);

  const conds: SQL[] = [
    eq(featureUsageLog.fuSerEng, serEng),
    gte(featureUsageLog.fuDate, start.toISOString()),
    lte(featureUsageLog.fuDate, end.toISOString()),
  ];
  if (systemKey) conds.push(eq(featureUsageLog.fuSystem, systemKey));

  try {
    const rows = await db
      .select({
        usrId: featureUsageLog.fuUser,
        usrName: usr.usrName,
        ugName: usr.ugName,
        useCount: sql<number>`count(*)::int`,
        lastUsed: SEOUL_LAST_USED,
      })
      .from(featureUsageLog)
      .leftJoin(usr, eq(featureUsageLog.fuUser, usr.usrId))
      .where(and(...conds))
      .groupBy(featureUsageLog.fuUser, usr.usrName, usr.ugName)
      .orderBy(desc(sql`count(*)`), featureUsageLog.fuUser);

    return {
      rows: rows.map((r) => ({
        usrId: String(r.usrId ?? ''),
        usrName: r.usrName ?? null,
        ugName: r.ugName ?? null,
        useCount: Number(r.useCount ?? 0),
        lastUsed: r.lastUsed ?? null,
      })),
    };
  } catch (e) {
    if (isUndefinedTableError(e)) return { rows: [] };
    throw e;
  }
}
