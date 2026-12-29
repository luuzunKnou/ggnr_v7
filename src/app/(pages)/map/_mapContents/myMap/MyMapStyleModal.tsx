'use client';

import { useEffect, useMemo, useState } from 'react';
import { Loader2, Save } from 'lucide-react';
import { call } from '@/lib/api';
import GeoJSON from 'ol/format/GeoJSON';
import type { Geometry } from 'ol/geom';
import { cn } from '@/lib/utils';
import { Button } from '@/app/shadcnComponents/ui/button';
import { Input } from '@/app/shadcnComponents/ui/input';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/app/shadcnComponents/ui/dialog';

import { MyMapPreviewMap } from './MyMapPreviewMap';
/** 자주 쓰는 선·면 색 조합 (누르면 선 색·면 색만 바뀐다) */
const COLOR_PRESETS: Array<{ name: string; stroke: string; fill: string }> = [
  { name: '파랑', stroke: '#2563eb', fill: '#93c5fd' },
  { name: '빨강', stroke: '#dc2626', fill: '#fca5a5' },
  { name: '주황', stroke: '#ea580c', fill: '#fdba74' },
  { name: '보라', stroke: '#7c3aed', fill: '#c4b5fd' },
  { name: '노랑', stroke: '#ca8a04', fill: '#fde047' },
  { name: '청록', stroke: '#0891b2', fill: '#67e8f9' },
  // 항공지도(녹색·회색 지면)에서 잘 보이는 색만 둔다 — 초록·회색은 지면에 묻혀서 뺐다
  { name: '분홍', stroke: '#db2777', fill: '#f9a8d4' },
  { name: '흰색', stroke: '#ffffff', fill: '#f1f5f9' },
];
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
  /** true: 설정 창(MyMapSettingsModal) 안의 탭으로 그린다 — 대화상자 틀·닫기 버튼 없이, 저장해도 창을 닫지 않는다 */
  embedded?: boolean;
};

const DEFAULT_STYLE: Required<MyMapStyle> = {
  stroke: '#2563eb',
  strokeWidth: 2,
  fill: '#93c5fd',
  fillOpacity: 0.5,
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

export function MyMapStyleModal({ open, tableName, layerTitle, onOpenChange, onChanged, embedded = false }: Props) {
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [geomKind, setGeomKind] = useState<'POINT' | 'LINE' | 'POLYGON'>('POLYGON');
  const [stroke, setStroke] = useState(DEFAULT_STYLE.stroke);
  const [strokeWidth, setStrokeWidth] = useState(DEFAULT_STYLE.strokeWidth);
  const [fill, setFill] = useState(DEFAULT_STYLE.fill);
  const [fillOpacity, setFillOpacity] = useState(DEFAULT_STYLE.fillOpacity);
  const [pointRadius, setPointRadius] = useState(DEFAULT_STYLE.pointRadius);
  /** 미리보기 지도에 그릴 이 레이어의 도형 일부 */
  const [previewGeoms, setPreviewGeoms] = useState<Geometry[]>([]);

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

  // 미리보기 지도용 도형 (스타일과 별개로 한 번만 읽는다)
  useEffect(() => {
    if (!open || !tableName) return;
    let cancelled = false;
    void call('', 'POST', { service: 'myMapService', action: 'previewMyLayerGeoms', params: { tableName, limit: 150 } })
      .then((res) => {
        if (cancelled) return;
        const list = ((res?.data ?? res)?.geoms ?? []) as Array<Record<string, unknown>>;
        const fmt = new GeoJSON();
        const out: Geometry[] = [];
        for (const g of list) {
          try {
            out.push(fmt.readGeometry(g, { dataProjection: 'EPSG:4326', featureProjection: 'EPSG:4326' }));
          } catch {
            /* 읽지 못한 도형은 건너뛴다 */
          }
        }
        setPreviewGeoms(out);
      })
      .catch(() => {
        if (!cancelled) setPreviewGeoms([]);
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
      if (embedded) {
        setSaved(true);
        window.setTimeout(() => setSaved(false), 2500);
      } else {
        onOpenChange(false);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  };

  const content = (
    <>
        <DialogHeader className="shrink-0 space-y-1 border-b border-border px-4 py-3 text-left">
          {embedded ? null : (
            <DialogTitle className="text-sm font-semibold">스타일 설정</DialogTitle>
          )}
          <p className="text-[11px] text-muted-foreground">
            {layerTitle?.trim() || tableName || ''}
            {geomKind ? ` · ${geomKind}` : ''}
          </p>
        </DialogHeader>

        <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-auto px-4 py-3 text-[12px]">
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

              <div className="shrink-0 space-y-1">
                <span className="text-[11px] text-muted-foreground">색 조합</span>
                <div className="flex flex-wrap gap-1.5">
                  {COLOR_PRESETS.map((p) => (
                    <button
                      key={p.name}
                      type="button"
                      title={p.name}
                      onClick={() => {
                        setStroke(p.stroke);
                        setFill(p.fill);
                      }}
                      className={cn(
                        'flex h-7 w-9 items-center justify-center rounded border transition-shadow hover:shadow',
                        stroke.toLowerCase() === p.stroke && fill.toLowerCase() === p.fill
                          ? 'border-primary ring-1 ring-primary'
                          : 'border-border'
                      )}
                    >
                      <span
                        className="block h-4 w-6 rounded-sm"
                        style={{ background: p.fill, border: `2px solid ${p.stroke}` }}
                      />
                    </button>
                  ))}
                </div>
              </div>
              <div className="grid shrink-0 grid-cols-2 gap-3">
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
                        setFillOpacity(Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : DEFAULT_STYLE.fillOpacity);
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
              <div className="flex min-h-[240px] flex-1 flex-col gap-1">
                <span className="text-[11px] text-muted-foreground">
                  실제 도형 미리보기{previewGeoms.length > 0 ? ` (${previewGeoms.length.toLocaleString()}건)` : ''}
                </span>
                {previewGeoms.length === 0 ? (
                  <div className="flex flex-1 items-center justify-center rounded border border-dashed border-border bg-muted/30 text-[11px] text-muted-foreground">
                    그릴 도형이 없습니다 (위치가 없는 레이어)
                  </div>
                ) : (
                  <MyMapPreviewMap
                    className="min-h-[220px] flex-1"
                    geometries4326={previewGeoms}
                    stroke={stroke}
                    fill={fill}
                    strokeWidth={strokeWidth}
                    fillOpacity={fillOpacity}
                    pointRadius={pointRadius}
                    focusToggle
                  />
                )}
              </div>
            </>
          )}
        </div>

        <DialogFooter className="shrink-0 border-t border-border px-4 py-3 sm:justify-end">
          {saved && <span className="mr-auto text-[11px] text-emerald-600">저장했습니다</span>}
          {!embedded && (
            <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-8"
            onClick={() => onOpenChange(false)}
          >
            닫기
          </Button>
          )}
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
    </>
  );
  if (embedded) return <div className="flex min-h-0 flex-1 flex-col">{content}</div>;
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[80vh] flex-col gap-0 overflow-hidden p-0 sm:max-w-md">
        {content}
      </DialogContent>
    </Dialog>
  );
}
