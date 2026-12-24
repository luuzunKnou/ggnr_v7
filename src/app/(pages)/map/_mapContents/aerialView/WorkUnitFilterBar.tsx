'use client';

import { cn } from '@/lib/utils';
import {
  EMPTY_MEDIA_LIST_FILTER,
  isMediaFilterActive,
  type MediaListFilter,
  type MediaTypeFilter,
} from './aerialMediaListFilter';

type Props = {
  filter: MediaListFilter;
  onChange: (next: MediaListFilter) => void;
  persons: string[];
};

const TYPE_OPTIONS: { value: MediaTypeFilter; label: string }[] = [
  { value: 'all', label: '전체' },
  { value: 'image', label: '사진' },
  { value: 'video', label: '동영상' },
];

function chipClass(on: boolean): string {
  return cn(
    'h-7 rounded-md border px-2 text-[11px] transition-colors',
    on
      ? 'border-sky-300 bg-sky-50 font-medium text-sky-800 dark:border-sky-800 dark:bg-sky-950/40 dark:text-sky-200'
      : 'border-border bg-background text-muted-foreground hover:bg-muted'
  );
}

/** 사진,동영상 목록 위 필터 줄 — 유형·작성자/촬영자·위치 유무·현재 지도 범위 */
export function WorkUnitFilterBar({ filter, onChange, persons }: Props) {
  const active = isMediaFilterActive(filter);
  const set = (patch: Partial<MediaListFilter>) => onChange({ ...filter, ...patch });

  return (
    <div className="space-y-1.5 rounded-md border border-border bg-muted/40 px-2.5 py-2">
      <div className="flex items-center gap-1">
        {TYPE_OPTIONS.map((opt) => (
          <button
            key={opt.value}
            type="button"
            onClick={() => set({ mediaType: opt.value })}
            className={cn(chipClass(filter.mediaType === opt.value), 'flex-1')}
            aria-pressed={filter.mediaType === opt.value}
          >
            {opt.label}
          </button>
        ))}
      </div>

      <select
        value={filter.person}
        onChange={(e) => set({ person: e.target.value })}
        className="h-8 w-full rounded-md border border-border bg-background px-2 text-[11px] text-foreground"
        aria-label="작성자·촬영자"
      >
        <option value="">작성자·촬영자 전체</option>
        {persons.map((p) => (
          <option key={p} value={p}>
            {p}
          </option>
        ))}
      </select>

      <div className="flex items-center gap-1">
        <button
          type="button"
          onClick={() => set({ geomOnly: !filter.geomOnly })}
          className={cn(chipClass(filter.geomOnly), 'flex-1')}
          aria-pressed={filter.geomOnly}
        >
          위치 있는 것만
        </button>
        <button
          type="button"
          onClick={() => set({ inMapView: !filter.inMapView })}
          className={cn(chipClass(filter.inMapView), 'flex-1')}
          aria-pressed={filter.inMapView}
          title="지도를 움직이면 보이는 범위의 작업만 목록에 남깁니다"
        >
          현재 지도 범위만
        </button>
      </div>

      {active ? (
        <div className="flex justify-end text-[10px] text-muted-foreground">
          <button
            type="button"
            onClick={() => onChange(EMPTY_MEDIA_LIST_FILTER)}
            className="rounded px-1.5 py-0.5 hover:bg-muted hover:text-foreground"
          >
            필터 초기화
          </button>
        </div>
      ) : null}
    </div>
  );
}
