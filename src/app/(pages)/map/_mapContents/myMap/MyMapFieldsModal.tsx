'use client';

import { useEffect, useState } from 'react';
import { Check, Loader2, Lock, Minus, Save } from 'lucide-react';
import { call } from '@/lib/api';
import { cn } from '@/lib/utils';
import { Button } from '@/app/shadcnComponents/ui/button';
import { Input } from '@/app/shadcnComponents/ui/input';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/app/shadcnComponents/ui/dialog';

/**
 * 표 안에서 쓰는 체크박스·라디오. 브라우저 기본 모양은 확대·축소 배율에 따라 아래가 잘려 보이므로 직접 그린다.
 * 체크 표시는 CSS 상태(:checked)가 아니라 React 값(checked)으로 그린다 — 전역 input 스타일과 겹쳐도 항상 보이게.
 * 실제 input 은 투명하게 위에 겹쳐 두어 클릭·키보드·화면 낭독기는 그대로 동작한다.
 */
const BOX_BASE = 'pointer-events-none absolute inset-0 flex items-center justify-center border';
export function CheckBox({
  checked,
  indeterminate,
  disabled,
  onChange,
  label,
}: {
  checked: boolean;
  indeterminate?: boolean;
  disabled?: boolean;
  onChange: (checked: boolean) => void;
  label: string;
}) {
  const mixed = Boolean(indeterminate) && !checked;
  const on = checked || mixed;
  return (
    <span className={cn('relative block h-4 w-4 shrink-0', disabled && 'opacity-50')}>
      <span
        aria-hidden
        className={cn(BOX_BASE, 'rounded-[3px]', on ? 'border-primary bg-primary text-primary-foreground' : 'border-input bg-background')}
      >
        {checked ? <Check strokeWidth={3} className="h-3 w-3" /> : mixed ? <Minus strokeWidth={3} className="h-3 w-3" /> : null}
      </span>
      <input
        type="checkbox"
        aria-label={label}
        title={label}
        checked={checked}
        disabled={disabled}
        ref={(el) => {
          if (el) el.indeterminate = mixed;
        }}
        onChange={(e) => onChange(e.target.checked)}
        className="absolute inset-0 m-0 h-4 w-4 cursor-pointer opacity-0 disabled:cursor-default"
      />
    </span>
  );
}
export function RadioDot({
  checked,
  name,
  onChange,
  label,
  disabled,
}: {
  checked: boolean;
  name: string;
  onChange: () => void;
  label: string;
  disabled?: boolean;
}) {
  return (
    <span className={cn('relative block h-4 w-4 shrink-0', disabled && 'opacity-40')}>
      <span
        aria-hidden
        className={cn(BOX_BASE, 'rounded-full', checked ? 'border-primary bg-background' : 'border-input bg-background')}
      >
        {checked ? <span className="block h-2 w-2 rounded-full bg-primary" /> : null}
      </span>
      <input
        type="radio"
        name={name}
        aria-label={label}
        title={label}
        checked={checked}
        disabled={disabled}
        onChange={onChange}
        className="absolute inset-0 m-0 h-4 w-4 cursor-pointer opacity-0 disabled:cursor-default"
      />
    </span>
  );
}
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
  /** true: 설정 창(MyMapSettingsModal) 안의 탭으로 그린다 — 대화상자 틀·닫기 버튼 없이, 저장해도 창을 닫지 않는다 */
  embedded?: boolean;
};

export function MyMapFieldsModal({ open, tableName, layerTitle, onOpenChange, onChanged, embedded = false }: Props) {
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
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
      if (embedded) {
        setSaved(true);
        window.setTimeout(() => setSaved(false), 2500);
      } else {
        onOpenChange(false);
      }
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

  const content = (
    <>
        <DialogHeader className="shrink-0 space-y-1 border-b border-border px-4 py-3 text-left">
          {embedded ? null : (
            <DialogTitle className="text-sm font-semibold">레이어·필드 설정</DialogTitle>
          )}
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
          <p className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
            <Lock className="h-3 w-3 shrink-0" aria-hidden />
            영문명(테이블): <span className="font-mono text-foreground/80">{tableName ?? ''}</span>
            <span className="rounded bg-muted px-1.5 py-px text-[11px] text-muted-foreground">변경 불가</span>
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
                <table className="w-full table-fixed text-[12px]">
                  <colgroup>
                    <col />
                    <col className="w-14" />
                    <col className="w-16" />
                    <col className="w-[42%]" />
                  </colgroup>
                  <thead className="bg-muted/50">
                    <tr className="h-8">
                      <th className="px-2 text-left align-middle font-semibold leading-none">
                        <span
                          className="inline-flex items-center gap-1"
                          title="영문명(DB 컬럼명)은 올린 뒤 바꿀 수 없습니다. 한글명·고유·목록은 바꿀 수 있습니다."
                        >
                          영문
                          <Lock className="h-3 w-3 text-muted-foreground" aria-label="변경 불가" />
                        </span>
                      </th>
                      <th className="px-2 text-center align-middle font-semibold leading-none">고유</th>
                      <th className="px-2 align-middle font-semibold leading-none">
                        {/* 칸 높이 전체를 쓰는 flex 로 체크박스와 글자를 같은 가운데 선에 둔다 */}
                        <label className="flex h-8 cursor-pointer items-center justify-center gap-1.5">
                          <CheckBox
                            checked={listAllChecked}
                            indeterminate={listSomeChecked}
                            onChange={toggleListAll}
                            disabled={fields.length === 0}
                            label="목록 전체 선택"
                          />
                          목록
                        </label>
                      </th>
                      <th className="px-2 text-left align-middle font-semibold leading-none">한글</th>
                    </tr>
                  </thead>
                  <tbody>
                    {fields.map((f, idx) => (
                      <tr key={`${idx}:${f.defineFieldName}`} className="h-9 border-t border-border/60">
                        <td
                          className="truncate bg-muted/30 px-2 align-middle font-mono text-muted-foreground"
                          title={`${f.defineFieldName} (영문명은 바꿀 수 없습니다)`}
                        >
                          {f.defineFieldName}
                        </td>
                        <td className="px-2 align-middle">
                          <div className="flex h-7 items-center justify-center">
                          <RadioDot
                            name={`modalKey-${tableName}`}
                            checked={!!f.defineFieldIsKey}
                            label="고유(Key)로 사용"
                            onChange={() =>
                              setFields((prev) =>
                                prev.map((row, i) => ({
                                  ...row,
                                  defineFieldIsKey: i === idx,
                                }))
                              )
                            }
                          />
                          </div>
                        </td>
                        <td className="px-2 align-middle">
                          <div className="flex h-7 items-center justify-center">
                          <CheckBox
                            checked={!!f.defineFieldShowList}
                            label="목록에 표시"
                            onChange={(checked) =>
                              setFields((prev) =>
                                prev.map((row, i) => (i === idx ? { ...row, defineFieldShowList: checked } : row))
                              )
                            }
                          />
                          </div>
                        </td>
                        <td className="px-2 align-middle">
                          <Input
                            className="h-7 text-[12px]"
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
          {saved && <span className="mr-auto text-[11px] text-emerald-600">저장했습니다</span>}
          {!embedded && (
            <Button type="button" variant="outline" size="sm" className="h-8" onClick={() => onOpenChange(false)}>
            닫기
          </Button>
          )}
          <Button type="button" size="sm" className="h-8 gap-1" onClick={() => void save()} disabled={saving || loading || !tableName}>
            {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />}
            저장
          </Button>
        </DialogFooter>
    </>
  );
  if (embedded) return <div className="flex min-h-0 flex-1 flex-col">{content}</div>;
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[80vh] flex-col gap-0 overflow-hidden p-0 sm:max-w-xl">
        {content}
      </DialogContent>
    </Dialog>
  );
}
