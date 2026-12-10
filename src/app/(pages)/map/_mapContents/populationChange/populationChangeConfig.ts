/** opened / ser_eng — serviceList·systemList 와 동일 */
export const POPULATION_CHANGE_OPENED_KEY = 'populationChange';

export const POPULATION_CHANGE_PANEL_DEFAULT_WIDTH = 440;
export const POPULATION_CHANGE_PANEL_MIN_WIDTH = 360;
export const POPULATION_CHANGE_PANEL_MAX_WIDTH = 560;

export const POPULATION_CHANGE_DONG_GEOJSON_URL = '/populationChange/dongguAdminDong.geojson';
export const POPULATION_CHANGE_RESIDENT_GRID_URL = '/populationChange/dongguResidentGrid.geojson';
export const POPULATION_CHANGE_FOREIGNER_GRID_URL = '/populationChange/dongguForeignerGrid.geojson';
export const POPULATION_CHANGE_FLOATING_GRID_URL = '/populationChange/dongguFloatingGrid.geojson';
export const POPULATION_CHANGE_TYPE_GEOJSON_URL =
  '/populationChange/dongguSpatialTypeCandidates.geojson';
export const POPULATION_CHANGE_TYPE_CANDIDATES_URL =
  '/populationChange/dongguSpatialTypeCandidates.json';
export const POPULATION_CHANGE_DATA_PROJECTION = 'EPSG:5187';

/** 배포 자료 주제 */
export type PopulationTopic = 'resident' | 'foreigner' | 'floating' | 'settleType';

export type PopulationGridView = 'y2023' | 'y2025' | 'delta' | 'rate';

/** 지도 표현 단위 — 격자 또는 행정동 면 */
export type PopulationMapUnit = 'grid' | 'dong';

export type PopulationSpatialTypeId =
  | 'SETTLE'
  | 'ACTIVE'
  | 'FOREIGN'
  | 'AGING'
  | 'DECLINE';

export const POPULATION_CHANGE_MAP_UNITS: {
  id: PopulationMapUnit;
  label: string;
}[] = [
  { id: 'grid', label: '격자' },
  { id: 'dong', label: '행정동' },
];

export const POPULATION_CHANGE_TOPICS: {
  id: PopulationTopic;
  label: string;
  source: string;
}[] = [
  { id: 'resident', label: '거주민', source: '2023·2025 거주민 격자 · 행정동통계' },
  { id: 'foreigner', label: '외국인', source: '2023·2025 외국인체류 격자 · 행정동통계' },
  { id: 'floating', label: '유동', source: '2023·2025 유동인구 격자' },
  { id: 'settleType', label: '정주유형', source: '정주유형별 대표격자' },
];

export const POPULATION_CHANGE_GRID_VIEWS: {
  id: PopulationGridView;
  label: string;
}[] = [
  { id: 'y2023', label: '2023' },
  { id: 'y2025', label: '2025' },
  { id: 'delta', label: '증감' },
  { id: 'rate', label: '증감율' },
];

export function gridUrlForTopic(topic: PopulationTopic): string | null {
  if (topic === 'resident') return POPULATION_CHANGE_RESIDENT_GRID_URL;
  if (topic === 'foreigner') return POPULATION_CHANGE_FOREIGNER_GRID_URL;
  if (topic === 'floating') return POPULATION_CHANGE_FLOATING_GRID_URL;
  return null;
}

/** 상세 통계 — 인구축(누구) */
export type PopulationCohortKind = 'all' | 'age' | 'sex' | 'month';

export type PopulationCohortId =
  | 'all'
  | 'age_10s'
  | 'age_65p'
  | 'age_bands'
  | 'sex_m'
  | 'sex_f'
  | 'sex_both'
  | 'month_series';

export type PopulationChartKind =
  | 'dongCompare'
  | 'dongDelta'
  | 'ageBands'
  | 'sexCompare'
  | 'monthLine';

export type PopulationMetricTopic = Exclude<PopulationTopic, 'settleType'>;

export type PopulationStatSlice = {
  id: string;
  label: string;
  topic: PopulationMetricTopic;
  cohortId: PopulationCohortId;
  mapUnit: PopulationMapUnit;
  view: PopulationGridView;
  chartKind: PopulationChartKind;
  appendixRef?: string;
  hasMap: boolean;
  dataKey: string;
};

export type PopulationStatPreset = {
  id: string;
  label: string;
  sliceId: string;
};

export const POPULATION_CHANGE_METRIC_TOPICS: {
  id: PopulationMetricTopic;
  label: string;
}[] = [
  { id: 'resident', label: '거주민' },
  { id: 'foreigner', label: '외국인' },
  { id: 'floating', label: '유동' },
];

export const POPULATION_CHANGE_COHORTS: {
  id: PopulationCohortId;
  kind: PopulationCohortKind;
  label: string;
}[] = [
  { id: 'all', kind: 'all', label: '전체' },
  { id: 'age_10s', kind: 'age', label: '10대' },
  { id: 'age_65p', kind: 'age', label: '65세 이상' },
  { id: 'age_bands', kind: 'age', label: '연령대 분포' },
  { id: 'sex_m', kind: 'sex', label: '남' },
  { id: 'sex_f', kind: 'sex', label: '여' },
  { id: 'sex_both', kind: 'sex', label: '남·여' },
  { id: 'month_series', kind: 'month', label: '월별' },
];

export const POPULATION_CHANGE_COHORT_KINDS: {
  id: PopulationCohortKind;
  label: string;
}[] = [
  { id: 'all', label: '전체' },
  { id: 'age', label: '연령' },
  { id: 'sex', label: '성별' },
  { id: 'month', label: '월' },
];

/** 허용 슬라이스 — 부록 조합의 카탈로그(메뉴 전체가 아님) */
export const POPULATION_CHANGE_STAT_SLICES: PopulationStatSlice[] = [
  {
    id: 'res-all-grid-delta',
    label: '거주민 전체 증감(격자)',
    topic: 'resident',
    cohortId: 'all',
    mapUnit: 'grid',
    view: 'delta',
    chartKind: 'dongDelta',
    appendixRef: '거주·전체',
    hasMap: true,
    dataKey: 'dong_topic',
  },
  {
    id: 'res-all-dong-delta',
    label: '거주민 전체 증감(행정동)',
    topic: 'resident',
    cohortId: 'all',
    mapUnit: 'dong',
    view: 'delta',
    chartKind: 'dongDelta',
    appendixRef: '거주·전체',
    hasMap: true,
    dataKey: 'dong_topic',
  },
  {
    id: 'res-all-dong-y2025',
    label: '거주민 전체 2025(행정동)',
    topic: 'resident',
    cohortId: 'all',
    mapUnit: 'dong',
    view: 'y2025',
    chartKind: 'dongCompare',
    appendixRef: '거주·전체',
    hasMap: true,
    dataKey: 'dong_topic',
  },
  {
    id: 'res-age10s-dong-delta',
    label: '거주민 10대 증감',
    topic: 'resident',
    cohortId: 'age_10s',
    mapUnit: 'dong',
    view: 'delta',
    chartKind: 'dongDelta',
    appendixRef: '거주·연령',
    hasMap: false,
    dataKey: 'res_age_10s_dong',
  },
  {
    id: 'res-age65p-dong-delta',
    label: '거주민 고령 증감',
    topic: 'resident',
    cohortId: 'age_65p',
    mapUnit: 'dong',
    view: 'delta',
    chartKind: 'dongDelta',
    appendixRef: '거주·고령',
    hasMap: false,
    dataKey: 'res_age_65p_dong',
  },
  {
    id: 'res-agebands-dong-y2025',
    label: '거주민 연령대 분포',
    topic: 'resident',
    cohortId: 'age_bands',
    mapUnit: 'dong',
    view: 'y2025',
    chartKind: 'ageBands',
    appendixRef: '거주·연령대',
    hasMap: false,
    dataKey: 'res_age_bands',
  },
  {
    id: 'res-sex-dong-y2025',
    label: '거주민 남·여',
    topic: 'resident',
    cohortId: 'sex_both',
    mapUnit: 'dong',
    view: 'y2025',
    chartKind: 'sexCompare',
    appendixRef: '거주·성별',
    hasMap: false,
    dataKey: 'res_sex_dong',
  },
  {
    id: 'res-sex-m-dong-delta',
    label: '거주민 남 증감',
    topic: 'resident',
    cohortId: 'sex_m',
    mapUnit: 'dong',
    view: 'delta',
    chartKind: 'dongDelta',
    appendixRef: '거주·성별',
    hasMap: false,
    dataKey: 'res_sex_m_dong',
  },
  {
    id: 'res-sex-f-dong-delta',
    label: '거주민 여 증감',
    topic: 'resident',
    cohortId: 'sex_f',
    mapUnit: 'dong',
    view: 'delta',
    chartKind: 'dongDelta',
    appendixRef: '거주·성별',
    hasMap: false,
    dataKey: 'res_sex_f_dong',
  },
  {
    id: 'for-all-dong-delta',
    label: '외국인 전체 증감(행정동)',
    topic: 'foreigner',
    cohortId: 'all',
    mapUnit: 'dong',
    view: 'delta',
    chartKind: 'dongDelta',
    appendixRef: '외국인·전체',
    hasMap: true,
    dataKey: 'dong_topic',
  },
  {
    id: 'for-all-grid-delta',
    label: '외국인 전체 증감(격자)',
    topic: 'foreigner',
    cohortId: 'all',
    mapUnit: 'grid',
    view: 'delta',
    chartKind: 'dongDelta',
    appendixRef: '외국인·전체',
    hasMap: true,
    dataKey: 'dong_topic',
  },
  {
    id: 'for-all-dong-rate',
    label: '외국인 전체 증감율',
    topic: 'foreigner',
    cohortId: 'all',
    mapUnit: 'dong',
    view: 'rate',
    chartKind: 'dongDelta',
    appendixRef: '외국인·전체',
    hasMap: true,
    dataKey: 'dong_topic',
  },
  {
    id: 'fl-all-grid-delta',
    label: '유동 전체 증감(격자)',
    topic: 'floating',
    cohortId: 'all',
    mapUnit: 'grid',
    view: 'delta',
    chartKind: 'dongDelta',
    appendixRef: '유동·전체',
    hasMap: true,
    dataKey: 'dong_topic',
  },
  {
    id: 'fl-month-series',
    label: '유동 월별',
    topic: 'floating',
    cohortId: 'month_series',
    mapUnit: 'dong',
    view: 'y2025',
    chartKind: 'monthLine',
    appendixRef: '유동·월',
    hasMap: false,
    dataKey: 'fl_month_series',
  },
];

export const POPULATION_CHANGE_STAT_PRESETS: PopulationStatPreset[] = [
  { id: 'preset_res_delta', label: '전체 증감', sliceId: 'res-all-dong-delta' },
  { id: 'preset_age_10s', label: '10대 변화', sliceId: 'res-age10s-dong-delta' },
  { id: 'preset_age_65p', label: '고령 비중', sliceId: 'res-age65p-dong-delta' },
  { id: 'preset_age_bands', label: '연령대', sliceId: 'res-agebands-dong-y2025' },
  { id: 'preset_sex', label: '남·여', sliceId: 'res-sex-dong-y2025' },
  { id: 'preset_foreign_up', label: '외국인↑', sliceId: 'for-all-dong-rate' },
  { id: 'preset_float_month', label: '월별 유동', sliceId: 'fl-month-series' },
];

export function cohortMeta(id: PopulationCohortId) {
  return POPULATION_CHANGE_COHORTS.find((c) => c.id === id) ?? null;
}

export function findStatSlice(id: string | null | undefined) {
  if (!id) return null;
  return POPULATION_CHANGE_STAT_SLICES.find((s) => s.id === id) ?? null;
}

export function findStatPreset(id: string | null | undefined) {
  if (!id) return null;
  return POPULATION_CHANGE_STAT_PRESETS.find((p) => p.id === id) ?? null;
}

export function presetForSlice(sliceId: string | null | undefined) {
  if (!sliceId) return null;
  return POPULATION_CHANGE_STAT_PRESETS.find((p) => p.sliceId === sliceId) ?? null;
}

/** 축 선택 → 허용 슬라이스 1건 (없으면 null) */
export function resolveStatSlice(args: {
  topic: PopulationMetricTopic;
  cohortId: PopulationCohortId;
  mapUnit: PopulationMapUnit;
  view: PopulationGridView;
}): PopulationStatSlice | null {
  return (
    POPULATION_CHANGE_STAT_SLICES.find(
      (s) =>
        s.topic === args.topic &&
        s.cohortId === args.cohortId &&
        s.mapUnit === args.mapUnit &&
        s.view === args.view
    ) ?? null
  );
}

export function allowedCohortsForTopic(topic: PopulationMetricTopic): PopulationCohortId[] {
  const ids = new Set(
    POPULATION_CHANGE_STAT_SLICES.filter((s) => s.topic === topic).map((s) => s.cohortId)
  );
  return POPULATION_CHANGE_COHORTS.map((c) => c.id).filter((id) => ids.has(id));
}

export function allowedMapUnits(args: {
  topic: PopulationMetricTopic;
  cohortId: PopulationCohortId;
}): PopulationMapUnit[] {
  const units = new Set(
    POPULATION_CHANGE_STAT_SLICES.filter(
      (s) => s.topic === args.topic && s.cohortId === args.cohortId
    ).map((s) => s.mapUnit)
  );
  return POPULATION_CHANGE_MAP_UNITS.map((u) => u.id).filter((id) => units.has(id));
}

export function allowedViews(args: {
  topic: PopulationMetricTopic;
  cohortId: PopulationCohortId;
  mapUnit: PopulationMapUnit;
}): PopulationGridView[] {
  const views = new Set(
    POPULATION_CHANGE_STAT_SLICES.filter(
      (s) =>
        s.topic === args.topic && s.cohortId === args.cohortId && s.mapUnit === args.mapUnit
    ).map((s) => s.view)
  );
  return POPULATION_CHANGE_GRID_VIEWS.map((v) => v.id).filter((id) => views.has(id));
}

/** 축을 바꿀 때 가장 가까운 허용 슬라이스 */
export function nearestStatSlice(args: {
  topic: PopulationMetricTopic;
  cohortId: PopulationCohortId;
  mapUnit: PopulationMapUnit;
  view: PopulationGridView;
}): PopulationStatSlice | null {
  const exact = resolveStatSlice(args);
  if (exact) return exact;

  const sameCohort = POPULATION_CHANGE_STAT_SLICES.filter(
    (s) => s.topic === args.topic && s.cohortId === args.cohortId
  );
  if (sameCohort.length === 0) {
    return POPULATION_CHANGE_STAT_SLICES.find((s) => s.topic === args.topic) ?? null;
  }
  const sameUnit = sameCohort.find((s) => s.mapUnit === args.mapUnit);
  if (sameUnit) return sameUnit;
  return sameCohort[0] ?? null;
}
