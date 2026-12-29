/**
 * Three.js 상수 레이어 도형 정의 (분할 레이어 제외).
 * 서버 조회·클라이언트 ShapeKind가 동일 테이블명을 쓴다.
 */

import {
  isSectionLegendLineShp,
  isSectionLegendPointShp,
  logicalSectionCatalogTable,
  sectionLegendKorOfTable,
  sectionLegendShpType,
} from '@/lib/sectionLegendLayerGroups';


export type WtlLayerGeomKind = 'line' | 'point_std';

export type WtlLayerColorMode = 'pipe_saa' | 'css_stroke' | 'sld_stroke' | 'point_svg';

export type WtlLayerShapeDef = {
  kind: string;
  label: string;
  geom: WtlLayerGeomKind;
  table: string;
  /** 관경·규격 컬럼 후보 (우선순위) */
  diameterCols: string[];
  /** 심도 단일 컬럼 */
  depthCols: string[];
  depthHighCols: string[];
  depthLowCols: string[];
  /** 라벨 컬럼 후보 (SLD env 기본과 맞춤) */
  labelCols: string[];
  colorMode: WtlLayerColorMode;
  /** CSS·SVG·SLD 스타일 기준명 */
  styleName: string;
  fallbackColor: string;
  /** POINT 심도 없을 때 표시 높이(m) */
  defaultDisplayDepthM: number;
  /** POINT 기본 지름(m) — 규격 없을 때 */
  defaultDiameterM: number;
  /** 지형 일괄 생성 목록에 포함 */
  fromGround: boolean;
};

/** 분할(etc/saa003/saa004)은 별도 도형 없음 — wtl_pipe_lm + SLD 색 */
export const WTL_LAYER_SHAPE_DEFS: readonly WtlLayerShapeDef[] = [
  {
    kind: 'wtl_pipe_lm',
    label: '상수관로',
    geom: 'line',
    table: 'wtl_pipe_lm',
    diameterCols: ['std_dip', 'STD_DIP'],
    depthCols: [],
    depthHighCols: ['hgh_dep', 'HGH_DEP'],
    depthLowCols: ['low_dep', 'LOW_DEP'],
    labelCols: ['pip_lbl', 'PIP_LBL'],
    colorMode: 'pipe_saa',
    styleName: 'wtl_pipe_lm',
    fallbackColor: '#F44336',
    defaultDisplayDepthM: 1.2,
    defaultDiameterM: 0.1,
    fromGround: true,
  },
  {
    kind: 'wtl_clos_ls',
    label: '상수폐관관로',
    geom: 'line',
    table: 'wtl_clos_ls',
    diameterCols: ['PIP_DIP', 'pip_dip', 'std_dip'],
    depthCols: [],
    depthHighCols: ['hgh_dep', 'HGH_DEP'],
    depthLowCols: ['low_dep', 'LOW_DEP'],
    labelCols: ['pip_lbl', 'PIP_LBL', 'ftr_idn', 'FTR_IDN'],
    colorMode: 'css_stroke',
    styleName: 'wtl_clos_ls',
    fallbackColor: '#009688',
    defaultDisplayDepthM: 1.2,
    defaultDiameterM: 0.1,
    fromGround: true,
  },
  {
    kind: 'wtl_sply_ls',
    label: '급수관로',
    geom: 'line',
    table: 'wtl_sply_ls',
    diameterCols: ['STD_DIP', 'std_dip'],
    depthCols: ['LAY_DEP', 'lay_dep'],
    depthHighCols: ['HGH_DEP', 'hgh_dep'],
    depthLowCols: ['LOW_DEP', 'low_dep'],
    labelCols: ['PIP_LBL', 'pip_lbl', 'FTR_IDN', 'ftr_idn'],
    colorMode: 'sld_stroke',
    styleName: 'wtl_sply_ls',
    fallbackColor: '#26A3D1',
    defaultDisplayDepthM: 1.0,
    defaultDiameterM: 0.05,
    fromGround: true,
  },
  {
    kind: 'wtl_manh_ps',
    label: '상수맨홀',
    geom: 'point_std',
    table: 'wtl_manh_ps',
    diameterCols: ['MAN_STD', 'man_std'],
    depthCols: [],
    depthHighCols: [],
    depthLowCols: [],
    labelCols: ['FTR_IDN', 'ftr_idn'],
    colorMode: 'point_svg',
    styleName: 'wtl_manh_ps',
    fallbackColor: '#a42b96',
    defaultDisplayDepthM: 0.4,
    defaultDiameterM: 0.6,
    fromGround: true,
  },
  {
    kind: 'wtl_valv_ps',
    label: '변류시설',
    geom: 'point_std',
    table: 'wtl_valv_ps',
    diameterCols: ['VAL_DIP', 'val_dip', 'std_dip', 'STD_DIP', 'VAL_STD', 'val_std'],
    depthCols: [],
    depthHighCols: [],
    depthLowCols: [],
    labelCols: ['FTR_IDN', 'ftr_idn'],
    colorMode: 'point_svg',
    styleName: 'wtl_valv_ps',
    fallbackColor: '#1565C0',
    defaultDisplayDepthM: 0.35,
    defaultDiameterM: 0.25,
    fromGround: true,
  },
  {
    kind: 'wtl_fire_ps',
    label: '소방시설',
    geom: 'point_std',
    table: 'wtl_fire_ps',
    diameterCols: ['FIR_DIP', 'fir_dip', 'std_dip', 'PIP_DIP'],
    depthCols: [],
    depthHighCols: [],
    depthLowCols: [],
    labelCols: ['FTR_IDN', 'ftr_idn'],
    colorMode: 'point_svg',
    styleName: 'wtl_fire_ps',
    fallbackColor: '#D32F2F',
    defaultDisplayDepthM: 0.35,
    defaultDiameterM: 0.2,
    fromGround: true,
  },
  {
    kind: 'wtl_flow_ps',
    label: '유량계',
    geom: 'point_std',
    table: 'wtl_flow_ps',
    diameterCols: ['FLO_DIP', 'flo_dip', 'std_dip'],
    depthCols: [],
    depthHighCols: [],
    depthLowCols: [],
    labelCols: ['FTR_IDN', 'ftr_idn'],
    colorMode: 'point_svg',
    styleName: 'wtl_flow_ps',
    fallbackColor: '#00897B',
    defaultDisplayDepthM: 0.3,
    defaultDiameterM: 0.2,
    fromGround: true,
  },
  {
    kind: 'wtl_prga_ps',
    label: '수압계',
    geom: 'point_std',
    table: 'wtl_prga_ps',
    diameterCols: ['PGA_DIP', 'pga_dip', 'std_dip', 'PIP_DIP'],
    depthCols: [],
    depthHighCols: [],
    depthLowCols: [],
    labelCols: ['FTR_IDN', 'ftr_idn'],
    colorMode: 'point_svg',
    styleName: 'wtl_prga_ps',
    fallbackColor: '#5E35B1',
    defaultDisplayDepthM: 0.3,
    defaultDiameterM: 0.18,
    fromGround: true,
  },
  {
    kind: 'wtl_leak_ps',
    label: '누수지점',
    geom: 'point_std',
    table: 'wtl_leak_ps',
    diameterCols: ['pip_dip', 'PIP_DIP', 'std_dip'],
    depthCols: [],
    depthHighCols: [],
    depthLowCols: [],
    labelCols: ['ftr_idn', 'FTR_IDN'],
    colorMode: 'point_svg',
    styleName: 'wtl_leak_ps',
    fallbackColor: '#EF6C00',
    defaultDisplayDepthM: 0.3,
    defaultDiameterM: 0.2,
    fromGround: true,
  },
  {
    kind: 'wtl_meta_ps',
    label: '급수전계량기',
    geom: 'point_std',
    table: 'wtl_meta_ps',
    diameterCols: ['MET_DIP', 'met_dip'],
    depthCols: [],
    depthHighCols: [],
    depthLowCols: [],
    labelCols: ['FTR_IDN', 'ftr_idn'],
    colorMode: 'point_svg',
    styleName: 'wtl_meta_ps',
    fallbackColor: '#43A047',
    defaultDisplayDepthM: 0.25,
    defaultDiameterM: 0.12,
    fromGround: true,
  },
  {
    kind: 'wtl_pres_ps',
    label: '가압장',
    geom: 'point_std',
    table: 'wtl_pres_ps',
    diameterCols: [],
    depthCols: [],
    depthHighCols: [],
    depthLowCols: [],
    labelCols: ['PRS_NAM', 'prs_nam', 'FTR_IDN', 'ftr_idn'],
    colorMode: 'point_svg',
    styleName: 'wtl_pres_ps',
    fallbackColor: '#EF6C00',
    defaultDisplayDepthM: 0.5,
    defaultDiameterM: 0.8,
    fromGround: true,
  },
  {
    kind: 'wtl_gain_ps',
    label: '취수장',
    geom: 'point_std',
    table: 'wtl_gain_ps',
    diameterCols: [],
    depthCols: [],
    depthHighCols: [],
    depthLowCols: [],
    labelCols: ['GAI_NAM', 'gai_nam', 'FTR_IDN', 'ftr_idn'],
    colorMode: 'point_svg',
    styleName: 'wtl_gain_ps',
    fallbackColor: '#0288D1',
    defaultDisplayDepthM: 0.5,
    defaultDiameterM: 0.8,
    fromGround: true,
  },
  {
    kind: 'wtl_serv_ps',
    label: '배수지',
    geom: 'point_std',
    table: 'wtl_serv_ps',
    diameterCols: [],
    depthCols: [],
    depthHighCols: [],
    depthLowCols: [],
    labelCols: ['SRV_NAM', 'srv_nam', 'FTR_IDN', 'ftr_idn'],
    colorMode: 'point_svg',
    styleName: 'wtl_serv_ps',
    fallbackColor: '#5C6BC0',
    defaultDisplayDepthM: 0.5,
    defaultDiameterM: 0.8,
    fromGround: true,
  },
  {
    kind: 'wtl_rsrv_ps',
    label: '저수조',
    geom: 'point_std',
    table: 'wtl_rsrv_ps',
    diameterCols: [],
    depthCols: [],
    depthHighCols: [],
    depthLowCols: [],
    labelCols: ['FTR_IDN', 'ftr_idn'],
    colorMode: 'point_svg',
    styleName: 'wtl_rsrv_ps',
    fallbackColor: '#00838F',
    defaultDisplayDepthM: 0.5,
    defaultDiameterM: 0.6,
    fromGround: true,
  },
  {
    kind: 'wtl_pipe_ps',
    label: '상수관로 심도',
    geom: 'point_std',
    table: 'wtl_pipe_ps',
    diameterCols: ['STD_DIP', 'std_dip', 'PIP_DIP', 'pip_dip'],
    depthCols: ['PIP_DEP', 'pip_dep', 'STD_DEP', 'std_dep'],
    depthHighCols: [],
    depthLowCols: [],
    labelCols: ['FTR_IDN', 'ftr_idn'],
    colorMode: 'point_svg',
    styleName: 'wtl_pipe_ps',
    fallbackColor: '#78909C',
    defaultDisplayDepthM: 0.3,
    defaultDiameterM: 0.2,
    fromGround: true,
  },
  /* ───── 하수 (관망조회 단면도·3D) ───── */
  {
    kind: 'swl_pipe_lm',
    label: '하수관거',
    geom: 'line',
    table: 'swl_pipe_lm',
    diameterCols: ['std_dip', 'STD_DIP'],
    depthCols: [],
    depthHighCols: ['hgh_dep', 'HGH_DEP'],
    depthLowCols: ['low_dep', 'LOW_DEP'],
    labelCols: ['pip_lbl', 'PIP_LBL'],
    colorMode: 'css_stroke',
    styleName: 'swl_pipe_lm',
    fallbackColor: '#0d9488',
    defaultDisplayDepthM: 1.5,
    defaultDiameterM: 0.2,
    fromGround: true,
  },
  {
    kind: 'swl_conn_ls',
    label: '하수연결관',
    geom: 'line',
    table: 'swl_conn_ls',
    diameterCols: ['std_dip', 'STD_DIP'],
    depthCols: [],
    depthHighCols: ['hgh_dep', 'HGH_DEP'],
    depthLowCols: ['low_dep', 'LOW_DEP'],
    labelCols: ['pip_lbl', 'PIP_LBL', 'ftr_idn', 'FTR_IDN'],
    colorMode: 'css_stroke',
    styleName: 'swl_conn_ls',
    fallbackColor: '#F08B5A',
    defaultDisplayDepthM: 1.2,
    defaultDiameterM: 0.1,
    fromGround: true,
  },
  {
    kind: 'swl_side_ls',
    label: '측구',
    geom: 'line',
    table: 'swl_side_ls',
    diameterCols: ['std_dip', 'STD_DIP'],
    depthCols: [],
    depthHighCols: ['hgh_dep', 'HGH_DEP'],
    depthLowCols: ['low_dep', 'LOW_DEP'],
    labelCols: ['ftr_idn', 'FTR_IDN'],
    colorMode: 'css_stroke',
    styleName: 'swl_side_ls',
    fallbackColor: '#0d9488',
    defaultDisplayDepthM: 1.0,
    defaultDiameterM: 0.15,
    fromGround: true,
  },
  {
    kind: 'swl_manh_ps',
    label: '하수맨홀',
    geom: 'point_std',
    table: 'swl_manh_ps',
    diameterCols: ['man_dip', 'MAN_DIP'],
    depthCols: [],
    depthHighCols: [],
    depthLowCols: [],
    labelCols: ['ftr_idn', 'FTR_IDN'],
    colorMode: 'point_svg',
    styleName: 'swl_manh_ps',
    fallbackColor: '#c2410c',
    defaultDisplayDepthM: 0.4,
    defaultDiameterM: 0.6,
    fromGround: true,
  },
  {
    kind: 'swl_spot_ps',
    label: '물받이',
    geom: 'point_std',
    table: 'swl_spot_ps',
    diameterCols: ['spt_dip', 'SPT_DIP'],
    depthCols: ['spt_dep', 'SPT_DEP'],
    depthHighCols: [],
    depthLowCols: [],
    labelCols: ['ftr_idn', 'FTR_IDN'],
    colorMode: 'point_svg',
    styleName: 'swl_spot_ps',
    fallbackColor: '#ea580c',
    defaultDisplayDepthM: 0.35,
    defaultDiameterM: 0.25,
    fromGround: true,
  },
  {
    kind: 'swl_spew_ps',
    label: '토구',
    geom: 'point_std',
    table: 'swl_spew_ps',
    diameterCols: ['spw_dip', 'SPW_DIP'],
    depthCols: [],
    depthHighCols: [],
    depthLowCols: [],
    labelCols: ['riv_nam', 'RIV_NAM', 'ftr_idn', 'FTR_IDN'],
    colorMode: 'point_svg',
    styleName: 'swl_spew_ps',
    fallbackColor: '#0891b2',
    defaultDisplayDepthM: 0,
    defaultDiameterM: 0,
    fromGround: true,
  },
  {
    kind: 'swl_rsph_ps',
    label: '역사이펀',
    geom: 'point_std',
    table: 'swl_rsph_ps',
    diameterCols: ['sph_dip', 'SPH_DIP'],
    depthCols: [],
    depthHighCols: [],
    depthLowCols: [],
    labelCols: ['ftr_idn', 'FTR_IDN'],
    colorMode: 'point_svg',
    styleName: 'swl_rsph_ps',
    fallbackColor: '#0891b2',
    defaultDisplayDepthM: 0.35,
    defaultDiameterM: 0.3,
    fromGround: true,
  },
  {
    kind: 'swl_vent_ps',
    label: '환기구',
    geom: 'point_std',
    table: 'swl_vent_ps',
    diameterCols: ['vnt_dip', 'VNT_DIP'],
    depthCols: [],
    depthHighCols: [],
    depthLowCols: [],
    labelCols: ['ftr_idn', 'FTR_IDN'],
    colorMode: 'point_svg',
    styleName: 'swl_vent_ps',
    fallbackColor: '#0891b2',
    defaultDisplayDepthM: 0.3,
    defaultDiameterM: 0.2,
    fromGround: true,
  },
  {
    kind: 'swl_clay_ps',
    label: '우수토실',
    geom: 'point_std',
    table: 'swl_clay_ps',
    diameterCols: [],
    depthCols: [],
    depthHighCols: [],
    depthLowCols: [],
    labelCols: ['ftr_idn', 'FTR_IDN'],
    colorMode: 'point_svg',
    styleName: 'swl_clay_ps',
    fallbackColor: '#0891b2',
    defaultDisplayDepthM: 0.4,
    defaultDiameterM: 0.5,
    fromGround: true,
  },
  {
    kind: 'swl_dran_ps',
    label: '하수처리장',
    geom: 'point_std',
    table: 'swl_dran_ps',
    diameterCols: [],
    depthCols: [],
    depthHighCols: [],
    depthLowCols: [],
    labelCols: ['drn_nam', 'DRN_NAM', 'ftr_idn', 'FTR_IDN'],
    colorMode: 'point_svg',
    styleName: 'swl_dran_ps',
    fallbackColor: '#15803d',
    defaultDisplayDepthM: 0.5,
    defaultDiameterM: 0.8,
    fromGround: true,
  },
  {
    kind: 'swl_pump_ps',
    label: '하수펌프장',
    geom: 'point_std',
    table: 'swl_pump_ps',
    diameterCols: [],
    depthCols: [],
    depthHighCols: [],
    depthLowCols: [],
    labelCols: ['pmp_nam', 'PMP_NAM', 'ftr_idn', 'FTR_IDN'],
    colorMode: 'point_svg',
    styleName: 'swl_pump_ps',
    fallbackColor: '#f59e0b',
    defaultDisplayDepthM: 0.5,
    defaultDiameterM: 0.8,
    fromGround: true,
  },
  {
    kind: 'swl_bssb_ps',
    label: '배수설비',
    geom: 'point_std',
    table: 'swl_bssb_ps',
    diameterCols: [],
    depthCols: [],
    depthHighCols: [],
    depthLowCols: [],
    labelCols: ['jibun_adr', 'do_adr', 'ftr_idn', 'FTR_IDN'],
    colorMode: 'point_svg',
    styleName: 'swl_bssb_ps',
    fallbackColor: '#D6D6D6',
    defaultDisplayDepthM: 0.3,
    defaultDiameterM: 0.2,
    fromGround: true,
  },
  {
    kind: 'swl_dept_ps',
    label: '하수관거심도',
    geom: 'point_std',
    table: 'swl_dept_ps',
    diameterCols: [],
    depthCols: ['PIP_DEP', 'pip_dep'],
    depthHighCols: [],
    depthLowCols: [],
    labelCols: ['ftr_idn', 'FTR_IDN'],
    colorMode: 'point_svg',
    styleName: 'swl_dept_ps',
    fallbackColor: '#0891b2',
    defaultDisplayDepthM: 0.3,
    defaultDiameterM: 0.15,
    fromGround: true,
  },
] as const;

export type WtlLayerShapeKind = (typeof WTL_LAYER_SHAPE_DEFS)[number]['kind'];

const DEF_BY_KIND = new Map(
  WTL_LAYER_SHAPE_DEFS.map((d) => [d.kind, d] as const)
);

const GENERATED_DEF_CACHE = new Map<string, WtlLayerShapeDef>();

function cloneShapeDefForTable(
  base: WtlLayerShapeDef,
  table: string
): WtlLayerShapeDef {
  return {
    ...base,
    kind: table,
    table,
    styleName: table,
    label: sectionLegendKorOfTable(table) || base.label,
  };
}

function genericShapeDefForTable(table: string): WtlLayerShapeDef | null {
  const shp = sectionLegendShpType(table);
  const kor = sectionLegendKorOfTable(table) || table;
  if (isSectionLegendLineShp(shp)) {
    return {
      kind: table,
      label: kor,
      geom: 'line',
      table,
      diameterCols: ['std_dip', 'STD_DIP', 'pip_dip', 'PIP_DIP'],
      depthCols: ['lay_dep', 'LAY_DEP', 'pip_dep', 'PIP_DEP'],
      depthHighCols: ['hgh_dep', 'HGH_DEP'],
      depthLowCols: ['low_dep', 'LOW_DEP'],
      labelCols: ['pip_lbl', 'PIP_LBL', 'ftr_idn', 'FTR_IDN'],
      colorMode: 'css_stroke',
      styleName: table,
      fallbackColor: '#64748b',
      defaultDisplayDepthM: 1.2,
      defaultDiameterM: 0.1,
      fromGround: true,
    };
  }
  if (isSectionLegendPointShp(shp)) {
    return {
      kind: table,
      label: kor,
      geom: 'point_std',
      table,
      diameterCols: ['std_dip', 'STD_DIP', 'man_std', 'MAN_STD'],
      depthCols: ['pip_dep', 'PIP_DEP', 'lay_dep', 'LAY_DEP'],
      depthHighCols: [],
      depthLowCols: [],
      labelCols: ['ftr_idn', 'FTR_IDN', 'pip_lbl', 'PIP_LBL'],
      colorMode: 'point_svg',
      styleName: table,
      fallbackColor: '#64748b',
      defaultDisplayDepthM: 0.4,
      defaultDiameterM: 0.4,
      fromGround: true,
    };
  }
  return null;
}

export function getWtlLayerShapeDef(kind: string): WtlLayerShapeDef | null {
  const key = String(kind ?? '')
    .trim()
    .toLowerCase();
  if (!key) return null;
  const exact = DEF_BY_KIND.get(key);
  if (exact) return exact;
  const cached = GENERATED_DEF_CACHE.get(key);
  if (cached) return cached;
  const logical = logicalSectionCatalogTable(key);
  const base = logical !== key ? DEF_BY_KIND.get(logical) : undefined;
  const generated = base
    ? cloneShapeDefForTable(base, key)
    : genericShapeDefForTable(key);
  if (generated) GENERATED_DEF_CACHE.set(key, generated);
  return generated;
}

export function isWtlLineLayerKind(kind: string): boolean {
  return getWtlLayerShapeDef(kind)?.geom === 'line';
}

export function isWtlPointLayerKind(kind: string): boolean {
  return getWtlLayerShapeDef(kind)?.geom === 'point_std';
}

export function isWtlLayerShapeKind(kind: string): boolean {
  return getWtlLayerShapeDef(kind) != null;
}

/**
 * 지하 LINE — 심도점(wtl_pipe_ps / swl_dept_ps)·beg/end 적용.
 * 그 외 LINE(측구·폐관 등)은 지표 중심(지상·지하 50%).
 */
const BURIED_LINE_TABLES = new Set([
  'wtl_pipe_lm',
  'wtl_sply_ls',
  'swl_pipe_lm',
  'swl_conn_ls',
]);

export function isBuriedLineLayerTable(table: string): boolean {
  const t = String(table ?? '')
    .trim()
    .toLowerCase();
  if (!t) return false;
  if (BURIED_LINE_TABLES.has(t)) return true;
  const logical = logicalSectionCatalogTable(t);
  if (logical !== t && BURIED_LINE_TABLES.has(logical)) return true;
  if (t.startsWith('ufl_') && (t.includes('pip') || t.endsWith('_lm') || t.endsWith('_ls'))) {
    return true;
  }
  return false;
}

/**
 * 윗면 지표·몸통 지하 POINT — 물받이·배수설비.
 */
const TOP_AT_GRADE_POINT_TABLES = new Set([
  'swl_spot_ps',
  'swl_bssb_ps',
  'swl_manh_ps',
  'swl_spew_ps',
]);

export function isTopAtGradePointTable(table: string): boolean {
  return TOP_AT_GRADE_POINT_TABLES.has(String(table ?? '').trim().toLowerCase());
}
