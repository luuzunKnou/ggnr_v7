/** opened / ser_eng — serviceList·systemList 와 동일 */
export const POPULATION_CHANGE_OPENED_KEY = 'populationChange';

export const POPULATION_CHANGE_PANEL_DEFAULT_WIDTH = 440;
export const POPULATION_CHANGE_PANEL_MIN_WIDTH = 400;
export const POPULATION_CHANGE_PANEL_MAX_WIDTH = 560;

/** 점용·사유지와 같이 목록 오른쪽에 붙는 상세 */
export const POPULATION_CHANGE_DETAIL_DEFAULT_WIDTH = 360;
export const POPULATION_CHANGE_DETAIL_MIN_WIDTH = 320;
export const POPULATION_CHANGE_DETAIL_MAX_WIDTH = 480;

export const POPULATION_CHANGE_DATA_PROJECTION = 'EPSG:5187';

/** 배포 자료 주제 */
export type PopulationTopic = 'resident' | 'foreigner' | 'floating' | 'settleType';

export type PopulationMetricTopic = Exclude<PopulationTopic, 'settleType'>;

export type PopulationGridView = 'y2023' | 'y2025' | 'delta' | 'rate';

/** 지도 표현 단위 — 격자 또는 행정동 면 */
export type PopulationMapUnit = 'grid' | 'dong';

export type PopulationSpatialTypeId =
  | 'SETTLE'
  | 'ACTIVE'
  | 'FOREIGN'
  | 'AGING'
  | 'DECLINE';

/** 누구(인구축) */
export type PopulationWhoId =
  | 'all'
  | 'sex_m'
  | 'sex_f'
  | 'age_0'
  | 'age_10'
  | 'age_20'
  | 'age_30'
  | 'age_40'
  | 'age_50'
  | 'age_60'
  | 'age_70'
  | 'age_65'
  | 'age_u20'
  | 'age_60p'
  | 'month_01'
  | 'month_02'
  | 'month_03'
  | 'month_04'
  | 'month_05'
  | 'month_06'
  | 'month_07'
  | 'month_08'
  | 'month_09'
  | 'month_10'
  | 'month_11'
  | 'month_12';

export const POPULATION_CHANGE_MAP_UNITS: {
  id: PopulationMapUnit;
  label: string;
}[] = [
  { id: 'grid', label: '격자' },
  { id: 'dong', label: '행정동면' },
];

export const POPULATION_CHANGE_TOPICS: {
  id: PopulationTopic;
  label: string;
  hint: string;
}[] = [
  { id: 'resident', label: '거주민', hint: '주민등록 기준 거주 인구' },
  { id: 'foreigner', label: '외국인', hint: '등록 외국인 인구' },
  { id: 'floating', label: '유동', hint: '생활·유동 인구 (월별)' },
  { id: 'settleType', label: '정주유형', hint: '유형별 후보 격자' },
];

/** 자료 연도 — 늘어나면 여기만 추가 (표시 select·비교 기간) */
export const POPULATION_CHANGE_YEARS: {
  id: Extract<PopulationGridView, 'y2023' | 'y2025'>;
  label: string;
}[] = [
  { id: 'y2023', label: '2023' },
  { id: 'y2025', label: '2025' },
];

export const POPULATION_CHANGE_COMPARE_MODES: {
  id: Extract<PopulationGridView, 'delta' | 'rate'>;
  label: string;
}[] = [
  { id: 'delta', label: '증감' },
  { id: 'rate', label: '증감율' },
];

export const POPULATION_CHANGE_GRID_VIEWS: {
  id: PopulationGridView;
  label: string;
}[] = [
  ...POPULATION_CHANGE_YEARS.map((y) => ({ id: y.id, label: y.label })),
  ...POPULATION_CHANGE_COMPARE_MODES,
];

export function populationChangeYearLabel(yearId: string): string {
  return POPULATION_CHANGE_YEARS.find((y) => y.id === yearId)?.label ?? yearId;
}

export function populationChangeCompareRangeLabel(
  fromId?: string | null,
  toId?: string | null
): string {
  const from =
    populationChangeYearLabel(fromId ?? POPULATION_CHANGE_YEARS[0]?.id ?? 'y2023');
  const to = populationChangeYearLabel(
    toId ?? POPULATION_CHANGE_YEARS[POPULATION_CHANGE_YEARS.length - 1]?.id ?? 'y2025'
  );
  return `${from} → ${to}`;
}

/** 조회지표 select 옵션 — 연도·증감·증감율 (비교 구간 문구 없음) */
export function populationChangeViewSelectOptions(
  allowed: PopulationGridView[]
): { id: PopulationGridView; label: string }[] {
  return POPULATION_CHANGE_GRID_VIEWS.filter((v) => allowed.includes(v.id));
}

/** 결과·상세 표에서 조회지표에 맞춘 열 */
export type PopulationMetricColumn =
  | { key: 'year'; label: string; view: Extract<PopulationGridView, 'y2023' | 'y2025'> }
  | { key: 'from'; label: string; view: Extract<PopulationGridView, 'y2023' | 'y2025'> }
  | { key: 'to'; label: string; view: Extract<PopulationGridView, 'y2023' | 'y2025'> }
  | { key: 'delta'; label: string }
  | { key: 'rate'; label: string }
  | { key: 'month'; label: string };

export function populationChangeMetricColumns(
  gridView: PopulationGridView,
  opts?: {
    monthMode?: boolean;
    compareFrom?: string | null;
    compareTo?: string | null;
  }
): PopulationMetricColumn[] {
  if (opts?.monthMode) return [{ key: 'month', label: '인구' }];
  if (gridView === 'y2023' || gridView === 'y2025') {
    return [
      {
        key: 'year',
        label: populationChangeYearLabel(gridView),
        view: gridView,
      },
    ];
  }
  const fromId = opts?.compareFrom ?? POPULATION_CHANGE_YEARS[0]?.id ?? 'y2023';
  const toId =
    opts?.compareTo ??
    POPULATION_CHANGE_YEARS[POPULATION_CHANGE_YEARS.length - 1]?.id ??
    'y2025';
  const fromView = (fromId === 'y2025' ? 'y2025' : 'y2023') as 'y2023' | 'y2025';
  const toView = (toId === 'y2023' ? 'y2023' : 'y2025') as 'y2023' | 'y2025';
  return [
    { key: 'from', label: populationChangeYearLabel(fromView), view: fromView },
    { key: 'to', label: populationChangeYearLabel(toView), view: toView },
    gridView === 'rate'
      ? { key: 'rate', label: '증감율' }
      : { key: 'delta', label: '증감' },
  ];
}

export const POPULATION_CHANGE_WHOS: {
  id: PopulationWhoId;
  label: string;
  group: 'all' | 'age' | 'sex' | 'month';
}[] = [
  { id: 'all', label: '전체', group: 'all' },
  { id: 'sex_m', label: '남', group: 'sex' },
  { id: 'sex_f', label: '여', group: 'sex' },
  { id: 'age_0', label: '10세 미만', group: 'age' },
  { id: 'age_10', label: '10대', group: 'age' },
  { id: 'age_20', label: '20대', group: 'age' },
  { id: 'age_30', label: '30대', group: 'age' },
  { id: 'age_40', label: '40대', group: 'age' },
  { id: 'age_50', label: '50대', group: 'age' },
  { id: 'age_60', label: '60대', group: 'age' },
  { id: 'age_70', label: '70세 이상', group: 'age' },
  { id: 'age_65', label: '65세 초과', group: 'age' },
  { id: 'age_u20', label: '20세 미만', group: 'age' },
  { id: 'age_60p', label: '60세 이상', group: 'age' },
  { id: 'month_01', label: '1월', group: 'month' },
  { id: 'month_02', label: '2월', group: 'month' },
  { id: 'month_03', label: '3월', group: 'month' },
  { id: 'month_04', label: '4월', group: 'month' },
  { id: 'month_05', label: '5월', group: 'month' },
  { id: 'month_06', label: '6월', group: 'month' },
  { id: 'month_07', label: '7월', group: 'month' },
  { id: 'month_08', label: '8월', group: 'month' },
  { id: 'month_09', label: '9월', group: 'month' },
  { id: 'month_10', label: '10월', group: 'month' },
  { id: 'month_11', label: '11월', group: 'month' },
  { id: 'month_12', label: '12월', group: 'month' },
];

const RESIDENT_WHOS: PopulationWhoId[] = [
  'all',
  'sex_m',
  'sex_f',
  'age_0',
  'age_10',
  'age_20',
  'age_30',
  'age_40',
  'age_50',
  'age_60',
  'age_70',
  'age_65',
];

const FOREIGNER_WHOS: PopulationWhoId[] = [
  'all',
  'sex_m',
  'sex_f',
  'age_u20',
  'age_20',
  'age_30',
  'age_40',
  'age_50',
  'age_60p',
];

const FLOATING_WHOS: PopulationWhoId[] = [
  'all',
  'month_01',
  'month_02',
  'month_03',
  'month_04',
  'month_05',
  'month_06',
  'month_07',
  'month_08',
  'month_09',
  'month_10',
  'month_11',
  'month_12',
];

export function allowedWhosForTopic(topic: PopulationMetricTopic): PopulationWhoId[] {
  if (topic === 'resident') return RESIDENT_WHOS;
  if (topic === 'foreigner') return FOREIGNER_WHOS;
  return FLOATING_WHOS;
}

export function whoMeta(id: PopulationWhoId) {
  return POPULATION_CHANGE_WHOS.find((w) => w.id === id) ?? null;
}

export function viewsForWho(who: PopulationWhoId): PopulationGridView[] {
  if (who.startsWith('month_')) return ['y2025'];
  return ['y2023', 'y2025', 'delta', 'rate'];
}
