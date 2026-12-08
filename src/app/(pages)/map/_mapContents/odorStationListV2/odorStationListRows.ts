import {
  gradeToStatus,
  mockPointCommStatus,
  type OdorAlertItem,
  type OdorCommStatus,
  type OdorGrade,
  type OdorGradePointMock,
  type OdorGradeStatus,
} from '@/app/(pages)/(index)/odorPhV2/odorPhDashboardMock'
import { GRADE_MAX_PPM } from '@/app/(pages)/(index)/odorPhV2/odorAlertDetailMock'
import type { OdorSensorListItem } from '@/service/odorSensorService'

export type OdorStationRow = {
  id: string
  sensorKey: number
  sensorKorNm: string
  sensorNm: string
  /** 표시용 설비 ID — 예: GRM-001 */
  facilityId: string
  agency: string
  emdNm: string
  lon: number
  lat: number
  grade: OdorGrade
  status: OdorGradeStatus
  ppm: number
  abatementRunning: boolean
  /** 통신 3상태 — 통합 현황·관제 목록 공통 */
  comm: OdorCommStatus
  /** 두절이 아니면 true */
  online: boolean
  /** 측정 시각(ISO) — 목록·지도 팝업·상세 모달 공통 */
  measuredAt: string
}

/** 업체별 설비 ID 영문 접두 (RDC-001 형태) */
const AGENCY_FACILITY_PREFIX: Record<string, string> = {
  가람환경기술: 'GRM',
  디오솔류션: 'DIO',
  삼도환경: 'SAM',
}

/**
 * 설비 ID — `{업체접두}-{번호3자리}`
 * 번호는 sensorNm 끝 숫자, 없으면 sensorKey
 */
export function formatOdorFacilityId(
  agency: string,
  sensorNm: string,
  sensorKey: number
): string {
  const prefix =
    AGENCY_FACILITY_PREFIX[(agency ?? '').trim()] ?? 'ODR'
  const nm = (sensorNm ?? '').trim()
  const fromNm = nm.match(/(\d+)\s*$/)
  const n = fromNm ? Number(fromNm[1]) : sensorKey
  const num = Number.isFinite(n) && n > 0 ? Math.trunc(n) : Math.max(0, sensorKey)
  return `${prefix}-${String(num).padStart(3, '0')}`
}

const STATUS_LABEL: Record<OdorGradeStatus, string> = {
  normal: '정상',
  caution: '주의',
  warning: '경보',
}

export function odorStatusLabel(status: OdorGradeStatus): string {
  return STATUS_LABEL[status]
}

function hashSeed(n: number): number {
  let h = (n * 2654435761) >>> 0
  return h || 1
}

function mockPpmForGrade(grade: OdorGrade, sensorKey: number): number {
  const hi = GRADE_MAX_PPM[grade]
  const lo = grade <= 1 ? 0 : GRADE_MAX_PPM[(grade - 1) as OdorGrade]
  const t = (hashSeed(sensorKey) % 1000) / 1000
  return Math.round((lo + (hi - lo) * (0.2 + t * 0.7)) * 10) / 10
}

function mockAbatement(sensorKey: number, grade: OdorGrade): boolean {
  if (grade >= 4) return hashSeed(sensorKey) % 3 !== 0
  if (grade === 3) return hashSeed(sensorKey) % 2 === 0
  return hashSeed(sensorKey) % 5 === 0
}

/** 센서·등급 포인트 → 지점 목록 행 */
export function buildOdorStationRows(
  sensors: OdorSensorListItem[],
  points: OdorGradePointMock[]
): OdorStationRow[] {
  const byKey = new Map(
    points.map((p) => {
      const key = p.id.startsWith('pt-') ? p.id.slice(3) : p.id
      return [key, p] as const
    })
  )

  /** 실시간 통합 현황과 같은 기준(등급 포인트가 있는 센서만) — 대시보드 UI 기준 대수와 동기화 */
  const measuredAt = new Date().toISOString()
  return sensors
    .filter((s) => byKey.has(String(s.sensorKey)))
    .map((s) => {
      const id = String(s.sensorKey)
      const pt = byKey.get(id)
      const grade = (pt?.grade ?? 1) as OdorGrade
      const status = pt?.status ?? gradeToStatus(grade)
      const lon =
        s.lon != null && Number.isFinite(s.lon)
          ? s.lon
          : (pt?.lon ?? 129.365)
      const lat =
        s.lat != null && Number.isFinite(s.lat)
          ? s.lat
          : (pt?.lat ?? 36.032)
      const sensorKorNm = (s.sensorKorNm ?? '').trim() || pt?.label || `센서 ${id}`
      const sensorNm = (s.sensorNm ?? '').trim() || id
      const agency = (s.agency ?? '').trim() || pt?.agency || '미지정'
      const comm = mockPointCommStatus(id, agency)
      return {
        id,
        sensorKey: s.sensorKey,
        sensorKorNm,
        sensorNm,
        facilityId: formatOdorFacilityId(agency, sensorNm, s.sensorKey),
        agency,
        emdNm: (s.emdNm ?? '').trim() || pt?.emdNm || '—',
        lon,
        lat,
        grade,
        status,
        ppm: mockPpmForGrade(grade, s.sensorKey),
        abatementRunning: mockAbatement(s.sensorKey, grade),
        comm,
        online: comm !== '두절',
        measuredAt,
      } satisfies OdorStationRow
    })
    .sort((a, b) => a.sensorKorNm.localeCompare(b.sensorKorNm, 'ko'))
}

/** 지점 행 → 상세 모달용 스냅샷 (AlertView2 상세 시트 호환) */
export function stationRowToAlertItem(row: OdorStationRow): OdorAlertItem {
  return {
    id: `st-${row.id}`,
    sensorKorNm: row.sensorKorNm,
    sensorNm: row.sensorNm,
    facilityId: row.facilityId,
    agency: row.agency,
    grade: row.grade,
    occurredAt: row.measuredAt,
    confirmed: row.status !== 'warning',
    ppm: row.ppm,
    abatementRunning: row.abatementRunning,
    emdNm: row.emdNm,
    commStatus: row.comm,
  }
}
