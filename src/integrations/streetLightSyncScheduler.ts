/**
 * 공공 가로등 분량 적재 — 매일 05:00 슬롯, 매월 1·2·3일만 실행 (미완료면 ~5일까지 이어받기).
 * 1일: 새 회차 시작. 2·3일: 체크포인트 이어받기. 기동 직후 실행 없음.
 */
import { calendarSlotKey } from '@/integrations/integrationSchedule';
import { shouldRunMonthChunkedSync } from '@/lib/chunkedSafetydataSyncSchedule';
import { getStreetLightSyncCheckpoint, runStreetLightSync } from '@/integrations/streetLightSync';
import {
  STREET_LIGHT_SYNC_MONTH_DAYS,
  STREET_LIGHT_SYNC_OVERFLOW_DAY,
  STREET_LIGHT_SYNC_SCHEDULE,
  describeStreetLightSyncMissing,
  resolveStreetLightSyncSettings,
} from '@/integrations/streetLightSync.config';

const LOG = '[street-light-sync]';
const TICK_MS = 15_000;

export function startStreetLightSyncScheduler(): void {
  const settings = resolveStreetLightSyncSettings();
  if (!settings.enabled) {
    console.info(`${LOG} skipped (STREET_LIGHT_SYNC 꺼짐)`);
    return;
  }
  const missing = describeStreetLightSyncMissing(settings);
  if (missing) {
    console.warn(`${LOG} skipped: ${missing}`);
    return;
  }

  console.info(
    `${LOG} registered: 매일 ` +
      `${String(STREET_LIGHT_SYNC_SCHEDULE.hour).padStart(2, '0')}:${String(STREET_LIGHT_SYNC_SCHEDULE.minute).padStart(2, '0')} KST ` +
      `/ 매월 ${STREET_LIGHT_SYNC_MONTH_DAYS.join('·')}일 분량 (sgg=${settings.sggCode}), no run on startup`
  );

  let lastSlot: string | null = null;
  let running = false;

  setInterval(() => {
    if (running) return;
    const now = new Date(new Date().toLocaleString('en-US', { timeZone: 'Asia/Seoul' }));
    const slot = calendarSlotKey(STREET_LIGHT_SYNC_SCHEDULE, now);
    if (!slot || lastSlot === slot) return;
    lastSlot = slot;
    running = true;
    void (async () => {
      const state = await getStreetLightSyncCheckpoint();
      const gate = shouldRunMonthChunkedSync(now, state.status, {
        monthDays: STREET_LIGHT_SYNC_MONTH_DAYS,
        overflowDay: STREET_LIGHT_SYNC_OVERFLOW_DAY,
      });
      if (!gate.run) {
        console.info(`${LOG} skip day=${now.getDate()} status=${state.status}`);
        return;
      }
      await runStreetLightSync({ reset: gate.startNewCycle });
    })()
      .catch((e) => {
        console.warn(`${LOG} fail:`, e instanceof Error ? e.message : e);
      })
      .finally(() => {
        running = false;
      });
  }, TICK_MS);
}
