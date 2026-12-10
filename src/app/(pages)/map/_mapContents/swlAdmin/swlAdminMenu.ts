/**
 * 하수행정 시안 — 공간분석 예시 탭의 목업 화면 정의.
 * (배수설비는 목록 화면으로, 원인자부담금은 메뉴만 남김 #4154) 저장 없음. 건수·코드 분포는 의성 water_us DB(layer.swl_*)를 보고 맞춤.
 */
import {
  PIPE_DIP,
  addDays,
  emd,
  gen,
  int,
  jibun,
  manhId,
  maskName,
  pad,
  pick,
  pipeId,
  road,
  rng,
  wpick,
  ymd,
} from './swlAdminMock'

export type SwlStepState = 'done' | 'now' | 'wait'

export type SwlScreen = {
  id: string
  label: string
  blurb: string
  kpis?: { label: string; value: string; hint?: string }[]
  steps?: { title: string; desc: string; state: SwlStepState }[]
  bars?: { label: string; value: number; text: string }[]
  /** 필터 칩 값 — filterCol 열 값과 같으면 남김 */
  filters?: string[]
  filterCol?: number
  columns: string[]
  rows: string[][]
  actions?: string[]
  /** 상세 추가 항목 */
  detail?: (row: string[]) => [string, string][]
  /** 상세 처리 이력 */
  history?: (row: string[]) => [string, string][]
}

export type SwlSection = {
  serEng: string
  label: string
  screens: SwlScreen[]
}

const OK = new Set(['정상', '완료', '준공', '양호', '적합', '발급', '가동', '반영', '처리완료', '납부', '고시', '공고', '인수', '해결'])
const WARN = new Set(['접수', '처리중', '진행', '검토', '대기', '예정', '보통', '주의', '미반영', '보완', '현장조사', '시공중', '미납', '점검필요', '요청'])
const BAD = new Set(['불량', '긴급', '부적합', '고장', '미신고', '미준공', '역경사', '단절', '초과', '위험', '정지', '파손', '침하', '오접', '폐쇄'])

export type SwlTone = 'ok' | 'warn' | 'bad' | null

export function swlTone(text: string): SwlTone {
  if (OK.has(text)) return 'ok'
  if (WARN.has(text)) return 'warn'
  if (BAD.has(text)) return 'bad'
  return null
}

function hash(s: string): number {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619)
  return h >>> 0
}

/** 기본 처리 이력 — 행 내용으로 고정 생성 */
export function defaultHistory(row: string[]): [string, string][] {
  const r = rng(hash(row.join('|')))
  const start = ymd(r, 2025, 2026)
  const who = pick(r, ['하수도팀 권○○', '하수도팀 이○○', '환경사업소 박○○', '하수도팀 정○○'])
  return [
    [start, `등록 · ${who}`],
    [addDays(start, int(r, 1, 6)), '현장 확인 · 사진 3장 첨부'],
    [addDays(start, int(r, 7, 20)), '속성 수정 · 하수도대장 반영'],
  ]
}

export function defaultFiles(row: string[]): [string, string][] {
  const r = rng(hash(`f${row.join('|')}`))
  const key = row[0] ?? '자료'
  return [
    [`${key}_현장사진.zip`, `${int(r, 2, 18)}MB`],
    [`${key}_도면.pdf`, `${int(r, 1, 9)}MB`],
  ]
}

/* ───────── 공간분석 ───────── */

const traceRows = gen(14, 1101, (r, i) => {
  return [`${i + 1}`, i === 0 ? manhId(r) : i === 13 ? '의성공공하수처리시설' : pick(r, [manhId(r), pipeId(r)]), i === 13 ? '처리장' : i % 2 ? '관로' : '맨홀', i === 13 ? '-' : `D${wpick(r, PIPE_DIP)}`, `${(i * 0.21 + 0.1).toFixed(2)}km`]
})

const VIL_FOR_FLOOD = ['저지대', '시장 앞', '교차로', '하천변', '주거지']

const floodRows = gen(16, 1102, (r) => {
  const e = pick(r, ['안계면', '의성읍', '봉양면', '단밀면'])
  const ratio = int(r, 60, 180)
  return [`${e} ${pick(r, VIL_FOR_FLOOD)} 우수관`, `D${wpick(r, PIPE_DIP)}`, `${ratio}%`, `${int(r, 3, 60)}동`, ratio > 120 ? '위험' : ratio > 95 ? '주의' : '정상']
})

const affectRows = gen(24, 1103, (r) => {
  const e = pick(r, ['의성읍', '금성면'])
  return [road(r, e), jibun(r, e), pick(r, ['단독주택', '근린생활', '공동주택']), pad(int(r, 1, 13840), 5), maskName(r), pick(r, ['통보 대상', '통보 완료'])]
})

const topoRows = gen(24, 1104, (r) => {
  const t = wpick(r, [['단절', 4], ['역경사', 4], ['맨홀 연결 누락', 3], ['중복', 2], ['방향 오류', 2]] as const)
  return [t, t === '맨홀 연결 누락' ? manhId(r) : pipeId(r), pick(r, ['시점이 맨홀과 떨어짐', '관저고가 하류보다 낮음', '같은 위치에 관로 2개', '흐름 방향이 반대', '맨홀에 연결된 관 없음']), emd(r), r() < 0.3 ? '해결' : '검토']
})

const misconnRows = gen(16, 1105, (r) => [jibun(r), pick(r, ['우수→오수', '오수→우수']), pick(r, ['홈통 직결', '빗물받이 오수관 연결', '정화조 우수관 연결']), ymd(r, 2025, 2026), pick(r, ['오접', '현장조사', '해결'])])

const SPATIAL: SwlSection = {
  serEng: 'swlSpatialAnalysis',
  label: '공간분석',
  screens: [
    {
      id: 'sp-trace',
      label: '상·하류 추적',
      blurb: '맨홀이나 관로를 고르면 흐름 방향으로 처리장까지(하류) 또는 집수 구역(상류)을 따라갑니다. 역류 민원 원인 구간을 찾을 때 씁니다.',
      steps: [
        { title: '시작점 선택', desc: '맨홀·관로 클릭', state: 'done' },
        { title: '방향 선택', desc: '하류 / 상류', state: 'done' },
        { title: '추적', desc: '경로 14구간', state: 'now' },
        { title: '결과', desc: '영향 건물·연장', state: 'wait' },
      ],
      kpis: [
        { label: '추적 연장', value: '2.83km' },
        { label: '통과 맨홀', value: '7개' },
        { label: '상류 배수설비', value: '286건' },
      ],
      columns: ['순서', '시설', '구분', '관경', '누적 거리'],
      rows: traceRows,
      actions: ['시작점 고르기', '하류 추적', '상류 추적', '결과 출력'],
    },
    {
      id: 'sp-flood',
      label: '침수 우려 분석',
      blurb: '우수관 통수능 대비 설계 강우 유량 비율로 침수 우려 구간을 봅니다. 기존 침수 시뮬레이션 화면과 같은 기준입니다.',
      filters: ['위험', '주의', '정상'],
      filterCol: 4,
      columns: ['구간', '관경', '유량/통수능', '주변 건물', '판정'],
      rows: floodRows,
      actions: ['강우 조건 바꾸기', '지도 표시'],
    },
    {
      id: 'sp-affect',
      label: '공사 영향 건물',
      blurb: '관로 공사 구간을 그리면 그 상류 배수설비 건물을 뽑아 공사 안내 대상으로 만듭니다.',
      kpis: [
        { label: '영향 건물', value: '24동' },
        { label: '통보 완료', value: '9동' },
      ],
      columns: ['도로명', '지번', '용도', '배수설비', '소유자', '통보'],
      rows: affectRows,
      actions: ['구간 그리기', '안내문 출력', '문자 발송'],
    },
    {
      id: 'sp-topo',
      label: '관망 위상 검사',
      blurb: '관로 끊김·역경사·맨홀 연결 누락·중복·흐름 방향 오류를 찾아 정비 요청합니다.',
      kpis: [
        { label: '오류', value: '1,284건' },
        { label: '해결', value: '402건' },
      ],
      filters: ['단절', '역경사', '맨홀 연결 누락', '중복', '방향 오류'],
      filterCol: 0,
      columns: ['오류', '대상', '내용', '읍면', '상태'],
      rows: topoRows,
      actions: ['검사 실행', '정비 요청'],
    },
    {
      id: 'sp-misconn',
      label: '오접·불명수 분석',
      blurb: '배수설비 점검·불명수(빗물·지하수 유입) 결과로 우수·오수 오접 의심 건물을 모읍니다. 결과 정리는 상수 누수분석과 같은 자리입니다.',
      columns: ['장소', '오접 유형', '내용', '발견일', '상태'],
      rows: misconnRows,
      actions: ['현장조사 요청'],
    },
  ],
}

export const SWL_SECTIONS: SwlSection[] = [SPATIAL]


export function swlSectionBySerEng(serEng: string): SwlSection | null {
  return SWL_SECTIONS.find((s) => s.serEng === serEng) ?? null
}
