/**
 * 경보 (odor_linkage 스키마). 설계안 2.7
 * 통신 두절(30분 미수신)이면 fault 경보를 자동 생성한다.
 */
import {
  bigserial,
  boolean,
  index,
  integer,
  numeric,
  pgSchema,
  smallint,
  timestamp,
  varchar,
} from 'drizzle-orm/pg-core';
import { odorSensor } from './odor_sensor';
import { odorFaultCode } from './odor_fault_code';

const odorLinkage = pgSchema('odor_linkage');

export const odorAlert = odorLinkage.table(
  'odor_alert',
  {
    alertKey: bigserial('alert_key', { mode: 'number' }).primaryKey().notNull(),
    kind: varchar('kind').notNull(),
    sensorKey: integer('sensor_key')
      .notNull()
      .references(() => odorSensor.sensorKey),
    grade: smallint('grade'),
    peakPpm: numeric('peak_ppm'),
    occurredAt: timestamp('occurred_at', { withTimezone: true, mode: 'string' }).notNull(),
    recoveredAt: timestamp('recovered_at', { withTimezone: true, mode: 'string' }),
    lastRecvAt: timestamp('last_recv_at', { withTimezone: true, mode: 'string' }),
    scrubberAutoOn: boolean('scrubber_auto_on'),
    faultCode: varchar('fault_code').references(() => odorFaultCode.faultCode),
    ackYn: boolean('ack_yn').notNull().default(false),
    ackedAt: timestamp('acked_at', { withTimezone: true, mode: 'string' }),
  },
  (t) => [
    index('odor_alert_occurred_idx').on(t.occurredAt.desc()),
    index('odor_alert_sensor_idx').on(t.sensorKey, t.occurredAt.desc()),
  ]
);

export type OdorAlert = typeof odorAlert.$inferSelect;

export const odorAlertTableComment = '경보';
export const odorAlertColumnComments: Record<string, string> = {
  alert_key: '경보 키',
  kind: '경보 유형 (odor 악취, fault 통신장애)',
  sensor_key: '지점 키',
  grade: '악취 등급 (3~5, 통신장애는 NULL)',
  peak_ppm: '발생 구간 최대 농도',
  occurred_at: '발생 시각',
  recovered_at: '복귀 시각 (NULL 이면 미복귀)',
  last_recv_at: '마지막 수신 시각 (통신장애)',
  scrubber_auto_on: '저감설비 자동 가동 여부',
  fault_code: '고장 코드',
  ack_yn: '확인 여부',
  acked_at: '최종 확인 시각',
};
