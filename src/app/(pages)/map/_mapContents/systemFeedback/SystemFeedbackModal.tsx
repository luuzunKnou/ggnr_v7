'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useSession } from 'next-auth/react';
import { useSearchParams } from 'next/navigation';
import {
  ChevronLeft,
  ChevronRight,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  X,
} from 'lucide-react';
import { call } from '@/lib/api';
import { appFetch, getBasePath } from '@/lib/basePath';
import { isSuperUser } from '@/lib/auth/superUser';
import { getOpenedKeyForSerEng } from '@/lib/mapServiceOpened';
import { SER_FILE_ENG } from '@/lib/serviceFileDataSerEng';
import { cn } from '@/lib/utils';
import { MapFloatingPanel } from '@/app/(pages)/map/_mapComponents/MapFloatingPanel';
import { serviceFileDataDownloadUrl } from '@/app/(pages)/map/_mapComponents/standard/useServiceFileData';
import {
  submitSystemFeedbackToGnms,
  type GnmsSystemFeedbackFile,
} from '@/lib/gnmsSystemFeedbackBrowser';
import {
  SF_LABEL_DATA_INCONVENIENCE,
  SF_TYPE_DATA_INCONVENIENCE_REQUEST,
  SF_TYPE_SYSTEM_FEEDBACK,
  resolveSystemFeedbackType,
} from '@/lib/systemFeedbackTypes';
import { VillagePatrolSuggestInput } from '@/app/(pages)/map/_mapContents/safty/villagePatrol/VillagePatrolSuggestInput';
import { SystemFeedbackAttachments } from './SystemFeedbackAttachments';
import { SystemFeedbackEditor } from './SystemFeedbackEditor';

const PAGE_SIZE = 10;
const FILE_LAYER = 'system_feedback';
const EDITOR_SUB = 'editor';
/** FMS·우클릭 복사 토스트와 동일 */
const TOAST_AUTO_HIDE_MS = 2000;
const PANEL_HEIGHT_MAX = 600;
const PANEL_WIDTH_NARROW = 560;
const PANEL_WIDTH_WIDE = 980;

/** 뷰포트 기준 패널 중앙 top/left */
function centerPanelPosition(listPanelOpen: boolean): { top: number; left: number } {
  const w = listPanelOpen ? PANEL_WIDTH_WIDE : PANEL_WIDTH_NARROW;
  const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 800;
  const h = Math.min(PANEL_HEIGHT_MAX, Math.max(200, vh - 48));
  return {
    top: Math.max(24, Math.round((vh - h) / 2)),
    left: Math.max(24, Math.round((vw - w) / 2)),
  };
}

type ServiceOpt = { ser_eng: string; ser_kor: string };
type ListItem = {
  sfKey: number;
  usrId: string;
  usrName: string;
  systemKey: string | null;
  serviceEng: string | null;
  serviceKor: string | null;
  type?: string | null;
  status: string;
  gnmsSent: boolean;
  gnmsSentAt: string | null;
  gnmsError: string | null;
  sfCreateDate: string | null;
  dateLabel: string;
  preview: string;
};

type Detail = ListItem & { contentHtml: string | null };

type Props = {
  open: boolean;
  onClose: () => void;
};

/** call → { success, data: serviceReturn } 이고 serviceReturn 이 { ok, data } 인 경우 */
function unwrapServiceData<T>(res: unknown): T | null {
  const outer = (res as { data?: unknown } | null)?.data ?? res;
  if (outer && typeof outer === 'object' && 'data' in (outer as object)) {
    return ((outer as { data: T }).data ?? null) as T | null;
  }
  return (outer as T) ?? null;
}

async function listServiceFileNames(sfKey: number, subfolder?: string): Promise<string[]> {
  const qs = new URLSearchParams({
    serEng: SER_FILE_ENG.systemFeedback,
    layer: FILE_LAYER,
    key: String(sfKey),
    meta: '0',
  });
  if (subfolder) qs.set('subfolder', subfolder);
  const res = await appFetch(`/api/service-files?${qs.toString()}`, { credentials: 'include' });
  if (!res.ok) return [];
  const data = (await res.json().catch(() => ({}))) as { files?: { name?: string }[] };
  return Array.isArray(data.files)
    ? data.files.map((f) => String(f.name ?? '').trim()).filter(Boolean)
    : [];
}

/** 재전송용 — 저장된 첨부·에디터 이미지를 Blob으로 수집 */
async function collectGnmsFilesForResend(sfKey: number): Promise<GnmsSystemFeedbackFile[]> {
  const out: GnmsSystemFeedbackFile[] = [];
  const attachNames = await listServiceFileNames(sfKey);
  for (const name of attachNames) {
    const url = serviceFileDataDownloadUrl(SER_FILE_ENG.systemFeedback, FILE_LAYER, sfKey, name);
    const r = await appFetch(url, { credentials: 'include' });
    if (!r.ok) continue;
    out.push({ fieldName: 'attachments', file: await r.blob(), fileName: name });
  }
  const editorNames = await listServiceFileNames(sfKey, EDITOR_SUB);
  for (const name of editorNames) {
    const url = serviceFileDataDownloadUrl(SER_FILE_ENG.systemFeedback, FILE_LAYER, sfKey, name, {
      subfolder: EDITOR_SUB,
    });
    const r = await appFetch(url, { credentials: 'include' });
    if (!r.ok) continue;
    out.push({ fieldName: 'editorImages', file: await r.blob(), fileName: name });
  }
  return out;
}

function shortDateLabel(item: ListItem): string {
  const raw = item.sfCreateDate || item.dateLabel || '';
  const m = String(raw).match(/^(\d{4}-\d{2}-\d{2})/);
  return m?.[1] ?? (item.dateLabel || '-');
}

export function SystemFeedbackModal({ open, onClose }: Props) {
  const { data: session } = useSession();
  const searchParams = useSearchParams();
  const systemKey = String(searchParams.get('system') ?? '').trim();
  const openedToken = String(searchParams.get('opened') ?? '').trim();

  const usrId = String(session?.user?.id ?? '').trim();
  const usrName = String(session?.user?.name ?? '').trim() || usrId || '사용자';
  const superUser = isSuperUser(usrId);

  const [serviceOpts, setServiceOpts] = useState<ServiceOpt[]>([]);
  /** 기능 표시·입력값(목록 선택 또는 자유 입력) */
  const [serviceLabel, setServiceLabel] = useState('');
  const [sfKey, setSfKey] = useState<number | null>(null);
  const [contentHtml, setContentHtml] = useState('');
  const [mode, setMode] = useState<'create' | 'view'>('create');
  const [list, setList] = useState<ListItem[]>([]);
  const [listTotal, setListTotal] = useState(0);
  const [listLoading, setListLoading] = useState(false);
  const [listPage, setListPage] = useState(1);
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [keyword, setKeyword] = useState('');
  const [draftLoading, setDraftLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [resending, setResending] = useState(false);
  const [listPanelOpen, setListPanelOpen] = useState(true);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [viewDetail, setViewDetail] = useState<Detail | null>(null);

  const attachmentFilesRef = useRef<File[]>([]);
  const editorImageFilesRef = useRef<{ file: File; url: string }[]>([]);
  const draftKeyRef = useRef<number | null>(null);

  useEffect(() => {
    if (!toastMsg) return;
    const t = window.setTimeout(() => setToastMsg(null), TOAST_AUTO_HIDE_MS);
    return () => window.clearTimeout(t);
  }, [toastMsg]);

  const serviceKorOptions = useMemo(() => {
    const kors = serviceOpts.map((s) => s.ser_kor).filter(Boolean);
    return [
      SF_LABEL_DATA_INCONVENIENCE,
      ...kors.filter((k) => k !== SF_LABEL_DATA_INCONVENIENCE),
    ];
  }, [serviceOpts]);

  const resolvedService = useMemo(() => {
    const label = serviceLabel.trim();
    if (!label) {
      return {
        serviceEng: null as string | null,
        serviceKor: '선택 없음',
        type: SF_TYPE_SYSTEM_FEEDBACK,
      };
    }
    if (label === SF_LABEL_DATA_INCONVENIENCE) {
      return {
        serviceEng: null as string | null,
        serviceKor: SF_LABEL_DATA_INCONVENIENCE,
        type: SF_TYPE_DATA_INCONVENIENCE_REQUEST,
      };
    }
    const byKor = serviceOpts.find((s) => s.ser_kor === label);
    if (byKor) {
      return {
        serviceEng: byKor.ser_eng,
        serviceKor: byKor.ser_kor,
        type: SF_TYPE_SYSTEM_FEEDBACK,
      };
    }
    const byEng = serviceOpts.find((s) => s.ser_eng === label);
    if (byEng) {
      return {
        serviceEng: byEng.ser_eng,
        serviceKor: byEng.ser_kor,
        type: SF_TYPE_SYSTEM_FEEDBACK,
      };
    }
    return {
      serviceEng: null as string | null,
      serviceKor: label,
      type: resolveSystemFeedbackType(label),
    };
  }, [serviceLabel, serviceOpts]);

  const defaultServiceLabel = useMemo(() => {
    if (!openedToken || !serviceOpts.length) return '';
    const match = serviceOpts.find((s) => getOpenedKeyForSerEng(s.ser_eng) === openedToken);
    return match?.ser_kor ?? '';
  }, [openedToken, serviceOpts]);

  const loadServices = useCallback(async () => {
    try {
      const [serRes, sysRes] = await Promise.all([
        call('', 'POST', { service: 'configService', action: 'getServiceList', params: {} }),
        call('', 'POST', { service: 'configService', action: 'getSystemList', params: {} }),
      ]);
      const serData = serRes?.data ?? serRes;
      const ser = Array.isArray(serData?.ser) ? serData.ser : [];
      const map = new Map<string, ServiceOpt>();
      for (const s of ser) {
        const eng = String(s.ser_eng ?? '').trim();
        const kor = String(s.ser_kor ?? '').trim() || eng;
        if (eng) map.set(eng, { ser_eng: eng, ser_kor: kor });
      }
      const sysData = sysRes?.data ?? sysRes;
      const systems = Array.isArray(sysData?.systems) ? sysData.systems : [];
      const current = systems.find(
        (s: { sys_key?: string }) => String(s.sys_key ?? '').trim() === systemKey
      );
      const engs: string[] = Array.isArray(current?.serviceList)
        ? current.serviceList.map((k: string) => String(k).trim()).filter(Boolean)
        : [];
      const opts = engs.map((eng) => map.get(eng) ?? { ser_eng: eng, ser_kor: eng });
      setServiceOpts(opts);
    } catch {
      setServiceOpts([]);
    }
  }, [systemKey]);

  const loadList = useCallback(async () => {
    setListLoading(true);
    try {
      const res = await call('', 'POST', {
        service: 'systemFeedbackService',
        action: 'list',
        params: {
          limit: PAGE_SIZE,
          offset: (listPage - 1) * PAGE_SIZE,
          dateFrom: dateFrom || undefined,
          dateTo: dateTo || undefined,
          q: keyword.trim() || undefined,
        },
      });
      const data = unwrapServiceData<{ items?: ListItem[]; total?: number }>(res);
      setList(Array.isArray(data?.items) ? data.items : []);
      setListTotal(Number(data?.total ?? 0));
    } catch {
      setList([]);
      setListTotal(0);
    } finally {
      setListLoading(false);
    }
  }, [listPage, dateFrom, dateTo, keyword]);

  const pageCount = Math.max(1, Math.ceil(listTotal / PAGE_SIZE) || 1);
  const safePage = Math.min(listPage, pageCount);
  const listFrom = listTotal === 0 ? 0 : (safePage - 1) * PAGE_SIZE + 1;
  const listTo = Math.min(safePage * PAGE_SIZE, listTotal);
  const hasNextPage = safePage * PAGE_SIZE < listTotal;
  const showResend =
    mode === 'view' && viewDetail != null && !viewDetail.gnmsSent;

  const startNewDraft = useCallback(async (opts?: { preserveToast?: boolean }) => {
    setDraftLoading(true);
    if (!opts?.preserveToast) setToastMsg(null);
    setMode('create');
    setViewDetail(null);
    setContentHtml('');
    attachmentFilesRef.current = [];
    editorImageFilesRef.current = [];
    try {
      if (draftKeyRef.current) {
        await call('', 'POST', {
          service: 'systemFeedbackService',
          action: 'discardDraft',
          params: { sfKey: draftKeyRef.current },
        }).catch(() => {});
        draftKeyRef.current = null;
      }
      const draftLabel = defaultServiceLabel;
      const draftResolved = (() => {
        const label = draftLabel.trim();
        if (!label) {
          return {
            serviceEng: null as string | null,
            serviceKor: '선택 없음',
            type: SF_TYPE_SYSTEM_FEEDBACK,
          };
        }
        if (label === SF_LABEL_DATA_INCONVENIENCE) {
          return {
            serviceEng: null as string | null,
            serviceKor: SF_LABEL_DATA_INCONVENIENCE,
            type: SF_TYPE_DATA_INCONVENIENCE_REQUEST,
          };
        }
        const byKor = serviceOpts.find((s) => s.ser_kor === label);
        if (byKor) {
          return {
            serviceEng: byKor.ser_eng,
            serviceKor: byKor.ser_kor,
            type: SF_TYPE_SYSTEM_FEEDBACK,
          };
        }
        return {
          serviceEng: null as string | null,
          serviceKor: label,
          type: resolveSystemFeedbackType(label),
        };
      })();
      const res = await call('', 'POST', {
        service: 'systemFeedbackService',
        action: 'createDraft',
        params: {
          usrName,
          systemKey: systemKey || null,
          serviceEng: draftResolved.serviceEng,
          serviceKor: draftResolved.serviceKor,
          type: draftResolved.type,
        },
      });
      const data = unwrapServiceData<Detail>(res);
      const key = Number(data?.sfKey ?? 0);
      if (!key) throw new Error('초안 생성 실패');
      setSfKey(key);
      draftKeyRef.current = key;
      setServiceLabel(draftLabel);
    } catch (e) {
      setSfKey(null);
      const msg =
        e instanceof Error
          ? e.message
          : typeof e === 'object' && e && 'error' in e
            ? String((e as { error: unknown }).error)
            : '초안 생성 실패';
      setToastMsg(msg);
    } finally {
      setDraftLoading(false);
    }
  }, [usrName, systemKey, defaultServiceLabel, serviceOpts]);

  useEffect(() => {
    if (!open) return;
    void loadServices();
  }, [open, loadServices]);

  useEffect(() => {
    if (!open) return;
    setListPage(1);
    setDateFrom('');
    setDateTo('');
    setKeyword('');
  }, [open]);

  useEffect(() => {
    if (!open) return;
    void loadList();
  }, [open, loadList]);

  useEffect(() => {
    setListPage(1);
  }, [dateFrom, dateTo, keyword]);

  useEffect(() => {
    if (listPage > pageCount) setListPage(pageCount);
  }, [listPage, pageCount]);

  useEffect(() => {
    if (!open) return;
    void startNewDraft();
    return () => {
      const key = draftKeyRef.current;
      if (key) {
        draftKeyRef.current = null;
        void call('', 'POST', {
          service: 'systemFeedbackService',
          action: 'discardDraft',
          params: { sfKey: key },
        }).catch(() => {});
      }
    };
    // 모달 열릴 때만 초안
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const handleClose = () => {
    onClose();
  };

  const openDetail = async (item: ListItem) => {
    setMode('view');
    setToastMsg(null);
    try {
      const res = await call('', 'POST', {
        service: 'systemFeedbackService',
        action: 'get',
        params: { sfKey: item.sfKey },
      });
      const data = unwrapServiceData<Detail>(res);
      if (!data) throw new Error('조회 실패');
      setViewDetail(data);
      setSfKey(data.sfKey);
      setContentHtml(data.contentHtml ?? '');
      const kor = String(data.serviceKor ?? '').trim();
      setServiceLabel(kor && kor !== '선택 없음' ? kor : String(data.serviceEng ?? '').trim());
    } catch (e) {
      setToastMsg(e instanceof Error ? e.message : '조회 실패');
    }
  };

  const handleListRowClick = (item: ListItem) => {
    if (mode === 'view' && viewDetail?.sfKey === item.sfKey) {
      void startNewDraft();
      return;
    }
    void openDetail(item);
  };

  const handleToggleListPanel = () => {
    if (listPanelOpen) {
      setListPanelOpen(false);
      void startNewDraft();
      return;
    }
    setListPanelOpen(true);
  };

  const loadSystemIdentity = async () => {
    let systemName = '';
    let systemKorName = '';
    try {
      const idRes = await call('', 'POST', {
        service: 'configService',
        action: 'getSystemIdentity',
        params: {},
      });
      const identity = ((idRes as { data?: { systemName?: string; systemKorName?: string } })
        ?.data ?? idRes) as { systemName?: string; systemKorName?: string };
      systemName = String(identity?.systemName ?? '').trim();
      systemKorName = String(identity?.systemKorName ?? '').trim();
    } catch {
      /* GNMS 파라미터만 */
    }
    return { systemName, systemKorName };
  };

  const handleSubmit = async () => {
    if (sfKey == null || mode !== 'create') return;
    const html = contentHtml.trim();
    if (!html || html === '<p></p>') {
      setToastMsg('내용을 입력하세요.');
      return;
    }
    setSubmitting(true);
    setToastMsg(null);
    try {
      const res = await call('', 'POST', {
        service: 'systemFeedbackService',
        action: 'submit',
        params: {
          sfKey,
          usrName,
          systemKey: systemKey || null,
          serviceEng: resolvedService.serviceEng,
          serviceKor: resolvedService.serviceKor,
          type: resolvedService.type,
          contentHtml: html,
        },
      });
      const data = unwrapServiceData<Detail>(res);
      if (!data?.sfKey) throw new Error('제출 실패');
      draftKeyRef.current = null;

      const files: GnmsSystemFeedbackFile[] = [];
      for (const f of attachmentFilesRef.current) {
        files.push({ fieldName: 'attachments', file: f, fileName: f.name });
      }
      for (const { file } of editorImageFilesRef.current) {
        files.push({ fieldName: 'editorImages', file, fileName: file.name });
      }

      const project = getBasePath().replace(/^\/+|\/+$/g, '') || undefined;
      const { systemName, systemKorName } = await loadSystemIdentity();
      const submitType =
        String(data.type ?? '').trim() ||
        resolvedService.type ||
        resolveSystemFeedbackType(data.serviceKor);

      let outcomeOk = true;
      try {
        await submitSystemFeedbackToGnms({
          payload: {
            sfKey: data.sfKey,
            usrId,
            usrName,
            systemKey: data.systemKey,
            serviceEng: data.serviceEng,
            serviceKor: data.serviceKor,
            type: submitType,
            contentHtml: data.contentHtml ?? html,
            systemName,
            systemKorName,
            project,
            createdAt: data.sfCreateDate,
          },
          files,
        });
        await call('', 'POST', {
          service: 'systemFeedbackService',
          action: 'markGnmsResult',
          params: { sfKey: data.sfKey, sent: true },
        });
      } catch (gnmsErr) {
        const msg = gnmsErr instanceof Error ? gnmsErr.message : 'GNMS 전송 실패';
        await call('', 'POST', {
          service: 'systemFeedbackService',
          action: 'markGnmsResult',
          params: { sfKey: data.sfKey, sent: false, error: msg },
        });
        outcomeOk = false;
      }

      attachmentFilesRef.current = [];
      editorImageFilesRef.current = [];
      await loadList();
      await startNewDraft({ preserveToast: true });
      setToastMsg(outcomeOk ? '제출 완료' : '제출 실패. 관리자에게 문의하세요');
    } catch {
      setToastMsg('제출 실패. 관리자에게 문의하세요');
    } finally {
      setSubmitting(false);
    }
  };

  const handleResend = async () => {
    if (!viewDetail || viewDetail.gnmsSent) return;
    setResending(true);
    setToastMsg(null);
    try {
      const files = await collectGnmsFilesForResend(viewDetail.sfKey);
      const project = getBasePath().replace(/^\/+|\/+$/g, '') || undefined;
      const { systemName, systemKorName } = await loadSystemIdentity();
      await submitSystemFeedbackToGnms({
        payload: {
          sfKey: viewDetail.sfKey,
          usrId: viewDetail.usrId || usrId,
          usrName: viewDetail.usrName || usrName,
          systemKey: viewDetail.systemKey,
          serviceEng: viewDetail.serviceEng,
          serviceKor: viewDetail.serviceKor,
          type:
            String(viewDetail.type ?? '').trim() ||
            resolveSystemFeedbackType(viewDetail.serviceKor),
          contentHtml: viewDetail.contentHtml ?? '',
          systemName,
          systemKorName,
          project,
          createdAt: viewDetail.sfCreateDate,
        },
        files,
      });
      const markRes = await call('', 'POST', {
        service: 'systemFeedbackService',
        action: 'markGnmsResult',
        params: { sfKey: viewDetail.sfKey, sent: true },
      });
      const marked = unwrapServiceData<Detail>(markRes);
      if (marked) setViewDetail(marked);
      else setViewDetail((prev) => (prev ? { ...prev, gnmsSent: true, gnmsError: null } : prev));
      setToastMsg('GNMS 재전송 완료');
      await loadList();
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'GNMS 재전송 실패';
      await call('', 'POST', {
        service: 'systemFeedbackService',
        action: 'markGnmsResult',
        params: { sfKey: viewDetail.sfKey, sent: false, error: msg },
      }).catch(() => {});
      setToastMsg(`재전송 실패: ${msg}`);
      await loadList();
    } finally {
      setResending(false);
    }
  };

  if (!open) return null;

  const panelPosition = centerPanelPosition(listPanelOpen);

  const toastPortal =
    toastMsg != null && typeof document !== 'undefined'
      ? createPortal(
          <div className="pointer-events-none fixed inset-0 z-[200] flex items-center justify-center px-3">
            <div
              className="pointer-events-none inline-block max-w-[min(420px,calc(100vw-2rem))] px-4 py-2 text-sm text-white shadow-md"
              style={{ backgroundColor: '#5191e4', borderRadius: 3 }}
              role="status"
            >
              {toastMsg}
            </div>
          </div>,
          document.body
        )
      : null;

  return (
    <>
      {toastPortal}
      <MapFloatingPanel
        viewport
        zLayer="viewportFloating"
        variant="mapFloat"
        width={listPanelOpen ? `${PANEL_WIDTH_WIDE}px` : `${PANEL_WIDTH_NARROW}px`}
        maxHeight={`min(${PANEL_HEIGHT_MAX}px, calc(100vh - 48px))`}
        style={{ height: `min(${PANEL_HEIGHT_MAX}px, calc(100vh - 48px))` }}
        className="!bg-white !opacity-100 dark:!bg-background"
        defaultPosition={panelPosition}
        headerClassName="border-b border-slate-200 dark:border-white/10"
        header={
          <div className="flex w-full items-center justify-between gap-2">
            <span className="standard-map-float-header-title">시스템 불편신고</span>
            <button
              type="button"
              title="닫기"
              className="standard-map-float-header-close"
              onClick={handleClose}
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        }
      >
      <div className="flex min-h-0 flex-1 gap-0 overflow-hidden bg-white dark:bg-background">
        {/* 좌: 목록 */}
        <div
          className={cn(
            'flex min-h-0 min-w-0 flex-col bg-white dark:bg-background',
            listPanelOpen ? 'flex-[2] border-r border-border' : 'hidden w-0 overflow-hidden'
          )}
          aria-hidden={!listPanelOpen}
        >
          <div className="flex h-8 shrink-0 items-center justify-between gap-2 border-b border-border bg-slate-100 px-2.5 dark:bg-white/10">
            <p className="text-xs font-medium text-foreground">
              {superUser ? '전체 신고 목록' : '내 신고 목록'}
            </p>
            <button
              type="button"
              title="새로고침"
              className="inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded text-muted-foreground hover:bg-muted/50 hover:text-foreground"
              onClick={() => void loadList()}
            >
              <RefreshCw className={cn('h-3.5 w-3.5', listLoading && 'animate-spin')} />
            </button>
          </div>

          <div className="flex shrink-0 flex-col gap-1.5 border-b border-border px-2.5 py-2">
            <div className="flex min-w-0 items-center gap-1.5">
              <span className="shrink-0 text-xs font-medium text-muted-foreground">날짜</span>
              <input
                type="date"
                value={dateFrom}
                onChange={(e) => setDateFrom(e.target.value)}
                title="시작일"
                className="h-7 min-w-0 flex-1 rounded border border-border bg-background px-1.5 text-xs text-foreground outline-none scheme-light dark:scheme-dark"
              />
              <span className="shrink-0 text-xs text-muted-foreground">~</span>
              <input
                type="date"
                value={dateTo}
                onChange={(e) => setDateTo(e.target.value)}
                title="종료일"
                className="h-7 min-w-0 flex-1 rounded border border-border bg-background px-1.5 text-xs text-foreground outline-none scheme-light dark:scheme-dark"
              />
            </div>
            <div className="standard-search-wrap">
              <Search className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden />
              <input
                type="search"
                value={keyword}
                onChange={(e) => setKeyword(e.target.value)}
                placeholder="통합검색"
                title="통합검색"
                className="h-7 w-full rounded border border-border bg-background py-1 pl-7 pr-2 text-xs text-foreground outline-none focus:border-border focus:ring-1 focus:ring-ring"
              />
            </div>
          </div>

          <div className="standard-list-body">
            <div className="standard-list-scroll">
              <table className="standard-list-table text-xs">
                <colgroup>
                  <col className="w-[22%]" />
                  <col />
                  <col className="w-[22%]" />
                  <col className="w-[18%]" />
                </colgroup>
                <thead className="standard-table-thead">
                  <tr>
                    <th className="standard-table-th standard-table-th-left">기능</th>
                    <th className="standard-table-th standard-table-th-left">내용</th>
                    <th className="standard-table-th standard-table-th-left">작성일</th>
                    <th className="standard-table-th standard-table-th-center">전송상태</th>
                  </tr>
                </thead>
                <tbody>
                  {listLoading && list.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="standard-table-loading-cell text-xs">
                        불러오는 중…
                      </td>
                    </tr>
                  ) : list.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="standard-table-empty">
                        제출된 신고가 없습니다.
                      </td>
                    </tr>
                  ) : (
                    list.map((item) => {
                      const active = mode === 'view' && viewDetail?.sfKey === item.sfKey;
                      return (
                        <tr
                          key={item.sfKey}
                          title={item.preview}
                          className={cn(
                            'standard-list-row',
                            active && 'standard-list-row-selected'
                          )}
                          onClick={() => handleListRowClick(item)}
                        >
                          <td className="standard-table-td-compact font-medium text-foreground">
                            {item.serviceKor || '선택 없음'}
                          </td>
                          <td className="standard-table-td-compact text-muted-foreground">
                            {item.preview}
                          </td>
                          <td className="standard-table-td-compact tabular-nums text-muted-foreground">
                            {shortDateLabel(item)}
                          </td>
                          <td className="standard-table-td-compact text-center">
                            <span
                              className={cn(
                                'text-xs font-medium',
                                item.gnmsSent ? 'text-emerald-600' : 'text-amber-600'
                              )}
                            >
                              {item.gnmsSent ? '성공' : '전송오류'}
                            </span>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>

            <div className="standard-list-footer flex min-w-0 items-center justify-between gap-1 text-xs">
              <span className="min-w-0 truncate tabular-nums">
                {listTotal === 0
                  ? '0건'
                  : `${listFrom}–${listTo} / ${listTotal.toLocaleString()}건`}
              </span>
              <div className="flex shrink-0 items-center gap-1">
                <button
                  type="button"
                  title="이전"
                  disabled={safePage <= 1 || listLoading}
                  className="inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded border border-border bg-background text-foreground hover:bg-muted/50 disabled:cursor-not-allowed disabled:opacity-40"
                  onClick={() => setListPage((p) => Math.max(1, p - 1))}
                >
                  <ChevronLeft className="h-3.5 w-3.5" />
                </button>
                <span className="px-0.5 text-xs text-muted-foreground">{safePage}페이지</span>
                <button
                  type="button"
                  title="다음"
                  disabled={!hasNextPage || listLoading}
                  className="inline-flex h-6 w-6 cursor-pointer items-center justify-center rounded border border-border bg-background text-foreground hover:bg-muted/50 disabled:cursor-not-allowed disabled:opacity-40"
                  onClick={() => setListPage((p) => p + 1)}
                >
                  <ChevronRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            <div className="flex shrink-0 items-center justify-end gap-2 border-t border-border bg-slate-50 px-3 py-2 dark:bg-white/5">
              {showResend ? (
                <button
                  type="button"
                  title="재전송"
                  disabled={resending}
                  className="inline-flex h-7 cursor-pointer items-center gap-1 rounded border border-amber-600 bg-amber-600 px-2.5 text-xs font-medium text-white hover:bg-amber-600/90 disabled:opacity-50"
                  onClick={() => void handleResend()}
                >
                  {resending ? <Loader2 className="h-3 w-3 animate-spin" /> : null}
                  재전송
                </button>
              ) : null}
              <button
                type="button"
                title="새 신고"
                className="inline-flex h-7 cursor-pointer items-center gap-1 rounded border border-primary bg-primary px-2.5 text-xs font-medium text-white hover:bg-primary/90"
                onClick={() => void startNewDraft()}
              >
                <Plus className="h-3 w-3" />
                새 신고
              </button>
            </div>
          </div>
        </div>

        {/* 우: 작성/상세 */}
        <div
          className={cn(
            'flex min-h-0 min-w-0 flex-col bg-white dark:bg-background',
            listPanelOpen ? 'flex-[3]' : 'flex-1'
          )}
        >
          <div className="flex h-8 shrink-0 items-center justify-between gap-2 border-b border-border bg-slate-100 px-2.5 dark:bg-white/10">
            <p className="text-xs font-medium text-foreground">작성 내용</p>
            <button
              type="button"
              title="신고 목록"
              aria-pressed={listPanelOpen}
              className={cn(
                'inline-flex h-6 cursor-pointer items-center rounded border px-2 text-[11px] font-medium transition-colors',
                listPanelOpen
                  ? 'border-primary bg-primary text-white hover:bg-primary/90'
                  : 'border-border bg-background text-foreground hover:bg-muted/50'
              )}
              onClick={handleToggleListPanel}
            >
              신고 목록
            </button>
          </div>

          <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-hidden px-3 py-2.5">
            <div className="flex shrink-0 gap-2">
              <label className="min-w-0 flex-1 space-y-1">
                <span className="text-xs font-medium text-muted-foreground">기능</span>
                {mode === 'view' || draftLoading ? (
                  <input
                    type="text"
                    value={serviceLabel || '선택 없음'}
                    disabled
                    title="기능"
                    className="h-8 w-full rounded border border-input bg-white px-2 text-xs text-foreground disabled:cursor-not-allowed disabled:bg-slate-50 disabled:opacity-70 dark:bg-background dark:disabled:bg-muted/40"
                  />
                ) : (
                  <VillagePatrolSuggestInput
                    value={serviceLabel}
                    onChange={setServiceLabel}
                    options={serviceKorOptions}
                    placeholder="기능 입력 또는 선택"
                    aria-label="기능"
                    className="h-8 w-full rounded border border-input bg-white px-2 text-xs text-foreground outline-none focus-visible:ring-1 focus-visible:ring-ring dark:bg-background"
                  />
                )}
              </label>

              <label className="w-[36%] shrink-0 space-y-1">
                <span className="text-xs font-medium text-muted-foreground">작성자</span>
                <input
                  type="text"
                  value={mode === 'view' ? viewDetail?.usrName ?? usrName : usrName}
                  disabled
                  title="작성자"
                  className="h-8 w-full rounded border border-input bg-white px-2 text-xs text-foreground disabled:cursor-not-allowed disabled:bg-slate-50 dark:bg-background dark:disabled:bg-muted/40"
                />
              </label>
            </div>

            <div className="flex min-h-0 flex-1 flex-col gap-1">
              <span className="shrink-0 text-xs font-medium text-muted-foreground">내용</span>
              {draftLoading ? (
                <div className="flex min-h-0 flex-1 items-center gap-2 rounded border border-border px-3 text-xs text-muted-foreground">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  초안 준비 중…
                </div>
              ) : (
                <SystemFeedbackEditor
                  key={mode === 'view' ? `view-${sfKey}` : `create-${sfKey}`}
                  className="min-h-0 flex-1"
                  sfKey={mode === 'create' ? sfKey : null}
                  contentHtml={contentHtml}
                  onChange={setContentHtml}
                  readOnly={mode === 'view'}
                  onEditorImageFile={(file, url) => {
                    editorImageFilesRef.current = [
                      ...editorImageFilesRef.current.filter((x) => x.url !== url),
                      { file, url },
                    ];
                  }}
                />
              )}
            </div>

            <SystemFeedbackAttachments
              sfKey={sfKey}
              canEdit={mode === 'create'}
              onLocalFiles={(files) => {
                const next = [...attachmentFilesRef.current];
                for (const file of files) {
                  const i = next.findIndex((f) => f.name === file.name);
                  if (i >= 0) next[i] = file;
                  else next.push(file);
                }
                attachmentFilesRef.current = next;
              }}
            />
          </div>

          {mode === 'create' ? (
            <div className="flex shrink-0 items-center justify-end gap-2 border-t border-border bg-slate-50 px-3 py-2 dark:bg-white/5">
              <button
                type="button"
                title="제출"
                disabled={submitting || draftLoading || sfKey == null}
                className="inline-flex h-7 cursor-pointer items-center gap-1 rounded border border-primary bg-primary px-2.5 text-xs font-medium text-white hover:bg-primary/90 disabled:opacity-50"
                onClick={() => void handleSubmit()}
              >
                {submitting ? <Loader2 className="h-3 w-3 animate-spin" /> : null}
                제출
              </button>
            </div>
          ) : null}
        </div>
      </div>
      </MapFloatingPanel>
    </>
  );
}
