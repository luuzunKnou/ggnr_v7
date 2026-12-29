import { call } from '@/lib/api';
import { withBasePath } from '@/lib/basePath';

export type WmsSplitSldBodies = {
  geomSldBody: string;
  labelSldBody: string;
  labelLayers: string[];
  hasLabel: boolean;
};

const cache = new Map<string, Promise<WmsSplitSldBodies | null>>();

function cacheKey(layers: string[], styles: string[]): string {
  return `${layers.join(',')}|${styles.join(',')}`;
}

/** 스타일 저장 뒤 예전 도형·라벨 SLD가 남지 않게 비운다. */
export function invalidateWmsSplitSldCache(): void {
  cache.clear();
}

/**
 * 켠 레이어의 도형 전용·라벨 전용 SLD_BODY를 받는다.
 * 실패하면 null — 호출 쪽은 원래 STYLES로 그린다.
 */
export function fetchWmsSplitSldBodies(
  layers: string[],
  styles: string[],
): Promise<WmsSplitSldBodies | null> {
  const cleanLayers = layers.map((n) => String(n ?? '').trim()).filter(Boolean);
  const cleanStyles = styles.map((n) => String(n ?? '').trim());
  if (cleanLayers.length === 0) {
    return Promise.resolve({ geomSldBody: '', labelSldBody: '', labelLayers: [], hasLabel: false });
  }
  const key = cacheKey(cleanLayers, cleanStyles);
  const hit = cache.get(key);
  if (hit) return hit;

  const pending = (async () => {
    try {
      const res = await call('', 'POST', {
        service: 'layerGeomLabelStyleService',
        action: 'buildSplitSldBodies',
        params: { layers: cleanLayers, styles: cleanStyles },
      });
      const data = (res?.data ?? res) as Partial<WmsSplitSldBodies> | undefined;
      const geomSldBody = String(data?.geomSldBody ?? '').trim();
      if (!geomSldBody) return null;
      const labelLayers = Array.isArray(data?.labelLayers)
        ? data.labelLayers.map((n) => String(n ?? '').trim()).filter(Boolean)
        : [];
      return {
        geomSldBody,
        labelSldBody: String(data?.labelSldBody ?? '').trim(),
        labelLayers,
        hasLabel: data?.hasLabel === true && Boolean(String(data?.labelSldBody ?? '').trim()),
      };
    } catch {
      cache.delete(key);
      return null;
    }
  })();

  cache.set(key, pending);
  return pending;
}

/**
 * GeoServer가 읽어 갈 도형·라벨 스타일 주소.
 * GetMap 본문에 SLD_BODY를 넣으면 지도 서버 폼 한도(약 200KB)를 넘긴다.
 */
export function buildWmsSplitSldUrl(
  mode: 'geom' | 'label',
  layers: string[],
  styles: string[],
): string {
  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const qs = new URLSearchParams({
    mode,
    layers: layers.join(','),
    styles: styles.join(','),
  });
  return `${origin}${withBasePath('/api/geoserver/split-sld')}?${qs.toString()}`;
}

export function wmsLayersWithoutWorkspace(layersParam: string): string[] {
  return String(layersParam ?? '')
    .split(',')
    .map((part) => (part.split(':').pop() ?? '').trim())
    .filter(Boolean);
}
