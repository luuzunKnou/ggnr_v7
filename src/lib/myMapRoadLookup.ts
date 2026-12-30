/**
 * 나의지도 — 도로명 주소 → 필지 번호(PNU) (VWorld 검색). 서버 전용.
 *
 * 필지 매칭(myMapAddressResolve)은 지번으로만 필지를 찾는다. 도로명 주소만 있는 행은 VWorld 검색(road)이
 * 알려 주는 «그 건물이 있는 필지 번호»를 받아 같은 필지 테이블에서 도형을 찾는다.
 * - 검색 결과가 직접 알려 주는 필지 번호만 쓴다 (좌표를 역지오코딩해 근처 필지를 고르는 추정은 하지 않는다)
 * - 이 시스템의 시군 안의 도로명 주소만 받는다 (같은 도로명이 다른 시군에 있어도 섞이지 않게)
 * - 조회 결과는 서버가 떠 있는 동안 기억한다 (같은 주소를 다시 조회하지 않음)
 */
import { pool } from '@/database/db';
import { fetchRoadAddressHits } from '@/lib/vworldAddressServer';

const CACHE_MAX = 5000;
/** 도로명 주소 → 이 시스템 시군 안의 필지 번호들 (연결 문제로 조회하지 못한 것은 기억하지 않는다) */
const cache = new Map<string, string[]>();

let sggNamesCache: string[] | null = null;
/** 이 시스템의 시군 이름 (public_layer.sgg) */
async function loadSystemSgg(): Promise<string[]> {
  if (sggNamesCache) return sggNamesCache;
  try {
    const r = await pool.query(`SELECT sgg_nm FROM public_layer.sgg ORDER BY sgg_nm`);
    sggNamesCache = (r.rows as Array<{ sgg_nm?: string }>).map((x) => String(x.sgg_nm ?? '').trim()).filter(Boolean);
  } catch {
    sggNamesCache = [];
  }
  return sggNamesCache;
}

/** 도로명 주소가 이 시스템 시군 이름을 포함하는지 («경상북도 의성군 …» ↔ «의성군») */
function inSystemSgg(road: string, sgg: string[]): boolean {
  return sgg.some((n) => road.includes(n));
}

export type RoadLookupStats = {
  /** VWorld 에 실제로 조회한 횟수 */
  looked: number;
  /** 필지 번호를 받아 온 주소 수 */
  converted: number;
  /** 연결·키 문제로 조회하지 못했는지 */
  networkError: boolean;
};

/**
 * 도로명 주소 조회기. 연결 문제가 연달아 3번 나면 이후는 조회하지 않는다 (null).
 * @returns 함수: 필지 번호 목록(없으면 []), 조회 불가면 null
 */
export function createRoadLookup(stats?: RoadLookupStats): (address: string) => Promise<string[] | null> {
  let consecutiveErrors = 0;
  return async (address: string) => {
    if (consecutiveErrors >= 3) return null;
    const key = address.trim();
    const hit = cache.get(key);
    if (hit) return hit;
    const sgg = await loadSystemSgg();
    // 주소에 시군 이름이 이미 있으면 그대로, 없으면 이 시스템 시군을 붙여 검색한다
    const hasSgg = inSystemSgg(key, sgg);
    const queries = hasSgg || sgg.length === 0 ? [key] : sgg.map((n) => `${n} ${key}`);
    for (const q of queries) {
      if (stats) stats.looked++;
      const res = await fetchRoadAddressHits(q);
      if (res.networkError) {
        consecutiveErrors++;
        if (stats) stats.networkError = true;
        return null;
      }
      consecutiveErrors = 0;
      // 주소에 읍·면·동이 적혀 있으면 검색 결과의 도로명 주소도 그 읍·면·동이어야 한다
      // (VWorld 검색은 «의성읍 의성로 1» 에서 읍면을 무시하고 다른 면의 같은 도로명을 줄 수 있다)
      const emdTokens = key.match(/[가-힣]{1,6}(?:읍|면|동)(?=\s|\d|$)/gu) ?? [];
      const own = res.hits.filter(
        (h) =>
          (sgg.length === 0 || inSystemSgg(h.road, sgg)) &&
          emdTokens.every((t) => h.road.includes(` ${t} `) || h.road.includes(` ${t}`))
      );
      const pnus = [...new Set(own.map((h) => h.pnu))];
      if (pnus.length > 0) {
        if (stats) stats.converted++;
        if (cache.size >= CACHE_MAX) cache.clear();
        cache.set(key, pnus);
        return pnus;
      }
    }
    if (cache.size >= CACHE_MAX) cache.clear();
    cache.set(key, []);
    return [];
  };
}
