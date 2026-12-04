/** Gmail 첨부 한도 — 첨부파일 + 본문 이미지 합산 */
export const SF_MAX_PAYLOAD_BYTES = 18 * 1024 * 1024;

export const SF_PAYLOAD_LIMIT_ALERT =
  '첨부파일과 본문 이미지 총 용량은 18MB 이하여야 합니다.';

export function formatPayloadBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

export function sumFileSizes(files: { size?: number | null }[]): number {
  return files.reduce((sum, f) => sum + (Number(f.size) || 0), 0);
}
