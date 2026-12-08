'use client'

import { useEffect, useMemo, useRef } from 'react'
import ImageLayer from 'ol/layer/Image'
import ImageWMS from 'ol/source/ImageWMS'
import { geoserverWmsImageLoadFunction } from '@/lib/geoserverWmsImageLoad'
import { getGeoServerBase } from '@/lib/geoserverUrl'
import '../../../_mapComponents/config/projections'
import { FORCE_IGNORE_SCALE_LAYER_KEY } from '../../../_mapComponents/layerFactory/iconScaleWmsEnv'
import { WORKSPACE } from '../../../_mapComponents/layerFactory/serviceLayerFactory'
import { useMapContext } from '../../../_mapComponents/MapContext'
import type { MeterZone } from './clusterMeterZones'
import type { MeterLocateResult } from './locateMeterAddresses'

const META_TABLE = 'wtl_meta_ps'
/** 기존 wtl_meta_ps SLD — 심볼 + hom_adr 라벨(spaceAround로 겹침 숨김) */
/**
 * 라벨 크기: ENV label_size 미지정 → SLD Categorize(축척) — wtl_pipe_lm_etc와 동일(15/14/0).
 * 글자색만 유지. ignore_scale은 심볼 표시용.
 */
const META_WMS_ENV = [
  'ignore_scale:1',
  'wtl_meta_ps_label_property_name:hom_adr',
  'wtl_meta_ps_label_font_weight:bold',
  'wtl_meta_ps_label_halo_radius:2',
  'wtl_meta_ps_label_color:0f172a',
].join(';')

function buildMetNumCql(metNums: string[]): string | undefined {
  const unique = [
    ...new Set(metNums.map((n) => String(n ?? '').trim()).filter(Boolean)),
  ]
  if (unique.length === 0) return undefined
  const list = unique.map((n) => `'${n.replace(/'/g, "''")}'`).join(',')
  return `met_num IN (${list})`
}

/**
 * 계량기위치 지도 — 목록 행만 wtl_meta_ps WMS(기존 심볼) + hom_adr 라벨.
 * 라벨 겹침은 SLD spaceAround로 가림.
 */
export function useWtlMeterIndexLayer(
  rows: MeterLocateResult[],
  selectedZoneId: string | null,
  zones: MeterZone[]
) {
  const mapContext = useMapContext()
  const layerRef = useRef<ImageLayer<ImageWMS> | null>(null)

  const rowById = useMemo(() => {
    const map = new Map<string, MeterLocateResult>()
    for (const row of rows) map.set(row.id, row)
    return map
  }, [rows])

  const metNums = useMemo(() => {
    const targetZones = selectedZoneId
      ? zones.filter((z) => z.zoneId === selectedZoneId && z.navigable)
      : zones.filter((z) => z.navigable)
    const out: string[] = []
    for (const zone of targetZones) {
      for (const rowId of zone.rowIds) {
        const row = rowById.get(rowId)
        if (!row || row.status === 'miss') continue
        const met = String(row.metNum ?? '').trim()
        if (met) out.push(met)
      }
    }
    return out
  }, [rowById, selectedZoneId, zones])

  const cql = useMemo(() => buildMetNumCql(metNums), [metNums])

  useEffect(() => {
    const map = mapContext?.mapInstanceRef?.current
    if (!map) return

    const geoServerBase = getGeoServerBase()
    const layer = new ImageLayer({
      source: new ImageWMS({
        url: `${geoServerBase}/${WORKSPACE}/wms`,
        params: {
          LAYERS: `${WORKSPACE}:${META_TABLE}`,
          STYLES: META_TABLE,
          TRANSPARENT: true,
          FORMAT: 'image/png',
          ENV: META_WMS_ENV,
          CQL_FILTER: '1=0',
        },
        serverType: 'geoserver',
        ratio: 1.5,
        imageLoadFunction: geoserverWmsImageLoadFunction,
      }),
      zIndex: 920,
      visible: false,
    })
    layer.set('wtlMeterIndex', true)
    layer.set('layerTableName', META_TABLE)
    layer.set(FORCE_IGNORE_SCALE_LAYER_KEY, true)
    layerRef.current = layer
    map.addLayer(layer)

    return () => {
      layerRef.current = null
      map.removeLayer(layer)
    }
  }, [mapContext?.mapInstanceRef, mapContext?.mapReady])

  useEffect(() => {
    const layer = layerRef.current
    const source = layer?.getSource()
    if (!layer || !source) return
    if (!cql) {
      layer.setVisible(false)
      source.updateParams({ CQL_FILTER: '1=0', ENV: META_WMS_ENV })
      return
    }
    layer.setVisible(true)
    source.setImageLoadFunction(geoserverWmsImageLoadFunction)
    source.updateParams({
      LAYERS: `${WORKSPACE}:${META_TABLE}`,
      STYLES: META_TABLE,
      ENV: META_WMS_ENV,
      CQL_FILTER: cql,
      _ts: Date.now(),
    })
  }, [cql])
}
