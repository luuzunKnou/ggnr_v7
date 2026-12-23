'use client';
/**
 * 현재 사용자의 나의지도 레이어 테이블명 목록 (지도 클릭 → 나의지도 상세 패널 분기용).
 * 목록 패널이 불러올 때 갱신하고, 아직 불러온 적이 없으면 한 번만 서버에서 받아 온다.
 */
import { call } from '@/lib/api';

/** 지도에서 나의지도 레이어 도형을 클릭했을 때 발생하는 이벤트 */
export const MY_MAP_IDENTIFY_PICK_EVENT = 'ggnr:myMapIdentifyPick';
export type MyMapIdentifyPickDetail = {
  tableName: string;
  row: Record<string, unknown>;
};

const names = new Set<string>();
let loaded = false;
let pending: Promise<void> | null = null;

export function setMyMapTableNames(tableNames: string[]): void {
  names.clear();
  for (const n of tableNames) {
    const t = String(n ?? '').trim().toLowerCase();
    if (t) names.add(t);
  }
  loaded = true;
}

async function ensureLoaded(): Promise<void> {
  if (loaded) return;
  if (!pending) {
    pending = call('', 'POST', { service: 'myMapService', action: 'listMyLayers', params: { q: '' } })
      .then((res) => {
        const data = res?.data ?? res;
        const layers = Array.isArray(data?.layers) ? (data.layers as Array<{ tableName?: string }>) : [];
        setMyMapTableNames(layers.map((l) => String(l.tableName ?? '')));
      })
      .catch(() => {
        // 로그인 전·권한 없음 등: 나의지도 레이어 없음으로 본다.
        // 클릭마다 다시 조회하지 않도록 빈 목록으로 확정하고, 목록 패널이 열리면 갱신된다.
        setMyMapTableNames([]);
      })
      .finally(() => {
        pending = null;
      });
  }
  await pending;
}

/** 식별 결과 레이어 중 나의지도 레이어(도형 있음)를 찾는다. 없으면 null */
export async function findMyMapIdentifyHit<T extends { tableName: string; features: unknown[] }>(
  results: T[]
): Promise<T | null> {
  if (results.length === 0) return null;
  await ensureLoaded();
  if (names.size === 0) return null;
  return results.find((r) => r.features.length > 0 && names.has(String(r.tableName ?? '').trim().toLowerCase())) ?? null;
}
