'use client';

import { X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { MapFloatingPanel } from '../../_mapComponents/MapFloatingPanel';
import { useMapContext } from '../../_mapComponents/MapContext';
import {
  populationChangeYearLabel,
  type PopulationGridView,
} from './populationChangeConfig';
import { formatNum, formatRate, formatSigned } from './populationChangeMockData';
import { metricOf, type PlaceMetric } from './populationChangeQuery';

function tone(n: number) {
  if (n < 0) return 'text-sky-700';
  if (n > 0) return 'text-rose-700';
  return 'text-muted-foreground';
}

function AttrRow({
  label,
  value,
  valueClassName,
}: {
  label: string;
  value: string;
  valueClassName?: string;
}) {
  return (
    <div className="grid grid-cols-[4.25rem_minmax(0,1fr)] border-b border-border last:border-b-0">
      <div className="bg-muted px-1.5 py-1 text-[10px] text-muted-foreground">{label}</div>
      <div
        className={cn(
          'min-w-0 break-all px-2 py-1 text-[11px] tabular-nums text-foreground',
          valueClassName
        )}
      >
        {value}
      </div>
    </div>
  );
}

type Props = {
  grid: PlaceMetric;
  dong?: string | null;
  whoLabel: string;
  gridView: PopulationGridView;
  onClose: () => void;
};

/** 지도 위 드래그 가능 격자 속성 — 조회지표에 맞는 수치 */
export function PopulationGridDetailModal({
  grid,
  dong,
  whoLabel,
  gridView,
  onClose,
}: Props) {
  const mapContext = useMapContext();
  const floatingLeftPx = (mapContext?.mapPaddingLeft ?? 0) + 24;
  const title = `격자 ${grid.id}`;
  const isCompare = gridView === 'delta' || gridView === 'rate';

  return (
    <MapFloatingPanel
      viewport
      zLayer="detailFloating"
      width="300px"
      maxHeight="56vh"
      defaultPosition={{ top: 72, left: floatingLeftPx }}
      header={
        <>
          <div className="min-w-0 flex-1">
            <div className="truncate text-[11px] font-semibold text-foreground" title={title}>
              {title}
            </div>
            <div
              className="truncate text-[10px] text-muted-foreground"
              title={grid.addr1 || grid.addr2 || undefined}
            >
              {grid.addr1 || grid.addr2 || '—'}
            </div>
          </div>
          <button
            type="button"
            title="닫기"
            onClick={onClose}
            className="flex h-5 w-5 shrink-0 cursor-pointer items-center justify-center rounded text-muted-foreground hover:bg-muted/50 hover:text-foreground"
            aria-label="닫기"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </>
      }
    >
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-2 scrollbar-thin">
        <div className="overflow-hidden rounded border border-border">
          <AttrRow label="격자번호" value={grid.id} />
          <AttrRow label="주소1" value={grid.addr1 || '—'} />
          <AttrRow label="주소2" value={grid.addr2 || '—'} />
          <AttrRow label="행정동" value={dong || '—'} />
          <AttrRow label="인구축" value={whoLabel} />
          {isCompare ? (
            <>
              <AttrRow
                label={populationChangeYearLabel('y2023')}
                value={formatNum(grid.v2023)}
              />
              <AttrRow
                label={populationChangeYearLabel('y2025')}
                value={formatNum(grid.v2025)}
              />
              <AttrRow
                label="증감"
                value={formatSigned(grid.delta)}
                valueClassName={cn(
                  tone(grid.delta),
                  gridView === 'delta' && 'font-semibold'
                )}
              />
              <AttrRow
                label="증감율"
                value={grid.rate == null ? '—' : formatRate(grid.rate)}
                valueClassName={cn(
                  grid.rate == null ? 'text-muted-foreground' : tone(grid.rate),
                  gridView === 'rate' && 'font-semibold'
                )}
              />
            </>
          ) : (
            <AttrRow
              label={populationChangeYearLabel(gridView)}
              value={formatNum(metricOf(grid, gridView))}
              valueClassName="font-semibold"
            />
          )}
        </div>
      </div>
    </MapFloatingPanel>
  );
}
