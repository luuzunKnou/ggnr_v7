import {
  mockPointCommStatus,
  type OdorCommStatus,
  type OdorGrade,
} from '@/app/(pages)/(index)/odorPhV2/odorPhDashboardMock'

/** 관제 지점 — 지도/목록에서 선택한 측정지점 간략 정보 */
export type OdorControlMapPointInfo = {
  sensorKey: string
  label: string
  grade: OdorGrade
  emdNm: string
  agency: string
  lon: number
  lat: number
  /** 설비 ID */
  facilityId: string
  /** 상태 측정 시각 (표시용) */
  measuredAtLabel: string
  /** 저감설비 가동 */
  abatementRunning: boolean
  /** 통신 3상태 */
  comm: OdorCommStatus
  /** 두절이 아니면 true */
  online: boolean
  /** H2S 농도 — 없으면 등급 목업 */
  ppm?: number
}

function hashSeed(n: number): number {
  let h = (n * 2654435761) >>> 0
  return h || 1
}

/** 표시용 측정 시각 (Asia/Seoul) */
export function formatOdorMeasuredAtLabel(iso?: string | null): string {
  const d = iso ? new Date(iso) : new Date()
  if (Number.isNaN(d.getTime())) return '—'
  return new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Asia/Seoul',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).format(d)
}

/** 센서 키·등급 기반 운전·통신 목업 (통합 현황 통신 상태와 동일) */
export function mockPointRuntime(
  sensorKey: string | number,
  grade: OdorGrade,
  agency?: string | null
): {
  abatementRunning: boolean
  online: boolean
  comm: OdorCommStatus
} {
  const key = String(sensorKey)
  const n = typeof sensorKey === 'number' ? sensorKey : Number(sensorKey) || 0
  const h = hashSeed(n)
  let abatementRunning = h % 5 === 0
  if (grade >= 4) abatementRunning = h % 3 !== 0
  else if (grade === 3) abatementRunning = h % 2 === 0
  const comm = mockPointCommStatus(key, agency)
  return {
    abatementRunning,
    online: comm !== '두절',
    comm,
  }
}
