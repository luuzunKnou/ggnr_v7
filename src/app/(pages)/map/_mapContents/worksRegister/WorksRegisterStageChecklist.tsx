'use client'

import { useMemo, useState } from 'react'
import { ChevronDown, ListChecks, Lock, Repeat } from 'lucide-react'
import { cn } from '@/lib/utils'
import {
  CHECKLIST_LOCK_LABEL,
  CHECKLIST_STAGE_LABEL,
  summarizeStageChecklist,
  type ChecklistEntry,
} from './worksRegisterChecklist'
import type { WorksRegisterRecord, WorksRegisterStageId } from './worksRegisterMock'

type Props = {
  record: WorksRegisterRecord
  stage: WorksRegisterStageId
  onToggle: (itemId: string) => void
}

function DueBadge({ entry }: { entry: ChecklistEntry }) {
  if (!entry.dueLabel) return null
  return (
    <span
      className={cn(
        'shrink-0 rounded px-1.5 py-0.5 text-[10px] font-semibold tabular-nums',
        entry.done && 'bg-emerald-50 text-emerald-700',
        !entry.done && entry.level === 'overdue' && 'bg-rose-100 text-rose-700',
        !entry.done && entry.level === 'soon' && 'bg-amber-100 text-amber-800',
        !entry.done && entry.level === 'normal' && 'bg-slate-100 text-slate-600'
      )}
      title={entry.dueDate ? `기한 ${entry.dueDate}` : undefined}
    >
      {entry.dueLabel}
    </span>
  )
}

function EntryRow({ entry, onToggle }: { entry: ChecklistEntry; onToggle: (id: string) => void }) {
  const { item, done } = entry
  const sub = [item.criteria, item.basis].join(' · ')

  return (
    <li
      className={cn(
        'flex items-start gap-2 border-t border-slate-100 px-2.5 py-1.5',
        !done && entry.level === 'overdue' && 'bg-rose-50/60'
      )}
    >
      {item.recurring ? (
        <Repeat className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" aria-label="매월 반복" />
      ) : (
        <input
          type="checkbox"
          checked={done}
          onChange={() => onToggle(item.id)}
          className="mt-0.5 h-3.5 w-3.5 shrink-0 cursor-pointer accent-slate-800"
          aria-label={`${item.task} 완료`}
        />
      )}
      <div className="min-w-0 flex-1">
        <div className="flex items-start justify-between gap-2">
          <p
            className={cn(
              'text-xs font-medium leading-snug',
              done ? 'text-slate-400 line-through' : 'text-slate-800'
            )}
          >
            {item.lock && !done ? (
              <Lock className="mr-1 inline h-3 w-3 -translate-y-px text-amber-600" aria-label="필수" />
            ) : null}
            {item.task}
          </p>
          <DueBadge entry={entry} />
        </div>
        <p className="mt-0.5 text-[11px] leading-snug text-slate-500">{sub}</p>
        {entry.note || entry.dueMissing ? (
          <p className={cn('mt-0.5 text-[11px]', entry.note ? 'font-medium text-sky-700' : 'text-slate-400')}>
            {entry.note ?? entry.dueMissing}
          </p>
        ) : null}
      </div>
    </li>
  )
}

export function WorksRegisterStageChecklist({ record, stage, onToggle }: Props) {
  const [open, setOpen] = useState(true)
  const summary = useMemo(() => summarizeStageChecklist(record, stage), [record, stage])

  if (summary.entries.length === 0 && summary.hiddenCount === 0) return null

  const lockTarget = summary.pendingLocks[0]?.item.lock
  const showLock = Boolean(lockTarget && !String(record.contract[lockTarget!] ?? '').trim())
  const overdue = summary.entries.filter((e) => !e.done && e.level === 'overdue').length
  const soon = summary.entries.filter((e) => !e.done && e.level === 'soon').length

  return (
    <section className="overflow-hidden rounded border border-slate-200 bg-white">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="flex w-full items-center gap-2 bg-slate-50/80 px-2.5 py-1.5 text-left hover:bg-slate-100"
      >
        <ListChecks className="h-3.5 w-3.5 shrink-0 text-slate-600" aria-hidden />
        <span className="min-w-0 flex-1 text-[11px] font-semibold tracking-wide text-slate-700">
          {CHECKLIST_STAGE_LABEL[stage]} 법정 업무
        </span>
        {overdue > 0 ? (
          <span className="rounded bg-rose-100 px-1.5 py-0.5 text-[10px] font-semibold text-rose-700">
            경과 {overdue}
          </span>
        ) : null}
        {soon > 0 ? (
          <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800">
            임박 {soon}
          </span>
        ) : null}
        {summary.checkableCount > 0 ? (
          <span className="text-[10px] font-medium tabular-nums text-slate-500">
            완료 {summary.doneCount} / {summary.checkableCount}
          </span>
        ) : null}
        <ChevronDown
          className={cn('h-3.5 w-3.5 shrink-0 text-slate-400 transition-transform', open && 'rotate-180')}
        />
      </button>

      {open ? (
        <>
          {showLock && lockTarget ? (
            <div className="flex items-center gap-1.5 border-t border-amber-200 bg-amber-50 px-2.5 py-1 text-[11px] font-medium text-amber-900">
              <Lock className="h-3 w-3 shrink-0" aria-hidden />
              {CHECKLIST_LOCK_LABEL[lockTarget]} 입력 잠금 · 필수 업무 {summary.pendingLocks.length}건 남음
            </div>
          ) : null}
          <ul>
            {summary.entries.map((e) => (
              <EntryRow key={e.item.id} entry={e} onToggle={onToggle} />
            ))}
          </ul>
          {summary.hiddenCount > 0 ? (
            <p className="border-t border-slate-100 px-2.5 py-1 text-[10px] text-slate-400">
              해당 없음 {summary.hiddenCount}건 숨김 · 사업설계 탭 적용판정 기준
            </p>
          ) : null}
        </>
      ) : null}
    </section>
  )
}
