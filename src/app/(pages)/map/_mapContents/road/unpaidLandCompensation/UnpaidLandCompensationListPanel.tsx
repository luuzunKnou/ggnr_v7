"use client";

import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
} from "react";
import {
  Plus,
  Receipt,
  RotateCcw,
  Save,
  Search,
  Trash2,
  UserPlus,
  X,
} from "lucide-react";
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
  unpaidLandIsExpenseFeeRow,
  unpaidLandIsMoneyField,
  unpaidLandSeqFromId,
  type UnpaidLandEditField,
  type UnpaidLandRow,
} from "./unpaidLandCompensationModel";
import { AddressSearchPanel } from "../../../_mapComponents/addressSearch/AddressSearchPanel";
import type { VWorldAddressItem } from "../../../_mapComponents/addressSearch/vworldAddressSearch";
import { useUnpaidLandCompensationCrud } from "./useUnpaidLandCompensationCrud";
import { useUnpaidLandParcelLocate } from "./useUnpaidLandParcelLocate";
import { resolveUnpaidLandFromAddress } from "./unpaidLandResolveFromAddress";

type Props = {
  onClose: () => void;
};

type EditTarget = {
  id: string;
  field: UnpaidLandEditField;
};

type RowContextMenu = {
  x: number;
  y: number;
  rowId: string;
};

type RoadTypeSum = { parcels: number; area: number; amount: number };

const CHECK_COL_W = 28;

/** 부대비용 묶음 배경 (톤 0~3) — hover는 같은 색을 진하게 (muted로 덮지 않음) */
const EXPENSE_GROUP_ROW = [
  "bg-sky-500/10",
  "bg-violet-500/10",
  "bg-amber-500/10",
  "bg-emerald-500/10",
] as const;
const EXPENSE_GROUP_ROW_HOVER = [
  "hover:bg-sky-500/20",
  "hover:bg-violet-500/20",
  "hover:bg-amber-500/20",
  "hover:bg-emerald-500/20",
] as const;
const EXPENSE_FEE_ROW = [
  "bg-sky-500/20",
  "bg-violet-500/20",
  "bg-amber-500/20",
  "bg-emerald-500/20",
] as const;
const EXPENSE_FEE_ROW_HOVER = [
  "hover:bg-sky-500/30",
  "hover:bg-violet-500/30",
  "hover:bg-amber-500/30",
  "hover:bg-emerald-500/30",
] as const;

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
  const baseMin = Math.max(28, Math.min(36, Math.floor(containerW / Math.max(n * 2, 1))));
  /** 넓게 잡은 글자 열은 축소해도 너무 좁아지지 않게 */
  const out = req.map((w) => {
    const scaled = Math.floor(w * scale);
    const floor = w >= 110 ? Math.max(baseMin, Math.floor(w * 0.72)) : baseMin;
    return Math.max(floor, scaled);
  });
  let used = out.reduce((a, b) => a + b, 0);
  if (used > containerW) {
    let overflow = used - containerW;
    for (let i = n - 1; i >= 0 && overflow > 0; i -= 1) {
      const w = req[i]!;
      const floor = w >= 110 ? Math.max(baseMin, Math.floor(w * 0.72)) : baseMin;
      const canCut = Math.max(0, out[i]! - floor);
      const cut = Math.min(canCut, overflow);
      out[i]! -= cut;
      overflow -= cut;
    }
    used = out.reduce((a, b) => a + b, 0);
  }
  out[n - 1] = Math.max(
    req[n - 1]! >= 110 ? Math.max(baseMin, Math.floor(req[n - 1]! * 0.72)) : baseMin,
    out[n - 1]! + (containerW - used)
  );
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
    n === "owner" ||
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
    // 연번(mgbs_id)은 레이어목록 체크와 무관하게 항상 표시 (고유ID show_list=false)
    if (name !== "mgbs_id" && !listNames.has(name)) continue;
    const editField = name === "mgbs_id" ? null : unpaidLandEditFieldFromDefine(name);
    if (name !== "mgbs_id" && !editField) continue;
    cols.push({
      kind: "base",
      defineName: name,
      label: name === "mgbs_id" ? "연번" : unpaidLandExcelBaseLabel(name, korByName.get(name)),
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

function isUnpaidLandEditZero(raw: string): boolean {
  const t = String(raw ?? "")
    .replace(/,/g, "")
    .trim();
  if (!t) return true;
  const n = Number(t);
  return Number.isFinite(n) && n === 0;
}

function EditableCell(props: {
  editing: boolean;
  value: string;
  align?: string;
  className?: string;
  widthPx?: number;
  onStart: () => void;
  onCommit: (value: string) => void;
  /** Tab / Shift+Tab — 저장 후 옆 칸으로 */
  onNavigate?: (value: string, direction: 1 | -1) => void;
  onCancel: () => void;
  display?: ReactNode;
  readOnly?: boolean;
  /** 금액 0이면 편집 시작 시 빈칸 (입력하면 0이 남지 않음) */
  clearZeroOnEdit?: boolean;
}) {
  const skipBlurCommitRef = useRef(false);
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
  const editValue =
    props.clearZeroOnEdit && isUnpaidLandEditZero(props.value) ? "" : props.value;
  return (
    <td
      className={cn("border border-border p-0 align-middle", props.className)}
      style={widthStyle}
    >
      <input
        autoFocus
        defaultValue={editValue}
        className={cn(
          "h-7 w-full rounded border border-primary bg-background px-1.5 text-[11px] outline-none",
          align
        )}
        onFocus={(e) => {
          if (props.clearZeroOnEdit) e.currentTarget.select();
        }}
        onBlur={(e) => {
          if (skipBlurCommitRef.current) {
            skipBlurCommitRef.current = false;
            return;
          }
          props.onCommit(e.target.value);
        }}
        onKeyDown={(e: KeyboardEvent<HTMLInputElement>) => {
          if (e.key === "Tab" && props.onNavigate) {
            e.preventDefault();
            skipBlurCommitRef.current = true;
            props.onNavigate(e.currentTarget.value, e.shiftKey ? -1 : 1);
            return;
          }
          if (e.key === "Enter") {
            e.preventDefault();
            skipBlurCommitRef.current = true;
            props.onCommit(e.currentTarget.value);
          } else if (e.key === "Escape") {
            e.preventDefault();
            skipBlurCommitRef.current = true;
            props.onCancel();
          }
        }}
        onClick={(e) => e.stopPropagation()}
      />
    </td>
  );
}

function isUnpaidLandLeafEditable(
  row: UnpaidLandRow,
  leaf: { editField: UnpaidLandEditField | null; asSeq?: boolean }
): boolean {
  if (!leaf.editField || leaf.asSeq) return false;
  if ((row.isExpenseFee || unpaidLandIsExpenseFeeRow(row)) && leaf.editField === "addr") {
    return false;
  }
  return true;
}

function findNextUnpaidLandEdit(
  rows: UnpaidLandRow[],
  leafCols: Array<{ editField: UnpaidLandEditField | null; asSeq?: boolean }>,
  current: EditTarget,
  direction: 1 | -1
): EditTarget | null {
  const rowIdx = rows.findIndex((r) => r.id === current.id);
  if (rowIdx < 0) return null;

  const fieldsOf = (row: UnpaidLandRow) =>
    leafCols
      .filter((leaf) => isUnpaidLandLeafEditable(row, leaf))
      .map((leaf) => leaf.editField!)
      .filter(Boolean);

  const fields = fieldsOf(rows[rowIdx]!);
  const fieldIdx = fields.indexOf(current.field);

  if (direction === 1) {
    if (fieldIdx >= 0 && fieldIdx < fields.length - 1) {
      return { id: current.id, field: fields[fieldIdx + 1]! };
    }
    for (let r = rowIdx + 1; r < rows.length; r++) {
      const nextFields = fieldsOf(rows[r]!);
      if (nextFields.length > 0) {
        return { id: rows[r]!.id, field: nextFields[0]! };
      }
    }
    return null;
  }

  if (fieldIdx > 0) {
    return { id: current.id, field: fields[fieldIdx - 1]! };
  }
  for (let r = rowIdx - 1; r >= 0; r--) {
    const prevFields = fieldsOf(rows[r]!);
    if (prevFields.length > 0) {
      return { id: rows[r]!.id, field: prevFields[prevFields.length - 1]! };
    }
  }
  return null;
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
  const [expensePickMode, setExpensePickMode] = useState(false);
  const [checkedIds, setCheckedIds] = useState<string[]>([]);
  const [expenseError, setExpenseError] = useState<string | null>(null);
  const [rowMenu, setRowMenu] = useState<RowContextMenu | null>(null);
  const [addrResolvingId, setAddrResolvingId] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const initialLoadDoneRef = useRef(false);
  const yearDefaultedRef = useRef(false);

  useEffect(() => {
    if (!rowMenu) return;
    const close = () => setRowMenu(null);
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === "Escape") close();
    };
    window.addEventListener("click", close);
    window.addEventListener("scroll", close, true);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("click", close);
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("keydown", onKey);
    };
  }, [rowMenu]);

  useEffect(() => {
    if (edit?.field !== "addr") return;
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === "Escape") setEdit(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [edit]);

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
    patchRow,
    addRow,
    addOwnerFrom,
    applyExpenseBundle,
    deleteRow,
    saveDirty,
    revertDirty,
  } = useUnpaidLandCompensationCrud();

  const vworldApiKey = mapContext?.vworldApiKey ?? "";

  const applyAddressSearch = async (rowId: string, item: VWorldAddressItem) => {
    setAddrResolvingId(rowId);
    setExpenseError(null);
    try {
      const resolved = await resolveUnpaidLandFromAddress(item);
      patchRow(rowId, {
        addr: resolved.addr,
        ...(resolved.jimok ? { jimok: resolved.jimok } : {}),
        ...(resolved.area ? { area: resolved.area } : {}),
        geometry3857: resolved.geometry3857,
        extent3857: resolved.extent3857,
      });
      if (resolved.error) setExpenseError(resolved.error);
      setEdit(null);
      const row = allRows.find((r) => r.id === rowId);
      if (row && resolved.geometry3857) {
        void locateRow({
          ...row,
          addr: resolved.addr,
          geometry3857: resolved.geometry3857,
          extent3857: resolved.extent3857,
        });
      }
    } finally {
      setAddrResolvingId(null);
    }
  };

  /** 되돌리기·삭제로 목록에 없는 선택이 남으면 소유자 추가/삭제 등이 켜진 채로 남음 → 해제 */
  useEffect(() => {
    if (selectedId && !allRows.some((r) => r.id === selectedId)) {
      clearLocate();
    }
  }, [allRows, selectedId, clearLocate]);

  useEffect(() => {
    setCheckedIds((prev) => {
      if (prev.length === 0) return prev;
      const next = prev.filter((id) => allRows.some((r) => r.id === id));
      return next.length === prev.length ? prev : next;
    });
  }, [allRows]);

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
    const dataW = Math.max(0, containerW - CHECK_COL_W);
    return fitColWidthsToContainer(pref, dataW);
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

  /** 최근 연도는 칩, 그보다 이전은 목록에서 고른다 */
  const YEAR_CHIP_LIMIT = 5;

  const years = useMemo(() => {
    return [...new Set(allRows.map((r) => r.year).filter((y): y is number => y != null))].sort(
      (a, b) => b - a
    );
  }, [allRows]);

  const recentYears = useMemo(() => years.slice(0, YEAR_CHIP_LIMIT), [years]);
  const olderYears = useMemo(() => years.slice(YEAR_CHIP_LIMIT), [years]);
  const yearFilterIsOlder =
    yearFilter !== "전체" && olderYears.includes(yearFilter);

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

  const commitEdit = (value: string, navigate?: 1 | -1) => {
    if (!edit) return;
    const current = edit;
    const field = current.field;
    if (field === "expAmt") {
      updateRow(current.id, { expAmt: parseUnpaidLandMoney(value) });
    } else if (field === "year") {
      const y = Number(value.replace(/\D/g, "").slice(0, 4));
      updateRow(current.id, { year: Number.isFinite(y) ? y : null });
    } else {
      updateRow(current.id, { [field]: value } as Partial<Record<UnpaidLandEditField, string>>);
    }
    if (navigate) {
      setEdit(findNextUnpaidLandEdit(filtered, leafCols, current, navigate));
    } else {
      setEdit(null);
    }
  };

  const moveAddrEdit = (rowId: string, direction: 1 | -1) => {
    setEdit(
      findNextUnpaidLandEdit(filtered, leafCols, { id: rowId, field: "addr" }, direction)
    );
  };

  const handleRowClick = (row: UnpaidLandRow) => {
    /** 부대비용 행은 위치가 없음 — 선택만 하고 찾기/안내 없음 */
    if (row.isExpenseFee || unpaidLandIsExpenseFeeRow(row)) {
      selectRow(row.id);
      return;
    }
    void locateRow(row);
  };

  const openRowMenu = (e: ReactMouseEvent, rowId: string) => {
    e.preventDefault();
    e.stopPropagation();
    selectRow(rowId);
    const pad = 8;
    const menuW = 176;
    const menuH = 160;
    const x = Math.min(e.clientX, window.innerWidth - menuW - pad);
    const y = Math.min(e.clientY, window.innerHeight - menuH - pad);
    setRowMenu({ x: Math.max(pad, x), y: Math.max(pad, y), rowId });
  };

  const handleAddParcel = (afterId?: string | null) => {
    const year = yearFilter === "전체" ? years[0] ?? new Date().getFullYear() : yearFilter;
    const id = addRow(year, afterId ?? selectedId);
    selectRow(id);
    setRowMenu(null);
  };

  const handleAddOwner = (sourceId?: string | null) => {
    const src = sourceId ?? selectedId;
    if (!src) return;
    const id = addOwnerFrom(src);
    if (!id) return;
    selectRow(id);
    setRowMenu(null);
  };

  const isFeeRowId = (id: string | null | undefined) => {
    if (!id) return false;
    const row = allRows.find((r) => r.id === id);
    return Boolean(row && (row.isExpenseFee || unpaidLandIsExpenseFeeRow(row)));
  };

  const handleAddExpense = (parcelIds?: string[]) => {
    const rawIds =
      parcelIds && parcelIds.length > 0
        ? parcelIds
        : checkedIds.length > 0
          ? checkedIds
          : selectedId
            ? [selectedId]
            : [];
    const ids = rawIds.filter((id) => !isFeeRowId(id));
    if (ids.length === 0) {
      setExpenseError(
        "부대비용 행에는 부대비용을 추가할 수 없습니다. 필지 행을 선택하세요."
      );
      setRowMenu(null);
      return;
    }
    /** 화면에 보이는 순서의 맨 아래 묶음 바로 다음에 수수료 행을 붙인다 */
    const res = applyExpenseBundle(ids, filtered.map((r) => r.id));
    if (!res.ok) {
      setExpenseError(res.error);
      setRowMenu(null);
      return;
    }
    setExpenseError(null);
    setCheckedIds([]);
    setExpensePickMode(false);
    setRowMenu(null);
    selectRow(res.feeRowId);
    setEdit({ id: res.feeRowId, field: res.editField });
  };

  const exitExpensePick = () => {
    setExpenseError(null);
    setCheckedIds([]);
    setExpensePickMode(false);
  };

  const filteredParcelIds = useMemo(
    () =>
      filtered
        .filter((r) => !r.isExpenseFee && !unpaidLandIsExpenseFeeRow(r))
        .map((r) => r.id),
    [filtered]
  );
  const allFilteredChecked =
    filteredParcelIds.length > 0 &&
    filteredParcelIds.every((id) => checkedIds.includes(id));

  const handleDelete = async (rowId?: string | null) => {
    const id = rowId ?? selectedId;
    if (!id) return;
    const ok = window.confirm("선택한 행을 삭제할까요?");
    if (!ok) return;
    await deleteRow(id);
    setCheckedIds((prev) => prev.filter((x) => x !== id));
    setRowMenu(null);
    if (selectedId === id) clearLocate();
  };

  const handlePanelKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== "Delete" || !selectedId || edit) return;
    const el = e.target as HTMLElement;
    if (
      el.tagName === "INPUT" ||
      el.tagName === "TEXTAREA" ||
      el.tagName === "SELECT" ||
      el.isContentEditable
    ) {
      return;
    }
    e.preventDefault();
    void handleDelete(selectedId);
  };

  const tableColSpan = leafCount + 1;

  const thStyle = (w: number) => ({ width: w, maxWidth: w, minWidth: w });

  const leafDisplay = (leaf: (typeof leafCols)[number], row: UnpaidLandRow) => {
    if (leaf.asSeq) {
      if (row.isExpenseFee) {
        return { raw: "부대비용", display: "부대비용", title: row.remark || "부대비용" };
      }
      const seq = row.isNew ? "신규" : unpaidLandSeqFromId(row.mgbsId);
      return { raw: String(seq), display: String(seq), title: row.mgbsId || String(seq) };
    }
    if (!leaf.editField) return { raw: "", display: "", title: "" };
    const raw = unpaidLandCellRaw(row, leaf.editField);
    if (row.isExpenseFee && leaf.editField === "addr") {
      const text = raw || row.remark || "부대비용";
      return { raw: text, display: text, title: text };
    }
    if (row.isExpenseFee && leaf.editField === "owner") {
      const text = raw || row.expNm || "부대비용";
      return { raw: text, display: text, title: row.remark || text };
    }
    if (leaf.money) return { raw, display: formatUnpaidLandMoney(raw), title: raw };
    if (leaf.area) return { raw, display: formatUnpaidLandArea(raw), title: raw };
    return { raw, display: raw, title: raw };
  };

  return (
    <div
      className="flex h-full min-h-0 flex-col bg-background text-foreground outline-none"
      tabIndex={-1}
      onKeyDown={handlePanelKeyDown}
    >
      <div className="flex shrink-0 items-center gap-2 border-b border-border px-2.5 py-2">
        <span className="standard-panel-title min-w-0 flex-1 truncate">미지급용지</span>
        {(loading || saving || locating) && (
          <span className="shrink-0 text-[11px] text-muted-foreground">
            {saving ? "저장 중…" : locating ? "이동 중…" : "불러오는 중…"}
          </span>
        )}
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
        <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
          <div className="flex min-w-0 flex-wrap items-center gap-1" role="group" aria-label="연도 필터">
            <button
              type="button"
              onClick={() => setYearFilter("전체")}
              className={cn(
                "inline-flex h-7 items-center rounded border px-2 text-[10px]",
                yearFilter === "전체"
                  ? "border-primary bg-primary/10 text-primary"
                  : "border-border text-muted-foreground hover:bg-muted/50"
              )}
            >
              전체
            </button>
            {recentYears.map((y) => (
              <button
                key={y}
                type="button"
                onClick={() => setYearFilter(y)}
                className={cn(
                  "inline-flex h-7 items-center rounded border px-2 text-[10px] tabular-nums",
                  yearFilter === y
                    ? "border-primary bg-primary/10 text-primary"
                    : "border-border text-muted-foreground hover:bg-muted/50"
                )}
              >
                {y}
              </button>
            ))}
            {olderYears.length > 0 ? (
              <select
                aria-label="이전 연도"
                value={yearFilterIsOlder ? String(yearFilter) : ""}
                onChange={(e) => {
                  const v = e.target.value;
                  if (!v) return;
                  setYearFilter(Number(v));
                }}
                className={cn(
                  "h-7 max-w-[5.5rem] rounded border px-1 text-[10px] tabular-nums outline-none",
                  yearFilterIsOlder
                    ? "border-primary bg-primary/10 text-primary"
                    : "border-border text-muted-foreground hover:bg-muted/50"
                )}
              >
                <option value="">이전</option>
                {olderYears.map((y) => (
                  <option key={y} value={y}>
                    {y}
                  </option>
                ))}
              </select>
            ) : null}
          </div>
          <div className="flex flex-wrap items-center justify-end gap-1">
            <button
              type="button"
              onClick={() => handleAddParcel(selectedId)}
              className="inline-flex h-7 items-center gap-1 rounded border border-border px-2 text-[10px] hover:bg-muted/50"
              title={
                selectedId
                  ? "선택한 행 바로 아래에 필지를 추가합니다"
                  : "해당 연도 목록에 필지를 추가합니다"
              }
            >
              <Plus className="h-3 w-3" />
              필지 추가
            </button>
            <button
              type="button"
              disabled={!selectedId}
              onClick={() => handleAddOwner(selectedId)}
              className="inline-flex h-7 items-center gap-1 rounded border border-border px-2 text-[10px] hover:bg-muted/50 disabled:opacity-40"
              title="선택한 행과 같은 필지에 소유자 행을 추가합니다"
            >
              <UserPlus className="h-3 w-3" />
              소유자 추가
            </button>
            {!expensePickMode ? (
              <button
                type="button"
                onClick={() => {
                  setExpenseError(null);
                  setExpensePickMode(true);
                }}
                className="inline-flex h-7 items-center gap-1 rounded border border-border px-2 text-[10px] hover:bg-muted/50"
                title="누르면 목록 체크박스가 켜집니다"
              >
                <Receipt className="h-3 w-3" />
                부대비용 추가
              </button>
            ) : (
              <>
                <button
                  type="button"
                  disabled={checkedIds.length === 0 && !selectedId}
                  onClick={() => handleAddExpense()}
                  className={cn(
                    "inline-flex h-7 items-center gap-1 rounded border px-2 text-[10px] font-medium",
                    checkedIds.length > 0 || selectedId
                      ? "border-primary bg-primary text-primary-foreground hover:bg-primary/90"
                      : "cursor-not-allowed border-border text-muted-foreground opacity-40"
                  )}
                  title={
                    checkedIds.length === 0
                      ? "묶을 행을 체크한 뒤 누르세요"
                      : "체크한 행에 부대비용을 넣습니다"
                  }
                >
                  <Receipt className="h-3 w-3" />
                  {checkedIds.length > 0 ? `${checkedIds.length}건 묶기` : "묶기"}
                </button>
                <button
                  type="button"
                  onClick={exitExpensePick}
                  className="inline-flex h-7 items-center rounded border border-border px-2 text-[10px] text-muted-foreground hover:bg-muted/50"
                >
                  취소
                </button>
              </>
            )}
            <button
              type="button"
              disabled={!selectedId || saving}
              onClick={() => void handleDelete(selectedId)}
              className="inline-flex h-7 items-center gap-1 rounded border border-border px-2 text-[10px] hover:bg-muted/50 disabled:opacity-40"
            >
              <Trash2 className="h-3 w-3" />
              삭제
            </button>
            <button
              type="button"
              disabled={!dirty || saving}
              onClick={() => {
                exitExpensePick();
                clearLocate();
                setCheckedIds([]);
                void revertDirty();
              }}
              className="inline-flex h-7 items-center gap-1 rounded border border-border px-2 text-[10px] hover:bg-muted/50 disabled:opacity-40"
            >
              <RotateCcw className="h-3 w-3" />
              되돌리기
            </button>
            <button
              type="button"
              disabled={!dirty || saving}
              onClick={() => void saveDirty()}
              className="inline-flex h-7 items-center gap-1 rounded border border-border px-2 text-[10px] hover:bg-muted/50 disabled:opacity-40"
              title={dirty ? "변경 내용을 저장합니다" : "저장할 변경이 없습니다"}
            >
              <Save className="h-3 w-3" />
              {saving ? "저장 중…" : "저장"}
            </button>
          </div>
        </div>
        <div className="flex items-start justify-between gap-3">
          <p className="min-w-0 text-[11px] text-muted-foreground">
            {filtered.length.toLocaleString()}건
            {locating ? " · 필지 찾는 중…" : ""}
          </p>
          {expensePickMode ? (
            <p className="shrink-0 whitespace-nowrap text-right text-[11px] font-medium text-rose-600">
              {checkedIds.length > 0
                ? `«${checkedIds.length}건 묶기»를 누르면 부대비용이 들어갑니다.`
                : "묶을 행을 체크한 뒤 «묶기»를 누르세요."}
            </p>
          ) : (
            <p className="min-w-0 shrink text-right text-[11px] text-muted-foreground">
              행을 마우스 우클릭하면 추가·삭제 메뉴가 열리고, 칸을 더블클릭하면 수정할 수 있습니다.
            </p>
          )}
        </div>
        {(error || locateError || fieldsError || expenseError) && (
          <p className="text-[11px] text-destructive">
            {expenseError || error || locateError || fieldsError}
          </p>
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
              <col style={{ width: CHECK_COL_W }} />
              {leafCols.map((c) => (
                <col key={c.key} style={{ width: widthByKey.get(c.key) }} />
              ))}
            </colgroup>
            <thead className="sticky top-0 z-10 bg-muted">
              <tr>
                <th
                  rowSpan={2}
                  className="border border-border px-0.5 py-1.5"
                  style={thStyle(CHECK_COL_W)}
                  title="부대비용용 필지 선택"
                >
                  <input
                    type="checkbox"
                    className={cn(
                      "mx-auto block h-3.5 w-3.5",
                      !expensePickMode && "cursor-not-allowed opacity-40"
                    )}
                    checked={expensePickMode && allFilteredChecked}
                    disabled={!expensePickMode}
                    onChange={(e) => {
                      if (!expensePickMode) return;
                      if (e.target.checked) {
                        setCheckedIds((prev) => [
                          ...new Set([...prev, ...filteredParcelIds]),
                        ]);
                      } else {
                        const drop = new Set(filteredParcelIds);
                        setCheckedIds((prev) => prev.filter((id) => !drop.has(id)));
                      }
                    }}
                    title={
                      expensePickMode
                        ? "표시 필지 전체 선택"
                        : "부대비용 추가를 누르면 체크할 수 있습니다"
                    }
                    onClick={(e) => e.stopPropagation()}
                  />
                </th>
                {excelCols.map((c) => {
                  if (c.kind === "base") {
                    const w = widthByKey.get(c.defineName) ?? c.widthPref;
                    return (
                      <th
                        key={c.defineName}
                        rowSpan={2}
                        className={cn(
                          "border border-border px-1.5 py-1.5 font-medium",
                          c.align
                        )}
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
                    colSpan={Math.max(tableColSpan, 1)}
                    className="border border-border px-3 py-8 text-center text-muted-foreground"
                  >
                    표시할 데이터가 없습니다.
                  </td>
                </tr>
              ) : (
                filtered.map((row) => {
                  const selected = selectedId === row.id;
                  const changed = changedIds.has(row.id);
                  const checked = checkedIds.includes(row.id);
                  const groupTone =
                    row.expenseGroupTone != null && Number.isFinite(row.expenseGroupTone)
                      ? Math.abs(Math.trunc(row.expenseGroupTone)) % 4
                      : null;
                  const groupClass =
                    groupTone != null
                      ? row.isExpenseFee
                        ? EXPENSE_FEE_ROW[groupTone]
                        : EXPENSE_GROUP_ROW[groupTone]
                      : null;
                  const groupHoverClass =
                    groupTone != null
                      ? row.isExpenseFee
                        ? EXPENSE_FEE_ROW_HOVER[groupTone]
                        : EXPENSE_GROUP_ROW_HOVER[groupTone]
                      : null;
                  return (
                    <tr
                      key={row.id}
                      className={cn(
                        "cursor-pointer",
                        groupClass,
                        selected && "bg-primary/10",
                        changed && !groupClass && "bg-amber-500/10",
                        groupHoverClass
                          ? groupHoverClass
                          : selected
                            ? "hover:bg-primary/15"
                            : changed
                              ? "hover:bg-amber-500/20"
                              : "hover:bg-muted/40",
                        row.isExpenseFee && "font-medium"
                      )}
                      title={
                        row.isExpenseFee
                          ? row.remark || "부대비용 행"
                          : row.expenseGroupKey
                            ? "부대비용 묶음 필지"
                            : undefined
                      }
                      onClick={() => handleRowClick(row)}
                      onContextMenu={(e) => openRowMenu(e, row.id)}
                    >
                      <td
                        className="border border-border px-0.5 py-1 text-center align-middle"
                        style={thStyle(CHECK_COL_W)}
                        onClick={(e) => e.stopPropagation()}
                      >
                        <input
                          type="checkbox"
                          className={cn(
                            "mx-auto block h-3.5 w-3.5",
                            (!expensePickMode ||
                              row.isExpenseFee ||
                              unpaidLandIsExpenseFeeRow(row)) &&
                              "cursor-not-allowed opacity-40"
                          )}
                          checked={
                            expensePickMode &&
                            checked &&
                            !row.isExpenseFee &&
                            !unpaidLandIsExpenseFeeRow(row)
                          }
                          disabled={
                            !expensePickMode ||
                            row.isExpenseFee ||
                            unpaidLandIsExpenseFeeRow(row)
                          }
                          onChange={(e) => {
                            if (!expensePickMode) return;
                            if (row.isExpenseFee || unpaidLandIsExpenseFeeRow(row)) {
                              return;
                            }
                            if (e.target.checked) {
                              setCheckedIds((prev) =>
                                prev.includes(row.id) ? prev : [...prev, row.id]
                              );
                            } else {
                              setCheckedIds((prev) => prev.filter((id) => id !== row.id));
                            }
                          }}
                          title={
                            row.isExpenseFee || unpaidLandIsExpenseFeeRow(row)
                              ? "부대비용 행은 묶을 수 없습니다"
                              : expensePickMode
                                ? "부대비용에 넣을 필지"
                                : "부대비용 추가를 누르면 체크할 수 있습니다"
                          }
                        />
                      </td>
                      {leafCols.map((leaf) => {
                        const w = widthByKey.get(leaf.key) ?? leaf.widthPref;
                        const { raw, display, title } = leafDisplay(leaf, row);
                        const readOnly = !isUnpaidLandLeafEditable(row, leaf);
                        const editingAddr =
                          !readOnly &&
                          leaf.editField === "addr" &&
                          edit?.id === row.id &&
                          edit.field === "addr";
                        if (editingAddr) {
                          return (
                            <td
                              key={`${row.id}:${leaf.key}`}
                              className="border border-border p-0 align-middle"
                              style={{ width: w, maxWidth: w }}
                              onClick={(e) => e.stopPropagation()}
                              onKeyDownCapture={(e) => {
                                if (e.key !== "Tab") return;
                                e.preventDefault();
                                e.stopPropagation();
                                moveAddrEdit(row.id, e.shiftKey ? -1 : 1);
                              }}
                            >
                              <AddressSearchPanel
                                vworldApiKey={vworldApiKey}
                                layout="field"
                                compact
                                fieldDropdown="wide"
                                placeholder="주소 검색 (지번/도로명)"
                                initialQuery={row.addr}
                                onClear={() => {
                                  patchRow(row.id, {
                                    addr: "",
                                    jimok: "",
                                    area: "",
                                    geometry3857: null,
                                    extent3857: null,
                                  });
                                }}
                                onQueryChange={(q) => updateRow(row.id, { addr: q })}
                                onSelect={(item) => {
                                  void applyAddressSearch(row.id, item);
                                }}
                              />
                              {addrResolvingId === row.id && (
                                <div className="px-1 pb-0.5 text-[10px] text-muted-foreground">
                                  지목·면적 조회 중…
                                </div>
                              )}
                            </td>
                          );
                        }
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
                            clearZeroOnEdit={leaf.money || leaf.editField === "expAmt"}
                            onStart={() => {
                              if (!leaf.editField) return;
                              setEdit({ id: row.id, field: leaf.editField });
                            }}
                            onCommit={commitEdit}
                            onNavigate={(value, direction) => commitEdit(value, direction)}
                            onCancel={() => setEdit(null)}
                          />
                        );
                      })}
                    </tr>
                  );
                })
              )}
            </tbody>
            {filtered.length > 0 && (() => {
              const footerValueStart = leafCols.findIndex(
                (c) =>
                  c.editField === "area" ||
                  c.defineName === "a1" ||
                  c.defineName === "a2" ||
                  c.defineName === "a3" ||
                  c.defineName === "b1" ||
                  c.defineName === "b2" ||
                  c.defineName === "b3" ||
                  c.defineName === "c1" ||
                  c.defineName === "c2" ||
                  c.defineName === "c3"
              );
              const labelSpan = footerValueStart > 0 ? footerValueStart : 1;
              return (
              <tfoot>
                <tr className="bg-muted/50 font-medium">
                  <td
                    className="border border-border px-0.5 py-1.5"
                    style={thStyle(CHECK_COL_W)}
                  />
                  {leafCols.map((leaf, idx) => {
                    const w = widthByKey.get(leaf.key) ?? leaf.widthPref;
                    if (idx === 0) {
                      const spanW = leafCols
                        .slice(0, labelSpan)
                        .reduce(
                          (sum, c) =>
                            sum + (widthByKey.get(c.key) ?? c.widthPref),
                          0
                        );
                      return (
                        <td
                          key={leaf.key}
                          colSpan={labelSpan}
                          className="border border-border px-1.5 py-1.5 whitespace-nowrap text-[11px]"
                          style={thStyle(spanW)}
                        >
                          합계 ({filtered.length}건)
                        </td>
                      );
                    }
                    if (idx > 0 && idx < labelSpan) return null;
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
              );
            })()}
          </table>
        )}
      </div>

      {rowMenu ? (
        <div
          className="fixed z-[80] min-w-[11rem] rounded-md border border-border bg-background py-1 shadow-md"
          style={{ left: rowMenu.x, top: rowMenu.y }}
          onClick={(e) => e.stopPropagation()}
          onContextMenu={(e) => e.preventDefault()}
        >
          <button
            type="button"
            className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-[11px] hover:bg-muted"
            onClick={() => handleAddParcel(rowMenu.rowId)}
          >
            <Plus className="h-3.5 w-3.5 shrink-0" />
            필지 추가
          </button>
          <button
            type="button"
            className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-[11px] hover:bg-muted"
            onClick={() => handleAddOwner(rowMenu.rowId)}
          >
            <UserPlus className="h-3.5 w-3.5 shrink-0" />
            소유자 추가
          </button>
          <button
            type="button"
            disabled={
              checkedIds.length === 0 && isFeeRowId(rowMenu.rowId)
            }
            className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-[11px] hover:bg-muted disabled:cursor-not-allowed disabled:opacity-40"
            onClick={() =>
              handleAddExpense(
                checkedIds.length > 0 ? checkedIds : [rowMenu.rowId]
              )
            }
            title={
              checkedIds.length === 0 && isFeeRowId(rowMenu.rowId)
                ? "부대비용 행에는 부대비용을 추가할 수 없습니다"
                : checkedIds.length > 0
                  ? `체크한 ${checkedIds.length}필지 묶음에 부대비용 추가`
                  : "이 행에 부대비용 추가"
            }
          >
            <Receipt className="h-3.5 w-3.5 shrink-0" />
            {checkedIds.length > 0
              ? `부대비용 추가 (${checkedIds.length})`
              : "부대비용 추가"}
          </button>
          <div className="my-1 border-t border-border" />
          <button
            type="button"
            className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-[11px] text-rose-600 hover:bg-rose-50"
            disabled={saving}
            onClick={() => void handleDelete(rowMenu.rowId)}
          >
            <Trash2 className="h-3.5 w-3.5 shrink-0" />
            행 삭제
          </button>
        </div>
      ) : null}
    </div>
  );
}
