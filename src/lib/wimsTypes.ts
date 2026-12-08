/** 필지 안 급수전(수용가·계량기) */
export type WimsMeter = {
  homNum: string;
  homNam: string;
  homAdr: string;
  metNum: string;
  /** EPSG:3857 GeoJSON geometry */
  geom: string | null;
};

export type WimsPair = {
  customerNo: string;
  meterNo: string;
};

/** 검침 이력 한 행 (totalQty 는 사용료·가산금 합산, DB 컬럼 아님) */
export type WimsHistoryRow = {
  nabgiDate: string;
  ymCustNo: string;
  meterYm: string;
  meterDay: string;
  nowgumDate: string;
  customerNo: string;
  meterNo: string;
  dongcode: string;
  admDong: string;
  suname: string;
  suytelno: string;
  lostnoAddr: string;
  roadAddr: string;
  befgumchim: string;
  nowgumchim: string;
  useQty: string;
  jojQty: string;
  supcode: string;
  induty: string;
  sgucode: string;
  diam: string;
  blockName: string;
  areaCd: string;
  blockName2: string;
  areaCd2: string;
  jocode: string;
  delYn: string;
  gojikind: string;
  freeQty: string;
  hfreeQty: string;
  wfreeQty: string;
  gafreeQty: string;
  hgafreeQty: string;
  wgafreeQty: string;
  /** 계산값 — 사용료+가산금 (조정량 제외) */
  totalQty: string;
};

/** 수용가·계량기 기간 통계 */
export type WimsStatRow = {
  customerNo: string;
  meterNo: string;
  induty: string;
  suname: string;
  roadAddr: string;
  avgUseQty: number | null;
  avgTotalQty: number | null;
  delYn: string;
};

export type WimsListQuery = {
  pairs?: WimsPair[];
  customerNo?: string;
  meterNo?: string;
  gojikind?: string;
  jocode?: string;
  searchKeyword?: string;
  searchKeys?: string[];
  page?: number;
  pageSize?: number;
};

export type WimsStatQuery = {
  pairs?: WimsPair[];
  customerNo?: string;
  meterNo?: string;
  startYmd?: string;
  endYmd?: string;
};

export type WimsParcelResult = {
  meters: WimsMeter[];
  statList: WimsStatRow[];
  dataList: WimsHistoryRow[];
  totalCount: number;
};

export const WIMS_PAGE_SIZE = 8;

export const WIMS_GOJIKIND: Record<string, string> = {
  '11': '정기',
  '44': '수시',
};

export const WIMS_JOCODE: Record<string, string> = {
  '1000': '정상조정',
  '3001': '정수처분',
  '3100': '급수중지',
  '9000': '미조정',
  '9999': '폐전',
};

const TOTAL_QTY_KEYS = [
  'freeQty',
  'hfreeQty',
  'wfreeQty',
  'gafreeQty',
  'hgafreeQty',
  'wgafreeQty',
] as const;

/** 총사용료 = 사용료/가산금 합 (조정량 제외). 전부 비면 빈 문자열 */
export function calcWimsTotalQty(
  row: Pick<WimsHistoryRow, (typeof TOTAL_QTY_KEYS)[number]> | null | undefined
): string {
  if (!row) return '';
  let sum = 0;
  let hasValue = false;
  for (const key of TOTAL_QTY_KEYS) {
    const num = Number(row[key]);
    if (Number.isFinite(num)) {
      sum += num;
      hasValue = true;
    }
  }
  return hasValue ? String(sum) : '';
}

/** 통합검색 대상 (레거시 V_BLOCKINFO 컬럼) */
export const WIMS_SEARCH_KEYS = [
  'gojikind',
  'meterDay',
  'nabgiDate',
  'ymCustNo',
  'meterYm',
  'nowgumDate',
  'customerNo',
  'meterNo',
  'dongcode',
  'suname',
  'suytelno',
  'areaCd',
  'areaCd2',
  'admDong',
  'lostnoAddr',
  'roadAddr',
  'befgumchim',
  'nowgumchim',
  'useQty',
  'jojQty',
  'freeQty',
  'hfreeQty',
  'wfreeQty',
  'gafreeQty',
  'hgafreeQty',
  'wgafreeQty',
  'supcode',
  'induty',
  'sgucode',
  'diam',
  'blockName',
  'blockName2',
  'jocode',
  'delYn',
] as const;
