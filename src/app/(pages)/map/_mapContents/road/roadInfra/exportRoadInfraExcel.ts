import { call } from "@/lib/api";
import {
  formatDefineFieldDisplayValue,
  type DefineCodeRow,
} from "@/lib/defineLayerCodeDisplay";
import {
  getDefineFieldDisplayLabel,
  getRowValueByField,
  type DefineFieldLike,
} from "../../../_mapComponents/standard/defineLayerRowUtils";
import {
  formatWtlExcelFileStamp,
  writeWtlListExcelWorkbook,
} from "../../wtlAdmin/wtlListExcelFormat";

/** 서버 조회 1회 최대 건수 (standardService 의 상한과 동일) */
const FETCH_CHUNK = 2000;
/** 무한 반복 방지용 안전 상한 */
const MAX_EXPORT_ROWS = 200_000;

export type RoadInfraExcelSource = {
  /** 실제 조회 테이블명 */
  physicalTableName: string;
  schema: string;
  rowFilterSql?: string | null;
  /** 도형·행정경계 공간필터 (EPSG:5181 WKT) */
  spatialWkt?: string | null;
};

/** 레이어 전체 행을 나눠서 조회 (현재 조건: 공간필터·행 필터 반영) */
export async function fetchRoadInfraExportRows(
  src: RoadInfraExcelSource,
  onProgress?: (loaded: number, total: number) => void
): Promise<Record<string, unknown>[]> {
  const all: Record<string, unknown>[] = [];
  let total = 0;
  let offset = 0;

  while (all.length < MAX_EXPORT_ROWS) {
    const res = await call("", "POST", {
      service: "standardService",
      action: "getTableData",
      params: {
        table: src.physicalTableName,
        schema: src.schema,
        limit: FETCH_CHUNK,
        offset,
        ...(src.spatialWkt ? { spatialWkt: src.spatialWkt, spatialSrid: 5181 } : {}),
        ...(src.rowFilterSql ? { rowFilter: src.rowFilterSql } : {}),
      },
    });
    const data = res?.data ?? res;
    if (data?.error) throw new Error(String(data.error));
    const rows: Record<string, unknown>[] = Array.isArray(data?.rows) ? data.rows : [];
    if (typeof data?.total === "number") total = data.total;
    all.push(...rows);
    offset += rows.length;
    onProgress?.(all.length, total);
    if (rows.length === 0 || all.length >= total) break;
  }
  return all;
}

/** 선택한 항목(순서 유지)만 담아 엑셀 저장. 저장한 건수 반환 */
export async function exportRoadInfraExcel(args: {
  source: RoadInfraExcelSource;
  /** 시설 한글명 — 제목·시트명·파일명 */
  layerName: string;
  /** 엑셀에 담을 항목 (체크한 순서·정의 순서 그대로) */
  fields: DefineFieldLike[];
  codesByField: Record<string, DefineCodeRow[]>;
  onProgress?: (loaded: number, total: number) => void;
}): Promise<number> {
  const { source, layerName, fields, codesByField, onProgress } = args;
  if (fields.length === 0) return 0;

  const rows = await fetchRoadInfraExportRows(source, onProgress);

  const headers = fields.map((f) =>
    getDefineFieldDisplayLabel(String(f.define_field_name ?? "").trim(), f.define_field_kor_name)
  );
  const body = rows.map((row) =>
    fields.map((f) => {
      const key = String(f.define_field_name ?? "").trim();
      return formatDefineFieldDisplayValue(
        getRowValueByField(row, key),
        f.define_field_type,
        codesByField[key.toLowerCase()],
        ""
      );
    })
  );

  const label = layerName.trim() || "시설";
  const fileLabel = label.replace(/[\\/:*?"<>|]/g, "_");
  writeWtlListExcelWorkbook({
    sheets: [{ sheetName: label, title: label, headers, rows: body }],
    fileName: `${formatWtlExcelFileStamp()}_${fileLabel}.xlsx`,
  });
  return rows.length;
}
