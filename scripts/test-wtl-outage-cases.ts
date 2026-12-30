/**
 * 단수구역 분석 — 제수변별 단수 계량기 판정 회귀 검사(실제 DB 조회, 읽기만 함).
 * 실행: npm run test:wtl-outage                  (기본 water_yy)
 *       WTL_OUTAGE_PROJECT=water_us npm run test:wtl-outage
 * 새 경우를 고칠 때 CASES에 경우를 추가하고, 기존 경우가 모두 통과하는지 확인한다.
 * include: 반드시 단수 수용가로 잡혀야 하는 계량기(wtl_meta_ps ogc_fid)
 * exclude: 수용가로 잡히면 안 되고, 단수 면(붉은 면) 안에도 들어가면 안 되는 계량기
 */
import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { loadProjectEnv } from './load-project-env';

type OutageCase = {
  project: string;
  gateIds: string[];
  note: string;
  include?: number[];
  exclude?: number[];
};

const CASES: OutageCase[] = [
  {
    project: 'water_yy',
    gateIds: ['gate-1759'],
    note: 'pip_idn이 먼 관(약 1.7km)을 가리켜도 단수 급수관 끝 계량기는 잡힘',
    include: [2274, 2275, 2276],
  },
  {
    project: 'water_yy',
    gateIds: ['gate-1726'],
    note:
      '단수 급수관 끝 계량기는 잡고, 잠그기 전 배수관에 붙은 급수관(5743) 끝 계량기 2265(28010000300)는 제외. ' +
      '단수 계량기 2266이 2265가 있는 큰 건물군 경계 5m 안에 있어도 그 건물군은 면에 넣지 않음',
    include: [2266, 2267, 2268, 2270, 2271, 2272, 2273],
    exclude: [2265],
  },
];

const project = (process.env.WTL_OUTAGE_PROJECT ?? 'water_yy').trim();
const section = (process.env.WTL_OUTAGE_ENV ?? 'dev').trim();
loadProjectEnv(project, section);
process.env.GGNR_PROJECT = project;
process.env.GGNR_ENV = section;

after(() => {
  // DB 풀이 열려 있으면 프로세스가 끝나지 않음
  setTimeout(() => process.exit(process.exitCode ?? 0), 0).unref();
});

type Ring = [number, number][];

function inRing(pt: [number, number], ring: Ring): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i]!;
    const [xj, yj] = ring[j]!;
    if (yi > pt[1] !== yj > pt[1] && pt[0] < ((xj - xi) * (pt[1] - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** 구멍을 뺀 다각형 안인지 */
function inPolygons(pt: [number, number], polys: Ring[][]): boolean {
  return polys.some((p) => p.length > 0 && inRing(pt, p[0]!) && !p.slice(1).some((h) => inRing(pt, h)));
}

async function meterPoints(fids: number[]): Promise<Map<number, [number, number]>> {
  const out = new Map<number, [number, number]>();
  if (fids.length === 0) return out;
  const { default: db } = await import('../src/database/db');
  const { sql } = await import('drizzle-orm');
  const res = await db.execute(
    sql.raw(
      `SELECT ogc_fid AS id,
              ST_X(ST_Centroid(ST_Transform(geom, 4326))) AS lon,
              ST_Y(ST_Centroid(ST_Transform(geom, 4326))) AS lat
       FROM layer.wtl_meta_ps WHERE ogc_fid IN (${fids.map(Number).join(',')})`
    )
  );
  for (const r of (res.rows ?? []) as { id: unknown; lon: unknown; lat: unknown }[]) {
    out.set(Number(r.id), [Number(r.lon), Number(r.lat)]);
  }
  return out;
}

for (const c of CASES.filter((x) => x.project === project)) {
  test(`${c.gateIds.join(',')} — ${c.note}`, async () => {
    const { analyzeWtlOutage } = await import('../src/service/wtlOutageService');
    const r = await analyzeWtlOutage({ gateIds: c.gateIds, ignoreCaseRule: true });
    assert.ok(r.result, `분석 실패: ${r.error ?? '결과 없음'}`);
    const got = new Set(r.result.customers.map((x) => x.ogcFid).filter((x): x is number => x != null));
    const list = [...got].sort((a, b) => a - b).join(',');
    const missing = (c.include ?? []).filter((f) => !got.has(f));
    const extra = (c.exclude ?? []).filter((f) => got.has(f));
    assert.deepEqual(missing, [], `빠진 계량기 ${missing.join(',')} (잡힌 계량기: ${list})`);
    assert.deepEqual(extra, [], `잡히면 안 되는 계량기 ${extra.join(',')} (잡힌 계량기: ${list})`);

    const pts = await meterPoints(c.exclude ?? []);
    const covered = (c.exclude ?? []).filter((f) => {
      const p = pts.get(f);
      return p != null && inPolygons(p, r.result!.polygons as Ring[][]);
    });
    assert.deepEqual(covered, [], `단수 면 안에 들어간 급수 중 계량기 ${covered.join(',')}`);
  });
}
