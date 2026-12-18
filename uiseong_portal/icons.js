(function () {
  const ICO = {
    water: "droplets.svg",
    sewer: "waves.svg",
    work: "clipboard-list.svg",
    map: "land-plot.svg",
    cs: "messages-square.svg",
    network: "waypoints.svg",
    asset: "warehouse.svg",
    waterAsset: "warehouse.svg",
    sewerAsset: "factory.svg",
    gauge: "gauge.svg",
    calendar: "calendar-days.svg",
    search: "search.svg",
    file: "file-text.svg",
    user: "user-round.svg",
    wrench: "wrench.svg",
    hardhat: "hard-hat.svg",
  };

  const LABEL_ICO = {
    상수관리: "water",
    하수관리: "sewer",
    업무관리: "work",
    상수자산: "asset",
    하수자산: "asset",
    상수관망: "water",
    "상수 관망": "water",
    하수관망: "sewer",
    "하수 관망": "sewer",
    공사대장: "work",
    상수공사대장: "work",
    "상수 공사대장": "work",
    하수공사대장: "work",
    "하수 공사대장": "work",
    상수민원: "cs",
    하수민원: "cs",
    급수공사: "wrench",
    원인자부담금: "gauge",
    예산집행현황: "work",
    정수장일보: "file",
    "정수장 일보": "file",
    인수인계: "file",
    열람자료: "file",
    "열람 자료": "file",
    부서별업무자료: "file",
    "부서별 업무자료": "file",
    연속주제지적도: "map",
    "연속 주제지적도": "map",
    "연속 주제 지적도": "map",
    "연속 주례지적도": "map",
    민원관리: "cs",
    "에너지 사용량": "gauge",
    공지사항: "file",
    "일정 관리": "calendar",
  };

  function iconHtml(keyOrLabel, className = "ui-icon") {
    const key = ICO[keyOrLabel] ? keyOrLabel : LABEL_ICO[keyOrLabel] || "water";
    const file = ICO[key] || ICO.water;
    return `<span class="${className} ${className}--${key}" style="--ico:url('./assets/icons/${file}')" aria-hidden="true"></span>`;
  }

  window.UiseongIcons = { ICO, LABEL_ICO, iconHtml };
})();
