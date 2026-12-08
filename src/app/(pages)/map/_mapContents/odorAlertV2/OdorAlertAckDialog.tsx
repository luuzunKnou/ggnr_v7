'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { useSession } from 'next-auth/react'
import { call } from '@/lib/api'
import { cn } from '@/lib/utils'
import { OdorComplaintDateTimeField } from '@/app/(pages)/map/_mapContents/odorComplaintV2/OdorComplaintDateTimeField'
import { odorAlertBtnGhost, odorAlertBtnPrimary, odorAlertFieldClass } from './odorAlertConfig'

/** 확인 모달 최소 글자 12px — 공용 11px 클래스 덮어쓰기 */
const field12 = odorAlertFieldClass.replace('text-[11px]', 'text-[12px]')
const btnGhost12 = odorAlertBtnGhost.replace('text-[11px]', 'text-[12px]')
/**
 * dark_v2(관제 다크): 진한 primary 채움 대신 은은한 primary 틴트 + 밝은 하늘색 글자.
 * 필터 칩 활성(dark:bg-primary/25)·팝업 테두리 버튼과 같은 계열이라 남색 바탕에 덜 튀고 어울림.
 */
const btnPrimary12 = cn(
  odorAlertBtnPrimary.replace('text-[11px]', 'text-[12px]'),
  'dark_v2:border-primary/70 dark_v2:bg-primary/20 dark_v2:text-sky-200 dark_v2:hover:bg-primary/30 dark_v2:hover:text-white'
)

/** 확인 처리 결과 — 확인내용(선택)·확인자·확인시각(ISO) */
export type OdorAlertAckPayload = {
  reason: string
  actor: string
  ackedAt: string
}

type UsrOption = {
  usrId: string
  name: string
  label: string
}

type Props = {
  open: boolean
  title: string
  description: string
  onClose: () => void
  onConfirm: (payload: OdorAlertAckPayload) => void
}

let cachedUsers: UsrOption[] | null = null
let usersInflight: Promise<UsrOption[]> | null = null

function formatActorLabel(name: string, usrId: string): string {
  const n = name.trim() || usrId
  return n === usrId ? usrId : `${n}(${usrId})`
}

function toUsrOption(usrId: string, name: string): UsrOption {
  const id = usrId.trim()
  const n = name.trim()
  return { usrId: id, name: n || id, label: formatActorLabel(n, id) }
}

function toDateTimeLocalValue(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`
}

function fromDateTimeLocalValue(local: string): string {
  if (!local.trim()) return new Date().toISOString()
  const d = new Date(local)
  return Number.isNaN(d.getTime()) ? new Date().toISOString() : d.toISOString()
}

function matchesActorQuery(u: UsrOption, query: string): boolean {
  const q = query.trim().toLowerCase()
  if (!q) return true
  return (
    u.label.toLowerCase().includes(q) ||
    u.name.toLowerCase().includes(q) ||
    u.usrId.toLowerCase().includes(q)
  )
}

async function fetchSystemUsers(): Promise<UsrOption[]> {
  if (cachedUsers) return cachedUsers
  if (usersInflight) return usersInflight

  usersInflight = (async () => {
    const res = (await call('', 'POST', {
      service: 'usrService',
      action: 'listUsers',
      params: {},
    })) as {
      success?: boolean
      data?:
        | { success?: boolean; data?: Array<{ usrId?: string; usrName?: string | null }> }
        | Array<{ usrId?: string; usrName?: string | null }>
    }
    const raw = res?.data
    const rows = Array.isArray(raw)
      ? raw
      : Array.isArray((raw as { data?: unknown })?.data)
        ? ((raw as { data: Array<{ usrId?: string; usrName?: string | null }> }).data)
        : []
    const out: UsrOption[] = []
    const seen = new Set<string>()
    for (const u of rows) {
      const usrId = String(u.usrId ?? '').trim()
      if (!usrId || seen.has(usrId)) continue
      seen.add(usrId)
      out.push(toUsrOption(usrId, String(u.usrName ?? '').trim()))
    }
    out.sort((a, b) => a.name.localeCompare(b.name, 'ko') || a.usrId.localeCompare(b.usrId))
    cachedUsers = out
    return out
  })().finally(() => {
    usersInflight = null
  })

  return usersInflight
}

export function OdorAlertAckDialog({ open, title, description, onClose, onConfirm }: Props) {
  const { data: session } = useSession()
  const loginId = String(session?.user?.id ?? '').trim()
  const loginName = (session?.user?.name ?? '').trim()

  const [reason, setReason] = useState('')
  const [actorName, setActorName] = useState('')
  const [actorQuery, setActorQuery] = useState('')
  const [ackedAtLocal, setAckedAtLocal] = useState(() =>
    toDateTimeLocalValue(new Date().toISOString())
  )
  const [users, setUsers] = useState<UsrOption[]>(() => cachedUsers ?? [])
  const [usersReady, setUsersReady] = useState(() => cachedUsers != null)
  const [usersError, setUsersError] = useState(false)
  const [actorOpen, setActorOpen] = useState(false)
  const actorRootRef = useRef<HTMLDivElement>(null)

  const actorOptions = useMemo(() => {
    const list = [...users]
    if (loginId && !list.some((u) => u.usrId === loginId)) {
      list.unshift(toUsrOption(loginId, loginName))
    }
    return list
  }, [users, loginId, loginName])

  const defaultActorName = useMemo(() => {
    if (loginId) {
      const byId = actorOptions.find((u) => u.usrId === loginId)
      if (byId) return byId.label
    }
    return actorOptions[0]?.label || (loginName ? formatActorLabel(loginName, loginName) : '')
  }, [actorOptions, loginId, loginName])

  useEffect(() => {
    const t = window.setTimeout(() => setActorQuery(actorName), 180)
    return () => window.clearTimeout(t)
  }, [actorName])

  const filteredActors = useMemo(
    () => actorOptions.filter((u) => matchesActorQuery(u, actorQuery)).slice(0, 40),
    [actorOptions, actorQuery]
  )

  useEffect(() => {
    if (!open) return
    setReason('')
    setUsersError(false)
    setActorOpen(false)
    setAckedAtLocal(toDateTimeLocalValue(new Date().toISOString()))
    const cachedLogin = loginId
      ? cachedUsers?.find((u) => u.usrId === loginId)
      : undefined
    const immediate = loginId
      ? cachedLogin?.label ?? formatActorLabel(loginName, loginId)
      : cachedUsers?.[0]?.label || ''
    setActorName(immediate)
    setActorQuery(immediate)

    if (cachedUsers) {
      setUsers(cachedUsers)
      setUsersReady(true)
      return
    }

    let cancelled = false
    setUsersReady(users.length > 0)
    void fetchSystemUsers()
      .then((list) => {
        if (cancelled) return
        setUsers(list)
        setUsersReady(true)
      })
      .catch(() => {
        if (cancelled) return
        setUsersError(true)
        setUsersReady(true)
      })
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- 열릴 때만 초기화
  }, [open, loginId, loginName])

  useEffect(() => {
    if (!open || !usersReady) return
    setActorName((prev) => {
      if (prev && actorOptions.some((u) => u.label === prev)) return prev
      return defaultActorName
    })
  }, [open, usersReady, defaultActorName, actorOptions])

  useEffect(() => {
    if (!actorOpen) return
    const onDoc = (e: MouseEvent) => {
      if (!actorRootRef.current?.contains(e.target as Node)) setActorOpen(false)
    }
    document.addEventListener('mousedown', onDoc)
    return () => document.removeEventListener('mousedown', onDoc)
  }, [actorOpen])

  if (!open) return null

  const selectedUser =
    actorOptions.find((u) => u.label === actorName) ??
    actorOptions.find((u) => u.usrId.toLowerCase() === actorName.trim().toLowerCase()) ??
    actorOptions.find((u) => u.name === actorName.trim())
  const resolvedActorName = selectedUser?.label ?? actorName.trim()

  return (
    <div
      className="fixed inset-0 z-[80] flex items-center justify-center bg-black/40 p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="odor-ack-title"
        className="w-full max-w-md rounded-lg border border-border bg-card p-4 shadow-lg"
        onClick={(e) => e.stopPropagation()}
      >
        <h3 id="odor-ack-title" className="text-sm font-semibold text-foreground">
          {title}
        </h3>
        <p className="mt-1 text-[12px] text-muted-foreground">{description}</p>

        <div className="mt-3 flex flex-col gap-1">
          <span className="text-[12px] font-medium text-foreground">
            확인시각
            <span className="standard-detail-attr-required ml-1 align-super text-[10px] leading-none" aria-hidden>
              *
            </span>
          </span>
          <OdorComplaintDateTimeField
            title="확인시각"
            value={ackedAtLocal}
            onChange={setAckedAtLocal}
          />
        </div>

        <div className="mt-3 flex flex-col gap-1">
          <span className="text-[12px] font-medium text-foreground">
            확인자
            <span className="standard-detail-attr-required ml-1 align-super text-[10px] leading-none" aria-hidden>
              *
            </span>
          </span>
          <div ref={actorRootRef} className="relative min-w-0">
            <input
              type="text"
              className={cn(field12, 'h-8')}
              value={actorName}
              title={selectedUser?.label || actorName || '이름 또는 ID 검색'}
              placeholder="이름 또는 ID 검색"
              autoComplete="off"
              onFocus={() => setActorOpen(true)}
              onChange={(e) => {
                setActorName(e.target.value)
                setActorOpen(true)
              }}
            />
            {actorOpen && filteredActors.length > 0 ? (
              <ul
                className="absolute left-0 right-0 top-[calc(100%+2px)] z-50 max-h-44 overflow-auto rounded-md border border-border bg-popover text-popover-foreground shadow-md"
                role="listbox"
              >
                {filteredActors.map((u) => (
                  <li key={u.usrId}>
                    <button
                      type="button"
                      role="option"
                      aria-selected={u.label === actorName}
                      className="flex w-full flex-col items-start px-2.5 py-1.5 text-left hover:bg-muted"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => {
                        setActorName(u.label)
                        setActorOpen(false)
                      }}
                    >
                      <span className="text-[12px] text-foreground">{u.name}</span>
                      <span className="text-[11px] text-muted-foreground">{u.usrId}</span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
        </div>
        {usersError ? (
          <p className="mt-1 text-[12px] text-amber-600 dark:text-amber-400">
            사용자 목록을 불러오지 못했습니다. 로그인 사용자만 표시될 수 있습니다.
          </p>
        ) : null}

        <label className="mt-3 block text-[12px] font-medium text-foreground">
          확인 내용
          <textarea
            className={`${field12} mt-1 h-20 resize-none py-1.5`}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="확인 내용을 입력하세요 (선택)"
            title="확인 내용"
          />
        </label>
        <div className="mt-3 flex justify-end gap-2">
          <button type="button" className={btnGhost12} title="취소" onClick={onClose}>
            취소
          </button>
          <button
            type="button"
            className={btnPrimary12}
            title="확인"
            disabled={!resolvedActorName || !ackedAtLocal.trim()}
            onClick={() => {
              onConfirm({
                reason: reason.trim(),
                actor: resolvedActorName,
                ackedAt: fromDateTimeLocalValue(ackedAtLocal),
              })
            }}
          >
            확인
          </button>
        </div>
      </div>
    </div>
  )
}
