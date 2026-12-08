import { MOCK_ODOR_SENSORS_FROM_DB } from '@/service/odorSensorMock'
import { ODOR_DASHBOARD_UI_DEVICE_TOTAL } from '@/app/(pages)/(index)/odorPhV2/odorPhDashboardMock'
import { ODOR_COMM_STATUS2_INFRA_SITE_LONLAT } from './odorCommStatus2Config'
import type { OdorCommGraph, OdorCommLink, OdorCommNode } from './odorCommStatus2Types'

/**
 * 구성도(포항시 스마트 하수악취 관리사업 기본설계, 그림 5.2-2) 기준 통신 계통.
 *
 *   현장(LoRA 모뎀 + TM/TC + 악취측정기) ─사설 LoRA→ 게이트웨이(LTE 모뎀) ─LTE망→
 *   UTM(F/W+IPS+VPN) → DMZ(IoT 서버, TM/TC Master) / DB 서버
 *
 * 목록은 센터 쪽이 부모, 현장이 자식이다. 게이트웨이는 설계상 2식.
 */
export const ODOR_COMM_STATUS2_ID = {
  utm: 'comm-utm',
  db: 'comm-db',
  iot: 'comm-iot',
  master: 'comm-master',
  gw1: 'comm-gw-1',
  gw2: 'comm-gw-2',
} as const

/** 게이트웨이 2식. 담당 지점(순번 기준): 앞 10개 / 나머지 */
const GATEWAYS = [
  { id: ODOR_COMM_STATUS2_ID.gw1, label: 'GW-1', from: 0, to: 10, recvMinutes: 1 },
  { id: ODOR_COMM_STATUS2_ID.gw2, label: 'GW-2', from: 10, to: 19, recvMinutes: 13 },
] as const

/** 목업: GW-2 구간만 LTE 지연, 일부 지점 지연·두절 */
const SENSOR_MINUTES_OVERRIDE: Record<number, number> = {
  13: 14,
  14: 16,
  15: 38,
  16: 44,
}

/** 죽도 빗물펌프장 — UTM·IoT·DB·Master */
const [INFRA_LON, INFRA_LAT] = ODOR_COMM_STATUS2_INFRA_SITE_LONLAT

function minutesAgoIso(nowMs: number, minutes: number): string {
  return new Date(nowMs - minutes * 60_000).toISOString()
}

/** 대시보드와 같은 기준의 목업 지점 (앞 19개). 실제는 83개소 */
export const ODOR_COMM_STATUS2_SENSORS = MOCK_ODOR_SENSORS_FROM_DB.slice(
  0,
  ODOR_DASHBOARD_UI_DEVICE_TOTAL
)

const ID = ODOR_COMM_STATUS2_ID

export function createOdorCommStatus2Graph(nowMs: number = Date.now()): OdorCommGraph {
  const judgedAt = new Date(nowMs).toISOString()
  const nodes: OdorCommNode[] = [
    {
      id: ID.utm,
      kind: 'utm',
      label: 'UTM (F/W+IPS+VPN)',
      parentId: null,
      lastRecvAt: minutesAgoIso(nowMs, 1),
      collectRate: 99,
      lon: INFRA_LON,
      lat: INFRA_LAT,
      detail: {
        runStatus: '정상',
        tunnel: 'F/W + IPS + VPN',
        linkSystem: 'LTE망 ↔ 통합관리센터 경계',
        peerLine: 'LTE망 ↔ UTM ↔ L3·L2 스위치(이중화)',
      },
    },
    {
      id: ID.db,
      kind: 'db',
      label: 'DB 서버(#1·#2)',
      parentId: ID.utm,
      lastRecvAt: minutesAgoIso(nowMs, 1),
      collectRate: 99,
      lon: INFRA_LON,
      lat: INFRA_LAT,
      detail: {
        runStatus: '정상 가동',
        redundancy: '이중화(Active-Standby)',
        collectTag: 'Full TAG · 10분 주기(1~30분 설정)',
        collectRateText: '99%',
      },
    },
    {
      id: ID.iot,
      kind: 'iot',
      label: 'IoT 서버(DMZ)',
      parentId: ID.utm,
      lastRecvAt: minutesAgoIso(nowMs, 2),
      collectRate: 99,
      lon: INFRA_LON,
      lat: INFRA_LAT,
      detail: {
        runStatus: '정상 가동',
        redundancy: '이중화(Active-Standby)',
        collectTag: 'Full TAG · 10분 주기(1~30분 설정)',
        collectRateText: '99%',
      },
    },
    {
      id: ID.master,
      kind: 'master',
      label: 'TM/TC Master(DMZ)',
      parentId: ID.iot,
      lastRecvAt: minutesAgoIso(nowMs, 2),
      collectRate: 99,
      lon: INFRA_LON,
      lat: INFRA_LAT,
      detail: {
        runStatus: '정상 가동',
        redundancy: '이중화(Active-Standby)',
        collectTag: 'Full TAG · 10분 주기(1~30분 설정)',
        collectRateText: '99%',
      },
    },
  ]

  const links: OdorCommLink[] = [
    { id: 'l-utm-db', fromId: ID.utm, toId: ID.db },
    { id: 'l-utm-iot', fromId: ID.utm, toId: ID.iot },
    { id: 'l-iot-master', fromId: ID.iot, toId: ID.master },
  ]

  for (const gw of GATEWAYS) {
    const count = Math.max(
      0,
      Math.min(gw.to, ODOR_COMM_STATUS2_SENSORS.length) - gw.from
    )
    const delayed = gw.recvMinutes >= 10
    nodes.push({
      id: gw.id,
      kind: 'gateway',
      label: gw.label,
      parentId: ID.master,
      gatewayId: gw.id,
      gatewayLabel: gw.label,
      lastRecvAt: minutesAgoIso(nowMs, gw.recvMinutes),
      collectRate: delayed ? 82 : 99,
      detail: {
        runStatus: delayed ? 'LTE망 지연' : '정상',
        backhaul: 'LTE망 (LTE 모뎀 + 게이트웨이 1식)',
        radioLink: '사설 LoRA',
        acceptPoints: `${count}개소`,
      },
    })
    links.push({ id: `l-master-${gw.id}`, fromId: ID.master, toId: gw.id })
  }

  ODOR_COMM_STATUS2_SENSORS.forEach((s, idx) => {
    const gw = GATEWAYS.find((g) => idx >= g.from && idx < g.to) ?? GATEWAYS[0]
    const mins = SENSOR_MINUTES_OVERRIDE[s.sensorKey] ?? (s.sensorKey % 4) + 1
    const id = `comm-sensor-${s.sensorKey}`
    const stationId = `PH-${String(s.sensorKey).padStart(3, '0')}`
    const h2sPpm = (0.2 + (s.sensorKey % 7) * 0.07).toFixed(2)
    const grade = Number(h2sPpm) >= 0.5 ? '2등급' : '1등급'
    nodes.push({
      id,
      kind: 'sensor',
      label: s.sensorKorNm,
      parentId: gw.id,
      lastRecvAt: minutesAgoIso(nowMs, mins),
      collectRate: 95 + (s.sensorKey % 5),
      agency: s.agency,
      gatewayId: gw.id,
      gatewayLabel: gw.label,
      sensorKey: s.sensorKey,
      sensorNm: s.sensorNm,
      stationId,
      lon: s.lon,
      lat: s.lat,
      detail: {
        runStatus: '정상',
        h2s: `${h2sPpm} ppm (${grade})`,
        siteParts: `LoRA 모뎀 · TM/TC #${s.sensorKey} · 악취 측정기`,
      },
    })
    links.push({ id: `l-${gw.id}-${id}`, fromId: gw.id, toId: id })
  })

  return { nodes, links, judgedAt }
}
