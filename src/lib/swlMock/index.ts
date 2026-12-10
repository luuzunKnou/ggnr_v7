/**
 * 하수행정(swlAdmin) 프론트 시안 — 서버·DB를 부르지 않고 목업 응답을 돌려준다.
 * 주소가 /map?system=swlAdmin 일 때만 동작하고, 서비스 호출을 전부 가로챈다(GeoServer는 middleware에서 막음).
 * 핸들러 키는 'service.action'. 등록되지 않은 action은 빈 응답(swlEmpty)으로 답한다.
 */
import { swlNetworkMockHandlers } from './networkMock';
import { swlFacilityMockHandlers } from './facilityMock';
import { swlConsMockHandlers } from './consMock';
import { swlSpatialMockHandlers } from './spatialMock';
import { swlCommonMockHandlers } from './commonMock';
import { swlComplaintMockHandlers } from './complaintMock';
import type { SwlMockHandler } from './types';
import { loadSwlAssets } from './assetMock';

const HANDLERS: Record<string, SwlMockHandler> = {
  ...swlCommonMockHandlers,
  ...swlNetworkMockHandlers,
  ...swlFacilityMockHandlers,
  ...swlConsMockHandlers,
  ...swlSpatialMockHandlers,
  ...swlComplaintMockHandlers,
};

/**
 * 하수행정 시안에서는 DB를 읽는 서비스 호출을 전부 가로챈다.
 * 통과: configService(설정 파일 읽기), permissionService(로그인 권한 — 메뉴 표시용)
 */
const PASS_SERVICES = new Set(['configService', 'permissionService']);

/** 빈 응답 — 목록·건수 계열 화면이 깨지지 않을 기본 모양 */
export function swlEmpty(): Record<string, unknown> {
  return { success: true, rows: [], items: [], list: [], data: [], total: 0, totalCount: 0 };
}

export function isSwlMockActive(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return new URLSearchParams(window.location.search).get('system') === 'swlAdmin';
  } catch {
    return false;
  }
}

/** 가로챌 호출이면 목업 Promise, 아니면 undefined */
export function swlMockCall(request: unknown): Promise<unknown> | undefined {
  if (!isSwlMockActive()) return undefined;
  if (!request || typeof request !== 'object') return undefined;
  const r = request as { service?: unknown; action?: unknown; params?: unknown };
  const service = String(r.service ?? '');
  const action = String(r.action ?? '');
  const key = `${service}.${action}`;
  if (!service || PASS_SERVICES.has(service)) return undefined;
  const handler = HANDLERS[key];
  const params = (r.params && typeof r.params === 'object' ? r.params : {}) as Record<string, unknown>;
  // 처리장 자산 자료(의성 자산등록양식)를 먼저 불러 둔다 — 시설관리·설비관리 목업이 동기로 쓴다
  const ready = loadSwlAssets().catch(() => null);
  return new Promise((resolve, reject) => {
    // 실제 호출처럼 한 박자 늦게 답한다 (로딩 표시가 깜박이지 않게)
    setTimeout(() => {
      void ready.then(() => {
        try {
          resolve(handler ? handler(params, r as Record<string, unknown>) : swlEmpty());
        } catch (e) {
          reject(e);
        }
      });
    }, 120);
  });
}
