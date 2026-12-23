'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { MapBrowserEvent } from 'ol'
import { unByKey } from 'ol/Observable'
import { call } from '@/lib/api'
import type { IdentifyLayerResult } from '../../_mapComponents/hooks/useFeatureIdentify'
import { fallbackOgcStyleRowKey } from '../../_mapComponents/standard/defineLayerRowUtils'
import type { MapSheetScaleOption, MapSheetSelection } from './mapSheetConfig'
import { useMapContext } from '../../_mapComponents/MapContext'
import { useMapSheetSelectLayer } from './useMapSheetSelectLayer'

/** 지도 클릭 식별과 같은 반경 */
function zoomToBuffer(zoom: number): number {
  return 300_000 * Math.pow(0.54, zoom)
}

/** 클릭 지점 시설 중 검색 결과 목록에 있는 첫 건 — 목록 행과 같은 객체를 돌려줌 */
function findResultRow(
  hits: IdentifyLayerResult[],
  list: IdentifyLayerResult[]
): Record<string, unknown> | null {
  for (const hit of hits) {
    const hitTable = String(hit.tableName ?? '').trim().toLowerCase()
    const layer = list.find((l) => String(l.tableName ?? '').trim().toLowerCase() === hitTable)
    if (!layer) continue
    for (const feature of hit.features) {
      const key = fallbackOgcStyleRowKey(feature.data)
      if (!key) continue
      const row = layer.features.find((f) => fallbackOgcStyleRowKey(f.data) === key)
      if (row) return row.data
    }
  }
  return null
}

type Options = {
  /** «도엽 선택» 탭이 열려 있을 때만 격자·조회 */
  active: boolean
  /** 지도에 켜진 검색 대상 레이어 */
  visibleTables: string[]
  /** 합친 도엽 도형(5181 WKT)으로 오른쪽 결과 패널 조회 */
  runGeometrySearch: (wkt: string) => void
  /** 결과 패널·로딩 표시 비우기 */
  clearResults: () => void
  setLoading: (loading: boolean) => void
}

/** 데이터조회·시설관리 «도엽 선택» 탭 공용 — 도엽 여러 장 선택 + 켜진 레이어로 조회 */
export function useMapSheetSearch({ active, visibleTables, runGeometrySearch, clearResults, setLoading }: Options) {
  const mapContext = useMapContext()
  const [scales, setScales] = useState<MapSheetScaleOption[]>([])
  const [scalesLoaded, setScalesLoaded] = useState(false)
  const [scale, setScale] = useState<string | null>(null)
  const [selected, setSelected] = useState<MapSheetSelection[]>([])
  /** 검색 후 결과 보기 — 도엽 클릭 대신 도엽 안 시설 선택 */
  const [searched, setSearched] = useState(false)
  /** 도엽·레이어를 연달아 바꿀 때 이전 조회 응답 무시 */
  const seqRef = useRef(0)
  /** 같은 도엽 조합이면 합친 도형을 다시 받지 않음 */
  const wktCacheRef = useRef<{ key: string; wkt: string } | null>(null)
  const visibleTablesRef = useRef(visibleTables)
  const runRef = useRef(runGeometrySearch)
  const clearRef = useRef(clearResults)
  const setLoadingRef = useRef(setLoading)
  useEffect(() => {
    visibleTablesRef.current = visibleTables
    runRef.current = runGeometrySearch
    clearRef.current = clearResults
    setLoadingRef.current = setLoading
  })

  /** 탭을 열 때마다 확인하되, 도엽 데이터를 이미 받았으면 생략 (적재 후 새로고침 없이 반영) */
  const hasScalesRef = useRef(false)
  useEffect(() => {
    hasScalesRef.current = scales.length > 0
  }, [scales.length])

  useEffect(() => {
    if (!active || hasScalesRef.current) return
    let cancelled = false
    call('', 'POST', { service: 'mapSheetService', action: 'getMapSheetScales', params: {} })
      .then((res) => {
        if (cancelled) return
        const data = res?.data ?? res
        const list: MapSheetScaleOption[] = Array.isArray(data?.scales) ? data.scales : []
        setScales(list)
        setScale((prev) => prev ?? list[0]?.key ?? null)
        setScalesLoaded(true)
      })
      .catch(() => {
        if (cancelled) return
        setScales([])
        setScalesLoaded(true)
      })
    return () => {
      cancelled = true
    }
  }, [active])

  const reset = useCallback(() => {
    seqRef.current += 1
    setSelected([])
    setSearched(false)
    clearRef.current()
    setLoadingRef.current(false)
  }, [])

  /** 결과는 두고 도엽 고르기로 돌아감 */
  const reselect = useCallback(() => setSearched(false), [])

  /** 색인도 탭이 열린 동안 기본 지도 식별(속성 창)은 끔 — 검색 전은 도엽 선택, 검색 후는 아래 목록 선택 */
  const setIdentifyDisabled = mapContext?.setMapFeatureIdentifyDisabled
  useEffect(() => {
    if (!active || !setIdentifyDisabled) return
    setIdentifyDisabled(true)
    return () => setIdentifyDisabled(false)
  }, [active, setIdentifyDisabled])

  const map = mapContext?.mapInstanceRef?.current ?? null
  const mapReady = mapContext?.mapReady
  const identifyResultList = mapContext?.identifyResultList ?? null
  const setIdentifySelectedRow = mapContext?.setIdentifySelectedRow
  const listRef = useRef(identifyResultList)
  const blockPickRef = useRef(false)
  const pickSeqRef = useRef(0)
  const blockPick = Boolean(
    mapContext?.spatialDrawRequest ||
      mapContext?.mapMeasureTool ||
      mapContext?.mapDrawInputSuspended ||
      mapContext?.layerRowGeomEdit
  )
  useEffect(() => {
    listRef.current = identifyResultList
    blockPickRef.current = blockPick
  }, [identifyResultList, blockPick])

  /** 검색 후 지도 클릭 — 검색 결과 목록에 있는 시설만 목록에서 고른 것처럼 선택 */
  useEffect(() => {
    if (!active || !searched || !mapReady || !map || !setIdentifySelectedRow) return
    const handleClick = (evt: MapBrowserEvent<PointerEvent>) => {
      if (blockPickRef.current) return
      const list = listRef.current?.results ?? []
      const tables = list.map((l) => String(l.tableName ?? '').trim()).filter(Boolean)
      if (tables.length === 0) return
      const seq = ++pickSeqRef.current
      const zoom = evt.map.getView().getZoom() ?? 10
      const [x, y] = evt.coordinate as [number, number]
      void call('', 'POST', {
        service: 'standardService',
        action: 'identifyFeatures',
        params: { x, y, buffer: zoomToBuffer(zoom), tables, schema: 'layer' },
      })
        .then((res) => {
          if (seq !== pickSeqRef.current) return
          const data = res?.data ?? res
          const hits: IdentifyLayerResult[] = Array.isArray(data?.results) ? data.results : []
          const row = findResultRow(hits, listRef.current?.results ?? [])
          if (row) setIdentifySelectedRow(row)
        })
        .catch(() => {})
    }
    const key = map.on('singleclick', handleClick as never)
    return () => {
      pickSeqRef.current += 1
      unByKey(key)
    }
  }, [active, searched, map, mapReady, setIdentifySelectedRow])

  /** 탭을 나가면 선택 도엽·결과 초기화 */
  useEffect(() => {
    if (!active) return
    return () => {
      seqRef.current += 1
      setSelected([])
      setSearched(false)
      clearRef.current()
      setLoadingRef.current(false)
    }
  }, [active])

  const toggle = useCallback((sheet: MapSheetSelection) => {
    setSelected((prev) =>
      prev.some((s) => s.sheetId === sheet.sheetId)
        ? prev.filter((s) => s.sheetId !== sheet.sheetId)
        : [...prev, sheet]
    )
  }, [])

  const selectedIds = useMemo(() => selected.map((s) => s.sheetId), [selected])
  const selectionKey = scale ? `${scale}:${[...selectedIds].sort().join(',')}` : ''

  /** «검색» 버튼을 눌렀을 때만 조회 (행정경계 검색과 동일) */
  const search = useCallback(() => {
    if (!scale || selectedIds.length === 0) {
      if (typeof window !== 'undefined') {
        window.alert('선택한 도엽이 없습니다. 지도에서 도엽을 클릭해 선택하세요.')
      }
      return
    }
    if (visibleTablesRef.current.length === 0) {
      if (typeof window !== 'undefined') {
        window.alert('검색할 레이어가 켜져 있지 않습니다. 좌측 레이어 목록에서 레이어를 클릭하거나 체크박스를 켠 뒤 다시 검색하세요.')
      }
      return
    }
    const seq = ++seqRef.current
    const cached = wktCacheRef.current
    if (cached?.key === selectionKey) {
      runRef.current(cached.wkt)
      setSearched(true)
      return
    }
    setLoadingRef.current(true)
    void call('', 'POST', {
      service: 'mapSheetService',
      action: 'getMapSheetGeometry',
      params: { scale, sheetIds: selectedIds },
    })
      .then((res) => {
        if (seq !== seqRef.current) return
        const data = res?.data ?? res
        const wkt = data?.wkt != null ? String(data.wkt).trim() : ''
        if (!wkt) {
          clearRef.current()
          setLoadingRef.current(false)
          return
        }
        wktCacheRef.current = { key: selectionKey, wkt }
        runRef.current(wkt)
        setSearched(true)
      })
      .catch(() => {
        if (seq === seqRef.current) setLoadingRef.current(false)
      })
  }, [scale, selectedIds, selectionKey])

  const changeScale = useCallback(
    (next: string) => {
      reset()
      setScale(next)
    },
    [reset]
  )

  const grid = useMapSheetSelectLayer({
    scale: active ? scale : null,
    selectedSheetIds: selectedIds,
    selectable: !searched,
    onToggle: toggle,
  })

  return {
    scales,
    scalesLoaded,
    scale,
    selected,
    searched,
    onReselect: reselect,
    gridLoading: grid.loading,
    gridError: grid.error,
    onScaleChange: changeScale,
    onSearch: search,
    onReset: reset,
  }
}
