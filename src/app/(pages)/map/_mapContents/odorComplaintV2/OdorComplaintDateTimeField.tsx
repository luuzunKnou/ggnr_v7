'use client'

import { useEffect, useId, useRef, useState } from 'react'
import { Calendar } from 'lucide-react'

export function splitDateTimeLocal(v: string): { date: string; time: string } {
  if (!v) return { date: '', time: '' }
  const [date, time = ''] = v.split('T')
  return { date: date ?? '', time: time.slice(0, 5) }
}

export function joinDateTimeLocal(date: string, time: string): string {
  if (!date) return ''
  return `${date}T${time || '00:00'}`
}

export function formatDateTimeLocalLabel(v: string): string {
  const { date, time } = splitDateTimeLocal(v)
  if (!date) return '날짜·시간 선택'
  return time ? `${date} ${time}` : date
}

/**
 * 네이티브 datetime-local 팝업은 OS dark 회색이라 dark_v2와 안 맞음.
 * 관제 드롭다운과 같은 패널 안에서 날짜·시간을 고르게 함.
 */
export function OdorComplaintDateTimeField({
  value,
  onChange,
  title,
}: {
  value: string
  onChange: (value: string) => void
  title?: string
}) {
  const [open, setOpen] = useState(false)
  const rootRef = useRef<HTMLDivElement>(null)
  const listId = useId()
  const { date, time } = splitDateTimeLocal(value)

  useEffect(() => {
    if (!open) return
    const onDoc = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', onDoc)
    return () => document.removeEventListener('mousedown', onDoc)
  }, [open])

  return (
    <div ref={rootRef} className="relative min-w-0 flex-1">
      <button
        type="button"
        title={title}
        aria-label={title}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={listId}
        onClick={() => setOpen((v) => !v)}
        className="standard-detail-input flex h-8 w-full min-w-0 cursor-pointer items-center justify-between gap-1 px-2 text-left text-[12px]"
      >
        <span className="min-w-0 truncate tabular-nums">{formatDateTimeLocalLabel(value)}</span>
        <Calendar className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden />
      </button>
      {open ? (
        <div
          id={listId}
          role="dialog"
          className="absolute left-0 right-0 top-[calc(100%+2px)] z-50 flex flex-col gap-2 overflow-hidden rounded border border-border bg-background p-2 shadow-md"
        >
          <label className="flex flex-col gap-1">
            <span className="text-[11px] text-muted-foreground">날짜</span>
            <input
              type="date"
              value={date}
              onChange={(e) => onChange(joinDateTimeLocal(e.target.value, time))}
              className="odor-complaint-dt-field h-8 w-full cursor-pointer rounded border border-border bg-card px-2 text-[12px] text-foreground outline-none focus:border-primary"
            />
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-[11px] text-muted-foreground">시간</span>
            <input
              type="time"
              value={time}
              onChange={(e) =>
                onChange(
                  joinDateTimeLocal(
                    date || new Date().toISOString().slice(0, 10),
                    e.target.value
                  )
                )
              }
              className="odor-complaint-dt-field h-8 w-full cursor-pointer rounded border border-border bg-card px-2 text-[12px] text-foreground outline-none focus:border-primary"
            />
          </label>
          <div className="flex justify-end border-t border-border pt-1.5">
            <button
              type="button"
              className="cursor-pointer rounded px-2 py-0.5 text-[11px] font-medium text-primary hover:bg-primary/10"
              title="닫기"
              onClick={() => setOpen(false)}
            >
              닫기
            </button>
          </div>
        </div>
      ) : null}
    </div>
  )
}
