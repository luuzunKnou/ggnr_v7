/**
 * 지도 WMS용 — 스타일을 도형 전용·라벨 전용 SLD로 나눈다.
 * GeoServer 스타일 목록은 바꾸지 않고, GetMap은 이 결과를 주소로 읽는다.
 */
import fs from 'node:fs';
import path from 'node:path';
import { getGeoServerInternalBase } from '@/lib/geoserverUrl';
import {
  extractSldUserStyle,
  rewriteSldSymbolHrefs,
  sldHasGeometry,
  sldHasLabel,
  splitSldGeometryOnly,
  splitSldLabelOnly,
  wrapNamedLayerSld,
  wrapStyledLayerDescriptor,
  emptyGeomUserStyle,
} from '@/lib/sldGeomLabelSplit';

type Params = Record<string, unknown>;

const STYLE_NAME_RE = /^[A-Za-z0-9_]{1,120}$/;
const LAYER_NAME_RE = /^[A-Za-z0-9_]{1,120}$/;
const STYLES_DIR = path.join(process.cwd(), 'geoserver_modules', 'data_dir', 'styles');

const sourceCache = new Map<string, { sld: string; at: number }>();
const SOURCE_CACHE_MS = 30_000;

function geoServerAuthHeader(): string {
  const user = process.env.GEOSERVER_USER ?? 'admin';
  const pass = process.env.GEOSERVER_PASSWORD ?? 'geoserver';
  return `Basic ${Buffer.from(`${user}:${pass}`, 'utf8').toString('base64')}`;
}

function cleanName(raw: unknown, re: RegExp): string {
  const s = String(raw ?? '').trim();
  return re.test(s) ? s : '';
}

function readLocalSld(styleName: string): string | null {
  try {
    const file = path.join(STYLES_DIR, `${styleName}.sld`);
    if (!fs.existsSync(file)) return null;
    const text = fs.readFileSync(file, 'utf8');
    return text.trim() ? text : null;
  } catch {
    return null;
  }
}

async function fetchGeoServerSld(styleName: string): Promise<string | null> {
  const base = getGeoServerInternalBase().replace(/\/$/, '');
  try {
    const res = await fetch(`${base}/rest/styles/${encodeURIComponent(styleName)}.sld`, {
      method: 'GET',
      headers: {
        Accept: 'application/vnd.ogc.sld+xml',
        Authorization: geoServerAuthHeader(),
      },
    });
    if (!res.ok) return null;
    const text = await res.text();
    return text.trim() ? text : null;
  } catch {
    return null;
  }
}

/** 개인 스타일 저장·삭제 뒤 예전 SLD가 최대 30초 남지 않게 비운다. */
export function invalidateLayerGeomLabelSourceCache(styleName?: string): void {
  const name = String(styleName ?? '').trim();
  if (!name) {
    sourceCache.clear();
    return;
  }
  sourceCache.delete(name);
}

async function loadStyleSld(styleName: string): Promise<string | null> {
  const now = Date.now();
  const hit = sourceCache.get(styleName);
  if (hit && now - hit.at < SOURCE_CACHE_MS) return hit.sld;

  const local = readLocalSld(styleName);
  const sld = local ?? (await fetchGeoServerSld(styleName));
  if (sld) sourceCache.set(styleName, { sld, at: now });
  return sld;
}

function asNameList(raw: unknown, re: RegExp): string[] {
  if (!Array.isArray(raw)) return [];
  return raw.map((v) => cleanName(v, re)).filter(Boolean);
}

/**
 * layers[i] 에 styles[i] 스타일을 적용한 묶음 SLD.
 * styles가 짧으면 레이어 이름을 스타일 이름으로 쓴다.
 */
export async function buildSplitSldBodies(p: Params = {}): Promise<{
  geomSldBody: string;
  labelSldBody: string;
  labelLayers: string[];
  hasLabel: boolean;
}> {
  const layers = asNameList(p.layers, LAYER_NAME_RE);
  const stylesRaw = Array.isArray(p.styles) ? p.styles : [];
  if (layers.length === 0) {
    return { geomSldBody: '', labelSldBody: '', labelLayers: [], hasLabel: false };
  }

  const gsBase = getGeoServerInternalBase();
  const geomParts: string[] = [];
  const labelParts: string[] = [];
  const labelLayers: string[] = [];

  for (let i = 0; i < layers.length; i++) {
    const layer = layers[i]!;
    const style = cleanName(stylesRaw[i], STYLE_NAME_RE) || layer;
    const source = await loadStyleSld(style);
    // 한 레이어라도 스타일을 못 읽으면 NamedLayer 수가 LAYERS와 어긋나 GetMap이 실패한다.
    if (!source) {
      return { geomSldBody: '', labelSldBody: '', labelLayers: [], hasLabel: false };
    }

    const rewritten = rewriteSldSymbolHrefs(source, gsBase);
    const geomSld = splitSldGeometryOnly(rewritten);
    const labelSld = splitSldLabelOnly(rewritten);
    const geomStyle = extractSldUserStyle(geomSld);
    const labelStyle = extractSldUserStyle(labelSld);

    geomParts.push(
      wrapNamedLayerSld(
        layer,
        geomStyle && sldHasGeometry(geomSld) ? geomStyle : emptyGeomUserStyle(),
      ),
    );
    if (labelStyle && sldHasLabel(labelSld)) {
      labelParts.push(wrapNamedLayerSld(layer, labelStyle));
      labelLayers.push(layer);
    }
  }

  return {
    geomSldBody: geomParts.length ? wrapStyledLayerDescriptor(geomParts) : '',
    labelSldBody: labelParts.length ? wrapStyledLayerDescriptor(labelParts) : '',
    labelLayers,
    hasLabel: labelParts.length > 0,
  };
}
