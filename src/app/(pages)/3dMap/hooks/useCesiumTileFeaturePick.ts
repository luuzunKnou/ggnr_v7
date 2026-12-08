'use client';

import { useCallback, useEffect, useRef, useState, type MutableRefObject } from 'react';
import { getCesium } from '../cesiumLoader';

export type TileFeaturePickResult = {
  layerKey: string | null;
  datasetName: string | null;
  kind: 'pnts' | 'b3dm' | null;
  /** 3D Tiles 1.0 배치 ID / glTF feature id */
  featureId: number;
  properties: Record<string, unknown>;
};

export type CesiumWorldPick = {
  lon: number;
  lat: number;
  height: number;
  feature: TileFeaturePickResult | null;
};

/** 번들이 Cesium을 두 벌 넣으면 instanceof 가 실패하므로 프로퍼티로 판별 */
type TileFeatureLike = {
  tileset: import('cesium').Cesium3DTileset;
  featureId: number;
  getPropertyIds?: () => string[];
  getProperty?: (name: string) => unknown;
  color: import('cesium').Color;
};

export function isTileFeatureLike(obj: unknown): obj is TileFeatureLike {
  if (obj == null || typeof obj !== 'object') return false;
  const o = obj as Record<string, unknown> & {
    constructor?: { name?: string };
    featureId?: unknown;
    tileset?: unknown;
    color?: unknown;
  };
  if (o.constructor?.name === 'Cesium3DTileFeature') {
    return o.tileset != null;
  }
  return (
    o.tileset != null &&
    typeof o.featureId === 'number' &&
    o.color !== undefined
  );
}

function parseLayerKey(layerKey: string | null): {
  kind: 'pnts' | 'b3dm' | null;
  name: string | null;
} {
  if (!layerKey) return { kind: null, name: layerKey };
  const idx = layerKey.indexOf(':');
  if (idx <= 0) return { kind: null, name: layerKey };
  const rawKind = layerKey.slice(0, idx);
  const kind = rawKind === 'pnts' || rawKind === 'b3dm' ? rawKind : null;
  return { kind, name: layerKey.slice(idx + 1) };
}

function asPossibleFeature(item: unknown): unknown {
  if (item == null) return undefined;
  if (isTileFeatureLike(item)) return item;
  if (typeof item === 'object' && item !== null && 'object' in item) {
    const inner = (item as { object?: unknown }).object;
    if (isTileFeatureLike(inner)) return inner;
  }
  return undefined;
}

function layerKindOfFeature(
  feat: TileFeatureLike,
  tilesets: globalThis.Map<string, import('cesium').Cesium3DTileset>
): 'pnts' | 'b3dm' | null {
  try {
    for (const [k, t] of tilesets) {
      if (t === feat.tileset) {
        if (k.startsWith('b3dm:')) return 'b3dm';
        if (k.startsWith('pnts:')) return 'pnts';
        return parseLayerKey(k).kind;
      }
    }
  } catch {
    /* noop */
  }
  return null;
}

/** drill 목록에서 메시(b3dm) 피처를 포인트클라우드보다 우선 */
function findTileFeatureFromDrill(
  drills: unknown[],
  pickSingle: unknown,
  tilesets: globalThis.Map<string, import('cesium').Cesium3DTileset>
): TileFeatureLike | undefined {
  const candidates: TileFeatureLike[] = [];
  for (let i = 0; i < drills.length; i++) {
    const feat = asPossibleFeature(drills[i]);
    if (isTileFeatureLike(feat)) candidates.push(feat);
  }
  const single = asPossibleFeature(pickSingle);
  if (isTileFeatureLike(single) && !candidates.includes(single)) {
    candidates.push(single);
  }
  if (!candidates.length) return undefined;

  const b3dm = candidates.find((f) => layerKindOfFeature(f, tilesets) === 'b3dm');
  if (b3dm) return b3dm;
  const nonPnts = candidates.find((f) => layerKindOfFeature(f, tilesets) !== 'pnts');
  return nonPnts ?? candidates[0];
}

function readFeatureProps(tileFeature: TileFeatureLike): Record<string, unknown> {
  const props: Record<string, unknown> = {};
  try {
    if (typeof tileFeature.getPropertyIds !== 'function') return props;
    const ids = tileFeature.getPropertyIds();
    for (let i = 0; i < ids.length; i++) {
      const id = ids[i];
      props[id] =
        typeof tileFeature.getProperty === 'function'
          ? tileFeature.getProperty(id)
          : undefined;
    }
  } catch {
    /* 배치·메타 없음 */
  }
  return props;
}

/**
 * 3D Tiles(b3dm·pnts) 피처 클릭 선택.
 * Viewer 의 screenSpaceEventHandler 에만 등록.
 * clickCaptureRef 가 있으면 기본 속성 패널 대신 캡처 콜백으로 넘긴다.
 */
export function useCesiumTileFeaturePick(
  viewerRef: MutableRefObject<import('cesium').Viewer | null>,
  viewerReady: boolean,
  tilesetsRef: MutableRefObject<globalThis.Map<string, import('cesium').Cesium3DTileset>>,
  clickCaptureRef?: MutableRefObject<((pick: CesiumWorldPick) => void) | null>,
  capturedFeatureRef?: MutableRefObject<TileFeatureLike | null>
): {
  pickResult: TileFeaturePickResult | null;
  clearPick: () => void;
} {
  const [pickResult, setPickResult] = useState<TileFeaturePickResult | null>(null);
  const lastFeatureRef = useRef<TileFeatureLike | null>(null);

  const clearPick = useCallback(() => {
    const f = lastFeatureRef.current;
    lastFeatureRef.current = null;
    if (f) {
      void getCesium().then((Cesium) => {
        try {
          f.color = Cesium.Color.WHITE;
        } catch {
          /* 타일 언로드 등 */
        }
      });
    }
    setPickResult(null);
  }, []);

  useEffect(() => {
    if (!viewerReady || !viewerRef.current) return;

    let alive = true;
    type ClickCb = import('cesium').ScreenSpaceEventHandler.PositionedEventCallback;
    const restoreLeftClickRef: { prev: ClickCb | undefined } = { prev: undefined };

    void getCesium().then((Cesium) => {
      const viewer = viewerRef.current;
      if (!alive || !viewer || viewer.isDestroyed?.()) return;

      const ssh = viewer.screenSpaceEventHandler;
      restoreLeftClickRef.prev = ssh.getInputAction(
        Cesium.ScreenSpaceEventType.LEFT_CLICK
      ) as ClickCb | undefined;

      const onLeftClick = (click: import('cesium').ScreenSpaceEventHandler.PositionedEvent) => {
        try {
          const v = viewerRef.current;
          if (!v || v.isDestroyed?.()) return;

          const drills = [...(v.scene.drillPick(click.position, 48) as unknown[])];
          const single = v.scene.pick(click.position);
          let tileFeature = findTileFeatureFromDrill(drills, single, tilesetsRef.current);

          if (!tileFeature) {
            const Cesium3DTileFeature = (
              Cesium as {
                Cesium3DTileFeature?: new () => TileFeatureLike;
              }
            ).Cesium3DTileFeature;
            if (Cesium3DTileFeature) {
              for (const item of [...drills, single]) {
                const obj =
                  item && typeof item === 'object' && 'object' in item
                    ? (item as { object?: unknown }).object
                    : item;
                if (obj instanceof Cesium3DTileFeature) {
                  tileFeature = obj as TileFeatureLike;
                  break;
                }
              }
            }
          }

          let cartesian: import('cesium').Cartesian3 | undefined;
          try {
            if (v.scene.pickPositionSupported) {
              cartesian = v.scene.pickPosition(click.position);
            }
          } catch {
            cartesian = undefined;
          }

          const ray = v.camera.getPickRay(click.position);
          if ((!cartesian || !Cesium.defined(cartesian)) && ray) {
            const pickFn = (
              v.scene as {
                pickFromRay?: (
                  r: unknown,
                  objectsToExclude?: unknown,
                  width?: number
                ) =>
                  | {
                      position?: import('cesium').Cartesian3;
                      object?: unknown;
                    }
                  | undefined;
              }
            ).pickFromRay;
            if (typeof pickFn === 'function') {
              try {
                const hit = pickFn.call(v.scene, ray, undefined, 0.5);
                if (hit?.position && Cesium.defined(hit.position)) {
                  cartesian = hit.position;
                }
                if (!tileFeature) {
                  const fromRay = asPossibleFeature(hit?.object);
                  if (isTileFeatureLike(fromRay)) tileFeature = fromRay;
                }
              } catch {
                /* noop */
              }
            }
          }

          if ((!cartesian || !Cesium.defined(cartesian)) && ray) {
            try {
              cartesian = v.scene.globe.pick(ray, v.scene) ?? undefined;
            } catch {
              cartesian = undefined;
            }
          }

          if ((!cartesian || !Cesium.defined(cartesian)) && ray) {
            try {
              cartesian =
                v.camera.pickEllipsoid(click.position, v.scene.globe.ellipsoid) ??
                undefined;
            } catch {
              cartesian = undefined;
            }
          }

          let world: { lon: number; lat: number; height: number } | null = null;
          if (cartesian && Cesium.defined(cartesian)) {
            try {
              const carto = Cesium.Cartographic.fromCartesian(cartesian);
              world = {
                lon: (carto.longitude * 180) / Math.PI,
                lat: (carto.latitude * 180) / Math.PI,
                height: carto.height,
              };
            } catch {
              world = null;
            }
          }

          let featureResult: TileFeaturePickResult | null = null;
          if (tileFeature) {
            let layerKey: string | null = null;
            try {
              for (const [k, t] of tilesetsRef.current) {
                if (t === tileFeature.tileset) {
                  layerKey = k;
                  break;
                }
              }
            } catch {
              layerKey = null;
            }
            const { kind, name: datasetName } = parseLayerKey(layerKey);
            let featureId = -1;
            try {
              featureId = tileFeature.featureId;
            } catch {
              featureId = -1;
            }
            featureResult = {
              layerKey,
              datasetName,
              kind,
              featureId,
              properties: readFeatureProps(tileFeature),
            };
          }

          const capture = clickCaptureRef?.current;
          if (capture) {
            if (!world) return;
            if (capturedFeatureRef) {
              capturedFeatureRef.current = tileFeature ?? null;
            }
            capture({ ...world, feature: featureResult });
            return;
          }

          if (lastFeatureRef.current) {
            try {
              lastFeatureRef.current.color = Cesium.Color.WHITE;
            } catch {
              /* noop */
            }
            lastFeatureRef.current = null;
          }

          if (!tileFeature) {
            setPickResult(null);
            restoreLeftClickRef.prev?.(click);
            return;
          }

          try {
            tileFeature.color = Cesium.Color.fromCssColorString('#f59e0b').withAlpha(0.9);
          } catch {
            /* noop */
          }
          lastFeatureRef.current = tileFeature;
          setPickResult(featureResult);

          restoreLeftClickRef.prev?.(click);
        } catch (err) {
          console.warn('[useCesiumTileFeaturePick] click failed', err);
        }
      };

      ssh.setInputAction(onLeftClick, Cesium.ScreenSpaceEventType.LEFT_CLICK);
    });

    return () => {
      alive = false;
      const f = lastFeatureRef.current;
      lastFeatureRef.current = null;
      if (f) {
        void getCesium().then((Cesium) => {
          try {
            f.color = Cesium.Color.WHITE;
          } catch {
            /* noop */
          }
        });
      }

      const prev = restoreLeftClickRef.prev;
      void getCesium().then((Cesium) => {
        const v = viewerRef.current;
        if (!v || v.isDestroyed?.()) return;
        try {
          const ssh = v.screenSpaceEventHandler;
          if (prev) {
            ssh.setInputAction(prev, Cesium.ScreenSpaceEventType.LEFT_CLICK);
          }
        } catch {
          /* noop */
        }
      });
    };
  }, [viewerReady, viewerRef, tilesetsRef, clickCaptureRef, capturedFeatureRef]);

  return { pickResult, clearPick };
}

export type { TileFeatureLike };
