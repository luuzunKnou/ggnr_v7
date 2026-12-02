import * as XLSX from "xlsx-js-style";
import { call } from "@/lib/api";
import {
  formatDefineFieldDisplayValue,
  type DefineCodeRow,
} from "@/lib/defineLayerCodeDisplay";
import { isLayerExtraFieldName } from "@/lib/layerExtraField";
import {
  defineFieldIdxNum,
  getDefineFieldDisplayLabel,
  getRowValueByField,
  isDefineFieldFlagTrue,
  isGeomLikeDefineFieldName,
  uniqueDefineLayerFields,
  type DefineFieldLike,
} from "../../../_mapComponents/standard/defineLayerRowUtils";
import { loadWtlDefineDisplayBundle } from "../../wtlAdmin/networkMap/wtlNetworkDefineDisplayCache";
import {
  ROAD_LEDGER_RDID_JOIN_SEGMENT_LEN,
  ROAD_LEDGER_RDID_LAYER_LEN,
  ROAD_LEDGER_RDID_MIN_LEN_FOR_FACILITY_JOIN,
  type RoadLedgerDocButtonKey,
} from "./roadLedgerDocLayerMap";

/* ───────────── 공통 타입 ───────────── */

export type RoadLedgerExcelTable = {
  defineTableName: string;
  title: string;
  /** 레이어 설정에서 하나라도 체크된 항목 (정의 순서) */
  fields: DefineFieldLike[];
  codesByField: Record<string, DefineCodeRow[]>;
  /** 연결된 전체 건수 */
  total: number;
};

export type RoadLedgerExcelGroup = {
  groupKey: RoadLedgerDocButtonKey;
  tables: RoadLedgerExcelTable[];
};

export type RoadLedgerExcelProgress = { label: string; done: number; total: number };

/** 서버 조회 1회 건수 (서버 상한 2000 이하) */
const FETCH_CHUNK = 1000;
/** 한 시설 종류에서 담을 수 있는 최대 행 수 — 넘으면 오류(잘림 방지) */
const MAX_ROWS_PER_TABLE = 200_000;
/** 서버 호출 1회에 넘기는 구간(RDID) 수 */
export const RDID_BATCH_SIZE = 500;

/* ───────────── 구간 키 ───────────── */

/** 시설 연결에 쓰는 구간 키(RDID 4~19번째 글자). RDID 가 짧으면 빈 문자열 */
export function roadLedgerRdidSegment(rdid: unknown): string {
  const t = String(rdid ?? "").trim();
  if (t.length < ROAD_LEDGER_RDID_MIN_LEN_FOR_FACILITY_JOIN) return "";
  return t.slice(
    ROAD_LEDGER_RDID_LAYER_LEN,
    ROAD_LEDGER_RDID_LAYER_LEN + ROAD_LEDGER_RDID_JOIN_SEGMENT_LEN
  );
}

export function chunkArray<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

/* ───────────── 시설 항목·자료 조회 ───────────── */

function isUsableFacilityField(f: DefineFieldLike): boolean {
  const name = String(f.define_field_name ?? "").trim();
  return Boolean(name) && !isGeomLikeDefineFieldName(name) && !isLayerExtraFieldName(name);
}

/**
 * 시설 엑셀에 담을 항목 — 레이어 설정에서 제목/목록/상세목록/상세보기 중 하나라도 체크된 항목.
 * 체크된 항목이 하나도 없는 시설은 비어 보이지 않도록 전체 항목을 사용한다.
 */
export function pickFacilityExportFields(all: DefineFieldLike[]): DefineFieldLike[] {
  const usable = uniqueDefineLayerFields(all)
    .filter(isUsableFacilityField)
    .sort((a, b) => defineFieldIdxNum(a) - defineFieldIdxNum(b));
  const checked = usable.filter((f) => {
    const flags = f as DefineFieldLike & { define_field_show_detail_list?: unknown };
    return (
      isDefineFieldFlagTrue(flags.define_field_show_title) ||
      isDefineFieldFlagTrue(flags.define_field_show_list) ||
      isDefineFieldFlagTrue(flags.define_field_show_detail_list) ||
      isDefineFieldFlagTrue(flags.define_field_show_detail)
    );
  });
  return checked.length > 0 ? checked : usable;
}

type ExportTablesResponse = {
  groups?: { groupKey: RoadLedgerDocButtonKey; tables: { defineTableName: string; title: string; total: number }[] }[];
  error?: string;
};

/**
 * 대상 구간(RDID 목록)에 연결된 시설 종류와 엑셀 항목을 구한다. 구간이 많으면 나눠 조회해 건수를 합산한다.
 * 자료가 없는 시설 종류는 제외.
 */
export async function loadRoadLedgerFacilityExportGroups(rdids: string[]): Promise<RoadLedgerExcelGroup[]> {
  const valid = [...new Set(rdids.map((r) => String(r ?? "").trim()).filter(Boolean))].filter(
    (r) => roadLedgerRdidSegment(r) !== ""
  );
  if (valid.length === 0) return [];

  const merged = new Map<RoadLedgerDocButtonKey, Map<string, { title: string; total: number }>>();
  const order: RoadLedgerDocButtonKey[] = [];
  for (const batch of chunkArray(valid, RDID_BATCH_SIZE)) {
    const res = await call("", "POST", {
      service: "roadLedgerService",
      action: "getRoadLedgerFacilityExportTables",
      params: { rdids: batch },
    });
    const data = (res?.data ?? res) as ExportTablesResponse;
    if (data?.error) throw new Error(String(data.error));
    for (const g of data?.groups ?? []) {
      let tables = merged.get(g.groupKey);
      if (!tables) {
        tables = new Map();
        merged.set(g.groupKey, tables);
        order.push(g.groupKey);
      }
      for (const t of g.tables) {
        const cur = tables.get(t.defineTableName);
        if (cur) cur.total += t.total;
        else tables.set(t.defineTableName, { title: t.title, total: t.total });
      }
    }
  }

  const names = [...merged.values()].flatMap((m) => [...m.keys()]);
  const bundles = new Map(
    await Promise.all(names.map(async (tn) => [tn, await loadWtlDefineDisplayBundle(tn)] as const))
  );

  const groups: RoadLedgerExcelGroup[] = [];
  for (const groupKey of order) {
    const tables: RoadLedgerExcelTable[] = [];
    for (const [defineTableName, info] of merged.get(groupKey)!) {
      const b = bundles.get(defineTableName);
      const fields = pickFacilityExportFields(b?.fields ?? []);
      if (fields.length === 0) continue;
      tables.push({
        defineTableName,
        title: info.title,
        fields,
        codesByField: b?.codesByField ?? {},
        total: info.total,
      });
    }
    if (tables.length > 0) groups.push({ groupKey, tables });
  }
  return groups;
}

/** 시설 종류 하나의 연결 행 전체를 나눠서 조회 (구간이 많으면 구간 묶음별로도 나눔) */
export async function fetchAllFacilityRows(
  rdids: string[],
  defineTableName: string
): Promise<Record<string, unknown>[]> {
  const all: Record<string, unknown>[] = [];
  for (const batch of chunkArray(rdids, RDID_BATCH_SIZE)) {
    let total = 0;
    let offset = 0;
    let got = 0;
    for (;;) {
      const res = await call("", "POST", {
        service: "roadLedgerService",
        action: "getRoadLedgerFacilityExportRows",
        params: { rdids: batch, defineTableName, offset, limit: FETCH_CHUNK },
      });
      const data = res?.data ?? res;
      if (data?.error) throw new Error(String(data.error));
      const rows: Record<string, unknown>[] = Array.isArray(data?.rows) ? data.rows : [];
      if (typeof data?.total === "number") total = data.total;
      all.push(...rows);
      got += rows.length;
      offset += rows.length;
      if (all.length > MAX_ROWS_PER_TABLE) {
        throw new Error("시설 자료가 너무 많아 엑셀로 만들 수 없습니다. 구간을 줄여 다시 시도하세요.");
      }
      if (rows.length === 0 || got >= total) break;
    }
  }
  return all;
}

/* ───────────── 시트 스타일·빌더 ───────────── */

/** 열 너비 상한(문자 수) — 이보다 긴 값은 줄바꿈 */
const MAX_COL_WCH = 40;
const MIN_COL_WCH = 8;

const GRID = { style: "thin", color: { rgb: "BFBFBF" } };
const BORDER = { top: GRID, bottom: GRID, left: GRID, right: GRID };
const solid = (rgb: string) => ({ patternType: "solid", fgColor: { rgb } });
const FILL_SHEET_TITLE = solid("1F4E78");
const FILL_TABLE_TITLE = solid("DDEBF7");
const FILL_HEADER = solid("F2F2F2");
const FILL_LABEL = solid("F2F2F2");

export type RowKind =
  | "title"
  | "summary"
  | "tableTitle"
  | "header"
  | "body"
  | "label" // 항목/값 형태 본문 (첫 칸 라벨)
  | "blank";

export type SheetBuild = {
  aoa: string[][];
  kinds: RowKind[];
  /** 행이 차지하는 열 수 (제목 줄은 표 열 수만큼 병합·채움) */
  spans: number[];
};

export function blankIfDash(v: string): string {
  return v === "—" ? "" : v;
}

/** 한글 등 전각 문자는 폭 2로 계산 */
function displayWidth(v: string): number {
  let w = 0;
  for (const ch of v) w += ch.charCodeAt(0) > 0x7f ? 2 : 1;
  return w;
}

/** 시트 머리: 제목 · 기준일시/요약 · 빈 줄 */
export function newSheet(title: string, summary: string): SheetBuild {
  return {
    aoa: [[title], [summary], []],
    kinds: ["title", "summary", "blank"],
    spans: [0, 0, 0],
  };
}

export function pushRow(s: SheetBuild, kind: RowKind, cells: string[], span?: number) {
  s.aoa.push(cells);
  s.kinds.push(kind);
  s.spans.push(span ?? cells.length);
}

export function toWorksheet(s: SheetBuild): XLSX.WorkSheet {
  const tableCols = Math.max(
    1,
    ...s.aoa.map((row, r) => (s.kinds[r] === "title" || s.kinds[r] === "summary" ? 0 : row.length))
  );
  const ws = XLSX.utils.aoa_to_sheet(s.aoa);

  // 열 너비 — 제목·요약 줄은 제외하고 표 머리글·본문 기준
  const widths = Array.from({ length: tableCols }, () => MIN_COL_WCH);
  s.aoa.forEach((row, r) => {
    const kind = s.kinds[r]!;
    if (kind !== "header" && kind !== "body" && kind !== "label") return;
    row.forEach((cell, c) => {
      widths[c] = Math.min(MAX_COL_WCH, Math.max(widths[c]!, displayWidth(String(cell ?? "")) + 2));
    });
  });
  // 표가 좁아 병합한 제목·요약 줄이 잘리면 마지막 열을 넓힘
  const topNeed = Math.max(
    0,
    ...s.aoa.map((row, r) =>
      s.kinds[r] === "title" || s.kinds[r] === "summary" ? displayWidth(String(row[0] ?? "")) + 4 : 0
    )
  );
  const widthSum = widths.reduce((a, b) => a + b, 0);
  if (widthSum < topNeed) widths[tableCols - 1] = widths[tableCols - 1]! + (topNeed - widthSum);
  ws["!cols"] = widths.map((wch) => ({ wch }));

  const merges: XLSX.Range[] = [];
  const heights: XLSX.RowInfo[] = [];

  s.aoa.forEach((_, r) => {
    const kind = s.kinds[r]!;
    if (kind === "blank") return;

    const isTop = kind === "title" || kind === "summary";
    const span = isTop ? tableCols : s.spans[r]!;
    if ((isTop || kind === "tableTitle") && span > 1) {
      merges.push({ s: { r, c: 0 }, e: { r, c: span - 1 } });
    }

    for (let c = 0; c < span; c++) {
      const addr = XLSX.utils.encode_cell({ r, c });
      const cell = (ws[addr] ?? { t: "s", v: "" }) as XLSX.CellObject & { s?: object };
      ws[addr] = cell;
      if (kind === "title") {
        cell.s = {
          font: { bold: true, sz: 14, color: { rgb: "FFFFFF" } },
          fill: FILL_SHEET_TITLE,
          alignment: { horizontal: "left", vertical: "center", indent: 1 },
        };
      } else if (kind === "summary") {
        cell.s = {
          font: { sz: 10, color: { rgb: "595959" } },
          alignment: { horizontal: "left", vertical: "center", indent: 1 },
        };
      } else if (kind === "tableTitle") {
        cell.s = {
          font: { bold: true, sz: 11 },
          fill: FILL_TABLE_TITLE,
          border: BORDER,
          alignment: { horizontal: "left", vertical: "center", indent: 1 },
        };
      } else if (kind === "header") {
        cell.s = {
          font: { bold: true, sz: 10 },
          fill: FILL_HEADER,
          border: BORDER,
          alignment: { horizontal: "center", vertical: "center", wrapText: true },
        };
      } else if (kind === "label" && c === 0) {
        cell.s = {
          font: { bold: true, sz: 10 },
          fill: FILL_LABEL,
          border: BORDER,
          alignment: { horizontal: "left", vertical: "center", wrapText: true },
        };
      } else {
        cell.s = {
          font: { sz: 10 },
          border: BORDER,
          alignment: { horizontal: "left", vertical: "center", wrapText: true },
        };
      }
    }
    if (kind === "title") heights[r] = { hpt: 26 };
    else if (kind === "tableTitle") heights[r] = { hpt: 22 };
    else if (kind === "header") heights[r] = { hpt: 22 };
  });

  ws["!merges"] = merges;
  ws["!rows"] = heights;
  return ws;
}

/** 시트 한 장 = 목록형 표 하나 (제목 · 요약 · 머리글 · 본문) */
export function buildListSheet(args: {
  title: string;
  summary: string;
  headers: string[];
  rows: string[][];
}): XLSX.WorkSheet {
  const s = newSheet(args.title, args.summary);
  pushRow(s, "header", args.headers);
  for (const r of args.rows) pushRow(s, "body", r);
  return toWorksheet(s);
}

/** 시설 구분 시트 연결 열 — 일괄 다운로드에서 «어느 목록 항목의 시설인지» 표시 */
export type FacilityLinkColumn = {
  header: string;
  of: (row: Record<string, unknown>) => string;
  /** 같은 표 안 정렬 순서(목록 순서). 없으면 조회 순서 유지 */
  order?: (row: Record<string, unknown>) => number;
};

/** 시설 구분 시트: 시설 종류별 표를 위에서 아래로 이어붙임 */
export function buildFacilityGroupSheet(args: {
  title: string;
  asOf: string;
  group: RoadLedgerExcelGroup;
  rowsByTable: Map<string, Record<string, unknown>[]>;
  link?: FacilityLinkColumn;
}): XLSX.WorkSheet {
  const { group, rowsByTable, link } = args;
  const totalRows = group.tables.reduce((sum, t) => sum + (rowsByTable.get(t.defineTableName)?.length ?? 0), 0);
  const s = newSheet(
    `${args.title} · ${group.groupKey}`,
    `기준일시 ${args.asOf} · 시설 ${group.tables.length}종 · 총 ${totalRows.toLocaleString()}건`
  );
  group.tables.forEach((t, idx) => {
    let rows = rowsByTable.get(t.defineTableName) ?? [];
    if (link?.order) {
      const order = link.order;
      rows = rows
        .map((row, i) => ({ row, i, o: order(row) }))
        .sort((a, b) => a.o - b.o || a.i - b.i)
        .map((x) => x.row);
    }
    if (idx > 0) pushRow(s, "blank", []);
    const colCount = t.fields.length + (link ? 1 : 0);
    pushRow(s, "tableTitle", [`${t.title} (${rows.length.toLocaleString()}건)`], colCount);
    pushRow(s, "header", [
      ...(link ? [link.header] : []),
      ...t.fields.map((f) =>
        getDefineFieldDisplayLabel(String(f.define_field_name ?? "").trim(), f.define_field_kor_name)
      ),
    ]);
    for (const row of rows) {
      pushRow(s, "body", [
        ...(link ? [link.of(row)] : []),
        ...t.fields.map((f) => {
          const key = String(f.define_field_name ?? "").trim();
          return formatDefineFieldDisplayValue(
            getRowValueByField(row, key),
            f.define_field_type,
            t.codesByField[key.toLowerCase()],
            ""
          );
        }),
      ]);
    }
  });
  return toWorksheet(s);
}

/** 파일명에 쓸 수 없는 문자 치환 */
export function safeFileTitle(title: string): string {
  return title.replace(/[\\/:*?"<>|]/g, "_");
}
