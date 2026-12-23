import { getRowValueByField } from '../../_mapComponents/standard/defineLayerRowUtils'
import type { WtlNetworkRow } from '../wtlAdmin/networkMap/wtlNetworkTypes'
import type { LayerClickHit } from './useLayerClickDetail'

/** 첨부·연관·이력 탭 재사용을 위해 클릭 hit → 관망 행 형태로 변환 */
export function layerClickHitToNetworkRow(hit: LayerClickHit): WtlNetworkRow {
  const fieldsTable = String(hit.fieldsTable || hit.tableName || '')
    .trim()
    .toLowerCase()
  const tableName = String(hit.tableName || fieldsTable)
    .trim()
    .toLowerCase()
  const ogcRaw = getRowValueByField(hit.data, 'ogc_fid')
  const ogc =
    ogcRaw != null && Number.isFinite(Number(ogcRaw)) ? Number(ogcRaw) : null
  const id =
    ogc != null
      ? `${tableName || fieldsTable}:${ogc}`
      : String(hit.key ?? '').trim() || `${tableName}:0`

  return {
    id,
    layerKey: fieldsTable || tableName,
    geomKind: 'point',
    name: String(hit.titleValue ?? '').trim(),
    diameter: '',
    material: '',
    length: '',
    year: '',
    status: '',
    hjd: '',
    attrs: [],
    record: hit.data,
    fieldsTable: fieldsTable || tableName || null,
    geom: geoJsonGeom(hit.data),
  }
}

const GEOM_KEYS = ['geom', 'wkb_geometry', 'shape', 'the_geom', 'geometry']

/** 클릭 속성 안의 도형. 공사대장 구역 겹침 조회용 (경위도 GeoJSON) */
function geoJsonGeom(data: Record<string, unknown> | null | undefined): GeoJSON.Geometry | null {
  if (!data) return null
  let raw: unknown = null
  for (const key of GEOM_KEYS) {
    if (data[key] != null) {
      raw = data[key]
      break
    }
  }
  if (raw == null) {
    for (const [key, value] of Object.entries(data)) {
      if (value != null && GEOM_KEYS.includes(key.toLowerCase())) {
        raw = value
        break
      }
    }
  }
  if (typeof raw === 'string') {
    try {
      raw = JSON.parse(raw)
    } catch {
      return null
    }
  }
  if (!raw || typeof raw !== 'object' || !('type' in raw) || !('coordinates' in raw)) return null
  return raw as GeoJSON.Geometry
}
