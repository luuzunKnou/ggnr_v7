import { NextRequest } from 'next/server';
import { startNdjsonStreamKeepalive } from '@/lib/ndjsonStreamKeepalive';
import type { DataRequestProgressLine } from '@/lib/dataRequestProgress';
import { clampProgress, countWtlNetworkExportItems } from '@/lib/dataRequestProgress';
import { submitWtlNetworkShpRequest } from '@/service/dataRequestService';

export const maxDuration = 600;
export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  const encoder = new TextEncoder();
  const signal = req.signal;
  let body: Record<string, unknown> = {};
  try {
    body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  } catch {
    body = {};
  }
  const userIp =
    req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ||
    req.headers.get('x-real-ip') ||
    '';

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const stopKeepalive = startNdjsonStreamKeepalive(controller, encoder);
      const yieldEventLoop = () => new Promise<void>((r) => setImmediate(r));
      const send = async (line: DataRequestProgressLine) => {
        if (signal.aborted) return;
        try {
          controller.enqueue(encoder.encode(`${JSON.stringify(line)}\n`));
          await yieldEventLoop();
        } catch {
          /* client gone */
        }
      };
      try {
        const seedTotal = countWtlNetworkExportItems(body);
        await send({ type: 'progress', done: 0, total: seedTotal, message: '준비 중…' });
        const result = await submitWtlNetworkShpRequest({
          ...body,
          userIp,
          onProgress: (p: { done: number; total: number; message?: string }) => {
            const clamped = clampProgress(p.done, p.total || seedTotal);
            void send({
              type: 'progress',
              done: clamped.done,
              total: clamped.total,
              message: p.message,
            });
          },
        });
        if (!result.success) {
          const code = 'code' in result ? result.code : undefined;
          await send({
            type: 'done',
            success: false,
            error: result.error,
            ...(code ? { code: String(code) } : {}),
          });
        } else {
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
        const msg = e instanceof Error ? e.message : String(e);
        console.error('[data-request/submit-wtl-network-shp]', msg);
        await send({ type: 'error', error: msg });
      } finally {
        stopKeepalive();
        try {
          controller.close();
        } catch {
          /* ignore */
        }
      }
    },
    cancel() {
      /* fetch abort */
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
