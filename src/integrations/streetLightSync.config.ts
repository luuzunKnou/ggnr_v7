/**
 * 공공 가로등 적재 설정 — 재난안전데이터공유플랫폼 DSSP-IF-00084 → layer.street_lamp.
 *
 * 일일 호출 한도 약 1000회라 전국(~2254페이지)을 하루에 끝낼 수 없다.
 * 하루 최대 STREET_LIGHT_SYNC_DAILY_PAGE_BUDGET 페이지만 받고, 다음 페이지는 DB 체크포인트에 저장한다.
 *
 * 프로젝트 runtime.env (경산 road_gs 에만 켬):
 *   STREET_LIGHT_SYNC=1
 *   STREET_LIGHT_SGG_NAME=경산시
 *   SGG_CODE=47290
 * common.runtime.env:
 *   STREETLIGHT_API_KEY=
 *
 * 스케줄: 매일 05:00 슬롯 — 스케줄러가 매월 1·2·3일(및 미완료 이어받기)만 실행.
 */
import type { SafetydataRefreshSchedule } from '@/integrations/safetydata.config';
import { readProjectRuntimeEnvVars } from '@/lib/runtimeEnvFile';

export const STREET_LIGHT_SYNC_API_URL = 'https://www.safetydata.go.kr/V2/api/DSSP-IF-00084';
/** 공개 조회용 최종 테이블 */
export const STREET_LIGHT_SYNC_TABLE = 'street_lamp';
/** 회차 중 누적 적재 (완료 시 최종 테이블로 교체) */
export const STREET_LIGHT_SYNC_STAGE_TABLE = 'street_lamp_stage';
/** 이어받기 상태 1행 */
export const STREET_LIGHT_SYNC_STATE_TABLE = 'street_lamp_sync_state';
export const STREET_LIGHT_SYNC_SOURCE = '재난안전데이터공유플랫폼';

/** 매일 05:00 (KST) 슬롯 — 매월 1·2·3일만 실제 실행 */
export const STREET_LIGHT_SYNC_SCHEDULE: Extract<SafetydataRefreshSchedule, { mode: 'daily' }> = {
  mode: 'daily',
  hour: 5,
  minute: 0,
};

/** 매월 적재 창: 1·2·3일 */
export const STREET_LIGHT_SYNC_MONTH_DAYS = [1, 2, 3] as const;
export const STREET_LIGHT_SYNC_OVERFLOW_DAY = 5;

export const STREET_LIGHT_SYNC_PAGE_SIZE = 1000;
/** 하루 최대 페이지 수 (플랫폼 일일 약 1000회 한도 여유) */
export const STREET_LIGHT_SYNC_DAILY_PAGE_BUDGET = 950;
export const STREET_LIGHT_SYNC_PAGE_DELAY_MS = 2000;
export const STREET_LIGHT_SYNC_RETRY_MAX = 8;
export const STREET_LIGHT_SYNC_RETRY_BASE_MS = 30_000;
export const STREET_LIGHT_SYNC_RETRY_MAX_MS = 180_000;
export const STREET_LIGHT_SYNC_REQUEST_TIMEOUT_MS = 90_000;

export type StreetLightSyncSettings = {
  enabled: boolean;
  apiKey: string;
  sggCode: string;
  ctpvCode: string;
  sggName: string;
};

function envValue(name: string, fileVars: Record<string, string>): string {
  const fromProc = (process.env[name] ?? '').trim();
  if (fromProc) return fromProc;
  return (fileVars[name] ?? '').trim();
}

export function resolveStreetLightSyncSettings(): StreetLightSyncSettings {
  const fileVars = readProjectRuntimeEnvVars();
  const flag = envValue('STREET_LIGHT_SYNC', fileVars).toLowerCase();
  const sgg = envValue('SGG_CODE', fileVars).replace(/\D/g, '');
  const sggCode = sgg.slice(0, 5);
  return {
    enabled: flag === '1' || flag === 'on' || flag === 'true' || flag === 'yes',
    apiKey: envValue('STREETLIGHT_API_KEY', fileVars),
    sggCode,
    ctpvCode: sggCode.slice(0, 2),
    sggName: envValue('STREET_LIGHT_SGG_NAME', fileVars),
  };
}

export function describeStreetLightSyncMissing(s: StreetLightSyncSettings): string | null {
  if (!s.apiKey) return 'STREETLIGHT_API_KEY 없음(common.runtime.env)';
  if (s.sggCode.length !== 5) return 'SGG_CODE(시군구 5자리) 없음';
  return null;
}
