/**
 * 시설관리 탭 버튼 앞 범례 — 테이블 도형 종류(tables.json)에 맞춰 GeoServer 스타일(테이블 이름과 같음)로 그림.
 * 상수(wtlFacility)·하수(swlFacility) 시설관리 공용.
 */
import { NetworkLayerMark, type NetworkLayerGeomKind } from '@/app/(pages)/map/_mapComponents/NetworkLayerMark'
import tablesJson from '@/config/defineLayer/tables.json'

function facilityTabGeomKind(table: string): NetworkLayerGeomKind {
  const row = (Array.isArray(tablesJson) ? tablesJson : []).find(
    (r: { define_table_name?: string }) => String(r.define_table_name ?? '').toLowerCase() === table.toLowerCase()
  ) as { define_table_shp_type?: string } | undefined
  const shp = String(row?.define_table_shp_type ?? '').toUpperCase()
  if (shp.includes('LINE')) return 'line'
  if (shp.includes('POLYGON')) return 'area'
  return 'point'
}

export function facilityTabMark(table: string) {
  return <NetworkLayerMark styleName={table.toLowerCase()} geomKind={facilityTabGeomKind(table)} />
}
