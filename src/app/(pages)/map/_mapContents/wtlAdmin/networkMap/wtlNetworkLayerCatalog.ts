import {
  getWtlNetMapSource,
  getWtlNetMapSources,
  listWtlNetSameKorTables,
  wtlNetKorNameForTable,
} from './wtlNetworkMapSources'

/** ê´ë§ì¡°í íìëª â layer ì¤í¤ë§ íì´ë¸Â·ì©ë ì¡°ê±´ */

/** key = tables.json define_table_name (ìë¬¸ì). ë¯¸ë±ë¡ í­ëª©ì íì í¤ */
export const WTL_NET_LAYER_KEYS = [
  'wtl_pipe_lm_etc',
  'wtl_pipe_lm_saa004',
  'wtl_pipe_lm_saa003',
  'wtl_sply_ls',
  'wtl_valv_ps',
  'wtl_manh_ps',
  'wtl_head_ps',
  'wtl_gain_ps',
  'wtl_puri_as',
  'wtl_serv_ps',
  'wtl_pres_ps',
  'wtl_rsrv_ps',
  'wtl_fire_ps',
  'wtl_flow_ps',
  'wtl_prga_ps',
  'cus_cctv_ps',
  'wtl_wtsa_as',
  'wtl_wtssa_as',
  'wtl_wtsba_as',
  'wtl_meta_ps',
  'ììì ë³´í¸êµ¬ì­',
  'ê³µì¥ì¤ë¦½ ì íì§ì­',
  'wtl_pipe_ps',
  'wtl_leak_ps',
  'wtl_task_as',
  // 하수행정 관망조회 (출처 그룹과 무관, layer 스키마 실존만)
  'swl_pipe_lm_sba004',
  'swl_pipe_lm_sba003',
  'swl_pipe_lm_etc',
  'swl_pipe_lm_sba002',
  'swl_pipe_lm_sba001',
  'swl_pipe_lm_sba903',
  'swl_pipe_as',
  'swl_conn_ls_sba004',
  'swl_conn_ls_sba003',
  'swl_conn_ls_etc',
  'swl_side_ls',
  'swl_manh_ps_smu002',
  'swl_manh_ps_smu001',
  'swl_manh_ps_etc',
  'swl_manh_ps_smu005',
  'swl_manh_ps_smu004',
  'swl_manh_ps_smu003',
  'swl_spot_ps_sbd002',
  'swl_spot_ps_sbd001',
  'swl_spot_ps_etc',
  'swl_spew_ps',
  'swl_rsph_ps',
  'swl_vent_ps',
  'swl_clay_ps',
  'swl_dran_ps',
  'swl_pump_ps',
  'swl_aodp_as',
  'swl_dodp_as',
  'swl_aodr_as',
  'swl_dodr_as',
  'swl_bssb_ps',
  'swl_bssb_as',
  'swl_dept_ps',
  'swl_task_as',
] as const

export type WtlNetLayerKey = (typeof WTL_NET_LAYER_KEYS)[number]

export type WtlNetGeomKind = 'line' | 'point' | 'area'

export type WtlNetLayerDef = {
  key: WtlNetLayerKey
  /** ë¬¼ë¦¬ ì¡°í íì´ë¸ (ê´ë¡ ë¶í ì wtl_pipe_lm + saa) */
  table: string | null
  /** tables.json define_table_name (íìÂ·ì ë ¬ ë©í) */
  defineTable?: string | null
  geomKind: WtlNetGeomKind
  /** wtl_pipe_lm ì©ë ì½ë. null=ì ì²´, 'other'=ë°°ìÂ·ì¡ìÂ·ê¸ì ì ì¸ */
  saa?: 'SAA003' | 'SAA004' | 'SAA005' | 'other' | null
  /** 분할 조건(테이블 접두 없는 SQL·CQL 공통). 하수 sba·smu·sbd 분할 */
  cond?: string
  /** ëª©ë¡ íì ì¹¼ë¼ (ìì¼ë©´ ê³µíµ ê¸°ë³¸) */
  nameExpr?: string
  diameterCol?: string | null
  materialCol?: string | null
  lengthCol?: string | null
  yearCol?: string | null
  /** falseë©´ hjd_cde ìì */
  hasHjd?: boolean
}

/** ë°°ìÂ·ì¡ìÂ·ê¸ì ì¸ ê´ë¡ */
const PIPE_OTHER_SAA = `COALESCE(saa_cde,'') NOT IN ('SAA003','SAA004','SAA005')`

export const WTL_NET_LAYER_DEFS: readonly WtlNetLayerDef[] = [
  {
    key: 'wtl_pipe_lm_etc',
    table: 'wtl_pipe_lm',
    defineTable: 'wtl_pipe_lm_etc',
    geomKind: 'line',
    saa: 'other',
    nameExpr: `COALESCE(NULLIF(trim(pip_lbl),''), NULLIF(trim(ftr_idn::text),''), ogc_fid::text)`,
    diameterCol: 'std_dip',
    materialCol: 'mop_cde',
    lengthCol: 'byc_len',
    yearCol: 'ist_ymd',
  },
  {
    key: 'wtl_pipe_lm_saa004',
    table: 'wtl_pipe_lm',
    defineTable: 'wtl_pipe_lm_saa004',
    geomKind: 'line',
    saa: 'SAA004',
    nameExpr: `COALESCE(NULLIF(trim(pip_lbl),''), NULLIF(trim(ftr_idn::text),''), ogc_fid::text)`,
    diameterCol: 'std_dip',
    materialCol: 'mop_cde',
    lengthCol: 'byc_len',
    yearCol: 'ist_ymd',
  },
  {
    key: 'wtl_pipe_lm_saa003',
    table: 'wtl_pipe_lm',
    defineTable: 'wtl_pipe_lm_saa003',
    geomKind: 'line',
    saa: 'SAA003',
    nameExpr: `COALESCE(NULLIF(trim(pip_lbl),''), NULLIF(trim(ftr_idn::text),''), ogc_fid::text)`,
    diameterCol: 'std_dip',
    materialCol: 'mop_cde',
    lengthCol: 'byc_len',
    yearCol: 'ist_ymd',
  },
  {
    key: 'wtl_sply_ls',
    table: 'wtl_sply_ls',
    defineTable: 'wtl_sply_ls',
    geomKind: 'line',
    saa: null,
    nameExpr: `COALESCE(NULLIF(trim(pip_lbl),''), NULLIF(trim(ftr_idn::text),''), ogc_fid::text)`,
    diameterCol: 'std_dip',
    materialCol: 'mop_cde',
    lengthCol: 'byc_len',
    yearCol: 'ist_ymd',
  },
  {
    key: 'wtl_valv_ps',
    table: 'wtl_valv_ps',
    defineTable: 'wtl_valv_ps',
    geomKind: 'point',
    nameExpr: `COALESCE(NULLIF(trim(ftr_idn::text),''), ogc_fid::text)`,
    diameterCol: 'std_dip',
    materialCol: 'mop_cde',
    lengthCol: null,
    yearCol: 'ist_ymd',
  },
  {
    key: 'wtl_manh_ps',
    table: 'wtl_manh_ps',
    defineTable: 'wtl_manh_ps',
    geomKind: 'point',
    nameExpr: `COALESCE(NULLIF(trim(ftr_idn::text),''), ogc_fid::text)`,
    diameterCol: null,
    materialCol: null,
    lengthCol: null,
    yearCol: 'ist_ymd',
  },
  {
    key: 'wtl_head_ps',
    table: 'wtl_head_ps',
    defineTable: 'wtl_head_ps',
    /** tables.json define_table_shp_type=POLYGON. hea_nam 값이 비어 있어 관리번호로 대체 */
    geomKind: 'area',
    nameExpr: `COALESCE(NULLIF(trim(hea_nam),''), NULLIF(trim(ftr_idn::text),''), ogc_fid::text)`,
    diameterCol: null,
    materialCol: null,
    lengthCol: null,
    yearCol: 'fns_ymd',
  },
  {
    key: 'wtl_gain_ps',
    table: 'wtl_gain_ps',
    defineTable: 'wtl_gain_ps',
    /** tables.json define_table_shp_type=POINT */
    geomKind: 'point',
    nameExpr: `COALESCE(NULLIF(trim(gai_nam),''), NULLIF(trim(ftr_idn::text),''), ogc_fid::text)`,
    diameterCol: null,
    materialCol: null,
    lengthCol: null,
    yearCol: 'fns_ymd',
  },
  {
    key: 'wtl_puri_as',
    table: 'wtl_puri_as',
    defineTable: 'wtl_puri_as',
    /** tables.json define_table_shp_type=POLYGON */
    geomKind: 'area',
    nameExpr: `COALESCE(NULLIF(trim(pur_nam),''), NULLIF(trim(ftr_idn::text),''), ogc_fid::text)`,
    diameterCol: null,
    materialCol: null,
    lengthCol: null,
    yearCol: 'fns_ymd',
  },
  {
    key: 'wtl_serv_ps',
    table: 'wtl_serv_ps',
    defineTable: 'wtl_serv_ps',
    /** tables.json define_table_shp_type=POINT */
    geomKind: 'point',
    nameExpr: `COALESCE(NULLIF(trim(srv_nam),''), NULLIF(trim(ftr_idn::text),''), ogc_fid::text)`,
    diameterCol: null,
    materialCol: null,
    lengthCol: null,
    yearCol: 'fns_ymd',
  },
  {
    key: 'wtl_pres_ps',
    table: 'wtl_pres_ps',
    defineTable: 'wtl_pres_ps',
    /** tables.json define_table_shp_type=POINT */
    geomKind: 'point',
    nameExpr: `COALESCE(NULLIF(trim(prs_nam),''), NULLIF(trim(ftr_idn::text),''), ogc_fid::text)`,
    diameterCol: null,
    materialCol: null,
    lengthCol: null,
    yearCol: 'fns_ymd',
  },
  {
    key: 'wtl_rsrv_ps',
    table: 'wtl_rsrv_ps',
    defineTable: 'wtl_rsrv_ps',
    /** 논리키 POINT. 한글명 remap(wtl_tank_ps)은 POLYGON — 클릭순위는 물리 shp_type */
    geomKind: 'point',
    nameExpr: `COALESCE(NULLIF(trim(rsr_nam),''), NULLIF(trim(ftr_idn::text),''), ogc_fid::text)`,
    diameterCol: null,
    materialCol: null,
    lengthCol: null,
    yearCol: 'fns_ymd',
  },
  {
    key: 'wtl_fire_ps',
    table: 'wtl_fire_ps',
    defineTable: 'wtl_fire_ps',
    geomKind: 'point',
    nameExpr: `COALESCE(NULLIF(trim(ftr_idn::text),''), ogc_fid::text)`,
    diameterCol: 'std_dip',
    materialCol: 'mof_cde',
    lengthCol: null,
    yearCol: 'ist_ymd',
  },
  {
    key: 'wtl_flow_ps',
    table: 'wtl_flow_ps',
    defineTable: 'wtl_flow_ps',
    geomKind: 'point',
    nameExpr: `COALESCE(NULLIF(trim(ftr_idn::text),''), ogc_fid::text)`,
    diameterCol: 'std_dip',
    materialCol: 'mof_cde',
    lengthCol: null,
    yearCol: 'ist_ymd',
  },
  {
    key: 'wtl_prga_ps',
    table: 'wtl_prga_ps',
    defineTable: 'wtl_prga_ps',
    geomKind: 'point',
    nameExpr: `COALESCE(NULLIF(trim(ftr_idn::text),''), ogc_fid::text)`,
    diameterCol: 'std_dip',
    materialCol: 'mof_cde',
    lengthCol: null,
    yearCol: 'ist_ymd',
  },
  {
    key: 'cus_cctv_ps',
    table: 'cus_cctv_ps',
    defineTable: 'cus_cctv_ps',
    geomKind: 'point',
    nameExpr: `COALESCE(NULLIF(trim(ftr_idn::text),''), ogc_fid::text)`,
    diameterCol: null,
    materialCol: null,
    lengthCol: null,
    yearCol: null,
    hasHjd: false,
  },
  {
    key: 'wtl_wtsa_as',
    table: 'wtl_wtsa_as',
    defineTable: 'wtl_wtsa_as',
    geomKind: 'area',
    nameExpr: `COALESCE(NULLIF(trim(wsg_nam),''), NULLIF(trim(ftr_idn::text),''), ogc_fid::text)`,
    diameterCol: null,
    materialCol: null,
    lengthCol: null,
    yearCol: null,
    hasHjd: false,
  },
  {
    key: 'wtl_wtssa_as',
    table: 'wtl_wtssa_as',
    defineTable: 'wtl_wtssa_as',
    geomKind: 'area',
    nameExpr: `COALESCE(NULLIF(trim(wsb_nam),''), NULLIF(trim(ftr_idn::text),''), ogc_fid::text)`,
    diameterCol: null,
    materialCol: null,
    lengthCol: null,
    yearCol: null,
    hasHjd: false,
  },
  {
    key: 'wtl_wtsba_as',
    table: 'wtl_wtsba_as',
    defineTable: 'wtl_wtsba_as',
    geomKind: 'area',
    nameExpr: `COALESCE(NULLIF(trim(wbb_nam),''), NULLIF(trim(ftr_idn::text),''), ogc_fid::text)`,
    diameterCol: null,
    materialCol: null,
    lengthCol: null,
    yearCol: null,
    hasHjd: false,
  },
  {
    key: 'wtl_meta_ps',
    table: 'wtl_meta_ps',
    defineTable: 'wtl_meta_ps',
    geomKind: 'point',
    nameExpr: `COALESCE(NULLIF(trim(met_num),''), NULLIF(trim(hom_num),''), NULLIF(trim(ftr_idn::text),''), ogc_fid::text)`,
    diameterCol: 'met_dip',
    materialCol: 'mof_cde',
    lengthCol: null,
    yearCol: 'ist_ymd',
  },
  { key: 'ììì ë³´í¸êµ¬ì­', table: null, geomKind: 'area' },
  { key: 'ê³µì¥ì¤ë¦½ ì íì§ì­', table: null, geomKind: 'area' },
  {
    key: 'wtl_pipe_ps',
    table: 'wtl_pipe_ps',
    defineTable: 'wtl_pipe_ps',
    geomKind: 'point',
    nameExpr: `ogc_fid::text`,
    diameterCol: null,
    materialCol: null,
    lengthCol: null,
    yearCol: null,
    hasHjd: false,
  },
  {
    key: 'wtl_leak_ps',
    table: 'wtl_leak_ps',
    defineTable: 'wtl_leak_ps',
    geomKind: 'point',
    nameExpr: `COALESCE(NULLIF(trim(ftr_idn::text),''), ogc_fid::text)`,
    diameterCol: 'std_dip',
    materialCol: 'mop_cde',
    lengthCol: null,
    yearCol: 'lek_ymd',
  },
  {
    key: 'wtl_task_as',
    table: 'wtl_task_as',
    defineTable: 'wtl_task_as',
    geomKind: 'area',
    nameExpr: `COALESCE(NULLIF(trim(cons_name),''), NULLIF(trim(cons_code),''), ogc_fid::text)`,
    diameterCol: null,
    materialCol: null,
    lengthCol: null,
    yearCol: 'jb_date',
    hasHjd: false,
  },
  {
    key: 'swl_pipe_lm_sba004',
    table: 'swl_pipe_lm',
    defineTable: 'swl_pipe_lm_sba004',
    geomKind: 'line',
    cond: `sba_cde IN ('SBA004','SBA904','SBA905')`,
    nameExpr: `COALESCE(NULLIF(trim(pip_lbl),''), NULLIF(trim(ftr_idn::text),''), ogc_fid::text)`,
    diameterCol: 'std_dip',
    materialCol: 'mop_cde',
    lengthCol: 'byc_len',
    yearCol: 'ist_ymd',
  },
  {
    key: 'swl_pipe_lm_sba903',
    table: 'swl_pipe_lm',
    defineTable: 'swl_pipe_lm_sba903',
    geomKind: 'line',
    cond: `sba_cde = 'SBA903'`,
    nameExpr: `COALESCE(NULLIF(trim(pip_lbl),''), NULLIF(trim(ftr_idn::text),''), ogc_fid::text)`,
    diameterCol: 'std_dip',
    materialCol: 'mop_cde',
    lengthCol: 'byc_len',
    yearCol: 'ist_ymd',
  },
  {
    key: 'swl_pipe_as',
    table: 'swl_pipe_as',
    defineTable: 'swl_pipe_as',
    geomKind: 'area',
    nameExpr: `COALESCE(NULLIF(trim(ftr_idn::text),''), ogc_fid::text)`,
    diameterCol: null,
    materialCol: null,
    lengthCol: null,
    yearCol: null,
    hasHjd: false,
  },
  {
    key: 'swl_pipe_lm_sba003',
    table: 'swl_pipe_lm',
    defineTable: 'swl_pipe_lm_sba003',
    geomKind: 'line',
    cond: `sba_cde IN ('SBA003','SBA906')`,
    nameExpr: `COALESCE(NULLIF(trim(pip_lbl),''), NULLIF(trim(ftr_idn::text),''), ogc_fid::text)`,
    diameterCol: 'std_dip',
    materialCol: 'mop_cde',
    lengthCol: 'byc_len',
    yearCol: 'ist_ymd',
  },
  {
    key: 'swl_pipe_lm_sba002',
    table: 'swl_pipe_lm',
    defineTable: 'swl_pipe_lm_sba002',
    geomKind: 'line',
    cond: `sba_cde IN ('SBA002','SBA907','SBA908')`,
    nameExpr: `COALESCE(NULLIF(trim(pip_lbl),''), NULLIF(trim(ftr_idn::text),''), ogc_fid::text)`,
    diameterCol: 'std_dip',
    materialCol: 'mop_cde',
    lengthCol: 'byc_len',
    yearCol: 'ist_ymd',
  },
  {
    key: 'swl_pipe_lm_sba001',
    table: 'swl_pipe_lm',
    defineTable: 'swl_pipe_lm_sba001',
    geomKind: 'line',
    cond: `sba_cde IN ('SBA001','SBA913')`,
    nameExpr: `COALESCE(NULLIF(trim(pip_lbl),''), NULLIF(trim(ftr_idn::text),''), ogc_fid::text)`,
    diameterCol: 'std_dip',
    materialCol: 'mop_cde',
    lengthCol: 'byc_len',
    yearCol: 'ist_ymd',
  },
  {
    key: 'swl_pipe_lm_etc',
    table: 'swl_pipe_lm',
    defineTable: 'swl_pipe_lm_etc',
    geomKind: 'line',
    cond: `sba_cde = 'SBA000'`,
    nameExpr: `COALESCE(NULLIF(trim(pip_lbl),''), NULLIF(trim(ftr_idn::text),''), ogc_fid::text)`,
    diameterCol: 'std_dip',
    materialCol: 'mop_cde',
    lengthCol: 'byc_len',
    yearCol: 'ist_ymd',
  },
  {
    key: 'swl_conn_ls_sba004',
    table: 'swl_conn_ls',
    defineTable: 'swl_conn_ls_sba004',
    geomKind: 'line',
    cond: `sba_cde = 'SBA004'`,
    nameExpr: `COALESCE(NULLIF(trim(pip_lbl),''), NULLIF(trim(ftr_idn::text),''), ogc_fid::text)`,
    diameterCol: 'std_dip',
    materialCol: 'mop_cde',
    lengthCol: 'byc_len',
    yearCol: 'ist_ymd',
  },
  {
    key: 'swl_conn_ls_sba003',
    table: 'swl_conn_ls',
    defineTable: 'swl_conn_ls_sba003',
    geomKind: 'line',
    cond: `sba_cde = 'SBA003'`,
    nameExpr: `COALESCE(NULLIF(trim(pip_lbl),''), NULLIF(trim(ftr_idn::text),''), ogc_fid::text)`,
    diameterCol: 'std_dip',
    materialCol: 'mop_cde',
    lengthCol: 'byc_len',
    yearCol: 'ist_ymd',
  },
  {
    key: 'swl_conn_ls_etc',
    table: 'swl_conn_ls',
    defineTable: 'swl_conn_ls_etc',
    geomKind: 'line',
    cond: `sba_cde IN ('SBA000','SBA900')`,
    nameExpr: `COALESCE(NULLIF(trim(pip_lbl),''), NULLIF(trim(ftr_idn::text),''), ogc_fid::text)`,
    diameterCol: 'std_dip',
    materialCol: 'mop_cde',
    lengthCol: 'byc_len',
    yearCol: 'ist_ymd',
  },
  {
    key: 'swl_side_ls',
    table: 'swl_side_ls',
    defineTable: 'swl_side_ls',
    geomKind: 'line',
    nameExpr: `COALESCE(NULLIF(trim(ftr_idn::text),''), ogc_fid::text)`,
    diameterCol: 'std_dip',
    materialCol: 'mop_cde',
    lengthCol: 'byc_len',
    yearCol: 'ist_ymd',
  },
  {
    key: 'swl_manh_ps_smu002',
    table: 'swl_manh_ps',
    defineTable: 'swl_manh_ps_smu002',
    geomKind: 'point',
    cond: `smu_cde = 'SMU002'`,
    nameExpr: `COALESCE(NULLIF(trim(ftr_idn::text),''), ogc_fid::text)`,
    diameterCol: 'man_dip',
    materialCol: null,
    lengthCol: null,
    yearCol: 'ist_ymd',
  },
  {
    key: 'swl_manh_ps_smu001',
    table: 'swl_manh_ps',
    defineTable: 'swl_manh_ps_smu001',
    geomKind: 'point',
    cond: `smu_cde = 'SMU001'`,
    nameExpr: `COALESCE(NULLIF(trim(ftr_idn::text),''), ogc_fid::text)`,
    diameterCol: 'man_dip',
    materialCol: null,
    lengthCol: null,
    yearCol: 'ist_ymd',
  },
  {
    key: 'swl_manh_ps_smu005',
    table: 'swl_manh_ps',
    defineTable: 'swl_manh_ps_smu005',
    geomKind: 'point',
    cond: `smu_cde = 'SMU005'`,
    nameExpr: `COALESCE(NULLIF(trim(ftr_idn::text),''), ogc_fid::text)`,
    diameterCol: 'man_dip',
    materialCol: null,
    lengthCol: null,
    yearCol: 'ist_ymd',
  },
  {
    key: 'swl_manh_ps_smu003',
    table: 'swl_manh_ps',
    defineTable: 'swl_manh_ps_smu003',
    geomKind: 'point',
    cond: `smu_cde = 'SMU003'`,
    nameExpr: `COALESCE(NULLIF(trim(ftr_idn::text),''), ogc_fid::text)`,
    diameterCol: 'man_dip',
    materialCol: null,
    lengthCol: null,
    yearCol: 'ist_ymd',
  },
  {
    key: 'swl_manh_ps_smu004',
    table: 'swl_manh_ps',
    defineTable: 'swl_manh_ps_smu004',
    geomKind: 'point',
    cond: `smu_cde = 'SMU004'`,
    nameExpr: `COALESCE(NULLIF(trim(ftr_idn::text),''), ogc_fid::text)`,
    diameterCol: 'man_dip',
    materialCol: null,
    lengthCol: null,
    yearCol: 'ist_ymd',
  },
  {
    key: 'swl_manh_ps_etc',
    table: 'swl_manh_ps',
    defineTable: 'swl_manh_ps_etc',
    geomKind: 'point',
    cond: `COALESCE(smu_cde,'') NOT IN ('SMU001','SMU002','SMU003','SMU004','SMU005')`,
    nameExpr: `COALESCE(NULLIF(trim(ftr_idn::text),''), ogc_fid::text)`,
    diameterCol: 'man_dip',
    materialCol: null,
    lengthCol: null,
    yearCol: 'ist_ymd',
  },
  {
    key: 'swl_spot_ps_sbd002',
    table: 'swl_spot_ps',
    defineTable: 'swl_spot_ps_sbd002',
    geomKind: 'point',
    cond: `sbd_cde = 'SBD002'`,
    nameExpr: `COALESCE(NULLIF(trim(ftr_idn::text),''), ogc_fid::text)`,
    diameterCol: 'spt_dip',
    materialCol: 'mop_cde',
    lengthCol: null,
    yearCol: 'ist_ymd',
  },
  {
    key: 'swl_spot_ps_sbd001',
    table: 'swl_spot_ps',
    defineTable: 'swl_spot_ps_sbd001',
    geomKind: 'point',
    cond: `sbd_cde IN ('SBD001','SBD003','SBD900','SBD901')`,
    nameExpr: `COALESCE(NULLIF(trim(ftr_idn::text),''), ogc_fid::text)`,
    diameterCol: 'spt_dip',
    materialCol: 'mop_cde',
    lengthCol: null,
    yearCol: 'ist_ymd',
  },
  {
    key: 'swl_spot_ps_etc',
    table: 'swl_spot_ps',
    defineTable: 'swl_spot_ps_etc',
    geomKind: 'point',
    cond: `COALESCE(sbd_cde,'') NOT IN ('SBD001','SBD002','SBD003','SBD900','SBD901')`,
    nameExpr: `COALESCE(NULLIF(trim(ftr_idn::text),''), ogc_fid::text)`,
    diameterCol: 'spt_dip',
    materialCol: 'mop_cde',
    lengthCol: null,
    yearCol: 'ist_ymd',
  },
  {
    key: 'swl_spew_ps',
    table: 'swl_spew_ps',
    defineTable: 'swl_spew_ps',
    geomKind: 'point',
    nameExpr: `COALESCE(NULLIF(trim(riv_nam),''), NULLIF(trim(ftr_idn::text),''), ogc_fid::text)`,
    diameterCol: 'spw_dip',
    materialCol: null,
    lengthCol: null,
    yearCol: 'ist_ymd',
  },
  {
    key: 'swl_rsph_ps',
    table: 'swl_rsph_ps',
    defineTable: 'swl_rsph_ps',
    geomKind: 'point',
    nameExpr: `COALESCE(NULLIF(trim(ftr_idn::text),''), ogc_fid::text)`,
    diameterCol: 'sph_dip',
    materialCol: 'mop_cde',
    lengthCol: null,
    yearCol: 'ist_ymd',
  },
  {
    key: 'swl_vent_ps',
    table: 'swl_vent_ps',
    defineTable: 'swl_vent_ps',
    geomKind: 'point',
    nameExpr: `COALESCE(NULLIF(trim(ftr_idn::text),''), ogc_fid::text)`,
    diameterCol: 'vnt_dip',
    materialCol: 'mop_cde',
    lengthCol: null,
    yearCol: 'ist_ymd',
  },
  {
    key: 'swl_clay_ps',
    table: 'swl_clay_ps',
    defineTable: 'swl_clay_ps',
    geomKind: 'point',
    nameExpr: `COALESCE(NULLIF(trim(ftr_idn::text),''), ogc_fid::text)`,
    diameterCol: null,
    materialCol: null,
    lengthCol: null,
    yearCol: 'ist_ymd',
  },
  {
    key: 'swl_dran_ps',
    table: 'swl_dran_ps',
    defineTable: 'swl_dran_ps',
    geomKind: 'point',
    nameExpr: `COALESCE(NULLIF(trim(drn_nam),''), NULLIF(trim(ftr_idn::text),''), ogc_fid::text)`,
    diameterCol: null,
    materialCol: null,
    lengthCol: null,
    yearCol: 'ist_ymd',
  },
  {
    key: 'swl_pump_ps',
    table: 'swl_pump_ps',
    defineTable: 'swl_pump_ps',
    geomKind: 'point',
    nameExpr: `COALESCE(NULLIF(trim(pmp_nam),''), NULLIF(trim(ftr_idn::text),''), ogc_fid::text)`,
    diameterCol: null,
    materialCol: null,
    lengthCol: null,
    yearCol: 'ist_ymd',
  },
  {
    key: 'swl_aodp_as',
    table: 'swl_aodp_as',
    defineTable: 'swl_aodp_as',
    geomKind: 'area',
    nameExpr: `COALESCE(NULLIF(trim(ftr_idn::text),''), ogc_fid::text)`,
    diameterCol: null,
    materialCol: null,
    lengthCol: null,
    yearCol: null,
    hasHjd: false,
  },
  {
    key: 'swl_dodp_as',
    table: 'swl_dodp_as',
    defineTable: 'swl_dodp_as',
    geomKind: 'area',
    nameExpr: `COALESCE(NULLIF(trim(ddp_nam),''), NULLIF(trim(ftr_idn::text),''), ogc_fid::text)`,
    diameterCol: null,
    materialCol: null,
    lengthCol: null,
    yearCol: 'str_ymd',
    hasHjd: false,
  },
  {
    key: 'swl_aodr_as',
    table: 'swl_aodr_as',
    defineTable: 'swl_aodr_as',
    geomKind: 'area',
    nameExpr: `COALESCE(NULLIF(trim(ftr_idn::text),''), ogc_fid::text)`,
    diameterCol: null,
    materialCol: null,
    lengthCol: null,
    yearCol: null,
    hasHjd: false,
  },
  {
    key: 'swl_dodr_as',
    table: 'swl_dodr_as',
    defineTable: 'swl_dodr_as',
    geomKind: 'area',
    nameExpr: `COALESCE(NULLIF(trim(ftr_idn::text),''), ogc_fid::text)`,
    diameterCol: null,
    materialCol: null,
    lengthCol: null,
    yearCol: null,
    hasHjd: false,
  },
  {
    key: 'swl_bssb_ps',
    table: 'swl_bssb_ps',
    defineTable: 'swl_bssb_ps',
    geomKind: 'point',
    nameExpr: `COALESCE(NULLIF(trim(jibun_adr),''), NULLIF(trim(do_adr),''), NULLIF(trim(ftr_idn::text),''), ogc_fid::text)`,
    diameterCol: null,
    materialCol: null,
    lengthCol: null,
    yearCol: null,
    hasHjd: false,
  },
  {
    key: 'swl_bssb_as',
    table: 'swl_bssb_as',
    defineTable: 'swl_bssb_as',
    geomKind: 'area',
    nameExpr: `COALESCE(NULLIF(trim(cons_name),''), ogc_fid::text)`,
    diameterCol: null,
    materialCol: null,
    lengthCol: null,
    yearCol: null,
    hasHjd: false,
  },
  {
    key: 'swl_dept_ps',
    table: 'swl_dept_ps',
    defineTable: 'swl_dept_ps',
    geomKind: 'point',
    nameExpr: `ogc_fid::text`,
    diameterCol: null,
    materialCol: null,
    lengthCol: null,
    yearCol: null,
    hasHjd: false,
  },
  {
    key: 'swl_task_as',
    table: 'swl_task_as',
    defineTable: 'swl_task_as',
    geomKind: 'area',
    nameExpr: `COALESCE(NULLIF(trim(cons_name),''), NULLIF(trim(cons_code),''), ogc_fid::text)`,
    diameterCol: null,
    materialCol: null,
    lengthCol: null,
    yearCol: 'jb_date',
    hasHjd: false,
  },
]

const DEF_BY_KEY = new Map(WTL_NET_LAYER_DEFS.map((d) => [d.key, d]))

export function getWtlNetLayerDef(key: string): WtlNetLayerDef | undefined {
  return DEF_BY_KEY.get(key as WtlNetLayerKey)
}

export type WtlNetWmsSearchFilter = {
  yearFrom?: number | null
  yearTo?: number | null
  /** 메타 전체 구간 — from/to가 이 범위면 WMS 연도 조건 생략 */
  yearMin?: number | null
  yearMax?: number | null
  diameterFrom?: number | null
  diameterTo?: number | null
  /** 메타 전체 구간 — from/to가 이 범위면 WMS 관경 조건 생략 */
  diameterMin?: number | null
  diameterMax?: number | null
  /** UI에서 고른 재질 라벨(한글·«기타»). 코드 매핑은 materialLabelToCodes */
  materials?: readonly string[]
  materialLabelToCodes?: Readonly<Record<string, readonly string[]>>
  materialTopCodes?: readonly string[]
  keyword?: string
  /** 급수블록명 — 급수블록 레이어는 wbb_nam 속성필터(경계 접침 INTERSECTS 오탐 방지·저부하) */
  supplyBlock?: string | null
  /** EPSG:5181 WKT — 읍면동·리·급수블록 등. 여러 개면 AND */
  areaWkts5181?: readonly string[] | null
  /**
   * 통합검색 키워드 → 레이어키별 WMS ECQL (목록과 동일: show_detail + CODE 한글→코드).
   * resolveWtlNetKeywordSearchCql 결과.
   */
  keywordCqlByLayerKey?: Readonly<Record<string, string>>
  /**
   * false면 서버 키워드 CQL 대기 중 — WMS에 키워드 조건을 넣지 않음.
   * (좁은 client fallback이 목록 CODE IN보다 먼저 걸려 레이어만 비는 것 방지)
   */
  keywordCqlReady?: boolean
}

function isWtlSupplyBlockLayerDef(def: WtlNetLayerDef): boolean {
  const names = [def.key, def.table, def.defineTable]
    .map((v) => String(v ?? '').trim().toLowerCase())
    .filter(Boolean)
  return names.some((n) => n === 'wtl_wtsba_as' || n.endsWith('_wtl_wtsba_as'))
}

/** 하수 처리분구 레이어 — 위치의 «처리분구» 선택 대상 */
function isSwlDrainageZoneLayerDef(def: WtlNetLayerDef): boolean {
  return [def.key, def.table, def.defineTable].some(
    (v) => String(v ?? '').trim().toLowerCase() === 'swl_dodp_as'
  )
}

/** 급수구역·급수분구 — 블록/행정경계보다 커 WITHIN(구역⊂필터)이면 탈락 → INTERSECTS·포함 관계 사용 */
export function isWtlSupplyZoneOrSubzoneLayerDef(def: WtlNetLayerDef): boolean {
  const names = [def.key, def.table, def.defineTable]
    .map((v) => String(v ?? '').trim().toLowerCase())
    .filter(Boolean)
  return names.some(
    (n) =>
      n === 'wtl_wtsa_as' ||
      n.endsWith('_wtl_wtsa_as') ||
      n === 'wtl_wtssa_as' ||
      n.endsWith('_wtl_wtssa_as')
  )
}

function escCql(s: string): string {
  return String(s).replace(/'/g, "''")
}

/** nameExpr SQL 조각에서 WMS 키워드 검색용 단순 컬럼명만 추출 */
const NAME_EXPR_SKIP_TOKENS = new Set([
  'coalesce',
  'nullif',
  'trim',
  'text',
  'ogc_fid',
  'null',
  'true',
  'false',
])

export function keywordColsFromNameExpr(nameExpr: string | undefined | null): string[] {
  if (nameExpr == null) return ['ftr_idn']
  const cols: string[] = []
  const seen = new Set<string>()
  for (const m of String(nameExpr).matchAll(/\b([a-z_][a-z0-9_]*)\b/gi)) {
    const col = m[1]!.toLowerCase()
    if (NAME_EXPR_SKIP_TOKENS.has(col) || seen.has(col)) continue
    seen.add(col)
    cols.push(col)
  }
  return cols
}

/** 급수구역·분구·블록 — 출처 그룹 밖, 지하시설물 동기화·슬롯 단일화용 */
export const WTL_NET_ZONE_LAYER_KEYS = [
  'wtl_wtsa_as',
  'wtl_wtssa_as',
  'wtl_wtsba_as',
] as const

/** 하수행정 관망 키 — 상수 출처 그룹 밖, 급수구역처럼 layer 스키마 실존만 본다 */
export function isSwlNetLayerKey(key: string): boolean {
  return String(key ?? '').trim().toLowerCase().startsWith('swl_')
}

export function isWtlNetZoneLayerKey(key: string): boolean {
  const k = String(key ?? '').trim().toLowerCase()
  if (isSwlNetLayerKey(k)) return true
  return (WTL_NET_ZONE_LAYER_KEYS as readonly string[]).some((z) => z === k)
}

/** 지하 레이어 tableName ↔ 켜진 관망 키 매칭 (remap·saa 분할·한글명 포함) */
export function matchWtlNetLayerDefForTable(
  tableName: string,
  activeKeys: ReadonlySet<string>
): WtlNetLayerDef | undefined {
  const t = String(tableName ?? '')
    .trim()
    .toLowerCase()
  if (!t) return undefined
  const tableKor = wtlNetKorNameForTable(t)
  for (const key of activeKeys) {
    const def = getWtlNetLayerDef(key)
    if (!def) continue
    if (key.toLowerCase() === t) return def
    const defineTable = String(def.defineTable ?? '')
      .trim()
      .toLowerCase()
    if (defineTable && defineTable === t) return def
    const base = String(def.table ?? '')
      .trim()
      .toLowerCase()
    if (!base) continue
    if (base === t || t.endsWith(`_${base}`) || t.endsWith(base)) return def
    // 시설관리와 동일 — 한글명 일치(저수조: tank ↔ rsrv)
    if (tableKor && listWtlNetSameKorTables(base).includes(t)) return def
  }
  return undefined
}

/** 검색 조건 → 레이어별 ECQL 조각 (saa 조건과 AND) */
export function buildWtlNetSearchCql(
  def: WtlNetLayerDef,
  filter?: WtlNetWmsSearchFilter | null
): string {
  if (!filter) return 'INCLUDE'
  const parts: string[] = []
  const dipCol = def.diameterCol
  const mopCol = def.materialCol
  const yearCol = def.yearCol

  const supplyBlock = String(filter.supplyBlock ?? '').trim()
  if (supplyBlock && isWtlSupplyBlockLayerDef(def)) {
    // 속성 일치(이름·부호) — 인접 블록 경계 접침·WKT 부하 회피
    parts.push(
      `(wbb_nam='${escCql(supplyBlock)}' OR wbb_cde='${escCql(supplyBlock)}')`
    )
  } else if (supplyBlock && isSwlDrainageZoneLayerDef(def)) {
    parts.push(`ddp_nam='${escCql(supplyBlock)}'`)
  } else {
    // 좌표계 표시가 없으면 GeoServer가 레이어 원본 좌표계로 읽어 위치 조건이 어긋남
    const areaWkts = (filter.areaWkts5181 ?? [])
      .map((raw) => String(raw ?? '').trim())
      .filter(Boolean)
      .map((wkt) => `SRID=5181;${wkt}`)
    if (isWtlSupplyZoneOrSubzoneLayerDef(def) && areaWkts.length > 0) {
      // 구역·분구는 블록보다 큼 → WITHIN(구역⊂블록) 불가.
      // Shell 적재 순서: [행정경계?] + [급수블록?] — 블록 선택 시 마지막 WKT가 블록.
      if (supplyBlock) {
        for (const wkt of areaWkts.slice(0, -1)) {
          parts.push(`INTERSECTS(geom, ${wkt})`)
        }
        parts.push(`CONTAINS(geom, ${areaWkts[areaWkts.length - 1]})`)
      } else {
        for (const wkt of areaWkts) {
          parts.push(`INTERSECTS(geom, ${wkt})`)
        }
      }
    } else {
      for (const wkt of areaWkts) {
        // 목록 SQL(ST_Intersects)과 동일 — WITHIN이면 구역을 가로지르는 관로·면이 탈락.
        // 급수블록도 포함: GeoServer는 도형을 첫 인자로 둔 조건(CONTAINS(도형, centroid))을 거부함
        parts.push(`INTERSECTS(geom, ${wkt})`)
      }
    }
  }

  if (
    dipCol &&
    filter.diameterFrom != null &&
    filter.diameterTo != null &&
    Number.isFinite(filter.diameterFrom) &&
    Number.isFinite(filter.diameterTo)
  ) {
    const from = Number(filter.diameterFrom)
    const to = Number(filter.diameterTo)
    const fullRange =
      filter.diameterMin != null &&
      filter.diameterMax != null &&
      from <= Number(filter.diameterMin) &&
      to >= Number(filter.diameterMax)
    if (!fullRange) {
      // 목록 SQL과 동일: std_dip varchar도 숫자 파싱 후 비교, 빈값·비숫자는 통과
      // (std_dip >= N 문자열 비교면 하수 불탐 등이 목록엔 있고 WMS에서만 탈락)
      parts.push(
        `(${dipCol} IS NULL OR parseDouble(${dipCol}) IS NULL OR (parseDouble(${dipCol}) >= ${from} AND parseDouble(${dipCol}) <= ${to}))`
      )
    }
  }

  if (
    yearCol &&
    filter.yearFrom != null &&
    filter.yearTo != null &&
    Number.isFinite(filter.yearFrom) &&
    Number.isFinite(filter.yearTo)
  ) {
    const y0 = Math.trunc(Number(filter.yearFrom))
    const y1 = Math.trunc(Number(filter.yearTo))
    const fullRange =
      filter.yearMin != null &&
      filter.yearMax != null &&
      y0 <= Number(filter.yearMin) &&
      y1 >= Number(filter.yearMax)
    if (!fullRange) {
      parts.push(
        `(${yearCol} IS NULL OR (${yearCol} >= '${y0}' AND ${yearCol} < '${y1 + 1}'))`
      )
    }
  }

  const mats = (filter.materials ?? []).map((m) => String(m).trim()).filter(Boolean)
  if (mopCol && mats.length > 0) {
    // 목록 SQL(buildMaterialWhere)과 동일 — 한글 라벨 → mop_cde, «기타»=상위 제외
    const labelMap = filter.materialLabelToCodes ?? {}
    const topCodes = (filter.materialTopCodes ?? [])
      .map((c) => String(c).trim())
      .filter(Boolean)
    const codes = new Set<string>()
    let wantOther = false
    let wantBlank = false
    for (const raw of mats) {
      const mapped = labelMap[raw]
      if (raw === '기타' && !(mapped && mapped.length > 0)) {
        wantOther = true
        continue
      }
      if (mapped && mapped.length > 0) {
        for (const c of mapped) {
          if (c === '\u0000blank') {
            wantBlank = true
            continue
          }
          const code = String(c).trim()
          if (code) codes.add(code)
        }
      } else {
        codes.add(raw)
      }
    }
    const orParts: string[] = []
    if (codes.size > 0) {
      const list = [...codes].map((c) => `'${escCql(c)}'`).join(',')
      orParts.push(`${mopCol} IN (${list})`)
    }
    if (wantBlank) {
      orParts.push(`(${mopCol} IS NULL OR ${mopCol} = '')`)
    }
    if (wantOther) {
      const blankIsTop = topCodes.includes('\u0000blank')
      const topList = topCodes
        .filter((c) => c !== '\u0000blank')
        .map((c) => `'${escCql(c)}'`)
        .join(',')
      const otherParts: string[] = []
      if (topList) {
        otherParts.push(
          `(${mopCol} IS NULL OR ${mopCol} = '' OR ${mopCol} NOT IN (${topList}))`
        )
      }
      if (blankIsTop) otherParts.push(`(${mopCol} IS NOT NULL AND ${mopCol} <> '')`)
      if (otherParts.length === 2) orParts.push(`(${otherParts[0]} AND ${otherParts[1]})`)
      else if (otherParts.length === 1) orParts.push(otherParts[0]!)
      else orParts.push('INCLUDE')
    }
    if (orParts.length === 1) parts.push(orParts[0]!)
    else if (orParts.length > 1) parts.push(`(${orParts.join(' OR ')})`)
  }

  const kw = String(filter.keyword ?? '').trim()
  if (kw) {
    // 서버 resolve 전·키워드 변경 직후: 키워드 WMS 조건 생략 (목록 CODE IN과 어긋난 조기 필터 방지)
    if (filter.keywordCqlReady === false) {
      // no-op
    } else {
      const tableHint = String(def.table ?? '')
        .trim()
        .toLowerCase()
      const prebuilt =
        filter.keywordCqlByLayerKey?.[def.key] ??
        (def.defineTable
          ? filter.keywordCqlByLayerKey?.[String(def.defineTable)]
          : undefined) ??
        (tableHint ? filter.keywordCqlByLayerKey?.[tableHint] : undefined) ??
        (tableHint
          ? filter.keywordCqlByLayerKey?.[String(def.table)]
          : undefined) ??
        ''
      if (prebuilt.trim()) {
        // 목록 통합검색과 동일 조건(서버 resolveWtlNetKeywordSearchCql)
        parts.push(`(${prebuilt.trim()})`)
      } else {
        // resolve 실패·해당 키 없음 — 최소 식별·재질만 (한글 코드 IN은 서버 prebuilt 필수)
        const like = `'%${escCql(kw.toLowerCase())}%'`
        const ors: string[] = []
        for (const col of keywordColsFromNameExpr(def.nameExpr)) {
          ors.push(`strToLowerCase(${col}) LIKE ${like}`)
        }
        if (dipCol && /^\d/.test(kw)) {
          ors.push(`strToLowerCase(${dipCol}) LIKE ${like}`)
        }
        if (mopCol) ors.push(`strToLowerCase(${mopCol}) LIKE ${like}`)
        if (ors.length > 0) parts.push(`(${ors.join(' OR ')})`)
      }
    }
  }

  if (parts.length === 0) return 'INCLUDE'
  return parts.join(' AND ')
}

/** 켜진 표시명·관망도 출처 → GeoServer 레이어명(테이블) + CQL */
export function resolveWtlNetWmsLayers(
  keys: Iterable<string>,
  sourceIds?: Iterable<string>,
  searchFilter?: WtlNetWmsSearchFilter | null
): {
  layers: string[]
  cql: string[]
} {
  const fallbackIds = getWtlNetMapSources().map((s) => s.id)
  const sources = [...(sourceIds ?? fallbackIds)]
    .map((id) => getWtlNetMapSource(id))
    .filter((s): s is NonNullable<typeof s> => Boolean(s))
  const activeSources = sources.length > 0 ? sources : getWtlNetMapSources()

  const layers: string[] = []
  const cql: string[] = []
  const seen = new Set<string>()
  for (const source of activeSources) {
    for (const key of keys) {
      const def = getWtlNetLayerDef(key)
      if (!def?.table) continue
      const table = source.remapTable(def.table).toLowerCase()
      const baseParts: string[] = []
      if (def.saa === 'other') baseParts.push(PIPE_OTHER_SAA)
      else if (def.saa) baseParts.push(`saa_cde='${def.saa}'`)
      else if (def.cond) baseParts.push(def.cond)
      const search = buildWtlNetSearchCql(def, searchFilter)
      if (search !== 'INCLUDE') baseParts.push(`(${search})`)
      const filter = baseParts.length === 0 ? 'INCLUDE' : baseParts.join(' AND ')
      const slot = `${table}::${filter}`
      if (seen.has(slot)) continue
      seen.add(slot)
      layers.push(table)
      cql.push(filter)
    }
  }
  return { layers, cql }
}

export function wtlNetSaaSql(def: WtlNetLayerDef): string | null {
  if (def.saa === 'other') return PIPE_OTHER_SAA
  if (def.saa) return `saa_cde = '${def.saa}'`
  if (def.cond) return def.cond
  return null
}
