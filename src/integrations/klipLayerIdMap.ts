/**
 * KLIP 표준 데이터셋 ↔ KRAS/define 주제도 원본 테이블 뒷자리 매핑.
 *
 *   KLIP_C_UQ121  ↔  LSMD_CONT_UQ121  ↔  lsmd_cont_uq121
 *
 * 공통 토큰은 `UQ121` (대문자). 점 접두(MLTM.…)는 무시한다.
 */

const DOT_PREFIX = /^[A-Za-z0-9_]+\./;
const KLIP_C = /^KLIP_C_/i;
const LSMD_CONT = /^LSMD_CONT_/i;
const LSMD_CONT_LOWER = /^lsmd_cont_/i;

/** LAYER_CD·파일명에서 마지막 세그먼트 (점 뒤) */
export function layerCdLeaf(raw: string): string {
  const s = String(raw ?? '').trim();
  if (!s) return '';
  const noDot = s.replace(DOT_PREFIX, '');
  const slash = Math.max(noDot.lastIndexOf('/'), noDot.lastIndexOf('\\'));
  return (slash >= 0 ? noDot.slice(slash + 1) : noDot).trim();
}

/**
 * 주제도 공통 코드 토큰 (대문자).
 * - `MLTM.LSMD_CONT_UQ121` → `UQ121`
 * - `KLIP_C_UQ121` → `UQ121`
 * - `lsmd_cont_uq121` → `UQ121`
 * - 그 외 `LSMD_ADM_SECT_UMD` 등은 null (주제도 KLIP_C/LSMD_CONT 계열만)
 */
export function thematicLayerToken(raw: string): string | null {
  const leaf = layerCdLeaf(raw);
  if (!leaf) return null;
  if (KLIP_C.test(leaf)) {
    const t = leaf.replace(KLIP_C, '').trim();
    return t ? t.toUpperCase() : null;
  }
  if (LSMD_CONT.test(leaf) || LSMD_CONT_LOWER.test(leaf)) {
    const t = leaf.replace(LSMD_CONT, '').replace(LSMD_CONT_LOWER, '').trim();
    return t ? t.toUpperCase() : null;
  }
  return null;
}

/** define / public_layer 원본 테이블명 `lsmd_cont_{token}` */
export function toDefineParentTable(raw: string): string | null {
  const token = thematicLayerToken(raw);
  if (!token) return null;
  return `lsmd_cont_${token.toLowerCase()}`;
}

/** 표준 데이터셋 파일 ID `KLIP_C_{TOKEN}` */
export function toKlipDatasetId(raw: string): string | null {
  const token = thematicLayerToken(raw);
  if (!token) return null;
  return `KLIP_C_${token}`;
}

/** KRAS식 LAYER 접미사 `LSMD_CONT_{TOKEN}` (038 layer_cd 후보) */
export function toLsmContSuffix(raw: string): string | null {
  const token = thematicLayerToken(raw);
  if (!token) return null;
  return `LSMD_CONT_${token}`;
}

/**
 * 도형 요청에 넣을 layer_cd.
 * - 카탈로그 값이 KLIP_C_* 이면 LSMD_CONT_* 로 바꿔 보냄 (기존 KRAS/많은 KLIP 경로와 맞춤)
 * - 이미 LSMD_CONT_*·기타면 leaf 그대로
 * - 점 접두가 있던 원본을 유지해야 하면 keepPrefixed=true
 */
export function shapeRequestLayerCd(catalogLayerCd: string, opts?: { keepPrefixed?: boolean }): string {
  const raw = String(catalogLayerCd ?? '').trim();
  if (!raw) return raw;
  const leaf = layerCdLeaf(raw);
  const lsm = toLsmContSuffix(leaf);
  // KLIP_C_* · lsmd_cont_* → 요청은 LSMD_CONT_* 로 통일
  if (lsm && (KLIP_C.test(leaf) || LSMD_CONT_LOWER.test(leaf))) {
    if (opts?.keepPrefixed && DOT_PREFIX.test(raw)) {
      const prefix = raw.slice(0, raw.length - leaf.length);
      return `${prefix}${lsm}`;
    }
    return lsm;
  }
  return opts?.keepPrefixed ? raw : leaf || raw;
}

/** define 매칭용 테이블명: 주제도면 lsmd_cont_*, 아니면 leaf 소문자 */
export function resolveTargetTableName(catalogLayerCd: string): string {
  return toDefineParentTable(catalogLayerCd) ?? layerCdLeaf(catalogLayerCd).toLowerCase();
}
