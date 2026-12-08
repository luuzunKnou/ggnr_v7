/**
 * 실시간 통합 현황 — 심각도 색 규칙
 * 정상(녹) / 주의(노랑) / 경보(빨강) — 라벨은 글자색만(알약 배경 없음)
 * (Tailwind purge 이슈 피하려고 hex·인라인 스타일 기준)
 */

import type { CSSProperties } from 'react'
import type { OdorGrade } from '@/app/(pages)/(index)/odorPhV2/odorPhDashboardMock'

export type OdorLiveSeverity = 'ok' | 'warn' | 'bad'

/** 강조용 — 정상(녹)·주의(노랑)·경보(빨강) */
export const ODOR_LIVE_SEVERITY_HEX: Record<OdorLiveSeverity, string> = {
  ok: '#22c55e',
  warn: '#eab308',
  bad: '#ef4444',
}

/** 가동 필요(주의↑·미가동) — 경보(빨강)·주의(노랑)와 구분 */
export const ODOR_LIVE_ACTION_HEX = '#f97316'

/** 1·2=정상(녹), 3=주의, 4·5=경보 */
export const ODOR_LIVE_GRADE_HEX: Record<OdorGrade, string> = {
  1: '#22c55e',
  2: '#16a34a',
  3: '#eab308',
  4: '#f87171',
  5: '#ef4444',
}

export function odorLiveSeverityFromGrade(grade: OdorGrade): OdorLiveSeverity {
  if (grade <= 2) return 'ok'
  if (grade === 3) return 'warn'
  return 'bad'
}

/** 실시간 통합 현황용 구간 라벨 (정상 / 주의 / 경보) */
export function odorLiveSeverityLabel(grade: OdorGrade): '정상' | '주의' | '경보' {
  const s = odorLiveSeverityFromGrade(grade)
  if (s === 'ok') return '정상'
  if (s === 'warn') return '주의'
  return '경보'
}

/** 화면에서 색으로 강조할지 — 정상·주의·경보 모두 신호색 */
export function odorLiveSeverityIsAccent(severity: OdorLiveSeverity): boolean {
  return severity === 'ok' || severity === 'warn' || severity === 'bad'
}

export function odorLiveSeverityColorStyle(severity: OdorLiveSeverity): CSSProperties {
  return { color: ODOR_LIVE_SEVERITY_HEX[severity] }
}

/** @deprecated 알약 배경 없이 글자색만 — ColorStyle과 동일 */
export function odorLiveSeverityTagStyle(severity: OdorLiveSeverity): CSSProperties {
  return odorLiveSeverityColorStyle(severity)
}

export function odorLiveSeverityBorderStyle(severity: OdorLiveSeverity): CSSProperties {
  if (!odorLiveSeverityIsAccent(severity)) {
    return { borderLeftColor: 'var(--border)' }
  }
  return { borderLeftColor: ODOR_LIVE_SEVERITY_HEX[severity] }
}

export function odorLiveSeverityRowBgStyle(severity: OdorLiveSeverity): CSSProperties | undefined {
  if (severity !== 'bad') return undefined
  return { backgroundColor: `color-mix(in srgb, ${ODOR_LIVE_SEVERITY_HEX.bad} 12%, transparent)` }
}
