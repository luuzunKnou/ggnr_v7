/**
 * DEM Float32 고도 격자 바이너리 서빙 (타일마다 /api POST 폭주 방지).
 * GET ?name=&dataSource=local|nas
 */
import fs from 'node:fs';
import { NextRequest, NextResponse } from 'next/server';
import { resolveTerrainDemHeightGridFile } from '@/service/terrainDemService';
import type { GgnrDataSource } from '@/lib/ggnrDataSource';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = req.nextUrl;
    const name = String(searchParams.get('name') ?? '').trim();
    const dataSource = (searchParams.get('dataSource') === 'nas' ? 'nas' : 'local') as GgnrDataSource;
    if (!name) {
      return NextResponse.json({ error: 'name 필요' }, { status: 400 });
    }
    const { meta, filePath } = await resolveTerrainDemHeightGridFile({ name, dataSource });
    if (!fs.existsSync(filePath)) {
      return NextResponse.json({ error: 'height grid 없음' }, { status: 404 });
    }
    const buf = await fs.promises.readFile(filePath);
    return new NextResponse(buf, {
      status: 200,
      headers: {
        'Content-Type': 'application/octet-stream',
        'Content-Length': String(buf.byteLength),
        'Cache-Control': 'private, max-age=60',
        'X-Dem-Width': String(meta.width),
        'X-Dem-Height': String(meta.height),
        'X-Dem-Name': encodeURIComponent(meta.name),
      },
    });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
