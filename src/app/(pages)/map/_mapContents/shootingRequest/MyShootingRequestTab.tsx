'use client';

import { useEffect, useMemo, useSyncExternalStore } from 'react';
import { cn } from '@/lib/utils';
import { REQUEST_STATUS_LABEL, type RequestStatus } from './shootingRequestMockData';
import {
  getDismissedShootingIds,
  subscribeShootingInbox,
} from './shootingInboxArchive';
import {
  getShootingRequests,
  refreshShootingRequests,
  subscribeShootingRequests,
} from './shootingRequestMockStore';

type Props = {
  open: boolean;
  onSelectRequest: (id: string) => void;
  /** open: 진행 중 · past: 등록완료(지난 알림) */
  list?: 'open' | 'past';
};

/** 내 정보 알림 — 등록완료(끝난 건)는 빼 둔다 */
function isOpenInboxRequest(status: RequestStatus) {
  return status !== 'registered';
}

function StatusBadge({ status }: { status: RequestStatus }) {
  const tone =
    status === 'approved' || status === 'registering'
      ? 'bg-emerald-50 text-emerald-700 ring-1 ring-inset ring-emerald-200'
      : status === 'registered'
        ? 'bg-[#f0f0f0] text-[#8a8a8a] ring-1 ring-inset ring-[#e3e3e3]'
        : status === 'rejected'
          ? 'bg-[rgba(255,204,211,0.46)] text-[#c70036]'
          : 'bg-[rgba(254,230,133,0.46)] text-[#973c00] ring-1 ring-inset ring-amber-200';
  const label = REQUEST_STATUS_LABEL[status];
  return (
    <span
      className={cn(
        'inline-flex items-center rounded-[10px] px-1.5 py-0.5 text-[9px] font-normal',
        tone
      )}
    >
      {label}
    </span>
  );
}

/** 내 정보 패널 — 내 촬영요청 목록 탭 */
export function MyShootingRequestTab({ open, onSelectRequest, list = 'open' }: Props) {
  const rows = useSyncExternalStore(
    subscribeShootingRequests,
    getShootingRequests,
    getShootingRequests
  );

  const sorted = useMemo(
    () =>
      [...rows]
        .filter((row) =>
          list === 'past' ? row.status === 'registered' : isOpenInboxRequest(row.status)
        )
        .sort((a, b) => b.submittedAt.localeCompare(a.submittedAt)),
    [list, rows]
  );

  useEffect(() => {
    if (!open) return;
    void refreshShootingRequests('mine').catch(() => undefined);
  }, [open]);

  if (sorted.length === 0) {
    return (
      <div className="min-h-[120px] px-3 py-8">
        <p className="text-center text-xs text-[#8a8a8a]">
          {list === 'past' ? '지난 알림이 없습니다.' : '신청 내역이 없습니다.'}
        </p>
      </div>
    );
  }

  return (
    <ul className="flex flex-col">
      {sorted.map((row) => (
        <li key={row.id} className="p-2.5">
          <button
            type="button"
            onClick={() => onSelectRequest(row.id)}
            className="flex w-full flex-col gap-1.5 border border-[#e3e3e3] bg-white p-2.5 text-left hover:bg-[#fafafa]"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-1.5">
                <span className="text-xs tabular-nums text-[#b3b3b3]">
                  {row.submittedAt || '—'}
                </span>
                <span className="inline-flex shrink-0 rounded-[10px] bg-[rgba(199,233,242,0.62)] px-1.5 py-0.5 text-[9px] text-[#0f91b2]">
                  촬영요청
                </span>
              </div>
              <StatusBadge status={row.status} />
            </div>
            <p className="truncate text-xs font-medium text-black">
              {row.purpose || '무인비행장치 촬영신청서'}
            </p>
            <p className="truncate text-xs text-[#8a8a8a]">
              {[row.department, row.applicantRankName].filter(Boolean).join(' · ') ||
                '부서명·직급/이름'}
            </p>
          </button>
        </li>
      ))}
    </ul>
  );
}

export function useMyShootingRequests(panelOpen: boolean) {
  const rows = useSyncExternalStore(
    subscribeShootingRequests,
    getShootingRequests,
    getShootingRequests
  );

  useEffect(() => {
    if (!panelOpen) return;
    void refreshShootingRequests('mine').catch(() => undefined);
  }, [panelOpen]);

  return rows;
}

export function useMyShootingRequestCount(panelOpen: boolean): number {
  const rows = useMyShootingRequests(panelOpen);
  const dismissed = useSyncExternalStore(
    subscribeShootingInbox,
    getDismissedShootingIds,
    getDismissedShootingIds
  );
  return rows.filter((row) => isOpenInboxRequest(row.status) && !dismissed.has(row.id)).length;
}
