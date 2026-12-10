'use client';

import { splitHashMarks, stripHashMarks } from './publicPropertyPermitMarks';

export function PublicPropertyMarkedText({
  value,
  suffix,
  empty = '—',
  format,
}: {
  value: unknown;
  suffix?: string;
  empty?: string;
  format?: (plain: string) => string;
}) {
  const plain = stripHashMarks(value);
  if (!plain) return <>{empty}</>;
  const parts = splitHashMarks(value);
  return (
    <>
      {parts.map((p, i) => {
        const text = format ? format(p.text) : p.text;
        if (!text) return null;
        return p.red ? (
          <span key={i} className="text-red-600">
            {text}
          </span>
        ) : (
          <span key={i}>{text}</span>
        );
      })}
      {suffix ?? null}
    </>
  );
}
