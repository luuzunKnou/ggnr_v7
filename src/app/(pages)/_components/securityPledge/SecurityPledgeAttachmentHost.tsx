'use client'

import { useEffect, useState } from 'react'
import { withBasePath } from '@/lib/basePath'
import {
  SecurityPledgeModal,
  postDataRequestJson,
  type SecurityPledgeSubmitResult,
} from '@/app/(pages)/_components/securityPledge/SecurityPledgeModal'
import {
  registerAttachmentPledgeOpener,
  type AttachmentPledgeClientFile,
  type AttachmentPledgeRequest,
} from '@/app/(pages)/_components/securityPledge/attachmentPledgeGate'

function toSubmitBody(req: Exclude<AttachmentPledgeRequest, AttachmentPledgeClientFile>, pledgeName: string) {
  if (req.mode === 'folderZip') {
    return {
      pledgeName,
      mode: 'folderZip',
      serEng: req.serEng,
      layer: req.layer,
      key: req.key,
      label: req.label,
      tableKorName: req.tableKorName,
      tableName: req.tableName || req.layer,
      schema: req.schema,
    }
  }
  if (req.mode === 'multi') {
    return {
      pledgeName,
      mode: 'multi',
      serEng: req.serEng,
      files: req.files,
      zipName: req.zipName,
      tableKorName: req.tableKorName,
      tableName: req.tableName,
      schema: req.schema,
    }
  }
  if (req.mode === 'managed') {
    if (req.source === 'cadJob') {
      return {
        pledgeName,
        jobId: req.paths[0] ?? '',
        tableKorName: req.tableKorName,
      }
    }
    return {
      pledgeName,
      source: req.source,
      paths: req.paths,
      zipName: req.zipName,
      tableKorName: req.tableKorName,
      tableName: req.tableName,
      layerKey: req.layerKey,
    }
  }
  return {
    pledgeName,
    mode: 'single',
    serEng: req.serEng,
    pathB64: req.pathB64,
    path: req.path,
    tableKorName: req.tableKorName,
    tableName: req.tableName,
    schema: req.schema,
  }
}

function submitUrlFor(req: Exclude<AttachmentPledgeRequest, AttachmentPledgeClientFile>): string {
  if (req.mode === 'managed') {
    return req.source === 'cadJob'
      ? '/api/data-request/submit-cad-job'
      : '/api/data-request/submit-managed-path'
  }
  return '/api/data-request/submit-attachment'
}

async function postClientFilePledge(
  req: AttachmentPledgeClientFile,
  pledgeName: string,
  signal?: AbortSignal
): Promise<SecurityPledgeSubmitResult> {
  const form = new FormData()
  form.set('pledgeName', pledgeName)
  form.set('tableKorName', req.tableKorName)
  form.set('fileName', req.fileName)
  if (req.tableName) form.set('tableName', req.tableName)
  if (req.layerKey) form.set('layerKey', req.layerKey)
  const copy = new Uint8Array(req.bytes.byteLength)
  copy.set(req.bytes)
  form.set(
    'file',
    new Blob([copy], { type: 'application/pdf' }),
    req.fileName
  )

  const res = await fetch(withBasePath('/api/data-request/submit-client-attachment'), {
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
      error: typeof data.error === 'string' ? data.error : '첨부 접수 실패',
    }
  }
  return {
    success: true,
    fileGroupKey: data.fileGroupKey,
    auth: data.auth,
    immediateDownload: data.immediateDownload,
  }
}

function basenameFromPath(path: string): string {
  const norm = String(path ?? '')
    .replace(/\\/g, '/')
    .replace(/\/+$/, '')
  const base = norm.split('/').pop()?.trim() ?? ''
  return base || '첨부파일'
}

/** 제공 매체 — 단건 파일명 / 다건·폴더 레이어명 (CAD·정사 예외) */
function attachmentMediaLabel(req: AttachmentPledgeRequest): string {
  if (req.mode === 'clientFile') {
    return `${(req.tableKorName || '첨부').trim()} 첨부파일 다운로드`
  }
  if (req.mode === 'managed' && req.source === 'cadJob') {
    return `${(req.tableKorName || 'CAD').trim()} CAD 다운로드`
  }
  if (req.mode === 'managed' && req.source === 'aerial') {
    return `${(req.tableKorName || '영상관리').trim()} 첨부파일 다운로드`
  }
  if (req.mode === 'single') {
    const name = String(req.fileName ?? '').trim() || '첨부파일'
    return `${name} 첨부파일 다운로드`
  }
  if (req.mode === 'multi' || req.mode === 'folderZip') {
    const layer =
      req.mode === 'folderZip'
        ? String(req.tableKorName || req.layer || '첨부').trim()
        : String(req.tableKorName || '첨부').trim()
    return `${layer || '첨부'} 첨부파일 다운로드`
  }
  // managed: fileManager | roadDoc | roadCad | aerial(위 분기)
  if (req.mode === 'managed' && (req.source === 'roadDoc' || req.source === 'roadCad')) {
    return `${(req.tableKorName || '열람자료(roadDoc)').trim()} 첨부파일 다운로드`
  }
  const paths = Array.isArray(req.paths) ? req.paths : []
  if (paths.length <= 1) {
    const name = paths[0] ? basenameFromPath(paths[0]) : String(req.tableKorName || '').trim()
    return `${name || '첨부파일'} 첨부파일 다운로드`
  }
  return `${(req.tableKorName || '첨부').trim()} 첨부파일 다운로드`
}

/** 루트 레이아웃 — 첨부 다운로드 보안서약 모달 호스트 */
export function SecurityPledgeAttachmentHost() {
  const [pending, setPending] = useState<AttachmentPledgeRequest | null>(null)

  useEffect(() => {
    registerAttachmentPledgeOpener((req) => setPending(req))
    return () => registerAttachmentPledgeOpener(null)
  }, [])

  return (
    <SecurityPledgeModal
      open={pending != null}
      onOpenChange={(open) => {
        if (!open) setPending(null)
      }}
      tableKorName={pending?.tableKorName ?? ''}
      mediaLabel={pending ? attachmentMediaLabel(pending) : '첨부파일 다운로드'}
      onSubmit={async (pledgeName, ctx) => {
        if (!pending) return { success: false, error: '대상 없음' }
        ctx.onProgress({ done: 0, total: 1, message: '첨부파일 준비 중…' })
        if (pending.mode === 'clientFile') {
          const result = await postClientFilePledge(
            pending,
            pledgeName,
            typeof AbortSignal.any === 'function'
              ? AbortSignal.any([ctx.signal, ctx.disconnectSignal])
              : ctx.signal
          )
          if (result.success) {
            ctx.onProgress({ done: 1, total: 1 })
            const gk = Number(result.fileGroupKey)
            if (Number.isFinite(gk) && gk > 0) {
              pending.onSubmitted?.({ fileGroupKey: gk })
            }
          }
          return result
        }
        return postDataRequestJson(
          submitUrlFor(pending),
          toSubmitBody(pending, pledgeName),
          {
            onProgress: ctx.onProgress,
            signal: ctx.signal,
            disconnectSignal: ctx.disconnectSignal,
          }
        )
      }}
    />
  )
}
