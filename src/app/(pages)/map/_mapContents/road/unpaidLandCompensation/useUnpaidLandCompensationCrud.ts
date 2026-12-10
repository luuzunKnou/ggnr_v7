"use client";

import { useCallback, useMemo, useState } from "react";
import {
  deleteUnpaidLandRow,
  fetchUnpaidLandRows,
  saveUnpaidLandRows,
} from "./unpaidLandCompensationApi";
import {
  emptyUnpaidLandRow,
  unpaidLandRowValueKey,
  type UnpaidLandEditField,
  type UnpaidLandRow,
} from "./unpaidLandCompensationModel";

export type { UnpaidLandEditField };

type BaselineMap = Map<string, string>;

function buildBaseline(rows: UnpaidLandRow[]): BaselineMap {
  const map = new Map<string, string>();
  for (const row of rows) {
    if (row.isNew) continue;
    map.set(row.id, unpaidLandRowValueKey(row));
  }
  return map;
}

export function useUnpaidLandCompensationCrud() {
  const [rows, setRows] = useState<UnpaidLandRow[]>([]);
  const [baseline, setBaseline] = useState<BaselineMap>(() => new Map());
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const changedIds = useMemo(() => {
    const set = new Set<string>();
    for (const row of rows) {
      if (row.isNew) {
        set.add(row.id);
        continue;
      }
      const prev = baseline.get(row.id);
      if (prev == null || prev !== unpaidLandRowValueKey(row)) set.add(row.id);
    }
    return set;
  }, [rows, baseline]);

  const dirty = changedIds.size > 0;

  const loadRows = useCallback(async (opts?: { silent?: boolean }) => {
    if (!opts?.silent) setLoading(true);
    setError(null);
    try {
      const res = await fetchUnpaidLandRows({ includeGeom: true });
      if (res.error) {
        setError(res.error);
        setRows([]);
        setBaseline(new Map());
        return;
      }
      setRows(res.rows);
      setBaseline(buildBaseline(res.rows));
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : "목록을 불러오지 못했습니다.");
      setRows([]);
      setBaseline(new Map());
    } finally {
      if (!opts?.silent) setLoading(false);
    }
  }, []);

  const updateRow = useCallback(
    (id: string, patch: Partial<Record<UnpaidLandEditField, string | number | null>>) => {
      setRows((prev) =>
        prev.map((row) => {
          if (row.id !== id) return row;
          const next: UnpaidLandRow = { ...row };
          for (const [key, value] of Object.entries(patch) as Array<
            [UnpaidLandEditField, string | number | null]
          >) {
            if (key === "year") {
              next.year =
                value == null || value === ""
                  ? null
                  : Number(value);
              if (next.year != null && !Number.isFinite(next.year)) next.year = row.year;
            } else if (key === "expAmt") {
              next.expAmt =
                value == null || value === ""
                  ? null
                  : typeof value === "number"
                    ? value
                    : Number(String(value).replace(/,/g, ""));
              if (next.expAmt != null && !Number.isFinite(next.expAmt)) next.expAmt = row.expAmt;
            } else {
              (next as Record<string, unknown>)[key] = value == null ? "" : String(value);
            }
          }
          return next;
        })
      );
    },
    []
  );

  const addRow = useCallback((year?: number | null) => {
    const row = emptyUnpaidLandRow({
      year: year ?? new Date().getFullYear(),
    });
    setRows((prev) => [row, ...prev]);
    return row.id;
  }, []);

  const removeLocalRow = useCallback((id: string) => {
    setRows((prev) => prev.filter((r) => r.id !== id));
  }, []);

  const deleteRow = useCallback(async (id: string) => {
    const target = rows.find((r) => r.id === id);
    if (!target) return { success: false, error: "행을 찾을 수 없습니다." };
    if (target.isNew || !target.mgbsId) {
      removeLocalRow(id);
      return { success: true };
    }
    setSaving(true);
    setError(null);
    try {
      const res = await deleteUnpaidLandRow(target.mgbsId);
      if (!res.success) {
        setError(res.error ?? "삭제에 실패했습니다.");
        return res;
      }
      setRows((prev) => prev.filter((r) => r.id !== id));
      setBaseline((prev) => {
        const next = new Map(prev);
        next.delete(id);
        return next;
      });
      return { success: true };
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : "삭제에 실패했습니다.";
      setError(msg);
      return { success: false, error: msg };
    } finally {
      setSaving(false);
    }
  }, [removeLocalRow, rows]);

  const saveDirty = useCallback(async () => {
    const dirtyRows = rows.filter((r) => changedIds.has(r.id));
    if (dirtyRows.length === 0) return { success: true, saved: 0 };
    setSaving(true);
    setError(null);
    try {
      const res = await saveUnpaidLandRows(
        dirtyRows.map((row) => ({
          mgbsId: row.isNew ? undefined : row.mgbsId,
          row,
        }))
      );
      if (!res.success) {
        setError(res.errors[0] ?? "저장에 실패했습니다.");
        return res;
      }
      await loadRows({ silent: true });
      return res;
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : "저장에 실패했습니다.";
      setError(msg);
      return { success: false, saved: 0, errors: [msg] };
    } finally {
      setSaving(false);
    }
  }, [changedIds, loadRows, rows]);

  const revertDirty = useCallback(async () => {
    await loadRows();
  }, [loadRows]);

  return {
    rows,
    loading,
    saving,
    error,
    dirty,
    changedIds,
    loadRows,
    updateRow,
    addRow,
    deleteRow,
    saveDirty,
    revertDirty,
  };
}
