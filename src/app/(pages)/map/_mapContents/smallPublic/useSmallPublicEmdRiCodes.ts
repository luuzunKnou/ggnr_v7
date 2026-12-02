'use client'

import { useEffect, useState } from 'react'
import { appFetch } from '@/lib/basePath'
import {
  SPF_EMD_RI_CODES_EMPTY,
  SPF_EMD_RI_CODE_FALLBACK_TABLE,
  SPF_EMD_RI_CODE_TABLE,
  type SpfCodeRow,
  type SpfEmdRiCodes,
} from '@/lib/smallPublicEmdRiCode'

let cache: SpfEmdRiCodes | null = null
let inflight: Promise<SpfEmdRiCodes> | null = null

async function fetchField(field: 'emd' | 'ri'): Promise<SpfCodeRow[]> {
  for (const table of [SPF_EMD_RI_CODE_TABLE, SPF_EMD_RI_CODE_FALLBACK_TABLE]) {
    try {
      const res = await appFetch(`/api/config/defineLayer/codes/${encodeURIComponent(`${table}__${field}`)}`)
      if (!res.ok) continue
      const body = (await res.json()) as { data?: SpfCodeRow[] }
      if (Array.isArray(body?.data) && body.data.length > 0) return body.data
    } catch {
      /* 다음 테이블 코드표 시도 */
    }
  }
  return []
}

function loadCodes(): Promise<SpfEmdRiCodes> {
  if (cache) return Promise.resolve(cache)
  if (!inflight) {
    inflight = Promise.all([fetchField('emd'), fetchField('ri')])
      .then(([emd, ri]) => {
        const codes: SpfEmdRiCodes = { emd, ri }
        /** 코드표가 비어 있으면 캐시하지 않아 설정 후 다시 열면 바로 반영 */
        if (emd.length > 0) cache = codes
        return codes
      })
      .finally(() => {
        inflight = null
      })
  }
  return inflight
}

/** 후보지 읍면·리 코드표(레이어설정 Code) — 목록 필터·등록 폼 선택지용 */
export function useSmallPublicEmdRiCodes(): SpfEmdRiCodes {
  const [codes, setCodes] = useState<SpfEmdRiCodes>(cache ?? SPF_EMD_RI_CODES_EMPTY)
  useEffect(() => {
    let cancelled = false
    void loadCodes().then((c) => {
      if (!cancelled) setCodes(c)
    })
    return () => {
      cancelled = true
    }
  }, [])
  return codes
}
