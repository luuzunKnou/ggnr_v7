/**
 * 경보 확인 이력 (odor_linkage 스키마). 설계안 2.8
 */
import { bigint, bigserial, index, pgSchema, text, timestamp, varchar } from 'drizzle-orm/pg-core';
import { odorAlert } from './odor_alert';

const odorLinkage = pgSchema('odor_linkage');

export const odorAlertAck = odorLinkage.table(
  'odor_alert_ack',
  {
    ackKey: bigserial('ack_key', { mode: 'number' }).primaryKey().notNull(),
    alertKey: bigint('alert_key', { mode: 'number' })
      .notNull()
      .references(() => odorAlert.alertKey),
    mode: varchar('mode').notNull(),
    batchId: varchar('batch_id'),
    ackedAt: timestamp('acked_at', { withTimezone: true, mode: 'string' }).notNull(),
    ackerId: varchar('acker_id').notNull(),
    ackerNm: varchar('acker_nm').notNull(),
    content: text('content'),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'string' }).defaultNow().notNull(),
  },
  (t) => [index('odor_alert_ack_alert_idx').on(t.alertKey)]
);

export type OdorAlertAck = typeof odorAlertAck.$inferSelect;

export const odorAlertAckTableComment = '경보 확인 이력';
export const odorAlertAckColumnComments: Record<string, string> = {
  ack_key: '확인 키',
  alert_key: '경보 키',
  mode: '처리 방식 (single 단건, bulk 일괄)',
  batch_id: '일괄 처리 ID',
  acked_at: '확인 시각',
  acker_id: '확인자 ID',
  acker_nm: '확인자 이름',
  content: '확인 내용',
  created_at: '등록 일시',
};
