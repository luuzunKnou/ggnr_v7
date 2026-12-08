/**
 * 영덕(local) 도로대장 — layer.p_* 테이블·시설 구분 상수.
 * 표준 도로대장(a0020000)과 분리.
 */

/** 노선 총괄 define/WMS 레이어 id */
export const LOCAL_ROAD_LEDGER_SUMMARY_LAYER_ID = "p_mroad";

/** URL opened / ser_eng */
export const LOCAL_ROAD_LEDGER_OPENED_KEY = "localRoadLedger";

export type LocalRoadLedgerFacilityGroupKey =
  | "주요시설"
  | "기하구조"
  | "배수시설"
  | "안전시설"
  | "부대시설"
  | "기타시설";

export const LOCAL_ROAD_LEDGER_FACILITY_GROUPS: readonly LocalRoadLedgerFacilityGroupKey[] = [
  "주요시설",
  "안전시설",
  "부대시설",
  "배수시설",
  "기타시설",
  "기하구조",
] as const;

/** 시설 구분 → 물리 테이블(소문자) */
export const LOCAL_ROAD_LEDGER_FACILITY_LAYERS: Record<
  LocalRoadLedgerFacilityGroupKey,
  readonly string[]
> = {
  주요시설: ["p_bridge", "p_xrail", "p_pathway"],
  기하구조: ["p_xpnt", "p_stopbay", "p_ctsl", "p_rosd"],
  배수시설: ["p_side", "p_box_pipe", "p_dpeq", "p_stone", "p_wall"],
  안전시설: [
    "p_sign",
    "p_signal_lamp",
    "p_stlt",
    "p_speedhump",
    "p_defence",
    "p_impt",
    "p_variable_sign",
    "p_post",
  ],
  부대시설: ["p_sndp", "p_street_tree"],
  기타시설: ["p_yogi", "p_nori", "p_rmsw"],
};

/** 테이블 한글명 (defineLayer fields/tables 와 동일) */
export const LOCAL_ROAD_LEDGER_TABLE_KOR: Record<string, string> = {
  p_mroad: "도로대장",
  p_bridge: "교량",
  p_xrail: "교차시설",
  p_pathway: "통로박스",
  p_xpnt: "도로중심교점",
  p_stopbay: "정차대",
  p_ctsl: "도로절토면",
  p_rosd: "도로외곽",
  p_side: "측구",
  p_box_pipe: "배수암거및배수관",
  p_dpeq: "지하매설물",
  p_stone: "석축",
  p_wall: "옹벽",
  p_sign: "표지판",
  p_signal_lamp: "신호등",
  p_stlt: "가로등",
  p_speedhump: "과속방지턱",
  p_defence: "차량방호안전시설",
  p_impt: "충격흡수시설",
  p_variable_sign: "전광표지",
  p_post: "접도구역",
  p_sndp: "방음시설",
  p_street_tree: "가로수",
  p_yogi: "용지",
  p_nori: "낙석방지시설",
  p_rmsw: "제설시설",
};

/** 시설 목록에 우선 노출할 컬럼(없으면 행 키 앞부분 폴백) */
export const LOCAL_ROAD_LEDGER_TABLE_DISPLAY_FIELDS: Record<string, readonly string[]> = {
  p_bridge: ["brdg_name", "sect_st", "sect_ed", "brdg_len", "ed_day"],
  p_xrail: ["x_name", "sect_st", "x_len", "x_type"],
  p_pathway: ["sect_st", "sect_ed"],
  p_xpnt: ["ip_no", "sect_st", "sect_ed"],
  p_stopbay: ["sect_st", "stby_len", "stby_wid"],
  p_ctsl: ["sect_st", "sect_ed", "cspe_len", "slope"],
  p_rosd: ["sect_st", "sect_ed"],
  p_side: ["sect_st", "sect_ed", "side_len", "side_type"],
  p_box_pipe: ["sect_st", "bxpp_len", "dia"],
  p_dpeq: ["sect_st", "sect_ed", "dip_type", "dip_len"],
  p_stone: ["sect_st", "sect_ed", "stne_len"],
  p_wall: ["sect_st", "sect_ed", "wall_len"],
  p_sign: ["sect_st", "sym_type", "ins_day"],
  p_signal_lamp: ["sect_st", "sglm_type", "ins_day"],
  p_stlt: ["sect_st", "sect_ed", "dun_type", "ins_day"],
  p_speedhump: ["sect_st", "len", "wid", "ins_day"],
  p_defence: ["sect_st", "sect_ed", "defn_type", "ins_day"],
  p_impt: ["sect_st", "impact_kin", "ins_day"],
  p_variable_sign: ["sect_st", "dsp_type", "ins_day"],
  p_post: ["sect_st"],
  p_sndp: ["sect_st", "sect_ed", "sndp_type", "ins_day"],
  p_street_tree: ["sect_st", "sect_ed", "sttr_type", "ea"],
  p_yogi: ["sec_adrs", "owner", "jibun"],
  p_nori: ["sect_st"],
  p_rmsw: ["sect_st"],
};

export function getAllLocalRoadLedgerFacilityLayerIds(): string[] {
  const s = new Set<string>();
  for (const layers of Object.values(LOCAL_ROAD_LEDGER_FACILITY_LAYERS)) {
    for (const id of layers) {
      const t = String(id ?? "").trim().toLowerCase();
      if (t) s.add(t);
    }
  }
  return [...s];
}

export function getLocalRoadLedgerTableKor(tableName: string): string {
  const tn = String(tableName ?? "").trim().toLowerCase();
  return LOCAL_ROAD_LEDGER_TABLE_KOR[tn] || tn;
}

export function isLocalRoadLedgerDocGroupActive(
  visible: Set<string>,
  layers: readonly string[]
): boolean {
  if (layers.length === 0) return false;
  return layers.every((id) => {
    const t = id.toLowerCase();
    return visible.has(t) || visible.has(id);
  });
}

export function toggleLocalRoadLedgerDocLayers(
  prev: Set<string>,
  layers: readonly string[]
): Set<string> {
  if (layers.length === 0) return prev;
  const next = new Set(prev);
  const allOn = layers.every((id) => next.has(id.toLowerCase()) || next.has(id));
  if (allOn) {
    layers.forEach((id) => {
      next.delete(id);
      next.delete(id.toLowerCase());
    });
  } else {
    layers.forEach((id) => next.add(id.toLowerCase()));
  }
  return next;
}
