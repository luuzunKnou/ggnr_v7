import { mockUnitsForKind } from './aerialMediaMockData';
import { openAerialDroneFileOnMap, openAerialPanoFileOnMap } from './useAerialViewCheckedMarkers';

/**
 * 지도 공통 «지도에서 선택된 항목» 목록에서 영상관리(file_unit) 행을 골랐을 때,
 * 상세·간략 패널 대신 지도 위 사진 창(사진,동영상) 또는 항공뷰 뷰어를 연다.
 * @returns 열었으면 true, 파일을 찾지 못하면 false(호출 쪽이 기본 동작)
 */
export function openAerialFileFromIdentifyHit(data: Record<string, unknown>): boolean {
  const fuKey = Number(data.fu_key);
  if (!Number.isFinite(fuKey)) return false;
  const fileId = `fu-${fuKey}`;
  for (const kind of ['drone', 'panorama'] as const) {
    for (const unit of mockUnitsForKind(kind)) {
      if (!unit.files.some((file) => file.id === fileId)) continue;
      if (kind === 'drone') openAerialDroneFileOnMap(unit.id, fileId);
      else openAerialPanoFileOnMap(unit.id, fileId);
      return true;
    }
  }
  return false;
}
