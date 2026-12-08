'use client'

import { useMemo, useRef, useState, type ReactNode } from 'react'
import { X } from 'lucide-react'
import { cn } from '@/lib/utils'
import {
  SAMPLE_FACILITIES,
  latest,
  normalizeDocName,
  type DocFile,
  type DocFolder,
  type Perm,
  type PermRow,
} from './sharedDocsData'

export const btnPrimary =
  'inline-flex h-7 items-center gap-1 rounded border border-primary bg-primary px-2.5 text-[11px] font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50'
export const btnGhost =
  'inline-flex h-7 items-center gap-1 rounded border border-border bg-background px-2.5 text-[11px] font-medium text-foreground hover:bg-muted/60 disabled:opacity-50'
export const fieldClass =
  'h-7 w-full min-w-0 rounded border border-border bg-background px-2 text-[11px] outline-none focus:border-primary focus:ring-1 focus:ring-primary/25'

export function Modal({
  title,
  onClose,
  children,
  footer,
  width = 520,
}: {
  title: string
  onClose: () => void
  children: ReactNode
  footer?: ReactNode
  width?: number
}) {
  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/30" onMouseDown={onClose}>
      <div
        className="flex max-h-[85vh] flex-col rounded-md border border-border bg-background shadow-xl"
        style={{ width }}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="flex shrink-0 items-center border-b border-border px-3 py-2">
          <span className="text-[12px] font-semibold">{title}</span>
          <button
            type="button"
            onClick={onClose}
            className="ml-auto rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
            aria-label="닫기"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-auto p-3 text-[12px]">{children}</div>
        {footer && <div className="flex shrink-0 justify-end gap-1.5 border-t border-border px-3 py-2">{footer}</div>}
      </div>
    </div>
  )
}

/* ───────── S2 파일 올리기 ───────── */

export type UploadItem = { name: string; size: string; asVersionOf: string | null }
export type UploadResult = { items: UploadItem[]; memo: string; location: string }

export function UploadModal({
  folder,
  folderFiles,
  presetTarget,
  onClose,
  onSubmit,
}: {
  folder: DocFolder
  folderFiles: DocFile[]
  presetTarget?: DocFile
  onClose: () => void
  onSubmit: (r: UploadResult) => void
}) {
  const inputRef = useRef<HTMLInputElement>(null)
  const [items, setItems] = useState<UploadItem[]>(
    presetTarget ? [{ name: presetTarget.name, size: '-', asVersionOf: presetTarget.id }] : []
  )
  const [memo, setMemo] = useState('')
  const [location, setLocation] = useState('')

  const matchOf = (name: string) => {
    const key = normalizeDocName(name)
    return folderFiles.find((f) => !f.approvalNo && !f.photoCount && normalizeDocName(f.name) === key) ?? null
  }

  const addNames = (list: { name: string; size: string }[]) => {
    setItems((prev) => [
      ...prev,
      ...list.map((x) => ({ ...x, asVersionOf: matchOf(x.name)?.id ?? null })),
    ])
  }

  const hasVersion = items.some((i) => i.asVersionOf)
  const canSubmit = items.length > 0 && (!hasVersion || memo.trim().length > 0)

  return (
    <Modal
      title="파일 올리기"
      onClose={onClose}
      width={600}
      footer={
        <>
          <button type="button" className={btnGhost} onClick={onClose}>
            취소
          </button>
          <button
            type="button"
            className={btnPrimary}
            disabled={!canSubmit}
            onClick={() => onSubmit({ items, memo: memo.trim(), location: location.trim() })}
          >
            올리기
          </button>
        </>
      }
    >
      <div className="mb-2 text-muted-foreground">
        올릴 곳: <b className="text-foreground">{folder.name}</b>
      </div>
      <div
        className="mb-3 flex h-24 flex-col items-center justify-center gap-1.5 rounded border-2 border-dashed border-border bg-muted/30 text-muted-foreground"
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault()
          addNames(Array.from(e.dataTransfer.files).map((f) => ({ name: f.name, size: sizeText(f.size) })))
        }}
      >
        <span>여기에 파일을 끌어 놓거나</span>
        <div className="flex gap-1.5">
          <button type="button" className={btnGhost} onClick={() => inputRef.current?.click()}>
            파일 선택
          </button>
          <button
            type="button"
            className={btnGhost}
            title="시연용: 이름이 비슷한 파일을 넣어 새 판 판별을 봅니다"
            onClick={() =>
              addNames([
                { name: folderFiles[0] ? suffixName(folderFiles[0].name, '(수정)') : '예시자료(수정).hwp', size: '1.1MB' },
                { name: '공정회의록_1203.hwp', size: '88KB' },
              ])
            }
          >
            예시 파일 넣기
          </button>
        </div>
        <input
          ref={inputRef}
          type="file"
          multiple
          className="hidden"
          onChange={(e) => {
            addNames(Array.from(e.target.files ?? []).map((f) => ({ name: f.name, size: sizeText(f.size) })))
            e.target.value = ''
          }}
        />
      </div>

      {items.length > 0 && (
        <table className="mb-3 w-full border-collapse text-[11px]">
          <thead>
            <tr className="border-b border-border text-left text-muted-foreground">
              <th className="py-1 font-medium">파일</th>
              <th className="py-1 font-medium">처리</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {items.map((it, idx) => {
              const match = matchOf(it.name) ?? (it.asVersionOf ? folderFiles.find((f) => f.id === it.asVersionOf) ?? null : null)
              return (
                <tr key={idx} className="border-b border-border/60 align-top">
                  <td className="py-1.5 pr-2">
                    {it.name}
                    <div className="text-muted-foreground">{it.size}</div>
                  </td>
                  <td className="py-1.5">
                    {match ? (
                      <div className="space-y-0.5">
                        <div className="font-medium text-amber-700 dark:text-amber-400">⚠ 같은 자료로 보입니다</div>
                        <label className="flex items-center gap-1">
                          <input
                            type="radio"
                            checked={it.asVersionOf === match.id}
                            onChange={() => setItems((p) => p.map((x, i) => (i === idx ? { ...x, asVersionOf: match.id } : x)))}
                          />
                          {match.name}의 새 판 v{latest(match).no + 1}
                        </label>
                        <label className="flex items-center gap-1">
                          <input
                            type="radio"
                            checked={it.asVersionOf !== match.id}
                            onChange={() => setItems((p) => p.map((x, i) => (i === idx ? { ...x, asVersionOf: null } : x)))}
                          />
                          별도 새 파일
                        </label>
                      </div>
                    ) : (
                      <span className="text-muted-foreground">새 파일</span>
                    )}
                  </td>
                  <td className="py-1.5 text-right">
                    <button
                      type="button"
                      className="text-muted-foreground hover:text-foreground"
                      onClick={() => setItems((p) => p.filter((_, i) => i !== idx))}
                      aria-label="빼기"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      )}

      <label className="mb-1 block font-medium">
        바뀐 내용 {hasVersion ? <span className="text-destructive">(새 판이면 필수)</span> : <span className="text-muted-foreground">(선택)</span>}
      </label>
      <input
        className={cn(fieldClass, 'mb-2')}
        value={memo}
        onChange={(e) => setMemo(e.target.value)}
        placeholder="예: 3공구 맨홀 위치 수정"
      />
      <label className="mb-1 block font-medium">
        위치 연결 <span className="text-muted-foreground">(선택)</span>
      </label>
      <input
        className={fieldClass}
        value={location}
        onChange={(e) => setLocation(e.target.value)}
        placeholder="예: 하수관로 SP-2026-0312 (올린 뒤 [위치 연결]에서 지도로 고를 수 있습니다)"
      />
    </Modal>
  )
}

function sizeText(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)}MB`
  return `${Math.max(1, Math.round(bytes / 1024))}KB`
}

function suffixName(name: string, suffix: string): string {
  const dot = name.lastIndexOf('.')
  return dot > 0 ? `${name.slice(0, dot)}${suffix}${name.slice(dot)}` : name + suffix
}

/* ───────── S3 판 이력 ───────── */

export function HistoryModal({
  file,
  onClose,
  onRestore,
}: {
  file: DocFile
  onClose: () => void
  onRestore: (no: number) => void
}) {
  const last = latest(file).no
  return (
    <Modal title={`${file.name} · 판 이력`} onClose={onClose} width={620}>
      <table className="w-full border-collapse text-[11px]">
        <thead>
          <tr className="border-b border-border text-left text-muted-foreground">
            <th className="py-1 font-medium">판</th>
            <th className="py-1 font-medium">올린 날</th>
            <th className="py-1 font-medium">올린 사람</th>
            <th className="py-1 font-medium">바뀐 내용</th>
            <th className="py-1 font-medium">크기</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {[...file.versions].reverse().map((ver) => (
            <tr key={ver.no} className="border-b border-border/60">
              <td className="py-1.5 font-medium">
                v{ver.no}
                {ver.no === last && <span className="ml-1 rounded bg-primary/10 px-1 text-[10px] text-primary">최신</span>}
              </td>
              <td className="py-1.5">{ver.date}</td>
              <td className="py-1.5">{ver.by}</td>
              <td className="py-1.5">{ver.memo}</td>
              <td className="py-1.5 text-muted-foreground">{ver.size}</td>
              <td className="py-1.5 text-right whitespace-nowrap">
                <button type="button" className="mr-2 text-primary hover:underline" onClick={() => onRestore(-ver.no)}>
                  받기
                </button>
                {ver.no !== last && (
                  <button type="button" className="text-primary hover:underline" onClick={() => onRestore(ver.no)}>
                    최신으로
                  </button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mt-2 text-[11px] text-muted-foreground">
        &quot;최신으로&quot;는 지난 판을 지우지 않고 복사해 v{last + 1}로 올립니다. 이력은 끊기지 않습니다.
      </p>
    </Modal>
  )
}

/* ───────── S5 위치 연결 ───────── */

export function LocationModal({
  file,
  onClose,
  onSubmit,
}: {
  file: DocFile
  onClose: () => void
  onSubmit: (label: string, count: number) => void
}) {
  const [mode, setMode] = useState<'fac' | 'area' | 'addr'>('fac')
  const [picked, setPicked] = useState<string[]>([])
  const [addr, setAddr] = useState('')
  const label = useMemo(() => {
    if (mode === 'addr') return addr.trim()
    if (mode === 'area') return '그린 범위 1곳'
    if (picked.length === 0) return ''
    const kinds = new Map<string, number>()
    for (const id of picked) {
      const k = SAMPLE_FACILITIES.find((f) => f.id === id)?.kind ?? '시설'
      kinds.set(k, (kinds.get(k) ?? 0) + 1)
    }
    return Array.from(kinds.entries())
      .map(([k, n]) => `${k} ${n}건`)
      .join(', ')
  }, [mode, picked, addr])

  return (
    <Modal
      title={`위치 연결 · ${file.name}`}
      onClose={onClose}
      width={560}
      footer={
        <>
          <button type="button" className={btnGhost} onClick={onClose}>
            취소
          </button>
          <button
            type="button"
            className={btnPrimary}
            disabled={!label}
            onClick={() => onSubmit(label, mode === 'fac' ? picked.length : 1)}
          >
            연결
          </button>
        </>
      }
    >
      <div className="mb-2 flex gap-3">
        {(
          [
            ['fac', '시설 고르기'],
            ['area', '범위 그리기'],
            ['addr', '주소·지번'],
          ] as const
        ).map(([k, t]) => (
          <label key={k} className="flex items-center gap-1">
            <input type="radio" checked={mode === k} onChange={() => setMode(k)} />
            {t}
          </label>
        ))}
      </div>
      {mode === 'fac' && (
        <>
          <p className="mb-1.5 text-[11px] text-muted-foreground">
            시안에서는 예시 시설 목록으로 고릅니다. 실제 기능에서는 지도에서 시설을 눌러 고릅니다.
          </p>
          <div className="rounded border border-border">
            {SAMPLE_FACILITIES.map((f) => (
              <label key={f.id} className="flex items-center gap-2 border-b border-border/60 px-2 py-1.5 last:border-0">
                <input
                  type="checkbox"
                  checked={picked.includes(f.id)}
                  onChange={(e) =>
                    setPicked((p) => (e.target.checked ? [...p, f.id] : p.filter((x) => x !== f.id)))
                  }
                />
                <span className="w-16 text-muted-foreground">{f.kind}</span>
                <span className="font-medium">{f.id}</span>
                <span className="text-muted-foreground">{f.desc}</span>
              </label>
            ))}
          </div>
        </>
      )}
      {mode === 'area' && (
        <div className="flex h-32 items-center justify-center rounded border border-dashed border-border text-muted-foreground">
          실제 기능에서는 지도에 범위를 그립니다. (시안: 범위 1곳으로 연결)
        </div>
      )}
      {mode === 'addr' && (
        <input
          className={fieldClass}
          value={addr}
          onChange={(e) => setAddr(e.target.value)}
          placeholder="예: 울진읍 읍내리 123-4"
        />
      )}
      <div className="mt-2 text-[11px]">
        선택됨: <b>{label || '없음'}</b>
      </div>
    </Modal>
  )
}

/* ───────── S7 권한 ───────── */

const PERM_LABEL: Record<Perm, string> = { edit: '편집', view: '보기', none: '없음' }

export function PermModal({
  folder,
  rows,
  onClose,
  onSubmit,
}: {
  folder: DocFolder
  rows: PermRow[]
  onClose: () => void
  onSubmit: (rows: PermRow[]) => void
}) {
  const [draft, setDraft] = useState<PermRow[]>(rows)
  const [newTarget, setNewTarget] = useState('')
  return (
    <Modal
      title={`권한 · ${folder.name}`}
      onClose={onClose}
      width={520}
      footer={
        <>
          <button type="button" className={btnGhost} onClick={onClose}>
            취소
          </button>
          <button type="button" className={btnPrimary} onClick={() => onSubmit(draft)}>
            저장
          </button>
        </>
      }
    >
      <table className="mb-2 w-full border-collapse text-[11px]">
        <thead>
          <tr className="border-b border-border text-left text-muted-foreground">
            <th className="py-1 font-medium">대상</th>
            <th className="py-1 font-medium">권한</th>
          </tr>
        </thead>
        <tbody>
          {draft.map((r, idx) => (
            <tr key={r.target} className="border-b border-border/60">
              <td className="py-1.5">{r.target}</td>
              <td className="py-1.5">
                <div className="flex gap-3">
                  {(['edit', 'view', 'none'] as Perm[]).map((p) => (
                    <label key={p} className="flex items-center gap-1">
                      <input
                        type="radio"
                        checked={r.perm === p}
                        onChange={() => setDraft((d) => d.map((x, i) => (i === idx ? { ...x, perm: p } : x)))}
                      />
                      {PERM_LABEL[p]}
                    </label>
                  ))}
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="flex gap-1.5">
        <input
          className={fieldClass}
          value={newTarget}
          onChange={(e) => setNewTarget(e.target.value)}
          placeholder="부서 또는 사람 이름"
        />
        <button
          type="button"
          className={btnGhost}
          disabled={!newTarget.trim() || draft.some((d) => d.target === newTarget.trim())}
          onClick={() => {
            setDraft((d) => [...d, { target: newTarget.trim(), perm: 'view' }])
            setNewTarget('')
          }}
        >
          + 추가
        </button>
      </div>
      <p className="mt-2 text-[11px] text-muted-foreground">
        담당자: <b className="text-foreground">{folder.owner ?? '-'}</b> (인수인계를 확정하면 자동으로 바뀝니다). 기본값은 업무를 만든
        부서 전원 편집, 나머지는 없음입니다.
      </p>
    </Modal>
  )
}
