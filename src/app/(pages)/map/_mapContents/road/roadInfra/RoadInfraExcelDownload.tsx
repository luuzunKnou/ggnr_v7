"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { FileSpreadsheet, Loader2 } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/app/shadcnComponents/ui/dialog";
import type { DefineCodeRow } from "@/lib/defineLayerCodeDisplay";
import {
  getDefineFieldDisplayLabel,
  isDefineFieldFlagTrue,
  uniqueDefineLayerFields,
  type DefineFieldLike,
} from "../../../_mapComponents/standard/defineLayerRowUtils";
import { exportRoadInfraExcel, type RoadInfraExcelSource } from "./exportRoadInfraExcel";

const STORAGE_PREFIX = "ggnr_road_infra_excel_fields:";

type Props = {
  /** 시설 한글명 (제목·파일명) */
  layerName: string;
  /** 레이어 식별용 테이블명 (선택 항목 기억 키) */
  tableName: string;
  source: RoadInfraExcelSource;
  /** 레이어 전체 항목 (지오메트리 제외) */
  fields: DefineFieldLike[];
  codesByField: Record<string, DefineCodeRow[]>;
  /** 현재 조건의 전체 건수 */
  total: number;
  disabled?: boolean;
};

function fieldKey(f: DefineFieldLike): string {
  return String(f.define_field_name ?? "").trim().toLowerCase();
}

function loadSavedKeys(tableName: string): string[] | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = localStorage.getItem(STORAGE_PREFIX + tableName.trim().toLowerCase());
    if (!raw) return null;
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? parsed.map((x) => String(x)) : null;
  } catch {
    return null;
  }
}

function saveKeys(tableName: string, keys: string[]) {
  try {
    localStorage.setItem(STORAGE_PREFIX + tableName.trim().toLowerCase(), JSON.stringify(keys));
  } catch {
    /* ignore */
  }
}

/** 시설관리 목록 머리 — 엑셀 다운로드 버튼 + 항목 선택 창 */
export function RoadInfraExcelDownload({
  layerName,
  tableName,
  source,
  fields,
  codesByField,
  total,
  disabled,
}: Props) {
  const [open, setOpen] = useState(false);
  const [checked, setChecked] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<{ loaded: number; total: number } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const allFields = useMemo(() => uniqueDefineLayerFields(fields), [fields]);

  /** 창을 열 때 체크 상태 초기화 — 저장된 선택 > 상세보기 표시 항목 > 전체 */
  const handleOpen = useCallback(() => {
    const keys = allFields.map(fieldKey);
    const saved = loadSavedKeys(tableName)?.filter((k) => keys.includes(k)) ?? [];
    let initial: string[];
    if (saved.length > 0) {
      initial = saved;
    } else {
      const detail = allFields
        .filter((f) => isDefineFieldFlagTrue(f.define_field_show_detail))
        .map(fieldKey);
      initial = detail.length > 0 ? detail : keys;
    }
    setChecked(new Set(initial));
    setError(null);
    setProgress(null);
    setOpen(true);
  }, [allFields, tableName]);

  // 시설 종류가 바뀌면 창 닫기
  useEffect(() => {
    setOpen(false);
    setBusy(false);
  }, [tableName]);

  const toggle = (key: string) => {
    setChecked((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const handleDownload = async () => {
    const selected = allFields.filter((f) => checked.has(fieldKey(f)));
    if (selected.length === 0 || busy) return;
    setBusy(true);
    setError(null);
    setProgress({ loaded: 0, total });
    try {
      saveKeys(tableName, selected.map(fieldKey));
      await exportRoadInfraExcel({
        source,
        layerName,
        fields: selected,
        codesByField,
        onProgress: (loaded, t) => setProgress({ loaded, total: t }),
      });
      setOpen(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : "엑셀 다운로드에 실패했습니다.");
    } finally {
      setBusy(false);
    }
  };

  const selectedCount = allFields.filter((f) => checked.has(fieldKey(f))).length;

  return (
    <>
      <button
        type="button"
        onClick={handleOpen}
        disabled={disabled}
        title="엑셀 다운로드"
        className="inline-flex shrink-0 items-center gap-1 rounded border border-border bg-background px-2 py-1 text-[11px] text-foreground transition-colors hover:border-primary hover:text-primary disabled:cursor-not-allowed disabled:opacity-50"
      >
        <FileSpreadsheet className="h-3.5 w-3.5" aria-hidden />
        엑셀 다운로드
      </button>

      <Dialog open={open} onOpenChange={(next) => (!busy ? setOpen(next) : undefined)}>
        <DialogContent
          className="sm:max-w-xl"
          showCloseButton={!busy}
          onInteractOutside={(e) => {
            if (busy) e.preventDefault();
          }}
        >
          <DialogHeader>
            <DialogTitle>엑셀 다운로드 · {layerName}</DialogTitle>
            <DialogDescription>
              엑셀에 담을 항목을 선택하세요. 현재 조건의 전체 {total.toLocaleString()}건이 담깁니다.
              {source.spatialWkt ? " (지도 검색 범위 적용)" : ""}
            </DialogDescription>
          </DialogHeader>

          <div className="flex items-center justify-between gap-2">
            <span className="text-[12px] text-muted-foreground">
              선택 항목 {selectedCount}개 / 전체 {allFields.length}개
            </span>
            <div className="flex gap-1.5">
              <button
                type="button"
                disabled={busy}
                onClick={() => setChecked(new Set(allFields.map(fieldKey)))}
                className="rounded border border-border bg-background px-2 py-1 text-[11px] hover:bg-muted/50 disabled:opacity-50"
              >
                전체 선택
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => setChecked(new Set())}
                className="rounded border border-border bg-background px-2 py-1 text-[11px] hover:bg-muted/50 disabled:opacity-50"
              >
                전체 해제
              </button>
            </div>
          </div>

          <div className="max-h-[50vh] overflow-auto rounded-md border border-border p-2 scrollbar-thin">
            {allFields.length === 0 ? (
              <p className="py-6 text-center text-[12px] text-muted-foreground">
                선택할 항목이 없습니다.
              </p>
            ) : (
              <ul className="grid grid-cols-2 gap-x-3 gap-y-1">
                {allFields.map((f) => {
                  const key = fieldKey(f);
                  const label = getDefineFieldDisplayLabel(
                    String(f.define_field_name ?? ""),
                    f.define_field_kor_name
                  );
                  return (
                    <li key={key}>
                      <label className="flex cursor-pointer items-center gap-1.5 rounded px-1 py-1 text-[12px] hover:bg-muted/50">
                        <input
                          type="checkbox"
                          checked={checked.has(key)}
                          disabled={busy}
                          onChange={() => toggle(key)}
                          className="h-3.5 w-3.5 shrink-0 cursor-pointer rounded border-border text-primary focus:ring-primary/30"
                        />
                        <span className="min-w-0 truncate" title={label}>
                          {label}
                        </span>
                      </label>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          {error && <p className="text-[12px] text-red-600">{error}</p>}

          <DialogFooter>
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
              disabled={busy || selectedCount === 0}
              onClick={() => void handleDownload()}
              className="inline-flex items-center justify-center gap-1.5 rounded border border-primary bg-primary px-3 py-1.5 text-[12px] font-medium text-primary-foreground hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />}
              {busy
                ? progress && progress.total > 0
                  ? `불러오는 중 ${progress.loaded.toLocaleString()} / ${progress.total.toLocaleString()}`
                  : "불러오는 중…"
                : "다운로드"}
            </button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
