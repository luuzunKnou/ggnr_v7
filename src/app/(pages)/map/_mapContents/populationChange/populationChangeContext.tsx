'use client';

import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import type {
  PopulationChangeSpaceMode,
  PopulationChangeTab,
  PopulationChangeYearView,
} from './populationChangeConfig';
import type { ResidentStatId } from './populationChangeMockData';
import { usePopulationChangeDongLayer } from './usePopulationChangeDongLayer';
import { usePopulationChangeGridLayer } from './usePopulationChangeGridLayer';

type PopulationChangeContextValue = {
  open: boolean;
  tab: PopulationChangeTab;
  setTab: (tab: PopulationChangeTab) => void;
  statId: ResidentStatId;
  setStatId: (id: ResidentStatId) => void;
  spaceMode: PopulationChangeSpaceMode;
  setSpaceMode: (mode: PopulationChangeSpaceMode) => void;
  yearView: PopulationChangeYearView;
  setYearView: (view: PopulationChangeYearView) => void;
  selectedDong: string | null;
  setSelectedDong: (name: string | null) => void;
  selectStat: (id: ResidentStatId) => void;
};

const PopulationChangeContext = createContext<PopulationChangeContextValue | null>(null);

function yearViewForStat(statId: ResidentStatId): PopulationChangeYearView | null {
  if (statId === 'A-29' || statId === 'A-35' || statId === 'A-39') return 'y2023';
  if (
    statId === 'A-30' ||
    statId === 'A-31' ||
    statId === 'A-32' ||
    statId === 'A-33' ||
    statId === 'A-36' ||
    statId === 'A-37' ||
    statId === 'A-41'
  ) {
    return 'compare';
  }
  if (statId === 'A-1' || statId === 'A-34' || statId.startsWith('A-')) return 'y2025';
  return null;
}

export function PopulationChangeProvider({
  open,
  children,
}: {
  open: boolean;
  children: ReactNode;
}) {
  const [tab, setTab] = useState<PopulationChangeTab>('resident');
  const [statId, setStatId] = useState<ResidentStatId>('A-1');
  const [spaceMode, setSpaceMode] = useState<PopulationChangeSpaceMode>('grid');
  const [yearView, setYearView] = useState<PopulationChangeYearView>('y2025');
  const [selectedDong, setSelectedDong] = useState<string | null>(null);

  const selectStat = useCallback((nextId: ResidentStatId) => {
    setStatId(nextId);
    const synced = yearViewForStat(nextId);
    if (synced) setYearView(synced);
  }, []);

  usePopulationChangeDongLayer({
    enabled: open && tab === 'resident',
    spaceMode,
    yearView,
    selectedDong,
    onSelectDong: setSelectedDong,
  });

  usePopulationChangeGridLayer({
    enabled: open && tab === 'resident' && spaceMode === 'grid',
    yearView,
  });

  const value = useMemo(
    () => ({
      open,
      tab,
      setTab,
      statId,
      setStatId,
      spaceMode,
      setSpaceMode,
      yearView,
      setYearView,
      selectedDong,
      setSelectedDong,
      selectStat,
    }),
    [open, tab, statId, spaceMode, yearView, selectedDong, selectStat]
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
