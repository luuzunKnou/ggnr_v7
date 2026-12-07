'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type DragEvent } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Circle,
  Loader2,
  MapPinned,
  Palette,
  Pentagon,
  Plus,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import { call } from '@/lib/api';
import { cn } from '@/lib/utils';
import { Button } from '@/app/shadcnComponents/ui/button';
import { useMapContext } from '../../_mapComponents/MapContext';
import { getLegendGraphicUrl } from '../../_mapComponents/layerFactory/serviceLayerFactory';
import { canStartMapDrawInteraction } from '../../_mapComponents/mapDrawInteraction';
import { scheduleAnimateMapToCenter3857 } from '../../_mapComponents/config/mapAutoNavigation';
import { transformCoordinate } from '../../_mapComponents/services/coordinateService';
import type { IdentifyLayerResult } from '../../_mapComponents/hooks/useFeatureIdentify';
import { MyMapFieldsModal } from './MyMapFieldsModal';
import { MyMapStyleModal } from './MyMapStyleModal';
import { matchMyMapDropFiles } from './myMapConfig';

const ROW_ICON_BTN =
  'rounded p-0.5 text-muted-foreground transition-colors hover:bg-muted/60 hover:text-primary';

export type MyMapLayerRow = {
  tableName: string;
  layerKey: string;
  layerName: string;
  layerGroup: string;
  geomType: string;
  source: 'shp' | 'excel';
  coorStand: string;
};

type Props = {
  onClose: () => void;
  /** 패널에 Excel/SHP 묶음 드롭 시 생성 마법사 오픈 */
  onDropFiles?: (files: File[]) => void;
  selectedTableName: string | null;
  onSelectTableName: (tableName: string | null) => void;
  refreshKey?: number;
  /** 검색 결과 → 우측 데이터 패널 */
  onOpenDataPanel?: (tableName: string) => void;
};

type SearchTab = 'keyword' | 'shape' | 'boundary';
type SpatialTool = 'rectangle' | 'circle' | 'polygon';
type BoundaryBadge = { key: string; kind: 'emd' | 'ri'; code: string; label: string };

const KEYWORD_SEARCH_HEADER = '통합검색 결과';
const SPATIAL_SHAPE_SEARCH_HEADER = '도형검색 결과';
const BOUNDARY_SEARCH_HEADER = '행정경계 검색 결과';

const SHAPE_TOOLS: { id: SpatialTool; icon: typeof Square; label: string }[] = [
  { id: 'rectangle', icon: Square, label: '사각형' },
  { id: 'polygon', icon: Pentagon, label: '다각형' },
  { id: 'circle', icon: Circle, label: '원형' },
];

function totalFeatureHits(results: IdentifyLayerResult[]): number {
  return results.reduce((sum, r) => sum + (r.features?.length ?? 0), 0);
}

function firstDefineTableFromResults(results: IdentifyLayerResult[]): string | null {
  for (const r of results) {
    if ((r.features?.length ?? 0) > 0) return r.tableName;
  }
  return null;
}

export function MyMapListPanel({
  onClose,
  onDropFiles,
  selectedTableName,
  onSelectTableName,
  refreshKey = 0,
  onOpenDataPanel,
}: Props) {
  const mapContext = useMapContext();
  const visibleLayerNames = mapContext?.visibleLayerNames ?? new Set<string>();
  const setVisibleLayerNames = mapContext?.setVisibleLayerNames;
  const spatialFilterWkt = mapContext?.spatialFilterWkt ?? null;
  const setSpatialFilterWkt = mapContext?.setSpatialFilterWkt;
  const setSpatialFilteredLayerNames = mapContext?.setSpatialFilteredLayerNames;
  const spatialFilteredLayerNames = mapContext?.spatialFilteredLayerNames ?? null;
  const spatialDrawRequest = mapContext?.spatialDrawRequest;
  const setSpatialDrawRequest = mapContext?.setSpatialDrawRequest;
  const setIdentifyResultList = mapContext?.setIdentifyResultList;

  const [loading, setLoading] = useState(false);
  const [layers, setLayers] = useState<MyMapLayerRow[]>([]);
  const [expandedGroups, setExpandedGroups] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busyTable, setBusyTable] = useState<string | null>(null);
  const [failedLegendLayers, setFailedLegendLayers] = useState<Set<string>>(() => new Set());

  const [searchTab, setSearchTab] = useState<SearchTab>('keyword');
  const [keywordInput, setKeywordInput] = useState('');
  const [searchLoading, setSearchLoading] = useState(false);
  const [activeTool, setActiveTool] = useState<SpatialTool>('rectangle');
  const [emdOptions, setEmdOptions] = useState<{ code: string; name: string }[]>([]);
  const [riOptions, setRiOptions] = useState<{ code: string; name: string }[]>([]);
  const [emdSelected, setEmdSelected] = useState('');
  const [riSelected, setRiSelected] = useState('');
  const [boundaryBadges, setBoundaryBadges] = useState<BoundaryBadge[]>([]);
  const [fieldsModalTable, setFieldsModalTable] = useState<string | null>(null);
  const [styleModalTable, setStyleModalTable] = useState<string | null>(null);
  /** 스타일 저장 후 범례·WMS 캐시 갱신 */
  const [legendBust, setLegendBust] = useState(0);
  const [fileDragOver, setFileDragOver] = useState(false);
  const fileDragDepthRef = useRef(0);

  const isSpatialSearchActive = !!(spatialFilterWkt || spatialDrawRequest);
  const fieldsModalLayer = fieldsModalTable
    ? layers.find((l) => l.tableName === fieldsModalTable)
    : undefined;
  const styleModalLayer = styleModalTable
    ? layers.find((l) => l.tableName === styleModalTable)
    : undefined;
  const onOpenDataPanelRef = useRef(onOpenDataPanel);
  onOpenDataPanelRef.current = onOpenDataPanel;

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await call('', 'POST', {
        service: 'myMapService',
        action: 'listMyLayers',
        params: { q: '' },
      });
      const data = res?.data ?? res;
      setLayers(Array.isArray(data?.layers) ? data.layers : []);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      setLayers([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load, refreshKey]);

  const groups = useMemo(() => {
    const map = new Map<string, MyMapLayerRow[]>();
    for (const layer of layers) {
      if (spatialFilteredLayerNames && !spatialFilteredLayerNames.has(layer.tableName)) continue;
      const g = layer.layerGroup || '나의지도';
      if (!map.has(g)) map.set(g, []);
      map.get(g)!.push(layer);
    }
    return [...map.entries()].map(([name, rows]) => ({ id: name, name, layers: rows }));
  }, [layers, spatialFilteredLayerNames]);

  useEffect(() => {
    if (groups.length === 0) return;
    setExpandedGroups((prev) => {
      const known = new Set(prev);
      const next = [...prev];
      for (const g of groups) {
        if (!known.has(g.id)) next.push(g.id);
      }
      return next;
    });
  }, [groups]);

  const allTableNames = useMemo(() => layers.map((l) => l.tableName), [layers]);
  const visibleSearchTableNames = useMemo(
    () => allTableNames.filter((t) => visibleLayerNames.has(t)),
    [allTableNames, visibleLayerNames]
  );
  const visibleSearchTableNamesRef = useRef(visibleSearchTableNames);
  visibleSearchTableNamesRef.current = visibleSearchTableNames;

  const visibleLayerTargets = useMemo(
    () =>
      layers
        .filter((l) => visibleLayerNames.has(l.tableName))
        .map((l) => ({ name: l.tableName, table: l.tableName, rowFilter: null as string | null })),
    [layers, visibleLayerNames]
  );
  const visibleLayerTargetsRef = useRef(visibleLayerTargets);
  visibleLayerTargetsRef.current = visibleLayerTargets;

  type PendingGeometrySearch = { wkt: string; listHeader?: string };
  const pendingGeometrySearchRef = useRef<PendingGeometrySearch | null>(null);

  const toggleGroup = useCallback((groupId: string) => {
    setExpandedGroups((prev) =>
      prev.includes(groupId) ? prev.filter((id) => id !== groupId) : [...prev, groupId]
    );
  }, []);

  const setLayerVisible = useCallback(
    (tableName: string, checked: boolean) => {
      if (!setVisibleLayerNames || !tableName) return;
      setVisibleLayerNames((prev) => {
        const next = new Set(prev);
        if (checked) next.add(tableName);
        else next.delete(tableName);
        return next;
      });
    },
    [setVisibleLayerNames]
  );

  /** 상세 열 때 해당 레이어 가시성도 자동 ON */
  const selectLayerForDetail = useCallback(
    (tableName: string) => {
      onSelectTableName(tableName);
      setLayerVisible(tableName, true);
    },
    [onSelectTableName, setLayerVisible]
  );

  const setGroupVisible = useCallback(
    (rows: MyMapLayerRow[], checked: boolean) => {
      if (!setVisibleLayerNames) return;
      setVisibleLayerNames((prev) => {
        const next = new Set(prev);
        for (const row of rows) {
          if (checked) next.add(row.tableName);
          else next.delete(row.tableName);
        }
        return next;
      });
    },
    [setVisibleLayerNames]
  );

  const applySearchToRightPanel = useCallback(
    (results: IdentifyLayerResult[], listHeaderLabel: string) => {
      const hits = totalFeatureHits(results);
      const firstFromHits = firstDefineTableFromResults(results);
      const visibleTables = visibleSearchTableNamesRef.current;
      const fallbackTable = firstFromHits ?? (visibleTables.length > 0 ? visibleTables[0]! : null);
      if (hits === 0 || !firstFromHits) {
        if (fallbackTable) {
          setIdentifyResultList?.({
            coordinate: [0, 0],
            results: hits === 0 ? [] : results,
            listHeaderLabel,
          });
          onOpenDataPanelRef.current?.(fallbackTable);
        } else {
          setIdentifyResultList?.(null);
        }
        return;
      }
      setIdentifyResultList?.({
        coordinate: [0, 0],
        results,
        listHeaderLabel,
      });
      onOpenDataPanelRef.current?.(firstFromHits);
    },
    [setIdentifyResultList]
  );

  const runGeometrySearchToPanel = useCallback(
    (wkt: string, listHeader?: string) => {
      const header = listHeader ?? SPATIAL_SHAPE_SEARCH_HEADER;
      const tables = visibleSearchTableNamesRef.current;
      if (!wkt.trim() || tables.length === 0) return;
      setSearchLoading(true);
      void call('', 'POST', {
        service: 'standardService',
        action: 'searchDefineLayersByGeometry',
        params: { wkt, srid: 5181, tables, schema: 'layer' },
      })
        .then((res) => {
          const data = res?.data ?? res;
          const results = Array.isArray(data?.results) ? (data.results as IdentifyLayerResult[]) : [];
          applySearchToRightPanel(results, header);
        })
        .catch(() => setIdentifyResultList?.(null))
        .finally(() => setSearchLoading(false));
    },
    [applySearchToRightPanel, setIdentifyResultList]
  );

  const queueOrRunGeometrySearchToPanel = useCallback(
    (wkt: string, listHeader?: string) => {
      if (!wkt.trim()) return;
      const tables = visibleSearchTableNamesRef.current;
      if (tables.length === 0) {
        pendingGeometrySearchRef.current = { wkt, listHeader };
        setSearchLoading(true);
        return;
      }
      pendingGeometrySearchRef.current = null;
      runGeometrySearchToPanel(wkt, listHeader);
    },
    [runGeometrySearchToPanel]
  );

  useEffect(() => {
    const p = pendingGeometrySearchRef.current;
    if (!p?.wkt || visibleSearchTableNames.length === 0) return;
    pendingGeometrySearchRef.current = null;
    runGeometrySearchToPanel(p.wkt, p.listHeader);
  }, [visibleSearchTableNames, runGeometrySearchToPanel]);

  const applySpatialSearchFromWkt5181 = useCallback(
    (wkt: string, options?: { skipLayerListFilter?: boolean; listHeader?: string }) => {
      if (!setSpatialFilterWkt) return;
      setSpatialFilterWkt(wkt);
      queueOrRunGeometrySearchToPanel(wkt, options?.listHeader);
      if (options?.skipLayerListFilter) {
        setSpatialFilteredLayerNames?.(null);
        return;
      }
      if (!setSpatialFilteredLayerNames) return;
      const targets = visibleLayerTargetsRef.current;
      if (targets.length === 0) return;
      void call('', 'POST', {
        service: 'standardService',
        action: 'getLayersInGeometry',
        params: { wkt, srid: 5181, layerTargets: targets, schema: 'layer' },
      })
        .then((res) => {
          const data = res?.data ?? res;
          const found = Array.isArray(data?.layers)
            ? (data.layers as { tableName: string; count: number }[])
            : [];
          setSpatialFilteredLayerNames(new Set(found.map((l) => l.tableName)));
        })
        .catch(() => setSpatialFilteredLayerNames?.(null));
    },
    [setSpatialFilterWkt, setSpatialFilteredLayerNames, queueOrRunGeometrySearchToPanel]
  );

  const moveMapToCenter = useCallback(
    (center: { x: number; y: number } | null) => {
      if (!center) return;
      const map = mapContext?.mapInstanceRef?.current;
      if (!map) return;
      const center3857 = transformCoordinate([center.x, center.y], 'EPSG:5181', 'EPSG:3857');
      if (!center3857) return;
      scheduleAnimateMapToCenter3857(map, center3857 as [number, number], map.getView().getZoom() ?? 14, {
        applyMapViewPadding: () => mapContext?.applyMapViewPaddingRef?.current?.(),
      });
    },
    [mapContext?.applyMapViewPaddingRef, mapContext?.mapInstanceRef]
  );

  const clearSpatialFilter = useCallback(() => {
    pendingGeometrySearchRef.current = null;
    setSearchLoading(false);
    setIdentifyResultList?.(null);
    setSearchTab('shape');
    setActiveTool('rectangle');
    setSpatialFilterWkt?.(null);
    setSpatialFilteredLayerNames?.(null);
    setSpatialDrawRequest?.(null);
    setEmdSelected('');
    setRiSelected('');
    setBoundaryBadges([]);
  }, [setIdentifyResultList, setSpatialFilterWkt, setSpatialFilteredLayerNames, setSpatialDrawRequest]);

  const startSpatialDraw = useCallback(
    (type: SpatialTool) => {
      if (!setSpatialDrawRequest || !setSpatialFilterWkt || !setSpatialFilteredLayerNames) return;
      if (!canStartMapDrawInteraction(mapContext, 'spatialSearch')) return;
      if (visibleLayerTargetsRef.current.length === 0) {
        window.alert(
          '검색할 레이어가 켜져 있지 않습니다. 아래 목록에서 레이어 체크박스를 켠 뒤 다시 그리세요.'
        );
        return;
      }
      setSearchTab('shape');
      setActiveTool(type);
      setSpatialDrawRequest({
        type,
        onComplete: (wkt5181: string) => {
          applySpatialSearchFromWkt5181(wkt5181);
        },
      });
    },
    [setSpatialDrawRequest, setSpatialFilterWkt, setSpatialFilteredLayerNames, mapContext, applySpatialSearchFromWkt5181]
  );

  const runKeywordSearch = useCallback(() => {
    const kw = keywordInput.trim();
    if (!kw) {
      window.alert('검색어를 입력하세요.');
      return;
    }
    const tables = visibleSearchTableNamesRef.current;
    if (tables.length === 0) {
      window.alert(
        '검색할 레이어가 켜져 있지 않습니다. 아래 목록에서 레이어 체크박스를 켠 뒤 다시 검색하세요.'
      );
      return;
    }
    setSearchLoading(true);
    setSearchTab('keyword');
    void call('', 'POST', {
      service: 'standardService',
      action: 'searchDefineLayersByKeyword',
      params: { keyword: kw, tables, schema: 'layer' },
    })
      .then((res) => {
        const data = res?.data ?? res;
        const results = Array.isArray(data?.results) ? (data.results as IdentifyLayerResult[]) : [];
        applySearchToRightPanel(results, KEYWORD_SEARCH_HEADER);
      })
      .catch(() => setIdentifyResultList?.(null))
      .finally(() => setSearchLoading(false));
  }, [keywordInput, applySearchToRightPanel, setIdentifyResultList]);

  const addBoundaryBadgeFromDraft = useCallback(() => {
    if (riSelected) {
      const label = riOptions.find((o) => o.code === riSelected)?.name ?? riSelected;
      const key = `ri:${riSelected}`;
      setBoundaryBadges((prev) =>
        prev.some((b) => b.key === key)
          ? prev
          : [...prev, { key, kind: 'ri', code: riSelected, label }]
      );
      return;
    }
    if (!emdSelected) {
      window.alert('읍면동 또는 리를 선택하세요.');
      return;
    }
    const label = emdOptions.find((o) => o.code === emdSelected)?.name ?? emdSelected;
    const key = `emd:${emdSelected}`;
    setBoundaryBadges((prev) =>
      prev.some((b) => b.key === key)
        ? prev
        : [...prev, { key, kind: 'emd', code: emdSelected, label }]
    );
  }, [riSelected, emdSelected, riOptions, emdOptions]);

  const runBoundaryBadgeSearch = useCallback(async () => {
    if (boundaryBadges.length === 0) {
      window.alert('추가된 읍면동·리가 없습니다. 선택 후 + 를 눌러 추가하세요.');
      return;
    }
    if (!setSpatialFilterWkt) return;
    if (visibleSearchTableNamesRef.current.length === 0) {
      window.alert(
        '검색할 레이어가 켜져 있지 않습니다. 아래 목록에서 레이어 체크박스를 켠 뒤 다시 검색하세요.'
      );
      return;
    }
    setSearchLoading(true);
    setSearchTab('boundary');
    try {
      const wktParts: string[] = [];
      let lastCenter: { x: number; y: number } | null = null;
      for (const b of boundaryBadges) {
        const res = await call('', 'POST', {
          service: 'devTestService',
          action: b.kind === 'emd' ? 'getEmdGeometry' : 'getRiGeometry',
          params: b.kind === 'emd' ? { emdCode: b.code } : { riCode: b.code },
        });
        const data = res?.data ?? res;
        const w = data?.wkt != null ? String(data.wkt).trim() : '';
        if (w) {
          wktParts.push(w);
          const c = data?.center as { x?: number; y?: number } | null | undefined;
          if (c?.x != null && c?.y != null) lastCenter = { x: Number(c.x), y: Number(c.y) };
        }
      }
      if (wktParts.length === 0) {
        setSearchLoading(false);
        return;
      }
      let unionWkt: string | null = wktParts[0] ?? null;
      let center: { x: number; y: number } | null = lastCenter;
      if (wktParts.length > 1) {
        const ures = await call('', 'POST', {
          service: 'devTestService',
          action: 'unionWkts5181',
          params: { wkts: wktParts },
        });
        const udata = ures?.data ?? ures;
        unionWkt = udata?.wkt != null ? String(udata.wkt).trim() : null;
        const uc = udata?.center as { x?: number; y?: number } | null | undefined;
        if (uc?.x != null && uc?.y != null) center = { x: Number(uc.x), y: Number(uc.y) };
      }
      if (!unionWkt) {
        setSearchLoading(false);
        return;
      }
      setSpatialFilterWkt(unionWkt);
      moveMapToCenter(center);
      applySpatialSearchFromWkt5181(unionWkt, {
        skipLayerListFilter: true,
        listHeader: BOUNDARY_SEARCH_HEADER,
      });
    } catch {
      setSearchLoading(false);
    }
  }, [boundaryBadges, setSpatialFilterWkt, applySpatialSearchFromWkt5181, moveMapToCenter]);

  useEffect(() => {
    let cancelled = false;
    call('', 'POST', { service: 'devTestService', action: 'getEmdRiOptions', params: {} })
      .then((res) => {
        if (cancelled) return;
        const data = res?.data ?? res;
        setEmdOptions(Array.isArray(data?.emd) ? data.emd : []);
      })
      .catch(() => {
        if (!cancelled) setEmdOptions([]);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (searchTab !== 'boundary' || !emdSelected) {
      setRiOptions([]);
      setRiSelected('');
      return;
    }
    let cancelled = false;
    call('', 'POST', {
      service: 'devTestService',
      action: 'getRiOptionsByEmd',
      params: { emdCode: emdSelected },
    })
      .then((res) => {
        if (cancelled) return;
        const data = res?.data ?? res;
        setRiOptions(Array.isArray(data?.ri) ? data.ri : []);
      })
      .catch(() => {
        if (!cancelled) setRiOptions([]);
      });
    return () => {
      cancelled = true;
    };
  }, [searchTab, emdSelected]);

  useEffect(() => {
    return () => {
      pendingGeometrySearchRef.current = null;
      setSpatialFilterWkt?.(null);
      setSpatialFilteredLayerNames?.(null);
      setSpatialDrawRequest?.(null);
      setIdentifyResultList?.(null);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- 언마운트 정리만
  }, []);

  const handleDelete = async (tableName: string) => {
    if (!window.confirm('이 레이어를 삭제할까요? 지도·데이터도 함께 제거됩니다.')) return;
    setBusyTable(tableName);
    try {
      await call('', 'POST', {
        service: 'myMapService',
        action: 'deleteMyLayer',
        params: { tableName },
      });
      if (selectedTableName === tableName) onSelectTableName(null);
      setVisibleLayerNames?.((prev) => {
        if (!prev.has(tableName)) return prev;
        const next = new Set(prev);
        next.delete(tableName);
        return next;
      });
      await load();
    } catch (e) {
      window.alert(e instanceof Error ? e.message : String(e));
    } finally {
      setBusyTable(null);
    }
  };

  const onLegendError = useCallback((tableName: string) => {
    setFailedLegendLayers((prev) => {
      if (prev.has(tableName)) return prev;
      const next = new Set(prev);
      next.add(tableName);
      return next;
    });
  }, []);

  const handlePanelDragEnter = useCallback((e: DragEvent) => {
    if (![...e.dataTransfer.types].includes('Files')) return;
    e.preventDefault();
    e.stopPropagation();
    fileDragDepthRef.current += 1;
    setFileDragOver(true);
  }, []);

  const handlePanelDragLeave = useCallback((e: DragEvent) => {
    if (![...e.dataTransfer.types].includes('Files')) return;
    e.preventDefault();
    e.stopPropagation();
    fileDragDepthRef.current = Math.max(0, fileDragDepthRef.current - 1);
    if (fileDragDepthRef.current === 0) setFileDragOver(false);
  }, []);

  const handlePanelDragOver = useCallback((e: DragEvent) => {
    if (![...e.dataTransfer.types].includes('Files')) return;
    e.preventDefault();
    e.stopPropagation();
    e.dataTransfer.dropEffect = 'copy';
  }, []);

  const handlePanelDrop = useCallback(
    (e: DragEvent) => {
      e.preventDefault();
      e.stopPropagation();
      fileDragDepthRef.current = 0;
      setFileDragOver(false);
      const matched = matchMyMapDropFiles(e.dataTransfer.files);
      if (!matched) {
        const n = e.dataTransfer.files?.length ?? 0;
        if (n > 0) {
          window.alert('shp·shx·dbf 파일 혹은 Excel 파일 업로드를 지원합니다.');
        }
        return;
      }
      onDropFiles?.(matched);
    },
    [onDropFiles]
  );

  return (
    <div
      className={cn(
        'relative flex h-full min-h-0 flex-col bg-background opacity-[0.95]',
        fileDragOver && 'ring-2 ring-inset ring-primary'
      )}
      onDragEnter={handlePanelDragEnter}
      onDragLeave={handlePanelDragLeave}
      onDragOver={handlePanelDragOver}
      onDrop={handlePanelDrop}
    >
      {fileDragOver && (
        <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center bg-primary/10">
          <p className="rounded-md border border-primary/40 bg-background px-3 py-2 text-[12px] font-medium text-primary">
            Excel 또는 SHP 묶음을 놓으면 업로드
          </p>
        </div>
      )}
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-border px-3 py-2">
        <div className="flex min-w-0 items-center gap-2">
          <MapPinned className="h-4 w-4 shrink-0 text-primary" aria-hidden />
          <h2 className="truncate text-sm font-semibold">나의지도</h2>
        </div>
        <Button type="button" variant="ghost" size="icon" className="h-7 w-7" onClick={onClose} aria-label="닫기">
          <X className="h-4 w-4" />
        </Button>
      </div>

      <div className="shrink-0 border-b border-border bg-background px-4 py-3">
        <div className="mb-2 flex rounded-md border border-border bg-muted/30 p-0.5">
          <button
            type="button"
            onClick={() => setSearchTab('keyword')}
            className={cn(
              'flex-1 rounded py-1.5 text-[11px] font-medium transition-colors',
              searchTab === 'keyword'
                ? 'bg-background text-primary shadow-sm'
                : 'text-muted-foreground hover:text-foreground'
            )}
          >
            통합검색
          </button>
          <button
            type="button"
            onClick={() => setSearchTab('shape')}
            className={cn(
              'flex-1 rounded py-1.5 text-[11px] font-medium transition-colors',
              searchTab === 'shape'
                ? 'bg-background text-primary shadow-sm'
                : 'text-muted-foreground hover:text-foreground'
            )}
          >
            도형검색
          </button>
          <button
            type="button"
            onClick={() => setSearchTab('boundary')}
            className={cn(
              'flex-1 rounded px-0.5 py-1.5 text-[10px] font-medium leading-tight transition-colors',
              searchTab === 'boundary'
                ? 'bg-background text-primary shadow-sm'
                : 'text-muted-foreground hover:text-foreground'
            )}
          >
            행정경계 검색
          </button>
        </div>

        {searchTab === 'keyword' && (
          <div className="flex items-stretch gap-2">
            <input
              type="search"
              value={keywordInput}
              onChange={(e) => setKeywordInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') runKeywordSearch();
              }}
              placeholder="레이어 속성 검색"
              className="min-w-0 flex-1 rounded-md border border-border bg-background px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none focus:ring-1 focus:ring-primary/25"
            />
            <button
              type="button"
              onClick={runKeywordSearch}
              disabled={searchLoading}
              className="inline-flex shrink-0 items-center gap-1 rounded-md border border-primary bg-primary px-3 py-2 text-sm font-medium text-white transition-colors hover:bg-primary/90 disabled:opacity-50"
            >
              <Search className="h-4 w-4 shrink-0" strokeWidth={2} aria-hidden />
              검색
            </button>
          </div>
        )}

        {searchTab === 'shape' && (
          <div className="flex w-full items-stretch gap-2">
            {SHAPE_TOOLS.map((tool) => {
              const ToolIcon = tool.icon;
              const isActive = isSpatialSearchActive && activeTool === tool.id;
              return (
                <button
                  key={tool.id}
                  type="button"
                  onClick={() => startSpatialDraw(tool.id)}
                  disabled={searchLoading}
                  className={cn(
                    'flex min-w-0 flex-1 flex-col items-center justify-center gap-1 rounded border bg-background py-2 transition-colors disabled:opacity-50',
                    isActive
                      ? 'border-primary text-primary'
                      : 'border-border text-muted-foreground hover:border-border hover:text-foreground'
                  )}
                  title={`지도에 ${tool.label} 그리기`}
                >
                  <ToolIcon className="h-5 w-5 shrink-0" strokeWidth={2} />
                </button>
              );
            })}
            <button
              type="button"
              onClick={clearSpatialFilter}
              className={cn(
                'flex min-w-0 flex-1 flex-col items-center justify-center gap-1 rounded border bg-background py-2 transition-colors',
                spatialFilterWkt
                  ? 'border-amber-300 text-amber-600 hover:border-amber-400'
                  : 'border-border text-muted-foreground hover:border-border hover:text-primary'
              )}
              title="초기화"
            >
              <RefreshCw className="h-5 w-5 shrink-0" strokeWidth={2} />
            </button>
          </div>
        )}

        {searchTab === 'boundary' && (
          <div className="space-y-2">
            <div className="flex items-end gap-2">
              <div className="min-w-0 flex-1">
                <select
                  value={emdSelected}
                  onChange={(e) => {
                    setEmdSelected(e.target.value);
                    setRiSelected('');
                  }}
                  disabled={searchLoading}
                  className="h-9 w-full rounded-md border border-border bg-background px-3 py-1.5 text-sm focus:border-primary focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/30 disabled:opacity-50"
                >
                  <option value="">읍면동 선택</option>
                  {emdOptions.map((opt) => (
                    <option key={opt.code} value={opt.code}>
                      {opt.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="min-w-0 flex-1">
                <select
                  value={riSelected}
                  onChange={(e) => setRiSelected(e.target.value)}
                  disabled={!emdSelected || searchLoading}
                  className="h-9 w-full rounded-md border border-border bg-background px-3 py-1.5 text-sm focus:border-primary focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/30 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  <option value="">리 선택</option>
                  {riOptions.map((opt) => (
                    <option key={opt.code} value={opt.code}>
                      {opt.name}
                    </option>
                  ))}
                </select>
              </div>
              <button
                type="button"
                title="선택 항목을 목록에 추가"
                onClick={addBoundaryBadgeFromDraft}
                disabled={searchLoading}
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-primary bg-primary text-white transition-colors hover:bg-primary/90 disabled:opacity-50"
              >
                <Plus className="h-4 w-4" strokeWidth={2} aria-hidden />
              </button>
            </div>
            {boundaryBadges.length > 0 && (
              <div className="grid grid-cols-4 gap-x-1 gap-y-1.5">
                {boundaryBadges.map((b) => (
                  <span
                    key={b.key}
                    className="flex min-h-[1.375rem] w-full min-w-0 max-w-full items-center justify-center gap-0.5 rounded-full border border-primary/25 bg-primary/8 py-0.5 pl-1 pr-0.5 text-[11px] leading-none text-foreground"
                  >
                    <span className="min-w-0 max-w-[3em] flex-1 truncate text-center" title={b.label}>
                      {b.label}
                    </span>
                    <button
                      type="button"
                      title="목록에서 제거"
                      onClick={() => setBoundaryBadges((prev) => prev.filter((x) => x.key !== b.key))}
                      className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-primary/15 hover:text-primary"
                    >
                      <X className="h-2.5 w-2.5" strokeWidth={2} aria-hidden />
                    </button>
                  </span>
                ))}
              </div>
            )}
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => void runBoundaryBadgeSearch()}
                disabled={searchLoading || boundaryBadges.length === 0}
                className="min-h-9 flex-1 rounded-md border border-primary bg-primary py-2 text-sm font-medium text-white transition-colors hover:bg-primary/90 disabled:opacity-50"
              >
                검색
              </button>
              <button
                type="button"
                title="선택·목록·지도 필터 초기화"
                onClick={clearSpatialFilter}
                disabled={searchLoading}
                className="min-h-9 flex-1 rounded-md border border-border bg-background py-2 text-sm text-muted-foreground transition-colors hover:border-border hover:text-primary disabled:opacity-50"
              >
                초기화
              </button>
            </div>
          </div>
        )}

        {searchLoading && (
          <div className="mt-2 shrink-0 border-t border-border bg-muted/30 px-1 py-1.5 text-center text-[11px] text-muted-foreground">
            검색 중…
          </div>
        )}
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden">
        {loading ? (
          <div className="flex items-center justify-center gap-2 px-4 py-6 text-sm text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" />
            불러오는 중…
          </div>
        ) : error ? (
          <div className="px-4 py-6 text-center text-sm text-destructive">{error}</div>
        ) : groups.length === 0 || groups.every((g) => g.layers.length === 0) ? (
          <div className="px-4 py-6 text-center text-sm text-muted-foreground">
            {spatialFilteredLayerNames
              ? '선택한 도형 안에 포함된 데이터가 없습니다.'
              : '등록된 레이어가 없습니다.'}
          </div>
        ) : (
          groups.map((group) => {
            const isGroupOpen = expandedGroups.includes(group.id);
            const hasActiveLayer = group.layers.some((l) => selectedTableName === l.tableName);
            const groupCount = group.layers.length;
            const groupVisibleCount = group.layers.filter((l) => visibleLayerNames.has(l.tableName)).length;

            return (
              <div
                key={group.id}
                className={cn(
                  'border-b border-border border-l-4',
                  hasActiveLayer ? 'border-l-primary' : 'border-l-border'
                )}
              >
                <div
                  className={cn(
                    'flex w-full items-center gap-2 px-2 py-[0.35rem] transition-colors hover:bg-muted/50',
                    hasActiveLayer && 'bg-primary/8'
                  )}
                >
                  <button
                    type="button"
                    onClick={() => toggleGroup(group.id)}
                    className="flex min-w-0 flex-1 items-center gap-1 text-left"
                  >
                    {isGroupOpen ? (
                      <ChevronDown
                        className={cn(
                          'h-3.5 w-3.5 shrink-0',
                          hasActiveLayer ? 'text-primary' : 'text-muted-foreground'
                        )}
                      />
                    ) : (
                      <ChevronRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                    )}
                    <span
                      className={cn(
                        'text-[12px] font-normal',
                        hasActiveLayer ? 'text-primary' : 'text-foreground'
                      )}
                    >
                      {group.name}
                    </span>
                    <span
                      className={cn(
                        'text-[11px]',
                        hasActiveLayer ? 'text-primary/70' : 'text-muted-foreground'
                      )}
                    >
                      ({groupCount}개)
                    </span>
                  </button>
                  <input
                    type="checkbox"
                    checked={groupCount > 0 && groupVisibleCount === groupCount}
                    ref={(el) => {
                      if (el) el.indeterminate = groupVisibleCount > 0 && groupVisibleCount < groupCount;
                    }}
                    onChange={(e) => setGroupVisible(group.layers, e.target.checked)}
                    onClick={(e) => e.stopPropagation()}
                    className="h-3.5 w-3.5 shrink-0 cursor-pointer rounded border-border text-primary focus:ring-primary/30"
                    title="그룹 전체 켜기/끄기"
                  />
                </div>

                {isGroupOpen && (
                  <div className={cn(hasActiveLayer ? 'bg-primary/3' : 'bg-muted/30')}>
                    {group.layers.map((layer) => {
                      const isActive = selectedTableName === layer.tableName;
                      const isVisible = visibleLayerNames.has(layer.tableName);
                      const busy = busyTable === layer.tableName;

                      return (
                        <div
                          key={layer.tableName}
                          role="button"
                          tabIndex={0}
                          onClick={() => selectLayerForDetail(layer.tableName)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              selectLayerForDetail(layer.tableName);
                            }
                          }}
                          className={cn(
                            'flex w-full cursor-pointer items-center gap-1 py-1 pl-4 pr-2 transition-colors hover:bg-muted/50',
                            isActive && 'bg-primary/5'
                          )}
                        >
                          {failedLegendLayers.has(layer.tableName) ? (
                            <span
                              className="h-5 w-5 shrink-0 rounded border border-border bg-muted"
                              aria-hidden
                            />
                          ) : (
                            <img
                              src={`${getLegendGraphicUrl(layer.tableName, layer.tableName)}${legendBust ? `&t=${legendBust}` : ''}`}
                              alt=""
                              className="h-5 w-5 shrink-0 rounded border border-border object-contain"
                              onError={() => onLegendError(layer.tableName)}
                            />
                          )}
                          <div className="flex min-h-[1rem] min-w-0 flex-1 items-center gap-1 text-left">
                            <span
                              className={cn(
                                'truncate text-[11px] font-normal',
                                isActive ? 'text-primary' : 'text-foreground'
                              )}
                            >
                              {layer.layerName}
                            </span>
                            <span
                              className={cn(
                                'shrink-0 text-[11px]',
                                isActive ? 'text-primary/60' : 'text-muted-foreground'
                              )}
                            >
                              ({layer.source.toUpperCase()})
                            </span>
                          </div>
                          <div
                            className="flex shrink-0 items-center gap-1"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <button
                              type="button"
                              className={ROW_ICON_BTN}
                              title="필드 설정"
                              onClick={() => setFieldsModalTable(layer.tableName)}
                              disabled={busy}
                            >
                              <SlidersHorizontal className="h-3.5 w-3.5" strokeWidth={1.5} />
                            </button>
                            <button
                              type="button"
                              className={ROW_ICON_BTN}
                              title="스타일 설정"
                              onClick={() => setStyleModalTable(layer.tableName)}
                              disabled={busy}
                            >
                              <Palette className="h-3.5 w-3.5" strokeWidth={1.5} />
                            </button>
                            <button
                              type="button"
                              className={cn(ROW_ICON_BTN, 'hover:text-destructive')}
                              title="삭제"
                              onClick={() => void handleDelete(layer.tableName)}
                              disabled={busy}
                            >
                              {busy ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              ) : (
                                <Trash2 className="h-3.5 w-3.5" strokeWidth={1.5} />
                              )}
                            </button>
                            <input
                              type="checkbox"
                              checked={isVisible}
                              onChange={(e) => {
                                e.stopPropagation();
                                setLayerVisible(layer.tableName, e.target.checked);
                              }}
                              onClick={(e) => e.stopPropagation()}
                              className="h-3.5 w-3.5 shrink-0 cursor-pointer rounded border-border text-primary focus:ring-primary/30"
                              title="레이어 켜기/끄기"
                              disabled={busy}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      <MyMapFieldsModal
        open={Boolean(fieldsModalTable)}
        tableName={fieldsModalTable}
        layerTitle={fieldsModalLayer?.layerName}
        onOpenChange={(next) => {
          if (!next) setFieldsModalTable(null);
        }}
        onChanged={() => void load()}
      />
      <MyMapStyleModal
        open={Boolean(styleModalTable)}
        tableName={styleModalTable}
        layerTitle={styleModalLayer?.layerName}
        onOpenChange={(next) => {
          if (!next) setStyleModalTable(null);
        }}
        onChanged={() => {
          const table = styleModalTable;
          setLegendBust(Date.now());
          setFailedLegendLayers((prev) => {
            if (!table || !prev.has(table)) return prev;
            const next = new Set(prev);
            next.delete(table);
            return next;
          });
          // WMS 타일 갱신 — 잠깐 끄고 다시 켜기
          if (table && setVisibleLayerNames && visibleLayerNames.has(table)) {
            setVisibleLayerNames((prev) => {
              const next = new Set(prev);
              next.delete(table);
              return next;
            });
            window.setTimeout(() => {
              setVisibleLayerNames((prev) => new Set(prev).add(table));
            }, 50);
          }
          void load();
        }}
      />
    </div>
  );
}
