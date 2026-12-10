'use client'

import type { MouseEvent, ReactNode } from 'react'
import { cn } from '@/lib/utils'

/** 지하수 개발허가형 — 하단선만으로 이어진 카드 목록 */
export function MapAttachedList({ children, className }: { children: ReactNode; className?: string }) {
  return <ul className={cn('flex w-full flex-col', className)}>{children}</ul>
}

type MapAttachedListItemProps = {
  selected?: boolean
  onClick?: () => void
  onContextMenu?: (e: MouseEvent<HTMLButtonElement>) => void
  /** 상단 왼쪽(기간·코드 등) */
  meta?: ReactNode
  /** 상단 오른쪽(상태 뱃지 등) */
  badge?: ReactNode
  title: ReactNode
  subtitle?: ReactNode
  titleTitle?: string
  subtitleTitle?: string
  className?: string
}

export function MapAttachedListItem({
  selected,
  onClick,
  onContextMenu,
  meta,
  badge,
  title,
  subtitle,
  titleTitle,
  subtitleTitle,
  className,
}: MapAttachedListItemProps) {
  const showTop = meta != null || badge != null

  return (
    <li className="shrink-0">
      <button
        type="button"
        onClick={onClick}
        onContextMenu={onContextMenu}
        className={cn(
          // Figma 공간누리 v6 «촬영 알림» 카드 — 하단선만 이어진 목록행
          'flex w-full flex-col gap-[6px] border-b border-[#e3e3e3] bg-white p-[10px] text-left transition-colors hover:bg-[#fafafa] dark:border-border dark:bg-background dark:hover:bg-muted/40',
          selected && 'bg-slate-100 hover:bg-slate-100 dark:bg-muted dark:hover:bg-muted',
          className
        )}
      >
        {showTop ? (
          <div className="flex w-full items-center justify-between gap-2">
            <span className="min-w-0 truncate">
              {meta == null || typeof meta === 'string' || typeof meta === 'number' ? (
                <span className="text-[12px] tabular-nums text-[#b3b3b3]">{meta ?? '—'}</span>
              ) : (
                meta
              )}
            </span>
            {badge != null ? <span className="shrink-0">{badge}</span> : null}
          </div>
        ) : null}
        <div className="flex min-w-0 w-full flex-col gap-[3px]">
          <p className="truncate text-[12px] font-medium text-black" title={titleTitle}>
            {title}
          </p>
          {subtitle != null ? (
            <p className="truncate text-[12px] text-[#8a8a8a]" title={subtitleTitle}>
              {subtitle}
            </p>
          ) : null}
        </div>
      </button>
    </li>
  )
}
