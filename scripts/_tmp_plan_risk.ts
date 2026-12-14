import pg from 'pg'
import { loadProjectEnv } from './load-project-env'
loadProjectEnv('ggnr_sy', 'dev')

async function main() {
  const c = new pg.Client({
    host: process.env.DATABASE_HOST,
    port: Number(process.env.DATABASE_PORT),
    database: process.env.DATABASE_NAME,
    user: process.env.DATABASE_USER,
    password: process.env.DATABASE_PASSWORD,
  })
  await c.connect()
  const r = await c.query(`
    WITH fac AS (
      SELECT sisul_name, candidate, type FROM (
        SELECT sisul_name, candidate, '세천'::text AS type FROM layer.spf_creek
        UNION ALL SELECT sisul_name, candidate, '소교량' FROM layer.spf_bridge
        UNION ALL SELECT sisul_name, candidate, '취입보' FROM layer.spf_intake
        UNION ALL SELECT sisul_name, candidate, '마을진입로' FROM layer.spf_village
        UNION ALL SELECT sisul_name, candidate, '농로' FROM layer.spf_farm
        UNION ALL SELECT sisul_name, candidate, '낙차공' FROM layer.spf_drop
      ) u
    )
    SELECT
      CASE WHEN p.sisul_fac_name IS NOT NULL THEN '소교량_통합' ELSE COALESCE(f.type,'미연결') END AS kind,
      COALESCE(f.candidate, '(시설없음)') AS candidate,
      count(*)::int AS n
    FROM layer.spf_plan_fac p
    LEFT JOIN fac f ON f.sisul_name = p.sisul_name
    WHERE p.sisul_fac_name IS NULL
    GROUP BY 1, 2
    ORDER BY 1, 2
  `)
  console.log('non_group_by_candidate', r.rows)

  const g = await c.query(`
    SELECT count(*)::int AS groups,
           sum(cardinality(string_to_array(sisul_list,',')))::int AS list_total
    FROM layer.spf_plan_fac WHERE sisul_fac_name IS NOT NULL
  `)
  console.log('groups_before', g.rows[0])
  await c.end()
}
main().catch((e) => {
  console.error(e)
  process.exit(1)
})
