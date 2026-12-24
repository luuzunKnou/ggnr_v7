/** 공사대장 화면용 타입·라벨·사업 묶기·필터 유틸 (실데이터 API와 함께 사용) */

export type WtlConsWork = {
  id: string
  consCode: string
  name: string
  location: string
  volume: string
  amountPre: string
  amountVar: string
  amountCha: string
  amountAft: string
  contDate: string
  startDate: string
  doneDate: string
  sdoneDate: string
  company: string
  ceo: string
  companyAddr: string
  companyPhone: string
  directorPos: string
  directorName: string
  reason: string
  descript: string
  /** EPSG:5181 WKT */
  geomWkt5181: string | null
}

export type WtlConsProject = {
  id: string
  name: string
  periodLabel: string
  totalAmountLabel: string
  totalAmount: number
  workCount: number
  changeCount: number
  location: string
  /** 이름·위치로 추정한 급수블록 (검색 필터용) */
  supplyBlock: string
  amountPreLabel: string
  amountAftLabel: string
  startDate: string
  doneDate: string
  descript: string
  works: WtlConsWork[]
}

/** 사업목록 급수블록 검색 옵션 */
export const WTL_CONS_SUPPLY_BLOCKS = [
  '춘산1블록',
  '가음1블록',
  '신평1블록',
  '다인1블록',
  '비안1블록',
  '구천1블록',
  '안계1블록',
  '봉양1블록',
] as const

/** 위치·사업명으로 급수블록 추정 (DB 급수구역 연동 전 휴리스틱) */
export function guessSupplyBlock(name: string, location: string): string {
  const s = `${name} ${location}`
  if (/춘산/.test(s)) return '춘산1블록'
  if (/가음/.test(s)) return '가음1블록'
  if (/신평/.test(s)) return '신평1블록'
  if (/다인|가원|달제/.test(s)) return '다인1블록'
  if (/비안/.test(s)) return '비안1블록'
  if (/구천/.test(s)) return '구천1블록'
  if (/안계|안사/.test(s)) return '안계1블록'
  if (/봉양|금성/.test(s)) return '봉양1블록'
  return '춘산1블록'
}

/** 읍면동·리·급수블록·키워드로 사업 필터 */
export function matchProjectFilters(
  project: WtlConsProject,
  opts: {
    query?: string
    emdName?: string
    riName?: string
    supplyBlock?: string
  }
): boolean {
  const q = String(opts.query ?? '').trim().toLowerCase()
  const emd = String(opts.emdName ?? '').trim()
  const ri = String(opts.riName ?? '').trim()
  const block = String(opts.supplyBlock ?? '').trim()

  if (q) {
    const hit =
      project.name.toLowerCase().includes(q) ||
      project.location.toLowerCase().includes(q) ||
      project.periodLabel.toLowerCase().includes(q) ||
      project.works.some(
        (w) =>
          w.name.toLowerCase().includes(q) ||
          w.location.toLowerCase().includes(q) ||
          w.consCode.toLowerCase().includes(q) ||
          w.company.toLowerCase().includes(q)
      )
    if (!hit) return false
  }

  const locBlob = [project.location, project.name, ...project.works.map((w) => w.location)].join(' ')
  if (emd && !locBlob.includes(emd)) return false
  if (ri && !locBlob.includes(ri.replace(/리$/, '')) && !locBlob.includes(ri)) return false
  if (block && project.supplyBlock !== block) return false
  return true
}

/** 엑셀 컬럼 한글명 (cons_data_as 필드정의와 동일) */
export const WTL_CONS_FIELD_LABEL = {
  consCode: '공사코드',
  name: '공사명',
  location: '공사위치',
  volume: '공사량',
  amountPre: '사업비_전',
  amountVar: '사업비_증가',
  amountCha: '사업비_감소',
  amountAft: '사업비_후',
  contDate: '계약일',
  startDate: '착수일자',
  doneDate: '준공일자',
  sdoneDate: '실준공일자',
  company: '업체명',
  ceo: '대표자명',
  companyAddr: '업체주소',
  companyPhone: '전화번호',
  directorPos: '감독관',
  directorName: '감독관명',
  reason: '변경사유',
  descript: '비고',
  projectName: '사업명',
} as const

function parseAmount(raw: string): number {
  const n = Number(String(raw ?? '').replace(/[^0-9.-]/g, ''))
  return Number.isFinite(n) ? n : 0
}

function formatAmount(n: number): string {
  return n > 0 ? n.toLocaleString('ko-KR') + '원' : '—'
}

/** 리스트용: 2021-02-01 → 21.02.01 */
export function shortYearDate(raw: string): string {
  const s = String(raw ?? '').trim()
  if (!s) return '—'
  const m = s.match(/^(\d{4})[-./](\d{1,2})[-./](\d{1,2})/)
  if (m) {
    const yy = m[1].slice(-2)
    const mm = m[2].padStart(2, '0')
    const dd = m[3].padStart(2, '0')
    return `${yy}.${mm}.${dd}`
  }
  return s.replace(/\b20(\d{2})\b/g, '$1').replace(/-/g, '.')
}

/** 리스트에 보이는 준공일. 준공일자, 없으면 실준공일자 */
function completionText(work: WtlConsWork | undefined): string {
  return work?.doneDate || work?.sdoneDate || ''
}

/** 잘린 사업명에 읍·면·리·지구·지역 또는 의성·안동이 있는지 */
function stemHasPlace(stem: string): boolean {
  if (/읍|면|지구|지역|의성|안동/.test(stem)) return true
  const villages = stem.match(/[가-힣]{1,4}\d*리/g) ?? []
  return villages.some((name) => !/^(관리|처리|수리|분리|지리|원리|심리|물리)$/.test(name))
}

/**
 * «같은 이름 (구분)» 이면 괄호 앞을 공통명으로 쓴다.
 * 예: 2018년 상수도 급배수관 긴급보수 (안평면 …) → 2018년 상수도 급배수관 긴급보수
 * 연도는 빼지 않는다. 괄호가 이름이 아니라 구분일 때만.
 */
function parenGroupStem(consName: string): string | null {
  const raw = String(consName ?? '').trim()
  const matched = raw.match(/^(.+?)\s*[(（]([^()（）]+)[)）]\s*$/)
  if (!matched) return null
  const stem = matched[1].trim()
  const inside = matched[2].trim()
  if (!stem || !inside) return null
  return stem
}

/**
 * 공사명에서 «사업» 또는 «공사» 중 먼저 나오는 곳까지를 사업명으로 쓴다.
 * 앞의 «YYYY년»은 빼고, 장소에 해당하지 않으면 null (공사명 전체로 둔다).
 */
export function extractProjectName(consName: string): string | null {
  const raw = String(consName ?? '').trim()
  if (!raw) return null
  let cut = -1
  let markLen = 0
  for (const mark of ['사업', '공사'] as const) {
    const i = raw.indexOf(mark)
    if (i >= 0 && (cut < 0 || i < cut)) {
      cut = i
      markLen = mark.length
    }
  }
  if (cut < 0) return null
  const stem = raw.slice(0, cut + markLen).replace(/^\d{4}년\s*/, '').trim()
  if (!stem || !stemHasPlace(stem)) return null
  return stem
}

/** 준공일자, 없으면 실준공일자. YYYYMMDD. 없으면 0 (목록 맨 아래) */
function completionKey(work: WtlConsWork): number {
  const raw = String(work.doneDate || work.sdoneDate || '').trim()
  if (!raw) return 0
  const m = raw.match(/^(\d{4})[-./](\d{1,2})[-./](\d{1,2})/)
  if (m) return Number(m[1]) * 10000 + Number(m[2]) * 100 + Number(m[3])
  const compact = raw.match(/^(\d{4})(\d{2})(\d{2})/)
  if (compact) return Number(compact[1]) * 10000 + Number(compact[2]) * 100 + Number(compact[3])
  return 0
}

function byNewestWork(a: WtlConsWork, b: WtlConsWork): number {
  return completionKey(b) - completionKey(a) || a.name.localeCompare(b.name, 'ko')
}

/**
 * 공사 행을 공통명으로 묶어 사업기간·사업비를 만든다.
 * 괄호로만 구분되면 괄호 앞 이름(연도 포함)으로 묶고, 아니면 «…사업»·«…공사» 규칙을 쓴다.
 * 묶인 문서가 하나면 사업명은 공사명 전체다.
 */
export function groupWtlConsProjects(works: WtlConsWork[]): WtlConsProject[] {
  const byName = new Map<string, WtlConsWork[]>()
  for (const w of works) {
    const paren = parenGroupStem(w.name)
    const name =
      (paren ? extractProjectName(paren) || paren : null) ||
      extractProjectName(w.name) ||
      w.name.trim() ||
      w.consCode
    if (!name) continue
    const list = byName.get(name) ?? []
    list.push(w)
    byName.set(name, list)
  }
  return [...byName.entries()]
    .map(([name, list]) => {
      const works = [...list].sort(byNewestWork)
      const displayName = works.length === 1 ? works[0]!.name.trim() || name : name
      const totalPre = works.reduce((s, w) => s + parseAmount(w.amountPre), 0)
      const totalAft = works.reduce((s, w) => s + parseAmount(w.amountAft || w.amountPre), 0)
      const changes = works.filter((w) => Boolean(w.amountCha || w.amountVar))
      const starts = works.map((w) => w.startDate).filter(Boolean).sort()
      const latest = works[0]
      const locs = [...new Set(works.map((w) => w.location).filter(Boolean))]
      const location = locs[0] ?? ''
      const leadCode = works[0]?.consCode?.trim() || list[0]?.consCode?.trim() || ''
      return {
        // 표시명이 같아도 묶음 키·대표 공사코드가 다르면 다른 사업이다
        id: 'proj-' + name + '\0' + leadCode,
        name: displayName,
        periodLabel: shortYearDate(completionText(latest)),
        totalAmountLabel: formatAmount(totalAft),
        totalAmount: totalAft,
        workCount: list.length,
        changeCount: changes.length,
        location,
        supplyBlock: guessSupplyBlock(displayName, locs.join(' ')),
        amountPreLabel: formatAmount(totalPre),
        amountAftLabel: formatAmount(totalAft),
        startDate: starts[0] ?? '',
        doneDate: completionText(latest),
        descript: works.find((w) => w.descript)?.descript ?? '',
        works,
      }
    })
    .sort((a, b) => completionKey(b.works[0]!) - completionKey(a.works[0]!) || a.name.localeCompare(b.name, 'ko'))
}

export function workHasChange(work: WtlConsWork): boolean {
  return Boolean(work.amountCha?.trim() || work.amountVar?.trim())
}

/** 공사목록 날짜: 준공일(없으면 실준공일)만 */
export function workPeriodLabel(work: WtlConsWork): string {
  return shortYearDate(completionText(work))
}

/** 공사목록 표시명: 사업명과 동일한 구간을 제거. 2건 이상일 때만 쓴다 */
export function workListDisplayName(consName: string, projectName: string): string {
  const name = String(consName ?? '').trim()
  const proj = String(projectName ?? '').trim()
  if (!name || !proj) return name || '—'
  const stripped = name.replaceAll(proj, '').replace(/\s{2,}/g, ' ').replace(/\s+([()（）])/g, '$1').trim()
  return stripped || name
}

export function workAmountLabel(work: WtlConsWork): string {
  const n = parseAmount(work.amountAft || work.amountPre)
  return n > 0 ? formatAmount(n) : '—'
}
