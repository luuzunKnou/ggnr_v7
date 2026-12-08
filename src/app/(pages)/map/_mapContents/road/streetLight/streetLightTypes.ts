export type StreetLightSource = 'supply' | 'public';
export type StreetLightSourceFilter = 'all' | 'supply' | 'public';

export type StreetLightListItem = {
  key: string;
  source: StreetLightSource;
  sourceLabel: string;
  id: string;
  location: string;
  manageNo: string;
  lon: number | null;
  lat: number | null;
};

export type StreetLightSupplyDetail = {
  source: 'supply';
  id: string;
  manageNo: string;
  fcltType: string;
  hangdong: string;
  roadLine: string;
  detailArea: string;
  addr: string;
  panelBox: string;
  branchNo: string;
  lampSeq: string;
  fixtureType: string;
  fixtureVendor: string;
  lampType: string;
  lampWatt: string;
  lampQty: string;
  fixtureInstallYmd: string;
  warrantyYmd: string;
  poleType: string;
  poleShape: string;
  poleHeightM: string;
  installYmd: string;
  removeYmd: string;
  memo: string;
  lon: number | null;
  lat: number | null;
};

export type StreetLightPublicDetail = {
  source: 'public';
  id: string;
  manageNo: string;
  fcltCd: string;
  fcltType: string;
  addr: string;
  roadNmAddr: string;
  stdgCtpvCd: string;
  stdgSggCd: string;
  stdgEmdCd: string;
  sn: string;
  manager: string;
  dataSource: string;
  lon: number | null;
  lat: number | null;
};

export function parseStreetLightKey(
  key: string | null | undefined
): { source: StreetLightSource; id: string } | null {
  const s = String(key ?? '').trim();
  const m = /^(supply|public):(.+)$/.exec(s);
  if (!m) return null;
  const source = m[1] as StreetLightSource;
  const id = String(m[2] ?? '').trim();
  if (!id) return null;
  return { source, id };
}
