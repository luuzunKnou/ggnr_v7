/**
 * water_us 하수맨홀 분할 레이어 GeoServer 발행·스타일 연결
 * (smu003·004·005 — 스타일은 있으나 FeatureType 미발행으로 GetMap LayerNotDefined 유발)
 * 사용: npx tsx scripts/publish-swl-manh-split-water-us.ts
 */
import { loadProjectEnv } from './load-project-env'

loadProjectEnv('water_us', 'dev')
process.env.GGNR_PROJECT = 'water_us'
process.env.GGNR_ENV = 'dev'
if (!process.env.GEOSERVER_URL?.trim()) {
  process.env.GEOSERVER_URL = 'http://127.0.0.1:8090/geoserver'
}

const LAYERS = [
  'swl_manh_ps_smu003',
  'swl_manh_ps_smu004',
  'swl_manh_ps_smu005',
  /** 분할 제외 CQL 동기화 (SMU003·004·005 제외) */
  'swl_manh_ps_etc',
] as const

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

  for (const name of LAYERS) {
    const row = (defineRes.tables ?? []).find(
      (r) => String(r.define_table_name ?? '').trim().toLowerCase() === name
    )
    console.log(
      `[define] ${name}:`,
      row
        ? `kor=${row.define_table_kor_name} cql=${row.define_table_div_query}`
        : 'MISSING'
    )
  }

  for (const name of LAYERS) {
    const layerRes = await createOrUpdateGeoServerLayer({ layerName: name })
    console.log(`[layer] ${name}:`, layerRes.success ? 'ok' : layerRes.error)
    if (!layerRes.success) continue
    const styleRes = await applyDefaultStyleToLayer({ layerName: name })
    console.log(
      `[style] ${name}:`,
      styleRes.success ? 'ok' : 'error' in styleRes ? styleRes.error : 'fail'
    )
  }
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
