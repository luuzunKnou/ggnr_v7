/**
 * 하수처리장 자산 — 의성 하수도 자산관리 시스템 등록양식(2025-11-19, 처리장 11곳 자산 2,118건)과 기술진단 자료.
 * 설비·건물·구축물·토지: layer.swl_eqp_* · swl_ast_*, 기술진단: layer.swl_diag_info · swl_diag_asset.
 * 서버 읽기는 swlAssetService, 적재 스크립트는 scripts/swl-asset. 처리장 상세 화면을 열 때만 불러온다.
 */
export type SwlAssetValue = string | number | null

export type SwlAssetTable = { cols: string[]; rows: SwlAssetValue[][] }

export type SwlAssetDiag = {
  sheet: string
  at: string | null
  /** [항목, 정격(비교값), 실측(측정값)] */
  meas: [string, SwlAssetValue, SwlAssetValue][]
  score: { 외관: number[]; 가동: number[]; 주변: number[] }
}

export type SwlAssetDiagInfo = {
  plant: string
  name: string | null
  period: string | null
  amount: string | null
  contractor: string | null
  note: string | null
}

export type SwlAssetData = {
  assets: Record<string, SwlAssetTable>
  diag: Record<string, SwlAssetDiag[]>
  diagInfo: SwlAssetDiagInfo[]
}

/** 자산 한 건 — 처리장 + 양식 칸(한국어 머리글 그대로) */
export type SwlAsset = { plant: string; type: string; f: Record<string, SwlAssetValue> }

/**
 * 설비관리 탭 — 양식의 설비 종류 26개 (건수 많은 순). 건물·구축물·토지는 시설관리(처리장 상세)로
 * sys: 설비관리 탭 1단 — 하수도설계기준(KDS 61 00 00:2022)의 시설 편 구분
 *   펌프장·전처리(61 45 00) · 수처리(61 50 00) · 찌꺼기처리(61 55 00) · 전기·계측제어(61 31 05) · 일반관리(61 90 05)
 *   종류별 배정은 양식 '세부기능' 값 기준(예: 하수찌꺼기제거장치=슬러지수집기→침전지, 급배수장치=디켄터→SBR).
 *   판단으로 정한 것: 밸브(공정 공통 배관 → 처리장 내 연결관로, 수처리), 공기여과장치(일반관리), 저장장치(약품탱크 위주 → 수처리)
 */
export const SWL_EQUIP_TYPES: { code: string; kor: string; sys: string }[] = [
  { code: 'gpf', kor: '발전및동력설비', sys: '전기·계측제어' },
  { code: 'pum', kor: '펌프', sys: '펌프장·전처리' },
  { code: 'ins', kor: '계측기', sys: '전기·계측제어' },
  { code: 'equ', kor: '공기구비품', sys: '일반관리' },
  { code: 'val', kor: '밸브', sys: '수처리' },
  { code: 'mix', kor: '교반장치', sys: '수처리' },
  { code: 'slg', kor: '수문', sys: '펌프장·전처리' },
  { code: 'blo', kor: '송풍기', sys: '수처리' },
  { code: 'inf', kor: '계장설비', sys: '전기·계측제어' },
  { code: 'aid', kor: '산기장치', sys: '수처리' },
  { code: 'stt', kor: '저장장치', sys: '수처리' },
  { code: 'scc', kor: '협잡물제거장치', sys: '펌프장·전처리' },
  { code: 'lif', kor: '인양기', sys: '일반관리' },
  { code: 'cbc', kor: '적재함', sys: '펌프장·전처리' },
  { code: 'trs', kor: '운송장치', sys: '펌프장·전처리' },
  { code: 'ase', kor: '소포및살수장치', sys: '수처리' },
  { code: 'slc', kor: '하수찌꺼기제거장치', sys: '수처리' },
  { code: 'fae', kor: '여과흡착장치', sys: '수처리' },
  { code: 'def', kor: '탈취팬장치', sys: '일반관리' },
  { code: 'wsd', kor: '급배수장치', sys: '수처리' },
  { code: 'dis', kor: '소독기', sys: '수처리' },
  { code: 'deh', kor: '탈수기', sys: '찌꺼기처리' },
  { code: 'mes', kor: '분리막', sys: '수처리' },
  { code: 'deo', kor: '탈취장치', sys: '일반관리' },
  { code: 'aif', kor: '공기여과장치', sys: '일반관리' },
  { code: 'thi', kor: '농축기', sys: '찌꺼기처리' },
]

/** 시설 구분 표시 순서 — 처리 공정 순서, 전기·계측제어·일반관리는 뒤 */
export const SWL_EQUIP_SYS_ORDER = ['펌프장·전처리', '수처리', '찌꺼기처리', '전기·계측제어', '일반관리'] as const

export const SWL_EQUIP_TABLE_PREFIX = 'swl_eqp_'

export function swlEquipTable(code: string): string {
  return `${SWL_EQUIP_TABLE_PREFIX}${code}`
}

export function swlEquipTypeOfTable(table: string): string | null {
  const t = String(table ?? '').trim().toLowerCase().replace(/^.*\./, '')
  if (!t.startsWith(SWL_EQUIP_TABLE_PREFIX)) return null
  const code = t.slice(SWL_EQUIP_TABLE_PREFIX.length)
  return SWL_EQUIP_TYPES.find((e) => e.code === code)?.kor ?? null
}

/** 설비 테이블 → 시설 구분. 설비 테이블이 아니면 null */
export function swlEquipSysOfTable(table: string): string | null {
  const t = String(table ?? '').trim().toLowerCase().replace(/^.*\./, '')
  if (!t.startsWith(SWL_EQUIP_TABLE_PREFIX)) return null
  const code = t.slice(SWL_EQUIP_TABLE_PREFIX.length)
  return SWL_EQUIP_TYPES.find((e) => e.code === code)?.sys ?? null
}

/**
 * 의성 하수처리장 — 자산 자료가 있는 11곳 + 자료가 없는 안계(기술진단표만)·단촌(관덕, 설비 자료 없음).
 * 읍면은 군청 상하수도사업소 하수도 공급현황 안내(usc.go.kr/water, 2026-03-05 수정) 기준.
 * 종류(kind): 기술진단 용역명에 '공공하수처리시설'로 나온 곳과 안계는 공공, 나머지는 소규모(추정).
 * 소속시설 칸(layer.swl_eqp_*."소속시설")의 '공공/소규모하수처리시설' 구분과 같아야 한다.
 */
export const SWL_PLANTS: { name: string; emd: string; kind: '공공' | '소규모' }[] = [
  { name: '의성', emd: '의성읍', kind: '공공' },
  { name: '안계', emd: '안계면', kind: '공공' },
  { name: '금성', emd: '금성면', kind: '공공' },
  { name: '봉양', emd: '봉양면', kind: '공공' },
  { name: '다인', emd: '다인면', kind: '공공' },
  { name: '덕은', emd: '봉양면', kind: '공공' }, // 덕은마을 하수처리시설(구산2) — 봉양면 쪽으로 읽음, 확인 필요
  { name: '비안동부', emd: '비안면', kind: '소규모' },
  { name: '옥산입암', emd: '옥산면', kind: '소규모' },
  { name: '사곡양지', emd: '사곡면', kind: '소규모' },
  { name: '춘산옥정', emd: '춘산면', kind: '소규모' },
  { name: '빙계', emd: '춘산면', kind: '소규모' },
  { name: '단촌', emd: '단촌면', kind: '소규모' },
  { name: '천동', emd: '구천면', kind: '소규모' },
]
/** 설비 자산 자료가 있는 처리장 11곳 — 안계(기술진단표만)·단촌(폴더 이름만)은 설비 자료가 없음 */
export const SWL_EQUIP_PLANTS = SWL_PLANTS.filter((p) => p.name !== '안계' && p.name !== '단촌')

export function swlPlantFullName(name: string): string {
  const p = SWL_PLANTS.find((x) => x.name === name)
  return `${name} ${p?.kind === '소규모' ? '소규모하수처리시설' : '공공하수처리시설'}`
}

/** '의성 공공하수처리시설' → '의성' */
/**
 * 처리장 이름 → 자산 자료 처리장 이름.
 * 소속시설 '의성 공공하수처리시설', 실제 DB(layer.swl_dran_ps.drn_nam) '의성공공하수처리시설'·'다인하수처리장'·
 * '비안동부 하수처리장' 처럼 띄어쓰기·꼬리말이 달라 공백·괄호·'(공공|소규모)(하수)(처리장|처리시설)'를 떼고 비교한다.
 * 맞는 처리장이 없으면 입력을 그대로 돌려준다(자산 탭은 '없음'으로 나옴).
 */
export function swlPlantShortName(full: string): string {
  const s = String(full ?? '').trim()
  const core = s
    .replace(/\(.*?\)/g, '')
    .replace(/\s+/g, '')
    .replace(/(공공|소규모)?(하수)?(처리장|처리시설)$/, '')
  const hit = SWL_PLANTS.find((p) => core === p.name || s === p.name || s.startsWith(`${p.name} `))
  return hit?.name ?? s
}

/**
 * 처리장 관리번호(layer.swl_dran_ps.ftr_idn) → 자산 자료 처리장 이름. 자산 테이블(swl_eqp_*·swl_ast_*)의 dran_idn 과 같은 값.
 * 이름(drn_nam)이 비었거나 달라도 이어지도록 이름보다 먼저 쓴다.
 * 덕은(…12)은 DRAN_0000000002(봉양면, 이름 없음)와 같은 곳일 수 있어 확인 중. 안계·단촌은 자산 자료가 없다.
 */
const SWL_PLANT_BY_FTR_IDN: Record<string, string> = {
  DRAN_0000000001: '다인',
  DRAN_0000000003: '비안동부',
  DRAN_0000000004: '단촌', // 관덕하수처리장 — 단촌점곡 하수처리시설(군청 상하수도사업소 안내)
  DRAN_0000000005: '춘산옥정',
  DRAN_0000000006: '봉양',
  DRAN_0000000007: '옥산입암', // drn_nam 없음, 옥산면(4773033000)
  DRAN_0000000008: '의성',
  DRAN_0000000010: '금성',
  DRAN_0000000011: '안계',
  DRAN_0000000012: '덕은',
  DRAN_0000000013: '사곡양지',
  DRAN_0000000014: '빙계',
  DRAN_0000000015: '천동',
}
/** 시설 레코드(한글 키·DB 칸 이름 둘 다) → 자산 자료 처리장 이름. 못 찾으면 '' */
export function swlPlantOfRecord(record: Record<string, unknown>): string {
  const get = (keys: string[]): string => {
    for (const k of keys) {
      const lower = k.toLowerCase()
      const hit = Object.keys(record).find((x) => x === k || x.toLowerCase() === lower)
      const v = hit != null ? record[hit] : undefined
      if (v != null && String(v).trim() !== '') return String(v).trim()
    }
    return ''
  }
  const byFtr = SWL_PLANT_BY_FTR_IDN[get(['관리번호', 'ftr_idn']).toUpperCase()]
  if (byFtr) return byFtr
  const name = get(['하수처리장명', 'drn_nam'])
  if (name) {
    const short = swlPlantShortName(name)
    if (SWL_PLANTS.some((p) => p.name === short)) return short
  }
  return ''
}

let cache: SwlAssetData | null = null
let loading: Promise<SwlAssetData> | null = null

/** 처리장 자산 자료 한 번에 읽기 — swlAssetService.listAll(설비·건물·구축물·토지) + listDiag(기술진단) */
export function loadSwlAssets(): Promise<SwlAssetData> {
  if (cache) return Promise.resolve(cache)
  if (!loading) {
    loading = (async () => {
      const { call } = await import('@/lib/api')
      const read = async (action: string) => {
        const res = await call('', 'POST', { service: 'swlAssetService', action, params: {} })
        return (res?.data ?? res) as Record<string, unknown> | undefined
      }
      try {
        const [a, d] = await Promise.all([read('listAll'), read('listDiag')])
        cache = {
          assets: (a?.assets ?? {}) as Record<string, SwlAssetTable>,
          diag: (d?.diag ?? {}) as Record<string, SwlAssetDiag[]>,
          diagInfo: (d?.diagInfo ?? []) as SwlAssetDiagInfo[],
        }
      } catch (e) {
        // 실패해도 화면은 '없음'으로 나오게 빈 자료로 두고, 다시 열면 재시도
        console.warn('[swlAsset] 자산 자료를 읽지 못했습니다.', e)
        loading = null
        return { assets: {}, diag: {}, diagInfo: [] }
      }
      return cache
    })()
  }
  return loading
}
export function swlAssetsSync(): SwlAssetData | null {
  return cache
}

const listCache = new Map<string, SwlAsset[]>()

/** 종류(양식 파일 이름) 하나의 자산 전체 */
export function swlAssetsOfType(type: string): SwlAsset[] {
  const hit = listCache.get(type)
  if (hit) return hit
  const t = cache?.assets[type]
  if (!t) return []
  const out = t.rows.map((r) => {
    const f: Record<string, SwlAssetValue> = {}
    t.cols.forEach((c, i) => {
      const v = r[i + 1]
      if (v != null && v !== '' && v !== '-') f[c] = v
    })
    return { plant: String(r[0] ?? ''), type, f }
  })
  listCache.set(type, out)
  return out
}

export function swlAssetsOfPlant(plant: string, types?: string[]): SwlAsset[] {
  const ts = types ?? Object.keys(cache?.assets ?? {})
  return ts.flatMap((t) => swlAssetsOfType(t).filter((a) => a.plant === plant))
}

export function swlEquipAssetsOfPlant(plant: string): SwlAsset[] {
  return swlAssetsOfPlant(
    plant,
    SWL_EQUIP_TYPES.map((e) => e.kor)
  )
}

export function swlAssetNum(v: SwlAssetValue | undefined): number | null {
  if (v == null || v === '') return null
  const n = typeof v === 'number' ? v : Number(String(v).replace(/,/g, ''))
  return Number.isFinite(n) ? n : null
}

/** 실제사용연수 > 내용연수 */
export function swlAssetOverLife(a: SwlAsset): boolean {
  const life = swlAssetNum(a.f['내용연수'])
  const used = swlAssetNum(a.f['실제사용연수'])
  return life != null && used != null && used > life
}

/**
 * 자산코드 비교용 형식 — 원본 양식이 처리장마다 'T-1I-ET-PUM-PUM025-001'(의성식)과
 * 'T-I-ET-PUM-PUM025_001'(금성식)으로 달라, 진단표와 자산 양식 형식이 다르면 못 찾는다.
 * 'T-1' → 'T-', 끝 '-NNN' → '_NNN' 으로 맞춰 비교.
 */
function swlAssetCodeKey(code: string): string {
  return String(code ?? '')
    .trim()
    .toUpperCase()
    .replace(/^T-1/, 'T-')
    .replace(/-(\d+)$/, '_$1')
}
let diagIndex: { src: SwlAssetData; map: Map<string, SwlAssetDiag[]> } | null = null
/** 처리장|비교용 코드 → 진단 기록 (두 형식이 같은 설비로 모이면 합침) */
function swlDiagIndex(): Map<string, SwlAssetDiag[]> | null {
  if (!cache) return null
  if (diagIndex?.src === cache) return diagIndex.map
  const map = new Map<string, SwlAssetDiag[]>()
  for (const [k, list] of Object.entries(cache.diag)) {
    const i = k.indexOf('|')
    const key = `${k.slice(0, i)}|${swlAssetCodeKey(k.slice(i + 1))}`
    const prev = map.get(key)
    map.set(key, prev ? [...prev, ...list] : list)
  }
  // 두 코드 형식에 같은 진단표가 함께 적혀 있으면 합칠 때 겹친다 — 진단일·진단표·점수·측정값이 모두 같으면 한 번만
  for (const [key, list] of map) {
    const seen = new Set<string>()
    const uniq = list.filter((d) => {
      const sig = JSON.stringify([d.at, d.sheet, d.score, d.meas])
      if (seen.has(sig)) return false
      seen.add(sig)
      return true
    })
    if (uniq.length !== list.length) map.set(key, uniq)
  }
  diagIndex = { src: cache, map }
  return map
}
export function swlAssetDiag(plant: string, code: string): SwlAssetDiag[] {
  if (!String(code ?? '').trim()) return []
  return swlDiagIndex()?.get(`${plant}|${swlAssetCodeKey(code)}`) ?? []
}

/**
 * 처리장별 기술진단 용역 — 용역명에 나온 처리장(예: '공공하수처리시설(의성, 다인, 덕은)')에 모두 붙인다.
 * 용역명에 처리장 이름이 없으면 양식의 사업소 칸을 따른다. ('의성군'의 '의성'은 처리장 이름으로 보지 않음)
 */
export function swlPlantDiagInfo(plant: string): SwlAssetDiagInfo[] {
  const seen = new Set<string>()
  return (cache?.diagInfo ?? []).filter((d) => {
    const name = String(d.name ?? '').replace(/의성군/g, '')
    const named = SWL_PLANTS.filter((p) => name.includes(p.name)).map((p) => p.name)
    if (!(named.length ? named.includes(plant) : d.plant === plant)) return false
    // 같은 용역이 사업소마다 한 번씩 적혀 있어 용역명·기간으로 한 번만
    const key = `${String(d.name ?? '').replace(/\s+/g, '')}|${String(d.period ?? '').replace(/\s+/g, '')}`
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

/** 처리장별 마지막 기술진단 연도 (용역 이력·설비 진단표 중 늦은 것) */
export function swlPlantLastDiagYear(plant: string): string | null {
  let best = ''
  for (const d of swlPlantDiagInfo(plant)) {
    const m = String(d.period ?? '').match(/(\d{4})[^\d]*$/)
    if (m && m[1] > best) best = m[1]
  }
  for (const [k, list] of Object.entries(cache?.diag ?? {})) {
    if (!k.startsWith(`${plant}|`)) continue
    for (const d of list) {
      const y = String(d.at ?? '').slice(0, 4)
      if (/^\d{4}$/.test(y) && y > best) best = y
    }
  }
  return best || null
}

/** 진단 점수 — 항목 값(100 만점)의 평균을 배점(40·40·20)으로 환산 */
export function swlDiagScore(d: SwlAssetDiag): { 외관: number | null; 가동: number | null; 주변: number | null; 합계: number | null } {
  const conv = (vals: number[], full: number) =>
    vals.length ? Math.round((vals.reduce((s, v) => s + v, 0) / vals.length / 100) * full * 10) / 10 : null
  const a = conv(d.score.외관, 40)
  const b = conv(d.score.가동, 40)
  const c = conv(d.score.주변, 20)
  const sum = a == null && b == null && c == null ? null : Math.round(((a ?? 0) + (b ?? 0) + (c ?? 0)) * 10) / 10
  return { 외관: a, 가동: b, 주변: c, 합계: sum }
}
