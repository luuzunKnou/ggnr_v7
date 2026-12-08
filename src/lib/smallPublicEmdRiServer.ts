/**
 * 소규모 공공시설 — 읍면·리 코드표를 서버에서 읽는다 (defineLayer codes JSON, 짧게 캐시).
 * 클라이언트에서는 import 하지 말 것 — 순수 매핑은 smallPublicEmdRiCode.ts.
 */
import { readDefineLayerCodes } from '@/lib/defineLayerCodeFiles'
import {
  SPF_EMD_RI_CODE_FALLBACK_TABLE,
  SPF_EMD_RI_CODE_TABLE,
  spfEmdLabel,
  spfRiLabel,
  type SpfCodeRow,
  type SpfEmdRiCodes,
} from '@/lib/smallPublicEmdRiCode'

const TTL_MS = 10_000
let cache: { at: number; codes: SpfEmdRiCodes } | null = null

function readField(field: 'emd' | 'ri'): SpfCodeRow[] {
  for (const table of [SPF_EMD_RI_CODE_TABLE, SPF_EMD_RI_CODE_FALLBACK_TABLE]) {
    const rows = readDefineLayerCodes(`${table}__${field}`) as SpfCodeRow[]
    if (rows.length > 0) return rows
  }
  return []
}

export function loadSpfEmdRiCodes(): SpfEmdRiCodes {
  const now = Date.now()
  if (cache && now - cache.at < TTL_MS) return cache.codes
  const codes: SpfEmdRiCodes = { emd: readField('emd'), ri: readField('ri') }
  cache = { at: now, codes }
  return codes
}

/** 화면 표시용 한글명 — 코드면 한글명, 예전 한글명이면 그대로 */
export function spfEmdLabelServer(value: unknown): string {
  return spfEmdLabel(loadSpfEmdRiCodes(), value)
}

export function spfRiLabelServer(value: unknown): string {
  return spfRiLabel(loadSpfEmdRiCodes(), value)
}
