/**
 * layer.user_layer_style — 사용자별 레이어 스타일 (개인용, 전체 설정과 무관)
 * 행이 없으면 기본 표시. settings 는 기본(color 등)·라벨 항목을 JSON 으로 보관.
 */
import { pgSchema, serial, timestamp, uniqueIndex, varchar, jsonb } from 'drizzle-orm/pg-core';

const layer = pgSchema('layer');

export const userLayerStyle = layer.table(
  'user_layer_style',
  {
    styleId: serial('style_id').primaryKey().notNull(),
    // 슈퍼계정(su 등)은 usr 테이블에 행이 없어 FK 를 걸지 않는다
    usrId: varchar('usr_id').notNull(),
    layerName: varchar('layer_name', { length: 100 }).notNull(),
    settings: jsonb('settings').notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [uniqueIndex('user_layer_style_usr_layer_uidx').on(t.usrId, t.layerName)]
);

export const userLayerStyleTableComment = '사용자별 레이어 스타일(개인용)';

export const userLayerStyleColumnComments: Record<string, string> = {
  style_id: '스타일 키',
  usr_id: '사용자 아이디',
  layer_name: '레이어 이름(define_table_name)',
  settings: '스타일 설정(JSON)',
  updated_at: '수정 일시',
};

export type UserLayerStyleRow = typeof userLayerStyle.$inferSelect;
