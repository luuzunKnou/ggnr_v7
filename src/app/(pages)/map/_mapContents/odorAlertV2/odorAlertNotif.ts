import type { BizNotifCachedItem } from '../bizNotif/bizNotifClient'
import {
  ODOR_ALERT_GRADE_LABEL,
  ODOR_ALERT_KIND_LABEL,
  ODOR_ALERT_V2_SER_ENG,
  type OdorAlertGrade,
} from './odorAlertConfig'
import type { OdorAlertRow } from './odorAlertMock'

/** 내 정보 알림 notifKey 접두사 — UserAccountProtoPanel 이 이 값으로 경보 메뉴 이동을 가로챈다 */
export const ODOR_ALERT_V2_NOTIF_KEY_PREFIX = 'odor-alert-v2:'
/** 내 정보 알림 클릭 시 경보 메뉴를 열기 위한 window 이벤트 */
export const ODOR_ALERT_V2_NOTIF_OPEN_EVENT = 'ggnr-odor-alert-v2-notif-open'

export function odorAlertV2NotifKey(alertId: string): string {
  return `${ODOR_ALERT_V2_NOTIF_KEY_PREFIX}${alertId}`
}

/** 경보 → 내 정보 알림 항목 (토스트가 사라져도 이력으로 남김) */
export function odorAlertToNotif(alert: OdorAlertRow): BizNotifCachedItem {
  const kindLabel = ODOR_ALERT_KIND_LABEL[alert.kind]
  const gradeLabel =
    alert.grade != null ? ODOR_ALERT_GRADE_LABEL[alert.grade as OdorAlertGrade] : '등급없음'
  const notifKey = odorAlertV2NotifKey(alert.id)
  return {
    id: notifKey,
    category: '경보',
    title: `${alert.sensorLabel} ${kindLabel}`,
    name: `${alert.agency} ${alert.emdNm}`,
    listKey: gradeLabel,
    read: false,
    important: alert.grade != null && alert.grade >= 4,
    target: 'ledger',
    targetId: alert.id,
    notifKey,
    systemScope: 'odorAdminV2',
    serEng: ODOR_ALERT_V2_SER_ENG,
  }
}
