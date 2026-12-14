/**
 * 공공 보안등 적재 — DSSP-IF-00083 전국 순회 후 시군구코드+주소(시군구명) 일치 행만 layer.safemap.
 *
 * 일일 한도(~1000) 때문에 하루분(기본 950페이지)만 받고 체크포인트에 저장.
 * 일치 행은 stage 없이 safemap 에 바로 upsert (user_insert='Y' 유지).
 * resultCode=22 는 재시도 없이 그날 중단.
 */
import type { PoolClient } from 'pg';
import { pool } from '@/database/db';
import { sleep, withAdvisoryLock } from '@/integrations/core';
import {
  SECURITY_LIGHT_SYNC_API_URL,
  SECURITY_LIGHT_SYNC_DAILY_PAGE_BUDGET,
  SECURITY_LIGHT_SYNC_PAGE_DELAY_MS,
  SECURITY_LIGHT_SYNC_PAGE_SIZE,
  SECURITY_LIGHT_SYNC_REQUEST_TIMEOUT_MS,
  SECURITY_LIGHT_SYNC_RETRY_BASE_MS,
  SECURITY_LIGHT_SYNC_RETRY_MAX,
  SECURITY_LIGHT_SYNC_RETRY_MAX_MS,
  SECURITY_LIGHT_SYNC_SOURCE,
  SECURITY_LIGHT_SYNC_STATE_TABLE,
  SECURITY_LIGHT_SYNC_TABLE,
  describeSecurityLightSyncMissing,
  resolveSecurityLightSyncSettings,
} from '@/integrations/securityLightSync.config';

const LOG = '[security-light-sync]';
const INSERT_BATCH = 500;
/** 지난 회차에서 경산이 처음 나온 페이지보다 앞에서 다시 찾기 */
const MATCH_LEAD_PAGES = 2;
/** 아직 첫 매칭 페이지를 저장하지 않은 경우의 확인된 시작 위치 */
const KNOWN_FIRST_MATCH_PAGE = 907;
const FATAL_RESULT_CODES = new Set(['30', '31']);
const QUOTA_RESULT_CODES = new Set(['22']);

type ApiItem = Record<string, unknown>;
type ApiPage = { items: ApiItem[]; totalCount: number | null };

export type SecurityLightSyncOptions = {
  dryRun?: boolean;
  pageBudget?: number;
  startPage?: number;
  reset?: boolean;
};

export type SecurityLightSyncResult = {
  dryRun: boolean;
  startPage: number;
  endPage: number;
  nextPage: number;
  pagesFetched: number;
  totalCount: number | null;
  scanned: number;
  matchedThisRun: number;
  matchedTotal: number;
  /** @deprecated upserted 와 동일 — 호환용 */
  insertedStage: number;
  upserted: number;
  completed: boolean;
  stoppedReason: 'budget' | 'quota' | 'complete' | 'dry-run' | 'empty-page' | null;
};

type SyncRow = {
  fclt_cd: string | null;
  fclt_type: string | null;
  addr: string | null;
  road_nm_addr: string | null;
  stdg_ctpv_cd: string | null;
  stdg_sgg_cd: string | null;
  stdg_emd_cd: string | null;
  xmap_crts: string | null;
  ymap_crts: string | null;
  sn: string | null;
  fclt_gvmnfc_nm: string | null;
  wkt: string | null;
};

type SyncState = {
  status: 'idle' | 'in_progress' | 'complete';
  nextPage: number;
  totalCount: number | null;
  scanned: number;
  matched: number;
  cycleYmd: string | null;
  firstMatchPage: number | null;
  lastMatchPage: number | null;
};

function startPageFromFirstMatch(firstMatchPage: number | null): number {
  if (firstMatchPage == null || !Number.isInteger(firstMatchPage) || firstMatchPage < 1) return 1;
  return Math.max(1, firstMatchPage - MATCH_LEAD_PAGES);
}

type ColInfo = { hasDefault: boolean };

const TEXT_COLUMNS = [
  'fclt_cd',
  'fclt_type',
  'addr',
  'road_nm_addr',
  'stdg_ctpv_cd',
  'stdg_sgg_cd',
  'stdg_emd_cd',
  'xmap_crts',
  'ymap_crts',
  'sn',
  'fclt_gvmnfc_nm',
] as const;

function txt(v: unknown): string | null {
  if (v == null) return null;
  const s = String(v).trim();
  return s ? s : null;
}

function pickKey(item: ApiItem, key: string): unknown {
  if (key in item) return item[key];
  const lower = key.toLowerCase();
  for (const k of Object.keys(item)) {
    if (k.toLowerCase() === lower) return item[k];
  }
  return undefined;
}

function toSyncRow(item: ApiItem): SyncRow {
  const x = txt(pickKey(item, 'XMAP_CRTS'));
  const y = txt(pickKey(item, 'YMAP_CRTS'));
  const xn = x == null ? NaN : Number(x);
  const yn = y == null ? NaN : Number(y);
  return {
    fclt_cd: txt(pickKey(item, 'FCLT_CD')),
    fclt_type: txt(pickKey(item, 'FCLT_TYPE')),
    addr: txt(pickKey(item, 'ADDR')),
    road_nm_addr: txt(pickKey(item, 'ROAD_NM_ADDR')),
    stdg_ctpv_cd: txt(pickKey(item, 'STDG_CTPV_CD')),
    stdg_sgg_cd: txt(pickKey(item, 'STDG_SGG_CD')),
    stdg_emd_cd: txt(pickKey(item, 'STDG_EMD_CD')),
    xmap_crts: x,
    ymap_crts: y,
    sn: txt(pickKey(item, 'SN')),
    fclt_gvmnfc_nm: txt(pickKey(item, 'FCLT_GVMNFC_NM')),
    wkt: Number.isFinite(xn) && Number.isFinite(yn) ? `POINT(${xn} ${yn})` : null,
  };
}

function matchesRegion(row: SyncRow, sggCode: string, sggName: string): boolean {
  if ((row.stdg_sgg_cd ?? '') !== sggCode) return false;
  return (row.addr ?? '').includes(sggName) || (row.road_nm_addr ?? '').includes(sggName);
}

function parseTotalCount(json: Record<string, unknown>): number | null {
  const header = (json.header ?? {}) as Record<string, unknown>;
  const raw = json.totalCount ?? header.totalCount;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

function retryDelayMs(attempt: number): number {
  return Math.min(
    SECURITY_LIGHT_SYNC_RETRY_MAX_MS,
    SECURITY_LIGHT_SYNC_RETRY_BASE_MS * (attempt + 1)
  );
}

function todayYmdKst(): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Seoul',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const y = parts.find((p) => p.type === 'year')?.value ?? '0000';
  const m = parts.find((p) => p.type === 'month')?.value ?? '01';
  const d = parts.find((p) => p.type === 'day')?.value ?? '01';
  return `${y}-${m}-${d}`;
}

class QuotaExceededError extends Error {
  constructor(msg: string) {
    super(msg);
    this.name = 'QuotaExceededError';
  }
}

async function fetchPage(apiKey: string, page: number): Promise<ApiPage> {
  const url = new URL(SECURITY_LIGHT_SYNC_API_URL);
  url.searchParams.set('serviceKey', apiKey);
  url.searchParams.set('pageNo', String(page));
  url.searchParams.set('numOfRows', String(SECURITY_LIGHT_SYNC_PAGE_SIZE));
  url.searchParams.set('returnType', 'JSON');

  let lastMsg = '';
  for (let attempt = 0; attempt < SECURITY_LIGHT_SYNC_RETRY_MAX; attempt += 1) {
    try {
      const res = await fetch(url, {
        method: 'GET',
        signal: AbortSignal.timeout(SECURITY_LIGHT_SYNC_REQUEST_TIMEOUT_MS),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = (await res.json()) as Record<string, unknown>;
      const header = (json.header ?? {}) as Record<string, unknown>;
      const code = String(header.resultCode ?? '').trim();
      if (code === '00') {
        const body = json.body;
        return {
          items: Array.isArray(body) ? (body as ApiItem[]) : [],
          totalCount: parseTotalCount(json),
        };
      }
      const msg = `resultCode=${code} ${String(header.resultMsg ?? '')}`.trim();
      if (QUOTA_RESULT_CODES.has(code)) throw new QuotaExceededError(msg);
      if (FATAL_RESULT_CODES.has(code)) {
        throw Object.assign(new Error(`서비스키 오류 (${msg})`), { fatal: true });
      }
      lastMsg = msg;
    } catch (e) {
      if (e instanceof QuotaExceededError) throw e;
      if ((e as { fatal?: boolean }).fatal) throw e;
      lastMsg = e instanceof Error ? e.message : String(e);
    }
    const wait = retryDelayMs(attempt);
    console.warn(
      `${LOG} page ${page} 실패(${lastMsg}) — ${Math.round(wait / 1000)}초 후 재시도 ${attempt + 1}/${SECURITY_LIGHT_SYNC_RETRY_MAX}`
    );
    await sleep(wait);
  }
  throw new Error(`page ${page} 호출 실패: ${lastMsg}`);
}

async function ensureMetaTables(client: PoolClient): Promise<void> {
  await client.query(`
    CREATE TABLE IF NOT EXISTS layer.${SECURITY_LIGHT_SYNC_STATE_TABLE} (
      id int PRIMARY KEY DEFAULT 1 CHECK (id = 1),
      status text NOT NULL DEFAULT 'idle',
      next_page int NOT NULL DEFAULT 1,
      total_count bigint,
      scanned bigint NOT NULL DEFAULT 0,
      matched bigint NOT NULL DEFAULT 0,
      cycle_ymd text,
      updated_at timestamptz NOT NULL DEFAULT now()
    )
  `);
  await client.query(
    `ALTER TABLE layer.${SECURITY_LIGHT_SYNC_STATE_TABLE} ADD COLUMN IF NOT EXISTS first_match_page int`
  );
  await client.query(
    `ALTER TABLE layer.${SECURITY_LIGHT_SYNC_STATE_TABLE} ADD COLUMN IF NOT EXISTS last_match_page int`
  );
  await client.query(
    `INSERT INTO layer.${SECURITY_LIGHT_SYNC_STATE_TABLE} (id) VALUES (1) ON CONFLICT (id) DO NOTHING`
  );
  await client.query(
    `UPDATE layer.${SECURITY_LIGHT_SYNC_STATE_TABLE}
        SET first_match_page = $1, last_match_page = COALESCE(last_match_page, 944)
      WHERE id = 1 AND first_match_page IS NULL`,
    [KNOWN_FIRST_MATCH_PAGE]
  );
}

async function loadTableColumns(client: PoolClient, table: string): Promise<Map<string, ColInfo>> {
  const res = await client.query<{ column_name: string; column_default: string | null }>(
    `SELECT column_name, column_default
       FROM information_schema.columns
      WHERE table_schema = 'layer' AND table_name = $1`,
    [table]
  );
  const out = new Map<string, ColInfo>();
  for (const r of res.rows) {
    out.set(r.column_name.toLowerCase(), { hasDefault: r.column_default != null });
  }
  return out;
}

async function readState(client: PoolClient): Promise<SyncState> {
  const res = await client.query<{
    status: string;
    next_page: number;
    total_count: string | null;
    scanned: string;
    matched: string;
    cycle_ymd: string | null;
    first_match_page: number | null;
    last_match_page: number | null;
  }>(`SELECT status, next_page, total_count, scanned, matched, cycle_ymd, first_match_page, last_match_page
      FROM layer.${SECURITY_LIGHT_SYNC_STATE_TABLE} WHERE id = 1`);
  const row = res.rows[0];
  const firstMatch = Number(row?.first_match_page);
  const lastMatch = Number(row?.last_match_page);
  return {
    status: (row?.status as SyncState['status']) ?? 'idle',
    nextPage: Number(row?.next_page ?? 1) || 1,
    totalCount: row?.total_count != null ? Number(row.total_count) : null,
    scanned: Number(row?.scanned ?? 0) || 0,
    matched: Number(row?.matched ?? 0) || 0,
    cycleYmd: row?.cycle_ymd ?? null,
    firstMatchPage: Number.isInteger(firstMatch) && firstMatch >= 1 ? firstMatch : null,
    lastMatchPage: Number.isInteger(lastMatch) && lastMatch >= 1 ? lastMatch : null,
  };
}

async function writeState(
  client: PoolClient,
  state: {
    status: SyncState['status'];
    nextPage: number;
    totalCount: number | null;
    scanned: number;
    matched: number;
    cycleYmd: string | null;
    firstMatchPage: number | null;
    lastMatchPage: number | null;
  }
): Promise<void> {
  await client.query(
    `UPDATE layer.${SECURITY_LIGHT_SYNC_STATE_TABLE}
        SET status = $1, next_page = $2, total_count = $3, scanned = $4, matched = $5,
            cycle_ymd = $6, first_match_page = $7, last_match_page = $8, updated_at = now()
      WHERE id = 1`,
    [
      state.status,
      state.nextPage,
      state.totalCount,
      state.scanned,
      state.matched,
      state.cycleYmd,
      state.firstMatchPage,
      state.lastMatchPage,
    ]
  );
}

/**
 * 일련번호(sn) 기준 upsert. fclt_cd 는 시설 종류 코드라 구분에 쓰지 않음.
 * 같은 sn 의 수동등록(Y) 행은 유지하고 연계 행만 교체.
 */
async function upsertFinalRows(
  client: PoolClient,
  rows: SyncRow[],
  cols: Map<string, ColInfo>
): Promise<number> {
  if (rows.length === 0) return 0;
  if (!cols.has('geom')) throw new Error(`layer.${SECURITY_LIGHT_SYNC_TABLE} 에 geom 컬럼이 없습니다.`);

  const textCols = TEXT_COLUMNS.filter((c) => cols.has(c));
  const hasSource = cols.has('source');
  const fillCreateTime = cols.has('create_time') && !cols.get('create_time')!.hasDefault;
  const hasUserInsert = cols.has('user_insert');

  const sns = [...new Set(rows.map((r) => r.sn).filter((c): c is string => Boolean(c)))];
  if (sns.length) {
    if (hasUserInsert) {
      await client.query(
        `DELETE FROM layer."${SECURITY_LIGHT_SYNC_TABLE}"
          WHERE sn = ANY($1::text[])
            AND (user_insert IS NULL OR user_insert <> 'Y')`,
        [sns]
      );
    } else if (cols.has('sn')) {
      await client.query(
        `DELETE FROM layer."${SECURITY_LIGHT_SYNC_TABLE}" WHERE sn = ANY($1::text[])`,
        [sns]
      );
    }
  }

  let toInsert = rows;
  if (hasUserInsert && sns.length) {
    const keep = await client.query<{ sn: string }>(
      `SELECT sn FROM layer."${SECURITY_LIGHT_SYNC_TABLE}"
        WHERE sn = ANY($1::text[]) AND user_insert = 'Y'`,
      [sns]
    );
    const protectedSns = new Set(keep.rows.map((r) => r.sn));
    if (protectedSns.size) {
      toInsert = rows.filter((r) => !r.sn || !protectedSns.has(r.sn));
    }
  }
  if (toInsert.length === 0) return 0;

  let inserted = 0;
  for (let i = 0; i < toInsert.length; i += INSERT_BATCH) {
    const chunk = toInsert.slice(i, i + INSERT_BATCH);
    const params: unknown[] = [];
    const tuples: string[] = [];
    for (const row of chunk) {
      const ph: string[] = [];
      for (const c of textCols) {
        params.push(row[c]);
        ph.push(`$${params.length}`);
      }
      params.push(row.wkt);
      const w = `$${params.length}::text`;
      ph.push(
        `CASE WHEN ${w} IS NULL THEN NULL ELSE ST_Transform(ST_GeomFromText(${w}, 3857), 5181) END`
      );
      if (hasSource) {
        params.push(SECURITY_LIGHT_SYNC_SOURCE);
        ph.push(`$${params.length}`);
      }
      if (fillCreateTime) {
        ph.push(`now()`);
      }
      tuples.push(`(${ph.join(', ')})`);
    }
    const insertCols = [
      ...textCols,
      'geom',
      ...(hasSource ? (['source'] as const) : []),
      ...(fillCreateTime ? (['create_time'] as const) : []),
    ];
    await client.query(
      `INSERT INTO layer."${SECURITY_LIGHT_SYNC_TABLE}" (${insertCols.map((c) => `"${c}"`).join(', ')})
       VALUES ${tuples.join(', ')}`,
      params
    );
    inserted += chunk.length;
  }

  if (cols.has('seculight_key') && !cols.get('seculight_key')!.hasDefault && cols.has('id')) {
    await client.query(
      `UPDATE layer."${SECURITY_LIGHT_SYNC_TABLE}" SET seculight_key = id WHERE seculight_key IS NULL`
    );
  }
  return inserted;
}

export async function getSecurityLightSyncCheckpoint(): Promise<SyncState> {
  const client = await pool.connect();
  try {
    await ensureMetaTables(client);
    return readState(client);
  } finally {
    client.release();
  }
}

export async function setSecurityLightSyncCheckpoint(nextPage: number): Promise<SyncState> {
  if (!Number.isInteger(nextPage) || nextPage < 1) {
    throw new Error('nextPage 는 1 이상의 정수여야 합니다.');
  }
  const client = await pool.connect();
  try {
    await ensureMetaTables(client);
    const cur = await readState(client);
    await writeState(client, {
      status: 'in_progress',
      nextPage,
      totalCount: cur.totalCount,
      scanned: cur.scanned,
      matched: cur.matched,
      cycleYmd: cur.cycleYmd ?? todayYmdKst(),
      firstMatchPage: cur.firstMatchPage,
      lastMatchPage: cur.lastMatchPage,
    });
    return readState(client);
  } finally {
    client.release();
  }
}

export async function runSecurityLightSync(
  options: SecurityLightSyncOptions = {}
): Promise<SecurityLightSyncResult> {
  const dryRun = options.dryRun === true;
  const pageBudget = Math.max(
    1,
    Math.min(
      SECURITY_LIGHT_SYNC_DAILY_PAGE_BUDGET,
      Number(options.pageBudget ?? SECURITY_LIGHT_SYNC_DAILY_PAGE_BUDGET) ||
        SECURITY_LIGHT_SYNC_DAILY_PAGE_BUDGET
    )
  );

  const settings = resolveSecurityLightSyncSettings();
  if (!settings.enabled) {
    throw new Error('SECURITY_LIGHT_SYNC 가 꺼져 있습니다. (프로젝트 runtime.env)');
  }
  const missing = describeSecurityLightSyncMissing(settings);
  if (missing) throw new Error(`설정 부족: ${missing}`);

  return withAdvisoryLock('securityLightSync', async () => {
    const client = await pool.connect();
    try {
      await ensureMetaTables(client);
      const targetCols = await loadTableColumns(client, SECURITY_LIGHT_SYNC_TABLE);
      if (targetCols.size === 0) {
        throw new Error(`layer.${SECURITY_LIGHT_SYNC_TABLE} 테이블이 없습니다.`);
      }

      if (options.reset) {
        const prev = await readState(client);
        const resumePage = options.startPage ?? startPageFromFirstMatch(prev.firstMatchPage);
        await writeState(client, {
          status: 'in_progress',
          nextPage: resumePage,
          totalCount: null,
          scanned: 0,
          matched: 0,
          cycleYmd: todayYmdKst(),
          firstMatchPage: prev.firstMatchPage,
          lastMatchPage: prev.lastMatchPage,
        });
        console.info(`${LOG} reset cycle start=${resumePage} (keep ${SECURITY_LIGHT_SYNC_TABLE})`);
      }

      let state = await readState(client);
      let startPage = Math.max(1, Number(options.startPage ?? state.nextPage) || 1);
      if (options.startPage != null && options.startPage !== state.nextPage) {
        await writeState(client, {
          ...state,
          status: 'in_progress',
          nextPage: startPage,
          cycleYmd: state.cycleYmd ?? todayYmdKst(),
        });
        state = await readState(client);
      }

      const countSecurityMatches = (items: ApiItem[]) => {
        let n = 0;
        for (const item of items) {
          if (matchesRegion(toSyncRow(item), settings.sggCode, settings.sggName)) n += 1;
        }
        return n;
      };

      if (options.reset && options.startPage == null && startPage > 1) {
        const startData = await fetchPage(settings.apiKey, startPage);
        if (countSecurityMatches(startData.items) > 0) {
          let first = startPage;
          while (first > 1) {
            await sleep(SECURITY_LIGHT_SYNC_PAGE_DELAY_MS);
            const prev = first - 1;
            const prevData = await fetchPage(settings.apiKey, prev);
            if (countSecurityMatches(prevData.items) === 0) break;
            first = prev;
          }
          startPage = Math.max(1, first - MATCH_LEAD_PAGES);
          console.info(`${LOG} start moved earlier to ${startPage}`);
        }
      }

      console.info(
        `${LOG} start page=${startPage} budget=${pageBudget} sgg=${settings.sggCode}` +
          `${dryRun ? ' (dry-run)' : ''} matchedSoFar=${state.matched}`
      );

      let pagesFetched = 0;
      let scannedThisRun = 0;
      let matchedThisRun = 0;
      let upserted = 0;
      let totalCount = state.totalCount;
      let nextPage = startPage;
      let stoppedReason: SecurityLightSyncResult['stoppedReason'] = 'budget';
      let completed = false;
      let firstMatchPage = state.firstMatchPage;
      let lastMatchPage = state.lastMatchPage;

      try {
        for (let i = 0; i < pageBudget; i += 1) {
          const page = startPage + i;
          const data = await fetchPage(settings.apiKey, page);
          pagesFetched += 1;
          nextPage = page + 1;
          if (page === startPage || totalCount == null) totalCount = data.totalCount ?? totalCount;
          scannedThisRun += data.items.length;

          const pageMatched: SyncRow[] = [];
          for (const item of data.items) {
            const row = toSyncRow(item);
            if (matchesRegion(row, settings.sggCode, settings.sggName)) pageMatched.push(row);
          }
          if (pageMatched.length) {
            firstMatchPage = firstMatchPage == null ? page : Math.min(firstMatchPage, page);
            lastMatchPage = lastMatchPage == null ? page : Math.max(lastMatchPage, page);
          }
          matchedThisRun += pageMatched.length;
          if (!dryRun && pageMatched.length) {
            upserted += await upsertFinalRows(client, pageMatched, targetCols);
          }

          const maxPage =
            totalCount != null ? Math.ceil(totalCount / SECURITY_LIGHT_SYNC_PAGE_SIZE) : null;
          if (pagesFetched === 1 || pagesFetched % 50 === 0) {
            console.info(
              `${LOG} page ${page}/${maxPage ?? '?'} scanned+=${scannedThisRun} matched+=${matchedThisRun} upserted+=${upserted}`
            );
          }

          if (maxPage != null && page >= maxPage) {
            completed = true;
            stoppedReason = 'complete';
            break;
          }
          if (maxPage == null && data.items.length < SECURITY_LIGHT_SYNC_PAGE_SIZE) {
            completed = true;
            stoppedReason = 'empty-page';
            break;
          }
          if (data.items.length < SECURITY_LIGHT_SYNC_PAGE_SIZE) {
            console.warn(
              `${LOG} page ${page} short (${data.items.length}/${SECURITY_LIGHT_SYNC_PAGE_SIZE}) — continue toward ${maxPage}`
            );
          }
          if (i < pageBudget - 1) await sleep(SECURITY_LIGHT_SYNC_PAGE_DELAY_MS);
        }
        if (!completed && pagesFetched >= pageBudget) stoppedReason = 'budget';
      } catch (e) {
        if (e instanceof QuotaExceededError) {
          stoppedReason = 'quota';
          console.warn(`${LOG} 일일 한도 도달 — 다음 페이지 ${nextPage} (${e.message})`);
        } else {
          const scanned = state.scanned + scannedThisRun;
          const matched = state.matched + matchedThisRun;
          if (!dryRun) {
            await writeState(client, {
              status: 'in_progress',
              nextPage,
              totalCount,
              scanned,
              matched,
              cycleYmd: state.cycleYmd ?? todayYmdKst(),
              firstMatchPage,
              lastMatchPage,
            });
          }
          throw e;
        }
      }

      const scanned = state.scanned + scannedThisRun;
      const matchedTotal = state.matched + matchedThisRun;

      if (dryRun) {
        return {
          dryRun: true,
          startPage,
          endPage: startPage + Math.max(0, pagesFetched - 1),
          nextPage,
          pagesFetched,
          totalCount,
          scanned: scannedThisRun,
          matchedThisRun,
          matchedTotal,
          insertedStage: 0,
          upserted: 0,
          completed: false,
          stoppedReason: stoppedReason === 'quota' ? 'quota' : 'dry-run',
        };
      }

      if (completed) {
        await writeState(client, {
          status: 'complete',
          nextPage: startPageFromFirstMatch(firstMatchPage),
          totalCount,
          scanned,
          matched: matchedTotal,
          cycleYmd: state.cycleYmd ?? todayYmdKst(),
          firstMatchPage,
          lastMatchPage,
        });
        if (matchedTotal === 0) {
          console.warn(`${LOG} cycle complete but matched=0 — ${SECURITY_LIGHT_SYNC_TABLE} 유지`);
        } else {
          console.info(`${LOG} cycle complete upserted=${upserted} matched=${matchedTotal}`);
        }
        stoppedReason = 'complete';
      } else {
        await writeState(client, {
          status: 'in_progress',
          nextPage,
          totalCount,
          scanned,
          matched: matchedTotal,
          cycleYmd: state.cycleYmd ?? todayYmdKst(),
          firstMatchPage,
          lastMatchPage,
        });
        console.info(
          `${LOG} day chunk done next=${nextPage} reason=${stoppedReason} upserted+=${upserted}`
        );
      }

      return {
        dryRun: false,
        startPage,
        endPage: startPage + Math.max(0, pagesFetched - 1),
        nextPage,
        pagesFetched,
        totalCount,
        scanned: scannedThisRun,
        matchedThisRun,
        matchedTotal,
        insertedStage: upserted,
        upserted,
        completed,
        stoppedReason,
      };
    } finally {
      client.release();
    }
  });
}
