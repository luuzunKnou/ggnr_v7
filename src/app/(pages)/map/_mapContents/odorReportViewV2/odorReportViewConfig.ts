import type { OdorReportTabId } from '@/app/(pages)/(index)/odorPh/reportView/odorReportViewConfig'

/** 하수악취 V2 보고서 조회 — 메뉴·opened 키 (V1 odorReportView 와 분리) */
export const ODOR_REPORT_VIEW_V2_OPENED_KEY = 'odorReportViewV2'
export const ODOR_REPORT_VIEW_V2_SER_ENG = 'odorReportViewV2'

/**
 * V2 상단 탭.
 * - 기간 단위(일별/월별/기간별)는 아래 칩에서 고르므로 "일·월보" 표기 생략.
 * - 시스템명이 이미 하수악취라 "악취" 접두어 생략.
 * - 이름 형식은 "[대상] [행위] 이력"으로 통일.
 * 탭 id 는 V1 과 같다(본문·데이터 공용).
 */
export const ODOR_REPORT_TABS_V2: { id: OdorReportTabId; label: string }[] = [
  /* 카드: 가동횟수·평균/총 가동시간·가동 시설 */
  { id: 'abatement', label: '저감장치 가동 이력' },
  /* 카드: 경보 발생·평균 농도·최다 발생 지점·평균 복귀시간 */
  { id: 'alert', label: '경보 발생 이력' },
  /* 카드: 접수·처리완료·처리중·평균 처리일 */
  { id: 'complaint', label: '민원 처리 이력' },
  /* 카드: 조사건수·평균 농도·기준 초과 지점·보고서 */
  { id: 'action', label: '현장 조사 이력' },
]
