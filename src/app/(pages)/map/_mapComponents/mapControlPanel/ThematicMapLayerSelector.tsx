'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useSession } from 'next-auth/react';
import { ChevronDown, ChevronRight, X } from 'lucide-react';
import { Switch } from '@/app/shadcnComponents/ui/switch';
import { isSuperUser } from '@/lib/auth/superUser';
import { cn } from '@/lib/utils';
import { useMapContext } from '../MapContext';
import { getLegendGraphicUrl } from '../layerFactory/serviceLayerFactory';
import {
  THEMATIC_MAP_LAYER_GROUPS,
  type ThematicMapLayerGroup,
  type ThematicMapLayerOption,
} from '../layerFactory/thematicMapLayerFactory';
import {
  MAP_LAYER_PANEL_MAX_H_CLASS,
  MAP_LAYER_PANEL_SURFACE_CLASS,
  layerHoverTitle,
} from './mapLayerPanelLayout';
import { isSwlMockActive } from '@/lib/swlMock';
import { swlMockLegendColor } from '@/lib/swlMock/swlMockLegend';

const FALLBACK_LEGEND_COLOR = 'rgb(148,163,184)';

/** 범례 GetLegendGraphic 동시 요청 상한 — Next 프록시 aborted/ECONNRESET 완화 */
const LEGEND_MAX_CONCURRENT = 4;

type LegendQueueTask = () => void;
const legendWaitQueue: LegendQueueTask[] = [];
let legendActiveCount = 0;

function acquireLegendSlot(): Promise<void> {
  return new Promise((resolve) => {
    const tryRun = () => {
      if (legendActiveCount < LEGEND_MAX_CONCURRENT) {
        legendActiveCount += 1;
        resolve();
        return;
      }
      legendWaitQueue.push(tryRun);
    };
    tryRun();
  });
}

function releaseLegendSlot() {
  legendActiveCount = Math.max(0, legendActiveCount - 1);
  const next = legendWaitQueue.shift();
  if (next) next();
}

/** @deprecated mapLayerPanelLayout 으로 이동 — 호환 re-export */
export { MAP_LAYER_PANEL_MAX_H_CLASS } from './mapLayerPanelLayout';

function GroupSelectCheckbox({
  checked,
  indeterminate,
  onChange,
}: {
  checked: boolean;
  indeterminate: boolean;
  onChange: (next: boolean) => void;
}) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = indeterminate && !checked;
  }, [indeterminate, checked]);

  return (
    <input
      ref={ref}
      type="checkbox"
      checked={checked}
      onChange={(e) => onChange(e.target.checked)}
      onClick={(e) => e.stopPropagation()}
      className="h-3.5 w-3.5 shrink-0 rounded border-gray-300 text-blue-600 focus:ring-blue-500 dark:border-white/30 dark:text-blue-400"
      title={checked ? '이 그룹 전체 해제' : '이 그룹 전체 선택'}
      aria-label={checked ? '이 그룹 전체 해제' : '이 그룹 전체 선택'}
    />
  );
}

/**
 * GetLegendGraphic img — 슬롯 제한 + 실패 시 1회 재시도(캐시버스트).
 * 영구 회색 고정 금지(예전 failedLegendLayers Set 이 랜덤 고착 원인).
 */
function ThematicLegendIcon({
  tableName,
  legendColor,
}: {
  tableName: string;
  legendColor?: string;
}) {
  const [src, setSrc] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const attemptRef = useRef(0);
  const heldSlotRef = useRef(false);

  const releaseIfHeld = useCallback(() => {
    if (!heldSlotRef.current) return;
    heldSlotRef.current = false;
    releaseLegendSlot();
  }, []);

  useEffect(() => {
    let cancelled = false;
    setFailed(false);
    setSrc(null);
    attemptRef.current = 0;

    // 하수행정 시안: GeoServer 범례가 막혀 있으므로 목업 색 스와치만 쓴다
    if (isSwlMockActive() && swlMockLegendColor(tableName)) {
      setFailed(true);
      return;
    }

    (async () => {
      await acquireLegendSlot();
      if (cancelled) {
        releaseLegendSlot();
        return;
      }
      heldSlotRef.current = true;
      // 지하시설물 분할과 동일: 자식 발행명·자식 스타일로 GetLegendGraphic
      setSrc(getLegendGraphicUrl(tableName, tableName));
    })();

    return () => {
      cancelled = true;
      releaseIfHeld();
    };
  }, [tableName, releaseIfHeld]);

  const mockColor = isSwlMockActive() ? swlMockLegendColor(tableName) : null;

  const onLoad = () => {
    releaseIfHeld();
  };

  const onError = () => {
    releaseIfHeld();
    if (attemptRef.current < 1) {
      attemptRef.current += 1;
      const base = getLegendGraphicUrl(tableName, tableName);
      const bust = `${base}${base.includes('?') ? '&' : '?'}_r=${Date.now()}`;
      void (async () => {
        await acquireLegendSlot();
        heldSlotRef.current = true;
        setSrc(bust);
      })();
      return;
    }
    setFailed(true);
  };

  if (failed || !src) {
    return (
      <span
        className="h-5 w-5 shrink-0 rounded border border-slate-300 dark:border-white/20"
        style={{ backgroundColor: mockColor ?? legendColor ?? FALLBACK_LEGEND_COLOR }}
        aria-hidden
      />
    );
  }

  return (
    <img
      src={src}
      alt=""
      className="h-5 w-5 shrink-0 rounded border border-slate-200 object-contain dark:border-white/20"
      onLoad={onLoad}
      onError={onError}
    />
  );
}

function matchesLayerSearch(option: ThematicMapLayerOption, q: string): boolean {
  if (!q) return true;
  const layer = String(option.layerName ?? '').toLowerCase();
  const table = String(option.tableName ?? '').toLowerCase();
  const parent = String(option.parentTableName ?? '').toLowerCase();
  return layer.includes(q) || table.includes(q) || (!!parent && parent.includes(q));
}

function ThematicMapGroupSection({
  group,
  selectedTableNames,
  onToggle,
  onToggleGroup,
  defaultExpanded = false,
  forceExpanded = false,
  showGroupBulk = true,
  showEngInTitle = false,
}: {
  group: ThematicMapLayerGroup;
  selectedTableNames: Set<string>;
  onToggle: (tableName: string, checked: boolean) => void;
  onToggleGroup: (tableNames: string[], checked: boolean) => void;
  defaultExpanded?: boolean;
  /** 검색 중이면 카테고리 펼침 유지 */
  forceExpanded?: boolean;
  showGroupBulk?: boolean;
  showEngInTitle?: boolean;
}) {
  const [isExpanded, setIsExpanded] = useState(defaultExpanded || forceExpanded);
  /** 검색 중 펼침 · 검색 초기화(x) 시 전부 접힘 */
  useEffect(() => {
    setIsExpanded(forceExpanded);
  }, [forceExpanded]);
  const selectedCount = group.layers.filter((l) => selectedTableNames.has(l.tableName)).length;
  const allSelected = selectedCount === group.layers.length && group.layers.length > 0;
  const someSelected = selectedCount > 0 && !allSelected;
  const groupTableNames = group.layers.map((l) => l.tableName);

  return (
    <div className="border-b border-slate-100 last:border-b-0 dark:border-white/10 dark_v2:border-border">
      <div
        className={cn(
          'standard-map-float-header gap-2 py-2 pl-3 pr-4',
          !(allSelected || someSelected) && 'text-foreground'
        )}
      >
        <button
          type="button"
          title={group.title}
          onClick={() => setIsExpanded(!isExpanded)}
          className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 text-left hover:opacity-90"
        >
          {isExpanded ? (
            <ChevronDown
              className={cn(
                'h-3.5 w-3.5 shrink-0',
                allSelected || someSelected
                  ? 'text-primary dark_v2:text-[#8fdcf0]'
                  : 'text-slate-400 dark:text-white/50'
              )}
            />
          ) : (
            <ChevronRight className="h-3.5 w-3.5 shrink-0 text-slate-400 dark:text-white/50" />
          )}
          <span className="flex min-w-0 items-baseline gap-1.5">
            <span className="truncate text-[12px] leading-none">{group.title}</span>
            <span className="shrink-0 text-[11px] font-normal leading-none text-slate-400 dark:text-white/50">
              {selectedCount}/{group.layers.length}
            </span>
          </span>
        </button>
        {showGroupBulk ? (
          <GroupSelectCheckbox
            checked={allSelected}
            indeterminate={someSelected}
            onChange={(checked) => onToggleGroup(groupTableNames, checked)}
          />
        ) : null}
      </div>

      {isExpanded && (
        <div className="pb-1">
          {group.layers.map((option: ThematicMapLayerOption) => {
            const checked = selectedTableNames.has(option.tableName);
            return (
              <label
                key={option.tableName}
                className={cn(
                  'standard-map-float-row-hover flex cursor-pointer items-center justify-between gap-2 py-0.5 pl-2 pr-4',
                  checked && 'bg-blue-50 dark:bg-white/20 dark_v2:bg-primary/10'
                )}
              >
                <span className="flex min-w-0 flex-1 items-center gap-2">
                  <ThematicLegendIcon
                    tableName={option.tableName}
                    legendColor={option.legendColor}
                  />
                  <span
                    className={cn(
                      'truncate text-xs',
                      checked
                        ? 'font-medium text-primary dark_v2:text-[#8fdcf0]'
                        : 'text-slate-700 dark:text-white/90'
                    )}
                    title={layerHoverTitle(
                      option.layerName,
                      option.tableName,
                      showEngInTitle
                    )}
                  >
                    {option.layerName}
                  </span>
                </span>
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={(e) => onToggle(option.tableName, e.target.checked)}
                  className="h-3.5 w-3.5 shrink-0 rounded border-gray-300 text-blue-600 focus:ring-blue-500 dark:border-white/30 dark:text-blue-400"
                />
              </label>
            );
          })}
        </div>
      )}
    </div>
  );
}

export interface ThematicMapLayerSelectorProps {
  groups?: ThematicMapLayerGroup[];
  selectedTableNames: Set<string>;
  onSelectionChange: (next: Set<string>) => void;
  onClose?: () => void;
  className?: string;
  /** 패널 제목 (기본: 주제도) */
  title?: string;
  /** false면 전체 선택·그룹 일괄 체크 숨김 (인쇄 등) */
  showBulkActions?: boolean;
  /** 지하시설물 — 레이어 검색 위에 점 레이어 축적 제한 해제 스위치 */
  showIgnoreScaleSwitch?: boolean;
}

/**
 * 주제도 — 그룹 접기 + 개별/그룹 체크.
 * 범례는 GetLegendGraphic(동시 4개·실패 1회 재시도).
 */
export function ThematicMapLayerSelector({
  groups = THEMATIC_MAP_LAYER_GROUPS,
  selectedTableNames,
  onSelectionChange,
  onClose,
  className,
  title = '주제도',
  showBulkActions = true,
  showIgnoreScaleSwitch = false,
}: ThematicMapLayerSelectorProps) {
  const { data: session } = useSession();
  const mapContext = useMapContext();
  const showEngInTitle = isSuperUser(session?.user?.id);
  const ignoreScaleOn = mapContext?.iconScaleSizeOn ?? false;
  const [searchQuery, setSearchQuery] = useState('');
  const searchNorm = searchQuery.trim().toLowerCase();
  const isSearching = searchNorm.length > 0;

  const allTableNames = useMemo(
    () => groups.flatMap((g) => g.layers.map((l) => l.tableName)),
    [groups]
  );

  const filteredGroups = useMemo(() => {
    if (!isSearching) return groups;
    return groups
      .map((g) => ({
        ...g,
        layers: g.layers.filter((l) => matchesLayerSearch(l, searchNorm)),
      }))
      .filter((g) => g.layers.length > 0);
  }, [groups, isSearching, searchNorm]);

  const toggle = (tableName: string, checked: boolean) => {
    const next = new Set(selectedTableNames);
    if (checked) next.add(tableName);
    else next.delete(tableName);
    onSelectionChange(next);
  };

  const toggleGroup = (tableNames: string[], checked: boolean) => {
    const next = new Set(selectedTableNames);
    for (const name of tableNames) {
      if (checked) next.add(name);
      else next.delete(name);
    }
    onSelectionChange(next);
  };

  const selectAll = () => onSelectionChange(new Set(allTableNames));
  const selectNone = () => onSelectionChange(new Set());

  const totalCount = allTableNames.length;
  const selectedCount = allTableNames.filter((t) => selectedTableNames.has(t)).length;
  const allSelected = totalCount > 0 && selectedCount === totalCount;
  const someSelected = selectedCount > 0 && !allSelected;
  const bulkTitle = allSelected ? '전체 해제' : '전체 선택';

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
        {onClose ? (
          <button
            type="button"
            onClick={onClose}
            className="standard-map-float-header-close"
            title="닫기"
            aria-label="닫기"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        ) : null}
      </div>

      {showIgnoreScaleSwitch ? (
        <div
          role="presentation"
          className={cn(
            'flex min-h-9 shrink-0 cursor-pointer items-center gap-2 border-t border-b px-3 py-1.5 transition-colors',
            ignoreScaleOn
              ? 'border-blue-200 bg-blue-50 dark:border-blue-400/40 dark:bg-blue-500/25'
              : 'border-slate-200 dark:border-white/15 dark_v2:border-border'
          )}
          onClick={() => mapContext?.setIconScaleSizeOn((on) => !on)}
        >
          <div
            className={cn(
              'h-4 w-1 shrink-0 rounded-full',
              ignoreScaleOn ? 'bg-blue-500 dark:bg-blue-400' : 'bg-slate-300 dark:bg-white/30'
            )}
          />
          <span
            className={cn(
              'min-w-0 flex-1 text-[12px] font-semibold leading-tight',
              ignoreScaleOn ? 'text-primary' : 'text-slate-700 dark:text-white/90'
            )}
          >
            점 레이어 축적 제한 해제
          </span>
          <span
            onClick={(e) => e.stopPropagation()}
            onKeyDown={(e) => e.stopPropagation()}
          >
            <Switch
              checked={ignoreScaleOn}
              onCheckedChange={(on) => mapContext?.setIconScaleSizeOn(on)}
              aria-label="점 레이어 축적 제한 해제"
              title="점 레이어 축적 제한 해제"
            />
          </span>
        </div>
      ) : null}

      <div className="shrink-0 border-b border-slate-100 px-2 py-1.5 dark:border-white/10 dark_v2:border-border">
        <input
          type="search"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder="레이어 검색"
          title="레이어 검색"
          aria-label="레이어 검색"
          className="h-7 w-full rounded border border-slate-200 bg-white px-2 text-[11px] text-slate-800 outline-none placeholder:text-slate-400 focus:border-primary dark:border-white/20 dark:bg-black/40 dark:text-white/90 dark:placeholder:text-white/40 dark_v2:border-border dark_v2:bg-background dark_v2:focus:border-primary"
        />
      </div>

      {showBulkActions ? (
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-slate-100 px-3 py-1.5 dark:border-white/10 dark_v2:border-border">
          <p className="text-[10px] text-slate-500 dark:text-white/60">
            {selectedCount}/{totalCount} 선택
          </p>
          <Switch
            id="thematic-map-layer-all"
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

      <div className="scrollbar-thin min-h-0 flex-1 overflow-y-auto overflow-x-hidden">
        {groups.length === 0 ? (
          <div className="px-3 py-3 text-[11px] leading-snug text-slate-500 dark:text-white/60">
            표시할 레이어가 없습니다.
          </div>
        ) : filteredGroups.length === 0 ? (
          <div className="px-3 py-3 text-[11px] leading-snug text-slate-500 dark:text-white/60">
            검색 결과가 없습니다.
          </div>
        ) : (
          filteredGroups.map((group) => (
            <ThematicMapGroupSection
              key={group.id}
              group={group}
              selectedTableNames={selectedTableNames}
              onToggle={toggle}
              onToggleGroup={toggleGroup}
              forceExpanded={isSearching}
              showGroupBulk={showBulkActions}
              showEngInTitle={showEngInTitle}
            />
          ))
        )}
      </div>
    </div>
  );
}
