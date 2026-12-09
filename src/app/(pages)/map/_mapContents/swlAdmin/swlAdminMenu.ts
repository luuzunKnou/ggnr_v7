/**
 * 하수행정 시안 — 상수에 전용 화면이 없는 메뉴(배수설비 = 상수 급수공사 자리, 원인자부담금)와
 * 공간분석 예시 탭의 목업 화면 정의. 저장 없음. 건수·코드 분포는 의성 water_us DB(layer.swl_*)를 보고 맞춤.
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
  num,
  pad,
  phone,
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

/* ───────── 배수설비 (상수 급수공사 자리) ───────── */

const BSSB_EMD: readonly (readonly [string, number])[] = [
  ['의성읍', 2767],
  ['안계면', 1944],
  ['금성면', 1779],
  ['봉양면', 1515],
  ['다인면', 1486],
  ['사곡면', 892],
  ['단촌면', 512],
  ['점곡면', 484],
  ['옥산면', 482],
  ['구천면', 478],
  ['단밀면', 348],
  ['춘산면', 342],
  ['단북면', 298],
  ['비안면', 294],
  ['가음면', 219],
]

const bssbRows = gen(46, 901, (r) => {
  const e = wpick(r, BSSB_EMD)
  const st = wpick(r, [['준공', 70], ['미준공', 8], ['미신고', 6], ['폐쇄', 3], ['점검필요', 6]] as const)
  return [pad(int(r, 1, 13840), 5), jibun(r, e), road(r, e), maskName(r), pick(r, ['단독주택', '근린생활', '공동주택', '공장', '창고']), wpick(r, [['분류식', 7], ['합류식', 2], ['정화조 경유', 3]] as const), st]
})

const applyRows = gen(26, 902, (r, i) => {
  const e = wpick(r, BSSB_EMD)
  const d = ymd(r, 2026, 2026)
  return [`배-2026-${pad(140 - i, 4)}`, pick(r, ['신규 설치', '변경', '폐쇄']), maskName(r), jibun(r, e), d, pick(r, ['○○설비', '△△종합건설', '본인 시공', '□□환경']), pick(r, ['접수', '검토', '보완', '처리완료'])]
})

const inspectRows = gen(20, 903, (r, i) => {
  const d = ymd(r, 2026, 2026)
  const ok = r() > 0.15
  return [`배-2026-${pad(120 - i, 4)}`, jibun(r), d, pick(r, ['하수도팀 권○○', '하수도팀 정○○']), ok ? '적합' : '부적합', ok ? '발급' : '보완']
})

const closeRows = gen(12, 904, (r, i) => {
  return [`폐-2026-${pad(30 - i, 3)}`, jibun(r), maskName(r), pick(r, ['건물 철거', '정화조 폐쇄 후 직결', '건물 멸실']), ymd(r, 2026, 2026), pick(r, ['접수', '처리완료'])]
})

const yearCheckRows = gen(30, 905, (r) => {
  const e = wpick(r, BSSB_EMD)
  return [jibun(r, e), pick(r, ['단독주택', '근린생활', '공장', '공동주택']), ymd(r, 2026, 2026), pick(r, ['오접 없음', '빗물 유입', '받이 막힘', '뚜껑 파손']), wpick(r, [['양호', 8], ['불량', 1], ['오접', 1]] as const)]
})

const findRows = gen(20, 906, (r) => {
  const e = wpick(r, BSSB_EMD)
  return [road(r, e), jibun(r, e), pad(int(r, 1, 13840), 5), `${int(r, 3, 40)}m`, manhId(r), pick(r, ['오수받이 1', '오수받이 2', '오수받이 1 · 빗물받이 1'])]
})

const feeRows = gen(18, 907, (r, i) => {
  const amt = int(r, 30, 900) * 10000
  const paid = r() < 0.75
  return [`원-2026-${pad(60 - i, 3)}`, jibun(r), pick(r, ['근린생활 신축', '공장 증축', '다가구 신축', '숙박시설']), `${int(r, 3, 80)}㎥/일`, `${num(amt)}원`, paid ? '납부' : '미납']
})

const surveyRows = gen(18, 908, (r, i) => {
  const e = wpick(r, BSSB_EMD)
  return [`배-2026-${pad(140 - i, 4)}`, jibun(r, e), ymd(r, 2026, 2026), manhId(r), r() < 0.6 ? manhId(r) : '-', wpick(r, [['분류식', 7], ['합류식', 2], ['정화조 경유', 3]] as const), pick(r, ['현장조사', '검토', '완료'])]
})

const workRows = gen(16, 909, (r, i) => {
  const e = wpick(r, BSSB_EMD)
  const d = ymd(r, 2026, 2026)
  return [`배-2026-${pad(130 - i, 4)}`, jibun(r, e), pick(r, ['○○설비', '△△종합건설', '본인 시공', '□□환경']), d, addDays(d, int(r, 3, 20)), pick(r, ['시공중', '완료', '보완'])]
})

/* ───────── 원인자부담금 ───────── */

const USE_UNIT: readonly (readonly [string, number])[] = [
  ['단독주택', 0.012],
  ['공동주택', 0.015],
  ['근린생활시설', 0.015],
  ['숙박시설', 0.025],
  ['공장', 0.01],
  ['일반음식점', 0.06],
]
const UNIT_PRICE = 1_520_000

const targetRows = gen(22, 1301, (r) => {
  const e = wpick(r, BSSB_EMD)
  const inArea = r() < 0.8
  return [jibun(r, e), pick(r, USE_UNIT.map((u) => u[0])), pick(r, ['신축', '증축', '용도변경']), inArea ? `${e.replace(/[읍면]$/, '')} 처리구역` : '처리구역 밖', ymd(r, 2026, 2026), inArea ? pick(r, ['대상', '대상', '검토']) : '비대상']
})

const calcRows = gen(18, 1302, (r, i) => {
  const [use, unit] = pick(r, USE_UNIT)
  const area = int(r, 80, 2400)
  const q = area * unit
  return [`원-2026-${pad(60 - i, 3)}`, use, `${num(area)}㎡`, `${(unit * 1000).toFixed(0)}L/㎡·일`, `${q.toFixed(1)}㎥/일`, `${num(UNIT_PRICE)}원/㎥`, `${num(Math.round((q * UNIT_PRICE) / 10) * 10)}원`]
})

const payRows = gen(24, 1303, (r, i) => {
  const amt = int(r, 30, 900) * 10000
  const due = ymd(r, 2026, 2026)
  const st = wpick(r, [['납부', 7], ['미납', 2], ['분납', 1]] as const)
  return [`원-2026-${pad(60 - i, 3)}`, maskName(r), `${num(amt)}원`, due, st === '미납' ? '-' : addDays(due, -int(r, 0, 20)), st]
})

const reduceRows = gen(10, 1304, (r, i) => [`감-2026-${pad(20 - i, 3)}`, jibun(r), pick(r, ['감면', '반환']), pick(r, ['공공시설', '재건축(기존 오수량 공제)', '사업 취소', '중복 부과']), `${num(int(r, 10, 300) * 10000)}원`, pick(r, ['검토', '처리완료'])])

const chargeYearRows = [
  ['2022', '41건', '3.1억', '2.9억', '94%'],
  ['2023', '38건', '2.8억', '2.6억', '93%'],
  ['2024', '45건', '3.6억', '3.3억', '92%'],
  ['2025', '52건', '4.2억', '3.7억', '88%'],
  ['2026', '29건', '2.3억', '1.8억', '78%'],
]

const CHARGE: SwlSection = {
  serEng: 'swlCharge',
  label: '원인자부담금',
  screens: [
    {
      id: 'ch-target',
      label: '부과 대상',
      blurb: '건축 허가·용도 변경 건물 중 오수 처리구역 안에 있는 건물을 부과 대상으로 고릅니다(하수도법 61조). 처리구역 밖은 비대상입니다.',
      filters: ['대상', '검토', '비대상'],
      filterCol: 5,
      columns: ['지번', '용도', '구분', '처리구역', '허가일', '판정'],
      rows: targetRows,
      actions: ['건축허가 불러오기', '지도에서 보기'],
    },
    {
      id: 'ch-calc',
      label: '오수 발생량 산정',
      blurb: '건물 용도·연면적과 단위 오수량으로 늘어난 오수량을 계산하고, 단위 단가를 곱해 부담금을 냅니다(단가·단위 오수량은 예시 값).',
      columns: ['부과번호', '용도', '연면적', '단위 오수량', '오수 발생량', '단가', '산정액'],
      rows: calcRows,
      actions: ['산정', '산정서 출력'],
    },
    {
      id: 'ch-levy',
      label: '부과·고지',
      blurb: '산정한 부담금을 부과하고 고지서를 냅니다.',
      filters: ['납부', '미납'],
      filterCol: 5,
      columns: ['부과번호', '장소', '사유', '오수 증가량', '부과액', '납부'],
      rows: feeRows,
      actions: ['부과 등록', '고지서 출력'],
    },
    {
      id: 'ch-pay',
      label: '납부·체납',
      blurb: '납부 확인과 체납 독촉입니다. 분납은 회차별로 남깁니다.',
      filters: ['납부', '미납', '분납'],
      filterCol: 5,
      columns: ['부과번호', '납부자', '부과액', '납기', '납부일', '상태'],
      rows: payRows,
      actions: ['납부 확인', '독촉장 출력'],
    },
    {
      id: 'ch-reduce',
      label: '감면·반환',
      blurb: '공공시설 감면, 재건축 때 기존 오수량 공제, 사업 취소에 따른 반환을 처리합니다.',
      columns: ['번호', '장소', '구분', '사유', '금액', '상태'],
      rows: reduceRows,
      actions: ['신청 등록'],
    },
    {
      id: 'ch-ledger',
      label: '부담금 대장·통계',
      blurb: '연도별 부과·징수 현황입니다.',
      kpis: [
        { label: '올해 부과', value: '29건', hint: '2.3억' },
        { label: '징수율', value: '78%', hint: '미납 6건' },
        { label: '5년 누계', value: '16.0억' },
      ],
      columns: ['연도', '부과 건수', '부과액', '징수액', '징수율'],
      rows: chargeYearRows,
      actions: ['엑셀'],
    },
  ],
}


const DRAINAGE: SwlSection = {
  serEng: 'swlDrainage',
  label: '배수설비',
  screens: [
    {
      id: 'dr-apply',
      label: '설치신고 접수',
      blurb: '배수설비 설치·변경·폐쇄 신고를 접수하고 검토합니다(하수도법 27조, 편람 p133).',
      steps: [
        { title: '신고 접수', desc: '신고서·평면도·시공자', state: 'done' },
        { title: '서류 검토', desc: '배제 방식·관경 확인', state: 'now' },
        { title: '시공', desc: '공공하수도 연결', state: 'wait' },
        { title: '준공검사', desc: '현장 확인', state: 'wait' },
        { title: '필증 발급', desc: '대장 반영', state: 'wait' },
      ],
      filters: ['접수', '검토', '보완', '처리완료'],
      filterCol: 6,
      columns: ['접수번호', '구분', '신고인', '설치 장소', '접수일', '시공자', '상태'],
      rows: applyRows,
      actions: ['신고 접수', '신고서 출력'],
      detail: (row) => {
        const r = rng(hash(row[0]))
        return [
          ['연락처', phone(r)],
          ['배수 면적', `${int(r, 60, 900)}㎡`],
          ['오수 발생량', `${(int(r, 5, 300) / 10).toFixed(1)}㎥/일`],
          ['연결 맨홀', manhId(r)],
          ['연결관 관경', `D${pick(r, [100, 150, 200])}`],
          ['처리 기한', addDays(row[4], 7)],
        ]
      },
    },
    {
      id: 'dr-survey',
      label: '현장조사',
      blurb: '신고된 건물을 현장에서 보고 오수를 어느 오수관(맨홀)에, 빗물을 어느 우수관에 붙일지 정합니다.',
      filters: ['현장조사', '검토', '완료'],
      filterCol: 6,
      columns: ['접수번호', '설치 장소', '조사일', '연결 오수맨홀', '연결 우수맨홀', '배제 방식', '상태'],
      rows: surveyRows,
      actions: ['조사 결과 입력', '조사표 출력'],
    },
    {
      id: 'dr-work',
      label: '시공 확인',
      blurb: '시공 중인 배수설비의 착공·완료와 공공하수도 연결 상태를 확인합니다.',
      filters: ['시공중', '완료', '보완'],
      filterCol: 5,
      columns: ['접수번호', '설치 장소', '시공자', '착공일', '완료일', '상태'],
      rows: workRows,
      actions: ['시공 사진 등록'],
    },
    {
      id: 'dr-inspect',
      label: '준공검사·사용개시',
      blurb: '시공이 끝난 배수설비를 현장 검사하고 준공필증을 발급한 뒤 사용을 시작합니다(상수 준공검사·급수개시와 같은 단계).',
      filters: ['적합', '부적합'],
      filterCol: 4,
      columns: ['접수번호', '설치 장소', '검사일', '검사자', '검사 결과', '필증'],
      rows: inspectRows,
      actions: ['검사 결과 입력', '필증 출력'],
    },
    {
      id: 'dr-ledger',
      label: '배수설비 대장',
      blurb: '건물별 배수설비 13,840건(DB swl_bssb_ps)의 위치·소유자·건물 용도·배제 방식·상태입니다. 신고·준공·폐쇄·점검 이력은 행마다 따로 쌓습니다.',
      kpis: [
        { label: '배수설비', value: '13,840건' },
        { label: '미준공', value: '1,107건', hint: '신고 후 준공검사 전' },
        { label: '미신고 추정', value: '830건', hint: '건축물대장 대조' },
      ],
      filters: ['준공', '미준공', '미신고', '폐쇄', '점검필요'],
      filterCol: 6,
      columns: ['번호', '지번', '도로명', '소유자', '건물 용도', '배제 방식', '상태'],
      rows: bssbRows,
      actions: ['지도에서 보기', '엑셀'],
      history: (row) => {
        const r = rng(hash(row[0]))
        const d = ymd(r, 2015, 2024)
        const out: [string, string][] = [
          [d, '설치 신고 접수'],
          [addDays(d, int(r, 20, 60)), '준공검사 적합 · 필증 발급'],
        ]
        if (row[6] === '폐쇄') out.push([ymd(r, 2025, 2026), '폐쇄 신고 처리'])
        else out.push([ymd(r, 2025, 2026), `연 1회 점검 · ${row[6] === '점검필요' ? '받이 막힘' : '양호'}`])
        return out
      },
    },
    {
      id: 'dr-close',
      label: '폐쇄 신고',
      blurb: '건물 철거·멸실·정화조 폐쇄로 배수설비를 폐쇄한 신고입니다. 대장은 지우지 않고 폐쇄 이력으로 남깁니다.',
      columns: ['접수번호', '장소', '신고인', '사유', '신고일', '상태'],
      rows: closeRows,
      actions: ['폐쇄 접수'],
    },
    {
      id: 'dr-check',
      label: '연 1회 점검',
      blurb: '배수설비 연 1회 점검 결과입니다. 빗물 유입·오접은 오접 조사로 넘깁니다(편람 p136).',
      filters: ['양호', '불량', '오접'],
      filterCol: 4,
      columns: ['장소', '건물 용도', '점검일', '점검 내용', '결과'],
      rows: yearCheckRows,
      actions: ['점검 등록', '점검표 출력'],
    },
    {
      id: 'dr-find',
      label: '배수설비 현황 조회',
      blurb: '주소로 건물의 배수설비 번호·연결 맨홀·받이 위치를 찾습니다(상수 급수 현황 조회와 같은 자리).',
      columns: ['도로명', '지번', '배수설비 번호', '연결관 길이', '연결 맨홀', '받이'],
      rows: findRows,
      actions: ['주소 검색', '위치도 출력'],
    },
  ],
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

export const SWL_SECTIONS: SwlSection[] = [DRAINAGE, CHARGE, SPATIAL]

/** 하수행정 메뉴 중 목업 화면(SwlAdminWorkspace)으로 여는 것 — 공간분석은 전용 셸이 예시 탭만 가져다 씀 */
export const SWL_MOCK_SER_ENGS = [DRAINAGE.serEng, CHARGE.serEng]

export function swlSectionBySerEng(serEng: string): SwlSection | null {
  return SWL_SECTIONS.find((s) => s.serEng === serEng) ?? null
}
