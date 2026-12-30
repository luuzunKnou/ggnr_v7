/**
 * 나의지도 주소 → 필지 도형 매칭 (서버 전용).
 * myMapService(업로드·미리보기)와 진단 스크립트(testdata/myMap/diagnose.ts)가 같이 쓴다.
 * 서비스 모듈이 아니므로 공용 API 라우트로 직접 호출되지 않는다.
 *
 * 성능: 읍면·리 이름·코드를 메모리에 캐시해 PNU 를 DB 없이 만들고,
 * 여러 행의 필지 도형을 `pnu = ANY(...)` 한 번(덩어리 단위)으로 조회한다.
 * (jijuk.pnu 인덱스가 없어도 테이블을 한 번만 훑는다)
 */
import { pool } from '@/database/db';
import {
  buildPnu19,
  parseAddressForPnu,
  riNameLookupCandidates,
  toBeopjeongRiName,
} from '@/lib/excelUploadAddressNormalize';
import { isAmbiguousJibunAddress, looksLikeRoadAddress } from '@/lib/addressBatchNormalize';
export { looksLikeRoadAddress };
import { getJijukGeomByPnu, getPnuFromAddress } from '@/service/excelUploadService';

/** 행당 시도할 후보 주소 최대 개수 */
const MAX_CANDIDATES = 5;
/** 도로명 주소를 VWorld 에 동시에 조회하는 수 */
const ROAD_LOOKUP_CONCURRENCY = 6;
/** 한 번의 필지 조회에 넣는 PNU 개수 */
const PNU_QUERY_CHUNK = 2000;

/**
 * 주소 → 필지 도형 실패 사유.
 * empty: 주소 없음 · no_jibun: 지번 없음 · parse: 읍면·리를 찾지 못함
 * ambiguous_ri: 같은 이름의 리가 여러 읍면에 있음(읍면 없이 리만 적힘) · no_parcel: 해당 지번 필지 없음
 * ambiguous_jibun: 부번 구분이 모호한 지번 («180~1», «9 2») — 추정하지 않는다
 */
export type MyMapAddrFailReason =
  | 'empty'
  | 'no_jibun'
  | 'parse'
  | 'ambiguous_ri'
  | 'ambiguous_jibun'
  | 'road_address'
  | 'no_parcel';
const ADDR_FAIL_PRIORITY: MyMapAddrFailReason[] = [
  'ambiguous_jibun',
  'no_parcel',
  'ambiguous_ri',
  'road_address',
  'parse',
  'no_jibun',
  'empty',
];

/** 도로명 주소 조회기: 이 시스템 시군 안의 필지 번호(PNU) 목록(없으면 []), 조회 불가면 null */
export type RoadLookup = (address: string) => Promise<string[] | null>;

export type MyMapAddrResolveResult = { wkt: string | null; reason: MyMapAddrFailReason | null; pnu: string | null };

type AdminEmd = {
  name: string;
  /** 법정동 코드 앞 8자리 */
  code8: string;
  ris: Array<{ name: string; code10: string }>;
  riNames: string[];
};
let adminCache: AdminEmd[] | null = null;
/** 이 시스템의 읍면동·리 이름과 코드 (public_layer.emd·ri) */
async function loadAdmin(): Promise<AdminEmd[]> {
  if (adminCache) return adminCache;
  try {
    const [emdRes, riRes] = await Promise.all([
      pool.query(`SELECT emd_cd, emd_nm FROM public_layer.emd`),
      pool.query(`SELECT ri_cd, ri_nm FROM public_layer.ri`),
    ]);
    const ris = (riRes.rows as Array<{ ri_cd?: string; ri_nm?: string }>)
      .map((r) => ({ code10: String(r.ri_cd ?? '').trim(), name: String(r.ri_nm ?? '').trim() }))
      .filter((r) => r.code10 && r.name);
    adminCache = (emdRes.rows as Array<{ emd_cd?: string; emd_nm?: string }>)
      .map((e) => {
        const code8 = String(e.emd_cd ?? '').replace(/\D/g, '').slice(0, 8);
        const mine = ris.filter((r) => r.code10.startsWith(code8));
        return { name: String(e.emd_nm ?? '').trim(), code8, ris: mine, riNames: mine.map((r) => r.name) };
      })
      .filter((e) => e.name && e.code8.length === 8);
  } catch {
    adminCache = [];
  }
  return adminCache;
}
const emdStem = (name: string) => name.replace(/(읍|면|동)$/u, '');

/**
 * 표준 파서 기준 PNU (DB 조회 없이 캐시로). excelUploadService.resolvePnuFromParsedParts 와 같은 규칙:
 * 읍면동 이름 → 코드, 리(원명 → 법정리명) → 코드, 동·가는 리코드 00.
 */
function strictPnu(address: string, emds: AdminEmd[]): string | null {
  const parsed = parseAddressForPnu(address);
  if (!parsed) return null;
  const emd = emds.find((e) => e.name === parsed.emdName);
  if (!emd) return null;
  let riCd: string | null = null;
  if (parsed.riName.trim()) {
    for (const cand of riNameLookupCandidates(parsed.riName)) {
      const hit = emd.ris.find((r) => r.name === cand);
      if (hit) {
        riCd = hit.code10;
        break;
      }
    }
  }
  if (!riCd && /(?:동|가)$/u.test(parsed.emdName)) riCd = `${emd.code8}00`;
  if (!riCd) return null;
  return buildPnu19(riCd, parsed);
}

/** getJijukGeomByPnu 와 같은 후보: 19자리면 대장구분(일반↔산)을 바꾼 것도 시도 */
function pnuVariants(pnu: string): string[] {
  const d = String(pnu ?? '').replace(/\D/g, '');
  if (d.length === 19) return [d, `${d.slice(0, 10)}${d[10] === '1' ? '2' : '1'}${d.slice(11)}`];
  if (d.length === 18) return [`${d.slice(0, 10)}1${d.slice(10)}`, `${d.slice(0, 10)}2${d.slice(10)}`];
  return d ? [d] : [];
}

/**
 * 표준 파서가 읽지 못한 주소를 이 시스템의 읍면·리 이름으로 다시 쓴다.
 * - 읍면 없이 리만 있으면, 그 리가 있는 읍면이 하나일 때만 채운다 (여러 개면 ambiguous_ri)
 * - 읍면 약칭(«단촌» → 단촌면), 리 약칭(«후평» → 후평리), 행정리(«도동2리» → 도동리)
 * - 시도·시군·시설명·도로명 등 모르는 낱말은 무시하고 읍면·리·지번만 남긴다
 */
function looseRewriteAddress(
  addr: string,
  emds: AdminEmd[]
): { address: string | null; reason: MyMapAddrFailReason | null } {
  const tokens = String(addr ?? '').split(/\s+/).filter(Boolean);
  const jibunTok = tokens.map((t) => /^산?\d+(?:-\d+)?/u.exec(t)?.[0]).find(Boolean);
  if (!jibunTok) return { address: null, reason: 'no_jibun' };
  if (emds.length === 0) return { address: null, reason: 'parse' };
  const words = tokens.filter((t) => !/^산?\d/u.test(t));
  // 리 후보 전부: «…리»(행정리 → 법정리) 와 리 약칭(«교안» → 교안리). «…리» 를 약칭보다 앞에 둔다
  type RiCand = { ri: string; wordIdx: number; explicit: boolean };
  const riCands: RiCand[] = [];
  words.forEach((t, wordIdx) => {
    if (/리$/u.test(t)) {
      const legal = toBeopjeongRiName(t);
      if (emds.some((e) => e.riNames.includes(legal))) riCands.push({ ri: legal, wordIdx, explicit: true });
      // «중리» 처럼 리 이름(중리리)에서 끝의 «리» 를 뗀 약칭이 «…리» 로 끝나는 경우
      else if (t.length >= 2 && emds.some((e) => e.riNames.includes(`${t}리`))) {
        riCands.push({ ri: `${t}리`, wordIdx, explicit: false });
      }
    } else if (t.length >= 2 && emds.some((e) => e.riNames.includes(`${t}리`))) {
      riCands.push({ ri: `${t}리`, wordIdx, explicit: false });
    }
  });
  if (riCands.length === 0) return { address: null, reason: 'parse' };
  riCands.sort((a, b) => Number(b.explicit) - Number(a.explicit));
  /** 리 낱말을 뺀 다른 낱말이 이 읍면을 가리키는지 (정식명·약칭·«의성사곡면» 처럼 앞에 글자가 붙은 경우) */
  const emdNamedBy = (e: { name: string }, exceptIdx: number) =>
    words.some(
      (t, i) => i !== exceptIdx && (t === e.name || t === emdStem(e.name) || (t.length > e.name.length && t.endsWith(e.name)))
    );
  // 1) 읍면 낱말과 짝이 맞는 (읍면, 리)
  const pairs = new Map<string, { emd: string; ri: string; explicit: boolean }>();
  for (const c of riCands) {
    for (const e of emds) {
      if (e.riNames.includes(c.ri) && emdNamedBy(e, c.wordIdx)) {
        pairs.set(`${e.name}|${c.ri}`, { emd: e.name, ri: c.ri, explicit: c.explicit });
      }
    }
  }
  const pairList = [...pairs.values()];
  const explicitPairs = pairList.filter((p) => p.explicit);
  const chosen = pairList.length === 1 ? pairList[0] : explicitPairs.length === 1 ? explicitPairs[0] : null;
  if (chosen) return { address: `${chosen.emd} ${chosen.ri} ${jibunTok}`, reason: null };
  if (pairList.length > 1) return { address: null, reason: 'ambiguous_ri' };
  // 2) 읍면 낱말이 없으면: 첫 리 후보가 한 읍면에만 있을 때만
  const first = riCands[0]!;
  const withRi = emds.filter((e) => e.riNames.includes(first.ri));
  if (withRi.length !== 1) return { address: null, reason: 'ambiguous_ri' };
  return { address: `${withRi[0]!.name} ${first.ri} ${jibunTok}`, reason: null };
}

/**
 * 여러 행의 후보 주소를 한꺼번에 필지 면(5181 WKT)으로 바꾼다.
 * 행마다 후보를 차례로(표준 파서 → 읍면·리 보정) 시도해 처음 찾은 필지를 쓴다.
 * @param simplifyMeters 미리보기용 단순화 허용 오차(m). 없으면 원본 도형
 * @param withGeom 행 번호 → 도형까지 받을지. false 인 행은 필지가 있는지만 확인하고 wkt 는 null (pnu 로 성공 판단)
 */
export async function resolveAddressGeomsBatch(
  rows: string[][],
  opts: {
    simplifyMeters?: number;
    withGeom?: (rowIndex: number) => boolean;
    /** 지번이 없는 도로명 주소를 지번 주소로 바꾸는 조회기 (없으면 도로명 주소는 실패 처리) */
    roadLookup?: RoadLookup;
    /** 한 번에 조회할 도로명 주소 최대 수 (넘는 주소는 조회하지 않고 도로명 주소 실패로 둔다) */
    roadLookupMax?: number;
  } = {}
): Promise<MyMapAddrResolveResult[]> {
  const emds = await loadAdmin();
  const wantGeom = opts.withGeom ?? (() => true);
  // 읍면·리 테이블을 못 읽는 시스템 — 예전 방식(행마다 DB 조회)으로
  if (emds.length === 0) {
    const out: MyMapAddrResolveResult[] = [];
    for (const [i, r] of rows.entries()) {
      const one = await resolveAddressGeomPerRow(r);
      out.push(wantGeom(i) ? one : { ...one, wkt: null });
    }
    return out;
  }

  // 1) 행마다 시도할 PNU 목록 (DB 조회 없음)
  /** 후보 주소 하나를 PNU 시도 목록·실패 사유에 더한다 */
  const addCandidate = (cand: string, attempts: string[], reasons: MyMapAddrFailReason[]) => {
    const p = strictPnu(cand, emds);
    if (p && !attempts.includes(p)) attempts.push(p);
    const loose = looseRewriteAddress(cand, emds);
    if (loose.address && loose.address !== cand) {
      const p2 = strictPnu(loose.address, emds);
      if (p2) {
        if (!attempts.includes(p2)) attempts.push(p2);
      } else {
        reasons.push('parse');
      }
    } else if (loose.reason && !p) {
      reasons.push(loose.reason);
    }
  };
  /** 행마다 (PNU 시도 목록, 실패 사유, 지번을 못 읽은 도로명 주소 후보) */
  const plans = rows.map((cands) => {
    const list = (cands ?? []).map((a) => String(a ?? '').trim()).filter(Boolean).slice(0, MAX_CANDIDATES);
    const attempts: string[] = [];
    const reasons: MyMapAddrFailReason[] = [];
    const roadCands: string[] = [];
    if (list.length === 0) return { attempts, reasons: ['empty' as MyMapAddrFailReason], roadCands };
    // 부번 구분이 모호하면 어떤 필지에도 붙이지 않는다
    if (list.some(isAmbiguousJibunAddress)) {
      return { attempts, reasons: ['ambiguous_jibun' as MyMapAddrFailReason], roadCands };
    }
    for (const cand of list) {
      const before = attempts.length;
      addCandidate(cand, attempts, reasons);
      if (attempts.length === before && looksLikeRoadAddress(cand)) roadCands.push(cand);
    }
    return { attempts, reasons, roadCands };
  });

  // 1-2) 지번을 읽지 못한 도로명 주소: VWorld 가 알려 주는 지번 주소로 바꿔 같은 규칙으로 다시 시도
  const roadPending = plans.map((pl, i) => ({ pl, i })).filter(({ pl }) => pl.attempts.length === 0 && pl.roadCands.length > 0);
  if (roadPending.length > 0) {
    const uniq = [...new Set(roadPending.flatMap(({ pl }) => pl.roadCands))];
    const max = Math.max(0, opts.roadLookupMax ?? 0);
    const toLookup = opts.roadLookup ? uniq.slice(0, max) : [];
    const found = new Map<string, string[]>();
    // 연결 문제로 중단되면 남은 주소는 조회하지 않는다 (lookup 이 null 을 돌려준다)
    let cursor = 0;
    const worker = async () => {
      while (cursor < toLookup.length) {
        const addr = toLookup[cursor++]!;
        const parcels = await opts.roadLookup!(addr);
        // 검색 결과가 서로 다른 필지 여럿이면 어느 건물인지 알 수 없다 → 쓰지 않는다 (추정 금지)
        const distinct = [...new Set(parcels ?? [])];
        if (distinct.length === 1) found.set(addr, distinct);
      }
    };
    await Promise.all(Array.from({ length: Math.min(ROAD_LOOKUP_CONCURRENCY, toLookup.length) }, worker));
    for (const { pl } of roadPending) {
      for (const road of pl.roadCands) {
        // VWorld 가 알려 준 필지 번호를 그대로 시도한다 (아래에서 같은 필지 테이블에서 도형을 찾는다)
        for (const pnu of found.get(road) ?? []) if (!pl.attempts.includes(pnu)) pl.attempts.push(pnu);
        if (pl.attempts.length > 0) break;
      }
      // 지번 주소를 받지 못했으면 «도로명 주소» 실패 (읍면·리를 찾지 못함 같은 사유로 덮어쓰지 않는다)
      if (pl.attempts.length === 0) pl.reasons.push('road_address');
    }
  }

  // 2) 모든 PNU(대장구분 변형 포함)를 덩어리 단위로 한 번씩 조회.
  //    도형이 필요한 행의 PNU 만 도형을 받고, 나머지는 필지가 있는지만 확인한다 (응답·조회 가볍게)
  const geomPnuSet = new Set<string>();
  const allPnuSet = new Set<string>();
  plans.forEach((pl, i) => {
    const need = wantGeom(i);
    for (const v of pl.attempts.flatMap(pnuVariants)) {
      allPnuSet.add(v);
      if (need) geomPnuSet.add(v);
    }
  });
  const geomByPnu = new Map<string, string>();
  const existsPnu = new Set<string>();
  const tol = Number(opts.simplifyMeters);
  const geomExpr = Number.isFinite(tol) && tol > 0 ? `ST_SimplifyPreserveTopology(geom, ${tol})` : 'geom';
  const geomPnus = [...geomPnuSet];
  for (let i = 0; i < geomPnus.length; i += PNU_QUERY_CHUNK) {
    const chunk = geomPnus.slice(i, i + PNU_QUERY_CHUNK);
    try {
      const res = await pool.query(
        `SELECT pnu, ST_AsText(ST_SetSRID(${geomExpr}, 5181)) AS wkt
           FROM public_layer.jijuk
          WHERE pnu = ANY($1::text[]) AND geom IS NOT NULL`,
        [chunk]
      );
      for (const r of res.rows as Array<{ pnu?: string; wkt?: string }>) {
        const k = String(r.pnu ?? '').trim();
        const w = String(r.wkt ?? '').trim();
        if (k && w && !geomByPnu.has(k)) geomByPnu.set(k, w);
        if (k && w) existsPnu.add(k);
      }
    } catch (e) {
      console.error('[myMapAddressResolve] jijuk 조회 오류:', e instanceof Error ? e.message : String(e));
    }
  }
  const existOnly = [...allPnuSet].filter((p) => !geomPnuSet.has(p));
  for (let i = 0; i < existOnly.length; i += PNU_QUERY_CHUNK) {
    const chunk = existOnly.slice(i, i + PNU_QUERY_CHUNK);
    try {
      const res = await pool.query(
        `SELECT pnu FROM public_layer.jijuk WHERE pnu = ANY($1::text[]) AND geom IS NOT NULL`,
        [chunk]
      );
      for (const r of res.rows as Array<{ pnu?: string }>) {
        const k = String(r.pnu ?? '').trim();
        if (k) existsPnu.add(k);
      }
    } catch (e) {
      console.error('[myMapAddressResolve] jijuk 조회 오류:', e instanceof Error ? e.message : String(e));
    }
  }

  // 3) 행마다 처음 찾은 필지
  return plans.map((pl, i) => {
    const need = wantGeom(i);
    for (const pnu of pl.attempts) {
      for (const v of pnuVariants(pnu)) {
        if (!existsPnu.has(v)) continue;
        return { wkt: need ? (geomByPnu.get(v) ?? null) : null, reason: null, pnu };
      }
    }
    const reasons = pl.attempts.length > 0 ? [...pl.reasons, 'no_parcel' as MyMapAddrFailReason] : pl.reasons;
    const reason = ADDR_FAIL_PRIORITY.find((r) => reasons.includes(r)) ?? 'parse';
    return { wkt: null, reason, pnu: null };
  });
}

export type MyMapParcelResolveResult = MyMapAddrResolveResult & { address: string };

/**
 * 행마다 «필지 목록»(한 셀에 필지가 여러 개면 여러 주소)을 받아 필지마다 따로 찾는다.
 * 모든 필지를 한 번에 조회하고 행별로 다시 묶는다. 같은 행에서 같은 필지(PNU)가 또 나오면 한 번만 남긴다.
 * @param withGeom 행 번호 → 도형까지 받을지 (resolveAddressGeomsBatch 와 같음)
 */
export async function resolveParcelsBatch(
  rows: string[][],
  opts: {
    simplifyMeters?: number;
    withGeom?: (rowIndex: number) => boolean;
    roadLookup?: RoadLookup;
    roadLookupMax?: number;
  } = {}
): Promise<MyMapParcelResolveResult[][]> {
  const flat: string[][] = [];
  const owner: number[] = [];
  rows.forEach((list, i) => {
    for (const a of (list ?? []).map((x) => String(x ?? '').trim()).filter(Boolean)) {
      flat.push([a]);
      owner.push(i);
    }
  });
  const wantGeom = opts.withGeom;
  const resolved = await resolveAddressGeomsBatch(flat, {
    simplifyMeters: opts.simplifyMeters,
    withGeom: wantGeom ? (k) => wantGeom(owner[k]!) : undefined,
    roadLookup: opts.roadLookup,
    roadLookupMax: opts.roadLookupMax,
  });
  const out: MyMapParcelResolveResult[][] = rows.map(() => []);
  const seen: Array<Set<string>> = rows.map(() => new Set());
  resolved.forEach((r, k) => {
    const i = owner[k]!;
    if (r.pnu) {
      if (seen[i]!.has(r.pnu)) return;
      seen[i]!.add(r.pnu);
    }
    out[i]!.push({ ...r, address: flat[k]![0]! });
  });
  return out;
}

/** 후보 주소 한 행 → 필지 면 (일괄 처리와 같은 규칙) */
export async function resolveAddressGeom(candidates: string[]): Promise<MyMapAddrResolveResult> {
  return (await resolveAddressGeomsBatch([candidates]))[0]!;
}

/** 읍면·리 캐시를 쓸 수 없을 때: 행마다 공용 PNU 조회 (느림) */
async function resolveAddressGeomPerRow(candidates: string[]): Promise<MyMapAddrResolveResult> {
  const list = (candidates ?? []).map((a) => String(a ?? '').trim()).filter(Boolean).slice(0, MAX_CANDIDATES);
  if (list.length === 0) return { wkt: null, reason: 'empty', pnu: null };
  if (list.some(isAmbiguousJibunAddress)) return { wkt: null, reason: 'ambiguous_jibun', pnu: null };
  let sawPnu = false;
  for (const cand of list) {
    const pnu = await getPnuFromAddress(cand);
    if (!pnu) continue;
    sawPnu = true;
    const poly = await getJijukGeomByPnu(pnu, 5181);
    if (poly) return { wkt: poly, reason: null, pnu };
  }
  return { wkt: null, reason: sawPnu ? 'no_parcel' : 'parse', pnu: null };
}
