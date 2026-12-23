import { notifyAuthRequired } from '@/lib/authRequiredEvent';
import { withBasePath } from '@/lib/basePath';
import { bootSharedReadKey, shareBootRead } from '@/lib/mapBootShare';
/**
 * 하수행정 시안(system=swlAdmin) 여부. swlMock 은 tables.json 을 import 하므로
 * 정적 import 하면 모든 페이지 번들에 tables.json 이 들어가, dev 에서 그 파일이 저장될 때마다
 * 전체 새로고침(Fast Refresh full reload)이 일어난다. 그래서 해당 화면에서만 동적으로 불러온다.
 */
function isSwlMockPage(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return new URLSearchParams(window.location.search).get('system') === 'swlAdmin';
  } catch {
    return false;
  }
}

/** 호출 시점에 basePath 반영 (모듈 로드 시점 고정 방지) */
function apiBaseUrl(): string {
  return withBasePath('/api');
}

/**
 * 인증 토큰 가져오기 (나중에 구현)
 */
function getAuthToken(): string {
  // TODO: localStorage 또는 cookie에서 토큰 가져오기
  if (typeof window !== 'undefined') {
    // 예시: localStorage.getItem('authToken')
    return '';
  }
  return '';
}

/**
 * 세션 클리어 (나중에 구현)
 */
function clearSession(): void {
  // TODO: 세션 클리어 로직
  if (typeof window !== 'undefined') {
    // localStorage.clear();
    // window.location.href = '/login';
  }
}

/** Next 오버레이가 객체를 {}로 보여 한 줄 문자열만 남긴다. */
function logApiCallError(info: Record<string, unknown>): void {
  try {
    console.error('API call error', JSON.stringify(info));
  } catch {
    console.error('API call error', String(info?.message ?? info?.error ?? 'unknown'));
  }
}

function requestMeta(request?: any): { service?: string; action?: string } {
  if (!request || typeof request !== 'object') return {};
  const service = request.service != null ? String(request.service) : undefined;
  const action = request.action != null ? String(request.action) : undefined;
  return {
    ...(service ? { service } : {}),
    ...(action ? { action } : {}),
  };
}

/**
 * 같은 요청이 이미 진행 중이면 그 결과를 같이 받는 조회 전용 API.
 * 화면 곳곳의 훅이 mount 때 각자 호출해 같은 요청이 한꺼번에 나가는 것을 막는다.
 * 응답이 끝난 뒤의 호출은 새로 요청하므로 최신값이 필요한 reload에는 영향이 없다.
 * 조회만 하고 서버 상태를 바꾸지 않는 action만 추가할 것.
 */
const IN_FLIGHT_SHARED_ACTIONS: ReadonlySet<string> = new Set([
  'configService.getSystemList',
  'permissionService.getMyAccessSnapshot',
]);
const inFlightShared = new Map<string, Promise<unknown>>();

function inFlightKey(
  api: string,
  method: 'GET' | 'POST',
  request: unknown,
  requestOptions?: { signal?: AbortSignal }
): string | null {
  if (method !== 'POST' || requestOptions?.signal) return null;
  if (!request || typeof request !== 'object') return null;
  const req = request as { service?: unknown; action?: unknown; params?: unknown };
  const service = req.service != null ? String(req.service) : '';
  const action = req.action != null ? String(req.action) : '';
  if (!IN_FLIGHT_SHARED_ACTIONS.has(`${service}.${action}`)) return null;
  try {
    return `${api}|${service}.${action}|${JSON.stringify(req.params ?? {})}`;
  } catch {
    return null;
  }
}

/** 호출자마다 결과를 따로 받도록 복사(한 호출자가 값을 바꿔도 다른 호출자에 영향 없음) */
function cloneJson<T>(value: T): T {
  try {
    return JSON.parse(JSON.stringify(value)) as T;
  } catch {
    return value;
  }
}

/**
 * 기본 API 호출 함수
 */
export function call(
  api: string,
  method: 'GET' | 'POST',
  request?: any,
  requestOptions?: { signal?: AbortSignal; fresh?: boolean }
): Promise<any> {
  const shareKey =
    method === 'POST' && !requestOptions?.signal && requestOptions?.fresh !== true
      ? bootSharedReadKey(request)
      : null;
  if (shareKey) {
    return shareBootRead(shareKey, () =>
      call(api, method, request, { ...requestOptions, fresh: true })
    );
  }
  // 하수행정 시안(system=swlAdmin)은 서버를 부르지 않고 목업으로 답한다
  if (isSwlMockPage()) {
    return import('@/lib/swlMock').then(
      ({ swlMockCall }) =>
        swlMockCall(request) ?? callShared(api, method, request, requestOptions)
    );
  }
  return callShared(api, method, request, requestOptions);
}

/* eslint-disable @typescript-eslint/no-explicit-any -- 기존 call 시그니처와 동일 */
function callShared(
  api: string,
  method: 'GET' | 'POST',
  request?: any,
  requestOptions?: { signal?: AbortSignal }
): Promise<any> {
  const key = inFlightKey(api, method, request, requestOptions);
  if (key == null) return callRaw(api, method, request, requestOptions);
  let shared = inFlightShared.get(key);
  if (!shared) {
    shared = callRaw(api, method, request, requestOptions).finally(() => {
      inFlightShared.delete(key);
    });
    inFlightShared.set(key, shared);
  }
  return shared.then(cloneJson);
}
/* eslint-enable @typescript-eslint/no-explicit-any */

/* eslint-disable @typescript-eslint/no-explicit-any -- 기존 call 시그니처와 동일 */
function callRaw(
  api: string,
  method: 'GET' | 'POST',
  request?: any,
  requestOptions?: { signal?: AbortSignal }
): Promise<any> {
/* eslint-enable @typescript-eslint/no-explicit-any */
  const authToken = getAuthToken();
  const meta = requestMeta(request);
  let url = apiBaseUrl() + api;

  const fetchOptions: RequestInit = {
    method,
    cache: 'no-store',
    credentials: 'include',
    signal: requestOptions?.signal,
    headers: {
      'Content-Type': 'application/json',
      ...(authToken && { Authorization: `Bearer ${authToken}` }),
    },
  };

  if (request) {
    if (method === 'GET') {
      // GET 요청은 URL 파라미터로 전달
      const params = new URLSearchParams();
      if (typeof request === 'object') {
        Object.keys(request).forEach((key) => {
          if (request[key] !== undefined && request[key] !== null) {
            params.append(key, typeof request[key] === 'object' ? JSON.stringify(request[key]) : String(request[key]));
          }
        });
      }
      url = `${apiBaseUrl()}${api}?${params.toString()}`;
    } else {
      // POST 요청은 body로 전달
      if (typeof request === 'object') {
        fetchOptions.body = JSON.stringify(request);
      } else {
        fetchOptions.body = request;
      }
    }
  }

  return fetch(url, fetchOptions)
    .then((response) => {
      if (response.status === 401 || response.status === 403) {
        clearSession();
        if (response.status === 401) notifyAuthRequired();
        const err = new Error(
          response.status === 401 ? '로그인이 필요합니다.' : '권한이 없습니다.'
        ) as Error & { status: number };
        err.status = response.status;
        return Promise.reject(err);
      }

      return response.text().then((text) => {
        let json: any;
        try {
          json = text ? JSON.parse(text) : {};
        } catch {
          const err = {
            ...meta,
            url,
            method,
            httpStatus: response.status,
            message: 'Response is not JSON',
            bodyTextSnippet: text?.slice(0, 300),
            __apiLogged: true,
          };
          logApiCallError(err);
          return Promise.reject(err);
        }
        if (!response.ok) {
          const isEmptyObject =
            json != null &&
            typeof json === 'object' &&
            !Array.isArray(json) &&
            Object.keys(json as Record<string, unknown>).length === 0;
          const payload =
            json && typeof json === 'object'
              ? {
                  ...meta,
                  url,
                  method,
                  httpStatus: response.status,
                  httpStatusText: response.statusText,
                  ...(json as Record<string, unknown>),
                  ...(isEmptyObject ? { bodyTextSnippet: text?.slice(0, 300) } : {}),
                  __apiLogged: true,
                }
              : {
                  ...meta,
                  url,
                  method,
                  httpStatus: response.status,
                  httpStatusText: response.statusText,
                  body: json,
                  __apiLogged: true,
                };
          logApiCallError(payload);
          const rejectVal =
            json && typeof json === 'object'
              ? { ...(json as Record<string, unknown>), httpStatus: response.status, __apiLogged: true }
              : { httpStatus: response.status, error: String(json), __apiLogged: true };
          return Promise.reject(rejectVal);
        }
        return json;
      });
    })
    .catch((error) => {
      if (error?.name === 'AbortError') {
        return Promise.reject(error);
      }
      if (error?.status === 401 || error?.status === 403) {
        return Promise.reject(error);
      }
      // then 절에서 이미 남긴 HTTP/파싱 오류는 재로깅하지 않음 (Next Issues 중복 방지)
      if (error && typeof error === 'object' && (error as { __apiLogged?: boolean }).__apiLogged) {
        return Promise.reject(error);
      }
      const msg =
        error?.message ??
        error?.error ??
        (typeof error === 'object' && error !== null ? JSON.stringify(error) : String(error));
      logApiCallError({ ...meta, url, method, message: msg });
      return Promise.reject(error);
    });
}

/**
 * 데이터 추가
 */
export function callInsert(
  api: string,
  param: any,
  successFunction?: (response: any) => void,
  handleOpen?: () => void,
  errorFunction?: (error: any) => void
): void {
  call(api, 'POST', param)
    .then((response) => {
      if (response.message === 'OK' || response.success) {
        if (typeof successFunction === 'function') successFunction(response);
        if (typeof handleOpen === 'function') handleOpen();
      }
    })
    .catch((response) => {
      if (typeof errorFunction === 'function') errorFunction(response);
      console.error('Insert error:', response);
    });
}

/**
 * 데이터 수정
 */
export function callUpdate(
  api: string,
  param: any,
  successFunction?: (response: any) => void,
  handleOpen?: () => void,
  errorFunction?: (error: any) => void
): void {
  call(api, 'POST', param)
    .then((response) => {
      if (response.message === 'OK' || response.success) {
        if (typeof successFunction === 'function') successFunction(response);
        if (typeof handleOpen === 'function') handleOpen();
      }
    })
    .catch((response) => {
      if (typeof errorFunction === 'function') errorFunction(response);
      console.error('Update error:', response);
    });
}

/**
 * 데이터 삭제
 */
export function callDelete(
  api: string,
  param: any,
  successFunction?: () => void,
  handleOpen?: () => void,
  errorFunction?: () => void,
  confirmRequired: boolean = true
): void {
  if (!confirmRequired || window.confirm('정말로 삭제하시겠습니까?')) {
    call(api, 'POST', param)
      .then((response) => {
        if (response.message === 'OK' || response.success) {
          if (typeof successFunction === 'function') successFunction();
          if (typeof handleOpen === 'function') handleOpen();
        }
      })
      .catch((response) => {
        if (typeof errorFunction === 'function') errorFunction();
        console.error('Delete error:', response);
      });
  }
}

/**
 * 동기식 API 호출 (나중에 필요시 구현)
 */
export function asyncCall(api: string, method: 'GET' | 'POST', request?: any): any {
  // TODO: 동기식 호출 구현 (jQuery 대신 다른 방법 사용)
  console.warn('asyncCall is not implemented yet');
  return null;
}
