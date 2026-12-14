'use client';

import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { X } from 'lucide-react';
import { call } from '@/lib/api';
import { resolveDefineCodeLabel } from '@/lib/defineLayerCodeDisplay';
import { MapSideDetailScroll } from '../../../_mapComponents/MapSideDetailScroll';
import { useDefineLayerCodesByFieldNames } from '../../../_mapComponents/standard/useDefineLayerCodes';
import type { StreetLightPublicDetail } from './streetLightTypes';

const STREET_LAMP_CODE_FIELDS = ['stdg_ctpv_cd', 'stdg_sgg_cd', 'stdg_emd_cd'] as const;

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
  item: StreetLightPublicDetail | null;
  error: string | null;
};

function codeLabel(
  codes: { define_code_name?: string; define_code_kor_name?: string }[] | undefined,
  raw: string
): string {
  if (!raw || raw === '-') return raw || '-';
  return resolveDefineCodeLabel(codes, raw, '-');
}

export function StreetLightPublicDetailPanel({ id, onClose }: Props) {
  const [result, setResult] = useState<DetailResult | null>(null);
  const current = result && result.id === id ? result : null;
  const loading = current === null;
  const item = current?.item ?? null;
  const error = current?.error ?? null;
  const codeFieldNames = useMemo(() => [...STREET_LAMP_CODE_FIELDS], []);
  const codesByField = useDefineLayerCodesByFieldNames('street_lamp', codeFieldNames);

  useEffect(() => {
    let cancelled = false;
    void call('', 'POST', {
      service: 'streetLightService',
      action: 'getPublic',
      params: { id },
    })
      .then((res) => {
        if (cancelled) return;
        const data = res?.data ?? res;
        setResult({
          id,
          item: (data?.item as StreetLightPublicDetail | null) ?? null,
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
          <h2 className="truncate text-sm font-semibold text-foreground">가로등 상세 · 재난안전</h2>
        </div>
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
            <AttrRow label="시설코드" value={item.fcltCd} />
            <AttrRow label="시설유형" value={item.fcltType} />
            <AttrRow label="주소" value={item.addr} />
            <AttrRow label="도로명주소" value={item.roadNmAddr} />
            <AttrRow
              label="시도코드"
              value={codeLabel(codesByField.stdg_ctpv_cd, item.stdgCtpvCd)}
            />
            <AttrRow
              label="시군구코드"
              value={codeLabel(codesByField.stdg_sgg_cd, item.stdgSggCd)}
            />
            <AttrRow
              label="읍면동코드"
              value={codeLabel(codesByField.stdg_emd_cd, item.stdgEmdCd)}
            />
            <AttrRow label="일련번호" value={item.sn} />
            <AttrRow label="관리기관" value={item.manager} />
            <AttrRow label="출처" value={item.dataSource} />
          </div>
        )}
      </MapSideDetailScroll>
    </div>
  );
}
