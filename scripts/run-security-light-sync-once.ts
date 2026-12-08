/**
 * 공공 보안등 적재 1회 실행 (하루분 또는 지정 페이지).
 * 사용:
 *   npx tsx scripts/run-security-light-sync-once.ts road_gs dev
 *   npx tsx scripts/run-security-light-sync-once.ts road_gs dev --start-page=1 --reset
 *   npx tsx scripts/run-security-light-sync-once.ts road_gs dev --dry-run --page-budget=3
 *   npx tsx scripts/run-security-light-sync-once.ts road_gs dev --set-checkpoint=500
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
const maxPagesArg = process.argv.find((a) => a.startsWith('--max-pages='));
const startPage = startPageArg ? Number(startPageArg.split('=')[1]) : undefined;
const pageBudget = pageBudgetArg
  ? Number(pageBudgetArg.split('=')[1])
  : maxPagesArg
    ? Number(maxPagesArg.split('=')[1])
    : undefined;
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
  const mod = await import('../src/integrations/securityLightSync');
  const { pool } = await import('../src/database/db');
  try {
    if (setCheckpoint != null) {
      if (!Number.isInteger(setCheckpoint) || setCheckpoint < 1) {
        throw new Error('--set-checkpoint 는 1 이상의 정수여야 합니다.');
      }
      console.log('[security-light-sync-once] checkpoint set', await mod.setSecurityLightSyncCheckpoint(setCheckpoint));
      return;
    }
    const before = await mod.getSecurityLightSyncCheckpoint();
    console.log('[security-light-sync-once] before', before);
    const r = await mod.runSecurityLightSync({ dryRun, reset, startPage, pageBudget });
    console.log('[security-light-sync-once] result', r);
    console.log('[security-light-sync-once] after', await mod.getSecurityLightSyncCheckpoint());
  } finally {
    await pool.end().catch(() => undefined);
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
