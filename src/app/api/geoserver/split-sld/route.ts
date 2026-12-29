import { NextRequest, NextResponse } from 'next/server';
import { buildSplitSldBodies } from '@/service/layerGeomLabelStyleService';

const NAME_RE = /^[A-Za-z0-9_]{1,120}$/;
const MAX_LAYERS = 300;

function parseNameList(raw: string | null): string[] | null {
  const parts = String(raw ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  if (parts.length === 0 || parts.length > MAX_LAYERS) return null;
  if (parts.some((name) => !NAME_RE.test(name))) return null;
  return parts;
}

/**
 * GeoServer GetMap의 SLD= 주소용.
 * 스타일 XML을 WMS 본문에 넣지 않고, 지도 서버가 이 주소에서 읽어 가게 한다.
 */
export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const mode = sp.get('mode') === 'label' ? 'label' : 'geom';
  const layers = parseNameList(sp.get('layers'));
  if (!layers) {
    return new NextResponse('layers required', { status: 400 });
  }
  const stylesRaw = String(sp.get('styles') ?? '')
    .split(',')
    .map((s) => s.trim());
  const styles = layers.map((layer, i) => {
    const style = stylesRaw[i] ?? '';
    return NAME_RE.test(style) ? style : layer;
  });

  const built = await buildSplitSldBodies({ layers, styles });
  const body = mode === 'label' ? built.labelSldBody : built.geomSldBody;
  if (!body) {
    return new NextResponse('sld unavailable', { status: 404 });
  }
  return new NextResponse(body, {
    status: 200,
    headers: {
      'Content-Type': 'application/vnd.ogc.sld+xml; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}
