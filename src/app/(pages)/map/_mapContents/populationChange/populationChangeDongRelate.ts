import type { Geometry } from 'ol/geom';
import type VectorSource from 'ol/source/Vector';
import { getCenter } from 'ol/extent';

/** 격자 도형과 겹치는 행정동명 (중심·모서리 표본) */
export function findRelatedDongNames(
  dongSource: VectorSource | null | undefined,
  geom: Geometry | null | undefined
): string[] {
  if (!dongSource || !geom) return [];
  const extent = geom.getExtent();
  if (!extent.every(Number.isFinite)) return [];

  const samples: Array<[number, number]> = [
    getCenter(extent) as [number, number],
    [extent[0], extent[1]],
    [extent[2], extent[1]],
    [extent[0], extent[3]],
    [extent[2], extent[3]],
  ];

  const names = new Set<string>();
  dongSource.forEachFeatureIntersectingExtent(extent, (f) => {
    const g = f.getGeometry();
    if (!g) return;
    for (const p of samples) {
      if (g.intersectsCoordinate(p)) {
        const n = String(f.get('행정동명') ?? '').trim();
        if (n) names.add(n);
        break;
      }
    }
  });
  return [...names];
}
