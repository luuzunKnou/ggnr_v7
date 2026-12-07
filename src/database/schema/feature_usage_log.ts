import { pgTable, serial, varchar, timestamp, index } from 'drizzle-orm/pg-core';

/**
 * 기능(서비스)별 사용 기록.
 * 지도 좌측 사이드바에서 기능을 열 때마다 1건 (닫기는 기록 안 함).
 */
export const featureUsageLog = pgTable(
  'feature_usage_log',
  {
    fuKey: serial('fu_key').primaryKey().notNull(),
    /** serviceList.config 의 ser_eng */
    fuSerEng: varchar('fu_ser_eng').notNull(),
    /** 사용자 아이디 */
    fuUser: varchar('fu_user'),
    /** 지도 URL 의 system 키 (없으면 null) */
    fuSystem: varchar('fu_system'),
    fuDate: timestamp('fu_date', { mode: 'string' }).defaultNow(),
  },
  (t) => [
    index('feature_usage_log_date_idx').on(t.fuDate),
    index('feature_usage_log_ser_date_idx').on(t.fuSerEng, t.fuDate),
    index('feature_usage_log_user_idx').on(t.fuUser),
  ]
);

export const featureUsageLogTableComment = '기능별 사용 기록';

export const featureUsageLogColumnComments: Record<string, string> = {
  fu_key: '기록 키',
  fu_ser_eng: '기능 키(ser_eng)',
  fu_user: '사용자 아이디',
  fu_system: '시스템 키',
  fu_date: '사용 일시',
};

export type FeatureUsageLog = typeof featureUsageLog.$inferSelect;
export type NewFeatureUsageLog = typeof featureUsageLog.$inferInsert;
