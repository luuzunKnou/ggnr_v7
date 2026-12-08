import { getOdorV2Station } from '@/app/(pages)/(index)/odorPhV2/odorPhDashboardMock'
import { formatOdorFacilityId } from '../odorStationListV2/odorStationListRows'
import type { OdorAlertRow } from './odorAlertMock'
import type { OdorAlertWorkRow } from './OdorAlertWorkPanel'

/** pushMockNewOdorAlert 가 만드는 실시간(목업) 경보 id 접두사 */
export const ODOR_ALERT_LIVE_ID_PREFIX = 'oa-new-'

export function isLiveOdorAlertId(id: string): boolean {
  return id.startsWith(ODOR_ALERT_LIVE_ID_PREFIX)
}

/** 스토어 경보 → 경보 목록(OdorAlertWorkPanel) 행. 통신장애는 등급이 없어 최소 등급(3)으로 둔다. */
export function liveAlertToWorkRow(a: OdorAlertRow): OdorAlertWorkRow {
  const station = a.sensorKey != null ? getOdorV2Station(a.sensorKey) : null
  const sensorNm = station?.sensorNm ?? a.sensorLabel
  return {
    id: a.id,
    sensorNm,
    sensorKorNm: station?.sensorKorNm ?? a.sensorLabel,
    facilityId: formatOdorFacilityId(a.agency, sensorNm, a.sensorKey ?? 0),
    agency: a.agency,
    grade: (a.grade ?? 3) as 3 | 4 | 5,
    occurredAt: a.occurredAt,
    ppm: a.ppm ?? 3,
    abatementRunning: a.scrubberAutoOn === true,
    emdNm: a.emdNm,
    kind: a.kind,
    acked: a.acked,
    recovered: a.recovered,
  }
}
