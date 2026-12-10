/**
 * 국공유재산 사용허가 — layer.hgdj_as(허가 도형) + layer.hgdj_solo_as(필지·사용료)
 */
import { db } from '@/database/db';
import { sql } from 'drizzle-orm';
import {
  keepHashMark,
  stripHashMarks,
} from '@/app/(pages)/map/_mapContents/road/publicPropertyPermit/publicPropertyPermitMarks';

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
