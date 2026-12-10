/**
 * 공공 가로등 적재 1회 실행 (하루분 또는 지정 페이지).
 * 사용:
 *   npx tsx scripts/run-street-light-sync-once.ts road_gs dev
 *   npx tsx scripts/run-street-light-sync-once.ts road_gs dev --start-page=981
 *   npx tsx scripts/run-street-light-sync-once.ts road_gs dev --reset
 *   npx tsx scripts/run-street-light-sync-once.ts road_gs dev --dry-run --page-budget=3
 *   npx tsx scripts/run-street-light-sync-once.ts road_gs dev --set-checkpoint=981
 *
 * 일일 한도 ~1000회. 기본 page-budget=950. 한도(22)면 체크포인트만 남기고 중단.
 * 매칭 행은 street_lamp 에 바로 upsert (stage 없음).
 */
import fs from 'node:fs';
import path from 'node:path';
import { loadProjectEnv } from './load-project-env';

const project = (process.argv[2] ?? 'road_gs').trim();
const envType = (process.argv[3] ?? 'dev').trim();
const dryRun = process.argv.includes('--dry-run');
const reset = process.argv.includes('--reset');
const startPageArg = process.argv.find((a) => a.startsWith('--start-page='));
const pageBudgetArg = process.argv.find((a) => a.startsWith('--page-budget='));
const setCheckpointArg = process.argv.find((a) => a.startsWith('--set-checkpoint='));
const startPage = startPageArg ? Number(startPageArg.split('=')[1]) : undefined;
const pageBudget = pageBudgetArg ? Number(pageBudgetArg.split('=')[1]) : undefined;
const setCheckpoint = setCheckpointArg ? Number(setCheckpointArg.split('=')[1]) : undefined;

loadProjectEnv(project, envType);
process.env.GGNR_PROJECT = project;
process.env.GGNR_ENV = envType;

function applyRuntimeEnv(): void {
  const dir = path.join(process.cwd(), 'src', 'config', 'projects');
  for (const name of ['common.runtime.env', `${project}.runtime.env`]) {
    const filePath = path.join(dir, name);
    if (!fs.existsSync(filePath)) continue;
    for (const line of fs.readFileSync(filePath, 'utf-8').split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eq = trimmed.indexOf('=');
      if (eq <= 0) continue;
      const key = trimmed.slice(0, eq).trim();
      const value = trimmed.slice(eq + 1).trim();
      if (key && key !== 'GGNR_DATA_DIR') (process.env as Record<string, string>)[key] = value;
    }
  }
}
applyRuntimeEnv();

async function main() {
  const mod = await import('../src/integrations/streetLightSync');
  const { pool } = await import('../src/database/db');
  try {
    if (setCheckpoint != null) {
      if (!Number.isInteger(setCheckpoint) || setCheckpoint < 1) {
        throw new Error('--set-checkpoint 는 1 이상의 정수여야 합니다.');
      }
      const state = await mod.setStreetLightSyncCheckpoint(setCheckpoint);
      console.log('[street-light-sync-once] checkpoint set', state);
      return;
    }
    if (startPage != null && (!Number.isInteger(startPage) || startPage < 1)) {
      throw new Error('--start-page 는 1 이상의 정수여야 합니다.');
    }
    if (pageBudget != null && (!Number.isInteger(pageBudget) || pageBudget < 1)) {
      throw new Error('--page-budget 는 1 이상의 정수여야 합니다.');
    }
    const before = await mod.getStreetLightSyncCheckpoint();
    console.log('[street-light-sync-once] before', before);
    const r = await mod.runStreetLightSync({
      dryRun,
      reset,
      startPage,
      pageBudget,
    });
    console.log('[street-light-sync-once] result', r);
    const after = await mod.getStreetLightSyncCheckpoint();
    console.log('[street-light-sync-once] after', after);
  } finally {
    await pool.end().catch(() => undefined);
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
