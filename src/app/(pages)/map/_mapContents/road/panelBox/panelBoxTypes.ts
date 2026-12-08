export type PanelBoxListItem = {
  key: string;
  id: string;
  location: string;
  manageNo: string;
  lon: number | null;
  lat: number | null;
};

export type PanelBoxDetail = {
  id: string;
  manageNo: string;
  fcltType: string;
  hangdong: string;
  roadLine: string;
  detailArea: string;
  addr: string;
  boxType: string;
  boxVendor: string;
  ctrlType: string;
  ctrlVendor: string;
  wireBreakerA: string;
  leakBreakerA: string;
  magnetContactor: string;
  surgeProtector: string;
  auxCtrl: string;
  meterNo: string;
  contractKw: string;
  custNo: string;
  openNo: string;
  modemSn: string;
  installVendor: string;
  firstInstallYmd: string;
  removeYmd: string;
  memo: string;
  lon: number | null;
  lat: number | null;
};
