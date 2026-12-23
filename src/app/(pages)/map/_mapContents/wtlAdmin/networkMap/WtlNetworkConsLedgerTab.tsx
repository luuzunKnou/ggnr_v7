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
                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            import { WTL_CONS_FIELD_LABEL } from '../constructionLedger/wtlConsUtils'
import {
  geom4326ToWkt5181,
  loadWtlConsDetail,
  loadWtlConsIntersecting,
  type WtlConsIntersectHit,
  type WtlConsLedgerItem,
} from '../constructionLedger/wtlConsLedgerApi'

const EXPLAIN_COMPACT_W = 360
const EXPLAIN_EXPANDED_W = 480
const EXPLAIN_COMPACT_H = 260
const EXPLAIN_EXPANDED_H = 520
const EXPLAIN_EDGE = 8
const EXPLAIN_GAP = 10

function clamp(n: number, min: number, max: number): number {
  if (max < min) return min
  return Math.min(Math.max(n, min), max)
}

/** 클릭(버튼)을 모달 하단 앵커로 — 위로 펼쳐 너무 밑에 뜨지 않게 */
function placeExplainPanel(
  anchor: DOMRect,
  panelW: number,
  panelH: number
): { top: number; left: number } {
  const vw = typeof window !== 'undefined' ? window.innerWidth : 1280
  const vh = typeof window !== 'undefined' ? window.innerHeight : 800
  const w = Math.min(panelW, Math.max(160, vw - EXPLAIN_EDGE * 2))
  const h = Math.min(panelH, Math.max(120, vh - EXPLAIN_EDGE * 2))

  // A: 버튼 왼쪽 아래 ≈ 모달 왼쪽 아래 → 위·오른쪽 펼침
  const leftA = anchor.left
  const topA = anchor.top - h - EXPLAIN_GAP
  // B: 버튼 오른쪽 아래 ≈ 모달 오른쪽 아래 → 위·왼쪽 펼침
  const leftB = anchor.right - w
  const topB = anchor.top - h - EXPLAIN_GAP

  const overflow = (left: number, top: number) => {
    const oL = Math.max(0, EXPLAIN_EDGE - left)
    const oT = Math.max(0, EXPLAIN_EDGE - top)
    const oR = Math.max(0, left + w - (vw - EXPLAIN_EDGE))
    const oB = Math.max(0, top + h - (vh - EXPLAIN_EDGE))
    return oL + oT + oR + oB
  }

  const scoreA = overflow(leftA, topA)
  const scoreB = overflow(leftB, topB)
  let left = leftA
  let top = topA
  if (scoreB < scoreA) {
    left = leftB
    top = topB
  } else if (scoreB === scoreA && anchor.left > vw / 2) {
    left = leftB
    top = topB
  }

  return {
    left: clamp(left, EXPLAIN_EDGE, Math.max(EXPLAIN_EDGE, vw - w - EXPLAIN_EDGE)),
    top: clamp(top, EXPLAIN_EDGE, Math.max(EXPLAIN_EDGE, vh - h - EXPLAIN_EDGE)),
  }
}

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
  /** «조회» — 부모 레이어 상세를 해당 공사 hit 로 교체 (공사이력과 동일) */
  onNavigateToHit?: (hit: LayerClickHit) => void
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

function buildConsLedgerLayerHit(
  work: WtlConsLedgerItem,
  kind: WaterSewerKind,
  fallbackGeom?: WtlConsIntersectHit['geom4326']
): LayerClickHit {
  const variant = getConsLedgerVariant(kind)
  const geom = work.geom4326 ?? fallbackGeom ?? null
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
  return {
    key: `${variant.mainTable}:${work.consCode}`,
    tableName: variant.mainTable,
    fieldsTable: variant.mainTable,
    korName: variant.title,
    titleValue: work.name || work.consCode,
    data,
  }
}

function openConsLedgerBlank(
  work: WtlConsLedgerItem,
  fallbackGeom: WtlConsIntersectHit['geom4326'],
  kind: WaterSewerKind,
  target?: Window | null
): Window | null {
  return openLayerClickDetailBlank(
    buildConsLedgerLayerHit(work, kind, fallbackGeom),
    null,
    null,
    target
  )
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
  onNavigateToHit,
}: Props) {
  const kind: WaterSewerKind = waterSewerLedgerKindFromTable(table) ?? 'wtl'
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [rows, setRows] = useState<WtlConsIntersectHit[]>([])
  const [missingGeom, setMissingGeom] = useState(false)
  const [explainHit, setExplainHit] = useState<WtlConsIntersectHit | null>(null)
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
                          setExplainPos(
                            placeExplainPanel(rect, EXPLAIN_COMPACT_W, EXPLAIN_COMPACT_H)
                          )
                          setExplainHit(row)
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
      {explainHit ? (
        <ConsExplainModal
          hit={explainHit}
          kind={kind}
          position={explainPos}
          onPositionChange={setExplainPos}
          onClose={() => setExplainHit(null)}
          onNavigateToHit={onNavigateToHit}
        />
      ) : null}
    </div>
  )
}

function ConsExplainModal({
  hit,
  kind,
  position,
  onPositionChange,
  onClose,
  onNavigateToHit,
}: {
  hit: WtlConsIntersectHit
  kind: WaterSewerKind
  position: { top: number; left: number }
  onPositionChange: (next: { top: number; left: number }) => void
  onClose: () => void
  onNavigateToHit?: (next: LayerClickHit) => void
}) {
  const consCode = hit.consCode
  const [expanded, setExpanded] = useState(false)
  const [loading, setLoading] = useState(false)
  const [navigating, setNavigating] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [work, setWork] = useState<WtlConsLedgerItem | null>(null)
  const [focusToken, setFocusToken] = useState(0)

  useEffect(() => {
    setExpanded(false)
    setWork(null)
    setError(null)
    setLoading(false)
  }, [consCode])

  useEffect(() => {
    if (!expanded) return
    if (work?.consCode === consCode) return
    let cancelled = false
    setLoading(true)
    setError(null)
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
  }, [expanded, consCode, kind, work?.consCode])

  const compactRows = useMemo(
    () => [
      {
        key: 'consCode',
        label: WTL_CONS_FIELD_LABEL.consCode,
        value: consCode || '—',
      },
      {
        key: 'name',
        label: WTL_CONS_FIELD_LABEL.name,
        value: hit.consName || consCode || '—',
      },
      {
        key: 'location',
        label: WTL_CONS_FIELD_LABEL.location,
        value: hit.consLocat || '—',
      },
      {
        key: 'doneDate',
        label: WTL_CONS_FIELD_LABEL.doneDate,
        value: doneLabel(hit),
      },
    ],
    [consCode, hit]
  )

  const toggleExpanded = (next: boolean) => {
    setExpanded(next)
    const panelW = next ? EXPLAIN_EXPANDED_W : EXPLAIN_COMPACT_W
    const panelH = next ? EXPLAIN_EXPANDED_H : EXPLAIN_COMPACT_H
    // 현재 패널 좌상단을 유지하되, 커지면 화면 안으로만 클램프
    const vw = typeof window !== 'undefined' ? window.innerWidth : 1280
    const vh = typeof window !== 'undefined' ? window.innerHeight : 800
    const w = Math.min(panelW, Math.max(160, vw - EXPLAIN_EDGE * 2))
    const h = Math.min(panelH, Math.max(120, vh - EXPLAIN_EDGE * 2))
    const nextPos = {
      left: clamp(position.left, EXPLAIN_EDGE, Math.max(EXPLAIN_EDGE, vw - w - EXPLAIN_EDGE)),
      top: clamp(position.top, EXPLAIN_EDGE, Math.max(EXPLAIN_EDGE, vh - h - EXPLAIN_EDGE)),
    }
    onPositionChange(nextPos)
    setFocusToken((n) => n + 1)
  }

  return (
    <MapDetailFloatingPanel
      key={`${consCode}-${expanded ? 'full' : 'sum'}`}
      layer="공사대장"
      title={hit.consName || work?.name || consCode}
      allowMinimize={false}
      onClose={onClose}
      focusToken={focusToken}
      width={
        expanded
          ? `min(${EXPLAIN_EXPANDED_W}px, calc(100vw - 2rem))`
          : `min(${EXPLAIN_COMPACT_W}px, calc(100vw - 2rem))`
      }
      maxHeight={expanded ? '78vh' : '50vh'}
      defaultPosition={position}
    >
      <div className="standard-detail-scroll px-2 py-2">
        {expanded ? (
          loading ? (
            <p className="standard-detail-loading">공사 설명을 불러오는 중…</p>
          ) : error ? (
            <p className="standard-detail-attr-empty">{error}</p>
          ) : work ? (
            <WtlConsWorkAttrTable work={work} kind={kind} />
          ) : null
        ) : (
          <>
            <table className="standard-detail-attr-table">
              <tbody>
                {compactRows.map((row) => (
                  <tr key={row.key}>
                    <th
                      scope="row"
                      className="standard-detail-attr-label standard-detail-attr-cell-border"
                      title={row.label}
                    >
                      {row.label}
                    </th>
                    <td
                      className="standard-detail-attr-value standard-detail-attr-cell-border text-foreground"
                      title={row.value}
                    >
                      {row.value}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {error ? (
              <p className="mt-1 px-1 text-[11px] text-destructive" role="alert">
                {error}
              </p>
            ) : null}
          </>
        )}
      </div>
      <div className="standard-detail-edit-footer flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-1.5">
          {expanded ? (
            <button
              type="button"
              className="standard-detail-hdr-btn cursor-pointer"
              onClick={() => toggleExpanded(false)}
            >
              요약
            </button>
          ) : (
            <button
              type="button"
              className="standard-detail-hdr-btn cursor-pointer text-primary"
              onClick={() => toggleExpanded(true)}
            >
              자세히
            </button>
          )}
          {onNavigateToHit ? (
            <button
              type="button"
              className="standard-detail-hdr-btn cursor-pointer text-primary"
              title="해당 공사 속성·관련목록으로 이동"
              disabled={navigating}
              onClick={() => {
                void (async () => {
                  setNavigating(true)
                  setError(null)
                  try {
                    let row = work
                    if (!row || row.consCode !== consCode) {
                      const result = await loadWtlConsDetail(kind, consCode)
                      if (!result.row) {
                        setError(result.error || '공사 정보를 불러오지 못했습니다.')
                        return
                      }
                      row = result.row
                      setWork(result.row)
                    }
                    onNavigateToHit(buildConsLedgerLayerHit(row, kind, hit.geom4326))
                    onClose()
                  } catch (err: unknown) {
                    setError(
                      err instanceof Error ? err.message : '공사 정보를 불러오지 못했습니다.'
                    )
                  } finally {
                    setNavigating(false)
                  }
                })()
              }}
            >
              {navigating ? '조회 중…' : '조회'}
            </button>
          ) : null}
        </div>
      </div>
    </MapDetailFloatingPanel>
  )
}
