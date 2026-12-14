"use client";

import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/** 라벨은 한 줄 유지(옆 칸으로 넘치지 않게). 값은 자연 줄바꿈. */
export function RoadLightingDetailTh({ children }: { children: ReactNode }) {
  return (
    <th className="w-[6.5rem] overflow-hidden border border-border bg-muted/60 px-1.5 py-1.5 text-left align-middle text-[10px] font-semibold leading-snug text-muted-foreground whitespace-nowrap">
      {children}
    </th>
  );
}

export function RoadLightingDetailTd({
  children,
  colSpan,
  className,
}: {
  children: ReactNode;
  colSpan?: number;
  className?: string;
}) {
  return (
    <td
      colSpan={colSpan}
      className={cn(
        "border border-border px-1.5 py-1.5 align-middle text-[11px] leading-snug break-keep",
        className
      )}
    >
      {children == null || children === "" ? "—" : children}
    </td>
  );
}

export function RoadLightingDetailSection({
  title,
  children,
  className,
  action,
}: {
  title: string;
  children: ReactNode;
  className?: string;
  action?: ReactNode;
}) {
  return (
    <section
      className={cn(
        "mb-2 rounded border border-border bg-background p-2 shadow-sm",
        className
      )}
    >
      <div className="mb-1.5 flex items-center justify-between gap-2">
        <h3 className="text-[11px] font-semibold leading-snug text-foreground break-keep">
          {title}
        </h3>
        {action}
      </div>
      {children}
    </section>
  );
}

export function roadLightingDetailCell(v: string | null | undefined): string {
  const t = String(v ?? "").trim();
  return t && t !== "-" ? t : "—";
}

/** [라벨, 값] 또는 [라벨, 값, 라벨, 값]. 값만 있는 뒤쪽은 생략 가능 */
export type RoadLightingDetailPair =
  | [string, ReactNode]
  | [string, ReactNode, string, ReactNode];

export function RoadLightingDetailTable({
  pairs,
}: {
  pairs: RoadLightingDetailPair[];
}) {
  return (
    <table className="w-full table-fixed border-collapse">
      <colgroup>
        <col className="w-[6.5rem]" />
        <col />
        <col className="w-[6.5rem]" />
        <col />
      </colgroup>
      <tbody>
        {pairs.map((pair, idx) => {
          if (pair.length === 2) {
            const [label, value] = pair;
            return (
              <tr key={`${label}-${idx}`}>
                <RoadLightingDetailTh>{label}</RoadLightingDetailTh>
                <RoadLightingDetailTd colSpan={3}>{value}</RoadLightingDetailTd>
              </tr>
            );
          }
          const [l1, v1, l2, v2] = pair;
          return (
            <tr key={`${l1}-${l2}-${idx}`}>
              <RoadLightingDetailTh>{l1}</RoadLightingDetailTh>
              <RoadLightingDetailTd>{v1}</RoadLightingDetailTd>
              <RoadLightingDetailTh>{l2}</RoadLightingDetailTh>
              <RoadLightingDetailTd>{v2}</RoadLightingDetailTd>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
