import * as XLSX from 'xlsx-js-style';
import { WIMS_GOJIKIND, type WimsHistoryRow, type WimsListQuery } from '@/lib/wimsTypes';
import { selectHistory } from '@/service/wimsService';

/** v6 WimsController EXCEL_COLUMNS 순서·라벨 */
const COLUMNS: {
  key: keyof WimsHistoryRow;
  label: string;
  right?: boolean;
  wide?: boolean;
}[] = [
  { key: 'gojikind', label: '고지종류' },
  { key: 'nabgiDate', label: '납기마감일' },
  { key: 'ymCustNo', label: '수용가 검침일련번호', wide: true },
  { key: 'meterYm', label: '검침년월' },
  { key: 'meterDay', label: '검침일' },
  { key: 'nowgumDate', label: '당월검침일' },
  { key: 'customerNo', label: '수용가번호' },
  { key: 'meterNo', label: '계량기번호' },
  { key: 'dongcode', label: '동코드' },
  { key: 'admDong', label: '행정동' },
  { key: 'suname', label: '수용가성명' },
  { key: 'suytelno', label: '전화번호' },
  { key: 'lostnoAddr', label: '지번주소', wide: true },
  { key: 'roadAddr', label: '도로명주소', wide: true },
  { key: 'befgumchim', label: '전월지침', right: true },
  { key: 'nowgumchim', label: '당월지침', right: true },
  { key: 'useQty', label: '사용량', right: true },
  { key: 'jojQty', label: '조정량', right: true },
  { key: 'freeQty', label: '상수도 사용료', right: true },
  { key: 'hfreeQty', label: '하수도 사용료', right: true },
  { key: 'wfreeQty', label: '물이용부담금 사용료', right: true },
  { key: 'gafreeQty', label: '상수도 가산금', right: true },
  { key: 'hgafreeQty', label: '하수도 가산금', right: true },
  { key: 'wgafreeQty', label: '물이용부담금 가산금', right: true },
  { key: 'totalQty', label: '총사용료', right: true },
  { key: 'supcode', label: '업종코드' },
  { key: 'induty', label: '업종' },
  { key: 'sgucode', label: '구경코드' },
  { key: 'diam', label: '구경', right: true },
  { key: 'areaCd', label: '구역(대블록)코드' },
  { key: 'blockName', label: '대블록' },
  { key: 'areaCd2', label: '구역(소블록)코드' },
  { key: 'blockName2', label: '소블록' },
  { key: 'jocode', label: '부과코드' },
  { key: 'delYn', label: '삭제여부' },
];

function asNumber(value: string): number | string {
  const text = value.replace(/,/g, '').trim();
  if (!text) return '';
  const n = Number(text);
  return Number.isFinite(n) ? n : value;
}

function cellValue(row: WimsHistoryRow, key: keyof WimsHistoryRow, right?: boolean): string | number {
  const raw = row[key] ?? '';
  if (key === 'gojikind') return WIMS_GOJIKIND[raw] ?? raw;
  if (right) return asNumber(raw);
  return raw;
}

export async function buildWimsExcel(query: WimsListQuery, userName: string): Promise<Buffer> {
  const rows = await selectHistory(query, 'excel');
  const lastCol = COLUMNS.length - 1;
  const header = COLUMNS.map((col) => col.label);
  const body = rows.map((row) => COLUMNS.map((col) => cellValue(row, col.key, col.right)));
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  const stamp = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`;
  const aoa: (string | number)[][] = [
    ['WIMS 검침이력', ...Array(lastCol).fill('')],
    [`담당자: ${userName || ''}`, ...Array(lastCol).fill('')],
    [stamp, ...Array(lastCol).fill('')],
    header,
    ...body,
  ];
  const sheet = XLSX.utils.aoa_to_sheet(aoa);
  sheet['!merges'] = [
    { s: { r: 0, c: 0 }, e: { r: 0, c: lastCol } },
    { s: { r: 1, c: 0 }, e: { r: 1, c: lastCol } },
    { s: { r: 2, c: 0 }, e: { r: 2, c: lastCol } },
  ];
  sheet['!cols'] = COLUMNS.map((col) => ({ wch: col.wide ? 28 : 14 }));
  sheet['!freeze'] = { xSplit: 0, ySplit: 4, topLeftCell: 'A5', activePane: 'bottomLeft', state: 'frozen' };
  const book = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(book, sheet, 'WIMS 검침이력');
  const raw = XLSX.write(book, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
  return Buffer.isBuffer(raw) ? raw : Buffer.from(raw);
}
