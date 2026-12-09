/**
 * 하수행정 시안 — 민원관리(complaintCommon) 목업. 상수 민원 화면(waterAdminComplaintService)과 같은 응답 모양.
 * 하수 민원 유형: 역류·막힘, 악취, 맨홀 소음·파손, 침수, 물받이 막힘, 배수설비 문의.
 */
import type { SwlMockHandler } from './types';
import { SWL_MOCK_EMDS, swlSeeded } from './types';
import { swlMockLonLat, swlMockLonLatTo3857 } from './facilityMock';

const TABLE = 'complaint_swl';

const TYPES: Array<[string, string, string]> = [
  ['역류·막힘', '하수 역류', '화장실 물이 안 내려가고 마당 맨홀에서 물이 넘칩니다.'],
  ['악취', '하수 악취', '비 온 뒤 길가 맨홀에서 냄새가 심합니다.'],
  ['맨홀 소음·파손', '맨홀 뚜껑', '차가 지나갈 때마다 맨홀 뚜껑이 덜컹거립니다.'],
  ['침수', '도로 침수', '비만 오면 골목 빗물받이 쪽으로 물이 고입니다.'],
  ['물받이 막힘', '빗물받이', '빗물받이에 낙엽·토사가 쌓여 물이 안 빠집니다.'],
  ['배수설비 문의', '배수설비', '건물 신축 배수설비 설치신고 절차를 묻습니다.'],
];
const STATES = ['접수', '처리중', '완료', '완료', '완료'];
const SURNAMES = ['김', '이', '박', '최', '정', '권', '장', '윤'];
const ROADS = ['의성로', '군청길', '문소로', '남대천로', '안계길', '금성로', '도리원길', '비안로'];

type Row = {
  compKey: number;
  compDate: string;
  compCu: string;
  compCt: string;
  compCg: string;
  compAdr: string;
  compName: string;
  compTel: string;
  compContent: string;
  compCat: string;
  compStat: string;
  compExtra: null;
  latestState: string;
  resultText: string | null;
  lonLat: [number, number];
  tableName: string;
};

let cache: Row[] | null = null;

function rows(): Row[] {
  if (cache) return cache;
  const rnd = swlSeeded(4038);
  const out: Row[] = [];
  for (let i = 0; i < 86; i += 1) {
    const [cat, stat, content] = TYPES[Math.floor(rnd() * TYPES.length)];
    const emd = SWL_MOCK_EMDS[Math.floor(rnd() * SWL_MOCK_EMDS.length)];
    const y = rnd() < 0.7 ? 2026 : 2025;
    const date = `${y}-${String(1 + Math.floor(rnd() * 12)).padStart(2, '0')}-${String(1 + Math.floor(rnd() * 28)).padStart(2, '0')}`;
    const state = STATES[Math.floor(rnd() * STATES.length)];
    out.push({
      compKey: 1000 + i,
      compDate: date,
      compCu: rnd() < 0.6 ? '전화' : rnd() < 0.5 ? '방문' : '국민신문고',
      compCt: '하수',
      compCg: cat,
      compAdr: `경상북도 의성군 ${emd} ${ROADS[Math.floor(rnd() * ROADS.length)]} ${1 + Math.floor(rnd() * 300)}`,
      compName: `${SURNAMES[Math.floor(rnd() * SURNAMES.length)]}○○`,
      compTel: `010-${String(1000 + Math.floor(rnd() * 9000))}-****`,
      compContent: content,
      compCat: cat,
      compStat: stat,
      compExtra: null,
      latestState: state,
      resultText: state === '완료' ? pickResult(cat) : null,
      lonLat: swlMockLonLat(emd, rnd),
      tableName: TABLE,
    });
  }
  out.sort((a, b) => (a.compDate < b.compDate ? 1 : a.compDate > b.compDate ? -1 : b.compKey - a.compKey));
  cache = out;
  return out;
}

function pickResult(cat: string): string {
  if (cat === '역류·막힘') return '고압 세척으로 막힘 해소';
  if (cat === '악취') return '맨홀 악취 차단 장치 설치';
  if (cat === '맨홀 소음·파손') return '뚜껑 패킹 교체';
  if (cat === '침수') return '빗물받이 준설';
  if (cat === '물받이 막힘') return '물받이 청소';
  return '설치신고 절차 안내';
}

function extentOf(r: Row): [number, number, number, number] {
  const [x, y] = swlMockLonLatTo3857(r.lonLat[0], r.lonLat[1]);
  return [x - 30, y - 30, x + 30, y + 30];
}

function toApi(r: Row) {
  const { lonLat, ...rest } = r;
  return {
    ...rest,
    extent3857: extentOf(r),
    geomGeoJson4326: { type: 'Point', coordinates: lonLat },
  };
}

function filtered(params: Record<string, unknown>): Row[] {
  const state = String(params.state ?? '').trim();
  const q = String(params.q ?? '').trim().toLowerCase();
  const from = String(params.dateFrom ?? '').slice(0, 10);
  const to = String(params.dateTo ?? '').slice(0, 10);
  return rows().filter((r) => {
    if (state && state !== '전체' && r.latestState !== state) return false;
    if (from && r.compDate < from) return false;
    if (to && r.compDate > to) return false;
    if (q && ![r.compAdr, r.compName, r.compContent, r.compCat].some((s) => s.toLowerCase().includes(q))) return false;
    return true;
  });
}

function wrap<T>(data: T) {
  return { success: true, data };
}

export const swlComplaintMockHandlers: Record<string, SwlMockHandler> = {
  'waterAdminComplaintService.listAvailableComplaintTables': () =>
    wrap({ tables: [{ tableName: TABLE, label: '하수민원', category: '하수' }] }),
  'waterAdminComplaintService.listCombined': (p) => {
    const list = filtered(p);
    const limit = Math.max(1, Math.min(Number(p.limit) || 20, 200));
    const offset = Math.max(0, Number(p.offset) || 0);
    return wrap({ rows: list.slice(offset, offset + limit).map(toApi), total: list.length });
  },
  'waterAdminComplaintService.findCombinedRank': (p) => {
    const key = Number(p.compKey);
    return wrap({ index: filtered(p).findIndex((r) => r.compKey === key) });
  },
  'waterAdminComplaintService.getCombinedLayerExtent3857': () => {
    const xs = rows().map(extentOf);
    return wrap({
      extent3857: [
        Math.min(...xs.map((e) => e[0])),
        Math.min(...xs.map((e) => e[1])),
        Math.max(...xs.map((e) => e[2])),
        Math.max(...xs.map((e) => e[3])),
      ],
    });
  },
  'waterAdminComplaintService.getLayerExtent3857': () =>
    swlComplaintMockHandlers['waterAdminComplaintService.getCombinedLayerExtent3857']({}, {}),
  'waterAdminComplaintService.get': (p) => {
    const hit = rows().find((r) => r.compKey === Number(p.compKey));
    return wrap(hit ? { ...toApi(hit), details: [] } : null);
  },
  'waterAdminComplaintService.getFieldDetail': () => wrap(null),
  'waterAdminComplaintService.listCompdTemp': (p) => {
    const hit = rows().find((r) => r.compKey === Number(p.compKey));
    if (!hit) return wrap([]);
    const list = [{ compdKey: hit.compKey * 10 + 1, compKey: hit.compKey, state: '접수', content: '민원 접수', createdAt: hit.compDate }];
    if (hit.latestState !== '접수') list.push({ compdKey: hit.compKey * 10 + 2, compKey: hit.compKey, state: '처리중', content: '현장 확인', createdAt: hit.compDate });
    if (hit.latestState === '완료') list.push({ compdKey: hit.compKey * 10 + 3, compKey: hit.compKey, state: '완료', content: hit.resultText ?? '처리 완료', createdAt: hit.compDate });
    return wrap(list);
  },
};
