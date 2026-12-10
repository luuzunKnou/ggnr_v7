"use client";

import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { Plus, RotateCcw, Search, Trash2, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { useMapContext } from "../../../_mapComponents/MapContext";
import { scheduleFitMapToExtent3857 } from "../../../_mapComponents/config/mapAutoNavigation";
import { MAP_AUTO_NAV_MAX_ZOOM } from "../../../_mapComponents/config/mapDefaults";
import {
  selectDefineLayerListFields,
  type DefineFieldLike,
} from "../../../_mapComponents/standard/defineLayerRowUtils";
import { fetchUnpaidLandLayerExtent3857 } from "./unpaidLandCompensationApi";
import {
  UNPAID_LAND_COMPENSATION_DEFINE_TABLE,
  UNPAID_LAND_COMPENSATION_WMS_LAYER_IDS,
} from "./unpaidLandCompensationLayerId";
import {
  formatUnpaidLandArea,
  formatUnpaidLandMoney,
  parseUnpaidLandMoney,
  unpaidLandCellRaw,
  unpaidLandColWidthPx,
  unpaidLandEditFieldFromDefine,
  unpaidLandExcelBaseLabel,
  UNPAID_LAND_EXCEL_LEFT,
  UNPAID_LAND_EXCEL_RIGHT,
  UNPAID_LAND_EXCEL_ROAD_GROUPS,
  unpaidLandIsAreaField,
  unpaidLandIsMoneyField,
  unpaidLandSeqFromId,
  type UnpaidLandEditField,
  type UnpaidLandRow,
} from "./unpaidLandCompensationModel";
import { useUnpaidLandCompensationCrud } from "./useUnpaidLandCompensationCrud";
import { useUnpaidLandParcelLocate } from "./useUnpaidLandParcelLocate";

type Props = {
  onClose: () => void;
};

type EditTarget = {
  id: string;
  field: UnpaidLandEditField;
};

type RoadTypeSum = { parcels: number; area: number; amount: number };

/** 단일 열(rowSpan=2) */
type BaseCol = {
  kind: "base";
  defineName: string;
  label: string;
  editField: UnpaidLandEditField | null;
  /** mgbs_id → 연번 숫자 표시 */
  asSeq?: boolean;
  widthPref: number;
  align: string;
  money: boolean;
  area: boolean;
};

/** 도로 그룹 하위 열 */
type RoadSubCol = {
  defineName: string;
  subLabel: string;
  editField: UnpaidLandEditField;
  widthPref: number;
  align: string;
  money: boolean;
  area: boolean;
};

type RoadGroupCol = {
  kind: "road";
  key: string;
  label: string;
  subs: RoadSubCol[];
};

type ExcelCol = BaseCol | RoadGroupCol;

function lowerLayerIds(ids: readonly string[]): string[] {
  return ids.map((id) => id.toLowerCase());
}

function emptyRoadSum(): RoadTypeSum {
  return { parcels: 0, area: 0, amount: 0 };
}

function parseAreaNum(raw: string): number {
  const n = Number(String(raw ?? "").replace(/,/g, "").trim());
  return Number.isFinite(n) ? n : 0;
}

function parseMoneyNum(raw: string): number {
  const n = parseUnpaidLandMoney(raw);
  return n ?? 0;
}

function accumulateRoad(
  sum: RoadTypeSum,
  parcelText: string,
  areaText: string,
  amountText: string
) {
  if (!parcelText && !areaText && !amountText) return;
  sum.parcels += 1;
  sum.area += parseAreaNum(areaText);
  sum.amount += parseMoneyNum(amountText);
}

function fitColWidthsToContainer(preferred: number[], containerW: number): number[] {
  const n = preferred.length;
  if (n === 0 || !(containerW > 0)) return preferred;
  const req = preferred.map((w) => Math.max(1, Math.round(w)));
  const sum = req.reduce((a, b) => a + b, 0);
  if (sum <= 0) return req;
  const scale = containerW / sum;
  const minPx = Math.max(28, Math.min(36, Math.floor(containerW / Math.max(n * 2, 1))));
  const out = req.map((w) => Math.max(minPx, Math.floor(w * scale)));
  const used = out.reduce((a, b) => a + b, 0);
  out[n - 1] = Math.max(minPx, out[n - 1]! + (containerW - used));
  return out;
}

function alignForDefine(defineName: string): string {
  if (unpaidLandIsMoneyField(defineName) || unpaidLandIsAreaField(defineName)) {
    return "text-right tabular-nums";
  }
  const n = defineName.toLowerCase();
  if (
    n === "year" ||
    n === "jimok" ||
    n === "mgbs_id" ||
    n === "match" ||
    n === "a1" ||
    n === "b1" ||
    n === "c1"
  ) {
    return "text-center";
  }
  return "text-left";
}

function buildExcelCols(
  fields: DefineFieldLike[],
  listNames: Set<string>
): ExcelCol[] {
  const korByName = new Map<string, string>();
  for (const f of fields) {
    const name = String(f.define_field_name ?? "").trim().toLowerCase();
    if (!name) continue;
    korByName.set(name, String(f.define_field_kor_name ?? "").trim());
  }

  const cols: ExcelCol[] = [];

  for (const name of UNPAID_LAND_EXCEL_LEFT) {
    if (!listNames.has(name)) continue;
    const editField = name === "mgbs_id" ? null : unpaidLandEditFieldFromDefine(name);
    if (name !== "mgbs_id" && !editField) continue;
    cols.push({
      kind: "base",
      defineName: name,
      label: unpaidLandExcelBaseLabel(name, korByName.get(name)),
      editField,
      asSeq: name === "mgbs_id",
      widthPref: name === "mgbs_id" ? 44 : unpaidLandColWidthPx(name),
      align: alignForDefine(name),
      money: unpaidLandIsMoneyField(name),
      area: unpaidLandIsAreaField(name),
    });
  }

  for (const g of UNPAID_LAND_EXCEL_ROAD_GROUPS) {
    const subs: RoadSubCol[] = [];
    g.fields.forEach((fname, i) => {
      if (!listNames.has(fname)) return;
      const editField = unpaidLandEditFieldFromDefine(fname);
      if (!editField) return;
      subs.push({
        defineName: fname,
        subLabel: g.subLabels[i] ?? fname,
        editField,
        widthPref: unpaidLandColWidthPx(fname),
        align: alignForDefine(fname),
        money: unpaidLandIsMoneyField(fname),
        area: unpaidLandIsAreaField(fname),
      });
    });
    if (subs.length === 0) continue;
    cols.push({
      kind: "road",
      key: g.key,
      label: g.label,
      subs,
    });
  }

  for (const name of UNPAID_LAND_EXCEL_RIGHT) {
    if (!listNames.has(name)) continue;
    const editField = unpaidLandEditFieldFromDefine(name);
    if (!editField) continue;
    cols.push({
      kind: "base",
      defineName: name,
      label: unpaidLandExcelBaseLabel(name, korByName.get(name)),
      editField,
      widthPref: unpaidLandColWidthPx(name),
      align: alignForDefine(name),
      money: unpaidLandIsMoneyField(name),
      area: unpaidLandIsAreaField(name),
    });
  }

  return cols;
}

/** leaf 열 펼침 (폭·바디 셀용) */
function flattenLeafCols(cols: ExcelCol[]): Array<{
  key: string;
  defineName: string;
  editField: UnpaidLandEditField | null;
  asSeq?: boolean;
  widthPref: number;
  align: string;
  money: boolean;
  area: boolean;
  label: string;
}> {
  const out: Array<{
    key: string;
    defineName: string;
    editField: UnpaidLandEditField | null;
    asSeq?: boolean;
    widthPref: number;
    align: string;
    money: boolean;
    area: boolean;
    label: string;
  }> = [];
  for (const c of cols) {
    if (c.kind === "base") {
      out.push({
        key: c.defineName,
        defineName: c.defineName,
        editField: c.editField,
        asSeq: c.asSeq,
        widthPref: c.widthPref,
        align: c.align,
        money: c.money,
        area: c.area,
        label: c.label,
      });
    } else {
      for (const s of c.subs) {
        out.push({
          key: s.defineName,
          defineName: s.defineName,
          editField: s.editField,
          widthPref: s.widthPref,
          align: s.align,
          money: s.money,
          area: s.area,
          label: `${c.label} ${s.subLabel}`,
        });
      }
    }
  }
  return out;
}

function EditableCell(props: {
  editing: boolean;
  value: string;
  align?: string;
  className?: string;
  widthPx?: number;
  onStart: () => void;
  onCommit: (value: string) => void;
  onCancel: () => void;
  display?: ReactNode;
  readOnly?: boolean;
}) {
  const align = props.align ?? "text-left";
  const title = props.value.trim() || undefined;
  const widthStyle =
    props.widthPx != null ? { width: props.widthPx, maxWidth: props.widthPx } : undefined;
  if (props.readOnly || !props.editing) {
    return (
      <td
        className={cn(
          "border border-border px-1.5 py-1 align-middle text-[11px]",
          align,
          props.className
        )}
        style={widthStyle}
        title={title}
        onDoubleClick={(e) => {
          if (props.readOnly) return;
          e.stopPropagation();
          props.onStart();
        }}
      >
        <div className="truncate">{props.display ?? props.value}</div>
      </td>
    );
  }
  return (
    <td
      className={cn("border border-border p-0 align-middle", props.className)}
      style={widthStyle}
    >
      <input
        autoFocus
        defaultValue={props.value}
        className={cn(
          "h-7 w-full rounded border border-primary bg-background px-1.5 text-[11px] outline-none",
          align
        )}
        onBlur={(e) => props.onCommit(e.target.value)}
        onKeyDown={(e: KeyboardEvent<HTMLInputElement>) => {
          if (e.key === "Enter") {
            e.preventDefault();
            props.onCommit(e.currentTarget.value);
          } else if (e.key === "Escape") {
            e.preventDefault();
            props.onCancel();
          }
        }}
        onClick={(e) => e.stopPropagation()}
      />
    </td>
  );
}

/**
 * 미지급용지 — 2단 엑셀형 UI, 표시 항목은 레이어설정 «목록» 체크
 */
export function UnpaidLandCompensationListPanel({ onClose }: Props) {
  const mapContext = useMapContext();
  const mapContextRef = useRef(mapContext);
  mapContextRef.current = mapContext;

  const [keyword, setKeyword] = useState("");
  const [yearFilter, setYearFilter] = useState<number | "전체">("전체");
  const [edit, setEdit] = useState<EditTarget | null>(null);
  const [defineFields, setDefineFields] = useState<DefineFieldLike[]>([]);
  const [fieldsError, setFieldsError] = useState<string | null>(null);
  const [containerW, setContainerW] = useState(0);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const initialLoadDoneRef = useRef(false);
  const yearDefaultedRef = useRef(false);

  const {
    selectedId,
    locating,
    locateError,
    selectRow,
    locateRow,
    clearLocate,
  } = useUnpaidLandParcelLocate();

  const {
    rows: allRows,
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
  } = useUnpaidLandCompensationCrud();

  useEffect(() => {
    let cancelled = false;
    void fetch(
      `/api/config/defineLayer/fields/${encodeURIComponent(UNPAID_LAND_COMPENSATION_DEFINE_TABLE)}`
    )
      .then((r) => r.json())
      .then((json: { data?: DefineFieldLike[]; error?: string }) => {
        if (cancelled) return;
        const rows = Array.isArray(json?.data) ? json.data : [];
        setDefineFields(rows);
        setFieldsError(rows.length || !json?.error ? null : String(json.error));
      })
      .catch((e: unknown) => {
        if (cancelled) return;
        setDefineFields([]);
        setFieldsError(e instanceof Error ? e.message : "레이어설정 필드를 불러오지 못했습니다.");
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const listNames = useMemo(() => {
    const set = new Set<string>();
    for (const f of selectDefineLayerListFields(defineFields)) {
      const n = String(f.define_field_name ?? "").trim().toLowerCase();
      if (n) set.add(n);
    }
    return set;
  }, [defineFields]);

  const excelCols = useMemo(
    () => buildExcelCols(defineFields, listNames),
    [defineFields, listNames]
  );
  const leafCols = useMemo(() => flattenLeafCols(excelCols), [excelCols]);
  const leafCount = leafCols.length;

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const measure = () => {
      const w = Math.floor(el.clientWidth);
      setContainerW((prev) => (prev === w ? prev : w));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [leafCount]);

  const fittedWidths = useMemo(() => {
    const pref = leafCols.map((c) => c.widthPref);
    return fitColWidthsToContainer(pref, containerW);
  }, [leafCols, containerW]);

  const widthByKey = useMemo(() => {
    const m = new Map<string, number>();
    leafCols.forEach((c, i) => m.set(c.key, fittedWidths[i] ?? c.widthPref));
    return m;
  }, [leafCols, fittedWidths]);

  useEffect(() => {
    const ctx = mapContextRef.current;
    const layerIds = lowerLayerIds(UNPAID_LAND_COMPENSATION_WMS_LAYER_IDS);
    if (!ctx?.setVisibleLayerNames) return;

    ctx.setVisibleLayerNames((prev) => {
      const next = new Set(prev);
      let changed = false;
      for (const lid of layerIds) {
        if (!next.has(lid)) {
          next.add(lid);
          changed = true;
        }
      }
      return changed ? next : prev;
    });

    let cancelled = false;
    void fetchUnpaidLandLayerExtent3857()
      .then((extent) => {
        if (cancelled || !extent) return;
        const map = mapContextRef.current?.mapInstanceRef?.current;
        if (!map) return;
        window.setTimeout(() => {
          if (cancelled) return;
          scheduleFitMapToExtent3857(map, extent, {
            maxZoom: MAP_AUTO_NAV_MAX_ZOOM,
            applyMapViewPadding: () =>
              mapContextRef.current?.applyMapViewPaddingRef?.current?.(),
          });
        }, 80);
      })
      .catch(() => {});

    return () => {
      cancelled = true;
      const c = mapContextRef.current;
      if (!c?.setVisibleLayerNames) return;
      c.setVisibleLayerNames((prev) => {
        const next = new Set(prev);
        let changed = false;
        for (const lid of layerIds) {
          if (next.delete(lid)) changed = true;
        }
        return changed ? next : prev;
      });
    };
  }, []);

  useEffect(() => {
    if (initialLoadDoneRef.current) return;
    initialLoadDoneRef.current = true;
    void loadRows();
  }, [loadRows]);

  const years = useMemo(() => {
    return [...new Set(allRows.map((r) => r.year).filter((y): y is number => y != null))].sort(
      (a, b) => b - a
    );
  }, [allRows]);

  useEffect(() => {
    if (yearDefaultedRef.current) return;
    if (years.length === 0) return;
    yearDefaultedRef.current = true;
    setYearFilter(years[0]!);
  }, [years]);

  const filtered = useMemo(() => {
    const q = keyword.trim().toLowerCase();
    return allRows.filter((row) => {
      if (yearFilter !== "전체" && row.year !== yearFilter) return false;
      if (!q) return true;
      const parts = [row.mgbsId, String(row.year ?? "")];
      for (const c of leafCols) {
        if (c.editField) parts.push(unpaidLandCellRaw(row, c.editField));
      }
      const hay = parts.join(" ").toLowerCase();
      return q.split(/\s+/).every((t) => hay.includes(t));
    });
  }, [allRows, keyword, yearFilter, leafCols]);

  const totals = useMemo(() => {
    const byRoad = {
      국도: emptyRoadSum(),
      지방도: emptyRoadSum(),
      시군도: emptyRoadSum(),
    };
    let areaSum = 0;
    for (const row of filtered) {
      areaSum += parseAreaNum(row.area);
      accumulateRoad(byRoad.국도, row.a1, row.a2, row.a3);
      accumulateRoad(byRoad.지방도, row.b1, row.b2, row.b3);
      accumulateRoad(byRoad.시군도, row.c1, row.c2, row.c3);
    }
    return { areaSum, byRoad };
  }, [filtered]);

  const commitEdit = (value: string) => {
    if (!edit) return;
    const field = edit.field;
    if (field === "expAmt") {
      updateRow(edit.id, { expAmt: parseUnpaidLandMoney(value) });
    } else if (field === "year") {
      const y = Number(value.replace(/\D/g, "").slice(0, 4));
      updateRow(edit.id, { year: Number.isFinite(y) ? y : null });
    } else {
      updateRow(edit.id, { [field]: value } as Partial<Record<UnpaidLandEditField, string>>);
    }
    setEdit(null);
  };

  const handleRowClick = (row: UnpaidLandRow) => {
    void locateRow(row);
  };

  const handleAdd = () => {
    const year = yearFilter === "전체" ? years[0] ?? new Date().getFullYear() : yearFilter;
    const id = addRow(year);
    selectRow(id);
  };

  const handleDelete = async () => {
    if (!selectedId) return;
    const ok = window.confirm("선택한 행을 삭제할까요?");
    if (!ok) return;
    await deleteRow(selectedId);
    clearLocate();
  };

  const thStyle = (w: number) => ({ width: w, maxWidth: w, minWidth: w });

  const leafDisplay = (leaf: (typeof leafCols)[number], row: UnpaidLandRow) => {
    if (leaf.asSeq) {
      const seq = row.isNew ? "신규" : unpaidLandSeqFromId(row.mgbsId);
      return { raw: String(seq), display: String(seq), title: row.mgbsId || String(seq) };
    }
    if (!leaf.editField) return { raw: "", display: "", title: "" };
    const raw = unpaidLandCellRaw(row, leaf.editField);
    if (leaf.money) return { raw, display: formatUnpaidLandMoney(raw), title: raw };
    if (leaf.area) return { raw, display: formatUnpaidLandArea(raw), title: raw };
    return { raw, display: raw, title: raw };
  };

  return (
    <div className="flex h-full min-h-0 flex-col bg-background text-foreground">
      <div className="flex shrink-0 items-center gap-2 border-b border-border px-2.5 py-2">
        <span className="standard-panel-title min-w-0 flex-1 truncate">미지급용지</span>
        {(loading || saving || locating) && (
          <span className="shrink-0 text-[11px] text-muted-foreground">
            {saving ? "저장 중…" : locating ? "이동 중…" : "불러오는 중…"}
          </span>
        )}
        <button
          type="button"
          disabled={!dirty || saving}
          onClick={() => void saveDirty()}
          className={cn(
            "inline-flex h-7 shrink-0 items-center rounded px-2.5 text-[11px] font-medium",
            dirty
              ? "bg-primary text-primary-foreground hover:bg-primary/90"
              : "cursor-default text-muted-foreground opacity-40"
          )}
        >
          저장
        </button>
        <button
          type="button"
          onClick={() => {
            clearLocate();
            onClose();
          }}
          className="inline-flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
          aria-label="닫기"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="shrink-0 space-y-2 border-b border-border px-2.5 py-2">
        <div className="relative">
          <Search className="absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
          <input
            value={keyword}
            onChange={(e) => setKeyword(e.target.value)}
            placeholder="주소·소유자·고유ID"
            className="h-8 w-full rounded border border-border pl-7 pr-2.5 text-xs outline-none focus:border-primary focus:ring-2 focus:ring-primary/25"
          />
        </div>
        <div className="flex flex-wrap items-center gap-1" role="group" aria-label="연도 필터">
          <button
            type="button"
            onClick={() => setYearFilter("전체")}
            className={cn(
              "rounded border px-2 py-0.5 text-[10px]",
              yearFilter === "전체"
                ? "border-primary bg-primary/10 text-primary"
                : "border-border text-muted-foreground hover:bg-muted/50"
            )}
          >
            전체
          </button>
          {years.map((y) => (
            <button
              key={y}
              type="button"
              onClick={() => setYearFilter(y)}
              className={cn(
                "rounded border px-2 py-0.5 text-[10px] tabular-nums",
                yearFilter === y
                  ? "border-primary bg-primary/10 text-primary"
                  : "border-border text-muted-foreground hover:bg-muted/50"
              )}
            >
              {y}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap gap-1">
          <button
            type="button"
            onClick={handleAdd}
            className="inline-flex h-7 items-center gap-1 rounded border border-border px-2 text-[10px] hover:bg-muted/50"
          >
            <Plus className="h-3 w-3" />
            행 추가
          </button>
          <button
            type="button"
            disabled={!selectedId || saving}
            onClick={() => void handleDelete()}
            className="inline-flex h-7 items-center gap-1 rounded border border-border px-2 text-[10px] hover:bg-muted/50 disabled:opacity-40"
          >
            <Trash2 className="h-3 w-3" />
            삭제
          </button>
          <button
            type="button"
            disabled={!dirty || saving}
            onClick={() => void revertDirty()}
            className="inline-flex h-7 items-center gap-1 rounded border border-border px-2 text-[10px] hover:bg-muted/50 disabled:opacity-40"
          >
            <RotateCcw className="h-3 w-3" />
            되돌리기
          </button>
        </div>
        {(error || locateError || fieldsError) && (
          <p className="text-[11px] text-destructive">{error || locateError || fieldsError}</p>
        )}
      </div>

      <div ref={scrollRef} className="standard-list-scroll overflow-x-hidden">
        {leafCount === 0 && !fieldsError ? (
          <p className="px-3 py-6 text-center text-[11px] text-muted-foreground">
            레이어설정에서 목록에 체크된 필드가 없습니다.
          </p>
        ) : (
          <table className="w-full table-fixed border-collapse text-[11px]">
            <colgroup>
              {leafCols.map((c) => (
                <col key={c.key} style={{ width: widthByKey.get(c.key) }} />
              ))}
            </colgroup>
            <thead className="sticky top-0 z-10 bg-muted">
              <tr>
                {excelCols.map((c) => {
                  if (c.kind === "base") {
                    const w = widthByKey.get(c.defineName) ?? c.widthPref;
                    return (
                      <th
                        key={c.defineName}
                        rowSpan={2}
                        className="border border-border px-1.5 py-1.5 font-medium"
                        style={thStyle(w)}
                        title={c.label}
                      >
                        <div className="truncate">{c.label}</div>
                      </th>
                    );
                  }
                  const groupW = c.subs.reduce(
                    (s, sub) => s + (widthByKey.get(sub.defineName) ?? sub.widthPref),
                    0
                  );
                  return (
                    <th
                      key={c.key}
                      colSpan={c.subs.length}
                      className="border border-border px-1.5 py-1.5 font-medium"
                      style={thStyle(groupW)}
                      title={c.label}
                    >
                      {c.label}
                    </th>
                  );
                })}
              </tr>
              <tr>
                {excelCols.map((c) => {
                  if (c.kind !== "road") return null;
                  return c.subs.map((sub) => {
                    const w = widthByKey.get(sub.defineName) ?? sub.widthPref;
                    return (
                      <th
                        key={sub.defineName}
                        className="border border-border bg-muted px-1.5 py-1 font-normal text-muted-foreground"
                        style={thStyle(w)}
                        title={sub.subLabel}
                      >
                        {sub.subLabel}
                      </th>
                    );
                  });
                })}
              </tr>
            </thead>
            <tbody>
              {filtered.length === 0 && !loading ? (
                <tr>
                  <td
                    colSpan={Math.max(leafCount, 1)}
                    className="border border-border px-3 py-8 text-center text-muted-foreground"
                  >
                    표시할 데이터가 없습니다.
                  </td>
                </tr>
              ) : (
                filtered.map((row) => {
                  const selected = selectedId === row.id;
                  const changed = changedIds.has(row.id);
                  return (
                    <tr
                      key={row.id}
                      className={cn(
                        "cursor-pointer hover:bg-muted/40",
                        selected && "bg-primary/10",
                        changed && "bg-amber-500/10"
                      )}
                      onClick={() => handleRowClick(row)}
                    >
                      {leafCols.map((leaf) => {
                        const w = widthByKey.get(leaf.key) ?? leaf.widthPref;
                        const { raw, display, title } = leafDisplay(leaf, row);
                        const readOnly = !leaf.editField || !!leaf.asSeq;
                        return (
                          <EditableCell
                            key={`${row.id}:${leaf.key}`}
                            editing={
                              !readOnly &&
                              edit?.id === row.id &&
                              edit.field === leaf.editField
                            }
                            value={title || raw}
                            align={leaf.align}
                            widthPx={w}
                            display={display}
                            readOnly={readOnly}
                            onStart={() => {
                              if (!leaf.editField) return;
                              setEdit({ id: row.id, field: leaf.editField });
                            }}
                            onCommit={commitEdit}
                            onCancel={() => setEdit(null)}
                          />
                        );
                      })}
                    </tr>
                  );
                })
              )}
            </tbody>
            {filtered.length > 0 && (
              <tfoot>
                <tr className="bg-muted/50 font-medium">
                  {leafCols.map((leaf, idx) => {
                    const w = widthByKey.get(leaf.key) ?? leaf.widthPref;
                    if (idx === 0) {
                      return (
                        <td
                          key={leaf.key}
                          className="border border-border px-1.5 py-1.5"
                          style={thStyle(w)}
                        >
                          합계 ({filtered.length}건)
                        </td>
                      );
                    }
                    if (leaf.editField === "area") {
                      return (
                        <td
                          key={leaf.key}
                          className="border border-border px-1.5 py-1.5 text-right tabular-nums"
                          style={thStyle(w)}
                        >
                          {formatUnpaidLandArea(totals.areaSum)}
                        </td>
                      );
                    }
                    if (leaf.defineName === "a1") {
                      return (
                        <td
                          key={leaf.key}
                          className="border border-border px-1.5 py-1.5 text-center tabular-nums"
                          style={thStyle(w)}
                        >
                          {totals.byRoad.국도.parcels || ""}
                        </td>
                      );
                    }
                    if (leaf.defineName === "a2") {
                      return (
                        <td
                          key={leaf.key}
                          className="border border-border px-1.5 py-1.5 text-right tabular-nums"
                          style={thStyle(w)}
                        >
                          {totals.byRoad.국도.area
                            ? formatUnpaidLandArea(totals.byRoad.국도.area)
                            : ""}
                        </td>
                      );
                    }
                    if (leaf.defineName === "a3") {
                      return (
                        <td
                          key={leaf.key}
                          className="border border-border px-1.5 py-1.5 text-right tabular-nums"
                          style={thStyle(w)}
                        >
                          {totals.byRoad.국도.amount
                            ? formatUnpaidLandMoney(totals.byRoad.국도.amount)
                            : ""}
                        </td>
                      );
                    }
                    if (leaf.defineName === "b1") {
                      return (
                        <td
                          key={leaf.key}
                          className="border border-border px-1.5 py-1.5 text-center tabular-nums"
                          style={thStyle(w)}
                        >
                          {totals.byRoad.지방도.parcels || ""}
                        </td>
                      );
                    }
                    if (leaf.defineName === "b2") {
                      return (
                        <td
                          key={leaf.key}
                          className="border border-border px-1.5 py-1.5 text-right tabular-nums"
                          style={thStyle(w)}
                        >
                          {totals.byRoad.지방도.area
                            ? formatUnpaidLandArea(totals.byRoad.지방도.area)
                            : ""}
                        </td>
                      );
                    }
                    if (leaf.defineName === "b3") {
                      return (
                        <td
                          key={leaf.key}
                          className="border border-border px-1.5 py-1.5 text-right tabular-nums"
                          style={thStyle(w)}
                        >
                          {totals.byRoad.지방도.amount
                            ? formatUnpaidLandMoney(totals.byRoad.지방도.amount)
                            : ""}
                        </td>
                      );
                    }
                    if (leaf.defineName === "c1") {
                      return (
                        <td
                          key={leaf.key}
                          className="border border-border px-1.5 py-1.5 text-center tabular-nums"
                          style={thStyle(w)}
                        >
                          {totals.byRoad.시군도.parcels || ""}
                        </td>
                      );
                    }
                    if (leaf.defineName === "c2") {
                      return (
                        <td
                          key={leaf.key}
                          className="border border-border px-1.5 py-1.5 text-right tabular-nums"
                          style={thStyle(w)}
                        >
                          {totals.byRoad.시군도.area
                            ? formatUnpaidLandArea(totals.byRoad.시군도.area)
                            : ""}
                        </td>
                      );
                    }
                    if (leaf.defineName === "c3") {
                      return (
                        <td
                          key={leaf.key}
                          className="border border-border px-1.5 py-1.5 text-right tabular-nums"
                          style={thStyle(w)}
                        >
                          {totals.byRoad.시군도.amount
                            ? formatUnpaidLandMoney(totals.byRoad.시군도.amount)
                            : ""}
                        </td>
                      );
                    }
                    return (
                      <td
                        key={leaf.key}
                        className="border border-border px-1.5 py-1.5"
                        style={thStyle(w)}
                      />
                    );
                  })}
                </tr>
              </tfoot>
            )}
          </table>
        )}
      </div>
    </div>
  );
}
