/** 침수 시뮬레이션 — 서버·화면 공용 형식 */

export type FloodDistrict = {
  /** 배수분구 행 식별(ogc_fid 또는 gid) */
  key: string;
  name: string;
  /** 대장 배수분구 면적(단위 미확정, 표시용) */
  ledgerArea: number | null;
  /** 도형 면적 ㎡ */
  areaM2: number;
  /** 대장 유출계수 */
  runoffCoef: number | null;
  /** 대장 5년·10년 빈도 강우강도 mm/hr */
  rain5y: number | null;
  rain10y: number | null;
  riverName: string;
  /** 경계 링(경위도) — 다중 폴리곤은 외곽 링만 */
  rings: [number, number][][];
};

export type FloodSimParams = {
  districtKey: string;
  /** 강우강도 mm/hr */
  rainMmHr: number;
  /** 지속시간 분 */
  durationMin: number;
  /** 유출계수(대장값 없을 때 또는 사용자 수정) */
  runoffCoef: number;
  /** 맨홀 1개 배수량 ㎥/s (가정값) */
  perManholeM3s: number;
  /** 빗물받이 1개 배수량 ㎥/s (가정값) */
  perInletM3s: number;
  /** 펌프 배수량 ㎥/s (가정값) */
  pumpM3s: number;
};

export type FloodPipeSummary = {
  count: number;
  totalLengthM: number;
  maxDiameterMm: number | null;
  /** 출구 관 수 */
  outletCount: number;
  /** 출구 관 판정 방식 */
  outletMethod: 'boundary' | 'largest' | 'none';
  /** 구배 대장값 없이 관저고·기본값으로 대체한 관 수 */
  slopeFallbackCount: number;
  /** 단면 정보가 없어 계산에서 뺀 관 수 */
  noSectionCount: number;
};

export type FloodSimResult = {
  district: Pick<FloodDistrict, 'key' | 'name' | 'areaM2'>;
  params: FloodSimParams;
  /** 빗물 유입량 ㎥/s (합리식) */
  inflowM3s: number;
  /** 관로 배수능력 ㎥/s (매닝, 만관) */
  pipeCapacityM3s: number;
  /** 유입구 배수능력 ㎥/s (가정값) */
  inletCapacityM3s: number;
  pumpM3s: number;
  /** 인공배수량 = min(관로, 유입구) + 펌프 */
  drainM3s: number;
  bottleneck: 'pipe' | 'inlet';
  /** 배수 여유율 = 인공배수량 / 유입량 */
  marginRatio: number;
  grade: '안전' | '주의' | '위험';
  excessM3s: number;
  excessVolumeM3: number;
  pipes: FloodPipeSummary;
  manholeCount: number;
  inletCount: number;
  /** 집계에 쓰지 못한 테이블·컬럼 안내 */
  notes: string[];
};
