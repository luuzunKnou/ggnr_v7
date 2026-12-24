import { withBasePath } from '@/lib/basePath';

/** 지도 시작 때 같은 읽기 조회가 동시에 여러 번 나가지 않게 묶는다. */
const BOOT_READ_TTL_MS = 4000;
const FIRST_WMS_WAIT_MS = 3000;

const BOOT_SHARED_READS = new Set([
  'configService.getSystemList',
  'configService.getSystemListAll',
  'configService.getServiceList',
  'configService.getBootProject',
  'permissionService.getMyAccessSnapshot',
  'devTestService.getLayerTableGeometryTypes',
  'devTestService.getLayerTableList',
  'devTestService.getDefineLayerTables',
  'thematicMapService.listAvailableThematicMapLayerNames',
  'thematicMapService.listAvailableOwnershipLayerNames',
  'thematicMapService.listAvailableJimokLayerNames',
  'thematicMapService.listAvailableCadastralLayerNames',
  'thematicMapService.listAvailableBuildingRoadLayerNames',
  'thematicMapService.listAvailableUndergroundFacilityLayerNames',
  'orthophotoService.listOrthophotoTileOutputs',
]);

const inflight = new Map<string, Promise<unknown>>();
const recent = new Map<string, { at: number; value: unknown }>();

let firstServiceWmsReady = false;
const firstServiceWmsWaiters: Array<() => void> = [];

export function bootSharedReadKey(request: unknown): string | null {
  if (!request || typeof request !== 'object') return null;
  const service = String((request as { service?: unknown }).service ?? '').trim();
  const action = String((request as { action?: unknown }).action ?? '').trim();
  if (!service || !action) return null;
  const id = `${service}.${action}`;
  if (!BOOT_SHARED_READS.has(id)) return null;
  const params = (request as { params?: unknown }).params ?? {};
  return `${id}:${JSON.stringify(params)}`;
}

export function shareBootRead<T>(key: string, factory: () => Promise<T>, fresh = false): Promise<T> {
  if (fresh) {
    inflight.delete(key);
    recent.delete(key);
  } else {
    const hit = recent.get(key);
    if (hit && Date.now() - hit.at < BOOT_READ_TTL_MS) {
      return Promise.resolve(hit.value as T);
    }
    const pending = inflight.get(key);
    if (pending) return pending as Promise<T>;
  }

  const pending = factory()
    .then((value) => {
      recent.set(key, { at: Date.now(), value });
      return value;
    })
    .finally(() => {
      if (inflight.get(key) === pending) inflight.delete(key);
    });
  inflight.set(key, pending);
  return pending;
}

export function fetchDefineLayerConfig(): Promise<{ success?: boolean; data?: unknown[] }> {
  return shareBootRead('defineLayerConfig', async () => {
    const res = await fetch(withBasePath('/api/config/defineLayer'));
    return (await res.json()) as { success?: boolean; data?: unknown[] };
  });
}

export function markFirstServiceWmsReady(): void {
  if (firstServiceWmsReady) return;
  firstServiceWmsReady = true;
  while (firstServiceWmsWaiters.length > 0) {
    firstServiceWmsWaiters.shift()?.();
  }
}

export function waitForFirstServiceWms(timeoutMs = FIRST_WMS_WAIT_MS): Promise<void> {
  if (firstServiceWmsReady) return Promise.resolve();
  return new Promise((resolve) => {
    let settled = false;
    const done = () => {
      if (settled) return;
      settled = true;
      resolve();
    };
    firstServiceWmsWaiters.push(done);
    window.setTimeout(done, timeoutMs);
  });
}
