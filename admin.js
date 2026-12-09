/* ==========================================================
   온담 한방찻집 — 관리자 페이지(admin.html) 스크립트
   - Supabase 주소·공개 키는 script.js 의 SUPABASE_URL / SUPABASE_KEY 를 함께 씁니다.
   - 사장님 계정으로 로그인한 경우에만 예약 명단을 불러옵니다.
     (누가 볼 수 있는지는 Supabase의 RLS 정책이 최종으로 막습니다)
   - 로그인 정보는 이 탭이 열려 있는 동안만 보관합니다(sessionStorage).
   ========================================================== */

(function () {
  const SESSION_KEY = "ondam-admin-session";
  const BASE = (typeof SUPABASE_URL === "string" ? SUPABASE_URL : "").replace(/\/$/, "");
  const KEY = typeof SUPABASE_KEY === "string" ? SUPABASE_KEY : "";

  const $ = (id) => document.getElementById(id);
  const loginView = $("login-view");
  const listView = $("list-view");
  const logoutBtn = $("logout-btn");
  const loginForm = $("login-form");
  const loginStatus = $("login-status");
  const listStatus = $("list-status");
  const listMeta = $("list-meta");
  const tbody = $("res-body");
  const refreshBtn = $("refresh-btn");
  const upcomingOnly = $("upcoming-only");
  const configStatus = $("config-status");

  let rows = [];

  /* ---------- 공통 ---------- */
  function setStatus(el, msg, type) {
    el.textContent = msg;
    el.className = "form-status" + (type ? ` is-${type}` : "");
  }

  function showView(name) {
    loginView.hidden = name !== "login";
    listView.hidden = name !== "list";
    logoutBtn.hidden = name !== "list";
  }

  function todayString() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  }

  const createdFmt = new Intl.DateTimeFormat("ko-KR", {
    timeZone: "Asia/Seoul",
    year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", hour12: false,
  });
  const WEEK = ["일", "월", "화", "수", "목", "금", "토"];

  function formatVisitDate(str) {
    if (!str) return "-";
    const [y, m, d] = str.split("-").map(Number);
    return `${str} (${WEEK[new Date(y, m - 1, d).getDay()]})`;
  }

  /* ---------- 로그인 정보 보관 ---------- */
  function loadSession() {
    try { return JSON.parse(sessionStorage.getItem(SESSION_KEY)); } catch (e) { return null; }
  }
  function saveSession(data) {
    const session = {
      access_token: data.access_token,
      refresh_token: data.refresh_token,
      expires_at: Date.now() + (data.expires_in || 3600) * 1000,
      email: data.user && data.user.email,
    };
    sessionStorage.setItem(SESSION_KEY, JSON.stringify(session));
    return session;
  }
  function clearSession() { sessionStorage.removeItem(SESSION_KEY); }

  /* ---------- Supabase Auth ---------- */
  async function authRequest(path, body, token) {
    const headers = { apikey: KEY, "Content-Type": "application/json" };
    if (token) headers.Authorization = `Bearer ${token}`;
    const res = await fetch(`${BASE}/auth/v1/${path}`, {
      method: "POST", headers, body: body ? JSON.stringify(body) : undefined,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const err = new Error(data.error_description || data.msg || data.message || `HTTP ${res.status}`);
      err.status = res.status;
      throw err;
    }
    return data;
  }

  async function signIn(email, password) {
    return saveSession(await authRequest("token?grant_type=password", { email, password }));
  }

  async function validSession() {
    let session = loadSession();
    if (!session || !session.access_token) return null;
    if (Date.now() > session.expires_at - 60 * 1000) {
      try {
        session = saveSession(await authRequest("token?grant_type=refresh_token", { refresh_token: session.refresh_token }));
      } catch (e) {
        clearSession();
        return null;
      }
    }
    return session;
  }

  async function signOut() {
    const session = loadSession();
    clearSession();
    rows = [];
    tbody.replaceChildren();
    if (session) {
      try { await authRequest("logout", null, session.access_token); } catch (e) { /* 이미 끝난 로그인이면 무시 */ }
    }
    loginForm.reset();
    setStatus(loginStatus, "로그아웃했습니다.", "info");
    showView("login");
  }

  /* ---------- 예약 명단 ---------- */
  async function loadReservations() {
    const session = await validSession();
    if (!session) {
      showView("login");
      setStatus(loginStatus, "로그인이 끝났습니다. 다시 로그인해 주세요.", "info");
      return;
    }

    refreshBtn.disabled = true;
    setStatus(listStatus, "", "");
    listMeta.textContent = "불러오는 중…";

    try {
      const url = `${BASE}/rest/v1/reservations` +
        "?select=id,name,phone,visit_date,people,message,created_at" +
        "&order=created_at.desc";
      const res = await fetch(url, {
        headers: { apikey: KEY, Authorization: `Bearer ${session.access_token}` },
      });
      if (res.status === 401) {
        clearSession();
        showView("login");
        setStatus(loginStatus, "로그인이 끝났습니다. 다시 로그인해 주세요.", "info");
        return;
      }
      if (!res.ok) throw new Error(`HTTP ${res.status}: ${await res.text()}`);

      rows = await res.json();
      render();
      if (rows.length === 0) {
        // RLS 정책상 이 계정에 읽기 권한이 없어도 빈 목록이 옵니다.
        setStatus(listStatus, "예약이 없거나, 이 계정에 명단 보기 권한이 없습니다.", "info");
      }
    } catch (err) {
      console.error("[온담 관리자] 명단 불러오기 실패", err);
      listMeta.textContent = "";
      setStatus(listStatus, "명단을 불러오지 못했습니다. 잠시 후 새로고침해 주세요.", "error");
    } finally {
      refreshBtn.disabled = false;
    }
  }

  function cell(label, text, className) {
    const td = document.createElement("td");
    td.dataset.label = label;
    if (className) td.className = className;
    if (text instanceof Node) td.append(text);
    else td.textContent = text;
    return td;
  }

  function render() {
    const today = todayString();
    const list = upcomingOnly.checked ? rows.filter((r) => r.visit_date >= today) : rows;
    const dayAgo = Date.now() - 24 * 60 * 60 * 1000;

    tbody.replaceChildren();

    if (list.length === 0) {
      const tr = document.createElement("tr");
      const td = document.createElement("td");
      td.colSpan = 6;
      td.className = "empty";
      td.textContent = upcomingOnly.checked ? "다가오는 방문 예약이 없습니다." : "아직 들어온 예약이 없습니다.";
      tr.append(td);
      tbody.append(tr);
    }

    for (const r of list) {
      const tr = document.createElement("tr");
      if (r.visit_date && r.visit_date < today) tr.className = "past";

      const created = document.createElement("span");
      created.textContent = r.created_at ? createdFmt.format(new Date(r.created_at)) : "-";
      if (r.created_at && new Date(r.created_at).getTime() > dayAgo) {
        const badge = document.createElement("span");
        badge.className = "tag-new";
        badge.textContent = "새 예약";
        created.append(badge);
      }

      let phone = r.phone || "-";
      if (r.phone) {
        const a = document.createElement("a");
        a.href = "tel:" + r.phone.replace(/[^\d+]/g, "");
        a.textContent = r.phone;
        phone = a;
      }

      tr.append(
        cell("신청 시각", created, "nowrap"),
        cell("방문 날짜", formatVisitDate(r.visit_date), "nowrap"),
        cell("인원", r.people != null ? `${r.people}명` : "-", "nowrap"),
        cell("예약자", r.name || "-"),
        cell("연락처", phone, "nowrap"),
        cell("남기는 말", r.message || "-", "msg"),
      );
      tbody.append(tr);
    }

    const upcoming = rows.filter((r) => r.visit_date >= today).length;
    const now = createdFmt.format(new Date());
    listMeta.textContent = `전체 ${rows.length}건 · 다가오는 방문 ${upcoming}건 · ${now} 기준 최신순`;
  }

  /* ---------- 시작 ---------- */
  async function init() {
    if (!BASE || !KEY) {
      configStatus.textContent = "script.js에 Supabase 주소와 공개 키가 아직 없습니다. 설정 후 다시 열어 주세요.";
      configStatus.hidden = false;
      showView("login");
      loginForm.querySelector("button[type=submit]").disabled = true;
      return;
    }
    if (typeof isSecretKey === "function" && isSecretKey(KEY)) {
      configStatus.textContent = "script.js에 비밀 키가 들어 있습니다. 공개용 키로 바꿔 주세요.";
      configStatus.hidden = false;
      showView("login");
      loginForm.querySelector("button[type=submit]").disabled = true;
      return;
    }

    loginForm.addEventListener("submit", async (event) => {
      event.preventDefault();
      const email = loginForm.elements.email.value.trim();
      const password = loginForm.elements.password.value;
      if (!email || !password) {
        setStatus(loginStatus, "이메일과 비밀번호를 모두 적어 주세요.", "error");
        return;
      }
      const btn = loginForm.querySelector("button[type=submit]");
      btn.disabled = true;
      setStatus(loginStatus, "로그인하는 중…", "info");
      try {
        await signIn(email, password);
        loginForm.reset();
        setStatus(loginStatus, "", "");
        showView("list");
        await loadReservations();
      } catch (err) {
        console.error("[온담 관리자] 로그인 실패", err);
        setStatus(loginStatus, "이메일 또는 비밀번호가 맞지 않습니다.", "error");
      } finally {
        btn.disabled = false;
      }
    });

    logoutBtn.addEventListener("click", signOut);
    refreshBtn.addEventListener("click", loadReservations);
    upcomingOnly.addEventListener("change", render);

    if (await validSession()) {
      showView("list");
      await loadReservations();
    } else {
      showView("login");
    }
  }

  document.addEventListener("DOMContentLoaded", init);
})();
