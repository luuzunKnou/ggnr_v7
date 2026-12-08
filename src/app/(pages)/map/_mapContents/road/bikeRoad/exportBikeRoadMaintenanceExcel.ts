import * as XLSX from "xlsx-js-style";
import {
  BIKE_ROAD_MAINTENANCE_COLUMNS,
  bikeRoadMaintenanceCellValue,
  sumBikeRoadMaintenanceLength,
  type BikeRoadMaintenanceRow,
} from "./bikeRoadMaintenance";

/** 엑셀 양식 — 제목 줄 · 합계 2줄 · 머리글 · 구간별 줄 (기준 양식: 자전거도로 정비내역) */
const TITLE = "자전거도로 정비내역";
const TITLE_FILL = "C6E0B4";
const HEADER_FILL = "E7E6E6";
const GRID = { style: "thin", color: { rgb: "7F7F7F" } };
const BORDER = { top: GRID, bottom: GRID, left: GRID, right: GRID };
const KIND_FONT: Record<string, string> = { 도로: "2F5597", 하천: "548235" };

const ROW_TITLE = 0;
const ROW_SUM_ROUTE = 1;
const ROW_SUM_SEG = 2;
const ROW_HEADER = 3;
const ROW_BODY = 4;

/** 현재 정비내역 표(노선 선택·검색 반영)를 엑셀로 내려받기 */
export function exportBikeRoadMaintenanceExcel(
  rows: BikeRoadMaintenanceRow[],
  fileName?: string
) {
  const cols = BIKE_ROAD_MAINTENANCE_COLUMNS;
  const last = cols.length - 1;
  const routeCount = new Set(rows.map((r) => r.routeId)).size;
  const total = sumBikeRoadMaintenanceLength(rows);

  const aoa: (string | number)[][] = [];
  aoa.push([TITLE, ...Array(last).fill("")]);
  aoa.push(
    cols.map((c) =>
      c.id === "serialNo" ? "합 계" : c.id === "segmentName" ? routeCount : c.id === "lengthKm" ? total : ""
    )
  );
  aoa.push(cols.map((c) => (c.id === "serialNo" ? rows.length : "")));
  aoa.push(cols.map((c) => c.label));
  for (const r of rows) {
    aoa.push(
      cols.map((c) => {
        const v = bikeRoadMaintenanceCellValue(r, c);
        if (c.id === "lengthKm") {
          const n = Number(v);
          return v !== "" && Number.isFinite(n) ? n : v;
        }
        return v;
      })
    );
  }

  const ws = XLSX.utils.aoa_to_sheet(aoa);
  const range = XLSX.utils.decode_range(ws["!ref"] ?? "A1");
  range.e.c = last;
  range.e.r = Math.max(range.e.r, ROW_BODY + rows.length - 1);
  ws["!ref"] = XLSX.utils.encode_range(range);

  // 칸마다 스타일 지정 — 빈 칸도 테두리를 그리도록 모든 칸을 채운다
  for (let R = 0; R <= range.e.r; R++) {
    for (let C = 0; C <= last; C++) {
      const addr = XLSX.utils.encode_cell({ r: R, c: C });
      const cell = (ws[addr] ?? { t: "s", v: "" }) as XLSX.CellObject & { s?: object; z?: string };
      ws[addr] = cell;
      const col = cols[C];
      const center = col.align !== "left";
      const base = {
        border: BORDER,
        alignment: { horizontal: center ? "center" : "left", vertical: "center", wrapText: R === ROW_HEADER },
        font: { sz: 10 } as Record<string, unknown>,
      };

      if (R === ROW_TITLE) {
        cell.s = {
          ...base,
          font: { bold: true, sz: 16 },
          fill: { patternType: "solid", fgColor: { rgb: TITLE_FILL } },
          alignment: { horizontal: "center", vertical: "center" },
        };
      } else if (R === ROW_SUM_ROUTE || R === ROW_SUM_SEG) {
        cell.s = { ...base, font: { bold: true, sz: 10 } };
        if (C === 2 && R === ROW_SUM_ROUTE) cell.z = '#,##0"노선"';
        if (C === 6 && R === ROW_SUM_ROUTE) cell.z = "0.00";
        if (C === 0 && R === ROW_SUM_SEG) cell.z = '#,##0"구간"';
      } else if (R === ROW_HEADER) {
        cell.s = {
          ...base,
          font: { bold: true, sz: 10 },
          fill: { patternType: "solid", fgColor: { rgb: HEADER_FILL } },
          alignment: { horizontal: "center", vertical: "center", wrapText: true },
        };
      } else {
        const r = rows[R - ROW_BODY];
        const kind = r ? r.values.category : "";
        const color = kind ? KIND_FONT[kind] : undefined;
        cell.s = {
          ...base,
          font: color ? { sz: 10, color: { rgb: color } } : { sz: 10 },
        };
        if (col.id === "lengthKm") cell.z = "0.00";
      }
    }
  }

  // 시트 여백 — 제목 줄 병합, 머리글 필터(드롭다운), 행 높이
  ws["!merges"] = [{ s: { r: ROW_TITLE, c: 0 }, e: { r: ROW_TITLE, c: last } }];
  ws["!autofilter"] = {
    ref: XLSX.utils.encode_range({
      s: { r: ROW_HEADER, c: 0 },
      e: { r: ROW_HEADER + rows.length, c: last },
    }),
  };
  ws["!rows"] = [{ hpt: 28 }, { hpt: 18 }, { hpt: 18 }, { hpt: 30 }];
  ws["!cols"] = cols.map((c) => ({ wpx: c.widthPx }));

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "정비내역");

  const now = new Date();
  const stamp = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, "0")}${String(
    now.getDate()
  ).padStart(2, "0")}`;
  XLSX.writeFile(wb, fileName ?? `자전거도로_정비내역_${stamp}.xlsx`);
}
