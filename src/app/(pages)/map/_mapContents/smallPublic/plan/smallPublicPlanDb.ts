/**
 * 정비계획 명세서 — layer.spf_plan_fac 단일 테이블.
 * 소교량은 DB에 시설별 행(동일 수치·통합시설명), 화면에서는 통합시설명으로 한 줄.
 * DB에는 «정비된 부분» 칸이 없어 전체 = 정비된 + 중기 + 5개년 후로 저장하고,
 * 읽을 때 정비된 부분 = 전체 − 중기 − 5개년 후 로 되돌린다.
 */

/** 중기 연차 수(1~5차년) */
export const PLAN_DB_YEARS = 5

export type PlanQtyCost = { qty: number; costMil: number }

/** 정비계획 목록 한 줄(화면 — 소교량 통합은 묶어서 1행) */
export type PlanDbRow = {
  id: number
  /** 소교량 통합 시 같은 묶음의 모든 행 id (저장 시 일괄 반영) */
  memberIds: number[]
  consCode: string
  groupName: string
  isBridgeGroup: boolean
  name: string
  type: string
  emd: string
  ri: string
  checkYear: number | null
  startYear: number | null
  endYear: number | null
  finalRank: number | null
  workloadM: number
  costMil: number
  after: PlanQtyCost
  years: PlanQtyCost[]
  people: number
  farmHa: number
  buildings: number
}

/**
 * 정비계획 업무 키 — 시설명|점검년도.
 * 소교량은 DB·화면 모두 통합시설명 1행(시설명 칸 비움).
 */
export function planBizKey(
  name: string | null | undefined,
  checkYear: number | string | null | undefined,
): string {
  return `${String(name ?? '').trim()}|${checkYear == null || checkYear === '' ? '' : String(checkYear)}`
}

/** 행 표시용 업무 키 */
export function planRowBizKey(
  row: Pick<PlanDbRow, 'name' | 'checkYear' | 'groupName' | 'isBridgeGroup'>,
): string {
  const name = row.isBridgeGroup && row.groupName ? row.groupName : row.name
  return planBizKey(name, row.checkYear)
}

export type PlanSheetPayload = {
  /** 데이터에 있는 시작연도(연차 머리글). 없으면 1 */
  startYear: number
  endYear: number | null
  rows: PlanDbRow[]
}

export type PlanSheetValues = {
  midYears: PlanQtyCost[]
  done: PlanQtyCost
  after: PlanQtyCost
  effect: { people: number; farmHa: number; buildings: number }
}

export type PlanSaveEntry = {
  id: number
  /** 소교량 통합이면 같은 수치를 넣을 멤버 행 id */
  memberIds?: number[]
  midYears: PlanQtyCost[]
  done: PlanQtyCost
  after: PlanQtyCost
  effect: { people: number; farmHa: number; buildings: number }
}

export type PlanSheetCells = {
  totalQty: number
  totalCost: number
  doneQty: number
  doneCost: number
  doneRate: number | null
  midRate: number | null
  years: PlanQtyCost[]
  afterQty: number
  afterCost: number
  people: number
  farmHa: number
  buildings: number
}

const emptyYears = (): PlanQtyCost[] => Array.from({ length: PLAN_DB_YEARS }, () => ({ qty: 0, costMil: 0 }))

export function planSheetValuesOf(row: PlanDbRow): PlanSheetValues {
  const midYears = emptyYears().map((_, i) => row.years[i] ?? { qty: 0, costMil: 0 })
  const mid = midYears.reduce((a, y) => ({ qty: a.qty + y.qty, costMil: a.costMil + y.costMil }), { qty: 0, costMil: 0 })
  return {
    midYears,
    done: {
      qty: Math.max(0, round(row.workloadM - mid.qty - row.after.qty)),
      costMil: Math.max(0, round(row.costMil - mid.costMil - row.after.costMil)),
    },
    after: row.after,
    effect: { people: row.people, farmHa: row.farmHa, buildings: row.buildings },
  }
}

function round(n: number): number {
  return Math.round(n * 1000) / 1000
}

export function planRate(qty: number, totalQty: number): number | null {
  return totalQty > 0 ? Math.round((qty / totalQty) * 1000) / 10 : null
}

export function planSheetCellsOf(v: PlanSheetValues): PlanSheetCells {
  const mid = planSheetMid(v.midYears)
  const totalQty = round(v.done.qty + mid.qty + v.after.qty)
  const totalCost = round(v.done.costMil + mid.costMil + v.after.costMil)
  return {
    totalQty,
    totalCost,
    doneQty: v.done.qty,
    doneCost: v.done.costMil,
    doneRate: planRate(v.done.qty, totalQty),
    midRate: planRate(mid.qty, totalQty),
    years: v.midYears,
    afterQty: v.after.qty,
    afterCost: v.after.costMil,
    people: v.effect.people,
    farmHa: v.effect.farmHa,
    buildings: v.effect.buildings,
  }
}

export function planCellsOfRow(row: PlanDbRow): PlanSheetCells {
  return planSheetCellsOf(planSheetValuesOf(row))
}

export function planSheetMid(years: PlanQtyCost[]): PlanQtyCost {
  return years.reduce((a, y) => ({ qty: a.qty + y.qty, costMil: a.costMil + y.costMil }), { qty: 0, costMil: 0 })
}

export function sumPlanSheetCells(list: PlanSheetCells[]): PlanSheetCells {
  const s = list.reduce<PlanSheetCells>(
    (a, c) => ({
      totalQty: a.totalQty + c.totalQty,
      totalCost: a.totalCost + c.totalCost,
      doneQty: a.doneQty + c.doneQty,
      doneCost: a.doneCost + c.doneCost,
      doneRate: null,
      midRate: null,
      years: a.years.map((y, i) => ({ qty: y.qty + (c.years[i]?.qty ?? 0), costMil: y.costMil + (c.years[i]?.costMil ?? 0) })),
      afterQty: a.afterQty + c.afterQty,
      afterCost: a.afterCost + c.afterCost,
      people: a.people + c.people,
      farmHa: a.farmHa + c.farmHa,
      buildings: a.buildings + c.buildings,
    }),
    {
      totalQty: 0,
      totalCost: 0,
      doneQty: 0,
      doneCost: 0,
      doneRate: null,
      midRate: null,
      years: emptyYears(),
      afterQty: 0,
      afterCost: 0,
      people: 0,
      farmHa: 0,
      buildings: 0,
    }
  )
  const mid = planSheetMid(s.years)
  return {
    ...s,
    totalQty: round(s.totalQty),
    totalCost: round(s.totalCost),
    doneRate: planRate(s.doneQty, s.totalQty),
    midRate: planRate(mid.qty, s.totalQty),
  }
}

export function planRowLocation(row: PlanDbRow): string {
  return [row.emd, row.ri].filter(Boolean).join(' ')
}
