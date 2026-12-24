/**
 * 필지 토지·소유 보강 — 행망(KRAS·KOREPS)은 서버, 브이월드는 브라우저(JSONP).
 */
import { buildPnuFromKrasRow, parseKrasLandInfoRows } from '@/lib/krasLandXml';
import {
  parseKrasBodyFieldMaps,
  zonesFromKrasLandUseRows,
  type KrasBodyRecord,
} from '@/lib/krasLandUseXml';
import {
  emptyParcelLandInfoTab,
  hasParcelLandInfoTabData,
  mapKrasToParcelLandInfoTab,
  normalizeFromKrasRow,
  type HangmangCallLine,
  type NormalizedParcelLand,
  type ParcelLandEnrichmentMap,
  type ParcelLandInfoTabData,
  type ParcelLandSource,
} from '@/lib/parcelLandNormalize';
import { getLandLinkageConfig } from '@/service/configService';
import {
  getPersonInfoMaskFlagsForSession,
  shouldMaskPersonInfoForSession,
} from '@/service/systemControlService';
import { runWithAuditClientIpHint } from '@/lib/auditClientIpContext';
import { maskPersonFieldByLength } from '@/lib/personInfoMask';
import {
  krasMsgChange,
  krasMsgLandInfo,
  krasMsgLandRow,
  krasMsgLandUse,
  krasMsgMove,
  krasMsgPrice,
  krasMsgShare,
} from '@/lib/krasQueryLogMessage';
import { getSessionUsrId } from '@/lib/auth/guard';
import {
  PARCEL_ANALYSIS_LINKAGE_CONCURRENCY,
  PARCEL_ANALYSIS_LINKAGE_TIMEOUT_MS,
} from '@/lib/parcelAnalysisTheme';
import {
  decodeGatewayBody,
  krasXmlFault,
  logKrasGatewayFault,
  redactKrasUrl,
} from '@/integrations/krasGateway';
import { klipConn, klipXml, klipXmlUsable, providerFor } from '@/integrations/klipGateway';
import {
  LLQ_AUDIT_KRAS_SVC_IDS,
  llqSystemForSvc,
  scheduleAppendQueryLogs,
  type QueryLogInsert,
  type QueryLogStatus,
} from '@/service/landLinkageQueryLogService';

const KRAS_LAND_QUERY_ID = 'KRAS000002';
const KRAS_SHARE_QUERY_ID = 'KRAS000003';
const KRAS_MOVE_HIST_QUERY_ID = 'KRAS000006';
const KRAS_CHANGE_HIST_QUERY_ID = 'KRAS000007';
const KRAS_LAND_USE_QUERY_ID = 'KRAS000025';

/** 필지정보 탭에 실제로 쓰는 조회만 — 공유·이동·변동·공시지가는 모달 시 */
const PARCEL_INFO_TAB_SVC_IDS = [KRAS_LAND_QUERY_ID, KRAS_LAND_USE_QUERY_ID] as const;
const KOREPS_PRICE_QUERY_ID = 'KOREPS00011';

/** 같은 사용자·필지 필지정보 이력을 짧은 시간에 한 번만 (Strict Mode·키 재조회·운영 중복 방지) */
const PARCEL_INFO_AUDIT_DEDUPE_MS = 4000;
const parcelInfoAuditAtByKey = new Map<string, number>();

function claimParcelInfoAuditSlot(
  usrId: string | null | undefined,
  pnu: string,
  channel: string
): boolean {
  const key = `${String(usrId ?? '').trim()}|${channel}|${pnu}`;
  const now = Date.now();
  const prev = parcelInfoAuditAtByKey.get(key);
  if (prev != null && now - prev < PARCEL_INFO_AUDIT_DEDUPE_MS) return false;
  parcelInfoAuditAtByKey.set(key, now);
  if (parcelInfoAuditAtByKey.size > 800) {
    for (const [k, at] of parcelInfoAuditAtByKey) {
      if (now - at > 60_000) parcelInfoAuditAtByKey.delete(k);
    }
  }
  return true;
}

/** 필지정보 탭 이력 접속페이지 — 허용 목록 외는 parcelInfo */
function parcelLandInfoAuditChannel(raw: unknown): string {
  const c = toStr(raw);
  if (c === 'privateLandAnalysis' || c === 'cadastralResurvey' || c === 'smallPublicPlan') {
    return c;
  }
  return 'parcelInfo';
}

type LinkageProbeResult = {
  xml: string;
  httpStatus: number;
  error?: string;
  ms?: number;
  /** 실제 응답을 준 시스템 (KLIP 폴백 시 kras) */
  system?: 'klip' | 'kras';
};

function newLlqGroupKey(): string {
  return globalThis.crypto?.randomUUID?.() ?? `llq-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function statusFromProbe(probe: LinkageProbeResult): QueryLogStatus {
  if (probe.error) {
    if (probe.error.includes('키/주소 없음') || probe.error.includes('호출하지 않음')) return 'skip';
    return 'fail';
  }
  if (!probe.xml.trim()) return 'empty';
  return 'ok';
}

function statusFromXmlResult(r: { xml: string; error?: string }, hasRows: boolean): QueryLogStatus {
  if (r.error) {
    if (r.error.includes('키/주소 없음') || r.error.includes('호출하지 않음') || r.error.includes('접속정보')) {
      return 'skip';
    }
    return 'fail';
  }
  if (!hasRows) return 'empty';
  return 'ok';
}

function scheduleKrasSkipLogs(args: {
  pnu: string;
  sgg?: string;
  channel: string;
  message?: string;
  svcIds?: readonly string[];
  groupKey?: string;
  clientIp?: string | null;
}) {
  const groupKey = args.groupKey ?? newLlqGroupKey();
  const svcIds = args.svcIds ?? LLQ_AUDIT_KRAS_SVC_IDS;
  const message = args.message?.trim() || undefined;
  const clientIp = args.clientIp?.trim() || undefined;
  scheduleAppendQueryLogs(
    svcIds.map((svcId) => ({
      groupKey,
      channel: args.channel,
      system: llqSystemForSvc(svcId),
      svcId,
      pnu: args.pnu,
      sgg: args.sgg,
      status: 'skip',
      message,
      clientIp,
    }))
  );
}

/** 개발·시연: 행망 미호출이어도 운영과 비슷한 서비스·묶음 형태를 ok로 남겨 UI·보고서 미리보기 */
const NON_PROD_MIRROR_MESSAGE = '브이월드·공공데이터';

function scheduleNonProdMirrorLogs(args: {
  pnu: string;
  sgg?: string;
  channel: string;
  svcIds: readonly string[];
  groupKey?: string;
  clientIp?: string | null;
  message?: string;
}) {
  const groupKey = args.groupKey ?? newLlqGroupKey();
  const message = args.message?.trim() || NON_PROD_MIRROR_MESSAGE;
  const clientIp = args.clientIp?.trim() || undefined;
  scheduleAppendQueryLogs(
    args.svcIds.map((svcId) => ({
      groupKey,
      channel: args.channel,
      system: llqSystemForSvc(svcId),
      svcId,
      pnu: args.pnu,
      sgg: args.sgg,
      status: 'ok',
      message,
      clientIp,
    }))
  );
}

function scheduleKrasProbeLogs(args: {
  pnu: string;
  sgg?: string;
  channel: string;
  groupKey?: string;
  clientIp?: string | null;
  probes: Array<{ svcId: string; probe: LinkageProbeResult }>;
  /** 호출이 성공(ok·empty)했을 때 응답 요약 메시지. 없으면 행망 응답 코드 문구 */
  summaries?: Record<string, { message: string; empty?: boolean }>;
}) {
  const groupKey = args.groupKey ?? newLlqGroupKey();
  const clientIp = args.clientIp?.trim() || undefined;
  const entries: QueryLogInsert[] = args.probes
    .filter((p) => (LLQ_AUDIT_KRAS_SVC_IDS as readonly string[]).includes(p.svcId))
    .map((p) => {
      const base = statusFromProbe(p.probe);
      const summary = base === 'ok' || base === 'empty' ? args.summaries?.[p.svcId] : undefined;
      return {
        groupKey,
        channel: args.channel,
        system: p.probe.system ?? llqSystemForSvc(p.svcId),
        svcId: p.svcId,
        pnu: args.pnu,
        sgg: args.sgg,
        status: summary?.empty ? ('empty' as const) : base,
        ms: p.probe.ms ?? null,
        http: p.probe.httpStatus || null,
        message: summary?.message ?? (p.probe.error || hangmangCallFromProbe(p.svcId, p.probe).detail || null),
        clientIp,
      };
    });
  scheduleAppendQueryLogs(entries);
}

export type ParcelLandModalKind = 'share' | 'move' | 'change' | 'price';

function toStr(value: unknown): string {
  if (value == null) return '';
  return String(value).trim();
}

function toNumPositive(value: unknown): number | null {
  const n = Number(String(value ?? '').replace(/,/g, ''));
  return Number.isFinite(n) && n > 0 ? n : null;
}

type KorepsPriceRow = {
  pannJiga: number | null;
  pannYmd: string;
  baseYear: string;
  baseMon: string;
  jigaJibn: string;
  remark: string;
  raw: KrasBodyRecord;
};

/** KOREPS00011 BODY → 공시지가 행 (최신 1건 우선: 목록 첫 행) */
function parseKorepsPriceRows(xml: string): KorepsPriceRow[] {
  const maps = parseKrasBodyFieldMaps(xml);
  return maps
    .map((raw) => {
      const pannJiga =
        toNumPositive(raw.PANN_JIGA) ??
        toNumPositive(raw.PNILP) ??
        toNumPositive(raw.pblntfPclnd) ??
        toNumPositive(raw.PBLNTF_PCLND);
      return {
        pannJiga,
        pannYmd: toStr(raw.PANN_YMD),
        baseYear: toStr(raw.BASE_YEAR) || toStr(raw.base_year),
        baseMon: toStr(raw.BASE_MON) || toStr(raw.stdmt),
        jigaJibn: toStr(raw.JIGA_JIBN) || toStr(raw.jiga_jibn),
        remark: toStr(raw.REMARK) || toStr(raw.etc_cntn),
        raw,
      };
    })
    .filter((r) => r.pannJiga != null || r.pannYmd || r.baseYear);
}

function pickLatestKorepsPrice(rows: KorepsPriceRow[]): KorepsPriceRow | null {
  if (!rows.length) return null;
  const withPrice = rows.filter((r) => r.pannJiga != null);
  return (withPrice[0] ?? rows[0]) ?? null;
}

function parsePnuParts(pnu: string) {
  return {
    land_loc_cd: pnu.slice(5, 10),
    ledg_gbn: pnu.slice(10, 11),
    bobn: pnu.slice(11, 15),
    bubn: pnu.slice(15, 19),
  };
}

function buildKrasParam(
  pnu: string,
  queryId: string,
  cfg: ReturnType<typeof getLandLinkageConfig>,
  connSysId?: string
): string {
  const parts = parsePnuParts(pnu);
  const qs = new URLSearchParams();
  qs.set('conn_sys_id', connSysId || cfg.krasKey);
  qs.set('conn_svc_id', queryId);
  qs.set('adm_sect_cd', cfg.sggCode);
  qs.set('land_loc_cd', parts.land_loc_cd);
  qs.set('ledg_gbn', parts.ledg_gbn);
  qs.set('bobn', parts.bobn);
  qs.set('bubn', parts.bubn);
  return qs.toString();
}

function buildKrasUrl(cfg: ReturnType<typeof getLandLinkageConfig>): string | null {
  if (!cfg.krasIp || !cfg.krasPort) return null;
  const path = cfg.krasPath.startsWith('/') ? cfg.krasPath : `/${cfg.krasPath}`;
  return `http://${cfg.krasIp}:${cfg.krasPort}${path === '/' ? '' : path}`;
}

/** KOREPS ※공시지가 시스템 — URL에 쿼리ID 경로 붙임 (v6 동일) */
function buildKorepsUrl(cfg: ReturnType<typeof getLandLinkageConfig>): string | null {
  if (!cfg.korepsIp || !cfg.korepsPort || !cfg.korepsKey || !cfg.sggCode) return null;
  const base = cfg.korepsPath.startsWith('/')
    ? cfg.korepsPath
    : cfg.korepsPath
      ? `/${cfg.korepsPath}`
      : '';
  const withSlash = base.endsWith('/') ? base.slice(0, -1) : base;
  return `http://${cfg.korepsIp}:${cfg.korepsPort}${withSlash}/${KOREPS_PRICE_QUERY_ID}`;
}

function linkageXmlIssue(xml: string): string | null {
  const head = xml.slice(0, 800);
  if (/<!DOCTYPE html/i.test(head) || /<html[\s>]/i.test(head) || /Licensed to the Apache Software Foundation/i.test(head)) {
    return '행망이 웹 페이지를 반환(게이트웨이 경로 확인)';
  }
  if (!/<\?xml|<RESPONSE[\s>]|<HEADER[\s>]/i.test(head)) return null;
  const code = xml.match(/<CODE>([\s\S]*?)<\/CODE>/i)?.[1]?.trim() ?? '';
  const msg = xml.match(/<MESSAGE>([\s\S]*?)<\/MESSAGE>/i)?.[1]?.trim() ?? '';
  if (code === '0000' || /^success$/i.test(msg)) return null;
  if (msg) return `행망 응답: ${msg}`;
  return '행망 XML 오류';
}

type LinkageXmlResult = { xml: string; error?: string; system?: 'klip' | 'kras' };

function krasLandUseReady(cfg: ReturnType<typeof getLandLinkageConfig>): boolean {
  return Boolean(buildKrasUrl(cfg) && cfg.krasKey && cfg.sggCode);
}

function landUseConfigured(cfg: ReturnType<typeof getLandLinkageConfig>): boolean {
  // KLIP 우선이어도 폴백용 KRAS가 있으면 조회 가능
  if (providerFor(KRAS_LAND_USE_QUERY_ID) === 'klip') {
    return Boolean(klipConn()) || krasLandUseReady(cfg);
  }
  return krasLandUseReady(cfg);
}

async function fetchKrasLandUseXmlOnly(
  pnu: string,
  cfg: ReturnType<typeof getLandLinkageConfig>
): Promise<LinkageXmlResult> {
  const url = buildKrasUrl(cfg);
  if (!url || !cfg.krasKey || !cfg.sggCode) {
    return { xml: '', error: '토지행정망 접속정보(키·주소·시군구 코드)가 없습니다.', system: 'kras' };
  }
  const r = await fetchLinkageXmlResult(
    url,
    buildKrasParam(pnu, KRAS_LAND_USE_QUERY_ID, cfg),
    undefined,
    'GET'
  );
  return { ...r, system: 'kras' };
}

/** KLIP 우선 → 오류·빈결과(4018·BODY 없음)면 KRAS */
async function fetchLandUseXml(
  pnu: string,
  cfg: ReturnType<typeof getLandLinkageConfig>
): Promise<LinkageXmlResult> {
  if (providerFor(KRAS_LAND_USE_QUERY_ID) === 'klip' && klipConn()) {
    const klip = await klipXml('KRAS000025', parsePnuParts(pnu));
    if (klipXmlUsable(klip)) {
      const rows = parseKrasBodyFieldMaps(klip.xml);
      if (rows.length) return { xml: klip.xml, system: 'klip' };
    }
    if (krasLandUseReady(cfg)) {
      console.warn(
        `[landLinkage] 이용계획 KLIP 빈결과/실패 → KRAS 폴백 pnu=${pnu}` +
          (klip.error ? ` (${klip.error})` : '')
      );
      return fetchKrasLandUseXmlOnly(pnu, cfg);
    }
    if (klip.error) return { xml: '', error: klip.error, system: 'klip' };
    return { xml: '', system: 'klip' };
  }
  return fetchKrasLandUseXmlOnly(pnu, cfg);
}

async function probeLandUseXml(
  pnu: string,
  cfg: ReturnType<typeof getLandLinkageConfig>
): Promise<LinkageProbeResult> {
  const started = Date.now();
  const r = await fetchLandUseXml(pnu, cfg);
  const ms = Date.now() - started;
  if (r.error) {
    const httpMatch = r.error.match(/^HTTP (\d+)/);
    return {
      xml: r.xml,
      httpStatus: httpMatch ? Number(httpMatch[1]) : 0,
      error: r.error,
      ms,
      system: r.system,
    };
  }
  return { xml: r.xml, httpStatus: 200, ms, system: r.system };
}

function pickXmlTag(xml: string, tag: string): string {
  const m = xml.match(new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`, 'i'));
  return m?.[1]?.trim() ?? '';
}

async function fetchLinkageXmlResult(
  url: string,
  query: string,
  timeoutMs?: number,
  method: 'GET' | 'POST' = 'POST'
): Promise<LinkageXmlResult> {
  const ms = timeoutMs ?? PARCEL_ANALYSIS_LINKAGE_TIMEOUT_MS;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  const q = query.replace(/^\?/, '');
  const requestUrl = method === 'GET' ? `${url.replace(/\/+$/, '')}?${q}` : url;
  const shown = redactKrasUrl(requestUrl);
  try {
    const res =
      method === 'GET'
        ? await fetch(requestUrl, {
            method: 'GET',
            signal: controller.signal,
            cache: 'no-store',
          })
        : await fetch(url, {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8' },
            body: q,
            signal: controller.signal,
            cache: 'no-store',
          });
    const buf = Buffer.from(await res.arrayBuffer());
    const xml = decodeGatewayBody(buf);
    const requestHint = method === 'POST' ? `본문: ${q.replace(/conn_sys_id=[^&]*/gi, 'conn_sys_id=***')}\n\n` : '';
    if (!res.ok) {
      logKrasGatewayFault(requestUrl, `HTTP ${res.status}`, `${requestHint}${xml}`);
      return { xml: '', error: `HTTP ${res.status} (${shown})` };
    }
    if (!xml.trim()) return { xml: '', error: `빈 응답 (${shown})` };
    const xmlErr = krasXmlFault(buf, true);
    if (xmlErr) {
      logKrasGatewayFault(requestUrl, xmlErr.message, `${requestHint}${xmlErr.xml}`);
      return { xml: '', error: `${xmlErr.message} (${shown})` };
    }
    const issue = linkageXmlIssue(xml);
    if (issue) {
      logKrasGatewayFault(requestUrl, issue, `${requestHint}${xml}`);
      return { xml: '', error: `${issue} (${shown})` };
    }
    return { xml };
  } catch (e) {
    const name = e instanceof Error ? e.name : '';
    if (name === 'AbortError' || (e instanceof Error && /aborted/i.test(e.message))) {
      return { xml: '', error: `시간 초과 ${ms}ms (${shown})` };
    }
    const msg = e instanceof Error ? e.message : String(e);
    return { xml: '', error: `연결 실패 (${shown}) ${msg}` };
  } finally {
    clearTimeout(timer);
  }
}

async function probeLinkageXml(
  url: string,
  query: string,
  timeoutMs?: number,
  method: 'GET' | 'POST' = 'POST'
): Promise<LinkageProbeResult> {
  const started = Date.now();
  const r = await fetchLinkageXmlResult(url, query, timeoutMs, method);
  const ms = Date.now() - started;
  if (r.error) {
    const httpMatch = r.error.match(/^HTTP (\d+)/);
    return { xml: r.xml, httpStatus: httpMatch ? Number(httpMatch[1]) : 0, error: r.error, ms };
  }
  return { xml: r.xml, httpStatus: 200, ms };
}

async function fetchLinkageXml(
  url: string,
  query: string,
  timeoutMs?: number,
  method: 'GET' | 'POST' = 'POST'
): Promise<string> {
  const r = await fetchLinkageXmlResult(url, query, timeoutMs, method);
  return r.xml;
}

function hangmangCallFromProbe(svcId: string, probe: LinkageProbeResult): HangmangCallLine {
  if (probe.error && !probe.xml) {
    const skipped = probe.error.includes('키/주소 없음');
    return { svcId, called: !skipped, detail: probe.error };
  }
  const code = pickXmlTag(probe.xml, 'CODE');
  const message = pickXmlTag(probe.xml, 'MESSAGE');
  if (code || message) {
    return { svcId, called: true, detail: [code, message].filter(Boolean).join(' ') };
  }
  if (probe.httpStatus && probe.httpStatus !== 200) {
    return { svcId, called: true, detail: `HTTP${probe.httpStatus}` };
  }
  if (probe.xml.trim()) {
    return { svcId, called: true, detail: `HTTP${probe.httpStatus || 200}` };
  }
  return { svcId, called: true, detail: '응답없음' };
}

function skippedHangmangCalls(reason: string): HangmangCallLine[] {
  return [
    ...PARCEL_INFO_TAB_SVC_IDS.map((svcId) => ({ svcId, called: false, detail: reason })),
    {
      svcId: KRAS_SHARE_QUERY_ID,
      called: false,
      detail: reason || '모달 시 조회',
    },
    {
      svcId: KRAS_MOVE_HIST_QUERY_ID,
      called: false,
      detail: reason || '모달 시 조회',
    },
    {
      svcId: KRAS_CHANGE_HIST_QUERY_ID,
      called: false,
      detail: reason || '모달 시 조회',
    },
    {
      svcId: KOREPS_PRICE_QUERY_ID,
      called: false,
      detail: reason || '모달 시 조회',
    },
  ];
}

/** 필지정보 탭용 — 토지대장·이용계획만 호출·이력. 공유·이동·변동·공시지가는 모달 시 */
async function probeHangmangCalls(
  pnu: string,
  cfg: ReturnType<typeof getLandLinkageConfig>
): Promise<{
  calls: HangmangCallLine[];
  landXml: string;
  useXml: string;
  auditProbes: Array<{ svcId: string; probe: LinkageProbeResult }>;
}> {
  const krasUrl = buildKrasUrl(cfg);
  const emptyProbe: LinkageProbeResult = { xml: '', httpStatus: 0, error: undefined };
  const krasReady = Boolean(krasUrl && cfg.krasKey && cfg.sggCode);
  const useReady = landUseConfigured(cfg);

  const [p002, p025] = await Promise.all([
    krasReady
      ? probeLinkageXml(krasUrl!, buildKrasParam(pnu, KRAS_LAND_QUERY_ID, cfg), undefined, 'GET')
      : Promise.resolve({ ...emptyProbe, error: '키/주소 없음' }),
    useReady
      ? probeLandUseXml(pnu, cfg)
      : Promise.resolve({ ...emptyProbe, error: '키/주소 없음' }),
  ]);

  return {
    calls: [
      hangmangCallFromProbe(KRAS_LAND_QUERY_ID, p002),
      hangmangCallFromProbe(KRAS_LAND_USE_QUERY_ID, p025),
      { svcId: KRAS_SHARE_QUERY_ID, called: false, detail: '모달 시 조회' },
      { svcId: KRAS_MOVE_HIST_QUERY_ID, called: false, detail: '모달 시 조회' },
      { svcId: KRAS_CHANGE_HIST_QUERY_ID, called: false, detail: '모달 시 조회' },
      { svcId: KOREPS_PRICE_QUERY_ID, called: false, detail: '모달 시 조회' },
    ],
    landXml: p002.xml,
    useXml: p025.xml,
    auditProbes: [
      { svcId: KRAS_LAND_QUERY_ID, probe: p002 },
      { svcId: KRAS_LAND_USE_QUERY_ID, probe: p025 },
    ],
  };
}

async function fetchKrasForPnu(
  pnu: string,
  cfg: ReturnType<typeof getLandLinkageConfig>,
  logCtx?: { channel: string; groupKey: string }
): Promise<NormalizedParcelLand | null> {
  const url = buildKrasUrl(cfg);
  if (!url || !cfg.krasKey || !cfg.sggCode) {
    if (logCtx) {
      scheduleAppendQueryLogs([
        {
          groupKey: logCtx.groupKey,
          channel: logCtx.channel,
          system: llqSystemForSvc(KRAS_LAND_QUERY_ID),
          svcId: KRAS_LAND_QUERY_ID,
          pnu,
          sgg: cfg.sggCode,
          status: 'skip',
          message: '토지행정망 접속정보가 없습니다.',
        },
      ]);
    }
    return null;
  }
  const started = Date.now();
  const r = await fetchLinkageXmlResult(url, buildKrasParam(pnu, KRAS_LAND_QUERY_ID, cfg), undefined, 'GET');
  const ms = Date.now() - started;
  const rows = r.error ? [] : parseKrasLandInfoRows(r.xml);
  const row = rows[0];
  if (logCtx) {
    scheduleAppendQueryLogs([
      {
        groupKey: logCtx.groupKey,
        channel: logCtx.channel,
        system: llqSystemForSvc(KRAS_LAND_QUERY_ID),
        svcId: KRAS_LAND_QUERY_ID,
        pnu,
        sgg: cfg.sggCode,
        status: statusFromXmlResult(r, !!row),
        ms,
        message: r.error || (!row ? '토지대장 응답에 필지 항목이 없습니다.' : krasMsgLandRow()),
      },
    ]);
  }
  if (!row) return null;
  const resolvedPnu = buildPnuFromKrasRow(row) || pnu;
  return normalizeFromKrasRow(resolvedPnu, row);
}

async function fetchKrasBatch(
  pnus: string[],
  cfg: ReturnType<typeof getLandLinkageConfig>,
  logCtx?: { channel: string; groupKey: string }
): Promise<ParcelLandEnrichmentMap> {
  const results = await mapPool(pnus, PARCEL_ANALYSIS_LINKAGE_CONCURRENCY, (pnu) =>
    fetchKrasForPnu(pnu, cfg, logCtx)
  );
  const out: ParcelLandEnrichmentMap = {};
  pnus.forEach((pnu, idx) => {
    const row = results[idx];
    if (row) out[pnu] = row;
  });
  return out;
}

async function fetchKorepsPriceForPnu(
  pnu: string,
  cfg: ReturnType<typeof getLandLinkageConfig>,
  logCtx?: { channel: string; groupKey: string }
): Promise<number | null> {
  const url = buildKorepsUrl(cfg);
  if (!url) {
    if (logCtx) {
      scheduleAppendQueryLogs([
        {
          groupKey: logCtx.groupKey,
          channel: logCtx.channel,
          system: 'koreps',
          svcId: KOREPS_PRICE_QUERY_ID,
          pnu,
          sgg: cfg.sggCode,
          status: 'skip',
          message: '공시지가 접속정보가 없습니다.',
        },
      ]);
    }
    return null;
  }
  const started = Date.now();
  const r = await fetchLinkageXmlResult(
    url,
    buildKrasParam(pnu, KOREPS_PRICE_QUERY_ID, cfg, cfg.korepsKey),
    undefined,
    'POST'
  );
  const ms = Date.now() - started;
  const latest = r.error ? null : pickLatestKorepsPrice(parseKorepsPriceRows(r.xml));
  const price = latest?.pannJiga ?? null;
  if (logCtx) {
    scheduleAppendQueryLogs([
      {
        groupKey: logCtx.groupKey,
        channel: logCtx.channel,
        system: 'koreps',
        svcId: KOREPS_PRICE_QUERY_ID,
        pnu,
        sgg: cfg.sggCode,
        status: statusFromXmlResult(r, price != null && price > 0),
        ms,
        message:
          r.error ||
          (price == null || !(price > 0)
            ? '공시지가 응답 없음'
            : krasMsgPrice({ year: latest?.baseYear, price })),
      },
    ]);
  }
  return price;
}

/** KRAS에 공시가 없거나 행 없을 때 KOREPS00011로 공시지가 보강 */
async function applyKorepsPrices(
  pnus: string[],
  enrichments: ParcelLandEnrichmentMap,
  cfg: ReturnType<typeof getLandLinkageConfig>,
  logCtx?: { channel: string; groupKey: string }
): Promise<{ enrichments: ParcelLandEnrichmentMap; used: boolean }> {
  if (!buildKorepsUrl(cfg)) return { enrichments, used: false };

  const targets = pnus.filter((pnu) => {
    const row = enrichments[pnu];
    return !row || row.publicPrice == null || !(row.publicPrice > 0);
  });
  if (!targets.length) return { enrichments, used: false };

  const prices = await mapPool(targets, PARCEL_ANALYSIS_LINKAGE_CONCURRENCY, (pnu) =>
    fetchKorepsPriceForPnu(pnu, cfg, logCtx)
  );

  const next = { ...enrichments };
  let used = false;
  targets.forEach((pnu, i) => {
    const price = prices[i];
    if (price == null || !(price > 0)) return;
    used = true;
    const prev = next[pnu];
    if (prev) {
      next[pnu] = {
        ...prev,
        publicPrice: price,
        source:
          prev.source && prev.source !== 'koreps' && prev.source !== 'db'
            ? 'mixed'
            : 'koreps',
      };
    } else {
      next[pnu] = {
        pnu,
        jimok: '',
        jimokNm: '',
        areaSqm: 0,
        ownerName: '',
        ownerType: '',
        publicPrice: price,
        source: 'koreps',
      };
    }
  });
  return { enrichments: next, used };
}

async function mapPool<T, R>(
  items: T[],
  concurrency: number,
  worker: (item: T) => Promise<R>
): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let idx = 0;
  async function run() {
    while (idx < items.length) {
      const i = idx++;
      out[i] = await worker(items[i]!);
    }
  }
  const workers = Array.from({ length: Math.min(concurrency, items.length) }, () => run());
  await Promise.all(workers);
  return out;
}

function mergeMaps(...maps: ParcelLandEnrichmentMap[]): ParcelLandEnrichmentMap {
  const out: ParcelLandEnrichmentMap = {};
  for (const map of maps) Object.assign(out, map);
  return out;
}

/** PNU 목록 보강 — 서버는 행망(KRAS → KOREPS 공시). 브이월드는 클라이언트 JSONP. */
export async function enrichParcelLandsByPnus(params: {
  pnus: string[];
  /** 이용계획 등과 같은 사용자 동작이면 공유 */
  groupKey?: string;
}): Promise<{ enrichments: ParcelLandEnrichmentMap; source: ParcelLandSource | 'mixed' | 'db' }> {
  const cfg = getLandLinkageConfig();
  const unique = [...new Set((params.pnus ?? []).map((p) => toStr(p)).filter((p) => /^\d{19}$/.test(p)))];
  const pnus = unique;
  if (!pnus.length) return { enrichments: {}, source: 'db' };

  let enrichments: ParcelLandEnrichmentMap = {};
  const usedSources = new Set<ParcelLandSource>();
  const groupKey = toStr(params.groupKey) || newLlqGroupKey();

  if (cfg.useKras) {
    const kras = await fetchKrasBatch(pnus, cfg, {
      channel: 'parcelAnalysis',
      groupKey,
    });
    enrichments = mergeMaps(enrichments, kras);
    if (Object.keys(kras).length) usedSources.add('kras');

    const koreps = await applyKorepsPrices(pnus, enrichments, cfg, {
      channel: 'parcelAnalysis',
      groupKey,
    });
    enrichments = koreps.enrichments;
    if (koreps.used) usedSources.add('koreps');
  } else {
    for (const pnu of pnus) {
      scheduleNonProdMirrorLogs({
        pnu,
        sgg: cfg.sggCode,
        channel: 'parcelAnalysis',
        svcIds: [KRAS_LAND_QUERY_ID],
        groupKey,
      });
    }
  }

  let source: ParcelLandSource | 'mixed' | 'db' = 'db';
  if (usedSources.size === 1) source = [...usedSources][0]!;
  else if (usedSources.size > 1) source = 'mixed';

  return { enrichments, source };
}

async function fetchKrasLandUseZonesForPnu(
  pnu: string,
  cfg: ReturnType<typeof getLandLinkageConfig>,
  logCtx?: { channel: string; groupKey: string }
): Promise<string[]> {
  if (!landUseConfigured(cfg)) {
    if (logCtx) {
      scheduleAppendQueryLogs([
        {
          groupKey: logCtx.groupKey,
          channel: logCtx.channel,
          system: llqSystemForSvc(KRAS_LAND_USE_QUERY_ID),
          svcId: KRAS_LAND_USE_QUERY_ID,
          pnu,
          sgg: cfg.sggCode,
          status: 'skip',
          message: '토지행정망 접속정보가 없습니다.',
        },
      ]);
    }
    return [];
  }
  const started = Date.now();
  const r = await fetchLandUseXml(pnu, cfg);
  const ms = Date.now() - started;
  const zones = r.error ? [] : zonesFromKrasLandUseRows(parseKrasBodyFieldMaps(r.xml));
  if (logCtx) {
    scheduleAppendQueryLogs([
      {
        groupKey: logCtx.groupKey,
        channel: logCtx.channel,
        system: r.system ?? llqSystemForSvc(KRAS_LAND_USE_QUERY_ID),
        svcId: KRAS_LAND_USE_QUERY_ID,
        pnu,
        sgg: cfg.sggCode,
        status: statusFromXmlResult(r, zones.length > 0),
        ms,
        message: r.error || (!zones.length ? '이용계획 응답 없음' : krasMsgLandUse(zones.length)),
      },
    ]);
  }
  return zones;
}

/** 토지이용계획 용도지역 — 서버는 행망(KRAS)만. 브이월드는 클라이언트 JSONP. */
export async function fetchLandUseZonesByPnus(params: {
  pnus?: string[];
  /** 토지대장 보강 등과 같은 사용자 동작이면 공유 */
  groupKey?: string;
}): Promise<{ ok: boolean; zonesByPnu: Record<string, string[]>; error?: string }> {
  const empty = { ok: false as const, zonesByPnu: {} as Record<string, string[]> };
  const cfg = getLandLinkageConfig();
  const unique = [...new Set((params.pnus ?? []).map((p) => toStr(p)).filter((p) => /^\d{19}$/.test(p)))];
  if (!unique.length) return { ok: true, zonesByPnu: {} };

  const zonesByPnu: Record<string, string[]> = {};
  const groupKey = toStr(params.groupKey) || newLlqGroupKey();

  try {
    const useKlipLandUse = providerFor(KRAS_LAND_USE_QUERY_ID) === 'klip';
    if (cfg.useKras || useKlipLandUse) {
      const krasResults = await mapPool(unique, PARCEL_ANALYSIS_LINKAGE_CONCURRENCY, (pnu) =>
        fetchKrasLandUseZonesForPnu(pnu, cfg, { channel: 'parcelAnalysis', groupKey })
      );
      unique.forEach((pnu, i) => {
        const zones = krasResults[i] ?? [];
        if (zones.length) zonesByPnu[pnu] = zones;
      });
    } else {
      for (const pnu of unique) {
        scheduleNonProdMirrorLogs({
          pnu,
          sgg: cfg.sggCode,
          channel: 'parcelAnalysis',
          svcIds: [KRAS_LAND_USE_QUERY_ID],
          groupKey,
        });
      }
    }

    return { ok: true, zonesByPnu };
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    return { ...empty, error: msg };
  }
}

async function fetchKrasLandInfoRowForPnu(
  pnu: string,
  cfg: ReturnType<typeof getLandLinkageConfig>
): Promise<{ row: ReturnType<typeof parseKrasLandInfoRows>[number] | null; error?: string }> {
  const url = buildKrasUrl(cfg);
  if (!url || !cfg.krasKey || !cfg.sggCode) {
    return { row: null, error: '토지행정망 접속정보(키·주소·시군구 코드)가 없습니다.' };
  }
  const r = await fetchLinkageXmlResult(url, buildKrasParam(pnu, KRAS_LAND_QUERY_ID, cfg), undefined, 'GET');
  if (r.error) return { row: null, error: `토지대장 ${r.error}` };
  const row = parseKrasLandInfoRows(r.xml)[0] ?? null;
  if (!row) return { row: null, error: '토지대장 응답에 필지 항목이 없습니다.' };
  return { row };
}

async function fetchKrasLandUseRowsForPnu(
  pnu: string,
  cfg: ReturnType<typeof getLandLinkageConfig>
): Promise<{ rows: KrasBodyRecord[]; error?: string }> {
  if (!landUseConfigured(cfg)) {
    return { rows: [], error: '토지행정망 접속정보(키·주소·시군구 코드)가 없습니다.' };
  }
  const r = await fetchLandUseXml(pnu, cfg);
  if (r.error) return { rows: [], error: `이용계획 ${r.error}` };
  return { rows: parseKrasBodyFieldMaps(r.xml) };
}

/** 우클릭 필지정보 탭 — 서버는 행망(KRAS)만. 브이월드는 클라이언트 JSONP. */
export async function fetchParcelLandInfoTab(params: {
  pnu?: string;
  clientIp?: string;
  /** 이력 접속페이지. 사유지분석 상세 등 */
  channel?: string;
}): Promise<
  ParcelLandInfoTabData & {
    ok: boolean;
    error?: string;
    krasSkipReason?: string;
    hangmangCalls?: HangmangCallLine[];
  }
> {
  const pnu = toStr(params.pnu);
  const clientIp = toStr(params.clientIp) || undefined;
  const channel = parcelLandInfoAuditChannel(params.channel);
  const empty = { ...emptyParcelLandInfoTab(), ok: false as const };
  if (!/^\d{19}$/.test(pnu)) return { ...empty, error: '유효한 PNU(19자리)가 필요합니다.' };

  const cfg = getLandLinkageConfig();
  const sessionUsrId = await getSessionUsrId().catch(() => null);
  const writeAudit = claimParcelInfoAuditSlot(sessionUsrId, pnu, channel);

  try {
    const useKlipLandUse = providerFor(KRAS_LAND_USE_QUERY_ID) === 'klip' && landUseConfigured(cfg);
    if (!cfg.useKras && !useKlipLandUse) {
      // 개발·시연: 행망 미호출이어도 운영과 같이 토지대장·이용계획 묶음(ok)으로 이력 미리보기
      if (writeAudit) {
        scheduleNonProdMirrorLogs({
          pnu,
          sgg: cfg.sggCode,
          channel,
          svcIds: PARCEL_INFO_TAB_SVC_IDS,
          clientIp,
        });
      }
      return {
        ...emptyParcelLandInfoTab(),
        ok: true,
        hangmangCalls: skippedHangmangCalls(''),
      };
    }

    const probed = await probeHangmangCalls(pnu, cfg);
    const landRow = parseKrasLandInfoRows(probed.landXml)[0] ?? null;
    const useRows = parseKrasBodyFieldMaps(probed.useXml);
    const krasTab = mapKrasToParcelLandInfoTab(landRow, useRows);
    // 소유자명: 통합제어 또는 KRAS 권한 회수 / 등록번호·주소: KRAS 권한 회수만(v6 필지정보 범위)
    const { maskOwnerNm, maskWide } = await getPersonInfoMaskFlagsForSession();
    if (writeAudit) {
      // 이력 메시지: 응답 요약(건수·원문 제공/마스킹 여부). 성명·등록번호·주소 값은 남기지 않음
      const zoneCount = zonesFromKrasLandUseRows(useRows).length;
      scheduleKrasProbeLogs({
        pnu,
        sgg: cfg.sggCode,
        channel,
        clientIp,
        probes: probed.auditProbes,
        summaries: {
          [KRAS_LAND_QUERY_ID]: landRow
            ? {
                message: krasMsgLandInfo({
                  maskOwnerNm,
                  maskWide,
                  hasOwner: krasTab.possessions.length > 0,
                }),
              }
            : { message: '토지대장 응답에 필지 항목이 없습니다.', empty: true },
          [KRAS_LAND_USE_QUERY_ID]: zoneCount
            ? { message: krasMsgLandUse(zoneCount) }
            : { message: '이용계획 응답 없음', empty: true },
        },
      });
    }
    if (maskOwnerNm || maskWide) {
      krasTab.possessions = krasTab.possessions.map((row) => {
        const next = { ...row };
        if (maskOwnerNm && next.ownerNm) {
          next.ownerNm = maskPersonFieldByLength(next.ownerNm);
        }
        if (maskWide) {
          if (next.dregno) next.dregno = maskPersonFieldByLength(next.dregno);
          if (next.ownerAddr) next.ownerAddr = maskPersonFieldByLength(next.ownerAddr);
        }
        return next;
      });
    }
    if (hasParcelLandInfoTabData(krasTab)) {
      return { ...krasTab, ok: true, hangmangCalls: probed.calls };
    }

    const krasSkipReason =
      [landRow ? undefined : '토지대장 응답에 필지 항목이 없습니다.', useRows.length ? undefined : '이용계획 응답 없음']
        .filter(Boolean)
        .join(' · ') || '행망 응답을 필지정보에 쓸 수 없음';
    console.warn(`[landLinkage] 필지정보 행망 미사용 pnu=${pnu} ${krasSkipReason}`);
    return {
      ...emptyParcelLandInfoTab(),
      ok: true,
      krasSkipReason,
      hangmangCalls: probed.calls,
    };
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    console.warn(`[landLinkage] 필지정보 행망 예외 pnu=${pnu} ${msg}`);
    if (writeAudit) {
      scheduleKrasSkipLogs({
        pnu,
        sgg: cfg.sggCode,
        channel,
        message: msg,
        svcIds: PARCEL_INFO_TAB_SVC_IDS,
        clientIp,
      });
    }
    return { ...empty, error: msg, krasSkipReason: msg, hangmangCalls: skippedHangmangCalls(msg) };
  }
}

function formatKrasYmd(raw: string): string {
  const d = toStr(raw).replace(/\D/g, '');
  if (d.length >= 8) return `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}`;
  return toStr(raw);
}

function formatPriceCell(value: unknown): string {
  const n = toNumPositive(value);
  if (n == null) return toStr(value) || '-';
  return `${n.toLocaleString('ko-KR')}원/㎡`;
}

function formatAreaCell(value: unknown): string {
  const raw = String(value ?? '').trim();
  if (!raw) return '-';
  const n = Number(raw.replace(/,/g, ''));
  if (!Number.isFinite(n)) return raw || '-';
  return `${n.toLocaleString('ko-KR')}㎡`;
}

export type KorepsPriceHistoryItem = {
  year: string;
  month: string;
  price: number | null;
  announceDate: string;
  remark: string;
};

/**
 * 필지 1건 연도별 공시지가 — 우클릭 «공시지가 조회»와 같은 행망 요청을 숫자 값으로 돌려준다.
 * 행망을 쓰지 않는 실행(개발 등)이거나 접속정보가 없으면 rows 없이 message만 채운다.
 */
export async function fetchKorepsPriceHistory(params: { pnu?: string }): Promise<{
  rows: KorepsPriceHistoryItem[];
  message?: string;
  error?: string;
}> {
  const pnu = toStr(params.pnu);
  if (!/^\d{19}$/.test(pnu)) return { rows: [], error: '유효한 PNU(19자리)가 필요합니다.' };
  const cfg = getLandLinkageConfig();
  const groupKey = newLlqGroupKey();
  const channel = 'officialPrice';
  if (!cfg.useKras) {
    scheduleNonProdMirrorLogs({
      pnu,
      sgg: cfg.sggCode,
      channel,
      svcIds: [KOREPS_PRICE_QUERY_ID],
      groupKey,
    });
    return { rows: [] };
  }
  const url = buildKorepsUrl(cfg);
  if (!url) {
    scheduleKrasSkipLogs({
      pnu,
      sgg: cfg.sggCode,
      channel,
      message: '공시지가 접속정보가 없습니다.',
      svcIds: [KOREPS_PRICE_QUERY_ID],
      groupKey,
    });
    return { rows: [], message: '공시지가 접속정보가 없습니다.' };
  }
  try {
    const started = Date.now();
    const r = await fetchLinkageXmlResult(
      url,
      buildKrasParam(pnu, KOREPS_PRICE_QUERY_ID, cfg, cfg.korepsKey),
      undefined,
      'POST'
    );
    const ms = Date.now() - started;
    if (r.error) {
      scheduleAppendQueryLogs([
        {
          groupKey,
          channel,
          system: 'koreps',
          svcId: KOREPS_PRICE_QUERY_ID,
          pnu,
          sgg: cfg.sggCode,
          status: 'fail',
          ms,
          message: r.error,
        },
      ]);
      return { rows: [], error: r.error };
    }
    const rows = parseKorepsPriceRows(r.xml).map((item) => ({
      year: item.baseYear,
      month: item.baseMon,
      price: item.pannJiga,
      announceDate: item.pannYmd,
      remark: item.remark,
    }));
    scheduleAppendQueryLogs([
      {
        groupKey,
        channel,
        system: 'koreps',
        svcId: KOREPS_PRICE_QUERY_ID,
        pnu,
        sgg: cfg.sggCode,
        status: statusFromXmlResult(r, rows.length > 0),
        ms,
        http: 200,
        message: rows.length
          ? krasMsgPrice({ count: rows.length, year: rows[0].year, price: rows[0].price })
          : '요청된 공시지가 데이터가 없습니다.',
      },
    ]);
    return { rows };
  } catch (e: unknown) {
    const message = e instanceof Error ? e.message : String(e);
    scheduleAppendQueryLogs([
      {
        groupKey,
        channel,
        system: 'koreps',
        svcId: KOREPS_PRICE_QUERY_ID,
        pnu,
        sgg: cfg.sggCode,
        status: 'fail',
        message,
      },
    ]);
    return { rows: [], error: message };
  }
}

/** 우클릭 필지정보 모달 — 공유인·이동연혁·변동연혁·공시지가 목록 */
export async function fetchParcelLandModalList(params: {
  pnu?: string;
  kind?: ParcelLandModalKind;
  clientIp?: string;
}): Promise<{
  ok: boolean;
  kind: ParcelLandModalKind | null;
  headers: string[];
  rows: string[][];
  message?: string;
  error?: string;
}> {
  const clientIp = toStr(params.clientIp) || undefined;
  return runWithAuditClientIpHint(clientIp, () => fetchParcelLandModalListInner(params));
}

async function fetchParcelLandModalListInner(params: {
  pnu?: string;
  kind?: ParcelLandModalKind;
  clientIp?: string;
}): Promise<{
  ok: boolean;
  kind: ParcelLandModalKind | null;
  headers: string[];
  rows: string[][];
  message?: string;
  error?: string;
}> {
  const pnu = toStr(params.pnu);
  const kind = params.kind;
  const clientIp = toStr(params.clientIp) || undefined;
  if (!kind || !['share', 'move', 'change', 'price'].includes(kind)) {
    return { ok: false, kind: null, headers: [], rows: [], error: '조회 종류가 필요합니다.' };
  }
  if (!/^\d{19}$/.test(pnu)) {
    return { ok: false, kind, headers: [], rows: [], error: '유효한 PNU(19자리)가 필요합니다.' };
  }

  const cfg = getLandLinkageConfig();
  const modalSvcId =
    kind === 'share'
      ? KRAS_SHARE_QUERY_ID
      : kind === 'move'
        ? KRAS_MOVE_HIST_QUERY_ID
        : kind === 'change'
          ? KRAS_CHANGE_HIST_QUERY_ID
          : null;

  if (!cfg.useKras) {
    const mirrorSvcId = modalSvcId ?? (kind === 'price' ? KOREPS_PRICE_QUERY_ID : null);
    if (mirrorSvcId) {
      scheduleNonProdMirrorLogs({
        pnu,
        sgg: cfg.sggCode,
        channel: 'parcelModal',
        svcIds: [mirrorSvcId],
        clientIp,
      });
    }
    return {
      ok: true,
      kind,
      headers: [],
      rows: [],
    };
  }

  try {
    if (kind === 'price') {
      const groupKey = newLlqGroupKey();
      const url = buildKorepsUrl(cfg);
      if (!url) {
        scheduleKrasSkipLogs({
          pnu,
          sgg: cfg.sggCode,
          channel: 'parcelModal',
          message: '공시지가 접속정보가 없습니다.',
          svcIds: [KOREPS_PRICE_QUERY_ID],
          groupKey,
        });
        return { ok: true, kind, headers: [], rows: [], message: '공시지가 접속정보가 없습니다.' };
      }
      const started = Date.now();
      const r = await fetchLinkageXmlResult(
        url,
        buildKrasParam(pnu, KOREPS_PRICE_QUERY_ID, cfg, cfg.korepsKey),
        undefined,
        'POST'
      );
      const ms = Date.now() - started;
      if (r.error) {
        scheduleAppendQueryLogs([
          {
            groupKey,
            channel: 'parcelModal',
            system: 'koreps',
            svcId: KOREPS_PRICE_QUERY_ID,
            pnu,
            sgg: cfg.sggCode,
            status: 'fail',
            ms,
            message: r.error,
          },
        ]);
        return { ok: false, kind, headers: [], rows: [], error: r.error };
      }
      const parsed = parseKorepsPriceRows(r.xml);
      const headers = ['공시지가', '공시일자', '기준년도', '기준월', '지번', '비고'];
      const rows = parsed.map((item) => [
        formatPriceCell(item.pannJiga ?? item.raw.PANN_JIGA),
        formatKrasYmd(item.pannYmd),
        item.baseYear ? `${item.baseYear}년` : '-',
        item.baseMon ? `${item.baseMon}월` : '-',
        item.jigaJibn || '-',
        item.remark || '-',
      ]);
      scheduleAppendQueryLogs([
        {
          groupKey,
          channel: 'parcelModal',
          system: 'koreps',
          svcId: KOREPS_PRICE_QUERY_ID,
          pnu,
          sgg: cfg.sggCode,
          status: statusFromXmlResult(r, rows.length > 0),
          ms,
          http: 200,
          message: rows.length
            ? krasMsgPrice({
                count: rows.length,
                year: pickLatestKorepsPrice(parsed)?.baseYear,
                price: pickLatestKorepsPrice(parsed)?.pannJiga,
              })
            : '요청된 공시지가 데이터가 없습니다.',
        },
      ]);
      return {
        ok: true,
        kind,
        headers,
        rows,
        message: rows.length ? undefined : '요청된 공시지가 데이터가 없습니다.',
      };
    }

    const url = buildKrasUrl(cfg);
    if (!url || !cfg.krasKey || !cfg.sggCode) {
      if (modalSvcId) {
        scheduleKrasSkipLogs({
          pnu,
          sgg: cfg.sggCode,
          channel: 'parcelModal',
          message: '토지행정망 접속정보가 없습니다.',
          svcIds: [modalSvcId],
        });
      }
      return { ok: true, kind, headers: [], rows: [], message: '토지행정망 접속정보가 없습니다.' };
    }

    const svcId = modalSvcId!;
    const started = Date.now();
    const r = await fetchLinkageXmlResult(url, buildKrasParam(pnu, svcId, cfg), undefined, 'GET');
    const ms = Date.now() - started;
    if (r.error) {
      scheduleAppendQueryLogs([
        {
          groupKey: newLlqGroupKey(),
          channel: 'parcelModal',
          system: llqSystemForSvc(svcId),
          svcId,
          pnu,
          sgg: cfg.sggCode,
          status: statusFromXmlResult(r, false),
          ms,
          message: r.error,
        },
      ]);
      return { ok: false, kind, headers: [], rows: [], error: r.error };
    }
    let maps = parseKrasBodyFieldMaps(r.xml);
    const logModalOk = (rowCount: number, emptyMessage: string, okMessage: string) => {
      scheduleAppendQueryLogs([
        {
          groupKey: newLlqGroupKey(),
          channel: 'parcelModal',
          system: llqSystemForSvc(svcId),
          svcId,
          pnu,
          sgg: cfg.sggCode,
          status: statusFromXmlResult(r, rowCount > 0),
          ms,
          http: 200,
          message: rowCount > 0 ? okMessage : emptyMessage,
        },
      ]);
    };
    // 공유인·변동연혁 소유자명 — 통합제어와 동일 범위·방식 (이동연혁은 소유자명 없음)
    const maskOwnerNm =
      kind === 'share' || kind === 'change' ? await shouldMaskPersonInfoForSession() : false;
    const ownerNm = maskOwnerNm
      ? (item: KrasBodyRecord) => maskPersonFieldByLength(toStr(item.OWNER_NM) || '-')
      : (item: KrasBodyRecord) => toStr(item.OWNER_NM) || '-';

    if (kind === 'share') {
      maps = [...maps].sort((a, b) => Number(a.SHR_SEQNO ?? 0) - Number(b.SHR_SEQNO ?? 0));
      const headers = [
        '등록번호',
        '소유자',
        '소유자주소',
        '구분',
        '지분',
        '변동원인',
        '변동일자',
        '말소일자',
      ];
      const rows = maps.map((item) => [
        toStr(item.OWNER_REGNO) || '-',
        ownerNm(item),
        toStr(item.OWNER_ADDR) || '-',
        toStr(item.OWN_GBN_NM) || '-',
        toStr(item.OWN_RGT_JIBUN) || '-',
        toStr(item.OWN_RGT_CHG_RSN_NM) || '-',
        formatKrasYmd(toStr(item.OWN_RGT_CHG_YMD)) || '-',
        formatKrasYmd(toStr(item.OWN_RGT_CHG_DEL_YMD)) || '-',
      ]);
      const emptyMessage = '요청된 대상지의 공유지연명부 정보가 없습니다.';
      logModalOk(rows.length, emptyMessage, krasMsgShare({ count: rows.length, maskOwnerNm }));
      return {
        ok: true,
        kind,
        headers,
        rows,
        message: rows.length ? undefined : emptyMessage,
      };
    }

    if (kind === 'move') {
      const headers = [
        '이동일자',
        '토지이동사유',
        '지목',
        '면적',
        '공유인수',
        '토지이동말소일자',
        '관련지번',
      ];
      const rows = maps.map((item) => {
        const rel = toStr(item.RELJIBUN) || toStr(item.RELJIBUN_LIST);
        const relJoined = rel
          .split(/\n/)
          .map((s) => s.trim())
          .filter(Boolean)
          .join(', ');
        return [
          toStr(item.DYMD) || formatKrasYmd(toStr(item.LAND_MOV_YMD)) || '-',
          toStr(item.LAND_MOV_RSN_CD_NM) || '-',
          toStr(item.JIMOK_NM) || '-',
          formatAreaCell(item.PAREA),
          toStr(item.SHR_CNT) ? `${toStr(item.SHR_CNT)}명` : '-',
          formatKrasYmd(toStr(item.LAND_MOV_DEL_YMD)) || '-',
          relJoined || '-',
        ];
      });
      const emptyMessage = '요청된 이동연혁 데이터가 없습니다.';
      logModalOk(rows.length, emptyMessage, krasMsgMove(rows.length));
      return {
        ok: true,
        kind,
        headers,
        rows,
        message: rows.length ? undefined : emptyMessage,
      };
    }

    const headers = ['소재지코드', '등록번호', '소유구분', '소유자', '변동원인', '변동일자', '공유인수'];
    const rows = maps.map((item) => [
      toStr(item.LAND_LOC_CD) || '-',
      toStr(item.DREGNO) || '-',
      toStr(item.OWN_GBN_NM) || '-',
      ownerNm(item),
      toStr(item.OWN_RGT_CHG_RSN_CD_NM) || '-',
      formatKrasYmd(toStr(item.DYMD)) || '-',
      toStr(item.SHR_CNT) ? `${toStr(item.SHR_CNT)}명` : '-',
    ]);
    const emptyMessage = '요청된 변동연혁 데이터가 없습니다.';
    logModalOk(rows.length, emptyMessage, krasMsgChange({ count: rows.length, maskOwnerNm }));
    return {
      ok: true,
      kind,
      headers,
      rows,
      message: rows.length ? undefined : emptyMessage,
    };
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    if (modalSvcId) {
      scheduleKrasSkipLogs({
        pnu,
        sgg: cfg.sggCode,
        channel: 'parcelModal',
        message: msg,
        svcIds: [modalSvcId],
      });
    }
    return { ok: false, kind, headers: [], rows: [], error: msg };
  }
}
