/**
 * 재난안전 OpenAPI 일일 한도(~1000)용 — 매월 1·2·3일에 하루분씩, 미완료면 며칠 더 이어받기.
 */
export function shouldRunMonthChunkedSync(
  now: Date,
  status: string,
  opts: { monthDays: readonly number[]; overflowDay: number }
): { run: boolean; startNewCycle: boolean } {
  const day = now.getDate();
  const inWindow = opts.monthDays.includes(day);
  const inOverflow = status === 'in_progress' && day > opts.monthDays[opts.monthDays.length - 1]! && day <= opts.overflowDay;

  if (!inWindow && !inOverflow) return { run: false, startNewCycle: false };

  // 매월 1일: 새 회차 (이전 complete/idle 이거나 진행 중이어도 1일이면 리셋)
  if (day === 1) return { run: true, startNewCycle: true };

  // 2·3일 또는 overflow: 진행 중일 때만
  if (status === 'in_progress') return { run: true, startNewCycle: false };

  // 2·3일인데 idle/complete → 스킵 (1일에 시작 안 했거나 이미 끝남)
  return { run: false, startNewCycle: false };
}
