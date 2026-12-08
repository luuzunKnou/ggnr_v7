/**
 * 소규모 공공시설 — 시설 현재 1건 갱신 규칙 (순수 함수, DB·서버 의존 없음).
 *
 * - 안전점검일은 «연도만 / 연-월 / 연-월-일» 문자열이 섞여 있어 비교용 숫자(YYYYMMDD)로 바꾼다.
 *   월·일이 없으면 00 으로 채워 같은 해라도 날짜가 있는 쪽이 더 늦다.
 * - SHP 업로드: 업로드 점검일이 현재보다 늦을 때만 현재 값을 바꾼다.
 *   더 이르면 현재 값을 유지하고 이력 전용으로 남긴다. 같거나 업로드 점검일이 비어 있으면 현재 값 유지.
 * - 시스템 직접 수정은 점검일 비교 없이 즉시 반영한다.
 */

/** 이력 전용 로그의 상세 컬럼명 — 되돌리기 대상에서 제외(dataHistoryService NON_TABLE_REVERT_COLS) */
export const SPF_HISTORY_ONLY_COL = 'history_only'

/** 이력 전용 로그 내용 접두 */
export const SPF_HISTORY_ONLY_TAG = '[이력 전용]'

/** 삭제 대신 쓰는 구분 값 */
export const SPF_EXCLUDED = '제외'

/** 제외 해제 시 로그에 직전 값이 없을 때 */
export const SPF_RESTORE_DEFAULT = '일반'

/** 점검일 문자열 → YYYYMMDD(월·일 없으면 00). 해석 불가·빈 값은 null */
export function spfSurvDateNum(raw: unknown): number | null {
  const s = String(raw ?? '').trim()
  if (!s) return null
  const m = s.match(/(\d{4})\D?(\d{1,2})?\D?(\d{1,2})?/)
  if (!m) return null
  const y = Number(m[1])
  if (!Number.isFinite(y) || y < 1900 || y > 2200) return null
  const mo = m[2] ? Number(m[2]) : 0
  const d = m[3] ? Number(m[3]) : 0
  if (mo > 12 || d > 31) return null
  return y * 10000 + mo * 100 + d
}

/** 점검일 문자열 → 연도 (없으면 '') */
export function spfSurvYear(raw: unknown): string {
  const n = spfSurvDateNum(raw)
  return n == null ? '' : String(Math.floor(n / 10000))
}

export type SpfUploadDecision = 'update' | 'history-only' | 'keep'

/**
 * SHP 업로드 점검일 비교.
 * - 업로드 점검일 없음 → keep
 * - 현재 점검일 없음, 업로드 있음 → update
 * - 업로드 > 현재 → update / 업로드 < 현재 → history-only / 같음 → keep
 */
export function decideSpfUpload(uploadedSurvDate: unknown, currentSurvDate: unknown): SpfUploadDecision {
  const up = spfSurvDateNum(uploadedSurvDate)
  if (up == null) return 'keep'
  const cur = spfSurvDateNum(currentSurvDate)
  if (cur == null) return 'update'
  if (up > cur) return 'update'
  if (up < cur) return 'history-only'
  return 'keep'
}

/** SQL — 점검일 문자열 → YYYYMMDD 숫자 (월·일 없으면 00, 해석 불가는 NULL). spfSurvDateNum 의 SQL 판 */
export function spfSurvNumSql(alias: string): string {
  const col = `btrim(${alias}.surv_date::text)`
  return `(CASE
    WHEN btrim(COALESCE(${alias}.surv_date::text, '')) ~ '^[0-9]{4}'
    THEN (substring(${col} from '^([0-9]{4})')::int * 10000
          + COALESCE(NULLIF(substring(${col} from '^[0-9]{4}\\D?([0-9]{1,2})'), '')::int, 0) * 100
          + COALESCE(NULLIF(substring(${col} from '^[0-9]{4}\\D?[0-9]{1,2}\\D?([0-9]{1,2})'), '')::int, 0))
    ELSE NULL
  END)`
}

/** SQL — 업로드(t) 점검일이 현재(e)보다 늦거나 현재가 비어 있는 행 (decideSpfUpload 의 'update') */
export function spfNewerSurvSql(uploadAlias: string, currentAlias: string): string {
  const up = spfSurvNumSql(uploadAlias)
  const cur = spfSurvNumSql(currentAlias)
  return `(${up} IS NOT NULL AND (${cur} IS NULL OR ${up} > ${cur}))`
}

/** SQL — 업로드(t) 점검일이 현재(e)보다 이른 행, 둘 다 있을 때만 (decideSpfUpload 의 'history-only') */
export function spfOlderSurvSql(uploadAlias: string, currentAlias: string): string {
  const up = spfSurvNumSql(uploadAlias)
  const cur = spfSurvNumSql(currentAlias)
  return `(${up} IS NOT NULL AND ${cur} IS NOT NULL AND ${up} < ${cur})`
}

/** 소교량 통합 이름 접미 (화면 표시용 — 저장하지 않음) */
export const SPF_BRIDGE_GROUP_SUFFIX = '_소교량_통합'

/** 5년 구간 표시 문자열 */
export function spfPeriodLabel(startYear: number, endYear: number): string {
  return `${startYear}~${endYear}`
}

/**
 * 점검연도(보고서·이관 기준)가 속한 5년 구간.
 * 기존 구간 중 연도를 포함하는 것이 있으면 그것을, 없으면 연도부터 5년.
 * 연도가 없으면 가장 늦은 기존 구간, 그것도 없으면 현재 연도부터 5년.
 */
export function spfPeriodForYear(
  year: number | null | undefined,
  existing: Array<{ startYear: number; endYear: number }>,
  nowYear: number = new Date().getFullYear()
): { startYear: number; endYear: number } {
  const y = year != null && Number.isFinite(Number(year)) ? Number(year) : null
  if (y != null) {
    const hit = existing.find((p) => p.startYear <= y && y <= p.endYear)
    if (hit) return { startYear: hit.startYear, endYear: hit.endYear }
    return { startYear: y, endYear: y + 4 }
  }
  const last = [...existing].sort((a, b) => b.startYear - a.startYear)[0]
  if (last) return { startYear: last.startYear, endYear: last.endYear }
  return { startYear: nowYear, endYear: nowYear + 4 }
}
