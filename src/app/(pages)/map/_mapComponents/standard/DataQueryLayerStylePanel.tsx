'use client'

import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { RefreshCw, Upload, X } from 'lucide-react'
import { call } from '@/lib/api'
import { cn } from '@/lib/utils'
import { getGeoServerBase } from '@/lib/geoserverUrl'
import { normalizeGeoServerSymbolUrl } from '@/lib/geoserverSymbolPath'
import type { GeometryType, StyleProps } from '@/lib/geoserverStyleUtils'
import {
  Dialog,
  DialogContent,
  DialogTitle,
} from '@/app/shadcnComponents/ui/dialog'
import { useMapContext } from '../MapContext'
import { getLegendGraphicUrl, refreshServiceWmsLayer } from '../layerFactory/serviceLayerFactory'

type StyleFormGeom = GeometryType | 'SYMBOL'
type StyleTab = 'basic' | 'label'

const GEOSERVER_URL = getGeoServerBase()

const DEFAULT_PROPS: StyleProps = {
  fillColor: '#808080',
  strokeColor: '#000000',
  strokeWidth: 1,
  opacity: 0.7,
  strokeOpacity: 1,
  labelField: '',
  size: 14,
  markSize: 10,
}

const POINT_SHAPES: { value: string; label: string }[] = [
  { value: 'circle', label: '원형' },
  { value: 'square', label: '사각형' },
  { value: 'triangle', label: '삼각형' },
  { value: 'cross', label: '십자' },
  { value: 'star', label: '별' },
]

const FIGMA_ACCENT = '#1b97b6'

/** 연한 슬레이트 + 약한 라운드·외곽선 */
const fieldBoxClass =
  'h-7 w-full rounded-[3px] border border-slate-200/80 bg-white px-2 text-[12px] text-[#1a1a1a] shadow-xs outline-none focus:ring-1 focus:ring-primary/30 disabled:cursor-not-allowed disabled:opacity-60 dark:border-border dark:bg-background dark:text-foreground'

function normalizeHex6(raw: string): string | null {
  const t = raw.trim()
  const m6 = /^#([0-9a-fA-F]{6})([0-9a-fA-F]{2})?$/.exec(t)
  if (m6) return `#${m6[1]}`
  const m3 = /^#([0-9a-fA-F]{3})$/.exec(t)
  if (m3) {
    const [r, g, b] = m3[1].split('')
    return `#${r}${r}${g}${g}${b}${b}`
  }
  return null
}

/** 브라우저 기본 영문 «파일 선택» 대신 점선 박스 */
function ImageFileField({
  disabled,
  fileName,
  onPick,
  onClear,
}: {
  disabled?: boolean
  fileName?: string | null
  onPick: (file: File | null) => void
  onClear?: () => void
}) {
  const inputId = React.useId()
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <label
        htmlFor={inputId}
        className={cn(
          'flex min-h-[36px] w-full cursor-pointer items-center gap-2 rounded-[3px] border border-dashed border-[#d4d4d4] bg-[#fafafa] px-2.5 py-1.5 transition-colors hover:border-[#bdbdbd] hover:bg-[#f5f5f5] dark:border-border dark:bg-background',
          disabled && 'pointer-events-none cursor-not-allowed opacity-60'
        )}
      >
        <Upload className="size-3.5 shrink-0 text-[#8a8a8a]" strokeWidth={2} aria-hidden />
        <span
          className={cn(
            'min-w-0 flex-1 truncate text-[11px]',
            fileName ? 'font-medium text-[#1a1a1a] dark:text-foreground' : 'text-[#8a8a8a]'
          )}
        >
          {fileName?.trim() || 'png · jpg · svg 등 이미지 선택'}
        </span>
        <input
          id={inputId}
          type="file"
          accept="image/*,.png,.jpg,.jpeg,.gif,.webp,.bmp,.svg"
          disabled={disabled}
          className="sr-only"
          onChange={(e) => {
            const f = e.target.files?.[0] ?? null
            onPick(f)
            e.target.value = ''
          }}
        />
      </label>
      {fileName && onClear && !disabled ? (
        <button
          type="button"
          className="self-start text-[10px] text-[var(--layer-accent)] underline"
          style={{ ['--layer-accent' as string]: FIGMA_ACCENT }}
          onClick={onClear}
        >
          지우기
        </button>
      ) : null}
    </div>
  )
}

function toKoreanError(raw: unknown, fallback: string): string {
  const msg = typeof raw === 'string' ? raw.trim() : raw instanceof Error ? raw.message.trim() : ''
  if (!msg) return fallback
  if (/[가-힣]/.test(msg)) return msg
  if (/not found|404/i.test(msg)) return '스타일을 찾을 수 없습니다.'
  if (/forbidden|401|403|unauthorized/i.test(msg)) return '스타일을 수정할 권한이 없습니다.'
  if (/timeout|network|fetch/i.test(msg)) return '서버 연결에 실패했습니다.'
  if (/editable|complex|unsupported/i.test(msg)) return '이 형식의 스타일은 여기서 수정할 수 없습니다.'
  return fallback
}

/** 현재 채우기·테두리 색을 반영한 점 모양 미리보기 */
function PointShapeIcon({
  shape,
  fill,
  stroke,
}: {
  shape: string
  fill: string
  stroke: string
}) {
  const f = normalizeHex6(fill) ?? '#919191'
  const s = normalizeHex6(stroke) ?? '#1a1a1a'
  if (shape === 'square') {
    return (
      <span
        className="block size-[18px] rounded-[1px] border-2"
        style={{ backgroundColor: f, borderColor: s }}
        aria-hidden
      />
    )
  }
  if (shape === 'triangle') {
    return (
      <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden className="shrink-0">
        <path
          d="M10 1.5 L18.5 17.5 H1.5 Z"
          fill={f}
          stroke={s}
          strokeWidth="1.5"
          strokeLinejoin="round"
        />
      </svg>
    )
  }
  if (shape === 'cross') {
    return (
      <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden className="shrink-0">
        <path
          d="M6.5 2h5v4.5H16v5h-4.5V16h-5v-4.5H2v-5h4.5V2Z"
          fill={f}
          stroke={s}
          strokeWidth="1"
        />
      </svg>
    )
  }
  if (shape === 'star') {
    return (
      <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden className="shrink-0">
        <path
          d="M10 1.2l2.3 5 5.4.6-4.1 3.7 1.1 5.3L10 13.4 5.3 15.8l1.1-5.3L2.3 6.8l5.4-.6L10 1.2Z"
          fill={f}
          stroke={s}
          strokeWidth="1.1"
          strokeLinejoin="round"
        />
      </svg>
    )
  }
  return (
    <span
      className="block size-[18px] rounded-full border-2"
      style={{ backgroundColor: f, borderColor: s }}
      aria-hidden
    />
  )
}

/** 한 줄 최대 6개(없음 포함). 넘치면 오래된 색 제거, 줄바꿈 없음 */
const COLOR_HISTORY_SLOT = 6

function pushColorHistory(prev: string[], nextRaw: string, max: number): string[] {
  const next = (normalizeHex6(nextRaw) ?? nextRaw).toUpperCase()
  return [next, ...prev.filter((c) => c.toUpperCase() !== next)].slice(0, max)
}

function isLightHex(raw: string): boolean {
  const h = normalizeHex6(raw)
  if (!h) return false
  const r = parseInt(h.slice(1, 3), 16)
  const g = parseInt(h.slice(3, 5), 16)
  const b = parseInt(h.slice(5, 7), 16)
  return (r * 299 + g * 587 + b * 114) / 1000 > 200
}

/** 라벨은 칸 위 · 칸 안은 현재색 / 선 / 예전 색 */
function ColorCard({
  label,
  value,
  disabled,
  onChange,
  preview = 'fill',
  pointShape = 'circle',
  noneSelected,
  onNone,
}: {
  label: string
  value: string
  disabled?: boolean
  onChange: (v: string) => void
  /** fill=사각 채움, stroke=점 모양 외곽선 */
  preview?: 'fill' | 'stroke'
  pointShape?: string
  noneSelected?: boolean
  onNone?: () => void
}) {
  const hex = (normalizeHex6(value) ?? '#919191').toUpperCase()
  /** «없음»이 있으면 맨 끝 자리 비워 두고 색 이력만 채움 */
  const historyCap = onNone ? COLOR_HISTORY_SLOT - 1 : COLOR_HISTORY_SLOT
  const [history, setHistory] = React.useState<string[]>(() => [hex])
  const [hexDraft, setHexDraft] = React.useState(hex)
  const lastHistoryRef = React.useRef(hex)
  const historyTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null)

  React.useEffect(() => {
    setHexDraft(hex)
  }, [hex])

  React.useEffect(() => {
    setHistory((prev) => prev.slice(0, historyCap))
  }, [historyCap])

  React.useEffect(() => {
    return () => {
      if (historyTimerRef.current) clearTimeout(historyTimerRef.current)
    }
  }, [])

  const previewColor = (raw: string) => {
    const next = normalizeHex6(raw)
    if (!next) return
    onChange(next)
  }

  const commitColor = (raw: string) => {
    const next = normalizeHex6(raw)
    if (!next) return
    onChange(next)
    const key = next.toUpperCase()
    if (key === lastHistoryRef.current.toUpperCase()) return
    lastHistoryRef.current = next
    setHistory((prev) => pushColorHistory(prev, next, historyCap))
  }

  const onPickerMoving = (raw: string) => {
    previewColor(raw)
    if (historyTimerRef.current) clearTimeout(historyTimerRef.current)
    historyTimerRef.current = setTimeout(() => {
      commitColor(raw)
    }, 400)
  }

  const flushPickerCommit = (raw: string) => {
    if (historyTimerRef.current) clearTimeout(historyTimerRef.current)
    historyTimerRef.current = null
    commitColor(raw)
  }

  const pickerHex = noneSelected ? '#FFFFFF' : hex
  const strokeBackdrop = isLightHex(hex) ? '#5c5c5c' : '#f3f3f3'
  const strokeFill = isLightHex(hex) ? '#5c5c5c' : '#f3f3f3'

  return (
    <div className={cn('min-w-0 flex-1', disabled && 'pointer-events-none opacity-60')}>
      <p className="mb-1.5 text-[11px] font-medium text-[#62748e]">{label}</p>
      <div className="overflow-hidden rounded-[4px] border border-[#e8e8e8] bg-white shadow-[0_1px_0_rgba(0,0,0,0.02)]">
        <div className="flex items-center gap-2 p-2">
          <label className="relative size-9 shrink-0 cursor-pointer">
            {preview === 'stroke' ? (
              noneSelected ? (
                <span
                  className="relative flex size-9 items-center justify-center overflow-hidden rounded-[4px] border border-[#d4d4d4] bg-white"
                  aria-hidden
                >
                  <span className="absolute inset-x-1 top-1/2 h-0.5 -translate-y-1/2 rotate-45 bg-[#ef4444]" />
                </span>
              ) : (
                <span
                  className="flex size-9 items-center justify-center rounded-[4px]"
                  style={{ backgroundColor: strokeBackdrop }}
                  aria-hidden
                >
                  <PointShapeIcon shape={pointShape} fill={strokeFill} stroke={hex} />
                </span>
              )
            ) : (
              <span
                className="block size-9 rounded-[4px] border border-black/10 shadow-xs"
                style={{ backgroundColor: hex }}
                aria-hidden
              />
            )}
            <input
              type="color"
              value={pickerHex}
              disabled={disabled}
              onInput={(e) => onPickerMoving((e.target as HTMLInputElement).value)}
              onChange={(e) => onPickerMoving(e.target.value)}
              onBlur={(e) => flushPickerCommit(e.target.value)}
              className="absolute inset-0 cursor-pointer opacity-0"
              title={label}
            />
          </label>
          <input
            type="text"
            value={noneSelected ? '없음' : hexDraft}
            disabled={disabled}
            onChange={(e) => {
              const raw = e.target.value
              setHexDraft(raw)
              const next = normalizeHex6(raw)
              if (next) previewColor(next)
            }}
            onBlur={() => {
              if (noneSelected) return
              const next = normalizeHex6(hexDraft)
              if (next) commitColor(next)
              else setHexDraft(hex)
            }}
            onKeyDown={(e) => {
              if (e.key !== 'Enter') return
              e.preventDefault()
              if (noneSelected) return
              const next = normalizeHex6(hexDraft)
              if (next) commitColor(next)
              else setHexDraft(hex)
            }}
            className="h-8 min-w-0 flex-1 rounded-[3px] border border-[#ededed] bg-[#fafafa] px-2 text-center text-[11px] font-medium tabular-nums tracking-tight text-[#1a1a1a] outline-none focus:border-[var(--layer-accent)] focus:bg-white"
            style={{ ['--layer-accent' as string]: FIGMA_ACCENT }}
          />
        </div>
        <div className="h-px bg-[#e8e8e8]" aria-hidden />
        <div className="flex h-8 flex-nowrap items-center gap-1.5 overflow-hidden px-2 py-1.5">
          {history.slice(0, historyCap).map((c) => {
            const active = !noneSelected && c.toUpperCase() === hex
            const light = isLightHex(c)
            return (
              <button
                key={c}
                type="button"
                title={c}
                disabled={disabled}
                onClick={() => commitColor(c)}
                className={cn(
                  'box-border flex size-4 shrink-0 items-center justify-center rounded-full transition-transform hover:scale-110',
                  active
                    ? 'border-[1.5px] border-[var(--layer-accent)] bg-[color-mix(in_oklab,var(--layer-accent)_10%,white)] shadow-[0_0_0_1px_color-mix(in_oklab,var(--layer-accent)_25%,transparent)]'
                    : 'border border-[#e8e8e8] hover:border-[#d0d0d0]'
                )}
                style={{ ['--layer-accent' as string]: FIGMA_ACCENT }}
              >
                {preview === 'stroke' ? (
                  <span
                    className="block size-2.5 rounded-full"
                    style={{
                      border: `1.5px solid ${c}`,
                      backgroundColor: light ? '#5c5c5c' : '#f3f3f3',
                    }}
                  />
                ) : (
                  <span
                    className="block size-2.5 rounded-full border border-black/10"
                    style={{ backgroundColor: c }}
                  />
                )}
              </button>
            )
          })}
          {onNone ? (
            <button
              type="button"
              title="없음"
              disabled={disabled}
              onClick={onNone}
              className={cn(
                'relative box-border flex size-4 shrink-0 items-center justify-center overflow-hidden rounded-full transition-transform hover:scale-110',
                noneSelected
                  ? 'border-[1.5px] border-[var(--layer-accent)] bg-[color-mix(in_oklab,var(--layer-accent)_10%,white)] shadow-[0_0_0_1px_color-mix(in_oklab,var(--layer-accent)_25%,transparent)]'
                  : 'border border-[#e8e8e8] bg-white hover:border-[#d0d0d0]'
              )}
              style={{ ['--layer-accent' as string]: FIGMA_ACCENT }}
            >
              <span className="absolute inset-x-0.5 top-1/2 h-px -translate-y-1/2 rotate-45 bg-[#ef4444]" />
            </button>
          ) : null}
        </div>
      </div>
    </div>
  )
}

/** 채우기·테두리 — 라벨은 칸 위, 좌우 독립 카드 */
function ColorPairCards({
  fillValue,
  strokeValue,
  strokeWidth,
  pointShape,
  disabled,
  onFillChange,
  onStrokeChange,
  onStrokeWidthChange,
  fillLabel = '채우기 색',
  strokeLabel = '테두리 색',
}: {
  fillValue: string
  strokeValue: string
  strokeWidth: number
  pointShape?: string
  disabled?: boolean
  onFillChange: (v: string) => void
  onStrokeChange: (v: string) => void
  onStrokeWidthChange: (v: number) => void
  fillLabel?: string
  strokeLabel?: string
}) {
  const noneSelected = strokeWidth <= 0
  return (
    <div className="flex gap-2">
      <ColorCard
        label={fillLabel}
        value={fillValue}
        disabled={disabled}
        onChange={onFillChange}
        preview="fill"
      />
      <ColorCard
        label={strokeLabel}
        value={strokeValue}
        disabled={disabled}
        pointShape={pointShape}
        onChange={(v) => {
          onStrokeChange(v)
          if (strokeWidth <= 0) onStrokeWidthChange(1.5)
        }}
        preview="stroke"
        noneSelected={noneSelected}
        onNone={() => onStrokeWidthChange(0)}
      />
    </div>
  )
}

/** 참조 이미지: 라벨 | 파스텔 트랙+큰 청록 썸 | «18 px» */
function StyleSlider({
  label,
  value,
  min,
  max,
  step = 1,
  unit,
  disabled,
  onChange,
}: {
  label: string
  value: number
  min: number
  max: number
  step?: number
  unit: string
  disabled?: boolean
  onChange: (v: number) => void
}) {
  const display =
    step < 1 ? (Math.round(value * 10) / 10).toString() : String(Math.round(value))
  const pct = max <= min ? 0 : Math.min(100, Math.max(0, ((value - min) / (max - min)) * 100))
  /** 이미지 트랙: 연한 하늘색 통짜 (#1b97b6 ≈ 22% on white) */
  const trackIdle = '#c8e8ef'
  return (
    <div className="flex w-full min-w-0 items-center gap-3">
      <p className="w-[68px] shrink-0 text-[12px] font-medium leading-none text-[#64748b]">
        {label}
      </p>
      <div className="relative flex h-4 min-w-0 flex-1 items-center">
        <div
          className="pointer-events-none absolute inset-x-0 top-1/2 h-1.5 -translate-y-1/2 rounded-full"
          style={{ backgroundColor: trackIdle }}
        />
        <div
          className="pointer-events-none absolute left-0 top-1/2 h-1.5 -translate-y-1/2 rounded-full"
          style={{ width: `${pct}%`, backgroundColor: FIGMA_ACCENT }}
        />
        <input
          type="range"
          min={min}
          max={max}
          step={step}
          value={value}
          disabled={disabled}
          onChange={(e) => onChange(parseFloat(e.target.value) || 0)}
          className={cn(
            'relative z-[1] m-0 h-4 w-full cursor-pointer appearance-none bg-transparent p-0 disabled:opacity-50',
            '[&::-webkit-slider-runnable-track]:h-1.5 [&::-webkit-slider-runnable-track]:rounded-full [&::-webkit-slider-runnable-track]:bg-transparent',
            // 트랙 6px · 썸 14px → -4px 로 세로 중앙
            '[&::-webkit-slider-thumb]:-mt-1 [&::-webkit-slider-thumb]:box-border [&::-webkit-slider-thumb]:size-3.5 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:border-0 [&::-webkit-slider-thumb]:bg-[var(--slider-accent)] [&::-webkit-slider-thumb]:shadow-[0_1px_2px_rgba(27,151,182,0.35)]',
            '[&::-moz-range-track]:h-1.5 [&::-moz-range-track]:rounded-full [&::-moz-range-track]:bg-transparent',
            '[&::-moz-range-thumb]:box-border [&::-moz-range-thumb]:size-3.5 [&::-moz-range-thumb]:border-0 [&::-moz-range-thumb]:rounded-full [&::-moz-range-thumb]:bg-[var(--slider-accent)]'
          )}
          style={{ ['--slider-accent' as string]: FIGMA_ACCENT }}
        />
      </div>
      <p className="w-[44px] shrink-0 whitespace-nowrap text-right text-[12px] tabular-nums leading-none text-[#64748b]">
        {display} {unit}
      </p>
    </div>
  )
}

export type DataQueryLayerStylePanelProps = {
  tableName: string
  layerLabel: string
  /** 목록 앞 범례(원=점·사선=선·네모=면)와 맞출 힌트 — DB geometry_columns 등 */
  geometryTypeHint?: GeometryType
  onClose: () => void
  onApplied?: () => void
  /** side = 목록 옆 패널, modal = 가운데 대화창, embedded = 인라인 */
  variant?: 'side' | 'modal' | 'embedded'
  open?: boolean
  /** MapFloatingPanel 헤더를 쓸 때 자체 제목줄 숨김 */
  hideHeader?: boolean
  /** 적용 후 범례 갱신 시각(헤더 아이콘 등) */
  legendBust?: number
  /** hideHeader 시 플로팅 헤더에 «점 레이어» 등 칩 문구 전달 */
  onGeomKindLabelChange?: (label: string) => void
}

export function DataQueryLayerStylePanel({
  tableName,
  layerLabel,
  geometryTypeHint,
  onClose,
  onApplied,
  variant = 'side',
  open = true,
  hideHeader = false,
  legendBust = 0,
  onGeomKindLabelChange,
}: DataQueryLayerStylePanelProps) {
  const { mapInstanceRef } = useMapContext()
  const [tab, setTab] = useState<StyleTab>('basic')
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [editable, setEditable] = useState(false)
  const [styleFormat, setStyleFormat] = useState<'css' | 'sld' | null>(null)
  const [geom, setGeom] = useState<StyleFormGeom>('POINT')
  const [props, setProps] = useState<StyleProps>({ ...DEFAULT_PROPS })
  const [baseline, setBaseline] = useState<StyleProps>({ ...DEFAULT_PROPS })
  const [baselineGeom, setBaselineGeom] = useState<StyleFormGeom>('POINT')
  const [pointShape, setPointShape] = useState('circle')
  const [labelOptions, setLabelOptions] = useState<{ name: string; korName: string }[]>([])
  const [pickFile, setPickFile] = useState<File | null>(null)
  const [symbolFolder, setSymbolFolder] = useState('')

  const styleName = tableName

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const [styleRes, fieldsRes, foldersRes, layerTypesRes, publicTypesRes] = await Promise.all([
        call('', 'POST', {
          service: 'devTestService',
          action: 'getGeoServerStyle',
          params: { url: GEOSERVER_URL, name: styleName },
        }),
        fetch(`/api/config/defineLayer/fields/${encodeURIComponent(tableName)}`)
          .then((r) => r.json())
          .catch(() => null),
        call('', 'POST', {
          service: 'devTestService',
          action: 'listGeoServerSymbolFolders',
          params: {},
        }),
        call('', 'POST', {
          service: 'devTestService',
          action: 'getLayerTableGeometryTypes',
          params: { schema: 'layer' },
        }),
        call('', 'POST', {
          service: 'devTestService',
          action: 'getLayerTableGeometryTypes',
          params: { schema: 'public_layer' },
        }),
      ])

      const data = styleRes?.data ?? styleRes
      if (!data?.success) {
        setEditable(false)
        setError(toKoreanError(data?.error, '스타일을 불러오지 못했습니다.'))
        setProps({ ...DEFAULT_PROPS })
        setBaseline({ ...DEFAULT_PROPS })
        return
      }

      setStyleFormat(data.format === 'sld' ? 'sld' : 'css')
      setEditable(!!data.editable)
      const nextProps: StyleProps = data.editable && data.styleProps
        ? { ...DEFAULT_PROPS, ...data.styleProps }
        : { ...DEFAULT_PROPS }
      const hasSymbol = Boolean(String(nextProps.symbolUrl ?? '').trim())
      const asGeom = (v: unknown): GeometryType | undefined =>
        v === 'POINT' || v === 'LINE' || v === 'POLYGON' ? v : undefined
      // 1) 스타일(범례 원·사선·네모) 2) 호출측 힌트 3) DB geometry_columns
      const styleGeom = asGeom(data.geometryType)
      const hintGeom = asGeom(geometryTypeHint)
      const typeMap: Record<string, string> = {
        ...((layerTypesRes?.data ?? layerTypesRes)?.types ?? {}),
        ...((publicTypesRes?.data ?? publicTypesRes)?.types ?? {}),
      }
      const key = tableName.trim().toLowerCase()
      const dbKey =
        Object.keys(typeMap).find((k) => k.toLowerCase() === key) ?? tableName
      const dbGeom = asGeom(typeMap[dbKey])
      const baseGeom: GeometryType = styleGeom ?? hintGeom ?? dbGeom ?? 'POINT'
      const nextGeom: StyleFormGeom =
        baseGeom === 'POINT' && hasSymbol ? 'SYMBOL' : baseGeom
      setProps(nextProps)
      setBaseline({ ...nextProps })
      setGeom(nextGeom)
      setBaselineGeom(nextGeom)
      setPointShape(String(nextProps.markName ?? 'circle').toLowerCase() || 'circle')
      setPickFile(null)

      if (fieldsRes?.success && Array.isArray(fieldsRes.data)) {
        const seen = new Set<string>()
        setLabelOptions(
          (fieldsRes.data as Record<string, unknown>[])
            .map((f) => ({
              name: String(f.define_field_name ?? '').trim(),
              korName: String(f.define_field_kor_name ?? '').trim(),
            }))
            .filter((o) => {
              if (!o.name || ['gid', 'geom'].includes(o.name.toLowerCase())) return false
              if (seen.has(o.name)) return false
              seen.add(o.name)
              return true
            })
        )
      } else {
        setLabelOptions([])
      }

      const folders: string[] =
        (foldersRes?.data ?? foldersRes)?.success &&
        Array.isArray((foldersRes?.data ?? foldersRes)?.folders)
          ? (foldersRes?.data ?? foldersRes).folders
          : []
      setSymbolFolder(folders.includes('common') ? 'common' : folders[0] ?? '')
    } catch (e: unknown) {
      setEditable(false)
      setError(toKoreanError(e, '스타일 조회에 실패했습니다.'))
    } finally {
      setLoading(false)
    }
  }, [styleName, tableName, geometryTypeHint])

  useEffect(() => {
    void load()
  }, [load])

  const isPointLike = geom === 'POINT' || geom === 'SYMBOL'
  const isLine = geom === 'LINE'
  const isPolygon = geom === 'POLYGON'
  /** 선은 선 투명도, 그 외는 채우기 투명도 기준으로 표시 */
  const opacityPct = Math.round(
    Math.min(
      1,
      Math.max(0, isLine ? (props.strokeOpacity ?? props.opacity ?? 0.7) : (props.opacity ?? 0.7))
    ) * 100
  )
  /** 안내만 — 탭이 아님. 원=점 · 사선=선 · 네모=면 */
  const geomKindLabel = isLine ? '선 레이어' : isPolygon ? '면 레이어' : '점 레이어'

  useEffect(() => {
    onGeomKindLabelChange?.(geomKindLabel)
  }, [geomKindLabel, onGeomKindLabelChange])

  const tabs = useMemo(
    () =>
      [
        { id: 'basic' as const, label: '기본' },
        { id: 'label' as const, label: '라벨' },
      ] as const,
    []
  )

  const setOpacityFromPct = (pct: number) => {
    const v = Math.min(100, Math.max(0, pct)) / 100
    setProps((p) =>
      isLine
        ? { ...p, strokeOpacity: v, opacity: v }
        : { ...p, opacity: v }
    )
  }

  const uploadSymbolIfNeeded = async (): Promise<string | undefined> => {
    if (!pickFile) {
      return props.symbolUrl?.trim() || undefined
    }
    if (!symbolFolder) {
      throw new Error('심볼 저장 폴더가 없습니다.')
    }
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => resolve(String(reader.result ?? ''))
      reader.onerror = () => reject(new Error('파일을 읽을 수 없습니다.'))
      reader.readAsDataURL(pickFile)
    })
    const res = await call('', 'POST', {
      service: 'devTestService',
      action: 'uploadGeoServerSymbolFile',
      params: {
        folder: symbolFolder,
        layerName: tableName,
        fileName: pickFile.name,
        mime: pickFile.type,
        base64: dataUrl,
      },
    })
    const data = res?.data ?? res
    if (!data?.success || !data.symbolUrl) {
      throw new Error(toKoreanError(data?.error, '이미지 업로드에 실패했습니다.'))
    }
    return String(data.symbolUrl)
  }

  const handleApply = async () => {
    if (!editable) {
      setError('이 스타일은 여기서 수정할 수 없습니다.')
      return
    }
    setSaving(true)
    setError(null)
    try {
      let nextGeom = geom
      let nextProps = { ...props }
      if (isPointLike) {
        const symbolUrl = await uploadSymbolIfNeeded()
        if (symbolUrl) {
          nextGeom = 'SYMBOL'
          nextProps = {
            ...nextProps,
            symbolUrl: normalizeGeoServerSymbolUrl(symbolUrl),
            markName: pointShape,
          }
        } else {
          nextGeom = 'POINT'
          const { symbolUrl: _drop, ...rest } = nextProps
          nextProps = { ...rest, markName: pointShape }
        }
      } else {
        const { symbolUrl: _drop, ...rest } = nextProps
        nextProps = rest
      }

      const apiGeom: GeometryType = nextGeom === 'SYMBOL' ? 'POINT' : nextGeom
      const res = await call('', 'POST', {
        service: 'devTestService',
        action: 'updateGeoServerStyle',
        params: {
          url: GEOSERVER_URL,
          name: styleName,
          layerName: tableName,
          geometryType: apiGeom,
          styleProps: nextProps,
          preserveExtraRules: true,
          format: styleFormat ?? undefined,
        },
      })
      const data = res?.data ?? res
      if (!data?.success) {
        setError(toKoreanError(data?.error, '스타일 적용에 실패했습니다.'))
        return
      }
      setProps(nextProps)
      setBaseline({ ...nextProps })
      setGeom(nextGeom)
      setBaselineGeom(nextGeom)
      setPickFile(null)
      refreshServiceWmsLayer(mapInstanceRef.current)
      onApplied?.()
    } catch (e: unknown) {
      setError(toKoreanError(e, '스타일 적용에 실패했습니다.'))
    } finally {
      setSaving(false)
    }
  }

  const handleReset = () => {
    setProps({ ...baseline })
    setGeom(baselineGeom)
    setPickFile(null)
    setPointShape(String(baseline.markName ?? 'circle').toLowerCase() || 'circle')
    setError(null)
  }

  const hasImage = Boolean(props.symbolUrl?.trim() || pickFile)
  const markSize = props.markSize ?? 18
  const strokeWidth = props.strokeWidth ?? 1.5

  const geomChip = (
    <span
      className="inline-flex shrink-0 items-center rounded-full px-2 py-0.5 text-[10px] font-medium"
      style={{
        color: FIGMA_ACCENT,
        backgroundColor: 'color-mix(in oklab, var(--layer-accent) 14%, white)',
        ['--layer-accent' as string]: FIGMA_ACCENT,
      }}
    >
      {geomKindLabel}
    </span>
  )

  /** 점 레이어와 동일 — ColorCard · StyleSlider */
  const lineBasicFields = (
    <>
      <div className="px-2.5 pb-2.5 pt-2">
        <ColorCard
          label="선 색"
          value={props.strokeColor ?? '#ffffff'}
          disabled={!editable}
          preview="stroke"
          pointShape="circle"
          onChange={(v) => setProps((p) => ({ ...p, strokeColor: v }))}
        />
      </div>
      <div className="flex flex-col gap-3.5 px-2.5 pb-3 pt-1">
        <StyleSlider
          label="선 두께"
          value={strokeWidth}
          min={0}
          max={12}
          step={0.5}
          unit="px"
          disabled={!editable}
          onChange={(v) => setProps((p) => ({ ...p, strokeWidth: v }))}
        />
        <StyleSlider
          label="투명도"
          value={opacityPct}
          min={0}
          max={100}
          unit="%"
          disabled={!editable}
          onChange={setOpacityFromPct}
        />
      </div>
    </>
  )

  /** 점 레이어와 동일 — 채우기/테두리 ColorCard · 슬라이더 */
  const polygonBasicFields = (
    <>
      <div className="px-2.5 pb-2.5 pt-2">
        <ColorPairCards
          fillValue={props.fillColor ?? '#808080'}
          strokeValue={props.strokeColor ?? '#000000'}
          strokeWidth={strokeWidth}
          pointShape="circle"
          disabled={!editable}
          onFillChange={(v) => setProps((p) => ({ ...p, fillColor: v }))}
          onStrokeChange={(v) => setProps((p) => ({ ...p, strokeColor: v }))}
          onStrokeWidthChange={(v) => setProps((p) => ({ ...p, strokeWidth: v }))}
        />
      </div>
      <div className="flex flex-col gap-3.5 px-2.5 pb-3 pt-1">
        <StyleSlider
          label="테두리 두께"
          value={strokeWidth}
          min={0}
          max={12}
          step={0.5}
          unit="px"
          disabled={!editable}
          onChange={(v) => setProps((p) => ({ ...p, strokeWidth: v }))}
        />
        <StyleSlider
          label="투명도"
          value={opacityPct}
          min={0}
          max={100}
          unit="%"
          disabled={!editable}
          onChange={setOpacityFromPct}
        />
      </div>
    </>
  )

  const tabsBar = (
    <div className="flex h-8 items-end border-b border-[#e8e8e8] px-2.5">
      <div className="flex items-end gap-1">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={cn(
              'flex h-7 min-w-[52px] items-center justify-center border-b-2 px-2.5 text-[12px] transition-colors',
              tab === t.id
                ? 'border-[var(--layer-accent)] font-semibold text-[var(--layer-accent)]'
                : 'border-transparent font-normal text-[#8a8a8a] hover:text-foreground'
            )}
            style={{ ['--layer-accent' as string]: FIGMA_ACCENT }}
          >
            {t.label}
          </button>
        ))}
      </div>
    </div>
  )

  const pointBasicFields = (
    <>
      <div className="flex flex-col pt-2">
        <div className="px-2.5 pb-1.5">
          <p className="text-[11px] font-medium text-[#62748e]">점 모양</p>
        </div>
        <div className="px-2.5 pb-3">
          <div className="grid grid-cols-3 gap-2">
            {POINT_SHAPES.map((s) => {
              const active = pointShape === s.value
              return (
                <button
                  key={s.value}
                  type="button"
                  disabled={!editable || hasImage}
                  title={s.label}
                  onClick={() => setPointShape(s.value)}
                  className={cn(
                    'flex min-w-0 w-full flex-col items-center gap-1 rounded-[4px] border bg-white px-1 py-1.5 transition-colors disabled:opacity-50',
                    active
                      ? 'border-[var(--layer-accent)] border-[1.5px] bg-[color-mix(in_oklab,var(--layer-accent)_8%,white)] shadow-[0_0_0_1px_color-mix(in_oklab,var(--layer-accent)_20%,transparent)]'
                      : 'border-[#e8e8e8] hover:border-[#d0d0d0]'
                  )}
                  style={{ ['--layer-accent' as string]: FIGMA_ACCENT }}
                >
                  <PointShapeIcon
                    shape={s.value}
                    fill={props.fillColor ?? '#919191'}
                    stroke={props.strokeColor ?? '#1a1a1a'}
                  />
                  <span
                    className={cn(
                      'max-w-full truncate text-[10px]',
                      active ? 'font-medium text-[var(--layer-accent)]' : 'text-[#6b7280]'
                    )}
                    style={active ? { ['--layer-accent' as string]: FIGMA_ACCENT } : undefined}
                  >
                    {s.label}
                  </span>
                </button>
              )
            })}
          </div>
        </div>
      </div>

      <div className="flex flex-col gap-1.5 px-2.5 pb-2 pt-0.5">
        <p className="text-[11px] font-medium text-[#62748e]">커스텀 심볼 이미지</p>
        <ImageFileField
          disabled={!editable}
          fileName={
            pickFile?.name ??
            (props.symbolUrl?.trim() ? props.symbolUrl.split('/').pop() ?? null : null)
          }
          onPick={(f) => {
            if (f && f.size > 1024 * 1024) {
              setError('이미지는 1MB 이하만 가능합니다.')
              return
            }
            setError(null)
            setPickFile(f)
          }}
          onClear={() => {
            setPickFile(null)
            setProps((p) => ({ ...p, symbolUrl: undefined }))
          }}
        />
      </div>

      <div className="px-2.5 pb-2.5 pt-1.5">
        <ColorPairCards
          fillValue={props.fillColor ?? '#919191'}
          strokeValue={props.strokeColor ?? '#919191'}
          strokeWidth={strokeWidth}
          pointShape={pointShape}
          disabled={!editable || hasImage}
          onFillChange={(v) => setProps((p) => ({ ...p, fillColor: v }))}
          onStrokeChange={(v) => setProps((p) => ({ ...p, strokeColor: v }))}
          onStrokeWidthChange={(v) => setProps((p) => ({ ...p, strokeWidth: v }))}
        />
      </div>

      <div className="flex flex-col gap-3.5 px-2.5 pb-3 pt-2">
        <StyleSlider
          label="모양 크기"
          value={markSize}
          min={1}
          max={64}
          unit="px"
          disabled={!editable}
          onChange={(v) => setProps((p) => ({ ...p, markSize: v }))}
        />
        <StyleSlider
          label="테두리 두께"
          value={strokeWidth}
          min={0}
          max={12}
          step={0.5}
          unit="px"
          disabled={!editable || hasImage}
          onChange={(v) => setProps((p) => ({ ...p, strokeWidth: v }))}
        />
        <StyleSlider
          label="투명도"
          value={opacityPct}
          min={0}
          max={100}
          unit="%"
          disabled={!editable}
          onChange={setOpacityFromPct}
        />
      </div>
    </>
  )

  const labelFontSize = props.size ?? 14

  const labelFields = (
    <>
      <div className="flex flex-col gap-1.5 px-2.5 pb-1 pt-2">
        <p className="text-[11px] font-medium text-[#62748e]">라벨 항목</p>
        <select
          className={fieldBoxClass}
          disabled={!editable}
          value={props.labelField ?? ''}
          onChange={(e) => setProps((p) => ({ ...p, labelField: e.target.value }))}
        >
          <option value="">(없음)</option>
          {props.labelField && !labelOptions.some((o) => o.name === props.labelField) ? (
            <option value={props.labelField}>{props.labelField}</option>
          ) : null}
          {labelOptions.map((o) => (
            <option key={o.name} value={o.name}>
              {o.korName || o.name}
            </option>
          ))}
        </select>
      </div>
      <div className="flex flex-col gap-3.5 px-2.5 pb-3 pt-1.5">
        <StyleSlider
          label="글자 크기"
          value={labelFontSize}
          min={8}
          max={48}
          unit="px"
          disabled={!editable}
          onChange={(v) => setProps((p) => ({ ...p, size: v }))}
        />
      </div>
    </>
  )

  const body = (
    <>
      {tabsBar}
      {loading ? (
        <p className="px-2.5 py-4 text-center text-[11px] text-muted-foreground">불러오는 중…</p>
      ) : (
        <div>
          {tab === 'basic' && (
            <>
              {isPointLike ? pointBasicFields : null}
              {isLine ? lineBasicFields : null}
              {isPolygon ? polygonBasicFields : null}
            </>
          )}
          {tab === 'label' ? labelFields : null}
          {error ? <p className="px-2.5 pb-2 text-[11px] text-destructive">{error}</p> : null}
          {!editable && !error ? (
            <p className="px-2.5 pb-2 text-[11px] text-muted-foreground">
              편집할 수 없는 스타일입니다. (복잡한 스타일 정의 등)
            </p>
          ) : null}
        </div>
      )}
    </>
  )

  const footerActions = (
    <div className="flex items-center justify-between gap-2 border-t border-[#e8e8e8] bg-[#fafafa] px-2.5 py-2">
      <button
        type="button"
        onClick={handleReset}
        disabled={saving || loading}
        className="inline-flex h-7 items-center gap-1 rounded-[3px] border border-[#e5e5e5] bg-white px-2.5 text-[11px] font-medium text-[#4a4a4a] transition-colors hover:bg-[#f5f5f5] disabled:opacity-40"
        title="초기화"
      >
        <RefreshCw className="size-3" strokeWidth={2} />
        초기화
      </button>
      <button
        type="button"
        onClick={() => void handleApply()}
        disabled={saving || loading || !editable}
        className="inline-flex h-7 min-w-[64px] items-center justify-center rounded-[3px] px-3 text-[11px] font-semibold text-white shadow-xs transition-opacity disabled:opacity-40"
        style={{ backgroundColor: FIGMA_ACCENT }}
      >
        {saving ? '…' : '적용'}
      </button>
    </div>
  )

  const legendSrc = `${getLegendGraphicUrl(tableName, tableName)}${
    legendBust ? `&t=${legendBust}` : ''
  }`

  const layerStateIcon = (
    <img
      src={legendSrc}
      alt=""
      title="현재 레이어 스타일"
      className="size-8 shrink-0 rounded-[3px] border border-[#e8e8e8] object-contain"
      style={{
        backgroundImage:
          'repeating-conic-gradient(#f3f3f3 0% 25%, #ffffff 0% 50%)',
        backgroundSize: '6px 6px',
      }}
    />
  )

  const panelHeader = (
    <div className="flex shrink-0 items-center justify-between gap-2 border-b border-[#e8e8e8] bg-white px-2.5 py-2.5">
      <div className="flex min-w-0 items-center gap-2">
        {layerStateIcon}
        <div className="flex min-w-0 items-center gap-1.5">
          {variant === 'modal' ? (
            <DialogTitle className="truncate text-[13px] font-semibold text-[#1a1a1a]">
              {layerLabel}
            </DialogTitle>
          ) : (
            <h2 className="truncate text-[13px] font-semibold text-[#1a1a1a]">{layerLabel}</h2>
          )}
          {geomChip}
        </div>
      </div>
      <button
        type="button"
        onClick={onClose}
        disabled={saving}
        className="inline-flex size-6 shrink-0 items-center justify-center rounded-[3px] text-[#b0b0b0] transition-colors hover:bg-[#f3f3f3] hover:text-foreground disabled:opacity-40"
        aria-label="닫기"
        title={layerLabel}
      >
        <X className="size-3.5" strokeWidth={2} />
      </button>
    </div>
  )

  if (variant === 'side') {
    return (
      <div className="flex max-h-[min(90vh,640px)] w-full flex-col bg-white">
        {hideHeader ? null : panelHeader}
        <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden scrollbar-thin">
          {body}
        </div>
        <div className="shrink-0">{footerActions}</div>
      </div>
    )
  }

  if (variant === 'modal') {
    return (
      <Dialog
        open={open}
        onOpenChange={(next) => {
          if (!next) onClose()
        }}
      >
        <DialogContent
          className="!flex max-h-[min(90vh,640px)] w-[310px] max-w-[calc(100vw-2rem)] flex-col gap-0 overflow-hidden rounded-[4px] border-[#e5e5e5] p-0 shadow-lg sm:max-w-[310px]"
          showCloseButton={false}
        >
          <div className="flex min-h-0 flex-1 flex-col bg-white">
            {panelHeader}
            <div className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden scrollbar-thin">
              {body}
            </div>
            <div className="shrink-0">{footerActions}</div>
          </div>
        </DialogContent>
      </Dialog>
    )
  }

  return (
    <div
      className="border-b border-border bg-background"
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => e.stopPropagation()}
    >
      <div className="flex items-center justify-between px-2.5 py-1.5">
        <span className="truncate text-[11px] text-slate-500" title={layerLabel}>
          {geomKindLabel}
        </span>
        <button
          type="button"
          onClick={onClose}
          disabled={saving}
          className="rounded-[3px] border border-slate-200/80 px-2 py-0.5 text-[11px] text-muted-foreground hover:bg-muted/40 disabled:opacity-40"
        >
          닫기
        </button>
      </div>
      {body}
      {footerActions}
    </div>
  )
}
