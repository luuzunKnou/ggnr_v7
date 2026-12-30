/**
 * 악취 등급 기준 (odor_linkage 스키마). 설계안 2.11
 * 등급 상한값은 환경부 표7 기준으로 운영 전에 입력한다.
 */
import { numeric, pgSchema, smallint, varchar } from 'drizzle-orm/pg-core';

const odorLinkage = pgSchema('odor_linkage');

export const odorGradeRule = odorLinkage.table('odor_grade_rule', {
  grade: smallint('grade').primaryKey().notNull(),
  maxPpm: numeric('max_ppm').notNull(),
  status: varchar('status').notNull(),
});

export type OdorGradeRule = typeof odorGradeRule.$inferSelect;

export const odorGradeRuleTableComment = '악취 등급 기준';
export const odorGradeRuleColumnComments: Record<string, string> = {
  grade: '등급 (1~5)',
  max_ppm: '등급 상한(ppm)',
  status: '상태 구분 (정상/주의/경보)',
};
