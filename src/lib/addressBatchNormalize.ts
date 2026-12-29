/**
 * 엑셀·CSV 주소 열 일괄 정규화 (나의지도용, 브라우저에서 실행).
 * - 규칙 정리는 외부 호출 없이 동작한다.
 * - 규칙으로 필지가 분리되지 않는 복수 필지 의심 행만 OpenAI 로 보낸다 (키가 있고 호출이 성공할 때).
 * - OpenAI 호출이 실패해도 규칙 정리 결과로 진행한다 (망 차단 환경 대비).
 * dev 엑셀 위저드(ExlWizardModal)의 로직과 같은 규칙을 쓴다.
 */
import {
  excelAddressLooksLikeJibunThenFollowing,
  polishExcelGeocodeAddress,
  splitExcelJibunThenFollowingAddress,
} from '@/lib/excelUploadAddressNormalize';

const GPT_BATCH_MAX = 12;
/** 원문 GPT 정규화에서 동시에 보내는 요청 수 */
const GPT_CONCURRENCY = 4;
const GPT_TIMEOUT_MS = 30_000;

const GPT_RULES = `다음 주소 문자열을 "필지 단위 주소 배열"로 정규화해 JSON 배열로 답해줘.
규칙:
1. 입력에 복수 필지가 섞여 있으면 필지마다 하나의 주소 문자열로 분리한다.
2. 결과 각 원소는 시도·시군구를 갖춘다. 지번은 지번 형식, 도로명(로/길/대로)은 도로명 형식을 유지한다. 도로명을 지번으로 바꾸지 않는다.
3. "외 N번지", "외N번지", "외 N필지"는 제외하고 대표 지번만 남긴다. 본번만 있으면 "812번지", 본번-부번이면 "716-29"처럼 번지를 붙이지 않는다.
4. "경북 영양군 수비면 수하리 781-4, 702-2"처럼 읍면동·리는 공통이고 지번만 콤마로 붙은 경우, 공통 접두를 각 필지에 복제해
   ["경상북도 영양군 수비면 수하리 781-4", "경상북도 영양군 수비면 수하리 702-2"] 형태로 반환한다.
5. 응답은 JSON 배열만 출력한다. 설명/코드펜스 금지.
6. 주소가 있으면 빈 배열을 반환하지 않는다. 단일 필지면 길이 1 배열로 반환한다.
7. "652번지 5호"처럼 "번지" 뒤에 오는 "N호"는 호수/건물번호이므로 부번(-N)으로 보지 말고 제외한다. "652번지"로만 반환하고 절대 "652-5"로 만들지 않는다.
8. "번지" 뒤에 읍/면/동/리가 다시 나오면 새 필지의 시작으로 보고 분리한다. (예: "입암면 금학리 236번지 입암면 금학리 1203" → ["...입암면 금학리 236번지", "...입암면 금학리 1203번지"])
9. "하천", "하천부지", "번지선" 등 지번이 아닌 설명어는 제거한다.
10. "번지" 뒤에 시·도(경상북도, 경북, 경기 등)가 다시 나오면 그 앞에서 분리한다. 앞은 지번, 뒤는 이어진 지번 또는 도로명이다.
11. 시·도 약칭은 정식 명칭으로 맞춘다(경북→경상북도). 시·군·구가 한쪽에만 있으면 다른 쪽에도 붙인다. "새골길13"은 "새골길 13"처럼 도로명과 번호 사이에 공백을 둔다.
12. 입력에 없는 읍·면·동·리 이름이나 지번·번지·도로명 번호를 추측해서 넣지 않는다. 숫자는 입력에 적힌 그대로 쓴다. 도로명 주소를 지번 주소로 바꾸지 않는다. 읍·면이 입력에 없으면 만들어 넣지 않는다.`;

/** 주소가 아닌 자리표시 값 (빈 주소로 본다) */
const PLACEHOLDER_RE = /^(?:-+|\.+|미정|미상|확인\s*중|확인필요|해당\s*없음|없음|n\/?a|null|na)$/i;
/** 한자 시도·시군 표기 */
const HANJA_ADMIN: Array<[RegExp, string]> = [
  [/慶尙北道|慶北/g, '경북'],
  [/義城郡/g, '의성군'],
  [/義城/g, '의성'],
];
/** 지목 한 글자 (지번 앞뒤에 붙은 것만 제거) */
const JIMOK = '전|답|대|임|도|구|잡|과|천|제|유|묘|종|창|학|철|공|수|원|목|광|염|주|사';

/** 전각 숫자·기호·공백 → 반각 */
function toHalfWidth(s: string): string {
  return s
    .replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0))
    .replace(/[－‐‑–—]/g, '-')
    .replace(/，/g, ',')
    .replace(/；/g, ';')
    .replace(/（/g, '(')
    .replace(/）/g, ')')
    .replace(/[\u3000\u00a0]/g, ' ');
}

/** 시도·시군·읍면·리가 붙어 쓰인 경우 띄어쓰기 복원: «경북의성군단촌면후평리123» */
function restoreSpacing(t: string): string {
  return t
    .replace(/(경상북도|경북)(?=[가-힣])/gu, '$1 ')
    .replace(/([가-힣]{1,4}군)(?=[가-힣]{1,4}[읍면])/gu, '$1 ')
    .replace(/([가-힣]{1,4}[읍면])(?=[가-힣]{1,5}\d?리)/gu, '$1 ')
    .replace(/([가-힣]\d?리)(?=산?\d(?!\d*리))/gu, '$1 ');
}

/** "외 N번지" 등 흔한 표기 정리. 대표 지번만 남긴다 */
export function normalizeAddressForGeocode(s: string): string {
  let t = toHalfWidth(String(s ?? '')).trim();
  if (!t || PLACEHOLDER_RE.test(t)) return '';
  for (const [re, to] of HANJA_ADMIN) t = t.replace(re, to);
  // 여러 필지 구분자 통일: 줄바꿈·및·/·;·· → 쉼표
  t = t.replace(/\s*(?:[\r\n]+|\s및\s|\/|;|·)\s*/g, ', ');
  // «후평리(단촌면) 123» → «단촌면 후평리 123» (괄호 제거보다 먼저)
  t = t.replace(/([가-힣]{1,5}\d?리)\s*\(\s*([가-힣]{1,4}[읍면])\s*\)/gu, '$2 $1');
  // 앞의 우편번호 «(37321)» «37321»
  t = t.replace(/^\(?\s*\d{5}\s*\)?\s*/, '');
  t = restoreSpacing(t);
  // 부번 «의» 표기: 123의5 → 123-5
  t = t.replace(/(\d+)\s*의\s*(\d+)/g, '$1-$2');
  // 번지 앞 «제»: 제123번지 → 123번지
  t = t.replace(/(^|\s)제\s*(?=\d)/g, '$1');
  // 산 표기 변형: 임야 123, 산번지 123 → 산123
  t = t.replace(/(임야|산번지)\s*(?=\d)/g, '산');
  // 위치 꾸밈말: 일원·일대·인근·주변·부근
  t = t.replace(/\s*(?:일원|일대|인근|주변|부근)(?=\s|,|$)/g, ' ');
  // 지목: «123-4 답», «답 123-4»
  t = t.replace(new RegExp(`(\\d)\\s+(?:${JIMOK})(?=\\s|,|$)`, 'gu'), '$1');
  t = t.replace(new RegExp(`(^|\\s)(?:${JIMOK})\\s+(?=산?\\d)`, 'gu'), '$1');
  t = t.replace(new RegExp(`(\\d)\\s+(?:${JIMOK})번지(?=\\s|,|$)`, 'gu'), '$1번지');
  t = t.replace(/번지(?:\s*번지)+/g, '번지');
  // 건물 층수 «2층»
  t = t.replace(/\s\d+\s*층(?=\s|,|$)/g, ' ');
  // 부번 구분자 «123.4» → 123-4 (지번 위치의 짧은 숫자만)
  t = t.replace(/(^|\s)(산?\d{1,4})\.(\d{1,3})(?=\s|,|$)/g, '$1$2-$3');
  t = t.replace(/([0-9]+-[0-9]+)\s*외\s*\d+\s*(?:번지|필지)/gi, '$1');
  t = t.replace(/([0-9]+)\s*외\s*\d+\s*(?:번지|필지)/gi, '$1번지');
  t = t.replace(/\s*외\s*\d+\s*(?:번지|필지)\s*/gi, ' ');
  t = t.replace(/번지선/gi, '번지');
  t = t.replace(/\s*하천부지\s*/gi, ' ');
  t = t.replace(/\s*하천\s*/gi, ' ');
  t = t.replace(/(\d+)\s*번지\s*\d+\s*호/gi, '$1번지');
  // 번지 반복 «265-3번지 858-2번지» → 쉼표로 나눈 여러 필지 (N호는 위에서 지웠다)
  t = t.replace(/번지\s+(?=산?\d)/g, '번지, ');
  // 괄호 안 설명 제거: "12 (관리번호 1234567)" → "12"
  t = t.replace(/\([^)]*\)|（[^）]*）/g, ' ');
  // 지번 하이픈 앞뒤 공백: "781 - 4" → "781-4"
  t = t.replace(/(\d)\s*-\s*(\d)/g, '$1-$2');
  t = t.replace(/\b\d{5,}\b/g, '');
  // 앞뒤 쉼표·공백, 빈 구분자 정리
  t = t.replace(/\s*,\s*(?=,|$)/g, '').replace(/^[\s,]+|[\s,]+$/g, '');
  return t.replace(/\s{2,}/g, ' ').trim();
}

/**
 * 부번 구분이 모호한 지번 표기인지 (정리 전 원문 기준).
 * - «180~1» «180～1»: 부번(180-1)인지, 범위(180~181)인지, 두 필지(180, 1)인지 알 수 없다
 * - «리 9 2»: 숫자 사이 공백이 부번 구분(9-2)인지 알 수 없다
 * 추정해서 다른 필지에 붙이지 않도록 매칭하지 않고 실패(ambiguous_jibun)로 남긴다.
 */
export function isAmbiguousJibunAddress(raw: string): boolean {
  const t = normalizeAddressForGeocode(raw);
  if (!t) return false;
  if (/\d\s*[~～]\s*\d/.test(t)) return true;
  return /(?:리|동|가)\s+(?:산\s*)?\d+\s+\d+(?:번지)?(?=\s|,|$)/u.test(t);
}

/**
 * 도로명 주소처럼 보이는지 («군청길 294», «의성로87», «새골길 13-2»).
 * «창길3리»·«청로2리» 처럼 리 이름이 로·길로 끝나는 행정리는 도로명이 아니다.
 */
export function looksLikeRoadAddress(address: string): boolean {
  return /[가-힣0-9]+(?:로|길)\s*\d+(?:-\d+)?(?![\d가-힣]*리)/u.test(String(address ?? ''));
}
/** 지번 주소가 없는 «도로명 주소만 있는» 값인지 (읍면·리·동 뒤 지번이 없다) */
export function isRoadAddressOnly(address: string): boolean {
  const t = String(address ?? '');
  return looksLikeRoadAddress(t) && !/[가-힣]\d*[리동가]\s*산?\d+(?:-\d+)?/u.test(t);
}

/**
 * 사용자가 «숫자 사이 공백·~를 부번으로 보기»를 켰을 때만 쓴다.
 * 모호한 지번을 부번 표기로 바꾼다: «리 9 2» → «리 9-2», «180~1» → «180-1». 모호하지 않으면 원문 그대로.
 */
export function rewriteAmbiguousJibunAsBubun(raw: string): string {
  if (!isAmbiguousJibunAddress(raw)) return raw;
  return normalizeAddressForGeocode(raw)
    .replace(/(\d)\s*[~～]\s*(\d)/g, '$1-$2')
    .replace(/((?:리|동|가)\s+(?:산\s*)?\d+)\s+(\d+)(?=(?:번지)?(?:\s|,|$))/gu, '$1-$2');
}

function countMatches(text: string, re: RegExp): number {
  return text.match(re)?.length ?? 0;
}

/** 한 셀에 필지가 여러 개 들어 있는 것으로 보이는지 */
export function isLikelyMultiParcelAddress(raw: string): boolean {
  const t = normalizeAddressForGeocode(raw);
  if (!t) return false;
  if (/[,\n\r~/·]|\s및\s/.test(t)) return true;
  if (countMatches(t, /\d+\s*-\s*\d+/g) >= 2) return true;
  if (countMatches(t, /번지/gi) >= 2) return true;
  if (/\d+\s*-\s*\d+\s+\d+\s*-\s*\d+/.test(t)) return true;
  if (/\d+(?:\s+[가-힣A-Za-z]+)+\s+\d+/.test(t)) return true;
  if (/번지\s+[가-힣]+(?:읍|면|동|리)/.test(t)) return true;
  if (excelAddressLooksLikeJibunThenFollowing(raw) || excelAddressLooksLikeJibunThenFollowing(t)) return true;
  if (countMatches(t, /[가-힣]+(?:도|광역시|특별시|특별자치시|특별자치도)/g) >= 2) return true;
  return false;
}

/**
 * "…수하리 781-4, 702-2" 처럼 공통 접두 뒤에 지번만 쉼표로 이어진 경우 접두를 복제한다.
 * 모든 쉼표 뒤 토큰이 지번일 때만 분리한다.
 */
function splitCommaJibunList(raw: string): string[] | null {
  const t = String(raw ?? '').replace(/\s+/g, ' ').trim();
  const parts = t.split(/\s*[,~]\s*/).filter(Boolean);
  if (parts.length < 2) return null;
  const hasJibun = /(?:^|\s)산?\d/;
  if (!parts.every((p) => hasJibun.test(p))) return null;
  const m = parts[0]!.match(/^(.*?\S)\s+((?:산\s*)?\d+(?:-\d+)?(?:번지)?)(?:\s.*)?$/);
  if (!m) return null;
  const prefix = m[1]!;
  // 첫 필지의 «… 읍면» 까지 (뒤 필지가 리부터 적힌 경우 붙인다: «옥정리 821-2, 대사리 364-2»)
  const emdPrefix = /^(.*?[가-힣]+(?:읍|면))(?=\s)/u.exec(parts[0]!)?.[1] ?? '';
  return parts.map((p, i) => {
    if (i === 0) return p;
    // 읍면이 있으면 그대로
    if (/[가-힣]+(?:읍|면)(?:\s|$)/u.test(p)) return p;
    // 리부터 적혔으면 첫 필지의 읍면을 붙인다
    if (/^[가-힣]+\d?리(?:\s|$)/u.test(p)) return emdPrefix ? `${emdPrefix} ${p}` : p;
    // 지번만이면 첫 필지의 읍면·리를 붙인다
    return `${prefix} ${p}`;
  });
}

/**
 * "입암면 금학리 236번지 입암면 금학리 1203" 처럼 번지 뒤에 읍면동부터 다시 시작하면 분리한다.
 * 앞 주소에 시도·시군구 접두가 있고 뒤에 없으면 뒤에도 붙인다.
 */
function splitRepeatedEmd(raw: string): string[] | null {
  const t = String(raw ?? '').replace(/\s+/g, ' ').trim();
  const parts = t.split(/(?<=번지)\s+(?=[가-힣]+(?:읍|면|동)\s)/);
  if (parts.length < 2) return null;
  const emdAt = parts[0]!.search(/[가-힣]+(?:읍|면|동)(?:\s|$)/);
  const prefix = emdAt > 0 ? parts[0]!.slice(0, emdAt).trim() : '';
  return parts.map((p, i) => {
    if (i === 0 || !prefix || /(?:시|군|구)\s/.test(p.split(/(?:읍|면|동)/)[0] + ' ')) return p;
    return `${prefix} ${p}`;
  });
}

/** 규칙만으로 주소 목록을 만든다 (외부 호출 없음) */
export function normalizeAddressLocal(raw: string, gptList?: string[]): string[] {
  // 모호한 지번은 나누거나 고치지 않고 정리한 원문 하나만 넘긴다 (서버가 ambiguous_jibun 으로 실패 처리)
  if (isAmbiguousJibunAddress(raw)) return [normalizeAddressForGeocode(raw)];
  const polished = (gptList ?? []).map((a) => polishExcelGeocodeAddress(a)).filter(Boolean);
  if (polished.length > 1) return polished;
  const split =
    splitExcelJibunThenFollowingAddress(polished[0] ?? '') ?? splitExcelJibunThenFollowingAddress(raw);
  if (split && split.length > 1) return split;
  if (polished.length > 0) return polished;
  const repeated = splitRepeatedEmd(normalizeAddressForGeocode(raw));
  if (repeated) return repeated.map((a) => polishExcelGeocodeAddress(a));
  const commaSplit = splitCommaJibunList(normalizeAddressForGeocode(raw));
  if (commaSplit) return commaSplit.map((a) => polishExcelGeocodeAddress(a));
  const t = polishExcelGeocodeAddress(normalizeAddressForGeocode(raw));
  return t ? [t] : [];
}

function extractJsonObject(text: string): unknown {
  const t = text.trim();
  const fence = t.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const body = fence ? fence[1]!.trim() : t;
  const obj = body.match(/\{[\s\S]*\}/);
  if (!obj) return null;
  try {
    return JSON.parse(obj[0]);
  } catch {
    return null;
  }
}

async function fetchGptBatch(openaiKey: string, chunk: { i: number; text: string }[]): Promise<Map<number, string[]>> {
  const n = chunk.length;
  const lines = chunk.map((r, order) => `order=${order}: ${r.text}`).join('\n');
  const content = `${GPT_RULES}
같은 배치에서 여러 행의 주소 입력이 아래에 순서(order)대로 나열되었습니다. 각 order마다 **해당 한 줄 입력만** 보고 위 규칙과 동일하게 필지 단위 주소를 추출하세요.
응답은 JSON 객체 하나만 (설명·마크다운 코드펜스 없이):
{ "rows": [ { "order": 0, "addresses": ["필지주소1", "필지주소2"] } ] }
- rows 배열 길이는 정확히 ${n}이어야 합니다.
- 각 요소의 order는 0부터 ${n - 1}까지 정확히 한 번씩이어야 합니다.
배치 입력:
${lines}`;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), GPT_TIMEOUT_MS);
  try {
    const res = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${openaiKey}` },
      body: JSON.stringify({ model: 'gpt-4o-mini', messages: [{ role: 'user', content }], temperature: 0 }),
      signal: ctrl.signal,
    });
    const json = (await res.json()) as {
      choices?: { message?: { content?: string } }[];
      error?: { message?: string };
    };
    if (!res.ok) throw new Error(json?.error?.message ?? `OpenAI HTTP ${res.status}`);
    const parsed = extractJsonObject(json?.choices?.[0]?.message?.content ?? '') as {
      rows?: { order?: number; addresses?: unknown }[];
    } | null;
    if (!Array.isArray(parsed?.rows) || parsed!.rows!.length !== n) throw new Error('GPT 응답 형식 오류');
    const out = new Map<number, string[]>();
    for (const row of parsed!.rows!) {
      const ord = typeof row.order === 'number' ? row.order : NaN;
      if (!Number.isInteger(ord) || ord < 0 || ord >= n || !Array.isArray(row.addresses)) continue;
      const list = row.addresses.map((x) => String(x ?? '').trim()).filter(Boolean);
      if (list.length > 0) out.set(chunk[ord]!.i, list);
    }
    return out;
  } finally {
    clearTimeout(timer);
  }
}

export type AddressNormalizeSummary = {
  /** 입력 행 수 중 주소가 있는 행 */
  total: number;
  /** 복수 필지로 보여 분리를 시도한 행 */
  multi: number;
  /** GPT 로 정규화에 성공한 행 */
  gptOk: number;
  /** GPT 호출이 실패해 규칙 정리로 대체한 행 */
  gptFallback: number;
  /** GPT 를 쓸 수 없어(키 없음) 규칙 정리로 처리한 복수 필지 의심 행 */
  noKey: number;
  /** 첫 GPT 오류 메시지 */
  gptError: string | null;
};

/**
 * @param addresses 행별 원본 주소
 * @returns 행별 정규화된 주소 후보 (첫 번째가 대표 주소)
 */
export async function normalizeAddressRows(
  addresses: string[],
  opts: { openaiKey?: string; onProgress?: (done: number, total: number) => void } = {}
): Promise<{ rows: string[][]; summary: AddressNormalizeSummary }> {
  const rows: string[][] = addresses.map((a) => normalizeAddressLocal(String(a ?? '')));
  const summary: AddressNormalizeSummary = {
    total: addresses.filter((a) => String(a ?? '').trim()).length,
    multi: 0,
    gptOk: 0,
    gptFallback: 0,
    noKey: 0,
    gptError: null,
  };
  const pending: { i: number; text: string }[] = [];
  addresses.forEach((a, i) => {
    const text = String(a ?? '').trim();
    // 모호한 지번은 GPT 로도 추정하지 않는다
    if (!text || isAmbiguousJibunAddress(text) || !isLikelyMultiParcelAddress(text)) return;
    // 규칙만으로 이미 둘 이상으로 갈라지면 GPT 를 쓰지 않는다
    if (rows[i]!.length >= 2) {
      summary.multi++;
      return;
    }
    summary.multi++;
    pending.push({ i, text });
  });
  const key = opts.openaiKey?.trim();
  if (pending.length === 0) return { rows, summary };
  if (!key) {
    summary.noKey = pending.length;
    return { rows, summary };
  }
  let done = 0;
  let blocked = false;
  for (let b = 0; b < pending.length; b += GPT_BATCH_MAX) {
    const chunk = pending.slice(b, b + GPT_BATCH_MAX);
    if (!blocked) {
      try {
        const got = await fetchGptBatch(key, chunk);
        for (const p of chunk) {
          const list = got.get(p.i);
          if (list) {
            rows[p.i] = normalizeAddressLocal(p.text, list);
            summary.gptOk++;
          } else {
            summary.gptFallback++;
          }
        }
      } catch (e) {
        summary.gptError ??= e instanceof Error ? e.message : String(e);
        summary.gptFallback += chunk.length;
        // 네트워크 차단 등으로 한 번 실패하면 나머지 배치는 시도하지 않는다
        if (e instanceof TypeError || (e instanceof DOMException && e.name === 'AbortError')) blocked = true;
      }
    } else {
      summary.gptFallback += chunk.length;
    }
    done += chunk.length;
    opts.onProgress?.(done, pending.length);
  }
  return { rows, summary };
}

// ── 원문 그대로 GPT 에 넘겨 정규화 (규칙 정리를 거치지 않은 셀 글자) ─────────────────────

const toHalf = (v: string) => toHalfWidth(String(v ?? ''));
/** 문자열 속 숫자 덩어리 (앞의 0 제거) */
function digitGroups(v: string): Set<string> {
  return new Set((toHalf(v).match(/\d+/g) ?? []).map((d) => String(Number(d))));
}
/**
 * GPT 가 돌려준 주소가 입력에 없는 정보를 만들어 넣지 않았는지 확인한다.
 * - 출력의 숫자(지번·도로명 번호)가 모두 입력에 있어야 한다
 * - 출력의 읍·면·리 이름은 입력에도 (약칭이라도) 적혀 있어야 한다 (읍면을 추측해 채우지 못하게)
 */
export function isFaithfulGptAddress(input: string, output: string): boolean {
  const out = digitGroups(output);
  if (out.size === 0) return false;
  const inn = digitGroups(input);
  for (const d of out) if (!inn.has(d)) return false;
  const inText = toHalf(input).replace(/\s+/g, '');
  const names = toHalf(output).match(/[가-힣]{1,6}\d?(?:읍|면|리)(?=\s|\d|$|,)/gu) ?? [];
  for (const n of names) {
    const stem = n.replace(/\d?(?:읍|면|리)$/u, '');
    // 이름 한 글자(예: «하리»→«하»)는 어디에나 들어 있어 확인할 수 없다 — 두 글자 이상만 비교
    if (stem.length >= 2 && !inText.includes(stem)) return false;
  }
  return true;
}

export type GptRawSummary = { total: number; ok: number; rejected: number; fallback: number; error: string | null };

/**
 * 규칙 정리를 거치지 않은 원문 글자를 GPT 로 정규화한다 (필지 단위 주소 목록).
 * GPT 결과는 isFaithfulGptAddress 를 통과한 것만 쓴다. 통과 못 하면 결과 없음(규칙 정리 결과를 그대로 쓴다).
 * @returns lists: 입력 순서 → 정규화된 주소 목록 (없으면 키 없음)
 */
export async function normalizeRawAddressesWithGpt(
  texts: string[],
  opts: { openaiKey: string; onProgress?: (done: number, total: number) => void }
): Promise<{ lists: Map<number, string[]>; summary: GptRawSummary }> {
  const lists = new Map<number, string[]>();
  const summary: GptRawSummary = { total: texts.length, ok: 0, rejected: 0, fallback: 0, error: null };
  const key = opts.openaiKey.trim();
  if (!key || texts.length === 0) {
    summary.fallback = texts.length;
    return { lists, summary };
  }
  const chunks: { i: number; text: string }[][] = [];
  for (let b = 0; b < texts.length; b += GPT_BATCH_MAX) {
    chunks.push(texts.slice(b, b + GPT_BATCH_MAX).map((text, k) => ({ i: b + k, text: String(text ?? '').trim() })));
  }
  let cursor = 0;
  let done = 0;
  let blocked = false;
  const worker = async () => {
    while (cursor < chunks.length) {
      const chunk = chunks[cursor++]!;
      if (blocked) {
        summary.fallback += chunk.length;
      } else {
        try {
          const got = await fetchGptBatch(key, chunk);
          for (const p of chunk) {
            const list = got.get(p.i);
            const good = (list ?? []).map((a) => a.trim()).filter(Boolean);
            if (good.length > 0 && good.every((a) => isFaithfulGptAddress(p.text, a))) {
              lists.set(p.i, good);
              summary.ok++;
            } else if (good.length > 0) {
              summary.rejected++;
            } else {
              summary.fallback++;
            }
          }
        } catch (e) {
          summary.error ??= e instanceof Error ? e.message : String(e);
          summary.fallback += chunk.length;
          if (e instanceof TypeError || (e instanceof DOMException && e.name === 'AbortError')) blocked = true;
        }
      }
      done += chunk.length;
      opts.onProgress?.(done, texts.length);
    }
  };
  await Promise.all(Array.from({ length: Math.min(GPT_CONCURRENCY, chunks.length) }, worker));
  return { lists, summary };
}
