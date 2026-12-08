/**
 * 소규모 공공시설 — 시설 현재 1건 운영 규칙 (제외·복원·이력 전용 기록·점검연도별 복원 조회).
 * - 삭제는 하지 않고 구분(candidate)을 «제외»로 바꾼다. 제외 해제는 로그의 직전 값으로 되돌리고, 없으면 «일반».
 * - 변경 내역은 기존 data_log / data_detail_log 를 그대로 쓴다.
 * - SHP 업로드에서 점검일이 더 이른 행은 현재 값을 바꾸지 않고 «이력 전용» 로그로만 남긴다(되돌리기 대상 아님).
 * - 과거 점검연도 조회는 현재 행 + 변경 로그로 복원한다.
 */
import { pool } from '@/database/db'
import { getSessionUsrId } from '@/lib/auth/guard'
import { SPF_TYPE_TABLES, parseSpfFacilityUiId, spfTypeTableByName } from '@/lib/smallPublicTypeTables'
import {
  SPF_EXCLUDED,
  SPF_HISTORY_ONLY_COL,
  SPF_HISTORY_ONLY_TAG,
  SPF_RESTORE_DEFAULT,
  spfSurvYear,
} from '@/lib/smallPublicSpfSync'
import { recordDataLog, type DataLogSource } from './dataLogService'

type Fail = { success: false; error: string }

const errMsg = (e: unknown) => (e instanceof Error ? e.message : String(e))

type FacRef = {
  table: string
  localId: number
  sisulName: string
  consCode: string
  candidate: string
}

/** 시설 id(관리번호 또는 excl:테이블:번호) → 시설 행 위치 */
async function resolveFacRef(facilityId: string): Promise<FacRef | null> {
  const parsed = parseSpfFacilityUiId(facilityId)
  if (!parsed) return null
  type Row = { ogc_fid: number; sisul_name: string | null; cons_code: string | null; candidate: string | null }
  if (parsed.kind === 'excl') {
    const meta = spfTypeTableByName(parsed.table)
    if (!meta) return null
    const r = await pool.query<Row>(
      `SELECT ogc_fid, sisul_name, cons_code, candidate FROM layer.${meta.table} WHERE ogc_fid = $1`,
      [parsed.localId]
    )
    const x = r.rows[0]
    return x
      ? {
          table: meta.table,
          localId: Number(x.ogc_fid),
          sisulName: String(x.sisul_name ?? '').trim(),
          consCode: String(x.cons_code ?? '').trim(),
          candidate: String(x.candidate ?? '').trim(),
        }
      : null
  }
  for (const t of SPF_TYPE_TABLES) {
    const r = await pool.query<Row>(
      `SELECT ogc_fid, sisul_name, cons_code, candidate FROM layer.${t.table} WHERE cons_code = $1 LIMIT 1`,
      [parsed.consCode]
    )
    const x = r.rows[0]
    if (x) {
      return {
        table: t.table,
        localId: Number(x.ogc_fid),
        sisulName: String(x.sisul_name ?? '').trim(),
        consCode: String(x.cons_code ?? '').trim(),
        candidate: String(x.candidate ?? '').trim(),
      }
    }
  }
  return null
}

async function currentUser(): Promise<string | null> {
  try {
    return await getSessionUsrId()
  } catch {
    return null
  }
}

async function logCandidateChange(ref: FacRef, before: string, after: string, label: string): Promise<void> {
  await recordDataLog({
    source: '시스템',
    type: '수정',
    user: await currentUser(),
    tableName: ref.table,
    keyField: 'sisul_name',
    keyValue: ref.sisulName,
    oldData: { candidate: before },
    newData: { candidate: after },
    contents: `${label} | ${ref.sisulName}`,
  }).catch(() => undefined)
}

/** 시설 제외 — 삭제 대신 구분을 «제외»로. 정비계획에 들어 있는 시설은 거절한다. */
export async function excludeFacility(params: { facilityId?: string }): Promise<{ success: true } | Fail> {
  try {
    const ref = await resolveFacRef(String(params?.facilityId ?? ''))
    if (!ref) return { success: false, error: '시설을 찾을 수 없습니다.' }
    if (!ref.sisulName) return { success: false, error: '시설명이 없는 시설은 제외할 수 없습니다.' }
    if (ref.candidate === SPF_EXCLUDED) return { success: true }
    const planned = await pool.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM layer.spf_plan_fac WHERE sisul_name = $1`,
      [ref.sisulName]
    )
    if ((planned.rows[0]?.n ?? 0) > 0) {
      return { success: false, error: '정비계획에 포함된 시설은 제외할 수 없습니다.' }
    }
    await pool.query(`UPDATE layer.${ref.table} SET candidate = $2 WHERE sisul_name = $1`, [ref.sisulName, SPF_EXCLUDED])
    await logCandidateChange(ref, ref.candidate, SPF_EXCLUDED, '시설 제외')
    return { success: true }
  } catch (e: unknown) {
    return { success: false, error: errMsg(e) }
  }
}

/** 제외 해제 — 로그에 남은 직전 구분 값으로 복원, 없으면 «일반» */
export async function restoreFacility(params: {
  facilityId?: string
}): Promise<{ success: true; candidate: string } | Fail> {
  try {
    const ref = await resolveFacRef(String(params?.facilityId ?? ''))
    if (!ref) return { success: false, error: '시설을 찾을 수 없습니다.' }
    if (ref.candidate !== SPF_EXCLUDED) return { success: false, error: '제외 상태가 아닌 시설입니다.' }
    const last = await pool.query<{ dd_before: string | null }>(
      `
      SELECT dd.dd_before
      FROM public.data_detail_log dd
      JOIN public.data_log dl ON dl.dl_key = dd.dd_dl_key
      WHERE lower(dl.dl_table_name) = $1
        AND dl.dl_key_value = ANY($2::text[])
        AND dd.dd_col_name = 'candidate'
        AND dd.dd_after = $3
      ORDER BY dl.dl_key DESC
      LIMIT 1
      `,
      [ref.table, [ref.sisulName, ref.consCode].filter(Boolean), SPF_EXCLUDED]
    )
    const prev = String(last.rows[0]?.dd_before ?? '').trim()
    const restored = prev && prev !== SPF_EXCLUDED ? prev : SPF_RESTORE_DEFAULT
    await pool.query(`UPDATE layer.${ref.table} SET candidate = $2 WHERE sisul_name = $1`, [ref.sisulName, restored])
    await logCandidateChange(ref, SPF_EXCLUDED, restored, '시설 제외 해제')
    return { success: true, candidate: restored }
  } catch (e: unknown) {
    return { success: false, error: errMsg(e) }
  }
}

/**
 * 이력 전용 로그 — 점검일이 더 이른 업로드 값. 현재 행은 바꾸지 않고, 되돌리기 대상에서도 제외된다.
 * 같은 시설·점검일·출처의 이력 전용 로그가 이미 있으면 다시 쓰지 않는다.
 */
export async function recordSpfHistoryOnly(params: {
  table: string
  sisulName: string
  survDate: string
  /** 업로드된 값(컬럼명 → 값) — 점검일 포함 */
  uploaded: Record<string, string | null>
  /** 현재 값 — 비교 표시용 */
  current?: Record<string, string | null>
  source?: DataLogSource
  batchKey?: string | null
}): Promise<{ success: boolean; skipped?: boolean; error?: string }> {
  const meta = spfTypeTableByName(params.table)
  const name = String(params.sisulName ?? '').trim()
  if (!meta || !name) return { success: false, error: '테이블·시설명이 필요합니다.' }
  const source = params.source ?? 'SHP 업로드'
  const survDate = String(params.survDate ?? '').trim()
  try {
    const dup = await pool.query(
      `
      SELECT 1 FROM public.data_log dl
      JOIN public.data_detail_log dd ON dd.dd_dl_key = dl.dl_key
      WHERE lower(dl.dl_table_name) = $1 AND dl.dl_key_value = $2
        AND dd.dd_col_name = $3 AND dd.dd_item = 'surv_date' AND dd.dd_after = $4
        AND dl.dl_source = $5
      LIMIT 1
      `,
      [meta.table, name, SPF_HISTORY_ONLY_COL, survDate, source]
    )
    if (dup.rows.length > 0) return { success: true, skipped: true }
    const details = Object.entries(params.uploaded).map(([col, after]) => ({
      item: col,
      before: params.current?.[col] ?? null,
      after: after ?? null,
      colName: SPF_HISTORY_ONLY_COL,
    }))
    if (!details.some((d) => d.item === 'surv_date')) {
      details.unshift({ item: 'surv_date', before: params.current?.surv_date ?? null, after: survDate, colName: SPF_HISTORY_ONLY_COL })
    }
    const out = await recordDataLog({
      source,
      type: '수정',
      user: await currentUser(),
      tableName: meta.table,
      keyField: 'sisul_name',
      keyValue: name,
      batchKey: params.batchKey ?? null,
      contents: `${SPF_HISTORY_ONLY_TAG} 점검일 ${survDate} | ${name}`,
      details,
    })
    return { success: out.success, error: out.error }
  } catch (e: unknown) {
    return { success: false, error: errMsg(e) }
  }
}

type LogDetailRow = {
  dl_key: number
  dd_col_name: string | null
  dd_item: string | null
  dd_before: string | null
  dd_after: string | null
}

/** 시설 로그 상세 — 최신 로그부터 */
async function loadFacilityLogDetails(ref: FacRef): Promise<Map<number, LogDetailRow[]>> {
  const res = await pool.query<LogDetailRow>(
    `
    SELECT dl.dl_key, dd.dd_col_name, dd.dd_item, dd.dd_before, dd.dd_after
    FROM public.data_log dl
    JOIN public.data_detail_log dd ON dd.dd_dl_key = dl.dl_key
    WHERE lower(dl.dl_table_name) = $1
      AND dl.dl_key_value = ANY($2::text[])
    ORDER BY dl.dl_key DESC, dd.dd_key
    `,
    [ref.table, [ref.sisulName, ref.consCode, String(ref.localId)].filter(Boolean)]
  )
  const out = new Map<number, LogDetailRow[]>()
  for (const r of res.rows) {
    const list = out.get(Number(r.dl_key)) ?? []
    list.push(r)
    out.set(Number(r.dl_key), list)
  }
  return out
}

const colOf = (d: LogDetailRow) => String(d.dd_col_name || d.dd_item || '').trim()

/** 현재 행 속성(문자열) — 지오메트리 제외 */
async function loadCurrentValues(ref: FacRef): Promise<Record<string, string | null>> {
  const r = await pool.query<Record<string, unknown>>(
    `SELECT * FROM layer.${ref.table} WHERE ogc_fid = $1`,
    [ref.localId]
  )
  const row = r.rows[0] ?? {}
  const out: Record<string, string | null> = {}
  for (const [k, v] of Object.entries(row)) {
    if (k === 'geom') continue
    out[k] = v == null ? null : String(v)
  }
  return out
}

type AsOfResult = {
  source: 'current' | 'log' | 'history-only'
  /** 요청 연도의 점검 기록이 실제로 있는 값이면 true */
  exact: boolean
  values: Record<string, string | null>
}

/**
 * 현재 값에서 최신 로그부터 되돌리며 점검연도가 요청 연도 이하가 되는 시점의 값.
 * 해당 연도의 이력 전용 로그가 있고 복원된 값의 점검연도가 다르면 이력 전용 값으로 덮어 보여 준다.
 */
function computeAsOf(
  currentValues: Record<string, string | null>,
  logs: Map<number, LogDetailRow[]>,
  year: string
): AsOfResult {
  const state = { ...currentValues }
  const histOnly: Array<Record<string, string | null>> = []
  let source: AsOfResult['source'] = 'current'
  let reached = spfSurvYear(state.surv_date) !== '' && spfSurvYear(state.surv_date) <= year

  for (const details of logs.values()) {
    if (details.some((d) => colOf(d) === SPF_HISTORY_ONLY_COL)) {
      const snap: Record<string, string | null> = {}
      for (const d of details) snap[String(d.dd_item ?? '').trim()] = d.dd_after
      histOnly.push(snap)
      continue
    }
    if (reached) continue
    for (const d of details) {
      const c = colOf(d)
      if (c) state[c] = d.dd_before
    }
    source = 'log'
    const y = spfSurvYear(state.surv_date)
    if (y !== '' && y <= year) reached = true
  }

  const stateYear = spfSurvYear(state.surv_date)
  const hit = histOnly.find((h) => spfSurvYear(h.surv_date) === year)
  if (hit && stateYear !== year) {
    return { source: 'history-only', exact: true, values: { ...state, ...hit } }
  }
  return { source, exact: reached && stateYear === year, values: state }
}

/** 로그에 남은 점검연도(현재 점검일 포함) 목록 — 최신순 */
function collectSurvYears(currentValues: Record<string, string | null>, logs: Map<number, LogDetailRow[]>): string[] {
  const years = new Set<string>()
  const curYear = spfSurvYear(currentValues.surv_date)
  if (curYear) years.add(curYear)
  for (const details of logs.values()) {
    for (const d of details) {
      if (colOf(d) !== 'surv_date' && d.dd_item !== 'surv_date') continue
      const a = spfSurvYear(d.dd_after)
      const b = spfSurvYear(d.dd_before)
      if (a) years.add(a)
      if (b) years.add(b)
    }
  }
  return [...years].sort((x, y) => y.localeCompare(x))
}

/**
 * 점검연도 목록 — 현재 점검일 + 변경 로그(이력 전용 포함)에 남은 점검일의 연도.
 */
export async function getFacilityYearVersions(params: {
  facilityId?: string
}): Promise<{ success: true; years: string[]; current: string } | Fail> {
  try {
    const ref = await resolveFacRef(String(params?.facilityId ?? ''))
    if (!ref) return { success: false, error: '시설을 찾을 수 없습니다.' }
    const cur = await loadCurrentValues(ref)
    const logs = await loadFacilityLogDetails(ref)
    return { success: true, years: collectSurvYears(cur, logs), current: spfSurvYear(cur.surv_date) }
  } catch (e: unknown) {
    return { success: false, error: errMsg(e) }
  }
}

/** 점검연도 기준 값 복원 (한 연도) */
export async function getFacilityAsOf(params: {
  facilityId?: string
  year?: string | number
}): Promise<({ success: true; year: string } & AsOfResult) | Fail> {
  try {
    const year = String(params?.year ?? '').trim()
    if (!/^\d{4}$/.test(year)) return { success: false, error: '점검연도가 올바르지 않습니다.' }
    const ref = await resolveFacRef(String(params?.facilityId ?? ''))
    if (!ref) return { success: false, error: '시설을 찾을 수 없습니다.' }
    const logs = await loadFacilityLogDetails(ref)
    return { success: true, year, ...computeAsOf(await loadCurrentValues(ref), logs, year) }
  } catch (e: unknown) {
    return { success: false, error: errMsg(e) }
  }
}

/**
 * 상세 화면용 — 현재 점검연도를 뺀 과거 점검연도별 복원 값 (점검 기록이 실제로 있는 연도만).
 * 시설 현재 1건 구조에서 과거 점검·평가 목록을 현재 행 + 로그로 보여 주기 위함.
 */
export async function getFacilityPastVersions(params: {
  facilityId?: string
}): Promise<
  | {
      success: true
      localId: number
      versions: Array<{ year: string; source: AsOfResult['source']; values: Record<string, string | null> }>
    }
  | Fail
> {
  try {
    const ref = await resolveFacRef(String(params?.facilityId ?? ''))
    if (!ref) return { success: false, error: '시설을 찾을 수 없습니다.' }
    const cur = await loadCurrentValues(ref)
    const logs = await loadFacilityLogDetails(ref)
    const curYear = spfSurvYear(cur.surv_date)
    const versions: Array<{ year: string; source: AsOfResult['source']; values: Record<string, string | null> }> = []
    for (const y of collectSurvYears(cur, logs)) {
      if (y === curYear) continue
      const r = computeAsOf(cur, logs, y)
      if (r.exact) versions.push({ year: y, source: r.source, values: r.values })
    }
    return { success: true, localId: ref.localId, versions }
  } catch (e: unknown) {
    return { success: false, error: errMsg(e) }
  }
}
