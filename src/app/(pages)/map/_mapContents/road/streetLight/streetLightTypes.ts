export type StreetLightListItem = {
  key: string;
  id: string;
  location: string;
  manageNo: string;
  lon: number | null;
  lat: number | null;
};

export type StreetLightDetail = {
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
