/**
 * 정비계획 명세서 — layer.spf_plan_fac (시설명 + 시작연도 + 종료연도 구간별 1건).
 * 화면에서 소교량은 같은 읍면·리·구간끼리 «○○리_소교량_통합» 행으로 묶어 보여 준다(수치는 하위 합산, 우선순위만 입력).
 * DB에는 «정비된 부분» 칸이 없어 전체 = 정비된 + 중기 + 5개년 후로 저장하고,
 * 읽을 때 정비된 부분 = 전체 − 중기 − 5개년 후 로 되돌린다.
 */

/** 중기 연차 수(1~5차년) */
export const PLAN_DB_YEARS = 5

export type PlanQtyCost = { qty: number; costMil: number }

/** 5개년 구간 */
export type PlanPeriod = { startYear: number; endYear: number }

/** 정비계획 목록 한 줄(화면 — 소교량 통합 행은 children 에 하위 시설 행을 가진다) */
export type PlanDbRow = {
  /** 화면 행 구분키 — 일반 `p:{id}`, 통합 `g:{읍면}|{리}|{시작}|{종료}` */
  rowKey: string
  /** 일반 행 DB id (통합 행은 첫 하위 id) */
  id: number
  /** 통합 행이면 하위 시설 행 id 전체, 일반 행이면 [id] */
  memberIds: number[]
  isBridgeGroup: boolean
  /** 시설명 (통합 행은 «○○리_소교량_통합») */
  name: string
  type: string
  emd: string
  ri: string
  startYear: number
  endYear: number
  finalRank: number | null
  workloadM: number
  costMil: number
  after: PlanQtyCost
  years: PlanQtyCost[]
  people: number
  farmHa: number
  buildings: number
  /** 통합 행의 하위 소교량 행 (일반 행은 빈 배열) */
  children: PlanDbRow[]
}

export function planRowBizKey(row: Pick<PlanDbRow, 'rowKey'>): string {
  return row.rowKey
}

/** 구간 표시 문자열 `2026~2030` */
export function planPeriodLabel(p: PlanPeriod): string {
  return `${p.startYear}~${p.endYear}`
}

/** `2026~2030` → 구간 (해석 불가면 null) */
export function parsePlanPeriodLabel(label: string): PlanPeriod | null {
  const m = String(label ?? '').match(/^(\d{4})~(\d{4})$/)
  return m ? { startYear: Number(m[1]), endYear: Number(m[2]) } : null
}

/** 통합 행을 펼쳐 실제 시설 행만 (합계·엑셀은 이 목록으로 — 통합 행은 이중 집계 방지로 제외) */
export function flattenPlanLeaves(rows: PlanDbRow[]): PlanDbRow[] {
  return rows.flatMap((r) => (r.isBridgeGroup ? r.children : [r]))
}

export type PlanSheetPayload = {
  /** 전체 행 (구간 구분 없이, 통합 행 포함) */
  rows: PlanDbRow[]
  /** 데이터에 있는 5개년 구간 (오래된 순) */
  periods: PlanPeriod[]
}

export type PlanSheetValues = {
  midYears: PlanQtyCost[]
  done: PlanQtyCost
  after: PlanQtyCost
  effect: { people: number; farmHa: number; buildings: number }
}

export type PlanSaveEntry = {
  /** 시설 행 id (통합 행은 수치 입력 없음) */
  id: number
  midYears: PlanQtyCost[]
  done: PlanQtyCost
  after: PlanQtyCost
  effect: { people: number; farmHa: number; buildings: number }
}

/** 우선순위 변경 — 소교량이면 서버가 같은 읍면·리·구간 전체로 넓혀 적용 */
export type PlanRankEntry = {
  ids: number[]
  finalRank: number | null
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
