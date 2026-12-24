/** 공사이력분석 — 구역설정 후 해당구역 이력·통계·보고서 (예시 자료) */

export type ConstructionHistoryZone = {
  method: 'draw' | 'admin'
  /** 행정구역명 또는 그린 구역 요약 */
  label: string
  wkt: string
  areaSqm: number
  /** 행정구역 지정 시 읍·면 키 */
  adminKey?: string
}

export type ConstructionHistoryRow = {
  id: string
  name: string
  location: string
  /** 구역 매칭용 행정키 */
  adminKeys: string[]
  year: string
  startDate: string
  endDate: string
  status: 'planned' | 'inProgress' | 'done'
  statusLabel: string
  budgetWon: number
  contractor: string
  supervisor: string
  workType: string
  lengthM: number
  areaSqm: number
  progressPct: number
  remark: string
}

export type ConstructionHistoryStats = {
  total: number
  planned: number
  inProgress: number
  done: number
  budgetSum: number
  lengthSumM: number
  areaSumSqm: number
  byYear: { year: string; count: number; budgetWon: number }[]
  byWorkType: { workType: string; count: number; budgetWon: number }[]
}

export type ConstructionHistoryReport = {
  title: string
  zoneLabel: string
  createdAt: string
  summaryLines: string[]
  sections: { heading: string; body: string }[]
}

const ADMIN_OPTIONS = [
  '영양읍',
  '입암면',
  '청기면',
  '석보면',
  '일월면',
  '수비면',
] as const

export const CONSTRUCTION_HISTORY_ADMIN_OPTIONS = ADMIN_OPTIONS

const ROWS: ConstructionHistoryRow[] = [
  {
    id: 'ch-1',
    name: '군도 12호선 확포장공사',
    location: '영양읍 서부리 ~ 현리',
    adminKeys: ['영양읍'],
    year: '2025',
    startDate: '2025-04-01',
    endDate: '2026-11-30',
    status: 'inProgress',
    statusLabel: '공사중',
    budgetWon: 2_450_000_000,
    contractor: '경북건설(주)',
    supervisor: '김토목',
    workType: '도로',
    lengthM: 1800,
    areaSqm: 18400,
    progressPct: 62,
    remark: '차로 확폭',
  },
  {
    id: 'ch-2',
    name: '영양읍 서부리 가로등 정비',
    location: '영양읍 서부리',
    adminKeys: ['영양읍'],
    year: '2022',
    startDate: '2022-05-01',
    endDate: '2022-09-30',
    status: 'done',
    statusLabel: '준공',
    budgetWon: 186_000_000,
    contractor: '영양조명전기',
    supervisor: '조명수',
    workType: '전기',
    lengthM: 920,
    areaSqm: 0,
    progressPct: 100,
    remark: '가로등 48기',
  },
  {
    id: 'ch-3',
    name: '입암천 소하천 정비공사',
    location: '입암면 산해리',
    adminKeys: ['입암면'],
    year: '2024',
    startDate: '2024-07-15',
    endDate: '2025-12-20',
    status: 'inProgress',
    statusLabel: '공사중',
    budgetWon: 980_000_000,
    contractor: '동해토건',
    supervisor: '박하천',
    workType: '하천',
    lengthM: 820,
    areaSqm: 6200,
    progressPct: 78,
    remark: '호안블록·교량 접속부',
  },
  {
    id: 'ch-4',
    name: '입암면 농로 정비',
    location: '입암면 산해리',
    adminKeys: ['입암면'],
    year: '2023',
    startDate: '2023-03-01',
    endDate: '2023-10-31',
    status: 'done',
    statusLabel: '준공',
    budgetWon: 240_000_000,
    contractor: '영양종합건설',
    supervisor: '최농로',
    workType: '농로',
    lengthM: 1100,
    areaSqm: 4400,
    progressPct: 100,
    remark: '',
  },
  {
    id: 'ch-5',
    name: '청기면 배수로 설치공사',
    location: '청기면 상청리',
    adminKeys: ['청기면'],
    year: '2023',
    startDate: '2023-03-10',
    endDate: '2023-11-28',
    status: 'done',
    statusLabel: '준공',
    budgetWon: 420_000_000,
    contractor: '영양종합건설',
    supervisor: '이준공',
    workType: '배수',
    lengthM: 1200,
    areaSqm: 2400,
    progressPct: 100,
    remark: 'L형 측구',
  },
  {
    id: 'ch-6',
    name: '청기면 한발대비 관정',
    location: '청기면 상청리',
    adminKeys: ['청기면'],
    year: '2025',
    startDate: '2025-01-20',
    endDate: '2025-06-30',
    status: 'done',
    statusLabel: '준공',
    budgetWon: 142_000_000,
    contractor: '한수개발',
    supervisor: '강한발',
    workType: '용수',
    lengthM: 0,
    areaSqm: 800,
    progressPct: 100,
    remark: '',
  },
  {
    id: 'ch-7',
    name: '석보면 마을안길 포장공사',
    location: '석보면 원리',
    adminKeys: ['석보면'],
    year: '2026',
    startDate: '2026-03-01',
    endDate: '2026-10-31',
    status: 'planned',
    statusLabel: '계획',
    budgetWon: 310_000_000,
    contractor: '미정',
    supervisor: '최계획',
    workType: '도로',
    lengthM: 460,
    areaSqm: 1850,
    progressPct: 0,
    remark: '설계 중',
  },
  {
    id: 'ch-8',
    name: '일월면 농로 포장',
    location: '일월면 용화리',
    adminKeys: ['일월면'],
    year: '2026',
    startDate: '2026-03-15',
    endDate: '2026-10-31',
    status: 'planned',
    statusLabel: '계획',
    budgetWon: 390_000_000,
    contractor: '미정',
    supervisor: '표설계',
    workType: '농로',
    lengthM: 2100,
    areaSqm: 8400,
    progressPct: 0,
    remark: '',
  },
  {
    id: 'ch-9',
    name: '수비면 관정 개발사업',
    location: '수비면 신원리',
    adminKeys: ['수비면'],
    year: '2025',
    startDate: '2025-02-10',
    endDate: '2025-09-30',
    status: 'inProgress',
    statusLabel: '공사중',
    budgetWon: 185_000_000,
    contractor: '한수개발',
    supervisor: '정용수',
    workType: '용수',
    lengthM: 0,
    areaSqm: 600,
    progressPct: 55,
    remark: '농업용 관정 2공',
  },
  {
    id: 'ch-10',
    name: '영양읍 현리 소교량 보수',
    location: '영양읍 현리',
    adminKeys: ['영양읍'],
    year: '2024',
    startDate: '2024-08-01',
    endDate: '2025-02-28',
    status: 'done',
    statusLabel: '준공',
    budgetWon: 268_000_000,
    contractor: '동해토건',
    supervisor: '심교량',
    workType: '교량',
    lengthM: 42,
    areaSqm: 320,
    progressPct: 100,
    remark: '',
  },
]

export function formatWon(n: number): string {
  if (!Number.isFinite(n) || n <= 0) return '—'
  return `${n.toLocaleString('ko-KR')}원`
}

/** 표·카드용 짧은 금액 (한 줄 유지) */
export function formatWonCompact(n: number): string {
  if (!Number.isFinite(n) || n <= 0) return '—'
  if (n >= 100_000_000) {
    const eok = n / 100_000_000
    const s = Number.isInteger(eok) ? String(eok) : eok.toFixed(1).replace(/\.0$/, '')
    return `${s}억`
  }
  if (n >= 10_000) {
    return `${Math.round(n / 10_000).toLocaleString('ko-KR')}만`
  }
  return `${n.toLocaleString('ko-KR')}원`
}

export function formatAreaSqmLabel(areaSqm: number): string {
  if (!Number.isFinite(areaSqm) || areaSqm <= 0) return '—'
  return `약 ${Math.round(areaSqm).toLocaleString('ko-KR')}㎡`
}

/** 구역에 해당하는 공사 이력 (예시: 행정키·그린 구역은 면적 구간으로 매칭) */
export function queryHistoryByZone(zone: ConstructionHistoryZone | null): ConstructionHistoryRow[] {
  if (!zone) return []
  if (zone.method === 'admin' && zone.adminKey) {
    return ROWS.filter((r) => r.adminKeys.includes(zone.adminKey!))
  }
  // 지도 그린 구역 — 실공간 교차 전, 면적 규모에 따라 인접 다수 행정구역 예시 매칭
  const keys =
    zone.areaSqm >= 5_000_000
      ? [...ADMIN_OPTIONS]
      : zone.areaSqm >= 1_000_000
        ? (['영양읍', '입암면', '청기면'] as string[])
        : (['영양읍', '입암면'] as string[])
  return ROWS.filter((r) => r.adminKeys.some((k) => keys.includes(k)))
}

export function buildStats(rows: ConstructionHistoryRow[]): ConstructionHistoryStats {
  const byYearMap = new Map<string, { count: number; budgetWon: number }>()
  const byTypeMap = new Map<string, { count: number; budgetWon: number }>()
  for (const r of rows) {
    const y = byYearMap.get(r.year) ?? { count: 0, budgetWon: 0 }
    y.count += 1
    y.budgetWon += r.budgetWon
    byYearMap.set(r.year, y)
    const t = byTypeMap.get(r.workType) ?? { count: 0, budgetWon: 0 }
    t.count += 1
    t.budgetWon += r.budgetWon
    byTypeMap.set(r.workType, t)
  }
  return {
    total: rows.length,
    planned: rows.filter((r) => r.status === 'planned').length,
    inProgress: rows.filter((r) => r.status === 'inProgress').length,
    done: rows.filter((r) => r.status === 'done').length,
    budgetSum: rows.reduce((s, r) => s + r.budgetWon, 0),
    lengthSumM: rows.reduce((s, r) => s + r.lengthM, 0),
    areaSumSqm: rows.reduce((s, r) => s + r.areaSqm, 0),
    byYear: [...byYearMap.entries()]
      .map(([year, v]) => ({ year, ...v }))
      .sort((a, b) => b.year.localeCompare(a.year)),
    byWorkType: [...byTypeMap.entries()]
      .map(([workType, v]) => ({ workType, ...v }))
      .sort((a, b) => b.budgetWon - a.budgetWon),
  }
}

export function buildReports(
  zone: ConstructionHistoryZone,
  rows: ConstructionHistoryRow[],
  stats: ConstructionHistoryStats
): ConstructionHistoryReport[] {
  const today = new Date()
  const createdAt = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`
  const historyLines = rows.length
    ? rows.map(
        (r, i) =>
          `${i + 1}. ${r.name} (${r.statusLabel}) · ${formatWon(r.budgetWon)} · ${r.startDate}~${r.endDate}`
      )
    : ['해당 구역에 조회된 공사이력이 없습니다.']

  return [
    {
      title: '구역 공사이력 현황보고서',
      zoneLabel: zone.label,
      createdAt,
      summaryLines: [
        `분석구역: ${zone.label}`,
        `조회건수: ${stats.total}건 (계획 ${stats.planned} · 공사중 ${stats.inProgress} · 준공 ${stats.done})`,
        `사업비 합계: ${formatWon(stats.budgetSum)}`,
      ],
      sections: [
        { heading: '1. 구역 개요', body: `구역설정 방식: ${zone.method === 'draw' ? '지도 그리기' : '행정구역'}\n면적: ${formatAreaSqmLabel(zone.areaSqm)}` },
        { heading: '2. 공사 이력 목록', body: historyLines.join('\n') },
        {
          heading: '3. 종합',
          body: `해당 구역 공사 연장은 약 ${stats.lengthSumM.toLocaleString('ko-KR')}m, 공사 면적은 약 ${stats.areaSumSqm.toLocaleString('ko-KR')}㎡입니다.`,
        },
      ],
    },
    {
      title: '구역 공사 통계보고서',
      zoneLabel: zone.label,
      createdAt,
      summaryLines: [
        `연도별 ${stats.byYear.length}개 구간 · 공종별 ${stats.byWorkType.length}개 구분`,
        `사업비 합계: ${formatWon(stats.budgetSum)}`,
      ],
      sections: [
        {
          heading: '1. 연도별 통계',
          body:
            stats.byYear.length === 0
              ? '자료 없음'
              : stats.byYear
                  .map((y) => `${y.year}년: ${y.count}건 · ${formatWon(y.budgetWon)}`)
                  .join('\n'),
        },
        {
          heading: '2. 공종별 통계',
          body:
            stats.byWorkType.length === 0
              ? '자료 없음'
              : stats.byWorkType
                  .map((t) => `${t.workType}: ${t.count}건 · ${formatWon(t.budgetWon)}`)
                  .join('\n'),
        },
        {
          heading: '3. 진행 상태',
          body: `계획 ${stats.planned}건 / 공사중 ${stats.inProgress}건 / 준공 ${stats.done}건`,
        },
      ],
    },
  ]
}
