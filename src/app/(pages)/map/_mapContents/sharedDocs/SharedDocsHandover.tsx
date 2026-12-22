'use client'

import { useMemo, useState, type Dispatch, type SetStateAction } from 'react'
import { cn } from '@/lib/utils'
import { ME, STAFF, latest, type DocFile, type DocFolder } from './sharedDocsData'
import { btnGhost, btnPrimary, fieldClass } from './SharedDocsModals'

type Status = '작성 중' | '확인 요청' | '인계 완료'

/** S6 인수인계 — 업무 자료함째 담당자를 넘긴다. 파일은 옮기지 않는다. */
export function SharedDocsHandover({
  folders,
  setFolders,
  files,
  notify,
}: {
  folders: DocFolder[]
  setFolders: Dispatch<SetStateAction<DocFolder[]>>
  files: DocFile[]
  notify: (msg: string) => void
}) {
  const [from, setFrom] = useState(ME.name)
  const [to, setTo] = useState('박후임')
  const [date, setDate] = useState('2026-12-31')
  const [status, setStatus] = useState<Status>('작성 중')
  const [memo, setMemo] = useState(
    '- 3공구 시공사 현장대리인 연락처는 공사 폴더 착공계에 있음\n- 감리단 정기회의 매주 화요일 10시\n- 읍내리 누수 민원은 12월 중 재방문 약속'
  )

  const works = folders.filter((f) => f.owner === from)
  const [picked, setPicked] = useState<Set<string>>(() => new Set(works.map((w) => w.id)))
  const [pending, setPending] = useState<Record<string, string>>(() =>
    Object.fromEntries(folders.filter((f) => f.owner).map((f) => [f.id, f.pending ?? '']))
  )

  const descendants = (id: string): string[] => {
    const kids = folders.filter((f) => f.parentId === id).map((f) => f.id)
    return [id, ...kids.flatMap(descendants)]
  }
  const countOf = (id: string) => {
    const ids = new Set(descendants(id))
    return files.filter((f) => ids.has(f.folderId) && !f.deleted).length
  }

  const recent = useMemo(() => {
    const ids = new Set(works.filter((w) => picked.has(w.id)).flatMap((w) => descendants(w.id)))
    return files
      .filter((f) => ids.has(f.folderId) && !f.deleted && !f.approvalNo)
      .map((f) => ({ f, v: latest(f) }))
      .sort((a, b) => b.v.date.localeCompare(a.v.date))
      .slice(0, 8)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [files, works, picked])

  const changeFrom = (name: string) => {
    setFrom(name)
    setPicked(new Set(folders.filter((f) => f.owner === name).map((f) => f.id)))
    if (to === name) setTo(STAFF.find((s) => s !== name) ?? to)
  }

  const locked = status !== '작성 중'

  const confirm = () => {
    setFolders((fs) =>
      fs.map((f) => (picked.has(f.id) ? { ...f, owner: to, pending: pending[f.id] ?? f.pending } : f))
    )
    setStatus('인계 완료')
    notify(`${to}님이 확인했습니다 · 업무 ${picked.size}건의 담당자가 ${to}(으)로 바뀌었습니다 (시안)`)
  }

  return (
    <div className="min-h-0 flex-1 overflow-auto p-4 text-[12px]">
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <span className="text-[13px] font-semibold">인수인계</span>
        <select className={cn(fieldClass, 'w-28')} value={from} disabled={locked} onChange={(e) => changeFrom(e.target.value)}>
          {STAFF.map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>
        <span>→</span>
        <select className={cn(fieldClass, 'w-28')} value={to} disabled={locked} onChange={(e) => setTo(e.target.value)}>
          {STAFF.filter((s) => s !== from).map((s) => (
            <option key={s}>{s}</option>
          ))}
        </select>
        <span className="ml-3 text-muted-foreground">넘길 날</span>
        <input type="date" className={cn(fieldClass, 'w-36')} value={date} disabled={locked} onChange={(e) => setDate(e.target.value)} />
        <span
          className={cn(
            'ml-auto rounded px-2 py-0.5 text-[11px]',
            status === '인계 완료'
              ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
              : status === '확인 요청'
                ? 'bg-amber-100 text-amber-900 dark:bg-amber-950/60 dark:text-amber-300'
                : 'bg-muted text-muted-foreground'
          )}
        >
          {status}
        </span>
      </div>

      <h4 className="mb-1 font-semibold">넘길 업무</h4>
      <table className="mb-4 w-full border-collapse">
        <thead className="bg-muted/60 text-[11px] text-muted-foreground">
          <tr className="text-left">
            <th className="w-8 px-2 py-1.5" />
            <th className="py-1.5 font-medium">업무 자료함</th>
            <th className="w-16 py-1.5 font-medium">자료</th>
            <th className="w-20 py-1.5 font-medium">진행 상태</th>
            <th className="py-1.5 font-medium">미결 메모</th>
          </tr>
        </thead>
        <tbody>
          {works.length === 0 && (
            <tr>
              <td colSpan={5} className="py-6 text-center text-muted-foreground">
                {from}님이 담당한 업무 자료함이 없습니다
              </td>
            </tr>
          )}
          {works.map((w) => (
            <tr key={w.id} className="border-b border-border/60">
              <td className="px-2 py-1.5">
                <input
                  type="checkbox"
                  disabled={locked}
                  checked={picked.has(w.id)}
                  onChange={(e) =>
                    setPicked((s) => {
                      const n = new Set(s)
                      if (e.target.checked) n.add(w.id)
                      else n.delete(w.id)
                      return n
                    })
                  }
                />
              </td>
              <td className="py-1.5 font-medium">📁 {w.name}</td>
              <td className="py-1.5">{countOf(w.id)}건</td>
              <td className="py-1.5">{w.status ?? '-'}</td>
              <td className="py-1.5 pr-2">
                <input
                  className={fieldClass}
                  disabled={locked}
                  value={pending[w.id] ?? ''}
                  onChange={(e) => setPending((p) => ({ ...p, [w.id]: e.target.value }))}
                />
              </td>
            </tr>
          ))}
          <tr className="text-muted-foreground">
            <td className="px-2 py-1.5">
              <input type="checkbox" disabled checked={false} readOnly />
            </td>
            <td className="py-1.5">📁 부서 공용 자료</td>
            <td className="py-1.5">-</td>
            <td className="py-1.5">공용</td>
            <td className="py-1.5">부서 전원이 쓰는 자료라 넘기지 않습니다</td>
          </tr>
        </tbody>
      </table>

      <h4 className="mb-1 font-semibold">최근 주요 변경 (자동)</h4>
      <div className="mb-4 rounded border border-border">
        {recent.length === 0 ? (
          <div className="p-3 text-muted-foreground">넘길 업무를 고르면 최근 바뀐 자료가 나옵니다</div>
        ) : (
          recent.map(({ f, v }) => (
            <div key={f.id} className="flex gap-3 border-b border-border/60 px-2 py-1 last:border-0">
              <span className="w-28 text-muted-foreground">{v.date.slice(0, 10)}</span>
              <span className="w-56 truncate font-medium">{f.name}</span>
              <span className="w-10">v{v.no}</span>
              <span className="w-16 text-muted-foreground">{v.by}</span>
              <span className="truncate">{v.memo}</span>
            </div>
          ))
        )}
      </div>

      <h4 className="mb-1 font-semibold">인계 메모</h4>
      <textarea
        className={cn(fieldClass, 'mb-4 h-24 py-1.5')}
        disabled={locked}
        value={memo}
        onChange={(e) => setMemo(e.target.value)}
        placeholder="연락처, 업체 담당자, 주의할 점"
      />

      <div className="flex items-center gap-1.5 border-t border-border pt-3">
        <button type="button" className={btnGhost} onClick={() => notify('시안: 인수인계서(hwp)를 만들어 내려받습니다. 결재는 온나라에서 합니다')}>
          인수인계서 출력 (hwp)
        </button>
        <span className="text-[11px] text-muted-foreground">
          {from}님은 인계 뒤 90일 동안 넘긴 자료를 볼 수만 있습니다.
        </span>
        <div className="ml-auto flex gap-1.5">
          {status === '작성 중' && (
            <>
              <button type="button" className={btnGhost} onClick={() => notify('저장했습니다 (시안)')}>
                저장
              </button>
              <button
                type="button"
                className={btnPrimary}
                disabled={picked.size === 0}
                onClick={() => {
                  setStatus('확인 요청')
                  notify(`${to}님에게 확인을 요청했습니다`)
                }}
              >
                인계 확정 → {to}님 확인 요청
              </button>
            </>
          )}
          {status === '확인 요청' && (
            <>
              <button type="button" className={btnGhost} onClick={() => setStatus('작성 중')}>
                요청 취소
              </button>
              <button type="button" className={btnPrimary} onClick={confirm} title="시안: 후임 화면에서 누르는 버튼을 여기서 대신 누릅니다">
                ({to}) 인수 확인
              </button>
            </>
          )}
          {status === '인계 완료' && (
            <button
              type="button"
              className={btnGhost}
              onClick={() => {
                changeFrom(to)
                setStatus('작성 중')
              }}
            >
              새 인수인계
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
