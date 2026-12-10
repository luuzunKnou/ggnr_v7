import { integer, pgSchema, text } from 'drizzle-orm/pg-core'

/** 소규모 공공시설 — 안전점검 연도 메타(보고서명·작성정보) */
const layer = pgSchema('layer')

export const spfInspYear = layer.table('spf_insp_year', {
  year: integer('year').primaryKey(),
  writeDate: text('write_date'),
  title: text('title'),
  agency: text('agency'),
  author: text('author'),
  summary: text('summary'),
})

export type SpfInspYear = typeof spfInspYear.$inferSelect
export type NewSpfInspYear = typeof spfInspYear.$inferInsert
