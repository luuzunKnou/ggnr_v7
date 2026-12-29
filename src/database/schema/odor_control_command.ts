/**
 * 제어 송신 이력 (odor_linkage 스키마). 설계안 2.5
 */
import { bigserial, index, integer, jsonb, pgSchema, timestamp, varchar } from 'drizzle-orm/pg-core';
import { odorSensor } from './odor_sensor';

const odorLinkage = pgSchema('odor_linkage');

export const odorControlCommand = odorLinkage.table(
  'odor_control_command',
  {
    commandKey: bigserial('command_key', { mode: 'number' }).primaryKey().notNull(),
    sensorKey: integer('sensor_key')
      .notNull()
      .references(() => odorSensor.sensorKey),
    mode: varchar('mode').notNull(),
    params: jsonb('params').$type<Record<string, unknown>>().notNull(),
    requestedBy: varchar('requested_by'),
    requestedAt: timestamp('requested_at', { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
    sentAt: timestamp('sent_at', { withTimezone: true, mode: 'string' }),
    result: varchar('result'),
    settingEcho: varchar('setting_echo'),
    status: varchar('status').notNull().default('대기'),
  },
  (t) => [index('odor_control_command_sensor_idx').on(t.sensorKey, t.requestedAt.desc())]
);

export type OdorControlCommand = typeof odorControlCommand.$inferSelect;

export const odorControlCommandTableComment = '제어 송신 이력';
export const odorControlCommandColumnComments: Record<string, string> = {
  command_key: '송신 키',
  sensor_key: '지점 키',
  mode: '제어 모드 (농도제어/수집주기/수동제어)',
  params: '설정값',
  requested_by: '요청자',
  requested_at: '요청 일시',
  sent_at: '전송 일시',
  result: '응답 결과 (result TAG)',
  setting_echo: '설정 응답 (setting TAG)',
  status: '처리 상태 (대기/전송/성공/실패)',
};
