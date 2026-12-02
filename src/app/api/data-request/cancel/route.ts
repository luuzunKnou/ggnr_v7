import { NextRequest, NextResponse } from 'next/server';
import { cancelDataRequestById } from '@/lib/dataRequestCancelRegistry';

export const dynamic = 'force-dynamic';

/** 접수 NDJSON 연결 유지한 채 서버 작업만 취소 */
export async function POST(req: NextRequest) {
  try {
    const body = (await req.json().catch(() => ({}))) as { cancelId?: string };
    const cancelId = String(body.cancelId ?? '').trim();
    if (!cancelId) {
      return NextResponse.json(
        { success: false, error: 'cancelId가 필요합니다.' },
        { status: 400 }
      );
    }
    const ok = cancelDataRequestById(cancelId);
    return NextResponse.json({
      success: true,
      cancelled: ok,
    });
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    console.error('[data-request/cancel]', msg);
    return NextResponse.json({ success: false, error: msg }, { status: 500 });
  }
}
