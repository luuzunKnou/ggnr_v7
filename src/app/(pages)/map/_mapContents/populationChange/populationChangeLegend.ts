import type { PopulationGridView, PopulationTopic } from './populationChangeConfig';
import { SPATIAL_TYPES } from './populationChangeMockData';

export type LegendBreak = {
  label: string;
  color: string;
  match: (value: number) => boolean;
};

/** 값이 0인 칸 — 주제·연도·증감·증감율 공통으로 연하게 */
export const ZERO_FILL_COLOR = 'rgba(226, 232, 240, 0.18)';

export const POP_COUNT_BREAKS: LegendBreak[] = [
  { label: '0', color: ZERO_FILL_COLOR, match: (v) => v === 0 },
  { label: '1 – 69', color: 'rgba(198, 239, 206, 0.82)', match: (v) => v > 0 && v <= 69 },
  { label: '70 – 166', color: 'rgba(160, 221, 170, 0.84)', match: (v) => v > 69 && v <= 166 },
  { label: '167 – 289', color: 'rgba(115, 195, 130, 0.86)', match: (v) => v > 166 && v <= 289 },
  { label: '290 – 468', color: 'rgba(74, 168, 95, 0.88)', match: (v) => v > 289 && v <= 468 },
  { label: '469 – 692', color: 'rgba(46, 140, 70, 0.9)', match: (v) => v > 468 && v <= 692 },
  { label: '693 – 957', color: 'rgba(28, 115, 55, 0.9)', match: (v) => v > 692 && v <= 957 },
  { label: '958 이상', color: 'rgba(16, 90, 42, 0.92)', match: (v) => v > 957 },
];

/** 유동은 값이 커서 별도 구간 */
export const FLOAT_COUNT_BREAKS: LegendBreak[] = [
  { label: '0', color: ZERO_FILL_COLOR, match: (v) => v === 0 },
  { label: '1 – 200', color: 'rgba(191, 219, 254, 0.75)', match: (v) => v > 0 && v <= 200 },
  { label: '201 – 500', color: 'rgba(147, 197, 253, 0.8)', match: (v) => v > 200 && v <= 500 },
  { label: '501 – 1,000', color: 'rgba(96, 165, 250, 0.82)', match: (v) => v > 500 && v <= 1000 },
  { label: '1,001 – 2,000', color: 'rgba(59, 130, 246, 0.85)', match: (v) => v > 1000 && v <= 2000 },
  { label: '2,001 – 4,000', color: 'rgba(37, 99, 235, 0.88)', match: (v) => v > 2000 && v <= 4000 },
  { label: '4,001 이상', color: 'rgba(30, 64, 175, 0.9)', match: (v) => v > 4000 },
];

export const POP_CHANGE_BREAKS: LegendBreak[] = [
  { label: '−300 미만', color: 'rgba(37, 99, 235, 0.85)', match: (v) => v < -300 },
  { label: '−300 – −100', color: 'rgba(96, 165, 250, 0.8)', match: (v) => v >= -300 && v < -100 },
  { label: '−100 – −10', color: 'rgba(191, 219, 254, 0.75)', match: (v) => v >= -100 && v < -10 },
  { label: '0', color: ZERO_FILL_COLOR, match: (v) => v === 0 },
  { label: '−10 – 10', color: 'rgba(255, 255, 255, 0.45)', match: (v) => v !== 0 && v >= -10 && v <= 10 },
  { label: '10 – 100', color: 'rgba(254, 202, 202, 0.75)', match: (v) => v > 10 && v <= 100 },
  { label: '100 – 300', color: 'rgba(248, 113, 113, 0.8)', match: (v) => v > 100 && v <= 300 },
  { label: '300 이상', color: 'rgba(220, 38, 38, 0.85)', match: (v) => v > 300 },
];

export const FLOAT_CHANGE_BREAKS: LegendBreak[] = [
  { label: '−2,000 미만', color: 'rgba(37, 99, 235, 0.85)', match: (v) => v < -2000 },
  { label: '−2,000 – −500', color: 'rgba(96, 165, 250, 0.8)', match: (v) => v >= -2000 && v < -500 },
  { label: '−500 – −50', color: 'rgba(191, 219, 254, 0.75)', match: (v) => v >= -500 && v < -50 },
  { label: '0', color: ZERO_FILL_COLOR, match: (v) => v === 0 },
  { label: '−50 – 50', color: 'rgba(255, 255, 255, 0.45)', match: (v) => v !== 0 && v >= -50 && v <= 50 },
  { label: '50 – 500', color: 'rgba(254, 202, 202, 0.75)', match: (v) => v > 50 && v <= 500 },
  { label: '500 – 2,000', color: 'rgba(248, 113, 113, 0.8)', match: (v) => v > 500 && v <= 2000 },
  { label: '2,000 이상', color: 'rgba(220, 38, 38, 0.85)', match: (v) => v > 2000 },
];

export const POP_RATE_BREAKS: LegendBreak[] = [
  { label: '−20% 미만', color: 'rgba(30, 64, 175, 0.88)', match: (v) => v < -20 },
  { label: '−20% – −10%', color: 'rgba(59, 130, 246, 0.82)', match: (v) => v >= -20 && v < -10 },
  { label: '−10% – −3%', color: 'rgba(147, 197, 253, 0.78)', match: (v) => v >= -10 && v < -3 },
  { label: '0', color: ZERO_FILL_COLOR, match: (v) => v === 0 },
  { label: '−3% – 3%', color: 'rgba(255, 255, 255, 0.45)', match: (v) => v !== 0 && v >= -3 && v <= 3 },
  { label: '3% – 10%', color: 'rgba(252, 165, 165, 0.78)', match: (v) => v > 3 && v <= 10 },
  { label: '10% – 20%', color: 'rgba(248, 113, 113, 0.82)', match: (v) => v > 10 && v <= 20 },
  { label: '20% 이상', color: 'rgba(185, 28, 28, 0.88)', match: (v) => v > 20 },
];

/** 행정동 합계 — 거주민 */
export const DONG_RESIDENT_COUNT_BREAKS: LegendBreak[] = [
  { label: '0', color: ZERO_FILL_COLOR, match: (v) => v === 0 },
  { label: '1 – 8,000', color: 'rgba(198, 239, 206, 0.82)', match: (v) => v > 0 && v <= 8000 },
  { label: '8,001 – 12,000', color: 'rgba(160, 221, 170, 0.84)', match: (v) => v > 8000 && v <= 12000 },
  { label: '12,001 – 16,000', color: 'rgba(115, 195, 130, 0.86)', match: (v) => v > 12000 && v <= 16000 },
  { label: '16,001 – 20,000', color: 'rgba(74, 168, 95, 0.88)', match: (v) => v > 16000 && v <= 20000 },
  { label: '20,001 – 28,000', color: 'rgba(46, 140, 70, 0.9)', match: (v) => v > 20000 && v <= 28000 },
  { label: '28,001 이상', color: 'rgba(16, 90, 42, 0.92)', match: (v) => v > 28000 },
];

/** 행정동 합계 — 외국인 */
export const DONG_FOREIGN_COUNT_BREAKS: LegendBreak[] = [
  { label: '0', color: ZERO_FILL_COLOR, match: (v) => v === 0 },
  { label: '1 – 300', color: 'rgba(198, 239, 206, 0.82)', match: (v) => v > 0 && v <= 300 },
  { label: '301 – 600', color: 'rgba(160, 221, 170, 0.84)', match: (v) => v > 300 && v <= 600 },
  { label: '601 – 1,000', color: 'rgba(115, 195, 130, 0.86)', match: (v) => v > 600 && v <= 1000 },
  { label: '1,001 – 2,000', color: 'rgba(74, 168, 95, 0.88)', match: (v) => v > 1000 && v <= 2000 },
  { label: '2,001 – 4,000', color: 'rgba(46, 140, 70, 0.9)', match: (v) => v > 2000 && v <= 4000 },
  { label: '4,001 이상', color: 'rgba(16, 90, 42, 0.92)', match: (v) => v > 4000 },
];

/** 행정동 합계 — 유동 */
export const DONG_FLOAT_COUNT_BREAKS: LegendBreak[] = [
  { label: '0', color: ZERO_FILL_COLOR, match: (v) => v === 0 },
  { label: '1 – 3만', color: 'rgba(191, 219, 254, 0.75)', match: (v) => v > 0 && v <= 30000 },
  { label: '3만 – 4.5만', color: 'rgba(147, 197, 253, 0.8)', match: (v) => v > 30000 && v <= 45000 },
  { label: '4.5만 – 6만', color: 'rgba(96, 165, 250, 0.82)', match: (v) => v > 45000 && v <= 60000 },
  { label: '6만 – 8만', color: 'rgba(59, 130, 246, 0.85)', match: (v) => v > 60000 && v <= 80000 },
  { label: '8만 – 10만', color: 'rgba(37, 99, 235, 0.88)', match: (v) => v > 80000 && v <= 100000 },
  { label: '10만 이상', color: 'rgba(30, 64, 175, 0.9)', match: (v) => v > 100000 },
];

function colorFrom(breaks: LegendBreak[], value: number, allowZero = false): string | null {
  if (!Number.isFinite(value)) return null;
  if (!allowZero && value < 0 && breaks === POP_COUNT_BREAKS) return null;
  if (!allowZero && value < 0 && breaks === FLOAT_COUNT_BREAKS) return null;
  for (const b of breaks) {
    if (b.match(value)) return b.color;
  }
  return breaks[breaks.length - 1].color;
}

export function colorForCount(topic: PopulationTopic, value: number): string | null {
  if (topic === 'floating') return colorFrom(FLOAT_COUNT_BREAKS, value);
  return colorFrom(POP_COUNT_BREAKS, value);
}

export function colorForDongCount(topic: PopulationTopic, value: number): string | null {
  if (value === 0) return ZERO_FILL_COLOR;
  if (topic === 'floating') return colorFrom(DONG_FLOAT_COUNT_BREAKS, value);
  if (topic === 'foreigner') return colorFrom(DONG_FOREIGN_COUNT_BREAKS, value);
  return colorFrom(DONG_RESIDENT_COUNT_BREAKS, value);
}

export function colorForChange(topic: PopulationTopic, value: number): string {
  if (value === 0) return ZERO_FILL_COLOR;
  const breaks = topic === 'floating' ? FLOAT_CHANGE_BREAKS : POP_CHANGE_BREAKS;
  return colorFrom(breaks, value, true) ?? 'rgba(255, 255, 255, 0.45)';
}

export function colorForRate(value: number): string {
  if (value === 0) return ZERO_FILL_COLOR;
  return colorFrom(POP_RATE_BREAKS, value, true) ?? 'rgba(255, 255, 255, 0.45)';
}

export function colorForTypeId(id: string | undefined): string {
  return SPATIAL_TYPES.find((t) => t.id === id)?.color ?? 'rgba(148, 163, 184, 0.55)';
}

/** 유형 내 순위 → 3단계 명암 (유형 간 점수 비교 없음) */
export function settleTypeRankBand(rank: number): 1 | 2 | 3 {
  if (rank <= 5) return 1;
  if (rank <= 15) return 2;
  return 3;
}

function parseRgba(color: string): { r: number; g: number; b: number; a: number } | null {
  const m = color.match(
    /rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)/i
  );
  if (!m) return null;
  return {
    r: Number(m[1]),
    g: Number(m[2]),
    b: Number(m[3]),
    a: m[4] != null ? Number(m[4]) : 1,
  };
}

/** 유형 색을 순위에 따라 진함(1~5)·중간(6~15)·옅음(16~30)으로 */
export function colorForTypeRank(typeCd: string | undefined, rank: number): string {
  const base = colorForTypeId(typeCd);
  const rgba = parseRgba(base);
  if (!rgba) return base;
  const band = settleTypeRankBand(rank);
  if (band === 1) return `rgba(${rgba.r}, ${rgba.g}, ${rgba.b}, 0.9)`;
  if (band === 2) {
    const mix = 0.35;
    const r = Math.round(rgba.r * (1 - mix) + 255 * mix);
    const g = Math.round(rgba.g * (1 - mix) + 255 * mix);
    const b = Math.round(rgba.b * (1 - mix) + 255 * mix);
    return `rgba(${r}, ${g}, ${b}, 0.78)`;
  }
  const mix = 0.62;
  const r = Math.round(rgba.r * (1 - mix) + 255 * mix);
  const g = Math.round(rgba.g * (1 - mix) + 255 * mix);
  const b = Math.round(rgba.b * (1 - mix) + 255 * mix);
  return `rgba(${r}, ${g}, ${b}, 0.62)`;
}

export const SETTLE_TYPE_RANK_LEGEND: { label: string; band: 1 | 2 | 3 }[] = [
  { label: '1~5위', band: 1 },
  { label: '6~15위', band: 2 },
  { label: '16~30위', band: 3 },
];

/** SHP·속성 컬럼 안내 (부록) */
export const SETTLE_TYPE_SHP_COLUMNS: { field: string; desc: string }[] = [
  { field: 'grid_cd', desc: '격자 코드' },
  { field: 'type_cd / type_nm', desc: '정주유형 코드·명칭' },
  { field: 'rank', desc: '해당 유형 안에서의 순위 (유형 간 비교 아님)' },
  { field: 'score', desc: '해당 유형 안 점수' },
  { field: 'main_yn', desc: '본문 대표격자 여부 (Y=대표, N=후보)' },
  { field: 'adm_dong', desc: '행정동' },
  { field: 'lot_addr', desc: '지번 주소' },
  { field: 'basis', desc: '선정 근거·요약 문구' },
  { field: 'r23_c / r25_c / rchg_c', desc: '중심 거주 2023·2025·증감' },
  { field: 'r23_n / r25_n / rchg_n / rchgrt_n', desc: '근린 거주·증감·증감율' },
  { field: 'f23_c / f25_c / fchg_c', desc: '외국인(해당 유형)' },
  { field: 'in23 / in25 / inchg', desc: '유입(활동거점형)' },
  { field: 'age_rt_n / act_res', desc: '근린 고령률·활동/거주 배율' },
];

export function breaksForTopicView(
  topic: PopulationTopic,
  gridView: PopulationGridView,
  mapUnit: 'grid' | 'dong' = 'grid'
): { title: string; unit: string; breaks: LegendBreak[] } {
  if (topic === 'settleType') {
    return {
      title: '정주유형',
      unit: '',
      breaks: SPATIAL_TYPES.map((t) => ({
        label: t.label,
        color: t.color,
        match: () => false,
      })),
    };
  }
  const unitName = mapUnit === 'dong' ? '행정동면' : '격자';
  if (gridView === 'delta') {
    return {
      title: `증감 · ${unitName}`,
      unit: '명',
      breaks: topic === 'floating' ? FLOAT_CHANGE_BREAKS : POP_CHANGE_BREAKS,
    };
  }
  if (gridView === 'rate') {
    return { title: `증감율 · ${unitName}`, unit: '%', breaks: POP_RATE_BREAKS };
  }
  const year = gridView === 'y2023' ? '2023' : '2025';
  if (mapUnit === 'dong') {
    const breaks =
      topic === 'floating'
        ? DONG_FLOAT_COUNT_BREAKS
        : topic === 'foreigner'
          ? DONG_FOREIGN_COUNT_BREAKS
          : DONG_RESIDENT_COUNT_BREAKS;
    return { title: `${year} · ${unitName}`, unit: '명', breaks };
  }
  return {
    title: `${year} · ${unitName}`,
    unit: '명',
    breaks: topic === 'floating' ? FLOAT_COUNT_BREAKS : POP_COUNT_BREAKS,
  };
}
