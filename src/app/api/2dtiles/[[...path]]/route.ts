import { NextRequest, NextResponse } from 'next/server';
import fs from 'node:fs/promises';
import path from 'node:path';
import { readPmtilesTileAtPath } from '@/lib/digitalMapPmtiles';
import { orthoPmtilesExists } from '@/lib/orthoPmtiles';
import { resolveGgnrDataDir } from '@/lib/turbopackFsPath';

/** 영상 범위·줌 밖 — 404 방지. JPEG는 투명이 없어 검은 칸이 되므로 PNG */
const EMPTY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGNgYGBgAAAABQABpfZFQAAAAABJRU5ErkJggg==',
  'base64'
);

function emptyTileResponse(): NextResponse {
  return new NextResponse(EMPTY_PNG, {
    status: 200,
    headers: {
      'Content-Type': 'image/png',
      'Cache-Control': 'public, max-age=86400',
    },
  });
}

function getTilesJpgBase(): string {
  return path.normalize(path.join(resolveGgnrDataDir(), 'tiles_jpg'));
}

function isSafeOrthoSegment(s: string): boolean {
  return /^[a-zA-Z0-9_-]+$/.test(s);
}

function isDigits(s: string): boolean {
  return /^\d+$/.test(s);
}

function isOrthoTileFile(yFile: string): boolean {
  return /^\d+\.(jpg|jpeg|png)$/i.test(yFile);
}

function contentTypeForTileName(name: string): string {
  const lower = name.toLowerCase();
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  return 'image/jpeg';
}

/**
 * XYZ jpg 없을 때 조회할 PMTiles id.
 * - 4단: tiles_jpg/{tileSetId}.pmtiles
 * - 5단: tiles_jpg/{groupName}.pmtiles (그룹=위성 id)
 */
function pmtilesIdFromSegments(pathSegments: string[]): string | null {
  if (pathSegments.length === 4) {
    const id = pathSegments[0];
    return isSafeOrthoSegment(id) ? id : null;
  }
  if (pathSegments.length === 5) {
    const id = pathSegments[0];
    return isSafeOrthoSegment(id) ? id : null;
  }
  return null;
}

async function tryServePmtiles(
  pathSegments: string[],
  zStr: string,
  xStr: string,
  yFile: string
): Promise<NextResponse | null> {
  const id = pmtilesIdFromSegments(pathSegments);
  if (!id) return null;
  const abs = await orthoPmtilesExists(id);
  if (!abs) return null;

  const z = Number(zStr);
  const x = Number(xStr);
  const y = Number(yFile.replace(/\.(jpg|jpeg|png)$/i, ''));
  if (!Number.isInteger(z) || !Number.isInteger(x) || !Number.isInteger(y)) return null;

  try {
    const tile = await readPmtilesTileAtPath(abs, z, x, y);
    if (!tile.body.length) return null;
    const headers: Record<string, string> = {
      'Content-Type': contentTypeForTileName(yFile),
      'Cache-Control': 'public, max-age=86400',
    };
    if (tile.encoding) headers['Content-Encoding'] = tile.encoding;
    return new NextResponse(new Uint8Array(tile.body), { status: 200, headers });
  } catch (e) {
    console.error('[2dtiles/pmtiles]', e instanceof Error ? e.message : e);
    return null;
  }
}

export async function GET(
  _req: NextRequest,
  context: { params: Promise<{ path?: string[] }> }
) {
  const { path: pathSegments } = await context.params;

  if (!pathSegments?.length) {
    return NextResponse.json({ error: 'Path required' }, { status: 400 });
  }

  const BASE_DIR = getTilesJpgBase();

  let resolved: string;
  let zStr: string;
  let xStr: string;
  let yFile: string;

  if (pathSegments.length === 5) {
    const [groupName, tileSetId, z, x, y] = pathSegments;
    if (!isSafeOrthoSegment(groupName) || !isSafeOrthoSegment(tileSetId)) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }
    if (!isDigits(z) || !isDigits(x) || !isOrthoTileFile(y)) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }
    zStr = z;
    xStr = x;
    yFile = y;
    resolved = path.normalize(path.join(BASE_DIR, ...pathSegments));
  } else if (pathSegments.length === 4) {
    const [tileSetId, z, x, y] = pathSegments;
    if (!isSafeOrthoSegment(tileSetId) || !isDigits(z) || !isDigits(x) || !isOrthoTileFile(y)) {
      return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
    }
    zStr = z;
    xStr = x;
    yFile = y;
    resolved = path.normalize(path.join(BASE_DIR, ...pathSegments));
  } else {
    return NextResponse.json(
      {
        error:
          'Path must be {group}/{outputSlug|legacyTileRoot}/{z}/{x}/{y}.(jpg|png) or legacy {tileRoot}/{z}/{x}/{y}.(jpg|png)',
      },
      { status: 400 }
    );
  }

  if (!resolved.startsWith(BASE_DIR)) {
    return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  }

  try {
    const stat = await fs.stat(resolved);
    if (stat.isDirectory()) {
      return NextResponse.json({ error: 'Not a file' }, { status: 400 });
    }

    const buf = await fs.readFile(resolved);
    return new NextResponse(buf, {
      headers: {
        'Content-Type': contentTypeForTileName(resolved),
        'Cache-Control': 'public, max-age=86400',
      },
    });
  } catch (err: unknown) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code === 'ENOENT') {
      const fromPm = await tryServePmtiles(pathSegments, zStr, xStr, yFile);
      if (fromPm) return fromPm;
      return emptyTileResponse();
    }
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
