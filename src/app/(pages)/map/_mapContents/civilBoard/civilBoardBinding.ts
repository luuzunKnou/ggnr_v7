/** 토목공사 관제·지원 메뉴 — ser_eng 목록·제목 (기능구조 명칭) */

export const CIVIL_BOARD_SER_ENGS = [
  'civilDashboard',
  'civilIssue',
  'civilManual',
  'civilDemand',
  'civilBudget',
  'civilUnitPrice',
  'civilFacility',
  'civilHandover',
] as const

export type CivilBoardSerEng = (typeof CIVIL_BOARD_SER_ENGS)[number]

const TITLES: Record<CivilBoardSerEng, string> = {
  civilDashboard: '사업현황판',
  civilIssue: '이슈관리',
  civilManual: '업무편람',
  civilDemand: '수요조사',
  civilBudget: '예산관리',
  civilUnitPrice: '단가기준',
  civilFacility: '관리현황',
  civilHandover: '인수인계',
}

export function isCivilBoardOpenedToken(token: string): boolean {
  return (CIVIL_BOARD_SER_ENGS as readonly string[]).includes(String(token ?? '').trim())
}

export function findOpenedCivilBoardSerEng(openedTokens: string[]): CivilBoardSerEng | null {
  for (const t of openedTokens) {
    const s = String(t ?? '').trim()
    if (isCivilBoardOpenedToken(s)) return s as CivilBoardSerEng
  }
  return null
}

export function getCivilBoardTitle(serEng: CivilBoardSerEng): string {
  return TITLES[serEng]
}
