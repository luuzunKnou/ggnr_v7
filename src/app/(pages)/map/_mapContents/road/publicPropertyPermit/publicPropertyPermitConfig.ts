/** 국공유재산 사용허가 — 패널 크기·opened 키 */

export const PUBLIC_PROPERTY_PERMIT_OPENED_KEY = 'publicPropertyPermit';

/** 허가 도형 레이어 (HGDJ_AS) */
export const PUBLIC_PROPERTY_PERMIT_WMS_LAYER_ID = 'hgdj_as';

export const PUBLIC_PROPERTY_PERMIT_PANEL_DEFAULT_WIDTH = 420;
export const PUBLIC_PROPERTY_PERMIT_PANEL_MIN_WIDTH = 320;
export const PUBLIC_PROPERTY_PERMIT_PANEL_MAX_WIDTH = 560;

export const PUBLIC_PROPERTY_PERMIT_DETAIL_DEFAULT_WIDTH = 480;
export const PUBLIC_PROPERTY_PERMIT_DETAIL_MIN_WIDTH = 400;
export const PUBLIC_PROPERTY_PERMIT_DETAIL_MAX_WIDTH = 640;

/**
 * colorYn=Y 삭제 표시
 * — 글자는 회색, 취소선만 빨간색 (본문 빨간 글자·해시강조도 회색으로)
 */
export const PUBLIC_PROPERTY_STRUCK_ROW_CLASS =
  'text-slate-500 [&_td]:text-slate-500 [&_td]:line-through [&_td]:decoration-red-500 [&_span.text-red-600]:!text-slate-500';

/** 상세 전체·섹션 묶음용 */
export const PUBLIC_PROPERTY_STRUCK_BLOCK_CLASS =
  'text-slate-500 [&_td]:text-slate-500 [&_td]:line-through [&_td]:decoration-red-500 [&_li]:text-slate-500 [&_li]:line-through [&_li]:decoration-red-500 [&_span.text-red-600]:!text-slate-500';

/** 섹션 테이블만 (허가정보·사용료 등) */
export const PUBLIC_PROPERTY_STRUCK_TABLE_CLASS =
  '[&_td]:text-slate-500 [&_td]:line-through [&_td]:decoration-red-500 [&_span.text-red-600]:!text-slate-500';
