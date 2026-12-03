import { createReadStream } from 'node:fs';
import fs from 'node:fs/promises';
import { Readable } from 'node:stream';
import { NextRequest, NextResponse } from 'next/server';
import { resolveDownloadZip } from '@/service/dataRequestService';

async function resolveOrError(req: NextRequest) {
  const fileGroupKey = Number(req.nextUrl.searchParams.get('fileGroupKey'));
  return resolveDownloadZip({ fileGroupKey });
}

/** 권한·파일 존재만 확인(JSON). 본문 스트림 없음 */
export async function HEAD(req: NextRequest) {
  try {
    const result = await resolveOrError(req);
    if (!result.success) {
      return new NextResponse(null, { status: result.status ?? 400 });
    }
    const st = await fs.stat(result.absPath);
    return new NextResponse(null, {
      status: 200,
      headers: {
        'Content-Type': 'application/zip',
        'Content-Length': String(st.size),
        'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(result.fileName)}`,
        'Cache-Control': 'no-store',
      },
    });
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    console.error('[data-request/download] HEAD', msg);
    return new NextResponse(null, { status: 500 });
  }
}

export async function GET(req: NextRequest) {
  try {
    const checkOnly = req.nextUrl.searchParams.get('check') === '1';
    const result = await resolveOrError(req);
    if (!result.success) {
      return NextResponse.json(
        { error: result.error },
        { status: result.status ?? 400 }
      );
    }
    if (checkOnly) {
      const st = await fs.stat(result.absPath);
      return NextResponse.json({
        success: true,
        fileName: result.fileName,
        size: st.size,
      });
    }
    const st = await fs.stat(result.absPath);
    const nodeStream = createReadStream(result.absPath);
    const webStream = Readable.toWeb(nodeStream) as unknown as ReadableStream;
    return new NextResponse(webStream, {
      headers: {
        'Content-Type': 'application/zip',
        'Content-Length': String(st.size),
        'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(result.fileName)}`,
        'Cache-Control': 'no-store',
      },
    });
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    console.error('[data-request/download]', msg);
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
