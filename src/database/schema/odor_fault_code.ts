/**
 * 고장 코드 (odor_linkage 스키마). 설계안 2.12
 * 코드값은 공법사 확정 후 입력한다.
 */
import { pgSchema, text, varchar } from 'drizzle-orm/pg-core';

const odorLinkage = pgSchema('odor_linkage');

export const odorFaultCode = odorLinkage.table('odor_fault_code', {
  faultCode: varchar('fault_code').primaryKey().notNull(),
  faultNm: varchar('fault_nm').notNull(),
  description: text('description'),
});

export type OdorFaultCode = typeof odorFaultCode.$inferSelect;

export const odorFaultCodeTableComment = '고장 코드';
export const odorFaultCodeColumnComments: Record<string, string> = {
  fault_code: '고장 코드',
  fault_nm: '고장명',
  description: '설명',
};
