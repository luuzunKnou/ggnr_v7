/**
 * 보고서 «연차별 투자계획»(40~48쪽) → layer.spf_plan_fac 단일 테이블.
 * 소교량 통합행은 개별 소교량마다 같은 수치·통합시설명으로 복제 적재.
 * spf_plan / spf_bridge_group 은 쓰지 않는다.
 *
 *   npx tsx scripts/import-spf-plan-fac-from-pdf.ts --project ggnr_sy --env dev
 *   npx tsx scripts/import-spf-plan-fac-from-pdf.ts --project ggnr_sy --env dev --apply
 */
import fs from 'node:fs'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import pg from 'pg'
import { loadProjectEnv } from './load-project-env'

function argValue(flag: string): string | undefined {
  const i = process.argv.indexOf(flag)
  return i < 0 ? undefined : process.argv[i + 1]
}
const apply = process.argv.includes('--apply')
loadProjectEnv(argValue('--project') ?? 'ggnr_sy', argValue('--env') ?? 'dev')

const PDF =
  argValue('--pdf') ??
  path.join(
    process.env.USERPROFILE ?? '',
    '.cursor/projects/c-Users-PC-devstrcat-ggnr-v7/attachments/fc770327-a185-4200-a42e-9caa51f5917d/_4________________________F.pdf'
  )

const START_YEAR = Number(argValue('--start-year') ?? 2026)
const END_YEAR = Number(argValue('--end-year') ?? 2030)

type FacType = '세천' | '마을진입로' | '농로' | '소교량' | '낙차공' | '취입보'

type PlanRow = {
  facType: FacType
  sisulName: string
  costMil: number
  finalRank: number
  y1: number
  y2: number
  y3: number
  y4: number
  y5: number
  after5: number
}

const NAME_RE =
  /([가-힣A-Za-z0-9]+_(?:세천|마을진입로|농로|소교량|낙차공|취입보)_(?:통합|\d+))/

function inferType(name: string, current: FacType | null): FacType {
  if (name.includes('_세천_')) return '세천'
  if (name.includes('_마을진입로_')) return '마을진입로'
  if (name.includes('_농로_')) return '농로'
  if (name.includes('_소교량_')) return '소교량'
  if (name.includes('_낙차공_')) return '낙차공'
  if (name.includes('_취입보_')) return '취입보'
  return current ?? '세천'
}

function parseNums(line: string): number[] {
  return [...line.matchAll(/(\d+(?:,\d+)?)/g)].map((m) => Number(String(m[1]).replace(/,/g, '')))
}

/** 레이아웃 유지 — 시설명과 사업비·순위가 같은 줄에 붙는다 */
function extractPdfText(pdfPath: string): string {
  return execFileSync('pdftotext', ['-enc', 'UTF-8', '-layout', '-f', '40', '-l', '48', pdfPath, '-'], {
    encoding: 'utf8',
    maxBuffer: 8 * 1024 * 1024,
  })
}

function toPlanRow(name: string, nums: number[], currentType: FacType | null): PlanRow {
  const rest = nums.slice(2)
  while (rest.length < 6) rest.push(0)
  const [y1, y2, y3, y4, y5, after5] = rest
  return {
    facType: inferType(name, currentType),
    sisulName: name,
    costMil: nums[0] ?? 0,
    finalRank: nums[1] ?? 0,
    y1: y1 ?? 0,
    y2: y2 ?? 0,
    y3: y3 ?? 0,
    y4: y4 ?? 0,
    y5: y5 ?? 0,
    after5: after5 ?? 0,
  }
}

/**
 * 레이아웃 표 파싱.
 * - 시설명 줄에 숫자가 있으면 그 줄 사용
 * - 숫자만 있는 줄(떠오른 칸)은 뒤에 오는 «숫자 없는 시설명»에 붙임 (예: 명도리_마을진입로_022 ← 22 65)
 */
function parsePlanRows(text: string): PlanRow[] {
  const lines = text.split(/\r?\n/)
  const out: PlanRow[] = []
  let currentType: FacType | null = null
  let pendingOrphan: number[] | null = null

  for (const raw of lines) {
    const line = raw ?? ''
    if (/마을\s*진입로|마을진입로/.test(line) && !NAME_RE.test(line.replace(/\s+/g, ''))) {
      currentType = '마을진입로'
    } else if (/^[\s]*세천\b/.test(line) && !NAME_RE.test(line.replace(/\s+/g, ''))) {
      currentType = '세천'
    } else if (/^[\s]*농로\b/.test(line) && !NAME_RE.test(line.replace(/\s+/g, ''))) {
      currentType = '농로'
    } else if (/^[\s]*소교량\b/.test(line) && !NAME_RE.test(line.replace(/\s+/g, ''))) {
      currentType = '소교량'
    } else if (/낙차공|보\s*및/.test(line) && !NAME_RE.test(line.replace(/\s+/g, ''))) {
      currentType = '낙차공'
    } else if (/취입보/.test(line) && !NAME_RE.test(line.replace(/\s+/g, ''))) {
      currentType = '취입보'
    }

    const nameMatch = line.match(NAME_RE)
    if (nameMatch) {
      const name = nameMatch[1]!
      currentType = inferType(name, currentType)
      let nums = parseNums(line.slice((nameMatch.index ?? 0) + name.length))
      if (nums.length < 2 && pendingOrphan && pendingOrphan.length >= 2) {
        nums = pendingOrphan
        pendingOrphan = null
      } else if (nums.length >= 2) {
        /* 이름에 숫자가 있으면 떠 있는 숫자는 다음 빈 이름용으로 남긴다 */
      }
      if (nums.length < 2) continue
      out.push(toPlanRow(name, nums, currentType))
      continue
    }

    if (/표\s*4\.|시행계획|사업비|우선순위|^\s*구분|^\s*4\s*-\s*\d+|연차별 투자계획/.test(line)) {
      continue
    }
    const nums = parseNums(line)
    if (nums.length >= 2 && nums.length <= 8) {
      pendingOrphan = nums
    }
  }

  const seen = new Set<string>()
  return out.filter((r) => {
    if (seen.has(r.sisulName)) return false
    seen.add(r.sisulName)
    return true
  })
}

type InsertRow = {
  consCode: string | null
  facType: string
  sisulName: string
  groupName: string | null
  finalRank: number
  costMil: number
  y1: number
  y2: number
  y3: number
  y4: number
  y5: number
  after5: number
}

async function main() {
  if (!fs.existsSync(PDF)) throw new Error(`PDF 없음: ${PDF}`)
  const text = extractPdfText(PDF)
  const rows = parsePlanRows(text)
  console.log(`[plan] parsed=${rows.length}`)
  const byType = new Map<string, number>()
  for (const r of rows) byType.set(r.facType, (byType.get(r.facType) ?? 0) + 1)
  console.log('[plan] byType', Object.fromEntries(byType))
  console.log('[plan] sample bridge', rows.filter((r) => r.facType === '소교량').slice(0, 3))

  if (!apply) {
    console.log('[plan] 미리보기 — 반영하려면 --apply')
    return
  }

  const pool = new pg.Pool({
    host: process.env.DATABASE_HOST,
    port: Number(process.env.DATABASE_PORT || 5432),
    database: process.env.DATABASE_NAME,
    user: process.env.DATABASE_USER,
    password: process.env.DATABASE_PASSWORD,
  })

  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    await client.query(`CREATE SCHEMA IF NOT EXISTS layer`)
    await client.query(`DROP TABLE IF EXISTS layer.spf_bridge_group CASCADE`)
    await client.query(`DROP TABLE IF EXISTS layer.spf_plan_fac CASCADE`)
    await client.query(`DROP TABLE IF EXISTS layer.spf_plan CASCADE`)

    await client.query(`
      CREATE TABLE layer.spf_plan_fac (
        id bigserial PRIMARY KEY,
        cons_code text,
        fac_type text,
        sisul_name text,
        group_name text,
        check_year integer,
        start_year integer,
        end_year integer,
        final_rank integer,
        workload_m double precision,
        cost_mil double precision,
        done_rate double precision,
        after5_qty double precision,
        after5_cost_mil double precision,
        y1_qty double precision,
        y1_cost_mil double precision,
        y2_qty double precision,
        y2_cost_mil double precision,
        y3_qty double precision,
        y3_cost_mil double precision,
        y4_qty double precision,
        y4_cost_mil double precision,
        y5_qty double precision,
        y5_cost_mil double precision,
        effect_people text,
        effect_farm_ha text,
        effect_building text
      );
      CREATE INDEX spf_plan_fac_cons_idx ON layer.spf_plan_fac (cons_code);
      CREATE INDEX spf_plan_fac_group_idx ON layer.spf_plan_fac (group_name);
      CREATE INDEX spf_plan_fac_sisul_idx ON layer.spf_plan_fac (sisul_name);
      COMMENT ON TABLE layer.spf_plan_fac IS '정비계획';
      COMMENT ON COLUMN layer.spf_plan_fac.sisul_name IS '시설명';
      COMMENT ON COLUMN layer.spf_plan_fac.check_year IS '점검년도';
      COMMENT ON COLUMN layer.spf_plan_fac.final_rank IS '최종(우선순위)';
      COMMENT ON COLUMN layer.spf_plan_fac.workload_m IS '사업량(m)';
      COMMENT ON COLUMN layer.spf_plan_fac.cost_mil IS '사업비';
      COMMENT ON COLUMN layer.spf_plan_fac.done_rate IS '정비율(%)';
      COMMENT ON COLUMN layer.spf_plan_fac.group_name IS '통합시설명';
      COMMENT ON COLUMN layer.spf_plan_fac.start_year IS '시작연도';
      COMMENT ON COLUMN layer.spf_plan_fac.end_year IS '종료연도';
      COMMENT ON COLUMN layer.spf_plan_fac.cons_code IS '관리번호';
      COMMENT ON COLUMN layer.spf_plan_fac.fac_type IS '시설구분';
    `)

    const nameToCons = new Map<string, string>()
    for (const t of ['spf_creek', 'spf_village', 'spf_farm', 'spf_bridge', 'spf_drop', 'spf_intake']) {
      const r = await client.query<{ cons_code: string; sisul_name: string }>(
        `SELECT cons_code, sisul_name FROM layer.${t}
         WHERE cons_code IS NOT NULL AND btrim(cons_code) <> ''
           AND sisul_name IS NOT NULL AND btrim(sisul_name) <> ''`
      )
      for (const row of r.rows) nameToCons.set(String(row.sisul_name).trim(), String(row.cons_code).trim())
    }

    const bridges = await client.query<{ cons_code: string; sisul_name: string }>(
      `SELECT cons_code, sisul_name FROM layer.spf_bridge
       WHERE cons_code IS NOT NULL AND btrim(cons_code) <> ''`
    )
    const bridgesByRi = new Map<string, Array<{ cons_code: string; sisul_name: string }>>()
    for (const b of bridges.rows) {
      const ri = String(b.sisul_name ?? '').split('_')[0] ?? ''
      if (!ri) continue
      const list = bridgesByRi.get(ri) ?? []
      list.push({ cons_code: String(b.cons_code).trim(), sisul_name: String(b.sisul_name).trim() })
      bridgesByRi.set(ri, list)
    }

    const inserts: InsertRow[] = []
    for (const row of rows) {
      const isBridgeGroup = row.facType === '소교량' && row.sisulName.endsWith('_소교량_통합')
      if (isBridgeGroup) {
        const ri = row.sisulName.split('_')[0] ?? ''
        const members = bridgesByRi.get(ri) ?? []
        if (members.length === 0) {
          inserts.push({
            consCode: row.sisulName,
            facType: '소교량',
            sisulName: row.sisulName,
            groupName: row.sisulName,
            finalRank: row.finalRank,
            costMil: row.costMil,
            y1: row.y1,
            y2: row.y2,
            y3: row.y3,
            y4: row.y4,
            y5: row.y5,
            after5: row.after5,
          })
        } else {
          for (const m of members) {
            inserts.push({
              consCode: m.cons_code,
              facType: '소교량',
              sisulName: m.sisul_name,
              groupName: row.sisulName,
              finalRank: row.finalRank,
              costMil: row.costMil,
              y1: row.y1,
              y2: row.y2,
              y3: row.y3,
              y4: row.y4,
              y5: row.y5,
              after5: row.after5,
            })
          }
        }
        continue
      }

      inserts.push({
        consCode: nameToCons.get(row.sisulName) ?? null,
        facType: row.facType,
        sisulName: row.sisulName,
        groupName: null,
        finalRank: row.finalRank,
        costMil: row.costMil,
        y1: row.y1,
        y2: row.y2,
        y3: row.y3,
        y4: row.y4,
        y5: row.y5,
        after5: row.after5,
      })
    }

    for (const row of inserts) {
      await client.query(
        `INSERT INTO layer.spf_plan_fac (
          cons_code, fac_type, sisul_name, group_name, start_year, end_year,
          final_rank, cost_mil,
          y1_cost_mil, y2_cost_mil, y3_cost_mil, y4_cost_mil, y5_cost_mil, after5_cost_mil
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)`,
        [
          row.consCode,
          row.facType,
          row.sisulName,
          row.groupName,
          START_YEAR,
          END_YEAR,
          row.finalRank,
          row.costMil,
          row.y1,
          row.y2,
          row.y3,
          row.y4,
          row.y5,
          row.after5,
        ]
      )
    }

    await client.query('COMMIT')
    const bridgeN = inserts.filter((r) => r.groupName).length
    const groupN = new Set(inserts.map((r) => r.groupName).filter(Boolean)).size
    console.log(
      `[plan] inserted=${inserts.length} (bridge member rows=${bridgeN} groups=${groupN}) start=${START_YEAR} end=${END_YEAR}`
    )
  } catch (e) {
    await client.query('ROLLBACK')
    throw e
  } finally {
    client.release()
    await pool.end()
  }
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
