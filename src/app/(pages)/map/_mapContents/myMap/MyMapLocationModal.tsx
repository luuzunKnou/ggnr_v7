'use client';

/**
 * 나의지도 «위치 설정» — 올린 Excel 레이어의 위치(도형)만 다시 만든다.
 * 속성 값·레이어명·스타일은 그대로이고, 지정한 열로 필지(주소 방식)나 점(X·Y 방식)을 다시 찾는다.
 * 방식은 올릴 때 정한 것(주소 / X·Y)을 유지한다.
 */
import { useEffect, useMemo, useState } from 'react';
import { Loader2, MapPinned } from 'lucide-react';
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
import { EMPTY_SPLIT_ADDRESS_CONFIG, isSplitAddressConfigReady, type SplitAddressConfig } from '@/lib/addressSplitColumns';
import type { MyMapLocationConfig } from '@/lib/myMapLocationConfig';
import { UPLOAD_CRS_OPTIONS } from '../userDataUpload/userDataUploadConfig';

type Field = { defineFieldName: string; defineFieldKorName: string };
type LayerInfo = { coorStand?: string; geomType?: string; location?: MyMapLocationConfig };
type Result = {
  total: number;
  // 주소 방식
  parcelTotal?: number;
  parcelMatched?: number;
  partialRowCount?: number;
  failedRowCount?: number;
  failCounts?: Record<string, number>;
  failures?: Array<{ row: number; address: string; reason: string }>;
  // X·Y 방식
  located?: number;
  missing?: number;
  swapped?: number;
};

const FAIL_LABELS: Record<string, string> = {
  empty: '주소 없음',
  no_jibun: '지번 없음',
  parse: '읍면·리를 찾지 못함',
  ambiguous_ri: '같은 이름의 리가 여러 읍면에 있음',
  ambiguous_jibun: '지번 표기가 모호함',
  road_address: '도로명 주소를 지번으로 바꾸지 못함',
  no_parcel: '해당 지번의 필지 없음',
};

const selectClass =
  'h-8 w-full rounded-md border border-input bg-background px-2 text-[12px] focus:outline-none focus:ring-1 focus:ring-ring';

type Props = {
  open: boolean;
  tableName: string | null;
  layerTitle?: string;
  onOpenChange: (open: boolean) => void;
  /** 위치를 다시 만든 뒤 (지도·상세 새로고침용) */
  onChanged?: () => void;
  /** true: 설정 창(MyMapSettingsModal) 안의 탭으로 그린다 — 대화상자 틀·닫기 버튼 없이 */
  embedded?: boolean;
};

export function MyMapLocationModal({ open, tableName, layerTitle, onOpenChange, onChanged, embedded = false }: Props) {
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fields, setFields] = useState<Field[]>([]);
  const [layer, setLayer] = useState<LayerInfo | null>(null);
  const [result, setResult] = useState<Result | null>(null);

  // 주소 방식
  const [addrMode, setAddrMode] = useState<'single' | 'split'>('single');
  const [addrCol, setAddrCol] = useState('');
  const [split, setSplit] = useState<SplitAddressConfig>(EMPTY_SPLIT_ADDRESS_CONFIG);
  const [ambiguousAsBubun, setAmbiguousAsBubun] = useState(false);
  // X·Y 방식
  const [xCol, setXCol] = useState('');
  const [yCol, setYCol] = useState('');
  const [epsg, setEpsg] = useState('5181');
  const [autoSwap, setAutoSwap] = useState(true);

  useEffect(() => {
    if (!open || !tableName) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    setResult(null);
    void call('', 'POST', { service: 'myMapService', action: 'getMyLayer', params: { tableName } })
      .then((res) => {
        if (cancelled) return;
        const d = (res?.data ?? res) as {
          layer?: LayerInfo;
          fields?: Array<{ defineFieldName: string; defineFieldKorName: string }>;
        };
        const list = (d?.fields ?? []).filter((f) => f.defineFieldName && f.defineFieldName !== 'ogc_fid');
        setFields(list);
        setLayer(d?.layer ?? null);
        const find = (re: RegExp) =>
          list.find((f) => re.test(f.defineFieldKorName) || re.test(f.defineFieldName))?.defineFieldName ?? '';
        const loc = d?.layer?.location;
        // 저장된 설정이 있으면 그것을, 없으면 이름으로 짐작해 채운다
        setAddrMode('single');
        setAddrCol(find(/주소|소재|위치|지번|address|addr/i));
        setSplit(EMPTY_SPLIT_ADDRESS_CONFIG);
        setAmbiguousAsBubun(false);
        setXCol(find(/경도|^x|lon|x좌표/i));
        setYCol(find(/위도|^y|lat|y좌표/i));
        setEpsg('5181');
        setAutoSwap(true);
        if (loc?.kind === 'ADDR') {
          setAmbiguousAsBubun(loc.ambiguousAsBubun === true);
          if (loc.mode === 'split') {
            setAddrMode('split');
            setSplit({ ...EMPTY_SPLIT_ADDRESS_CONFIG, ...loc.split });
          } else if (loc.jibunCol) {
            // 예전에 «주소 열 + 지번 열»로 올린 레이어 — 열 구분으로 바꿔 보여 준다 (주소 열 = 읍면동 칸)
            setAddrMode('split');
            setSplit({ ...EMPTY_SPLIT_ADDRESS_CONFIG, emdCol: loc.addrCol, jibunCol: loc.jibunCol });
          } else {
            setAddrCol(loc.addrCol);
          }
        } else if (loc?.kind === 'XY') {
          setXCol(loc.xCol);
          setYCol(loc.yCol);
          setEpsg(String(loc.sourceEpsg));
          setAutoSwap(loc.autoSwap !== false);
        }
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

  const isAddr = layer?.coorStand === 'ADDR';
  const isXy = layer?.coorStand === 'XY';
  const options = useMemo(
    () =>
      fields.map((f) => (
        <option key={f.defineFieldName} value={f.defineFieldName}>
          {f.defineFieldKorName && f.defineFieldKorName !== f.defineFieldName
            ? `${f.defineFieldKorName} (${f.defineFieldName})`
            : f.defineFieldName}
        </option>
      )),
    [fields]
  );

  const buildLocation = (): MyMapLocationConfig | string => {
    if (isXy) {
      if (!xCol || !yCol) return 'X·Y 열을 선택하세요.';
      return { kind: 'XY', xCol, yCol, sourceEpsg: Number(epsg), autoSwap };
    }
    if (addrMode === 'split') {
      if (!isSplitAddressConfigReady(split)) return '읍면동·지번 열을 선택하세요.';
      return { kind: 'ADDR', mode: 'split', split, ambiguousAsBubun };
    }
    if (!addrCol) return '주소 열을 선택하세요.';
    return { kind: 'ADDR', mode: 'single', addrCol, ambiguousAsBubun };
  };

  const apply = async () => {
    if (!tableName) return;
    const loc = buildLocation();
    if (typeof loc === 'string') {
      setError(loc);
      return;
    }
    if (
      !window.confirm(
        '지정한 열로 위치(도형)를 다시 만듭니다. 기존 위치는 바뀌지만 속성 값·스타일은 그대로입니다. 계속할까요?'
      )
    ) {
      return;
    }
    setSaving(true);
    setError(null);
    setResult(null);
    try {
      const res = await call('', 'POST', {
        service: 'myMapService',
        action: 'relocateMyLayer',
        params: { tableName, location: loc },
      });
      setResult((res?.data ?? res) as Result);
      onChanged?.();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setSaving(false);
    }
  };

  const splitSelect = (label: string, key: keyof SplitAddressConfig, required?: boolean) => (
    <div className="grid grid-cols-[4.5rem_minmax(0,1fr)] items-center gap-2">
      <span className="text-muted-foreground">
        {label}
        {required ? <span className="text-destructive"> *</span> : null}
      </span>
      <select className={selectClass} value={split[key]} onChange={(e) => setSplit((p) => ({ ...p, [key]: e.target.value }))}>
        <option value="">선택 안 함</option>
        {options}
      </select>
    </div>
  );

  const content = (
    <>
        <DialogHeader className="shrink-0 space-y-1 border-b border-border px-4 py-3 text-left">
          {embedded ? null : (
            <DialogTitle className="flex items-center gap-1.5 text-sm font-semibold">
            <MapPinned className="h-4 w-4" /> 위치 설정{layerTitle ? ` · ${layerTitle}` : ''}
          </DialogTitle>
          )}
          <p className="text-[11px] text-muted-foreground">
            지정한 열로 위치(도형)만 다시 만듭니다. 속성 값·한글명·스타일은 그대로입니다.
          </p>
        </DialogHeader>
        <div className="min-h-0 flex-1 space-y-3 overflow-auto px-4 py-3 text-[12px]">
          {loading ? (
            <div className="flex justify-center py-10 text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" />
            </div>
          ) : !isAddr && !isXy ? (
            <p className="text-muted-foreground">이 레이어는 위치를 다시 지정할 수 없습니다. (Excel 레이어만 가능)</p>
          ) : (
            <>
              {error && (
                <p className="rounded border border-destructive/40 bg-destructive/10 px-2 py-1.5 text-destructive">{error}</p>
              )}

              {isAddr && (
                <div className="space-y-2">
                  <div className="flex gap-4">
                    {(
                      [
                        ['single', '한 열에 주소'],
                        ['split', '읍면동·리·지번 열 구분'],
                      ] as const
                    ).map(([v, label]) => (
                      <label key={v} className="flex cursor-pointer items-center gap-1.5">
                        <input type="radio" name="relocAddrMode" checked={addrMode === v} onChange={() => setAddrMode(v)} />
                        {label}
                      </label>
                    ))}
                  </div>
                  {addrMode === 'single' ? (
                    <>
                      <div className="grid grid-cols-[4.5rem_minmax(0,1fr)] items-center gap-2">
                        <span className="text-muted-foreground">
                          주소 열<span className="text-destructive"> *</span>
                        </span>
                        <select className={selectClass} value={addrCol} onChange={(e) => setAddrCol(e.target.value)}>
                          <option value="">선택</option>
                          {options}
                        </select>
                      </div>
                      <p className="text-[11px] text-muted-foreground">
                        지번이 다른 열에 있으면 «읍면동·리·지번 열 구분»을 고르세요.
                      </p>
                    </>
                  ) : (
                    <div className="space-y-2 rounded-md border border-border bg-muted/20 p-2">
                      {splitSelect('시도', 'sidoCol')}
                      <div className="grid grid-cols-[4.5rem_minmax(0,1fr)] items-center gap-2">
                        <span className="text-muted-foreground">고정 시도</span>
                        <Input
                          className="h-8 text-[12px]"
                          placeholder="열 값이 비면 사용 (예: 경상북도)"
                          value={split.sidoFixed}
                          onChange={(e) => setSplit((p) => ({ ...p, sidoFixed: e.target.value }))}
                        />
                      </div>
                      {splitSelect('시군구', 'sigunguCol')}
                      <div className="grid grid-cols-[4.5rem_minmax(0,1fr)] items-center gap-2">
                        <span className="text-muted-foreground">고정 시군구</span>
                        <Input
                          className="h-8 text-[12px]"
                          placeholder="열 값이 비면 사용 (예: 의성군)"
                          value={split.sigunguFixed}
                          onChange={(e) => setSplit((p) => ({ ...p, sigunguFixed: e.target.value }))}
                        />
                      </div>
                      {splitSelect('읍면동', 'emdCol', true)}
                      {splitSelect('리', 'riCol')}
                      {splitSelect('지번', 'jibunCol', true)}
                      {splitSelect('부번', 'bubunCol')}
                      {splitSelect('산여부', 'sanCol')}
                    </div>
                  )}
                  <label className="flex cursor-pointer items-start gap-1.5 text-amber-700 dark:text-amber-300">
                    <input
                      type="checkbox"
                      className="mt-0.5"
                      checked={ambiguousAsBubun}
                      onChange={(e) => setAmbiguousAsBubun(e.target.checked)}
                    />
                    <span>
                      숫자 사이 공백·~를 부번(-)으로 보기 (예: 9 2 → 9-2, 180~1 → 180-1). 끄면 모호한 지번은 위치 없이 남습니다.
                    </span>
                  </label>
                </div>
              )}

              {isXy && (
                <div className="space-y-2">
                  <div className="grid grid-cols-[4.5rem_minmax(0,1fr)] items-center gap-2">
                    <span className="text-muted-foreground">
                      X 좌표<span className="text-destructive"> *</span>
                    </span>
                    <select className={selectClass} value={xCol} onChange={(e) => setXCol(e.target.value)}>
                      <option value="">선택</option>
                      {options}
                    </select>
                  </div>
                  <div className="grid grid-cols-[4.5rem_minmax(0,1fr)] items-center gap-2">
                    <span className="text-muted-foreground">
                      Y 좌표<span className="text-destructive"> *</span>
                    </span>
                    <select className={selectClass} value={yCol} onChange={(e) => setYCol(e.target.value)}>
                      <option value="">선택</option>
                      {options}
                    </select>
                  </div>
                  <div className="grid grid-cols-[4.5rem_minmax(0,1fr)] items-center gap-2">
                    <span className="text-muted-foreground">좌표계</span>
                    <select className={selectClass} value={epsg} onChange={(e) => setEpsg(e.target.value)}>
                      {UPLOAD_CRS_OPTIONS.map((o) => (
                        <option key={o.code} value={o.code}>
                          {o.label} · EPSG:{o.code}
                        </option>
                      ))}
                    </select>
                  </div>
                  {epsg === '4326' && (
                    <label className="flex cursor-pointer items-center gap-1.5 text-muted-foreground">
                      <input type="checkbox" checked={autoSwap} onChange={(e) => setAutoSwap(e.target.checked)} />
                      경도·위도 순서가 바뀐 행을 자동으로 맞바꿈
                    </label>
                  )}
                </div>
              )}

              {result && (
                <div className={cn('space-y-1 rounded-md border border-border bg-muted/30 px-3 py-2')}>
                  <p className="font-medium text-foreground">위치를 다시 만들었습니다.</p>
                  {isAddr ? (
                    <>
                      <p>
                        {result.total.toLocaleString()}행 · 필지 {result.parcelTotal?.toLocaleString()}개 중{' '}
                        {result.parcelMatched?.toLocaleString()}개 찾음
                      </p>
                      {(result.partialRowCount ?? 0) > 0 && (
                        <p className="text-amber-600">일부 필지만 찾은 행 {result.partialRowCount}건</p>
                      )}
                      {(result.failedRowCount ?? 0) > 0 && (
                        <>
                          <p className="text-amber-600">필지를 찾지 못한 행 {result.failedRowCount}건 (위치 없음)</p>
                          {Object.entries(result.failCounts ?? {}).map(([k, n]) => (
                            <p key={k} className="text-muted-foreground">
                              · {FAIL_LABELS[k] ?? k} {n}건
                            </p>
                          ))}
                        </>
                      )}
                    </>
                  ) : (
                    <>
                      <p>
                        {result.total.toLocaleString()}행 중 {result.located?.toLocaleString()}행에 위치를 만들었습니다.
                      </p>
                      {(result.missing ?? 0) > 0 && (
                        <p className="text-amber-600">좌표가 없거나 숫자가 아닌 행 {result.missing}건 (위치 없음)</p>
                      )}
                      {(result.swapped ?? 0) > 0 && <p className="text-muted-foreground">경도·위도를 맞바꾼 행 {result.swapped}건</p>}
                    </>
                  )}
                </div>
              )}
            </>
          )}
        </div>
        <DialogFooter className="shrink-0 border-t border-border px-4 py-3 sm:justify-end">
          {!embedded && (
            <Button type="button" variant="outline" size="sm" className="h-8" onClick={() => onOpenChange(false)}>
            닫기
          </Button>
          )}
          <Button
            type="button"
            size="sm"
            className="h-8 gap-1"
            onClick={() => void apply()}
            disabled={saving || loading || !tableName || (!isAddr && !isXy)}
          >
            {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <MapPinned className="h-3.5 w-3.5" />}
            위치 다시 만들기
          </Button>
        </DialogFooter>
    </>
  );
  if (embedded) return <div className="flex min-h-0 flex-1 flex-col">{content}</div>;
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[85vh] flex-col gap-0 overflow-hidden p-0 sm:max-w-lg">
        {content}
      </DialogContent>
    </Dialog>
  );
}
