/** 하수 계통(오수·우수·합류·차집) 뱃지 — 하수맨홀 목록 첫 칸 */
import { cn } from '@/lib/utils'

export const SWL_SYSTEM_VALUES = ['오수', '우수', '합류', '차집'] as const

const TONE: Record<string, string> = {
  오수: 'border-amber-300 bg-amber-50 text-amber-800',
  우수: 'border-sky-300 bg-sky-50 text-sky-800',
  합류: 'border-violet-300 bg-violet-50 text-violet-800',
  차집: 'border-emerald-300 bg-emerald-50 text-emerald-800',
}

export function isSwlSystemValue(v: unknown): v is string {
  return typeof v === 'string' && v in TONE
}

export function SwlSystemBadge({ value }: { value: string }) {
  return (
    <span
      className={cn(
        'inline-flex h-[18px] items-center rounded border px-1.5 text-[11px] font-semibold leading-none',
        TONE[value] ?? 'border-border bg-muted text-muted-foreground'
      )}
    >
      {value}
    </span>
  )
}
