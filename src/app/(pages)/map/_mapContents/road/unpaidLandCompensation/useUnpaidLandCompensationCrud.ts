"use client";

import { useCallback, useMemo, useState } from "react";
import {
  deleteUnpaidLandRow,
  fetchUnpaidLandRows,
  saveUnpaidLandRows,
} from "./unpaidLandCompensationApi";
import {
  emptyUnpaidLandRow,
  unpaidLandBundleRoadType,
  unpaidLandExpenseGroupTone,
  unpaidLandFeeAddrLabel,
  unpaidLandFeeLabelForRoad,
  unpaidLandFeeOwnerLabel,
  unpaidLandFeeRemarkForMembers,
  unpaidLandIsExpenseFeeRow,
  unpaidLandPlaceExpenseFeeRows,
  unpaidLandRemoveFeeAndClearGroup,
  unpaidLandRowValueKey,
  type UnpaidLandEditField,
  type UnpaidLandRow,
} from "./unpaidLandCompensationModel";

export type ApplyExpenseBundleResult =
  | {
      ok: true;
      feeName: string;
      ids: string[];
      feeRowId: string;
      /** 금액 바로 입력할 칸 */
      editField: UnpaidLandEditField;
    }
  | { ok: false; error: string };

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
      const placed = unpaidLandPlaceExpenseFeeRows(res.rows);
      setRows(placed);
      setBaseline(buildBaseline(placed));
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

  /** 주소 검색 자동입력 등 — 속성·도형 한꺼번에 */
  const patchRow = useCallback((id: string, patch: Partial<UnpaidLandRow>) => {
    setRows((prev) =>
      prev.map((row) => {
        if (row.id !== id) return row;
        return { ...row, ...patch, id: row.id, mgbsId: row.mgbsId, isNew: row.isNew };
      })
    );
  }, []);

  const insertAfter = useCallback((row: UnpaidLandRow, afterId?: string | null) => {
    setRows((prev) => {
      if (!afterId) return [row, ...prev];
      const idx = prev.findIndex((r) => r.id === afterId);
      if (idx < 0) return [row, ...prev];
      const next = prev.slice();
      next.splice(idx + 1, 0, row);
      return next;
    });
  }, []);

  /** 필지 추가 — afterId 있으면 그 행 바로 아래 */
  const addRow = useCallback(
    (year?: number | null, afterId?: string | null) => {
      const after = afterId ? rows.find((r) => r.id === afterId) : undefined;
      const row = emptyUnpaidLandRow({
        year: after?.year ?? year ?? new Date().getFullYear(),
      });
      insertAfter(row, afterId ?? null);
      return row.id;
    },
    [insertAfter, rows]
  );

  /** 같은 필지에 소유자 행 추가 — 주소·연도·지목·도형·도로칸을 복사하고 소유자·부대비용은 비움 */
  const addOwnerFrom = useCallback(
    (sourceId: string) => {
      const src = rows.find((r) => r.id === sourceId);
      if (!src) return null;
      const row = emptyUnpaidLandRow({
        year: src.year,
        addr: src.addr,
        jimok: src.jimok,
        area: src.area,
        a1: src.a1,
        a2: src.a2,
        a3: src.a3,
        b1: src.b1,
        b2: src.b2,
        b3: src.b3,
        c1: src.c1,
        c2: src.c2,
        c3: src.c3,
        regTrans: src.regTrans,
        remark: src.remark,
        match: src.match || "N",
        geometry3857: src.geometry3857 ?? null,
        extent3857: src.extent3857 ?? null,
        owner: "",
        usrCde: "",
        expType: "",
        expNm: "",
        expAmt: null,
      });
      insertAfter(row, sourceId);
      return row.id;
    },
    [insertAfter, rows]
  );

  /**
   * 화면에 보이는 순서 기준으로 체크한 필지 묶음의 «맨 아래» 바로 다음에
   * 수수료 입력 행을 넣는다. 묶인 행·수수료 행에 같은 묶음 표시를 단다.
   */
  const applyExpenseBundle = useCallback(
    (ids: string[], displayOrderIds?: string[]): ApplyExpenseBundleResult => {
      const unique = [...new Set(ids.filter(Boolean))];
      if (unique.length === 0) {
        return { ok: false, error: "묶을 행을 체크하세요." };
      }

      const order = displayOrderIds?.length ? displayOrderIds : rows.map((r) => r.id);
      const orderIndex = new Map(order.map((id, i) => [id, i]));
      const selected = unique
        .map((id) => rows.find((r) => r.id === id))
        .filter((r): r is UnpaidLandRow => r != null)
        .filter((r) => !r.isExpenseFee && !unpaidLandIsExpenseFeeRow(r))
        .sort(
          (a, b) => (orderIndex.get(a.id) ?? 1e9) - (orderIndex.get(b.id) ?? 1e9)
        );
      if (selected.length === 0) {
        return {
          ok: false,
          error: "부대비용 행에는 부대비용을 추가할 수 없습니다. 필지 행을 선택하세요.",
        };
      }

      const bundled = unpaidLandBundleRoadType(selected);
      if (!bundled.road) {
        return {
          ok: false,
          error:
            bundled.error ??
            "선택한 행의 도로종류(국도·지방도·시군도)를 확인할 수 없습니다.",
        };
      }

      const road = bundled.road;
      const feeName = unpaidLandFeeLabelForRoad(road);
      const editField: UnpaidLandEditField =
        road === "국도" ? "a3" : road === "지방도" ? "b3" : "c3";
      const anchor = selected[selected.length - 1]!;
      const memberIds = selected.map((r) => r.id);
      const memberIdSet = new Set(memberIds);
      const groupKey = `eg-${Date.now().toString(36)}`;
      const groupTone = unpaidLandExpenseGroupTone(groupKey);
      const feeRow = emptyUnpaidLandRow({
        year: anchor.year,
        addr: unpaidLandFeeAddrLabel(selected),
        jimok: "",
        area: "",
        owner: unpaidLandFeeOwnerLabel(),
        usrCde: "",
        a1: "",
        a2: "",
        a3: road === "국도" ? "0" : "",
        b1: "",
        b2: "",
        b3: road === "지방도" ? "0" : "",
        c1: "",
        c2: "",
        c3: road === "시군도" ? "0" : "",
        regTrans: "",
        remark: unpaidLandFeeRemarkForMembers(selected),
        expType: "",
        expNm: feeName,
        expAmt: 0,
        match: "N",
        expenseGroupKey: groupKey,
        expenseGroupTone: groupTone,
        isExpenseFee: true,
      });

      setRows((prev) => {
        const anchorIdx = prev.findIndex((r) => r.id === anchor.id);
        const tagged = prev.map((row) =>
          memberIdSet.has(row.id)
            ? {
                ...row,
                expenseGroupKey: groupKey,
                expenseGroupTone: groupTone,
              }
            : row
        );
        if (anchorIdx < 0) return [...tagged, feeRow];
        const next = tagged.slice();
        next.splice(anchorIdx + 1, 0, feeRow);
        return next;
      });

      return {
        ok: true,
        feeName,
        ids: memberIds,
        feeRowId: feeRow.id,
        editField,
      };
    },
    [rows]
  );

  const removeLocalRow = useCallback((id: string) => {
    setRows((prev) => unpaidLandRemoveFeeAndClearGroup(prev, id));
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
      setRows((prev) => unpaidLandRemoveFeeAndClearGroup(prev, id));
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

      /** 전체 재조회로 고유ID 순 정렬되면 수수료 행이 맨 아래로 간다. 화면 순서는 유지한다. */
      const idByOld = new Map<string, string>();
      dirtyRows.forEach((row, i) => {
        const mgbsId = res.results[i]?.mgbsId;
        if (mgbsId) idByOld.set(row.id, mgbsId);
      });

      const patched = rows.map((row) => {
        const nextId = idByOld.get(row.id);
        if (nextId) {
          return { ...row, id: nextId, mgbsId: nextId, isNew: false };
        }
        if (changedIds.has(row.id)) {
          return { ...row, isNew: false };
        }
        return row;
      });

      const withFeeRemark = patched.map((row) => {
        if (!row.isExpenseFee || !row.expenseGroupKey) return row;
        const members = patched.filter(
          (r) => r.expenseGroupKey === row.expenseGroupKey && !r.isExpenseFee
        );
        if (members.length === 0) return row;
        return {
          ...row,
          remark: unpaidLandFeeRemarkForMembers(members),
          owner: unpaidLandFeeOwnerLabel(),
          addr: unpaidLandFeeAddrLabel(members),
          expNm: unpaidLandFeeLabelForRoad(),
        };
      });

      const feeRemarkSaves = withFeeRemark.filter((row, i) => {
        if (!row.isExpenseFee) return false;
        const before = patched[i];
        return (
          row.remark !== before?.remark ||
          row.addr !== before?.addr ||
          row.owner !== before?.owner ||
          row.expNm !== before?.expNm
        );
      });
      if (feeRemarkSaves.length > 0) {
        await saveUnpaidLandRows(
          feeRemarkSaves.map((row) => ({
            mgbsId: row.mgbsId,
            row,
          }))
        );
      }

      setRows(withFeeRemark);
      setBaseline(buildBaseline(withFeeRemark));

      return res;
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : "저장에 실패했습니다.";
      setError(msg);
      return { success: false, saved: 0, errors: [msg], results: [] };
    } finally {
      setSaving(false);
    }
  }, [changedIds, rows]);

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
    patchRow,
    addRow,
    addOwnerFrom,
    applyExpenseBundle,
    deleteRow,
    saveDirty,
    revertDirty,
  };
}
