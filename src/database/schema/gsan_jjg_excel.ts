/**
 * gsan_jjg_excel — 자전거도로 정비내역 (layer 스키마)
 * 일련번호+노선코드로 layer.gsan_jjg_lm 구간과 연결한다.
 * 기동 시 ensureLayerAppTables 가 없으면 생성한다.
 */
import { integer, pgSchema, serial, text, uniqueIndex } from 'drizzle-orm/pg-core';

const layer = pgSchema('layer');

export const gsanJjgExcel = layer.table(
  'gsan_jjg_excel',
  {
    id: serial('id').primaryKey().notNull(),
    /** 레이어 구간 키. 일련번호가 바뀌어도 정비 값을 따라간다 */
    ogcFid: integer('ogc_fid'),
    seqNo: text('seq_no').notNull(),
    code: text('code').notNull(),
    routeNm: text('route_nm'),
    category: text('category'),
    bikeKind: text('bike_kind'),
    roadKind: text('road_kind'),
    installSide: text('install_side'),
    lengthKm: text('length_km'),
    boundaryPos: text('boundary_pos'),
    priority: text('priority'),
    goal: text('goal'),
    safetyCheck: text('safety_check'),
    history: text('history'),
  },
  (t) => [uniqueIndex('gsan_jjg_excel_seq_code_uidx').on(t.seqNo, t.code)]
);

export const gsanJjgExcelTableComment = '자전거도로 정비내역';

export const gsanJjgExcelColumnComments: Record<string, string> = {
  id: '키',
  ogc_fid: '자전거도로 구간 번호',
  seq_no: '일련번호',
  code: '노선코드',
  route_nm: '노선명',
  category: '구분',
  bike_kind: '자전거도로 유형',
  road_kind: '도로 유형',
  install_side: '도로 양측 설치 유무',
  length_km: '연장(km)',
  boundary_pos: '분리형 경계 도로 위치',
  priority: '정비 우선순위',
  goal: '정비 목표',
  safety_check: '안전점검',
  history: '정비내역',
};
