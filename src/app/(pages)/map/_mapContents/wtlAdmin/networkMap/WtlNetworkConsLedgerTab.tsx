'use client'

import { useEffect, useMemo, useState } from 'react'
import { SquareArrowOutUpRight, X } from 'lucide-react'
import { call } from '@/lib/api'
import {
  getConsLedgerVariant,
  waterSewerLedgerKindFromTable,
  type ConsLedgerKind,
} from '@/lib/consLedgerVariant'
import { MapDetailFloatingPanel } from '../../../_mapComponents/MapDetailFloatingPanel'
import {
  openLayerClickDetailBlank,
  reserveLayerClickDetailBlankWindow,
} from '../../layerClickDetail/openLayerClickDetailBlank'
import type { LayerClickHit } from '../../layerClickDetail/useLayerClickDetail'
import { WtlConsWorkAttrTable } from '../constructionLedger/WtlConsWorkAttrTable'
import {
  geom4326ToWkt5181,
  loadWtlConsDetail,
  loadWtlConsIntersecting,
  type WtlConsIntersectHit,
  type WtlConsLedgerItem,
} from '../constructionLedger/wtlConsLedgerApi'

type Props = {
  /** 시설 도형. 경위도 GeoJSON. 새창보기는 저장 용량 때문에 비어 있다 */
  geom?: GeoJSON.Geometry | null
  /** 도형이 없을 때 다시 읽을 물리 테이블 */
  table?: string | null
  ogcFid?: number | null
  /** 지금 보고 있는 공사대장. 목록·건수에서 뺀다 */
  excludeConsCode?: string | null
  /** 새창 보기 안에서는 설명 모달 대신 공사대장 새 창 */
  explainAsNewWindow?: boolean
}

const GEOM_KEYS = ['geom', 'wkb_geometry', 'shape', 'the_geom', 'geometry']

function asGeoJsonGeom(raw: unknown): GeoJSON.Geometry | null {
  let value = raw
  if (typeof value === 'string') {
    try {
      value = JSON.parse(value)
    } catch {
      return null
    }
  }
  if (!value || typeof value !== 'object' || !('type' in value) || !('coordinates' in value)) {
    return null
  }
  return value as GeoJSON.Geometry
}

function geomFromRow(row: Record<string, unknown> | null | undefined): GeoJSON.Geometry | null {
  if (!row) return null
  for (const key of GEOM_KEYS) {
    const hit = asGeoJsonGeom(row[key])
    if (hit) return hit
  }
  for (const [key, value] of Object.entries(row)) {
    if (!GEOM_KEYS.includes(key.toLowerCase())) continue
    const hit = asGeoJsonGeom(value)
    if (hit) return hit
  }
  return null
}

function doneLabel(row: WtlConsIntersectHit): string {
  const raw = String(row.doneDate || row.sdoneDate || '').trim()
  return raw || '—'
}

type WaterSewerKind = Extract<ConsLedgerKind, 'wtl' | 'swl'>

function openConsLedgerBlank(
  work: WtlConsLedgerItem,
  fallbackGeom: WtlConsIntersectHit['geom4326'],
  kind: WaterSewerKind,
  target?: Window | null
): Window | null {
  const variant = getConsLedgerVariant(kind)
  const geom = work.geom4326 ?? fallbackGeom
  const data: Record<string, unknown> = {
    cons_code: work.consCode,
    cons_name: work.name,
    cons_locat: work.location,
    cons_volum: work.volume,
    amount_pre: work.amountPre,
    amount_var: work.amountVar,
    amount_cha: work.amountCha,
    amount_aft: work.amountAft,
    cont_date: work.contDate,
    start_date: work.startDate,
    done_date: work.doneDate,
    sdone_date: work.sdoneDate,
    busin_name: work.company,
    ceo_name: work.ceo,
    busin_addr: work.companyAddr,
    busin_phon: work.companyPhone,
    direct_pos: work.directorPos,
    direct_nam: work.directorName,
    reason: work.reason,
    descript: work.descript,
  }
  if (geom) data.geom = geom
  const hit: LayerClickHit = {
    key: `${variant.mainTable}:${work.consCode}`,
    tableName: variant.mainTable,
    fieldsTable: variant.mainTable,
    korName: variant.title,
    titleValue: work.name || work.consCode,
    data,
  }
  return openLayerClickDetailBlank(hit, null, null, target)
}

/**
 * 상수 시설 상세 — 시설 도형과 겹치는 상수도 공사대장 목록.
 */
export function WtlNetworkConsLedgerTab({
  geom,
  table,
  ogcFid,
  excludeConsCode,
  explainAsNewWindow = false,
}: Props) {
  const kind: WaterSewerKind = waterSewerLedgerKindFromTable(table) ?? 'wtl'
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [rows, setRows] = useState<WtlConsIntersectHit[]>([])
  const [missingGeom, setMissingGeom] = useState(false)
  const [explainCode, setExplainCode] = useState<string | null>(null)
  const [explainPos, setExplainPos] = useState({ top: 96, left: 96 })
  const [keyword, setKeyword] = useState('')
  const [openingCode, setOpeningCode] = useState<string | null>(null)
  const [openError, setOpenError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    const tableName = String(table ?? '').trim().toLowerCase()
    const fid = ogcFid != null && Number.isFinite(ogcFid) ? ogcFid : null
    const exclude = String(excludeConsCode ?? '').trim()

    async function load() {
      setLoading(true)
      setError(null)
      setMissingGeom(false)
      try {
        let facilityGeom = geom ?? null
        if (!geom4326ToWkt5181(facilityGeom) && tableName && fid != null) {
          const res = await call('', 'POST', {
            service: 'standardService',
            action: 'getLayerTableRowByOgcFid',
            params: { schema: 'layer', table: tableName, ogcFid: fid },
          })
          const body = (res?.data ?? res) as { row?: Record<string, unknown> | null }
          facilityGeom = geomFromRow(body?.row ?? null)
        }
        const wkt = geom4326ToWkt5181(facilityGeom)
        if (!wkt) {
          if (!cancelled) {
            setRows([])
            setMissingGeom(true)
            setLoading(false)
          }
          return
        }
        const res = await loadWtlConsIntersecting(kind, exclude, wkt)
        if (cancelled) return
        setRows(res.rows)
        setError(res.error ?? null)
        setLoading(false)
      } catch (e) {
        if (cancelled) return
        setRows([])
        setError(e instanceof Error ? e.message : '공사대장을 조회하지 못했습니다.')
        setLoading(false)
      }
    }

    void load()
    return () => {
      cancelled = true
    }
  }, [geom, table, ogcFid, excludeConsCode, kind])

  const query = keyword.trim().toLowerCase()
  const filtered = useMemo(() => {
    if (!query) return rows
    return rows.filter((row) => {
      const hay = [row.consName, row.consCode, row.consLocat, doneLabel(row)]
        .join(' ')
        .toLowerCase()
      return hay.includes(query)
    })
  }, [rows, query])

  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden rounded-xl border border-border bg-card">
      <div className="flex shrink-0 items-center gap-1.5 px-2 py-1">
        <div className="standard-search-wrap min-w-0 flex-1">
          <input
            type="text"
            value={keyword}
            onChange={(e) => setKeyword(e.target.value)}
            placeholder="공사명·위치·준공일 검색"
            title="공사명·위치·준공일 검색"
            aria-label="공사대장 검색"
            disabled={loading || missingGeom || rows.length === 0}
            className="standard-search-input h-7 py-1 pl-2 pr-7 text-[11px] disabled:opacity-50"
          />
          {keyword ? (
            <button
              type="button"
              title="검색 초기화"
              aria-label="검색 초기화"
              onClick={() => setKeyword('')}
              className="absolute right-1 top-1/2 inline-flex h-5 w-5 -translate-y-1/2 cursor-pointer items-center justify-center rounded text-muted-foreground/70 transition-colors hover:text-muted-foreground"
            >
              <X className="h-3.5 w-3.5" aria-hidden />
            </button>
          ) : null}
        </div>
        <span className="shrink-0 text-[11px] text-muted-foreground">
          {loading
            ? '조회 중…'
            : query
              ? `${filtered.length} / ${rows.length}건`
              : `${rows.length}건`}
        </span>
      </div>
      {openError ? (
        <p className="shrink-0 px-2 pb-1 text-[11px] text-destructive">{openError}</p>
      ) : null}
      <div className="min-h-0 flex-1 overflow-auto">
        {loading ? (
          <p className="standard-table-empty">공사대장을 조회하는 중입니다.</p>
        ) : error ? (
          <p className="px-2 py-3 text-xs text-destructive">{error}</p>
        ) : missingGeom ? (
          <p className="standard-table-empty">도형이 없어 공사대장을 찾지 못했습니다.</p>
        ) : rows.length === 0 ? (
          <p className="standard-table-empty">이 시설과 겹치는 공사대장이 없습니다.</p>
        ) : filtered.length === 0 ? (
          <p className="standard-table-empty">검색 결과가 없습니다.</p>
        ) : (
          <table className="w-full min-w-0 table-fixed border-separate border-spacing-0 text-left text-[11px]">
            <thead className="sticky top-0 z-3">
              <tr>
                <th className="standard-table-th-left relative h-8 border-b border-t border-border bg-muted px-2 py-0 align-middle text-[11px] font-semibold leading-none text-foreground/90">
                  공사명
                </th>
                <th className="standard-table-th-left relative h-8 w-[34%] border-b border-t border-border bg-muted px-2 py-0 align-middle text-[11px] font-semibold leading-none text-foreground/90">
                  위치
                </th>
                <th className="standard-table-th-left relative h-8 w-[28%] border-b border-t border-border bg-muted px-2 py-0 align-middle text-[11px] font-semibold leading-none text-foreground/90">
                  준공일
                </th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((row) => (
                <tr key={row.consCode} className="standard-list-row">
                  <td className="standard-detail-tab-td border-b border-border" title={row.consName || row.consCode}>
                    {row.consName || row.consCode}
                  </td>
                  <td className="standard-detail-tab-td border-b border-border" title={row.consLocat}>
                    {row.consLocat || '—'}
                  </td>
                  <td className="standard-detail-tab-td border-b border-border" title={doneLabel(row)}>
                    <div className="flex items-center justify-between gap-1">
                      <span className="min-w-0 truncate">{doneLabel(row)}</span>
                      <button
                        type="button"
                        title="공사대장 설명"
                        aria-label="공사대장 설명"
                        disabled={openingCode === row.consCode}
                        className="inline-flex h-5 w-5 shrink-0 cursor-pointer items-center justify-center rounded text-primary hover:bg-primary/10 disabled:cursor-wait disabled:opacity-50"
                        onClick={(e) => {
                          e.stopPropagation()
                          if (explainAsNewWindow) {
                            const popup = reserveLayerClickDetailBlankWindow(
                              `ggnrConsExplain_${row.consCode}`
                            )
                            if (!popup) {
                              setOpenError('새 창을 열지 못했습니다. 팝업 차단을 확인해 주세요.')
                              return
                            }
                            setOpeningCode(row.consCode)
                            setOpenError(null)
                            void loadWtlConsDetail(kind, row.consCode)
                              .then((result) => {
                                if (!result.row) {
                                  popup.close()
                                  setOpenError(result.error || '공사 설명을 불러오지 못했습니다.')
                                  return
                                }
                                const opened = openConsLedgerBlank(
                                  result.row,
                                  row.geom4326,
                                  kind,
                                  popup
                                )
                                if (!opened) {
                                  popup.close()
                                  setOpenError('새 창을 열지 못했습니다. 팝업 차단을 확인해 주세요.')
                                }
                              })
                              .catch((err: unknown) => {
                                popup.close()
                                setOpenError(
                                  err instanceof Error ? err.message : '새 창을 열지 못했습니다.'
                                )
                              })
                              .finally(() => setOpeningCode(null))
                            return
                          }
                          const rect = e.currentTarget.getBoundingClientRect()
                          setExplainPos({
                            top: Math.max(8, rect.top - 8),
                            left: Math.max(8, rect.left - 400),
                          })
                          setExplainCode(row.consCode)
                        }}
                      >
                        <SquareArrowOutUpRight className="h-3.5 w-3.5" aria-hidden />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      {explainCode ? (
        <ConsExplainModal
          consCode={explainCode}
          kind={kind}
          position={explainPos}
          onClose={() => setExplainCode(null)}
        />
      ) : null}
    </div>
  )
}

function ConsExplainModal({
  consCode,
  kind,
  position,
  onClose,
}: {
  consCode: string
  kind: WaterSewerKind
  position: { top: number; left: number }
  onClose: () => void
}) {
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [work, setWork] = useState<WtlConsLedgerItem | null>(null)

  useEffect(() => {
    let cancelled = false
    setLoading(true)
    setError(null)
    setWork(null)
    void loadWtlConsDetail(kind, consCode).then((result) => {
      if (cancelled) return
      setLoading(false)
      if (!result.row) {
        setError(result.error || '공사 설명을 불러오지 못했습니다.')
        return
      }
      setWork(result.row)
    })
    return () => {
      cancelled = true
    }
  }, [consCode, kind])

  return (
    <MapDetailFloatingPanel
      key={consCode}
      layer="공사대장"
      title={work?.name || consCode}
      allowMinimize={false}
      onClose={onClose}
      width="min(420px, calc(100vw - 2rem))"
      maxHeight="70vh"
      defaultPosition={position}
    >
      <div className="standard-detail-scroll px-2 py-2">
        {loading ? (
          <p className="standard-detail-loading">공사 설명을 불러오는 중…</p>
        ) : error ? (
          <p className="standard-detail-attr-empty">{error}</p>
        ) : work ? (
          <WtlConsWorkAttrTable work={work} kind={kind} />
        ) : null}
      </div>
    </MapDetailFloatingPanel>
  )
}
