'use client';

import { cn } from '@/lib/utils';
import type { WindpathMode, WindpathStep } from './useWindpathAnalysis';

const STEPS: { id: WindpathStep; label: string }[] = [
  { id: 1, label: '기준점 선택' },
  { id: 2, label: '풍향·분석' },
  { id: 3, label: '결과 보기' },
];

export default function WindpathAnalysisPanel({
  step,
  hint,
  hintError,
  canGoPrev,
  canRun,
  busy,
  headingDeg,
  rangeM,
  onHeadingChange,
  onRangeChange,
  onPrev,
  onReset,
  onRunFrontal,
  onRunFlow,
  runningMode,
  onClose,
}: {
  step: WindpathStep;
  hint: string;
  hintError: string | null;
  canGoPrev: boolean;
  canRun: boolean;
  busy: boolean;
  headingDeg: number;
  rangeM: number;
  onHeadingChange: (deg: number) => void;
  onRangeChange: (m: number) => void;
  onPrev: () => void;
  onReset: () => void;
  onRunFrontal: () => void;
  onRunFlow: () => void;
  runningMode: WindpathMode | null;
  onClose: () => void;
}) {
  const btnClass =
    'flex-1 whitespace-nowrap rounded border border-border bg-background px-2 py-1.5 text-xs disabled:opacity-40';
  const runClass = 'border-cyan-500 font-medium text-cyan-800 dark:text-cyan-200';

  return (
    <div className="space-y-2 rounded-md border border-cyan-200 bg-cyan-50/80 p-2.5 dark:border-cyan-900 dark:bg-cyan-950/40">
      <div className="flex items-center justify-between gap-2">
        <span className="text-sm font-medium text-cyan-800 dark:text-cyan-200">바람길분석</span>
        <span className="text-[10px] text-muted-foreground">진단·참고용</span>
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
                  'bg-white/80 font-medium text-cyan-700 dark:bg-background/60 dark:text-cyan-300',
                done && 'text-muted-foreground',
                !current && !done && 'text-muted-foreground/70'
              )}
            >
              <span
                className={cn(
                  'flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[10px]',
                  current && 'bg-cyan-600 text-white',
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

      {(step === 2 || step === 3) && (
        <div className="space-y-2 rounded border border-border/60 bg-background/70 p-2">
          <label className="flex flex-col gap-1 text-[11px]">
            <span className="flex justify-between">
              <span>풍향</span>
              <span className="tabular-nums text-muted-foreground">{Math.round(headingDeg)}°</span>
            </span>
            <input
              type="range"
              min={0}
              max={359}
              step={1}
              value={headingDeg}
              onChange={(e) => onHeadingChange(Number(e.target.value))}
              className="w-full"
              disabled={busy}
            />
          </label>
          <label className="flex flex-col gap-1 text-[11px]">
            <span className="flex justify-between">
              <span>분석 거리</span>
              <span className="tabular-nums text-muted-foreground">{Math.round(rangeM)} m</span>
            </span>
            <input
              type="range"
              min={150}
              max={800}
              step={25}
              value={rangeM}
              onChange={(e) => onRangeChange(Number(e.target.value))}
              className="w-full"
              disabled={busy}
            />
          </label>
        </div>
      )}

      <p className="text-[11px] leading-snug text-foreground/90">{hint}</p>
      {hintError ? (
        <p className="text-[11px] leading-snug text-red-600 dark:text-red-400">{hintError}</p>
      ) : null}

      <div className="space-y-1.5 pt-0.5">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={onRunFrontal}
            disabled={!canRun}
            className={cn(btnClass, canRun && runClass)}
          >
            {busy && runningMode === 'frontal' ? '분석 중…' : '통풍지표 분석'}
          </button>
          <button
            type="button"
            onClick={onRunFlow}
            disabled={!canRun}
            className={cn(btnClass, canRun && runClass)}
          >
            {busy && runningMode === 'flow' ? '계산 중…' : '흐름 보기'}
          </button>
        </div>
        <div className="flex items-center gap-1.5">
          <button type="button" onClick={onPrev} disabled={!canGoPrev} className={btnClass}>
            이전
          </button>
          <button type="button" onClick={onReset} className={btnClass}>
            다시하기
          </button>
          <button type="button" onClick={onClose} className={btnClass}>
            종료
          </button>
        </div>
      </div>
    </div>
  );
}
