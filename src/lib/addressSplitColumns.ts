/**
 * 시도·시군구·읍면동·리·지번이 열로 나뉜 엑셀·CSV 의 주소 조합 (나의지도용).
 * dev 엑셀 위저드(ExlWizardModal)의 열 구분 로직과 같은 점수·조합 규칙을 쓴다.
 */
export type SplitAddressRole = 'sido' | 'sigungu' | 'emd' | 'ri' | 'jibun' | 'bubun' | 'san';

export type SplitAddressConfig = {
  sidoCol: string;
  sidoFixed: string;
  sigunguCol: string;
  sigunguFixed: string;
  emdCol: string;
  riCol: string;
  /** 지번(본번). 지번이 «123-4» 한 열이면 그 열, 본번·부번이 나뉘면 본번 열 */
  jibunCol: string;
  /** 부번 열 (선택) */
  bubunCol: string;
  /** 산 여부 열 (선택) */
  sanCol: string;
};

export const EMPTY_SPLIT_ADDRESS_CONFIG: SplitAddressConfig = {
  sidoCol: '',
  sidoFixed: '',
  sigunguCol: '',
  sigunguFixed: '',
  emdCol: '',
  riCol: '',
  jibunCol: '',
  bubunCol: '',
  sanCol: '',
};

const MIN_SCORE = 5;
/** 부번·산 여부 열은 열 이름으로만 추천한다 (값이 숫자·짧은 글자라 값만으로는 다른 열과 구분되지 않음) */
const BUBUN_HEADER = /부번|bubun|지번\s*부|부\s*번호|서브\s*번/i;
const SAN_HEADER = /산\s*여부|임야\s*여부|대장\s*구분|^산$|^san$|^san_?yn$/i;
/** 주소 조합 대상이 아닌 부가 정보 컬럼 (상세주소·비고 등) */
const EXCLUDED_HEADER = /상세|비고|메모|건물|호수|면적|참고/;

function scoreTextForRole(text: string, role: SplitAddressRole, isHeader: boolean): number {
  const h = String(text ?? '').trim();
  if (!h) return 0;
  const compact = h.replace(/\s/g, '');
  let score = 0;
  switch (role) {
    case 'sido':
      if (isHeader && /시\s*도|시도명|광역|특별시|광역시|특별자치/.test(h)) score += 14;
      if (/도명|^도$|_도_/.test(h)) score += 5;
      if (/^[가-힣]{2,6}도$/.test(compact)) score += 7;
      if (/^[가-힣]{2,6}도(\s|$)/.test(h)) score += 9;
      break;
    case 'sigungu':
      if (isHeader && /시\s*군\s*구|시군구|군구|군청|구청|군구명/.test(h)) score += 14;
      if (/[가-힣]+(시|군|구)$/.test(compact) && !/읍면동|행정동|법정동/.test(h)) score += 6;
      if (/(군|구)$/.test(compact)) score += 4;
      if (/[가-힣]{2,8}(시|군|구)(\s|$)/.test(h)) score += 7;
      break;
    case 'emd':
      if (isHeader && /읍\s*면\s*동|읍면동|법정동|행정동|읍면/.test(h)) score += 14;
      if (/동$|면$|읍$/.test(compact)) score += 8;
      if (/동|면|읍/.test(h)) score += 4;
      if (/[가-힣]{1,8}(읍|면|동)(\s|$)/.test(h)) score += 6;
      break;
    case 'ri':
      if (isHeader && /리명|마을|자연리/.test(h)) score += 10;
      if (/리$/.test(compact)) score += 8;
      if (/리/.test(h) && !/읍면동|행정동|법정동/.test(h)) score += 3;
      if (/[가-힣\d\s]+리(\s|$)/.test(h)) score += 5;
      break;
    case 'jibun':
      if (isHeader && /번지|본번|지번|지번본번|번\s*지/.test(h)) score += 14;
      if (/번$/.test(compact)) score += 8;
      if (/호$|호번|블록/.test(compact)) score += 5;
      if (/\d+\s*-\s*\d+/.test(h)) score += 9;
      if (/\d/.test(h) && /번지|번$|호/.test(h)) score += 5;
      break;
  }
  return score;
}

function sampleText(columns: string[], rows: string[][], colIdx: number, max = 6): string {
  const parts: string[] = [];
  for (let i = 0; i < rows.length && parts.length < max; i++) {
    const v = String(rows[i]?.[colIdx] ?? '').trim();
    if (v) parts.push(v);
  }
  return parts.join(' ');
}

/** 열 헤더·샘플 값으로 역할별 열을 추천한다. 점수가 낮으면 빈 문자열 */
export function suggestSplitAddressColumns(
  columns: string[],
  rows: string[][]
): Record<SplitAddressRole, string> {
  const picks: Record<SplitAddressRole, string> = {
    sido: '',
    sigungu: '',
    emd: '',
    ri: '',
    jibun: '',
    bubun: '',
    san: '',
  };
  const used = new Set<number>();
  // 부번·산여부를 먼저 잡아 두어야 본번(지번) 추천이 그 열을 가져가지 않는다
  const order: SplitAddressRole[] = ['bubun', 'san', 'emd', 'jibun', 'sigungu', 'sido', 'ri'];
  for (const role of order) {
    if (role === 'bubun' || role === 'san') {
      const re = role === 'bubun' ? BUBUN_HEADER : SAN_HEADER;
      const idx = columns.findIndex((c, i) => !used.has(i) && re.test(c) && !EXCLUDED_HEADER.test(c));
      if (idx >= 0) {
        picks[role] = columns[idx]!;
        used.add(idx);
      }
      continue;
    }
    let best = -1;
    let bestSc = 0;
    columns.forEach((c, idx) => {
      if (used.has(idx)) return;
      const sample = sampleText(columns, rows, idx);
      if (EXCLUDED_HEADER.test(c)) return;
      const sc =
        (sample ? scoreTextForRole(sample, role, false) : 0) * 2 + Math.min(scoreTextForRole(c, role, true), 6);
      if (sc > bestSc) {
        bestSc = sc;
        best = idx;
      }
    });
    if (best >= 0 && bestSc >= MIN_SCORE) {
      picks[role] = columns[best]!;
      used.add(best);
    }
  }
  return picks;
}

export function suggestionToSplitConfig(picks: Record<SplitAddressRole, string>): SplitAddressConfig {
  return {
    ...EMPTY_SPLIT_ADDRESS_CONFIG,
    sidoCol: picks.sido,
    sigunguCol: picks.sigungu,
    emdCol: picks.emd,
    riCol: picks.ri,
    jibunCol: picks.jibun,
    bubunCol: picks.bubun,
    sanCol: picks.san,
  };
}

export function isSplitAddressConfigReady(c: SplitAddressConfig): boolean {
  return !!(c.emdCol && c.jibunCol);
}

type SanKind = 'san' | 'plain' | 'unknown';
const SAN_WORDS = new Set(['산', '임야', '산지', 'y', 'yes', 'true', 't', 'o', 'mountain']);
const PLAIN_WORDS = new Set(['', '일반', '토지', '대지', 'n', 'no', 'false', 'f', 'x', '-']);
const SAN_HEADER_FLAG = /산\s*여부|임야\s*여부|^산$|^san/i;
const SAN_HEADER_LEDGER = /대장\s*구분/;

/**
 * 산 여부 열의 값 해석기. 열의 값 전체를 보고 숫자 코드의 뜻을 정한다.
 *  - 글자: 산·임야·산지·Y·YES·TRUE = 산 / 일반·토지·대지·N·빈 값 = 일반
 *  - «대장구분» 열: 1 = 일반(토지), 2 = 산(임야)
 *  - 값이 0·1 뿐이거나 «산여부» 열: 1 = 산, 0 = 일반
 *  - 그 밖의 숫자 열(1·2 가 섞임): 2 = 산, 1 = 일반
 * 목록에 없는 값은 unknown (일반으로 처리하고 화면에서 알린다).
 */
export function createSanInterpreter(values: string[], header: string): (v: string) => SanKind {
  const norm = (v: string) => String(v ?? '').trim().toLowerCase().replace(/^0+(?=\d)/, '');
  const nums = new Set(values.map(norm).filter((v) => /^\d+$/.test(v)));
  const ledger = SAN_HEADER_LEDGER.test(header);
  const flag = SAN_HEADER_FLAG.test(header);
  const only01 = nums.size > 0 && [...nums].every((v) => v === '0' || v === '1');
  return (raw: string): SanKind => {
    const v = norm(raw);
    if (SAN_WORDS.has(v)) return 'san';
    if (PLAIN_WORDS.has(v)) return 'plain';
    if (/^\d+$/.test(v)) {
      if (ledger) return v === '2' ? 'san' : v === '1' ? 'plain' : 'unknown';
      if (v === '0') return 'plain';
      if (v === '2') return 'san';
      if (v === '1') {
        // 2 가 함께 있으면 대장구분 코드(1 = 일반). 0·1 뿐이거나 «산여부» 열이면 1 = 산
        if (nums.has('2')) return 'plain';
        return (only01 && nums.has('0')) || flag ? 'san' : 'plain';
      }
    }
    return 'unknown';
  };
}

export type SplitAddressBuilder = {
  /** 한 행(열 이름 → 값)의 주소 */
  build: (row: Record<string, unknown>) => string;
  /** 산 여부 열에서 해석하지 못한 값 (일반으로 처리됨) */
  unknownSanValues: string[];
};

/**
 * 열 구분 주소 조합기. 산 여부 열 해석에 열 전체 값이 필요해서 «행 하나»가 아니라 «표 전체»로 만든다.
 * @param sanColumnValues 산 여부 열의 모든 값 (열을 고르지 않았으면 빈 배열)
 */
export function createSplitAddressBuilder(c: SplitAddressConfig, sanColumnValues: string[] = []): SplitAddressBuilder {
  const interpret = c.sanCol ? createSanInterpreter(sanColumnValues, c.sanCol) : null;
  const unknown = new Set<string>();
  if (interpret) {
    for (const v of sanColumnValues) {
      if (interpret(v) === 'unknown' && String(v ?? '').trim()) unknown.add(String(v).trim());
    }
  }
  const build = (row: Record<string, unknown>): string => {
    const cell = (h: string) => (h ? String(row[h] ?? '').trim() : '');
    const sido = cell(c.sidoCol) || c.sidoFixed.trim();
    const sigungu = cell(c.sigunguCol) || c.sigunguFixed.trim();
    const emd = cell(c.emdCol);
    const ri = cell(c.riCol);
    let jibun = cell(c.jibunCol);
    // 읍면동·리 칸에 이미 같은 지번이 끝에 적혀 있으면(소재지 칸에 지번까지 쓴 행) 지번 열을 또 붙이지 않는다
    if (jibun) {
      const head = [emd, ri].filter(Boolean).join(' ');
      const esc = jibun.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      if (new RegExp(`(^|\\s)${esc}(번지)?\\s*$`).test(head)) jibun = '';
    }
    if (jibun) {
      // 본번이 숫자뿐이면 앞의 0 을 지우고(0123 → 123) 부번을 붙인다. «123-4»·«산12» 같은 완성된 지번은 그대로 둔다
      if (/^\d+$/.test(jibun)) {
        jibun = String(Number(jibun));
        const bu = cell(c.bubunCol).replace(/\D/g, '');
        if (bu && Number(bu) > 0) jibun = `${jibun}-${Number(bu)}`;
      }
      // «644.15» → 644-15 (엑셀 숫자 칸에 부번을 소수점으로 적은 경우. 지번은 소수가 아니다)
      jibun = jibun.replace(/^(산?\d{1,4})\.(\d{1,3})$/, '$1-$2');
      if (interpret && interpret(cell(c.sanCol)) === 'san' && !/^(산|임야)/.test(jibun)) jibun = `산${jibun}`;
      if (/\d/.test(jibun) && !/번지\s*$/.test(jibun)) jibun = `${jibun}번지`;
    }
    return [sido, sigungu, emd, ri, jibun].filter(Boolean).join(' ');
  };
  return { build, unknownSanValues: [...unknown] };
}

/** 행 하나만 있을 때의 간단 버전 (산 여부 열 값 전체를 알 수 없으면 «글자 값»만 해석된다) */
export function buildUnifiedAddressFromSplit(row: Record<string, unknown>, c: SplitAddressConfig): string {
  return createSplitAddressBuilder(c, c.sanCol ? [String(row[c.sanCol] ?? '')] : []).build(row);
}
