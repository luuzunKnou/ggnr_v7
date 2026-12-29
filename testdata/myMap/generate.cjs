/**
 * 나의지도 엑셀·CSV 업로드 진단용 샘플 생성기.
 * 실행(저장소 루트): node.exe testdata/myMap/generate.cjs
 *   - Git Bash 의 node 별칭은 출력 리다이렉트 시 실패하므로 node.exe 사용
 *
 * 지번은 real_parcels.json (개발 DB jijuk 에서 뽑은 실제 필지, export_real_parcels.ts 로 생성) 에서 고른다.
 * 표기만 지저분하게 바꾸므로, «매칭되어야 함» 행이 실패하면 정규화(주소 정리·읍면·리 보정) 문제다.
 * 파일마다 정답 파일 answers/<파일명>.answers.csv 를 함께 만든다:
 *   row        엑셀(CSV) 행 번호
 *   expect     match = 정답 필지로 매칭되어야 함
 *              fail  = 일부러 실패하도록 만든 행 (주소 없음·지번만·같은 이름의 리 등)
 *              hard  = 사람도 해석이 갈리는 표기 (실패해도 정규화 버그로 보지 않음)
 *   reason     fail/hard 일 때 기대 사유
 *   pnu        정답 필지 PNU (fail 이면 비어 있을 수 있음)
 *   case       표기 유형
 *   address    셀에 들어간 값
 */
const fs = require('fs');
const path = require('path');
const iconv = require('iconv-lite');
const XLSX = require('xlsx');
const proj4 = require('proj4');

const OUT = __dirname;
const ANS = path.join(OUT, 'answers');
fs.mkdirSync(ANS, { recursive: true });
const w = (name, data) => fs.writeFileSync(path.join(OUT, name), data);

const PARCELS_PATH = path.join(OUT, 'real_parcels.json');
if (!fs.existsSync(PARCELS_PATH)) {
  console.error('real_parcels.json 이 없습니다. 먼저 export_real_parcels.ts 를 실행하세요.');
  process.exit(1);
}
const PARCELS = JSON.parse(fs.readFileSync(PARCELS_PATH, 'utf8'));

// ── 시드 고정 난수 ──────────────────────────────────────────────
function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
let rnd = mulberry32(1);
const reseed = (s) => {
  rnd = mulberry32(s);
};
const int = (a, b) => a + Math.floor(rnd() * (b - a + 1));
const pick = (arr) => arr[Math.floor(rnd() * arr.length)];
const chance = (p) => rnd() < p;

// ── 실제 필지 ───────────────────────────────────────────────────
/** 리 이름 → 그 리가 있는 읍면 목록 (같은 이름의 리 판단) */
const EMDS_BY_RI = new Map();
for (const p of PARCELS) {
  const set = EMDS_BY_RI.get(p.ri) ?? new Set();
  set.add(p.emd);
  EMDS_BY_RI.set(p.ri, set);
}
const isAmbiguousRi = (ri) => (EMDS_BY_RI.get(ri)?.size ?? 0) > 1;
const AMBIGUOUS_PARCELS = PARCELS.filter((p) => isAmbiguousRi(p.ri));

/** 조건에 맞는 실제 필지 하나 */
function place(pred) {
  const pool = pred ? PARCELS.filter(pred) : PARCELS;
  return pick(pool.length ? pool : PARCELS);
}
/** 같은 리의 다른 실제 필지 (없으면 null) */
function siblingOf(p) {
  const pool = PARCELS.filter((q) => q.emd === p.emd && q.ri === p.ri && q.pnu !== p.pnu);
  return pool.length ? pick(pool) : null;
}
const jibunText = (p) => `${p.san ? '산' : ''}${p.bon}${p.bu ? `-${p.bu}` : ''}`;
/** "도동리" → "도동2리" (행정리 표기) */
const hangjeongRi = (ri) => ri.replace(/리$/, `${int(1, 3)}리`);
const toFullWidth = (s) => s.replace(/[0-9-]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 0xfee0));
const riStem = (ri) => ri.replace(/리$/, '');
const emdStem = (emd) => emd.replace(/(면|읍)$/, '');

const SIDO_FORMS = ['경상북도', '경북', '경상북도', '', '', '慶北'];
const SGG_FORMS = ['의성군', '의성군', '의성', '', '義城郡'];
const JIMOK = ['전', '답', '대', '임', '도', '구', '잡', '과'];
const BUILDINGS = ['의성농협창고', '마을회관', '경로당', '새마을창고', '양수장', '배수펌프장'];
const ROADS = ['의성로', '군청길', '중앙길', '안계길', '단촌로'];

/**
 * 지저분한 한 칸 주소 + 기대 결과.
 * @returns {{ text: string, pnu: string, expect: 'match'|'fail'|'hard', reason: string, kase: string }}
 */
function messyAddress() {
  const sido = pick(SIDO_FORMS);
  const sgg = pick(SGG_FORMS);
  const head = [sido, sgg].filter(Boolean).join(' ');
  const ok = (kase, p, text) => ({ text, pnu: p.pnu, expect: 'match', reason: '', kase });
  const cases = [
    () => {
      const p = place();
      return ok('붙여쓰기', p, `${sido}${sgg}${p.emd}${p.ri}${jibunText(p)}`.replace(/\s+/g, ''));
    },
    () => {
      // 읍면 생략 — 리 이름이 여러 읍면에 있으면 일부러 실패
      const p = place();
      const text = `${head} ${p.ri} ${jibunText(p)}`.trim();
      return isAmbiguousRi(p.ri)
        ? { text, pnu: p.pnu, expect: 'fail', reason: 'ambiguous_ri', kase: '읍면 생략(같은 이름의 리)' }
        : ok('읍면 생략', p, text);
    },
    () => {
      const p = pick(AMBIGUOUS_PARCELS.length ? AMBIGUOUS_PARCELS : PARCELS);
      return { text: `의성군 ${p.ri} ${jibunText(p)}번지`, pnu: p.pnu, expect: 'fail', reason: 'ambiguous_ri', kase: '같은 이름의 리(읍면 없음)' };
    },
    () => {
      const p = place();
      return ok('행정리', p, `${head} ${p.emd} ${hangjeongRi(p.ri)} ${jibunText(p)}`.trim());
    },
    () => {
      const p = place((q) => !q.bu && !q.san);
      return ok('번지 N호', p, `${head} ${p.emd} ${p.ri} ${p.bon}번지 ${int(1, 9)}호`.trim());
    },
    () => {
      const p = place((q) => q.bu > 0 && !q.san);
      return ok('부번 «의»', p, `${head} ${p.emd} ${p.ri} ${p.bon}의${p.bu}`.trim());
    },
    () => {
      const p = place();
      return ok('외N필지·일원', p, `${head} ${p.emd} ${p.ri} ${jibunText(p)} ${pick(['외 2필지', '외3필지', '일원', '일대', '인근', '주변', '부근'])}`.trim());
    },
    () => {
      const p = place();
      return ok('지목 뒤', p, `${p.emd} ${p.ri} ${jibunText(p)} ${pick(JIMOK)}`);
    },
    () => {
      const p = place();
      return ok('지목 앞', p, `${p.emd} ${p.ri} ${pick(JIMOK)} ${jibunText(p)}`);
    },
    () => {
      const p = place();
      return ok(
        '우편번호·괄호',
        p,
        `(${int(37300, 37399)}) ${head} ${p.emd} ${p.ri} ${jibunText(p)} (${pick(['구 지번', '현 지번', '분할 전', '관리번호 ' + int(10000, 99999)])})`.replace(/\s+/g, ' ')
      );
    },
    () => {
      const p = place();
      return ok('시설명 섞임', p, `${p.emd} ${p.ri} ${jibunText(p)} ${pick(BUILDINGS)}`);
    },
    () => {
      // 여러 필지 — 첫 필지가 정답, 둘째는 같은 리의 실제 필지
      const p = place();
      const q = siblingOf(p);
      const second = q ? jibunText(q) : `${p.bon + 1}`;
      const sep = pick([', ', ' 및 ', ' / ', '\n', '·']);
      return ok('여러 필지 나열', p, `${head} ${p.emd} ${p.ri} ${jibunText(p)}${sep}${second}`.trim());
    },
    () => {
      const p = place();
      const q = place();
      return ok('둘째 필지가 다른 리', p, `${p.emd} ${p.ri} ${jibunText(p)}, ${q.emd} ${q.ri} ${jibunText(q)}`);
    },
    () => {
      const p = place();
      return ok('전각 숫자', p, `${head} ${p.emd} ${p.ri} ${toFullWidth(jibunText(p))}`.trim());
    },
    () => {
      const p = place((q) => q.bu > 0 && !q.san);
      const sep = pick([' - ', '.', '－']);
      return ok('부번 구분자 변형', p, `${p.emd} ${p.ri} ${p.bon}${sep}${p.bu}`);
    },
    () => {
      // «123~4», «123 4» — 범위인지 부번인지 사람도 갈린다
      const p = place((q) => q.bu > 0 && !q.san);
      return { text: `${p.emd} ${p.ri} ${p.bon}${pick(['~', ' '])}${p.bu}`, pnu: p.pnu, expect: 'hard', reason: '', kase: '부번 구분자 모호(~, 공백)' };
    },
    () => {
      const p = place((q) => q.san);
      return ok('산 표기 변형', p, `${p.emd} ${p.ri} ${pick(['산 ', '산', '임야 ', '산번지 '])}${p.bon}${p.bu ? `-${p.bu}` : ''}`);
    },
    () => {
      const p = place();
      return ok('읍면 약칭', p, `의성 ${emdStem(p.emd)} ${p.ri} ${jibunText(p)}`);
    },
    () => {
      const p = place();
      return ok('도로명 병기', p, `${p.emd} ${p.ri} ${jibunText(p)} (${pick(ROADS)} ${int(1, 300)})`);
    },
    () => {
      const p = place();
      return ok('공백·특수문자', p, `  ${head}\u3000${p.emd}  ${p.ri}   ${jibunText(p)}  ,`);
    },
    () => {
      const p = place((q) => !q.san);
      return ok('제N번지 일원', p, `${p.emd} ${p.ri} 제${p.bon}${p.bu ? `-${p.bu}` : ''}번지 일원`);
    },
    () => {
      const p = place();
      return ok('리(읍면) 순서', p, `${p.ri}(${p.emd}) ${jibunText(p)}`);
    },
    () => {
      const p = place();
      return { text: `${jibunText(p)}번지`, pnu: p.pnu, expect: 'fail', reason: 'parse', kase: '지번만' };
    },
    () => ({ text: pick(['', ' ', '-', '미정', '확인중', '해당없음']), pnu: '', expect: 'fail', reason: 'empty', kase: '빈 값·자리표시' }),
    () => {
      const p = place();
      return ok('깨끗한 주소', p, `경상북도 의성군 ${p.emd} ${p.ri} ${jibunText(p)}`);
    },
  ];
  return pick(cases)();
}

// ── 출력 도우미 ─────────────────────────────────────────────────
function csvText(rows) {
  const esc = (v) => {
    const s = String(v ?? '');
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return rows.map((r) => r.map(esc).join(',')).join('\r\n') + '\r\n';
}
const bomUtf8 = (text) => Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(text, 'utf8')]);
function writeXlsx(name, sheets) {
  const wb = XLSX.utils.book_new();
  for (const [sheetName, aoa, merges] of sheets) {
    const ws = XLSX.utils.aoa_to_sheet(aoa);
    if (merges) ws['!merges'] = merges;
    XLSX.utils.book_append_sheet(wb, ws, sheetName);
  }
  XLSX.writeFile(wb, path.join(OUT, name));
}
function writeAnswers(file, answers) {
  const rows = [['row', 'expect', 'reason', 'pnu', 'case', 'address']];
  for (const a of answers) rows.push([a.row, a.expect, a.reason, a.pnu, a.kase, a.text]);
  fs.writeFileSync(path.join(ANS, `${file}.answers.csv`), bomUtf8(csvText(rows)));
}
const randDate = () => `${int(2015, 2024)}-${String(int(1, 12)).padStart(2, '0')}-${String(int(1, 28)).padStart(2, '0')}`;
const NAMES = ['김', '이', '박', '최', '정', '강', '조', '윤', '장', '임'].flatMap((s) => ['철수', '영희', '민수', '지영', '성호'].map((n) => `${s}${n}`));

// ── 01. 한 칸 주소 (xlsx): 제목·빈 행·병합 머리글, 90건 ────────────
reseed(101);
{
  const file = '01_addr_single_messy_header4.xlsx';
  const rows = [
    ['2024년 의성군 하천 점용 허가 현황'],
    ['(단위: ㎡, 기준일 2024-12-01)'],
    [],
    ['연번', '허가번호', '점용 위치', '', '면적(㎡)', '점용자', '허가일', '비고'],
    ['', '', '소재지', '지번', '', '', '', ''],
  ];
  const answers = [];
  for (let i = 1; i <= 90; i++) {
    const a = messyAddress();
    // 20% 는 «소재지»/«지번» 칸에 나눠 적는다 (줄바꿈·여러 필지 행은 나누지 않음)
    const m = chance(0.2) && !/[\n,]/.test(a.text) ? /^(.*?)\s*((?:산|임야|산번지)?\s*[\d０-９][^\s]*(?:\s.*)?)$/.exec(a.text) : null;
    rows.push([
      i,
      `의성-${int(2015, 2024)}-${String(int(1, 999)).padStart(3, '0')}`,
      m ? m[1].trim() : a.text,
      m ? m[2].trim() : '',
      chance(0.1) ? '' : Number((rnd() * 2000 + 5).toFixed(1)),
      pick(NAMES),
      chance(0.2) ? randDate().replace(/-/g, '.') : randDate(),
      chance(0.15) ? pick(['연장', '변경허가', '취소', '현장확인 필요']) : '',
    ]);
    answers.push({ ...a, row: rows.length, kase: m ? `${a.kase} (소재지/지번 나눔)` : a.kase });
  }
  rows.push(['합계', '', '', '', '', '', '', '']);
  writeXlsx(file, [
    [
      '점용현황',
      rows,
      [
        { s: { r: 0, c: 0 }, e: { r: 0, c: 7 } },
        { s: { r: 3, c: 2 }, e: { r: 3, c: 3 } },
        { s: { r: 3, c: 0 }, e: { r: 4, c: 0 } },
        { s: { r: 3, c: 1 }, e: { r: 4, c: 1 } },
        { s: { r: 3, c: 4 }, e: { r: 4, c: 4 } },
        { s: { r: 3, c: 5 }, e: { r: 4, c: 5 } },
        { s: { r: 3, c: 6 }, e: { r: 4, c: 6 } },
        { s: { r: 3, c: 7 }, e: { r: 4, c: 7 } },
      ],
    ],
    ['메모', [['이 시트는 데이터가 아닙니다'], ['담당: 하천관리팀']]],
  ]);
  writeAnswers(file, answers);
}

// ── 02. 한 칸 주소 (CSV, CP949): 주소 열 이름이 애매, 80건 ────────────
reseed(202);
{
  const file = '02_addr_single_cp949.csv';
  const rows = [['NO', '관리번호', '위치', '소재', '구분', '등록일', '담당자', '내용']];
  const answers = [];
  for (let i = 1; i <= 80; i++) {
    const a = messyAddress();
    const p = place();
    rows.push([
      i,
      `${p.emd.slice(0, 2)}-${int(100, 999)}`,
      a.text,
      chance(0.7) ? p.emd : '',
      pick(['농지', '임야', '하천', '도로', '구거', '대지']),
      randDate(),
      pick(NAMES),
      chance(0.3) ? `${p.ri} 일대 정비` : '',
    ]);
    answers.push({ ...a, row: rows.length });
  }
  w(file, iconv.encode(csvText(rows), 'cp949'));
  writeAnswers(file, answers);
}

// ── 03. 한 칸 주소 (CSV, UTF-8 BOM): 지번·도로명 두 열, 70건 ─────────
reseed(303);
{
  const file = '03_addr_two_columns_utf8bom.csv';
  const rows = [['순번', '시설명', '지번주소', '도로명주소', '관리상태', 'X', 'Y']];
  const answers = [];
  for (let i = 1; i <= 70; i++) {
    const empty = chance(0.15);
    const a = empty ? { text: '', pnu: '', expect: 'fail', reason: 'empty', kase: '지번주소 없음(도로명만)' } : messyAddress();
    const p = place();
    rows.push([
      i,
      `${riStem(p.ri)} ${pick(['양수장', '배수문', '보', '교량', '취입구', '마을창고'])}`,
      a.text,
      chance(0.4) || empty ? `경상북도 의성군 ${p.emd} ${pick(ROADS)} ${int(1, 400)}` : '',
      pick(['양호', '보통', '불량', '']),
      chance(0.1) ? int(1, 9) : '',
      chance(0.1) ? int(1, 9) : '',
    ]);
    answers.push({ ...a, row: rows.length });
  }
  w(file, bomUtf8(csvText(rows)));
  writeAnswers(file, answers);
}

// ── 04. 열 구분 주소 (xlsx): 시군·읍면동·리·지번 값이 지저분, 100건 ─────
reseed(404);
{
  const file = '04_addr_split_messy.xlsx';
  const rows = [['연번', '시군', '읍면동', '리', '지번', '상세주소', '지목', '면적', '소유구분']];
  const answers = [];
  for (let i = 1; i <= 100; i++) {
    const p = place();
    const sgg = pick(['의성군', '의성군', '의성', '', '경북 의성군', '義城']);
    const emdForm = pick([
      [p.emd, '읍면'],
      [p.emd, '읍면'],
      [emdStem(p.emd), '읍면 약칭'],
      [`${p.emd} `, '읍면 끝 공백'],
      ['', '읍면 빈 값'],
    ]);
    const riForm = pick([
      [p.ri, '리'],
      [p.ri, '리'],
      [hangjeongRi(p.ri), '행정리'],
      // 한 글자 약칭(«하리» → «하»)은 사람도 리 이름으로 읽기 어려워 쓰지 않는다
      [riStem(p.ri).length >= 2 ? riStem(p.ri) : p.ri, '리 약칭'],
      ['', '리 빈 값'],
      [`${p.ri}(${p.emd})`, '리(읍면)'],
    ]);
    const jibunForms = [
      [jibunText(p), '지번'],
      [`${jibunText(p)}번지`, '지번+번지'],
      [p.bu && !p.san ? `${p.bon}의${p.bu}` : jibunText(p), '부번 «의»'],
      [p.bu && !p.san ? `${p.bon} - ${p.bu}` : p.san ? jibunText(p) : p.bon, '하이픈 공백·숫자형'],
      [`${p.san ? '산 ' : ''}${p.bon}${p.bu ? `-${p.bu}` : ''} 외 ${int(1, 4)}필지`, '외 N필지'],
      [`${jibunText(p)} ${pick(JIMOK)}`, '지목'],
      [toFullWidth(jibunText(p)), '전각'],
      ['', '지번 빈 값'],
    ];
    const jibunForm = pick(jibunForms);
    let expect = 'match';
    let reason = '';
    if (jibunForm[0] === '') {
      expect = 'fail';
      reason = 'no_jibun';
    } else if (riForm[0] === '') {
      expect = 'fail';
      reason = 'parse';
    } else if (emdForm[0] === '' && riForm[1] !== '리(읍면)' && isAmbiguousRi(p.ri)) {
      expect = 'fail';
      reason = 'ambiguous_ri';
    }
    rows.push([
      i,
      sgg,
      emdForm[0],
      riForm[0],
      jibunForm[0],
      chance(0.3) ? pick(BUILDINGS) : chance(0.2) ? `${int(1, 3)}층` : '',
      pick(JIMOK),
      chance(0.1) ? '-' : Number((rnd() * 3000 + 10).toFixed(2)),
      pick(['국유', '군유', '사유', '']),
    ]);
    answers.push({
      row: rows.length,
      expect,
      reason,
      pnu: p.pnu,
      kase: `${emdForm[1]} / ${riForm[1]} / ${jibunForm[1]}`,
      text: [sgg, emdForm[0], riForm[0], jibunForm[0]].join(' | '),
    });
  }
  writeXlsx(file, [['Sheet1', rows]]);
  writeAnswers(file, answers);
}

// ── 05. 본번·부번·산 여부가 열로 따로 (CSV, CP949), 60건 ─────────────
// «열 구분» 모드의 본번(지번)·부번·산여부 열 조합을 시험한다 (diagnose.ts 의 04·05 가 열 구분 모드)
reseed(505);
{
  const file = '05_addr_bonbun_bubun_cp949.csv';
  const rows = [['시도', '시군구', '법정동', '리명', '산여부', '본번', '부번', '용도', '비고']];
  const answers = [];
  for (let i = 1; i <= 60; i++) {
    const p = place();
    const riEmpty = chance(0.15);
    rows.push([
      pick(['경상북도', '경북', '']),
      pick(['의성군', '의성군', '']),
      p.emd,
      riEmpty ? '' : p.ri,
      p.san ? pick(['산', '2', 'Y', '임야']) : pick(['', '1', 'N', '일반']),
      String(p.bon).padStart(chance(0.3) ? 4 : 0, '0'),
      p.bu ? (chance(0.3) ? String(p.bu).padStart(4, '0') : p.bu) : pick(['', '0', '0000']),
      pick(['농업용', '주거용', '공공용', '']),
      chance(0.1) ? '지번 확인 필요' : '',
    ]);
    answers.push({
      row: rows.length,
      // 본번·부번·산여부 열을 지원하므로 리가 있으면 정답 필지로 매칭되어야 한다
      expect: riEmpty ? 'fail' : 'match',
      reason: riEmpty ? 'parse' : '',
      pnu: p.pnu,
      kase: '본번·부번 분리',
      text: `${p.emd} ${riEmpty ? '' : p.ri} ${jibunText(p)}`,
    });
  }
  w(file, iconv.encode(csvText(rows), 'cp949'));
  writeAnswers(file, answers);
}

// ── 06. X·Y 좌표 (xlsx): 실제 필지 내부 점, 좌표계가 시트마다 다름 ─────────
reseed(606);
{
  const file = '06_xy_mixed_crs.xlsx';
  proj4.defs('EPSG:5186', '+proj=tmerc +lat_0=38 +lon_0=127 +k=1 +x_0=200000 +y_0=600000 +ellps=GRS80 +units=m +no_defs');
  proj4.defs(
    'EPSG:5174',
    '+proj=tmerc +lat_0=38 +lon_0=127.0028902777778 +k=1 +x_0=200000 +y_0=500000 +ellps=bessel +units=m +no_defs +towgs84=-115.80,474.99,674.11,1.16,-2.31,-1.63,6.43'
  );
  const answers = [];
  const sheets = [];
  {
    const rows = [['번호', '명칭', '좌표1', '좌표2', '조사일']];
    for (let i = 1; i <= 30; i++) {
      const p = place();
      const swap = chance(0.2);
      rows.push([i, `조사지점-${i}`, swap ? p.lat : p.lon, swap ? p.lon : p.lat, randDate()]);
      answers.push({ row: rows.length, expect: swap ? 'hard' : 'match', reason: swap ? 'xy_swapped' : '', pnu: p.pnu, kase: '경위도_순서섞임 (EPSG:4326)', text: `${p.lon},${p.lat}` });
    }
    sheets.push(['경위도_순서섞임', rows]);
  }
  {
    const rows = [['ID', '시설', 'TM_X', 'TM_Y']];
    for (let i = 1; i <= 25; i++) {
      const p = place();
      const [x, y] = proj4('EPSG:4326', 'EPSG:5186', [p.lon, p.lat]);
      rows.push([`F${String(i).padStart(3, '0')}`, pick(['맨홀', '밸브', '소화전', '계량기']), x.toFixed(3), y.toFixed(3)]);
      answers.push({ row: rows.length, expect: 'match', reason: '', pnu: p.pnu, kase: 'TM_5186 (EPSG:5186)', text: `${x.toFixed(3)},${y.toFixed(3)}` });
    }
    sheets.push(['TM_5186', rows]);
  }
  {
    const rows = [['연번', '구분', 'X좌표(m)', 'Y좌표(m)', '비고']];
    for (let i = 1; i <= 25; i++) {
      const p = place();
      const [x, y] = proj4('EPSG:4326', 'EPSG:5174', [p.lon, p.lat]);
      const fmt = (v) => (chance(0.3) ? v.toLocaleString('en-US', { maximumFractionDigits: 2 }) : chance(0.2) ? `${v.toFixed(1)}m` : v.toFixed(2));
      rows.push([i, pick(['기준점', '경계점', '도근점']), fmt(x), fmt(y), chance(0.1) ? '좌표 재측량 예정' : '']);
      answers.push({ row: rows.length, expect: 'match', reason: '', pnu: p.pnu, kase: '구좌표_5174 (EPSG:5174)', text: `${x.toFixed(2)},${y.toFixed(2)}` });
    }
    sheets.push(['구좌표_5174', rows]);
  }
  writeXlsx(file, sheets);
  writeAnswers(file, answers);
}

// ── 07~09. 한 셀에 필지 여러 개 ──────────────────────────────────
// 정답 파일에 pnus 열(행의 모든 필지, «;» 구분, 첫 번째가 대표 필지)을 더 쓴다.
// expect: multi = 모든 필지가 나뉘어 매칭되어야 함 · match = 한 필지(대조군) · partial = 일부 필지는 없는 지번
/** 같은 리의 서로 다른 실제 필지 n개 (p 포함). 모자라면 있는 만큼 */
function siblingsOf(p, n) {
  const pool = PARCELS.filter((q) => q.emd === p.emd && q.ri === p.ri && q.pnu !== p.pnu);
  const out = [p];
  const used = new Set([p.pnu]);
  while (out.length < n && pool.length > 0) {
    const q = pool.splice(Math.floor(rnd() * pool.length), 1)[0];
    if (!used.has(q.pnu)) {
      used.add(q.pnu);
      out.push(q);
    }
  }
  return out;
}
/** 같은 읍면의 다른 리 필지 */
function otherRiSameEmd(p) {
  const pool = PARCELS.filter((q) => q.emd === p.emd && q.ri !== p.ri);
  return pool.length ? pick(pool) : place((q) => q.pnu !== p.pnu);
}
/** 이 지역에 없을 지번 (본번 9000 이상) */
const missingJibun = () => `${int(9100, 9899)}-${int(50, 99)}`;
function writeAnswersMulti(file, answers) {
  const rows = [['row', 'expect', 'reason', 'pnu', 'pnus', 'case', 'address']];
  for (const a of answers) rows.push([a.row, a.expect, a.reason, a.pnus[0] ?? '', a.pnus.join(';'), a.kase, a.text]);
  fs.writeFileSync(path.join(ANS, `${file}.answers.csv`), bomUtf8(csvText(rows)));
}
/**
 * 한 칸에 필지 여러 개를 적은 주소 + 기대 필지 목록.
 * @returns {{ text: string, pnus: string[], expect: 'multi'|'match'|'partial', reason: string, kase: string }}
 */
function multiParcelAddress() {
  const sido = pick(SIDO_FORMS);
  const sgg = pick(SGG_FORMS);
  const head = [sido, sgg].filter(Boolean).join(' ');
  const multi = (kase, ps, text) => ({ text, pnus: ps.map((x) => x.pnu), expect: ps.length > 1 ? 'multi' : 'match', reason: '', kase });
  const cases = [
    () => {
      const ps = siblingsOf(place(), int(2, 4));
      return multi('같은 리 · 쉼표', ps, `${head} ${ps[0].emd} ${ps[0].ri} ${ps.map(jibunText).join(', ')}`.trim());
    },
    () => {
      const ps = siblingsOf(place(), 2);
      return multi('같은 리 · 및', ps, `${head} ${ps[0].emd} ${ps[0].ri} ${ps.map(jibunText).join(' 및 ')}`.trim());
    },
    () => {
      const ps = siblingsOf(place(), int(2, 3));
      return multi('같은 리 · 슬래시', ps, `${ps[0].emd} ${ps[0].ri} ${ps.map(jibunText).join(' / ')}`);
    },
    () => {
      const ps = siblingsOf(place(), int(2, 3));
      return multi('같은 리 · 가운뎃점', ps, `${ps[0].emd} ${ps[0].ri} ${ps.map(jibunText).join('·')}`);
    },
    () => {
      const ps = siblingsOf(place(), 2);
      return multi('같은 리 · 줄바꿈', ps, `${ps[0].emd} ${ps[0].ri} ${jibunText(ps[0])}\n${jibunText(ps[1] ?? ps[0])}`);
    },
    () => {
      const ps = siblingsOf(place(), int(2, 3));
      return multi('같은 리 · 세미콜론', ps, `${ps[0].emd} ${ps[0].ri} ${ps.map(jibunText).join('; ')}`);
    },
    () => {
      const ps = siblingsOf(place(), 2);
      return multi('같은 리 · 전각 쉼표', ps, `${ps[0].emd} ${ps[0].ri} ${ps.map(jibunText).join('，')}`);
    },
    () => {
      const ps = siblingsOf(place((q) => !q.san), 2);
      return multi('번지 반복', ps, `${ps[0].emd} ${ps[0].ri} ${ps.map((x) => `${jibunText(x)}번지`).join(' ')}`);
    },
    () => {
      const ps = siblingsOf(place(), 2);
      return multi('쉼표 + 일원', ps, `${ps[0].emd} ${ps[0].ri} ${ps.map(jibunText).join(', ')}번지 일원`);
    },
    () => {
      const p = place((q) => !q.san);
      const sanPool = PARCELS.filter((q) => q.emd === p.emd && q.ri === p.ri && q.san);
      const ps = sanPool.length ? [p, pick(sanPool)] : [p];
      return multi('일반 + 산 섞임', ps, `${p.emd} ${p.ri} ${ps.map(jibunText).join(', ')}`);
    },
    () => {
      const p = place();
      const q = otherRiSameEmd(p);
      return multi('같은 읍면 · 다른 리', [p, q], `${p.emd} ${p.ri} ${jibunText(p)}, ${q.ri} ${jibunText(q)}`);
    },
    () => {
      const p = place();
      const q = place((x) => x.emd !== p.emd);
      return multi('다른 읍면', [p, q], `${head} ${p.emd} ${p.ri} ${jibunText(p)}, ${q.emd} ${q.ri} ${jibunText(q)}`.trim());
    },
    () => {
      const p = place();
      const q = place((x) => x.emd !== p.emd);
      return multi('번지 뒤 읍면 다시 시작', [p, q], `${p.emd} ${p.ri} ${jibunText(p)}번지 ${q.emd} ${q.ri} ${jibunText(q)}번지`);
    },
    () => {
      const ps = siblingsOf(place(), 2);
      return multi('주소 전체 반복', ps, ps.map((x) => `경상북도 의성군 ${x.emd} ${x.ri} ${jibunText(x)}`).join(', '));
    },
    () => {
      const ps = siblingsOf(place(), 2);
      return multi('지목 붙은 나열', ps, `${ps[0].emd} ${ps[0].ri} ${ps.map((x) => `${jibunText(x)} ${pick(JIMOK)}`).join(', ')}`);
    },
    () => {
      // 둘째 필지는 없는 지번 — 첫 필지만 찾아야 하고, 다른 필지로 바꿔 넣으면 안 된다
      const p = place();
      return { text: `${p.emd} ${p.ri} ${jibunText(p)}, ${missingJibun()}`, pnus: [p.pnu, ''], expect: 'partial', reason: 'no_parcel', kase: '일부 필지 없음(둘째)' };
    },
    () => {
      // 첫 필지가 없는 지번 — 대표 필지를 못 찾는 경우
      const p = place();
      return { text: `${p.emd} ${p.ri} ${missingJibun()}, ${jibunText(p)}`, pnus: ['', p.pnu], expect: 'partial', reason: 'no_parcel', kase: '일부 필지 없음(첫째)' };
    },
    () => {
      const p = place();
      return multi('외 N필지 (대조군: 한 필지)', [p], `${p.emd} ${p.ri} ${jibunText(p)} 외 ${int(2, 5)}필지`);
    },
    () => {
      const p = place();
      return multi('한 필지 (대조군)', [p], `${head} ${p.emd} ${p.ri} ${jibunText(p)}`.trim());
    },
  ];
  return pick(cases)();
}

// ── 07. 한 칸에 여러 필지 (xlsx), 80건 ───────────────────────────
reseed(707);
{
  const file = '07_addr_multi_parcel.xlsx';
  const rows = [['연번', '사업명', '소재지', '면적(㎡)', '비고']];
  const answers = [];
  for (let i = 1; i <= 80; i++) {
    const a = multiParcelAddress();
    rows.push([i, `${pick(['배수로', '농로', '용수로', '제방'])} 정비 ${i}`, a.text, Number((rnd() * 3000 + 10).toFixed(1)), chance(0.1) ? '현장 확인' : '']);
    answers.push({ ...a, row: rows.length });
  }
  writeXlsx(file, [['사업지', rows]]);
  writeAnswersMulti(file, answers);
}

// ── 08. 소재지 + 지번 열 (CSV, CP949): 지번 칸에 여러 필지, 60건 ─────
reseed(808);
{
  const file = '08_addr_multi_jibun_col_cp949.csv';
  const rows = [['번호', '소재지', '지번', '용도', '등록일']];
  const answers = [];
  const seps = [', ', ',', ' 및 ', ' / ', '·'];
  for (let i = 1; i <= 60; i++) {
    const p = place();
    const roll = rnd();
    let ps;
    let jibun;
    let kase;
    let expect = 'multi';
    let reason = '';
    if (roll < 0.15) {
      ps = [p];
      jibun = jibunText(p);
      kase = '한 필지 (대조군)';
      expect = 'match';
    } else if (roll < 0.25) {
      ps = [p];
      jibun = `${jibunText(p)}, ${missingJibun()}`;
      kase = '일부 필지 없음(둘째)';
      expect = 'partial';
      reason = 'no_parcel';
    } else {
      ps = siblingsOf(p, int(2, 4));
      const sep = pick(seps);
      jibun = ps.map(jibunText).join(sep);
      kase = `지번 칸 나열 «${sep.trim() || '공백'}»`;
    }
    const pnus = kase.startsWith('일부') ? [p.pnu, ''] : ps.map((x) => x.pnu);
    rows.push([i, `${pick(['경상북도 의성군 ', '의성군 ', ''])}${p.emd} ${p.ri}`, jibun, pick(['농업용', '공공용', '주거용']), randDate()]);
    answers.push({ row: rows.length, text: `${p.emd} ${p.ri} | ${jibun}`, pnus, expect: ps.length > 1 || expect !== 'multi' ? expect : 'match', reason, kase });
  }
  w(file, iconv.encode(csvText(rows), 'cp949'));
  writeAnswersMulti(file, answers);
}

// ── 09. 열 구분 주소 (xlsx): 지번 열에 여러 필지, 50건 ───────────────
reseed(909);
{
  const file = '09_addr_split_multi_jibun.xlsx';
  const rows = [['연번', '시군', '읍면동', '리', '지번', '비고']];
  const answers = [];
  for (let i = 1; i <= 50; i++) {
    const p = place();
    const one = chance(0.2);
    const ps = one ? [p] : siblingsOf(p, int(2, 3));
    const sep = pick([', ', ',', ' 및 ', '·']);
    const jibun = ps.map(jibunText).join(sep);
    rows.push([i, '의성군', p.emd, p.ri, jibun, '']);
    answers.push({
      row: rows.length,
      text: `의성군 | ${p.emd} | ${p.ri} | ${jibun}`,
      pnus: ps.map((x) => x.pnu),
      expect: ps.length > 1 ? 'multi' : 'match',
      reason: '',
      kase: ps.length > 1 ? `지번 열 나열 «${sep.trim()}»` : '한 필지 (대조군)',
    });
  }
  writeXlsx(file, [['Sheet1', rows]]);
  writeAnswersMulti(file, answers);
}

console.log('done');
