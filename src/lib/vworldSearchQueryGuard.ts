/**
 * 브이월드 검색 API(req/search) query 방어 — 인젝션·특수문자 패턴 차단.
 * 브라우저 JSONP·서버 직접 호출·/api/vworld/search 공용.
 */
const UNSAFE_VWORLD_SEARCH_QUERY =
  /(--|\/\*|;|\bunion\b|\bselect\b|\bdrop\b|<|>|'|")/i;

/** true면 브이월드로 보내면 안 됨 */
export function isUnsafeVworldSearchQuery(query: string): boolean {
  return UNSAFE_VWORLD_SEARCH_QUERY.test(String(query ?? ''));
}
