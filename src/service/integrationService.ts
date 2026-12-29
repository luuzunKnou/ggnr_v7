import { pool } from '@/database/db';
import { runKais, defaultDailyWindow, resolveKaisSggCode } from '@/integrations/kais';
import { getSafetydataDatasetById, SAFETYDATA_DATASETS } from '@/integrations/safetydata.config';
import { getSafemapDatasetById, SAFEMAP_DATASETS } from '@/integrations/safemap.config';
import { getSafetydataTargetSchema, hasSafetydataDatasetApiKey } from '@/integrations/safetydataHttp';
import { ingestSafetydataDatasetToLayer } from '@/integrations/safetydataIngest';
import { runKrasLayerSync, type KrasLayerSyncScope } from '@/integrations/krasLayerSync';
import type { KrasIntegrationTarget } from '@/integrations/krasLayerSync.config';
import { runKrasFileStep, runKrasFullSync, runKorepsPriceFileSync } from '@/integrations/krasLandFileSync';
import { appendLinkageError, formatLinkageError } from '@/integrations/linkageErrorLog';

type Params = Record<string, unknown>;

export type IntegrationSystem =
  | 'KAIS'
  | 'KRAS'
  | 'KORPES'
  | 'SEUMTEO'
  | 'SAEOL'
  | 'SAFETYDATA'
  | 'SAFEMAP'
  | 'FMS'
  | 'NEXTGEN'
  | 'GEOM'
  | 'GNMS';

const HARDCODED_KAIS_APP_KEY = 'U01TX0FVVEgyMDIzMDUzMDE3MzU1NDExMzgxMTM=';

/** `next dev` 직행 등으로 drizzle push 없이 올린 경우에도 연계 UI·API가 동작하도록 최소 테이블 보장 */
let integrationTablesEnsured = false;
async function ensureIntegrationTables(): Promise<void> {
  if (integrationTablesEnsured) return;
  await pool.query(`
    CREATE TABLE IF NOT EXISTS "log_kais" (
      "log_kais_key" serial PRIMARY KEY NOT NULL,
      "log_kais_cntc_cd" varchar(20),
      "log_kais_name" varchar(200) NOT NULL,
      "log_kais_date" varchar(8) NOT NULL,
      "log_kais_request_date" timestamp DEFAULT now() NOT NULL,
      "log_kais_result_code" varchar(50),
      "log_kais_response_code" varchar(50),
      "log_kais_response_msg" text,
      "log_kais_status" varchar(200) NOT NULL
    );
  `);
  await pool.query(`
    CREATE TABLE IF NOT EXISTS "log_safetydata" (
      "log_safetydata_key" serial PRIMARY KEY NOT NULL,
      "log_safetydata_dataset_id" varchar(80) NOT NULL,
      "log_safetydata_name" varchar(500) NOT NULL,
      "log_safetydata_date" varchar(8) NOT NULL,
      "log_safetydata_request_date" timestamp DEFAULT now() NOT NULL,
      "log_safetydata_result_code" varchar(50),
      "log_safetydata_response_code" varchar(50),
      "log_safetydata_response_msg" text,
      "log_safetydata_status" varchar(500) NOT NULL
    );
  `);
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
  integrationTablesEnsured = true;
}

function normalizeSystem(v: unknown): IntegrationSystem {
  const s = String(v ?? '').trim().toUpperCase();
  if (
    s === 'KAIS' ||
    s === 'KRAS' ||
    s === 'KORPES' ||
    s === 'SEUMTEO' ||
    s === 'SAEOL' ||
    s === 'SAFETYDATA' ||
    s === 'SAFEMAP' ||
    s === 'FMS' ||
    s === 'NEXTGEN' ||
    s === 'GEOM' ||
    s === 'GNMS'
  )
    return s;
  throw new Error(`Unknown integration system: ${s}`);
}

function compactErrorMessage(e: unknown): string {
  const raw = e instanceof Error ? e.message : String(e ?? '');
  const first = raw
    .split(/\r?\n/)
    .map((s) => s.trim())
    .find((s) => s.length > 0) ?? 'unknown error';
  return first.length > 500 ? `${first.slice(0, 500)}...` : first;
}

async function updateIntegrationJobProgress(ijlKey: number | undefined, message: string): Promise<void> {
  if (!ijlKey) return;
  await pool.query(`update integration_job_log set ijl_message=$2 where ijl_key=$1`, [ijlKey, message]);
}

export async function listGeomIntegrationTables(_p: Params) {
  const { listGeomIntegrationTables: listTables } = await import('@/integrations/geomIntegration');
  return listTables();
}

export async function listGeomIntegrationColumns(p: Params) {
  const tableName = String(p.tableName ?? '').trim();
  if (!tableName) throw new Error('tableName이 필요합니다.');
  const { listGeomIntegrationColumns: listCols } = await import('@/integrations/geomIntegration');
  return listCols({ tableName });
}

export async function listSafetydataDatasets(_p: Params) {
  return {
    rows: SAFETYDATA_DATASETS.map((d) => ({
      id: d.id,
      tableNameKo: d.tableNameKo,
      tableNameEn: d.tableNameEn,
      hasApiKey: hasSafetydataDatasetApiKey(d),
    })),
  };
}

export async function listSafemapDatasets(_p: Params) {
  return {
    rows: SAFEMAP_DATASETS.map((d) => ({
      id: d.id,
      tableNameKo: d.tableNameKo,
      tableNameEn: d.tableNameEn,
      hasApiKey: hasSafetydataDatasetApiKey(d),
    })),
  };
}

export async function listSafetydataDetailLogs(p: Params) {
  await ensureIntegrationTables();
  const limit = Math.max(1, Math.min(200, Number(p.limit ?? 100)));
  const idPrefix = String(p.idPrefix ?? '').trim();
  const excludeIdPrefix = String(p.excludeIdPrefix ?? '').trim();
  const clauses: string[] = [];
  const params: unknown[] = [limit];
  if (idPrefix) {
    params.push(`${idPrefix}%`);
    clauses.push(`log_safetydata_dataset_id like $${params.length}`);
  }
  if (excludeIdPrefix) {
    params.push(`${excludeIdPrefix}%`);
    clauses.push(`log_safetydata_dataset_id not like $${params.length}`);
  }
  const where = clauses.length ? `where ${clauses.join(' and ')}` : '';
  const { rows } = await pool.query(
    `select
       log_safetydata_key,
       log_safetydata_dataset_id,
       log_safetydata_name,
       log_safetydata_date,
       log_safetydata_request_date,
       log_safetydata_result_code,
       log_safetydata_response_code,
       log_safetydata_response_msg,
       log_safetydata_status
     from log_safetydata
     ${where}
     order by log_safetydata_key desc
     limit $1`,
    params
  );
  return { rows };
}

export async function getGnmsLogBootContext(_p: Params) {
  const { getGnmsLogBootContext: getBoot } = await import('@/service/gnmsLogReceiveService');
  return getBoot();
}

export async function checkPublicLayerSgg(p: Params = {}) {
  const { checkPublicLayerSgg: check } = await import('@/service/gnmsBaseDataService');
  return check(p);
}

export async function getGnmsBaseDataExportParams(p: Params) {
  const { getGnmsBaseDataExportParams: getParams } = await import('@/service/gnmsBaseDataService');
  return getParams(p);
}

export async function runIntegration(p: Params) {
  const system = normalizeSystem(p.system);
  const mode = (String(p.mode ?? 'daily') as 'daily' | 'initial') ?? 'daily';
  const from = p.from ? String(p.from) : undefined;
  const to = p.to ? String(p.to) : undefined;

  await ensureIntegrationTables();

  const trigger = String(p.trigger ?? '').trim().toLowerCase();

  if (system === 'NEXTGEN') {
    const { runNextGenFeeSync } = await import('@/lib/nextGenLinkage/syncRunner');
    console.error(`[INTEGRATION] START system=NEXTGEN trigger=${trigger || 'manual'}`);
    const r = await runNextGenFeeSync();
    if (r.skipped) {
      throw new Error(r.message);
    }
    console.error(`[INTEGRATION] DONE system=NEXTGEN ok=${r.ok} success=${r.success} fail=${r.fail}`);
    return { system, ok: r.ok, success: r.success, fail: r.fail };
  }

  const schedulerLabel =
    trigger === 'scheduler'
      ? `${system} 연계 스케줄러 실행 - ${new Date().toLocaleString('ko-KR', {
          timeZone: 'Asia/Seoul',
          year: 'numeric',
          month: '2-digit',
          day: '2-digit',
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
          hour12: false,
        })}`
      : null;
  const startMessage =
    schedulerLabel ?? (mode === 'initial' ? 'initial run' : 'daily run');
  const withSchedulerPrefix = (detail: string) =>
    schedulerLabel ? `${schedulerLabel}\n${detail}` : detail;

  const started = await pool.query<{ ijl_key: number }>(
    `insert into integration_job_log (ijl_system, ijl_status, ijl_message)
     values ($1,'STARTED',$2)
     returning ijl_key`,
    [system, startMessage]
  );
  const ijlKey = started.rows[0]?.ijl_key;

  try {
    console.error(
      `[INTEGRATION] START system=${system} mode=${mode} trigger=${trigger || 'manual'} ijlKey=${ijlKey ?? '-'}`
    );
    if (system === 'KAIS') {
      const appKey = (process.env.KAIS_APP_KEY ?? '').trim() || HARDCODED_KAIS_APP_KEY;
      const sggCode = await resolveKaisSggCode();
      const window = from && to ? { from, to } : defaultDailyWindow();
      const cntcList = ['300001', '300002', '300003'];

      for (const cntcCd of cntcList) {
        await runKais({
          mode,
          appKey,
          cntcCd,
          dateGb: 'D',
          retryIn: 'Y',
          from: window.from,
          to: window.to,
          sggCode,
        });
      }
    } else if (system === 'SAFETYDATA') {
      const runAll = p.runAll === true || String(p.datasetId ?? '') === '__ALL__';
      const singleId = p.datasetId != null ? String(p.datasetId).trim() : '';
      console.error(
        `[SAFETYDATA RUN] runAll=${runAll} datasetId=${singleId || '__ALL__'} targetSchema=${getSafetydataTargetSchema()}`
      );
      if (runAll) {
        const targets = SAFETYDATA_DATASETS.filter((d) => hasSafetydataDatasetApiKey(d));
        const total = targets.length;
        if (total === 0) {
          throw new Error('API 키가 설정된 재난안전데이터 데이터셋이 없습니다.');
        }
        const errors: string[] = [];
        const summaries: string[] = [];
        for (let i = 0; i < targets.length; i++) {
          const d = targets[i];
          const seq = i + 1;
          console.error(`[SAFETYDATA RUN] ${seq}/${total} START ${d.id} -> ${d.tableNameEn}`);
          await updateIntegrationJobProgress(
            ijlKey,
            `진행중 ${seq}/${total} | ${d.id} | ${d.tableNameKo} -> ${getSafetydataTargetSchema()}.${d.tableNameEn}`
          );
          try {
            const priorIds = new Set(targets.slice(0, i).map((t) => t.id));
            const needPrereq = d.ingestPrerequisiteDatasetIds ?? [];
            const skipPrerequisites =
              needPrereq.length > 0 && needPrereq.every((pid) => priorIds.has(pid));
            const r = await ingestSafetydataDatasetToLayer(d.id, { skipPrerequisites });
            console.error(
              `[SAFETYDATA RUN] ${seq}/${total} DONE ${d.id} table=${r.schema}.${r.tableNameEn} fetched=${r.rowsFetched} inserted=${r.rowsInserted} filteredOut=${r.rowsFilteredOut}`
            );
            summaries.push(
              `${seq}/${total} ${d.id} ${r.schema}.${r.tableNameEn} fetched=${r.rowsFetched} inserted=${r.rowsInserted} filteredOut=${r.rowsFilteredOut}`
            );
            await updateIntegrationJobProgress(
              ijlKey,
              `완료 ${seq}/${total} | ${d.id} | ${r.schema}.${r.tableNameEn} | fetched=${r.rowsFetched}, inserted=${r.rowsInserted}, filteredOut=${r.rowsFilteredOut}`
            );
          } catch (e) {
            const msg = compactErrorMessage(e);
            console.error(`[SAFETYDATA RUN] ${seq}/${total} FAIL ${d.id} ${d.tableNameEn} ${msg}`);
            errors.push(`${seq}/${total} ${d.id} ${d.tableNameEn}: ${msg}`);
            void appendLinkageError({
              system: 'SAFETYDATA',
              title: `${d.tableNameKo} (${d.id})`,
              detail: formatLinkageError(e),
            });
            await updateIntegrationJobProgress(
              ijlKey,
              `실패 ${seq}/${total} | ${d.id} | ${d.tableNameEn} | ${msg}`
            );
          }
        }
        if (errors.length) {
          throw new Error(errors.join('\n'));
        }
        await updateIntegrationJobProgress(
          ijlKey,
          `전체 완료 ${total}/${total}\n${summaries.join('\n')}`
        );
      } else {
        if (!singleId || singleId === '__ALL__') {
          throw new Error('datasetId가 필요합니다. 데이터셋을 선택하거나 전체 실행을 선택하세요.');
        }
        const cfg = getSafetydataDatasetById(singleId);
        if (!cfg) throw new Error(`Unknown safetydata dataset: ${singleId}`);
        console.error(`[SAFETYDATA RUN] 1/1 START ${cfg.id} -> ${cfg.tableNameEn}`);
        await updateIntegrationJobProgress(
          ijlKey,
          `진행중 1/1 | ${cfg.id} | ${cfg.tableNameKo} -> ${getSafetydataTargetSchema()}.${cfg.tableNameEn}`
        );
        const r = await ingestSafetydataDatasetToLayer(singleId);
        console.error(
          `[SAFETYDATA RUN] 1/1 DONE ${cfg.id} table=${r.schema}.${r.tableNameEn} fetched=${r.rowsFetched} inserted=${r.rowsInserted} filteredOut=${r.rowsFilteredOut}`
        );
        await updateIntegrationJobProgress(
          ijlKey,
          `완료 1/1 | ${cfg.id} | ${r.schema}.${r.tableNameEn} | fetched=${r.rowsFetched}, inserted=${r.rowsInserted}, filteredOut=${r.rowsFilteredOut}`
        );
      }
    } else if (system === 'SAFEMAP') {
      const runAll = p.runAll === true || String(p.datasetId ?? '') === '__ALL__';
      const singleId = p.datasetId != null ? String(p.datasetId).trim() : '';
      console.error(
        `[SAFEMAP RUN] runAll=${runAll} datasetId=${singleId || '__ALL__'} targetSchema=${getSafetydataTargetSchema()}`
      );
      if (runAll) {
        const targets = SAFEMAP_DATASETS.filter((d) => hasSafetydataDatasetApiKey(d));
        const total = targets.length;
        if (total === 0) {
          throw new Error('API 키가 설정된 생활안전정보 데이터셋이 없습니다. (SAFEMAP_API_KEY)');
        }
        const errors: string[] = [];
        const summaries: string[] = [];
        for (let i = 0; i < targets.length; i++) {
          const d = targets[i];
          const seq = i + 1;
          console.error(`[SAFEMAP RUN] ${seq}/${total} START ${d.id} -> ${d.tableNameEn}`);
          await updateIntegrationJobProgress(
            ijlKey,
            `진행중 ${seq}/${total} | ${d.id} | ${d.tableNameKo} -> ${getSafetydataTargetSchema()}.${d.tableNameEn}`
          );
          try {
            const r = await ingestSafetydataDatasetToLayer(d.id);
            console.error(
              `[SAFEMAP RUN] ${seq}/${total} DONE ${d.id} table=${r.schema}.${r.tableNameEn} fetched=${r.rowsFetched} inserted=${r.rowsInserted} filteredOut=${r.rowsFilteredOut}`
            );
            summaries.push(
              `${seq}/${total} ${d.id} ${r.schema}.${r.tableNameEn} fetched=${r.rowsFetched} inserted=${r.rowsInserted} filteredOut=${r.rowsFilteredOut}`
            );
            await updateIntegrationJobProgress(
              ijlKey,
              `완료 ${seq}/${total} | ${d.id} | ${r.schema}.${r.tableNameEn} | fetched=${r.rowsFetched}, inserted=${r.rowsInserted}, filteredOut=${r.rowsFilteredOut}`
            );
          } catch (e) {
            const msg = compactErrorMessage(e);
            console.error(`[SAFEMAP RUN] ${seq}/${total} FAIL ${d.id} ${d.tableNameEn} ${msg}`);
            errors.push(`${seq}/${total} ${d.id} ${d.tableNameEn}: ${msg}`);
            void appendLinkageError({
              system: 'SAFEMAP',
              title: `${d.tableNameKo} (${d.id})`,
              detail: formatLinkageError(e),
            });
            await updateIntegrationJobProgress(
              ijlKey,
              `실패 ${seq}/${total} | ${d.id} | ${d.tableNameEn} | ${msg}`
            );
          }
        }
        if (errors.length) {
          throw new Error(errors.join('\n'));
        }
        await updateIntegrationJobProgress(
          ijlKey,
          `전체 완료 ${total}/${total}\n${summaries.join('\n')}`
        );
      } else {
        if (!singleId || singleId === '__ALL__') {
          throw new Error('datasetId가 필요합니다. 데이터셋을 선택하거나 전체 실행을 선택하세요.');
        }
        const cfg = getSafemapDatasetById(singleId);
        if (!cfg) throw new Error(`Unknown safemap dataset: ${singleId}`);
        console.error(`[SAFEMAP RUN] 1/1 START ${cfg.id} -> ${cfg.tableNameEn}`);
        await updateIntegrationJobProgress(
          ijlKey,
          `진행중 1/1 | ${cfg.id} | ${cfg.tableNameKo} -> ${getSafetydataTargetSchema()}.${cfg.tableNameEn}`
        );
        const r = await ingestSafetydataDatasetToLayer(singleId);
        console.error(
          `[SAFEMAP RUN] 1/1 DONE ${cfg.id} table=${r.schema}.${r.tableNameEn} fetched=${r.rowsFetched} inserted=${r.rowsInserted} filteredOut=${r.rowsFilteredOut}`
        );
        await updateIntegrationJobProgress(
          ijlKey,
          `완료 1/1 | ${cfg.id} | ${r.schema}.${r.tableNameEn} | fetched=${r.rowsFetched}, inserted=${r.rowsInserted}, filteredOut=${r.rowsFilteredOut}`
        );
      }
    } else if (system === 'KRAS') {
      const rawScope = String(p.target ?? p.scope ?? 'all').trim().toLowerCase();
      const fileStep: 'catalog' | 'landinfo' | 'owngbn' | null =
        rawScope === 'catalog' || rawScope === 'landinfo' || rawScope === 'owngbn' ? rawScope : null;
      const shapeScope: KrasLayerSyncScope | null =
        rawScope === 'parcel' || rawScope === 'boundary' || rawScope === 'thematic' ? rawScope : null;
      const target: KrasIntegrationTarget = fileStep ?? shapeScope ?? 'all';
      await updateIntegrationJobProgress(ijlKey, `진행중 | KRAS | ${target}`);
      const r =
        target === 'all'
          ? await runKrasFullSync({
              includeShape: true,
              includePriceFile: false,
              onProgress: (message) => updateIntegrationJobProgress(ijlKey, message),
            })
          : fileStep
            ? await runKrasFileStep(fileStep, {
                onProgress: (message) => updateIntegrationJobProgress(ijlKey, message),
              })
            : await runKrasLayerSync({
                scope: shapeScope ?? 'all',
                onProgress: (message) => updateIntegrationJobProgress(ijlKey, message),
              });
      await updateIntegrationJobProgress(ijlKey, r.message);
      if (r.failed > 0 && r.success === 0) {
        throw new Error(r.message);
      }
    } else if (system === 'KORPES') {
      await updateIntegrationJobProgress(ijlKey, '진행중 | 공시지가 파일');
      const r = await runKorepsPriceFileSync({
        onProgress: (message) => updateIntegrationJobProgress(ijlKey, message),
      });
      await updateIntegrationJobProgress(ijlKey, r.message);
      if (r.failed > 0 && r.success === 0) {
        throw new Error(r.message);
      }
    } else if (system === 'GEOM') {
      const tableName = String(p.tableName ?? '').trim();
      const addressColumn = String(p.addressColumn ?? '').trim();
      const placeNameColumn = String(p.placeNameColumn ?? '').trim();
      const geomColumn = String(p.geomColumn ?? '').trim();
      if (!tableName || (!addressColumn && !placeNameColumn)) {
        throw new Error('tableName과 주소·장소명 컬럼 중 하나 이상이 필요합니다.');
      }
      const { runGeomIntegration } = await import('@/integrations/geomIntegration');
      const colSummary = [
        addressColumn ? `addr=${addressColumn}` : null,
        placeNameColumn ? `place=${placeNameColumn}` : null,
      ]
        .filter(Boolean)
        .join(', ');
      await updateIntegrationJobProgress(
        ijlKey,
        `진행중 | GEOM | layer.${tableName} | ${colSummary}`
      );
      const r = await runGeomIntegration({
        tableName,
        addressColumn: addressColumn || null,
        placeNameColumn: placeNameColumn || null,
        geomColumn: geomColumn || null,
        ijlKey,
        onProgress: (message) => updateIntegrationJobProgress(ijlKey, message),
      });
      await updateIntegrationJobProgress(
        ijlKey,
        `완료 | GEOM | layer.${tableName} | 성공 ${r.success} | 실패 ${r.fail} | 스킵 ${r.skip}`
      );
      if (r.success === 0 && r.total > 0) {
        throw new Error(`GEOM 연계 실패: 성공 0 / 전체 ${r.total}`);
      }
    } else if (system === 'FMS') {
      await updateIntegrationJobProgress(
        ijlKey,
        withSchedulerPrefix('FMS 연계 실행 중...')
      );
      const { runFmsSync } = await import('@/lib/fmsLinkage/syncRunner');
      const r = await runFmsSync();
      if (r.skipped === 'already_running' || r.skipped === 'no_config' || r.skipped === 'no_query') {
        throw new Error(r.message);
      }
      if (r.jobStatus === 'FAILED') {
        throw new Error(r.message);
      }
      if (r.jobStatus === 'NOT_PROD' || r.jobStatus === 'NO_DATA') {
        await pool.query(
          `update integration_job_log
           set ijl_status=$2, ijl_finished_at=now(), ijl_message=$3
           where ijl_key=$1`,
          [ijlKey, r.jobStatus, withSchedulerPrefix(r.message)]
        );
        console.error(`[INTEGRATION] DONE system=${system} ijlKey=${ijlKey ?? '-'} status=${r.jobStatus}`);
        return { ijlKey, system, ok: false };
      }
      await pool.query(
        `update integration_job_log
         set ijl_status=$2, ijl_finished_at=now(), ijl_message=$3
         where ijl_key=$1`,
        [ijlKey, r.jobStatus, withSchedulerPrefix(r.message)]
      );
      console.error(`[INTEGRATION] DONE system=${system} ijlKey=${ijlKey ?? '-'} status=${r.jobStatus}`);
      return { ijlKey, system, ok: r.jobStatus === 'SUCCESS' };
    } else if (system === 'GNMS') {
      const gnmsMode = String(p.gnmsMode ?? p.mode ?? 'api').trim().toLowerCase();
      if (gnmsMode === 'gis') {
        const folder = String(p.folder ?? '').trim();
        await updateIntegrationJobProgress(
          ijlKey,
          `진행중 | GNMS | GIS 파라미터 준비 folder=${folder || '-'}`
        );
        const { getGnmsBaseDataExportParams } = await import('@/service/gnmsBaseDataService');
        const exportParams = await getGnmsBaseDataExportParams({ folder });
        await updateIntegrationJobProgress(
          ijlKey,
          withSchedulerPrefix(
            `GIS 다운로드 대기 folder=${exportParams.folder} bjd_cde=${exportParams.bjd_cde}`
          )
        );
        console.error(`[INTEGRATION] WAIT system=${system} ijlKey=${ijlKey ?? '-'} gisExport`);
        return {
          ijlKey,
          system,
          ok: true,
          browserDownloadRequired: true,
          folder: exportParams.folder,
          bjd_cde: exportParams.bjd_cde,
          adm_sect_c: exportParams.adm_sect_c,
          sgg_nm: exportParams.sgg_nm,
          geom: exportParams.geom,
          sggExists: exportParams.sggExists,
        };
      }

      const { prepareLocalServiceLogsForBrowser } = await import('@/service/gnmsLogReceiveService');
      const dateRaw = String(p.date ?? '').trim();
      const dateFilter = dateRaw || null;
      await updateIntegrationJobProgress(
        ijlKey,
        `진행중 | GNMS | 로그 수집(브라우저 업로드 대기)${dateFilter ? ` date=${dateFilter}` : ' (전체)'}`
      );
      const prepared = await prepareLocalServiceLogsForBrowser({ dateFilter });
      await updateIntegrationJobProgress(
        ijlKey,
        `준비 | GNMS | session=${prepared.sessionId} files=${prepared.files.length} — 브라우저 업로드 필요`
      );
      await pool.query(
        `update integration_job_log
         set ijl_status='SUCCESS', ijl_finished_at=now(), ijl_message=$2
         where ijl_key=$1`,
        [
          ijlKey,
          withSchedulerPrefix(
            `브라우저 업로드 세션 준비 session=${prepared.sessionId} files=${prepared.files.length}`
          ),
        ]
      );
      console.error(`[INTEGRATION] DONE system=${system} ijlKey=${ijlKey ?? '-'} browserUpload`);
      return {
        ijlKey,
        system,
        ok: true,
        browserUploadRequired: true,
        sessionId: prepared.sessionId,
        project: prepared.project,
        type: prepared.type,
        files: prepared.files,
      };
    } else {
      throw new Error('Not implemented yet');
    }

    await pool.query(
      `update integration_job_log
       set ijl_status='SUCCESS', ijl_finished_at=now()
       where ijl_key=$1`,
      [ijlKey]
    );
    console.error(`[INTEGRATION] DONE system=${system} ijlKey=${ijlKey ?? '-'}`);
    return { ijlKey, system, ok: true };
  } catch (e) {
    const msg = compactErrorMessage(e);
    console.error(`[INTEGRATION] FAIL system=${system} ijlKey=${ijlKey ?? '-'} message=${msg}`);
    if (system !== 'KRAS' && system !== 'KORPES') {
      void appendLinkageError({
        system,
        title: '연계 실패',
        detail: formatLinkageError(e),
      });
    }
    await pool.query(
      `update integration_job_log
       set ijl_status='FAILED', ijl_finished_at=now(), ijl_message=$2
       where ijl_key=$1`,
      [ijlKey, withSchedulerPrefix(msg)]
    );
    throw e;
  }
}

/** 브라우저 GIS ZIP 수신이 끝난 뒤에만 SUCCESS/FAILED로 닫는다. STARTED인 GNMS 작업만 대상. */
export async function finishGnmsGisDownload(p: Params) {
  await ensureIntegrationTables();
  const ijlKey = Number(p.ijlKey);
  if (!Number.isFinite(ijlKey) || ijlKey <= 0) {
    throw new Error('작업 번호가 없습니다.');
  }
  const ok = p.ok === true || p.ok === 'true' || p.ok === 1 || p.ok === '1';
  const folder = String(p.folder ?? '').trim();
  const fileName = String(p.fileName ?? '').trim();
  const error = String(p.error ?? '').trim();
  const status = ok ? 'SUCCESS' : 'FAILED';
  const message = ok
    ? `GIS 다운로드 완료 folder=${folder || '-'}${fileName ? ` file=${fileName}` : ''}`
    : `GIS 다운로드 실패 folder=${folder || '-'}${error ? ` ${error}` : ''}`;

  const updated = await pool.query<{ ijl_key: number }>(
    `update integration_job_log
     set ijl_status=$2, ijl_finished_at=now(), ijl_message=$3
     where ijl_key=$1 and ijl_system='GNMS' and ijl_status='STARTED'
     returning ijl_key`,
    [ijlKey, status, message]
  );
  if (!updated.rows[0]) {
    throw new Error('진행 중인 GNMS 기초데이터 작업을 찾지 못했습니다.');
  }
  return { ijlKey, status, ok };
}

export async function listIntegrationLogs(p: Params) {
  await ensureIntegrationTables();
  const system = normalizeSystem(p.system);
  const limit = Math.max(1, Math.min(200, Number(p.limit ?? 50)));
  const { rows } = await pool.query(
    `select ijl_key, ijl_system, ijl_started_at, ijl_finished_at, ijl_status, ijl_message
     from integration_job_log
     where ijl_system=$1
     order by ijl_key desc
     limit $2`,
    [system, limit]
  );
  return { rows };
}

const SAFETYDATA_REALTIME_FEED_IDS = ['sd-1066', 'sd-751', 'sd-228', 'sd-46'] as const;

function qi(ident: string): string {
  return `"${ident.replace(/"/g, '""')}"`;
}

function assertSafeIdent(name: string, label: string): string {
  const n = name.trim().toLowerCase();
  if (!/^[a-z_][a-z0-9_]*$/.test(n)) throw new Error(`Invalid ${label}: ${name}`);
  return n;
}

type SafetyHospitalBedStateRow = {
  addr: string;
  hsptlClsfNm: string;
  instNm: string;
  rprsTelno: string;
  emro: string;
  opro: string;
  ward: string;
  lon: number | null;
  lat: number | null;
};

/**
 * 병상정보 패널 목록:
 * - 시설 기본정보: sd_mois_hospital_poi (주소/구분/이름/전화/위치)
 * - 병상정보: sd_nmc_hospital_bed_realtime (EMRO/OPRO/WARD)
 */
export async function fetchSafetyHospitalBedStateList(p: Params): Promise<{ items: SafetyHospitalBedStateRow[] }> {
  const schema = assertSafeIdent(getSafetydataTargetSchema(), 'schema');
  const poiTable = assertSafeIdent('sd_mois_hospital_poi', 'table');
  const bedTable = assertSafeIdent('sd_nmc_hospital_bed_realtime', 'table');
  const limit = Math.min(5000, Math.max(1, Number(p.limit ?? 1000)));

  const sqlText = `
    WITH poi AS (
      SELECT
        COALESCE(NULLIF(TRIM((to_jsonb(p) - 'geom')->>'inst_id'), ''), '-') AS inst_id,
        COALESCE(NULLIF(TRIM((to_jsonb(p) - 'geom')->>'addr'), ''), '-') AS addr,
        COALESCE(NULLIF(TRIM((to_jsonb(p) - 'geom')->>'hsptl_clsf_nm'), ''), '-') AS hsptl_clsf_nm,
        COALESCE(NULLIF(TRIM((to_jsonb(p) - 'geom')->>'inst_nm'), ''), '-') AS inst_nm,
        COALESCE(NULLIF(TRIM((to_jsonb(p) - 'geom')->>'rprs_telno'), ''), '-') AS rprs_telno,
        CASE
          WHEN p.geom IS NULL THEN NULL
          WHEN ST_SRID(p.geom) = 4326 THEN ST_X(p.geom)
          WHEN ST_SRID(p.geom) = 0 THEN ST_X(ST_Transform(ST_SetSRID(p.geom, 5181), 4326))
          ELSE ST_X(ST_Transform(p.geom, 4326))
        END::float8 AS lon,
        CASE
          WHEN p.geom IS NULL THEN NULL
          WHEN ST_SRID(p.geom) = 4326 THEN ST_Y(p.geom)
          WHEN ST_SRID(p.geom) = 0 THEN ST_Y(ST_Transform(ST_SetSRID(p.geom, 5181), 4326))
          ELSE ST_Y(ST_Transform(p.geom, 4326))
        END::float8 AS lat
      FROM ${qi(schema)}.${qi(poiTable)} p
    ),
    bed AS (
      SELECT
        COALESCE(NULLIF(TRIM((to_jsonb(b))->>'bfr_inst_id'), ''), '-') AS join_key,
        MAX(COALESCE(NULLIF(TRIM((to_jsonb(b))->>'emro'), ''), '-')) AS emro,
        MAX(COALESCE(NULLIF(TRIM((to_jsonb(b))->>'opro'), ''), '-')) AS opro,
        MAX(COALESCE(NULLIF(TRIM((to_jsonb(b))->>'ward'), ''), '-')) AS ward
      FROM ${qi(schema)}.${qi(bedTable)} b
      GROUP BY 1
    )
    SELECT
      p.addr,
      p.hsptl_clsf_nm,
      p.inst_nm,
      p.rprs_telno,
      COALESCE(b.emro, '-') AS emro,
      COALESCE(b.opro, '-') AS opro,
      COALESCE(b.ward, '-') AS ward,
      p.lon,
      p.lat
    FROM poi p
    LEFT JOIN bed b
      ON p.inst_id = b.join_key
    WHERE p.inst_nm <> '-'
    ORDER BY p.inst_nm ASC
    LIMIT $1
  `;

  const { rows } = await pool.query(sqlText, [limit]);
  const items: SafetyHospitalBedStateRow[] = (rows ?? []).map((r) => {
    const row = r as Record<string, unknown>;
    const lonNum = Number(row.lon);
    const latNum = Number(row.lat);
    return {
      addr: String(row.addr ?? '-'),
      hsptlClsfNm: String(row.hsptl_clsf_nm ?? '-'),
      instNm: String(row.inst_nm ?? '-'),
      rprsTelno: String(row.rprs_telno ?? '-'),
      emro: String(row.emro ?? '-'),
      opro: String(row.opro ?? '-'),
      ward: String(row.ward ?? '-'),
      lon: Number.isFinite(lonNum) ? lonNum : null,
      lat: Number.isFinite(latNum) ? latNum : null,
    };
  });
  return { items };
}

type SafetyReservoirStateRow = {
  rsrvrCd: string;
  rsrvrNm: string;
  basinAddr: string;
  msrnDt: string;
  /** DSSP-IF-20286 저수위 LOLE */
  lole: string;
  /** 저수량 PONDAGE */
  pondage: string;
  /** 저수율 WRERATES */
  wrerates: string;
  lon: number | null;
  lat: number | null;
};

/**
 * 저수지 수위 패널(saftyJsj):
 * - 제원: sd_reservoir_master (RSRVR_CD 등)
 * - 10분: sd_reservoir_level_10min — IF-20286 필드명(적재 시 소문자 컬럼) LOLE, PONDAGE, WRERATES, RSRVR_CD, MSRN_DT
 * - 목록은 RSRVR_CD로 10분 계측에 조인되는 저수지만 반환(INNER JOIN).
 */
export async function fetchSafetyReservoirStateList(p: Params): Promise<{ items: SafetyReservoirStateRow[] }> {
  const schema = assertSafeIdent(getSafetydataTargetSchema(), 'schema');
  const masterTable = assertSafeIdent('sd_reservoir_master', 'table');
  const levelTable = assertSafeIdent('sd_reservoir_level_10min', 'table');
  const limit = Math.min(5000, Math.max(1, Number(p.limit ?? 1500)));

  const sqlText = `
    WITH m AS (
      SELECT
        COALESCE(NULLIF(TRIM((to_jsonb(p) - 'geom')->>'rsrvr_cd'), ''), '-') AS rsrvr_cd,
        COALESCE(NULLIF(TRIM((to_jsonb(p) - 'geom')->>'rsrvr_nm'), ''), '-') AS rsrvr_nm,
        COALESCE(
          NULLIF(TRIM((to_jsonb(p) - 'geom')->>'addr'), ''),
          NULLIF(TRIM((to_jsonb(p) - 'geom')->>'basin_nm'), ''),
          NULLIF(TRIM((to_jsonb(p) - 'geom')->>'rsrvr_addr'), ''),
          '-'
        ) AS basin_addr,
        CASE
          WHEN p.geom IS NULL THEN NULL
          WHEN ST_SRID(p.geom) = 4326 THEN ST_X(p.geom)
          WHEN ST_SRID(p.geom) = 0 THEN ST_X(ST_Transform(ST_SetSRID(p.geom, 5181), 4326))
          ELSE ST_X(ST_Transform(p.geom, 4326))
        END::float8 AS lon,
        CASE
          WHEN p.geom IS NULL THEN NULL
          WHEN ST_SRID(p.geom) = 4326 THEN ST_Y(p.geom)
          WHEN ST_SRID(p.geom) = 0 THEN ST_Y(ST_Transform(ST_SetSRID(p.geom, 5181), 4326))
          ELSE ST_Y(ST_Transform(p.geom, 4326))
        END::float8 AS lat
      FROM ${qi(schema)}.${qi(masterTable)} p
    ),
    ranked AS (
      SELECT
        COALESCE(NULLIF(TRIM((to_jsonb(b))->>'rsrvr_cd'), ''), '-') AS join_key,
        COALESCE(NULLIF(TRIM((to_jsonb(b))->>'msrn_dt'), ''), '-') AS msrn_dt,
        COALESCE(
          NULLIF(TRIM((to_jsonb(b))->>'lole'), ''),
          NULLIF(TRIM((to_jsonb(b))->>'LOLE'), ''),
          '-'
        ) AS lole,
        COALESCE(
          NULLIF(TRIM((to_jsonb(b))->>'pondage'), ''),
          NULLIF(TRIM((to_jsonb(b))->>'PONDAGE'), ''),
          '-'
        ) AS pondage,
        COALESCE(
          NULLIF(TRIM((to_jsonb(b))->>'wrerates'), ''),
          NULLIF(TRIM((to_jsonb(b))->>'WRERATES'), ''),
          '-'
        ) AS wrerates,
        ROW_NUMBER() OVER (
          PARTITION BY lower(trim(coalesce((to_jsonb(b)->>'rsrvr_cd'), '')))
          ORDER BY trim(coalesce((to_jsonb(b)->>'msrn_dt'), '')) DESC NULLS LAST
        ) AS rn
      FROM ${qi(schema)}.${qi(levelTable)} b
    ),
    lvl AS (
      SELECT join_key, msrn_dt, lole, pondage, wrerates
      FROM ranked
      WHERE rn = 1
        AND lower(trim(join_key)) <> '-'
    )
    SELECT
      m.rsrvr_cd AS "rsrvrCd",
      m.rsrvr_nm AS "rsrvrNm",
      m.basin_addr AS "basinAddr",
      l.msrn_dt AS "msrnDt",
      l.lole AS "lole",
      l.pondage AS "pondage",
      l.wrerates AS "wrerates",
      m.lon,
      m.lat
    FROM m m
    INNER JOIN lvl l
      ON lower(trim(m.rsrvr_cd)) = lower(trim(l.join_key))
    WHERE m.rsrvr_cd <> '-'
    ORDER BY m.rsrvr_nm ASC
    LIMIT $1
  `;

  const { rows } = await pool.query(sqlText, [limit]);
  const items: SafetyReservoirStateRow[] = (rows ?? []).map((r) => {
    const row = r as Record<string, unknown>;
    const lonNum = Number(row.lon);
    const latNum = Number(row.lat);
    return {
      rsrvrCd: String(row.rsrvrCd ?? '-'),
      rsrvrNm: String(row.rsrvrNm ?? '-'),
      basinAddr: String(row.basinAddr ?? '-'),
      msrnDt: String(row.msrnDt ?? '-'),
      lole: String(row.lole ?? '-'),
      pondage: String(row.pondage ?? '-'),
      wrerates: String(row.wrerates ?? '-'),
      lon: Number.isFinite(lonNum) ? lonNum : null,
      lat: Number.isFinite(latNum) ? latNum : null,
    };
  });
  return { items };
}

/** layer 등 적재 테이블 기준 정렬 — 화면과 DB `ORDER BY` 일치 */
const REALTIME_ORDER_SQL: Record<(typeof SAFETYDATA_REALTIME_FEED_IDS)[number], string> = {
  'sd-1066': `${qi('mstn_bgng_ymd')} DESC NULLS LAST, ${qi('mstn_bgng_hominsec')} DESC NULLS LAST`,
  'sd-751': `${qi('last_mdfcn_dt')} DESC NULLS LAST, ${qi('frst_reg_dt')} DESC NULLS LAST`,
  'sd-228': `${qi('crt_dt')} DESC NULLS LAST`,
  'sd-46': `${qi('yna_ymd')} DESC NULLS LAST`,
};

/** 실시간 재난정보 패널: 적재 DB에서 정렬 조회(OpenAPI 1페이지와 순서·건수 불일치 방지) */
export async function fetchSafetydataRealtimeFeed(p: Params) {
  const datasetId = String(p.datasetId ?? '').trim();
  if (!(SAFETYDATA_REALTIME_FEED_IDS as readonly string[]).includes(datasetId)) {
    throw new Error('허용되지 않은 데이터셋입니다.');
  }

  const cfg = getSafetydataDatasetById(datasetId);
  if (!cfg) throw new Error(`Unknown dataset: ${datasetId}`);

  const schema = assertSafeIdent(getSafetydataTargetSchema(), 'schema');
  const table = assertSafeIdent(cfg.tableNameEn, 'table');
  const orderClause = REALTIME_ORDER_SQL[datasetId as (typeof SAFETYDATA_REALTIME_FEED_IDS)[number]];
  const limit = Math.min(500, Math.max(1, Number(p.limit ?? 100)));

  const fromClause = `${qi(schema)}.${qi(table)}`;
  const countSql = `SELECT count(*)::bigint AS c FROM ${fromClause}`;
  const dataSql = `SELECT * FROM ${fromClause} ORDER BY ${orderClause} LIMIT $1`;

  const [countR, dataR] = await Promise.all([
    pool.query<{ c: string }>(countSql),
    pool.query<Record<string, unknown>>(dataSql, [limit]),
  ]);

  const totalCount = Number(countR.rows[0]?.c ?? 0);

  return {
    datasetId,
    totalCount,
    items: dataR.rows,
    source: 'database' as const,
  };
}
