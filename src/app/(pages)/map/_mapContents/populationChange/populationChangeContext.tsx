'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import {
  ensureWhoForTopic,
  loadPopulationRichData,
  queryGridMetrics,
  queryValueByDongName,
  queryValueByGridId,
} from './populationChangeQuery';
import {
  viewsForWho,
  type PopulationGridView,
  type PopulationMapUnit,
  type PopulationMetricTopic,
  type PopulationSpatialTypeId,
  type PopulationTopic,
  type PopulationWhoId,
} from './populationChangeConfig';
import { usePopulationChangeDongLayer } from './usePopulationChangeDongLayer';
import { usePopulationChangeGridLayer } from './usePopulationChangeGridLayer';
import { usePopulationChangeTypeLayer } from './usePopulationChangeTypeLayer';

type RichData = Awaited<ReturnType<typeof loadPopulationRichData>>;

type PopulationChangeContextValue = {
  open: boolean;
  topic: PopulationTopic;
  setTopic: (topic: PopulationTopic) => void;
  who: PopulationWhoId;
  setWho: (who: PopulationWhoId) => void;
  mapUnit: PopulationMapUnit;
  setMapUnit: (unit: PopulationMapUnit) => void;
  gridView: PopulationGridView;
  setGridView: (view: PopulationGridView) => void;
  settleType: PopulationSpatialTypeId | null;
  setSettleType: (id: PopulationSpatialTypeId | null) => void;
  selectedGridCd: string | null;
  selectedDong: string | null;
  selectedDongs: string[];
  setSelectedDong: (name: string | null) => void;
  selectGrid: (
    gridCd: string | null,
    dongs?: string[] | string | null,
    opts?: { scrollList?: boolean }
  ) => void;
  /** 지도에서 격자 선택 시만 증가 — 상세 목록 스크롤 트리거 */
  gridListScrollKey: number;
  richData: RichData | null;
  richError: boolean;
  mapChoroplethEnabled: boolean;
  valueByGridId: Map<string, number>;
  valueByDongName: Map<string, number>;
};

const PopulationChangeContext = createContext<PopulationChangeContextValue | null>(null);

function normalizeDongs(dongs?: string[] | string | null): string[] {
  if (dongs == null) return [];
  if (typeof dongs === 'string') {
    const t = dongs.trim();
    return t ? [t] : [];
  }
  return [...new Set(dongs.map((d) => d.trim()).filter(Boolean))];
}

export function PopulationChangeProvider({
  open,
  children,
}: {
  open: boolean;
  children: ReactNode;
}) {
  const [topic, setTopicState] = useState<PopulationTopic>('resident');
  const [who, setWhoState] = useState<PopulationWhoId>('all');
  const [mapUnit, setMapUnit] = useState<PopulationMapUnit>('dong');
  const [gridView, setGridViewState] = useState<PopulationGridView>('delta');
  const [settleType, setSettleType] = useState<PopulationSpatialTypeId | null>(null);
  const [selectedGridCd, setSelectedGridCdState] = useState<string | null>(null);
  const [selectedDongs, setSelectedDongs] = useState<string[]>([]);
  const [gridListScrollKey, setGridListScrollKey] = useState(0);
  const [richData, setRichData] = useState<RichData | null>(null);
  const [richError, setRichError] = useState(false);

  const selectedDong = selectedDongs[0] ?? null;
  const metricTopic: PopulationMetricTopic | null = topic === 'settleType' ? null : topic;

  /** 패널 종료 시 선택·상세 초기화 → 다시 열면 동구 전체 */
  useEffect(() => {
    if (open) return;
    setSelectedGridCdState(null);
    setSelectedDongs([]);
    setSettleType(null);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    void loadPopulationRichData()
      .then((data) => {
        if (!cancelled) {
          setRichData(data);
          setRichError(false);
        }
      })
      .catch(() => {
        if (!cancelled) setRichError(true);
      });
    return () => {
      cancelled = true;
    };
  }, [open]);

  const setTopic = useCallback((next: PopulationTopic) => {
    setTopicState(next);
    setSelectedGridCdState(null);
    setSelectedDongs([]);
    if (next === 'settleType') {
      setSettleType(null);
      setGridViewState((prev) =>
        (['y2023', 'y2025', 'delta', 'rate'] as PopulationGridView[]).includes(prev)
          ? prev
          : 'delta'
      );
      return;
    }
    const nextWho = ensureWhoForTopic(next, who);
    setWhoState(nextWho);
    const views = viewsForWho(nextWho);
    setGridViewState((prev) => (views.includes(prev) ? prev : views[0]!));
  }, [who]);

  const setWho = useCallback((next: PopulationWhoId) => {
    setWhoState(next);
    const views = viewsForWho(next);
    setGridViewState((prev) => (views.includes(prev) ? prev : views[0]!));
  }, []);

  const setGridView = useCallback((view: PopulationGridView) => {
    setGridViewState(view);
  }, []);

  const selectDong = useCallback((name: string | null) => {
    setSelectedDongs(name ? [name] : []);
    if (name != null) setSelectedGridCdState(null);
  }, []);

  const selectGrid = useCallback(
    (
      gridCd: string | null,
      dongs?: string[] | string | null,
      opts?: { scrollList?: boolean }
    ) => {
      setSelectedGridCdState(gridCd);
      if (gridCd == null) return;
      const next = normalizeDongs(dongs);
      if (next.length > 0) setSelectedDongs(next);
      if (opts?.scrollList) setGridListScrollKey((k) => k + 1);
    },
    []
  );

  const selectGridFromMap = useCallback(
    (gridCd: string | null, dongs?: string[] | string | null) => {
      selectGrid(gridCd, dongs, { scrollList: true });
    },
    [selectGrid]
  );

  const valueByGridId = useMemo(() => {
    if (!richData || !metricTopic) return new Map<string, number>();
    return queryValueByGridId({ data: richData, topic: metricTopic, who, view: gridView });
  }, [richData, metricTopic, who, gridView]);

  const valueByDongName = useMemo(() => {
    if (!richData || !metricTopic) return new Map<string, number>();
    return queryValueByDongName({ data: richData, topic: metricTopic, who, view: gridView });
  }, [richData, metricTopic, who, gridView]);

  const mapChoroplethEnabled = topic !== 'settleType';
  /** 행정동면 → 동 단계구분. 격자 → 격자 단계구분. 행정동면에서 목록 클릭 시 해당 격자만 잠깐 표시·이동 */
  const showDongChoropleth = open && topic !== 'settleType' && mapUnit === 'dong';
  const showGridLayer =
    open &&
    topic !== 'settleType' &&
    (mapUnit === 'grid' || Boolean(selectedGridCd));

  const allowedGridGids = useMemo(() => {
    if (!richData || !metricTopic) return null;
    if (mapUnit === 'grid') {
      if (!selectedDong) return null; // 동구 전체 격자
      return new Set(
        queryGridMetrics({
          data: richData,
          topic: metricTopic,
          who,
          dongFilter: selectedDong,
        }).map((r) => r.id)
      );
    }
    if (selectedGridCd) return new Set([selectedGridCd]);
    return null;
  }, [richData, metricTopic, who, selectedDong, selectedGridCd, mapUnit]);

  usePopulationChangeDongLayer({
    /** 격자 모드에서도 켜 둠 — 행정동 이름 표시, 경계는 연하게 (면색은 choropleth일 때만) */
    enabled: open && topic !== 'settleType',
    choropleth: showDongChoropleth,
    topic: metricTopic,
    gridView,
    selectedDongs,
    onSelectDong: selectDong,
    autoFitSelected:
      topic !== 'settleType' && selectedGridCd == null && mapUnit === 'dong',
    valueByDongName,
  });

  usePopulationChangeGridLayer({
    enabled: showGridLayer,
    topic: metricTopic ?? 'resident',
    gridView,
    selectedGridCd,
    onSelectGrid: selectGridFromMap,
    valueByGridId,
    allowedGids: allowedGridGids,
  });

  usePopulationChangeTypeLayer({
    enabled: open && topic === 'settleType',
    selectedType: settleType,
    selectedGridCd,
    gridView,
    onSelectGrid: selectGridFromMap,
  });

  const value = useMemo<PopulationChangeContextValue>(
    () => ({
      open,
      topic,
      setTopic,
      who,
      setWho,
      mapUnit,
      setMapUnit,
      gridView,
      setGridView,
      settleType,
      setSettleType,
      selectedGridCd,
      selectedDong,
      selectedDongs,
      setSelectedDong: selectDong,
      selectGrid,
      gridListScrollKey,
      richData,
      richError,
      mapChoroplethEnabled,
      valueByGridId,
      valueByDongName,
    }),
    [
      open,
      topic,
      setTopic,
      who,
      setWho,
      mapUnit,
      gridView,
      setGridView,
      settleType,
      selectedGridCd,
      selectedDong,
      selectedDongs,
      selectDong,
      selectGrid,
      gridListScrollKey,
      richData,
      richError,
      mapChoroplethEnabled,
      valueByGridId,
      valueByDongName,
    ]
  );

  return (
    <PopulationChangeContext.Provider value={value}>{children}</PopulationChangeContext.Provider>
  );
}

export function usePopulationChange() {
  const ctx = useContext(PopulationChangeContext);
  if (!ctx) throw new Error('usePopulationChange must be used within PopulationChangeProvider');
  return ctx;
}
