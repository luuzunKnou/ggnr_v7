import { spfAwareSrid } from '@/lib/smallPublicTypeTables'

/** 이 프로젝트 레이어의 기본 저장 좌표계. 메타가 비어 있으면 이 값으로 읽는다. */
export const PROJECT_LAYER_SRID = 5181

/**
 * 데이터조회가 읽을 좌표계.
 * 테이블에 적힌 값을 쓰고, 비어 있으면 5181. 소규모공공시설은 올린 좌표(5187)를 따른다.
 */
export function readLayerSrid(table: string, catalogSrid: unknown): number {
  const n = Number(catalogSrid)
  const declared = Number.isFinite(n) && n > 0 ? Math.floor(n) : PROJECT_LAYER_SRID
  return spfAwareSrid(table, declared)
}
