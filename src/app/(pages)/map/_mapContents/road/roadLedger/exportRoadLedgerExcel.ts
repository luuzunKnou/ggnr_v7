import * as XLSX from "xlsx-js-style";
import {
  formatWtlExcelAsOf,
  formatWtlExcelFileStamp,
} from "../../wtlAdmin/wtlListExcelFormat";
import type { RoadLedgerMasterEntry } from "./roadLedgerMasterEntries";
import {
  blankIfDash,
  buildFacilityGroupSheet,
  fetchAllFacilityRows,
  newSheet,
  pushRow,
  safeFileTitle,
  toWorksheet,
  type RoadLedgerExcelGroup,
  type RoadLedgerExcelProgress,
} from "./roadLedgerExcelSheet";

export type { RoadLedgerExcelGroup, RoadLedgerExcelProgress } from "./roadLedgerExcelSheet";
export type RoadLedgerExcelMasterEntry = RoadLedgerMasterEntry;

const MASTER_SHEET_NAME = "구간속성";

/**
 * 도로대장 상세 엑셀 — 첫 시트 «구간속성»(선택한 항목), 이후 구분별 시트.
 * 시설은 항목 선택 없이 레이어 설정에서 체크된 항목을 모두 담는다.
 * 반환: 만들어진 시트 수
 */
export async function exportRoadLedgerExcel(args: {
  rdid: string;
  roadTitle: string;
  /** 구간 속성 중 선택된 항목 */
  master: RoadLedgerExcelMasterEntry[];
  /** 시설 구분별 표(항목은 자동 결정) */
  groups: RoadLedgerExcelGroup[];
  onProgress?: (p: RoadLedgerExcelProgress) => void;
}): Promise<number> {
  const { rdid, roadTitle, master, groups, onProgress } = args;
  const asOf = formatWtlExcelAsOf();
  const title = roadTitle.trim() || "도로대장";
  const wb = XLSX.utils.book_new();
  let sheetCount = 0;

  if (master.length > 0) {
    const s = newSheet(`${title} · 구간 속성`, `기준일시 ${asOf} · 항목 ${master.length}개`);
    pushRow(s, "header", ["항목", "값"]);
    for (const m of master) pushRow(s, "label", [m.label, blankIfDash(m.value)]);
    XLSX.utils.book_append_sheet(wb, toWorksheet(s), MASTER_SHEET_NAME);
    sheetCount += 1;
  }

  const jobs = groups.flatMap((g) => g.tables);
  let done = 0;
  const rowsByTable = new Map<string, Record<string, unknown>[]>();
  for (const t of jobs) {
    onProgress?.({ label: t.title, done, total: jobs.length });
    rowsByTable.set(t.defineTableName, await fetchAllFacilityRows([rdid], t.defineTableName));
    done += 1;
    onProgress?.({ label: t.title, done, total: jobs.length });
  }

  for (const g of groups) {
    if (g.tables.length === 0) continue;
    XLSX.utils.book_append_sheet(
      wb,
      buildFacilityGroupSheet({ title, asOf, group: g, rowsByTable }),
      g.groupKey
    );
    sheetCount += 1;
  }

  if (sheetCount === 0) return 0;
  XLSX.writeFile(wb, `${formatWtlExcelFileStamp()}_${safeFileTitle(title)}_도로대장.xlsx`);
  return sheetCount;
}
