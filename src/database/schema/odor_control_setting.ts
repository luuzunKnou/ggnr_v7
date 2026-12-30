/**
 * 제어 설정, 지점당 1행 (odor_linkage 스키마). 설계안 2.4
 */
import { integer, numeric, pgSchema, smallint, timestamp, varchar } from 'drizzle-orm/pg-core';
import { odorSensor } from './odor_sensor';

const odorLinkage = pgSchema('odor_linkage');

export const odorControlSetting = odorLinkage.table('odor_control_setting', {
  sensorKey: integer('sensor_key')
    .primaryKey()
    .notNull()
    .references(() => odorSensor.sensorKey, { onDelete: 'cascade' }),
  startPpm: numeric('start_ppm'),
  stopPpm: numeric('stop_ppm'),
  durationMin: smallint('duration_min').default(1),
  collectCycleMin: smallint('collect_cycle_min').default(10),
  manualMin: smallint('manual_min'),
  updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'string' }).defaultNow(),
  updatedBy: varchar('updated_by'),
});

export type OdorControlSetting = typeof odorControlSetting.$inferSelect;

export const odorControlSettingTableComment = '제어 설정 (지점당 1행)';
export const odorControlSettingColumnComments: Record<string, string> = {
  sensor_key: '지점 키',
  start_ppm: '농도제어 시작 농도',
  stop_ppm: '농도제어 정지 농도',
  duration_min: '농도제어 지속 시간(분)',
  collect_cycle_min: '수집 주기(분)',
  manual_min: '수동제어 동작 시간(분)',
  updated_at: '수정 일시',
  updated_by: '수정자',
};
