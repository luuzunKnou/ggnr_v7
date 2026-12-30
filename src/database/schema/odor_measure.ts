/**
 * 측정값 수신 이력 (odor_linkage 스키마). 설계안 2.3
 * (sensor_key, measured_at) UNIQUE. 파티션은 확인 사항 2번 결정 후 적용.
 */
import {
  bigserial,
  boolean,
  integer,
  jsonb,
  numeric,
  pgSchema,
  smallint,
  timestamp,
  unique,
  varchar,
} from 'drizzle-orm/pg-core';
import { odorSensor } from './odor_sensor';
import { odorFaultCode } from './odor_fault_code';

const odorLinkage = pgSchema('odor_linkage');

export const odorMeasure = odorLinkage.table(
  'odor_measure',
  {
    measureKey: bigserial('measure_key', { mode: 'number' }).primaryKey().notNull(),
    sensorKey: integer('sensor_key')
      .notNull()
      .references(() => odorSensor.sensorKey),
    measuredAt: timestamp('measured_at', { withTimezone: true, mode: 'string' }).notNull(),
    h2sPpm: numeric('h2s_ppm').notNull(),
    grade: smallint('grade'),
    runStatus: varchar('run_status').notNull(),
    faultYn: boolean('fault_yn').notNull(),
    commStatus: varchar('comm_status'),
    collectCycleMin: smallint('collect_cycle_min'),
    batV: numeric('bat_v'),
    valveOn: boolean('valve_on'),
    tempC: numeric('temp_c'),
    command0: varchar('command_0'),
    faultCode: varchar('fault_code').references(() => odorFaultCode.faultCode),
    rawPayload: jsonb('raw_payload').$type<Record<string, unknown>>(),
    recvAt: timestamp('recv_at', { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
  },
  (t) => [unique('odor_measure_sensor_time_uk').on(t.sensorKey, t.measuredAt)]
);

export type OdorMeasure = typeof odorMeasure.$inferSelect;
export type NewOdorMeasure = typeof odorMeasure.$inferInsert;

export const odorMeasureTableComment = '측정값 수신 이력';
export const odorMeasureColumnComments: Record<string, string> = {
  measure_key: '수신 키',
  sensor_key: '지점 키',
  measured_at: '측정 시각',
  h2s_ppm: '황화수소 농도(ppm)',
  grade: '악취 등급 (1~5, odor_grade_rule 기준)',
  run_status: '운전 상태 (run/stop)',
  fault_yn: '고장 여부',
  comm_status: '통신 상태 (정상/지연/두절)',
  collect_cycle_min: '수집 주기(분)',
  bat_v: '입력 전압(V)',
  valve_on: '분사 작동 여부',
  temp_c: '온도(℃)',
  command_0: '명령 값 (의미 확인 필요)',
  fault_code: '고장 코드',
  raw_payload: '수신 원문',
  recv_at: '서버 수신 시각',
};
