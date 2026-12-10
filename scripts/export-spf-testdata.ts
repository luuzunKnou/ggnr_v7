/**
 * 소규모 공공시설 DB → 테스트 데이터 폴더
 * - 시설 6종: SHP (EUC-KR/CP949) + 레이어정의서(영문필드↔한글명, HGDJ 형식)
 * - 중기계획: Excel
 *
 *   npx tsx scripts/export-spf-testdata.ts --project ggnr_sy --env dev
 *   npx tsx scripts/export-spf-testdata.ts --project ggnr_sy --env dev --out "C:/Users/PC/Desktop/테스트 데이터"
 */
import { execFileSync, spawnSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import pg from 'pg'
import * as XLSX from 'xlsx'
import { loadProjectEnv } from './load-project-env'

function argValue(flag: string): string | undefined {
  const i = process.argv.indexOf(flag)
  return i < 0 ? undefined : process.argv[i + 1]
}

loadProjectEnv(argValue('--project') ?? 'ggnr_sy', argValue('--env') ?? 'dev')

const OUT =
  argValue('--out') ??
  path.join(process.env.USERPROFILE ?? 'C:/Users/PC', 'Desktop', '테스트 데이터')

const FAC = [
  { table: 'spf_creek', kor: '세천', file: '세천' },
  { table: 'spf_bridge', kor: '소교량', file: '소교량' },
  { table: 'spf_intake', kor: '취입보', file: '취입보' },
  { table: 'spf_village', kor: '마을진입로', file: '마을진입로' },
  { table: 'spf_farm', kor: '농로', file: '농로' },
  { table: 'spf_drop', kor: '낙차공', file: '낙차공' },
] as const

const PLAN_HEADERS: Array<{ col: string; kor: string; type: string; note?: string }> = [
  { col: 'id', kor: '키', type: 'Number', note: '정비계획 행 키' },
  { col: 'sisul_name', kor: '시설명', type: 'String', note: '일반 시설. 소교량 통합행은 비움' },
  { col: 'sisul_fac_name', kor: '통합시설물명', type: 'String', note: '소교량 ○○리_소교량_통합' },
  { col: 'sisul_list', kor: '통합시설물 목록', type: 'String', note: '위험 소교량 시설명 쉼표 구분' },
  { col: 'final_rank', kor: '최종(우선순위)', type: 'Number' },
  { col: 'workload_m', kor: '사업량(m)', type: 'Number' },
  { col: 'cost_mil', kor: '사업비', type: 'Number', note: '백만원' },
  { col: 'done_rate', kor: '정비율(%)', type: 'Number' },
  { col: 'after5_qty', kor: '5개년 후 사업량', type: 'Number' },
  { col: 'after5_cost_mil', kor: '5개년 후 사업비', type: 'Number' },
  { col: 'y1_qty', kor: '1년차 사업량', type: 'Number' },
  { col: 'y1_cost_mil', kor: '1년차 사업비', type: 'Number' },
  { col: 'y2_qty', kor: '2년차 사업량', type: 'Number' },
  { col: 'y2_cost_mil', kor: '2년차 사업비', type: 'Number' },
  { col: 'y3_qty', kor: '3년차 사업량', type: 'Number' },
  { col: 'y3_cost_mil', kor: '3년차 사업비', type: 'Number' },
  { col: 'y4_qty', kor: '4년차 사업량', type: 'Number' },
  { col: 'y4_cost_mil', kor: '4년차 사업비', type: 'Number' },
  { col: 'y5_qty', kor: '5년차 사업량', type: 'Number' },
  { col: 'y5_cost_mil', kor: '5년차 사업비', type: 'Number' },
  { col: 'effect_pp', kor: '수혜자', type: 'Number' },
  { col: 'effect_farm_ha', kor: '농경지', type: 'Number' },
  { col: 'effect_building', kor: '건물', type: 'Number' },
  { col: 'start_year', kor: '시작년도', type: 'Number' },
  { col: 'end_year', kor: '종료년도', type: 'Number' },
]

/** SHP에 실제 나가는 속성(geom·ogc_fid 제외) — defineLayer 한글명 */
const FAC_FIELD_META: Array<{
  name: string
  kor: string
  type: string
  length: number | string
  decimal: string
  key: string
  nullable: string
  note: string
}> = [
  { name: 'cons_code', kor: '관리번호', type: 'String', length: 80, decimal: '-', key: '', nullable: 'Y', note: '' },
  { name: 'sisul_name', kor: '시설명', type: 'String', length: 80, decimal: '-', key: 'PK', nullable: 'N', note: '' },
  { name: 'shp_code', kor: '도형코드', type: 'String', length: 80, decimal: '-', key: '', nullable: 'Y', note: '' },
  { name: 'type', kor: '시설유형', type: 'String', length: 80, decimal: '-', key: '', nullable: 'Y', note: '' },
  { name: 'emd', kor: '읍면명', type: 'String', length: 80, decimal: '-', key: '', nullable: 'Y', note: '' },
  { name: 'ri', kor: '리명', type: 'String', length: 80, decimal: '-', key: '', nullable: 'Y', note: '' },
  { name: 'address', kor: '주소', type: 'String', length: 80, decimal: '-', key: '', nullable: 'Y', note: '' },
  { name: 'start_xy', kor: '시점좌표', type: 'String', length: 80, decimal: '-', key: '', nullable: 'Y', note: '' },
  { name: 'end_xy', kor: '종점좌표', type: 'String', length: 80, decimal: '-', key: '', nullable: 'Y', note: '' },
  { name: 'risk_rank', kor: '등급', type: 'String', length: 80, decimal: '-', key: '', nullable: 'Y', note: '안전점검 등급' },
  { name: 'risk_score', kor: '합계점수', type: 'String', length: 80, decimal: '-', key: '', nullable: 'Y', note: '' },
  { name: 'ben_area', kor: '수혜지역', type: 'String', length: 80, decimal: '-', key: '', nullable: 'Y', note: '' },
  { name: 'risk_date', kor: '위험시설지정일', type: 'String', length: 80, decimal: '-', key: '', nullable: 'Y', note: '' },
  { name: 'surv_date', kor: '안전점검일', type: 'String', length: 80, decimal: '-', key: '', nullable: 'Y', note: '' },
  { name: 'surv_name', kor: '안전점검자', type: 'String', length: 80, decimal: '-', key: '', nullable: 'Y', note: '' },
  { name: 'candidate', kor: '구분', type: 'String', length: 80, decimal: '-', key: '', nullable: 'Y', note: '일반·관리·위험·제외' },
  { name: 'len', kor: '연장(m)', type: 'Real', length: 24, decimal: '15', key: '', nullable: 'Y', note: '' },
  { name: 'width', kor: '폭(m)', type: 'Real', length: 24, decimal: '15', key: '', nullable: 'Y', note: '' },
  { name: 'hight', kor: '높이(m)', type: 'Real', length: 24, decimal: '15', key: '', nullable: 'Y', note: '' },
  { name: 'eval_date', kor: '후보지평가일', type: 'String', length: 80, decimal: '-', key: '', nullable: 'Y', note: '' },
  { name: 'eval_name', kor: '후보지평가자', type: 'String', length: 80, decimal: '-', key: '', nullable: 'Y', note: '' },
  { name: 'eval_rslt', kor: '후보지선정결과', type: 'String', length: 80, decimal: '-', key: '', nullable: 'Y', note: '' },
  { name: 'eval_note', kor: '비고', type: 'String', length: 80, decimal: '-', key: '', nullable: 'Y', note: '후보지평가 비고' },
  { name: 'surv_note', kor: '기타의견', type: 'String', length: 80, decimal: '-', key: '', nullable: 'Y', note: '안전점검 기타의견' },
]

/**
 * DBF 필드명 10바이트 제한(CP949)에 맞춘 SHP용 한글 컬럼명.
 * 긴 이름은 의미 유지하며 줄인다. 전체 한글명은 레이어정의서에 둔다.
 */
const SHP_KOR_ALIAS: Record<string, string> = {
  cons_code: '관리번호',
  sisul_name: '시설명',
  shp_code: '도형코드',
  type: '시설유형',
  emd: '읍면명',
  ri: '리명',
  address: '주소',
  start_xy: '시점좌표',
  end_xy: '종점좌표',
  risk_rank: '등급',
  risk_score: '합계점수',
  ben_area: '수혜지역',
  risk_date: '위험지정일',
  surv_date: '안전점검일',
  surv_name: '안전점검자',
  candidate: '구분',
  len: '연장_m',
  width: '폭_m',
  hight: '높이_m',
  eval_date: '후보평가일',
  eval_name: '후보평가자',
  eval_rslt: '선정결과',
  eval_note: '비고',
  surv_note: '기타의견',
}

function findOgr2ogr(): string {
  const candidates = [
    'C:/Program Files/QGIS 3.34.10/bin/ogr2ogr.exe',
    'C:/Program Files/QGIS 3.40.0/bin/ogr2ogr.exe',
    'C:/OSGeo4W64/bin/ogr2ogr.exe',
    'C:/OSGeo4W/bin/ogr2ogr.exe',
    'C:/Program Files/PostgreSQL/18/bin/ogr2ogr.exe',
    'C:/Program Files/PostgreSQL/13/bin/ogr2ogr.exe',
  ]
  for (const p of candidates) {
    if (fs.existsSync(p)) return p
  }
  const which = spawnSync('where', ['ogr2ogr'], { encoding: 'utf8', shell: true })
  const line = String(which.stdout ?? '')
    .split(/\r?\n/)
    .map((s) => s.trim())
    .find(Boolean)
  if (line && fs.existsSync(line)) return line
  throw new Error('ogr2ogr 를 찾지 못했습니다. QGIS/OSGeo4W 설치를 확인하세요.')
}

function pgConn(): string {
  const host = process.env.DATABASE_HOST ?? 'localhost'
  const port = process.env.DATABASE_PORT ?? '5432'
  const db = process.env.DATABASE_NAME ?? ''
  const user = process.env.DATABASE_USER ?? ''
  const pass = process.env.DATABASE_PASSWORD ?? ''
  return `PG:host=${host} port=${port} dbname=${db} user=${user} password=${pass}`
}

/** 국내 GIS(ArcGIS 등)에서 열리도록 DBF는 EUC-KR(=CP949) */
const SHP_ENCODING = 'CP949'

/** CP949 대략 길이 — 한글 2바이트, ASCII 1바이트 (DBF 필드명 10바이트 한도) */
function cp949ByteLen(name: string): number {
  let n = 0
  for (const ch of name) {
    n += ch.charCodeAt(0) > 0x7f ? 2 : 1
  }
  return n
}

function assertDbfNameOk(name: string) {
  const bytes = cp949ByteLen(name)
  if (bytes > 10) {
    throw new Error(`SHP 필드명 «${name}» 이(가) DBF 한도(10바이트) 초과: ${bytes}`)
  }
}

function buildKoreanSelectSql(table: string): string {
  const parts = FAC_FIELD_META.map((f) => {
    const alias = SHP_KOR_ALIAS[f.name] ?? f.kor
    assertDbfNameOk(alias)
    return `${f.name} AS "${alias}"`
  })
  return `SELECT ${parts.join(', ')}, geom FROM layer.${table}`
}

function exportShp(ogr: string, outDir: string, table: string, fileBase: string) {
  const dest = path.join(outDir, `${fileBase}.shp`)
  for (const ext of ['.shp', '.shx', '.dbf', '.prj', '.cpg']) {
    const f = path.join(outDir, `${fileBase}${ext}`)
    if (fs.existsSync(f)) fs.unlinkSync(f)
  }
  const sql = buildKoreanSelectSql(table)
  execFileSync(
    ogr,
    [
      '-overwrite',
      '-f',
      'ESRI Shapefile',
      '-lco',
      `ENCODING=${SHP_ENCODING}`,
      '-nln',
      fileBase,
      dest,
      pgConn(),
      '-sql',
      sql,
    ],
    {
      stdio: 'inherit',
      env: {
        ...process.env,
        GDAL_FILENAME_IS_UTF8: 'YES',
        SHAPE_ENCODING: SHP_ENCODING,
      },
    }
  )
  const cpg = path.join(outDir, `${fileBase}.cpg`)
  fs.writeFileSync(cpg, 'EUC-KR\n', 'ascii')
  console.log(`[shp] ${table} → ${dest} (${SHP_ENCODING}, 한글 컬럼)`)
}

function sheetNameSafe(name: string): string {
  return name.replace(/[\\/?*[\]]/g, '_').slice(0, 31)
}

/** HGDJ_레이어정의서 형식 — 시트별 영문필드·한글명 매핑 */
function exportLayerDefineExcel(outPath: string) {
  const wb = XLSX.utils.book_new()
  const header = ['순번', '필드명', '필드 한글명', '데이터타입', '길이', '소수점', '키', 'NULL허용', '설명']

  for (const fac of FAC) {
    const aoa: unknown[][] = [[fac.file, ...Array(8).fill(null)], header]
    FAC_FIELD_META.forEach((f, i) => {
      const shpName = SHP_KOR_ALIAS[f.name] ?? f.kor
      aoa.push([
        i + 1,
        shpName,
        f.kor,
        f.type,
        f.length,
        f.decimal,
        f.key || null,
        f.nullable,
        f.note || (shpName !== f.kor ? `SHP 컬럼 «${shpName}» (DBF 10바이트)` : ''),
      ])
    })
    const ws = XLSX.utils.aoa_to_sheet(aoa)
    XLSX.utils.book_append_sheet(wb, ws, sheetNameSafe(fac.file))
  }

  {
    const aoa: unknown[][] = [['중기계획', ...Array(8).fill(null)], header]
    PLAN_HEADERS.forEach((h, i) => {
      aoa.push([i + 1, h.col, h.kor, h.type, h.type === 'String' ? 254 : 10, '-', i === 0 ? 'PK' : null, 'Y', h.note ?? ''])
    })
    const ws = XLSX.utils.aoa_to_sheet(aoa)
    XLSX.utils.book_append_sheet(wb, ws, '중기계획')
  }

  XLSX.writeFile(wb, outPath)
  console.log(`[xlsx] 레이어정의서 → ${outPath}`)
}

async function exportPlanExcel(outPath: string) {
  const client = new pg.Client({
    host: process.env.DATABASE_HOST,
    port: Number(process.env.DATABASE_PORT),
    database: process.env.DATABASE_NAME,
    user: process.env.DATABASE_USER,
    password: process.env.DATABASE_PASSWORD,
  })
  await client.connect()
  try {
    const cols = PLAN_HEADERS.map((h) => h.col).join(', ')
    const res = await client.query(
      `SELECT ${cols} FROM layer.spf_plan_fac
       ORDER BY start_year, end_year, final_rank NULLS LAST,
                COALESCE(NULLIF(btrim(sisul_fac_name), ''), NULLIF(btrim(sisul_name), ''))`
    )
    const aoa: unknown[][] = [PLAN_HEADERS.map((h) => h.kor)]
    for (const row of res.rows) {
      aoa.push(PLAN_HEADERS.map((h) => (row as Record<string, unknown>)[h.col] ?? ''))
    }
    const wb = XLSX.utils.book_new()
    const ws = XLSX.utils.aoa_to_sheet(aoa)
    XLSX.utils.book_append_sheet(wb, ws, '중기계획')
    XLSX.writeFile(wb, outPath)
    console.log(`[xlsx] ${res.rows.length}건 → ${outPath}`)
  } finally {
    await client.end()
  }
}

async function main() {
  const facDir = path.join(OUT, '시설')
  fs.mkdirSync(facDir, { recursive: true })
  const ogr = findOgr2ogr()
  console.log(`[export] out=${OUT}`)
  console.log(`[export] ogr2ogr=${ogr}`)
  for (const alias of Object.values(SHP_KOR_ALIAS)) assertDbfNameOk(alias)
  for (const f of FAC) {
    exportShp(ogr, facDir, f.table, f.file)
  }
  exportLayerDefineExcel(path.join(OUT, '소규모공공시설_레이어정의서.xlsx'))
  await exportPlanExcel(path.join(OUT, '중기계획.xlsx'))
  console.log('[export] done')
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
