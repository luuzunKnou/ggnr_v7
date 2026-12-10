'use client';

import { cn } from '@/lib/utils';
import { roadLightingPageMeta, ROAD_LIGHTING_PAGE_SIZE } from './roadLightingListPaging';

type Props = {
  total: number;
  page: number;
  loading?: boolean;
  onPageChange: (page: number) => void;
  className?: string;
};

export function RoadLightingListPager({
  total,
  page,
  loading,
  onPageChange,
  className,
}: Props) {
  const { pageCount, safePage, from, to, hasPrev, hasNext } = roadLightingPageMeta(
    total,
    page,
    ROAD_LIGHTING_PAGE_SIZE
  );

  return (
    <div
      className={cn(
        'flex shrink-0 items-center justify-between gap-2 border-t border-border px-2.5 py-1.5 text-[11px] text-muted-foreground',
        className
      )}
    >
      <span className="tabular-nums">
        {total === 0
          ? '0건'
          : `${from.toLocaleString('ko-KR')}–${to.toLocaleString('ko-KR')} / ${total.toLocaleString('ko-KR')}건`}
        {loading ? ' · 조회 중…' : ''}
      </span>
      <div className="flex items-center gap-1">
        <button
          type="button"
          title="이전"
          disabled={!hasPrev || loading}
          className="rounded border border-border bg-background px-2 py-0.5 font-medium text-foreground transition-colors hover:bg-muted/50 disabled:cursor-not-allowed disabled:opacity-40"
          onClick={() => onPageChange(safePage - 1)}
        >
          이전
        </button>
        <span className="min-w-[4.5rem] px-1 text-center tabular-nums">
          {safePage} / {pageCount}
        </span>
        <button
          type="button"
          title="다음"
          disabled={!hasNext || loading}
          className="rounded border border-border bg-background px-2 py-0.5 font-medium text-foreground transition-colors hover:bg-muted/50 disabled:cursor-not-allowed disabled:opacity-40"
          onClick={() => onPageChange(safePage + 1)}
        >
          다음
        </button>
      </div>
    </div>
  );
}
