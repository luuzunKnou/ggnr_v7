import {
  ensureOdorComplaintHistoriesForStatus,
  MOCK_ODOR_COMPLAINT_LINKS,
  type OdorComplaintLinkMock,
} from '@/app/(pages)/(index)/odorPhV2/odorPhDashboardMock'
import { odorComplaintNumericKey } from '@/app/(pages)/map/_mapContents/odorComplaintV2/odorComplaintConfig'

/**
 * 민원 샘플 시드 — 통합 현황 «민원 현황» 패널, 콘솔 «민원 관리», 지도 민원 메뉴가
 * 모두 이 함수로 동일한 목록(이력 보정 포함)을 만든다.
 */
export function buildOdorComplaintSeedItems(): OdorComplaintLinkMock[] {
  return MOCK_ODOR_COMPLAINT_LINKS.map((c) => ({
    ...c,
    histories: ensureOdorComplaintHistoriesForStatus(c.status, c.histories, {
      receivedAt: c.receivedAt,
      seedKey: odorComplaintNumericKey(c.id),
    }),
  }))
}
