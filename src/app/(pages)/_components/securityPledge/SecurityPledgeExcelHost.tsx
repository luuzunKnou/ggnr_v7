'use client'

import { useEffect, useState } from 'react'
import { withBasePath } from '@/lib/basePath'
import {
  SecurityPledgeModal,
  type SecurityPledgeSubmitResult,
} from '@/app/(pages)/_components/securityPledge/SecurityPledgeModal'
import {
  registerExcelPledgeOpener,
  type ExcelPledgeRequest,
} from '@/app/(pages)/_components/securityPledge/excelPledgeGate'

async function postExcelPledge(
  req: ExcelPledgeRequest,
  pledgeName: string,
  signal?: AbortSignal
): Promise<SecurityPledgeSubmitResult> {
  const form = new FormData()
  form.set('pledgeName', pledgeName)
  form.set('tableKorName', req.tableKorName)
  form.set('fileName', req.fileName)
  if (req.tableName) form.set('tableName', req.tableName)
  if (Array.isArray(req.tableNames)) {
    for (const n of req.tableNames) {
      const t = String(n ?? '').trim()
      if (t) form.append('tableNames', t)
    }
  }
  if (req.schema) form.set('schema', req.schema)
  const copy = new Uint8Array(req.bytes.byteLength)
  copy.set(req.bytes)
  form.set(
    'file',
    new Blob([copy], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    }),
    req.fileName
  )

  const res = await fetch(withBasePath('/api/data-request/submit-excel'), {
    method: 'POST',
    body: form,
    credentials: 'include',
    signal,
  })
  const data = (await res.json().catch(() => ({}))) as SecurityPledgeSubmitResult & {
    error?: string
  }
  if (!res.ok || !data.success) {
    return {
      success: false,
      error: typeof data.error === 'string' ? data.error : '엑셀 접수 실패',
    }
  }
  return {
    success: true,
    fileGroupKey: data.fileGroupKey,
    auth: data.auth,
    immediateDownload: data.immediateDownload,
  }
}

/** 루트 레이아웃 — 엑셀 다운로드 보안서약 호스트 */
export function SecurityPledgeExcelHost() {
  const [pending, setPending] = useState<ExcelPledgeRequest | null>(null)

  useEffect(() => {
    registerExcelPledgeOpener((req) => setPending(req))
    return () => registerExcelPledgeOpener(null)
  }, [])

  return (
    <SecurityPledgeModal
      open={pending != null}
      onOpenChange={(open) => {
        if (!open) setPending(null)
      }}
      tableKorName={pending?.tableKorName ?? ''}
      mediaLabel={
        pending
          ? pending.isMulti
            ? '공간정보 EXCEL 파일 다운로드'
            : `${(pending.tableKorName || '엑셀').trim()} EXCEL 파일 다운로드`
          : 'EXCEL 파일 다운로드'
      }
      onSubmit={async (pledgeName, ctx) => {
        if (!pending) return { success: false, error: '대상 없음' }
        ctx.onProgress({ done: 0, total: 1, message: '엑셀 준비 중…' })
        const result = await postExcelPledge(
          pending,
          pledgeName,
          typeof AbortSignal.any === 'function'
            ? AbortSignal.any([ctx.signal, ctx.disconnectSignal])
            : ctx.signal
        )
        if (result.success) ctx.onProgress({ done: 1, total: 1 })
        return result
      }}
    />
  )
}
