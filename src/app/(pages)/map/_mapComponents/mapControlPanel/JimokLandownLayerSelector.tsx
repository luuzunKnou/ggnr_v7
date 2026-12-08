'use client';

import { useState, useCallback } from 'react';
import { Settings } from 'lucide-react';
import { useSession } from 'next-auth/react';
import { LayerStylePanel } from '@/app/(pages)/map/_mapContents/layerStyle/LayerStylePanel';
import { Switch } from '@/app/shadcnComponents/ui/switch';
import { isSuperUser } from '@/lib/auth/superUser';
import { cn } from '@/lib/utils';
import { useUserLegendUrl } from '@/app/(pages)/map/_mapContents/layerStyle/useUserLegendUrl';
import {
  MAP_LAYER_PANEL_MAX_H_CLASS,
  MAP_LAYER_PANEL_SURFACE_CLASS,
  layerHoverTitle,
} from './mapLayerPanelLayout';

export interface LayerOption {
  tableName: string;
  layerName: string;
  /** GetLegendGraphic 실패 시 범례에 쓸 색상(hex). 없으면 회색 플레이스홀더 */
  legendColor?: string;
}

interface JimokLandownLayerSelectorProps {
  title: string;
  layers: LayerOption[];
  selectedTableNames: Set<string>;
  onSelectionChange: (next: Set<string>) => void;
  onClose?: () => void;
  className?: string;
  /** false면 전체 선택·해제 숨김 (인쇄 등) */
  showBulkActions?: boolean;
  /** true면 행마다 톱니(개인 스타일) 표시. 인쇄 등에서는 끔 */
  styleEnabled?: boolean;
}

/**
 * 지목·소유구분·지적도·건물도로 공통 목록 패널.
 * 최대 높이: 화면 하단 10px 여백, 스크롤은 목록 안쪽.
 */
export function JimokLandownLayerSelector({
  title,
  layers,
  selectedTableNames,
  onSelectionChange,
  onClose,
  className,
  showBulkActions = true,
  styleEnabled = false,
}: JimokLandownLayerSelectorProps) {
  const [styleOpenFor, setStyleOpenFor] = useState<string | null>(null);
  const userLegendUrl = useUserLegendUrl();
  const { data: session } = useSession();
  const showEngInTitle = isSuperUser(session?.user?.id);

  const toggle = (tableName: string, checked: boolean) => {
    const next = new Set(selectedTableNames);
    if (checked) next.add(tableName);
    else next.delete(tableName);
    onSelectionChange(next);
  };

  const selectAll = () => onSelectionChange(new Set(layers.map((l) => l.tableName)));
  const selectNone = () => onSelectionChange(new Set());

  const totalCount = layers.length;
  const selectedCount = layers.filter((l) => selectedTableNames.has(l.tableName)).length;
  const allSelected = totalCount > 0 && selectedCount === totalCount;
  const someSelected = selectedCount > 0 && !allSelected;
  const bulkTitle = allSelected ? '전체 해제' : '전체 선택';

  const [failedLegendLayers, setFailedLegendLayers] = useState<Set<string>>(new Set());
  const onLegendError = useCallback((tableName: string) => {
    setFailedLegendLayers((prev) => new Set(prev).add(tableName));
  }, []);

  const FALLBACK_COLOR = 'rgb(148,163,184)';

  return (
    <div
      className={cn(
        'flex w-56 flex-col overflow-hidden',
        MAP_LAYER_PANEL_SURFACE_CLASS,
        MAP_LAYER_PANEL_MAX_H_CLASS,
        className
      )}
    >
      <div className="standard-map-float-header shrink-0">
        <span className="standard-map-float-header-title">{title}</span>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            className="standard-map-float-header-close px-1 text-xs"
            aria-label="닫기"
            title="닫기"
          >
            닫기
          </button>
        )}
      </div>
      {showBulkActions ? (
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-slate-100 px-3 py-1.5 dark:border-white/10">
          <p className="text-[10px] text-slate-500 dark:text-white/60">
            {selectedCount}/{totalCount} 선택
          </p>
          <Switch
            id={`jimok-landown-layer-all-${title}`}
            aria-label={bulkTitle}
            title={bulkTitle}
            checked={allSelected}
            indeterminate={someSelected}
            onCheckedChange={(on) => {
              if (on || someSelected) selectAll();
              else selectNone();
            }}
          />
        </div>
      ) : null}
      <div className="scrollbar-thin min-h-0 flex-1 overflow-y-auto overflow-x-hidden py-1">
        {layers.length === 0 ? (
          <div className="px-3 py-3 text-[11px] leading-snug text-slate-500 dark:text-white/60">
            표시할 레이어가 없습니다.
          </div>
        ) : (
          layers.map((opt) => {
            const checked = selectedTableNames.has(opt.tableName);
            const useFallback = failedLegendLayers.has(opt.tableName);
            const legendUrl = userLegendUrl(opt.tableName, opt.tableName);
            return (
              <div key={opt.tableName}>
              <div
                className={cn(
                  'standard-map-float-row-hover flex items-center',
                  checked && 'bg-blue-50 dark:bg-white/20 dark_v2:bg-primary/10'
                )}
              >
              <label
                className="flex min-w-0 flex-1 cursor-pointer items-center justify-between gap-2 py-0.5 pl-2 pr-2"
              >
                <span className="flex min-w-0 flex-1 items-center gap-2">
                  {useFallback ? (
                    <span
                      className="h-5 w-5 shrink-0 rounded border border-slate-200 dark:border-white/20"
                      style={{ backgroundColor: opt.legendColor ?? FALLBACK_COLOR }}
                      aria-hidden
                    />
                  ) : (
                    <img
                      src={legendUrl}
                      alt=""
                      className="h-5 w-5 shrink-0 rounded border border-slate-200 object-contain dark:border-white/20"
                      onError={() => onLegendError(opt.tableName)}
                    />
                  )}
                  <span
                    className={cn(
                      'truncate text-xs',
                      checked
                        ? 'font-medium text-primary'
                        : 'text-slate-700 dark:text-white/90'
                    )}
                    title={layerHoverTitle(
                      opt.layerName,
                      opt.tableName,
                      showEngInTitle
                    )}
                  >
                    {opt.layerName}
                  </span>
                </span>
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={(e) => toggle(opt.tableName, e.target.checked)}
                  className="h-3.5 w-3.5 shrink-0 rounded border-slate-300 text-blue-600 focus:ring-blue-500 dark:border-white/30"
                />
              </label>
              {styleEnabled && (
                <button
                  type="button"
                  onClick={() =>
                    setStyleOpenFor((prev) => (prev === opt.tableName ? null : opt.tableName))
                  }
                  className={cn(
                    'mr-2 shrink-0 rounded p-0.5',
                    styleOpenFor === opt.tableName
                      ? 'text-[#0ea5e9]'
                      : 'text-slate-400 hover:text-slate-700 dark:text-white/50 dark:hover:text-white'
                  )}
                  title="내 레이어 스타일 (개인용)"
                  aria-label="내 레이어 스타일"
                >
                  <Settings className="h-3.5 w-3.5" strokeWidth={1.5} />
                </button>
              )}
              </div>
              {styleEnabled && styleOpenFor === opt.tableName && (
                <LayerStylePanel
                  defineTableName={opt.tableName}
                  onClose={() => setStyleOpenFor(null)}
                />
              )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}
