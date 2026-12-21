import path from 'node:path';
import { resolveGgnrDataUncRoot, turbopackOpaquePath } from '@/lib/turbopackFsPath';

/** 3D 타일 목록·서빙용 데이터 루트 출처 */
export type GgnrDataSource = 'local' | 'nas';

export const GGNR_DATA_SOURCES: readonly GgnrDataSource[] = ['local', 'nas'] as const;

export function parseGgnrDataSource(raw: unknown): GgnrDataSource {
  return raw === 'nas' ? 'nas' : 'local';
}

export function isGgnrDataSource(raw: string): raw is GgnrDataSource {
  return raw === 'local' || raw === 'nas';
}

/** GGNR_DATA_DIR 에서 드라이브/UNC 이후 꼬리 (`\ggnr_data_dir\proj` → `ggnr_data_dir\proj`) */
function ggnrDataDirTail(): string {
  const key = ['GGNR', 'DATA', 'DIR'].join('_');
  const raw = (process.env[key] ?? '').trim();
  if (!raw) return 'ggnr_data_dir';
  const normalized = path.normalize(raw);
  const unc = /^\\\\[^\\]+\\[^\\]+[\\/]?(.*)$/.exec(normalized);
  if (unc) return (unc[1] ?? '').replace(/^[\\/]+/, '') || 'ggnr_data_dir';
  const drive = /^[a-zA-Z]:[\\/]?(.*)$/.exec(normalized);
  if (drive) return (drive[1] ?? '').replace(/^[\\/]+/, '') || 'ggnr_data_dir';
  return normalized.replace(/^[\\/]+/, '') || 'ggnr_data_dir';
}

/**
 * local = 항상 D:\ + GGNR_DATA_DIR 꼬리 (G→UNC 치환 없음, 로컬 SSD)
 * nas   = GGNR_DATA_UNC_ROOT + 꼬리 (미설정 시 local 과 동일)
 */
export function resolveGgnrDataDirBySource(source: GgnrDataSource): string {
  const tail = ggnrDataDirTail().replace(/\//g, '\\');
  if (source === 'nas') {
    const uncRoot = resolveGgnrDataUncRoot();
    if (uncRoot) {
      const root = uncRoot.replace(/[\\/]+$/, '');
      return `${root}\\${tail}`;
    }
  }
  // local: D 드라이브 고정 (env 의 G: 경로·UNC 치환과 무관)
  return `D:\\${tail}`;
}

/** 3D 타일 API용 데이터 루트 */
export function resolve3dTilesDataDir(source: GgnrDataSource): string {
  return turbopackOpaquePath(path.normalize(resolveGgnrDataDirBySource(source)));
}
