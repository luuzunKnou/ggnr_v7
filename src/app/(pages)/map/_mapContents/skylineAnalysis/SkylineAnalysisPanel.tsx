'use client';

import { cn } from '@/lib/utils';
import type { SkylineStep } from './useSkylineAnalysis';

const STEPS: { id: SkylineStep; label: string }[] = [
  { id: 1, label: '건물 선택' },
  { id: 2, label: '시점 선택' },
  { id: 3, label: '방향 선택' },
  { id: 4, label: '스카이라인' },
];

export default function SkylineAnalysisPanel({
  step,
  hint,
  hintError,
  canGoPrev,
  busy,
  onPrev,
  onReset,
  onClose,
}: {
  step: SkylineStep;
  hint: string;
  hintError: string | null;
  canGoPrev: boolean;
  busy: boolean;
  onPrev: () => void;
  onReset: () => void;
  onClose: () => void;
}) {
  const btnClass =
    'flex-1 rounded border border-border bg-background px-2 py-1.5 text-xs disabled:opacity-40';

  return (
    <div className="rounded-md border border-orange-200 bg-orange-50/80 dark:border-orange-900 dark:bg-orange-950/40 p-2.5 space-y-2">
      <div className="flex items-center justify-between gap-2">
        <span className="text-sm font-medium text-orange-900 dark:text-orange-200">
          스카이라인 분석
        </span>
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
                  'bg-white/80 dark:bg-background/60 font-medium text-orange-800 dark:text-orange-300',
                done && 'text-muted-foreground',
                !current && !done && 'text-muted-foreground/70'
              )}
            >
              <span
                className={cn(
                  'flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[10px]',
                  current && 'bg-orange-600 text-white',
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
      {hintError ? (
        <p className="text-[11px] leading-snug text-red-600 dark:text-red-400">{hintError}</p>
      ) : null}

      <div className="flex items-center gap-1.5 pt-0.5">
        <button type="button" onClick={onPrev} disabled={!canGoPrev} className={btnClass}>
          이전
        </button>
        <button type="button" onClick={onReset} disabled={busy} className={btnClass}>
          다시하기
        </button>
        <button type="button" onClick={onClose} disabled={busy} className={btnClass}>
          종료
        </button>
      </div>
    </div>
  );
}
