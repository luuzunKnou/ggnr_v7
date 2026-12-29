'use client';

import '@/app/(pages)/map/_mapComponents/config/projections';
import { useEffect, useState } from 'react';
import { transformExtent } from 'ol/proj';
import { useMapContext } from '../../_mapComponents/MapContext';
import type { Extent5181 } from './aerialMediaListFilter';

/** 지도를 움직이거나 확대·축소를 마칠 때마다 현재 화면 범위(EPSG:5181)를 돌려준다. 꺼져 있으면 null. */
export function useMapViewExtent5181(enabled: boolean): Extent5181 | null {
  const mapContext = useMapContext();
  const mapReady = Boolean(mapContext?.mapReady);
  const [extent, setExtent] = useState<Extent5181 | null>(null);

  useEffect(() => {
    if (!enabled) {
      setExtent(null);
      return;
    }
    const map = mapContext?.mapInstanceRef?.current;
    if (!map) return;
    const update = () => {
      const size = map.getSize();
      if (!size) return;
      const raw = map.getView().calculateExtent(size);
      const e = transformExtent(raw, 'EPSG:3857', 'EPSG:5181');
      if (e.every((v) => Number.isFinite(v))) setExtent([e[0], e[1], e[2], e[3]]);
    };
    update();
    map.on('moveend', update);
    return () => {
      map.un('moveend', update);
    };
  }, [enabled, mapReady, mapContext?.mapInstanceRef]);

  return extent;
}
