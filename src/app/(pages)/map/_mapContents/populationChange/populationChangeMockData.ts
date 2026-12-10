import type { PopulationSpatialTypeId, PopulationTopic } from './populationChangeConfig';

export type DongStatRow = {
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

/** 행정동통계 + 유동 격자 동별 합산 */
export const DONG_STAT_ROWS: DongStatRow[] = [
  {
    name: '방어동',
    r2023: 37972,
    r2025: 36790,
    rDelta: -1182,
    rRate: -3.11,
    f2023: 4376,
    f2025: 4793,
    fDelta: 417,
    fRate: 9.53,
    fl2023: 101682,
    fl2025: 101395,
    flDelta: -287,
    flRate: -0.28,
  },
  {
    name: '남목2동',
    r2023: 25847,
    r2025: 26413,
    rDelta: 566,
    rRate: 2.19,
    f2023: 652,
    f2025: 1039,
    fDelta: 387,
    fRate: 59.36,
    fl2023: 94087,
    fl2025: 88094,
    flDelta: -5993,
    flRate: -6.37,
  },
  {
    name: '전하2동',
    r2023: 19353,
    r2025: 18977,
    rDelta: -376,
    rRate: -1.94,
    f2023: 415,
    f2025: 934,
    fDelta: 519,
    fRate: 125.06,
    fl2023: 50942,
    fl2025: 42153,
    flDelta: -8789,
    flRate: -17.25,
  },
  {
    name: '화정동',
    r2023: 18361,
    r2025: 17727,
    rDelta: -634,
    rRate: -3.45,
    f2023: 357,
    f2025: 669,
    fDelta: 312,
    fRate: 87.39,
    fl2023: 37661,
    fl2025: 35314,
    flDelta: -2347,
    flRate: -6.23,
  },
  {
    name: '전하1동',
    r2023: 15144,
    r2025: 15215,
    rDelta: 71,
    rRate: 0.47,
    f2023: 409,
    f2025: 1757,
    fDelta: 1348,
    fRate: 329.58,
    fl2023: 38786,
    fl2025: 49347,
    flDelta: 10561,
    flRate: 27.23,
  },
  {
    name: '남목3동',
    r2023: 11276,
    r2025: 10781,
    rDelta: -495,
    rRate: -4.39,
    f2023: 762,
    f2025: 734,
    fDelta: -28,
    fRate: -3.67,
    fl2023: 25496,
    fl2025: 29064,
    flDelta: 3568,
    flRate: 13.99,
  },
  {
    name: '대송동',
    r2023: 10805,
    r2025: 10379,
    rDelta: -426,
    rRate: -3.94,
    f2023: 215,
    f2025: 439,
    fDelta: 224,
    fRate: 104.19,
    fl2023: 41554,
    fl2025: 33944,
    flDelta: -7610,
    flRate: -18.31,
  },
  {
    name: '남목1동',
    r2023: 8221,
    r2025: 7889,
    rDelta: -332,
    rRate: -4.04,
    f2023: 122,
    f2025: 344,
    fDelta: 222,
    fRate: 181.97,
    fl2023: 39645,
    fl2025: 35104,
    flDelta: -4541,
    flRate: -11.45,
  },
  {
    name: '일산동',
    r2023: 5308,
    r2025: 5086,
    rDelta: -222,
    rRate: -4.18,
    f2023: 177,
    f2025: 365,
    fDelta: 188,
    fRate: 106.21,
    fl2023: 55444,
    fl2025: 77852,
    flDelta: 22408,
    flRate: 40.42,
  },
];

export type SpatialTypeDef = {
  id: PopulationSpatialTypeId;
  label: string;
  color: string;
};

export const SPATIAL_TYPES: SpatialTypeDef[] = [
  { id: 'SETTLE', label: '정주유지·성장형', color: 'rgba(34, 197, 94, 0.78)' },
  { id: 'ACTIVE', label: '활동거점형', color: 'rgba(37, 99, 235, 0.78)' },
  { id: 'FOREIGN', label: '외국인 증가·전환형', color: 'rgba(147, 51, 234, 0.78)' },
  { id: 'AGING', label: '고령화 진행형', color: 'rgba(234, 88, 12, 0.78)' },
  { id: 'DECLINE', label: '인구감소 관리형', color: 'rgba(220, 38, 38, 0.78)' },
];

export type SpatialTypeCandidate = {
  gridCd: string;
  typeCd: PopulationSpatialTypeId;
  typeNm: string;
  rank: number;
  score: number;
  mainYn: boolean;
  dong: string;
  addr: string;
  basis: string;
  r23c: number | null;
  r25c: number | null;
  rchgc: number | null;
  r23n: number | null;
  r25n: number | null;
  rchgn: number | null;
  rchgrtn: number | null;
  f23c: number | null;
  f25c: number | null;
  fchgc: number | null;
  in23: number | null;
  in25: number | null;
  inchg: number | null;
  ageRtn: number | null;
  actRes: number | null;
};

export type RepresentativeMain = {
  gridCd: string;
  typeCd: PopulationSpatialTypeId;
  dong: string;
  addr: string;
  plain: string;
};

export const REPRESENTATIVE_MAINS: RepresentativeMain[] = [
  { gridCd: '마마750275', typeCd: 'SETTLE', dong: '남목2동', addr: '서부동 257-4', plain: '근린 거주 +1,736' },
  { gridCd: '마마749272', typeCd: 'SETTLE', dong: '남목2동', addr: '서부동 1055', plain: '근린 거주 +1,031' },
  { gridCd: '마마750263', typeCd: 'SETTLE', dong: '전하1동', addr: '전하동 312-12', plain: '근린 거주 +745' },
  { gridCd: '마마745235', typeCd: 'SETTLE', dong: '화정동', addr: '화정동 949', plain: '근린 거주 +250' },
  { gridCd: '마마746256', typeCd: 'SETTLE', dong: '전하2동', addr: '전하동 631-1', plain: '근린 거주 +307' },
  { gridCd: '마마751268', typeCd: 'ACTIVE', dong: '남목2동', addr: '서부동 100-12', plain: '유입 4,535' },
  { gridCd: '마마748242', typeCd: 'ACTIVE', dong: '일산동', addr: '일산동 577-1', plain: '유입 3,824' },
  { gridCd: '마마749266', typeCd: 'ACTIVE', dong: '남목2동', addr: '서부동 1037-3', plain: '유입 1,739' },
  { gridCd: '마마744287', typeCd: 'ACTIVE', dong: '남목1동', addr: '서부동 590-8', plain: '유입 2,436' },
  { gridCd: '마마746290', typeCd: 'ACTIVE', dong: '남목3동', addr: '동부동 259-1', plain: '유입 2,025' },
  { gridCd: '마마750262', typeCd: 'FOREIGN', dong: '전하1동', addr: '전하동 300-261', plain: '외국인 101' },
  { gridCd: '마마736226', typeCd: 'FOREIGN', dong: '방어동', addr: '방어동 1151-2', plain: '외국인 45' },
  { gridCd: '마마748252', typeCd: 'FOREIGN', dong: '전하2동', addr: '전하동 665-2', plain: '외국인 97' },
  { gridCd: '마마734223', typeCd: 'FOREIGN', dong: '방어동', addr: '방어동 1004-13', plain: '외국인 67' },
  { gridCd: '마마749258', typeCd: 'FOREIGN', dong: '전하1동', addr: '전하동 544-109', plain: '외국인 44' },
  { gridCd: '마마748256', typeCd: 'AGING', dong: '전하2동', addr: '전하동 636-1', plain: '근린 고령률 높음' },
  { gridCd: '마마749232', typeCd: 'AGING', dong: '방어동', addr: '방어동 60-1', plain: '근린 고령률 높음' },
  { gridCd: '마마746238', typeCd: 'AGING', dong: '화정동', addr: '화정동 642-29', plain: '근린 고령률 높음' },
  { gridCd: '마마743289', typeCd: 'AGING', dong: '남목1동', addr: '서부동 490', plain: '근린 고령률 높음' },
  { gridCd: '마마746259', typeCd: 'AGING', dong: '전하1동', addr: '전하동 550-6', plain: '근린 고령률 높음' },
  { gridCd: '마마748293', typeCd: 'DECLINE', dong: '남목3동', addr: '동부동 344', plain: '근린 −796' },
  { gridCd: '마마745255', typeCd: 'DECLINE', dong: '전하2동', addr: '전하동 630-1', plain: '근린 −704' },
  { gridCd: '마마744295', typeCd: 'DECLINE', dong: '남목1동', addr: '동부동 424-1', plain: '근린 −772' },
  { gridCd: '마마741241', typeCd: 'DECLINE', dong: '화정동', addr: '화정동 850-3', plain: '근린 −529' },
  { gridCd: '마마748270', typeCd: 'DECLINE', dong: '남목2동', addr: '서부동 238-29', plain: '근린 −594' },
];

export function mainsForType(typeId: PopulationSpatialTypeId | null) {
  if (!typeId) return [];
  return REPRESENTATIVE_MAINS.filter((m) => m.typeCd === typeId);
}

export function typeDef(id: PopulationSpatialTypeId | null) {
  if (!id) return null;
  return SPATIAL_TYPES.find((t) => t.id === id) ?? null;
}

export function dongMetric(
  row: DongStatRow,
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

export function formatNum(n: number | null | undefined, digits = 0): string {
  if (n == null || !Number.isFinite(n)) return '—';
  return n.toLocaleString(undefined, {
    maximumFractionDigits: digits,
    minimumFractionDigits: digits,
  });
}

export function formatSigned(n: number | null | undefined, digits = 0): string {
  if (n == null || !Number.isFinite(n)) return '—';
  const s = formatNum(Math.abs(n), digits);
  return n > 0 ? `+${s}` : n < 0 ? `−${s}` : s;
}

export function formatRate(n: number | null | undefined): string {
  if (n == null || !Number.isFinite(n)) return '—';
  const rounded = Math.round(n * 10) / 10;
  return `${rounded > 0 ? '+' : ''}${rounded.toFixed(1)}%`;
}
