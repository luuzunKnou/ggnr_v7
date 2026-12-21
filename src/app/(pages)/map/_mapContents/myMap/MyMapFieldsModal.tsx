'use client';

import { useEffect, useState } from 'react';
import { Loader2, Save } from 'lucide-react';
import { call } from '@/lib/api';
import { Button } from '@/app/shadcnComponents/ui/button';
import { Input } from '@/app/shadcnComponents/ui/input';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/app/shadcnComponents/ui/dialog';

type FieldRow = {
  defineFieldName: string;
  defineFieldKorName: string;
  defineFieldIsKey: boolean;
  defineFieldShowList: boolean;
};

type Props = {
  open: boolean;
  tableName: string | null;
  layerTitle?: string;
  onOpenChange: (open: boolean) => void;
  onChanged?: () => void;
};

export function MyMapFieldsModal({ open, tableName, layerTitle, onOpenChange, onChanged }: Props) {
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fields, setFields] = useState<FieldRow[]>([]);
  const [layerName, setLayerName] = useState('');
  const [origLayerName, setOrigLayerName] = useState('');

  useEffect(() => {
    if (!open || !tableName) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    void call('', 'POST', {
      service: 'myMapService',
      action: 'getMyLayer',
      params: { tableName },
    })
      .then((res) => {
        if (cancelled) return;
        const data = res?.data ?? res;
        const loadedName = String(data?.layer?.layerName ?? '');
        setLayerName(loadedName);
        setOrigLayerName(loadedName);
        const raw: FieldRow[] = Array.isArray(data?.fields) ? data.fields : [];
        const hasOgcFid = raw.some((f) => f.defineFieldName?.toLowerCase() === 'ogc_fid');
        let next = hasOgcFid
          ? raw
          : [
              {
                defineFieldName: 'ogc_fid',
                defineFieldKorName: '고유번호',
                defineFieldIsKey: false,
                defineFieldShowList: false,
              },
              ...raw,
            ];
        // key 미지정 시 ogc_fid를 기본 key로
        if (!next.some((f) => f.defineFieldIsKey)) {
          next = next.map((f) => ({
            ...f,
            defineFieldIsKey: f.defineFieldName?.toLowerCase() === 'ogc_fid',
          }));
        }
        setFields(next);
      })
      .catch((e) => {
        if (!cancelled) setError(e instanceof Error ? e.message : String(e));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, tableName]);

  const save = async () => {
    if (!tableName) return;
    const trimmedName = layerName.trim();
    if (!trimmedName) {
      setError('레이어 한글명을 입력하세요.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await call('', 'POST', {
        service: 'myMapService',
        action: 'updateMyLayer',
        params: {
          tableName,
          fields,
          ...(trimmedName !== origLayerName ? { layerName: trimmedName } : {}),
        },
      });
      onChanged?.();
      onOpenChange(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  };

  const listCheckedCount = fields.filter((f) => f.defineFieldShowList).length;
  const listAllChecked = fields.length > 0 && listCheckedCount === fields.length;
  const listSomeChecked = listCheckedCount > 0 && !listAllChecked;

  const toggleListAll = (checked: boolean) => {
    setFields((prev) => prev.map((row) => ({ ...row, defineFieldShowList: checked })));
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[80vh] flex-col gap-0 overflow-hidden p-0 sm:max-w-xl">
        <DialogHeader className="shrink-0 space-y-1 border-b border-border px-4 py-3 text-left">
          <DialogTitle className="text-sm font-semibold">레이어·필드 설정</DialogTitle>
          <div className="flex items-center gap-2 pt-1">
            <label className="shrink-0 text-[11px] text-muted-foreground" htmlFor="myMapLayerName">
              한글명
            </label>
            <Input
              id="myMapLayerName"
              className="h-7 text-[12px]"
              value={layerName}
              placeholder={layerTitle?.trim() || ''}
              onChange={(e) => setLayerName(e.target.value)}
              disabled={loading}
            />
          </div>
          <p className="text-[11px] text-muted-foreground">
            영문명(테이블): <span className="font-mono">{tableName ?? ''}</span>
          </p>
          <p className="text-[11px] text-muted-foreground">
            고유 = key · 기본값 ogc_fid · 다른 필드로 변경 가능
          </p>
        </DialogHeader>

        <div className="min-h-0 flex-1 overflow-auto px-4 py-3 text-[12px]">
          {loading ? (
            <div className="flex justify-center py-10 text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" />
            </div>
          ) : (
            <>
              {error && (
                <p className="mb-2 rounded border border-destructive/40 bg-destructive/10 px-2 py-1.5 text-destructive">
                  {error}
                </p>
              )}
              <div className="overflow-hidden rounded border border-border">
                <table className="w-full text-[11px]">
                  <thead className="bg-muted/50">
                    <tr>
                      <th className="px-2 py-1.5 text-left">영문</th>
                      <th className="px-2 py-1.5 text-center">고유</th>
                      <th className="px-2 py-1.5 text-center">
                        <label className="inline-flex cursor-pointer items-center justify-center gap-1">
                          <input
                            type="checkbox"
                            checked={listAllChecked}
                            ref={(el) => {
                              if (el) el.indeterminate = listSomeChecked;
                            }}
                            onChange={(e) => toggleListAll(e.target.checked)}
                            disabled={fields.length === 0}
                            title="목록 전체 선택"
                            aria-label="목록 전체 선택"
                          />
                          목록
                        </label>
                      </th>
                      <th className="px-2 py-1.5 text-left">한글</th>
                    </tr>
                  </thead>
                  <tbody>
                    {fields.map((f, idx) => (
                      <tr key={`${idx}:${f.defineFieldName}`} className="border-t border-border/60">
                        <td className="px-2 py-1 font-mono">{f.defineFieldName}</td>
                        <td className="px-2 py-1 text-center">
                          <input
                            type="radio"
                            name={`modalKey-${tableName}`}
                            checked={!!f.defineFieldIsKey}
                            onChange={() =>
                              setFields((prev) =>
                                prev.map((row, i) => ({
                                  ...row,
                                  defineFieldIsKey: i === idx,
                                }))
                              )
                            }
                          />
                        </td>
                        <td className="px-2 py-1 text-center">
                          <input
                            type="checkbox"
                            checked={!!f.defineFieldShowList}
                            onChange={(e) =>
                              setFields((prev) =>
                                prev.map((row, i) =>
                                  i === idx ? { ...row, defineFieldShowList: e.target.checked } : row
                                )
                              )
                            }
                          />
                        </td>
                        <td className="px-2 py-1">
                          <Input
                            className="h-7 text-[11px]"
                            value={f.defineFieldKorName}
                            onChange={(e) =>
                              setFields((prev) =>
                                prev.map((row, i) =>
                                  i === idx ? { ...row, defineFieldKorName: e.target.value } : row
                                )
                              )
                            }
                          />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>

        <DialogFooter className="shrink-0 border-t border-border px-4 py-3 sm:justify-end">
          <Button type="button" variant="outline" size="sm" className="h-8" onClick={() => onOpenChange(false)}>
            닫기
          </Button>
          <Button type="button" size="sm" className="h-8 gap-1" onClick={() => void save()} disabled={saving || loading || !tableName}>
            {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
            저장
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
