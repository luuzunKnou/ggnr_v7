/**
 * 물받이(기타) swl_spot_ps_etc GeoServer 발행·스타일 연결
 * 사용: npx tsx scripts/publish-swl-spot-ps-etc.ts
 */
import fs from 'node:fs'
import path from 'node:path'
import { loadProjectEnv } from './load-project-env'

loadProjectEnv('water_us', 'dev')
process.env.GGNR_PROJECT = 'water_us'
process.env.GGNR_ENV = 'dev'
if (!process.env.GEOSERVER_URL?.trim()) {
  process.env.GEOSERVER_URL = 'http://127.0.0.1:8090/geoserver'
}

const LAYER = 'swl_spot_ps_etc'
const AUTH = Buffer.from('admin:geoserver', 'utf8').toString('base64')

function baseUrl(): string {
  return String(process.env.GEOSERVER_URL).replace(/\/$/, '')
}

async function putSld(sldBody: string): Promise<void> {
  const url = `${baseUrl()}/rest/styles/${encodeURIComponent(LAYER)}?raw=true`
  const res = await fetch(url, {
    method: 'PUT',
    headers: {
      Authorization: `Basic ${AUTH}`,
      'Content-Type': 'application/vnd.ogc.sld+xml',
    },
    body: sldBody,
  })
  if (res.ok) {
    console.log(`[style-put] ${LAYER}: ok`)
    return
  }
  if (res.status === 404) {
    const post = await fetch(`${baseUrl()}/rest/styles?name=${encodeURIComponent(LAYER)}&raw=true`, {
      method: 'POST',
      headers: {
        Authorization: `Basic ${AUTH}`,
        'Content-Type': 'application/vnd.ogc.sld+xml',
      },
      body: sldBody,
    })
    console.log(
      `[style-post] ${LAYER}:`,
      post.ok ? 'ok' : `${post.status} ${(await post.text()).slice(0, 200)}`
    )
    if (!post.ok) throw new Error('스타일 생성 실패')
    return
  }
  throw new Error(`스타일 PUT 실패: ${res.status} ${(await res.text()).slice(0, 200)}`)
}

async function main() {
  const {
    createOrUpdateGeoServerLayer,
    applyDefaultStyleToLayer,
    getDefineLayerTables,
    invalidateDefineLayerTablesCache,
  } = await import('../src/service/devTestService')

  invalidateDefineLayerTablesCache()
  const defineRes = await getDefineLayerTables()
  if (!defineRes.success) {
    throw new Error(defineRes.error ?? 'defineLayer 조회 실패')
  }

  const row = (defineRes.tables ?? []).find(
    (r) => String(r.define_table_name ?? '').trim().toLowerCase() === LAYER
  )
  console.log(
    `[define] ${LAYER}:`,
    row
      ? `kor=${row.define_table_kor_name} cql=${row.define_table_div_query}`
      : 'MISSING'
  )
  if (!row) throw new Error('tables.json에 swl_spot_ps_etc 없음')

  const sldPath = path.join(
    process.cwd(),
    'geoserver_modules/data_dir/styles/swl_spot_ps_etc.sld'
  )
  await putSld(fs.readFileSync(sldPath, 'utf8'))

  const layerRes = await createOrUpdateGeoServerLayer({ layerName: LAYER })
  console.log(`[layer] ${LAYER}:`, layerRes.success ? 'ok' : layerRes.error)
  if (!layerRes.success) process.exit(1)

  const styleRes = await applyDefaultStyleToLayer({ layerName: LAYER })
  console.log(
    `[style-link] ${LAYER}:`,
    styleRes.success ? 'ok' : 'error' in styleRes ? styleRes.error : 'fail'
  )
  if (!styleRes.success) process.exit(1)
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
