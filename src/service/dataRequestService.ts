/**
 * 데이터요청(보안서약) — SHP 등 요청 접수·목록·승인·다운로드
 */
import fs from 'fs/promises';
import fsSync from 'fs';
import path from 'path';

// #region agent log
function agentQcLog(
  hypothesisId: string,
  location: string,
  message: string,
  data: Record<string, unknown>
) {
  const payload = {
    sessionId: '137ab9',
    runId: 'post-fix',
    hypothesisId,
    location,
    message,
    data,
    timestamp: Date.now(),
  };
  try {
    fsSync.appendFileSync(
      'd:\\ggnr_v7\\.cursor\\debug-137ab9.log',
      `${JSON.stringify(payload)}\n`
    );
  } catch {
    /* ignore */
  }
  fetch('http://127.0.0.1:7661/ingest/72b25473-e2a6-4282-95b9-a6babaf12624', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Debug-Session-Id': '137ab9',
    },
    body: JSON.stringify(payload),
  }).catch(() => {});
}
// #endregion
import { and, asc, desc, eq, or, sql, like, inArray } from 'drizzle-orm';
import { db } from '@/database/db';
import {
  dataRequestFile,
  DRF_ACCEPT_N,
  DRF_ACCEPT_P,
  DRF_ACCEPT_Y,
  DRF_AUTHOR_ADMIN,
  DRF_AUTHOR_TEAM,
} from '@/database/schema/data_request_file';
import {
  LDA_AUTH_ADMIN,
  LDA_AUTH_AUTO,
  LDA_AUTH_NONE,
  LDA_AUTH_TEAM,
  layerDownloadAuth,
  type LayerDownloadAuthValue,
} from '@/database/schema/layer_download_auth';
import { usr } from '@/database/schema/usr';
import { getSessionUsrId } from '@/lib/auth/guard';
import { isSuperUser } from '@/lib/auth/superUser';
import {
  dataRequestKeepCutoffMs,
  getCachedDataRequestKeep,
  getDataRequestKeepNoticePeriod,
} from '@/lib/dataRequestKeep';
import { GGNR_DATA_PATHS } from '@/lib/ggnrDataPaths';
import { backgroundAerialLayerKor } from '@/lib/orthoFolderLabel';
import { fetchFirstPublicLayerSggName } from '@/lib/publicLayerSgg';
import { resolveGgnrDataDir, turbopackOpaquePath } from '@/lib/turbopackFsPath';
import {
  assertSafeFileDataSegment,
  decodeServiceFileDataPathB64,
  isAllowedServiceFileDataDownloadPath,
} from '@/lib/serviceFileData';
import { userCanAccessServiceFileData } from '@/lib/serviceFileDataAccess';
import { parseSerEngForServiceFileData } from '@/lib/serviceFileDataPolicy';
import { exportLayerTableToShp } from '@/service/shpUploadService';
import { wtlNetKorNameForTable } from '@/app/(pages)/map/_mapContents/wtlAdmin/networkMap/wtlNetworkMapSources';
import tablesJson from '@/config/defineLayer/tables.json';
import {
  exportWtlNetworkShpZip,
  type ExportWtlNetworkShpParams,
} from '@/service/wtlNetworkService';
import { exportFacilityShpZip } from '@/service/wtlFacilityService';
import { recordLayerDownloadLog } from '@/service/layerDownloadLog';
import { getFileManagerDownloadTarget } from '@/service/fileManagerService';
import {
  cleanupLayerCadExportJob,
  getLayerCadExportJob,
} from '@/service/layerCadExportService';
import {
  getLayerDownloadAuth,
  mergeAuthDetail,
  normalizeAuthDetail,
  normalizeLayerDownloadAuth,
  normalizeLayerSchema,
  pickStrictestDownloadAuth,
  resolveStrictestAuthForTables,
} from '@/service/layerDownloadAuthService';
import { ensureLayerDownloadAuthTable } from '@/service/ensureLayerAppTables';
import {
  getRoadCadFileDir,
  getRoadDocFileDir,
  resolveSafeRelativeUnderBase,
} from '@/lib/roadDocServerPaths';
import {
  createServiceFileDataZipBuffer,
  createServiceFileEntriesZipBuffer,
  createZipBufferFromMemoryEntries,
  seoulCompactTimestampForZip,
  type ZipFileEntry,
} from '@/service/serviceFileDataZipService';

export const DATA_REQUEST_FILE_TYPES = [
  'SHP',
  'ZIP',
  'EXCEL',
  '첨부파일',
  '정사영상',
] as const;

/** 과거 표기 — 집계·필터에서 SHP로 취급 */
const LEGACY_LAYER_SHP = '레이어(SHP)';

function normalizeDataRequestFileType(raw: string): string {
  const t = String(raw ?? '').trim();
  if (t === LEGACY_LAYER_SHP) return 'SHP';
  /** 과거 aerial 전용 표기 — 첨부파일과 동일 */
  if (t === '정사영상') return '첨부파일';
  return t;
}

/** 통계·목록 필터용 종류 → DB file_type 목록 */
function fileTypesForStatsKind(
  kind: 'all' | 'shp' | 'excel' | 'attach'
): string[] | null {
  if (kind === 'shp') return ['SHP', LEGACY_LAYER_SHP];
  if (kind === 'excel') return ['EXCEL'];
  if (kind === 'attach') return ['첨부파일', 'ZIP', '정사영상'];
  return ['SHP', LEGACY_LAYER_SHP, 'EXCEL', '첨부파일', 'ZIP', '정사영상'];
}

export type DataRequestFileType = (typeof DATA_REQUEST_FILE_TYPES)[number];

type SessionUser = {
  usrId: string;
  usrName: string;
  ugName: string;
  isManager: boolean;
  isAdminDept: boolean;
  isSuper: boolean;
};

/** Asia/Seoul 표시용 yyyy-MM-dd HH:mm:ss */
export function formatSeoulDateTime(d = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Seoul',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).formatToParts(d);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
  return `${get('year')}-${get('month')}-${get('day')} ${get('hour')}:${get('minute')}:${get('second')}`;
}

function dataRequestRootAbs(): string {
  return path.join(resolveGgnrDataDir(), GGNR_DATA_PATHS.dataRequest);
}

/** 구경로(루트 data_request) — 이전 저장분 다운로드 폴백 */
function dataRequestLegacyRootAbs(): string {
  return path.join(resolveGgnrDataDir(), 'data_request');
}

function dataRequestZipCandidates(filePath: string, zipName: string): string[] {
  const rel = String(filePath ?? '').trim();
  const name = String(zipName ?? '').trim() || 'download.zip';
  if (!rel) return [];
  return [
    path.join(dataRequestRootAbs(), rel, name),
    path.join(dataRequestLegacyRootAbs(), rel, name),
  ];
}

/** 디스크에 ZIP 존재 여부(현행·레거시 경로) */
export async function dataRequestZipExistsOnDisk(
  filePath: string | null | undefined,
  zipName: string | null | undefined
): Promise<boolean> {
  for (const cand of dataRequestZipCandidates(String(filePath ?? ''), String(zipName ?? ''))) {
    try {
      await fs.access(cand);
      return true;
    } catch {
      /* next */
    }
  }
  return false;
}

/** ZIP 없음 사유 — KEEP·요청일로 만료 판별 가능할 때만 expired */
export type DataRequestFileUnavailableReason = 'expired' | 'missing';

function fileDatePastKeepRetention(fileDate: string | null | undefined): boolean {
  const cutoffMs = dataRequestKeepCutoffMs();
  if (cutoffMs == null) return false;
  const raw = String(fileDate ?? '').trim();
  if (!raw) return false;
  const cutoffStr = formatSeoulDateTime(new Date(cutoffMs));
  const datePart = raw.length >= 19 ? raw.slice(0, 19) : raw;
  return datePart < cutoffStr.slice(0, 19);
}

export function dataRequestUnavailableMessage(
  reason: DataRequestFileUnavailableReason
): string {
  return reason === 'expired'
    ? '보관 기간이 지나 파일을 받을 수 없습니다.'
    : '저장된 파일을 찾을 수 없습니다.';
}

async function resolveDataRequestZipAvailability(
  filePath: string | null | undefined,
  zipName: string | null | undefined,
  fileDate: string | null | undefined
): Promise<{
  fileAvailable: boolean;
  fileUnavailableReason: DataRequestFileUnavailableReason | null;
}> {
  const exists = await dataRequestZipExistsOnDisk(filePath, zipName);
  if (exists) {
    return { fileAvailable: true, fileUnavailableReason: null };
  }
  if (getCachedDataRequestKeep() && fileDatePastKeepRetention(fileDate)) {
    return { fileAvailable: false, fileUnavailableReason: 'expired' };
  }
  return { fileAvailable: false, fileUnavailableReason: 'missing' };
}

async function resolveSessionUser(): Promise<SessionUser | null> {
  const usrId = (await getSessionUsrId())?.trim() ?? '';
  if (!usrId) return null;
  // su 는 DB 계정과 별도 — 성명·부서 고정
  if (usrId === 'su') {
    return {
      usrId,
      usrName: '슈퍼관리자',
      ugName: '관리자',
      isManager: true,
      isAdminDept: true,
      isSuper: true,
    };
  }
  try {
    const [row] = await db
      .select({
        usrId: usr.usrId,
        usrName: usr.usrName,
        ugName: usr.ugName,
        usrIsManager: usr.usrIsManager,
      })
      .from(usr)
      .where(eq(usr.usrId, usrId))
      .limit(1);
    if (!row) return null;
    const ugName = String(row.ugName ?? '').trim();
    const superUser = isSuperUser(usrId);
    return {
      usrId: row.usrId,
      // admin 등 슈퍼계정도 DB 성명 사용 (su 성명 «슈퍼관리자»로 덮어쓰지 않음)
      usrName: String(row.usrName ?? '').trim() || row.usrId,
      ugName,
      isManager: Boolean(row.usrIsManager) || superUser,
      isAdminDept: ugName === '관리자' || superUser,
      isSuper: superUser,
    };
  } catch {
    return null;
  }
}

async function nextFileGroupKey(): Promise<number> {
  const res = await db.execute(
    sql.raw(
      `SELECT COALESCE(MAX(file_group_key), 0) + 1 AS next_key FROM data_request_file`
    )
  );
  const row = (res.rows?.[0] ?? {}) as { next_key?: number | string };
  const n = Number(row.next_key);
  return Number.isFinite(n) && n > 0 ? n : 1;
}

function acceptLabel(accept: string, author: string): string {
  const a = String(accept ?? '').trim();
  const auth = String(author ?? '').trim();
  if (!auth) return '자동승인';
  if (a === DRF_ACCEPT_P) return '대기중';
  if (a === DRF_ACCEPT_N) return '반려';
  if (a === DRF_ACCEPT_Y) return '승인';
  return a || '-';
}

function authorLabel(author: string): string {
  const a = String(author ?? '').trim();
  if (a === 'team') return '사용자별';
  if (a === 'admin') return '관리자';
  // 자동승인·서약없음 — 권한 분류 빈칸('-') 방지
  if (!a) return '자동승인';
  return '';
}

/** 그룹 승인상태 집계 — N 우선, 전 Y면 승인, 그 외 대기 */
function aggregateGroupAccept(
  fileList: Array<{
    fileAccept?: string | null;
    fileAcceptAuthor?: string | null;
    fileAcceptUser?: string | null;
    fileAcceptDate?: string | null;
  }>
): {
  fileAccept: string;
  acceptLabel: string;
  fileAcceptUser: string | null;
  fileAcceptDate: string | null;
} {
  if (!fileList.length) {
    return {
      fileAccept: DRF_ACCEPT_P,
      acceptLabel: '대기중',
      fileAcceptUser: null,
      fileAcceptDate: null,
    };
  }
  const accepts = fileList.map((f) => String(f.fileAccept ?? '').trim());
  const authors = fileList.map((f) => String(f.fileAcceptAuthor ?? '').trim());
  const allAuto = authors.every((a) => !a);
  if (allAuto) {
    return {
      fileAccept: DRF_ACCEPT_Y,
      acceptLabel: '자동승인',
      fileAcceptUser: null,
      fileAcceptDate: fileList[0]?.fileAcceptDate ?? null,
    };
  }
  const anyN = accepts.some((a) => a === DRF_ACCEPT_N);
  const allY = accepts.every((a) => a === DRF_ACCEPT_Y);
  const fileAccept = anyN ? DRF_ACCEPT_N : allY ? DRF_ACCEPT_Y : DRF_ACCEPT_P;
  const acceptLabel = anyN ? '반려' : allY ? '승인' : '대기중';

  const names: string[] = [];
  const seen = new Set<string>();
  for (const f of fileList) {
    const name = String(f.fileAcceptUser ?? '').trim();
    if (!name || name === '서약없음') continue;
    if (seen.has(name)) continue;
    seen.add(name);
    names.push(name);
  }

  let fileAcceptDate: string | null = null;
  for (const f of fileList) {
    const d = String(f.fileAcceptDate ?? '').trim();
    if (!d) continue;
    if (!fileAcceptDate || d > fileAcceptDate) fileAcceptDate = d;
  }

  return {
    fileAccept,
    acceptLabel,
    fileAcceptUser: names.length ? names.join(', ') : null,
    fileAcceptDate,
  };
}

export type DataRequestAuthUser = {
  usrId: string;
  usrName: string;
  ugName: string;
  utName: string;
  usrTel: string;
};

/** auth_detail(usr_id[]) → 승인 사용자 표시 정보 */
async function loadAuthUsersByIds(
  ids: Array<string | null | undefined>
): Promise<DataRequestAuthUser[]> {
  const unique = Array.from(
    new Set(ids.map((id) => String(id ?? '').trim()).filter(Boolean))
  );
  if (!unique.length) return [];
  try {
    const rows = await db
      .select({
        usrId: usr.usrId,
        usrName: usr.usrName,
        ugName: usr.ugName,
        utName: usr.utName,
        usrTel: usr.usrTel,
      })
      .from(usr)
      .where(inArray(usr.usrId, unique));
    const byId = new Map(
      rows.map((row) => {
        const id = String(row.usrId ?? '').trim();
        return [
          id,
          {
            usrId: id,
            usrName: String(row.usrName ?? '').trim() || id,
            ugName: String(row.ugName ?? '').trim(),
            utName: String(row.utName ?? '').trim(),
            usrTel: String(row.usrTel ?? '').trim(),
          } satisfies DataRequestAuthUser,
        ] as const;
      })
    );
    return unique.map(
      (id) =>
        byId.get(id) ?? {
          usrId: id,
          usrName: id,
          ugName: '',
          utName: '',
          usrTel: '',
        }
    );
  } catch {
    return unique.map((id) => ({
      usrId: id,
      usrName: id,
      ugName: '',
      utName: '',
      usrTel: '',
    }));
  }
}

function authUsersForIds(
  ids: string[] | null | undefined,
  byId: Map<string, DataRequestAuthUser>
): DataRequestAuthUser[] {
  if (!ids?.length) return [];
  return ids.map(
    (id) =>
      byId.get(id) ?? {
        usrId: id,
        usrName: id,
        ugName: '',
        utName: '',
        usrTel: '',
      }
  );
}

/** 서약 모달용 컨텍스트 */
export async function getPledgeContext(_params?: Record<string, unknown>) {
  // 사용자·시군구 병렬 (시군구는 LIMIT 1+캐시, DISTINCT 전체 목록 대기 제거)
  const [user, sggNm] = await Promise.all([
    resolveSessionUser(),
    fetchFirstPublicLayerSggName().catch(() => ''),
  ]);
  if (!user) return { success: false as const, error: 'Unauthorized' };
  return {
    success: true as const,
    data: {
      usrId: user.usrId,
      usrName: user.usrName,
      ugName: user.ugName,
      sggNm,
      today: formatSeoulDateTime().slice(0, 10).replace(/-/g, '.'),
      canApprove: user.isManager || isPrivilegedApprover(user),
      isManager: user.isManager,
      isAdminDept: user.isAdminDept,
      isSuper: user.isSuper,
      skipPledgeNameMatch: canSkipPledgeNameMatch(user),
    },
  };
}

/** admin·su(슈퍼계정)는 서약 성명 일치 검증 생략 */
function canSkipPledgeNameMatch(
  user: Pick<SessionUser, 'usrId' | 'isSuper'>
): boolean {
  return user.isSuper || isSuperUser(user.usrId);
}

function assertPledgeName(
  user: Pick<SessionUser, 'usrName' | 'usrId' | 'isSuper'>,
  pledgeName: string
): string | null {
  const input = String(pledgeName ?? '').trim();
  if (!input) return '서약자 성명을 입력하세요.';
  if (canSkipPledgeNameMatch(user)) return null;
  const expected = String(user.usrName ?? '').trim();
  if (input !== expected) return '서약자 성명이 계정 이름과 다릅니다.';
  return null;
}

/** IPv4-mapped IPv6(::ffff:x.x.x.x) → IPv4 */
export function normalizeClientIp(raw: string | null | undefined): string {
  let ip = String(raw ?? '').trim();
  if (!ip) return '';
  if (ip.includes(',')) ip = ip.split(',')[0]!.trim();
  const m = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/i.exec(ip);
  if (m) return m[1]!;
  if (ip.startsWith('[') && ip.endsWith(']')) ip = ip.slice(1, -1);
  return ip;
}

function acceptFieldsFromAuth(auth: LayerDownloadAuthValue): {
  fileAccept: string;
  fileAcceptAuthor: string;
  fileAcceptDate: string | null;
  fileAcceptUser: string | null;
  filePledge: boolean;
} {
  const mode = normalizeLayerDownloadAuth(auth);
  let out: {
    fileAccept: string;
    fileAcceptAuthor: string;
    fileAcceptDate: string | null;
    fileAcceptUser: string | null;
    filePledge: boolean;
  };
  if (mode === LDA_AUTH_NONE) {
    out = {
      fileAccept: DRF_ACCEPT_Y,
      fileAcceptAuthor: '',
      fileAcceptDate: formatSeoulDateTime(),
      fileAcceptUser: '서약없음',
      filePledge: false,
    };
  } else if (mode === LDA_AUTH_ADMIN) {
    out = {
      fileAccept: DRF_ACCEPT_P,
      fileAcceptAuthor: DRF_AUTHOR_ADMIN,
      fileAcceptDate: null,
      fileAcceptUser: null,
      filePledge: true,
    };
  } else if (mode === LDA_AUTH_TEAM) {
    out = {
      fileAccept: DRF_ACCEPT_P,
      fileAcceptAuthor: DRF_AUTHOR_TEAM,
      fileAcceptDate: null,
      fileAcceptUser: null,
      filePledge: true,
    };
  } else {
    out = {
      fileAccept: DRF_ACCEPT_Y,
      fileAcceptAuthor: '',
      fileAcceptDate: formatSeoulDateTime(),
      fileAcceptUser: '자동승인',
      filePledge: true,
    };
  }
  // #region agent log
  agentQcLog('H4', 'dataRequestService.ts:acceptFieldsFromAuth', 'request accept fields', {
    authIn: String(auth),
    mode,
    fileAccept: out.fileAccept,
    fileAcceptAuthor: out.fileAcceptAuthor || '(empty)',
    fileAcceptUser: out.fileAcceptUser,
    acceptLabelPreview: acceptLabel(out.fileAccept, out.fileAcceptAuthor),
    authorLabelPreview: authorLabel(out.fileAcceptAuthor) || '(empty)',
  });
  // #endregion
  return out;
}

/** file_data/{layer}/{key}/... → 레이어(부모)·폴더 pk */
function parseFileDataLayerAndKey(
  relativePath: string
): { layer: string; key: string } | null {
  const norm = relativePath.replace(/\\/g, '/').replace(/^\/+/, '');
  const prefix = 'file_data/';
  if (!norm.startsWith(prefix)) return null;
  const parts = norm.slice(prefix.length).split('/').filter(Boolean);
  if (parts.length < 2) return null;
  const layer = assertSafeFileDataSegment(parts[0] ?? '');
  const key = assertSafeFileDataSegment(parts[1] ?? '');
  if (!layer || !key) return null;
  return { layer, key };
}

async function cleanupWtlShpTmp(zipAbsPath?: string | null) {
  const abs = String(zipAbsPath ?? '').trim();
  if (!abs) return;
  const tmpDir = path.dirname(abs);
  if (tmpDir.includes('ggnr-wtl-shp-')) {
    await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
    return;
  }
  await fs.unlink(abs).catch(() => {});
}

/** 취소·실패 시 저장 폴더 삭제 + (있으면) 이력을 목록에서 제외 */
async function discardDataRequestGroupFiles(params: {
  absDir: string;
  fileGroupKey?: number;
  zipAbsPath?: string | null;
}) {
  if (params.fileGroupKey != null && Number.isFinite(params.fileGroupKey)) {
    try {
      await db
        .update(dataRequestFile)
        .set({ fileIsDel: true })
        .where(eq(dataRequestFile.fileGroupKey, params.fileGroupKey));
    } catch {
      /* best-effort */
    }
  }
  await fs.rm(params.absDir, { recursive: true, force: true }).catch(() => {});
  await cleanupWtlShpTmp(params.zipAbsPath);
}

async function writeZipAndInsert(params: {
  user: SessionUser;
  userIp: string;
  fileType: string;
  layers: { layer: string; layerKor: string; layerKey?: string | null }[];
  zipBuffer?: Buffer;
  /** 이미 디스크에 만든 ZIP — data_request 폴더로 이동 */
  zipAbsPath?: string;
  zipName: string;
  /** 레이어 다운로드 권한 — 기본 auto */
  auth?: LayerDownloadAuthValue;
  /** 취소 시 저장 파일·tmp 삭제. insert 직후면 이력도 삭제 표시 */
  abortSignal?: AbortSignal;
}): Promise<
  | { success: true; fileGroupKey: number }
  | { success: false; error: string; code?: string }
> {
  try {
    const { ensureDataRequestFileTable } = await import('@/service/ensureLayerAppTables');
    await ensureDataRequestFileTable();
  } catch {
    /* best-effort */
  }

  if (!params.zipBuffer && !params.zipAbsPath) {
    return { success: false, error: 'ZIP이 없습니다.' };
  }

  if (params.abortSignal?.aborted) {
    await cleanupWtlShpTmp(params.zipAbsPath);
    return {
      success: false,
      error: '요청이 취소되었습니다.',
      code: 'ABORTED',
    };
  }

  const fileGroupKey = await nextFileGroupKey();
  const folderRel = `${fileGroupKey}_${params.user.usrId}`.replace(/[^\w가-힣._-]+/g, '_');
  const absDir = path.join(dataRequestRootAbs(), folderRel);
  await fs.mkdir(absDir, { recursive: true });
  const safeZip = params.zipName.replace(/[^\w가-힣._-]+/g, '_') || 'download.zip';
  const destAbs = path.join(absDir, safeZip);

  const discardDestAndTmp = async (withHistory = false) => {
    await discardDataRequestGroupFiles({
      absDir,
      fileGroupKey: withHistory ? fileGroupKey : undefined,
      zipAbsPath: params.zipAbsPath,
    });
  };

  try {
    if (params.zipAbsPath) {
      try {
        await fs.rename(params.zipAbsPath, destAbs);
      } catch {
        await fs.copyFile(params.zipAbsPath, destAbs);
        await fs.unlink(params.zipAbsPath).catch(() => {});
      }
      const tmpDir = path.dirname(params.zipAbsPath);
      if (tmpDir.includes('ggnr-wtl-shp-')) {
        await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
      }
    } else if (params.zipBuffer) {
      await fs.writeFile(destAbs, params.zipBuffer);
    }
  } catch (e) {
    await discardDestAndTmp(false);
    throw e;
  }

  /** ZIP 준비 끝 → 이력 insert 직전. 취소면 폴더·tmp 삭제, DB 미기록 */
  if (params.abortSignal?.aborted) {
    await discardDestAndTmp(false);
    return {
      success: false,
      error: '요청이 취소되었습니다.',
      code: 'ABORTED',
    };
  }

  const now = formatSeoulDateTime();
  const accept = acceptFieldsFromAuth(params.auth ?? LDA_AUTH_AUTO);

  const rows = params.layers.map((L) => ({
    fileGroupKey,
    fileUserId: params.user.usrId,
    fileUserName: params.user.usrName,
    fileUgName: params.user.ugName,
    fileAccept: accept.fileAccept,
    fileAcceptAuthor: accept.fileAcceptAuthor,
    fileAcceptDate: accept.fileAcceptDate,
    fileAcceptUser: accept.fileAcceptUser,
    filePath: folderRel,
    fileType: params.fileType,
    fileDate: now,
    filePledge: accept.filePledge,
    fileLayer: L.layer,
    fileLayerKor: L.layerKor,
    fileLayerKey: L.layerKey?.trim() ? L.layerKey.trim() : null,
    fileSuccess: 'Y' as const,
    fileIsDel: false,
    userIp: params.userIp || null,
    fileZipName: safeZip,
  }));

  try {
    await db.insert(dataRequestFile).values(rows);
  } catch (e) {
    await discardDestAndTmp(false);
    throw e;
  }

  /**
   * insert 직후 취소 레이스 — 목록에서 빼고 저장 파일도 삭제.
   * (이미 응답 성공으로 나간 뒤에는 유지)
   */
  if (params.abortSignal?.aborted) {
    await discardDestAndTmp(true);
    return {
      success: false,
      error: '요청이 취소되었습니다.',
      code: 'ABORTED',
    };
  }
  return { success: true, fileGroupKey };
}

function assertPledgeUnlessNone(
  user: Pick<SessionUser, 'usrName' | 'usrId' | 'isSuper'>,
  pledgeName: string | undefined,
  auth: LayerDownloadAuthValue
): string | null {
  if (normalizeLayerDownloadAuth(auth) === LDA_AUTH_NONE) return null;
  return assertPledgeName(user, String(pledgeName ?? ''));
}

/** 레이어 테이블 SHP 요청 접수 */
export async function submitLayerShpRequest(params: {
  pledgeName?: string;
  tableName?: string;
  schema?: string;
  tableKorName?: string;
  userIp?: string;
  fileType?: string;
}) {
  const user = await resolveSessionUser();
  if (!user) return { success: false as const, error: 'Unauthorized' };

  const tableName = String(params.tableName ?? '').trim();
  if (!tableName) return { success: false as const, error: 'tableName이 필요합니다.' };
  const schema = normalizeLayerSchema(params.schema);
  const authRes = await getLayerDownloadAuth({ schema, tableName });
  const auth = authRes.success ? authRes.authType : LDA_AUTH_AUTO;
  const nameErr = assertPledgeUnlessNone(user, params.pledgeName, auth);
  if (nameErr) return { success: false as const, error: nameErr };

  const tableKorName =
    String(params.tableKorName ?? '').trim() || tableName;
  const fileType = normalizeDataRequestFileType(
    String(params.fileType ?? 'SHP').trim() || 'SHP'
  );

  const result = await exportLayerTableToShp({ tableName, schema });
  if (!result.success || !result.zipBuffer) {
    return { success: false as const, error: result.error ?? 'SHP 생성 실패' };
  }

  try {
    await recordLayerDownloadLog({ tableName, format: 'SHP' });
  } catch {
    /* ignore */
  }

  const saved = await writeZipAndInsert({
    user,
    userIp: normalizeClientIp(params.userIp),
    fileType,
    layers: [{ layer: tableName, layerKor: tableKorName }],
    zipBuffer: Buffer.from(result.zipBuffer),
    zipName: `${tableName}.zip`,
    auth,
  });
  if (!saved.success) return saved;
  return {
    success: true as const,
    fileGroupKey: saved.fileGroupKey,
    auth,
    immediateDownload: auth === LDA_AUTH_NONE,
  };
}

function isDataRequestAbortError(e: unknown): boolean {
  if (!e || typeof e !== 'object') return false;
  const name = String((e as { name?: unknown }).name ?? '');
  if (name === 'AbortError') return true;
  const code = (e as { code?: unknown }).code;
  if (code === 'ABORTED' || code === 20 || code === 'ECONNRESET') return true;
  const msg = String((e as { message?: unknown }).message ?? '').toLowerCase();
  return msg.includes('aborted') || msg.includes('요청이 취소');
}

/** 관망조회 SHP 요청 접수 — body는 download API와 동일 */
export async function submitWtlNetworkShpRequest(params: Record<string, unknown>) {
  const user = await resolveSessionUser();
  if (!user) return { success: false as const, error: 'Unauthorized' };

  const onProgress =
    typeof params.onProgress === 'function'
      ? (params.onProgress as (p: {
          done: number;
          total: number;
          message?: string;
        }) => void)
      : undefined;
  const abortSignal =
    params.abortSignal instanceof AbortSignal ? params.abortSignal : undefined;

  const layerKeys = Array.isArray(params.layerKeys)
    ? (params.layerKeys as unknown[]).map((k) => String(k ?? '').trim()).filter(Boolean)
    : [];
  const schema = normalizeLayerSchema(params.schema);
  const auth =
    layerKeys.length > 0
      ? await resolveStrictestAuthForTables({
          tables: layerKeys.map((tableName) => ({ schema, tableName })),
          kind: 'authType',
        })
      : LDA_AUTH_AUTO;
  const nameErr = assertPledgeUnlessNone(user, String(params.pledgeName ?? ''), auth);
  if (nameErr) return { success: false as const, error: nameErr };

  if (abortSignal?.aborted) {
    return {
      success: false as const,
      error: '요청이 취소되었습니다.',
      code: 'ABORTED',
    };
  }

  const {
    onProgress: _omitProgress,
    abortSignal: _omitAbort,
    ...exportParams
  } = params;

  let result: Awaited<ReturnType<typeof exportWtlNetworkShpZip>>;
  try {
    result = await exportWtlNetworkShpZip({
      ...(exportParams as ExportWtlNetworkShpParams),
      onProgress,
      abortSignal,
    });
  } catch (e) {
    if (abortSignal?.aborted || isDataRequestAbortError(e)) {
      /** export가 throw 전 tmp를 못 지운 경우 대비 — zipAbsPath는 없을 수 있음 */
      return {
        success: false as const,
        error: '요청이 취소되었습니다.',
        code: 'ABORTED',
      };
    }
    throw e;
  }

  if (abortSignal?.aborted) {
    await cleanupWtlShpTmp(result.zipAbsPath);
    return {
      success: false as const,
      error: '요청이 취소되었습니다.',
      code: 'ABORTED',
    };
  }

  if (!result.success || (!result.zipBuffer && !result.zipAbsPath)) {
    await cleanupWtlShpTmp(result.zipAbsPath);
    return {
      success: false as const,
      error: result.error ?? 'SHP 생성 실패',
      code: result.errorCode,
    };
  }

  const korName = String(params.tableKorName ?? '관망조회').trim() || '관망조회';
  /** 다중 레이어는 건별 한글명 저장 — «관망조회 N개 레이어» 같은 묶음명을 각 행에 넣지 않음 */
  const layers: { layer: string; layerKor: string; layerKey?: string | null }[] =
    layerKeys.length > 0
      ? layerKeys.map((k) => ({
          layer: k,
          layerKor:
            wtlNetKorNameForTable(k) ??
            (layerKeys.length === 1 ? korName : k),
        }))
      : [];

  /**
   * 수치지형도·배경영상은 GIS 레이어가 아님.
   * 수치지형도 — 레이어명=폴더명(예: 수치지형도(1000)), 관리번호=도엽번호(동봉 파일 기준).
   * 배경영상 — 레이어명=화면 표시명(항공영상(연도) 등), 관리번호=tiles_jpg 폴더 id.
   * fileLayer와 fileLayerKor를 같게 두어 «(digital_map)»(background_aerial) 영문 접미가 붙지 않게 한다.
   */
  const digitalMapSheets = Array.isArray(result.digitalMapSheets)
    ? result.digitalMapSheets
    : [];
  if (digitalMapSheets.length > 0) {
    for (const sheet of digitalMapSheets) {
      const folder = String(sheet?.folder ?? '').trim();
      const sheetNo = String(sheet?.sheetNo ?? '').trim();
      if (!folder || !sheetNo) continue;
      const layerKor = /^수치지형도\(.+\)$/.test(folder)
        ? folder
        : `수치지형도(${folder})`;
      layers.push({
        layer: layerKor,
        layerKor,
        layerKey: sheetNo,
      });
    }
  } else {
    const digitalMapFolders = Array.isArray(params.digitalMapFolders)
      ? (params.digitalMapFolders as unknown[])
          .map((n) => String(n ?? '').trim())
          .filter(Boolean)
      : [];
    const includeDigitalMap =
      Boolean(params.includeDigitalMap) || digitalMapFolders.length > 0;
    if (includeDigitalMap) {
      for (const folder of digitalMapFolders.length > 0
        ? digitalMapFolders
        : ['수치지형도']) {
        const layerKor = /^수치지형도\(.+\)$/.test(folder)
          ? folder
          : folder === '수치지형도'
            ? folder
            : `수치지형도(${folder})`;
        layers.push({
          layer: layerKor,
          layerKor,
          layerKey: null,
        });
      }
    }
  }

  const backgroundIncluded = Array.isArray(result.backgroundAerialIdsIncluded)
    ? result.backgroundAerialIdsIncluded
        .map((id) => String(id ?? '').trim())
        .filter(Boolean)
    : [];
  if (backgroundIncluded.length > 0) {
    for (const aerialId of backgroundIncluded) {
      const layerKor = backgroundAerialLayerKor(aerialId);
      layers.push({
        layer: layerKor,
        layerKor,
        layerKey: aerialId === 'wms' ? null : aerialId,
      });
    }
  } else {
    const backgroundAerialIds = Array.isArray(params.backgroundAerialIds)
      ? (params.backgroundAerialIds as unknown[])
          .map((n) => String(n ?? '').trim())
          .filter(Boolean)
      : [];
    const includeBackgroundImage =
      Boolean(params.includeBackgroundImage) || backgroundAerialIds.length > 0;
    if (includeBackgroundImage) {
      for (const aerialId of backgroundAerialIds.length > 0
        ? backgroundAerialIds
        : ['wms']) {
        const layerKor = backgroundAerialLayerKor(aerialId);
        layers.push({
          layer: layerKor,
          layerKor,
          layerKey: aerialId === 'wms' ? null : aerialId,
        });
      }
    }
  }

  if (layers.length === 0) {
    layers.push({ layer: 'wtl_network', layerKor: korName });
  }

  const fileName = String(result.fileName ?? '관망조회_SHP.zip');

  if (abortSignal?.aborted) {
    await cleanupWtlShpTmp(result.zipAbsPath);
    return {
      success: false as const,
      error: '요청이 취소되었습니다.',
      code: 'ABORTED',
    };
  }

  const progressTotal = Math.max(1, layers.length);
  try {
    onProgress?.({
      done: progressTotal,
      total: progressTotal,
      message: '파일 저장 후 이력 기록 중…',
    });
  } catch {
    /* ignore */
  }
  const saved = await writeZipAndInsert({
    user,
    userIp: normalizeClientIp(String(params.userIp ?? '')),
    fileType: 'SHP',
    layers,
    zipBuffer: result.zipBuffer ? Buffer.from(result.zipBuffer) : undefined,
    zipAbsPath: result.zipAbsPath,
    zipName: fileName,
    auth,
    abortSignal,
  });
  if (!saved.success) {
    await cleanupWtlShpTmp(result.zipAbsPath);
    return saved;
  }

  /** 이력 insert 성공 후에만 다운로드 로그 — 취소면 여기까지 오지 않음 */
  try {
    await recordLayerDownloadLog({ tableName: layers[0]?.layer ?? 'wtl_network', format: 'SHP' });
  } catch {
    /* ignore */
  }

  try {
    onProgress?.({ done: progressTotal, total: progressTotal });
  } catch {
    /* ignore */
  }
  return {
    success: true as const,
    fileGroupKey: saved.fileGroupKey,
    warning: result.warning ?? null,
    auth,
    immediateDownload: auth === LDA_AUTH_NONE,
  };
}

function resolveAttachmentAbsPath(relativePath: string): string | null {
  const normalized = relativePath.replace(/\\/g, '/').replace(/^\/+/, '');
  if (!isAllowedServiceFileDataDownloadPath(normalized)) return null;
  const base = path.resolve(resolveGgnrDataDir());
  const resolvedRaw = path.resolve(base, ...normalized.split('/').filter(Boolean));
  const rel = path.relative(base, resolvedRaw);
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) return null;
  return turbopackOpaquePath(resolvedRaw);
}

function resolveAttachmentRelativeFromParams(item: {
  pathB64?: string;
  path?: string;
}): string | null {
  const b64 = String(item.pathB64 ?? '').trim();
  if (b64) {
    const decoded = decodeServiceFileDataPathB64(b64);
    if (decoded) return decoded.replace(/\\/g, '/').replace(/^\/+/, '');
  }
  const p = String(item.path ?? '').trim();
  if (!p) return null;
  return p.replace(/\\/g, '/').replace(/^\/+/, '');
}

function uniqueZipEntryName(fileName: string, used: Set<string>): string {
  if (!used.has(fileName)) {
    used.add(fileName);
    return fileName;
  }
  const dot = fileName.lastIndexOf('.');
  const stem = dot > 0 ? fileName.slice(0, dot) : fileName;
  const ext = dot > 0 ? fileName.slice(dot) : '';
  let i = 2;
  while (used.has(`${stem}_${i}${ext}`)) i += 1;
  const next = `${stem}_${i}${ext}`;
  used.add(next);
  return next;
}

/** 파일명처럼 보이면 true — 레이어 한글명으로 쓰지 않음 */
function looksLikeFileName(raw: string): boolean {
  const s = String(raw ?? '').trim();
  if (!s) return false;
  if (s.includes('/') || s.includes('\\')) return true;
  return /\.[a-z0-9]{1,8}$/i.test(s);
}

const DEFINE_TABLE_KOR_BY_NAME = (() => {
  const map = new Map<string, string>();
  for (const row of tablesJson as { define_table_name?: string; define_table_kor_name?: string }[]) {
    const name = String(row.define_table_name ?? '').trim().toLowerCase();
    const kor = String(row.define_table_kor_name ?? '').trim();
    if (!name || !kor || map.has(name)) continue;
    map.set(name, kor);
  }
  return map;
})();

/** 첨부 요청 레이어 한글명 — 테이블 한글 우선, 파일명·ZIP명 배제 */
function resolveAttachmentLayerKor(tableName: string, preferred?: string): string {
  const table = String(tableName ?? '').trim();
  const key = table.toLowerCase();
  const fromDefine = key ? DEFINE_TABLE_KOR_BY_NAME.get(key) : undefined;
  if (fromDefine) return fromDefine;
  const fromNet = table ? wtlNetKorNameForTable(table) : null;
  if (fromNet) return fromNet;
  const pref = String(preferred ?? '').trim();
  if (pref && !looksLikeFileName(pref)) return pref;
  return table || '첨부파일';
}

/**
 * 첨부파일 다운로드 요청 접수 (fileType=첨부파일).
 * mode: single | folderZip | multi
 */
export async function submitAttachmentRequest(params: {
  pledgeName?: string;
  userIp?: string;
  tableKorName?: string;
  mode?: string;
  serEng?: string;
  pathB64?: string;
  path?: string;
  layer?: string;
  key?: string;
  label?: string;
  zipName?: string;
  schema?: string;
  tableName?: string;
  files?: { pathB64?: string; path?: string; fileName?: string }[];
}) {
  const user = await resolveSessionUser();
  if (!user) return { success: false as const, error: 'Unauthorized' };

  const mode = String(params.mode ?? 'single').trim() || 'single';
  const layerForAuth =
    String(params.tableName ?? '').trim() ||
    (mode === 'folderZip' ? String(params.layer ?? '').trim() : '');
  let auth: LayerDownloadAuthValue = LDA_AUTH_AUTO;
  if (layerForAuth) {
    const authRes = await getLayerDownloadAuth({
      schema: params.schema,
      tableName: layerForAuth,
    });
    auth = authRes.success ? authRes.authType : LDA_AUTH_AUTO;
  }
  const nameErr = assertPledgeUnlessNone(user, params.pledgeName, auth);
  if (nameErr) return { success: false as const, error: nameErr };

  const serEng = parseSerEngForServiceFileData(String(params.serEng ?? ''));
  if (serEng == null) {
    return { success: false as const, error: '유효하지 않은 serEng 입니다.' };
  }
  if (!(await userCanAccessServiceFileData(user.usrId, serEng, 'read'))) {
    return { success: false as const, error: 'Forbidden' };
  }

  const preferredKor =
    String(params.tableKorName ?? '').trim() ||
    String(params.label ?? '').trim();

  let zipBuffer: Buffer;
  let zipName: string;
  /** file_data 레이어 폴더명(부모 테이블) — 파일명 넣지 않음 */
  let fileLayerName: string;
  let layerKor: string;
  /** file_data/{layer}/{key} 의 key(pk 폴더명) */
  let fileFolderKey: string | null = null;

  try {
    if (mode === 'folderZip') {
      const layer = assertSafeFileDataSegment(String(params.layer ?? ''));
      const key = assertSafeFileDataSegment(String(params.key ?? ''));
      if (!layer || !key) {
        return { success: false as const, error: 'layer, key가 필요합니다.' };
      }
      const label = preferredKor || layer;
      const packed = await createServiceFileDataZipBuffer({
        layerName: layer,
        keyValue: key,
        displayLabel: label,
      });
      zipBuffer = packed.zipBuffer;
      zipName = packed.downloadFileName;
      // layer 세그먼트는 첨부 저장소 기준 — 분할 레이어면 부모 테이블명
      fileLayerName = layer;
      fileFolderKey = key;
      layerKor = resolveAttachmentLayerKor(layer, preferredKor);
    } else if (mode === 'multi') {
      const files = Array.isArray(params.files) ? params.files : [];
      if (files.length === 0) {
        return { success: false as const, error: '파일이 없습니다.' };
      }
      const used = new Set<string>();
      const entries: ZipFileEntry[] = [];
      let parsedMeta: { layer: string; key: string } | null = null;
      for (const f of files) {
        const rel = resolveAttachmentRelativeFromParams(f);
        if (!rel) continue;
        if (!parsedMeta) parsedMeta = parseFileDataLayerAndKey(rel);
        const abs = resolveAttachmentAbsPath(rel);
        if (!abs) continue;
        try {
          const st = await fs.stat(abs);
          if (!st.isFile()) continue;
        } catch {
          continue;
        }
        const baseName =
          String(f.fileName ?? '').trim() || path.basename(rel);
        entries.push({
          absPath: abs,
          entryName: uniqueZipEntryName(baseName, used),
        });
      }
      if (entries.length === 0) {
        return { success: false as const, error: '다운로드할 첨부파일이 없습니다.' };
      }
      fileLayerName =
        String(params.tableName ?? '').trim() ||
        parsedMeta?.layer ||
        'attachments';
      layerKor = resolveAttachmentLayerKor(fileLayerName, preferredKor);
      const customZip = String(params.zipName ?? '').trim();
      const packed = await createServiceFileEntriesZipBuffer(
        entries,
        customZip ||
          `${seoulCompactTimestampForZip()}_${layerKor} 첨부파일.zip`
      );
      zipBuffer = packed.zipBuffer;
      zipName = packed.downloadFileName;
      fileFolderKey = parsedMeta?.key ?? null;
    } else {
      const rel = resolveAttachmentRelativeFromParams({
        pathB64: params.pathB64,
        path: params.path,
      });
      if (!rel) {
        return { success: false as const, error: 'path 또는 pathB64가 필요합니다.' };
      }
      const abs = resolveAttachmentAbsPath(rel);
      if (!abs) {
        return { success: false as const, error: 'Forbidden' };
      }
      try {
        const st = await fs.stat(abs);
        if (!st.isFile()) {
          return { success: false as const, error: '파일만 요청할 수 있습니다.' };
        }
      } catch {
        return { success: false as const, error: '파일을 찾을 수 없습니다.' };
      }
      const baseName = path.basename(rel);
      const packed = await createServiceFileEntriesZipBuffer(
        [{ absPath: abs, entryName: baseName }],
        `${seoulCompactTimestampForZip()}_${baseName}.zip`
      );
      zipBuffer = packed.zipBuffer;
      zipName = packed.downloadFileName;
      const parsed = parseFileDataLayerAndKey(rel);
      fileLayerName =
        String(params.tableName ?? '').trim() ||
        parsed?.layer ||
        'attachments';
      fileFolderKey = parsed?.key ?? null;
      layerKor = resolveAttachmentLayerKor(fileLayerName, preferredKor);
    }
  } catch (e: unknown) {
    return {
      success: false as const,
      error: e instanceof Error ? e.message : '첨부파일 준비 실패',
    };
  }

  const saved = await writeZipAndInsert({
    user,
    userIp: normalizeClientIp(params.userIp),
    fileType: '첨부파일',
    layers: [
      {
        layer: fileLayerName,
        layerKor,
        layerKey: fileFolderKey,
      },
    ],
    zipBuffer,
    zipName,
    auth,
  });
  if (!saved.success) return saved;
  return {
    success: true as const,
    fileGroupKey: saved.fileGroupKey,
    auth,
    immediateDownload: auth === LDA_AUTH_NONE,
  };
}

/**
 * 클라이언트 생성 엑셀 등 바이너리 접수 (fileType=EXCEL).
 * xlsx 바이트를 ZIP에 넣어 저장 — 데이터요청 다운로드와 동일 경로.
 */
export async function submitExcelBinaryRequest(params: {
  pledgeName?: string;
  userIp?: string;
  tableKorName?: string;
  fileName?: string;
  schema?: string;
  tableName?: string;
  /** 다중 레이어(관망 등) — authType 권한 중 가장 엄격한 값 */
  tableNames?: string[];
  /** raw xlsx/xls/csv bytes */
  fileBuffer?: Buffer;
}) {
  const user = await resolveSessionUser();
  if (!user) return { success: false as const, error: 'Unauthorized' };

  const tableName = String(params.tableName ?? '').trim();
  const tableNames = Array.isArray(params.tableNames)
    ? params.tableNames.map((n) => String(n ?? '').trim()).filter(Boolean)
    : [];
  const schema = normalizeLayerSchema(params.schema);
  let auth: LayerDownloadAuthValue = LDA_AUTH_AUTO;
  if (tableNames.length > 0) {
    auth = await resolveStrictestAuthForTables({
      tables: tableNames.map((n) => ({ schema, tableName: n })),
      kind: 'authType',
    });
  } else if (tableName) {
    const authRes = await getLayerDownloadAuth({
      schema,
      tableName,
    });
    auth = authRes.success ? authRes.authType : LDA_AUTH_AUTO;
  }
  const nameErr = assertPledgeUnlessNone(user, params.pledgeName, auth);
  if (nameErr) return { success: false as const, error: nameErr };

  const buf = params.fileBuffer;
  if (!buf || buf.length === 0) {
    return { success: false as const, error: '엑셀 파일이 없습니다.' };
  }
  if (buf.length > 80 * 1024 * 1024) {
    return { success: false as const, error: '파일이 너무 큽니다. (최대 80MB)' };
  }

  let entryName = String(params.fileName ?? '').trim() || 'download.xlsx';
  entryName = entryName.replace(/[/\\?%*:|"<>]/g, '_').slice(0, 200);
  if (!/\.(xlsx|xls|csv)$/i.test(entryName)) {
    entryName = `${entryName}.xlsx`;
  }
  const tableKorName =
    String(params.tableKorName ?? '').trim() ||
    entryName.replace(/\.(xlsx|xls|csv)$/i, '') ||
    '엑셀';
  const layerLabel =
    tableNames[0] || tableName || entryName;

  try {
    const packed = await createZipBufferFromMemoryEntries(
      [{ entryName, data: buf }],
      `${seoulCompactTimestampForZip()}_${entryName}.zip`
    );
    const saved = await writeZipAndInsert({
      user,
      userIp: normalizeClientIp(params.userIp),
      fileType: 'EXCEL',
      layers: [
        {
          layer: layerLabel,
          layerKor: tableKorName,
        },
      ],
      zipBuffer: packed.zipBuffer,
      zipName: packed.downloadFileName,
      auth,
    });
    if (!saved.success) return saved;
    return {
      success: true as const,
      fileGroupKey: saved.fileGroupKey,
      auth,
      immediateDownload: auth === LDA_AUTH_NONE,
    };
  } catch (e: unknown) {
    return {
      success: false as const,
      error: e instanceof Error ? e.message : '엑셀 접수 실패',
    };
  }
}

/**
 * 클라이언트 생성 첨부(PDF 등) 바이너리 접수 (fileType=첨부파일).
 * 레이어 권한 없음 — 서약 성명 필수.
 */
export async function submitClientAttachmentRequest(params: {
  pledgeName?: string;
  userIp?: string;
  tableKorName?: string;
  /** file_layer — 예: work_unit (없으면 파일명) */
  tableName?: string;
  /** file_layer_key(관리번호) */
  layerKey?: string;
  fileName?: string;
  fileBuffer?: Buffer;
}) {
  const user = await resolveSessionUser();
  if (!user) return { success: false as const, error: 'Unauthorized' };

  const buf = params.fileBuffer;
  if (!buf || buf.length === 0) {
    return { success: false as const, error: '첨부 파일이 없습니다.' };
  }
  if (buf.length > 80 * 1024 * 1024) {
    return { success: false as const, error: '파일이 너무 큽니다. (최대 80MB)' };
  }

  let entryName = String(params.fileName ?? '').trim() || 'download.pdf';
  entryName = entryName.replace(/[/\\?%*:|"<>]/g, '_').slice(0, 200);
  const tableName = String(params.tableName ?? '').trim();
  const layerKey = String(params.layerKey ?? '').trim() || null;
  const tableKorName =
    String(params.tableKorName ?? '').trim() ||
    (tableName === 'work_unit' ? '영상작업단위' : entryName);

  /** 첨부도 SHP/엑셀 권한 동일 */
  let auth: LayerDownloadAuthValue = LDA_AUTH_AUTO;
  if (tableName) {
    const authRes = await getLayerDownloadAuth({ tableName });
    auth = authRes.success ? authRes.authType : LDA_AUTH_AUTO;
  }
  const nameErr = assertPledgeUnlessNone(user, params.pledgeName, auth);
  if (nameErr) return { success: false as const, error: nameErr };

  try {
    const packed = await createZipBufferFromMemoryEntries(
      [{ entryName, data: buf }],
      `${seoulCompactTimestampForZip()}_${entryName}.zip`
    );
    const saved = await writeZipAndInsert({
      user,
      userIp: normalizeClientIp(params.userIp),
      fileType: '첨부파일',
      layers: [
        {
          layer: tableName || entryName,
          layerKor: tableKorName,
          layerKey,
        },
      ],
      zipBuffer: packed.zipBuffer,
      zipName: packed.downloadFileName,
      auth,
    });
    if (!saved.success) return saved;
    return {
      success: true as const,
      fileGroupKey: saved.fileGroupKey,
      auth,
      immediateDownload: auth === LDA_AUTH_NONE,
    };
  } catch (e: unknown) {
    return {
      success: false as const,
      error: e instanceof Error ? e.message : '첨부 접수 실패',
    };
  }
}

/**
 * 비행기록부 등 — 저장 후 fl_key를 관리번호로 채움.
 * 이미 file_layer_key가 있는 행은 절대 덮어쓰지 않음.
 * 본인 요청·지정 file_group_key만.
 */
export async function fillDataRequestLayerKeyForGroups(params: {
  fileGroupKeys?: number[];
  layerKey?: string;
}) {
  const user = await resolveSessionUser();
  if (!user) return { success: false as const, error: 'Unauthorized' };

  const layerKey = String(params.layerKey ?? '').trim();
  if (!layerKey) {
    return { success: false as const, error: '관리번호가 필요합니다.' };
  }
  const keys = (Array.isArray(params.fileGroupKeys) ? params.fileGroupKeys : [])
    .map((k) => Number(k))
    .filter((k) => Number.isFinite(k) && k > 0);
  if (keys.length === 0) {
    return { success: true as const, updated: 0 };
  }

  try {
    const { ensureDataRequestFileTable } = await import('@/service/ensureLayerAppTables');
    await ensureDataRequestFileTable();
  } catch {
    /* best-effort */
  }

  const updated = await db
    .update(dataRequestFile)
    .set({ fileLayerKey: layerKey })
    .where(
      and(
        inArray(dataRequestFile.fileGroupKey, keys),
        eq(dataRequestFile.fileUserId, user.usrId),
        eq(dataRequestFile.fileIsDel, false),
        or(
          sql`${dataRequestFile.fileLayerKey} IS NULL`,
          eq(dataRequestFile.fileLayerKey, '')
        )
      )
    )
    .returning({ drfKey: dataRequestFile.drfKey });

  return { success: true as const, updated: updated.length };
}

/** 시설목록 SHP 요청 접수 */
export async function submitWtlFacilityShpRequest(params: Record<string, unknown>) {
  const user = await resolveSessionUser();
  if (!user) return { success: false as const, error: 'Unauthorized' };

  const tableName = String(params.table ?? 'wtl_facility').trim() || 'wtl_facility';
  const schema = normalizeLayerSchema(params.schema);
  const authRes = await getLayerDownloadAuth({ schema, tableName });
  const auth = authRes.success ? authRes.authType : LDA_AUTH_AUTO;
  const nameErr = assertPledgeUnlessNone(user, String(params.pledgeName ?? ''), auth);
  if (nameErr) return { success: false as const, error: nameErr };

  const result = await exportFacilityShpZip(params as never);
  if (!result.success || !result.zipBuffer) {
    return { success: false as const, error: result.error ?? 'SHP 생성 실패' };
  }

  const tableKorName = String(params.tableKorName ?? '시설목록').trim() || '시설목록';
  const fileName = String(result.fileName ?? '시설목록_SHP.zip');

  const saved = await writeZipAndInsert({
    user,
    userIp: normalizeClientIp(String(params.userIp ?? '')),
    fileType: 'SHP',
    layers: [{ layer: tableName, layerKor: tableKorName }],
    zipBuffer: Buffer.from(result.zipBuffer),
    zipName: fileName,
    auth,
  });
  if (!saved.success) return saved;

  try {
    await recordLayerDownloadLog({ tableName, format: 'SHP' });
  } catch {
    /* ignore */
  }

  return {
    success: true as const,
    fileGroupKey: saved.fileGroupKey,
    auth,
    immediateDownload: auth === LDA_AUTH_NONE,
  };
}

type ListParams = {
  keyword?: string;
  startDate?: string;
  endDate?: string;
  fileType?: string;
  fileUserName?: string;
  fileAccept?: string;
  /** @deprecated 통합 목록 — 무시됨 */
  listMode?: 'request' | 'approve';
  page?: number;
  pageSize?: number;
};

/** 관리자·개발자·슈퍼 — auth_detail(팀장 사용자)과 무관하게 승인·조회 */
function isPrivilegedApprover(user: SessionUser): boolean {
  const ug = String(user.ugName ?? '').trim();
  return (
    user.isSuper ||
    user.isAdminDept ||
    ug === '개발자' ||
    ug === '관리자' ||
    user.usrId === 'admin' ||
    isSuperUser(user.usrId)
  );
}

function isFullViewer(user: SessionUser): boolean {
  return isPrivilegedApprover(user);
}

function canApproveRole(user: SessionUser): boolean {
  return user.isManager || isPrivilegedApprover(user);
}

function canFilterByUserRole(user: SessionUser): boolean {
  return canApproveRole(user);
}

/**
 * 통합 목록 SQL 가시성 (1차).
 * - 전체 조회자: 제한 없음
 * - 팀장: 본인 + 동일부서 + 승인주체 team
 * - 일반: 본인 + 사용자별(team) — 이후 그룹 단계에서
 *   «본인 요청 ∪ 본인 지정(auth_detail) 건»만 남김
 */
function visibilityForMergedList(user: SessionUser) {
  if (isFullViewer(user)) return null;
  const own = eq(dataRequestFile.fileUserId, user.usrId);
  const teamAuth = eq(dataRequestFile.fileAcceptAuthor, DRF_AUTHOR_TEAM);
  if (!user.isManager) {
    // team까지 가져온 뒤 listDataRequests에서 지정 건만 필터
    return or(own, teamAuth);
  }
  const parts = [own, teamAuth];
  if (user.ugName) {
    parts.push(eq(dataRequestFile.fileUgName, user.ugName));
  }
  return or(...parts);
}

/** 지정 일반 사용자: 본인 요청 또는 본인이 auth_detail에 있는 사용자별 건만 */
function isOwnOrAssignedGroup(
  user: SessionUser,
  group: {
    fileUserId?: string | null;
    fileList?: Array<{
      fileAcceptAuthor?: string | null;
      fileLayer?: string | null;
    }>;
  },
  authDetailForAct?: Map<string, string[] | null>
): boolean {
  if (String(group.fileUserId ?? '').trim() === user.usrId) return true;
  return (group.fileList ?? []).some((f) => canActOnRow(user, f, authDetailForAct));
}

/**
 * 승인·알림 가능 여부.
 * 관리자·개발자·슈퍼: 승인주체·auth_detail 무관.
 * 사용자별(team): auth_detail에 본인 usr_id가 있으면 팀장 여부 무관 통과.
 * auth_detail 비어 있으면 관리자(admin)와 동일 — 특권 계정만.
 * 관리자(admin) 승인주체: 특권 계정만.
 */
function canActOnRow(
  user: SessionUser,
  row: {
    fileAcceptAuthor?: string | null;
    fileUgName?: string | null;
    fileLayer?: string | null;
  },
  authDetailByLayer?: Map<string, string[] | null>
): boolean {
  // 관리자·개발자·슈퍼: 승인주체·auth_detail 무관하게 대기 건 처리·알림
  if (isPrivilegedApprover(user)) {
    return true;
  }
  const auth = String(row.fileAcceptAuthor ?? '').trim();
  if (auth === DRF_AUTHOR_ADMIN) {
    // #region agent log
    agentQcLog('H1', 'dataRequestService.ts:canActOnRow', 'admin author blocked for non-privileged', {
      usrId: user.usrId,
      isManager: user.isManager,
      ugName: user.ugName,
      auth,
      layer: String(row.fileLayer ?? ''),
    });
    // #endregion
    return false;
  }
  if (auth !== DRF_AUTHOR_TEAM) {
    return false;
  }
  // 지정 없음 → 관리자와 동일(특권만). 여기까지 온 비특권은 불가
  if (!authDetailByLayer) {
    return false;
  }
  const layerKey = String(row.fileLayer ?? '')
    .trim()
    .toLowerCase();
  if (!layerKey) {
    return false;
  }
  const detail = authDetailByLayer.get(layerKey);
  if (detail == null || detail.length === 0) {
    // #region agent log
    agentQcLog('H1', 'dataRequestService.ts:canActOnRow', 'team empty detail → admin-like', {
      usrId: user.usrId,
      isManager: user.isManager,
      layer: layerKey,
    });
    // #endregion
    return false;
  }
  const uid = String(user.usrId ?? '').trim();
  const ok = Boolean(uid && detail.includes(uid));
  // #region agent log
  agentQcLog('H1', 'dataRequestService.ts:canActOnRow', 'team detail membership', {
    usrId: uid,
    isManager: user.isManager,
    layer: layerKey,
    detailLen: detail.length,
    inDetail: ok,
  });
  // #endregion
  return ok;
}

/** tables.json 기준 분할 레이어 → 부모 테이블명 (소문자 키) */
function loadParentLayerMapFromDefine(): Map<string, string> {
  const map = new Map<string, string>();
  const rows = (tablesJson as DefineTableRowLite[]) ?? [];
  for (const row of rows) {
    const tableName = String(row.define_table_name ?? '').trim();
    const parent = String(row.define_table_parents_layer ?? '').trim();
    if (!tableName || !parent) continue;
    map.set(tableName.toLowerCase(), parent);
  }
  return map;
}

/**
 * team 승인 레이어들의 auth_detail 맵 (소문자 레이어명 키).
 * 레이어마다 get+ensure+시드를 돌리면 목록이 수 초~수십 초 걸림 → 1회 ensure + 배치 SELECT.
 * 분할 레이어는 부모 권한(team)의 auth_detail을 합친다.
 */
async function loadTeamAuthDetailByLayers(
  layers: Array<string | null | undefined>
): Promise<Map<string, string[] | null>> {
  const map = new Map<string, string[] | null>();
  const unique = Array.from(
    new Set(
      layers
        .map((l) => String(l ?? '').trim())
        .filter(Boolean)
        .map((l) => l.toLowerCase())
    )
  );
  if (!unique.length) return map;
  for (const key of unique) map.set(key, null);

  const parentMap = loadParentLayerMapFromDefine();
  const fetchKeys = new Set(unique);
  for (const key of unique) {
    const parent = parentMap.get(key);
    if (parent) fetchKeys.add(parent.toLowerCase());
  }
  const fetchList = Array.from(fetchKeys);

  try {
    await ensureLayerDownloadAuthTable();
    const rows = await db
      .select({
        tableName: layerDownloadAuth.tableName,
        authType: layerDownloadAuth.authType,
        authDetail: layerDownloadAuth.authDetail,
      })
      .from(layerDownloadAuth)
      .where(
        sql`lower(${layerDownloadAuth.tableName}) in (${sql.join(
          fetchList.map((u) => sql`${u}`),
          sql`, `
        )})`
      );

    const rawByKey = new Map<
      string,
      { authType: LayerDownloadAuthValue; authDetail: string[] | null }
    >();
    for (const row of rows) {
      const key = String(row.tableName ?? '')
        .trim()
        .toLowerCase();
      if (!key) continue;
      const authType = normalizeLayerDownloadAuth(row.authType);
      rawByKey.set(key, {
        authType,
        authDetail:
          authType === LDA_AUTH_TEAM ? normalizeAuthDetail(row.authDetail) : null,
      });
    }

    for (const key of unique) {
      const own = rawByKey.get(key);
      let authType = own?.authType ?? LDA_AUTH_AUTO;
      let authDetail = own?.authType === LDA_AUTH_TEAM ? own.authDetail : null;
      const parentName = parentMap.get(key);
      if (parentName && parentName.toLowerCase() !== key) {
        const parent = rawByKey.get(parentName.toLowerCase());
        if (parent) {
          const next = pickStrictestDownloadAuth([authType, parent.authType]);
          if (next === LDA_AUTH_TEAM) {
            authDetail = mergeAuthDetail(
              authType === LDA_AUTH_TEAM ? authDetail : null,
              parent.authType === LDA_AUTH_TEAM ? parent.authDetail : null
            );
          } else {
            authDetail = null;
          }
          authType = next;
        }
      }
      map.set(key, authType === LDA_AUTH_TEAM ? authDetail : null);
    }
  } catch {
    /* 조회 실패 시 null 맵 → 레거시(모든 팀장) */
  }
  return map;
}

/** 내 정보 알림 후보 — 승인 대기 / 승인·반려 결과 */
export type DataRequestNotifCandidate = {
  notifKey: string;
  kind: 'pending' | 'result';
  fileGroupKey: number;
  title: string;
  name: string;
  listKey: string;
  target: 'dataRequestApprove' | 'dataRequest';
};

function dataRequestNotifName(row: {
  fileUserName?: string | null;
  fileLayerKor?: string | null;
  fileLayer?: string | null;
  fileType?: string | null;
}): string {
  const who = String(row.fileUserName ?? '').trim() || '요청자';
  const layer =
    String(row.fileLayerKor ?? '').trim() ||
    String(row.fileLayer ?? '').trim() ||
    '레이어';
  const typ = String(row.fileType ?? '').trim() || '파일';
  return `${who} · ${layer} · ${typ}`;
}

/**
 * 데이터요청 알림 후보.
 * - pending: 내가 처리할 수 있는 대기(P) 행이 아직 있는 그룹
 * - result 승인: 그룹 전 행 Y일 때만
 * - result 반려: 그룹에 N이 있을 때(전체 거부)
 */
export async function listDataRequestNotifications(params?: {
  withinDays?: number;
}): Promise<{ items: DataRequestNotifCandidate[]; error?: string }> {
  const user = await resolveSessionUser();
  if (!user) return { items: [], error: '로그인이 필요합니다.' };

  const withinDays = Math.max(1, Math.min(365, Math.trunc(Number(params?.withinDays ?? 15))));
  const items: DataRequestNotifCandidate[] = [];

  try {
    // 특권·팀장·사용자별 지정 사용자(일반 포함) — canActOnRow로 걸러냄
    {
      const pendingRows = await db
        .select()
        .from(dataRequestFile)
        .where(
          and(
            eq(dataRequestFile.fileIsDel, false),
            eq(dataRequestFile.fileAccept, DRF_ACCEPT_P),
            inArray(dataRequestFile.fileAcceptAuthor, [DRF_AUTHOR_TEAM, DRF_AUTHOR_ADMIN])
          )
        )
        .orderBy(desc(dataRequestFile.fileDate), desc(dataRequestFile.fileGroupKey));

      const authDetailByLayer = isPrivilegedApprover(user)
        ? undefined
        : await loadTeamAuthDetailByLayers(pendingRows.map((r) => r.fileLayer));
      const pendingSeen = new Set<number>();
      for (const row of pendingRows) {
        // 내 담당 P 행이 있을 때만 (이미 내 담당만 끝난 그룹은 제외)
        if (!canActOnRow(user, row, authDetailByLayer)) continue;
        const gk = Number(row.fileGroupKey);
        if (!Number.isFinite(gk) || pendingSeen.has(gk)) continue;
        pendingSeen.add(gk);
        const dateLabel = String(row.fileDate ?? '').trim().slice(0, 16) || '—';
        items.push({
          notifKey: `data-request-pending:${gk}`,
          kind: 'pending',
          fileGroupKey: gk,
          title: '데이터 승인 대기',
          name: dataRequestNotifName(row),
          listKey: dateLabel,
          target: 'dataRequestApprove',
        });
      }
    }

    // 요청자 결과: withinDays 내 처리된 그룹을 골라 전 행을 모아 집계 (부분 Y만으로는 승인 알림 없음)
    const touched = await db
      .select({ fileGroupKey: dataRequestFile.fileGroupKey })
      .from(dataRequestFile)
      .where(
        and(
          eq(dataRequestFile.fileIsDel, false),
          eq(dataRequestFile.fileUserId, user.usrId),
          inArray(dataRequestFile.fileAcceptAuthor, [DRF_AUTHOR_TEAM, DRF_AUTHOR_ADMIN]),
          sql`${dataRequestFile.fileAcceptDate} IS NOT NULL`,
          sql`${dataRequestFile.fileAcceptDate}::date >= (CURRENT_DATE - ${withinDays}::int)`
        )
      );
    const touchedKeys = Array.from(
      new Set(
        touched
          .map((r) => Number(r.fileGroupKey))
          .filter((gk) => Number.isFinite(gk) && gk > 0)
      )
    );

    if (touchedKeys.length) {
      const groupRows = await db
        .select()
        .from(dataRequestFile)
        .where(
          and(
            eq(dataRequestFile.fileIsDel, false),
            inArray(dataRequestFile.fileGroupKey, touchedKeys)
          )
        )
        .orderBy(desc(dataRequestFile.fileGroupKey), asc(dataRequestFile.drfKey));

      const byGroup = new Map<number, typeof groupRows>();
      for (const row of groupRows) {
        const gk = Number(row.fileGroupKey);
        if (!Number.isFinite(gk)) continue;
        const list = byGroup.get(gk) ?? [];
        list.push(row);
        byGroup.set(gk, list);
      }

      for (const [gk, fileList] of byGroup) {
        const agg = aggregateGroupAccept(fileList);
        if (agg.fileAccept !== DRF_ACCEPT_Y && agg.fileAccept !== DRF_ACCEPT_N) continue;
        // withinDays: 집계 처리일이 창 밖이면 스킵
        const acceptDay = String(agg.fileAcceptDate ?? '').trim().slice(0, 10);
        if (acceptDay) {
          const cutoff = new Date();
          cutoff.setHours(0, 0, 0, 0);
          cutoff.setDate(cutoff.getDate() - withinDays);
          const acceptDate = new Date(`${acceptDay}T00:00:00`);
          if (Number.isFinite(acceptDate.getTime()) && acceptDate < cutoff) continue;
        }
        const approved = agg.fileAccept === DRF_ACCEPT_Y;
        const dateLabel = String(agg.fileAcceptDate ?? '').trim().slice(0, 16) || '—';
        const sample = fileList[0]!;
        items.push({
          notifKey: `data-request-result:${gk}:${agg.fileAccept}`,
          kind: 'result',
          fileGroupKey: gk,
          title: approved ? '데이터 요청 승인' : '데이터 요청 반려',
          name: dataRequestNotifName(sample),
          listKey: dateLabel,
          target: 'dataRequest',
        });
      }
    }

    return { items };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    console.warn('[dataRequest] notif load failed:', msg);
    return { items: [], error: msg };
  }
}

export async function listDataRequests(params: ListParams = {}) {
  const user = await resolveSessionUser();
  if (!user) return { success: false as const, error: 'Unauthorized' };

  const page = Math.max(1, Number(params.page) || 1);
  const pageSize = Math.min(100, Math.max(1, Number(params.pageSize) || 20));

  const conditions = [eq(dataRequestFile.fileIsDel, false)];

  const vis = visibilityForMergedList(user);
  if (vis) conditions.push(vis);

  const keyword = String(params.keyword ?? '').trim();
  if (keyword) {
    const kw = `%${keyword}%`;
    conditions.push(
      or(
        like(dataRequestFile.fileLayer, kw),
        like(dataRequestFile.fileLayerKor, kw),
        like(dataRequestFile.fileUserName, kw),
        like(dataRequestFile.fileUserId, kw),
        like(dataRequestFile.userIp, kw),
        like(dataRequestFile.fileType, kw),
        like(dataRequestFile.fileAccept, kw),
        like(dataRequestFile.fileAcceptAuthor, kw),
        like(dataRequestFile.fileAcceptUser, kw),
        like(dataRequestFile.fileZipName, kw),
        like(dataRequestFile.filePath, kw),
        sql`CAST(${dataRequestFile.fileDate} AS text) LIKE ${kw}`,
        sql`CAST(${dataRequestFile.fileGroupKey} AS text) LIKE ${kw}`
      )!
    );
  }
  const fileType = String(params.fileType ?? '').trim();
  if (fileType === 'SHP') {
    conditions.push(inArray(dataRequestFile.fileType, ['SHP', LEGACY_LAYER_SHP]));
  } else if (fileType) {
    conditions.push(eq(dataRequestFile.fileType, fileType));
  }
  const fileUserName = String(params.fileUserName ?? '').trim();
  if (fileUserName) conditions.push(eq(dataRequestFile.fileUserName, fileUserName));

  // 승인상태 필터는 그룹 집계 후 적용 (부분 승인 시 행이 잘리면 안 됨)
  const fileAccept = String(params.fileAccept ?? '').trim();

  const startDate = String(params.startDate ?? '').trim();
  const endDate = String(params.endDate ?? '').trim();
  if (startDate) {
    conditions.push(sql`${dataRequestFile.fileDate}::date >= ${startDate}::date`);
  }
  if (endDate) {
    conditions.push(sql`${dataRequestFile.fileDate}::date <= ${endDate}::date`);
  }

  const where = and(...conditions);

  const allRows = await db
    .select()
    .from(dataRequestFile)
    .where(where)
    .orderBy(desc(dataRequestFile.fileDate), desc(dataRequestFile.fileGroupKey), asc(dataRequestFile.fileLayer));

  const byGroup = new Map<number, typeof allRows>();
  for (const row of allRows) {
    const g = row.fileGroupKey;
    const list = byGroup.get(g) ?? [];
    list.push(row);
    byGroup.set(g, list);
  }

  // 표시(승인 사용자) + 팀장 canAct 판별용 — 배치 1회
  const authDetailByLayer = await loadTeamAuthDetailByLayers(
    allRows.map((r) => r.fileLayer)
  );
  const authDetailForAct = isPrivilegedApprover(user)
    ? undefined
    : authDetailByLayer;

  const layerAuthUsrIds = (layer: string | null | undefined) => {
    const key = String(layer ?? '')
      .trim()
      .toLowerCase();
    if (!key) return null;
    return authDetailByLayer.get(key) ?? null;
  };

  const allAuthUsrIds: string[] = [];
  for (const detail of authDetailByLayer.values()) {
    if (!detail?.length) continue;
    for (const id of detail) allAuthUsrIds.push(id);
  }
  const authUserList = await loadAuthUsersByIds(allAuthUsrIds);
  const authUserById = new Map(authUserList.map((u) => [u.usrId, u]));

  const groups = [...byGroup.entries()].map(([fileGroupKey, fileList]) => {
    const first = fileList[0]!;
    const kor = first.fileLayerKor ?? first.fileLayer ?? '';
    const extra = fileList.length > 1 ? ` 외 ${fileList.length - 1}` : '';
    const canAct = fileList.some(
      (f) =>
        String(f.fileAccept ?? '').trim() === DRF_ACCEPT_P &&
        canActOnRow(user, f, authDetailForAct)
    );
    const groupAgg = aggregateGroupAccept(fileList);
    // 그룹에 여러 레이어면 승인 사용자 합집합
    const groupUsrIds = (() => {
      if (String(first.fileAcceptAuthor ?? '').trim() !== DRF_AUTHOR_TEAM) {
        return null;
      }
      const set = new Set<string>();
      for (const f of fileList) {
        for (const id of layerAuthUsrIds(f.fileLayer) ?? []) {
          set.add(id);
        }
      }
      return set.size ? Array.from(set) : null;
    })();
    return {
      fileGroupKey,
      fileUserName: first.fileUserName,
      fileUserId: first.fileUserId,
      fileUgName: first.fileUgName ?? null,
      userIp: normalizeClientIp(first.userIp),
      fileDate: first.fileDate,
      fileLayer: first.fileLayer ?? null,
      fileLayerKor: `${kor}${extra}`,
      fileLayerKey: first.fileLayerKey ?? null,
      fileType: normalizeDataRequestFileType(String(first.fileType ?? '')),
      fileGroupCount: fileList.length,
      fileAccept: groupAgg.fileAccept,
      fileAcceptAuthor: first.fileAcceptAuthor,
      fileAcceptDate: groupAgg.fileAcceptDate,
      fileAcceptUser: groupAgg.fileAcceptUser,
      acceptLabel: groupAgg.acceptLabel,
      authorLabel: authorLabel(first.fileAcceptAuthor ?? ''),
      authUsers: authUsersForIds(groupUsrIds, authUserById),
      fileSuccess: first.fileSuccess,
      fileIsDel: first.fileIsDel,
      canAct,
      fileList: fileList.map((f) => {
        const layerIds =
          String(f.fileAcceptAuthor ?? '').trim() === DRF_AUTHOR_TEAM
            ? layerAuthUsrIds(f.fileLayer)
            : null;
        return {
          drfKey: f.drfKey,
          fileLayer: f.fileLayer,
          fileLayerKor: f.fileLayerKor,
          fileLayerKey: f.fileLayerKey ?? null,
          fileSuccess: f.fileSuccess,
          fileAccept: f.fileAccept,
          fileAcceptAuthor: f.fileAcceptAuthor,
          fileAcceptDate: f.fileAcceptDate ?? null,
          acceptLabel: acceptLabel(f.fileAccept ?? '', f.fileAcceptAuthor ?? ''),
          authorLabel: authorLabel(f.fileAcceptAuthor ?? ''),
          authUsers: authUsersForIds(layerIds, authUserById),
          fileAcceptUser: f.fileAcceptUser,
          canAct:
            String(f.fileAccept ?? '').trim() === DRF_ACCEPT_P &&
            canActOnRow(user, f, authDetailForAct),
        };
      }),
    };
  });

  // 일반(비팀장·비특권): 본인 요청 + 본인에게 지정된 사용자별 건만
  const scopedGroups =
    isFullViewer(user) || user.isManager
      ? groups
      : groups.filter((g) => isOwnOrAssignedGroup(user, g, authDetailForAct));

  const filteredGroups = !fileAccept
    ? scopedGroups
    : scopedGroups.filter((g) => {
        if (fileAccept === 'AUTO') {
          return (
            g.acceptLabel === '자동승인' ||
            (!String(g.fileAcceptAuthor ?? '').trim() && g.fileAccept === DRF_ACCEPT_Y)
          );
        }
        if (fileAccept === DRF_ACCEPT_Y) {
          return (
            g.fileAccept === DRF_ACCEPT_Y &&
            Boolean(String(g.fileAcceptAuthor ?? '').trim())
          );
        }
        return g.fileAccept === fileAccept;
      });

  const totalCnt = filteredGroups.length;
  const offset = (page - 1) * pageSize;
  const pageGroups = filteredGroups.slice(offset, offset + pageSize);

  // #region agent log
  {
    const byAuthor: Record<string, number> = {};
    const byAccept: Record<string, number> = {};
    let autoDashAuthor = 0;
    let mixedAuthors = 0;
    let teamCanAct = 0;
    let teamNoAct = 0;
    const labelSamples: string[] = [];
    for (const g of filteredGroups) {
      const al = g.authorLabel || '(empty)';
      byAuthor[al] = (byAuthor[al] ?? 0) + 1;
      byAccept[g.acceptLabel] = (byAccept[g.acceptLabel] ?? 0) + 1;
      if (!g.authorLabel && g.acceptLabel === '자동승인') autoDashAuthor += 1;
      const authors = new Set(
        (g.fileList ?? []).map((f) => String(f.fileAcceptAuthor ?? '').trim() || 'auto')
      );
      if (authors.size > 1) mixedAuthors += 1;
      if (al === '사용자별') {
        if (g.canAct) teamCanAct += 1;
        else teamNoAct += 1;
      }
      if (labelSamples.length < 8) {
        labelSamples.push(`${g.acceptLabel}|${al}|canAct=${g.canAct}`);
      }
    }
    agentQcLog('H2-H4', 'dataRequestService.ts:listDataRequests', 'list QC summary', {
      usrId: user.usrId,
      ugName: user.ugName,
      isManager: user.isManager,
      privileged: isPrivilegedApprover(user),
      canApprove: canApproveRole(user),
      totalCnt,
      byAuthor,
      byAccept,
      autoDashAuthor,
      mixedAuthors,
      teamCanAct,
      teamNoAct,
      labelSamples,
      filterAccept: fileAccept || null,
    });
  }
  // #endregion

  const pageGroupsWithFile = await Promise.all(
    pageGroups.map(async (g) => {
      const first = byGroup.get(g.fileGroupKey)?.[0];
      if (!first) {
        return {
          ...g,
          fileAvailable: false,
          fileUnavailableReason: 'missing' as const,
        };
      }
      const avail = await resolveDataRequestZipAvailability(
        first.filePath,
        first.fileZipName,
        first.fileDate
      );
      return { ...g, ...avail };
    })
  );

  // 분류 options: 실제 저장된 file_type group by
  let fileTypes: string[] = [];
  try {
    const typeRows = await db
      .selectDistinct({ fileType: dataRequestFile.fileType })
      .from(dataRequestFile)
      .where(eq(dataRequestFile.fileIsDel, false))
      .orderBy(asc(dataRequestFile.fileType));
    const seen = new Set<string>();
    for (const r of typeRows) {
      const n = normalizeDataRequestFileType(String(r.fileType ?? '').trim());
      if (n) seen.add(n);
    }
    fileTypes = [...seen].sort((a, b) => a.localeCompare(b, 'ko'));
  } catch {
    fileTypes = [];
  }

  return {
    success: true as const,
    data: {
      list: pageGroupsWithFile,
      totalCnt,
      page,
      pageSize,
      totalPages: Math.max(1, Math.ceil(totalCnt / pageSize)),
      canApprove: canApproveRole(user),
      canFilterByUser: canFilterByUserRole(user),
      fileTypes,
      fileAccept: fileAccept || '',
      ...(() => {
        const period = getDataRequestKeepNoticePeriod();
        if (!period) {
          return {
            keepEnabled: false as const,
            keepNoticePeriod: null as string | null,
            keepNoticeText: null as string | null,
          };
        }
        return {
          keepEnabled: true as const,
          keepNoticePeriod: period,
          keepNoticeText: `내려받은 파일은 요청일로부터 ${period}만 보관됩니다. 기간이 지나면 자동으로 지워지니, 필요할 때 다시 신청해 주세요.`,
        };
      })(),
    },
  };
}

export type DataRequestStatsRange = 'day' | 'week' | 'month' | 'all';
export type DataRequestStatsKind = 'all' | 'shp' | 'excel' | 'attach';
/** 승인상태 — Y=승인(자동 포함), N=반려, P=대기중 */
export type DataRequestStatsAccept = 'all' | 'Y' | 'N' | 'P';

/** Asia/Seoul 기준 yyyy-MM-dd / yyyy-MM-dd HH / yyyy-MM */
function seoulParts(d = new Date()) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Seoul',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    hour12: false,
  }).formatToParts(d);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '';
  let hour = get('hour');
  if (hour === '24') hour = '00';
  return {
    year: get('year'),
    month: get('month'),
    day: get('day'),
    hour,
  };
}

function seoulYmd(d = new Date()): string {
  const p = seoulParts(d);
  return `${p.year}-${p.month}-${p.day}`;
}

function addSeoulCalendarDays(ymd: string, deltaDays: number): string {
  // 정오 UTC 고정으로 일 단위 이동 (KST 날짜 경계 안정)
  const [y, m, d] = ymd.split('-').map((n) => Number(n));
  const utc = Date.UTC(y!, m! - 1, d!, 3, 0, 0); // ≈ KST 12:00
  const next = new Date(utc + deltaDays * 86400000);
  return seoulYmd(next);
}

function buildStatsBuckets(range: DataRequestStatsRange): {
  buckets: string[];
  labels: string[];
  /** file_date 하한 (Seoul date 또는 datetime 문자열 비교용) */
  startBound: string | null;
  bucketExpr: ReturnType<typeof sql>;
} {
  const now = seoulParts();
  const today = `${now.year}-${now.month}-${now.day}`;

  // file_date는 timezone 없는 서울 벽시계로 저장됨 — to_char 직접 사용
  if (range === 'day') {
    const buckets = Array.from({ length: 24 }, (_, h) =>
      `${today} ${String(h).padStart(2, '0')}`
    );
    const labels = buckets.map((b) => `${b.slice(11)}시`);
    return {
      buckets,
      labels,
      startBound: `${today} 00:00:00`,
      bucketExpr: sql`to_char(${dataRequestFile.fileDate}, 'YYYY-MM-DD HH24')`,
    };
  }

  if (range === 'week') {
    const buckets: string[] = [];
    for (let i = 6; i >= 0; i--) {
      buckets.push(addSeoulCalendarDays(today, -i));
    }
    return {
      buckets,
      labels: buckets.map((b) => b.slice(5)), // MM-DD
      startBound: `${buckets[0]} 00:00:00`,
      bucketExpr: sql`to_char(${dataRequestFile.fileDate}, 'YYYY-MM-DD')`,
    };
  }

  if (range === 'month') {
    const buckets: string[] = [];
    for (let i = 29; i >= 0; i--) {
      buckets.push(addSeoulCalendarDays(today, -i));
    }
    return {
      buckets,
      labels: buckets.map((b) => b.slice(5)),
      startBound: `${buckets[0]} 00:00:00`,
      bucketExpr: sql`to_char(${dataRequestFile.fileDate}, 'YYYY-MM-DD')`,
    };
  }

  // all — 월 단위. 하한 없음(데이터에서 채움). 버킷은 조회 후 보강
  return {
    buckets: [],
    labels: [],
    startBound: null,
    bucketExpr: sql`to_char(${dataRequestFile.fileDate}, 'YYYY-MM')`,
  };
}

const STATS_GROUP_DIGITAL = '수치지형도';
const STATS_GROUP_AERIAL = '배경지도';
const STATS_GROUP_OTHER = '기타';

type DefineTableRowLite = {
  define_table_name?: string;
  define_table_kor_name?: string;
  define_table_group?: string;
  define_table_parents_layer?: string;
};

let statsGroupLookupCache: {
  byName: Map<string, string>;
  byKor: Map<string, string>;
} | null = null;

function getStatsGroupLookup() {
  if (statsGroupLookupCache) return statsGroupLookupCache;
  const byName = new Map<string, string>();
  const byKor = new Map<string, string>();
  const rows = (tablesJson as DefineTableRowLite[]) ?? [];
  const groupByName = new Map<string, string>();
  for (const row of rows) {
    const name = String(row.define_table_name ?? '').trim().toLowerCase();
    const group = String(row.define_table_group ?? '').trim();
    if (name && group) groupByName.set(name, group);
  }
  for (const row of rows) {
    const name = String(row.define_table_name ?? '').trim();
    const nameKey = name.toLowerCase();
    const kor = String(row.define_table_kor_name ?? '').trim();
    let group = String(row.define_table_group ?? '').trim();
    if (!group) {
      const parent = String(row.define_table_parents_layer ?? '')
        .trim()
        .toLowerCase();
      if (parent) group = groupByName.get(parent) ?? '';
    }
    if (!group) continue;
    if (nameKey) byName.set(nameKey, group);
    if (kor && !byKor.has(kor)) byKor.set(kor, group);
  }
  statsGroupLookupCache = { byName, byKor };
  return statsGroupLookupCache;
}

function isStatsDigitalMapLayer(layerKey: string, layerKor: string): boolean {
  const key = String(layerKey ?? '').trim();
  const kor = String(layerKor ?? '').trim();
  if (key === 'digital_map' || /^수치지형도/.test(key)) return true;
  if (/^수치지형도/.test(kor)) return true;
  return false;
}

function isStatsBackgroundAerialLayer(layerKey: string, layerKor: string): boolean {
  const key = String(layerKey ?? '').trim();
  const kor = String(layerKor ?? '').trim();
  if (key === 'wms' || key === 'background_aerial') return true;
  if (/^(배경영상|항공영상)/.test(key) || /^satellite_/i.test(key)) return true;
  if (/^(배경영상|항공영상)/.test(kor)) return true;
  return false;
}

/** 범례 아코디언 그룹 — 수치지형도·배경지도 우선, tables.json define_table_group */
export function resolveDataRequestStatsGroup(
  layerKey: string,
  layerKor: string
): string {
  if (isStatsDigitalMapLayer(layerKey, layerKor)) return STATS_GROUP_DIGITAL;
  if (isStatsBackgroundAerialLayer(layerKey, layerKor)) return STATS_GROUP_AERIAL;
  const { byName, byKor } = getStatsGroupLookup();
  const fromName = byName.get(String(layerKey ?? '').trim().toLowerCase());
  if (fromName) return fromName;
  const fromKor = byKor.get(String(layerKor ?? '').trim());
  if (fromKor) return fromKor;
  return STATS_GROUP_OTHER;
}

function orderDataRequestStatsGroups(groups: string[]): string[] {
  const special = [STATS_GROUP_DIGITAL, STATS_GROUP_AERIAL];
  const head = special.filter((g) => groups.includes(g));
  const mid = groups
    .filter((g) => g !== STATS_GROUP_OTHER && !special.includes(g))
    .sort((a, b) => a.localeCompare(b, 'ko'));
  const tail = groups.includes(STATS_GROUP_OTHER) ? [STATS_GROUP_OTHER] : [];
  return [...head, ...mid, ...tail];
}

/**
 * 데이터요청 통계 — 기간 버킷 × 레이어 행 건수.
 * 레이어는 이력에 실제 있는 이름만. 범례 그룹은 define_table_group(+수치지형도·배경지도).
 */
export async function getDataRequestStats(params: {
  range?: DataRequestStatsRange;
  kind?: DataRequestStatsKind;
  accept?: DataRequestStatsAccept;
} = {}) {
  const user = await resolveSessionUser();
  if (!user) return { success: false as const, error: 'Unauthorized' };

  const rangeRaw = String(params.range ?? 'week').trim();
  const range: DataRequestStatsRange =
    rangeRaw === 'day' ||
    rangeRaw === 'week' ||
    rangeRaw === 'month' ||
    rangeRaw === 'all'
      ? rangeRaw
      : 'week';
  const kindRaw = String(params.kind ?? 'all').trim();
  const kind: DataRequestStatsKind =
    kindRaw === 'shp' ||
    kindRaw === 'excel' ||
    kindRaw === 'attach' ||
    kindRaw === 'all'
      ? kindRaw
      : 'all';
  const acceptRaw = String(params.accept ?? 'all').trim();
  const accept: DataRequestStatsAccept =
    acceptRaw === 'Y' || acceptRaw === 'N' || acceptRaw === 'P' || acceptRaw === 'all'
      ? acceptRaw
      : 'all';

  const conditions = [eq(dataRequestFile.fileIsDel, false)];
  const vis = visibilityForMergedList(user);
  if (vis) conditions.push(vis);

  const types = fileTypesForStatsKind(kind);
  if (types) conditions.push(inArray(dataRequestFile.fileType, types));

  // 승인 = 자동승인 포함(file_accept=Y 전부). 목록의 Y(수동만)·AUTO와 다름.
  if (accept === 'Y' || accept === 'N' || accept === 'P') {
    conditions.push(eq(dataRequestFile.fileAccept, accept));
  }

  const built = buildStatsBuckets(range);
  if (built.startBound) {
    conditions.push(
      sql`${dataRequestFile.fileDate} >= ${built.startBound}::timestamp`
    );
  }

  const layerKorExpr = sql`COALESCE(NULLIF(TRIM(${dataRequestFile.fileLayerKor}), ''), NULLIF(TRIM(${dataRequestFile.fileLayer}), ''), '미지정')`;
  const layerKeyExpr = sql`COALESCE(NULLIF(TRIM(${dataRequestFile.fileLayer}), ''), NULLIF(TRIM(${dataRequestFile.fileLayerKor}), ''), '미지정')`;

  const rows = await db
    .select({
      bucket: built.bucketExpr,
      layer: layerKorExpr,
      layerKey: layerKeyExpr,
      cnt: sql<number>`count(*)::int`,
    })
    .from(dataRequestFile)
    .where(and(...conditions))
    .groupBy(built.bucketExpr, layerKorExpr, layerKeyExpr)
    .orderBy(asc(built.bucketExpr), asc(layerKorExpr));

  let buckets = built.buckets;
  let labels = built.labels;

  if (range === 'all') {
    const fromData = [
      ...new Set(
        rows
          .map((r) => String(r.bucket ?? '').trim())
          .filter(Boolean)
      ),
    ].sort();
    if (fromData.length === 0) {
      const p = seoulParts();
      buckets = [`${p.year}-${p.month}`];
    } else {
      buckets = fromData;
    }
    labels = buckets;
  }

  type SeriesAcc = {
    id: string;
    layer: string;
    layerKey: string;
    counts: number[];
  };
  const byId = new Map<string, SeriesAcc>();
  for (const r of rows) {
    const b = String(r.bucket ?? '').trim();
    const layer = String(r.layer ?? '').trim() || '미지정';
    const layerKey = String(r.layerKey ?? '').trim() || layer;
    if (!b) continue;
    const id = `${layerKey}\0${layer}`;
    let acc = byId.get(id);
    if (!acc) {
      acc = {
        id,
        layer,
        layerKey,
        counts: buckets.map(() => 0),
      };
      byId.set(id, acc);
    }
    const bi = buckets.indexOf(b);
    if (bi >= 0) acc.counts[bi] = (acc.counts[bi] ?? 0) + (Number(r.cnt) || 0);
  }

  const seriesRaw = [...byId.values()].sort((a, b) =>
    a.layer.localeCompare(b.layer, 'ko')
  );
  const series = seriesRaw.map((s) => ({
    id: s.id,
    layer: s.layer,
    layerKey: s.layerKey,
    group: resolveDataRequestStatsGroup(s.layerKey, s.layer),
    counts: s.counts,
  }));

  const groupOrder = orderDataRequestStatsGroups(
    [...new Set(series.map((s) => s.group))]
  );

  return {
    success: true as const,
    data: {
      range,
      kind,
      accept,
      buckets,
      labels,
      series,
      groupOrder,
      totalCnt: rows.reduce((s, r) => s + (Number(r.cnt) || 0), 0),
    },
  };
}

export async function approveDataRequest(params: {
  fileGroupKey?: number;
  decision?: 'Y' | 'N';
}) {
  const user = await resolveSessionUser();
  if (!user) return { success: false as const, error: 'Unauthorized' };
  // 특권·팀장·사용자별 지정 사용자 — 실제 처리 가능 여부는 canActOnRow(actionable)로 판정

  const fileGroupKey = Number(params.fileGroupKey);
  if (!Number.isFinite(fileGroupKey) || fileGroupKey <= 0) {
    return { success: false as const, error: 'fileGroupKey가 필요합니다.' };
  }
  const decision = params.decision === 'N' ? DRF_ACCEPT_N : DRF_ACCEPT_Y;
  const now = formatSeoulDateTime();

  const rows = await db
    .select()
    .from(dataRequestFile)
    .where(
      and(eq(dataRequestFile.fileGroupKey, fileGroupKey), eq(dataRequestFile.fileIsDel, false))
    );

  if (rows.length === 0) return { success: false as const, error: '요청을 찾을 수 없습니다.' };

  const authDetailByLayer = isPrivilegedApprover(user)
    ? undefined
    : await loadTeamAuthDetailByLayers(rows.map((r) => r.fileLayer));

  // 권한에 맞는 대기(P) 행만 갱신 (관리자·개발자·슈퍼는 전 P)
  const actionable = rows
    .filter((r) => String(r.fileAccept ?? '').trim() === DRF_ACCEPT_P)
    .filter((r) => canActOnRow(user, r, authDetailByLayer));
  const keys = actionable.map((r) => r.drfKey);

  if (keys.length === 0) return { success: false as const, error: '처리할 수 있는 항목이 없습니다.' };

  await db
    .update(dataRequestFile)
    .set({
      fileAccept: decision,
      fileAcceptDate: now,
      fileAcceptUser: user.usrName,
    })
    .where(inArray(dataRequestFile.drfKey, keys));

  // 사용자별: 한 레이어라도 반려면 남은 대기(P) 행도 전체 거부
  let cascadeRejected = 0;
  if (decision === DRF_ACCEPT_N) {
    const isTeamGroup = rows.some(
      (r) => String(r.fileAcceptAuthor ?? '').trim() === DRF_AUTHOR_TEAM
    );
    if (isTeamGroup) {
      const keySet = new Set(keys);
      const remainP = rows
        .filter((r) => !keySet.has(r.drfKey))
        .filter((r) => String(r.fileAccept ?? '').trim() === DRF_ACCEPT_P)
        .map((r) => r.drfKey);
      if (remainP.length) {
        await db
          .update(dataRequestFile)
          .set({
            fileAccept: DRF_ACCEPT_N,
            fileAcceptDate: now,
            fileAcceptUser: user.usrName,
          })
          .where(inArray(dataRequestFile.drfKey, remainP));
        cascadeRejected = remainP.length;
      }
    }
  }

  const refreshed = await db
    .select({
      fileAccept: dataRequestFile.fileAccept,
      fileAcceptAuthor: dataRequestFile.fileAcceptAuthor,
      fileAcceptUser: dataRequestFile.fileAcceptUser,
      fileAcceptDate: dataRequestFile.fileAcceptDate,
    })
    .from(dataRequestFile)
    .where(
      and(eq(dataRequestFile.fileGroupKey, fileGroupKey), eq(dataRequestFile.fileIsDel, false))
    );
  const group = aggregateGroupAccept(refreshed);

  // #region agent log
  agentQcLog('H1-H2', 'dataRequestService.ts:approveDataRequest', 'approve result', {
    usrId: user.usrId,
    ugName: user.ugName,
    isManager: user.isManager,
    privileged: isPrivilegedApprover(user),
    fileGroupKey,
    decision,
    actionable: keys.length,
    cascadeRejected,
    groupAccept: group.fileAccept,
    acceptLabel: group.acceptLabel,
    rowAuthors: rows.map((r) => String(r.fileAcceptAuthor ?? '') || 'auto'),
    rowAcceptsBefore: rows.map((r) => String(r.fileAccept ?? '')),
  });
  // #endregion

  return {
    success: true as const,
    updated: keys.length + cascadeRejected,
    groupAccept: group.fileAccept,
    acceptLabel: group.acceptLabel,
  };
}

/** 다운로드용 파일 절대경로 해석 (route에서 사용) */
export async function resolveDownloadZip(params: {
  fileGroupKey: number;
}): Promise<
  | { success: true; absPath: string; fileName: string }
  | { success: false; error: string; status?: number }
> {
  const user = await resolveSessionUser();
  if (!user) return { success: false, error: 'Unauthorized', status: 401 };

  const fileGroupKey = Number(params.fileGroupKey);
  if (!Number.isFinite(fileGroupKey) || fileGroupKey <= 0) {
    return { success: false, error: 'fileGroupKey가 필요합니다.', status: 400 };
  }

  const rows = await db
    .select()
    .from(dataRequestFile)
    .where(
      and(eq(dataRequestFile.fileGroupKey, fileGroupKey), eq(dataRequestFile.fileIsDel, false))
    )
    .orderBy(asc(dataRequestFile.drfKey));

  if (rows.length === 0) return { success: false, error: '요청을 찾을 수 없습니다.', status: 404 };

  const first = rows[0]!;
  const isOwner = first.fileUserId === user.usrId;
  const sameTeam =
    user.isManager &&
    Boolean(user.ugName) &&
    String(first.fileUgName ?? '').trim() === user.ugName;
  const authDetailByLayer = isPrivilegedApprover(user)
    ? undefined
    : await loadTeamAuthDetailByLayers(rows.map((r) => r.fileLayer));
  const canViewer =
    isFullViewer(user) || canActOnRow(user, first, authDetailByLayer) || sameTeam;
  if (!isOwner && !canViewer) {
    return { success: false, error: '다운로드 권한이 없습니다.', status: 403 };
  }

  const allAccepted = rows.every((r) => r.fileAccept === DRF_ACCEPT_Y);
  if (!allAccepted) {
    const anyRejected = rows.some((r) => r.fileAccept === DRF_ACCEPT_N);
    return {
      success: false,
      error: anyRejected ? '승인 절차가 반려되었습니다.' : '승인 절차가 대기중입니다.',
      status: 403,
    };
  }

  const allReady = rows.every((r) => r.fileSuccess === 'Y');
  if (!allReady) {
    return { success: false, error: '파일이 준비되지 않았습니다.', status: 404 };
  }

  const zipName = String(first.fileZipName ?? '').trim() || 'download.zip';
  let absPath: string | null = null;
  for (const cand of dataRequestZipCandidates(first.filePath, zipName)) {
    try {
      await fs.access(cand);
      absPath = cand;
      break;
    } catch {
      /* try next */
    }
  }
  if (!absPath) {
    const reason: DataRequestFileUnavailableReason =
      getCachedDataRequestKeep() && fileDatePastKeepRetention(first.fileDate)
        ? 'expired'
        : 'missing';
    return {
      success: false,
      error: dataRequestUnavailableMessage(reason),
      status: 404,
    };
  }

  return { success: true, absPath, fileName: zipName };
}

/**
 * KEEP 보관 기간이 지난 데이터요청 ZIP·폴더만 디스크에서 삭제.
 * DB 요청 이력(file_is_del 등)은 유지 — 목록에 남고 다운로드만 막힘.
 */
export async function purgeExpiredDataRequestFiles(): Promise<{
  purgedGroups: number;
  purgedRows: number;
  errors: string[];
}> {
  const keep = getCachedDataRequestKeep();
  const cutoffMs = dataRequestKeepCutoffMs();
  if (!keep || cutoffMs == null) {
    return { purgedGroups: 0, purgedRows: 0, errors: [] };
  }

  const cutoffStr = formatSeoulDateTime(new Date(cutoffMs));

  const rows = await db
    .select({
      fileGroupKey: dataRequestFile.fileGroupKey,
      filePath: dataRequestFile.filePath,
      fileZipName: dataRequestFile.fileZipName,
      drfKey: dataRequestFile.drfKey,
    })
    .from(dataRequestFile)
    .where(
      and(
        eq(dataRequestFile.fileIsDel, false),
        sql`${dataRequestFile.fileDate} < ${cutoffStr}::timestamp`
      )
    );

  const byGroup = new Map<
    number,
    { filePath: string; fileZipName: string | null; keys: number[] }
  >();
  for (const r of rows) {
    const g = Number(r.fileGroupKey);
    const cur = byGroup.get(g) ?? {
      filePath: String(r.filePath ?? ''),
      fileZipName: r.fileZipName ?? null,
      keys: [],
    };
    cur.keys.push(r.drfKey);
    byGroup.set(g, cur);
  }

  const errors: string[] = [];
  let purgedGroups = 0;
  let purgedRows = 0;

  for (const [fileGroupKey, info] of byGroup) {
    try {
      const rel = info.filePath.trim();
      if (!rel) continue;
      let removed = false;
      for (const root of [dataRequestRootAbs(), dataRequestLegacyRootAbs()]) {
        const dir = path.join(root, rel);
        try {
          await fs.access(dir);
          await fs.rm(dir, { recursive: true, force: true });
          removed = true;
        } catch {
          /* 없거나 실패 — 다음 루트 */
        }
      }
      if (removed) {
        purgedGroups += 1;
        purgedRows += info.keys.length;
      }
    } catch (e) {
      errors.push(
        `group ${fileGroupKey}: ${e instanceof Error ? e.message : String(e)}`
      );
    }
  }

  return { purgedGroups, purgedRows, errors };
}

export type ManagedPathSource = 'fileManager' | 'roadDoc' | 'roadCad' | 'aerial';

async function collectDirFilesRecursive(
  absDir: string,
  prefix = ''
): Promise<ZipFileEntry[]> {
  let entries;
  try {
    entries = await fs.readdir(absDir, { withFileTypes: true });
  } catch {
    return [];
  }
  const out: ZipFileEntry[] = [];
  for (const ent of entries) {
    const name = String(ent.name ?? '');
    if (!name || name === '.' || name === '..') continue;
    const absPath = path.join(absDir, name);
    const entryName = prefix ? `${prefix}/${name}` : name;
    if (ent.isDirectory()) {
      out.push(...(await collectDirFilesRecursive(absPath, entryName)));
      continue;
    }
    if (ent.isFile()) {
      out.push({ absPath, entryName });
    }
  }
  return out;
}

function resolveRoadDocOrCadAbs(
  source: 'roadDoc' | 'roadCad',
  rawName: string
): string | null {
  const base =
    source === 'roadDoc' ? getRoadDocFileDir() : getRoadCadFileDir();
  if (source === 'roadDoc') {
    const baseName = path.basename(rawName.trim());
    if (!baseName || baseName === '.' || baseName === '..') return null;
    const target = path.resolve(base, baseName);
    const rel = path.relative(path.resolve(base), target);
    if (rel.startsWith('..') || path.isAbsolute(rel)) return null;
    return target;
  }
  return resolveSafeRelativeUnderBase(base, rawName);
}

function resolveAerialAbs(rawPath: string): string | null {
  const normalized = rawPath.replace(/\\/g, '/').replace(/^\/+/, '');
  if (!normalized.startsWith('aerial/') || normalized.includes('..')) return null;
  const base = path.resolve(resolveGgnrDataDir());
  const resolved = path.resolve(base, ...normalized.split('/').filter(Boolean));
  const rel = path.relative(base, resolved);
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) return null;
  return resolved;
}

/**
 * 파일관리자·도로대장/CAD·영상(aerial) 등 경로 기반 파일 접수.
 * service-files 첨부(serEng)와 별도. aerial도 첨부파일 종류·레이어명(file_unit) 사용.
 */
export async function submitManagedPathRequest(params: {
  pledgeName?: string;
  userIp?: string;
  tableKorName?: string;
  /** file_layer — aerial 기본 file_unit */
  tableName?: string;
  /** file_layer_key(관리번호) — aerial 예: fu_key */
  layerKey?: string;
  source?: string;
  paths?: string[];
  zipName?: string;
}) {
  const user = await resolveSessionUser();
  if (!user) return { success: false as const, error: 'Unauthorized' };

  const source = String(params.source ?? '').trim() as ManagedPathSource;
  const allowed: ManagedPathSource[] = ['fileManager', 'roadDoc', 'roadCad', 'aerial'];
  if (!allowed.includes(source)) {
    return { success: false as const, error: '유효하지 않은 다운로드 출처입니다.' };
  }

  const paths = Array.isArray(params.paths)
    ? params.paths.map((p) => String(p ?? '').trim()).filter(Boolean)
    : [];
  if (paths.length === 0) {
    return { success: false as const, error: '파일 경로가 필요합니다.' };
  }

  const isRoadDocOrCad = source === 'roadDoc' || source === 'roadCad';
  /** 업무자료는 DB 레이어 없음 — 서약 none·레이어명 열람자료(roadDoc)·관리번호(파일명) */
  const roadDocLayerLabel = '열람자료(roadDoc)';

  const tableName =
    String(params.tableName ?? '').trim() ||
    (source === 'aerial'
      ? 'file_unit'
      : isRoadDocOrCad
        ? roadDocLayerLabel
        : '');
  const layerKey =
    String(params.layerKey ?? '').trim() ||
    (isRoadDocOrCad && paths[0]
      ? path.basename(paths[0].replace(/\\/g, '/'))
      : '') ||
    null;
  const tableKorName =
    String(params.tableKorName ?? '').trim() ||
    (source === 'aerial'
      ? '영상관리'
      : source === 'fileManager'
        ? '파일관리자'
        : isRoadDocOrCad
          ? roadDocLayerLabel
          : '도로대장');

  /** 도로대장 열람은 none. 그 외(영상 등)는 레이어 SHP/엑셀(=첨부) 권한 */
  let auth: LayerDownloadAuthValue = LDA_AUTH_AUTO;
  if (isRoadDocOrCad) {
    auth = LDA_AUTH_NONE;
  } else if (tableName) {
    const authRes = await getLayerDownloadAuth({ tableName });
    auth = authRes.success ? authRes.authType : LDA_AUTH_AUTO;
  }
  const nameErr = assertPledgeUnlessNone(
    user,
    params.pledgeName,
    auth
  );
  if (nameErr) return { success: false as const, error: nameErr };

  const entries: ZipFileEntry[] = [];
  const used = new Set<string>();

  try {
    if (source === 'fileManager') {
      for (const rel of paths) {
        const target = await getFileManagerDownloadTarget({ relativePath: rel });
        if (target.isDirectory) {
          const nested = await collectDirFilesRecursive(
            target.absolutePath,
            path.basename(target.absolutePath)
          );
          for (const f of nested) {
            entries.push({
              absPath: f.absPath,
              entryName: uniqueZipEntryName(f.entryName, used),
            });
          }
        } else {
          entries.push({
            absPath: target.absolutePath,
            entryName: uniqueZipEntryName(target.fileName, used),
          });
        }
      }
    } else if (source === 'roadDoc' || source === 'roadCad') {
      for (const name of paths) {
        const abs = resolveRoadDocOrCadAbs(source, name);
        if (!abs) continue;
        try {
          const st = await fs.stat(abs);
          if (!st.isFile()) continue;
        } catch {
          continue;
        }
        entries.push({
          absPath: abs,
          entryName: uniqueZipEntryName(path.basename(abs), used),
        });
      }
    } else {
      for (const rel of paths) {
        const abs = resolveAerialAbs(rel);
        if (!abs) continue;
        try {
          const st = await fs.stat(abs);
          if (!st.isFile()) continue;
        } catch {
          continue;
        }
        entries.push({
          absPath: abs,
          entryName: uniqueZipEntryName(path.basename(abs), used),
        });
      }
    }
  } catch (e: unknown) {
    return {
      success: false as const,
      error: e instanceof Error ? e.message : '파일 준비 실패',
    };
  }

  if (entries.length === 0) {
    return { success: false as const, error: '다운로드할 파일이 없습니다.' };
  }

  const customZip = String(params.zipName ?? '').trim();
  const packed = await createServiceFileEntriesZipBuffer(
    entries,
    customZip ||
      `${seoulCompactTimestampForZip()}_${tableKorName}${entries.length > 1 ? '' : `_${entries[0]!.entryName}`}.zip`
  );

  const fileType =
    entries.length > 1 || source === 'fileManager' ? 'ZIP' : '첨부파일';

  const saved = await writeZipAndInsert({
    user,
    userIp: normalizeClientIp(params.userIp),
    fileType,
    layers: [
      {
        layer:
          tableName ||
          (entries[0] ? path.basename(entries[0].entryName) : source),
        layerKor: tableKorName,
        layerKey,
      },
    ],
    zipBuffer: packed.zipBuffer,
    zipName: packed.downloadFileName,
    auth,
  });
  if (!saved.success) return saved;
  return {
    success: true as const,
    fileGroupKey: saved.fileGroupKey,
    auth,
    immediateDownload: auth === LDA_AUTH_NONE,
  };
}

/** 레이어 CAD 변환 잡 완료 후 서약 접수 (job 임시파일 → 데이터요청 ZIP) */
export async function submitCadJobRequest(params: {
  pledgeName?: string;
  userIp?: string;
  jobId?: string;
  tableKorName?: string;
}) {
  const user = await resolveSessionUser();
  if (!user) return { success: false as const, error: 'Unauthorized' };

  const jobId = String(params.jobId ?? '').trim();
  if (!jobId) return { success: false as const, error: 'jobId가 필요합니다.' };

  const job = getLayerCadExportJob(jobId);
  if (!job) {
    return { success: false as const, error: 'CAD 작업을 찾을 수 없습니다.' };
  }
  if (job.status === 'pending') {
    return { success: false as const, error: 'CAD 변환이 아직 완료되지 않았습니다.' };
  }
  if (job.status === 'error') {
    return {
      success: false as const,
      error: job.error || 'CAD 변환에 실패했습니다.',
    };
  }

  const included = (job.included ?? [])
    .map((t) => String(t ?? '').trim())
    .filter(Boolean);
  const auth = await resolveStrictestAuthForTables({
    tables: included.map((tableName) => ({ tableName })),
  });
  const nameErr = assertPledgeUnlessNone(user, params.pledgeName, auth);
  if (nameErr) return { success: false as const, error: nameErr };

  const fileName = String(job.fileName ?? '').trim() || `layers.${job.format ?? 'dxf'}`;
  const tableKorName =
    String(params.tableKorName ?? '').trim() ||
    fileName.replace(/\.(dxf|dwg)$/i, '') ||
    '레이어 CAD';

  try {
    const st = await fs.stat(job.filePath);
    if (!st.isFile()) {
      return { success: false as const, error: 'CAD 파일이 없습니다.' };
    }
  } catch {
    return { success: false as const, error: 'CAD 파일을 찾을 수 없습니다.' };
  }

  try {
    for (const tableName of included) {
      try {
        await recordLayerDownloadLog({
          tableName,
          format: job.format === 'dwg' ? 'DWG' : 'DXF',
        });
      } catch (e) {
        console.warn('[submitCadJobRequest] data_log', e instanceof Error ? e.message : e);
      }
    }

    const packed = await createServiceFileEntriesZipBuffer(
      [{ absPath: job.filePath, entryName: fileName }],
      `${seoulCompactTimestampForZip()}_${fileName}.zip`
    );
    const saved = await writeZipAndInsert({
      user,
      userIp: normalizeClientIp(params.userIp),
      fileType: 'ZIP',
      layers: [{ layer: fileName, layerKor: tableKorName }],
      zipBuffer: packed.zipBuffer,
      zipName: packed.downloadFileName,
      auth,
    });
    await cleanupLayerCadExportJob(jobId);
    if (!saved.success) return saved;
    return {
      success: true as const,
      fileGroupKey: saved.fileGroupKey,
      auth,
      immediateDownload: auth === LDA_AUTH_NONE,
    };
  } catch (e: unknown) {
    return {
      success: false as const,
      error: e instanceof Error ? e.message : 'CAD 접수 실패',
    };
  }
}
