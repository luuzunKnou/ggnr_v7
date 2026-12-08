import { NextRequest } from 'next/server';
import { startNdjsonStreamKeepalive } from '@/lib/ndjsonStreamKeepalive';
import type { DataRequestProgressLine } from '@/lib/dataRequestProgress';
import { clampProgress, countWtlNetworkExportItems } from '@/lib/dataRequestProgress';
import {
  registerDataRequestCancel,
  unregisterDataRequestCancel,
} from '@/lib/dataRequestCancelRegistry';
import { submitWtlNetworkShpRequest } from '@/service/dataRequestService';

/** 배경영상 전체 타일 ZIP 등 장시간 — 1시간. 진행은 NDJSON으로 유지 */
export const maxDuration = 3600;
export const dynamic = 'force-dynamic';

function isAbortError(e: unknown): boolean {
  if (!e || typeof e !== 'object') return false;
  const name = String((e as { name?: unknown }).name ?? '');
  if (name === 'AbortError') return true;
  const code = (e as { code?: unknown }).code;
  if (code === 'ABORTED' || code === 20 || code === 'ECONNRESET') return true;
  const msg = String((e as { message?: unknown }).message ?? '').toLowerCase();
  return msg.includes('aborted') || msg.includes('요청이 취소');
}

export async function POST(req: NextRequest) {
  const encoder = new TextEncoder();
  /**
   * 클라이언트 fetch abort 시 ReadableStream.cancel 만 오고
   * req.signal 은 안 죽는 경우가 있음 → 로컬 AbortController 로 통일.
   * 또한 cancelId 레지스트리로 연결 유지 취소를 지원.
   */
  const workAbort = new AbortController();
  const onReqAbort = () => {
    if (!workAbort.signal.aborted) workAbort.abort();
  };
  if (req.signal.aborted) onReqAbort();
  else req.signal.addEventListener('abort', onReqAbort, { once: true });

  let body: Record<string, unknown> = {};
  try {
    body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  } catch {
    body = {};
  }
  const cancelId = String(body.cancelId ?? '').trim();
  if (cancelId) registerDataRequestCancel(cancelId, workAbort);

  const userIp =
    req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
    req.headers.get('x-real-ip') ||
    '';

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const stopKeepalive = startNdjsonStreamKeepalive(controller, encoder);
      const yieldEventLoop = () => new Promise<void>((r) => setImmediate(r));
      const send = async (line: DataRequestProgressLine) => {
        if (workAbort.signal.aborted && line.type === 'progress') return;
        try {
          controller.enqueue(encoder.encode(`${JSON.stringify(line)}\n`));
          await yieldEventLoop();
        } catch {
          if (!workAbort.signal.aborted) workAbort.abort();
        }
      };
      try {
        if (workAbort.signal.aborted) {
          await send({
            type: 'done',
            success: false,
            error: '요청이 취소되었습니다.',
            code: 'ABORTED',
          });
          return;
        }
        const seedTotal = countWtlNetworkExportItems(body);
        await send({ type: 'progress', done: 0, total: seedTotal, message: '준비 중…' });
        const result = await submitWtlNetworkShpRequest({
          ...body,
          userIp,
          abortSignal: workAbort.signal,
          onProgress: (p: {
            done: number;
            total: number;
            message?: string;
            aggregating?: boolean;
          }) => {
            if (workAbort.signal.aborted) return;
            const clamped = clampProgress(p.done, p.total || seedTotal);
            void send({
              type: 'progress',
              done: clamped.done,
              total: clamped.total,
              message: p.message,
              ...(p.aggregating ? { aggregating: true } : {}),
            });
          },
        });
        if (!result.success) {
          if (
            workAbort.signal.aborted ||
            ('code' in result && result.code === 'ABORTED')
          ) {
            await send({
              type: 'done',
              success: false,
              error: '요청이 취소되었습니다.',
              code: 'ABORTED',
            });
            return;
          }
          const code = 'code' in result ? result.code : undefined;
          await send({
            type: 'done',
            success: false,
            error: result.error,
            ...(code ? { code: String(code) } : {}),
          });
        } else {
          /**
           * 이력 insert까지 끝난 성공은 이후 취소를 ABORTED로 뒤집지 않음.
           * (클라이언트 «취소됨» vs DB에 건 존재 불일치 방지)
           */
          await send({
            type: 'progress',
            done: seedTotal,
            total: seedTotal,
          });
          await send({
            type: 'done',
            success: true,
            fileGroupKey: result.fileGroupKey,
            warning: result.warning ?? null,
            auth: result.auth,
            immediateDownload: result.immediateDownload,
          });
        }
      } catch (e: unknown) {
        if (workAbort.signal.aborted || isAbortError(e)) {
          await send({
            type: 'done',
            success: false,
            error: '요청이 취소되었습니다.',
            code: 'ABORTED',
          });
        } else {
          const msg = e instanceof Error ? e.message : String(e);
          console.error('[data-request/submit-wtl-network-shp]', msg);
          await send({ type: 'error', error: msg });
        }
      } finally {
        stopKeepalive();
        if (cancelId) unregisterDataRequestCancel(cancelId);
        req.signal.removeEventListener('abort', onReqAbort);
        try {
          controller.close();
        } catch {
          /* ignore */
        }
      }
    },
    cancel() {
      if (!workAbort.signal.aborted) workAbort.abort();
    },
  });

  return new Response(stream, {
    headers: {
      'Content-Type': 'application/x-ndjson; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Accel-Buffering': 'no',
    },
  });
}
