'use client'

import { useMemo, useState } from 'react'
import { ChevronRight } from 'lucide-react'
import { cn } from '@/lib/utils'
import {
  collectProjectAlerts,
  resolveProjectCost,
  sortProjectAlerts,
} from '../worksRegister/worksRegisterChecklist'
import {
  formatWonList,
  recordToListRow,
  resolveWorksRegisterListStatus,
  resolveWorksRegisterStageStatus,
  WORKS_REGISTER_STAGE_LABEL,
  WORKS_REGISTER_STAGE_ORDER,
  type WorksRegisterRecord,
  type WorksRegisterStageId,
} from '../worksRegister/worksRegisterMock'
import { useWorksRegisterRecords } from '../worksRegister/worksRegisterStore'
import { getCivilIssueRows } from './civilModuleMock'

type BoardTab = 'projects' | 'timeline' | 'issues'

type Props = {
  onOpenProject: (id: string, stage: WorksRegisterStageId) => void
}

function calcProgress(record: WorksRegisterRecord): number {
  let done = 0
  for (const s of WORKS_REGISTER_STAGE_ORDER) {
    const st = resolveWorksRegisterStageStatus(record, s)
    if (st === 'done') done += 1
    else if (st === 'active') {
      done += 0.5
      break
    } else break
  }
  return Math.round((done / WORKS_REGISTER_STAGE_ORDER.length) * 100)
}

function ProgressBar({ value }: { value: number }) {
  return (
    <div className="flex items-center gap-1.5">
      <div className="h-1.5 w-16 overflow-hidden rounded-full bg-slate-200">
        <div className="h-full rounded-full bg-sky-600" style={{ width: `${Math.min(100, value)}%` }} />
      </div>
      <span className="tabular-nums text-[10px] text-slate-500">{value}%</span>
    </div>
  )
}

export function CivilDashboardPanel({ onOpenProject }: Props) {
  const records = useWorksRegisterRecords()
  const [tab, setTab] = useState<BoardTab>('projects')
  const [keyword, setKeyword] = useState('')

  const projectRows = useMemo(() => {
    return records
      .map((r) => {
        const list = recordToListRow(r)
        const listStatus = resolveWorksRegisterListStatus(r)
        const cost = resolveProjectCost(r)
        const planned = Number(String(r.contract.plannedAmount).replace(/[^\d]/g, '')) || cost
        const executed = Number(String(r.paymentTotal).replace(/[^\d]/g, '')) || 0
        return {
          id: r.id,
          name: list.contractName,
          office: list.office,
          stage: listStatus.stage,
          stageLabel: listStatus.label,
          progress: calcProgress(r),
          planned,
          executed,
          startDate: r.contract.startDate || r.contract.contractDate || '—',
          endDate: r.contract.endDate || '—',
          company: list.companyName || '—',
        }
      })
      .filter((r) => {
        const q = keyword.trim().toLowerCase()
        if (!q) return true
        return [r.name, r.office, r.stageLabel, r.company].join(' ').toLowerCase().includes(q)
      })
  }, [records, keyword])

  const alerts = useMemo(() => {
    const all = records.flatMap((r) => collectProjectAlerts(r, recordToListRow(r).contractName))
    return sortProjectAlerts(all).slice(0, 20)
  }, [records])

  const issues = getCivilIssueRows()

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="shrink-0 space-y-2 border-b border-slate-200 px-3 py-2">
        <p className="truncate text-[11px] text-slate-500">전체사업 · 공정/예산 · 이슈 현황</p>
        <div className="flex gap-1">
          {(
            [
              ['projects', '전체사업'],
              ['timeline', '공정·예산'],
              ['issues', '이슈'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={cn(
                'rounded px-2.5 py-1 text-[11px] font-semibold',
                tab === id ? 'bg-slate-800 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              )}
            >
              {label}
            </button>
          ))}
        </div>
        {tab !== 'issues' ? (
          <input
            type="search"
            value={keyword}
            onChange={(e) => setKeyword(e.target.value)}
            placeholder="검색 (사업명, 관서, 업체…)"
            className="w-full rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-sm outline-none focus:border-slate-300 focus:ring-2 focus:ring-slate-200"
          />
        ) : null}
      </div>

      {tab === 'projects' ? (
        <div className="min-h-0 flex-1 overflow-auto">
          <table className="w-full table-fixed border-collapse text-xs">
            <thead className="sticky top-0 bg-slate-50">
              <tr>
                <th className="border-b border-slate-200 px-2 py-2 text-left font-semibold text-slate-700">사업명</th>
                <th className="border-b border-slate-200 px-2 py-2 text-left font-semibold text-slate-700">관서</th>
                <th className="border-b border-slate-200 px-2 py-2 text-left font-semibold text-slate-700">단계</th>
                <th className="border-b border-slate-200 px-2 py-2 text-left font-semibold text-slate-700">진행</th>
                <th className="border-b border-slate-200 px-2 py-2 text-left font-semibold text-slate-700">시공사</th>
                <th className="w-6 border-b border-slate-200" />
              </tr>
            </thead>
            <tbody>
              {projectRows.map((r) => (
                <tr
                  key={r.id}
                  className="cursor-pointer hover:bg-slate-50"
                  onClick={() => onOpenProject(r.id, r.stage ?? 'projectDesign')}
                >
                  <td
                    className="truncate border-b border-slate-100 px-2 py-1.5 font-medium text-slate-800"
                    title={r.name}
                  >
                    {r.name}
                  </td>
                  <td className="truncate border-b border-slate-100 px-2 py-1.5 whitespace-nowrap text-slate-600">
                    {r.office}
                  </td>
                  <td className="truncate border-b border-slate-100 px-2 py-1.5 whitespace-nowrap text-slate-700">
                    {r.stageLabel}
                  </td>
                  <td className="border-b border-slate-100 px-2 py-1.5">
                    <ProgressBar value={r.progress} />
                  </td>
                  <td className="truncate border-b border-slate-100 px-2 py-1.5 text-slate-600" title={r.company}>
                    {r.company}
                  </td>
                  <td className="border-b border-slate-100 px-1">
                    <ChevronRight className="h-3.5 w-3.5 text-slate-300" />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}

      {tab === 'timeline' ? (
        <div className="min-h-0 flex-1 overflow-auto">
          <table className="w-full table-fixed border-collapse text-xs">
            <thead className="sticky top-0 bg-slate-50">
              <tr>
                <th className="border-b border-slate-200 px-2 py-2 text-left font-semibold text-slate-700">사업명</th>
                <th className="border-b border-slate-200 px-2 py-2 text-left font-semibold text-slate-700">착공</th>
                <th className="border-b border-slate-200 px-2 py-2 text-left font-semibold text-slate-700">준공</th>
                <th className="border-b border-slate-200 px-2 py-2 text-right font-semibold text-slate-700">예정·계약</th>
                <th className="border-b border-slate-200 px-2 py-2 text-right font-semibold text-slate-700">집행</th>
                <th className="border-b border-slate-200 px-2 py-2 text-left font-semibold text-slate-700">진행</th>
              </tr>
            </thead>
            <tbody>
              {projectRows.map((r) => (
                <tr
                  key={r.id}
                  className="cursor-pointer hover:bg-slate-50"
                  onClick={() => onOpenProject(r.id, r.stage ?? 'projectDesign')}
                >
                  <td
                    className="truncate border-b border-slate-100 px-2 py-1.5 font-medium text-slate-800"
                    title={r.name}
                  >
                    {r.name}
                  </td>
                  <td className="border-b border-slate-100 px-2 py-1.5 tabular-nums whitespace-nowrap text-slate-600">
                    {r.startDate}
                  </td>
                  <td className="border-b border-slate-100 px-2 py-1.5 tabular-nums whitespace-nowrap text-slate-600">
                    {r.endDate}
                  </td>
                  <td className="border-b border-slate-100 px-2 py-1.5 text-right tabular-nums whitespace-nowrap">
                    {formatWonList(r.planned)}
                  </td>
                  <td className="border-b border-slate-100 px-2 py-1.5 text-right tabular-nums whitespace-nowrap text-sky-700">
                    {formatWonList(r.executed)}
                  </td>
                  <td className="border-b border-slate-100 px-2 py-1.5">
                    <ProgressBar value={r.progress} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}

      {tab === 'issues' ? (
        <div className="min-h-0 flex-1 overflow-auto">
          <p className="sticky top-0 z-[1] border-b border-slate-100 bg-slate-50 px-3 py-1.5 text-[11px] font-semibold text-slate-700">
            법정·계약 기한 알림
          </p>
          <ul>
            {alerts.length === 0 ? (
              <li className="px-3 py-4 text-center text-xs text-slate-400">기한 알림 없음</li>
            ) : (
              alerts.map((a) => (
                <li key={`${a.recordId}-${a.task}`}>
                  <button
                    type="button"
                    onClick={() => onOpenProject(a.recordId, a.stage)}
                    className="flex w-full items-center gap-2 border-b border-slate-100 px-3 py-2 text-left hover:bg-slate-50"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-xs font-medium text-slate-800">{a.projectName}</p>
                      <p className="truncate text-[11px] text-slate-500">
                        {WORKS_REGISTER_STAGE_LABEL[a.stage]} · {a.task}
                      </p>
                    </div>
                    <span
                      className={cn(
                        'shrink-0 rounded px-1.5 py-0.5 text-[10px] font-semibold',
                        a.kind === 'overdue' && 'bg-rose-100 text-rose-700',
                        a.kind === 'soon' && 'bg-amber-100 text-amber-800',
                        a.kind === 'lock' && 'bg-slate-800 text-white',
                        a.kind === 'normal' && 'bg-slate-100 text-slate-600'
                      )}
                    >
                      {a.label}
                    </span>
                  </button>
                </li>
              ))
            )}
          </ul>
          <p className="sticky top-0 z-[1] border-b border-y border-slate-100 bg-slate-50 px-3 py-1.5 text-[11px] font-semibold text-slate-700">
            중복·인접 · 설계변경 · 감사·평가
          </p>
          <ul>
            {issues.map((iss) => (
              <li
                key={iss.id}
                className="flex items-start justify-between gap-2 border-b border-slate-100 px-3 py-2"
              >
                <div className="min-w-0">
                  <p className="text-[10px] font-semibold text-slate-500">{iss.kind}</p>
                  <p className="truncate text-xs font-medium text-slate-800">{iss.projectName}</p>
                  <p className="text-[11px] text-slate-500">{iss.title}</p>
                </div>
                <div className="shrink-0 text-right">
                  <span
                    className={cn(
                      'rounded px-1.5 py-0.5 text-[10px] font-semibold',
                      iss.level === '긴급' && 'bg-rose-100 text-rose-700',
                      iss.level === '주의' && 'bg-amber-100 text-amber-800',
                      iss.level === '안내' && 'bg-slate-100 text-slate-600'
                    )}
                  >
                    {iss.level}
                  </span>
                  <p className="mt-0.5 text-[10px] tabular-nums text-slate-400">{iss.due}</p>
                </div>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  )
}
