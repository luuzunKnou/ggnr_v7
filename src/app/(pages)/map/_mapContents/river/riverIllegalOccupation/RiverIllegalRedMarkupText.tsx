'use client';

import { parseRiverIllegalRedMarkup } from './riverIllegalOccupationFormat';

/** `#내용#` 구간만 빨간 글씨. `#` 구분자는 화면에 두지 않는다. */
export function RiverIllegalRedMarkupText({
  value,
  className,
}: {
  value: string | null | undefined;
  className?: string;
}) {
  const parts = parseRiverIllegalRedMarkup(value);
  if (parts.length === 0) return null;
  return (
    <span className={className}>
      {parts.map((p, i) =>
        p.red ? (
          <span key={i} className="text-red-600">
            {p.text}
          </span>
        ) : (
          <span key={i}>{p.text}</span>
        )
      )}
    </span>
  );
}
