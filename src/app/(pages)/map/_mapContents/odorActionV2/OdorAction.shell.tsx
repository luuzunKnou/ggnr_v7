'use client'

import { useCallback, useEffect, useState } from 'react'
import {
  deleteOdorActionShared,
  saveOdorActionShared,
  useOdorComplaintActionStore,
} from './odorComplaintActionStore'
import { MapSideListPanel } from '@/app/(pages)/map/_mapComponents/MapSideListPanel'
import { useMapContext } from '@/app/(pages)/map/_mapComponents/MapContext'
import {
  type OdorComplaintLinkMock,
} from '@/app/(pages)/(index)/odorPhV2/odorPhDashboardMock'
import type { OdorSensorListItem } from '@/service/odorSensorService'
import { withBasePath } from '@/lib/basePath'
import { fromLonLat } from 'ol/proj'
import {
  ODOR_ACTION_PANEL_DEFAULT_WIDTH,
  ODOR_ACTION_PANEL_MAX_WIDTH,
  ODOR_ACTION_PANEL_MIN_WIDTH,
  ODOR_ACTION_SER_ENG,
} from './odorActionConfig'
import { OdorActionFormModal, type OdorActionEditor } from './OdorActionFormModal'
import { OdorActionListPanel } from './OdorActionListPanel'
import { OdorActionPointsLayer, type OdorActionSensorLink } from './OdorActionPointsLayer'

type Props = {
  leftOffsetPx: number
  onTotalWidthChange: (width: number) => void
  onClose: () => void
}

/**
 * 하수악취 조치내역 — 민원 관리와 같은 기능·UI.
 * 좌측 목록 + 등록/수정 플로팅 모달 + 본지도 위치. 유형: 민원 조치 / 현장 조사.
 */
export function OdorActionShell({
  leftOffsetPx,
  onTotalWidthChange,
  onClose,
}: Props) {
  const mapContext = useMapContext()
  const [panelWidth, setPanelWidth] = useState(ODOR_ACTION_PANEL_DEFAULT_WIDTH)
  const [sensors, setSensors] = useState<OdorSensorListItem[]>([])
  const { actions: items } = useOdorComplaintActionStore()
  const [focusId, setFocusId] = useState<string | null>(null)
  const [editor, setEditor] = useState<OdorActionEditor | null>(null)
  const [sensorLink, setSensorLink] = useState<OdorActionSensorLink | null>(null)

  useEffect(() => {
    onTotalWidthChange(panelWidth)
  }, [panelWidth, onTotalWidthChange])

  useEffect(() => () => onTotalWidthChange(0), [onTotalWidthChange])

  const loadSensors = useCallback(async () => {
    try {
      const res = await fetch(withBasePath('/api/odor/sensors'), {
        cache: 'no-store',
        credentials: 'same-origin',
      })
      const json = (await res.json()) as {
        success?: boolean
        data?: OdorSensorListItem[]
      }
      if (!res.ok || !json.success) {
        setSensors([])
        return
      }
      setSensors(Array.isArray(json.data) ? json.data : [])
    } catch {
      setSensors([])
    }
  }, [])

  useEffect(() => {
    void loadSensors()
  }, [loadSensors])

  const flyTo = useCallback(
    (lon: number, lat: number) => {
      const map = mapContext?.mapInstanceRef?.current
      if (!map || !Number.isFinite(lon) || !Number.isFinite(lat)) return
      const view = map.getView()
      view.animate({
        center: fromLonLat([lon, lat]),
        zoom: Math.max(view.getZoom() ?? 14, 16),
        duration: 350,
      })
    },
    [mapContext?.mapInstanceRef]
  )

  const openEdit = useCallback(
    (id: string) => {
      setFocusId(id)
      setEditor({ mode: 'edit', id })
      const row = items.find((c) => c.id === id)
      if (row?.lon != null && row?.lat != null) flyTo(row.lon, row.lat)
    },
    [items, flyTo]
  )

  const handleListSelect = useCallback(
    (id: string) => {
      openEdit(id)
    },
    [openEdit]
  )

  const handleMapSelect = useCallback(
    (id: string | null) => {
      if (!id) {
        setFocusId(null)
        return
      }
      openEdit(id)
    },
    [openEdit]
  )

  const handleSave = useCallback((row: OdorComplaintLinkMock) => {
    const normalized = saveOdorActionShared(row)
    setFocusId(normalized.id)
    setEditor({ mode: 'edit', id: normalized.id })
    if (normalized.lon != null && normalized.lat != null) {
      flyTo(normalized.lon, normalized.lat)
    }
  }, [flyTo])

  const handleDelete = useCallback((id: string) => {
    deleteOdorActionShared(id)
    setFocusId(null)
    setEditor(null)
  }, [])

  return (
    <>
      <div className="pointer-events-auto shrink-0">
        <MapSideListPanel
          width={panelWidth}
          minWidth={ODOR_ACTION_PANEL_MIN_WIDTH}
          maxWidth={ODOR_ACTION_PANEL_MAX_WIDTH}
          leftOffsetPx={leftOffsetPx}
          onWidthChange={setPanelWidth}
          contentClassName="overflow-hidden"
          serEng={ODOR_ACTION_SER_ENG}
        >
          <OdorActionListPanel
            items={items}
            selectedId={focusId}
            onSelect={handleListSelect}
            onAdd={() => {
              setFocusId(null)
              setEditor({ mode: 'create' })
            }}
            onClose={onClose}
          />
        </MapSideListPanel>
      </div>

      <OdorActionFormModal
        editor={editor}
        onLinkChange={setSensorLink}
        items={items}
        sensors={sensors}
        onClose={() => setEditor(null)}
        onSave={handleSave}
        onDelete={handleDelete}
      />

      <OdorActionPointsLayer
        items={items}
        sensors={sensors}
        link={sensorLink}
        focusId={focusId}
        onSelect={handleMapSelect}
      />
    </>
  )
}
