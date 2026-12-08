/**
 * 공공 보안등 적재 — DSSP-IF-00083 전국 순회 후 시군구코드+주소(시군구명) 일치 행만 layer.safemap.
 *
 * 일일 한도(~1000) 때문에 하루분(기본 950페이지)만 받고 체크포인트에 저장.
 * 일치 행은 safemap_stage 에 누적, 완료 시 safemap 교체(user_insert='Y' 유지).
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
  SECURITY_LIGHT_SYNC_STAGE_TABLE,
  SECURITY_LIGHT_SYNC_STATE_TABLE,
  SECURITY_LIGHT_SYNC_TABLE,
  describeSecurityLightSyncMissing,
  resolveSecurityLightSyncSettings,
} from '@/integrations/securityLightSync.config';

const LOG = '[security-light-sync]';
const INSERT_BATCH = 500;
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
  insertedStage: number;
  completed: boolean;
  stoppedReason: 'budget' | 'quota' | 'complete' | 'dry-run' | 'empty-page' | null;
  inserted?: number;
  deleted?: number;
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
};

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
    CREATE TABLE IF NOT EXISTS layer.${SECURITY_LIGHT_SYNC_STAGE_TABLE} (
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
      geom geometry(Point, 5181)
    )
  `);
  await client.query(
    `CREATE INDEX IF NOT EXISTS ${SECURITY_LIGHT_SYNC_STAGE_TABLE}_geom_gix ON layer.${SECURITY_LIGHT_SYNC_STAGE_TABLE} USING GIST (geom)`
  );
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
    `INSERT INTO layer.${SECURITY_LIGHT_SYNC_STATE_TABLE} (id) VALUES (1) ON CONFLICT (id) DO NOTHING`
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
  }>(`SELECT status, next_page, total_count, scanned, matched, cycle_ymd
      FROM layer.${SECURITY_LIGHT_SYNC_STATE_TABLE} WHERE id = 1`);
  const row = res.rows[0];
  return {
    status: (row?.status as SyncState['status']) ?? 'idle',
    nextPage: Number(row?.next_page ?? 1) || 1,
    totalCount: row?.total_count != null ? Number(row.total_count) : null,
    scanned: Number(row?.scanned ?? 0) || 0,
    matched: Number(row?.matched ?? 0) || 0,
    cycleYmd: row?.cycle_ymd ?? null,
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
  }
): Promise<void> {
  await client.query(
    `UPDATE layer.${SECURITY_LIGHT_SYNC_STATE_TABLE}
        SET status = $1, next_page = $2, total_count = $3, scanned = $4, matched = $5,
            cycle_ymd = $6, updated_at = now()
      WHERE id = 1`,
    [state.status, state.nextPage, state.totalCount, state.scanned, state.matched, state.cycleYmd]
  );
}

async function insertStageRows(client: PoolClient, rows: SyncRow[]): Promise<number> {
  if (rows.length === 0) return 0;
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
      params.push(SECURITY_LIGHT_SYNC_SOURCE);
      ph.push(`$${params.length}`);
      params.push(row.wkt);
      const w = `$${params.length}::text`;
      ph.push(
        `CASE WHEN ${w} IS NULL THEN NULL ELSE ST_Transform(ST_GeomFromText(${w}, 3857), 5181) END`
      );
      tuples.push(`(${ph.join(', ')})`);
    }
    const colList = [...TEXT_COLUMNS, 'source', 'geom'].map((c) => `"${c}"`).join(', ');
    await client.query(
      `INSERT INTO layer.${SECURITY_LIGHT_SYNC_STAGE_TABLE} (${colList}) VALUES ${tuples.join(', ')}`,
      params
    );
    inserted += chunk.length;
  }
  return inserted;
}

/** stage → safemap 교체. user_insert='Y' 유지 */
async function promoteStage(client: PoolClient): Promise<{ inserted: number; deleted: number }> {
  const cols = await loadTableColumns(client, SECURITY_LIGHT_SYNC_TABLE);
  if (cols.size === 0) throw new Error(`layer.${SECURITY_LIGHT_SYNC_TABLE} 테이블이 없습니다.`);
  if (!cols.has('geom')) throw new Error(`layer.${SECURITY_LIGHT_SYNC_TABLE} 에 geom 컬럼이 없습니다.`);

  const textCols = TEXT_COLUMNS.filter((c) => cols.has(c));
  const hasSource = cols.has('source');
  const fillCreateTime = cols.has('create_time') && !cols.get('create_time')!.hasDefault;

  const insertCols = [...textCols, 'geom'];
  if (hasSource) insertCols.push('source');
  if (fillCreateTime) insertCols.push('create_time');

  await client.query('BEGIN');
  try {
    const del = cols.has('user_insert')
      ? await client.query(
          `DELETE FROM layer."${SECURITY_LIGHT_SYNC_TABLE}"
            WHERE user_insert IS NULL OR user_insert <> 'Y'`
        )
      : await client.query(`DELETE FROM layer."${SECURITY_LIGHT_SYNC_TABLE}"`);

    const selectCols = [
      ...textCols.map((c) => `s."${c}"`),
      `s.geom`,
      ...(hasSource ? [`COALESCE(s.source, '${SECURITY_LIGHT_SYNC_SOURCE}')`] : []),
      ...(fillCreateTime ? [`now()`] : []),
    ].join(', ');

    const ins = await client.query(
      `INSERT INTO layer."${SECURITY_LIGHT_SYNC_TABLE}" (${insertCols.map((c) => `"${c}"`).join(', ')})
       SELECT ${selectCols} FROM layer.${SECURITY_LIGHT_SYNC_STAGE_TABLE} s`
    );

    if (cols.has('seculight_key') && !cols.get('seculight_key')!.hasDefault && cols.has('id')) {
      await client.query(
        `UPDATE layer."${SECURITY_LIGHT_SYNC_TABLE}" SET seculight_key = id WHERE seculight_key IS NULL`
      );
    }

    await client.query(`TRUNCATE layer.${SECURITY_LIGHT_SYNC_STAGE_TABLE} RESTART IDENTITY`);
    await client.query('COMMIT');
    return { inserted: ins.rowCount ?? 0, deleted: del.rowCount ?? 0 };
  } catch (e) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw e;
  }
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
        await client.query(`TRUNCATE layer.${SECURITY_LIGHT_SYNC_STAGE_TABLE} RESTART IDENTITY`);
        await writeState(client, {
          status: 'in_progress',
          nextPage: 1,
          totalCount: null,
          scanned: 0,
          matched: 0,
          cycleYmd: todayYmdKst(),
        });
        console.info(`${LOG} reset cycle`);
      }

      let state = await readState(client);
      const startPage = Math.max(1, Number(options.startPage ?? state.nextPage) || 1);
      if (options.startPage != null && options.startPage !== state.nextPage) {
        await writeState(client, {
          ...state,
          status: 'in_progress',
          nextPage: startPage,
          cycleYmd: state.cycleYmd ?? todayYmdKst(),
        });
        state = await readState(client);
      }

      console.info(
        `${LOG} start page=${startPage} budget=${pageBudget} sgg=${settings.sggCode}` +
          `${dryRun ? ' (dry-run)' : ''} matchedSoFar=${state.matched}`
      );

      const matchedRows: SyncRow[] = [];
      let pagesFetched = 0;
      let scannedThisRun = 0;
      let totalCount = state.totalCount;
      let nextPage = startPage;
      let stoppedReason: SecurityLightSyncResult['stoppedReason'] = 'budget';
      let completed = false;

      try {
        for (let i = 0; i < pageBudget; i += 1) {
          const page = startPage + i;
          const data = await fetchPage(settings.apiKey, page);
          pagesFetched += 1;
          nextPage = page + 1;
          if (page === startPage || totalCount == null) totalCount = data.totalCount ?? totalCount;
          scannedThisRun += data.items.length;
          for (const item of data.items) {
            const row = toSyncRow(item);
            if (matchesRegion(row, settings.sggCode, settings.sggName)) matchedRows.push(row);
          }
          const maxPage =
            totalCount != null ? Math.ceil(totalCount / SECURITY_LIGHT_SYNC_PAGE_SIZE) : null;
          if (pagesFetched === 1 || pagesFetched % 50 === 0) {
            console.info(
              `${LOG} page ${page}/${maxPage ?? '?'} scanned+=${scannedThisRun} matched+=${matchedRows.length}`
            );
          }
          if (data.items.length < SECURITY_LIGHT_SYNC_PAGE_SIZE) {
            completed = true;
            stoppedReason = 'empty-page';
            break;
          }
          if (maxPage != null && page >= maxPage) {
            completed = true;
            stoppedReason = 'complete';
            break;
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
          const matched = state.matched + matchedRows.length;
          if (!dryRun && matchedRows.length) await insertStageRows(client, matchedRows);
          if (!dryRun) {
            await writeState(client, {
              status: 'in_progress',
              nextPage,
              totalCount,
              scanned,
              matched,
              cycleYmd: state.cycleYmd ?? todayYmdKst(),
            });
          }
          throw e;
        }
      }

      const scanned = state.scanned + scannedThisRun;
      const matchedTotal = state.matched + matchedRows.length;

      if (dryRun) {
        return {
          dryRun: true,
          startPage,
          endPage: startPage + Math.max(0, pagesFetched - 1),
          nextPage,
          pagesFetched,
          totalCount,
          scanned: scannedThisRun,
          matchedThisRun: matchedRows.length,
          matchedTotal,
          insertedStage: 0,
          completed: false,
          stoppedReason: stoppedReason === 'quota' ? 'quota' : 'dry-run',
        };
      }

      const insertedStage = await insertStageRows(client, matchedRows);
      let inserted = 0;
      let deleted = 0;

      if (completed) {
        if (matchedTotal === 0) {
          await writeState(client, {
            status: 'complete',
            nextPage,
            totalCount,
            scanned,
            matched: matchedTotal,
            cycleYmd: state.cycleYmd ?? todayYmdKst(),
          });
          throw new Error('일치하는 행이 0건이라 기존 safemap 을 유지합니다.');
        }
        const promo = await promoteStage(client);
        inserted = promo.inserted;
        deleted = promo.deleted;
        await writeState(client, {
          status: 'complete',
          nextPage: 1,
          totalCount,
          scanned,
          matched: matchedTotal,
          cycleYmd: state.cycleYmd ?? todayYmdKst(),
        });
        console.info(
          `${LOG} cycle complete inserted=${inserted} deleted=${deleted} matched=${matchedTotal}`
        );
        stoppedReason = 'complete';
      } else {
        await writeState(client, {
          status: 'in_progress',
          nextPage,
          totalCount,
          scanned,
          matched: matchedTotal,
          cycleYmd: state.cycleYmd ?? todayYmdKst(),
        });
        console.info(
          `${LOG} day chunk done next=${nextPage} reason=${stoppedReason} stage+=${insertedStage}`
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
        matchedThisRun: matchedRows.length,
        matchedTotal,
        insertedStage,
        completed,
        stoppedReason,
        inserted,
        deleted,
      };
    } finally {
      client.release();
    }
  });
}
