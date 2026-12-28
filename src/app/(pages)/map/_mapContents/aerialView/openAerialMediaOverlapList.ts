import { call } from '@/lib/api';
import type OlMap from 'ol/Map';
import type { IdentifyLayerResult } from '../../_mapComponents/hooks/useFeatureIdentify';
import { openLayerClickDetailFromIdentify } from '../layerClickDetail/layerClickDetailOpenEvent';

/**
 * 사진,동영상 점이 겹친 자리를 눌렀을 때 지도 공통 «지도에서 선택된 항목» 목록(기본 모달)을 연다.
 * 좌측 영상관리·우측 영상조회 패널이 같은 방식으로 쓴다.
 * @returns 겹침 목록을 열었으면 true, 조회 결과가 없거나 실패면 false(호출 쪽에서 대체 동작)
 */
export async function openAerialMediaOverlapList(params: {
  map: OlMap | null | undefined;
  coordinate: [number, number];
  screenPixel?: { left: number; top: number };
}): Promise<boolean> {
  const { map, coordinate, screenPixel } = params;
  const zoom = map?.getView().getZoom() ?? 10;
  try {
    const res = await call('', 'POST', {
      service: 'standardService',
      action: 'identifyFeatures',
      params: {
        x: coordinate[0],
        y: coordinate[1],
        buffer: 300_000 * Math.pow(0.54, zoom),
        tables: ['file_unit'],
        schema: 'layer',
      },
    });
    const body = res?.data ?? res;
    const results: IdentifyLayerResult[] = Array.isArray(body?.results) ? body.results : [];
    if (!results.some((layer) => layer.features.length > 0)) return false;
    openLayerClickDetailFromIdentify(
      { coordinate, screenPixel, results },
      screenPixel ? { left: screenPixel.left, top: screenPixel.top } : null
    );
    return true;
  } catch {
    return false;
  }
}
