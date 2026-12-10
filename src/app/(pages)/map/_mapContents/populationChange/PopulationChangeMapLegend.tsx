'use client';

import { useEffect, useState, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { cn } from '@/lib/utils';
import { usePopulationChange } from './populationChangeContext';
import { breaksForTopicView } from './populationChangeLegend';

export function PopulationChangeMapLegend({
  className,
  style,
  /** 지도 왼쪽 패딩(사이드바+목록). body 포털 시 left에 사용 */
  mapPaddingLeft = 0,
}: {
  className?: string;
  style?: CSSProperties;
  mapPaddingLeft?: number;
}) {
  const { open, topic, gridView, mapUnit, mapChoroplethEnabled } = usePopulationChange();
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  if (!open || !mounted || !mapChoroplethEnabled || topic === 'settleType') return null;

  const { title, unit, breaks } = breaksForTopicView(topic, gridView, mapUnit);

  return createPortal(
    <div
      /* 축척(.ggnr-scale-bar-fixed, z-30)보다 위 — 마운트 후 포털(hydration 방지) */
      className={cn('pointer-events-none fixed bottom-3.5 z-[31]', className)}
      style={{ left: mapPaddingLeft + 16, ...style }}
    >
      <div
        className={cn(
          'pointer-events-auto max-h-[42vh] overflow-y-auto rounded-md border border-border bg-background/95 px-2.5 py-2 shadow-md backdrop-blur-sm'
        )}
      >
        <div className="mb-1.5 text-[11px] font-semibold text-foreground">
          {title}
          {unit ? <span className="font-normal text-muted-foreground"> ({unit})</span> : null}
        </div>
        <ul className="space-y-1">
          {breaks.map((b) => (
            <li
              key={b.label}
              className="flex items-center gap-2 text-[11px] tabular-nums text-foreground/80"
            >
              <span
                className="inline-block h-3 w-3 shrink-0 rounded-[2px] border border-border"
                style={{ backgroundColor: b.color }}
              />
              <span>{b.label}</span>
            </li>
          ))}
        </ul>
      </div>
    </div>,
    document.body
  );
}
