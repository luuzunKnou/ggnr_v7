/**
 * 중기계획 — 통합시설물 컬럼 반영 + 격리된 소교량 통합 62건 복원.
 * 통합 행: sisul_name NULL, sisul_fac_name=○○리_소교량_통합,
 * sisul_list=해당 리 소교량 시설명 쉼표 목록(spf_bridge, import 스크립트와 동일 규칙).
 *
 *   npx tsx scripts/apply-spf-plan-bridge-group.ts --project ggnr_sy --env dev
 *   npx tsx scripts/apply-spf-plan-bridge-group.ts --project ggnr_sy --env dev --apply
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
  console.log(`[plan-bridge] ${process.env.DATABASE_HOST}:${process.env.DATABASE_PORT}/${process.env.DATABASE_NAME} apply=${apply}`)

  await client.query('BEGIN')
  try {
    await client.query(`ALTER TABLE layer.spf_plan_fac ADD COLUMN IF NOT EXISTS sisul_fac_name text`)
    await client.query(`ALTER TABLE layer.spf_plan_fac ADD COLUMN IF NOT EXISTS sisul_list text`)
    await client.query(`ALTER TABLE layer.spf_plan_fac ALTER COLUMN sisul_name DROP NOT NULL`)
    await client.query(`COMMENT ON COLUMN layer.spf_plan_fac.sisul_fac_name IS '통합시설물명'`)
    await client.query(`COMMENT ON COLUMN layer.spf_plan_fac.sisul_list IS '통합시설물 목록(시설명 쉼표 구분)'`)
    await client.query(`
      CREATE UNIQUE INDEX IF NOT EXISTS spf_plan_fac_fac_period_key
      ON layer.spf_plan_fac (sisul_fac_name, start_year, end_year)
      WHERE NULLIF(btrim(sisul_fac_name), '') IS NOT NULL
    `)
    await client.query(`CREATE INDEX IF NOT EXISTS spf_plan_fac_fac_idx ON layer.spf_plan_fac (sisul_fac_name)`)

    /** 리명 → «위험» 소교량 시설명만 (중기계획은 위험시설만) */
    const bridges = await client.query<{ sisul_name: string }>(
      `SELECT sisul_name FROM layer.spf_bridge
       WHERE candidate = '위험'
         AND NULLIF(btrim(sisul_name), '') IS NOT NULL`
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

    const legacyExists = await client.query<{ t: string | null }>(
      `SELECT to_regclass('layer.spf_plan_fac_bridge_group_legacy')::text AS t`
    )
    if (!legacyExists.rows[0]?.t) {
      console.log('[plan-bridge] legacy table missing — columns only')
    } else {
      const legacy = await client.query<{
        group_name: string
        start_year: number
        end_year: number
        final_rank: number | null
        workload_m: number | null
        cost_mil: number | null
        done_rate: number | null
        after5_qty: number | null
        after5_cost_mil: number | null
        y1_qty: number | null
        y1_cost_mil: number | null
        y2_qty: number | null
        y2_cost_mil: number | null
        y3_qty: number | null
        y3_cost_mil: number | null
        y4_qty: number | null
        y4_cost_mil: number | null
        y5_qty: number | null
        y5_cost_mil: number | null
        effect_people: string | null
        effect_farm_ha: string | null
        effect_building: string | null
      }>(
        `
        SELECT DISTINCT ON (group_name, start_year, end_year)
          group_name, start_year, end_year, final_rank,
          workload_m, cost_mil, done_rate,
          after5_qty, after5_cost_mil,
          y1_qty, y1_cost_mil, y2_qty, y2_cost_mil, y3_qty, y3_cost_mil,
          y4_qty, y4_cost_mil, y5_qty, y5_cost_mil,
          effect_people, effect_farm_ha, effect_building
        FROM layer.spf_plan_fac_bridge_group_legacy
        WHERE NULLIF(btrim(group_name), '') IS NOT NULL
        ORDER BY group_name, start_year, end_year, id
        `
      )
      console.log(`[plan-bridge] legacy unique groups=${legacy.rows.length}`)

      let inserted = 0
      let updated = 0
      let skipped = 0
      for (const row of legacy.rows) {
        const groupName = String(row.group_name).trim()
        const ri = groupName.endsWith('_소교량_통합')
          ? groupName.slice(0, -'_소교량_통합'.length)
          : groupName.split('_')[0] ?? ''
        const list = (byRi.get(ri) ?? []).join(',')
        const existing = await client.query<{ id: string; sisul_list: string | null }>(
          `SELECT id::text AS id, sisul_list FROM layer.spf_plan_fac
           WHERE sisul_fac_name = $1 AND start_year = $2 AND end_year = $3`,
          [groupName, row.start_year, row.end_year]
        )
        if (existing.rows[0]) {
          await client.query(
            `UPDATE layer.spf_plan_fac SET
               sisul_name = NULL,
               sisul_list = CASE
                 WHEN NULLIF(btrim(sisul_list), '') IS NULL OR btrim(sisul_list) = '' THEN $2
                 ELSE sisul_list
               END
             WHERE id = $1`,
            [Number(existing.rows[0].id), list || null]
          )
          updated += 1
          continue
        }
        if (!list) {
          console.warn(`[plan-bridge] empty list for ${groupName} (ri=${ri}) — insert anyway`)
        }
        await client.query(
          `INSERT INTO layer.spf_plan_fac (
             sisul_name, start_year, end_year, final_rank,
             workload_m, cost_mil, done_rate,
             after5_qty, after5_cost_mil,
             y1_qty, y1_cost_mil, y2_qty, y2_cost_mil, y3_qty, y3_cost_mil,
             y4_qty, y4_cost_mil, y5_qty, y5_cost_mil,
             effect_pp, effect_farm_ha, effect_building,
             sisul_fac_name, sisul_list
           ) VALUES (
             NULL, $1, $2, $3,
             $4, $5, $6,
             $7, $8,
             $9, $10, $11, $12, $13, $14,
             $15, $16, $17, $18,
             $19, $20, $21,
             $22, $23
           )`,
          [
            row.start_year,
            row.end_year,
            row.final_rank,
            row.workload_m,
            row.cost_mil,
            row.done_rate,
            row.after5_qty,
            row.after5_cost_mil,
            row.y1_qty,
            row.y1_cost_mil,
            row.y2_qty,
            row.y2_cost_mil,
            row.y3_qty,
            row.y3_cost_mil,
            row.y4_qty,
            row.y4_cost_mil,
            row.y5_qty,
            row.y5_cost_mil,
            row.effect_people,
            row.effect_farm_ha,
            row.effect_building,
            groupName,
            list || null,
          ]
        )
        inserted += 1
      }
      console.log(`[plan-bridge] inserted=${inserted} updated=${updated} skipped=${skipped}`)
    }

    const check = await client.query<{
      total: number
      groups: number
      empty_name_groups: number
      with_list: number
    }>(
      `
      SELECT
        count(*)::int AS total,
        count(*) FILTER (WHERE NULLIF(btrim(sisul_fac_name), '') IS NOT NULL)::int AS groups,
        count(*) FILTER (
          WHERE NULLIF(btrim(sisul_fac_name), '') IS NOT NULL
            AND NULLIF(btrim(sisul_name), '') IS NULL
        )::int AS empty_name_groups,
        count(*) FILTER (WHERE NULLIF(btrim(sisul_list), '') IS NOT NULL)::int AS with_list
      FROM layer.spf_plan_fac
      `
    )
    console.log('[plan-bridge] check', check.rows[0])
    const sample = await client.query(
      `SELECT id, sisul_name, sisul_fac_name, left(sisul_list, 80) AS sisul_list, final_rank, cost_mil
       FROM layer.spf_plan_fac
       WHERE sisul_fac_name IS NOT NULL
       ORDER BY sisul_fac_name
       LIMIT 5`
    )
    console.log('[plan-bridge] sample', sample.rows)

    if (apply) {
      await client.query('COMMIT')
      console.log('[plan-bridge] COMMIT')
    } else {
      await client.query('ROLLBACK')
      console.log('[plan-bridge] ROLLBACK (pass --apply to commit)')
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
