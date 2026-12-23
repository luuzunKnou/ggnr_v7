import {
  populationChangeYearLabel,
  type PopulationGridView,
  type PopulationSpatialTypeId,
} from './populationChangeConfig';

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

/** 정주유형 목록 열 라벨·수치 */
export function settleMetricCols(typeCd: string): { scaleLabel: string; deltaLabel: string } {
  if (typeCd === 'ACTIVE') return { scaleLabel: '유입', deltaLabel: '증감' };
  if (typeCd === 'FOREIGN') return { scaleLabel: '외국인', deltaLabel: '증감' };
  if (typeCd === 'AGING') return { scaleLabel: '고령률', deltaLabel: '증감' };
  return { scaleLabel: '정주', deltaLabel: '증감' };
}

export function settleScaleValue(
  row: SpatialTypeCandidate,
  view: Extract<PopulationGridView, 'y2023' | 'y2025'> = 'y2025'
): string {
  if (row.typeCd === 'AGING') return row.ageRtn != null ? formatRate(row.ageRtn) : '—';
  if (row.typeCd === 'ACTIVE') {
    const n = view === 'y2023' ? row.in23 : row.in25;
    return n != null ? formatNum(n) : '—';
  }
  if (row.typeCd === 'FOREIGN') {
    const n = view === 'y2023' ? row.f23c : row.f25c;
    return n != null ? formatNum(n) : '—';
  }
  const n = view === 'y2023' ? row.r23n : row.r25n;
  return n != null ? formatNum(n) : '—';
}

export function settleDeltaValue(row: SpatialTypeCandidate): { text: string; n: number | null } {
  if (row.typeCd === 'ACTIVE') {
    return { text: row.inchg != null ? formatSigned(row.inchg) : '—', n: row.inchg };
  }
  if (row.typeCd === 'FOREIGN') {
    return { text: row.fchgc != null ? formatSigned(row.fchgc) : '—', n: row.fchgc };
  }
  if (row.typeCd === 'AGING') {
    return { text: '—', n: null };
  }
  return {
    text: row.rchgn != null ? formatSigned(row.rchgn) : '—',
    n: row.rchgn,
  };
}

export function settleRateValue(row: SpatialTypeCandidate): { text: string; n: number | null } {
  if (row.typeCd === 'AGING') {
    return { text: row.ageRtn != null ? formatRate(row.ageRtn) : '—', n: row.ageRtn };
  }
  if (row.typeCd === 'SETTLE' || row.typeCd === 'DECLINE') {
    return {
      text: row.rchgrtn != null ? formatRate(row.rchgrtn) : '—',
      n: row.rchgrtn,
    };
  }
  if (row.typeCd === 'ACTIVE' && row.in23 != null && row.in23 !== 0 && row.inchg != null) {
    const n = (row.inchg / row.in23) * 100;
    return { text: formatRate(n), n };
  }
  if (row.typeCd === 'FOREIGN' && row.f23c != null && row.f23c !== 0 && row.fchgc != null) {
    const n = (row.fchgc / row.f23c) * 100;
    return { text: formatRate(n), n };
  }
  return { text: '—', n: null };
}

/** 목록 수치 열 — 조회지표에 맞춤 */
export function settleListValueCols(
  typeCd: string,
  view: PopulationGridView
): { key: string; label: string; of: (row: SpatialTypeCandidate) => { text: string; n: number | null } }[] {
  const base = settleMetricCols(typeCd);
  if (view === 'y2023' || view === 'y2025') {
    return [
      {
        key: 'year',
        label: `${base.scaleLabel} ${populationChangeYearLabel(view)}`,
        of: (row) => {
          const text = settleScaleValue(row, view);
          const raw =
            typeCd === 'AGING'
              ? row.ageRtn
              : typeCd === 'ACTIVE'
                ? view === 'y2023'
                  ? row.in23
                  : row.in25
                : typeCd === 'FOREIGN'
                  ? view === 'y2023'
                    ? row.f23c
                    : row.f25c
                  : view === 'y2023'
                    ? row.r23n
                    : row.r25n;
          return { text, n: raw ?? null };
        },
      },
    ];
  }
  if (view === 'rate') {
    return [{ key: 'rate', label: '증감율', of: settleRateValue }];
  }
  return [
    {
      key: 'scale',
      label: base.scaleLabel,
      of: (row) => {
        const text = settleScaleValue(row, 'y2025');
        const raw =
          typeCd === 'AGING'
            ? row.ageRtn
            : typeCd === 'ACTIVE'
              ? row.in25
              : typeCd === 'FOREIGN'
                ? row.f25c
                : row.r25n;
        return { text, n: raw ?? null };
      },
    },
    { key: 'delta', label: base.deltaLabel, of: settleDeltaValue },
  ];
}

function geoNum(get: (key: string) => unknown, key: string): number | null {
  const v = Number(get(key));
  return Number.isFinite(v) ? v : null;
}

/** 정주유형 GeoJSON — 조회지표에 맞는 격자 라벨 수치 */
export function settleMetricFromGeoProps(
  typeCd: string,
  view: PopulationGridView,
  get: (key: string) => unknown
): number | null {
  if (typeCd === 'AGING') {
    return view === 'delta' ? null : geoNum(get, 'age_rt_n');
  }
  if (typeCd === 'ACTIVE') {
    if (view === 'y2023') return geoNum(get, 'in23');
    if (view === 'y2025') return geoNum(get, 'in25');
    if (view === 'delta') return geoNum(get, 'inchg');
    const a = geoNum(get, 'in23');
    const d = geoNum(get, 'inchg');
    if (a == null || a === 0 || d == null) return null;
    return (d / a) * 100;
  }
  if (typeCd === 'FOREIGN') {
    if (view === 'y2023') return geoNum(get, 'f23_c');
    if (view === 'y2025') return geoNum(get, 'f25_c');
    if (view === 'delta') return geoNum(get, 'fchg_c');
    const a = geoNum(get, 'f23_c');
    const d = geoNum(get, 'fchg_c');
    if (a == null || a === 0 || d == null) return null;
    return (d / a) * 100;
  }
  if (view === 'y2023') return geoNum(get, 'r23_n');
  if (view === 'y2025') return geoNum(get, 'r25_n');
  if (view === 'delta') return geoNum(get, 'rchg_n');
  return geoNum(get, 'rchgrt_n');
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
