import type { SourcePackageProfile } from '@/app/(pages)/dev/_components/sourceUpload/sourceUploadProfiles';
import { includeNodeModulesFromProfile } from '@/app/(pages)/dev/_components/sourceUpload/sourceUploadProfiles';
import { resolveClientMachineIp } from '@/lib/clientMachineIp';
import { resolveGnmsApiUrl } from '@/lib/gnmsSourceUrl';
import { recordVersionHistoryClient } from '@/lib/recordVersionHistoryClient';
import { applyLatestHistoryOptions, type SourceApplyLayout } from '@/lib/versionHistoryMessage';
export type RestartMode = 'none' | 'exit' | 'launcher';

export type VersionRelayPhase =
  | 'latest'
  | 'download'
  | 'relay-init'
  | 'relay-chunk'
  | 'relay-complete'
  | 'type-check'
  | 'merge-apply'
  | 'geoserver'
  | 'geoserver-stop'
  | 'npm-install'
  | 'app-stop'
  | 'build'
  | 'app-start'
  | 'geoserver-start'
  | 'schema-wait'
  | 'restart';

export type VersionRelayProgress = {
  phase: VersionRelayPhase;
  message: string;
  bytesDone?: number;
  totalBytes?: number;
  chunkIndex?: number;
  totalChunks?: number;
  /** 서버 [SourceCodeUpload] 로그 → UI 실시간 로그 */
  logLine?: string;
  appliedFiles?: number;
  skippedFiles?: number;
  totalFiles?: number;
  /** 병합·적용 내부: ZIP 해제·집계·백업·복사·정리 */
  mergeStep?: 'extract' | 'count' | 'backup' | 'copy' | 'cleanup';
};

export type VersionRelayResult = {
  version: string;
  fileName: string;
  downloadedBytes: number;
  appliedFiles: number;
  skippedFiles: number;
  gnmsBaseUrl: string;
  latestUrl: string;
  downloadUrl: string;
  geoserver?: {
    stopped: boolean;
    started: boolean;
    deferredStart?: boolean;
    message: string;
    stopMessage?: string;
    startMessage?: string;
  };
  restart: {
    requested: boolean;
    mode: RestartMode;
    scheduled: boolean;
    message: string;
    signalFile: string;
  };
  skippedSamples?: string[];
  pendingSchemaConfirm?: boolean;
  pendingId?: string;
  applyLayout?: SourceApplyLayout;
  installDir?: string;
};

type GnmsConfigResponse = {
  gnmsBaseUrl: string;
  latestUrl: string;
  listUrl?: string;
  downloadUrlFallback: string;
  /** GNMS 다운로드 취소 통지 (기본 …/cancel) */
  cancelUrl?: string;
  installLatestUrl?: string;
  installDownloadUrl?: string;
  uploadBaseUrl?: string;
  logsUrl?: string;
  bearer: string;
  /** 운영 서버에 구동 프로젝트/타입이 있어 명령 실행 재시작 가능 여부 */
  restartCommandConfigured?: boolean;
  error?: string;
};

type GnmsLatestPayload = {
  jobId?: string;
  version?: string;
  fileName?: string;
  downloadUrl?: string;
  size?: number;
  sizeBytes?: number;
  totalSize?: number;
};

/** GNMS GET /list 항목 */
export type GnmsVersionListEntry = {
  folder: string;
  date: string;
  changeNote: string | null;
  createdAt: string;
  isLatest: boolean;
  hasCachedZip: boolean;
  sizeBytes: number | null;
};

const CHUNK_FETCH_TIMEOUT_MS = 120_000;
const COMPLETE_FETCH_TIMEOUT_MS = 30 * 60 * 1000;
/** prepare(install·ZIP) — GNMS maxDuration 1800초에 맞춤 */
const PREPARE_FETCH_TIMEOUT_MS = 30 * 60 * 1000;

/** fetchWithTimeout 시간 초과 — AbortError(사용자 취소)와 구분 */
export class RelayTimeoutError extends Error {
  override name = 'RelayTimeoutError';
  constructor(timeoutMs: number, label?: string) {
    const sec = Math.round(timeoutMs / 1000);
    super(label ? `${label} 시간 초과 (${sec}초)` : `요청 시간 초과 (${sec}초)`);
  }
}

export function isUserAbortError(e: unknown): boolean {
  return e instanceof Error && e.name === 'AbortError';
}

/** 재시작(process.exit) 직후 브라우저가 받는 연결 끊김 — 실패로 취급하지 않음 */
export function isRestartDisconnectError(e: unknown): boolean {
  const raw = e instanceof Error ? e.message : String(e);
  const lower = raw.toLowerCase();
  return (
    lower.includes('failed to fetch') ||
    lower.includes('networkerror') ||
    lower.includes('network error') ||
    lower.includes('load failed') ||
    lower.includes('cors/네트워크') ||
    lower.includes('connection') ||
    lower.includes('econnreset') ||
    lower.includes('econnrefused') ||
    lower.includes('fetch failed')
  );
}

export function isRelayTimeoutError(e: unknown): boolean {
  return e instanceof RelayTimeoutError || (e instanceof Error && e.name === 'RelayTimeoutError');
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) throw new DOMException('The operation was aborted', 'AbortError');
}

function gnmsHeaders(bearer: string): Record<string, string> {
  return bearer ? { Authorization: `Bearer ${bearer}` } : {};
}

function urlLabel(input: RequestInfo | URL): string {
  if (typeof input === 'string') return input;
  if (input instanceof URL) return input.href;
  try {
    return String((input as Request).url ?? input);
  } catch {
    return String(input);
  }
}

/** 네트워크/CORS(응답 없음) vs 그 외 — 화면·로그용 한국어 메시지 */
function classifyNetworkFetchError(err: unknown, context: string, input: RequestInfo | URL): Error {
  if (isUserAbortError(err) || isRelayTimeoutError(err)) {
    return err instanceof Error ? err : new Error(String(err));
  }
  const raw = err instanceof Error ? err.message : String(err);
  const lower = raw.toLowerCase();
  const looksCorsOrNetwork =
    err instanceof TypeError ||
    lower.includes('failed to fetch') ||
    lower.includes('networkerror') ||
    lower.includes('network error') ||
    lower.includes('load failed') ||
    lower.includes('cors') ||
    lower.includes('access-control');

  if (looksCorsOrNetwork) {
    return new Error(
      `[CORS/네트워크] ${context} 실패 — HTTP 응답 없이 브라우저가 연결을 거부했습니다 (${urlLabel(input)}). CORS·주소·방화벽을 확인하세요. 원본: ${raw}`
    );
  }
  return err instanceof Error ? err : new Error(raw);
}

async function fetchWithTimeout(
  input: RequestInfo | URL,
  init: RequestInit,
  timeoutMs: number,
  externalSignal?: AbortSignal,
  options?: { label?: string; classifyNetwork?: boolean }
): Promise<Response> {
  throwIfAborted(externalSignal);
  const label = options?.label;
  const classifyNetwork = options?.classifyNetwork === true;

  const runFetch = async (signal: AbortSignal | undefined): Promise<Response> => {
    try {
      return await fetch(input, { ...init, signal });
    } catch (err: unknown) {
      throwIfAborted(externalSignal);
      if (classifyNetwork) throw classifyNetworkFetchError(err, label ?? '요청', input);
      throw err;
    }
  };

  if (timeoutMs <= 0) {
    if (!externalSignal && !init.signal) {
      try {
        return await fetch(input, init);
      } catch (err: unknown) {
        if (classifyNetwork) throw classifyNetworkFetchError(err, label ?? '요청', input);
        throw err;
      }
    }
    const signals: AbortSignal[] = [];
    if (init.signal) signals.push(init.signal);
    if (externalSignal) signals.push(externalSignal);
    const mergedSignal =
      signals.length > 1 && typeof AbortSignal !== 'undefined' && 'any' in AbortSignal
        ? AbortSignal.any(signals)
        : (externalSignal ?? init.signal ?? undefined);
    return runFetch(mergedSignal);
  }

  const timeoutController = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    timeoutController.abort();
  }, timeoutMs);
  const onExternalAbort = () => timeoutController.abort();
  externalSignal?.addEventListener('abort', onExternalAbort);

  const signals: AbortSignal[] = [timeoutController.signal];
  if (init.signal) signals.push(init.signal);
  const mergedSignal =
    typeof AbortSignal !== 'undefined' && 'any' in AbortSignal
      ? AbortSignal.any(signals)
      : timeoutController.signal;

  try {
    return await runFetch(mergedSignal);
  } catch (err: unknown) {
    throwIfAborted(externalSignal);
    if (timedOut) throw new RelayTimeoutError(timeoutMs, label);
    throw err;
  } finally {
    externalSignal?.removeEventListener('abort', onExternalAbort);
    clearTimeout(timer);
  }
}

function appendUint8Arrays(a: Uint8Array, b: Uint8Array): Uint8Array {
  if (a.length === 0) return new Uint8Array(b);
  if (b.length === 0) return new Uint8Array(a);
  const out = new Uint8Array(a.length + b.length);
  out.set(a);
  out.set(b, a.length);
  return out;
}

/** complete API NDJSON: progress 줄 여러 개 + result/error 한 줄 */
async function readRelayCompleteNdjson(
  res: Response,
  onProgressLine: (event: {
    phase: VersionRelayPhase;
    message: string;
    logLine?: string;
    appliedFiles?: number;
    skippedFiles?: number;
    totalFiles?: number;
    bytesDone?: number;
    totalBytes?: number;
    mergeStep?: VersionRelayProgress['mergeStep'];
  }) => void
): Promise<VersionRelayResult & { error?: string; ok?: boolean }> {
  const contentType = res.headers.get('content-type') ?? '';

  /** 구 단일 JSON 응답 호환 */
  if (contentType.includes('application/json') && !contentType.includes('ndjson')) {
    return (await res.json().catch(() => ({}))) as VersionRelayResult & {
      error?: string;
      ok?: boolean;
    };
  }

  if (!res.body) {
    return (await res.json().catch(() => ({}))) as VersionRelayResult & {
      error?: string;
      ok?: boolean;
    };
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let result: (VersionRelayResult & { error?: string; ok?: boolean }) | null = null;

  const handleLine = (line: string) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(trimmed) as Record<string, unknown>;
    } catch {
      return;
    }
    const type = String(parsed.type ?? '');
    if (type === 'progress') {
      const phase = String(parsed.phase ?? '') as VersionRelayPhase;
      const message = String(parsed.message ?? '');
      const logLine =
        typeof parsed.logLine === 'string' && parsed.logLine.trim()
          ? parsed.logLine.trim()
          : undefined;
      const appliedFiles =
        typeof parsed.appliedFiles === 'number' ? parsed.appliedFiles : undefined;
      const skippedFiles =
        typeof parsed.skippedFiles === 'number' ? parsed.skippedFiles : undefined;
      const totalFiles = typeof parsed.totalFiles === 'number' ? parsed.totalFiles : undefined;
      const bytesDone = typeof parsed.bytesDone === 'number' ? parsed.bytesDone : undefined;
      const totalBytes = typeof parsed.totalBytes === 'number' ? parsed.totalBytes : undefined;
      const mergeStepRaw = String(parsed.mergeStep ?? '');
      const mergeStep =
        mergeStepRaw === 'extract' ||
        mergeStepRaw === 'count' ||
        mergeStepRaw === 'backup' ||
        mergeStepRaw === 'copy' ||
        mergeStepRaw === 'cleanup'
          ? (mergeStepRaw as VersionRelayProgress['mergeStep'])
          : undefined;
      if (phase && message) {
        onProgressLine({
          phase,
          message,
          logLine,
          appliedFiles,
          skippedFiles,
          totalFiles,
          bytesDone,
          totalBytes,
          mergeStep,
        });
      }
      return;
    }
    if (type === 'error') {
      result = {
        ok: false,
        error: String(parsed.error ?? 'relay complete 실패'),
        historyRecorded: parsed.historyRecorded === true,
      } as VersionRelayResult & { error?: string; ok?: boolean; historyRecorded?: boolean };
      return;
    }
    if (type === 'result') {
      const { type: _t, ...rest } = parsed;
      result = rest as VersionRelayResult & { error?: string; ok?: boolean };
    }
  };

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop() ?? '';
    for (const raw of lines) handleLine(raw);
  }
  if (buffer.trim()) handleLine(buffer);

  if (!result) {
    throw new Error('relay complete 결과(result) 행이 없습니다');
  }
  return result;
}

function parseTotalSize(latest: GnmsLatestPayload, contentLength: string | null): number {
  const fromHeader = contentLength ? Number(contentLength) : NaN;
  if (Number.isFinite(fromHeader) && fromHeader > 0) return fromHeader;
  for (const key of ['sizeBytes', 'totalSize', 'size'] as const) {
    const n = Number(latest[key]);
    if (Number.isFinite(n) && n > 0) return n;
  }
  return 0;
}

async function readJsonError(res: Response, fallback: string): Promise<string> {
  const json = (await res.json().catch(() => ({}))) as { error?: string; message?: string };
  return String(json.error ?? json.message ?? fallback);
}

/** 취소·실패 시 운영 서버 relay tmp 정리 (AbortSignal 없이 keepalive) */
async function cleanupRelaySession(uploadId: string, log: (line: string) => void): Promise<void> {
  try {
    const res = await fetch('/api/source/version/relay/abort', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ uploadId }),
      keepalive: true,
    });
    const json = (await res.json().catch(() => ({}))) as { ok?: boolean; removed?: boolean; error?: string };
    if (!res.ok) {
      log(`WARNING: relay tmp 정리 실패 — ${json.error ?? `HTTP ${res.status}`}`);
      return;
    }
    log(json.removed ? `relay tmp 정리 완료: ${uploadId}` : `relay tmp 없음(이미 정리됨): ${uploadId}`);
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    log(`WARNING: relay tmp 정리 요청 실패 — ${msg}`);
  }
}

/** download URL에 jobId 쿼리 부착 (이미 있으면 덮어씀) */
function withJobIdQuery(downloadUrl: string, jobId: string): string {
  const u = new URL(downloadUrl);
  u.searchParams.set('jobId', jobId);
  return u.toString();
}

function isDownloadJobEndedError(status: number, apiMsg: string): boolean {
  if (status !== 404) return false;
  const lower = apiMsg.toLowerCase();
  return (
    lower.includes('not found') ||
    lower.includes('already ended') ||
    lower.includes('job not found')
  );
}

function formatDownloadApiError(status: number, apiMsg: string): string {
  if (isDownloadJobEndedError(status, apiMsg)) {
    return '다운로드 job이 만료되었습니다. 다시 적용해 주세요.';
  }
  return `GNMS download API 오류 (${status})${apiMsg ? `: ${apiMsg}` : ''}`;
}

export type LatestDownloadOk = {
  version: string;
  fileName: string;
  jobId: string;
  latestJson: GnmsLatestPayload;
  downloadUrl: string;
  downloadRes: Response;
};

export type GnmsClientConfigForDownload = GnmsConfigResponse;

function preparePhaseMessage(phase: string, message: string): string {
  const fallback = message.trim() || phase;
  switch (phase) {
    case 'check-zip':
      return message.trim() || 'ZIP 확인 중...';
    case 'check-modules':
      return message.trim() || 'node_modules 확인 중...';
    case 'npm-install':
      return message.trim() || 'npm install 중...';
    case 'zip':
      return message.trim() || 'ZIP 생성 중...';
    case 'ready':
      return message.trim() || '다운로드 준비 완료';
    default:
      return fallback;
  }
}

type GnmsReadyNdjson = {
  phase: string;
  message?: string;
  jobId?: string;
  downloadUrl?: string;
  sizeBytes?: number;
  fileName?: string;
  version?: string;
  error?: string;
};

/**
 * GNMS /latest · /{folder}/prepare 공통 — NDJSON(줄 단위 JSON)에서 ready 행을 고른다.
 * 단일 JSON도 한 줄로 처리 가능. response.json() 은 NDJSON에서 실패하므로 쓰지 않는다.
 */
async function consumeGnmsReadyNdjson(options: {
  res: Response;
  signal?: AbortSignal;
  log: (line: string) => void;
  onProgress?: (p: VersionRelayProgress) => void;
  logPrefix: string;
  emptyError: string;
}): Promise<GnmsReadyNdjson> {
  const { res, signal, log, onProgress, logPrefix, emptyError } = options;
  let ready: GnmsReadyNdjson | null = null;

  const handleLine = (line: string) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    let parsed: GnmsReadyNdjson;
    try {
      parsed = JSON.parse(trimmed) as GnmsReadyNdjson;
    } catch {
      return;
    }
    const phase = String(parsed.phase ?? '');
    // 구형 /latest 단일 JSON — phase 없이 version·downloadUrl 만 올 수 있음
    if (!phase) {
      if (parsed.jobId || parsed.downloadUrl || parsed.fileName || parsed.version) {
        ready = { ...parsed, phase: 'ready' };
      }
      return;
    }
    if (phase === 'error') {
      throw new Error(String(parsed.message ?? parsed.error ?? `${logPrefix} 실패`));
    }
    const msg = preparePhaseMessage(phase, String(parsed.message ?? ''));
    onProgress?.({ phase: 'latest', message: msg });
    log(`${logPrefix} ${phase}: ${msg}`);
    if (phase === 'ready') ready = parsed;
  };

  if (!res.body) {
    const text = await res.text();
    for (const line of text.split('\n')) handleLine(line);
  } else {
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    while (true) {
      throwIfAborted(signal);
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() ?? '';
      for (const raw of lines) handleLine(raw);
    }
    if (buffer.trim()) handleLine(buffer);
  }

  if (!ready) throw new Error(emptyError);
  return ready;
}

/** GNMS GET /list — 버전 select용 (동시 호출 시 진행 중 Promise 공유) */
let versionListInflight: Promise<{ listUrl: string; entries: GnmsVersionListEntry[] }> | null =
  null;

async function fetchGnmsVersionListOnce(): Promise<{
  listUrl: string;
  entries: GnmsVersionListEntry[];
}> {
  const cfgRes = await fetch('/api/source/version/gnms-config', { cache: 'no-store' });
  const cfg = (await cfgRes.json().catch(() => ({}))) as GnmsConfigResponse;
  if (!cfgRes.ok) throw new Error(cfg.error ?? 'GNMS 설정 조회 실패');

  const listUrl =
    String(cfg.listUrl ?? '').trim() || resolveGnmsApiUrl(cfg.gnmsBaseUrl, '/list');

  const listRes = await fetchWithTimeout(
    listUrl,
    { method: 'GET', headers: gnmsHeaders(cfg.bearer), cache: 'no-store' },
    60_000,
    undefined,
    { label: 'GNMS 버전 목록', classifyNetwork: true }
  );

  const listJson = (await listRes.json().catch(() => ({}))) as {
    ok?: boolean;
    entries?: GnmsVersionListEntry[];
    error?: string;
  };
  if (!listRes.ok) {
    throw new Error(
      `GNMS 버전 목록 오류 (${listRes.status})${listJson.error ? `: ${listJson.error}` : ''}`
    );
  }
  const entries = Array.isArray(listJson.entries) ? listJson.entries : [];
  return { listUrl, entries };
}

export async function fetchGnmsVersionList(options?: {
  signal?: AbortSignal;
}): Promise<{ listUrl: string; entries: GnmsVersionListEntry[] }> {
  const { signal } = options ?? {};
  throwIfAborted(signal);

  if (!versionListInflight) {
    versionListInflight = fetchGnmsVersionListOnce().finally(() => {
      versionListInflight = null;
    });
  }

  const inflight = versionListInflight;
  if (!signal) return inflight;

  return new Promise((resolve, reject) => {
    const onAbort = () => {
      reject(new DOMException('The operation was aborted', 'AbortError'));
    };
    signal.addEventListener('abort', onAbort, { once: true });
    inflight.then(
      (v) => {
        signal.removeEventListener('abort', onAbort);
        if (signal.aborted) {
          reject(new DOMException('The operation was aborted', 'AbortError'));
          return;
        }
        resolve(v);
      },
      (e) => {
        signal.removeEventListener('abort', onAbort);
        reject(e);
      }
    );
  });
}

/** 비-latest: GET /{folder}/prepare NDJSON → ready → ZIP download */
async function fetchGnmsFolderPrepareAndDownload(options: {
  cfg: GnmsConfigResponse;
  folder: string;
  includeNodeModules: boolean;
  signal?: AbortSignal;
  log: (line: string) => void;
  onProgress?: (p: VersionRelayProgress) => void;
}): Promise<LatestDownloadOk> {
  const { cfg, folder, includeNodeModules, signal, log, onProgress } = options;
  const folderId = folder.trim();
  if (!folderId) throw new Error('버전 폴더가 없습니다');

  throwIfAborted(signal);
  const preparePath = `/${encodeURIComponent(folderId)}/prepare`;
  const prepareUrl = new URL(resolveGnmsApiUrl(cfg.gnmsBaseUrl, preparePath));
  prepareUrl.searchParams.set('includeNodeModules', includeNodeModules ? '1' : '0');

  onProgress?.({ phase: 'latest', message: 'GNMS 버전 준비 중...' });
  log(`prepare: folder=${folderId}, includeNodeModules=${includeNodeModules ? 1 : 0}`);

  let prepareRes: Response;
  try {
    prepareRes = await fetchWithTimeout(
      prepareUrl.toString(),
      { method: 'GET', headers: gnmsHeaders(cfg.bearer), cache: 'no-store' },
      PREPARE_FETCH_TIMEOUT_MS,
      signal,
      { label: 'GNMS 버전 prepare', classifyNetwork: true }
    );
  } catch (err: unknown) {
    if (err instanceof Error && err.message.startsWith('[CORS/네트워크]')) {
      log(`ERROR: ${err.message}`);
    }
    throw err;
  }

  if (!prepareRes.ok) {
    const apiMsg = await readJsonError(prepareRes, '');
    const msg = `GNMS prepare API 오류 (${prepareRes.status})${apiMsg ? `: ${apiMsg}` : ''}`;
    log(`ERROR: ${msg}`);
    throw new Error(msg);
  }

  const readyPayload = await consumeGnmsReadyNdjson({
    res: prepareRes,
    signal,
    log,
    onProgress,
    logPrefix: 'prepare',
    emptyError: 'prepare 결과(ready)가 없습니다',
  });
  const jobId = String(readyPayload.jobId ?? '').trim();
  if (!jobId) throw new Error('prepare ready에 jobId 없음');

  const version = String(readyPayload.version ?? '').trim() || folderId;
  const fileName =
    String(readyPayload.fileName ?? '').trim() || `source_${folderId}.zip`;
  const downloadUrlRaw =
    String(readyPayload.downloadUrl ?? '').trim() ||
    `/download/${encodeURIComponent(folderId)}`;
  let downloadUrl = resolveGnmsApiUrl(cfg.gnmsBaseUrl, downloadUrlRaw);
  downloadUrl = withJobIdQuery(downloadUrl, jobId);

  const latestJson: GnmsLatestPayload = {
    jobId,
    version,
    fileName,
    downloadUrl,
    sizeBytes:
      typeof readyPayload.sizeBytes === 'number'
        ? readyPayload.sizeBytes
        : undefined,
  };

  log(`ready: version=${version}, file=${fileName}, jobId=${jobId}`);

  throwIfAborted(signal);
  let downloadRes: Response;
  try {
    downloadRes = await fetchWithTimeout(
      downloadUrl,
      { method: 'GET', headers: gnmsHeaders(cfg.bearer), cache: 'no-store' },
      0,
      signal,
      { label: 'GNMS ZIP 다운로드', classifyNetwork: true }
    );
  } catch (err: unknown) {
    if (err instanceof Error && err.message.startsWith('[CORS/네트워크]')) {
      log(`ERROR: ${err.message}`);
    }
    throw err;
  }

  return { version, fileName, jobId, latestJson, downloadUrl, downloadRes };
}

/** GET /latest(NDJSON ready) → GET download(?jobId=). 호출부에서 job ended 404 시 재시도 */
export async function fetchGnmsLatestAndDownload(options: {
  cfg: GnmsConfigResponse;
  signal?: AbortSignal;
  log: (line: string) => void;
  onProgress?: (p: VersionRelayProgress) => void;
}): Promise<LatestDownloadOk> {
  const { cfg, signal, log, onProgress } = options;
  throwIfAborted(signal);
  let latestRes: Response;
  try {
    /** /latest 가 ZIP 준비 스트림을 내보내므로 prepare 와 동일 한도 */
    latestRes = await fetchWithTimeout(
      cfg.latestUrl,
      { method: 'GET', headers: gnmsHeaders(cfg.bearer), cache: 'no-store' },
      PREPARE_FETCH_TIMEOUT_MS,
      signal,
      { label: 'GNMS latest 준비', classifyNetwork: true }
    );
  } catch (err: unknown) {
    if (err instanceof Error && err.message.startsWith('[CORS/네트워크]')) {
      log(`ERROR: ${err.message}`);
    }
    throw err;
  }
  if (!latestRes.ok) {
    const apiMsg = await readJsonError(latestRes, '');
    const msg = `GNMS latest API 오류 (${latestRes.status})${apiMsg ? `: ${apiMsg}` : ''}`;
    log(`ERROR: ${msg}`);
    throw new Error(msg);
  }

  const readyPayload = await consumeGnmsReadyNdjson({
    res: latestRes,
    signal,
    log,
    onProgress,
    logPrefix: 'latest',
    emptyError: 'latest 결과(ready)가 없습니다',
  });
  const jobId = String(readyPayload.jobId ?? '').trim();
  if (!jobId) {
    const msg = 'GNMS latest ready에 jobId가 없습니다';
    log(`ERROR: ${msg}`);
    throw new Error(msg);
  }

  const version = String(readyPayload.version ?? '').trim() || new Date().toISOString();
  const fileName =
    String(readyPayload.fileName ?? '').trim() || `source_latest_${Date.now()}.zip`;
  const downloadUrlRaw =
    String(readyPayload.downloadUrl ?? '').trim() || cfg.downloadUrlFallback;
  const downloadUrl = withJobIdQuery(
    resolveGnmsApiUrl(cfg.gnmsBaseUrl, downloadUrlRaw),
    jobId
  );
  const latestJson: GnmsLatestPayload = {
    jobId,
    version,
    fileName,
    downloadUrl,
    sizeBytes:
      typeof readyPayload.sizeBytes === 'number' ? readyPayload.sizeBytes : undefined,
  };
  log(`latest: version=${version}, file=${fileName}, jobId=${jobId}`);

  throwIfAborted(signal);
  let downloadRes: Response;
  try {
    downloadRes = await fetchWithTimeout(
      downloadUrl,
      { method: 'GET', headers: gnmsHeaders(cfg.bearer), cache: 'no-store' },
      0,
      signal,
      { label: 'GNMS ZIP 다운로드', classifyNetwork: true }
    );
  } catch (err: unknown) {
    if (err instanceof Error && err.message.startsWith('[CORS/네트워크]')) {
      log(`ERROR: ${err.message}`);
    }
    throw err;
  }

  return { version, fileName, jobId, latestJson, downloadUrl, downloadRes };
}

/**
 * 설치파일 다운로드용 — GNMS 설정 + latest ZIP Response (job 만료 시 1회 재시도).
 * relay/적용 없이 브라우저 저장만 할 때 사용.
 */
export async function fetchGnmsLatestZipForBrowserSave(options: {
  signal?: AbortSignal;
  log: (line: string) => void;
}): Promise<{ cfg: GnmsConfigResponse; bundle: LatestDownloadOk }> {
  const { signal, log } = options;
  throwIfAborted(signal);
  const cfgRes = await fetch('/api/source/version/gnms-config', { cache: 'no-store', signal });
  const cfg = (await cfgRes.json().catch(() => ({}))) as GnmsConfigResponse;
  if (!cfgRes.ok) throw new Error(cfg.error ?? 'GNMS 설정 조회 실패');
  log(`GNMS: ${cfg.gnmsBaseUrl}`);

  let bundle = await fetchGnmsLatestAndDownload({ cfg, signal, log });
  if (!bundle.downloadRes.ok) {
    const firstApiMsg = await readJsonError(bundle.downloadRes, '');
    if (isDownloadJobEndedError(bundle.downloadRes.status, firstApiMsg)) {
      log('WARNING: download job 만료 — latest 재조회 후 재시도');
      bundle = await fetchGnmsLatestAndDownload({ cfg, signal, log });
      if (!bundle.downloadRes.ok) {
        const apiMsg = await readJsonError(bundle.downloadRes, '');
        throw new Error(formatDownloadApiError(bundle.downloadRes.status, apiMsg));
      }
    } else {
      throw new Error(formatDownloadApiError(bundle.downloadRes.status, firstApiMsg));
    }
  }
  return { cfg, bundle };
}

/** 사용자 취소 시 GNMS 다운로드 job 통지 (cfg 없으면 gnms-config 재조회) */
export async function notifyGnmsLatestDownloadCancel(options: {
  cfg?: GnmsConfigResponse;
  jobId: string;
  version?: string;
  fileName?: string;
  log: (line: string) => void;
}): Promise<void> {
  let cfg = options.cfg;
  if (!cfg) {
    try {
      const cfgRes = await fetch('/api/source/version/gnms-config', { cache: 'no-store' });
      cfg = (await cfgRes.json().catch(() => ({}))) as GnmsConfigResponse;
      if (!cfgRes.ok) {
        options.log(`WARNING: GNMS 취소용 설정 조회 실패`);
        return;
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      options.log(`WARNING: GNMS 취소용 설정 조회 실패 — ${msg}`);
      return;
    }
  }
  const cancelUrl =
    (cfg.cancelUrl && cfg.cancelUrl.trim()) || resolveGnmsApiUrl(cfg.gnmsBaseUrl, '/cancel');
  await notifyGnmsDownloadCancel({
    cancelUrl,
    bearer: cfg.bearer,
    jobId: options.jobId,
    version: options.version,
    fileName: options.fileName,
    log: options.log,
  });
}

/** 설치파일(GNMS) — 브라우저가 install latest/download 직호출 */
export async function fetchGnmsInstallZipForBrowserSave(options: {
  signal?: AbortSignal;
  log: (line: string) => void;
}): Promise<{
  cfg: GnmsConfigResponse;
  downloadRes: Response;
  fileName: string;
  version: string;
  jobId: string;
}> {
  const { signal, log } = options;
  throwIfAborted(signal);
  const cfgRes = await fetch('/api/source/version/gnms-config', { cache: 'no-store', signal });
  const cfg = (await cfgRes.json().catch(() => ({}))) as GnmsConfigResponse;
  if (!cfgRes.ok) throw new Error(cfg.error ?? 'GNMS 설정 조회 실패');
  log(`GNMS: ${cfg.gnmsBaseUrl}`);

  const fetchInstallOnce = async (): Promise<{
    downloadRes: Response;
    fileName: string;
    version: string;
    jobId: string;
  }> => {
    const latestUrl =
      String(cfg.installLatestUrl ?? '').trim() ||
      resolveGnmsApiUrl(cfg.gnmsBaseUrl, '/install/latest');
    const latestRes = await fetchWithTimeout(
      latestUrl,
      { method: 'GET', headers: gnmsHeaders(cfg.bearer), cache: 'no-store' },
      60_000,
      signal,
      { label: 'GNMS 설치 latest', classifyNetwork: true }
    );
    const latestJson = (await latestRes.json().catch(() => ({}))) as GnmsLatestPayload;
    if (!latestRes.ok) {
      const apiMsg = await readJsonError(latestRes, '');
      throw new Error(
        `GNMS 설치 latest API 오류 (${latestRes.status})${apiMsg ? `: ${apiMsg}` : ''}`
      );
    }
    const version = String(latestJson.version ?? '').trim() || new Date().toISOString();
    const fileName =
      String(latestJson.fileName ?? '').trim() || `source_install_${Date.now()}.zip`;
    const jobId = String(latestJson.jobId ?? '').trim();
    const downloadUrlRaw =
      String(latestJson.downloadUrl ?? '').trim() ||
      String(cfg.installDownloadUrl ?? '').trim() ||
      resolveGnmsApiUrl(cfg.gnmsBaseUrl, '/install/download/latest');
    let downloadUrl = resolveGnmsApiUrl(cfg.gnmsBaseUrl, downloadUrlRaw);
    if (jobId) downloadUrl = withJobIdQuery(downloadUrl, jobId);
    log(`install latest: version=${version}, file=${fileName}${jobId ? `, jobId=${jobId}` : ''}`);
    const downloadRes = await fetchWithTimeout(
      downloadUrl,
      { method: 'GET', headers: gnmsHeaders(cfg.bearer), cache: 'no-store' },
      0,
      signal,
      { label: 'GNMS 설치 ZIP 다운로드', classifyNetwork: true }
    );
    return { downloadRes, fileName, version, jobId };
  };

  let bundle = await fetchInstallOnce();
  if (!bundle.downloadRes.ok) {
    const firstApiMsg = await readJsonError(bundle.downloadRes, '');
    if (isDownloadJobEndedError(bundle.downloadRes.status, firstApiMsg)) {
      log('WARNING: install download job 만료 → latest 재조회 후 재시도');
      bundle = await fetchInstallOnce();
      if (!bundle.downloadRes.ok) {
        const apiMsg = await readJsonError(bundle.downloadRes, '');
        throw new Error(formatDownloadApiError(bundle.downloadRes.status, apiMsg));
      }
    } else {
      throw new Error(formatDownloadApiError(bundle.downloadRes.status, firstApiMsg));
    }
  }
  return { cfg, ...bundle };
}

async function fetchGnmsSourceBundle(options: {
  cfg: GnmsConfigResponse;
  isLatest: boolean;
  folder: string;
  includeNodeModules: boolean;
  signal?: AbortSignal;
  log: (line: string) => void;
  onProgress?: (p: VersionRelayProgress) => void;
}): Promise<LatestDownloadOk> {
  /**
   * 최신 번들은 GNMS가 /{folder}/prepare 를 막고 /latest(NDJSON ready+jobId)만 허용한다.
   * 과거 버전만 prepare 경로.
   */
  if (options.isLatest) {
    return fetchGnmsLatestAndDownload({
      cfg: options.cfg,
      signal: options.signal,
      log: options.log,
      onProgress: options.onProgress,
    });
  }
  return fetchGnmsFolderPrepareAndDownload(options);
}

/** 사용자 취소 시 GNMS에 통지 (AbortSignal 없이 keepalive) */
async function notifyGnmsDownloadCancel(options: {
  cancelUrl: string;
  bearer: string;
  jobId: string;
  version?: string;
  fileName?: string;
  log: (line: string) => void;
}): Promise<void> {
  const { cancelUrl, bearer, jobId, version, fileName, log } = options;
  try {
    const body: Record<string, string> = {
      jobId,
      reason: 'user_abort',
    };
    if (version) body.version = version;
    if (fileName) body.fileName = fileName;

    const res = await fetch(cancelUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...gnmsHeaders(bearer),
      },
      body: JSON.stringify(body),
      keepalive: true,
    });
    const json = (await res.json().catch(() => ({}))) as { status?: string; error?: string };
    if (res.ok) {
      log(`GNMS 취소 통지: ${json.status ?? 'ok'} (jobId=${jobId})`);
      return;
    }
    log(
      `WARNING: GNMS 취소 통지 실패 — HTTP ${res.status}${json.error ? `: ${json.error}` : json.status ? `: ${json.status}` : ''}`
    );
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    log(`WARNING: GNMS 취소 통지 요청 실패 — ${msg}`);
  }
}

export async function relayLatestSourceFromGnms(options: {
  restart: boolean;
  restartMode: RestartMode;
  packageProfile?: SourcePackageProfile;
  /** overwrite=현재 폴더, sibling=상위 폴더에 새 설치 */
  applyLayout?: SourceApplyLayout;
  /** 새 폴더 생성 폴더 접미사. 화면에서 고른 버전 폴더 이름 */
  installFolderKey?: string;
  /** 선택 버전 폴더 ID (목록 folder) */
  folder: string;
  /** 이력·UI용 — select option 본문 (`날짜 | 변경메모`) */
  versionLabel?: string;
  /** true면 /latest 경로, false면 prepare + /download/{folder} */
  isLatest: boolean;
  signal?: AbortSignal;
  onProgress?: (p: VersionRelayProgress) => void;
  onLog?: (line: string) => void;
}): Promise<VersionRelayResult> {
  const {
    restart,
    restartMode,
    packageProfile = 'closed',
    applyLayout = 'overwrite',
    installFolderKey,
    folder,
    versionLabel,
    isLatest,
    signal,
    onProgress,
    onLog,
  } = options;
  const includeNodeModules = includeNodeModulesFromProfile(packageProfile);
  let siblingHandoff = false;
  const log = (line: string) => onLog?.(line);
  let cfg: GnmsConfigResponse | undefined;
  /** init 이후 세션 — 성공 complete(서버가 삭제) 제외하고 취소·실패 시 정리 */
  let activeUploadId: string | null = null;
  let relayCompleted = false;
  /** GNMS latest jobId — 사용자 취소 시 POST /cancel */
  let gnmsJobId: string | null = null;
  let gnmsVersion: string | undefined;
  let gnmsFileName: string | undefined;
  /** 이력 mvh_ver — option 본문 우선 */
  const historyVersionLabel = versionLabel?.trim() || '';

  try {
    throwIfAborted(signal);
    onProgress?.({ phase: 'latest', message: 'GNMS 설정 조회 중...' });
    const cfgRes = await fetch('/api/source/version/gnms-config', { cache: 'no-store', signal });
    cfg = (await cfgRes.json().catch(() => ({}))) as GnmsConfigResponse;
    if (!cfgRes.ok) throw new Error(cfg?.error ?? 'GNMS 설정 조회 실패');

    if (restart && restartMode === 'launcher' && cfg.restartCommandConfigured !== true) {
      const msg =
        '구동 프로젝트/타입이 없어 Node 런처 재시작을 쓸 수 없습니다. 운영 서버를 npm run dev|start -- <project> <type> 으로 기동하세요.';
      log(`ERROR: ${msg}`);
      throw new Error(msg);
    }

    log(`GNMS: ${cfg.gnmsBaseUrl}`);
    log(`선택 버전: ${folder}${isLatest ? ' (latest)' : ''}`);

    throwIfAborted(signal);
    onProgress?.({
      phase: 'latest',
      message: isLatest ? 'GNMS 최신 버전 준비 중...' : 'GNMS 선택 버전 준비 중...',
    });

    const fetchBundle = () =>
      fetchGnmsSourceBundle({
        cfg: cfg!,
        isLatest,
        folder,
        includeNodeModules,
        signal,
        log,
        onProgress,
      });

    let bundle = await fetchBundle();
    if (!bundle.downloadRes.ok) {
      const firstApiMsg = await readJsonError(bundle.downloadRes, '');
      if (isDownloadJobEndedError(bundle.downloadRes.status, firstApiMsg)) {
        log(
          isLatest
            ? 'WARNING: download job 만료 — latest 재준비 후 재시도'
            : 'WARNING: download job 만료 — prepare 재실행 후 재시도'
        );
        onProgress?.({
          phase: 'latest',
          message: isLatest ? 'GNMS 최신 버전 재준비 중...' : 'GNMS 선택 버전 재준비 중...',
        });
        bundle = await fetchBundle();
        if (!bundle.downloadRes.ok) {
          const apiMsg = await readJsonError(bundle.downloadRes, '');
          const msg = formatDownloadApiError(bundle.downloadRes.status, apiMsg);
          log(`ERROR: ${msg}`);
          throw new Error(msg);
        }
      } else {
        const msg = formatDownloadApiError(bundle.downloadRes.status, firstApiMsg);
        log(`ERROR: ${msg}`);
        throw new Error(msg);
      }
    }
    const { version, fileName, jobId, latestJson, downloadUrl, downloadRes } = bundle;
    const downloadBody = downloadRes.body;
    if (!downloadBody) {
      throw new Error('GNMS 다운로드 body 없음');
    }
    gnmsVersion = version;
    gnmsFileName = fileName;
    gnmsJobId = jobId || null;

    onProgress?.({ phase: 'download', message: 'GNMS ZIP 다운로드 시작...' });

    const totalSize = parseTotalSize(latestJson, downloadRes.headers.get('content-length'));
    if (totalSize <= 0) {
      throw new Error('ZIP 크기를 알 수 없습니다 (Content-Length 또는 sizeBytes 필요)');
    }

    throwIfAborted(signal);
    onProgress?.({
      phase: 'relay-init',
      message: '운영 서버 relay 세션 시작...',
      totalBytes: totalSize,
    });
    const initRes = await fetch('/api/source/version/relay/init', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        fileName,
        totalSize,
        /** 이력·UI — select option 본문 우선 */
        version: historyVersionLabel || folder.trim() || version,
        restart,
        restartMode,
        includeNodeModules,
        applyLayout,
        installFolderKey: (installFolderKey ?? folder).trim(),
        clientIp: await resolveClientMachineIp(),
      }),
      signal,
    });
    const initJson = (await initRes.json().catch(() => ({}))) as {
      uploadId?: string;
      chunkSize?: number;
      expectedChunks?: number;
      error?: string;
    };
    if (!initRes.ok || !initJson.uploadId || !initJson.chunkSize || !initJson.expectedChunks) {
      throw new Error(initJson.error ?? 'relay init 실패');
    }

    const { uploadId, chunkSize, expectedChunks } = initJson;
    activeUploadId = uploadId;
    log(`relay init: uploadId=${uploadId}, chunks=${expectedChunks}, chunkSize=${chunkSize}`);

    const reader = downloadBody.getReader();
    let pending: Uint8Array<ArrayBufferLike> = new Uint8Array(0);
    let chunkIndex = 0;
    let bytesDone = 0;

    while (true) {
      throwIfAborted(signal);
      const { done, value } = await reader.read();
      if (signal?.aborted) {
        await reader.cancel().catch(() => {});
        throw new DOMException('The operation was aborted', 'AbortError');
      }
      if (value?.length) {
        pending = appendUint8Arrays(pending, value);
      }

      while (pending.length >= chunkSize || (done && pending.length > 0)) {
        throwIfAborted(signal);
        const isLast = done && pending.length <= chunkSize;
        const take = isLast ? pending.length : Math.min(chunkSize, pending.length);
        if (take <= 0) break;

        const slice = pending.subarray(0, take);
        pending = pending.subarray(take);
        const chunkBody = new Uint8Array(take);
        chunkBody.set(slice);

        const url =
          `/api/source/version/relay/chunk?uploadId=${encodeURIComponent(uploadId)}` +
          `&chunkIndex=${chunkIndex}&totalChunks=${expectedChunks}`;

        const chunkRes = await fetchWithTimeout(
          url,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/octet-stream' },
            body: chunkBody,
          },
          CHUNK_FETCH_TIMEOUT_MS,
          signal,
          { label: `relay 청크 ${chunkIndex + 1}/${expectedChunks}` }
        );
        const chunkJson = (await chunkRes.json().catch(() => ({}))) as { error?: string; ok?: boolean };
        if (!chunkRes.ok || chunkJson.error || chunkJson.ok === false) {
          throw new Error(
            chunkJson.error ?? `relay 청크 ${chunkIndex + 1}/${expectedChunks} 실패 (HTTP ${chunkRes.status})`
          );
        }

        chunkIndex += 1;
        bytesDone += take;
        log(`relay chunk ${chunkIndex}/${expectedChunks} (${Math.round((bytesDone / totalSize) * 100)}%)`);
        onProgress?.({
          phase: 'relay-chunk',
          message: `운영 서버 전송 ${chunkIndex}/${expectedChunks}`,
          bytesDone,
          totalBytes: totalSize,
          chunkIndex,
          totalChunks: expectedChunks,
        });

        if (chunkIndex >= expectedChunks) break;
      }

      if (done) break;
    }

    if (signal?.aborted) {
      await reader.cancel().catch(() => {});
      throw new DOMException('The operation was aborted', 'AbortError');
    }
    if (chunkIndex !== expectedChunks) {
      const msg = `청크 수 불일치: sent=${chunkIndex}, expected=${expectedChunks}`;
      log(`ERROR: ${msg}`);
      throw new Error(msg);
    }
    if (bytesDone !== totalSize) {
      const msg = `전송 바이트 불일치: sent=${bytesDone}, expected=${totalSize}`;
      log(`ERROR: ${msg}`);
      throw new Error(msg);
    }

    throwIfAborted(signal);
    onProgress?.({
      phase: applyLayout === 'sibling' ? 'merge-apply' : 'geoserver-stop',
      message: applyLayout === 'sibling' ? '새 폴더 생성 준비 중...' : '적용 준비 중...',
      mergeStep: applyLayout === 'sibling' ? 'extract' : undefined,
    });
    log('relay complete 요청...');
    const completeRes = await fetchWithTimeout(
      '/api/source/version/relay/complete',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ uploadId }),
      },
      COMPLETE_FETCH_TIMEOUT_MS,
      signal,
      { label: '병합·적용' }
    );

    if (!completeRes.ok) {
      const errJson = (await completeRes.json().catch(() => ({}))) as { error?: string };
      const msg = errJson.error ?? `relay complete 실패 (HTTP ${completeRes.status})`;
      log(`ERROR: ${msg}`);
      throw new Error(msg);
    }

    const completeJson = await readRelayCompleteNdjson(completeRes, (event) => {
      if (applyLayout === 'sibling' && event.phase === 'app-stop') siblingHandoff = true;
      if (event.logLine) log(event.logLine);
      onProgress?.(event);
    });
    if (completeJson.error || completeJson.ok === false) {
      const msg = completeJson.error ?? 'relay complete 실패';
      log(`ERROR: ${msg}`);
      const err = new Error(msg) as Error & { historyRecorded?: boolean };
      err.historyRecorded =
        (completeJson as { historyRecorded?: boolean }).historyRecorded === true;
      throw err;
    }

    relayCompleted = true;
    activeUploadId = null;
    log(
      `적용 완료: ${completeJson.appliedFiles}건 / GeoServer ${completeJson.geoserver?.stopMessage ?? completeJson.geoserver?.message ?? '-'} / 재시작 ${completeJson.restart?.message ?? '-'}`
    );

    // 성공 이력은 운영 서버가 재시작 전에 INSERT함. 클라이언트 후기록은 생략.

    return {
      ...completeJson,
      gnmsBaseUrl: cfg!.gnmsBaseUrl,
      latestUrl: cfg!.latestUrl,
      downloadUrl,
    };
  } catch (e: unknown) {
    if (isUserAbortError(e) && gnmsJobId && cfg) {
      const cancelUrl =
        (cfg.cancelUrl && cfg.cancelUrl.trim()) ||
        resolveGnmsApiUrl(cfg.gnmsBaseUrl, '/cancel');
      await notifyGnmsDownloadCancel({
        cancelUrl,
        bearer: cfg.bearer,
        jobId: gnmsJobId,
        version: gnmsVersion,
        fileName: gnmsFileName,
        log,
      });
    }
    if (activeUploadId && !relayCompleted) {
      await cleanupRelaySession(activeUploadId, log);
      activeUploadId = null;
    }
    /** 재시작 정상 끊김·적용 완료·서버가 이미 실패 이력 남긴 경우 클라이언트 중복 기록 생략 */
    const serverHistoryRecorded =
      e instanceof Error &&
      'historyRecorded' in e &&
      (e as Error & { historyRecorded?: boolean }).historyRecorded === true;
    const skipFailHistory =
      relayCompleted ||
      serverHistoryRecorded ||
      (restart && isRestartDisconnectError(e)) ||
      (applyLayout === 'sibling' && siblingHandoff && isRestartDisconnectError(e));
    if (!isUserAbortError(e) && !skipFailHistory) {
      const msg = e instanceof Error ? e.message : String(e);
      const failVer =
        historyVersionLabel || folder.trim() || gnmsVersion?.trim() || '';
      await recordVersionHistoryClient({
        historyType: 'apply_latest',
        status: 'fail',
        message: msg,
        option: applyLatestHistoryOptions(includeNodeModules, restartMode, applyLayout),
        version: failVer || undefined,
      }).catch(() => {});
    }
    throw e;
  }
}

export type SchemaSyncConfirmResult = {
  ok?: boolean;
  error?: string;
  restart?: {
    message?: string;
    scheduled?: boolean;
    requested?: boolean;
    mode?: RestartMode;
  };
  rollbackDetail?: string;
};

/** 스키마 안내 [진행] — live commit (NDJSON·keepalive, 장시간 병합·빌드) */
export async function confirmSchemaSyncApply(
  pendingId: string,
  onProgress?: (event: VersionRelayProgress) => void,
  schemaMemo?: string | null
): Promise<SchemaSyncConfirmResult> {
  const res = await fetch('/api/dev/schema-sync/confirm', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      pendingId,
      schemaMemo:
        typeof schemaMemo === 'string' && schemaMemo.trim() ? schemaMemo.trim() : undefined,
    }),
  });
  const result = await readRelayCompleteNdjson(res, (p) => onProgress?.(p));
  if (result.ok === false || result.error) {
    return { ok: false, error: result.error ?? '진행 확정 실패' };
  }
  return result as SchemaSyncConfirmResult;
}
