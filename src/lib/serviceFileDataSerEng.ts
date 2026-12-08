/**
 * file_data API (`/api/service-files`)에 넘기는 ser_eng.
 * 값은 serviceList.config 의 ser_eng 와 동일해야 하며, `serviceFileDataPolicy`에서 검증됩니다.
 * 게시판 등 설정에 없는 서비스는 policy 의 SERVICE_FILE_DATA_EXTRA_SER_ENG 에 추가합니다.
 */
export const SER_FILE_ENG = {
  dataQuery: 'dataQuery',
  riverBasicPlan: 'riverBasicPlan',
  riverUseLedger: 'riverUseLedger',
  /** 울진 하천점용 — file_data/usage_data_as/{cons_code}/ */
  usageDataAs: 'usageDataAs',
  riverConstructionLedger: 'riverConstructionLedger',
  smallRiverUseLedger: 'smallRiverUseLedger',
  roadUseLedger: 'roadUseLedger',
  roadLedger: 'roadLedger',
  roadFrontageBuilding: 'roadFrontageBuilding',
  /** 상수도 공사대장 — file_data/wtl_cons_as/{cons_code}/ */
  waterworksLedger: 'waterworksLedger',
  /** 하수도 공사대장 — file_data/swl_cons_as/{cons_code}/ */
  sewerConstructionLedger: 'sewerConstructionLedger',
  complaint: 'complaint',
  /** 하수악취 민원 V2 — file_data/odorComplaintV2/comp/{key}/ */
  odorComplaintV2: 'odorComplaintV2',
  /** 하수악취 조치내역 V2 — file_data/odorActionV2/act/{key}/ */
  odorActionV2: 'odorActionV2',
  memo: 'memo',
  /** GCP 위치 사진 1장 — file_data/gcp/{ogc_fid}/ */
  gcp: 'gcp',
  /** 공지사항 첨부 — file_data/notice/{key}/ */
  notice: 'notice',
  /** 자료실 첨부 — file_data/board/{key}/ */
  board: 'board',
  /** 시스템 불편신고 — file_data/system_feedback/{key}/ */
  systemFeedback: 'systemFeedback',
} as const;

export type SerFileEng = (typeof SER_FILE_ENG)[keyof typeof SER_FILE_ENG];
