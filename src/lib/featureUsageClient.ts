import { call } from '@/lib/api';

/**
 * 지도 좌측 메뉴에서 기능을 열 때 사용 기록을 서버에 남긴다.
 * 화면 동작을 막지 않도록 응답을 기다리지 않고, 실패해도 무시한다.
 */
export function recordFeatureUse(serEng: string, systemKey?: string | null): void {
  const eng = String(serEng ?? '').trim();
  if (!eng) return;
  const system = String(systemKey ?? '').trim();
  void call('', 'POST', {
    service: 'featureUsageService',
    action: 'recordFeatureUse',
    params: { serEng: eng, ...(system ? { systemKey: system } : {}) },
  }).catch(() => {
    /* 사용 기록 실패는 무시 */
  });
}
