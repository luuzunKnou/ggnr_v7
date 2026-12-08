/**
 * 하수행정 시안 메뉴·화면 정의 (목업 데이터, 저장 없음).
 * 건수·코드 분포·시설명·공사명은 의성 water_us DB(layer.swl_*)를 보고 맞춤.
 */
import {
  CONTRACTORS,
  PIPE_DIP,
  PIPE_MOP,
  PIPE_USE,
  PIPE_YEAR,
  PLANTS,
  PUMPS,
  REAL_CONS,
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

/* ───────── 관망조회 ───────── */

const pipeRows = gen(48, 101, (r) => {
  const e = emd(r)
  const use = wpick(r, PIPE_USE)
  const dip = wpick(r, PIPE_DIP)
  const year = wpick(r, PIPE_YEAR)
  const len = (int(r, 40, 620) / 10).toFixed(1)
  const slope = (int(r, -8, 120) / 10).toFixed(1)
  const state = Number(slope) < 0 ? '역경사' : r() < 0.08 ? '점검필요' : '정상'
  return [pipeId(r), use, `D${dip}`, wpick(r, PIPE_MOP), `${len}m`, year, e, state]
})

const manholeRows = gen(40, 102, (r) => {
  const e = emd(r)
  const top = int(r, 4000, 19500) / 100
  const depth = int(r, 90, 420) / 100
  return [
    manhId(r),
    wpick(r, [['1호', 6416], ['2호', 135], ['소형(조립식)', 1675], ['특수', 444], ['4호', 184]] as const),
    wpick(r, [['오수', 6], ['우수', 4], ['합류', 1], ['차집', 1]] as const),
    top.toFixed(2),
    (top - depth).toFixed(2),
    `${depth.toFixed(2)}m`,
    e,
    r() < 0.07 ? '파손' : r() < 0.1 ? '침하' : '양호',
  ]
})

const NET_FAC_KINDS = [
  ['물받이', 10217],
  ['연결관', 3100],
  ['측구', 1900],
  ['토구', 310],
  ['역사이펀', 18],
  ['환기구', 62],
  ['우수토실', 24],
] as const

const netFacRows = gen(40, 103, (r) => {
  const kind = wpick(r, NET_FAC_KINDS)
  const prefix = { 물받이: 'SPOT', 연결관: 'CONN', 측구: 'SIDE', 토구: 'SPEW', 역사이펀: 'RSPH', 환기구: 'VENT', 우수토실: 'CLAY' }[kind]
  return [
    `${prefix}_${pad(int(r, 1000, 12000), 10)}`,
    kind,
    kind === '물받이' ? pick(r, ['오수받이', '빗물받이']) : kind === '토구' ? pick(r, ['우수토구', '방류토구']) : '-',
    kind === '연결관' || kind === '측구' ? `${int(r, 3, 40)}m` : `${pick(r, [300, 400, 500, 600])}mm`,
    jibun(r),
    wpick(r, PIPE_YEAR),
    r() < 0.08 ? '불량' : '정상',
  ]
})

const districtRows = PLANTS.map((p, i) => {
  const r = rng(200 + i)
  const area = (p.area / 10).toFixed(1)
  const pop = int(r, Math.round(p.cap * 1.2), Math.round(p.cap * 2.4))
  const rate = int(r, 62, 98)
  return [`${p.emd.replace(/[읍면]$/, '')} 처리분구`, p.name, `${area}ha`, `${(int(r, 30, 900) / 10).toFixed(1)}km`, num(pop), `${rate}%`, rate < 75 ? '보통' : '양호']
})

const profileRows = gen(24, 104, (r) => {
  const up = manhId(r)
  const down = manhId(r)
  const len = int(r, 80, 560) / 10
  const slope = int(r, -6, 90) / 10
  const bd = int(r, 90, 320) / 100
  const ed = Math.max(0.6, bd + (slope / 1000) * len * -1 + int(r, -20, 40) / 100)
  return [
    up,
    down,
    `D${wpick(r, PIPE_DIP)}`,
    `${len.toFixed(1)}m`,
    `${slope.toFixed(1)}‰`,
    `${bd.toFixed(2)}m`,
    `${ed.toFixed(2)}m`,
    slope < 0 ? '역경사' : slope < 2 ? '주의' : '정상',
  ]
})

const agingRows = [
  ['의성읍 원당·중리 오수간선', '흄관(HP)', '1990(일괄)', '3.8km', '미상', '점검필요'],
  ['의성읍 후죽리 합류관', '콘크리트관', '1990(일괄)', '2.1km', '미상', '불량'],
  ['안계면 용기·교촌 오수관', '흄관(HP)', '2004', '4.4km', '21년', '점검필요'],
  ['단밀면 서제·위중 오수관', '흄관(HP)', '2004', '2.6km', '21년', '점검필요'],
  ['봉양면 도원리 우수관', '콘크리트관', '1900(일괄)', '1.9km', '미상', '보통'],
  ['다인면 용곡리 오수관', '염화비닐관(PVC)', '2006', '2.2km', '19년', '보통'],
  ['금성면 탑리리 합류관', '콘크리트관', '1990(일괄)', '1.4km', '미상', '불량'],
  ['의성읍 도동리 오수지선', '폴리에틸렌관(PE)', '2008', '5.7km', '17년', '양호'],
  ['구천면 내산·유산 압송관', '폴리에틸렌관(PE)', '2021', '3.3km', '4년', '양호'],
  ['안평면 박곡리 마을하수도', '이중벽PE관', '2025', '6.1km', '1년', '양호'],
]

const cadRows = [
  ['의성읍 하수관거정비 준공도(2008)', '의성읍', 'DWG', '2008-12', '반영'],
  ['안계·단밀 노후하수관로 개량 실시설계', '안계면·단밀면', 'DWG', '2025-06', '미반영'],
  ['안평·박곡 마을하수도 정비 준공도', '안평면', 'DWG', '2025-12', '미반영'],
  ['비안동부 하수처리장 준공도', '비안면', 'PDF', '2023-10', '반영'],
  ['구천면 농어촌마을하수도 준공도', '구천면', 'DWG', '2021-05', '반영'],
  ['춘산 옥정 하수처리장 준공도', '춘산면', 'PDF', '2021-04', '반영'],
  ['봉양 저지대 배수펌프 교체 설계도', '봉양면', 'DWG', '2025-04', '미반영'],
]

const exportRows = gen(10, 105, (r) => {
  const d = ymd(r, 2025, 2026)
  return [d, pick(r, ['오수관 전체', '의성읍 관로·맨홀', '배수설비 점', '처리분구 경계', '노후관 후보']), pick(r, ['SHP', '엑셀', 'DXF']), pick(r, ['하수도팀 권○○', '하수도팀 이○○', '설계용역사']), r() < 0.2 ? '검토' : '완료']
})

const NETWORK: SwlSection = {
  serEng: 'swlNetworkMap',
  label: '관망조회',
  screens: [
    {
      id: 'net-pipe',
      label: '하수관거 조회',
      blurb: '오수·우수·합류·차집관을 용도·관경·재질·설치연도로 조회합니다. 행을 누르면 상세와 상·하류 맨홀을 봅니다.',
      kpis: [
        { label: '관로', value: '14,760건', hint: '약 489km' },
        { label: '오수관', value: '244.5km', hint: '8,166건' },
        { label: '우수관', value: '131.6km', hint: '4,539건' },
        { label: '합류관', value: '20.8km', hint: '679건' },
      ],
      filters: ['오수관', '우수관', '합류관', '차집관', '압송관'],
      filterCol: 1,
      columns: ['관리번호', '용도', '관경', '재질', '연장', '설치연도', '읍면', '상태'],
      rows: pipeRows,
      actions: ['지도에서 보기', '엑셀', 'SHP 내보내기'],
      detail: (row) => {
        const r = rng(hash(row[0]))
        return [
          ['시점 맨홀', manhId(r)],
          ['종점 맨홀', manhId(r)],
          ['시점 심도', `${(int(r, 90, 300) / 100).toFixed(2)}m`],
          ['종점 심도', `${(int(r, 90, 320) / 100).toFixed(2)}m`],
          ['경사', `${(int(r, 2, 90) / 10).toFixed(1)}‰`],
          ['처리분구', `${row[6].replace(/[읍면]$/, '')} 처리분구`],
          ['관리기관', '의성군 환경사업소'],
        ]
      },
    },
    {
      id: 'net-manhole',
      label: '맨홀 조회',
      blurb: '맨홀 형태·용도·지반고·관저고·깊이를 봅니다. 파손·침하 맨홀은 유지관리로 넘깁니다.',
      kpis: [
        { label: '맨홀', value: '13,353개', hint: '1호 6,416' },
        { label: '불량 의심', value: '412개', hint: '파손·침하' },
        { label: '관저고 미입력', value: '3,829개', hint: '형태 미분류' },
      ],
      filters: ['오수', '우수', '합류', '차집'],
      filterCol: 2,
      columns: ['관리번호', '형태', '용도', '지반고', '관저고', '깊이', '읍면', '상태'],
      rows: manholeRows,
      actions: ['지도에서 보기', '점검 요청', '엑셀'],
    },
    {
      id: 'net-fac',
      label: '부속시설 조회',
      blurb: '물받이·연결관·측구·토구·역사이펀·환기구·우수토실을 한 목록에서 봅니다.',
      kpis: [
        { label: '물받이', value: '10,217개' },
        { label: '토구', value: '310개' },
        { label: '역사이펀', value: '18개' },
        { label: '우수토실', value: '24개' },
      ],
      filters: ['물받이', '연결관', '측구', '토구', '역사이펀', '환기구', '우수토실'],
      filterCol: 1,
      columns: ['관리번호', '종류', '구분', '규격', '위치', '설치연도', '상태'],
      rows: netFacRows,
      actions: ['지도에서 보기', '엑셀'],
    },
    {
      id: 'net-district',
      label: '처리분구 조회',
      blurb: '처리장별 처리분구 경계·면적·관로연장·처리인구·보급률을 봅니다.',
      columns: ['처리분구', '처리장', '면적', '관로연장', '처리인구', '보급률', '평가'],
      rows: districtRows,
      actions: ['경계 지도 표시', '엑셀'],
    },
    {
      id: 'net-profile',
      label: '종단면도 조회',
      blurb: '맨홀 사이 구간의 관저고·경사·심도를 종단면으로 봅니다. 역경사·완경사 구간을 표시합니다.',
      kpis: [
        { label: '역경사 구간', value: '137곳', hint: '경사 0‰ 미만' },
        { label: '완경사(2‰ 미만)', value: '584곳' },
      ],
      filters: ['역경사', '주의', '정상'],
      filterCol: 7,
      columns: ['상류 맨홀', '하류 맨홀', '관경', '연장', '경사', '시점 심도', '종점 심도', '판정'],
      rows: profileRows,
      actions: ['구간 그리기', '종단면 인쇄'],
    },
    {
      id: 'net-aging',
      label: '노후관 현황',
      blurb: '설치연도·재질·조사 결과로 노후관 후보를 봅니다. DB 설치연도 64%가 1900/1990 일괄값이라 연도 미상 구간은 CCTV 조사로 판정합니다.',
      kpis: [
        { label: '총 연장', value: '489km' },
        { label: '20년 이상', value: '41.2km', hint: '연도 확인분' },
        { label: '연도 미상', value: '64%', hint: '9,441건' },
      ],
      bars: [
        { label: '미상', value: 64, text: '9,441건' },
        { label: '2000년 이전', value: 3, text: '412건' },
        { label: '2001~2010', value: 10, text: '1,388건' },
        { label: '2011~2020', value: 9, text: '1,327건' },
        { label: '2021 이후', value: 14, text: '2,517건' },
      ],
      columns: ['구간', '재질', '설치', '연장', '경과', '판정'],
      rows: agingRows,
      actions: ['개량 후보 담기', '엑셀'],
    },
    {
      id: 'net-cad',
      label: '준공도면·CAD 조회',
      blurb: '공사별 준공도면·실시설계 CAD를 보고, 하수도대장(GIS) 반영 여부를 확인합니다.',
      filters: ['반영', '미반영'],
      filterCol: 4,
      columns: ['도면명', '지역', '형식', '작성', 'GIS 반영'],
      rows: cadRows,
      actions: ['도면 열기', '도면 올리기'],
    },
    {
      id: 'net-export',
      label: '자료 내보내기 이력',
      blurb: '관망 자료를 SHP·엑셀·DXF로 내보낸 요청과 승인 이력입니다.',
      columns: ['요청일', '대상', '형식', '요청자', '상태'],
      rows: exportRows,
      actions: ['내보내기 요청'],
    },
  ],
}

/* ───────── 처리시설 ───────── */

const plantRows = PLANTS.map((p, i) => {
  const r = rng(300 + i)
  const flow = Math.round(p.cap * (int(r, 55, 96) / 100))
  return [p.name, p.emd, `${num(p.cap)}㎥/일`, num(flow), `${Math.round((flow / p.cap) * 100)}%`, p.method, p.year, r() < 0.12 ? '점검필요' : '가동']
})

const pumpRows = PUMPS.map((name, i) => {
  const r = rng(400 + i)
  const e = name.startsWith('제오') || name.startsWith('탑리') ? '금성면' : name.startsWith('노연') || name.startsWith('이연') ? '단북면' : name.startsWith('속암') || name.startsWith('위중') ? '단밀면' : name.startsWith('위양') || name.startsWith('교촌') ? '안계면' : name.startsWith('내산') || name.startsWith('유산') || name.startsWith('유선') || name.startsWith('용사') ? '구천면' : name.startsWith('구미') || name.startsWith('화전') || name.startsWith('도원') ? '봉양면' : name.startsWith('용곡') ? '다인면' : '안평면'
  const kind = name.includes('배수') ? '배수펌프장' : name.includes('중계') ? '중계펌프장' : '맨홀펌프장'
  return [name, kind, e, `${int(r, 1, 3)}대`, `${int(r, 20, 900)}㎥/일`, pick(r, ['2023', '2026', '2021', '2008', '미상']), r() < 0.1 ? '고장' : '가동']
})

const qualityRows = gen(27, 501, (r, i) => {
  const p = PLANTS[i % PLANTS.length]
  const bod = (int(r, 8, 95) / 10).toFixed(1)
  const tn = (int(r, 30, 210) / 10).toFixed(1)
  const tp = (int(r, 5, 25) / 100).toFixed(2)
  const ss = (int(r, 10, 90) / 10).toFixed(1)
  const over = Number(bod) > 10 || Number(tn) > 20
  return [`2026-${pad(9 + Math.floor(i / 9), 2)}-${pad(int(r, 1, 28), 2)}`, p.name, bod, ss, tn, tp, over ? '초과' : '적합']
})

const sludgeRows = gen(12, 502, (r, i) => {
  const m = 12 - i
  return [`2026-${pad(m > 12 ? 12 : m, 2)}`, pick(r, ['의성공공하수처리시설', '봉양공공하수처리장', '안계공공하수처리장']), `${int(r, 80, 260)}톤`, `${int(r, 76, 83)}%`, pick(r, ['위탁 소각', '퇴비화', '위탁 매립']), '완료']
})

const powerRows = PLANTS.map((p, i) => {
  const r = rng(600 + i)
  const kwh = Math.round(p.cap * int(r, 9, 14) * 30 / 10)
  return [p.name, `${num(kwh)}kWh`, `${num(Math.round(kwh * 140))}원`, `${(kwh / (p.cap * 30) * 1).toFixed(2)}kWh/㎥`, r() < 0.3 ? '주의' : '정상']
})

const FACILITY: SwlSection = {
  serEng: 'swlFacility',
  label: '처리시설',
  screens: [
    {
      id: 'fac-plant',
      label: '하수처리장',
      blurb: '공공하수처리시설 9곳의 시설용량·유입량·가동률·처리방식입니다.',
      kpis: [
        { label: '처리장', value: '9곳', hint: 'DB swl_dran_ps' },
        { label: '총 시설용량', value: '17,920㎥/일' },
        { label: '평균 가동률', value: '78%' },
      ],
      columns: ['시설명', '읍면', '시설용량', '유입량(㎥/일)', '가동률', '처리방식', '준공', '상태'],
      rows: plantRows,
      actions: ['지도에서 보기', '운영일지', '엑셀'],
      detail: (row) => [
        ['관리기관', '의성군 환경사업소'],
        ['운영방식', row[0].includes('의성공공') ? '민간위탁' : '직영'],
        ['방류수역', pick(rng(hash(row[0])), ['남대천', '위천', '쌍계천', '미천'])],
        ['방류수 기준', 'BOD 10 · T-N 20 · T-P 0.5 (mg/L)'],
      ],
    },
    {
      id: 'fac-pump',
      label: '펌프장',
      blurb: '중계·맨홀·배수펌프장 162곳 가운데 이름이 등록된 곳을 보여 줍니다. 대수·용량·가동 상태를 봅니다.',
      kpis: [
        { label: '펌프장', value: '162곳', hint: '사용중 120' },
        { label: '이름 미등록', value: '29곳' },
        { label: '고장 신고', value: '2곳' },
      ],
      filters: ['중계펌프장', '맨홀펌프장', '배수펌프장'],
      filterCol: 1,
      columns: ['시설명', '종류', '읍면', '펌프', '일 처리량', '설치', '상태'],
      rows: pumpRows,
      actions: ['지도에서 보기', '엑셀'],
    },
    {
      id: 'fac-board',
      label: '운영 현황판',
      blurb: '처리장별 오늘 유입량과 가동률을 한 화면에 봅니다.',
      kpis: [
        { label: '오늘 유입량', value: '13,980㎥', hint: '전일 대비 +4%' },
        { label: '가동 시설', value: '8 / 9' },
        { label: '수질 초과', value: '1건', hint: '9월' },
      ],
      bars: PLANTS.map((p, i) => {
        const v = Number(plantRows[i][4].replace('%', ''))
        return { label: p.name.replace(/공공하수처리(시설|장)|하수처리장/, ''), value: v, text: `${v}%` }
      }),
      columns: ['시설명', '유입량(㎥/일)', '가동률', '상태'],
      rows: plantRows.map((x) => [x[0], x[3], x[4], x[7]]),
    },
    {
      id: 'fac-quality',
      label: '방류수질',
      blurb: '처리장별 방류수 BOD·SS·T-N·T-P 측정값을 기준과 비교합니다.',
      filters: ['적합', '초과'],
      filterCol: 6,
      columns: ['측정일', '처리장', 'BOD', 'SS', 'T-N', 'T-P', '판정'],
      rows: qualityRows,
      actions: ['측정값 입력', '엑셀'],
    },
    {
      id: 'fac-sludge',
      label: '슬러지 처리',
      blurb: '월별 슬러지 발생량·함수율·처리 방법입니다.',
      columns: ['월', '처리장', '발생량', '함수율', '처리방법', '상태'],
      rows: sludgeRows,
    },
    {
      id: 'fac-power',
      label: '전력 사용',
      blurb: '처리장별 월 전력 사용량과 처리수량당 전력 원단위입니다.',
      columns: ['처리장', '월 사용량', '요금', '원단위', '평가'],
      rows: powerRows,
    },
  ],
}

/* ───────── 설비관리 ───────── */

const EQUIP_KINDS = ['유입펌프', '송풍기', '스크린', '탈수기', '교반기', '반송펌프', '제어반(MCC)', '자외선소독기', '유량계', '수중펌프']

const equipRows = gen(42, 701, (r) => {
  const site = r() < 0.6 ? pick(r, PLANTS).name : pick(r, PUMPS)
  const kind = site.includes('펌프장') ? pick(r, ['수중펌프', '제어반(MCC)', '유량계']) : pick(r, EQUIP_KINDS)
  const year = int(r, 2004, 2026)
  const life = kind.includes('제어반') ? 15 : kind.includes('펌프') ? 10 : 12
  const left = life - (2026 - year)
  return [`EQ-${pad(int(r, 1, 999), 4)}`, kind, site, `${year}`, `${life}년`, left < 0 ? `${-left}년 초과` : `${left}년 남음`, left < 0 ? '초과' : r() < 0.1 ? '고장' : '정상']
})

const checkRows = gen(30, 702, (r) => {
  const d = ymd(r, 2026, 2026)
  return [d, pick(r, equipRows)[0], pick(r, EQUIP_KINDS), pick(r, ['월간점검', '분기점검', '절연저항', '진동측정', '윤활']), pick(r, ['환경사업소 박○○', '위탁업체 김○○']), r() < 0.12 ? '불량' : '양호']
})

const failRows = gen(18, 703, (r) => {
  const d = ymd(r, 2025, 2026)
  return [d, pick(r, PUMPS), pick(r, ['수중펌프 과부하', '레벨센서 오작동', '제어반 차단기 트립', '임펠러 이물질 걸림', '통신 두절']), pick(r, ['현장 복구', '부품 교체', '위탁업체 수리']), `${num(int(r, 2, 180) * 10000)}원`, r() < 0.2 ? '처리중' : '완료']
})

const EQUIPMENT: SwlSection = {
  serEng: 'swlEquipment',
  label: '설비관리',
  screens: [
    {
      id: 'eq-list',
      label: '설비 목록',
      blurb: '처리장·펌프장 안의 펌프·송풍기·스크린·탈수기·제어반 등 설비를 내용연수와 함께 봅니다.',
      kpis: [
        { label: '등록 설비', value: '1,284대' },
        { label: '내용연수 초과', value: '214대' },
        { label: '고장', value: '6대' },
      ],
      filters: ['정상', '초과', '고장'],
      filterCol: 6,
      columns: ['설비번호', '설비', '설치 시설', '설치연도', '내용연수', '잔여', '상태'],
      rows: equipRows,
      actions: ['설비 등록', '엑셀'],
    },
    {
      id: 'eq-check',
      label: '정기점검 이력',
      blurb: '설비별 월간·분기 점검과 측정값을 기록합니다.',
      filters: ['양호', '불량'],
      filterCol: 5,
      columns: ['점검일', '설비번호', '설비', '점검 항목', '점검자', '결과'],
      rows: checkRows,
      actions: ['점검 등록'],
    },
    {
      id: 'eq-fail',
      label: '고장·수리 이력',
      blurb: '펌프장 고장 신고와 수리 내용·비용입니다.',
      columns: ['발생일', '시설', '고장 내용', '조치', '비용', '상태'],
      rows: failRows,
      actions: ['고장 등록'],
    },
    {
      id: 'eq-plan',
      label: '교체 계획',
      blurb: '내용연수를 넘긴 설비를 연도별 교체 계획으로 묶습니다.',
      bars: [
        { label: '2026', value: 38, text: '38대 · 4.1억' },
        { label: '2027', value: 52, text: '52대 · 5.6억' },
        { label: '2028', value: 61, text: '61대 · 6.3억' },
        { label: '2029', value: 63, text: '63대 · 7.0억' },
      ],
      columns: ['설비번호', '설비', '설치 시설', '설치연도', '내용연수', '잔여', '상태'],
      rows: equipRows.filter((x) => x[6] === '초과'),
      actions: ['계획서 출력'],
    },
  ],
}

/* ───────── 인가·사용개시 (공사) ───────── */

const permitRows = REAL_CONS.filter((c) => /정비사업|설치공사|개량사업|이설공사/.test(c[1])).map((c, i) => {
  const r = rng(800 + i)
  const stage = pick(r, ['인가 신청', '인가 고시', '시공중', '준공', '사용개시 공고'])
  return [c[0], c[1], c[2], c[3], stage, stage === '사용개시 공고' ? '공고' : stage === '인가 고시' ? '고시' : stage === '준공' ? '준공' : '진행']
})

const useOpenRows = gen(12, 801, (r, i) => {
  const c = REAL_CONS[i % REAL_CONS.length]
  const d = addDays(c[4], int(r, 5, 40))
  return [`의성군 공고 제${2025 + (i > 6 ? 1 : 0)}-${int(r, 100, 1900)}호`, c[1].replace(/^2025년 /, ''), c[2], d, i < 3 ? '예정' : '공고']
})

const gisRows = REAL_CONS.slice(0, 12).map((c, i) => {
  const r = rng(820 + i)
  const st = i < 4 ? '미반영' : i < 6 ? '검토' : '반영'
  return [c[0], c[1].replace(/^2025년 /, ''), `${int(r, 1, 40) * 10}m`, `${int(r, 0, 12)}개`, st]
})

const CONS_PERMIT: SwlSection = {
  serEng: 'swlConsPermit',
  label: '인가·사용개시',
  screens: [
    {
      id: 'per-stage',
      label: '설치 인가 단계',
      blurb: '공공하수도 설치 인가 신청 → 고시 → 시공 → 준공 → 사용개시 공고 단계를 공사별로 봅니다(하수도법 11조·14조, 편람 4장).',
      steps: [
        { title: '인가 신청', desc: '설계도서·사업계획', state: 'done' },
        { title: '인가 고시', desc: '군보 고시', state: 'done' },
        { title: '시공', desc: '공사대장 연결', state: 'now' },
        { title: '준공', desc: '준공검사', state: 'wait' },
        { title: '사용개시 공고', desc: '공고·대장 반영', state: 'wait' },
      ],
      columns: ['공사번호', '공사명', '위치', '착공', '단계', '상태'],
      rows: permitRows,
      actions: ['인가 등록', '고시문 출력'],
    },
    {
      id: 'per-open',
      label: '사용개시 공고',
      blurb: '준공된 공공하수도의 사용개시 공고와 공고일을 관리합니다.',
      columns: ['공고번호', '사업명', '구역', '공고일', '상태'],
      rows: useOpenRows,
      actions: ['공고문 작성'],
    },
    {
      id: 'per-gis',
      label: '준공 GIS 반영',
      blurb: '준공된 관로·맨홀을 하수도대장(GIS)에 반영했는지 봅니다(편람 5장 6절).',
      filters: ['반영', '검토', '미반영'],
      filterCol: 4,
      columns: ['공사번호', '공사명', '관로', '맨홀', '대장 반영'],
      rows: gisRows,
      actions: ['반영 요청'],
    },
  ],
}

/* ───────── 배수설비 ───────── */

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

const DRAINAGE: SwlSection = {
  serEng: 'swlDrainage',
  label: '배수설비',
  screens: [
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
      id: 'dr-apply',
      label: '설치·변경 신고 접수',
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
      id: 'dr-inspect',
      label: '준공검사·필증',
      blurb: '시공이 끝난 배수설비를 현장 검사하고 준공필증을 발급합니다.',
      filters: ['적합', '부적합'],
      filterCol: 4,
      columns: ['접수번호', '설치 장소', '검사일', '검사자', '검사 결과', '필증'],
      rows: inspectRows,
      actions: ['검사 결과 입력', '필증 출력'],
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
      label: '배수설비 위치 찾기',
      blurb: '주소로 건물의 배수설비 번호·연결 맨홀·받이 위치를 찾습니다(상수 계량기위치와 같은 용도).',
      columns: ['도로명', '지번', '배수설비 번호', '연결관 길이', '연결 맨홀', '받이'],
      rows: findRows,
      actions: ['주소 검색', '위치도 출력'],
    },
    {
      id: 'dr-fee',
      label: '원인자부담금',
      blurb: '건축물 신·증축으로 오수가 늘어난 곳의 원인자부담금 부과·납부입니다(하수도법 61조).',
      filters: ['납부', '미납'],
      filterCol: 5,
      columns: ['부과번호', '장소', '사유', '오수 증가량', '부과액', '납부'],
      rows: feeRows,
      actions: ['부과 등록', '고지서 출력'],
    },
  ],
}

/* ───────── 유지관리 ───────── */

const dredgeRows = REAL_CONS.filter((c) => c[1].includes('준설')).map((c) => [
  c[0],
  c[1].replace(/^2025년 /, ''),
  c[2],
  c[3],
  c[4],
  c[6],
  c[5],
  '완료',
])

const dredgePlanRows = gen(16, 1001, (r) => {
  const e = emd(r)
  return [`${e} ${pick(r, ['오수간선', '우수관', '합류관', '측구'])}`, `${(int(r, 3, 40) / 10).toFixed(1)}km`, pick(r, ['2026-03', '2026-04', '2026-05', '2026-09', '2026-10']), `${int(r, 5, 60)}㎥`, pick(r, ['예정', '진행', '완료'])]
})

const cctvRows = gen(30, 1002, (r) => {
  const e = pick(r, ['안계면', '단밀면', '의성읍', '금성면'])
  const grade = wpick(r, [['A', 3], ['B', 4], ['C', 3], ['D', 2], ['E', 1]] as const)
  return [pipeId(r), e, `D${wpick(r, PIPE_DIP)}`, `${(int(r, 200, 600) / 10).toFixed(1)}m`, pick(r, ['균열', '이음부 이탈', '침입수', '토사 퇴적', '천공', '없음']), grade, grade === 'D' || grade === 'E' ? '불량' : grade === 'C' ? '보통' : '양호']
})

const manCheckRows = gen(30, 1003, (r) => [manhId(r), jibun(r), ymd(r, 2026, 2026), pick(r, ['뚜껑 소음', '뚜껑 파손', '사다리 부식', '침하', '악취', '이상 없음']), pick(r, ['하수도팀', '위탁업체']), wpick(r, [['양호', 7], ['불량', 2], ['긴급', 1]] as const)])

const obstacleRows = gen(14, 1004, (r) => [`지장-${pad(int(r, 1, 300), 3)}`, jibun(r), pick(r, ['도로 확장', '상수관 이설', '가스관 공사', '통신관로 매설', '교량 공사']), `D${wpick(r, PIPE_DIP)} ${int(r, 10, 120)}m`, pick(r, ['경북도 도로과', '한국가스공사', 'KT', '의성군 건설과']), pick(r, ['협의', '시공중', '완료'])])

const urgentRows = gen(22, 1005, (r) => {
  const d = ymd(r, 2025, 2026)
  return [d, jibun(r), pick(r, ['맨홀 역류', '관로 함몰', '도로 침하', '받이 막힘', '뚜껑 이탈']), pick(r, ['고압세척', '굴착 보수', '뚜껑 교체', '흡입 준설']), pick(r, CONTRACTORS), r() < 0.15 ? '처리중' : '완료']
})

const logRows = gen(20, 1006, (r) => [ymd(r, 2026, 2026), pick(r, ['관로 순찰', '펌프장 순회', '준설 감독', 'CCTV 입회', '민원 현장']), emd(r), pick(r, ['권○○ 외 2', '이○○ 외 1', '정○○']), pick(r, ['이상 없음', '받이 막힘 1곳 조치', '맨홀 뚜껑 교체 요청', '토사 퇴적 확인'])])

const MAINTENANCE: SwlSection = {
  serEng: 'swlMaintenance',
  label: '유지관리',
  screens: [
    {
      id: 'mt-dredge',
      label: '준설 이력',
      blurb: '하수관로·받이 준설 공사 이력입니다. 공사대장(swl_cons_as)의 준설 공사를 가져와 구간·준설량과 연결합니다.',
      kpis: [
        { label: '2025 준설 공사', value: `${dredgeRows.length}건` },
        { label: '준설 금액', value: '1.7억' },
        { label: '준설토 처리', value: '2건', hint: '야적장 폐기물 용역' },
      ],
      columns: ['공사번호', '공사명', '위치', '착공', '준공', '업체', '금액', '상태'],
      rows: dredgeRows,
      actions: ['준설 등록', '엑셀'],
    },
    {
      id: 'mt-dredge-plan',
      label: '정기 준설 계획',
      blurb: '구간별 정기 준설 주기와 올해 계획입니다(편람 p138).',
      filters: ['예정', '진행', '완료'],
      filterCol: 4,
      columns: ['구간', '연장', '계획월', '예상 준설량', '상태'],
      rows: dredgePlanRows,
      actions: ['계획 등록'],
    },
    {
      id: 'mt-cctv',
      label: 'CCTV 조사 결과',
      blurb: '관로 CCTV 조사 결함과 상태등급(A~E)입니다. 안계·단밀 노후관로 개량사업 조사분이 예시입니다.',
      kpis: [
        { label: '조사 연장', value: '18.4km' },
        { label: 'D·E 등급', value: '2.9km', hint: '개량 대상' },
      ],
      filters: ['A', 'B', 'C', 'D', 'E'],
      filterCol: 5,
      columns: ['관리번호', '읍면', '관경', '조사 연장', '주요 결함', '등급', '판정'],
      rows: cctvRows,
      actions: ['조사 결과 올리기', '영상 보기'],
    },
    {
      id: 'mt-manhole',
      label: '맨홀 점검',
      blurb: '맨홀 뚜껑·사다리·침하·악취 점검 기록입니다.',
      filters: ['양호', '불량', '긴급'],
      filterCol: 5,
      columns: ['맨홀', '위치', '점검일', '점검 내용', '점검', '결과'],
      rows: manCheckRows,
      actions: ['점검 등록'],
    },
    {
      id: 'mt-obstacle',
      label: '지장물 이설',
      blurb: '다른 공사로 하수관을 옮겨야 하는 지장물 협의와 이설 이력입니다(편람 p126).',
      columns: ['번호', '위치', '원인 공사', '대상 관로', '협의 기관', '상태'],
      rows: obstacleRows,
      actions: ['협의 등록'],
    },
    {
      id: 'mt-urgent',
      label: '긴급 보수',
      blurb: '역류·함몰·침하 같은 긴급 보수 접수와 조치입니다.',
      columns: ['발생일', '위치', '내용', '조치', '업체', '상태'],
      rows: urgentRows,
      actions: ['긴급 접수'],
    },
    {
      id: 'mt-log',
      label: '작업 일지',
      blurb: '하수도팀 일일 순찰·감독·현장 작업 일지입니다.',
      columns: ['일자', '작업', '지역', '작업자', '내용'],
      rows: logRows,
      actions: ['일지 작성'],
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
      label: '오접 분석',
      blurb: '배수설비 점검·불명수 결과로 우수·오수 오접 의심 건물을 모읍니다.',
      columns: ['장소', '오접 유형', '내용', '발견일', '상태'],
      rows: misconnRows,
      actions: ['현장조사 요청'],
    },
  ],
}

/* ───────── 민원관리 ───────── */

const CIV_TYPES = [
  ['역류·막힘', 30],
  ['악취', 22],
  ['맨홀 소음·파손', 16],
  ['도로 침하', 8],
  ['배수설비 문의', 12],
  ['침수', 7],
  ['기타', 5],
] as const

const civRows = gen(40, 1201, (r, i) => {
  const e = emd(r)
  const d = ymd(r, 2026, 2026)
  return [`하-2026-${pad(577 - i, 4)}`, wpick(r, CIV_TYPES), jibun(r, e), d, maskName(r), wpick(r, [['처리완료', 7], ['처리중', 2], ['접수', 1]] as const)]
})

const reclassRows = gen(20, 1202, (r, i) => [`하-2024-${pad(int(r, 1, 300), 4)}`, '기타', pick(r, ['화장실 물이 안 내려감', '하수구 냄새 심함', '맨홀 뚜껑 덜컹거림', '비만 오면 마당 침수', '정화조 폐쇄 문의']), pick(r, ['역류·막힘', '악취', '맨홀 소음·파손', '침수', '배수설비 문의']), i < 6 ? '검토' : '반영'])

const civResultRows = civRows.filter((x) => x[5] === '처리완료').slice(0, 20).map((x, i) => {
  const r = rng(1300 + i)
  return [x[0], x[1], pick(r, ['고압세척', '받이 준설', '뚜껑 교체', '현장 안내', '탈취기 설치', '도로 복구 요청']), addDays(x[3], int(r, 1, 6)), pick(r, ['문자 통보', '전화 통보']), '해결']
})

const COMPLAINT: SwlSection = {
  serEng: 'swlCivil',
  label: '민원관리',
  screens: [
    {
      id: 'cv-case',
      label: '하수 민원 접수·처리',
      blurb: '하수 민원을 유형별로 접수하고 처리 상태를 바꿉니다. DB 하수 민원 577건 가운데 70%가 기타라 유형을 다시 나눴습니다.',
      kpis: [
        { label: '올해 접수', value: '577건' },
        { label: '처리중', value: '38건' },
        { label: '평균 처리', value: '2.6일' },
      ],
      filters: ['역류·막힘', '악취', '맨홀 소음·파손', '도로 침하', '배수설비 문의', '침수'],
      filterCol: 1,
      columns: ['접수번호', '유형', '위치', '접수일', '민원인', '상태'],
      rows: civRows,
      actions: ['민원 접수', '지도에서 보기', '엑셀'],
      detail: (row) => {
        const r = rng(hash(row[0]))
        return [
          ['연락처', phone(r)],
          ['인근 맨홀', manhId(r)],
          ['인근 관로', pipeId(r)],
          ['담당', pick(r, ['하수도팀 권○○', '하수도팀 이○○'])],
        ]
      },
    },
    {
      id: 'cv-reclass',
      label: '유형 재분류',
      blurb: '기존 민원 가운데 유형이 기타인 건을 내용으로 다시 분류합니다.',
      filters: ['검토', '반영'],
      filterCol: 4,
      columns: ['접수번호', '기존 유형', '민원 내용', '제안 유형', '상태'],
      rows: reclassRows,
      actions: ['일괄 반영'],
    },
    {
      id: 'cv-result',
      label: '처리 결과',
      blurb: '처리 내용과 민원인 통보 기록입니다.',
      columns: ['접수번호', '유형', '조치', '완료일', '통보', '결과'],
      rows: civResultRows,
    },
    {
      id: 'cv-stat',
      label: '민원 통계',
      blurb: '유형별 민원 건수와 비율입니다.',
      bars: CIV_TYPES.map(([t, w]) => ({ label: t, value: w, text: `${Math.round(577 * (w / 100))}건 · ${w}%` })),
      columns: ['유형', '건수', '비율', '평균 처리일'],
      rows: CIV_TYPES.map(([t, w], i) => [t, `${Math.round(577 * (w / 100))}`, `${w}%`, `${(1.4 + i * 0.5).toFixed(1)}`]),
    },
  ],
}

/* ───────── 통계/보고서 ───────── */

const STATS: SwlSection = {
  serEng: 'swlStats',
  label: '통계/보고서',
  screens: [
    {
      id: 'st-asset',
      label: '시설물 현황',
      blurb: '하수도대장에 등록된 시설물 수량입니다(DB 실제 건수).',
      kpis: [
        { label: '관로', value: '489km', hint: '14,760건' },
        { label: '맨홀', value: '13,353개' },
        { label: '배수설비', value: '13,840건' },
      ],
      columns: ['시설', '수량', '단위', '비고'],
      rows: [
        ['하수관로', '488.6', 'km', '오수 244.5 · 우수 131.6 · 합류 20.8'],
        ['맨홀', '13,353', '개', '1호 6,416'],
        ['물받이', '10,217', '개', ''],
        ['배수설비', '13,840', '건', '건물 점'],
        ['펌프장', '162', '곳', '사용중 120'],
        ['하수처리장', '9', '곳', '시설용량 17,920㎥/일'],
        ['공사대장', '1,469', '건', '2019~2020 집중'],
      ],
      actions: ['엑셀', '인쇄'],
    },
    {
      id: 'st-digital',
      label: '하수도대장 전산화율',
      blurb: '하수도법 시행규칙 69조와 관리업무 대행지침(2026.2) 평가 지표인 하수도대장 전산화 실행률입니다.',
      kpis: [
        { label: '전산화율', value: '86%', hint: '속성 필수항목 기준' },
        { label: '설치연도 미상', value: '64%', hint: '보완 필요' },
      ],
      bars: [
        { label: '관로 위치', value: 100, text: '100%' },
        { label: '관경·재질', value: 94, text: '94%' },
        { label: '설치연도', value: 36, text: '36%' },
        { label: '관저고', value: 71, text: '71%' },
        { label: '맨홀 형태', value: 71, text: '71%' },
        { label: '배수설비', value: 100, text: '100%' },
      ],
      columns: ['항목', '입력', '전체', '비율'],
      rows: [
        ['관로 설치연도', '5,319', '14,760', '36%'],
        ['관로 관경', '13,967', '14,760', '95%'],
        ['맨홀 관저고', '9,524', '13,353', '71%'],
        ['펌프장 이름', '133', '162', '82%'],
        ['처리장 이름', '7', '9', '78%'],
      ],
      actions: ['보완 목록 내보내기'],
    },
    {
      id: 'st-cons',
      label: '공사 통계',
      blurb: '연도별 하수 공사 건수입니다(공사대장 swl_cons_as).',
      bars: [
        { label: '2018', value: 55, text: '55건' },
        { label: '2019', value: 110, text: '110건' },
        { label: '2020', value: 126, text: '126건' },
        { label: '2021', value: 48, text: '48건' },
        { label: '2022', value: 40, text: '40건' },
        { label: '2023', value: 14, text: '14건' },
        { label: '2024', value: 36, text: '36건' },
        { label: '2025', value: 32, text: '32건' },
      ],
      columns: ['연도', '건수', '비고'],
      rows: [
        ['2025', '32', '안평·박곡 마을하수도'],
        ['2024', '36', ''],
        ['2023', '14', '비안동부 처리장'],
        ['2022', '40', ''],
        ['2021', '48', '구천 마을하수도'],
        ['2020', '126', ''],
        ['2019', '110', ''],
        ['착공일 없음', '699', '대장 보완 필요'],
      ],
    },
    {
      id: 'st-legal',
      label: '법정 통계 양식',
      blurb: '환경부 하수도 통계 조사 양식으로 값을 모아 출력합니다.',
      columns: ['양식', '기준일', '상태'],
      rows: [
        ['하수도 보급 현황', '2025-12-31', '작성'],
        ['하수관로 현황(용도·관경별)', '2025-12-31', '작성'],
        ['공공하수처리시설 운영 현황', '2025-12-31', '검토'],
        ['배수설비 설치 현황', '2025-12-31', '대기'],
        ['하수도 사용료 현황', '2025-12-31', '대기'],
      ],
      actions: ['양식 출력', 'HWP 내려받기'],
    },
    {
      id: 'st-national',
      label: '국가 하수도정보시스템 내보내기',
      blurb: '하수도 데이터 표준(설치사업 업무지침 2025.10)에 맞춰 국가 하수도정보시스템으로 보낼 파일을 만듭니다.',
      steps: [
        { title: '대상 선택', desc: '관로·맨홀·처리시설', state: 'done' },
        { title: '표준 코드 변환', desc: 'SBA·MOP·SOM 코드', state: 'now' },
        { title: '검증', desc: '필수항목 누락 확인', state: 'wait' },
        { title: '파일 생성', desc: 'SHP·CSV', state: 'wait' },
      ],
      columns: ['대상', '건수', '누락', '상태'],
      rows: [
        ['하수관로', '14,760', '9,441(설치연도)', '검토'],
        ['맨홀', '13,353', '3,829(형태)', '검토'],
        ['처리시설', '9', '2(이름)', '대기'],
        ['펌프장', '162', '29(이름)', '대기'],
      ],
      actions: ['변환 실행'],
    },
  ],
}

/* ───────── 업무편람 ───────── */

const HANDBOOK: SwlSection = {
  serEng: 'swlHandbook',
  label: '업무편람',
  screens: [
    {
      id: 'hb-book',
      label: '하수도 업무편람',
      blurb: '서울시 2025 하수도 업무편람(249쪽) 가운데 시스템 업무와 이어지는 장입니다.',
      columns: ['장', '내용', '쪽', '연결 메뉴'],
      rows: [
        ['4장', '공공하수도 설치·인가·사용개시 공고', 'p60~', '인가·사용개시'],
        ['5장 6절', '하수도 GIS 갱신', 'p112~', '준공 GIS 반영'],
        ['6장', '지장물 이설', 'p126', '유지관리'],
        ['6장', '배수설비 설치·준공·점검', 'p133~137', '배수설비'],
        ['6장', '하수관로 준설', 'p138', '유지관리'],
      ],
      actions: ['원문 열기'],
    },
    {
      id: 'hb-law',
      label: '법령·지침',
      blurb: '하수도 업무 근거 법령과 지침입니다.',
      columns: ['법령·지침', '조항', '내용'],
      rows: [
        ['하수도법', '11조', '공공하수도 설치 인가'],
        ['하수도법', '14조', '사용개시 공고'],
        ['하수도법', '27조', '배수설비 설치 의무'],
        ['하수도법', '61조', '원인자부담금'],
        ['하수도법 시행규칙', '69조', '공공하수도 관리대장·전산화'],
        ['관리업무 대행지침', '2026.2', '하수도대장 전산화 실행률 평가'],
        ['설치사업 업무지침', '2025.10', '하수도 데이터 표준화'],
      ],
    },
    {
      id: 'hb-form',
      label: '서식',
      blurb: '자주 쓰는 신고서·검사서 서식입니다.',
      columns: ['서식', '근거', '형식'],
      rows: [
        ['배수설비 설치(변경) 신고서', '시행규칙 별지', 'HWP'],
        ['배수설비 준공검사 신청서', '조례 서식', 'HWP'],
        ['배수설비 준공필증', '조례 서식', 'HWP'],
        ['원인자부담금 부과 고지서', '조례 서식', 'HWP'],
        ['사용개시 공고문', '하수도법 14조', 'HWP'],
      ],
      actions: ['내려받기'],
    },
    {
      id: 'hb-guide',
      label: '시스템 사용 안내',
      blurb: '하수행정 메뉴별로 어떤 업무를 하는지 정리했습니다.',
      columns: ['메뉴', '하는 일'],
      rows: [
        ['관망조회', '관로·맨홀·부속시설 조회, 종단면, 노후관, 준공도면'],
        ['처리시설', '처리장·펌프장 운영, 방류수질, 슬러지, 전력'],
        ['설비관리', '설비 대장, 점검, 고장, 교체 계획'],
        ['인가·사용개시', '설치 인가 단계, 사용개시 공고, GIS 반영'],
        ['배수설비', '대장, 신고 접수, 준공검사, 폐쇄, 점검, 위치 찾기, 원인자부담금'],
        ['유지관리', '준설, CCTV, 맨홀 점검, 지장물, 긴급 보수, 일지'],
        ['공간분석', '상·하류 추적, 침수, 공사 영향, 위상 검사, 오접'],
        ['민원관리', '하수 민원 접수·처리, 재분류, 통계'],
        ['통계/보고서', '시설물 현황, 전산화율, 공사 통계, 법정 양식, 국가시스템'],
      ],
    },
  ],
}

/** 처리장·펌프장 목록은 상수 시설관리 화면(처리시설 메뉴)이 맡고, 운영 화면만 남김 */
const PLANT_OPS: SwlSection = {
  serEng: 'swlPlantOps',
  label: '처리시설 운영',
  screens: FACILITY.screens.filter((s) => s.label !== '하수처리장' && s.label !== '펌프장'),
}

/** 배수설비 대장 목록은 상수 시설관리 화면(배수설비 메뉴)이 맡고, 신고·준공·폐쇄·점검 업무만 남김 */
const DRAINAGE_WORK: SwlSection = {
  serEng: 'swlDrainageWork',
  label: '배수설비 업무',
  screens: DRAINAGE.screens.filter((s) => s.label !== '배수설비 대장'),
}

/** 관망조회(NETWORK)는 상수 관망조회 화면을 하수 레이어로 쓴다 */
void NETWORK

export const SWL_SECTIONS: SwlSection[] = [
  PLANT_OPS,
  EQUIPMENT,
  CONS_PERMIT,
  DRAINAGE_WORK,
  MAINTENANCE,
  SPATIAL,
  COMPLAINT,
  STATS,
  HANDBOOK,
]

export const SWL_MOCK_SER_ENGS = SWL_SECTIONS.map((s) => s.serEng)

export function swlSectionBySerEng(serEng: string): SwlSection | null {
  return SWL_SECTIONS.find((s) => s.serEng === serEng) ?? null
}

