import {
  DONG_STAT_ROWS,
  dongMetric,
  type DongStatRow,
} from './populationChangeMockData';
import type {
  PopulationGridView,
  PopulationMetricTopic,
  PopulationStatSlice,
} from './populationChangeConfig';

export type SliceDongRow = {
  name: string;
  v2023: number;
  v2025: number;
  delta: number;
  rate: number;
};

export type SliceAgeBandRow = {
  band: string;
  v2023: number;
  v2025: number;
  delta: number;
};

export type SliceSexRow = {
  name: string;
  m2023: number;
  m2025: number;
  f2023: number;
  f2025: number;
};

export type SliceMonthPoint = {
  month: string;
  v2023: number;
  v2025: number;
};

function rateOf(a: number, b: number): number {
  if (!Number.isFinite(a) || a === 0) return 0;
  return ((b - a) / a) * 100;
}

/** 보고서 감각의 연령·성별 목데이터 (동별 비중 스케일) */
const AGE_10S_SHARE = 0.08;
const AGE_65P_SHARE_2023 = 0.166;
const AGE_65P_SHARE_2025 = 0.198;
const MALE_SHARE = 0.51;

function scaleDong(
  row: DongStatRow,
  share2023: number,
  share2025: number
): SliceDongRow {
  const v2023 = Math.round(row.r2023 * share2023);
  const v2025 = Math.round(row.r2025 * share2025);
  const delta = v2025 - v2023;
  return { name: row.name, v2023, v2025, delta, rate: rateOf(v2023, v2025) };
}

function dongTopicRows(topic: PopulationMetricTopic): SliceDongRow[] {
  return DONG_STAT_ROWS.map((row) => {
    const v2023 = dongMetric(row, topic, '2023');
    const v2025 = dongMetric(row, topic, '2025');
    const delta = dongMetric(row, topic, 'delta');
    const rate = dongMetric(row, topic, 'rate');
    return { name: row.name, v2023, v2025, delta, rate };
  });
}

const RES_AGE_10S_DONG: SliceDongRow[] = DONG_STAT_ROWS.map((r) =>
  scaleDong(r, AGE_10S_SHARE, AGE_10S_SHARE * 0.92)
);

const RES_AGE_65P_DONG: SliceDongRow[] = DONG_STAT_ROWS.map((r) =>
  scaleDong(r, AGE_65P_SHARE_2023, AGE_65P_SHARE_2025)
);

const RES_SEX_M_DONG: SliceDongRow[] = DONG_STAT_ROWS.map((r) =>
  scaleDong(r, MALE_SHARE, MALE_SHARE * 0.99)
);

const RES_SEX_F_DONG: SliceDongRow[] = DONG_STAT_ROWS.map((r) =>
  scaleDong(r, 1 - MALE_SHARE, (1 - MALE_SHARE) * 1.01)
);

export const RES_SEX_DONG: SliceSexRow[] = DONG_STAT_ROWS.map((r) => {
  const m2023 = Math.round(r.r2023 * MALE_SHARE);
  const m2025 = Math.round(r.r2025 * MALE_SHARE * 0.99);
  const f2023 = Math.round(r.r2023 * (1 - MALE_SHARE));
  const f2025 = Math.round(r.r2025 * (1 - MALE_SHARE) * 1.01);
  return { name: r.name, m2023, m2025, f2023, f2025 };
});

/** 동구 합 기준 연령대 분포 목데이터 */
export const RES_AGE_BANDS: SliceAgeBandRow[] = [
  { band: '0~9세', v2023: 9800, v2025: 9100, delta: -700 },
  { band: '10대', v2023: 11800, v2025: 10800, delta: -1000 },
  { band: '20대', v2023: 16200, v2025: 15100, delta: -1100 },
  { band: '30대', v2023: 20100, v2025: 18900, delta: -1200 },
  { band: '40대', v2023: 22800, v2025: 21500, delta: -1300 },
  { band: '50대', v2023: 24100, v2025: 23600, delta: -500 },
  { band: '60~64', v2023: 11200, v2025: 12100, delta: 900 },
  { band: '65세+', v2023: 25287, v2025: 29592, delta: 4305 },
];

export const FL_MONTH_SERIES: SliceMonthPoint[] = [
  { month: '1월', v2023: 468000, v2025: 472000 },
  { month: '2월', v2023: 455000, v2025: 461000 },
  { month: '3월', v2023: 479000, v2025: 486000 },
  { month: '4월', v2023: 488000, v2025: 495000 },
  { month: '5월', v2023: 496000, v2025: 504000 },
  { month: '6월', v2023: 492000, v2025: 499000 },
  { month: '7월', v2023: 501000, v2025: 508000 },
  { month: '8월', v2023: 498000, v2025: 506000 },
  { month: '9월', v2023: 490000, v2025: 497000 },
  { month: '10월', v2023: 485000, v2025: 493000 },
  { month: '11월', v2023: 480000, v2025: 488000 },
  { month: '12월', v2023: 472000, v2025: 479000 },
];

export function sliceDongRows(slice: PopulationStatSlice): SliceDongRow[] {
  switch (slice.dataKey) {
    case 'dong_topic':
      return dongTopicRows(slice.topic);
    case 'res_age_10s_dong':
      return RES_AGE_10S_DONG;
    case 'res_age_65p_dong':
      return RES_AGE_65P_DONG;
    case 'res_sex_m_dong':
      return RES_SEX_M_DONG;
    case 'res_sex_f_dong':
      return RES_SEX_F_DONG;
    default:
      return [];
  }
}

export function sliceValue(row: SliceDongRow, view: PopulationGridView): number {
  if (view === 'y2023') return row.v2023;
  if (view === 'y2025') return row.v2025;
  if (view === 'delta') return row.delta;
  return row.rate;
}

export function ageBandsForScope(dongName: string | null): SliceAgeBandRow[] {
  if (!dongName) return RES_AGE_BANDS;
  const row = DONG_STAT_ROWS.find((r) => r.name === dongName);
  if (!row) return RES_AGE_BANDS;
  const total = DONG_STAT_ROWS.reduce((sum, r) => sum + r.r2025, 0);
  const scale = total === 0 ? 1 : row.r2025 / total;
  return RES_AGE_BANDS.map((band) => {
    const v2023 = Math.round(band.v2023 * scale);
    const v2025 = Math.round(band.v2025 * scale);
    return { band: band.band, v2023, v2025, delta: v2025 - v2023 };
  });
}

export function ageDongRows(focus: '10s' | '65p'): SliceDongRow[] {
  return focus === '10s' ? RES_AGE_10S_DONG : RES_AGE_65P_DONG;
}

export function sexDongRows(focus: 'm' | 'f'): SliceDongRow[] {
  return focus === 'm' ? RES_SEX_M_DONG : RES_SEX_F_DONG;
}

export function sexTotals(dongName: string | null) {
  const rows = dongName ? RES_SEX_DONG.filter((r) => r.name === dongName) : RES_SEX_DONG;
  return rows.reduce(
    (acc, r) => ({
      m2023: acc.m2023 + r.m2023,
      m2025: acc.m2025 + r.m2025,
      f2023: acc.f2023 + r.f2023,
      f2025: acc.f2025 + r.f2025,
    }),
    { m2023: 0, m2025: 0, f2023: 0, f2025: 0 }
  );
}
