/**
 * 보고서 V2 지점 집계표·목록 — odorAdminV2 공통 측정지점(19곳)만 사용 (목업 수치).
 * V1 목업의 가상 지점(A-07 시장앞 등) 대신 쓴다. 수치는 sensorKey 로 고정 생성해 매번 같다.
 */
import {
  getOdorV2Stations,
  type OdorV2Station,
} from '@/app/(pages)/(index)/odorPhV2/odorPhDashboardMock'
import type {
  ReportStatCard,
  ReportTableRow,
} from '@/app/(pages)/(index)/odorPh/reportView/odorReportViewMock'

/** sensorKey 기반 0~1 고정 난수 (같은 지점은 항상 같은 값) */
function seeded(key: number, salt: number): number {
  const x = Math.sin(key * 12.9898 + salt * 78.233) * 43758.5453
  return x - Math.floor(x)
}

function pad2(n: number): string {
  return String(n).padStart(2, '0')
}

/** 11-23 09:12 형식 목업 시각 */
function mockLastAt(key: number, salt: number): string {
  const day = 17 + Math.floor(seeded(key, salt) * 7)
  const hh = Math.floor(seeded(key, salt + 1) * 24)
  const mm = Math.floor(seeded(key, salt + 2) * 60)
  return `11-${pad2(day)} ${pad2(hh)}:${pad2(mm)}`
}

/** 지점 표시명 — 관제 지점과 같은 한글명 */
function stationLabel(s: OdorV2Station): string {
  return s.sensorKorNm
}

/** 지점명 가나다순 (숫자는 자연 정렬 — '영일대 #1' < '영일대 #4') */
function byStationName(a: { station: string }, b: { station: string }): number {
  return a.station.localeCompare(b.station, 'ko', { numeric: true })
}

/** 저감장치 가동 집계 — 공통 측정지점 전체(19곳), 지점명 가나다순 */
export function buildAbatementStationRows(): ReportTableRow[] {
  return getOdorV2Stations()
    .map((s) => {
      const runs = 20 + Math.round(seeded(s.sensorKey, 1) * 70)
      const avgMin = 25 + Math.round(seeded(s.sensorKey, 2) * 30)
      return {
        station: stationLabel(s),
        emd: s.emdNm,
        runs,
        avgMin,
        totalMin: `${Math.round((runs * avgMin) / 60)}h`,
        lastAt: mockLastAt(s.sensorKey, 3),
      }
    })
    .sort(byStationName)
}

type AlertStationRow = {
  station: string
  count: number
  avgPpm: number
  maxPpm: number
  avgRecover: string
  lastAt: string
}

function buildAlertStationRowsFull(): AlertStationRow[] {
  return getOdorV2Stations()
    .map((s) => {
      const avgPpm = Math.round((3 + seeded(s.sensorKey, 11) * 3) * 10) / 10
      return {
        station: stationLabel(s),
        count: 8 + Math.round(seeded(s.sensorKey, 10) * 42),
        avgPpm,
        maxPpm: Math.round((avgPpm + 1.5 + seeded(s.sensorKey, 12) * 3) * 10) / 10,
        avgRecover: `${15 + Math.round(seeded(s.sensorKey, 13) * 25)}분`,
        lastAt: mockLastAt(s.sensorKey, 14),
      }
    })
    .sort(byStationName)
}

/** 경보 발생 집계 — 공통 측정지점 전체(19곳), 지점명 가나다순 */
export function buildAlertStationRows(): ReportTableRow[] {
  return buildAlertStationRowsFull()
}

/** 경보 카드 중 '최다 발생 지점'을 발생 건수 1위 지점으로 교체 (표 정렬과 무관) */
export function withTopAlertStationCard(cards: ReportStatCard[]): ReportStatCard[] {
  const top = buildAlertStationRowsFull().reduce<AlertStationRow | null>(
    (best, r) => (best == null || r.count > best.count ? r : best),
    null
  )
  if (!top) return cards
  return cards.map((c) => (c.key === 'top' ? { ...c, value: top.station, sub: '' } : c))
}

/** 현장 조사 목록 — 지점 열만 공통 측정지점으로 교체 (나머지 열은 원본 유지) */
export function withActionStations(rows: ReportTableRow[]): ReportTableRow[] {
  const stations = getOdorV2Stations()
  if (stations.length === 0) return rows
  return rows.map((r, i) => {
    /* 지점이 겹치지 않게 일정 간격으로 고른다 */
    const s = stations[(i * 4 + 4) % stations.length]!
    return { ...r, station: stationLabel(s) }
  })
}
