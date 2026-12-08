'use client'

import { useMemo, useState } from 'react'
import { Search } from 'lucide-react'
import { cn } from '@/lib/utils'
import { filterByKeyword, getCivilManualRows } from './civilModuleMock'

export function CivilManualPanel() {
  const [keyword, setKeyword] = useState('')
  const [task, setTask] = useState('전체')
  const [workType, setWorkType] = useState('전체')
  const [scale, setScale] = useState('전체')

  const all = getCivilManualRows()
  const tasks = ['전체', ...Array.from(new Set(all.map((r) => r.task)))]
  const workTypes = ['전체', ...Array.from(new Set(all.map((r) => r.workType)))]
  const scales = ['전체', ...Array.from(new Set(all.map((r) => r.scale)))]

  const rows = useMemo(() => {
    let list = all
    if (task !== '전체') list = list.filter((r) => r.task === task)
    if (workType !== '전체') list = list.filter((r) => r.workType === workType)
    if (scale !== '전체') list = list.filter((r) => r.scale === scale)
    return filterByKeyword(list, keyword, ['task', 'workType', 'procedure', 'scale', 'title', 'summary'])
  }, [all, keyword, task, workType, scale])

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="shrink-0 space-y-1.5 border-b border-slate-100 px-3 py-2">
        <p className="truncate text-[11px] text-slate-500">업무·공종·절차·사업규모별 편람</p>
        <div className="space-y-1">
          <FilterRow label="업무" options={tasks} value={task} onChange={setTask} />
          <FilterRow label="공종" options={workTypes} value={workType} onChange={setWorkType} />
          <FilterRow label="규모" options={scales} value={scale} onChange={setScale} />
        </div>
        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="search"
            value={keyword}
            onChange={(e) => setKeyword(e.target.value)}
            placeholder="검색 (제목, 절차…)"
            className="w-full rounded-md border border-slate-200 bg-white py-1.5 pl-8 pr-3 text-sm outline-none focus:border-slate-300 focus:ring-2 focus:ring-slate-200"
          />
        </div>
      </div>
      <ul className="min-h-0 flex-1 overflow-auto scrollbar-thin">
        {rows.length === 0 ? (
          <li className="px-3 py-8 text-center text-xs text-slate-500">검색 결과가 없습니다.</li>
        ) : (
          rows.map((r) => (
            <li key={r.id} className="border-b border-slate-100 px-3 py-2">
              <div className="flex flex-wrap gap-1">
                <Tag>{r.task}</Tag>
                <Tag>{r.workType}</Tag>
                <Tag>{r.procedure}</Tag>
                <Tag>{r.scale}</Tag>
              </div>
              <p className="mt-1 text-xs font-medium text-slate-800">{r.title}</p>
              <p className="mt-0.5 text-[11px] leading-snug text-slate-500">{r.summary}</p>
            </li>
          ))
        )}
      </ul>
    </div>
  )
}

function Tag({ children }: { children: string }) {
  return (
    <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-600">{children}</span>
  )
}

function FilterRow({
  label,
  options,
  value,
  onChange,
}: {
  label: string
  options: string[]
  value: string
  onChange: (v: string) => void
}) {
  return (
    <div className="flex items-start gap-2">
      <span className="w-8 shrink-0 pt-0.5 text-[10px] font-semibold text-slate-400">{label}</span>
      <div className="flex flex-wrap gap-1">
        {options.map((o) => (
          <button
            key={o}
            type="button"
            onClick={() => onChange(o)}
            className={cn(
              'rounded px-1.5 py-0.5 text-[10px] font-medium',
              value === o ? 'bg-slate-800 text-white' : 'bg-slate-50 text-slate-600 hover:bg-slate-100'
            )}
          >
            {o}
          </button>
        ))}
      </div>
    </div>
  )
}
