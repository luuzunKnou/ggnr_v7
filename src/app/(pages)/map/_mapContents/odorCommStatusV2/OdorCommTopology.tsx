'use client'

import { useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { Lock } from 'lucide-react'
import { cn } from '@/lib/utils'
import {
  OdorCommStatusIcon,
  odorCommStatusHex,
} from '@/app/(pages)/(index)/odorPhV2/OdorControlStatusOverview'
import type { OdorCommStatus as DashboardCommStatus } from '@/app/(pages)/(index)/odorPhV2/odorPhDashboardMock'
import {
  COMM_STATUS_LABEL,
  formatCommDateTime,
  TOPO,
  layoutTopology,
  bestStatus,
  type CommFilter,
  type CommNodeView,
  type CommStatus,
} from './odorCommStatusData'

type Props = {
  views: CommNodeView[]
  /** 컨테이너 가용 폭 */
  minWidth: number
  /** 컨테이너 가용 높이 — 화면을 채우도록 균일 확대에 사용 */
  minHeight: number
  /** 전체/정상/이상 — 계통도 모양은 그대로 두고 해당 경로만 강조한다 */
  filter: CommFilter
  selectedId: string | null
  onSelect: (id: string) => void
}

/**
 * 노드 색 — 테두리·배경 틴트·선택 글로우·hover 툴팁이 모두 이 값을 쓴다.
 * 테두리 색 = Tailwind 테두리 클래스 색(emerald-600 / amber-500 / red-500 / sky-500).
 */
type NodeTone = { rgb: string; tintAlpha: number }
const STATUS_TONE: Record<CommStatus, NodeTone> = {
  ok: { rgb: '5, 150, 105', tintAlpha: 0.1 }, // emerald-600
  delayed: { rgb: '245, 158, 11', tintAlpha: 0.14 }, // amber-500
  disconnect: { rgb: '239, 68, 68', tintAlpha: 0.14 }, // red-500
}
/** 센터(TM/TC Master + DB서버)·방화벽이 정상일 때 */
const INFRA_TONE: NodeTone = { rgb: '14, 165, 233', tintAlpha: 0.12 } // sky-500

function nodeTone(v: CommNodeView): NodeTone {
  const isInfra = v.kind === 'center' || v.kind === 'utm'
  return isInfra && v.status === 'ok' ? INFRA_TONE : STATUS_TONE[v.status]
}
const toneHex = (t: NodeTone) => `rgb(${t.rgb})`
const toneTint = (t: NodeTone) => `rgba(${t.rgb}, ${t.tintAlpha})`

/** 실시간 통합현황 측정지점 카드와 같은 통신 아이콘(Wifi 계열)을 쓰기 위한 라벨 변환 */
const DASHBOARD_COMM: Record<CommStatus, DashboardCommStatus> = {
  ok: '정상',
  delayed: '지연',
  disconnect: '두절',
}

const STATUS_TEXT: Record<CommStatus, string> = {
  ok: 'text-muted-foreground',
  delayed: 'text-amber-500',
  disconnect: 'text-red-500',
}

type TipAnchor = { id: string; cx: number; top: number; bottom: number }

const TIP_W = 272
/** 노드 위쪽 공간이 이보다 작으면 아래로 띄운다 */
const TIP_FLIP_SPACE = 190

const SHORT_NAME = (n: CommNodeView) =>
  n.kind === 'center' ? 'TM/TC Master' : n.kind === 'utm' ? '방화벽' : n.label

/**
 * 노드 hover 툴팁 — body 포털(스크롤·확대에 잘리지 않고 글자 크기 고정).
 * 상태 배지, 센터까지의 상위 경로, 최종 수신 정보를 보여준다.
 */
function CommNodeTooltip({
  view,
  upstream,
  anchor,
}: {
  view: CommNodeView
  upstream: CommNodeView[]
  anchor: TipAnchor
}) {
  const below = anchor.top < TIP_FLIP_SPACE
  const half = TIP_W / 2 + 8
  const left = Math.min(Math.max(anchor.cx, half), window.innerWidth - half)
  /** 노드와 같은 색 — 센터·방화벽(정상)은 하늘색, 그 외는 상태 색 */
  const tone = nodeTone(view)
  const hex = toneHex(tone)
  const tint = toneTint(tone)
  return createPortal(
    <div
      role="tooltip"
      className="pointer-events-none fixed z-[80] overflow-hidden rounded-lg border-[1.5px] bg-popover text-popover-foreground shadow-xl"
      style={{
        width: TIP_W,
        /* 테두리: 노드 테두리와 같은 색 */
        borderColor: `color-mix(in srgb, ${hex} 70%, transparent)`,
        left,
        top: below ? anchor.bottom + 10 : anchor.top - 10,
        transform: below ? 'translate(-50%, 0)' : 'translate(-50%, -100%)',
      }}
    >
      {/* 노드 색 상단 띠 + 헤더 */}
      <div className="h-1" style={{ backgroundColor: hex }} />
      <div
        className="flex items-center gap-2 px-3 py-2"
        style={{ backgroundImage: `linear-gradient(${tint}, ${tint})` }}
      >
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="truncate text-[13px] font-medium text-foreground">{view.label}</span>
          {view.name ? (
            <span className="break-keep text-[12px] font-normal text-muted-foreground">
              {view.name}
            </span>
          ) : null}
        </span>
        <span
          className="inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-[12px] font-normal"
          style={{ color: hex, borderColor: hex }}
        >
          <OdorCommStatusIcon comm={DASHBOARD_COMM[view.status]} className="h-3.5 w-3.5" />
          {COMM_STATUS_LABEL[view.status]}
        </span>
      </div>

      <div className="space-y-2 px-3 py-2.5 text-[12px]">
        {upstream.length > 0 ? (
          <div>
            <div className="mb-1 text-muted-foreground">통신 경로 (Master → 측정지점)</div>
            <ol className="space-y-1">
              {upstream.map((n) => {
                const nh = toneHex(nodeTone(n))
                return (
                  <li key={n.id} className="flex items-center gap-2">
                    <span style={{ color: nh }}>
                      <OdorCommStatusIcon comm={DASHBOARD_COMM[n.status]} className="h-3.5 w-3.5" />
                    </span>
                    <span className="min-w-0 flex-1 truncate text-foreground">{SHORT_NAME(n)}</span>
                    <span className="shrink-0 font-normal" style={{ color: nh }}>
                      {COMM_STATUS_LABEL[n.status]}
                    </span>
                  </li>
                )
              })}
            </ol>
          </div>
        ) : null}
        <div className="flex items-center justify-between gap-2 border-t border-border pt-2">
          <span className="text-muted-foreground">최종 수신</span>
          <span className="tabular-nums text-foreground">{formatCommDateTime(view.lastRecvAt)}</span>
        </div>
        <div className="flex items-center justify-between gap-2">
          <span className="text-muted-foreground">미수신 경과</span>
          <span className="font-normal tabular-nums" style={{ color: hex }}>
            {view.minutesSinceRecv}분
          </span>
        </div>
      </div>
    </div>,
    document.body
  )
}

/**
 * TM/TC 통신 계통도 — 통합관리센터 → VPN/방화벽 → Gateway → 측정지점.
 * 이상 구간은 적색 점선, 노드를 선택하면 해당 경로를 강조한다(hover는 툴팁만).
 */
/** 확대 기준 최소 설계 폭 — 이보다 좁게 그리면 노드가 지나치게 작아진다 */
const DESIGN_MIN_WIDTH = 960
const MAX_SCALE = 2

export function OdorCommTopology({
  views,
  minWidth,
  minHeight,
  filter,
  selectedId,
  onSelect,
}: Props) {
  const byId = useMemo(() => new Map(views.map((v) => [v.id, v])), [views])
  /** hover 툴팁 위치(화면 좌표). 강조 상태와는 무관 */
  const [tip, setTip] = useState<TipAnchor | null>(null)
  /** 가용 높이·폭에 맞춰 전체를 같은 비율로 키워 영역을 가득 채운다 */
  const scale = useMemo(() => {
    const byH = (minHeight - 2) / TOPO.height
    const byW = minWidth / DESIGN_MIN_WIDTH
    return Math.min(MAX_SCALE, Math.max(1, Math.min(byH, byW)))
  }, [minHeight, minWidth])
  const layout = useMemo(
    () => layoutTopology(views, minWidth / scale),
    [views, minWidth, scale]
  )

  /** 강조는 선택(상세가 열린) 노드에만 적용한다. hover는 툴팁만. */
  const activeId = selectedId && byId.has(selectedId) ? selectedId : null

  /** 선택 노드의 조상·자손 */
  const related = useMemo(() => {
    if (!activeId || !byId.has(activeId)) return null
    const set = new Set<string>([activeId])
    let cur = byId.get(activeId)
    while (cur?.parentId) {
      set.add(cur.parentId)
      cur = byId.get(cur.parentId)
    }
    const stack = [activeId]
    while (stack.length) {
      const id = stack.pop() as string
      for (const v of views) {
        if (v.parentId === id && !set.has(v.id)) {
          set.add(v.id)
          stack.push(v.id)
        }
      }
    }
    return set
  }, [activeId, byId, views])

  /** 툴팁용: 노드 위쪽 경로 */
  const upstreamOf = (v: CommNodeView): CommNodeView[] => {
    const out: CommNodeView[] = []
    let cur = v.parentId ? byId.get(v.parentId) : undefined
    while (cur) {
      out.push(cur)
      cur = cur.parentId ? byId.get(cur.parentId) : undefined
    }
    /** 계통도 위계와 같은 순서: Master → 방화벽 → GW */
    return out.reverse()
  }

  /**
   * 필터 강조 대상: 조건에 맞는 노드 + 그 노드로 가는 경로 위의 상위 노드.
   * 정상: 정상 노드 쪽 경로만 강조, 이상: 이상 노드 쪽 경로만 강조.
   */
  const filterEmph = useMemo(() => {
    if (filter === 'all') return null
    const match = (v: CommNodeView) => (filter === 'ok' ? v.status === 'ok' : v.status !== 'ok')
    const set = new Set<string>()
    for (const v of views) {
      if (!match(v)) continue
      let cur: CommNodeView | undefined = v
      while (cur && !set.has(cur.id)) {
        set.add(cur.id)
        cur = cur.parentId ? byId.get(cur.parentId) : undefined
      }
    }
    return { set, match }
  }, [filter, views, byId])


  return (
    <div style={{ width: layout.width * scale, height: TOPO.height * scale }}>
    <div
      className="relative"
      style={{
        width: layout.width,
        height: TOPO.height,
        transform: `scale(${scale})`,
        transformOrigin: 'top left',
        animation: 'odor-comm-v2-blink 1.4s ease-in-out infinite',
      }}
    >
      <style>{`
        /* 모든 점멸(선·아이콘)이 루트 하나의 애니메이션 값을 공유 → 항상 같은 박자 */
        @property --odor-blink {
          syntax: '<number>';
          inherits: true;
          initial-value: 1;
        }
        @keyframes odor-comm-v2-blink {
          0%, 100% { --odor-blink: 1; }
          50% { --odor-blink: 0.3; }
        }
      `}</style>
      <svg
        width={layout.width}
        height={TOPO.height}
        className="absolute inset-0"
        aria-hidden
      >
        {layout.links.map((l) => {
          /** 이 구간을 지나는 노드 중 선택 경로에 속한 것이 있으면 강조 */
          const lit = related ? l.uses.some((id) => related.has(id)) : false
          const dim = related != null && !lit
          /**
           * 색: 강조 중에는 선택 경로에 속한 하위 노드만 대상으로 평상시와 같은 규칙을 쓴다.
           * - PH·GW처럼 경로가 하나면 그 노드의 실제 상태
           * - Master·방화벽처럼 가지가 여러 개면 공유 구간은 가장 좋은 상태
           * 공유 구간이 다른 형제의 이상 상태로 물들지 않는다.
           */
          const status: CommStatus =
            lit && related
              ? bestStatus(
                  l.uses
                    .filter((id) => related.has(id))
                    .map((id) => byId.get(id)?.status ?? 'ok')
                )
              : l.status
          /** 필터 중(선택 없음): 강조 대상이 아닌 경로는 색·효과를 뺀다 */
          const filterOn = filterEmph != null && related == null
          const muted = filterOn && !l.uses.some((id) => filterEmph.set.has(id))
          const shownStatus: CommStatus =
            filterOn && !muted && filterEmph
              ? bestStatus(
                  (() => {
                    const matched = l.uses
                      .map((id) => byId.get(id))
                      .filter((v): v is CommNodeView => !!v && filterEmph.match(v))
                    const pool = matched.length
                      ? matched
                      : l.uses.map((id) => byId.get(id)).filter((v): v is CommNodeView => !!v)
                    return pool.map((v) => v.status)
                  })()
                )
              : status
          const abnormal = !muted && shownStatus !== 'ok'
          return (
            <path
              key={l.id}
              d={l.d}
              fill="none"
              /* 굵기는 상태·강조와 무관하게 고정 */
              strokeWidth={2}
              strokeLinecap="round"
              strokeLinejoin="round"
              /* 정지된 점선: 지연·두절 동일 패턴 (구분은 색으로) */
              strokeDasharray={abnormal ? '10 4' : undefined}
              className={cn(
                muted
                  ? 'stroke-muted-foreground'
                  : /* 색은 상태 고정 — 강조는 경로 밖 선의 흐림으로 표현 */
                    abnormal
                    ? shownStatus === 'disconnect'
                      ? 'stroke-red-500'
                      : 'stroke-amber-500'
                    : 'stroke-emerald-600'
              )}
              style={{
                /* 이상 선은 공유 점멸 값 사용, 흐림 처리된 선(dim)은 고정 */
                opacity: dim
                  ? 0.15
                  : muted
                    ? 0.35
                    : abnormal
                      ? 'var(--odor-blink)'
                      : 1,
              }}
            />
          )
        })}
      </svg>

      {views.map((v) => {
        const p = layout.pos.get(v.id)
        if (!p) return null
        const selected = selectedId === v.id
        const dim = related != null && !related.has(v.id)
        /** 필터 중(선택 없음): 강조 대상이 아닌 노드는 흐리게·무채색 */
        const filterMuted =
          filterEmph != null && related == null && !filterEmph.set.has(v.id)
        return (
          <button
            key={v.id}
            type="button"
            data-comm-node-id={v.id}
            onClick={() => onSelect(v.id)}
            aria-label={`${v.label}${v.name ? ` ${v.name}` : ''} ${COMM_STATUS_LABEL[v.status]}`}
            onMouseEnter={(e) => {
              const r = e.currentTarget.getBoundingClientRect()
              setTip({ id: v.id, cx: r.left + r.width / 2, top: r.top, bottom: r.bottom })
            }}
            onMouseLeave={() => setTip((prev) => (prev?.id === v.id ? null : prev))}
            onFocus={(e) => {
              const r = e.currentTarget.getBoundingClientRect()
              setTip({ id: v.id, cx: r.left + r.width / 2, top: r.top, bottom: r.bottom })
            }}
            onBlur={() => setTip((prev) => (prev?.id === v.id ? null : prev))}
            className={cn(
              'absolute flex cursor-pointer flex-col items-center justify-center rounded-md border-[1.5px] bg-card text-center shadow-md transition-opacity',
              p.w < 64 ? 'px-0.5' : 'px-1',
              /* 측정지점: 설비 ID와 지점명 사이를 띄워 두 줄을 구분 */
              v.kind === 'sensor' && 'gap-1',
              selected && 'z-10',
              /* 경로 밖 노드는 더 흐리게·무채색으로 */
              dim && 'opacity-[0.22] grayscale',
              filterMuted && 'opacity-40 grayscale'
            )}
            style={{
              left: p.x,
              top: p.y,
              width: p.w,
              height: p.h,
              /* 선택: 노드 색의 옅은 띠 + 번지는 글로우 (확대·중립색 링 없음) */
              boxShadow: selected
                ? (() => {
                    const rgb = nodeTone(v).rgb
                    return `0 0 0 3px rgba(${rgb}, 0.28), 0 0 15px 5px rgba(${rgb}, 0.55)`
                  })()
                : undefined,
              borderColor: toneHex(nodeTone(v)),
              backgroundImage: `linear-gradient(${toneTint(nodeTone(v))}, ${toneTint(
                nodeTone(v)
              )})`,
            }}
          >
            <span
              className="absolute right-1 top-1 inline-flex h-3 w-3 items-center justify-center"
              style={{
                color: odorCommStatusHex(DASHBOARD_COMM[v.status]),
                opacity: v.status === 'disconnect' ? 'var(--odor-blink)' : 1,
              }}
              aria-label={`통신 ${COMM_STATUS_LABEL[v.status]}`}
            >
              <OdorCommStatusIcon
                comm={DASHBOARD_COMM[v.status]}
                className="h-3 w-3"
              />
            </span>
            <span
              className={cn(
                'flex max-w-full items-center gap-1 font-medium leading-tight text-foreground',
                p.w < 64 ? 'text-[11px]' : 'text-[12px]'
              )}
            >
              {v.kind === 'utm' ? <Lock className="h-3 w-3 shrink-0" aria-hidden /> : null}
              <span className="truncate">{v.label}</span>
            </span>
            <span
              className={cn(
                'max-w-full truncate text-[11px] font-normal leading-tight',
                v.kind === 'sensor' ? 'text-muted-foreground' : STATUS_TEXT[v.status]
              )}
            >
              {v.sub}
            </span>
          </button>
        )
      })}

    </div>
      {tip && byId.get(tip.id) ? (
        <CommNodeTooltip
          view={byId.get(tip.id) as CommNodeView}
          upstream={upstreamOf(byId.get(tip.id) as CommNodeView)}
          anchor={tip}
        />
      ) : null}
    </div>
  )
}
