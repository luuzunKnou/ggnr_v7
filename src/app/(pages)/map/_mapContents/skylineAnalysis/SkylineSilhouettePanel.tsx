'use client';

import { useEffect, useRef } from 'react';
import type { SkylineSilhouette } from '../../../3dMap/CesiumMap';
import {
  SKYLINE_COLOR_BUILDINGS,
  SKYLINE_COLOR_TERRAIN,
} from '../../../3dMap/lib/skylineSample';

/**
 * 방위각–앙각 파노라마 차트(지형 vs 건물).
 * 맵의 3D 선은 보조. 분석 근거는 이 그래프.
 */
export default function SkylineSilhouettePanel({
  silhouette,
  onClose,
}: {
  silhouette: SkylineSilhouette;
  onClose: () => void;
}) {
  const maxOcc = Math.max(0, ...(silhouette.occlusion ?? [0]));

  return (
    <>
      <div className="pointer-events-auto absolute left-3 top-3 z-[30] flex items-start gap-2">
        <div className="rounded-md border border-border/70 bg-background/90 px-2.5 py-1.5 shadow">
          <p className="text-xs font-medium">스카이라인 분석결과</p>
          <p className="text-[10px] text-muted-foreground">
            방위각·앙각 · 최대 가림 {maxOcc.toFixed(1)}°
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="rounded-md border border-border bg-background px-3 py-1.5 text-xs font-medium shadow hover:bg-muted"
        >
          종료
        </button>
      </div>

      <div className="pointer-events-auto absolute bottom-4 right-4 z-[80] w-[min(22rem,calc(100vw-2rem))] rounded-md border border-border bg-background/95 p-2.5 shadow-lg">
        <div className="mb-1.5 flex items-center justify-between gap-2">
          <p className="text-xs font-medium">파노라마 스카이라인</p>
          <p className="text-[10px] text-muted-foreground tabular-nums">
            시야 {Math.round(silhouette.fovDeg)}°
          </p>
        </div>
        <SkylinePanoramaChart silhouette={silhouette} />
        <div className="mt-1.5 flex flex-wrap items-center gap-3 text-[10px] text-muted-foreground">
          <span className="inline-flex items-center gap-1">
            <span
              className="h-0.5 w-3 rounded"
              style={{ background: SKYLINE_COLOR_TERRAIN }}
            />{' '}
            지형 앙각
          </span>
          <span className="inline-flex items-center gap-1">
            <span
              className="h-0.5 w-3 rounded"
              style={{ background: SKYLINE_COLOR_BUILDINGS }}
            />{' '}
            건물 포함
          </span>
        </div>
      </div>
    </>
  );
}

function SkylinePanoramaChart({ silhouette }: { silhouette: SkylineSilhouette }) {
  const ref = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    const ctx = node.getContext('2d');
    if (!ctx) return;
    const w = node.width;
    const h = node.height;
    const {
      elevTerrain = [],
      elevBuildings = [],
      elevMin,
      elevMax,
      pitchMin,
      pitchMax,
    } = silhouette;
    const yMin = elevMin ?? pitchMin;
    const yMax = elevMax ?? pitchMax;
    const span = Math.max(yMax - yMin, 1e-3);
    const n = Math.max(elevTerrain.length, elevBuildings.length);

    ctx.fillStyle = '#f0f9ff';
    ctx.fillRect(0, 0, w, h);
    // 격자
    ctx.strokeStyle = '#e2e8f0';
    ctx.lineWidth = 1;
    for (let g = 1; g < 4; g++) {
      const yy = (h * g) / 4;
      ctx.beginPath();
      ctx.moveTo(0, yy);
      ctx.lineTo(w, yy);
      ctx.stroke();
    }

    const yAt = (p: number) =>
      h - Math.min(1, Math.max(0, (p - yMin) / span)) * h * 0.92;
    const xAt = (i: number) => (i / Math.max(n - 1, 1)) * w;

    const strokeSeries = (arr: number[], color: string, width: number) => {
      if (arr.length < 2) return;
      ctx.beginPath();
      ctx.moveTo(xAt(0), yAt(arr[0]!));
      for (let i = 1; i < arr.length; i++) ctx.lineTo(xAt(i), yAt(arr[i]!));
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      ctx.lineJoin = 'round';
      ctx.stroke();
    };

    strokeSeries(elevTerrain, SKYLINE_COLOR_TERRAIN, 2);
    strokeSeries(elevBuildings, SKYLINE_COLOR_BUILDINGS, 2.5);
  }, [silhouette]);

  return (
    <canvas
      ref={ref}
      width={420}
      height={140}
      className="h-[8.5rem] w-full rounded-sm border border-border/60"
    />
  );
}
