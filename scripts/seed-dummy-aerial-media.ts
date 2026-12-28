/**
 * 사진·동영상(drone) 화면 확인용 더미 작업단위·파일 시드
 * 사용:
 *   GGNR_PROJECT=uav_us npx tsx scripts/seed-dummy-aerial-media.ts          # 100건 추가
 *   GGNR_PROJECT=uav_us npx tsx scripts/seed-dummy-aerial-media.ts 50       # 건수 지정
 *   GGNR_PROJECT=uav_us npx tsx scripts/seed-dummy-aerial-media.ts delete   # 더미만 삭제
 * 더미 식별: work_unit.wu_create_user = 'dummy_seed' (파일은 디스크에 없음 — 미리보기 불가)
 */
import { Pool } from 'pg';
import { getProjectEnvVars } from './load-project-env';

const DUMMY_USER = 'dummy_seed';
/** 울산 동구 기존 사진 인근 (EPSG:5181) */
const CENTER_X = 420800;
const CENTER_Y = 223150;

const PURPOSES = ['시설물 점검', '공사 전 현황', '준공 확인', '민원 현장 확인', '순찰 촬영', '재해 상황 확인'];
const PLACES = ['방어진', '일산', '대왕암', '화정', '전하', '서부', '동부', '남목', '슬도', '주전'];
const AUTHORS = ['김철수', '이영희', '박민수', '정수진', '최도윤'];

function rnd(min: number, max: number): number {
  return min + Math.random() * (max - min);
}
function pick<T>(arr: T[]): T {
  return arr[Math.floor(Math.random() * arr.length)];
}
function pad(n: number, w = 2): string {
  return String(n).padStart(w, '0');
}
function ymd(d: Date): string {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function makePool(): Pool {
  const project = (process.env.GGNR_PROJECT ?? 'uav_us').trim() || 'uav_us';
  const env = (process.env.GGNR_ENV ?? 'dev').trim() || 'dev';
  const v = getProjectEnvVars(project, env);
  return new Pool({
    host: v.DATABASE_HOST,
    port: Number(v.DATABASE_PORT || 5432),
    database: v.DATABASE_NAME,
    user: v.DATABASE_USER,
    password: v.DATABASE_PASSWORD,
    max: 2,
  });
}

async function deleteDummy(pool: Pool): Promise<void> {
  const f = await pool.query(
    `DELETE FROM layer.file_unit WHERE wu_key IN (SELECT wu_key FROM layer.work_unit WHERE wu_create_user = $1)`,
    [DUMMY_USER]
  );
  const w = await pool.query(`DELETE FROM layer.work_unit WHERE wu_create_user = $1`, [DUMMY_USER]);
  console.log(`삭제: work_unit ${w.rowCount}건, file_unit ${f.rowCount}건`);
}

async function seed(pool: Pool, count: number): Promise<void> {
  const client = await pool.connect();
  let files = 0;
  try {
    await client.query('BEGIN');
    for (let i = 1; i <= count; i++) {
      const created = new Date(Date.now() - Math.floor(rnd(0, 180)) * 86400000);
      const day = ymd(created);
      const place = pick(PLACES);
      const folderName = `${day.replace(/-/g, '')}_더미_${pad(i, 3)}`;
      const workName = `[더미] ${place} ${pick(PURPOSES)} ${pad(i, 3)}`;
      const wu = await client.query(
        `INSERT INTO layer.work_unit
          (work_name, kind, folder_name, work_date, work_purpose, author, photographer, memo,
           wu_is_del, wu_create_date, wu_create_user)
         VALUES ($1,'drone',$2,$3,$4,$5,$6,'더미데이터',false,$7,$8)
         RETURNING wu_key`,
        [workName, folderName, day, pick(PURPOSES), pick(AUTHORS), pick(AUTHORS), created.toISOString(), DUMMY_USER]
      );
      const wuKey = wu.rows[0].wu_key as number;

      const ux = CENTER_X + rnd(-4000, 4000);
      const uy = CENTER_Y + rnd(-4000, 4000);
      const imgCount = 1 + Math.floor(Math.random() * 4);
      const vidCount = Math.random() < 0.5 ? 1 + Math.floor(Math.random() * 2) : 0;

      for (let k = 1; k <= imgCount; k++) {
        const x = ux + rnd(-150, 150);
        const y = uy + rnd(-150, 150);
        const name = `DJI_${day.replace(/-/g, '')}_${pad(i, 3)}${pad(k, 2)}.JPG`;
        await client.query(
          `INSERT INTO layer.file_unit
            (wu_key, file_name, relative_path, media_type, file_size, x_5181, y_5181, geom,
             fu_is_del, fu_create_date, fu_create_user)
           VALUES ($1,$2,$3,'image',$4,$5,$6,ST_SetSRID(ST_MakePoint($5,$6),5181),false,$7,$8)`,
          [
            wuKey,
            name,
            `aerial/drone/${folderName}/${name}`,
            Math.floor(rnd(2_000_000, 9_000_000)),
            x,
            y,
            created.toISOString(),
            DUMMY_USER,
          ]
        );
        files++;
      }
      for (let k = 1; k <= vidCount; k++) {
        const pts: [number, number][] = [];
        let px = ux + rnd(-150, 150);
        let py = uy + rnd(-150, 150);
        const n = 4 + Math.floor(Math.random() * 5);
        for (let p = 0; p < n; p++) {
          pts.push([px, py]);
          px += rnd(-120, 120);
          py += rnd(-120, 120);
        }
        const wkt = `MULTIPOINT(${pts.map(([a, b]) => `${a} ${b}`).join(',')})`;
        const name = `DJI_${day.replace(/-/g, '')}_${pad(i, 3)}V${pad(k, 2)}.MP4`;
        await client.query(
          `INSERT INTO layer.file_unit
            (wu_key, file_name, relative_path, media_type, file_size, x_5181, y_5181, geom,
             fu_is_del, fu_create_date, fu_create_user)
           VALUES ($1,$2,$3,'video',$4,$5,$6,ST_GeomFromText($7,5181),false,$8,$9)`,
          [
            wuKey,
            name,
            `aerial/drone/${folderName}/${name}`,
            Math.floor(rnd(40_000_000, 400_000_000)),
            pts[0][0],
            pts[0][1],
            wkt,
            created.toISOString(),
            DUMMY_USER,
          ]
        );
        files++;
      }
    }
    await client.query('COMMIT');
    console.log(`추가: work_unit ${count}건, file_unit ${files}건`);
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  } finally {
    client.release();
  }
}

async function main(): Promise<void> {
  const arg = (process.argv[2] ?? '').trim();
  const pool = makePool();
  try {
    if (arg === 'delete') await deleteDummy(pool);
    else {
      const n = arg ? Number(arg) : 100;
      if (!Number.isFinite(n) || n < 1 || n > 2000) throw new Error('건수는 1~2000');
      await seed(pool, n);
    }
  } finally {
    await pool.end();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
