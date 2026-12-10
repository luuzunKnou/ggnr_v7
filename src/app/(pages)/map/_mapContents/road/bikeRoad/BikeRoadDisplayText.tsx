"use client";

import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/** `#내용#` 은 빨간 글씨, `@` 는 줄바꿈 */
export function BikeRoadDisplayText({
  value,
  empty = "",
  className,
  title,
}: {
  value: string | undefined | null;
  /** 비어 있을 때 표시. 구간 표는 —, 속성정보는 빈칸 */
  empty?: string;
  className?: string;
  title?: string;
}) {
  const raw = String(value ?? "").trim();
  if (!raw) {
    return <span className={className}>{empty}</span>;
  }
  const text = raw.replace(/@/g, "\n");
  const parts: ReactNode[] = [];
  const re = /#([^#]*)#/g;
  let last = 0;
  let key = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) {
    if (m.index > last) parts.push(text.slice(last, m.index));
    parts.push(
      <span key={key++} className="text-red-600">
        {m[1]}
      </span>
    );
    last = m.index + m[0].length;
  }
  if (last < text.length) parts.push(text.slice(last));
  return (
    <span
      className={cn("whitespace-pre-line break-words", className)}
      title={title ?? text.replace(/#([^#]*)#/g, "$1")}
    >
      {parts}
    </span>
  );
}
