/**
 * 지점별 현재값 (odor_linkage 스키마). 설계안 2.2
 * 수신할 때마다 갱신한다. 마지막 수신 후 10분 지연, 30분 두절.
 */
import { boolean, integer, numeric, pgSchema, smallint, timestamp, varchar } from 'drizzle-orm/pg-core';
import { odorSensor } from './odor_sensor';

const odorLinkage = pgSchema('odor_linkage');

export const odorSensorLatest = odorLinkage.table('odor_sensor_latest', {
  sensorKey: integer('sensor_key')
    .primaryKey()
    .notNull()
    .references(() => odorSensor.sensorKey, { onDelete: 'cascade' }),
  h2sPpm: numeric('h2s_ppm'),
  grade: smallint('grade'),
  runStatus: varchar('run_status'),
  faultYn: boolean('fault_yn'),
  commStatus: varchar('comm_status'),
  measuredAt: timestamp('measured_at', { withTimezone: true, mode: 'string' }),
  lastRecvAt: timestamp('last_recv_at', { withTimezone: true, mode: 'string' }),
});

export type OdorSensorLatest = typeof odorSensorLatest.$inferSelect;

export const odorSensorLatestTableComment = '지점별 현재값';
export const odorSensorLatestColumnComments: Record<string, string> = {
  sensor_key: '지점 키',
  h2s_ppm: '황화수소 농도(ppm)',
  grade: '악취 등급 (1~5)',
  run_status: '운전 상태 (run/stop)',
  fault_yn: '고장 여부',
  comm_status: '통신 상태 (정상/지연/두절)',
  measured_at: '측정 시각',
  last_recv_at: '마지막 수신 시각',
};
