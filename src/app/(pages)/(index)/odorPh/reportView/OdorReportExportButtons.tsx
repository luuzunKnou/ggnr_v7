'use client'

import { FileDown, FileText } from 'lucide-react'
import { cn } from '@/lib/utils'

type Props = {
  className?: string
  onExcel?: () => void
  onPdf?: () => void
  /** PDF 버튼 표시 (기본 true) — odorAdminV2 는 엑셀(보안서약)만 두고 PDF 숨김 */
  showPdf?: boolean
  /** 엑셀 버튼 강조(밝은 글자) — odorAdminV2 관제 지점 목록 엑셀 버튼과 같은 모양 */
  accentExcel?: boolean
  /** inline: 검색조건 옆 / floatTools: 관망조회 구역설정~도구와 동일 세로 플로팅 */
  variant?: 'inline' | 'floatTools'
}

const FLOAT_TOOL_BTN =
  'flex h-7 w-full shrink-0 cursor-pointer items-center justify-center gap-0.5 whitespace-nowrap rounded border border-border bg-background px-1.5 text-[11px] font-medium text-foreground hover:bg-muted/50'

/**
 * 관제 지점 V2 목록 엑셀 버튼과 동일 — dark_v2 팔레트의 한 단계 밝은 남색(--input) + slate-700 테두리 + 밝은 글자.
 * (선택된 칩의 primary 테두리·배경은 «적용 중» 표시라 동작 버튼에는 쓰지 않는다)
 */
const ACCENT_EXCEL_BTN =
  'inline-flex h-7 cursor-pointer items-center gap-1 rounded border border-slate-300 bg-white px-2 text-[12px] font-normal text-foreground transition-colors hover:bg-slate-100 active:bg-slate-200 dark:border-slate-700 dark:bg-input dark:hover:bg-slate-700 dark:active:bg-slate-600 disabled:cursor-not-allowed disabled:opacity-50'

/** 엑셀·PDF 버튼 — 클릭 동작은 onExcel/onPdf 로 받는다 (V1 은 미연결) */
export function OdorReportExportButtons({
  className,
  onExcel,
  onPdf,
  showPdf = true,
  accentExcel = false,
  variant = 'inline',
}: Props) {
  if (variant === 'floatTools') {
    return (
      <div className={cn('flex w-[5rem] flex-col gap-1 bg-transparent p-1', className)}>
        <button
          type="button"
          title="엑셀"
          onClick={() => onExcel?.()}
          className={FLOAT_TOOL_BTN}
        >
          <FileDown className="h-3 w-3 shrink-0" strokeWidth={2} aria-hidden />
          엑셀
        </button>
        {showPdf ? (
        <button
          type="button"
          title="PDF 인쇄"
          onClick={() => onPdf?.()}
          className={FLOAT_TOOL_BTN}
        >
          <FileText className="h-3 w-3 shrink-0" strokeWidth={2} aria-hidden />
          PDF
        </button>
        ) : null}
      </div>
    )
  }

  return (
    <div className={cn('flex shrink-0 items-center gap-1', className)}>
      <button
        type="button"
        title="엑셀"
        onClick={() => onExcel?.()}
        className={accentExcel ? ACCENT_EXCEL_BTN : 'standard-detail-hdr-btn cursor-pointer'}
      >
        <FileDown className="h-3 w-3" aria-hidden />
        엑셀
      </button>
      {showPdf ? (
        <button
          type="button"
          title="PDF 인쇄"
          onClick={() => onPdf?.()}
          className="standard-detail-hdr-btn cursor-pointer"
        >
          <FileText className="h-3 w-3" aria-hidden />
          PDF
        </button>
      ) : null}
    </div>
  )
}
