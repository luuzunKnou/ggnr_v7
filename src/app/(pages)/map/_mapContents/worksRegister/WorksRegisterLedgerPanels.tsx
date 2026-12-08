'use client'

import { Plus, Trash2 } from 'lucide-react'
import type { Dispatch, ReactNode, SetStateAction } from 'react'
import { formatAmountComma, normalizeAmountInput, type WorksRegisterRecord } from './worksRegisterMock'

const inputCls =
  'w-full rounded border border-slate-200 bg-white px-2 py-1 text-xs text-slate-800 outline-none focus:border-slate-400 focus:ring-1 focus:ring-slate-200'

function AmountCell({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <input
      type="text"
      inputMode="numeric"
      className={`${inputCls} tabular-nums text-right`}
      value={value}
      onChange={(e) => onChange(normalizeAmountInput(e.target.value))}
    />
  )
}

type SetDraft = Dispatch<SetStateAction<WorksRegisterRecord>>

function SectionShell({
  title,
  onAdd,
  empty,
  children,
}: {
  title: string
  onAdd: () => void
  empty: boolean
  children: ReactNode
}) {
  return (
    <section className="rounded border border-slate-200 bg-white">
      <div className="flex items-center justify-between gap-2 border-b border-slate-100 px-2.5 py-1.5">
        <span className="text-[11px] font-semibold tracking-wide text-slate-700">{title}</span>
        <button
          type="button"
          className="inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[10px] font-medium text-slate-600 hover:bg-slate-100"
          onClick={onAdd}
        >
          <Plus className="h-3 w-3" />
          행추가
        </button>
      </div>
      {empty ? (
        <div className="px-3 py-6 text-center text-slate-500">자료가 없습니다.</div>
      ) : (
        <div className="overflow-x-auto">{children}</div>
      )}
    </section>
  )
}

export function RelatedContractsPanel({
  draft,
  setDraft,
}: {
  draft: WorksRegisterRecord
  setDraft: SetDraft
}) {
  const rows = draft.relatedContracts ?? []
  return (
    <SectionShell
      title="연관 용역 (감리·폐기물·설계 등)"
      empty={rows.length === 0}
      onAdd={() =>
        setDraft((prev) => ({
          ...prev,
          relatedContracts: [
            ...(prev.relatedContracts ?? []),
            {
              seq: (prev.relatedContracts?.length ?? 0) + 1,
              kind: '감리',
              name: '',
              amount: '',
              contractDate: '',
              company: '',
              remark: '',
            },
          ],
        }))
      }
    >
      <table className="w-full border-collapse text-left">
        <thead className="bg-slate-50">
          <tr>
            {['구분', '용역명', '금액', '계약일', '업체', '비고', ''].map((h) => (
              <th key={h || 'x'} className="px-2 py-1.5 font-semibold text-slate-600">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, idx) => (
            <tr key={`rel-${idx}`} className="border-t border-slate-100">
              {(['kind', 'name'] as const).map((key) => (
                <td key={key} className="px-1 py-1">
                  <input
                    className={inputCls}
                    value={row[key]}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        relatedContracts: (prev.relatedContracts ?? []).map((r, i) =>
                          i === idx ? { ...r, [key]: e.target.value } : r
                        ),
                      }))
                    }
                  />
                </td>
              ))}
              <td className="px-1 py-1">
                <AmountCell
                  value={row.amount}
                  onChange={(v) =>
                    setDraft((prev) => ({
                      ...prev,
                      relatedContracts: (prev.relatedContracts ?? []).map((r, i) =>
                        i === idx ? { ...r, amount: v } : r
                      ),
                    }))
                  }
                />
              </td>
              <td className="px-1 py-1">
                <input
                  type="date"
                  className={inputCls}
                  value={row.contractDate}
                  onChange={(e) =>
                    setDraft((prev) => ({
                      ...prev,
                      relatedContracts: (prev.relatedContracts ?? []).map((r, i) =>
                        i === idx ? { ...r, contractDate: e.target.value } : r
                      ),
                    }))
                  }
                />
              </td>
              {(['company', 'remark'] as const).map((key) => (
                <td key={key} className="px-1 py-1">
                  <input
                    className={inputCls}
                    value={row[key]}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        relatedContracts: (prev.relatedContracts ?? []).map((r, i) =>
                          i === idx ? { ...r, [key]: e.target.value } : r
                        ),
                      }))
                    }
                  />
                </td>
              ))}
              <td className="px-1 py-1">
                <button
                  type="button"
                  className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-red-600"
                  onClick={() =>
                    setDraft((prev) => ({
                      ...prev,
                      relatedContracts: (prev.relatedContracts ?? [])
                        .filter((_, i) => i !== idx)
                        .map((r, i) => ({ ...r, seq: i + 1 })),
                    }))
                  }
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </SectionShell>
  )
}

export function CompensationPanel({ draft, setDraft }: { draft: WorksRegisterRecord; setDraft: SetDraft }) {
  const rows = draft.compensations ?? []
  return (
    <SectionShell
      title="보상내역"
      empty={rows.length === 0}
      onAdd={() =>
        setDraft((prev) => ({
          ...prev,
          compensations: [
            ...(prev.compensations ?? []),
            {
              seq: (prev.compensations?.length ?? 0) + 1,
              parcel: '',
              owner: '',
              area: '',
              amount: '',
              status: '협의중',
              payDate: '',
              remark: '',
            },
          ],
        }))
      }
    >
      <table className="w-full border-collapse text-left">
        <thead className="bg-slate-50">
          <tr>
            {['필지', '소유자', '면적(㎡)', '보상액', '상태', '지급일', '비고', ''].map((h) => (
              <th key={h || 'x'} className="px-2 py-1.5 font-semibold text-slate-600">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, idx) => (
            <tr key={`comp-${idx}`} className="border-t border-slate-100">
              {(['parcel', 'owner', 'area'] as const).map((key) => (
                <td key={key} className="px-1 py-1">
                  <input
                    className={inputCls}
                    value={row[key]}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        compensations: (prev.compensations ?? []).map((r, i) =>
                          i === idx ? { ...r, [key]: e.target.value } : r
                        ),
                      }))
                    }
                  />
                </td>
              ))}
              <td className="px-1 py-1">
                <AmountCell
                  value={row.amount}
                  onChange={(v) =>
                    setDraft((prev) => ({
                      ...prev,
                      compensations: (prev.compensations ?? []).map((r, i) =>
                        i === idx ? { ...r, amount: v } : r
                      ),
                    }))
                  }
                />
              </td>
              {(['status'] as const).map((key) => (
                <td key={key} className="px-1 py-1">
                  <input
                    className={inputCls}
                    value={row[key]}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        compensations: (prev.compensations ?? []).map((r, i) =>
                          i === idx ? { ...r, [key]: e.target.value } : r
                        ),
                      }))
                    }
                  />
                </td>
              ))}
              <td className="px-1 py-1">
                <input
                  type="date"
                  className={inputCls}
                  value={row.payDate}
                  onChange={(e) =>
                    setDraft((prev) => ({
                      ...prev,
                      compensations: (prev.compensations ?? []).map((r, i) =>
                        i === idx ? { ...r, payDate: e.target.value } : r
                      ),
                    }))
                  }
                />
              </td>
              <td className="px-1 py-1">
                <input
                  className={inputCls}
                  value={row.remark}
                  onChange={(e) =>
                    setDraft((prev) => ({
                      ...prev,
                      compensations: (prev.compensations ?? []).map((r, i) =>
                        i === idx ? { ...r, remark: e.target.value } : r
                      ),
                    }))
                  }
                />
              </td>
              <td className="px-1 py-1">
                <button
                  type="button"
                  className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-red-600"
                  onClick={() =>
                    setDraft((prev) => ({
                      ...prev,
                      compensations: (prev.compensations ?? [])
                        .filter((_, i) => i !== idx)
                        .map((r, i) => ({ ...r, seq: i + 1 })),
                    }))
                  }
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {rows.length > 0 ? (
        <p className="border-t border-slate-100 px-2.5 py-1.5 text-[10px] text-slate-500">
          지급합계{' '}
          {formatAmountComma(
            String(rows.reduce((sum, r) => sum + Number(String(r.amount).replace(/[^\d]/g, '') || 0), 0))
          )}
          원 · 착공준비 «토지보상 전액 지급»과 연계
        </p>
      ) : null}
    </SectionShell>
  )
}

export function ReviewPanel({ draft, setDraft }: { draft: WorksRegisterRecord; setDraft: SetDraft }) {
  const rows = draft.reviews ?? []
  return (
    <SectionShell
      title="심의·심사"
      empty={rows.length === 0}
      onAdd={() =>
        setDraft((prev) => ({
          ...prev,
          reviews: [
            ...(prev.reviews ?? []),
            {
              seq: (prev.reviews?.length ?? 0) + 1,
              kind: '원가심사',
              title: '',
              date: '',
              result: '',
              remark: '',
            },
          ],
        }))
      }
    >
      <table className="w-full border-collapse text-left">
        <thead className="bg-slate-50">
          <tr>
            {['구분', '제목', '일자', '결과', '비고', ''].map((h) => (
              <th key={h || 'x'} className="px-2 py-1.5 font-semibold text-slate-600">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, idx) => (
            <tr key={`rev-${idx}`} className="border-t border-slate-100">
              {(['kind', 'title'] as const).map((key) => (
                <td key={key} className="px-1 py-1">
                  <input
                    className={inputCls}
                    placeholder={key === 'kind' ? 'VE·원가·기술자문…' : ''}
                    value={row[key]}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        reviews: (prev.reviews ?? []).map((r, i) =>
                          i === idx ? { ...r, [key]: e.target.value } : r
                        ),
                      }))
                    }
                  />
                </td>
              ))}
              <td className="px-1 py-1">
                <input
                  type="date"
                  className={inputCls}
                  value={row.date}
                  onChange={(e) =>
                    setDraft((prev) => ({
                      ...prev,
                      reviews: (prev.reviews ?? []).map((r, i) =>
                        i === idx ? { ...r, date: e.target.value } : r
                      ),
                    }))
                  }
                />
              </td>
              {(['result', 'remark'] as const).map((key) => (
                <td key={key} className="px-1 py-1">
                  <input
                    className={inputCls}
                    value={row[key]}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        reviews: (prev.reviews ?? []).map((r, i) =>
                          i === idx ? { ...r, [key]: e.target.value } : r
                        ),
                      }))
                    }
                  />
                </td>
              ))}
              <td className="px-1 py-1">
                <button
                  type="button"
                  className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-red-600"
                  onClick={() =>
                    setDraft((prev) => ({
                      ...prev,
                      reviews: (prev.reviews ?? [])
                        .filter((_, i) => i !== idx)
                        .map((r, i) => ({ ...r, seq: i + 1 })),
                    }))
                  }
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </SectionShell>
  )
}

export function ConsultationPanel({ draft, setDraft }: { draft: WorksRegisterRecord; setDraft: SetDraft }) {
  const rows = draft.consultations ?? []
  return (
    <SectionShell
      title="부서협의·인허가"
      empty={rows.length === 0}
      onAdd={() =>
        setDraft((prev) => ({
          ...prev,
          consultations: [
            ...(prev.consultations ?? []),
            {
              seq: (prev.consultations?.length ?? 0) + 1,
              dept: '',
              subject: '',
              requestDate: '',
              status: '요청',
              replyDate: '',
              remark: '',
            },
          ],
        }))
      }
    >
      <table className="w-full border-collapse text-left">
        <thead className="bg-slate-50">
          <tr>
            {['부서', '협의·허가명', '요청일', '상태', '회신일', '비고', ''].map((h) => (
              <th key={h || 'x'} className="px-2 py-1.5 font-semibold text-slate-600">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, idx) => (
            <tr key={`con-${idx}`} className="border-t border-slate-100">
              {(['dept', 'subject'] as const).map((key) => (
                <td key={key} className="px-1 py-1">
                  <input
                    className={inputCls}
                    value={row[key]}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        consultations: (prev.consultations ?? []).map((r, i) =>
                          i === idx ? { ...r, [key]: e.target.value } : r
                        ),
                      }))
                    }
                  />
                </td>
              ))}
              <td className="px-1 py-1">
                <input
                  type="date"
                  className={inputCls}
                  value={row.requestDate}
                  onChange={(e) =>
                    setDraft((prev) => ({
                      ...prev,
                      consultations: (prev.consultations ?? []).map((r, i) =>
                        i === idx ? { ...r, requestDate: e.target.value } : r
                      ),
                    }))
                  }
                />
              </td>
              <td className="px-1 py-1">
                <input
                  className={inputCls}
                  value={row.status}
                  onChange={(e) =>
                    setDraft((prev) => ({
                      ...prev,
                      consultations: (prev.consultations ?? []).map((r, i) =>
                        i === idx ? { ...r, status: e.target.value } : r
                      ),
                    }))
                  }
                />
              </td>
              <td className="px-1 py-1">
                <input
                  type="date"
                  className={inputCls}
                  value={row.replyDate}
                  onChange={(e) =>
                    setDraft((prev) => ({
                      ...prev,
                      consultations: (prev.consultations ?? []).map((r, i) =>
                        i === idx ? { ...r, replyDate: e.target.value } : r
                      ),
                    }))
                  }
                />
              </td>
              <td className="px-1 py-1">
                <input
                  className={inputCls}
                  value={row.remark}
                  onChange={(e) =>
                    setDraft((prev) => ({
                      ...prev,
                      consultations: (prev.consultations ?? []).map((r, i) =>
                        i === idx ? { ...r, remark: e.target.value } : r
                      ),
                    }))
                  }
                />
              </td>
              <td className="px-1 py-1">
                <button
                  type="button"
                  className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-red-600"
                  onClick={() =>
                    setDraft((prev) => ({
                      ...prev,
                      consultations: (prev.consultations ?? [])
                        .filter((_, i) => i !== idx)
                        .map((r, i) => ({ ...r, seq: i + 1 })),
                    }))
                  }
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </SectionShell>
  )
}

export function SuperviseLogPanel({ draft, setDraft }: { draft: WorksRegisterRecord; setDraft: SetDraft }) {
  const rows = draft.superviseLogs ?? []
  return (
    <SectionShell
      title="감독일지"
      empty={rows.length === 0}
      onAdd={() =>
        setDraft((prev) => ({
          ...prev,
          superviseLogs: [
            ...(prev.superviseLogs ?? []),
            {
              seq: (prev.superviseLogs?.length ?? 0) + 1,
              date: '',
              weather: '',
              content: '',
              supervisor: prev.contract.supervisor || '',
              remark: '',
            },
          ],
        }))
      }
    >
      <table className="w-full border-collapse text-left">
        <thead className="bg-slate-50">
          <tr>
            {['일자', '날씨', '내용', '감독관', '비고', ''].map((h) => (
              <th key={h || 'x'} className="px-2 py-1.5 font-semibold text-slate-600">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, idx) => (
            <tr key={`log-${idx}`} className="border-t border-slate-100">
              <td className="px-1 py-1">
                <input
                  type="date"
                  className={inputCls}
                  value={row.date}
                  onChange={(e) =>
                    setDraft((prev) => ({
                      ...prev,
                      superviseLogs: (prev.superviseLogs ?? []).map((r, i) =>
                        i === idx ? { ...r, date: e.target.value } : r
                      ),
                    }))
                  }
                />
              </td>
              {(['weather', 'content', 'supervisor', 'remark'] as const).map((key) => (
                <td key={key} className="px-1 py-1">
                  <input
                    className={inputCls}
                    value={row[key]}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        superviseLogs: (prev.superviseLogs ?? []).map((r, i) =>
                          i === idx ? { ...r, [key]: e.target.value } : r
                        ),
                      }))
                    }
                  />
                </td>
              ))}
              <td className="px-1 py-1">
                <button
                  type="button"
                  className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-red-600"
                  onClick={() =>
                    setDraft((prev) => ({
                      ...prev,
                      superviseLogs: (prev.superviseLogs ?? [])
                        .filter((_, i) => i !== idx)
                        .map((r, i) => ({ ...r, seq: i + 1 })),
                    }))
                  }
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </SectionShell>
  )
}

export function SitePhotoPanel({ draft, setDraft }: { draft: WorksRegisterRecord; setDraft: SetDraft }) {
  const rows = draft.sitePhotos ?? []
  return (
    <SectionShell
      title="현장사진"
      empty={rows.length === 0}
      onAdd={() =>
        setDraft((prev) => ({
          ...prev,
          sitePhotos: [
            ...(prev.sitePhotos ?? []),
            { seq: (prev.sitePhotos?.length ?? 0) + 1, date: '', place: '', fileName: '', remark: '' },
          ],
        }))
      }
    >
      <table className="w-full border-collapse text-left">
        <thead className="bg-slate-50">
          <tr>
            {['촬영일', '위치', '파일명', '비고', ''].map((h) => (
              <th key={h || 'x'} className="px-2 py-1.5 font-semibold text-slate-600">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, idx) => (
            <tr key={`photo-${idx}`} className="border-t border-slate-100">
              <td className="px-1 py-1">
                <input
                  type="date"
                  className={inputCls}
                  value={row.date}
                  onChange={(e) =>
                    setDraft((prev) => ({
                      ...prev,
                      sitePhotos: (prev.sitePhotos ?? []).map((r, i) =>
                        i === idx ? { ...r, date: e.target.value } : r
                      ),
                    }))
                  }
                />
              </td>
              {(['place', 'fileName', 'remark'] as const).map((key) => (
                <td key={key} className="px-1 py-1">
                  <input
                    className={inputCls}
                    value={row[key]}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        sitePhotos: (prev.sitePhotos ?? []).map((r, i) =>
                          i === idx ? { ...r, [key]: e.target.value } : r
                        ),
                      }))
                    }
                  />
                </td>
              ))}
              <td className="px-1 py-1">
                <button
                  type="button"
                  className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-red-600"
                  onClick={() =>
                    setDraft((prev) => ({
                      ...prev,
                      sitePhotos: (prev.sitePhotos ?? [])
                        .filter((_, i) => i !== idx)
                        .map((r, i) => ({ ...r, seq: i + 1 })),
                    }))
                  }
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </SectionShell>
  )
}

export function SuspensionPanel({ draft, setDraft }: { draft: WorksRegisterRecord; setDraft: SetDraft }) {
  const rows = draft.suspensions ?? []
  return (
    <SectionShell
      title="공사중지·연장"
      empty={rows.length === 0}
      onAdd={() =>
        setDraft((prev) => ({
          ...prev,
          suspensions: [
            ...(prev.suspensions ?? []),
            {
              seq: (prev.suspensions?.length ?? 0) + 1,
              kind: '중지',
              startDate: '',
              endDate: '',
              days: '',
              reason: '',
            },
          ],
        }))
      }
    >
      <table className="w-full border-collapse text-left">
        <thead className="bg-slate-50">
          <tr>
            {['구분', '시작일', '종료일', '일수', '사유', ''].map((h) => (
              <th key={h || 'x'} className="px-2 py-1.5 font-semibold text-slate-600">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, idx) => (
            <tr key={`sus-${idx}`} className="border-t border-slate-100">
              <td className="px-1 py-1">
                <input
                  className={inputCls}
                  placeholder="중지·연장"
                  value={row.kind}
                  onChange={(e) =>
                    setDraft((prev) => ({
                      ...prev,
                      suspensions: (prev.suspensions ?? []).map((r, i) =>
                        i === idx ? { ...r, kind: e.target.value } : r
                      ),
                    }))
                  }
                />
              </td>
              {(['startDate', 'endDate'] as const).map((key) => (
                <td key={key} className="px-1 py-1">
                  <input
                    type="date"
                    className={inputCls}
                    value={row[key]}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        suspensions: (prev.suspensions ?? []).map((r, i) =>
                          i === idx ? { ...r, [key]: e.target.value } : r
                        ),
                      }))
                    }
                  />
                </td>
              ))}
              {(['days', 'reason'] as const).map((key) => (
                <td key={key} className="px-1 py-1">
                  <input
                    className={inputCls}
                    value={row[key]}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        suspensions: (prev.suspensions ?? []).map((r, i) =>
                          i === idx ? { ...r, [key]: e.target.value } : r
                        ),
                      }))
                    }
                  />
                </td>
              ))}
              <td className="px-1 py-1">
                <button
                  type="button"
                  className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-red-600"
                  onClick={() =>
                    setDraft((prev) => ({
                      ...prev,
                      suspensions: (prev.suspensions ?? [])
                        .filter((_, i) => i !== idx)
                        .map((r, i) => ({ ...r, seq: i + 1 })),
                    }))
                  }
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </SectionShell>
  )
}

export function RetireReportPanel({ draft, setDraft }: { draft: WorksRegisterRecord; setDraft: SetDraft }) {
  const rows = draft.retireReports ?? []
  return (
    <SectionShell
      title="퇴직공제 근로일수 신고"
      empty={rows.length === 0}
      onAdd={() =>
        setDraft((prev) => ({
          ...prev,
          retireReports: [
            ...(prev.retireReports ?? []),
            {
              seq: (prev.retireReports?.length ?? 0) + 1,
              yearMonth: '',
              workDays: '',
              reportDate: '',
              remark: '',
            },
          ],
        }))
      }
    >
      <table className="w-full border-collapse text-left">
        <thead className="bg-slate-50">
          <tr>
            {['해당월', '근로일수', '신고일', '비고', ''].map((h) => (
              <th key={h || 'x'} className="px-2 py-1.5 font-semibold text-slate-600">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, idx) => (
            <tr key={`ret-${idx}`} className="border-t border-slate-100">
              <td className="px-1 py-1">
                <input
                  className={inputCls}
                  placeholder="YYYY-MM"
                  value={row.yearMonth}
                  onChange={(e) =>
                    setDraft((prev) => ({
                      ...prev,
                      retireReports: (prev.retireReports ?? []).map((r, i) =>
                        i === idx ? { ...r, yearMonth: e.target.value } : r
                      ),
                    }))
                  }
                />
              </td>
              <td className="px-1 py-1">
                <input
                  className={inputCls}
                  value={row.workDays}
                  onChange={(e) =>
                    setDraft((prev) => ({
                      ...prev,
                      retireReports: (prev.retireReports ?? []).map((r, i) =>
                        i === idx ? { ...r, workDays: e.target.value } : r
                      ),
                    }))
                  }
                />
              </td>
              <td className="px-1 py-1">
                <input
                  type="date"
                  className={inputCls}
                  value={row.reportDate}
                  onChange={(e) =>
                    setDraft((prev) => ({
                      ...prev,
                      retireReports: (prev.retireReports ?? []).map((r, i) =>
                        i === idx ? { ...r, reportDate: e.target.value } : r
                      ),
                    }))
                  }
                />
              </td>
              <td className="px-1 py-1">
                <input
                  className={inputCls}
                  value={row.remark}
                  onChange={(e) =>
                    setDraft((prev) => ({
                      ...prev,
                      retireReports: (prev.retireReports ?? []).map((r, i) =>
                        i === idx ? { ...r, remark: e.target.value } : r
                      ),
                    }))
                  }
                />
              </td>
              <td className="px-1 py-1">
                <button
                  type="button"
                  className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-red-600"
                  onClick={() =>
                    setDraft((prev) => ({
                      ...prev,
                      retireReports: (prev.retireReports ?? [])
                        .filter((_, i) => i !== idx)
                        .map((r, i) => ({ ...r, seq: i + 1 })),
                    }))
                  }
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </SectionShell>
  )
}

export function OrderMaterialPanel({ draft, setDraft }: { draft: WorksRegisterRecord; setDraft: SetDraft }) {
  const rows = draft.orderMaterials ?? []
  return (
    <SectionShell
      title="발주자료 (적산·내역)"
      empty={rows.length === 0}
      onAdd={() =>
        setDraft((prev) => ({
          ...prev,
          orderMaterials: [
            ...(prev.orderMaterials ?? []),
            { seq: (prev.orderMaterials?.length ?? 0) + 1, kind: '내역', title: '', qty: '', unit: '', remark: '' },
          ],
        }))
      }
    >
      <table className="w-full border-collapse text-left">
        <thead className="bg-slate-50">
          <tr>
            {['구분', '품명', '수량', '단위', '비고', ''].map((h) => (
              <th key={h || 'x'} className="px-2 py-1.5 font-semibold text-slate-600">{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, idx) => (
            <tr key={`om-${idx}`} className="border-t border-slate-100">
              {(['kind', 'title', 'qty', 'unit', 'remark'] as const).map((key) => (
                <td key={key} className="px-1 py-1">
                  <input
                    className={inputCls}
                    value={row[key]}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        orderMaterials: (prev.orderMaterials ?? []).map((r, i) =>
                          i === idx ? { ...r, [key]: e.target.value } : r
                        ),
                      }))
                    }
                  />
                </td>
              ))}
              <td className="px-1 py-1">
                <button
                  type="button"
                  className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-red-600"
                  onClick={() =>
                    setDraft((prev) => ({
                      ...prev,
                      orderMaterials: (prev.orderMaterials ?? [])
                        .filter((_, i) => i !== idx)
                        .map((r, i) => ({ ...r, seq: i + 1 })),
                    }))
                  }
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </SectionShell>
  )
}

export function CompletionDocPanel({ draft, setDraft }: { draft: WorksRegisterRecord; setDraft: SetDraft }) {
  const rows = draft.completionDocs ?? []
  return (
    <SectionShell
      title="준공 관련 서류·자료"
      empty={rows.length === 0}
      onAdd={() =>
        setDraft((prev) => ({
          ...prev,
          completionDocs: [
            ...(prev.completionDocs ?? []),
            {
              seq: (prev.completionDocs?.length ?? 0) + 1,
              kind: '준공도서',
              title: '',
              date: '',
              fileName: '',
              remark: '',
            },
          ],
        }))
      }
    >
      <table className="w-full border-collapse text-left">
        <thead className="bg-slate-50">
          <tr>
            {['구분', '자료명', '일자', '파일명', '비고', ''].map((h) => (
              <th key={h || 'x'} className="px-2 py-1.5 font-semibold text-slate-600">{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, idx) => (
            <tr key={`cd-${idx}`} className="border-t border-slate-100">
              {(['kind', 'title'] as const).map((key) => (
                <td key={key} className="px-1 py-1">
                  <input
                    className={inputCls}
                    value={row[key]}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        completionDocs: (prev.completionDocs ?? []).map((r, i) =>
                          i === idx ? { ...r, [key]: e.target.value } : r
                        ),
                      }))
                    }
                  />
                </td>
              ))}
              <td className="px-1 py-1">
                <input
                  type="date"
                  className={inputCls}
                  value={row.date}
                  onChange={(e) =>
                    setDraft((prev) => ({
                      ...prev,
                      completionDocs: (prev.completionDocs ?? []).map((r, i) =>
                        i === idx ? { ...r, date: e.target.value } : r
                      ),
                    }))
                  }
                />
              </td>
              {(['fileName', 'remark'] as const).map((key) => (
                <td key={key} className="px-1 py-1">
                  <input
                    className={inputCls}
                    value={row[key]}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        completionDocs: (prev.completionDocs ?? []).map((r, i) =>
                          i === idx ? { ...r, [key]: e.target.value } : r
                        ),
                      }))
                    }
                  />
                </td>
              ))}
              <td className="px-1 py-1">
                <button
                  type="button"
                  className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-red-600"
                  onClick={() =>
                    setDraft((prev) => ({
                      ...prev,
                      completionDocs: (prev.completionDocs ?? [])
                        .filter((_, i) => i !== idx)
                        .map((r, i) => ({ ...r, seq: i + 1 })),
                    }))
                  }
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </SectionShell>
  )
}

export function RepairRequestPanel({ draft, setDraft }: { draft: WorksRegisterRecord; setDraft: SetDraft }) {
  const rows = draft.repairRequests ?? []
  return (
    <SectionShell
      title="하자 보수요청·이행 이력"
      empty={rows.length === 0}
      onAdd={() =>
        setDraft((prev) => ({
          ...prev,
          repairRequests: [
            ...(prev.repairRequests ?? []),
            {
              seq: (prev.repairRequests?.length ?? 0) + 1,
              requestDate: '',
              content: '',
              dueDate: '',
              doneDate: '',
              status: '접수',
              remark: '',
            },
          ],
        }))
      }
    >
      <table className="w-full border-collapse text-left">
        <thead className="bg-slate-50">
          <tr>
            {['요청일', '내용', '처리기한', '이행일', '상태', '비고', ''].map((h) => (
              <th key={h || 'x'} className="px-2 py-1.5 font-semibold text-slate-600">{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, idx) => (
            <tr key={`rr-${idx}`} className="border-t border-slate-100">
              <td className="px-1 py-1">
                <input
                  type="date"
                  className={inputCls}
                  value={row.requestDate}
                  onChange={(e) =>
                    setDraft((prev) => ({
                      ...prev,
                      repairRequests: (prev.repairRequests ?? []).map((r, i) =>
                        i === idx ? { ...r, requestDate: e.target.value } : r
                      ),
                    }))
                  }
                />
              </td>
              <td className="px-1 py-1">
                <input
                  className={inputCls}
                  value={row.content}
                  onChange={(e) =>
                    setDraft((prev) => ({
                      ...prev,
                      repairRequests: (prev.repairRequests ?? []).map((r, i) =>
                        i === idx ? { ...r, content: e.target.value } : r
                      ),
                    }))
                  }
                />
              </td>
              {(['dueDate', 'doneDate'] as const).map((key) => (
                <td key={key} className="px-1 py-1">
                  <input
                    type="date"
                    className={inputCls}
                    value={row[key]}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        repairRequests: (prev.repairRequests ?? []).map((r, i) =>
                          i === idx ? { ...r, [key]: e.target.value } : r
                        ),
                      }))
                    }
                  />
                </td>
              ))}
              {(['status', 'remark'] as const).map((key) => (
                <td key={key} className="px-1 py-1">
                  <input
                    className={inputCls}
                    value={row[key]}
                    onChange={(e) =>
                      setDraft((prev) => ({
                        ...prev,
                        repairRequests: (prev.repairRequests ?? []).map((r, i) =>
                          i === idx ? { ...r, [key]: e.target.value } : r
                        ),
                      }))
                    }
                  />
                </td>
              ))}
              <td className="px-1 py-1">
                <button
                  type="button"
                  className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-red-600"
                  onClick={() =>
                    setDraft((prev) => ({
                      ...prev,
                      repairRequests: (prev.repairRequests ?? [])
                        .filter((_, i) => i !== idx)
                        .map((r, i) => ({ ...r, seq: i + 1 })),
                    }))
                  }
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </SectionShell>
  )
}
