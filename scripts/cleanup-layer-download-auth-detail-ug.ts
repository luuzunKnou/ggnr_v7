/**
 * layer_download_auth.auth_detail 에서 usr_id로 저장된 원소 제거(부서명만 유지).
 * COMMENT도 부서 ug_name 기준으로 맞춤.
 *
 * 사용:
 *   npx tsx scripts/cleanup-layer-download-auth-detail-ug.ts
 *   npx tsx scripts/cleanup-layer-download-auth-detail-ug.ts build_yy dev
 * 인자 없으면 모든 *.env 프로젝트의 [dev]·[demo] 순회.
 */
import fs from 'node:fs';
import path from 'node:path';
import { Client } from 'pg';
import { getProjectEnvVars } from './load-project-env';

const ENVS = ['dev', 'demo'] as const;

const COMMENT_SQL = `
COMMENT ON COLUMN public.layer_download_auth.auth_detail IS
  'team 시 승인 부서 ug_name 배열(jsonb)'
`;

function listProjects(): string[] {
  const dir = path.join(process.cwd(), 'src', 'config', 'projects');
  return fs
    .readdirSync(dir)
    .filter((f) => f.endsWith('.env') && !f.endsWith('.runtime.env') && f !== 'common.runtime.env')
    .map((f) => f.replace(/\.env$/, ''))
    .sort();
}

async function columnExists(
  client: Client,
  column: string
): Promise<boolean> {
  const res = await client.query<{ ok: boolean }>(
    `SELECT EXISTS (
       SELECT 1 FROM information_schema.columns
       WHERE table_schema = 'public'
         AND table_name = 'layer_download_auth'
         AND column_name = $1
     ) AS ok`,
    [column]
  );
  return Boolean(res.rows[0]?.ok);
}

async function cleanupOne(project: string, env: string): Promise<void> {
  let vars: Record<string, string>;
  try {
    vars = getProjectEnvVars(project, env);
  } catch (e) {
    console.warn(`[skip] ${project}/${env} — env 없음:`, e instanceof Error ? e.message : e);
    return;
  }
  const host = vars.DATABASE_HOST?.trim();
  const port = Number(vars.DATABASE_PORT || 5432);
  const database = vars.DATABASE_NAME?.trim();
  const user = vars.DATABASE_USER?.trim();
  const password = vars.DATABASE_PASSWORD ?? '';
  if (!host || !database || !user) {
    console.warn(`[skip] ${project}/${env} — DATABASE_* 부족`);
    return;
  }

  const client = new Client({
    host,
    port,
    database,
    user,
    password,
    connectionTimeoutMillis: 8000,
  });

  try {
    await client.connect();
    const exists = await client.query<{ ok: boolean }>(
      `SELECT to_regclass('public.layer_download_auth') IS NOT NULL AS ok`
    );
    if (!exists.rows[0]?.ok) {
      console.log(`[ok] ${project}/${env} — layer_download_auth 없음 (건너뜀)`);
      return;
    }

    const hasAuthDetail = await columnExists(client, 'auth_detail');
    if (!hasAuthDetail) {
      console.log(`[ok] ${project}/${env} — auth_detail 컬럼 없음 (레거시, 건너뜀)`);
      return;
    }

    const hasAuthType = await columnExists(client, 'auth_type');
    // auth_type 없으면 team 필터 없이 detail만 정리 (구 스키마·미마이그레이션)
    const whereTeam = hasAuthType
      ? `lda2.auth_type = 'team' AND lda2.auth_detail IS NOT NULL`
      : `lda2.auth_detail IS NOT NULL`;

    const before = await client.query<{ n: string }>(
      `SELECT count(*)::text AS n FROM public.layer_download_auth lda2
       WHERE ${whereTeam}`
    );
    const teamWithDetail = Number(before.rows[0]?.n ?? 0);

    const cleanupSql = `
UPDATE public.layer_download_auth lda
SET auth_detail = sub.kept
FROM (
  SELECT lda2.table_schema, lda2.table_name,
    (
      SELECT CASE WHEN count(*) = 0 THEN NULL
        ELSE jsonb_agg(to_jsonb(t.elem) #>> '{}') END
      FROM jsonb_array_elements_text(lda2.auth_detail) AS t(elem)
      WHERE NOT EXISTS (
        SELECT 1 FROM public.usr u WHERE u.usr_id = t.elem
      )
      AND t.elem NOT IN ('관리자', '개발자')
    ) AS kept
  FROM public.layer_download_auth lda2
  WHERE ${whereTeam}
) sub
WHERE lda.table_schema = sub.table_schema
  AND lda.table_name = sub.table_name
`;

    const upd = await client.query(cleanupSql);
    await client.query(COMMENT_SQL);

    const afterUsrish = await client.query<{ n: string }>(`
      SELECT count(*)::text AS n
      FROM public.layer_download_auth lda
      CROSS JOIN LATERAL jsonb_array_elements_text(lda.auth_detail) AS t(elem)
      WHERE lda.auth_detail IS NOT NULL
        AND EXISTS (SELECT 1 FROM public.usr u WHERE u.usr_id = t.elem)
    `);

    console.log(
      `[ok] ${project}/${env} — detail대상 ${teamWithDetail}행, UPDATE ${upd.rowCount ?? 0}행, 잔여 usr_id 원소 ${afterUsrish.rows[0]?.n ?? '0'}${hasAuthType ? '' : ' (auth_type 미적용)'}`
    );
  } catch (e) {
    console.error(
      `[fail] ${project}/${env} —`,
      e instanceof Error ? e.message : e
    );
  } finally {
    await client.end().catch(() => {});
  }
}

async function main() {
  const argProject = process.argv[2]?.trim();
  const argEnv = process.argv[3]?.trim();

  if (argProject && argEnv) {
    await cleanupOne(argProject, argEnv);
    return;
  }

  const projects = listProjects();
  console.log(
    `[cleanup-layer-download-auth-detail-ug] projects=${projects.length} envs=${ENVS.join(',')}`
  );
  for (const project of projects) {
    for (const env of ENVS) {
      await cleanupOne(project, env);
    }
  }
}

main().catch((e) => {
  console.error('[cleanup-layer-download-auth-detail-ug] failed', e);
  process.exit(1);
});
