'use client';

import { useEffect, useMemo, useState } from 'react';
import { Loader2, Save } from 'lucide-react';
import { call } from '@/lib/api';
import { Button } from '@/app/shadcnComponents/ui/button';
import { Input } from '@/app/shadcnComponents/ui/input';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/app/shadcnComponents/ui/dialog';

type MyMapStyle = {
  stroke?: string;
  strokeWidth?: number;
  fill?: string;
  fillOpacity?: number;
  pointRadius?: number;
};

type Props = {
  open: boolean;
  tableName: string | null;
  layerTitle?: string;
  onOpenChange: (open: boolean) => void;
  onChanged?: () => void;
};

const DEFAULT_STYLE: Required<MyMapStyle> = {
  stroke: '#2563eb',
  strokeWidth: 1.5,
  fill: '#93c5fd',
  fillOpacity: 0.7,
  pointRadius: 8,
};

function normalizeGeom(geomType: string): 'POINT' | 'LINE' | 'POLYGON' {
  const g = geomType.toUpperCase();
  if (g.includes('POINT')) return 'POINT';
  if (g.includes('LINE')) return 'LINE';
  return 'POLYGON';
}

/** #RRGGBB + 0~1 → rgba (면 투명도만 적용, stroke는 불투명 유지) */
function hexToRgba(hex: string, alpha: number): string {
  const raw = String(hex ?? '').replace('#', '').trim();
  const full =
    raw.length === 3
      ? raw
          .split('')
          .map((c) => c + c)
          .join('')
      : raw;
  if (!/^[0-9a-fA-F]{6}$/.test(full)) return hex;
  const r = parseInt(full.slice(0, 2), 16);
  const g = parseInt(full.slice(2, 4), 16);
  const b = parseInt(full.slice(4, 6), 16);
  const a = Number.isFinite(alpha) ? Math.min(1, Math.max(0, alpha)) : 1;
  return `rgba(${r}, ${g}, ${b}, ${a})`;
}

/** 다크모드에서도 대비 유지 — 테마와 무관한 밝은 지도 배경 */
const PREVIEW_STAGE_STYLE = {
  backgroundColor: '#e8eef5',
  backgroundImage:
    'linear-gradient(45deg, #d7e0ea 25%, transparent 25%), linear-gradient(-45deg, #d7e0ea 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #d7e0ea 75%), linear-gradient(-45deg, transparent 75%, #d7e0ea 75%)',
  backgroundSize: '12px 12px',
  backgroundPosition: '0 0, 0 6px, 6px -6px, -6px 0',
} as const;

export function MyMapStyleModal({ open, tableName, layerTitle, onOpenChange, onChanged }: Props) {
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [geomKind, setGeomKind] = useState<'POINT' | 'LINE' | 'POLYGON'>('POLYGON');
  const [stroke, setStroke] = useState(DEFAULT_STYLE.stroke);
  const [strokeWidth, setStrokeWidth] = useState(DEFAULT_STYLE.strokeWidth);
  const [fill, setFill] = useState(DEFAULT_STYLE.fill);
  const [fillOpacity, setFillOpacity] = useState(DEFAULT_STYLE.fillOpacity);
  const [pointRadius, setPointRadius] = useState(DEFAULT_STYLE.pointRadius);

  useEffect(() => {
    if (!open || !tableName) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    void call('', 'POST', {
      service: 'myMapService',
      action: 'getMyLayer',
      params: { tableName },
    })
      .then((res) => {
        if (cancelled) return;
        const data = res?.data ?? res;
        const layer = data?.layer ?? {};
        const style = (layer?.style ?? {}) as MyMapStyle;
        setGeomKind(normalizeGeom(String(layer?.geomType ?? 'POLYGON')));
        setStroke(String(style.stroke || DEFAULT_STYLE.stroke));
        setStrokeWidth(Number(style.strokeWidth) || DEFAULT_STYLE.strokeWidth);
        setFill(String(style.fill || DEFAULT_STYLE.fill));
        setFillOpacity(
          Number.isFinite(Number(style.fillOpacity))
            ? Number(style.fillOpacity)
            : DEFAULT_STYLE.fillOpacity
        );
        setPointRadius(Number(style.pointRadius) || DEFAULT_STYLE.pointRadius);
      })
      .catch((e) => {
        if (!cancelled) setError(e instanceof Error ? e.message : String(e));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, tableName]);

  const previewStyle = useMemo(() => {
    const sw = Math.max(1, Math.min(strokeWidth, 3));
    if (geomKind === 'LINE') {
      return {
        width: 36,
        height: Math.max(2, sw),
        borderRadius: 9999,
        background: stroke,
      } as const;
    }
    if (geomKind === 'POINT') {
      const size = Math.min(16, Math.max(8, pointRadius * 1.5));
      return {
        width: size,
        height: size,
        borderRadius: 9999,
        background: hexToRgba(fill, fillOpacity),
        border: `${sw}px solid ${stroke}`,
      } as const;
    }
    return {
      width: 28,
      height: 18,
      borderRadius: 2,
      background: hexToRgba(fill, fillOpacity),
      border: `${sw}px solid ${stroke}`,
    } as const;
  }, [fill, fillOpacity, geomKind, pointRadius, stroke, strokeWidth]);

  const save = async () => {
    if (!tableName) return;
    setSaving(true);
    setError(null);
    try {
      await call('', 'POST', {
        service: 'myMapService',
        action: 'updateMyLayer',
        params: {
          tableName,
          style: {
            stroke,
            strokeWidth,
            fill,
            fillOpacity,
            pointRadius,
          },
        },
      });
      onChanged?.();
      onOpenChange(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[80vh] flex-col gap-0 overflow-hidden p-0 sm:max-w-md">
        <DialogHeader className="shrink-0 space-y-1 border-b border-border px-4 py-3 text-left">
          <DialogTitle className="text-sm font-semibold">스타일 설정</DialogTitle>
          <p className="text-[11px] text-muted-foreground">
            {layerTitle?.trim() || tableName || ''}
            {geomKind ? ` · ${geomKind}` : ''}
          </p>
        </DialogHeader>

        <div className="min-h-0 flex-1 space-y-3 overflow-auto px-4 py-3 text-[12px]">
          {loading ? (
            <div className="flex justify-center py-10 text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" />
            </div>
          ) : (
            <>
              {error && (
                <p className="rounded border border-destructive/40 bg-destructive/10 px-2 py-1.5 text-destructive">
                  {error}
                </p>
              )}

              <div className="flex items-center gap-2">
                <span className="shrink-0 text-[11px] text-muted-foreground">미리보기</span>
                <div
                  className="ml-auto flex h-8 w-14 shrink-0 items-center justify-center rounded border border-black/10"
                  style={PREVIEW_STAGE_STYLE}
                >
                  <div style={previewStyle} />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <label className="space-y-1">
                  <span className="text-[11px] text-muted-foreground">선 색</span>
                  <Input
                    type="color"
                    className="h-9 p-1"
                    value={stroke}
                    onChange={(e) => setStroke(e.target.value)}
                  />
                </label>
                {geomKind !== 'LINE' && (
                  <label className="space-y-1">
                    <span className="text-[11px] text-muted-foreground">면 색</span>
                    <Input
                      type="color"
                      className="h-9 p-1"
                      value={fill}
                      onChange={(e) => setFill(e.target.value)}
                    />
                  </label>
                )}
                <label className="space-y-1">
                  <span className="text-[11px] text-muted-foreground">선 두께</span>
                  <Input
                    type="number"
                    min={0.5}
                    max={12}
                    step={0.5}
                    className="h-9 text-[12px]"
                    value={strokeWidth}
                    onChange={(e) => setStrokeWidth(Number(e.target.value) || 1)}
                  />
                </label>
                {geomKind !== 'LINE' && (
                  <label className="space-y-1">
                    <span className="text-[11px] text-muted-foreground">면 투명도 (0~1)</span>
                    <Input
                      type="number"
                      min={0}
                      max={1}
                      step={0.05}
                      className="h-9 text-[12px]"
                      value={fillOpacity}
                      onChange={(e) => {
                        const n = Number(e.target.value);
                        setFillOpacity(Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : 0.7);
                      }}
                    />
                  </label>
                )}
                {geomKind === 'POINT' && (
                  <label className="space-y-1">
                    <span className="text-[11px] text-muted-foreground">점 크기</span>
                    <Input
                      type="number"
                      min={2}
                      max={32}
                      step={1}
                      className="h-9 text-[12px]"
                      value={pointRadius}
                      onChange={(e) => setPointRadius(Number(e.target.value) || 8)}
                    />
                  </label>
                )}
              </div>
            </>
          )}
        </div>

        <DialogFooter className="shrink-0 border-t border-border px-4 py-3 sm:justify-end">
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-8"
            onClick={() => onOpenChange(false)}
          >
            닫기
          </Button>
          <Button
            type="button"
            size="sm"
            className="h-8 gap-1"
            onClick={() => void save()}
            disabled={saving || loading || !tableName}
          >
            {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
            저장
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
