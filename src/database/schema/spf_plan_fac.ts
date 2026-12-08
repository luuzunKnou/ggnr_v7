import { bigserial, doublePrecision, index, integer, pgSchema, text, unique } from 'drizzle-orm/pg-core';

/**
 * 소규모 공공시설 — 중기계획(정비계획).
 * 시설명(sisul_name)으로 유형별 시설 6개 테이블과 이름 기준으로 매핑한다(물리 FK 없음).
 * 시설 1곳당 5년 구간(시작·종료연도)마다 1건. 소교량 통합 행은 저장하지 않고 조회 시 읍면·리·구간으로 묶는다.
 * 우선순위(final_rank)는 소교량의 경우 통합 행에서만 입력해 같은 구간 하위 전체에 동일하게 반영한다.
 */
const layer = pgSchema('layer');

export const spfPlanFac = layer.table(
  'spf_plan_fac',
  {
    /** 키 */
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    /** 시설명 — 매핑키 */
    sisulName: text('sisul_name').notNull(),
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
  },
  (t) => [
    unique('spf_plan_fac_sisul_period_key').on(t.sisulName, t.startYear, t.endYear),
    index('spf_plan_fac_sisul_idx').on(t.sisulName),
  ]
);

export type SpfPlanFac = typeof spfPlanFac.$inferSelect;
export type NewSpfPlanFac = typeof spfPlanFac.$inferInsert;
