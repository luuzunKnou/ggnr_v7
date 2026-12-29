/**
 * 악취 민원 조치 현황 (odor_linkage 스키마). 설계안 2.10
 */
import { index, integer, pgSchema, serial, text, timestamp, varchar } from 'drizzle-orm/pg-core';
import { odorComplaint } from './odor_complaint';

const odorLinkage = pgSchema('odor_linkage');

export const odorComplaintAction = odorLinkage.table(
  'odor_complaint_action',
  {
    actionKey: serial('action_key').primaryKey().notNull(),
    complaintKey: integer('complaint_key')
      .notNull()
      .references(() => odorComplaint.complaintKey, { onDelete: 'cascade' }),
    actionDt: timestamp('action_dt', { withTimezone: true, mode: 'string' }).notNull(),
    handlerNm: varchar('handler_nm'),
    actionType: varchar('action_type'),
    actionClass: varchar('action_class'),
    actionState: varchar('action_state'),
    content: text('content'),
  },
  (t) => [index('odor_complaint_action_complaint_idx').on(t.complaintKey, t.actionDt.desc())]
);

export type OdorComplaintAction = typeof odorComplaintAction.$inferSelect;

export const odorComplaintActionTableComment = '악취 민원 조치 현황';
export const odorComplaintActionColumnComments: Record<string, string> = {
  action_key: '조치 키',
  complaint_key: '민원 키',
  action_dt: '조치 일시',
  handler_nm: '처리자',
  action_type: '조치 유형',
  action_class: '조치 분류',
  action_state: '조치 상태',
  content: '조치 내용',
};
