/**
 * Shapefile 속성(.dbf) 문자 인코딩 판정 — 서버(ogr2ogr 입력)와 브라우저(미리보기)가 같은 결과를 내도록 공유한다.
 * 순수 함수만 두고 Buffer·DOM API 에 의존하지 않는다 (TextDecoder 는 양쪽에 있음).
 *
 * 판정 순서
 *  1. .cpg 가 알려진 값이면 그 값을 쓰되, 본문이 명백히 다르면 본문을 따른다
 *     (UTF-8 이라 했는데 UTF-8 로 못 읽음 / CP949 라 했는데 한글이 UTF-8 로 읽힘 / Latin-1·1252 표기는 신뢰하지 않음)
 *  2. .cpg 가 없으면 DBF 헤더 LDID(29번 바이트)가 한국어(0x4E, 0x79)인지 확인
 *  3. 레코드 앞·뒤 샘플이 엄격한 UTF-8 이면 UTF-8, 아니면 CP949
 *  4. 레코드에 비ASCII 가 없으면 필드명으로 같은 판정, 그래도 없으면 CP949
 */
export type DbfEncoding = 'UTF-8' | 'CP949';

const LDID_KOREAN = new Set([0x4e, 0x79]);
/** CP949 로 확정할 최소 비ASCII 바이트 수 (우연히 UTF-8 로 읽히는 짧은 샘플 방지) */
const MIN_HIGH_BYTES_TO_OVERRIDE_CP949 = 6;

/** 잘린 끝 멀티바이트는 허용하는 엄격한 UTF-8 검사 */
export function isValidUtf8Tolerant(bytes: Uint8Array): boolean {
  if (bytes.length === 0) return true;
  try {
    new TextDecoder('utf-8', { fatal: true }).decode(bytes, { stream: true });
    return true;
  } catch {
    return false;
  }
}

/**
 * UTF-8 판정. 엄격 검사를 통과하면 UTF-8.
 * 필드 길이 제한으로 멀티바이트가 중간에 잘린 레코드가 섞여도 UTF-8 로 보도록,
 * 깨진 문자(U+FFFD) 비율이 낮으면(2% 이하) UTF-8 로 본다. CP949 본문은 대부분 깨져 비율이 매우 높다.
 */
function looksLikeUtf8(bytes: Uint8Array): boolean {
  if (isValidUtf8Tolerant(bytes)) return true;
  const text = new TextDecoder('utf-8').decode(bytes);
  let bad = 0;
  let nonAscii = 0;
  for (const ch of text) {
    if (ch === '\uFFFD') bad++;
    if (ch.charCodeAt(0) >= 0x80) nonAscii++;
  }
  return nonAscii > 0 && bad / nonAscii <= 0.02;
}

function countHighBytes(bytes: Uint8Array): number {
  let n = 0;
  for (let i = 0; i < bytes.length; i++) if (bytes[i]! >= 0x80) n++;
  return n;
}

/** .cpg 텍스트 → 표준 인코딩. 알 수 없으면 null, Latin-1 계열은 'UNRELIABLE' */
export function parseCpgLabel(raw: string): DbfEncoding | 'UNRELIABLE' | null {
  const line = raw.replace(/^\uFEFF/, '').split(/\r?\n/)[0]?.trim() ?? '';
  if (!line) return null;
  const norm = line.toUpperCase().replace(/^ANSI\s*/, '').replace(/[\s_\-.:]/g, '');
  if (/^(UTF8|UTF8BIT|65001|CODEPAGE65001)$/.test(norm)) return 'UTF-8';
  if (/^(CP949|MS949|UHC|WINDOWS949|CODEPAGE949|949|EUCKR|KSC5601|KSC56011987|KS56011987|KOREAN)$/.test(norm)) {
    return 'CP949';
  }
  if (/^(LATIN1|ISO88591|CP1252|WINDOWS1252|1252|ASCII|USASCII|CP437|437)$/.test(norm)) return 'UNRELIABLE';
  return null;
}

/** 레코드 앞·뒤 일부를 모아 샘플을 만든다 (삭제 표시 1바이트 제외) */
export function sampleDbfRecordBytes(buf: Uint8Array, maxSample = 65536): Uint8Array {
  if (buf.length < 32) return new Uint8Array(0);
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const headerSize = dv.getUint16(8, true);
  const recordLen = dv.getUint16(10, true);
  if (headerSize < 32 || headerSize > buf.length || recordLen < 2) return new Uint8Array(0);
  const recordCount = Math.floor((buf.length - headerSize) / recordLen);
  if (recordCount <= 0) return new Uint8Array(0);
  const half = Math.max(1, Math.floor(maxSample / 2));
  const perSide = 400;
  const chunks: Uint8Array[] = [];
  let total = 0;
  const take = (from: number, budget: number) => {
    let used = 0;
    for (let i = 0; i < perSide && used < budget; i++) {
      const idx = from + i;
      if (idx >= recordCount) break;
      const off = headerSize + idx * recordLen;
      if (off + recordLen > buf.length) break;
      const slice = buf.subarray(off + 1, off + recordLen);
      const n = Math.min(slice.length, budget - used);
      if (n > 0) {
        chunks.push(slice.subarray(0, n));
        used += n;
      }
    }
    return used;
  };
  total += take(0, half);
  total += take(Math.max(0, recordCount - perSide), maxSample - total);
  const out = new Uint8Array(total);
  let p = 0;
  for (const c of chunks) {
    out.set(c, p);
    p += c.length;
  }
  return out;
}

function fieldNameSlots(buf: Uint8Array): Uint8Array[] {
  if (buf.length < 33) return [];
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const headerLen = Math.min(dv.getUint16(8, true), buf.length);
  const out: Uint8Array[] = [];
  for (let pos = 32; pos + 32 <= headerLen && buf[pos] !== 0x0d; pos += 32) {
    let end = 0;
    while (end < 10 && buf[pos + end] !== 0) end++;
    out.push(buf.subarray(pos, pos + end));
  }
  return out;
}

/** 본문(+필드명)만 보고 판정. 비ASCII 가 전혀 없으면 null */
function sniff(buf: Uint8Array): { enc: DbfEncoding; high: number } | null {
  const sample = sampleDbfRecordBytes(buf);
  const high = countHighBytes(sample);
  if (high > 0) return { enc: looksLikeUtf8(sample) ? 'UTF-8' : 'CP949', high };
  const names = fieldNameSlots(buf).filter((n) => countHighBytes(n) > 0);
  if (names.length === 0) return null;
  const allUtf8 = names.every(isValidUtf8Tolerant);
  return { enc: allUtf8 ? 'UTF-8' : 'CP949', high: names.reduce((s, n) => s + countHighBytes(n), 0) };
}

/**
 * @param dbf  .dbf 바이트 (가능하면 전체, 최소한 헤더+앞부분)
 * @param cpgText .cpg 파일 내용 (없으면 null)
 */
export function detectDbfEncoding(dbf: Uint8Array | null, cpgText: string | null): DbfEncoding {
  const declared = cpgText ? parseCpgLabel(cpgText) : null;
  const sniffed = dbf ? sniff(dbf) : null;
  if (declared === 'UTF-8') {
    return sniffed && sniffed.enc === 'CP949' ? 'CP949' : 'UTF-8';
  }
  if (declared === 'CP949') {
    return sniffed && sniffed.enc === 'UTF-8' && sniffed.high >= MIN_HIGH_BYTES_TO_OVERRIDE_CP949
      ? 'UTF-8'
      : 'CP949';
  }
  if (!declared && dbf && dbf.length > 29 && LDID_KOREAN.has(dbf[29]!)) {
    return sniffed && sniffed.enc === 'UTF-8' && sniffed.high >= MIN_HIGH_BYTES_TO_OVERRIDE_CP949
      ? 'UTF-8'
      : 'CP949';
  }
  return sniffed?.enc ?? 'CP949';
}
