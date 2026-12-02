'use client'

import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { DismissableLayerBranch } from '@radix-ui/react-dismissable-layer'
import { cn } from '@/lib/utils'

type Props = {
  value: string
  onChange: (value: string) => void
  options: string[]
  placeholder?: string
  'aria-label'?: string
  /** 유효성 실패 시 포커스용 */
  dataField?: string
  autoFocus?: boolean
  className?: string
  /**
   * 포털 목록 z-index. Dialog·플로팅(예: nestedDialog 10100) 안에서 쓸 때
   * 모달보다 커야 옵션이 가려지지 않는다. 기본 200.
   */
  listZIndex?: number
}

/**
 * 포커스 시 기존 값을 select처럼 전체 표시, 입력 시 자동완성 필터.
 * 목록에 없는 값은 그대로 두고, 저장 후 options(명단 파생)에 반영된다.
 *
 * body 포털 목록은 Radix Dialog(modal) 아래서:
 * - body pointer-events:none → 목록에 pointer-events:auto 필요
 * - DismissableLayerBranch → 옵션 클릭이 Dialog 바깥 클릭으로 닫히지 않게
 * - RemoveScroll → 휠을 목록 scrollTop으로 직접 반영
 */
export function VillagePatrolSuggestInput({
  value,
  onChange,
  options,
  placeholder,
  'aria-label': ariaLabel,
  dataField,
  autoFocus,
  className,
  listZIndex = 200,
}: Props) {
  const listId = useId()
  const inputRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLUListElement | null>(null)
  const wheelCleanupRef = useRef<(() => void) | null>(null)
  const [open, setOpen] = useState(false)
  const [mode, setMode] = useState<'all' | 'filter'>('all')
  const [hi, setHi] = useState(0)
  const [box, setBox] = useState<{ top: number; left: number; width: number } | null>(null)

  const suggestions = useMemo(() => {
    if (mode === 'all') return options
    const q = value.trim().toLowerCase()
    if (!q) return options
    return options.filter((o) => o.toLowerCase().includes(q))
  }, [mode, options, value])

  const updateBox = () => {
    const el = inputRef.current
    if (!el) return
    const r = el.getBoundingClientRect()
    setBox({ top: r.bottom + 2, left: r.left, width: Math.max(r.width, 120) })
  }

  /** Dialog RemoveScroll이 body 포털 휠을 막으므로 마운트 시점에 직접 scrollTop 반영 */
  const attachListWheel = useCallback((el: HTMLUListElement | null) => {
    wheelCleanupRef.current?.()
    wheelCleanupRef.current = null
    listRef.current = el
    if (!el) return

    const onWheel = (e: WheelEvent) => {
      if (el.scrollHeight <= el.clientHeight) return
      e.preventDefault()
      e.stopPropagation()
      el.scrollTop += e.deltaY
    }
    // capture + non-passive: RemoveScroll(document bubble)보다 먼저 스크롤 적용
    el.addEventListener('wheel', onWheel, { passive: false, capture: true })
    wheelCleanupRef.current = () => {
      el.removeEventListener('wheel', onWheel, { capture: true })
    }
  }, [])

  useLayoutEffect(() => {
    if (!open) return
    updateBox()
  }, [open, suggestions.length])

  useEffect(() => {
    if (!open) return
    const onScroll = (e: Event) => {
      if (listRef.current && e.target instanceof Node && listRef.current.contains(e.target)) {
        return
      }
      updateBox()
    }
    window.addEventListener('scroll', onScroll, true)
    window.addEventListener('resize', onScroll)
    return () => {
      window.removeEventListener('scroll', onScroll, true)
      window.removeEventListener('resize', onScroll)
    }
  }, [open])

  useEffect(() => {
    if (!open) return
    const onDoc = (e: MouseEvent) => {
      const t = e.target as Node
      if (inputRef.current?.contains(t) || listRef.current?.contains(t)) return
      setOpen(false)
    }
    document.addEventListener('mousedown', onDoc)
    return () => document.removeEventListener('mousedown', onDoc)
  }, [open])

  useEffect(() => {
    setHi(0)
  }, [suggestions, open])

  useEffect(() => {
    if (open) return
    attachListWheel(null)
  }, [open, attachListWheel])

  useEffect(() => {
    return () => {
      wheelCleanupRef.current?.()
      wheelCleanupRef.current = null
    }
  }, [])

  const pick = (v: string) => {
    onChange(v)
    setOpen(false)
    setMode('all')
  }

  return (
    <>
      <input
        ref={inputRef}
        value={value}
        autoFocus={autoFocus}
        placeholder={placeholder}
        aria-label={ariaLabel}
        data-vp-field={dataField}
        aria-autocomplete="list"
        aria-expanded={open}
        aria-controls={listId}
        role="combobox"
        className={cn(className)}
        onFocus={() => {
          setMode('all')
          setOpen(true)
        }}
        onBlur={() => {
          // Tab·다른 칸 이동 시 목록 닫기. 목록 클릭은 mousedown preventDefault로 blur 전에 pick됨
          window.setTimeout(() => {
            if (inputRef.current === document.activeElement) return
            if (listRef.current?.contains(document.activeElement)) return
            setOpen(false)
          }, 0)
        }}
        onChange={(e) => {
          onChange(e.target.value)
          setMode('filter')
          setOpen(true)
        }}
        onKeyDown={(e) => {
          if (e.key === 'Tab') {
            setOpen(false)
            return
          }
          if (!open && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
            setMode('all')
            setOpen(true)
            e.preventDefault()
            return
          }
          if (!open) return
          if (e.key === 'Escape') {
            setOpen(false)
            e.preventDefault()
            return
          }
          if (e.key === 'ArrowDown') {
            setHi((i) => Math.min(i + 1, Math.max(0, suggestions.length - 1)))
            e.preventDefault()
            return
          }
          if (e.key === 'ArrowUp') {
            setHi((i) => Math.max(i - 1, 0))
            e.preventDefault()
            return
          }
          if (e.key === 'Enter' && suggestions[hi]) {
            pick(suggestions[hi])
            e.preventDefault()
          }
        }}
      />
      {open && box && typeof document !== 'undefined'
        ? createPortal(
            <DismissableLayerBranch asChild>
              <ul
                ref={attachListWheel}
                id={listId}
                role="listbox"
                data-vp-suggest-list=""
                className="pointer-events-auto fixed max-h-48 min-w-max overflow-auto overscroll-contain rounded-md border border-border bg-popover py-1 text-xs text-popover-foreground shadow-md scrollbar-thin"
                style={{
                  top: box.top,
                  left: box.left,
                  width: 'auto',
                  minWidth: box.width,
                  zIndex: listZIndex,
                }}
              >
                {suggestions.length === 0 ? (
                  <li className="whitespace-nowrap bg-chart-4/15 px-2.5 py-1.5 text-[11px] font-semibold text-chart-4">
                    {value.trim() ? '새 값으로 저장됩니다' : '등록된 값 없음'}
                  </li>
                ) : (
                  suggestions.map((opt, i) => (
                    <li
                      key={`${opt}-${i}`}
                      role="option"
                      aria-selected={i === hi}
                      className={cn(
                        'cursor-pointer truncate px-2.5 py-1.5 text-foreground',
                        i === hi ? 'bg-muted text-foreground' : 'hover:bg-muted/50'
                      )}
                      onMouseEnter={() => setHi(i)}
                      onPointerDown={(e) => {
                        // Dialog 바깥 포인터 차단·blur보다 먼저 선택 반영
                        e.preventDefault()
                        e.stopPropagation()
                        pick(opt)
                      }}
                    >
                      {opt}
                    </li>
                  ))
                )}
              </ul>
            </DismissableLayerBranch>,
            document.body
          )
        : null}
    </>
  )
}
