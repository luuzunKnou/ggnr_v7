import fs from 'node:fs/promises'
import { NextRequest, NextResponse } from 'next/server'
import { getTicket, readLatest, saveVersion } from '@/service/sharedDocsDemoStore'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/**
 * 공유자료함 시안: PC 열기 도우미(ggnr-open)가 부르는 곳 (#3590).
 * 도우미에는 로그인 세션이 없어서 열기 표(t)로만 확인한다.
 * GET = 최신 판 받기, POST = 저장한 파일을 새 판으로 올리기
 */
export async function GET(req: NextRequest) {
  const t = getTicket(req.nextUrl.searchParams.get('t') ?? '')
  if (!t) return NextResponse.json({ error: '열기 표가 없거나 끝났습니다. 화면에서 다시 여세요.' }, { status: 403 })
  try {
    const { abs, name } = await readLatest(t)
    const buf = await fs.readFile(abs)
    return new NextResponse(new Uint8Array(buf), {
      headers: {
        'Content-Type': 'application/octet-stream',
        'Content-Length': String(buf.length),
        'X-File-Name': encodeURIComponent(name),
        'Cache-Control': 'no-store',
      },
    })
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 })
  }
}

export async function POST(req: NextRequest) {
  const t = getTicket(req.nextUrl.searchParams.get('t') ?? '')
  if (!t) return NextResponse.json({ error: '열기 표가 없거나 끝났습니다.' }, { status: 403 })
  try {
    const body = Buffer.from(await req.arrayBuffer())
    if (body.length > 200 * 1024 * 1024) return NextResponse.json({ error: '200MB를 넘는 파일은 올릴 수 없습니다.' }, { status: 413 })
    const ver = await saveVersion(t, body)
    return NextResponse.json({ no: ver.no, size: ver.size })
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 })
  }
}
