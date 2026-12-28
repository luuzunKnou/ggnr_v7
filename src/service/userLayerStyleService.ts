/**
 * 사용자별 레이어 스타일 (개인용).
 * - 저장: layer.user_layer_style (사용자·레이어 1행, settings JSON)
 * - 지도 반영: 사용자 전용 GeoServer 스타일(ugs_…)을 만들고, 지도 요청 때 그 이름을 STYLES 로 보낸다.
 * - 전체 설정 스타일(기존 이름)은 조회·수정·삭제하지 않는다.
 */
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { and, eq } from 'drizzle-orm';
import { db } from '@/database/db';
import { userLayerStyle } from '@/database/schema/user_layer_style';
import { getSessionUsrId } from '@/lib/auth/guard';
import { geoserverWwwSymbolHref } from '@/lib/geoserverSymbolPath';
import { getGeoServerInternalBase } from '@/lib/geoserverUrl';
import {
  buildUserLayerSld,
  normalizeUserLayerStyle,
  type UserLayerGeometry,
  type UserLayerStyleSettings,
} from '@/lib/userLayerStyleSld';
import { getLayerGeometryType } from '@/service/devTestService';
import { invalidateLayerGeomLabelSourceCache } from '@/service/layerGeomLabelStyleService';

type Params = Record<string, unknown>;

const LAYER_NAME_RE = /^[A-Za-z0-9_]{1,100}$/;

function geoServerAuthHeader(): string {
  const user = process.env.GEOSERVER_USER ?? 'admin';
  const pass = process.env.GEOSERVER_PASSWORD ?? 'geoserver';
  return `Basic ${Buffer.from(`${user}:${pass}`, 'utf8').toString('base64')}`;
}

/** 사용자 전용 GeoServer 스타일 이름. 사용자 아이디는 해시로 줄여 충돌·특수문자를 피한다. */
export function userLayerStyleName(usrId: string, layerName: string): string {
  const hash = createHash('sha1').update(usrId, 'utf8').digest('hex').slice(0, 10);
  return `ugs_${hash}_${layerName}`.toLowerCase();
}

/* ───────── 점 심볼 이미지 (GeoServer www/symbol/user 아래 파일) ───────── */

const SYMBOL_FOLDER = 'user';
const SYMBOL_MAX_BYTES = 1024 * 1024;

type SymbolUpload = { fileName?: string; mime?: string; base64?: string };

function symbolDir(): string {
  return path.join(process.cwd(), 'geoserver_modules', 'data_dir', 'www', 'symbol', SYMBOL_FOLDER);
}

/**
 * 이 스타일(사용자+레이어) 소유의 심볼 파일인지.
 * 형식: {스타일이름}__{시각 base36}.png|svg — 레이어 이름이 서로 접두어여도 섞이지 않는다.
 */
function ownsSymbolFile(styleName: string, file: string): boolean {
  return new RegExp(`^${styleName}__[0-9a-z]{6,12}\\.(png|svg)$`).test(file);
}

/** 소유 파일 삭제 (keep 은 남김). 실패는 무시 */
function removeSymbolFiles(styleName: string, keep?: string | null): void {
  try {
    const dir = symbolDir();
    if (!fs.existsSync(dir)) return;
    for (const f of fs.readdirSync(dir)) {
      if (f === keep || !ownsSymbolFile(styleName, f)) continue;
      try {
        fs.unlinkSync(path.join(dir, f));
      } catch {
        /* 사용 중 등은 다음 기회에 */
      }
    }
  } catch {
    /* ignore */
  }
}

/** 업로드 검증: png/svg, 1MB 이하, 내용 확인(SVG 는 스크립트 금지) */
function decodeSymbolUpload(u: SymbolUpload): { ext: 'png' | 'svg'; buf: Buffer } | { error: string } {
  const name = String(u.fileName ?? '').toLowerCase();
  const mime = String(u.mime ?? '').toLowerCase();
  const ext =
    name.endsWith('.svg') || mime.includes('svg')
      ? 'svg'
      : name.endsWith('.png') || mime.includes('png')
        ? 'png'
        : '';
  if (!ext) return { error: 'png 또는 svg 이미지만 올릴 수 있습니다.' };
  const b64 = String(u.base64 ?? '').replace(/^data:[^;]+;base64,/, '');
  if (!b64) return { error: '이미지 내용이 없습니다.' };
  const buf = Buffer.from(b64, 'base64');
  if (buf.length === 0 || buf.length > SYMBOL_MAX_BYTES) {
    return { error: '이미지 크기는 1MB 이하여야 합니다.' };
  }
  if (ext === 'png') {
    const sig = [0x89, 0x50, 0x4e, 0x47];
    if (!sig.every((b, i) => buf[i] === b)) return { error: '올바른 png 파일이 아닙니다.' };
  } else {
    const text = buf.toString('utf8');
    if (!/<svg[\s>]/i.test(text)) return { error: '올바른 svg 파일이 아닙니다.' };
    if (/<script|javascript:|\son\w+\s*=/i.test(text)) {
      return { error: '스크립트가 포함된 svg 는 사용할 수 없습니다.' };
    }
  }
  return { ext, buf };
}

/** 저장된 심볼 파일을 미리보기용 data URL 로 (소유 확인 후) */
function readSymbolDataUrl(styleName: string, file: string | null): string | null {
  if (!file || !ownsSymbolFile(styleName, file)) return null;
  try {
    const buf = fs.readFileSync(path.join(symbolDir(), file));
    const mime = file.endsWith('.svg') ? 'image/svg+xml' : 'image/png';
    return `data:${mime};base64,${buf.toString('base64')}`;
  } catch {
    return null;
  }
}

/**
 * 레이어 도형 종류 판별.
 * 1) WFS 로 실제 도형 몇 건을 읽어 종류 확인 (컬럼이 «일반 Geometry» 여도 정확)
 * 2) 데이터가 없거나 실패하면 GeoServer 속성 정보(getLayerGeometryType)로 대체
 */
async function detectLayerGeometry(
  layerName: string
): Promise<{ geometryType?: UserLayerGeometry; error?: string }> {
  const typeName = `ggnr:${layerName.toLowerCase()}`;
  try {
    const qs = new URLSearchParams({
      service: 'WFS',
      version: '1.0.0',
      request: 'GetFeature',
      typeName,
      maxFeatures: '10',
      outputFormat: 'application/json',
    });
    const res = await geoServerFetch(`/ggnr/ows?${qs.toString()}`, { method: 'GET' });
    if (res.ok) {
      const data = (await res.json().catch(() => null)) as {
        features?: { geometry?: { type?: string } | null }[];
      } | null;
      for (const f of data?.features ?? []) {
        const type = String(f?.geometry?.type ?? '');
        if (/Point/i.test(type)) return { geometryType: 'POINT' };
        if (/LineString/i.test(type)) return { geometryType: 'LINE' };
        if (/Polygon/i.test(type)) return { geometryType: 'POLYGON' };
      }
    }
  } catch {
    /* 아래 대체 경로 사용 */
  }
  const geo = await getLayerGeometryType({ layerName });
  if (geo.success && geo.geometryType) return { geometryType: geo.geometryType as UserLayerGeometry };
  return { error: geo.error ?? '레이어 도형 종류를 확인하지 못했습니다.' };
}

async function requireUsrId(): Promise<string | null> {
  const id = await getSessionUsrId();
  return id ? String(id) : null;
}

function cleanLayerName(raw: unknown): string {
  const s = String(raw ?? '').trim();
  return LAYER_NAME_RE.test(s) ? s : '';
}

async function geoServerFetch(
  path: string,
  init: { method: string; body?: string; contentType?: string }
): Promise<Response> {
  const url = `${getGeoServerInternalBase().replace(/\/$/, '')}${path}`;
  const headers: Record<string, string> = {
    Accept: 'application/json',
    Authorization: geoServerAuthHeader(),
  };
  if (init.body !== undefined) headers['Content-Type'] = init.contentType ?? 'application/xml';
  return fetch(url, { method: init.method, headers, body: init.body });
}

async function geoServerUserStyleExists(styleName: string): Promise<boolean> {
  try {
    const res = await geoServerFetch(`/rest/styles/${encodeURIComponent(styleName)}.json`, {
      method: 'GET',
    });
    return res.ok;
  } catch {
    return false;
  }
}

/** GeoServer 재기동·프로젝트 전환 뒤 빠진 개인 스타일을 저장 설정으로 다시 올린다 */
async function ensureGeoServerUserStyle(
  layerName: string,
  styleName: string,
  settings: UserLayerStyleSettings
): Promise<boolean> {
  if (await geoServerUserStyleExists(styleName)) return true;
  const geo = await detectLayerGeometry(layerName);
  if (!geo.geometryType) return false;
  const symbolFile =
    settings.symbolFile &&
    ownsSymbolFile(styleName, settings.symbolFile) &&
    fs.existsSync(path.join(symbolDir(), settings.symbolFile))
      ? settings.symbolFile
      : null;
  const sld = buildUserLayerSld(
    geo.geometryType,
    { ...settings, symbolFile },
    styleName,
    symbolFile ? geoserverWwwSymbolHref(SYMBOL_FOLDER, symbolFile) : undefined
  );
  const put = await putGeoServerUserStyle(styleName, sld);
  return put.ok;
}

/** 사용자 스타일을 GeoServer 에 만들거나 갱신 */
async function putGeoServerUserStyle(styleName: string, sld: string): Promise<{ ok: boolean; error?: string }> {
  const sldType = 'application/vnd.ogc.sld+xml';
  const created = await geoServerFetch(`/rest/styles?name=${encodeURIComponent(styleName)}`, {
    method: 'POST',
    body: sld,
    contentType: sldType,
  });
  if (created.ok || created.status === 201) {
    invalidateLayerGeomLabelSourceCache(styleName);
    return { ok: true };
  }
  const text = await created.text();
  if (created.status === 403 && /already exists/i.test(text)) {
    const updated = await geoServerFetch(`/rest/styles/${encodeURIComponent(styleName)}`, {
      method: 'PUT',
      body: sld,
      contentType: sldType,
    });
    if (updated.ok) {
      invalidateLayerGeomLabelSourceCache(styleName);
      return { ok: true };
    }
    return { ok: false, error: `스타일 갱신 실패: ${updated.status} ${await updated.text()}` };
  }
  return { ok: false, error: `스타일 생성 실패: ${created.status} ${text}` };
}

async function deleteGeoServerUserStyle(styleName: string): Promise<void> {
  try {
    await geoServerFetch(`/rest/styles/${encodeURIComponent(styleName)}?purge=true`, { method: 'DELETE' });
  } catch {
    /* 스타일이 없거나 GeoServer 가 꺼져 있어도 개인 설정 삭제는 진행 */
  }
  invalidateLayerGeomLabelSourceCache(styleName);
}

/** 로그인 사용자의 개인 스타일 목록 (지도 시작 시 반영용) */
export async function listMyLayerStyles(): Promise<{
  success: boolean;
  items: { layerName: string; styleName: string; settings: UserLayerStyleSettings }[];
  error?: string;
}> {
  const usrId = await requireUsrId();
  if (!usrId) return { success: false, items: [], error: '로그인이 필요합니다.' };
  try {
    const rows = await db
      .select({ layerName: userLayerStyle.layerName, settings: userLayerStyle.settings })
      .from(userLayerStyle)
      .where(eq(userLayerStyle.usrId, usrId));
    const items: { layerName: string; styleName: string; settings: UserLayerStyleSettings }[] = [];
    for (const r of rows) {
      const styleName = userLayerStyleName(usrId, r.layerName);
      const settings = normalizeUserLayerStyle(r.settings);
      // 복구에 실패한 항목은 목록에서 빼, 지도가 기본 스타일로 그리게 한다
      if (!(await ensureGeoServerUserStyle(r.layerName, styleName, settings))) continue;
      items.push({ layerName: r.layerName, styleName, settings });
    }
    return { success: true, items };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return { success: false, items: [], error: msg };
  }
}

/** 한 레이어의 개인 설정 1건 + 지오메트리 종류 (패널 열 때 사용) */
export async function getMyLayerStyle(p: Params = {}): Promise<{
  success: boolean;
  geometryType?: UserLayerGeometry;
  settings: UserLayerStyleSettings | null;
  /** 저장된 점 심볼 이미지 미리보기(data URL). 없으면 null */
  symbolDataUrl?: string | null;
  error?: string;
}> {
  const usrId = await requireUsrId();
  if (!usrId) return { success: false, settings: null, error: '로그인이 필요합니다.' };
  const layerName = cleanLayerName(p.layerName);
  if (!layerName) return { success: false, settings: null, error: '레이어 이름이 올바르지 않습니다.' };

  const geo = await detectLayerGeometry(layerName);
  const geometryType = geo.geometryType;
  try {
    const [row] = await db
      .select({ settings: userLayerStyle.settings })
      .from(userLayerStyle)
      .where(and(eq(userLayerStyle.usrId, usrId), eq(userLayerStyle.layerName, layerName)))
      .limit(1);
    const settings = row ? normalizeUserLayerStyle(row.settings) : null;
    return {
      success: true,
      geometryType,
      settings,
      symbolDataUrl: readSymbolDataUrl(userLayerStyleName(usrId, layerName), settings?.symbolFile ?? null),
    };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return { success: false, settings: null, error: msg };
  }
}

/** 개인 설정 적용: DB 저장 + 개인 GeoServer 스타일 갱신 */
export async function saveMyLayerStyle(p: Params = {}): Promise<{
  success: boolean;
  styleName?: string;
  /** 저장된 점 심볼 이미지 파일명. 이미지를 쓰지 않으면 null */
  symbolFile?: string | null;
  error?: string;
}> {
  const usrId = await requireUsrId();
  if (!usrId) return { success: false, error: '로그인이 필요합니다.' };
  const layerName = cleanLayerName(p.layerName);
  if (!layerName) return { success: false, error: '레이어 이름이 올바르지 않습니다.' };

  const settings = normalizeUserLayerStyle(p.settings);
  const geo = await detectLayerGeometry(layerName);
  if (!geo.geometryType) {
    return { success: false, error: geo.error ?? '레이어 지오메트리를 확인하지 못했습니다.' };
  }

  const styleName = userLayerStyleName(usrId, layerName);

  // 점 심볼 이미지: 점 레이어에서만. 새로 올린 파일 > 기존 파일 유지 > 없음(점 모양 사용)
  let symbolFile: string | null = null;
  let newSymbolPath: string | null = null;
  if (geo.geometryType === 'POINT') {
    const up = p.symbolUpload as SymbolUpload | null | undefined;
    if (up && typeof up === 'object' && up.base64) {
      const decoded = decodeSymbolUpload(up);
      if ('error' in decoded) return { success: false, error: decoded.error };
      const file = `${styleName}__${Date.now().toString(36)}.${decoded.ext}`;
      try {
        fs.mkdirSync(symbolDir(), { recursive: true });
        newSymbolPath = path.join(symbolDir(), file);
        fs.writeFileSync(newSymbolPath, decoded.buf);
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        return { success: false, error: `이미지 저장 실패: ${msg}` };
      }
      symbolFile = file;
    } else if (
      settings.symbolFile &&
      ownsSymbolFile(styleName, settings.symbolFile) &&
      fs.existsSync(path.join(symbolDir(), settings.symbolFile))
    ) {
      symbolFile = settings.symbolFile;
    }
  }
  settings.symbolFile = symbolFile;

  const sld = buildUserLayerSld(
    geo.geometryType,
    settings,
    styleName,
    symbolFile ? geoserverWwwSymbolHref(SYMBOL_FOLDER, symbolFile) : undefined
  );
  const put = await putGeoServerUserStyle(styleName, sld);
  if (!put.ok) {
    if (newSymbolPath) {
      try {
        fs.unlinkSync(newSymbolPath);
      } catch {
        /* ignore */
      }
    }
    return { success: false, error: put.error };
  }

  try {
    await db
      .insert(userLayerStyle)
      .values({ usrId, layerName, settings, updatedAt: new Date() })
      .onConflictDoUpdate({
        target: [userLayerStyle.usrId, userLayerStyle.layerName],
        set: { settings, updatedAt: new Date() },
      });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return { success: false, error: `설정 저장 실패: ${msg}` };
  }
  // 이전 심볼 파일 정리 (새 파일만 남김, 점 모양으로 돌아가면 전부 삭제)
  removeSymbolFiles(styleName, symbolFile);
  return { success: true, styleName, symbolFile };
}

/** 초기화: 개인 설정과 개인 스타일을 지우고 기본 표시로 되돌린다 (전체 설정은 건드리지 않음) */
export async function resetMyLayerStyle(p: Params = {}): Promise<{ success: boolean; error?: string }> {
  const usrId = await requireUsrId();
  if (!usrId) return { success: false, error: '로그인이 필요합니다.' };
  const layerName = cleanLayerName(p.layerName);
  if (!layerName) return { success: false, error: '레이어 이름이 올바르지 않습니다.' };
  try {
    await db
      .delete(userLayerStyle)
      .where(and(eq(userLayerStyle.usrId, usrId), eq(userLayerStyle.layerName, layerName)));
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return { success: false, error: msg };
  }
  const styleName = userLayerStyleName(usrId, layerName);
  await deleteGeoServerUserStyle(styleName);
  removeSymbolFiles(styleName);
  return { success: true };
}
