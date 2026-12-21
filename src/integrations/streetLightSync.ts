/**
 * 공공 가로등 적재 — DSSP-IF-00084 전국 순회 후 STDG_SGG_CD 일치 행만 layer.street_lamp.
 *
 * 일일 호출 한도(~1000) 때문에 하루분(기본 950페이지)만 받고 체크포인트에 다음 페이지를 저장한다.
 * 일치 행은 stage 없이 street_lamp 에 바로 upsert (시설코드 기준 교체).
 * resultCode=22(일일 한도)는 재시도하지 않고 그날 중단한다.
 */
import type { PoolClient } from 'pg';
import { pool } from '@/database/db';
import { sleep, withAdvisoryLock } from '@/integrations/core';
import { readProjectRuntimeEnvVars } from '@/lib/runtimeEnvFile';
import {
  STREET_LIGHT_SYNC_API_URL,
  STREET_LIGHT_SYNC_DAILY_PAGE_BUDGET,
  STREET_LIGHT_SYNC_PAGE_DELAY_MS,
  STREET_LIGHT_SYNC_PAGE_SIZE,
  STREET_LIGHT_SYNC_REQUEST_TIMEOUT_MS,
  STREET_LIGHT_SYNC_RETRY_BASE_MS,
  STREET_LIGHT_SYNC_RETRY_MAX,
  STREET_LIGHT_SYNC_RETRY_MAX_MS,
  STREET_LIGHT_SYNC_SOURCE,
  STREET_LIGHT_SYNC_STATE_TABLE,
  STREET_LIGHT_SYNC_TABLE,
  describeStreetLightSyncMissing,
  resolveStreetLightSyncSettings,
} from '@/integrations/streetLightSync.config';

const LOG = '[street-light-sync]';
const INSERT_BATCH = 500;
/** 지난 회차에서 경산이 처음 나온 페이지보다 앞에서 다시 찾기 */
const MATCH_LEAD_PAGES = 2;
/** 아직 첫 매칭 페이지를 저장하지 않은 경우의 확인된 시작 위치 */
const KNOWN_FIRST_MATCH_PAGE = 1652;
/** 서비스키 오류 — 즉시 중단 */
const FATAL_RESULT_CODES = new Set(['30', '31']);
/** 일일 한도 — 재시도 없이 중단하고 체크포인트 유지 */
const QUOTA_RESULT_CODES = new Set(['22']);

type ApiItem = Record<string, unknown>;

type ApiPage = {
  items: ApiItem[];
  totalCount: number | null;
};

export type StreetLightSyncOptions = {
  dryRun?: boolean;
  /** 이번 실행에서 받을 최대 페이지 수 (기본 DAILY_PAGE_BUDGET) */
  pageBudget?: number;
  /** 시작 페이지(1-based). 없으면 체크포인트 next_page 사용 */
  startPage?: number;
  /** true 면 체크포인트·최종 테이블을 비우고 1페이지부터 */
  reset?: boolean;
};

export type StreetLightSyncResult = {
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

function matchesRegion(row: SyncRow, sggCode: string, ctpvCode: string): boolean {
  const sgg = (row.stdg_sgg_cd ?? '').replace(/\D/g, '');
  if (sgg !== sggCode) return false;
  if (!ctpvCode) return true;
  const ctpv = (row.stdg_ctpv_cd ?? '').replace(/\D/g, '');
  return !ctpv || ctpv === ctpvCode;
}

function parseTotalCount(json: Record<string, unknown>): number | null {
  const header = (json.header ?? {}) as Record<string, unknown>;
  const raw = json.totalCount ?? header.totalCount;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

function retryDelayMs(attempt: number): number {
  return Math.min(
    STREET_LIGHT_SYNC_RETRY_MAX_MS,
    STREET_LIGHT_SYNC_RETRY_BASE_MS * (attempt + 1)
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
  const url = new URL(STREET_LIGHT_SYNC_API_URL);
  url.searchParams.set('serviceKey', apiKey);
  url.searchParams.set('pageNo', String(page));
  url.searchParams.set('numOfRows', String(STREET_LIGHT_SYNC_PAGE_SIZE));
  url.searchParams.set('returnType', 'JSON');

  let lastMsg = '';
  for (let attempt = 0; attempt < STREET_LIGHT_SYNC_RETRY_MAX; attempt += 1) {
    try {
      const res = await fetch(url, {
        method: 'GET',
        signal: AbortSignal.timeout(STREET_LIGHT_SYNC_REQUEST_TIMEOUT_MS),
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
      if (QUOTA_RESULT_CODES.has(code)) {
        throw new QuotaExceededError(msg);
      }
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
      `${LOG} page ${page} 실패(${lastMsg}) — ${Math.round(wait / 1000)}초 후 재시도 ${attempt + 1}/${STREET_LIGHT_SYNC_RETRY_MAX}`
    );
    await sleep(wait);
  }
  throw new Error(`page ${page} 호출 실패: ${lastMsg}`);
}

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

async function ensureTables(client: PoolClient): Promise<void> {
  await client.query(`
    CREATE TABLE IF NOT EXISTS layer.${STREET_LIGHT_SYNC_TABLE} (
      id serial PRIMARY KEY,
      fclt_cd text,
      fclt_type text,
      addr text,
      road_nm_addr text,
      stdg_ctpv_cd text,
      stdg_sgg_cd text,
      stdg_emd_cd text,
      xmap_crts text,
      ymap_crts text,
      sn text,
      fclt_gvmnfc_nm text,
      source text,
      create_time timestamptz DEFAULT now(),
      lon double precision,
      lat double precision,
      geom geometry(Point, 5181)
    )
  `);
  await client.query(
    `CREATE INDEX IF NOT EXISTS ${STREET_LIGHT_SYNC_TABLE}_geom_gix ON layer.${STREET_LIGHT_SYNC_TABLE} USING GIST (geom)`
  );
  await client.query(
    `CREATE INDEX IF NOT EXISTS ${STREET_LIGHT_SYNC_TABLE}_sn_idx ON layer.${STREET_LIGHT_SYNC_TABLE} (sn)`
  );
  await client.query(`
    CREATE TABLE IF NOT EXISTS layer.${STREET_LIGHT_SYNC_STATE_TABLE} (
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
    `ALTER TABLE layer.${STREET_LIGHT_SYNC_STATE_TABLE} ADD COLUMN IF NOT EXISTS first_match_page int`
  );
  await client.query(
    `ALTER TABLE layer.${STREET_LIGHT_SYNC_STATE_TABLE} ADD COLUMN IF NOT EXISTS last_match_page int`
  );
  await client.query(
    `INSERT INTO layer.${STREET_LIGHT_SYNC_STATE_TABLE} (id) VALUES (1) ON CONFLICT (id) DO NOTHING`
  );
  await client.query(
    `UPDATE layer.${STREET_LIGHT_SYNC_STATE_TABLE}
        SET first_match_page = $1
      WHERE id = 1 AND first_match_page IS NULL`,
    [KNOWN_FIRST_MATCH_PAGE]
  );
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
      FROM layer.${STREET_LIGHT_SYNC_STATE_TABLE} WHERE id = 1`);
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
    `UPDATE layer.${STREET_LIGHT_SYNC_STATE_TABLE}
        SET status = $1,
            next_page = $2,
            total_count = $3,
            scanned = $4,
            matched = $5,
            cycle_ymd = $6,
            first_match_page = $7,
            last_match_page = $8,
            updated_at = now()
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

/** 경산 매칭 행만 추가. 기존 행은 지우지 않고, 같은 일련번호가 있으면 건너뛴다. */
async function upsertFinalRows(client: PoolClient, rows: SyncRow[]): Promise<number> {
  if (rows.length === 0) return 0;
  const sns = [...new Set(rows.map((r) => r.sn).filter((c): c is string => Boolean(c)))];
  let existing = new Set<string>();
  if (sns.length) {
    const found = await client.query<{ sn: string }>(
      `SELECT sn FROM layer.${STREET_LIGHT_SYNC_TABLE} WHERE sn = ANY($1::text[])`,
      [sns]
    );
    existing = new Set(found.rows.map((r) => r.sn));
  }
  const fresh = rows.filter((r) => !r.sn || !existing.has(r.sn));
  if (fresh.length === 0) return 0;
  rows = fresh;

  let inserted = 0;
  for (let i = 0; i < rows.length; i += INSERT_BATCH) {
    const chunk = rows.slice(i, i + INSERT_BATCH);
    const params: unknown[] = [];
    const tuples: string[] = [];
    for (const row of chunk) {
      const ph: string[] = [];
      for (const c of TEXT_COLUMNS) {
        params.push(row[c]);
        ph.push(`$${params.length}`);
      }
      params.push(STREET_LIGHT_SYNC_SOURCE);
      ph.push(`$${params.length}`);
      params.push(row.wkt);
      const w = `$${params.length}::text`;
      ph.push(
        `CASE WHEN ${w} IS NULL THEN NULL ELSE ST_X(ST_Transform(ST_GeomFromText(${w}, 3857), 4326)) END`
      );
      ph.push(
        `CASE WHEN ${w} IS NULL THEN NULL ELSE ST_Y(ST_Transform(ST_GeomFromText(${w}, 3857), 4326)) END`
      );
      ph.push(
        `CASE WHEN ${w} IS NULL THEN NULL ELSE ST_Transform(ST_GeomFromText(${w}, 3857), 5181) END`
      );
      tuples.push(`(${ph.join(', ')})`);
    }
    const colList = [...TEXT_COLUMNS, 'source', 'lon', 'lat', 'geom'].map((c) => `"${c}"`).join(', ');
    await client.query(
      `INSERT INTO layer.${STREET_LIGHT_SYNC_TABLE} (${colList}) VALUES ${tuples.join(', ')}`,
      params
    );
    inserted += chunk.length;
  }
  return inserted;
}

export async function ensureStreetLampTable(): Promise<void> {
  const client = await pool.connect();
  try {
    await ensureTables(client);
  } finally {
    client.release();
  }
}

/** 체크포인트만 지정 (예: 내일 981부터) */
export async function setStreetLightSyncCheckpoint(nextPage: number): Promise<SyncState> {
  if (!Number.isInteger(nextPage) || nextPage < 1) {
    throw new Error('nextPage 는 1 이상의 정수여야 합니다.');
  }
  const client = await pool.connect();
  try {
    await ensureTables(client);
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

export async function getStreetLightSyncCheckpoint(): Promise<SyncState> {
  const client = await pool.connect();
  try {
    await ensureTables(client);
    return readState(client);
  } finally {
    client.release();
  }
}

/**
 * 하루분(또는 pageBudget)만 받아 street_lamp 에 바로 upsert·체크포인트 갱신.
 */
export async function runStreetLightSync(
  options: StreetLightSyncOptions = {}
): Promise<StreetLightSyncResult> {
  const dryRun = options.dryRun === true;
  const pageBudget = Math.max(
    1,
    Math.min(
      STREET_LIGHT_SYNC_DAILY_PAGE_BUDGET,
      Number(options.pageBudget ?? STREET_LIGHT_SYNC_DAILY_PAGE_BUDGET) || STREET_LIGHT_SYNC_DAILY_PAGE_BUDGET
    )
  );
  const settings = resolveStreetLightSyncSettings();
  if (!settings.enabled) {
    throw new Error('STREET_LIGHT_SYNC 가 꺼져 있습니다. (프로젝트 runtime.env)');
  }
  const missing = describeStreetLightSyncMissing(settings);
  if (missing) throw new Error(`설정 부족: ${missing}`);

  return withAdvisoryLock('streetLightSync', async () => {
    const client = await pool.connect();
    try {
      await ensureTables(client);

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
        console.info(`${LOG} reset cycle start=${resumePage}`);
      }

      let state = await readState(client);
      const fileVars = readProjectRuntimeEnvVars();
      const envText = (name: string) =>
        (process.env[name] ?? '').trim() || (fileVars[name] ?? '').trim();
      const envFrom = Number(envText('STREET_LIGHT_SYNC_FROM_PAGE'));
      const envTo = Number(envText('STREET_LIGHT_SYNC_TO_PAGE'));
      const stopOnOtherSgg = ['1', 'true', 'yes', 'on'].includes(
        envText('STREET_LIGHT_SYNC_STOP_OTHER_SGG').toLowerCase()
      );
      const rangeStart =
        options.startPage ??
        (Number.isInteger(envFrom) && envFrom >= 1 && state.nextPage < envFrom ? envFrom : state.nextPage);
      let startPage = Math.max(1, Number(rangeStart) || 1);
      const endPageLimit = Number.isInteger(envTo) && envTo >= startPage ? envTo : null;
      if (options.startPage != null && options.startPage !== state.nextPage) {
        await writeState(client, {
          ...state,
          status: 'in_progress',
          nextPage: startPage,
          cycleYmd: state.cycleYmd ?? todayYmdKst(),
        });
        state = await readState(client);
      }

      const countStreetMatches = (items: ApiItem[]) => {
        let n = 0;
        for (const item of items) {
          if (matchesRegion(toSyncRow(item), settings.sggCode, settings.ctpvCode)) n += 1;
        }
        return n;
      };

      if (options.reset && options.startPage == null && startPage > 1) {
        const startData = await fetchPage(settings.apiKey, startPage);
        if (countStreetMatches(startData.items) > 0) {
          let first = startPage;
          while (first > 1) {
            await sleep(STREET_LIGHT_SYNC_PAGE_DELAY_MS);
            const prev = first - 1;
            const prevData = await fetchPage(settings.apiKey, prev);
            if (countStreetMatches(prevData.items) === 0) break;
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
      let stoppedReason: StreetLightSyncResult['stoppedReason'] = 'budget';
      let completed = false;
      let seenTargetSgg = false;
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
          let pageHasOtherSgg = false;
          for (const item of data.items) {
            const row = toSyncRow(item);
            if (matchesRegion(row, settings.sggCode, settings.ctpvCode)) pageMatched.push(row);
            const sgg = (row.stdg_sgg_cd ?? '').replace(/\D/g, '');
            if (sgg && sgg !== settings.sggCode) pageHasOtherSgg = true;
          }
          if (pageMatched.length) {
            seenTargetSgg = true;
            firstMatchPage = firstMatchPage == null ? page : Math.min(firstMatchPage, page);
            lastMatchPage = lastMatchPage == null ? page : Math.max(lastMatchPage, page);
          }
          matchedThisRun += pageMatched.length;
          if (!dryRun && pageMatched.length) {
            upserted += await upsertFinalRows(client, pageMatched);
          }

          const maxPage =
            totalCount != null ? Math.ceil(totalCount / STREET_LIGHT_SYNC_PAGE_SIZE) : null;
          if (pagesFetched === 1 || pagesFetched % 50 === 0) {
            console.info(
              `${LOG} page ${page}/${maxPage ?? '?'} scanned+=${scannedThisRun} matched+=${matchedThisRun} upserted+=${upserted}`
            );
          }

          if (endPageLimit != null && page >= endPageLimit) {
            completed = true;
            stoppedReason = 'complete';
            console.info(`${LOG} stop at end page ${endPageLimit}`);
            break;
          }
          // 경산 구간 시작 페이지에는 이전 시군구가 같이 있을 수 있어, 경산이 더 이상 없을 때만 중단
          if (stopOnOtherSgg && seenTargetSgg && pageHasOtherSgg && pageMatched.length === 0) {
            completed = true;
            stoppedReason = 'complete';
            console.info(`${LOG} stop after page ${page} — gyeongsan ended, other sgg only`);
            break;
          }
          if (maxPage != null && page >= maxPage) {
            completed = true;
            stoppedReason = 'complete';
            break;
          }
          if (maxPage == null && data.items.length < STREET_LIGHT_SYNC_PAGE_SIZE) {
            completed = true;
            stoppedReason = 'empty-page';
            break;
          }
          if (data.items.length < STREET_LIGHT_SYNC_PAGE_SIZE) {
            console.warn(
              `${LOG} page ${page} short (${data.items.length}/${STREET_LIGHT_SYNC_PAGE_SIZE}) — continue toward ${maxPage}`
            );
          }
          if (i < pageBudget - 1) await sleep(STREET_LIGHT_SYNC_PAGE_DELAY_MS);
        }
        if (!completed && pagesFetched >= pageBudget) stoppedReason = 'budget';
      } catch (e) {
        if (e instanceof QuotaExceededError) {
          stoppedReason = 'quota';
          console.warn(`${LOG} 일일 한도 도달 — 다음 페이지 ${nextPage} 에서 이어감 (${e.message})`);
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
        stoppedReason = stoppedReason === 'quota' ? 'quota' : 'dry-run';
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
          stoppedReason,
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
          console.warn(`${LOG} cycle complete but matched=0 — ${STREET_LIGHT_SYNC_TABLE} 유지`);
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
          `${LOG} day chunk done next=${nextPage} reason=${stoppedReason} upserted+=${upserted} matchedTotal=${matchedTotal}`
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
