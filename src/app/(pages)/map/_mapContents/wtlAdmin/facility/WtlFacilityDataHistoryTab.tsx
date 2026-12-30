'use client'

/**
 * 해당 행의 data_log 이력 조회 (시설관리·관망조회 등 공용)
 */
import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent } from 'react'
import { Loader2, Undo2 } from 'lucide-react'
import { GeomMiniMap, isGeomDetail } from './GeomMiniMap'
import { call } from '@/lib/api'
import { MAP_UI_Z } from '@/lib/mapUiZIndex'
import { cn } from '@/lib/utils'
import { useSerWriteAccess } from '@/hooks/useSerWriteAccess'
import { isDefineFieldCodeType, resolveDefineCodeLabel } from '@/lib/defineLayerCodeDisplay'
import {
  loadWtlDefineDisplayBundle,
  peekWtlDefineDisplayBundle,
  type WtlDefineDisplayBundle,
} from '../networkMap/wtlNetworkDefineDisplayCache'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@/app/shadcnComponents/ui/dialog'
import {
  getRowKey,
  getRowValueByField,
  isDefineFieldFlagTrue,
  type DefineFieldLike,
} from '../../../_mapComponents/standard/defineLayerRowUtils'
const DEFAULT_SER_ENG = 'wtlFacility'

type DetailAttr = {
  name: string
  before?: string
  after?: string
  value?: string
  colName?: string
  ddKey?: number
  canRevert?: boolean
}

type HistoryRow = {
  id: string
  date: string
  userId: string
  userName: string
  /** SHP | Excel | 지도 등 */
  source?: string
  category: string
  groupName: string
  layerName: string
  keyField: string
  keyValue: string
  workType: string
  contents?: string
  canDetail: boolean
  canRevertAll?: boolean
  details?: DetailAttr[]
}

/** 시설·관망 등 이력 조회에 필요한 최소 행 정보 */
export type WtlDataHistorySourceRow = {
  id: string
  record: Record<string, unknown>
  tableName?: string | null
  fieldsTable?: string | null
  fieldsTableFallback?: string | null
  ogcFid?: number | null
}

type Props = {
  row: WtlDataHistorySourceRow
  fields: DefineFieldLike[]
  /** 메뉴별 쓰기 권한 키. 기본 시설관리 */
  serEng?: string
  /** 되돌리기 성공 후 상세·목록 갱신 */
  onReverted?: () => void
  /** 추가 키 후보(예: 시설명|점검년도 누적키). row에서 뽑은 값과 합친다 */
  extraKeyValues?: string[]
  /**
   * 이력 키 필드 고정(예: cons_code).
   * 있으면 API·키 수집에 사용해 다른 키(ogc_fid 등)와 섞이지 않게 한다.
   */
  historyKeyField?: string | null
  /**
   * true면 상세를 중첩 Dialog 대신 목록 아래 인라인으로 연다.
   * (이미 Dialog 안에 넣을 때 중첩 모달이 안 보이는 경우)
   */
  detailInline?: boolean
  /**
   * true면 속성·변경전·변경후를 목록과 같은 한 줄에 펼친다.
   * (후보지 변경이력 모달용)
   */
  flatRows?: boolean
  /** true면 표 글꼴 12px (하수 시설/설비 전용) */
  largeFont?: boolean
}

type FlatLine = {
  key: string
  hist: HistoryRow
  attr: string
  colName?: string
  before: string
  after: string
  isCompare: boolean
}

const PAGE_SIZE = 30

function cellText(v: string | null | undefined): string {
  const s = String(v ?? '').trim()
  return s || '—'
}

function collectKeyValues(
  row: WtlDataHistorySourceRow,
  fields: DefineFieldLike[]
): string[] {
  const out = new Set<string>()
  const keyField =
    fields.find((f) =>
      isDefineFieldFlagTrue(
        (f as DefineFieldLike & { define_field_is_key?: unknown }).define_field_is_key
      )
    ) ?? null
  const keyName = String(keyField?.define_field_name ?? '').trim() || null
  const fromKey = getRowKey(row.record, keyName)
  if (fromKey != null && String(fromKey).trim()) out.add(String(fromKey).trim())

  const ftr = getRowValueByField(row.record, 'ftr_idn')
  if (ftr != null && String(ftr).trim()) out.add(String(ftr).trim())

  if (row.ogcFid != null && Number.isFinite(row.ogcFid)) {
    out.add(String(row.ogcFid))
  }
  const ogc = getRowValueByField(row.record, 'ogc_fid')
  if (ogc != null && String(ogc).trim()) out.add(String(ogc).trim())

  return [...out]
}

/** 목록에 되돌리기 버튼 표시 — 상세 가능한 추가·수정(되돌리기 이력 자체는 제외) */
function canShowRevert(row: HistoryRow): boolean {
  if (!row.canDetail) return false
  return row.workType === '추가' || row.workType === '수정'
}

/** 실행 가능 — 수정만 (추가·지도 공통 모달과 동일하게 비활성) */
function canExecuteRevert(row: HistoryRow): boolean {
  return canShowRevert(row) && row.workType === '수정'
}

/**
 * 이력 탭 글자 12px — 공통 표 클래스(standard-detail-tab-td·th, 푸터)가 11px 로 박혀 있어
 * 이 탭 안에서만 하위 선택자로 덮어씀 (하위 선택자라 공통 클래스보다 우선, 다른 화면의 표는 그대로)
 */
const BASE_ROOT = 'flex h-full min-h-0 flex-col overflow-hidden'
const HISTORY_TAB_FONT =
  'flex h-full min-h-0 flex-col overflow-hidden [&_th]:text-[12px] [&_td]:text-[12px] [&_td_span]:text-[12px] [&_.standard-list-footer]:text-[12px]'

export function WtlFacilityDataHistoryTab({
  row,
  fields,
  serEng = DEFAULT_SER_ENG,
  onReverted,
  extraKeyValues,
  historyKeyField = null,
  detailInline = false,
  flatRows = false,
  largeFont = false,
}: Props) {
  const canWrite = useSerWriteAccess(serEng)
  const [rows, setRows] = useState<HistoryRow[]>([])
  const [flatLines, setFlatLines] = useState<FlatLine[]>([])
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [detailRow, setDetailRow] = useState<HistoryRow | null>(null)
  const [detailLoading, setDetailLoading] = useState(false)
  const [actionLoading, setActionLoading] = useState(false)
  /** 코드(CODE) 필드의 한글명 표시용 — 시설 상세와 같은 정의·코드표 캐시 */
  const [bundle, setBundle] = useState<WtlDefineDisplayBundle | null>(null)
  const bundleTable = String(row.fieldsTable || row.tableName || '').trim()
  const bundleFallback = row.fieldsTableFallback
  useEffect(() => {
    if (!bundleTable) return
    const peeked = peekWtlDefineDisplayBundle(bundleTable, bundleFallback)
    if (peeked) {
      setBundle(peeked)
      return
    }
    let cancelled = false
    void loadWtlDefineDisplayBundle(bundleTable, bundleFallback).then((b) => {
      if (!cancelled) setBundle(b)
    })
    return () => {
      cancelled = true
    }
  }, [bundleTable, bundleFallback])
  /** 코드 필드 값이면 '한글명 (코드)' 로, 아니면 그대로 */
  const showCode = useCallback(
    (d: { colName?: string; name?: string }, raw: string | undefined): string | undefined => {
      const v = String(raw ?? '').trim()
      if (!v || v === '—') return raw
      const col = String(d.colName ?? '').trim().toLowerCase()
      const nm = String(d.name ?? '').trim()
      const match = (list: DefineFieldLike[]) =>
        list.find((f) => {
          const fn = String(f.define_field_name ?? '').trim().toLowerCase()
          return (col && fn === col) || (nm && (fn === nm.toLowerCase() || f.define_field_kor_name === nm))
        })
      const def = match(fields) ?? match(bundle?.fields ?? [])
      if (!def || !isDefineFieldCodeType(def.define_field_type)) return raw
      const codes = bundle?.codesByField[String(def.define_field_name ?? '').trim().toLowerCase()]
      const label = resolveDefineCodeLabel(codes, v, '')
      return label && label !== v ? `${label} (${v})` : raw
    },
    [fields, bundle]
  )

  const tableName = useMemo(
    () =>
      String(row.tableName || row.fieldsTable || '')
        .trim()
        .replace(/^.*\./, '')
        .toLowerCase(),
    [row.tableName, row.fieldsTable]
  )

  const pinnedKeyField = String(historyKeyField ?? '')
    .trim()
    .toLowerCase()

  /**
   * 키 값은 문자열로 묶어 비교한다 — row·fields 가 새 객체로 와도(필드 정의 늦게 도착, 목록 새로고침)
   * 값이 같으면 목록을 다시 부르지 않는다. (다시 부르면 열리던 상세 모달이 닫혔다 열려 오버레이가 꼬였음)
   */
  const keyValuesKey = useMemo(() => {
    if (pinnedKeyField) {
      const fromRecord = getRowValueByField(row.record, pinnedKeyField)
      const pinned = [
        fromRecord != null ? String(fromRecord).trim() : '',
        ...((extraKeyValues ?? []).map((v) => String(v ?? '').trim())),
      ].filter(Boolean)
      return [...new Set(pinned)].join('\u0000')
    }
    const base = collectKeyValues(row, fields)
    const extra = (extraKeyValues ?? []).map((v) => String(v ?? '').trim()).filter(Boolean)
    return [...new Set([...base, ...extra])].join('\u0000')
  }, [row, fields, extraKeyValues, pinnedKeyField])
  const keyValues = useMemo(() => (keyValuesKey ? keyValuesKey.split('\u0000') : []), [keyValuesKey])
  /** 상세 요청 번호 — 닫았거나 다른 행을 연 뒤 도착한 응답은 버린다 */
  const detailReqRef = useRef(0)
  const closeDetail = useCallback(() => {
    detailReqRef.current += 1
    setDetailRow(null)
    setDetailLoading(false)
  }, [])
  /** 다른 시설로 바뀌면 상세 닫기 (렌더 중 이전 값 비교) */
  const facilityKey = `${tableName}|${String(row.id ?? '')}`
  const [prevFacilityKey, setPrevFacilityKey] = useState(facilityKey)
  if (prevFacilityKey !== facilityKey) {
    setPrevFacilityKey(facilityKey)
    setDetailRow(null)
    setDetailLoading(false)
  }
  /** 응답이 왔을 때 시설이 그대로인지 보는 용도 */
  const facilityKeyRef = useRef(facilityKey)
  useEffect(() => {
    facilityKeyRef.current = facilityKey
  }, [facilityKey])

  const loadList = useCallback(async () => {
    if (!tableName || keyValues.length === 0) {
      setRows([])
      setFlatLines([])
      setTotal(0)
      setError(null)
      return
    }
    setLoading(true)
    setError(null)
    try {
      const res = await call('', 'POST', {
        service: 'dataHistoryService',
        action: 'getDataHistoryList',
        params: {
          tableName,
          keyValue: keyValues,
          ...(pinnedKeyField ? { keyField: pinnedKeyField } : {}),
          page: 1,
          limit: PAGE_SIZE,
          excludeWorkTypes: ['조회'],
        },
      })
      const data = res?.data ?? res
      if (!data?.success) {
        setRows([])
        setFlatLines([])
        setTotal(0)
        setError(String(data?.error ?? '이력을 불러오지 못했습니다.'))
        return
      }
      const list = (data.data as HistoryRow[]) ?? []
      setRows(list)
      setTotal(Number(data.total ?? 0))

      if (flatRows) {
        const withDetail = await Promise.all(
          list.map(async (item) => {
            if (!item.canDetail) {
              return { ...item, details: [] as DetailAttr[] }
            }
            try {
              const dRes = await call('', 'POST', {
                service: 'dataHistoryService',
                action: 'getDataHistoryDetail',
                params: { id: item.id },
              })
              const dData = dRes?.data ?? dRes
              const details =
                dData?.success && Array.isArray(dData?.data?.details)
                  ? (dData.data.details as DetailAttr[])
                  : []
              return { ...item, details }
            } catch {
              return { ...item, details: [] as DetailAttr[] }
            }
          })
        )
        const shortenHistVal = (raw: string, attrName: string) => {
          const s = cellText(raw)
          if (s === '—') return s
          const isGeom =
            /geom/i.test(attrName) ||
            s.startsWith('{') ||
            s.includes('"type":"Multi') ||
            s.includes('"type":"Line') ||
            s.includes('"coordinates"')
          if (isGeom) return '도형 변경'
          if (s.length > 80) return `${s.slice(0, 80)}…`
          return s
        }
        const lines: FlatLine[] = []
        for (const h of withDetail) {
          const isCompare = h.workType === '수정' || h.workType === '되돌리기'
          const details = h.details ?? []
          if (details.length === 0) {
            const summary = String(h.contents ?? '').trim()
            lines.push({
              key: `${h.id}-empty`,
              hist: h,
              attr: summary || (String(h.category ?? '').includes('SHP') ? 'SHP 반영' : '—'),
              before: '—',
              after: summary || '—',
              isCompare,
            })
            continue
          }
          details.forEach((d, i) => {
            const attr = cellText(d.name)
            const afterRaw = isCompare ? cellText(d.after) : cellText(d.value ?? d.after)
            lines.push({
              key: `${h.id}-${d.ddKey ?? d.colName ?? d.name}-${i}`,
              hist: h,
              attr,
              colName: d.colName,
              before: isCompare ? shortenHistVal(cellText(d.before), attr) : '—',
              after: shortenHistVal(afterRaw, attr),
              isCompare,
            })
          })
        }
        setFlatLines(lines)
      } else {
        setFlatLines([])
      }
    } catch (e: unknown) {
      setRows([])
      setFlatLines([])
      setTotal(0)
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setLoading(false)
    }
  }, [tableName, keyValues, flatRows, pinnedKeyField])

  useEffect(() => {
    void loadList()
  }, [loadList])

  const openDetail = async (item: HistoryRow) => {
    if (!item.canDetail) return
    const req = ++detailReqRef.current
    const openedFor = facilityKeyRef.current
    /** 닫았거나 다른 행·시설로 바뀐 뒤 도착한 응답이면 true */
    const stale = () => req !== detailReqRef.current || openedFor !== facilityKeyRef.current
    setDetailLoading(true)
    setDetailRow({ ...item, details: [] })
    try {
      const res = await call('', 'POST', {
        service: 'dataHistoryService',
        action: 'getDataHistoryDetail',
        params: { id: item.id },
      })
      if (stale()) return
      const data = res?.data ?? res
      if (!data?.success || !data?.data) {
        setDetailRow({ ...item, details: [] })
        return
      }
      const d = data.data as HistoryRow
      setDetailRow({
        ...item,
        ...d,
        details: Array.isArray(d.details) ? d.details : [],
      })
    } catch {
      if (stale()) return
      setDetailRow({ ...item, details: [] })
    } finally {
      if (!stale()) setDetailLoading(false)
    }
  }

  const handleRevertRow = async (item: HistoryRow, e?: MouseEvent) => {
    e?.stopPropagation()
    if (!canWrite || !canExecuteRevert(item)) return
    if (
      !window.confirm(
        '되돌리기를 실행합니다.\n이 이력의 속성을 변경 전 값으로 되돌립니다. 계속할까요?'
      )
    ) {
      return
    }
    setActionLoading(true)
    setError(null)
    try {
      const res = await call('', 'POST', {
        service: 'dataHistoryService',
        action: 'revertDataHistoryRow',
        params: { id: item.id },
      })
      const data = res?.data ?? res
      if (!data?.success) {
        setError(String(data?.error ?? '되돌리기에 실패했습니다.'))
        return
      }
      const n = Number(data.revertedCount ?? 0)
      window.alert(
        n > 0 ? `되돌리기 완료 (${n}개 속성)` : '되돌리기를 완료했습니다.'
      )
      closeDetail()
      void loadList()
      onReverted?.()
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setActionLoading(false)
    }
  }

  const isCompare =
    detailRow?.workType === '수정' || detailRow?.workType === '되돌리기'

  if (!tableName || keyValues.length === 0) {
    return (
      <p className="standard-table-empty px-3 py-3">
        행 키를 찾을 수 없어 이력을 표시하지 않습니다.
      </p>
    )
  }

  if (flatRows) {
    const flatColCount = 6
    return (
      <div className={largeFont ? HISTORY_TAB_FONT : BASE_ROOT}>
        <div className="standard-list-scroll min-h-0 flex-1">
          <table className="standard-detail-tab-table">
            <colgroup>
              <col style={{ width: '9rem' }} />
              <col style={{ width: '6.5rem' }} />
              <col style={{ width: '5.5rem' }} />
              <col style={{ width: '7rem' }} />
              <col />
              <col />
            </colgroup>
            <thead className="standard-detail-table-thead">
              <tr>
                <th className="standard-detail-table-th standard-table-th-left">일자</th>
                <th className="standard-detail-table-th standard-table-th-left">사용자</th>
                <th className="standard-detail-table-th standard-table-th-left whitespace-nowrap">
                  작업
                </th>
                <th className="standard-detail-table-th standard-table-th-left">속성</th>
                <th className="standard-detail-table-th standard-table-th-left">변경 전</th>
                <th className="standard-detail-table-th standard-table-th-left">변경 후</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                Array.from({ length: 12 }, (_, ri) => (
                  <tr key={`sk-flat-${ri}`} className="pointer-events-none" aria-hidden>
                    {Array.from({ length: flatColCount }, (_, ci) => (
                      <td key={`sk-flat-${ri}-${ci}`} className="standard-detail-tab-td">
                        <div className="h-3 w-[70%] animate-pulse rounded bg-muted" />
                      </td>
                    ))}
                  </tr>
                ))
              ) : error ? (
                <tr>
                  <td colSpan={flatColCount} className="standard-table-empty text-destructive">
                    {error}
                  </td>
                </tr>
              ) : flatLines.length === 0 ? (
                <tr>
                  <td colSpan={flatColCount} className="standard-table-empty">
                    이 데이터의 이력이 없습니다.
                  </td>
                </tr>
              ) : (
                flatLines.map((line) => {
                  const r = line.hist
                  const userLabel =
                    [r.userName, r.userId].filter((s) => String(s ?? '').trim()).join(' / ') || '—'
                  const src = String(r.category ?? '').trim()
                  const workLabel =
                    src && (src.includes('SHP') || src.includes('Excel') || src.includes('엑셀'))
                      ? `${cellText(r.workType)} · ${src.replace(/\s*업로드$/, '')}`
                      : cellText(r.workType)
                  return (
                    <tr key={line.key} className="standard-list-row">
                      <td className="standard-detail-tab-td whitespace-nowrap" title={r.date}>
                        {cellText(r.date)}
                      </td>
                      <td className="standard-detail-tab-td" title={userLabel}>
                        {userLabel}
                      </td>
                      <td className="standard-detail-tab-td whitespace-nowrap" title={workLabel}>
                        {workLabel}
                      </td>
                      <td className="standard-detail-tab-td" title={line.attr}>
                        {line.attr}
                      </td>
                      <td className="standard-detail-tab-td break-all" title={showCode(line, line.before)}>
                        {line.isCompare ? showCode(line, line.before) : '—'}
                      </td>
                      <td className="standard-detail-tab-td break-all" title={showCode(line, line.after)}>
                        {showCode(line, line.after)}
                      </td>
                    </tr>
                  )
                })
              )}
            </tbody>
          </table>
        </div>
        <div className="standard-list-footer">
          {loading
            ? '조회 중…'
            : `총 ${total}건 이력 · ${flatLines.length}개 항목${total > rows.length ? ` (최근 ${rows.length}건 이력)` : ''}`}
        </div>
      </div>
    )
  }

  const histColCount = canWrite ? 5 : 4

  const detailBody = (
    <>
      {detailLoading ? (
        <div className="flex items-center justify-center gap-2 py-8 text-xs text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> 불러오는 중…
        </div>
      ) : !(detailRow?.details?.length) ? (
        <p className="py-6 text-center text-xs text-muted-foreground">변경된 속성이 없습니다.</p>
      ) : (
        <div className="overflow-hidden rounded border border-border">
          <table className="w-full table-fixed text-xs">
            <colgroup>
              <col style={{ width: '14rem' }} />
              <col />
              {isCompare ? <col /> : null}
            </colgroup>
            <thead className="standard-detail-table-thead">
              <tr>
                <th className="standard-detail-table-th standard-table-th-left">속성</th>
                {isCompare ? (
                  <>
                    <th className="standard-detail-table-th standard-table-th-left">변경 전</th>
                    <th className="standard-detail-table-th standard-table-th-left">변경 후</th>
                  </>
                ) : (
                  <th className="standard-detail-table-th standard-table-th-left">값</th>
                )}
              </tr>
            </thead>
            <tbody>
              {detailRow!.details!.map((d, i) => (
                <tr key={`${d.name}-${i}`} className="border-t border-border">
                  <td className="px-2 py-1.5 align-top text-muted-foreground" title={d.name}>
                    {cellText(d.name)}
                  </td>
                  {isGeomDetail(d) ? (
                    <td colSpan={isCompare ? 2 : 1} className="px-2 py-1.5 align-top">
                      <GeomMiniMap
                        before={isCompare ? d.before : undefined}
                        after={isCompare ? d.after : (d.value ?? d.after)}
                      />
                    </td>
                  ) : isCompare ? (
                    <>
                      <td className="break-all px-2 py-1.5 align-top" title={showCode(d, d.before)}>
                        {cellText(showCode(d, d.before))}
                      </td>
                      <td className="break-all px-2 py-1.5 align-top" title={showCode(d, d.after)}>
                        {cellText(showCode(d, d.after))}
                      </td>
                    </>
                  ) : (
                    <td className="break-all px-2 py-1.5 align-top" title={showCode(d, d.value ?? d.after)}>
                      {cellText(showCode(d, d.value ?? d.after))}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  )

  return (
    <div className={largeFont ? HISTORY_TAB_FONT : BASE_ROOT}>
      <div className="standard-list-scroll min-h-0 flex-1">
        <table className="standard-detail-tab-table">
          <colgroup>
            <col style={{ width: '9.5rem' }} />
            <col style={{ width: '7rem' }} />
            <col style={{ width: '4.5rem' }} />
            <col />
            {canWrite ? <col style={{ width: '5rem' }} /> : null}
          </colgroup>
          <thead className="standard-detail-table-thead">
            <tr>
              <th className="standard-detail-table-th standard-table-th-left" title="일자">
                일자
              </th>
              <th className="standard-detail-table-th standard-table-th-left" title="사용자">
                사용자
              </th>
              <th
                className="standard-detail-table-th standard-table-th-left max-w-none whitespace-nowrap"
                title="작업"
              >
                작업
              </th>
              <th className="standard-detail-table-th standard-table-th-left" title="변경내용">
                변경내용
              </th>
              {canWrite ? (
                <th
                  className="standard-detail-table-th text-center max-w-none whitespace-nowrap"
                  title="되돌리기"
                >
                  되돌리기
                </th>
              ) : null}
            </tr>
          </thead>
          <tbody>
            {loading ? (
              Array.from({ length: 5 }, (_, ri) => (
                <tr key={`sk-hist-${ri}`} className="pointer-events-none" aria-hidden>
                  {Array.from({ length: histColCount }, (_, ci) => (
                    <td key={`sk-hist-${ri}-${ci}`} className="standard-detail-tab-td">
                      <div
                        className={cn(
                          'h-3 animate-pulse rounded bg-muted',
                          ci === 0 ? 'w-[72%]' : ci === 1 ? 'w-[88%]' : 'w-[60%]'
                        )}
                      />
                    </td>
                  ))}
                </tr>
              ))
            ) : error ? (
              <tr>
                <td colSpan={histColCount} className="standard-table-empty text-destructive">
                  {error}
                </td>
              </tr>
            ) : rows.length === 0 ? (
              <tr>
                <td colSpan={histColCount} className="standard-table-empty">
                  이 데이터의 이력이 없습니다.
                </td>
              </tr>
            ) : (
              rows.map((r) => {
                const userLabel =
                  [r.userName, r.userId].filter((s) => String(s ?? '').trim()).join(' / ') || '—'
                const showRevert = canWrite && canShowRevert(r)
                const summary = String(r.contents ?? '').trim()
                const revertEnabled = showRevert && canExecuteRevert(r)
                return (
                  <tr
                    key={r.id}
                    className={cn(
                      'standard-list-row',
                      r.canDetail && 'cursor-pointer',
                      detailInline && detailRow?.id === r.id && 'bg-muted/50'
                    )}
                    title={r.canDetail ? '상세보기(변경 전·후)' : undefined}
                    onClick={() => {
                      if (r.canDetail) void openDetail(r)
                    }}
                  >
                    <td className="standard-detail-tab-td whitespace-nowrap" title={r.date}>
                      {cellText(r.date)}
                    </td>
                    <td className="standard-detail-tab-td" title={userLabel}>
                      {userLabel}
                    </td>
                    <td
                      className="standard-detail-tab-td max-w-none whitespace-nowrap"
                      title={r.workType}
                    >
                      {cellText(r.workType)}
                    </td>
                    <td className="standard-detail-tab-td" title={summary || undefined}>
                      <span className="line-clamp-2 break-all text-[11px] text-muted-foreground">
                        {summary || (r.canDetail ? '행을 눌러 변경 항목 보기' : '—')}
                      </span>
                    </td>
                    {canWrite ? (
                      <td className="standard-detail-tab-td max-w-none text-center">
                        {showRevert ? (
                          <button
                            type="button"
                            className={cn(
                              'inline-flex text-muted-foreground disabled:cursor-not-allowed disabled:opacity-40',
                              revertEnabled &&
                                'cursor-pointer hover:text-foreground'
                            )}
                            title={
                              revertEnabled
                                ? '되돌리기'
                                : '추가 이력은 되돌릴 수 없습니다'
                            }
                            disabled={actionLoading || !revertEnabled}
                            onClick={(e) => void handleRevertRow(r, e)}
                          >
                            {actionLoading && revertEnabled ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
                            ) : (
                              <Undo2 className="h-3.5 w-3.5" aria-hidden />
                            )}
                          </button>
                        ) : (
                          '—'
                        )}
                      </td>
                    ) : null}
                  </tr>
                )
              })
            )}
          </tbody>
        </table>
      </div>
      <div className="standard-list-footer">
        {loading ? '조회 중…' : `총 ${total}건${total > rows.length ? ` (최근 ${rows.length}건)` : ''}`}
      </div>

      {detailInline && detailRow ? (
        <div className="shrink-0 border-t border-border px-2 py-2">
          <div className="mb-1.5 flex items-center justify-between gap-2">
            <p className="min-w-0 flex-1 truncate text-xs font-semibold text-foreground">
              변경 상세 · {cellText(detailRow.date)} · {cellText(detailRow.workType)}
            </p>
            <button
              type="button"
              className="shrink-0 text-[11px] text-muted-foreground hover:text-foreground"
              onClick={closeDetail}
            >
              닫기
            </button>
          </div>
          <div className="max-h-[40vh] overflow-y-auto">{detailBody}</div>
        </div>
      ) : null}

      {!detailInline ? (
        <Dialog open={!!detailRow} onOpenChange={(open) => !open && closeDetail()}>
          <DialogContent
            layerZIndex={MAP_UI_Z.nestedDialog}
            className="flex max-h-[80vh] flex-col gap-2 overflow-hidden sm:max-w-2xl"
          >
            <DialogHeader className="shrink-0">
              <DialogTitle className="text-base">데이터 이력 상세</DialogTitle>
              {detailRow ? (
                <p className="break-words text-xs text-muted-foreground">
                  {cellText(detailRow.date)} · {cellText(detailRow.workType)} ·{' '}
                  {cellText(detailRow.category)} · {cellText(detailRow.keyField)} |{' '}
                  {cellText(detailRow.keyValue)}
                </p>
              ) : null}
              {canWrite &&
              detailRow &&
              canExecuteRevert(detailRow) &&
              (detailRow.canRevertAll ||
                (detailRow.details ?? []).some((d) => d.canRevert && d.ddKey)) ? (
                <div className="flex justify-end pt-1">
                  <button
                    type="button"
                    className="standard-detail-hdr-btn"
                    title="전체 되돌리기"
                    disabled={actionLoading || detailLoading}
                    onClick={() => void handleRevertRow(detailRow)}
                  >
                    <Undo2 className="h-3 w-3" aria-hidden />
                    전체 되돌리기
                  </button>
                </div>
              ) : null}
            </DialogHeader>
            <div className="min-h-0 flex-1 overflow-y-auto">{detailBody}</div>
          </DialogContent>
        </Dialog>
      ) : null}
    </div>
  )
}
