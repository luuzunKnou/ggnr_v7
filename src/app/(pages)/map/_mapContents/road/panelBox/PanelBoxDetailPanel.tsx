'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { X } from 'lucide-react';
import { call } from '@/lib/api';
import { MapSideDetailScroll } from '../../../_mapComponents/MapSideDetailScroll';
import type { PanelBoxDetail } from './panelBoxTypes';

function AttrRow({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="flex items-start">
      <div className="standard-detail-attr-label flex min-w-0 w-[72px] shrink-0 items-center self-stretch">
        <span className="min-w-0 w-full whitespace-normal break-keep text-left leading-snug">
          {label}
        </span>
      </div>
      <div className="standard-detail-attr-value min-w-0 flex-1 text-foreground">
        <span className="block whitespace-normal break-all leading-snug">{value}</span>
      </div>
    </div>
  );
}

type Props = {
  id: string;
  onClose: () => void;
};

type DetailResult = {
  id: string;
  item: PanelBoxDetail | null;
  error: string | null;
};

export function PanelBoxDetailPanel({ id, onClose }: Props) {
  /** 결과는 비동기 콜백에서만 기록. id가 바뀌면 이전 결과는 무시(로딩 상태로 간주) */
  const [result, setResult] = useState<DetailResult | null>(null);
  const current = result && result.id === id ? result : null;
  const loading = current === null;
  const item = current?.item ?? null;
  const error = current?.error ?? null;

  useEffect(() => {
    let cancelled = false;
    void call('', 'POST', {
      service: 'panelBoxService',
      action: 'get',
      params: { id },
    })
      .then((res) => {
        if (cancelled) return;
        const data = res?.data ?? res;
        setResult({
          id,
          item: (data?.item as PanelBoxDetail | null) ?? null,
          error: null,
        });
      })
      .catch((e: unknown) => {
        if (cancelled) return;
        setResult({
          id,
          item: null,
          error: e instanceof Error ? e.message : String(e),
        });
      });
    return () => {
      cancelled = true;
    };
  }, [id]);

  return (
    <div className="flex h-full min-h-0 flex-col bg-background">
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-border px-3 py-1.5">
        <div className="min-w-0">
          <h2 className="truncate text-sm font-semibold text-foreground">분전함 상세</h2>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            onClick={onClose}
            className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
            title="닫기"
            aria-label="닫기"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      <MapSideDetailScroll className="min-h-0 flex-1 px-2.5 py-2">
        {loading && (
          <div className="py-6 text-center text-[11px] text-muted-foreground">불러오는 중…</div>
        )}
        {!loading && error && (
          <div className="py-6 text-center text-[11px] text-destructive">{error}</div>
        )}
        {!loading && !error && !item && (
          <div className="py-6 text-center text-[11px] text-muted-foreground">
            항목을 찾을 수 없습니다.
          </div>
        )}
        {!loading && item && (
          <div className="space-y-0.5">
            <AttrRow label="관리번호" value={item.manageNo} />
            <AttrRow label="시설종류" value={item.fcltType} />
            <AttrRow label="행정동" value={item.hangdong} />
            <AttrRow label="노선" value={item.roadLine} />
            <AttrRow label="세부지역" value={item.detailArea} />
            <AttrRow label="주소" value={item.addr} />
            <AttrRow label="분전함형태" value={item.boxType} />
            <AttrRow label="분전함업체" value={item.boxVendor} />
            <AttrRow label="제어기종류" value={item.ctrlType} />
            <AttrRow label="제어기업체" value={item.ctrlVendor} />
            <AttrRow label="배선차단기(A)" value={item.wireBreakerA} />
            <AttrRow label="누전차단기(A)" value={item.leakBreakerA} />
            <AttrRow label="전자접촉기" value={item.magnetContactor} />
            <AttrRow label="서지보호기" value={item.surgeProtector} />
            <AttrRow label="보조제어기" value={item.auxCtrl} />
            <AttrRow label="계량기번호" value={item.meterNo} />
            <AttrRow label="계약전력(kW)" value={item.contractKw} />
            <AttrRow label="고객번호" value={item.custNo} />
            <AttrRow label="개통번호" value={item.openNo} />
            <AttrRow label="모뎀S/N" value={item.modemSn} />
            <AttrRow label="설치업체" value={item.installVendor} />
            <AttrRow label="최초설치일자" value={item.firstInstallYmd} />
            <AttrRow label="철거일자" value={item.removeYmd} />
            <AttrRow label="메모" value={item.memo} />
          </div>
        )}
      </MapSideDetailScroll>
    </div>
  );
}
