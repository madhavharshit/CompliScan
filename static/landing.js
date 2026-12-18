(() => {
"use strict";
const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => Array.from(document.querySelectorAll(sel));
const SESSION_KEY = "compliscan.session";
const DEST = { admin: "/supervise", officer: "/inspect", supervisor: "/supervise" };

const LANGUAGE_KEY = "compliscan.login-language";
const cloud = document.body.hasAttribute("data-cloud");
let role = "officer";
let language = "en";
let loginStarted = false;
let pendingLogin;
let tour;
let connectionCheck;
let lastReady = 0;
let currentScreen;
try { if (localStorage.getItem(LANGUAGE_KEY) === "hi") language = "hi"; } catch { /* Storage is optional for language. */ }
const t = (en, hi) => language === "hi" ? hi : en;
const roleName = value => value === "admin" ? t("Administrator", "प्रशासक") : value === "supervisor" ? t("Supervisor", "पर्यवेक्षक") : t("Officer", "अधिकारी");

function updateTitle() {
  document.title = "CompliScan — " + ($(".login-card").hidden
    ? t("Product label inspections", "उत्पाद लेबल निरीक्षण")
    : t("Sign in", "साइन इन करें"));
}

function renderLanguage() {
  document.documentElement.lang = language;
  updateTitle();
  $("#language").lang = t("hi", "en");
  $("#language span").textContent = t("हिन्दी", "English");
  $(".wordmark").setAttribute("aria-label", t("CompliScan home", "CompliScan होम"));
  $(".primary span").textContent = t("Sign in", "साइन इन करें");
  $(".back span").textContent = t("Back", "वापस");
  tour?.(t);
  $("#login-title").textContent = t("Sign in", "साइन इन करें");
  $("#role-tabs").setAttribute("aria-label", t("Account type", "खाते का प्रकार"));
  $$(".role-btn").forEach(b => { b.querySelector("span").textContent = roleName(b.dataset.role); });
  $("#li-id").placeholder = t("Enter your ID", "अपनी आईडी दर्ज करें");
  $("#caps").textContent = t("Caps Lock is on", "कैप्स लॉक चालू है");
  $("summary").textContent = t("Need help signing in?", "साइन इन करने में मदद चाहिए?");
  $("#resume-continue").textContent = t("Continue session", "सत्र जारी रखें");
  $("#resume-signout").textContent = t("Sign out", "साइन आउट करें");
  if (!$("#resume").hidden) $("#resume-role").textContent = roleName($("#resume").dataset.role);
  $("#retry").textContent = t("Try again", "फिर कोशिश करें");
  if (cloud && loginStarted) renderConnection($("#connection").dataset.state || "connecting");
  setRole(role);
}

function renderConnection(state) {
  const messages = {
    connecting: t("Connecting to the inspection service…", "निरीक्षण सेवा से जुड़ रहे हैं…"),
    starting: t("Starting the service. This can take about a minute.", "सेवा शुरू हो रही है। इसमें लगभग एक मिनट लग सकता है।"),
    ready: t("Inspection service ready", "निरीक्षण सेवा तैयार है"),
    unavailable: t("Couldn’t reach the service.", "सेवा से संपर्क नहीं हो सका।"),
  };
  $("#connection").hidden = false;
  $("#connection").dataset.state = state;
  $("#service-state").textContent = messages[state];
  $("#retry").hidden = state !== "unavailable";
}

// Retry only the idempotent readiness probe. A waking host may return a
// temporary HTML page, a 5xx response or no response before it is ready.
function stopConnectionCheck() {
  if (!connectionCheck) return;
  const check = connectionCheck;
  connectionCheck = null;
  clearTimeout(check.next);
  clearTimeout(check.slow);
  clearTimeout(check.deadline);
  check.controller?.abort();
}

function checkConnection() {
  stopConnectionCheck();
  const check = {};
  connectionCheck = check;
  renderConnection("connecting");
  const finish = state => {
    if (connectionCheck !== check) return;
    stopConnectionCheck();
    lastReady = state === "ready" ? Date.now() : 0;
    renderConnection(state);
  };
  check.slow = setTimeout(() => renderConnection("starting"), 4000);
  check.deadline = setTimeout(() => finish("unavailable"), 85000);

  async function probe(delay) {
    const controller = new AbortController();
    check.controller = controller;
    const timeout = setTimeout(() => controller.abort(), 12000);
    try {
      const res = await fetch("/ready", { cache: "no-store", signal: controller.signal });
      if (res.ok && (await res.json()).ready === true) return finish("ready");
      if (res.status >= 400 && res.status < 500 && res.status !== 408) return finish("unavailable");
    } catch {
      // A timeout, network error or non-JSON startup response is recoverable.
    } finally {
      clearTimeout(timeout);
    }
    if (connectionCheck !== check) return;
    renderConnection("starting");
    check.next = setTimeout(() => probe(Math.min(delay * 2, 10000)), delay);
  }
  probe(750);
}

function setRole(next) {
  if (next !== role) $("#li-secret").value = "";
  role = next;
  $$(".role-btn").forEach((b) => {
    b.classList.toggle("active", b.dataset.role === role);
    b.setAttribute("aria-pressed", String(b.dataset.role === role));
  });
  const isSup = role === "supervisor";
  $("#role-tabs").classList.toggle("sup", isSup);
  const password = isSup || cloud;
  $("#li-id-label").textContent = roleName(role) + t(" ID", " आईडी");
  $("#li-secret-label").textContent = password ? t("Password", "पासवर्ड") : t("Full name", "पूरा नाम");
  const secret = $("#li-secret");
  secret.type = password ? "password" : "text";
  secret.placeholder = password ? t("Enter your password", "अपना पासवर्ड दर्ज करें") : t("Enter your full name", "अपना पूरा नाम दर्ज करें");
  secret.autocomplete = password ? "current-password" : "name";
  $("#caps").hidden = true;
  $("#reveal").hidden = !password;
  $("#reveal").setAttribute("aria-label", t("Show password", "पासवर्ड दिखाएँ"));
  $("#signin-btn").textContent = t("Sign in as " + roleName(role), roleName(role) + " के रूप में साइन इन करें");
  $("#login-hint").textContent = isSup
    ? t("Use your assigned supervisor ID. Contact your administrator if you need a new password.", "अपनी पर्यवेक्षक आईडी का उपयोग करें। नए पासवर्ड के लिए व्यवस्थापक से संपर्क करें।")
    : cloud
    ? t("Use the ID assigned by your supervisor. Ask them to check your account or reset your password.", "अपने पर्यवेक्षक की दी हुई आईडी दर्ज करें। खाते की जाँच या पासवर्ड बदलने के लिए उनसे संपर्क करें।")
    : t("Use the officer ID and full name your supervisor registered.", "पर्यवेक्षक द्वारा दर्ज की गई अधिकारी आईडी और पूरा नाम लिखें।");
  hideError();
}

function showError(msg) {
  const el = $("#form-error");
  el.textContent = msg;
  el.classList.remove("hidden");
}
function hideError() { $("#form-error").classList.add("hidden"); }

async function tryResume() {
  let saved = null;
  try { saved = JSON.parse(localStorage.getItem(SESSION_KEY) || "null"); } catch (e) { /* ignore */ }
  if (!saved || !saved.token) return;
  try {
    const res = await fetch("/api/auth/me", { headers: { Authorization: "Bearer " + saved.token } });
    if (res.status === 401 || res.status === 403) {
      clearSavedSession(saved.token);
      return;
    }
    if (!res.ok) return;
    const me = await res.json();
    if (!Object.hasOwn(DEST, me.role)) return;
    if (JSON.parse(localStorage.getItem(SESSION_KEY) || "null")?.token !== saved.token) return;
    $("#resume").dataset.role = me.role;
    $("#resume-role").textContent = roleName(me.role);
    $("#resume-continue").href = DEST[me.role];
    $("#resume-name").textContent = me.name;
    $("#resume").hidden = false;
    $("#resume-signout").addEventListener("click", async () => {
      try {
        const reply = await fetch("/api/auth/logout", { method: "POST", headers: { Authorization: "Bearer " + saved.token } });
        if (!reply.ok && reply.status !== 401) throw new Error();
        clearSavedSession(saved.token);
        location.reload();
      } catch { showError(t("Sign out failed. Please retry.", "साइन आउट नहीं हो सका। फिर कोशिश करें।")); }
    });
  } catch { /* A temporary connection failure does not expire a session. */ }
}

function clearSavedSession(token) {
  if (JSON.parse(localStorage.getItem(SESSION_KEY) || "null")?.token === token) {
    localStorage.removeItem(SESSION_KEY);
  }
}

function syncScreen(moveFocus = true) {
  currentScreen = location.pathname + location.search;
  const signingIn = location.pathname === "/login";
  document.body.classList.toggle("signing-in", signingIn);
  $(".intro").hidden = signingIn;
  $(".primary").hidden = signingIn;
  $(".scene").inert = signingIn;
  tour?.reset();
  $(".login-card").hidden = !signingIn;
  updateTitle();
  if (signingIn) {
    setRole(new URLSearchParams(location.search).get("role") === "supervisor" ? "supervisor" : "officer");
    if (cloud && !connectionCheck && (!lastReady || Date.now() - lastReady > 60000)) checkConnection();
    if (!loginStarted) {
      loginStarted = true;
      tryResume();
    }
  } else {
    stopConnectionCheck();
    pendingLogin?.abort();
    $("#landing-form").reset();
    $("details").open = false;
    setRole("officer");
  }
  if (moveFocus) {
    window.scrollTo(0, 0);
    $(signingIn ? ".role-btn.active" : ".primary").focus({ preventScroll: true });
  }
}

function goHome() {
  if (history.state?.fromHome) {
    history.back();
  } else {
    history.replaceState(null, "", "/");
    syncScreen();
  }
}

function boot() {
  renderLanguage();
  if (cloud) $("#retry").addEventListener("click", checkConnection);
  $$(".primary, .back, .wordmark").forEach(link => link.addEventListener("click", event => {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    if (link.matches(".primary")) {
      history.pushState({ fromHome: true }, "", "/login");
      syncScreen();
    } else {
      goHome();
    }
  }));
  window.addEventListener("popstate", () => {
    // Safari also fires popstate for same-page links. Leave the native
    // scroll position and focus alone when only the fragment changed.
    if (currentScreen !== location.pathname + location.search) syncScreen();
  });
  document.addEventListener("keydown", event => {
    if (event.key === "Escape" && !$("dialog[open]") && !$(".login-card").hidden) goHome();
  });
  $("#language").addEventListener("click", () => {
    language = t("hi", "en");
    try { localStorage.setItem(LANGUAGE_KEY, language); } catch { /* Use the current page only. */ }
    renderLanguage();
  });
  const updateCaps = event => {
    $("#caps").hidden = $("#reveal").hidden || !event.getModifierState("CapsLock");
  };
  $("#li-secret").addEventListener("keydown", updateCaps);
  $("#li-secret").addEventListener("keyup", updateCaps);
  $("#li-secret").addEventListener("blur", () => { $("#caps").hidden = true; });
  $$(".role-btn").forEach(b => b.addEventListener("click", () => {
    if (role !== b.dataset.role) setRole(b.dataset.role);
  }));
  $("#reveal").addEventListener("click", () => {
    const field = $("#li-secret");
    const visible = field.type === "password";
    field.type = visible ? "text" : "password";
    $("#reveal").setAttribute("aria-label", visible ? t("Hide password", "पासवर्ड छिपाएँ") : t("Show password", "पासवर्ड दिखाएँ"));
  });
  $("#landing-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    hideError();
    const btn = $("#signin-btn");
    if (btn.disabled || $(".login-card").hidden) return;
    const request = new AbortController();
    pendingLogin = request;
    const label = btn.textContent;
    const controls = $$(".role-btn, #signin-btn, #reveal, #language");
    controls.forEach(control => { control.disabled = true; });
    btn.textContent = t("Signing in…", "साइन इन हो रहा है…");
    if (!$("#reveal").hidden) {
      $("#li-secret").type = "password";
      $("#reveal").setAttribute("aria-label", t("Show password", "पासवर्ड दिखाएँ"));
    }
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        signal: request.signal,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          role,
          id: $("#li-id").value.trim(),
          secret: $("#li-secret").value,
        }),
      });
      if (!res.ok) {
        if ([401, 403].includes(res.status)) showError($("#reveal").hidden ? t("Check your officer ID and full name.", "अपनी अधिकारी आईडी और पूरा नाम जाँचें।") : t("Check your role, ID and password, then try again.", "अपनी भूमिका, आईडी और पासवर्ड जाँचकर फिर कोशिश करें।"));
        else if (res.status === 429) showError(t("Too many attempts. Wait a moment before trying again.", "बहुत सारे प्रयास हो चुके हैं। कुछ देर बाद फिर कोशिश करें।"));
        else showError(t("Sign-in is unavailable. Please try again shortly.", "अभी साइन इन उपलब्ध नहीं है। कुछ देर बाद फिर कोशिश करें।"));
        return;
      }
      const data = await res.json();
      if (request.signal.aborted) return;
      if (!data.token || (data.role !== role && !(role === "supervisor" && data.role === "admin"))) throw new Error("Unexpected response");
      localStorage.setItem(SESSION_KEY, JSON.stringify({
        token: data.token, role: data.role, id: data.id, name: data.name, dept: data.dept || null,
      }));
      $("#landing-form").reset();
      location.replace(DEST[data.role]);
    } catch (err) {
      if (!request.signal.aborted) showError(t("Could not sign in. Check your connection and try again.", "साइन इन नहीं हो सका। अपना कनेक्शन जाँचकर फिर कोशिश करें।"));
    } finally {
      pendingLogin = undefined;
      controls.forEach(control => { control.disabled = false; });
      if (!request.signal.aborted) btn.textContent = label;
    }
  });
  syncScreen(false);
}

// The form is already in the DOM. Initialise it before waiting for any
// optional walkthrough scripts, including on /login?role=supervisor.
boot();
document.body.dataset.signinReady = "true";

function connectTour() {
  if (typeof labelExample !== "function") {
    $("#tour-error").hidden = false;
    document.body.classList.add("tour-unavailable");
    return;
  }
  tour = labelExample;
  tour(t);
  tour.reset();
}
if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", connectTour, { once: true });
else connectTour();
})();
