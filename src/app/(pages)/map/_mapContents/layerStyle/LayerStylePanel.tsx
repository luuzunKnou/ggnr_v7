'use client';

import React, { useEffect, useState } from 'react';
import { call } from '@/lib/api';
import { cn } from '@/lib/utils';
import {
  USER_LAYER_STYLE_DEFAULTS,
  USER_POINT_SHAPES,
  normalizeUserLayerStyle,
  type UserLayerGeometry,
  type UserLayerStyleSettings,
  type UserPointShape,
} from '@/lib/userLayerStyleSld';
import { notifyUserLayerStyleChanged } from './userLayerStyleEvents';

type DefineField = {
  define_field_name?: string | null;
  define_field_kor_name?: string | null;
  define_field_type?: string | null;
};

type Tab = 'basic' | 'label';

type Form = {
  pointShape: UserPointShape;
  lineColor: string;
  lineWidth: number;
  fillColor: string;
  opacity: number;
  pointSize: number;
  labelField: string;
  labelSize: number;
  labelColor: string;
  labelWeight: 'normal' | 'bold';
  haloColor: string;
  haloWidth: number;
};

const POINT_SHAPE_LABEL: Record<UserPointShape, string> = {
  circle: '원',
  square: '사각형',
  triangle: '삼각형',
  star: '별',
  cross: '십자',
  x: 'X',
};

function toForm(s: UserLayerStyleSettings): Form {
  return {
    pointShape: s.pointShape,
    lineColor: s.lineColor,
    lineWidth: s.lineWidth,
    fillColor: s.fillColor,
    opacity: s.opacity,
    pointSize: s.pointSize,
    labelField: s.label?.field ?? '',
    labelSize: s.label?.size ?? 12,
    labelColor: s.label?.color ?? '#ffffff',
    labelWeight: s.label?.weight ?? 'bold',
    haloColor: s.label?.haloColor ?? '#222222',
    haloWidth: s.label?.haloWidth ?? 2,
  };
}

/** 점 심볼 이미지 상태. pending 이 있으면 «적용» 때 새로 업로드 */
type SymbolState = {
  dataUrl: string;
  pending: { fileName: string; mime: string; base64: string } | null;
};

const SYMBOL_MAX_BYTES = 1024 * 1024;

function fromForm(f: Form, symbolFile: string | null): UserLayerStyleSettings {
  return normalizeUserLayerStyle({
    symbolFile,
    pointShape: f.pointShape,
    lineColor: f.lineColor,
    lineWidth: f.lineWidth,
    fillColor: f.fillColor,
    opacity: f.opacity,
    pointSize: f.pointSize,
    label: f.labelField
      ? {
          field: f.labelField,
          size: f.labelSize,
          color: f.labelColor,
          weight: f.labelWeight,
          haloColor: f.haloColor,
          haloWidth: f.haloWidth,
        }
      : null,
  });
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center gap-2 min-h-[24px]">
      <span className="w-[68px] shrink-0 text-[11px] text-muted-foreground">{label}</span>
      <div className="flex items-center gap-1.5 flex-1 min-w-0">{children}</div>
    </div>
  );
}

const inputCls = 'rounded border border-border px-1.5 py-0.5 text-[12px] bg-background';

/**
 * 레이어 옆 톱니 버튼을 누르면 행 아래에 펼쳐지는 개인 스타일 패널.
 * 저장·초기화는 로그인 사용자 본인에게만 적용되며 전체 설정은 바꾸지 않는다.
 */
export function LayerStylePanel({
  defineTableName,
  onClose,
}: {
  defineTableName: string;
  onClose: () => void;
}) {
  const [tab, setTab] = useState<Tab>('basic');
  const [form, setForm] = useState<Form>(toForm(USER_LAYER_STYLE_DEFAULTS));
  const [geometry, setGeometry] = useState<UserLayerGeometry | undefined>(undefined);
  const [fields, setFields] = useState<DefineField[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [symbol, setSymbol] = useState<SymbolState | null>(null);
  /** 서버에 저장되어 있는 심볼 파일명 (업로드 없이 다시 적용할 때 유지용) */
  const [savedSymbolFile, setSavedSymbolFile] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    setLoading(true);
    const load = async () => {
      try {
        const [res, fieldRes] = await Promise.all([
          call('', 'POST', {
            service: 'userLayerStyleService',
            action: 'getMyLayerStyle',
            params: { layerName: defineTableName },
          }),
          fetch(`/api/config/defineLayer/fields/${encodeURIComponent(defineTableName)}`)
            .then((r) => r.json())
            .catch(() => null),
        ]);
        if (!alive) return;
        const d = (res?.data ?? {}) as {
          success?: boolean;
          geometryType?: UserLayerGeometry;
          settings?: UserLayerStyleSettings | null;
          symbolDataUrl?: string | null;
          error?: string;
        };
        if (!res?.success || !d.success) {
          setMessage({ type: 'err', text: d.error ?? '스타일 정보를 불러오지 못했습니다.' });
        }
        setGeometry(d.geometryType);
        setForm(toForm(d.settings ?? USER_LAYER_STYLE_DEFAULTS));
        const file = d.settings?.symbolFile ?? null;
        setSavedSymbolFile(file);
        setSymbol(file && d.symbolDataUrl ? { dataUrl: d.symbolDataUrl, pending: null } : null);
        const list = (fieldRes?.data ?? []) as DefineField[];
        setFields(list.filter((f) => (f.define_field_type ?? '') !== 'GEOMETRY'));
      } catch (e) {
        if (alive) setMessage({ type: 'err', text: e instanceof Error ? e.message : String(e) });
      } finally {
        if (alive) setLoading(false);
      }
    };
    void load();
    return () => {
      alive = false;
    };
  }, [defineTableName]);

  const set = <K extends keyof Form>(key: K, value: Form[K]) =>
    setForm((prev) => ({ ...prev, [key]: value }));

  // 도형 종류별 항목: 점=모양·크기·테두리·채우기, 선=선 색·두께, 면=테두리·채우기
  const showPoint = geometry === 'POINT';
  const showFill = geometry !== 'LINE';
  const outlineLabel = geometry === 'LINE' ? '선' : '테두리';
  const geometryText =
    geometry === 'POINT' ? '점 레이어' : geometry === 'LINE' ? '선 레이어' : geometry === 'POLYGON' ? '면 레이어' : '';

  const handlePickSymbol = (file: File | undefined) => {
    if (!file) return;
    if (!/\.(png|svg)$/i.test(file.name)) {
      setMessage({ type: 'err', text: 'png 또는 svg 이미지만 올릴 수 있습니다.' });
      return;
    }
    if (file.size > SYMBOL_MAX_BYTES) {
      setMessage({ type: 'err', text: '이미지 크기는 1MB 이하여야 합니다.' });
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result ?? '');
      const base64 = dataUrl.split(',')[1] ?? '';
      if (!base64) {
        setMessage({ type: 'err', text: '이미지를 읽지 못했습니다.' });
        return;
      }
      setSymbol({ dataUrl, pending: { fileName: file.name, mime: file.type, base64 } });
      setMessage(null);
    };
    reader.onerror = () => setMessage({ type: 'err', text: '이미지를 읽지 못했습니다.' });
    reader.readAsDataURL(file);
  };

  const handleApply = async () => {
    setBusy(true);
    setMessage(null);
    try {
      const keepFile = symbol && !symbol.pending ? savedSymbolFile : null;
      const res = await call('', 'POST', {
        service: 'userLayerStyleService',
        action: 'saveMyLayerStyle',
        params: {
          layerName: defineTableName,
          settings: fromForm(form, keepFile),
          symbolUpload: symbol?.pending ?? undefined,
        },
      });
      const d = (res?.data ?? {}) as { success?: boolean; error?: string; symbolFile?: string | null };
      if (!res?.success || !d.success) {
        throw new Error(d.error ?? '적용하지 못했습니다.');
      }
      setSavedSymbolFile(d.symbolFile ?? null);
      setSymbol((prev) => (d.symbolFile && prev ? { ...prev, pending: null } : null));
      notifyUserLayerStyleChanged(defineTableName);
      setMessage({ type: 'ok', text: '적용했습니다.' });
    } catch (e) {
      setMessage({ type: 'err', text: e instanceof Error ? e.message : String(e) });
    } finally {
      setBusy(false);
    }
  };

  const handleReset = async () => {
    if (!window.confirm('이 레이어의 내 스타일을 초기화할까요? 기본 스타일로 돌아갑니다.')) return;
    setBusy(true);
    setMessage(null);
    try {
      const res = await call('', 'POST', {
        service: 'userLayerStyleService',
        action: 'resetMyLayerStyle',
        params: { layerName: defineTableName },
      });
      const d = (res?.data ?? {}) as { success?: boolean; error?: string };
      if (!res?.success || !d.success) {
        throw new Error(d.error ?? '초기화하지 못했습니다.');
      }
      setForm(toForm(USER_LAYER_STYLE_DEFAULTS));
      setSymbol(null);
      setSavedSymbolFile(null);
      notifyUserLayerStyleChanged(defineTableName);
      setMessage({ type: 'ok', text: '초기화했습니다.' });
    } catch (e) {
      setMessage({ type: 'err', text: e instanceof Error ? e.message : String(e) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-1 mb-2 rounded border border-border bg-muted/30 p-2 space-y-2 text-left">
      <div className="flex gap-1 border-b border-border pb-1">
        {(
          [
            ['basic', '기본'],
            ['label', '라벨'],
          ] as const
        ).map(([key, text]) => (
          <button
            key={key}
            type="button"
            onClick={() => setTab(key)}
            className={cn(
              'px-2 py-0.5 text-[12px] rounded',
              tab === key ? 'bg-[#0ea5e9] text-white' : 'text-muted-foreground hover:text-foreground'
            )}
          >
            {text}
          </button>
        ))}
        {geometryText && (
          <span className="ml-auto self-center text-[11px] text-muted-foreground">{geometryText}</span>
        )}
      </div>

      {loading ? (
        <p className="text-[12px] text-muted-foreground">불러오는 중...</p>
      ) : tab === 'basic' ? (
        <div className="space-y-1.5">
          {showPoint && !symbol && (
            <Row label="점 모양">
              <select
                value={form.pointShape}
                onChange={(e) => set('pointShape', e.target.value as UserPointShape)}
                className={inputCls}
              >
                {USER_POINT_SHAPES.map((s) => (
                  <option key={s} value={s}>
                    {POINT_SHAPE_LABEL[s]}
                  </option>
                ))}
              </select>
            </Row>
          )}
          {showPoint && (
            <Row label="이미지">
              {symbol && (
                <img
                  src={symbol.dataUrl}
                  alt=""
                  className="h-6 w-6 shrink-0 rounded border border-border bg-white object-contain"
                />
              )}
              <label className="cursor-pointer rounded border border-border px-1.5 py-0.5 text-[11px] hover:bg-muted">
                {symbol ? '변경' : '선택'}
                <input
                  type="file"
                  accept=".png,.svg,image/png,image/svg+xml"
                  className="hidden"
                  onChange={(e) => {
                    handlePickSymbol(e.target.files?.[0]);
                    e.target.value = '';
                  }}
                />
              </label>
              {symbol && (
                <button
                  type="button"
                  onClick={() => setSymbol(null)}
                  className="rounded border border-border px-1.5 py-0.5 text-[11px] hover:bg-muted"
                >
                  제거
                </button>
              )}
              {!symbol && <span className="text-[10px] text-muted-foreground">png·svg 1MB 이하</span>}
            </Row>
          )}
          {showPoint && (
            <Row label="점 크기">
              <input
                type="number"
                min={1}
                max={40}
                value={form.pointSize}
                onChange={(e) => set('pointSize', Number(e.target.value))}
                className={cn(inputCls, 'w-20')}
              />
            </Row>
          )}
          {!(showPoint && symbol) && (
            <Row label={`${outlineLabel} 색`}>
              <input
                type="color"
                value={form.lineColor}
                onChange={(e) => set('lineColor', e.target.value)}
                className="h-6 w-10 cursor-pointer rounded border border-border"
              />
            </Row>
          )}
          {!(showPoint && symbol) && (
            <Row label={`${outlineLabel} 두께`}>
              <input
                type="number"
                min={0}
                max={10}
                step={0.5}
                value={form.lineWidth}
                onChange={(e) => set('lineWidth', Number(e.target.value))}
                className={cn(inputCls, 'w-20')}
              />
            </Row>
          )}
          {showFill && !(showPoint && symbol) && (
            <Row label="채우기 색">
              <input
                type="color"
                value={form.fillColor}
                onChange={(e) => set('fillColor', e.target.value)}
                className="h-6 w-10 cursor-pointer rounded border border-border"
              />
            </Row>
          )}
          <Row label="투명도">
            <input
              type="range"
              min={0}
              max={100}
              value={form.opacity}
              onChange={(e) => set('opacity', Number(e.target.value))}
              className="min-w-0 flex-1"
            />
            <span className="w-9 shrink-0 text-right text-[11px] tabular-nums">{form.opacity}%</span>
          </Row>
        </div>
      ) : (
        <div className="space-y-1.5">
          <Row label="표시 속성">
            <select
              value={form.labelField}
              onChange={(e) => set('labelField', e.target.value)}
              className={cn(inputCls, 'flex-1 min-w-0')}
            >
              <option value="">라벨 없음</option>
              {fields.map((f) => (
                <option key={f.define_field_name} value={f.define_field_name ?? ''}>
                  {(f.define_field_kor_name ?? f.define_field_name ?? '').trim() || f.define_field_name}
                </option>
              ))}
            </select>
          </Row>
          <fieldset disabled={!form.labelField} className="space-y-1.5 disabled:opacity-50">
            <Row label="글자 크기">
              <input
                type="number"
                min={6}
                max={40}
                value={form.labelSize}
                onChange={(e) => set('labelSize', Number(e.target.value))}
                className={cn(inputCls, 'w-20')}
              />
            </Row>
            <Row label="글자 색">
              <input
                type="color"
                value={form.labelColor}
                onChange={(e) => set('labelColor', e.target.value)}
                className="h-6 w-10 cursor-pointer rounded border border-border"
              />
            </Row>
            <Row label="굵기">
              <select
                value={form.labelWeight}
                onChange={(e) => set('labelWeight', e.target.value as 'normal' | 'bold')}
                className={inputCls}
              >
                <option value="normal">보통</option>
                <option value="bold">굵게</option>
              </select>
            </Row>
            <Row label="외곽선 색">
              <input
                type="color"
                value={form.haloColor}
                onChange={(e) => set('haloColor', e.target.value)}
                className="h-6 w-10 cursor-pointer rounded border border-border"
              />
            </Row>
            <Row label="외곽선 두께">
              <input
                type="number"
                min={0}
                max={5}
                step={0.5}
                value={form.haloWidth}
                onChange={(e) => set('haloWidth', Number(e.target.value))}
                className={cn(inputCls, 'w-20')}
              />
            </Row>
          </fieldset>
        </div>
      )}

      {message && (
        <p className={cn('text-[11px]', message.type === 'ok' ? 'text-[#0ea5e9]' : 'text-red-600')}>
          {message.text}
        </p>
      )}

      <div className="flex items-center justify-end gap-1.5 pt-1 border-t border-border">
        <button
          type="button"
          onClick={handleReset}
          disabled={busy || loading}
          className="px-2 py-0.5 text-[12px] rounded border border-border hover:bg-muted disabled:opacity-50"
        >
          초기화
        </button>
        <button
          type="button"
          onClick={handleApply}
          disabled={busy || loading}
          className="px-2.5 py-0.5 text-[12px] rounded bg-[#0ea5e9] text-white hover:bg-[#0284c7] disabled:opacity-50"
        >
          적용
        </button>
        <button
          type="button"
          onClick={onClose}
          className="px-2 py-0.5 text-[12px] rounded border border-border hover:bg-muted"
        >
          닫기
        </button>
      </div>
    </div>
  );
}
