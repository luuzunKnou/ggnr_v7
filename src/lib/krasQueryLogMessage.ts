/**
 * 연계 조회 이력(land_linkage_query_log) 성공 메시지 문구.
 * 값(성명·등록번호·주소·지분 등)은 넣지 않고, 건수와 «원문 제공/마스킹» 여부만 남긴다.
 * 순수 함수 — DB·서버 의존 없음(시드 스크립트에서도 사용).
 */

/** 항목별 표기: 마스킹이면 «마스킹», 아니면 «원문 제공» */
function piiState(masked: boolean): string {
  return masked ? '마스킹' : '원문 제공';
}

function won(price: number | null | undefined): string {
  return price != null && price > 0 ? `${Math.round(price).toLocaleString('ko-KR')}원/㎡` : '';
}

/** KRAS000002 필지정보 탭 토지대장 — 소유자명·등록번호·주소 */
export function krasMsgLandInfo(o: { maskOwnerNm: boolean; maskWide: boolean; hasOwner: boolean }): string {
  if (!o.hasOwner) return '토지대장 1필지 · 소유 정보 없음';
  return `토지대장 1필지 · 소유자명 ${piiState(o.maskOwnerNm)} · 등록번호·주소 ${piiState(o.maskWide)}`;
}

/** KRAS000002 토지대장 단순 보강(소유 정보 미사용) */
export function krasMsgLandRow(): string {
  return '토지대장 1필지';
}

/** KRAS000003 공유지연명부 — 소유자명만 마스킹 대상, 등록번호·주소는 원문 */
export function krasMsgShare(o: { count: number; maskOwnerNm: boolean }): string {
  return `공유인 ${o.count}명 · 소유자명 ${piiState(o.maskOwnerNm)} · 등록번호·주소 원문 제공`;
}

/** KRAS000006 토지이동 연혁 */
export function krasMsgMove(count: number): string {
  return `이동 연혁 ${count}건`;
}

/** KRAS000007 소유권 변동 연혁 — 소유자명 */
export function krasMsgChange(o: { count: number; maskOwnerNm: boolean }): string {
  return `변동 연혁 ${o.count}건 · 소유자명 ${piiState(o.maskOwnerNm)}`;
}

/** KRAS000025 토지이용계획 */
export function krasMsgLandUse(count: number): string {
  return `용도지역 ${count}건`;
}

/** KRAS000037 레이어 목록 */
export function krasMsgLayerList(count: number): string {
  return `레이어 ${count}건`;
}

/** KOREPS00011 공시지가 — 최신 기준년도·단가 */
export function krasMsgPrice(o: { count?: number; year?: string | null; price?: number | null }): string {
  const parts: string[] = [];
  const yr = String(o.year ?? '').trim();
  const w = won(o.price);
  if (yr || w) parts.push(`공시지가 ${[yr ? `${yr}년` : '', w].filter(Boolean).join(' ')}`);
  else parts.push('공시지가 조회');
  if (o.count != null && o.count > 1) parts.push(`${o.count}건`);
  return parts.join(' · ');
}
