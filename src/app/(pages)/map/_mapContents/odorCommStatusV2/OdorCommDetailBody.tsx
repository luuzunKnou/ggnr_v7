'use client'

import { useMemo, type ReactNode } from 'react'
import { ChevronRight, MapPin } from 'lucide-react'
import { cn } from '@/lib/utils'
import {
  OdorCommStatusIcon,
  odorCommStatusHex,
} from '@/app/(pages)/(index)/odorPhV2/OdorControlStatusOverview'
import type { OdorCommStatus as DashboardCommStatus } from '@/app/(pages)/(index)/odorPhV2/odorPhDashboardMock'
import {
  ODOR_COMM_V2_DELAY_MINUTES,
  ODOR_COMM_V2_DISCONNECT_MINUTES,
} from './odorCommStatusConfig'
import {
  COMM_STATUS_LABEL,
  formatCommDateTime,
  type CommNodeView,
  type CommStatus,
} from './odorCommStatusData'

const DASHBOARD_COMM: Record<CommStatus, DashboardCommStatus> = {
  ok: '정상',
  delayed: '지연',
  disconnect: '두절',
}

const hexOf = (s: CommStatus) => odorCommStatusHex(DASHBOARD_COMM[s])

const shortName = (n: CommNodeView) =>
  n.kind === 'center' ? 'TM/TC Master' : n.kind === 'utm' ? '방화벽' : n.label

/** 측정지점은 `설비 ID · 지점명`, 그 외는 짧은 이름 */
const displayName = (n: CommNodeView) => (n.name ? `${n.label} · ${n.name}` : shortName(n))

type Props = {
  node: CommNodeView
  views: CommNodeView[]
  /** 경로·영향 목록에서 다른 노드로 선택 이동 */
  onSelectNode: (id: string) => void
  /** 측정지점을 관제 지점(지도)으로 이동해 선택 */
  onOpenControlMap?: (sensorKey: number) => void
}

function Section({
  title,
  children,
  noTopBorder = false,
}: {
  title: string
  children: ReactNode
  /** 패널 첫 섹션 — 위쪽 구분선 없음(앞에 버튼이 있어도) */
  noTopBorder?: boolean
}) {
  return (
    <section
      className={cn('border-border px-3 py-2.5', noTopBorder ? 'border-t-0' : 'border-t')}
    >
      <h3 className="mb-1.5 text-[12px] font-medium text-muted-foreground">{title}</h3>
      {children}
    </section>
  )
}

function StatusIcon({ status, className = 'h-3.5 w-3.5' }: { status: CommStatus; className?: string }) {
  return (
    <span className="inline-flex shrink-0" style={{ color: hexOf(status) }}>
      <OdorCommStatusIcon comm={DASHBOARD_COMM[status]} className={className} />
    </span>
  )
}

/** 판정 기준 대비 위치 설명 (미수신 시간은 별도 표시) */
function judgeRule(v: CommNodeView): string {
  const m = v.minutesSinceRecv
  if (v.status === 'ok') {
    return `지연 기준(${ODOR_COMM_V2_DELAY_MINUTES}분)까지 ${Math.max(
      0,
      ODOR_COMM_V2_DELAY_MINUTES - m
    )}분 남음`
  }
  if (v.status === 'delayed') {
    return `두절 기준(${ODOR_COMM_V2_DISCONNECT_MINUTES}분)까지 ${Math.max(
      0,
      ODOR_COMM_V2_DISCONNECT_MINUTES - m
    )}분 남음`
  }
  return `두절 기준(${ODOR_COMM_V2_DISCONNECT_MINUTES}분)을 ${Math.max(
    0,
    m - ODOR_COMM_V2_DISCONNECT_MINUTES
  )}분 초과`
}

/**
 * 통신 상태 — 우측 상세 패널 본문.
 * (측정지점이면 지도 이동 버튼) · 상태 판정 · 통신 경로(원인 구간) · 영향 범위 · 기본 정보 순.
 */
export function OdorCommDetailBody({
  node,
  views,
  onSelectNode,
  onOpenControlMap,
}: Props) {
  const byId = useMemo(() => new Map(views.map((v) => [v.id, v])), [views])

  /** Master → … → 선택 노드 (계통도 위계 순서) */
  const path = useMemo(() => {
    const chain: CommNodeView[] = []
    let cur: CommNodeView | undefined = node
    while (cur) {
      chain.push(cur)
      cur = cur.parentId ? byId.get(cur.parentId) : undefined
    }
    return chain.reverse()
  }, [node, byId])

  /** 원인 구간: 경로에서 위에서부터 처음 이상이 나타나는 노드 */
  const causeId = path.find((n) => n.status !== 'ok')?.id ?? null

  /** 하위 전체(자손) */
  const descendants = useMemo(() => {
    const out: CommNodeView[] = []
    const stack = [node.id]
    while (stack.length) {
      const id = stack.pop() as string
      for (const v of views) {
        if (v.parentId === id) {
          out.push(v)
          stack.push(v.id)
        }
      }
    }
    return out
  }, [node.id, views])

  const impact = useMemo(() => {
    const count = { ok: 0, delayed: 0, disconnect: 0 } as Record<CommStatus, number>
    for (const d of descendants) count[d.status] += 1
    const abnormal = descendants
      .filter((d) => d.status !== 'ok')
      .sort((a, b) => b.minutesSinceRecv - a.minutesSinceRecv)
    return { count, abnormal }
  }, [descendants])

  const sensorKey =
    node.kind === 'sensor' ? Number.parseInt(node.id.replace(/^ph-/, ''), 10) : NaN

  return (
    <div className="min-h-0 flex-1 overflow-auto text-[12px]">
      {/* 측정지점: 관제 지점(지도)으로 이동해 해당 지점 선택 */}
      {node.kind === 'sensor' && onOpenControlMap && Number.isFinite(sensorKey) ? (
        <div className="px-3 pt-2.5">
          <button
            type="button"
            onClick={() => onOpenControlMap(sensorKey)}
            /* 강조 외곽선(B안): 상태 색과 겹치지 않는 하늘색 — 라이트 sky-600/700, 다크 sky-400/300 */
            className="inline-flex h-8 w-full cursor-pointer items-center justify-center gap-1.5 rounded-md border-[1.5px] border-sky-600 bg-sky-50 font-normal text-sky-700 transition-colors hover:bg-sky-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500/50 active:bg-sky-200 dark:border-sky-400 dark:bg-sky-400/10 dark:text-sky-300 dark:hover:bg-sky-400/20 dark:active:bg-sky-400/30"
          >
            <MapPin className="h-3.5 w-3.5" aria-hidden />
            지도에서 보기
          </button>
        </div>
      ) : null}

      {/* 1) 상태 요약 + 판정 */}
      <Section title="상태 판정" noTopBorder>
        <div
          className="mb-2 rounded-md border px-2.5 py-2"
          style={{
            borderColor: `color-mix(in srgb, ${hexOf(node.status)} 55%, transparent)`,
            backgroundColor: `color-mix(in srgb, ${hexOf(node.status)} 10%, transparent)`,
          }}
        >
          <div className="flex items-center gap-2">
            <StatusIcon status={node.status} className="h-4 w-4" />
            <span className="text-[13px] font-normal" style={{ color: hexOf(node.status) }}>
              {COMM_STATUS_LABEL[node.status]}
            </span>
            <span className="ml-auto shrink-0 font-normal tabular-nums text-foreground">
              미수신 {node.minutesSinceRecv}분
            </span>
          </div>
          {/* 기준 설명은 줄바꿈 허용 — 말줄임 없이 전부 보이게 */}
          <p className="mt-1 break-keep text-muted-foreground">{judgeRule(node)}</p>
        </div>
        <dl className="space-y-1">
          <div className="flex justify-between gap-2">
            <dt className="text-muted-foreground">최종 수신</dt>
            <dd className="tabular-nums">{formatCommDateTime(node.lastRecvAt)}</dd>
          </div>
          <div className="flex justify-between gap-2">
            <dt className="text-muted-foreground">수집률</dt>
            <dd className="tabular-nums">{node.collectRate}%</dd>
          </div>
        </dl>
      </Section>

      {/* 2) 통신 경로 + 원인 구간 */}
      <Section title="통신 경로 (Master → 측정지점)">
        <ol className="relative space-y-0.5">
          {path.map((n, i) => {
            const self = n.id === node.id
            const cause = n.id === causeId
            return (
              <li key={n.id} className="relative">
                {i < path.length - 1 ? (
                  <span
                    className="absolute left-[13px] top-6 h-[calc(100%-12px)] w-px bg-border"
                    aria-hidden
                  />
                ) : null}
                <button
                  type="button"
                  disabled={self}
                  onClick={() => onSelectNode(n.id)}
                  className={cn(
                    'flex w-full items-center gap-2 rounded px-1.5 py-1 text-left',
                    self ? 'cursor-default bg-muted/50' : 'cursor-pointer hover:bg-muted/40'
                  )}
                >
                  <StatusIcon status={n.status} />
                  <span
                    className={cn(
                      'min-w-0 flex-1 truncate',
                      'font-normal text-foreground'
                    )}
                    title={displayName(n)}
                  >
                    {displayName(n)}
                  </span>
                  {cause ? (
                    <span
                      className="shrink-0 rounded border px-1 text-[11px] font-normal"
                      style={{ color: hexOf(n.status), borderColor: hexOf(n.status) }}
                      title="경로에서 처음 이상이 나타난 구간"
                    >
                      원인
                    </span>
                  ) : null}
                  <span className="shrink-0 tabular-nums" style={{ color: hexOf(n.status) }}>
                    {COMM_STATUS_LABEL[n.status]} · {n.minutesSinceRecv}분
                  </span>
                </button>
              </li>
            )
          })}
        </ol>
        {causeId && causeId !== node.id ? (
          <p className="mt-1.5 text-[12px] text-muted-foreground">
            상위 구간 {shortName(byId.get(causeId) as CommNodeView)}의 이상이 이 노드에 영향을 주고
            있을 수 있습니다.
          </p>
        ) : null}
      </Section>

      {/* 3) 영향 범위 (하위가 있는 노드만) */}
      {descendants.length > 0 ? (
        <Section title="영향 범위">
          <div className="mb-1.5 flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="text-muted-foreground">하위 {descendants.length}개</span>
            {(['ok', 'delayed', 'disconnect'] as const).map((s) => (
              <span key={s} className="inline-flex items-center gap-1 tabular-nums">
                <StatusIcon status={s} className="h-3 w-3" />
                {COMM_STATUS_LABEL[s]} {impact.count[s]}
              </span>
            ))}
          </div>
          {impact.abnormal.length > 0 ? (
            <ul className="space-y-0.5">
              {impact.abnormal.map((d) => (
                <li key={d.id}>
                  <button
                    type="button"
                    onClick={() => onSelectNode(d.id)}
                    className="flex w-full cursor-pointer items-center gap-2 rounded px-1.5 py-1 text-left hover:bg-muted/40"
                  >
                    <StatusIcon status={d.status} />
                    <span className="min-w-0 flex-1 truncate text-foreground" title={displayName(d)}>
                      {displayName(d)}
                    </span>
                    <span className="shrink-0 tabular-nums" style={{ color: hexOf(d.status) }}>
                      {COMM_STATUS_LABEL[d.status]} · {d.minutesSinceRecv}분
                    </span>
                    <ChevronRight className="h-3 w-3 shrink-0 text-muted-foreground" aria-hidden />
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-muted-foreground">하위 장비 모두 정상입니다.</p>
          )}
        </Section>
      ) : null}

      {/* 4) 기본 정보 */}
      {node.rows.length > 0 ? (
        <Section title="기본 정보">
          <dl className="space-y-1.5">
            {node.rows.map(([k, v]) => (
              <div key={k}>
                <dt className="text-muted-foreground">{k}</dt>
                <dd className="text-foreground">{v}</dd>
              </div>
            ))}
          </dl>
        </Section>
      ) : null}

    </div>
  )
}
