'use client'
import { useEffect, useId, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { ChevronDown } from 'lucide-react'
import { cn } from '@/lib/utils'

export type MultiCheckItem = { key: string; label: string }

type Props = {
  /** 앞에 붙는 이름 (예: 처리계통) */
  label: string
  items: readonly MultiCheckItem[]
  /** 고른 값. 비어 있으면 전체 */
  value: ReadonlySet<string>
  onChange: (next: Set<string>) => void
  className?: string
  /** 비활성 — 열리지 않음. disabledHint 는 마우스를 올렸을 때 안내 */
  disabled?: boolean
  disabledHint?: string
}

const LIST_MAX_HEIGHT_PX = 260

/**
 * 체크박스 다중 선택 상자 — 아무것도 안 고르면 '전체'.
 * 목록은 body 포털(상세 하단 탭의 overflow-hidden 에 잘리지 않게), 지도 중첩 모달 계층(map-ui-z-nested).
 * 바깥 클릭·Esc 로 닫힘. 고를 때마다 바로 반영.
 */
export function MultiCheckSelect({
  label,
  items,
  value,
  onChange,
  className,
  disabled = false,
  disabledHint,
}: Props) {
  const listId = useId()
  const btnRef = useRef<HTMLButtonElement>(null)
  const popRef = useRef<HTMLDivElement>(null)
  const [openState, setOpen] = useState(false)
  // 비활성이 되면 열려 있던 목록은 닫힌 것으로 (effect 로 상태를 바꾸지 않고 파생)
  const open = openState && !disabled
  const [pos, setPos] = useState<{ left: number; top: number; width: number; up: boolean } | null>(null)

  const picked = items.filter((it) => value.has(it.key))
  const summary =
    picked.length === 0
      ? '전체'
      : picked.length === 1
        ? picked[0].key
        : `${picked[0].key} 외 ${picked.length - 1}`

  const place = () => {
    const r = btnRef.current?.getBoundingClientRect()
    if (!r) return
    const below = window.innerHeight - r.bottom
    const up = below < LIST_MAX_HEIGHT_PX + 40 && r.top > below
    const width = Math.max(r.width, 200)
    // 머리글 아이콘처럼 오른쪽에 있어도 화면 밖으로 나가지 않게
    const left = Math.max(8, Math.min(r.left, window.innerWidth - width - 8))
    setPos({ left, top: up ? r.top : r.bottom, width, up })
  }
  const toggle = (key: string) => {
    const next = new Set(value)
    if (next.has(key)) next.delete(key)
    else next.add(key)
    // 전부 고르면 '전체'와 같으므로 비움
    onChange(next.size === items.length ? new Set() : next)
  }

  useEffect(() => {
    if (!open) return
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node
      if (popRef.current?.contains(t) || btnRef.current?.contains(t)) return
      setOpen(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false)
        btnRef.current?.focus()
      }
    }
    const onMove = () => place()
    document.addEventListener('pointerdown', onDown, true)
    document.addEventListener('keydown', onKey)
    window.addEventListener('resize', onMove)
    window.addEventListener('scroll', onMove, true)
    return () => {
      document.removeEventListener('pointerdown', onDown, true)
      document.removeEventListener('keydown', onKey)
      window.removeEventListener('resize', onMove)
      window.removeEventListener('scroll', onMove, true)
    }
  }, [open])

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        title={
          disabled && disabledHint
            ? disabledHint
            : `${label}: ${picked.length ? picked.map((p) => p.key).join(', ') : '전체'}`
        }
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        className={cn(
          'flex h-6 min-w-0 cursor-pointer items-center gap-1 rounded border bg-background px-1.5 py-0 text-left text-[11px] leading-none disabled:cursor-not-allowed disabled:bg-muted disabled:opacity-60',
          picked.length ? 'border-primary text-primary' : 'border-border text-foreground',
          className
        )}
        onClick={() => {
          if (disabled) return
          if (open) {
            setOpen(false)
            return
          }
          place()
          setOpen(true)
        }}
      >
        <span className="shrink-0 leading-none text-muted-foreground">{label}</span>
        <span className="min-w-0 flex-1 truncate leading-[1.4] font-medium">{summary}</span>
        <ChevronDown className="h-3 w-3 shrink-0 text-muted-foreground" aria-hidden />
      </button>
      {open && pos
        ? createPortal(
            <div
              ref={popRef}
              id={listId}
              role="listbox"
              aria-multiselectable="true"
              aria-label={label}
              className="map-ui-z-nested pointer-events-auto fixed overflow-auto rounded border border-border bg-background py-0.5 text-[11px] shadow-lg"
              style={{
                left: pos.left,
                width: pos.width,
                maxHeight: LIST_MAX_HEIGHT_PX,
                ...(pos.up ? { bottom: window.innerHeight - pos.top + 2 } : { top: pos.top + 2 }),
              }}
            >
              <label className="flex cursor-pointer items-center gap-1.5 border-b border-border px-2 py-1 hover:bg-primary/5">
                <input
                  type="checkbox"
                  className="h-3.5 w-3.5 cursor-pointer accent-primary"
                  checked={value.size === 0}
                  onChange={() => onChange(new Set())}
                />
                <span className="font-medium">전체</span>
              </label>
              {items.map((it) => (
                <label
                  key={it.key}
                  role="option"
                  aria-selected={value.has(it.key)}
                  className="flex cursor-pointer items-center gap-1.5 px-2 py-1 hover:bg-primary/5"
                  title={it.label}
                >
                  <input
                    type="checkbox"
                    className="h-3.5 w-3.5 cursor-pointer accent-primary"
                    checked={value.has(it.key)}
                    onChange={() => toggle(it.key)}
                  />
                  <span className="min-w-0 flex-1 truncate">{it.label}</span>
                </label>
              ))}
            </div>,
            document.body
          )
        : null}
    </>
  )
}
