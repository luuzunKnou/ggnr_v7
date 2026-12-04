import { createReadStream } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { Readable } from 'node:stream';
import { NextRequest, NextResponse } from 'next/server';
import { exportWtlNetworkShpZip } from '@/service/wtlNetworkService';
import { recordLayerDownloadLog } from '@/service/layerDownloadLog';

/** 배경 전체 타일 등 대용량 직접 다운로드 */
export const maxDuration = 3600;
export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  let zipAbsPath: string | undefined;
  try {
    const body = await req.json().catch(() => ({}));
    const result = await exportWtlNetworkShpZip(body ?? {});
    zipAbsPath = result.zipAbsPath;
    if (!result.success || (!result.zipBuffer && !result.zipAbsPath)) {
      console.error('[download/wtl-network-shp]', result.error);
      return NextResponse.json(
        {
          error: result.error ?? 'SHP 보내기 실패',
          ...(result.errorCode ? { code: result.errorCode } : {}),
        },
        { status: 500 }
      );
    }
    const keys = Array.isArray(body?.layerKeys) ? body.layerKeys : [];
    try {
      await recordLayerDownloadLog({
        tableName: keys.length === 1 ? String(keys[0]) : 'wtl_network',
        format: 'SHP',
      });
    } catch (e) {
      console.warn(
        '[download/wtl-network-shp] data_log',
        e instanceof Error ? e.message : e
      );
    }
    const fileName = String(result.fileName ?? '관망조회_SHP.zip').replace(
      /[^\w가-힣._-]+/g,
      '_'
    );
    const headers: Record<string, string> = {
      'Content-Type': 'application/zip',
      'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(fileName)}`,
    };
    if (result.warning) {
      headers['X-Wtl-Export-Warning'] = encodeURIComponent(result.warning);
    }

    if (result.zipAbsPath) {
      const nodeStream = createReadStream(result.zipAbsPath);
      const webStream = Readable.toWeb(nodeStream) as unknown as ReadableStream;
      const cleanup = () => {
        const tmpDir = path.dirname(result.zipAbsPath!);
        void fs
          .rm(tmpDir.includes('ggnr-wtl-shp-') ? tmpDir : result.zipAbsPath!, {
            recursive: tmpDir.includes('ggnr-wtl-shp-'),
            force: true,
          })
          .catch(() => {});
      };
      nodeStream.on('close', cleanup);
      nodeStream.on('error', cleanup);
      return new NextResponse(webStream, { headers });
    }

    return new NextResponse(new Uint8Array(result.zipBuffer!), { headers });
  } catch (e: unknown) {
    if (zipAbsPath) {
      const tmpDir = path.dirname(zipAbsPath);
      await fs
        .rm(tmpDir.includes('ggnr-wtl-shp-') ? tmpDir : zipAbsPath, {
          recursive: tmpDir.includes('ggnr-wtl-shp-'),
          force: true,
        })
        .catch(() => {});
    }
    const msg = e instanceof Error ? e.message : String(e);
    console.error('[download/wtl-network-shp] exception', msg);
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
