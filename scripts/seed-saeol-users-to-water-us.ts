/**
 * ggnr(saeol."5070000SOI062") → water_us usr 일괄 등록.
 * - 아이디: logon_id
 * - 이름: usr_nm
 * - 부서/팀: real_use_dep_nm / blg_team_nm
 * - 비밀번호: 사용자명을 영문 자판으로 친 값 (신규만)
 * - posit_nm = '팀장' → 공통권한 «팀장» + usr_is_manager
 *
 * 사용: npx tsx scripts/seed-saeol-users-to-water-us.ts [dev]
 */
import pg from 'pg';
import bcrypt from 'bcrypt';
import { hangulNameToQwerty } from '../src/lib/auth/hangulQwerty';
import { loadProjectEnv } from './load-project-env';

const SALT_ROUNDS = 10;
const PERM_NAME = '팀장';
const SOURCE = {
  host: '192.168.127.32',
  port: 5432,
  database: 'ggnr',
  user: 'postgres',
  password: 'postgres',
} as const;

type SaeolRow = {
  logon_id: string;
  usr_nm: string;
  real_use_dep_nm: string;
  blg_team_nm: string | null;
  posit_nm: string | null;
  telno: string | null;
  email_addr: string | null;
};

function trim(v: unknown): string {
  return String(v ?? '').trim();
}

/** blg_team_nm 원문. 빈 값만 부서명으로 대체(ut_name NOT NULL). */
function resolveUtName(dep: string, teamRaw: string): string {
  const team = trim(teamRaw);
  if (team) return team;
  return dep || '미지정';
}

async function ensureTeamLeaderPerm(client: pg.Client): Promise<number> {
  const existing = await client.query(
    `SELECT perm_key FROM perm WHERE perm_name = $1 LIMIT 1`,
    [PERM_NAME]
  );
  if (existing.rowCount) return Number(existing.rows[0].perm_key);
  const inserted = await client.query(
    `INSERT INTO perm (perm_name, perm_is_hidden, perm_etc)
     VALUES ($1, false, $2)
     RETURNING perm_key`,
    [PERM_NAME, '부서 팀장 — 사용자관리 공통 권한·데이터 요청 승인']
  );
  return Number(inserted.rows[0].perm_key);
}

async function main() {
  const type = (process.argv[2] ?? 'dev').trim() || 'dev';
  loadProjectEnv('water_us', type);

  const host = process.env.DATABASE_HOST;
  const port = process.env.DATABASE_PORT ? parseInt(process.env.DATABASE_PORT, 10) : 5432;
  const database = process.env.DATABASE_NAME;
  const user = process.env.DATABASE_USER;
  const password = process.env.DATABASE_PASSWORD;
  if (!host || !database || !user) {
    throw new Error(`water_us [${type}] DATABASE_* 가 없습니다.`);
  }

  const src = new pg.Client({ ...SOURCE, connectionTimeoutMillis: 20000 });
  await src.connect();
  let rows: SaeolRow[];
  try {
    const q = await src.query<SaeolRow>(
      `SELECT logon_id, usr_nm, real_use_dep_nm, blg_team_nm, posit_nm, telno, email_addr
       FROM saeol."5070000SOI062"
       WHERE btrim(coalesce(logon_id, '')) <> ''
         AND btrim(coalesce(usr_nm, '')) <> ''
         AND btrim(coalesce(real_use_dep_nm, '')) <> ''
       ORDER BY logon_id`
    );
    rows = q.rows;
  } finally {
    await src.end();
  }

  console.log(`[source] ggnr saeol."5070000SOI062" rows=${rows.length}`);

  const deps = [...new Set(rows.map((r) => trim(r.real_use_dep_nm)))].sort();
  // ut_name(=blg_team_nm 원문) → 대표 ug (동일 팀명이 여러 부서면 인원 많은 부서)
  const teamDepCount = new Map<string, Map<string, number>>();
  for (const r of rows) {
    const dep = trim(r.real_use_dep_nm);
    const utName = resolveUtName(dep, trim(r.blg_team_nm));
    if (!teamDepCount.has(utName)) teamDepCount.set(utName, new Map());
    const m = teamDepCount.get(utName)!;
    m.set(dep, (m.get(dep) ?? 0) + 1);
  }
  const teams = new Map<string, string>();
  for (const [utName, depMap] of teamDepCount) {
    let best = '';
    let bestN = -1;
    for (const [dep, n] of [...depMap.entries()].sort((a, b) => a[0].localeCompare(b[0], 'ko'))) {
      if (n > bestN) {
        bestN = n;
        best = dep;
      }
    }
    teams.set(utName, best);
  }

  const dst = new pg.Client({
    host,
    port,
    database,
    user,
    password,
    connectionTimeoutMillis: 20000,
  });
  await dst.connect();

  let inserted = 0;
  let updated = 0;
  let leaders = 0;
  let skipped = 0;

  try {
    await dst.query('BEGIN');
    const permKey = await ensureTeamLeaderPerm(dst);

    for (const dep of deps) {
      await dst.query(
        `INSERT INTO ug (ug_name, ug_is_del, ug_is_hidden)
         VALUES ($1, false, false)
         ON CONFLICT (ug_name) DO UPDATE SET ug_is_del = false, ug_is_hidden = false`,
        [dep]
      );
    }

    for (const [utName, ugName] of teams) {
      await dst.query(
        `INSERT INTO ut (ut_name, ug_name, ut_is_del, ut_is_hidden)
         VALUES ($1, $2, false, false)
         ON CONFLICT (ut_name) DO UPDATE SET
           ug_name = EXCLUDED.ug_name,
           ut_is_del = false,
           ut_is_hidden = false`,
        [utName, ugName]
      );
    }

    for (const r of rows) {
      const usrId = trim(r.logon_id);
      const usrName = trim(r.usr_nm);
      const ugName = trim(r.real_use_dep_nm);
      const utName = resolveUtName(ugName, trim(r.blg_team_nm));
      const isLeader = trim(r.posit_nm) === '팀장';
      const tel = trim(r.telno) || null;
      const mail = trim(r.email_addr) || null;

      if (!usrId || !usrName || !ugName || !utName) {
        skipped += 1;
        continue;
      }

      const existing = await dst.query(
        `SELECT usr_id FROM usr WHERE usr_id = $1`,
        [usrId]
      );

      if (!existing.rowCount) {
        const tempPwd = hangulNameToQwerty(usrName);
        if (tempPwd.length < 4) {
          console.warn(`[skip] pwd too short id=${usrId} name=${usrName} pwd=${tempPwd}`);
          skipped += 1;
          continue;
        }
        const hash = await bcrypt.hash(tempPwd, SALT_ROUNDS);
        await dst.query(
          `INSERT INTO usr (
             usr_id, ug_name, ut_name, usr_name, usr_pwd,
             usr_tel, usr_mail, usr_is_manager, usr_is_so,
             usr_is_del, usr_is_hidden, usr_ok_time, usr_login_fail_cnt, usr_pwd_skip
           ) VALUES (
             $1, $2, $3, $4, $5,
             $6, $7, $8, true,
             false, false, NOW(), 0, false
           )`,
          [usrId, ugName, utName, usrName, hash, tel, mail, isLeader]
        );
        inserted += 1;
      } else {
        await dst.query(
          `UPDATE usr SET
             ug_name = $2,
             ut_name = $3,
             usr_name = $4,
             usr_tel = COALESCE($5, usr_tel),
             usr_mail = COALESCE($6, usr_mail),
             usr_is_manager = $7,
             usr_is_so = true,
             usr_is_del = false,
             usr_is_hidden = false,
             usr_ok_time = COALESCE(usr_ok_time, NOW()),
             usr_cancle_time = NULL,
             usr_reject_reason = NULL
           WHERE usr_id = $1`,
          [usrId, ugName, utName, usrName, tel, mail, isLeader]
        );
        updated += 1;
      }

      if (isLeader) {
        const hasPerm = await dst.query(
          `SELECT 1 FROM up_map WHERE usr_id = $1 AND perm_key = $2 LIMIT 1`,
          [usrId, permKey]
        );
        if (!hasPerm.rowCount) {
          await dst.query(`INSERT INTO up_map (usr_id, perm_key) VALUES ($1, $2)`, [
            usrId,
            permKey,
          ]);
        }
        leaders += 1;
      } else {
        await dst.query(`DELETE FROM up_map WHERE usr_id = $1 AND perm_key = $2`, [
          usrId,
          permKey,
        ]);
      }
    }

    await dst.query('COMMIT');
    console.log(
      `[done] water_us [${type}] ${host}:${port}/${database} — 추가 ${inserted}, 갱신 ${updated}, 팀장 ${leaders}, 스킵 ${skipped}, 부서 ${deps.length}, 팀 ${teams.size}`
    );
  } catch (e) {
    await dst.query('ROLLBACK').catch(() => undefined);
    throw e;
  } finally {
    await dst.end();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
