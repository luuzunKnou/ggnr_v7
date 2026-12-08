/** 발주관리 단계별 법정 업무 — 적용 판정·기한·잠금 계산 (표시·체크용) */

import type { WorksRegisterRecord, WorksRegisterStageId } from './worksRegisterMock'

export type ChecklistLockTarget = 'contractDate' | 'startDate' | 'endDate'

export const CHECKLIST_LOCK_LABEL: Record<ChecklistLockTarget, string> = {
  contractDate: '계약일',
  startDate: '착공일',
  endDate: '준공일',
}

export const CHECKLIST_STAGE_ORDER: WorksRegisterStageId[] = [
  'projectDesign',
  'detailDesign',
  'order',
  'contract',
  'preStart',
  'construction',
  'completion',
  'warranty',
]

export const CHECKLIST_STAGE_LABEL: Record<WorksRegisterStageId, string> = {
  projectDesign: '사업설계',
  detailDesign: '상세설계',
  order: '발주',
  contract: '계약',
  preStart: '착공준비',
  construction: '시공',
  completion: '준공',
  warranty: '하자보수',
}

type ChecklistContext = {
  record: WorksRegisterRecord
  /** 공사비(원). 0이면 미입력 */
  cost: number
  workKind: string
  facilityClass: string
  depth: number | null
  wasteTon: number | null
  privateLand: string
  workConsent: string
}

type DueRule =
  | { kind: 'after'; base: (r: WorksRegisterRecord) => string; days: number; missing: string }
  | { kind: 'monthly'; day: number; active: (r: WorksRegisterRecord) => boolean }
  | { kind: 'until'; date: (r: WorksRegisterRecord) => string; soonDays: number; missing: string }

export type ChecklistItem = {
  id: string
  stage: WorksRegisterStageId
  task: string
  criteria: string
  basis: string
  lock?: ChecklistLockTarget
  /** 매월 반복 — 체크 없이 다음 기한만 표시 */
  recurring?: boolean
  applies?: (ctx: ChecklistContext) => boolean
  due?: DueRule
  /** 입력값 기준 판정 문구 */
  note?: (ctx: ChecklistContext) => string | null
}

const EOK = 100_000_000

const unknownOr = (known: boolean, value: boolean) => !known || value

const isClass12 = (c: string) => c === '1종' || c === '2종'

const SOLE_CONTRACT_LIMIT: Record<string, number> = {
  종합: 4 * EOK,
  전문: 2 * EOK,
  기타: 1.6 * EOK,
}

function earliestDate(dates: string[]): string {
  return dates.filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)).sort()[0] ?? ''
}

function latestDate(dates: string[]): string {
  const sorted = dates.filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)).sort()
  return sorted[sorted.length - 1] ?? ''
}

export const WORKS_REGISTER_CHECKLIST: ChecklistItem[] = [
  {
    id: 'projectDesign.land',
    stage: 'projectDesign',
    task: '토지보상 협의·계약, 불성립 시 재결신청',
    criteria: '사유지 편입 시 · 재결신청은 사업인정 후 1년',
    basis: '토지보상법 제16·17·28조',
    applies: (c) => c.privateLand !== '아니오',
    due: {
      kind: 'after',
      base: (r) => r.legal.landApprovalDate,
      days: 365,
      missing: '사업인정일 입력 시 재결신청 기한 계산',
    },
  },
  {
    id: 'projectDesign.ve',
    stage: 'projectDesign',
    task: '설계VE',
    criteria: '총공사비 100억 이상',
    basis: '건진법 시행령 제75조',
    applies: (c) => unknownOr(c.cost > 0, c.cost >= 100 * EOK),
  },
  {
    id: 'detailDesign.legalCost',
    stage: 'detailDesign',
    task: '법정비용 계상 (산업안전보건관리비·안전관리비·퇴직공제부금)',
    criteria: '모든 공사 · 퇴직공제는 1억 이상',
    basis: '산안법 제72조, 건진법 제63조, 건설근로자법 제10조',
  },
  {
    id: 'detailDesign.waste',
    stage: 'detailDesign',
    task: '건설폐기물 처리용역 분리발주',
    criteria: '위탁처리량 100톤 이상',
    basis: '건설폐기물법 제15조',
    applies: (c) => unknownOr(c.wasteTon != null, (c.wasteTon ?? 0) >= 100),
  },
  {
    id: 'order.audit',
    stage: 'order',
    task: '계약원가심사·일상감사',
    criteria: '금액 기준은 기관 규칙',
    basis: '지자체 규칙',
  },
  {
    id: 'order.method',
    stage: 'order',
    task: '계약방법 결정',
    criteria: '수의계약 한도 종합 4억 · 전문 2억 · 기타 1.6억',
    basis: '지방계약법 시행령 제25조',
    note: (c) => {
      const limit = SOLE_CONTRACT_LIMIT[c.workKind]
      const planned = parseWon(c.record.contract.plannedAmount) || c.cost
      if (!limit || planned <= 0) return null
      return planned <= limit ? '수의계약 가능 금액' : '경쟁입찰 대상 금액'
    },
  },
  {
    id: 'order.supervision',
    stage: 'order',
    task: '감리 용역 발주',
    criteria: '시행령 제55조 대상 공사',
    basis: '건진법 제39조',
  },
  {
    id: 'contract.bond',
    stage: 'contract',
    task: '계약보증서 / 공사이행보증서',
    criteria: '계약금액 10% 이상 등',
    basis: '지방계약법 시행령 제51조',
    lock: 'contractDate',
  },
  {
    id: 'preStart.cmPlan',
    stage: 'preStart',
    task: '건설사업관리계획 수립',
    criteria: '모든 공사 · 대상 공사는 기술자문위원회 심의',
    basis: '건진법 제39조의2',
    lock: 'startDate',
  },
  {
    id: 'preStart.safety',
    stage: 'preStart',
    task: '안전관리계획서 승인',
    criteria: '1·2종 시설물, 지하 10m 이상 굴착 등',
    basis: '건진법 제62조, 시행령 제98조',
    lock: 'startDate',
    applies: (c) => {
      const known = c.facilityClass !== '' || c.depth != null
      return unknownOr(known, isClass12(c.facilityClass) || (c.depth ?? 0) >= 10)
    },
  },
  {
    id: 'preStart.landPay',
    stage: 'preStart',
    task: '토지보상 전액 지급',
    criteria: '착공 전 · 기공승낙 시 예외',
    basis: '토지보상법 제62조',
    lock: 'startDate',
    applies: (c) => c.privateLand !== '아니오' && c.workConsent !== '예',
  },
  {
    id: 'preStart.startReport',
    stage: 'preStart',
    task: '착공신고서',
    criteria: '계약조건 기한',
    basis: '공사계약일반조건',
    lock: 'startDate',
  },
  {
    id: 'preStart.quality',
    stage: 'preStart',
    task: '품질시험계획 승인',
    criteria: '토목 5억 · 전문공사 2억 이상',
    basis: '건진법 시행령 제89조',
    applies: (c) =>
      unknownOr(c.cost > 0, c.cost >= (c.workKind === '전문' ? 2 : 5) * EOK),
  },
  {
    id: 'preStart.directPlan',
    stage: 'preStart',
    task: '직접시공계획 통보',
    criteria: '50억 미만 공사 · 계약 후 30일',
    basis: '건산법 제28조의2',
    applies: (c) => unknownOr(c.cost > 0, c.cost < 50 * EOK),
    due: { kind: 'after', base: (r) => r.contract.contractDate, days: 30, missing: '계약일 입력 시 계산' },
  },
  {
    id: 'preStart.ledger',
    stage: 'preStart',
    task: '건설공사대장 통보',
    criteria: '계약 후 30일',
    basis: '건산법 제22조',
    due: { kind: 'after', base: (r) => r.contract.contractDate, days: 30, missing: '계약일 입력 시 계산' },
  },
  {
    id: 'construction.subNotice',
    stage: 'construction',
    task: '하도급 통보 및 지급보증서 확인',
    criteria: '하도급 계약 후 30일',
    basis: '건산법 제29·34조',
    applies: (c) => c.record.subcontracts.length > 0,
    due: {
      kind: 'after',
      base: (r) => earliestDate(r.subcontracts.map((s) => s.date)),
      days: 30,
      missing: '하도급 계약일 입력 시 계산',
    },
  },
  {
    id: 'construction.subPay',
    stage: 'construction',
    task: '하도급대금 지급',
    criteria: '기성금 수령 후 15일',
    basis: '건산법 제34조',
    applies: (c) => c.record.subcontracts.length > 0,
    due: {
      kind: 'after',
      base: (r) => latestDate(r.payments.filter((p) => p.kind.includes('기성')).map((p) => p.date)),
      days: 15,
      missing: '기성 지급일 입력 시 계산',
    },
  },
  {
    id: 'construction.retireReport',
    stage: 'construction',
    task: '퇴직공제 근로일수 신고',
    criteria: '매월 15일',
    basis: '건설근로자법',
    recurring: true,
    applies: (c) => unknownOr(c.cost > 0, c.cost >= EOK),
    due: {
      kind: 'monthly',
      day: 15,
      active: (r) => Boolean(r.contract.startDate) && !r.contract.endDate,
    },
  },
  {
    id: 'construction.directKeep',
    stage: 'construction',
    task: '직접시공 준수 확인',
    criteria: '50억 미만 공사 · 준공일까지',
    basis: '건산법 제28조의2',
    applies: (c) => unknownOr(c.cost > 0, c.cost < 50 * EOK),
  },
  {
    id: 'construction.changeReview',
    stage: 'construction',
    task: '설계변경 재심사',
    criteria: '일정 비율 이상 증액 시',
    basis: '계약심사 규칙',
    applies: (c) => c.record.designChanges.length > 0,
  },
  {
    id: 'completion.retirePaid',
    stage: 'completion',
    task: '퇴직공제부금 완납',
    criteria: '준공 전',
    basis: '건설근로자법',
    lock: 'endDate',
    applies: (c) => unknownOr(c.cost > 0, c.cost >= EOK),
  },
  {
    id: 'completion.fms',
    stage: 'completion',
    task: 'FMS 시설물 등록',
    criteria: '1·2종 시설물 · 준공 전',
    basis: '시설물안전법',
    lock: 'endDate',
    applies: (c) => unknownOr(c.facilityClass !== '', isClass12(c.facilityClass)),
  },
  {
    id: 'completion.inspect',
    stage: 'completion',
    task: '준공검사',
    criteria: '준공 통지 후 14일',
    basis: '지방계약법 제17조',
    due: {
      kind: 'after',
      base: (r) => r.legal.completionNoticeDate,
      days: 14,
      missing: '준공통지일 입력 시 계산',
    },
  },
  {
    id: 'completion.pay',
    stage: 'completion',
    task: '대가 지급',
    criteria: '청구 후 5일',
    basis: '지방계약법령',
    due: { kind: 'after', base: (r) => r.legal.claimDate, days: 5, missing: '대가청구일 입력 시 계산' },
  },
  {
    id: 'warranty.period',
    stage: 'warranty',
    task: '하자담보책임기간 관리',
    criteria: '공종별 5~10년',
    basis: '건산법 제28조',
    due: {
      kind: 'until',
      date: (r) => r.warranty.endDate,
      soonDays: 30,
      missing: '하자보수 종료일 입력 시 계산',
    },
  },
]

function parseWon(raw: string): number {
  const n = Number(String(raw ?? '').replace(/[^\d]/g, ''))
  return Number.isFinite(n) ? n : 0
}

function parseNum(raw: string): number | null {
  const s = String(raw ?? '').trim()
  if (!s) return null
  const n = Number(s.replace(/[^\d.]/g, ''))
  return Number.isFinite(n) ? n : null
}

function parseYmd(raw: string): Date | null {
  const s = String(raw ?? '').trim()
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return null
  const d = new Date(`${s}T00:00:00`)
  return Number.isNaN(d.getTime()) ? null : d
}

function formatYmd(d: Date): string {
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${d.getFullYear()}-${m}-${day}`
}

function daysBetween(from: Date, to: Date): number {
  const a = new Date(from.getFullYear(), from.getMonth(), from.getDate())
  const b = new Date(to.getFullYear(), to.getMonth(), to.getDate())
  return Math.round((b.getTime() - a.getTime()) / 86_400_000)
}

export function resolveProjectCost(record: WorksRegisterRecord): number {
  return Math.max(
    parseWon(record.contract.contractAmount),
    parseWon(record.contract.plannedAmount),
    parseWon(record.detailDesign?.designAmount ?? ''),
    parseWon(record.projectDesign.designAmount)
  )
}

function buildContext(record: WorksRegisterRecord): ChecklistContext {
  const legal = record.legal
  return {
    record,
    cost: resolveProjectCost(record),
    workKind: legal.workKind,
    facilityClass: legal.facilityClass,
    depth: parseNum(legal.excavationDepth),
    wasteTon: parseNum(legal.wasteTon),
    privateLand: legal.privateLand,
    workConsent: legal.workConsent,
  }
}

export type ChecklistDueLevel = 'overdue' | 'soon' | 'normal' | 'none'

export type ChecklistEntry = {
  item: ChecklistItem
  done: boolean
  dueDate: string | null
  remain: number | null
  level: ChecklistDueLevel
  /** 기한 배지 문구 (완료·D-day·경과) */
  dueLabel: string | null
  /** 기한 계산 불가 시 안내 */
  dueMissing: string | null
  note: string | null
}

function evaluateDue(
  item: ChecklistItem,
  record: WorksRegisterRecord,
  today: Date
): Pick<ChecklistEntry, 'dueDate' | 'remain' | 'dueMissing'> {
  const rule = item.due
  if (!rule) return { dueDate: null, remain: null, dueMissing: null }

  if (rule.kind === 'monthly') {
    if (!rule.active(record)) return { dueDate: null, remain: null, dueMissing: null }
    const next = new Date(today.getFullYear(), today.getMonth(), rule.day)
    if (daysBetween(today, next) < 0) next.setMonth(next.getMonth() + 1)
    return { dueDate: formatYmd(next), remain: daysBetween(today, next), dueMissing: null }
  }

  if (rule.kind === 'until') {
    const end = parseYmd(rule.date(record))
    if (!end) return { dueDate: null, remain: null, dueMissing: rule.missing }
    return { dueDate: formatYmd(end), remain: daysBetween(today, end), dueMissing: null }
  }

  const base = parseYmd(rule.base(record))
  if (!base) return { dueDate: null, remain: null, dueMissing: rule.missing }
  const due = new Date(base)
  due.setDate(due.getDate() + rule.days)
  return { dueDate: formatYmd(due), remain: daysBetween(today, due), dueMissing: null }
}

function evaluateEntry(item: ChecklistItem, ctx: ChecklistContext, today: Date): ChecklistEntry {
  const done = !item.recurring && Boolean(ctx.record.checklistDone[item.id])
  const due = evaluateDue(item, ctx.record, today)
  const soonDays = item.due?.kind === 'until' ? item.due.soonDays : 7

  let level: ChecklistDueLevel = 'none'
  let dueLabel: string | null = null
  if (done) {
    dueLabel = '완료'
  } else if (due.remain != null) {
    if (item.due?.kind === 'until') {
      level = due.remain < 0 ? 'normal' : due.remain <= soonDays ? 'soon' : 'normal'
      dueLabel = due.remain < 0 ? '기간 만료' : `만료 D-${due.remain}`
    } else {
      level = due.remain < 0 ? 'overdue' : due.remain <= soonDays ? 'soon' : 'normal'
      dueLabel =
        due.remain < 0 ? `${Math.abs(due.remain)}일 경과` : due.remain === 0 ? 'D-day' : `D-${due.remain}`
    }
  }

  return {
    item,
    done,
    dueDate: due.dueDate,
    remain: due.remain,
    level,
    dueLabel,
    dueMissing: done ? null : due.dueMissing,
    note: item.note?.(ctx) ?? null,
  }
}

export type StageChecklistSummary = {
  entries: ChecklistEntry[]
  hiddenCount: number
  doneCount: number
  checkableCount: number
  pendingLocks: ChecklistEntry[]
  urgentCount: number
}

export function summarizeStageChecklist(
  record: WorksRegisterRecord,
  stage: WorksRegisterStageId,
  today: Date = new Date()
): StageChecklistSummary {
  const ctx = buildContext(record)
  const items = WORKS_REGISTER_CHECKLIST.filter((i) => i.stage === stage)
  const applicable = items.filter((i) => i.applies?.(ctx) ?? true)
  const entries = applicable.map((i) => evaluateEntry(i, ctx, today))
  const checkable = entries.filter((e) => !e.item.recurring)
  return {
    entries,
    hiddenCount: items.length - applicable.length,
    doneCount: checkable.filter((e) => e.done).length,
    checkableCount: checkable.length,
    pendingLocks: entries.filter((e) => e.item.lock && !e.done),
    urgentCount: entries.filter((e) => e.level === 'overdue' || e.level === 'soon').length,
  }
}

/** 해당 일자 입력을 막는 미완료 필수 업무 */
export function getPendingLocks(
  record: WorksRegisterRecord,
  target: ChecklistLockTarget
): ChecklistEntry[] {
  const ctx = buildContext(record)
  const today = new Date()
  return WORKS_REGISTER_CHECKLIST.filter((i) => i.lock === target && (i.applies?.(ctx) ?? true))
    .map((i) => evaluateEntry(i, ctx, today))
    .filter((e) => !e.done)
}

export function isLockTargetBlocked(record: WorksRegisterRecord, target: ChecklistLockTarget): boolean {
  const current = String(record.contract[target] ?? '').trim()
  if (current) return false
  return getPendingLocks(record, target).length > 0
}

export type ProjectAlertKind = 'overdue' | 'soon' | 'normal' | 'lock'

export type ProjectAlert = {
  recordId: string
  projectName: string
  stage: WorksRegisterStageId
  task: string
  kind: ProjectAlertKind
  label: string
  remain: number | null
}

/** 잠금 안내 대상 — 직전 단계가 시작된 경우만 */
function isLockRelevant(record: WorksRegisterRecord, target: ChecklistLockTarget): boolean {
  const c = record.contract
  if (String(c[target] ?? '').trim()) return false
  if (target === 'contractDate') return Boolean(c.plannedAmount || c.competition || c.contractor)
  if (target === 'startDate') return Boolean(c.contractDate)
  return Boolean(c.startDate)
}

export function collectProjectAlerts(
  record: WorksRegisterRecord,
  projectName: string,
  today: Date = new Date()
): ProjectAlert[] {
  const ctx = buildContext(record)
  const alerts: ProjectAlert[] = []
  for (const item of WORKS_REGISTER_CHECKLIST) {
    if (!(item.applies?.(ctx) ?? true)) continue
    const e = evaluateEntry(item, ctx, today)
    if (e.done) continue
    if (item.lock && isLockRelevant(record, item.lock)) {
      alerts.push({
        recordId: record.id,
        projectName,
        stage: item.stage,
        task: item.task,
        kind: 'lock',
        label: `${CHECKLIST_LOCK_LABEL[item.lock]} 잠금`,
        remain: null,
      })
      continue
    }
    if (e.remain == null || e.level === 'none') continue
    if (item.due?.kind === 'until' && e.remain < 0) continue
    if (e.level === 'normal' && e.remain > 30) continue
    alerts.push({
      recordId: record.id,
      projectName,
      stage: item.stage,
      task: item.task,
      kind: e.level,
      label: e.dueLabel ?? '',
      remain: e.remain,
    })
  }
  return alerts
}

const ALERT_ORDER: Record<ProjectAlertKind, number> = { overdue: 0, soon: 1, lock: 2, normal: 3 }

export function sortProjectAlerts(alerts: ProjectAlert[]): ProjectAlert[] {
  return [...alerts].sort((a, b) => {
    const k = ALERT_ORDER[a.kind] - ALERT_ORDER[b.kind]
    if (k !== 0) return k
    return (a.remain ?? 0) - (b.remain ?? 0)
  })
}

/** 지정 단계까지 해당 업무를 완료로 표시 (예시 자료용) */
export function markChecklistThrough(
  record: WorksRegisterRecord,
  stage: WorksRegisterStageId
): WorksRegisterRecord {
  const last = CHECKLIST_STAGE_ORDER.indexOf(stage)
  const done: Record<string, boolean> = { ...record.checklistDone }
  for (const item of WORKS_REGISTER_CHECKLIST) {
    if (item.recurring) continue
    if (CHECKLIST_STAGE_ORDER.indexOf(item.stage) <= last) done[item.id] = true
  }
  return { ...record, checklistDone: done }
}
