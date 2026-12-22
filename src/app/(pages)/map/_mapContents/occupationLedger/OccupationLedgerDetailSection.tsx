'use client';

import { type ReactNode } from 'react';
import { cn } from '@/lib/utils';

type Props = {
  title: string;
  defaultOpen?: boolean;
  children: ReactNode;
  className?: string;
  /** 카드 머리 오른쪽 */
  headerActions?: ReactNode;
};

/** 점용 상세 카드 — 사용허가 허가정보와 같은 항상 펼친 머리 */
export function OccupationLedgerDetailSection({
  title,
  children,
  className,
  headerActions,
}: Props) {
  return (
    <section className={cn('mb-2 rounded border border-border bg-background p-2 shadow-sm', className)}>
      <div className="mb-1.5 flex min-h-5 items-center gap-1">
        <h3 className="text-[11px] font-semibold text-foreground">{title}</h3>
        {headerActions ? (
          <div className="ml-auto min-w-0">{headerActions}</div>
        ) : null}
      </div>
      {children}
    </section>
  );
}
