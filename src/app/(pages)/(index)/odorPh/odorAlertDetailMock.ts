import type { OdorAlertItem, OdorGrade } from '@/app/(pages)/(index)/odorPh/odorPhDashboardMock'

export type TrendRange = '24h' | 'week' | 'month'

export type TrendPoint = {
  label: string
  ppm: number
  /** 저감설비 가동 여부 (해당 시점) */
  running: boolean
}

export type MaintenanceRow = {
  id: string
  /** 일자 (YYYY-MM-DD) */
  date: string
  /** 구분 */
  category: string
  /** 점검자 */
  inspector: string
  /** 내용 */
  content: string
}

/** 환경부 표7 스타일 — 정상·주의·경보 ppm 구간 */
export type PpmZoneBounds = {
  /** 정상 상한 */
  normalMax: number
  /** 주의 상한 (= 경보 시작) */
  cautionMax: number
  /** 차트 y/x 최대 */
  chartMax: number
}

export type OdorAlertDetailMock = {
  alert: OdorAlertItem
  zones: PpmZoneBounds
  abatement: {
    running: boolean
    thresholdPpm: number
  }
  device: {
    sensorKorNm: string
    sensorNm: string
    agency: string
    emdNm: string
    model: string
    /** 기기 종류 */
    kind: string
    /** 전원 상태 */
    power: '정상' | '이상'
    /** 고장 여부 */
    fault: boolean
    /** 상태 측정 시각 (ISO) */
    measuredAt: string
    /** 현재 수집주기 (분) */
    collectCycleMin: number
    /** 기기 분류 (시안 P13) */
    deviceClass: string
    /** 최근 점검일 YYYY-MM-DD */
    lastInspectionDate: string
  }
  comm: {
    /** 장치 통신상태 — 정상 / 지연 / 두절 */
    status: '정상' | '지연' | '두절'
    /** @deprecated status 사용 — 두절이 아니면 true */
    online: boolean
    rate: number
    /** 현장~서버 통신 경로 */
    path: string
    /** 통신 안내(목업) */
    statusNote: string
  }
  trends: Record<TrendRange, TrendPoint[]>
  maintenance: MaintenanceRow[]
}

/**
 * 하수도 악취관리 등급기준 (하수관로 악취관리지침, 환경부 2020) — 하수관로 내 공기 중 H₂S 농도(ppm)
 * 1등급 1 이하 · 2등급 3 이하 · 3등급 5 이하 · 4등급 10 이하 · 5등급 10 초과
 * 화면 구분: 1·2=정상, 3=주의, 4·5=경보
 *
 * 5등급은 기준상 상한이 없다. [5] 값은 그래프 축·등급 막대·목업 생성용 «표시 상한»일 뿐이며,
 * 등급 판정(ppmToOdorGrade)은 10 초과를 모두 5등급으로 본다.
 */
export const GRADE_MAX_PPM: Record<OdorGrade, number> = {
  1: 1,
  2: 3,
  3: 5,
  4: 10,
  5: 15,
}

/** ppm → 악취등급 (구간 상한 기준) */
export function ppmToOdorGrade(ppm: number): OdorGrade {
  if (ppm <= GRADE_MAX_PPM[1]) return 1
  if (ppm <= GRADE_MAX_PPM[2]) return 2
  if (ppm <= GRADE_MAX_PPM[3]) return 3
  if (ppm <= GRADE_MAX_PPM[4]) return 4
  return 5
}

export const DEFAULT_PPM_ZONES: PpmZoneBounds = {
  normalMax: GRADE_MAX_PPM[2],
  cautionMax: GRADE_MAX_PPM[3],
  chartMax: GRADE_MAX_PPM[5],
}

function hashSeed(id: string): number {
  let h = 0
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0
  return h || 1
}

function mulberry32(seed: number) {
  let t = seed >>> 0
  return () => {
    t = (t + 0x6d2b79f5) >>> 0
    let r = Math.imul(t ^ (t >>> 15), 1 | t)
    r ^= r + Math.imul(r ^ (r >>> 7), 61 | r)
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296
  }
}

function buildSeries(
  rand: () => number,
  basePpm: number,
  thresholdPpm: number,
  count: number,
  labelAt: (i: number) => string
): TrendPoint[] {
  const out: TrendPoint[] = []
  let v = basePpm
  let running = basePpm >= thresholdPpm
  for (let i = 0; i < count; i++) {
    v = Math.max(0.2, Math.min(12, v + (rand() - 0.48) * 1.2))
    if (v >= thresholdPpm) running = true
    else if (v < thresholdPpm * 0.85) running = false
    out.push({
      label: labelAt(i),
      ppm: Math.round(v * 10) / 10,
      running,
    })
  }
  return out
}

/** 경보 행 기준 상세 목업 */
export function buildOdorAlertDetailMock(alert: OdorAlertItem): OdorAlertDetailMock {
  const rand = mulberry32(hashSeed(alert.id))
  const thresholdPpm = Math.round((2.5 + rand() * 2.5) * 10) / 10
  const seededRate = Math.round((78 + rand() * 20) * 10) / 10
  const commStatus: OdorAlertDetailMock['comm']['status'] =
    alert.commStatus ??
    (seededRate >= 90 ? '정상' : seededRate >= 80 ? '지연' : '두절')
  /** 지정된 상태와 모순되지 않도록 통신율 구간 보정 */
  const rate = alert.commStatus
    ? commStatus === '정상'
      ? Math.max(90, seededRate)
      : commStatus === '지연'
        ? Math.min(89.9, Math.max(80, seededRate))
        : Math.min(79.9, seededRate)
    : seededRate
  const online = commStatus !== '두절'
  const zones = DEFAULT_PPM_ZONES

  const pad = (n: number) => String(n).padStart(2, '0')
  const trends24h = buildSeries(rand, alert.ppm, thresholdPpm, 24, (i) => `${pad(i)}:00`)
  const trendsWeek = buildSeries(rand, alert.ppm, thresholdPpm, 7, (i) => {
    const d = new Date()
    d.setDate(d.getDate() - (6 - i))
    return `${d.getMonth() + 1}/${d.getDate()}`
  })
  const trendsMonth = buildSeries(rand, alert.ppm, thresholdPpm, 30, (i) => {
    const d = new Date()
    d.setDate(d.getDate() - (29 - i))
    return `${d.getMonth() + 1}/${d.getDate()}`
  })

  const inspectors = ['김점검', '이현장', '박설비', '최통신']
  const categories = ['정기점검', '교정', '수리', '교체', '청소']
  const maintenanceSeeds: Array<{ date: string; category: string; content: string }> = [
    { date: '2026-11-10', category: '교정', content: '센서 교정 및 필터 교체' },
    { date: '2026-10-22', category: '정기점검', content: '통신 모듈 점검' },
    { date: '2026-09-05', category: '정기점검', content: '저감설비 정기 점검' },
    { date: '2026-08-18', category: '교체', content: '펌웨어 업데이트' },
    { date: '2026-07-29', category: '수리', content: '전원부 이상 점검' },
    { date: '2026-06-12', category: '교정', content: '현장 교정 작업' },
    { date: '2026-05-03', category: '청소', content: '하우징 청소 및 방수 점검' },
    { date: '2026-04-17', category: '교체', content: '안테나·통신 케이블 교체' },
    { date: '2026-03-08', category: '청소', content: '저감설비 노즐 청소' },
    { date: '2026-02-21', category: '정기점검', content: '연간 정기 유지보수' },
  ]
  const maintenance: MaintenanceRow[] = maintenanceSeeds.map((row, i) => ({
    id: `${alert.id}-m${i + 1}`,
    date: row.date,
    category: row.category || categories[i % categories.length],
    inspector: inspectors[i % inspectors.length],
    content: row.content,
  }))
  const deviceClasses = [
    'A · 맨홀 내부 설치형',
    'B · 맨홀 외부 설치형',
    'C · 지상 설치형',
  ] as const

  return {
    alert,
    zones,
    abatement: {
      running: alert.abatementRunning,
      thresholdPpm,
    },
    device: {
      sensorKorNm: alert.sensorKorNm,
      sensorNm: alert.sensorNm,
      agency: alert.agency,
      emdNm: alert.emdNm,
      model: alert.agency === '디오솔류션' ? 'ODOR-D200' : 'ODOR-G100',
      kind: alert.agency === '디오솔류션' ? '복합악취센서' : '황화수소센서',
      power: rand() > 0.12 ? '정상' : '이상',
      fault: rand() > 0.9,
      measuredAt: alert.occurredAt || new Date().toISOString(),
      collectCycleMin: ([5, 10, 15] as const)[Math.floor(rand() * 3)],
      deviceClass: deviceClasses[Math.floor(rand() * deviceClasses.length)],
      lastInspectionDate: maintenance[0]?.date ?? '—',
    },
    comm: {
      status: commStatus,
      online,
      rate,
      path: 'LoRa → Gateway → LTE-M → TM/TC',
      statusNote: '서버~통신 경보 상태 보기',
    },
    trends: {
      '24h': trends24h,
      week: trendsWeek,
      month: trendsMonth,
    },
    maintenance,
  }
}
