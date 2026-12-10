'use client'

import { useMemo } from 'react'
import { int, pad, pick, rng } from './swlAdminMock'

/**
 * 배수설비 상세 하단 '수용가정보' 탭 — WIMS 수용가정보(목업).
 * 칸은 의성 상수 계량기(layer.wtl_meta_ps)의 수용가 칸(수용가번호·수용가성명·수용가주소·가구수·업종·계량기구경·계량기기물번호)을 따른다.
 * 배수설비와 수용가는 도로명주소로 맞추고, 이름 비교는 배수설비 소유자와 수용가성명을 견준다. (#4154)
 */

type Props = {
  record: Record<string, unknown>
}

type Customer = {
  homNum: string
  homNam: string
  homAdr: string
  homCnt: string
  sbi: string
  metDip: string
  metNum: string
  same: boolean
}

const SURNAMES = ['김', '이', '박', '최', '정', '강', '조', '윤', '장', '임', '권', '신']
const GIVEN = ['수', '영', '호', '희', '철', '순', '민', '진', '숙', '식']

function hash(s: string): number {
  let h = 2166136261
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619)
  return h >>> 0
}

function str(v: unknown): string {
  return v == null ? '' : String(v).trim()
}

function customersOf(record: Record<string, unknown>): Customer[] {
  const key = str(record['관리번호']) || str(record['지번주소'])
  const owner = str(record['소유자'])
  const adr = str(record['도로명주소']) || str(record['지번주소'])
  const r = rng(hash(`cust:${key}`))
  const x = r()
  const n = x < 0.12 ? 0 : x < 0.85 ? 1 : int(r, 2, 3)
  const out: Customer[] = []
  for (let i = 0; i < n; i++) {
    const sameName = i === 0 && owner !== '' && r() < 0.7
    const name = sameName ? owner : `${pick(r, SURNAMES)}○${pick(r, GIVEN)}`
    const sbi = i === 0 ? pick(r, ['가정용', '가정용', '가정용', '일반용', '일반용', '대중탕용']) : pick(r, ['가정용', '일반용'])
    out.push({
      homNum: `${pad(int(r, 1, 18), 3)}-${pad(int(r, 1, 9), 3)}-${pad(int(r, 1, 2400), 4)}-${pad(int(r, 0, 9), 2)}`,
      homNam: name,
      homAdr: n > 1 ? `${adr} ${i + 1}호` : adr,
      homCnt: String(sbi === '가정용' ? int(r, 1, 3) : 1),
      sbi,
      metDip: `${pick(r, sbi === '가정용' ? [13, 13, 13, 20] : [20, 25, 32])}mm`,
      metNum: `${pad(int(r, 5, 25), 2)}-${pad(int(r, 1, 99999), 6)}`,
      same: owner !== '' && name === owner,
    })
  }
  return out
}

const COLUMNS = ['수용가번호', '수용가성명', '수용가주소', '가구수', '업종', '계량기구경', '계량기기물번호', '이름 비교']

export function SwlDrainageCustomerTab({ record }: Props) {
  const rows = useMemo(() => customersOf(record), [record])

  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden">
      <div className="standard-list-scroll">
        <table className="standard-detail-tab-table">
          <thead className="standard-detail-table-thead">
            <tr>
              {COLUMNS.map((c) => (
                <th key={c} className="standard-detail-table-th standard-table-th-left" title={c}>
                  {c}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr>
                <td colSpan={COLUMNS.length} className="standard-detail-tab-td text-center text-muted-foreground">
                  주소가 같은 수용가가 없습니다.
                </td>
              </tr>
            ) : (
              rows.map((c) => (
                <tr key={c.homNum} className="standard-list-row">
                  <td className="standard-detail-tab-td">{c.homNum}</td>
                  <td className="standard-detail-tab-td">{c.homNam}</td>
                  <td className="standard-detail-tab-td">{c.homAdr}</td>
                  <td className="standard-detail-tab-td">{c.homCnt}</td>
                  <td className="standard-detail-tab-td">{c.sbi}</td>
                  <td className="standard-detail-tab-td">{c.metDip}</td>
                  <td className="standard-detail-tab-td">{c.metNum}</td>
                  <td className="standard-detail-tab-td">
                    <span
                      className={
                        c.same
                          ? 'rounded bg-emerald-50 px-1.5 py-0.5 text-emerald-700'
                          : 'rounded bg-amber-50 px-1.5 py-0.5 text-amber-700'
                      }
                    >
                      {c.same ? '일치' : '다름'}
                    </span>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
      <div className="standard-list-footer">{`총 ${rows.length}건`}</div>
    </div>
  )
}
