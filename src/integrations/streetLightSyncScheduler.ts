/**
 * 공공 가로등 분량 적재 — 매일 슬롯(기본 05:00), 매월 1·2·3일만 실행 (미완료면 overflow 일까지 이어받기).
 * 1일: 새 회차 시작(지난 첫 매칭 페이지의 두 페이지 앞). 그 외: in_progress 일 때만 이어받기. 기동 직후 실행 없음.
 *
 * 임시 이어받기 예 (road_gs.runtime.env):
 *   STREET_LIGHT_SYNC_HOUR=1
 *   STREET_LIGHT_SYNC_OVERFLOW_DAY=15
 */
import { calendarSlotKey } from '@/integrations/integrationSchedule';
import { shouldRunMonthChunkedSync } from '@/lib/chunkedSafetydataSyncSchedule';
import { getStreetLightSyncCheckpoint, runStreetLightSync } from '@/integrations/streetLightSync';
import {
  STREET_LIGHT_SYNC_MONTH_DAYS,
  describeStreetLightSyncMissing,
  resolveStreetLightSyncOverflowDay,
  resolveStreetLightSyncSchedule,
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

  const sched = resolveStreetLightSyncSchedule();
  const overflowDay = resolveStreetLightSyncOverflowDay();
  console.info(
    `${LOG} registered: 매일 ` +
      `${String(sched.hour).padStart(2, '0')}:${String(sched.minute).padStart(2, '0')} KST ` +
      `/ 매월 ${STREET_LIGHT_SYNC_MONTH_DAYS.join('·')}일·미완료~${overflowDay}일 (sgg=${settings.sggCode}), no run on startup`
  );

  let lastSlot: string | null = null;
  let running = false;

  setInterval(() => {
    if (running) return;
    const now = new Date(new Date().toLocaleString('en-US', { timeZone: 'Asia/Seoul' }));
    const schedule = resolveStreetLightSyncSchedule();
    const slot = calendarSlotKey(schedule, now);
    if (!slot || lastSlot === slot) return;
    lastSlot = slot;
    running = true;
    void (async () => {
      const state = await getStreetLightSyncCheckpoint();
      const gate = shouldRunMonthChunkedSync(now, state.status, {
        monthDays: STREET_LIGHT_SYNC_MONTH_DAYS,
        overflowDay: resolveStreetLightSyncOverflowDay(),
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
