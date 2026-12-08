'use client';

import type { CSSProperties } from 'react';
import { cn } from '@/lib/utils';
import { usePopulationChange } from './populationChangeContext';
import { breaksForYearView } from './populationChangeLegend';

/** 지도 위 우측 하단 범례 — 패널 옆 지도 영역 */
export function PopulationChangeMapLegend({
  className,
  style,
}: {
  className?: string;
  style?: CSSProperties;
}) {
  const { open, tab, yearView, spaceMode } = usePopulationChange();
  if (!open || tab !== 'resident') return null;

  const { title, breaks } = breaksForYearView(yearView);

  return (
    <div
      className={cn(
        'pointer-events-auto rounded-md border border-slate-200/90 bg-white/95 px-3 py-2.5 shadow-md backdrop-blur-sm',
        className
      )}
      style={style}
    >
      <div className="mb-1.5 text-[11px] font-semibold text-slate-800">{title}</div>
      <div className="mb-1 text-[10px] text-slate-400">
        {spaceMode === 'grid' ? '100m 격자' : '행정동'} ·{' '}
        {yearView === 'compare' ? '2023→2025' : yearView === 'y2023' ? '2023' : '2025'}
      </div>
      <ul className="space-y-1">
        {breaks.map((b) => (
          <li key={b.label} className="flex items-center gap-2 text-[11px] text-slate-700">
            <span
              className="inline-block h-3 w-3 shrink-0 rounded-[2px] border border-slate-300/80"
              style={{ backgroundColor: b.color }}
            />
            <span>{b.label}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
