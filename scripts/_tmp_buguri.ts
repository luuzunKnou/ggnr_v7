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
  const p = await c.query(
    `SELECT id, sisul_name, sisul_fac_name, sisul_list, final_rank, cost_mil
     FROM layer.spf_plan_fac WHERE sisul_fac_name LIKE '부구리%'`
  )
  console.log('plan', p.rows)
  for (const r of p.rows) {
    const list = String(r.sisul_list ?? '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
    console.log('list_n', list.length, list.slice(0, 5), '...', list.slice(-3))
  }
  const b = await c.query(`
    SELECT candidate, count(*)::int n
    FROM layer.spf_bridge
    WHERE sisul_name LIKE '부구리\\_소교량\\_%' ESCAPE '\\'
    GROUP BY 1 ORDER BY 1
  `)
  console.log('bridge_by_candidate', b.rows)
  const risk = await c.query(`
    SELECT sisul_name FROM layer.spf_bridge
    WHERE sisul_name LIKE '부구리\\_소교량\\_%' ESCAPE '\\'
      AND candidate = '위험'
    ORDER BY 1
  `)
  console.log('risk_n', risk.rows.length, risk.rows.map((x) => x.sisul_name))

  const allGroups = await c.query(`
    SELECT sisul_fac_name,
           cardinality(string_to_array(sisul_list,',')) AS list_n,
           (
             SELECT count(*)::int FROM layer.spf_bridge b
             WHERE b.sisul_name LIKE split_part(p.sisul_fac_name,'_',1) || '\\_소교량\\_%' ESCAPE '\\'
               AND b.candidate = '위험'
           ) AS risk_n,
           (
             SELECT count(*)::int FROM layer.spf_bridge b
             WHERE b.sisul_name LIKE split_part(p.sisul_fac_name,'_',1) || '\\_소교량\\_%' ESCAPE '\\'
           ) AS all_n
    FROM layer.spf_plan_fac p
    WHERE sisul_fac_name IS NOT NULL
    ORDER BY list_n DESC
    LIMIT 15
  `)
  console.log('top_groups', allGroups.rows)
  await c.end()
}
main().catch((e) => {
  console.error(e)
  process.exit(1)
})
