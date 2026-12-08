/**
 * QC for root 00_*.bat + starter-generated bats.
 * - static danger patterns
 * - real emit of ggnr_start / 00_ggnr_build_project via write labels
 * - sanitized parse run (look for 구문 오류 / unexpected)
 * - live call: 00_geoserver_port_helpers.bat resolve
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TMP = path.join(ROOT, '.tmp', 'bat-qc');
fs.mkdirSync(TMP, { recursive: true });

const BATS = [
  '00_make_ggnr_starter.bat',
  '00_nssm_install_ggnr.bat',
  '00_open_ggnr_logs.bat',
  '00_remove_ggnr.bat',
  '00_geoserver_port_helpers.bat',
].map((f) => path.join(ROOT, f));

const results = [];
function pass(name, detail) {
  results.push({ ok: true, name, detail });
  console.log(`PASS  ${name}${detail ? ` — ${detail}` : ''}`);
}
function fail(name, detail) {
  results.push({ ok: false, name, detail });
  console.error(`FAIL  ${name} — ${detail}`);
}

function read(p) {
  return fs.readFileSync(p, 'utf8');
}

/** if exist "path\"  — trailing \\ before closing " */
function findTrailingBackslashExist(text, file) {
  const hits = [];
  const re = /if\s+(?:not\s+)?exist\s+"([^"]*\\)"/gi;
  let m;
  while ((m = re.exec(text))) {
    const inner = m[1];
    // allow "%VAR:~-1%"=="\" style only outside exist — already filtered by exist
    hits.push({ file, match: m[0], index: m.index });
  }
  return hits;
}

function findNpxTsx(text, file) {
  const hits = [];
  const re = /\bnpx\s+tsx\b/gi;
  let m;
  while ((m = re.exec(text))) hits.push({ file, match: m[0], index: m.index });
  return hits;
}

/**
 * :: with ")" while a real CMD block is open can close the block early.
 * Skip echo/rem/:: lines (generator bodies use echo …^( ).
 */
function findDangerousColonCommentsInBlocks(text, file) {
  const hits = [];
  let depth = 0;
  const lines = text.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i].trim();
    if (depth > 0 && trimmed.startsWith('::') && /\)/.test(trimmed)) {
      hits.push({ file, line: i + 1, text: trimmed.slice(0, 120) });
    }
    if (
      trimmed.startsWith('::') ||
      /^rem(\s|$)/i.test(trimmed) ||
      /^echo(\s|\.|$)/i.test(trimmed)
    ) {
      continue;
    }
    // ) else … (  / ) else if … ( — close+open, depth unchanged
    if (/^\)\s*else\b.*\(\s*$/i.test(trimmed)) continue;
    if (/\(\s*$/.test(trimmed)) depth++;
    else if (trimmed === ')' || /^\)/.test(trimmed)) depth = Math.max(0, depth - 1);
  }
  return hits;
}

/** Run a .bat (argv path, no nested quoting). Optional args after the bat. */
function runBat(batPath, batArgs = [], opts = {}) {
  return spawnSync('cmd.exe', ['/d', '/c', batPath, ...batArgs], {
    encoding: 'utf8',
    cwd: opts.cwd || ROOT,
    env: { ...process.env, ...(opts.env || {}) },
    timeout: opts.timeout ?? 60_000,
  });
}

function sanitizeForParse(src) {
  return (
    src
      .replace(/^\s*call\s+/gim, 'rem call ')
      .replace(/^\s*start\s+/gim, 'rem start ')
      .replace(/^\s*cd(\s|\/)/gim, 'rem cd ')
      .replace(/^\s*pushd\s+/gim, 'rem pushd ')
      .replace(/^\s*popd\s*$/gim, 'rem popd')
      .replace(/^\s*pause\b.*/gim, 'rem pause')
      .replace(/^\s*timeout\s+/gim, 'rem timeout ')
      .replace(/^\s*nssm\b.*/gim, 'rem nssm')
      .replace(/^\s*"[^"]*nssm\.exe".*/gim, 'rem nssm-exe')
      .replace(/^\s*taskkill\s+/gim, 'rem taskkill ')
      .replace(/^\s*net\s+session.*/gim, 'rem net-session')
      .replace(/^\s*powershell\b.*/gim, 'rem powershell')
      .replace(/^\s*npm\s+/gim, 'rem npm ')
      .replace(/^\s*node\s+/gim, 'rem node ')
      .replace(/^\s*cmd\s+\/k.*/gim, 'rem cmd-k')
      // keep structure; force early success paths that would hang on set /p
      .replace(/^\s*set\s+\/p\s+.*/gim, 'rem set-p')
  );
}

function parseBat(filePath, label) {
  const raw = read(filePath);
  const safe = path.join(TMP, `parse_${label}.bat`);
  fs.writeFileSync(
    safe,
    `@echo off\r\nsetlocal EnableExtensions EnableDelayedExpansion\r\nset "GGNR_STARTER_NO_PAUSE=1"\r\nset "GGNR_NSSM_FROM_STARTER=1"\r\nset "GGNR_START_NO_PAUSE=1"\r\nset "PAUSE_ON_FAIL=0"\r\nset "KEEP_OPEN=0"\r\n${sanitizeForParse(raw)}\r\necho PARSE_OK_${label}\r\n`,
    'utf8'
  );
  const r = runBat(safe, [], { cwd: TMP, timeout: 20_000 });
  const out = `${r.stdout || ''}\n${r.stderr || ''}`;
  const hardSyntax = /구문 오류입니다|was unexpected at this time/i.test(out);
  if (hardSyntax) {
    fail(`parse:${label}`, out.replace(/\r/g, '').trim().slice(0, 500));
    return false;
  }
  pass(`parse:${label}`, `status=${r.status} (no syntax error)`);
  return true;
}

// --- 1) static on all bats ---
for (const bat of BATS) {
  if (!fs.existsSync(bat)) {
    fail(`exists:${path.basename(bat)}`, 'missing');
    continue;
  }
  pass(`exists:${path.basename(bat)}`);
  const text = read(bat);
  const trail = findTrailingBackslashExist(text, bat);
  if (trail.length) {
    fail(
      `static:trailing-exist:${path.basename(bat)}`,
      trail.map((h) => h.match).join(' | ')
    );
  } else {
    pass(`static:trailing-exist:${path.basename(bat)}`);
  }
  const npx = findNpxTsx(text, bat);
  if (npx.length && path.basename(bat) === '00_make_ggnr_starter.bat') {
    fail(`static:npx-tsx:${path.basename(bat)}`, npx.map((h) => h.match).join(' | '));
  } else if (npx.length) {
    fail(`static:npx-tsx:${path.basename(bat)}`, npx.map((h) => h.match).join(' | '));
  } else {
    pass(`static:npx-tsx:${path.basename(bat)}`);
  }
  const colon = findDangerousColonCommentsInBlocks(text, bat);
  if (colon.length) {
    fail(
      `static:colon-in-block:${path.basename(bat)}`,
      colon.map((h) => `L${h.line} ${h.text}`).join(' | ')
    );
  } else {
    pass(`static:colon-in-block:${path.basename(bat)}`);
  }
}

// --- 2) real write emit via harness ---
const starterPath = path.join(ROOT, '00_make_ggnr_starter.bat');
const starter = read(starterPath);
const writeLabel = starter.match(/(?:^|\r?\n)(:write_ggnr_start\b)/);
const npmSyncLabel = starter.match(/(?:^|\r?\n)(:run_npm_sync\b)/);
const writeStart = writeLabel ? starter.indexOf(writeLabel[1], writeLabel.index) : -1;
const writeEnd = npmSyncLabel ? starter.indexOf(npmSyncLabel[1], npmSyncLabel.index) : -1;
if (writeStart < 0 || writeEnd < 0) {
  fail('emit:harness', 'could not locate write labels');
} else {
  const writeChunk = starter.slice(writeStart, writeEnd);
  const outStart = path.join(TMP, 'emitted_ggnr_start.bat');
  const outBuild = path.join(TMP, 'emitted_ggnr_build.bat');
  const harness = path.join(TMP, 'harness_write.bat');
  // Resolve node dir for PATH line in generated bat
  const whereNode = spawnSync('where.exe', ['node'], { encoding: 'utf8' });
  const nodeExe = (whereNode.stdout || '').split(/\r?\n/).map((s) => s.trim()).find(Boolean) || process.execPath;
  const nodeDir = path.dirname(nodeExe);
  fs.writeFileSync(
    harness,
    `@echo off
setlocal EnableExtensions EnableDelayedExpansion
chcp 65001 >nul
set "ROOT=${ROOT}"
set "OUT=${outStart}"
set "BUILD_OUT=${outBuild}"
set "PROJECT_NAME=ggnr_sy"
set "ENV_NAME=demo"
set "APP_PORT=80"
set "NODE_DIR=${nodeDir}"
call :write_ggnr_start
if errorlevel 1 (
  echo HARNESS_FAIL write_ggnr_start
  exit /b 1
)
call :write_ggnr_build_project
if errorlevel 1 (
  echo HARNESS_FAIL write_ggnr_build_project
  exit /b 1
)
if not exist "%OUT%" (
  echo HARNESS_FAIL missing OUT
  exit /b 1
)
if not exist "%BUILD_OUT%" (
  echo HARNESS_FAIL missing BUILD_OUT
  exit /b 1
)
echo HARNESS_WRITE_OK
exit /b 0

${writeChunk}
`,
    'utf8'
  );
  const hr = runBat(harness, [], { cwd: TMP, timeout: 15_000 });
  const hout = `${hr.stdout || ''}\n${hr.stderr || ''}`;
  if (!hout.includes('HARNESS_WRITE_OK')) {
    fail('emit:harness', hout.replace(/\r/g, '').trim().slice(0, 800));
  } else {
    pass('emit:harness', 'wrote start+build bats');
    const startTxt = read(outStart);
    const buildTxt = read(outBuild);
    if (/if\s+exist\s+"\.next\\"/i.test(startTxt)) fail('emit:start-trailing', 'still has .next\\"');
    else pass('emit:start-trailing');
    if (/npx\s+tsx/i.test(startTxt + buildTxt)) fail('emit:npx', 'generated still uses npx tsx');
    else pass('emit:npx');
    if (!/node_modules\\tsx\\dist\\cli\.mjs/i.test(startTxt)) fail('emit:start-tsx', 'missing local tsx');
    else pass('emit:start-tsx');
    if (!/node_modules\\tsx\\dist\\cli\.mjs/i.test(buildTxt)) fail('emit:build-tsx', 'missing local tsx');
    else pass('emit:build-tsx');
    if (!/if exist "\.next\\\."/i.test(startTxt)) fail('emit:start-nextdir', 'missing .next\\.');
    else pass('emit:start-nextdir');
    parseBat(outStart, 'emitted_start');
    parseBat(outBuild, 'emitted_build');
  }
}

// --- 3) sanitized parse all source bats ---
for (const bat of BATS) {
  if (!fs.existsSync(bat)) continue;
  parseBat(bat, path.basename(bat).replace(/\.bat$/i, ''));
}

// --- 4) live safe calls ---
{
  const helper = path.join(ROOT, '00_geoserver_port_helpers.bat');
  const r = runBat(helper, ['resolve'], { timeout: 30_000 });
  const out = `${r.stdout || ''}${r.stderr || ''}`.trim();
  const last = out.split(/\r?\n/).filter(Boolean).pop() || '';
  // resolve exits 0 and may print port via echo in some call sites; empty stdout is OK
  if (r.status === 0 && !/구문 오류입니다|was unexpected at this time/i.test(out)) {
    pass('live:geoserver-resolve', last ? `port=${last}` : 'status=0');
  } else {
    fail('live:geoserver-resolve', `status=${r.status} ${out.slice(0, 300)}`);
  }
}

{
  const helper = path.join(ROOT, '00_geoserver_port_helpers.bat');
  const r = runBat(helper, [], { timeout: 10_000 });
  const out = `${r.stdout || ''}\n${r.stderr || ''}`;
  if (/구문 오류입니다|was unexpected at this time/i.test(out)) {
    fail('live:geoserver-noarg', out.slice(0, 300));
  } else {
    pass('live:geoserver-noarg', `status=${r.status} (expect non-zero)`);
  }
}

const failed = results.filter((r) => !r.ok);
console.log('\n--- summary ---');
console.log(`pass=${results.length - failed.length} fail=${failed.length}`);
if (failed.length) {
  console.log(failed.map((f) => ` - ${f.name}: ${f.detail}`).join('\n'));
  process.exit(1);
}
process.exit(0);
