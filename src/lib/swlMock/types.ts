/** params = request.params, request = 호출 전체 ({service, action, params, ...}) */
export type SwlMockHandler = (
  params: Record<string, unknown>,
  request: Record<string, unknown>
) => unknown;

/** 하수행정 시안 지도 좌표 (EPSG:5181, 의성 일대 하수관로 범위) */
export const SWL_MOCK_EXTENT_5181 = {
  minX: 334597,
  minY: 360257,
  maxX: 351784,
  maxY: 384524,
  centerX: 343191,
  centerY: 372391,
} as const;

/** 목업에 쓰는 읍면 이름 */
export const SWL_MOCK_EMDS = [
  '의성읍', '단촌면', '점곡면', '옥산면', '사곡면', '춘산면', '가음면', '금성면', '봉양면',
  '비안면', '구천면', '단밀면', '단북면', '안계면', '다인면', '신평면', '안평면', '안사면',
] as const;

/** 같은 입력에 같은 값을 내는 의사난수 (목업이 새로고침마다 바뀌지 않게) */
export function swlSeeded(seed: number): () => number {
  let s = (seed >>> 0) || 1;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}
