/**
 * 사용자별 레이어 스타일 → SLD 문서.
 * 개인 설정 값만 쓰며 전체 설정 스타일(GeoServer 기존 스타일)은 읽지도 바꾸지도 않는다.
 */

export type UserLayerGeometry = 'POINT' | 'LINE' | 'POLYGON';

export type UserLayerLabelSettings = {
  /** 라벨로 쓸 실제 컬럼명 (영문·숫자·_ ) */
  field: string;
  size: number;
  color: string;
  weight: 'normal' | 'bold';
  haloColor: string;
  haloWidth: number;
};

export const USER_POINT_SHAPES = ['circle', 'square', 'triangle', 'star', 'cross', 'x'] as const;
export type UserPointShape = (typeof USER_POINT_SHAPES)[number];

export type UserLayerStyleSettings = {
  /** 점 모양 (POINT) */
  pointShape: UserPointShape;
  /** 선 색 (LINE 전체, POLYGON·POINT 테두리) */
  lineColor: string;
  lineWidth: number;
  /** 채우기 색 (POLYGON, POINT) */
  fillColor: string;
  /** 투명도 0~100 (100 = 불투명) */
  opacity: number;
  /** 점 크기 (POINT) */
  pointSize: number;
  /** 점 심볼 이미지 파일명(www/symbol/user 아래, png·svg). null 이면 점 모양 사용 */
  symbolFile: string | null;
  /** 라벨. null 이면 라벨 없음 */
  label: UserLayerLabelSettings | null;
};

export const USER_LAYER_STYLE_DEFAULTS: UserLayerStyleSettings = {
  pointShape: 'circle',
  lineColor: '#ffffff',
  lineWidth: 1,
  fillColor: '#ffffff',
  opacity: 70,
  pointSize: 10,
  symbolFile: null,
  label: null,
};

const HEX = /^#[0-9a-fA-F]{6}$/;
const SYMBOL_FILE = /^[a-z0-9_]{1,160}\.(png|svg)$/;
const COLUMN = /^[A-Za-z_][A-Za-z0-9_]{0,62}$/;

function clampNum(v: unknown, lo: number, hi: number, fallback: number): number {
  const n = Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(hi, Math.max(lo, n));
}

function hexOr(v: unknown, fallback: string): string {
  const s = String(v ?? '').trim();
  return HEX.test(s) ? s.toLowerCase() : fallback;
}

/** 저장·전송 전 값 검증. 잘못된 값은 기본값으로 바꾼다. */
export function normalizeUserLayerStyle(raw: unknown): UserLayerStyleSettings {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const d = USER_LAYER_STYLE_DEFAULTS;
  let label: UserLayerLabelSettings | null = null;
  const l = r.label as Record<string, unknown> | null | undefined;
  if (l && typeof l === 'object' && COLUMN.test(String(l.field ?? '').trim())) {
    label = {
      field: String(l.field).trim(),
      size: clampNum(l.size, 6, 40, 12),
      color: hexOr(l.color, '#ffffff'),
      weight: l.weight === 'normal' ? 'normal' : 'bold',
      haloColor: hexOr(l.haloColor, '#222222'),
      haloWidth: clampNum(l.haloWidth, 0, 5, 2),
    };
  }
  const shape = String(r.pointShape ?? '') as UserPointShape;
  return {
    pointShape: (USER_POINT_SHAPES as readonly string[]).includes(shape) ? shape : d.pointShape,
    lineColor: hexOr(r.lineColor, d.lineColor),
    lineWidth: clampNum(r.lineWidth, 0, 10, d.lineWidth),
    fillColor: hexOr(r.fillColor, d.fillColor),
    opacity: clampNum(r.opacity, 0, 100, d.opacity),
    pointSize: clampNum(r.pointSize, 1, 40, d.pointSize),
    symbolFile: SYMBOL_FILE.test(String(r.symbolFile ?? '')) ? String(r.symbolFile) : null,
    label,
  };
}

function xmlText(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function css(name: string, value: string | number): string {
  return `<CssParameter name="${name}">${xmlText(String(value))}</CssParameter>`;
}

function symbolizer(geometry: UserLayerGeometry, s: UserLayerStyleSettings, symbolHref?: string): string {
  const op = (s.opacity / 100).toFixed(2);
  if (geometry === 'POINT' && s.symbolFile && symbolHref) {
    const mime = s.symbolFile.endsWith('.svg') ? 'image/svg+xml' : 'image/png';
    return `<PointSymbolizer><Graphic><ExternalGraphic>`
      + `<OnlineResource xlink:type="simple" xlink:href="${xmlText(symbolHref)}"/><Format>${mime}</Format>`
      + `</ExternalGraphic><Opacity>${op}</Opacity><Size>${s.pointSize}</Size></Graphic></PointSymbolizer>`;
  }
  if (geometry === 'POINT') {
    return `<PointSymbolizer><Graphic><Mark><WellKnownName>${s.pointShape}</WellKnownName>`
      + `<Fill>${css('fill', s.fillColor)}${css('fill-opacity', op)}</Fill>`
      + `<Stroke>${css('stroke', s.lineColor)}${css('stroke-width', s.lineWidth)}</Stroke>`
      + `</Mark><Size>${s.pointSize}</Size></Graphic></PointSymbolizer>`;
  }
  if (geometry === 'LINE') {
    return `<LineSymbolizer><Stroke>${css('stroke', s.lineColor)}${css('stroke-width', s.lineWidth)}`
      + `${css('stroke-opacity', op)}</Stroke></LineSymbolizer>`;
  }
  return `<PolygonSymbolizer><Fill>${css('fill', s.fillColor)}${css('fill-opacity', op)}</Fill>`
    + `<Stroke>${css('stroke', s.lineColor)}${css('stroke-width', s.lineWidth)}</Stroke></PolygonSymbolizer>`;
}

function textSymbolizer(geometry: UserLayerGeometry, label: UserLayerLabelSettings): string {
  const placement =
    geometry === 'LINE'
      ? '<LabelPlacement><LinePlacement><PerpendicularOffset>5</PerpendicularOffset></LinePlacement></LabelPlacement>'
      : `<LabelPlacement><PointPlacement><AnchorPoint><AnchorPointX>0.5</AnchorPointX><AnchorPointY>1.0</AnchorPointY></AnchorPoint>`
        + `<Displacement><DisplacementX>0</DisplacementX><DisplacementY>${geometry === 'POINT' ? '-10' : '0'}</DisplacementY></Displacement></PointPlacement></LabelPlacement>`;
  const geom =
    geometry === 'POLYGON'
      ? '<Geometry><ogc:Function name="centroid"><ogc:PropertyName>geom</ogc:PropertyName></ogc:Function></Geometry>'
      : '';
  return `<TextSymbolizer>${geom}<Label><ogc:PropertyName>${label.field}</ogc:PropertyName></Label>`
    + `<Font>${css('font-family', 'Nanum Gothic')}${css('font-size', label.size)}${css('font-weight', label.weight)}</Font>`
    + `${placement}<Halo><Radius>${label.haloWidth}</Radius><Fill>${css('fill', label.haloColor)}</Fill></Halo>`
    + `<Fill>${css('fill', label.color)}</Fill></TextSymbolizer>`;
}

/**
 * styleName: GeoServer 스타일 이름 (영문·숫자·_ 만)
 * symbolHref: 점 심볼 이미지 주소(/www/symbol/user/파일). settings.symbolFile 과 함께 있을 때만 사용
 */
export function buildUserLayerSld(
  geometry: UserLayerGeometry,
  settings: UserLayerStyleSettings,
  styleName: string,
  symbolHref?: string
): string {
  const name = xmlText(styleName);
  const text = settings.label ? textSymbolizer(geometry, settings.label) : '';
  return `<?xml version="1.0" encoding="UTF-8"?>
<StyledLayerDescriptor version="1.0.0" xmlns="http://www.opengis.net/sld" xmlns:ogc="http://www.opengis.net/ogc" xmlns:xlink="http://www.w3.org/1999/xlink" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">
  <NamedLayer>
    <Name>${name}</Name>
    <UserStyle>
      <Name>${name}</Name>
      <FeatureTypeStyle>
        <Rule>${symbolizer(geometry, settings, symbolHref)}${text}</Rule>
      </FeatureTypeStyle>
    </UserStyle>
  </NamedLayer>
</StyledLayerDescriptor>
`;
}
