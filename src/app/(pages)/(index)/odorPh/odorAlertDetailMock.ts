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

/** 업체별 작업자 (유지관리는 업체가 수행) */
const MAINT_WORKERS: Record<string, readonly string[]> = {
  가람환경기술: ['김현우', '이준호', '박서진'],
  디오솔류션: ['최민석', '정다은'],
  삼도환경: ['한승우', '오세영', '윤재훈'],
}
const MAINT_WORKERS_DEFAULT = ['업체 담당자'] as const

/** 구분별 작업 내용 후보 */
const MAINT_CONTENTS: Record<string, readonly string[]> = {
  정기점검: [
    '월간 정기 점검 — 센서·전원·통신 상태 이상 없음',
    '분기 정기 점검 — 측정값 편차 확인, 기준 범위 내',
    '저감설비 정기 점검 — 분사 노즐·펌프 동작 확인',
    '연간 정기 유지보수 — 소모품 일괄 교체',
  ],
  교정: [
    '황화수소 센서 영점·스팬 교정',
    '표준가스 사용 현장 교정 (편차 보정)',
    '센서 교정 및 필터 교체',
  ],
  수리: [
    '전원부 이상으로 SMPS 교체',
    '통신 두절 — LoRa 모듈 재설정 후 복구',
    '저감설비 펌프 누수 수리',
    '함체 침수 흔적 — 커넥터 교체 및 방수 보강',
  ],
  교체: [
    '센서 모듈 교체 (수명 도래)',
    '안테나·통신 케이블 교체',
    '저감설비 약액 필터 교체',
    '펌웨어 업데이트',
  ],
  청소: [
    '하우징 내부 청소 및 방수 점검',
    '저감설비 노즐 막힘 청소',
    '흡입구 이물질 제거',
  ],
}
const MAINT_CATEGORIES = Object.keys(MAINT_CONTENTS)

/**
 * 유지관리 이력 목업 — 업체가 보내온 데이터라고 가정.
 * 같은 측정지점이면 관제 지점·경보 목록 어디서 열어도 같은 이력이 나오도록 지점명으로 시드한다.
 * 약 1/5 지점은 이력이 없다(업체 미제공).
 */
function buildMaintenanceMock(alert: OdorAlertItem): MaintenanceRow[] {
  const stationKey = (alert.sensorKorNm || alert.sensorNm || alert.id).trim()
  const rand = mulberry32(hashSeed(`maint:${stationKey}`))
  if (rand() < 0.2) return []

  const workers = MAINT_WORKERS[(alert.agency ?? '').trim()] ?? MAINT_WORKERS_DEFAULT
  const count = 3 + Math.floor(rand() * 10) // 3~12건
  /* 가장 최근 작업: 2026-11-28 기준 0~20일 전, 이후 간격 10~45일 */
  const d = new Date(2026, 10, 28)
  d.setDate(d.getDate() - Math.floor(rand() * 21))
  const pad = (n: number) => String(n).padStart(2, '0')
  const rows: MaintenanceRow[] = []
  for (let i = 0; i < count; i++) {
    /* 정기점검이 가장 잦게 */
    const category =
      rand() < 0.4 ? '정기점검' : MAINT_CATEGORIES[Math.floor(rand() * MAINT_CATEGORIES.length)]!
    const contents = MAINT_CONTENTS[category]!
    rows.push({
      id: `${stationKey}-m${i + 1}`,
      date: `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`,
      category,
      inspector: workers[Math.floor(rand() * workers.length)]!,
      content: contents[Math.floor(rand() * contents.length)]!,
    })
    d.setDate(d.getDate() - (10 + Math.floor(rand() * 36)))
  }
  return rows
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

  const maintenance = buildMaintenanceMock(alert)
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
