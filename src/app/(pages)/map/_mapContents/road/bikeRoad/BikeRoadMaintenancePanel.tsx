"use client";

import { useMemo, useRef, useState, type KeyboardEvent } from "react";
import { Download, Search, X } from "lucide-react";
import { cn } from "@/lib/utils";
import {
  BIKE_ROAD_MAINTENANCE_COLUMNS,
  bikeRoadMaintenanceCellValue,
  buildBikeRoadMaintenanceRows,
  sumBikeRoadMaintenanceLength,
  type BikeRoadMaintenanceRow,
} from "./bikeRoadMaintenance";
import { exportBikeRoadMaintenanceExcel } from "./exportBikeRoadMaintenanceExcel";
import {
  bikeFormFieldClass,
  bikeFormTableClass,
  bikeFormTdClass,
  bikeFormThClass,
} from "./bikeRoadFormUi";
import type { BikeRoadMaintenanceKey, BikeRoadRoute } from "./bikeRoadMock";
import { BikeRoadViewTabs } from "./BikeRoadViewTabs";

type Props = {
  routes: BikeRoadRoute[];
  /** 저장 — 바뀐 칸마다 1회씩 호출 */
  onChangeCell: (
    routeId: string,
    segmentId: string,
    key: BikeRoadMaintenanceKey,
    value: string
  ) => void;
  /** 노선 목록 화면으로 */
  onShowRoutes: () => void;
  /** 노선 목록 패널 너비 — 탭 가로 크기를 노선 화면과 같게 */
  listWidthPx: number;
  /** 자전거도로 전체 닫기 */
  onClose: () => void;
};

/** 선택 상자로 고르는 정비 항목 — 빈 값은 아직 정하지 않음 */
const SELECT_OPTIONS: Partial<Record<BikeRoadMaintenanceKey, string[]>> = {
  category: ["", "도로", "하천"],
  installSide: ["", "양측", "편측", "편측(좌안)", "편측(우안)"],
};
const actionBtn =
  "standard-detail-action-btn inline-flex h-7 items-center gap-1 disabled:cursor-not-allowed disabled:opacity-40";

const cellKey = (rowKey: string, editKey: BikeRoadMaintenanceKey) => `${rowKey}::${editKey}`;

/** 정비내역 표 — 구간 1건 = 1줄, 정비 항목은 칸에 직접 입력 후 «저장» 으로 반영 */
export function BikeRoadMaintenancePanel({
  routes,
  onChangeCell,
  onShowRoutes,
  listWidthPx,
  onClose,
}: Props) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const [keyword, setKeyword] = useState("");
  /** 저장 전 입력값 — 원래 값과 달라진 칸만 담음 */
  const [edits, setEdits] = useState<Record<string, string>>({});

  const savedRows = useMemo(() => buildBikeRoadMaintenanceRows(routes), [routes]);

  const pending = useMemo(() => {
    const list: { row: BikeRoadMaintenanceRow; key: BikeRoadMaintenanceKey; value: string }[] =
      [];
    for (const row of savedRows) {
      for (const c of BIKE_ROAD_MAINTENANCE_COLUMNS) {
        if (!c.editKey) continue;
        const v = edits[cellKey(row.key, c.editKey)];
        if (v !== undefined && v !== row.values[c.editKey]) {
          list.push({ row, key: c.editKey, value: v });
        }
      }
    }
    return list;
  }, [savedRows, edits]);
  const dirty = pending.length > 0;

  /** 화면에 보이는 값(저장 전 입력 포함) */
  const shownRows = useMemo(
    () =>
      savedRows.map((row) => {
        const values = { ...row.values };
        for (const c of BIKE_ROAD_MAINTENANCE_COLUMNS) {
          if (!c.editKey) continue;
          const v = edits[cellKey(row.key, c.editKey)];
          if (v !== undefined) values[c.editKey] = v;
        }
        return { ...row, values };
      }),
    [savedRows, edits]
  );

  const rows = useMemo(() => {
    const q = keyword.trim().toLowerCase();
    if (!q) return shownRows;
    // 입력 중 줄이 사라지지 않도록 저장된 값 기준으로 검색
    const hit = new Set(
      savedRows
        .filter((r) =>
          BIKE_ROAD_MAINTENANCE_COLUMNS.some((c) =>
            bikeRoadMaintenanceCellValue(r, c).toLowerCase().includes(q)
          )
        )
        .map((r) => r.key)
    );
    return shownRows.filter((r) => hit.has(r.key));
  }, [shownRows, savedRows, keyword]);

  const totalLength = sumBikeRoadMaintenanceLength(rows);
  const routeCount = new Set(rows.map((r) => r.routeId)).size;
  const tableMinWidth = BIKE_ROAD_MAINTENANCE_COLUMNS.reduce((n, c) => n + c.widthPx, 0);

  const setEdit = (rowKey: string, editKey: BikeRoadMaintenanceKey, value: string) => {
    setEdits((prev) => ({ ...prev, [cellKey(rowKey, editKey)]: value }));
  };

  const handleSave = () => {
    for (const p of pending) {
      onChangeCell(p.row.routeId, p.row.segmentId, p.key, p.value);
    }
    setEdits({});
  };

  const handleCancel = () => setEdits({});

  const confirmDiscard = () =>
    !dirty || window.confirm("저장하지 않은 입력이 있습니다. 버리고 이동할까요?");

  const focusCell = (rowIdx: number, colId: string): boolean => {
    const el = scrollRef.current?.querySelector<HTMLInputElement | HTMLSelectElement>(
      `[data-bm-row="${rowIdx}"][data-bm-col="${colId}"]`
    );
    if (!el) return false;
    el.focus();
    if (el instanceof HTMLInputElement) el.select();
    return true;
  };

  const handleCellKeyDown = (
    e: KeyboardEvent<HTMLInputElement | HTMLSelectElement>,
    rowIdx: number,
    colId: string,
    rowKey: string,
    editKey: BikeRoadMaintenanceKey
  ) => {
    if (e.nativeEvent.isComposing) return;
    if (e.key === "Enter" || e.key === "ArrowDown") {
      e.preventDefault();
      if (!focusCell(rowIdx + 1, colId)) e.currentTarget.blur();
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      focusCell(rowIdx - 1, colId);
    } else if (e.key === "Escape") {
      // 이 칸만 저장된 값으로 되돌림
      setEdits((prev) => {
        const next = { ...prev };
        delete next[cellKey(rowKey, editKey)];
        return next;
      });
      e.currentTarget.blur();
    }
  };

  return (
    <div className="flex h-full min-h-0 flex-col bg-background">
      <div className="flex h-10 shrink-0 items-center justify-between gap-2 border-b border-border px-3">
        <h2 className="text-sm font-semibold text-foreground">자전거도로</h2>
        <button
          type="button"
          onClick={() => {
            if (confirmDiscard()) onClose();
          }}
          className="shrink-0 rounded p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          title="닫기"
          aria-label="닫기"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="flex shrink-0 items-center gap-2 border-b border-border bg-background px-2.5 py-1.5">
        <BikeRoadViewTabs
          inline
          widthPx={listWidthPx - 20}
          view="maintenance"
          onChangeView={(v) => {
            if (v === "route" && confirmDiscard()) onShowRoutes();
          }}
        />
        <div className="relative min-w-0 flex-1">
          <Search className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
          <input
            value={keyword}
            onChange={(e) => setKeyword(e.target.value)}
            placeholder="표 안에서 검색"
            className="h-7 w-full rounded border border-border bg-background pl-7 pr-2 text-xs outline-none focus:border-primary"
          />
        </div>
        <button
          type="button"
          className={cn(actionBtn, "shrink-0")}
          disabled={rows.length === 0}
          onClick={() => exportBikeRoadMaintenanceExcel(rows)}
          title="현재 표(저장 전 입력 포함)를 엑셀 파일로 내려받기"
        >
          <Download className="h-3 w-3" />
          엑셀 다운로드
        </button>
      </div>

      <div
        ref={scrollRef}
        className="min-h-0 flex-1 overflow-auto bg-background scrollbar-thin"
        style={{ padding: "10px 0 10px 10px" }}
      >
        {rows.length === 0 ? (
          <p className="px-4 py-8 text-center text-xs text-muted-foreground">
            {keyword.trim()
              ? "검색 결과가 없습니다."
              : "구간이 없습니다. 노선에서 구간을 추가하면 이곳에 나타납니다."}
          </p>
        ) : (
          <table
            className={cn(bikeFormTableClass, "border-t-0")}
            style={{ minWidth: tableMinWidth }}
          >
            <colgroup>
              {BIKE_ROAD_MAINTENANCE_COLUMNS.map((c) => (
                <col key={c.id} style={{ width: c.widthPx }} />
              ))}
            </colgroup>
            <thead className="sticky top-0 z-[2] shadow-[0_1px_0_0_var(--border)]">
              <tr>
                {BIKE_ROAD_MAINTENANCE_COLUMNS.map((c) => (
                  <th
                    key={c.id}
                    className={cn(
                      bikeFormThClass,
                      "whitespace-nowrap border-t border-border py-2.5",
                      c.editKey && "font-semibold text-primary"
                    )}
                    title={c.editKey ? "직접 입력" : "노선·구간 정보"}
                  >
                    {c.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row, rowIdx) => (
                <tr key={row.key}>
                  {BIKE_ROAD_MAINTENANCE_COLUMNS.map((c) => {
                    const value = bikeRoadMaintenanceCellValue(row, c);
                    const centered = c.align === "center";
                    if (!c.editKey) {
                      return (
                        <td
                          key={c.id}
                          className={cn(
                            bikeFormTdClass,
                            "bg-muted/40 text-muted-foreground",
                            centered && "text-center",
                            c.id === "lengthKm" && "tabular-nums"
                          )}
                          title={value}
                        >
                          <span className="block truncate">{value || "—"}</span>
                        </td>
                      );
                    }
                    const editKey = c.editKey;
                    const changed = edits[cellKey(row.key, editKey)] !== undefined &&
                      edits[cellKey(row.key, editKey)] !==
                        savedRows.find((s) => s.key === row.key)?.values[editKey];
                    return (
                      <td
                        key={c.id}
                        className={cn(bikeFormTdClass, "p-0", changed && "bg-primary/10")}
                      >
                        {SELECT_OPTIONS[editKey] ? (
                          <select
                            value={value}
                            data-bm-row={rowIdx}
                            data-bm-col={c.id}
                            title={value || "선택"}
                            className={cn(bikeFormFieldClass, "h-[29px] bg-transparent px-1 text-center")}
                            onChange={(e) => setEdit(row.key, editKey, e.target.value)}
                            onKeyDown={(e) =>
                              handleCellKeyDown(e, rowIdx, c.id, row.key, editKey)
                            }
                          >
                            {(SELECT_OPTIONS[editKey]!.includes(value)
                              ? SELECT_OPTIONS[editKey]!
                              : [...SELECT_OPTIONS[editKey]!, value]
                            ).map((o) => (
                              <option key={o || "none"} value={o}>
                                {o || "—"}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <input
                            value={value}
                            data-bm-row={rowIdx}
                            data-bm-col={c.id}
                            title={value}
                            className={cn(
                              bikeFormFieldClass,
                              "h-[29px] bg-transparent px-1.5",
                              centered && "text-center"
                            )}
                            onChange={(e) => setEdit(row.key, editKey, e.target.value)}
                            onKeyDown={(e) =>
                              handleCellKeyDown(e, rowIdx, c.id, row.key, editKey)
                            }
                          />
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      <div className="flex shrink-0 items-center justify-between gap-3 border-t border-border bg-background px-3 py-1.5">
        <span className="min-w-0 truncate text-[11px] tabular-nums text-muted-foreground">
          합계 {rows.length}구간 · 노선 {routeCount}건 · 연장 {totalLength.toFixed(2)} km
        </span>
        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            className={cn(
              actionBtn,
              dirty && "border-primary bg-primary text-primary-foreground hover:bg-primary/90"
            )}
            disabled={!dirty}
            onClick={handleSave}
            title="입력한 정비내역 저장"
          >
            저장{dirty ? ` (${pending.length})` : ""}
          </button>
          <button
            type="button"
            className={actionBtn}
            disabled={!dirty}
            onClick={handleCancel}
            title="저장하지 않은 입력 취소"
          >
            취소
          </button>
        </div>
      </div>
    </div>
  );
}
