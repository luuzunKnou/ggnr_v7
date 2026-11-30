/** GNMS /api/system-feedback type — 서버·클라이언트 공용 */
export const SF_TYPE_SYSTEM_FEEDBACK = 'SYSTEM_FEEDBACK';
export const SF_TYPE_DATA_INCONVENIENCE_REQUEST = 'DATA_INCONVENIENCE_REQUEST';

/** 기능 옵션 최상단 — 선택 시 type=DATA_INCONVENIENCE_REQUEST */
export const SF_LABEL_DATA_INCONVENIENCE = '데이터 업데이트 요청';

export function resolveSystemFeedbackType(
  serviceKor: string | null | undefined
): typeof SF_TYPE_SYSTEM_FEEDBACK | typeof SF_TYPE_DATA_INCONVENIENCE_REQUEST {
  return String(serviceKor ?? '').trim() === SF_LABEL_DATA_INCONVENIENCE
    ? SF_TYPE_DATA_INCONVENIENCE_REQUEST
    : SF_TYPE_SYSTEM_FEEDBACK;
}
