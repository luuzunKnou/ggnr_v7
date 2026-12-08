import type { PpmZoneBounds } from '@/app/(pages)/(index)/odorPh/odorAlertDetailMock'

/** 표7 배경 — 정상(녹) · 주의(노랑=#eab308) · 경보(연붉) — 목록 악취등급 강조색과 동일 */
export function ppmZoneBoxAnnotations(
  zones: PpmZoneBounds,
  axis: 'x' | 'y'
): Record<string, object> {
  const band = (key: string, from: number, to: number, color: string) =>
    axis === 'x'
      ? {
          [key]: {
            type: 'box' as const,
            xMin: from,
            xMax: to,
            backgroundColor: color,
            borderWidth: 0,
            drawTime: 'beforeDatasetsDraw' as const,
          },
        }
      : {
          [key]: {
            type: 'box' as const,
            yMin: from,
            yMax: to,
            backgroundColor: color,
            borderWidth: 0,
            drawTime: 'beforeDatasetsDraw' as const,
          },
        }

  return {
    ...band('zoneNormal', 0, zones.normalMax, 'rgba(34, 197, 94, 0.22)'),
    ...band(
      'zoneCaution',
      zones.normalMax,
      zones.cautionMax,
      'rgba(250, 204, 21, 0.12)'
    ),
    ...band('zoneAlert', zones.cautionMax, zones.chartMax, 'rgba(248, 113, 113, 0.22)'),
  }
}

/** 자동가동 기준선 — 적색 점선 */
export function thresholdLineAnnotation(
  thresholdPpm: number,
  axis: 'x' | 'y'
): Record<string, object> {
  if (axis === 'x') {
    return {
      autoRunLine: {
        type: 'line' as const,
        scaleID: 'x',
        value: thresholdPpm,
        borderColor: 'rgb(239, 68, 68)',
        borderWidth: 1.5,
        borderDash: [6, 4],
        drawTime: 'afterDatasetsDraw' as const,
      },
    }
  }
  return {
    autoRunLine: {
      type: 'line' as const,
      scaleID: 'y',
      value: thresholdPpm,
      borderColor: 'rgb(239, 68, 68)',
      borderWidth: 1.5,
      borderDash: [6, 4],
      drawTime: 'afterDatasetsDraw' as const,
      /** 수치 라벨은 차트 밖 범례에만 — 농도 선과 겹침 방지 */
    },
  }
}
