/**
 * 하수행정 시안 — GeoServer 범례(GetLegendGraphic) 대신 쓸 색.
 * middleware가 /geoserver·/api/geoserver/legend 를 막으므로 UI에서 이 색으로 스와치를 그린다.
 * 색은 SwlMockNetworkOverlay 스타일과 맞춘다.
 */

const BY_KEY: Record<string, string> = {
  swl_pipe_lm_sba004: '#c2410c',
  swl_pipe_lm_sba903: '#E06500',
  swl_pipe_lm_sba002: '#9333ea',
  swl_pipe_lm_sba001: '#7c3aed',
  swl_pipe_lm_sba003: '#2563eb',
  swl_pipe_lm_etc: '#6b7280',
  swl_conn_ls_sba004: '#F08B5A',
  swl_conn_ls_sba003: '#5B93F5',
  swl_conn_ls_etc: '#4d4d84',
  swl_side_ls: '#0d9488',
  swl_manh_ps_smu002: '#c2410c',
  swl_manh_ps_smu001: '#2563eb',
  swl_manh_ps_smu003: '#0d9488',
  swl_manh_ps_smu004: '#7c3aed',
  swl_manh_ps_smu005: '#990000',
  swl_manh_ps_etc: '#6b7280',
  swl_spot_ps_sbd002: '#ea580c',
  swl_spot_ps_sbd001: '#3b82f6',
  swl_spot_ps_etc: '#87CEEB',
  swl_spew_ps: '#0891b2',
  swl_rsph_ps: '#0891b2',
  swl_vent_ps: '#0891b2',
  swl_clay_ps: '#0891b2',
  swl_dran_ps: '#15803d',
  swl_pump_ps: '#f59e0b',
  swl_aodp_as: '#16a34a',
  swl_dodp_as: '#22c55e',
  swl_aodr_as: '#0ea5e9',
  swl_dodr_as: '#38bdf8',
  swl_bssb_as: '#84cc16',
  swl_bssb_ps: '#65a30d',
  swl_task_as: '#f97316',
  swl_pipe_as: '#FF6B9D',
  swl_dept_ps: '#0891b2',
};

const FALLBACK = '#64748b';

/** 목업 범례 색. 하수 레이어가 아니면 null */
export function swlMockLegendColor(layerKey: string): string | null {
  const key = String(layerKey ?? '').trim().toLowerCase();
  if (!key) return null;
  if (BY_KEY[key]) return BY_KEY[key]!;
  if (key.startsWith('swl_')) return FALLBACK;
  return null;
}
