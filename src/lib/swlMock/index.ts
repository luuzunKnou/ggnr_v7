/**
 * 하수행정(swlAdmin) 프론트 시안 — 서버·DB를 부르지 않고 목업 응답을 돌려준다.
 * 주소가 /map?system=swlAdmin 일 때만 동작하고, 아래 서비스 호출을 가로챈다.
 * 핸들러 키는 'service.action'. 등록되지 않은 action은 빈 응답(swlEmpty)으로 답한다.
 */
import { swlNetworkMockHandlers } from './networkMock';
import { swlFacilityMockHandlers } from './facilityMock';
import { swlConsMockHandlers } from './consMock';
import { swlSpatialMockHandlers } from './spatialMock';
import { swlCommonMockHandlers } from './commonMock';
import type { SwlMockHandler } from './types';

const HANDLERS: Record<string, SwlMockHandler> = {
  ...swlCommonMockHandlers,
  ...swlNetworkMockHandlers,
  ...swlFacilityMockHandlers,
  ...swlConsMockHandlers,
  ...swlSpatialMockHandlers,
};

/** 하수행정 시안에서 가로채는 서비스 (지도 배경·스타일·로그인 등 공통 서비스는 제외) */
const MOCKED_SERVICES = new Set([
  'wtlNetworkService',
  'wtlFacilityService',
  'consDataAsService',
  'consAlertService',
  'swlSpatialService',
  'elevationService',
  'dataHistoryService',
  'safedataHistoryService',
  'layerRowService',
  'privateLandAnalysisService',
  'riverBasicPlanService',
  'wtlOutageService',
  'digitalMapService',
]);

/** devTestService 중 DB를 읽는 action만 가로챔 (GeoServer 스타일 등은 그대로) */
const MOCKED_ACTIONS = new Set([
  'devTestService.getEmdRiOptions',
  'devTestService.getRiOptionsByEmd',
  'devTestService.getEmdGeometry',
  'devTestService.getRiGeometry',
  'devTestService.unionWkts5181',
  'orthophotoService.listOrthophotoTileOutputs',
]);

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
  if (!MOCKED_SERVICES.has(service) && !MOCKED_ACTIONS.has(key)) return undefined;
  const handler = HANDLERS[key];
  const params = (r.params && typeof r.params === 'object' ? r.params : {}) as Record<string, unknown>;
  return new Promise((resolve, reject) => {
    // 실제 호출처럼 한 박자 늦게 답한다 (로딩 표시가 깜박이지 않게)
    setTimeout(() => {
      try {
        resolve(handler ? handler(params, r as Record<string, unknown>) : swlEmpty());
      } catch (e) {
        reject(e);
      }
    }, 120);
  });
}
