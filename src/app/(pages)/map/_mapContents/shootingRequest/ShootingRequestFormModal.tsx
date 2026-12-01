'use client';

import { useEffect, useSyncExternalStore } from 'react';
import { X } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/app/shadcnComponents/ui/dialog';
import { cn } from '@/lib/utils';
import { ShootingRequestForm } from './ShootingRequestForm';
import { REQUEST_STATUS_LABEL, canStartMediaRegister } from './shootingRequestMockData';
import {
  addShootingRequest,
  findShootingRequest,
  getShootingRequests,
  loadShootingRequestDetail,
  SHOOTING_REQUEST_NEW_ID,
  subscribeShootingRequests,
} from './shootingRequestMockStore';

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /**
   * `__new__` 또는 미지정 → 신규 작성
   * 기존 id → 신청서 조회(읽기 전용 모달)
   */
  detailId?: string | null;
  /** 신청 접수 후 생성된 id */
  onCreated?: (newId: string) => void;
  /** 조회 시 하단 «상세정보» — 신청 상세 패널로 */
  onOpenDetail?: (id: string) => void;
};

/** 촬영요청 신청서 — 신규 작성·내 정보 조회 공용 모달 */
export function ShootingRequestFormModal({
  open,
  onOpenChange,
  detailId = SHOOTING_REQUEST_NEW_ID,
  onCreated,
  onOpenDetail,
}: Props) {
  useSyncExternalStore(subscribeShootingRequests, getShootingRequests, getShootingRequests);

  const isNew = !detailId || detailId === SHOOTING_REQUEST_NEW_ID;
  const existing = isNew ? null : findShootingRequest(detailId);

  useEffect(() => {
    if (!open || isNew || !detailId) return;
    void loadShootingRequestDetail(detailId).catch(() => undefined);
  }, [open, isNew, detailId]);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        showCloseButton={false}
        layerZIndex={160}
        className="flex h-[min(78vh,680px)] w-[min(100vw-2rem,46rem)] max-w-none flex-col gap-0 overflow-hidden p-0"
      >
        <DialogHeader className="sr-only">
          <DialogTitle>{isNew ? '촬영요청 신청서' : '촬영요청 신청서 조회'}</DialogTitle>
        </DialogHeader>

        {!isNew && existing ? (
          <div
            className={cn(
              'flex shrink-0 items-start justify-between gap-2 border-b px-2.5 py-2',
              existing.status === 'rejected'
                ? 'border-rose-200 bg-rose-50'
                : canStartMediaRegister(existing.status)
                  ? 'border-emerald-100 bg-emerald-50/80'
                  : 'border-border bg-background'
            )}
          >
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-1 text-xs">
                <span className="font-semibold text-muted-foreground">처리 상태</span>
                <span
                  className={cn(
                    'inline-flex items-center rounded-[10px] px-1.5 py-0.5 text-[9px] font-normal ring-1 ring-inset',
                    existing.status === 'approved' || existing.status === 'registering'
                      ? 'bg-emerald-50 text-emerald-800 ring-emerald-200'
                      : existing.status === 'registered'
                        ? 'bg-muted text-foreground ring-border'
                        : existing.status === 'rejected'
                          ? 'bg-rose-50 text-rose-800 ring-rose-200'
                          : 'bg-[rgba(254,230,133,0.22)] text-[#973c00] ring-[#fee685]'
                  )}
                >
                  {REQUEST_STATUS_LABEL[existing.status]}
                </span>
                {existing.decidedAt ? (
                  <span className="text-[10px] text-muted-foreground">처리일 {existing.decidedAt}</span>
                ) : null}
              </div>
              {existing.status === 'rejected' ? (
                <div className="mt-2 rounded-md border border-rose-200 bg-background px-2.5 py-2">
                  <p className="text-[10px] font-semibold text-rose-800">반려 사유</p>
                  <p className="mt-1 text-[11px] leading-relaxed text-rose-900">
                    {existing.rejectReason?.trim() || '사유가 등록되지 않았습니다.'}
                  </p>
                </div>
              ) : null}
            </div>
            <button
              type="button"
              onClick={() => onOpenChange(false)}
              className="flex size-6 shrink-0 items-center justify-center rounded-sm text-muted-foreground hover:bg-muted/50 hover:text-foreground"
              aria-label="닫기"
            >
              <X className="size-[11px]" strokeWidth={2} />
            </button>
          </div>
        ) : null}

        {!isNew && !existing ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-2 px-4 text-center">
            <p className="text-xs text-muted-foreground">신청을 찾을 수 없습니다.</p>
            <button
              type="button"
              className="text-[11px] text-sky-700 underline"
              onClick={() => onOpenChange(false)}
            >
              닫기
            </button>
          </div>
        ) : (
          <div className="flex min-h-0 flex-1 flex-col">
            <ShootingRequestForm
              key={isNew ? 'new' : existing!.id}
              initial={isNew ? null : existing}
              readOnly={!isNew}
              closeLabel="닫기"
              hideHeaderClose={!isNew}
              onClose={() => onOpenChange(false)}
              onOpenDetail={
                !isNew && existing && onOpenDetail
                  ? () => onOpenDetail(existing.id)
                  : undefined
              }
              onSubmit={
                isNew
                  ? async (draft) => {
                      const row = await addShootingRequest(draft);
                      onCreated?.(row.id);
                    }
                  : undefined
              }
            />
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
