'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, ArrowUpDown, Layers, MapPin, Search, X } from 'lucide-react';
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
import { occupationLedgerListColumnWidthPx } from './occupationLedgerListWidth';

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
  /** 점용장소 도형 반영 후 목록 다시 읽기 */
  const [listReloadKey, setListReloadKey] = useState(0);

  /** 점용장소 도형 채우기 단추 — 당분간 숨김 */
  const showOccupPlaceGeomButton = false;

  const showSisulLayerButton =
    projectName.trim() === 'build_uj' && serEng === 'waterOccupationLedger';

  useEffect(() => {
    ensureOccupationLedgerWmsLayers(mapContextRef.current?.setVisibleLayerNames, { serEng });
    setOccupationLedgerCadastralOverlay(true);
    return () => {
      const c = mapContextRef.current;
      const setVisible = c?.setVisibleLayerNames;
      /** 검색바 기본 레이어 ON이면 해당 점용 WMS는 끄지 않음 */
      const kind = c?.systemDefaultLayersKind;
      const keepDefaults =
        c?.systemDefaultLayersOn !== false &&
        ((serEng === "waterOccupationLedger" && kind === "river") ||
          (serEng === "roadOccupationLedger" && kind === "build") ||
          (serEng === "publicOccupationLedger" && kind === "build"));
      if (!keepDefaults) {
        clearOccupationLedgerWmsLayers(setVisible, { serEng });
      }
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
      // 지도서버 레이어 범위 재맞춤 (영덕 등 선언범위 밖 도형 표시)
      try {
        await call('', 'POST', {
          service: 'occupationLedgerService',
          action: 'recalculateOccupationLedgerWmsBounds',
          params: { serEng },
        });
      } catch {
        /* 범위 갱신 실패해도 도형 DB 반영은 유지 */
      }
      ensureOccupationLedgerWmsLayers(mapContext?.setVisibleLayerNames, { serEng });
      refreshServiceWmsLayer(mapContext?.mapInstanceRef?.current);
      requestAnimationFrame(() =>
        refreshServiceWmsLayer(mapContext?.mapInstanceRef?.current)
      );
      window.setTimeout(() => {
        refreshServiceWmsLayer(mapContext?.mapInstanceRef?.current);
      }, 400);
      setListReloadKey((k) => k + 1);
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
  }, [keyword, refreshKey, serEng, listReloadKey]);

  const filteredItems = useMemo(() => {
    const byStatus = statusFilter ? items.filter((row) => row.status === statusFilter) : items;
    return sortOccupationLedgerListRows(byStatus, sorts, listColumns);
  }, [items, statusFilter, sorts, listColumns]);

  /** 열 폭 — 점용코드 좁게·점용장소 넓게, 제목이 더 길면 제목 폭 */
  const columnWidths = useMemo(
    () =>
      listColumns.map((c) =>
        occupationLedgerListColumnWidthPx(c.field, c.label, c.edge, serEng)
      ),
    [listColumns, serEng]
  );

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
          {showOccupPlaceGeomButton ? (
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
            className="w-full rounded-md border border-border bg-background py-1.5 pl-8 pr-3 text-sm outline-none ring-offset-2 focus:border-border focus:ring-2 focus:ring-ring"
          />
        </div>
        <div className="flex flex-wrap gap-1">
          {STATUS_FILTER_OPTIONS.map((opt) => {
            const active = statusFilter === opt.value;
            return (
              <button
                key={opt.value || '__all__'}
                type="button"
                onClick={() => setStatusFilter(opt.value)}
                className={cn(
                  'rounded border px-2 py-1 text-[11px] font-medium transition-colors',
                  active
                    ? 'border-primary bg-primary/10 text-foreground'
                    : 'border-border bg-background text-muted-foreground hover:border-border hover:text-foreground'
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
        {showOccupPlaceGeomButton && geomFillMsg && !error && (
          <div className="shrink-0 border-b border-border bg-muted/40 px-3 py-2 text-xs text-foreground">
            {geomFillMsg}
          </div>
        )}
        <div ref={listScrollRef} className="min-h-0 flex-1 overflow-auto scrollbar-thin">
          <table
            className="w-full table-fixed border-collapse text-left text-xs"
            style={{ minWidth: 60 + columnWidths.reduce((sum, w) => sum + w, 0) }}
          >
            <colgroup>
              <col className="w-[60px]" />
              {listColumns.map((c, i) => (
                <col key={c.field} style={{ width: columnWidths[i] }} />
              ))}
            </colgroup>
            <thead className="sticky top-0 z-[1] bg-muted shadow-[0_1px_0_0_var(--border)]">
              <tr>
                {headerColumns.map((col) => {
                  const sortIdx = sorts.findIndex((s) => s.key === col.key);
                  const active = sortIdx >= 0;
                  const sortDir = active ? sorts[sortIdx].dir : null;
                  const Icon = !active
                    ? ArrowUpDown
                    : sortDir === 'asc'
                      ? ArrowUp
                      : ArrowDown;
                  const initial = initialOccupationLedgerSortDir(col.key, listColumns);
                  const alignLeft = col.key !== 'status' && !('edge' in col && col.edge);
                  return (
                    <th
                      key={col.key}
                      className={cn(
                        'whitespace-nowrap border-b-0 px-1.5 py-1.5 font-semibold text-foreground/90 [box-shadow:inset_0_-2px_0_0_var(--border)]',
                        alignLeft ? 'text-left' : 'text-center'
                      )}
                    >
                      <button
                        type="button"
                        onClick={() => toggleSort(col.key)}
                        className={cn(
                          'inline-flex max-w-full items-center gap-0.5 rounded px-0.5 py-0.5 transition-colors hover:bg-muted',
                          alignLeft ? 'justify-start' : 'justify-center',
                          active ? 'text-primary' : 'text-foreground/90'
                        )}
                        title={
                          !active
                            ? `${col.label} 정렬 추가`
                            : sortDir === initial
                              ? `${col.label} 방향 바꾸기`
                              : `${col.label} 정렬 해제`
                        }
                      >
                        <span className="whitespace-nowrap">{col.label}</span>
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
                        'cursor-pointer border-b border-border transition-colors hover:bg-muted/50',
                        isSelected && 'bg-primary/10'
                      )}
                    >
                      <td className="px-1.5 py-1.5">
                        <span
                          className={cn(
                            'inline-block rounded-full px-1.5 py-0.5 text-[11px] font-semibold',
                            row.status === OCCUPATION_PERIOD_STATE_ENDED
                              ? 'bg-destructive/10 text-destructive'
                              : 'bg-primary/10 text-primary'
                          )}
                        >
                          {row.status || OCCUPATION_PERIOD_STATE_IN_PROGRESS}
                        </span>
                      </td>
                      {listColumns.map((c) => {
                        const v = String(row.values?.[c.field] ?? '').trim();
                        const fl = c.field.toLowerCase();
                        const isPeriod =
                          Boolean(c.edge) ||
                          fl === 'usage_pd' ||
                          /기간|period|_pd$/.test(fl) ||
                          /점용기간|허가기간/.test(c.label);
                        return (
                          <td
                            key={c.field}
                            className={cn(
                              'px-2 py-1.5 text-foreground/90',
                              isPeriod
                                ? 'overflow-hidden whitespace-nowrap tabular-nums'
                                : 'max-w-0 truncate',
                              c.edge && 'tabular-nums'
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
