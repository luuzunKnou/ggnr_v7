'use client'

import { useEffect, useRef, useState } from 'react'
import type { MapBrowserEvent } from 'ol'
import type { FeatureLike } from 'ol/Feature'
import GeoJSON from 'ol/format/GeoJSON'
import VectorImageLayer from 'ol/layer/VectorImage'
import VectorSource from 'ol/source/Vector'
import { unByKey } from 'ol/Observable'
import { call } from '@/lib/api'
import { insertLayerBelowServiceLayer } from '@/lib/mapDataQueryMapHighlight'
import { useMapContext } from '../../_mapComponents/MapContext'
import {
  MAP_SHEET_GRID_STYLE,
  MAP_SHEET_LAYER_PROP,
  MAP_SHEET_RESULT_STYLE,
  MAP_SHEET_SELECTED_STYLE,
  type MapSheetSelection,
} from './mapSheetConfig'

type GridFeatureCollection = { type: 'FeatureCollection'; features: unknown[] }

type Options = {
  /** null이면 격자를 지도에서 내린다 */
  scale: string | null
  selectedSheetIds: string[]
  /** false면 검색 결과 보기 — 선택 도엽은 테두리만, 격자는 그대로 보이되 도엽 클릭 무시 */
  selectable: boolean
  onToggle: (sheet: MapSheetSelection) => void
}

/** 도엽 색인도 격자 — 축척별 도엽 전체 표시, 클릭할 때마다 도엽 선택·해제 */
export function useMapSheetSelectLayer({ scale, selectedSheetIds, selectable, onToggle }: Options) {
  const mapContext = useMapContext()
  const map = mapContext?.mapInstanceRef?.current ?? null
  const mapReady = mapContext?.mapReady
  const layerRef = useRef<VectorImageLayer<VectorSource> | null>(null)
  const gridCacheRef = useRef(new Map<string, GridFeatureCollection>())
  const selectedIdsRef = useRef(new Set(selectedSheetIds))
  const selectableRef = useRef(selectable)
  const onToggleRef = useRef(onToggle)
  const blockClickRef = useRef(false)
  /** 축척별 조회 결과 — 값이 null이면 정상, 문자열이면 오류 안내 */
  const [gridStatus, setGridStatus] = useState<Record<string, string | null>>({})
  const loading = scale != null && !(scale in gridStatus)
  const error = scale != null ? (gridStatus[scale] ?? null) : null
  const blockClick = Boolean(
    mapContext?.spatialDrawRequest ||
      mapContext?.mapMeasureTool ||
      mapContext?.mapDrawInputSuspended ||
      mapContext?.layerRowGeomEdit
  )

  useEffect(() => {
    onToggleRef.current = onToggle
    blockClickRef.current = blockClick
  }, [onToggle, blockClick])

  useEffect(() => {
    if (!mapReady || !map) return
    const layer = new VectorImageLayer({
      source: new VectorSource(),
      style: (feature: FeatureLike) => {
        const picked = selectedIdsRef.current.has(String(feature.get('sheetId') ?? ''))
        if (!selectableRef.current) return picked ? MAP_SHEET_RESULT_STYLE : MAP_SHEET_GRID_STYLE
        return picked ? MAP_SHEET_SELECTED_STYLE : MAP_SHEET_GRID_STYLE
      },
    })
    layer.set(MAP_SHEET_LAYER_PROP, true)
    insertLayerBelowServiceLayer(map, layer)
    layerRef.current = layer
    return () => {
      map.removeLayer(layer)
      layerRef.current = null
    }
  }, [map, mapReady])

  useEffect(() => {
    const source = layerRef.current?.getSource()
    if (!source) return
    source.clear()
    if (!scale) return
    let cancelled = false
    const render = (fc: GridFeatureCollection) => {
      if (cancelled) return
      source.addFeatures(new GeoJSON().readFeatures(fc, { dataProjection: 'EPSG:3857' }))
    }
    const cached = gridCacheRef.current.get(scale)
    if (cached) {
      render(cached)
      return
    }
    const setStatus = (value: string | null) => {
      if (!cancelled) setGridStatus((prev) => ({ ...prev, [scale]: value }))
    }
    void call('', 'POST', { service: 'mapSheetService', action: 'getMapSheetGrid', params: { scale } })
      .then((res) => {
        const data = res?.data ?? res
        const features = Array.isArray(data?.features) ? data.features : []
        if (features.length === 0) {
          setStatus(String(data?.error ?? '도엽 데이터가 없습니다.'))
          return
        }
        const fc: GridFeatureCollection = { type: 'FeatureCollection', features }
        gridCacheRef.current.set(scale, fc)
        render(fc)
        setStatus(null)
      })
      .catch(() => setStatus('도엽 데이터를 불러오지 못했습니다.'))
    return () => {
      cancelled = true
    }
  }, [scale, map, mapReady])

  useEffect(() => {
    selectedIdsRef.current = new Set(selectedSheetIds)
    selectableRef.current = selectable
    layerRef.current?.changed()
  }, [selectedSheetIds, selectable])

  useEffect(() => {
    if (!mapReady || !map) return
    const handleClick = (evt: MapBrowserEvent<PointerEvent>) => {
      if (blockClickRef.current || !selectableRef.current) return
      const layer = layerRef.current
      if (!layer) return
      let hit: MapSheetSelection | null = null
      evt.map.forEachFeatureAtPixel(
        evt.pixel,
        (feature) => {
          const sheetId = String(feature.get('sheetId') ?? '')
          if (!sheetId) return false
          hit = { sheetId, sheetNo: String(feature.get('sheetNo') ?? sheetId) }
          return true
        },
        { layerFilter: (l) => l === layer }
      )
      if (hit) onToggleRef.current(hit)
    }
    const key = map.on('singleclick', handleClick as never)
    return () => unByKey(key)
  }, [map, mapReady])

  return { loading, error }
}
