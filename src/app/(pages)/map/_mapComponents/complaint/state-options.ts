/**
 * 민원 검색필터 / 이력 추가·수정 에서 쓰는 상태 옵션 (점검, 처리중, 완료)
 * 검색필터·추가·수정 UI에서 이 배열을 공유합니다.
 */
export const COMPLAINT_STATE_OPTIONS = ['접수', '점검', '처리중', '완료'] as const;

export type ComplaintStateOption = (typeof COMPLAINT_STATE_OPTIONS)[number];

/** 상태별 스타일 — 라이트 유지, dark/dark_v2 는 반투명 배경·밝은 글자 */
const stateStyleMap: Record<string, { bg: string; text: string; border: string }> = {
  접수: {
    bg: 'bg-blue-50/90 dark:bg-blue-500/15',
    text: 'text-[#1D6AE3] dark:text-blue-300',
    border: 'border-[#1D6AE3]/30 dark:border-blue-400/35',
  },
  점검: {
    bg: 'bg-violet-50/90 dark:bg-violet-500/15',
    text: 'text-violet-600 dark:text-violet-300',
    border: 'border-violet-600/30 dark:border-violet-400/35',
  },
  처리중: {
    bg: 'bg-orange-50/90 dark:bg-orange-500/15',
    text: 'text-orange-600 dark:text-orange-300',
    border: 'border-orange-600/30 dark:border-orange-400/35',
  },
  지연: {
    bg: 'bg-red-50/90 dark:bg-red-500/15',
    text: 'text-red-600 dark:text-red-300',
    border: 'border-red-500/35 dark:border-red-400/35',
  },
  완료: {
    bg: 'bg-green-50/90 dark:bg-green-500/15',
    text: 'text-green-600 dark:text-green-300',
    border: 'border-green-600/30 dark:border-green-400/35',
  },
};

const defaultStyle = { bg: 'bg-muted/80', text: 'text-muted-foreground', border: 'border-border' };

export function getStateStyle(state: string | null): { bg: string; text: string; border: string } {
  return state ? stateStyleMap[state] ?? defaultStyle : defaultStyle;
}

/*
 * 참고: 기존 stateStyleMap 전체 (색상 보관용, 필요 시 복원)
 * - 접수: { bg: 'bg-blue-50/90', text: 'text-[#1D6AE3]', border: 'border-[#1D6AE3]/30' },
 * - 점검·처리중·완료 border: text 색 /30 (접수와 동일 대비)
 */
