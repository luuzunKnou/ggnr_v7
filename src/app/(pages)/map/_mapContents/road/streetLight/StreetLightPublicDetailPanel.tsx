'use client';

import { useEffect, useState } from 'react';
import { X } from 'lucide-react';
import { call } from '@/lib/api';
import {
  RoadLightingDetailSection,
  RoadLightingDetailTable,
  roadLightingDetailCell as cell,
  type RoadLightingDetailPair,
} from '../roadLighting/roadLightingDetailUi';
import type { StreetLightPublicDetail } from './streetLightTypes';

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

  const pairs: RoadLightingDetailPair[] = item
    ? [
        ['시설코드', cell(item.fcltCd), '시설유형', cell(item.fcltType)],
        ['주소', cell(item.addr)],
        ['도로명주소', cell(item.roadNmAddr)],
        ['시도코드', cell(item.stdgCtpvCd), '시군구코드', cell(item.stdgSggCd)],
        ['읍면동코드', cell(item.stdgEmdCd), '일련번호', cell(item.sn)],
        ['관리기관', cell(item.manager), '출처', cell(item.dataSource)],
      ]
    : [];

  return (
    <div className="flex h-full min-h-0 flex-col bg-muted">
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-border bg-background px-3 py-1.5">
        <span className="truncate text-sm font-semibold">가로등 상세 · 재난안전</span>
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

      <div className="flex min-h-0 flex-1 flex-col overflow-auto p-2">
        {loading && (
          <p className="px-1 py-2 text-[11px] text-muted-foreground">불러오는 중</p>
        )}
        {!loading && error && (
          <p className="px-1 py-2 text-[11px] text-destructive">{error}</p>
        )}
        {!loading && !error && !item && (
          <p className="px-1 py-2 text-[11px] text-muted-foreground">항목을 찾을 수 없습니다.</p>
        )}
        {!loading && item && (
          <RoadLightingDetailSection title="시설 정보">
            <RoadLightingDetailTable pairs={pairs} />
          </RoadLightingDetailSection>
        )}
      </div>
    </div>
  );
}
