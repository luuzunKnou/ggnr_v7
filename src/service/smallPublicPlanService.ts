/**
 * 소규모 공공시설 — 정비계획 단일 테이블(layer.spf_plan_fac).
 * 소교량은 리 묶음 1행: cons_code·group_name = 통합시설명, sisul_name 비움.
 */
import { pool } from '@/database/db'
import { SPF_TYPE_TABLES, parseSpfFacilityUiId } from '@/lib/smallPublicTypeTables'
import { spfEmdLabelServer, spfRiLabelServer } from '@/lib/smallPublicEmdRiServer'
import {
  PLAN_DB_YEARS,
  planBizKey,
  planRate,
  planSheetMid,
  type PlanDbRow,
  type PlanSaveEntry,
  type PlanSheetPayload,
} from '@/app/(pages)/map/_mapContents/smallPublic/plan/smallPublicPlanDb'
import {
  BRIDGE_GROUP_SUFFIX,
  bridgeGroupCodeOfRi,
  bridgeRiOfName,
} from '@/app/(pages)/map/_mapContents/smallPublic/smallPublicBridgeGroup'

type Fail = { success: false; error: string }

const errMsg = (e: unknown) => (e instanceof Error ? e.message : String(e))

function facUnionSql(exceptTable?: string): string {
  return SPF_TYPE_TABLES.filter((t) => t.table !== exceptTable)
    .map(
      (t) =>
        `SELECT cons_code, sisul_name, emd, ri, '${t.type}'::text AS type,
                CASE
                  WHEN substring(btrim(COALESCE(surv_date::text, '')), 1, 4) ~ '^[0-9]{4}$'
                  THEN substring(btrim(surv_date::text), 1, 4)::int
                  ELSE NULL
                END AS check_year
         FROM layer.${t.table} WHERE cons_code IS NOT NULL`
    )
    .join('\nUNION ALL\n')
}

/** 시설 최신 점검일 연도 → 정비계획 점검년도 일괄 채움(빈 칸만) */
export async function backfillPlanCheckYears(): Promise<
  { success: true; updated: number } | Fail
> {
  try {
    const r = await pool.query(
      `
      UPDATE layer.spf_plan_fac p
      SET check_year = s.check_year
      FROM (
        SELECT cons_code, max(check_year) AS check_year
        FROM (${facUnionSql()}) f
        WHERE check_year IS NOT NULL
        GROUP BY cons_code
      ) s
      WHERE p.cons_code = s.cons_code
        AND p.check_year IS NULL
        AND s.check_year IS NOT NULL
      `
    )
    return { success: true, updated: r.rowCount ?? 0 }
  } catch (e: unknown) {
    return { success: false, error: errMsg(e) }
  }
}

const num = (v: unknown): number => {
  const n = Number(String(v ?? '').replace(/,/g, ''))
  return Number.isFinite(n) ? n : 0
}

const r3 = (n: number): number => Math.round(n * 1000) / 1000
const nz = (n: number): number | null => (n ? n : null)

type PlanFacDbRow = {
  id: string
  cons_code: string | null
  fac_type: string | null
  sisul_name: string | null
  group_name: string | null
  check_year: number | null
  start_year: number | null
  end_year: number | null
  final_rank: number | null
  workload_m: number | null
  cost_mil: number | null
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
  fac_name: string | null
  join_type: string | null
  fac_emd: string | null
  fac_ri: string | null
}

function mapRawRow(r: PlanFacDbRow): PlanDbRow {
  const consCode = String(r.cons_code ?? '').trim()
  const groupName = String(r.group_name ?? '').trim()
  const isBridgeGroup = Boolean(groupName)
  const years = Array.from({ length: PLAN_DB_YEARS }, (_, i) => {
    const n = i + 1
    const row = r as unknown as Record<string, number | null>
    return { qty: num(row[`y${n}_qty`]), costMil: num(row[`y${n}_cost_mil`]) }
  })
  const id = Number(r.id)
  return {
    id,
    memberIds: [id],
    consCode,
    groupName,
    isBridgeGroup,
    name: isBridgeGroup
      ? groupName
      : String(r.fac_name ?? r.sisul_name ?? '').trim() || consCode,
    type: isBridgeGroup ? '소교량' : String(r.join_type ?? r.fac_type ?? '').trim(),
    emd: spfEmdLabelServer(r.fac_emd),
    ri:
      spfRiLabelServer(r.fac_ri) ||
      (isBridgeGroup ? groupName.split('_')[0] ?? '' : ''),
    checkYear: r.check_year == null ? null : Number(r.check_year),
    startYear: r.start_year == null ? null : Number(r.start_year),
    endYear: r.end_year == null ? null : Number(r.end_year),
    finalRank: r.final_rank == null ? null : Number(r.final_rank),
    workloadM: num(r.workload_m),
    costMil: num(r.cost_mil),
    after: { qty: num(r.after5_qty), costMil: num(r.after5_cost_mil) },
    years,
    people: num(r.effect_people),
    farmHa: num(r.effect_farm_ha),
    buildings: num(r.effect_building),
  }
}

/**
 * 예전 개별 소교량 행(같은 통합시설명·점검년도)이 남아 있으면 화면용으로 한 줄.
 * 정상 데이터는 DB에 이미 1행이라 그대로 통과한다.
 */
function collapsePlanRows(rows: PlanDbRow[]): PlanDbRow[] {
  const out: PlanDbRow[] = []
  const groupIdx = new Map<string, number>()
  for (const r of rows) {
    if (!r.groupName) {
      out.push(r)
      continue
    }
    const key = planBizKey(r.groupName, r.checkYear)
    const prev = groupIdx.get(key)
    if (prev == null) {
      groupIdx.set(key, out.length)
      out.push({ ...r, memberIds: [...r.memberIds] })
    } else {
      const cur = out[prev]!
      cur.memberIds.push(...r.memberIds)
    }
  }
  return out
}

/**
 * DB 정리 — 소교량 통합시설명·점검년도당 1행만 남기고
 * cons_code=통합시설명, sisul_name 비움. 수치 있는 행을 우선 유지.
 */
export async function consolidateBridgePlanRows(): Promise<
  { success: true; kept: number; removed: number; normalized: number } | Fail
> {
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    const ranked = await client.query<{ id: string; rn: number }>(
      `
      SELECT id::text AS id, rn FROM (
        SELECT id,
               ROW_NUMBER() OVER (
                 PARTITION BY btrim(group_name), COALESCE(check_year, -1)
                 ORDER BY
                   CASE WHEN COALESCE(cost_mil, 0) <> 0 OR COALESCE(workload_m, 0) <> 0 THEN 0 ELSE 1 END,
                   id ASC
               ) AS rn
        FROM layer.spf_plan_fac
        WHERE NULLIF(btrim(group_name), '') IS NOT NULL
      ) t
      `
    )
    const keepIds = ranked.rows.filter((r) => Number(r.rn) === 1).map((r) => Number(r.id))
    const dropIds = ranked.rows.filter((r) => Number(r.rn) > 1).map((r) => Number(r.id))
    let removed = 0
    if (dropIds.length) {
      const del = await client.query(`DELETE FROM layer.spf_plan_fac WHERE id = ANY($1::bigint[])`, [dropIds])
      removed = del.rowCount ?? 0
    }
    let normalized = 0
    if (keepIds.length) {
      const upd = await client.query(
        `
        UPDATE layer.spf_plan_fac
        SET cons_code = btrim(group_name),
            sisul_name = NULL,
            fac_type = COALESCE(NULLIF(btrim(fac_type), ''), '소교량')
        WHERE id = ANY($1::bigint[])
          AND (
            COALESCE(btrim(cons_code), '') IS DISTINCT FROM btrim(group_name)
            OR NULLIF(btrim(sisul_name), '') IS NOT NULL
          )
        `,
        [keepIds]
      )
      normalized = upd.rowCount ?? 0
    }
    await client.query('COMMIT')
    return { success: true, kept: keepIds.length, removed, normalized }
  } catch (e: unknown) {
    await client.query('ROLLBACK').catch(() => undefined)
    return { success: false, error: errMsg(e) }
  } finally {
    client.release()
  }
}

/** 정비계획 명세서 — 전체 행(소교량 통합은 화면용으로 묶음) */
export async function getPlanSheet(_params?: Record<string, unknown>): Promise<
  ({ success: true } & PlanSheetPayload) | Fail
> {
  try {
    const res = await pool.query<PlanFacDbRow>(
      `
      WITH fac_all AS (
        ${facUnionSql()}
      ),
      fac AS (
        /** 시설 누적(연도별) 행이 있어도 관리번호당 1건만 — 조인 배수로 React key 중복 방지 */
        SELECT DISTINCT ON (cons_code)
          cons_code, sisul_name, type, emd, ri, check_year
        FROM fac_all
        ORDER BY cons_code, check_year DESC NULLS LAST
      )
      SELECT p.id, p.cons_code, p.fac_type, p.sisul_name, p.group_name,
             p.check_year, p.start_year, p.end_year, p.final_rank,
             p.workload_m, p.cost_mil, p.after5_qty, p.after5_cost_mil,
             p.y1_qty, p.y1_cost_mil, p.y2_qty, p.y2_cost_mil, p.y3_qty, p.y3_cost_mil,
             p.y4_qty, p.y4_cost_mil, p.y5_qty, p.y5_cost_mil,
             p.effect_people, p.effect_farm_ha, p.effect_building,
             f.sisul_name AS fac_name, f.type AS join_type, f.emd AS fac_emd, f.ri AS fac_ri
      FROM layer.spf_plan_fac p
      LEFT JOIN fac f ON f.cons_code = p.cons_code
      ORDER BY p.final_rank NULLS LAST, p.group_name NULLS LAST, p.id
      `
    )
    const mapped = res.rows.map(mapRawRow)
    const rows = collapsePlanRows(mapped)
    const starts = mapped.map((r) => r.startYear).filter((n): n is number => n != null && Number.isFinite(n))
    const ends = mapped.map((r) => r.endYear).filter((n): n is number => n != null && Number.isFinite(n))
    return {
      success: true,
      startYear: starts.length ? Math.min(...starts) : 2026,
      endYear: ends.length ? Math.max(...ends) : null,
      rows,
    }
  } catch (e: unknown) {
    return { success: false, error: errMsg(e) }
  }
}

/** 명세서 저장 — 소교량 통합이면 memberIds(또는 같은 group_name) 전원에 동일 수치 */
export async function savePlanRows(params: {
  entries?: PlanSaveEntry[]
}): Promise<{ success: true; updated: number } | Fail> {
  const entries = Array.isArray(params?.entries) ? params.entries : []
  if (entries.length === 0) return { success: true, updated: 0 }
  const client = await pool.connect()
  try {
    await client.query('BEGIN')
    let updated = 0
    for (const e of entries) {
      const ids = [...new Set([Number(e.id), ...(e.memberIds ?? []).map(Number)].filter((n) => Number.isFinite(n)))]
      if (ids.length === 0) continue
      const years = Array.from({ length: PLAN_DB_YEARS }, (_, i) => ({
        qty: num(e.midYears?.[i]?.qty),
        costMil: num(e.midYears?.[i]?.costMil),
      }))
      const done = { qty: num(e.done?.qty), costMil: num(e.done?.costMil) }
      const after = { qty: num(e.after?.qty), costMil: num(e.after?.costMil) }
      const mid = planSheetMid(years)
      const totalQty = r3(done.qty + mid.qty + after.qty)
      const totalCost = r3(done.costMil + mid.costMil + after.costMil)
      const values: (number | string | null)[] = [
        nz(totalQty),
        nz(totalCost),
        planRate(done.qty, totalQty),
        nz(after.qty),
        nz(after.costMil),
        ...years.flatMap((y) => [nz(y.qty), nz(y.costMil)]),
        nz(num(e.effect?.people)) == null ? null : String(num(e.effect?.people)),
        nz(num(e.effect?.farmHa)) == null ? null : String(num(e.effect?.farmHa)),
        nz(num(e.effect?.buildings)) == null ? null : String(num(e.effect?.buildings)),
      ]
      const res = await client.query(
        `UPDATE layer.spf_plan_fac SET
           workload_m = $2, cost_mil = $3, done_rate = $4,
           after5_qty = $5, after5_cost_mil = $6,
           y1_qty = $7, y1_cost_mil = $8, y2_qty = $9, y2_cost_mil = $10,
           y3_qty = $11, y3_cost_mil = $12, y4_qty = $13, y4_cost_mil = $14,
           y5_qty = $15, y5_cost_mil = $16,
           effect_people = $17, effect_farm_ha = $18, effect_building = $19
         WHERE id = ANY($1::bigint[])`,
        [ids, ...values]
      )
      updated += res.rowCount ?? 0
    }
    await client.query('COMMIT')
    return { success: true, updated }
  } catch (e: unknown) {
    await client.query('ROLLBACK').catch(() => undefined)
    return { success: false, error: errMsg(e) }
  } finally {
    client.release()
  }
}

/** @deprecated 연도구간 테이블 제거 — 호출 시 안내 */
export async function createPlanPeriod(_params?: {
  startYear?: number
  endYear?: number
}): Promise<Fail> {
  return { success: false, error: '연도 등록은 사용하지 않습니다. 시작·종료연도는 정비계획 행에 있습니다.' }
}

/**
 * 정비계획에 들어 있는 업무 키(시설명|점검년도, 소교량은 통합시설명|점검년도).
 * 이관 «포함됨» 표시용.
 */
export async function getPlannedCodes(): Promise<{ success: true; codes: string[] } | Fail> {
  try {
    const r = await pool.query<{ name_key: string | null; check_year: number | null }>(
      `
      SELECT DISTINCT
        COALESCE(NULLIF(btrim(group_name), ''), NULLIF(btrim(sisul_name), ''), cons_code) AS name_key,
        check_year
      FROM layer.spf_plan_fac
      WHERE COALESCE(NULLIF(btrim(group_name), ''), NULLIF(btrim(sisul_name), ''), cons_code) IS NOT NULL
      `
    )
    return {
      success: true,
      codes: r.rows
        .map((x) => planBizKey(x.name_key, x.check_year))
        .filter((k) => k !== '|'),
    }
  } catch (e: unknown) {
    return { success: false, error: errMsg(e) }
  }
}

/**
 * 안전점검 이관 — 일반 시설은 1시설 1행.
 * 소교량은 리 묶음(통합시설명)당 1행만: cons_code=통합시설명, sisul_name 비움.
 */
export async function transferToPlan(params: {
  facilityIds?: string[]
  /** 보고서 점검년도 — 있으면 업무 키·저장 값으로 우선 */
  checkYear?: number | null
}): Promise<
  | {
      success: true
      addedFacilities: number
      addedGroups: number
      alreadyCount: number
      skipped: number
    }
  | Fail
> {
  const ids = [...new Set((params?.facilityIds ?? []).map((x) => String(x).trim()).filter(Boolean))]
  const consCodes = ids.filter((id) => parseSpfFacilityUiId(id)?.kind === 'cons')
  const skipped = ids.length - consCodes.length
  const paramYear =
    params?.checkYear == null || !Number.isFinite(Number(params.checkYear))
      ? null
      : Number(params.checkYear)
  try {
    if (consCodes.length === 0) {
      return { success: true, addedFacilities: 0, addedGroups: 0, alreadyCount: 0, skipped }
    }

    /** 이관 전에 예전 개별 소교량 행을 통합 1행으로 맞춤 */
    const cons = await consolidateBridgePlanRows()
    if (!cons.success) return cons

    const facRes = await pool.query<{
      cons_code: string
      sisul_name: string | null
      type: string
      ri: string | null
      check_year: number | null
    }>(
      `
      SELECT DISTINCT ON (cons_code)
             cons_code, sisul_name, type, ri, check_year
      FROM (${facUnionSql()}) f
      WHERE cons_code = ANY($1::text[])
      ORDER BY cons_code, check_year DESC NULLS LAST
      `,
      [consCodes]
    )

    const exist = await pool.query<{ name_key: string | null; check_year: number | null }>(
      `
      SELECT DISTINCT
        COALESCE(NULLIF(btrim(group_name), ''), NULLIF(btrim(sisul_name), ''), cons_code) AS name_key,
        check_year
      FROM layer.spf_plan_fac
      `
    )
    const existSet = new Set(
      exist.rows.map((r) => planBizKey(r.name_key, r.check_year)).filter((k) => k !== '|'),
    )

    /** 기존 행의 시작·종료연도(있으면 이관 행에도 맞춤) */
    const yr = await pool.query<{ start_year: number | null; end_year: number | null }>(
      `SELECT start_year, end_year FROM layer.spf_plan_fac
       WHERE start_year IS NOT NULL ORDER BY id DESC LIMIT 1`
    )
    const startYear = yr.rows[0]?.start_year ?? 2026
    const endYear = yr.rows[0]?.end_year ?? 2030

    type BridgeBucket = { groupName: string; checkYear: number | null; memberCount: number }
    const bridgeBuckets = new Map<string, BridgeBucket>()
    const normals: typeof facRes.rows = []
    let addedFacilities = 0
    let addedGroups = 0
    let alreadyCount = 0

    for (const f of facRes.rows) {
      if (f.type === '소교량') {
        const ri = String(f.ri ?? '').trim() || bridgeRiOfName(String(f.sisul_name ?? ''))
        if (!ri) continue
        const groupName = bridgeGroupCodeOfRi(ri)
        if (!groupName.endsWith(BRIDGE_GROUP_SUFFIX) || groupName === BRIDGE_GROUP_SUFFIX) continue
        const checkYear = paramYear ?? f.check_year
        const key = planBizKey(groupName, checkYear)
        const cur = bridgeBuckets.get(key)
        if (cur) cur.memberCount += 1
        else bridgeBuckets.set(key, { groupName, checkYear, memberCount: 1 })
        continue
      }
      normals.push(f)
    }

    for (const f of normals) {
      const sisulName = String(f.sisul_name ?? '').trim() || null
      const checkYear = paramYear ?? f.check_year
      const bizKey = planBizKey(sisulName || f.cons_code, checkYear)
      if (existSet.has(bizKey)) {
        alreadyCount += 1
        continue
      }
      await pool.query(
        `INSERT INTO layer.spf_plan_fac (
           cons_code, fac_type, sisul_name, group_name, check_year, start_year, end_year
         ) VALUES ($1,$2,$3,NULL,$4,$5,$6)`,
        [f.cons_code, f.type, sisulName, checkYear, startYear, endYear]
      )
      addedFacilities += 1
      existSet.add(bizKey)
    }

    for (const g of bridgeBuckets.values()) {
      const bizKey = planBizKey(g.groupName, g.checkYear)
      if (existSet.has(bizKey)) {
        alreadyCount += g.memberCount
        continue
      }
      await pool.query(
        `INSERT INTO layer.spf_plan_fac (
           cons_code, fac_type, sisul_name, group_name, check_year, start_year, end_year
         ) VALUES ($1,'소교량',NULL,$1,$2,$3,$4)`,
        [g.groupName, g.checkYear, startYear, endYear]
      )
      addedGroups += 1
      existSet.add(bizKey)
    }

    return {
      success: true,
      addedFacilities,
      addedGroups,
      alreadyCount,
      skipped,
    }
  } catch (e: unknown) {
    return { success: false, error: errMsg(e) }
  }
}
