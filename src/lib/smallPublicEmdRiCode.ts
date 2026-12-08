/**
 * 소규모 공공시설 — 읍면명(emd)·리명(ri) 코드표 매핑 (서버·클라이언트 공용, fs 없음).
 * 코드표: defineLayer codes `spf_*__emd` / `spf_*__ri`. 리 코드는 앞 8자리가 읍면 코드와 같다.
 * DB 값은 코드(저장) 또는 예전 한글명(읽기만) 모두 허용한다.
 */

export type SpfCodeRow = { define_code_name?: string; define_code_kor_name?: string }
export type SpfEmdRiCodes = { emd: SpfCodeRow[]; ri: SpfCodeRow[] }

/** 코드표를 읽는 기준 테이블(유형 6개 코드표는 같은 내용) */
export const SPF_EMD_RI_CODE_TABLE = 'spf_creek'
export const SPF_EMD_RI_CODE_FALLBACK_TABLE = 'spf_bridge'

export const SPF_EMD_RI_CODES_EMPTY: SpfEmdRiCodes = { emd: [], ri: [] }

const clean = (v: unknown): string => String(v ?? '').trim()

function codeKey(v: unknown): string {
  const s = clean(v)
  return /^\d+\.0+$/.test(s) ? s.replace(/\.0+$/, '') : s
}

const codeOf = (r: SpfCodeRow): string => codeKey(r.define_code_name)
const labelOf = (r: SpfCodeRow): string => clean(r.define_code_kor_name) || codeOf(r)

/** 리 코드 ↔ 읍면 코드 묶음 키(울진읍 4793025000 / 평해읍 4793025300 구분 위해 8자리) */
const groupOf = (code: string): string => code.slice(0, 8)

export function spfHasEmdRiCodes(codes: SpfEmdRiCodes): boolean {
  return codes.emd.length > 0
}

function findByCode(rows: SpfCodeRow[], value: unknown): SpfCodeRow | undefined {
  const k = codeKey(value)
  if (!k) return undefined
  return rows.find((r) => codeOf(r) === k)
}

/** 읍면 값(코드 또는 한글명) → 한글명. 모르면 원문 */
export function spfEmdLabel(codes: SpfEmdRiCodes, value: unknown): string {
  const hit = findByCode(codes.emd, value)
  return hit ? labelOf(hit) : clean(value)
}

/** 리 값(코드 또는 한글명) → 한글명. 모르면 원문 */
export function spfRiLabel(codes: SpfEmdRiCodes, value: unknown): string {
  const hit = findByCode(codes.ri, value)
  return hit ? labelOf(hit) : clean(value)
}

/** 읍면 값(코드 또는 한글명) → 코드. 모르면 원문 */
export function spfEmdCodeOf(codes: SpfEmdRiCodes, value: unknown): string {
  const raw = clean(value)
  if (!raw) return ''
  if (findByCode(codes.emd, raw)) return codeKey(raw)
  const byName = codes.emd.find((r) => labelOf(r) === raw)
  return byName ? codeOf(byName) : raw
}

/** 읍면 값 → 읍면 코드표 행(코드·한글명 모두 허용) */
function emdRowOf(codes: SpfEmdRiCodes, value: unknown): SpfCodeRow | undefined {
  const raw = clean(value)
  if (!raw) return undefined
  return findByCode(codes.emd, raw) ?? codes.emd.find((r) => labelOf(r) === raw)
}

/**
 * 리 값(코드 또는 한글명) → 코드. 읍면을 알면 그 읍면 소속 리만 대상으로 한다(구산리처럼 같은 이름 구분).
 * 이름이 겹치는데 읍면도 모르면 원문 유지.
 */
export function spfRiCodeOf(codes: SpfEmdRiCodes, value: unknown, emdValue?: unknown): string {
  const raw = clean(value)
  if (!raw) return ''
  if (findByCode(codes.ri, raw)) return codeKey(raw)
  let cands = codes.ri.filter((r) => labelOf(r) === raw)
  const emd = emdRowOf(codes, emdValue)
  if (emd) {
    const g = groupOf(codeOf(emd))
    cands = cands.filter((r) => groupOf(codeOf(r)) === g)
  }
  return cands.length === 1 ? codeOf(cands[0]!) : raw
}

/** 선택한 읍면(코드 또는 한글명)에 속한 리 목록 — 읍면을 모르면 빈 배열 */
export function spfRiRowsOfEmd(codes: SpfEmdRiCodes, emdValue: unknown): SpfCodeRow[] {
  const emd = emdRowOf(codes, emdValue)
  if (!emd) return []
  const g = groupOf(codeOf(emd))
  return codes.ri.filter((r) => groupOf(codeOf(r)) === g)
}

export function spfRiNamesOfEmd(codes: SpfEmdRiCodes, emdValue: unknown): string[] {
  return spfRiRowsOfEmd(codes, emdValue).map(labelOf)
}

export function spfEmdNames(codes: SpfEmdRiCodes): string[] {
  return codes.emd.map(labelOf)
}

function uniq(list: string[]): string[] {
  return [...new Set(list.filter(Boolean))]
}

/** DB where 용 — 읍면 한글명(또는 코드)에 해당하는 저장값들(코드·예전 한글명) */
export function spfEmdMatchValues(codes: SpfEmdRiCodes, value: unknown): string[] {
  const raw = clean(value)
  if (!raw) return []
  const row = emdRowOf(codes, raw)
  if (!row) return [raw]
  return uniq([codeOf(row), labelOf(row), raw])
}

/** 키워드 검색용 — 한글명에 키워드가 들어간 코드 목록 */
export function spfCodesMatchingKeyword(rows: SpfCodeRow[], keyword: string): string[] {
  const k = clean(keyword).toLowerCase()
  if (!k) return []
  return rows.filter((r) => labelOf(r).toLowerCase().includes(k)).map(codeOf)
}

/** 리 이름 토큰 매칭 — «갈면리», «갈면리00-1»처럼 리 뒤에 번지가 붙은 경우까지 */
function riNameOfToken(names: string[], token: string): string | undefined {
  for (const n of names) {
    if (token === n) return n
    if (token.startsWith(n) && /^[\d-]/.test(token.slice(n.length))) return n
  }
  return undefined
}

/**
 * 주소 문장에서 읍면·리를 찾는다. 예: «매화면 갈면리 00-1» → 매화면 / 갈면리.
 * 읍면 이름이 코드표에 있을 때만 인식하고, 리는 그 읍면 소속 리에서만 찾는다.
 * 읍면 없이 리 이름만 있으면 그 이름이 코드표에서 한 곳일 때만 읍면까지 채운다.
 */
export function spfParseEmdRiFromAddress(
  codes: SpfEmdRiCodes,
  address: unknown
): { emd: string; ri?: string } | null {
  const tokens = clean(address).split(/\s+/).filter(Boolean)
  if (tokens.length === 0) return null
  const emdNames = new Set(spfEmdNames(codes))
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i]!
    if (!emdNames.has(t)) continue
    const riName = riNameOfToken(spfRiNamesOfEmd(codes, t), tokens[i + 1] ?? '')
    return { emd: t, ri: riName }
  }
  for (const t of tokens) {
    const hits = codes.ri.filter((r) => riNameOfToken([labelOf(r)], t) != null)
    if (hits.length !== 1) continue
    const group = codeOf(hits[0]!).slice(0, 8)
    const emd = codes.emd.find((e) => codeOf(e).slice(0, 8) === group)
    if (emd) return { emd: labelOf(emd), ri: labelOf(hits[0]!) }
  }
  return null
}
