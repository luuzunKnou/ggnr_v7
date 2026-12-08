'use client'

import { useEffect } from 'react'
import VectorLayer from 'ol/layer/Vector'
import VectorSource from 'ol/source/Vector'
import WKT from 'ol/format/WKT'
import { Fill, Stroke, Style } from 'ol/style'
import { useMapContext } from '../../_mapComponents/MapContext'
import type { ConstructionHistoryZone } from './constructionHistoryMock'

const LAYER_Z = 860

const ZONE_STYLE = new Style({
  fill: new Fill({ color: 'rgba(14, 165, 233, 0.12)' }),
  stroke: new Stroke({ color: '#0284c7', width: 2 }),
})

/** 확정된 분석구역을 지도에 표시 */
export function useConstructionHistoryZoneLayer(zone: ConstructionHistoryZone | null) {
  const mapContext = useMapContext()

  useEffect(() => {
    const map = mapContext?.mapInstanceRef?.current
    if (!map || !zone?.wkt) return

    const format = new WKT()
    let feature
    try {
      feature = format.readFeature(zone.wkt, {
        dataProjection: 'EPSG:5181',
        featureProjection: 'EPSG:3857',
      })
    } catch {
      return
    }

    const source = new VectorSource({ features: [feature] })
    const layer = new VectorLayer({
      source,
      style: ZONE_STYLE,
      zIndex: LAYER_Z,
    })
    layer.set('constructionHistoryZone', true)
    map.addLayer(layer)

    return () => {
      map.removeLayer(layer)
      source.clear()
    }
  }, [mapContext?.mapInstanceRef, zone])
}
