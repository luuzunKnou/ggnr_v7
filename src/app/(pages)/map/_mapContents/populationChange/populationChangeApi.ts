import { call } from '@/lib/api';

export async function popChangeCall<T>(
  action: string,
  params: Record<string, unknown> = {}
): Promise<T> {
  const res = await call('', 'POST', {
    service: 'populationChangeService',
    action,
    params,
  });
  if (!res?.success) {
    throw new Error(String(res?.error ?? `${action} 실패`));
  }
  return res.data as T;
}
