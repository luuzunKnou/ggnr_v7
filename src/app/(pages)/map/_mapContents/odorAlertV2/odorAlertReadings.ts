import type { OdorAlertKind } from './odorAlertConfig'

/** 통신 주기(분) — 10분마다 수신 */
export const ODOR_ALERT_POLL_MINUTES = 10

/** 경보 묶음(하나의 경보)에 속한 개별 수신 데이터 */
export type OdorAlertReading = {
  /** 수신 시각 ISO */
  at: string
  /** 농도 (통신장애는 수신 불가라 null) */
  ppm: number | null
  /** 악취등급 (통신장애는 null) */
  grade: number | null
  abatementRunning: boolean
  /** 정상 수신 — 경보 종료를 판정한 마지막 데이터 */
  normal: boolean
}

type EpisodeInput = {
  id: string
  kind: OdorAlertKind
  grade: 3 | 4 | 5
  ppm: number
  occurredAt: string
  recoveredAt?: string
  abatementRunning: boolean
}

function hashId(id: string): number {
  let h = 0
  for (let i = 0; i < id.length; i += 1) h = (h * 31 + id.charCodeAt(i)) >>> 0
  return h
}

/**
 * 목업: 경보 묶음의 수신 이력 생성.
 * 발생 시각부터 10분 간격으로 경보 데이터가 쌓이고, 종료 시각에 정상 데이터 1건으로 묶음이 끝난다.
 * 묶음 대표값(grade·ppm)은 이력의 최고값이 되도록 중간 지점에서 정점을 둔다.
 * 실서버 연동 시 이 함수를 API 응답으로 교체한다.
 */
export function buildEpisodeReadings(row: EpisodeInput): OdorAlertReading[] {
  const stepMs = ODOR_ALERT_POLL_MINUTES * 60 * 1000
  const startMs = new Date(row.occurredAt).getTime()
  const endMs = row.recoveredAt ? new Date(row.recoveredAt).getTime() : null
  const seed = hashId(row.id)

  const alarmCount =
    endMs != null
      ? Math.max(1, Math.round((endMs - startMs) / stepMs))
      : 3 + (seed % 4)
  const peakIdx = Math.floor((alarmCount - 1) / 2)

  const readings: OdorAlertReading[] = []
  for (let i = 0; i < alarmCount; i += 1) {
    const at = new Date(startMs + i * stepMs).toISOString()
    if (row.kind === 'fault') {
      readings.push({ at, ppm: null, grade: null, abatementRunning: false, normal: false })
      continue
    }
    const dist = Math.abs(i - peakIdx)
    const factor = Math.max(0.55, 1 - dist * 0.12)
    const atPeak = dist === 0
    const grade = atPeak ? row.grade : Math.max(3, row.grade - 1)
    readings.push({
      at,
      ppm: Math.round(row.ppm * factor * 10) / 10,
      grade,
      /** 저감설비는 둘째 수신부터 가동되는 것으로 가정 */
      abatementRunning: i > 0 && row.abatementRunning,
      normal: false,
    })
  }

  if (endMs != null) {
    readings.push({
      at: row.recoveredAt as string,
      /** 통신장애도 정상 수신 시점에는 측정값·가동상태가 함께 들어온다 */
      ppm: Math.round(row.ppm * 0.3 * 10) / 10,
      grade: 2,
      abatementRunning: row.abatementRunning,
      normal: true,
    })
  }
  return readings
}
