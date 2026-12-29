/**
 * 서버 기동 시 public_layer 기초 테이블을 검사하고, 없으면 GNMS에서 받아 적재한다.
 * 서버 listen을 막지 않도록 instrumentation에서 백그라운드로 시작한다.
 */
import fs from 'node:fs/promises';
import path from 'node:path';

import { pool } from '@/database/db';
import { ensureDir, extractZip, geoserverFetch, sleep, withAdvisoryLock } from '@/integrations/core';
import { resolveGgnrDataDir } from '@/lib/turbopackFsPath';
import {
  buildGnmsBaseDataExportAsyncUrl,
  buildGnmsBaseDataExportUrl,
  buildGnmsUploadApiBase,
  DEFAULT_GNMS_URL,
} from '@/lib/gnmsSourceUrl';
import { readMergedRuntimeEnvVars } from '@/lib/runtimeEnvFile';
import { createOrUpdateGeoServerLayer } from '@/service/devTestService';
import { checkGeoServerHealth, waitGeoServerReady } from '@/service/geoserverProcessService';
import {
  getBootRuntimeSggCode,
  getGnmsBaseDataExportParams,
  getGnmsSggKeywordFromFooter,
  padBjdCde,
  publicLayerTableExists,
} from '@/service/gnmsBaseDataService';
import { createTableFromShp } from '@/service/shpUploadService';

const LOG_TITLE = '[GNMS base-data]';
const PUBLIC_SCHEMA = 'public_layer';
const DATA_SUBDIR = 'gnms_base_data';
const HEALTH_TIMEOUT_MS = 15_000;
const SYNC_TIMEOUT_MS = 10 * 60 * 1000;
const ASYNC_POLL_MS = 4_000;
const ASYNC_MAX_WAIT_MS = 45 * 60 * 1000;
const GEOSERVER_WAIT_MS = 120_000;
const GEOSERVER_RETRY = 3;
const PROD_MISSING_GUIDE = '시스템연계>GNMS로 기초 데이터 넣어주세요.';

let geoServerWaitDone = false;
let geoServerReady = false;

const KAIS_TABLES = [
  'tl_sgco_rnadr_mst',
  'tl_spbd_entrc',
  'tl_sgco_rnadr_dong',
  'tl_spbd_entrc_dong',
  'tl_sprd_rw',
  'tl_sprd_manage',
  'tl_sprd_intrvl',
] as const;

const BML_TABLES = ['bml_i500', 'bml_i1000', 'bml_i2500', 'bml_i5000'] as const;

type FolderKey = 'sgg' | 'emd' | 'ri' | 'elevation' | 'bml' | 'kais_gb';

const FOLDER_LABEL: Record<FolderKey, string> = {
  sgg: '시군구',
  emd: '읍면동',
  ri: '리',
  elevation: '등고선',
  bml: '도엽',
  kais_gb: 'KAIS',
};

type ExportBody = {
  folder: string;
  bjd_cde: string;
  keyword: string;
  geom?: string;
  col_adm_se?: string;
};

function logLine(content: string): void {
  console.info(`${LOG_TITLE} ${content}`);
}

function logItem(folder: FolderKey, content: string): void {
  logLine(`${FOLDER_LABEL[folder]} : ${content}`);
}

function canServerFetchGnmsBaseData(): boolean {
  const env = (process.env.GGNR_ENV ?? '').trim().toLowerCase();
  return env === 'dev' || env === 'demo';
}

function compactError(e: unknown): string {
  const raw = e instanceof Error ? e.message : String(e ?? '');
  const first =
    raw
      .split(/\r?\n/)
      .map((s) => s.trim())
      .find((s) => s.length > 0) ?? 'unknown error';
  return first.length > 400 ? `${first.slice(0, 400)}...` : first;
}

function quoteIdent(ident: string): string {
  return `"${ident.replace(/"/g, '""')}"`;
}

function tiToTl(name: string): string {
  const lower = name.toLowerCase();
  return lower.startsWith('ti_') ? lower.replace(/^ti_/, 'tl_') : lower;
}

function getRemoteUploadBaseForBoot(): string {
  const gnmsUrl = (readMergedRuntimeEnvVars().GNMS_URL ?? '').trim();
  const fromRuntime = buildGnmsUploadApiBase(gnmsUrl);
  const fromEnv = process.env.SOURCE_UPLOAD_REMOTE_BASE?.trim();
  const base = fromRuntime || fromEnv || buildGnmsUploadApiBase(DEFAULT_GNMS_URL);
  return base.replace(/\/+$/, '');
}

function getExportUrlForBoot(): string {
  const gnmsUrl = (readMergedRuntimeEnvVars().GNMS_URL ?? '').trim();
  return buildGnmsBaseDataExportUrl(gnmsUrl) || buildGnmsBaseDataExportUrl(DEFAULT_GNMS_URL);
}

async function ensureIntegrationJobLogTable(): Promise<void> {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS "integration_job_log" (
      "ijl_key" serial PRIMARY KEY NOT NULL,
      "ijl_system" varchar(30) NOT NULL,
      "ijl_started_at" timestamp DEFAULT now() NOT NULL,
      "ijl_finished_at" timestamp,
      "ijl_status" varchar(20) NOT NULL,
      "ijl_message" text
    );
  `);
}

async function insertJobLog(message: string): Promise<number | undefined> {
  try {
    await ensureIntegrationJobLogTable();
    const res = await pool.query<{ ijl_key: number }>(
      `insert into integration_job_log (ijl_system, ijl_status, ijl_message)
       values ('GNMS', 'STARTED', $1)
       returning ijl_key`,
      [message]
    );
    return res.rows[0]?.ijl_key;
  } catch (e) {
    logLine(`작업 로그 기록 실패 ${compactError(e)}`);
    return undefined;
  }
}

async function updateJobLog(ijlKey: number | undefined, message: string): Promise<void> {
  if (!ijlKey) return;
  try {
    await pool.query(`update integration_job_log set ijl_message=$2 where ijl_key=$1`, [ijlKey, message]);
  } catch {
    // ignore
  }
}

async function finishJobLog(
  ijlKey: number | undefined,
  status: 'SUCCESS' | 'FAILED',
  message: string
): Promise<void> {
  if (!ijlKey) return;
  try {
    await pool.query(
      `update integration_job_log
       set ijl_status=$2, ijl_finished_at=now(), ijl_message=$3
       where ijl_key=$1`,
      [ijlKey, status, message]
    );
  } catch {
    // ignore
  }
}

async function checkGnmsServerHealth(): Promise<boolean> {
  const base = getRemoteUploadBaseForBoot();
  if (!base) return false;
  try {
    const res = await fetch(base, {
      method: 'GET',
      cache: 'no-store',
      signal: AbortSignal.timeout(HEALTH_TIMEOUT_MS),
    });
    return res.status < 500;
  } catch {
    return false;
  }
}

function buildExportPayload(body: ExportBody): Record<string, string> {
  const payload: Record<string, string> = {
    folder: body.folder,
    bjd_cde: body.bjd_cde,
    keyword: body.keyword,
  };
  if (body.geom && body.folder !== 'kais_gb') payload.geom = body.geom;
  if ((body.folder === 'emd' || body.folder === 'ri') && body.col_adm_se) {
    payload.col_adm_se = body.col_adm_se;
  }
  return payload;
}

function unwrapAsyncProgress(json: Record<string, unknown>): Record<string, unknown> {
  const nested = json.progress;
  if (nested && typeof nested === 'object') {
    return { ...json, ...(nested as Record<string, unknown>) };
  }
  return json;
}

function asyncProgressError(progress: Record<string, unknown>): string {
  return String(progress.error ?? progress.message ?? progress.label ?? 'GNMS async 실패');
}

function pickJobId(json: Record<string, unknown>): string {
  const direct = String(json.jobId ?? json.job_id ?? '').trim();
  if (direct) return direct;
  const data = json.data;
  if (data && typeof data === 'object') {
    return String(
      (data as { jobId?: unknown; job_id?: unknown }).jobId ??
        (data as { job_id?: unknown }).job_id ??
        ''
    ).trim();
  }
  return '';
}

async function downloadZipToFile(options: {
  body: ExportBody;
  destPath: string;
}): Promise<void> {
  const exportUrl = getExportUrlForBoot();
  if (!exportUrl) throw new Error('GNMS base-data export URL이 없습니다');
  const payload = buildExportPayload(options.body);
  const asyncFolder =
    options.body.folder === 'elevation' ||
    options.body.folder === 'bml' ||
    options.body.folder === 'kais_gb';

  if (!asyncFolder) {
    const res = await fetch(exportUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      cache: 'no-store',
      signal: AbortSignal.timeout(SYNC_TIMEOUT_MS),
    });
    const contentType = (res.headers.get('content-type') || '').toLowerCase();
    if (!res.ok) {
      const json = (await res.json().catch(() => ({}))) as { error?: string };
      throw new Error(json.error ?? `GNMS 수신 실패 HTTP ${res.status}`);
    }
    if (!contentType.includes('zip') && !contentType.includes('octet-stream')) {
      const json = (await res.json().catch(() => null)) as { error?: string } | null;
      if (json?.error) throw new Error(json.error);
    }
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length === 0) throw new Error('GNMS ZIP이 비어 있습니다');
    await fs.writeFile(options.destPath, buf);
    return;
  }

  const asyncBase = buildGnmsBaseDataExportAsyncUrl(exportUrl);
  if (!asyncBase) throw new Error('GNMS async export URL이 없습니다');
  const startRes = await fetch(asyncBase, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    cache: 'no-store',
    signal: AbortSignal.timeout(SYNC_TIMEOUT_MS),
  });
  const startJson = (await startRes.json().catch(() => ({}))) as Record<string, unknown>;
  if (startRes.status !== 202 && !startRes.ok) {
    throw new Error(
      String(startJson.error ?? startJson.message ?? `GNMS async 시작 실패 HTTP ${startRes.status}`)
    );
  }
  const jobId = pickJobId(startJson);
  if (!jobId) throw new Error('GNMS async jobId가 없습니다');

  const statusUrl = `${asyncBase}/${encodeURIComponent(jobId)}`;
  const fileUrl = `${statusUrl}/file`;
  const startedAt = Date.now();
  while (Date.now() - startedAt < ASYNC_MAX_WAIT_MS) {
    const statusRes = await fetch(statusUrl, {
      cache: 'no-store',
      signal: AbortSignal.timeout(HEALTH_TIMEOUT_MS),
    });
    const progress = unwrapAsyncProgress(
      (await statusRes.json().catch(() => ({}))) as Record<string, unknown>
    );
    if (!statusRes.ok) {
      throw new Error(
        String(progress.error ?? progress.message ?? `GNMS async 진행 실패 HTTP ${statusRes.status}`)
      );
    }
    const statusLower = String(progress.status ?? '').toLowerCase();
    if (progress.error || statusLower === 'error' || statusLower === 'failed') {
      throw new Error(asyncProgressError(progress));
    }
    if (progress.ready === true || statusLower === 'ready' || statusLower === 'done') {
      const fileRes = await fetch(fileUrl, {
        cache: 'no-store',
        signal: AbortSignal.timeout(SYNC_TIMEOUT_MS),
      });
      if (!fileRes.ok) {
        const json = (await fileRes.json().catch(() => ({}))) as { error?: string };
        throw new Error(json.error ?? `GNMS async 파일 실패 HTTP ${fileRes.status}`);
      }
      const buf = Buffer.from(await fileRes.arrayBuffer());
      if (buf.length === 0) throw new Error('GNMS ZIP이 비어 있습니다');
      await fs.writeFile(options.destPath, buf);
      return;
    }
    await sleep(ASYNC_POLL_MS);
  }
  throw new Error(`GNMS async 시간 초과 (${Math.round(ASYNC_MAX_WAIT_MS / 60000)}분)`);
}

async function listShpFiles(dir: string): Promise<string[]> {
  const out: string[] = [];
  async function walk(current: string): Promise<void> {
    let entries: Array<{ name: string; isDirectory: () => boolean; isFile: () => boolean }>;
    try {
      entries = await fs.readdir(current, { withFileTypes: true });
    } catch {
      return;
    }
    for (const ent of entries) {
      const full = path.join(current, ent.name);
      if (ent.isDirectory()) {
        await walk(full);
      } else if (ent.isFile() && ent.name.toLowerCase().endsWith('.shp')) {
        out.push(full);
      }
    }
  }
  await walk(dir);
  return out;
}

function relFromDataDir(absPath: string): string {
  const root = resolveGgnrDataDir();
  return path.relative(root, absPath).split(path.sep).join('/');
}

async function dropPublicLayerTable(table: string): Promise<void> {
  const name = table.trim().toLowerCase();
  if (!name) return;
  await pool.query(`DROP TABLE IF EXISTS ${quoteIdent(PUBLIC_SCHEMA)}.${quoteIdent(name)} CASCADE`);
}

async function waitForGeoServer(): Promise<boolean> {
  if (geoServerReady) return true;
  if (geoServerWaitDone) {
    geoServerReady = (await checkGeoServerHealth()).ready;
    return geoServerReady;
  }
  const health = await waitGeoServerReady({ timeoutMs: GEOSERVER_WAIT_MS });
  geoServerWaitDone = true;
  geoServerReady = health.ready;
  return geoServerReady;
}

async function publicLayerFeatureTypeExists(layerName: string): Promise<boolean> {
  try {
    const res = await geoserverFetch(
      `/rest/workspaces/ggnr/datastores/postgres_public_layer/featuretypes/${encodeURIComponent(layerName)}.json`
    );
    return res.ok;
  } catch {
    return false;
  }
}

async function publishPublicLayer(table: string): Promise<void> {
  const ready = await waitForGeoServer();
  if (!ready) throw new Error('GeoServer 응답 없음');

  let lastError = '';
  for (let attempt = 1; attempt <= GEOSERVER_RETRY; attempt++) {
    const result = await createOrUpdateGeoServerLayer({ layerName: table });
    if (!result.success) {
      lastError = result.error ?? 'GeoServer 발행 실패';
      await sleep(2_000);
      continue;
    }
    const onPublic = await publicLayerFeatureTypeExists(table);
    if (onPublic) return;
    lastError = `발행 스키마가 public_layer가 아닙니다 (${table})`;
    await sleep(2_000);
  }
  throw new Error(lastError || 'GeoServer 발행 실패');
}

async function republishIfLayerMissing(folder: FolderKey, tables: string[]): Promise<void> {
  for (const table of tables) {
    if (!(await publicLayerTableExists(table))) continue;
    if (await publicLayerFeatureTypeExists(table)) continue;
    logItem(folder, `테이블 있음, GeoServer 레이어 없음, 발행 재시도 ${table}`);
    try {
      await publishPublicLayer(table);
      logItem(folder, `발행 완료 ${PUBLIC_SCHEMA}.${table}`);
    } catch (e) {
      logItem(folder, `발행 실패 ${compactError(e)}`);
    }
  }
}

async function importShpTable(options: {
  shpAbs: string;
  tableName: string;
}): Promise<void> {
  if (await publicLayerTableExists(options.tableName)) {
    throw new Error(`테이블이 이미 있어 덮어쓰지 않습니다: ${PUBLIC_SCHEMA}.${options.tableName}`);
  }
  await pool.query(`CREATE SCHEMA IF NOT EXISTS ${quoteIdent(PUBLIC_SCHEMA)}`);
  const rel = relFromDataDir(options.shpAbs);
  if (!rel || rel.startsWith('..')) {
    throw new Error(`SHP 경로가 데이터 폴더 밖입니다: ${rel}`);
  }
  const created = await createTableFromShp({
    pathOrResult: rel,
    dbSchema: 'public_layer',
    tableNameOverride: options.tableName,
    writeMode: 'overwrite',
  });
  if (!created.success) {
    throw new Error(created.error ?? 'SHP 적재 실패');
  }
}

function pickShpForTable(shpFiles: string[], tableName: string): string | null {
  const want = tableName.toLowerCase();
  const matched = shpFiles.find((f) => tiToTl(path.basename(f, path.extname(f))) === want);
  if (matched) return matched;
  if (shpFiles.length === 1) return shpFiles[0] ?? null;
  return null;
}

async function fetchAndImportFolder(options: {
  folder: FolderKey;
  body: ExportBody;
  tables: string[];
  ijlKey: number | undefined;
}): Promise<string[]> {
  const { folder, body, tables, ijlKey } = options;
  const dataRoot = resolveGgnrDataDir();
  const workDir = path.join(dataRoot, DATA_SUBDIR, folder);
  await ensureDir(workDir);
  const zipPath = path.join(workDir, `${body.bjd_cde || folder}_${folder}.zip`);
  const extractDir = path.join(workDir, 'extract');

  await updateJobLog(ijlKey, `진행중 | GNMS | ${FOLDER_LABEL[folder]} | 수신`);
  await downloadZipToFile({ body, destPath: zipPath });
  logItem(folder, '수신 완료');

  await fs.rm(extractDir, { recursive: true, force: true }).catch(() => {});
  await extractZip(zipPath, extractDir);
  const shpFiles = await listShpFiles(extractDir);
  if (shpFiles.length === 0) {
    throw new Error('ZIP에서 SHP 파일을 찾지 못했습니다');
  }

  const imported: string[] = [];
  const createdNow: string[] = [];
  try {
    for (const table of tables) {
      if (await publicLayerTableExists(table)) continue;
      const shpAbs = pickShpForTable(shpFiles, table);
      if (!shpAbs) {
        throw new Error(`SHP 파일명이 예상과 다릅니다: ${table}`);
      }
      await updateJobLog(ijlKey, `진행중 | GNMS | ${FOLDER_LABEL[folder]} | 적재 ${PUBLIC_SCHEMA}.${table}`);
      await importShpTable({ shpAbs, tableName: table });
      createdNow.push(table);
      imported.push(table);
    }
  } catch (e) {
    for (const table of createdNow) {
      await dropPublicLayerTable(table).catch(() => {});
    }
    throw e;
  }
  return imported;
}

async function publishImportedTables(folder: FolderKey, tables: string[]): Promise<void> {
  for (const table of tables) {
    try {
      await publishPublicLayer(table);
      logItem(folder, `발행 완료 ${PUBLIC_SCHEMA}.${table}`);
    } catch (e) {
      logItem(folder, `발행 실패 ${compactError(e)}`);
    }
  }
}

async function skipFolder(folder: FolderKey, reason: string, tables: string[]): Promise<void> {
  logItem(folder, reason);
  const jobReason = reason.includes('테이블 있음') ? '테이블 있음' : reason;
  const ijlKey = await insertJobLog(`건너뜀 | GNMS | ${FOLDER_LABEL[folder]} | ${jobReason}`);
  await finishJobLog(ijlKey, 'SUCCESS', `건너뜀 | GNMS | ${FOLDER_LABEL[folder]} | ${jobReason}`);
  if (reason.includes('테이블 있음')) {
    await republishIfLayerMissing(folder, tables);
  }
}

async function failFolder(folder: FolderKey, reason: string, ijlKey?: number): Promise<void> {
  logItem(folder, `실패 ${reason}`);
  const key = ijlKey ?? (await insertJobLog(`실패 | GNMS | ${FOLDER_LABEL[folder]} | ${reason}`));
  await finishJobLog(key, 'FAILED', `실패 | GNMS | ${FOLDER_LABEL[folder]} | ${reason}`);
}

async function checkFolderOnly(folder: FolderKey, tables: string[]): Promise<void> {
  const missing: string[] = [];
  for (const table of tables) {
    if (!(await publicLayerTableExists(table))) missing.push(table);
  }
  if (missing.length === 0) {
    logItem(folder, '테이블 있음, 건너뜀');
    const ijlKey = await insertJobLog(`건너뜀 | GNMS | ${FOLDER_LABEL[folder]} | 테이블 있음`);
    await finishJobLog(ijlKey, 'SUCCESS', `건너뜀 | GNMS | ${FOLDER_LABEL[folder]} | 테이블 있음`);
    return;
  }
  logItem(folder, PROD_MISSING_GUIDE);
  const ijlKey = await insertJobLog(`안내 | GNMS | ${FOLDER_LABEL[folder]} | ${PROD_MISSING_GUIDE}`);
  await finishJobLog(ijlKey, 'SUCCESS', `안내 | GNMS | ${FOLDER_LABEL[folder]} | ${PROD_MISSING_GUIDE}`);
}

async function resolveColAdmSe(): Promise<{ admSectC: string; bjdCde: string }> {
  const preferred = getBootRuntimeSggCode();
  try {
    const params = await getGnmsBaseDataExportParams({
      folder: 'emd',
      admSectC: preferred,
    });
    return { admSectC: params.adm_sect_c, bjdCde: params.bjd_cde };
  } catch {
    if (!preferred) return { admSectC: '', bjdCde: '' };
    return { admSectC: preferred, bjdCde: padBjdCde(preferred, 10) };
  }
}

async function runSgg(): Promise<boolean> {
  const folder: FolderKey = 'sgg';
  if (await publicLayerTableExists('sgg')) {
    await skipFolder(folder, '테이블 있음, 건너뜀', ['sgg']);
    return true;
  }
  const keyword = getGnmsSggKeywordFromFooter();
  if (!keyword) {
    await skipFolder(folder, '시군구명을 확인할 수 없어 건너뜀', ['sgg']);
    return false;
  }
  const sggCode = getBootRuntimeSggCode();
  const bjdCde = sggCode ? padBjdCde(sggCode, 10) : '';
  logItem(folder, `테이블 없음, 수신 시작 keyword=${keyword} bjd_cde=${bjdCde || '-'}`);
  const ijlKey = await insertJobLog(`진행중 | GNMS | 시군구 | 수신`);
  try {
    const imported = await fetchAndImportFolder({
      folder,
      body: { folder: 'sgg', bjd_cde: bjdCde, keyword },
      tables: ['sgg'],
      ijlKey,
    });
    const done = imported[0] ? `${PUBLIC_SCHEMA}.${imported[0]}` : `${PUBLIC_SCHEMA}.sgg`;
    logItem(folder, `적재 완료 ${done}`);
    await publishImportedTables(folder, imported);
    await finishJobLog(ijlKey, 'SUCCESS', `완료 | GNMS | 시군구 | 적재 ${done}`);
    return true;
  } catch (e) {
    await failFolder(folder, compactError(e), ijlKey);
    return false;
  }
}

async function runEmdOrRi(folder: 'emd' | 'ri'): Promise<boolean> {
  if (await publicLayerTableExists(folder)) {
    await skipFolder(folder, '테이블 있음, 건너뜀', [folder]);
    return true;
  }
  const { admSectC, bjdCde } = await resolveColAdmSe();
  if (!admSectC && !bjdCde) {
    await skipFolder(folder, '시군구 코드가 없어 건너뜀', [folder]);
    return false;
  }
  const colAdmSe = admSectC || bjdCde;
  logItem(folder, `테이블 없음, 수신 시작 col_adm_se=${colAdmSe}`);
  const ijlKey = await insertJobLog(`진행중 | GNMS | ${FOLDER_LABEL[folder]} | 수신`);
  try {
    const imported = await fetchAndImportFolder({
      folder,
      body: {
        folder,
        bjd_cde: bjdCde,
        keyword: '',
        col_adm_se: colAdmSe,
      },
      tables: [folder],
      ijlKey,
    });
    const done = imported[0] ? `${PUBLIC_SCHEMA}.${imported[0]}` : `${PUBLIC_SCHEMA}.${folder}`;
    logItem(folder, `적재 완료 ${done}`);
    await publishImportedTables(folder, imported);
    await finishJobLog(ijlKey, 'SUCCESS', `완료 | GNMS | ${FOLDER_LABEL[folder]} | 적재 ${done}`);
    return true;
  } catch (e) {
    await failFolder(folder, compactError(e), ijlKey);
    return false;
  }
}

async function runElevation(): Promise<boolean> {
  const folder: FolderKey = 'elevation';
  if (await publicLayerTableExists('elevation')) {
    await skipFolder(folder, '테이블 있음, 건너뜀', ['elevation']);
    return true;
  }
  if (!(await publicLayerTableExists('sgg'))) {
    await skipFolder(folder, '시군구 테이블 없어 건너뜀', ['elevation']);
    return false;
  }
  const preferred = getBootRuntimeSggCode();
  let body: ExportBody;
  try {
    const params = await getGnmsBaseDataExportParams({
      folder: 'elevation',
      admSectC: preferred,
    });
    body = {
      folder: 'elevation',
      bjd_cde: params.bjd_cde,
      keyword: '',
      geom: params.geom,
    };
  } catch (e) {
    await failFolder(folder, compactError(e));
    return false;
  }
  logItem(folder, `테이블 없음, 수신 시작 bjd_cde=${body.bjd_cde || '-'}`);
  const ijlKey = await insertJobLog(`진행중 | GNMS | 등고선 | 수신`);
  try {
    const imported = await fetchAndImportFolder({
      folder,
      body,
      tables: ['elevation'],
      ijlKey,
    });
    const done = imported[0] ? `${PUBLIC_SCHEMA}.${imported[0]}` : `${PUBLIC_SCHEMA}.elevation`;
    logItem(folder, `적재 완료 ${done}`);
    await publishImportedTables(folder, imported);
    await finishJobLog(ijlKey, 'SUCCESS', `완료 | GNMS | 등고선 | 적재 ${done}`);
    return true;
  } catch (e) {
    await failFolder(folder, compactError(e), ijlKey);
    return false;
  }
}

async function runBml(): Promise<boolean> {
  const folder: FolderKey = 'bml';
  const missing: string[] = [];
  const present: string[] = [];
  for (const table of BML_TABLES) {
    if (await publicLayerTableExists(table)) present.push(table);
    else missing.push(table);
  }
  if (missing.length === 0) {
    await skipFolder(folder, '테이블 있음, 건너뜀', [...BML_TABLES]);
    return true;
  }
  if (present.length > 0) {
    await republishIfLayerMissing(folder, present);
  }
  if (!(await publicLayerTableExists('sgg'))) {
    await skipFolder(folder, '시군구 테이블 없어 건너뜀', [...BML_TABLES]);
    return false;
  }
  let body: ExportBody;
  try {
    const params = await getGnmsBaseDataExportParams({
      folder: 'bml',
      admSectC: getBootRuntimeSggCode(),
    });
    body = {
      folder: 'bml',
      bjd_cde: params.bjd_cde,
      keyword: '',
      geom: params.geom,
    };
  } catch (e) {
    await failFolder(folder, compactError(e));
    return false;
  }
  logItem(folder, `없는 테이블 ${missing.join(', ')}, 수신 시작 bjd_cde=${body.bjd_cde || '-'}`);
  const ijlKey = await insertJobLog(`진행중 | GNMS | 도엽 | 수신`);
  try {
    const imported = await fetchAndImportFolder({
      folder,
      body,
      tables: missing,
      ijlKey,
    });
    const done = imported.join(', ');
    logItem(folder, `적재 완료 ${done}`);
    await publishImportedTables(folder, imported);
    await finishJobLog(ijlKey, 'SUCCESS', `완료 | GNMS | 도엽 | 적재 ${done}`);
    return imported.length === missing.length;
  } catch (e) {
    await failFolder(folder, compactError(e), ijlKey);
    return false;
  }
}

async function runKais(): Promise<boolean> {
  const folder: FolderKey = 'kais_gb';
  const missing: string[] = [];
  const present: string[] = [];
  for (const table of KAIS_TABLES) {
    if (await publicLayerTableExists(table)) present.push(table);
    else missing.push(table);
  }
  if (missing.length === 0) {
    await skipFolder(folder, '테이블 있음, 건너뜀', [...KAIS_TABLES]);
    return true;
  }
  if (present.length > 0) {
    await republishIfLayerMissing(folder, present);
  }
  const { bjdCde } = await resolveColAdmSe();
  logItem(folder, `없는 테이블 ${missing.join(', ')}, 수신 시작`);
  const ijlKey = await insertJobLog(`진행중 | GNMS | KAIS | 수신`);
  try {
    const imported = await fetchAndImportFolder({
      folder,
      body: { folder: 'kais_gb', bjd_cde: bjdCde, keyword: '' },
      tables: missing,
      ijlKey,
    });
    const done = imported.join(', ');
    logItem(folder, `적재 완료 ${done}`);
    await publishImportedTables(folder, imported);
    await finishJobLog(ijlKey, 'SUCCESS', `완료 | GNMS | KAIS | 적재 ${done}`);
    return imported.length === missing.length;
  } catch (e) {
    await failFolder(folder, compactError(e), ijlKey);
    return false;
  }
}

async function runGnmsBaseDataBoot(): Promise<void> {
  logLine('GeoServer 응답 대기');
  const geoReady = await waitForGeoServer();
  if (!geoReady) {
    logLine('GeoServer 응답 없음, 작업 시작 안 함');
    return;
  }
  logLine('GeoServer 응답 확인 OK');

  if (!canServerFetchGnmsBaseData()) {
    logLine('운영 환경, 서버 수신 생략');
    logLine('검사 시작');
    await checkFolderOnly('sgg', ['sgg']);
    await checkFolderOnly('emd', ['emd']);
    await checkFolderOnly('ri', ['ri']);
    await checkFolderOnly('elevation', ['elevation']);
    await checkFolderOnly('bml', [...BML_TABLES]);
    await checkFolderOnly('kais_gb', [...KAIS_TABLES]);
    logLine('검사 종료');
    return;
  }

  const healthOk = await checkGnmsServerHealth();
  if (!healthOk) {
    logLine('GNMS 서버 상태 FAILED');
    return;
  }
  logLine('GNMS 서버 상태 OK');
  logLine('검사 시작');

  await runSgg();
  await runEmdOrRi('emd');
  await runEmdOrRi('ri');
  await runElevation();
  await runBml();
  await runKais();

  logLine('검사 종료');
}

/** instrumentation에서 호출. listen을 막지 않는다. */
export function startGnmsBaseDataBoot(): void {
  const g = globalThis as typeof globalThis & { __ggnrGnmsBaseDataBootStarted?: boolean };
  if (g.__ggnrGnmsBaseDataBootStarted) return;
  g.__ggnrGnmsBaseDataBootStarted = true;

  void (async () => {
    try {
      await withAdvisoryLock('gnmsBaseDataBoot', runGnmsBaseDataBoot);
    } catch (e) {
      const msg = compactError(e);
      if (msg.includes('lock busy')) {
        logLine('이미 실행 중, 건너뜀');
        return;
      }
      logLine(`실패 ${msg}`);
    }
  })();
}
