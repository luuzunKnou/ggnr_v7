/**
 * 소규모 시설 GeoServer — 물리 테이블 대신 *_latest 뷰를 nativeName으로 쓴다.
 * SHP 업로드는 계속 layer.spf_* 에 쓰고, WMS는 최신 점검년도·비삭제·비제외만 본다.
 */
import { SPF_TYPE_TABLES } from '@/lib/smallPublicTypeTables'
import { getGeoServerInternalBase } from '@/lib/geoserverUrl'

const WORKSPACE = 'ggnr'
const DATASTORE = 'postgres_layer'

async function geoserverFetch(
  baseUrl: string,
  pathSeg: string,
  options: { method?: string; body?: string; contentType?: string; accept?: string } = {}
): Promise<Response> {
  const url = `${baseUrl.replace(/\/$/, '')}${pathSeg}`
  const headers: Record<string, string> = {
    Authorization: `Basic ${Buffer.from('admin:geoserver', 'utf8').toString('base64')}`,
  }
  if (options.accept) headers.Accept = options.accept
  if (options.contentType) headers['Content-Type'] = options.contentType
  if (options.body && !options.contentType) headers['Content-Type'] = 'application/json'
  return fetch(url, {
    method: options.method ?? 'GET',
    headers,
    body: options.body,
  })
}

/** FeatureType nativeName을 {table}_latest 로 맞춘다. 레이어·뷰가 없으면 건너뛴다. */
export async function republishSpfLatestNativeNames(): Promise<{
  updated: string[]
  skipped: string[]
  errors: string[]
}> {
  const updated: string[] = []
  const skipped: string[] = []
  const errors: string[] = []
  const baseUrl = getGeoServerInternalBase()
  if (!baseUrl) {
    return { updated, skipped, errors: ['GeoServer URL 없음'] }
  }

  for (const t of SPF_TYPE_TABLES) {
    const layerName = t.table
    const nativeName = `${t.table}_latest`
    try {
      const getRes = await geoserverFetch(
        baseUrl,
        `/rest/workspaces/${WORKSPACE}/datastores/${DATASTORE}/featuretypes/${layerName}.json`,
        { accept: 'application/json' }
      )
      if (!getRes.ok) {
        skipped.push(`${layerName}: FeatureType 없음 (${getRes.status})`)
        continue
      }
      const json = (await getRes.json()) as {
        featureType?: { nativeName?: string; name?: string; [k: string]: unknown }
      }
      const ft = json.featureType
      if (!ft) {
        skipped.push(`${layerName}: featureType 파싱 실패`)
        continue
      }
      const srsOk = String(ft.srs ?? '') === 'EPSG:5181'
      const nativeBoxCrs = String(
        (ft.nativeBoundingBox as { crs?: unknown } | undefined)?.crs ?? ''
      )
      const nativeBoxOk = nativeBoxCrs === 'EPSG:5181' || nativeBoxCrs.includes('5181')
      if (String(ft.nativeName ?? '') === nativeName && srsOk && nativeBoxOk) {
        skipped.push(`${layerName}: 이미 ${nativeName}`)
        continue
      }
      ft.nativeName = nativeName
      /** 저장 좌표(중부원점)대로 읽는다. */
      ft.srs = 'EPSG:5181'
      ft.projectionPolicy = 'FORCE_DECLARED'
      delete ft.nativeCRS
      const nativeBox = ft.nativeBoundingBox as { crs?: unknown } | undefined
      if (nativeBox) nativeBox.crs = 'EPSG:5181'
      const putRes = await geoserverFetch(
        baseUrl,
        `/rest/workspaces/${WORKSPACE}/datastores/${DATASTORE}/featuretypes/${layerName}.json?recalculate=nativebbox,latlonbbox`,
        {
          method: 'PUT',
          body: JSON.stringify({ featureType: ft }),
          contentType: 'application/json',
        }
      )
      if (!putRes.ok) {
        const text = await putRes.text()
        errors.push(`${layerName}: ${putRes.status} ${text.slice(0, 200)}`)
        continue
      }
      updated.push(`${layerName}→${nativeName}`)
    } catch (e: unknown) {
      errors.push(`${layerName}: ${e instanceof Error ? e.message : String(e)}`)
    }
  }
  return { updated, skipped, errors }
}
