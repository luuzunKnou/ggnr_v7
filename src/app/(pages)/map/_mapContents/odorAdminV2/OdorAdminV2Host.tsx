'use client'

import { useEffect, useState } from 'react'
import { useTheme } from '@/app/(pages)/(index)/theme-provider'
import { attachOdorScadaChrome } from '@/app/(pages)/(index)/odorPhV2/OdorPhScadaChromeSync'
import { OdorDashboardShell } from '@/app/(pages)/map/_mapContents/odorDashboardV2/OdorDashboard.shell'
import {
  ODOR_DASHBOARD_V2_OPENED_KEY,
} from '@/app/(pages)/map/_mapContents/odorDashboardV2/odorDashboardConfig'
import { OdorAlertShell } from '@/app/(pages)/map/_mapContents/odorAlertV2/OdorAlert.shell'
import { ODOR_ALERT_V2_OPENED_KEY } from '@/app/(pages)/map/_mapContents/odorAlertV2/odorAlertConfig'
import { OdorAlertToastHost } from '@/app/(pages)/map/_mapContents/odorAlertV2/OdorAlertToastHost'
import { OdorComplaintShell } from '@/app/(pages)/map/_mapContents/odorComplaintV2/OdorComplaint.shell'
import { ODOR_COMPLAINT_V2_OPENED_KEY } from '@/app/(pages)/map/_mapContents/odorComplaintV2/odorComplaintConfig'
import { OdorActionShell } from '@/app/(pages)/map/_mapContents/odorActionV2/OdorAction.shell'
import { ODOR_ACTION_V2_OPENED_KEY } from '@/app/(pages)/map/_mapContents/odorActionV2/odorActionConfig'
import { OdorStationListShell } from '@/app/(pages)/map/_mapContents/odorStationListV2/OdorStationList.shell'
import { ODOR_STATION_LIST_V2_OPENED_KEY } from '@/app/(pages)/map/_mapContents/odorStationListV2/odorStationListConfig'

import { OdorCommStatusShell } from '@/app/(pages)/map/_mapContents/odorCommStatusV2/OdorCommStatus.shell'
import { ODOR_COMM_STATUS_V2_OPENED_KEY } from '@/app/(pages)/map/_mapContents/odorCommStatusV2/odorCommStatusConfig'

import { OdorReportViewShell } from '@/app/(pages)/map/_mapContents/odorReportViewV2/OdorReportView.shell'
import { ODOR_REPORT_VIEW_V2_OPENED_KEY } from '@/app/(pages)/map/_mapContents/odorReportViewV2/odorReportViewConfig'

const noopWidth = () => {}

type Props = {
  openedWindows: string[]
  setOpened: (keys: string[]) => void
  leftOffsetPx: number
  /** 사이드 패널 합산 폭(풀오버레이는 0) — 지도 패딩용 */
  onTotalWidthChange: (width: number) => void
  /** 현재 시스템이 odorAdminV2 인지 — 기본 다크 테마 적용 판단 */
  systemActive?: boolean
}

/** 이 브라우저에서 odorAdminV2 기본 다크를 이미 적용했는지 표시 — 이후엔 사용자 테마 선택 유지 */
const ODOR_ADMIN_V2_THEME_DEFAULTED_KEY = 'odorAdminV2.themeDefaulted.darkV2'

/**
 * 하수악취 통합관리시스템 V2 — 패널 호스트.
 * 프로토타입 UI는 odor*V2 / odorPhV2 에서만 수정해 V1과 merge 충돌을 피한다.
 */
export function OdorAdminV2Host({
  openedWindows,
  setOpened,
  leftOffsetPx,
  onTotalWidthChange,
  systemActive = false,
}: Props) {
  const { setTheme, setDarkClassOverride } = useTheme()

  /** odorAdminV2 의 다크는 프로젝트와 무관하게 dark_v2 — 시스템을 벗어나면 프로젝트 기본으로 복귀 */
  useEffect(() => {
    if (!systemActive) return
    setDarkClassOverride('dark_v2')
    /* 클래스만 dark_v2 면 SCADA 팔레트 CSS(프로젝트 속성 기준)가 안 걸림 — 비 odor_ph 프로젝트에서도 켠다 */
    const detachChrome = attachOdorScadaChrome()
    return () => {
      detachChrome()
      setDarkClassOverride(null)
    }
  }, [systemActive, setDarkClassOverride])

  /** 시스템 기본값은 다크(dark_v2) — 최초 1회만 적용하고, 이후 메뉴 진입 때는 강제하지 않는다 */
  useEffect(() => {
    if (!systemActive) return
    try {
      if (localStorage.getItem(ODOR_ADMIN_V2_THEME_DEFAULTED_KEY) === '1') return
      localStorage.setItem(ODOR_ADMIN_V2_THEME_DEFAULTED_KEY, '1')
    } catch {
      return
    }
    setTheme('dark')
  }, [systemActive, setTheme])

  const dashboardOpen = openedWindows.includes(ODOR_DASHBOARD_V2_OPENED_KEY)
  const alertOpen = openedWindows.includes(ODOR_ALERT_V2_OPENED_KEY)
  const complaintOpen = openedWindows.includes(ODOR_COMPLAINT_V2_OPENED_KEY)
  const actionOpen = openedWindows.includes(ODOR_ACTION_V2_OPENED_KEY)
  const stationListOpen = openedWindows.includes(ODOR_STATION_LIST_V2_OPENED_KEY)
  const commStatusOpen = openedWindows.includes(ODOR_COMM_STATUS_V2_OPENED_KEY)
  const reportViewOpen = openedWindows.includes(ODOR_REPORT_VIEW_V2_OPENED_KEY)

  const [dashboardW, setDashboardW] = useState(0)
  const [alertW, setAlertW] = useState(0)
  const [complaintW, setComplaintW] = useState(0)
  const [actionW, setActionW] = useState(0)
  const [stationListW, setStationListW] = useState(0)
  const [stationListFocusKey, setStationListFocusKey] = useState<string | null>(null)
  const [complaintFocusId, setComplaintFocusId] = useState<string | null>(null)
  const [commStatusFocusKey, setCommStatusFocusKey] = useState<string | null>(null)
  const [alertFocusId, setAlertFocusId] = useState<string | null>(null)

  useEffect(() => {
    if (!dashboardOpen) setDashboardW(0)
  }, [dashboardOpen])
  useEffect(() => {
    if (!alertOpen) setAlertW(0)
  }, [alertOpen])
  useEffect(() => {
    if (!complaintOpen) setComplaintW(0)
  }, [complaintOpen])
  useEffect(() => {
    if (!actionOpen) setActionW(0)
  }, [actionOpen])
  useEffect(() => {
    if (!stationListOpen) setStationListW(0)
  }, [stationListOpen])

  const total =
    (dashboardOpen ? dashboardW : 0) +
    (alertOpen ? alertW : 0) +
    (complaintOpen ? complaintW : 0) +
    (actionOpen ? actionW : 0) +
    (stationListOpen ? stationListW : 0)

  useEffect(() => {
    onTotalWidthChange(total)
  }, [total, onTotalWidthChange])

  useEffect(() => () => onTotalWidthChange(0), [onTotalWidthChange])

  const dashboardLeft = leftOffsetPx
  const alertLeft = dashboardLeft + (dashboardOpen ? dashboardW : 0)
  const complaintLeft = alertLeft + (alertOpen ? alertW : 0)
  const actionLeft = complaintLeft + (complaintOpen ? complaintW : 0)
  const stationListLeft = actionLeft + (actionOpen ? actionW : 0)

  return (
    <>
      {dashboardOpen ? (
        <OdorDashboardShell
          leftOffsetPx={dashboardLeft}
          onTotalWidthChange={setDashboardW}
          onClose={() =>
            setOpened(openedWindows.filter((w) => w !== ODOR_DASHBOARD_V2_OPENED_KEY))
          }
          onOpenAlertList={() => setOpened([ODOR_ALERT_V2_OPENED_KEY])}
          onOpenControlMap={(sensorKey) => {
            setStationListFocusKey(sensorKey?.trim() ? sensorKey.trim() : null)
            setOpened([ODOR_STATION_LIST_V2_OPENED_KEY])
          }}
          onOpenComplaint={(complaintId) => {
            setComplaintFocusId(complaintId?.trim() ? complaintId.trim() : null)
            setOpened([ODOR_COMPLAINT_V2_OPENED_KEY])
          }}
        />
      ) : null}

      {alertOpen ? (
        <OdorAlertShell
          leftOffsetPx={alertLeft}
          onTotalWidthChange={setAlertW}
          onClose={() => {
            setAlertFocusId(null)
            setOpened(openedWindows.filter((w) => w !== ODOR_ALERT_V2_OPENED_KEY))
          }}
          initialFocusId={alertFocusId}
          onConsumeInitialFocus={() => setAlertFocusId(null)}
        />
      ) : null}

      {complaintOpen ? (
        <OdorComplaintShell
          leftOffsetPx={complaintLeft}
          onTotalWidthChange={setComplaintW}
          onClose={() => {
            setComplaintFocusId(null)
            setOpened(
              openedWindows.filter((w) => w !== ODOR_COMPLAINT_V2_OPENED_KEY)
            )
          }}
          initialFocusId={complaintFocusId}
          onConsumeInitialFocus={() => setComplaintFocusId(null)}
          onOpenActionHistory={() => setOpened([ODOR_ALERT_V2_OPENED_KEY])}
        />
      ) : null}

      {actionOpen ? (
        <OdorActionShell
          leftOffsetPx={actionLeft}
          onTotalWidthChange={setActionW}
          onClose={() =>
            setOpened(openedWindows.filter((w) => w !== ODOR_ACTION_V2_OPENED_KEY))
          }
        />
      ) : null}
      {commStatusOpen ? (
        /* 풀오버레이 — 사이드 패널 폭 합산에 포함하지 않는다 */
        <OdorCommStatusShell
          leftOffsetPx={leftOffsetPx}
          onTotalWidthChange={noopWidth}
          onClose={() =>
            setOpened(openedWindows.filter((w) => w !== ODOR_COMM_STATUS_V2_OPENED_KEY))
          }
          initialFocusSensorKey={commStatusFocusKey}
          onConsumeInitialFocus={() => setCommStatusFocusKey(null)}
          onOpenAlertList={() => setOpened([ODOR_ALERT_V2_OPENED_KEY])}
          onOpenControlMap={(sensorKey) => {
            /* 통합현황과 같은 방식: 관제 지점이 sensorKey로 지점을 찾아 상세까지 연다 */
            setStationListFocusKey(String(sensorKey))
            setOpened([ODOR_STATION_LIST_V2_OPENED_KEY])
          }}
        />
      ) : null}

      {reportViewOpen ? (
        /* 풀오버레이 — 사이드 패널 폭 합산에 포함하지 않는다 */
        <OdorReportViewShell
          leftOffsetPx={leftOffsetPx}
          onTotalWidthChange={noopWidth}
          onClose={() =>
            setOpened(openedWindows.filter((w) => w !== ODOR_REPORT_VIEW_V2_OPENED_KEY))
          }
        />
      ) : null}

      {stationListOpen ? (
        <OdorStationListShell
          leftOffsetPx={stationListLeft}
          onTotalWidthChange={setStationListW}
          onClose={() => {
            setStationListFocusKey(null)
            setOpened(
              openedWindows.filter((w) => w !== ODOR_STATION_LIST_V2_OPENED_KEY)
            )
          }}
          initialFocusKey={stationListFocusKey}
          onConsumeInitialFocus={() => setStationListFocusKey(null)}
          onOpenCommDiagram={(sensorKey) => {
            setCommStatusFocusKey(sensorKey)
            setOpened([ODOR_COMM_STATUS_V2_OPENED_KEY])
          }}
        />
      ) : null}
      <OdorAlertToastHost
        enabled={systemActive}
        onOpenAlertList={(alertId) => {
          setAlertFocusId(alertId?.trim() ? alertId.trim() : null)
          setOpened([ODOR_ALERT_V2_OPENED_KEY])
        }}
      />
    </>
  )
}
