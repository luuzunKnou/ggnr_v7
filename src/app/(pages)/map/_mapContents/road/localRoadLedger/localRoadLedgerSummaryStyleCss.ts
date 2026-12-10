/**
 * 영덕 로컬 도로대장 총괄(p_mroad) GeoServer CSS.
 * 기존 도로대장(a0020000)과 동일: 이중선 + 시점(삼각)·종점(원) + 도로등급(r_type) 색.
 * 라벨: 통과지(impopass, 도로명 대용) + 노선-구간 — 목록 표시명과 동일 취지.
 */
export const LOCAL_ROAD_LEDGER_SUMMARY_STYLE_CSS = `/* 로컬 도로대장(p_mroad): 라인 이중선 + 시점(화살표)·종점(원) — a0020000 동일 관례 */
* {
  stroke-geometry: [geom];
  stroke: #ffffff, #3d7fa0;
  stroke-width:2, 2;
  stroke-opacity: 0, 1;
  stroke-linecap: butt, butt;
  stroke-linejoin: round, round;

  mark-geometry: [startPoint(geom)], [endPoint(geom)];
  mark: symbol(triangle), symbol(circle);
  mark-rotation: [startAngle(geom) - 90], 0;
  mark-size: 14, 9;

  :nth-mark(1) {
    fill: #3d7fa0;
  };

  :nth-mark(2) {
    fill: #3d7fa0;
  };
}

[r_type = 1501] {
  stroke: #ffffff, #f44336;
  stroke-width:2, 2;
  stroke-opacity: 0, 1;
  stroke-linecap: butt, butt;
  stroke-linejoin: round, round;
  :nth-mark(1) { fill: #f44336; };
  :nth-mark(2) { fill: #f44336; };
}

[r_type = 1502] {
  stroke: #ffffff, #e91e63;
  stroke-width:2, 2;
  stroke-opacity: 0, 1;
  stroke-linecap: butt, butt;
  stroke-linejoin: round, round;
  :nth-mark(1) { fill: #e91e63; };
  :nth-mark(2) { fill: #e91e63; };
}

[r_type = 1503] {
  stroke: #ffffff, #9c27b0;
  stroke-width:2, 2;
  stroke-opacity: 0, 1;
  stroke-linecap: butt, butt;
  stroke-linejoin: round, round;
  :nth-mark(1) { fill: #9c27b0; };
  :nth-mark(2) { fill: #9c27b0; };
}

[r_type = 1504] {
  stroke: #ffffff, #673ab7;
  stroke-width:2, 2;
  stroke-opacity: 0, 1;
  stroke-linecap: butt, butt;
  stroke-linejoin: round, round;
  :nth-mark(1) { fill: #673ab7; };
  :nth-mark(2) { fill: #673ab7; };
}

[r_type = 1506] {
  stroke: #ffffff, #3f51b5;
  stroke-width:2, 2;
  stroke-opacity: 0, 1;
  stroke-linecap: butt, butt;
  stroke-linejoin: round, round;
  :nth-mark(1) { fill: #3f51b5; };
  :nth-mark(2) { fill: #3f51b5; };
}

[r_type = 1508] {
  stroke: #ffffff, #2196f3;
  stroke-width:2, 2;
  stroke-opacity: 0, 1;
  stroke-linecap: butt, butt;
  stroke-linejoin: round, round;
  :nth-mark(1) { fill: #2196f3; };
  :nth-mark(2) { fill: #2196f3; };
}

[r_type = 1509] {
  stroke: #ffffff, #03a9f4;
  stroke-width:2, 2;
  stroke-opacity: 0, 1;
  stroke-linecap: butt, butt;
  stroke-linejoin: round, round;
  :nth-mark(1) { fill: #03a9f4; };
  :nth-mark(2) { fill: #03a9f4; };
}

[r_type = 1510] {
  stroke: #ffffff, #00BCD4;
  stroke-width:2, 2;
  stroke-opacity: 0, 1;
  stroke-linecap: butt, butt;
  stroke-linejoin: round, round;
  :nth-mark(1) { fill: #00BCD4; };
  :nth-mark(2) { fill: #00BCD4; };
}

[r_type = 1599] {
  stroke: #ffffff, #009688;
  stroke-width:2, 2;
  stroke-opacity: 0, 1;
  stroke-linecap: butt, butt;
  stroke-linejoin: round, round;
  :nth-mark(1) { fill: #009688; };
  :nth-mark(2) { fill: #009688; };
}

[@z >= 11] * {
  /* 통과지 + 노선-구간 (기존 a0020000: 도로명+노선-구간) */
  label: [Concatenate(impopass, parseInt(r_no), '-', parseInt(g_no))];

  font-family: "Nanum Gothic", "Malgun Gothic", "SansSerif";
  font-size: 16;
  font-weight: bold;
  font-fill: #ffffff;

  halo-color: #114E7E;
  halo-radius: 1;
  halo-opacity: 1;
}
`;
