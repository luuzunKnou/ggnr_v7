/**
 * 하수행정 시안 — 하수 관망조회 목업 (wtlNetworkService·elevationService 일부 + 내보내기 목록).
 * 레이어마다 swlSeeded 로 결정적 생성(새로고침해도 같은 값). 좌표는 EPSG:5181
 * (SWL_MOCK_EXTENT_5181, commonMock 읍면·리 칸 안)에서 만들고, 응답 geom 은 실제 서비스처럼
 * EPSG:4326 GeoJSON 으로 돌려준다.
 */
import type { SwlMockHandler } from './types';
import { SWL_MOCK_EMDS, SWL_MOCK_EXTENT_5181, swlSeeded } from './types';
import {
  SWL_MOCK_RI,
  swl3857To5181,
  swl5181To3857,
  swl5181To4326,
  swlEmdCode,
  swlEmdRect,
  swlExtent3857To5181,
  swlLocateRi,
  swlRiCode,
  swlRiRect,
  swlRectWkt,
  type SwlRect,
  type SwlXY,
} from './commonMock';
import {
  getWtlNetLayerDef,
  type WtlNetGeomKind,
  type WtlNetLayerDef,
} from '@/app/(pages)/map/_mapContents/wtlAdmin/networkMap/wtlNetworkLayerCatalog';
import type {
  WtlNetworkAxisMode,
  WtlNetworkDipFilterOptions,
  WtlNetworkDipMatrix,
  WtlNetworkDipMatrixRow,
  WtlNetworkFilterMeta,
  WtlNetworkRow,
  WtlNetworkSaaMatrix,
  WtlNetworkSaaMatrixRow,
  WtlNetworkStatusStats,
} from '@/app/(pages)/map/_mapContents/wtlAdmin/networkMap/wtlNetworkTypes';
import type { WtlNetMapSourcePayload } from '@/app/(pages)/map/_mapContents/wtlAdmin/networkMap/wtlNetworkMapSources';
import type {
  WtlNetworkListBatchBox,
  WtlNetworkRelatedChildRow,
  WtlNetworkRelatedChildTab,
} from '@/service/wtlNetworkService';
import type {
  ElevationAlongPoint,
  ElevationGridResult,
  WtlManholeInExtent,
  WtlPipeInExtent,
} from '@/service/elevationService';

/* ───────────────────────── 기본 도우미 ───────────────────────── */

type Rnd = () => number;

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}
function round(n: number, d = 2): number {
  const p = 10 ** d;
  return Math.round(n * p) / p;
}
function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}
function hashStr(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}
function pickW<T>(rnd: Rnd, list: readonly (readonly [T, number])[]): T {
  let total = 0;
  for (const [, w] of list) total += w;
  let r = rnd() * total;
  for (const [v, w] of list) {
    r -= w;
    if (r <= 0) return v;
  }
  return list[list.length - 1]![0];
}
function gauss(rnd: Rnd): number {
  const u = Math.max(1e-9, rnd());
  const v = rnd();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}
function num(v: unknown): number | null {
  if (v == null || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}
function str(v: unknown): string {
  return v == null ? '' : String(v).trim();
}
function strList(v: unknown): string[] | null {
  if (!Array.isArray(v)) return null;
  return v.map((x) => str(x)).filter(Boolean);
}
function emdShort(emdIdx: number): string {
  return String(SWL_MOCK_EMDS[emdIdx] ?? '').replace(/[읍면]$/, '');
}

/* ───────────────────────── 코드·분포 ───────────────────────── */

/** field_swl_pipe_lm__MOP_CDE.json 기준 (흉관 표기만 흄관으로) */
const MOP_LABELS: Record<string, string> = {
  MOP000: '미분류',
  MOP001: '닥타일주철관(DCIP)',
  MOP002: '강관(SP)',
  MOP004: '염화비닐관(PVC)',
  MOP005: '폴리에틸렌관(PE)',
  MOP012: '흄관(HP)',
  MOP013: '철근콘크리트관(RC)',
  MOP015: '주철관(CI)',
  MOP026: 'HDPE관',
  MOP033: '철근콘크리트박스(RCB)',
  MOP800: '2중벽PE관',
  MOP801: '3중벽PE관',
};
/** field_swl_spot_ps__MOP_CDE.json (물받이 뚜껑재질) */
const SPOT_MOP_LABELS: Record<string, string> = {
  MOP000: '미분류',
  MOP015: '주철',
  MOP049: 'Steel Grating',
  MOP916: '철근콘크리트관',
};
const SBA_LABELS: Record<string, string> = {
  SBA000: '미분류',
  SBA001: '합류관',
  SBA002: '차집관',
  SBA003: '우수관',
  SBA004: '오수관',
  SBA903: '압송관',
  SBA904: '오수불탐관로',
  SBA906: '우수불탐관로',
  SBA907: '차집불탐관로',
  SBA913: '합류불탐관로',
  SBA999: '기타',
  미분류: '미분류',
};

const MATERIAL_OTHER = '기타';

type W<T> = readonly (readonly [T, number])[];

const DIA_SEWAGE: W<number> = [
  [150, 4], [200, 34], [250, 20], [300, 22], [350, 4], [400, 7], [450, 2],
  [500, 3], [600, 2], [700, 1], [800, 0.6], [900, 0.3], [1000, 0.1],
];
const DIA_RAIN: W<number> = [
  [250, 6], [300, 22], [350, 8], [400, 16], [450, 8], [500, 12], [600, 12],
  [700, 6], [800, 5], [900, 3], [1000, 2],
];
const DIA_COMBINED: W<number> = [
  [300, 15], [400, 15], [450, 10], [500, 14], [600, 16], [700, 10], [800, 9], [900, 6], [1000, 5],
];
const DIA_CONN: W<number> = [[150, 55], [200, 35], [250, 10]];
const DIA_SIDE: W<number> = [[300, 35], [400, 30], [500, 20], [600, 15]];
const DIA_MANH: W<number> = [[600, 10], [900, 55], [1200, 25], [1500, 10]];
const DIA_SPOT: W<number> = [[300, 40], [400, 45], [500, 15]];

const MOP_SEWAGE: W<string> = [
  ['MOP004', 30], ['MOP800', 22], ['MOP012', 18], ['MOP005', 8], ['MOP026', 6],
  ['MOP013', 5], ['MOP001', 4], ['MOP015', 3], ['MOP801', 2], ['MOP000', 2],
];
const MOP_RAIN: W<string> = [
  ['MOP012', 38], ['MOP013', 16], ['MOP800', 18], ['MOP004', 10], ['MOP033', 6],
  ['MOP801', 5], ['MOP015', 3], ['MOP000', 4],
];
const MOP_COMBINED: W<string> = [
  ['MOP012', 35], ['MOP013', 25], ['MOP033', 12], ['MOP800', 10], ['MOP004', 8],
  ['MOP015', 5], ['MOP000', 5],
];
const MOP_CONN: W<string> = [['MOP004', 70], ['MOP005', 15], ['MOP800', 10], ['MOP000', 5]];
const MOP_SIDE: W<string> = [['MOP013', 60], ['MOP033', 20], ['MOP000', 20]];
const MOP_SPOT: W<string> = [['MOP015', 55], ['MOP049', 25], ['MOP916', 10], ['MOP000', 10]];

/** 읍면별 하수시설 비중 (SWL_MOCK_EMDS 순) — 의성읍·안계면에 몰림 */
const EMD_WEIGHTS: W<number> = SWL_MOCK_EMDS.map(
  (_, i) => [i, [26, 4, 3, 3, 3, 3, 3, 8, 8, 5, 3, 3, 3, 12, 5, 2, 3, 2][i] ?? 2] as const
);
/** 처리장·처리구역이 있는 읍면 (의성·안계·봉양·금성·비안·다인·단촌·단밀·옥산) */
const PLANT_EMDS = [0, 13, 8, 7, 9, 14, 1, 11, 3] as const;
const RIVERS = ['남대천', '쌍계천', '위천', '미천', '안계천', '봉양천', '구천', '쌍호천'] as const;

/* ───────────────────────── 레이어 정의 ───────────────────────── */

type Kind =
  | 'pipe' | 'conn' | 'side' | 'manh' | 'spot' | 'spew' | 'rsph' | 'vent' | 'clay'
  | 'dran' | 'pump' | 'aodp' | 'dodp' | 'aodr' | 'dodr' | 'bssb' | 'bssbA' | 'dept' | 'task' | 'pipeA';

/** mix: 한 레이어에 든 분류 코드와 비율 (의성 실제 건수) */
type Spec = { key: string; label: string; count: number; kind: Kind; code?: string; mix?: W<string> };

/** 건수 = 의성 하수 실제 분포 규모 */
const SPECS: readonly Spec[] = [
  { key: 'swl_pipe_lm_sba004', label: '오수관', count: 8568, kind: 'pipe', mix: [['SBA004', 8166], ['SBA904', 402]] },
  { key: 'swl_pipe_lm_sba003', label: '우수관', count: 4910, kind: 'pipe', mix: [['SBA003', 4539], ['SBA906', 371]] },
  { key: 'swl_pipe_lm_etc', label: '하수관거(기타)', count: 13, kind: 'pipe', mix: [['SBA000', 13]] },
  { key: 'swl_conn_ls_sba004', label: '하수연결관(오수)', count: 4691, kind: 'conn', code: 'SBA004' },
  { key: 'swl_side_ls', label: '측구', count: 1342, kind: 'side' },
  { key: 'swl_manh_ps_smu002', label: '오수맨홀', count: 8747, kind: 'manh', code: 'SMU002' },
  { key: 'swl_manh_ps_smu001', label: '우수맨홀', count: 3745, kind: 'manh', code: 'SMU001' },
  { key: 'swl_manh_ps_etc', label: '하수맨홀(기타)', count: 32, kind: 'manh', mix: [['SMU000', 30], ['SMU909', 2]] },
  { key: 'swl_spot_ps_sbd002', label: '오수받이', count: 4484, kind: 'spot', code: 'SBD002' },
  { key: 'swl_spot_ps_sbd001', label: '우수받이', count: 5733, kind: 'spot', mix: [['SBD001', 5722], ['SBD003', 11]] },
  { key: 'swl_spot_ps_etc', label: '물받이(기타)', count: 627, kind: 'spot' },
  { key: 'swl_spew_ps', label: '토구', count: 186, kind: 'spew' },
  { key: 'swl_rsph_ps', label: '역사이펀', count: 24, kind: 'rsph' },
  { key: 'swl_vent_ps', label: '환기구', count: 97, kind: 'vent' },
  { key: 'swl_clay_ps', label: '우수토실', count: 38, kind: 'clay' },
  { key: 'swl_dran_ps', label: '하수처리장', count: 9, kind: 'dran' },
  { key: 'swl_pump_ps', label: '하수펌프장', count: 162, kind: 'pump' },
  { key: 'swl_aodp_as', label: '처리구역', count: 9, kind: 'aodp' },
  { key: 'swl_dodp_as', label: '처리분구', count: 27, kind: 'dodp' },
  { key: 'swl_aodr_as', label: '배수구역', count: 9, kind: 'aodr' },
  { key: 'swl_dodr_as', label: '배수분구', count: 24, kind: 'dodr' },
  { key: 'swl_bssb_ps', label: '배수설비', count: 13840, kind: 'bssb' },
  { key: 'swl_bssb_as', label: '배수설비구역', count: 412, kind: 'bssbA' },
  { key: 'swl_dept_ps', label: '하수관거심도', count: 2380, kind: 'dept' },
  { key: 'swl_task_as', label: '하수 업데이트 내역', count: 58, kind: 'task' },
  // #4109 관로·맨홀을 차집·합류로 더 나눔 (뒤에 붙여 기존 레이어 번호 유지)
  { key: 'swl_pipe_lm_sba002', label: '차집관', count: 233, kind: 'pipe', mix: [['SBA002', 228], ['SBA907', 5]] },
  { key: 'swl_pipe_lm_sba001', label: '합류관', count: 679, kind: 'pipe', code: 'SBA001' },
  { key: 'swl_manh_ps_smu005', label: '차집맨홀', count: 219, kind: 'manh', code: 'SMU005' },
  { key: 'swl_manh_ps_smu004', label: '합류맨홀', count: 589, kind: 'manh', code: 'SMU004' },
  // #4123 압송관 분리, 면형하수관거(의성 156건: SB901 133·SB902 23, 평균 약 130㎡) 추가
  { key: 'swl_pipe_lm_sba903', label: '압송관', count: 357, kind: 'pipe', code: 'SBA903' },
  { key: 'swl_pipe_as', label: '면형하수관거', count: 156, kind: 'pipeA', mix: [['SB901', 133], ['SB902', 23]] },
  // #4117 집수맨홀은 오수·우수가 정해지지 않아 따로 뗌
  { key: 'swl_manh_ps_smu003', label: '집수맨홀', count: 21, kind: 'manh', code: 'SMU003' },
  // #4129 하수연결관 오수·우수 분리. 미분류·가상관은 기타
  { key: 'swl_conn_ls_sba003', label: '하수연결관(우수)', count: 1231, kind: 'conn', code: 'SBA003' },
  { key: 'swl_conn_ls_etc', label: '하수연결관(기타)', count: 180, kind: 'conn', mix: [['SBA000', 116], ['SBA900', 64]] },
];

const SPEC_INDEX = new Map(SPECS.map((s, i) => [s.key, i]));
const SWL_KEYS = SPECS.map((s) => s.key);
const PIPE_KEYS = [
  'swl_pipe_lm_sba004', 'swl_pipe_lm_sba903', 'swl_pipe_lm_sba002', 'swl_pipe_lm_sba001', 'swl_pipe_lm_sba003',
  'swl_pipe_lm_etc', 'swl_conn_ls_sba004', 'swl_conn_ls_sba003', 'swl_conn_ls_etc', 'swl_side_ls',
];
/** 오수계(처리장행)·우수계 관종 — 관경·재질 분포 고를 때 */
const SBA_SEWAGE = new Set(['SBA004', 'SBA904', 'SBA903', 'SBA905']);
const SBA_RAIN = new Set(['SBA003', 'SBA906']);
const SOURCE_ID = '하수';

/** 현황 «시설 개수» — wtlNetworkService SWL_STATUS_FACILITY_LAYERS 와 같은 항목 */
const STATUS_FACILITY_KEYS = [
  'swl_manh_ps_smu002', 'swl_manh_ps_smu005', 'swl_manh_ps_smu004', 'swl_manh_ps_smu001', 'swl_manh_ps_smu003', 'swl_manh_ps_etc',
  'swl_spot_ps_sbd002', 'swl_spot_ps_sbd001', 'swl_spot_ps_etc',
  'swl_spew_ps', 'swl_rsph_ps', 'swl_vent_ps', 'swl_clay_ps',
  'swl_dran_ps', 'swl_pump_ps', 'swl_bssb_ps',
];

/** 레이어별 ogc_fid 시작값 (같은 물리 테이블 분할끼리도 겹치지 않게) */
function fidBase(specIdx: number): number {
  return (specIdx + 1) * 100000;
}

/* ───────────────────────── 생성 ───────────────────────── */

type Feat = {
  fid: number;
  key: string;
  kind: Kind;
  geomKind: WtlNetGeomKind;
  /** 대표점 (5181) */
  x: number;
  y: number;
  /** line 꼭짓점 / area 닫힌 링 (5181) */
  coords: SwlXY[] | null;
  bx0: number;
  by0: number;
  bx1: number;
  by1: number;
  emdIdx: number;
  riIdx: number;
  riCode: string;
  hjd: string;
  name: string;
  dia: number | null;
  mop: string | null;
  year: number | null;
  ymd: string;
  len: number | null;
  /** sba·smu·sbd 등 분류 코드 */
  code: string | null;
  seed: number;
};

function placeInEmd(rnd: Rnd, emdIdx: number): { x: number; y: number; riIdx: number } {
  const emd = SWL_MOCK_EMDS[emdIdx]!;
  const riCount = SWL_MOCK_RI[emd].length;
  const riIdx = rnd() < 0.45 ? 0 : Math.floor(rnd() * riCount) % riCount;
  const r = swlRiRect(emdIdx, riIdx);
  const w = r.maxX - r.minX;
  const h = r.maxY - r.minY;
  const x = clamp((r.minX + r.maxX) / 2 + gauss(rnd) * w * 0.2, r.minX + 2, r.maxX - 2);
  const y = clamp((r.minY + r.maxY) / 2 + gauss(rnd) * h * 0.2, r.minY + 2, r.maxY - 2);
  return { x, y, riIdx };
}

function pickYear(rnd: Rnd, min = 1985, max = 2024): number {
  return min + Math.min(max - min, Math.floor(Math.pow(rnd(), 0.8) * (max - min + 1)));
}

function ymdOf(rnd: Rnd, year: number): string {
  return `${year}${pad2(1 + Math.floor(rnd() * 12))}${pad2(1 + Math.floor(rnd() * 28))}`;
}

function walkLine(rnd: Rnd, x: number, y: number, minSeg: number, maxSeg: number, maxSegs: number): SwlXY[] {
  const pts: SwlXY[] = [[round(x), round(y)]];
  let ang = rnd() * Math.PI * 2;
  const n = 1 + Math.floor(rnd() * maxSegs);
  let cx = x;
  let cy = y;
  for (let i = 0; i < n; i++) {
    const len = minSeg + rnd() * (maxSeg - minSeg);
    ang += (rnd() - 0.5) * 0.9;
    cx += Math.cos(ang) * len;
    cy += Math.sin(ang) * len;
    pts.push([round(cx), round(cy)]);
  }
  return pts;
}

function lineLength(pts: SwlXY[]): number {
  let s = 0;
  for (let i = 1; i < pts.length; i++) {
    s += Math.hypot(pts[i]![0] - pts[i - 1]![0], pts[i]![1] - pts[i - 1]![1]);
  }
  return s;
}

function insetRect(r: SwlRect, ratio: number): SwlRect {
  const dx = (r.maxX - r.minX) * ratio;
  const dy = (r.maxY - r.minY) * ratio;
  return { minX: r.minX + dx, minY: r.minY + dy, maxX: r.maxX - dx, maxY: r.maxY - dy };
}

/** 사각형 → 모서리를 조금 흔든 닫힌 링 */
function jitterRing(rnd: Rnd, r: SwlRect, ratio = 0.04): SwlXY[] {
  const jx = (r.maxX - r.minX) * ratio;
  const jy = (r.maxY - r.minY) * ratio;
  const j = (v: number, s: number) => round(v + (rnd() - 0.5) * 2 * s);
  const ring: SwlXY[] = [
    [j(r.minX, jx), j(r.minY, jy)],
    [j(r.maxX, jx), j(r.minY, jy)],
    [j(r.maxX, jx), j(r.maxY, jy)],
    [j(r.minX, jx), j(r.maxY, jy)],
  ];
  ring.push([ring[0]![0], ring[0]![1]]);
  return ring;
}

function splitRect(r: SwlRect, parts: number, idx: number, vertical: boolean): SwlRect {
  if (vertical) {
    const w = (r.maxX - r.minX) / parts;
    return { minX: r.minX + w * idx, maxX: r.minX + w * (idx + 1), minY: r.minY, maxY: r.maxY };
  }
  const h = (r.maxY - r.minY) / parts;
  return { minX: r.minX, maxX: r.maxX, minY: r.maxY - h * (idx + 1), maxY: r.maxY - h * idx };
}

function genLayer(si: number): Feat[] {
  const spec = SPECS[si]!;
  const def = getWtlNetLayerDef(spec.key);
  const geomKind: WtlNetGeomKind = def?.geomKind ?? 'point';
  const keySeed = hashStr(spec.key);
  const rnd = swlSeeded(keySeed);
  const base = fidBase(si);
  const out: Feat[] = [];

  for (let i = 0; i < spec.count; i++) {
    const fid = base + i + 1;
    const seed = (keySeed ^ Math.imul(i + 1, 2654435761)) >>> 0;
    let emdIdx = pickW(rnd, EMD_WEIGHTS);
    let x = 0;
    let y = 0;
    let riIdx = 0;
    let coords: SwlXY[] | null = null;
    let dia: number | null = null;
    let mop: string | null = null;
    let code: string | null = spec.mix ? pickW(rnd, spec.mix) : spec.code ?? null;
    let year: number | null = pickYear(rnd);
    let name = String(fid);
    let len: number | null = null;

    const placed = placeInEmd(rnd, emdIdx);
    x = placed.x;
    y = placed.y;
    riIdx = placed.riIdx;

    switch (spec.kind) {
      case 'pipe': {
        if (!code) code = pickW(rnd, [['SBA001', 60], ['SBA002', 25], ['SBA999', 15]] as const);
        const dTable = SBA_SEWAGE.has(code ?? '') ? DIA_SEWAGE : SBA_RAIN.has(code ?? '') ? DIA_RAIN : DIA_COMBINED;
        const mTable = SBA_SEWAGE.has(code ?? '') ? MOP_SEWAGE : SBA_RAIN.has(code ?? '') ? MOP_RAIN : MOP_COMBINED;
        dia = pickW(rnd, dTable);
        mop = pickW(rnd, mTable);
        coords = walkLine(rnd, x, y, 14, 42, 3);
        break;
      }
      case 'conn':
        if (!code) code = rnd() < 0.8 ? 'SBA004' : 'SBA003';
        dia = pickW(rnd, DIA_CONN);
        mop = pickW(rnd, MOP_CONN);
        coords = walkLine(rnd, x, y, 3, 12, 1);
        break;
      case 'side':
        dia = pickW(rnd, DIA_SIDE);
        mop = pickW(rnd, MOP_SIDE);
        coords = walkLine(rnd, x, y, 25, 70, 3);
        break;
      case 'manh':
        if (!code) code = pickW(rnd, [['SMU004', 55], ['SMU005', 30], ['SMU000', 15]] as const);
        dia = pickW(rnd, DIA_MANH);
        break;
      case 'spot':
        if (!code) code = pickW(rnd, [['SBD903', 50], ['SBD902', 30], ['SBD000', 20]] as const);
        dia = pickW(rnd, DIA_SPOT);
        mop = pickW(rnd, MOP_SPOT);
        break;
      case 'spew':
        dia = pickW(rnd, [[300, 15], [450, 20], [600, 25], [800, 20], [1000, 12], [1200, 8]] as const);
        name = RIVERS[Math.floor(rnd() * RIVERS.length) % RIVERS.length]!;
        code = pickW(rnd, [['VMT001', 60], ['VMT002', 10], ['VMT003', 30]] as const);
        break;
      case 'rsph':
        dia = pickW(rnd, [[300, 30], [400, 30], [500, 20], [600, 15], [800, 5]] as const);
        mop = rnd() < 0.6 ? 'MOP001' : 'MOP002';
        code = rnd() < 0.7 ? 'SBA004' : 'SBA003';
        break;
      case 'vent':
        dia = pickW(rnd, [[100, 40], [150, 40], [200, 20]] as const);
        mop = rnd() < 0.7 ? 'MOP004' : 'MOP002';
        break;
      case 'clay':
        break;
      case 'dran': {
        emdIdx = PLANT_EMDS[i % PLANT_EMDS.length]!;
        const r = insetRect(swlEmdRect(emdIdx), 0.3);
        x = round(r.minX + (r.maxX - r.minX) * (0.2 + rnd() * 0.6));
        y = round(r.minY + (r.maxY - r.minY) * (0.1 + rnd() * 0.3));
        year = pickYear(rnd, 1995, 2020);
        name = `${emdShort(emdIdx)} 공공하수처리시설`;
        break;
      }
      case 'pump': {
        year = pickYear(rnd, 1995, 2023);
        code = pickW(rnd, [['SBE002', 70], ['SBE001', 20], ['SBE900', 10]] as const);
        const kindName = code === 'SBE001' ? '배수펌프장' : '중계펌프장';
        name = `${emdShort(emdIdx)}${1 + (i % 12)}${kindName}`;
        break;
      }
      case 'aodp':
      case 'aodr': {
        emdIdx = PLANT_EMDS[i % PLANT_EMDS.length]!;
        const r = insetRect(swlEmdRect(emdIdx), spec.kind === 'aodp' ? 0.18 : 0.1);
        coords = jitterRing(rnd, r);
        year = null;
        name = String(fid);
        break;
      }
      case 'dodp': {
        const a = Math.floor(i / 3) % PLANT_EMDS.length;
        emdIdx = PLANT_EMDS[a]!;
        const r = splitRect(insetRect(swlEmdRect(emdIdx), 0.18), 3, i % 3, true);
        coords = jitterRing(rnd, r, 0.02);
        year = pickYear(rnd, 1995, 2022);
        name = `${emdShort(emdIdx)} 제${(i % 3) + 1}처리분구`;
        break;
      }
      case 'dodr': {
        const a = i % PLANT_EMDS.length;
        emdIdx = PLANT_EMDS[a]!;
        const r = splitRect(insetRect(swlEmdRect(emdIdx), 0.1), 3, Math.floor(i / PLANT_EMDS.length) % 3, false);
        coords = jitterRing(rnd, r, 0.02);
        year = null;
        break;
      }
      case 'bssb': {
        year = null;
        const ri = SWL_MOCK_RI[SWL_MOCK_EMDS[emdIdx]!][riIdx] ?? '';
        const bon = 1 + Math.floor(rnd() * 980);
        const bu = rnd() < 0.4 ? `-${1 + Math.floor(rnd() * 12)}` : '';
        name = `경상북도 의성군 ${SWL_MOCK_EMDS[emdIdx]} ${ri} ${bon}${bu}`;
        break;
      }
      case 'bssbA': {
        year = null;
        const s = 10 + rnd() * 25;
        coords = jitterRing(rnd, { minX: x - s, minY: y - s * 0.7, maxX: x + s, maxY: y + s * 0.7 }, 0.08);
        const ri = SWL_MOCK_RI[SWL_MOCK_EMDS[emdIdx]!][riIdx] ?? '';
        name = `${SWL_MOCK_EMDS[emdIdx]} ${ri} 배수설비 설치공사`;
        break;
      }
      case 'dept':
        year = null;
        break;
      case 'pipeA': {
        // 박스형 관거: 길이 30~60m, 폭 2~4m 가늘고 긴 면
        year = null;
        const hl = 15 + rnd() * 15;
        const hw = 1 + rnd();
        coords = rnd() < 0.5
          ? jitterRing(rnd, { minX: x - hl, minY: y - hw, maxX: x + hl, maxY: y + hw }, 0.01)
          : jitterRing(rnd, { minX: x - hw, minY: y - hl, maxX: x + hw, maxY: y + hl }, 0.01);
        break;
      }
      case 'task': {
        year = pickYear(rnd, 2015, 2024);
        const s = 120 + rnd() * 260;
        coords = jitterRing(rnd, { minX: x - s, minY: y - s * 0.6, maxX: x + s, maxY: y + s * 0.6 }, 0.06);
        const work = pickW(rnd, [['하수관로 정비사업', 40], ['하수관로 신설공사', 25], ['배수설비 정비', 20], ['맨홀 보수공사', 15]] as const);
        name = `${year} ${emdShort(emdIdx)} ${work}`;
        break;
      }
    }

    // 관로·맨홀·물받이 2%는 설치연도 미상
    if (year != null && (spec.kind === 'pipe' || spec.kind === 'manh' || spec.kind === 'spot') && rnd() < 0.02) {
      year = null;
    }
    const ymd = year != null ? ymdOf(rnd, year) : '';

    if (coords && geomKind === 'line') {
      len = round(lineLength(coords));
      const mid = coords[Math.floor(coords.length / 2)]!;
      x = mid[0];
      y = mid[1];
    }
    if (coords && geomKind === 'area') {
      const ring = coords.slice(0, -1);
      x = round(ring.reduce((s, p) => s + p[0], 0) / ring.length);
      y = round(ring.reduce((s, p) => s + p[1], 0) / ring.length);
    }
    if (spec.kind === 'dran' || geomKind === 'area') {
      const loc = swlLocateRi(x, y);
      emdIdx = loc.emdIdx;
      riIdx = loc.riIdx;
    }

    const pts = coords ?? [[x, y] as SwlXY];
    let bx0 = Infinity;
    let by0 = Infinity;
    let bx1 = -Infinity;
    let by1 = -Infinity;
    for (const [px, py] of pts) {
      if (px < bx0) bx0 = px;
      if (py < by0) by0 = py;
      if (px > bx1) bx1 = px;
      if (py > by1) by1 = py;
    }

    out.push({
      fid,
      key: spec.key,
      kind: spec.kind,
      geomKind,
      x: round(x),
      y: round(y),
      coords,
      bx0,
      by0,
      bx1,
      by1,
      emdIdx,
      riIdx,
      riCode: swlRiCode(emdIdx, riIdx),
      hjd: `${swlEmdCode(emdIdx)}00`,
      name,
      dia,
      mop,
      year,
      ymd,
      len,
      code,
      seed,
    });
  }
  return out;
}

const layerCache = new Map<string, Feat[]>();
function featsOf(key: string): Feat[] {
  const hit = layerCache.get(key);
  if (hit) return hit;
  const si = SPEC_INDEX.get(key);
  if (si == null) return [];
  const feats = genLayer(si);
  layerCache.set(key, feats);
  return feats;
}

function featByFid(key: string, fid: number): Feat | null {
  const si = SPEC_INDEX.get(key);
  if (si == null || !Number.isFinite(fid)) return null;
  return featsOf(key)[fid - fidBase(si) - 1] ?? null;
}

function parseRowId(id: string): { key: string; fid: number } | null {
  const parts = String(id ?? '').trim().split(':');
  if (parts.length < 2) return null;
  const fid = Number(parts[parts.length - 1]);
  const key = parts.length >= 3 ? parts.slice(1, -1).join(':') : parts[0]!;
  if (!key || !Number.isFinite(fid)) return null;
  return { key, fid };
}

/* ───────────────────────── 재질 묶음 ───────────────────────── */

type MaterialBundle = {
  labels: string[];
  labelToCodes: Record<string, string[]>;
  topCodes: Set<string>;
};
let materialBundleCache: MaterialBundle | null = null;
function materialBundle(): MaterialBundle {
  if (materialBundleCache) return materialBundleCache;
  const counts = new Map<string, number>();
  for (const key of PIPE_KEYS) {
    for (const f of featsOf(key)) {
      if (!f.mop || f.mop === 'MOP000') continue;
      counts.set(f.mop, (counts.get(f.mop) ?? 0) + 1);
    }
  }
  const top = [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5);
  const labels: string[] = [];
  const labelToCodes: Record<string, string[]> = {};
  const topCodes = new Set<string>();
  for (const [code] of top) {
    const label = MOP_LABELS[code] ?? code;
    topCodes.add(code);
    (labelToCodes[label] ??= []).push(code);
    if (!labels.includes(label)) labels.push(label);
  }
  materialBundleCache = { labels, labelToCodes, topCodes };
  return materialBundleCache;
}

function mopLabelOf(f: Feat): string {
  if (!f.mop) return '';
  const table = f.kind === 'spot' ? SPOT_MOP_LABELS : MOP_LABELS;
  return table[f.mop] ?? f.mop;
}

function materialMatch(f: Feat, selected: string[]): boolean {
  if (selected.length === 0) return true;
  const bundle = materialBundle();
  const code = f.mop ?? '';
  for (const m of selected) {
    if (m === MATERIAL_OTHER) {
      if (!bundle.topCodes.has(code)) return true;
      continue;
    }
    const codes = bundle.labelToCodes[m];
    if (codes ? codes.includes(code) : m === code) return true;
  }
  return false;
}

/* ───────────────────────── 공간 도우미 ───────────────────────── */

function parseWktRings(wkt: string): SwlXY[][] {
  const out: SwlXY[][] = [];
  const re = /\(([^()]+)\)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(String(wkt ?? '')))) {
    const ring: SwlXY[] = [];
    for (const pair of m[1]!.split(',')) {
      const [a, b] = pair.trim().split(/\s+/).map(Number);
      if (Number.isFinite(a) && Number.isFinite(b)) ring.push([a!, b!]);
    }
    if (ring.length >= 3) out.push(ring);
  }
  return out;
}

/** 짝홀 규칙 — 링 여러 개(홀·멀티) 한꺼번에 */
function inRings(x: number, y: number, rings: SwlXY[][]): boolean {
  let inside = false;
  for (const ring of rings) {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [xi, yi] = ring[i]!;
      const [xj, yj] = ring[j]!;
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi || 1e-12) + xi) inside = !inside;
    }
  }
  return inside;
}

function distPointSeg(px: number, py: number, a: SwlXY, b: SwlXY): number {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const l2 = dx * dx + dy * dy;
  const t = l2 > 0 ? clamp(((px - a[0]) * dx + (py - a[1]) * dy) / l2, 0, 1) : 0;
  return Math.hypot(px - (a[0] + t * dx), py - (a[1] + t * dy));
}

function segsCross(a: SwlXY, b: SwlXY, c: SwlXY, d: SwlXY): boolean {
  const o = (p: SwlXY, q: SwlXY, r: SwlXY) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
  return o(a, b, c) * o(a, b, d) < 0 && o(c, d, a) * o(c, d, b) < 0;
}

function featDistance(f: Feat, px: number, py: number): number {
  if (f.geomKind === 'point' || !f.coords) return Math.hypot(px - f.x, py - f.y);
  if (f.geomKind === 'area' && inRings(px, py, [f.coords])) return 0;
  let best = Infinity;
  for (let i = 1; i < f.coords.length; i++) {
    best = Math.min(best, distPointSeg(px, py, f.coords[i - 1]!, f.coords[i]!));
  }
  return best;
}

/** 피처가 폴리곤(5181 링)과 겹치는지 — 꼭짓점 포함·변 교차 */
function featInPolygon(f: Feat, ring: SwlXY[]): boolean {
  const pts = f.coords ?? [[f.x, f.y] as SwlXY];
  for (const p of pts) if (inRings(p[0], p[1], [ring])) return true;
  if (f.geomKind === 'point') return false;
  for (let i = 1; i < pts.length; i++) {
    for (let j = 1; j < ring.length; j++) {
      if (segsCross(pts[i - 1]!, pts[i]!, ring[j - 1]!, ring[j]!)) return true;
    }
  }
  return f.geomKind === 'area' ? inRings(ring[0]![0], ring[0]![1], [f.coords!]) : false;
}

function bboxHit(f: Feat, r: SwlRect): boolean {
  return f.bx0 <= r.maxX && f.bx1 >= r.minX && f.by0 <= r.maxY && f.by1 >= r.minY;
}

function toGeoJson(f: Feat): GeoJSON.Geometry {
  if (f.geomKind === 'line' && f.coords) {
    return { type: 'LineString', coordinates: f.coords.map(([x, y]) => swl5181To4326(x, y)) };
  }
  if (f.geomKind === 'area' && f.coords) {
    return { type: 'Polygon', coordinates: [f.coords.map(([x, y]) => swl5181To4326(x, y))] };
  }
  return { type: 'Point', coordinates: swl5181To4326(f.x, f.y) };
}

/** 지표고(m) — 의성 일대 구릉 느낌의 매끈한 함수 (5181) */
function elevAt5181(x: number, y: number): number {
  const e = SWL_MOCK_EXTENT_5181;
  const nx = (x - e.minX) / 1000;
  const ny = (y - e.minY) / 1000;
  return round(
    118 +
      22 * Math.sin(nx * 0.55) +
      16 * Math.cos(ny * 0.42) +
      9 * Math.sin((nx + ny) * 1.3) +
      4 * Math.cos(nx * 3.1 - ny * 2.3),
    1
  );
}
function elevAt3857(x: number, y: number): number {
  const [px, py] = swl3857To5181(x, y);
  return elevAt5181(px, py);
}

/* ───────────────────────── 속성(record) ───────────────────────── */

function sheetNo(f: Feat): string {
  const e = SWL_MOCK_EXTENT_5181;
  const col = Math.floor((f.x - e.minX) / 1250);
  const row = Math.floor((e.maxY - f.y) / 1250);
  return `368${pad2(clamp(row, 0, 99))}${pad2(clamp(col, 0, 99))}`;
}

function buildRecord(f: Feat): Record<string, unknown> {
  const rnd = swlSeeded(f.seed);
  const def = getWtlNetLayerDef(f.key);
  const rec: Record<string, unknown> = { ogc_fid: f.fid };
  const ground = elevAt5181(f.x, f.y);
  const emd = SWL_MOCK_EMDS[f.emdIdx] ?? '';
  const ri = SWL_MOCK_RI[emd as (typeof SWL_MOCK_EMDS)[number]]?.[f.riIdx] ?? '';
  const facility = () => {
    rec.ftr_idn = f.fid;
    rec.mng_cde = 'MNG105';
    if (def?.hasHjd !== false) rec.hjd_cde = f.hjd;
    rec.ist_ymd = f.ymd || null;
    rec.sht_num = sheetNo(f);
    rec.cnt_num = f.year != null ? `${f.year}-하수-${String(1 + Math.floor(rnd() * 120)).padStart(3, '0')}` : null;
  };

  switch (f.kind) {
    case 'pipe': {
      facility();
      const len = f.len ?? 0;
      const slp = round(3 + rnd() * 20, 1);
      const beg = round(1.2 + rnd() * 2.2, 2);
      const end = round(beg + (len * slp) / 1000, 2);
      Object.assign(rec, {
        ftr_cde: 'SB001',
        sba_cde: f.code,
        mop_cde: f.mop,
        for_cde: f.mop === 'MOP033' ? 'FOR020' : 'FOR001',
        std_dip: f.dia,
        pip_hol: f.mop === 'MOP033' ? f.dia : null,
        pip_vel: f.mop === 'MOP033' ? f.dia : null,
        pip_lin: 1,
        byc_len: f.len,
        pip_slp: slp,
        beg_dep: beg,
        end_dep: end,
        sbk_hsl: round(ground - beg, 2),
        sbl_hsl: round(ground - end - (len * slp) / 1000, 2),
        bom_idn: fidBase(SPEC_INDEX.get('swl_manh_ps_smu002') ?? 0) + 1 + Math.floor(rnd() * 7000),
        eom_idn: fidBase(SPEC_INDEX.get('swl_manh_ps_smu002') ?? 0) + 1 + Math.floor(rnd() * 7000),
        pip_lbl: null,
      });
      break;
    }
    case 'conn':
      facility();
      Object.assign(rec, {
        ftr_cde: 'SB003',
        sba_cde: f.code,
        mop_cde: f.mop,
        for_cde: 'FOR001',
        pip_dip: f.dia,
        std_dip: f.dia,
        pip_len: f.len,
        byc_len: f.len,
        pip_slp: round(10 + rnd() * 20, 1),
        pip_lbl: null,
      });
      break;
    case 'side':
      facility();
      Object.assign(rec, {
        ftr_cde: 'SB002',
        aeg_cde: pickW(rnd, [['AEG001', 40], ['AEG002', 30], ['AEG003', 20], ['AEG004', 10]] as const),
        mop_cde: f.mop,
        std_dip: f.dia,
        std_hol: f.dia,
        std_vel: f.dia,
        sid_len: f.len,
        byc_len: f.len,
      });
      break;
    case 'manh': {
      facility();
      const dep = round(1.3 + rnd() * 2.6, 2);
      Object.assign(rec, {
        ftr_cde: 'SB101',
        smu_cde: f.code,
        som_cde: f.dia != null && f.dia >= 1200 ? 'SOM002' : 'SOM001',
        for_cde: 'FOR001',
        man_dip: f.dia,
        mos_hsl: ground,
        lms_hsl: round(ground - dep, 2),
        ecn_ymd: rnd() < 0.3 ? ymdOf(rnd, 2018 + Math.floor(rnd() * 7)) : null,
      });
      break;
    }
    case 'spot':
      facility();
      Object.assign(rec, {
        ftr_cde: 'SB102',
        sbd_cde: f.code,
        mop_cde: f.mop,
        for_cde: 'FOR001',
        spt_dip: f.dia,
        spt_dep: round(0.6 + rnd() * 0.8, 2),
      });
      break;
    case 'spew':
      facility();
      Object.assign(rec, {
        ftr_cde: 'SB104',
        riv_nam: f.name,
        vmt_cde: f.code,
        spw_dip: f.dia,
        spw_hsl: round(ground - 2, 2),
        spw_wal: round(ground - 3 - rnd(), 2),
      });
      break;
    case 'rsph':
      facility();
      Object.assign(rec, {
        ftr_cde: 'SB106',
        sba_cde: f.code,
        mop_cde: f.mop,
        sph_dip: f.dia,
        sph_len: round(15 + rnd() * 60, 1),
        sph_hsl: round(ground - 4 - rnd() * 2, 2),
        sph_slp: round(2 + rnd() * 8, 1),
      });
      break;
    case 'vent':
      facility();
      Object.assign(rec, { ftr_cde: 'SB107', mop_cde: f.mop, vnt_dip: f.dia });
      break;
    case 'clay':
      facility();
      Object.assign(rec, {
        ftr_cde: 'SB103',
        wol_hit: round(0.3 + rnd() * 0.5, 2),
        man_idn: fidBase(SPEC_INDEX.get('swl_manh_ps_etc') ?? 0) + 1 + Math.floor(rnd() * 1300),
      });
      break;
    case 'dran': {
      facility();
      const cap = pickW(rnd, [[500, 3], [1000, 3], [2500, 2], [9000, 1]] as const);
      Object.assign(rec, {
        ftr_cde: 'SB201',
        drn_nam: f.name,
        dra_nam: RIVERS[f.fid % RIVERS.length],
        adp_siz: round(0.8 + rnd() * 6, 2),
        drn_ara: Math.round(3000 + rnd() * 25000),
        pcc_vol: cap,
        puc_vol: Math.round(cap * 1.5),
        pip_len: round(1.5 + rnd() * 12, 2),
        soo_cde: 'SOO001',
      });
      break;
    }
    case 'pump':
      facility();
      Object.assign(rec, {
        ftr_cde: 'SB202',
        pmp_nam: f.name,
        sbe_cde: f.code,
        day_vol: Math.round(50 + rnd() * 900),
        cos_vol: round(0.5 + rnd() * 6, 2),
        uos_vol: round(1 + rnd() * 10, 2),
        pmp_alt: ground,
        pmp_ara: Math.round(20 + rnd() * 300),
        soo_cde: 'SOO001',
      });
      break;
    case 'aodp':
      Object.assign(rec, {
        ftr_cde: 'SB301',
        ftr_idn: f.fid,
        mng_cde: 'MNG105',
        adp_nam: `${emdShort(f.emdIdx)} 하수처리구역`,
        adp_siz: round(0.6 + rnd() * 5, 2),
        adp_pop: Math.round(800 + rnd() * 15000),
        prn_pop: Math.round(1000 + rnd() * 18000),
        sew_vol: Math.round(300 + rnd() * 6000),
        str_ymd: ymdOf(rnd, 1998 + Math.floor(rnd() * 20)),
      });
      break;
    case 'dodp':
      Object.assign(rec, {
        ftr_cde: 'SB302',
        ftr_idn: f.fid,
        mng_cde: 'MNG105',
        ddp_nam: f.name,
        ddp_siz: round(0.2 + rnd() * 2, 2),
        ddp_pop: Math.round(200 + rnd() * 6000),
        prn_pop: Math.round(300 + rnd() * 7000),
        sew_vol: Math.round(80 + rnd() * 2000),
        res_siz: round(0.1 + rnd(), 2),
        com_siz: round(rnd() * 0.3, 2),
        ind_siz: round(rnd() * 0.2, 2),
        str_ymd: f.ymd || null,
      });
      break;
    case 'aodr':
      Object.assign(rec, {
        ftr_cde: 'SB303',
        ftr_idn: f.fid,
        mng_cde: 'MNG105',
        adr_nam: `${emdShort(f.emdIdx)} 배수구역`,
        adr_siz: round(1 + rnd() * 8, 2),
        adr_pop: Math.round(800 + rnd() * 15000),
        riv_nam: RIVERS[f.fid % RIVERS.length],
        drn_cnt: round(0.4 + rnd() * 0.4, 2),
        str_ymd: ymdOf(rnd, 1995 + Math.floor(rnd() * 20)),
      });
      break;
    case 'dodr':
      Object.assign(rec, {
        ftr_cde: 'SB304',
        ftr_idn: f.fid,
        mng_cde: 'MNG105',
        ddr_nam: `${emdShort(f.emdIdx)} 배수분구 ${(f.fid % 3) + 1}`,
        ddr_siz: round(0.3 + rnd() * 3, 2),
        ddr_pop: Math.round(200 + rnd() * 6000),
        drn_cnt: round(0.4 + rnd() * 0.4, 2),
        riv_nam: RIVERS[f.fid % RIVERS.length],
        ddr_sby: round(60 + rnd() * 20, 1),
        ddr_sbz: round(70 + rnd() * 25, 1),
        str_ymd: ymdOf(rnd, 1995 + Math.floor(rnd() * 20)),
      });
      break;
    case 'bssb': {
      const road = `${emdShort(f.emdIdx)}${pickW(rnd, [['로', 40], ['중앙길', 30], ['1길', 30]] as const)}`;
      const owner = pickW(rnd, [['김', 30], ['이', 25], ['박', 20], ['최', 15], ['정', 10]] as const);
      Object.assign(rec, {
        ftr_cde: 'SB501',
        ftr_idn: f.fid,
        emd_cd: swlEmdCode(f.emdIdx),
        ri_cd: f.riCode,
        jibun: f.name.split(' ').pop(),
        own_name: `${owner}○○`,
        sbd_cde: 'SBD002',
        jibun_adr: f.name,
        do_adr: `경상북도 의성군 ${emd} ${road} ${1 + Math.floor(rnd() * 200)}`,
      });
      break;
    }
    case 'bssbA':
      Object.assign(rec, { ftr_cde: 'SB502', cons_name: f.name, remark: ri ? `${ri} 일원` : null });
      break;
    case 'dept':
      Object.assign(rec, { ftr_cde: 'SB901', pip_dep: round(1 + rnd() * 3.5, 2) });
      break;
    case 'pipeA':
      Object.assign(rec, { ftr_cde: f.code ?? 'SB901', ftr_idn: f.fid });
      break;
    case 'task':
      Object.assign(rec, {
        busin_name: pickW(rnd, [['(주)의성종합건설', 40], ['경북하수기술(주)', 35], ['(주)안계토건', 25]] as const),
        cons_name: f.name,
        jb_date: f.ymd ? `${f.ymd.slice(0, 4)}-${f.ymd.slice(4, 6)}-${f.ymd.slice(6, 8)}` : null,
      });
      break;
  }
  return rec;
}

/* ───────────────────────── 행 변환 ───────────────────────── */

function toRow(f: Feat, sourceId: string): WtlNetworkRow {
  const def = getWtlNetLayerDef(f.key);
  const matFull = mopLabelOf(f);
  let material = '—';
  if (def?.materialCol) {
    // 목록은 상위 재질만 이름, 나머지는 «기타» (물받이는 뚜껑재질 이름 그대로)
    if (f.kind === 'spot') material = matFull || MATERIAL_OTHER;
    else material = f.mop && materialBundle().topCodes.has(f.mop) ? matFull : MATERIAL_OTHER;
  }
  const diameter = f.dia != null ? String(f.dia) : '—';
  const length = f.len != null ? `${f.len} m` : '—';
  const year = f.year != null ? String(f.year) : '—';
  const hjd = def?.hasHjd === false ? '' : f.hjd;
  return {
    id: `${sourceId}:${f.key}:${f.fid}`,
    layerKey: f.key,
    geomKind: f.geomKind,
    name: f.name,
    diameter,
    material,
    length,
    year,
    status: '—',
    hjd,
    attrs: [
      { label: '관망도', value: sourceId },
      { label: '구분', value: f.key },
      { label: '관리번호', value: f.name },
      { label: '구경', value: diameter },
      { label: '재질', value: matFull || '—' },
      { label: '연장', value: length },
      { label: '설치연도', value: year },
      { label: '행정동코드', value: hjd || '—' },
    ],
    geom: toGeoJson(f),
    record: buildRecord(f),
    fieldsTable: def?.table ?? f.key,
    fieldsTableFallback: null,
  };
}

/* ───────────────────────── 목록 필터 ───────────────────────── */

type ListFilter = {
  bbox: SwlRect | null;
  keyword: string;
  yearFrom: number | null;
  yearTo: number | null;
  diaFrom: number | null;
  diaTo: number | null;
  materials: string[];
  emdCode: string;
  riCode: string;
  supplyRect: SwlRect | null;
  areas: SwlXY[][][] | null;
};

function supplyBlockRect(block: string): SwlRect | null {
  if (!block) return null;
  const hit = featsOf('swl_dodp_as').find((f) => f.name === block);
  return hit ? { minX: hit.bx0, minY: hit.by0, maxX: hit.bx1, maxY: hit.by1 } : null;
}

function parseListFilter(p: Record<string, unknown>, opts: { useBbox?: boolean } = {}): ListFilter {
  const bboxRaw = Array.isArray(p.bbox) ? (p.bbox as unknown[]).map(Number) : null;
  const useBbox = opts.useBbox ?? true;
  const wkts = strList(p.areaWkts5181);
  return {
    bbox: useBbox && bboxRaw && bboxRaw.length >= 4 ? swlExtent3857To5181(bboxRaw) : null,
    keyword: str(p.keyword).toLowerCase(),
    yearFrom: num(p.yearFrom),
    yearTo: num(p.yearTo),
    diaFrom: num(p.diameterFrom),
    diaTo: num(p.diameterTo),
    materials: strList(p.materials) ?? [],
    emdCode: str(p.emdCode),
    riCode: str(p.riCode),
    supplyRect: supplyBlockRect(str(p.supplyBlock)),
    areas: wkts && wkts.length > 0 ? wkts.map(parseWktRings).filter((r) => r.length > 0) : null,
  };
}

function passFilter(f: Feat, def: WtlNetLayerDef | undefined, flt: ListFilter): boolean {
  if (flt.bbox && !bboxHit(f, flt.bbox)) return false;
  if (flt.riCode) {
    if (f.riCode !== flt.riCode) return false;
  } else if (flt.emdCode && !f.hjd.startsWith(flt.emdCode)) {
    return false;
  }
  if (flt.supplyRect) {
    const r = flt.supplyRect;
    if (f.x < r.minX || f.x > r.maxX || f.y < r.minY || f.y > r.maxY) return false;
  }
  if (flt.areas && !flt.areas.some((rings) => inRings(f.x, f.y, rings))) return false;
  if (def?.yearCol && (flt.yearFrom != null || flt.yearTo != null)) {
    if (f.year == null) return false;
    if (flt.yearFrom != null && f.year < flt.yearFrom) return false;
    if (flt.yearTo != null && f.year > flt.yearTo) return false;
  }
  if (def?.diameterCol && (flt.diaFrom != null || flt.diaTo != null)) {
    if (f.dia == null) return false;
    if (flt.diaFrom != null && f.dia < flt.diaFrom) return false;
    if (flt.diaTo != null && f.dia > flt.diaTo) return false;
  }
  if (def?.materialCol && !materialMatch(f, flt.materials)) return false;
  if (flt.keyword) {
    const emd = SWL_MOCK_EMDS[f.emdIdx] ?? '';
    const hay = `${f.name} ${f.fid} ${emd} ${mopLabelOf(f)} ${f.dia ?? ''}`.toLowerCase();
    if (!hay.includes(flt.keyword)) return false;
  }
  return true;
}

function filteredFeats(key: string, flt: ListFilter): Feat[] {
  const def = getWtlNetLayerDef(key);
  return featsOf(key).filter((f) => passFilter(f, def, flt));
}

function swlKeysOf(raw: unknown): string[] {
  return (strList(raw) ?? []).filter((k) => SPEC_INDEX.has(k));
}

function sourceIdOf(raw: unknown): string {
  return strList(raw)?.[0] || SOURCE_ID;
}

function listPage(params: Record<string, unknown>): {
  rows: WtlNetworkRow[];
  total: number;
  page: number;
  pageSize: number;
} {
  const keys = swlKeysOf(params.layerKeys);
  const usePaging = params.pageSize != null || params.page != null;
  const pageSize = usePaging
    ? clamp(Math.floor(num(params.pageSize) ?? 7), 1, 100)
    : clamp(Math.floor(num(params.limit) ?? 1500), 1, 5000);
  const page = usePaging ? Math.max(1, Math.floor(num(params.page) ?? 1)) : 1;
  if (keys.length === 0) return { rows: [], total: 0, page, pageSize };
  const flt = parseListFilter(params);
  const sid = sourceIdOf(params.mapSources);
  const matched: Feat[] = [];
  for (const key of keys) matched.push(...filteredFeats(key, flt));
  const offset = (page - 1) * pageSize;
  const rows = matched.slice(offset, offset + pageSize).map((f) => toRow(f, sid));
  return { rows, total: matched.length, page, pageSize };
}

/* ───────────────────────── 현황·교차표 ───────────────────────── */

type StatusScope = { feats: Feat[]; enabled: Set<string> | null; pending: boolean; flt: ListFilter };

function statusScope(listFilterRaw: unknown): StatusScope {
  const lf = (listFilterRaw && typeof listFilterRaw === 'object' ? listFilterRaw : {}) as Record<string, unknown>;
  const layerKeys = Array.isArray(lf.layerKeys) ? (strList(lf.layerKeys) ?? []) : null;
  const enabled = layerKeys ? new Set(layerKeys.map((k) => k.toLowerCase())) : null;
  const onlyInView = lf.onlyInView === true;
  const hasBbox = Array.isArray(lf.bbox) && (lf.bbox as unknown[]).length >= 4;
  const flt = parseListFilter(lf, { useBbox: lf.onlyInView !== false });
  const pending = onlyInView && !hasBbox;
  const pipeKeys = PIPE_KEYS.filter((k) => !enabled || enabled.has(k));
  const feats: Feat[] = [];
  if (!pending) for (const key of pipeKeys) feats.push(...filteredFeats(key, flt));
  return { feats, enabled, pending, flt };
}

function sbaKey(f: Feat): string {
  return f.code && f.code.startsWith('SBA') ? f.code : '미분류';
}
function yearKey(f: Feat): string {
  return f.year != null ? String(f.year) : '연도미상';
}
function dipKey(f: Feat): string {
  return f.dia != null ? String(f.dia) : '관경미상';
}

function mopSortKey(code: string): number {
  if (!code || code === 'MOP999') return 1e9;
  if (code === '미분류' || code === 'MOP000') return 1e9 - 1;
  const n = Number(code.replace(/\D/g, ''));
  return Number.isFinite(n) && n > 0 ? n : 1e9 - 1;
}
function mopLabelByCode(code: string): string {
  if (code === '미분류') return '미분류';
  return MOP_LABELS[code] ?? code;
}
function usefulLifeOf(code: string): number {
  if (['MOP004', 'MOP005', 'MOP026', 'MOP800', 'MOP801'].includes(code)) return 20;
  return 30;
}
const CAST_IRON = new Set(['MOP010', 'MOP015', 'MOP027']);

function statusStats(params: Record<string, unknown>): WtlNetworkStatusStats {
  const scope = statusScope(params.listFilter);
  const facKeys = STATUS_FACILITY_KEYS.filter((k) => !scope.enabled || scope.enabled.has(k));
  const label = (k: string) => SPECS[SPEC_INDEX.get(k) ?? 0]?.label ?? k;
  if (scope.pending) {
    return {
      byDiameter: [],
      byMaterial: [],
      byYear: [],
      bySaa: [],
      facilityCounts: facKeys.map((k) => ({ label: label(k), count: 0 })),
    };
  }
  const dip = new Map<number, number>();
  const mop = new Map<string, number>();
  const year = new Map<string, number>();
  const saa = new Map<string, number>();
  for (const f of scope.feats) {
    const m = f.len ?? 0;
    if (f.dia != null) dip.set(f.dia, (dip.get(f.dia) ?? 0) + m);
    if (f.mop) mop.set(f.mop, (mop.get(f.mop) ?? 0) + m);
    if (f.year != null) year.set(String(f.year), (year.get(String(f.year)) ?? 0) + m);
    const s = sbaKey(f);
    saa.set(s, (saa.get(s) ?? 0) + m);
  }
  const r3 = (v: number) => round(v, 3);
  return {
    byDiameter: [...dip.entries()].sort((a, b) => a[0] - b[0]).map(([d, m]) => ({ label: `${d}㎜`, meters: r3(m) })),
    byMaterial: [...mop.entries()]
      .sort((a, b) => mopSortKey(a[0]) - mopSortKey(b[0]))
      .map(([c, m]) => ({ label: mopLabelByCode(c), meters: r3(m) })),
    byYear: [...year.entries()].sort((a, b) => Number(a[0]) - Number(b[0])).map(([y, m]) => ({ label: y, meters: r3(m) })),
    bySaa: sortSba([...saa.keys()]).map((c) => ({ label: SBA_LABELS[c] ?? c, meters: r3(saa.get(c) ?? 0) })),
    facilityCounts: facKeys.map((k) => ({ label: label(k), count: filteredFeats(k, scope.flt).length })),
  };
}

function sortSba(codes: string[]): string[] {
  return [...codes].sort((a, b) => {
    const ka = a === '미분류' ? 1e9 : Number(a.replace(/\D/g, '')) || 1e8;
    const kb = b === '미분류' ? 1e9 : Number(b.replace(/\D/g, '')) || 1e8;
    return ka - kb;
  });
}

/** 교차표 공통 — 리스트 필터 + 모달 필터(관로종류·읍면·연도·관용도·관경) */
function matrixFeats(params: Record<string, unknown>, opts: { ignoreYears?: boolean } = {}): Feat[] | null {
  const scope = statusScope(params.listFilter);
  if (scope.pending) return null;
  const pipeTables = Array.isArray(params.pipeTables) ? (strList(params.pipeTables) ?? []) : null;
  const emdCodes = Array.isArray(params.emdCodes) ? (strList(params.emdCodes) ?? []) : null;
  const years = !opts.ignoreYears && Array.isArray(params.years) ? (strList(params.years) ?? []) : null;
  const saaCodes = Array.isArray(params.saaCodes) ? (strList(params.saaCodes) ?? []) : null;
  const dFrom = num(params.diameterFrom);
  const dTo = num(params.diameterTo);
  return scope.feats.filter((f) => {
    const table = getWtlNetLayerDef(f.key)?.table ?? f.key;
    if (pipeTables && !pipeTables.includes(table) && !pipeTables.includes(f.key)) return false;
    if (emdCodes && !emdCodes.some((c) => f.hjd.startsWith(c))) return false;
    if (years && !years.includes(yearKey(f))) return false;
    if (saaCodes && !saaCodes.includes(sbaKey(f))) return false;
    if (dFrom != null && (f.dia == null || f.dia < dFrom)) return false;
    if (dTo != null && (f.dia == null || f.dia > dTo)) return false;
    return true;
  });
}

function allMopKeys(params: Record<string, unknown>): string[] {
  const pipeTables = Array.isArray(params.pipeTables) ? (strList(params.pipeTables) ?? []) : null;
  const set = new Set<string>();
  for (const key of PIPE_KEYS) {
    const table = getWtlNetLayerDef(key)?.table ?? key;
    if (pipeTables && !pipeTables.includes(table) && !pipeTables.includes(key)) continue;
    for (const f of featsOf(key)) set.add(f.mop ?? '미분류');
  }
  return [...set].sort((a, b) => mopSortKey(a) - mopSortKey(b));
}

function axisMatrix(axis: WtlNetworkAxisMode, params: Record<string, unknown>): WtlNetworkDipMatrix {
  const statYear = new Date().getFullYear();
  const feats = matrixFeats(params, { ignoreYears: axis === 'year' }) ?? [];
  const colOf = axis === 'year' ? yearKey : dipKey;
  const cols = [...new Set(feats.map(colOf))].sort((a, b) => {
    const na = Number(a);
    const nb = Number(b);
    if (!Number.isFinite(na)) return 1;
    if (!Number.isFinite(nb)) return -1;
    return na - nb;
  });
  const byMop = new Map<string, Map<string, number>>();
  const yearsByMop = new Map<string, Map<string, number>>();
  for (const f of feats) {
    const m = f.mop ?? '미분류';
    const len = f.len ?? 0;
    const a = byMop.get(m) ?? new Map<string, number>();
    a.set(colOf(f), (a.get(colOf(f)) ?? 0) + len);
    byMop.set(m, a);
    const y = yearsByMop.get(m) ?? new Map<string, number>();
    y.set(yearKey(f), (y.get(yearKey(f)) ?? 0) + len);
    yearsByMop.set(m, y);
  }
  const mops = [...new Set([...allMopKeys(params), ...byMop.keys()])].sort((a, b) => mopSortKey(a) - mopSortKey(b));
  const ageOf = (col: string) => {
    const y = Number(col);
    return Number.isFinite(y) ? Math.max(0, statYear - y + 1) : null;
  };
  const agedOf = (ym: Map<string, number> | undefined, life: number) => {
    let s = 0;
    for (const [col, len] of ym ?? []) {
      const age = ageOf(col);
      if (age != null && age > life) s += len;
    }
    return s;
  };
  const avgAgeOf = (ym: Map<string, number> | undefined) => {
    let w = 0;
    let t = 0;
    for (const [col, len] of ym ?? []) {
      const age = ageOf(col);
      if (age == null) continue;
      w += age * len;
      t += len;
    }
    return t > 0 ? round(w / t, 1) : 0;
  };
  const lengthsOf = (src: Map<string, number> | undefined) => {
    const out: Record<string, number> = {};
    for (const c of cols) out[c] = round(src?.get(c) ?? 0);
    return out;
  };
  const sum = (src: Map<string, number> | undefined) => {
    let s = 0;
    for (const v of src?.values() ?? []) s += v;
    return s;
  };
  const totalCols = new Map<string, number>();
  const totalYears = new Map<string, number>();
  let castIron = 0;
  let agedSum = 0;
  const body: WtlNetworkDipMatrixRow[] = mops.map((m) => {
    const src = byMop.get(m);
    const total = sum(src);
    for (const [c, v] of src ?? []) totalCols.set(c, (totalCols.get(c) ?? 0) + v);
    for (const [c, v] of yearsByMop.get(m) ?? []) totalYears.set(c, (totalYears.get(c) ?? 0) + v);
    if (CAST_IRON.has(m)) castIron += total;
    const life = usefulLifeOf(m);
    const aged = agedOf(yearsByMop.get(m), life);
    agedSum += aged;
    return {
      mopCode: m,
      label: mopLabelByCode(m),
      isTotal: false,
      total: round(total),
      lengths: lengthsOf(src),
      agedLength: round(aged),
      agedRatio: total > 0 ? round((aged / total) * 100) : 0,
      nonCorrosionRatio: null,
      usefulLife: life,
      avgAge: axis === 'year' ? avgAgeOf(yearsByMop.get(m)) : null,
    };
  });
  const grand = sum(totalCols);
  const totalRow: WtlNetworkDipMatrixRow = {
    mopCode: '',
    label: '총계',
    isTotal: true,
    total: round(grand),
    lengths: lengthsOf(totalCols),
    agedLength: round(agedSum),
    agedRatio: grand > 0 ? round((agedSum / grand) * 100) : 0,
    nonCorrosionRatio: grand > 0 ? round((castIron / grand) * 100) : 0,
    usefulLife: null,
    avgAge: axis === 'year' ? avgAgeOf(totalYears) : null,
  };
  return {
    axis,
    statYear,
    columns: cols,
    serviceYears: axis === 'year' ? cols.map(ageOf) : [],
    rows: [totalRow, ...body],
  };
}

function saaMatrix(params: Record<string, unknown>): WtlNetworkSaaMatrix {
  const feats = matrixFeats(params) ?? [];
  const byMop = new Map<string, Map<string, number>>();
  const codes = new Set<string>();
  for (const f of feats) {
    const m = f.mop ?? '미분류';
    const s = sbaKey(f);
    codes.add(s);
    const a = byMop.get(m) ?? new Map<string, number>();
    a.set(s, (a.get(s) ?? 0) + (f.len ?? 0));
    byMop.set(m, a);
  }
  const columns = sortSba([...codes]);
  const columnLabels: Record<string, string> = {};
  for (const c of columns) columnLabels[c] = SBA_LABELS[c] ?? c;
  const lengthsOf = (src: Map<string, number> | undefined) => {
    const out: Record<string, number> = {};
    for (const c of columns) out[c] = round(src?.get(c) ?? 0);
    return out;
  };
  const totals = new Map<string, number>();
  const mops = [...new Set([...allMopKeys(params), ...byMop.keys()])].sort((a, b) => mopSortKey(a) - mopSortKey(b));
  const body: WtlNetworkSaaMatrixRow[] = mops.map((m) => {
    const src = byMop.get(m);
    let total = 0;
    for (const [c, v] of src ?? []) {
      total += v;
      totals.set(c, (totals.get(c) ?? 0) + v);
    }
    return { mopCode: m, label: mopLabelByCode(m), isTotal: false, total: round(total), lengths: lengthsOf(src) };
  });
  let grand = 0;
  for (const v of totals.values()) grand += v;
  return {
    columns,
    columnLabels,
    rows: [{ mopCode: '', label: '총계', isTotal: true, total: round(grand), lengths: lengthsOf(totals) }, ...body],
  };
}

/* ───────────────────────── 단면도·3D (elevationService) ───────────────────────── */

const PIPE_COLORS: Record<string, string> = {
  SBA004: '#a0522d',
  SBA003: '#2563eb',
  SBA001: '#7c3aed',
  SBA002: '#9333ea',
  SBA999: '#6b7280',
};

function toPolygon5181(raw: unknown): SwlXY[] | null {
  if (!Array.isArray(raw)) return null;
  const ring: SwlXY[] = [];
  for (const p of raw) {
    if (!Array.isArray(p) || p.length < 2) continue;
    const x = Number(p[0]);
    const y = Number(p[1]);
    if (Number.isFinite(x) && Number.isFinite(y)) ring.push(swl3857To5181(x, y));
  }
  if (ring.length < 3) return null;
  const a = ring[0]!;
  const b = ring[ring.length - 1]!;
  if (a[0] !== b[0] || a[1] !== b[1]) ring.push([a[0], a[1]]);
  return ring;
}

/** 범위(폴리곤 우선, 없으면 중심+반경) 안 피처 — table 은 물리명(swl_pipe_lm 등) */
function featsInExtent(table: string, params: Record<string, unknown>): Feat[] {
  const keys = SWL_KEYS.filter((k) => (getWtlNetLayerDef(k)?.table ?? k) === table || k === table);
  if (keys.length === 0) return [];
  const ring = toPolygon5181(params.polygon3857);
  let center: SwlXY | null = null;
  let radius = 0;
  if (!ring) {
    const x = num(params.x);
    const y = num(params.y);
    if (x == null || y == null) return [];
    const srid = num(params.srid) ?? 3857;
    center = srid === 3857 ? swl3857To5181(x, y) : [x, y];
    radius = clamp(num(params.radiusM) ?? 10, 1, 2000);
  }
  let rect: SwlRect;
  if (ring) {
    const xs = ring.map((p) => p[0]);
    const ys = ring.map((p) => p[1]);
    rect = { minX: Math.min(...xs), minY: Math.min(...ys), maxX: Math.max(...xs), maxY: Math.max(...ys) };
  } else {
    rect = { minX: center![0] - radius, minY: center![1] - radius, maxX: center![0] + radius, maxY: center![1] + radius };
  }
  const out: Feat[] = [];
  for (const key of keys) {
    for (const f of featsOf(key)) {
      if (!bboxHit(f, rect)) continue;
      if (ring ? featInPolygon(f, ring) : featDistance(f, center![0], center![1]) <= radius) out.push(f);
      if (out.length >= 400) return out;
    }
  }
  return out;
}

function pipeInExtentOf(f: Feat, table: string): WtlPipeInExtent {
  const rec = buildRecord(f);
  const beg = Number(rec.beg_dep) || 1.5;
  const end = Number(rec.end_dep) || beg;
  const coords = f.coords ?? [[f.x, f.y] as SwlXY];
  const n = Math.max(1, coords.length - 1);
  return {
    id: `${table}-${f.fid}`,
    label: f.name,
    saaCde: f.code ?? undefined,
    color: PIPE_COLORS[f.code ?? ''] ?? '#0d9488',
    coords3857: coords.map(([x, y]) => swl5181To3857(x, y)),
    diameterM: (f.dia ?? 200) / 1000,
    depthM: round((beg + end) / 2),
    depthsM: coords.map((_, i) => round(beg + ((end - beg) * i) / n)),
    surfaceElevM: elevAt5181(f.x, f.y),
    props: rec,
    fieldsTable: getWtlNetLayerDef(f.key)?.table ?? table,
    ogcFid: f.fid,
  };
}

function pointInExtentOf(f: Feat, table: string): WtlManholeInExtent {
  const rec = buildRecord(f);
  const [x3857, y3857] = swl5181To3857(f.x, f.y);
  const ground = elevAt5181(f.x, f.y);
  const low = Number(rec.lms_hsl);
  const depth = Number.isFinite(low) ? ground - low : Number(rec.spt_dep) || 1.5;
  return {
    id: `${table}-${f.fid}`,
    label: f.name,
    color: f.code === 'SMU001' || f.code === 'SBD001' ? '#2563eb' : '#a0522d',
    x3857,
    y3857,
    diameterM: f.dia != null ? f.dia / 1000 : 1,
    depthM: round(depth),
    surfaceElevM: ground,
    styleCode: f.code ?? undefined,
    props: rec,
    fieldsTable: getWtlNetLayerDef(f.key)?.table ?? table,
    ogcFid: f.fid,
  };
}

function meterToProjAt(y3857: number): number {
  const latRad = 2 * Math.atan(Math.exp(y3857 / 6378137)) - Math.PI / 2;
  const c = Math.cos(latRad);
  return Number.isFinite(c) && c >= 0.2 ? 1 / c : 1;
}

function sampleAlong(coords: [number, number][], sampleCount: number): ElevationAlongPoint[] {
  const n = clamp(Math.floor(sampleCount) || 24, 2, 80);
  const k = meterToProjAt(coords.reduce((s, c) => s + c[1], 0) / coords.length);
  const segs: number[] = [];
  let total = 0;
  for (let i = 1; i < coords.length; i++) {
    const l = Math.hypot(coords[i]![0] - coords[i - 1]![0], coords[i]![1] - coords[i - 1]![1]) / k;
    segs.push(l);
    total += l;
  }
  const out: ElevationAlongPoint[] = [];
  for (let i = 0; i < n; i++) {
    const target = total * (i / (n - 1));
    let walked = 0;
    let x = coords[0]![0];
    let y = coords[0]![1];
    for (let s = 0; s < segs.length; s++) {
      const l = segs[s]!;
      if (walked + l >= target || s === segs.length - 1) {
        const t = l > 0 ? Math.min(1, (target - walked) / l) : 0;
        x = coords[s]![0] + (coords[s + 1]![0] - coords[s]![0]) * t;
        y = coords[s]![1] + (coords[s + 1]![1] - coords[s]![1]) * t;
        break;
      }
      walked += l;
    }
    out.push({ distM: round(target), elevM: elevAt3857(x, y), x3857: x, y3857: y });
  }
  return out;
}

function sectionData(params: Record<string, unknown>) {
  const raw = Array.isArray(params.coords3857) ? (params.coords3857 as unknown[]) : [];
  const coords: [number, number][] = [];
  for (const p of raw) {
    if (!Array.isArray(p) || p.length < 2) continue;
    const x = Number(p[0]);
    const y = Number(p[1]);
    if (Number.isFinite(x) && Number.isFinite(y)) coords.push([x, y]);
  }
  const emptySupply = { zoneName: null, subzoneName: null, blockName: null };
  if (coords.length < 2) {
    return {
      success: false,
      ground: [] as ElevationAlongPoint[],
      totalLengthM: 0,
      pipes: [] as WtlPipeInExtent[],
      points: [] as WtlManholeInExtent[],
      polygon3857: [] as [number, number][],
      supplyAreas: emptySupply,
      error: '라인이 올바르지 않습니다',
    };
  }
  const halfWidthM = clamp(num(params.halfWidthM) ?? 5, 1, 50);
  const depthAxis = params.profileAxis === 'depth';
  const start = coords[0]!;
  const end = coords[coords.length - 1]!;
  const k = meterToProjAt((start[1] + end[1]) / 2);
  let dx = end[0] - start[0];
  let dy = end[1] - start[1];
  const len = Math.hypot(dx, dy) || 1;
  dx /= len;
  dy /= len;
  const ox = -dy * halfWidthM * k;
  const oy = dx * halfWidthM * k;
  const left = coords.map(([x, y]) => [x + ox, y + oy] as [number, number]);
  const right = coords.map(([x, y]) => [x - ox, y - oy] as [number, number]).reverse();
  const polygon3857: [number, number][] = [...left, ...right, left[0]!];

  let ground: ElevationAlongPoint[];
  let groundMin: ElevationAlongPoint[] | undefined;
  let groundMax: ElevationAlongPoint[] | undefined;
  let totalLengthM: number;
  if (depthAxis) {
    const mx = (start[0] + end[0]) / 2;
    const my = (start[1] + end[1]) / 2;
    ground = sampleAlong([[mx + ox, my + oy], [mx - ox, my - oy]], num(params.sampleCount) ?? 24);
    groundMin = ground.map((g) => ({ ...g, elevM: round(g.elevM - 1.5, 1) }));
    groundMax = ground.map((g) => ({ ...g, elevM: round(g.elevM + 1.5, 1) }));
    totalLengthM = halfWidthM * 2;
  } else {
    ground = sampleAlong(coords, num(params.sampleCount) ?? 24);
    totalLengthM = ground[ground.length - 1]?.distM ?? 0;
  }

  const ext = { polygon3857 };
  const pipes: WtlPipeInExtent[] = [];
  for (const t of strList(params.lineTables) ?? []) {
    for (const f of featsInExtent(t.toLowerCase(), ext)) pipes.push(pipeInExtentOf(f, t.toLowerCase()));
  }
  const points: WtlManholeInExtent[] = [];
  for (const t of strList(params.pointTables) ?? []) {
    for (const f of featsInExtent(t.toLowerCase(), ext)) points.push(pointInExtentOf(f, t.toLowerCase()));
  }
  return {
    success: true,
    ground,
    groundMin: depthAxis ? groundMin : undefined,
    groundMax: depthAxis ? groundMax : undefined,
    totalLengthM,
    pipes,
    points,
    polygon3857,
    supplyAreas: emptySupply,
    supplyAreaBands: [],
    supplyElevComposition: depthAxis ? [] : undefined,
  };
}

function elevationGrid(params: Record<string, unknown>): ElevationGridResult {
  const x = num(params.x);
  const y = num(params.y);
  const srid = (num(params.srid) ?? 0) > 0 ? (num(params.srid) as number) : 3857;
  const radiusM = clamp(num(params.radiusM) ?? 10, 1, 2000);
  let stepM = clamp(num(params.stepM) ?? 5, 0.5, 100);
  if (stepM > radiusM) stepM = Math.max(0.5, radiusM);
  // 응답 크기 제한 — 한 변 최대 201칸
  stepM = Math.max(stepM, radiusM / 100);
  if (x == null || y == null) {
    return {
      success: false,
      error: '중심 좌표가 올바르지 않습니다',
      size: 0,
      stepM,
      radiusM,
      centerX: 0,
      centerY: 0,
      srid,
      baseElevM: 0,
      heights: [],
      levels: [],
      contours: [],
      rivers: [],
    };
  }
  const half = Math.max(1, Math.ceil(radiusM / stepM));
  const size = half * 2 + 1;
  const step = radiusM / half;
  const [cx, cy] = srid === 3857 ? swl3857To5181(x, y) : [x, y];
  const heights: (number | null)[] = new Array(size * size).fill(null);
  const levels = new Set<number>();
  let base = Infinity;
  for (let j = 0; j < size; j++) {
    for (let i = 0; i < size; i++) {
      const h = elevAt5181(cx + (i - half) * step, cy + (j - half) * step);
      heights[j * size + i] = h;
      levels.add(Math.round(h));
      if (h < base) base = h;
    }
  }
  return {
    success: true,
    size,
    stepM: step,
    radiusM,
    centerX: x,
    centerY: y,
    srid,
    baseElevM: base,
    heights,
    levels: [...levels].sort((a, b) => a - b),
    contours: [],
    rivers: [],
  };
}

/* ───────────────────────── 핸들러 ───────────────────────── */

export const swlNetworkMockHandlers: Record<string, SwlMockHandler> = {
  /**
   * 지하시설물 패널 — DB 데이터 유무 대신 목업 하수·배수설비 레이어를 «있음»으로 돌려
   * «하수»·«배수설비» 그룹이 뜨게 한다. (미등록 action은 swlEmpty → tableNames 없음 → 그룹 소실)
   */
  'thematicMapService.listAvailableUndergroundFacilityLayerNames': () => ({
    success: true,
    tableNames: [...SWL_KEYS],
  }),

  'wtlNetworkService.getWtlNetworkFilterMeta': (params): WtlNetworkFilterMeta => {
    const keys = swlKeysOf(params.layerKeys);
    const use = keys.length > 0 ? keys : PIPE_KEYS.slice(0, 4);
    let yMin = Infinity;
    let yMax = -Infinity;
    let dMin = Infinity;
    let dMax = -Infinity;
    for (const key of use) {
      for (const f of featsOf(key)) {
        if (f.year != null) {
          if (f.year < yMin) yMin = f.year;
          if (f.year > yMax) yMax = f.year;
        }
        if (f.dia != null) {
          if (f.dia < dMin) dMin = f.dia;
          if (f.dia > dMax) dMax = f.dia;
        }
      }
    }
    const bundle = materialBundle();
    const materialLabelToCodes: Record<string, string[]> = {};
    for (const [label, codes] of Object.entries(bundle.labelToCodes)) materialLabelToCodes[label] = [...codes];
    return {
      yearMin: Number.isFinite(yMin) ? yMin : 1985,
      yearMax: Number.isFinite(yMax) ? yMax : 2024,
      diameterMin: Number.isFinite(dMin) ? dMin : 150,
      diameterMax: Number.isFinite(dMax) ? dMax : 1000,
      materials: [...bundle.labels, MATERIAL_OTHER],
      materialLabelToCodes,
      materialTopCodes: [...bundle.topCodes],
    };
  },

  'wtlNetworkService.listWtlNetMapSources': (): { sources: WtlNetMapSourcePayload[] } => {
    const tables = new Set<string>();
    for (const key of SWL_KEYS) {
      const def = getWtlNetLayerDef(key);
      if (def?.table) tables.add(def.table);
      tables.add(def?.defineTable ?? key);
    }
    return { sources: [{ id: SOURCE_ID, label: SOURCE_ID, tables: [...tables] }] };
  },

  'wtlNetworkService.listWtlNetworkAvailableLayerKeys': (params) => {
    const asked = strList(params.layerKeys);
    const availableKeys = (asked && asked.length > 0 ? asked : SWL_KEYS).filter((k) => SPEC_INDEX.has(k));
    const sourceIds = strList(params.mapSources) ?? [SOURCE_ID];
    const physical: Record<string, string> = {};
    for (const key of availableKeys) {
      const def = getWtlNetLayerDef(key);
      if (def?.table && !def.cond) physical[key] = def.table;
    }
    const physicalBySource: Record<string, Record<string, string>> = {};
    for (const sid of sourceIds.length > 0 ? sourceIds : [SOURCE_ID]) physicalBySource[sid] = { ...physical };
    return { availableKeys, physicalBySource };
  },

  'wtlNetworkService.getWtlNetworkList': (params) => listPage(params),

  'wtlNetworkService.getWtlNetworkListBatch': (params): { boxes: Record<string, WtlNetworkListBatchBox> } => {
    const slots = Array.isArray(params.slots) ? (params.slots as unknown[]) : [];
    const boxes: Record<string, WtlNetworkListBatchBox> = {};
    for (const raw of slots) {
      const s = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
      const key = str(s.key);
      const layerKey = str(s.layerKey);
      if (!key || !layerKey) continue;
      const res = listPage({ ...params, layerKeys: [layerKey], mapSources: s.mapSources });
      if (res.total <= 0 && res.rows.length === 0) continue;
      boxes[key] = res;
    }
    return { boxes };
  },

  'wtlNetworkService.getWtlNetworkDetail': (params): { row: WtlNetworkRow | null } => {
    let key = str(params.layerKey);
    let fid = Number(params.ogcFid);
    let sid = str(params.mapSource) || SOURCE_ID;
    const id = str(params.id);
    if (id) {
      const parsed = parseRowId(id);
      if (parsed) {
        key = parsed.key;
        fid = parsed.fid;
        const parts = id.split(':');
        if (parts.length >= 3 && parts[0]) sid = parts[0];
      }
    }
    const f = featByFid(key, fid);
    return { row: f ? toRow(f, sid) : null };
  },

  'wtlNetworkService.getWtlNetworkAtPoint': (params): { row: WtlNetworkRow | null; rows: WtlNetworkRow[] } => {
    const x = num(params.x);
    const y = num(params.y);
    const keys = swlKeysOf(params.layerKeys);
    if (x == null || y == null || keys.length === 0) return { row: null, rows: [] };
    const [px, py] = swl3857To5181(x, y);
    // 3857 버퍼(m) → 지표 m, 시안이라 너무 좁지 않게 최소 12m
    const tol = Math.max(12, (num(params.tolerance) ?? 8) / meterToProjAt(y));
    const flt = parseListFilter({ ...params, bbox: null, areaWkts5181: null });
    const sid = sourceIdOf(params.mapSources);
    const rank = (k: WtlNetGeomKind) => (k === 'point' ? 0 : k === 'line' ? 1 : 2);
    const hits: { f: Feat; d: number; r: number; i: number }[] = [];
    keys.forEach((key, i) => {
      const def = getWtlNetLayerDef(key);
      const rect = { minX: px - tol, minY: py - tol, maxX: px + tol, maxY: py + tol };
      let best: Feat | null = null;
      let bestD = Infinity;
      for (const f of featsOf(key)) {
        if (!bboxHit(f, rect)) continue;
        if (!passFilter(f, def, flt)) continue;
        const d = featDistance(f, px, py);
        if (d <= tol && d < bestD) {
          best = f;
          bestD = d;
        }
      }
      if (best) hits.push({ f: best, d: bestD, r: rank(best.geomKind), i });
    });
    hits.sort((a, b) => a.r - b.r || a.i - b.i || a.d - b.d);
    const rows = hits.map((h) => toRow(h.f, sid));
    return { row: rows[0] ?? null, rows };
  },

  /** 하수 레이어는 부모·자식 관련 탭 설정이 없다 */
  'wtlNetworkService.listWtlNetworkRelatedChildTables': (): { tabs: WtlNetworkRelatedChildTab[] } => ({ tabs: [] }),

  'wtlNetworkService.listWtlNetworkRelatedChildRows': (params): {
    rows: WtlNetworkRelatedChildRow[];
    total: number;
    table: string;
    defineTable: string;
  } => {
    const table = str(params.table).toLowerCase();
    return { rows: [], total: 0, table, defineTable: str(params.defineTable).toLowerCase() || table };
  },

  /** 하수는 급수블록 대신 처리분구 이름 */
  'wtlNetworkService.listWtlSupplyBlockOptions': () => ({
    options: featsOf('swl_dodp_as').map((f) => ({ value: f.name, label: f.name })),
  }),

  'wtlNetworkService.getWtlSupplyBlockGeometry': (params) => {
    const block = str(params.block);
    if (!block) return { wkt: null, error: 'block required' };
    const r = supplyBlockRect(block);
    return r ? { wkt: swlRectWkt(r) } : { wkt: null, error: 'supply block geometry not found' };
  },

  'wtlNetworkService.getWtlNetworkStatusStats': (params) => statusStats(params),

  'wtlNetworkService.getWtlNetworkStatusDipFilterOptions': (params): WtlNetworkDipFilterOptions => {
    const scope = statusScope(params.listFilter);
    const years = [...new Set(scope.feats.map(yearKey))].sort((a, b) => {
      const na = Number(a);
      const nb = Number(b);
      if (!Number.isFinite(na)) return 1;
      if (!Number.isFinite(nb)) return -1;
      return na - nb;
    });
    const saas = sortSba([...new Set(scope.feats.map(sbaKey))]);
    return {
      pipeKinds: [
        { value: 'swl_pipe_lm', label: '하수관거' },
        { value: 'swl_conn_ls', label: '하수연결관' },
        { value: 'swl_side_ls', label: '측구' },
      ],
      emds: [],
      years: years.map((y) => ({ value: y, label: y })),
      saas: saas.map((c) => ({ value: c, label: SBA_LABELS[c] ?? c })),
    };
  },

  'wtlNetworkService.getWtlNetworkStatusDipMatrix': (params) => axisMatrix('dip', params),
  'wtlNetworkService.getWtlNetworkStatusYearMatrix': (params) => axisMatrix('year', params),
  'wtlNetworkService.getWtlNetworkStatusSaaMatrix': (params) => saaMatrix(params),

  'elevationService.getWtlNetworkSectionData': (params) => sectionData(params),

  'elevationService.countSectionPipesInPolygon': (params) => {
    const ring = toPolygon5181(params.polygon3857);
    if (!ring) {
      return { success: false, wtlCount: 0, swlCount: 0, total: 0, error: '선택 구역 좌표가 올바르지 않습니다' };
    }
    const swlCount = featsInExtent('swl_pipe_lm', { polygon3857: params.polygon3857 }).length;
    return { success: true, wtlCount: 0, swlCount, total: swlCount };
  },

  'elevationService.getElevationGrid': (params) => elevationGrid(params),

  'elevationService.getWtlLineLayerInExtent': (params): { success: boolean; pipes: WtlPipeInExtent[]; error?: string } => {
    const table = str(params.table).toLowerCase();
    if (!table) return { success: false, pipes: [], error: '레이어 테이블이 없습니다' };
    return { success: true, pipes: featsInExtent(table, params).map((f) => pipeInExtentOf(f, table)) };
  },

  'elevationService.getWtlPointLayerInExtent': (params): { success: boolean; manholes: WtlManholeInExtent[]; error?: string } => {
    const table = str(params.table).toLowerCase();
    if (!table) return { success: false, manholes: [], error: '레이어 테이블이 없습니다' };
    return { success: true, manholes: featsInExtent(table, params).map((f) => pointInExtentOf(f, table)) };
  },

  'digitalMapService.listExportFolders': () => ({ success: true, folders: [] }),
  'orthophotoService.listOrthophotoTileOutputs': () => ({ success: true, groups: [], legacyTileSetIds: [] }),
};

/* ───────────────────────── 지도 벡터 레이어용 (GeoServer 대신) ───────────────────────── */

/** 지도에 그릴 목업 피처 — 목록·getWtlNetworkAtPoint 와 같은 데이터 (id 형식도 같음) */
export type SwlMockNetworkFeature = {
  id: string;
  layerKey: string;
  ogcFid: number;
  name: string;
  geomKind: WtlNetGeomKind;
  /** sba·smu·sbd 등 분류 코드 (색 구분용) */
  code: string | null;
  dia: number | null;
  /** EPSG:3857 — point 는 [x,y] 1개, line 은 꼭짓점, area 는 닫힌 링 */
  coords3857: SwlXY[];
};

const coords3857Cache = new Map<number, SwlXY[]>();
function coords3857Of(f: Feat): SwlXY[] {
  const hit = coords3857Cache.get(f.fid);
  if (hit) return hit;
  const pts = f.coords ?? [[f.x, f.y] as SwlXY];
  const out = pts.map(([x, y]) => swl5181To3857(x, y));
  coords3857Cache.set(f.fid, out);
  return out;
}

/** 하수 레이어 키 전부 */
export const SWL_MOCK_NETWORK_LAYER_KEYS: readonly string[] = SWL_KEYS;

/** 관망조회 패널이 닫혀 있을 때 지도에 기본으로 그리는 레이어 */
export const SWL_MOCK_NETWORK_DEFAULT_KEYS: readonly string[] = [
  ...PIPE_KEYS,
  'swl_manh_ps_smu002', 'swl_manh_ps_smu005', 'swl_manh_ps_smu004', 'swl_manh_ps_smu001', 'swl_manh_ps_smu003', 'swl_manh_ps_etc',
  'swl_spot_ps_sbd002', 'swl_spot_ps_sbd001', 'swl_spot_ps_etc',
  'swl_dran_ps', 'swl_pump_ps', 'swl_bssb_ps',
];

/**
 * 레이어별 목업 피처. extent3857 을 주면 그 범위와 겹치는 것만.
 * minDiameter: 관로(선) 레이어에서 이보다 가는 관 제외 (먼 축척에서 가볍게).
 */
export function swlMockNetworkFeatures(
  layerKeys?: readonly string[] | null,
  extent3857?: readonly number[] | null,
  opts: { minDiameter?: number; limit?: number } = {}
): SwlMockNetworkFeature[] {
  const keys = (layerKeys ?? SWL_KEYS).filter((k) => SPEC_INDEX.has(k));
  const rect = extent3857 && extent3857.length >= 4 ? swlExtent3857To5181([...extent3857]) : null;
  const limit = opts.limit ?? Infinity;
  const out: SwlMockNetworkFeature[] = [];
  for (const key of keys) {
    for (const f of featsOf(key)) {
      if (rect && !bboxHit(f, rect)) continue;
      if (opts.minDiameter != null && f.geomKind === 'line' && (f.dia ?? 0) < opts.minDiameter) continue;
      out.push({
        id: `${SOURCE_ID}:${f.key}:${f.fid}`,
        layerKey: f.key,
        ogcFid: f.fid,
        name: f.name,
        geomKind: f.geomKind,
        code: f.code,
        dia: f.dia,
        coords3857: coords3857Of(f),
      });
      if (out.length >= limit) return out;
    }
  }
  return out;
}

/* 관망조회 패널 레이어 켜고 끄기 ↔ 지도 벡터 레이어 (null = 패널 닫힘, 기본 레이어) */
let visibleKeysState: readonly string[] | null = null;
const visibleKeysListeners = new Set<() => void>();

export function setSwlMockNetworkVisibleKeys(keys: readonly string[] | null): void {
  visibleKeysState = keys ? [...keys] : null;
  for (const fn of visibleKeysListeners) fn();
}

export function getSwlMockNetworkVisibleKeys(): readonly string[] {
  return visibleKeysState ?? SWL_MOCK_NETWORK_DEFAULT_KEYS;
}

export function subscribeSwlMockNetworkVisibleKeys(fn: () => void): () => void {
  visibleKeysListeners.add(fn);
  return () => {
    visibleKeysListeners.delete(fn);
  };
}
