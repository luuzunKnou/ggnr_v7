import type { PopulationChangeYearView } from './populationChangeConfig';

export type LegendBreak = {
  label: string;
  color: string;
  /** return true if value belongs in this class */
  match: (value: number) => boolean;
};

/** 부록 A-1 전체인구(명) 7단계 — 초록 */
export const POP_COUNT_BREAKS: LegendBreak[] = [
  {
    label: '0 초과 - 69',
    color: 'rgba(198, 239, 206, 0.82)',
    match: (v) => v > 0 && v <= 69,
  },
  {
    label: '69 - 166',
    color: 'rgba(160, 221, 170, 0.84)',
    match: (v) => v > 69 && v <= 166,
  },
  {
    label: '166 - 289',
    color: 'rgba(115, 195, 130, 0.86)',
    match: (v) => v > 166 && v <= 289,
  },
  {
    label: '289 - 468',
    color: 'rgba(74, 168, 95, 0.88)',
    match: (v) => v > 289 && v <= 468,
  },
  {
    label: '468 - 692',
    color: 'rgba(46, 140, 70, 0.9)',
    match: (v) => v > 468 && v <= 692,
  },
  {
    label: '692 - 957',
    color: 'rgba(28, 115, 55, 0.9)',
    match: (v) => v > 692 && v <= 957,
  },
  {
    label: '957 - 1,384',
    color: 'rgba(16, 90, 42, 0.92)',
    match: (v) => v > 957,
  },
];

/** 증감 범례 */
export const POP_CHANGE_BREAKS: LegendBreak[] = [
  { label: '-300 미만', color: 'rgba(37, 99, 235, 0.85)', match: (v) => v < -300 },
  {
    label: '-300 - -100',
    color: 'rgba(96, 165, 250, 0.8)',
    match: (v) => v >= -300 && v < -100,
  },
  {
    label: '-100 - -10',
    color: 'rgba(191, 219, 254, 0.75)',
    match: (v) => v >= -100 && v < -10,
  },
  {
    label: '-10 - 10 (미미)',
    color: 'rgba(255, 255, 255, 0.45)',
    match: (v) => v >= -10 && v <= 10,
  },
  {
    label: '10 - 100',
    color: 'rgba(254, 202, 202, 0.75)',
    match: (v) => v > 10 && v <= 100,
  },
  {
    label: '100 - 300',
    color: 'rgba(248, 113, 113, 0.8)',
    match: (v) => v > 100 && v <= 300,
  },
  { label: '300 이상', color: 'rgba(220, 38, 38, 0.85)', match: (v) => v > 300 },
];

export function breaksForYearView(yearView: PopulationChangeYearView): {
  title: string;
  breaks: LegendBreak[];
} {
  if (yearView === 'compare') {
    return { title: '거주인구 증감 (명)', breaks: POP_CHANGE_BREAKS };
  }
  if (yearView === 'y2023') {
    return { title: '전체인구 (명)', breaks: POP_COUNT_BREAKS };
  }
  return { title: '전체인구 (명)', breaks: POP_COUNT_BREAKS };
}

export function colorForCountBreaks(value: number): string | null {
  if (!Number.isFinite(value) || value <= 0) return null;
  for (const b of POP_COUNT_BREAKS) {
    if (b.match(value)) return b.color;
  }
  return POP_COUNT_BREAKS[POP_COUNT_BREAKS.length - 1].color;
}

export function colorForChangeBreaks(value: number): string {
  for (const b of POP_CHANGE_BREAKS) {
    if (b.match(value)) return b.color;
  }
  return POP_CHANGE_BREAKS[3].color;
}
