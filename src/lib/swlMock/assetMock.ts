/**
 * 하수행정 시안 — 의성 하수도 자산관리 시스템 등록양식(2025-11-19, 처리장 11곳 자산 2,118건)을 그대로 쓴 목업 자료.
 * 원본: NAS 020 사업수행\경북 의성군) 2024~2026년 상하수도 통합행정관리시스템 구축\20251119 하수도 자산관리 시스템 등록양식_의성
 * swlAssetData.json 은 엑셀에서 뽑은 것(도구 export4147.py). 크기가 커서 하수행정 화면을 열 때만 불러온다.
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
  combo: { sub: string[]; loc: string[] }
  diag: Record<string, SwlAssetDiag[]>
  diagInfo: SwlAssetDiagInfo[]
}

/** 자산 한 건 — 처리장 + 양식 칸(한국어 머리글 그대로) */
export type SwlAsset = { plant: string; type: string; f: Record<string, SwlAssetValue> }

/** 설비관리 탭 — 양식의 설비 종류 26개 (건수 많은 순). 건물·구축물·토지는 시설관리(처리장 상세)로 */
export const SWL_EQUIP_TYPES: { code: string; kor: string }[] = [
  { code: 'gpf', kor: '발전및동력설비' },
  { code: 'pum', kor: '펌프' },
  { code: 'ins', kor: '계측기' },
  { code: 'equ', kor: '공기구비품' },
  { code: 'val', kor: '밸브' },
  { code: 'mix', kor: '교반장치' },
  { code: 'slg', kor: '수문' },
  { code: 'blo', kor: '송풍기' },
  { code: 'inf', kor: '계장설비' },
  { code: 'aid', kor: '산기장치' },
  { code: 'stt', kor: '저장장치' },
  { code: 'scc', kor: '협잡물제거장치' },
  { code: 'lif', kor: '인양기' },
  { code: 'cbc', kor: '적재함' },
  { code: 'trs', kor: '운송장치' },
  { code: 'ase', kor: '소포및살수장치' },
  { code: 'slc', kor: '하수찌꺼기제거장치' },
  { code: 'fae', kor: '여과흡착장치' },
  { code: 'def', kor: '탈취팬장치' },
  { code: 'wsd', kor: '급배수장치' },
  { code: 'dis', kor: '소독기' },
  { code: 'deh', kor: '탈수기' },
  { code: 'mes', kor: '분리막' },
  { code: 'deo', kor: '탈취장치' },
  { code: 'aif', kor: '공기여과장치' },
  { code: 'thi', kor: '농축기' },
]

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

/**
 * 의성 하수처리장 — 자산 자료가 있는 11곳 + 자료가 없는 안계(기술진단표만)·단촌(폴더 이름만).
 * 처리장 종류: 기술진단 용역명에 '공공하수처리시설'로 나온 곳과 안계는 공공, 나머지는 소규모(추정).
 * 처리용량·방식·준공연도·방류수역은 목업 값.
 */
export const SWL_PLANTS: {
  name: string
  emd: string
  kind: '공공' | '소규모'
  cap: number
  method: string
  year: number
  stream: string
}[] = [
  { name: '의성', emd: '의성읍', kind: '공공', cap: 10000, method: '연속회분식(SBR)', year: 2003, stream: '남대천' },
  { name: '안계', emd: '안계면', kind: '공공', cap: 3500, method: 'A2O', year: 2004, stream: '위천' },
  { name: '금성', emd: '금성면', kind: '공공', cap: 1500, method: '연속회분식(SBR)', year: 2002, stream: '쌍계천' },
  { name: '봉양', emd: '봉양면', kind: '공공', cap: 1200, method: 'A2O', year: 2006, stream: '위천' },
  { name: '다인', emd: '다인면', kind: '공공', cap: 900, method: '연속회분식(SBR)', year: 2008, stream: '위천' },
  { name: '덕은', emd: '다인면', kind: '공공', cap: 500, method: '접촉산화', year: 2002, stream: '위천' },
  { name: '비안동부', emd: '비안면', kind: '소규모', cap: 300, method: '막분리(MBR)', year: 2019, stream: '쌍계천' },
  { name: '옥산입암', emd: '옥산면', kind: '소규모', cap: 150, method: '접촉산화', year: 2012, stream: '미천' },
  { name: '사곡양지', emd: '사곡면', kind: '소규모', cap: 120, method: '접촉산화', year: 2011, stream: '쌍계천' },
  { name: '춘산옥정', emd: '춘산면', kind: '소규모', cap: 100, method: '접촉산화', year: 2013, stream: '쌍계천' },
  { name: '빙계', emd: '춘산면', kind: '소규모', cap: 80, method: '접촉산화', year: 2010, stream: '쌍계천' },
  { name: '단촌', emd: '단촌면', kind: '소규모', cap: 700, method: '접촉산화', year: 2008, stream: '미천' },
  { name: '천동', emd: '구천면', kind: '소규모', cap: 50, method: '접촉산화', year: 2015, stream: '위천' },
]

export function swlPlantFullName(name: string): string {
  const p = SWL_PLANTS.find((x) => x.name === name)
  return `${name} ${p?.kind === '소규모' ? '소규모하수처리시설' : '공공하수처리시설'}`
}

/** '의성 공공하수처리시설' → '의성' */
export function swlPlantShortName(full: string): string {
  const s = String(full ?? '').trim()
  const hit = SWL_PLANTS.find((p) => s === p.name || s.startsWith(`${p.name} `))
  return hit?.name ?? s
}

let cache: SwlAssetData | null = null
let loading: Promise<SwlAssetData> | null = null

export function loadSwlAssets(): Promise<SwlAssetData> {
  if (cache) return Promise.resolve(cache)
  if (!loading) {
    loading = import('./swlAssetData.json').then((m) => {
      cache = ((m as { default?: unknown }).default ?? m) as SwlAssetData
      return cache
    })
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

export function swlAssetDiag(plant: string, code: string): SwlAssetDiag[] {
  return cache?.diag[`${plant}|${code}`] ?? []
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
