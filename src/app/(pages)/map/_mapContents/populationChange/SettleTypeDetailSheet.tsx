'use client';

import { useEffect, useId } from 'react';
import { XIcon } from 'lucide-react';
import { cn } from '@/lib/utils';
import { SPATIAL_TYPES, formatNum, formatRate, formatSigned } from './populationChangeMockData';
import type { SpatialTypeCandidate } from './populationChangeMockData';

function fmt(n: number | null | undefined, digits = 0) {
  if (n == null || !Number.isFinite(n)) return '—';
  return formatNum(n, digits);
}

function DetailInfoRow({
  label,
  value,
  labelClassName,
}: {
  label: string;
  value: string;
  labelClassName: string;
}) {
  return (
    <div className="flex h-full min-h-0 min-w-0">
      <div
        className={cn(
          'flex shrink-0 items-start self-stretch bg-muted px-2 py-1.5',
          labelClassName
        )}
      >
        <span className="min-w-0 w-full whitespace-normal break-words text-[11px] leading-snug text-muted-foreground [word-break:keep-all]">
          {label}
        </span>
      </div>
      <div className="flex min-w-0 flex-1 items-start self-stretch px-2 py-1.5">
        <span className="break-all text-[11px] leading-snug text-foreground">{value}</span>
      </div>
    </div>
  );
}

function DetailInfoEmptyCell({ labelClassName }: { labelClassName: string }) {
  return (
    <div className="flex h-full min-w-0" aria-hidden>
      <div className={cn('shrink-0 self-stretch bg-muted px-2 py-1.5', labelClassName)} />
      <div className="min-w-0 flex-1 self-stretch px-2 py-1.5" />
    </div>
  );
}

function DetailInfoTable({
  entries,
}: {
  entries: { key: string; label: string; value: string }[];
}) {
  if (entries.length === 0) {
    return <p className="text-[11px] text-muted-foreground">표시할 항목이 없습니다.</p>;
  }
  const labelW = 'w-[min(7.5rem,40%)]';
  const rows: Array<{
    left: (typeof entries)[number];
    right: (typeof entries)[number] | null;
  }> = [];
  for (let i = 0; i < entries.length; i += 2) {
    rows.push({ left: entries[i]!, right: entries[i + 1] ?? null });
  }
  return (
    <div className="overflow-hidden rounded-[5px] border border-border">
      {rows.map((row, rowIndex) => {
        const isLast = rowIndex === rows.length - 1;
        return (
          <div
            key={`${row.left.key}-${row.right?.key ?? 'empty'}`}
            className={cn(
              'grid grid-cols-2 items-stretch divide-x divide-border',
              !isLast && 'border-b border-border'
            )}
          >
            <DetailInfoRow
              label={row.left.label}
              value={row.left.value}
              labelClassName={labelW}
            />
            {row.right ? (
              <DetailInfoRow
                label={row.right.label}
                value={row.right.value}
                labelClassName={labelW}
              />
            ) : (
              <DetailInfoEmptyCell labelClassName={labelW} />
            )}
          </div>
        );
      })}
    </div>
  );
}

type Props = {
  item: SpatialTypeCandidate;
  onClose: () => void;
};

/** 왼쪽 패널 위를 덮는 도로대장형 상세 모달 */
export function SettleTypeDetailSheet({ item, onClose }: Props) {
  const titleId = useId();
  const typeMeta = SPATIAL_TYPES.find((t) => t.id === item.typeCd);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const entries = [
    { key: 'type', label: '유형', value: typeMeta?.label ?? item.typeNm },
    { key: 'rank', label: '순위', value: `${item.rank}위` },
    {
      key: 'score',
      label: '점수',
      value: Number.isFinite(item.score) ? item.score.toFixed(1) : '—',
    },
    { key: 'main', label: '대표', value: item.mainYn ? 'Y' : '—' },
    { key: 'dong', label: '행정동', value: item.dong || '—' },
    { key: 'addr', label: '주소', value: item.addr || '—' },
    { key: 'basis', label: '근거', value: item.basis || '—' },
    { key: 'r23c', label: '거주 2023(중심)', value: fmt(item.r23c, 1) },
    { key: 'r25c', label: '거주 2025(중심)', value: fmt(item.r25c, 1) },
    { key: 'rchgc', label: '거주 증감(중심)', value: formatSigned(item.rchgc ?? NaN, 1) },
    { key: 'r23n', label: '거주 2023(근린)', value: fmt(item.r23n, 1) },
    { key: 'r25n', label: '거주 2025(근린)', value: fmt(item.r25n, 1) },
    { key: 'rchgn', label: '거주 증감(근린)', value: formatSigned(item.rchgn ?? NaN, 1) },
    { key: 'rchgrtn', label: '거주 증감율(근린)', value: formatRate(item.rchgrtn ?? NaN) },
    { key: 'f23c', label: '외국인 2023', value: fmt(item.f23c) },
    { key: 'f25c', label: '외국인 2025', value: fmt(item.f25c) },
    { key: 'fchgc', label: '외국인 증감', value: formatSigned(item.fchgc ?? NaN) },
    { key: 'in23', label: '유입 2023', value: fmt(item.in23) },
    { key: 'in25', label: '유입 2025', value: fmt(item.in25) },
    { key: 'inchg', label: '유입 증감', value: formatSigned(item.inchg ?? NaN) },
    {
      key: 'ageRtn',
      label: '고령률(근린)',
      value:
        item.ageRtn != null && Number.isFinite(item.ageRtn)
          ? `${item.ageRtn.toFixed(1)}%`
          : '—',
    },
    { key: 'actRes', label: '활동·거주', value: fmt(item.actRes, 1) },
  ];

  return (
    <div
      className="absolute inset-0 z-30 flex min-h-0 items-center justify-center overflow-y-auto bg-black/50 p-3 pointer-events-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      onClick={onClose}
    >
      <div
        className="relative w-full max-h-[calc(100%-0.5rem)] min-w-0 overflow-x-hidden overflow-y-auto overscroll-contain rounded-[5px] border border-border bg-background shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sticky top-0 z-10 flex items-start justify-between gap-2 border-b border-border bg-background px-4 py-3 pr-10">
          <div className="flex min-w-0 flex-1 items-start gap-2 text-left">
            <span
              className="mt-0.5 inline-block h-5 w-5 shrink-0 rounded-[3px]"
              style={{ backgroundColor: typeMeta?.color ?? 'rgba(15,23,42,0.35)' }}
              aria-hidden
            />
            <h2
              id={titleId}
              className="min-w-0 break-words text-base font-semibold leading-snug text-foreground"
            >
              격자 상세
              <span className="font-semibold text-muted-foreground"> ({item.gridCd})</span>
            </h2>
          </div>
          <button
            type="button"
            className="absolute right-3 top-3 rounded-sm p-1 text-muted-foreground opacity-90 ring-offset-background transition-opacity hover:bg-muted/50 hover:text-foreground hover:opacity-100 focus:outline-none focus:ring-2 focus:ring-ring"
            aria-label="닫기"
            onClick={onClose}
          >
            <XIcon className="h-4 w-4" />
          </button>
        </div>
        <div className="px-4 py-3">
          <DetailInfoTable entries={entries} />
        </div>
      </div>
    </div>
  );
}
