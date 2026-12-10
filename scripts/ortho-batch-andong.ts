/**
 * 안동 정사영상 배치.
 *
 * - 시계열(네트워크): \\192.168.127.14\ftp_안동시\2011~2023 …\{year}
 * - 2025(로컬): F:\20260729안동정사영상(2025) → satellite_2025_5187
 * - 2012만 EPSG:5186, 그 외 기본 5187
 * 결과: E:\안동 정사영상\tiles_jpg\satellite_{year}_{crs}\
 *
 * 사용:
 *   npx tsx scripts/ortho-batch-andong.ts
 *   npx tsx scripts/ortho-batch-andong.ts --dry-run
 *   npx tsx scripts/ortho-batch-andong.ts --year=2012
 *   npx tsx scripts/ortho-batch-andong.ts --year=2012 --force
 *   또는 scripts/ortho-batch-remote.example.bat
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const LOG = '[ortho-batch-andong]';
const projectRoot = path.resolve(__dirname, '..');

const SERIES_ROOT =
  '\\\\192.168.127.14\\ftp_안동시\\2011~2023 시계열 항공영상 (국토지리정보원, 안동시, 25cm)';
/** 연도별 로컬 원본(네트워크 시계열 대신/추가) */
const LOCAL_YEAR_SOURCES: Record<string, string> = {
  '2025': 'F:\\20260729안동정사영상(2025)',
};
const DATA = 'E:\\안동 정사영상';
const WORK = 'E:\\temp\\ortho_work';
/** 기본 CRS. 2012는 TFW 좌표대가 Central Belt(5186) */
const DEFAULT_CRS = '5187';
const YEAR_CRS: Record<string, string> = {
  '2012': '5186',
};
/**
 * 같은 연도 안에서 도엽 묶음별 CRS가 다른 경우 (토큰=EPSG).
 * 2019: 파일명 `25cm_2019_0004_…` 묶음은 중부원점(5186), 나머지 `0003_…` 는 기본 5187.
 * → 서비스가 GGNR_ORTHO_FILE_CRS_OVERRIDE 로 받아 구역별 warp 후 합본
 */
const FILE_CRS_OVERRIDE: Record<string, string> = {
  '2019': '0004=5186',
};

type YearJob = {
  year: string;
  src: string;
  group: string;
  crs: string;
  fileCrsOverride?: string;
};

function crsForYear(year: string): string {
  return YEAR_CRS[year] ?? DEFAULT_CRS;
}

function parseExtra(argv: string[]): { years: string[]; passthrough: string[] } {
  const years: string[] = [];
  const passthrough: string[] = [];
  for (const a of argv) {
    if (a.startsWith('--year=')) {
      const v = a.slice('--year='.length).trim();
      if (/^\d{4}$/.test(v)) years.push(v);
      continue;
    }
    if (a === '--year') continue;
    passthrough.push(a);
  }
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--year') {
      const v = (argv[i + 1] ?? '').trim();
      if (/^\d{4}$/.test(v) && !years.includes(v)) years.push(v);
    }
  }
  return { years, passthrough };
}

function listYearJobs(): YearJob[] {
  const byYear = new Map<string, YearJob>();

  try {
    const entries = fs.readdirSync(SERIES_ROOT, { withFileTypes: true });
    for (const e of entries) {
      if (!e.isDirectory() || !/^\d{4}$/.test(e.name)) continue;
      const crs = crsForYear(e.name);
      byYear.set(e.name, {
        year: e.name,
        src: path.join(SERIES_ROOT, e.name),
        crs,
        group: `satellite_${e.name}_${crs}`,
        fileCrsOverride: FILE_CRS_OVERRIDE[e.name],
      });
    }
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    console.warn(`${LOG} 시계열 루트 접근 실패(로컬 연도만 진행 가능): ${msg}`);
  }

  for (const [year, src] of Object.entries(LOCAL_YEAR_SOURCES)) {
    const crs = crsForYear(year);
    byYear.set(year, {
      year,
      src,
      crs,
      group: `satellite_${year}_${crs}`,
    });
  }

  return [...byYear.values()].sort((a, b) => a.year.localeCompare(b.year));
}

function runYear(job: YearJob, passthrough: string[]): Promise<number> {
  const script = path.join(projectRoot, 'scripts', 'ortho-batch.ts');
  const tsxCli = path.join(projectRoot, 'node_modules', 'tsx', 'dist', 'cli.mjs');
  const args = [
    tsxCli,
    script,
    'ggnr_ad',
    'dev',
    `--group=${job.group}`,
    `--source-dir=${job.src}`,
    `--work-dir=${WORK}`,
    `--data-dir=${DATA}`,
    ...passthrough,
  ];

  console.log(`\n${LOG} ========== ${job.year} → ${job.group} (EPSG:${job.crs}) ==========`);
  console.log(`${LOG} SRC=${job.src}`);

  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, args, {
      cwd: projectRoot,
      stdio: 'inherit',
      env: {
        ...process.env,
        ...(job.fileCrsOverride ? { GGNR_ORTHO_FILE_CRS_OVERRIDE: job.fileCrsOverride } : {}),
      },
      windowsHide: true,
    });
    child.on('error', reject);
    child.on('exit', (code) => resolve(code ?? 1));
  });
}

async function main(): Promise<void> {
  const { years: onlyYears, passthrough } = parseExtra(process.argv.slice(2));
  let jobs = listYearJobs();
  if (onlyYears.length) {
    const want = new Set(onlyYears);
    const missing = onlyYears.filter((y) => !jobs.some((j) => j.year === y));
    if (missing.length) {
      console.warn(`${LOG} 등록된 연도 없음: ${missing.join(', ')}`);
    }
    jobs = jobs.filter((j) => want.has(j.year));
  }

  console.log(`${LOG} SERIES_ROOT=${SERIES_ROOT}`);
  console.log(`${LOG} LOCAL_2025=${LOCAL_YEAR_SOURCES['2025']}`);
  console.log(`${LOG} DATA=${DATA} WORK=${WORK}`);
  console.log(`${LOG} 대상 연도 ${jobs.length}개: ${jobs.map((j) => j.year).join(', ') || '(없음)'}`);

  if (!jobs.length) {
    console.error(`${LOG} 변환할 연도 폴더가 없습니다.`);
    process.exitCode = 1;
    return;
  }

  let ok = 0;
  let fail = 0;
  for (const job of jobs) {
    if (!fs.existsSync(job.src)) {
      fail += 1;
      console.error(`${LOG} FAIL year=${job.year} — 원본 경로 없음: ${job.src}`);
      continue;
    }
    const code = await runYear(job, passthrough);
    if (code === 0) {
      ok += 1;
    } else {
      fail += 1;
      console.error(`${LOG} FAIL year=${job.year} exit=${code} — 다음 연도 계속`);
    }
  }

  console.log(`\n${LOG} 전체 완료: 성공 ${ok} · 실패 ${fail} · 대상 ${jobs.length}`);
  if (fail > 0) process.exitCode = 1;
}

main().catch((e) => {
  console.error(`${LOG} fatal`, e);
  process.exit(1);
});
