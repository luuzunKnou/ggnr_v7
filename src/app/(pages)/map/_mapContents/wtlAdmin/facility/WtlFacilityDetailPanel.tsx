'use client'

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ElementType,
} from 'react'
import {
  ClipboardList,
  Factory,
  FileText,
  History,
  Loader2,
  Paperclip,
  Users,
  Pencil,
  Printer,
  Search,
  Trash2,
  X,
} from 'lucide-react'
import { call } from '@/lib/api'
import {
  booleanDraftValue,
  formatBooleanYeobu,
  shouldUseBooleanCheckbox,
} from '@/lib/defineBooleanField'
import {
  formatDefineFieldDisplayValue,
  isDefineFieldCodeType,
  parseDefineBooleanValue,
} from '@/lib/defineLayerCodeDisplay'
import { cn } from '@/lib/utils'
import { useSerWriteAccess } from '@/hooks/useSerWriteAccess'
import { useResolvedThemeSafe } from '@/app/(pages)/(index)/theme-provider'
import { MapFloatingPanel } from '../../../_mapComponents/MapFloatingPanel'
import { SwlPlantInnerTab } from '../../swlAdmin/SwlPlantInnerTab'
import { swlInnerKindOfTable } from '../../swlAdmin/swlPlantInnerSample'
import {
  SwlAssetTabBody,
  SELECTED_ROW_ACCENT,
  SELECTED_ROW_NO_BORDER,
  SelectedRowAccent,
  overPanelCenter,
  buildSwlPlantEquipReportSection,
  isSwlAssetTab,
  swlAssetTabsForTable,
} from '../../swlAdmin/SwlAssetTabs'
import type { RelatedChildModalPlacement } from '../../layerClickDetail/relatedChildModalPlacement'
import { SwlDrainageCustomerTab } from '../../swlAdmin/SwlDrainageCustomerTab'
import { useMapContext } from '../../../_mapComponents/MapContext'
import { COMPLAINT_DETAIL_PANEL_DEFAULT_TOP } from '../../../_mapComponents/complaint/complaintPanelLayout'
import {
  getDefineFieldDisplayLabel,
  getRowKey,
  getRowValueByField,
  isDefineFieldFlagTrue,
  isGeomLikeDefineFieldName,
  selectDefineLayerDetailFields,
  selectDefineLayerListFields,
  uniqueDefineLayerFields,
  type DefineFieldLike,
} from '../../../_mapComponents/standard/defineLayerRowUtils'
import { WtlNetworkMapAttachmentSection } from '../networkMap/WtlNetworkMapAttachmentSection'
import {
  loadWtlDefineDisplayBundle,
  peekWtlDefineDisplayBundle,
  type WtlDefineDisplayBundle,
} from '../networkMap/wtlNetworkDefineDisplayCache'
import type { WtlNetworkRow } from '../networkMap/wtlNetworkTypes'
import { WtlFacilityDataHistoryTab } from './WtlFacilityDataHistoryTab'
import type { WtlFacilityListRow } from './WtlFacilityListView'
import {
  buildFacilityInfoByFieldMatchTarget,
  buildFacilityInfoByFtrIdnTarget,
  lookupFacilityByShowTitleValue,
  shouldShowFacilityInfoSearch,
  type FacilityInfoSearchKind,
} from '../../layerClickDetail/layerClickFacilityInfo'
import {
  WtlFacilityRelatedDetailFloating,
  WtlMappedFacilityFloating,
  type WtlMappedFacilityTarget,
} from './WtlFacilityRelatedDetailFloating'
import { facilityTabLabel } from './wtlFacilityCatalog'
import { SearchableCodeSelect } from './SearchableCodeSelect'
import adminTabsJson from '@/config/wtlAdmin/adminTabs.json'
import { swlEquipTypeOfTable } from '@/lib/swlAsset/swlAsset'

/**
 * 기본정보 칸 배치 — 테이블별. 한 줄에 칸 1개(전체 폭) 또는 2개(반씩). 필드명은 대소문자 무시.
 * 여기 없는 상세 칸은 맨 뒤에 전체 폭으로 붙음. 표에 없는 테이블은 기존처럼 한 줄에 하나씩.
 */
/**
 * 하수 설비(swl_eqp_* 26종) 기본정보 배치 — 자산등록양식 공통 칸 + 종류별로 자주 나오는 짝.
 * 종류에 없는 칸은 건너뜀. 짝이 하나만 있거나 배치에 없는 칸은 순서대로 둘씩 묶음(SWL_EQP_PAIR_REST)
 */
/** 하수 설비 기본정보 — 이 폭(px)을 넘는 값은 한 줄 전체 */
const LONG_VALUE_PX = 130
/** 하수 설비 기본정보 패널 높이(px) */
const SWL_EQP_BASIC_INFO_PX = 580
const SWL_EQP_LAYOUT: readonly (readonly string[])[] = [
  ['자산명'], // 자산명
  ['자산Code', '설비no'], // 자산코드 | 설비번호
  ['소속시설'], // 소속시설 (값이 길어 한 줄)
  ['자산위치'], // 자산위치 (값이 길어 한 줄)
  ['시스템', '세부시스템'], // 시스템 | 처리계통
  ['공종', '설비위치'], // 공종 | 공정위치
  ['고유기능', '세부기능'], // 고유기능 | 세부기능
  ['자산형식', '형식'], // 자산형식 | 형식
  ['모델', '제조번호'], // 모델 | 제조번호
  ['규격'], // 규격 (값이 길어 한 줄)
  ['설치일자', '제작년월'], // 설치일자 | 제작년월
  ['내용연수', '실제사용연수'], // 내용연수(년) | 실제사용연수(년)
  ['취득원가', '하자기간'], // 취득원가(원) | 하자기간
  ['제작업체명', '제작업체연락처'], // 제작업체명 | 연락처
  ['납품업체명', '납품업체연락처'], // 납품업체명 | 연락처
  // 종류별 제원 — 있는 종류에서만
  ['전압', '전류'],
  ['설계압력', '정격압력'],
  ['최대압력', '토출관경'],
  ['정격양정', '유량'],
  ['토출구경', '회전수'],
  ['길이', '폭'],
  ['높이', '무게'],
  ['재질내부', '재질외부'],
  ['벨트길이', '벨트폭'],
  ['수로깊이', '수로폭'],
  ['막면적', '모듈막면적'],
  ['모듈수', '분리막수량'],
  ['정격하중', '인양높이'],
  ['주행길이', '운전속도'],
]
/**
 * 기본정보에서 숨길 칸 — 테이블별 (필드명 소문자).
 * 가압장: PRS_VOL·prs_saf 둘 다 '가압능력'이라 prs_saf 를 숨김 (정의 정리 전 임시)
 */
/** 설비관리 기본정보 — 속성명 칸 최대 폭(px) */
const EQUIPMENT_LABEL_COL_MAX_PX = 110
const DETAIL_HIDDEN: Record<string, readonly string[]> = {
  wtl_pres_ps: ['prs_saf'],
  // 흡수정·펌프현황 — 정의에서 geom 이 상세 표시로 되어 있어 좌표 문자열이 칸에 나옴
  wtl_pres_hj_ps: ['geom'],
  wtl_pres_pm_ps: ['geom'],
}
/** 상수 시설관리 탭(adminTabs.json) — 기본정보 높이를 내용에 맞추는 대상 */
const WTL_FACILITY_TABS = new Set<string>(
  ((adminTabsJson as { wtlFacility?: string[] }).wtlFacility ?? []).map((t) => t.toLowerCase())
)
const DETAIL_LAYOUTS: Record<string, readonly (readonly string[])[]> = {
  swl_dran_ps: [
    ['FTR_IDN', 'FTR_CDE'], // 관리번호 | 지형지물부호
    ['DRN_NAM'], // 하수처리장명
    ['MNG_CDE', 'HJD_CDE'], // 관리기관 | 행정읍/면/동
    ['IST_YMD'], // 설치일자
    ['SOO_CDE', 'SBB_CDE'], // 개통상태 | 하수처리방식
    ['PCC_VOL', 'PUC_VOL'], // 청천시 | 우천시 처리용량
    ['gai_ara', 'adp_ara'], // 부지면적 | 처리구역면적
    ['PIP_LEN', 'ANG_DIR'], // 차집관 연장 | 방향각
    ['SHT_NUM', 'DRA_NAM'], // 도엽번호 | 방류수역명
    ['SYS_CHK', 'name'], // 대장초기화여부 | name
    ['remark'], // 비고
  ],
  swl_pump_ps: [
    ['FTR_IDN', 'FTR_CDE'], // 관리번호 | 지형지물부호
    ['PMP_NAM'], // 하수펌프장명
    ['MNG_CDE', 'HJD_CDE'], // 관리기관 | 행정읍/면/동
    ['IST_YMD'], // 설치일자
    ['SBE_CDE', 'SOO_CDE'], // 펌프장용도 | 개통상태
    ['DAY_VOL', 'MAX_VOL'], // 일일처리용량 | 최대저수용량
    ['COS_VOL', 'UOS_VOL'], // 청천시 | 우천시 오수양수능력
    ['USU_VOL', 'PMP_WAL'], // 우수양수능력 | 수위
    ['gai_ara', 'stp_hsl'], // 부지면적 | 표고
    ['SHT_NUM', 'ANG_DIR'], // 도엽번호 | 방향각
    ['SYS_CHK', 'name'], // 대장초기화여부 | name
    ['remark'], // 비고
    ['remark1'], // 비고1
  ],
  swl_spew_ps: [
    ['FTR_IDN', 'FTR_CDE'], // 관리번호 | 지형지물부호
    ['RIV_NAM'], // 방류천명
    ['MNG_CDE', 'HJD_CDE'], // 관리기관 | 행정읍/면/동
    ['IST_YMD'], // 설치일자
    ['VMT_CDE', 'FOR_CDE'], // 토구용도 | 토구형태
    ['SPW_HOL', 'SPW_VEL'], // 각형토구 가로 | 세로
    ['SPW_DIP', 'SPW_HSL'], // 원형토구내경 | 토구표고
    ['SPW_WAL', 'spw_saf'], // 평균수위 | 계획방류량
    ['DRA_IDN', 'DSP_IDN'], // 배수구역 | 처리구역 관리번호
    ['SHT_NUM', 'ANG_DIR'], // 도엽번호 | 방향각
    ['SYS_CHK', 'name'], // 대장초기화여부 | name
    ['remark'], // 비고
    ['remark1'], // 비고1
  ],
  swl_clay_ps: [
    ['FTR_IDN', 'FTR_CDE'], // 관리번호 | 지형지물부호
    ['HJD_CDE', 'IST_YMD'], // 행정읍/면/동 | 설치일자
    ['FOR_CDE', 'MAH_CDE'], // 우수토실형태 | 맨홀존재여부
    ['SHT_NUM', 'ANG_DIR'], // 도엽번호 | 방향각
    ['SYS_CHK'], // 대장초기화여부
  ],
  swl_rsph_ps: [
    ['FTR_IDN', 'FTR_CDE'], // 관리번호 | 지형지물부호
    ['HJD_CDE', 'IST_YMD'], // 행정읍/면/동 | 설치일자
    ['SBA_CDE', 'FOR_CDE'], // 역사이펀용도 | 형태
    ['MOP_CDE'], // 역사이펀재질
    ['std_hol', 'std_vel'], // 가로길이 | 세로길이
    ['SPH_LEN', 'SPH_HSL'], // 역사이펀연장 | 관저고
    ['SHT_NUM', 'ANG_DIR'], // 도엽번호 | 방향각
    ['SYS_CHK'], // 대장초기화여부
  ],
  swl_vent_ps: [
    ['ftr_idn', 'ftr_cde'], // 관리번호 | 지형지물부호
    ['mng_cde', 'hjd_cde'], // 관리기관 | 행정읍/면/동
    ['ist_ymd'], // 설치일자
    ['mop_cde', 'vnt_dip'], // 환기구재질 | 환기구구경
    ['mof_cde', 'hmp_cde'], // 흡출기형식 | 흡출기재질
    ['sht_num', 'ang_dir'], // 도엽번호 | 방향각
    ['sys_chk', 'name'], // 대장초기화여부 | name
    ['remark1'], // 비고1
  ],
  // 저수조 — 정의 테이블은 wtl_tank_ps (건축물 기준 속성)
  wtl_tank_ps: [
    ['bld_nam', 'bld_cde'], // 건축물명 | 직수여부
    ['bld_adr'], // 주소
    ['mng_nam', 'mng_tel'], // 관리자 성명 | 전화번호
    ['tbl_cde', 'tbl_ara'], // 건축물 사용용도 | 건축물 연면적
    ['pms_ymd'], // 사용승인일
    ['rsr_vol', 'rsr_std'], // 용량(m³) | 규격(t)
    ['rsr_cde', 'rsr_loc'], // 재질 | 설치위치
    ['wtc_h1', 'wtc_h2'], // 청소(상반기) | 청소(하반기)
    ['wtr_chk', 'edu_chk'], // 수질검사일자 | 교육이수일자
    ['remark'], // 비고
  ],
  // ── 상수 설비관리 ──
  /** 가압장 흡수정현황 */
  wtl_pres_hj_ps: [
    ['ftr_idn'], // 관리번호
    ['prs_nam'], // 가압장명
    ['prh_loc'], // 위치
    ['srv_ara', 'srv_cnt'], // 시설용량 | 수량
    ['wxlxh'], // W×L×H
    ['mfr_nam', 'mod_nam'], // 제조사 | 모델명
    ['mfg_ymd'], // 제조년월
    ['remark'], // 비고
  ],
  /** 가압장 펌프현황 */
  wtl_pres_pm_ps: [
    ['ftr_idn'], // 관리번호
    ['prs_nam'], // 가압장명
    ['hp_cnt', 'mod_nam'], // 마력X대수 | 모델명
    ['mfr_nam', 'mfg_ymd'], // 제조사 | 제조년도
    ['prs_in', 'prs_out'], // 유입 | 유출
    ['prs_set', 'wtrh_ptnk'], // 설정 | 압력탱크
    ['comprs', 'reli_yn'], // 콤프레샤 | 릴리프
    ['drn_fcl', 'smp_cap'], // 배수시설 | 흡수정 용량
    ['flw_mtr'], // 유량계 형식/구경
    ['fence_yn', 'hypc_yn'], // 휀스 | 차염시설
    ['inst_ctl'], // 계측제어
  ],
  /** 정수장 펌프현황 */
  wtl_puri_dt_ps: [
    ['ftr_idn'], // 관리번호
    ['pur_nam'], // 정수장명
    ['use_typ', 'pmp_typ'], // 용도 | 형식
    ['hp_cnt', 'mod_nam'], // 마력X대수 | 모델명
    ['mfr_nam', 'mfg_ymd'], // 제조사 | 제작년도
    ['remark'], // 비고
  ],
  /** 변류시설 */
  wtl_valv_ps: [
    ['FTR_IDN', 'FTR_CDE'], // 관리번호 | 지형지물부호
    ['MNG_CDE', 'HJD_CDE'], // 관리기관 | 읍면동
    ['IST_YMD', 'prc_nam'], // 설치일자 | 제작회사명
    ['mof_cde', 'for_cde'], // 형식 | 단면형태
    ['mop_cde', 'std_dip'], // 관재질 | 관경
    ['MTH_CDE', 'SAE_CDE'], // 제수변 구동방법 | 회전방향
    ['tro_cnt', 'cro_cnt'], // 제수변 총회전수 | 회전전수
    ['OFF_CDE', 'CST_CDE'], // 개폐여부 | 이상상태
    ['val_saf', 'VAL_STD'], // 설정압력 | 변실규격
    ['PIP_CDE', 'PIP_IDN'], // 상수관로 지형지물부호 | 관리번호
    ['SHT_NUM', 'ANG_DIR'], // 도엽번호 | 방향각
    ['SYS_CHK'], // 대장초기화여부
    ['remark'], // 비고
  ],
  /** 염소투입설비 — 상세 모달과 같은 묶음 */
  wtl_infeed_ps: [
    ['inf_nam'], // 사업장명
    ['pur_loc'], // 시설물 위치
    ['fns_ymd'], // 준공일자
    ['inf_ymd', 'inf_agn'], // 설치일자 | 설치업체 (염소투입기)
    ['inf_pct'], // 약품농도
    ['chl_chk'], // 냉각기 여부
    ['chl_ymd', 'chl_agn'], // 냉각기 설치일자 | 냉각기 설치업체
    ['inf_cnt', 'inf_vol'], // 약품탱크 갯수 | 용량
    ['remark'], // 비고
  ],
  /** 수질계측기 — 상세 모달과 같은 묶음 */
  wtl_meter_ps: [
    ['mtr_nam'], // 사업장명
    ['pur_loc'], // 시설물위치
    ['fns_ymd'], // 준공일자
    ['inf_chk', 'inf_ymd'], // 염소투입설비 | 설치일자(염소)
    ['bld_nam', 'mtr_cde'], // 시설명 | 계측기 명칭
    ['mtr_agn', 'mtr_ymd'], // 제조사 | 제조년도
    ['ssr_nam', 'ssr_idn'], // 센서 모델명 | 센서 시리얼 번호
    ['ctr_nam', 'ctr_idn'], // 컨트롤러 모델명 | 컨트롤러 시리얼 번호
  ],
  // ── 상수 시설관리 — 식별 → 이름 → 관리·위치 → 일자 → 제원(종류·방법 → 용량·수치) → 도면 → 기타 ──
  wtl_head_ps: [
    ['ftr_idn', 'ftr_cde'], // 관리번호 | 지형지물부호
    ['hea_nam'], // 수원지명
    ['mng_cde', 'hjd_cde'], // 관리기관코드 | 행정읍/면/동
    ['bjd_cde', 'fns_ymd'], // 법정동 | 준공일자
    ['rhd_adr'], // 도로명주소
    ['wsr_cde', 'riv_nam'], // 수원구분 | 하천명
    ['rsv_vol', 'tot_stw'], // 유효저수량 | 총저수량
    ['rsv_ara', 'ful_ara'], // 유역면적 | 만수면적
    ['thr_wal', 'hth_wal'], // 갈수위 | 최대갈수위
    ['dra_wal', 'hdr_wal'], // 홍수위 | 최대홍수위
    ['avg_wal', 'kee_wal'], // 평수위 | 사수위
    ['gua_ara', 'gua_pop'], // 상수원보호구역면적 | 상수원보호구역인구
    ['cnt_num', 'sht_num'], // 공사번호 | 도엽번호
    ['sys_chk', 'org_idn'], // 대장초기화여부 | 기관코드
    ['ogc_fid', 'gbn_cde'], // 번호 | 구분코드
    ['ins_usr', 'ins_ymd'], // 입력자 | 입력일자
    ['mod_usr', 'mod_ymd'], // 수정자 | 수정일자
  ],
  wtl_gain_ps: [
    ['FTR_IDN', 'FTR_CDE'], // 관리번호 | 지형지물부호
    ['GAI_NAM'], // 취수장명
    ['HJD_CDE', 'FNS_YMD'], // 읍면동 | 준공일자 (관리기관 칸 없음)
    ['WSR_CDE', 'WGW_CDE'], // 수원구분 | 취수방법
    ['WRW_CDE', 'PMP_CNT'], // 도수방법 | 펌프대수
    ['AGA_VOL', 'HGA_VOL'], // 평균취수량 | 최대취수량
    ['GAI_ARA', 'SHT_NUM'], // 부지면적 | 도엽번호
    ['SYS_CHK'], // 대장초기화여부
  ],
  wtl_puri_as: [
    ['FTR_IDN', 'FTR_CDE'], // 관리번호 | 지형지물부호
    ['PUR_NAM'], // 정수장명
    ['MNG_CDE', 'HJD_CDE'], // 관리기관 | 읍면동
    ['FNS_YMD'], // 준공일자
    ['pur_loc'], // 정수장위치
    ['WSR_CDE', 'SAM_CDE'], // 수원구분 | 여과방법
    ['PUR_VOL', 'pwr_saf'], // 처리용량 | 사용전력
    ['gai_ara', 'SHT_NUM'], // 부지면적 | 도엽번호
    ['SYS_CHK'], // 대장초기화여부
    ['remark'], // 비고
  ],
  wtl_serv_ps: [
    ['FTR_IDN', 'FTR_CDE'], // 관리번호 | 지형지물부호
    ['SRV_NAM'], // 배수지명
    ['HJD_CDE', 'FNS_YMD'], // 읍면동 | 준공일자 (관리기관 칸 없음)
    ['srv_adr'], // 주소
    ['SAG_CDE', 'SCW_CDE'], // 관리방법 | 배수지제어방법
    ['SRV_VOL', 'gai_ara'], // 시설용량 | 부지면적
    ['HGH_WAL', 'LOW_WAL'], // 최고수위 | 최저수위
    ['srv_reg', 'srv_cnt'], // 규격 | 수량
    ['SHT_NUM', 'SYS_CHK'], // 도엽번호 | 대장초기화여부
    ['remark'], // 비고
  ],
  wtl_pres_ps: [
    ['FTR_IDN', 'FTR_CDE'], // 관리번호 | 지형지물부호
    ['PRS_NAM'], // 가압장명
    ['MNG_CDE', 'HJD_CDE'], // 관리기관 | 읍면동
    ['FNS_YMD'], // 준공일자
    ['prs_loc'], // 주소
    ['SAG_CDE', 'prs_count'], // 관리방법 | 펌프 대수
    ['PRS_VOL'], // 가압능력 (같은 이름 prs_saf 는 DETAIL_HIDDEN 으로 숨김)
    ['prs_cnt', 'prs_hsl'], // 가압수혜가구 | 가압장표고
    ['gai_ara', 'SHT_NUM'], // 부지면적 | 도엽번호
    ['SYS_CHK'], // 대장초기화여부
    ['remark'], // 비고
    ['remark1'], // 비고1
  ],
  wtl_fire_ps: [
    ['FTR_IDN', 'FTR_CDE'], // 관리번호 | 지형지물부호
    ['MNG_CDE', 'HJD_CDE'], // 관리기관 | 읍면동
    ['IST_YMD'], // 설치일자
    ['MOF_CDE', 'FIR_DIP'], // 소화전형식 | 소화전구경
    ['std_dip', 'SUP_HIT'], // 관경 | 급수탑높이
    ['HOM_NUM'], // 수용가번호
    ['SHT_NUM', 'ANG_DIR'], // 도엽번호 | 방향각
    ['SYS_CHK'], // 대장초기화여부
    ['remark'], // 비고
  ],
  wtl_flow_ps: [
    ['FTR_IDN', 'FTR_CDE'], // 관리번호 | 지형지물부호
    ['MNG_CDE', 'HJD_CDE'], // 관리기관 | 읍면동
    ['IST_YMD'], // 설치일자
    ['GAG_CDE', 'MOF_CDE'], // 유량계종류 | 유량계형식
    ['std_dip', 'prc_nam'], // 관경 | 제작회사명
    ['PIP_CDE', 'PIP_IDN'], // 상수관로 지형지물부호 | 관리번호
    ['SHT_NUM', 'ANG_DIR'], // 도엽번호 | 방향각
    ['SYS_CHK'], // 대장초기화여부
    ['remark'], // 비고
  ],
  wtl_prga_ps: [
    ['FTR_IDN', 'FTR_CDE'], // 관리번호 | 지형지물부호
    ['MNG_CDE', 'HJD_CDE'], // 관리기관 | 읍면동
    ['IST_YMD'], // 설치일자
    ['PGA_CDE', 'MOF_CDE'], // 수압계종류 | 수압계형식
    ['std_dip', 'PIP_DIP'], // 관경 | 배수관구경
    ['STD_SAF', 'AVG_SAF'], // 기준압력 | 평균압력
    ['MSR_SAF'], // 측정압력
    ['PIP_CDE', 'PIP_IDN'], // 상수관로 지형지물부호 | 관리번호
    ['SHT_NUM', 'ANG_DIR'], // 도엽번호 | 방향각
    ['SYS_CHK'], // 대장초기화여부
    ['remark'], // 비고
  ],
}

/**
 * 설비관리 시설 상세 모달 위치 — 위에서 60px, 목록·상세 패널 오른쪽 끝에서 20px.
 * (기본 너비에서 left 약 1015px) 패널 너비를 바꾸면 따라 움직임
 */
const EQUIP_FACILITY_DETAIL_TOP = 60
const EQUIP_FACILITY_DETAIL_GAP = 20
/**
 * 칸 형식이 TEXT 인데 값은 수치인 칸 — 수치처럼 오른쪽 정렬
 * (우수토실·환기구의 방향각, 환기구구경, 변류시설의 제수변총회전수·제수변회전전수·설정압력)
 */
const NUMERIC_TEXT_FIELDS = new Set(['ang_dir', 'vnt_dip', 'tro_cnt', 'cro_cnt', 'val_saf'])

import { WtlFacilityTableLoadingRow } from './WtlFacilityTableLoadingRow'
import { resolveSwlOwnerFacility, type SwlOwnerFacility } from './swlOwnerFacility'
import { DataHistoryCardSection } from '../../../_mapComponents/dataHistoryCard/DataHistoryCardSection'
import { isTankHistoryGubun } from '../../../_mapComponents/dataHistoryCard/dataHistoryCardExtra'
import {
  buildWtlFacilityDetailReportHtml,
  type FacilityReportAttrRow,
  type FacilityReportTableSection,
} from './wtlFacilityDetailReport'
import { recordDataViewLog } from '@/lib/recordDataViewLog'

const SER_ENG = 'wtlFacility'

/**
 * 수치 칸(용량·면적·연장·방향각 등) — 오른쪽 정렬. 숫자 형식이어도 키·관리번호(식별자)는 왼쪽
 */
function isQuantityField(f: { define_field_name?: unknown; define_field_type?: unknown; define_field_is_key?: unknown }): boolean {
  if (NUMERIC_TEXT_FIELDS.has(String(f.define_field_name ?? '').trim().toLowerCase())) return true
  const type = String(f.define_field_type ?? '').trim().toUpperCase()
  if (!/^(NUMBER|NUMERIC|DECIMAL|INT|INTEGER|BIGINT|SMALLINT|DOUBLE|FLOAT|REAL)\b/.test(type)) return false
  if (String(f.define_field_is_key ?? '').trim().toLowerCase() === 'true') return false
  return String(f.define_field_name ?? '').trim().toLowerCase() !== 'ftr_idn'
}

/**
 * 기본정보 수정 입력칸 — 보기 화면과 행 높이가 같도록 셀 안쪽 여백(위아래 3px)과 합쳐
 * 글자 한 줄 높이(1lh) + 6px. 셀은 수정 중일 때 py-[3px] (보기: py-1.5 = 6px)
 */
/** 일자 필드(…_YMD) — DB 값은 8자리 문자열 YYYYMMDD */
function isYmdFieldName(key: string): boolean {
  return /_ymd$/i.test(key)
}
/** 'YYYYMMDD' → 'YYYY-MM-DD' (실제 있는 날짜만). 아니면 null */
function ymdToIso(v: string): string | null {
  const m = /^(\d{4})(\d{2})(\d{2})$/.exec(v.trim())
  if (!m) return null
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])]
  const dt = new Date(Date.UTC(y, mo - 1, d))
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return null
  return `${m[1]}-${m[2]}-${m[3]}`
}
const editInputClass =
  'h-[calc(1lh+6px)] w-full min-w-0 rounded border border-border bg-background px-1 py-0 text-[11px] leading-[inherit] outline-none focus:border-primary focus:ring-1 focus:ring-primary/25'

const btnPrimary =
  'inline-flex h-7 items-center gap-1 rounded border border-primary bg-primary px-2 text-[11px] font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50'
const btnGhost =
  'inline-flex h-7 items-center gap-1 rounded border border-border bg-background px-2 text-[11px] font-medium text-muted-foreground hover:bg-muted/50 disabled:opacity-50'

const DATA_HISTORY_PAGE_SIZE = 30

function collectHistoryKeyValues(
  row: WtlFacilityListRow,
  fields: DefineFieldLike[]
): string[] {
  const out = new Set<string>()
  const keyField =
    fields.find((f) =>
      isDefineFieldFlagTrue(
        (f as DefineFieldLike & { define_field_is_key?: unknown }).define_field_is_key
      )
    ) ?? null
  const keyName = String(keyField?.define_field_name ?? '').trim() || null
  const fromKey = getRowKey(row.record, keyName)
  if (fromKey != null && String(fromKey).trim()) out.add(String(fromKey).trim())

  const ftr = getRowValueByField(row.record, 'ftr_idn')
  if (ftr != null && String(ftr).trim()) out.add(String(ftr).trim())

  if (row.ogcFid != null && Number.isFinite(row.ogcFid)) {
    out.add(String(row.ogcFid))
  }
  const ogc = getRowValueByField(row.record, 'ogc_fid')
  if (ogc != null && String(ogc).trim()) out.add(String(ogc).trim())

  return [...out]
}

function relatedListFieldsFromBundle(
  bundle: WtlDefineDisplayBundle | null
): DefineFieldLike[] {
  const all = bundle?.fields ?? []
  const selected = selectDefineLayerListFields(all)
  if (selected.length > 0) return selected
  return all.filter((f) => {
    const name = String(f.define_field_name ?? '')
      .trim()
      .toLowerCase()
    return name && name !== 'geom' && name !== 'ogc_fid'
  })
}

type Props = {
  row: WtlFacilityListRow
  onClose: () => void
  /** layer / public_layer 등 — 없으면 layer */
  schema?: string
  onUpdated?: (row: WtlFacilityListRow) => void
  onDeleted?: (id: string) => void
  /** 이력 되돌리기 후 목록·상세 재조회 */
  onHistoryReverted?: () => void
  /** 설비관리 기본정보 — 가압장명·정수장명·사업장명 값 칸에 시설 정보 보기 */
  showFacilityInfoLink?: boolean
  /** 설비관리 — data_history 이력 카드 탭 (추가·수정·삭제, agency 공개) */
  showHistoryCard?: boolean
  /** 데이터 이력관리 조회 서비스명 (시설관리·설비관리 등) */
  serviceName?: string | null
}

type FieldEditMeta = DefineFieldLike & {
  define_field_is_key?: unknown
  define_field_read_only?: unknown
}

type RelatedTabDef = {
  table: string
  defineTable: string
  label: string
}

type RelatedRow = {
  ogcFid: number | null
  record: Record<string, unknown>
  geom: unknown | null
}

type ActiveTab = 'attach' | 'dataHistory' | 'historyCard' | string

function toNetworkItem(row: WtlFacilityListRow): WtlNetworkRow {
  return {
    id: row.id,
    layerKey: row.relatedParentKey || row.layerKey || row.tableName,
    geomKind: 'point',
    name: row.name,
    diameter: '',
    material: '',
    length: '',
    year: '',
    status: '',
    hjd: '',
    attrs: [],
    geom: (row.geom as GeoJSON.Geometry | null) ?? null,
    record: row.record,
    fieldsTable: row.fieldsTable,
    fieldsTableFallback: row.fieldsTableFallback,
  }
}

function fallbackDetailFields(record: Record<string, unknown> | null): DefineFieldLike[] {
  if (!record) return []
  return Object.keys(record)
    .filter((k) => {
      const lower = k.toLowerCase()
      return lower !== 'geom' && lower !== 'geometry' && lower !== 'the_geom'
    })
    .map((name, idx) => ({
      define_field_name: name,
      define_field_kor_name: name,
      define_field_idx: idx,
      define_field_show_detail: true,
      define_field_type: 'TEXT',
    }))
}

function resolveParentFtrIdn(
  row: WtlFacilityListRow,
  keyFieldName: string | null
): string {
  const fromRecord = getRowValueByField(row.record, 'ftr_idn')
  if (fromRecord != null && String(fromRecord).trim()) {
    return String(fromRecord).trim()
  }
  const fromKey = getRowKey(row.record, keyFieldName)
  if (fromKey != null && String(fromKey).trim()) {
    return String(fromKey).trim()
  }
  return String(row.name ?? '').trim()
}

export function WtlFacilityDetailPanel({
  row: rowProp,
  onClose,
  schema: schemaProp,
  onUpdated,
  onDeleted,
  onHistoryReverted,
  showFacilityInfoLink = false,
  showHistoryCard = false,
  serviceName = '시설관리',
}: Props) {
  const canWrite = useSerWriteAccess(SER_ENG)
  const theme = useResolvedThemeSafe()
  const mapContext = useMapContext()
  const reportFloatingLeftPx = (mapContext?.mapPaddingLeft ?? 0) + 56
  const [localRow, setLocalRow] = useState(rowProp)
  const [bundle, setBundle] = useState<WtlDefineDisplayBundle | null>(null)
  const [activeTab, setActiveTab] = useState<ActiveTab>('')
  const [relatedTabs, setRelatedTabs] = useState<RelatedTabDef[]>([])
  const [relatedRows, setRelatedRows] = useState<RelatedRow[]>([])
  const [relatedTotal, setRelatedTotal] = useState(0)
  const [relatedBundle, setRelatedBundle] = useState<WtlDefineDisplayBundle | null>(null)
  const [relatedLoading, setRelatedLoading] = useState(false)
  const [relatedError, setRelatedError] = useState<string | null>(null)
  const [relatedDetail, setRelatedDetail] = useState<RelatedRow | null>(null)
  /** 관련 설비 상세 위치 — 하수 설비 상세처럼 목록·상세 패널 위 가운데 */
  const [relatedAnchor, setRelatedAnchor] = useState<RelatedChildModalPlacement | null>(null)
  const [facilityInfo, setFacilityInfo] = useState<WtlMappedFacilityTarget | null>(null)
  const [facilityLookupBusy, setFacilityLookupBusy] = useState(false)
  const [facilityLookupError, setFacilityLookupError] = useState<string | null>(null)
  /** 상세 모달 접힘 — 다른 행을 열어도 유지 */
  const [detailCollapsed, setDetailCollapsed] = useState(false)
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState<Record<string, string>>({})
  const [saving, setSaving] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [editError, setEditError] = useState<string | null>(null)
  /** 행 전환 시 탭을 배열 첫 항목으로 되돌리기 위한 세대 */
  const [tabSelectEpoch, setTabSelectEpoch] = useState(0)
  const [reportOpen, setReportOpen] = useState(false)
  const [reportHtml, setReportHtml] = useState('')
  const [printing, setPrinting] = useState(false)
  const reportIframeRef = useRef<HTMLIFrameElement | null>(null)
  /** 물리 컬럼명(소문자) → PG data_type — BOOLEAN 체크박스 판별 */
  const [columnTypes, setColumnTypes] = useState<Record<string, string>>({})
  const [columnTypesReady, setColumnTypesReady] = useState(false)

  const row = localRow
  /** 하수 설비 — 소속시설(하수처리장) 매칭 결과. 맞는 시설이 있을 때만 기본정보 '소속시설' 칸에 바로보기 */
  const swlOwnerName = swlEquipTypeOfTable(String(row.tableName ?? ''))
    ? String(row.record?.['소속시설'] ?? row.record?.['처리장'] ?? '').trim()
    : ''
  const [swlOwnerState, setSwlOwnerState] = useState<{ name: string; value: SwlOwnerFacility | null }>({
    name: '',
    value: null,
  })
  useEffect(() => {
    if (!swlOwnerName) return
    let alive = true
    resolveSwlOwnerFacility(swlOwnerName)
      .then((value) => {
        if (alive) setSwlOwnerState({ name: swlOwnerName, value })
      })
      .catch(() => {
        if (alive) setSwlOwnerState({ name: swlOwnerName, value: null })
      })
    return () => {
      alive = false
    }
  }, [swlOwnerName])
  const swlOwner = swlOwnerState.name === swlOwnerName ? swlOwnerState.value : null
  const schema =
    String(schemaProp ?? '')
      .trim()
      .toLowerCase() || 'layer'

  useEffect(() => {
    setLocalRow(rowProp)
    setEditing(false)
    setDraft({})
    setEditError(null)
    setSaving(false)
    setDeleting(false)
  }, [rowProp])

  useEffect(() => {
    const table = String(row.tableName || row.fieldsTable || '')
      .trim()
      .replace(/^.*\./, '')
      .toLowerCase()
    if (!table) {
      setColumnTypes({})
      setColumnTypesReady(false)
      return
    }
    let cancelled = false
    setColumnTypesReady(false)
    void call('', 'POST', {
      service: 'layerRowService',
      action: 'listTableColumnTypes',
      params: { table, schema },
    })
      .then((res) => {
        if (cancelled) return
        const data = (res?.data ?? res) as
          | { columns?: Array<{ name?: string; dataType?: string }> }
          | undefined
        const next: Record<string, string> = {}
        for (const c of Array.isArray(data?.columns) ? data.columns : []) {
          const name = String(c?.name ?? '')
            .trim()
            .toLowerCase()
          const dataType = String(c?.dataType ?? '')
            .trim()
            .toLowerCase()
          if (name && dataType) next[name] = dataType
        }
        setColumnTypes(next)
        setColumnTypesReady(true)
      })
      .catch(() => {
        if (cancelled) return
        setColumnTypes({})
        setColumnTypesReady(true)
      })
    return () => {
      cancelled = true
    }
  }, [row.tableName, row.fieldsTable, schema, row.id])

  const networkItem = useMemo(() => toNetworkItem(row), [row])
  const parentKey = String(row.relatedParentKey || row.layerKey || '')
    .trim()
    .toLowerCase()

  useEffect(() => {
    const table = String(row.fieldsTable ?? '').trim()
    if (!table) {
      setBundle(null)
      return
    }
    const peeked = peekWtlDefineDisplayBundle(table, row.fieldsTableFallback)
    if (peeked) {
      setBundle(peeked)
      return
    }
    let cancelled = false
    void loadWtlDefineDisplayBundle(table, row.fieldsTableFallback).then((b) => {
      if (!cancelled) setBundle(b)
    })
    return () => {
      cancelled = true
    }
  }, [row.fieldsTable, row.fieldsTableFallback, row.id])

  useEffect(() => {
    setRelatedTabs([])
    setRelatedRows([])
    setRelatedTotal(0)
    setRelatedBundle(null)
    setRelatedError(null)
    setRelatedDetail(null)
    setFacilityInfo(null)
    setFacilityLookupBusy(false)
    setFacilityLookupError(null)
    setActiveTab('')
    setTabSelectEpoch((n) => n + 1)

    if (
      parentKey !== 'wtl_pres_ps' &&
      parentKey !== 'wtl_puri_as' &&
      parentKey !== 'wtl_serv_ps'
    ) {
      return
    }

    let cancelled = false
    void call('', 'POST', {
      service: 'wtlNetworkService',
      action: 'listWtlNetworkRelatedChildTables',
      params: { parentLayerKey: parentKey },
    })
      .then((res) => {
        if (cancelled) return
        const data = (res?.data ?? res) as { tabs?: RelatedTabDef[] } | undefined
        const raw = Array.isArray(data?.tabs) ? data.tabs : []
        const next = raw
          .map((t) => {
            const table = String(t.table ?? '')
              .trim()
              .toLowerCase()
            const defineTable =
              String(t.defineTable ?? '')
                .trim()
                .toLowerCase() || table
            return {
              table,
              defineTable,
              label: String(t.label ?? '').trim() || table,
            }
          })
          .filter((t) => t.table)
        setRelatedTabs(next)
        setTabSelectEpoch((n) => n + 1)
      })
      .catch(() => {
        if (cancelled) return
        setRelatedTabs([])
        setTabSelectEpoch((n) => n + 1)
      })

    return () => {
      cancelled = true
    }
  }, [parentKey, row.id])

  const allFields = bundle?.fields ?? []
  const keyField = useMemo(
    () =>
      allFields.find((f) =>
        isDefineFieldFlagTrue(
          (f as DefineFieldLike & { define_field_is_key?: unknown }).define_field_is_key
        )
      ) ?? null,
    [allFields]
  )
  const keyFieldName = String(keyField?.define_field_name ?? '').trim() || null
  const ftrIdn = resolveParentFtrIdn(row, keyFieldName)
  const parentBizName = useMemo(() => {
    for (const field of ['pur_nam', 'srv_nam', 'prs_nam'] as const) {
      const v = getRowValueByField(row.record, field)
      if (v != null && String(v).trim()) return String(v).trim()
    }
    return String(row.name ?? '').trim()
  }, [row.record, row.name])

  const titleField = useMemo(
    () => allFields.find((f) => isDefineFieldFlagTrue(f.define_field_show_title)) ?? null,
    [allFields]
  )
  const titleFieldName = String(titleField?.define_field_name ?? '').trim() || null

  const headerTitle = useMemo(() => {
    if (titleFieldName) {
      const raw = getRowValueByField(row.record, titleFieldName)
      const formatted = formatDefineFieldDisplayValue(
        raw,
        titleField?.define_field_type,
        bundle?.codesByField?.[titleFieldName.toLowerCase()],
        ''
      )
      if (formatted.trim()) return formatted
    }
    return row.name || '시설 상세'
  }, [
    bundle?.codesByField,
    row.name,
    row.record,
    titleField?.define_field_type,
    titleFieldName,
  ])

  const headerLayerLabel = useMemo(() => {
    const table = String(row.tableName || row.fieldsTable || row.layerKey || '').trim()
    if (!table) return ''
    return facilityTabLabel(table) || table
  }, [row.tableName, row.fieldsTable, row.layerKey])

  const detailFields = useMemo(() => {
    const selectedFields = selectDefineLayerDetailFields(allFields)
    if (selectedFields.length > 0) return selectedFields
    if (allFields.length > 0) {
      return uniqueDefineLayerFields(allFields).filter((f) => {
        const name = String(f.define_field_name ?? '')
          .trim()
          .toLowerCase()
        return name && name !== 'geom'
      })
    }
    return fallbackDetailFields(row.record)
  }, [allFields, row.record])

  const codesByField = bundle?.codesByField ?? {}
  const fieldsLoading = Boolean(String(row.fieldsTable ?? '').trim()) && bundle == null
  const sourceTableKey = String(row.tableName || row.fieldsTable || '')
    .trim()
    .replace(/^.*\./, '')
    .toLowerCase()

  const openFacilityInfoSearch = useCallback(
    async (
      kind: FacilityInfoSearchKind,
      fieldKey: string,
      korName: unknown,
      rawValue: unknown
    ) => {
      setFacilityLookupError(null)
      if (kind === 'byFieldMatch') {
        const { target, error } = buildFacilityInfoByFieldMatchTarget(
          sourceTableKey,
          fieldKey,
          rawValue,
          schema
        )
        if (!target) {
          setFacilityLookupError(error || '배수설비구역을 찾을 수 없습니다.')
          return
        }
        setFacilityInfo(target)
        return
      }
      if (kind === 'byFtrIdn') {
        const target = buildFacilityInfoByFtrIdnTarget(
          fieldKey,
          korName,
          ftrIdn,
          schema
        )
        if (!target) {
          setFacilityLookupError('시설 정보를 찾을 수 없습니다.')
          return
        }
        setFacilityInfo(target)
        return
      }
      const value = rawValue != null ? String(rawValue).trim() : ''
      setFacilityLookupBusy(true)
      try {
        const { target, error } = await lookupFacilityByShowTitleValue({
          value,
          schema,
        })
        if (!target) {
          setFacilityLookupError(error || '일치하는 시설을 찾을 수 없습니다.')
          return
        }
        setFacilityInfo(target)
      } finally {
        setFacilityLookupBusy(false)
      }
    },
    [ftrIdn, schema, sourceTableKey]
  )

  const editTarget = useMemo(() => {
    const table = String(row.tableName || row.fieldsTable || '')
      .trim()
      .replace(/^.*\./, '')
      .toLowerCase()
    if (!table || !row.record) return null

    let keyField = keyFieldName
    let keyValue: string | null = null
    if (keyField) {
      const fromKey = getRowKey(row.record, keyField)
      if (fromKey != null && String(fromKey).trim()) keyValue = String(fromKey).trim()
    }
    if (keyValue == null) {
      for (const f of ['ogc_fid', 'gid', 'id'] as const) {
        const v = getRowValueByField(row.record, f)
        if (v != null && String(v).trim()) {
          keyField = f
          keyValue = String(v).trim()
          break
        }
      }
    }
    if (keyValue == null && row.ogcFid != null && Number.isFinite(row.ogcFid)) {
      keyField = keyField || 'ogc_fid'
      keyValue = String(row.ogcFid)
    }
    if (!keyField || !keyValue) return null
    return { table, schema, keyField, keyValue }
  }, [row.tableName, row.fieldsTable, row.record, row.ogcFid, keyFieldName, schema])

  // 데이터 이력관리에 조회 저장을 위해 추가
  // 레이어명 = 선택 레이어(tableName). fields 로딩 후 1회(키필드 확정)
  useEffect(() => {
    if (!editTarget) return
    if (row.fieldsTable && !bundle) return
    const logTable = String(row.tableName ?? '')
      .trim()
      .replace(/^.*\./, '')
      .toLowerCase()
    if (!logTable) return
    recordDataViewLog({
      tableName: logTable,
      keyField: editTarget.keyField,
      keyValue: editTarget.keyValue,
      serviceName,
    })
  }, [
    row.id,
    row.tableName,
    row.fieldsTable,
    bundle,
    editTarget?.keyField,
    editTarget?.keyValue,
    serviceName,
  ])

  const isFieldEditable = useCallback(
    (f: FieldEditMeta) => {
      const key = String(f.define_field_name ?? '').trim()
      if (!key || isGeomLikeDefineFieldName(key)) return false
      if (
        keyFieldName &&
        key.toLowerCase() === keyFieldName.toLowerCase()
      ) {
        return false
      }
      if (isDefineFieldFlagTrue(f.define_field_read_only)) return false
      return true
    },
    [keyFieldName]
  )

  const beginEdit = useCallback(() => {
    if (!canWrite || !editTarget || !row.record) return
    const next: Record<string, string> = {}
    for (const f of detailFields as FieldEditMeta[]) {
      if (!isFieldEditable(f)) continue
      const key = String(f.define_field_name ?? '').trim()
      if (!key) continue
      const raw = getRowValueByField(row.record, key)
      if (
        shouldUseBooleanCheckbox(
          f.define_field_type,
          columnTypes[key.toLowerCase()],
          columnTypesReady
        )
      ) {
        next[key] = booleanDraftValue(raw)
      } else {
        next[key] = raw == null ? '' : String(raw)
      }
    }
    setDraft(next)
    setEditError(null)
    setEditing(true)
  }, [
    canWrite,
    editTarget,
    row.record,
    detailFields,
    isFieldEditable,
    columnTypes,
    columnTypesReady,
  ])

  const cancelEdit = useCallback(() => {
    setEditing(false)
    setDraft({})
    setEditError(null)
  }, [])

  const handleSave = useCallback(async () => {
    if (!canWrite || !editTarget || !row.record) return
    setSaving(true)
    setEditError(null)
    try {
      const res = await call('', 'POST', {
        service: 'layerRowService',
        action: 'updateTableRowByKey',
        params: {
          table: editTarget.table,
          schema: editTarget.schema,
          keyValue: editTarget.keyValue,
          keyField: editTarget.keyField,
          changes: draft,
          includeHiddenDetail: false,
        },
      })
      const data = res?.data ?? res
      if (data?.error || data?.success === false) {
        setEditError(String(data?.error ?? '수정에 실패했습니다.'))
        return
      }
      const updatedRecord: Record<string, unknown> = { ...row.record, ...draft }
      const next: WtlFacilityListRow = {
        ...row,
        record: updatedRecord,
        name: (() => {
          if (titleFieldName) {
            const raw = getRowValueByField(updatedRecord, titleFieldName)
            const formatted = formatDefineFieldDisplayValue(
              raw,
              titleField?.define_field_type,
              codesByField[titleFieldName.toLowerCase()],
              ''
            )
            if (formatted.trim()) return formatted
          }
          return row.name
        })(),
      }
      setLocalRow(next)
      onUpdated?.(next)
      setEditing(false)
      setDraft({})
    } catch (e: unknown) {
      setEditError(e instanceof Error ? e.message : '수정에 실패했습니다.')
    } finally {
      setSaving(false)
    }
  }, [
    canWrite,
    editTarget,
    row,
    draft,
    titleFieldName,
    titleField?.define_field_type,
    codesByField,
    onUpdated,
  ])

  const handleDelete = useCallback(async () => {
    if (!canWrite || !editTarget) return
    const label = String(row.name || editTarget.keyValue).trim() || '이 시설'
    if (!window.confirm(`「${label}」을(를) 삭제할까요?`)) return
    setDeleting(true)
    setEditError(null)
    try {
      const res = await call('', 'POST', {
        service: 'layerRowService',
        action: 'deleteTableRowByKey',
        params: {
          table: editTarget.table,
          schema: editTarget.schema,
          keyValue: editTarget.keyValue,
          keyField: editTarget.keyField,
        },
      })
      const data = res?.data ?? res
      if (data?.error || data?.success === false) {
        setEditError(String(data?.error ?? '삭제에 실패했습니다.'))
        return
      }
      onDeleted?.(row.id)
      onClose()
    } catch (e: unknown) {
      setEditError(e instanceof Error ? e.message : '삭제에 실패했습니다.')
    } finally {
      setDeleting(false)
    }
  }, [canWrite, editTarget, row.name, row.id, onDeleted, onClose])

  const activeRelated = useMemo(
    () => relatedTabs.find((t) => t.table === activeTab) ?? null,
    [relatedTabs, activeTab]
  )

  useEffect(() => {
    if (!activeRelated || (!ftrIdn && !parentBizName)) {
      setRelatedRows([])
      setRelatedTotal(0)
      setRelatedBundle(null)
      setRelatedError(null)
      setRelatedLoading(false)
      setRelatedDetail(null)
      return
    }

    let cancelled = false
    setRelatedLoading(true)
    setRelatedError(null)
    setRelatedRows([])
    setRelatedTotal(0)
    setRelatedDetail(null)

    const defineTable = activeRelated.defineTable || activeRelated.table
    const peeked = peekWtlDefineDisplayBundle(defineTable, null)
    if (peeked) setRelatedBundle(peeked)

    void Promise.all([
      call('', 'POST', {
        service: 'wtlNetworkService',
        action: 'listWtlNetworkRelatedChildRows',
        params: {
          table: activeRelated.table,
          defineTable,
          ftrIdn,
          parentBizName,
          limit: 200,
        },
      }),
      peeked ? Promise.resolve(peeked) : loadWtlDefineDisplayBundle(defineTable, null),
    ])
      .then(([res, nextBundle]) => {
        if (cancelled) return
        const data = (res?.data ?? res) as
          | { rows?: RelatedRow[]; total?: number }
          | undefined
        const rows = Array.isArray(data?.rows)
          ? data.rows.map((r) => ({
              ogcFid:
                r.ogcFid != null && Number.isFinite(Number(r.ogcFid))
                  ? Number(r.ogcFid)
                  : null,
              record:
                r.record && typeof r.record === 'object'
                  ? (r.record as Record<string, unknown>)
                  : {},
              geom: r.geom ?? null,
            }))
          : []
        setRelatedRows(rows)
        setRelatedTotal(Number(data?.total ?? rows.length) || rows.length)
        setRelatedBundle(nextBundle)
      })
      .catch(() => {
        if (cancelled) return
        setRelatedRows([])
        setRelatedTotal(0)
        setRelatedError('목록을 불러오지 못했습니다.')
      })
      .finally(() => {
        if (!cancelled) setRelatedLoading(false)
      })

    return () => {
      cancelled = true
    }
  }, [activeRelated, ftrIdn, parentBizName])

  const relatedListFields = useMemo(() => {
    const all = relatedBundle?.fields ?? []
    const selected = selectDefineLayerListFields(all)
    if (selected.length > 0) return selected
    return all.filter((f) => {
      const name = String(f.define_field_name ?? '')
        .trim()
        .toLowerCase()
      return name && name !== 'geom' && name !== 'ogc_fid'
    })
  }, [relatedBundle])

  const relatedCodes = relatedBundle?.codesByField ?? {}

  const historyCardEnabled =
    showHistoryCard || isTankHistoryGubun(String(row.tableName ?? ''))

  /** 하수펌프장 — 내부시설(예시) 탭. 하수처리장은 자산등록양식 탭(부지·건물·구축물·공정·설비·기술진단 이력)으로 */
  const swlInnerKind = swlInnerKindOfTable(String(row.tableName ?? '')) === 'pump' ? 'pump' : null
  /** 하수 처리장·처리장 설비 — 의성 자산등록양식 탭 */
  const swlAssetTabs = useMemo(() => swlAssetTabsForTable(String(row.tableName ?? '')), [row.tableName])

  /** 하수 배수설비 — 하단 탭 고정: 수용가정보(WIMS)·첨부파일·이력 카드·데이터 이력관리 (#4154) */
  const isSwlDrainage = String(row.tableName ?? '').trim().toLowerCase().replace(/^.*\./, '') === 'swl_bssb_ps'
  /** 하수(swl_*) 테이블 — 기본정보 속성명 칸 150px */
  const isSwlTable = String(row.tableName ?? '').trim().toLowerCase().replace(/^.*\./, '').startsWith('swl_')
  /** 기본정보 배치 — DETAIL_LAYOUTS 에 있는 테이블만 4열(이름|값|이름|값), full 은 값이 나머지 폭 */
  /** 이 행을 가리키는 테이블 이름 후보 — 실제 테이블·정의 테이블·레이어 키가 서로 다를 수 있음 */
  const rowTableKeys = [row.tableName, row.fieldsTable, row.fieldsTableFallback, row.layerKey, row.relatedParentKey]
    .map((t) => String(t ?? '').trim().toLowerCase().replace(/^.*\./, ''))
    .filter(Boolean)
  const detailLayout = rowTableKeys
    .map((k) => DETAIL_LAYOUTS[k] ?? (k.startsWith('swl_eqp_') ? SWL_EQP_LAYOUT : undefined))
    .find((l) => l != null)
  /** 하수 설비 — 짝을 못 찾은 칸·배치 밖 칸도 순서대로 둘씩 묶음 (다른 테이블은 한 줄 전체) */
  const pairRest = detailLayout === SWL_EQP_LAYOUT
  /** 기본정보 값 줄바꿈 없이 … — 설비관리(상수·하수) */
  const noWrapValues = pairRest || serviceName === '설비관리'
  const detailHiddenKey = rowTableKeys.find((k) => DETAIL_HIDDEN[k] != null) ?? ''
  const detailHidden = useMemo(() => new Set(DETAIL_HIDDEN[detailHiddenKey] ?? []), [detailHiddenKey])
  /** 기본정보 높이를 시설에 맞춤 — 하수 전체 + 배치가 정의된 상수 시설. 남는 높이는 하단 탭 */
  /**
   * 기본정보 실제 높이(px) — 머리 + 본문 내용(여백 포함) + 테두리를 재서 그만큼만 차지.
   * 행 높이가 칸 내용(줄바꿈·버튼)에 따라 달라 계산식(swlBasicInfoHeightPx)만으로는 안 맞음. 재기 전엔 계산식
   */
  const basicSectionRef = useRef<HTMLElement>(null)
  const basicHeaderRef = useRef<HTMLDivElement>(null)
  const basicBodyRef = useRef<HTMLDivElement>(null)
  const [basicMeasuredPx, setBasicMeasuredPx] = useState<number | null>(null)
  useEffect(() => {
    const section = basicSectionRef.current
    const header = basicHeaderRef.current
    const body = basicBodyRef.current
    if (!section || !header || !body || typeof ResizeObserver === 'undefined') return
    const measure = () => {
      const border = section.offsetHeight - section.clientHeight
      // scrollHeight 는 본문이 늘어난 높이보다 작아지지 않아(남는 여백 포함) 내용 칸 높이 + 본문 안쪽 여백으로 잼
      const content = body.firstElementChild as HTMLElement | null
      const cs = getComputedStyle(body)
      const pad = (parseFloat(cs.paddingTop) || 0) + (parseFloat(cs.paddingBottom) || 0)
      const inner = content ? content.offsetHeight + pad : body.scrollHeight
      const px = Math.ceil(header.offsetHeight + inner + border)
      setBasicMeasuredPx((prev) => (prev === px ? prev : px))
    }
    const ro = new ResizeObserver(measure)
    ro.observe(header)
    ro.observe(body)
    if (body.firstElementChild) ro.observe(body.firstElementChild)
    return () => ro.disconnect()
  })
  /** 기본정보 높이를 내용에 맞춤 — 하수 전체, 배치가 있는 시설, 상수 시설관리 화면의 모든 시설(저수조처럼 배치가 없어도) */
  /** 목록·상세 패널 오른쪽 끝(px) — 설비관리 시설 상세 모달을 패널 옆에 붙이려고 너비 변화를 따라감 */
  const [panelRightPx, setPanelRightPx] = useState<number | null>(null)
  useEffect(() => {
    if (serviceName !== '설비관리') return
    const host = basicSectionRef.current?.closest('[data-map-side-list-panel]') as HTMLElement | null
    if (!host || typeof ResizeObserver === 'undefined') return
    const update = () => {
      const r = host.getBoundingClientRect()
      const px = Math.round(r.right)
      setPanelRightPx((prev) => (prev === px ? prev : px))
    }
    const ro = new ResizeObserver(update)
    ro.observe(host)
    window.addEventListener('resize', update)
    return () => {
      ro.disconnect()
      window.removeEventListener('resize', update)
    }
  }, [serviceName])
  /** 설비관리(상수·하수)에서 여는 시설 상세 모달 위치 — 그 외 화면은 기본 위치 */
  const facilityInfoAnchor = useMemo(
    () =>
      serviceName === '설비관리' && panelRightPx != null
        ? { top: EQUIP_FACILITY_DETAIL_TOP, left: panelRightPx + EQUIP_FACILITY_DETAIL_GAP }
        : null,
    [serviceName, panelRightPx]
  )
  const fitBasicInfo =
    isSwlTable ||
    detailLayout != null ||
    serviceName === '시설관리' ||
    serviceName === '설비관리' ||
    rowTableKeys.some((k) => WTL_FACILITY_TABS.has(k))
  /** 관련 설비 탭 12px 대상 — 정수장·배수지·가압장. 관련 자식 탭 판단과 같은 키(parentKey), tableName 은 실제 DB 테이블명이라 다를 수 있음 */
  const isPuriTable = parentKey === 'wtl_puri_as' || parentKey === 'wtl_serv_ps' || parentKey === 'wtl_pres_ps'
  /** 관련 설비 표 글자 — 정수장·배수지·가압장만 12px (공통 표 클래스 11px 를 인라인으로 덮음) */
  const relatedFont = isPuriTable ? { fontSize: 12 } : undefined
  const layoutFields = useMemo(() => {
    // 테이블별 숨김 칸 (DETAIL_HIDDEN)
    const list = (detailFields as FieldEditMeta[]).filter(
      (f) => !detailHidden.has(String(f.define_field_name ?? '').trim().toLowerCase())
    )
    if (!detailLayout) return list.map((f) => ({ f, full: false, left: false }))
    const nameOf = (f: FieldEditMeta) => String(f.define_field_name ?? '').trim().toLowerCase()
    const byName = new Map(list.map((f) => [nameOf(f), f]))
    const used = new Set<string>()
    const out: { f: FieldEditMeta; full: boolean; left: boolean }[] = []
    /**
     * 하수 설비(pairRest) — 값이 긴 칸은 짝 없이 한 줄 전체.
     * 기준: 값 글자 폭(11px 실제 측정)이 반 칸 값 폭(기본 상세 너비 585px 기준 약 130px)을 넘으면
     */
    const ctx = pairRest && typeof document !== 'undefined' ? document.createElement('canvas').getContext('2d') : null
    if (ctx) ctx.font = `11px ${getComputedStyle(document.body).fontFamily}`
    const isLong = (f: FieldEditMeta) => {
      if (!ctx) return false
      const v = getRowValueByField(row.record, String(f.define_field_name ?? '').trim())
      const text = v == null ? '' : String(v).trim()
      return text !== '' && ctx.measureText(text).width > LONG_VALUE_PX
    }
    for (const line of detailLayout) {
      const fs = line
        .map((n) => byName.get(n.toLowerCase()))
        .filter((f): f is FieldEditMeta => f != null && !used.has(nameOf(f)))
      fs.forEach((f) => used.add(nameOf(f)))
      // 짝 중 하나가 없으면 남은 칸을 전체 폭으로 (pairRest 면 짝짓기 대기로 돌림, 한 줄짜리 배치는 그대로)
      if (fs.length === 2 && (isLong(fs[0]) || isLong(fs[1])))
        out.push({ f: fs[0], full: true, left: false }, { f: fs[1], full: true, left: false })
      else if (fs.length === 2)
        out.push({ f: fs[0], full: false, left: true }, { f: fs[1], full: false, left: false })
      else if (fs.length === 1) {
        if (pairRest && line.length === 2) used.delete(nameOf(fs[0]))
        else out.push({ f: fs[0], full: true, left: false })
      }
    }
    const rest = list.filter((f) => !used.has(nameOf(f)))
    if (!pairRest) {
      for (const f of rest) out.push({ f, full: true, left: false })
      return out
    }
    // 순서대로 둘씩 — 긴 칸은 한 줄 전체(앞에 남은 칸도 한 줄 전체로 먼저)
    let pending: FieldEditMeta | null = null
    for (const f of rest) {
      if (isLong(f)) {
        if (pending) out.push({ f: pending, full: true, left: false })
        pending = null
        out.push({ f, full: true, left: false })
      } else if (pending) {
        out.push({ f: pending, full: false, left: true }, { f, full: false, left: false })
        pending = null
      } else pending = f
    }
    if (pending) out.push({ f: pending, full: true, left: false })
    return out
  }, [detailFields, detailLayout, detailHidden, pairRest, row.record])
  /** 실제 표시 행 수(짝 칸은 1행, 배치 밖 칸도 포함) — 머리 50 + 행당 30, 최소 220. 배치가 없으면 380px */
  const swlBasicInfoHeightPx = detailLayout
    ? Math.max(220, 50 + layoutFields.filter((x) => x.full || x.left).length * 30)
    : 380
  /**
   * 4열 배치의 속성명 칸 폭(px) — 이 표에서 가장 긴 속성명이 한 줄에 들어가도록 실제 글자 폭(캔버스 측정)으로 계산.
   * 최소 96, 최대 160(설비관리는 110). 안쪽 여백(16)·경계선·여유 합쳐 +22
   */
  const labelColMaxPx = serviceName === '설비관리' ? EQUIPMENT_LABEL_COL_MAX_PX : 160
  const labelColPx = useMemo(() => {
    if (!detailLayout || typeof document === 'undefined') return 96
    const ctx = document.createElement('canvas').getContext('2d')
    if (!ctx) return 96
    ctx.font = `600 11px ${getComputedStyle(document.body).fontFamily}`
    let max = 0
    for (const { f } of layoutFields) {
      const label = getDefineFieldDisplayLabel(String(f.define_field_name ?? '').trim(), f.define_field_kor_name)
      max = Math.max(max, ctx.measureText(label).width)
    }
    return Math.min(labelColMaxPx, Math.max(96, Math.ceil(max) + 22))
  }, [detailLayout, layoutFields, labelColMaxPx])

  const tabs = useMemo(() => {
    const out: { id: ActiveTab; label: string; icon: ElementType }[] = []
    if (isSwlDrainage) {
      out.push({ id: 'swlCustomer', label: '수용가정보', icon: Users })
      out.push({ id: 'attach', label: '첨부파일', icon: Paperclip })
      out.push({ id: 'historyCard', label: '이력 카드', icon: ClipboardList })
      out.push({ id: 'dataHistory', label: '데이터 이력관리', icon: History })
      return out
    }
    if (swlInnerKind) out.push({ id: 'swlInner', label: '내부시설', icon: Factory })
    for (const t of swlAssetTabs) out.push({ id: t.id, label: t.label, icon: Factory })
    for (const t of relatedTabs) {
      out.push({ id: t.table, label: t.label, icon: FileText })
    }
    if (historyCardEnabled) {
      out.push({ id: 'historyCard', label: '이력 카드', icon: ClipboardList })
    }
    out.push({ id: 'attach', label: '첨부파일', icon: Paperclip })
    out.push({ id: 'dataHistory', label: '데이터 이력관리', icon: History })
    return out
  }, [relatedTabs, historyCardEnabled, swlInnerKind, swlAssetTabs, isSwlDrainage])

  useEffect(() => {
    const first = tabs[0]?.id
    if (!first) return
    setActiveTab(first)
    // 행·연관탭 전환(epoch) 시에만 첫 탭으로 맞춤
    // eslint-disable-next-line react-hooks/exhaustive-deps -- tabSelectEpoch
  }, [tabSelectEpoch])

  useEffect(() => {
    const first = tabs[0]?.id
    if (!first) return
    if (!tabs.some((t) => t.id === activeTab)) {
      setActiveTab(first)
    }
  }, [tabs, activeTab])

  const closeReportModal = useCallback(() => {
    setReportOpen(false)
    setReportHtml('')
    setPrinting(false)
  }, [])

  const handlePrintReport = useCallback(async () => {
    setPrinting(true)
    setReportHtml('')
    setReportOpen(true)
    try {
      const loadColumnTypes = async (
        table: string,
        tableSchema: string
      ): Promise<Record<string, string>> => {
        const t = String(table ?? '')
          .trim()
          .replace(/^.*\./, '')
          .toLowerCase()
        if (!t) return {}
        try {
          const res = await call('', 'POST', {
            service: 'layerRowService',
            action: 'listTableColumnTypes',
            params: { table: t, schema: tableSchema },
          })
          const data = (res?.data ?? res) as
            | { columns?: Array<{ name?: string; dataType?: string }> }
            | undefined
          const next: Record<string, string> = {}
          for (const c of Array.isArray(data?.columns) ? data.columns : []) {
            const name = String(c?.name ?? '')
              .trim()
              .toLowerCase()
            const dataType = String(c?.dataType ?? '')
              .trim()
              .toLowerCase()
            if (name && dataType) next[name] = dataType
          }
          return next
        } catch {
          return {}
        }
      }

      const formatReportFieldValue = (
        raw: unknown,
        defineFieldType: unknown,
        codes: Parameters<typeof formatDefineFieldDisplayValue>[2],
        pgTypes: Record<string, string>,
        fieldKey: string
      ): string => {
        if (
          shouldUseBooleanCheckbox(
            defineFieldType,
            pgTypes[fieldKey.toLowerCase()],
            true
          )
        ) {
          return formatBooleanYeobu(raw, '—')
        }
        return formatDefineFieldDisplayValue(raw, defineFieldType, codes, '—')
      }

      const basicAttrs: FacilityReportAttrRow[] = detailFields.map((f) => {
        const key = String(f.define_field_name ?? '').trim()
        const label = getDefineFieldDisplayLabel(key, f.define_field_kor_name)
        const raw = getRowValueByField(row.record, key)
        const value = formatReportFieldValue(
          raw,
          f.define_field_type,
          codesByField[key.toLowerCase()],
          columnTypes,
          key
        )
        return { label, value }
      })

      /** 연관 시설 레코드 → 보고서 속성 행 (시설 테이블의 상세 칸 정의·코드값 기준) */
      const facilityReportAttrs = async (
        table: string,
        fieldsTableName: string,
        facSchema: string,
        record: Record<string, unknown>
      ): Promise<FacilityReportAttrRow[]> => {
        let facBundle = peekWtlDefineDisplayBundle(fieldsTableName, null)
        if (!facBundle) {
          facBundle = await loadWtlDefineDisplayBundle(fieldsTableName, null)
        }
        const facFieldsRaw = facBundle?.fields ?? []
        const facDetail =
          selectDefineLayerDetailFields(facFieldsRaw).length > 0
            ? selectDefineLayerDetailFields(facFieldsRaw)
            : uniqueDefineLayerFields(facFieldsRaw).filter((ff) => {
                const n = String(ff.define_field_name ?? '')
                  .trim()
                  .toLowerCase()
                return n && n !== 'geom'
              })
        const facCodes = facBundle?.codesByField ?? {}
        const facColTypes = await loadColumnTypes(table, facSchema)
        return facDetail.map((ff) => {
          const fk = String(ff.define_field_name ?? '').trim()
          return {
            label: getDefineFieldDisplayLabel(fk, ff.define_field_kor_name),
            value: formatReportFieldValue(
              getRowValueByField(record, fk),
              ff.define_field_type,
              facCodes[fk.toLowerCase()],
              facColTypes,
              fk
            ),
          }
        })
      }

      let relatedFacility: {
        title: string
        attrs: FacilityReportAttrRow[]
      } | null = null
      if (showFacilityInfoLink && sourceTableKey) {
        for (const f of detailFields) {
          const key = String(f.define_field_name ?? '').trim()
          if (!key) continue
          const kind = shouldShowFacilityInfoSearch({
            sourceTableKey,
            fieldName: key,
            korName: f.define_field_kor_name,
            fields: allFields,
          })
          if (kind !== 'byNameLookup' && kind !== 'byFtrIdn') continue
          let target: Awaited<
            ReturnType<typeof lookupFacilityByShowTitleValue>
          >['target'] = null
          if (kind === 'byFtrIdn') {
            target = buildFacilityInfoByFtrIdnTarget(
              key,
              f.define_field_kor_name,
              ftrIdn,
              schema
            )
          } else {
            const raw = getRowValueByField(row.record, key)
            const value = raw != null ? String(raw).trim() : ''
            if (!value) continue
            const looked = await lookupFacilityByShowTitleValue({
              value,
              schema,
            })
            target = looked.target
          }
          if (!target) break
          try {
            const res = await call('', 'POST', {
              service: 'wtlFacilityService',
              action: 'listFacilityRows',
              params: {
                table: target.table,
                schema: target.schema || schema,
                ftrIdn: target.ftrIdn,
                limit: 1,
                offset: 0,
              },
            })
            const data = (res?.data ?? res) as
              | { rows?: Array<{ record?: Record<string, unknown> }> }
              | undefined
            const found = Array.isArray(data?.rows) ? data.rows[0] : undefined
            const record = found?.record
            if (!record) break
            const fieldsTable =
              String(target.fieldsTable ?? target.table).trim() || target.table
            relatedFacility = {
              title: target.title,
              attrs: await facilityReportAttrs(
                target.table,
                fieldsTable,
                target.schema || schema,
                record
              ),
            }
          } catch {
            relatedFacility = null
          }
          break
        }
      }

      // 하수 설비(swl_eqp_*) — 2장 '시설정보'에 소속시설(하수처리장) 상세
      if (!relatedFacility && swlEquipTypeOfTable(sourceTableKey || row.tableName)) {
        const ownerRaw = String(row.record['소속시설'] ?? row.record['처리장'] ?? '').trim()
        try {
          const owner = ownerRaw ? await resolveSwlOwnerFacility(ownerRaw) : null
          if (owner) {
            relatedFacility = {
              title: `${owner.target.title} · ${ownerRaw || owner.name}`,
              attrs: await facilityReportAttrs(
                owner.target.table,
                owner.target.fieldsTable || owner.target.table,
                owner.target.schema,
                owner.record
              ),
            }
          }
        } catch {
          relatedFacility = null
        }
      }

      const sections: FacilityReportTableSection[] = []

      // 하수처리장 — 기본정보 다음에 처리장 설비목록 (상세 '설비' 탭과 같은 자산 자료)
      if (swlAssetTabs.some((t) => t.id === 'swlA:eq')) {
        sections.push(await buildSwlPlantEquipReportSection(row.record))
      }

      for (const tab of relatedTabs) {
        const defineTable = tab.defineTable || tab.table
        let tabBundle = peekWtlDefineDisplayBundle(defineTable, null)
        if (!tabBundle) {
          tabBundle = await loadWtlDefineDisplayBundle(defineTable, null)
        }
        const listFields = relatedListFieldsFromBundle(tabBundle)
        const columns = listFields.map((f) =>
          getDefineFieldDisplayLabel(
            String(f.define_field_name ?? '').trim(),
            f.define_field_kor_name
          )
        )
        const tabCodes = tabBundle?.codesByField ?? {}
        const tabColumnTypes = await loadColumnTypes(tab.table, schema)

        if (!ftrIdn) {
          sections.push({
            title: tab.label,
            columns,
            rows: [],
            emptyText: '관리번호를 찾을 수 없어 목록을 표시하지 않습니다.',
          })
          continue
        }

        try {
          const res = await call('', 'POST', {
            service: 'wtlNetworkService',
            action: 'listWtlNetworkRelatedChildRows',
            params: {
              table: tab.table,
              defineTable,
              ftrIdn,
              parentBizName,
              limit: 200,
            },
          })
          const data = (res?.data ?? res) as
            | { rows?: RelatedRow[]; total?: number }
            | undefined
          const rowsRaw = Array.isArray(data?.rows) ? data.rows : []
          const rows = rowsRaw.map((r) => {
            const record =
              r.record && typeof r.record === 'object'
                ? (r.record as Record<string, unknown>)
                : {}
            return listFields.map((f) => {
              const key = String(f.define_field_name ?? '').trim()
              const raw = getRowValueByField(record, key)
              return formatReportFieldValue(
                raw,
                f.define_field_type,
                tabCodes[key.toLowerCase()],
                tabColumnTypes,
                key
              )
            })
          })
          sections.push({
            title: tab.label,
            columns: columns.length > 0 ? columns : ['—'],
            rows,
            emptyText: '해당 현황 데이터가 없습니다.',
          })
        } catch {
          sections.push({
            title: tab.label,
            columns: columns.length > 0 ? columns : ['—'],
            rows: [],
            emptyText: '목록을 불러오지 못했습니다.',
          })
        }
      }

      if (historyCardEnabled) {
        const hisGubun = String(row.tableName ?? '').trim()
        const columns = ['No', '내용', '업체', '작성자', '작성일시']
        if (!hisGubun || !ftrIdn) {
          sections.push({
            title: '이력 카드',
            columns,
            rows: [],
            emptyText: '이력 카드를 조회할 수 없습니다.',
          })
        } else {
          try {
            const res = await call('', 'POST', {
              service: 'safedataHistoryService',
              action: 'listByFacility',
              params: { hisGubun, ftrIdn },
            })
            const data = res?.data ?? res
            if (data?.error || data?.success === false) {
              sections.push({
                title: '이력 카드',
                columns,
                rows: [],
                emptyText: String(data?.error ?? '이력을 불러오지 못했습니다.'),
              })
            } else {
              const list = Array.isArray(data?.data) ? data.data : []
              const rows = list.map(
                (raw: Record<string, unknown>, index: number) => {
                  const content = String(
                    raw.content ?? raw.hisContents ?? ''
                  ).trim()
                  const author =
                    String(raw.author ?? raw.createdBy ?? '').trim() || '—'
                  const createdAt = String(raw.createdAt ?? '').trim() || '—'
                  const agency = String(raw.agency ?? '').trim() || '—'
                  return [
                    String(index + 1),
                    content || '—',
                    agency,
                    author,
                    createdAt,
                  ]
                }
              )
              sections.push({
                title: '이력 카드',
                columns,
                rows,
                emptyText: '이력이 없습니다.',
              })
            }
          } catch {
            sections.push({
              title: '이력 카드',
              columns,
              rows: [],
              emptyText: '이력을 불러오지 못했습니다.',
            })
          }
        }
      }

      {
        const histFields = allFields.length > 0 ? allFields : detailFields
        const tableName = String(row.tableName || row.fieldsTable || '')
          .trim()
          .replace(/^.*\./, '')
          .toLowerCase()
        const keyValues = collectHistoryKeyValues(row, histFields)
        const columns = ['일자', '사용자', '작업']
        if (!tableName || keyValues.length === 0) {
          sections.push({
            title: '데이터 이력관리',
            columns,
            rows: [],
            emptyText: '행 키를 찾을 수 없어 이력을 표시하지 않습니다.',
          })
        } else {
          try {
            const res = await call('', 'POST', {
              service: 'dataHistoryService',
              action: 'getDataHistoryList',
              params: {
                tableName,
                keyValue: keyValues,
                page: 1,
                limit: DATA_HISTORY_PAGE_SIZE,
                excludeWorkTypes: ['조회'],
              },
            })
            const data = res?.data ?? res
            if (!data?.success) {
              sections.push({
                title: '데이터 이력관리',
                columns,
                rows: [],
                emptyText: String(data?.error ?? '이력을 불러오지 못했습니다.'),
              })
            } else {
              const list = (data.data as Array<{
                date?: string
                userName?: string
                userId?: string
                workType?: string
              }>) ?? []
              const rows = list.map((r) => {
                const userLabel =
                  [r.userName, r.userId]
                    .filter((s) => String(s ?? '').trim())
                    .join(' / ') || '—'
                return [
                  String(r.date ?? '').trim() || '—',
                  userLabel,
                  String(r.workType ?? '').trim() || '—',
                ]
              })
              sections.push({
                title: '데이터 이력관리',
                columns,
                rows,
                emptyText: '이 데이터의 이력이 없습니다.',
              })
            }
          } catch (e: unknown) {
            sections.push({
              title: '데이터 이력관리',
              columns,
              rows: [],
              emptyText:
                e instanceof Error ? e.message : '이력을 불러오지 못했습니다.',
            })
          }
        }
      }

      const html = buildWtlFacilityDetailReportHtml({
        title: headerTitle,
        layerLabel: headerLayerLabel || headerTitle,
        basicAttrs,
        sections,
        relatedFacility,
      })
      setReportHtml(html)
    } catch {
      setReportOpen(false)
      setReportHtml('')
      window.alert('보고서 인쇄에 실패했습니다.')
    } finally {
      setPrinting(false)
    }
  }, [
    allFields,
    codesByField,
    columnTypes,
    detailFields,
    ftrIdn,
    headerLayerLabel,
    headerTitle,
    historyCardEnabled,
    relatedTabs,
    row,
    schema,
    showFacilityInfoLink,
    sourceTableKey,
    swlAssetTabs,
  ])

  useEffect(() => {
    const doc = reportIframeRef.current?.contentDocument
    if (!doc?.documentElement) return
    doc.documentElement.classList.toggle('dark', theme === 'dark')
  }, [theme, reportHtml, reportOpen])

  const printReportFromModal = () => {
    if (printing || !reportHtml) return
    const win = reportIframeRef.current?.contentWindow
    if (!win) return
    win.focus()
    win.print()
  }

  return (
    <div className="standard-panel-root">
      <div className="standard-panel-header">
        <div className="standard-detail-float-heading pr-2">
          {headerLayerLabel && headerLayerLabel !== headerTitle ? (
            <span className="standard-detail-float-layer" title={headerLayerLabel}>
              {headerLayerLabel}
            </span>
          ) : null}
          <span
            className={
              headerLayerLabel && headerLayerLabel !== headerTitle
                ? 'standard-detail-float-title-below'
                : 'standard-detail-float-title'
            }
            title={headerTitle}
          >
            {headerTitle}
          </span>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            title={printing ? '보고서 준비 중…' : '보고서 인쇄'}
            disabled={printing}
            onClick={() => void handlePrintReport()}
            className="standard-detail-hdr-btn"
          >
            <Printer className="h-3 w-3" aria-hidden />
            {printing ? '준비 중…' : '보고서 인쇄'}
          </button>
          <button
            type="button"
            className="standard-panel-close cursor-pointer"
            onClick={onClose}
            aria-label="닫기"
            title="닫기"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
        {/* 하수: 기본정보 스크롤 영역과 하단 탭을 50:50 (하단 최소 250px) */}
        <section
          className={cn(
            'standard-detail-section flex min-h-0 flex-col overflow-hidden',
            !fitBasicInfo && 'flex-1'
          )}
          // 하수 — 기본정보 높이는 시설별 행 수에 맞춤(넘치면 안에서 스크롤), 남는 높이는 하단 탭. 화면이 낮으면 줄어듦
          // 하수 설비는 580px 고정(넘치면 안에서 스크롤), 그 외는 내용 높이
          style={
            fitBasicInfo
              ? { flex: `0 1 ${pairRest ? SWL_EQP_BASIC_INFO_PX : (basicMeasuredPx ?? swlBasicInfoHeightPx)}px` }
              : undefined
          }
          ref={basicSectionRef}
        >
          <div ref={basicHeaderRef} className="standard-detail-section-header">
            <span className="standard-detail-section-title min-w-0 flex-1">기본정보</span>
            {canWrite ? (
              <div className="standard-detail-section-header-actions">
                {!editing ? (
                  <>
                    <button
                      type="button"
                      className="standard-detail-hdr-btn"
                      title="수정"
                      disabled={!editTarget || deleting}
                      onClick={beginEdit}
                    >
                      <Pencil className="h-3 w-3" aria-hidden />
                      수정
                    </button>
                    <button
                      type="button"
                      className="standard-detail-hdr-btn-delete"
                      title="삭제"
                      disabled={!editTarget || deleting}
                      onClick={() => void handleDelete()}
                    >
                      <Trash2 className="h-3 w-3" aria-hidden />
                      {deleting ? '삭제 중…' : '삭제'}
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      className="standard-detail-hdr-btn"
                      title="취소"
                      disabled={saving}
                      onClick={cancelEdit}
                    >
                      취소
                    </button>
                    <button
                      type="button"
                      className="standard-detail-hdr-btn-save"
                      title={saving ? '저장 중…' : '저장'}
                      disabled={saving}
                      onClick={() => void handleSave()}
                    >
                      {saving ? '저장 중…' : '저장'}
                    </button>
                  </>
                )}
              </div>
            ) : null}
          </div>
          <div ref={basicBodyRef} className="standard-detail-section-body min-h-0 flex-1 overflow-auto">
            {fieldsLoading ? (
              <p className="standard-detail-loading justify-center px-3">
                <Loader2 className="h-4 w-4 shrink-0 animate-spin" aria-hidden />
                불러오는 중…
              </p>
            ) : detailFields.length === 0 ? (
              <p className="standard-detail-attr-empty">표시할 상세 필드가 없습니다.</p>
            ) : (
              <div
                className={cn(
                  'standard-detail-attr-table',
                  !detailLayout && isSwlTable && serviceName !== '설비관리' && 'grid-cols-[160px_minmax(0,1fr)]!',
                  // 설비관리 — 속성명 칸 최대 110px (EQUIPMENT_LABEL_COL_MAX_PX)
                  !detailLayout && serviceName === '설비관리' && 'grid-cols-[110px_minmax(0,1fr)]!'
                )}
                // 4열 배치는 인라인으로 — 유틸리티 클래스가 기본 2열(7.5rem|1fr)에 밀려 col-span-3 이 3번째 열을 새로 만들던 문제
                style={
                  detailLayout
                    ? { gridTemplateColumns: `${labelColPx}px minmax(0,1fr) ${labelColPx}px minmax(0,1fr)` }
                    : undefined
                }
              >
                {layoutFields.map(({ f, full, left }, i) => {
                  const key = String(f.define_field_name ?? '').trim()
                  const label = getDefineFieldDisplayLabel(key, f.define_field_kor_name)
                  const raw = getRowValueByField(row.record, key)
                  const usedYears = key === '실제사용연수' ? Number(String(raw ?? '').trim()) : NaN
                  const formatted =
                    // 실제사용연수(기준일까지 경과 연수) — 소수점 아래 2자리로 맞춤(0 채움, 표시만, 저장값은 그대로)
                    String(raw ?? '').trim() !== '' && Number.isFinite(usedYears)
                      ? usedYears.toFixed(2)
                      : formatDefineFieldDisplayValue(
                          raw,
                          f.define_field_type,
                          codesByField[key.toLowerCase()],
                          '—'
                        )
                  // null·빈 문자열도 칸이 비어 보이지 않게 '—'
                  const value = String(formatted ?? '').trim() === '' ? '—' : formatted
                  const editable = editing && isFieldEditable(f)
                  /**
                   * 수치 칸 오른쪽 정렬 — 정의 타입이 수치이거나,
                   * 하수 설비(칸이 모두 TEXT)는 값이 숫자면(쉼표 허용). 번호·코드·연락처는 제외
                   */
                  const quantity =
                    isQuantityField(f) ||
                    (pairRest &&
                      !/번호|code|no$|연락처|전화/i.test(key) &&
                      /^-?[\d,]+(\.\d+)?$/.test(String(raw ?? '').trim()))
                  const useBoolCheck = shouldUseBooleanCheckbox(
                    f.define_field_type,
                    columnTypes[key.toLowerCase()],
                    columnTypesReady
                  )
                  const codes = codesByField[key.toLowerCase()] ?? []
                  const facilitySearch = showFacilityInfoLink
                    ? shouldShowFacilityInfoSearch({
                        sourceTableKey,
                        fieldName: key,
                        korName: f.define_field_kor_name,
                        fields: allFields,
                      })
                    : null
                  const ownerLink = swlOwner && key === '소속시설' ? swlOwner : null
                  /**
                   * 일자 필드는 날짜 선택 — 원래 값이 비었거나 8자리 날짜일 때만.
                   * 연도만 있는 값 등은 날짜 입력에 안 보여 저장 시 지워질 수 있어 텍스트 입력 그대로.
                   */
                  const rawText = raw == null ? '' : String(raw).trim()
                  const useDatePicker =
                    editable &&
                    !useBoolCheck &&
                    !isDefineFieldCodeType(f.define_field_type) &&
                    isYmdFieldName(key) &&
                    (rawText === '' || ymdToIso(rawText) != null)
                  const boolChecked = editable
                    ? parseDefineBooleanValue(draft[key])
                    : parseDefineBooleanValue(raw)
                  return (
                    <div key={key || `d-${i}`} className="contents">
                      <div
                        className="standard-detail-attr-label standard-detail-attr-cell-border"
                        // 4열 배치 — 속성명은 한 줄(줄바꿈 없음). 칸 폭(labelColPx)을 가장 긴 속성명에 맞췄고, 넘치면 …
                        style={
                          detailLayout
                            ? { whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }
                            : undefined
                        }
                        title={detailLayout ? label : undefined}
                      >
                        {label}
                      </div>
                      <div
                        className={cn(
                          'standard-detail-attr-value standard-detail-attr-cell-border text-foreground',
                          detailLayout && full && 'col-span-3',
                          // 왼쪽 짝 값 칸 — 오른쪽 속성명과 경계선 (값이 비어도 칸이 보이게)
                          detailLayout && left && 'border-r border-border',
                          quantity && 'text-right tabular-nums',

                          (facilitySearch || ownerLink) && 'flex items-center gap-1',
                          !editable &&
                            titleFieldName != null &&
                            key.toLowerCase() === titleFieldName.toLowerCase() &&
                            'standard-detail-attr-value-title'
                        )}
                        // 수정 중 — 입력칸 높이만큼 안쪽 여백을 줄여 보기 화면과 행 높이 유지, 입력칸은 칸 세로 가운데 (클래스보다 확실하게 인라인)
                        style={
                          editable
                            ? { paddingTop: 3, paddingBottom: 3, paddingLeft: 3, paddingRight: 3, display: 'flex', alignItems: 'center' }
                            : noWrapValues
                              ? // 설비관리(상수·하수) — 줄바꿈 없이 넘치면 … (전체 값은 마우스 올리면 title)
                                { whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }
                              : undefined
                        }
                        title={
                          editable
                            ? label
                            : useBoolCheck
                              ? formatBooleanYeobu(raw, '—')
                              : value
                        }
                      >
                        {editable ? (
                          <div className="flex min-w-0 flex-1 items-center">
                          {useBoolCheck ? (
                            <input
                              type="checkbox"
                              className="h-3.5 w-3.5"
                              title={label}
                              aria-label={label}
                              disabled={saving}
                              checked={boolChecked}
                              onChange={(e) =>
                                setDraft((prev) => ({
                                  ...prev,
                                  [key]: booleanDraftValue(e.target.checked),
                                }))
                              }
                            />
                          ) : isDefineFieldCodeType(f.define_field_type) && codes.length > 0 ? (
                            <SearchableCodeSelect
                              className={editInputClass}
                              title={label}
                              disabled={saving}
                              value={draft[key] ?? ''}
                              onChange={(v) => setDraft((prev) => ({ ...prev, [key]: v }))}
                              options={codes.flatMap((c) => {
                                const code = String(c.define_code_name ?? '').trim()
                                if (!code) return []
                                const kor = String(c.define_code_kor_name ?? '').trim()
                                return [{ value: code, label: kor ? `${kor} (${code})` : code }]
                              })}
                            />
                          ) : useDatePicker ? (
                            <input
                              type="date"
                              className={cn(editInputClass, 'input-date-compact')}
                              // .input-date-compact 의 line-height:normal 이 높이(1lh 기준)를 바꿔서 다른 입력칸과 같은 줄 높이로 되돌림
                              style={{ lineHeight: 'inherit' }}
                              title={label}
                              aria-label={label}
                              disabled={saving}
                              min="1900-01-01"
                              max="2099-12-31"
                              value={ymdToIso(draft[key] ?? '') ?? ''}
                              // 저장은 기존 형식(YYYYMMDD) 그대로
                              onChange={(e) =>
                                setDraft((prev) => ({ ...prev, [key]: e.target.value.replace(/-/g, '') }))
                              }
                            />
                          ) : (
                            <input
                              className={cn(editInputClass, quantity && "text-right tabular-nums")}
                              title={label}
                              disabled={saving}
                              value={draft[key] ?? ''}
                              onChange={(e) =>
                                setDraft((prev) => ({ ...prev, [key]: e.target.value }))
                              }
                            />
                          )}
                          </div>
                        ) : useBoolCheck ? (
                          <input
                            type="checkbox"
                            className="pointer-events-none h-3.5 w-3.5 accent-primary"
                            title={formatBooleanYeobu(raw, '—')}
                            aria-label={label}
                            aria-readonly="true"
                            checked={boolChecked}
                            readOnly
                            tabIndex={-1}
                            onChange={() => {}}
                          />
                        ) : (
                          <span
                            className={cn('min-w-0 flex-1 break-all', quantity && 'text-right')}
                            style={
                              noWrapValues
                                ? { display: 'block', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', wordBreak: 'normal' }
                                : undefined
                            }
                          >
                            {value}
                          </span>
                        )}
                        {ownerLink ? (
                          <button
                            type="button"
                            title="소속시설 정보 보기"
                            aria-label="소속시설 정보 보기"
                            className="ml-auto inline-flex h-5 w-5 shrink-0 cursor-pointer items-center justify-center rounded text-primary hover:bg-primary/10"
                            onClick={() => {
                              setFacilityLookupError(null)
                              setFacilityInfo(ownerLink.target)
                            }}
                          >
                            <Search className="h-3.5 w-3.5" aria-hidden />
                          </button>
                        ) : null}
                        {facilitySearch ? (
                          <button
                            type="button"
                            title="시설 정보 보기"
                            aria-label="시설 정보 보기"
                            disabled={facilityLookupBusy}
                            className="ml-auto inline-flex h-5 w-5 shrink-0 cursor-pointer items-center justify-center rounded text-primary hover:bg-primary/10 disabled:opacity-50"
                            onClick={() =>
                              void openFacilityInfoSearch(
                                facilitySearch,
                                key,
                                f.define_field_kor_name,
                                raw
                              )
                            }
                          >
                            {facilityLookupBusy ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
                            ) : (
                              <Search className="h-3.5 w-3.5" aria-hidden />
                            )}
                          </button>
                        ) : null}
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
            {facilityLookupError ? (
              <p className="mt-2 text-[11px] text-destructive" role="alert">
                {facilityLookupError}
              </p>
            ) : null}
            {editError ? (
              <p className="mt-2 text-[11px] text-destructive" role="alert">
                {editError}
              </p>
            ) : null}
          </div>
        </section>

        <div
          className={cn(
            'flex min-h-0 flex-col border-t border-border',
            fitBasicInfo ? 'flex-[3] basis-0' : 'shrink-0'
          )}
          // 하단 탭은 탭 줄 + 내용 최소 250px 를 지킴(min-height:auto) — 모자라면 기본정보가 줄어듦. min-h-0 이면 아래가 잘림
          style={fitBasicInfo ? { minHeight: 'auto' } : undefined}
        >
          <div className="flex shrink-0 flex-wrap border-b border-border">
            {tabs.map(({ id, label, icon: TabIcon }, tabIdx) => (
              <button
                key={id}
                type="button"
                title={label}
                // 탭 7개 이상: 두 줄 — 윗줄 ceil(n/2)개, 아랫줄 나머지 (9개 → 5·4). 6개 이하: 한 줄 3개씩
                style={(() => {
                  const n = tabs.length
                  const first = n > 6 ? Math.ceil(n / 2) : 3
                  const per = n > 6 ? (tabIdx < first ? first : n - first) : 3
                  const pct = `${100 / per}%`
                  return { width: pct, flexBasis: pct }
                })()}
                onClick={() => {
                  setActiveTab(id)
                  setRelatedDetail(null)
                }}
                className={cn(
                  'inline-flex h-9 min-w-0 shrink-0 cursor-pointer items-center justify-center gap-1 px-2 text-[11px] font-medium transition-colors',
                  activeTab === id
                    ? 'border-b-2 border-primary bg-primary/5 text-primary'
                    : 'border-b-2 border-transparent text-muted-foreground hover:bg-muted/50 hover:text-foreground'
                )}
              >
                <TabIcon className="h-3 w-3 shrink-0" aria-hidden />
                <span className="truncate">{label}</span>
              </button>
            ))}
          </div>

          <div
            className={cn(
              'overflow-hidden',
              fitBasicInfo ? 'min-h-[250px] flex-1' : 'h-[250px] shrink-0'
            )}
          >
            {activeTab === 'swlCustomer' && isSwlDrainage ? (
              <SwlDrainageCustomerTab record={(row.record ?? {}) as Record<string, unknown>} />
            ) : activeTab === 'swlInner' && swlInnerKind ? (
              <SwlPlantInnerTab
                kind={swlInnerKind}
                facilityKey={String(ftrIdn || row.id || row.ogcFid || '')}
                builtYear={String(
                  getRowValueByField(row.record ?? {}, 'ist_ymd') ??
                    getRowValueByField(row.record ?? {}, '설치일자') ??
                    ''
                )}
              />
            ) : isSwlAssetTab(activeTab) ? (
              <SwlAssetTabBody
                tab={activeTab}
                tableName={String(row.tableName ?? '')}
                record={(row.record ?? {}) as Record<string, unknown>}
              />
            ) : activeTab === 'attach' ? (
              <div className="flex h-full min-h-0 flex-col overflow-hidden px-3 py-2">
                <div className="flex h-full min-h-0 flex-col overflow-hidden rounded-xl border border-border bg-card">
                  <WtlNetworkMapAttachmentSection
                    item={networkItem}
                    fields={allFields.length > 0 ? allFields : detailFields}
                  />
                </div>
              </div>
            ) : activeTab === 'historyCard' ? (
              <DataHistoryCardSection
                hisGubun={String(row.tableName ?? '').trim()}
                ftrIdn={ftrIdn}
                showAgency
                variant="panel"
              />
            ) : activeTab === 'dataHistory' ? (
              <WtlFacilityDataHistoryTab
                row={row}
                fields={allFields.length > 0 ? allFields : detailFields}
                onReverted={onHistoryReverted}
                largeFont={isSwlTable}
              />
            ) : (
              <div
                className={cn(
                  'flex h-full min-h-0 flex-col overflow-hidden',
                  // 정수장 관련 설비 탭(펌프현황·수질 계측기·염소투입설비) — 표 글자 12px (공통 표 클래스가 11px)
                  isPuriTable &&
                    '[&_th]:text-[12px] [&_td]:text-[12px] [&_td_span]:text-[12px] [&_.standard-list-footer]:text-[12px]'
                )}
              >
                <div className="standard-list-scroll">
                  <table className="standard-detail-tab-table">
                    <thead className="standard-detail-table-thead">
                      <tr>
                        {relatedListFields.length > 0 ? (
                          relatedListFields.map((f, i) => {
                            const key = String(f.define_field_name ?? '').trim()
                            return (
                              <th
                                key={key || `h-${i}`}
                                className="standard-detail-table-th standard-table-th-left"
                                style={relatedFont}
                                title={getDefineFieldDisplayLabel(key, f.define_field_kor_name)}
                              >
                                {getDefineFieldDisplayLabel(key, f.define_field_kor_name)}
                              </th>
                            )
                          })
                        ) : (
                          <th className="standard-detail-table-th standard-table-th-left">—</th>
                        )}
                      </tr>
                    </thead>
                    <tbody>
                      {relatedLoading ? (
                        <WtlFacilityTableLoadingRow
                          colSpan={Math.max(1, relatedListFields.length)}
                        />
                      ) : relatedError ? (
                        <tr>
                          <td
                            colSpan={Math.max(1, relatedListFields.length)}
                            className="standard-table-empty text-destructive"
                          >
                            {relatedError}
                          </td>
                        </tr>
                      ) : !ftrIdn ? (
                        <tr>
                          <td
                            colSpan={Math.max(1, relatedListFields.length)}
                            className="standard-table-empty"
                          >
                            관리번호를 찾을 수 없어 목록을 표시하지 않습니다.
                          </td>
                        </tr>
                      ) : relatedRows.length === 0 ? (
                        <tr>
                          <td
                            colSpan={Math.max(1, relatedListFields.length)}
                            className="standard-table-empty"
                          >
                            해당 현황 데이터가 없습니다.
                          </td>
                        </tr>
                      ) : relatedListFields.length === 0 ? (
                        <tr>
                          <td colSpan={1} className="standard-table-empty">
                            표시할 필드가 없습니다.
                          </td>
                        </tr>
                      ) : (
                        relatedRows.map((r, ri) => {
                          const selected =
                            relatedDetail != null &&
                            ((r.ogcFid != null && relatedDetail.ogcFid === r.ogcFid) ||
                              (r.ogcFid == null && relatedDetail === r))
                          return (
                            <tr
                              key={r.ogcFid ?? `r-${ri}`}
                              className={cn(
                                'standard-list-row cursor-pointer',
                                // 왼쪽 강조선은 첫 칸 안쪽 그림자로 (행이 밀리지 않게)
                                selected && 'standard-list-row-selected'
                              )}
                              style={selected ? SELECTED_ROW_NO_BORDER : undefined}
                              title="상세보기"
                              onClick={(e) => {
                                const host = e.currentTarget.closest('[data-map-side-list-panel]')
                                const rect = host?.getBoundingClientRect()
                                setRelatedAnchor(
                                  overPanelCenter(
                                    rect && rect.width > 0 && rect.height > 0
                                      ? rect
                                      : { left: 0, width: window.innerWidth }
                                  )
                                )
                                setRelatedDetail(r)
                              }}
                            >
                              {relatedListFields.map((f, fi) => {
                                const key = String(f.define_field_name ?? '').trim()
                                const raw = getRowValueByField(r.record, key)
                                const value = formatDefineFieldDisplayValue(
                                  raw,
                                  f.define_field_type,
                                  relatedCodes[key.toLowerCase()],
                                  '—'
                                )
                                return (
                                  <td
                                    key={`${r.ogcFid ?? ri}-${key || fi}`}
                                    className="standard-detail-tab-td"
                                    style={
                                      selected && fi === 0 ? { ...SELECTED_ROW_ACCENT, ...relatedFont } : relatedFont
                                    }
                                    title={value}
                                  >
                                    {selected && fi === 0 ? <SelectedRowAccent /> : null}
                                    {value}
                                  </td>
                                )
                              })}
                            </tr>
                          )
                        })
                      )}
                    </tbody>
                  </table>
                </div>
                <div className="standard-list-footer">
                  {relatedLoading ? '조회 중…' : `총 ${relatedTotal}건`}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {relatedDetail && activeRelated ? (
        <WtlFacilityRelatedDetailFloating
          title={activeRelated.label || '현황'}
          row={relatedDetail}
          bundle={relatedBundle}
          table={activeRelated.table}
          schema={schema}
          serviceName={serviceName}
          onClose={() => setRelatedDetail(null)}
          collapsed={detailCollapsed}
          onToggleCollapsed={() => setDetailCollapsed((v) => !v)}
          wide
          anchorPosition={relatedAnchor}
          zLayer="detailRelated"
        />
      ) : null}
      {facilityInfo ? (
        <WtlMappedFacilityFloating
          target={facilityInfo}
          serviceName={serviceName}
          anchorPosition={facilityInfoAnchor}
          onClose={() => setFacilityInfo(null)}
          collapsed={detailCollapsed}
          onToggleCollapsed={() => setDetailCollapsed((v) => !v)}
        />
      ) : null}

      {reportOpen ? (
        <MapFloatingPanel
          viewport
          zLayer="detailFloating"
          width="min(56rem, calc(100vw - 1.5rem))"
          maxHeight="min(90vh, 900px)"
          className="bg-background backdrop-blur-none"
          defaultPosition={{
            top: COMPLAINT_DETAIL_PANEL_DEFAULT_TOP,
            left: reportFloatingLeftPx,
          }}
          header={
            <>
              <div className="standard-detail-float-heading pr-2">
                <span
                  className="standard-detail-float-title"
                  title={`${headerTitle} 상세보고서`}
                >
                  {headerTitle} 상세보고서
                </span>
              </div>
              <button
                type="button"
                title="닫기"
                aria-label="닫기"
                onClick={closeReportModal}
                className="standard-panel-close cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </>
          }
        >
          <div className="flex min-h-0 flex-1 flex-col overflow-hidden bg-background">
            <div className="min-h-0 flex-1 bg-background">
              {reportHtml ? (
                <iframe
                  ref={reportIframeRef}
                  title={`${headerTitle} 상세보고서 미리보기`}
                  className="h-[min(70vh,720px)] w-full border-0 bg-background"
                  onLoad={(e) => {
                    const doc = e.currentTarget.contentDocument
                    if (!doc?.documentElement) return
                    doc.documentElement.classList.toggle(
                      'dark',
                      document.documentElement.classList.contains('dark')
                    )
                  }}
                  srcDoc={reportHtml}
                />
              ) : (
                <div
                  className="flex h-[min(70vh,720px)] flex-col items-center justify-center gap-3 px-6"
                  aria-live="polite"
                >
                  <p className="text-sm font-medium text-foreground">
                    보고서 준비 중…
                  </p>
                  {printing ? (
                    <p className="text-xs text-muted-foreground">
                      탭 현황·이력을 불러오는 중입니다.
                    </p>
                  ) : null}
                </div>
              )}
            </div>
            <div className="standard-detail-edit-footer gap-1">
              <button
                type="button"
                title={
                  printing || !reportHtml
                    ? '준비가 끝난 뒤 인쇄할 수 있습니다'
                    : '인쇄 / PDF 저장'
                }
                disabled={printing || !reportHtml}
                className={cn(btnPrimary, 'cursor-pointer disabled:opacity-50')}
                onClick={printReportFromModal}
              >
                <Printer className="h-3 w-3" aria-hidden />
                {printing ? '준비 중…' : '인쇄 / PDF 저장'}
              </button>
              <button
                type="button"
                title="닫기"
                className={cn(btnGhost, 'cursor-pointer')}
                onClick={closeReportModal}
              >
                닫기
              </button>
            </div>
          </div>
        </MapFloatingPanel>
      ) : null}
    </div>
  )
}
