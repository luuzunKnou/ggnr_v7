/**
 * 소규모 공공시설 — 중기 정비계획 (layer.spf_plan_fac).
 * 시설명(sisul_name) + 시작연도 + 종료연도 구간별 1건.
 * 소교량 통합: sisul_name 비움, sisul_fac_name=○○리_소교량_통합, sisul_list=하위 시설명 쉼표 구분.
 * 일반시설: sisul_name=시설명. 변경은 data_log / data_detail_log.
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
import {
  bridgeGroupCodeOfRi,
  bridgeRiOfGroupCode,
  bridgeRiOfName,
  isBridgeGroupName,
  mergeSisulList,
  parseSisulList,
} from '@/app/(pages)/map/_mapContents/smallPublic/smallPublicBridgeGroup'
import { recordDataLog } from './dataLogService'

type Fail = { success: false; error: string }

const errMsg = (e: unknown) => (e instanceof Error ? e.message : String(e))

const PLAN_TABLE = 'spf_plan_fac'
const BRIDGE_TYPE = '소교량'

/** 6개 시설 테이블 합본 — 시설명으로 종류·읍면·리·관리번호를 읽는다 */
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
  p.effect_pp, p.effect_farm_ha, p.effect_building,
  p.sisul_fac_name, p.sisul_list`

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
  sisul_fac_name: string | null
  sisul_list: string | null
  fac_type: string | null
  fac_emd: string | null
  fac_ri: string | null
  list_emd: string | null
  list_ri: string | null
}

function memberStub(name: string, parent: PlanDbRow): PlanDbRow {
  return {
    rowKey: `m:${parent.id}:${name}`,
    id: parent.id,
    memberIds: [parent.id],
    isBridgeGroup: false,
    name,
    type: BRIDGE_TYPE,
    emd: parent.emd,
    ri: parent.ri,
    startYear: parent.startYear,
    endYear: parent.endYear,
    finalRank: parent.finalRank,
    workloadM: 0,
    costMil: 0,
    after: { qty: 0, costMil: 0 },
    years: Array.from({ length: PLAN_DB_YEARS }, () => ({ qty: 0, costMil: 0 })),
    people: 0,
    farmHa: 0,
    buildings: 0,
    memberNames: [],
    children: [],
  }
}

function mapPlanRow(r: PlanFacDbRow): PlanDbRow {
  const row = r as unknown as Record<string, number | null>
  const years: PlanQtyCost[] = Array.from({ length: PLAN_DB_YEARS }, (_, i) => ({
    qty: num(row[`y${i + 1}_qty`]),
    costMil: num(row[`y${i + 1}_cost_mil`]),
  }))
  const id = Number(r.id)
  const sisulName = String(r.sisul_name ?? '').trim()
  const facName = String(r.sisul_fac_name ?? '').trim()
  const memberNames = parseSisulList(r.sisul_list)
  const isGroup =
    (!sisulName && Boolean(facName)) ||
    memberNames.length > 0 ||
    isBridgeGroupName(facName) ||
    isBridgeGroupName(sisulName)
  const displayName = (facName || sisulName).trim()
  const riFromName = isBridgeGroupName(displayName)
    ? bridgeRiOfGroupCode(displayName)
    : bridgeRiOfName(displayName)
  const emd = spfEmdLabelServer(r.fac_emd ?? r.list_emd)
  const ri = spfRiLabelServer(r.fac_ri ?? r.list_ri) || riFromName
  const base: PlanDbRow = {
    rowKey: `p:${id}`,
    id,
    memberIds: [id],
    isBridgeGroup: isGroup,
    name: displayName,
    type: isGroup ? BRIDGE_TYPE : String(r.fac_type ?? '').trim(),
    emd,
    ri,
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
    memberNames,
    children: [],
  }
  if (isGroup) {
    base.children = memberNames.map((n) => memberStub(n, base))
  }
  return base
}

/** 정비계획 명세서 — DB 행 그대로(소교량 통합 행 포함) + 데이터에 있는 5개년 구간 */
export async function getPlanSheet(_params?: Record<string, unknown>): Promise<
  ({ success: true } & PlanSheetPayload) | Fail
> {
  try {
    const res = await pool.query<PlanFacDbRow>(
      `
      WITH fac AS (${FAC_ONE_SQL}),
      list_fac AS (
        SELECT p.id,
               f.emd AS list_emd,
               f.ri AS list_ri
        FROM layer.${PLAN_TABLE} p
        LEFT JOIN LATERAL (
          SELECT NULLIF(btrim(x), '') AS member_name
          FROM unnest(string_to_array(COALESCE(p.sisul_list, ''), ',')) AS x
          WHERE NULLIF(btrim(x), '') IS NOT NULL
          LIMIT 1
        ) m ON true
        LEFT JOIN fac f ON f.sisul_name = m.member_name
      )
      SELECT ${PLAN_COLS_SQL},
             f.type AS fac_type, f.emd AS fac_emd, f.ri AS fac_ri,
             lf.list_emd, lf.list_ri
      FROM layer.${PLAN_TABLE} p
      LEFT JOIN fac f ON f.sisul_name = p.sisul_name
      LEFT JOIN list_fac lf ON lf.id = p.id
      ORDER BY p.start_year, p.final_rank NULLS LAST,
               COALESCE(NULLIF(btrim(p.sisul_fac_name), ''), NULLIF(btrim(p.sisul_name), ''))
      `
    )
    const rows = res.rows.map(mapPlanRow)
    rows.sort(
      (a, b) =>
        (a.finalRank ?? 1e9) - (b.finalRank ?? 1e9) ||
        a.startYear - b.startYear ||
        a.name.localeCompare(b.name, 'ko')
    )
    const periodMap = new Map<string, PlanPeriod>()
    for (const l of rows) periodMap.set(`${l.startYear}~${l.endYear}`, { startYear: l.startYear, endYear: l.endYear })
    const periods = [...periodMap.values()].sort((a, b) => a.startYear - b.startYear || a.endYear - b.endYear)
    return { success: true, rows, periods }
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

type PlanRowLite = {
  id: string
  sisul_name: string | null
  sisul_fac_name?: string | null
  start_year: number
  end_year: number
  final_rank: number | null
}

const periodText = (r: { start_year: number; end_year: number }) => `${r.start_year}~${r.end_year}`
const planLabel = (r: { sisul_name?: string | null; sisul_fac_name?: string | null }) =>
  String(r.sisul_fac_name ?? r.sisul_name ?? '').trim() || '(이름없음)'

/**
 * 명세서 저장 — 행 수치(entries)와 우선순위(ranks)를 한 트랜잭션으로 반영.
 * 통합 행도 해당 id에 직접 저장한다.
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
        `SELECT id, sisul_name, sisul_fac_name, start_year, end_year, final_rank,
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
      const label = planLabel(old)
      logs.push({
        type: '수정',
        id,
        label,
        oldData: oldSnap,
        newData: snapshotOf(newSnap),
        contents: `중기계획 수정 | ${label} (${periodText(old)})`,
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
        const locked = await client.query<PlanRowLite>(
          `SELECT id::text AS id, sisul_name, sisul_fac_name, start_year, end_year, final_rank
           FROM layer.${PLAN_TABLE} WHERE id = ANY($1::bigint[]) FOR UPDATE`,
          [ids]
        )
        for (const t of locked.rows) {
          if ((t.final_rank == null ? null : Number(t.final_rank)) === rank) continue
          await client.query(`UPDATE layer.${PLAN_TABLE} SET final_rank = $2 WHERE id = $1`, [Number(t.id), rank])
          rankUpdated += 1
          const label = planLabel(t)
          logs.push({
            type: '수정',
            id: Number(t.id),
            label,
            oldData: { final_rank: t.final_rank },
            newData: { final_rank: rank },
            batchKey: locked.rows.length > 1 ? batchKey : undefined,
            contents: `중기계획 우선순위 변경 | ${label} (${periodText(t)})`,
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

async function existingPeriods(client: Pick<PoolClient, 'query'> | typeof pool): Promise<PlanPeriod[]> {
  const r = await client.query<{ start_year: number; end_year: number }>(
    `SELECT DISTINCT start_year, end_year FROM layer.${PLAN_TABLE} ORDER BY start_year, end_year`
  )
  return r.rows.map((x) => ({ startYear: Number(x.start_year), endYear: Number(x.end_year) }))
}

/**
 * 안전점검 이관용 — 해당 구간에 이미 계획이 있는 시설명 목록.
 * 소교량은 통합행 sisul_list 안의 개별 시설명도 포함한다.
 */
export async function getPlannedCodes(params?: { checkYear?: number | null }): Promise<
  { success: true; names: string[]; period: PlanPeriod } | Fail
> {
  try {
    const year =
      params?.checkYear == null || !Number.isFinite(Number(params.checkYear)) ? null : Number(params.checkYear)
    const period = spfPeriodForYear(year, await existingPeriods(pool))
    const r = await pool.query<{ sisul_name: string; sisul_list: string | null }>(
      `SELECT sisul_name, sisul_list FROM layer.${PLAN_TABLE} WHERE start_year = $1 AND end_year = $2`,
      [period.startYear, period.endYear]
    )
    const names = new Set<string>()
    for (const row of r.rows) {
      const key = String(row.sisul_name ?? '').trim()
      if (key) names.add(key)
      for (const n of parseSisulList(row.sisul_list)) names.add(n)
    }
    return { success: true, names: [...names], period }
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
 * 안전점검 이관 — 점검연도 속한 5개년 구간에 추가.
 * 일반시설: 시설당 1건. 소교량: 읍면·리마다 통합 1건(시설명 비움·통합시설명·목록) UPSERT.
 * 제외 시설은 넘기지 않는다. 이미 목록에 있으면 already.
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

    const bridges: TransferFac[] = []
    const normals: TransferFac[] = []
    for (const f of facs) {
      const cand = String(f.candidate ?? '').trim()
      if (cand === SPF_EXCLUDED) {
        skipped += 1
        continue
      }
      /** 중기계획에는 위험시설만 */
      if (cand !== '위험') {
        skipped += 1
        continue
      }
      if (f.type === BRIDGE_TYPE && String(f.ri ?? '').trim()) bridges.push(f)
      else normals.push(f)
    }

    for (const f of normals) {
      const name = f.sisul_name.trim()
      const ins = await client.query<{ id: string }>(
        `INSERT INTO layer.${PLAN_TABLE} (sisul_name, start_year, end_year)
         VALUES ($1, $2, $3)
         ON CONFLICT (sisul_name, start_year, end_year) DO NOTHING
         RETURNING id::text AS id`,
        [name, period.startYear, period.endYear]
      )
      const newId = ins.rows[0]?.id
      if (!newId) {
        alreadyCount += 1
        continue
      }
      addedFacilities += 1
      logs.push({
        type: '추가',
        id: Number(newId),
        label: name,
        oldData: null,
        newData: {
          sisul_name: name,
          start_year: period.startYear,
          end_year: period.endYear,
        },
        contents: `중기계획 이관 | ${name} (${period.startYear}~${period.endYear})`,
      })
    }

    const bridgeGroups = new Map<string, TransferFac[]>()
    for (const f of bridges) {
      const key = `${String(f.emd ?? '')}|${String(f.ri ?? '').trim()}`
      const list = bridgeGroups.get(key) ?? []
      list.push(f)
      bridgeGroups.set(key, list)
    }

    for (const [, members] of bridgeGroups) {
      const first = members[0]!
      const ri = String(first.ri ?? '').trim()
      const groupName = bridgeGroupCodeOfRi(ri)
      const newNames = members.map((m) => m.sisul_name.trim()).filter(Boolean)
      const cur = await client.query<{
        id: string
        sisul_list: string | null
        final_rank: number | null
      }>(
        `SELECT id::text AS id, sisul_list, final_rank
         FROM layer.${PLAN_TABLE}
         WHERE sisul_fac_name = $1 AND start_year = $2 AND end_year = $3
         FOR UPDATE`,
        [groupName, period.startYear, period.endYear]
      )
      const existing = cur.rows[0]
      if (!existing) {
        const list = mergeSisulList('', newNames)
        const ins = await client.query<{ id: string }>(
          `INSERT INTO layer.${PLAN_TABLE}
             (sisul_name, start_year, end_year, sisul_fac_name, sisul_list)
           VALUES (NULL, $1, $2, $3, $4)
           RETURNING id::text AS id`,
          [period.startYear, period.endYear, groupName, list]
        )
        const newId = ins.rows[0]?.id
        if (!newId) continue
        addedFacilities += newNames.length
        addedGroupKeys.add(`${first.emd}|${ri}`)
        logs.push({
          type: '추가',
          id: Number(newId),
          label: groupName,
          oldData: null,
          newData: {
            sisul_name: null,
            sisul_fac_name: groupName,
            sisul_list: list,
            start_year: period.startYear,
            end_year: period.endYear,
          },
          contents: `중기계획 이관(소교량 통합) | ${groupName} (${period.startYear}~${period.endYear}) · ${list}`,
        })
        continue
      }

      const before = existing.sisul_list
      const beforeSet = new Set(parseSisulList(before))
      const added = newNames.filter((n) => !beforeSet.has(n))
      if (added.length === 0) {
        alreadyCount += newNames.length
        continue
      }
      const merged = mergeSisulList(before, added)
      await client.query(
        `UPDATE layer.${PLAN_TABLE}
         SET sisul_list = $2, sisul_fac_name = COALESCE(NULLIF(btrim(sisul_fac_name), ''), $3)
         WHERE id = $1`,
        [Number(existing.id), merged, groupName]
      )
      addedFacilities += added.length
      alreadyCount += newNames.length - added.length
      addedGroupKeys.add(`${first.emd}|${ri}`)
      logs.push({
        type: '수정',
        id: Number(existing.id),
        label: groupName,
        oldData: { sisul_list: before },
        newData: { sisul_list: merged },
        contents: `중기계획 소교량 목록 추가 | ${groupName} (${period.startYear}~${period.endYear}) · ${added.join(',')}`,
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

/** 시설 제외 거절용 — 시설명이 계획 키이거나 통합 목록에 있으면 true */
export async function isFacilityInPlan(sisulName: string): Promise<boolean> {
  const name = String(sisulName ?? '').trim()
  if (!name) return false
  const r = await pool.query<{ n: number }>(
    `
    SELECT count(*)::int AS n FROM layer.${PLAN_TABLE}
    WHERE sisul_name = $1
       OR EXISTS (
         SELECT 1
         FROM unnest(string_to_array(COALESCE(sisul_list, ''), ',')) AS x
         WHERE btrim(x) = $1
       )
    `,
    [name]
  )
  return (r.rows[0]?.n ?? 0) > 0
}
