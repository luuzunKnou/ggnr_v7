import { sql } from 'drizzle-orm'
import { db } from '@/database/db'
import emdRiCodesJson from '@/config/reference/emdRiCodes.json'

export type DefineAdminCodeKind = 'emd' | 'ri'

export type DefineAdminCodeRow = {
  define_code_name: string
  define_code_kor_name: string
}

const SCHEMAS = ['public_layer', 'layer'] as const

const SOURCES: Record<
  DefineAdminCodeKind,
  { table: string; codeCols: string[]; nameCols: string[] }[]
> = {
  emd: [
    { table: 'hjd', codeCols: ['hjd_cde'], nameCols: ['hjd_nam', 'hjd_nm'] },
    { table: 'hjd_nm', codeCols: ['hjd_cde'], nameCols: ['hjd_nam', 'hjd_nm'] },
    {
      table: 'emd',
      codeCols: ['emd_cd', 'emd_code'],
      nameCols: ['emd_kor_nm', 'emd_nm', 'adm_nm', 'name'],
    },
  ],
  ri: [
    {
      table: 'ri',
      codeCols: ['ri_cd', 'li_cd'],
      nameCols: ['ri_nm', 'li_kor_nm', 'li_nm', 'name', 'adm_nm'],
    },
  ],
}

const cache: Partial<Record<DefineAdminCodeKind, DefineAdminCodeRow[]>> = {}

function ident(name: string): string {
  if (!/^[a-z_][a-z0-9_]*$/i.test(name)) return ''
  return `"${name.replace(/"/g, '')}"`
}

async function columnSet(schema: string, table: string): Promise<Set<string>> {
  const res = await db.execute(sql`
    SELECT lower(column_name) AS c
    FROM information_schema.columns
    WHERE table_schema = ${schema} AND table_name = ${table}
  `)
  const out = new Set<string>()
  for (const row of res.rows ?? []) {
    const c = String((row as { c?: string }).c ?? '').trim()
    if (c) out.add(c)
  }
  return out
}

async function queryPairs(
  schema: string,
  table: string,
  codeCol: string,
  nameCol: string
): Promise<{ code: string; kor: string }[]> {
  const schemaSql = ident(schema)
  const tableSql = ident(table)
  const codeSql = ident(codeCol)
  const nameSql = ident(nameCol)
  if (!schemaSql || !tableSql || !codeSql || !nameSql) return []
  const res = await db.execute(
    sql.raw(
      `SELECT DISTINCT ${codeSql}::text AS code, NULLIF(TRIM(${nameSql}::text), '') AS kor
       FROM ${schemaSql}.${tableSql}
       WHERE NULLIF(TRIM(${codeSql}::text), '') IS NOT NULL
         AND NULLIF(TRIM(${nameSql}::text), '') IS NOT NULL`
    )
  )
  const out: { code: string; kor: string }[] = []
  for (const row of res.rows ?? []) {
    const code = String((row as { code?: string }).code ?? '').trim()
    const kor = String((row as { kor?: string }).kor ?? '').trim()
    if (code && kor) out.push({ code, kor })
  }
  return out
}

/** 8자리 읍면동코드와 뒤에 00이 붙은 10자리 행정코드를 같은 이름으로 맞춘다 */
function expandRows(pairs: { code: string; kor: string }[]): DefineAdminCodeRow[] {
  const map = new Map<string, string>()
  const put = (code: string, kor: string) => {
    const key = code.trim()
    if (!key || map.has(key)) return
    map.set(key, kor)
  }
  for (const row of pairs) {
    put(row.code, row.kor)
    const digits = row.code.replace(/\D/g, '')
    if (digits.length === 8) put(`${digits}00`, row.kor)
    if (digits.length === 10 && digits.endsWith('00')) put(digits.slice(0, 8), row.kor)
  }
  return [...map.entries()].map(([define_code_name, define_code_kor_name]) => ({
    define_code_name,
    define_code_kor_name,
  }))
}

type EmdCodeItem = {
  emdCd: string
  emdNm: string
}

let emdFileRows: DefineAdminCodeRow[] | null = null

/** emdRiCodes.json — 모듈 로드 시 한 번 읽고, 8·10자리 변환도 한 번만 한다 */
function listEmdFileCodes(): DefineAdminCodeRow[] {
  if (emdFileRows) return emdFileRows
  const pairs: { code: string; kor: string }[] = []
  for (const item of emdRiCodesJson as EmdCodeItem[]) {
    const code = String(item?.emdCd ?? '').trim()
    const kor = String(item?.emdNm ?? '').trim()
    if (code && kor) pairs.push({ code, kor })
  }
  emdFileRows = expandRows(pairs)
  return emdFileRows
}

/** 앞 순서 DB 목록에 없는 코드만 emdRiCodes.json으로 보충한다. 같은 코드는 DB 이름을 유지한다 */
function supplementWithEmdFile(dbRows: DefineAdminCodeRow[]): DefineAdminCodeRow[] {
  const fileRows = listEmdFileCodes()
  if (dbRows.length === 0) return fileRows
  const keys = new Set(dbRows.map((row) => row.define_code_name))
  const merged = dbRows.slice()
  for (const row of fileRows) {
    if (keys.has(row.define_code_name)) continue
    keys.add(row.define_code_name)
    merged.push(row)
  }
  return merged
}

async function loadKind(kind: DefineAdminCodeKind): Promise<DefineAdminCodeRow[]> {
  for (const source of SOURCES[kind]) {
    for (const schema of SCHEMAS) {
      try {
        const cols = await columnSet(schema, source.table)
        if (cols.size === 0) continue
        const codeCol = source.codeCols.find((c) => cols.has(c))
        const nameCol = source.nameCols.find((c) => cols.has(c))
        if (!codeCol || !nameCol) continue
        const pairs = await queryPairs(schema, source.table, codeCol, nameCol)
        if (pairs.length > 0) return expandRows(pairs)
      } catch {
        continue
      }
    }
  }
  return []
}

/** CODE:EMD는 행정동·읍면동, CODE:RI는 리 이름표. 비어 있으면 호출측이 코드표로 넘긴다 */
export async function listDefineAdminCodes(
  kind: DefineAdminCodeKind
): Promise<DefineAdminCodeRow[]> {
  const hit = cache[kind]
  if (hit && hit.length > 0) return hit
  const loaded = await loadKind(kind)
  const rows = kind === 'emd' ? supplementWithEmdFile(loaded) : loaded
  if (rows.length > 0) cache[kind] = rows
  return rows
}
