"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { FileSpreadsheet, Loader2 } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/app/shadcnComponents/ui/dialog";
import {
  exportRoadLedgerExcel,
  type RoadLedgerExcelMasterEntry,
} from "./exportRoadLedgerExcel";
import {
  loadRoadLedgerFacilityExportGroups,
  roadLedgerRdidSegment,
  type RoadLedgerExcelGroup,
  type RoadLedgerExcelProgress,
} from "./roadLedgerExcelSheet";
import {
  FacilityInfoSection,
  loadMasterSelection,
  MasterFieldPicker,
  saveMasterSelection,
} from "./RoadLedgerExcelParts";

const STORAGE_KEY = "ggnr_road_ledger_excel_master";

type Props = {
  rdid: string;
  /** 노선명 (제목·파일명) */
  roadTitle: string;
  /** 구간 속성 전체 (화면 표시값 포함) */
  masterEntries: RoadLedgerExcelMasterEntry[];
};

/** 도로대장 상세 — 엑셀 다운로드 버튼 + 구간 속성 항목 선택 창 */
export function RoadLedgerExcelDownload({ rdid, roadTitle, masterEntries }: Props) {
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [groups, setGroups] = useState<RoadLedgerExcelGroup[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<RoadLedgerExcelProgress | null>(null);
  const [error, setError] = useState<string | null>(null);

  const hasFacilityKey = roadLedgerRdidSegment(rdid) !== "";

  const masterFields = useMemo(
    () => masterEntries.map((e) => ({ key: e.fieldKey.trim().toLowerCase(), label: e.label })),
    [masterEntries]
  );

  /** 창이 열려 있는 동안 속성 목록이 갱신돼도 체크 상태가 초기화되지 않도록 ref로 읽음 */
  const masterFieldsRef = useRef(masterFields);
  masterFieldsRef.current = masterFields;

  // 창이 열릴 때 시설 종류(자동)·구간 속성 선택 상태 준비
  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    setSelected(loadMasterSelection(STORAGE_KEY, masterFieldsRef.current.map((f) => f.key)));
    setLoading(true);
    setLoadError(null);
    setError(null);
    setProgress(null);
    setGroups([]);

    void (async () => {
      try {
        const next = hasFacilityKey ? await loadRoadLedgerFacilityExportGroups([rdid]) : [];
        if (!cancelled) setGroups(next);
      } catch (e) {
        if (!cancelled) setLoadError(e instanceof Error ? e.message : "시설 정보를 불러오지 못했습니다.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [open, rdid, hasFacilityKey]);

  const sheetCount = (selected.size > 0 ? 1 : 0) + groups.length;

  const handleDownload = async () => {
    if (busy || sheetCount === 0) return;
    setBusy(true);
    setError(null);
    setProgress(null);
    try {
      saveMasterSelection(STORAGE_KEY, selected);
      await exportRoadLedgerExcel({
        rdid,
        roadTitle,
        master: masterEntries.filter((e) => selected.has(e.fieldKey.trim().toLowerCase())),
        groups,
        onProgress: setProgress,
      });
      setOpen(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : "엑셀 다운로드에 실패했습니다.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        title="엑셀 다운로드"
        className="inline-flex shrink-0 items-center gap-1 rounded border border-border bg-background px-2 py-1 text-[11px] text-foreground transition-colors hover:border-primary hover:text-primary"
      >
        <FileSpreadsheet className="h-3.5 w-3.5" aria-hidden />
        엑셀 다운로드
      </button>

      <Dialog open={open} onOpenChange={(next) => (!busy ? setOpen(next) : undefined)}>
        <DialogContent
          showCloseButton={!busy}
          onInteractOutside={(e) => {
            if (busy) e.preventDefault();
          }}
          className="!flex max-h-[min(85vh,720px)] w-[min(40rem,calc(100vw-2rem))] max-w-none flex-col gap-0 overflow-hidden rounded-[5px] p-0 sm:max-w-none"
        >
          <DialogHeader className="shrink-0 border-b border-border px-4 py-3 text-left">
            <DialogTitle className="text-base font-semibold text-foreground">
              엑셀 다운로드 · {roadTitle || "도로대장"}
            </DialogTitle>
            <DialogDescription className="text-[12px]">
              구간 속성은 선택한 항목만 담기고, 시설은 선택 없이 레이어 설정에서 체크된 항목이 모두 담깁니다.
            </DialogDescription>
          </DialogHeader>

          <div className="min-h-0 flex-1 space-y-2 overflow-y-auto overscroll-contain px-4 py-3 scrollbar-thin">
            {loadError && <p className="text-[12px] text-red-600">{loadError}</p>}
            {!hasFacilityKey && (
              <p className="text-[11px] text-chart-4">
                구간 식별번호(RDID)가 없어 시설 자료는 담을 수 없고 구간 속성만 받을 수 있습니다.
              </p>
            )}
            <MasterFieldPicker
              fields={masterFields}
              selected={selected}
              disabled={busy}
              onChange={setSelected}
            />
            <FacilityInfoSection
              groups={groups}
              loading={loading}
              hint="(구분별 시트 · 선택 없음)"
              emptyText="이 구간에 연결된 시설 자료가 없습니다."
            />
          </div>

          {error && <p className="shrink-0 border-t border-border px-4 py-2 text-[12px] text-red-600">{error}</p>}

          <div className="flex shrink-0 items-center justify-between gap-2 border-t border-border px-4 py-3">
            <span className="text-[12px] text-muted-foreground">시트 {sheetCount}개</span>
            <div className="flex gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => setOpen(false)}
                className="rounded border border-border bg-background px-3 py-1.5 text-[12px] hover:bg-muted/50 disabled:opacity-50"
              >
                취소
              </button>
              <button
                type="button"
                disabled={busy || loading || sheetCount === 0}
                onClick={() => void handleDownload()}
                className="inline-flex items-center justify-center gap-1.5 rounded border border-primary bg-primary px-3 py-1.5 text-[12px] font-medium text-primary-foreground hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />}
                {busy
                  ? progress
                    ? `불러오는 중 ${progress.done}/${progress.total} · ${progress.label}`
                    : "불러오는 중…"
                  : "다운로드"}
              </button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
