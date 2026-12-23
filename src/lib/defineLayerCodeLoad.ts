import { appFetch } from '@/lib/basePath'
import {
  defineFieldAdminCodeKind,
  type DefineCodeRow,
} from '@/lib/defineLayerCodeDisplay'

async function fetchCodes(tableFieldKey: string): Promise<DefineCodeRow[]> {
  try {
    const res = await appFetch(
      `/api/config/defineLayer/codes/${encodeURIComponent(tableFieldKey)}`
    )
    if (!res.ok) return []
    const body = (await res.json()) as { data?: DefineCodeRow[] }
    return Array.isArray(body?.data) ? body.data : []
  } catch {
    return []
  }
}

const adminCache = new Map<'emd' | 'ri', DefineCodeRow[]>()
const adminInflight = new Map<'emd' | 'ri', Promise<DefineCodeRow[]>>()

async function fetchAdminCodes(kind: 'emd' | 'ri'): Promise<DefineCodeRow[]> {
  const hit = adminCache.get(kind)
  if (hit && hit.length > 0) return hit
  const pending = adminInflight.get(kind)
  if (pending) return pending
  const task = (async () => {
    try {
      const res = await appFetch(`/api/config/defineLayer/adminCodes?kind=${kind}`)
      if (!res.ok) return []
      const body = (await res.json()) as { data?: DefineCodeRow[] }
      const codes = Array.isArray(body?.data) ? body.data : []
      if (codes.length > 0) adminCache.set(kind, codes)
      return codes
    } catch {
      return []
    } finally {
      adminInflight.delete(kind)
    }
  })()
  adminInflight.set(kind, task)
  return task
}

/**
 * 화면 한글화용 코드표.
 * CODE:EMD·CODE:RI는 행정구역 이름표를 먼저 쓰고, 없으면 레이어 코드표로 넘긴다.
 */
export async function loadDefineFieldDisplayCodes(
  tables: string[],
  fieldName: string,
  fieldType?: unknown
): Promise<DefineCodeRow[]> {
  const exact = String(fieldName ?? '').trim()
  if (!exact) return []

  const kind = defineFieldAdminCodeKind(fieldType)
  if (kind) {
    const admin = await fetchAdminCodes(kind)
    if (admin.length > 0) return admin
  }

  for (const table of tables) {
    const codes = await fetchCodes(`${table}__${exact}`)
    if (codes.length > 0) return codes
  }
  return []
}
