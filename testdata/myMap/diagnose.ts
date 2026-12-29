/**
 * 나의지도 주소 매칭 진단 — 샘플(01~04)을 업로드와 같은 순서로 처리하고 정답(answers/*.answers.csv)과 비교한다.
 *   1) 시트·머리글 추천 → 주소 열(또는 열 구분) 자동 추천  (MyMapCreatePanel 과 같은 함수)
 *   2) 주소 정리 normalizeAddressLocal (GPT 미사용)
 *   3) 서버 매칭 resolveAddressGeom (표준 파서 → 읍면·리 보정)
 * DB 는 읽기 전용 세션으로만 연다.
 *
 * 실행(저장소 루트): npx tsx testdata/myMap/diagnose.ts --project water_us --env dev
 * 결과: testdata/myMap/diagnose_result.txt
 */
import fs from 'fs';
import path from 'path';
import * as XLSX from 'xlsx';
import { loadProjectEnv } from '../../scripts/load-project-env';

const argv = (f: string, d: string) => {
  const i = process.argv.indexOf(f);
  return i < 0 ? d : process.argv[i + 1]!;
};
loadProjectEnv(argv('--project', 'water_us'), argv('--env', 'dev'));
process.env.PGOPTIONS = '-c default_transaction_read_only=on';

const DIR = __dirname;
const out: string[] = [];
const log = (s = '') => out.push(s);

type Answer = {
  row: number;
  expect: 'match' | 'fail' | 'hard' | 'multi' | 'partial';
  reason: string;
  pnu: string;
  /** 07~09: 행의 모든 필지 («;» 구분, 없는 지번은 빈 값) */
  pnus: string[];
  kase: string;
  address: string;
};

function readAnswers(file: string): Map<number, Answer> {
  const text = fs.readFileSync(path.join(DIR, 'answers', `${file}.answers.csv`), 'utf8').replace(/^\uFEFF/, '');
  const wb = XLSX.read(text, { type: 'string', raw: true });
  const rows = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]!]!, { defval: '', raw: false }) as Array<Record<string, string>>;
  const m = new Map<number, Answer>();
  for (const r of rows) {
    m.set(Number(r.row), {
      row: Number(r.row),
      expect: r.expect as Answer['expect'],
      reason: r.reason,
      pnu: r.pnu,
      pnus: r.pnus != null && r.pnus !== '' ? String(r.pnus).split(';') : [r.pnu],
      kase: r.case,
      address: r.address,
    });
  }
  return m;
}

(async () => {
  const { decodeTextAuto, autoPickExcelColumns } = await import(
    '../../src/app/(pages)/map/_mapContents/userDataUpload/userDataUploadParse'
  );
  const { readSheetGrid, pickDefaultSheet, suggestHeader, buildGridTable } = await import(
    '../../src/app/(pages)/map/_mapContents/myMap/myMapSheetParse'
  );
  const { normalizeAddressLocal } = await import('../../src/lib/addressBatchNormalize');
  const { suggestSplitAddressColumns, suggestionToSplitConfig, createSplitAddressBuilder, EMPTY_SPLIT_ADDRESS_CONFIG } = await import(
    '../../src/lib/addressSplitColumns'
  );
  const { resolveAddressGeom, resolveParcelsBatch } = await import('../../src/lib/myMapAddressResolve');
  const { pool } = await import('../../src/database/db');

  const readWorkbook = (file: string): XLSX.WorkBook => {
    const buf = fs.readFileSync(path.join(DIR, file));
    if (!file.endsWith('.csv')) return XLSX.read(buf, { type: 'buffer' });
    const text = decodeTextAuto(new Uint8Array(buf));
    return XLSX.read(text.replace(/^\uFEFF/, ''), { type: 'string', raw: true });
  };

  const totals = { match: 0, matchOk: 0, wrong: 0, matchFail: 0, fail: 0, failOk: 0, hard: 0, hardOk: 0 };
  const failByReason = new Map<string, number>();
  const failByCase = new Map<string, { n: number; fail: number }>();
  const matchFailures: string[] = [];

  for (const file of ['01_addr_single_messy_header4.xlsx', '02_addr_single_cp949.csv', '03_addr_two_columns_utf8bom.csv', '04_addr_split_messy.xlsx', '05_addr_bonbun_bubun_cp949.csv']) {
    const answers = readAnswers(file);
    const wb = readWorkbook(file);
    const sheet = pickDefaultSheet(wb);
    const grid = readSheetGrid(wb, sheet);
    const h = suggestHeader(grid);
    const t = buildGridTable(grid, h.start, h.lines);
    log(`# ${file}`);
    log(`  시트 «${sheet}» · 머리글 ${grid.rowOffset + h.start + 1}행${h.lines > 1 ? ` ~ ${h.lines}행 합침` : ''} · 데이터 ${t.rows.length}행 · 합계 제외 ${t.excludedSummary}`);
    log(`  필드: ${t.columns.join(', ')}`);

    // 주소 열 추천 (패널과 같은 규칙)
    const isSplit = file.startsWith('04') || file.startsWith('05');
    let toText: (r: string[]) => string;
    if (isSplit) {
      const cfg = { ...suggestionToSplitConfig(suggestSplitAddressColumns(t.columns, t.rows)), sidoFixed: '경상북도', sigunguFixed: '의성군' };
      log(`  열 구분 추천: 시도 «${cfg.sidoCol}» 시군 «${cfg.sigunguCol}» 읍면 «${cfg.emdCol}» 리 «${cfg.riCol}» 본번(지번) «${cfg.jibunCol}» 부번 «${cfg.bubunCol}» 산여부 «${cfg.sanCol}» (시도·시군 고정값 경상북도·의성군)`);
      // 산 여부 열의 숫자 코드 해석은 열 전체 값으로 정한다 (패널과 같음)
      const sanIdx = cfg.sanCol ? t.columns.indexOf(cfg.sanCol) : -1;
      const builder = createSplitAddressBuilder(cfg, sanIdx >= 0 ? t.rows.map((r) => String(r[sanIdx] ?? '')) : []);
      if (builder.unknownSanValues.length > 0) log(`  산여부 해석하지 못한 값: ${builder.unknownSanValues.join(', ')}`);
      toText = (r) => {
        const o: Record<string, unknown> = {};
        t.columns.forEach((c, i) => (o[c] = r[i] ?? ''));
        return cfg.jibunCol && String(o[cfg.jibunCol] ?? '').trim() ? builder.build(o) : '';
      };
    } else {
      const pick = autoPickExcelColumns(t.columns, t.rows);
      const addrCol = pick.address >= 0 ? t.columns[pick.address]! : '';
      const jibunCol = t.columns.find((c) => c !== addrCol && /지번|번지/.test(c) && !/도로명/.test(c)) ?? '';
      log(`  주소 열 추천: «${addrCol || '(없음)'}»${jibunCol ? ` + 지번 열 «${jibunCol}»` : ''}`);
      const ai = t.columns.indexOf(addrCol);
      const ji = jibunCol ? t.columns.indexOf(jibunCol) : -1;
      // 패널과 같게: 지번이 다른 열에 있으면 열 구분 (주소 열 = 읍면동 칸, 지번 열 = 지번 칸)
      const builder1 = ji >= 0 ? createSplitAddressBuilder({ ...EMPTY_SPLIT_ADDRESS_CONFIG, emdCol: addrCol, jibunCol }, []) : null;
      toText = (r) => {
        if (builder1) {
          const o: Record<string, unknown> = {};
          t.columns.forEach((c, i) => (o[c] = r[i] ?? ''));
          return builder1.build(o);
        }
        return String(r[ai] ?? '').trim();
      };
    }

    const fileStat = { match: 0, ok: 0 };
    for (let i = 0; i < t.rows.length; i++) {
      const rowNo = t.rowNos[i]!;
      const ans = answers.get(rowNo);
      if (!ans) continue;
      const text = toText(t.rows[i]!);
      const cands = normalizeAddressLocal(text);
      const res = await resolveAddressGeom(cands);
      const caseStat = failByCase.get(ans.kase) ?? { n: 0, fail: 0 };
      caseStat.n++;
      if (ans.expect === 'match') {
        totals.match++;
        fileStat.match++;
        if (res.pnu === ans.pnu) {
          totals.matchOk++;
          fileStat.ok++;
        } else {
          caseStat.fail++;
          if (res.pnu) {
            totals.wrong++;
            failByReason.set('다른 필지로 매칭', (failByReason.get('다른 필지로 매칭') ?? 0) + 1);
          } else {
            totals.matchFail++;
            failByReason.set(res.reason ?? '?', (failByReason.get(res.reason ?? '?') ?? 0) + 1);
          }
          matchFailures.push(
            `${file.slice(0, 2)} ${rowNo}행 [${ans.kase}] ${res.pnu ? `다른 필지 ${res.pnu} (정답 ${ans.pnu})` : res.reason}\n      원본: ${JSON.stringify(text)}\n      정리: ${JSON.stringify(cands)}`
          );
        }
      } else if (ans.expect === 'fail') {
        totals.fail++;
        if (!res.pnu) totals.failOk++;
        else {
          // 일부러 실패시킨 행에 필지가 붙으면 오염
          caseStat.fail++;
          matchFailures.push(
            `${file.slice(0, 2)} ${rowNo}행 [${ans.kase}] 실패해야 하는데 필지 ${res.pnu} 에 매칭됨 (기대 사유 ${ans.reason || '-'})\n      원본: ${JSON.stringify(text)}\n      정리: ${JSON.stringify(cands)}`
          );
        }
      } else {
        // 모호한 지번은 추정하지 않고 실패(ambiguous_jibun)로 남겨야 한다. 어떤 필지든 붙으면 오류
        totals.hard++;
        if (!res.pnu && res.reason === 'ambiguous_jibun') totals.hardOk++;
        else {
          caseStat.fail++;
          matchFailures.push(
            `${file.slice(0, 2)} ${rowNo}행 [${ans.kase}] 모호한 지번인데 ${res.pnu ? `필지 ${res.pnu} 에 매칭됨` : `사유 ${res.reason}`}\n      원본: ${JSON.stringify(text)}\n      정리: ${JSON.stringify(cands)}`
          );
        }
      }
      failByCase.set(ans.kase, caseStat);
    }
    log(`  매칭되어야 할 행 ${fileStat.match}건 중 정답 ${fileStat.ok}건 (${fileStat.match ? Math.round((fileStat.ok / fileStat.match) * 100) : 0}%)`);
    log();
  }

  log('# 전체');
  log(`  매칭되어야 할 행 ${totals.match}건 → 정답 ${totals.matchOk}건 (${Math.round((totals.matchOk / Math.max(1, totals.match)) * 100)}%) · 다른 필지 ${totals.wrong}건 · 실패 ${totals.matchFail}건`);
  log(`  일부러 실패하게 만든 행 ${totals.fail}건 → 실패로 처리 ${totals.failOk}건`);
  log(`  부번 구분이 모호한 행(hard) ${totals.hard}건 → «지번 표기가 모호함» 실패 처리 ${totals.hardOk}건`);
  log();
  log('# 매칭되어야 할 행의 실패 사유');
  for (const [r, n] of [...failByReason.entries()].sort((a, b) => b[1] - a[1])) log(`  ${r}: ${n}`);
  log();
  log('# 표기 유형별 (실패 / 전체)');
  for (const [k, v] of [...failByCase.entries()].sort((a, b) => b[1].fail - a[1].fail || a[0].localeCompare(b[0]))) {
    if (v.fail > 0) log(`  ${k}: ${v.fail} / ${v.n}`);
  }
  log();
  log(`# 기대와 다르게 처리된 행 (${matchFailures.length}건)`);
  for (const l of matchFailures) log(`  ${l}`);

  // ── 07~09: 한 셀에 필지 여러 개 ─────────────────────────────
  // (1) 규칙 정리가 필지 수만큼 나누는지 (2) 나눈 주소가 각각 정답 필지인지
  // (3) 지금 저장 방식(행당 처음 찾은 필지 하나)으로 대표 필지가 저장되는지
  log();
  log('# 한 셀 여러 필지 (07~09, GPT 미사용 규칙 정리 기준)');
  const multiIssues: string[] = [];
  const mt = { rows: 0, splitOk: 0, allOk: 0, repOk: 0, repFallback: 0 };
  for (const file of ['07_addr_multi_parcel.xlsx', '08_addr_multi_jibun_col_cp949.csv', '09_addr_split_multi_jibun.xlsx']) {
    if (!fs.existsSync(path.join(DIR, file))) {
      log(`  ${file}: 파일 없음 (generate.cjs 를 먼저 실행)`);
      continue;
    }
    const answers = readAnswers(file);
    const wb = readWorkbook(file);
    const sheet = pickDefaultSheet(wb);
    const grid = readSheetGrid(wb, sheet);
    const h = suggestHeader(grid);
    const t = buildGridTable(grid, h.start, h.lines);
    let toText: (r: string[]) => string;
    if (file.startsWith('09')) {
      const cfg = { ...suggestionToSplitConfig(suggestSplitAddressColumns(t.columns, t.rows)), sidoFixed: '경상북도', sigunguFixed: '의성군' };
      const builder = createSplitAddressBuilder(cfg, []);
      toText = (r) => {
        const o: Record<string, unknown> = {};
        t.columns.forEach((c, i) => (o[c] = r[i] ?? ''));
        return builder.build(o);
      };
      log(`  ${file}: 열 구분 읍면 «${cfg.emdCol}» 리 «${cfg.riCol}» 지번 «${cfg.jibunCol}»`);
    } else {
      const pick = autoPickExcelColumns(t.columns, t.rows);
      const addrCol = pick.address >= 0 ? t.columns[pick.address]! : '';
      const jibunCol = t.columns.find((c) => c !== addrCol && /지번|번지/.test(c) && !/도로명/.test(c)) ?? '';
      const ai = t.columns.indexOf(addrCol);
      const ji = jibunCol ? t.columns.indexOf(jibunCol) : -1;
      toText = (r) => {
        const a = String(r[ai] ?? '').trim();
        const j = ji >= 0 ? String(r[ji] ?? '').trim() : '';
        return j && !a.includes(j) ? `${a} ${j}`.trim() : a;
      };
      log(`  ${file}: 주소 열 «${addrCol}»${jibunCol ? ` + 지번 열 «${jibunCol}»` : ''}`);
    }
    const fs0 = { rows: 0, splitOk: 0, allOk: 0, repOk: 0 };
    for (let i = 0; i < t.rows.length; i++) {
      const rowNo = t.rowNos[i]!;
      const ans = answers.get(rowNo);
      if (!ans) continue;
      const text = toText(t.rows[i]!);
      const cands = normalizeAddressLocal(text);
      // 저장과 같은 방식: 주소 목록의 필지마다 따로 찾는다 (같은 필지가 또 나오면 한 번만)
      const [parcels] = await resolveParcelsBatch([cands]);
      const found = (parcels ?? []).map((r) => r.pnu ?? '');
      const expected = ans.pnus;
      const splitOk = found.length === expected.length;
      const allOk = splitOk && expected.every((p, k) => (p ? found[k] === p : !found[k]));
      // 엉뚱한 필지: 기대 목록에 없는 필지를 찾은 경우 (데이터 오염)
      const wrong = found.filter((p) => p && !expected.includes(p));
      const repOk = wrong.length === 0;
      fs0.rows++;
      if (splitOk) fs0.splitOk++;
      if (allOk) fs0.allOk++;
      if (repOk) fs0.repOk++;
      if (wrong.length > 0) mt.repFallback++;
      if (!allOk || !repOk) {
        multiIssues.push(
          `${file.slice(0, 2)} ${rowNo}행 [${ans.kase}] 필지 ${expected.length}개 기대 → 나눔 ${found.length}개` +
            `${splitOk && !allOk ? ' · 일부 필지 불일치' : ''}${repOk ? '' : ` · 기대에 없는 필지 ${wrong.join(', ')}`}` +
            `\n      원본: ${JSON.stringify(text)}\n      정리: ${JSON.stringify(cands)}\n      찾음: ${JSON.stringify(found)}`
        );
      }
    }
    log(`    ${fs0.rows}행 · 필지 수대로 나눔 ${fs0.splitOk} · 모든 필지 정답 ${fs0.allOk} · 엉뚱한 필지 없음 ${fs0.repOk}`);
    mt.rows += fs0.rows;
    mt.splitOk += fs0.splitOk;
    mt.allOk += fs0.allOk;
    mt.repOk += fs0.repOk;
  }
  log(`  합계 ${mt.rows}행 · 필지 수대로 나눔 ${mt.splitOk} · 모든 필지 정답 ${mt.allOk} · 엉뚱한 필지 없음 ${mt.repOk}`);
  log(`  기대에 없는 필지가 붙은 행 (오염): ${mt.repFallback}`);
  log();
  log(`# 한 셀 여러 필지 — 기대와 다른 행 (${multiIssues.length}건)`);
  for (const l of multiIssues) log(`  ${l}`);

  fs.writeFileSync(path.join(DIR, 'diagnose_result.txt'), out.join('\n'), 'utf8');
  await pool.end().catch(() => {});
  process.exit(0);
})().catch((e) => {
  fs.writeFileSync(path.join(DIR, 'diagnose_result.txt'), out.join('\n') + `\nERR ${e?.stack ?? e}`, 'utf8');
  process.exit(1);
});
