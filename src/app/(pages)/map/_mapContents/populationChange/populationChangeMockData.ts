import type { PopulationChangeTab } from './populationChangeConfig';

/**
 * 거주민 통계 제목 = 부록도 A 41장.
 * UI는 긴 스크롤 목록 대신 분류별 Select(optgroup)로 고른다.
 */
export type ResidentStatId = string;

export type StatTitle = {
  id: ResidentStatId;
  /** 부록 번호 예: A-1 */
  code: string;
  label: string;
  group: string;
  basis: string;
};

const G_COUNT = '인원·연령';
const G_RATIO = '비율·성비';
const G_HOUSE = '세대·가구';
const G_CHANGE = '시계열·증감(격자)';
const G_DONG = '행정동';

function t(
  code: string,
  label: string,
  group: string,
  basis = '부록도 거주인구'
): StatTitle {
  return { id: code, code, label: `${code}. ${label}`, group, basis };
}

/** 부록도 A. 거주인구 41장 */
export const RESIDENT_STAT_TITLES: StatTitle[] = [
  t('A-1', '2025년 전체 거주인구', G_COUNT),
  t('A-2', '2025년 10세 미만 거주인구', G_COUNT),
  t('A-3', '2025년 10대 거주인구', G_COUNT),
  t('A-4', '2025년 20대 거주인구', G_COUNT),
  t('A-5', '2025년 30대 거주인구', G_COUNT),
  t('A-6', '2025년 60대 거주인구', G_COUNT),
  t('A-7', '2025년 70세 이상 거주인구', G_COUNT),
  t('A-8', '2025년 20세 미만 거주인구', G_COUNT),
  t('A-9', '2025년 영유아(0~6세) 거주인구', G_COUNT),
  t('A-10', '2025년 초등학령(6~11세) 거주인구', G_COUNT),
  t('A-11', '2025년 학령(7~18세) 거주인구', G_COUNT),
  t('A-12', '2025년 청년(20~34세) 거주인구', G_COUNT),
  t('A-13', '2025년 핵심생산(35~49세) 거주인구', G_COUNT),
  t('A-14', '2025년 장년(50~64세) 거주인구', G_COUNT),
  t('A-15', '2025년 고령(65세 이상) 거주인구', G_COUNT),
  t('A-16', '2025년 초고령(75세 이상) 거주인구', G_COUNT),
  t('A-17', '2025년 후기고령(85세 이상) 거주인구', G_COUNT),
  t('A-18', '2025년 피부양 연령 거주인구', G_COUNT),
  t('A-19', '2025년 아동·청소년(0~19세) 비율', G_RATIO),
  t('A-20', '2025년 청년(20~34세) 비율', G_RATIO),
  t('A-21', '2025년 고령(65세 이상) 비율', G_RATIO),
  t('A-22', '2025년 초고령(75세 이상) 비율', G_RATIO),
  t('A-23', '2025년 부양부담비율', G_RATIO),
  t('A-24', '2025년 성비(여성 100명당 남성)', G_RATIO),
  t('A-25', '2025년 주민등록 세대수', G_HOUSE),
  t('A-26', '2025년 1인가구', G_HOUSE),
  t('A-27', '2025년 다인가구', G_HOUSE),
  t('A-28', '2025년 1인가구 비율', G_HOUSE),
  t('A-29', '2023년 전체 거주인구', G_CHANGE),
  t('A-30', '거주인구 증감(2023→2025)', G_CHANGE),
  t('A-31', '고령 거주인구 증감(2023→2025)', G_CHANGE),
  t('A-32', '청년 거주인구 증감(2023→2025)', G_CHANGE),
  t('A-33', '20세 미만 거주인구 증감(2023→2025)', G_CHANGE),
  t('A-34', '2025년 행정동별 거주인구', G_DONG),
  t('A-35', '2023년 행정동별 거주인구', G_DONG),
  t('A-36', '행정동별 거주인구 증감(2023→2025)', G_DONG),
  t('A-37', '행정동별 거주인구 증감률(2023→2025)', G_DONG),
  t('A-38', '2025년 행정동별 거주인구 남성 비율', G_DONG),
  t('A-39', '2023년 행정동별 거주인구 남성 비율', G_DONG),
  t('A-40', '2025년 행정동별 합산 인구(거주+외국인)', G_DONG),
  t('A-41', '행정동별 합산 인구 증감(2023→2025)', G_DONG),
];

export const RESIDENT_STAT_GROUPS = [G_COUNT, G_RATIO, G_HOUSE, G_CHANGE, G_DONG];

export const TAB_STAT_TITLES: Record<PopulationChangeTab, StatTitle[]> = {
  resident: RESIDENT_STAT_TITLES,
  foreigner: [],
  floating: [],
};

/** 표 요약-1 계열 */
export const SUMMARY_KPI_ROWS = [
  { label: '거주민(연말)', y2023: '152,287', y2025: '149,257', delta: '−3,030' },
  { label: '외국인 체류', y2023: '7,485', y2025: '11,074', delta: '+3,589' },
  { label: '합산 인구', y2023: '159,772', y2025: '160,331', delta: '+559' },
  { label: '65세 이상 비중(%)', y2023: '16.6', y2025: '19.8', delta: '+3.2%p' },
  { label: '일평균 유입', y2023: '485,297', y2025: '492,267', delta: '+6,970' },
];

/** 행정동별 거주 — SHP 배포값과 동일 */
export type DongResidentRow = {
  name: string;
  y2023: number;
  y2025: number;
  delta: number;
  share2025: number;
};

export const DONG_RESIDENT_ROWS: DongResidentRow[] = [
  { name: '방어동', y2023: 37972, y2025: 36790, delta: -1182, share2025: 24.6 },
  { name: '남목2동', y2023: 25847, y2025: 26413, delta: 566, share2025: 17.7 },
  { name: '전하2동', y2023: 19353, y2025: 18977, delta: -376, share2025: 12.7 },
  { name: '화정동', y2023: 18361, y2025: 17727, delta: -634, share2025: 11.9 },
  { name: '전하1동', y2023: 15144, y2025: 15215, delta: 71, share2025: 10.2 },
  { name: '남목3동', y2023: 11276, y2025: 10781, delta: -495, share2025: 7.2 },
  { name: '대송동', y2023: 10805, y2025: 10379, delta: -426, share2025: 7.0 },
  { name: '남목1동', y2023: 8221, y2025: 7889, delta: -332, share2025: 5.3 },
  { name: '일산동', y2023: 5308, y2025: 5086, delta: -222, share2025: 3.4 },
];

/** 연령대 구성 목업(보고서 성격 프로토) */
export const AGE_BAND_2025 = [
  { label: '10세미만', value: 8 },
  { label: '10대', value: 10 },
  { label: '20대', value: 11 },
  { label: '30대', value: 12 },
  { label: '40대', value: 15 },
  { label: '50대', value: 16 },
  { label: '60대', value: 15 },
  { label: '70세이상', value: 13 },
];

export const GREEN_SCALE = [
  'rgba(220, 252, 231, 0.85)',
  'rgba(187, 247, 208, 0.85)',
  'rgba(134, 239, 172, 0.85)',
  'rgba(74, 222, 128, 0.85)',
  'rgba(34, 197, 94, 0.85)',
  'rgba(22, 163, 74, 0.9)',
  'rgba(21, 128, 61, 0.92)',
];

export function colorForCount(value: number, min: number, max: number): string {
  if (!Number.isFinite(value) || max <= min) return GREEN_SCALE[0];
  const t01 = Math.min(1, Math.max(0, (value - min) / (max - min)));
  const idx = Math.min(GREEN_SCALE.length - 1, Math.floor(t01 * (GREEN_SCALE.length - 1)));
  return GREEN_SCALE[idx];
}

export function colorForChange(value: number): string {
  if (value < -300) return 'rgba(37, 99, 235, 0.85)';
  if (value < -100) return 'rgba(96, 165, 250, 0.8)';
  if (value < -10) return 'rgba(191, 219, 254, 0.75)';
  if (value <= 10) return 'rgba(255, 255, 255, 0.55)';
  if (value <= 100) return 'rgba(254, 202, 202, 0.75)';
  if (value <= 300) return 'rgba(248, 113, 113, 0.8)';
  return 'rgba(220, 38, 38, 0.85)';
}

/** 프로토: 행정동 지도에 바로 연결하는 부록 코드 */
export const MAP_READY_STAT_IDS = new Set(['A-1', 'A-29', 'A-30', 'A-34', 'A-35', 'A-36']);
