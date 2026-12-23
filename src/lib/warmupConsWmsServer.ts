import { getGeoServerInternalBase } from '@/lib/geoserverUrl';

let lastWarmAt = 0;

/** 지도 페이지 요청 때 공사면 첫 그림을 서버에서 먼저 받아, 브라우저 예열이 식은 상태로 느려지지 않게 한다. */
export function warmupConsWmsOnServer(): void {
  const now = Date.now();
  if (now - lastWarmAt < 1500) return;
  lastWarmAt = now;
  const params = new URLSearchParams({
    SERVICE: 'WMS',
    VERSION: '1.1.1',
    REQUEST: 'GetMap',
    FORMAT: 'image/png',
    TRANSPARENT: 'true',
    LAYERS: 'ggnr:swl_cons_as',
    STYLES: 'swl_cons_as',
    WIDTH: '64',
    HEIGHT: '64',
    SRS: 'EPSG:5181',
    BBOX: '352589,318239,352614,318245',
    ENV: 'ignore_scale:0',
    FORMAT_OPTIONS: 'antialias:text',
  });
  void fetch(`${getGeoServerInternalBase()}/ggnr/wms?${params.toString()}`, {
    cache: 'no-store',
  }).catch(() => {
    // 예열 실패는 지도 페이지를 막지 않는다.
  });
}
