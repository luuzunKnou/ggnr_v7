/**
 * 공공 보안등 적재 설정 — DSSP-IF-00083 → layer.safemap.
 *
 * 일일 호출 한도(~1000) 때문에 매월 1·2·3일에 하루분씩 나눠 받는다.
 *
 * 프로젝트 runtime.env (경산 road_gs 에만 켬):
 *   SECURITY_LIGHT_SYNC=1
 *   SECURITY_LIGHT_SGG_NAME=경산시
 *   SGG_CODE=47290
 * common.runtime.env:
 *   SECULIGHT_API_KEY=
 */
import type { SafetydataRefreshSchedule } from '@/integrations/safetydata.config';
import { readProjectRuntimeEnvVars } from '@/lib/runtimeEnvFile';

export const SECURITY_LIGHT_SYNC_API_URL = 'https://www.safetydata.go.kr/V2/api/DSSP-IF-00083';
export const SECURITY_LIGHT_SYNC_TABLE = 'safemap';
export const SECURITY_LIGHT_SYNC_STAGE_TABLE = 'safemap_stage';
export const SECURITY_LIGHT_SYNC_STATE_TABLE = 'security_light_sync_state';
export const SECURITY_LIGHT_SYNC_SOURCE = '재난안전데이터공유플랫폼';

/** 매일 03:00 슬롯 — 스케줄러가 매월 1·2·3일(및 미완료 시 이어받기)만 실행 */
export const SECURITY_LIGHT_SYNC_SCHEDULE: Extract<SafetydataRefreshSchedule, { mode: 'daily' }> = {
  mode: 'daily',
  hour: 3,
  minute: 0,
};

/** 매월 적재 창: 1·2·3일 */
export const SECURITY_LIGHT_SYNC_MONTH_DAYS = [1, 2, 3] as const;
/** 창 이후에도 in_progress 면 이 날짜까지 이어받기 허용 */
export const SECURITY_LIGHT_SYNC_OVERFLOW_DAY = 5;

export const SECURITY_LIGHT_SYNC_PAGE_SIZE = 1000;
export const SECURITY_LIGHT_SYNC_DAILY_PAGE_BUDGET = 950;
export const SECURITY_LIGHT_SYNC_PAGE_DELAY_MS = 2000;
export const SECURITY_LIGHT_SYNC_RETRY_MAX = 8;
export const SECURITY_LIGHT_SYNC_RETRY_BASE_MS = 30_000;
export const SECURITY_LIGHT_SYNC_RETRY_MAX_MS = 180_000;
export const SECURITY_LIGHT_SYNC_REQUEST_TIMEOUT_MS = 90_000;

export type SecurityLightSyncSettings = {
  enabled: boolean;
  apiKey: string;
  sggCode: string;
  sggName: string;
};

function envValue(name: string, fileVars: Record<string, string>): string {
  const fromProc = (process.env[name] ?? '').trim();
  if (fromProc) return fromProc;
  return (fileVars[name] ?? '').trim();
}

export function resolveSecurityLightSyncSettings(): SecurityLightSyncSettings {
  const fileVars = readProjectRuntimeEnvVars();
  const flag = envValue('SECURITY_LIGHT_SYNC', fileVars).toLowerCase();
  const sgg = envValue('SGG_CODE', fileVars).replace(/\D/g, '');
  return {
    enabled: flag === '1' || flag === 'on' || flag === 'true' || flag === 'yes',
    apiKey: envValue('SECULIGHT_API_KEY', fileVars),
    sggCode: sgg.slice(0, 5),
    sggName: envValue('SECURITY_LIGHT_SGG_NAME', fileVars),
  };
}

export function describeSecurityLightSyncMissing(s: SecurityLightSyncSettings): string | null {
  if (!s.apiKey) return 'SECULIGHT_API_KEY 없음(common.runtime.env)';
  if (s.sggCode.length !== 5) return 'SGG_CODE(시군구 5자리) 없음';
  if (!s.sggName) return 'SECURITY_LIGHT_SGG_NAME 없음';
  return null;
}
