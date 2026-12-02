'use client'

import { withBasePath } from '@/lib/basePath'

/**
 * 데이터요청 그룹 ZIP을 브라우저로 저장.
 * 대용량을 blob으로 올리지 않고 동일 출처 링크로 받아 브라우저 다운로드 매니저가 스트리밍하도록 함.
 */
export async function downloadDataRequestZip(fileGroupKey: number): Promise<void> {
  const key = Number(fileGroupKey)
  if (!Number.isFinite(key) || key <= 0) {
    throw new Error('다운로드 키가 없습니다.')
  }
  const checkUrl = withBasePath(
    `/api/data-request/download?fileGroupKey=${encodeURIComponent(String(key))}&check=1`
  )
  const downloadUrl = withBasePath(
    `/api/data-request/download?fileGroupKey=${encodeURIComponent(String(key))}`
  )

  const probe = await fetch(checkUrl, {
    method: 'GET',
    credentials: 'include',
    cache: 'no-store',
  })
  const data = (await probe.json().catch(() => ({}))) as {
    success?: boolean
    error?: string
  }
  if (!probe.ok || !data.success) {
    throw new Error(typeof data.error === 'string' ? data.error : '다운로드 실패')
  }

  const a = document.createElement('a')
  a.href = downloadUrl
  a.rel = 'noopener'
  a.style.display = 'none'
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
}

/** 접수 성공 후 immediateDownload면 ZIP 저장, 아니면 confirm으로 데이터요청 이동 */
export async function afterDataRequestSubmit(result: {
  success: boolean
  fileGroupKey?: number
  immediateDownload?: boolean
  warning?: string | null
  error?: string
}): Promise<boolean> {
  if (!result.success) {
    window.alert(result.error ?? '접수에 실패했습니다.')
    return false
  }
  if (result.warning) {
    window.alert(String(result.warning))
  }
  if (result.immediateDownload && result.fileGroupKey) {
    try {
      await downloadDataRequestZip(result.fileGroupKey)
    } catch (e) {
      window.alert(e instanceof Error ? e.message : '다운로드 실패')
      return false
    }
    return true
  }
  return false
}
