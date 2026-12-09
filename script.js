/* ==========================================================
   온담 한방찻집 — 공통 스크립트
   지금은 단체 예약 양식(reserve.html)만 다룹니다.
   ========================================================== */

/* ---------- Supabase 연결 정보 ----------
   Supabase 대시보드 > Project Settings > API 에서 복사해 넣습니다.
   - SUPABASE_URL : Project URL (예: https://abcd1234.supabase.co)
   - SUPABASE_KEY : 공개용 키만 넣습니다.
                    'anon public' 키 또는 'sb_publishable_…' 키
   ⚠ secret key, service_role 키는 절대 여기에 넣지 마세요.
     이 파일은 누구나 볼 수 있습니다.
   ---------------------------------------- */
const SUPABASE_URL = "https://hzwruzqqgmkgaqcaohlq.supabase.co";
const SUPABASE_KEY = "sb_publishable_r_xwPYtv_3pafDA4RJG8qQ_WILYv5Ls";

const MAX_PEOPLE = 8;
const MIN_PEOPLE = 2;
const CLOSED_DAY = 1; // 0=일요일, 1=월요일
const MIN_DAYS_AHEAD = 1; // 방문 1일 전까지 신청 가능

/* 실수로 비밀 키를 넣었을 때 요청을 보내지 않도록 막습니다. */
function isSecretKey(key) {
  if (key.startsWith("sb_secret_")) return true;
  const parts = key.split(".");
  if (parts.length === 3) {
    try {
      const payload = JSON.parse(atob(parts[1].replace(/-/g, "+").replace(/_/g, "/")));
      return payload.role === "service_role";
    } catch (e) {
      return false;
    }
  }
  return false;
}

/* 'YYYY-MM-DD' 형식의 가장 이른 예약 가능 날짜 (사용자 기기 시간 기준)
   방문 1일 전까지 신청 가능 → 내일부터 고를 수 있습니다. */
function earliestDateString() {
  const d = new Date();
  d.setDate(d.getDate() + MIN_DAYS_AHEAD);
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${mm}-${dd}`;
}

function dayOfWeek(dateStr) {
  const [y, m, d] = dateStr.split("-").map(Number);
  return new Date(y, m - 1, d).getDay();
}

function initReserveForm() {
  const form = document.getElementById("reserve-form");
  if (!form) return;

  const fields = {
    name: form.elements.name,
    phone: form.elements.phone,
    visit_date: form.elements.visit_date,
    people: form.elements.people,
    message: form.elements.message,
  };
  const errorIds = {
    name: "name-error",
    phone: "phone-error",
    visit_date: "date-error",
    people: "people-error",
  };
  const status = document.getElementById("form-status");
  const submitBtn = form.querySelector('button[type="submit"]');

  // 오늘과 지난 날짜는 고를 수 없게 (방문 1일 전까지 신청)
  fields.visit_date.min = earliestDateString();

  // 홈 화면 빠른 예약에서 넘어온 날짜·인원 미리 채우기
  const params = new URLSearchParams(location.search);
  const qDate = params.get("visit_date");
  const qPeople = params.get("people");
  if (qDate && /^\d{4}-\d{2}-\d{2}$/.test(qDate)) fields.visit_date.value = qDate;
  if (qPeople && fields.people.querySelector(`option[value="${CSS.escape(qPeople)}"]`)) {
    fields.people.value = qPeople;
  }

  function setError(key, msg) {
    const el = document.getElementById(errorIds[key]);
    if (el) el.textContent = msg;
    fields[key].setAttribute("aria-invalid", msg ? "true" : "false");
  }

  function validate() {
    const errors = {};
    const name = fields.name.value.trim();
    const phoneDigits = fields.phone.value.replace(/\D/g, "");
    const date = fields.visit_date.value;
    const people = Number(fields.people.value);

    if (!name) errors.name = "예약자 성함을 적어 주세요.";

    if (!fields.phone.value.trim()) errors.phone = "연락처를 적어 주세요.";
    else if (phoneDigits.length < 9 || phoneDigits.length > 11) {
      errors.phone = "연락처를 다시 확인해 주세요. (예: 010-1234-5678)";
    }

    if (!date) errors.visit_date = "방문 날짜를 골라 주세요.";
    else if (date < earliestDateString()) errors.visit_date = "예약은 방문 1일 전까지 신청할 수 있습니다. 내일 이후 날짜를 골라 주세요.";
    else if (dayOfWeek(date) === CLOSED_DAY) errors.visit_date = "월요일은 휴무입니다. 다른 날짜를 골라 주세요.";

    if (!fields.people.value) errors.people = "인원을 골라 주세요.";
    else if (people < MIN_PEOPLE || people > MAX_PEOPLE) {
      errors.people = `인원은 ${MIN_PEOPLE}명부터 ${MAX_PEOPLE}명까지 고를 수 있습니다.`;
    }

    Object.keys(errorIds).forEach((key) => setError(key, errors[key] || ""));
    return errors;
  }

  function showStatus(msg, type) {
    status.textContent = msg;
    status.className = "form-status" + (type ? ` is-${type}` : "");
  }

  // 고친 칸은 바로 오류 문구를 지웁니다
  Object.keys(errorIds).forEach((key) => {
    fields[key].addEventListener("input", () => {
      if (fields[key].getAttribute("aria-invalid") === "true") validate();
    });
  });

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    showStatus("", "");

    const errors = validate();
    const firstKey = Object.keys(errorIds).find((key) => errors[key]);
    if (firstKey) {
      fields[firstKey].focus();
      showStatus("빠진 칸이나 잘못 적은 칸이 있습니다. 표시된 내용을 확인해 주세요.", "error");
      return;
    }

    if (!SUPABASE_URL || !SUPABASE_KEY) {
      showStatus("온라인 예약 접수를 준비하고 있습니다. 잠시 후 다시 시도해 주세요.", "error");
      console.warn("[온담] script.js에 SUPABASE_URL과 공개용 SUPABASE_KEY를 넣어야 예약이 저장됩니다.");
      return;
    }
    if (isSecretKey(SUPABASE_KEY)) {
      showStatus("예약 접수 설정에 문제가 있습니다. 매장에 직접 문의해 주세요.", "error");
      console.error("[온담] 비밀 키가 들어 있습니다. 공개용(anon/publishable) 키로 바꾸세요.");
      return;
    }

    const record = {
      name: fields.name.value.trim(),
      phone: fields.phone.value.trim(),
      visit_date: fields.visit_date.value,
      people: Number(fields.people.value),
      message: fields.message.value.trim() || null,
    };

    submitBtn.disabled = true;
    submitBtn.textContent = "보내는 중…";

    try {
      const res = await fetch(`${SUPABASE_URL.replace(/\/$/, "")}/rest/v1/reservations`, {
        method: "POST",
        headers: {
          apikey: SUPABASE_KEY,
          "Content-Type": "application/json",
          Prefer: "return=minimal",
        },
        body: JSON.stringify(record),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}: ${await res.text()}`);

      form.reset();
      fields.visit_date.min = earliestDateString();
      showStatus(
        `${record.name}님, 단체 예약 신청이 접수되었습니다. ` +
        `${record.visit_date} · ${record.people}명 — 확인 후 연락드리겠습니다.`,
        "success"
      );
    } catch (err) {
      console.error("[온담] 예약 저장 실패", err);
      showStatus("신청을 보내지 못했습니다. 잠시 후 다시 시도해 주세요.", "error");
    } finally {
      submitBtn.disabled = false;
      submitBtn.textContent = "단체 예약 신청하기";
    }
  });
}

document.addEventListener("DOMContentLoaded", initReserveForm);
