'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Layers, MapPin, Search, X } from 'lucide-react';
import { SortArrowDown, SortArrowUp, SortArrowUpDown } from '../../_mapComponents/SortArrowIcons';
import { call } from '@/lib/api';
import { cn } from '@/lib/utils';
import {
  OCCUPATION_PERIOD_STATE_ENDED,
  OCCUPATION_PERIOD_STATE_IN_PROGRESS,
  deriveOccupationPeriodState,
} from '@/lib/occupationLedgerPeriodState';
import {
  initialOccupationLedgerSortDir,
  sortOccupationLedgerListRows,
  type OccupationLedgerListColumn,
  type OccupationLedgerListSortKey,
  type OccupationLedgerListSortSpec,
} from '@/lib/occupationLedgerListSort';
import { getOccupationLedgerBinding } from './occupationLedgerBinding';
import { useMapContext } from '../../_mapComponents/MapContext';
import { MAP_AUTO_NAV_MAX_ZOOM } from '../../_mapComponents/config/mapDefaults';
import { scheduleFitMapToExtent3857 } from '../../_mapComponents/config/mapAutoNavigation';
import { LAYER_ROW_NEW_ID, LayerRowAddButton, LayerRowPanelButton } from '../../_mapComponents/layerRowEdit';
import {
  clearOccupationLedgerWmsLayers,
  ensureOccupationLedgerWmsLayers,
  setOccupationLedgerCadastralOverlay,
} from './occupationLedgerMapSync';
import { refreshServiceWmsLayer } from '../../_mapComponents/layerFactory/serviceLayerFactory';
import { isUseFeeWmsVisible, toggleUseFeeWmsLayer } from '../useFee/useFeeMapSync';
import {
  isUsageDataAsSisulWmsVisible,
  toggleUsageDataAsSisulWmsLayer,
} from '../river/usageDataAs/usageDataAsMapSync';
import { USAGE_DATA_AS_SISUL_WMS_LAYER_ID } from '../river/usageDataAs/usageDataAsLayerId';
import { occupationLayerToggleActiveStyle } from '@/lib/occupationLayerStyle';
import { listHeaderMinPx } from './occupationLedgerListWidth';

type ListRow = {
  rowKey: string;
  name: string;
  place: string;
  startDate: string;
  endDate: string;
  status: string;
  values?: Record<string, string>;
};

const STATUS_FILTER_OPTIONS = [
  { value: '', label: '전체' },
  { value: OCCUPATION_PERIOD_STATE_IN_PROGRESS, label: OCCUPATION_PERIOD_STATE_IN_PROGRESS },
  { value: OCCUPATION_PERIOD_STATE_ENDED, label: OCCUPATION_PERIOD_STATE_ENDED },
] as const;

type SortKey = OccupationLedgerListSortKey;
type SortSpec = OccupationLedgerListSortSpec;

const STATUS_COLUMN = { key: 'status', label: '상태' } as const;
/** «전체»와 맞춘 pl-3 + «진행중» 칩. 점용명과 간격 안 벌어지게 최소로 */
const STATUS_COL_WIDTH_PX = 68;
/** 점용장소 도형 채우기 단추 — 당분간 숨김 */
const SHOW_OCCUP_PLACE_GEOM_BUTTON = false;

type Props = {
  serEng: string;
  /** map layout에서 전달 — build_uj 하천점용 시설물 레이어 버튼 (SSR·클라이언트 동일) */
  projectName?: string;
  onClose: () => void;
  selectedDetailId: string | null;
  onSelectDetailId: (id: string) => void;
  refreshKey?: number;
  onAdd?: () => void;
};

export function OccupationLedgerListPanel({
  serEng,
  projectName = '',
  onClose,
  selectedDetailId,
  onSelectDetailId,
  refreshKey = 0,
  onAdd,
}: Props) {
  const mapContext = useMapContext();
  const mapContextRef = useRef(mapContext);
  mapContextRef.current = mapContext;
  const listScrollRef = useRef<HTMLDivElement | null>(null);

  const binding = getOccupationLedgerBinding({ serEng });
  const title = binding?.title ?? '점용대장';

  const [keyword, setKeyword] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [sorts, setSorts] = useState<SortSpec[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [items, setItems] = useState<ListRow[]>([]);
  /** 목록 열 — 필드 정의 «목록» 칸 (상태 배지는 맨 앞 고정) */
  const [listColumns, setListColumns] = useState<OccupationLedgerListColumn[]>([]);
  const [geomFillBusy, setGeomFillBusy] = useState(false);
  const [geomFillMsg, setGeomFillMsg] = useState<string | null>(null);

  const showSisulLayerButton =
    projectName.trim() === 'build_uj' && serEng === 'waterOccupationLedger';

  useEffect(() => {
    ensureOccupationLedgerWmsLayers(mapContextRef.current?.setVisibleLayerNames, { serEng });
    setOccupationLedgerCadastralOverlay(true);
    return () => {
      const setVisible = mapContextRef.current?.setVisibleLayerNames;
      clearOccupationLedgerWmsLayers(setVisible, { serEng });
      if (showSisulLayerButton && setVisible) {
        const lid = USAGE_DATA_AS_SISUL_WMS_LAYER_ID.toLowerCase();
        setVisible((prev) => {
          if (!prev.has(lid)) return prev;
          const next = new Set(prev);
          next.delete(lid);
          return next;
        });
      }
    };
  }, [serEng, showSisulLayerButton]);

  const fitMapAfterDetailLayout = useCallback(
    (extent3857: number[]) => {
      const map = mapContext?.mapInstanceRef?.current;
      if (!map) return;
      ensureOccupationLedgerWmsLayers(mapContext?.setVisibleLayerNames, { serEng });
      window.setTimeout(() => {
        scheduleFitMapToExtent3857(map, extent3857, {
          maxZoom: MAP_AUTO_NAV_MAX_ZOOM,
          applyMapViewPadding: () => mapContext?.applyMapViewPaddingRef?.current?.(),
        });
      }, 80);
    },
    [mapContext, serEng]
  );

  const handleFillGeomFromPlace = useCallback(async () => {
    if (geomFillBusy) return;
    if (
      !window.confirm(
        '점용장소로 지적 도형을 넣고, 종료일 기준으로 상태를 진행중/종료로 넣습니다. 못 찾는 도형은 비웁니다. 실행할까요?'
      )
    ) {
      return;
    }
    setGeomFillBusy(true);
    setGeomFillMsg(null);
    setError(null);
    try {
      const res = await call('', 'POST', {
        service: 'occupationLedgerService',
        action: 'fillOccupationLedgerGeomFromOccupPlace',
        params: { serEng },
      });
      const data = res?.data ?? res;
      if (data?.error) {
        setError(String(data.error));
        return;
      }
      const main = data?.main ?? { filled: 0, cleared: 0 };
      const jijuk = data?.jijuk ?? { filled: 0, cleared: 0 };
      const state = data?.state ?? { inProgress: 0, ended: 0 };
      setGeomFillMsg(
        `본표 ${Number(main.filled) || 0}건 넣음 · ${Number(main.cleared) || 0}건 비움 / 필지 ${Number(jijuk.filled) || 0}건 넣음 · ${Number(jijuk.cleared) || 0}건 비움 / 상태 진행중 ${Number(state.inProgress) || 0} · 종료 ${Number(state.ended) || 0}`
      );
      ensureOccupationLedgerWmsLayers(mapContext?.setVisibleLayerNames, { serEng });
      refreshServiceWmsLayer(mapContext?.mapInstanceRef?.current);
      requestAnimationFrame(() =>
        refreshServiceWmsLayer(mapContext?.mapInstanceRef?.current)
      );
    } catch {
      setError('점용장소 도형을 넣지 못했습니다.');
    } finally {
      setGeomFillBusy(false);
    }
  }, [geomFillBusy, mapContext, serEng]);

  const handleRowClick = useCallback(
    async (rowKey: string) => {
      if (!rowKey) return;
      mapContext?.setOccupationLedgerMapHitOptions?.([]);
      onSelectDetailId(rowKey);
      if (rowKey === LAYER_ROW_NEW_ID) return;
      try {
        const res = await call('', 'POST', {
          service: 'occupationLedgerService',
          action: 'getOccupationLedgerExtent3857ByKey',
          params: { key: rowKey, serEng },
        });
        const data = res?.data ?? res;
        if (data?.error) return;
        const ext = data?.extent3857 as unknown;
        if (!Array.isArray(ext) || ext.length !== 4) return;
        fitMapAfterDetailLayout(ext.map(Number));
      } catch {
        /* 도형 없음·조회 실패 시 지도 이동만 생략 (상세는 이미 열림) */
      }
    },
    [onSelectDetailId, serEng, fitMapAfterDetailLayout, mapContext]
  );

  useEffect(() => {
    const pickRef = mapContext?.applyOccupationLedgerMapPickRef;
    if (!pickRef) return;
    pickRef.current = (pick) => {
      const rawKey = String(pick?.rowKey ?? '').trim();
      if (!rawKey) return;
      const opts = Array.isArray(pick?.overlapOptions) ? pick.overlapOptions : [];
      if (opts.length > 1) {
        mapContext?.setOccupationLedgerMapHitOptions?.(opts);
      }
      void (async () => {
        let rowKey = rawKey;
        try {
          const res = await call('', 'POST', {
            service: 'occupationLedgerService',
            action: 'resolveOccupationLedgerRowKey',
            params: { key: rawKey, serEng },
          });
          const data = res?.data ?? res;
          const resolved = String(data?.key ?? '').trim();
          if (resolved) rowKey = resolved;
        } catch {
          /* 해석 실패 시 원본 키로 상세 오픈 */
        }
        onSelectDetailId(rowKey);
        /** 지도 도형 클릭은 현재 화면을 유지한다. 목록 행 클릭만 맞춤. */
      })();
    };
    return () => {
      pickRef.current = null;
    };
  }, [mapContext, onSelectDetailId, serEng]);

  useEffect(() => {
    const t = setTimeout(async () => {
      setLoading(true);
      setError(null);
      try {
        const res = await call('', 'POST', {
          service: 'occupationLedgerService',
          action: 'getOccupationLedgerList',
          params: { keyword: keyword.trim() || undefined, serEng },
        });
        const data = res?.data ?? res;
        if (data?.error) {
          setError(String(data.error));
          setItems([]);
          return;
        }
        const rows = Array.isArray(data?.rows) ? data.rows : [];
        setListColumns(Array.isArray(data?.columns) ? data.columns : []);
        setItems(
          rows.map((r: ListRow) => ({
            ...r,
            status:
              r.status ||
              deriveOccupationPeriodState(String(r.endDate ?? '')),
          }))
        );
      } catch {
        setError('목록을 불러오지 못했습니다.');
        setItems([]);
      } finally {
        setLoading(false);
      }
    }, 250);
    return () => clearTimeout(t);
  }, [keyword, refreshKey, serEng]);

  const filteredItems = useMemo(() => {
    const byStatus = statusFilter ? items.filter((row) => row.status === statusFilter) : items;
    return sortOccupationLedgerListRows(byStatus, sorts, listColumns);
  }, [items, statusFilter, sorts, listColumns]);

  /** 날짜 열 고정 — YYYY-MM-DD·헤더(+정렬아이콘)가 한 줄로 맞게. 점용명·장소는 남는 폭 균등 */
  const dateColWidthPx = useMemo(() => {
    const dateCols = listColumns.filter((c) => c.edge);
    return Math.max(108, ...dateCols.map((c) => listHeaderMinPx(c.label, 28)), 0);
  }, [listColumns]);
  const textColMinPx = useMemo(() => {
    const textCols = listColumns.filter((c) => !c.edge);
    return Math.max(112, ...textCols.map((c) => listHeaderMinPx(c.label, 28)), 0);
  }, [listColumns]);
  const tableMinWidthPx = useMemo(() => {
    let sum = STATUS_COL_WIDTH_PX;
    for (const c of listColumns) sum += c.edge ? dateColWidthPx : textColMinPx;
    return sum;
  }, [listColumns, dateColWidthPx, textColMinPx]);

  const headerColumns = useMemo(
    () => [
      STATUS_COLUMN,
      ...listColumns.map((c) => ({ key: c.field, label: c.label, edge: c.edge })),
    ],
    [listColumns]
  );

  const toggleSort = (key: SortKey) => {
    const initial = initialOccupationLedgerSortDir(key, listColumns);
    setSorts((prev) => {
      const idx = prev.findIndex((s) => s.key === key);
      if (idx < 0) return [...prev, { key, dir: initial }];
      const cur = prev[idx];
      if (cur.dir === initial) {
        const next = [...prev];
        next[idx] = { key, dir: initial === 'asc' ? 'desc' : 'asc' };
        return next;
      }
      return prev.filter((_, i) => i !== idx);
    });
  };

  useEffect(() => {
    if (!selectedDetailId || selectedDetailId === LAYER_ROW_NEW_ID) return;
    const scroller = listScrollRef.current;
    if (!scroller) return;
    const el = scroller.querySelector(
      `[data-occupation-ledger-row="${CSS.escape(selectedDetailId)}"]`
    );
    if (!(el instanceof HTMLElement)) return;
    const scrollerRect = scroller.getBoundingClientRect();
    const elRect = el.getBoundingClientRect();
    const delta =
      elRect.top + elRect.height / 2 - (scrollerRect.top + scrollerRect.height / 2);
    if (Math.abs(delta) < 4) return;
    scroller.scrollBy({ top: delta, behavior: 'smooth' });
  }, [selectedDetailId, filteredItems]);

  const useFeeSystem =
    serEng === 'roadOccupationLedger'
      ? 'road'
      : serEng === 'publicOccupationLedger'
        ? 'build'
        : 'river';
  const useFeeLayerOn = isUseFeeWmsVisible(mapContext?.visibleLayerNames, useFeeSystem);
  const sisulLayerOn = isUsageDataAsSisulWmsVisible(mapContext?.visibleLayerNames);

  return (
    <div className="flex h-full min-h-0 flex-col bg-background">
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-border px-3 py-1.5">
        <span className="text-sm font-semibold text-foreground">{title}</span>
        <div className="flex items-center gap-1">
          {showSisulLayerButton ? (
            <LayerRowPanelButton
              type="button"
              title={sisulLayerOn ? '점용시설물 레이어 끄기' : '점용시설물 레이어 켜기'}
              aria-label={sisulLayerOn ? '점용시설물 레이어 끄기' : '점용시설물 레이어 켜기'}
              aria-pressed={sisulLayerOn}
              onClick={() => toggleUsageDataAsSisulWmsLayer(mapContext?.setVisibleLayerNames)}
              style={sisulLayerOn ? occupationLayerToggleActiveStyle('facility') : undefined}
              className={sisulLayerOn ? 'hover:opacity-90' : undefined}
            >
              <Layers className="h-3 w-3 shrink-0" aria-hidden />
              시설물
            </LayerRowPanelButton>
          ) : null}
          <LayerRowPanelButton
            type="button"
            title={useFeeLayerOn ? '점사용료 레이어 끄기' : '점사용료 레이어 켜기'}
            aria-label={useFeeLayerOn ? '점사용료 레이어 끄기' : '점사용료 레이어 켜기'}
            aria-pressed={useFeeLayerOn}
            onClick={() =>
              toggleUseFeeWmsLayer(mapContext?.setVisibleLayerNames, useFeeSystem)
            }
            style={useFeeLayerOn ? occupationLayerToggleActiveStyle('useFee') : undefined}
            className={useFeeLayerOn ? 'hover:opacity-90' : undefined}
          >
            <Layers className="h-3 w-3 shrink-0" aria-hidden />
            점사용료
          </LayerRowPanelButton>
          {SHOW_OCCUP_PLACE_GEOM_BUTTON ? (
            <LayerRowPanelButton
              type="button"
              title="점용장소로 지적 도형 넣기"
              aria-label="점용장소로 지적 도형 넣기"
              loading={geomFillBusy}
              disabled={geomFillBusy}
              onClick={() => void handleFillGeomFromPlace()}
            >
              <MapPin className="h-3 w-3 shrink-0" aria-hidden />
              점용장소 도형
            </LayerRowPanelButton>
          ) : null}
          <LayerRowAddButton
            onClick={() => {
              if (onAdd) onAdd();
              else onSelectDetailId(LAYER_ROW_NEW_ID);
            }}
            disabled={selectedDetailId === LAYER_ROW_NEW_ID}
          />
          <button
            type="button"
            onClick={onClose}
            className="shrink-0 rounded p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            title="닫기"
            aria-label="닫기"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      <div className="shrink-0 space-y-2 border-b border-border px-3 py-2">
        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <input
            type="search"
            value={keyword}
            onChange={(e) => setKeyword(e.target.value)}
            placeholder="검색 (점용명, 장소, 시작일·종료일 등)"
            className="standard-search-input"
          />
        </div>
        <div className="standard-filter-chips">
          {STATUS_FILTER_OPTIONS.map((opt) => {
            const active = statusFilter === opt.value;
            return (
              <button
                key={opt.value || '__all__'}
                type="button"
                onClick={() => setStatusFilter(opt.value)}
                className={cn(
                  'standard-filter-chip',
                  active &&
                    (opt.value === ''
                      ? 'standard-filter-chip-active-all'
                      : opt.value === OCCUPATION_PERIOD_STATE_ENDED
                        ? 'border-destructive/40 bg-destructive/10 text-destructive hover:border-destructive/40 hover:text-destructive'
                        : 'border-primary/40 bg-primary/10 text-primary hover:border-primary/40 hover:text-primary')
                )}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      </div>

      <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
        {error && (
          <div className="shrink-0 border-b border-destructive/20 bg-destructive/10 px-3 py-2 text-xs text-destructive">
            {error}
          </div>
        )}
        {SHOW_OCCUP_PLACE_GEOM_BUTTON && geomFillMsg && !error && (
          <div className="shrink-0 border-b border-border bg-muted/40 px-3 py-2 text-xs text-foreground">
            {geomFillMsg}
          </div>
        )}
        <div ref={listScrollRef} className="min-h-0 flex-1 overflow-auto scrollbar-thin">
          <table
            className="w-full table-fixed border-collapse text-left text-xs"
            style={{ minWidth: tableMinWidthPx }}
          >
            <colgroup>
              <col style={{ width: STATUS_COL_WIDTH_PX }} />
              {listColumns.map((c) =>
                c.edge ? (
                  <col key={c.field} style={{ width: dateColWidthPx }} />
                ) : (
                  <col key={c.field} />
                )
              )}
            </colgroup>
            <thead className="sticky top-0 z-[1] bg-[#F1F5F9] dark:bg-muted">
              <tr>
                {headerColumns.map((col) => {
                  const sortIdx = sorts.findIndex((s) => s.key === col.key);
                  const active = sortIdx >= 0;
                  const sortDir = active ? sorts[sortIdx].dir : null;
                  const Icon = !active
                    ? SortArrowUpDown
                    : sortDir === 'asc'
                      ? SortArrowUp
                      : SortArrowDown;
                  const initial = initialOccupationLedgerSortDir(col.key, listColumns);
                  /** 상태 열만 «전체» 칩과 같은 왼쪽(pl-3). 정렬 아이콘은 라벨 바로 옆 */
                  const isStatus = col.key === 'status';
                  return (
                    <th
                      key={col.key}
                      className={cn(
                        'whitespace-nowrap border-b-0 py-1.5 text-left font-semibold text-[#62748e] [box-shadow:inset_0_-1px_0_0_var(--border)] dark:text-muted-foreground',
                        isStatus ? 'pl-3 pr-1.5' : 'px-1.5'
                      )}
                    >
                      <button
                        type="button"
                        onClick={() => toggleSort(col.key)}
                        className={cn(
                          // px 없음 — 헤더 글자 왼쪽을 셀(날짜) 왼쪽과 동일하게
                          'inline-flex max-w-full items-center justify-start gap-0.5 rounded py-0.5 transition-colors hover:bg-muted',
                          active ? 'text-primary' : 'text-[#62748e] dark:text-muted-foreground'
                        )}
                        title={
                          !active
                            ? `${col.label} 정렬 추가`
                            : sortDir === initial
                              ? `${col.label} 방향 바꾸기`
                              : `${col.label} 정렬 해제`
                        }
                      >
                        <span className="min-w-0 whitespace-nowrap">{col.label}</span>
                        <Icon className="h-3 w-3 shrink-0 opacity-70" aria-hidden />
                      </button>
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td
                    colSpan={headerColumns.length}
                    className="px-3 py-6 text-center text-xs text-muted-foreground"
                  >
                    불러오는 중…
                  </td>
                </tr>
              ) : filteredItems.length === 0 && !error ? (
                <tr>
                  <td
                    colSpan={headerColumns.length}
                    className="px-3 py-6 text-center text-xs text-muted-foreground"
                  >
                    {items.length === 0
                      ? '목록이 비어 있습니다. 데이터 적재 후 새로고침하세요.'
                      : '선택한 상태에 해당하는 목록이 없습니다.'}
                  </td>
                </tr>
              ) : (
                filteredItems.map((row) => {
                  const isSelected = selectedDetailId === row.rowKey;
                  return (
                    <tr
                      key={row.rowKey}
                      data-occupation-ledger-row={row.rowKey}
                      role="button"
                      tabIndex={0}
                      onClick={() => void handleRowClick(row.rowKey)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          void handleRowClick(row.rowKey);
                        }
                      }}
                      className={cn(
                        'cursor-pointer border-b border-border transition-colors hover:bg-slate-50/70',
                        isSelected &&
                          'bg-primary/[0.08] shadow-[inset_0_1px_2px_color-mix(in_oklab,var(--primary)_28%,transparent)]'
                      )}
                    >
                      <td className="overflow-hidden py-1.5 pl-3 pr-1.5 text-left">
                        <span
                          className={cn(
                            'inline-block max-w-full truncate whitespace-nowrap rounded-full border px-1.5 py-0.5 text-[11px] font-semibold',
                            row.status === OCCUPATION_PERIOD_STATE_ENDED
                              ? 'border-destructive/25 bg-destructive/10 text-destructive'
                              : 'border-primary/25 bg-primary/10 text-primary'
                          )}
                        >
                          {row.status || OCCUPATION_PERIOD_STATE_IN_PROGRESS}
                        </span>
                      </td>
                      {listColumns.map((c) => {
                        const v = String(row.values?.[c.field] ?? '').trim();
                        return (
                          <td
                            key={c.field}
                            className={cn(
                              'px-1.5 py-1.5 text-foreground/90',
                              c.edge
                                ? 'whitespace-nowrap tabular-nums'
                                : 'max-w-0 truncate'
                            )}
                            title={v || undefined}
                          >
                            {v || '-'}
                          </td>
                        );
                      })}
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
        <div className="shrink-0 border-t border-border px-3 py-1.5 text-[11px] text-muted-foreground">
          {filteredItems.length.toLocaleString()}건
          {statusFilter ? ` / 전체 ${items.length.toLocaleString()}건` : ''}
        </div>
      </div>
    </div>
  );
}

export { LAYER_ROW_NEW_ID as OCCUPATION_LEDGER_NEW_ID };
