'use client';

import { cn } from '@/lib/utils';
import type { FloodRainSource, FloodSimStep, useFloodSim } from './useFloodSim';

const STEPS: { id: FloodSimStep; label: string }[] = [
  { id: 1, label: '배수분구 선택' },
  { id: 2, label: '강우 조건' },
  { id: 3, label: '결과 보기' },
];

const DURATIONS = [30, 60, 120];

type Sim = ReturnType<typeof useFloodSim>;

function NumField({
  label,
  unit,
  value,
  step,
  min,
  max,
  disabled,
  onChange,
}: {
  label: string;
  unit: string;
  value: number;
  step: number;
  min: number;
  max?: number;
  disabled?: boolean;
  onChange: (v: number) => void;
}) {
  return (
    <label className="flex items-center justify-between gap-2 text-[11px]">
      <span>{label}</span>
      <span className="flex items-center gap-1">
        <input
          type="number"
          value={Number.isFinite(value) ? value : ''}
          step={step}
          min={min}
          max={max}
          disabled={disabled}
          onChange={(e) => onChange(Number(e.target.value))}
          className="w-20 rounded border border-border bg-background px-1.5 py-0.5 text-right tabular-nums disabled:opacity-50"
        />
        <span className="w-10 text-muted-foreground">{unit}</span>
      </span>
    </label>
  );
}

export default function FloodSimPanel({ sim, onClose }: { sim: Sim; onClose: () => void }) {
  const btnClass =
    'flex-1 whitespace-nowrap rounded border border-border bg-background px-2 py-1.5 text-xs disabled:opacity-40';
  const chip = (on: boolean) =>
    cn(
      'flex-1 whitespace-nowrap rounded border px-1.5 py-1 text-[11px] disabled:opacity-40',
      on ? 'border-blue-500 bg-blue-50 font-medium text-blue-700 dark:bg-blue-950 dark:text-blue-200' : 'border-border bg-background'
    );
  const d = sim.district;
  const rainOptions: { id: FloodRainSource; label: string; disabled: boolean }[] = [
    { id: '5y', label: d?.rain5y ? `5년 ${d.rain5y}` : '5년 빈도', disabled: !d?.rain5y },
    { id: '10y', label: d?.rain10y ? `10년 ${d.rain10y}` : '10년 빈도', disabled: !d?.rain10y },
    { id: 'custom', label: '직접 입력', disabled: false },
  ];

  return (
    <div className="space-y-2 rounded-md border border-blue-200 bg-blue-50/70 p-2.5 dark:border-blue-900 dark:bg-blue-950/40">
      <div className="flex items-center justify-between gap-2">
        <span className="text-sm font-medium text-blue-800 dark:text-blue-200">침수 시뮬레이션</span>
        <span className="text-[10px] text-muted-foreground">참고용</span>
      </div>

      <ol className="space-y-1">
        {STEPS.map((s) => {
          const done = sim.step > s.id;
          const current = sim.step === s.id;
          return (
            <li
              key={s.id}
              className={cn(
                'flex items-center gap-2 rounded px-2 py-1 text-xs',
                current && 'bg-white/80 font-medium text-blue-700 dark:bg-background/60 dark:text-blue-300',
                done && 'text-muted-foreground',
                !current && !done && 'text-muted-foreground/70'
              )}
            >
              <span
                className={cn(
                  'flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[10px]',
                  current && 'bg-blue-600 text-white',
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

      {d && (sim.step === 2 || sim.step === 3) ? (
        <div className="space-y-2 rounded border border-border/60 bg-background/70 p-2">
          <p className="text-[11px]">
            <span className="text-muted-foreground">배수분구 </span>
            <span className="font-medium">{d.name}</span>
            <span className="text-muted-foreground"> · {(d.areaM2 / 10000).toFixed(1)} ha</span>
          </p>

          <div className="space-y-1">
            <p className="text-[11px]">강우강도 (mm/hr)</p>
            <div className="flex gap-1">
              {rainOptions.map((o) => (
                <button
                  key={o.id}
                  type="button"
                  disabled={o.disabled || sim.busy}
                  onClick={() => sim.setRainSource(o.id)}
                  className={chip(sim.rainSource === o.id)}
                >
                  {o.label}
                </button>
              ))}
            </div>
            {sim.rainSource === 'custom' ? (
              <NumField
                label="직접 입력"
                unit="mm/hr"
                value={sim.customRainMmHr}
                step={5}
                min={1}
                disabled={sim.busy}
                onChange={sim.setCustomRainMmHr}
              />
            ) : null}
          </div>

          <div className="space-y-1">
            <p className="text-[11px]">지속시간</p>
            <div className="flex gap-1">
              {DURATIONS.map((m) => (
                <button
                  key={m}
                  type="button"
                  disabled={sim.busy}
                  onClick={() => sim.setDurationMin(m)}
                  className={chip(sim.durationMin === m)}
                >
                  {m}분
                </button>
              ))}
            </div>
          </div>

          <NumField
            label={d.runoffCoef != null ? '유출계수(대장)' : '유출계수(기본)'}
            unit=""
            value={sim.runoffCoef}
            step={0.05}
            min={0.05}
            max={1}
            disabled={sim.busy}
            onChange={sim.setRunoffCoef}
          />

          <div className="space-y-1 border-t border-border/60 pt-1.5">
            <p className="text-[10px] text-muted-foreground">가정값 (담당 부서 기준으로 조정)</p>
            <NumField
              label="맨홀당 배수량"
              unit="㎥/s"
              value={sim.perManholeM3s}
              step={0.005}
              min={0}
              disabled={sim.busy}
              onChange={sim.setPerManholeM3s}
            />
            <NumField
              label="빗물받이당 배수량"
              unit="㎥/s"
              value={sim.perInletM3s}
              step={0.005}
              min={0}
              disabled={sim.busy}
              onChange={sim.setPerInletM3s}
            />
            <NumField
              label="펌프 배수량"
              unit="㎥/s"
              value={sim.pumpM3s}
              step={0.1}
              min={0}
              disabled={sim.busy}
              onChange={sim.setPumpM3s}
            />
          </div>
        </div>
      ) : null}

      <p className="text-[11px] leading-snug text-foreground/90">{sim.hint}</p>
      {sim.hintError ? (
        <p className="text-[11px] leading-snug text-red-600 dark:text-red-400">{sim.hintError}</p>
      ) : null}

      <div className="space-y-1.5 pt-0.5">
        {sim.step >= 2 ? (
          <button
            type="button"
            onClick={() => void sim.runSim()}
            disabled={!sim.canRun}
            className={cn(
              btnClass,
              'w-full',
              sim.canRun && 'border-blue-500 font-medium text-blue-800 dark:text-blue-200'
            )}
          >
            {sim.busy ? '계산 중…' : '시뮬레이션 실행'}
          </button>
        ) : null}
        <div className="flex items-center gap-1.5">
          <button type="button" onClick={sim.goPrev} disabled={!sim.canGoPrev} className={btnClass}>
            이전
          </button>
          <button type="button" onClick={sim.reset} disabled={sim.busy} className={btnClass}>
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
