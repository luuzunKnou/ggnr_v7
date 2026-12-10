/**
 * 지하수 개발허가 상태 — DB 컬럼이 아니라 속성으로 자동 계산.
 * 우선순위(위→아래 첫 일치):
 * 1. 허가취소 = Y → 허가취소
 * 2. 폐공발생일 존재 → 폐공
 * 3. 종료신고일 존재 → 종료
 * 4. 준공처리여부 = N → 준공대기  (만료보다 우선)
 * 5. 허가유효종료일 < 오늘 → 유효기간만료
 * 6. 그 외 → 사용중
 */

export type GroundwaterPermitStatusCode =
  | 'cancelled'
  | 'abandoned'
  | 'ended'
  | 'pendingCompletion'
  | 'expired'
  | 'inUse'

export type GroundwaterPermitStatusLabel =
  | '허가취소'
  | '폐공'
  | '종료'
  | '준공대기'
  | '유효기간만료'
  | '사용중'

export type GroundwaterPermitStatus = {
  code: GroundwaterPermitStatusCode
  label: GroundwaterPermitStatusLabel
}

export type GroundwaterPermitStatusInput = {
  permit_cancel?: string | null
  abandon_date?: string | null
  end_report_date?: string | null
  completion_process_yn?: string | null
  permit_end_date?: string | null
}

function hasText(value: string | null | undefined): boolean {
  const s = String(value ?? '').trim()
  return s.length > 0 && s !== '-'
}

/** 허가취소 = Y (원본에 «허가취소» 문구만 있는 경우 포함) */
function isPermitCancelled(value: string | null | undefined): boolean {
  const raw = String(value ?? '').trim()
  if (!raw || raw === '-') return false
  const s = raw.toUpperCase()
  if (s === 'Y' || s === 'YES' || s === 'TRUE' || s === '1' || raw === '예') return true
  return raw.includes('허가취소')
}

/**
 * 준공처리여부 = N → 준공대기
 * 원본 CSV는 Y/N 대신 «미준공» / «준공» 표기를 쓰는 경우가 많음
 */
function isPendingCompletion(value: string | null | undefined): boolean {
  const raw = String(value ?? '').trim()
  if (!raw || raw === '-') return false
  const s = raw.toUpperCase()
  if (s === 'N' || s === 'NO' || s === 'FALSE' || s === '0' || raw === '아니오') return true
  if (raw.includes('미준공')) return true
  return false
}

/** YYYYMMDD / YYYY-MM-DD → YYYYMMDD, 파싱 실패 시 null */
export function parseYmd(value: string | null | undefined): string | null {
  if (!hasText(value)) return null
  const digits = String(value).replace(/\D/g, '')
  if (digits.length < 8) return null
  const ymd = digits.slice(0, 8)
  const y = Number(ymd.slice(0, 4))
  const m = Number(ymd.slice(4, 6))
  const d = Number(ymd.slice(6, 8))
  if (!y || m < 1 || m > 12 || d < 1 || d > 31) return null
  return ymd
}

function todayYmd(now: Date = new Date()): string {
  const y = now.getFullYear()
  const m = String(now.getMonth() + 1).padStart(2, '0')
  const d = String(now.getDate()).padStart(2, '0')
  return `${y}${m}${d}`
}

export function resolveGroundwaterPermitStatus(
  row: GroundwaterPermitStatusInput,
  now: Date = new Date()
): GroundwaterPermitStatus {
  if (isPermitCancelled(row.permit_cancel)) {
    return { code: 'cancelled', label: '허가취소' }
  }
  if (hasText(row.abandon_date)) {
    return { code: 'abandoned', label: '폐공' }
  }
  if (hasText(row.end_report_date)) {
    return { code: 'ended', label: '종료' }
  }
  if (isPendingCompletion(row.completion_process_yn)) {
    return { code: 'pendingCompletion', label: '준공대기' }
  }
  const end = parseYmd(row.permit_end_date)
  if (end && end < todayYmd(now)) {
    return { code: 'expired', label: '유효기간만료' }
  }
  return { code: 'inUse', label: '사용중' }
}

/** 목록·상단 필터 상태 칩 — 기존 색 + 연한 외곽선 */
export function groundwaterPermitStatusClass(code: GroundwaterPermitStatusCode): string {
  switch (code) {
    case 'inUse':
      return 'border border-emerald-200/80 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300'
    case 'pendingCompletion':
      return 'border border-sky-200/80 bg-sky-50 text-sky-700 dark:border-sky-800 dark:bg-sky-950/40 dark:text-sky-300'
    case 'expired':
      return 'border border-amber-200/80 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300'
    case 'ended':
      return 'border border-border/60 bg-muted text-muted-foreground'
    case 'abandoned':
      return 'border border-rose-200/80 bg-rose-50 text-rose-700 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-300'
    case 'cancelled':
      return 'border border-orange-200/80 bg-orange-50 text-orange-700 dark:border-orange-800 dark:bg-orange-950/40 dark:text-orange-300'
    default:
      return 'border border-border/60 bg-muted text-muted-foreground'
  }
}

/** 표시용 날짜 YYYY-MM-DD (실패 시 원문 trim) */
export function formatGroundwaterPermitDate(value: string | null | undefined): string {
  const ymd = parseYmd(value)
  if (!ymd) {
    const s = String(value ?? '').trim()
    return s
  }
  return `${ymd.slice(0, 4)}-${ymd.slice(4, 6)}-${ymd.slice(6, 8)}`
}
