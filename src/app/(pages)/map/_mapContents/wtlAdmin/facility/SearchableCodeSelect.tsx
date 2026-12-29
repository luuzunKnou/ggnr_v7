'use client'
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { ChevronDown } from 'lucide-react'
import { cn } from '@/lib/utils'

export type SearchableCodeOption = { value: string; label: string }

type Props = {
  value: string
  onChange: (value: string) => void
  options: readonly SearchableCodeOption[]
  /** 닫혀 있을 때 버튼 모양 — 기본정보 수정 입력칸과 같은 클래스를 넘김 */
  className?: string
  title?: string
  disabled?: boolean
  /** 값 없음 선택지 문구 */
  emptyLabel?: string
}

const LIST_MAX_HEIGHT_PX = 240

/**
 * 코드값 선택 상자 + 검색. 목록에 있는 값만 고를 수 있음(자유 입력 없음).
 * - 열면 검색칸에 포커스, 글자를 치면 한글명·코드 어디든 포함하는 항목만
 * - ↑↓ 이동, Enter 선택, Esc 닫기
 * - 목록은 body 포털 — 상세 표(overflow-hidden)·패널 스크롤에 잘리지 않게, 지도 중첩 모달 계층(map-ui-z-nested)
 */
export function SearchableCodeSelect({
  value,
  onChange,
  options,
  className,
  title,
  disabled = false,
  emptyLabel = '—',
}: Props) {
  const listId = useId()
  const btnRef = useRef<HTMLButtonElement>(null)
  const popRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const listRef = useRef<HTMLUListElement>(null)
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)
  const [pos, setPos] = useState<{ left: number; top: number; width: number; up: boolean } | null>(null)

  const all = useMemo<SearchableCodeOption[]>(
    () => [{ value: '', label: emptyLabel }, ...options],
    [emptyLabel, options]
  )
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return all
    return all.filter((o) => o.value !== '' && (o.label.toLowerCase().includes(q) || o.value.toLowerCase().includes(q)))
  }, [all, query])
  const selectedLabel = all.find((o) => o.value === value)?.label ?? (value || emptyLabel)

  const place = () => {
    const r = btnRef.current?.getBoundingClientRect()
    if (!r) return
    const below = window.innerHeight - r.bottom
    const up = below < LIST_MAX_HEIGHT_PX + 40 && r.top > below
    setPos({ left: r.left, top: up ? r.top : r.bottom, width: Math.max(r.width, 180), up })
  }
  const openList = () => {
    if (disabled) return
    setQuery('')
    setActive(Math.max(0, all.findIndex((o) => o.value === value)))
    place()
    setOpen(true)
  }
  const choose = (v: string) => {
    onChange(v)
    setOpen(false)
    btnRef.current?.focus()
  }

  useLayoutEffect(() => {
    if (open) inputRef.current?.focus()
  }, [open])
  // 바깥 클릭·스크롤·크기 변경 — 닫거나 위치 다시 계산
  useEffect(() => {
    if (!open) return
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node
      if (popRef.current?.contains(t) || btnRef.current?.contains(t)) return
      setOpen(false)
    }
    const onMove = () => place()
    document.addEventListener('pointerdown', onDown, true)
    window.addEventListener('resize', onMove)
    window.addEventListener('scroll', onMove, true)
    return () => {
      document.removeEventListener('pointerdown', onDown, true)
      window.removeEventListener('resize', onMove)
      window.removeEventListener('scroll', onMove, true)
    }
  }, [open])
  // 이동한 항목이 보이게
  useEffect(() => {
    if (!open) return
    const el = listRef.current?.children[active] as HTMLElement | undefined
    el?.scrollIntoView({ block: 'nearest' })
  }, [active, open])

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      setActive((i) => Math.min(filtered.length - 1, i + 1))
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setActive((i) => Math.max(0, i - 1))
    } else if (e.key === 'Enter') {
      e.preventDefault()
      const o = filtered[active]
      if (o) choose(o.value)
    } else if (e.key === 'Escape') {
      e.preventDefault()
      setOpen(false)
      btnRef.current?.focus()
    }
  }

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        title={title ? `${title}: ${selectedLabel}` : selectedLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        disabled={disabled}
        className={cn(className, 'flex cursor-pointer items-center gap-1 text-left disabled:cursor-not-allowed disabled:opacity-60')}
        onClick={() => (open ? setOpen(false) : openList())}
        onKeyDown={(e) => {
          if (!open && (e.key === 'ArrowDown' || e.key === 'Enter' || e.key === ' ')) {
            e.preventDefault()
            openList()
          }
        }}
      >
        <span className="min-w-0 flex-1 truncate">{selectedLabel}</span>
        <ChevronDown className="h-3 w-3 shrink-0 text-muted-foreground" aria-hidden />
      </button>
      {open && pos
        ? createPortal(
            <div
              ref={popRef}
              className="map-ui-z-nested pointer-events-auto fixed overflow-hidden rounded border border-border bg-background text-[11px] shadow-lg"
              style={{
                left: pos.left,
                width: pos.width,
                ...(pos.up ? { bottom: window.innerHeight - pos.top + 2 } : { top: pos.top + 2 }),
              }}
              onKeyDown={onKey}
            >
              <input
                ref={inputRef}
                type="search"
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value)
                  setActive(0)
                }}
                placeholder="검색"
                aria-label={title ? `${title} 검색` : '검색'}
                aria-controls={listId}
                className="h-7 w-full border-b border-border bg-background px-2 text-[11px] outline-none"
              />
              <ul
                ref={listRef}
                id={listId}
                role="listbox"
                className="overflow-auto py-0.5"
                style={{ maxHeight: LIST_MAX_HEIGHT_PX }}
              >
                {filtered.length === 0 ? (
                  <li className="px-2 py-1.5 text-muted-foreground">일치하는 항목이 없습니다.</li>
                ) : (
                  filtered.map((o, i) => (
                    <li
                      key={o.value || '__empty'}
                      role="option"
                      aria-selected={o.value === value}
                      className={cn(
                        'cursor-pointer truncate px-2 py-1',
                        i === active && 'bg-primary/10',
                        o.value === value && 'font-semibold text-primary',
                        o.value === '' && 'text-muted-foreground'
                      )}
                      title={o.label}
                      onPointerEnter={() => setActive(i)}
                      onPointerDown={(e) => {
                        e.preventDefault()
                        choose(o.value)
                      }}
                    >
                      {o.label}
                    </li>
                  ))
                )}
              </ul>
            </div>,
            document.body
          )
        : null}
    </>
  )
}
