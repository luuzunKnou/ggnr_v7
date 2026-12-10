/**
 * 하수행정 시안 — 시설관리(swlFacility)·배수설비(swlDrainage) 목업.
 * wtlFacilityService·layerRowService·dataHistoryService·safedataHistoryService 응답을 흉내 낸다.
 *
 * - 행은 테이블마다 swlSeeded로 결정적 생성 (새로고침해도 같은 값), 전체 건수만큼 만들어 페이지·검색·정렬을 그대로 한다.
 * - 좌표는 SWL_MOCK_EXTENT_5181(EPSG:5181) 안에서 만들고, 응답 geom은 서버와 같이 GeoJSON(EPSG:4326).
 * - 속성 키는 한국어 라벨(defineLayer swl 필드 한글명·field_swl_* 코드 한글값 참고)로 넣고,
 *   fieldsTable은 정의 파일이 없는 이름으로 줘서 화면이 속성 키를 그대로 칼럼명으로 쓰게 한다.
 *   (실제 swl 정의에는 영문 칼럼명이 섞여 있어 목록 머리글이 영문으로 나오기 때문)
 */
import type { SwlMockHandler } from './types';
import { SWL_MOCK_EMDS, SWL_MOCK_EXTENT_5181, swlSeeded } from './types';
import type { WtlFacilityLayerGroupOption, WtlFacilityRow } from '@/service/wtlFacilityService';
import type {
  DataHistoryDetail,
  DataHistoryDetailAttr,
  DataHistoryListItem,
  DataHistoryWorkType,
} from '@/service/dataHistoryService';
import type { SafedataHistoryItem } from '@/service/safedataHistoryService';
import {
  SWL_EQUIP_TYPES,
  SWL_PLANTS,
  swlAssetNum,
  swlAssetOverLife,
  swlAssetsOfPlant,
  swlAssetsOfType,
  swlEquipAssetsOfPlant,
  swlEquipTable,
  swlPlantDiagInfo,
  swlPlantFullName,
  swlPlantLastDiagYear,
  swlAssetsSync,
  type SwlAsset,
} from './assetMock';

// ───────────────────────── 탭 (adminTabs.json 값 그대로) ─────────────────────────

const ADMIN_TABS: Record<string, string[]> = {
  swlNetwork: [
    'swl_pipe_lm', 'swl_conn_ls', 'swl_side_ls', 'swl_manh_ps', 'swl_spot_ps',
    'swl_spew_ps', 'swl_rsph_ps', 'swl_vent_ps', 'swl_clay_ps',
  ],
  swlFacility: [
    'swl_dran_ps', 'swl_pump_ps', 'swl_spew_ps', 'swl_clay_ps',
    'swl_rsph_ps', 'swl_vent_ps', 'swl_drwl_ps', 'cus_cctv_ps',
  ],
  // 관망 설비 3개 + 처리장 설비 26종(의성 자산등록양식). 변압기는 처리장 '발전및동력설비'로 들어감
  swlEquipment: ['swl_manh_ps', 'swl_spot_ps', 'swl_conn_ls', ...SWL_EQUIP_TYPES.map((e) => swlEquipTable(e.code))],
  swlDrainage: ['swl_bssb_ps', 'swl_bssb_as'],
};

/** tables.json define_table_group / define_table_kor_name */
const TABLE_META: Record<string, { group: string; kor: string }> = {
  swl_dran_ps: { group: '하수', kor: '하수처리장' },
  swl_pump_ps: { group: '하수', kor: '하수펌프장' },
  swl_drwl_ps: { group: '하수', kor: '집수정' },
  swl_clay_ps: { group: '하수', kor: '우수토실' },
  swl_spew_ps: { group: '하수', kor: '토구' },
  swl_rsph_ps: { group: '하수', kor: '역사이펀' },
  swl_vent_ps: { group: '하수', kor: '환기구' },
  swl_aodp_as: { group: '하수', kor: '처리구역' },
  swl_dodp_as: { group: '하수', kor: '처리분구' },
  swl_aodr_as: { group: '하수', kor: '배수구역' },
  swl_bssb_ps: { group: '배수설비', kor: '배수설비' },
  swl_bssb_as: { group: '배수설비', kor: '배수설비구역' },
  cus_cctv_ps: { group: '하수', kor: 'CCTV' },
  swl_manh_ps: { group: '하수', kor: '하수맨홀' },
  swl_spot_ps: { group: '하수', kor: '물받이' },
  swl_conn_ls: { group: '하수', kor: '하수연결관' },
  ufl_btrs_ps: { group: '하수', kor: '변압기' },
  ...Object.fromEntries(
    SWL_EQUIP_TYPES.map((e) => [swlEquipTable(e.code), { group: '처리장 설비', kor: e.kor }])
  ),
};

/** 목업 테이블 한글 이름 (설비관리 처리장 설비 탭처럼 tables.json에 없는 이름용) */
export function swlMockTableKor(table: string): string | null {
  const t = String(table ?? '').trim().toLowerCase().replace(/^.*\./, '');
  return TABLE_META[t]?.kor ?? null;
}

// ───────────────────────── 좌표 ─────────────────────────

type Pt = [number, number];

const EXT = SWL_MOCK_EXTENT_5181;

/** EPSG:5181 (GRS80 TM, 원점 38N 127E, 가산 200000/500000) → 경위도 */
function tm5181ToLonLat(x: number, y: number): Pt {
  const a = 6378137;
  const f = 1 / 298.257222101;
  const e2 = f * (2 - f);
  const ep2 = e2 / (1 - e2);
  const k0 = 1;
  const lat0 = (38 * Math.PI) / 180;
  const lon0 = (127 * Math.PI) / 180;
  const e4 = e2 * e2;
  const e6 = e4 * e2;
  const mFn = (p: number) =>
    a *
    ((1 - e2 / 4 - (3 * e4) / 64 - (5 * e6) / 256) * p -
      ((3 * e2) / 8 + (3 * e4) / 32 + (45 * e6) / 1024) * Math.sin(2 * p) +
      ((15 * e4) / 256 + (45 * e6) / 1024) * Math.sin(4 * p) -
      ((35 * e6) / 3072) * Math.sin(6 * p));
  const m = mFn(lat0) + (y - 500000) / k0;
  const mu = m / (a * (1 - e2 / 4 - (3 * e4) / 64 - (5 * e6) / 256));
  const e1 = (1 - Math.sqrt(1 - e2)) / (1 + Math.sqrt(1 - e2));
  const p1 =
    mu +
    ((3 * e1) / 2 - (27 * e1 ** 3) / 32) * Math.sin(2 * mu) +
    ((21 * e1 * e1) / 16 - (55 * e1 ** 4) / 32) * Math.sin(4 * mu) +
    ((151 * e1 ** 3) / 96) * Math.sin(6 * mu) +
    ((1097 * e1 ** 4) / 512) * Math.sin(8 * mu);
  const sin1 = Math.sin(p1);
  const cos1 = Math.cos(p1);
  const tan1 = Math.tan(p1);
  const c1 = ep2 * cos1 * cos1;
  const t1 = tan1 * tan1;
  const n1 = a / Math.sqrt(1 - e2 * sin1 * sin1);
  const r1 = (a * (1 - e2)) / Math.pow(1 - e2 * sin1 * sin1, 1.5);
  const d = (x - 200000) / (n1 * k0);
  const lat =
    p1 -
    ((n1 * tan1) / r1) *
      ((d * d) / 2 -
        ((5 + 3 * t1 + 10 * c1 - 4 * c1 * c1 - 9 * ep2) * d ** 4) / 24 +
        ((61 + 90 * t1 + 298 * c1 + 45 * t1 * t1 - 252 * ep2 - 3 * c1 * c1) * d ** 6) / 720);
  const lon =
    lon0 +
    (d -
      ((1 + 2 * t1 + c1) * d ** 3) / 6 +
      ((5 - 2 * c1 + 28 * t1 - 3 * c1 * c1 + 8 * ep2 + 24 * t1 * t1) * d ** 5) / 120) /
      cos1;
  return [round6((lon * 180) / Math.PI), round6((lat * 180) / Math.PI)];
}

function round6(v: number): number {
  return Math.round(v * 1e7) / 1e7;
}

const R_3857 = 6378137;

function lonLatTo3857(lon: number, lat: number): Pt {
  const x = (lon * Math.PI * R_3857) / 180;
  const y = R_3857 * Math.log(Math.tan(Math.PI / 4 + (lat * Math.PI) / 360));
  return [x, y];
}

function clampPt(x: number, y: number): Pt {
  const m = 150;
  return [
    Math.min(EXT.maxX - m, Math.max(EXT.minX + m, x)),
    Math.min(EXT.maxY - m, Math.max(EXT.minY + m, y)),
  ];
}

/** 읍면 중심 (의성읍은 범위 가운데, 나머지는 둘레에 고르게) */
const EMD_CENTERS: Record<string, Pt> = (() => {
  const out: Record<string, Pt> = {};
  const rnd = swlSeeded(5181);
  const hx = (EXT.maxX - EXT.minX) / 2;
  const hy = (EXT.maxY - EXT.minY) / 2;
  const others = SWL_MOCK_EMDS.filter((e) => e !== '의성읍');
  out['의성읍'] = [EXT.centerX, EXT.centerY];
  others.forEach((emd, i) => {
    const ang = (i / others.length) * Math.PI * 2 + rnd() * 0.25;
    const r = 0.45 + rnd() * 0.4;
    out[emd] = clampPt(EXT.centerX + Math.cos(ang) * hx * r, EXT.centerY + Math.sin(ang) * hy * r);
  });
  return out;
})();

/** 읍면 가중치 — 의성읍·안계면에 시설이 많게 */
const EMD_WEIGHTS: Array<[string, number]> = SWL_MOCK_EMDS.map((e) => {
  const w =
    e === '의성읍' ? 30 : e === '안계면' ? 12 : e === '금성면' || e === '봉양면' ? 8 : e === '단촌면' || e === '다인면' ? 5 : 3;
  return [e, w];
});
const EMD_WEIGHT_SUM = EMD_WEIGHTS.reduce((s, [, w]) => s + w, 0);

function pickEmd(rnd: () => number): string {
  let v = rnd() * EMD_WEIGHT_SUM;
  for (const [e, w] of EMD_WEIGHTS) {
    v -= w;
    if (v <= 0) return e;
  }
  return '의성읍';
}

function gauss(rnd: () => number): number {
  const u = Math.max(1e-9, rnd());
  const v = rnd();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

function pointNear(emd: string, rnd: () => number, sigma?: number): Pt {
  const c = EMD_CENTERS[emd] ?? [EXT.centerX, EXT.centerY];
  const s = sigma ?? (emd === '의성읍' ? 900 : 650);
  return clampPt(c[0] + gauss(rnd) * s, c[1] + gauss(rnd) * s);
}

/** 중심 둘레 불규칙 다각형 (닫힌 링) */
function blobPolygon(center: Pt, radius: number, rnd: () => number, n = 10): Pt[] {
  const ring: Pt[] = [];
  for (let i = 0; i < n; i += 1) {
    const ang = (i / n) * Math.PI * 2;
    const r = radius * (0.7 + rnd() * 0.5);
    ring.push(clampPt(center[0] + Math.cos(ang) * r, center[1] + Math.sin(ang) * r));
  }
  ring.push(ring[0]);
  return ring;
}

function rectPolygon(center: Pt, w: number, h: number): Pt[] {
  const [cx, cy] = center;
  return [
    [cx - w / 2, cy - h / 2],
    [cx + w / 2, cy - h / 2],
    [cx + w / 2, cy + h / 2],
    [cx - w / 2, cy + h / 2],
    [cx - w / 2, cy - h / 2],
  ];
}

// ───────────────────────── 값 생성 도우미 ─────────────────────────

function hashStr(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i += 1) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function pick<T>(rnd: () => number, arr: readonly T[]): T {
  return arr[Math.floor(rnd() * arr.length) % arr.length];
}

function intIn(rnd: () => number, min: number, max: number): number {
  return min + Math.floor(rnd() * (max - min + 1));
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function ymd(rnd: () => number, fromYear: number, toYear: number): string {
  const y = intIn(rnd, fromYear, toYear);
  return `${y}-${pad2(intIn(rnd, 1, 12))}-${pad2(intIn(rnd, 1, 28))}`;
}

function fmtNum(v: number, digits = 0): number {
  const p = Math.pow(10, digits);
  return Math.round(v * p) / p;
}

const RI_NAMES = [
  '중리리', '후죽리', '상리리', '도동리', '도서리', '철파리', '원당리', '팔성리', '오로리', '치선리',
  '업리', '신리', '구봉리', '봉정리', '양지리', '송내리', '용기리', '교촌리', '대사리', '하리',
];
const ROADS = ['의성로', '군청길', '문소로', '남대천로', '안계길', '금성로', '도리원길', '비안로', '단촌로', '구천길', '탑리길', '봉양로'];
const SURNAMES = ['김', '이', '박', '최', '정', '권', '장', '윤', '임', '한', '오', '서', '신', '황', '안', '송', '류', '전', '홍', '조'];
const GIVEN = ['수', '희', '영', '호', '진', '민', '숙', '철', '자', '훈', '식', '순', '경', '옥', '석', '환'];
const STREAMS = ['남대천', '쌍계천', '위천', '미천', '청로천', '안계천', '구봉천', '봉양천'];
const MGR = '의성군 환경사업소';
const SOO = ['계속운영중', '계속운영중', '계속운영중', '계속운영중', '가끔운영중', '시험중'];
const MOP = ['닥타일주철관(DCIP)', '강관(SP)', '염화비닐관(PVC)', '폴리에틸렌관(PE)', '스테인레스관(SSP)'];

function owner(rnd: () => number): string {
  return `${pick(rnd, SURNAMES)}○${pick(rnd, GIVEN)}`;
}

function jibunAddr(emd: string, ri: string, rnd: () => number): string {
  const main = intIn(rnd, 1, 980);
  const sub = rnd() < 0.45 ? `-${intIn(rnd, 1, 12)}` : '';
  return `경상북도 의성군 ${emd} ${ri} ${main}${sub}`;
}

function roadAddr(emd: string, rnd: () => number): string {
  return `경상북도 의성군 ${emd} ${pick(rnd, ROADS)} ${intIn(rnd, 1, 320)}`;
}

function emdShort(emd: string): string {
  return emd.replace(/(읍|면)$/, '');
}

// ───────────────────────── 테이블별 생성 ─────────────────────────

type MockRow = {
  ogcFid: number;
  ftr: string;
  name: string;
  emd: string;
  /** 대표점 (EPSG:5181) */
  pt: Pt;
  /** 면 레이어 링 (EPSG:5181) */
  ring?: Pt[];
  record: Record<string, unknown>;
};

type TableSpec = {
  total: number;
  make: (i: number, rnd: () => number) => Omit<MockRow, 'ogcFid'>;
};

/** 의성 하수처리장 13곳 (assetMock SWL_PLANTS — 이름은 자산등록양식, 처리용량 등은 목업) */
const PLANTS: Array<{ short: string; name: string; kind: string; emd: string; cap: number; method: string; year: number; stream: string }> =
  SWL_PLANTS.map((p) => ({ ...p, short: p.name, name: swlPlantFullName(p.name) }));

function plantPoint(i: number): Pt {
  const p = PLANTS[i % PLANTS.length];
  const c = EMD_CENTERS[p.emd] ?? [EXT.centerX, EXT.centerY];
  // 같은 읍면에 처리장이 둘 이상이면 겹치지 않게 비켜 놓는다
  const k = PLANTS.slice(0, i % PLANTS.length).filter((x) => x.emd === p.emd).length;
  return clampPt(c[0] + 420 + k * 900, c[1] - 380 - k * 700);
}

function plantIndexByShort(short: string): number {
  const i = PLANTS.findIndex((p) => p.short === short);
  return i < 0 ? 0 : i;
}

/** 처리장 설비 — 처리장 둘레에 공정(설비위치)별로 모아 놓는다 */
function equipPoint(a: SwlAsset, rnd: () => number): Pt {
  const base = plantPoint(plantIndexByShort(a.plant));
  const loc = String(a.f['설비위치'] ?? '');
  const h = hashStr(loc);
  const ang = ((h % 360) * Math.PI) / 180;
  const r = 40 + (h % 90);
  return clampPt(base[0] + Math.cos(ang) * r + (rnd() - 0.5) * 30, base[1] + Math.sin(ang) * r + (rnd() - 0.5) * 30);
}

/** 자산 양식 행 → 목록 속성 (앞쪽이 목록 칼럼 순서) */
function equipRecord(a: SwlAsset): Record<string, unknown> {
  const f = a.f;
  const life = swlAssetNum(f['내용연수']);
  const used = swlAssetNum(f['실제사용연수']);
  const common = new Set([
    '시스템', '세부시스템', '설비위치', '고유기능', '세부기능', '자산명', '자산Code', '설치일자', '내용연수', '취득원가',
    '공종', '규격', '납품업체명', '납품업체연락처', '설비no', '실제사용연수', '자산위치', '자산형식', '제작년월',
    '제작업체명', '제작업체연락처', '하자기간',
  ]);
  const rec: Record<string, unknown> = {
    자산명: f['자산명'] ?? null,
    처리장: swlPlantFullName(a.plant),
    처리계통: f['세부시스템'] ?? null,
    공정위치: f['설비위치'] ?? null,
    세부기능: f['세부기능'] ?? null,
    자산코드: f['자산Code'] ?? null,
    설치일자: f['설치일자'] ?? null,
    '내용연수(년)': life,
    '실제사용연수(년)': used == null ? null : fmtNum(used, 1),
    내용연수경과: swlAssetOverLife(a) ? '경과' : life != null && used != null ? '정상' : null,
    '취득원가(원)': swlAssetNum(f['취득원가']),
    공종: f['공종'] ?? null,
    규격: f['규격'] ?? null,
    자산위치: f['자산위치'] ?? null,
    자산형식: f['자산형식'] ?? null,
  };
  // 종류별 추가 칸(펌프 양정·유량, 계측기 측정범위 등) — 양식 머리글 그대로
  for (const [k, v] of Object.entries(f)) {
    if (common.has(k) || k in rec) continue;
    rec[k] = v;
  }
  Object.assign(rec, {
    설비번호: f['설비no'] ?? null,
    제작년월: f['제작년월'] ?? null,
    제작업체: f['제작업체명'] ?? null,
    제작업체연락처: f['제작업체연락처'] ?? null,
    납품업체: f['납품업체명'] ?? null,
    납품업체연락처: f['납품업체연락처'] ?? null,
    하자기간: f['하자기간'] ?? null,
    시스템: f['시스템'] ?? null,
    관리번호: f['자산Code'] ?? null,
  });
  return rec;
}

function equipSpec(kor: string): TableSpec {
  return {
    get total() {
      return swlAssetsOfType(kor).length;
    },
    make: (i, rnd) => {
      const a = swlAssetsOfType(kor)[i];
      const p = PLANTS[plantIndexByShort(a.plant)];
      return {
        ftr: `${a.plant}:${String(a.f['자산Code'] ?? i + 1)}`,
        name: String(a.f['자산명'] ?? `${kor} ${i + 1}`),
        emd: p.emd,
        pt: equipPoint(a, rnd),
        record: equipRecord(a),
      };
    },
  };
}

const SPECS: Record<string, TableSpec> = {
  swl_dran_ps: {
    total: PLANTS.length,
    make: (i, rnd) => {
      const p = PLANTS[i];
      const ftr = String(5000 + i + 1);
      const all = swlAssetsOfPlant(p.short);
      const equip = swlEquipAssetsOfPlant(p.short);
      const site = all.find((a) => a.f['소재지'])?.f['소재지'];
      return {
        ftr,
        name: p.name,
        emd: p.emd,
        pt: plantPoint(i),
        record: {
          하수처리장명: p.name,
          처리장종류: p.kind === '소규모' ? '소규모하수처리시설' : '공공하수처리시설',
          '행정읍/면/동': p.emd,
          소재지: site ? String(site) : `경상북도 의성군 ${p.emd}`,
          자산수: all.length,
          설비수: equip.length,
          내용연수경과설비: equip.filter(swlAssetOverLife).length,
          마지막기술진단: swlPlantLastDiagYear(p.short),
          기술진단용역: swlPlantDiagInfo(p.short).length,
          하수처리방식: p.method,
          '청천시 처리용량(㎥/일)': p.cap,
          설치일자: `${p.year}-${pad2(intIn(rnd, 1, 12))}-${pad2(intIn(rnd, 1, 28))}`,
          개통상태: '계속운영중',
          관리번호: ftr,
          '우천시 처리용량(㎥/일)': Math.round(p.cap * 2.4),
          '처리구역면적(㎢)': fmtNum(p.cap / 2600 + rnd() * 0.4, 2),
          '부지면적(㎡)': Math.round(p.cap * 2.2 + 1800 + rnd() * 900),
          방류수역명: p.stream,
          '차집관 연장(m)': Math.round(p.cap * 1.1 + rnd() * 3000),
          '설계유입수 수질(BOD mg/L)': intIn(rnd, 150, 220),
          '설계유출수 수질(BOD mg/L)': intIn(rnd, 5, 10),
          운영방식: p.kind === '공공' ? '민간위탁' : '직영',
          관리기관: MGR,
        },
      };
    },
  },

  swl_pump_ps: {
    total: 162,
    make: (i, rnd) => {
      const emd = i < PLANTS.length ? PLANTS[i].emd : pickEmd(rnd);
      const ri = pick(rnd, RI_NAMES);
      const relay = i < 28;
      const drain = !relay && i >= 156;
      const use = relay ? '중계펌프장' : drain ? '배수펌프장' : '맨홀펌프장';
      const name = relay
        ? `${emdShort(emd)} ${ri} 중계펌프장`
        : drain
          ? `${emdShort(emd)} 배수펌프장`
          : `${ri} 맨홀펌프장 ${i - 27}호`;
      const day = relay ? intIn(rnd, 300, 4200) : drain ? intIn(rnd, 6000, 18000) : intIn(rnd, 15, 260);
      const ftr = String(5300 + i + 1);
      return {
        ftr,
        name,
        emd,
        pt: pointNear(emd, rnd),
        record: {
          하수펌프장명: name,
          '행정읍/면/동': emd,
          펌프장용도: use,
          '일일처리용량(㎥/일)': day,
          설치일자: ymd(rnd, relay ? 1999 : 2005, 2025),
          개통상태: pick(rnd, SOO),
          관리번호: ftr,
          위치: `${emd} ${ri}`,
          펌프대수: relay ? intIn(rnd, 2, 4) : drain ? intIn(rnd, 3, 6) : 2,
          '청천시 오수양수능력(㎥/분)': fmtNum(day / 1440 * 2.5, 2),
          '부지면적(㎡)': relay ? intIn(rnd, 80, 600) : drain ? intIn(rnd, 800, 2400) : intIn(rnd, 4, 20),
          관리기관: MGR,
        },
      };
    },
  },

  swl_drwl_ps: {
    total: 48,
    make: (i, rnd) => {
      const emd = pickEmd(rnd);
      const ri = pick(rnd, RI_NAMES);
      const round = rnd() < 0.6;
      const ftr = String(5600 + i + 1);
      return {
        ftr,
        name: `${emdShort(emd)} ${ri} 집수정`,
        emd,
        pt: pointNear(emd, rnd),
        record: {
          관리번호: ftr,
          '행정읍/면/동': emd,
          위치: `${emd} ${ri}`,
          집수정형태: round ? '원형' : '사각형',
          '규격(mm)': round ? `Φ${pick(rnd, [900, 1200, 1500])}` : `${pick(rnd, [1000, 1200, 1500])}×${pick(rnd, [1000, 1200])}`,
          '깊이(m)': fmtNum(1.5 + rnd() * 3, 1),
          설치일자: ymd(rnd, 2003, 2025),
          뚜껑재질: pick(rnd, ['주철', '스테인레스', 'FRP']),
          관리기관: MGR,
        },
      };
    },
  },

  swl_clay_ps: {
    total: 23,
    make: (i, rnd) => {
      const emd = i < 14 ? '의성읍' : pickEmd(rnd);
      const ftr = String(6000 + i + 1);
      return {
        ftr,
        name: `우수토실 ${ftr}`,
        emd,
        pt: pointNear(emd, rnd, 700),
        record: {
          관리번호: ftr,
          '행정읍/면/동': emd,
          우수토실형태: pick(rnd, ['원형', '원통형', '사각형']),
          맨홀존재여부: rnd() < 0.8 ? '유' : '무',
          '월류턱높이(m)': fmtNum(0.3 + rnd() * 0.7, 2),
          설치일자: ymd(rnd, 1995, 2020),
          하수맨홀관리번호: String(intIn(rnd, 100000, 113353)),
          관리기관: MGR,
        },
      };
    },
  },

  swl_spew_ps: {
    total: 67,
    make: (i, rnd) => {
      const emd = pickEmd(rnd);
      const round = rnd() < 0.7;
      const use = i < 9 ? '방류토구' : pick(rnd, ['우수', '우수', '우수', '합류', '오수']);
      const ftr = String(5100 + i + 1);
      const stream = pick(rnd, STREAMS);
      return {
        ftr,
        name: `${stream} 토구 ${i + 1}`,
        emd,
        pt: pointNear(emd, rnd, 800),
        record: {
          관리번호: ftr,
          '행정읍/면/동': emd,
          토구용도: use,
          토구형태: round ? '원형' : '사각형',
          방류천명: stream,
          설치일자: ymd(rnd, 1992, 2024),
          '원형토구내경(mm)': round ? pick(rnd, [300, 400, 450, 600, 800, 1000]) : null,
          '각형토구 가로×세로(m)': round ? null : `${pick(rnd, [1.0, 1.5, 2.0])}×${pick(rnd, [1.0, 1.5])}`,
          '토구표고(m)': fmtNum(70 + rnd() * 60, 2),
          관리기관: MGR,
        },
      };
    },
  },

  swl_rsph_ps: {
    total: 14,
    make: (i, rnd) => {
      const emd = pickEmd(rnd);
      const ftr = String(5400 + i + 1);
      return {
        ftr,
        name: `역사이펀 ${ftr}`,
        emd,
        pt: pointNear(emd, rnd, 800),
        record: {
          관리번호: ftr,
          '행정읍/면/동': emd,
          역사이펀형태: pick(rnd, ['원형', '사각형']),
          역사이펀재질: pick(rnd, MOP),
          '원형관구경(mm)': pick(rnd, [250, 300, 400, 500]),
          '역사이펀연장(m)': fmtNum(12 + rnd() * 60, 1),
          '관의 수량': pick(rnd, [1, 1, 2]),
          '관저고(m)': fmtNum(68 + rnd() * 50, 2),
          설치일자: ymd(rnd, 1998, 2022),
          관리기관: MGR,
        },
      };
    },
  },

  swl_vent_ps: {
    total: 38,
    make: (i, rnd) => {
      const emd = pickEmd(rnd);
      const ftr = String(5500 + i + 1);
      return {
        ftr,
        name: `환기구 ${ftr}`,
        emd,
        pt: pointNear(emd, rnd),
        record: {
          관리번호: ftr,
          '행정읍/면/동': emd,
          환기구재질: pick(rnd, MOP),
          '환기구구경(mm)': pick(rnd, [100, 150, 200]),
          흡출기형식: pick(rnd, ['원심력식', '벤츄리분류관식', '베르누이식']),
          설치일자: ymd(rnd, 2000, 2024),
          관리기관: MGR,
        },
      };
    },
  },

  swl_aodp_as: {
    total: PLANTS.length,
    make: (i, rnd) => {
      const p = PLANTS[i];
      const c = plantPoint(i);
      const area = fmtNum(p.cap / 2600 + 0.3 + rnd() * 0.4, 2);
      const pop = Math.round(p.cap * 2.1);
      const ftr = String(9000 + i + 1);
      const name = `${p.short} 하수처리구역`;
      return {
        ftr,
        name,
        emd: p.emd,
        pt: c,
        ring: blobPolygon(c, Math.sqrt(area * 1e6) * 0.6 + 300, rnd, 12),
        record: {
          처리구역명: name,
          '처리구역면적(㎢)': area,
          '처리구역인구(명)': pop,
          '계획처리인구(명)': Math.round(pop * 1.25),
          '오수발생량(㎥/일)': Math.round(p.cap * 0.82),
          사용개시일자: `${p.year + 1}-01-01`,
          관리번호: ftr,
          처리장: p.name,
          용도지역: pick(rnd, ['주거지역', '주거지역', '상업지역', '녹지지역']),
          고시번호: `의성군 고시 제${p.year}-${intIn(rnd, 10, 120)}호`,
          관리기관: MGR,
        },
      };
    },
  },

  swl_dodp_as: {
    total: 6,
    make: (i, rnd) => {
      const emd = i < 4 ? '의성읍' : '안계면';
      const n = i < 4 ? i + 1 : i - 3;
      const name = `${emdShort(emd)} 제${n}처리분구`;
      const base = EMD_CENTERS[emd] ?? [EXT.centerX, EXT.centerY];
      const off: Pt[] = [[-900, 700], [900, 700], [-900, -800], [900, -800]];
      const o = off[(n - 1) % off.length];
      const c = clampPt(base[0] + o[0], base[1] + o[1]);
      const area = fmtNum(0.6 + rnd() * 0.9, 2);
      const pop = intIn(rnd, 1800, 6500);
      const ftr = String(10000 + i + 1);
      return {
        ftr,
        name,
        emd,
        pt: c,
        ring: blobPolygon(c, 620, rnd, 9),
        record: {
          처리분구명: name,
          '처리분구면적(㎢)': area,
          '처리분구인구(명)': pop,
          '오수발생량(㎥/일)': Math.round(pop * 0.33),
          '주거지역면적(㎢)': fmtNum(area * 0.55, 2),
          '상업지역면적(㎢)': fmtNum(area * 0.15, 2),
          관리번호: ftr,
          '공업지역면적(㎢)': fmtNum(area * 0.05, 2),
          '계획처리인구(명)': Math.round(pop * 1.2),
          사용개시일자: ymd(rnd, 2000, 2012),
          관리기관: MGR,
        },
      };
    },
  },

  swl_aodr_as: {
    total: 12,
    make: (i, rnd) => {
      const emd = i < 5 ? '의성읍' : pickEmd(rnd);
      const stream = pick(rnd, STREAMS);
      const name = `${emdShort(emd)} ${stream} 배수구역 ${i + 1}`;
      const c = pointNear(emd, rnd, 700);
      const area = fmtNum(0.4 + rnd() * 1.6, 2);
      const ftr = String(7000 + i + 1);
      return {
        ftr,
        name,
        emd,
        pt: c,
        ring: blobPolygon(c, 700, rnd, 10),
        record: {
          배수구역명: name,
          유입하천명: stream,
          '배수구역면적(㎢)': area,
          '배수구역인구(명)': intIn(rnd, 300, 5200),
          유출계수: fmtNum(0.35 + rnd() * 0.4, 2),
          사용개시일자: ymd(rnd, 1995, 2018),
          관리번호: ftr,
          고시번호: `의성군 고시 제${intIn(rnd, 1998, 2018)}-${intIn(rnd, 10, 120)}호`,
          관리기관: MGR,
        },
      };
    },
  },

  /** 배수설비 — 건물 점 (소유자·주소·준공여부·설치일) */
  swl_bssb_ps: {
    total: 13840,
    make: (i, rnd) => {
      const emd = pickEmd(rnd);
      const ri = pick(rnd, RI_NAMES);
      const done = rnd() < 0.86;
      const ist = ymd(rnd, 1995, 2026);
      const addr = jibunAddr(emd, ri, rnd);
      const ftr = `BS${String(i + 1).padStart(6, '0')}`;
      const own = owner(rnd);
      return {
        ftr,
        name: addr.replace('경상북도 의성군 ', ''),
        emd,
        pt: pointNear(emd, rnd, emd === '의성읍' ? 1100 : 750),
        record: {
          소유자: own,
          지번주소: addr,
          준공여부: done ? '준공' : '미준공',
          설치일자: ist,
          건물용도: pick(rnd, ['단독주택', '단독주택', '단독주택', '공동주택', '근린생활시설', '근린생활시설', '창고시설', '공장', '교육연구시설']),
          배수방식: rnd() < 0.7 ? '분류식' : '합류식',
          관리번호: ftr,
          도로명주소: roadAddr(emd, rnd),
          '행정읍/면/동': emd,
          리: ri,
          준공일자: done ? ist : null,
          '연결관경(mm)': pick(rnd, [100, 150, 150, 200]),
          시공업체: pick(rnd, ['의성종합건설', '문소설비', '안계건설', '금성환경', '봉양토건']),
          관리기관: MGR,
        },
      };
    },
  },

  swl_bssb_as: {
    total: 386,
    make: (i, rnd) => {
      const emd = pickEmd(rnd);
      const ri = pick(rnd, RI_NAMES);
      const c = pointNear(emd, rnd, emd === '의성읍' ? 1100 : 750);
      const w = 25 + rnd() * 60;
      const h = 20 + rnd() * 50;
      const year = intIn(rnd, 2008, 2026);
      const name = `${emd} ${ri} 배수설비 공사 (${year}-${String(i + 1).padStart(3, '0')})`;
      const ftr = `BA${String(i + 1).padStart(5, '0')}`;
      return {
        ftr,
        name,
        emd,
        pt: c,
        ring: rectPolygon(c, w, h),
        record: {
          공사명: name,
          '행정읍/면/동': emd,
          시공업체: pick(rnd, ['의성종합건설', '문소설비', '안계건설', '금성환경', '봉양토건']),
          '면적(㎡)': Math.round(w * h),
          준공일자: `${year}-${pad2(intIn(rnd, 1, 12))}-${pad2(intIn(rnd, 1, 28))}`,
          비고: rnd() < 0.2 ? '분류식화 사업' : '',
          관리번호: ftr,
        },
      };
    },
  },
  /** CCTV — 처리장·펌프장·주요 토구 감시 카메라 */
  cus_cctv_ps: {
    total: 46,
    make: (i, rnd) => {
      const atPlant = i < PLANTS.length;
      const emd = atPlant ? PLANTS[i].emd : pickEmd(rnd);
      const ftr = String(5800 + i + 1);
      const place = atPlant ? PLANTS[i].name : `${emdShort(emd)} ${pick(rnd, ['중계펌프장', '배수펌프장', '우수토구', '하천 방류구'])}`;
      return {
        ftr,
        name: `${place} CCTV`,
        emd,
        pt: atPlant ? plantPoint(i) : pointNear(emd, rnd),
        record: {
          관리번호: ftr,
          설치장소: place,
          '행정읍/면/동': emd,
          카메라형식: pick(rnd, ['고정형', 'PTZ(회전형)', '열화상']),
          통신방식: pick(rnd, ['광케이블', 'LTE', '무선']),
          설치일자: ymd(rnd, 2012, 2025),
          상태: rnd() < 0.9 ? '정상' : '점검필요',
          관리기관: MGR,
        },
      };
    },
  },

  /** 하수맨홀 — 계통(오수·우수·합류·차집)은 연결 관 기준 */
  swl_manh_ps: {
    total: 13353,
    make: (i, rnd) => {
      const emd = pickEmd(rnd);
      const ftr = String(100000 + i + 1);
      const top = fmtNum(40 + rnd() * 155, 2);
      const depth = fmtNum(0.9 + rnd() * 3.3, 2);
      const v = rnd();
      return {
        ftr,
        name: `맨홀 ${ftr}`,
        emd,
        pt: pointNear(emd, rnd, emd === '의성읍' ? 1200 : 800),
        record: {
          관리번호: ftr,
          '행정읍/면/동': emd,
          맨홀종류: pick(rnd, ['1호', '1호', '1호', '소형(조립식)', '특수', '2호', '4호']),
          계통: v < 0.55 ? '오수' : v < 0.85 ? '우수' : v < 0.95 ? '합류' : '차집',
          '지반고(m)': top,
          '관저고(m)': fmtNum(top - depth, 2),
          '깊이(m)': depth,
          뚜껑재질: pick(rnd, ['주철', '주철', '덕타일주철', '콘크리트']),
          설치일자: ymd(rnd, 1990, 2025),
          상태: rnd() < 0.9 ? '양호' : pick(rnd, ['파손', '침하', '뚜껑 소음']),
          관리기관: MGR,
        },
      };
    },
  },

  /** 물받이 — 오수받이·빗물받이 */
  swl_spot_ps: {
    total: 10217,
    make: (i, rnd) => {
      const emd = pickEmd(rnd);
      const ftr = String(300000 + i + 1);
      const rain = rnd() < 0.62;
      return {
        ftr,
        name: `${rain ? '빗물받이' : '오수받이'} ${ftr}`,
        emd,
        pt: pointNear(emd, rnd, emd === '의성읍' ? 1200 : 800),
        record: {
          관리번호: ftr,
          '행정읍/면/동': emd,
          물받이종류: rain ? '빗물받이' : '오수받이',
          계통: rain ? '우수' : '오수',
          뚜껑형식: rain ? pick(rnd, ['격자형', '측구형']) : pick(rnd, ['밀폐형', '원형']),
          '규격(mm)': rain ? pick(rnd, ['400×500', '500×600']) : pick(rnd, ['Φ300', 'Φ400']),
          설치일자: ymd(rnd, 1995, 2025),
          상태: rnd() < 0.88 ? '양호' : pick(rnd, ['막힘', '뚜껑 파손']),
          관리기관: MGR,
        },
      };
    },
  },

  /** 하수연결관 — 건물 배수설비와 본관을 잇는 관 */
  swl_conn_ls: {
    total: 3268,
    make: (i, rnd) => {
      const emd = pickEmd(rnd);
      const ftr = String(400000 + i + 1);
      return {
        ftr,
        name: `연결관 ${ftr}`,
        emd,
        pt: pointNear(emd, rnd, emd === '의성읍' ? 1200 : 800),
        record: {
          관리번호: ftr,
          '행정읍/면/동': emd,
          계통: rnd() < 0.7 ? '오수' : '우수',
          '관경(mm)': pick(rnd, [100, 150, 150, 200]),
          관재질: pick(rnd, ['염화비닐관(PVC)', '폴리에틸렌관(PE)', '흄관(HP)']),
          '연장(m)': fmtNum(3 + rnd() * 37, 1),
          설치일자: ymd(rnd, 1995, 2025),
          관리기관: MGR,
        },
      };
    },
  },

  /** 변압기 — 처리장·펌프장 수전 설비 */
  ufl_btrs_ps: {
    total: 52,
    make: (i, rnd) => {
      const atPlant = i < PLANTS.length;
      const emd = atPlant ? PLANTS[i].emd : pickEmd(rnd);
      const ftr = String(5900 + i + 1);
      const place = atPlant ? PLANTS[i].name : `${emdShort(emd)} ${pick(rnd, ['중계펌프장', '맨홀펌프장', '배수펌프장'])}`;
      return {
        ftr,
        name: `${place} 변압기`,
        emd,
        pt: atPlant ? plantPoint(i) : pointNear(emd, rnd),
        record: {
          관리번호: ftr,
          설치장소: place,
          '행정읍/면/동': emd,
          '용량(kVA)': atPlant ? pick(rnd, [300, 500, 750, 1000]) : pick(rnd, [30, 50, 75, 100]),
          형식: pick(rnd, ['몰드', '유입', '아몰퍼스']),
          설치일자: ymd(rnd, 2000, 2025),
          상태: rnd() < 0.92 ? '정상' : '점검필요',
          관리기관: MGR,
        },
      };
    },
  },
};

// 처리장 설비 26종 — 자산등록양식 행 그대로 (getter가 살아 있게 펼치지 않고 넣는다)
for (const e of SWL_EQUIP_TYPES) SPECS[swlEquipTable(e.code)] = equipSpec(e.kor);

const rowCache = new Map<string, MockRow[]>();

function tableRows(table: string): MockRow[] {
  const hit = rowCache.get(table);
  if (hit) return hit;
  const spec = SPECS[table];
  if (!spec) return [];
  const rnd = swlSeeded(hashStr(table));
  const out: MockRow[] = [];
  for (let i = 0; i < spec.total; i += 1) {
    out.push({ ogcFid: i + 1, ...spec.make(i, rnd) });
  }
  // 자산 자료가 아직 안 왔으면(처리장·설비 값이 비어 있음) 캐시하지 않는다
  if (swlAssetsSync()) rowCache.set(table, out);
  return out;
}

function geomOf(r: MockRow): GeoJSON.Geometry {
  if (r.ring) {
    return {
      type: 'Polygon',
      coordinates: [r.ring.map(([x, y]) => tm5181ToLonLat(x, y))],
    };
  }
  return { type: 'Point', coordinates: tm5181ToLonLat(r.pt[0], r.pt[1]) };
}

/** 정의 파일이 없는 이름 → 화면이 속성 키(한국어)를 칼럼명으로 사용 */
function mockFieldsTable(table: string): string {
  return `swlmock_${table}`;
}

function toServiceRow(table: string, r: MockRow): WtlFacilityRow {
  return {
    id: `${table}:${r.ogcFid}`,
    ogcFid: r.ogcFid,
    name: r.name,
    record: { ...r.record },
    geom: geomOf(r),
    tableName: table,
    fieldsTable: mockFieldsTable(table),
    fieldsTableFallback: null,
    relatedParentKey: table,
    layerKey: table,
  };
}

// ───────────────────────── 위치(WKT) 필터 ─────────────────────────

/** POLYGON / MULTIPOLYGON WKT → 링 목록 (구멍은 무시) */
function parseWktRings(wkt: string): Pt[][] {
  const rings: Pt[][] = [];
  const re = /\(\s*([-\d.eE+]+\s+[-\d.eE+]+(?:\s*,\s*[-\d.eE+]+\s+[-\d.eE+]+)+)\s*\)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(wkt))) {
    const pts = m[1].split(',').map((p) => {
      const [x, y] = p.trim().split(/\s+/).map(Number);
      return [x, y] as Pt;
    });
    if (pts.length >= 3) rings.push(pts);
  }
  return rings;
}

function inRing(pt: Pt, ring: Pt[]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > pt[1] !== yj > pt[1] && pt[0] < ((xj - xi) * (pt[1] - yi)) / (yj - yi) + xi) {
      inside = !inside;
    }
  }
  return inside;
}

// ───────────────────────── 공통 ─────────────────────────

function str(v: unknown): string {
  return v == null ? '' : String(v).trim();
}

function tableParam(params: Record<string, unknown>, key = 'table'): string {
  return str(params[key]).replace(/^.*\./, '').toLowerCase();
}

function compareValues(a: unknown, b: unknown): number {
  const an = typeof a === 'number' ? a : a == null || a === '' ? NaN : Number(a);
  const bn = typeof b === 'number' ? b : b == null || b === '' ? NaN : Number(b);
  if (Number.isFinite(an) && Number.isFinite(bn)) return an - bn;
  const as = str(a);
  const bs = str(b);
  if (!as && bs) return 1;
  if (as && !bs) return -1;
  return as.localeCompare(bs, 'ko');
}

// ───────────────────────── wtlFacilityService ─────────────────────────

function listAdminTabs(params: Record<string, unknown>) {
  const key = str(params.key);
  const tabs = ADMIN_TABS[key] ?? [];
  return { tabs: [...tabs], enabledTabs: [...tabs] };
}

/** 하수 화면에서 기본 카탈로그를 쓰는 경우 — 시설관리 탭으로 */
function listFacilityTabs() {
  const tabs = ADMIN_TABS.swlFacility;
  return { tabs: [...tabs], enabledTabs: [...tabs] };
}

function listFacilityLayerGroups(params: Record<string, unknown>): {
  options: WtlFacilityLayerGroupOption[];
} {
  const table = tableParam(params, 'tableName');
  const meta = TABLE_META[table];
  if (!meta) return { options: [] };
  return {
    options: [{ group: meta.group, tableName: table, schema: 'layer', defineTableGroup: meta.group }],
  };
}

function listFacilityRows(params: Record<string, unknown>): {
  rows: WtlFacilityRow[];
  total: number;
  table: string;
  fieldsTable: string;
  fieldsTableFallback: string | null;
} {
  const table = tableParam(params);
  const limit = Math.max(1, Math.min(Number(params.limit) || 500, 2000));
  const offset = Math.max(0, Number(params.offset) || 0);
  if (!SPECS[table]) {
    return { rows: [], total: 0, table, fieldsTable: table, fieldsTableFallback: null };
  }
  let list = tableRows(table);

  const ftrIdn = str(params.ftrIdn).toLowerCase();
  if (ftrIdn) {
    list = list.filter((r) => r.ftr.toLowerCase() === ftrIdn || r.name.toLowerCase() === ftrIdn);
  }

  const keyword = str(params.keyword).toLowerCase();
  if (keyword) {
    list = list.filter((r) => {
      if (r.name.toLowerCase().includes(keyword)) return true;
      for (const v of Object.values(r.record)) {
        if (v != null && String(v).toLowerCase().includes(keyword)) return true;
      }
      return false;
    });
  }

  const wkts = Array.isArray(params.areaWkts5181)
    ? (params.areaWkts5181 as unknown[]).map(str).filter(Boolean)
    : [];
  if (wkts.length > 0) {
    // 서버와 같이 모든 도형 안(AND)
    const areas = wkts.map(parseWktRings);
    list = list.filter((r) => areas.every((rings) => rings.some((ring) => inRing(r.pt, ring))));
  }

  const sorts = Array.isArray(params.sorts)
    ? (params.sorts as Array<{ field?: unknown; dir?: unknown }>)
        .map((s) => ({ field: str(s?.field), desc: str(s?.dir).toLowerCase() === 'desc' }))
        .filter((s) => s.field)
        .slice(0, 5)
    : [];
  if (sorts.length > 0) {
    list = [...list].sort((a, b) => {
      for (const s of sorts) {
        const c = compareValues(a.record[s.field], b.record[s.field]);
        if (c !== 0) return s.desc ? -c : c;
      }
      return a.ogcFid - b.ogcFid;
    });
  }

  const rows = list.slice(offset, offset + limit).map((r) => toServiceRow(table, r));
  return {
    rows,
    total: list.length,
    table,
    fieldsTable: mockFieldsTable(table),
    fieldsTableFallback: null,
  };
}

/** 지도 클릭 (EPSG:3857) — 최근접 1건 */
function getFacilityAtPoint(params: Record<string, unknown>): { row: WtlFacilityRow | null } {
  const table = tableParam(params);
  const x = Number(params.x);
  const y = Number(params.y);
  if (!SPECS[table] || !Number.isFinite(x) || !Number.isFinite(y)) return { row: null };
  const tol = Math.max(1, Number(params.tolerance) || 12);
  let best: MockRow | null = null;
  let bestD = Infinity;
  for (const r of tableRows(table)) {
    const [lon, lat] = tm5181ToLonLat(r.pt[0], r.pt[1]);
    const [mx, my] = lonLatTo3857(lon, lat);
    let d = Math.hypot(mx - x, my - y);
    if (r.ring) {
      // 면: 클릭점이 링 안이면 거리 0
      const ring3857 = r.ring.map(([rx, ry]) => {
        const [lo, la] = tm5181ToLonLat(rx, ry);
        return lonLatTo3857(lo, la);
      });
      if (inRing([x, y], ring3857)) d = 0;
    }
    if (d < bestD) {
      bestD = d;
      best = r;
    }
  }
  if (!best || bestD > tol) return { row: null };
  return { row: toServiceRow(table, best) };
}

// ───────────────────────── layerRowService ─────────────────────────

function listTableColumnTypes(params: Record<string, unknown>): {
  columns: Array<{ name: string; dataType: string }>;
  error?: string;
} {
  const table = tableParam(params);
  if (!table) return { columns: [], error: 'table이 필요합니다.' };
  const sample = tableRows(table)[0];
  if (!sample) return { columns: [] };
  const columns: Array<{ name: string; dataType: string }> = [{ name: 'ogc_fid', dataType: 'integer' }];
  for (const [k, v] of Object.entries(sample.record)) {
    columns.push({ name: k.toLowerCase(), dataType: typeof v === 'number' ? 'numeric' : 'text' });
  }
  columns.push({ name: 'geom', dataType: 'USER-DEFINED' });
  return { columns };
}

function okResult(): { success: boolean; error?: string } {
  return { success: true };
}

// ───────────────────────── dataHistoryService ─────────────────────────

const HISTORY_USERS: Array<[string, string]> = [
  ['swl_kim', '김하수'],
  ['swl_lee', '이정화'],
  ['swl_park', '박배수'],
  ['admin', '관리자'],
];

const historyStore = new Map<string, DataHistoryDetail>();

function findMockRow(table: string, keyValues: string[]): MockRow | null {
  const rows = tableRows(table);
  for (const kv of keyValues) {
    const n = Number(kv);
    if (Number.isInteger(n) && n >= 1 && n <= rows.length) return rows[n - 1];
    const hit = rows.find((r) => r.ftr === kv || r.name === kv);
    if (hit) return hit;
  }
  return null;
}

function historyFor(table: string, r: MockRow): DataHistoryDetail[] {
  const rnd = swlSeeded(hashStr(`${table}:${r.ogcFid}:hist`));
  const layerName = TABLE_META[table]?.kor ?? table;
  const groupName = TABLE_META[table]?.group ?? '하수';
  const count = 1 + Math.floor(rnd() * 4);
  const titleKey = Object.keys(r.record)[0];
  const keys = Object.keys(r.record).filter((k) => k !== '관리번호' && k !== titleKey);
  const out: DataHistoryDetail[] = [];
  /** 2025-01 기준 경과 월 (최대 2026-11) */
  let month = intIn(rnd, 0, 8);
  for (let i = 0; i < count; i += 1) {
    const workType: DataHistoryWorkType = i === 0 ? '추가' : rnd() < 0.85 ? '수정' : '되돌리기';
    const sourceKey = 800000 + (hashStr(`${table}:${r.ogcFid}`) % 90000) * 10 + i;
    const [userId, userName] = pick(rnd, HISTORY_USERS);
    const mm = Math.min(22, month);
    const date = `${2025 + Math.floor(mm / 12)}-${pad2((mm % 12) + 1)}-${pad2(intIn(rnd, 1, 28))} ${pad2(intIn(rnd, 8, 18))}:${pad2(intIn(rnd, 0, 59))}:${pad2(intIn(rnd, 0, 59))}`;
    month += intIn(rnd, 1, 3);
    let details: DataHistoryDetailAttr[];
    if (workType === '추가') {
      details = Object.entries(r.record).map(([k, v]) => ({ name: k, value: str(v), colName: k }));
    } else {
      const picked = new Set<string>();
      const n = 1 + Math.floor(rnd() * 2);
      while (picked.size < Math.min(n, keys.length)) picked.add(pick(rnd, keys));
      details = [...picked].map((k, j) => {
        const after = r.record[k];
        const before =
          typeof after === 'number' ? fmtNum(after * (0.8 + rnd() * 0.15), 2) : '미입력';
        return {
          name: k,
          before: str(before),
          after: str(after),
          colName: k,
          ddKey: sourceKey * 10 + j,
          canRevert: workType === '수정',
        };
      });
    }
    const item: DataHistoryDetail = {
      id: `dl-${sourceKey}`,
      source: '지도',
      sourceKey,
      date,
      userId,
      userName,
      category: groupName === '배수설비' ? '배수설비' : '시설관리',
      groupName,
      layerName,
      keyField: 'ogc_fid',
      keyValue: String(r.ogcFid),
      workType,
      canDetail: true,
      batchKey: null,
      canRevertAll: workType === '수정',
      details,
    };
    historyStore.set(item.id, item);
    out.push(item);
  }
  return out.reverse();
}

function stripDetails(d: DataHistoryDetail): DataHistoryListItem {
  const { details: _details, ...rest } = d;
  void _details;
  return rest;
}

function getDataHistoryList(params: Record<string, unknown>): {
  success: boolean;
  data: DataHistoryListItem[];
  total: number;
  error?: string;
} {
  const page = Math.max(1, Number(params.page) || 1);
  const limit = Math.min(100, Math.max(1, Number(params.limit) || 20));
  const table = tableParam(params, 'tableName');
  const keyValues = (Array.isArray(params.keyValue) ? params.keyValue : [params.keyValue])
    .map(str)
    .filter(Boolean);

  let items: DataHistoryDetail[] = [];
  if (table) {
    const r = SPECS[table] ? findMockRow(table, keyValues) : null;
    if (r) items = historyFor(table, r);
  } else {
    // 이력 관리 전체 목록 — 테이블마다 앞쪽 몇 건
    for (const t of Object.keys(SPECS)) {
      const rows = tableRows(t);
      for (const r of rows.slice(0, 3)) items.push(...historyFor(t, r));
    }
    items.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
  }

  const workType = str(params.workType);
  const exclude = Array.isArray(params.excludeWorkTypes)
    ? (params.excludeWorkTypes as unknown[]).map(str).filter(Boolean)
    : [];
  if (workType && workType !== '전체') items = items.filter((d) => d.workType === workType);
  else if (exclude.length > 0) items = items.filter((d) => !exclude.includes(d.workType));
  const keyword = str(params.keyword).toLowerCase();
  if (keyword) {
    items = items.filter((d) =>
      [d.layerName, d.userName, d.userId, d.keyValue, d.workType].some((s) => s.toLowerCase().includes(keyword))
    );
  }
  const start = str(params.startDate);
  const end = str(params.endDate);
  if (start) items = items.filter((d) => d.date.slice(0, 10) >= start.slice(0, 10));
  if (end) items = items.filter((d) => d.date.slice(0, 10) <= end.slice(0, 10));

  const total = items.length;
  const data = items.slice((page - 1) * limit, page * limit).map(stripDetails);
  return { success: true, data, total };
}

function getDataHistoryDetail(params: Record<string, unknown>): {
  success: boolean;
  data?: DataHistoryDetail;
  error?: string;
} {
  let id = str(params.id);
  if (!id && params.sourceKey != null) id = `dl-${str(params.sourceKey)}`;
  if (!/^dl-\d+$/i.test(id)) return { success: false, error: 'id(dl-{키}) 또는 sourceKey가 필요합니다.' };
  const hit = historyStore.get(id);
  if (!hit) return { success: false, error: '이력을 찾을 수 없습니다.' };
  return { success: true, data: hit };
}

function revertDataHistoryRow(params: Record<string, unknown>): {
  success: boolean;
  code?: 'not_found' | 'not_revertable' | 'target_deleted' | 'update_failed';
  dlKey?: number;
  revertedCount?: number;
  error?: string;
} {
  const id = str(params.id) || (params.sourceKey != null ? `dl-${str(params.sourceKey)}` : '');
  const m = id.match(/^dl-(\d+)$/i);
  if (!m) return { success: false, code: 'not_found', error: 'id(dl-{키}) 또는 sourceKey가 필요합니다.' };
  const hit = historyStore.get(id);
  const revertedCount = hit ? hit.details.filter((d) => d.canRevert).length : 0;
  return { success: true, dlKey: Number(m[1]), revertedCount };
}

// ───────────────────────── safedataHistoryService ─────────────────────────

const CARD_CONTENTS: Record<string, string[]> = {
  swl_dran_ps: [
    '정기점검 — 송풍기 진동·온도 정상',
    '방류수 수질 TMS 교정 완료',
    '유입펌프 2호기 임펠러 교체',
    '슬러지 탈수기 벨트 교체',
    '수변전설비 법정 점검',
    '이차침전지 수집기 체인 보수',
  ],
  swl_pump_ps: [
    '정기점검 — 펌프 가동 상태 양호',
    '수중펌프 1호기 케이블 교체',
    '바스켓 스크린 협잡물 제거',
    '수위계 오작동 점검·재설정',
    '제어반 차단기 교체',
    '악취 민원 현장 확인',
  ],
};
CARD_CONTENTS.swl_manh_ps = [
  '정기점검 — 뚜껑·사다리 상태 양호',
  '준설 — 토사 0.4㎥ 제거',
  'CCTV 조사 — 상태등급 B, 이음부 미세 균열',
  '뚜껑 소음 민원 — 패킹 교체',
  '침하 보수 — 주변 포장 재시공',
];
CARD_CONTENTS.swl_spot_ps = ['정기점검 — 이상 없음', '막힘 — 고압 세척', '뚜껑 교체', '오접 점검 — 우수 유입 없음'];
CARD_CONTENTS.swl_conn_ls = ['CCTV 조사 — 연결부 양호', '막힘 — 흡입 준설', '오접 확인 — 우수 연결 시정 요청'];
const CARD_DEFAULT = ['정기점검 — 이상 없음', '내부 퇴적물 준설', '뚜껑 파손 보수', '현장 사진 갱신'];
const CARD_AGENCIES = ['(주)의성환경', '문소설비', '경북환경기술', '안계건설', '의성군 환경사업소'];

function listByFacility(params: Record<string, unknown>): {
  success: boolean;
  data: SafedataHistoryItem[];
  error?: string;
} {
  const hisGubun = str(params.hisGubun).toLowerCase();
  const ftrIdn = str(params.ftrIdn);
  if (!hisGubun || !ftrIdn) return { success: false, data: [], error: 'hisGubun과 ftrIdn이 필요합니다.' };
  const rnd = swlSeeded(hashStr(`${hisGubun}:${ftrIdn}:card`));
  const pool = CARD_CONTENTS[hisGubun] ?? CARD_DEFAULT;
  const n = Math.min(pool.length, 2 + Math.floor(rnd() * 3));
  const order = pool.map((_, i) => i).sort(() => rnd() - 0.5);
  const data: SafedataHistoryItem[] = [];
  for (let i = 0; i < n; i += 1) {
    data.push({
      id: 700000 + (hashStr(`${hisGubun}:${ftrIdn}`) % 9000) * 10 + i,
      author: pick(rnd, HISTORY_USERS)[1],
      createdAt: ymd(rnd, 2023, 2026),
      content: pool[order[i]],
      agency: pick(rnd, CARD_AGENCIES),
      extra: null,
    });
  }
  data.sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
  const search = str(params.search).toLowerCase();
  return {
    success: true,
    data: search
      ? data.filter((d) => [d.author, d.content, d.agency].some((s) => s.toLowerCase().includes(search)))
      : data,
  };
}

/** 다른 목업(민원 등)이 쓰는 위치 도우미 — 읍면 둘레 임의 점(경위도) */
export function swlMockLonLat(emd: string, rnd: () => number): Pt {
  const p = pointNear(emd, rnd);
  return tm5181ToLonLat(p[0], p[1]);
}
export const swlMockLonLatTo3857 = lonLatTo3857;

// ───────────────────────── 공사대장 '배수설비' 탭 (상수 수용가 자리) ─────────────────────────

function pointInRing(p: Pt, ring: Pt[]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if (yi > p[1] !== yj > p[1] && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi || 1e-12) + xi) inside = !inside;
  }
  return inside;
}

/** 공사 구간(경위도 링) 안 건물 배수설비 — 상수 수용가 행 모양으로 */
export function listBssbCustomersInRings(rings: Pt[][]): Array<{
  id: string;
  name: string;
  address: string;
  meterNo: string;
  point: Pt;
}> {
  const out: Array<{ id: string; name: string; address: string; meterNo: string; point: Pt }> = [];
  const valid = rings.filter((r) => Array.isArray(r) && r.length >= 3);
  if (valid.length === 0) return out;
  for (const row of tableRows('swl_bssb_ps')) {
    const ll = tm5181ToLonLat(row.pt[0], row.pt[1]);
    if (!valid.some((r) => pointInRing(ll, r))) continue;
    out.push({
      id: row.ftr,
      name: str(row.record['소유자']),
      address: str(row.record['지번주소']).replace('경상북도 의성군 ', ''),
      meterNo: row.ftr,
      point: ll,
    });
    if (out.length >= 500) break;
  }
  return out;
}

// ───────────────────────── 등록 ─────────────────────────

export const swlFacilityMockHandlers: Record<string, SwlMockHandler> = {
  'wtlFacilityService.listAdminTabs': (p) => listAdminTabs(p),
  'wtlFacilityService.listFacilityTabs': () => listFacilityTabs(),
  'wtlFacilityService.listEquipmentTabs': () => listAdminTabs({ key: 'swlEquipment' }),
  'wtlFacilityService.listFacilityLayerGroups': (p) => listFacilityLayerGroups(p),
  'wtlFacilityService.listFacilityRows': (p) => listFacilityRows(p),
  'wtlFacilityService.getFacilityAtPoint': (p) => getFacilityAtPoint(p),
  'wtlFacilityService.listFacilitySources': (p) => {
    const kor = str(p.korName);
    const sources = Object.entries(TABLE_META)
      .filter(([, m]) => m.kor === kor)
      .map(([tableName, m]) => ({ group: m.group, tableName, schema: 'layer', korName: kor }));
    return { sources };
  },

  'layerRowService.listTableColumnTypes': (p) => listTableColumnTypes(p),
  'layerRowService.updateTableRowByKey': () => okResult(),
  'layerRowService.deleteTableRowByKey': () => okResult(),
  'layerRowService.listJijukParcelsByGeomWkt5181': () => ({ parcels: [] }),

  'dataHistoryService.getDataHistoryList': (p) => getDataHistoryList(p),
  'dataHistoryService.getDataHistoryDetail': (p) => getDataHistoryDetail(p),
  'dataHistoryService.revertDataHistoryRow': (p) => revertDataHistoryRow(p),

  'safedataHistoryService.listByFacility': (p) => listByFacility(p),
};
