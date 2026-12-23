import { type PopulationTopic } from './populationChangeConfig';
import { popChangeCall } from './populationChangeApi';

export type LayerDongStat = {
  name: string;
  r2023: number;
  r2025: number;
  rDelta: number;
  rRate: number;
  f2023: number;
  f2025: number;
  fDelta: number;
  fRate: number;
  fl2023: number;
  fl2025: number;
  flDelta: number;
  flRate: number;
};

export type LayerGridStat = {
  gid: string;
  addr: string;
  dong: string;
  v2023: number;
  v2025: number;
  delta: number;
  rate: number | null;
  e2023: number;
  e2025: number;
};

export async function loadPopulationDongStats(): Promise<LayerDongStat[]> {
  return popChangeCall<LayerDongStat[]>('loadDongStats');
}

export async function loadPopulationGridStats(
  topic: Exclude<PopulationTopic, 'settleType'>
): Promise<LayerGridStat[]> {
  void topic;
  return [];
}

export function dongTopicValue(
  row: LayerDongStat,
  topic: Exclude<PopulationTopic, 'settleType'>,
  key: '2023' | '2025' | 'delta' | 'rate'
): number {
  if (topic === 'resident') {
    if (key === '2023') return row.r2023;
    if (key === '2025') return row.r2025;
    if (key === 'delta') return row.rDelta;
    return row.rRate;
  }
  if (topic === 'foreigner') {
    if (key === '2023') return row.f2023;
    if (key === '2025') return row.f2025;
    if (key === 'delta') return row.fDelta;
    return row.fRate;
  }
  if (key === '2023') return row.fl2023;
  if (key === '2025') return row.fl2025;
  if (key === 'delta') return row.flDelta;
  return row.flRate;
}
