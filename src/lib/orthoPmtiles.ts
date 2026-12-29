/**
 * 정사/자체항공 — tiles_jpg/{id}.pmtiles
 * XYZ 폴더(tiles_jpg/{id}/z/x/y.jpg)가 없을 때 2dtiles API·목록·export 폴백용.
 * 정책: XYZ 우선, 없으면 PMTiles.
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { resolveGgnrDataDir } from '@/lib/turbopackFsPath';

const PMTILES_RE = /\.pmtiles$/i;
const SAFE_ID_RE = /^[a-zA-Z0-9_-]+$/;

export type OrthoTilesSource =
  | { kind: 'xyz'; id: string; absDir: string }
  | { kind: 'pmtiles'; id: string; absFile: string };

export function tilesJpgRoot(): string {
  return path.normalize(path.join(resolveGgnrDataDir(), 'tiles_jpg'));
}

/** `tiles_jpg/{id}.pmtiles` (대소문자 확장자 허용) */
export function orthoPmtilesPath(tileSetId: string): string {
  return path.normalize(path.join(tilesJpgRoot(), `${tileSetId}.pmtiles`));
}

export async function orthoPmtilesExists(tileSetId: string): Promise<string | null> {
  const primary = orthoPmtilesPath(tileSetId);
  try {
    const st = await fs.stat(primary);
    if (st.isFile() && st.size > 0) return primary;
  } catch {
    /* try case variants below */
  }
  try {
    const root = tilesJpgRoot();
    const ents = await fs.readdir(root, { withFileTypes: true });
    const hit = ents.find(
      (e) =>
        e.isFile() &&
        e.name.replace(PMTILES_RE, '').toLowerCase() === tileSetId.toLowerCase() &&
        PMTILES_RE.test(e.name)
    );
    if (hit) return path.join(root, hit.name);
  } catch {
    /* none */
  }
  return null;
}

/** tiles_jpg 루트의 *.pmtiles stem 목록 (디렉터리 XYZ와 별개) */
export async function listOrthoPmtilesIds(): Promise<string[]> {
  try {
    const ents = await fs.readdir(tilesJpgRoot(), { withFileTypes: true });
    return ents
      .filter((e) => e.isFile() && PMTILES_RE.test(e.name))
      .map((e) => e.name.replace(PMTILES_RE, ''))
      .filter((id) => SAFE_ID_RE.test(id))
      .sort((a, b) => a.localeCompare(b));
  } catch {
    return [];
  }
}

async function dirHasZoomFolders(dirAbs: string): Promise<boolean> {
  try {
    const names = await fs.readdir(dirAbs);
    return names.some((n) => /^\d+$/.test(n));
  } catch {
    return false;
  }
}

/**
 * XYZ 타일 루트 우선, 없으면 `{id}.pmtiles`.
 * 중첩 하위 폴더(tiles_jpg/{id}/{kid}/z/…)도 XYZ로 인정.
 */
export async function resolveOrthoTilesSource(idRaw: string): Promise<OrthoTilesSource | null> {
  const id = String(idRaw ?? '').trim();
  if (!SAFE_ID_RE.test(id)) return null;
  const root = tilesJpgRoot();
  const direct = path.join(root, id);
  if (await dirHasZoomFolders(direct)) {
    return { kind: 'xyz', id, absDir: direct };
  }
  try {
    const subs = await fs.readdir(direct, { withFileTypes: true });
    const kids = subs
      .filter((s) => s.isDirectory() && SAFE_ID_RE.test(s.name))
      .map((s) => s.name)
      .sort((a, b) => a.localeCompare(b));
    for (const kid of kids) {
      const p = path.join(direct, kid);
      if (await dirHasZoomFolders(p)) {
        return { kind: 'xyz', id, absDir: p };
      }
    }
  } catch {
    /* no nested */
  }
  const pm = await orthoPmtilesExists(id);
  if (pm) return { kind: 'pmtiles', id, absFile: pm };
  return null;
}

/** XYZ 폴더·동명 `.pmtiles` 둘 다 제거 (삭제 시 고아 파일 방지) */
export async function removeOrthoTilesArtifacts(idRaw: string): Promise<void> {
  const id = String(idRaw ?? '').trim();
  if (!SAFE_ID_RE.test(id)) return;
  const root = tilesJpgRoot();
  await fs.rm(path.join(root, id), { recursive: true, force: true }).catch(() => undefined);
  const pm = await orthoPmtilesExists(id);
  if (pm) await fs.rm(pm, { force: true }).catch(() => undefined);
}
