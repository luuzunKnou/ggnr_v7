(function () {
  const STORE = {
    user: "uiseong-user",
    works: "uiseong-works",
    complaints: "uiseong-complaints",
    schedules: "uiseong-schedules",
  };

  const DEMO_USER = { id: "uiseong", password: "1234", name: "의성담당" };

  const EXTERNAL = {
    의성군: "https://www.usc.go.kr/",
    국가상수도정보: "https://www.waternow.go.kr/",
    국가상수도정보시스템: "https://www.waternow.go.kr/",
    공직자통합메일: "https://mail.korea.kr/",
    국가법령정보센터: "https://www.law.go.kr/",
    법제처국가법령정보센터: "https://www.law.go.kr/",
    "법제처 국가법령정보센터": "https://www.law.go.kr/",
    나라장터쇼핑몰: "https://shop.g2b.go.kr/",
    "나라장터 쇼핑몰": "https://shop.g2b.go.kr/",
    Gemini: "https://gemini.google.com/",
    행정정보공동이용시스템: "https://www.share.go.kr/",
    날씨: "https://weather.naver.com/today/06170103",
    의성군자동기상현상관측시스템: "https://weather.naver.com/today/06170103",
    "의성군 자동기상현상관측시스템": "https://weather.naver.com/today/06170103",
    자산관리시스템: "https://111.12.1.134:8090/",
    원격검침통합관리시스템: "http://dggs.kr/water_uiseong/total/main/mapMain/wtl_pipe_lm_etc",
    "상수도시설물자산관리시스템(NFC)": "http://27.101.22.128/",
    상수도시설물자산관리시스템NFC: "http://27.101.22.128/",
    상수자산관리: "http://113.0.2.30/",
    "상수자산관리 시스템": "http://113.0.2.30/",
    하수자산관리: "http://jasan.hasudoinfo.or.kr/",
    "하수자산관리 시스템": "http://jasan.hasudoinfo.or.kr/",
    새올행정시스템: "https://www.saeol.go.kr/",
    LOBAS예산회계시스템: "https://lo.bas.go.kr/",
    LOBAS예산회계: "https://lo.bas.go.kr/",
    상수관망: "http://dggs.kr/water_uiseong/total/main/mapMain/wtl_pipe_lm_etc",
    "상수 관망": "http://dggs.kr/water_uiseong/total/main/mapMain/wtl_pipe_lm_etc",
    하수관망: "http://dggs.kr/water_uiseong/total/main/mapMain/swl_pipe_lm_etc",
    "하수 관망": "http://dggs.kr/water_uiseong/total/main/mapMain/swl_pipe_lm_etc",
    민원관리: "http://dggs.kr/water_uiseong/water/main/mapMain/complaint_wtl",
    연속주제지적도: "http://dggs.kr/water_uiseong/total/main/mapMain/wtl_pipe_lm_etc",
    "연속 주제지적도": "http://dggs.kr/water_uiseong/total/main/mapMain/wtl_pipe_lm_etc",
    업무관리: "http://dggs.kr/water_uiseong/total/main/workMain/executionStatus",
    /* 대시보드 패널 + (기존 사이트와 동일 경로) */
    공지사항: "http://dggs.kr/water_uiseong/total/main/commMain/comm/",
    열람자료: "http://dggs.kr/water_uiseong/total/main/workMain/documents",
    "에너지 사용량": "http://dggs.kr/water_uiseong/total/main/statMain/energyMainTest",
    "에너지 사용량 통계": "http://dggs.kr/water_uiseong/total/main/statMain/energyMainTest",
    "자주 찾는 사이트": "http://dggs.kr/water_uiseong/total/main/workMain/shortcut",
  };

  const EXTERNAL_FEATS = {
    "water-pipe": "http://dggs.kr/water_uiseong/total/main/mapMain/wtl_pipe_lm_etc",
    "sewer-pipe": "http://dggs.kr/water_uiseong/total/main/mapMain/swl_pipe_lm_etc",
    complaint: "http://dggs.kr/water_uiseong/water/main/mapMain/complaint_wtl",
    /* 지도보기 — 기초지도(연속지적 등) 패널은 지도 화면에서 선택 */
    cadastral: "http://dggs.kr/water_uiseong/total/main/mapMain/wtl_pipe_lm_etc",
  };

  const PIPES = {
    water: [
      { id: "W-1024", name: "안계 배수지", type: "배수지", status: "정상", addr: "의성군 안계면", pressure: "2.4 kgf/cm²" },
      { id: "W-0881", name: "금성 가압장", type: "가압장", status: "점검중", addr: "의성군 금성면", pressure: "3.1 kgf/cm²" },
      { id: "W-0452", name: "의성읍 관로 A", type: "송수관", status: "정상", addr: "의성군 의성읍", pressure: "2.8 kgf/cm²" },
      { id: "W-0310", name: "봉양 취수장", type: "취수장", status: "정상", addr: "의성군 봉양면", pressure: "—" },
      { id: "W-0199", name: "다인 급수전 구역", type: "급수구역", status: "주의", addr: "의성군 다인면", pressure: "1.9 kgf/cm²" },
    ],
    sewer: [
      { id: "S-2201", name: "의성 공공하수처리장", type: "처리장", status: "정상", addr: "의성군 의성읍", flow: "1,240 ㎥/일" },
      { id: "S-1188", name: "안계 중계펌프장", type: "중계펌프", status: "정상", addr: "의성군 안계면", flow: "320 ㎥/일" },
      { id: "S-0904", name: "금성 차집관로", type: "차집관", status: "점검중", addr: "의성군 금성면", flow: "—" },
      { id: "S-0740", name: "비안 맨홀군", type: "맨홀", status: "정상", addr: "의성군 비안면", flow: "—" },
      { id: "S-0555", name: "단촌 우수토실", type: "우수토실", status: "주의", addr: "의성군 단촌면", flow: "—" },
    ],
  };

  const PARCELS = [
    { pnu: "4773025021", jibun: "의성읍 도동리 123-4", jimok: "대", area: "248㎡", owner: "의성군" },
    { pnu: "4773031022", jibun: "안계면 용기리 45", jimok: "답", area: "1,120㎡", owner: "개인" },
    { pnu: "4773034025", jibun: "금성면 대리 8-1", jimok: "임야", area: "3,450㎡", owner: "국유지" },
    { pnu: "4773025028", jibun: "의성읍 중리리 77", jimok: "잡종지", area: "96㎡", owner: "의성군" },
  ];

  let NOTICES = [
    { id: "n1", title: "상수도 급수공사 신청 안내", date: "2026.12.10", body: "동절기 급수공사 신청은 평일 09:00~17:00 상하수도사업소에서 접수합니다. 구비서류: 신청서, 인감증명서, 토지이용계획확인서." },
    { id: "n2", title: "동절기 동파 예방 협조 요청", date: "2026.12.08", body: "한파 시 계량기 보온재를 확인하시고, 장시간 외출 시 수도꼭지를 약간 틀어 동파를 예방해 주세요." },
    { id: "n3", title: "하수관로 CCTV 조사 일정 공지", date: "2026.12.05", body: "의성읍·안계면 일대 하수관로 CCTV 조사가 12.15~12.20 진행됩니다. 현장 협조 부탁드립니다." },
    { id: "n4", title: "원격검침 시스템 점검 안내", date: "2026.12.02", body: "12.18(금) 00:00~04:00 원격검침 서버 점검으로 일시 조회 불가가 예상됩니다." },
    { id: "n5", title: "수도요금 고지서 발송 일정", date: "2026.11.28", body: "12월분 수도요금 고지서는 12.20부터 발송됩니다. 전자고지 신청 시 문자로도 안내됩니다." },
  ];
  let ENERGY_META = { updated: "" };

  const DOCS = [
    { id: "d1", title: "사무전결규정(개정)", date: "2026.11.18", body: "전결권한 위임 범위 개정안입니다. 서무·민원·공사 관련 전결표를 확인하세요." },
    { id: "d2", title: "전결권한 위임 내규", date: "2026.09.02", body: "사업소장·팀장 전결 기준과 대결 절차를 정리한 내규입니다." },
    { id: "d3", title: "상하수도사업소 업무편람", date: "2026.10.30", body: "상수·하수·자산·민원 업무 절차와 서식 모음입니다." },
    { id: "d4", title: "민원·현장대응 업무편람", date: "2026.06.12", body: "누수·동파·악취 등 현장 민원 대응 매뉴얼입니다." },
    { id: "d5", title: "전자결재 처리 요령", date: "2026.05.14", body: "새올 전자결재 상신·협조·시행 처리 요령입니다." },
  ];

  let ENERGY = {
    월별: [
      { label: "26-07", value: 102631 },
      { label: "26-08", value: 240542 },
      { label: "26-09", value: 270212 },
      { label: "26-10", value: 287842 },
      { label: "26-11", value: 246489 },
      { label: "26-12", value: 0 },
    ],
    연도별: [
      { label: "2022", value: 2104500 },
      { label: "2023", value: 2289100 },
      { label: "2024", value: 2412300 },
      { label: "2025", value: 2550800 },
      { label: "2026", value: 1147716 },
    ],
    주별: [
      { label: "12/1주", value: 58200 },
      { label: "12/2주", value: 61140 },
      { label: "12/3주", value: 59880 },
      { label: "12/4주", value: 54020 },
    ],
    일별: [
      { label: "12/10", value: 8120 },
      { label: "12/11", value: 8340 },
      { label: "12/12", value: 7905 },
      { label: "12/13", value: 7680 },
      { label: "12/14", value: 7450 },
    ],
  };

  function loadJson(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      if (!raw) return fallback;
      return JSON.parse(raw);
    } catch {
      return fallback;
    }
  }

  function saveJson(key, value) {
    localStorage.setItem(key, JSON.stringify(value));
  }

  function seedWorks() {
    return loadJson(STORE.works, [
      { id: "C-2601", title: "의성읍 송수관 교체", place: "의성읍 중리리", start: "2026-11-01", end: "2026-12-20", status: "진행", contractor: "한빛건설" },
      { id: "C-2598", title: "안계 하수관로 정비", place: "안계면 용기리", start: "2026-10-15", end: "2026-12-05", status: "완료", contractor: "경북토건" },
      { id: "C-2590", title: "금성 가압장 펌프 교체", place: "금성면 대리", start: "2026-12-01", end: "2026-12-28", status: "진행", contractor: "워터텍" },
    ]);
  }

  function seedComplaints() {
    return loadJson(STORE.complaints, [
      { id: "M-4412", title: "수도 누수 신고", place: "의성읍 도동리", status: "접수", date: "2026-12-14", memo: "도로변 누수 의심" },
      { id: "M-4408", title: "하수 악취", place: "안계면", status: "처리중", date: "2026-12-12", memo: "맨홀 점검 요청" },
      { id: "M-4399", title: "동파 복구 요청", place: "다인면", status: "완료", date: "2026-12-10", memo: "계량기 교체 완료" },
    ]);
  }

  function seedSchedules() {
    const today = new Date();
    const key = fmtDate(today);
    const base = {};
    base[key] = ["원격검침 일일 점검", "동파 예방 현장 순회", "급수공사 접수 마감"];
    return loadJson(STORE.schedules, base);
  }

  function fmtDate(d) {
    return `${d.getFullYear()}.${String(d.getMonth() + 1).padStart(2, "0")}.${String(d.getDate()).padStart(2, "0")}`;
  }

  function escapeHtml(s) {
    return String(s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function toast(msg) {
    let el = document.getElementById("featToast");
    if (!el) {
      el = document.createElement("div");
      el.id = "featToast";
      el.className = "feat-toast";
      document.body.appendChild(el);
    }
    el.textContent = msg;
    el.classList.add("is-show");
    clearTimeout(toast._t);
    toast._t = setTimeout(() => el.classList.remove("is-show"), 2200);
  }

  function getUser() {
    return loadJson(STORE.user, null);
  }

  function setUser(user) {
    if (user) saveJson(STORE.user, user);
    else localStorage.removeItem(STORE.user);
    syncAuthUi();
  }

  function syncAuthUi() {
    const user = getUser();
    document.querySelectorAll("[data-auth-label]").forEach((el) => {
      el.textContent = user ? `${user.name}님` : "로그인";
    });
    document.querySelectorAll("[data-auth-area]").forEach((el) => {
      el.dataset.authed = user ? "1" : "0";
    });
    document.querySelectorAll(".login-bar, .home-login").forEach((form) => {
      form.dataset.authed = user ? "1" : "0";
      let session = form.querySelector("[data-auth-session]");
      if (user) {
        if (!session) {
          session = document.createElement("div");
          session.className = "auth-session";
          session.setAttribute("data-auth-session", "");
          form.appendChild(session);
        }
        session.innerHTML = `<span class="auth-session-name">${escapeHtml(user.name)}님</span><button type="button" class="auth-session-logout">로그아웃</button>`;
        session.querySelector(".auth-session-logout")?.addEventListener("click", () => {
          setUser(null);
          toast("로그아웃되었습니다.");
        });
      } else if (session) {
        session.remove();
      }
    });
  }

  function resolveExternalUrl(label) {
    if (!label) return "";
    const compact = label.replace(/\s+/g, "");
    return (
      EXTERNAL[label] ||
      EXTERNAL[compact] ||
      EXTERNAL[label.replace(/시스템$/, "")] ||
      EXTERNAL[compact.replace(/시스템$/, "")] ||
      ""
    );
  }

  function paintNoticeLists() {
    const fill = (root) => {
      if (!root) return;
      root.innerHTML = NOTICES.map(
        (n) =>
          `<li data-feat="notice" data-id="${escapeHtml(n.id)}" style="cursor:pointer"><span class="board-title">${escapeHtml(
            n.title
          )}</span><time>${escapeHtml(n.date)}</time></li>`
      ).join("");
    };
    fill(document.querySelector(".notice-panel .board-list"));
    fill(document.getElementById("homeNoticeList"));
  }

  async function hydratePortalData() {
    const fetchJson = async (path) => {
      try {
        const res = await fetch(path, { cache: "no-store" });
        if (!res.ok) return null;
        return await res.json();
      } catch {
        return null;
      }
    };

    const [notices, energy, sites] = await Promise.all([
      fetchJson("./data/notices.json"),
      fetchJson("./data/energy.json"),
      fetchJson("./data/sites.json"),
    ]);

    if (Array.isArray(notices) && notices.length) {
      NOTICES = notices;
      paintNoticeLists();
    }

    if (energy && typeof energy === "object") {
      ENERGY_META.updated = energy.updated || "";
      ["월별", "연도별", "주별", "일별"].forEach((key) => {
        if (Array.isArray(energy[key]) && energy[key].length) ENERGY[key] = energy[key];
      });
      document.querySelector(".energy-periods .energy-period.is-active")?.click();
      document.querySelector(".home-energy-periods .home-energy-period.is-active")?.click();
    }

    if (Array.isArray(sites) && sites.length) {
      sites.forEach((s) => {
        if (!s?.title || !s?.url) return;
        EXTERNAL[s.title] = s.url;
        EXTERNAL[s.title.replace(/\s+/g, "")] = s.url;
      });
    }

    wireStaticLabels();
  }

  const shell = document.createElement("div");
  shell.className = "feat-shell";
  shell.id = "featShell";
  shell.hidden = true;
  shell.innerHTML = `
    <div class="feat-backdrop" data-feat-close></div>
    <div class="feat-panel" role="dialog" aria-modal="true" aria-labelledby="featTitle">
      <header class="feat-head">
        <div>
          <p class="feat-eyebrow" id="featEyebrow">기능</p>
          <h2 id="featTitle">제목</h2>
        </div>
        <button type="button" class="feat-close" data-feat-close aria-label="닫기">×</button>
      </header>
      <div class="feat-body" id="featBody"></div>
    </div>
  `;
  document.body.appendChild(shell);

  const titleEl = shell.querySelector("#featTitle");
  const eyebrowEl = shell.querySelector("#featEyebrow");
  const bodyEl = shell.querySelector("#featBody");
  const siteRoot = document.getElementById("siteRoot");
  const siteSide = document.getElementById("siteSide");
  const siteMain = document.getElementById("siteMain");
  const siteTitle = document.getElementById("siteTitle");
  const siteBack = document.getElementById("siteBack");
  const dashRoot = document.getElementById("dashRoot");
  const homeRoot = document.getElementById("homeRoot");
  const calShell = document.getElementById("calShell");
  const calToggle = document.getElementById("calToggle");

  const SITE_MENUS = {
    "water-manage": {
      title: "상수관리",
      items: [
        { id: "construction", label: "급수공사 대장" },
        { id: "complaint", label: "급수 민원" },
        { id: "energy", label: "에너지 사용량" },
        { id: "notice", label: "공지사항" },
        { id: "water-pipe", label: "상수관망" },
      ],
    },
    "sewer-manage": {
      title: "하수관리",
      items: [
        { id: "sewer-pipe", label: "하수관망" },
        { id: "construction", label: "하수공사 대장" },
        { id: "complaint", label: "하수 민원" },
        { id: "docs", label: "열람자료" },
      ],
    },
    "work-manage": {
      title: "업무관리",
      items: [
        { id: "construction", label: "공사대장" },
        { id: "schedule", label: "일정 관리" },
        { id: "docs", label: "열람자료" },
        { id: "notice", label: "공지사항" },
      ],
    },
    "water-asset": {
      title: "상수자산관리",
      items: [
        { id: "water-asset", label: "자산 현황" },
        { id: "water-pipe", label: "관련 관망" },
        { id: "construction", label: "관련 공사" },
      ],
    },
    "sewer-asset": {
      title: "하수자산관리",
      items: [
        { id: "sewer-asset", label: "자산 현황" },
        { id: "sewer-pipe", label: "관련 관망" },
        { id: "construction", label: "관련 공사" },
      ],
    },
  };

  let currentSite = null;
  let currentSiteMenu = null;

  function openFeature(id, opts = {}) {
    if (EXTERNAL_FEATS[id] && !opts.forceModal && !opts.inSite) {
      window.open(EXTERNAL_FEATS[id], "_blank", "noopener,noreferrer");
      return;
    }
    if (SITE_MENUS[id] && !opts.forceModal) {
      /* 허브(관련 버튼)가 있으면 그 화면부터, 없으면 첫 하위 메뉴 */
      const defaultMenu = FEATURES[id] ? id : SITE_MENUS[id].items[0]?.id;
      openSite(id, opts.menu || defaultMenu);
      return;
    }
    const feat = FEATURES[id];
    if (!feat) {
      toast("준비 중인 기능입니다.");
      return;
    }
    if (siteRoot && !siteRoot.hidden && opts.inSite) {
      renderSiteMain(id, opts);
      return;
    }
    eyebrowEl.textContent = feat.eyebrow || "업무 기능";
    titleEl.textContent = feat.title;
    bodyEl.innerHTML = "";
    feat.render(bodyEl, opts);
    shell.hidden = false;
    document.documentElement.classList.add("feat-open");
  }

  function closeFeature() {
    shell.hidden = true;
    document.documentElement.classList.remove("feat-open");
    bodyEl.innerHTML = "";
  }

  function keepCalendarOpen() {
    if (!calShell) return;
    calShell.classList.add("is-open");
    calShell.style.visibility = "";
    if (calToggle) {
      calToggle.setAttribute("aria-expanded", "true");
      calToggle.title = "달력 접기";
    }
  }

  function openSite(siteId, menuId) {
    const menu = SITE_MENUS[siteId];
    if (!menu || !siteRoot) {
      toast("준비 중인 메뉴입니다.");
      return;
    }
    closeFeature();
    currentSite = siteId;
    currentSiteMenu = menuId || menu.items[0]?.id;
    if (siteTitle) siteTitle.textContent = menu.title;
    siteRoot.hidden = false;
    siteRoot.classList.remove("is-map");
    document.documentElement.classList.add("site-open");
    if (dashRoot) dashRoot.style.visibility = "hidden";
    if (homeRoot) homeRoot.style.visibility = "hidden";
    keepCalendarOpen();
    renderSiteSide();
    renderSiteMain(currentSiteMenu);
  }

  function closeSite() {
    if (!siteRoot) return;
    siteRoot.hidden = true;
    siteRoot.classList.remove("is-map");
    document.documentElement.classList.remove("site-open");
    if (dashRoot) dashRoot.style.visibility = "";
    if (homeRoot) homeRoot.style.visibility = "";
    if (siteMain) siteMain.innerHTML = "";
    if (siteSide) siteSide.innerHTML = "";
    currentSite = null;
    currentSiteMenu = null;
  }

  function renderSiteSide() {
    if (!siteSide || !currentSite) return;
    const menu = SITE_MENUS[currentSite];
    if (!menu) return;
    const hubActive = currentSiteMenu === currentSite && !!FEATURES[currentSite];
    siteSide.innerHTML = `
      <button type="button" class="site-side-label${hubActive ? " is-active" : ""}" data-site-hub="${currentSite}">
        ${escapeHtml(menu.title)}
      </button>
      <nav class="site-side-nav">
        ${menu.items
          .map(
            (it) => `
          <button type="button" class="site-side-item${it.id === currentSiteMenu ? " is-active" : ""}" data-site-menu="${it.id}">
            ${escapeHtml(it.label)}
          </button>`
          )
          .join("")}
      </nav>
    `;
    siteSide.querySelector("[data-site-hub]")?.addEventListener("click", () => {
      if (!FEATURES[currentSite]) return;
      currentSiteMenu = currentSite;
      renderSiteSide();
      renderSiteMain(currentSite);
    });
    siteSide.querySelectorAll("[data-site-menu]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const menuId = btn.dataset.siteMenu;
        if (EXTERNAL_FEATS[menuId]) {
          window.open(EXTERNAL_FEATS[menuId], "_blank", "noopener,noreferrer");
          return;
        }
        currentSiteMenu = menuId;
        renderSiteSide();
        renderSiteMain(currentSiteMenu);
      });
    });
  }

  function renderSiteMain(featId, opts = {}) {
    if (!siteMain) return;
    if (EXTERNAL_FEATS[featId]) {
      window.open(EXTERNAL_FEATS[featId], "_blank", "noopener,noreferrer");
      return;
    }
    const feat = FEATURES[featId];
    siteMain.innerHTML = "";
    if (!feat) {
      siteMain.innerHTML = `<p class="feat-empty">준비 중인 화면입니다.</p>`;
      return;
    }
    const head = document.createElement("div");
    head.className = "site-main-head";
    head.innerHTML = `<h1>${escapeHtml(feat.title)}</h1><p>${escapeHtml(feat.eyebrow || "")}</p>`;
    const body = document.createElement("div");
    body.className = "site-main-body";
    siteMain.appendChild(head);
    siteMain.appendChild(body);
    feat.render(body, opts);
  }

  shell.addEventListener("click", (e) => {
    if (e.target.closest("[data-feat-close]")) closeFeature();
  });
  siteBack?.addEventListener("click", closeSite);
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    if (!shell.hidden) closeFeature();
    else if (siteRoot && !siteRoot.hidden) closeSite();
  });

  function renderListTable(rows, columns) {
    return `
      <div class="feat-table-wrap">
        <table class="feat-table">
          <thead><tr>${columns.map((c) => `<th>${c.label}</th>`).join("")}</tr></thead>
          <tbody>
            ${rows
              .map(
                (row) =>
                  `<tr>${columns
                    .map((c) => {
                      const raw = typeof c.value === "function" ? c.value(row) : row[c.key] ?? "";
                      return `<td>${c.html ? raw : escapeHtml(raw)}</td>`;
                    })
                    .join("")}</tr>`
              )
              .join("")}
          </tbody>
        </table>
      </div>
    `;
  }

  function pipeFeature(kind) {
    const title = kind === "water" ? "상수관망" : "하수관망";
    const metric = kind === "water" ? "pressure" : "flow";
    const metricLabel = kind === "water" ? "압력" : "유량";
    return {
      title,
      eyebrow: kind === "water" ? "상수관리" : "하수관리",
      render(root) {
        let q = "";
        let selected = PIPES[kind][0];
        const draw = () => {
          const list = PIPES[kind].filter((p) => {
            const hay = `${p.id}${p.name}${p.type}${p.addr}${p.status}`;
            return hay.includes(q);
          });
          root.innerHTML = `
            <div class="feat-toolbar">
              <input type="search" class="feat-search" placeholder="시설명·주소·상태 검색" value="${escapeHtml(q)}" />
              <span class="feat-meta">${list.length}건</span>
            </div>
            <div class="feat-split">
              <div class="feat-list">
                ${list
                  .map(
                    (p) => `
                  <button type="button" class="feat-list-item${selected?.id === p.id ? " is-active" : ""}" data-id="${p.id}">
                    <strong>${escapeHtml(p.name)}</strong>
                    <span>${escapeHtml(p.id)} · ${escapeHtml(p.type)}</span>
                    <em class="feat-badge feat-badge-${p.status === "정상" ? "ok" : p.status === "주의" ? "warn" : "info"}">${escapeHtml(p.status)}</em>
                  </button>`
                  )
                  .join("")}
              </div>
              <div class="feat-detail">
                ${
                  selected
                    ? `
                  <div class="feat-map" aria-hidden="true"><span>${escapeHtml(selected.addr)}</span></div>
                  <dl class="feat-dl">
                    <div><dt>관리번호</dt><dd>${escapeHtml(selected.id)}</dd></div>
                    <div><dt>시설명</dt><dd>${escapeHtml(selected.name)}</dd></div>
                    <div><dt>유형</dt><dd>${escapeHtml(selected.type)}</dd></div>
                    <div><dt>상태</dt><dd>${escapeHtml(selected.status)}</dd></div>
                    <div><dt>위치</dt><dd>${escapeHtml(selected.addr)}</dd></div>
                    <div><dt>${metricLabel}</dt><dd>${escapeHtml(selected[metric])}</dd></div>
                  </dl>
                  <div class="feat-actions">
                    <button type="button" class="feat-btn" data-act="inspect">점검 등록</button>
                    <button type="button" class="feat-btn feat-btn-primary" data-act="nav">현장 안내</button>
                  </div>`
                    : `<p class="feat-empty">시설을 선택하세요.</p>`
                }
              </div>
            </div>
          `;
          root.querySelector(".feat-search")?.addEventListener("input", (e) => {
            q = e.target.value.trim();
            draw();
          });
          root.querySelectorAll(".feat-list-item").forEach((btn) => {
            btn.addEventListener("click", () => {
              selected = PIPES[kind].find((p) => p.id === btn.dataset.id);
              draw();
            });
          });
          root.querySelector('[data-act="inspect"]')?.addEventListener("click", () => {
            toast(`${selected.name} 점검이 등록되었습니다.`);
          });
          root.querySelector('[data-act="nav"]')?.addEventListener("click", () => {
            toast(`${selected.addr} 현장 안내를 표시했습니다.`);
          });
        };
        draw();
      },
    };
  }

  const FEATURES = {
    "water-pipe": pipeFeature("water"),
    "sewer-pipe": pipeFeature("sewer"),
    construction: {
      title: "공사대장",
      eyebrow: "업무관리",
      render(root) {
        let works = seedWorks();
        const draw = () => {
          root.innerHTML = `
            <div class="feat-toolbar">
              <button type="button" class="feat-btn feat-btn-primary" data-act="add">신규 공사 등록</button>
              <span class="feat-meta">${works.length}건</span>
            </div>
            ${renderListTable(works, [
              { label: "공사번호", key: "id" },
              { label: "공사명", key: "title" },
              { label: "위치", key: "place" },
              { label: "기간", value: (r) => `${r.start} ~ ${r.end}` },
              { label: "업체", key: "contractor" },
              { label: "상태", key: "status" },
              {
                label: "처리",
                html: true,
                value: (r) =>
                  `<button type="button" class="feat-link" data-act="toggle" data-id="${r.id}">상태변경</button>`,
              },
            ])}
            <form class="feat-form" data-form="work" hidden>
              <h3>신규 공사</h3>
              <label>공사명<input name="title" required placeholder="예: 송수관 교체" /></label>
              <label>위치<input name="place" required placeholder="예: 의성읍" /></label>
              <label>업체<input name="contractor" required placeholder="시공업체" /></label>
              <label>시작일<input name="start" type="date" required /></label>
              <label>종료일<input name="end" type="date" required /></label>
              <div class="feat-actions">
                <button type="button" class="feat-btn" data-act="cancel">취소</button>
                <button type="submit" class="feat-btn feat-btn-primary">저장</button>
              </div>
            </form>
          `;
          const form = root.querySelector('[data-form="work"]');
          root.querySelector('[data-act="add"]')?.addEventListener("click", () => {
            form.hidden = false;
          });
          root.querySelector('[data-act="cancel"]')?.addEventListener("click", () => {
            form.hidden = true;
          });
          form?.addEventListener("submit", (e) => {
            e.preventDefault();
            const fd = new FormData(form);
            const item = {
              id: `C-${2500 + works.length + 1}`,
              title: String(fd.get("title")),
              place: String(fd.get("place")),
              contractor: String(fd.get("contractor")),
              start: String(fd.get("start")),
              end: String(fd.get("end")),
              status: "진행",
            };
            works = [item, ...works];
            saveJson(STORE.works, works);
            toast("공사대장이 등록되었습니다.");
            draw();
          });
          root.querySelectorAll('[data-act="toggle"]').forEach((btn) => {
            btn.addEventListener("click", () => {
              works = works.map((w) => {
                if (w.id !== btn.dataset.id) return w;
                const next = w.status === "진행" ? "완료" : w.status === "완료" ? "보류" : "진행";
                return { ...w, status: next };
              });
              saveJson(STORE.works, works);
              toast("상태가 변경되었습니다.");
              draw();
            });
          });
        };
        draw();
      },
    },
    cadastral: {
      title: "연속주제지적도",
      eyebrow: "공간정보",
      render(root) {
        let q = "";
        let selected = PARCELS[0];
        const draw = () => {
          const list = PARCELS.filter((p) => `${p.jibun}${p.pnu}${p.jimok}`.includes(q));
          root.innerHTML = `
            <div class="feat-toolbar">
              <input type="search" class="feat-search" placeholder="지번·PNU 검색" value="${escapeHtml(q)}" />
            </div>
            <div class="feat-split">
              <div class="feat-list">
                ${list
                  .map(
                    (p) => `
                  <button type="button" class="feat-list-item${selected?.pnu === p.pnu ? " is-active" : ""}" data-id="${p.pnu}">
                    <strong>${escapeHtml(p.jibun)}</strong>
                    <span>${escapeHtml(p.jimok)} · ${escapeHtml(p.area)}</span>
                  </button>`
                  )
                  .join("")}
              </div>
              <div class="feat-detail">
                <div class="feat-map feat-map-parcel" aria-hidden="true"><span>지적 경계</span></div>
                <dl class="feat-dl">
                  <div><dt>PNU</dt><dd>${escapeHtml(selected.pnu)}</dd></div>
                  <div><dt>지번</dt><dd>${escapeHtml(selected.jibun)}</dd></div>
                  <div><dt>지목</dt><dd>${escapeHtml(selected.jimok)}</dd></div>
                  <div><dt>면적</dt><dd>${escapeHtml(selected.area)}</dd></div>
                  <div><dt>소유</dt><dd>${escapeHtml(selected.owner)}</dd></div>
                </dl>
                <div class="feat-actions">
                  <button type="button" class="feat-btn feat-btn-primary" data-act="copy">지번 복사</button>
                </div>
              </div>
            </div>
          `;
          root.querySelector(".feat-search")?.addEventListener("input", (e) => {
            q = e.target.value.trim();
            draw();
          });
          root.querySelectorAll(".feat-list-item").forEach((btn) => {
            btn.addEventListener("click", () => {
              selected = PARCELS.find((p) => p.pnu === btn.dataset.id);
              draw();
            });
          });
          root.querySelector('[data-act="copy"]')?.addEventListener("click", async () => {
            try {
              await navigator.clipboard.writeText(selected.jibun);
              toast("지번이 복사되었습니다.");
            } catch {
              toast(selected.jibun);
            }
          });
        };
        draw();
      },
    },
    complaint: {
      title: "민원관리",
      eyebrow: "대민 업무",
      render(root) {
        let items = seedComplaints();
        const draw = () => {
          root.innerHTML = `
            <div class="feat-toolbar">
              <button type="button" class="feat-btn feat-btn-primary" data-act="add">민원 접수</button>
              <span class="feat-meta">${items.length}건</span>
            </div>
            ${renderListTable(items, [
              { label: "접수번호", key: "id" },
              { label: "제목", key: "title" },
              { label: "위치", key: "place" },
              { label: "접수일", key: "date" },
              { label: "상태", key: "status" },
              {
                label: "처리",
                html: true,
                value: (r) =>
                  `<button type="button" class="feat-link" data-act="next" data-id="${r.id}">다음단계</button>`,
              },
            ])}
            <form class="feat-form" data-form="complaint" hidden>
              <h3>민원 접수</h3>
              <label>제목<input name="title" required /></label>
              <label>위치<input name="place" required /></label>
              <label>내용<textarea name="memo" rows="3" required></textarea></label>
              <div class="feat-actions">
                <button type="button" class="feat-btn" data-act="cancel">취소</button>
                <button type="submit" class="feat-btn feat-btn-primary">접수</button>
              </div>
            </form>
          `;
          const form = root.querySelector('[data-form="complaint"]');
          root.querySelector('[data-act="add"]')?.addEventListener("click", () => {
            form.hidden = false;
          });
          root.querySelector('[data-act="cancel"]')?.addEventListener("click", () => {
            form.hidden = true;
          });
          form?.addEventListener("submit", (e) => {
            e.preventDefault();
            const fd = new FormData(form);
            const now = new Date();
            items = [
              {
                id: `M-${4400 + items.length + 1}`,
                title: String(fd.get("title")),
                place: String(fd.get("place")),
                memo: String(fd.get("memo")),
                date: `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`,
                status: "접수",
              },
              ...items,
            ];
            saveJson(STORE.complaints, items);
            toast("민원이 접수되었습니다.");
            draw();
          });
          const flow = ["접수", "처리중", "완료"];
          root.querySelectorAll('[data-act="next"]').forEach((btn) => {
            btn.addEventListener("click", () => {
              items = items.map((it) => {
                if (it.id !== btn.dataset.id) return it;
                const i = flow.indexOf(it.status);
                return { ...it, status: flow[Math.min(i + 1, flow.length - 1)] };
              });
              saveJson(STORE.complaints, items);
              toast("민원 상태가 갱신되었습니다.");
              draw();
            });
          });
        };
        draw();
      },
    },
    "water-manage": {
      title: "상수관리",
      eyebrow: "관련 업무",
      render(root) {
        root.innerHTML = hubHtml([
          { id: "construction", label: "급수공사 대장", desc: "공사 등록·진행 관리" },
          { id: "complaint", label: "급수 민원", desc: "누수·동파 접수" },
          { id: "energy", label: "에너지 사용량", desc: "시설 전력 통계" },
          { id: "notice", label: "공지사항", desc: "상수 관련 공지" },
          { id: "water-pipe", label: "상수관망 조회", desc: "관로·시설 지도" },
        ]);
        bindHub(root);
      },
    },
    "sewer-manage": {
      title: "하수관리",
      eyebrow: "관련 업무",
      render(root) {
        root.innerHTML = hubHtml([
          { id: "sewer-pipe", label: "하수관망 조회", desc: "처리장·펌프장·차집관" },
          { id: "construction", label: "하수공사 대장", desc: "정비·교체 공사" },
          { id: "complaint", label: "하수 민원", desc: "악취·역류 접수" },
          { id: "docs", label: "열람자료", desc: "규정·편람 열람" },
        ]);
        bindHub(root);
      },
    },
    "work-manage": {
      title: "업무관리",
      eyebrow: "관련 업무",
      render(root) {
        root.innerHTML = hubHtml([
          { id: "construction", label: "공사대장", desc: "전체 공사 현황" },
          { id: "schedule", label: "일정 관리", desc: "오늘의 업무 일정" },
          { id: "docs", label: "열람자료", desc: "규정·편람 열람" },
          { id: "notice", label: "공지사항", desc: "내부 공지 확인" },
        ]);
        bindHub(root);
      },
    },
    "water-asset": {
      title: "상수자산관리",
      eyebrow: "자산",
      render(root) {
        root.innerHTML = assetHtml("상수", [
          { name: "배수지", count: 12, value: "48억" },
          { name: "가압장", count: 9, value: "21억" },
          { name: "송·배수관", count: "186 km", value: "312억" },
          { name: "급수전", count: "14,820", value: "—" },
        ]);
      },
    },
    "sewer-asset": {
      title: "하수자산관리",
      eyebrow: "자산",
      render(root) {
        root.innerHTML = assetHtml("하수", [
          { name: "공공하수처리장", count: 3, value: "95억" },
          { name: "중계펌프장", count: 7, value: "18억" },
          { name: "차집·하수관", count: "142 km", value: "204억" },
          { name: "맨홀", count: "6,410", value: "—" },
        ]);
      },
    },
    notice: {
      title: "공지사항",
      eyebrow: "게시판",
      render(root, opts) {
        boardRender(root, NOTICES, opts.id);
      },
    },
    docs: {
      title: "열람자료",
      eyebrow: "게시판",
      render(root, opts) {
        boardRender(root, DOCS, opts.id);
      },
    },
    energy: {
      title: "에너지 사용량 통계",
      eyebrow: "통계",
      render(root) {
        let period = "월별";
        const draw = () => {
          const rows = ENERGY[period];
          const max = Math.max(...rows.map((r) => r.value), 1);
          root.innerHTML = `
            <div class="feat-toolbar">
              <div class="feat-seg" role="tablist">
                ${["연도별", "월별", "주별", "일별"]
                  .map(
                    (p) =>
                      `<button type="button" class="feat-seg-btn${p === period ? " is-active" : ""}" data-p="${p}">${p}</button>`
                  )
                  .join("")}
              </div>
            </div>
            <div class="feat-bars">
              ${rows
                .map(
                  (r) => `
                <div class="feat-bar-row">
                  <span>${escapeHtml(r.label)}</span>
                  <div class="feat-bar-track"><i style="width:${Math.round((r.value / max) * 100)}%"></i></div>
                  <strong>${r.value.toLocaleString("ko-KR")}</strong>
                </div>`
                )
                .join("")}
            </div>
            <p class="feat-note">단위: kWh · 사업소 전체 합산(데모 데이터)</p>
          `;
          root.querySelectorAll("[data-p]").forEach((btn) => {
            btn.addEventListener("click", () => {
              period = btn.dataset.p;
              draw();
            });
          });
        };
        draw();
      },
    },
    schedule: {
      title: "일정 관리",
      eyebrow: "달력",
      render(root, opts) {
        const schedules = seedSchedules();
        const base = opts.date ? new Date(opts.date.y, opts.date.m, opts.date.d) : new Date();
        let key = fmtDate(base);
        const draw = () => {
          const list = schedules[key] || [];
          root.innerHTML = `
            <div class="feat-toolbar">
              <strong>${key}</strong>
              <button type="button" class="feat-btn feat-btn-primary" data-act="add">일정 추가</button>
            </div>
            <ul class="feat-schedule">
              ${
                list.length
                  ? list.map((t, i) => `<li><span>${escapeHtml(t)}</span><button type="button" data-del="${i}" aria-label="삭제">삭제</button></li>`).join("")
                  : `<li class="feat-empty">등록된 일정이 없습니다.</li>`
              }
            </ul>
            <form class="feat-form" data-form="sch" hidden>
              <label>일정 내용<input name="text" required placeholder="예: 현장 순회" /></label>
              <div class="feat-actions">
                <button type="button" class="feat-btn" data-act="cancel">취소</button>
                <button type="submit" class="feat-btn feat-btn-primary">저장</button>
              </div>
            </form>
          `;
          const form = root.querySelector('[data-form="sch"]');
          root.querySelector('[data-act="add"]')?.addEventListener("click", () => {
            form.hidden = false;
          });
          root.querySelector('[data-act="cancel"]')?.addEventListener("click", () => {
            form.hidden = true;
          });
          form?.addEventListener("submit", (e) => {
            e.preventDefault();
            const text = String(new FormData(form).get("text")).trim();
            schedules[key] = [...(schedules[key] || []), text];
            saveJson(STORE.schedules, schedules);
            syncHomeSchedule();
            toast("일정이 추가되었습니다.");
            draw();
          });
          root.querySelectorAll("[data-del]").forEach((btn) => {
            btn.addEventListener("click", () => {
              const i = Number(btn.dataset.del);
              schedules[key] = (schedules[key] || []).filter((_, idx) => idx !== i);
              saveJson(STORE.schedules, schedules);
              syncHomeSchedule();
              toast("일정을 삭제했습니다.");
              draw();
            });
          });
        };
        draw();
      },
    },
    login: {
      title: "로그인",
      eyebrow: "계정",
      render(root) {
        const user = getUser();
        if (user) {
          root.innerHTML = `
            <div class="feat-auth">
              <p><strong>${escapeHtml(user.name)}</strong>님으로 로그인되어 있습니다.</p>
              <p class="feat-note">아이디: ${escapeHtml(user.id)}</p>
              <div class="feat-actions">
                <button type="button" class="feat-btn feat-btn-primary" data-act="logout">로그아웃</button>
              </div>
            </div>
          `;
          root.querySelector('[data-act="logout"]')?.addEventListener("click", () => {
            setUser(null);
            toast("로그아웃되었습니다.");
            openFeature("login");
          });
          return;
        }
        root.innerHTML = `
          <form class="feat-form" data-form="login">
            <p class="feat-note">데모 계정 — 아이디 <strong>uiseong</strong> / 비밀번호 <strong>1234</strong></p>
            <label>아이디<input name="id" required autocomplete="username" /></label>
            <label>비밀번호<input name="password" type="password" required autocomplete="current-password" /></label>
            <label class="feat-check"><input type="checkbox" name="saveId" /> 아이디 저장</label>
            <div class="feat-actions">
              <button type="button" class="feat-btn" data-act="guest">게스트 입장</button>
              <button type="submit" class="feat-btn feat-btn-primary">로그인</button>
            </div>
          </form>
        `;
        const form = root.querySelector('[data-form="login"]');
        form?.addEventListener("submit", (e) => {
          e.preventDefault();
          const fd = new FormData(form);
          const id = String(fd.get("id"));
          const password = String(fd.get("password"));
          if (id === DEMO_USER.id && password === DEMO_USER.password) {
            if (fd.get("saveId")) localStorage.setItem("uiseong-saved-id", id);
            setUser({ id: DEMO_USER.id, name: DEMO_USER.name });
            toast("로그인되었습니다.");
            closeFeature();
          } else {
            toast("아이디 또는 비밀번호가 올바르지 않습니다.");
          }
        });
        root.querySelector('[data-act="guest"]')?.addEventListener("click", () => {
          setUser({ id: "guest", name: "게스트" });
          toast("게스트로 입장했습니다.");
          closeFeature();
        });
      },
    },
    signup: {
      title: "회원가입",
      eyebrow: "계정",
      render(root) {
        root.innerHTML = `
          <form class="feat-form" data-form="signup">
            <label>이름<input name="name" required /></label>
            <label>아이디<input name="id" required /></label>
            <label>비밀번호<input name="password" type="password" required minlength="4" /></label>
            <label>비밀번호 확인<input name="password2" type="password" required /></label>
            <div class="feat-actions">
              <button type="submit" class="feat-btn feat-btn-primary">가입 신청</button>
            </div>
          </form>
        `;
        root.querySelector('[data-form="signup"]')?.addEventListener("submit", (e) => {
          e.preventDefault();
          const fd = new FormData(e.target);
          if (String(fd.get("password")) !== String(fd.get("password2"))) {
            toast("비밀번호가 일치하지 않습니다.");
            return;
          }
          setUser({ id: String(fd.get("id")), name: String(fd.get("name")) });
          toast("가입이 완료되어 로그인되었습니다.");
          closeFeature();
        });
      },
    },
    search: {
      title: "통합검색",
      eyebrow: "검색",
      render(root, opts) {
        const q0 = opts.q || "";
        const run = (q) => {
          const needle = q.trim();
          const hits = [];
          if (!needle) return hits;
          NOTICES.forEach((n) => {
            if (`${n.title}${n.body}`.includes(needle)) hits.push({ type: "공지", title: n.title, feat: "notice", id: n.id });
          });
          DOCS.forEach((n) => {
            if (`${n.title}${n.body}`.includes(needle)) hits.push({ type: "자료", title: n.title, feat: "docs", id: n.id });
          });
          PIPES.water.forEach((p) => {
            if (`${p.name}${p.addr}`.includes(needle)) hits.push({ type: "상수시설", title: p.name, feat: "water-pipe" });
          });
          PIPES.sewer.forEach((p) => {
            if (`${p.name}${p.addr}`.includes(needle)) hits.push({ type: "하수시설", title: p.name, feat: "sewer-pipe" });
          });
          seedWorks().forEach((w) => {
            if (`${w.title}${w.place}`.includes(needle)) hits.push({ type: "공사", title: w.title, feat: "construction" });
          });
          return hits;
        };
        const draw = (q) => {
          const hits = run(q);
          root.innerHTML = `
            <form class="feat-toolbar" data-form="search">
              <input type="search" name="q" class="feat-search" placeholder="공지·시설·공사 검색" value="${escapeHtml(q)}" />
              <button type="submit" class="feat-btn feat-btn-primary">검색</button>
            </form>
            <ul class="feat-search-hits">
              ${
                q.trim()
                  ? hits.length
                    ? hits
                        .map(
                          (h) =>
                            `<li><button type="button" data-feat="${h.feat}" data-id="${h.id || ""}"><em>${escapeHtml(h.type)}</em><strong>${escapeHtml(h.title)}</strong></button></li>`
                        )
                        .join("")
                    : `<li class="feat-empty">검색 결과가 없습니다.</li>`
                  : `<li class="feat-empty">검색어를 입력하세요.</li>`
              }
            </ul>
          `;
          root.querySelector('[data-form="search"]')?.addEventListener("submit", (e) => {
            e.preventDefault();
            draw(String(new FormData(e.target).get("q") || ""));
          });
          root.querySelectorAll("[data-feat]").forEach((btn) => {
            btn.addEventListener("click", () => openFeature(btn.dataset.feat, { id: btn.dataset.id || undefined }));
          });
        };
        draw(q0);
      },
    },
  };

  function hubHtml(items) {
    return `
      <div class="feat-hub">
        ${items
          .map(
            (it) => `
          <button type="button" class="feat-hub-item" data-open="${it.id}">
            <strong>${escapeHtml(it.label)}</strong>
            <span>${escapeHtml(it.desc)}</span>
          </button>`
          )
          .join("")}
      </div>
    `;
  }

  function bindHub(root) {
    root.querySelectorAll("[data-open]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const id = btn.dataset.open;
        if (siteRoot && !siteRoot.hidden) {
          currentSiteMenu = id;
          renderSiteSide();
          renderSiteMain(id);
          return;
        }
        openFeature(id);
      });
    });
  }

  function assetHtml(kind, rows) {
    return `
      <p class="feat-note">${kind} 시설 자산 현황(데모). 실제 자산시스템은 내부망에서 연동됩니다.</p>
      <div class="feat-cards">
        ${rows
          .map(
            (r) => `
          <article class="feat-card">
            <h3>${escapeHtml(r.name)}</h3>
            <p class="feat-card-value">${escapeHtml(String(r.count))}</p>
            <p class="feat-card-meta">장부가 ${escapeHtml(String(r.value))}</p>
          </article>`
          )
          .join("")}
      </div>
      <div class="feat-actions">
        <button type="button" class="feat-btn feat-btn-primary" data-act="export">현황 내보내기</button>
      </div>
    `;
  }

  document.addEventListener("click", (e) => {
    const exportBtn = e.target.closest('#featBody [data-act="export"]');
    if (exportBtn) toast("자산 현황 CSV를 준비했습니다.(데모)");
  });

  function boardRender(root, items, focusId) {
    let selected = items.find((x) => x.id === focusId) || items[0];
    const draw = () => {
      root.innerHTML = `
        <div class="feat-split">
          <div class="feat-list">
            ${items
              .map(
                (it) => `
              <button type="button" class="feat-list-item${selected?.id === it.id ? " is-active" : ""}" data-id="${it.id}">
                <strong>${escapeHtml(it.title)}</strong>
                <span>${escapeHtml(it.date)}</span>
              </button>`
              )
              .join("")}
          </div>
          <div class="feat-detail">
            <h3>${escapeHtml(selected.title)}</h3>
            <p class="feat-note">${escapeHtml(selected.date)}</p>
            <p class="feat-article">${escapeHtml(selected.body)}</p>
          </div>
        </div>
      `;
      root.querySelectorAll(".feat-list-item").forEach((btn) => {
        btn.addEventListener("click", () => {
          selected = items.find((x) => x.id === btn.dataset.id);
          draw();
        });
      });
    };
    draw();
  }

  async function syncHomeSchedule() {
    const ul = document.querySelector(".home-side-cal ul");
    if (!ul) return;
    const today = new Date();
    const key = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
    let list = [];
    try {
      const saved = localStorage.getItem("uiseong-schedule-list");
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed)) list = parsed;
      }
    } catch (_) {
      /* ignore */
    }
    if (!list.length) {
      try {
        let json = null;
        try {
          const res = await fetch("http://dggs.kr/water_uiseong/selectScheduleList.do", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: "{}",
          });
          if (res.ok) json = await res.json();
        } catch (_) {
          /* fallback local */
        }
        if (!json) {
          const res = await fetch("./data/schedule.json");
          json = await res.json();
        }
        list = json?.dataMap?.scheduleList || [];
      } catch (_) {
        list = (seedSchedules()[key] || []).map((t) => ({ content: t }));
      }
    }
    const items = list.filter((ev) => {
      const start = ev.startDate;
      if (!start) return false;
      const end = ev.endDate || ev.startDate;
      return key >= start && key <= end;
    });
    ul.innerHTML = items.length
      ? items
          .map((ev) => `<li>${escapeHtml(ev.label ? `${ev.label} · ${ev.content}` : ev.content)}</li>`)
          .join("")
      : "<li>등록된 일정이 없습니다.</li>";
  }

  window.addEventListener("uiseong-schedule-changed", () => {
    syncHomeSchedule();
  });

  const FEAT_ALIAS = {
    상수관망: "water-pipe",
    "상수 관망": "water-pipe",
    하수관망: "sewer-pipe",
    "하수 관망": "sewer-pipe",
    공사대장: "construction",
    연속주제지적도: "cadastral",
    "연속 주제지적도": "cadastral",
    "연속 주제 지적도": "cadastral",
    "연속 주례지적도": "cadastral",
    민원관리: "complaint",
    상수관리: "water-manage",
    "상수 관리": "water-manage",
    하수관리: "sewer-manage",
    "하수 관리": "sewer-manage",
    업무관리: "work-manage",
    "업무 관리": "work-manage",
    상수자산관리: "water-asset",
    "상수 자산관리": "water-asset",
    하수자산관리: "sewer-asset",
    "하수 자산관리": "sewer-asset",
    공지사항: "notice",
    열람자료: "docs",
    "에너지 사용량": "energy",
    "에너지 사용량 통계": "energy",
    로그인: "login",
    회원가입: "signup",
    게스트: "login",
    통합검색: "search",
    "일정 관리": "schedule",
    오늘의일정: "schedule",
  };

  function resolveFeat(name) {
    if (!name) return null;
    if (FEATURES[name]) return name;
    return FEAT_ALIAS[name.trim()] || null;
  }

  function openExternal(label) {
    const url = resolveExternalUrl(label);
    if (!url) return false;
    window.open(url, "_blank", "noopener,noreferrer");
    return true;
  }

  function wireClicks() {
    document.addEventListener("click", (e) => {
      const openEl = e.target.closest("[data-feat]");
      if (openEl) {
        e.preventDefault();
        const id = resolveFeat(openEl.getAttribute("data-feat"));
        if (id) openFeature(id, { id: openEl.getAttribute("data-id") || undefined, q: openEl.getAttribute("data-q") || undefined });
        return;
      }

      const ext = e.target.closest("[data-ext]");
      if (ext) {
        e.preventDefault();
        openExternal(ext.getAttribute("data-ext") || ext.textContent.trim());
        return;
      }
    });
  }

  function wireForms() {
    document.querySelectorAll(".login-bar, .home-login").forEach((form) => {
      form.addEventListener("submit", (e) => {
        e.preventDefault();
        const fd = new FormData(form);
        const id = String(fd.get("id") || "").trim();
        const password = String(fd.get("password") || "");
        const saveId = !!form.querySelector('input[name="saveId"]')?.checked;
        if (!id || !password) {
          openFeature("login");
          return;
        }
        if (id === DEMO_USER.id && password === DEMO_USER.password) {
          if (saveId) localStorage.setItem("uiseong-saved-id", id);
          else localStorage.removeItem("uiseong-saved-id");
          setUser({ id: DEMO_USER.id, name: DEMO_USER.name });
          toast("로그인되었습니다.");
        } else {
          toast("아이디 또는 비밀번호가 올바르지 않습니다. (uiseong / 1234)");
        }
      });
    });

    document.querySelectorAll(".login-btn-outline, .home-login-signup").forEach((btn) => {
      btn.addEventListener("click", () => openFeature("signup"));
    });
    document.querySelectorAll(".login-btn-ghost, .home-login-guest").forEach((btn) => {
      btn.addEventListener("click", () => {
        setUser({ id: "guest", name: "게스트" });
        toast("게스트로 입장했습니다.");
      });
    });
  }

  function wireStaticLabels() {
    document.querySelectorAll(".box.nav").forEach((el) => {
      /* 상단 탭 메뉴는 드롭다운만 — 화면 이동 없음 */
      if (el.hasAttribute("data-nav-menu")) {
        delete el.dataset.feat;
        delete el.dataset.ext;
        el.style.cursor = "pointer";
        return;
      }
      const label = el.textContent.trim();
      if (EXTERNAL[label] || EXTERNAL[label.replace(/\s+/g, "")]) {
        el.dataset.ext = label;
        delete el.dataset.feat;
      } else if (!el.dataset.feat) {
        el.dataset.feat = label;
      }
      el.style.cursor = "pointer";
    });

    document.querySelectorAll(".home-quick-item").forEach((btn) => {
      const label = btn.querySelector("strong")?.textContent?.trim();
      if (!label) return;
      if (EXTERNAL[label] || EXTERNAL[label.replace(/\s+/g, "")]) {
        btn.dataset.ext = label;
        delete btn.dataset.feat;
      } else if (!btn.dataset.feat) {
        btn.dataset.feat = label;
      }
    });

    document.querySelectorAll(".home-gnb-inner [data-nav-menu]").forEach((el) => {
      delete el.dataset.feat;
      delete el.dataset.ext;
      el.style.cursor = "pointer";
    });

    document.querySelectorAll(".home-sites-grid a, .sites-grid .site-item").forEach((a) => {
      const label = (a.getAttribute("title") || a.textContent || "").trim();
      const url = resolveExternalUrl(label);
      delete a.dataset.feat;
      delete a.dataset.ext;
      if (url) {
        a.dataset.ext = label;
        a.href = url;
        a.target = "_blank";
        a.rel = "noopener noreferrer";
      } else {
        a.href = "#";
        a.removeAttribute("target");
        a.dataset.ext = "의성군";
      }
    });

    document.querySelectorAll(".panel-more").forEach((btn) => {
      const panel = btn.closest("section");
      const title = panel?.querySelector(".panel-title")?.textContent?.trim();
      if (!title) return;
      const alias = {
        "업무 공지": "공지사항",
        "업무 바로가기": "자주 찾는 사이트",
        "생활 공지": "공지사항",
        "관련 사이트": "자주 찾는 사이트",
      };
      const key = alias[title] || title;
      if (EXTERNAL[key] || EXTERNAL[key.replace(/\s+/g, "")]) {
        btn.dataset.ext = key;
        delete btn.dataset.feat;
      } else {
        btn.dataset.feat = key;
      }
    });

    document.querySelectorAll(".notice-panel .board-list li").forEach((li, i) => {
      li.dataset.feat = "notice";
      li.dataset.id = NOTICES[i]?.id || "";
      li.style.cursor = "pointer";
    });
    document.querySelectorAll("#homeNoticeList > li").forEach((li, i) => {
      li.dataset.feat = "notice";
      li.dataset.id = NOTICES[i]?.id || "";
      li.style.cursor = "pointer";
    });

    document.querySelectorAll(".home-board-more-btn").forEach((btn) => {
      if (!btn.dataset.ext) btn.dataset.ext = "공지사항";
      delete btn.dataset.feat;
    });

    const homeEnergyMore = document.querySelector(".home-energy-more");
    if (homeEnergyMore) {
      homeEnergyMore.dataset.ext = "에너지 사용량 통계";
      delete homeEnergyMore.dataset.feat;
    }
    const brand = document.querySelector(".home-brand");
    if (brand) brand.dataset.ext = "의성군";
  }

  function wireShortcuts() {
    const row = document.getElementById("shortcutRow");
    if (!row) return;
    row.addEventListener("click", (e) => {
      const item = e.target.closest(".shortcut-item");
      if (!item) return;
      const name = item.getAttribute("data-name");
      const id = resolveFeat(name);
      if (id) openFeature(id);
    });
  }

  function wireCalendar() {
    /* 달력 날짜 선택은 app.js MiniCalendar(일정표)에서 처리 */
  }

  function wireEnergyOffice() {
    const accs = [...document.querySelectorAll(".energy-office-acc")];
    if (!accs.length) return;

    const closeAll = (except) => {
      accs.forEach((acc) => {
        if (acc === except) return;
        acc.classList.remove("is-open");
        const toggle = acc.querySelector(".energy-office-toggle");
        const menu = acc.querySelector(".energy-office-menu");
        if (toggle) toggle.setAttribute("aria-expanded", "false");
        if (menu) menu.hidden = true;
      });
    };

    accs.forEach((acc) => {
      const toggle = acc.querySelector(".energy-office-toggle");
      const menu = acc.querySelector(".energy-office-menu");
      const valueEl = acc.querySelector(".energy-office-value");
      if (!toggle || !menu || !valueEl) return;

      const setOpen = (open) => {
        if (open) closeAll(acc);
        acc.classList.toggle("is-open", open);
        toggle.setAttribute("aria-expanded", open ? "true" : "false");
        menu.hidden = !open;
      };

      const setValue = (value) => {
        acc.dataset.office = value;
        valueEl.textContent = value;
        menu.querySelectorAll("button[data-office]").forEach((btn) => {
          btn.classList.toggle("is-active", btn.dataset.office === value);
        });
      };

      setValue(acc.dataset.office || "전체");

      toggle.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        setOpen(menu.hidden);
      });

      menu.addEventListener("click", (e) => {
        const btn = e.target.closest("button[data-office]");
        if (!btn) return;
        e.preventDefault();
        setValue(btn.dataset.office);
        setOpen(false);
      });
    });

    document.addEventListener("click", (e) => {
      if (!e.target.closest(".energy-office-acc")) closeAll();
    });
  }

  function wireEnergyDash() {
    const periods = document.querySelector(".energy-periods");
    const plot = document.querySelector(".energy-bars");
    const foot = document.querySelector(".energy-foot");
    if (!periods || !plot) return;

    const paintFoot = (rows) => {
      if (!foot) return;
      const latest = [...rows].reverse().find((r) => r.value > 0) || rows[rows.length - 1];
      foot.innerHTML = `<strong>${latest.value.toLocaleString("ko-KR")}</strong> <small>kWh</small>`;
    };

    periods.addEventListener("click", (e) => {
      const btn = e.target.closest(".energy-period");
      if (!btn) return;
      const period = btn.textContent.trim();
      const rows = ENERGY[period] || ENERGY["월별"];
      const max = Math.max(...rows.map((r) => r.value), 1);
      plot.innerHTML = rows
        .map(
          (r) =>
            `<div class="energy-bar" style="--h: ${Math.round((r.value / max) * 100)}%"><span>${r.value.toLocaleString("ko-KR")}</span><i></i></div>`
        )
        .join("");
      const x = document.querySelector(".energy-x");
      if (x) x.innerHTML = rows.map((r) => `<span>${escapeHtml(r.label)}</span>`).join("");
      paintFoot(rows);
    });
  }

  function wireEnergyHome() {
    const periods = document.querySelector(".home-energy-periods");
    const plot = document.querySelector(".home-energy-bars");
    const axis = document.querySelector(".home-energy-x");
    const yAxis = document.querySelector(".home-energy-y");
    const foot = document.querySelector(".home-energy-foot");
    if (!periods || !plot) return;

    const yTicks = (max) => {
      const top = Math.ceil(max / 50000) * 50000 || 50000;
      const step = top / 6;
      return Array.from({ length: 7 }, (_, i) =>
        Math.round(top - step * i).toLocaleString("ko-KR")
      );
    };

    const paint = (period) => {
      const rows = ENERGY[period] || ENERGY["월별"];
      const max = Math.max(...rows.map((r) => r.value), 1);
      const cols = Math.max(rows.length, 1);
      plot.style.gridTemplateColumns = `repeat(${cols}, 1fr)`;
      plot.innerHTML = rows
        .map(
          (r) =>
            `<div class="home-energy-bar" style="--h: ${Math.round((r.value / max) * 100)}%"><span>${r.value.toLocaleString("ko-KR")}</span><i></i></div>`
        )
        .join("");
      if (axis) {
        axis.style.gridTemplateColumns = `repeat(${cols}, 1fr)`;
        axis.innerHTML = rows.map((r) => `<span>${escapeHtml(r.label)}</span>`).join("");
      }
      if (yAxis) {
        yAxis.innerHTML = yTicks(max).map((n) => `<span>${n}</span>`).join("");
      }
      if (foot) {
        const latest = [...rows].reverse().find((r) => r.value > 0) || rows[rows.length - 1];
        foot.innerHTML = `<strong>${latest.value.toLocaleString("ko-KR")}</strong> <small>kWh</small>`;
      }
    };

    periods.addEventListener("click", (e) => {
      const btn = e.target.closest(".home-energy-period");
      if (!btn) return;
      e.preventDefault();
      e.stopPropagation();
      periods.querySelectorAll(".home-energy-period").forEach((el) => el.classList.toggle("is-active", el === btn));
      paint(btn.textContent.trim());
    });
  }

  // expose
  window.UiseongApp = {
    open: openFeature,
    close: closeFeature,
    openSite,
    closeSite,
    toast,
  };

  function init() {
    wireStaticLabels();
    wireClicks();
    wireForms();
    wireShortcuts();
    wireCalendar();
    wireEnergyOffice();
    wireEnergyDash();
    wireEnergyHome();
    syncAuthUi();
    syncHomeSchedule();
    hydratePortalData();

    const savedId = localStorage.getItem("uiseong-saved-id");
    if (savedId) {
      document.querySelectorAll('input[name="id"]').forEach((input) => {
        if (!input.value) input.value = savedId;
      });
      document.querySelectorAll('input[name="saveId"]').forEach((c) => {
        c.checked = true;
      });
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
