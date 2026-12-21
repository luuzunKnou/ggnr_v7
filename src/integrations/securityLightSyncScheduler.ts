/**
 * 공공 보안등 분량 적재 — 매일 03:00 슬롯, 매월 1·2·3일만 실행 (미완료면 ~5일까지 이어받기).
 * 1일: 새 회차 시작(지난 첫 매칭 페이지의 두 페이지 앞). 2·3일: 체크포인트 이어받기. 기동 직후 실행 없음.
 */
import { calendarSlotKey } from '@/integrations/integrationSchedule';
import { shouldRunMonthChunkedSync } from '@/lib/chunkedSafetydataSyncSchedule';
import { getSecurityLightSyncCheckpoint, runSecurityLightSync } from '@/integrations/securityLightSync';
import {
  SECURITY_LIGHT_SYNC_MONTH_DAYS,
  SECURITY_LIGHT_SYNC_OVERFLOW_DAY,
  SECURITY_LIGHT_SYNC_SCHEDULE,
  describeSecurityLightSyncMissing,
  resolveSecurityLightSyncSettings,
} from '@/integrations/securityLightSync.config';

const LOG = '[security-light-sync]';
const TICK_MS = 15_000;

export function startSecurityLightSyncScheduler(): void {
  const settings = resolveSecurityLightSyncSettings();
  if (!settings.enabled) {
    console.info(`${LOG} skipped (SECURITY_LIGHT_SYNC 꺼짐)`);
    return;
  }
  const missing = describeSecurityLightSyncMissing(settings);
  if (missing) {
    console.warn(`${LOG} skipped: ${missing}`);
    return;
  }

  console.info(
    `${LOG} registered: 매일 ` +
      `${String(SECURITY_LIGHT_SYNC_SCHEDULE.hour).padStart(2, '0')}:${String(SECURITY_LIGHT_SYNC_SCHEDULE.minute).padStart(2, '0')} KST ` +
      `/ 매월 ${SECURITY_LIGHT_SYNC_MONTH_DAYS.join('·')}일 분량 (sgg=${settings.sggCode}), no run on startup`
  );

  let lastSlot: string | null = null;
  let running = false;

  setInterval(() => {
    if (running) return;
    const now = new Date(new Date().toLocaleString('en-US', { timeZone: 'Asia/Seoul' }));
    const slot = calendarSlotKey(SECURITY_LIGHT_SYNC_SCHEDULE, now);
    if (!slot || lastSlot === slot) return;
    lastSlot = slot;
    running = true;
    void (async () => {
      const state = await getSecurityLightSyncCheckpoint();
      const gate = shouldRunMonthChunkedSync(now, state.status, {
        monthDays: SECURITY_LIGHT_SYNC_MONTH_DAYS,
        overflowDay: SECURITY_LIGHT_SYNC_OVERFLOW_DAY,
      });
      if (!gate.run) {
        console.info(`${LOG} skip day=${now.getDate()} status=${state.status}`);
        return;
      }
      await runSecurityLightSync({ reset: gate.startNewCycle });
    })()
      .catch((e) => {
        console.warn(`${LOG} fail:`, e instanceof Error ? e.message : e);
      })
      .finally(() => {
        running = false;
      });
  }, TICK_MS);
}
