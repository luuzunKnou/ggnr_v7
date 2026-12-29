/**
 * WMS 스타일을 도형 전용·라벨 전용으로 나눈다.
 * 면·선·점 장을 따로 그릴 때 아래 장 라벨이 위 장 도형에 가려지지 않게 한다.
 */

const TEXT_SYMBOLIZER_RE =
  /<(?:sld:)?TextSymbolizer\b[\s\S]*?<\/(?:sld:)?TextSymbolizer>\s*/gi;
const GRAPHIC_SYMBOLIZER_RE =
  /<(?:sld:)?(?:LineSymbolizer|PolygonSymbolizer|PointSymbolizer|RasterSymbolizer)\b[\s\S]*?<\/(?:sld:)?(?:LineSymbolizer|PolygonSymbolizer|PointSymbolizer|RasterSymbolizer)>\s*/gi;
const RULE_RE = /<(?:sld:)?Rule\b[\s\S]*?<\/(?:sld:)?Rule>\s*/gi;
const USER_STYLE_RE = /<(?:sld:)?UserStyle\b[\s\S]*?<\/(?:sld:)?UserStyle>/i;

function hasGraphicSymbolizer(xml: string): boolean {
  return /<(?:sld:)?(?:LineSymbolizer|PolygonSymbolizer|PointSymbolizer|RasterSymbolizer)\b/i.test(
    xml,
  );
}

function hasTextSymbolizer(xml: string): boolean {
  return /<(?:sld:)?TextSymbolizer\b/i.test(xml);
}

function dropEmptyRules(sld: string, keep: (rule: string) => boolean): string {
  return sld.replace(RULE_RE, (rule) => (keep(rule) ? rule : ''));
}

/** 라벨을 빼고 선·면·점·래스터만 남긴다. */
export function splitSldGeometryOnly(sld: string): string {
  const stripped = sld.replace(TEXT_SYMBOLIZER_RE, '');
  return dropEmptyRules(stripped, hasGraphicSymbolizer);
}

const CONFLICT_RESOLUTION_RE =
  /<(?:sld:)?VendorOption\b[^>]*\bname\s*=\s*["']conflictResolution["'][^>]*>[\s\S]*?<\/(?:sld:)?VendorOption>/i;
const TEXT_SYMBOLIZER_CLOSE_RE = /<\/(?:sld:)?TextSymbolizer>/i;
const CONFLICT_RESOLUTION_ON =
  '<sld:VendorOption name="conflictResolution">true</sld:VendorOption>';

/** 라벨 장에서만 겹친 글자를 숨긴다. 우선순위는 원래 값을 유지한다. */
function enableLabelConflictResolution(textSymbolizer: string): string {
  if (CONFLICT_RESOLUTION_RE.test(textSymbolizer)) {
    return textSymbolizer.replace(CONFLICT_RESOLUTION_RE, CONFLICT_RESOLUTION_ON);
  }
  const close = textSymbolizer.match(TEXT_SYMBOLIZER_CLOSE_RE)?.[0] ?? '</sld:TextSymbolizer>';
  return textSymbolizer.replace(TEXT_SYMBOLIZER_CLOSE_RE, `${CONFLICT_RESOLUTION_ON}\n          ${close}`);
}

/** 도형 심볼을 빼고 라벨만 남긴다. */
export function splitSldLabelOnly(sld: string): string {
  const stripped = sld.replace(GRAPHIC_SYMBOLIZER_RE, '');
  const labeled = dropEmptyRules(stripped, hasTextSymbolizer);
  return labeled.replace(TEXT_SYMBOLIZER_RE, (block) => enableLabelConflictResolution(block));
}

export function sldHasLabel(sld: string): boolean {
  return hasTextSymbolizer(sld);
}

export function sldHasGeometry(sld: string): boolean {
  return hasGraphicSymbolizer(sld);
}

export function extractSldUserStyle(sld: string): string | null {
  const m = sld.match(USER_STYLE_RE);
  return m?.[0] ?? null;
}

export function rewriteSldSymbolHrefs(sld: string, geoserverBase: string): string {
  const root = geoserverBase.replace(/\/$/, '');
  if (!root) return sld;
  return sld.replace(/xlink:href="\/(?!\/)/g, `xlink:href="${root}/`);
}

export function wrapNamedLayerSld(layerName: string, userStyleXml: string): string {
  const name = String(layerName ?? '').trim();
  return `<NamedLayer><Name>${name}</Name>${userStyleXml}</NamedLayer>`;
}

/** 도형이 없는 스타일도 LAYERS 개수와 NamedLayer 개수를 맞추기 위한 빈 스타일 */
export function emptyGeomUserStyle(): string {
  return '<UserStyle><FeatureTypeStyle><Rule></Rule></FeatureTypeStyle></UserStyle>';
}

export function wrapStyledLayerDescriptor(namedLayers: string[]): string {
  return (
    `<?xml version="1.0" encoding="UTF-8"?>` +
    `<StyledLayerDescriptor version="1.0.0" xmlns="http://www.opengis.net/sld" xmlns:sld="http://www.opengis.net/sld" xmlns:ogc="http://www.opengis.net/ogc" xmlns:xlink="http://www.w3.org/1999/xlink">` +
    namedLayers.join('') +
    `</StyledLayerDescriptor>`
  );
}
