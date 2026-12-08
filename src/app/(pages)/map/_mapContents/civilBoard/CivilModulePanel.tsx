'use client'

import { useMemo, useState, type ReactNode } from 'react'
import { Search } from 'lucide-react'
import { cn } from '@/lib/utils'
import type { CivilBoardSerEng } from './civilBoardBinding'
import {
  filterByKeyword,
  formatWon,
  getCivilBudgetRows,
  getCivilDemandRows,
  getCivilFacilityRows,
  getCivilHandoverRows,
  getCivilInspectHistory,
  getCivilIssueRows,
  getCivilUnitPriceRows,
} from './civilModuleMock'

type Props = { serEng: CivilBoardSerEng }

function SearchBox({
  value,
  onChange,
  placeholder,
}: {
  value: string
  onChange: (v: string) => void
  placeholder: string
}) {
  return (
    <div className="relative">
      <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
      <input
        type="search"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="w-full rounded-md border border-slate-200 bg-white py-1.5 pl-8 pr-3 text-sm outline-none focus:border-slate-300 focus:ring-2 focus:ring-slate-200"
      />
    </div>
  )
}

function Th({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <th
      className={cn(
        'whitespace-nowrap border-b border-slate-200 px-2 py-1.5 text-left font-semibold text-slate-700',
        className
      )}
    >
      {children}
    </th>
  )
}

function Td({
  children,
  className,
  colSpan,
  title,
}: {
  children: ReactNode
  className?: string
  colSpan?: number
  title?: string
}) {
  return (
    <td
      colSpan={colSpan}
      title={title}
      className={cn('truncate border-b border-slate-100 px-2 py-1.5 text-slate-700', className)}
    >
      {children}
    </td>
  )
}

function DemandPanel() {
  const [keyword, setKeyword] = useState('')
  const [selectedId, setSelectedId] = useState(getCivilDemandRows()[0]?.id ?? '')
  const rows = useMemo(
    () =>
      filterByKeyword(getCivilDemandRows(), keyword, [
        'name',
        'source',
        'location',
        'lifecycle',
        'status',
        'evidence',
        'analysis',
      ]),
    [keyword]
  )
  const selected = rows.find((r) => r.id === selectedId) ?? rows[0]

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="shrink-0 space-y-1.5 border-b border-slate-100 px-3 py-2">
        <p className="truncate text-[11px] text-slate-500">수요조사 · 생애주기 · 근거자료</p>
        <SearchBox value={keyword} onChange={setKeyword} placeholder="검색 (수요명, 출처, 위치…)" />
      </div>
      <div className="min-h-0 flex-1 overflow-auto">
        <table className="w-full table-fixed border-collapse text-xs">
          <thead className="sticky top-0 bg-slate-50">
            <tr>
              <Th>수요명</Th>
              <Th>출처</Th>
              <Th>위치</Th>
              <Th>생애주기</Th>
              <Th>상태</Th>
              <Th>접수일</Th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr
                key={r.id}
                className={cn('cursor-pointer', selected?.id === r.id ? 'bg-primary/10' : 'hover:bg-slate-50')}
                onClick={() => setSelectedId(r.id)}
              >
                <Td className="font-medium text-slate-800" title={r.name}>
                  {r.name}
                </Td>
                <Td title={r.source}>{r.source}</Td>
                <Td title={r.location}>{r.location}</Td>
                <Td className="whitespace-nowrap">{r.lifecycle}</Td>
                <Td className="whitespace-nowrap">{r.status}</Td>
                <Td className="tabular-nums whitespace-nowrap">{r.receivedAt}</Td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {selected ? (
        <div className="shrink-0 space-y-1.5 border-t border-slate-200 bg-slate-50 px-3 py-2.5 text-[11px]">
          <p className="font-semibold text-slate-800">수요 근거·분석</p>
          <p>
            <span className="text-slate-500">근거자료 · </span>
            {selected.evidence}
          </p>
          <p>
            <span className="text-slate-500">수요분석 · </span>
            {selected.analysis}
          </p>
        </div>
      ) : null}
    </div>
  )
}

function BudgetPanel() {
  const [keyword, setKeyword] = useState('')
  const rows = useMemo(
    () =>
      filterByKeyword(getCivilBudgetRows(), keyword, [
        'year',
        'account',
        'projectName',
        'eHojoNo',
        'status',
      ]),
    [keyword]
  )
  const totals = useMemo(() => {
    const planned = rows.reduce((s, r) => s + Number(r.planned.replace(/[^\d]/g, '')), 0)
    const executed = rows.reduce((s, r) => s + Number(r.executed.replace(/[^\d]/g, '')), 0)
    return { planned, executed, remain: planned - executed }
  }, [rows])

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="shrink-0 space-y-1.5 border-b border-slate-100 px-3 py-2">
        <p className="truncate text-[11px] text-slate-500">편성·집행·잔액 · 이호조 연계</p>
        <div className="grid grid-cols-3 gap-1.5 text-center">
          <div className="rounded border border-slate-200 bg-white px-2 py-1.5">
            <p className="text-[10px] text-slate-500">편성</p>
            <p className="text-xs font-semibold tabular-nums text-slate-800">
              {totals.planned.toLocaleString('ko-KR')}
            </p>
          </div>
          <div className="rounded border border-slate-200 bg-white px-2 py-1.5">
            <p className="text-[10px] text-slate-500">집행</p>
            <p className="text-xs font-semibold tabular-nums text-sky-700">
              {totals.executed.toLocaleString('ko-KR')}
            </p>
          </div>
          <div className="rounded border border-slate-200 bg-white px-2 py-1.5">
            <p className="text-[10px] text-slate-500">잔액</p>
            <p className="text-xs font-semibold tabular-nums text-slate-800">
              {totals.remain.toLocaleString('ko-KR')}
            </p>
          </div>
        </div>
        <SearchBox value={keyword} onChange={setKeyword} placeholder="검색 (사업명, 회계, 이호조번호…)" />
      </div>
      <div className="min-h-0 flex-1 overflow-auto">
        <table className="w-full table-fixed border-collapse text-xs">
          <thead className="sticky top-0 bg-slate-50">
            <tr>
              <Th>연도</Th>
              <Th>회계</Th>
              <Th>사업명</Th>
              <Th className="text-right">편성</Th>
              <Th className="text-right">집행</Th>
              <Th className="text-right">잔액</Th>
              <Th>이호조</Th>
              <Th>상태</Th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className="hover:bg-slate-50">
                <Td className="tabular-nums">{r.year}</Td>
                <Td>{r.account}</Td>
                <Td className="font-medium text-slate-800">{r.projectName}</Td>
                <Td className="text-right tabular-nums">{formatWon(r.planned)}</Td>
                <Td className="text-right tabular-nums">{formatWon(r.executed)}</Td>
                <Td className="text-right tabular-nums">{formatWon(r.remain)}</Td>
                <Td className="tabular-nums text-[11px]">{r.eHojoNo}</Td>
                <Td>{r.status}</Td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}

function UnitPricePanel() {
  const [keyword, setKeyword] = useState('')
  const [category, setCategory] = useState('전체')
  const cats = ['전체', '제비율', '일위대가', '노임', '자재']
  const rows = useMemo(() => {
    let list = getCivilUnitPriceRows()
    if (category !== '전체') list = list.filter((r) => r.category === category)
    return filterByKeyword(list, keyword, ['category', 'name', 'unit', 'remark'])
  }, [keyword, category])

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="shrink-0 space-y-1.5 border-b border-slate-100 px-3 py-2">
        <p className="truncate text-[11px] text-slate-500">제비율 · 일위대가 · 노임 · 자재</p>
        <div className="flex flex-wrap gap-1">
          {cats.map((c) => (
            <button
              key={c}
              type="button"
              onClick={() => setCategory(c)}
              className={cn(
                'rounded px-2 py-0.5 text-[11px] font-medium',
                category === c ? 'bg-slate-800 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              )}
            >
              {c}
            </button>
          ))}
        </div>
        <SearchBox value={keyword} onChange={setKeyword} placeholder="검색 (항목명…)" />
      </div>
      <div className="min-h-0 flex-1 overflow-auto">
        <table className="w-full table-fixed border-collapse text-xs">
          <thead className="sticky top-0 bg-slate-50">
            <tr>
              <Th>구분</Th>
              <Th>항목</Th>
              <Th>단위</Th>
              <Th className="text-right">단가·비율</Th>
              <Th className="text-right">노무</Th>
              <Th className="text-right">자재</Th>
              <Th>적용시작</Th>
              <Th>비고</Th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className="hover:bg-slate-50">
                <Td>{r.category}</Td>
                <Td className="font-medium text-slate-800">{r.name}</Td>
                <Td>{r.unit}</Td>
                <Td className="text-right tabular-nums">{r.rate}</Td>
                <Td className="text-right tabular-nums">{r.labor}</Td>
                <Td className="text-right tabular-nums">{r.material}</Td>
                <Td className="tabular-nums">{r.appliedFrom}</Td>
                <Td>{r.remark || '—'}</Td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}

function FacilityPanel() {
  const [keyword, setKeyword] = useState('')
  const [selectedId, setSelectedId] = useState(getCivilFacilityRows()[0]?.id ?? '')
  const rows = useMemo(
    () =>
      filterByKeyword(getCivilFacilityRows(), keyword, [
        'name',
        'class',
        'linkedProject',
        'surveyResult',
        'legalGrade',
        'status',
      ]),
    [keyword]
  )
  const selected = rows.find((r) => r.id === selectedId) ?? rows[0]
  const history = getCivilInspectHistory(selected?.id)

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="shrink-0 space-y-1.5 border-b border-slate-100 px-3 py-2">
        <p className="truncate text-[11px] text-slate-500">관리시설 · 점검기준 · 점검이력</p>
        <SearchBox value={keyword} onChange={setKeyword} placeholder="검색 (시설명, 연계사업…)" />
      </div>
      <div className="min-h-0 flex-[1.2] overflow-auto border-b border-slate-200">
        <table className="w-full table-fixed border-collapse text-xs">
          <thead className="sticky top-0 bg-slate-50">
            <tr>
              <Th>시설명</Th>
              <Th>종별</Th>
              <Th>연계사업</Th>
              <Th>상태조사</Th>
              <Th>법정도</Th>
              <Th>다음점검</Th>
              <Th>점검종류</Th>
              <Th>상태</Th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr
                key={r.id}
                className={cn('cursor-pointer', selected?.id === r.id ? 'bg-primary/10' : 'hover:bg-slate-50')}
                onClick={() => setSelectedId(r.id)}
              >
                <Td className="font-medium text-slate-800">{r.name}</Td>
                <Td>{r.class}</Td>
                <Td>{r.linkedProject}</Td>
                <Td>{r.surveyResult}</Td>
                <Td>{r.legalGrade}</Td>
                <Td className="tabular-nums">{r.nextInspect}</Td>
                <Td>{r.inspectType}</Td>
                <Td>{r.status}</Td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="min-h-0 flex-1 overflow-auto">
        <p className="sticky top-0 bg-white px-3 py-1.5 text-[11px] font-semibold text-slate-700">
          점검 이력 {selected ? `· ${selected.name}` : ''}
          <span className="ml-1 font-normal text-slate-400">(정기·정밀·현장·긴급)</span>
        </p>
        <table className="w-full table-fixed border-collapse text-xs">
          <thead className="bg-slate-50">
            <tr>
              <Th>종류</Th>
              <Th>일자</Th>
              <Th>결과</Th>
              <Th>점검자</Th>
              <Th>비고</Th>
            </tr>
          </thead>
          <tbody>
            {history.length === 0 ? (
              <tr>
                <Td colSpan={5} className="py-6 text-center text-slate-400">
                  이력이 없습니다.
                </Td>
              </tr>
            ) : (
              history.map((h) => (
                <tr key={h.id} className="hover:bg-slate-50">
                  <Td>{h.type}</Td>
                  <Td className="tabular-nums">{h.date}</Td>
                  <Td>{h.result}</Td>
                  <Td>{h.inspector}</Td>
                  <Td>{h.remark || '—'}</Td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  )
}

function HandoverPanel() {
  const [keyword, setKeyword] = useState('')
  const rows = useMemo(
    () =>
      filterByKeyword(getCivilHandoverRows(), keyword, [
        'fromUser',
        'toUser',
        'saeolId',
        'scope',
        'status',
        'checklist',
      ]),
    [keyword]
  )

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="shrink-0 space-y-1.5 border-b border-slate-100 px-3 py-2">
        <p className="truncate text-[11px] text-slate-500">새올 사용자 기준 인수인계</p>
        <SearchBox value={keyword} onChange={setKeyword} placeholder="검색 (인수자, 인계자, 새올ID…)" />
      </div>
      <div className="min-h-0 flex-1 overflow-auto">
        <table className="w-full table-fixed border-collapse text-xs">
          <thead className="sticky top-0 bg-slate-50">
            <tr>
              <Th>인계</Th>
              <Th>인수</Th>
              <Th>새올ID</Th>
              <Th>범위</Th>
              <Th className="text-right">사업수</Th>
              <Th>시작</Th>
              <Th>완료</Th>
              <Th>상태</Th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className="hover:bg-slate-50">
                <Td>{r.fromUser}</Td>
                <Td>{r.toUser}</Td>
                <Td className="tabular-nums">{r.saeolId}</Td>
                <Td>
                  <div>{r.scope}</div>
                  <div className="text-[10px] text-slate-400">{r.checklist}</div>
                </Td>
                <Td className="text-right tabular-nums">{r.projectCount}</Td>
                <Td className="tabular-nums">{r.startedAt}</Td>
                <Td className="tabular-nums">{r.finishedAt || '—'}</Td>
                <Td>{r.status}</Td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}

function IssuePanel() {
  const [keyword, setKeyword] = useState('')
  const [kind, setKind] = useState('전체')
  const kinds = ['전체', '기한', '중복·인접', '설계변경', '감사·평가']
  const rows = useMemo(() => {
    let list = getCivilIssueRows()
    if (kind !== '전체') list = list.filter((r) => r.kind === kind)
    return filterByKeyword(list, keyword, ['kind', 'projectName', 'title', 'owner', 'status'])
  }, [keyword, kind])

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="shrink-0 space-y-1.5 border-b border-slate-100 px-3 py-2">
        <p className="truncate text-[11px] text-slate-500">기한·중복·변경·감사 이슈</p>
        <div className="flex flex-wrap gap-1">
          {kinds.map((k) => (
            <button
              key={k}
              type="button"
              onClick={() => setKind(k)}
              className={cn(
                'rounded px-2 py-0.5 text-[11px] font-medium',
                kind === k ? 'bg-slate-800 text-white' : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              )}
            >
              {k}
            </button>
          ))}
        </div>
        <SearchBox value={keyword} onChange={setKeyword} placeholder="검색 (사업명, 이슈…)" />
      </div>
      <div className="min-h-0 flex-1 overflow-auto">
        <table className="w-full table-fixed border-collapse text-xs">
          <thead className="sticky top-0 bg-slate-50">
            <tr>
              <Th>유형</Th>
              <Th>사업</Th>
              <Th>이슈</Th>
              <Th>기한</Th>
              <Th>등급</Th>
              <Th>담당</Th>
              <Th>상태</Th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className="hover:bg-slate-50">
                <Td>{r.kind}</Td>
                <Td className="font-medium text-slate-800">{r.projectName}</Td>
                <Td>{r.title}</Td>
                <Td className="tabular-nums">{r.due}</Td>
                <Td>
                  <span
                    className={cn(
                      'rounded px-1.5 py-0.5 text-[10px] font-semibold',
                      r.level === '긴급' && 'bg-rose-100 text-rose-700',
                      r.level === '주의' && 'bg-amber-100 text-amber-800',
                      r.level === '안내' && 'bg-slate-100 text-slate-600'
                    )}
                  >
                    {r.level}
                  </span>
                </Td>
                <Td>{r.owner}</Td>
                <Td>{r.status}</Td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}

export function CivilModulePanel({ serEng }: Props) {
  if (serEng === 'civilDemand') return <DemandPanel key={serEng} />
  if (serEng === 'civilBudget') return <BudgetPanel key={serEng} />
  if (serEng === 'civilUnitPrice') return <UnitPricePanel key={serEng} />
  if (serEng === 'civilFacility') return <FacilityPanel key={serEng} />
  if (serEng === 'civilHandover') return <HandoverPanel key={serEng} />
  if (serEng === 'civilIssue') return <IssuePanel key={serEng} />
  return (
    <div className="px-3 py-8 text-center text-xs text-slate-500">이 메뉴는 별도 화면입니다.</div>
  )
}
