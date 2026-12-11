'use client';

import { useCallback, useRef, type PointerEvent as ReactPointerEvent } from 'react';
import { cn } from '@/lib/utils';
import { RotateCcw } from 'lucide-react';

const HOUR_START = 4;
const HOUR_END = 21;
const HOUR_SPAN = HOUR_END - HOUR_START;
const TICKS = [4, 8, 12, 16, 21];

function formatHourFrac(hourFrac: number): string {
  const clamped = Math.min(HOUR_END, Math.max(HOUR_START, hourFrac));
  const h = Math.floor(clamped);
  const m = Math.min(59, Math.round((clamped - h) * 60));
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

function hourFromClientX(track: HTMLElement, clientX: number): number {
  const rect = track.getBoundingClientRect();
  const ratio = rect.width <= 0 ? 0 : Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
  return HOUR_START + ratio * HOUR_SPAN;
}

export default function SunlightTimelinePanel({
  dateYmd,
  hourFrac,
  playing,
  onSeek,
  onReplay,
}: {
  dateYmd: string;
  hourFrac: number;
  playing: boolean;
  onSeek: (hourFrac: number) => void;
  onReplay: () => void;
}) {
  const trackRef = useRef<HTMLDivElement>(null);
  const draggingRef = useRef(false);
  const progress = Math.min(100, Math.max(0, ((hourFrac - HOUR_START) / HOUR_SPAN) * 100));

  const seekFromEvent = useCallback(
    (clientX: number) => {
      const track = trackRef.current;
      if (!track) return;
      onSeek(hourFromClientX(track, clientX));
    },
    [onSeek]
  );

  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    draggingRef.current = true;
    e.currentTarget.setPointerCapture(e.pointerId);
    seekFromEvent(e.clientX);
  };

  const onPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current) return;
    seekFromEvent(e.clientX);
  };

  const endDrag = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current) return;
    draggingRef.current = false;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      /* noop */
    }
  };

  return (
    <div className="pointer-events-auto absolute left-1/2 top-3 z-[85] w-[min(40rem,calc(100vw-10rem))] -translate-x-1/2">
      <div className="rounded-xl border border-orange-300/70 bg-gradient-to-b from-orange-50/95 to-background/95 px-4 py-3 shadow-lg backdrop-blur-sm dark:border-orange-800/70 dark:from-orange-950/80 dark:to-background/95">
        <div className="mb-2 flex items-center gap-2">
          <div className="min-w-0 flex-1">
            <p className="text-[11px] font-medium tracking-wide text-orange-800/80 dark:text-orange-200/80">
              일조 타임라인
              <span className="ml-1.5 font-normal text-muted-foreground">{dateYmd}</span>
              <span className="ml-1.5 font-normal text-muted-foreground">4시→21시</span>
            </p>
            <div className="mt-0.5 flex items-baseline gap-2">
              <span className="text-xl font-semibold tabular-nums leading-none text-orange-700 dark:text-orange-300">
                {formatHourFrac(hourFrac)}
              </span>
              {playing ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-orange-500/15 px-2 py-0.5 text-[10px] font-medium text-orange-800 dark:text-orange-200">
                  <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-orange-500" />
                  재생 중
                </span>
              ) : (
                <span className="text-[10px] text-muted-foreground">드래그하여 시각 이동</span>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={onReplay}
            className={cn(
              'inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-orange-300/80 bg-white/80 px-2.5 py-1.5',
              'text-xs font-medium text-orange-900 shadow-sm transition-colors',
              'hover:bg-orange-100 dark:border-orange-700 dark:bg-orange-950/60 dark:text-orange-100 dark:hover:bg-orange-900/70'
            )}
            title="그림자 시뮬레이션만 처음부터 다시 재생"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            다시재생
          </button>
        </div>

        {/* 좌우 여백으로 끝 라벨(21시)이 잘리지 않게 */}
        <div className="px-3">
          <div
            ref={trackRef}
            role="slider"
            aria-label="일조 시각"
            aria-valuemin={HOUR_START}
            aria-valuemax={HOUR_END}
            aria-valuenow={Math.round(hourFrac * 10) / 10}
            aria-valuetext={formatHourFrac(hourFrac)}
            tabIndex={0}
            className="relative h-8 cursor-pointer touch-none select-none"
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={endDrag}
            onPointerCancel={endDrag}
            onKeyDown={(e) => {
              if (e.key === 'ArrowLeft') {
                e.preventDefault();
                onSeek(Math.max(HOUR_START, hourFrac - 0.25));
              } else if (e.key === 'ArrowRight') {
                e.preventDefault();
                onSeek(Math.min(HOUR_END, hourFrac + 0.25));
              }
            }}
          >
            <div className="absolute inset-x-0 top-1/2 h-2 -translate-y-1/2 overflow-hidden rounded-full bg-gradient-to-r from-white via-amber-400 to-white dark:from-orange-50 dark:via-amber-400 dark:to-orange-50">
              <div
                className="absolute inset-y-0 right-0 bg-background/55 dark:bg-background/65"
                style={{ left: `${progress}%` }}
              />
            </div>
            {TICKS.map((t) => {
              const left = ((t - HOUR_START) / HOUR_SPAN) * 100;
              return (
                <span
                  key={`tick-${t}`}
                  className="pointer-events-none absolute top-1/2 h-2 w-px -translate-y-1/2 bg-orange-900/25 dark:bg-orange-100/25"
                  style={{ left: `${left}%` }}
                />
              );
            })}
            <div
              className="pointer-events-none absolute top-1/2 h-5 w-5 -translate-x-1/2 -translate-y-1/2 rounded-full border-[3px] border-white bg-orange-600 shadow-md ring-1 ring-orange-800/20"
              style={{ left: `${progress}%` }}
            />
          </div>

          <div className="relative mt-0.5 h-4 w-full">
            {TICKS.map((t) => {
              const left = ((t - HOUR_START) / HOUR_SPAN) * 100;
              return (
                <span
                  key={t}
                  className="absolute top-0 -translate-x-1/2 text-[10px] tabular-nums text-muted-foreground"
                  style={{ left: `${left}%` }}
                >
                  {t}시
                </span>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
