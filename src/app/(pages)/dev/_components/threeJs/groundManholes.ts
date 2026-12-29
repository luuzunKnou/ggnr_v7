import * as THREE from 'three';
import { call } from '@/lib/api';
import { getGeoServerBase, getGeoServerPublicBase } from '@/lib/geoserverUrl';
import {
  parseSldConditionalSymbols,
  resolveSymbolPreviewUrl,
  type StyleProps,
} from '@/lib/geoserverStyleUtils';
import { isTopAtGradePointTable } from '@/lib/wtlLayerShapeDefs';
import type { GroundHeightField, ManholeFeature } from './shapeTypes';
import { elevToSceneY, GROUND_SCENE_M_PER_UNIT } from './shapeTypes';
import { sampleSurfaceY } from './groundSteppedMesh';

export const MANHOLE_MESH_KEY = 'ggnrManholeMesh';
export const MANHOLE_LABEL_KEY = 'ggnrManholeLabel';
export const MANHOLE_SYMBOL_KEY = 'ggnrManholeSymbol';

type StyleBundle = { props: StyleProps; body: string; format: string };

const styleCache = new Map<string, StyleBundle>();
const styleInflight = new Map<string, Promise<StyleBundle>>();

function unwrapStylePayload(res: { data?: unknown } | null | undefined): {
  styleProps?: StyleProps;
  body?: string;
  format?: string;
} | null {
  const outer = res?.data as
    | {
        data?: { styleProps?: StyleProps; body?: string; format?: string };
        styleProps?: StyleProps;
        body?: string;
        format?: string;
      }
    | undefined;
  if (!outer || typeof outer !== 'object') return null;
  if ('data' in outer && outer.data && typeof outer.data === 'object') return outer.data;
  return outer;
}

async function fetchStyleBundle(styleName: string): Promise<StyleBundle> {
  const key = styleName.trim().toLowerCase();
  const cached = styleCache.get(key);
  if (cached) return cached;
  const pending = styleInflight.get(key);
  if (pending) return pending;

  const p = (async () => {
    try {
      const res = await call('', 'POST', {
        service: 'devTestService',
        action: 'getGeoServerStyle',
        params: { url: getGeoServerBase(), name: styleName },
      });
      const data = unwrapStylePayload(res);
      const bundle: StyleBundle = {
        props: data?.styleProps ?? {},
        body: String(data?.body ?? ''),
        format: String(data?.format ?? 'sld').toLowerCase(),
      };
      styleCache.set(key, bundle);
      return bundle;
    } catch {
      const bundle: StyleBundle = { props: {}, body: '', format: 'sld' };
      styleCache.set(key, bundle);
      return bundle;
    } finally {
      styleInflight.delete(key);
    }
  })();
  styleInflight.set(key, p);
  return p;
}

/** 관경(옆면 평면)과 동일 — 도형 옆면에 붙는 글자 */
function createAttachedFeatureLabel(
  text: string,
  origin: THREE.Vector3,
  faceOut: THREE.Vector3,
  halfW: number
): THREE.Mesh {
  const padX = 8;
  const padY = 5;
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  const label = text.trim() || '시설';
  if (!ctx) {
    const fallback = new THREE.Mesh(
      new THREE.PlaneGeometry(0.4, 0.16),
      new THREE.MeshBasicMaterial({ color: 0x38bdf8, side: THREE.DoubleSide })
    );
    fallback.position.copy(origin).addScaledVector(faceOut, halfW + 0.04);
    return fallback;
  }

  ctx.font = 'bold 28px "Malgun Gothic", "Nanum Gothic", sans-serif';
  const tw = Math.ceil(ctx.measureText(label).width);
  const th = 32;
  canvas.width = Math.max(24, padX * 2 + tw);
  canvas.height = th + padY * 2;
  ctx.font = 'bold 28px "Malgun Gothic", "Nanum Gothic", sans-serif';
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = '#e0f2fe';
  ctx.strokeStyle = 'rgba(15, 23, 42, 0.85)';
  ctx.lineWidth = 3;
  ctx.textBaseline = 'middle';
  ctx.strokeText(label, padX, canvas.height / 2);
  ctx.fillText(label, padX, canvas.height / 2);

  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  tex.anisotropy = 4;

  const worldH = Math.max(0.16, Math.min(0.36, halfW * 1.1));
  const worldW = worldH * (canvas.width / canvas.height);
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(worldW, worldH),
    new THREE.MeshBasicMaterial({
      map: tex,
      transparent: true,
      depthTest: false,
      depthWrite: false,
      side: THREE.DoubleSide,
    })
  );
  mesh.position.copy(origin).addScaledVector(faceOut, halfW + 0.03);
  // 면 바깥(+Z) · 가로(+X) · 위(+Y)
  const zAxis = faceOut.clone().normalize();
  const yAxis = new THREE.Vector3(0, 1, 0);
  const xAxis = new THREE.Vector3().crossVectors(yAxis, zAxis).normalize();
  if (xAxis.lengthSq() < 1e-8) xAxis.set(1, 0, 0);
  yAxis.crossVectors(zAxis, xAxis).normalize();
  mesh.setRotationFromMatrix(new THREE.Matrix4().makeBasis(xAxis, yAxis, zAxis));
  mesh.userData[MANHOLE_LABEL_KEY] = true;
  mesh.userData[MANHOLE_MESH_KEY] = true;
  mesh.userData.isFill = true;
  mesh.userData.isEdge = true;
  mesh.raycast = () => {};
  mesh.renderOrder = 6;
  return mesh;
}

/** 분할 레이어 스타일명. 부모 테이블 스타일을 쓰지 않는다. */
function splitSymbolStyleName(
  fieldsTable: string | undefined,
  styleCode: string | undefined,
  fallback: string
): string {
  const table = String(fieldsTable ?? '').trim().toLowerCase();
  const code = String(styleCode ?? '').trim().toUpperCase();
  if (table === 'swl_spot_ps') {
    if (code === 'SBD002') return 'swl_spot_ps_sbd002';
    if (code === 'SBD001' || code === 'SBD003' || code === 'SBD900' || code === 'SBD901') {
      return 'swl_spot_ps_sbd001';
    }
    return 'swl_spot_ps_etc';
  }
  if (table === 'swl_manh_ps') {
    if (code === 'SMU002') return 'swl_manh_ps_smu002';
    if (code === 'SMU001') return 'swl_manh_ps_smu001';
    if (code === 'SMU005') return 'swl_manh_ps_smu005';
    if (code === 'SMU004') return 'swl_manh_ps_smu004';
    if (code === 'SMU003') return 'swl_manh_ps_smu003';
    return 'swl_manh_ps_etc';
  }
  return fallback;
}

function sldMarkStyle(body: string): { shape: string; fill: string; stroke: string } | null {
  if (!/<(?:[\w]+:)?Mark\b/i.test(body)) return null;
  const shape =
    body.match(
      /<(?:[\w]+:)?WellKnownName\b[^>]*>[\s\S]*?<(?:[\w]+:)?Literal>\s*([a-zA-Z_]+)\s*<\/(?:[\w]+:)?Literal>\s*<\/(?:[\w]+:)?WellKnownName>/i
    )?.[1] ?? 'circle';
  const fillLit = body.match(
    /name=["']fill["'][\s\S]*?<(?:[\w]+:)?Literal>\s*([0-9A-Fa-f]{6})\s*<\/(?:[\w]+:)?Literal>/i
  )?.[1];
  const strokeLit = body.match(
    /name=["']stroke["'][\s\S]*?<(?:[\w]+:)?Literal>\s*([0-9A-Fa-f]{6})\s*<\/(?:[\w]+:)?Literal>/i
  )?.[1];
  return {
    shape: shape.toLowerCase(),
    fill: fillLit ? `#${fillLit}` : '#D6D6D6',
    stroke: strokeLit ? `#${strokeLit}` : '#616161',
  };
}

function featureBodyVisible(root: THREE.Group, featureId: string): boolean {
  let visible = true;
  root.traverse((obj) => {
    if (obj.userData?.isFill && obj.userData?.featureId === featureId) {
      visible = obj.visible;
    }
  });
  return visible;
}

function addMarkOnTop(
  root: THREE.Group,
  mark: { shape: string; fill: string; stroke: string },
  lx: number,
  topY: number,
  lz: number,
  sideM: number,
  featureId: string
): void {
  const s = 128;
  const canvas = document.createElement('canvas');
  canvas.width = s;
  canvas.height = s;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.clearRect(0, 0, s, s);
  ctx.fillStyle = mark.fill;
  ctx.strokeStyle = mark.stroke;
  ctx.lineWidth = 8;
  ctx.beginPath();
  if (mark.shape === 'square') {
    ctx.rect(14, 14, s - 28, s - 28);
  } else if (mark.shape === 'triangle') {
    ctx.moveTo(s / 2, 12);
    ctx.lineTo(s - 12, s - 14);
    ctx.lineTo(12, s - 14);
    ctx.closePath();
  } else {
    ctx.arc(s / 2, s / 2, s / 2 - 14, 0, Math.PI * 2);
  }
  ctx.globalAlpha = 0.85;
  ctx.fill();
  ctx.globalAlpha = 1;
  ctx.stroke();
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  const size = Math.max(0.28, sideM * 0.85);
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(size, size),
    new THREE.MeshBasicMaterial({
      map: tex,
      transparent: true,
      depthTest: true,
      side: THREE.DoubleSide,
    })
  );
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.set(lx, topY + 0.04, lz);
  mesh.renderOrder = 5;
  mesh.userData[MANHOLE_MESH_KEY] = true;
  mesh.userData[MANHOLE_SYMBOL_KEY] = true;
  mesh.userData.featureId = featureId;
  mesh.userData.isFill = true;
  mesh.visible = featureBodyVisible(root, featureId);
  mesh.raycast = () => {};
  root.add(mesh);
}

/** SLD ExternalGraphic 또는 Mark. water 경로 추측 없음 */
function attachSymbolOnTop(
  root: THREE.Group,
  styleName: string,
  lx: number,
  topY: number,
  lz: number,
  sideM: number,
  styleCode: string | undefined,
  featureId: string
): void {
  const base = styleName.trim().toLowerCase().replace(/\.(svg|png)$/i, '');
  if (!base || !/^[a-z0-9_]+$/.test(base)) return;

  const size = Math.max(0.28, sideM * 0.85);
  const gsBase = getGeoServerPublicBase();

  const placeFromUrl = (url: string) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      const s = 128;
      const canvas = document.createElement('canvas');
      canvas.width = s;
      canvas.height = s;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.clearRect(0, 0, s, s);
      ctx.drawImage(img, 8, 8, s - 16, s - 16);
      const tex = new THREE.CanvasTexture(canvas);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.needsUpdate = true;
      const mat = new THREE.MeshBasicMaterial({
        map: tex,
        transparent: true,
        depthTest: true,
        side: THREE.DoubleSide,
      });
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(size, size), mat);
      mesh.rotation.x = -Math.PI / 2;
      mesh.position.set(lx, topY + 0.04, lz);
      mesh.renderOrder = 5;
      mesh.userData[MANHOLE_MESH_KEY] = true;
      mesh.userData[MANHOLE_SYMBOL_KEY] = true;
      mesh.userData.featureId = featureId;
      mesh.userData.isFill = true;
      mesh.visible = featureBodyVisible(root, featureId);
      mesh.raycast = () => {};
      root.add(mesh);
    };
    img.src = url;
  };

  void (async () => {
    const { props, body, format } = await fetchStyleBundle(base);
    let symbolRaw = '';
    const code = String(styleCode ?? '').trim().toUpperCase();
    if (format !== 'css' && body && code) {
      const cases = parseSldConditionalSymbols(body);
      const hit = cases.find((c) => String(c.value).trim().toUpperCase() === code);
      if (hit?.symbolUrl) symbolRaw = hit.symbolUrl;
    }
    if (!symbolRaw) {
      symbolRaw = String(props.symbolUrl ?? '').trim();
    }
    if (!symbolRaw && format !== 'css' && body) {
      const first = parseSldConditionalSymbols(body)[0];
      if (first?.symbolUrl) symbolRaw = first.symbolUrl;
    }
    // 조건 Rule 없고 styleProps 비었을 때 — 본문 첫 ExternalGraphic
    if (!symbolRaw && body) {
      const href =
        body.match(
          /<(?:[\w]+:)?ExternalGraphic\b[\s\S]*?xlink:href=["']([^"']+)["']/i
        )?.[1] ?? '';
      if (href) symbolRaw = href.trim();
    }
    // 분할 스타일이 원·사각형 표식이면 부모 외부그림을 쓰지 않고 표식을 그린다.
    if ((!symbolRaw || !/www\/symbol\//i.test(symbolRaw)) && body) {
      const mark = sldMarkStyle(body);
      if (mark) {
        addMarkOnTop(root, mark, lx, topY, lz, sideM, featureId);
        return;
      }
    }
    // 전체 경로(www/symbol/…)만 허용 — 파일명만이면 water 폴더로 추측되므로 스킵
    if (!symbolRaw || !/www\/symbol\//i.test(symbolRaw)) return;
    const href = resolveSymbolPreviewUrl(symbolRaw, gsBase);
    if (!href) return;
    placeFromUrl(href);
  })();
}

function meterToProjAtY3857(y3857: number): number {
  const latRad = 2 * Math.atan(Math.exp(y3857 / 6378137)) - Math.PI / 2;
  const cosLat = Math.cos(latRad);
  if (!Number.isFinite(cosLat) || cosLat < 0.2) return 1;
  return 1 / cosLat;
}

function mercatorToLocal(
  x3857: number,
  y3857: number,
  centerX: number,
  centerY: number,
  meterToProj: number
): { x: number; z: number } {
  const scale = GROUND_SCENE_M_PER_UNIT;
  return {
    x: (x3857 - centerX) / meterToProj / scale,
    z: -(y3857 - centerY) / meterToProj / scale,
  };
}

/** 지형 메시 샘플 우선 — IDW 지표와 메시 불일치로 공중 부유 방지 */
function resolveSurfaceY(
  m: ManholeFeature,
  lx: number,
  lz: number,
  field: GroundHeightField | null | undefined
): number {
  if (field && field.heights?.length && field.size >= 2) {
    return sampleSurfaceY(field, lx, lz);
  }
  if (m.surfaceElevM != null && Number.isFinite(m.surfaceElevM)) {
    return elevToSceneY(m.surfaceElevM);
  }
  return 0;
}

const MANHOLE_DIM_COLOR = 0xfbbf24;

function manholePropNumber(
  props: Record<string, unknown> | null | undefined,
  key: string
): number | null {
  if (!props) return null;
  const found = Object.keys(props).find((k) => k.toLowerCase() === key);
  const raw = found ? props[found] : undefined;
  if (raw == null || String(raw).trim() === '') return null;
  const n = Number(raw);
  if (!Number.isFinite(n) || n === 0) return null;
  return n;
}

function makeManholeDimSprite(text: string): THREE.Sprite {
  const pad = 4;
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return new THREE.Sprite(new THREE.SpriteMaterial({ color: MANHOLE_DIM_COLOR }));
  }
  const fontCss = 'bold 18px "Malgun Gothic", "Nanum Gothic", sans-serif';
  ctx.font = fontCss;
  const tw = Math.ceil(ctx.measureText(text).width);
  const th = 22;
  canvas.width = tw + pad * 2;
  canvas.height = th + pad * 2;
  ctx.font = fontCss;
  ctx.fillStyle = 'rgba(15, 23, 42, 0.8)';
  ctx.strokeStyle = '#fbbf24';
  ctx.lineWidth = 1.25;
  const r = 3;
  const w = canvas.width;
  const h = canvas.height;
  ctx.beginPath();
  ctx.moveTo(r, 0);
  ctx.arcTo(w, 0, w, h, r);
  ctx.arcTo(w, h, 0, h, r);
  ctx.arcTo(0, h, 0, 0, r);
  ctx.arcTo(0, 0, w, 0, r);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#fef3c7';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, pad, h / 2);

  const tex = new THREE.CanvasTexture(canvas);
  tex.needsUpdate = true;
  const sprite = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: tex,
      transparent: true,
      depthTest: false,
      depthWrite: false,
    })
  );
  sprite.scale.set(0.22 * (w / Math.max(1, h)), 0.22, 1);
  sprite.renderOrder = 20;
  sprite.raycast = () => {};
  return sprite;
}

function manholeDimLines(positions: number[]): THREE.LineSegments {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  const lines = new THREE.LineSegments(
    geo,
    new THREE.LineBasicMaterial({
      color: MANHOLE_DIM_COLOR,
      depthTest: false,
      transparent: true,
      opacity: 0.95,
    })
  );
  lines.renderOrder = 19;
  lines.raycast = () => {};
  return lines;
}

/** 하수맨홀 호버 치수 — 하수관로 관경·토피 표시와 같은 형태. 기본 숨김 */
function createSewerManholeHoverDims(opts: {
  lx: number;
  lz: number;
  topY: number;
  bottomY: number;
  surfaceY: number;
  radiusM: number;
  props: Record<string, unknown> | null | undefined;
  featureId: string;
}): THREE.Group | null {
  const top = manholePropNumber(opts.props, 'mos_hsl');
  const bottom = manholePropNumber(opts.props, 'lms_hsl');
  const dip = manholePropNumber(opts.props, 'man_dip');
  if (top == null && bottom == null && dip == null) return null;

  const group = new THREE.Group();
  group.name = 'sewerManholeHoverDims';
  group.visible = false;
  group.userData.isDepthBar = true;
  group.userData.featureId = opts.featureId;
  group.userData.manholeId = opts.featureId;
  group.userData[MANHOLE_MESH_KEY] = true;

  const { lx, lz, radiusM } = opts;
  const sideX = lx + radiusM + 0.35;
  const fmt = (n: number) => {
    const v = Math.round(n * 100) / 100;
    return Number.isInteger(v) ? String(v) : v.toFixed(2);
  };

  if (top != null) {
    // 하수맨홀 고도: 지표면부터 도형 윗면까지. 관로 토피와 같은 세로 치수
    const surfY = opts.surfaceY;
    const shapeTopY = opts.topY;
    const tick = 0.08;
    const coverM = Math.abs(surfY - shapeTopY);
    group.add(
      manholeDimLines([
        lx + radiusM, surfY, lz, sideX, surfY, lz,
        lx + radiusM, shapeTopY, lz, sideX, shapeTopY, lz,
        sideX, surfY, lz, sideX, shapeTopY, lz,
        sideX - tick, surfY, lz, sideX + tick, surfY, lz,
        sideX - tick, shapeTopY, lz, sideX + tick, shapeTopY, lz,
      ])
    );
    const sprite = makeManholeDimSprite(`하수맨홀 고도 ${fmt(coverM)}m`);
    sprite.position.set(sideX + 0.12 + sprite.scale.x / 2, (surfY + shapeTopY) / 2, lz);
    group.add(sprite);
  }
  if (bottom != null) {
    const leftX = lx - radiusM - 0.35;
    group.add(
      manholeDimLines([
        lx - radiusM,
        opts.bottomY,
        lz,
        leftX - 0.08,
        opts.bottomY,
        lz,
      ])
    );
    const sprite = makeManholeDimSprite(`하수맨홀 저고 ${fmt(bottom)} m`);
    sprite.position.set(leftX - 0.12 - sprite.scale.x / 2, opts.bottomY, lz);
    group.add(sprite);
  }
  if (dip != null) {
    const mm = dip > 10 ? dip : dip * 1000;
    const y = opts.topY + 0.28;
    const x0 = lx - radiusM;
    const x1 = lx + radiusM;
    group.add(
      manholeDimLines([
        x0, opts.topY, lz, x0, y, lz,
        x1, opts.topY, lz, x1, y, lz,
        x0, y, lz, x1, y, lz,
      ])
    );
    const sprite = makeManholeDimSprite(`하수맨홀구경 ${Math.round(mm)}mm`);
    sprite.position.set(lx, y + 0.16, lz);
    group.add(sprite);
  }
  return group;
}

function facilityPropNumber(
  props: Record<string, unknown> | null | undefined,
  key: string
): number | null {
  if (!props) return null;
  const found = Object.keys(props).find((k) => k.toLowerCase() === key);
  const raw = found ? props[found] : undefined;
  if (raw == null || String(raw).trim() === '') return null;
  const n = Number(raw);
  if (!Number.isFinite(n)) return null;
  return n;
}

function sizeToMeters(n: number): number {
  return n > 10 ? n / 1000 : n;
}

function dimMm(n: number): number {
  return n > 10 ? n : n * 1000;
}

/** 물받이·토구 호버 치수 — 하수맨홀과 같은 형태. 기본 숨김 */
function createSpotSpewHoverDims(opts: {
  lx: number;
  lz: number;
  topY: number;
  bottomY: number;
  surfaceY: number;
  radiusM: number;
  props: Record<string, unknown> | null | undefined;
  featureId: string;
  kind: 'spot' | 'spew';
  surfaceElevM?: number;
  topElevM?: number;
  bottomElevM?: number;
}): THREE.Group | null {
  const group = new THREE.Group();
  group.name = opts.kind === 'spot' ? 'spotHoverDims' : 'spewHoverDims';
  group.visible = false;
  group.userData.isDepthBar = true;
  group.userData.featureId = opts.featureId;
  group.userData.manholeId = opts.featureId;
  group.userData[MANHOLE_MESH_KEY] = true;

  const { lx, lz } = opts;
  const radiusM = Math.max(opts.radiusM, 0.08);
  const sideX = lx + radiusM + 0.35;
  const fmt = (n: number) => {
    const v = Math.round(n * 100) / 100;
    return Number.isInteger(v) ? String(v) : v.toFixed(2);
  };
  const kor = opts.kind === 'spot' ? '물받이' : '토구';

  // 고도: 지표면부터 윗면까지. 물받이 윗면은 지표라 0m
  const surfY = opts.surfaceY;
  const shapeTopY = opts.topY;
  const tick = 0.08;
  const coverM = Math.abs(surfY - shapeTopY);
  group.add(
    manholeDimLines([
      lx + radiusM, surfY, lz, sideX, surfY, lz,
      lx + radiusM, shapeTopY, lz, sideX, shapeTopY, lz,
      sideX, surfY, lz, sideX, shapeTopY, lz,
      sideX - tick, surfY, lz, sideX + tick, surfY, lz,
      sideX - tick, shapeTopY, lz, sideX + tick, shapeTopY, lz,
    ])
  );
  const coverSprite = makeManholeDimSprite(`${kor} 고도 ${fmt(coverM)}m`);
  coverSprite.position.set(sideX + 0.12 + coverSprite.scale.x / 2, (surfY + shapeTopY) / 2, lz);
  group.add(coverSprite);

  const surfElev =
    opts.surfaceElevM != null && Number.isFinite(opts.surfaceElevM)
      ? opts.surfaceElevM
      : opts.surfaceY;
  let bottomElev: number | null = null;
  if (opts.bottomElevM != null && Number.isFinite(opts.bottomElevM)) {
    bottomElev = opts.bottomElevM;
  } else if (opts.kind === 'spot') {
    const dep = facilityPropNumber(opts.props, 'spt_dep');
    const depthM = dep != null && dep > 0 ? dep : 0;
    bottomElev = surfElev - depthM;
  } else if (opts.topElevM != null && Number.isFinite(opts.topElevM)) {
    const vel = facilityPropNumber(opts.props, 'spw_vel');
    const dip = facilityPropNumber(opts.props, 'spw_dip');
    const hol = facilityPropNumber(opts.props, 'spw_hol');
    const heightM =
      hol != null && hol > 0 || vel != null && vel > 0
        ? sizeToMeters(vel ?? 0)
        : dip != null && dip > 0
          ? sizeToMeters(dip)
          : 0;
    bottomElev = opts.topElevM - heightM;
  }
  if (bottomElev != null && Number.isFinite(bottomElev)) {
    const leftX = lx - radiusM - 0.35;
    group.add(
      manholeDimLines([
        lx - radiusM,
        opts.bottomY,
        lz,
        leftX - 0.08,
        opts.bottomY,
        lz,
      ])
    );
    const bottomSprite = makeManholeDimSprite(`${kor} 저고 ${fmt(bottomElev)} m`);
    bottomSprite.position.set(leftX - 0.12 - bottomSprite.scale.x / 2, opts.bottomY, lz);
    group.add(bottomSprite);
  }

  const holKey = opts.kind === 'spot' ? 'spt_hol' : 'spw_hol';
  const velKey = opts.kind === 'spot' ? 'spt_vel' : 'spw_vel';
  const dipKey = opts.kind === 'spot' ? 'spt_dip' : 'spw_dip';
  const hol = facilityPropNumber(opts.props, holKey);
  const vel = facilityPropNumber(opts.props, velKey);
  const dip = facilityPropNumber(opts.props, dipKey);
  const rectangular = (hol != null && hol > 0) || (vel != null && vel > 0);

  if (rectangular) {
    const holM = hol != null ? sizeToMeters(hol) : 0;
    const velM = vel != null ? sizeToMeters(vel) : 0;
    const y = opts.topY + 0.28;
    const x0 = lx - radiusM;
    const x1 = lx + radiusM;
    group.add(
      manholeDimLines([
        x0, opts.topY, lz, x0, y, lz,
        x1, opts.topY, lz, x1, y, lz,
        x0, y, lz, x1, y, lz,
      ])
    );
    const holSprite = makeManholeDimSprite(`가로 ${fmt(holM)}m`);
    holSprite.position.set(lx, y + 0.16, lz);
    group.add(holSprite);

    if (opts.kind === 'spot') {
      const z0 = lz - radiusM;
      const z1 = lz + radiusM;
      const xLine = lx + radiusM + 0.18;
      group.add(
        manholeDimLines([
          xLine, opts.topY, z0, xLine + 0.12, opts.topY, z0,
          xLine, opts.topY, z1, xLine + 0.12, opts.topY, z1,
          xLine + 0.12, opts.topY, z0, xLine + 0.12, opts.topY, z1,
        ])
      );
      const velSprite = makeManholeDimSprite(`세로 ${fmt(velM)}m`);
      velSprite.position.set(xLine + 0.2, opts.topY + 0.12, lz);
      group.add(velSprite);
    } else {
      const velSprite = makeManholeDimSprite(`세로 ${fmt(velM)}m`);
      velSprite.position.set(lx, (opts.topY + opts.bottomY) / 2, lz + radiusM + 0.22);
      group.add(velSprite);
    }
  } else if (dip != null && dip > 0) {
    const mm = dimMm(dip);
    const y = opts.topY + 0.28;
    const x0 = lx - radiusM;
    const x1 = lx + radiusM;
    group.add(
      manholeDimLines([
        x0, opts.topY, lz, x0, y, lz,
        x1, opts.topY, lz, x1, y, lz,
        x0, y, lz, x1, y, lz,
      ])
    );
    const dipSprite = makeManholeDimSprite(
      `${opts.kind === 'spot' ? '원형물받이내경' : '원형토구내경'} ${Math.round(mm)}mm`
    );
    dipSprite.position.set(lx, y + 0.16, lz);
    group.add(dipSprite);
  }

  return group;
}

/**
 * 상수 POINT(ps) 시설 → 지표에 앉힌 직육면체 + 옆면 라벨 + 윗면 SLD 심볼.
 * 물받이·배수설비·하수맨홀: 윗면=지표, 몸통은 지하.
 */
export function createManholesOverlay(opts: {
  centerX: number;
  centerY: number;
  manholes: ManholeFeature[];
  color?: string;
  opacity?: number;
  field?: GroundHeightField | null;
  /** GeoServer 스타일명 — SLD ExternalGraphic만 부착 */
  symbolStyleName?: string;
  /** 호버 툴팁용 레이어 한글명 */
  layerKorName?: string;
  /** true면 전 시설 윗면 지표(물받이 일괄) */
  topAtGrade?: boolean;
}): THREE.Group {
  const root = new THREE.Group();
  root.name = 'manholesOverlay';
  root.userData[MANHOLE_MESH_KEY] = true;

  const m2p = meterToProjAtY3857(opts.centerY);
  const fallbackColor = opts.color || '#a42b96';
  const opacity = Math.max(0.05, Math.min(1, opts.opacity ?? 0.9));
  const layerKor = String(opts.layerKorName ?? '').trim();

  for (const m of opts.manholes) {
    const featureColor = m.color || fallbackColor;
    const { x: lx, z: lz } = mercatorToLocal(
      m.x3857,
      m.y3857,
      opts.centerX,
      opts.centerY,
      m2p
    );
    const surfY = resolveSurfaceY(m, lx, lz, opts.field);
    const table = String(m.fieldsTable ?? '').trim().toLowerCase();
    const isSpot = table === 'swl_spot_ps';
    const isSpew = table === 'swl_spew_ps';
    const sizedBox = isSpot || isSpew;
    // 점 시설 평면 크기는 배수설비 기본 크기(0.2m). 우수받이·오수받이도 동일
    const isSewerManhole = table === 'swl_manh_ps';
    // 상수관로와 겹친 변류시설: 몸통 중심을 관로 중심에 둔다. depthM은 관로 깊이.
    const valveOnPipe =
      table === 'wtl_valv_ps' && Number.isFinite(m.depthM) && m.depthM > 0;
    const sewerDiameterM =
      isSewerManhole && Number.isFinite(m.diameterM) && m.diameterM > 0 ? m.diameterM : 0;
    // 물받이: 각형물받이가로길이·세로길이. 없으면 원형 구경, 그것도 없으면 0
    // 토구: 각형토구가로길이. 원형은 원형토구내경. 없으면 0
    const spotFallback =
      isSpot && Number.isFinite(m.diameterM) && m.diameterM > 0 && m.circular ? m.diameterM : 0;
    const widthM = isSewerManhole
      ? sewerDiameterM
      : isSpew
        ? Number.isFinite(m.widthM) && (m.widthM ?? 0) > 0
          ? m.widthM!
          : 0
        : sizedBox && Number.isFinite(m.widthM) && (m.widthM ?? 0) > 0
          ? m.widthM!
          : sizedBox
            ? spotFallback
            : 0.2;
    const lengthM = isSewerManhole
      ? sewerDiameterM
      : isSpew
        ? Number.isFinite(m.lengthM) && (m.lengthM ?? 0) > 0
          ? m.lengthM!
          : 0
        : sizedBox && Number.isFinite(m.lengthM) && (m.lengthM ?? 0) > 0
          ? m.lengthM!
          : sizedBox
            ? spotFallback
            : 0.2;
    const side = isSewerManhole
      ? sewerDiameterM
      : isSpew
        ? Math.max(widthM, lengthM)
        : 0.2;
    // 하수맨홀 높이 = 고도 - 저고. 값이 없거나 0이면 0
    // 물받이 높이는 물받이깊이. 0이면 0
    // 토구 높이는 각형토구세로길이, 원형은 원형토구내경. 0이면 0
    const h = isSewerManhole || isSpot || isSpew
      ? Number.isFinite(m.depthM) && m.depthM > 0
        ? m.depthM
        : 0
      : valveOnPipe
        ? Number.isFinite(m.bodyHeightM) && (m.bodyHeightM ?? 0) > 0
          ? m.bodyHeightM!
          : 0.15
        : Math.max(0.2, m.depthM || 0.4);
    const topAtGrade =
      !!opts.topAtGrade || isTopAtGradePointTable(table);
    // 물받이: 윗면=지표·아래로. 그 외: 바닥=지표·위로
    // 하수맨홀: 윗면 = 하수맨홀 고도, 바닥 = 하수맨홀 저고
    // 토구: 윗면 = 토구표고, 바닥 = 토구표고 - 개구 높이
    const sewerAbs =
      (isSewerManhole || isSpew) &&
      m.topElevM != null &&
      m.bottomElevM != null &&
      Number.isFinite(m.topElevM) &&
      Number.isFinite(m.bottomElevM) &&
      m.topElevM > m.bottomElevM;
    // 토구는 가로·세로·표고가 없으면 몸통 없이 점만 둔다
    if (isSpew && (!sewerAbs || widthM <= 0 || lengthM <= 0 || h <= 0)) {
      const dot = new THREE.Mesh(
        new THREE.SphereGeometry(0.06, 10, 8),
        new THREE.MeshBasicMaterial({ color: featureColor })
      );
      dot.position.set(lx, surfY, lz);
      dot.userData[MANHOLE_MESH_KEY] = true;
      dot.userData.isFill = true;
      dot.userData.manholeId = m.id;
      dot.userData.featureId = m.id;
      dot.userData.tooltipLayer = layerKor || '토구';
      dot.userData.tooltipLabel = String(m.label ?? '').trim() || m.id;
      dot.userData.tooltipProps = m.props ?? null;
      dot.userData.tooltipFieldsTable = m.fieldsTable || null;
      dot.renderOrder = 3;
      root.add(dot);
      const pointTopElev = facilityPropNumber(m.props, 'spw_hsl');
      const pointDims = createSpotSpewHoverDims({
        lx,
        lz,
        topY: pointTopElev != null && pointTopElev > 0 ? elevToSceneY(pointTopElev) : surfY,
        bottomY: pointTopElev != null && pointTopElev > 0 ? elevToSceneY(pointTopElev) : surfY,
        surfaceY: surfY,
        radiusM: 0.08,
        props: m.props ?? null,
        featureId: m.id,
        kind: 'spew',
        surfaceElevM: m.surfaceElevM,
        topElevM: pointTopElev != null && pointTopElev > 0 ? pointTopElev : undefined,
        bottomElevM: pointTopElev != null && pointTopElev > 0 ? pointTopElev : undefined,
      });
      if (pointDims) root.add(pointDims);
      continue;
    }
    const topY = sewerAbs
      ? elevToSceneY(m.topElevM!)
      : valveOnPipe
        ? surfY - m.depthM + h / 2
        : topAtGrade
          ? surfY
          : surfY + h;
    const centerY = sewerAbs
      ? (elevToSceneY(m.topElevM!) + elevToSceneY(m.bottomElevM!)) / 2
      : valveOnPipe
        ? surfY - m.depthM
        : topAtGrade
          ? surfY - h / 2
          : surfY + h / 2;
    const halfW = Math.max(widthM, lengthM) / 2;
    const geo =
      isSewerManhole
        ? new THREE.CylinderGeometry(side / 2, side / 2, h, 24)
        : new THREE.BoxGeometry(widthM, h, lengthM);
    const bodyMaterial = new THREE.MeshStandardMaterial({
      color: featureColor,
      metalness: 0.15,
      roughness: 0.55,
      transparent: opacity < 0.99,
      opacity,
      side: THREE.DoubleSide,
      depthWrite: true,
    });
    // 하수맨홀 원기둥: 옆면 불투명도 50%. 윗면·아랫면은 기존 투명도
    const sideMaterial = isSewerManhole
      ? new THREE.MeshStandardMaterial({
          color: featureColor,
          metalness: 0.15,
          roughness: 0.55,
          transparent: true,
          opacity: 0.5,
          side: THREE.DoubleSide,
          depthWrite: false,
        })
      : bodyMaterial;
    const mesh = new THREE.Mesh(
      geo,
      isSewerManhole ? [sideMaterial, bodyMaterial, bodyMaterial] : bodyMaterial
    );
    mesh.position.set(lx, centerY, lz);
    if (
      sizedBox &&
      m.angleDeg != null &&
      Number.isFinite(m.angleDeg)
    ) {
      mesh.rotation.y = -THREE.MathUtils.degToRad(m.angleDeg);
    }
    mesh.userData[MANHOLE_MESH_KEY] = true;
    mesh.userData.isFill = true;
    mesh.userData.manholeId = m.id;
    mesh.userData.featureId = m.id;
    mesh.userData.tooltipLayer = layerKor || '시설';
    mesh.userData.tooltipLabel = String(m.label ?? '').trim() || m.id;
    mesh.userData.tooltipProps = m.props ?? null;
    mesh.userData.tooltipFieldsTable = m.fieldsTable || null;
    mesh.renderOrder = 3;
    root.add(mesh);

    // 윗면 테두리
    const rimPts = isSewerManhole
      ? Array.from({ length: 32 }, (_, i) => {
          const a = (i / 32) * Math.PI * 2;
          return new THREE.Vector3(
            lx + Math.cos(a) * halfW,
            topY + 0.02,
            lz + Math.sin(a) * halfW
          );
        })
      : [
          [-widthM / 2, -lengthM / 2],
          [widthM / 2, -lengthM / 2],
          [widthM / 2, lengthM / 2],
          [-widthM / 2, lengthM / 2],
        ].map(([dx, dz]) => {
          const angle =
            sizedBox && m.angleDeg != null && Number.isFinite(m.angleDeg)
              ? -THREE.MathUtils.degToRad(m.angleDeg)
              : 0;
          const rx = dx! * Math.cos(angle) + dz! * Math.sin(angle);
          const rz = -dx! * Math.sin(angle) + dz! * Math.cos(angle);
          return new THREE.Vector3(lx + rx, topY + 0.02, lz + rz);
        });
    const rim = new THREE.LineLoop(
      new THREE.BufferGeometry().setFromPoints(rimPts),
      new THREE.LineBasicMaterial({
        color: featureColor,
        depthTest: true,
      })
    );
    rim.userData[MANHOLE_MESH_KEY] = true;
    rim.userData.isEdge = true;
    rim.userData.manholeId = m.id;
    rim.userData.featureId = m.id;
    rim.raycast = () => {};
    root.add(rim);

    const isMeter = table === 'wtl_meta_ps';
    // 급수전계량기는 몸통이 지표 위에 있으므로 수직관은 지표에서 급수관로까지 내린다.
    const riserStartDepthM = isMeter ? 0 : h;
    if (
      (isSpot || table === 'swl_bssb_ps' || isMeter) &&
      m.riserToDepthM != null &&
      Number.isFinite(m.riserToDepthM) &&
      m.riserToDepthM > riserStartDepthM + 0.05
    ) {
      const riserH = m.riserToDepthM - riserStartDepthM;
      const riserR = 0.05;
      const riser = new THREE.Mesh(
        new THREE.CylinderGeometry(riserR, riserR, riserH, 16),
        new THREE.MeshStandardMaterial({
          color: m.riserColor || '#F08B5A',
          metalness: 0.15,
          roughness: 0.55,
          side: THREE.DoubleSide,
        })
      );
      riser.position.set(lx, surfY - riserStartDepthM - riserH / 2, lz);
      riser.userData[MANHOLE_MESH_KEY] = true;
      riser.userData.isFill = true;
      riser.userData.manholeId = m.id;
      riser.userData.featureId = m.id;
      riser.userData.tooltipLayer = isMeter
        ? '급수관로'
        : String(m.riserLayer ?? '').trim() || '하수연결관';
      riser.userData.tooltipLabel = String(m.label ?? '').trim() || m.id;
      riser.renderOrder = 3;
      root.add(riser);
    }

    if (opts.symbolStyleName) {
      attachSymbolOnTop(
        root,
        splitSymbolStyleName(m.fieldsTable, m.styleCode, opts.symbolStyleName),
        lx,
        topY,
        lz,
        side,
        m.styleCode,
        m.id
      );
    }

    if (isSewerManhole) {
      const dims = createSewerManholeHoverDims({
        lx,
        lz,
        topY,
        bottomY: topY - h,
        surfaceY: surfY,
        radiusM: side / 2,
        props: m.props ?? null,
        featureId: m.id,
      });
      if (dims) root.add(dims);
    } else if (isSpot || isSpew) {
      const dims = createSpotSpewHoverDims({
        lx,
        lz,
        topY,
        bottomY: topY - h,
        surfaceY: surfY,
        radiusM: Math.max(widthM, lengthM) / 2,
        props: m.props ?? null,
        featureId: m.id,
        kind: isSpot ? 'spot' : 'spew',
        surfaceElevM: m.surfaceElevM,
        topElevM: m.topElevM,
        bottomElevM:
          isSpot && m.surfaceElevM != null && Number.isFinite(m.surfaceElevM)
            ? m.surfaceElevM - h
            : m.bottomElevM,
      });
      if (dims) root.add(dims);
    }

    const labelText = m.label?.trim();
    if (labelText) {
      const mid = new THREE.Vector3(lx, centerY, lz);
      const faceOut = new THREE.Vector3(1, 0, 0);
      const labelMesh = createAttachedFeatureLabel(labelText, mid, faceOut, halfW);
      labelMesh.userData.featureId = m.id;
      labelMesh.userData.isFill = true;
      root.add(labelMesh);
    }
  }

  return root;
}
