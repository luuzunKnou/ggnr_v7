/**
 * 진단용 샘플에 쓸 «실제 필지» 목록을 개발 DB 에서 읽어 real_parcels.json 으로 저장한다.
 * DB 는 읽기 전용 트랜잭션으로만 연다 (아무것도 쓰지 않음).
 *
 * 실행(저장소 루트): npx tsx testdata/myMap/export_real_parcels.ts --project water_us --env dev [--count 3000]
 */
import fs from 'fs';
import path from 'path';
import pg from 'pg';
import { loadProjectEnv } from '../../scripts/load-project-env';

const argv = (f: string, d: string) => {
  const i = process.argv.indexOf(f);
  return i < 0 ? d : process.argv[i + 1]!;
};
loadProjectEnv(argv('--project', 'water_us'), argv('--env', 'dev'));
const COUNT = Math.max(100, Math.min(20000, Number(argv('--count', '3000')) || 3000));
const OUT = path.join(__dirname, 'real_parcels.json');

(async () => {
  const c = new pg.Client(
    process.env.DATABASE_HOST && process.env.DATABASE_NAME
      ? {
          host: process.env.DATABASE_HOST,
          port: Number(process.env.DATABASE_PORT) || undefined,
          database: process.env.DATABASE_NAME,
          user: process.env.DATABASE_USER,
          password: process.env.DATABASE_PASSWORD,
        }
      : { connectionString: process.env.DATABASE_URL }
  );
  await c.connect();
  try {
    await c.query('BEGIN READ ONLY');
    await c.query("SET LOCAL statement_timeout = '60s'");
    // 리 코드(10자리)로 읍면·리 이름을 붙이고, 본번 0(도로·구거 등 가지번) 은 뺀다
    const res = await c.query(
      `WITH p AS (
         SELECT pnu FROM public_layer.jijuk
          WHERE length(pnu) = 19 AND substr(pnu, 12, 4) <> '0000' AND geom IS NOT NULL
          ORDER BY random() LIMIT $1
       )
       SELECT p.pnu, e.emd_nm AS emd, r.ri_nm AS ri,
              ST_X(ST_Transform(ST_PointOnSurface(j.geom), 4326)) AS lon,
              ST_Y(ST_Transform(ST_PointOnSurface(j.geom), 4326)) AS lat
         FROM p
         JOIN public_layer.jijuk j ON j.pnu = p.pnu
         JOIN public_layer.ri r ON r.ri_cd = substr(p.pnu, 1, 10)
         JOIN public_layer.emd e ON e.emd_cd = substr(p.pnu, 1, 8)`,
      [COUNT]
    );
    const seen = new Set<string>();
    const rows = (res.rows as Array<{ pnu: string; emd: string; ri: string; lon: number; lat: number }>).filter((r) => {
      if (seen.has(r.pnu)) return false;
      seen.add(r.pnu);
      return true;
    });
    const parcels = rows.map((r) => ({
      pnu: r.pnu,
      emd: String(r.emd).trim(),
      ri: String(r.ri).trim(),
      san: r.pnu[10] === '2',
      bon: Number(r.pnu.slice(11, 15)),
      bu: Number(r.pnu.slice(15, 19)),
      /** 필지 내부 점 (경위도) */
      lon: Number(Number(r.lon).toFixed(6)),
      lat: Number(Number(r.lat).toFixed(6)),
    }));
    fs.writeFileSync(OUT, JSON.stringify(parcels), 'utf8');
    console.log(`saved ${parcels.length} parcels → ${OUT}`);
  } finally {
    await c.query('ROLLBACK').catch(() => {});
    await c.end();
  }
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
