'use client'

import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  DEFAULT_CENTER_LAT,
  DEFAULT_CENTER_LON,
  DEFAULT_ZOOM_2D,
} from '@/app/(pages)/map/_mapComponents/config/mapDefaults'

/** map-sidebar 폭과 동일 — 반투명 메뉴 뒤 비침 */
export const ODOR_SIDEBAR_MAP_PEEK_WIDTH_PX = 65

type Props = {
  widthPx?: number
  center?: { lon: number; lat: number } | null
}

/**
 * 통합현황 콜드 스타트용 경량 스트립 맵.
 * VWorld 항공(위성) — 느려도 항공 비침 유지. 본지도는 다른 메뉴 진입 시 생성.
 * createPortal은 마운트 후에만 (SSR 하이드레이션 불일치 방지).
 */
export function OdorSidebarMapPeek({
  widthPx = ODOR_SIDEBAR_MAP_PEEK_WIDTH_PX,
  center = null,
}: Props) {
  const containerRef = useRef<HTMLDivElement>(null)
  const [mounted, setMounted] = useState(false)

  useEffect(() => {
    setMounted(true)
  }, [])

  useEffect(() => {
    if (!mounted || widthPx <= 0) return
    const el = containerRef.current
    if (!el) return

    let cancelled = false
    let map: { setTarget: (t: string | HTMLElement | undefined) => void } | null = null

    void (async () => {
      const [
        { Map: OlMap, View },
        { default: TileLayer },
        { default: XYZ },
        { fromLonLat },
        { defaults: defaultControls },
      ] = await Promise.all([
        import('ol'),
        import('ol/layer/Tile'),
        import('ol/source/XYZ'),
        import('ol/proj'),
        import('ol/control'),
      ])

      if (cancelled || !containerRef.current) return

      const lon = center?.lon ?? DEFAULT_CENTER_LON
      const lat = center?.lat ?? DEFAULT_CENTER_LAT

      const olMap = new OlMap({
        target: containerRef.current,
        layers: [
          new TileLayer({
            source: new XYZ({
              url: 'https://xdworld.vworld.kr/2d/Satellite/service/{z}/{x}/{y}.jpeg',
              crossOrigin: 'anonymous',
              maxZoom: 19,
              wrapX: false,
              attributions: '© VWorld',
            }),
            properties: { name: 'background' },
          }),
        ],
        view: new View({
          center: fromLonLat([lon, lat]),
          zoom: DEFAULT_ZOOM_2D,
        }),
        controls: defaultControls({
          zoom: false,
          rotate: false,
          attribution: false,
        }),
        interactions: [],
      })
      map = olMap
      requestAnimationFrame(() => olMap.updateSize())
    })()

    return () => {
      cancelled = true
      map?.setTarget(undefined)
      map = null
    }
  }, [mounted, center?.lon, center?.lat, widthPx])

  if (!mounted) return null

  return createPortal(
    <div
      ref={containerRef}
      className="pointer-events-none fixed left-0 top-0 z-[1] bg-background"
      style={{ width: widthPx, height: '100vh' }}
      aria-hidden
      data-odor-sidebar-map-peek
    />,
    document.body
  )
}
