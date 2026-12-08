import path from 'node:path'
import { NextRequest, NextResponse } from 'next/server'
import { getSessionUsrId } from '@/lib/auth/guard'
import { OPENABLE_EXT, createTicket, getTicket, listVersions, serverBase } from '@/service/sharedDocsDemoStore'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

/** 공유자료함 시안: 한글·엑셀로 열기 표 만들기 (#3590) */
export async function POST(req: NextRequest) {
  const usrId = await getSessionUsrId()
  if (!usrId) return NextResponse.json({ error: '로그인이 필요합니다.' }, { status: 401 })
  try {
    const { id, name, baseNo } = (await req.json()) as { id?: string; name?: string; baseNo?: number }
    if (!id || !name) return NextResponse.json({ error: '파일 정보가 없습니다.' }, { status: 400 })
    if (!OPENABLE_EXT.includes(path.extname(name).toLowerCase())) {
      return NextResponse.json({ error: '한글·엑셀 파일만 바로 열 수 있습니다.' }, { status: 400 })
    }
    const t = createTicket({ id, name, baseNo: Number(baseNo) || 0, by: usrId })
    const launchUrl = `ggnr-open://open/?s=${encodeURIComponent(serverBase(req))}&t=${t.token}`
    return NextResponse.json({ token: t.token, launchUrl })
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 })
  }
}

/** ?t=표 → 도우미가 받아 갔는지 / ?ids=f2,f3 → 도우미가 올린 판 목록 */
export async function GET(req: NextRequest) {
  const usrId = await getSessionUsrId()
  if (!usrId) return NextResponse.json({ error: '로그인이 필요합니다.' }, { status: 401 })
  const token = req.nextUrl.searchParams.get('t')
  if (token) return NextResponse.json({ helperSeen: getTicket(token)?.helperSeen ?? false })
  const ids = (req.nextUrl.searchParams.get('ids') ?? '').split(',').filter(Boolean).slice(0, 50)
  try {
    const out: Record<string, Awaited<ReturnType<typeof listVersions>>> = {}
    for (const id of ids) out[id] = await listVersions(id)
    return NextResponse.json({ versions: out })
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 400 })
  }
}
