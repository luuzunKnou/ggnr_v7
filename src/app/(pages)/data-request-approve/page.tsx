import { redirect } from 'next/navigation'

export const dynamic = 'force-dynamic'

/** 구 승인 주소 → 통합 데이터 요청/승인 */
export default async function DataRequestApprovePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const sp = await searchParams
  const qs = new URLSearchParams()
  for (const [key, value] of Object.entries(sp)) {
    if (value == null) continue
    if (Array.isArray(value)) {
      for (const v of value) qs.append(key, v)
    } else {
      qs.set(key, value)
    }
  }
  const q = qs.toString()
  redirect(q ? `/data-request?${q}` : '/data-request')
}
