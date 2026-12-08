"use client";

import { useEffect, useRef, useState } from "react";
import { FileSpreadsheet, Loader2 } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/app/shadcnComponents/ui/dialog";
import {
  exportRoadLedgerBulkExcel,
  fetchRoadLedgerMasterRowMap,
  type RoadLedgerBulkItem,
} from "./exportRoadLedgerBulkExcel";
import {
  loadRoadLedgerFacilityExportGroups,
  type RoadLedgerExcelGroup,
  type RoadLedgerExcelProgress,
} from "./roadLedgerExcelSheet";
import { fetchRoadLedgerDefineFieldLabels } from "./roadLedgerDefineFieldLabels";
import { ROAD_LEDGER_SUMMARY_LAYER_ID } from "./roadLedgerDocLayerMap";
import {
  buildRoadLedgerMasterEntries,
  type RoadLedgerMasterEntry,
} from "./roadLedgerMasterEntries";
import {
  FacilityInfoSection,
  loadMasterSelection,
  MasterFieldPicker,
  saveMasterSelection,
  type MasterPickField,
} from "./RoadLedgerExcelParts";

const STORAGE_KEY = "ggnr_road_ledger_bulk_excel_master";

type Props = {
  /** 현재 목록에 보이는 항목 (검색 결과 포함) */
  items: RoadLedgerBulkItem[];
  /** 도로의 종류 표시용 프로젝트 키 */
  project: string;
  disabled?: boolean;
};

/** 도로대장 목록 — 일괄 다운로드 버튼 + 구간 속성 항목 선택 창 */
export function RoadLedgerBulkExcelDownload({ items, project, disabled }: Props) {
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [groups, setGroups] = useState<RoadLedgerExcelGroup[]>([]);
  const [masterFields, setMasterFields] = useState<MasterPickField[]>([]);
  const [entriesByOgcFid, setEntriesByOgcFid] = useState<Map<number, RoadLedgerMasterEntry[]>>(new Map());
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<RoadLedgerExcelProgress | null>(null);
  const [error, setError] = useState<string | null>(null);

  /** 창이 열려 있는 동안 목록이 바뀌어도 이미 불러온 자료와 어긋나지 않도록 열릴 때 값을 고정 */
  const itemsRef = useRef(items);
  itemsRef.current = items;
  const [snapshot, setSnapshot] = useState<RoadLedgerBulkItem[]>([]);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    const target = itemsRef.current;
    setSnapshot(target);
    setLoading(true);
    setLoadError(null);
    setError(null);
    setProgress(null);
    setGroups([]);
    setMasterFields([]);
    setEntriesByOgcFid(new Map());

    void (async () => {
      try {
        const [labels, rowMap, nextGroups] = await Promise.all([
          fetchRoadLedgerDefineFieldLabels(ROAD_LEDGER_SUMMARY_LAYER_ID),
          fetchRoadLedgerMasterRowMap(target.map((t) => t.ogcFid)),
          loadRoadLedgerFacilityExportGroups(target.map((t) => t.rdid)),
        ]);
        if (cancelled) return;

        const entries = new Map<number, RoadLedgerMasterEntry[]>();
        const fieldMap = new Map<string, MasterPickField>();
        for (const it of target) {
          const row = rowMap.get(it.ogcFid);
          if (!row) continue;
          const list = buildRoadLedgerMasterEntries(row, labels, project);
          entries.set(it.ogcFid, list);
          for (const e of list) {
            const key = e.fieldKey.trim().toLowerCase();
            if (!fieldMap.has(key)) fieldMap.set(key, { key, label: e.label });
          }
        }
        const fields = [...fieldMap.values()];
        setEntriesByOgcFid(entries);
        setMasterFields(fields);
        setSelected(loadMasterSelection(STORAGE_KEY, fields.map((f) => f.key)));
        setGroups(nextGroups);
      } catch (e) {
        if (!cancelled) setLoadError(e instanceof Error ? e.message : "자료를 불러오지 못했습니다.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [open, project]);

  const handleDownload = async () => {
    if (busy || loading || snapshot.length === 0) return;
    setBusy(true);
    setError(null);
    setProgress(null);
    try {
      saveMasterSelection(STORAGE_KEY, selected);
      await exportRoadLedgerBulkExcel({
        items: snapshot,
        entriesByOgcFid,
        masterFields,
        selectedKeys: selected,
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

  const sheetCount = 1 + (selected.size > 0 ? 1 : 0) + groups.length;

  return (
    <>
      <button
        type="button"
        disabled={disabled}
        onClick={() => setOpen(true)}
        title="목록 전체를 엑셀로 일괄 다운로드"
        className="inline-flex shrink-0 items-center gap-1 rounded border border-border bg-background px-2 py-1 text-[11px] text-foreground transition-colors hover:border-primary hover:text-primary disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:border-border disabled:hover:text-foreground"
      >
        <FileSpreadsheet className="h-3.5 w-3.5" aria-hidden />
        일괄 다운로드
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
              도로대장 일괄 다운로드
            </DialogTitle>
            <DialogDescription className="text-[12px]">
              현재 목록 {snapshot.length.toLocaleString()}건 기준입니다. 첫 시트는 목록, 둘째 시트는 구간 속성,
              이후 시설 구분별 시트가 만들어집니다. 시설 시트에는 연결된 도로대장 열이 추가됩니다.
            </DialogDescription>
          </DialogHeader>

          <div className="min-h-0 flex-1 space-y-2 overflow-y-auto overscroll-contain px-4 py-3 scrollbar-thin">
            {loadError && <p className="text-[12px] text-red-600">{loadError}</p>}
            {loading ? (
              <p className="py-8 text-center text-[12px] text-muted-foreground">불러오는 중…</p>
            ) : (
              <>
                <MasterFieldPicker
                  fields={masterFields}
                  selected={selected}
                  disabled={busy}
                  onChange={setSelected}
                />
                <FacilityInfoSection
                  groups={groups}
                  loading={false}
                  hint="(구분별 시트 · 선택 없음 · 목록 전체 합산)"
                  emptyText="목록에 연결된 시설 자료가 없습니다."
                />
              </>
            )}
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
                disabled={busy || loading || snapshot.length === 0}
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
