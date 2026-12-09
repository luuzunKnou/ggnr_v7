/**
 * 하수처리장·펌프장 내부시설 예시 (저장소 없음).
 * 시설 관리번호·이름으로 같은 값이 나오게 만들어, 같은 시설은 열 때마다 같은 설비가 보인다.
 */

export type SwlInnerHistory = { date: string; title: string; party: string }

export type SwlInnerEquip = {
  id: string
  /** 공정 (유입·침사·생물반응조 등) */
  process: string
  kind: string
  name: string
  form: string
  capacity: string
  maker: string
  installYear: string
  status: '가동' | '정지' | '점검'
  lastCheck: string
  maintenance: SwlInnerHistory[]
  inspection: SwlInnerHistory[]
  contracts: SwlInnerHistory[]
}

type Tpl = {
  process: string
  kind: string
  name: string
  count: [number, number]
  forms: string[]
  caps: string[]
  makers: string[]
  /** 이 확률보다 작으면 없음(작은 시설) */
  optional?: number
}

const PLANT_TPL: Tpl[] = [
  { process: '유입', kind: '유입펌프', name: '유입펌프', count: [2, 3], forms: ['수중 원심펌프', '횡축 원심펌프'], caps: ['3.2㎥/min × 15m', '5.5㎥/min × 18m', '1.8㎥/min × 12m'], makers: ['효성굿스프링스', '윌로펌프', '신신기계'] },
  { process: '유입', kind: '스크린', name: '자동 세목스크린', count: [1, 2], forms: ['회전식 드럼', '계단식'], caps: ['눈금 5mm', '눈금 3mm'], makers: ['한국수처리', '삼진정밀'] },
  { process: '침사', kind: '침사지', name: '포기식 침사지 제사기', count: [1, 1], forms: ['체인 버킷식'], caps: ['폭 1.2m', '폭 0.8m'], makers: ['대일환경', '한국수처리'] },
  { process: '생물반응조', kind: '송풍기', name: '송풍기', count: [2, 3], forms: ['터보 블로워', '루츠 블로워'], caps: ['30㎥/min × 6m', '18㎥/min × 5.5m', '50㎥/min × 7m'], makers: ['KTurbo', '한신', '뉴로스'] },
  { process: '생물반응조', kind: '교반기', name: '무산소조 교반기', count: [2, 4], forms: ['수중 교반기'], caps: ['3.7kW', '2.2kW'], makers: ['윌로펌프', '자일럼'] },
  { process: '생물반응조', kind: '반송펌프', name: '내부반송펌프', count: [1, 2], forms: ['수중 축류펌프'], caps: ['4.5㎥/min', '2.8㎥/min'], makers: ['효성굿스프링스', '자일럼'] },
  { process: '침전', kind: '슬러지 수집기', name: '이차침전지 슬러지 수집기', count: [1, 2], forms: ['원형 중심구동', '체인 플라이트'], caps: ['Φ12m', 'Φ16m', '폭 4m'], makers: ['대일환경', '삼진정밀'] },
  { process: '침전', kind: '반송펌프', name: '슬러지 반송펌프', count: [1, 2], forms: ['수중 원심펌프'], caps: ['1.5㎥/min × 10m', '2.4㎥/min × 12m'], makers: ['신신기계', '윌로펌프'] },
  { process: '소독', kind: '소독설비', name: '자외선 소독기', count: [1, 1], forms: ['개수로 UV'], caps: ['3,000㎥/일', '10,000㎥/일', '1,200㎥/일'], makers: ['한국UV', '트로이전'] },
  { process: '슬러지', kind: '탈수기', name: '슬러지 탈수기', count: [1, 1], forms: ['스크류 프레스', '원심 탈수기'], caps: ['15kg-DS/h', '40kg-DS/h'], makers: ['한국테크', '알파라발'], optional: 0.15 },
  { process: '슬러지', kind: '농축조', name: '중력식 농축조 수집기', count: [1, 1], forms: ['중심구동'], caps: ['Φ6m', 'Φ8m'], makers: ['대일환경'], optional: 0.3 },
  { process: '방류', kind: '유량계', name: '방류 유량계', count: [1, 1], forms: ['전자식', '초음파 개수로'], caps: ['DN300', 'DN200'], makers: ['엔버스', '그린텍'] },
  { process: '유입', kind: '유량계', name: '유입 유량계', count: [1, 1], forms: ['전자식'], caps: ['DN250', 'DN300'], makers: ['엔버스', '그린텍'] },
  { process: '계측', kind: '수질측정기', name: '방류수 수질 TMS', count: [1, 1], forms: ['자동측정(BOD·COD·SS·T-N·T-P)'], caps: ['5항목'], makers: ['코비', 'HORIBA'], optional: 0.2 },
  { process: '전기', kind: '수배전반', name: '수변전 설비', count: [1, 1], forms: ['큐비클형'], caps: ['22.9kV / 300kVA', '22.9kV / 150kVA', '22.9kV / 750kVA'], makers: ['LS일렉트릭', '현대일렉트릭'] },
  { process: '전기', kind: '제어반', name: 'MCC 제어반', count: [1, 2], forms: ['PLC 연동'], caps: ['24회로', '16회로'], makers: ['LS일렉트릭', '우진'] },
  { process: '전기', kind: '발전기', name: '비상 발전기', count: [1, 1], forms: ['디젤'], caps: ['200kW', '100kW', '400kW'], makers: ['두산', '커민스'], optional: 0.2 },
  { process: '부대', kind: '탈취설비', name: '탈취기', count: [1, 1], forms: ['바이오필터', '활성탄'], caps: ['80㎥/min', '40㎥/min'], makers: ['에코원', '한솔'], optional: 0.25 },
]

const PUMP_TPL: Tpl[] = [
  { process: '펌프', kind: '수중펌프', name: '오수 이송펌프', count: [2, 3], forms: ['수중 블레이드리스', '수중 원심펌프'], caps: ['0.8㎥/min × 12m', '1.5㎥/min × 18m', '0.4㎥/min × 10m'], makers: ['윌로펌프', '자일럼', '효성굿스프링스'] },
  { process: '유입', kind: '스크린', name: '바스켓 스크린', count: [1, 1], forms: ['인양식 바스켓'], caps: ['눈금 25mm', '눈금 15mm'], makers: ['한국수처리', '삼진정밀'] },
  { process: '계측', kind: '수위계', name: '초음파 수위계', count: [1, 1], forms: ['초음파식'], caps: ['측정 0~6m'], makers: ['엔버스', '그린텍'] },
  { process: '계측', kind: '유량계', name: '토출 유량계', count: [1, 1], forms: ['전자식'], caps: ['DN100', 'DN150'], makers: ['엔버스'], optional: 0.35 },
  { process: '전기', kind: '제어반', name: '펌프 제어반', count: [1, 1], forms: ['옥외 자립형'], caps: ['3상 380V'], makers: ['LS일렉트릭', '우진'] },
  { process: '통신', kind: '원격감시', name: 'RTU 원격감시', count: [1, 1], forms: ['LTE 무선'], caps: ['DI 16 / AI 4'], makers: ['씨에스텍', '한국SCADA'] },
  { process: '부대', kind: '탈취설비', name: '탈취기', count: [1, 1], forms: ['활성탄'], caps: ['10㎥/min'], makers: ['에코원'], optional: 0.6 },
  { process: '전기', kind: '발전기', name: '이동식 발전기 접속반', count: [1, 1], forms: ['접속반'], caps: ['50kW'], makers: ['두산'], optional: 0.6 },
]

function hash(s: string): number {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619)
  return h >>> 0
}

function rng(seed: number) {
  let a = seed || 1
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const pick = <T,>(r: () => number, arr: readonly T[]) => arr[Math.floor(r() * arr.length)]!
const int = (r: () => number, a: number, b: number) => a + Math.floor(r() * (b - a + 1))
const pad2 = (n: number) => String(n).padStart(2, '0')
const ymd = (r: () => number, y1: number, y2: number) =>
  `${int(r, y1, y2)}-${pad2(int(r, 1, 12))}-${pad2(int(r, 1, 28))}`

const MAINT = ['베어링 교체', '임펠러 교체', '메카니컬 씰 교체', '윤활유 교환', '모터 권선 보수', '체인 장력 조정', '센서 교정', '차단기 교체', '필터 교체', '도장 보수']
const INSPECT = ['월간 점검', '분기 점검', '절연저항 측정', '진동 측정', '정밀 안전점검', '법정 검사']
const CONTRACT = ['유지관리 위탁 계약', '부품 단가 계약', '정비 용역', '하자보수 보증']
const PARTY = ['환경사업소', '위탁운영사', '제작사 A/S', '전기안전공사']

/** 처리장·펌프장 내부시설 목록 (예시) */
export function swlPlantInnerEquipment(
  kind: 'plant' | 'pump',
  key: string,
  builtYear?: string | null
): SwlInnerEquip[] {
  const r = rng(hash(`${kind}:${key}`))
  const by = Number(String(builtYear ?? '').slice(0, 4))
  const baseYear = Number.isFinite(by) && by > 1970 && by <= 2026 ? by : int(r, 1998, 2016)
  const tpls = kind === 'plant' ? PLANT_TPL : PUMP_TPL
  const out: SwlInnerEquip[] = []
  for (const t of tpls) {
    if (t.optional && r() < t.optional) continue
    const n = int(r, t.count[0], t.count[1])
    for (let i = 1; i <= n; i++) {
      const install = Math.min(2026, baseYear + (r() < 0.45 ? int(r, 5, 18) : 0))
      const roll = r()
      const status: SwlInnerEquip['status'] = roll < 0.08 ? '정지' : roll < 0.18 ? '점검' : '가동'
      const maint = Array.from({ length: int(r, 1, 4) }, () => ({
        date: ymd(r, Math.max(install, 2019), 2026),
        title: pick(r, MAINT),
        party: pick(r, PARTY),
      })).sort((a, b) => b.date.localeCompare(a.date))
      const insp = Array.from({ length: int(r, 2, 5) }, () => ({
        date: ymd(r, 2024, 2026),
        title: `${pick(r, INSPECT)} · ${r() < 0.12 ? '불량' : '양호'}`,
        party: pick(r, PARTY),
      })).sort((a, b) => b.date.localeCompare(a.date))
      const cons = Array.from({ length: int(r, 0, 2) }, () => ({
        date: ymd(r, 2023, 2026),
        title: pick(r, CONTRACT),
        party: pick(r, ['(주)한길환경', '(주)청정이엔지', '대성기전', '제작사']),
      }))
      out.push({
        id: `${kind}-${key}-${out.length + 1}`,
        process: t.process,
        kind: t.kind,
        name: n > 1 ? `${t.name} #${i}` : t.name,
        form: pick(r, t.forms),
        capacity: pick(r, t.caps),
        maker: pick(r, t.makers),
        installYear: String(install),
        status,
        lastCheck: insp[0]?.date ?? ymd(r, 2025, 2026),
        maintenance: maint,
        inspection: insp,
        contracts: cons,
      })
    }
  }
  return out
}

/** 이 테이블이 내부시설 탭을 갖는지 */
export function swlInnerKindOfTable(tableName: string): 'plant' | 'pump' | null {
  const t = String(tableName ?? '').trim().toLowerCase()
  if (t === 'swl_dran_ps') return 'plant'
  if (t === 'swl_pump_ps') return 'pump'
  return null
}
