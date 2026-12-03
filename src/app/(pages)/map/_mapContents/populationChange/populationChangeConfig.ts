/** opened / ser_eng — serviceList·systemList 와 동일 */
export const POPULATION_CHANGE_OPENED_KEY = 'populationChange';

export const POPULATION_CHANGE_PANEL_DEFAULT_WIDTH = 420;
export const POPULATION_CHANGE_PANEL_MIN_WIDTH = 360;
export const POPULATION_CHANGE_PANEL_MAX_WIDTH = 560;

export const POPULATION_CHANGE_DONG_GEOJSON_URL = '/populationChange/dongguAdminDong.geojson';
export const POPULATION_CHANGE_GRID_GEOJSON_URL = '/populationChange/dongguResidentGrid.geojson';
export const POPULATION_CHANGE_DATA_PROJECTION = 'EPSG:5187';

export type PopulationChangeTab = 'resident' | 'foreigner' | 'floating';
export type PopulationChangeSpaceMode = 'grid' | 'dong';
/** 거주 비교 — 단일 연도 또는 2023→2025 증감 */
export type PopulationChangeYearView = 'y2023' | 'y2025' | 'compare';

export const POPULATION_CHANGE_TABS: { id: PopulationChangeTab; label: string }[] = [
  { id: 'resident', label: '거주민' },
  { id: 'foreigner', label: '외국인' },
  { id: 'floating', label: '유동변화' },
];

export const POPULATION_CHANGE_YEAR_VIEWS: {
  id: PopulationChangeYearView;
  label: string;
}[] = [
  { id: 'y2023', label: '2023' },
  { id: 'y2025', label: '2025' },
  { id: 'compare', label: '비교(증감)' },
];
