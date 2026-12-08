/** 저감장치 공법사 연락망 (목업·관제 상세) */

export type OdorAgencyContact = {
  agency: string
  /** 담당자 성명·직책 */
  contactName: string
  /** 비상연락처 */
  phone: string
  email: string
}

export const ODOR_AGENCY_CONTACTS: readonly OdorAgencyContact[] = [
  {
    agency: '디오솔류션',
    contactName: '이영곤 과장',
    phone: '010-5737-5700',
    email: 'cnptommy@gmail.com',
  },
  {
    agency: '가람환경기술',
    contactName: '황상석 상무이사',
    phone: '010-4388-0130',
    email: 'ss.hwang@thegaram.com',
  },
  {
    agency: '삼도환경',
    contactName: '정재용 연구원',
    phone: '010-2665-0040',
    email: 'samdo@plalus.kr',
  },
] as const

/** 표기 흔들림(솔루션/솔류션) 흡수 */
const AGENCY_ALIASES: Record<string, string> = {
  디오솔루션: '디오솔류션',
  디오솔류션: '디오솔류션',
}

const BY_NAME = new Map(
  ODOR_AGENCY_CONTACTS.map((c) => [c.agency, c] as const)
)

export function getOdorAgencyContact(
  agency: string | null | undefined
): OdorAgencyContact | null {
  const raw = (agency ?? '').trim()
  if (!raw) return null
  const key = AGENCY_ALIASES[raw] ?? raw
  return BY_NAME.get(key) ?? null
}
