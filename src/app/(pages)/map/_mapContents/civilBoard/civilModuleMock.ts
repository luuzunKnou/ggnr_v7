/** 토목공사 지원 메뉴 — 기능구조 상세기능에 맞춘 예시 자료 */

import type { CivilBoardSerEng } from './civilBoardBinding'

export type CivilDemandRow = {
  id: string
  name: string
  source: string
  location: string
  lifecycle: string
  status: string
  receivedAt: string
  evidence: string
  analysis: string
}

export type CivilBudgetRow = {
  id: string
  year: string
  account: string
  projectName: string
  planned: string
  executed: string
  remain: string
  eHojoNo: string
  status: string
}

export type CivilUnitPriceRow = {
  id: string
  category: string
  name: string
  unit: string
  rate: string
  labor: string
  material: string
  appliedFrom: string
  remark: string
}

export type CivilFacilityRow = {
  id: string
  name: string
  class: string
  linkedProject: string
  surveyResult: string
  legalGrade: string
  nextInspect: string
  inspectType: string
  status: string
}

export type CivilInspectHistory = {
  id: string
  facilityId: string
  type: string
  date: string
  result: string
  inspector: string
  remark: string
}

export type CivilHandoverRow = {
  id: string
  fromUser: string
  toUser: string
  saeolId: string
  scope: string
  projectCount: number
  startedAt: string
  finishedAt: string
  status: string
  checklist: string
}

export type CivilIssueRow = {
  id: string
  kind: '기한' | '중복·인접' | '설계변경' | '감사·평가'
  projectName: string
  title: string
  due: string
  level: '긴급' | '주의' | '안내'
  status: string
  owner: string
}

export type CivilManualRow = {
  id: string
  task: string
  workType: string
  procedure: string
  scale: string
  title: string
  summary: string
}

const DEMAND: CivilDemandRow[] = [
  {
    id: 'dem-1',
    name: '서부리 마을안길 포장',
    source: '민원',
    location: '영양읍 서부리',
    lifecycle: '수요→설계검토',
    status: '사업화',
    receivedAt: '2025-11-02',
    evidence: '민원접수번호 2025-민원-441, 현장사진 3매',
    analysis: '통행불편 반복. 인접 «군도 12호선»과 중복 없음. 발주관리 후보 등록 가능',
  },
  {
    id: 'dem-2',
    name: '입암천 호안 정비',
    source: '부서제안',
    location: '입암면 산해리',
    lifecycle: '수요조사',
    status: '조사중',
    receivedAt: '2026-01-15',
    evidence: '침수피해 대장 2024·2025, 하천기본계획 절취',
    analysis: '홍수피해 반복. 기 추진 «입암천 정비»와 구간 일부 중첩 → 범위 조정 필요',
  },
  {
    id: 'dem-3',
    name: '수비면 배수로 신설',
    source: '주민숙원',
    location: '수비면 신원리',
    lifecycle: '접수',
    status: '보류',
    receivedAt: '2025-08-20',
    evidence: '이장 건의서, 측량약도',
    analysis: '예산 부족. 차년도 수요조사 재상정',
  },
]

const BUDGET: CivilBudgetRow[] = [
  {
    id: 'bud-1',
    year: '2026',
    account: '보통회계-토목',
    projectName: '(총괄) 토목사업',
    planned: '12,800,000,000',
    executed: '4,210,000,000',
    remain: '8,590,000,000',
    eHojoNo: 'EH-2026-T-001',
    status: '집행중',
  },
  {
    id: 'bud-2',
    year: '2026',
    account: '보통회계-도로',
    projectName: '군도 12호선 확포장',
    planned: '2,450,000,000',
    executed: '857,000,000',
    remain: '1,593,000,000',
    eHojoNo: 'EH-2026-RD-118',
    status: '기성35%',
  },
  {
    id: 'bud-3',
    year: '2026',
    account: '특별회계-마을',
    projectName: '마을안길 포장 일괄',
    planned: '820,000,000',
    executed: '0',
    remain: '820,000,000',
    eHojoNo: 'EH-2026-VL-044',
    status: '미착수',
  },
  {
    id: 'bud-4',
    year: '2025',
    account: '보통회계-하천',
    projectName: '입암천 소하천 정비',
    planned: '980,000,000',
    executed: '980,000,000',
    remain: '0',
    eHojoNo: 'EH-2025-RV-032',
    status: '집행완료',
  },
]

const UNIT_PRICE: CivilUnitPriceRow[] = [
  {
    id: 'up-1',
    category: '제비율',
    name: '간접노무비',
    unit: '%',
    rate: '5.5',
    labor: '—',
    material: '—',
    appliedFrom: '2026-01-01',
    remark: '토목 일반',
  },
  {
    id: 'up-2',
    category: '제비율',
    name: '산재보험료',
    unit: '%',
    rate: '3.8',
    labor: '—',
    material: '—',
    appliedFrom: '2026-01-01',
    remark: '법정비용 계상',
  },
  {
    id: 'up-3',
    category: '일위대가',
    name: '아스콘 포장(표층)',
    unit: '㎡',
    rate: '28,400',
    labor: '6,200',
    material: '18,500',
    appliedFrom: '2026-01-01',
    remark: '장비비 포함',
  },
  {
    id: 'up-4',
    category: '일위대가',
    name: '터파기(보통토)',
    unit: '㎥',
    rate: '4,850',
    labor: '2,100',
    material: '—',
    appliedFrom: '2026-01-01',
    remark: '',
  },
  {
    id: 'up-5',
    category: '노임',
    name: '보통인부',
    unit: '인·일',
    rate: '152,000',
    labor: '152,000',
    material: '—',
    appliedFrom: '2026-01-01',
    remark: '고시 연동(예시)',
  },
  {
    id: 'up-6',
    category: '자재',
    name: '레미콘 25-24-150',
    unit: '㎥',
    rate: '98,000',
    labor: '—',
    material: '98,000',
    appliedFrom: '2026-03-01',
    remark: '',
  },
]

const FACILITY: CivilFacilityRow[] = [
  {
    id: 'fac-1',
    name: '군도 12호선',
    class: '1종',
    linkedProject: '군도 12호선 확포장공사',
    surveyResult: '상태 B',
    legalGrade: '안전등급 B',
    nextInspect: '2026-11-15',
    inspectType: '정기점검',
    status: '관리중',
  },
  {
    id: 'fac-2',
    name: '입암천 호안',
    class: '2종',
    linkedProject: '입암천 소하천 정비공사',
    surveyResult: '상태 C',
    legalGrade: '안전등급 C',
    nextInspect: '2026-10-20',
    inspectType: '정밀안전진단',
    status: '점검중',
  },
  {
    id: 'fac-3',
    name: '청기 배수로',
    class: '3종',
    linkedProject: '청기면 배수로 설치공사',
    surveyResult: '상태 A',
    legalGrade: '해당없음',
    nextInspect: '2027-03-01',
    inspectType: '정기점검',
    status: '양호',
  },
]

const INSPECT: CivilInspectHistory[] = [
  {
    id: 'ins-1',
    facilityId: 'fac-1',
    type: '정기점검',
    date: '2025-11-10',
    result: '양호(B)',
    inspector: '시설안전팀',
    remark: '',
  },
  {
    id: 'ins-2',
    facilityId: 'fac-1',
    type: '긴급점검',
    date: '2025-07-02',
    result: '이상없음',
    inspector: '시설안전팀',
    remark: '집중호우 후',
  },
  {
    id: 'ins-3',
    facilityId: 'fac-2',
    type: '정밀안전진단',
    date: '2026-09-01',
    result: '진행중',
    inspector: '○○진단',
    remark: '',
  },
  {
    id: 'ins-4',
    facilityId: 'fac-3',
    type: '현장점검',
    date: '2026-03-12',
    result: '양호',
    inspector: '청기면',
    remark: '',
  },
]

const HANDOVER: CivilHandoverRow[] = [
  {
    id: 'ho-1',
    fromUser: '김토목',
    toUser: '이건설',
    saeolId: 'SAEOL-10234',
    scope: '발주관리 전체 · 진행중 사업',
    projectCount: 8,
    startedAt: '2026-02-01',
    finishedAt: '2026-02-03',
    status: '완료',
    checklist: '사업목록·기한알림·첨부 인수 확인',
  },
  {
    id: 'ho-2',
    fromUser: '박하천',
    toUser: '최감독',
    saeolId: 'SAEOL-10881',
    scope: '시공감독 · 착공중 3건',
    projectCount: 3,
    startedAt: '2026-10-10',
    finishedAt: '',
    status: '진행',
    checklist: '감독일지·현장사진·중지이력 인계 중',
  },
]

const ISSUES: CivilIssueRow[] = [
  {
    id: 'iss-1',
    kind: '기한',
    projectName: '저리 소교량 설치공사',
    title: '건설공사대장 통보 D-4',
    due: '2026-10-24',
    level: '긴급',
    status: '미조치',
    owner: '발주담당',
  },
  {
    id: 'iss-2',
    kind: '기한',
    projectName: '병옥리 마을안길 포장',
    title: '준공검사 기한 경과',
    due: '2026-10-15',
    level: '긴급',
    status: '조치중',
    owner: '감독관',
  },
  {
    id: 'iss-3',
    kind: '중복·인접',
    projectName: '입암천 호안 정비(수요)',
    title: '기추진 정비공사와 구간 중첩',
    due: '2026-10-30',
    level: '주의',
    status: '미조치',
    owner: '수요조사',
  },
  {
    id: 'iss-4',
    kind: '설계변경',
    projectName: '중삼의 소교량 재가설',
    title: '1차 변경 증액 재심사 대상',
    due: '2026-11-05',
    level: '주의',
    status: '심의대기',
    owner: '계약심사',
  },
  {
    id: 'iss-5',
    kind: '감사·평가',
    projectName: '대천리 마을안길',
    title: '일상감사 일정 도래',
    due: '2026-10-28',
    level: '안내',
    status: '예정',
    owner: '감사담당',
  },
]

const MANUAL: CivilManualRow[] = [
  {
    id: 'man-1',
    task: '사업설계',
    workType: '도로',
    procedure: '입지·보상',
    scale: '전체',
    title: '사유지 편입 시 토지보상 절차',
    summary: '협의·계약 → 불성립 시 재결(사업인정 후 1년). 보상내역 대장과 연계',
  },
  {
    id: 'man-2',
    task: '발주',
    workType: '토목일반',
    procedure: '계약방법',
    scale: '추정가격 기준',
    title: '수의계약 한도 안내',
    summary: '종합 4억 / 전문 2억 / 기타 1.6억. 초과 시 경쟁입찰',
  },
  {
    id: 'man-3',
    task: '착공준비',
    workType: '1·2종 시설',
    procedure: '안전',
    scale: '지하 10m 이상 포함',
    title: '안전관리계획서 승인',
    summary: '착공 전 승인. 미완료 시 착공일 입력 잠금',
  },
  {
    id: 'man-4',
    task: '시공',
    workType: '하도급',
    procedure: '대금',
    scale: '전체',
    title: '하도급대금 지급 기한',
    summary: '기성금 수령 후 15일 이내. 통보·지급보증은 계약 후 30일',
  },
  {
    id: 'man-5',
    task: '준공',
    workType: '1·2종',
    procedure: '시설등록',
    scale: '준공 전',
    title: 'FMS 시설물 등록',
    summary: '준공 전 등록. 이후 관리현황으로 이관',
  },
  {
    id: 'man-6',
    task: '하자보수',
    workType: '공종별',
    procedure: '담보기간',
    scale: '5~10년',
    title: '하자담보책임기간 관리',
    summary: '준공일 기준 공종별 기간. 만료 전 점검 알림',
  },
]

export function getCivilDemandRows() {
  return DEMAND
}
export function getCivilBudgetRows() {
  return BUDGET
}
export function getCivilUnitPriceRows() {
  return UNIT_PRICE
}
export function getCivilFacilityRows() {
  return FACILITY
}
export function getCivilInspectHistory(facilityId?: string) {
  return facilityId ? INSPECT.filter((i) => i.facilityId === facilityId) : INSPECT
}
export function getCivilHandoverRows() {
  return HANDOVER
}
export function getCivilIssueRows() {
  return ISSUES
}
export function getCivilManualRows() {
  return MANUAL
}

export function formatWon(raw: string): string {
  const n = Number(String(raw).replace(/[^\d]/g, ''))
  return Number.isFinite(n) ? n.toLocaleString('ko-KR') : raw
}

export function filterByKeyword<T extends object>(rows: T[], keyword: string, fields: (keyof T)[]): T[] {
  const q = keyword.trim().toLowerCase()
  if (!q) return rows
  return rows.filter((r) => fields.some((f) => String(r[f] ?? '').toLowerCase().includes(q)))
}

/** 모듈 패널이 다루는 메뉴인지 */
export function isCivilModuleSerEng(
  serEng: CivilBoardSerEng
): serEng is Exclude<CivilBoardSerEng, 'civilDashboard' | 'civilManual'> {
  return serEng !== 'civilDashboard' && serEng !== 'civilManual'
}
