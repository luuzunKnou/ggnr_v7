/**
 * 데이터 조회 레이어 목록 — define 한글명이 없거나 영문과 같을 때 표시용 한글명.
 */

const HAS_HANGUL = /[\uac00-\ud7a3]/;

/** 영문 테이블명 → 한글 표시 (meta 미등록·영문 kor 잔존) */
const DATA_QUERY_LAYER_KOR_FALLBACK: Record<string, string> = {
  aa: '테스트 레이어',
  aa_mulgunji: '테스트 레이어 물건지',
  d0023372_1: '가로수',
  rdl_occ_as: '도로점용대장',
  rdl_occ_as_mgj: '도로점용대장 물건지',
  rdl_occ_solo_as: '도로점용대장 필지목록',
  road_use_ledger: '도로점용허가',
  road_use_ledger_jijuk: '도로점용허가 필지목록',
  road_use_ledger_mulgunji: '도로점용허가 물건지',
  a0070000: '교량',
  a0070000_ls: '교량(선)',
  public_fms_facility: '공용 안전점검',
  water_fms_facility: '상수 안전점검',
  road_fms_facility: '안전점검',
  road_occupationledger: '도로점용대장',
  road_occupationledger_jijuk: '도로점용대장 필지목록',
  road_occupationledger_mgj: '도로점용대장 물건지',
  water_occupationledger: '하천점용대장',
  water_occupationledger_jijuk: '하천점용대장 필지목록',
  water_occupationledger_mgj: '하천점용대장 물건지',
  public_occupationledger: '국공유지점용대장',
  public_occupationledger_jijuk: '국공유지점용대장 필지목록',
  public_occupationledger_mgj: '국공유지점용대장 물건지',
  usage_data_as: '하천점용대장',
  usage_data_as_mgj: '하천점용대장 물건지',
  usage_data_as_solo: '하천점용대장 필지목록',
  usage_data_solo_as: '하천점용대장 필지목록',
  spf_bridge: '소규모공공 소교량',
  spf_creek: '소규모공공 세천',
  spf_drop: '소규모공공 낙차공',
  spf_farm: '소규모공공 농로',
  spf_intake: '소규모공공 취입보',
  spf_village: '소규모공공 마을진입로',
  test_layer: '테스트 레이어',
  swl_cons_as_solo: '하수공사 필지목록',
  wtl_cons_as_solo: '상수공사 필지목록',
  cons_data_as_solo: '하천공사 필지목록',
  wtl_gupsu_ps: '급수전',
  wtl_outage: '단수',
  rdl_network_ls: '도로망(선)',
  rdl_network_ps: '도로망(점)',
  cus_cctv_ps: 'CCTV',
  bike: '자전거도로',
  gcp: '지적기준점',
  re_02: '주민생활인프라',
  re_03: '주민생활인프라(2)',
  resident_infra_project_01: '주민생활인프라 사업',
  '20260419_ad_sgm_2025': '행정경계(2025)',
  '20260419_ad_sgm_2026': '행정경계(2026)',
  '20260420_ad_junghwajo': '중화조',
  '20260420_ad_junghwajo_02': '중화조(2)',
  '20260421_resident_infra_project': '주민생활인프라 사업',
  '20260422_junghwajo': '중화조',
};

const SUFFIX_LABELS: { suffix: string; label: string }[] = [
  { suffix: '_mulgunji', label: '물건지' },
  { suffix: '_mgj', label: '물건지' },
  { suffix: '_jijuk', label: '필지목록' },
  { suffix: '_solo', label: '필지목록' },
  { suffix: '_solo_as', label: '필지목록' },
];

function hasHangul(s: string): boolean {
  return HAS_HANGUL.test(s);
}

/** 접미(_jijuk·_mgj 등)로 부모 한글명 + 역할 조합 */
function fromSuffixHeuristic(engLower: string): string | null {
  for (const { suffix, label } of SUFFIX_LABELS) {
    if (!engLower.endsWith(suffix)) continue;
    const parent = engLower.slice(0, -suffix.length);
    if (!parent) continue;
    const parentKor = DATA_QUERY_LAYER_KOR_FALLBACK[parent];
    if (parentKor && hasHangul(parentKor)) return `${parentKor} ${label}`;
  }
  return null;
}

/**
 * 데이터 조회 목록에 보일 레이어명.
 * define 한글명이 있으면 우선, 없거나 영문만이면 폴백·접미 규칙.
 */
export function resolveDataQueryLayerDisplayName(
  tableName: string,
  korNameFromMeta?: string | null
): string {
  const eng = String(tableName ?? '').trim();
  if (!eng) return '';
  const engLower = eng.toLowerCase();
  const kor = String(korNameFromMeta ?? '').trim();

  if (kor && hasHangul(kor) && kor.toLowerCase() !== engLower) return kor;
  if (kor && hasHangul(kor)) return kor;

  const mapped = DATA_QUERY_LAYER_KOR_FALLBACK[engLower];
  if (mapped) return mapped;

  const bySuffix = fromSuffixHeuristic(engLower);
  if (bySuffix) return bySuffix;

  // 최후: 영문 토큰을 공백으로 풀어 읽기 (완전 미지의 테스트 테이블 등)
  if (kor && kor.toLowerCase() !== engLower) return kor;
  return eng.replace(/_/g, ' ');
}
