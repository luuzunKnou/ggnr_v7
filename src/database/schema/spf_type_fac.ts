import {
  customType,
  doublePrecision,
  index,
  pgSchema,
  serial,
  text,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

/**
 * 소규모 공공시설 — 유형별 시설 (도형 타입 분리, 컬럼 구성은 6개 테이블 동일).
 * 시설명(sisul_name)이 기본키 — 시설당 현재 1건. 바뀐 내용은 data_log / data_detail_log 에 남긴다.
 * 시설명은 수정하지 않는다(중기계획·로그가 시설명으로 연결). 6개 테이블 간 시설명 중복은 업로드 단계에서 막는다.
 * 안전점검(surv_*·등급·점수)·후보지평가(eval_*) 항목을 같은 행에 둔다.
 * candidate(구분): 일반·관리·위험·제외 — 삭제 대신 '제외'.
 * ogc_fid: SHP 업로드가 만드는 행번호. 기본키는 아니지만 화면·로그 키로 아직 쓰이므로 유지한다.
 * 컬럼 타입은 레이어 설정(defineLayer) 기준 — 숫자는 연장·폭·높이, 나머지는 문자열.
 */
const layer = pgSchema('layer');

const geomLine = customType<{ data: string | null; driverData: string | null }>({
  dataType() {
    return 'geometry(LineString,5187)';
  },
});

const geomPoint = customType<{ data: string | null; driverData: string | null }>({
  dataType() {
    return 'geometry(Point,5187)';
  },
});

const attrs = {
  /** 행번호 (SHP 업로드 생성, 기본키 아님) */
  ogcFid: serial('ogc_fid').notNull(),
  /** 관리번호 */
  consCode: text('cons_code'),
  /** 도형코드 */
  shpCode: text('shp_code'),
  /** 시설유형 */
  type: text('type'),
  /** 읍면명 */
  emd: text('emd'),
  /** 리명 */
  ri: text('ri'),
  address: text('address'),
  /** 시점좌표 */
  startXy: text('start_xy'),
  /** 종점좌표 */
  endXy: text('end_xy'),
  /** 등급(위험도) */
  riskRank: text('risk_rank'),
  /** 합계점수 */
  riskScore: text('risk_score'),
  /** 수혜지역 */
  benArea: text('ben_area'),
  /** 위험시설지정일 */
  riskDate: text('risk_date'),
  /** 연장(m) */
  len: doublePrecision('len'),
  /** 폭(m) */
  width: doublePrecision('width'),
  /** 높이(m) */
  hight: doublePrecision('hight'),
  /** 안전점검일 */
  survDate: text('surv_date'),
  /** 안전점검자 */
  survName: text('surv_name'),
  /** 구분 (일반·관리·위험·제외) */
  candidate: text('candidate'),
  /** 기타의견 */
  survNote: text('surv_note'),
  /** 후보지평가일 */
  evalDate: text('eval_date'),
  /** 후보지평가자 */
  evalName: text('eval_name'),
  /** 후보지선정결과 */
  evalRslt: text('eval_rslt'),
  /** 비고 */
  evalNote: text('eval_note'),
} as const;

export const spfCreek = layer.table(
  'spf_creek',
  {
    sisulName: text('sisul_name').primaryKey(),
    ...attrs,
    geom: geomLine('geom'),
  },
  (t) => [
    index('spf_creek_cons_idx').on(t.consCode),
    uniqueIndex('spf_creek_ogc_fid_key').on(t.ogcFid),
  ]
);

export const spfBridge = layer.table(
  'spf_bridge',
  {
    sisulName: text('sisul_name').primaryKey(),
    ...attrs,
    geom: geomPoint('geom'),
  },
  (t) => [
    index('spf_bridge_cons_idx').on(t.consCode),
    uniqueIndex('spf_bridge_ogc_fid_key').on(t.ogcFid),
  ]
);

export const spfIntake = layer.table(
  'spf_intake',
  {
    sisulName: text('sisul_name').primaryKey(),
    ...attrs,
    geom: geomPoint('geom'),
  },
  (t) => [
    index('spf_intake_cons_idx').on(t.consCode),
    uniqueIndex('spf_intake_ogc_fid_key').on(t.ogcFid),
  ]
);

export const spfVillage = layer.table(
  'spf_village',
  {
    sisulName: text('sisul_name').primaryKey(),
    ...attrs,
    geom: geomLine('geom'),
  },
  (t) => [
    index('spf_village_cons_idx').on(t.consCode),
    uniqueIndex('spf_village_ogc_fid_key').on(t.ogcFid),
  ]
);

export const spfFarm = layer.table(
  'spf_farm',
  {
    sisulName: text('sisul_name').primaryKey(),
    ...attrs,
    geom: geomLine('geom'),
  },
  (t) => [
    index('spf_farm_cons_idx').on(t.consCode),
    uniqueIndex('spf_farm_ogc_fid_key').on(t.ogcFid),
  ]
);

export const spfDrop = layer.table(
  'spf_drop',
  {
    sisulName: text('sisul_name').primaryKey(),
    ...attrs,
    geom: geomPoint('geom'),
  },
  (t) => [
    index('spf_drop_cons_idx').on(t.consCode),
    uniqueIndex('spf_drop_ogc_fid_key').on(t.ogcFid),
  ]
);
