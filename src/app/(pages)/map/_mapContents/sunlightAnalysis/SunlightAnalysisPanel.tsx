'use client';

import { cn } from '@/lib/utils';
import type { SunlightStep } from './useSunlightAnalysis';

const STEPS: { id: SunlightStep; label: string }[] = [
  { id: 1, label: '건물 선택' },
  { id: 2, label: '시점 선택' },
  { id: 3, label: '날짜·재생' },
  { id: 4, label: '결과 차트' },
];

export default function SunlightAnalysisPanel({
  step,
  hint,
  hintError,
  canGoPrev,
  playing,
  playHour,
  onPrev,
  onReset,
  onClose,
  onOpenDate,
}: {
  step: SunlightStep;
  hint: string;
  hintError: string | null;
  canGoPrev: boolean;
  playing: boolean;
  playHour: number | null;
  onPrev: () => void;
  onReset: () => void;
  onClose: () => void;
  onOpenDate: () => void;
}) {
  const btnClass =
    'flex-1 rounded border border-border bg-background px-2 py-1.5 text-xs disabled:opacity-40';

  return (
    <div className="rounded-md border border-amber-200 bg-amber-50/80 dark:border-amber-900 dark:bg-amber-950/40 p-2.5 space-y-2">
      <div className="flex items-center justify-between gap-2">
        <span className="text-sm font-medium text-amber-900 dark:text-amber-200">일조량분석</span>
      </div>

      <ol className="space-y-1">
        {STEPS.map((s) => {
          const done = step > s.id;
          const current = step === s.id;
          return (
            <li
              key={s.id}
              className={cn(
                'flex items-center gap-2 rounded px-2 py-1 text-xs',
                current &&
                  'bg-white/80 dark:bg-background/60 font-medium text-amber-800 dark:text-amber-300',
                done && 'text-muted-foreground',
                !current && !done && 'text-muted-foreground/70'
              )}
            >
              <span
                className={cn(
                  'flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[10px]',
                  current && 'bg-amber-600 text-white',
                  done && 'bg-emerald-600 text-white',
                  !current && !done && 'bg-muted text-muted-foreground'
                )}
              >
                {done ? '✓' : s.id}
              </span>
              <span>{s.label}</span>
            </li>
          );
        })}
      </ol>

      <p className="text-[11px] leading-snug text-foreground/90">{hint}</p>
      {playing && playHour != null ? (
        <p className="text-[11px] font-medium text-amber-800 dark:text-amber-300">
          재생 중… {Math.floor(playHour)}시 전후
        </p>
      ) : null}
      {hintError ? (
        <p className="text-[11px] leading-snug text-red-600 dark:text-red-400">{hintError}</p>
      ) : null}

      <div className="flex items-center gap-1.5 pt-0.5">
        <button type="button" onClick={onPrev} disabled={!canGoPrev} className={btnClass}>
          이전
        </button>
        <button type="button" onClick={onReset} disabled={playing} className={btnClass}>
          다시하기
        </button>
        <button
          type="button"
          onClick={onOpenDate}
          disabled={playing || step < 3}
          className={btnClass}
        >
          날짜선택
        </button>
        <button type="button" onClick={onClose} disabled={playing} className={btnClass}>
          종료
        </button>
      </div>
    </div>
  );
}
