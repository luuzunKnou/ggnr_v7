import { cn } from '@/lib/utils'

type Option<T extends string> = { key: T; label: string }

type Props<T extends string> = {
  /** 앞쪽 라벨(예: 악취등급). 없으면 칩만 표시 */
  label?: string
  options: ReadonlyArray<Option<T>>
  value: T
  onChange: (key: T) => void
  className?: string
}

/**
 * 하수악취 V2 공통 태그 필터 — 관제 지점·경보 목록·통신상태에서 같은 모양으로 사용.
 * 라벨(12px 보조색) + standard-filter-chip 칩 묶음.
 */
export function OdorFilterChipGroup<T extends string>({
  label,
  options,
  value,
  onChange,
  className,
}: Props<T>) {
  return (
    <div className={cn('flex min-w-0 flex-wrap items-center gap-1', className)}>
      {label ? (
        <span className="shrink-0 text-[12px] text-muted-foreground">{label}</span>
      ) : null}
      <div className="standard-filter-chips">
        {options.map((opt) => (
          <button
            key={opt.key}
            type="button"
            title={opt.label}
            onClick={() => onChange(opt.key)}
            className={cn(
              'standard-filter-chip max-w-[7.5rem] cursor-pointer truncate !text-[12px] !font-normal',
              value === opt.key && 'standard-filter-chip-active'
            )}
          >
            {opt.label}
          </button>
        ))}
      </div>
    </div>
  )
}
