/**
 * GEOSERVER_PORT 가 있으면 geoserver start.ini 의 jetty.http.port 를 맞추고
 * process.env.GEOSERVER_URL 도 동일 포트로 맞춘다.
 */
import fs from 'node:fs';
import path from 'node:path';

export type SyncGeoServerPortResult = {
  applied: boolean;
  changed: boolean;
  port?: number;
  message: string;
};

const PORT_LINE = /^jetty\.http\.port=(\d+)\s*$/m;

function applyUrlPort(port: number): void {
  const existing = process.env.GEOSERVER_URL?.trim();
  if (existing) {
    try {
      const u = new URL(existing);
      u.port = String(port);
      process.env.GEOSERVER_URL = u.toString().replace(/\/$/, '');
      return;
    } catch {
      /* fall through */
    }
  }
  process.env.GEOSERVER_URL = `http://127.0.0.1:${port}/geoserver`;
}

export function resolveGeoServerPortFromEnv(): number | null {
  const raw = process.env.GEOSERVER_PORT?.trim();
  if (!raw) return null;
  if (!/^\d+$/.test(raw)) return null;
  const port = Number(raw);
  if (port < 1 || port > 65535) return null;
  return port;
}

export function getGeoServerStartIniPath(projectRoot = process.cwd()): string {
  return path.join(projectRoot, 'geoserver_modules', 'geoserver', 'start.ini');
}

/**
 * env GEOSERVER_PORT → start.ini jetty.http.port (+ GEOSERVER_URL 포트 정렬).
 * 값이 없거나 파일이 없으면 no-op.
 */
export function syncGeoServerPortFromEnv(projectRoot = process.cwd()): SyncGeoServerPortResult {
  const port = resolveGeoServerPortFromEnv();
  if (port == null) {
    return { applied: false, changed: false, message: 'GEOSERVER_PORT 없음 — start.ini 유지' };
  }

  const iniPath = getGeoServerStartIniPath(projectRoot);
  if (!fs.existsSync(iniPath)) {
    applyUrlPort(port);
    return {
      applied: false,
      changed: false,
      port,
      message: `start.ini 없음 (${iniPath}) — GEOSERVER_URL만 ${port}로 맞춤`,
    };
  }

  let content: string;
  try {
    content = fs.readFileSync(iniPath, 'utf8');
  } catch (e) {
    return {
      applied: false,
      changed: false,
      port,
      message: `start.ini 읽기 실패: ${e instanceof Error ? e.message : String(e)}`,
    };
  }

  const match = content.match(PORT_LINE);
  const current = match?.[1];
  if (current === String(port)) {
    applyUrlPort(port);
    return {
      applied: true,
      changed: false,
      port,
      message: `start.ini 이미 jetty.http.port=${port}`,
    };
  }

  let next: string;
  if (match) {
    next = content.replace(PORT_LINE, `jetty.http.port=${port}`);
  } else {
    const nl = content.includes('\r\n') ? '\r\n' : '\n';
    next = `${content.replace(/\s*$/, '')}${nl}jetty.http.port=${port}${nl}`;
  }

  try {
    fs.writeFileSync(iniPath, next, 'utf8');
  } catch (e) {
    return {
      applied: false,
      changed: false,
      port,
      message: `start.ini 쓰기 실패: ${e instanceof Error ? e.message : String(e)}`,
    };
  }

  applyUrlPort(port);
  return {
    applied: true,
    changed: true,
    port,
    message: `start.ini jetty.http.port ${current ?? '(없음)'} → ${port}`,
  };
}
