'use client'

import { cn } from '@/lib/utils'
import type { MapSheetScaleOption, MapSheetSelection } from './mapSheetConfig'

type Props = {
  scales: MapSheetScaleOption[]
  scalesLoaded: boolean
  scale: string | null
  onScaleChange: (scale: string) => void
  selected: MapSheetSelection[]
  /** 검색 후 결과 보기 중 */
  searched: boolean
  onReselect: () => void
  gridLoading: boolean
  gridError: string | null
  disabled: boolean
  onSearch: () => void
  onReset: () => void
}

/** 데이터조회 «도엽 선택» 탭 — 색인도 선택·선택 도엽(여러 장) 표시 */
export function MapSheetSearchTab({
  scales,
  scalesLoaded,
  scale,
  onScaleChange,
  selected,
  searched,
  onReselect,
  gridLoading,
  gridError,
  disabled,
  onSearch,
  onReset,
}: Props) {
  if (scalesLoaded && scales.length === 0) {
    return <div className="py-2 text-center text-[12px] text-amber-600">도엽 데이터가 없습니다.</div>
  }

  const guide = !scalesLoaded || gridLoading ? '도엽을 불러오는 중…' : gridError

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="rounded border border-border bg-muted/50 px-2 py-0.5 text-[11px] font-medium text-foreground">
          색인도
        </span>
        {scales.map((s) => (
          <label
            key={s.key}
            className={cn(
              'flex cursor-pointer items-center gap-1 text-[12px]',
              scale === s.key ? 'text-primary' : 'text-foreground'
            )}
          >
            <input
              type="radio"
              name="mapSheetScale"
              value={s.key}
              checked={scale === s.key}
              onChange={() => onScaleChange(s.key)}
              disabled={disabled}
              className="h-3.5 w-3.5 accent-primary"
            />
            {s.label}
          </label>
        ))}
      </div>
      {guide && (
        <div
          className={cn(
            'truncate text-[12px]',
            gridError ? 'text-amber-600' : 'text-muted-foreground'
          )}
          title={guide}
        >
          {guide}
        </div>
      )}
      <div className="flex gap-2">
        <button
          type="button"
          title={searched ? '지도에서 도엽을 다시 고릅니다' : undefined}
          onClick={searched ? onReselect : onSearch}
          disabled={disabled || selected.length === 0}
          className="min-h-9 flex-1 rounded-md border border-primary bg-primary py-2 text-sm font-medium text-white transition-colors hover:bg-primary/90 disabled:opacity-50"
        >
          {searched ? '도엽 다시 선택' : '검색'}
        </button>
        <button
          type="button"
          title="선택 도엽·검색 결과 초기화"
          onClick={onReset}
          disabled={disabled}
          className="min-h-9 flex-1 rounded-md border border-border bg-background py-2 text-sm text-muted-foreground transition-colors hover:border-border hover:text-primary disabled:opacity-50"
        >
          초기화
        </button>
      </div>
    </div>
  )
}
