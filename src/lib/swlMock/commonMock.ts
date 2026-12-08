/**
 * 하수행정 시안 공통 목업 — 읍면·리 목록과 도형(devTestService 일부) + 좌표 변환·WKT 도우미.
 * 읍면은 SWL_MOCK_EXTENT_5181 을 3×6 칸으로 나눈 사각형, 리는 읍면 칸을 다시 나눈 사각형이다.
 */
import proj4 from 'proj4';
import type { SwlMockHandler } from './types';
import { SWL_MOCK_EMDS, SWL_MOCK_EXTENT_5181 } from './types';

proj4.defs(
  'EPSG:5181',
  '+proj=tmerc +lat_0=38 +lon_0=127 +k=1 +x_0=200000 +y_0=500000 +ellps=GRS80 +units=m +no_defs'
);

export type SwlXY = [number, number];
export type SwlRect = { minX: number; minY: number; maxX: number; maxY: number };

export function swl5181To4326(x: number, y: number): SwlXY {
  const [lon, lat] = proj4('EPSG:5181', 'EPSG:4326', [x, y]);
  return [Math.round(lon * 1e7) / 1e7, Math.round(lat * 1e7) / 1e7];
}

export function swl5181To3857(x: number, y: number): SwlXY {
  const [mx, my] = proj4('EPSG:5181', 'EPSG:3857', [x, y]);
  return [Math.round(mx * 100) / 100, Math.round(my * 100) / 100];
}

export function swl3857To5181(x: number, y: number): SwlXY {
  const [px, py] = proj4('EPSG:3857', 'EPSG:5181', [x, y]);
  return [px, py];
}

export function swl4326To5181(lon: number, lat: number): SwlXY {
  const [px, py] = proj4('EPSG:4326', 'EPSG:5181', [lon, lat]);
  return [px, py];
}

/** 사각형 → 닫힌 링 (5181) */
export function swlRectRing(r: SwlRect): SwlXY[] {
  return [
    [r.minX, r.minY],
    [r.maxX, r.minY],
    [r.maxX, r.maxY],
    [r.minX, r.maxY],
    [r.minX, r.minY],
  ];
}

export function swlRectWkt(r: SwlRect): string {
  const ring = swlRectRing(r)
    .map(([x, y]) => `${Math.round(x * 100) / 100} ${Math.round(y * 100) / 100}`)
    .join(', ');
  return `POLYGON((${ring}))`;
}

export function swlRectsIntersect(a: SwlRect, b: SwlRect): boolean {
  return a.minX < b.maxX && a.maxX > b.minX && a.minY < b.maxY && a.maxY > b.minY;
}

export function swlRectIntersection(a: SwlRect, b: SwlRect): SwlRect | null {
  const r = {
    minX: Math.max(a.minX, b.minX),
    minY: Math.max(a.minY, b.minY),
    maxX: Math.min(a.maxX, b.maxX),
    maxY: Math.min(a.maxY, b.maxY),
  };
  return r.maxX > r.minX && r.maxY > r.minY ? r : null;
}

/** WKT 안 가장 안쪽 좌표 묶음(링)마다 사각 범위. 좌표가 없으면 빈 배열 */
export function swlWktRingRects(wkt: string): SwlRect[] {
  const out: SwlRect[] = [];
  const re = /\(([^()]+)\)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(String(wkt ?? '')))) {
    const pts = m[1]!
      .split(',')
      .map((pair) => pair.trim().split(/\s+/).map(Number))
      .filter((p) => p.length >= 2 && Number.isFinite(p[0]) && Number.isFinite(p[1]));
    if (pts.length === 0) continue;
    const xs = pts.map((p) => p[0]!);
    const ys = pts.map((p) => p[1]!);
    out.push({ minX: Math.min(...xs), minY: Math.min(...ys), maxX: Math.max(...xs), maxY: Math.max(...ys) });
  }
  return out;
}

/** 3857 extent → 5181 사각 범위 */
export function swlExtent3857To5181(extent: number[]): SwlRect | null {
  if (!Array.isArray(extent) || extent.length < 4) return null;
  const [x1, y1, x2, y2] = extent.map(Number) as [number, number, number, number];
  if (![x1, y1, x2, y2].every(Number.isFinite)) return null;
  const corners = [
    swl3857To5181(x1, y1),
    swl3857To5181(x2, y1),
    swl3857To5181(x2, y2),
    swl3857To5181(x1, y2),
  ];
  return {
    minX: Math.min(...corners.map((c) => c[0])),
    minY: Math.min(...corners.map((c) => c[1])),
    maxX: Math.max(...corners.map((c) => c[0])),
    maxY: Math.max(...corners.map((c) => c[1])),
  };
}

/** 5181 사각형 → 3857 extent */
export function swlRectTo3857Extent(r: SwlRect): [number, number, number, number] {
  const a = swl5181To3857(r.minX, r.minY);
  const b = swl5181To3857(r.maxX, r.maxY);
  const c = swl5181To3857(r.minX, r.maxY);
  const d = swl5181To3857(r.maxX, r.minY);
  return [
    Math.min(a[0], b[0], c[0], d[0]),
    Math.min(a[1], b[1], c[1], d[1]),
    Math.max(a[0], b[0], c[0], d[0]),
    Math.max(a[1], b[1], c[1], d[1]),
  ];
}

/** 읍면별 리 (의성군 실제 리 이름 일부) */
export const SWL_MOCK_RI: Record<(typeof SWL_MOCK_EMDS)[number], readonly string[]> = {
  의성읍: ['중리리', '도동리', '후죽리', '상리리', '철파리', '원당리', '업리리', '팔성리'],
  단촌면: ['세촌리', '하화리', '구계리', '방하리'],
  점곡면: ['서변리', '윤암리', '사촌리', '명고리'],
  옥산면: ['입암리', '신계리', '금봉리', '실업리'],
  사곡면: ['화전리', '오상리', '신감리', '양지리'],
  춘산면: ['빙계리', '효선리', '신흥리', '금천리'],
  가음면: ['가산리', '현리리', '장리리', '순호리'],
  금성면: ['탑리리', '산운리', '수정리', '대리리'],
  봉양면: ['도리원리', '화전리', '장대리', '구미리'],
  비안면: ['동부리', '서부리', '이두리', '용천리'],
  구천면: ['용사리', '조성리', '내산리', '청산리'],
  단밀면: ['생송리', '낙정리', '서제리', '속암리'],
  단북면: ['연제리', '이연리', '성암리', '효제리'],
  안계면: ['용기리', '교촌리', '봉양리', '서부리'],
  다인면: ['서릉리', '용곡리', '덕미리', '외정리'],
  신평면: ['중률리', '교안리', '덕봉리', '검곡리'],
  안평면: ['박곡리', '석탑리', '창길리', '금곡리'],
  안사면: ['쌍호리', '월소리', '신수리', '중하리'],
};

const EMD_COLS = 3;
const EMD_ROWS = 6;

export function swlEmdCode(emdIdx: number): string {
  return `47730${String(250 + emdIdx * 10).padStart(3, '0')}`;
}

export function swlRiCode(emdIdx: number, riIdx: number): string {
  return `${swlEmdCode(emdIdx)}${String(21 + riIdx).padStart(2, '0')}`;
}

export function swlEmdRect(emdIdx: number): SwlRect {
  const e = SWL_MOCK_EXTENT_5181;
  const w = (e.maxX - e.minX) / EMD_COLS;
  const h = (e.maxY - e.minY) / EMD_ROWS;
  const col = emdIdx % EMD_COLS;
  const row = Math.floor(emdIdx / EMD_COLS);
  return {
    minX: e.minX + col * w,
    maxX: e.minX + (col + 1) * w,
    maxY: e.maxY - row * h,
    minY: e.maxY - (row + 1) * h,
  };
}

export function swlRiRect(emdIdx: number, riIdx: number): SwlRect {
  const emd = SWL_MOCK_EMDS[emdIdx]!;
  const count = SWL_MOCK_RI[emd].length;
  const cols = count > 4 ? 4 : 2;
  const rows = Math.ceil(count / cols);
  const r = swlEmdRect(emdIdx);
  const w = (r.maxX - r.minX) / cols;
  const h = (r.maxY - r.minY) / rows;
  const col = riIdx % cols;
  const row = Math.floor(riIdx / cols);
  return {
    minX: r.minX + col * w,
    maxX: r.minX + (col + 1) * w,
    maxY: r.maxY - row * h,
    minY: r.maxY - (row + 1) * h,
  };
}

/** 점(5181)이 놓인 읍면·리. 범위 밖이면 가장 가까운 칸으로 */
export function swlLocateRi(x: number, y: number): {
  emdIdx: number;
  riIdx: number;
  emd: string;
  ri: string;
  riCode: string;
} {
  const e = SWL_MOCK_EXTENT_5181;
  const cx = Math.min(e.maxX - 0.01, Math.max(e.minX, x));
  const cy = Math.min(e.maxY - 0.01, Math.max(e.minY + 0.01, y));
  for (let i = 0; i < SWL_MOCK_EMDS.length; i++) {
    const r = swlEmdRect(i);
    if (cx < r.minX || cx >= r.maxX || cy <= r.minY || cy > r.maxY) continue;
    const emd = SWL_MOCK_EMDS[i]!;
    const ris = SWL_MOCK_RI[emd];
    for (let j = 0; j < ris.length; j++) {
      const rr = swlRiRect(i, j);
      if (cx >= rr.minX && cx < rr.maxX && cy > rr.minY && cy <= rr.maxY) {
        return { emdIdx: i, riIdx: j, emd, ri: ris[j]!, riCode: swlRiCode(i, j) };
      }
    }
    return { emdIdx: i, riIdx: 0, emd, ri: ris[0]!, riCode: swlRiCode(i, 0) };
  }
  return { emdIdx: 0, riIdx: 0, emd: SWL_MOCK_EMDS[0], ri: SWL_MOCK_RI[SWL_MOCK_EMDS[0]][0]!, riCode: swlRiCode(0, 0) };
}

/** POLYGON·MULTIPOLYGON 여러 개를 MULTIPOLYGON 하나로 (실제 합집합 계산은 하지 않음) */
function mergePolygonWkts(wkts: string[]): string | null {
  if (wkts.length === 1) return wkts[0]!;
  const bodies: string[] = [];
  for (const raw of wkts) {
    const w = raw.trim();
    const multi = w.match(/^MULTIPOLYGON\s*\((.*)\)\s*$/i);
    if (multi) {
      bodies.push(...multi[1]!.trim().split(/\)\s*\)\s*,\s*\(\s*\(/).map((part, i, arr) => {
        let p = part.trim();
        if (i > 0) p = '((' + p;
        if (i < arr.length - 1) p = p + '))';
        return p;
      }));
      continue;
    }
    const poly = w.match(/^POLYGON\s*(\(.*\))\s*$/i);
    if (poly) {
      bodies.push(poly[1]!.trim());
      continue;
    }
    return null;
  }
  return bodies.length ? `MULTIPOLYGON(${bodies.join(',')})` : null;
}

function rectCenter(r: SwlRect): { x: number; y: number } {
  return { x: Math.round((r.minX + r.maxX) / 2), y: Math.round((r.minY + r.maxY) / 2) };
}

function emdIdxByCode(code: string): number {
  return SWL_MOCK_EMDS.findIndex((_, i) => swlEmdCode(i) === code);
}

export const swlCommonMockHandlers: Record<string, SwlMockHandler> = {
  'devTestService.getEmdRiOptions': () => ({
    emd: SWL_MOCK_EMDS.map((name, i) => ({ code: swlEmdCode(i), name })),
  }),

  'devTestService.getRiOptionsByEmd': (params) => {
    const emdCode = String(params.emdCode ?? '').trim();
    const ri: { code: string; name: string }[] = [];
    SWL_MOCK_EMDS.forEach((emd, i) => {
      if (emdCode && swlEmdCode(i) !== emdCode) return;
      SWL_MOCK_RI[emd].forEach((name, j) => ri.push({ code: swlRiCode(i, j), name }));
    });
    return { ri };
  },

  'devTestService.getEmdGeometry': (params) => {
    const emdCode = String(params.emdCode ?? '').trim();
    if (!emdCode) return { wkt: null, error: 'emdCode required' };
    const idx = emdIdxByCode(emdCode);
    if (idx < 0) return { wkt: null, center: null };
    const r = swlEmdRect(idx);
    return { wkt: swlRectWkt(r), center: rectCenter(r) };
  },

  'devTestService.getRiGeometry': (params) => {
    const riCode = String(params.riCode ?? '').trim();
    if (!riCode) return { wkt: null, error: 'riCode required' };
    const idx = emdIdxByCode(riCode.slice(0, 8));
    if (idx < 0) return { wkt: null, center: null };
    const riIdx = Number(riCode.slice(8)) - 21;
    if (!Number.isInteger(riIdx) || riIdx < 0 || riIdx >= SWL_MOCK_RI[SWL_MOCK_EMDS[idx]!].length) {
      return { wkt: null, center: null };
    }
    const r = swlRiRect(idx, riIdx);
    return { wkt: swlRectWkt(r), center: rectCenter(r) };
  },

  'devTestService.unionWkts5181': (params) => {
    const wkts = Array.isArray(params.wkts)
      ? (params.wkts as unknown[]).map((w) => String(w ?? '').trim()).filter(Boolean)
      : [];
    if (wkts.length === 0) return { wkt: null, error: 'wkts required' };
    const rects = wkts.flatMap(swlWktRingRects);
    const center =
      rects.length > 0
        ? {
            x: (Math.min(...rects.map((r) => r.minX)) + Math.max(...rects.map((r) => r.maxX))) / 2,
            y: (Math.min(...rects.map((r) => r.minY)) + Math.max(...rects.map((r) => r.maxY))) / 2,
          }
        : null;
    return { wkt: mergePolygonWkts(wkts) ?? wkts[0], center };
  },
};
