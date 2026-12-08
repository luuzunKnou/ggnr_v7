import type { CommStatus } from './odorCommStatusData'

/**
 * 통신 상태 글자·태그·상자 색 (상세 패널용).
 * 라이트: 흰 배경 대비를 위해 진한 글자(-700) + 연한 배경(-50) + 얇은 테두리.
 * 다크: 밝은 글자(-300/-400) + 반투명 배경 + 테두리로 어두운 배경에서도 또렷하게.
 * 주의·경고 의미가 흐려지지 않도록 색조는 유지하고 명도만 테마에 맞춘다.
 */

/** 상태 글자·아이콘(currentColor) */
export const COMM_TEXT: Record<CommStatus, string> = {
  ok: 'text-emerald-700 dark:text-emerald-400',
  delayed: 'text-amber-700 dark:text-amber-400',
  disconnect: 'text-red-700 dark:text-red-400',
}

/** 상태 태그(제목 옆 · 원인 배지) */
export const COMM_BADGE: Record<CommStatus, string> = {
  ok: 'bg-emerald-50 text-emerald-700 ring-1 ring-inset ring-emerald-600/30 dark:bg-emerald-500/20 dark:text-emerald-300 dark:ring-emerald-400/40',
  delayed:
    'bg-amber-50 text-amber-700 ring-1 ring-inset ring-amber-600/40 dark:bg-amber-500/20 dark:text-amber-300 dark:ring-amber-400/45',
  disconnect:
    'bg-red-50 text-red-700 ring-1 ring-inset ring-red-600/30 dark:bg-red-500/20 dark:text-red-300 dark:ring-red-400/45',
}

/** 상태 판정 상자(테두리 + 배경) */
export const COMM_BOX: Record<CommStatus, string> = {
  ok: 'border-emerald-600/35 bg-emerald-50 dark:border-emerald-400/40 dark:bg-emerald-500/10',
  delayed: 'border-amber-600/45 bg-amber-50 dark:border-amber-400/45 dark:bg-amber-500/10',
  disconnect: 'border-red-600/35 bg-red-50 dark:border-red-400/45 dark:bg-red-500/10',
}
