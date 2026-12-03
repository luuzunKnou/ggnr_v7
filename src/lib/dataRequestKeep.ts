/**
 * DATA_REQUEST_KEEP — 데이터요청 ZIP 보관 일수(숫자만).
 * 예: `30` → 한국시간 달력 기준 30일 전(그날 포함)보다 오래된 파일 삭제(DB 이력은 유지).
 * 시각은 보지 않음. `1`이고 오늘이 12/1이면 11/30 파일은 시각과 무관하게 삭제.
 * 빈 값이면 삭제 스케줄 끔. 문자 포함 시 에러 로그 후 끔.
 * 기동 시·시스템 변수 저장 시에만 파일을 읽고 메모리에 둔다.
 */
import { readProjectRuntimeEnvVars } from '@/lib/runtimeEnvFile';

export type DataRequestKeepParsed = {
  raw: string;
  /** 보관 일수 (양수 정수) */
  days: number;
};

type Cache = {
  loaded: boolean;
  value: DataRequestKeepParsed | null;
};

type Ymd = { y: number; m: number; d: number };

const GLOBAL_KEY = '__ggnrDataRequestKeepCache__';
const LOG = '[data-request-keep]';

function cacheRef(): Cache {
  const g = globalThis as typeof globalThis & { [GLOBAL_KEY]?: Cache };
  if (!g[GLOBAL_KEY]) {
    g[GLOBAL_KEY] = { loaded: false, value: null };
  }
  return g[GLOBAL_KEY]!;
}

/**
 * 숫자(일)만 허용. `30` OK. `30일`·`1분`·공백 섞임 등은 null + error 로그.
 * 빈 값 → null(삭제 끔, 에러 아님).
 */
export function parseDataRequestKeep(
  raw: string | null | undefined
): DataRequestKeepParsed | null {
  const s = String(raw ?? '').trim();
  if (!s) return null;
  if (!/^\d+$/.test(s)) {
    console.error(
      `${LOG} DATA_REQUEST_KEEP must be digits (days) only. got=${JSON.stringify(s)}`
    );
    return null;
  }
  const days = Number(s);
  if (!Number.isFinite(days) || days <= 0 || !Number.isInteger(days)) {
    console.error(
      `${LOG} DATA_REQUEST_KEEP must be a positive integer (days). got=${JSON.stringify(s)}`
    );
    return null;
  }
  return { raw: s, days };
}

function loadFromDisk(): DataRequestKeepParsed | null {
  const raw = readProjectRuntimeEnvVars().DATA_REQUEST_KEEP;
  return parseDataRequestKeep(raw);
}

/** 캐시된 KEEP. 미로드면 디스크에서 1회 적재 */
export function getCachedDataRequestKeep(): DataRequestKeepParsed | null {
  const cache = cacheRef();
  if (!cache.loaded) {
    cache.value = loadFromDisk();
    cache.loaded = true;
  }
  return cache.value;
}

/** 시스템 변수 저장 후 호출 — 다음 get 시 재로드 */
export function invalidateDataRequestKeepCache(): void {
  const cache = cacheRef();
  cache.loaded = false;
  cache.value = null;
}

/**
 * UI 보관 기간 표기.
 * 예: `30일간` — 없으면 null
 */
export function getDataRequestKeepNoticePeriod(): string | null {
  const k = getCachedDataRequestKeep();
  if (!k) return null;
  return `${k.days}일간`;
}

function seoulYmd(now: Date): Ymd {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Seoul',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value ?? 0);
  return { y: get('year'), m: get('month'), d: get('day') };
}

function addCalendarDays(ymd: Ymd, delta: number): Ymd {
  // UTC noon 고정으로 달력 ±n일 (DST 없는 KST와 동일하게 날짜만 이동)
  const utc = new Date(Date.UTC(ymd.y, ymd.m - 1, ymd.d + delta, 12, 0, 0));
  return {
    y: utc.getUTCFullYear(),
    m: utc.getUTCMonth() + 1,
    d: utc.getUTCDate(),
  };
}

function ymdToString(ymd: Ymd): string {
  return `${ymd.y}-${String(ymd.m).padStart(2, '0')}-${String(ymd.d).padStart(2, '0')}`;
}

/**
 * 한국시간 달력 기준: 오늘 − n일(그날 포함) 이하 파일을 지우기 위한
 * 배타 컷오프(그날 다음날 0시 KST)의 epoch ms.
 *
 * 예: 오늘 12/1, KEEP=1 → 11/30 전부 삭제 → 컷오프 = 12/1 00:00 KST
 * 예: 오늘 12/1, KEEP=30 → 11/1 이하 삭제 → 컷오프 = 11/2 00:00 KST
 */
export function dataRequestKeepCutoffMs(now = Date.now()): number | null {
  const k = getCachedDataRequestKeep();
  if (!k) return null;
  const today = seoulYmd(new Date(now));
  // 보관 시작일 = 오늘 − (n − 1). 그보다 이른 날짜는 삭제.
  const keepFrom = addCalendarDays(today, -(k.days - 1));
  const ymd = ymdToString(keepFrom);
  // Asia/Seoul 자정 = UTC 전날 15:00
  return Date.parse(`${ymd}T00:00:00+09:00`);
}
