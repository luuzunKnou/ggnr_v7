'use client';

import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import {
  findStatSlice,
  type PopulationGridView,
  type PopulationMapUnit,
  type PopulationSpatialTypeId,
  type PopulationStatSlice,
  type PopulationTopic,
} from './populationChangeConfig';
import { usePopulationChangeDongLayer } from './usePopulationChangeDongLayer';
import { usePopulationChangeGridLayer } from './usePopulationChangeGridLayer';
import { usePopulationChangeTypeLayer } from './usePopulationChangeTypeLayer';

const DEFAULT_DETAIL_SLICE_ID = 'res-all-dong-delta';

type PopulationChangeContextValue = {
  open: boolean;
  topic: PopulationTopic;
  setTopic: (topic: PopulationTopic) => void;
  mapUnit: PopulationMapUnit;
  setMapUnit: (unit: PopulationMapUnit) => void;
  gridView: PopulationGridView;
  setGridView: (view: PopulationGridView) => void;
  settleType: PopulationSpatialTypeId | null;
  setSettleType: (id: PopulationSpatialTypeId | null) => void;
  selectedGridCd: string | null;
  setSelectedGridCd: (id: string | null) => void;
  selectedDong: string | null;
  selectedDongs: string[];
  setSelectedDong: (name: string | null) => void;
  selectGrid: (gridCd: string | null, dongs?: string[] | string | null) => void;
  detailOpen: boolean;
  setDetailOpen: (open: boolean) => void;
  detailSlice: PopulationStatSlice;
  applyDetailSlice: (slice: PopulationStatSlice) => void;
  /** 상세 통계가 열려 있고 슬라이스에 지도가 없으면 false */
  mapChoroplethEnabled: boolean;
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

function defaultDetailSlice(): PopulationStatSlice {
  return findStatSlice(DEFAULT_DETAIL_SLICE_ID)!;
}

export function PopulationChangeProvider({
  open,
  children,
}: {
  open: boolean;
  children: ReactNode;
}) {
  const [topic, setTopicState] = useState<PopulationTopic>('resident');
  const [mapUnit, setMapUnit] = useState<PopulationMapUnit>('grid');
  const [gridView, setGridView] = useState<PopulationGridView>('delta');
  const [settleType, setSettleType] = useState<PopulationSpatialTypeId | null>(null);
  const [selectedGridCd, setSelectedGridCdState] = useState<string | null>(null);
  const [selectedDongs, setSelectedDongs] = useState<string[]>([]);
  const [detailOpen, setDetailOpen] = useState(false);
  const [detailSlice, setDetailSlice] = useState<PopulationStatSlice>(defaultDetailSlice);

  const selectedDong = selectedDongs[0] ?? null;

  const setTopic = useCallback((next: PopulationTopic) => {
    setTopicState(next);
    setSelectedGridCdState(null);
    setSelectedDongs([]);
    if (next === 'settleType') setSettleType(null);
    else setGridView('delta');
  }, []);

  const selectDong = useCallback((name: string | null) => {
    setSelectedDongs(name ? [name] : []);
    if (name != null) setSelectedGridCdState(null);
  }, []);

  const selectGrid = useCallback((gridCd: string | null, dongs?: string[] | string | null) => {
    setSelectedGridCdState(gridCd);
    if (gridCd == null) {
      setSelectedDongs([]);
      return;
    }
    setSelectedDongs(normalizeDongs(dongs));
  }, []);

  const setSelectedGridCd = useCallback((id: string | null) => {
    if (id == null) {
      setSelectedGridCdState(null);
      setSelectedDongs([]);
      return;
    }
    setSelectedGridCdState(id);
  }, []);

  const applyDetailSlice = useCallback((slice: PopulationStatSlice) => {
    setDetailSlice(slice);
    setTopicState(slice.topic);
    setMapUnit(slice.mapUnit);
    setGridView(slice.view);
    setSettleType(null);
    if (!slice.hasMap) {
      setSelectedGridCdState(null);
    }
  }, []);

  const mapChoroplethEnabled = !detailOpen || detailSlice.hasMap;

  const gridTopic = topic === 'settleType' ? null : topic;
  const showGrid =
    open && gridTopic != null && mapUnit === 'grid' && mapChoroplethEnabled;
  const dongChoropleth =
    open && gridTopic != null && mapUnit === 'dong' && mapChoroplethEnabled;
  const dongEnabled = open && (gridTopic != null || topic === 'settleType');

  usePopulationChangeDongLayer({
    enabled: dongEnabled,
    choropleth: dongChoropleth,
    topic: gridTopic,
    gridView,
    selectedDongs,
    onSelectDong: selectDong,
    autoFitSelected: topic !== 'settleType' && selectedGridCd == null,
  });
  usePopulationChangeGridLayer({
    enabled: showGrid,
    topic: gridTopic ?? 'resident',
    gridView,
    selectedGridCd,
    onSelectGrid: selectGrid,
  });
  usePopulationChangeTypeLayer({
    enabled: open && topic === 'settleType',
    selectedType: settleType,
    selectedGridCd,
    onSelectGrid: selectGrid,
  });

  const value = useMemo(
    () => ({
      open,
      topic,
      setTopic,
      mapUnit,
      setMapUnit,
      gridView,
      setGridView,
      settleType,
      setSettleType,
      selectedGridCd,
      setSelectedGridCd,
      selectedDong,
      selectedDongs,
      setSelectedDong: selectDong,
      selectGrid,
      detailOpen,
      setDetailOpen,
      detailSlice,
      applyDetailSlice,
      mapChoroplethEnabled,
    }),
    [
      open,
      topic,
      setTopic,
      mapUnit,
      gridView,
      settleType,
      selectedGridCd,
      setSelectedGridCd,
      selectedDong,
      selectedDongs,
      selectDong,
      selectGrid,
      detailOpen,
      detailSlice,
      applyDetailSlice,
      mapChoroplethEnabled,
    ]
  );

  return (
    <PopulationChangeContext.Provider value={value}>{children}</PopulationChangeContext.Provider>
  );
}

export function usePopulationChange() {
  const ctx = useContext(PopulationChangeContext);
  if (!ctx) throw new Error('usePopulationChange requires PopulationChangeProvider');
  return ctx;
}
