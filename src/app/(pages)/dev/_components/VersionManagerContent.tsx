'use client';

import { useEffect, useRef, useState } from 'react';
import { Loader2, RefreshCw } from 'lucide-react';
import { Button } from '@/app/shadcnComponents/ui/button';
import { LiveLogsPanel } from './LiveLogsPanel';
import { ProgressStagesList } from './ProgressStagesList';
import {
  buildRelayBaseStages,
  buildRelayStagesFromProgress,
  patchStages,
} from './versionManagerStages';
import type { SourcePackageProfile } from './sourceUpload/sourceUploadProfiles';
import {
  fetchGnmsVersionList,
  isRelayTimeoutError,
  isRestartDisconnectError,
  isUserAbortError,
  relayLatestSourceFromGnms,
  confirmSchemaSyncApply,
  type GnmsVersionListEntry,
  type RestartMode,
  type VersionRelayProgress,
  type VersionRelayResult,
} from '@/lib/sourceVersionClientRelay';
import { prefetchClientMachineIp } from '@/lib/clientMachineIp';
import { mergeApplyStepPct, type MergeApplyEtaStep } from '@/lib/sourceProgressEta';
import {
  closeDevVersionHistory,
  notifyDevVersionHistoryRefresh,
  notifyDevVersionHistoryRefreshRetry,
  clearDevVersionHistoryRefreshRetry,
} from './devVersionHistoryBridge';
import {
  hardReloadKeepSessionAfterDelay,
  waitApplyRestartThenHardReload,
} from '@/lib/hardReloadKeepSession';
import {
  resolveAppliedDisplay,
  versionOptionBase,
  versionOptionLabel,
} from '@/lib/gnmsVersionLabel';
import { SchemaSyncPreviewModal } from './SchemaSyncPreviewModal';
import type { SchemaSyncPreviewResult } from '@/lib/schemaSyncPreviewTypes';
import { formatSchemaSyncHistoryMemo } from '@/lib/schemaSyncHistoryMemo';
import type { SourceApplyLayout } from '@/lib/versionHistoryMessage';

/** 스키마 안내 모달 생략(자동 진행) — 브라우저에 유지 */
const SCHEMA_SYNC_AUTO_CONTINUE_LS = 'ggnr.dev.schemaSyncAutoContinue';

function readSchemaSyncAutoContinue(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(SCHEMA_SYNC_AUTO_CONTINUE_LS) === '1';
  } catch {
    return false;
  }
}

function writeSchemaSyncAutoContinue(checked: boolean) {
  try {
    window.localStorage.setItem(SCHEMA_SYNC_AUTO_CONTINUE_LS, checked ? '1' : '0');
  } catch {
    /* ignore */
  }
}

type SideProgress = {
  message: string;
  pct: number | null;
  logs: string[];
  error: string | null;
};

function emptySideProgress(): SideProgress {
  return { message: '대기 중', pct: null, logs: [], error: null };
}

function formatProgressBytes(n: number): string {
  if (n < 1024) return `${n}B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)}KB`;
  if (n < 1024 * 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(1)}MB`;
  return `${(n / (1024 * 1024 * 1024)).toFixed(2)}GB`;
}

function mergeApplyDetailFromProgress(p: {
  mergeStep?: MergeApplyEtaStep | null;
  appliedFiles?: number;
  totalFiles?: number;
  bytesDone?: number;
  totalBytes?: number;
}): string | undefined {
  const step = p.mergeStep ?? null;
  if (step === 'extract' && p.bytesDone != null && p.totalBytes != null && p.totalBytes > 0) {
    return `압축 해제 ${formatProgressBytes(p.bytesDone)}/${formatProgressBytes(p.totalBytes)}`;
  }
  if (p.appliedFiles != null) {
    return p.totalFiles != null && p.totalFiles > 0
      ? `병합 ${p.appliedFiles}/${p.totalFiles}`
      : `병합 ${p.appliedFiles}건`;
  }
  return undefined;
}

function pickDefaultFolder(entries: GnmsVersionListEntry[]): string {
  const latest = entries.find((e) => e.isLatest);
  return (latest ?? entries[0])?.folder ?? '';
}

function emptySchemaPreviewFailure(error: string): SchemaSyncPreviewResult {
  return {
    ok: false,
    error,
    counts: { create: 0, drop: 0, delete: 0, alter: 0 },
    items: [],
    warnings: [],
    hasDataLoss: false,
  };
}

export function VersionManagerContent() {
  const [profile, setProfile] = useState<SourcePackageProfile>('closed');
  const [applyLayout, setApplyLayout] = useState<SourceApplyLayout>('overwrite');
  const [restartMode, setRestartMode] = useState<RestartMode>('exit');
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<SideProgress>(emptySideProgress());
  const [stages, setStages] = useState(() =>
    buildRelayBaseStages({ restart: true, restartMode: 'exit', packageProfile: 'closed' })
  );
  const [relayResult, setRelayResult] = useState<VersionRelayResult | null>(null);
  const [versionEntries, setVersionEntries] = useState<GnmsVersionListEntry[]>([]);
  const [selectedFolder, setSelectedFolder] = useState('');
  const [listLoading, setListLoading] = useState(true);
  const [listError, setListError] = useState<string | null>(null);
  const [appliedVersion, setAppliedVersion] = useState<string | null>(null);
  const [schemaModalOpen, setSchemaModalOpen] = useState(false);
  const [schemaPreview, setSchemaPreview] = useState<SchemaSyncPreviewResult | null>(null);
  const [schemaPreviewLoading, setSchemaPreviewLoading] = useState(false);
  const [schemaSyncAutoContinue, setSchemaSyncAutoContinue] = useState(false);
  const schemaSyncAutoContinueRef = useRef(false);
  const schemaDecisionRef = useRef<((action: 'continue' | 'abort') => void) | null>(null);
  const logRef = useRef<string[]>([]);
  const versionDetailRef = useRef('');
  const abortRef = useRef<AbortController | null>(null);
  const busyRef = useRef(false);
  const historyRetryTimersRef = useRef<ReturnType<typeof setTimeout>[]>([]);
  const mergeCountRef = useRef<{ applied: number; total: number } | null>(null);
  const mergeExtractBytesRef = useRef<{ done: number; total: number } | null>(null);
  const mergeStepRef = useRef<MergeApplyEtaStep | null>(null);
  const siblingHandoffRef = useRef(false);

  const sibling = applyLayout === 'sibling';
  const restart = !sibling && restartMode !== 'none';
  const stageOpts = {
    restart: sibling ? true : restart,
    restartMode: sibling ? ('exit' as const) : restartMode,
    packageProfile: profile,
    applyLayout,
  };
  const selectedEntry = versionEntries.find((e) => e.folder === selectedFolder) ?? null;
  const canApply = !listLoading && !listError && Boolean(selectedFolder) && versionEntries.length > 0;
  const appliedDisplay = resolveAppliedDisplay(appliedVersion, versionEntries) || '기록 없음';

  useEffect(() => {
    return () => {
      closeDevVersionHistory();
      clearDevVersionHistoryRefreshRetry(historyRetryTimersRef.current);
      historyRetryTimersRef.current = [];
    };
  }, []);
  useEffect(() => {
    prefetchClientMachineIp();
  }, []);

  useEffect(() => {
    const v = readSchemaSyncAutoContinue();
    setSchemaSyncAutoContinue(v);
    schemaSyncAutoContinueRef.current = v;
  }, []);

  const setSchemaSyncAutoContinuePersist = (checked: boolean) => {
    schemaSyncAutoContinueRef.current = checked;
    setSchemaSyncAutoContinue(checked);
    writeSchemaSyncAutoContinue(checked);
  };

  const refreshAppliedVersion = async () => {
    try {
      const res = await fetch('/api/dev/version-history/applied', { cache: 'no-store' });
      if (!res.ok) return;
      const json = (await res.json()) as { version?: string | null };
      const v = typeof json.version === 'string' ? json.version.trim() : '';
      setAppliedVersion(v || null);
    } catch {
      /* ignore */
    }
  };

  useEffect(() => {
    void refreshAppliedVersion();
  }, []);

  useEffect(() => {
    let cancelled = false;
    setListLoading(true);
    setListError(null);
    void (async () => {
      try {
        /** Strict Mode remount 시 abort 하지 않음 — 진행 중 목록 조회는 공유 */
        const { entries } = await fetchGnmsVersionList();
        if (cancelled) return;
        setVersionEntries(entries);
        setSelectedFolder(pickDefaultFolder(entries));
        if (entries.length === 0) {
          setListError('적용 가능한 버전이 없습니다.');
        }
        await refreshAppliedVersion();
      } catch (e: unknown) {
        if (cancelled || isUserAbortError(e)) return;
        setVersionEntries([]);
        setSelectedFolder('');
        setListError(e instanceof Error ? e.message : String(e));
      } finally {
        if (!cancelled) setListLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  /** 대기 중일 때 재시작 방법·프로필 변경 → 단계 목록 즉시 반영 */
  useEffect(() => {
    if (busy) return;
    setStages(buildRelayBaseStages(stageOpts));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- stageOpts fields listed
  }, [busy, restartMode, profile, applyLayout]);

  const pushLog = (line: string) => {
    const next = [
      ...logRef.current,
      `[${new Date().toLocaleTimeString('ko-KR', { hour12: false })}] ${line}`,
    ].slice(-60);
    logRef.current = next;
    setProgress((p) => ({ ...p, logs: next }));
  };

  /** 병합 반영 후 스키마 집계 모달 → 진행=재기동 / 중단=백업 롤백 (자동 진행 시 모달 생략) */
  const waitSchemaPreviewAck = async (
    pendingId: string | undefined
  ): Promise<'continue' | 'abort'> => {
    const autoContinue = schemaSyncAutoContinueRef.current;
    setSchemaPreviewLoading(true);
    setSchemaPreview(null);
    if (!autoContinue) setSchemaModalOpen(true);
    pushLog(
      autoContinue
        ? '스키마 변경 미리보기 조회 중… (자동 진행)'
        : '스키마 변경 미리보기 조회 중…'
    );
    let previewResult: SchemaSyncPreviewResult | null = null;
    try {
      const res = await fetch('/api/dev/schema-sync/preview', { cache: 'no-store' });
      const json = (await res.json()) as SchemaSyncPreviewResult & { error?: string };
      if (!res.ok && !json.counts) {
        previewResult = emptySchemaPreviewFailure(json.error ?? `HTTP ${res.status}`);
        setSchemaPreview(previewResult);
      } else {
        previewResult = json;
        setSchemaPreview(json);
      }
    } catch (e: unknown) {
      previewResult = emptySchemaPreviewFailure(
        e instanceof Error ? e.message : '미리보기 실패'
      );
      setSchemaPreview(previewResult);
    } finally {
      setSchemaPreviewLoading(false);
    }

    let action: 'continue' | 'abort';
    if (autoContinue) {
      pushLog('스키마 안내 자동 진행 — 모달 생략');
      setSchemaModalOpen(false);
      action = 'continue';
    } else {
      action = await new Promise<'continue' | 'abort'>((resolve) => {
        schemaDecisionRef.current = (a) => {
          schemaDecisionRef.current = null;
          setSchemaModalOpen(false);
          resolve(a);
        };
      });
    }

    if (!pendingId?.trim()) {
      throw new Error(
        '스키마 안내 대기 세션이 없습니다. 적용을 다시 시도하거나 서버 로그를 확인하세요.'
      );
    }

    if (action === 'abort') {
      pushLog('적용 중단 — 직전 소스로 롤백 중…');
      const res = await fetch('/api/dev/schema-sync/abort', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pendingId }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        rollbackDetail?: string;
      };
      if (!res.ok || json.ok === false) {
        throw new Error(json.error ?? `중단 실패 (HTTP ${res.status})`);
      }
      pushLog(`롤백 완료${json.rollbackDetail ? ` — ${json.rollbackDetail}` : ''}`);
    } else {
      pushLog('스키마 안내 확인 — commit·재기동 예약 중…');
      const schemaMemo = formatSchemaSyncHistoryMemo(previewResult);
      const json = await confirmSchemaSyncApply(pendingId, (p) => {
        if (p.logLine) pushLog(p.logLine.replace(/^\[SourceCodeUpload\]\s*/i, ''));
        if (p.phase === 'merge-apply') {
          if (p.mergeStep) mergeStepRef.current = p.mergeStep;
          if (p.appliedFiles != null && p.totalFiles != null) {
            mergeCountRef.current = { applied: p.appliedFiles, total: p.totalFiles };
          }
          if (p.bytesDone != null && p.totalBytes != null && p.totalBytes > 0) {
            mergeExtractBytesRef.current = { done: p.bytesDone, total: p.totalBytes };
          }
        }
        const extractBytes = mergeExtractBytesRef.current;
        const mergePct =
          p.phase === 'merge-apply'
            ? mergeApplyStepPct(
                p.mergeStep ?? mergeStepRef.current ?? 'copy',
                p.appliedFiles ?? mergeCountRef.current?.applied ?? 0,
                p.totalFiles ?? mergeCountRef.current?.total ?? 0,
                p.bytesDone ?? extractBytes?.done,
                p.totalBytes ?? extractBytes?.total
              )
            : null;
        const pct =
          mergePct != null
            ? mergePct
            : p.phase === 'geoserver-stop'
              ? 55
              : p.phase === 'npm-install'
                ? 94
                : p.phase === 'build'
                  ? 97
                  : null;
        if (pct != null || p.message) {
          setProgress((prev) => ({
            ...prev,
            message: p.message,
            pct: pct ?? prev.pct,
          }));
        }
      }, schemaMemo);
      if (!json.ok) {
        throw new Error(json.error ?? '진행 확정 실패');
      }
      if (json.restart?.message) {
        pushLog(`재시작: ${json.restart.message}`);
      }
    }

    return action;
  };

  const runUpdate = async () => {
    if (busyRef.current) return;
    if (!selectedEntry) {
      setProgress((p) => ({ ...p, error: '버전을 선택하세요.' }));
      return;
    }
    busyRef.current = true;
    abortRef.current = new AbortController();
    const signal = abortRef.current.signal;
    siblingHandoffRef.current = false;
    const opts = stageOpts;

    setBusy(true);
    setRelayResult(null);
    logRef.current = [];
    versionDetailRef.current = '';
    mergeCountRef.current = null;
    mergeExtractBytesRef.current = null;
    mergeStepRef.current = null;
    setProgress({
      ...emptySideProgress(),
      message: selectedEntry.isLatest ? 'GNMS 최신 버전 조회 중...' : 'GNMS 선택 버전 준비 중...',
      pct: 2,
    });
    setStages(buildRelayBaseStages(opts));
    /** 스키마 확인 후 재시작이 예약된 뒤에만 soft-disconnect(정상 끊김) 허용 */
    let restartCommitAfterSchema = false;
    /** 재기동 대기·하드 리로드 중에는 busy 유지 */
    let keepBusyUntilReload = false;

    try {
      const versionLabel = versionOptionBase(selectedEntry);
      const json = await relayLatestSourceFromGnms({
        restart,
        restartMode: sibling ? 'none' : restartMode,
        packageProfile: profile,
        applyLayout,
        installFolderKey: selectedEntry.folder,
        folder: selectedEntry.folder,
        versionLabel,
        isLatest: selectedEntry.isLatest,
        signal,
        onProgress: (p: VersionRelayProgress) => {
          if (sibling && p.phase === 'app-stop') siblingHandoffRef.current = true;
          if (p.phase === 'merge-apply') {
            const step: MergeApplyEtaStep =
              p.mergeStep ??
              (p.appliedFiles != null && p.appliedFiles > 0
                ? 'copy'
                : mergeStepRef.current ?? 'extract');
            if (mergeStepRef.current !== step) {
              mergeStepRef.current = step;
            }
            if (p.totalFiles != null && p.totalFiles > 0 && p.appliedFiles != null) {
              mergeCountRef.current = { applied: p.appliedFiles, total: p.totalFiles };
            }
            if (p.bytesDone != null && p.totalBytes != null && p.totalBytes > 0) {
              mergeExtractBytesRef.current = { done: p.bytesDone, total: p.totalBytes };
            }
          } else if (p.phase !== 'download' && p.phase !== 'relay-chunk') {
            mergeCountRef.current = null;
            mergeExtractBytesRef.current = null;
            mergeStepRef.current = null;
          }
          const merge = mergeCountRef.current;
          const extractBytes = mergeExtractBytesRef.current;
          const mergePct =
            p.phase === 'merge-apply'
              ? mergeApplyStepPct(
                  mergeStepRef.current,
                  merge?.applied ?? 0,
                  merge?.total ?? 0,
                  p.bytesDone ?? extractBytes?.done,
                  p.totalBytes ?? extractBytes?.total
                )
              : null;
          const pct =
            mergePct != null
              ? mergePct
              : p.phase === 'download' || p.phase === 'relay-chunk'
                ? p.totalBytes && p.bytesDone != null
                  ? Math.min(54, Math.round((p.bytesDone / p.totalBytes) * 54))
                  : null
                : p.phase === 'latest'
                  ? 5
                  : p.phase === 'relay-init'
                    ? 8
                    : p.phase === 'geoserver-stop' || p.phase === 'relay-complete'
                      ? 55
                      : p.phase === 'geoserver-start'
                        ? 92
                        : p.phase === 'npm-install'
                          ? 94
                          : p.phase === 'build'
                            ? 97
                            : p.phase === 'schema-wait'
                              ? 98
                              : p.phase === 'app-stop'
                                ? 99
                                : null;
          if (p.phase === 'latest' && p.message.includes('version=')) {
            versionDetailRef.current = p.message.replace(/^latest:\s*/i, '');
          }
          setProgress((prev) => ({
            ...prev,
            message: p.message,
            pct: pct ?? prev.pct,
          }));
          setStages(
            buildRelayStagesFromProgress(
              {
                phase: p.phase,
                message: p.message,
                chunkIndex: p.chunkIndex,
                totalChunks: p.totalChunks,
                bytesDone: p.bytesDone,
                totalBytes: p.totalBytes,
                versionDetail: versionDetailRef.current || undefined,
                applyDetail:
                  p.phase === 'merge-apply'
                    ? mergeApplyDetailFromProgress({
                        mergeStep: mergeStepRef.current,
                        appliedFiles: p.appliedFiles,
                        totalFiles: p.totalFiles,
                        bytesDone: p.bytesDone ?? extractBytes?.done,
                        totalBytes: p.totalBytes ?? extractBytes?.total,
                      })
                    : undefined,
                npmInstallDetail:
                  p.phase === 'npm-install' || p.phase === 'schema-wait' || p.phase === 'build'
                    ? profile === 'open'
                      ? '사전 npm install 완료'
                      : undefined
                    : undefined,
                buildDetail:
                  p.phase === 'build' || p.phase === 'schema-wait'
                    ? '사전 빌드 완료'
                    : undefined,
                schemaWaiting: p.phase === 'schema-wait',
                preRestartCompleted:
                  p.phase === 'schema-wait' ||
                  p.phase === 'npm-install' ||
                  p.phase === 'build',
              },
              opts
            )
          );
        },
        onLog: (line) => {
          pushLog(line);
          if (line.startsWith('latest:') || line.startsWith('ready:')) {
            versionDetailRef.current = line.replace(/^(latest|ready):\s*/i, '');
            setStages((prev) =>
              patchStages(prev, {
                latest: { state: 'done', detail: versionDetailRef.current },
              })
            );
          }
        },
      });
      if (applyLayout === 'sibling') {
        setRelayResult(json);
        versionDetailRef.current = `version=${json.version}, file=${json.fileName}`;
        const folderDetail = json.installDir ? `설치 폴더 ${json.installDir}` : '새 폴더에 풀기 완료';
        setStages(
          buildRelayStagesFromProgress(
            {
              phase: 'done',
              message: '빌드 완료 · 서비스 다시 등록',
              versionDetail: versionDetailRef.current,
              applyDetail: folderDetail,
              buildDetail: '프로젝트 빌드 완료',
              npmInstallDetail: profile === 'open' ? '의존성 맞춤 완료' : undefined,
              appStopDetail: '서비스 다시 등록 중',
              restartScheduled: true,
              preRestartCompleted: true,
            },
            opts
          )
        );
        setProgress({
          message: '빌드가 끝났습니다. 서비스를 새 폴더로 바꾼 뒤 화면을 다시 엽니다.',
          pct: 100,
          logs: logRef.current,
          error: null,
        });
        pushLog(json.restart?.message ?? '서비스를 새 폴더로 다시 등록합니다.');
        if (json.installDir) pushLog(`설치 폴더: ${json.installDir}`);
        keepBusyUntilReload = true;
        clearDevVersionHistoryRefreshRetry(historyRetryTimersRef.current);
        historyRetryTimersRef.current = notifyDevVersionHistoryRefreshRetry([
          0, 5_000, 15_000, 30_000, 60_000,
        ]);
        void waitApplyRestartThenHardReload({
          onPhase: (phase) => {
            if (phase === 'server') {
              const msg = '새 폴더 서비스 기동 대기 중… (새로고침하지 마세요)';
              setProgress((p) => ({ ...p, message: msg, pct: 100 }));
              pushLog(msg);
            } else if (phase === 'history') {
              const msg = '적용 이력 반영 대기 중…';
              setProgress((p) => ({ ...p, message: msg, pct: 100 }));
              pushLog(msg);
            } else {
              const msg = '이력 반영 완료. 화면 새로고침…';
              setProgress((p) => ({ ...p, message: msg, pct: 100 }));
              pushLog(msg);
            }
          },
        });
        return;
      }
      setRelayResult(json);
      versionDetailRef.current = `version=${json.version}, file=${json.fileName}`;
      const doneMode = (json.restart?.mode ?? opts.restartMode) as RestartMode;
      const doneOpts = {
        restart: Boolean(json.restart?.scheduled) || doneMode !== 'none',
        restartMode: doneMode,
        packageProfile: profile,
      };
      setStages(
        buildRelayStagesFromProgress(
          {
            phase: 'done',
            message: json.pendingSchemaConfirm
              ? '적용 완료 · 스키마 안내 대기'
              : json.restart?.scheduled
                ? '적용 완료 · 재시작 파이프라인 예약'
                : '적용 완료',
            versionDetail: versionDetailRef.current,
            applyDetail: json.pendingSchemaConfirm
              ? `prepare 완료 · commit 대기 ${json.appliedFiles}건`
              : `적용 ${json.appliedFiles}건 · 제외 ${json.skippedFiles}건`,
            geoserverStopDetail: json.geoserver?.stopMessage ?? json.geoserver?.message,
            geoserverStartDetail: json.geoserver?.startMessage,
            appStopDetail: json.pendingSchemaConfirm
              ? '스키마 안내 대기 (commit 전)'
              : json.restart?.scheduled
                ? doneMode === 'exit'
                  ? '앱 종료 단계 완료 · process.exit 예약'
                  : '앱 종료 단계 완료 · 런처가 Next 종료'
                : undefined,
            npmInstallDetail:
              json.restart?.scheduled && !json.pendingSchemaConfirm && profile === 'open'
                ? '사전 npm install 완료'
                : undefined,
            buildDetail:
              json.restart?.scheduled && !json.pendingSchemaConfirm
                ? '사전 빌드 완료'
                : undefined,
            appStartDetail:
              json.restart?.scheduled && doneMode === 'launcher'
                ? '콘솔(런처)에서 Next 재기동'
                : json.restart?.message,
            restartScheduled: Boolean(json.restart?.scheduled),
            schemaWaiting: Boolean(json.pendingSchemaConfirm),
            preRestartCompleted: Boolean(json.restart?.scheduled) && !json.pendingSchemaConfirm,
            geoserverStartOk: !(
              json.geoserver?.started === false && !json.geoserver?.deferredStart
            ),
          },
          doneOpts
        )
      );
      setProgress({
        message: json.restart?.scheduled
          ? '적용 완료. 스키마 변경 안내 확인 후 재기동합니다…'
          : json.pendingSchemaConfirm
            ? 'prepare 완료. 스키마 안내에서 [진행] 시 commit·재기동…'
            : '최신 소스 적용 완료. 스키마 변경 안내…',
        pct: 100,
        logs: logRef.current,
        error: null,
      });

      let schemaAction: 'continue' | 'abort' = 'continue';
      try {
        schemaAction = await waitSchemaPreviewAck(json.pendingId);
      } catch (schemaErr: unknown) {
        const msg = schemaErr instanceof Error ? schemaErr.message : String(schemaErr);
        pushLog(`스키마 안내 처리 실패: ${msg}`);
        setProgress((p) => ({
          ...p,
          message: '취소됨 — 스키마 안내 처리 실패',
          error: msg,
        }));
        busyRef.current = false;
        setBusy(false);
        return;
      }

      if (schemaAction === 'abort') {
        setProgress({
          message: '취소됨 — 적용 직전 소스로 되돌렸습니다.',
          pct: 100,
          logs: logRef.current,
          error: null,
        });
        setStages(
          buildRelayStagesFromProgress(
            {
              phase: 'done',
              message: '적용 취소',
              versionDetail: versionDetailRef.current,
              applyDetail: '사용자가 스키마 안내에서 중단 · 백업 롤백',
              restartScheduled: false,
            },
            { ...doneOpts, restart: false, restartMode: 'none' }
          )
        );
        await refreshAppliedVersion();
        notifyDevVersionHistoryRefresh();
        return;
      }

      if (json.restart?.requested || doneMode !== 'none') {
        restartCommitAfterSchema = true;
        setStages(
          buildRelayStagesFromProgress(
            {
              phase: 'done',
              message: '적용 확정 · 재시작 예약',
              versionDetail: versionDetailRef.current,
              applyDetail: `적용 ${json.appliedFiles}건 · 제외 ${json.skippedFiles}건`,
              geoserverStopDetail: json.geoserver?.stopMessage ?? json.geoserver?.message,
              geoserverStartDetail: json.geoserver?.startMessage,
              npmInstallDetail: profile === 'open' ? '사전 npm install 완료' : undefined,
              buildDetail: '사전 빌드 완료',
              appStopDetail:
                doneMode === 'exit'
                  ? '앱 종료 단계 완료 · process.exit 예약'
                  : '앱 종료 단계 완료 · 런처가 Next 종료',
              appStartDetail:
                doneMode === 'launcher' ? '콘솔(런처)에서 Next 재기동' : undefined,
              restartScheduled: true,
              preRestartCompleted: true,
              geoserverStartOk: !(
                json.geoserver?.started === false && !json.geoserver?.deferredStart
              ),
            },
            doneOpts
          )
        );
      }

      if (json.restart?.requested || json.pendingSchemaConfirm) {
        pushLog(
          doneMode === 'exit'
            ? '재시작 예약: 사전 빌드·앱 종료 완료 → process.exit → nssm/런처 재기동'
            : doneMode === 'launcher'
              ? '재시작 예약: 사전 빌드·앱 종료 완료 → 런처가 Next 재기동'
              : '적용 확정 완료'
        );
      }

      if (json.restart?.requested || doneMode !== 'none') {
        keepBusyUntilReload = true;
        clearDevVersionHistoryRefreshRetry(historyRetryTimersRef.current);
        historyRetryTimersRef.current = notifyDevVersionHistoryRefreshRetry([
          0, 5_000, 15_000, 30_000, 60_000,
        ]);
        void waitApplyRestartThenHardReload({
          onPhase: (phase) => {
            if (phase === 'server') {
              const msg = '서버 재기동 대기 중… (새로고침하지 마세요)';
              setProgress((p) => ({ ...p, message: msg, pct: 100 }));
              pushLog(msg);
            } else if (phase === 'history') {
              const msg = '적용 이력 반영 대기 중…';
              setProgress((p) => ({ ...p, message: msg, pct: 100 }));
              pushLog(msg);
            } else {
              const msg = '이력 반영 완료. 화면 새로고침…';
              setProgress((p) => ({ ...p, message: msg, pct: 100 }));
              pushLog(msg);
            }
          },
        });
        return;
      }

      await refreshAppliedVersion();
      notifyDevVersionHistoryRefresh();
      pushLog('화면 새로고침(세션 유지)…');
      keepBusyUntilReload = true;
      void hardReloadKeepSessionAfterDelay(1000);
      return;
    } catch (e: unknown) {
      const isAbort = isUserAbortError(e);
      const isTimeout = isRelayTimeoutError(e);
      const isDisconnect = isRestartDisconnectError(e);
      /** 스키마 확인·재시작 예약 후 서버 종료로 끊긴 경우 — 실패 UI 대신 안내 */
      if (
        !isAbort &&
        isDisconnect &&
        ((restart && restartCommitAfterSchema) || (sibling && siblingHandoffRef.current))
      ) {
        keepBusyUntilReload = true;
        const switchedFolder = sibling && siblingHandoffRef.current;
        const softOpts = {
          restart: true,
          restartMode,
          packageProfile: profile,
          applyLayout: switchedFolder ? ('sibling' as const) : applyLayout,
        };
        setStages(
          buildRelayStagesFromProgress(
            {
              phase: 'done',
              message: switchedFolder
                ? '빌드 완료 · 서비스 전환으로 연결이 끊김'
                : '적용 완료 · 재시작으로 연결이 끊김',
              versionDetail: versionDetailRef.current || undefined,
              buildDetail: switchedFolder ? '프로젝트 빌드 완료' : '사전 빌드 완료',
              npmInstallDetail: profile === 'open' ? '의존성 맞춤 완료' : undefined,
              appStopDetail: switchedFolder ? '서비스 다시 등록 중' : '앱 종료 단계 완료',
              appStartDetail:
                !switchedFolder && restartMode === 'launcher'
                  ? '콘솔(런처)에서 Next 재기동'
                  : undefined,
              restartScheduled: true,
              preRestartCompleted: true,
              geoserverStartOk: true,
            },
            softOpts
          )
        );
        setProgress({
          message: switchedFolder
            ? '빌드가 끝났습니다. 새 폴더 서비스 기동 대기 중… (새로고침하지 마세요)'
            : '적용·사전 빌드까지 완료했습니다. 서버 재기동 대기 중… (새로고침하지 마세요)',
          pct: 100,
          logs: logRef.current,
          error: null,
        });
        pushLog(
          switchedFolder
            ? '서비스 전환으로 연결이 끊김 (정상). 새 폴더 기동 대기 중…'
            : '재시작으로 연결이 끊김 (정상). 서버 재기동 대기 중… (새로고침하지 마세요)'
        );
        clearDevVersionHistoryRefreshRetry(historyRetryTimersRef.current);
        historyRetryTimersRef.current = notifyDevVersionHistoryRefreshRetry([
          0, 5_000, 15_000, 30_000, 60_000,
        ]);
        void waitApplyRestartThenHardReload({
          onPhase: (phase) => {
            if (phase === 'server') {
              const msg = '서버 재기동 대기 중… (새로고침하지 마세요)';
              setProgress((p) => ({ ...p, message: msg, pct: 100 }));
              pushLog(msg);
            } else if (phase === 'history') {
              const msg = '적용 이력 반영 대기 중…';
              setProgress((p) => ({ ...p, message: msg, pct: 100 }));
              pushLog(msg);
            } else {
              const msg = '이력 반영 완료. 화면 새로고침…';
              setProgress((p) => ({ ...p, message: msg, pct: 100 }));
              pushLog(msg);
            }
          },
        });
        return;
      }
      const msg = isAbort
        ? '사용자가 취소했습니다.'
        : e instanceof Error
          ? e.message
          : String(e);
      setProgress({
        message: isAbort ? msg : isTimeout ? '시간 초과' : '실패',
        pct: null,
        logs: logRef.current,
        error: isAbort ? null : msg,
      });
      setStages(
        buildRelayStagesFromProgress(
          {
            phase: 'error',
            message: msg,
            error: msg,
          },
          opts
        )
      );
      pushLog(isAbort ? msg : `ERROR: ${msg}`);
      if (!isAbort) {
        notifyDevVersionHistoryRefresh();
      }
    } finally {
      abortRef.current = null;
      if (!keepBusyUntilReload) {
        busyRef.current = false;
        setBusy(false);
      }
    }
  };

  const sectionClass = 'space-y-1';

  const ProfileRadios = () => (
    <div className="flex flex-wrap items-center gap-3 text-xs">
      <label className="flex items-center gap-1">
        <input
          type="radio"
          checked={profile === 'closed'}
          disabled={busy}
          onChange={() => setProfile('closed')}
        />
        폐쇄망 (node_modules 포함)
      </label>
      <label className="flex items-center gap-1">
        <input
          type="radio"
          checked={profile === 'open'}
          disabled={busy}
          onChange={() => setProfile('open')}
        />
        개방망 (node_modules 미포함)
      </label>
    </div>
  );

  const ProgressBar = () => {
    if (!busy || progress.pct == null) return null;
    return (
      <div className="mt-2 rounded border bg-muted/20 px-3 py-2">
        <div className="mb-1 flex items-center justify-between gap-2 text-xs">
          <span>진행 중</span>
          <span className="shrink-0 text-muted-foreground">{progress.pct}%</span>
        </div>
        <div className="h-2 overflow-hidden rounded-full bg-muted">
          <div
            className="h-full bg-primary transition-all duration-300"
            style={{ width: `${progress.pct}%` }}
          />
        </div>
      </div>
    );
  };

  return (
    <div className="flex h-full min-h-0 flex-col p-2">
      {/* 좌: 조건3·단계2 / 우: 로그3·적용결과2 */}
      <div className="grid min-h-0 flex-1 grid-cols-[2fr_3fr] gap-2 overflow-hidden rounded border p-3">
        <div className="flex min-h-0 min-w-0 flex-col gap-2">
        <section className="flex min-h-0 min-w-0 flex-[3] basis-0 flex-col overflow-hidden rounded border">
          <div className="shrink-0 border-b px-3 py-1.5 text-xs font-medium text-muted-foreground">
            조건
          </div>
          <div className="min-h-0 flex-1 space-y-2 overflow-auto p-3">
            <div className="text-sm font-medium">최신 소스 적용</div>
            <p className="text-xs text-muted-foreground">
              브라우저가 GNMS에서 소스 ZIP을 받아 이 서버에 반영합니다. 버전을 고른 뒤 서버 상태를
              선택하세요.
            </p>
            <div className="space-y-2">
              <div className={sectionClass}>
                <div className="flex flex-wrap items-baseline gap-2">
                  <div className="text-xs text-muted-foreground">적용 버전</div>
                  <div className="text-xs text-foreground">현재: {appliedDisplay}</div>
                </div>
                <select
                  className="h-8 w-full rounded border border-input bg-background px-2 text-xs text-foreground disabled:opacity-60"
                  value={selectedFolder}
                  disabled={busy || listLoading || versionEntries.length === 0}
                  onChange={(e) => setSelectedFolder(e.target.value)}
                >
                  {listLoading && <option value="">목록 불러오는 중...</option>}
                  {!listLoading && versionEntries.length === 0 && (
                    <option value="">버전 없음</option>
                  )}
                  {versionEntries.map((entry) => (
                    <option key={entry.folder} value={entry.folder}>
                      {versionOptionLabel(entry, appliedVersion)}
                    </option>
                  ))}
                </select>
                {listError && <p className="text-xs text-red-600">{listError}</p>}
              </div>
              <div className={sectionClass}>
                <div className="text-xs text-muted-foreground">서버 상태</div>
                <ProfileRadios />
              </div>
              <div className={sectionClass}>
                <div className="text-xs text-muted-foreground">적용 방식</div>
                <div className="flex flex-wrap items-center gap-3 text-xs">
                  <label className="flex cursor-pointer items-center gap-1" title="덮어쓰기">
                    <input
                      type="radio"
                      name="applyLayout"
                      className="cursor-pointer"
                      checked={applyLayout === 'overwrite'}
                      disabled={busy}
                      onChange={() => setApplyLayout('overwrite')}
                    />
                    덮어쓰기
                  </label>
                  <label className="flex cursor-pointer items-center gap-1" title="새 폴더 생성">
                    <input
                      type="radio"
                      name="applyLayout"
                      className="cursor-pointer"
                      checked={applyLayout === 'sibling'}
                      disabled={busy}
                      onChange={() => setApplyLayout('sibling')}
                    />
                    새 폴더 생성
                  </label>
                </div>
                {sibling ? (
                  <p className="text-xs text-muted-foreground">
                    상위 폴더에 버전 폴더를 만든 뒤, 그 폴더에서 현재 프로젝트·구분으로 빌드하고
                    서비스를 다시 등록합니다.
                  </p>
                ) : null}
              </div>
              <div className={sectionClass}>
                <div className="text-xs text-muted-foreground">재시작 방식</div>
                <div className="flex flex-wrap items-center gap-3 text-xs">
                  <label className="flex items-center gap-1">
                    <input
                      type="radio"
                      name="restartMode"
                      checked={restartMode === 'exit'}
                      disabled={busy || sibling}
                      onChange={() => setRestartMode('exit')}
                    />
                    서비스 재실행(프로세스 종료)
                  </label>
                  <label className="flex items-center gap-1">
                    <input
                      type="radio"
                      name="restartMode"
                      checked={restartMode === 'launcher'}
                      disabled={busy || sibling}
                      onChange={() => setRestartMode('launcher')}
                    />
                    Node 런처(Node 내 앱 재실행)
                  </label>
                  <label className="flex items-center gap-1">
                    <input
                      type="radio"
                      name="restartMode"
                      checked={restartMode === 'none'}
                      disabled={busy || sibling}
                      onChange={() => setRestartMode('none')}
                    />
                    재시작 안 함
                  </label>
                </div>
              </div>
              <div className={sectionClass}>
                <div className="text-xs text-muted-foreground">스키마 안내</div>
                <label
                  className="flex cursor-pointer items-center gap-1.5 text-xs"
                  title="자동 진행"
                >
                  <input
                    type="checkbox"
                    className="cursor-pointer"
                    checked={schemaSyncAutoContinue}
                    disabled={busy || sibling}
                    onChange={(e) => setSchemaSyncAutoContinuePersist(e.target.checked)}
                  />
                  자동 진행 (Drizzle 스키마 안내 모달 없이)
                </label>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <Button
                type="button"
                disabled={busy || !canApply}
                onClick={() => void runUpdate()}
                className="gap-1"
              >
                {busy ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <RefreshCw className="h-4 w-4" />
                )}
                최신 소스 전체 적용
              </Button>
              <Button type="button" variant="outline" disabled title="준비 중">
                최신소스 일부 적용(준비중)
              </Button>
              <span
                className="inline-flex"
                title={!busy ? '적용이 진행 중이 아닙니다.' : undefined}
              >
                <Button
                  type="button"
                  variant="outline"
                  disabled={!busy}
                  title={busy ? '취소' : undefined}
                  onClick={() => abortRef.current?.abort()}
                  className={!busy ? undefined : 'cursor-pointer'}
                >
                  취소
                </Button>
              </span>
            </div>
            <ProgressBar />
            <p className="text-xs text-muted-foreground">{progress.message}</p>
            {progress.error && (
              <p className="whitespace-pre-wrap break-words text-xs text-red-600">{progress.error}</p>
            )}
          </div>
        </section>

        <section className="flex min-h-0 min-w-0 flex-[2] basis-0 flex-col overflow-hidden rounded border">
          <div className="shrink-0 border-b px-3 py-1.5 text-xs font-medium text-muted-foreground">
            단계
          </div>
          <ProgressStagesList
            stages={stages}
            className="min-h-0 flex-1 overflow-y-auto px-3 py-2 text-xs"
          />
        </section>
        </div>

        <div className="flex min-h-0 min-w-0 flex-col gap-2">
        <section className="flex min-h-0 min-w-0 flex-[3] basis-0 flex-col overflow-hidden">
          <LiveLogsPanel logs={progress.logs} />
        </section>

        <section className="flex min-h-0 min-w-0 flex-[2] basis-0 flex-col overflow-hidden rounded border bg-muted/10">
          <div className="shrink-0 border-b px-3 py-1.5 text-xs font-medium text-muted-foreground">
            적용 결과
          </div>
          <div className="min-h-0 flex-1 overflow-auto p-3 text-xs">
            {relayResult ? (
              <div className="space-y-1">
                {relayResult.installDir ? <div>설치 폴더: {relayResult.installDir}</div> : null}
                <div>적용: {relayResult.appliedFiles}건</div>
                <div>제외: {relayResult.skippedFiles}건</div>
                <div>
                  GeoServer 중지:{' '}
                  {relayResult.geoserver?.stopMessage ?? relayResult.geoserver?.message ?? '-'}
                </div>
                {relayResult.geoserver?.startMessage ? (
                  <div>GeoServer 기동: {relayResult.geoserver.startMessage}</div>
                ) : null}
                <div>재시작: {relayResult.restart?.message}</div>
              </div>
            ) : (
              <div className="text-muted-foreground">적용 결과가 없습니다.</div>
            )}
          </div>
        </section>
        </div>
      </div>
      <SchemaSyncPreviewModal
        open={schemaModalOpen}
        preview={schemaPreview}
        loading={schemaPreviewLoading}
        autoContinue={schemaSyncAutoContinue}
        onAutoContinueChange={setSchemaSyncAutoContinuePersist}
        onContinue={() => {
          schemaDecisionRef.current?.('continue');
        }}
        onAbort={() => {
          schemaDecisionRef.current?.('abort');
        }}
      />
    </div>
  );
}
