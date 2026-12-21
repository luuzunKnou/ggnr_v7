import { withBasePath } from '@/lib/basePath';
import {
  POPULATION_CHANGE_DONG_GEOJSON_URL,
  gridUrlForTopic,
  type PopulationTopic,
} from './populationChangeConfig';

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

type GeoFeature = { properties?: Record<string, unknown> };

function num(value: unknown): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

function rateOf(a: number, b: number): number {
  if (!a) return 0;
  return ((b - a) / a) * 100;
}

async function readJson(url: string): Promise<unknown> {
  const res = await fetch(withBasePath(url));
  if (!res.ok) throw new Error(String(res.status));
  return res.json();
}

export async function loadPopulationDongStats(): Promise<LayerDongStat[]> {
  const [dongJson, floatingJson] = await Promise.all([
    readJson(POPULATION_CHANGE_DONG_GEOJSON_URL) as Promise<{ features?: GeoFeature[] }>,
    readJson('/populationChange/dongguFloatingDongStats.json') as Promise<
      Array<Record<string, unknown>>
    >,
  ]);
  const floating = new Map(
    (Array.isArray(floatingJson) ? floatingJson : []).map((row) => [
      String(row['행정동명'] ?? ''),
      row,
    ])
  );
  return (dongJson.features ?? []).map((feature) => {
    const p = feature.properties ?? {};
    const name = String(p['행정동명'] ?? '');
    const fl = floating.get(name);
    const r2023 = num(p.r2023);
    const r2025 = num(p.r2025);
    const f2023 = num(p.f2023);
    const f2025 = num(p.f2025);
    const fl2023 = num(fl?.fl2023);
    const fl2025 = num(fl?.fl2025);
    return {
      name,
      r2023,
      r2025,
      rDelta: Number.isFinite(Number(p.rDelta)) ? Number(p.rDelta) : r2025 - r2023,
      rRate: Number.isFinite(Number(p.rRate)) ? Number(p.rRate) : rateOf(r2023, r2025),
      f2023,
      f2025,
      fDelta: Number.isFinite(Number(p.fDelta)) ? Number(p.fDelta) : f2025 - f2023,
      fRate: Number.isFinite(Number(p.fRate)) ? Number(p.fRate) : rateOf(f2023, f2025),
      fl2023,
      fl2025,
      flDelta: Number.isFinite(Number(fl?.flDelta)) ? Number(fl?.flDelta) : fl2025 - fl2023,
      flRate: Number.isFinite(Number(fl?.flRate)) ? Number(fl?.flRate) : rateOf(fl2023, fl2025),
    };
  });
}

export async function loadPopulationGridStats(
  topic: Exclude<PopulationTopic, 'settleType'>
): Promise<LayerGridStat[]> {
  const url = gridUrlForTopic(topic);
  if (!url) return [];
  const json = (await readJson(url)) as { features?: GeoFeature[] };
  return (json.features ?? []).map((feature) => {
    const p = feature.properties ?? {};
    const v2023 = num(p.v2023);
    const v2025 = num(p.v2025);
    const rateRaw = p.rate;
    return {
      gid: String(p.gid ?? ''),
      addr: String(p.addr ?? ''),
      dong: String(p.dong ?? ''),
      v2023,
      v2025,
      delta: Number.isFinite(Number(p.delta)) ? Number(p.delta) : v2025 - v2023,
      rate: rateRaw == null || rateRaw === '' ? null : Number(rateRaw),
      e2023: num(p.e2023),
      e2025: num(p.e2025),
    };
  });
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
