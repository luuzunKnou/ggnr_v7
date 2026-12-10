/**
 * 공공 가로등 적재 설정 — 재난안전데이터공유플랫폼 DSSP-IF-00084 → layer.street_lamp.
 *
 * 일일 호출 한도 약 1000회라 전국(~2254페이지)을 하루에 끝낼 수 없다.
 * 하루 최대 STREET_LIGHT_SYNC_DAILY_PAGE_BUDGET 페이지만 받고, 다음 페이지는 DB 체크포인트에 저장한다.
 * 시군구 매칭 행은 stage 없이 street_lamp 에 바로 upsert 한다.
 *
 * 프로젝트 runtime.env (경산 road_gs 에만 켬):
 *   STREET_LIGHT_SYNC=1
 *   STREET_LIGHT_SGG_NAME=경산시
 *   SGG_CODE=47290
 * common.runtime.env:
 *   STREETLIGHT_API_KEY=
 *
 * 스케줄: 매일 슬롯(기본 05:00) — 매월 1·2·3일 + 미완료 이어받기.
 * 임시(이번 달 등): STREET_LIGHT_SYNC_HOUR / STREET_LIGHT_SYNC_OVERFLOW_DAY
 */
import type { SafetydataRefreshSchedule } from '@/integrations/safetydata.config';
import { readProjectRuntimeEnvVars } from '@/lib/runtimeEnvFile';

export const STREET_LIGHT_SYNC_API_URL = 'https://www.safetydata.go.kr/V2/api/DSSP-IF-00084';
/** 공개 조회용 최종 테이블 — 매칭 즉시 upsert */
export const STREET_LIGHT_SYNC_TABLE = 'street_lamp';
/** 이어받기 상태 1행 */
export const STREET_LIGHT_SYNC_STATE_TABLE = 'street_lamp_sync_state';
export const STREET_LIGHT_SYNC_SOURCE = '재난안전데이터공유플랫폼';

function envValue(name: string, fileVars: Record<string, string>): string {
  const fromProc = (process.env[name] ?? '').trim();
  if (fromProc) return fromProc;
  return (fileVars[name] ?? '').trim();
}

/** 매일 슬롯 (기본 05:00 KST). STREET_LIGHT_SYNC_HOUR / _MINUTE 로 덮어씀 */
export function resolveStreetLightSyncSchedule(): Extract<
  SafetydataRefreshSchedule,
  { mode: 'daily' }
> {
  const fileVars = readProjectRuntimeEnvVars();
  const hourRaw = envValue('STREET_LIGHT_SYNC_HOUR', fileVars);
  const minuteRaw = envValue('STREET_LIGHT_SYNC_MINUTE', fileVars);
  const hourN = hourRaw ? Number(hourRaw) : 5;
  const minuteN = minuteRaw ? Number(minuteRaw) : 0;
  return {
    mode: 'daily',
    hour: Number.isFinite(hourN) ? Math.min(23, Math.max(0, Math.trunc(hourN))) : 5,
    minute: Number.isFinite(minuteN) ? Math.min(59, Math.max(0, Math.trunc(minuteN))) : 0,
  };
}

/** @deprecated resolveStreetLightSyncSchedule() 사용 */
export const STREET_LIGHT_SYNC_SCHEDULE: Extract<SafetydataRefreshSchedule, { mode: 'daily' }> = {
  mode: 'daily',
  hour: 5,
  minute: 0,
};

/** 매월 적재 창: 1·2·3일 */
export const STREET_LIGHT_SYNC_MONTH_DAYS = [1, 2, 3] as const;

/** 미완료 이어받기 허용 일(기본 5). STREET_LIGHT_SYNC_OVERFLOW_DAY 로 덮어씀 */
export function resolveStreetLightSyncOverflowDay(): number {
  const raw = envValue('STREET_LIGHT_SYNC_OVERFLOW_DAY', readProjectRuntimeEnvVars());
  if (!raw) return 5;
  const n = Number(raw);
  return Number.isFinite(n) ? Math.min(31, Math.max(1, Math.trunc(n))) : 5;
}

/** @deprecated resolveStreetLightSyncOverflowDay() 사용 — 기본값 호환 */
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
