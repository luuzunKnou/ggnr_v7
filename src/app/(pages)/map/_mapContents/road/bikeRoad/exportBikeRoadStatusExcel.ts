import type { BikeRoadAttachment, BikeRoadRoute, BikeRoadSegment } from "./bikeRoadMock";
import { normalizeBikeRoadPathType } from "./bikeRoadMock";

type StatusExportRoute = Pick<
  BikeRoadRoute,
  | "id"
  | "title"
  | "kind"
  | "totalLength"
  | "direction"
  | "startPoint"
  | "endPoint"
  | "bridges"
  | "remark"
  | "locationMapUrl"
  | "attachments"
  | "segments"
>;

type LoadedImage = { bytes: Uint8Array; ext: "png" | "jpeg"; width: number; height: number };

const COL_WIDTHS = [10, 18, 16, 16, 10, 14, 11, 11, 11, 11, 11, 11, 11, 11, 11];
const MAP_IMAGE_ROWS = 18;
const PHOTO1_ROWS = 8;
const EXTRA_IMAGE_ROWS = 12;
const IMAGE_ROW_HEIGHT = 22;

const COLS = 15;
const TITLE_FILL = "D6EAF8";
const HEADER_FILL = "F2F2F2";
function xml(value: string): string {
  return value
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function colName(index: number): string {
  let n = index + 1;
  let out = "";
  while (n > 0) {
    const rem = (n - 1) % 26;
    out = String.fromCharCode(65 + rem) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

function cellRef(row: number, col: number): string {
  return `${colName(col)}${row + 1}`;
}

function displayText(value: string | undefined | null): { text: string; red: boolean } {
  const raw = String(value ?? "").trim();
  if (!raw || raw === "—") return { text: "", red: false };
  const red = /#([^#]*)#/.test(raw);
  const text = raw.replace(/#([^#]*)#/g, "$1").replace(/@/g, "\n");
  return { text, red };
}

function pathLabel(pathType: string): string {
  return normalizeBikeRoadPathType(pathType) || pathType.trim();
}

function crc32(buf: Uint8Array): number {
  let c = ~0;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i]!;
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return ~c >>> 0;
}

function u16(n: number): Uint8Array {
  return new Uint8Array([n & 255, (n >>> 8) & 255]);
}

function u32(n: number): Uint8Array {
  return new Uint8Array([n & 255, (n >>> 8) & 255, (n >>> 16) & 255, (n >>> 24) & 255]);
}

function concat(parts: Uint8Array[]): Uint8Array {
  const total = parts.reduce((n, p) => n + p.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

function zipStore(files: { name: string; data: Uint8Array }[]): Uint8Array {
  const encoder = new TextEncoder();
  const locals: Uint8Array[] = [];
  const centrals: Uint8Array[] = [];
  let offset = 0;
  for (const file of files) {
    const name = encoder.encode(file.name);
    const crc = crc32(file.data);
    const local = concat([
      u32(0x04034b50),
      u16(20),
      u16(0),
      u16(0),
      u16(0),
      u16(0),
      u32(crc),
      u32(file.data.length),
      u32(file.data.length),
      u16(name.length),
      u16(0),
      name,
      file.data,
    ]);
    const central = concat([
      u32(0x02014b50),
      u16(20),
      u16(20),
      u16(0),
      u16(0),
      u16(0),
      u16(0),
      u32(crc),
      u32(file.data.length),
      u32(file.data.length),
      u16(name.length),
      u16(0),
      u16(0),
      u16(0),
      u16(0),
      u32(0),
      u32(offset),
      name,
    ]);
    locals.push(local);
    centrals.push(central);
    offset += local.length;
  }
  const centralDir = concat(centrals);
  const end = concat([
    u32(0x06054b50),
    u16(0),
    u16(0),
    u16(files.length),
    u16(files.length),
    u32(centralDir.length),
    u32(offset),
    u16(0),
  ]);
  return concat([...locals, centralDir, end]);
}

function imageSize(bytes: Uint8Array, ext: "png" | "jpeg"): { width: number; height: number } | null {
  if (ext === "png" && bytes.length >= 24) {
    const width = (bytes[16]! << 24) | (bytes[17]! << 16) | (bytes[18]! << 8) | bytes[19]!;
    const height = (bytes[20]! << 24) | (bytes[21]! << 16) | (bytes[22]! << 8) | bytes[23]!;
    if (width > 0 && height > 0) return { width, height };
    return null;
  }
  let i = 2;
  while (i + 8 < bytes.length) {
    if (bytes[i] !== 0xff) {
      i += 1;
      continue;
    }
    const marker = bytes[i + 1]!;
    if (marker === 0xd8 || marker === 0xd9 || (marker >= 0xd0 && marker <= 0xd7)) {
      i += 2;
      continue;
    }
    const len = (bytes[i + 2]! << 8) | bytes[i + 3]!;
    if (marker >= 0xc0 && marker <= 0xc3 && i + 8 < bytes.length) {
      const height = (bytes[i + 5]! << 8) | bytes[i + 6]!;
      const width = (bytes[i + 7]! << 8) | bytes[i + 8]!;
      if (width > 0 && height > 0) return { width, height };
      return null;
    }
    if (len < 2) break;
    i += 2 + len;
  }
  return null;
}

function withSize(bytes: Uint8Array, ext: "png" | "jpeg"): LoadedImage {
  const size = imageSize(bytes, ext);
  return { bytes, ext, width: size?.width ?? 0, height: size?.height ?? 0 };
}

async function rasterToPng(bytes: Uint8Array): Promise<LoadedImage | null> {
  try {
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    const bitmap = await createImageBitmap(new Blob([copy]));
    const canvas = document.createElement("canvas");
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    ctx.drawImage(bitmap, 0, 0);
    bitmap.close();
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"));
    if (!blob) return null;
    return withSize(new Uint8Array(await blob.arrayBuffer()), "png");
  } catch {
    return null;
  }
}

async function loadImage(url: string | undefined): Promise<LoadedImage | null> {
  const src = url?.trim();
  if (!src) return null;
  try {
    let bytes: Uint8Array;
    if (src.startsWith("data:")) {
      const comma = src.indexOf(",");
      if (comma < 0) return null;
      const bin = atob(src.slice(comma + 1));
      bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    } else {
      const res = await fetch(src, { credentials: "include" });
      if (!res.ok) return null;
      bytes = new Uint8Array(await res.arrayBuffer());
    }
    if (bytes.length < 8) return null;
    const png = bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;
    const jpeg = bytes[0] === 0xff && bytes[1] === 0xd8;
    if (png || jpeg) return withSize(bytes, png ? "png" : "jpeg");
    return rasterToPng(bytes);
  } catch {
    return null;
  }
}

function stylesXml(): string {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <fonts count="5">
    <font><sz val="10"/><name val="맑은 고딕"/></font>
    <font><b/><sz val="16"/><name val="맑은 고딕"/></font>
    <font><b/><sz val="10"/><name val="맑은 고딕"/></font>
    <font><sz val="10"/><color rgb="FFFF0000"/><name val="맑은 고딕"/></font>
    <font><b/><sz val="10"/><color rgb="FFC00000"/><name val="맑은 고딕"/></font>
  </fonts>
  <fills count="4">
    <fill><patternFill patternType="none"/></fill>
    <fill><patternFill patternType="gray125"/></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FF${TITLE_FILL}"/><bgColor indexed="64"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FF${HEADER_FILL}"/><bgColor indexed="64"/></patternFill></fill>
  </fills>
  <borders count="2">
    <border><left/><right/><top/><bottom/><diagonal/></border>
    <border>
      <left style="thin"><color rgb="FF7F7F7F"/></left>
      <right style="thin"><color rgb="FF7F7F7F"/></right>
      <top style="thin"><color rgb="FF7F7F7F"/></top>
      <bottom style="thin"><color rgb="FF7F7F7F"/></bottom>
      <diagonal/>
    </border>
  </borders>
  <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
  <cellXfs count="8">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
    <xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center"/></xf>
    <xf numFmtId="0" fontId="2" fillId="3" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>
    <xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>
    <xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center" wrapText="1"/></xf>
    <xf numFmtId="0" fontId="3" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="center" vertical="center" wrapText="1"/></xf>
    <xf numFmtId="0" fontId="2" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center" wrapText="1"/></xf>
    <xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment horizontal="left" vertical="center" wrapText="1"/></xf>
  </cellXfs>
</styleSheet>`;
}

type Cell = { text: string; style: number };

function sheetXml(
  rows: Cell[][],
  merges: string[],
  rowHeights: Record<number, number>,
  hasDrawing: boolean
): string {
  const rowXml = rows
    .map((cells, r) => {
      const height = rowHeights[r];
      const attrs = height ? ` ht="${height}" customHeight="1"` : "";
      const body = cells
        .map((cell, c) => {
          const ref = cellRef(r, c);
          if (!cell.text) return `<c r="${ref}" s="${cell.style}"/>`;
          return `<c r="${ref}" s="${cell.style}" t="inlineStr"><is><t xml:space="preserve">${xml(cell.text)}</t></is></c>`;
        })
        .join("");
      return `<row r="${r + 1}"${attrs}>${body}</row>`;
    })
    .join("");
  const mergeXml =
    merges.length > 0
      ? `<mergeCells count="${merges.length}">${merges.map((ref) => `<mergeCell ref="${ref}"/>`).join("")}</mergeCells>`
      : "";
  const drawing = hasDrawing ? `<drawing r:id="rId1"/>` : "";
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheetViews><sheetView workbookViewId="0"/></sheetViews>
  <cols>
    <col min="1" max="1" width="10" customWidth="1"/>
    <col min="2" max="2" width="18" customWidth="1"/>
    <col min="3" max="4" width="16" customWidth="1"/>
    <col min="5" max="5" width="10" customWidth="1"/>
    <col min="6" max="6" width="14" customWidth="1"/>
    <col min="7" max="15" width="11" customWidth="1"/>
  </cols>
  <sheetData>${rowXml}</sheetData>
  ${mergeXml}
  ${drawing}
</worksheet>`;
}

function colPx(col: number): number {
  return Math.round((COL_WIDTHS[col] ?? 11) * 8 + 5);
}

function imageRatio(img: LoadedImage | null | undefined): number | null {
  if (!img || img.width <= 0 || img.height <= 0) return null;
  return img.width / img.height;
}

function pxToPt(px: number): number {
  return (px * 72) / 96;
}

function drawingXml(
  images: {
    id: number;
    fromCol: number;
    fromRow: number;
    toCol: number;
    toRow: number;
    width: number;
    height: number;
  }[]
): string {
  const anchors = images
    .map(
      (img, i) => `<xdr:twoCellAnchor editAs="oneCell">
      <xdr:from><xdr:col>${img.fromCol}</xdr:col><xdr:colOff>50000</xdr:colOff><xdr:row>${img.fromRow}</xdr:row><xdr:rowOff>40000</xdr:rowOff></xdr:from>
      <xdr:to><xdr:col>${img.toCol}</xdr:col><xdr:colOff>0</xdr:colOff><xdr:row>${img.toRow}</xdr:row><xdr:rowOff>0</xdr:rowOff></xdr:to>
      <xdr:pic>
        <xdr:nvPicPr><xdr:cNvPr id="${i + 2}" name="그림 ${i + 1}"/><xdr:cNvPicPr><a:picLocks noChangeAspect="0"/></xdr:cNvPicPr></xdr:nvPicPr>
        <xdr:blipFill><a:blip r:embed="rId${img.id}"/><a:stretch><a:fillRect/></a:stretch></xdr:blipFill>
        <xdr:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></xdr:spPr>
      </xdr:pic>
      <xdr:clientData/>
    </xdr:twoCellAnchor>`
    )
    .join("");
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  ${anchors}
</xdr:wsDr>`;
}

function blankRow(style = 0): Cell[] {
  return Array.from({ length: COLS }, () => ({ text: "", style }));
}

function fillRow(style: number, values: string[] = []): Cell[] {
  return Array.from({ length: COLS }, (_, i) => ({ text: values[i] ?? "", style }));
}

function segmentValues(seg: BikeRoadSegment): { text: string; red: boolean }[] {
  return [
    displayText(seg.serialNo),
    displayText(seg.routeName),
    displayText(seg.startName),
    displayText(seg.endName),
    displayText(seg.roadLink),
    displayText(pathLabel(seg.pathType)),
    displayText(seg.totalLength),
    displayText(seg.dedicatedRoad),
    displayText(seg.dedicatedLane),
    displayText(seg.priorityRoad),
    displayText(seg.sharedSepBike),
    displayText(seg.sharedSepWalk),
    displayText(seg.sharedSepEffective),
    displayText(seg.sharedNonSepRoad),
    displayText(seg.sharedNonSepEffective),
  ];
}

function plain(value: string): string {
  return displayText(value).text;
}

function noteLines(route: StatusExportRoute): string[] {
  const kind = plain(route.kind);
  const length = plain(route.totalLength);
  const direction = plain(route.direction);
  const startPoint = plain(route.startPoint);
  const endPoint = plain(route.endPoint);
  const bridges = plain(route.bridges);
  const remark = plain(route.remark);
  const lines: string[] = [];
  if (kind || length) {
    const kindText = kind.startsWith("자전거") ? kind : kind ? `자전거 ${kind}` : "";
    lines.push([kindText, length ? `총 L=${length}km` : ""].filter(Boolean).join(" "));
  }
  if (direction) {
    lines.push(direction.startsWith("진행방향") ? direction : `진행방향 : ${direction}`);
  }
  if (startPoint || endPoint) {
    lines.push(`시점 : ${startPoint}, 종점 : ${endPoint}`);
  }
  if (bridges) lines.push(bridges);
  if (remark) lines.push(remark);
  return lines;
}

function historyLines(segments: BikeRoadSegment[]): string[] {
  return segments
    .map((seg) => {
      const history = plain(seg.maintenance?.history ?? "");
      const serial = plain(seg.serialNo);
      return history ? `${serial} ${history}`.trim() : "";
    })
    .filter(Boolean);
}

/** 구간별 현황 상세를 현황표 양식 엑셀로 내려받기 */
export async function exportBikeRoadStatusExcel(route: StatusExportRoute): Promise<void> {
  const rows: Cell[][] = [];
  const merges: string[] = [];
  const heights: Record<number, number> = {};

  rows.push(fillRow(1, ["자전거도로 구간별 현황표"]));
  merges.push(`A1:${colName(COLS - 1)}1`);
  heights[0] = 28;

  const section = fillRow(2);
  section[0] = { text: "1. 기본사항", style: 2 };
  section[7] = { text: "2. 조사대상 자전거도로 현황", style: 2 };
  rows.push(section);
  merges.push("A2:G2", "H2:O2");

  const head1 = fillRow(2);
  head1[0] = { text: "일련번호", style: 2 };
  head1[1] = { text: "노선명", style: 2 };
  head1[2] = { text: "기점", style: 2 };
  head1[3] = { text: "종점", style: 2 };
  head1[4] = { text: "도로연계성", style: 2 };
  head1[5] = { text: "자전거도로 종류", style: 2 };
  head1[6] = { text: "연장(km)", style: 2 };
  head1[7] = { text: "자전거도로 폭(m)", style: 2 };
  rows.push(head1);
  merges.push("A3:A5", "B3:B5", "C3:C5", "D3:D5", "E3:E5", "F3:F5", "G3:G5", "H3:O3");

  const head2 = fillRow(2);
  head2[7] = { text: "전용도로", style: 2 };
  head2[8] = { text: "전용차로", style: 2 };
  head2[9] = { text: "우선도로", style: 2 };
  head2[10] = { text: "겸용도로(분리형)", style: 2 };
  head2[12] = { text: "유효폭원", style: 2 };
  head2[13] = { text: "겸용도로(비분리형)", style: 2 };
  rows.push(head2);
  merges.push("H4:H5", "I4:I5", "J4:J5", "K4:L4", "M4:M5", "N4:O4");

  const head3 = fillRow(2);
  head3[10] = { text: "자전거도로", style: 2 };
  head3[11] = { text: "보도", style: 2 };
  head3[13] = { text: "도로폭원", style: 2 };
  head3[14] = { text: "유효폭원", style: 2 };
  rows.push(head3);
  heights[2] = 22;
  heights[3] = 22;
  heights[4] = 22;

  for (const seg of route.segments) {
    const values = segmentValues(seg);
    rows.push(
      values.map((item, i) => ({
        text: item.text,
        style: item.red ? 5 : i === 1 ? 4 : 3,
      }))
    );
  }

  rows.push(blankRow());

  const mapCaptionRow = rows.length;
  const caption = fillRow(2);
  caption[0] = { text: "위치도", style: 2 };
  caption[8] = { text: "현장사진1", style: 2 };
  rows.push(caption);
  merges.push(
    `${cellRef(mapCaptionRow, 0)}:${cellRef(mapCaptionRow, 7)}`,
    `${cellRef(mapCaptionRow, 8)}:${cellRef(mapCaptionRow, 14)}`
  );

  const locationImage = await loadImage(route.locationMapUrl);
  const photoItems = route.attachments.filter((a: BikeRoadAttachment) => a.url);
  const photoImages = await Promise.all(photoItems.map((a) => loadImage(a.url)));

  const leftWidth = Array.from({ length: 8 }, (_, i) => colPx(i)).reduce((n, w) => n + w, 0);
  const rightWidth = Array.from({ length: 7 }, (_, i) => colPx(i + 8)).reduce((n, w) => n + w, 0);
  const fullWidth = Array.from({ length: COLS }, (_, i) => colPx(i)).reduce((n, w) => n + w, 0);
  const mapRatio = imageRatio(locationImage);
  const mapHeightPx = Math.max(360, Math.min(760, mapRatio ? leftWidth / mapRatio : 460));
  const photo1Ratio = imageRatio(photoImages[0]);
  const photo2Ratio = imageRatio(photoImages[1]);
  let photo1Px = photo1Ratio ? rightWidth / photo1Ratio : mapHeightPx * 0.46;
  let photo2Px = photo2Ratio ? rightWidth / photo2Ratio : mapHeightPx * 0.46;
  const captionPx = pxToPt(0) + (20 * 96) / 72;
  const photoSum = photo1Px + photo2Px;
  if (photoSum > 0) {
    const scale = Math.max(0.2, (mapHeightPx - captionPx) / photoSum);
    photo1Px *= scale;
    photo2Px *= scale;
  }
  const photo2Rows = MAP_IMAGE_ROWS - PHOTO1_ROWS - 1;
  const photo1RowHeight = Math.max(16, pxToPt(photo1Px) / PHOTO1_ROWS);
  const photo2RowHeight = Math.max(16, pxToPt(photo2Px) / photo2Rows);

  const mapImageRow = rows.length;
  for (let i = 0; i < MAP_IMAGE_ROWS; i++) {
    rows.push(fillRow(3));
    if (i < PHOTO1_ROWS) heights[rows.length - 1] = Math.round(photo1RowHeight * 10) / 10;
    else if (i === PHOTO1_ROWS) heights[rows.length - 1] = 20;
    else heights[rows.length - 1] = Math.round(photo2RowHeight * 10) / 10;
  }
  merges.push(
    `${cellRef(mapImageRow, 0)}:${cellRef(mapImageRow + MAP_IMAGE_ROWS - 1, 7)}`,
    `${cellRef(mapImageRow, 8)}:${cellRef(mapImageRow + PHOTO1_ROWS - 1, 14)}`
  );

  const photo2CaptionRow = mapImageRow + PHOTO1_ROWS;
  rows[photo2CaptionRow]![8] = { text: "현장사진2", style: 2 };
  merges.push(`${cellRef(photo2CaptionRow, 8)}:${cellRef(photo2CaptionRow, 14)}`);
  merges.push(
    `${cellRef(photo2CaptionRow + 1, 8)}:${cellRef(mapImageRow + MAP_IMAGE_ROWS - 1, 14)}`
  );

  const extraPhotoRows: { index: number; row: number }[] = [];
  photoImages.slice(2).forEach((img, i) => {
    const cap = fillRow(2);
    cap[0] = { text: `현장사진${i + 3}`, style: 2 };
    rows.push(cap);
    merges.push(`${cellRef(rows.length - 1, 0)}:${cellRef(rows.length - 1, 14)}`);
    extraPhotoRows.push({ index: i + 2, row: rows.length });
    const ratio = imageRatio(img);
    const extraPx = ratio ? fullWidth / ratio : EXTRA_IMAGE_ROWS * IMAGE_ROW_HEIGHT;
    const extraHeight = Math.max(16, pxToPt(extraPx) / EXTRA_IMAGE_ROWS);
    for (let n = 0; n < EXTRA_IMAGE_ROWS; n++) {
      rows.push(fillRow(3));
      heights[rows.length - 1] = Math.round(extraHeight * 10) / 10;
    }
    merges.push(
      `${cellRef(rows.length - EXTRA_IMAGE_ROWS, 0)}:${cellRef(rows.length - 1, 14)}`
    );
  });

  rows.push(blankRow());
  const noteTitle = rows.length;
  const noteHead = fillRow(6);
  noteHead[0] = { text: "<특기사항>", style: 6 };
  rows.push(noteHead);
  merges.push(`A${noteTitle + 1}:${colName(COLS - 1)}${noteTitle + 1}`);

  for (const line of noteLines(route)) {
    const note = fillRow(7);
    note[0] = { text: line, style: 7 };
    rows.push(note);
    merges.push(`A${rows.length}:${colName(COLS - 1)}${rows.length}`);
    heights[rows.length - 1] = line.includes("\n") ? 32 : 18;
  }

  const history = historyLines(route.segments);
  const historyTitle = fillRow(6);
  historyTitle[0] = { text: "<관리이력>", style: 6 };
  rows.push(historyTitle);
  merges.push(`A${rows.length}:${colName(COLS - 1)}${rows.length}`);
  if (history.length === 0) {
    rows.push(fillRow(7));
    rows.push(fillRow(7));
  } else {
    for (const line of history) {
      const note = fillRow(7);
      note[0] = { text: line.replace(/@/g, "\n"), style: 7 };
      rows.push(note);
      merges.push(`A${rows.length}:${colName(COLS - 1)}${rows.length}`);
    }
  }

  const images: {
    id: number;
    fromCol: number;
    fromRow: number;
    toCol: number;
    toRow: number;
    width: number;
    height: number;
  }[] = [];
  const media: { name: string; data: Uint8Array; ext: "png" | "jpeg" }[] = [];

  const pushImage = (
    loaded: LoadedImage | null | undefined,
    fromCol: number,
    fromRow: number,
    toCol: number,
    toRow: number
  ) => {
    if (!loaded) return;
    const id = media.length + 1;
    media.push({ name: `image${id}.${loaded.ext === "png" ? "png" : "jpeg"}`, data: loaded.bytes, ext: loaded.ext });
    images.push({
      id,
      fromCol,
      fromRow,
      toCol,
      toRow,
      width: loaded.width,
      height: loaded.height,
    });
  };

  pushImage(locationImage, 0, mapImageRow, 8, mapImageRow + MAP_IMAGE_ROWS);
  pushImage(photoImages[0], 8, mapImageRow, 15, photo2CaptionRow);
  pushImage(photoImages[1], 8, photo2CaptionRow + 1, 15, mapImageRow + MAP_IMAGE_ROWS);
  for (const extra of extraPhotoRows) {
    pushImage(photoImages[extra.index], 0, extra.row, 15, extra.row + EXTRA_IMAGE_ROWS);
  }

  const encoder = new TextEncoder();
  const files: { name: string; data: Uint8Array }[] = [];
  const add = (name: string, content: string | Uint8Array) => {
    files.push({ name, data: typeof content === "string" ? encoder.encode(content) : content });
  };

  const hasPng = media.some((m) => m.ext === "png");
  const hasJpeg = media.some((m) => m.ext === "jpeg");
  add(
    "[Content_Types].xml",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  ${hasPng ? '<Default Extension="png" ContentType="image/png"/>' : ""}
  ${hasJpeg ? '<Default Extension="jpeg" ContentType="image/jpeg"/>' : ""}
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
  <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
  ${media.length ? '<Override PartName="/xl/drawings/drawing1.xml" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/>' : ""}
</Types>`
  );
  add(
    "_rels/.rels",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>`
  );
  add(
    "xl/workbook.xml",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets><sheet name="구간별현황" sheetId="1" r:id="rId1"/></sheets>
</workbook>`
  );
  add(
    "xl/_rels/workbook.xml.rels",
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`
  );
  add("xl/styles.xml", stylesXml());
  add("xl/worksheets/sheet1.xml", sheetXml(rows, merges, heights, media.length > 0));
  if (media.length > 0) {
    add(
      "xl/worksheets/_rels/sheet1.xml.rels",
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/drawing" Target="../drawings/drawing1.xml"/>
</Relationships>`
    );
    add("xl/drawings/drawing1.xml", drawingXml(images));
    add(
      "xl/drawings/_rels/drawing1.xml.rels",
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  ${media
    .map(
      (m, i) =>
        `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/${m.name}"/>`
    )
    .join("")}
</Relationships>`
    );
    for (const m of media) add(`xl/media/${m.name}`, m.data);
  }

  const zip = zipStore(files);
  const copy = new Uint8Array(zip.byteLength);
  copy.set(zip);
  const blob = new Blob([copy], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  });
  const now = new Date();
  const stamp = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, "0")}${String(now.getDate()).padStart(2, "0")}`;
  const safe = (route.title || route.id || "구간현황").replace(/[\\/:*?"<>|]/g, "_").slice(0, 40);
  const a = document.createElement("a");
  const href = URL.createObjectURL(blob);
  a.href = href;
  a.download = `자전거도로_구간별현황_${safe}_${stamp}.xlsx`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(href), 1000);
}
