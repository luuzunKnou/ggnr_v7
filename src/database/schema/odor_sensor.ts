/**
 * 악취 측정지점 (odor_linkage 스키마)
 * odor_ph 기동 시 ensureLayerAppTables 가 없으면 생성하고, 구형 테이블은 컬럼을 보강한다.
 * 설계안: odorAdminV2_테이블설계안 2.1
 */
import { boolean, customType, date, pgSchema, serial, varchar } from 'drizzle-orm/pg-core';

const odorLinkage = pgSchema('odor_linkage');

export const geomPoint5181 = customType<{ data: string | null; driverData: string | null }>({
  dataType() {
    return 'geometry(Point,5181)';
  },
});

export const odorSensor = odorLinkage.table('odor_sensor', {
  sensorKey: serial('sensor_key').primaryKey().notNull(),
  agencyNm: varchar('agency_nm').notNull(),
  sensorNm: varchar('sensor_nm').notNull(),
  sensorKorNm: varchar('sensor_kor_nm').notNull(),
  facilityId: varchar('facility_id').notNull().unique('odor_sensor_facility_id_uk'),
  emdNm: varchar('emd_nm'),
  model: varchar('model'),
  zoneId: varchar('zone_id'),
  machineNo: varchar('machine_no'),
  installDt: date('install_dt', { mode: 'string' }),
  useYn: boolean('use_yn').notNull().default(true),
  geom: geomPoint5181('geom').notNull(),
});

export type OdorSensor = typeof odorSensor.$inferSelect;
export type NewOdorSensor = typeof odorSensor.$inferInsert;

export const odorSensorTableComment = '악취 측정지점';
export const odorSensorColumnComments: Record<string, string> = {
  sensor_key: '지점 키',
  agency_nm: '공법사명',
  sensor_nm: '센서명',
  sensor_kor_nm: '지점 한글명',
  facility_id: '설비 ID (공법사 부여, 수신 데이터 매칭 기준)',
  emd_nm: '행정동',
  model: '측정기 모델',
  zone_id: '설치 구역 번호',
  machine_no: '저감장치 번호',
  install_dt: '설치일',
  use_yn: '사용 여부',
  geom: '위치 (EPSG:5181)',
};
