import { MOCK_ODOR_SENSORS_FROM_DB } from '@/service/odorSensorMock'
import { ODOR_DASHBOARD_UI_DEVICE_TOTAL } from '@/app/(pages)/(index)/odorPhV2/odorPhDashboardMock'
import { formatOdorFacilityId } from '@/app/(pages)/map/_mapContents/odorStationListV2/odorStationListRows'
import {
  ODOR_COMM_V2_DELAY_MINUTES,
  ODOR_COMM_V2_DISCONNECT_MINUTES,
} from './odorCommStatusConfig'

export type CommStatus = 'ok' | 'delayed' | 'disconnect'
export type CommKind = 'center' | 'utm' | 'gateway' | 'sensor'
export type CommFilter = 'all' | 'ok' | 'abnormal'

export const COMM_STATUS_LABEL: Record<CommStatus, string> = {
  ok: '정상',
  delayed: '지연',
  disconnect: '두절',
}

export type CommNode = {
  id: string
  kind: CommKind
  /** 노드 이름 — 측정지점은 설비 ID(관제 지점·경보 목록과 같은 GRM-001 형식) */
  label: string
  /** 노드 하단 보조 문구 — 측정지점은 지점명 */
  sub: string
  /** 측정지점 지점명 (툴팁·상세 패널에서 설비 ID와 함께 표시) */
  name?: string
  parentId: string | null
  /** 마지막 수신 시각 ISO */
  lastRecvAt: string
  collectRate: number
  /** 상세 패널 행 */
  rows: Array<[string, string]>
}

export type CommNodeView = CommNode & {
  status: CommStatus
  minutesSinceRecv: number
}

export type CommGraph = {
  nodes: CommNode[]
  judgedAt: string
}

export function minutesSince(iso: string, nowMs: number): number {
  const t = new Date(iso).getTime()
  if (Number.isNaN(t)) return Number.POSITIVE_INFINITY
  return Math.max(0, Math.floor((nowMs - t) / 60_000))
}

export function judgeStatus(minutes: number): CommStatus {
  if (minutes >= ODOR_COMM_V2_DISCONNECT_MINUTES) return 'disconnect'
  if (minutes >= ODOR_COMM_V2_DELAY_MINUTES) return 'delayed'
  return 'ok'
}

export function formatCommDateTime(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return '—'
  return new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Asia/Seoul',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).format(d)
}

export function formatCommClock(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return '—'
  return new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Asia/Seoul',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).format(d)
}

export const CENTER_ID = 'center'
export const UTM_ID = 'utm'

/** 실시간 통합현황과 같은 기준의 목업 센서 (앞 N개, 현재 19개) */
const COMM_SENSORS = MOCK_ODOR_SENSORS_FROM_DB.slice(0, ODOR_DASHBOARD_UI_DEVICE_TOTAL)

/** 순번(0부터) → 게이트웨이 번호 (1~5). 4·4·4·4·3 배치 */
const GW_SIZES = [4, 4, 4, 4, 3] as const
function gatewayNoOf(sensorKey: number): number {
  const idx = COMM_SENSORS.findIndex((s) => s.sensorKey === sensorKey)
  let acc = 0
  for (let i = 0; i < GW_SIZES.length; i++) {
    acc += GW_SIZES[i]
    if (idx < acc) return i + 1
  }
  return GW_SIZES.length
}

/** 목업: GW-4 구간만 LTE-M 지연, 일부 지점 지연·두절 */
const SENSOR_MINUTES_OVERRIDE: Record<number, number> = {
  13: 14,
  14: 16,
  15: 38,
  16: 44,
}

const GATEWAY_MINUTES: Record<number, number> = { 1: 1, 2: 2, 3: 1, 4: 13, 5: 2 }

function agoIso(nowMs: number, minutes: number): string {
  return new Date(nowMs - minutes * 60_000).toISOString()
}

/**
 * 목업 통신 계통: 통합관리센터 → VPN/방화벽 → Gateway → 측정지점.
 * 실 연동 시 이 함수만 API 응답 변환으로 교체한다.
 */
export function createCommGraph(nowMs: number = Date.now()): CommGraph {
  const nodes: CommNode[] = [
    {
      id: CENTER_ID,
      kind: 'center',
      label: 'TM/TC Master + DB서버',
      sub: 'Full TAG 수집·이중화',
      parentId: null,
      lastRecvAt: agoIso(nowMs, 1),
      collectRate: 99,
      rows: [
        ['위치', '통합관리센터(죽도 빗물펌프장 2층)'],
        ['구성', 'TM/TC Master, DB 서버(악취정보)'],
        ['수집', 'Full TAG · 10분 주기(1~30분 설정)'],
        ['이중화', 'Active-Standby'],
      ],
    },
    {
      id: UTM_ID,
      kind: 'utm',
      label: 'VPN / 방화벽(UTM)',
      sub: 'IPsec · 하수관망관리시스템 연계',
      parentId: CENTER_ID,
      lastRecvAt: agoIso(nowMs, 1),
      collectRate: 99,
      rows: [
        ['구성', 'F/W + IPS + VPN'],
        ['연계', '하수관망관리시스템(IPsec)'],
      ],
    },
  ]

  const gwNos = [1, 2, 3, 4, 5]
  for (const no of gwNos) {
    const mins = GATEWAY_MINUTES[no] ?? 1
    nodes.push({
      id: `gw-${no}`,
      kind: 'gateway',
      label: `GW-${no}`,
      sub: judgeStatus(mins) === 'ok' ? '정상' : 'LTE-M 지연',
      parentId: UTM_ID,
      lastRecvAt: agoIso(nowMs, mins),
      collectRate: judgeStatus(mins) === 'ok' ? 99 : 82,
      rows: [
        ['구분', 'LPWA 게이트웨이'],
        ['전송', '사설 LoRA(하향) → LTE-M(상향)'],
        ['수용 지점', `${COMM_SENSORS.filter((s) => gatewayNoOf(s.sensorKey) === no).length}개`],
      ],
    })
  }

  for (const s of COMM_SENSORS) {
    const gwNo = gatewayNoOf(s.sensorKey)
    const mins = SENSOR_MINUTES_OVERRIDE[s.sensorKey] ?? (s.sensorKey % 4) + 1
    const status = judgeStatus(mins)
    const facilityId = formatOdorFacilityId(s.agency, s.sensorNm, s.sensorKey)
    nodes.push({
      id: `ph-${s.sensorKey}`,
      kind: 'sensor',
      label: facilityId,
      sub: s.sensorKorNm,
      name: s.sensorKorNm,
      parentId: `gw-${gwNo}`,
      lastRecvAt: agoIso(nowMs, mins),
      collectRate: status === 'ok' ? 95 + (s.sensorKey % 5) : status === 'delayed' ? 78 : 0,
      rows: [
        ['구분', '현장 측정지점 (TM/TC SLAVE)'],
        ['설비 ID', facilityId],
        ['지점명', s.sensorKorNm],
        ['측정기', `${s.agency} ${s.sensorNm}`],
        ['상위 Gateway', `GW-${gwNo}`],
      ],
    })
  }

  return { nodes, judgedAt: new Date(nowMs).toISOString() }
}

export function buildCommViews(graph: CommGraph): CommNodeView[] {
  const nowMs = new Date(graph.judgedAt).getTime()
  return graph.nodes.map((n) => {
    const minutesSinceRecv = minutesSince(n.lastRecvAt, nowMs)
    return { ...n, minutesSinceRecv, status: judgeStatus(minutesSinceRecv) }
  })
}

/** 계통도 배치 */
export const TOPO = {
  /** 측정지점 노드 최대 폭 */
  nodeW: 92,
  minNodeW: 52,
  gwMaxW: 110,
  nodeH: 46,
  /** 측정지점 노드 높이 — 설비 ID·지점명 두 줄을 띄워 구분 */
  sensorH: 56,
  gap: 6,
  groupGap: 20,
  /** 세로 배선과 노드 사이 최소 여백 */
  lineClear: 12,
  /** VPN/방화벽 → Gateway 버스 y */
  gwBusY: 188,
  /** 직각 배선 코너 반경 (0이면 직각) */
  cornerR: 0,
  padX: 16,
  centerY: 36,
  utmY: 112,
  /** 위 단(짝수 번째 Gateway: GW-2, GW-4 …) */
  upperGwY: 216,
  upperPhY: 296,
  /** 아래 단(홀수 번째 Gateway: GW-1, GW-3, GW-5 …) */
  lowerGwY: 382,
  lowerPhY: 462,
  height: 560,
  centerW: 220,
  utmW: 220,
} as const

export type TopoPos = { x: number; y: number; w: number; h: number }

export type TopoLayout = {
  width: number
  /** 측정지점 노드 폭 (자동 조정) */
  nodeW: number
  pos: Map<string, TopoPos>
  /** 직각 배선 조각. 같은 구간을 쓰는 하위 노드는 uses에 모은다. */
  links: TopoLink[]
  /** VPN/방화벽 → Gateway 버스 y */
  busY: number
}

export type TopoLink = {
  id: string
  d: string
  /** 이 구간을 지나는 자식 노드 id (hover 강조 판단) */
  uses: string[]
  status: CommStatus
}

const STATUS_RANK: Record<CommStatus, number> = { ok: 0, delayed: 1, disconnect: 2 }
/** 여러 노드가 같이 쓰는 구간의 평상시 색: 가장 좋은 상태를 따른다 */
export function bestStatus(list: CommStatus[]): CommStatus {
  if (list.length === 0) return 'ok'
  return list.reduce<CommStatus>(
    (a, b) => (STATUS_RANK[b] < STATUS_RANK[a] ? b : a),
    'disconnect'
  )
}

export function worstStatus(list: CommStatus[]): CommStatus {
  return list.reduce<CommStatus>(
    (a, b) => (STATUS_RANK[b] > STATUS_RANK[a] ? b : a),
    'ok'
  )
}

type TopoGroup = {
  gw: CommNodeView
  kids: CommNodeView[]
  /** 0부터. 홀수 index는 위 단 */
  index: number
  upper: boolean
}

/** nodeW 기준 그룹 중심 x와 폭을 구하고, 같은 단에서 겹치는지 검사한다. */
function placeGroups(
  groups: TopoGroup[],
  width: number,
  nodeW: number
): { centers: number[]; spans: number[]; fits: boolean } {
  const slot = nodeW + TOPO.gap
  const n = groups.length
  const colW = (width - TOPO.padX * 2) / Math.max(n, 1)
  const spans = groups.map((g) => Math.max(g.kids.length, 1) * slot - TOPO.gap)
  let fits = true
  const centers = groups.map((g, i) => {
    const half = spans[i] / 2
    const want = TOPO.padX + colW * (i + 0.5)
    const lo = TOPO.padX + half
    const hi = width - TOPO.padX - half
    if (lo > hi) fits = false
    return Math.min(Math.max(want, lo), Math.max(hi, lo))
  })
  /** 아래 단 GW로 내려가는 세로선이 위 단 그룹(노드)을 통과하지 않게 한다 */
  groups.forEach((g, j) => {
    if (g.upper) return
    groups.forEach((u, i) => {
      if (!u.upper) return
      if (Math.abs(centers[j] - centers[i]) < spans[i] / 2 + TOPO.lineClear) fits = false
    })
  })
  for (const upper of [true, false]) {
    const idx = groups.map((g, i) => (g.upper === upper ? i : -1)).filter((i) => i >= 0)
    for (let k = 1; k < idx.length; k++) {
      const a = idx[k - 1]
      const b = idx[k]
      if (centers[b] - spans[b] / 2 - (centers[a] + spans[a] / 2) < TOPO.groupGap) {
        fits = false
      }
    }
  }
  return { centers, spans, fits }
}

/**
 * 필터를 반영한 표시 노드로 좌표를 계산한다.
 * Gateway를 위/아래 단으로 어긋나게 놓아 같은 단 그룹 사이 간격을 넓히고,
 * 측정지점 노드 폭을 최대한 키운다. 가로 스크롤 없이 가용 폭에 맞춘다.
 */
export function layoutTopology(
  visible: CommNodeView[],
  minWidth: number
): TopoLayout {
  const gateways = visible.filter((n) => n.kind === 'gateway')
  const sensorsByGw = new Map<string, CommNodeView[]>()
  for (const n of visible) {
    if (n.kind !== 'sensor' || !n.parentId) continue
    const list = sensorsByGw.get(n.parentId) ?? []
    list.push(n)
    sensorsByGw.set(n.parentId, list)
  }

  const groups: TopoGroup[] = gateways.map((gw, index) => ({
    gw,
    kids: sensorsByGw.get(gw.id) ?? [],
    index,
    upper: index % 2 === 1,
  }))

  const width = Math.max(minWidth, TOPO.padX * 2 + TOPO.minNodeW)

  /** 겹치지 않는 가장 큰 노드 폭을 찾는다 */
  let nodeW: number = TOPO.minNodeW
  for (let w: number = TOPO.nodeW; w >= TOPO.minNodeW; w -= 2) {
    if (placeGroups(groups, width, w).fits) {
      nodeW = w
      break
    }
  }
  const { centers, spans } = placeGroups(groups, width, nodeW)
  const slot = nodeW + TOPO.gap

  const pos = new Map<string, TopoPos>()
  const links: TopoLink[] = []
  const cx = width / 2
  const viewById = new Map(visible.map((v) => [v.id, v]))

  const center = visible.find((n) => n.kind === 'center')
  const utm = visible.find((n) => n.kind === 'utm')
  if (center) {
    pos.set(center.id, {
      x: cx - TOPO.centerW / 2,
      y: TOPO.centerY,
      w: TOPO.centerW,
      h: TOPO.nodeH + 6,
    })
  }
  if (utm) {
    pos.set(utm.id, {
      x: cx - TOPO.utmW / 2,
      y: TOPO.utmY,
      w: TOPO.utmW,
      h: TOPO.nodeH + 6,
    })
  }

  groups.forEach((g, i) => {
    const gwY = g.upper ? TOPO.upperGwY : TOPO.lowerGwY
    const phY = g.upper ? TOPO.upperPhY : TOPO.lowerPhY
    const gwW = Math.max(nodeW, Math.min(spans[i], TOPO.gwMaxW))
    pos.set(g.gw.id, {
      x: centers[i] - gwW / 2,
      y: gwY,
      w: gwW,
      h: TOPO.nodeH,
    })
    const left = centers[i] - spans[i] / 2
    g.kids.forEach((k, j) => {
      pos.set(k.id, { x: left + j * slot, y: phY, w: nodeW, h: TOPO.sensorH })
    })
  })

  /**
   * 직각 트리 배선: 부모 아래 줄기 → 가로 버스 → 자식 위 세로선.
   * 가로 버스는 부모 쪽에서 먼 자식까지 이어 그려 구간이 겹치지 않게 한다.
   */
  const addBus = (parentId: string, kidIds: string[], busY: number) => {
    const parent = pos.get(parentId)
    const parentView = viewById.get(parentId)
    if (!parent || !parentView) return
    const kids = kidIds
      .map((id) => ({ id, p: pos.get(id), v: viewById.get(id) }))
      .filter((k): k is { id: string; p: TopoPos; v: CommNodeView } => !!k.p && !!k.v)
    if (kids.length === 0) return
    const px = parent.x + parent.w / 2
    const cxOf = (k: { p: TopoPos }) => k.p.x + k.p.w / 2
    const R = TOPO.cornerR

    const mid = kids.filter((k) => Math.abs(cxOf(k) - px) < 0.5)
    const sides: Array<{ dir: 1 | -1; list: typeof kids }> = [
      {
        dir: -1,
        list: kids.filter((k) => cxOf(k) < px - 0.5).sort((a, b) => cxOf(b) - cxOf(a)),
      },
      {
        dir: 1,
        list: kids.filter((k) => cxOf(k) > px + 0.5).sort((a, b) => cxOf(a) - cxOf(b)),
      },
    ]

    /** 줄기→첫 가로선 코너 반경 (양쪽 공통) */
    let rj: number = R
    for (const { list } of sides) {
      if (list.length === 0) continue
      const len = Math.abs(cxOf(list[0]) - px)
      rj = Math.min(rj, list.length === 1 ? len / 2 : len)
    }
    const hasSide = sides.some((sd) => sd.list.length > 0)
    /** 줄기는 곡선이 시작되는 지점에서 끝낸다(코너 밖으로 튀어나온 조각 방지) */
    const trunkEnd = hasSide ? busY - rj : busY

    links.push({
      id: `${parentId}:trunk`,
      d: `M ${px} ${parent.y + parent.h} V ${trunkEnd}`,
      uses: kids.map((k) => k.id),
      /**
       * 줄기는 아래로 이어지는 노드들이 같이 쓰는 구간.
       * 평상시에는 가장 좋은 상태 색 → 이상은 해당 노드만 쓰는 구간에서 드러난다.
       */
      status: bestStatus(kids.map((k) => k.v.status)),
    })
    for (const k of mid) {
      links.push({
        id: `${parentId}:drop:${k.id}`,
        d: `M ${px} ${trunkEnd} V ${k.p.y}`,
        uses: [k.id],
        status: k.v.status,
      })
    }

    for (const { dir, list } of sides) {
      let prev = px
      list.forEach((k, idx) => {
        const x = cxOf(k)
        const isFirst = idx === 0
        const isLast = idx === list.length - 1
        const len = Math.abs(x - prev)
        const rS = isFirst ? rj : 0
        const rE = isLast ? Math.max(0, Math.min(R, len - rS)) : 0
        const farther = list.slice(idx)

        let d = isFirst
          ? rS > 0
            ? `M ${px} ${busY - rS} Q ${px} ${busY} ${px + dir * rS} ${busY}`
            : `M ${px} ${busY}`
          : `M ${prev} ${busY}`
        d += ` H ${x - dir * rE}`
        if (isLast && rE > 0) d += ` Q ${x} ${busY} ${x} ${busY + rE}`
        links.push({
          id: `${parentId}:bus:${k.id}`,
          d,
          uses: farther.map((f) => f.id),
          status: bestStatus(farther.map((f) => f.v.status)),
        })
        /**
         * 마지막 자식은 버스 경로에 곡선이 포함된다.
         * 그 외(가로선이 더 이어지는 분기점)는 갈라지는 쪽에 곡선을 줘 직각 T자를 없앤다.
         */
        const rB = isLast ? 0 : Math.max(0, Math.min(R, len - rS))
        links.push({
          id: `${parentId}:drop:${k.id}`,
          d: isLast
            ? `M ${x} ${busY + rE} V ${k.p.y}`
            : rB > 0
              ? `M ${x - dir * rB} ${busY} Q ${x} ${busY} ${x} ${busY + rB} V ${k.p.y}`
              : `M ${x} ${busY} V ${k.p.y}`,
          uses: [k.id],
          status: k.v.status,
        })
        prev = x
      })
    }
  }

  if (center && utm) {
    addBus(center.id, [utm.id], (TOPO.centerY + TOPO.nodeH + 6 + TOPO.utmY) / 2)
  }
  if (utm) {
    addBus(utm.id, groups.map((g) => g.gw.id), TOPO.gwBusY)
  }
  for (const g of groups) {
    const gp = pos.get(g.gw.id)
    const firstKid = g.kids[0] ? pos.get(g.kids[0].id) : null
    if (!gp || !firstKid) continue
    addBus(g.gw.id, g.kids.map((k) => k.id), (gp.y + gp.h + firstKid.y) / 2)
  }

  return { width, nodeW, pos, links, busY: TOPO.gwBusY }
}

/** 필터 적용: 정상/이상 센서만 남기고, 해당 센서가 없는 Gateway는 Gateway 자체 상태로 판단 */
export function filterCommViews(
  views: CommNodeView[],
  filter: CommFilter
): CommNodeView[] {
  if (filter === 'all') return views
  const match = (n: CommNodeView) =>
    filter === 'ok' ? n.status === 'ok' : n.status !== 'ok'
  const sensors = views.filter((n) => n.kind === 'sensor' && match(n))
  const gwKeep = new Set(sensors.map((s) => s.parentId))
  for (const n of views) {
    if (n.kind === 'gateway' && match(n)) gwKeep.add(n.id)
  }
  return views.filter((n) => {
    if (n.kind === 'center' || n.kind === 'utm') return true
    if (n.kind === 'gateway') return gwKeep.has(n.id)
    return match(n)
  })
}
