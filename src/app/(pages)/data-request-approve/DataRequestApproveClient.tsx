'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'
import { ArrowLeft, Search, RotateCcw, ChartColumn } from 'lucide-react'
import { useSession } from 'next-auth/react'
import { call } from '@/lib/api'
import { withBasePathNav } from '@/lib/basePath'
import { isSuperUser } from '@/lib/auth/superUser'
import { cn } from '@/lib/utils'
import { Input } from '@/app/shadcnComponents/ui/input'
import { Button } from '@/app/shadcnComponents/ui/button'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/app/shadcnComponents/ui/dialog'
import { VillagePatrolSuggestInput } from '@/app/(pages)/map/_mapContents/safty/villagePatrol/VillagePatrolSuggestInput'
import { downloadDataRequestZip } from '@/app/(pages)/_components/securityPledge/downloadDataRequestZip'
import { DataRequestStatsModal } from '@/app/(pages)/data-request-approve/DataRequestStatsModal'

/** 목록 표 셀 — 좁은 폭에서 wrap 대신 말줄임. 기본 좌측(순번·승인상태만 중앙) */
const CELL =
  'max-w-0 truncate px-2 py-2.5 text-left text-[12px] [&_*]:max-w-full [&_*]:truncate'
const CELL_CENTER = cn(CELL, 'text-center')
/** 목록 thead — 데이터 이력관리(LayerManageHistoryTab) th와 동일. 기본 좌측 */
const TH =
  'max-w-0 truncate border-r bg-muted px-3 py-1.5 text-left font-medium'
const TH_CENTER = cn(TH, 'text-center')
/** 상세 라벨·값 — 이 화면만 한 줄 말줄임 (전역 break-all 덮어씀) */
const DETAIL_LABEL =
  'standard-detail-attr-label standard-detail-attr-cell-border !whitespace-nowrap overflow-hidden text-ellipsis'
const DETAIL_VALUE =
  'standard-detail-attr-value standard-detail-attr-cell-border !break-normal overflow-hidden text-ellipsis whitespace-nowrap'

type AuthUser = {
  usrId: string
  usrName: string
  ugName: string
  utName: string
  usrTel: string
}

type FileDetail = {
  drfKey: number
  fileLayer: string | null
  fileLayerKor: string | null
  fileLayerKey?: string | null
  fileSuccess: string | null
  fileAccept: string | null
  fileAcceptAuthor: string | null
  fileAcceptDate?: string | null
  acceptLabel: string
  authorLabel: string
  authUsers?: AuthUser[]
  fileAcceptUser: string | null
  canAct?: boolean
}

type GroupRow = {
  fileGroupKey: number
  fileUserName: string | null
  fileUserId: string
  userIp: string | null
  fileDate: string
  fileLayer: string | null
  fileLayerKor: string
  fileLayerKey: string | null
  fileType: string
  fileGroupCount: number
  fileAccept: string
  fileAcceptAuthor: string
  fileAcceptDate?: string | null
  fileAcceptUser?: string | null
  acceptLabel: string
  authorLabel: string
  authUsers?: AuthUser[]
  canAct?: boolean
  fileAvailable?: boolean
  /** ZIP 없음: expired=보관 만료 판별, missing=미생성·경로 문제 등 */
  fileUnavailableReason?: 'expired' | 'missing' | null
  fileList: FileDetail[]
}

function safeFromPath(raw: string | null): string | null {
  if (!raw) return null
  let decoded = raw
  try {
    decoded = decodeURIComponent(raw)
  } catch {
    decoded = raw
  }
  const trimmed = decoded.trim()
  if (!trimmed.startsWith('/') || trimmed.startsWith('//')) return null
  if (trimmed.includes('://')) return null
  return trimmed
}

const fieldRowClass = 'flex items-center gap-1.5 text-[11px] text-muted-foreground'

function formatLayerDisplayName(
  kor: string | null | undefined,
  eng: string | null | undefined
): string {
  const k = String(kor ?? '').trim()
  const e = String(eng ?? '').trim()
  if (k && e && k !== e) return `${k}(${e})`
  return k || e || '-'
}

/** 일시 표시 — YYYY-MM-DD HH:MM까지만 (초·저장값은 그대로) */
function formatDateMinute(raw: string | null | undefined): string {
  const s = String(raw ?? '').trim()
  if (!s) return '-'
  const m = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2})/.exec(s)
  if (m) return `${m[1]} ${m[2]}`
  return s.length >= 16 ? s.slice(0, 16) : s
}

/** 처리자명 — «서약없음»은 '-' */
function formatAcceptUser(raw: string | null | undefined): string {
  const s = String(raw ?? '').trim()
  if (!s || s === '서약없음') return '-'
  return s
}

/** 승인상태 칩 — 반려=빨강, 대기=회색, 승인·자동승인=파랑 (standard-status-badge) */
function AcceptStatusChip({
  accept,
  acceptLabel,
}: {
  accept: string
  acceptLabel: string
}) {
  const a = String(accept ?? '').trim()
  const label = String(acceptLabel ?? '').trim() || '-'
  const tone =
    label === '자동승인' || a === 'Y'
      ? 'standard-status-badge-primary border-primary/35'
      : a === 'N'
        ? 'standard-status-badge-ended border-destructive/30'
        : 'standard-status-badge-muted border-border'
  return (
    <span className={cn('standard-status-badge border', tone)} title={label}>
      {label}
    </span>
  )
}

function isTeamAuthor(author: string | null | undefined): boolean {
  return String(author ?? '').trim() === 'team'
}

type AuthUserLayerRow = AuthUser & {
  layerKey: string
  layerLabel: string
}

function buildAuthUserLayerRows(fileList: FileDetail[]): AuthUserLayerRow[] {
  const byKey = new Map<string, AuthUserLayerRow>()
  for (const f of fileList) {
    if (!isTeamAuthor(f.fileAcceptAuthor)) continue
    const layerKey = String(f.fileLayer ?? '')
      .trim()
      .toLowerCase()
    if (!layerKey) continue
    const layerLabel = formatLayerDisplayName(f.fileLayerKor, f.fileLayer)
    for (const u of f.authUsers ?? []) {
      const uid = String(u.usrId ?? '').trim()
      if (!uid) continue
      const rowKey = `${layerKey}::${uid}`
      if (byKey.has(rowKey)) continue
      byKey.set(rowKey, {
        ...u,
        usrId: uid,
        layerKey,
        layerLabel,
      })
    }
  }
  return Array.from(byKey.values()).sort((a, b) => {
    const layerCmp = a.layerLabel.localeCompare(b.layerLabel, 'ko')
    if (layerCmp !== 0) return layerCmp
    return (a.usrName || a.usrId).localeCompare(b.usrName || b.usrId, 'ko')
  })
}

function AuthUsersDetailButton({
  rows,
  onOpen,
}: {
  rows: AuthUserLayerRow[]
  onOpen: (rows: AuthUserLayerRow[]) => void
}) {
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      className="h-6 shrink-0 px-2 text-[10px]"
      title="승인 사용자 상세"
      onClick={(e) => {
        e.stopPropagation()
        onOpen(rows)
      }}
    >
      상세보기
    </Button>
  )
}

type Props = {
  /** 콘솔 임베드 — 뒤로·페이지 제목 숨김 */
  embedded?: boolean
}

/** 승인상태 필터 — 빈 문자열 = «전체». 구 승인 화면의 «대기중(P)» 기본값 사용 금지 */
const DEFAULT_FILE_ACCEPT = ''

export function DataRequestApproveClient({ embedded = false }: Props) {
  const router = useRouter()
  const searchParams = useSearchParams()
  const { data: session } = useSession()
  const pageTitle = '데이터 다운로드 요청'
  const fromPath = useMemo(
    () => (embedded ? null : safeFromPath(searchParams.get('from'))),
    [embedded, searchParams]
  )
  const includeSuperAdminName = isSuperUser(session?.user?.id)
  const sessionUserId = String(session?.user?.id ?? '').trim()

  const [keyword, setKeyword] = useState('')
  const [fileType, setFileType] = useState('')
  const [userName, setUserName] = useState('')
  const [fileAccept, setFileAccept] = useState(DEFAULT_FILE_ACCEPT)
  const [startDate, setStartDate] = useState('')
  const [endDate, setEndDate] = useState('')
  const [page, setPage] = useState(1)
  const [list, setList] = useState<GroupRow[]>([])
  const [totalCnt, setTotalCnt] = useState(0)
  const [totalPages, setTotalPages] = useState(1)
  const [fileTypes, setFileTypes] = useState<string[]>([])
  const [userNames, setUserNames] = useState<string[]>([])
  const [canFilterByUser, setCanFilterByUser] = useState(false)
  const [loading, setLoading] = useState(false)
  const [actingKey, setActingKey] = useState<number | null>(null)
  const [downloading, setDownloading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [selectedGroupKey, setSelectedGroupKey] = useState<number | null>(null)
  const [statsOpen, setStatsOpen] = useState(false)
  const [authUsersModalRows, setAuthUsersModalRows] = useState<AuthUserLayerRow[] | null>(
    null
  )
  const [authUsersSearch, setAuthUsersSearch] = useState('')
  const [keepNoticeText, setKeepNoticeText] = useState<string | null>(null)
  const showUserFilter = canFilterByUser

  const openAuthUsersModal = useCallback((rows: AuthUserLayerRow[]) => {
    setAuthUsersSearch('')
    setAuthUsersModalRows(rows)
  }, [])

  const filteredAuthUsers = useMemo(() => {
    const rows = authUsersModalRows ?? []
    const q = authUsersSearch.trim().toLowerCase()
    if (!q) return rows
    return rows.filter((u) => {
      const hay =
        `${u.layerLabel} ${u.usrName} ${u.usrId} ${u.ugName} ${u.utName} ${u.usrTel}`.toLowerCase()
      return hay.includes(q)
    })
  }, [authUsersModalRows, authUsersSearch])

  const selected = useMemo(
    () => list.find((g) => g.fileGroupKey === selectedGroupKey) ?? null,
    [list, selectedGroupKey]
  )
  const isOwner = Boolean(
    selected && sessionUserId && selected.fileUserId === sessionUserId
  )
  const isSessionSuper = isSuperUser(session?.user?.id)
  /** 본인 또는 슈퍼 — 승인 건만 실제 다운로드 가능 */
  const canShowDownload = Boolean(selected && (isOwner || isSessionSuper))
  const fileAvailable = selected?.fileAvailable !== false
  const canDownload =
    canShowDownload &&
    String(selected?.fileAccept ?? '').trim() === 'Y' &&
    fileAvailable
  const unavailableReason =
    !fileAvailable && selected?.fileUnavailableReason === 'expired'
      ? 'expired'
      : !fileAvailable
        ? 'missing'
        : null
  const unavailableHint =
    unavailableReason === 'expired'
      ? '보관 기간이 지나 파일을 받을 수 없습니다.'
      : unavailableReason === 'missing'
        ? '저장된 파일을 찾을 수 없습니다.'
        : null
  const showUnavailableHint =
    canShowDownload &&
    String(selected?.fileAccept ?? '').trim() === 'Y' &&
    Boolean(unavailableHint)

  const load = useCallback(
    async (
      nextPage = 1,
      overrides?: {
        keyword?: string
        fileType?: string
        userName?: string
        fileAccept?: string
        startDate?: string
        endDate?: string
      }
    ) => {
      setLoading(true)
      setError(null)
      const kw = overrides?.keyword ?? keyword
      const ft = overrides?.fileType ?? fileType
      const un = overrides?.userName ?? userName
      const fa = overrides?.fileAccept ?? fileAccept
      const sd = overrides?.startDate ?? startDate
      const ed = overrides?.endDate ?? endDate
      try {
        const res = await call('', 'POST', {
          service: 'dataRequestService',
          action: 'listDataRequests',
          params: {
            keyword: kw,
            fileType: ft,
            fileUserName: un,
            fileAccept: fa,
            startDate: sd,
            endDate: ed,
            page: nextPage,
            pageSize: 20,
          },
        })
        const d = res?.data ?? res
        if (!d?.success) {
          setError(d?.error ?? '목록을 불러오지 못했습니다.')
          setList([])
          setSelectedGroupKey(null)
          return
        }
        const nextList: GroupRow[] = Array.isArray(d.data?.list) ? d.data.list : []
        // #region agent log
        {
          const rejectish = nextList.filter((g) =>
            /거부|반려/.test(String(g.acceptLabel ?? ''))
          )
          const emptyAuthor = nextList.filter((g) => !String(g.authorLabel ?? '').trim())
          const payload = {
            sessionId: '137ab9',
            runId: 'post-fix',
            hypothesisId: 'H3-H4',
            location: 'DataRequestApproveClient.tsx:load',
            message: 'client list labels',
            data: {
              count: nextList.length,
              canApprove: Boolean(d.data?.canApprove),
              filterAccept: fa || null,
              rejectLabels: rejectish.map((g) => g.acceptLabel),
              emptyAuthorCount: emptyAuthor.length,
              emptyAuthorAccept: emptyAuthor.slice(0, 5).map((g) => g.acceptLabel),
              sample: nextList.slice(0, 6).map((g) => ({
                accept: g.acceptLabel,
                author: g.authorLabel || '(empty)',
                canAct: g.canAct,
              })),
            },
            timestamp: Date.now(),
          }
          fetch('http://127.0.0.1:7661/ingest/72b25473-e2a6-4282-95b9-a6babaf12624', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'X-Debug-Session-Id': '137ab9',
            },
            body: JSON.stringify(payload),
          }).catch(() => {})
        }
        // #endregion
        setCanFilterByUser(Boolean(d.data?.canFilterByUser))
        setList(nextList)
        setTotalCnt(Number(d.data?.totalCnt) || 0)
        setTotalPages(Number(d.data?.totalPages) || 1)
        setPage(Number(d.data?.page) || nextPage)
        if (Array.isArray(d.data?.fileTypes)) setFileTypes(d.data.fileTypes)
        const notice = String(d.data?.keepNoticeText ?? '').trim()
        setKeepNoticeText(d.data?.keepEnabled && notice ? notice : null)
        setSelectedGroupKey((prev) => {
          if (prev != null && nextList.some((g) => g.fileGroupKey === prev)) return prev
          return nextList[0]?.fileGroupKey ?? null
        })
      } catch (e) {
        setError(e instanceof Error ? e.message : '목록 조회 실패')
        setList([])
        setSelectedGroupKey(null)
      } finally {
        setLoading(false)
      }
    },
    [keyword, fileType, userName, fileAccept, startDate, endDate]
  )

  useEffect(() => {
    void load(1)
  }, [])

  useEffect(() => {
    if (!canFilterByUser) {
      setUserNames([])
      return
    }
    void call('', 'POST', {
      service: 'usrService',
      action: 'listUsers',
      params: {},
    })
      .then((res) => {
        const users = (res?.data?.data ?? res?.data ?? []) as {
          usrName?: string | null
        }[]
        const nameSet = new Set<string>()
        if (includeSuperAdminName) nameSet.add('슈퍼관리자')
        if (Array.isArray(users)) {
          for (const u of users) {
            const n = String(u.usrName ?? '').trim()
            if (n) nameSet.add(n)
          }
        }
        setUserNames([...nameSet].sort((a, b) => a.localeCompare(b, 'ko')))
      })
      .catch(() => {
        setUserNames(includeSuperAdminName ? ['슈퍼관리자'] : [])
      })
  }, [canFilterByUser, includeSuperAdminName])

  const handleBack = () => {
    if (fromPath) {
      router.push(withBasePathNav(fromPath))
      return
    }
    if (typeof window !== 'undefined' && window.history.length > 1) {
      router.back()
      return
    }
    router.push(withBasePathNav('/'))
  }

  const handleSearch = () => {
    void load(1)
  }

  const handleReset = () => {
    setKeyword('')
    setFileType('')
    setUserName('')
    setFileAccept(DEFAULT_FILE_ACCEPT)
    setStartDate('')
    setEndDate('')
    void load(1, {
      keyword: '',
      fileType: '',
      userName: '',
      fileAccept: DEFAULT_FILE_ACCEPT,
      startDate: '',
      endDate: '',
    })
  }

  const handleDecide = async (fileGroupKey: number, decision: 'Y' | 'N') => {
    if (actingKey != null) return
    const label = decision === 'Y' ? '승인' : '반려'
    if (!window.confirm(`${label}하시겠습니까?`)) return
    setActingKey(fileGroupKey)
    try {
      const res = await call('', 'POST', {
        service: 'dataRequestService',
        action: 'approveDataRequest',
        params: { fileGroupKey, decision },
      })
      const d = res?.data ?? res
      if (!d?.success) {
        window.alert(d?.error ?? `${label} 실패`)
        return
      }
      await load(page)
    } catch (e) {
      window.alert(e instanceof Error ? e.message : `${label} 실패`)
    } finally {
      setActingKey(null)
    }
  }

  const handleDownload = async () => {
    if (!selected || !canDownload || downloading || !fileAvailable) return
    setDownloading(true)
    try {
      await downloadDataRequestZip(selected.fileGroupKey)
    } catch (e) {
      window.alert(e instanceof Error ? e.message : '다운로드 실패')
    } finally {
      setDownloading(false)
    }
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-[5px] border border-border bg-card">
      {!embedded ? (
        <div className="flex shrink-0 items-center gap-3 border-b border-border bg-muted/20 px-5 py-4">
          <div className="flex min-w-0 items-center gap-2">
            <button
              type="button"
              title="뒤로"
              onClick={handleBack}
              className="flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-md border border-border/70 text-muted-foreground hover:bg-muted hover:text-foreground"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden />
            </button>
            <h1 className="truncate text-lg font-bold text-foreground">{pageTitle}</h1>
          </div>
        </div>
      ) : null}

      <div className="flex shrink-0 items-center justify-between gap-3 border-b border-border/60 px-5 py-3">
            <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2">
              <label className={fieldRowClass}>
                <span className="shrink-0">검색어</span>
                <Input
                  value={keyword}
                  onChange={(e) => setKeyword(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') handleSearch()
                  }}
                  placeholder="통합검색"
                  className="h-8 w-44 text-[12px]"
                  title="검색어"
                />
              </label>
              <label className={fieldRowClass}>
                <span className="shrink-0">시작일</span>
                <Input
                  type="date"
                  value={startDate}
                  onChange={(e) => setStartDate(e.target.value)}
                  className="h-8 w-36 text-[12px]"
                  title="시작일"
                />
              </label>
              <label className={fieldRowClass}>
                <span className="shrink-0">종료일</span>
                <Input
                  type="date"
                  value={endDate}
                  onChange={(e) => setEndDate(e.target.value)}
                  className="h-8 w-36 text-[12px]"
                  title="종료일"
                />
              </label>
              <label className={fieldRowClass}>
                <span className="shrink-0">분류</span>
                <select
                  value={fileType}
                  onChange={(e) => setFileType(e.target.value)}
                  className="h-8 w-24 rounded border border-input bg-background px-2 text-[12px]"
                  title="분류"
                >
                  <option value="">전체</option>
                  {fileTypes.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
              </label>
              <label className={fieldRowClass}>
                <span className="shrink-0">승인상태</span>
                <select
                  value={fileAccept}
                  onChange={(e) => setFileAccept(e.target.value)}
                  className="h-8 w-24 rounded border border-input bg-background px-2 text-[12px]"
                  title="승인상태"
                >
                  <option value="">전체</option>
                  <option value="P">대기중</option>
                  <option value="Y">승인</option>
                  <option value="AUTO">자동승인</option>
                  <option value="N">반려</option>
                </select>
              </label>
              {showUserFilter ? (
                <label className={fieldRowClass}>
                  <span className="shrink-0">사용자</span>
                  <VillagePatrolSuggestInput
                    value={userName}
                    onChange={setUserName}
                    options={userNames}
                    placeholder="이름 검색"
                    aria-label="사용자"
                    className="h-8 w-36 rounded border border-input bg-background px-2 text-[12px] text-foreground outline-none focus-visible:ring-1 focus-visible:ring-ring"
                  />
                </label>
              ) : null}
              <Button
                type="button"
                size="sm"
                className="h-8 cursor-pointer"
                title="검색"
                onClick={handleSearch}
                disabled={loading}
              >
                <Search className="h-3.5 w-3.5" aria-hidden />
                검색
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-8 cursor-pointer"
                title="초기화"
                onClick={handleReset}
                disabled={loading}
              >
                <RotateCcw className="h-3.5 w-3.5" aria-hidden />
                초기화
              </Button>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <span className="text-[12px] text-muted-foreground">총 {totalCnt}건</span>
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-8 cursor-pointer gap-1"
                title="통계보기"
                onClick={() => setStatsOpen(true)}
              >
                <ChartColumn className="h-3.5 w-3.5" aria-hidden />
                통계보기
              </Button>
            </div>
          </div>

          {keepNoticeText ? (
            <p className="shrink-0 border-b border-border px-5 py-2 text-[12px] text-destructive">
              {keepNoticeText}
            </p>
          ) : null}

          {error ? (
            <p className="shrink-0 border-b border-red-100 bg-red-50/50 px-5 py-2 text-[12px] text-destructive">
              {error}
            </p>
          ) : null}

          <div className="flex min-h-0 flex-1">
            <div className="flex min-h-0 min-w-0 flex-[3] flex-col border-r border-border">
              <div className="min-h-0 flex-1 overflow-auto">
                <table className="w-full min-w-0 table-fixed border-collapse text-xs">
                  <colgroup>
                    <col className="w-[5%]" />
                    <col className="w-[8%]" />
                    <col className="w-[14%]" />
                    <col className="w-[24%]" />
                    <col className="w-[8%]" />
                    <col className="w-[8%]" />
                    <col className="w-[7%]" />
                    <col className="w-[8%]" />
                    <col className="w-[18%]" />
                  </colgroup>
                  <thead className="sticky top-0 z-10 border-b border-border">
                    <tr>
                      <th className={TH_CENTER} title="순번">
                        순번
                      </th>
                      <th className={TH} title="사용자명">
                        사용자명
                      </th>
                      <th className={TH} title="요청일시">
                        요청일시
                      </th>
                      <th className={TH} title="레이어명">
                        레이어명
                      </th>
                      <th className={TH} title="파일분류">
                        파일분류
                      </th>
                      <th className={TH_CENTER} title="승인상태">
                        승인상태
                      </th>
                      <th className={TH} title="권한 분류">
                        권한 분류
                      </th>
                      <th className={TH} title="처리자명">
                        처리자명
                      </th>
                      <th className={cn(TH, 'border-r-0')} title="처리일시">
                        처리일시
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {loading && list.length === 0 ? (
                      <tr>
                        <td colSpan={9} className="px-3 py-8 text-center text-muted-foreground">
                          불러오는 중…
                        </td>
                      </tr>
                    ) : list.length === 0 ? (
                      <tr>
                        <td colSpan={9} className="px-3 py-8 text-center text-muted-foreground">
                          목록이 없습니다
                        </td>
                      </tr>
                    ) : (
                      list.map((g, idx) => {
                        const seq = (page - 1) * 20 + idx + 1
                        const active = selectedGroupKey === g.fileGroupKey
                        const userLabel = g.fileUserName || g.fileUserId
                        const layerLabel =
                          g.fileGroupCount > 1
                            ? String(g.fileLayerKor ?? '').trim() ||
                              formatLayerDisplayName(null, g.fileLayer)
                            : formatLayerDisplayName(g.fileLayerKor, g.fileLayer)
                        const acceptUser = formatAcceptUser(g.fileAcceptUser)
                        const acceptDate = formatDateMinute(g.fileAcceptDate)
                        const requestDate = formatDateMinute(g.fileDate)
                        return (
                          <tr
                            key={g.fileGroupKey}
                            className={cn(
                              'cursor-pointer border-b border-border/50 transition-colors hover:bg-muted/40',
                              active && 'bg-primary/5'
                            )}
                            onClick={() => setSelectedGroupKey(g.fileGroupKey)}
                          >
                            <td
                              className={cn(CELL_CENTER, 'text-muted-foreground')}
                              title={String(seq)}
                            >
                              {seq}
                            </td>
                            <td className={CELL} title={userLabel}>
                              {userLabel}
                            </td>
                            <td className={CELL} title={requestDate}>
                              {requestDate}
                            </td>
                            <td className={cn(CELL, 'text-[11px]')} title={layerLabel}>
                              {layerLabel}
                            </td>
                            <td className={CELL} title={g.fileType}>
                              {g.fileType}
                            </td>
                            <td className={CELL_CENTER} title={g.acceptLabel}>
                              <AcceptStatusChip
                                accept={g.fileAccept}
                                acceptLabel={g.acceptLabel}
                              />
                            </td>
                            <td className={CELL} title={g.authorLabel || '-'}>
                              {g.authorLabel || '-'}
                            </td>
                            <td className={CELL} title={acceptUser}>
                              {acceptUser}
                            </td>
                            <td className={CELL} title={acceptDate}>
                              {acceptDate}
                            </td>
                          </tr>
                        )
                      })
                    )}
                  </tbody>
                </table>
              </div>

              <div className="flex shrink-0 items-center justify-center gap-3 border-t border-border px-5 py-1.5">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  title="이전"
                  disabled={page <= 1 || loading}
                  onClick={() => void load(page - 1)}
                >
                  이전
                </Button>
                <span className="text-[12px] text-muted-foreground">
                  {page} / {totalPages}
                </span>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  title="다음"
                  disabled={page >= totalPages || loading}
                  onClick={() => void load(page + 1)}
                >
                  다음
                </Button>
              </div>
            </div>

            <aside className="flex min-h-0 min-w-0 flex-[1] flex-col bg-background">
              <div className="flex shrink-0 items-center border-b border-border bg-muted px-3 py-1.5 text-xs font-medium">
                <h2 className="text-xs font-medium">상세보기</h2>
              </div>
              {!selected ? (
                <div className="min-h-0 flex-1 px-4 py-3">
                  <p className="standard-detail-attr-empty">선택된 요청이 없습니다</p>
                </div>
              ) : (
                <>
                  <div className="flex min-h-0 flex-1 flex-col">
                    <section className="shrink-0 border-b border-border px-3 pb-2 pt-2">
                      <div className="mb-1.5 flex items-center justify-between gap-2">
                        <h3 className="text-[11px] font-semibold text-foreground/90">기본 정보</h3>
                      </div>
                      <table className="standard-detail-attr-table">
                        <tbody>
                          <tr>
                            <th className={DETAIL_LABEL}>사용자</th>
                            <td
                              className={DETAIL_VALUE}
                              title={selected.fileUserName || selected.fileUserId}
                            >
                              {selected.fileUserName || selected.fileUserId}
                            </td>
                          </tr>
                          <tr>
                            <th className={DETAIL_LABEL}>요청 IP</th>
                            <td className={DETAIL_VALUE} title={selected.userIp || '-'}>
                              {selected.userIp || '-'}
                            </td>
                          </tr>
                          <tr>
                            <th className={DETAIL_LABEL}>요청일시</th>
                            <td
                              className={DETAIL_VALUE}
                              title={formatDateMinute(selected.fileDate)}
                            >
                              {formatDateMinute(selected.fileDate)}
                            </td>
                          </tr>
                          <tr>
                            <th className={DETAIL_LABEL}>파일 분류</th>
                            <td className={DETAIL_VALUE} title={selected.fileType}>
                              {selected.fileType}
                            </td>
                          </tr>
                          <tr>
                            <th className={DETAIL_LABEL}>승인상태</th>
                            <td
                              className={cn(DETAIL_VALUE, 'standard-detail-attr-value-title')}
                              title={selected.acceptLabel}
                            >
                              <AcceptStatusChip
                                accept={selected.fileAccept}
                                acceptLabel={selected.acceptLabel}
                              />
                            </td>
                          </tr>
                          <tr>
                            <th className={DETAIL_LABEL}>권한 분류</th>
                            <td className={DETAIL_VALUE} title={selected.authorLabel || '-'}>
                              {selected.authorLabel || '-'}
                            </td>
                          </tr>
                          <tr>
                            <th className={DETAIL_LABEL}>처리자명</th>
                            <td
                              className={DETAIL_VALUE}
                              title={formatAcceptUser(selected.fileAcceptUser)}
                            >
                              {formatAcceptUser(selected.fileAcceptUser)}
                            </td>
                          </tr>
                          <tr>
                            <th className={DETAIL_LABEL}>처리일시</th>
                            <td
                              className={DETAIL_VALUE}
                              title={formatDateMinute(selected.fileAcceptDate)}
                            >
                              {formatDateMinute(selected.fileAcceptDate)}
                            </td>
                          </tr>
                        </tbody>
                      </table>
                    </section>

                    <section className="flex min-h-0 flex-1 flex-col px-3 pb-2 pt-2">
                      <div className="mb-1.5 flex shrink-0 items-center justify-between gap-2">
                        <h3 className="text-[11px] font-semibold text-foreground/90">레이어 정보</h3>
                        <span className="text-[11px] text-muted-foreground">
                          총 {selected.fileList.length}건
                        </span>
                      </div>
                      <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-sm border border-border">
                        {selected.fileList.length === 0 ? (
                          <p className="standard-detail-attr-empty !rounded-none !border-0">
                            세부 파일이 없습니다
                          </p>
                        ) : (
                          <div className="min-h-0 flex-1 overflow-auto">
                            {(() => {
                              const showTeamCols = isTeamAuthor(selected.fileAcceptAuthor)
                              return (
                            <table className="w-full table-fixed border-collapse text-[11px]">
                              <colgroup>
                                {showTeamCols ? (
                                  <>
                                    <col className="w-[42%]" />
                                    <col className="w-[28%]" />
                                    <col className="w-[30%]" />
                                  </>
                                ) : (
                                  <>
                                    <col className="w-[60%]" />
                                    <col className="w-[40%]" />
                                  </>
                                )}
                              </colgroup>
                              <thead className="sticky top-0 z-10">
                                <tr>
                                  <th
                                    className="border-b border-r border-border bg-muted px-2 py-1.5 text-left font-semibold text-foreground/90"
                                    title="레이어명"
                                  >
                                    레이어명
                                  </th>
                                  <th
                                    className="border-b border-r border-border bg-muted px-2 py-1.5 text-left font-semibold text-foreground/90"
                                    title="관리번호"
                                  >
                                    관리번호
                                  </th>
                                  {showTeamCols ? (
                                    <th
                                      className="border-b border-border bg-muted px-2 py-1.5 text-center font-semibold text-foreground/90"
                                      title="승인 상태"
                                    >
                                      승인 상태
                                    </th>
                                  ) : null}
                                </tr>
                              </thead>
                              <tbody>
                                {selected.fileList.map((f) => {
                                  const layer = formatLayerDisplayName(
                                    f.fileLayerKor,
                                    f.fileLayer
                                  )
                                  const mgmtNo = f.fileLayerKey || '-'
                                  return (
                                    <tr key={f.drfKey}>
                                      <td
                                        className={cn(
                                          DETAIL_VALUE,
                                          'border-b border-r border-border',
                                          showTeamCols && '!overflow-visible whitespace-normal'
                                        )}
                                        title={layer}
                                      >
                                        {showTeamCols ? (
                                          <span className="inline-flex max-w-full items-center gap-1.5">
                                            <span className="min-w-0 truncate">{layer}</span>
                                            <AuthUsersDetailButton
                                              rows={buildAuthUserLayerRows([f])}
                                              onOpen={openAuthUsersModal}
                                            />
                                          </span>
                                        ) : (
                                          layer
                                        )}
                                      </td>
                                      <td
                                        className={cn(
                                          DETAIL_VALUE,
                                          'border-b border-border',
                                          showTeamCols && 'border-r'
                                        )}
                                        title={mgmtNo}
                                      >
                                        {mgmtNo}
                                      </td>
                                      {showTeamCols ? (
                                        <td
                                          className={cn(
                                            DETAIL_VALUE,
                                            'border-b border-border text-center'
                                          )}
                                          title={f.acceptLabel}
                                        >
                                          <AcceptStatusChip
                                            accept={String(f.fileAccept ?? '')}
                                            acceptLabel={f.acceptLabel}
                                          />
                                        </td>
                                      ) : null}
                                    </tr>
                                  )
                                })}
                              </tbody>
                            </table>
                              )
                            })()}
                          </div>
                        )}
                      </div>
                    </section>
                  </div>

                  {(selected.fileAccept === 'P' && selected.canAct) ||
                  canShowDownload ? (
                    <div className="flex shrink-0 items-center justify-between gap-2 border-t border-border bg-[#fff] px-3 py-1.5">
                      <div className="inline-flex items-center gap-1.5">
                        {selected.fileAccept === 'P' && selected.canAct ? (
                          <>
                            <Button
                              type="button"
                              size="sm"
                              className="h-8 cursor-pointer"
                              title="승인"
                              disabled={actingKey === selected.fileGroupKey}
                              onClick={() => void handleDecide(selected.fileGroupKey, 'Y')}
                            >
                              승인
                            </Button>
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              className="h-8 cursor-pointer border-destructive/30 text-destructive hover:bg-destructive/10 hover:text-destructive"
                              title="반려"
                              disabled={actingKey === selected.fileGroupKey}
                              onClick={() => void handleDecide(selected.fileGroupKey, 'N')}
                            >
                              반려
                            </Button>
                          </>
                        ) : null}
                      </div>
                      {canShowDownload ? (
                        <div className="inline-flex items-center gap-2">
                          {showUnavailableHint && unavailableHint ? (
                            <span className="max-w-[14rem] text-right text-[11px] leading-snug text-destructive">
                              {unavailableHint}
                            </span>
                          ) : null}
                          <Button
                            type="button"
                            size="sm"
                            className="h-8 cursor-pointer"
                            title={
                              unavailableHint
                                ? unavailableHint
                                : canDownload
                                  ? '다운로드'
                                  : '승인된 요청만 다운로드할 수 있습니다'
                            }
                            disabled={!canDownload || downloading}
                            onClick={() => void handleDownload()}
                          >
                            {downloading ? '다운로드 중…' : '다운로드'}
                          </Button>
                        </div>
                      ) : null}
                    </div>
                  ) : null}
                </>
              )}
            </aside>
          </div>

      <DataRequestStatsModal open={statsOpen} onOpenChange={setStatsOpen} />

      <Dialog
        open={authUsersModalRows != null}
        onOpenChange={(open) => {
          if (!open) {
            setAuthUsersModalRows(null)
            setAuthUsersSearch('')
          }
        }}
      >
        <DialogContent className="flex h-[500px] max-h-[calc(100vh-2rem)] max-w-[calc(100%-2rem)] flex-col sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>승인 권한 사용자 목록</DialogTitle>
          </DialogHeader>
          <Input
            value={authUsersSearch}
            onChange={(e) => setAuthUsersSearch(e.target.value)}
            placeholder="이름·부서·팀·전화번호 검색"
            className="h-8 shrink-0 text-sm"
          />
          <div className="min-h-0 flex-1 overflow-auto rounded border">
            {!authUsersModalRows?.length ? (
              <p className="px-3 py-6 text-center text-xs text-muted-foreground">
                지정된 승인 사용자가 없습니다.
              </p>
            ) : filteredAuthUsers.length === 0 ? (
              <p className="px-3 py-6 text-center text-xs text-muted-foreground">
                검색 결과가 없습니다.
              </p>
            ) : (
              <table className="w-full table-fixed border-collapse text-[12px]">
                <colgroup>
                  <col className="w-[22%]" />
                  <col className="w-[28%]" />
                  <col className="w-[28%]" />
                  <col className="w-[22%]" />
                </colgroup>
                <thead className="sticky top-0 z-10">
                  <tr>
                    <th className="border-b border-r bg-muted px-2 py-1.5 text-left font-medium">
                      이름
                    </th>
                    <th className="border-b border-r bg-muted px-2 py-1.5 text-left font-medium">
                      부서
                    </th>
                    <th className="border-b border-r bg-muted px-2 py-1.5 text-left font-medium">
                      팀명
                    </th>
                    <th className="border-b bg-muted px-2 py-1.5 text-left font-medium">
                      전화번호
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {filteredAuthUsers.map((u) => (
                    <tr
                      key={`${u.layerKey}::${u.usrId}`}
                      className="border-b border-border/50"
                    >
                      <td
                        className="max-w-0 truncate border-r px-2 py-1.5"
                        title={u.usrName || u.usrId}
                      >
                        {u.usrName || u.usrId}
                      </td>
                      <td
                        className="max-w-0 truncate border-r px-2 py-1.5"
                        title={u.ugName || '-'}
                      >
                        {u.ugName || '-'}
                      </td>
                      <td
                        className="max-w-0 truncate border-r px-2 py-1.5"
                        title={u.utName || '-'}
                      >
                        {u.utName || '-'}
                      </td>
                      <td className="max-w-0 truncate px-2 py-1.5" title={u.usrTel || '-'}>
                        {u.usrTel || '-'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </div>
  )
}
