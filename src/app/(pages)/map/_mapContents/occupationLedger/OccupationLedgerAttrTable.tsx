'use client';

import { type ReactNode } from 'react';

export type OccupationLedgerAttrEntry = {
  fieldKey: string;
  label: string;
  value: ReactNode;
  fullWidth?: boolean;
  required?: boolean;
};

function Th({ children, matchListRows }: { children: ReactNode; matchListRows?: boolean }) {
  return (
    <th
      className={
        matchListRows
          ? 'h-8 w-[88px] border border-border bg-muted/60 px-1.5 py-1.5 text-left align-middle text-[10px] font-semibold text-muted-foreground'
          : 'w-[88px] border border-border bg-muted/60 px-1.5 py-1 text-left text-[10px] font-semibold text-muted-foreground'
      }
    >
      {children}
    </th>
  );
}

function Td({
  children,
  colSpan,
  matchListRows,
}: {
  children: ReactNode;
  colSpan?: number;
  matchListRows?: boolean;
}) {
  return (
    <td
      colSpan={colSpan}
      className={
        matchListRows
          ? 'h-8 border border-border px-1.5 py-1.5 align-middle text-[11px]'
          : 'border border-border px-1.5 py-1 align-middle text-[11px]'
      }
    >
      {typeof children === 'string' ? (
        <span
          className={
            [...children].length >= 12
              ? 'block whitespace-normal break-keep leading-snug [overflow-wrap:anywhere]'
              : 'block truncate leading-snug'
          }
          title={children && children !== '—' ? children : undefined}
        >
          {children || '—'}
        </span>
      ) : (
        children
      )}
    </td>
  );
}

function LabelText({ label, required }: { label: string; required?: boolean }) {
  return (
    <>
      {label}
      {required ? <span className="ml-0.5 text-destructive" aria-hidden>*</span> : null}
    </>
  );
}

/** 사용허가 허가정보와 같은 항목명·값 두 열 표 */
export function OccupationLedgerAttrTable({
  entries,
  matchListRows = false,
}: {
  entries: OccupationLedgerAttrEntry[];
  /** 하천점용 상세 — 옆 목록 행과 같은 높이 */
  matchListRows?: boolean;
}) {
  if (entries.length === 0) {
    return <p className="px-0.5 py-1 text-[11px] text-muted-foreground">표시할 항목이 없습니다.</p>;
  }

  const rows: { left: OccupationLedgerAttrEntry; right?: OccupationLedgerAttrEntry }[] = [];
  for (let i = 0; i < entries.length; ) {
    const left = entries[i]!;
    const right = entries[i + 1];
    if (left.fullWidth || !right || right.fullWidth) {
      rows.push({ left });
      i += 1;
    } else {
      rows.push({ left, right });
      i += 2;
    }
  }

  return (
    <table className="w-full border-collapse">
      <tbody>
        {rows.map(({ left, right }) =>
          right ? (
            <tr key={`${left.fieldKey}:${right.fieldKey}`}>
              <Th matchListRows={matchListRows}>
                <LabelText label={left.label} required={left.required} />
              </Th>
              <Td matchListRows={matchListRows}>{left.value}</Td>
              <Th matchListRows={matchListRows}>
                <LabelText label={right.label} required={right.required} />
              </Th>
              <Td matchListRows={matchListRows}>{right.value}</Td>
            </tr>
          ) : (
            <tr key={left.fieldKey}>
              <Th matchListRows={matchListRows}>
                <LabelText label={left.label} required={left.required} />
              </Th>
              <Td colSpan={3} matchListRows={matchListRows}>
                {left.value}
              </Td>
            </tr>
          )
        )}
      </tbody>
    </table>
  );
}
