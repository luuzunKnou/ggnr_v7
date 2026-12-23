'use client';

import { withBasePath } from '@/lib/basePath';
import type {
  PopulationGridView,
  PopulationMapUnit,
  PopulationMetricTopic,
  PopulationWhoId,
} from './populationChangeConfig';
import {
  POPULATION_CHANGE_WHOS,
  allowedWhosForTopic,
  whoMeta,
} from './populationChangeConfig';

export type MetricPair = { v2023: number; v2025: number };

export type PlaceMetric = MetricPair & {
  id: string;
  name: string;
  delta: number;
  rate: number | null;
};

export type MonthSeriesPoint = { month: string; value: number };

type ResidentRow = {
  gid: string;
  addr: string;
  dong: string;
  v23: number;
  v25: number;
  m23: number;
  m25: number;
  f23: number;
  f25: number;
  a0_23: number;
  a0_25: number;
  a10_23: number;
  a10_25: number;
  a20_23: number;
  a20_25: number;
  a30_23: number;
  a30_25: number;
  a40_23: number;
  a40_25: number;
  a50_23: number;
  a50_25: number;
  a60_23: number;
  a60_25: number;
  a70_23: number;
  a70_25: number;
  e23: number;
  e25: number;
};

type ForeignerRow = {
  gid: string;
  addr: string;
  dong: string;
  v23: number;
  v25: number;
  m23: number;
  m25: number;
  f23: number;
  f25: number;
  u20_23: number;
  u20_25: number;
  a20_23: number;
  a20_25: number;
  a30_23: number;
  a30_25: number;
  a40_23: number;
  a40_25: number;
  a50_23: number;
  a50_25: number;
  a60_23: number;
  a60_25: number;
};

type FloatingRow = {
  gid: string;
  addr: string;
  dong: string;
  v23: number;
  v25: number;
  m01: number;
  m02: number;
  m03: number;
  m04: number;
  m05: number;
  m06: number;
  m07: number;
  m08: number;
  m09: number;
  m10: number;
  m11: number;
  m12: number;
};

type AdminRow = {
  name: string;
  r23: number;
  r25: number;
  rm23: number;
  rm25: number;
  rf23: number;
  rf25: number;
  f23: number;
  f25: number;
  fm23: number;
  fm25: number;
  ff23: number;
  ff25: number;
  fl23: number;
  fl25: number;
};

let cache:
  | {
      resident: ResidentRow[];
      foreigner: ForeignerRow[];
      floating: FloatingRow[];
      admin: AdminRow[];
    }
  | null = null;

async function loadJson<T>(url: string): Promise<T> {
  const res = await fetch(withBasePath(url));
  if (!res.ok) throw new Error(`${url} ${res.status}`);
  return (await res.json()) as T;
}

export async function loadPopulationRichData() {
  if (cache) return cache;
  const [resident, foreigner, floating, admin] = await Promise.all([
    loadJson<ResidentRow[]>('/populationChange/residentGridRich.json'),
    loadJson<ForeignerRow[]>('/populationChange/foreignerGridRich.json'),
    loadJson<FloatingRow[]>('/populationChange/floatingGridRich.json'),
    loadJson<AdminRow[]>('/populationChange/adminDongRich.json'),
  ]);
  cache = { resident, foreigner, floating, admin };
  return cache;
}

function rateOf(a: number, b: number): number | null {
  if (!Number.isFinite(a) || a === 0) return null;
  return ((b - a) / a) * 100;
}

function pair(v2023: number, v2025: number): MetricPair & { delta: number; rate: number | null } {
  const delta = v2025 - v2023;
  return { v2023, v2025, delta, rate: rateOf(v2023, v2025) };
}

function metricValue(
  p: { v2023: number; v2025: number; delta: number; rate: number | null },
  view: PopulationGridView
): number {
  if (view === 'y2023') return p.v2023;
  if (view === 'y2025') return p.v2025;
  if (view === 'delta') return p.delta;
  return p.rate ?? 0;
}

function residentPair(row: ResidentRow, who: PopulationWhoId): MetricPair | null {
  switch (who) {
    case 'all':
      return { v2023: row.v23, v2025: row.v25 };
    case 'sex_m':
      return { v2023: row.m23, v2025: row.m25 };
    case 'sex_f':
      return { v2023: row.f23, v2025: row.f25 };
    case 'age_0':
      return { v2023: row.a0_23, v2025: row.a0_25 };
    case 'age_10':
      return { v2023: row.a10_23, v2025: row.a10_25 };
    case 'age_20':
      return { v2023: row.a20_23, v2025: row.a20_25 };
    case 'age_30':
      return { v2023: row.a30_23, v2025: row.a30_25 };
    case 'age_40':
      return { v2023: row.a40_23, v2025: row.a40_25 };
    case 'age_50':
      return { v2023: row.a50_23, v2025: row.a50_25 };
    case 'age_60':
      return { v2023: row.a60_23, v2025: row.a60_25 };
    case 'age_70':
      return { v2023: row.a70_23, v2025: row.a70_25 };
    case 'age_65':
      return { v2023: row.e23, v2025: row.e25 };
    default:
      return null;
  }
}

function foreignerPair(row: ForeignerRow, who: PopulationWhoId): MetricPair | null {
  switch (who) {
    case 'all':
      return { v2023: row.v23, v2025: row.v25 };
    case 'sex_m':
      return { v2023: row.m23, v2025: row.m25 };
    case 'sex_f':
      return { v2023: row.f23, v2025: row.f25 };
    case 'age_u20':
      return { v2023: row.u20_23, v2025: row.u20_25 };
    case 'age_20':
      return { v2023: row.a20_23, v2025: row.a20_25 };
    case 'age_30':
      return { v2023: row.a30_23, v2025: row.a30_25 };
    case 'age_40':
      return { v2023: row.a40_23, v2025: row.a40_25 };
    case 'age_50':
      return { v2023: row.a50_23, v2025: row.a50_25 };
    case 'age_60p':
      return { v2023: row.a60_23, v2025: row.a60_25 };
    default:
      return null;
  }
}

function floatingPair(row: FloatingRow, who: PopulationWhoId): MetricPair | null {
  if (who === 'all') return { v2023: row.v23, v2025: row.v25 };
  if (who.startsWith('month_')) {
    const key = who.replace('month_', 'm') as keyof FloatingRow;
    const v = Number(row[key] ?? 0);
    return { v2023: 0, v2025: v };
  }
  return null;
}

function adminPair(row: AdminRow, topic: PopulationMetricTopic, who: PopulationWhoId): MetricPair | null {
  if (topic === 'resident') {
    if (who === 'all') return { v2023: row.r23, v2025: row.r25 };
    if (who === 'sex_m') return { v2023: row.rm23, v2025: row.rm25 };
    if (who === 'sex_f') return { v2023: row.rf23, v2025: row.rf25 };
  }
  if (topic === 'foreigner') {
    if (who === 'all') return { v2023: row.f23, v2025: row.f25 };
    if (who === 'sex_m') return { v2023: row.fm23, v2025: row.fm25 };
    if (who === 'sex_f') return { v2023: row.ff23, v2025: row.ff25 };
  }
  if (topic === 'floating' && who === 'all') {
    return { v2023: row.fl23, v2025: row.fl25 };
  }
  return null;
}

export function canUseWho(topic: PopulationMetricTopic, who: PopulationWhoId) {
  return allowedWhosForTopic(topic).includes(who);
}

export function hasMapForCombo(args: {
  topic: PopulationMetricTopic;
  who: PopulationWhoId;
  mapUnit: PopulationMapUnit;
}) {
  if (args.who.startsWith('month_')) return args.mapUnit === 'grid' || args.mapUnit === 'dong';
  return true;
}

function gridRows(topic: PopulationMetricTopic, data: NonNullable<typeof cache>) {
  if (topic === 'resident') return data.resident;
  if (topic === 'foreigner') return data.foreigner;
  return data.floating;
}

function gridPair(
  topic: PopulationMetricTopic,
  row: ResidentRow | ForeignerRow | FloatingRow,
  who: PopulationWhoId
): MetricPair | null {
  if (topic === 'resident') return residentPair(row as ResidentRow, who);
  if (topic === 'foreigner') return foreignerPair(row as ForeignerRow, who);
  return floatingPair(row as FloatingRow, who);
}

export function queryGridMetrics(args: {
  data: NonNullable<typeof cache>;
  topic: PopulationMetricTopic;
  who: PopulationWhoId;
  dongFilter?: string | null;
  /** true면 2023·2025 모두 0인 격자 제외 */
  skipEmpty?: boolean;
}): PlaceMetric[] {
  const rows = gridRows(args.topic, args.data);
  const out: PlaceMetric[] = [];
  for (const row of rows) {
    if (args.dongFilter && row.dong !== args.dongFilter) continue;
    const p = gridPair(args.topic, row, args.who);
    if (!p) continue;
    if (args.skipEmpty && p.v2023 === 0 && p.v2025 === 0) continue;
    const full = pair(p.v2023, p.v2025);
    out.push({
      id: row.gid,
      name: row.addr || row.gid,
      ...full,
    });
  }
  return out;
}

export function queryDongMetrics(args: {
  data: NonNullable<typeof cache>;
  topic: PopulationMetricTopic;
  who: PopulationWhoId;
}): PlaceMetric[] {
  // Prefer official admin totals for all/sex; otherwise aggregate grids by dong.
  const fromAdmin = args.data.admin
    .map((row) => {
      const p = adminPair(row, args.topic, args.who);
      if (!p) return null;
      const full = pair(p.v2023, p.v2025);
      return { id: row.name, name: row.name, ...full } satisfies PlaceMetric;
    })
    .filter(Boolean) as PlaceMetric[];

  if (fromAdmin.length > 0) return fromAdmin;

  const byDong = new Map<string, { v2023: number; v2025: number }>();
  for (const row of gridRows(args.topic, args.data)) {
    if (!row.dong) continue;
    const p = gridPair(args.topic, row, args.who);
    if (!p) continue;
    const cur = byDong.get(row.dong) ?? { v2023: 0, v2025: 0 };
    cur.v2023 += p.v2023;
    cur.v2025 += p.v2025;
    byDong.set(row.dong, cur);
  }
  return [...byDong.entries()]
    .map(([name, p]) => {
      const full = pair(p.v2023, p.v2025);
      return { id: name, name, ...full };
    })
    .sort((a, b) => a.name.localeCompare(b.name, 'ko'));
}

export function queryScopeTotals(args: {
  data: NonNullable<typeof cache>;
  topic: PopulationMetricTopic;
  who: PopulationWhoId;
  mapUnit: PopulationMapUnit;
  selectedDong?: string | null;
}): PlaceMetric {
  if (args.selectedDong) {
    const dongRows = queryDongMetrics(args);
    const hit = dongRows.find((r) => r.name === args.selectedDong);
    if (hit) return hit;
  }
  const rows =
    args.mapUnit === 'dong' ? queryDongMetrics(args) : queryGridMetrics({ ...args, dongFilter: null });
  const v2023 = rows.reduce((s, r) => s + r.v2023, 0);
  const v2025 = rows.reduce((s, r) => s + r.v2025, 0);
  const full = pair(v2023, v2025);
  return {
    id: 'district',
    name: args.selectedDong ? args.selectedDong : '동구 전체',
    ...full,
  };
}

export function queryValueByGridId(args: {
  data: NonNullable<typeof cache>;
  topic: PopulationMetricTopic;
  who: PopulationWhoId;
  view: PopulationGridView;
}): Map<string, number> {
  const map = new Map<string, number>();
  for (const row of queryGridMetrics({ ...args, dongFilter: null })) {
    map.set(row.id, metricValue(row, args.view));
  }
  return map;
}

export function queryValueByDongName(args: {
  data: NonNullable<typeof cache>;
  topic: PopulationMetricTopic;
  who: PopulationWhoId;
  view: PopulationGridView;
}): Map<string, number> {
  const map = new Map<string, number>();
  for (const row of queryDongMetrics(args)) {
    map.set(row.name, metricValue(row, args.view));
  }
  return map;
}

export function queryFloatingMonthSeries(args: {
  data: NonNullable<typeof cache>;
  dongFilter?: string | null;
}): MonthSeriesPoint[] {
  const rows = args.dongFilter
    ? args.data.floating.filter((r) => r.dong === args.dongFilter)
    : args.data.floating;
  const months = Array.from({ length: 12 }, (_, i) => {
    const key = `m${String(i + 1).padStart(2, '0')}` as keyof FloatingRow;
    const value = rows.reduce((sum, r) => sum + Number(r[key] ?? 0), 0);
    return { month: `${i + 1}월`, value };
  });
  return months;
}

export function comboLabel(args: {
  topic: PopulationMetricTopic;
  who: PopulationWhoId;
  mapUnit: PopulationMapUnit;
  view: PopulationGridView;
  place?: string | null;
}) {
  const topicLabel =
    args.topic === 'resident' ? '거주민' : args.topic === 'foreigner' ? '외국인' : '유동';
  const whoLabel = whoMeta(args.who)?.label ?? args.who;
  const unitLabel = args.mapUnit === 'grid' ? '격자' : '행정동';
  const viewLabel =
    args.view === 'y2023'
      ? '2023'
      : args.view === 'y2025'
        ? '2025'
        : args.view === 'delta'
          ? '증감'
          : '증감율';
  const place = args.place?.trim() || '동구 전체';
  return `${place} · ${topicLabel} · ${whoLabel} · ${unitLabel} · ${viewLabel}`;
}

export function ensureWhoForTopic(topic: PopulationMetricTopic, who: PopulationWhoId): PopulationWhoId {
  const allowed = allowedWhosForTopic(topic);
  if (allowed.includes(who)) return who;
  return allowed[0] ?? 'all';
}

export function defaultWhoList(topic: PopulationMetricTopic) {
  const allowed = new Set(allowedWhosForTopic(topic));
  return POPULATION_CHANGE_WHOS.filter((w) => allowed.has(w.id));
}

export function metricOf(row: PlaceMetric, view: PopulationGridView): number {
  return metricValue(row, view);
}

/** 상세용 — 선택 장소의 연령(또는 월) 분해 */
export function queryBreakdown(args: {
  data: NonNullable<typeof cache>;
  topic: PopulationMetricTopic;
  selectedDong?: string | null;
  selectedGridId?: string | null;
}): { id: PopulationWhoId; label: string; v2023: number; v2025: number; delta: number }[] {
  const whoIds =
    args.topic === 'resident'
      ? (['age_0', 'age_10', 'age_20', 'age_30', 'age_40', 'age_50', 'age_60', 'age_70'] as PopulationWhoId[])
      : args.topic === 'foreigner'
        ? (['age_u20', 'age_20', 'age_30', 'age_40', 'age_50', 'age_60p'] as PopulationWhoId[])
        : ([
            'month_01',
            'month_02',
            'month_03',
            'month_04',
            'month_05',
            'month_06',
            'month_07',
            'month_08',
            'month_09',
            'month_10',
            'month_11',
            'month_12',
          ] as PopulationWhoId[]);

  return whoIds.map((id) => {
    let v2023 = 0;
    let v2025 = 0;
    if (args.selectedGridId) {
      const hit = queryGridMetrics({ data: args.data, topic: args.topic, who: id }).find(
        (r) => r.id === args.selectedGridId
      );
      if (hit) {
        v2023 = hit.v2023;
        v2025 = hit.v2025;
      }
    } else if (args.selectedDong) {
      const hit = queryDongMetrics({ data: args.data, topic: args.topic, who: id }).find(
        (r) => r.name === args.selectedDong
      );
      if (hit) {
        v2023 = hit.v2023;
        v2025 = hit.v2025;
      }
    } else {
      const rows = queryDongMetrics({ data: args.data, topic: args.topic, who: id });
      v2023 = rows.reduce((s, r) => s + r.v2023, 0);
      v2025 = rows.reduce((s, r) => s + r.v2025, 0);
    }
    return {
      id,
      label: whoMeta(id)?.label ?? id,
      v2023,
      v2025,
      delta: v2025 - v2023,
    };
  });
}
