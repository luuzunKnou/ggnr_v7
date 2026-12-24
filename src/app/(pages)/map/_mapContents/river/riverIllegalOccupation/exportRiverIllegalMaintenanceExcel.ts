/**
 * 영덕(확장 칸) 불법점용 — «정비실적» 엑셀 (인쇄·PDF와 별도).
 * 머리글 다단·구역 색은 조사·정비실적 서식에 맞춤.
 */
import {
  applyThinBorders,
  fitSheetColumns,
} from "../../smallPublic/smallPublicExcelStyle";
import {
  RIVER_ILLEGAL_MAINTENANCE_FIELDS,
  RIVER_ILLEGAL_STATUS_KINDS,
} from "./riverIllegalOccupationConfig";
import {
  splitRiverIllegalLines,
  type RiverIllegalOccupationCard,
} from "./riverIllegalOccupationModel";
import { stripRiverIllegalRedMarkup } from "./riverIllegalOccupationFormat";

/** DB «@» 구분 → 엑셀 칸 줄바꿈(Enter). #빨간# 표시는 제거 */
function linesForExcel(raw: string | null | undefined): string {
  return splitRiverIllegalLines(raw)
    .map((l) => stripRiverIllegalRedMarkup(l).trim())
    .filter(Boolean)
    .join("\n");
}

const FILL = {
  title: "1F4E79",
  basic: "D9D9D9",
  facility: "C6EFCE",
  maintDone: "BDD7EE",
  maintIng: "9BC2E6",
  maintDefer: "FFE699",
  remark: "FCE4D6",
} as const;

const thin = {
  top: { style: "thin" as const, color: { rgb: "000000" } },
  bottom: { style: "thin" as const, color: { rgb: "000000" } },
  left: { style: "thin" as const, color: { rgb: "000000" } },
  right: { style: "thin" as const, color: { rgb: "000000" } },
};

function todayStamp(): string {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}`;
}

function digits(raw: string | null | undefined): number | "" {
  const d = String(raw ?? "").replace(/[^0-9]/g, "");
  if (!d) return "";
  const n = Number(d);
  return Number.isFinite(n) ? n : "";
}

function textOf(raw: string | null | undefined): string {
  return stripRiverIllegalRedMarkup(String(raw ?? "").replaceAll("@", " ")).trim();
}

const ACTOR_COL_INDEX = 4; // BASIC_LABELS «행위자»
const ACTOR_COL_WCH = 10;

/** 위치에서 시·도·시군구 대략 추출 */
function parseAdmin(location: string): { sido: string; sigungu: string; rest: string } {
  const s = String(location ?? "").trim();
  let sido = "";
  let sigungu = "";
  let rest = s;

  const short = /^(경북|경상북도|경남|경상남도|서울|부산|대구|인천|광주|대전|울산|세종|경기|강원|충북|충남|전북|전남|제주)\s*/.exec(
    rest
  );
  if (short) {
    const raw = short[1]!;
    sido =
      raw === "경북"
        ? "경상북도"
        : raw === "경남"
          ? "경상남도"
          : raw.length <= 2
            ? raw
            : raw;
    rest = rest.slice(short[0].length).trim();
  } else {
    const long = /^([가-힣]+(?:특별자치도|특별자치시|특별시|광역시|도))\s*/.exec(rest);
    if (long) {
      sido = long[1]!;
      rest = rest.slice(long[0].length).trim();
    }
  }

  const gun = /^([가-힣]+(?:시|군|구))\s*/.exec(rest);
  if (gun) {
    sigungu = gun[1]!;
    rest = rest.slice(gun[0].length).trim();
  }

  return { sido, sigungu, rest: rest || s };
}

type CellStyle = {
  fill?: { patternType: "solid"; fgColor: { rgb: string } };
  font?: { bold?: boolean; color?: { rgb: string }; sz?: number };
  alignment?: { horizontal?: string; vertical?: string; wrapText?: boolean };
  border?: typeof thin;
};

function styleCell(
  ws: Record<string, unknown>,
  encode: (a: { r: number; c: number }) => string,
  r: number,
  c: number,
  value: string | number,
  style: CellStyle
) {
  const addr = encode({ r, c });
  ws[addr] = {
    t: typeof value === "number" ? "n" : "s",
    v: value,
    s: { border: thin, alignment: { vertical: "center", wrapText: true }, ...style },
  };
}

const BASIC_LABELS = [
  "번호",
  "관리번호",
  "시·도",
  "시·군·구",
  "행위자",
  "위치",
  "하천·계곡 종류",
  "확인일자",
  "중점관리지역",
  "자진철거 접수",
] as const;

const FACILITY_KINDS = RIVER_ILLEGAL_STATUS_KINDS;
const MAINT_DONE = RIVER_ILLEGAL_MAINTENANCE_FIELDS.filter((f) => f.group === "done");
const MAINT_ING = RIVER_ILLEGAL_MAINTENANCE_FIELDS.filter((f) => f.group === "ing");
const MAINT_DEFER = RIVER_ILLEGAL_MAINTENANCE_FIELDS.filter((f) => f.group === "defer");

/**
 * 목록(필터 반영) 기준으로 정비실적 엑셀 내려받기.
 */
export async function exportRiverIllegalMaintenanceExcel(
  cards: RiverIllegalOccupationCard[]
): Promise<void> {
  const XLSX = await import("xlsx-js-style");
  const encode = XLSX.utils.encode_cell;

  const basicCount = BASIC_LABELS.length;
  const facilityCount = FACILITY_KINDS.length;
  const doneCount = 1 + MAINT_DONE.length; // 소계 + 항목
  const ingCount = MAINT_ING.length;
  const deferCount = MAINT_DEFER.length;
  const actionCount = 2; // 조치내용 · 조치계획
  const totalCols =
    basicCount + facilityCount + doneCount + ingCount + deferCount + actionCount;

  const colBasic0 = 0;
  const colFacility0 = basicCount;
  const colDone0 = colFacility0 + facilityCount;
  const colIng0 = colDone0 + doneCount;
  const colDefer0 = colIng0 + ingCount;
  const colAction0 = colDefer0 + deferCount;

  const title = "하천·계곡 불법시설 조사 및 정비실적";
  const aoa: (string | number)[][] = [];

  // row 0: 제목
  aoa.push([title, ...Array(totalCols - 1).fill("")]);

  // row 1: 대분류
  const row1 = Array(totalCols).fill("") as string[];
  row1[colBasic0] = "① 기본·행위자";
  row1[colFacility0] = "② 시설물별(적발)";
  row1[colDone0] = "③ 정비실적 · 정비완료";
  row1[colIng0] = "③ 정비실적 · 정비 중";
  row1[colDefer0] = "③ 정비실적 · 유예";
  row1[colAction0] = "조치";
  aoa.push(row1);

  // row 2: 세부 머리글
  const row2: string[] = [
    ...BASIC_LABELS,
    ...FACILITY_KINDS.map((k) => k.label),
    "소계",
    ...MAINT_DONE.map((f) => f.label),
    ...MAINT_ING.map((f) => f.label),
    ...MAINT_DEFER.map((f) => f.label),
    "조치내용",
    "조치계획",
  ];
  aoa.push(row2);

  // body
  cards.forEach((card, i) => {
    const admin = parseAdmin(card.location);
    const doneVals = MAINT_DONE.map((f) => digits(card.maintenance?.[f.key]));
    const doneSum = doneVals.reduce<number>((a, v) => a + (typeof v === "number" ? v : 0), 0);

    aoa.push([
      i + 1,
      textOf(card.mgmtNo),
      admin.sido,
      admin.sigungu,
      linesForExcel(card.actor),
      textOf(card.location),
      textOf(card.riverType),
      textOf(card.firstCheckYmd),
      textOf(card.focusYn) || "",
      textOf(card.selfRcv) || "",
      ...FACILITY_KINDS.map((k) => digits(card.status?.[k.key]?.detected)),
      doneSum || "",
      ...doneVals,
      ...MAINT_ING.map((f) => digits(card.maintenance?.[f.key])),
      ...MAINT_DEFER.map((f) => digits(card.maintenance?.[f.key])),
      linesForExcel(card.actionContent),
      linesForExcel(card.actionPlan),
    ]);
  });

  const ws = XLSX.utils.aoa_to_sheet(aoa);
  const c = (col: number, row: number) => ({ c: col, r: row });
  ws["!merges"] = [
    { s: c(0, 0), e: c(totalCols - 1, 0) },
    { s: c(colBasic0, 1), e: c(colFacility0 - 1, 1) },
    { s: c(colFacility0, 1), e: c(colDone0 - 1, 1) },
    { s: c(colDone0, 1), e: c(colIng0 - 1, 1) },
    { s: c(colIng0, 1), e: c(colDefer0 - 1, 1) },
    { s: c(colDefer0, 1), e: c(colAction0 - 1, 1) },
    { s: c(colAction0, 1), e: c(colAction0 + actionCount - 1, 1) },
  ];

  // 제목·머리글 스타일
  for (let col = 0; col < totalCols; col++) {
    styleCell(ws, encode, 0, col, col === 0 ? title : "", {
      fill: { patternType: "solid", fgColor: { rgb: FILL.title } },
      font: { bold: true, color: { rgb: "FFFFFF" }, sz: 14 },
      alignment: { horizontal: "center", vertical: "center" },
    });
  }

  const paintGroup = (from: number, to: number, rgb: string, labelAt: number, label: string) => {
    for (let col = from; col <= to; col++) {
      styleCell(ws, encode, 1, col, col === labelAt ? label : "", {
        fill: { patternType: "solid", fgColor: { rgb } },
        font: { bold: true, sz: 10 },
        alignment: { horizontal: "center", vertical: "center" },
      });
    }
  };
  paintGroup(colBasic0, colFacility0 - 1, FILL.basic, colBasic0, "① 기본·행위자");
  paintGroup(colFacility0, colDone0 - 1, FILL.facility, colFacility0, "② 시설물별(적발)");
  paintGroup(colDone0, colIng0 - 1, FILL.maintDone, colDone0, "③ 정비실적 · 정비완료");
  paintGroup(colIng0, colDefer0 - 1, FILL.maintIng, colIng0, "③ 정비실적 · 정비 중");
  paintGroup(colDefer0, colAction0 - 1, FILL.maintDefer, colDefer0, "③ 정비실적 · 유예");
  paintGroup(colAction0, colAction0 + actionCount - 1, FILL.remark, colAction0, "조치");

  for (let col = 0; col < totalCols; col++) {
    const rgb =
      col < colFacility0
        ? FILL.basic
        : col < colDone0
          ? FILL.facility
          : col < colIng0
            ? FILL.maintDone
            : col < colDefer0
              ? FILL.maintIng
              : col < colAction0
                ? FILL.maintDefer
                : FILL.remark;
    styleCell(ws, encode, 2, col, row2[col] ?? "", {
      fill: { patternType: "solid", fgColor: { rgb } },
      font: { bold: true, sz: 9 },
      alignment: { horizontal: "center", vertical: "center", wrapText: true },
    });
  }

  // 본문 테두리·가운데(숫자)
  for (let r = 3; r < aoa.length; r++) {
    for (let col = 0; col < totalCols; col++) {
      const v = aoa[r]![col] ?? "";
      const isNum = typeof v === "number";
      styleCell(ws, encode, r, col, v as string | number, {
        alignment: {
          horizontal: isNum || col === 0 ? "center" : "left",
          vertical: "center",
          wrapText: true,
        },
        font: { sz: 9 },
      });
    }
  }

  ws["!ref"] = XLSX.utils.encode_range({
    s: { r: 0, c: 0 },
    e: { r: aoa.length - 1, c: totalCols - 1 },
  });
  ws["!rows"] = [{ hpt: 24 }, { hpt: 20 }, { hpt: 36 }];

  applyThinBorders(ws, XLSX.utils);
  fitSheetColumns(ws, XLSX.utils);

  // 행위자 열 폭 축소
  const cols = (ws["!cols"] as { wch?: number }[] | undefined) ?? [];
  while (cols.length < totalCols) cols.push({ wch: 8 });
  cols[ACTOR_COL_INDEX] = { wch: ACTOR_COL_WCH };
  ws["!cols"] = cols;

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "정비실적");
  XLSX.writeFile(wb, `하천계곡_불법시설_정비실적_${todayStamp()}.xlsx`);
}
