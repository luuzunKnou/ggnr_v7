import { bigserial, doublePrecision, index, integer, pgSchema, text, unique, uniqueIndex } from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';

/**
 * 소규모 공공시설 — 중기계획(정비계획).
 * 일반시설: sisul_name=시설명(매핑키), 시설 1곳당 5년 구간마다 1건.
 * 소교량 통합: sisul_name 비움, sisul_fac_name=○○리_소교량_통합, sisul_list=하위 시설명 쉼표 구분.
 * 우선순위(final_rank). 변경은 data_log / data_detail_log.
 */
const layer = pgSchema('layer');

export const spfPlanFac = layer.table(
  'spf_plan_fac',
  {
    /** 키 */
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    /** 시설명 — 매핑키 (소교량 통합 행은 비움) */
    sisulName: text('sisul_name'),
    /** 시작연도 (5년 구간) */
    startYear: integer('start_year').notNull(),
    /** 종료연도 (5년 구간) */
    endYear: integer('end_year').notNull(),
    /** 최종(우선순위) */
    finalRank: integer('final_rank'),
    /** 사업량(m) */
    workloadM: doublePrecision('workload_m'),
    /** 사업비 (백만원) */
    costMil: doublePrecision('cost_mil'),
    /** 정비율(%) */
    doneRate: doublePrecision('done_rate'),
    after5Qty: doublePrecision('after5_qty'),
    after5CostMil: doublePrecision('after5_cost_mil'),
    y1Qty: doublePrecision('y1_qty'),
    y1CostMil: doublePrecision('y1_cost_mil'),
    y2Qty: doublePrecision('y2_qty'),
    y2CostMil: doublePrecision('y2_cost_mil'),
    y3Qty: doublePrecision('y3_qty'),
    y3CostMil: doublePrecision('y3_cost_mil'),
    y4Qty: doublePrecision('y4_qty'),
    y4CostMil: doublePrecision('y4_cost_mil'),
    y5Qty: doublePrecision('y5_qty'),
    y5CostMil: doublePrecision('y5_cost_mil'),
    /** 수혜자 */
    effectPp: text('effect_pp'),
    /** 농경지 */
    effectFarmHa: text('effect_farm_ha'),
    /** 건물 */
    effectBuilding: text('effect_building'),
    /** 통합시설물명 (소교량 ○○리_소교량_통합) */
    sisulFacName: text('sisul_fac_name'),
    /** 통합시설물 목록 — 시설명 쉼표 구분 */
    sisulList: text('sisul_list'),
  },
  (t) => [
    unique('spf_plan_fac_sisul_period_key').on(t.sisulName, t.startYear, t.endYear),
    uniqueIndex('spf_plan_fac_fac_period_key')
      .on(t.sisulFacName, t.startYear, t.endYear)
      .where(sql`NULLIF(btrim(${t.sisulFacName}), '') IS NOT NULL`),
    index('spf_plan_fac_sisul_idx').on(t.sisulName),
    index('spf_plan_fac_fac_idx').on(t.sisulFacName),
  ]
);

export type SpfPlanFac = typeof spfPlanFac.$inferSelect;
export type NewSpfPlanFac = typeof spfPlanFac.$inferInsert;
