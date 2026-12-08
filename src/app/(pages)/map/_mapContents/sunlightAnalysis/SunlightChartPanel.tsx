'use client';

import type { SunlightHourSample } from '../../../3dMap/CesiumMap';
import { cn } from '@/lib/utils';

const BAR_TRACK_PX = 88;

export default function SunlightChartPanel({
  samples,
  dateYmd,
  onClose,
}: {
  samples: SunlightHourSample[];
  dateYmd: string;
  onClose?: () => void;
}) {
  const sunnyCount = samples.filter((s) => s.sunny).length;

  return (
    <div className="pointer-events-auto absolute bottom-4 right-4 z-[80] w-[min(22rem,calc(100vw-2rem))] rounded-md border border-border bg-background/95 p-3 shadow-lg">
      <div className="mb-2 flex items-center justify-between gap-2">
        <div>
          <p className="text-sm font-medium">시간대별 일조</p>
          <p className="text-[10px] text-muted-foreground">
            {dateYmd} · 일조 {sunnyCount}/{samples.length}시간
          </p>
        </div>
        {onClose ? (
          <button
            type="button"
            onClick={onClose}
            className="text-[11px] text-muted-foreground underline hover:text-foreground"
          >
            닫기
          </button>
        ) : null}
      </div>

      <div className="flex items-end gap-0.5" style={{ height: BAR_TRACK_PX }}>
        {samples.map((s) => {
          const alt = Math.max(0, Math.min(90, s.altitudeDeg));
          const barH =
            s.altitudeDeg <= 0 ? 6 : Math.max(8, Math.round(8 + (alt / 90) * (BAR_TRACK_PX - 16)));
          return (
            <div key={s.hour} className="flex h-full min-w-0 flex-1 flex-col items-center justify-end">
              <div
                className={cn(
                  'w-full rounded-t-sm transition-colors',
                  s.sunny ? 'bg-amber-400' : s.altitudeDeg > 0 ? 'bg-slate-400' : 'bg-slate-300'
                )}
                style={{ height: `${barH}px` }}
                title={`${s.hour}시 · ${s.sunny ? '일조' : '그늘/야간'} · 고도 ${s.altitudeDeg.toFixed(0)}°`}
              />
            </div>
          );
        })}
      </div>
      <div className="mt-0.5 flex gap-0.5">
        {samples.map((s) => (
          <div key={`lbl-${s.hour}`} className="min-w-0 flex-1 text-center">
              <span className="text-[9px] tabular-nums text-muted-foreground">
              {s.hour % 3 === 0 ? s.hour : ''}
            </span>
          </div>
        ))}
      </div>
      <div className="mt-2 flex items-center gap-3 text-[10px] text-muted-foreground">
        <span className="inline-flex items-center gap-1">
          <span className="h-2 w-2 rounded-sm bg-amber-400" /> 일조
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="h-2 w-2 rounded-sm bg-slate-400" /> 그늘
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="h-2 w-2 rounded-sm bg-slate-300" /> 야간
        </span>
      </div>
    </div>
  );
}
