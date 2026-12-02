/** GNMS /api/system-feedback type — 서버·클라이언트 공용 */
export const SF_TYPE_SYSTEM_FEEDBACK = 'SYSTEM_FEEDBACK';
export const SF_TYPE_DATA_INCONVENIENCE_REQUEST = 'DATA_INCONVENIENCE_REQUEST';

/** 데이터 업로드 요청 화면 제목·레거시 기능 라벨 */
export const SF_LABEL_DATA_UPLOAD_REQUEST = '데이터 업로드 요청';
/** @deprecated 구 «데이터 업데이트 요청» — 목록·이력 호환 */
export const SF_LABEL_DATA_INCONVENIENCE = '데이터 업데이트 요청';

export type SystemFeedbackModalKind = 'systemFeedback' | 'dataUploadRequest';

export function fixedTypeForFeedbackKind(
  kind: SystemFeedbackModalKind
): typeof SF_TYPE_SYSTEM_FEEDBACK | typeof SF_TYPE_DATA_INCONVENIENCE_REQUEST {
  return kind === 'dataUploadRequest'
    ? SF_TYPE_DATA_INCONVENIENCE_REQUEST
    : SF_TYPE_SYSTEM_FEEDBACK;
}

export function resolveSystemFeedbackType(
  serviceKor: string | null | undefined
): typeof SF_TYPE_SYSTEM_FEEDBACK | typeof SF_TYPE_DATA_INCONVENIENCE_REQUEST {
  const label = String(serviceKor ?? '').trim();
  if (
    label === SF_LABEL_DATA_UPLOAD_REQUEST ||
    label === SF_LABEL_DATA_INCONVENIENCE
  ) {
    return SF_TYPE_DATA_INCONVENIENCE_REQUEST;
  }
  return SF_TYPE_SYSTEM_FEEDBACK;
}
