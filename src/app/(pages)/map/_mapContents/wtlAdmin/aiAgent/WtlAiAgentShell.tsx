'use client'

import { useEffect, useRef, useState } from 'react'
import { FileText, Send, X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { MapSideListPanel } from '../../../_mapComponents/MapSideListPanel'
import { WtlAiAgentReportModal, type WtlAiAgentReport } from './WtlAiAgentReportModal'

const SIDEBAR_WIDTH = 65
const MIN_WIDTH = 360
const MAX_WIDTH = 4000

export type WtlAiAgentSample = { id: string; chip: string; question: string; answer: string }

const SAMPLES: WtlAiAgentSample[] = [
  {
    id: 'nagok',
    chip: '나곡리 민원 공사',
    question: '경상북도 울진군 북면 나곡리 36-3에서 누수 민원이 접수됐습니다. 근처에서 언제 공사했는지 알려 주세요.',
    answer:
      '나곡리 36-3 반경 50m 공사대장을 보면, 가장 최근 공사는 2024-11-18 착공·2025-03-06 준공된 «북면 나곡 배수관 노후교체»입니다. 대상은 나곡간선 D100 DCIP 42m이고, 관망 반영은 2025-03-12에 끝났습니다. 그 이전은 2019-06-21 급수관 인입(D20, 8m)입니다. 민원 지점은 2025년 교체 구간 끝점에서 약 18m 떨어져 있어, 교체 이음과 남아 있는 D80 경계부터 확인하는 것이 맞습니다.',
  },
  {
    id: 'uljin50',
    chip: '울진읍 50mm 이하',
    question: '울진읍 관망 가운데 구경 50mm 이하 관로는 총 몇 미터인가요?',
    answer:
      '울진읍 배수·급수관 중 구경 50mm 이하는 총 18,640m입니다. 구경별로는 D50 12,480m, D40 3,210m, D25 이하 2,950m입니다. 이 중 1996년 이전 매설이 6,420m(34%)이고, 재질은 PE 9,100m, 아연도강관 4,860m, 기타 4,680m입니다. 누수와 재질을 같이 보면 아연도강관 4,860m를 교체 우선으로 두는 것이 타당합니다.',
  },
  {
    id: 'jukbyeon',
    chip: '죽변 단수 밸브',
    question: '죽변면 죽변리 해안로 120 앞에서 누수가 납니다. 단수하려면 어느 밸브를 잠가야 하나요?',
    answer:
      '해당 지점은 죽변 2블록 배수본관 D150에서 분기된 D80 지선입니다. 격리에 필요한 제수변은 V-314(해안로 118 전면, 상류)와 V-318(죽변리 마을회관 앞, 하류)입니다. 두 밸브를 닫으면 영향 수용가는 46세대, 단수 연장은 약 210m입니다. V-314는 2023-08-02 이후 조작 이력이 없으니, 현장에서 개도를 확인한 뒤 폐쇄하는 순서가 안전합니다.',
  },
  {
    id: 'hupo',
    chip: '후포 반복 누수',
    question: '후포면 배수관 중에서 매설 30년이 넘고, 최근 5년 누수가 2회 이상인 구간을 골라 주세요.',
    answer:
      '조건에 맞는 구간은 3곳, 연장 합계 1,860m입니다. 후포리 중앙길 D100 CIP 1988년 매설 740m(누수 2022-04, 2024-11), 금음리 마을안길 D80 아연도강관 1991년 620m(누수 2021-09, 2023-07, 2025-02), 삼율리 입구 D80 DCIP 1994년 500m(누수 2023-01, 2025-06)입니다. 반복 횟수와 재질을 보면 금음리 620m를 올해 교체 1순위로 보는 것이 맞습니다.',
  },
  {
    id: 'giseong',
    chip: '기성 유수율',
    question: '기성면 급수블록의 지난달 유수율이 떨어진 이유를 관로 쪽으로 설명해 주세요.',
    answer:
      '기성 1블록 10월 유수율은 71.2%로, 9월 79.6%보다 8.4%p 낮습니다. 같은 기간 야간최소유량은 11.4㎥/h에서 18.7㎥/h로 늘었고, 유입량(일 1,240㎥)은 유지된 채 유수수량만 줄었습니다. 10월 누수 복구는 기성리 D50 1건(10-14, 6m)뿐입니다. 미복구 누수 또는 미검침 가능성이 크고, 블록 경계 밸브 V-502의 10-09 이후 개방 여부를 확인한 뒤 기성리 구시가지 D50 구간부터 야간 탐사를 넣는 것을 권합니다.',
  },
]

type ChatRole = 'user' | 'agent'

type ChatMessage = {
  id: string
  role: ChatRole
  text: string
}

const FALLBACK_ANSWER =
  '위에 넣어 둔 다섯 질문 밖의 문의입니다. 주소, 읍면, 구경, 블록을 지정하면 공사대장·관망 연장·밸브 격리 순서로 같은 형식의 답을 낼 수 있습니다. 지금은 예시 답변만 연결되어 있습니다.'

function sampleMessages(samples: WtlAiAgentSample[]): ChatMessage[] {
  return samples.flatMap((sample) => [
    { id: `${sample.id}-q`, role: 'user' as const, text: sample.question },
    { id: `${sample.id}-a`, role: 'agent' as const, text: sample.answer },
  ])
}

type Props = {
  leftOffsetPx: number
  onTotalWidthChange: (width: number) => void
  onClose: () => void
  /** 하수행정 등 다른 시스템 예시 (없으면 상수) */
  samples?: WtlAiAgentSample[]
  fallbackAnswer?: string
  placeholder?: string
  reports?: Record<string, WtlAiAgentReport>
}

function halfContentWidth(): number {
  const content = Math.max(0, window.innerWidth - SIDEBAR_WIDTH)
  return Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, Math.round(content / 2)))
}

export function WtlAiAgentShell({
  leftOffsetPx,
  onTotalWidthChange,
  onClose,
  samples = SAMPLES,
  fallbackAnswer = FALLBACK_ANSWER,
  placeholder = '상수도 업무를 물어보세요',
  reports,
}: Props) {
  const [width, setWidth] = useState(720)
  const [draft, setDraft] = useState('')
  const [messages, setMessages] = useState<ChatMessage[]>(() => sampleMessages(samples))
  const [reportId, setReportId] = useState<string | null>(null)
  const nextId = useRef(1)
  const bottomRef = useRef<HTMLDivElement>(null)
  const stickToBottom = useRef(false)

  useEffect(() => {
    const apply = () => setWidth(halfContentWidth())
    apply()
    window.addEventListener('resize', apply)
    return () => window.removeEventListener('resize', apply)
  }, [])

  useEffect(() => {
    onTotalWidthChange(width)
  }, [onTotalWidthChange, width])

  useEffect(() => {
    return () => onTotalWidthChange(0)
  }, [onTotalWidthChange])

  useEffect(() => {
    if (!stickToBottom.current) return
    bottomRef.current?.scrollIntoView({ block: 'end' })
  }, [messages])

  const showSample = (sampleId: string) => {
    const node = document.getElementById(`wtl-ai-${sampleId}-q`)
    node?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  const send = (raw: string) => {
    const text = raw.trim()
    if (!text) return
    stickToBottom.current = true
    const userId = `u-${nextId.current++}`
    const agentId = `a-${nextId.current++}`
    setMessages((prev) => [
      ...prev,
      { id: userId, role: 'user', text },
      {
        id: agentId,
        role: 'agent',
        text: fallbackAnswer,
      },
    ])
    setDraft('')
  }

  return (
    <div className="pointer-events-auto shrink-0">
      <MapSideListPanel
        width={width}
        minWidth={MIN_WIDTH}
        maxWidth={MAX_WIDTH}
        leftOffsetPx={leftOffsetPx}
        onWidthChange={setWidth}
      >
        <div className="flex h-full min-h-0 flex-col bg-white">
          <div className="flex shrink-0 items-center justify-between gap-2 border-b border-slate-200 px-3 py-2.5">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h2 className="text-sm font-semibold text-slate-800">AI Agent</h2>
                <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-medium text-slate-500">
                  시안
                </span>
              </div>
              <p className="mt-0.5 truncate text-[11px] text-slate-500">질문 영역 · 오른쪽은 지도</p>
            </div>
            <button
              type="button"
              className="rounded p-1 text-slate-500 hover:bg-slate-100 hover:text-slate-800"
              aria-label="닫기"
              onClick={onClose}
            >
              <X className="h-4 w-4" aria-hidden />
            </button>
          </div>

          <div className="flex shrink-0 flex-wrap gap-1.5 border-b border-slate-100 px-3 py-2">
            {samples.map((sample) => (
              <button
                key={sample.id}
                type="button"
                onClick={() => showSample(sample.id)}
                className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] text-slate-700 hover:bg-slate-100"
              >
                {sample.chip}
              </button>
            ))}
          </div>

          <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-3 py-3">
            {messages.map((message) => (
              <div
                key={message.id}
                id={`wtl-ai-${message.id}`}
                className={cn('flex', message.role === 'user' ? 'justify-end' : 'justify-start')}
              >
                <div
                  className={cn(
                    'max-w-[92%] rounded-lg px-3 py-2 text-xs leading-5',
                    message.role === 'user'
                      ? 'bg-primary text-white'
                      : 'bg-slate-100 text-slate-800'
                  )}
                >
                  <p className="whitespace-pre-wrap">{message.text}</p>
                  {message.role === 'agent' && message.id.endsWith('-a') ? (
                    <button
                      type="button"
                      onClick={() => setReportId(message.id.slice(0, -2))}
                      className="mt-2 inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2 py-0.5 text-[11px] font-medium text-slate-700 hover:bg-slate-50"
                    >
                      <FileText className="h-3 w-3" aria-hidden />
                      보고서
                    </button>
                  ) : null}
                </div>
              </div>
            ))}
            <div ref={bottomRef} />
          </div>

          <form
            className="flex shrink-0 items-center gap-2 border-t border-slate-200 p-3"
            onSubmit={(event) => {
              event.preventDefault()
              send(draft)
            }}
          >
            <textarea
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter' && !event.shiftKey) {
                  event.preventDefault()
                  send(draft)
                }
              }}
              rows={1}
              placeholder={placeholder}
              className="box-border h-9 min-h-9 flex-1 resize-none overflow-hidden rounded-md border border-slate-200 px-2.5 py-0 text-xs leading-[34px] text-slate-800 outline-none focus:border-slate-400"
            />
            <button
              type="submit"
              className="inline-flex h-9 shrink-0 items-center gap-1 rounded border border-primary bg-primary px-3 text-xs font-medium text-white hover:bg-primary/90"
            >
              <Send className="h-3.5 w-3.5" aria-hidden />
              보내기
            </button>
          </form>
        </div>
      </MapSideListPanel>
      <WtlAiAgentReportModal
        sampleId={reportId}
        reports={reports}
        onClose={() => setReportId(null)}
      />
    </div>
  )
}
