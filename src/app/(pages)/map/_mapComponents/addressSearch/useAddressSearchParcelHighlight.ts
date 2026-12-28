'use client';

import { useEffect, useRef } from 'react';
import '../config/projections';
import VectorSource from 'ol/source/Vector';
import VectorLayer from 'ol/layer/Vector';
import GeoJSON from 'ol/format/GeoJSON';
import { Style, Stroke, Fill } from 'ol/style';
import { call } from '@/lib/api';
import { useMapContext } from '../MapContext';
import { transform } from 'ol/proj';

/** v6 AddressSearch.addressLayer 와 같은 빨간 테두리·반투명 면 */
const SEARCH_PARCEL_STYLE = new Style({
  fill: new Fill({ color: 'rgba(218, 170, 166, 0.4)' }),
  stroke: new Stroke({ color: '#E64F5B', width: 2 }),
});

export type AddressSearchParcelPoint = { x: number; y: number } | null;

/**
 * 주소검색 결과 선택 시 해당 좌표의 필지를 그린다.
 * 주소정보 패널의 주황 하이라이트와 레이어를 분리한다.
 */
export function useAddressSearchParcelHighlight(point4326: AddressSearchParcelPoint) {
  const mapContext = useMapContext();
  const mapReady = Boolean(mapContext?.mapReady);
  const layerRef = useRef<VectorLayer<VectorSource> | null>(null);
  const sourceRef = useRef<VectorSource | null>(null);

  useEffect(() => {
    const map = mapContext?.mapInstanceRef?.current;
    if (!mapReady || !map) return;

    const source = new VectorSource();
    sourceRef.current = source;
    const layer = new VectorLayer({
      source,
      style: SEARCH_PARCEL_STYLE,
      zIndex: 999990,
    });
    layer.set('addressSearchParcelHighlight', true);
    map.getLayers().push(layer);
    layerRef.current = layer;

    return () => {
      map.removeLayer(layer);
      layerRef.current = null;
      sourceRef.current = null;
    };
  }, [mapReady, mapContext?.mapInstanceRef]);

  useEffect(() => {
    const map = mapContext?.mapInstanceRef?.current;
    const source = sourceRef.current;
    if (!map || !source) return;

    if (!point4326 || !Number.isFinite(point4326.x) || !Number.isFinite(point4326.y)) {
      source.clear();
      return;
    }

    const viewProjection = map.getView().getProjection()?.getCode() ?? 'EPSG:3857';
    const coord3857 = transform([point4326.x, point4326.y], 'EPSG:4326', 'EPSG:3857') as [
      number,
      number,
    ];

    let cancelled = false;
    call('', 'POST', {
      service: 'standardService',
      action: 'getParcelHighlightGeom',
      params: { x: coord3857[0], y: coord3857[1] },
    })
      .then((res: unknown) => {
        if (cancelled) return;
        const payload =
          (res as { data?: { geometry4326?: Record<string, unknown> | null } })?.data ?? res;
        const geometry4326 = (payload as { geometry4326?: Record<string, unknown> | null })
          ?.geometry4326;
        if (!geometry4326 || typeof geometry4326 !== 'object') {
          source.clear();
          return;
        }
        const geojson = {
          type: 'FeatureCollection' as const,
          features: [{ type: 'Feature' as const, geometry: geometry4326, properties: {} }],
        };
        const olFeatures = new GeoJSON().readFeatures(geojson, {
          dataProjection: 'EPSG:4326',
          featureProjection: viewProjection,
        });
        source.clear();
        source.addFeatures(olFeatures);
        layerRef.current?.setZIndex(999990);
        map.render();
      })
      .catch(() => {
        if (cancelled) return;
        source.clear();
      });

    return () => {
      cancelled = true;
    };
  }, [mapContext?.mapInstanceRef, mapReady, point4326]);
}
