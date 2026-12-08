/**
 * 데이터요청 ZIP 보관 만료 삭제.
 * DATA_REQUEST_KEEP(일수, 숫자) — 매일 0시(KST)에 달력 기준 n일 전(그날 포함) 파일만 삭제.
 * 빈 값·잘못된 값이면 스킵. KEEP는 기동·시스템 변수 저장 시에만 갱신.
 */
import { getCachedDataRequestKeep } from '@/lib/dataRequestKeep';

const LOG = '[data-request-cleanup]';
const TICK_MS = 15_000;

function seoulHm(now: Date): { hour: number; minute: number; ymd: string } {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Seoul',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(now);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
  let hour = get('hour');
  if (hour === '24') hour = '00';
  return {
    hour: Number(hour),
    minute: Number(get('minute')),
    ymd: `${get('year')}-${get('month')}-${get('day')}`,
  };
}

/** 매일 0시(KST) 슬롯. 해당 시각이 아니면 null */
function dailyMidnightSlotKey(now: Date): string | null {
  const { hour, minute, ymd } = seoulHm(now);
  if (hour !== 0 || minute !== 0) return null;
  return `daily-kst|${ymd}`;
}

export function startDataRequestCleanupScheduler(): void {
  const initial = getCachedDataRequestKeep();
  console.info(
    `${LOG} registered` +
      (initial
        ? `: KEEP=${initial.days}d (daily 00:00 KST, purge older than ${initial.days} days)`
        : ': KEEP empty/invalid (cleanup off until valid days in runtime.env)')
  );

  let lastSlot: string | null = null;

  setInterval(() => {
    const keep = getCachedDataRequestKeep();
    if (!keep) return;
    const now = new Date();
    const slot = dailyMidnightSlotKey(now);
    if (!slot) return;
    if (lastSlot === slot) return;
    lastSlot = slot;
    void (async () => {
      try {
        const { purgeExpiredDataRequestFiles } = await import(
          '@/service/dataRequestService'
        );
        const result = await purgeExpiredDataRequestFiles();
        console.info(
          `${LOG} done slot=${slot} keepDays=${keep.days} groups=${result.purgedGroups} files=${result.purgedRows}` +
            (result.errors.length ? ` errors=${result.errors.length}` : '')
        );
        if (result.errors.length) {
          for (const e of result.errors.slice(0, 5)) {
            console.warn(`${LOG} error:`, e);
          }
        }
      } catch (e) {
        console.warn(`${LOG} fail:`, e instanceof Error ? e.message : e);
      }
    })();
  }, TICK_MS);
}
