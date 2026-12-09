/**
 * 하수도 공사대장(swl_cons_as / swl_cons_as_solo) 목업.
 * 전체 1,469건 규모 중 화면에 쓰는 백여 건을 swlSeeded 로 결정적으로 만든다(새로고침해도 같음).
 * 도형은 EPSG:5181 사각 구간(도로 따라 길쭉한 공사구간)으로 만들고, 응답 좌표계는 서비스와 같게
 * 본표 4326 GeoJSON, 필지(공사위치) 3857 GeoJSON 으로 돌려준다.
 */
import type { SwlMockHandler } from './types';
import { SWL_MOCK_EMDS, SWL_MOCK_EXTENT_5181, swlSeeded } from './types';
import {
  SWL_MOCK_RI,
  swl5181To3857,
  swl5181To4326,
  swlExtent3857To5181,
  swlLocateRi,
  swlRectIntersection,
  swlRectRing,
  swlRectsIntersect,
  swlRectTo3857Extent,
  swlRiRect,
  swlWktRingRects,
  type SwlRect,
} from './commonMock';
import { listBssbCustomersInRings } from './facilityMock';

/** 하수 공사대장 전체 건수(시안 표시용) */
const SWL_CONS_TOTAL = 1469;

type Geom4326 = { type: 'MultiPolygon'; coordinates: [number, number][][][] };

type ParcelItem = {
  address: string;
  id?: string;
  remark?: string;
  descript?: string;
  pnu?: string;
  extent3857: [number, number, number, number] | null;
  geometry3857?: Record<string, unknown> | null;
};

/** consDataAsService ConsDataAsRow 와 같은 모양 */
type ConsRow = {
  consCode: string;
  consName: string;
  consLocat: string;
  consVolum: string;
  riverName: string;
  contDate: string;
  startDate: string;
  doneDate: string;
  sdoneDate: string;
  businName: string;
  ceoName: string;
  businPhon: string;
  businAddr: string;
  directPos: string;
  directNam: string;
  amountPre: string;
  amountVar: string;
  amountCha: string;
  amountAft: string;
  reason: string;
  descript: string;
  geom: Geom4326 | null;
  parcels: ParcelItem[];
};

type Zone = { id: string; address: string; remark: string; rect: SwlRect };

type MockWork = {
  row: Omit<ConsRow, 'geom' | 'parcels'>;
  rect: SwlRect;
  zones: Zone[];
  emd: string;
  year: number;
  geom: Geom4326;
};

const COMPANIES = [
  { name: '(주)의성종합건설', ceo: '김태호', addr: '경상북도 의성군 의성읍 중앙길 41' },
  { name: '대명토건(주)', ceo: '박상우', addr: '경상북도 의성군 봉양면 도리원길 12' },
  { name: '(주)한솔이엔씨', ceo: '이정민', addr: '경상북도 안동시 경북대로 233' },
  { name: '경북환경건설(주)', ceo: '최윤석', addr: '경상북도 의성군 안계면 안계길 88' },
  { name: '(주)청송토건', ceo: '정대훈', addr: '경상북도 청송군 청송읍 중앙로 17' },
  { name: '태영개발(주)', ceo: '한기철', addr: '경상북도 의성군 금성면 탑리길 5' },
  { name: '(주)우진건설', ceo: '오세영', addr: '대구광역시 북구 침산로 102' },
  { name: '삼일토건(주)', ceo: '윤재성', addr: '경상북도 의성군 다인면 다인로 30' },
  { name: '(주)동해수처리', ceo: '서민규', addr: '경상북도 포항시 남구 대송로 61' },
  { name: '금강종합건설(주)', ceo: '장현수', addr: '경상북도 군위군 군위읍 동서길 9' },
] as const;

const DIRECTORS = [
  { pos: '환경6급', name: '김민수' },
  { pos: '시설6급', name: '이수진' },
  { pos: '환경7급', name: '박준영' },
  { pos: '시설7급', name: '정하늘' },
  { pos: '환경8급', name: '최지훈' },
  { pos: '시설6급', name: '권혁준' },
] as const;

const DIP = ['200', '250', '300', '400', '450', '500', '600'] as const;

function pick<T>(rnd: () => number, list: readonly T[]): T {
  return list[Math.floor(rnd() * list.length)]!;
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function ymd(d: Date): string {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

function addDays(d: Date, days: number): Date {
  const out = new Date(d.getTime());
  out.setDate(out.getDate() + days);
  return out;
}

function round1000(n: number): number {
  return Math.round(n / 1000) * 1000;
}

function riStem(ri: string): string {
  return ri.endsWith('리') && ri.length > 2 ? ri.slice(0, -1) : ri;
}

function clampRect(r: SwlRect): SwlRect {
  const e = SWL_MOCK_EXTENT_5181;
  const dx = r.minX < e.minX ? e.minX - r.minX : r.maxX > e.maxX ? e.maxX - r.maxX : 0;
  const dy = r.minY < e.minY ? e.minY - r.minY : r.maxY > e.maxY ? e.maxY - r.maxY : 0;
  return { minX: r.minX + dx, maxX: r.maxX + dx, minY: r.minY + dy, maxY: r.maxY + dy };
}

/** 사각 구간 하나(길쭉한 공사구간) */
function corridor(cx: number, cy: number, len: number, width: number, horizontal: boolean): SwlRect {
  return clampRect(
    horizontal
      ? { minX: cx - len / 2, maxX: cx + len / 2, minY: cy - width / 2, maxY: cy + width / 2 }
      : { minX: cx - width / 2, maxX: cx + width / 2, minY: cy - len / 2, maxY: cy + len / 2 }
  );
}

function ring4326(r: SwlRect): [number, number][] {
  return swlRectRing(r).map(([x, y]) => swl5181To4326(x, y));
}

function polygon3857(r: SwlRect): Record<string, unknown> {
  return { type: 'Polygon', coordinates: [swlRectRing(r).map(([x, y]) => swl5181To3857(x, y))] };
}

/** 긴 축 방향으로 n 조각 */
function splitRect(r: SwlRect, n: number): SwlRect[] {
  const horizontal = r.maxX - r.minX >= r.maxY - r.minY;
  const out: SwlRect[] = [];
  for (let i = 0; i < n; i++) {
    if (horizontal) {
      const w = (r.maxX - r.minX) / n;
      out.push({ minX: r.minX + i * w, maxX: r.minX + (i + 1) * w, minY: r.minY, maxY: r.maxY });
    } else {
      const h = (r.maxY - r.minY) / n;
      out.push({ minX: r.minX, maxX: r.maxX, minY: r.minY + i * h, maxY: r.minY + (i + 1) * h });
    }
  }
  return out;
}

function rectLen(r: SwlRect): number {
  return Math.max(r.maxX - r.minX, r.maxY - r.minY);
}

type Draft = {
  name: string;
  emdIdx: number;
  riIdx: number;
  rect: SwlRect;
  start: Date;
  kind: 'pipe' | 'drain' | 'manhole' | 'emergency' | 'sewage' | 'storm';
  amountScale: number;
};

function randomPointInRi(rnd: () => number, emdIdx: number, riIdx: number, margin: number) {
  const r = swlRiRect(emdIdx, riIdx);
  const mx = Math.min(margin, (r.maxX - r.minX) / 3);
  const my = Math.min(margin, (r.maxY - r.minY) / 3);
  return {
    x: r.minX + mx + rnd() * (r.maxX - r.minX - 2 * mx),
    y: r.minY + my + rnd() * (r.maxY - r.minY - 2 * my),
  };
}

function pickEmd(rnd: () => number): number {
  // 의성읍·안계면·봉양면에 공사가 몰리게
  const v = rnd();
  if (v < 0.28) return 0;
  if (v < 0.38) return SWL_MOCK_EMDS.indexOf('안계면');
  if (v < 0.46) return SWL_MOCK_EMDS.indexOf('봉양면');
  return Math.floor(rnd() * SWL_MOCK_EMDS.length);
}

function buildDrafts(): Draft[] {
  const rnd = swlSeeded(3961);
  const drafts: Draft[] = [];
  const PROJECTS = 46;
  for (let p = 0; p < PROJECTS; p++) {
    const emdIdx = pickEmd(rnd);
    const emd = SWL_MOCK_EMDS[emdIdx]!;
    const riIdx = Math.floor(rnd() * SWL_MOCK_RI[emd].length);
    const ri = SWL_MOCK_RI[emd][riIdx]!;
    const year = 2010 + Math.floor(rnd() * 16);
    const t = rnd();
    const base = randomPointInRi(rnd, emdIdx, riIdx, 400);
    const horizontal = rnd() < 0.5;
    const baseStart = new Date(year, Math.floor(rnd() * 10), 1 + Math.floor(rnd() * 27));

    if (t < 0.38) {
      // 지구 하수관로 정비사업 — 1~4차, 차수마다 이어지는 구간
      const phases = 1 + Math.floor(rnd() * 4);
      const len = 350 + rnd() * 500;
      for (let k = 0; k < phases; k++) {
        const shift = k * len * 0.8;
        const cx = horizontal ? base.x + shift : base.x;
        const cy = horizontal ? base.y : base.y - shift;
        drafts.push({
          name: `${year}년 ${emd} ${riStem(ri)}지구 하수관로 정비사업(${k + 1}차)`,
          emdIdx,
          riIdx,
          rect: corridor(cx, cy, len, 10 + Math.floor(rnd() * 5), horizontal),
          start: addDays(baseStart, k * (300 + Math.floor(rnd() * 120))),
          kind: 'pipe',
          amountScale: 4 + rnd() * 16,
        });
      }
    } else if (t < 0.55) {
      drafts.push({
        name: `${year}년 ${emd} ${ri} 배수설비 정비공사`,
        emdIdx,
        riIdx,
        rect: corridor(base.x, base.y, 220 + rnd() * 300, 18 + rnd() * 10, horizontal),
        start: baseStart,
        kind: 'drain',
        amountScale: 1.5 + rnd() * 5,
      });
    } else if (t < 0.7) {
      const parts = 1 + Math.floor(rnd() * 2);
      const len = 150 + rnd() * 250;
      for (let k = 0; k < parts; k++) {
        const shift = k * len * 0.9;
        drafts.push({
          name: `${year}년 ${emd} ${ri} 노후 맨홀 보수공사(${k + 1}구간)`,
          emdIdx,
          riIdx,
          rect: corridor(horizontal ? base.x + shift : base.x, horizontal ? base.y : base.y + shift, len, 8, horizontal),
          start: addDays(baseStart, k * 45),
          kind: 'manhole',
          amountScale: 0.3 + rnd() * 1.2,
        });
      }
    } else if (t < 0.82) {
      // 하수도 긴급보수 — 같은 해 여러 곳
      const spots = 2 + Math.floor(rnd() * 4);
      for (let k = 0; k < spots; k++) {
        const e2 = k === 0 ? emdIdx : pickEmd(rnd);
        const emd2 = SWL_MOCK_EMDS[e2]!;
        const r2 = Math.floor(rnd() * SWL_MOCK_RI[emd2].length);
        const pt = randomPointInRi(rnd, e2, r2, 300);
        drafts.push({
          name: `${year}년 하수도 긴급보수(${emd2} ${SWL_MOCK_RI[emd2][r2]} 일원)`,
          emdIdx: e2,
          riIdx: r2,
          rect: corridor(pt.x, pt.y, 40 + rnd() * 90, 8, rnd() < 0.5),
          start: addDays(baseStart, k * 30 + Math.floor(rnd() * 20)),
          kind: 'emergency',
          amountScale: 0.1 + rnd() * 0.5,
        });
      }
    } else if (t < 0.92) {
      const parts = 1 + Math.floor(rnd() * 2);
      const len = 500 + rnd() * 400;
      for (let k = 0; k < parts; k++) {
        const shift = k * len * 0.85;
        drafts.push({
          name: `${year}년 ${emd} ${riStem(ri)}지구 오수관로 신설공사(${k + 1}차)`,
          emdIdx,
          riIdx,
          rect: corridor(horizontal ? base.x - shift : base.x, horizontal ? base.y : base.y + shift, len, 12, horizontal),
          start: addDays(baseStart, k * 365),
          kind: 'sewage',
          amountScale: 6 + rnd() * 14,
        });
      }
    } else {
      drafts.push({
        name: `${year}년 ${emd} ${ri} 우수관로 개량공사`,
        emdIdx,
        riIdx,
        rect: corridor(base.x, base.y, 300 + rnd() * 400, 12, horizontal),
        start: baseStart,
        kind: 'storm',
        amountScale: 2 + rnd() * 8,
      });
    }
  }
  return drafts;
}

function volumeText(rnd: () => number, d: Draft): string {
  const len = Math.round(rectLen(d.rect));
  const dip = pick(rnd, DIP);
  switch (d.kind) {
    case 'pipe':
      return `하수관로 D${dip}㎜ L=${len}m, 맨홀 ${Math.max(3, Math.round(len / 40))}개소`;
    case 'sewage':
      return `오수관로 D${dip}㎜ L=${len}m, 배수설비 ${20 + Math.floor(rnd() * 120)}가구`;
    case 'storm':
      return `우수관로 D${pick(rnd, ['600', '800', '1000'] as const)}㎜ L=${len}m`;
    case 'drain':
      return `배수설비 ${30 + Math.floor(rnd() * 150)}가구, 연결관 L=${len}m`;
    case 'manhole':
      return `맨홀 보수 ${4 + Math.floor(rnd() * 20)}개소, 뚜껑 교체 ${2 + Math.floor(rnd() * 10)}개`;
    default:
      return `관로 보수 L=${len}m, 맨홀 ${1 + Math.floor(rnd() * 3)}개소`;
  }
}

const REASONS = ['설계변경(물량 증가)', '설계변경(지장물 이설)', '물가변동', '공법 변경', '연장 감소'] as const;

function buildWorks(): MockWork[] {
  const drafts = buildDrafts().sort((a, b) => a.start.getTime() - b.start.getTime());
  const rnd = swlSeeded(73961);
  const today = new Date(2026, 11, 8);
  return drafts.map((d, i) => {
    const codeNo = Math.max(1, Math.round(((i + 1) * SWL_CONS_TOTAL) / drafts.length));
    const consCode = `SWL_${String(codeNo).padStart(6, '0')}`;
    const emd = SWL_MOCK_EMDS[d.emdIdx]!;
    const ri = SWL_MOCK_RI[emd][d.riIdx]!;
    const company = pick(rnd, COMPANIES);
    const director = pick(rnd, DIRECTORS);
    const contDate = addDays(d.start, -(5 + Math.floor(rnd() * 20)));
    const duration = d.kind === 'emergency' ? 7 + Math.floor(rnd() * 25) : 60 + Math.floor(rnd() * 300);
    const done = addDays(d.start, duration);
    const ongoing = done.getTime() > today.getTime();
    const delay = rnd() < 0.2 ? Math.floor(rnd() * 40) : 0;
    const amountPre = round1000(d.amountScale * 1e8 * (0.85 + rnd() * 0.3));
    let amountVar = 0;
    let amountCha = 0;
    let reason = '';
    if (rnd() < 0.28) {
      reason = pick(rnd, REASONS);
      if (reason === '연장 감소') amountCha = round1000(amountPre * (0.03 + rnd() * 0.08));
      else amountVar = round1000(amountPre * (0.02 + rnd() * 0.15));
    }
    const amountAft = amountPre + amountVar - amountCha;
    const zoneCount = d.kind === 'emergency' ? 1 : 1 + Math.floor(rnd() * Math.min(4, Math.ceil(rectLen(d.rect) / 150)));
    const zones: Zone[] = splitRect(d.rect, zoneCount).map((r, z) => {
      const lot = 100 + Math.floor(rnd() * 800);
      return {
        id: `${consCode}-${z + 1}`,
        address: `경상북도 의성군 ${emd} ${ri} ${lot}${rnd() < 0.4 ? `-${1 + Math.floor(rnd() * 9)}` : ''} 일원`,
        remark: `${z + 1}구간 L=${Math.round(rectLen(r))}m`,
        rect: r,
      };
    });
    const warrantyEnd = addDays(done, delay + 730);
    const status = ongoing ? '시공중' : warrantyEnd.getTime() > today.getTime() ? '준공(하자담보기간)' : '준공';
    return {
      emd,
      year: d.start.getFullYear(),
      rect: d.rect,
      zones,
      geom: { type: 'MultiPolygon', coordinates: [[ring4326(d.rect)]] },
      row: {
        consCode,
        consName: d.name,
        consLocat: `경상북도 의성군 ${emd} ${ri} 일원`,
        consVolum: volumeText(rnd, d),
        riverName: '',
        contDate: ymd(contDate),
        startDate: ymd(d.start),
        doneDate: ymd(done),
        sdoneDate: ongoing ? '' : ymd(addDays(done, delay)),
        businName: company.name,
        ceoName: company.ceo,
        businPhon: `054-${830 + Math.floor(rnd() * 10)}-${String(1000 + Math.floor(rnd() * 9000))}`,
        businAddr: company.addr,
        directPos: director.pos,
        directNam: director.name,
        amountPre: String(amountPre),
        amountVar: amountVar ? String(amountVar) : '',
        amountCha: amountCha ? String(amountCha) : '',
        amountAft: String(amountAft),
        reason,
        descript: `상태: ${status}`,
      },
    };
  });
}

let worksCache: MockWork[] | null = null;
function works(): MockWork[] {
  if (!worksCache) worksCache = buildWorks();
  return worksCache;
}

function findWork(code: unknown): MockWork | undefined {
  const c = String(code ?? '').trim();
  return c ? works().find((w) => w.row.consCode === c) : undefined;
}

function zoneItems(w: MockWork, includeGeometry: boolean): ParcelItem[] {
  return w.zones.map((z) => ({
    id: z.id,
    address: z.address,
    remark: z.remark,
    descript: '',
    extent3857: swlRectTo3857Extent(z.rect),
    ...(includeGeometry ? { geometry3857: polygon3857(z.rect) } : {}),
  }));
}

function toRow(w: MockWork, includeGeometry: boolean): ConsRow {
  return { ...w.row, geom: includeGeometry ? w.geom : null, parcels: [] };
}

function workMatchesKeyword(w: MockWork, kw: string): boolean {
  if (!kw) return true;
  const q = kw.toLowerCase();
  return Object.values(w.row).some((v) => String(v).toLowerCase().includes(q));
}

function hash01(a: number, b: number, salt = 0): number {
  let h = (Math.imul(a | 0, 73856093) ^ Math.imul(b | 0, 19349663) ^ Math.imul(salt, 83492791)) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 2246822519) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 3266489917) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** 지적 격자(32m×26m) — 같은 칸은 늘 같은 필지 */
const CELL_W = 32;
const CELL_H = 26;
const JIMOKS = ['도', '도', '대', '전', '답', '대', '구', '잡', '임', '과'] as const;
const OWN_CODES = ['01', '01', '01', '01', '02', '05', '05', '06', '07', '04'] as const;

type MockParcel = {
  key: string;
  address: string;
  pnu: string;
  jimok: string;
  cell: SwlRect;
};

function parcelAtCell(gx: number, gy: number): MockParcel {
  const cell = { minX: gx * CELL_W, maxX: (gx + 1) * CELL_W, minY: gy * CELL_H, maxY: (gy + 1) * CELL_H };
  const loc = swlLocateRi(cell.minX + CELL_W / 2, cell.minY + CELL_H / 2);
  const bon = 1 + ((((gx * 31 + gy * 17) % 1200) + 1200) % 1200);
  const bu = Math.floor(hash01(gx, gy, 7) * 4);
  const jimok = JIMOKS[Math.floor(hash01(gx, gy, 3) * JIMOKS.length)]!;
  const mountain = jimok === '임' && hash01(gx, gy, 11) < 0.5;
  return {
    key: `${gx}:${gy}`,
    address: `경상북도 의성군 ${loc.emd} ${loc.ri} ${mountain ? '산' : ''}${bon}${bu ? `-${bu}` : ''}`,
    pnu: `${loc.riCode}${mountain ? '2' : '1'}${String(bon).padStart(4, '0')}${String(bu).padStart(4, '0')}`,
    jimok,
    cell,
  };
}

function parcelAtPoint(x: number, y: number): MockParcel {
  return parcelAtCell(Math.floor(x / CELL_W), Math.floor(y / CELL_H));
}

function parcelsInRects(rects: SwlRect[], limit: number, clip: boolean) {
  const seen = new Set<string>();
  const out: Array<{
    address: string;
    pnu: string;
    jimok: string;
    areaSqm: number;
    intersectAreaSqm?: number;
    extent3857: [number, number, number, number] | null;
    geometry3857: Record<string, unknown> | null;
  }> = [];
  for (const r of rects) {
    const gx0 = Math.floor(r.minX / CELL_W);
    const gx1 = Math.floor(r.maxX / CELL_W);
    const gy0 = Math.floor(r.minY / CELL_H);
    const gy1 = Math.floor(r.maxY / CELL_H);
    for (let gx = gx0; gx <= gx1; gx++) {
      for (let gy = gy0; gy <= gy1; gy++) {
        if (out.length >= limit) return out;
        const key = `${gx}:${gy}`;
        if (seen.has(key)) continue;
        const p = parcelAtCell(gx, gy);
        const part = swlRectIntersection(p.cell, r);
        if (!part || (part.maxX - part.minX) * (part.maxY - part.minY) <= 0.01) continue;
        seen.add(key);
        const shape = clip ? part : p.cell;
        out.push({
          address: p.address,
          pnu: p.pnu,
          jimok: p.jimok,
          areaSqm: CELL_W * CELL_H,
          ...(clip ? { intersectAreaSqm: Math.round((part.maxX - part.minX) * (part.maxY - part.minY) * 100) / 100 } : {}),
          extent3857: swlRectTo3857Extent(shape),
          geometry3857: polygon3857(shape),
        });
      }
    }
  }
  return out;
}

const BUILDING_NAMES = ['', '', '단독주택', '근린생활시설', '창고', '경로당', '주택', '축사', '마을회관', ''] as const;

function buildingsInRects(rects: SwlRect[], limit: number) {
  const seen = new Set<string>();
  const out: Array<{
    key: string;
    kind: 'building' | 'buildingGroup';
    name: string;
    address: string;
    pnu: string;
    jimok: string;
    areaSqm: number | null;
    intersectAreaSqm: number | null;
    geometry3857: Record<string, unknown> | null;
    extent3857: [number, number, number, number] | null;
  }> = [];
  const push = (b: SwlRect, area: SwlRect) => {
    const k = `${Math.round(b.minX)}:${Math.round(b.minY)}`;
    if (seen.has(k) || out.length >= limit) return;
    const part = swlRectIntersection(b, area);
    if (!part) return;
    seen.add(k);
    const cx = (b.minX + b.maxX) / 2;
    const cy = (b.minY + b.maxY) / 2;
    const parcel = parcelAtPoint(cx, cy);
    const h = hash01(Math.round(cx), Math.round(cy), 5);
    const group = h > 0.9;
    out.push({
      key: `${group ? 'buildingGroup' : 'building'}:(${Math.round(cx) % 1000},${Math.round(cy) % 1000})`,
      kind: group ? 'buildingGroup' : 'building',
      name: BUILDING_NAMES[Math.floor(h * BUILDING_NAMES.length)]!,
      address: parcel.address,
      pnu: parcel.pnu,
      jimok: '대',
      areaSqm: Math.round((b.maxX - b.minX) * (b.maxY - b.minY) * 100) / 100,
      intersectAreaSqm: Math.round((part.maxX - part.minX) * (part.maxY - part.minY) * 100) / 100,
      geometry3857: polygon3857(b),
      extent3857: swlRectTo3857Extent(b),
    });
  };
  for (const r of rects) {
    const w = r.maxX - r.minX;
    const h = r.maxY - r.minY;
    if (Math.min(w, h) <= 60) {
      // 길쭉한 공사구간 — 양옆 도로변 건물이 구간 경계에 걸침
      const horizontal = w >= h;
      const len = horizontal ? w : h;
      for (let s = 15, n = 0; s < len; s += 38, n++) {
        const seed = hash01(Math.round(r.minX + s), Math.round(r.minY + s), 9);
        if (seed < 0.35) continue;
        const bw = 9 + seed * 8;
        const bh = 8 + seed * 5;
        const side = n % 2 === 0;
        const b = horizontal
          ? {
              minX: r.minX + s - bw / 2,
              maxX: r.minX + s + bw / 2,
              minY: side ? r.maxY - 2.5 : r.minY - bh + 2.5,
              maxY: side ? r.maxY - 2.5 + bh : r.minY + 2.5,
            }
          : {
              minY: r.minY + s - bw / 2,
              maxY: r.minY + s + bw / 2,
              minX: side ? r.maxX - 2.5 : r.minX - bh + 2.5,
              maxX: side ? r.maxX - 2.5 + bh : r.minX + 2.5,
            };
        push(b, r);
      }
    } else {
      // 넓은 범위 — 50m 격자마다 일부 칸에 건물
      for (let x = Math.ceil(r.minX / 50) * 50; x < r.maxX; x += 50) {
        for (let y = Math.ceil(r.minY / 50) * 50; y < r.maxY; y += 50) {
          if (out.length >= limit) return out;
          const seed = hash01(x, y, 13);
          if (seed < 0.55) continue;
          push({ minX: x + 5, maxX: x + 17 + seed * 8, minY: y + 6, maxY: y + 16 + seed * 6 }, r);
        }
      }
    }
  }
  return out;
}

export const swlConsMockHandlers: Record<string, SwlMockHandler> = {
  'consDataAsService.listRows': (params) => {
    const keyword = String(params.keyword ?? '').trim();
    const includeGeometry = params.includeGeometry !== false;
    const year = String(params.year ?? '').trim();
    const emd = String(params.emd ?? params.emdName ?? '').trim();
    let list = works().filter((w) => workMatchesKeyword(w, keyword));
    if (year) list = list.filter((w) => w.row.startDate.startsWith(year) || w.row.doneDate.startsWith(year));
    if (emd) list = list.filter((w) => w.emd === emd || w.row.consLocat.includes(emd));
    // 목록은 공사코드 내림차순 (서비스와 같음)
    list = [...list].sort((a, b) => b.row.consCode.localeCompare(a.row.consCode));
    const filtered = Boolean(keyword || year || emd);
    const total = filtered
      ? Math.round((list.length / Math.max(1, works().length)) * SWL_CONS_TOTAL)
      : SWL_CONS_TOTAL;
    const limit = Math.floor(Number(params.limit));
    const page = Math.max(1, Math.floor(Number(params.page)) || 1);
    if (Number.isFinite(limit) && limit > 0) list = list.slice((page - 1) * limit, page * limit);
    return { rows: list.map((w) => toRow(w, includeGeometry)), total };
  },

  'consDataAsService.listGeomsByConsCodes': (params) => {
    const codes = Array.isArray(params.consCodes) ? (params.consCodes as unknown[]) : [];
    const rows = [...new Set(codes.map((c) => String(c ?? '').trim()).filter(Boolean))]
      .slice(0, 500)
      .map((c) => findWork(c))
      .filter((w): w is MockWork => Boolean(w))
      .map((w) => ({ consCode: w.row.consCode, geom: w.geom }));
    return { rows };
  },

  'consDataAsService.getDetailByConsCode': (params) => {
    const code = String(params.consCode ?? '').trim();
    if (!code) return { row: null, error: '공사코드가 필요합니다.' };
    const w = findWork(code);
    if (!w) return { row: null, error: '해당 건을 찾을 수 없습니다.' };
    return { row: { ...toRow(w, true), parcels: zoneItems(w, params.includeParcelGeometry !== false) } };
  },

  'consDataAsService.listParcelsByConsCode': (params) => {
    const w = findWork(params.consCode);
    if (!w) return { items: [] };
    return { items: zoneItems(w, params.includeGeometry === true) };
  },

  'consDataAsService.getExtent3857ByConsCode': (params) => {
    const code = String(params.consCode ?? '').trim();
    if (!code) return { extent3857: null, error: '공사코드가 필요합니다.' };
    const w = findWork(code);
    if (!w) return { extent3857: null, error: '위치(도형)를 찾을 수 없습니다.' };
    return { extent3857: swlRectTo3857Extent(w.rect) };
  },

  'consDataAsService.listConsCodesBySoloView': (params) => {
    const limitRaw = Number(params.limit ?? 500);
    const limit = Number.isFinite(limitRaw) ? Math.min(2000, Math.max(1, Math.floor(limitRaw))) : 500;
    const extent = Array.isArray(params.extent3857) ? (params.extent3857 as unknown[]).map(Number) : [];
    const extentOk =
      extent.length >= 4 && extent.slice(0, 4).every(Number.isFinite) && extent[2]! > extent[0]! && extent[3]! > extent[1]!;
    const search: SwlRect[] = extentOk
      ? [swlExtent3857To5181(extent)].filter((r): r is SwlRect => Boolean(r))
      : swlWktRingRects(String(params.wkt5181 ?? ''));
    if (search.length === 0) return { consCodes: [] };
    const consCodes = works()
      .filter((w) => w.zones.some((z) => search.some((s) => swlRectsIntersect(z.rect, s))))
      .map((w) => w.row.consCode)
      .sort()
      .slice(0, limit);
    return { consCodes };
  },

  'consDataAsService.listIntersectingRows': (params) => {
    const search = swlWktRingRects(String(params.wkt5181 ?? ''));
    if (search.length === 0) return { rows: [] };
    const exclude = String(params.excludeConsCode ?? '').trim();
    const limitRaw = Number(params.limit ?? 200);
    const limit = Number.isFinite(limitRaw) ? Math.min(500, Math.max(1, Math.floor(limitRaw))) : 200;
    const rows = works()
      .filter((w) => w.row.consCode !== exclude && search.some((s) => swlRectsIntersect(w.rect, s)))
      .sort(
        (a, b) =>
          (b.row.doneDate || b.row.sdoneDate).localeCompare(a.row.doneDate || a.row.sdoneDate) ||
          a.row.consName.localeCompare(b.row.consName, 'ko')
      )
      .slice(0, limit)
      .map((w) => ({
        consCode: w.row.consCode,
        consName: w.row.consName,
        consLocat: w.row.consLocat,
        doneDate: w.row.doneDate,
        sdoneDate: w.row.sdoneDate,
        amountPre: w.row.amountPre,
        amountAft: w.row.amountAft,
        geom: w.geom,
      }));
    return { rows };
  },

  /** 알림설정 — 시안은 저장하지 않는다(화면은 브라우저 캐시로 유지) */
  'consAlertService.getSettings': (params) => {
    const consCode = String(params.consCode ?? params.workId ?? '').trim();
    if (!consCode) return { settings: null, error: '공사코드가 필요합니다.' };
    return { settings: null, kind: params.kind === 'wtl' ? 'wtl' : 'swl' };
  },

  'consAlertService.saveSettings': (params) => {
    const consCode = String(params.consCode ?? params.workId ?? '').trim();
    if (!consCode) return { ok: false, error: '공사코드가 필요합니다.' };
    return { ok: true, kind: params.kind === 'wtl' ? 'wtl' : 'swl' };
  },

  /** 관련 필지 탭 — 검색 도형과 겹치는 지적(목업 격자) */
  'layerRowService.listJijukParcelsByGeomWkt5181': (params) => {
    const wkt = String(params.wkt5181 ?? '').trim();
    if (!wkt) return { parcels: [], error: 'wkt5181이 필요합니다.' };
    const limit = Math.min(Math.max(Math.floor(Number(params.limit ?? 500)) || 500, 1), 5000);
    return { parcels: parcelsInRects(swlWktRingRects(wkt), limit, params.clipToSearchGeom === true) };
  },

  'riverBasicPlanService.getJijukOwnGbnByPnus': (params) => {
    const pnus = Array.isArray(params.pnus) ? (params.pnus as unknown[]) : [];
    const byPnu: Record<string, string> = {};
    for (const raw of pnus) {
      const pnu = String(raw ?? '').trim();
      if (!pnu) continue;
      let h = 0;
      for (let i = 0; i < pnu.length; i++) h = (Math.imul(h, 31) + pnu.charCodeAt(i)) >>> 0;
      byPnu[pnu] = OWN_CODES[h % OWN_CODES.length]!;
    }
    return { byPnu };
  },

  'privateLandAnalysisService.listBuildingsIntersectingWkt5181': (params) => {
    const wkt = String(params.wkt5181 ?? '').trim();
    if (!wkt) return { buildings: [], error: '검색 범위가 없습니다.' };
    const buildings = buildingsInRects(swlWktRingRects(wkt), 1000);
    return { buildings, truncated: buildings.length >= 1000 };
  },

  'privateLandAnalysisService.getPrivateLandAnalysisLayerView': (params) => {
    const bbox = Array.isArray(params.bbox) ? (params.bbox as unknown[]).map(Number) : [];
    if (bbox.length !== 4 || bbox.some((v) => !Number.isFinite(v))) return { error: '범위가 없습니다.' };
    return { geometry3857: null, seams3857: null };
  },

  /** 수용가 자리 — 하수는 공사 구간 안 건물 배수설비 */
  'wtlOutageService.refreshWtlOutageZone': (params) => {
    const ring = Array.isArray(params.ring) ? (params.ring as [number, number][]) : undefined;
    const rings = Array.isArray(params.rings) && params.rings.length > 0
      ? (params.rings as [number, number][][])
      : ring
        ? [ring]
        : [];
    return { customers: listBssbCustomersInRings(rings), addresses: [], parcels: [], ring: rings[0], rings };
  },
};
