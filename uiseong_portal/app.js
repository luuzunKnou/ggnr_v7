(function () {
  const frame = document.getElementById("frame");
  const scaler = document.getElementById("scaler");
  const shell = document.getElementById("calShell");
  const toggle = document.getElementById("calToggle");
  const titleEl = document.getElementById("calTitle");
  const gridEl = document.getElementById("calGrid");
  const prevBtn = document.getElementById("calPrev");
  const nextBtn = document.getElementById("calNext");

  const W = 1920;
  const H = 945;

  function fit() {
    if (!frame || !scaler) return;
    const scale = Math.min(window.innerWidth / W, window.innerHeight / H);
    frame.style.transform = `scale(${scale})`;
    scaler.style.width = `${W * scale}px`;
    scaler.style.height = `${H * scale}px`;
    alignHomeWeather();
  }

  /** 홈 날씨 카드 오른쪽 = 바로가기 마지막 칸 오른쪽 */
  function alignHomeWeather() {
    const wx = document.querySelector(".home-wx");
    const hero = document.querySelector(".home-hero");
    const target =
      document.querySelector('.home-quick-item[data-nav-direct="sewer-asset"]') ||
      document.querySelector(".home-quick-item:last-child");
    if (!wx || !hero || !target) return;
    if (document.documentElement.getAttribute("data-view") !== "home") return;
    const heroRect = hero.getBoundingClientRect();
    const targetRect = target.getBoundingClientRect();
    if (!heroRect.width || !targetRect.width) return;
    /* frame scale 보정 — getBoundingClientRect는 화면 좌표 */
    const scale = frame?.getBoundingClientRect().width / W || 1;
    const right = (heroRect.right - targetRect.right) / scale;
    wx.style.right = `${Math.max(0, right)}px`;
  }

  fit();
  window.addEventListener("resize", fit);

  const themeBtn = document.getElementById("themeToggle");
  const homeRoot = document.getElementById("homeRoot");
  const THEME_KEY = "uiseong-theme";
  const VIEW_KEY = "uiseong-view";
  function applyTheme(theme) {
    const dark = theme === "dark";
    document.documentElement.setAttribute("data-theme", dark ? "dark" : "light");
    if (themeBtn) {
      themeBtn.textContent = dark ? "라이트 모드" : "다크 모드";
      themeBtn.setAttribute("aria-pressed", dark ? "true" : "false");
    }
  }
  function applyView(view) {
    const home = view === "home";
    document.documentElement.setAttribute("data-view", home ? "home" : "dashboard");
    if (homeRoot) homeRoot.hidden = !home;
    /* 달력 열림 ↔ 홈, 달력 닫힘 ↔ 대시보드 */
    const cal = document.getElementById("calShell");
    const calToggle = document.getElementById("calToggle");
    if (cal) {
      cal.classList.toggle("is-open", home);
      if (calToggle) {
        calToggle.setAttribute("aria-expanded", home ? "true" : "false");
        calToggle.title = home ? "달력 접기" : "달력 펼치기";
      }
    }
    requestAnimationFrame(() => alignHomeWeather());
  }
  applyTheme(localStorage.getItem(THEME_KEY) === "dark" ? "dark" : "light");
  applyView(localStorage.getItem(VIEW_KEY) === "home" ? "home" : "dashboard");
  /* 초기 상태 적용 후 전환 애니메이션 다시 켬 */
  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      document.documentElement.classList.remove("boot");
      alignHomeWeather();
    });
  });
  if (themeBtn) {
    themeBtn.addEventListener("click", () => {
      const next =
        document.documentElement.getAttribute("data-theme") === "dark"
          ? "light"
          : "dark";
      localStorage.setItem(THEME_KEY, next);
      applyTheme(next);
    });
  }

  const homeTodayLabel = document.getElementById("homeTodayLabel");
  if (homeTodayLabel) {
    const now = new Date();
    homeTodayLabel.textContent = `${now.getFullYear()}.${String(
      now.getMonth() + 1
    ).padStart(2, "0")}.${String(now.getDate()).padStart(2, "0")}`;
  }

  if (!shell || !toggle || !gridEl) return;

  const LABEL_COLORS = {
    의성: "#ff0000",
    안계: "#ffd000",
    대행: "#0000ff",
    시설운영: "#149c1b",
    상수도: "#0099ff",
    하수도: "#6d6d6d",
    관리: "#ff4800",
    소장님: "#c0c0c0",
  };
  const LABEL_OPTIONS = Object.keys(LABEL_COLORS);
  const SCHEDULE_API = "http://dggs.kr/water_uiseong/selectScheduleList.do";
  const SCHEDULE_LOCAL = "./data/schedule.json";
  const SCHEDULE_STORE = "uiseong-schedule-list";
  const HOLIDAY_API =
    "https://www.googleapis.com/calendar/v3/calendars/ko.south_korea%23holiday%40group.v.calendar.google.com/events?key=AIzaSyAygAL_89eVEwRa4xF28Lh5rlBrnz3g4PM&singleEvents=true&maxResults=9999";
  const CELL_EVENT_MAX = 3;

  let view = new Date();
  view.setDate(1);
  const today = new Date();
  let selected = null;
  let scheduleList = [];
  let holidayMap = {};
  let popDate = null;
  let editingKey = null;

  function pad2(n) {
    return String(n).padStart(2, "0");
  }
  function ymd(y, m, d) {
    return `${y}-${pad2(m + 1)}-${pad2(d)}`;
  }
  function escapeHtml(s) {
    return String(s ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }
  function labelColor(label) {
    return LABEL_COLORS[label] || "#8899aa";
  }
  function eventsOnDate(dateStr) {
    return scheduleList.filter((ev) => {
      const start = ev.startDate;
      if (!start) return false;
      const end = ev.endDate || ev.startDate;
      return dateStr >= start && dateStr <= end;
    });
  }
  function cellEventsHtml(dateStr) {
    const holiday = holidayMap[dateStr];
    const items = eventsOnDate(dateStr);
    const show = items.slice(0, CELL_EVENT_MAX);
    const rest = items.length - show.length;
    const parts = [];
    if (holiday) {
      parts.push(`<span class="cal-day-holiday">${escapeHtml(holiday)}</span>`);
    }
    show.forEach((ev) => {
      const label = ev.label || "";
      const content = ev.content || "";
      const full = [label, content].filter(Boolean).join(" · ");
      const badgeHtml = label
        ? `<span class="cal-day-chip-badge" style="background:${labelColor(label)}">${escapeHtml(label)}</span>`
        : "";
      const bodyHtml = content
        ? `<span class="cal-day-chip-body">${escapeHtml(content)}</span>`
        : "";
      parts.push(
        `<span class="cal-day-chip" title="${escapeHtml(full)}">${badgeHtml}${bodyHtml}</span>`
      );
    });
    if (rest > 0) {
      parts.push(`<span class="cal-day-more">+${rest}</span>`);
    }
    if (!parts.length) return "";
    return `<span class="cal-day-events">${parts.join("")}</span>`;
  }
  function syncHomeDateLabel() {
    const homeLabel = document.getElementById("homeTodayLabel");
    if (!homeLabel) return;
    const ref = selected || {
      y: today.getFullYear(),
      m: today.getMonth(),
      d: today.getDate(),
    };
    homeLabel.textContent = `${ref.y}.${pad2(ref.m + 1)}.${pad2(ref.d)}`;
  }

  const calPop = document.createElement("div");
  calPop.className = "cal-pop";
  calPop.id = "calPop";
  calPop.hidden = true;
  calPop.innerHTML = `
    <div class="cal-pop-backdrop" data-cal-pop-close></div>
    <div class="cal-pop-panel" role="dialog" aria-modal="true" aria-labelledby="calPopTitle">
      <div class="cal-pop-head">
        <strong id="calPopTitle">일정</strong>
        <button type="button" class="cal-pop-close" data-cal-pop-close aria-label="닫기">×</button>
      </div>
      <div class="cal-pop-body" id="calPopBody"></div>
    </div>
  `;
  document.body.appendChild(calPop);
  const calPopTitle = calPop.querySelector("#calPopTitle");
  const calPopBody = calPop.querySelector("#calPopBody");

  function persistSchedule() {
    try {
      localStorage.setItem(SCHEDULE_STORE, JSON.stringify(scheduleList));
    } catch (_) {
      /* ignore */
    }
  }

  function nextScheduleKey() {
    const max = scheduleList.reduce((n, ev) => Math.max(n, Number(ev.scheduleKey) || 0), 0);
    return max + 1;
  }

  function closeCalPop() {
    calPop.hidden = true;
    calPopBody.innerHTML = "";
    popDate = null;
    editingKey = null;
    selected = null;
    render();
  }

  function labelSelectHtml(selectedLabel) {
    return LABEL_OPTIONS.map(
      (l) =>
        `<option value="${escapeHtml(l)}"${l === selectedLabel ? " selected" : ""}>${escapeHtml(l)}</option>`
    ).join("");
  }

  function formHtml(mode, ev) {
    const label = ev?.label || "의성";
    const content = ev?.content || "";
    const key = ev?.scheduleKey ?? "";
    return `
      <form class="cal-pop-form" data-cal-form="${mode}" data-key="${escapeHtml(String(key))}">
        <label>구분
          <select name="label">${labelSelectHtml(label)}</select>
        </label>
        <label>내용
          <input name="content" type="text" required maxlength="120" value="${escapeHtml(content)}" placeholder="일정 내용" />
        </label>
        <div class="cal-pop-form-actions">
          <button type="button" data-cal-form-cancel>취소</button>
          <button type="submit">${mode === "edit" ? "저장" : "추가"}</button>
        </div>
      </form>`;
  }

  function renderCalPop() {
    if (!popDate) return;
    const { y, m, d } = popDate;
    const dateStr = ymd(y, m, d);
    const holiday = holidayMap[dateStr];
    const items = eventsOnDate(dateStr);
    calPopTitle.textContent = `${y}년 ${m + 1}월 ${d}일`;
    const parts = [];
    if (holiday) {
      parts.push(`<p class="cal-pop-holiday">${escapeHtml(holiday)}</p>`);
    }
    if (editingKey === "new") {
      parts.push(formHtml("add", { label: "의성", content: "", startDate: dateStr }));
    } else if (!items.length) {
      parts.push(`<p class="cal-pop-empty">${holiday ? "" : "등록된 일정이 없습니다."}</p>`);
    } else {
      items.forEach((ev) => {
        if (editingKey != null && String(ev.scheduleKey) === String(editingKey)) {
          parts.push(formHtml("edit", ev));
          return;
        }
        parts.push(`
          <div class="cal-pop-row" data-key="${escapeHtml(String(ev.scheduleKey))}">
            <span class="cal-pop-label" style="background:${labelColor(ev.label)}">${escapeHtml(ev.label || "")}</span>
            <span class="cal-pop-text">${escapeHtml(ev.content || "")}</span>
            <div class="cal-pop-actions">
              <button type="button" class="cal-pop-act" data-cal-edit="${escapeHtml(String(ev.scheduleKey))}">수정</button>
              <button type="button" class="cal-pop-act is-danger" data-cal-del="${escapeHtml(String(ev.scheduleKey))}">삭제</button>
            </div>
          </div>`);
      });
    }
    if (editingKey == null) {
      parts.push(`<div class="cal-pop-foot"><button type="button" class="cal-pop-add" data-cal-add>일정 추가</button></div>`);
    }
    calPopBody.innerHTML = parts.join("");
    calPop.hidden = false;
  }

  function openCalPop(y, m, d) {
    popDate = { y, m, d };
    editingKey = null;
    renderCalPop();
  }

  calPop.addEventListener("click", (e) => {
    if (e.target.closest("[data-cal-pop-close]")) {
      closeCalPop();
      return;
    }
    const addBtn = e.target.closest("[data-cal-add]");
    if (addBtn) {
      editingKey = "new";
      renderCalPop();
      return;
    }
    const cancelBtn = e.target.closest("[data-cal-form-cancel]");
    if (cancelBtn) {
      editingKey = null;
      renderCalPop();
      return;
    }
    const editBtn = e.target.closest("[data-cal-edit]");
    if (editBtn) {
      editingKey = editBtn.getAttribute("data-cal-edit");
      renderCalPop();
      return;
    }
    const delBtn = e.target.closest("[data-cal-del]");
    if (delBtn) {
      const key = delBtn.getAttribute("data-cal-del");
      if (!confirm("이 일정을 삭제할까요?")) return;
      scheduleList = scheduleList.filter((ev) => String(ev.scheduleKey) !== String(key));
      persistSchedule();
      editingKey = null;
      render();
      renderCalPop();
      window.dispatchEvent(new CustomEvent("uiseong-schedule-changed"));
    }
  });

  calPop.addEventListener("submit", (e) => {
    const form = e.target.closest("[data-cal-form]");
    if (!form || !popDate) return;
    e.preventDefault();
    const fd = new FormData(form);
    const label = String(fd.get("label") || "의성");
    const content = String(fd.get("content") || "").trim();
    if (!content) return;
    const dateStr = ymd(popDate.y, popDate.m, popDate.d);
    const mode = form.getAttribute("data-cal-form");
    if (mode === "edit") {
      const key = form.getAttribute("data-key");
      scheduleList = scheduleList.map((ev) =>
        String(ev.scheduleKey) === String(key) ? { ...ev, label, content } : ev
      );
    } else {
      scheduleList = [
        {
          scheduleKey: nextScheduleKey(),
          startDate: dateStr,
          endDate: dateStr,
          label,
          content,
          createDate: new Date().toISOString(),
        },
        ...scheduleList,
      ];
    }
    persistSchedule();
    editingKey = null;
    render();
    renderCalPop();
    window.dispatchEvent(new CustomEvent("uiseong-schedule-changed"));
  });

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !calPop.hidden) closeCalPop();
  });

  toggle.addEventListener("click", () => {
    const next = shell.classList.contains("is-open") ? "dashboard" : "home";
    localStorage.setItem(VIEW_KEY, next);
    applyView(next);
  });

  function render() {
    const y = view.getFullYear();
    const m = view.getMonth();
    titleEl.textContent = `${y}년 ${m + 1}월`;

    const firstDow = new Date(y, m, 1).getDay();
    const daysInMonth = new Date(y, m + 1, 0).getDate();
    const prevDays = new Date(y, m, 0).getDate();
    const now = new Date();

    const cells = [];
    for (let i = 0; i < 42; i++) {
      let day;
      let cellMonth = m;
      let cellYear = y;
      let muted = false;

      if (i < firstDow) {
        day = prevDays - firstDow + i + 1;
        cellMonth = m - 1;
        if (cellMonth < 0) {
          cellMonth = 11;
          cellYear = y - 1;
        }
        muted = true;
      } else if (i >= firstDow + daysInMonth) {
        day = i - firstDow - daysInMonth + 1;
        cellMonth = m + 1;
        if (cellMonth > 11) {
          cellMonth = 0;
          cellYear = y + 1;
        }
        muted = true;
      } else {
        day = i - firstDow + 1;
      }

      const dow = i % 7;
      const dateStr = ymd(cellYear, cellMonth, day);
      const isHoliday = Boolean(holidayMap[dateStr]);
      const isToday =
        day === now.getDate() &&
        cellMonth === now.getMonth() &&
        cellYear === now.getFullYear();
      const isSelected =
        selected &&
        selected.y === cellYear &&
        selected.m === cellMonth &&
        selected.d === day;

      cells.push(
        `<button type="button" class="cal-day${muted ? " is-muted" : ""}${
          isToday ? " is-today" : ""
        }${isSelected ? " is-selected" : ""}${dow === 0 ? " is-sun" : ""}${
          dow === 6 ? " is-sat" : ""
        }${isHoliday ? " is-holiday" : ""}" data-y="${cellYear}" data-m="${cellMonth}" data-d="${day}" ${
          muted ? "disabled" : ""
        }><span class="cal-day-num">${day}</span>${cellEventsHtml(dateStr)}</button>`
      );
    }

    gridEl.innerHTML = cells.join("");
    syncHomeDateLabel();
  }

  gridEl.addEventListener("click", (e) => {
    const btn = e.target.closest(".cal-day");
    if (!btn || btn.disabled) return;
    selected = {
      y: Number(btn.dataset.y),
      m: Number(btn.dataset.m),
      d: Number(btn.dataset.d),
    };
    render();
    openCalPop(selected.y, selected.m, selected.d);
  });

  prevBtn.addEventListener("click", () => {
    view.setMonth(view.getMonth() - 1);
    render();
    loadHolidaysForView();
  });

  nextBtn.addEventListener("click", () => {
    view.setMonth(view.getMonth() + 1);
    render();
    loadHolidaysForView();
  });

  async function loadSchedule() {
    const saved = localStorage.getItem(SCHEDULE_STORE);
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length) {
          scheduleList = parsed;
          render();
          return;
        }
      } catch (_) {
        /* fall through */
      }
    }
    try {
      const res = await fetch(SCHEDULE_API, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{}",
      });
      if (!res.ok) throw new Error("api");
      const json = await res.json();
      scheduleList = json?.dataMap?.scheduleList || [];
    } catch (_) {
      try {
        const res = await fetch(SCHEDULE_LOCAL);
        const json = await res.json();
        scheduleList = json?.dataMap?.scheduleList || [];
      } catch (err) {
        scheduleList = [];
      }
    }
    persistSchedule();
    render();
  }

  async function loadHolidaysForView() {
    const y = view.getFullYear();
    const m = view.getMonth();
    const start = new Date(y, m, 1);
    start.setDate(start.getDate() - start.getDay());
    const end = new Date(y, m + 1, 0);
    end.setDate(end.getDate() + (6 - end.getDay()) + 1);
    const toParam = (d) =>
      encodeURIComponent(
        `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}T00:00:00+09:00`
      );
    try {
      const url = `${HOLIDAY_API}&timeMin=${toParam(start)}&timeMax=${toParam(end)}`;
      const res = await fetch(url);
      if (!res.ok) return;
      const json = await res.json();
      (json.items || []).forEach((it) => {
        const day = it.start?.date;
        if (!day) return;
        holidayMap[day] = (it.summary || "공휴일").replace(/\(.*?\)/g, "").trim();
      });
      render();
    } catch (_) {
      /* ignore */
    }
  }

  render();
  loadSchedule();
  loadHolidaysForView();

  /* 상단 GNB — 실시스템(total) 화면으로 바로 이동 (모달 없음) */
  const DGGS = "http://dggs.kr/water_uiseong/total/main";
  function iconSvg(name) {
    const inner =
      window.UiseongIcons?.iconHtml(name, "ui-icon") ||
      `<span class="ui-icon" style="--ico:url('./assets/icons/droplets.svg')" aria-hidden="true"></span>`;
    return `<span class="shortcut-icon" aria-hidden="true">${inner}</span>`;
  }


  /* 대시보드 — GNB 선택 시 꺾인 패널 하단 바로가기 */
  const DASH_PANEL_MENUS = {
    "water-manage": [
      { label: "상수관망", href: `${DGGS}/mapMain/wtl_pipe_lm_etc` },
      { label: "상수공사대장", href: `${DGGS}/mapMain/wtl_cons_as` },
      { label: "상수민원", href: "http://dggs.kr/water_uiseong/water/main/mapMain/complaint_wtl" },
      { label: "급수공사", href: `${DGGS}/mapMain/uiseong_water_supply` },
      { label: "연속주제지적도", href: `${DGGS}/mapMain/wtl_pipe_lm_etc` },
    ],
    "sewer-manage": [
      { label: "하수관망", href: `${DGGS}/mapMain/swl_pipe_lm_etc` },
      { label: "하수공사대장", href: `${DGGS}/mapMain/swl_cons_as` },
      { label: "하수민원", href: `${DGGS}/mapMain/complaint` },
      { label: "원인자부담금", href: `${DGGS}/mapMain/sewer_fee` },
      { label: "연속주제지적도", href: `${DGGS}/mapMain/wtl_pipe_lm_etc` },
    ],
    "work-manage": [
      { label: "예산집행현황", href: `${DGGS}/workMain/executionStatus` },
      { label: "정수장일보", href: `${DGGS}/workMain/documents` },
      { label: "인수인계", href: `${DGGS}/workMain/documents` },
      { label: "열람 자료", href: `${DGGS}/workMain/documents` },
      { label: "부서별 업무자료", href: `${DGGS}/workMain/documents` },
    ],
  };

  function bindDashPanelShortcuts() {
    const root = document.getElementById("dashGnb");
    const dashRoot = document.getElementById("dashRoot");
    const shortcutRow = document.getElementById("shortcutRow");
    const heroShapeImg = document.querySelector(".hero-shape");
    const heroTabFill = document.getElementById("heroTabFill");
    if (!root || !dashRoot || !shortcutRow) return;

    let activeId = null;
    const HERO_LEFT = 10;
    /* Figma 17878:29226 — r=9 모서리, 어깨 y=78, 본문 상단 y=87 */
    const TAB_R = 9;
    const SHOULDER_Y = 78;
    const BODY_TOP_Y = 87;

    const round = (n) => Math.round(n * 10) / 10;

    /** 메뉴 열림: Figma Vector1 마스크 — 로고탭 없음 + 선택 메뉴 꺾인 탭 */
    const buildOpenGeometry = (tabLeft, tabRight) => {
      if (tabLeft == null || tabRight == null) return null;
      const localL = round(tabLeft - HERO_LEFT);
      const localR = round(tabRight - HERO_LEFT);
      /* 탭 윗면(평평한 구간) = GNB 헤드 폭. 바깥 곡선은 Figma와 동일 ±9 */
      const tL = round(Math.max(TAB_R * 2 + 2, localL));
      const tR = round(Math.max(tL + 48, localR));
      const outerL = round(tL - TAB_R);
      const outerR = round(tR + TAB_R);
      const approachL = round(outerL - TAB_R);
      const connectR = round(outerR + TAB_R);
      const s = SHOULDER_Y;
      const bt = BODY_TOP_Y;
      /* Figma r=9 cubic: 가로 접선 4.9706, 세로 접선 4.0294 */
      const hx = 4.9706;
      const vy = 4.0294;
      /* Figma 17878:29226: …H290 C→299,69 V9 C→308,0 H459 C→468,9 V69 C→477,78… */
      const panelPath = [
        `M1890 285H10C4.47715 285 0 280.5228 0 276`,
        `V${bt}C0 82.0294 4.47715 ${s} 10 ${s}`,
        `H${approachL}C${round(approachL + hx)} ${s} ${outerL} ${round(s - vy)} ${outerL} 69`,
        `V9C${outerL} ${vy} ${round(tL - hx)} 0 ${tL} 0`,
        `H${tR}C${round(tR + hx)} 0 ${outerR} ${vy} ${outerR} 9`,
        `V69C${outerR} ${round(s - vy)} ${round(connectR - hx)} ${s} ${connectR} ${s}`,
        `H1890C1895.5228 ${s} 1900 82.4772 1900 ${bt}`,
        `V276C1900 280.5228 1895.5228 285 1890 285Z`,
      ].join("");
      /* 탭·본문 모두 사진 마스크만 — 단색 채우기 없음 */
      return { panelPath };
    };

    const applyHeroPath = (d) => {
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" preserveAspectRatio="none" width="1900" height="285" viewBox="0 0 1900 285" fill="none"><path fill="#fff" d="${d}"/></svg>`;
      const strokeSvg = `<svg xmlns="http://www.w3.org/2000/svg" preserveAspectRatio="none" width="1900" height="285" viewBox="0 0 1900 285" fill="none"><path fill="none" stroke="#C5D6E4" stroke-width="1" d="${d}"/></svg>`;
      const maskUrl = `url("data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}")`;
      const deco = document.querySelector(".hero-deco");
      if (deco) {
        deco.style.webkitMaskImage = maskUrl;
        deco.style.maskImage = maskUrl;
        deco.style.webkitMaskSize = "100% 100%";
        deco.style.maskSize = "100% 100%";
        deco.style.webkitMaskRepeat = "no-repeat";
        deco.style.maskRepeat = "no-repeat";
        deco.style.webkitMaskMode = "alpha";
        deco.style.maskMode = "alpha";
      }
      if (heroShapeImg) {
        heroShapeImg.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(strokeSvg)}`;
      }
      /* 남색 탭 오버레이 사용 안 함 — 마스크 안 사진만 노출 */
      if (heroTabFill) {
        heroTabFill.hidden = true;
        heroTabFill.removeAttribute("src");
      }
    };

    /** 닫힘: CSS 기본 마스크·외곽선 복구 */
    const restoreDefaultMask = () => {
      const deco = document.querySelector(".hero-deco");
      if (deco) {
        deco.style.webkitMaskImage = "";
        deco.style.maskImage = "";
        deco.style.webkitMaskSize = "";
        deco.style.maskSize = "";
        deco.style.webkitMaskRepeat = "";
        deco.style.maskRepeat = "";
      }
      if (heroShapeImg) {
        heroShapeImg.src = "./assets/hero-shape.svg?v=stroke0";
      }
      if (heroTabFill) {
        heroTabFill.hidden = true;
        heroTabFill.removeAttribute("src");
      }
    };

    const frameRectOf = (el) => {
      const frame = document.querySelector(".frame");
      if (!frame || !el) return null;
      const fr = frame.getBoundingClientRect();
      const er = el.getBoundingClientRect();
      const scale = fr.width / 1920 || 1;
      return {
        left: (er.left - fr.left) / scale,
        right: (er.right - fr.left) / scale,
      };
    };

    const renderPanelShortcuts = (items) => {
      shortcutRow.innerHTML = items
        .map(
          (it) =>
            `<a class="box white shortcut shortcut-item" href="${it.href}" target="_blank" rel="noopener noreferrer" data-name="${it.label}"><span class="shortcut-stack">${iconSvg(
              it.label
            )}<strong>${it.label}</strong></span></a>`
        )
        .join("");
    };

    const closePanel = () => {
      activeId = null;
      root.querySelectorAll("[data-nav-menu]").forEach((btn) => {
        btn.classList.remove("is-open");
        btn.setAttribute("aria-expanded", "false");
      });
      dashRoot.classList.remove("is-hero-menu-open");
      dashRoot.removeAttribute("data-hero-menu");
      shortcutRow.hidden = true;
      shortcutRow.innerHTML = "";
      restoreDefaultMask();
    };

    const openPanel = (menuId, anchorEl) => {
      const items = DASH_PANEL_MENUS[menuId];
      if (!items?.length) return;
      activeId = menuId;
      root.querySelectorAll("[data-nav-menu]").forEach((btn) => {
        const on = btn.getAttribute("data-nav-menu") === menuId;
        btn.classList.toggle("is-open", on);
        btn.setAttribute("aria-expanded", on ? "true" : "false");
      });
      const head = anchorEl?.closest(".nav-item-head") || anchorEl;
      const box = frameRectOf(head);
      const geo = box ? buildOpenGeometry(box.left, box.right) : null;
      if (geo) applyHeroPath(geo.panelPath);
      dashRoot.setAttribute("data-hero-menu", menuId);
      renderPanelShortcuts(items);
      shortcutRow.hidden = false;
      requestAnimationFrame(() => dashRoot.classList.add("is-hero-menu-open"));
    };

    root.querySelectorAll("[data-nav-menu]").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        const menuId = btn.getAttribute("data-nav-menu");
        if (!menuId) return;
        const head = btn.closest(".nav-item-head") || btn;
        if (activeId === menuId) closePanel();
        else openPanel(menuId, head);
      });
    });

    /* 의성군 브랜드 — 메뉴 닫고 기본 히어로(행복한 군민…) 복귀 */
    const brandHome = document.getElementById("brandHomeBtn");
    if (brandHome) {
      brandHome.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (activeId) closePanel();
      });
    }

    shortcutRow.addEventListener("click", (e) => {
      const item = e.target.closest(".shortcut-item");
      if (!item) return;
      e.stopPropagation();
    });

    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") closePanel();
    });

    restoreDefaultMask();
  }

  bindDashPanelShortcuts();

  /* 홈 — 상수/하수/업무관리 아코디언, 자산관리는 외부링크·배경 유지 */
  function bindHomeQuickMenus() {
    const homeRootEl = document.getElementById("homeRoot");
    const quickRoot = document.getElementById("homeQuick");
    if (!homeRootEl || !quickRoot) return;

    let activeId = null;

    const fillAccordions = () => {
      quickRoot.querySelectorAll(".home-acc[data-acc]").forEach((acc) => {
        const id = acc.getAttribute("data-acc");
        const items = DASH_PANEL_MENUS[id];
        if (!items?.length) {
          acc.innerHTML = "";
          return;
        }
        acc.innerHTML = items
          .map(
            (it) =>
              `<a class="nav-mega-link" href="${it.href}" target="_blank" rel="noopener noreferrer">${it.label}</a>`
          )
          .join("");
      });
    };

    fillAccordions();

    const closePanel = () => {
      activeId = null;
      quickRoot.querySelectorAll("[data-nav-menu]").forEach((btn) => {
        btn.classList.remove("is-open");
        btn.setAttribute("aria-expanded", "false");
      });
      quickRoot.querySelectorAll(".home-acc").forEach((acc) => {
        acc.hidden = true;
      });
      homeRootEl.classList.remove("is-home-menu-open");
      homeRootEl.removeAttribute("data-home-menu");
    };

    const openPanel = (menuId) => {
      if (!DASH_PANEL_MENUS[menuId]?.length) return;
      activeId = menuId;
      quickRoot.querySelectorAll("[data-nav-menu]").forEach((btn) => {
        const on = btn.getAttribute("data-nav-menu") === menuId;
        btn.classList.toggle("is-open", on);
        /* 상수·하수·업무관리는 한 번에 같이 펼침 */
        btn.setAttribute("aria-expanded", "true");
      });
      quickRoot.querySelectorAll(".home-acc").forEach((acc) => {
        acc.hidden = false;
      });
      homeRootEl.setAttribute("data-home-menu", menuId);
      homeRootEl.classList.add("is-home-menu-open");
    };

    quickRoot.querySelectorAll("[data-nav-menu]").forEach((btn) => {
      btn.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        const menuId = btn.getAttribute("data-nav-menu");
        if (!menuId) return;
        if (activeId === menuId) closePanel();
        else openPanel(menuId);
      });
    });

    quickRoot.querySelectorAll("[data-nav-direct]").forEach((link) => {
      link.addEventListener("click", () => {
        if (activeId) closePanel();
      });
    });

    quickRoot.addEventListener("click", (e) => {
      if (e.target.closest(".home-acc .nav-mega-link")) e.stopPropagation();
    });

    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && activeId) closePanel();
    });
  }

  bindHomeQuickMenus();

  document.querySelectorAll(".energy-periods").forEach((energyPeriods) => {
    energyPeriods.addEventListener("click", (e) => {
      const btn = e.target.closest(".energy-period");
      if (!btn) return;
      energyPeriods.querySelectorAll(".energy-period").forEach((el) => {
        el.classList.toggle("is-active", el === btn);
      });
    });
  });

  /* 상단 에너지 사용량 통계 | 유수량 통계 */
  document.querySelectorAll(".energy-stat-tabs").forEach((tabs) => {
    tabs.addEventListener("click", (e) => {
      const btn = e.target.closest(".energy-stat-tab");
      if (!btn) return;
      tabs.querySelectorAll(".energy-stat-tab").forEach((el) => {
        const on = el === btn;
        el.classList.toggle("is-active", on);
        el.setAttribute("aria-selected", on ? "true" : "false");
      });
      const panel = tabs.closest(".energy-panel, .home-side-energy");
      const unit = panel?.querySelector(".energy-unit, .home-energy-unit");
      const footSmall = panel?.querySelector(".energy-foot small, .home-energy-foot small");
      const isFlow = btn.getAttribute("data-stat") === "flow";
      if (unit) unit.textContent = isFlow ? "(단위: ㎥)" : "(단위: kWh)";
      if (footSmall) footSmall.textContent = isFlow ? "㎥" : "kWh";
    });
  });

  /* 의성 날씨 — 네이버 메인형 (Open-Meteo) */
  const weatherIcon = document.getElementById("weatherIcon");
  const weatherTemp = document.getElementById("weatherTemp");
  const weatherDesc = document.getElementById("weatherDesc");
  const weatherLow = document.getElementById("weatherLow");
  const weatherHigh = document.getElementById("weatherHigh");
  const weatherDust = document.getElementById("weatherDust");
  const homeWeatherIcon = document.getElementById("homeWeatherIcon");
  const homeWeatherTemp = document.getElementById("homeWeatherTemp");
  const homeWeatherDesc = document.getElementById("homeWeatherDesc");
  const homeWeatherDust = document.getElementById("homeWeatherDust");
  const homeWeatherLow = document.getElementById("homeWeatherLow");
  const homeWeatherHigh = document.getElementById("homeWeatherHigh");

  /* 채우기 도형만 사용 — stroke 햇살은 작게 보면 깨져 보임 */
  const WEATHER_SVG = {
    sun: `<svg viewBox="0 0 64 64" aria-hidden="true">
      <g fill="#ffcc33">
        <circle cx="32" cy="32" r="12"/>
        <rect x="30" y="5" width="4" height="9" rx="2"/>
        <rect x="30" y="5" width="4" height="9" rx="2" transform="rotate(45 32 32)"/>
        <rect x="30" y="5" width="4" height="9" rx="2" transform="rotate(90 32 32)"/>
        <rect x="30" y="5" width="4" height="9" rx="2" transform="rotate(135 32 32)"/>
        <rect x="30" y="5" width="4" height="9" rx="2" transform="rotate(180 32 32)"/>
        <rect x="30" y="5" width="4" height="9" rx="2" transform="rotate(225 32 32)"/>
        <rect x="30" y="5" width="4" height="9" rx="2" transform="rotate(270 32 32)"/>
        <rect x="30" y="5" width="4" height="9" rx="2" transform="rotate(315 32 32)"/>
      </g>
    </svg>`,
    cloud: `<svg viewBox="0 0 64 64" aria-hidden="true">
      <path fill="#8eb4d4" d="M20 48h26a10 10 0 0 0 .8-19.95A13.5 13.5 0 0 0 20.2 32 8.5 8.5 0 0 0 20 48z"/>
    </svg>`,
    sunCloud: `<svg viewBox="0 0 64 64" aria-hidden="true">
      <circle cx="44" cy="20" r="11" fill="#ffcc33"/>
      <path fill="#8eb4d4" d="M12 50h34a11 11 0 0 0 1.1-21.9A14.5 14.5 0 0 0 13 33 9 9 0 0 0 12 50z"/>
    </svg>`,
    rain: `<svg viewBox="0 0 64 64" aria-hidden="true">
      <path fill="#8eb4d4" d="M16 38h28a9 9 0 0 0 1-18A13 13 0 0 0 15.5 24 8 8 0 0 0 16 38z"/>
      <g fill="#4a90d9"><rect x="22" y="42" width="3.5" height="10" rx="1.75"/><rect x="30" y="42" width="3.5" height="10" rx="1.75"/><rect x="38" y="42" width="3.5" height="10" rx="1.75"/></g>
    </svg>`,
    snow: `<svg viewBox="0 0 64 64" aria-hidden="true">
      <path fill="#8eb4d4" d="M16 36h28a9 9 0 0 0 1-18A13 13 0 0 0 15.5 22 8 8 0 0 0 16 36z"/>
      <g fill="#6ba3d4"><circle cx="24" cy="44" r="2.4"/><circle cx="32" cy="48" r="2.4"/><circle cx="40" cy="44" r="2.4"/></g>
    </svg>`,
    fog: `<svg viewBox="0 0 64 64" aria-hidden="true">
      <g fill="#8eb4d4" fill-opacity=".95"><rect x="12" y="20" width="40" height="4" rx="2"/><rect x="10" y="30" width="44" height="4" rx="2"/><rect x="14" y="40" width="36" height="4" rx="2"/></g>
    </svg>`,
    storm: `<svg viewBox="0 0 64 64" aria-hidden="true">
      <path fill="#8eb4d4" d="M16 34h28a9 9 0 0 0 1-18A13 13 0 0 0 15.5 20 8 8 0 0 0 16 34z"/>
      <path fill="#ffcc33" d="M34 36h-8l6 10h-6l10 14-2-12h8z"/>
    </svg>`,
  };

  function weatherFromCode(code) {
    if (code === 0) return { desc: "맑음", icon: "sun" };
    if (code === 1) return { desc: "대체로 맑음", icon: "sunCloud" };
    if (code === 2) return { desc: "구름많음", icon: "sunCloud" };
    if (code === 3) return { desc: "흐림", icon: "cloud" };
    if (code === 45 || code === 48) return { desc: "안개", icon: "fog" };
    if ([51, 53, 55, 56, 57, 61, 63, 65, 66, 67, 80, 81, 82].includes(code))
      return { desc: "비", icon: "rain" };
    if ([71, 73, 75, 77, 85, 86].includes(code)) return { desc: "눈", icon: "snow" };
    if ([95, 96, 99].includes(code)) return { desc: "뇌우", icon: "storm" };
    return { desc: "날씨 정보", icon: "cloud" };
  }

  function dustLevel(pm, type) {
    if (pm == null || Number.isNaN(pm)) return { label: "—", cls: "dust-good" };
    if (type === "pm10") {
      if (pm <= 30) return { label: "좋음", cls: "dust-good" };
      if (pm <= 80) return { label: "보통", cls: "dust-normal" };
      if (pm <= 150) return { label: "나쁨", cls: "dust-bad" };
      return { label: "매우나쁨", cls: "dust-verybad" };
    }
    if (pm <= 15) return { label: "좋음", cls: "dust-good" };
    if (pm <= 35) return { label: "보통", cls: "dust-normal" };
    if (pm <= 75) return { label: "나쁨", cls: "dust-bad" };
    return { label: "매우나쁨", cls: "dust-verybad" };
  }

  async function loadWeather() {
    if (!weatherTemp || !weatherDesc) return;
    try {
      const forecastUrl =
        "https://api.open-meteo.com/v1/forecast?latitude=36.3527&longitude=128.6978&current=temperature_2m,weather_code&daily=temperature_2m_max,temperature_2m_min,weather_code&timezone=Asia%2FSeoul&forecast_days=1";
      const airUrl =
        "https://air-quality-api.open-meteo.com/v1/air-quality?latitude=36.3527&longitude=128.6978&current=pm10,pm2_5";

      const [forecastRes, airRes] = await Promise.all([fetch(forecastUrl), fetch(airUrl)]);
      if (!forecastRes.ok) throw new Error("weather fetch failed");
      const data = await forecastRes.json();
      const air = airRes.ok ? await airRes.json() : null;

      const cur = data.current || {};
      const info = weatherFromCode(Number(cur.weather_code));
      const temp = Number(cur.temperature_2m);
      const tempText = Number.isFinite(temp) ? `${temp.toFixed(1)}°` : "—°";
      const iconHtml = WEATHER_SVG[info.icon] || WEATHER_SVG.cloud;
      weatherTemp.textContent = tempText;
      weatherDesc.textContent = info.desc;
      if (weatherIcon) weatherIcon.innerHTML = iconHtml;
      if (homeWeatherTemp) homeWeatherTemp.textContent = tempText;
      if (homeWeatherDesc) homeWeatherDesc.textContent = info.desc;
      if (homeWeatherIcon) homeWeatherIcon.innerHTML = iconHtml;

      const low = data.daily?.temperature_2m_min?.[0];
      const high = data.daily?.temperature_2m_max?.[0];
      if (weatherLow) weatherLow.textContent = low != null ? `${Math.round(low)}°` : "—°";
      if (weatherHigh) weatherHigh.textContent = high != null ? `${Math.round(high)}°` : "—°";
      if (homeWeatherLow) homeWeatherLow.textContent = low != null ? `${Math.round(low)}°` : "—°";
      if (homeWeatherHigh) homeWeatherHigh.textContent = high != null ? `${Math.round(high)}°` : "—°";

      const pm10 = dustLevel(air?.current?.pm10, "pm10");
      const pm25 = dustLevel(air?.current?.pm2_5, "pm25");
      if (weatherDust) {
        weatherDust.innerHTML = `<span>미세<em class="${pm10.cls}">${pm10.label}</em></span><span>초미세<em class="${pm25.cls}">${pm25.label}</em></span>`;
      }
      if (homeWeatherDust) {
        homeWeatherDust.innerHTML = `<span>미세<em class="${pm10.cls}">${pm10.label}</em></span><span>초미세<em class="${pm25.cls}">${pm25.label}</em></span>`;
      }
    } catch (_) {
      weatherTemp.textContent = "—°";
      weatherDesc.textContent = "날씨를 불러오지 못했습니다";
      if (weatherIcon) weatherIcon.innerHTML = WEATHER_SVG.cloud;
      if (homeWeatherTemp) homeWeatherTemp.textContent = "—°";
      if (homeWeatherDesc) homeWeatherDesc.textContent = "날씨를 불러오지 못했습니다";
      if (homeWeatherLow) homeWeatherLow.textContent = "—°";
      if (homeWeatherHigh) homeWeatherHigh.textContent = "—°";
      if (homeWeatherIcon) homeWeatherIcon.innerHTML = WEATHER_SVG.cloud;
      if (weatherLow) weatherLow.textContent = "—°";
      if (weatherHigh) weatherHigh.textContent = "—°";
    }
  }

  loadWeather().finally(() => alignHomeWeather());

  /* 오늘의 뉴스 — 연합뉴스 RSS (이미지 포함) */
  const newsBody = document.getElementById("newsBody");
  const newsTabs = document.getElementById("newsTabs");
  const newsCache = {};

  const NEWS_FEEDS = {
    business: "https://www.yna.co.kr/rss/economy.xml",
    entertainment: "https://www.yna.co.kr/rss/entertainment.xml",
    sports: "https://www.yna.co.kr/rss/sports.xml",
    game: "https://www.khgames.co.kr/rss/allArticle.xml",
  };

  function escapeHtml(str) {
    return String(str || "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function splitNewsTitle(raw) {
    const text = String(raw || "").trim();
    const idx = text.lastIndexOf(" - ");
    if (idx > 0) {
      return {
        title: text.slice(0, idx).trim(),
        source: text.slice(idx + 3).trim(),
      };
    }
    return { title: text, source: "뉴스" };
  }

  function newsImageUrl(item) {
    return (
      item.enclosure?.link ||
      item.enclosure?.thumbnail ||
      item.thumbnail ||
      item.enclosure?.media?.[0]?.link ||
      ""
    );
  }

  function formatNewsDate(pubDate) {
    const d = new Date(pubDate);
    if (Number.isNaN(d.getTime())) return "";
    const mm = String(d.getMonth() + 1).padStart(2, "0");
    const dd = String(d.getDate()).padStart(2, "0");
    return `${d.getFullYear()}.${mm}.${dd}`;
  }

  function renderNews(items) {
    if (!newsBody) return;
    const list = (items || []).slice(0, 8);
    if (!list.length) {
      newsBody.innerHTML = `<p class="news-error">표시할 뉴스가 없습니다</p>`;
      return;
    }

    const featureItems = list.slice(0, 3);
    const rowItems = list.slice(3, 8);

    const listHtml = rowItems
      .map((item) => {
        const { title, source } = splitNewsTitle(item.title);
        const date = formatNewsDate(item.pubDate);
        return `<a class="news-list-row" href="${escapeHtml(item.link)}" target="_blank" rel="noopener noreferrer">
          <span class="news-list-title">${escapeHtml(title)}</span>
          <span class="news-list-date">${escapeHtml(date || source)}</span>
        </a>`;
      })
      .join("");

    const featureHtml = featureItems
      .map((item) => {
        const { title, source } = splitNewsTitle(item.title);
        const img = newsImageUrl(item);
        const media = img
          ? `<img src="${escapeHtml(img)}" alt="" loading="lazy" />`
          : `<div class="news-thumb is-empty">${escapeHtml(source)}</div>`;
        return `<a class="news-feature" href="${escapeHtml(item.link)}" target="_blank" rel="noopener noreferrer">
          <div class="news-feature-media">${media}</div>
          <div class="news-feature-body">
            <p class="news-item-title">${escapeHtml(title)}</p>
            <p class="news-item-source">${escapeHtml(source)}</p>
          </div>
        </a>`;
      })
      .join("");

    newsBody.innerHTML = `${featureHtml}<div class="news-list">${listHtml}</div>`;
  }

  async function loadNews(cat) {
    if (!newsBody) return;
    if (newsCache[cat]) {
      renderNews(newsCache[cat]);
      return;
    }
    newsBody.innerHTML = `<p class="news-loading">뉴스를 불러오는 중…</p>`;
    try {
      const feed = encodeURIComponent(NEWS_FEEDS[cat] || NEWS_FEEDS.business);
      const res = await fetch(
        `https://api.rss2json.com/v1/api.json?rss_url=${feed}&count=8`
      );
      if (!res.ok) throw new Error("news fetch failed");
      const data = await res.json();
      if (data.status !== "ok") throw new Error(data.message || "news error");
      newsCache[cat] = data.items || [];
      renderNews(newsCache[cat]);
    } catch (_) {
      newsBody.innerHTML = `<p class="news-error">뉴스를 불러오지 못했습니다</p>`;
    }
  }

  if (newsTabs && newsBody) {
    newsTabs.addEventListener("click", (e) => {
      const btn = e.target.closest(".news-tab");
      if (!btn) return;
      newsTabs.querySelectorAll(".news-tab").forEach((el) => {
        el.classList.toggle("is-active", el === btn);
      });
      loadNews(btn.dataset.cat || "business");
    });
    loadNews("business");
  }

  const docsAccordions = [
    document.getElementById("docsAccordion"),
    document.getElementById("homeDocsAccordion"),
  ].filter(Boolean);

  if (docsAccordions.length) {
    const DOC_API =
      "http://dggs.kr/water_uiseong/uiseong/selectDocTypeGroupList.do";
    const DOC_FILES = {
      사무전결규정: [
        { title: "사무전결규정(개정)", date: "2026.11.18" },
        { title: "전결권한 위임 내규", date: "2026.09.02" },
        { title: "결재선 운영 지침", date: "2026.07.21" },
        { title: "전자결재 처리 요령", date: "2026.05.14" },
        { title: "서무 업무 전결표", date: "2026.03.08" },
      ],
      업무편람: [
        { title: "상하수도사업소 업무편람", date: "2026.10.30" },
        { title: "민원·현장대응 업무편람", date: "2026.06.12" },
      ],
    };
    const FALLBACK_TYPES = [
      { doc_type: "사무전결규정", cnt: 5 },
      { doc_type: "업무편람", cnt: 2 },
    ];

    function filesFor(type, cnt) {
      const list = DOC_FILES[type] || [];
      if (list.length) return list.slice(0, Math.max(cnt || list.length, 1));
      return Array.from({ length: Math.max(cnt || 1, 1) }, (_, i) => ({
        title: `${type} 자료 ${i + 1}`,
        date: "2026.01.01",
      }));
    }

    function docsHtml(types) {
      const sorted = [...types]
        .filter((t) => t.doc_type)
        .sort((a, b) => {
          const aEtc = a.doc_type === "기타";
          const bEtc = b.doc_type === "기타";
          if (aEtc !== bEtc) return aEtc ? 1 : -1;
          return a.doc_type.localeCompare(b.doc_type, "ko");
        });
      return sorted
        .map((t, i) => {
          const open = false;
          const files = filesFor(t.doc_type, t.cnt);
          const rows = files
            .map(
              (f) =>
                `<li><span class="board-title">${f.title}</span><time>${f.date}</time></li>`
            )
            .join("");
          return `<li class="docs-row${open ? " is-open" : ""}">
            <button type="button" class="docs-row-head" aria-expanded="${open ? "true" : "false"}">
              <span class="board-title">${t.doc_type}</span>
              <span class="docs-row-meta">
                <span class="docs-row-count">${t.cnt || files.length}</span>
                <i class="docs-row-chevron" aria-hidden="true"></i>
              </span>
            </button>
            <ul class="docs-row-files">${rows}</ul>
          </li>`;
        })
        .join("");
    }

    function renderDocs(types) {
      const html = docsHtml(types);
      docsAccordions.forEach((el) => {
        el.innerHTML = html;
      });
    }

    docsAccordions.forEach((root) => {
      root.addEventListener("click", (e) => {
        if (e.target.closest(".docs-row-files")) return;
        const trigger = e.target.closest(".docs-row-head");
        if (!trigger) return;
        const item = trigger.closest(".docs-row");
        if (!item) return;
        const willOpen = !item.classList.contains("is-open");
        root.querySelectorAll(".docs-row").forEach((el) => {
          const open = willOpen && el === item;
          el.classList.toggle("is-open", open);
          const btn = el.querySelector(".docs-row-head");
          if (btn) btn.setAttribute("aria-expanded", open ? "true" : "false");
        });
      });
    });

    renderDocs(FALLBACK_TYPES);
    fetch(DOC_API, {
      method: "POST",
      headers: { "Content-Type": "application/json;charset=UTF-8" },
      body: JSON.stringify({ doc_year: String(new Date().getFullYear()) }),
    })
      .then((r) => r.json())
      .then((data) => {
        if (data?.message !== "OK" || !Array.isArray(data.dataList)) return;
        const types = data.dataList
          .map((e) => ({
            doc_type: String(e.doc_type || "").trim(),
            cnt: Number(e.cnt) || 0,
          }))
          .filter((e) => e.doc_type);
        if (types.length) renderDocs(types);
      })
      .catch(() => {});
  }
})();
