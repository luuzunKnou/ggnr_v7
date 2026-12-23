'use client';

import { Plus, Trash2 } from 'lucide-react';
import { cn } from '@/lib/utils';
import { OccupationLedgerCollapsibleSection } from './OccupationLedgerCollapsibleSection';
import { OCCUPATION_PARCEL_LIST_MAX_HEIGHT_CLASS } from './occupationLedgerListWidth';

const actionBtn = 'standard-detail-action-btn inline-flex h-7 items-center gap-1';
const rowIconBtn =
  'inline-flex h-6 w-6 shrink-0 items-center justify-center rounded text-muted-foreground transition-colors hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-950/40 dark:hover:text-red-400';
const fieldClass =
  'box-border h-[22px] w-full min-w-0 rounded border border-border bg-background px-1.5 text-[11px] leading-none outline-none focus:border-primary focus:ring-1 focus:ring-primary/25';

export type OccupationLedgerRepeatColumn = {
  key: string;
  label: string;
  /** 조회·편집 폭 비중 */
  flex?: number;
  inputType?: 'text' | 'date';
};

type Props<T extends { id: string }> = {
  title: string;
  isEditing: boolean;
  rows: T[];
  columns: OccupationLedgerRepeatColumn[];
  getCell: (row: T, key: string) => string;
  onChangeCell: (rowId: string, key: string, value: string) => void;
  onAdd: () => void;
  onRemove: (rowId: string) => void;
  emptyHintEdit: string;
  emptyHintView: string;
};

/** 변동사항·허가조건 등 1:N 표 — 필지목록과 같은 접기 머리 + 행 추가/삭제 */
export function OccupationLedgerRepeatSection<T extends { id: string }>({
  title,
  isEditing,
  rows,
  columns,
  getCell,
  onChangeCell,
  onAdd,
  onRemove,
  emptyHintEdit,
  emptyHintView,
}: Props<T>) {
  const gridTemplateColumns = [
    '2.25rem',
    ...columns.map((c) => `minmax(0,${c.flex ?? 1}fr)`),
    ...(isEditing ? ['2.5rem'] : []),
  ].join(' ');

  return (
    <OccupationLedgerCollapsibleSection
      title={title}
      count={rows.length}
      actions={
        isEditing ? (
          <button type="button" className={actionBtn} onClick={onAdd}>
            <Plus className="h-3 w-3" />
            추가
          </button>
        ) : null
      }
    >
      {rows.length === 0 ? (
        <p className="rounded border border-dashed border-border bg-muted/40 px-2 py-4 text-center text-[11px] text-muted-foreground">
          {isEditing ? emptyHintEdit : emptyHintView}
        </p>
      ) : (
        <div
          className={cn(
            'w-full overflow-x-auto overflow-y-auto rounded border border-border text-[11px] scrollbar-thin',
            OCCUPATION_PARCEL_LIST_MAX_HEIGHT_CLASS
          )}
        >
          <div
            className="grid h-8 items-center border-b border-border bg-muted/60"
            style={{ gridTemplateColumns }}
          >
            <div className="px-1 text-center font-semibold text-foreground">번호</div>
            {columns.map((c) => (
              <div key={c.key} className="min-w-0 px-2 text-left font-semibold text-foreground">
                {c.label}
              </div>
            ))}
            {isEditing ? <div className="px-1" aria-hidden /> : null}
          </div>
          {rows.map((row, idx) => (
            <div
              key={row.id}
              className="grid min-h-8 items-center border-b border-border last:border-b-0"
              style={{ gridTemplateColumns }}
            >
              <div className="px-1 text-center text-muted-foreground">{idx + 1}</div>
              {columns.map((c) => {
                const value = getCell(row, c.key);
                if (!isEditing) {
                  return (
                    <div
                      key={c.key}
                      className="min-w-0 truncate px-2 py-1 text-left text-foreground"
                      title={value || undefined}
                    >
                      {value.trim() || '—'}
                    </div>
                  );
                }
                return (
                  <div key={c.key} className="min-w-0 px-1 py-1">
                    <input
                      type={c.inputType === 'date' ? 'date' : 'text'}
                      value={value}
                      onChange={(e) => onChangeCell(row.id, c.key, e.target.value)}
                      className={fieldClass}
                      aria-label={`${c.label} ${idx + 1}`}
                    />
                  </div>
                );
              })}
              {isEditing ? (
                <div className="flex items-center justify-center px-0.5">
                  <button
                    type="button"
                    className={rowIconBtn}
                    title="행 삭제"
                    aria-label={`${idx + 1}번 행 삭제`}
                    onClick={() => onRemove(row.id)}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ) : null}
            </div>
          ))}
        </div>
      )}
    </OccupationLedgerCollapsibleSection>
  );
}
