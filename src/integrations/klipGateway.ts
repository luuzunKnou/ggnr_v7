/**
 * KLIP 표준연계 게이트웨이.
 * - 인증: Authorization: Bearer {토큰} (URL/로그에 넣지 않음)
 * - 서비스ID: URL 경로. 내부 식별자(논리 ID)는 KRAS 코드 그대로 유지.
 * - 오류 판단: HTTP 상태가 아니라 HEADER.CODE (4018은 HTTP 200).
 */
import { decodeGatewayBody } from '@/integrations/krasGateway';
import { getLandLinkageConfig } from '@/service/configService';

export const KLIP_SERVICE_MAP = {
  KRAS000025: 'KPSVCAP0002',
  KRAS000026: 'KPSVCAP0001',
  KRAS000027: 'KPSVCAP0004',
  KRAS000037: 'KPSVCAP0008',
  KRAS000038: 'KPSVCSP0004',
} as const;

export type KlipLogicalId = keyof typeof KLIP_SERVICE_MAP;
export type LinkageProvider = 'kras' | 'klip';

export type KlipConn = { baseUrl: string; token: string; sgg: string };
export type KlipXmlResult = { xml: string; empty?: boolean; error?: string };

export class KlipError extends Error {
  constructor(
    public code: string,
    message: string
  ) {
    super(`KLIP ${code}: ${message}`);
    this.name = 'KlipError';
  }
}

const AUTH_STOP_CODES = new Set(['4010', '4011', '4012', '4013', '4290']);
const AUTH_STOP_MS = 10 * 60 * 1000;
let blockedUntil = 0; // 인증 오류 시 10분간 호출 중단 (4290 차단 방지)

export function klipConn(): KlipConn | null {
  const c = getLandLinkageConfig();
  if (!c.klipIp || !c.klipPort || !c.klipToken || !c.sggCode) return null;
  const raw = (c.klipPath || '/api/v1/services').replace(/\/+$/, '');
  const path = raw.startsWith('/') ? raw : `/${raw}`;
  return { baseUrl: `http://${c.klipIp}:${c.klipPort}${path}`, token: c.klipToken, sgg: c.sggCode };
}

/** klipServices 에 논리 ID 가 있으면 KLIP 우선(실패·빈결과 시 KRAS 폴백), 아니면 KRAS만 */
export function providerFor(id: string): LinkageProvider {
  const on = (getLandLinkageConfig().klipServices ?? '')
    .split(',')
    .map((s: string) => s.trim())
    .filter(Boolean);
  return id in KLIP_SERVICE_MAP && on.includes(id) ? 'klip' : 'kras';
}

/** KLIP XML 결과가 쓸 만한지 — 빈값·오류면 KRAS 폴백 대상 */
export function klipXmlUsable(r: KlipXmlResult): boolean {
  return !r.error && !r.empty && Boolean(r.xml?.trim());
}

function klipFault(buf: Buffer): { code: string; message: string } | null {
  const head = buf.subarray(0, 400).toString('latin1');
  if (!/<RESPONSE[\s>]|<HEADER[\s>]/i.test(head)) return null; // 파일(tar.gz)이면 오류 XML 아님
  const xml = decodeGatewayBody(buf);
  const code = xml.match(/<CODE>([\s\S]*?)<\/CODE>/i)?.[1]?.trim() ?? '';
  const message = xml.match(/<MESSAGE>([\s\S]*?)<\/MESSAGE>/i)?.[1]?.trim() ?? '';
  return code === '0000' ? null : { code, message };
}

export async function klipBytes(
  id: KlipLogicalId,
  params: Record<string, string>,
  opts: { accept?: string; timeoutMs?: number; method?: 'GET' | 'POST' } = {}
): Promise<Buffer> {
  const conn = klipConn();
  if (!conn) throw new Error('KLIP 접속정보(주소·포트·토큰·시군구 코드)가 없습니다.');
  if (Date.now() < blockedUntil) throw new Error('KLIP 인증 오류로 호출을 중단했습니다(10분).');

  const method = opts.method ?? 'POST';
  const url = `${conn.baseUrl}/${KLIP_SERVICE_MAP[id]}`;
  const qs = new URLSearchParams({ adm_sect_cd: conn.sgg, ...params }).toString(); // UTF-8 인코딩
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), opts.timeoutMs ?? 30_000);
  try {
    const res = await fetch(method === 'GET' ? `${url}?${qs}` : url, {
      method,
      signal: ctrl.signal,
      cache: 'no-store',
      headers: {
        Authorization: `Bearer ${conn.token}`,
        Accept: opts.accept ?? 'application/xml',
        ...(method === 'POST'
          ? { 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8' }
          : {}),
      },
      body: method === 'POST' ? qs : undefined,
    });
    const buf = Buffer.from(await res.arrayBuffer());
    const fault = klipFault(buf);
    if (fault) {
      if (AUTH_STOP_CODES.has(fault.code)) blockedUntil = Date.now() + AUTH_STOP_MS;
      throw new KlipError(fault.code, fault.message);
    }
    if (!res.ok) throw new Error(`KLIP HTTP ${res.status} (${KLIP_SERVICE_MAP[id]})`);
    if (buf.length < 1) throw new Error('KLIP 빈 응답');
    return buf;
  } finally {
    clearTimeout(timer);
  }
}

/** 기존 LinkageXmlResult({xml, error?}) 와 같은 모양. 4018 은 error 없이 empty. */
export async function klipXml(
  id: KlipLogicalId,
  params: Record<string, string>,
  opts?: { timeoutMs?: number; method?: 'GET' | 'POST' }
): Promise<KlipXmlResult> {
  try {
    const buf = await klipBytes(id, params, opts);
    return { xml: decodeGatewayBody(buf) };
  } catch (e) {
    if (e instanceof KlipError && e.code === '4018') return { xml: '', empty: true };
    return { xml: '', error: e instanceof Error ? e.message : String(e) };
  }
}
