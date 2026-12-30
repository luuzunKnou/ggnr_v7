'use client'

import { Fragment, useEffect, useMemo, useState, type ReactNode } from 'react'
import { ChevronUp, X } from 'lucide-react'
import { call } from '@/lib/api'
import {
  formatBooleanYeobu,
  shouldUseBooleanCheckbox,
} from '@/lib/defineBooleanField'
import {
  formatDefineFieldDisplayValue,
  parseDefineBooleanValue,
} from '@/lib/defineLayerCodeDisplay'
import { cn } from '@/lib/utils'
import { MapFloatingPanel } from '../../../_mapComponents/MapFloatingPanel'
import { useMapContext } from '../../../_mapComponents/MapContext'
import { COMPLAINT_DETAIL_PANEL_DEFAULT_TOP } from '../../../_mapComponents/complaint/complaintPanelLayout'
import type { MapUiZLayer } from '@/lib/mapUiZIndex'
import {
  getDefineFieldDisplayLabel,
  getRowValueByField,
  isDefineFieldFlagTrue,
  selectDefineLayerDetailFields,
  uniqueDefineLayerFields,
  type DefineFieldLike,
} from '../../../_mapComponents/standard/defineLayerRowUtils'
import {
  loadWtlDefineDisplayBundle,
  peekWtlDefineDisplayBundle,
  type WtlDefineDisplayBundle,
} from '../networkMap/wtlNetworkDefineDisplayCache'
import { recordDataViewLog } from '@/lib/recordDataViewLog'

export type WtlFacilityRelatedDetailRow = {
  ogcFid: number | null
  record: Record<string, unknown>
  geom: unknown | null
}

type Props = {
  title: string
  row: WtlFacilityRelatedDetailRow
  bundle: WtlDefineDisplayBundle | null
  onClose: () => void
  /** 물리 테이블명 — BOOLEAN 체크박스용 DB 타입 조회 */
  table?: string | null
  schema?: string | null
  /** 데이터 이력관리 조회 서비스명 */
  serviceName?: string | null
  /** 겹침 방지용 위치·순서 오프셋(px) */
  stackOffset?: number
  /** 미지정 시 stackOffset>0 → detailRelated, 아니면 detailFloating */
  zLayer?: MapUiZLayer
  /** Search 아이콘 등 — 지정 시 해당 화면 좌표에 모달 배치 */
  anchorPosition?: { top: number; left: number; maxHeightPx?: number } | null
  /** 다른 상세를 새로 열어도 접힘 유지 */
  collapsed: boolean
  onToggleCollapsed: () => void
  /** 하수 설비 상세와 같은 모양 — 너비 640px, 속성 4열(이름|값|이름|값), 글자 12px (상수 시설관리 관련 설비 상세) */
  wide?: boolean
}

export type WtlMappedFacilityTarget = {
  table: string
  schema: string
  title: string
  fieldsTable?: string | null
  /** 관리번호 조회. 칸 일치 조회(eqField)일 때는 빈 문자열 */
  ftrIdn: string
  /** 지정하면 관리번호 대신 이 칸 값 완전 일치로 1건 조회 */
  eqField?: string | null
  eqValue?: string | null
}

/** 상세 하위 항목 플로팅 껍데기 — 접기·닫기 헤더 + 닫기 하단 (하수 처리장 설비 상세도 같이 씀) */
export function FloatingChrome({
  title,
  subtitle,
  onClose,
  stackOffset,
  left,
  anchorPosition,
  zLayer,
  collapsed,
  onToggleCollapsed,
  width = '420px',
  minFont12 = false,
  children,
}: {
  /** 패널 너비 (기본 420px) */
  width?: string
  /** 모달 안 글자 최소 12px — 머리 레이어명(11px)·하단 닫기(11px)를 12px 로 */
  minFont12?: boolean
  title: string
  subtitle?: string
  onClose: () => void
  stackOffset: number
  left: number
  anchorPosition?: { top: number; left: number; maxHeightPx?: number } | null
  zLayer: MapUiZLayer
  collapsed: boolean
  onToggleCollapsed: () => void
  children: ReactNode
}) {
  return (
    <MapFloatingPanel
      viewport
      zLayer={zLayer}
      width={width}
      maxHeight={
        anchorPosition?.maxHeightPx != null
          ? `${anchorPosition.maxHeightPx}px`
          : '70vh'
      }
      className="bg-background backdrop-blur-none"
      defaultPosition={{
        top:
          anchorPosition?.top ??
          COMPLAINT_DETAIL_PANEL_DEFAULT_TOP + stackOffset,
        left: anchorPosition?.left ?? left,
      }}
      header={
        <>
          <button
            type="button"
            title={collapsed ? '펼치기' : '접기'}
            aria-label={collapsed ? '펼치기' : '접기'}
            aria-expanded={!collapsed}
            onClick={onToggleCollapsed}
            className="standard-panel-close mr-2 cursor-pointer"
          >
            <ChevronUp
              className={cn('h-4 w-4', collapsed && 'rotate-180')}
              aria-hidden
            />
          </button>
          <div className="standard-detail-float-heading pr-2">
            <span
              className="standard-detail-float-layer"
              style={minFont12 ? { fontSize: 12 } : undefined}
              title={title}
            >
              {title}
            </span>
            {subtitle ? (
              <span className="standard-detail-float-title-below" title={subtitle}>
                {subtitle}
              </span>
            ) : null}
          </div>
          <button
            type="button"
            title="닫기"
            onClick={onClose}
            className="standard-panel-close cursor-pointer"
            aria-label="닫기"
          >
            <X className="h-4 w-4" />
          </button>
        </>
      }
    >
      <div
        className={cn(
          'flex min-h-0 flex-1 flex-col overflow-hidden bg-background',
          collapsed && 'hidden'
        )}
      >
        {children}
        <div className="standard-detail-edit-footer">
          <button
            type="button"
            title="닫기"
            onClick={onClose}
            className="standard-detail-hdr-btn"
            style={minFont12 ? { fontSize: 12 } : undefined}
          >
            닫기
          </button>
        </div>
      </div>
    </MapFloatingPanel>
  )
}

function fallbackDetailFields(record: Record<string, unknown>): DefineFieldLike[] {
  return Object.keys(record)
    .filter((k) => {
      const lower = k.toLowerCase()
      return lower !== 'geom' && lower !== 'geometry' && lower !== 'the_geom'
    })
    .map((name, idx) => ({
      define_field_name: name,
      define_field_kor_name: name,
      define_field_idx: idx,
      define_field_show_detail: true,
      define_field_type: 'TEXT',
    }))
}

export function WtlMappedFacilityFloating({
  target,
  onClose,
  collapsed,
  onToggleCollapsed,
  anchorPosition = null,
  serviceName,
}: {
  target: WtlMappedFacilityTarget
  onClose: () => void
  collapsed: boolean
  onToggleCollapsed: () => void
  /** Search 아이콘 화면 좌표 — 있으면 그 위치에 모달 오픈 */
  anchorPosition?: { top: number; left: number; maxHeightPx?: number } | null
  /** 데이터 이력관리 조회 서비스명 */
  serviceName?: string | null
}) {
  /** 지도 기본 모달(LayerClickDetail)과 동일 티어 */
  const facilityInfoZLayer: MapUiZLayer = 'detailFloating'
  const [row, setRow] = useState<WtlFacilityRelatedDetailRow | null>(null)
  const [bundle, setBundle] = useState<WtlDefineDisplayBundle | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const mapContext = useMapContext()
  const floatingLeftPx = (mapContext?.mapPaddingLeft ?? 0) + 56

  const eqField = String(target.eqField ?? '').trim()
  const eqValue = String(target.eqValue ?? '').trim()
  const useEq = Boolean(eqField && eqValue)

  useEffect(() => {
    if (!useEq && !target.ftrIdn) {
      setRow(null)
      setBundle(null)
      setError('관리번호를 찾을 수 없습니다.')
      setLoading(false)
      return
    }
    let cancelled = false
    setLoading(true)
    setError(null)
    setRow(null)
    const fieldsTable = String(target.fieldsTable ?? target.table).trim() || target.table
    const peeked = peekWtlDefineDisplayBundle(fieldsTable, null)
    if (peeked) setBundle(peeked)
    else {
      void loadWtlDefineDisplayBundle(fieldsTable, null).then((b) => {
        if (!cancelled) setBundle(b)
      })
    }
    void call('', 'POST', {
      service: 'wtlFacilityService',
      action: 'listFacilityRows',
      params: useEq
        ? {
            table: target.table,
            schema: target.schema || 'layer',
            eqField,
            eqValue,
            limit: 1,
            offset: 0,
          }
        : {
            table: target.table,
            schema: target.schema || 'layer',
            ftrIdn: target.ftrIdn,
            limit: 1,
            offset: 0,
          },
    })
      .then((res) => {
        if (cancelled) return
        const data = (res?.data ?? res) as
          | { rows?: WtlFacilityRelatedDetailRow[] }
          | undefined
        const found = Array.isArray(data?.rows) ? data.rows[0] : undefined
        if (!found) {
          setRow(null)
          setError(`${target.title}을 찾을 수 없습니다.`)
          return
        }
        setRow(found)
      })
      .catch(() => {
        if (cancelled) return
        setRow(null)
        setError(`${target.title}을 불러오지 못했습니다.`)
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [eqField, eqValue, target.ftrIdn, target.schema, target.table, target.title, useEq])

  if (!loading && row) {
    return (
      <WtlFacilityRelatedDetailFloating
        title={target.title}
        row={row}
        bundle={bundle}
        table={target.table}
        schema={target.schema}
        serviceName={serviceName}
        onClose={onClose}
        stackOffset={36}
        zLayer={facilityInfoZLayer}
        anchorPosition={anchorPosition}
        collapsed={collapsed}
        onToggleCollapsed={onToggleCollapsed}
      />
    )
  }

  return (
    <FloatingChrome
      title={target.title}
      onClose={onClose}
      stackOffset={36}
      left={floatingLeftPx}
      anchorPosition={anchorPosition}
      zLayer={facilityInfoZLayer}
      collapsed={collapsed}
      onToggleCollapsed={onToggleCollapsed}
    >
      <div className="standard-detail-scroll">
        {loading ? (
          <p className="standard-detail-loading">조회 중…</p>
        ) : (
          <p className="standard-detail-error">{error}</p>
        )}
      </div>
    </FloatingChrome>
  )
}

/** wide 모달 너비 — 하수 설비 상세(EQUIP_DETAIL_WIDTH_PX)와 같음 */
const WIDE_WIDTH_PX = 640
const WIDE_FONT = { fontSize: 12 } as const
/**
 * wide 배치에서 반드시 한 줄에 묶을 속성 짝 — 테이블별 (필드명 소문자).
 * 여기 없는 속성은 자동 규칙(긴 속성은 한 줄 전체, 나머지는 순서대로 둘씩).
 */
const WIDE_PAIRS: Record<string, readonly (readonly [string, string])[]> = {
  /** 수질 계측기 */
  wtl_meter_ps: [
    ['inf_chk', 'inf_ymd'], // 염소투입설비 | 설치일자(염소)
    ['bld_nam', 'mtr_cde'], // 시설명 | 계측기 명칭
    ['mtr_agn', 'mtr_ymd'], // 제조사 | 제조년도
    ['ssr_nam', 'ssr_idn'], // 센서 모델명 | 센서 시리얼 번호
    ['ctr_nam', 'ctr_idn'], // 컨트롤러 모델명 | 컨트롤러 시리얼 번호
  ],
  /** 염소투입설비 */
  wtl_infeed_ps: [
    ['inf_ymd', 'inf_agn'], // 설치일자 | 설치업체 (염소투입기)
    ['chl_ymd', 'chl_agn'], // 냉각기 설치일자 | 설치업체 (냉각기)
    ['inf_cnt', 'inf_vol'], // 약품탱크 갯수 | 약품탱크 용량
  ],
}
/** wide 배치에서 항상 한 줄 전체로 둘 속성 — 테이블별 (필드명 소문자) */
const WIDE_FULL: Record<string, readonly string[]> = {
  /** 염소투입설비 — 약품농도·냉각기 여부는 따로 한 줄 */
  wtl_infeed_ps: ['inf_pct', 'chl_chk'],
}
/** 현황 행 상세 — 플로팅 모달 */
export function WtlFacilityRelatedDetailFloating({
  title,
  row,
  bundle,
  table: tableProp,
  schema: schemaProp,
  serviceName,
  onClose,
  stackOffset = 0,
  zLayer: zLayerProp,
  anchorPosition = null,
  collapsed,
  onToggleCollapsed,
  wide = false,
}: Props) {
  const mapContext = useMapContext()
  const floatingLeftPx = (mapContext?.mapPaddingLeft ?? 0) + 20 + stackOffset
  const zLayer: MapUiZLayer =
    zLayerProp ?? (stackOffset > 0 ? 'detailRelated' : 'detailFloating')
  const [columnTypes, setColumnTypes] = useState<Record<string, string>>({})
  const [columnTypesReady, setColumnTypesReady] = useState(false)

  const tableName = String(tableProp || bundle?.resolvedTable || '')
    .trim()
    .replace(/^.*\./, '')
    .toLowerCase()
  const schema =
    String(schemaProp ?? '')
      .trim()
      .toLowerCase() || 'layer'

  // 데이터 이력관리에 조회 저장을 위해 추가
  // 레이어명 = table prop. 키는 ogc_fid 우선( bundle 로딩으로 effect 재실행·중복 방지 )
  useEffect(() => {
    const logTable = String(tableProp ?? '')
      .trim()
      .replace(/^.*\./, '')
      .toLowerCase()
    if (!logTable) return
    let keyField = 'ogc_fid'
    let keyValue: string | null = null
    if (row.ogcFid != null && Number.isFinite(row.ogcFid)) {
      keyValue = String(row.ogcFid)
    } else if (row.record) {
      for (const f of ['ogc_fid', 'gid', 'id'] as const) {
        const v = getRowValueByField(row.record, f)
        if (v != null && String(v).trim()) {
          keyField = f
          keyValue = String(v).trim()
          break
        }
      }
    }
    if (!keyValue) return
    recordDataViewLog({
      tableName: logTable,
      keyField,
      keyValue,
      serviceName,
    })
  }, [tableProp, row.ogcFid, serviceName])

  useEffect(() => {
    if (!tableName) {
      setColumnTypes({})
      setColumnTypesReady(false)
      return
    }
    let cancelled = false
    setColumnTypesReady(false)
    void call('', 'POST', {
      service: 'layerRowService',
      action: 'listTableColumnTypes',
      params: { table: tableName, schema },
    })
      .then((res) => {
        if (cancelled) return
        const data = (res?.data ?? res) as
          | { columns?: Array<{ name?: string; dataType?: string }> }
          | undefined
        const next: Record<string, string> = {}
        for (const c of Array.isArray(data?.columns) ? data.columns : []) {
          const name = String(c?.name ?? '')
            .trim()
            .toLowerCase()
          const dataType = String(c?.dataType ?? '')
            .trim()
            .toLowerCase()
          if (name && dataType) next[name] = dataType
        }
        setColumnTypes(next)
        setColumnTypesReady(true)
      })
      .catch(() => {
        if (cancelled) return
        setColumnTypes({})
        setColumnTypesReady(true)
      })
    return () => {
      cancelled = true
    }
  }, [tableName, schema, row.ogcFid])

  const detailFields = useMemo(() => {
    const all = bundle?.fields ?? []
    const selected = selectDefineLayerDetailFields(all)
    if (selected.length > 0) return selected
    if (all.length > 0) {
      return uniqueDefineLayerFields(all).filter((f) => {
        const name = String(f.define_field_name ?? '')
          .trim()
          .toLowerCase()
        return name && name !== 'geom'
      })
    }
    return fallbackDetailFields(row.record)
  }, [bundle?.fields, row.record])

  const codesByField = useMemo(() => bundle?.codesByField ?? {}, [bundle?.codesByField])
  /**
   * wide 배치 — 긴 속성(비고·주소·위치·명칭류, 또는 값이 20자 넘음)은 한 줄 전체, 나머지는 순서대로 둘씩.
   * 짝이 될 다음 칸이 한 줄 전체면 지금 칸도 한 줄 전체.
   */
  const wideRows = useMemo(() => {
    if (!wide) return []
    const fullSet = new Set(WIDE_FULL[tableName] ?? [])
    const isFull = (f: DefineFieldLike) => {
      const key = String(f.define_field_name ?? '').trim()
      if (fullSet.has(key.toLowerCase())) return true
      const label = getDefineFieldDisplayLabel(key, f.define_field_kor_name)
      if (/remark|_adr$|_loc$|비고|주소|위치|소재지/i.test(`${key} ${label}`)) return true
      const raw = getRowValueByField(row.record, key)
      const v = formatDefineFieldDisplayValue(raw, f.define_field_type, codesByField[key.toLowerCase()], '')
      return v.length > 20
    }
    const nameOf = (f: DefineFieldLike) => String(f.define_field_name ?? '').trim().toLowerCase()
    const byName = new Map(detailFields.map((f) => [nameOf(f), f]))
    const partner = new Map<string, string>()
    for (const [a, b] of WIDE_PAIRS[tableName] ?? []) {
      if (byName.has(a) && byName.has(b)) {
        partner.set(a, b)
        partner.set(b, a)
      }
    }
    const used = new Set<string>()
    const rows: DefineFieldLike[][] = []
    let pending: DefineFieldLike | null = null
    for (const f of detailFields) {
      const n = nameOf(f)
      if (used.has(n)) continue
      const p = partner.get(n)
      if (p && !used.has(p)) {
        // 정해진 짝 — 앞에 남은 칸은 한 줄 전체로 먼저 내보냄
        if (pending) rows.push([pending])
        pending = null
        used.add(n)
        used.add(p)
        rows.push([f, byName.get(p)!])
        continue
      }
      used.add(n)
      if (isFull(f)) {
        if (pending) rows.push([pending])
        pending = null
        rows.push([f])
      } else if (pending) {
        rows.push([pending, f])
        pending = null
      } else {
        pending = f
      }
    }
    if (pending) rows.push([pending])
    return rows
  }, [wide, detailFields, row.record, codesByField, tableName])
  const subtitle = useMemo(() => {
    const titleField = (bundle?.fields ?? []).find((f) =>
      isDefineFieldFlagTrue(f.define_field_show_title)
    )
    const name = String(titleField?.define_field_name ?? '').trim()
    if (name) {
      const raw = getRowValueByField(row.record, name)
      const formatted = formatDefineFieldDisplayValue(
        raw,
        titleField?.define_field_type,
        codesByField[name.toLowerCase()],
        ''
      )
      if (formatted.trim()) return formatted
    }
    if (row.ogcFid != null) return `#${row.ogcFid}`
    return ''
  }, [bundle?.fields, codesByField, row.ogcFid, row.record])

  return (
    <FloatingChrome
      title={title}
      subtitle={subtitle}
      onClose={onClose}
      stackOffset={stackOffset}
      left={floatingLeftPx}
      anchorPosition={anchorPosition}
      zLayer={zLayer}
      collapsed={collapsed}
      onToggleCollapsed={onToggleCollapsed}
      width={wide ? `min(${WIDE_WIDTH_PX}px, calc(100vw - 2rem))` : undefined}
      minFont12={wide}
    >
      <div className="standard-detail-scroll">
        {detailFields.length === 0 ? (
          <p className="standard-detail-attr-empty">표시할 상세 필드가 없습니다.</p>
        ) : wide ? (
          // 하수 설비 상세(Attr)와 같은 표 — 순서대로 둘씩 한 줄, 남는 하나는 한 줄 전체
          <table className="standard-detail-attr-table">
            <tbody>
              {wideRows.map((pair, ri) => (
                <tr key={String(pair[0].define_field_name ?? '') || `r-${ri}`}>
                  {pair.map((f, ci) => {
                    const key = String(f.define_field_name ?? '').trim()
                    const label = getDefineFieldDisplayLabel(key, f.define_field_kor_name)
                    const raw = getRowValueByField(row.record, key)
                    const useBoolCheck = shouldUseBooleanCheckbox(
                      f.define_field_type,
                      columnTypes[key.toLowerCase()],
                      columnTypesReady
                    )
                    const value = formatDefineFieldDisplayValue(
                      raw,
                      f.define_field_type,
                      codesByField[key.toLowerCase()],
                      '—'
                    )
                    return (
                      <Fragment key={key || `c-${ri}-${ci}`}>
                        <th
                          scope="row"
                          className="standard-detail-attr-label standard-detail-attr-cell-border"
                          style={WIDE_FONT}
                          title={label}
                        >
                          {label}
                        </th>
                        <td
                          colSpan={pair.length === 1 ? 3 : 1}
                          className={cn(
                            'standard-detail-attr-value standard-detail-attr-cell-border',
                            isDefineFieldFlagTrue(f.define_field_show_title) &&
                              'standard-detail-attr-value-title'
                          )}
                          style={WIDE_FONT}
                          title={useBoolCheck ? formatBooleanYeobu(raw, '—') : value}
                        >
                          {useBoolCheck ? (
                            <input
                              type="checkbox"
                              className="pointer-events-none h-3.5 w-3.5 accent-primary"
                              title={formatBooleanYeobu(raw, '—')}
                              aria-label={label}
                              aria-readonly="true"
                              checked={parseDefineBooleanValue(raw)}
                              readOnly
                              tabIndex={-1}
                              onChange={() => {}}
                            />
                          ) : (
                            value
                          )}
                        </td>
                      </Fragment>
                    )
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <div className="standard-detail-attr-table">
            {detailFields.map((f, i) => {
              const key = String(f.define_field_name ?? '').trim()
              const label = getDefineFieldDisplayLabel(key, f.define_field_kor_name)
              const raw = getRowValueByField(row.record, key)
              const useBoolCheck = shouldUseBooleanCheckbox(
                f.define_field_type,
                columnTypes[key.toLowerCase()],
                columnTypesReady
              )
              const boolChecked = parseDefineBooleanValue(raw)
              const value = formatDefineFieldDisplayValue(
                raw,
                f.define_field_type,
                codesByField[key.toLowerCase()],
                '—'
              )
              return (
                <div key={key || `d-${i}`} className="contents">
                  <div className="standard-detail-attr-label standard-detail-attr-cell-border">
                    {label}
                  </div>
                  <div
                    className={cn(
                      'standard-detail-attr-value standard-detail-attr-cell-border text-foreground',
                      isDefineFieldFlagTrue(f.define_field_show_title) &&
                        'standard-detail-attr-value-title'
                    )}
                    title={
                      useBoolCheck ? formatBooleanYeobu(raw, '—') : value
                    }
                  >
                    {useBoolCheck ? (
                      <input
                        type="checkbox"
                        className="pointer-events-none h-3.5 w-3.5 accent-primary"
                        title={formatBooleanYeobu(raw, '—')}
                        aria-label={label}
                        aria-readonly="true"
                        checked={boolChecked}
                        readOnly
                        tabIndex={-1}
                        onChange={() => {}}
                      />
                    ) : (
                      value
                    )}
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </div>
    </FloatingChrome>
  )
}
