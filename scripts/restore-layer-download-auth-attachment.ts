/**
 * demo(또는 지정 섹션)에서 DROP 된 layer_download_auth.attachment 컬럼 복구.
 * 사용:
 *   npx tsx scripts/restore-layer-download-auth-attachment.ts
 *   npx tsx scripts/restore-layer-download-auth-attachment.ts --section=demo
 */
import fs from 'node:fs';
import path from 'node:path';
import pg from 'pg';
import { getProjectEnvVars } from './load-project-env';

function listProjectEnvNames(projectsDir: string): string[] {
  return fs
    .readdirSync(projectsDir)
    .filter((f) => f.endsWith('.env') && !f.endsWith('.runtime.env') && f !== 'common.env')
    .map((f) => f.replace(/\.env$/, ''))
    .sort();
}

function listSections(envPath: string): string[] {
  const content = fs.readFileSync(envPath, 'utf-8');
  const sections: string[] = [];
  for (const line of content.split(/\r?\n/)) {
    const m = line.trim().match(/^\[([^\]]+)\]$/);
    if (m) sections.push(m[1]!.trim().toLowerCase());
  }
  return sections;
}

async function restoreAttachmentColumn(opts: {
  label: string;
  host: string;
  port: number;
  database: string;
  user: string;
  password: string;
}): Promise<void> {
  const client = new pg.Client({
    host: opts.host,
    port: opts.port,
    database: opts.database,
    user: opts.user,
    password: opts.password,
    connectionTimeoutMillis: 5000,
  });
  try {
    await client.connect();
    const tableExists = await client.query(
      `SELECT 1 FROM information_schema.tables
       WHERE table_schema = 'public' AND table_name = 'layer_download_auth'`
    );
    if (!tableExists.rowCount) {
      console.log(`[${opts.label}] layer_download_auth 없음 — skip`);
      return;
    }
    const colExists = await client.query(
      `SELECT 1 FROM information_schema.columns
       WHERE table_schema = 'public'
         AND table_name = 'layer_download_auth'
         AND column_name = 'attachment'`
    );
    if (colExists.rowCount) {
      console.log(`[${opts.label}] attachment 이미 있음 — skip`);
      return;
    }
    await client.query(`
      ALTER TABLE public.layer_download_auth
        ADD COLUMN attachment varchar NOT NULL DEFAULT 'none'
    `);
    await client.query(`
      COMMENT ON COLUMN public.layer_download_auth.attachment
        IS '첨부파일 승인(auto|admin|team|none)'
    `);
    console.log(`[${opts.label}] attachment 컬럼 복구 완료`);
  } finally {
    await client.end().catch(() => {});
  }
}

async function main() {
  const sectionArg = process.argv.find((a) => a.startsWith('--section='));
  const onlySection = sectionArg
    ? sectionArg.split('=')[1]?.trim().toLowerCase()
    : 'demo';

  const projectsDir = path.join(process.cwd(), 'src', 'config', 'projects');
  const projects = listProjectEnvNames(projectsDir);
  const seenDb = new Set<string>();

  for (const project of projects) {
    const envPath = path.join(projectsDir, `${project}.env`);
    const sections = listSections(envPath).filter((s) => s === onlySection);
    for (const section of sections.length ? sections : [onlySection]) {
      let vars: Record<string, string>;
      try {
        vars = getProjectEnvVars(project, section);
      } catch (e) {
        console.warn(`[${project}/${section}] env 읽기 실패:`, e);
        continue;
      }
      const host = vars.DATABASE_HOST?.trim();
      const database = vars.DATABASE_NAME?.trim();
      const user = vars.DATABASE_USER?.trim();
      const password = vars.DATABASE_PASSWORD ?? '';
      if (!host || !database || !user) {
        console.log(`[${project}/${section}] DATABASE_* 없음 — skip`);
        continue;
      }
      const port = vars.DATABASE_PORT ? parseInt(vars.DATABASE_PORT, 10) : 5432;
      const dbKey = `${host}:${port}/${database}`;
      if (seenDb.has(dbKey)) {
        console.log(`[${project}/${section}] 동일 DB(${dbKey}) 이미 처리 — skip`);
        continue;
      }
      seenDb.add(dbKey);
      try {
        await restoreAttachmentColumn({
          label: `${project}/${section} ${dbKey}`,
          host,
          port,
          database,
          user,
          password,
        });
      } catch (e) {
        console.error(
          `[${project}/${section}] 실패:`,
          e instanceof Error ? e.message : e
        );
      }
    }
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
