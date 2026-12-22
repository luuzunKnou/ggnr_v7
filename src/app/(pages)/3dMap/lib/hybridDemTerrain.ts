/**
 * Ion(또는 기타) 베이스 지형 + 드론 DEM 구간만 덮어쓰기.
 * DEM과 안 겹치는 타일·DEM 샘플 실패 타일은 베이스 requestTileGeometry 를 그대로 사용한다.
 * DEM이 조금만 걸친 큰 타일 전체를 0 고도로 덮지 않도록, 베이스 고도를 같은 레벨에서 샘플한 뒤 DEM만 덮는다.
 */

type CesiumNS = typeof import('cesium');
type TerrainProvider = import('cesium').TerrainProvider;
type Request = import('cesium').Request;

export type DemGridMeta = {
  west: number;
  south: number;
  east: number;
  north: number;
  width: number;
  height: number;
  xRes: number;
  yRes: number;
  nodata?: number | null;
};

export type HybridDemTerrainOptions = {
  Cesium: CesiumNS;
  base: TerrainProvider;
  demName: string;
  dataSource: 'local' | 'nas';
  west: number;
  south: number;
  east: number;
  north: number;
  /** DEM 높이 격자 (NaN = DEM 밖). row-major */
  fetchDemHeights: (opts: {
    west: number;
    south: number;
    east: number;
    north: number;
    width: number;
    height: number;
  }) => Promise<Float32Array>;
  tileWidth?: number;
  tileHeight?: number;
};

/** 서버 Float32 격자를 타일 범위로 이중선형 샘플 */
export function sampleDemGridToTile(
  data: Float32Array,
  meta: DemGridMeta,
  opts: { west: number; south: number; east: number; north: number; width: number; height: number }
): Float32Array {
  const { west, south, east, north, width, height } = opts;
  const out = new Float32Array(width * height);
  const nodata = meta.nodata ?? null;
  const isNd = (v: number) =>
    !Number.isFinite(v) || (nodata != null && Math.abs(v - nodata) < 1e-3);

  for (let row = 0; row < height; row++) {
    const v = row / Math.max(1, height - 1);
    const lat = north + (south - north) * v;
    for (let col = 0; col < width; col++) {
      const u = col / Math.max(1, width - 1);
      const lon = west + (east - west) * u;
      out[row * width + col] = sampleDemGridPoint(data, meta, lon, lat, isNd);
    }
  }
  return out;
}

/** 단일 lon/lat DEM 고도 (밖·nodata = NaN) */
export function sampleDemGridPoint(
  data: Float32Array,
  meta: DemGridMeta,
  lon: number,
  lat: number,
  isNd?: (v: number) => boolean
): number {
  const nodata = meta.nodata ?? null;
  const nd =
    isNd ??
    ((v: number) => !Number.isFinite(v) || (nodata != null && Math.abs(v - nodata) < 1e-3));
  const colF = (lon - meta.west) / meta.xRes;
  const rowF = (lat - meta.north) / meta.yRes;
  if (colF < 0 || rowF < 0 || colF > meta.width - 1 || rowF > meta.height - 1) {
    return Number.NaN;
  }
  const c0 = Math.floor(colF);
  const r0 = Math.floor(rowF);
  const c1 = Math.min(c0 + 1, meta.width - 1);
  const r1 = Math.min(r0 + 1, meta.height - 1);
  const tx = colF - c0;
  const ty = rowF - r0;
  const v00 = data[r0 * meta.width + c0]!;
  const v10 = data[r0 * meta.width + c1]!;
  const v01 = data[r1 * meta.width + c0]!;
  const v11 = data[r1 * meta.width + c1]!;
  if (nd(v00) || nd(v10) || nd(v01) || nd(v11)) return Number.NaN;
  const a = v00 * (1 - tx) + v10 * tx;
  const b = v01 * (1 - tx) + v11 * tx;
  return a * (1 - ty) + b * ty;
}

function rectIntersectsDegrees(
  Cesium: CesiumNS,
  tile: import('cesium').Rectangle,
  west: number,
  south: number,
  east: number,
  north: number
): boolean {
  const dem = Cesium.Rectangle.fromDegrees(west, south, east, north);
  return Cesium.Rectangle.intersection(tile, dem) != null;
}

/** 타일 면적 대비 DEM 교차 비율 (대략) */
function demCoverageRatio(
  Cesium: CesiumNS,
  tile: import('cesium').Rectangle,
  west: number,
  south: number,
  east: number,
  north: number
): number {
  const dem = Cesium.Rectangle.fromDegrees(west, south, east, north);
  const hit = Cesium.Rectangle.intersection(tile, dem);
  if (!hit) return 0;
  const tileArea = Math.max(
    1e-20,
    (tile.east - tile.west) * (tile.north - tile.south)
  );
  return ((hit.east - hit.west) * (hit.north - hit.south)) / tileArea;
}

function fillMissingHeights(buffer: Float32Array, width: number): number {
  let missing = 0;
  const n = buffer.length;
  for (let i = 0; i < n; i++) {
    if (!Number.isFinite(buffer[i]!)) missing++;
  }
  if (missing === 0 || missing === n) return missing;

  // 주변 유효값으로 단순 채움 (최대 3회)
  for (let pass = 0; pass < 3; pass++) {
    let changed = 0;
    const copy = buffer.slice();
    for (let i = 0; i < n; i++) {
      if (Number.isFinite(copy[i]!)) continue;
      let sum = 0;
      let cnt = 0;
      for (const j of [i - 1, i + 1, i - width, i + width]) {
        if (j < 0 || j >= n) continue;
        const v = copy[j]!;
        if (Number.isFinite(v)) {
          sum += v;
          cnt++;
        }
      }
      if (cnt) {
        buffer[i] = sum / cnt;
        changed++;
      }
    }
    if (!changed) break;
  }
  missing = 0;
  for (let i = 0; i < n; i++) {
    if (!Number.isFinite(buffer[i]!)) missing++;
  }
  return missing;
}

function decodeHeightsBase64(b64: string, expectLen: number): Float32Array {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  const f = new Float32Array(bytes.buffer);
  if (f.length === expectLen) return f;
  const out = new Float32Array(expectLen);
  out.set(f.subarray(0, Math.min(f.length, expectLen)));
  return out;
}

/**
 * TerrainProvider 호환 래퍼 (Cesium이 duck-typing 으로 사용).
 */
export function createHybridDemTerrainProvider(
  opts: HybridDemTerrainOptions
): TerrainProvider {
  const {
    Cesium,
    base,
    west,
    south,
    east,
    north,
    fetchDemHeights,
    tileWidth = 65,
    tileHeight = 65,
  } = opts;

  const tilingScheme = base.tilingScheme;

  const provider = {
    get errorEvent() {
      return base.errorEvent;
    },
    get credit() {
      return base.credit;
    },
    get tilingScheme() {
      return tilingScheme;
    },
    get hasWaterMask() {
      return base.hasWaterMask;
    },
    get hasVertexNormals() {
      return false;
    },
    get availability() {
      return base.availability;
    },
    getLevelMaximumGeometricError(level: number) {
      return base.getLevelMaximumGeometricError(level);
    },
    getTileDataAvailable(x: number, y: number, level: number) {
      return base.getTileDataAvailable?.(x, y, level) ?? undefined;
    },
    loadTileDataAvailability(x: number, y: number, level: number) {
      return base.loadTileDataAvailability?.(x, y, level);
    },
    requestTileGeometry(x: number, y: number, level: number, request?: Request) {
      const tileRect = tilingScheme.tileXYToRectangle(x, y, level);
      if (!rectIntersectsDegrees(Cesium, tileRect, west, south, east, north)) {
        return base.requestTileGeometry(x, y, level, request);
      }

      // 저줌에서 DEM이 타일의 아주 일부만 덮으면 전체를 Heightmap 으로 바꾸지 않음
      const coverage = demCoverageRatio(Cesium, tileRect, west, south, east, north);
      if (coverage < 0.002 && level < 14) {
        return base.requestTileGeometry(x, y, level, request);
      }

      const w = tileWidth;
      const h = tileHeight;
      const westDeg = Cesium.Math.toDegrees(tileRect.west);
      const southDeg = Cesium.Math.toDegrees(tileRect.south);
      const eastDeg = Cesium.Math.toDegrees(tileRect.east);
      const northDeg = Cesium.Math.toDegrees(tileRect.north);

      const cartos: import('cesium').Cartographic[] = [];
      for (let row = 0; row < h; row++) {
        const v = row / (h - 1);
        const lat = Cesium.Math.lerp(tileRect.north, tileRect.south, v);
        for (let col = 0; col < w; col++) {
          const u = col / (w - 1);
          const lon = Cesium.Math.lerp(tileRect.west, tileRect.east, u);
          cartos.push(new Cesium.Cartographic(lon, lat));
        }
      }

      const baseTilePromise = Promise.resolve(
        base.requestTileGeometry(x, y, level, request)
      );

      const demPromise = Promise.resolve()
        .then(() =>
          fetchDemHeights({
            west: westDeg,
            south: southDeg,
            east: eastDeg,
            north: northDeg,
            width: w,
            height: h,
          })
        )
        .catch(() => new Float32Array(w * h).fill(Number.NaN));

      // 같은 LOD 레벨에서 베이스 고도 샘플 (MostDetailed 가 실패·지연되면 타일 전체가 0이 되던 문제 방지)
      const baseHeightsPromise = Cesium.sampleTerrain(base, level, cartos).catch(() => cartos);

      return Promise.all([baseTilePromise, demPromise, baseHeightsPromise]).then(
        ([baseTile, demHeights, sampled]) => {
          let demHits = 0;
          const buffer = new Float32Array(w * h);
          for (let i = 0; i < w * h; i++) {
            const demH = demHeights[i];
            if (Number.isFinite(demH)) {
              buffer[i] = demH as number;
              demHits++;
              continue;
            }
            const sh = sampled[i]?.height;
            buffer[i] = Number.isFinite(sh) ? (sh as number) : Number.NaN;
          }

          // DEM 유효 샘플이 거의 없으면 베이스 타일 유지 (타일 bbox만 겹친 경우)
          if (demHits < 4) {
            return baseTile;
          }

          const missing = fillMissingHeights(buffer, w);
          // 베이스 고도조차 많이 비면 깨진 Heightmap 대신 원본 타일
          if (missing > w * h * 0.15) {
            return baseTile;
          }
          // 남은 NaN 은 타일 평균으로
          let sum = 0;
          let cnt = 0;
          for (let i = 0; i < buffer.length; i++) {
            const v = buffer[i]!;
            if (Number.isFinite(v)) {
              sum += v;
              cnt++;
            }
          }
          const fallback = cnt ? sum / cnt : 0;
          for (let i = 0; i < buffer.length; i++) {
            if (!Number.isFinite(buffer[i]!)) buffer[i] = fallback;
          }

          return new Cesium.HeightmapTerrainData({
            buffer,
            width: w,
            height: h,
            childTileMask: 15,
            structure: {
              heightScale: 1.0,
              heightOffset: 0.0,
              elementsPerHeight: 1,
              stride: 1,
              elementMultiplier: 1.0,
              isBigEndian: false,
            },
          });
        }
      );
    },
  };

  return provider as unknown as TerrainProvider;
}

export function decodeDemHeightsBase64(b64: string, len: number): Float32Array {
  return decodeHeightsBase64(b64, len);
}
