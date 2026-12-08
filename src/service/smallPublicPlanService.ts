/**
 * 소규모 공공시설 — 중기 정비계획 (layer.spf_plan_fac).
 * 시설명(sisul_name) + 시작연도 + 종료연도 구간별 1건. 시설 종류·읍면·리는 6개 시설 테이블에서 시설명으로 읽는다.
 * 소교량은 같은 읍면·리·구간끼리 화면에서 «○○리_소교량_통합» 행으로 묶고(수치는 하위 합산),
 * 우선순위만 통합 행에서 입력해 하위 전체에 같은 값을 넣는다. 변경은 data_log / data_detail_log 에 남긴다.
 */
import { randomUUID } from 'crypto'
import type { PoolClient } from 'pg'
import { pool } from '@/database/db'
import { getSessionUsrId } from '@/lib/auth/guard'
import { SPF_TYPE_TABLES, parseSpfFacilityUiId } from '@/lib/smallPublicTypeTables'
import { spfEmdLabelServer, spfRiLabelServer } from '@/lib/smallPublicEmdRiServer'
import { SPF_EXCLUDED, spfPeriodForYear } from '@/lib/smallPublicSpfSync'
import {
  PLAN_DB_YEARS,
  planRate,
  planSheetMid,
  type PlanDbRow,
  type PlanPeriod,
  type PlanQtyCost,
  type PlanRankEntry,
  type PlanSaveEntry,
  type PlanSheetPayload,
} from '@/app/(pages)/map/_mapContents/smallPublic/plan/smallPublicPlanDb'
import { bridgeGroupCodeOfRi } from '@/app/(pages)/map/_mapContents/smallPublic/smallPublicBridgeGroup'
import { recordDataLog } from './dataLogService'

type Fail = { success: false; error: string }

const errMsg = (e: unknown) => (e instanceof Error ? e.message : String(e))

const PLAN_TABLE = 'spf_plan_fac'
const BRIDGE_TYPE = '소교량'

/** 6개 시설 테이블 합본 — 시설명으로 종류·읍면·리·관리번호를 읽는다(삭제·제외 시설도 포함, 당시 작성한 계획은 남긴다) */
const FAC_ALL_SQL = SPF_TYPE_TABLES.map(
  (t) =>
    `SELECT sisul_name, cons_code, emd, ri, candidate, '${t.type}'::text AS type
     FROM layer.${t.table}
     WHERE NULLIF(btrim(sisul_name), '') IS NOT NULL`
).join('\nUNION ALL\n')

/** 시설명당 1건 */
const FAC_ONE_SQL = `SELECT DISTINCT ON (sisul_name) sisul_name, cons_code, emd, ri, candidate, type
  FROM (${FAC_ALL_SQL}) fa
  ORDER BY sisul_name`

const PLAN_COLS_SQL = `p.id, p.sisul_name, p.start_year, p.end_year, p.final_rank,
  p.workload_m, p.cost_mil, p.done_rate, p.after5_qty, p.after5_cost_mil,
  p.y1_qty, p.y1_cost_mil, p.y2_qty, p.y2_cost_mil, p.y3_qty, p.y3_cost_mil,
  p.y4_qty, p.y4_cost_mil, p.y5_qty, p.y5_cost_mil,
  p.effect_pp, p.effect_farm_ha, p.effect_building`

const num = (v: unknown): number => {
  const n = Number(String(v ?? '').replace(/,/g, ''))
  return Number.isFinite(n) ? n : 0
}

const r3 = (n: number): number => Math.round(n * 1000) / 1000
const nz = (n: number): number | null => (n ? n : null)

type PlanFacDbRow = {
  id: string
  sisul_name: string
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
  effect_pp: string | null
  effect_farm_ha: string | null
  effect_building: string | null
  fac_type: string | null
  fac_emd: string | null
  fac_ri: string | null
}

function mapLeaf(r: PlanFacDbRow): PlanDbRow {
  const row = r as unknown as Record<string, number | null>
  const years: PlanQtyCost[] = Array.from({ length: PLAN_DB_YEARS }, (_, i) => ({
    qty: num(row[`y${i + 1}_qty`]),
    costMil: num(row[`y${i + 1}_cost_mil`]),
  }))
  const id = Number(r.id)
  return {
    rowKey: `p:${id}`,
    id,
    memberIds: [id],
    isBridgeGroup: false,
    name: String(r.sisul_name ?? '').trim(),
    type: String(r.fac_type ?? '').trim(),
    emd: spfEmdLabelServer(r.fac_emd),
    ri: spfRiLabelServer(r.fac_ri),
    startYear: Number(r.start_year),
    endYear: Number(r.end_year),
    finalRank: r.final_rank == null ? null : Number(r.final_rank),
    workloadM: num(r.workload_m),
    costMil: num(r.cost_mil),
    after: { qty: num(r.after5_qty), costMil: num(r.after5_cost_mil) },
    years,
    people: num(r.effect_pp),
    farmHa: num(r.effect_farm_ha),
    buildings: num(r.effect_building),
    children: [],
  }
}

/** 하위 시설 행 합산으로 통합 행 값을 만든다(정비율은 합산 값에서 가중평균으로 계산됨) */
function makeGroup(first: PlanDbRow): PlanDbRow {
  return {
    rowKey: `g:${first.emd}|${first.ri}|${first.startYear}|${first.endYear}`,
    id: first.id,
    memberIds: [],
    isBridgeGroup: true,
    name: bridgeGroupCodeOfRi(first.ri),
    type: BRIDGE_TYPE,
    emd: first.emd,
    ri: first.ri,
    startYear: first.startYear,
    endYear: first.endYear,
    finalRank: null,
    workloadM: 0,
    costMil: 0,
    after: { qty: 0, costMil: 0 },
    years: Array.from({ length: PLAN_DB_YEARS }, () => ({ qty: 0, costMil: 0 })),
    people: 0,
    farmHa: 0,
    buildings: 0,
    children: [],
  }
}

function finalizeGroup(g: PlanDbRow): void {
  g.children.sort((a, b) => a.name.localeCompare(b.name, 'ko'))
  g.memberIds = g.children.map((c) => c.id)
  g.id = g.memberIds[0] ?? g.id
  const ranks = g.children.map((c) => c.finalRank).filter((n): n is number => n != null)
  g.finalRank = ranks.length ? Math.min(...ranks) : null
  for (const c of g.children) {
    g.workloadM = r3(g.workloadM + c.workloadM)
    g.costMil = r3(g.costMil + c.costMil)
    g.after = { qty: r3(g.after.qty + c.after.qty), costMil: r3(g.after.costMil + c.after.costMil) }
    g.years = g.years.map((y, i) => ({
      qty: r3(y.qty + (c.years[i]?.qty ?? 0)),
      costMil: r3(y.costMil + (c.years[i]?.costMil ?? 0)),
    }))
    g.people = r3(g.people + c.people)
    g.farmHa = r3(g.farmHa + c.farmHa)
    g.buildings = r3(g.buildings + c.buildings)
  }
}

/** 시설 행 목록 → 화면 행(소교량은 같은 읍면·리·구간끼리 통합 행) */
function buildSheetRows(leaves: PlanDbRow[]): PlanDbRow[] {
  const out: PlanDbRow[] = []
  const groups = new Map<string, PlanDbRow>()
  for (const r of leaves) {
    if (r.type !== BRIDGE_TYPE || !r.ri) {
      out.push(r)
      continue
    }
    const probe = makeGroup(r)
    const g = groups.get(probe.rowKey) ?? probe
    if (!groups.has(probe.rowKey)) {
      groups.set(probe.rowKey, g)
      out.push(g)
    }
    g.children.push(r)
  }
  for (const g of groups.values()) finalizeGroup(g)
  out.sort(
    (a, b) =>
      (a.finalRank ?? 1e9) - (b.finalRank ?? 1e9) ||
      a.startYear - b.startYear ||
      a.name.localeCompare(b.name, 'ko')
  )
  return out
}

/** 정비계획 명세서 — 전체 행(구간 구분 없이) + 데이터에 있는 5개년 구간 */
export async function getPlanSheet(_params?: Record<string, unknown>): Promise<
  ({ success: true } & PlanSheetPayload) | Fail
> {
  try {
    const res = await pool.query<PlanFacDbRow>(
      `
      WITH fac AS (${FAC_ONE_SQL})
      SELECT ${PLAN_COLS_SQL},
             f.type AS fac_type, f.emd AS fac_emd, f.ri AS fac_ri
      FROM layer.${PLAN_TABLE} p
      LEFT JOIN fac f ON f.sisul_name = p.sisul_name
      ORDER BY p.start_year, p.final_rank NULLS LAST, p.sisul_name
      `
    )
    const leaves = res.rows.map(mapLeaf)
    const periodMap = new Map<string, PlanPeriod>()
    for (const l of leaves) periodMap.set(`${l.startYear}~${l.endYear}`, { startYear: l.startYear, endYear: l.endYear })
    const periods = [...periodMap.values()].sort((a, b) => a.startYear - b.startYear || a.endYear - b.endYear)
    return { success: true, rows: buildSheetRows(leaves), periods }
  } catch (e: unknown) {
    return { success: false, error: errMsg(e) }
  }
}

type LogJob = {
  type: '추가' | '수정'
  id: number
  label: string
  oldData: Record<string, unknown> | null
  newData: Record<string, unknown>
  batchKey?: string
  contents: string
}

/** 트랜잭션 확정 뒤 data_log 기록 — 실패해도 저장 결과에는 영향 없음 */
async function flushLogs(jobs: LogJob[]): Promise<void> {
  if (jobs.length === 0) return
  let user: string | null = null
  try {
    user = await getSessionUsrId()
  } catch {
    user = null
  }
  await Promise.all(
    jobs.map((j) =>
      recordDataLog({
        source: '시스템',
        type: j.type,
        user,
        tableName: PLAN_TABLE,
        keyField: 'id',
        keyValue: String(j.id),
        oldData: j.oldData,
        newData: j.newData,
        batchKey: j.batchKey ?? null,
        contents: j.contents,
      }).catch(() => undefined)
    )
  )
}

/** 수치 입력 컬럼 스냅샷 (로그 비교용) */
const VALUE_KEYS = [
  'workload_m',
  'cost_mil',
  'done_rate',
  'after5_qty',
  'after5_cost_mil',
  'y1_qty',
  'y1_cost_mil',
  'y2_qty',
  'y2_cost_mil',
  'y3_qty',
  'y3_cost_mil',
  'y4_qty',
  'y4_cost_mil',
  'y5_qty',
  'y5_cost_mil',
  'effect_pp',
  'effect_farm_ha',
  'effect_building',
] as const

function snapshotOf(row: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const k of VALUE_KEYS) {
    const v = row[k]
    out[k] = v == null || v === '' ? null : typeof v === 'string' && k.startsWith('effect') ? v : Number(v)
  }
  return out
}

function sameSnapshot(a: Record<string, unknown>, b: Record<string, unknown>): boolean {
  return VALUE_KEYS.every((k) => String(a[k] ?? '') === String(b[k] ?? ''))
}

type PlanRowLite = { id: string; sisul_name: string; start_year: number; end_year: number; final_rank: number | null }

const periodText = (r: { start_year: number; end_year: number }) => `${r.start_year}~${r.end_year}`

/**
 * 명세서 저장 — 시설 행 수치(entries)와 우선순위(ranks)를 한 트랜잭션으로 반영.
 * 우선순위는 소교량이면 같은 읍면·리·구간 전체 시설 행에 같은 값을 넣는다.
 */
export async function savePlanRows(params: {
  entries?: PlanSaveEntry[]
  ranks?: PlanRankEntry[]
}): Promise<{ success: true; updated: number; rankUpdated: number } | Fail> {
  const entries = Array.isArray(params?.entries) ? params.entries : []
  const ranks = Array.isArray(params?.ranks) ? params.ranks : []
  if (entries.length === 0 && ranks.length === 0) return { success: true, updated: 0, rankUpdated: 0 }
  const client = await pool.connect()
  const logs: LogJob[] = []
  try {
    await client.query('BEGIN')
    let updated = 0
    for (const e of entries) {
      const id = Number(e.id)
      if (!Number.isFinite(id)) continue
      const cur = await client.query<PlanRowLite & Record<string, unknown>>(
        `SELECT id, sisul_name, start_year, end_year, final_rank,
                ${VALUE_KEYS.join(', ')}
         FROM layer.${PLAN_TABLE} WHERE id = $1 FOR UPDATE`,
        [id]
      )
      const old = cur.rows[0]
      if (!old) continue
      const years = Array.from({ length: PLAN_DB_YEARS }, (_, i) => ({
        qty: num(e.midYears?.[i]?.qty),
        costMil: num(e.midYears?.[i]?.costMil),
      }))
      const done = { qty: num(e.done?.qty), costMil: num(e.done?.costMil) }
      const after = { qty: num(e.after?.qty), costMil: num(e.after?.costMil) }
      const mid = planSheetMid(years)
      const totalQty = r3(done.qty + mid.qty + after.qty)
      const totalCost = r3(done.costMil + mid.costMil + after.costMil)
      const people = nz(num(e.effect?.people))
      const farm = nz(num(e.effect?.farmHa))
      const building = nz(num(e.effect?.buildings))
      const values: (number | string | null)[] = [
        nz(totalQty),
        nz(totalCost),
        planRate(done.qty, totalQty),
        nz(after.qty),
        nz(after.costMil),
        ...years.flatMap((y) => [nz(y.qty), nz(y.costMil)]),
        people == null ? null : String(people),
        farm == null ? null : String(farm),
        building == null ? null : String(building),
      ]
      const newSnap: Record<string, unknown> = {}
      VALUE_KEYS.forEach((k, i) => {
        newSnap[k] = values[i]
      })
      const oldSnap = snapshotOf(old)
      if (sameSnapshot(oldSnap, snapshotOf(newSnap))) continue
      await client.query(
        `UPDATE layer.${PLAN_TABLE} SET
           workload_m = $2, cost_mil = $3, done_rate = $4,
           after5_qty = $5, after5_cost_mil = $6,
           y1_qty = $7, y1_cost_mil = $8, y2_qty = $9, y2_cost_mil = $10,
           y3_qty = $11, y3_cost_mil = $12, y4_qty = $13, y4_cost_mil = $14,
           y5_qty = $15, y5_cost_mil = $16,
           effect_pp = $17, effect_farm_ha = $18, effect_building = $19
         WHERE id = $1`,
        [id, ...values]
      )
      updated += 1
      logs.push({
        type: '수정',
        id,
        label: old.sisul_name,
        oldData: oldSnap,
        newData: snapshotOf(newSnap),
        contents: `중기계획 수정 | ${old.sisul_name} (${periodText(old)})`,
      })
    }

    let rankUpdated = 0
    if (ranks.length > 0) {
      const batchKey = `plan-rank:${randomUUID()}`
      for (const rk of ranks) {
        const ids = [...new Set((rk.ids ?? []).map(Number).filter((n) => Number.isFinite(n)))]
        if (ids.length === 0) continue
        const rank =
          rk.finalRank == null || !Number.isFinite(Number(rk.finalRank)) || Number(rk.finalRank) < 1
            ? null
            : Math.trunc(Number(rk.finalRank))
        const targets = await expandRankTargets(client, ids)
        for (const t of targets) {
          if ((t.final_rank == null ? null : Number(t.final_rank)) === rank) continue
          await client.query(`UPDATE layer.${PLAN_TABLE} SET final_rank = $2 WHERE id = $1`, [Number(t.id), rank])
          rankUpdated += 1
          logs.push({
            type: '수정',
            id: Number(t.id),
            label: t.sisul_name,
            oldData: { final_rank: t.final_rank },
            newData: { final_rank: rank },
            batchKey: targets.length > 1 ? batchKey : undefined,
            contents: `중기계획 우선순위 ${targets.length > 1 ? '일괄 ' : ''}변경 | ${t.sisul_name} (${periodText(t)})`,
          })
        }
      }
    }
    await client.query('COMMIT')
    await flushLogs(logs)
    return { success: true, updated, rankUpdated }
  } catch (e: unknown) {
    await client.query('ROLLBACK').catch(() => undefined)
    return { success: false, error: errMsg(e) }
  } finally {
    client.release()
  }
}

/** 우선순위 대상 id → 소교량이면 같은 읍면·리·구간의 모든 시설 행으로 확장 (잠금) */
async function expandRankTargets(client: PoolClient, ids: number[]): Promise<PlanRowLite[]> {
  const res = await client.query<PlanRowLite>(
    `
    WITH fac AS (${FAC_ONE_SQL}),
    base AS (
      SELECT p.id, p.sisul_name, p.start_year, p.end_year, f.type, f.emd, f.ri
      FROM layer.${PLAN_TABLE} p
      LEFT JOIN fac f ON f.sisul_name = p.sisul_name
      WHERE p.id = ANY($1::bigint[])
    )
    SELECT DISTINCT p.id::text AS id, p.sisul_name, p.start_year, p.end_year, p.final_rank
    FROM layer.${PLAN_TABLE} p
    JOIN base b ON b.id = p.id
    UNION
    SELECT DISTINCT p2.id::text, p2.sisul_name, p2.start_year, p2.end_year, p2.final_rank
    FROM base b
    JOIN fac f2 ON f2.type = '${BRIDGE_TYPE}' AND f2.emd IS NOT DISTINCT FROM b.emd AND f2.ri IS NOT DISTINCT FROM b.ri
    JOIN layer.${PLAN_TABLE} p2 ON p2.sisul_name = f2.sisul_name
                              AND p2.start_year = b.start_year AND p2.end_year = b.end_year
    WHERE b.type = '${BRIDGE_TYPE}' AND NULLIF(btrim(b.ri), '') IS NOT NULL
    `,
    [ids]
  )
  const seen = new Set<string>()
  const out: PlanRowLite[] = []
  for (const r of res.rows) {
    if (seen.has(r.id)) continue
    seen.add(r.id)
    out.push(r)
  }
  if (out.length > 0) {
    await client.query(`SELECT 1 FROM layer.${PLAN_TABLE} WHERE id = ANY($1::bigint[]) FOR UPDATE`, [
      out.map((r) => Number(r.id)),
    ])
  }
  return out
}

async function existingPeriods(client: Pick<PoolClient, 'query'> | typeof pool): Promise<PlanPeriod[]> {
  const r = await client.query<{ start_year: number; end_year: number }>(
    `SELECT DISTINCT start_year, end_year FROM layer.${PLAN_TABLE} ORDER BY start_year, end_year`
  )
  return r.rows.map((x) => ({ startYear: Number(x.start_year), endYear: Number(x.end_year) }))
}

/**
 * 안전점검 이관용 — 보고서 점검연도가 속한 5개년 구간에 이미 계획이 있는 시설명 목록.
 * 소교량 통합 행 이름(○○리_소교량_통합)은 시설명이 아니라 화면 표시용이라 포함하지 않는다.
 */
export async function getPlannedCodes(params?: { checkYear?: number | null }): Promise<
  { success: true; names: string[]; period: PlanPeriod } | Fail
> {
  try {
    const year =
      params?.checkYear == null || !Number.isFinite(Number(params.checkYear)) ? null : Number(params.checkYear)
    const period = spfPeriodForYear(year, await existingPeriods(pool))
    const r = await pool.query<{ sisul_name: string }>(
      `SELECT DISTINCT sisul_name FROM layer.${PLAN_TABLE} WHERE start_year = $1 AND end_year = $2`,
      [period.startYear, period.endYear]
    )
    return { success: true, names: r.rows.map((x) => x.sisul_name), period }
  } catch (e: unknown) {
    return { success: false, error: errMsg(e) }
  }
}

type TransferFac = {
  sisul_name: string
  type: string
  emd: string | null
  ri: string | null
  candidate: string | null
}

/** 화면 시설 id(관리번호 또는 excl:테이블:번호) → 시설명 기준 시설 정보 */
async function resolveTransferFacilities(client: PoolClient, ids: string[]): Promise<TransferFac[]> {
  const consCodes: string[] = []
  const byName = new Map<string, TransferFac>()
  for (const id of ids) {
    const parsed = parseSpfFacilityUiId(id)
    if (!parsed) continue
    if (parsed.kind === 'cons') {
      consCodes.push(parsed.consCode)
      continue
    }
    const meta = SPF_TYPE_TABLES.find((t) => t.table === parsed.table)
    if (!meta) continue
    const r = await client.query<TransferFac>(
      `SELECT sisul_name, '${meta.type}'::text AS type, emd, ri, candidate
       FROM layer.${meta.table} WHERE ogc_fid = $1`,
      [parsed.localId]
    )
    const f = r.rows[0]
    if (f?.sisul_name?.trim()) byName.set(f.sisul_name.trim(), f)
  }
  if (consCodes.length > 0) {
    const r = await client.query<TransferFac>(
      `SELECT sisul_name, type, emd, ri, candidate
       FROM (${FAC_ONE_SQL}) f WHERE cons_code = ANY($1::text[])`,
      [consCodes]
    )
    for (const f of r.rows) byName.set(f.sisul_name.trim(), f)
  }
  return [...byName.values()]
}

/**
 * 안전점검 이관 — 시설명 기준으로 점검연도가 속한 5개년 구간에 시설당 1건 추가.
 * 이미 있는 시설은 건너뛰고, 제외 상태 시설은 넘기지 않는다.
 * 같은 읍면·리·구간에 소교량 계획이 이미 있으면 새 소교량은 그 우선순위를 이어받는다.
 */
export async function transferToPlan(params: {
  facilityIds?: string[]
  /** 보고서 점검연도 — 속한 5개년 구간을 정한다 */
  checkYear?: number | null
}): Promise<
  | {
      success: true
      addedFacilities: number
      addedGroups: number
      alreadyCount: number
      skipped: number
      period: PlanPeriod
    }
  | Fail
> {
  const ids = [...new Set((params?.facilityIds ?? []).map((x) => String(x).trim()).filter(Boolean))]
  const year =
    params?.checkYear == null || !Number.isFinite(Number(params.checkYear)) ? null : Number(params.checkYear)
  const client = await pool.connect()
  const logs: LogJob[] = []
  try {
    await client.query('BEGIN')
    const period = spfPeriodForYear(year, await existingPeriods(client))
    const facs = await resolveTransferFacilities(client, ids)
    let skipped = ids.length - facs.length
    let addedFacilities = 0
    let alreadyCount = 0
    const addedGroupKeys = new Set<string>()

    for (const f of facs) {
      if (String(f.candidate ?? '').trim() === SPF_EXCLUDED) {
        skipped += 1
        continue
      }
      let rank: number | null = null
      if (f.type === BRIDGE_TYPE && String(f.ri ?? '').trim()) {
        const sib = await client.query<{ rank: number | null }>(
          `
          SELECT min(p.final_rank) AS rank
          FROM layer.${PLAN_TABLE} p
          JOIN (${FAC_ONE_SQL}) sf ON sf.sisul_name = p.sisul_name
          WHERE sf.type = '${BRIDGE_TYPE}' AND sf.emd IS NOT DISTINCT FROM $1 AND sf.ri IS NOT DISTINCT FROM $2
            AND p.start_year = $3 AND p.end_year = $4
          `,
          [f.emd, f.ri, period.startYear, period.endYear]
        )
        rank = sib.rows[0]?.rank == null ? null : Number(sib.rows[0].rank)
      }
      const ins = await client.query<{ id: string }>(
        `INSERT INTO layer.${PLAN_TABLE} (sisul_name, start_year, end_year, final_rank)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (sisul_name, start_year, end_year) DO NOTHING
         RETURNING id::text AS id`,
        [f.sisul_name.trim(), period.startYear, period.endYear, rank]
      )
      const newId = ins.rows[0]?.id
      if (!newId) {
        alreadyCount += 1
        continue
      }
      addedFacilities += 1
      if (f.type === BRIDGE_TYPE && String(f.ri ?? '').trim()) addedGroupKeys.add(`${f.emd}|${f.ri}`)
      logs.push({
        type: '추가',
        id: Number(newId),
        label: f.sisul_name,
        oldData: null,
        newData: {
          sisul_name: f.sisul_name.trim(),
          start_year: period.startYear,
          end_year: period.endYear,
          final_rank: rank,
        },
        contents: `중기계획 이관 | ${f.sisul_name} (${period.startYear}~${period.endYear})`,
      })
    }
    await client.query('COMMIT')
    await flushLogs(logs)
    return {
      success: true,
      addedFacilities,
      addedGroups: addedGroupKeys.size,
      alreadyCount,
      skipped,
      period,
    }
  } catch (e: unknown) {
    await client.query('ROLLBACK').catch(() => undefined)
    return { success: false, error: errMsg(e) }
  } finally {
    client.release()
  }
}
