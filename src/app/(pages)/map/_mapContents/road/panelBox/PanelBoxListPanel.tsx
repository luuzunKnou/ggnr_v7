'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Search, X } from 'lucide-react';
import Overlay from 'ol/Overlay';
import { createEmpty, extend, isEmpty } from 'ol/extent';
import { fromLonLat } from 'ol/proj';
import { call } from '@/lib/api';
import { cn } from '@/lib/utils';
import { useMapContext } from '../../../_mapComponents/MapContext';
import { RoadLightingListPager } from '../roadLighting/RoadLightingListPager';
import {
  ROAD_LIGHTING_PAGE_SIZE,
  ROAD_LIGHTING_SEARCH_DEBOUNCE_MS,
  roadLightingPageMeta,
} from '../roadLighting/roadLightingListPaging';
import type { StreetLightListItem } from '../streetLight/streetLightTypes';
import type { PanelBoxListItem } from './panelBoxTypes';
import { SecurityLightHitPopup } from '../securityLight/SecurityLightHitPopup';
import { flyToStreetLight } from '../streetLight/useStreetLightMapHighlight';
import {
  flyToPanelBox,
  usePanelBoxMapHighlight,
  type PanelBoxMapHit,
} from './usePanelBoxMapHighlight';
import { usePanelBoxLinkedStreetLights } from './usePanelBoxLinkedStreetLights';

type Props = {
  onClose: () => void;
  selectedKey: string | null;
  onSelectKey: (key: string | null) => void;
  /** 도로조명 탭 안에 넣을 때 제목·닫기 줄을 숨긴다 */
  embedded?: boolean;
  /** 연결 가로등 점 클릭. null이면 상세만 닫는다 */
  onOpenStreetLight?: (key: string | null) => void;
};

export function PanelBoxListPanel({
  onClose,
  selectedKey,
  onSelectKey,
  embedded = false,
  onOpenStreetLight,
}: Props) {
  const mapContext = useMapContext();
  const map = mapContext?.mapInstanceRef?.current ?? null;
  const applyMapViewPaddingRef = mapContext?.applyMapViewPaddingRef;
  const applyMapViewPadding = useCallback(() => {
    applyMapViewPaddingRef?.current?.();
  }, [applyMapViewPaddingRef]);

  const [items, setItems] = useState<PanelBoxListItem[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [keyword, setKeyword] = useState('');
  const [debouncedKeyword, setDebouncedKeyword] = useState('');
  const [showLinkedLamps, setShowLinkedLamps] = useState(false);
  const [linkedLamps, setLinkedLamps] = useState<StreetLightListItem[]>([]);
  /** 지도 위 데이터 목록(Overlay) — 보안등·가로등과 같은 패턴 */
  const [mapHits, setMapHits] = useState<PanelBoxMapHit[]>([]);
  const overlayRef = useRef<Overlay | null>(null);
  const popupElRef = useRef<HTMLDivElement | null>(null);
  const [, setPopupReady] = useState(0);

  useEffect(() => {
    const t = window.setTimeout(() => {
      setDebouncedKeyword(keyword.trim());
      setPage(1);
    }, ROAD_LIGHTING_SEARCH_DEBOUNCE_MS);
    return () => window.clearTimeout(t);
  }, [keyword]);

  useEffect(() => {
    const { pageCount } = roadLightingPageMeta(total, page);
    if (total > 0 && page > pageCount) setPage(pageCount);
  }, [total, page]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    void call('', 'POST', {
      service: 'panelBoxService',
      action: 'list',
      params: {
        keyword: debouncedKeyword,
        limit: ROAD_LIGHTING_PAGE_SIZE,
        offset: (page - 1) * ROAD_LIGHTING_PAGE_SIZE,
      },
    })
      .then((res) => {
        if (cancelled) return;
        const data = res?.data ?? res;
        const rows = Array.isArray(data?.items)
          ? (data.items as PanelBoxListItem[])
          : [];
        setItems(rows);
        setTotal(Number(data?.total ?? rows.length) || 0);
      })
      .catch((e: unknown) => {
        if (cancelled) return;
        setItems([]);
        setTotal(0);
        setError(e instanceof Error ? e.message : String(e));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [debouncedKeyword, page]);

  const clearMapHitPopup = useCallback(() => {
    setMapHits([]);
    overlayRef.current?.setPosition(undefined);
  }, []);

  useEffect(() => {
    clearMapHitPopup();
  }, [debouncedKeyword, clearMapHitPopup]);

  const selectedManageNo = useMemo(() => {
    const row = items.find((r) => r.key === selectedKey);
    const no = row?.manageNo?.trim() ?? '';
    return no && no !== '-' ? no : '';
  }, [items, selectedKey]);

  useEffect(() => {
    if (!showLinkedLamps || !selectedManageNo) {
      setLinkedLamps([]);
      return;
    }
    let cancel = false;
    setLinkedLamps([]);
    void (async () => {
      try {
        const res = await call('', 'POST', {
          service: 'streetLightService',
          action: 'listByPanelBox',
          params: { manageNo: selectedManageNo },
        });
        const data = res?.data ?? res;
        const rows = Array.isArray(data?.items) ? (data.items as StreetLightListItem[]) : [];
        if (!cancel) setLinkedLamps(rows);
      } catch {
        if (!cancel) setLinkedLamps([]);
      }
    })();
    return () => {
      cancel = true;
    };
  }, [showLinkedLamps, selectedManageNo]);

  const openLinkedStreetLight = useCallback(
    (key: string) => {
      onOpenStreetLight?.(key);
      const lamp = linkedLamps.find((row) => row.key === key) ?? null;
      flyToStreetLight(map, lamp, { minZoom: 18, duration: 400, applyMapViewPadding });
    },
    [applyMapViewPadding, linkedLamps, map, onOpenStreetLight]
  );

  usePanelBoxLinkedStreetLights(map, linkedLamps, showLinkedLamps ? openLinkedStreetLight : undefined);

  useEffect(() => {
    if (showLinkedLamps) return;
    onOpenStreetLight?.(null);
  }, [showLinkedLamps, onOpenStreetLight]);

  useEffect(() => {
    if (!map || !showLinkedLamps || linkedLamps.length === 0) return;
    const extent = createEmpty();
    for (const lamp of linkedLamps) {
      if (lamp.lon == null || lamp.lat == null) continue;
      if (!Number.isFinite(lamp.lon) || !Number.isFinite(lamp.lat)) continue;
      extend(extent, fromLonLat([lamp.lon, lamp.lat]));
    }
    if (isEmpty(extent)) return;
    applyMapViewPadding();
    map.getView().fit(extent, {
      padding: [48, 48, 48, 48],
      duration: 400,
      maxZoom: 18,
    });
  }, [map, showLinkedLamps, linkedLamps, applyMapViewPadding]);

  useEffect(() => {
    if (!map) return;
    const el = document.createElement('div');
    popupElRef.current = el;
    const overlay = new Overlay({
      element: el,
      positioning: 'top-left',
      stopEvent: true,
      offset: [12, 12],
    });
    map.addOverlay(overlay);
    overlayRef.current = overlay;
    setPopupReady((n) => n + 1);
    return () => {
      map.removeOverlay(overlay);
      overlayRef.current = null;
      popupElRef.current = null;
    };
  }, [map]);

  const filtered = items;

  useEffect(() => {
    if (!selectedKey) return;
    if (filtered.some((r) => r.key === selectedKey)) return;
    onSelectKey(null);
  }, [filtered, selectedKey, onSelectKey]);

  const applyHit = useCallback(
    (key: string, flyOpts?: { minZoom?: number; duration?: number }) => {
      onSelectKey(key);
      const hit = filtered.find((r) => r.key === key) ?? null;
      flyToPanelBox(map, hit, { ...flyOpts, applyMapViewPadding });
    },
    [filtered, map, onSelectKey, applyMapViewPadding]
  );

  usePanelBoxMapHighlight(map, filtered, selectedKey, {
    onMapHits: ({ hits, coordinate }) => {
      if (hits.length <= 1) {
        clearMapHitPopup();
        if (hits[0]) applyHit(hits[0].key);
        return;
      }
      setMapHits(hits);
      overlayRef.current?.setPosition(coordinate);
    },
  });

  const handleSelect = (row: PanelBoxListItem) => {
    clearMapHitPopup();
    onSelectKey(row.key);
    flyToPanelBox(map, row, { applyMapViewPadding });
  };

  const handlePopupSelect = (key: string) => {
    clearMapHitPopup();
    applyHit(key, { minZoom: 18, duration: 400 });
  };

  return (
    <div className="flex h-full min-h-0 flex-col bg-background">
      {!embedded && (
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-border px-3 py-1.5">
          <span className="text-sm font-semibold text-foreground">분전함</span>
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
      )}

      <div className="shrink-0 space-y-2 border-b border-border px-2.5 py-2">
        <div className="relative min-w-0">
          <Search className="absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
          <input
            value={keyword}
            onChange={(e) => setKeyword(e.target.value)}
            placeholder="위치·관리번호 검색"
            className="h-8 w-full rounded border border-border bg-background pl-7 pr-2.5 text-xs outline-none focus:border-primary focus:ring-2 focus:ring-primary/25"
          />
        </div>
        <div className="flex items-center justify-between gap-2 text-[11px] text-muted-foreground">
          <span>
            {showLinkedLamps && selectedManageNo
              ? `연결 가로등 ${linkedLamps.length.toLocaleString('ko-KR')}개`
              : '목록'}
          </span>
          <button
            type="button"
            aria-pressed={showLinkedLamps}
            title="선택한 분전함에 연결된 가로등을 지도에 표시"
            onClick={() => setShowLinkedLamps((on) => !on)}
            className={cn(
              'shrink-0 rounded border px-2 py-1 text-[11px] font-medium leading-tight transition-colors',
              showLinkedLamps
                ? 'border-primary bg-primary/10 text-primary'
                : 'border-border bg-background text-muted-foreground hover:bg-muted/50'
            )}
          >
            연결 가로등
          </button>
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-auto scrollbar-thin">
        {loading && filtered.length === 0 ? (
          <p className="px-3 py-2.5 text-xs text-muted-foreground">불러오는 중...</p>
        ) : error ? (
          <p className="px-3 py-2.5 text-xs text-destructive">{error}</p>
        ) : filtered.length === 0 ? (
          <p className="px-3 py-2.5 text-xs text-muted-foreground">검색 결과가 없습니다.</p>
        ) : (
          <table className="w-full table-fixed border-collapse text-xs">
            <colgroup>
              <col />
              <col className="w-[9rem]" />
            </colgroup>
            <thead className="sticky top-0 z-[1] bg-muted/95 backdrop-blur-sm">
              <tr className="border-b border-border text-[11px] text-muted-foreground">
                <th className="px-2 py-2 text-left font-medium">위치</th>
                <th className="px-2 py-2 text-right font-medium">관리번호</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((row) => {
                const isSelected = row.key === selectedKey;
                const hasLocation = Boolean(row.location.trim()) && row.location !== '-';
                return (
                  <tr
                    key={row.key}
                    role="button"
                    tabIndex={0}
                    onClick={() => handleSelect(row)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        handleSelect(row);
                      }
                    }}
                    className={cn(
                      'cursor-pointer border-b border-border align-middle transition-colors',
                      isSelected
                        ? 'border-l-[3px] border-l-primary bg-primary/[0.11] ring-1 ring-inset ring-primary/20 hover:bg-primary/[0.14]'
                        : 'border-l-[3px] border-l-transparent hover:bg-muted/50'
                    )}
                  >
                    <td className="min-w-0 overflow-hidden px-2 py-2">
                      <p
                        className={cn(
                          'truncate text-sm font-medium leading-tight',
                          hasLocation ? 'text-foreground' : 'text-muted-foreground'
                        )}
                        title={row.location}
                      >
                        {hasLocation ? row.location : '(위치 없음)'}
                      </p>
                    </td>
                    <td
                      className="min-w-0 px-2 py-2 text-right text-[11px] text-muted-foreground"
                      title={row.manageNo}
                    >
                      <span className="block truncate">{row.manageNo || '—'}</span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      <RoadLightingListPager
        total={total}
        page={page}
        loading={loading}
        onPageChange={setPage}
      />

      {mapHits.length > 1 && popupElRef.current ? (
        <SecurityLightHitPopup
          hits={mapHits}
          selectedKey={selectedKey}
          portalTarget={popupElRef.current}
          onSelect={handlePopupSelect}
          onClose={clearMapHitPopup}
        />
      ) : null}
    </div>
  );
}
