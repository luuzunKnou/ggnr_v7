'use client'

import { useEffect, useId, useState } from 'react'
import { createPortal } from 'react-dom'
import { AGED_CRITERIA, AGED_CRITERIA_FOOTNOTES } from './wtlNetworkTypes'

const BOX_WIDTH = 250
/** 화면 아래에서 잘리지 않게 위치를 잡는 어림 높이 */
const BOX_HEIGHT = 220
const GAP = 18
const MARGIN = 8

type NotePos = { left: number; top: number; fromX: number; fromY: number; toX: number }

/** Excel 셀 메모처럼 — 제목 칸 모서리의 파란 세모, 올리면 경년관 판정 기준 표시. 부모 칸은 positioned 여야 함 */
export function AgedCriteriaNote({ domain }: { domain: 'wtl' | 'swl' }) {
  const [pos, setPos] = useState<NotePos | null>(null)
  const noteId = useId()
  const { title, rows } = AGED_CRITERIA[domain]
  const open = pos != null

  const show = (el: HTMLElement) => {
    const rect = el.getBoundingClientRect()
    /** 오른쪽 공간이 부족하면 왼쪽으로 뒤집는다 */
    const flip = rect.right + GAP + BOX_WIDTH > window.innerWidth - MARGIN
    const left = flip ? Math.max(MARGIN, rect.left - GAP - BOX_WIDTH) : rect.right + GAP
    const top = Math.max(MARGIN, Math.min(rect.top - 10, window.innerHeight - MARGIN - BOX_HEIGHT))
    setPos({ left, top, fromX: rect.right, fromY: rect.top, toX: flip ? left + BOX_WIDTH : left })
  }
  const hide = () => setPos(null)

  useEffect(() => {
    if (!open) return
    const close = () => setPos(null)
    window.addEventListener('scroll', close, true)
    return () => window.removeEventListener('scroll', close, true)
  }, [open])

  return (
    <>
      <span
        tabIndex={0}
        className="absolute inset-0 cursor-help"
        aria-label={title}
        aria-describedby={open ? noteId : undefined}
        onMouseEnter={(e) => show(e.currentTarget)}
        onMouseLeave={hide}
        onFocus={(e) => show(e.currentTarget)}
        onBlur={hide}
      >
        <span
          aria-hidden
          className="absolute right-0 top-0 border-l-8 border-t-8 border-l-transparent border-t-blue-600 dark:border-t-blue-400"
        />
      </span>
      {pos
        ? createPortal(
            <div className="pointer-events-none fixed inset-0 z-90">
              <svg className="absolute inset-0 h-full w-full text-neutral-500 dark:text-neutral-400">
                <line
                  x1={pos.fromX}
                  y1={pos.fromY}
                  x2={pos.toX}
                  y2={pos.top}
                  stroke="currentColor"
                  strokeWidth={1}
                />
              </svg>
              <div
                id={noteId}
                role="tooltip"
                className="absolute border border-neutral-500 bg-yellow-50 p-2 text-left text-[11px] leading-4 text-neutral-900 shadow-md dark:border-neutral-400 dark:bg-neutral-800 dark:text-neutral-100"
                style={{ left: pos.left, top: pos.top, width: BOX_WIDTH }}
              >
                <p className="mb-1 font-semibold">{title}</p>
                <dl className="grid grid-cols-[auto_1fr] gap-x-2">
                  {rows.map(([years, kind]) => (
                    <div key={kind} className="contents">
                      <dt className="tabular-nums">{years}년</dt>
                      <dd>{kind}</dd>
                    </div>
                  ))}
                </dl>
                <p className="mt-1.5 text-neutral-600 dark:text-neutral-300">
                  {AGED_CRITERIA_FOOTNOTES.map((line) => (
                    <span key={line} className="block">
                      {line}
                    </span>
                  ))}
                </p>
              </div>
            </div>,
            document.body
          )
        : null}
    </>
  )
}
