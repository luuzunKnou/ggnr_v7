/**
 * 하수행정(swlAdmin) 프론트 시안 목업.
 * SWL_ADMIN_MOCK_ENABLED=false(기본)이면 동작하지 않고 실제 API·GeoServer를 쓴다.
 * true일 때만 system=swlAdmin 에서, shouldMockSwlCall 에 해당하는 호출만 목업이 답하고 나머지는 실제 서버로 간다.
 * 핸들러 키는 'service.action'.
 */
import { swlNetworkMockHandlers } from './networkMock';
import { swlFacilityMockHandlers } from './facilityMock';
import { swlConsMockHandlers } from './consMock';
import { swlSpatialMockHandlers } from './spatialMock';
import { swlCommonMockHandlers } from './commonMock';
import { swlComplaintMockHandlers } from './complaintMock';
import type { SwlMockHandler } from './types';
import { SWL_EQUIP_TABLE_PREFIX, SWL_EQUIP_TYPES, loadSwlAssets } from './assetMock';
import { SWL_ADMIN_MOCK_ENABLED } from './swlMockEnabled';

export { SWL_ADMIN_MOCK_ENABLED } from './swlMockEnabled';

const HANDLERS: Record<string, SwlMockHandler> = {
  ...swlCommonMockHandlers,
  ...swlNetworkMockHandlers,
  ...swlFacilityMockHandlers,
  ...swlConsMockHandlers,
  ...swlSpatialMockHandlers,
  ...swlComplaintMockHandlers,
};

/**
 * 하수행정 시안: 지도·목록은 실제 서버·DB 기준이고, 아래에 해당하는 호출만 목업으로 답한다.
 *  - 설비관리(swl_eqp_* 테이블): 탭·목록·속성·지도 클릭 조회
 *  - 이력 카드(safedataHistoryService.listByFacility, swl_* 테이블)
 * 내부시설·공정·구축물·건물·기술진단 이력 탭은 서비스 호출 없이 assetMock·swlPlantInnerSample 을 직접 읽는다.
 */
const EQUIP_KOR_NAMES = new Set(SWL_EQUIP_TYPES.map((e) => e.kor));
function shouldMockSwlCall(service: string, action: string, params: Record<string, unknown>): boolean {
  const key = `${service}.${action}`;
  if (key === 'wtlFacilityService.listAdminTabs') return String(params.key ?? '').trim() === 'swlEquipment';
  if (key === 'wtlFacilityService.listEquipmentTabs') return true;
  if (key === 'wtlFacilityService.listFacilitySources') return EQUIP_KOR_NAMES.has(String(params.korName ?? '').trim());
  if (key === 'safedataHistoryService.listByFacility') {
    return String(params.hisGubun ?? '').trim().toLowerCase().replace(/^.*\./, '').startsWith('swl_');
  }
  // 설비 테이블이 파라미터에 들어 있는 목록·속성·클릭 조회·컬럼 정보
  try {
    return JSON.stringify(params).toLowerCase().includes(SWL_EQUIP_TABLE_PREFIX);
  } catch {
    return false;
  }
}

/**
 * DB·GeoServer 없이 tables.json만 읽는 호출 — 지하시설물 카탈로그(하수·배수설비 그룹) 구성에 필요.
 * 가로채면 빈 응답이라 «하수» 그룹이 통째로 빠진다.
 */
const PASS_ACTIONS = new Set(['devTestService.getDefineLayerTables']);

/** 빈 응답 — 목록·건수 계열 화면이 깨지지 않을 기본 모양 */
export function swlEmpty(): Record<string, unknown> {
  return { success: true, rows: [], items: [], list: [], data: [], total: 0, totalCount: 0 };
}

export function isSwlMockActive(): boolean {
  if (!SWL_ADMIN_MOCK_ENABLED) return false;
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
  if (!service) return undefined;
  if (PASS_ACTIONS.has(key)) return undefined;
  const params = (r.params && typeof r.params === 'object' ? r.params : {}) as Record<string, unknown>;
  const handler = HANDLERS[key];
  if (!handler || !shouldMockSwlCall(service, action, params)) return undefined;
  // 처리장 자산 자료(의성 자산등록양식)를 먼저 불러 둔다 — 시설관리·설비관리 목업이 동기로 쓴다
  const ready = loadSwlAssets().catch(() => null);
  return new Promise((resolve, reject) => {
    // 실제 호출처럼 한 박자 늦게 답한다 (로딩 표시가 깜박이지 않게)
    setTimeout(() => {
      void ready.then(() => {
        try {
          resolve(handler(params, r as Record<string, unknown>));
        } catch (e) {
          reject(e);
        }
      });
    }, 120);
  });
}
