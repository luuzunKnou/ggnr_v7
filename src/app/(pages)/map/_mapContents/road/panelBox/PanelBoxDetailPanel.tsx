'use client';

import { useEffect, useMemo, useState } from 'react';
import { Search, X } from 'lucide-react';
import { call } from '@/lib/api';
import { cn } from '@/lib/utils';
import {
  RoadLightingDetailSection,
  RoadLightingDetailTable,
  RoadLightingDetailTd,
  roadLightingDetailCell as cell,
  type RoadLightingDetailPair,
} from '../roadLighting/roadLightingDetailUi';
import type { StreetLightListItem } from '../streetLight/streetLightTypes';
import type { PanelBoxDetail } from './panelBoxTypes';

type Props = {
  id: string;
  onClose: () => void;
  onOpenStreetLight?: (key: string) => void;
};

type DetailResult = {
  id: string;
  item: PanelBoxDetail | null;
  lamps: StreetLightListItem[];
  error: string | null;
};

export function PanelBoxDetailPanel({ id, onClose, onOpenStreetLight }: Props) {
  const [result, setResult] = useState<DetailResult | null>(null);
  const [lampKeyword, setLampKeyword] = useState('');
  const current = result && result.id === id ? result : null;
  const loading = current === null;
  const item = current?.item ?? null;
  const lamps = current?.lamps ?? [];
  const error = current?.error ?? null;

  useEffect(() => {
    setLampKeyword('');
  }, [id]);

  const filteredLamps = useMemo(() => {
    const q = lampKeyword.trim().toLowerCase();
    if (!q) return lamps;
    return lamps.filter((lamp) => {
      const loc = lamp.location.trim().toLowerCase();
      const no = lamp.manageNo.trim().toLowerCase();
      return loc.includes(q) || no.includes(q);
    });
  }, [lamps, lampKeyword]);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const res = await call('', 'POST', {
          service: 'panelBoxService',
          action: 'get',
          params: { id },
        });
        if (cancelled) return;
        const data = res?.data ?? res;
        const detail = (data?.item as PanelBoxDetail | null) ?? null;
        let linked: StreetLightListItem[] = [];
        const manageNo = String(detail?.manageNo ?? '').trim();
        if (manageNo && manageNo !== '-') {
          try {
            const lampRes = await call('', 'POST', {
              service: 'streetLightService',
              action: 'listByPanelBox',
              params: { manageNo },
            });
            if (!cancelled) {
              const lampData = lampRes?.data ?? lampRes;
              linked = Array.isArray(lampData?.items)
                ? (lampData.items as StreetLightListItem[])
                : [];
            }
          } catch {
            linked = [];
          }
        }
        if (cancelled) return;
        setResult({ id, item: detail, lamps: linked, error: null });
      } catch (e: unknown) {
        if (cancelled) return;
        setResult({
          id,
          item: null,
          lamps: [],
          error: e instanceof Error ? e.message : String(e),
        });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [id]);

  const basicPairs: RoadLightingDetailPair[] = item
    ? [
        ['관리번호', cell(item.manageNo), '시설종류', cell(item.fcltType)],
        ['행정동', cell(item.hangdong), '노선', cell(item.roadLine)],
        ['세부지역', cell(item.detailArea), '분전함형태', cell(item.boxType)],
        ['주소', cell(item.addr)],
      ]
    : [];

  const controlPairs: RoadLightingDetailPair[] = item
    ? [
        ['분전함업체', cell(item.boxVendor), '제어기종류', cell(item.ctrlType)],
        ['제어기업체', cell(item.ctrlVendor), '배선차단기(A)', cell(item.wireBreakerA)],
        ['누전차단기(A)', cell(item.leakBreakerA), '전자접촉기', cell(item.magnetContactor)],
        ['서지보호기', cell(item.surgeProtector), '보조제어기', cell(item.auxCtrl)],
      ]
    : [];

  const powerPairs: RoadLightingDetailPair[] = item
    ? [
        ['계량기번호', cell(item.meterNo), '계약전력(kW)', cell(item.contractKw)],
        ['고객번호', cell(item.custNo), '개통번호', cell(item.openNo)],
        ['모뎀S/N', cell(item.modemSn)],
      ]
    : [];

  const installPairs: RoadLightingDetailPair[] = item
    ? [
        ['설치업체', cell(item.installVendor)],
        ['최초설치일자', cell(item.firstInstallYmd), '철거일자', cell(item.removeYmd)],
        ['메모', cell(item.memo)],
      ]
    : [];

  return (
    <div className="flex h-full min-h-0 flex-col bg-muted">
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-border bg-background px-3 py-1.5">
        <span className="truncate text-sm font-semibold">분전함 상세</span>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={onClose}
            className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
            title="닫기"
            aria-label="닫기"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      <div className="flex min-h-0 flex-1 flex-col overflow-auto p-2">
        {loading && (
          <p className="px-1 py-2 text-[11px] text-muted-foreground">불러오는 중</p>
        )}
        {!loading && error && (
          <p className="px-1 py-2 text-[11px] text-destructive">{error}</p>
        )}
        {!loading && !error && !item && (
          <p className="px-1 py-2 text-[11px] text-muted-foreground">항목을 찾을 수 없습니다.</p>
        )}
        {!loading && item && (
          <>
            <RoadLightingDetailSection title="기본정보">
              <RoadLightingDetailTable pairs={basicPairs} />
            </RoadLightingDetailSection>
            <RoadLightingDetailSection title="제어설비">
              <RoadLightingDetailTable pairs={controlPairs} />
            </RoadLightingDetailSection>
            <RoadLightingDetailSection title="전력·통신">
              <RoadLightingDetailTable pairs={powerPairs} />
            </RoadLightingDetailSection>
            <RoadLightingDetailSection title="설치·이력">
              <RoadLightingDetailTable pairs={installPairs} />
            </RoadLightingDetailSection>
            <RoadLightingDetailSection
              title={
                lampKeyword.trim()
                  ? `연결 가로등 ${filteredLamps.length.toLocaleString('ko-KR')} / ${lamps.length.toLocaleString('ko-KR')}개`
                  : `연결 가로등 ${lamps.length.toLocaleString('ko-KR')}개`
              }
            >
              {lamps.length === 0 ? (
                <p className="text-[11px] text-muted-foreground">연결된 가로등이 없습니다.</p>
              ) : (
                <div className="space-y-1.5">
                  <div className="relative min-w-0">
                    <Search className="absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                    <input
                      value={lampKeyword}
                      onChange={(e) => setLampKeyword(e.target.value)}
                      placeholder="위치·관리번호 검색"
                      className="h-7 w-full rounded border border-border bg-background pl-7 pr-2 text-[11px] outline-none focus:border-primary focus:ring-1 focus:ring-primary/25"
                    />
                  </div>
                  {filteredLamps.length === 0 ? (
                    <p className="text-[11px] text-muted-foreground">검색 결과가 없습니다.</p>
                  ) : (
                    <div className="max-h-52 overflow-auto scrollbar-thin">
                      <table className="w-full border-collapse">
                        <thead className="sticky top-0 z-[1]">
                          <tr>
                            <th className="border border-border bg-muted/95 px-1.5 py-1 text-center text-[10px] font-semibold text-muted-foreground backdrop-blur-sm">
                              위치
                            </th>
                            <th className="w-[88px] border border-border bg-muted/95 px-1.5 py-1 text-center text-[10px] font-semibold text-muted-foreground backdrop-blur-sm">
                              관리번호
                            </th>
                          </tr>
                        </thead>
                        <tbody>
                          {filteredLamps.map((lamp) => {
                            const hasLoc =
                              Boolean(lamp.location.trim()) && lamp.location !== '-';
                            return (
                              <tr
                                key={lamp.key}
                                role={onOpenStreetLight ? 'button' : undefined}
                                tabIndex={onOpenStreetLight ? 0 : undefined}
                                onClick={() => onOpenStreetLight?.(lamp.key)}
                                onKeyDown={(e) => {
                                  if (!onOpenStreetLight) return;
                                  if (e.key === 'Enter' || e.key === ' ') {
                                    e.preventDefault();
                                    onOpenStreetLight(lamp.key);
                                  }
                                }}
                                className={cn(
                                  onOpenStreetLight && 'cursor-pointer hover:bg-muted/50'
                                )}
                              >
                                <RoadLightingDetailTd>
                                  <span
                                    className={cn(
                                      'block truncate',
                                      hasLoc ? undefined : 'text-muted-foreground'
                                    )}
                                    title={lamp.location}
                                  >
                                    {hasLoc ? lamp.location : '(위치 없음)'}
                                  </span>
                                </RoadLightingDetailTd>
                                <RoadLightingDetailTd>
                                  <span
                                    className="block truncate text-right text-muted-foreground"
                                    title={lamp.manageNo}
                                  >
                                    {lamp.manageNo || '—'}
                                  </span>
                                </RoadLightingDetailTd>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}
            </RoadLightingDetailSection>
          </>
        )}
      </div>
    </div>
  );
}
