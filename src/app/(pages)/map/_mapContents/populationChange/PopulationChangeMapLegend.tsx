'use client';

import { useSyncExternalStore, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { cn } from '@/lib/utils';
import { usePopulationChange } from './populationChangeContext';
import {
  breaksForTopicView,
  colorForTypeRank,
  SETTLE_TYPE_RANK_LEGEND,
} from './populationChangeLegend';
import { SPATIAL_TYPES } from './populationChangeMockData';

const emptySubscribe = () => () => {};
const MAIN_STROKE = 'rgba(30, 64, 175, 0.95)';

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
  const { open, topic, gridView, mapUnit, settleType, mapChoroplethEnabled } =
    usePopulationChange();
  const mounted = useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false
  );

  if (!open || !mounted) return null;
  if (topic !== 'settleType' && !mapChoroplethEnabled) return null;

  const typeMeta = settleType
    ? SPATIAL_TYPES.find((t) => t.id === settleType)
    : null;

  return createPortal(
    <div
      className={cn('pointer-events-none fixed bottom-3.5 z-[31]', className)}
      style={{ left: mapPaddingLeft + 16, ...style }}
    >
      <div
        className={cn(
          'pointer-events-auto max-h-[48vh] max-w-[15rem] overflow-y-auto rounded-md border border-border bg-background/95 px-2.5 py-2 shadow-md backdrop-blur-sm'
        )}
      >
        {topic === 'settleType' ? (
          typeMeta ? (
            <>
              <div className="mb-1.5 text-[11px] font-semibold text-foreground">
                {typeMeta.label} 순위
              </div>
              <ul className="space-y-1">
                {SETTLE_TYPE_RANK_LEGEND.map((b) => {
                  const sampleRank = b.band === 1 ? 1 : b.band === 2 ? 10 : 20;
                  return (
                    <li
                      key={b.label}
                      className="flex items-center gap-2 text-[11px] tabular-nums text-foreground/80"
                    >
                      <span
                        className="inline-block h-3 w-3 shrink-0 rounded-[2px] border border-border"
                        style={{
                          backgroundColor: colorForTypeRank(typeMeta.id, sampleRank),
                        }}
                      />
                      <span>{b.label}</span>
                    </li>
                  );
                })}
                <li className="flex items-center gap-2 text-[11px] text-foreground/80">
                  <span
                    className="inline-block h-3 w-3 shrink-0 rounded-[2px] bg-white"
                    style={{ border: `2.5px solid ${MAIN_STROKE}` }}
                  />
                  <span>대표</span>
                </li>
              </ul>
            </>
          ) : (
            <>
              <div className="mb-1.5 text-[11px] font-semibold text-foreground">정주유형</div>
              <ul className="space-y-1">
                {SPATIAL_TYPES.map((t) => (
                  <li
                    key={t.id}
                    className="flex items-center gap-2 text-[11px] text-foreground/80"
                  >
                    <span
                      className="inline-block h-3 w-3 shrink-0 rounded-[2px] border border-border"
                      style={{ backgroundColor: t.color }}
                    />
                    <span>{t.label}</span>
                  </li>
                ))}
              </ul>
            </>
          )
        ) : (
          (() => {
            const { title, unit, breaks } = breaksForTopicView(topic, gridView, mapUnit);
            return (
              <>
                <div className="mb-1.5 text-[11px] font-semibold text-foreground">
                  {title}
                  {unit ? (
                    <span className="font-normal text-muted-foreground"> ({unit})</span>
                  ) : null}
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
              </>
            );
          })()
        )}
      </div>
    </div>,
    document.body
  );
}
