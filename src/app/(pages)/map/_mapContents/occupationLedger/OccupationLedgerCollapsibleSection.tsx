'use client';

import { type ReactNode } from 'react';

type Props = {
  title: string;
  count: number;
  /** 제목 줄 오른쪽 (예: 수정 중 «추가») */
  actions?: ReactNode;
  children: ReactNode;
};

/** 필지목록·물건지목록·변동·허가조건 — 사용허가 카드처럼 항상 펼친 머리 */
export function OccupationLedgerCollapsibleSection({ title, count, actions, children }: Props) {
  return (
    <section className="mb-2 rounded border border-border bg-background p-2 shadow-sm">
      <div className="mb-1.5 flex min-h-5 items-center gap-1">
        <h3 className="text-[11px] font-semibold text-foreground">
          {title} ({count.toLocaleString()})
        </h3>
        {actions ? <div className="ml-auto flex shrink-0 items-center gap-1">{actions}</div> : null}
      </div>
      {children}
    </section>
  );
}
