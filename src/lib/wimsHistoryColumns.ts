/**
 * WIMS 검침이력 — 목록(필지/관망) / 상세 컬럼.
 * v6 WimsInfo wimsDataColumnList (테이블 정의서 반영) 기준.
 */
import type { WimsHistoryRow } from '@/lib/wimsTypes'

export type WimsHistoryColumnKind = 'code' | 'date' | 'number' | 'text'

export type WimsHistoryColumn = {
  key: keyof WimsHistoryRow
  label: string
  kind: WimsHistoryColumnKind
  /** 목록 열 너비(%) — 목록용만 */
  widthPct?: number
  /** 상세에서 복사 버튼 */
  title?: boolean
  /** totalQty 등 행 합산 */
  computed?: boolean
}

/** 필지 탭 목록 (showList). 고지종류·업종은 th 문구 폭만 쓰도록 최소 비율 */
export const WIMS_HISTORY_LIST_COLUMNS: WimsHistoryColumn[] = [
  { key: 'gojikind', label: '고지종류', kind: 'code', widthPct: 12 },
  { key: 'nabgiDate', label: '납기마감일', kind: 'date', widthPct: 17 },
  { key: 'meterDay', label: '검침일', kind: 'date', widthPct: 16 },
  { key: 'meterNo', label: '계량기번호', kind: 'text', widthPct: 17 },
  { key: 'induty', label: '업종', kind: 'text', widthPct: 9 },
  { key: 'useQty', label: '사용량', kind: 'number', widthPct: 13 },
  { key: 'totalQty', label: '총사용료', kind: 'number', widthPct: 16, computed: true },
]

/** 관망 조인 목록 (showWimsList) */
export const WIMS_HISTORY_WIMS_LIST_COLUMNS: WimsHistoryColumn[] = [
  { key: 'gojikind', label: '고지종류', kind: 'code', widthPct: 16.67 },
  { key: 'nabgiDate', label: '납기마감일', kind: 'date', widthPct: 23.81 },
  { key: 'meterDay', label: '검침일', kind: 'date', widthPct: 23.81 },
  { key: 'useQty', label: '사용량', kind: 'number', widthPct: 16.67 },
  { key: 'totalQty', label: '총사용료', kind: 'number', widthPct: 19.04, computed: true },
]

/** 상세 — showDetail !== false (코드성 숨김 필드 제외) */
export const WIMS_HISTORY_DETAIL_COLUMNS: WimsHistoryColumn[] = [
  { key: 'ymCustNo', label: '수용가 검침일련번호', kind: 'text', title: true },
  { key: 'gojikind', label: '고지종류', kind: 'code' },
  { key: 'nabgiDate', label: '납기마감일', kind: 'date' },
  { key: 'meterYm', label: '검침년월', kind: 'text' },
  { key: 'meterDay', label: '검침일', kind: 'date' },
  { key: 'nowgumDate', label: '당월검침일', kind: 'date' },
  { key: 'customerNo', label: '수용가번호', kind: 'text', title: true },
  { key: 'meterNo', label: '계량기번호', kind: 'text', title: true },
  { key: 'blockName', label: '대블록', kind: 'text' },
  { key: 'blockName2', label: '소블록', kind: 'text' },
  { key: 'admDong', label: '행정동', kind: 'text' },
  { key: 'suname', label: '수용가성명', kind: 'text' },
  { key: 'suytelno', label: '전화번호', kind: 'text' },
  { key: 'lostnoAddr', label: '지번주소', kind: 'text' },
  { key: 'roadAddr', label: '도로명주소', kind: 'text' },
  { key: 'befgumchim', label: '전월지침', kind: 'number' },
  { key: 'nowgumchim', label: '당월지침', kind: 'number' },
  { key: 'induty', label: '업종', kind: 'text' },
  { key: 'diam', label: '구경', kind: 'number' },
  { key: 'delYn', label: '삭제여부', kind: 'text' },
  { key: 'useQty', label: '사용량', kind: 'number' },
  { key: 'jojQty', label: '조정량', kind: 'number' },
  { key: 'freeQty', label: '상수도 사용료', kind: 'number' },
  { key: 'hfreeQty', label: '하수도 사용료', kind: 'number' },
  { key: 'wfreeQty', label: '물이용부담금 사용료', kind: 'number' },
  { key: 'gafreeQty', label: '상수도 가산금', kind: 'number' },
  { key: 'hgafreeQty', label: '하수도 가산금', kind: 'number' },
  { key: 'wgafreeQty', label: '물이용부담금 가산금', kind: 'number' },
  { key: 'totalQty', label: '총사용료', kind: 'number', computed: true },
]

/** 상세 1행 = th·td·th·td. 사용료·가산금은 같은 행에 배치 */
export type WimsHistoryDetailPair = [WimsHistoryColumn, WimsHistoryColumn | null]

function col(key: keyof WimsHistoryRow): WimsHistoryColumn {
  const found = WIMS_HISTORY_DETAIL_COLUMNS.find((c) => c.key === key)
  if (!found) throw new Error(`WIMS detail column missing: ${String(key)}`)
  return found
}

export const WIMS_HISTORY_DETAIL_PAIRS: WimsHistoryDetailPair[] = [
  [col('ymCustNo'), col('gojikind')],
  [col('nabgiDate'), col('meterYm')],
  [col('meterDay'), col('nowgumDate')],
  [col('customerNo'), col('meterNo')],
  [col('blockName'), col('blockName2')],
  [col('admDong'), col('suname')],
  [col('suytelno'), col('lostnoAddr')],
  [col('roadAddr'), col('befgumchim')],
  [col('nowgumchim'), col('induty')],
  [col('diam'), col('delYn')],
  [col('useQty'), col('jojQty')],
  [col('freeQty'), col('gafreeQty')],
  [col('hfreeQty'), col('hgafreeQty')],
  [col('wfreeQty'), col('wgafreeQty')],
  [col('totalQty'), null],
]
