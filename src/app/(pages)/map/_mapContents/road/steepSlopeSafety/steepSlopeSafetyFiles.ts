/** 급경사지 안전점검 첨부 — file_data/gsan_ggsj_lm/{고유번호}/ */

export const STEEP_SLOPE_FILE_LAYER = "gsan_ggsj_lm";
export const STEEP_SLOPE_FILE_SER = "steepSlopeSafety";

export type SteepSlopePhotoSlotKey = "overview1" | "overview2" | "start" | "end";

/**
 * 서식에서 같은 칸인데 표기가 여러 개다.
 * 시설물 전경 칸: 시설물 전경, 전경, 급경사지 전경
 * 시점·종점 칸: 시점부/종점부 전경, 시점측/종점측 전경, 급경사지·비탈면 시점(우측)·종점(좌측)
 */
const SLOT_STEMS: { key: SteepSlopePhotoSlotKey; label: string; stems: string[] }[] = [
  { key: "overview1", label: "위치도", stems: ["위치도"] },
  { key: "overview2", label: "시설물 전경", stems: ["시설물전경", "전경", "급경사지전경"] },
  {
    key: "start",
    label: "시점부 전경",
    stems: ["시점부전경", "시점측전경", "급경사지시점(우측)", "비탈면시점(우측)"],
  },
  {
    key: "end",
    label: "종점부 전경",
    stems: ["종점부전경", "종점측전경", "급경사지종점(좌측)", "비탈면종점(좌측)"],
  },
];

export function steepSlopeFileStem(fileName: string): string {
  const base = String(fileName ?? "")
    .trim()
    .replace(/\.[^.]+$/, "");
  return base.replace(/\s+/g, "").replace(/^\[사진\d+\]/, "");
}

export function splitSteepSlopeSafetyFiles(fileNames: string[]): {
  slotFile: Partial<Record<SteepSlopePhotoSlotKey, string>>;
  attachments: string[];
} {
  const names = fileNames.map((n) => String(n ?? "").trim()).filter(Boolean);
  const used = new Set<string>();
  const slotFile: Partial<Record<SteepSlopePhotoSlotKey, string>> = {};
  for (const slot of SLOT_STEMS) {
    for (const stem of slot.stems) {
      const hit = names.find((name) => !used.has(name) && steepSlopeFileStem(name) === stem);
      if (!hit) continue;
      slotFile[slot.key] = hit;
      used.add(hit);
      break;
    }
  }
  return {
    slotFile,
    attachments: names.filter((name) => !used.has(name)),
  };
}

/** 고정 칸에 넣을 때 저장 파일명. 확장자는 올린 파일을 따른다. */
export function steepSlopeSlotSaveName(label: string, originalName: string): string {
  const extMatch = String(originalName ?? "").match(/(\.[^.]+)$/);
  const ext = (extMatch?.[1] ?? ".jpg").toLowerCase();
  return `${label}${ext}`;
}
