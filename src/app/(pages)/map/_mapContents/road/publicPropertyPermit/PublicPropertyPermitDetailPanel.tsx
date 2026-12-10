'use client';

import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { X } from 'lucide-react';
import { cn } from '@/lib/utils';
import {
  createEmptyPublicPropertyPermit,
  isNewPublicPropertyPermitId,
  type PublicPropertyFee,
  type PublicPropertyOwnership,
  type PublicPropertyParcel,
  type PublicPropertyPermit,
  type PublicPropertySolo,
  type PublicPropertyDurationKind,
} from './publicPropertyPermitMock';
import { PublicPropertyMarkedText } from './PublicPropertyMarkedText';
import {
  PUBLIC_PROPERTY_STRUCK_BLOCK_CLASS,
  PUBLIC_PROPERTY_STRUCK_ROW_CLASS,
  PUBLIC_PROPERTY_STRUCK_TABLE_CLASS,
} from './publicPropertyPermitConfig';
import { stripHashMarks } from './publicPropertyPermitMarks';
import {
  getPublicPropertyPermit,
  usePublicPropertyPermits,
} from './publicPropertyPermitStore';

const fieldClass =
  'w-full rounded border border-border bg-background px-1.5 py-1 text-[11px] outline-none focus:ring-1 focus:ring-ring';

function Th({ children }: { children: ReactNode }) {
  return (
    <th className="w-[88px] border border-border bg-muted/60 px-1.5 py-1 text-left text-[10px] font-semibold text-muted-foreground">
      {children}
    </th>
  );
}

function Td({ children, colSpan }: { children: ReactNode; colSpan?: number }) {
  return (
    <td colSpan={colSpan} className="border border-border px-1.5 py-1 align-middle text-[11px]">
      {children}
    </td>
  );
}

function Section({
  title,
  children,
  className,
}: {
  title: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={cn('mb-2 rounded border border-border bg-background p-2 shadow-sm', className)}>
      <h3 className="mb-1.5 text-[11px] font-semibold text-foreground">{title}</h3>
      {children}
    </section>
  );
}

function permitWithSolo(base: PublicPropertyPermit, solo: PublicPropertySolo | undefined): PublicPropertyPermit {
  if (!solo) return base;
  return {
    ...base,
    purpose: solo.purpose ?? '',
    useArea: solo.useArea ?? '',
    rate: solo.rate ?? '',
    firstPermitYmd: solo.firstPermitYmd ?? '',
    periodStart: solo.periodStart ?? '',
    periodEnd: solo.periodEnd ?? '',
    renewStart: solo.renewStart ?? '',
    renewEnd: solo.renewEnd ?? '',
    userName: solo.userName ?? '',
    userPhone: solo.userPhone ?? '',
    userAddr: solo.userAddr ?? '',
    remark: solo.remark ?? '',
    parcel: {
      ...base.parcel,
      emd: solo.addr,
      cadastralArea: solo.landArea,
    },
    fee: {
      chargeStart: solo.chargeStart ?? '',
      chargeEnd: solo.chargeEnd ?? '',
      days: solo.days ?? '',
      adjLand: solo.adjLand ?? '',
      adjJibun: solo.adjJibun ?? '',
      officialPrice: solo.officialPrice ?? '',
      prevYearFee: solo.prevYearFee ?? '',
      assessedAmount: solo.assessedAmount ?? '',
      changeRate: solo.changeRate ?? '',
      adjustFactor: solo.adjustFactor ?? '',
      totalCharge: solo.totalCharge ?? '',
      useFee: solo.useFee ?? '',
      vat: solo.vat ?? '',
      nationalShare: solo.nationalShare ?? '',
      cityShare: solo.cityShare ?? '',
      noticeIssued: solo.noticeIssued ?? '',
    },
  };
}

type Props = {
  permitId: string;
  onSelectId: (id: string | null) => void;
  onClose: () => void;
};

export function PublicPropertyPermitDetailPanel({
  permitId,
  onClose,
}: Props) {
  const { rows: all, loading } = usePublicPropertyPermits();
  const stored = useMemo(
    () => getPublicPropertyPermit(permitId),
    [permitId, all]
  );
  const isCreate = isNewPublicPropertyPermitId(permitId);
  const [isEditing, setIsEditing] = useState(isCreate);
  const [draft, setDraft] = useState<PublicPropertyPermit>(
    () => stored ?? createEmptyPublicPropertyPermit()
  );
  const [selectedSoloId, setSelectedSoloId] = useState('');

  useEffect(() => {
    const next = getPublicPropertyPermit(permitId) ?? createEmptyPublicPropertyPermit();
    setDraft(structuredClone(next));
    setIsEditing(isNewPublicPropertyPermitId(permitId));
    setSelectedSoloId('');
  }, [permitId]);

  const display = isEditing ? draft : (stored ?? draft);
  const solos = display.solos ?? [];
  const multi = solos.length > 1 && !isEditing;
  const selectedSolo = solos.find((s) => s.soloId === selectedSoloId) ?? solos[0];
  const shown = permitWithSolo(display, selectedSolo);
  const showSplitParcel =
    isEditing ||
    Boolean(display.parcel.ri || display.parcel.bun || display.parcel.ji);
  const parcelRows =
    (display.solos?.length ?? 0) > 0
      ? display.solos!
      : [
          {
            soloId: display.id,
            addr: display.parcel.emd,
            purpose: '',
            landArea: display.parcel.cadastralArea,
            useArea: '',
            struck: display.struck,
          },
        ];

  const setField = <K extends keyof PublicPropertyPermit>(
    key: K,
    value: PublicPropertyPermit[K]
  ) => {
    setDraft((prev) => ({ ...prev, [key]: value }));
  };

  const setParcel = <K extends keyof PublicPropertyParcel>(
    key: K,
    value: PublicPropertyParcel[K]
  ) => {
    setDraft((prev) => ({ ...prev, parcel: { ...prev.parcel, [key]: value } }));
  };

  const setFee = <K extends keyof PublicPropertyFee>(key: K, value: PublicPropertyFee[K]) => {
    setDraft((prev) => ({ ...prev, fee: { ...prev.fee, [key]: value } }));
  };

  return (
    <div className="flex h-full min-h-0 flex-col bg-muted">
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-border bg-background px-3 py-1.5">
        <span className="truncate text-sm font-semibold">
          {isCreate ? '사용허가 등록' : '사용허가 상세'}
        </span>
        <div className="flex items-center gap-1">
          <button
            type="button"
            className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
            onClick={onClose}
            title="닫기"
            aria-label="닫기"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      <div
        className={cn(
          'flex min-h-0 flex-1 flex-col overflow-auto p-2',
          display.struck && PUBLIC_PROPERTY_STRUCK_BLOCK_CLASS
        )}
      >
        {loading && !stored ? (
          <p className="px-1 py-2 text-[11px] text-muted-foreground">불러오는 중</p>
        ) : null}
        <Section
          title="허가정보"
          className={cn(
            multi && 'order-2',
            !display.struck && selectedSolo?.struck && PUBLIC_PROPERTY_STRUCK_TABLE_CLASS
          )}
        >
          <table className="w-full border-collapse">
            <tbody>
              <tr>
                <Th>허가번호</Th>
                <Td>
                  {isEditing ? (
                    <input
                      className={fieldClass}
                      value={draft.permitNo}
                      onChange={(e) => setField('permitNo', e.target.value)}
                    />
                  ) : (
                    <PublicPropertyMarkedText value={display.permitNo} />
                  )}
                </Td>
                <Th>국유/공유</Th>
                <Td>
                  {isEditing ? (
                    <select
                      className={fieldClass}
                      value={draft.ownership}
                      onChange={(e) =>
                        setField('ownership', e.target.value as PublicPropertyOwnership)
                      }
                    >
                      <option value="국유">국유</option>
                      <option value="공유">공유</option>
                    </select>
                  ) : (
                    <PublicPropertyMarkedText value={display.ownership} />
                  )}
                </Td>
              </tr>
              <tr>
                <Th>구분</Th>
                <Td>
                  {isEditing ? (
                    <select
                      className={fieldClass}
                      value={draft.durationKind}
                      onChange={(e) =>
                        setField('durationKind', e.target.value as PublicPropertyDurationKind)
                      }
                    >
                      <option value="일시">일시</option>
                      <option value="영구">영구</option>
                    </select>
                  ) : (
                    <PublicPropertyMarkedText value={display.durationKind} />
                  )}
                </Td>
                <Th>용도</Th>
                <Td>
                  {isEditing ? (
                    <input
                      className={fieldClass}
                      value={draft.purpose}
                      onChange={(e) => setField('purpose', e.target.value)}
                    />
                  ) : (
                    <PublicPropertyMarkedText value={shown.purpose} />
                  )}
                </Td>
              </tr>
              <tr>
                <Th>사용면적</Th>
                <Td>
                  {isEditing ? (
                    <input
                      className={fieldClass}
                      value={draft.useArea}
                      onChange={(e) => setField('useArea', e.target.value)}
                    />
                  ) : (
                    <PublicPropertyMarkedText value={shown.useArea} suffix=" ㎡" />
                  )}
                </Td>
                <Th>사용요율</Th>
                <Td>
                  {isEditing ? (
                    <input
                      className={fieldClass}
                      value={draft.rate}
                      onChange={(e) => setField('rate', e.target.value)}
                    />
                  ) : (
                    <PublicPropertyMarkedText value={shown.rate} />
                  )}
                </Td>
              </tr>
              <tr>
                <Th>최초허가</Th>
                <Td>
                  {isEditing ? (
                    <input
                      type="date"
                      className={cn(fieldClass, 'input-date-compact')}
                      value={draft.firstPermitYmd}
                      onChange={(e) => setField('firstPermitYmd', e.target.value)}
                    />
                  ) : (
                    <PublicPropertyMarkedText value={shown.firstPermitYmd} />
                  )}
                </Td>
                <Th>당초기간</Th>
                <Td>
                  {isEditing ? (
                    <div className="flex flex-wrap gap-1">
                      <input
                        type="date"
                        className={cn(fieldClass, 'input-date-compact')}
                        value={draft.periodStart}
                        onChange={(e) => setField('periodStart', e.target.value)}
                      />
                      <input
                        type="date"
                        className={cn(fieldClass, 'input-date-compact')}
                        value={draft.periodEnd}
                        onChange={(e) => setField('periodEnd', e.target.value)}
                      />
                    </div>
                  ) : (
                    <>
                      <PublicPropertyMarkedText value={shown.periodStart} />
                      {' ~ '}
                      <PublicPropertyMarkedText value={shown.periodEnd} />
                    </>
                  )}
                </Td>
              </tr>
              <tr>
                <Th>갱신기간</Th>
                <Td colSpan={3}>
                  {isEditing ? (
                    <div className="flex flex-wrap gap-1">
                      <input
                        type="date"
                        className={cn(fieldClass, 'input-date-compact')}
                        value={draft.renewStart}
                        onChange={(e) => setField('renewStart', e.target.value)}
                      />
                      <input
                        type="date"
                        className={cn(fieldClass, 'input-date-compact')}
                        value={draft.renewEnd}
                        onChange={(e) => setField('renewEnd', e.target.value)}
                      />
                    </div>
                  ) : (
                    <>
                      <PublicPropertyMarkedText value={shown.renewStart} />
                      {' ~ '}
                      <PublicPropertyMarkedText value={shown.renewEnd} />
                    </>
                  )}
                </Td>
              </tr>
              <tr>
                <Th>사용자</Th>
                <Td>
                  {isEditing ? (
                    <input
                      className={fieldClass}
                      value={draft.userName}
                      onChange={(e) => setField('userName', e.target.value)}
                    />
                  ) : (
                    <PublicPropertyMarkedText value={shown.userName} />
                  )}
                </Td>
                <Th>연락처</Th>
                <Td>
                  {isEditing ? (
                    <input
                      className={fieldClass}
                      value={draft.userPhone}
                      onChange={(e) => setField('userPhone', e.target.value)}
                    />
                  ) : (
                    <PublicPropertyMarkedText value={shown.userPhone} />
                  )}
                </Td>
              </tr>
              <tr>
                <Th>주소</Th>
                <Td colSpan={3}>
                  {isEditing ? (
                    <input
                      className={fieldClass}
                      value={draft.userAddr}
                      onChange={(e) => setField('userAddr', e.target.value)}
                    />
                  ) : (
                    <PublicPropertyMarkedText value={shown.userAddr} />
                  )}
                </Td>
              </tr>
              <tr>
                <Th>비고</Th>
                <Td colSpan={3}>
                  {isEditing ? (
                    <textarea
                      className={cn(fieldClass, 'min-h-[48px]')}
                      value={draft.remark}
                      onChange={(e) => setField('remark', e.target.value)}
                    />
                  ) : (
                    <PublicPropertyMarkedText value={shown.remark} />
                  )}
                </Td>
              </tr>
            </tbody>
          </table>
        </Section>

        <Section title={multi ? '소재지' : '소재지(필지)'} className={multi ? 'order-1' : undefined}>
          {isEditing ? (
            <table className="w-full border-collapse">
              <tbody>
                <tr>
                  <Th>소재지</Th>
                  <Td colSpan={showSplitParcel ? undefined : 3}>
                    <input
                      className={fieldClass}
                      value={draft.parcel.emd}
                      onChange={(e) => setParcel('emd', e.target.value)}
                    />
                  </Td>
                  {showSplitParcel ? (
                    <>
                      <Th>리</Th>
                      <Td>
                        <input
                          className={fieldClass}
                          value={draft.parcel.ri}
                          onChange={(e) => setParcel('ri', e.target.value)}
                        />
                      </Td>
                    </>
                  ) : null}
                </tr>
                {showSplitParcel ? (
                  <tr>
                    <Th>본번</Th>
                    <Td>
                      <input
                        className={fieldClass}
                        value={draft.parcel.bun}
                        onChange={(e) => setParcel('bun', e.target.value)}
                      />
                    </Td>
                    <Th>부번</Th>
                    <Td>
                      <input
                        className={fieldClass}
                        value={draft.parcel.ji}
                        onChange={(e) => setParcel('ji', e.target.value)}
                      />
                    </Td>
                  </tr>
                ) : null}
                <tr>
                  <Th>지적면적</Th>
                  <Td colSpan={3}>
                    <input
                      className={fieldClass}
                      value={draft.parcel.cadastralArea}
                      onChange={(e) => setParcel('cadastralArea', e.target.value)}
                    />
                  </Td>
                </tr>
              </tbody>
            </table>
          ) : (
            <table className="w-full border-collapse">
              <thead>
                <tr>
                  <th className="border border-border bg-muted/60 px-1.5 py-1 text-left text-[10px] font-semibold text-muted-foreground">
                    소재지
                  </th>
                  <th className="w-[88px] border border-border bg-muted/60 px-1.5 py-1 text-left text-[10px] font-semibold text-muted-foreground">
                    지적면적
                  </th>
                </tr>
              </thead>
              <tbody>
                {parcelRows.map((s) => {
                  const picked = multi && (selectedSolo?.soloId ?? '') === s.soloId;
                  return (
                  <tr
                    key={s.soloId || stripHashMarks(s.addr)}
                    onClick={multi ? () => setSelectedSoloId(s.soloId) : undefined}
                    className={cn(
                      multi && 'cursor-pointer',
                      picked ? 'bg-primary/10' : multi && 'hover:bg-muted/50',
                      !display.struck && s.struck && PUBLIC_PROPERTY_STRUCK_ROW_CLASS
                    )}
                  >
                    <Td>
                      <PublicPropertyMarkedText value={s.addr} />
                    </Td>
                    <Td>
                      <PublicPropertyMarkedText value={s.landArea} suffix=" ㎡" />
                    </Td>
                  </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </Section>

        <Section
          title="사용료(당해)"
          className={cn(
            multi && 'order-3',
            !display.struck && selectedSolo?.struck && PUBLIC_PROPERTY_STRUCK_TABLE_CLASS
          )}
        >
          <table className="w-full border-collapse">
            <tbody>
              <tr>
                <Th>부과기간</Th>
                <Td colSpan={3}>
                  {isEditing ? (
                    <div className="flex flex-wrap gap-1">
                      <input
                        type="date"
                        className={cn(fieldClass, 'input-date-compact')}
                        value={draft.fee.chargeStart}
                        onChange={(e) => setFee('chargeStart', e.target.value)}
                      />
                      <input
                        type="date"
                        className={cn(fieldClass, 'input-date-compact')}
                        value={draft.fee.chargeEnd}
                        onChange={(e) => setFee('chargeEnd', e.target.value)}
                      />
                      <input
                        className={cn(fieldClass, 'w-16')}
                        placeholder="일수"
                        value={draft.fee.days}
                        onChange={(e) => setFee('days', e.target.value)}
                      />
                    </div>
                  ) : (
                    <>
                      <PublicPropertyMarkedText value={shown.fee.chargeStart} />
                      {' ~ '}
                      <PublicPropertyMarkedText value={shown.fee.chargeEnd} />
                      {' ('}
                      <PublicPropertyMarkedText value={shown.fee.days} />
                      {'일)'}
                    </>
                  )}
                </Td>
              </tr>
              <tr>
                <Th>인접지</Th>
                <Td>
                  {isEditing ? (
                    <div className="flex gap-1">
                      <input
                        className={fieldClass}
                        placeholder="리/동"
                        value={draft.fee.adjLand}
                        onChange={(e) => setFee('adjLand', e.target.value)}
                      />
                      <input
                        className={fieldClass}
                        placeholder="지번"
                        value={draft.fee.adjJibun}
                        onChange={(e) => setFee('adjJibun', e.target.value)}
                      />
                    </div>
                  ) : (
                    <>
                      <PublicPropertyMarkedText value={shown.fee.adjLand} empty="" />
                      {stripHashMarks(shown.fee.adjLand) && stripHashMarks(shown.fee.adjJibun)
                        ? ' '
                        : null}
                      <PublicPropertyMarkedText value={shown.fee.adjJibun} empty="" />
                      {!stripHashMarks(shown.fee.adjLand) && !stripHashMarks(shown.fee.adjJibun)
                        ? '—'
                        : null}
                    </>
                  )}
                </Td>
                <Th>공시지가</Th>
                <Td>
                  {isEditing ? (
                    <input
                      className={fieldClass}
                      value={draft.fee.officialPrice}
                      onChange={(e) => setFee('officialPrice', e.target.value)}
                    />
                  ) : (
                    <PublicPropertyMarkedText value={shown.fee.officialPrice} />
                  )}
                </Td>
              </tr>
              <tr>
                <Th>전년도</Th>
                <Td>
                  {isEditing ? (
                    <input
                      className={fieldClass}
                      value={draft.fee.prevYearFee}
                      onChange={(e) => setFee('prevYearFee', e.target.value)}
                    />
                  ) : (
                    <PublicPropertyMarkedText value={shown.fee.prevYearFee} />
                  )}
                </Td>
                <Th>산정금액</Th>
                <Td>
                  {isEditing ? (
                    <input
                      className={fieldClass}
                      value={draft.fee.assessedAmount}
                      onChange={(e) => setFee('assessedAmount', e.target.value)}
                    />
                  ) : (
                    <PublicPropertyMarkedText value={shown.fee.assessedAmount} />
                  )}
                </Td>
              </tr>
              <tr>
                <Th>증감·조정</Th>
                <Td>
                  {isEditing ? (
                    <div className="flex gap-1">
                      <input
                        className={fieldClass}
                        placeholder="증감률"
                        value={draft.fee.changeRate}
                        onChange={(e) => setFee('changeRate', e.target.value)}
                      />
                      <input
                        className={fieldClass}
                        placeholder="조정"
                        value={draft.fee.adjustFactor}
                        onChange={(e) => setFee('adjustFactor', e.target.value)}
                      />
                    </div>
                  ) : (
                    <>
                      {'증감 '}
                      <PublicPropertyMarkedText value={shown.fee.changeRate} />
                      {' / 조정 '}
                      <PublicPropertyMarkedText value={shown.fee.adjustFactor} />
                    </>
                  )}
                </Td>
                <Th>부과(계)</Th>
                <Td>
                  {isEditing ? (
                    <input
                      className={fieldClass}
                      value={draft.fee.totalCharge}
                      onChange={(e) => setFee('totalCharge', e.target.value)}
                    />
                  ) : (
                    <PublicPropertyMarkedText value={shown.fee.totalCharge} />
                  )}
                </Td>
              </tr>
              <tr>
                <Th>사용료·부가세</Th>
                <Td>
                  {isEditing ? (
                    <div className="flex gap-1">
                      <input
                        className={fieldClass}
                        placeholder="사용료"
                        value={draft.fee.useFee}
                        onChange={(e) => setFee('useFee', e.target.value)}
                      />
                      <input
                        className={fieldClass}
                        placeholder="부가세"
                        value={draft.fee.vat}
                        onChange={(e) => setFee('vat', e.target.value)}
                      />
                    </div>
                  ) : (
                    <>
                      <PublicPropertyMarkedText value={shown.fee.useFee} />
                      {' / '}
                      <PublicPropertyMarkedText value={shown.fee.vat} />
                    </>
                  )}
                </Td>
                <Th>국고·시</Th>
                <Td>
                  {isEditing ? (
                    <div className="flex gap-1">
                      <input
                        className={fieldClass}
                        placeholder="국고"
                        value={draft.fee.nationalShare}
                        onChange={(e) => setFee('nationalShare', e.target.value)}
                      />
                      <input
                        className={fieldClass}
                        placeholder="시"
                        value={draft.fee.cityShare}
                        onChange={(e) => setFee('cityShare', e.target.value)}
                      />
                    </div>
                  ) : (
                    <>
                      <PublicPropertyMarkedText value={shown.fee.nationalShare} />
                      {' / '}
                      <PublicPropertyMarkedText value={shown.fee.cityShare} />
                    </>
                  )}
                </Td>
              </tr>
              <tr>
                <Th>고지서</Th>
                <Td colSpan={3}>
                  {isEditing ? (
                    <input
                      className={fieldClass}
                      value={draft.fee.noticeIssued}
                      onChange={(e) => setFee('noticeIssued', e.target.value)}
                    />
                  ) : (
                    <PublicPropertyMarkedText value={shown.fee.noticeIssued} />
                  )}
                </Td>
              </tr>
            </tbody>
          </table>
        </Section>
      </div>
    </div>
  );
}
