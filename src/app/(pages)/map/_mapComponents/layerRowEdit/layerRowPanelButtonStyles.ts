import { cn } from "@/lib/utils";

/** 패널 상단 레이어 토글 켜짐 — 배경 #1B97B6 · 글자 흰색 */
export const LAYER_ROW_PANEL_BUTTON_ACTIVE_CLASS =
  "border-[#1B97B6] bg-[#1B97B6] text-white hover:border-[#1789a6] hover:bg-[#1789a6] hover:text-white";

/** 패널 상단 레이어 토글 켜짐 인라인 스타일 */
export const LAYER_ROW_PANEL_BUTTON_ACTIVE_STYLE = {
  backgroundColor: "#1B97B6",
  borderColor: "#1B97B6",
  color: "#ffffff",
} as const;

/** 도로점용 분석 등 패널 헤더 액션 버튼 공통 스타일 */
export const layerRowPanelButtonClass = (
  variant: "default" | "danger" = "default",
  extra?: string
) =>
  cn(
    "rounded border px-2 py-1 text-[11px] font-medium transition-colors",
    "disabled:opacity-60 disabled:cursor-not-allowed",
    variant === "default" && "border-border text-foreground hover:bg-muted/50",
    variant === "danger" && "border-red-200 text-red-600 hover:bg-red-50",
    extra
  );
