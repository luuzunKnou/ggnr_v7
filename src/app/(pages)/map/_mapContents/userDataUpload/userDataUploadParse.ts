import * as XLSX from 'xlsx';
import { detectDbfEncoding as detectDbfEncodingShared } from '@/lib/dbfEncoding';
import {
  EXCEL_EXTS,
  SHP_PART_EXTS,
  type ExcelLocationMode,
  type ShpPartExt,
  type UploadCrsCode,
  type UploadEncoding,
  UPLOAD_CRS_OPTIONS,
} from './userDataUploadConfig';

/** 개별 파일과 zip 내부 항목을 같은 방식으로 읽기 위한 래퍼 */
export type UploadSource = {
  path: string;
  name: string;
  ext: string;
  size: number;
  read: (maxBytes?: number) => Promise<Uint8Array>;
};

export type ShpDataset = {
  key: string;
  name: string;
  parts: Partial<Record<ShpPartExt, UploadSource>>;
};

export type UploadDetectResult =
  | { kind: 'shp'; datasets: ShpDataset[]; ignored: string[] }
  | { kind: 'excel'; file: UploadSource; ignored: string[] }
  | { kind: 'none'; message: string; ignored: string[] };

function splitExt(name: string): { base: string; ext: string } {
  const dot = name.lastIndexOf('.');
  if (dot <= 0) return { base: name, ext: '' };
  return { base: name.slice(0, dot), ext: name.slice(dot + 1).toLowerCase() };
}

function decodeText(bytes: Uint8Array, encoding: UploadEncoding): string {
  return new TextDecoder(encoding).decode(bytes);
}

/** 엄격한 UTF-8 판정. 잘린 끝부분(멀티바이트 중간)은 허용한다 */
function isValidUtf8(bytes: Uint8Array): boolean {
  try {
    new TextDecoder('utf-8', { fatal: true }).decode(bytes, { stream: true });
    return true;
  } catch {
    return false;
  }
}
function hasHighBit(bytes: Uint8Array): boolean {
  for (let i = 0; i < bytes.length; i++) if (bytes[i]! >= 0x80) return true;
  return false;
}
/** BOM → 유효한 UTF-8 → 그 외는 CP949(euc-kr) 순으로 텍스트를 해석한다 */
export function decodeTextAuto(bytes: Uint8Array): string {
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) {
    return new TextDecoder('utf-16le').decode(bytes.subarray(2));
  }
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    return new TextDecoder('utf-16be').decode(bytes.subarray(2));
  }
  if (bytes.length >= 3 && bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) {
    return new TextDecoder('utf-8').decode(bytes.subarray(3));
  }
  return decodeText(bytes, isValidUtf8(bytes) ? 'utf-8' : 'euc-kr');
}
/** .dbf 문자 인코딩 — 서버(shpUploadService)와 같은 판정(lib/dbfEncoding)을 쓴다 */
const DBF_ENCODING_FULL_READ_LIMIT = 64 * 1024 * 1024;
export async function detectDbfEncoding(ds: ShpDataset): Promise<UploadEncoding> {
  const cpgText = ds.parts.cpg ? decodeText(await ds.parts.cpg.read(1024), 'utf-8') : null;
  const dbf = ds.parts.dbf;
  // 앞·뒤 레코드를 모두 보려면 전체가 필요하다. 매우 큰 파일은 앞부분만 본다.
  const bytes = dbf
    ? await dbf.read(dbf.size <= DBF_ENCODING_FULL_READ_LIMIT ? undefined : DBF_ENCODING_FULL_READ_LIMIT)
    : null;
  return detectDbfEncodingShared(bytes, cpgText) === 'UTF-8' ? 'utf-8' : 'euc-kr';
}

// ── zip ──────────────────────────────────────────────

type ZipEntry = {
  name: string;
  method: number;
  compSize: number;
  size: number;
  localOffset: number;
  encrypted: boolean;
};

async function listZipEntries(file: File): Promise<ZipEntry[]> {
  const tailLen = Math.min(file.size, 65557);
  const tail = new DataView(await file.slice(file.size - tailLen).arrayBuffer());
  let eocd = -1;
  for (let i = tailLen - 22; i >= 0; i--) {
    if (tail.getUint32(i, true) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error(`«${file.name}»은(는) 올바른 zip 파일이 아닙니다.`);
  const count = tail.getUint16(eocd + 10, true);
  const cdSize = tail.getUint32(eocd + 12, true);
  const cdOffset = tail.getUint32(eocd + 16, true);
  if (cdOffset === 0xffffffff || count === 0xffff) {
    throw new Error(`«${file.name}»은(는) 4GB 이상 zip 형식이라 미리보기를 지원하지 않습니다.`);
  }
  const cd = new DataView(await file.slice(cdOffset, cdOffset + cdSize).arrayBuffer());
  const out: ZipEntry[] = [];
  let p = 0;
  for (let n = 0; n < count && p + 46 <= cd.byteLength; n++) {
    if (cd.getUint32(p, true) !== 0x02014b50) break;
    const flags = cd.getUint16(p + 8, true);
    const nameLen = cd.getUint16(p + 28, true);
    const extraLen = cd.getUint16(p + 30, true);
    const commentLen = cd.getUint16(p + 32, true);
    const nameBytes = new Uint8Array(cd.buffer, cd.byteOffset + p + 46, nameLen);
    const name = decodeText(nameBytes, flags & 0x800 ? 'utf-8' : 'euc-kr');
    if (!name.endsWith('/')) {
      out.push({
        name,
        method: cd.getUint16(p + 10, true),
        compSize: cd.getUint32(p + 20, true),
        size: cd.getUint32(p + 24, true),
        localOffset: cd.getUint32(p + 42, true),
        encrypted: (flags & 0x1) !== 0,
      });
    }
    p += 46 + nameLen + extraLen + commentLen;
  }
  return out;
}

async function readStreamUpTo(stream: ReadableStream<Uint8Array>, maxBytes: number): Promise<Uint8Array> {
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (total < maxBytes) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    total += value.byteLength;
  }
  if (total >= maxBytes) await reader.cancel().catch(() => undefined);
  const out = new Uint8Array(Math.min(total, maxBytes));
  let offset = 0;
  for (const chunk of chunks) {
    const take = Math.min(chunk.byteLength, out.byteLength - offset);
    out.set(chunk.subarray(0, take), offset);
    offset += take;
    if (offset >= out.byteLength) break;
  }
  return out;
}

async function readZipEntry(file: File, entry: ZipEntry, maxBytes?: number): Promise<Uint8Array> {
  if (entry.encrypted) throw new Error(`암호가 걸린 zip 항목은 읽을 수 없습니다: ${entry.name}`);
  const local = new DataView(await file.slice(entry.localOffset, entry.localOffset + 30).arrayBuffer());
  if (local.getUint32(0, true) !== 0x04034b50) throw new Error(`zip 항목을 읽지 못했습니다: ${entry.name}`);
  const start = entry.localOffset + 30 + local.getUint16(26, true) + local.getUint16(28, true);
  const blob = file.slice(start, start + entry.compSize);
  const limit = maxBytes ?? entry.size;
  if (entry.method === 0) return new Uint8Array(await blob.slice(0, limit).arrayBuffer());
  if (entry.method === 8) {
    const stream = blob.stream().pipeThrough(new DecompressionStream('deflate-raw'));
    return readStreamUpTo(stream, limit);
  }
  throw new Error(`지원하지 않는 zip 압축 방식입니다: ${entry.name}`);
}

function sourceFromFile(file: File): UploadSource {
  const { ext } = splitExt(file.name);
  return {
    path: file.webkitRelativePath?.trim() || file.name,
    name: file.name,
    ext,
    size: file.size,
    read: async (maxBytes) =>
      new Uint8Array(await (maxBytes == null ? file : file.slice(0, maxBytes)).arrayBuffer()),
  };
}

/** 선택한 파일 목록을 읽기 단위로 펼친다 (zip 은 내부 항목으로) */
export async function collectUploadSources(files: File[]): Promise<UploadSource[]> {
  const out: UploadSource[] = [];
  for (const file of files) {
    if (splitExt(file.name).ext !== 'zip') {
      out.push(sourceFromFile(file));
      continue;
    }
    const entries = await listZipEntries(file);
    for (const entry of entries) {
      if (entry.name.startsWith('__MACOSX/')) continue;
      const name = entry.name.split('/').pop() ?? entry.name;
      out.push({
        path: `${file.name}/${entry.name}`,
        name,
        ext: splitExt(name).ext,
        size: entry.size,
        read: (maxBytes) => readZipEntry(file, entry, maxBytes),
      });
    }
  }
  return out;
}

export function detectUploadKind(sources: UploadSource[]): UploadDetectResult {
  const shpParts = new Set<string>(SHP_PART_EXTS);
  const excelExts = new Set<string>(EXCEL_EXTS);
  const groups = new Map<string, ShpDataset>();
  const excels: UploadSource[] = [];
  const ignored: string[] = [];

  for (const src of sources) {
    if (shpParts.has(src.ext)) {
      const { base } = splitExt(src.path);
      const key = base.toLowerCase();
      const group = groups.get(key) ?? { key, name: splitExt(src.name).base, parts: {} };
      group.parts[src.ext as ShpPartExt] = src;
      groups.set(key, group);
    } else if (excelExts.has(src.ext)) {
      excels.push(src);
    } else {
      ignored.push(src.name);
    }
  }

  if (groups.size > 0) {
    for (const ex of excels) ignored.push(ex.name);
    const datasets = [...groups.values()].sort((a, b) => a.name.localeCompare(b.name, 'ko'));
    return { kind: 'shp', datasets, ignored };
  }
  if (excels.length > 0) {
    for (const ex of excels.slice(1)) ignored.push(ex.name);
    return { kind: 'excel', file: excels[0]!, ignored };
  }
  return {
    kind: 'none',
    message: 'SHP(zip·개별 파일) 또는 엑셀·CSV 파일을 올려 주세요.',
    ignored,
  };
}

// ── 좌표계 ───────────────────────────────────────────

const CRS_CODES = new Set<string>(UPLOAD_CRS_OPTIONS.map((o) => o.code));

function near(a: number, b: number, tol: number): boolean {
  return Math.abs(a - b) <= tol;
}

function prjParam(text: string, name: string): number | null {
  const m = new RegExp(`PARAMETER\\[\\s*"${name}"\\s*,\\s*(-?[\\d.]+)`, 'i').exec(text);
  return m ? Number(m[1]) : null;
}

/** .prj WKT 에서 좌표계 코드를 찾는다. 못 찾으면 null */
export function detectCrsFromPrj(text: string): UploadCrsCode | null {
  const authorities = [...text.matchAll(/AUTHORITY\[\s*"EPSG"\s*,\s*"(\d+)"\s*\]/gi)];
  const outer = authorities.at(-1)?.[1];
  if (outer && /^\s*PROJCS/i.test(text) && CRS_CODES.has(outer)) return outer as UploadCrsCode;

  if (!/PROJCS/i.test(text)) return /GEOGCS/i.test(text) ? '4326' : null;
  if (/Mercator_Auxiliary_Sphere|Pseudo.?Mercator|Popular_Visuali[sz]ation/i.test(text)) return '3857';

  const cm = prjParam(text, 'central_meridian');
  const fn = prjParam(text, 'false_northing');
  if (cm == null || fn == null) return null;

  if (near(cm, 127.5, 0.01) && near(fn, 2000000, 1)) return '5179';
  if (/bessel/i.test(text)) {
    if (!near(fn, 500000, 1)) return null;
    if (near(cm, 127.0029, 0.01)) return '5174';
    if (near(cm, 129.0029, 0.01)) return '5176';
    return null;
  }

  const byMeridian = (table: Record<number, UploadCrsCode>) => {
    for (const [meridian, code] of Object.entries(table)) {
      if (near(cm, Number(meridian), 0.01)) return code;
    }
    return null;
  };
  if (near(fn, 500000, 1)) return byMeridian({ 125: '5180', 127: '5181', 129: '5183', 131: '5184' });
  if (near(fn, 550000, 1)) return byMeridian({ 127: '5182' });
  if (near(fn, 600000, 1)) return byMeridian({ 125: '5185', 127: '5186', 129: '5187', 131: '5188' });
  return null;
}

/** 좌표 범위 크기로 좌표계를 추정. 평면 좌표는 구분이 어려워 중부원점 2010 을 기본으로 둔다 */
export function guessCrsFromExtent(minX: number, minY: number, maxX: number, maxY: number): UploadCrsCode | null {
  if (![minX, minY, maxX, maxY].every(Number.isFinite)) return null;
  if (Math.abs(minX) <= 180 && Math.abs(maxX) <= 180 && Math.abs(minY) <= 90 && Math.abs(maxY) <= 90) return '4326';
  if (minX > 1.2e7 && maxX < 1.6e7 && minY > 3.5e6 && maxY < 5.5e6) return '3857';
  if (minX > 6e5 && maxX < 1.5e6 && minY > 1.3e6 && maxY < 2.3e6) return '5179';
  if (minX > -1e5 && maxX < 8e5 && minY > 0 && maxY < 1e6) return '5186';
  return null;
}

export function detectEncodingFromCpg(text: string): UploadEncoding | null {
  const t = text.trim().toUpperCase();
  if (!t) return null;
  if (t.includes('UTF') || t === '65001') return 'utf-8';
  if (/949|EUC|KS_?C|KSC|ANSI|KOREAN/.test(t)) return 'euc-kr';
  return null;
}

// ── SHP ──────────────────────────────────────────────

const SHAPE_TYPE_LABELS: Record<number, string> = {
  0: '없음',
  1: '점',
  3: '선',
  5: '면',
  8: '다중점',
  11: '점(Z)',
  13: '선(Z)',
  15: '면(Z)',
  18: '다중점(Z)',
  21: '점(M)',
  23: '선(M)',
  25: '면(M)',
  28: '다중점(M)',
};

export type ShpMeta = {
  shapeTypeLabel: string;
  extent: RawExtent | null;
  prjText: string | null;
  crs: UploadCrsCode | null;
  crsSource: 'prj' | 'extent' | null;
  encoding: UploadEncoding | null;
};

export async function readShpMeta(dataset: ShpDataset): Promise<ShpMeta> {
  let shapeTypeLabel = '알 수 없음';
  let extent: ShpMeta['extent'] = null;
  if (dataset.parts.shp) {
    const head = await dataset.parts.shp.read(100);
    if (head.byteLength >= 100) {
      const dv = new DataView(head.buffer, head.byteOffset, head.byteLength);
      if (dv.getInt32(0, false) !== 9994) throw new Error('도형(.shp) 파일 형식이 올바르지 않습니다.');
      const type = dv.getInt32(32, true);
      shapeTypeLabel = SHAPE_TYPE_LABELS[type] ?? `유형 ${type}`;
      extent = [dv.getFloat64(36, true), dv.getFloat64(44, true), dv.getFloat64(52, true), dv.getFloat64(60, true)];
    }
  }

  const prjText = dataset.parts.prj ? decodeText(await dataset.parts.prj.read(), 'utf-8') : null;
  let crs = prjText ? detectCrsFromPrj(prjText) : null;
  let crsSource: ShpMeta['crsSource'] = crs ? 'prj' : null;
  if (!crs && extent) {
    crs = guessCrsFromExtent(...extent);
    crsSource = crs ? 'extent' : null;
  }

  const encoding = dataset.parts.cpg
    ? detectEncodingFromCpg(decodeText(await dataset.parts.cpg.read(), 'utf-8'))
    : null;

  return { shapeTypeLabel, extent, prjText, crs, crsSource, encoding };
}

type XY = [number, number];

/** 원본 좌표 그대로의 도형 — 좌표계 변환은 지도 쪽에서 */
export type RawPreviewGeometry =
  | { type: 'Point'; coordinates: XY }
  | { type: 'MultiPoint'; coordinates: XY[] }
  | { type: 'MultiLineString'; coordinates: XY[][] }
  | { type: 'MultiPolygon'; coordinates: XY[][][] }
  | { type: 'WKT'; text: string };

/** 링 방향 — SHP 는 외곽 링이 시계 방향, 구멍이 반시계 방향 */
function isClockwise(ring: XY[]): boolean {
  let sum = 0;
  for (let i = 0; i < ring.length - 1; i++) {
    sum += (ring[i + 1]![0] - ring[i]![0]) * (ring[i + 1]![1] + ring[i]![1]);
  }
  return sum > 0;
}

function parseShpRecord(dv: DataView, start: number): RawPreviewGeometry | null {
  const type = dv.getInt32(start, true);
  const readXY = (p: number): XY => [dv.getFloat64(p, true), dv.getFloat64(p + 8, true)];
  const base = type % 10;
  if (type === 0) return null;
  if (base === 1) return { type: 'Point', coordinates: readXY(start + 4) };
  if (base === 8) {
    const n = dv.getInt32(start + 36, true);
    return { type: 'MultiPoint', coordinates: Array.from({ length: n }, (_, i) => readXY(start + 40 + i * 16)) };
  }
  if (base !== 3 && base !== 5) return null;

  const numParts = dv.getInt32(start + 36, true);
  const numPoints = dv.getInt32(start + 40, true);
  const partsAt = start + 44;
  const pointsAt = partsAt + numParts * 4;
  const parts: XY[][] = [];
  for (let i = 0; i < numParts; i++) {
    const from = dv.getInt32(partsAt + i * 4, true);
    const to = i + 1 < numParts ? dv.getInt32(partsAt + (i + 1) * 4, true) : numPoints;
    const part: XY[] = [];
    for (let k = from; k < to; k++) part.push(readXY(pointsAt + k * 16));
    parts.push(part);
  }
  if (base === 3) return { type: 'MultiLineString', coordinates: parts };

  const polygons: XY[][][] = [];
  for (const ring of parts) {
    if (isClockwise(ring) || polygons.length === 0) polygons.push([ring]);
    else polygons[polygons.length - 1]!.push(ring);
  }
  return { type: 'MultiPolygon', coordinates: polygons };
}

/** 색인(.shx)으로 앞 limit 건의 위치를 찾아 도형(.shp)은 그 범위까지만 읽는다 */
export async function readShpPreviewGeometries(dataset: ShpDataset, limit: number): Promise<RawPreviewGeometry[]> {
  const { shp, shx } = dataset.parts;
  if (!shp || !shx) return [];
  const index = await shx.read(100 + limit * 8);
  const idx = new DataView(index.buffer, index.byteOffset, index.byteLength);
  const records: Array<{ offset: number; length: number }> = [];
  for (let p = 100; p + 8 <= index.byteLength && records.length < limit; p += 8) {
    records.push({ offset: idx.getInt32(p, false) * 2, length: idx.getInt32(p + 4, false) * 2 });
  }
  if (!records.length) return [];
  const last = records[records.length - 1]!;
  const body = await shp.read(last.offset + 8 + last.length);
  const dv = new DataView(body.buffer, body.byteOffset, body.byteLength);
  const out: RawPreviewGeometry[] = [];
  for (const rec of records) {
    if (rec.offset + 8 + rec.length > body.byteLength) break;
    try {
      const geom = parseShpRecord(dv, rec.offset + 8);
      if (geom) out.push(geom);
    } catch {
      // 손상된 레코드는 미리보기에서만 건너뛴다
    }
  }
  return out;
}

export type TablePreview = {
  columns: string[];
  rows: string[][];
  totalCount: number;
};

/** .dbf 헤더·앞부분 레코드만 읽어 속성 미리보기를 만든다 */
export async function readDbfPreview(src: UploadSource, encoding: UploadEncoding, limit: number): Promise<TablePreview> {
  const head = await src.read(64 * 1024);
  if (head.byteLength < 32) throw new Error('속성(.dbf) 파일이 비어 있습니다.');
  const dv = new DataView(head.buffer, head.byteOffset, head.byteLength);
  const totalCount = dv.getUint32(4, true);
  const headerLen = dv.getUint16(8, true);
  const recordLen = dv.getUint16(10, true);

  const fields: Array<{ name: string; length: number }> = [];
  for (let p = 32; p + 32 <= Math.min(headerLen, head.byteLength) && head[p] !== 0x0d; p += 32) {
    const nameBytes = head.subarray(p, p + 11);
    const end = nameBytes.indexOf(0);
    fields.push({
      name: decodeText(end >= 0 ? nameBytes.subarray(0, end) : nameBytes, encoding).trim(),
      length: head[p + 16]!,
    });
  }

  const take = Math.min(totalCount, limit);
  const body = await src.read(headerLen + recordLen * take);
  const decoder = new TextDecoder(encoding);
  const rows: string[][] = [];
  for (let i = 0; i < take; i++) {
    const start = headerLen + i * recordLen;
    if (start + recordLen > body.byteLength) break;
    let offset = start + 1;
    const row: string[] = [];
    for (const field of fields) {
      row.push(decoder.decode(body.subarray(offset, offset + field.length)).replace(/\0/g, '').trim());
      offset += field.length;
    }
    rows.push(row);
  }
  return { columns: fields.map((f) => f.name), rows, totalCount };
}

// ── 엑셀 ─────────────────────────────────────────────

export async function readExcelWorkbook(src: UploadSource): Promise<XLSX.WorkBook> {
  const bytes = await src.read();
  if (src.ext !== 'csv') return XLSX.read(bytes, { type: 'array' });
  const text = decodeTextAuto(bytes);
  // raw: CSV 값을 날짜·숫자로 해석하지 않는다 (지번 «9-1»이 날짜 9/1/01 로 바뀌는 문제 방지)
  return XLSX.read(text.replace(/^\uFEFF/, ''), { type: 'string', raw: true });
}

export function readSheetMatrix(wb: XLSX.WorkBook, sheetName: string): string[][] {
  const sheet = wb.Sheets[sheetName];
  if (!sheet) return [];
  const raw = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '', raw: false, blankrows: false }) as unknown[][];
  return raw.map((row) => row.map((v) => String(v ?? '').trim()));
}

/** headerRow 는 1부터. 빈 머리글은 «열N», 중복은 «_2» 를 붙인다 */
export function buildExcelTable(matrix: string[][], headerRow: number): TablePreview {
  const header = matrix[headerRow - 1] ?? [];
  // Math.max(...배열) 은 행이 많으면 콜 스택을 넘긴다 — 반복문으로
  let width = header.length;
  for (let i = headerRow; i < matrix.length; i++) {
    const len = matrix[i]?.length ?? 0;
    if (len > width) width = len;
  }
  const seen = new Map<string, number>();
  const columns = Array.from({ length: width }, (_, i) => {
    const base = header[i]?.trim() || `열${i + 1}`;
    const n = (seen.get(base) ?? 0) + 1;
    seen.set(base, n);
    return n === 1 ? base : `${base}_${n}`;
  });
  const rows = matrix
    .slice(headerRow)
    .filter((r) => r.some((v) => v !== ''))
    .map((r) => Array.from({ length: width }, (_, i) => r[i] ?? ''));
  return { columns, rows, totalCount: rows.length };
}

export type ExcelColumnPick = { x: number; y: number; address: number; wkt: number };

const SAMPLE_ROW_LIMIT = 40;

function colSampleNums(rows: string[][], colIdx: number): number[] {
  const out: number[] = [];
  const limit = Math.min(rows.length, SAMPLE_ROW_LIMIT);
  for (let i = 0; i < limit; i++) {
    const n = parseCoordNumber(rows[i]?.[colIdx]);
    if (n != null) out.push(n);
  }
  return out;
}

function median(nums: number[]): number | null {
  if (nums.length === 0) return null;
  const s = [...nums].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 === 0 ? (s[mid - 1]! + s[mid]!) / 2 : s[mid]!;
}

/** 샘플 값으로 X(경도·TM easting) 후보 점수 */
function scoreCoordX(nums: number[]): number {
  if (nums.length < 3) return 0;
  const m = median(nums);
  if (m == null) return 0;
  let score = nums.length * 0.1;
  if (m >= 124 && m <= 132) score += 40; // 경도
  else if (m >= 100_000 && m <= 400_000) score += 30; // TM X 대략
  else if (m >= -180 && m <= 180) score += 10;
  else return 0;
  return score;
}

/** 샘플 값으로 Y(위도·TM northing) 후보 점수 */
function scoreCoordY(nums: number[]): number {
  if (nums.length < 3) return 0;
  const m = median(nums);
  if (m == null) return 0;
  let score = nums.length * 0.1;
  if (m >= 33 && m <= 43) score += 40; // 위도
  else if (m >= 200_000 && m <= 700_000) score += 30; // TM Y 대략
  else if (m >= -90 && m <= 90) score += 10;
  else return 0;
  return score;
}

function scoreAddressColumn(rows: string[][], colIdx: number): number {
  const limit = Math.min(rows.length, SAMPLE_ROW_LIMIT);
  let hits = 0;
  let nonEmpty = 0;
  for (let i = 0; i < limit; i++) {
    const v = String(rows[i]?.[colIdx] ?? '').trim();
    if (!v) continue;
    nonEmpty += 1;
    // 강한 근거: «…읍/면/동/리/가/로/길» 바로 뒤에 지번·건물번호가 오는 값 (예: «후죽리 796-1», «군청길 31»)
    if (/[가-힣](?:읍|면|동|리|가|로|길)\s*(?:산\s*)?\d/.test(v) || /\d+\s*번지/.test(v)) {
      hits += 1;
    } else if (
      // 약한 근거: 행정구역 글자나 «123-4» 만 있는 값 («본번·부번 분리» 같은 설명 글도 걸리므로 낮게 센다)
      /[시군구읍면동리가로길]/.test(v) ||
      /\d+-\d+/.test(v) ||
      /아파트|빌딩|호/.test(v)
    ) {
      hits += 0.2;
    }
  }
  if (nonEmpty < 2) return 0;
  return (hits / nonEmpty) * 50 + hits;
}

function pickBestIndex(scores: number[], exclude: Set<number>): number {
  let best = -1;
  let bestScore = 0;
  for (let i = 0; i < scores.length; i++) {
    if (exclude.has(i)) continue;
    const s = scores[i] ?? 0;
    if (s > bestScore) {
      bestScore = s;
      best = i;
    }
  }
  return bestScore > 0 ? best : -1;
}

/**
 * 컬럼명 + (선택) 샘플 값으로 X/Y/주소/WKT 컬럼을 추천한다.
 * rows를 주면 실제 숫자·주소 패턴으로 빈 자리를 채운다.
 */
export function autoPickExcelColumns(columns: string[], rows?: string[][]): ExcelColumnPick {
  const norm = columns.map((c) => c.replace(/\s+/g, '').toLowerCase());
  const find = (test: (c: string) => boolean) => norm.findIndex(test);
  const byName: ExcelColumnPick = {
    x: find(
      (c) =>
        /^(x|lon|lng|long|longitude|xcoord|x_coord|x좌표|좌표x|가로)$/.test(c) ||
        c.includes('경도') ||
        c.includes('x좌표') ||
        c.includes('좌표x')
    ),
    y: find(
      (c) =>
        /^(y|lat|latitude|ycoord|y_coord|y좌표|좌표y|세로)$/.test(c) ||
        c.includes('위도') ||
        c.includes('y좌표') ||
        c.includes('좌표y')
    ),
    address: find(
      (c) =>
        c.includes('주소') ||
        c.includes('소재지') ||
        c.includes('지번') ||
        c.includes('도로명') ||
        c.includes('위치') ||
        // 영문 머리글 (address·addr·juso·location, road_addr·jibun_addr 등)
        /^(?:.*_)?(?:address|addr|juso|location)(?:_.*)?$/.test(c) ||
        /^(?:jibun|road)_?addr/.test(c)
    ),
    wkt: find((c) => /wkt|geom/.test(c) || c.includes('도형')),
  };

  if (!rows?.length) return byName;

  const xScores = columns.map((_, i) => scoreCoordX(colSampleNums(rows, i)));
  const yScores = columns.map((_, i) => scoreCoordY(colSampleNums(rows, i)));
  const addrScores = columns.map((_, i) => scoreAddressColumn(rows, i));

  const used = new Set<number>();
  let x = byName.x;
  let y = byName.y;
  let address = byName.address;

  if (x < 0) x = pickBestIndex(xScores, used);
  if (x >= 0) used.add(x);
  if (y < 0) y = pickBestIndex(yScores, used);
  if (y >= 0) used.add(y);
  // 이름 추천이 데이터와 안 맞으면(서로 같거나 점수 0) 데이터로 보정
  if (x >= 0 && y >= 0 && x === y) {
    used.delete(x);
    x = pickBestIndex(xScores, used);
    if (x >= 0) used.add(x);
    y = pickBestIndex(yScores, used);
    if (y >= 0) used.add(y);
  }
  if (address < 0) address = pickBestIndex(addrScores, used);

  return { x, y, address, wkt: byName.wkt };
}

/**
 * 고른 X·Y 열의 값이 실제 위치로 쓸 수 있는지 (열 이름만 X·Y 이고 값이 비었거나 1·2 같은 번호인 경우를 거른다).
 * 앞쪽 행의 절반 이상이 한국 경위도(경도 120~135·위도 30~45, 순서가 바뀐 것 포함)이거나
 * 평면좌표(두 값의 크기가 모두 10만 이상)여야 한다.
 */
export function coordColumnsLookUsable(rows: string[][], xi: number, yi: number): boolean {
  if (xi < 0 || yi < 0 || rows.length === 0) return false;
  const limit = Math.min(rows.length, 500);
  let plausible = 0;
  for (let r = 0; r < limit; r++) {
    const x = parseCoordNumber(rows[r]?.[xi]);
    const y = parseCoordNumber(rows[r]?.[yi]);
    if (x == null || y == null) continue;
    const geo = (x >= 120 && x <= 135 && y >= 30 && y <= 45) || (y >= 120 && y <= 135 && x >= 30 && x <= 45);
    const projected = Math.abs(x) >= 1e5 && Math.abs(y) >= 1e5;
    if (geo || projected) plausible++;
  }
  return plausible / limit >= 0.5;
}

export function parseCoordNumber(v: string | undefined): number | null {
  if (v == null) return null;
  const n = Number(v.replace(/,/g, '').trim());
  return v.trim() !== '' && Number.isFinite(n) ? n : null;
}

const WKT_RE = /^\s*(?:SRID=\d+;)?\s*(MULTI)?(POINT|LINESTRING|POLYGON)\b/i;
const WKT_GEOM_LABELS: Record<string, string> = { POINT: '점', LINESTRING: '선', POLYGON: '면' };

export type RawExtent = [number, number, number, number];

export type ExcelLocationStats = {
  valid: number;
  invalid: number;
  geomLabel: string;
  crsGuess: UploadCrsCode | null;
  swapped: boolean;
  /** 경위도 표본 중 X·Y 순서가 바뀐 행 수 / 정상 순서 행 수 (섞여 있으면 둘 다 > 0) */
  swappedRows: number;
  normalRows: number;
  /** 앞쪽 표본 좌표의 원시 범위 */
  extent: RawExtent | null;
};

/** 위치 지정 방식별로 위치를 만들 수 있는 행 수와 좌표계 추정을 계산한다 */
export function analyzeExcelLocation(
  rows: string[][],
  mode: ExcelLocationMode,
  pick: ExcelColumnPick
): ExcelLocationStats {
  let valid = 0;
  let geomLabel = '—';
  const xs: number[] = [];
  const ys: number[] = [];

  for (const row of rows) {
    if (mode === 'coords') {
      const x = parseCoordNumber(row[pick.x]);
      const y = parseCoordNumber(row[pick.y]);
      if (x == null || y == null) continue;
      valid++;
      if (xs.length < 500) {
        xs.push(x);
        ys.push(y);
      }
    } else if (mode === 'address') {
      if ((row[pick.address] ?? '').trim()) valid++;
    } else {
      const m = WKT_RE.exec(row[pick.wkt] ?? '');
      if (!m) continue;
      valid++;
      if (geomLabel === '—') geomLabel = WKT_GEOM_LABELS[m[2]!.toUpperCase()] ?? '—';
      const nums = /(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)/.exec(row[pick.wkt]!.slice(m[0].length));
      if (nums && xs.length < 500) {
        xs.push(Number(nums[1]));
        ys.push(Number(nums[2]));
      }
    }
  }

  if (mode === 'coords' && valid > 0) geomLabel = '점';
  if (mode === 'address' && valid > 0) geomLabel = '면 (필지)';

  let crsGuess: UploadCrsCode | null = null;
  let swapped = false;
  let swappedRows = 0;
  let normalRows = 0;
  let extent: RawExtent | null = null;
  if (xs.length) {
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    for (const v of xs) {
      if (v < minX) minX = v;
      if (v > maxX) maxX = v;
    }
    for (const v of ys) {
      if (v < minY) minY = v;
      if (v > maxY) maxY = v;
    }
    swapped = minX >= 30 && maxX <= 45 && minY >= 120 && maxY <= 135;
    for (let i = 0; i < xs.length; i++) {
      const x = xs[i]!;
      const y = ys[i]!;
      if (x >= 120 && x <= 135 && y >= 30 && y <= 45) normalRows++;
      else if (y >= 120 && y <= 135 && x >= 30 && x <= 45) swappedRows++;
    }
    // 일부 행만 X·Y 순서가 바뀐 경위도(전 행이 두 형태 중 하나)도 경위도로 본다
    const allGeo = normalRows + swappedRows === xs.length;
    crsGuess = swapped || allGeo ? '4326' : guessCrsFromExtent(minX, minY, maxX, maxY);
    extent = [minX, minY, maxX, maxY];
  }

  return { valid, invalid: rows.length - valid, geomLabel, crsGuess, swapped, swappedRows, normalRows, extent };
}

/** 엑셀 앞쪽 행에서 지도 미리보기용 도형을 만든다. 주소 방식은 서버 조회가 필요해 제외 */
export function buildExcelPreviewGeometries(
  rows: string[][],
  mode: ExcelLocationMode,
  pick: ExcelColumnPick,
  limit: number
): RawPreviewGeometry[] {
  const out: RawPreviewGeometry[] = [];
  if (mode === 'address') return out;
  for (const row of rows) {
    if (out.length >= limit) break;
    if (mode === 'coords') {
      const x = parseCoordNumber(row[pick.x]);
      const y = parseCoordNumber(row[pick.y]);
      if (x != null && y != null) out.push({ type: 'Point', coordinates: [x, y] });
    } else {
      const text = row[pick.wkt] ?? '';
      if (WKT_RE.test(text)) out.push({ type: 'WKT', text: text.replace(/^\s*SRID=\d+;/i, '') });
    }
  }
  return out;
}
