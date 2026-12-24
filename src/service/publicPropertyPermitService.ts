/**
 * 국공유재산 사용허가 — layer.hgdj_as(허가 도형) + layer.hgdj_solo_as(필지·사용료)
 */
import { db } from '@/database/db';
import { sql } from 'drizzle-orm';
import {
  keepHashMark,
  stripHashMarks,
} from '@/app/(pages)/map/_mapContents/road/publicPropertyPermit/publicPropertyPermitMarks';
import { currentPermitYear } from '@/lib/occupationPermitNo';
import {
  insertTableRow,
  resolveJijukParcelGeomsByAddresses,
  updateTableRowByKey,
} from './layerRowService';

const PARENT_TABLE = 'hgdj_as';
const SOLO_TABLE = 'hgdj_solo_as';
const KEY_FIELD = 'ftr_idn';

/** 국공유재산 허가번호 — «YY-순번» (예: 26-61). 연도별 01부터. */
function formatPublicPropertyPermitNo(year: number, seq: number): string {
  const yy = String(year % 100).padStart(2, '0');
  const n = Math.max(1, Math.floor(seq));
  const padded = n < 100 ? String(n).padStart(2, '0') : String(n);
  return `${yy}-${padded}`;
}

function parsePublicPropertyPermitNoSeq(code: string, year: number): number | null {
  const yy = String(year % 100).padStart(2, '0');
  const m = String(code ?? '')
    .trim()
    .match(new RegExp(`^${yy}-(\\d+)$`));
  if (!m) return null;
  const seq = Number(m[1]);
  return Number.isFinite(seq) && seq > 0 ? seq : null;
}

function cleanCell(value: unknown): string {
  return stripHashMarks(value);
}

function rawCell(value: unknown): string {
  return String(value ?? '').trim();
}

function ownershipLabel(regType: string): '국유' | '공유' | '' {
  if (regType.includes('국유')) return '국유';
  if (regType.includes('공유')) return '공유';
  return '';
}

/** 원본 1=영구, 0=일시. 그 외 값은 그대로 */
function durationLabel(code: string): string {
  if (code === '1') return '영구';
  if (code === '0') return '일시';
  return code;
}

type SoloRaw = Record<string, unknown>;

function mapSolo(raw: SoloRaw) {
  return {
    soloId: cleanCell(raw.soloId),
    addr: rawCell(raw.addr),
    purpose: rawCell(raw.purpose),
    landArea: rawCell(raw.landArea),
    useArea: rawCell(raw.useArea),
    rate: rawCell(raw.rate),
    firstPermitYmd: rawCell(raw.firstPermitYmd),
    periodStart: rawCell(raw.periodStart),
    periodEnd: rawCell(raw.periodEnd),
    renewStart: rawCell(raw.renewStart),
    renewEnd: rawCell(raw.renewEnd),
    userName: rawCell(raw.userName),
    userPhone: rawCell(raw.userPhone),
    userAddr: rawCell(raw.userAddr),
    remark: rawCell(raw.remark),
    chargeStart: rawCell(raw.chargeStart),
    chargeEnd: rawCell(raw.chargeEnd),
    days: rawCell(raw.days),
    adjLand: rawCell(raw.adjLand),
    adjJibun: rawCell(raw.adjJibun),
    officialPrice: rawCell(raw.officialPrice),
    prevYearFee: rawCell(raw.prevYearFee),
    assessedAmount: rawCell(raw.assessedAmount),
    changeRate: rawCell(raw.changeRate),
    adjustFactor: rawCell(raw.adjustFactor),
    totalCharge: rawCell(raw.totalCharge),
    useFee: rawCell(raw.useFee),
    vat: rawCell(raw.vat),
    nationalShare: rawCell(raw.nationalShare),
    cityShare: rawCell(raw.cityShare),
    noticeIssued: rawCell(raw.noticeIssued),
    struck: isStruck(raw.colorYn),
  };
}

function isStruck(value: unknown): boolean {
  return cleanCell(value).toUpperCase() === 'Y';
}

function num(value: unknown): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

function mapRow(raw: Record<string, unknown>) {
  const solosRaw = Array.isArray(raw.solos) ? (raw.solos as SoloRaw[]) : [];
  const solos = solosRaw.map(mapSolo);
  const first = solos[0];
  const ownership = ownershipLabel(cleanCell(raw.regType));
  return {
    id: cleanCell(raw.id),
    permitNo: rawCell(raw.permitNo),
    ownership: keepHashMark(raw.regType, ownership || '국유'),
    durationKind: keepHashMark(raw.prmtGbn, durationLabel(cleanCell(raw.prmtGbn))),
    purpose: first?.purpose ?? '',
    useArea: first?.useArea ?? '',
    rate: first?.rate ?? '',
    firstPermitYmd: first?.firstPermitYmd ?? '',
    periodStart: first?.periodStart ?? '',
    periodEnd: first?.periodEnd ?? '',
    renewStart: first?.renewStart ?? '',
    renewEnd: first?.renewEnd ?? '',
    userName: first?.userName ?? '',
    userPhone: first?.userPhone ?? '',
    userAddr: first?.userAddr ?? '',
    remark: first?.remark ?? '',
    address: rawCell(raw.addr) || first?.addr || '',
    parcel: {
      emd: rawCell(raw.addr) || first?.addr || '',
      ri: '',
      bun: '',
      ji: '',
      cadastralArea: first?.landArea ?? '',
    },
    fee: {
      chargeStart: first?.chargeStart ?? '',
      chargeEnd: first?.chargeEnd ?? '',
      days: first?.days ?? '',
      adjLand: first?.adjLand ?? '',
      adjJibun: first?.adjJibun ?? '',
      officialPrice: first?.officialPrice ?? '',
      prevYearFee: first?.prevYearFee ?? '',
      assessedAmount: first?.assessedAmount ?? '',
      changeRate: first?.changeRate ?? '',
      adjustFactor: first?.adjustFactor ?? '',
      totalCharge: first?.totalCharge ?? '',
      useFee: first?.useFee ?? '',
      vat: first?.vat ?? '',
      nationalShare: first?.nationalShare ?? '',
      cityShare: first?.cityShare ?? '',
      noticeIssued: first?.noticeIssued ?? '',
    },
    lon: num(raw.lon),
    lat: num(raw.lat),
    struck: isStruck(raw.colorYn),
    solos,
    extent3857: [num(raw.xmin), num(raw.ymin), num(raw.xmax), num(raw.ymax)] as [
      number,
      number,
      number,
      number,
    ],
  };
}

const LIST_SQL = `
SELECT
  btrim(a.ftr_idn) AS "id",
  a.prmt_no AS "permitNo",
  a.reg_type AS "regType",
  a.prmt_gbn AS "prmtGbn",
  a.addr AS "addr",
  a.color_yn AS "colorYn",
  ST_X(ST_Centroid(ST_Transform(a.geom, 4326))) AS lon,
  ST_Y(ST_Centroid(ST_Transform(a.geom, 4326))) AS lat,
  ST_XMin(ST_Transform(a.geom, 3857)) AS xmin,
  ST_YMin(ST_Transform(a.geom, 3857)) AS ymin,
  ST_XMax(ST_Transform(a.geom, 3857)) AS xmax,
  ST_YMax(ST_Transform(a.geom, 3857)) AS ymax,
  COALESCE((
    SELECT json_agg(json_build_object(
      'soloId', btrim(s.solo_id),
      'addr', s.addr,
      'purpose', s.use_purp,
      'landArea', s.land_area,
      'useArea', s.use_area,
      'rate', s.use_rate,
      'firstPermitYmd', s.fst_prmt,
      'periodStart', s.init_stdt,
      'periodEnd', s.init_eddt,
      'renewStart', s.renw_stdt,
      'renewEnd', s.renw_eddt,
      'userName', s.user_nm,
      'userPhone', s.user_tel,
      'userAddr', s.user_addr,
      'remark', s.remark,
      'chargeStart', s.fee_stdt,
      'chargeEnd', s.fee_eddt,
      'days', s.fee_days,
      'adjLand', s.adj_ri,
      'adjJibun', s.adj_jibun,
      'officialPrice', s.ofcl_prc,
      'prevYearFee', s.prev_fee,
      'assessedAmount', s.calc_amt,
      'changeRate', s.chg_rate,
      'adjustFactor', s.adj_coef,
      'totalCharge', s.levy_tot,
      'useFee', s.levy_fee,
      'vat', s.levy_vat,
      'nationalShare', s.dist_natn,
      'cityShare', s.dist_city,
      'noticeIssued', s.bill_issue,
      'colorYn', s.color_yn
    ) ORDER BY s.solo_id, s.ogc_fid)
    FROM layer.hgdj_solo_as s
    WHERE btrim(s.ftr_idn) = btrim(a.ftr_idn)
  ), '[]'::json) AS solos
FROM layer.hgdj_as a
ORDER BY a.prmt_no, a.ftr_idn
`;

export async function listPublicPropertyPermits() {
  try {
    const res = await db.execute(sql.raw(LIST_SQL));
    const rows = (res.rows as Record<string, unknown>[]).map(mapRow);
    rows.sort((a, b) =>
      stripHashMarks(a.permitNo).localeCompare(stripHashMarks(b.permitNo), 'ko', { numeric: true })
    );
    return { rows };
  } catch (e: unknown) {
    const message = e instanceof Error ? e.message : String(e);
    return { rows: [], error: message };
  }
}

export async function getPublicPropertyPermitGeom(params: { id?: string }) {
  const id = String(params?.id ?? '').trim();
  if (!id) return { geometry: null, error: '허가 키가 없습니다.' };
  try {
    const res = await db.execute(sql`
      SELECT ST_AsGeoJSON(ST_Transform(geom, 3857)) AS geojson
      FROM layer.hgdj_as
      WHERE btrim(ftr_idn) = ${id}
      LIMIT 1
    `);
    const geo = (res.rows?.[0] as { geojson?: string } | undefined)?.geojson;
    if (!geo) return { geometry: null, error: '도형을 찾을 수 없습니다.' };
    return { geometry: JSON.parse(geo) as unknown };
  } catch (e: unknown) {
    const message = e instanceof Error ? e.message : String(e);
    return { geometry: null, error: message };
  }
}

export type PublicPropertyPermitParcelInput = {
  address?: string;
  pnu?: string;
  lon?: number;
  lat?: number;
  landArea?: string;
  soloId?: string;
};

export type PublicPropertyPermitSaveInput = {
  id?: string;
  permitNo?: string;
  ownership?: string;
  durationKind?: string;
  purpose?: string;
  useArea?: string;
  rate?: string;
  firstPermitYmd?: string;
  periodStart?: string;
  periodEnd?: string;
  renewStart?: string;
  renewEnd?: string;
  userName?: string;
  userPhone?: string;
  userAddr?: string;
  remark?: string;
  address?: string;
  /** parcel: 지적 필지 면 / point: 소재지 좌표 점(면 컬럼이면 소버퍼) */
  geomMode?: 'parcel' | 'point';
  point?: { lon?: number; lat?: number; address?: string };
  parcel?: {
    emd?: string;
    ri?: string;
    bun?: string;
    ji?: string;
    cadastralArea?: string;
  };
  fee?: {
    chargeStart?: string;
    chargeEnd?: string;
    days?: string;
    adjLand?: string;
    adjJibun?: string;
    officialPrice?: string;
    prevYearFee?: string;
    assessedAmount?: string;
    changeRate?: string;
    adjustFactor?: string;
    totalCharge?: string;
    useFee?: string;
    vat?: string;
    nationalShare?: string;
    cityShare?: string;
    noticeIssued?: string;
  };
  parcels?: PublicPropertyPermitParcelInput[];
};

/**
 * 레이어 허가번호(prmt_no) — 등록 연도(YY) 기준 마지막 순번 +1
 * 예: 22-91, 23-13, 26-60 이 있으면 올해가 2026이면 26-61
 */
export async function getNextPublicPropertyPermitNo(params?: {
  year?: number;
}): Promise<{
  permitNo: string;
  year: number;
  error?: string;
}> {
  const year =
    typeof params?.year === 'number' && Number.isFinite(params.year)
      ? Math.floor(params.year)
      : currentPermitYear();
  const yy = String(year % 100).padStart(2, '0');
  const fallback = formatPublicPropertyPermitNo(year, 1);

  try {
    const res = await db.execute(sql.raw(`
      SELECT btrim(prmt_no) AS code
      FROM layer.hgdj_as
      WHERE btrim(prmt_no) ~ '^${yy}-[0-9]+$'
    `));
    let maxSeq = 0;
    for (const row of res.rows ?? []) {
      const code = String((row as { code?: string }).code ?? '').trim();
      const seq = parsePublicPropertyPermitNoSeq(code, year);
      if (seq != null && seq > maxSeq) maxSeq = seq;
    }
    return { permitNo: formatPublicPropertyPermitNo(year, maxSeq + 1), year };
  } catch (e: unknown) {
    return {
      permitNo: fallback,
      year,
      error: e instanceof Error ? e.message : String(e),
    };
  }
}

async function pointBufferMultiPolygonWkt5181(
  lon: number,
  lat: number
): Promise<string | null> {
  if (!Number.isFinite(lon) || !Number.isFinite(lat)) return null;
  try {
    const res = await db.execute(sql`
      SELECT ST_AsText(
        ST_Multi(
          ST_Buffer(
            ST_Transform(ST_SetSRID(ST_MakePoint(${lon}, ${lat}), 4326), 5181),
            1
          )
        )
      ) AS wkt
    `);
    const wkt = String((res.rows?.[0] as { wkt?: string } | undefined)?.wkt ?? '').trim();
    return wkt || null;
  } catch {
    return null;
  }
}

function cell(value: unknown): string {
  return String(value ?? '').trim();
}

function durationCode(kind: string): string {
  const s = stripHashMarks(kind);
  if (s === '영구' || s === '1') return '1';
  if (s === '일시' || s === '0') return '0';
  return s;
}

function ownershipValue(ownership: string): string {
  const s = stripHashMarks(ownership);
  if (s.includes('공유')) return ownership.includes('#') ? ownership : '공유';
  if (s.includes('국유')) return ownership.includes('#') ? ownership : '국유';
  return ownership || '국유';
}

async function geomWkt5181FromGeometry3857(
  geometry3857: Record<string, unknown> | null | undefined
): Promise<string | null> {
  if (!geometry3857 || typeof geometry3857 !== 'object') return null;
  try {
    const json = JSON.stringify(geometry3857).replace(/'/g, "''");
    const res = await db.execute(
      sql.raw(
        `SELECT ST_AsText(
           ST_Multi(
             ST_CollectionExtract(
               ST_MakeValid(
                 ST_Transform(ST_SetSRID(ST_GeomFromGeoJSON('${json}'), 3857), 5181)
               ),
               3
             )
           )
         ) AS wkt`
      )
    );
    const wkt = String((res.rows?.[0] as { wkt?: string } | undefined)?.wkt ?? '').trim();
    return wkt || null;
  } catch {
    return null;
  }
}

async function unionGeomWkts5181(wkts: string[]): Promise<string | null> {
  const cleaned = wkts.map((w) => cell(w)).filter(Boolean);
  if (cleaned.length === 0) return null;
  if (cleaned.length === 1) return cleaned[0]!;
  try {
    const escaped = cleaned.map((w) => `'${w.replace(/'/g, "''")}'`);
    const parts = escaped.map(
      (lit) => `ST_MakeValid(ST_SetSRID(ST_GeomFromText(${lit}), 5181))`
    );
    const res = await db.execute(
      sql.raw(
        `SELECT ST_AsText(ST_Multi(ST_CollectionExtract(ST_MakeValid(ST_UnaryUnion(ST_Collect(ARRAY[${parts.join(', ')}]))), 3))) AS wkt`
      )
    );
    const wkt = String((res.rows?.[0] as { wkt?: string } | undefined)?.wkt ?? '').trim();
    return wkt || cleaned[0]!;
  } catch {
    return cleaned[0]!;
  }
}

async function getNextFtrIdn(): Promise<{ id: string; error?: string }> {
  try {
    const res = await db.execute(sql.raw(`
      SELECT COALESCE(MAX(
        CASE
          WHEN btrim(ftr_idn) ~ '^[0-9]+$' THEN btrim(ftr_idn)::bigint
          ELSE NULL
        END
      ), 0) + 1 AS next_id
      FROM layer.hgdj_as
    `));
    const next = String((res.rows?.[0] as { next_id?: unknown } | undefined)?.next_id ?? '1').trim();
    return { id: next || '1' };
  } catch (e: unknown) {
    return {
      id: String(Date.now()),
      error: e instanceof Error ? e.message : String(e),
    };
  }
}

type ResolvedParcel = {
  address: string;
  pnu: string;
  landArea: string;
  soloId: string;
  geomWkt5181: string | null;
  lon: number;
  lat: number;
};

async function resolveParcelsForSave(
  input: PublicPropertyPermitSaveInput
): Promise<{ parcels: ResolvedParcel[]; error?: string }> {
  const feeArea = cell(input.parcel?.cadastralArea);
  const rawParcels = Array.isArray(input.parcels) ? input.parcels : [];
  const items = rawParcels
    .map((p) => ({
      address: cell(p.address),
      pnu: cell(p.pnu) || undefined,
      lon: typeof p.lon === 'number' && Number.isFinite(p.lon) ? p.lon : undefined,
      lat: typeof p.lat === 'number' && Number.isFinite(p.lat) ? p.lat : undefined,
      landArea: cell(p.landArea) || feeArea,
      soloId: cell(p.soloId),
    }))
    .filter((p) => p.address);

  if (items.length === 0) {
    const addr =
      cell(input.address) ||
      cell(input.parcel?.emd) ||
      [cell(input.parcel?.emd), cell(input.parcel?.ri), cell(input.parcel?.bun), cell(input.parcel?.ji)]
        .filter(Boolean)
        .join(' ');
    if (!addr) return { parcels: [], error: '필지를 선택하세요.' };
    items.push({
      address: addr,
      pnu: undefined,
      lon: undefined,
      lat: undefined,
      landArea: feeArea,
      soloId: '',
    });
  }

  const resolved = await resolveJijukParcelGeomsByAddresses({
    items: items.map((it) => ({
      address: it.address,
      pnu: it.pnu,
      lon: it.lon,
      lat: it.lat,
    })),
  });

  const parcels: ResolvedParcel[] = [];
  for (let i = 0; i < items.length; i += 1) {
    const item = items[i]!;
    const row = resolved.parcels[i];
    const geomWkt5181 = await geomWkt5181FromGeometry3857(
      row?.geometry3857 as Record<string, unknown> | null | undefined
    );
    const pnu = cell(row?.pnu) || cell(item.pnu);
    parcels.push({
      address: cell(row?.address) || item.address,
      pnu,
      landArea: item.landArea,
      soloId: item.soloId || pnu || String(i + 1),
      geomWkt5181,
      lon: item.lon ?? 0,
      lat: item.lat ?? 0,
    });
  }

  if (!parcels.some((p) => p.geomWkt5181)) {
    return {
      parcels,
      error: resolved.error || '주소에 해당하는 필지 도형을 찾을 수 없습니다.',
    };
  }
  return { parcels, error: resolved.error };
}

function parentValues(input: PublicPropertyPermitSaveInput, addr: string) {
  return {
    prmt_no: cell(input.permitNo),
    reg_type: ownershipValue(cell(input.ownership) || '국유'),
    prmt_gbn: durationCode(cell(input.durationKind) || '영구'),
    addr,
  };
}

function soloValues(
  input: PublicPropertyPermitSaveInput,
  ftrIdn: string,
  parcel: ResolvedParcel
): Record<string, unknown> {
  const fee = input.fee ?? {};
  return {
    ftr_idn: ftrIdn,
    solo_id: parcel.soloId,
    reg_type: ownershipValue(cell(input.ownership) || '국유'),
    prmt_no: cell(input.permitNo),
    prmt_gbn: durationCode(cell(input.durationKind) || '영구'),
    addr: parcel.address,
    land_area: parcel.landArea || cell(input.parcel?.cadastralArea),
    use_area: cell(input.useArea),
    use_purp: cell(input.purpose),
    use_rate: cell(input.rate),
    fst_prmt: cell(input.firstPermitYmd),
    init_stdt: cell(input.periodStart),
    init_eddt: cell(input.periodEnd),
    renw_stdt: cell(input.renewStart),
    renw_eddt: cell(input.renewEnd),
    user_nm: cell(input.userName),
    user_tel: cell(input.userPhone),
    user_addr: cell(input.userAddr),
    remark: cell(input.remark),
    fee_stdt: cell(fee.chargeStart),
    fee_eddt: cell(fee.chargeEnd),
    fee_days: cell(fee.days),
    adj_ri: cell(fee.adjLand),
    adj_jibun: cell(fee.adjJibun),
    ofcl_prc: cell(fee.officialPrice),
    prev_fee: cell(fee.prevYearFee),
    calc_amt: cell(fee.assessedAmount),
    chg_rate: cell(fee.changeRate),
    adj_coef: cell(fee.adjustFactor),
    levy_tot: cell(fee.totalCharge),
    levy_fee: cell(fee.useFee),
    levy_vat: cell(fee.vat),
    dist_natn: cell(fee.nationalShare),
    dist_city: cell(fee.cityShare),
    bill_issue: cell(fee.noticeIssued),
    color_yn: 'N',
    match_yn: parcel.geomWkt5181 ? 'Y' : 'N',
  };
}

async function upsertSoloRow(
  ftrIdn: string,
  parcel: ResolvedParcel,
  input: PublicPropertyPermitSaveInput
): Promise<{ success: boolean; error?: string }> {
  const values = soloValues(input, ftrIdn, parcel);
  try {
    const existing = await db.execute(sql`
      SELECT ogc_fid
      FROM layer.hgdj_solo_as
      WHERE btrim(ftr_idn) = ${ftrIdn}
        AND btrim(solo_id) = ${parcel.soloId}
      LIMIT 1
    `);
    const ogcFid = (existing.rows?.[0] as { ogc_fid?: unknown } | undefined)?.ogc_fid;
    if (ogcFid != null) {
      const updated = await updateTableRowByKey({
        table: SOLO_TABLE,
        keyField: 'ogc_fid',
        keyValue: String(ogcFid),
        allowPhysicalColumns: true,
        changes: values,
        ...(parcel.geomWkt5181 ? { geomWkt5181: parcel.geomWkt5181 } : {}),
      });
      if (!updated.success) {
        return { success: false, error: updated.error ?? '필지 수정에 실패했습니다.' };
      }
      return { success: true };
    }

    const inserted = await insertTableRow({
      table: SOLO_TABLE,
      keyField: 'ogc_fid',
      allowPhysicalColumns: true,
      values,
      ...(parcel.geomWkt5181 ? { geomWkt5181: parcel.geomWkt5181 } : {}),
    });
    if (!inserted.success) {
      return { success: false, error: inserted.error ?? '필지 등록에 실패했습니다.' };
    }
    return { success: true };
  } catch (e: unknown) {
    return { success: false, error: e instanceof Error ? e.message : String(e) };
  }
}

async function softDeleteSolosNotIn(
  ftrIdn: string,
  keepSoloIds: string[]
): Promise<void> {
  const keep = keepSoloIds.map((s) => cell(s)).filter(Boolean);
  if (keep.length === 0) {
    await db.execute(sql`
      UPDATE layer.hgdj_solo_as
      SET color_yn = 'Y'
      WHERE btrim(ftr_idn) = ${ftrIdn}
    `);
    return;
  }
  const keepList = keep.map((s) => `'${s.replace(/'/g, "''")}'`).join(', ');
  await db.execute(
    sql.raw(`
      UPDATE layer.hgdj_solo_as
      SET color_yn = 'Y'
      WHERE btrim(ftr_idn) = '${ftrIdn.replace(/'/g, "''")}'
        AND btrim(solo_id) NOT IN (${keepList})
    `)
  );
}

export async function createPublicPropertyPermit(params: {
  values?: PublicPropertyPermitSaveInput;
}): Promise<{ success: boolean; id?: string; permitNo?: string; error?: string }> {
  const input = params?.values ?? {};
  const nextPermit = await getNextPublicPropertyPermitNo();
  const permitNo = nextPermit.permitNo;
  const inputWithPermit: PublicPropertyPermitSaveInput = { ...input, permitNo };

  const geomMode = input.geomMode === 'point' ? 'point' : 'parcel';
  let parcels: ResolvedParcel[] = [];
  let parentGeom: string | null = null;

  if (geomMode === 'point') {
    const lon = Number(input.point?.lon);
    const lat = Number(input.point?.lat);
    const addr =
      cell(input.point?.address) ||
      cell(input.address) ||
      cell(input.parcel?.emd);
    if (!addr || !Number.isFinite(lon) || !Number.isFinite(lat)) {
      return { success: false, error: '소재지 주소를 선택하세요.' };
    }
    parentGeom = await pointBufferMultiPolygonWkt5181(lon, lat);
    if (!parentGeom) {
      return { success: false, error: '소재지 위치 도형을 만들지 못했습니다.' };
    }
    parcels = [
      {
        address: addr,
        pnu: '',
        landArea: cell(input.parcel?.cadastralArea),
        soloId: '1',
        geomWkt5181: parentGeom,
        lon,
        lat,
      },
    ];
  } else {
    const resolved = await resolveParcelsForSave(inputWithPermit);
    if (resolved.error && !resolved.parcels.some((p) => p.geomWkt5181)) {
      return { success: false, error: resolved.error };
    }
    parcels = resolved.parcels.filter((p) => p.geomWkt5181);
    if (parcels.length === 0) {
      return { success: false, error: '주소검색으로 필지를 선택하세요.' };
    }
    parentGeom = await unionGeomWkts5181(
      parcels.map((p) => p.geomWkt5181!).filter(Boolean)
    );
    if (!parentGeom) {
      return { success: false, error: '필지 도형을 합치지 못했습니다.' };
    }
  }

  const next = await getNextFtrIdn();
  const ftrIdn = next.id;
  const addr = cell(input.address) || parcels[0]!.address;

  try {
    const inserted = await insertTableRow({
      table: PARENT_TABLE,
      keyField: KEY_FIELD,
      allowPhysicalColumns: true,
      values: {
        ...parentValues(inputWithPermit, addr),
        [KEY_FIELD]: ftrIdn,
        color_yn: 'N',
        match_yn: 'Y',
      },
      geomWkt5181: parentGeom,
    });
    if (!inserted.success) {
      return { success: false, error: inserted.error ?? '허가 등록에 실패했습니다.' };
    }
    const id = cell(inserted.keyValue) || ftrIdn;

    for (const parcel of parcels) {
      const solo = await upsertSoloRow(id, parcel, inputWithPermit);
      if (!solo.success) {
        return { success: false, id, error: solo.error ?? '필지 등록에 실패했습니다.' };
      }
    }
    return { success: true, id, permitNo };
  } catch (e: unknown) {
    return { success: false, error: e instanceof Error ? e.message : String(e) };
  }
}

export async function updatePublicPropertyPermit(params: {
  id?: string;
  values?: PublicPropertyPermitSaveInput;
  replaceParcels?: boolean;
}): Promise<{ success: boolean; id?: string; error?: string }> {
  const id = cell(params?.id ?? params?.values?.id);
  if (!id) return { success: false, error: '허가 키가 필요합니다.' };
  const input = { ...(params?.values ?? {}), id };
  const replaceParcels =
    params?.replaceParcels === true ||
    (Array.isArray(input.parcels) && input.parcels.length > 0) ||
    input.geomMode === 'point';

  let parentGeom: string | null | undefined;
  let parcels: ResolvedParcel[] = [];
  const geomMode = input.geomMode === 'point' ? 'point' : 'parcel';

  if (replaceParcels && geomMode === 'point') {
    const lon = Number(input.point?.lon);
    const lat = Number(input.point?.lat);
    const pointAddr =
      cell(input.point?.address) ||
      cell(input.address) ||
      cell(input.parcel?.emd);
    if (!pointAddr || !Number.isFinite(lon) || !Number.isFinite(lat)) {
      return { success: false, id, error: '소재지 주소를 선택하세요.' };
    }
    parentGeom = await pointBufferMultiPolygonWkt5181(lon, lat);
    if (!parentGeom) {
      return { success: false, id, error: '소재지 위치 도형을 만들지 못했습니다.' };
    }
    parcels = [
      {
        address: pointAddr,
        pnu: '',
        landArea: cell(input.parcel?.cadastralArea),
        soloId: cell(input.parcels?.[0]?.soloId) || '1',
        geomWkt5181: parentGeom,
        lon,
        lat,
      },
    ];
  } else if (replaceParcels) {
    const resolved = await resolveParcelsForSave(input);
    if (resolved.error && !resolved.parcels.some((p) => p.geomWkt5181)) {
      return { success: false, id, error: resolved.error };
    }
    parcels = resolved.parcels.filter((p) => p.geomWkt5181);
    if (parcels.length === 0) {
      return { success: false, id, error: '주소검색으로 필지를 선택하세요.' };
    }
    parentGeom = await unionGeomWkts5181(parcels.map((p) => p.geomWkt5181!).filter(Boolean));
  }

  const addr =
    cell(input.address) ||
    parcels[0]?.address ||
    cell(input.parcel?.emd);

  try {
    const updated = await updateTableRowByKey({
      table: PARENT_TABLE,
      keyField: KEY_FIELD,
      keyValue: id,
      allowPhysicalColumns: true,
      changes: parentValues(input, addr),
      ...(parentGeom ? { geomWkt5181: parentGeom } : {}),
    });
    if (!updated.success) {
      return { success: false, id, error: updated.error ?? '허가 수정에 실패했습니다.' };
    }

    if (replaceParcels && parcels.length > 0) {
      for (const parcel of parcels) {
        const solo = await upsertSoloRow(id, parcel, input);
        if (!solo.success) {
          return { success: false, id, error: solo.error ?? '필지 수정에 실패했습니다.' };
        }
      }
      await softDeleteSolosNotIn(
        id,
        parcels.map((p) => p.soloId)
      );
    } else {
      // 속성만 갱신 — 기존 미삭제 필지 행에 공통 속성 반영
      const solosRes = await db.execute(sql`
        SELECT ogc_fid, btrim(solo_id) AS solo_id, addr
        FROM layer.hgdj_solo_as
        WHERE btrim(ftr_idn) = ${id}
          AND UPPER(COALESCE(color_yn, 'N')) <> 'Y'
        ORDER BY solo_id, ogc_fid
      `);
      const soloRows = (solosRes.rows ?? []) as Array<{
        ogc_fid?: unknown;
        solo_id?: string;
        addr?: string;
      }>;
      if (soloRows.length === 0) {
        return { success: false, id, error: '연결된 필지가 없습니다. 필지를 선택하세요.' };
      }
      for (const row of soloRows) {
        const parcel: ResolvedParcel = {
          address: cell(row.addr) || addr,
          pnu: cell(row.solo_id),
          landArea: cell(input.parcel?.cadastralArea),
          soloId: cell(row.solo_id) || '1',
          geomWkt5181: null,
          lon: 0,
          lat: 0,
        };
        const solo = await upsertSoloRow(id, parcel, input);
        if (!solo.success) {
          return { success: false, id, error: solo.error ?? '필지 수정에 실패했습니다.' };
        }
      }
    }

    return { success: true, id };
  } catch (e: unknown) {
    return { success: false, id, error: e instanceof Error ? e.message : String(e) };
  }
}

export async function softDeletePublicPropertyPermit(params: {
  id?: string;
}): Promise<{ success: boolean; error?: string }> {
  const id = cell(params?.id);
  if (!id) return { success: false, error: '허가 키가 필요합니다.' };
  try {
    await db.execute(sql`
      UPDATE layer.hgdj_as
      SET color_yn = 'Y'
      WHERE btrim(ftr_idn) = ${id}
    `);
    await db.execute(sql`
      UPDATE layer.hgdj_solo_as
      SET color_yn = 'Y'
      WHERE btrim(ftr_idn) = ${id}
    `);
    return { success: true };
  } catch (e: unknown) {
    return { success: false, error: e instanceof Error ? e.message : String(e) };
  }
}

/** 제외(삭제 표시) 취소 — color_yn 을 N 으로 */
export async function restorePublicPropertyPermit(params: {
  id?: string;
}): Promise<{ success: boolean; error?: string }> {
  const id = cell(params?.id);
  if (!id) return { success: false, error: '허가 키가 필요합니다.' };
  try {
    await db.execute(sql`
      UPDATE layer.hgdj_as
      SET color_yn = 'N'
      WHERE btrim(ftr_idn) = ${id}
    `);
    await db.execute(sql`
      UPDATE layer.hgdj_solo_as
      SET color_yn = 'N'
      WHERE btrim(ftr_idn) = ${id}
    `);
    return { success: true };
  } catch (e: unknown) {
    return { success: false, error: e instanceof Error ? e.message : String(e) };
  }
}

/** 저장 진입점 — id 없으면 등록, 있으면 수정 */
export async function savePublicPropertyPermit(params: {
  id?: string;
  values?: PublicPropertyPermitSaveInput;
  replaceParcels?: boolean;
}): Promise<{ success: boolean; id?: string; error?: string }> {
  const id = cell(params?.id ?? params?.values?.id);
  if (!id) {
    return createPublicPropertyPermit({ values: params?.values });
  }
  return updatePublicPropertyPermit({
    id,
    values: params?.values,
    replaceParcels: params?.replaceParcels,
  });
}
