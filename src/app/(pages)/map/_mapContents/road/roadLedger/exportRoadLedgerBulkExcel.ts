import * as XLSX from "xlsx-js-style";
import { call } from "@/lib/api";
import { getRowValueByField } from "../../../_mapComponents/standard/defineLayerRowUtils";
import {
  formatWtlExcelAsOf,
  formatWtlExcelFileStamp,
} from "../../wtlAdmin/wtlListExcelFormat";
import { pickRoadLedgerOgcFid } from "./roadLedgerFormat";
import type { RoadLedgerMasterEntry } from "./roadLedgerMasterEntries";
import {
  blankIfDash,
  buildFacilityGroupSheet,
  buildListSheet,
  chunkArray,
  fetchAllFacilityRows,
  RDID_BATCH_SIZE,
  roadLedgerRdidSegment,
  type RoadLedgerExcelGroup,
  type RoadLedgerExcelProgress,
} from "./roadLedgerExcelSheet";

/** 도로대장 목록 1행 (목록 화면에 보이는 값 그대로) */
export type RoadLedgerBulkItem = {
  /** 목록 순번 (1부터) */
  no: number;
  ogcFid: number;
  rdid: string;
  /** 도로의 종류 (배지 문구) */
  rankLabel: string;
  /** 노선명(구간) 표시 문구 */
  title: string;
  /** 노선지정일 표시 문구 */
  dsgdate: string;
  /** 노선연장 표시 문구 */
  length: string;
};

export const BULK_LIST_SHEET_NAME = "목록";
export const BULK_MASTER_SHEET_NAME = "구간속성";
export const BULK_LINK_HEADER = "연결 도로대장";

/** 연결 열에 표시할 문구 — «순번. 노선명(구간)» */
export function bulkItemLinkLabel(item: RoadLedgerBulkItem): string {
  return `${item.no}. ${item.title}`;
}

/** 목록 항목들의 구간 속성 행(지오메트리 제외)을 나눠서 조회 → ogc_fid 별 맵 */
export async function fetchRoadLedgerMasterRowMap(
  ogcFids: number[]
): Promise<Map<number, Record<string, unknown>>> {
  const map = new Map<number, Record<string, unknown>>();
  for (const batch of chunkArray(
    [...new Set(ogcFids.filter((n) => Number.isFinite(n) && n > 0))],
    RDID_BATCH_SIZE
  )) {
    const res = await call("", "POST", {
      service: "roadLedgerService",
      action: "getRoadLedgerMasterRowsByOgcFids",
      params: { ogcFids: batch },
    });
    const data = res?.data ?? res;
    if (data?.error) throw new Error(String(data.error));
    const rows: Record<string, unknown>[] = Array.isArray(data?.rows) ? data.rows : [];
    for (const row of rows) {
      const id = pickRoadLedgerOgcFid(row);
      if (id != null) map.set(id, row);
    }
  }
  return map;
}

/**
 * 도로대장 일괄 엑셀
 * - 시트 «목록»: 목록 화면 그대로
 * - 시트 «구간속성»: 목록 항목마다 1행, 선택한 구간 속성 열
 * - 이후 구분별 시트: 연결된 시설 전체 + «연결 도로대장» 열
 * 반환: 만들어진 시트 수
 */
export async function exportRoadLedgerBulkExcel(args: {
  items: RoadLedgerBulkItem[];
  /** 목록 항목(ogcFid)별 구간 속성 전체 */
  entriesByOgcFid: Map<number, RoadLedgerMasterEntry[]>;
  /** 엑셀 열 순서대로 정리된 구간 속성 항목 */
  masterFields: { key: string; label: string }[];
  /** 선택된 구간 속성 항목 키 */
  selectedKeys: Set<string>;
  /** 시설 구분별 표(항목은 자동 결정) */
  groups: RoadLedgerExcelGroup[];
  onProgress?: (p: RoadLedgerExcelProgress) => void;
}): Promise<number> {
  const { items, entriesByOgcFid, masterFields, selectedKeys, groups, onProgress } = args;
  const asOf = formatWtlExcelAsOf();
  const wb = XLSX.utils.book_new();
  let sheetCount = 0;

  // 시트 1: 목록
  XLSX.utils.book_append_sheet(
    wb,
    buildListSheet({
      title: "도로대장 목록",
      summary: `기준일시 ${asOf} · 총 ${items.length.toLocaleString()}건`,
      headers: ["순번", "도로의 종류", "노선명(구간)", "노선지정일", "노선연장"],
      rows: items.map((it) => [String(it.no), it.rankLabel, it.title, it.dsgdate, it.length]),
    }),
    BULK_LIST_SHEET_NAME
  );
  sheetCount += 1;

  // 시트 2: 구간 속성 (목록 항목마다 1행)
  const pickFields = masterFields.filter((f) => selectedKeys.has(f.key));
  if (pickFields.length > 0) {
    const rows = items.map((it) => {
      const byKey = new Map(
        (entriesByOgcFid.get(it.ogcFid) ?? []).map((e) => [e.fieldKey.trim().toLowerCase(), e.value])
      );
      return [
        String(it.no),
        it.title,
        ...pickFields.map((f) => blankIfDash(byKey.get(f.key) ?? "")),
      ];
    });
    XLSX.utils.book_append_sheet(
      wb,
      buildListSheet({
        title: "도로대장 · 구간 속성",
        summary: `기준일시 ${asOf} · 구간 ${items.length.toLocaleString()}건 · 항목 ${pickFields.length}개`,
        headers: ["순번", "노선명(구간)", ...pickFields.map((f) => f.label)],
        rows,
      }),
      BULK_MASTER_SHEET_NAME
    );
    sheetCount += 1;
  }

  // 구분별 시설 시트: 목록 항목과의 연결 열 추가
  const labelsBySegment = new Map<string, string[]>();
  const firstNoBySegment = new Map<string, number>();
  for (const it of items) {
    const seg = roadLedgerRdidSegment(it.rdid);
    if (!seg) continue;
    labelsBySegment.set(seg, [...(labelsBySegment.get(seg) ?? []), bulkItemLinkLabel(it)]);
    if (!firstNoBySegment.has(seg)) firstNoBySegment.set(seg, it.no);
  }
  const segmentOfRow = (row: Record<string, unknown>) =>
    roadLedgerRdidSegment(getRowValueByField(row, "rdid"));

  const rdids = items.map((it) => it.rdid).filter((r) => roadLedgerRdidSegment(r) !== "");
  const tables = groups.flatMap((g) => g.tables);
  const rowsByTable = new Map<string, Record<string, unknown>[]>();
  let done = 0;
  for (const t of tables) {
    onProgress?.({ label: t.title, done, total: tables.length });
    rowsByTable.set(t.defineTableName, await fetchAllFacilityRows(rdids, t.defineTableName));
    done += 1;
    onProgress?.({ label: t.title, done, total: tables.length });
  }

  for (const g of groups) {
    if (g.tables.length === 0) continue;
    XLSX.utils.book_append_sheet(
      wb,
      buildFacilityGroupSheet({
        title: "도로대장",
        asOf,
        group: g,
        rowsByTable,
        link: {
          header: BULK_LINK_HEADER,
          of: (row) => (labelsBySegment.get(segmentOfRow(row)) ?? []).join(", "),
          order: (row) => firstNoBySegment.get(segmentOfRow(row)) ?? Number.MAX_SAFE_INTEGER,
        },
      }),
      g.groupKey
    );
    sheetCount += 1;
  }

  XLSX.writeFile(wb, `${formatWtlExcelFileStamp()}_도로대장_일괄.xlsx`);
  return sheetCount;
}
