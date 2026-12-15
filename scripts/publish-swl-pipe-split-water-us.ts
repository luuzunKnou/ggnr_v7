/**
 * water_us 하수관거 분할 레이어 GeoServer 발행·CQL·스타일 동기화
 * 사용: npx tsx scripts/publish-swl-pipe-split-water-us.ts
 */
import { loadProjectEnv } from './load-project-env'

loadProjectEnv('water_us', 'dev')
process.env.GGNR_PROJECT = 'water_us'
process.env.GGNR_ENV = 'dev'

const LAYERS = [
  'swl_pipe_lm_etc',
  'swl_pipe_lm_sba003',
  'swl_pipe_lm_sba004',
  'swl_pipe_lm_sba903',
  'swl_pipe_lm_sba002',
  'swl_pipe_lm_sba001',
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
