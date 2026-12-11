'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { useSession } from 'next-auth/react'
import { Loader2 } from 'lucide-react'
import { call } from '@/lib/api'
import { dataRequestNavHref, withBasePath } from '@/lib/basePath'
import { MAP_UI_Z } from '@/lib/mapUiZIndex'
import { clampProgress } from '@/lib/dataRequestProgress'
import type {
  DataRequestProgressLine,
  DataRequestProgressState,
} from '@/lib/dataRequestProgress'
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/app/shadcnComponents/ui/dialog'
import { afterDataRequestSubmit } from '@/app/(pages)/_components/securityPledge/downloadDataRequestZip'
import { isSuperUser } from '@/lib/auth/superUser'

export type SecurityPledgeSubmitResult = {
  success: boolean
  error?: string
  code?: string
  warning?: string | null
  fileGroupKey?: number
  auth?: string
  immediateDownload?: boolean
}

export type SecurityPledgeSubmitContext = {
  onProgress: (p: DataRequestProgressState) => void
  /**
   * 접수 중 «취소» — 서버 작업 중단 신호.
   * NDJSON 장시간 접수는 cancelId API로 연결을 유지한 채 취소한다.
   */
  signal: AbortSignal
  /** 모달 강제 종료 등 — HTTP 연결 자체 중단 */
  disconnectSignal: AbortSignal
  /** 서버 cancel 레지스트리 키 — 본문에 실어 보냄 */
  cancelId: string
}

function isAbortError(e: unknown): boolean {
  if (!e || typeof e !== 'object') return false
  const name = String((e as { name?: unknown }).name ?? '')
  if (name === 'AbortError') return true
  const code = (e as { code?: unknown }).code
  if (code === 'ABORTED' || code === 20) return true
  const msg = String((e as { message?: unknown }).message ?? '')
  return msg.includes('요청이 취소') || msg.includes('The operation was aborted')
}

type Props = {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** 자료 제목(한글) */
  tableKorName: string
  /** 제공 매체 문구에 쓸 한글명 — 기본 tableKorName */
  mediaKorName?: string
  /** 제공 매체 전체 문구 — 있으면 mediaKorName 조합 대신 사용 (예: 첨부파일) */
  mediaLabel?: string
  /** 동의 시 호출. pledgeName·진행 콜백 전달. 성공 시 success true */
  onSubmit: (
    pledgeName: string,
    ctx: SecurityPledgeSubmitContext
  ) => Promise<SecurityPledgeSubmitResult>
}

function buildDataRequestHref(fromPath: string): string {
  return dataRequestNavHref(fromPath || null)
}

/** Asia/Seoul yyyy.MM.dd — 서버 응답 전 즉시 표시 */
function formatPledgeTodayClient(): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Seoul',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date())
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? ''
  return `${get('year')}.${get('month')}.${get('day')}`
}

function PledgeFieldLoading({ label }: { label: string }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-muted-foreground" aria-label={label}>
      <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" aria-hidden />
      <span className="inline-block h-3 w-20 animate-pulse rounded bg-muted" />
    </span>
  )
}

export function SecurityPledgeModal({
  open,
  onOpenChange,
  tableKorName,
  mediaKorName,
  mediaLabel: mediaLabelProp,
  onSubmit,
}: Props) {
  const { data: session } = useSession()
  const [usrName, setUsrName] = useState('')
  const [sggNm, setSggNm] = useState('')
  const [today, setToday] = useState('')
  const [pledgeName, setPledgeName] = useState('')
  const [submitting, setSubmitting] = useState(false)
  /** 레거시 표기용 — 취소는 즉시 닫고 서버 정리는 백그라운드 */
  const [cancelling, setCancelling] = useState(false)
  const [progress, setProgress] = useState<DataRequestProgressState | null>(null)
  const [contextLoading, setContextLoading] = useState(false)
  /** admin·su(슈퍼계정) — 서약 성명 일치 검증 생략 */
  const [skipPledgeNameMatch, setSkipPledgeNameMatch] = useState(false)
  /** 소프트 취소(서버 작업 중단 신호 → cancel API) */
  const softCancelRef = useRef<AbortController | null>(null)
  /** 모달 강제 종료 시 fetch 연결 끊기 */
  const fetchAbortRef = useRef<AbortController | null>(null)
  /** 취소로 닫은 뒤 늦은 성공/실패 UI(confirm·alert) 무시 */
  const dismissedByCancelRef = useRef(false)

  useEffect(() => {
    if (!open) {
      softCancelRef.current?.abort()
      softCancelRef.current = null
      fetchAbortRef.current?.abort()
      fetchAbortRef.current = null
      setPledgeName('')
      setSubmitting(false)
      setCancelling(false)
      setProgress(null)
      setContextLoading(false)
      setSkipPledgeNameMatch(false)
      return
    }
    let cancelled = false
    setContextLoading(true)
    setToday(formatPledgeTodayClient())
    setSggNm('')
    const sessionName = String(session?.user?.name ?? '').trim()
    const sessionSkip = isSuperUser(session?.user?.id)
    // 세션 이름이 있으면 즉시 표시(스켈레톤 대신), 서버 응답으로 확정
    setUsrName(sessionName)
    setSkipPledgeNameMatch(sessionSkip)

    void call('', 'POST', {
      service: 'dataRequestService',
      action: 'getPledgeContext',
      params: {},
    })
      .then((res) => {
        if (cancelled) return
        const d = res?.data ?? res
        if (d?.success && d.data) {
          setUsrName(String(d.data.usrName ?? '').trim() || sessionName)
          setSggNm(String(d.data.sggNm ?? '').trim())
          const serverToday = String(d.data.today ?? '').trim()
          if (serverToday) setToday(serverToday)
          setSkipPledgeNameMatch(
            Boolean(d.data.skipPledgeNameMatch) ||
              Boolean(d.data.isSuper) ||
              sessionSkip
          )
        } else if (!sessionName) {
          setUsrName('')
        }
      })
      .catch(() => {
        if (!cancelled && !sessionName) {
          setUsrName('')
        }
      })
      .finally(() => {
        if (!cancelled) setContextLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [open, session?.user?.name, session?.user?.id])

  const mediaLabel = useMemo(() => {
    const override = String(mediaLabelProp ?? '').trim()
    if (override) return override
    const kor = (mediaKorName ?? tableKorName).trim() || '자료'
    return `${kor} SHP 파일 다운로드`
  }, [mediaLabelProp, mediaKorName, tableKorName])

  const layerTitle = tableKorName.trim()
  const showNameLoading = contextLoading && !usrName
  const showLayerLoading = !layerTitle && contextLoading
  const showRegionLoading = contextLoading && !sggNm
  const canAgree =
    pledgeName.trim().length > 0 && !submitting && !cancelling && !contextLoading

  const progressAggregating = Boolean(progress?.aggregating)
  const progressPct = useMemo(() => {
    if (!progress || progress.aggregating) return 0
    const { done, total } = clampProgress(progress.done, progress.total)
    return Math.round((done / total) * 100)
  }, [progress])

  const closeModal = () => {
    softCancelRef.current = null
    fetchAbortRef.current?.abort()
    fetchAbortRef.current = null
    setSubmitting(false)
    setCancelling(false)
    setProgress(null)
    onOpenChange(false)
  }

  /** 처리 중 취소 → 즉시 닫기. cancel API·tmp 삭제는 백그라운드 */
  const handleCancel = () => {
    if (submitting) {
      dismissedByCancelRef.current = true
      softCancelRef.current?.abort()
      closeModal()
      return
    }
    softCancelRef.current?.abort()
    closeModal()
  }

  const handleOpenChange = (next: boolean) => {
    if (!next) {
      handleCancel()
      return
    }
    onOpenChange(true)
  }

  const handleAgree = async () => {
    if (!canAgree) return
    const expected = usrName.trim()
    const input = pledgeName.trim()
    if (!skipPledgeNameMatch) {
      if (!expected) {
        window.alert('사용자 성명을 확인할 수 없습니다.')
        return
      }
      if (input !== expected) {
        window.alert('서약자 성명이 계정 이름과 다릅니다.')
        return
      }
    }
    softCancelRef.current?.abort()
    fetchAbortRef.current?.abort()
    const softAc = new AbortController()
    const fetchAc = new AbortController()
    softCancelRef.current = softAc
    fetchAbortRef.current = fetchAc
    dismissedByCancelRef.current = false
    const cancelId =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `dr-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
    setCancelling(false)
    setSubmitting(true)
    setProgress({ done: 0, total: 1 })
    try {
      const result = await onSubmit(input, {
        signal: softAc.signal,
        disconnectSignal: fetchAc.signal,
        cancelId,
        onProgress: (p) => {
          if (softAc.signal.aborted || dismissedByCancelRef.current) return
          setProgress((prev) => {
            const next = clampProgress(p.done, p.total)
            /** 서버 절대값 우선(배경 타일 수만 건 단위 진행). 완료 스케일 축소도 허용 */
            return {
              done: next.done,
              total: next.total,
              message: p.message ?? prev?.message,
              ...(p.aggregating ? { aggregating: true } : {}),
            }
          })
        },
      })
      /** 이미 취소로 닫음 — 서버 정리 응답 대기·성공/실패 UI 없음 */
      if (dismissedByCancelRef.current) return
      if (
        !result.success &&
        (softAc.signal.aborted ||
          result.code === 'ABORTED' ||
          isAbortError(result))
      ) {
        closeModal()
        return
      }
      if (!result.success) {
        window.alert(result.error ?? '접수에 실패했습니다.')
        return
      }
      /** 성공 닫기 — 이미 끝난 요청을 abort 하지 않음(늦은 취소여도 접수 완료로 처리) */
      if (softCancelRef.current === softAc) softCancelRef.current = null
      if (fetchAbortRef.current === fetchAc) fetchAbortRef.current = null
      setSubmitting(false)
      setCancelling(false)
      setProgress(null)
      onOpenChange(false)
      const downloaded = await afterDataRequestSubmit(result)
      if (dismissedByCancelRef.current) return
      // none 즉시 다운로드 경로면(성공·실패 모두) 이동 confirm 생략
      if (downloaded || result.immediateDownload) return
      const go = window.confirm(
        '보안서약서가 접수되었습니다.\n데이터 요청 페이지로 바로 이동하시겠습니까?'
      )
      if (go) {
        const fromPath =
          typeof window !== 'undefined'
            ? `${window.location.pathname}${window.location.search}`
            : ''
        window.location.assign(buildDataRequestHref(fromPath))
      }
    } catch (e) {
      if (dismissedByCancelRef.current) return
      if (softAc.signal.aborted || fetchAc.signal.aborted || isAbortError(e)) {
        closeModal()
        return
      }
      window.alert(e instanceof Error ? e.message : '접수에 실패했습니다.')
    } finally {
      if (softCancelRef.current === softAc) softCancelRef.current = null
      if (fetchAbortRef.current === fetchAc) fetchAbortRef.current = null
      if (!dismissedByCancelRef.current) {
        setSubmitting(false)
        setCancelling(false)
        setProgress(null)
      }
    }
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent
        showCloseButton={false}
        layerZIndex={MAP_UI_Z.securityPledge}
        className="flex max-h-[min(92vh,720px)] w-[min(36rem,calc(100vw-1.5rem))] max-w-none flex-col gap-0 overflow-hidden p-0 sm:max-w-none sm:rounded-lg"
        onPointerDownOutside={(e) => e.preventDefault()}
        onInteractOutside={(e) => e.preventDefault()}
        onEscapeKeyDown={(e) => e.preventDefault()}
      >
        <DialogHeader className="shrink-0 border-b border-border px-5 py-3">
          <DialogTitle className="text-center text-base font-semibold">
            보안서약서
          </DialogTitle>
        </DialogHeader>

        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-5 py-4 text-[13px] leading-relaxed text-foreground">
          <p>
            본 기관 ( 또는 인 ) 자료의 제공을 신청함에 있어 다음의 사항을 준수할 것을
            엄숙히 서약합니다.
          </p>
          <ol className="list-decimal space-y-1 pl-5">
            <li>제공받은 자료를 명시된 목적 이외의 용도로 사용하지 아니한다.</li>
            <li>
              제공받은 자료를 사용함에 있어 기밀사항 및 자료등을 외부에 누설 또는
              유출하지 아니한다.
            </li>
          </ol>
          <p>이를 위반하였을 경우,</p>
          <p>
            동기여하를 막론하고 보안 관련 제반 법규에 의거 처벌 받음은 물론 , 어떠한
            제재나 조치도 이의 없이 감수하겠음을 서약합니다.
          </p>

          <table className="w-full border-collapse border border-border text-[12px]">
            <tbody>
              <tr>
                <th className="w-24 border border-border bg-muted/40 px-2 py-1.5 text-left font-medium">
                  성명
                </th>
                <td className="border border-border px-2 py-1.5">
                  {showNameLoading ? (
                    <PledgeFieldLoading label="성명 불러오는 중" />
                  ) : (
                    usrName || '-'
                  )}
                </td>
              </tr>
              <tr>
                <th className="border border-border bg-muted/40 px-2 py-1.5 text-left font-medium">
                  자료 제목
                </th>
                <td className="border border-border px-2 py-1.5">
                  {showLayerLoading ? (
                    <PledgeFieldLoading label="레이어명 불러오는 중" />
                  ) : (
                    layerTitle || '-'
                  )}
                </td>
              </tr>
              <tr>
                <th className="border border-border bg-muted/40 px-2 py-1.5 text-left font-medium">
                  제공 매체
                </th>
                <td className="border border-border px-2 py-1.5">{mediaLabel}</td>
              </tr>
              <tr>
                <th className="border border-border bg-muted/40 px-2 py-1.5 text-left font-medium">
                  제공 지역
                </th>
                <td className="border border-border px-2 py-1.5">
                  {showRegionLoading ? (
                    <PledgeFieldLoading label="제공 지역 불러오는 중" />
                  ) : sggNm ? (
                    `${sggNm} 지역 일대`
                  ) : (
                    '지역 일대'
                  )}
                </td>
              </tr>
            </tbody>
          </table>

          <div className="space-y-1">
            <p>상기 내용에 동의함을 확인합니다.</p>
            <p className="text-destructive">
              우측 하단의 ‘서약자’란에 가입 계정의 성명을 입력해주세요.
            </p>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-3 pt-1">
            <span className="text-[12px] text-muted-foreground">
              {today || <PledgeFieldLoading label="날짜 불러오는 중" />}
            </span>
            <label className="flex items-center gap-1.5 text-[12px]">
              <span>서약자:</span>
              <input
                type="text"
                value={pledgeName}
                onChange={(e) => setPledgeName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key !== 'Enter') return
                  e.preventDefault()
                  if (!canAgree) return
                  void handleAgree()
                }}
                className="h-8 w-36 rounded border border-amber-500/70 bg-amber-50 px-2 text-[12px] text-foreground outline-none ring-amber-400/40 focus:ring-2 dark:bg-amber-950/40"
                title="서약자"
                autoComplete="off"
                disabled={submitting || cancelling || contextLoading}
              />
            </label>
          </div>
        </div>

        <DialogFooter className="shrink-0 flex-row items-center justify-between gap-2 border-t border-border px-5 py-3 sm:justify-between">
          <div className="min-w-0 flex-1 pr-2">
            {(submitting || cancelling) && progress ? (
              <div
                className="flex min-w-0 max-w-[20rem] flex-col gap-0.5"
                title={
                  cancelling
                    ? '취소 중…'
                    : progressAggregating
                      ? progress.message || '전체 작업량 집계중…'
                      : progress.message
                        ? `${progress.message} (${progress.done}/${progress.total})`
                        : `${progress.done}/${progress.total}`
                }
              >
                <div className="flex min-w-0 items-center gap-2">
                  <div
                    className="h-1.5 min-w-0 flex-1 overflow-hidden rounded-full bg-muted"
                    role="progressbar"
                    aria-valuenow={
                      cancelling || progressAggregating ? undefined : progressPct
                    }
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-busy={cancelling || progressAggregating || undefined}
                  >
                    <div
                      className={
                        cancelling || progressAggregating
                          ? 'h-full w-full animate-pulse rounded-full bg-muted-foreground/40'
                          : 'h-full rounded-full bg-primary transition-[width] duration-300 ease-out'
                      }
                      style={
                        cancelling || progressAggregating
                          ? undefined
                          : { width: `${progressPct}%` }
                      }
                    />
                  </div>
                  {!cancelling && !progressAggregating ? (
                    <span className="shrink-0 text-[11px] tabular-nums text-muted-foreground">
                      {progress.done}/{progress.total}
                    </span>
                  ) : null}
                </div>
                {cancelling || progressAggregating || progress.message ? (
                  <span className="truncate text-[10px] text-muted-foreground">
                    {cancelling
                      ? '취소 중…'
                      : progressAggregating
                        ? progress.message || '전체 작업량 집계중…'
                        : progress.message}
                  </span>
                ) : null}
              </div>
            ) : null}
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              title="제출"
              disabled={!canAgree}
              onClick={() => void handleAgree()}
              className="inline-flex h-8 cursor-pointer items-center rounded border border-primary bg-primary px-3 text-[12px] font-medium text-white hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-50 dark_v2:border-sky-400/70 dark_v2:bg-sky-400/15 dark_v2:text-sky-200 dark_v2:hover:bg-sky-400/25 dark_v2:active:bg-sky-400/30"
            >
              {cancelling ? '취소 중…' : submitting ? '처리 중…' : '제출'}
            </button>
            <button
              type="button"
              title="취소"
              disabled={cancelling}
              onClick={handleCancel}
              className="inline-flex h-8 cursor-pointer items-center rounded border border-border bg-background px-3 text-[12px] font-medium text-foreground hover:bg-muted disabled:cursor-not-allowed disabled:opacity-50"
            >
              {cancelling ? '취소 중…' : '취소'}
            </button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

/** 데이터요청 페이지 URL (from 포함) */
export function dataRequestPageHref(fromPath?: string): string {
  return buildDataRequestHref(
    fromPath ??
      (typeof window !== 'undefined'
        ? `${window.location.pathname}${window.location.search}`
        : '')
  )
}

function requestDataRequestCancel(cancelId: string) {
  const id = String(cancelId ?? '').trim()
  if (!id) return
  void fetch(withBasePath('/api/data-request/cancel'), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ cancelId: id }),
    credentials: 'include',
    keepalive: true,
  }).catch(() => {})
}

/** fetch helper — JSON 또는 NDJSON(진행) 응답. basePath 반영 */
export async function postDataRequestJson(
  apiPath: string,
  body: Record<string, unknown>,
  opts?: {
    onProgress?: (p: DataRequestProgressState) => void
    /** 소프트 취소 — cancel API 및/또는 fetch abort */
    signal?: AbortSignal
    /** 하드 끊기 — fetch 자체 abort (모달 강제 종료) */
    disconnectSignal?: AbortSignal
    cancelId?: string
    /**
     * true면 soft cancel 시 fetch를 바로 끊지 않고 cancel API로 서버 작업을 멈춘다.
     * UI는 모달을 즉시 닫고, 서버 tmp 정리는 백그라운드에서 이어진다.
     * 관망 SHP 등 장시간 NDJSON 전용. JSON 짧은 접수에는 쓰지 말 것.
     */
    keepConnectionOnCancel?: boolean
  }
): Promise<SecurityPledgeSubmitResult & Record<string, unknown>> {
  const cancelId =
    String(opts?.cancelId ?? body.cancelId ?? '').trim() || undefined
  const payload = cancelId ? { ...body, cancelId } : body
  const keepConnection = Boolean(opts?.keepConnectionOnCancel && cancelId)

  const soft = opts?.signal
  const disconnect = opts?.disconnectSignal
  const retryTimers: number[] = []

  const onSoftCancel = () => {
    if (keepConnection && cancelId) {
      requestDataRequestCancel(cancelId)
      retryTimers.push(
        window.setTimeout(() => requestDataRequestCancel(cancelId), 200),
        window.setTimeout(() => requestDataRequestCancel(cancelId), 1000)
      )
    }
  }
  if (soft) {
    if (soft.aborted) onSoftCancel()
    else soft.addEventListener('abort', onSoftCancel, { once: true })
  }

  /** 연결 유지 취소면 disconnect만 fetch에. 아니면 soft도 fetch 중단 */
  const fetchSignal = keepConnection
    ? disconnect
    : soft && disconnect && typeof AbortSignal.any === 'function'
      ? AbortSignal.any([soft, disconnect])
      : disconnect ?? soft

  try {
    const res = await fetch(withBasePath(apiPath), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      credentials: 'include',
      signal: fetchSignal,
    })
    const contentType = String(res.headers.get('content-type') ?? '')
    if (contentType.includes('ndjson')) {
      return readDataRequestNdjson(res, opts?.onProgress, soft, disconnect)
    }
    if (soft?.aborted) {
      return {
        success: false,
        error: '요청이 취소되었습니다.',
        code: 'ABORTED',
      }
    }
    disconnect?.throwIfAborted()
    const data = (await res.json().catch(() => ({}))) as SecurityPledgeSubmitResult & {
      error?: string
    }
    if (!res.ok || !data.success) {
      return {
        success: false,
        error: typeof data.error === 'string' ? data.error : '요청 실패',
        code: typeof data.code === 'string' ? data.code : undefined,
      }
    }
    /** JSON(비스트림) 경로 — 스트림 진행이 없으므로 완료 시 1/1로 맞춤 */
    opts?.onProgress?.({ done: 1, total: 1 })
    return data
  } finally {
    soft?.removeEventListener('abort', onSoftCancel)
    for (const t of retryTimers) window.clearTimeout(t)
  }
}

async function readDataRequestNdjson(
  res: Response,
  onProgress?: (p: DataRequestProgressState) => void,
  softSignal?: AbortSignal,
  disconnectSignal?: AbortSignal
): Promise<SecurityPledgeSubmitResult & Record<string, unknown>> {
  if (!res.body) {
    return { success: false, error: '응답이 비어 있습니다.' }
  }
  const reader = res.body.getReader()
  const onHardAbort = () => {
    void reader.cancel().catch(() => {})
  }
  if (disconnectSignal) {
    if (disconnectSignal.aborted) {
      onHardAbort()
      throw new DOMException('Aborted', 'AbortError')
    }
    disconnectSignal.addEventListener('abort', onHardAbort, { once: true })
  }
  const decoder = new TextDecoder()
  let buffer = ''
  let final: SecurityPledgeSubmitResult & Record<string, unknown> | null = null

  try {
    while (true) {
      disconnectSignal?.throwIfAborted()
      const { done, value } = await reader.read()
      if (done) break
      buffer += decoder.decode(value, { stream: true })
      const parts = buffer.split('\n')
      buffer = parts.pop() ?? ''
      for (const part of parts) {
        const line = part.trim()
        if (!line) continue
        let parsed: DataRequestProgressLine
        try {
          parsed = JSON.parse(line) as DataRequestProgressLine
        } catch {
          continue
        }
        if (parsed.type === 'keepalive') continue
        if (parsed.type === 'progress') {
          if (softSignal?.aborted) continue
          const raw = parsed as DataRequestProgressLine & {
            done?: number
            total?: number
            message?: string
            aggregating?: boolean
          }
          const clamped = clampProgress(
            Number(raw.done ?? 0),
            Number(raw.total ?? 1)
          )
          onProgress?.({
            done: clamped.done,
            total: clamped.total,
            message: raw.message,
            ...(raw.aggregating ? { aggregating: true } : {}),
          })
          continue
        }
        if (parsed.type === 'error') {
          if (softSignal?.aborted) {
            return {
              success: false,
              error: '요청이 취소되었습니다.',
              code: 'ABORTED',
            }
          }
          return { success: false, error: parsed.error || '요청 실패' }
        }
        if (parsed.type === 'done') {
          final = {
            success: parsed.success,
            error: parsed.error,
            code: parsed.code,
            warning: parsed.warning,
            fileGroupKey: parsed.fileGroupKey,
            auth: parsed.auth,
            immediateDownload: parsed.immediateDownload,
          }
        }
      }
    }
  } finally {
    disconnectSignal?.removeEventListener('abort', onHardAbort)
  }

  disconnectSignal?.throwIfAborted()

  if (final) {
    /** 서버가 성공을 확정했으면 늦은 soft cancel로 뒤집지 않음 */
    if (final.success) return final
    if (softSignal?.aborted || final.code === 'ABORTED') {
      return {
        success: false,
        error: '요청이 취소되었습니다.',
        code: 'ABORTED',
      }
    }
    return {
      success: false,
      error: typeof final.error === 'string' ? final.error : '요청 실패',
      code: typeof final.code === 'string' ? final.code : undefined,
    }
  }
  if (softSignal?.aborted) {
    return {
      success: false,
      error: '요청이 취소되었습니다.',
      code: 'ABORTED',
    }
  }
  return { success: false, error: res.ok ? '응답이 비어 있습니다.' : '요청 실패' }
}
