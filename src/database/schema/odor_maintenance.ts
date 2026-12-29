/**
 * 점검 이력 (odor_linkage 스키마). 설계안 2.6
 */
import { index, integer, pgSchema, serial, text, timestamp, varchar } from 'drizzle-orm/pg-core';
import { odorSensor } from './odor_sensor';

const odorLinkage = pgSchema('odor_linkage');

export const odorMaintenance = odorLinkage.table(
  'odor_maintenance',
  {
    maintKey: serial('maint_key').primaryKey().notNull(),
    sensorKey: integer('sensor_key')
      .notNull()
      .references(() => odorSensor.sensorKey),
    maintAt: timestamp('maint_at', { withTimezone: true, mode: 'string' }).notNull(),
    workerNm: varchar('worker_nm'),
    summary: text('summary'),
  },
  (t) => [index('odor_maintenance_sensor_idx').on(t.sensorKey, t.maintAt.desc())]
);

export type OdorMaintenance = typeof odorMaintenance.$inferSelect;

export const odorMaintenanceTableComment = '점검 이력';
export const odorMaintenanceColumnComments: Record<string, string> = {
  maint_key: '점검 키',
  sensor_key: '지점 키',
  maint_at: '점검 일시',
  worker_nm: '점검자',
  summary: '점검 내용',
};
