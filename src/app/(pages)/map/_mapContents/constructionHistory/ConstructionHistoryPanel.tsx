'use client'

import { useMemo, useState } from 'react'
import { FileText, MapPinned, PencilRuler, X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { MapSideDetailScroll } from '../../_mapComponents/MapSideDetailScroll'
import {
  buildReports,
  buildStats,
  CONSTRUCTION_HISTORY_ADMIN_OPTIONS,
  formatAreaSqmLabel,
  formatWonCompact,
  queryHistoryByZone,
  type ConstructionHistoryRow,
  type ConstructionHistoryZone,
} from './constructionHistoryMock'

type ViewTab = 'history' | 'stats' | 'report'

type Props = {
  zone: ConstructionHistoryZone | null
  drawingActive?: boolean
  onClose: () => void
  onStartZoneDraw: () => void
  onSetAdminZone: (adminKey: string) => void
  onClearZone: () => void
}

function statusClass(status: ConstructionHistoryRow['status']): string {
  switch (status) {
    case 'inProgress':
      return 'bg-sky-50 text-sky-700 ring-sky-200'
    case 'done':
      return 'bg-emerald-50 text-emerald-700 ring-emerald-200'
    default:
      return 'bg-slate-50 text-slate-600 ring-slate-200'
  }
}

export function ConstructionHistoryPanel({
  zone,
  drawingActive,
  onClose,
  onStartZoneDraw,
  onSetAdminZone,
  onClearZone,
}: Props) {
  const [tab, setTab] = useState<ViewTab>('history')
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [reportIdx, setReportIdx] = useState(0)

  const rows = useMemo(() => queryHistoryByZone(zone), [zone])
  const stats = useMemo(() => buildStats(rows), [rows])
  const reports = useMemo(() => (zone ? buildReports(zone, rows, stats) : []), [zone, rows, stats])
  const selected = rows.find((r) => r.id === selectedId) ?? null
  const activeReport = reports[reportIdx] ?? null

  return (
    <div className="flex h-full min-h-0 flex-col bg-white text-xs">
      <div className="flex h-9 shrink-0 items-center justify-between gap-2 border-b border-slate-200 px-3">
        <span className="truncate text-sm font-semibold text-slate-800">공사이력분석</span>
        <button
          type="button"
          onClick={onClose}
          className="shrink-0 rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
          aria-label="닫기"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="shrink-0 space-y-1.5 border-b border-slate-100 px-3 py-2">
        <p className="truncate text-[11px] text-slate-500">구역 설정 후 해당구역 이력 · 통계 · 보고서 조회</p>
        <div className="grid grid-cols-2 gap-1.5">
          <button
            type="button"
            onClick={onStartZoneDraw}
            className={cn(
              'inline-flex h-8 items-center justify-center gap-1.5 rounded-md border px-2 text-[11px] font-semibold whitespace-nowrap transition-colors',
              drawingActive
                ? 'border-slate-800 bg-slate-800 text-white'
                : 'border-slate-200 bg-white text-slate-800 hover:border-slate-300 hover:bg-slate-50'
            )}
          >
            <PencilRuler className="h-3.5 w-3.5 shrink-0" />
            구역 그리기
          </button>
          <div className="relative">
            <MapPinned className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <select
              className="h-8 w-full appearance-none rounded-md border border-slate-200 bg-white pl-7 pr-2 text-[11px] font-semibold whitespace-nowrap text-slate-800 outline-none hover:border-slate-300"
              value={zone?.method === 'admin' ? zone.adminKey ?? '' : ''}
              onChange={(e) => {
                const v = e.target.value
                if (v) onSetAdminZone(v)
              }}
            >
              <option value="">행정구역 지정</option>
              {CONSTRUCTION_HISTORY_ADMIN_OPTIONS.map((a) => (
                <option key={a} value={a}>
                  {a}
                </option>
              ))}
            </select>
          </div>
        </div>

        {zone ? (
          <div className="flex h-8 items-center justify-between gap-2 rounded-md border border-sky-200 bg-sky-50 px-2.5">
            <p className="min-w-0 truncate text-[11px] font-medium text-sky-900" title={zone.label}>
              <span className="text-sky-600">분석구역 · </span>
              {zone.label}
              {zone.areaSqm > 0 ? ` · ${formatAreaSqmLabel(zone.areaSqm)}` : ''}
            </p>
            <button
              type="button"
              className="shrink-0 rounded px-1.5 py-0.5 text-[10px] whitespace-nowrap text-sky-700 hover:bg-sky-100"
              onClick={onClearZone}
            >
              해제
            </button>
          </div>
        ) : (
          <p className="truncate rounded-md border border-dashed border-slate-200 bg-slate-50 px-2.5 py-1.5 text-[11px] text-slate-500">
            지도에 그리거나 행정구역을 지정하세요.
          </p>
        )}
      </div>

      <div className="flex h-8 shrink-0 items-center gap-0.5 border-b border-slate-200 px-2">
        {(
          [
            { id: 'history' as const, label: '이력' },
            { id: 'stats' as const, label: '통계' },
            { id: 'report' as const, label: '보고서' },
          ] as const
        ).map((t) => (
          <button
            key={t.id}
            type="button"
            disabled={!zone}
            onClick={() => setTab(t.id)}
            className={cn(
              'rounded px-2.5 py-1 text-[11px] font-semibold whitespace-nowrap transition-colors',
              !zone && 'cursor-not-allowed opacity-40',
              tab === t.id && zone ? 'bg-slate-800 text-white' : 'text-slate-600 hover:bg-slate-100'
            )}
          >
            {t.label}
          </button>
        ))}
      </div>

      <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
        {!zone ? (
          <div className="px-3 py-10 text-center text-slate-500">구역 설정 후 조회할 수 있습니다.</div>
        ) : tab === 'history' ? (
          <>
            <div className="min-h-0 flex-1 overflow-auto">
              <table className="w-full table-fixed border-collapse text-left">
                <colgroup>
                  <col className="w-[28%]" />
                  <col className="w-[20%]" />
                  <col className="w-[12%]" />
                  <col className="w-[12%]" />
                  <col className="w-[10%]" />
                  <col className="w-[18%]" />
                </colgroup>
                <thead className="sticky top-0 z-[1] bg-slate-50">
                  <tr>
                    {['사업명', '위치', '착공', '준공', '상태', '사업비'].map((h) => (
                      <th
                        key={h}
                        className="border-b border-slate-200 px-2 py-1.5 font-semibold whitespace-nowrap text-slate-600"
                      >
                        {h}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {rows.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-3 py-8 text-center text-slate-500">
                        해당구역 공사이력이 없습니다.
                      </td>
                    </tr>
                  ) : (
                    rows.map((r) => (
                      <tr
                        key={r.id}
                        className={cn(
                          'cursor-pointer border-b border-slate-100',
                          selectedId === r.id ? 'bg-primary/10' : 'hover:bg-slate-50'
                        )}
                        onClick={() => setSelectedId(r.id)}
                      >
                        <td className="truncate px-2 py-1.5 font-medium text-slate-800" title={r.name}>
                          {r.name}
                        </td>
                        <td className="truncate px-2 py-1.5 text-slate-700" title={r.location}>
                          {r.location}
                        </td>
                        <td className="px-2 py-1.5 tabular-nums whitespace-nowrap">{r.startDate}</td>
                        <td className="px-2 py-1.5 tabular-nums whitespace-nowrap">{r.endDate}</td>
                        <td className="px-2 py-1.5 whitespace-nowrap">
                          <span
                            className={cn(
                              'inline-flex rounded-full px-1.5 py-0.5 text-[10px] font-semibold ring-1 ring-inset',
                              statusClass(r.status)
                            )}
                          >
                            {r.statusLabel}
                          </span>
                        </td>
                        <td
                          className="px-2 py-1.5 text-right tabular-nums whitespace-nowrap text-slate-700"
                          title={String(r.budgetWon)}
                        >
                          {formatWonCompact(r.budgetWon)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
            {selected && (
              <div className="shrink-0 border-t border-slate-200 bg-slate-50/80 px-3 py-2">
                <p className="mb-1 truncate font-semibold text-slate-800" title={selected.name}>
                  {selected.name}
                </p>
                <dl className="grid grid-cols-2 gap-x-3 gap-y-1 text-[11px]">
                  <div className="flex min-w-0 gap-1.5">
                    <dt className="shrink-0 text-slate-500">공종</dt>
                    <dd className="truncate">{selected.workType}</dd>
                  </div>
                  <div className="flex min-w-0 gap-1.5">
                    <dt className="shrink-0 text-slate-500">공정</dt>
                    <dd className="tabular-nums">{selected.progressPct}%</dd>
                  </div>
                  <div className="flex min-w-0 gap-1.5">
                    <dt className="shrink-0 text-slate-500">시공사</dt>
                    <dd className="truncate" title={selected.contractor}>
                      {selected.contractor}
                    </dd>
                  </div>
                  <div className="flex min-w-0 gap-1.5">
                    <dt className="shrink-0 text-slate-500">감독</dt>
                    <dd className="truncate">{selected.supervisor}</dd>
                  </div>
                  <div className="col-span-2 flex min-w-0 gap-1.5">
                    <dt className="shrink-0 text-slate-500">규모</dt>
                    <dd className="truncate tabular-nums">
                      {selected.lengthM > 0 ? `${selected.lengthM.toLocaleString('ko-KR')}m` : '—'}
                      {selected.areaSqm > 0
                        ? ` · ${selected.areaSqm.toLocaleString('ko-KR')}㎡`
                        : ''}
                      {selected.remark ? ` · ${selected.remark}` : ''}
                    </dd>
                  </div>
                </dl>
              </div>
            )}
          </>
        ) : tab === 'stats' ? (
          <MapSideDetailScroll className="min-h-0 flex-1 overflow-auto">
            <div className="space-y-2.5 px-3 py-2">
              <div className="grid grid-cols-4 gap-1.5">
                {[
                  { label: '총 건수', value: String(stats.total) },
                  { label: '공사중', value: String(stats.inProgress) },
                  { label: '준공', value: String(stats.done) },
                  { label: '사업비합', value: formatWonCompact(stats.budgetSum) },
                ].map((c) => (
                  <div key={c.label} className="min-w-0 rounded-md border border-slate-200 bg-slate-50 px-2 py-1.5">
                    <p className="truncate text-[10px] text-slate-400">{c.label}</p>
                    <p className="truncate font-semibold tabular-nums whitespace-nowrap text-slate-800" title={c.value}>
                      {c.value}
                    </p>
                  </div>
                ))}
              </div>
              <div className="rounded-md border border-slate-200">
                <p className="border-b border-slate-100 bg-slate-50 px-2.5 py-1.5 text-[11px] font-semibold text-slate-700">
                  연도별
                </p>
                <table className="w-full table-fixed border-collapse">
                  <colgroup>
                    <col className="w-[30%]" />
                    <col className="w-[25%]" />
                    <col className="w-[45%]" />
                  </colgroup>
                  <tbody>
                    {stats.byYear.length === 0 ? (
                      <tr>
                        <td colSpan={3} className="px-2.5 py-4 text-center text-slate-500">
                          자료 없음
                        </td>
                      </tr>
                    ) : (
                      stats.byYear.map((y) => (
                        <tr key={y.year} className="border-t border-slate-100">
                          <td className="px-2.5 py-1.5 font-medium whitespace-nowrap">{y.year}년</td>
                          <td className="px-2.5 py-1.5 tabular-nums whitespace-nowrap">{y.count}건</td>
                          <td className="px-2.5 py-1.5 text-right tabular-nums whitespace-nowrap">
                            {formatWonCompact(y.budgetWon)}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
              <div className="rounded-md border border-slate-200">
                <p className="border-b border-slate-100 bg-slate-50 px-2.5 py-1.5 text-[11px] font-semibold text-slate-700">
                  공종별
                </p>
                <table className="w-full table-fixed border-collapse">
                  <colgroup>
                    <col className="w-[30%]" />
                    <col className="w-[25%]" />
                    <col className="w-[45%]" />
                  </colgroup>
                  <tbody>
                    {stats.byWorkType.length === 0 ? (
                      <tr>
                        <td colSpan={3} className="px-2.5 py-4 text-center text-slate-500">
                          자료 없음
                        </td>
                      </tr>
                    ) : (
                      stats.byWorkType.map((t) => (
                        <tr key={t.workType} className="border-t border-slate-100">
                          <td className="truncate px-2.5 py-1.5 font-medium">{t.workType}</td>
                          <td className="px-2.5 py-1.5 tabular-nums whitespace-nowrap">{t.count}건</td>
                          <td className="px-2.5 py-1.5 text-right tabular-nums whitespace-nowrap">
                            {formatWonCompact(t.budgetWon)}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
              <p className="truncate text-[10px] text-slate-400">
                연장 {stats.lengthSumM.toLocaleString('ko-KR')}m · 면적{' '}
                {stats.areaSumSqm.toLocaleString('ko-KR')}㎡
              </p>
            </div>
          </MapSideDetailScroll>
        ) : (
          <MapSideDetailScroll className="min-h-0 flex-1 overflow-auto">
            <div className="space-y-2 px-3 py-2">
              <div className="flex gap-1">
                {reports.map((r, i) => (
                  <button
                    key={r.title}
                    type="button"
                    onClick={() => setReportIdx(i)}
                    className={cn(
                      'inline-flex h-7 items-center gap-1 rounded-md border px-2 text-[11px] font-medium whitespace-nowrap',
                      reportIdx === i
                        ? 'border-slate-800 bg-slate-800 text-white'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                    )}
                  >
                    <FileText className="h-3 w-3 shrink-0" />
                    {i === 0 ? '현황보고서' : '통계보고서'}
                  </button>
                ))}
              </div>
              {activeReport ? (
                <article className="rounded-md border border-slate-200 bg-white p-3">
                  <header className="mb-2 border-b border-slate-100 pb-2">
                    <h2 className="truncate text-sm font-semibold text-slate-900">{activeReport.title}</h2>
                    <p className="mt-0.5 truncate text-[10px] text-slate-500">
                      {activeReport.zoneLabel} · {activeReport.createdAt}
                    </p>
                    <ul className="mt-1.5 space-y-0.5 text-[11px] text-slate-700">
                      {activeReport.summaryLines.map((line) => (
                        <li key={line} className="truncate" title={line}>
                          · {line}
                        </li>
                      ))}
                    </ul>
                  </header>
                  {activeReport.sections.map((sec) => (
                    <section key={sec.heading} className="mb-2.5 last:mb-0">
                      <h3 className="mb-1 text-[11px] font-semibold whitespace-nowrap text-slate-800">
                        {sec.heading}
                      </h3>
                      <pre className="whitespace-pre-wrap break-words font-sans text-[11px] leading-relaxed text-slate-700">
                        {sec.body}
                      </pre>
                    </section>
                  ))}
                </article>
              ) : null}
            </div>
          </MapSideDetailScroll>
        )}
      </div>
    </div>
  )
}
