'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { cn } from '@/lib/utils'
import { Button } from '@/app/shadcnComponents/ui/button'

type ReportTable = {
  columns: string[]
  rows: string[][]
}

type ReportSection = {
  id: string
  group: string
  title: string
  note?: string
  table: ReportTable
}

export type WtlAiAgentReport = AgentReport

type AgentReport = {
  title: string
  subtitle: string
  sections: ReportSection[]
}

const TH = 'border border-border bg-muted px-2 py-1 text-left text-xs font-medium whitespace-nowrap'
const TD = 'border border-border px-2 py-1 text-xs whitespace-nowrap'

const REPORTS: Record<string, AgentReport> = {
  nagok: {
    title: '○ 민원 인근 공사 보고서',
    subtitle: '경상북도 울진군 북면 나곡리 36-3 · 반경 50m',
    sections: [
      {
        id: 'nagok-case',
        group: '민원',
        title: '접수 내용',
        note: '주소 기준 반경 50m를 공사대장과 대조했습니다.',
        table: {
          columns: ['항목', '내용'],
          rows: [
            ['유형', '누수'],
            ['주소', '북면 나곡리 36-3'],
            ['조회 반경', '50m'],
            ['인근 공사', '2건'],
          ],
        },
      },
      {
        id: 'nagok-works',
        group: '공사',
        title: '인근 공사대장',
        table: {
          columns: ['공사명', '구분', '착공', '준공', '연장'],
          rows: [
            ['북면 나곡 배수관 노후교체', '개량', '2024-11-18', '2025-03-06', '42m'],
            ['나곡리 급수관 인입', '급수', '2019-06-14', '2019-06-21', '8m'],
          ],
        },
      },
      {
        id: 'nagok-pipe',
        group: '공사',
        title: '관망 반영',
        note: '민원 지점은 2025년 교체 구간 끝점에서 약 18m입니다.',
        table: {
          columns: ['구간', '구경', '재질', '반영일', '비고'],
          rows: [
            ['나곡간선', 'D100', 'DCIP', '2025-03-12', '준공 관로'],
            ['잔존 지선', 'D80', '주철', '—', '교체 경계'],
          ],
        },
      },
      {
        id: 'nagok-check',
        group: '판단',
        title: '확인 순서',
        table: {
          columns: ['순서', '확인', '이유'],
          rows: [
            ['1', '교체 이음', '준공 후 3개월, 끝점과 18m'],
            ['2', 'D80 잔존 경계', '교체에서 빠진 구간'],
            ['3', '2019년 인입 8m', '급수 분기, 본관 누수와 구분'],
          ],
        },
      },
    ],
  },
  uljin50: {
    title: '○ 소구경 관로 연장 보고서',
    subtitle: '울진읍 · 배수·급수관 · 구경 50mm 이하',
    sections: [
      {
        id: 'uljin-sum',
        group: '집계',
        title: '구경별 연장',
        note: '합계 18,640m. 1996년 이전 매설 6,420m(34%).',
        table: {
          columns: ['구경', '연장', '비율'],
          rows: [
            ['D50', '12,480m', '67%'],
            ['D40', '3,210m', '17%'],
            ['D25 이하', '2,950m', '16%'],
            ['합계', '18,640m', '100%'],
          ],
        },
      },
      {
        id: 'uljin-mat',
        group: '집계',
        title: '재질별 연장',
        table: {
          columns: ['재질', '연장', '교체'],
          rows: [
            ['PE', '9,100m', '관찰'],
            ['아연도강관', '4,860m', '우선'],
            ['기타', '4,680m', '관찰'],
          ],
        },
      },
      {
        id: 'uljin-old',
        group: '판단',
        title: '노후 비중',
        table: {
          columns: ['구분', '연장', '비율'],
          rows: [
            ['1996년 이전', '6,420m', '34%'],
            ['1996년 이후', '12,220m', '66%'],
          ],
        },
      },
    ],
  },
  jukbyeon: {
    title: '○ 단수 밸브 보고서',
    subtitle: '죽변면 죽변리 해안로 120 · 죽변 2블록',
    sections: [
      {
        id: 'juk-point',
        group: '위치',
        title: '누수 지점',
        table: {
          columns: ['항목', '내용'],
          rows: [
            ['주소', '죽변리 해안로 120 앞'],
            ['블록', '죽변 2블록'],
            ['본관', 'D150'],
            ['지선', 'D80'],
          ],
        },
      },
      {
        id: 'juk-valve',
        group: '밸브',
        title: '폐쇄 제수변',
        note: 'V-314는 2023-08-02 이후 조작 이력이 없습니다.',
        table: {
          columns: ['밸브', '위치', '역할', '최근 조작'],
          rows: [
            ['V-314', '해안로 118 전면', '상류', '2023-08-02'],
            ['V-318', '마을회관 앞', '하류', '2025-06-11'],
          ],
        },
      },
      {
        id: 'juk-impact',
        group: '영향',
        title: '단수 범위',
        table: {
          columns: ['항목', '수량'],
          rows: [
            ['폐쇄 밸브', '2개'],
            ['영향 세대', '46세대'],
            ['단수 연장', '210m'],
          ],
        },
      },
    ],
  },
  hupo: {
    title: '○ 반복 누수 구간 보고서',
    subtitle: '후포면 · 매설 30년 이상 · 최근 5년 누수 2회 이상',
    sections: [
      {
        id: 'hupo-cond',
        group: '조건',
        title: '선정 기준',
        table: {
          columns: ['항목', '기준', '결과'],
          rows: [
            ['매설', '1996년 이전', '3구간'],
            ['누수', '2021년 이후 2회 이상', '3구간'],
            ['연장 합계', '—', '1,860m'],
          ],
        },
      },
      {
        id: 'hupo-list',
        group: '구간',
        title: '대상 구간',
        table: {
          columns: ['구간', '구경', '재질', '매설', '연장', '누수'],
          rows: [
            ['후포리 중앙길', 'D100', 'CIP', '1988', '740m', '2022-04, 2024-11'],
            ['금음리 마을안길', 'D80', '아연도강관', '1991', '620m', '2021-09, 2023-07, 2025-02'],
            ['삼율리 입구', 'D80', 'DCIP', '1994', '500m', '2023-01, 2025-06'],
          ],
        },
      },
      {
        id: 'hupo-rank',
        group: '판단',
        title: '교체 우선',
        note: '횟수와 재질을 보면 금음리 620m가 1순위입니다.',
        table: {
          columns: ['순위', '구간', '연장', '사유'],
          rows: [
            ['1', '금음리 마을안길', '620m', '3회, 아연도강관'],
            ['2', '후포리 중앙길', '740m', '2회, CIP'],
            ['3', '삼율리 입구', '500m', '2회, DCIP'],
          ],
        },
      },
    ],
  },
  giseong: {
    title: '○ 유수율 변동 보고서',
    subtitle: '기성 1블록 · 2026년 10월',
    sections: [
      {
        id: 'gi-rate',
        group: '수량',
        title: '유수율',
        table: {
          columns: ['항목', '9월', '10월', '차이'],
          rows: [
            ['유수율', '79.6%', '71.2%', '-8.4%p'],
            ['야간최소유량', '11.4㎥/h', '18.7㎥/h', '+7.3'],
            ['유입량', '1,240㎥/일', '1,240㎥/일', '변동 없음'],
          ],
        },
      },
      {
        id: 'gi-leak',
        group: '관로',
        title: '10월 누수·밸브',
        table: {
          columns: ['구분', '위치', '내용', '일자'],
          rows: [
            ['복구', '기성리', 'D50, 6m', '10-14'],
            ['경계 밸브', 'V-502', '개방 여부 확인', '10-09 이후'],
          ],
        },
      },
      {
        id: 'gi-next',
        group: '판단',
        title: '조사 순서',
        note: '유입은 유지되고 유수수량만 줄었습니다.',
        table: {
          columns: ['순서', '대상', '이유'],
          rows: [
            ['1', 'V-502 개도', '10-09 이후 기록 없음'],
            ['2', '기성리 구시가지 D50', '야간유량 증가'],
            ['3', '미검침 수용가', '유수수량만 감소'],
          ],
        },
      },
    ],
  },
}

type Props = {
  sampleId: string | null
  onClose: () => void
  /** 다른 시스템 보고서 (없으면 상수) */
  reports?: Record<string, AgentReport>
}

export function WtlAiAgentReportModal({ sampleId, onClose, reports }: Props) {
  const report = sampleId ? (reports ?? REPORTS)[sampleId] ?? null : null
  const sections = report?.sections ?? []
  const [activeId, setActiveId] = useState<string | null>(sections[0]?.id ?? null)
  const scrollRef = useRef<HTMLDivElement>(null)

  const groups = useMemo(() => {
    const order: string[] = []
    for (const section of sections) {
      if (!order.includes(section.group)) order.push(section.group)
    }
    return order.map((title) => ({
      title,
      items: sections.filter((section) => section.group === title),
    }))
  }, [sections])

  useEffect(() => {
    if (!report) return
    setActiveId(report.sections[0]?.id ?? null)
    scrollRef.current?.scrollTo({ top: 0 })
  }, [report])

  useEffect(() => {
    if (!report) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [report, onClose])

  const scrollTo = (id: string) => {
    const root = scrollRef.current
    const node = root?.querySelector<HTMLElement>(`[data-section-id="${id}"]`)
    if (!root || !node) return
    setActiveId(id)
    const top = node.getBoundingClientRect().top - root.getBoundingClientRect().top + root.scrollTop
    root.scrollTo({ top: Math.max(0, top - 12), behavior: 'smooth' })
  }

  if (!report || typeof document === 'undefined') return null

  return createPortal(
    <div className="pointer-events-none fixed inset-0 z-[1400]">
      <div className="pointer-events-auto absolute inset-0 bg-black/50" onClick={onClose} />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="wtl-ai-report-title"
        className="bg-background pointer-events-auto fixed top-1/2 left-1/2 flex min-h-0 -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-[5px] border border-border shadow-xl outline-none"
        style={{
          width: 'min(1100px, calc(100vw - 2rem))',
          height: 'min(720px, 85vh)',
        }}
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-border bg-muted/50 px-4 py-3">
          <div className="min-w-0 flex-1">
            <h2 id="wtl-ai-report-title" className="text-base font-semibold text-foreground">
              {report.title}
            </h2>
            <p className="mt-0.5 truncate text-xs text-muted-foreground">
              [ {report.subtitle} ] · 항목 {sections.length}
            </p>
          </div>
          <Button type="button" variant="outline" size="sm" onClick={onClose}>
            닫기
          </Button>
        </div>

        <div className="flex min-h-0 flex-1 overflow-hidden">
          <nav className="min-h-0 w-[200px] shrink-0 overflow-y-auto border-r border-border bg-background px-3 py-3">
            <p className="mb-2 text-xs font-semibold text-foreground">목차</p>
            <div className="space-y-3">
              {groups.map((group) => (
                <div key={group.title}>
                  <button
                    type="button"
                    onClick={() => scrollTo(group.items[0].id)}
                    className={cn(
                      'text-left text-xs font-semibold',
                      group.items.some((item) => item.id === activeId)
                        ? 'text-primary'
                        : 'text-foreground hover:text-primary'
                    )}
                  >
                    · {group.title}
                  </button>
                  <ul className="ml-1.5 mt-1 space-y-0.5 border-l border-border">
                    {group.items.map((item) => {
                      const active = item.id === activeId
                      return (
                        <li key={item.id}>
                          <button
                            type="button"
                            onClick={() => scrollTo(item.id)}
                            className={cn(
                              'block w-full py-1 pr-1 text-left text-xs leading-snug',
                              active
                                ? 'rounded-r-sm bg-primary/[0.11] pl-2.5 font-medium text-foreground'
                                : 'rounded-sm pl-2.5 text-muted-foreground hover:bg-primary/5 hover:text-foreground'
                            )}
                          >
                            {item.title}
                          </button>
                        </li>
                      )
                    })}
                  </ul>
                </div>
              ))}
            </div>
          </nav>

          <div ref={scrollRef} className="min-h-0 min-w-0 flex-1 overflow-auto">
            {sections.map((section) => (
              <section key={section.id} data-section-id={section.id} className="px-4 pt-3 pb-6">
                <div className="mb-2 border-b border-border pb-1.5">
                  <h3 className="text-sm font-bold text-foreground">{section.title}</h3>
                  {section.note ? (
                    <p className="mt-1 text-[11px] leading-snug text-muted-foreground">{section.note}</p>
                  ) : null}
                </div>
                <div className="w-full overflow-x-auto">
                  <table className="w-full border-collapse text-xs">
                    <thead>
                      <tr>
                        {section.table.columns.map((column) => (
                          <th key={column} className={TH}>
                            {column}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {section.table.rows.map((row, index) => (
                        <tr key={`${section.id}-${index}`}>
                          {row.map((cell, cellIndex) => (
                            <td key={`${section.id}-${index}-${cellIndex}`} className={TD}>
                              {cell}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            ))}
          </div>
        </div>
      </div>
    </div>,
    document.body
  )
}
