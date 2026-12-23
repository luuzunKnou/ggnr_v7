import tablesJson from '@/config/defineLayer/tables.json'

type DefineTableRow = {
  define_table_name?: string
  define_table_parents_layer?: string
}

/**
 * 지도 기본 모달 — DB 컬럼 존재 검사에 쓸 물리 테이블명.
 * define_table_parents_layer 가 있으면 부모 기준, 없으면 fieldsTable → tableName.
 */
export function resolveLayerClickDbTableName(
  tableName: string | null | undefined,
  fieldsTable?: string | null | undefined
): string {
  const name = String(tableName ?? '')
    .trim()
    .toLowerCase()
  const fields = String(fieldsTable ?? '')
    .trim()
    .toLowerCase()
  const rows = (Array.isArray(tablesJson) ? tablesJson : []) as DefineTableRow[]
  const row = name
    ? rows.find(
        (r) =>
          String(r.define_table_name ?? '')
            .trim()
            .toLowerCase() === name
      )
    : undefined
  const parent = String(row?.define_table_parents_layer ?? '')
    .trim()
    .toLowerCase()
  const chosen = parent || fields || name
  return chosen.replace(/^.*\./, '').trim().toLowerCase()
}
