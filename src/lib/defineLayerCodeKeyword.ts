/**
 * 통합검색 — CODE 필드 한글명 → 저장 코드 매칭 (시설·관망 등 공통)
 */
import { readDefineLayerCodes } from '@/lib/defineLayerCodeFiles'
import { listHjdCdeCodes } from '@/lib/hjdCde'

export function isDefineCodeFieldType(typeRaw: unknown): boolean {
  const t = String(typeRaw ?? '')
    .trim()
    .toUpperCase()
  return t === 'CODE' || t.startsWith('CODE:')
}

/** CODE 필드 코드목록 — hjd_cde 는 유틸 파일, 그 외는 레이어별 codes */
export function loadDefineFieldCodesForKeyword(
  fieldsTable: string,
  fieldName: string
): Array<{ code: string; kor: string }> {
  const fn = String(fieldName ?? '').trim()
  if (!fn) return []
  if (fn.toLowerCase() === 'hjd_cde') {
    return listHjdCdeCodes().map((r) => ({
      code: String(r.define_code_name ?? '').trim(),
      kor: String(r.define_code_kor_name ?? '').trim(),
    }))
  }
  const tableField = `${fieldsTable}__${fn}`.replace(/[^a-zA-Z0-9_-]/g, '')
  const rows = readDefineLayerCodes(tableField)
  const out: Array<{ code: string; kor: string }> = []
  for (const row of rows) {
    const code = String(row.define_code_name ?? '').trim()
    if (!code) continue
    out.push({
      code,
      kor: String(row.define_code_kor_name ?? '').trim(),
    })
  }
  return out
}

/** 한글명(또는 코드값)에 keyword 포함 → DB 저장 코드 목록 (IN 절용, 상한 500) */
export function matchCodesByKeyword(
  codes: Array<{ code: string; kor: string }>,
  keyword: string
): string[] {
  const kw = String(keyword ?? '')
    .trim()
    .toLowerCase()
  if (!kw || codes.length === 0) return []
  const seen = new Set<string>()
  const matched: string[] = []
  for (const row of codes) {
    const code = row.code
    if (!code || seen.has(code)) continue
    const korLc = row.kor.toLowerCase()
    const codeLc = code.toLowerCase()
    if (!korLc.includes(kw) && !codeLc.includes(kw)) continue
    seen.add(code)
    matched.push(code)
    if (matched.length >= 500) break
  }
  return matched
}

/**
 * CODE 필드 한글명 기준 정렬용 VALUES JOIN.
 * localeCompare('ko')로 순번(sk)을 매긴 뒤 ORDER BY alias.sk 에 사용.
 */
export function buildCodeLabelSortJoin(opts: {
  fieldsTable: string
  fieldName: string
  physicalCol: string
  alias: string
  esc: (s: string) => string
}): { joinSql: string; orderExpr: string } | null {
  const codes = loadDefineFieldCodesForKeyword(opts.fieldsTable, opts.fieldName)
  const byCode = new Map<string, string>()
  for (const row of codes) {
    const code = String(row.code ?? '').trim()
    if (!code || byCode.has(code)) continue
    const kor = String(row.kor ?? '').trim()
    byCode.set(code, kor || code)
  }
  if (byCode.size === 0) return null

  const sorted = [...byCode.entries()].sort((a, b) => {
    const byLabel = a[1].localeCompare(b[1], 'ko')
    return byLabel !== 0 ? byLabel : a[0].localeCompare(b[0], 'ko')
  })

  const alias = String(opts.alias ?? '')
    .replace(/[^a-zA-Z0-9_]/g, '')
    .slice(0, 32)
  if (!alias) return null

  const valuesSql = sorted
    .map(([code], i) => `('${opts.esc(code)}', ${i})`)
    .join(', ')
  const col = opts.physicalCol.replace(/"/g, '""')

  return {
    joinSql: `LEFT JOIN (VALUES ${valuesSql}) AS ${alias}(code, sk) ON COALESCE(t."${col}"::text,'') = ${alias}.code`,
    orderExpr: `${alias}.sk`,
  }
}

function collectCodeKeywordMatches(opts: {
  fieldsTable: string
  defineFields: Array<Record<string, unknown>>
  keyword: string
  resolveCol?: (fieldName: string) => string | null
  skipField?: (fieldNameLower: string) => boolean
}): Array<{ col: string; codes: string[] }> {
  const keyword = String(opts.keyword ?? '').trim()
  if (!keyword || !opts.fieldsTable) return []
  const out: Array<{ col: string; codes: string[] }> = []
  for (const f of opts.defineFields) {
    const fn = String(f.define_field_name ?? '').trim()
    if (!fn || !isDefineCodeFieldType(f.define_field_type)) continue
    const fnLc = fn.toLowerCase()
    if (opts.skipField?.(fnLc)) continue
    const col = opts.resolveCol ? opts.resolveCol(fn) : fn
    if (!col) continue
    const matched = matchCodesByKeyword(
      loadDefineFieldCodesForKeyword(opts.fieldsTable, fn),
      keyword
    )
    if (matched.length === 0) continue
    out.push({ col, codes: matched })
  }
  return out
}

/**
 * define CODE 필드 → `COALESCE(t."col"::text,'') IN (...)` SQL 조각들.
 * skipField: 컬럼 미존재 등 제외 (소문자 필드명).
 */
export function buildCodeKeywordInClauses(opts: {
  fieldsTable: string
  defineFields: Array<Record<string, unknown>>
  keyword: string
  esc: (s: string) => string
  /** 물리 컬럼명 해석. 없으면 define_field_name 그대로 */
  resolveCol?: (fieldName: string) => string | null
  skipField?: (fieldNameLower: string) => boolean
}): string[] {
  return collectCodeKeywordMatches(opts).map(({ col, codes }) => {
    const inList = codes.map((c) => `'${opts.esc(c)}'`).join(', ')
    return `COALESCE(t."${col.replace(/"/g, '""')}"::text,'') IN (${inList})`
  })
}

/**
 * define CODE 필드 → GeoServer ECQL `col IN (...)` 조각들.
 * 목록 통합검색(한글명→코드)과 동일 매칭. WMS CQL_FILTER용(테이블 별칭 없음).
 */
export function buildCodeKeywordCqlInClauses(opts: {
  fieldsTable: string
  defineFields: Array<Record<string, unknown>>
  keyword: string
  esc: (s: string) => string
  resolveCol?: (fieldName: string) => string | null
  skipField?: (fieldNameLower: string) => boolean
}): string[] {
  return collectCodeKeywordMatches(opts).map(({ col, codes }) => {
    const safeCol = String(col).replace(/[^a-zA-Z0-9_]/g, '')
    if (!safeCol) return ''
    const inList = codes.map((c) => `'${opts.esc(c)}'`).join(', ')
    return `${safeCol} IN (${inList})`
  }).filter(Boolean)
}
