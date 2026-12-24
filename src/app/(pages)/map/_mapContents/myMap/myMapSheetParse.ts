/**
 * 나의지도 엑셀·CSV 시트 읽기.
 * - 병합 셀은 왼쪽 위 값으로 채운다 (세로 병합 머리글 «연번», 가로 병합 «점용 위치» 등)
 * - 빈 행을 지우지 않아 행 번호가 엑셀 행 번호와 같다
 * - 머리글은 시작 행 + 줄 수(1~3)로 합친다 (dev 엑셀 위저드의 «필드명 2행·3행 합침»)
 * - 합계·소계 행은 데이터에서 뺀다
 */
import * as XLSX from 'xlsx';

export type SheetGrid = {
  /** 시트 값 (병합 채움, 빈 행 포함). rows[i] 는 엑셀 (rowOffset + i + 1) 행 */
  rows: string[][];
  rowOffset: number;
  merges: XLSX.Range[];
};

export type GridTable = {
  columns: string[];
  rows: string[][];
  /** rows[i] 의 엑셀 행 번호 */
  rowNos: number[];
  totalCount: number;
  /** 합계·소계 등으로 판단해 뺀 행 수 */
  excludedSummary: number;
};

export function readSheetGrid(wb: XLSX.WorkBook, sheetName: string): SheetGrid {
  const ws = wb.Sheets[sheetName];
  if (!ws || !ws['!ref']) return { rows: [], rowOffset: 0, merges: [] };
  const range = XLSX.utils.decode_range(ws['!ref']);
  const raw = XLSX.utils.sheet_to_json(ws, { header: 1, defval: '', raw: false, blankrows: true }) as unknown[][];
  const rows = raw.map((r) => r.map((v) => String(v ?? '').trim()));
  const merges = (ws['!merges'] ?? []) as XLSX.Range[];
  for (const m of merges) {
    const r0 = m.s.r - range.s.r;
    const c0 = m.s.c - range.s.c;
    const v = rows[r0]?.[c0] ?? '';
    if (!v) continue;
    for (let r = r0; r <= m.e.r - range.s.r; r++) {
      if (!rows[r]) rows[r] = [];
      for (let c = c0; c <= m.e.c - range.s.c; c++) {
        if (!rows[r]![c]) rows[r]![c] = v;
      }
    }
  }
  return { rows, rowOffset: range.s.r, merges };
}

const distinctNonEmpty = (row: string[] | undefined) => new Set((row ?? []).filter(Boolean)).size;

/** 데이터 행이 가장 많은 시트 (제목·메모 시트를 피한다) */
export function pickDefaultSheet(wb: XLSX.WorkBook): string {
  let best = wb.SheetNames[0] ?? '';
  let bestCount = -1;
  for (const name of wb.SheetNames) {
    const g = readSheetGrid(wb, name);
    const count = g.rows.filter((r) => distinctNonEmpty(r) >= 2).length;
    if (count > bestCount) {
      bestCount = count;
      best = name;
    }
  }
  return best;
}

/**
 * 머리글 추천. 앞 10행 중 서로 다른 값이 가장 많은 행(제목처럼 병합으로 같은 값만 채워진 행은 낮게 나온다).
 * 그 행과 윗행이 세로 병합으로 이어져 있으면 윗행부터 2행 합침.
 * @returns start = rows 인덱스(0부터), lines = 1~3
 */
export function suggestHeader(grid: SheetGrid): { start: number; lines: 1 | 2 | 3 } {
  const limit = Math.min(10, grid.rows.length);
  let best = 0;
  let bestScore = -1;
  for (let i = 0; i < limit; i++) {
    const sc = distinctNonEmpty(grid.rows[i]);
    if (sc > bestScore) {
      bestScore = sc;
      best = i;
    }
  }
  const sheetRow = best + grid.rowOffset;
  const linkedAbove =
    best > 0 &&
    grid.merges.some((m) => m.s.r === sheetRow - 1 && m.e.r >= sheetRow) &&
    distinctNonEmpty(grid.rows[best - 1]) >= 2;
  return linkedAbove ? { start: best - 1, lines: 2 } : { start: best, lines: 1 };
}

const SUMMARY_RE = /^(?:합\s*계|소\s*계|총\s*계|누\s*계|총\s*합\s*계|계|합)$/;

/** 머리글 start~start+lines-1 행을 합쳐 열 이름을 만들고, 그 아래를 데이터로 쓴다 */
export function buildGridTable(grid: SheetGrid, start: number, lines: number): GridTable {
  const headerRows = grid.rows.slice(start, start + lines);
  const dataRows = grid.rows.slice(start + lines);
  // Math.max(...배열) 은 행이 많으면(약 10만 행 이상) 콜 스택을 넘긴다 — 반복문으로
  let width = 0;
  for (const r of headerRows) if (r.length > width) width = r.length;
  for (const r of dataRows) if (r.length > width) width = r.length;
  const seen = new Map<string, number>();
  const columns = Array.from({ length: width }, (_, c) => {
    // 같은 값이 위아래로 이어지면(세로 병합) 한 번만
    const parts: string[] = [];
    for (const r of headerRows) {
      const v = r[c] ?? '';
      if (v && parts[parts.length - 1] !== v) parts.push(v);
    }
    const base = parts.join(' ').trim() || `열${c + 1}`;
    const n = (seen.get(base) ?? 0) + 1;
    seen.set(base, n);
    return n === 1 ? base : `${base}_${n}`;
  });
  const rows: string[][] = [];
  const rowNos: number[] = [];
  let excludedSummary = 0;
  dataRows.forEach((r, i) => {
    const cells = Array.from({ length: width }, (_, c) => r[c] ?? '');
    const filled = cells.filter(Boolean);
    if (filled.length === 0) return;
    const first = filled[0]!.replace(/\s/g, '');
    if (SUMMARY_RE.test(first) && filled.length <= Math.max(2, Math.ceil(width * 0.4))) {
      excludedSummary++;
      return;
    }
    rows.push(cells);
    rowNos.push(grid.rowOffset + start + lines + i + 1);
  });
  return { columns, rows, rowNos, totalCount: rows.length, excludedSummary };
}

/** 머리글 시작 행 선택지 (앞 10행, 엑셀 행 번호와 미리보기 글자) */
export function headerRowOptions(grid: SheetGrid): Array<{ index: number; rowNo: number; preview: string }> {
  return grid.rows.slice(0, 10).map((r, i) => ({
    index: i,
    rowNo: grid.rowOffset + i + 1,
    preview: [...new Set(r.filter(Boolean))].slice(0, 4).join(', '),
  }));
}
