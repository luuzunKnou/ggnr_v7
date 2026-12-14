/**
 * 중기계획 소교량 통합행 sisul_list → 해당 리 «위험» 소교량만.
 * 개별 소교량 정비계획 행(관리 등) 제거.
 *
 *   npx tsx scripts/fix-spf-plan-sisul-list-risk.ts --project ggnr_sy --env dev --apply
 */
import pg from 'pg'
import { loadProjectEnv } from './load-project-env'

function argValue(flag: string): string | undefined {
  const i = process.argv.indexOf(flag)
  return i < 0 ? undefined : process.argv[i + 1]
}
const apply = process.argv.includes('--apply')
loadProjectEnv(argValue('--project') ?? 'ggnr_sy', argValue('--env') ?? 'dev')

async function main() {
  const client = new pg.Client({
    host: process.env.DATABASE_HOST,
    port: Number(process.env.DATABASE_PORT),
    database: process.env.DATABASE_NAME,
    user: process.env.DATABASE_USER,
    password: process.env.DATABASE_PASSWORD,
  })
  await client.connect()
  console.log(`[fix-list] apply=${apply}`)
  await client.query('BEGIN')
  try {
    const bridges = await client.query<{ sisul_name: string }>(
      `SELECT sisul_name FROM layer.spf_bridge
       WHERE candidate = '위험' AND NULLIF(btrim(sisul_name), '') IS NOT NULL`
    )
    const byRi = new Map<string, string[]>()
    for (const b of bridges.rows) {
      const name = String(b.sisul_name).trim()
      const ri = name.split('_')[0]?.trim() ?? ''
      if (!ri) continue
      const list = byRi.get(ri) ?? []
      if (!list.includes(name)) list.push(name)
      byRi.set(ri, list)
    }
    for (const [, list] of byRi) list.sort((a, b) => a.localeCompare(b, 'ko'))

    const groups = await client.query<{ id: string; sisul_fac_name: string; sisul_list: string | null }>(
      `SELECT id::text AS id, sisul_fac_name, sisul_list
       FROM layer.spf_plan_fac
       WHERE NULLIF(btrim(sisul_fac_name), '') IS NOT NULL`
    )
    let updated = 0
    for (const g of groups.rows) {
      const fac = String(g.sisul_fac_name).trim()
      const ri = fac.endsWith('_소교량_통합') ? fac.slice(0, -'_소교량_통합'.length) : fac.split('_')[0] ?? ''
      const next = (byRi.get(ri) ?? []).join(',')
      const before = String(g.sisul_list ?? '')
      if (before === next) continue
      await client.query(
        `UPDATE layer.spf_plan_fac SET sisul_name = NULL, sisul_list = $2 WHERE id = $1`,
        [Number(g.id), next || null]
      )
      updated += 1
      console.log(`  ${fac}: ${before.split(',').filter(Boolean).length} → ${next ? next.split(',').length : 0}`)
    }

    const delIndiv = await client.query(
      `DELETE FROM layer.spf_plan_fac p
       WHERE p.sisul_fac_name IS NULL
         AND p.sisul_name LIKE '%\\_소교량\\_%' ESCAPE '\\'
         AND p.sisul_name NOT LIKE '%\\_소교량\\_통합' ESCAPE '\\'
       RETURNING sisul_name`
    )
    console.log(`[fix-list] updated_groups=${updated} deleted_indiv_bridge=${delIndiv.rowCount}`, delIndiv.rows)

    const check = await client.query(`
      SELECT sisul_fac_name, cardinality(string_to_array(sisul_list,',')) AS n
      FROM layer.spf_plan_fac
      WHERE sisul_fac_name IN ('부구리_소교량_통합','덕인리_소교량_통합')
      ORDER BY 1
    `)
    console.log('[fix-list] sample', check.rows)

    if (apply) {
      await client.query('COMMIT')
      console.log('[fix-list] COMMIT')
    } else {
      await client.query('ROLLBACK')
      console.log('[fix-list] ROLLBACK (pass --apply)')
    }
  } catch (e) {
    await client.query('ROLLBACK').catch(() => undefined)
    throw e
  } finally {
    await client.end()
  }
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
