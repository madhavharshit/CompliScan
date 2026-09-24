(() => {
"use strict";

/* ============================================================
   Constants
   ============================================================ */
const MAX_PHOTOS = 6;

const ANALYSIS_STEPS = [
  "Enhancing image quality",
  "Detecting text (OCR)",
  "Extracting declarations",
  "Validating against rules",
  "Finalizing results",
];

const FIELD_LABELS = {
  product_name: "Product name",
  manufacturer: "Manufacturer / packer",
  address: "Address",
  net_quantity: "Net quantity",
  mrp: "MRP",
  date: "Packing / mfg. date",
  consumer_care: "Consumer care",
  country_of_origin: "Country of origin",
  readability: "Readability score",
};

const STORAGE_KEYS = {
  officer: "compliscan.officer",
  history: "compliscan.history",
  settings: "compliscan.settings",
};
function historyKey() {
  return state.officer ? `compliscan.history.${state.officer.id}` : STORAGE_KEYS.history;
}

const RING_CIRCUMFERENCE = 2 * Math.PI * 74;

/* ============================================================
   Tiny utilities
   ============================================================ */
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
const sleep = (ms) => new Promise((res) => setTimeout(res, ms));

function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, (m) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  }[m]));
}

function fileToDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

function fmtDate(iso) {
  try {
    const d = new Date(iso);
    return d.toLocaleString(undefined, {
      day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit",
    });
  } catch (e) {
    return iso || "—";
  }
}

function readJSON(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch (e) {
    return fallback;
  }
}
function writeJSON(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) { /* storage full/unavailable */ }
}

/* ============================================================
   App state
   ============================================================ */
const state = {
  officer: null, // set from the landing-page session on boot
  history: [],
  followups: [],
  pendingParentRun: null, // run_id this scan is a re-visit of
  settings: readJSON(STORAGE_KEYS.settings, { defaultBackend: "auto", assistedAnalysis: true, lastSync: null }),
  photos: [],   // [{ file, dataUrl, name }] — bulk upload + live capture, max 6
  currentRun: null,    // last /api/scan response
  currentHistoryId: null, // id of the history entry currently being viewed
  resultOrigin: "home", // where to go back to from result screen
  location: null,      // { lat, lng } if geolocation succeeded
  evidenceMode: "original",
  showOcrBoxes: false,
  activeEvidenceField: null,
};

/* ============================================================
   Icons (small inline helpers reused across dynamic renders)
   ============================================================ */
const ICONS = {
  check: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none"><path d="m5 13 4 4L19 7" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  cross: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none"><path d="m6 6 12 12M18 6 6 18" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/></svg>',
  warn: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none"><path d="M12 9v4.5M12 17v.01" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/><path d="M10.9 4.3 2.7 18a1.8 1.8 0 0 0 1.5 2.7h15.6a1.8 1.8 0 0 0 1.5-2.7L13.1 4.3a1.8 1.8 0 0 0-2.2 0Z" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/></svg>',
  camera: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none"><path d="M4 8V6a2 2 0 0 1 2-2h2M4 16v2a2 2 0 0 0 2 2h2M20 8V6a2 2 0 0 0-2-2h-2M20 16v2a2 2 0 0 1-2 2h-2" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/><circle cx="12" cy="12" r="3" stroke="currentColor" stroke-width="1.7"/></svg>',
  image: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none"><rect x="3" y="4" width="18" height="16" rx="2.4" stroke="currentColor" stroke-width="1.6"/><circle cx="8.3" cy="9.3" r="1.6" stroke="currentColor" stroke-width="1.5"/><path d="m4 17 5-5 3.2 3.2L16 10.5l4 4.5" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/></svg>',
  refresh: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none"><path d="M3 12a9 9 0 0 1 15.3-6.4M21 12a9 9 0 0 1-15.3 6.4" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><path d="M18 3v4h-4M6 21v-4h4" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  arrowRight: '<svg width="13" height="13" viewBox="0 0 24 24" fill="none"><path d="M5 12h13m0 0-5-5m5 5-5 5" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  note: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none"><path d="M5 4h11l3 3v13a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1Z" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/><path d="M8 10h8M8 14h5" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>',
  clock: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none"><circle cx="12" cy="12" r="9" stroke="currentColor" stroke-width="1.8"/><path d="M12 7v5l3.2 2" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>',
  flag: '<svg width="15" height="15" viewBox="0 0 24 24" fill="none"><path d="M6 21V4" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><path d="M6 5h10l-1.6 3L16 11H6" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/></svg>',
  dot: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none"><circle cx="12" cy="12" r="6" fill="currentColor"/></svg>',
};

const SIDES = ["front", "back", "left", "right", "top", "bottom"];
const SIDE_LABELS = { front: "Front", back: "Back", left: "Left", right: "Right", top: "Top", bottom: "Bottom" };
const RULE_REFS = {
  manufacturer: "Rule 6(1)(a)", address: "Rule 6(1)(a) · Rule 10", product_name: "Rule 6(1)(b)",
  net_quantity: "Rule 6(1)(c) · Rules 11-13", mrp: "Rule 6(1)(e)", date: "Rule 6(1)(d)",
  consumer_care: "Rule 6(2)", readability: "Rule 7 · Rule 9", "photo-quality": "Rule 7",
};
function ruleRefOf(id) { return RULE_REFS[id] || ""; }
const MINI_RING_C = 2 * Math.PI * 26;

const FIND_ICON_SVGS = {
  product_name: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none"><path d="M7 3h7l5 5v13a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1Z" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/><path d="M14 3v5h5" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/></svg>',
  manufacturer: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none"><path d="M4 20V10l5 3v-3l5 3V7l5-3v16" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/><path d="M3 20h18" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>',
  address: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none"><path d="M12 21s7-6.1 7-11a7 7 0 1 0-14 0c0 4.9 7 11 7 11Z" stroke="currentColor" stroke-width="1.7"/><circle cx="12" cy="10" r="2.6" stroke="currentColor" stroke-width="1.6"/></svg>',
  net_quantity: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none"><path d="M20 8.5 12 4 4 8.5v7L12 20l8-4.5v-7Z" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><path d="M4 8.5 12 13l8-4.5M12 13v7" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/></svg>',
  mrp: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none"><path d="m4 4 7-.5L20 12.5 12.5 20 3.5 11 4 4Z" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/><circle cx="9" cy="9" r="1.6" stroke="currentColor" stroke-width="1.5"/></svg>',
  date: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none"><rect x="4" y="5" width="16" height="15" rx="2.5" stroke="currentColor" stroke-width="1.7"/><path d="M4 10h16M8 3v4M16 3v4" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>',
  consumer_care: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none"><path d="M5 4h4l2 5-2.5 1.5a12 12 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2Z" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/></svg>',
  readability: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none"><path d="M4 8V6a2 2 0 0 1 2-2h2M4 16v2a2 2 0 0 0 2 2h2M20 8V6a2 2 0 0 0-2-2h-2M20 16v2a2 2 0 0 1-2 2h-2" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/><circle cx="12" cy="12" r="3" stroke="currentColor" stroke-width="1.7"/></svg>',
};

function findIconFor(id) {
  return FIND_ICON_SVGS[id] || FIND_ICON_SVGS.readability;
}

function imageSide(img) {
  const first = String(img.filename || "").toLowerCase().split("_")[0];
  return SIDES.includes(first) ? first : null;
}

function imageLabel(img, idx) {
  const side = imageSide(img);
  return side ? `${SIDE_LABELS[side]} side` : `Image ${idx + 1}`;
}

function activateResultTab(name) {
  $$(".tab-btn").forEach((b) => b.classList.toggle("active", b.dataset.tab === name));
  $$(".tab-panel").forEach((p) => p.classList.toggle("active", p.id === "tab-" + name));
  requestAnimationFrame(moveTabSlider);
}

function moveTabSlider() {
  const active = $(".result-tabs .tab-btn.active");
  const slider = $("#tab-slider");
  if (!active || !slider) return;
  slider.style.left = active.offsetLeft + "px";
  slider.style.width = active.offsetWidth + "px";
}

function retakeFlow(side) {
  toast(side
    ? `Capture the ${side} side — this result is saved in History.`
    : "Starting a new capture — this result is saved in History.");
  startCaptureFlow("home");
}

/* ============================================================
   Screen / navigation management
   ============================================================ */
const TABBAR_SCREENS = new Set(["home", "history", "reports", "profile"]);

let _navStack = [];
let _analyzingBusy = false;

async function navigateToTab(screen) {
  if (screen === "home") await renderHome();
  if (screen === "history") await renderHistory(_historyFilter || "all");
  if (screen === "reports") await renderReports();
  if (screen === "profile") renderProfile();
  if (screen === "followup" && _fuCaseRunId) renderFollowupCase();
  showScreen(screen);
}

function showScreen(name, opts = {}) {
  $$(".screen").forEach((el) => el.classList.remove("active"));
  const el = $("#screen-" + name);
  if (el) el.classList.add("active");
  const tabbar = $("#tabbar");
  if (TABBAR_SCREENS.has(name)) {
    tabbar.classList.remove("hidden");
    $$(".tab-item", tabbar).forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.nav === name);
    });
  } else {
    tabbar.classList.add("hidden");
  }
  $("#app-body").scrollTop = 0;
  if (el) el.scrollTop = 0;
  if (name === "result") requestAnimationFrame(moveTabSlider);

  if (opts.fromBack) return;
  const top = _navStack[_navStack.length - 1];
  if (top === name) return;
  if (name === "analyzing") return; // transient — never an in-app back target
  if (name === "result" && top === "capture") {
    // capture→analyzing→result reads as one flow: back from the result skips capture
    _navStack[_navStack.length - 1] = "result";
    if (_navStack.length > 1 && _navStack[_navStack.length - 2] === "result") _navStack.splice(_navStack.length - 2, 1);
    try { history.replaceState({ screen: "result" }, "", location.href); } catch (e) { /* ignore */ }
    return;
  }
  _navStack.push(name);
  try { history.pushState({ screen: name }, "", location.href); } catch (e) { /* ignore */ }
}

function goBack() {
  if (_analyzingBusy) { toast("Analyzing — please wait for the result"); return; }
  if (_navStack.length > 1) history.back();
  else navigateToTab("home");
}

async function repaintOnBack(name) {
  try {
    if (name === "home") await renderHome();
    if (name === "history") await renderHistory(_historyFilter || "all");
    if (name === "reports") await renderReports();
    if (name === "profile") renderProfile();
    if (name === "followup" && _fuCaseRunId) renderFollowupCase();
  } catch (e) { /* keep current view */ }
}

function wireNavigationHistory() {
  window.addEventListener("popstate", (e) => {
    if (!state.officer) return; // no active session — let the browser leave normally
    if (_analyzingBusy) { history.forward(); return; } // not escapable mid-request
    const s = e.state && e.state.screen;
    const idx = s ? _navStack.lastIndexOf(s) : -1;
    if (idx !== _navStack.length - 1) {
      if (idx >= 0) _navStack.length = idx + 1;
      else if (_navStack.length > 1) _navStack.pop();
    }
    const target = _navStack[_navStack.length - 1] || "home";
    if (_navStack.length <= 1 || !s || s === "analyzing") {
      // back pressed at a root tab (or past our entries, e.g. toward /login) — re-trap the session
      try { history.pushState({ screen: target }, "", location.href); } catch (err) { /* ignore */ }
    }
    showScreen(target, { fromBack: true });
    repaintOnBack(target);
  });
}

let toastTimer = null;
function toast(message, position) {
  const el = $("#toast");
  $("#toast-text").textContent = message;
  el.classList.toggle("top", position === "top");
  const bar = el.querySelector(".t-bar i");
  if (bar) { bar.style.animation = "none"; void bar.offsetWidth; bar.style.animation = ""; }
  el.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("show"), 2400);
}

function confirmSheet(message, opts = {}) {
  const { title = "Are you sure?", okLabel = "Confirm", cancelLabel = "Cancel", danger = false } = opts;
  return new Promise((resolve) => {
    const prev = $("#confirm-sheet");
    if (prev) prev.remove();
    const host = document.createElement("div");
    host.id = "confirm-sheet";
    host.className = "confirm-sheet" + (danger ? " danger" : "");
    host.innerHTML = `
      <div class="cs-back"></div>
      <div class="cs-card">
        <div class="cs-handle"></div>
        <div class="cs-title">${esc(title)}</div>
        <div class="cs-msg">${esc(message)}</div>
        <button class="btn btn-primary cs-ok">${esc(okLabel)}</button>
        <button class="btn btn-ghost cs-cancel">${esc(cancelLabel)}</button>
      </div>`;
    $("#device").appendChild(host);
    requestAnimationFrame(() => host.classList.add("open"));
    const close = (v) => { host.classList.remove("open"); setTimeout(() => host.remove(), 260); resolve(v); };
    host.querySelector(".cs-ok").addEventListener("click", () => close(true));
    host.querySelector(".cs-cancel").addEventListener("click", () => close(false));
    host.querySelector(".cs-back").addEventListener("click", () => close(false));
  });
}

/* ============================================================
    Boot / auth
    ============================================================ */
function migrateStoredHistory() {
  // Legacy global history (pre-MongoDB) is scoped per-officer; clear the shared key to avoid cross-officer leakage.
  try { localStorage.removeItem(STORAGE_KEYS.history); } catch (e) {}
  // Per-officer cache is kept only as offline fallback — server is source of truth.
}

function mapScanDoc(entry) {
  // MongoDB scan doc → officer history entry shape used by renderers
  const fu = entry.follow_up || { status: "NONE", priority: "medium", history: [] };
  return {
    id: entry.inspection_id || entry.run_id,
    runId: entry.run_id,
    date: entry.date,
    product: entry.product || "Unnamed product",
    brand: entry.brand,
    city: entry.city,
    status: entry.status,
    passed: entry.passed || 0,
    failed: entry.failed || 0,
    review: entry.review || 0,
    submitted: !!entry.submitted,
    reportGenerated: !!entry.report_generated,
    imageCount: entry.image_count || 0,
    parentRunId: entry.parent_run_id || null,
    followUp: fu,
    raw: entry.result ? { inspection_id: entry.inspection_id, compliance: entry.result.compliance, images: entry.result.images, disclaimer: entry.result.disclaimer, legal_notice: entry.result.legal_notice, warnings: entry.result.warnings } : null,
    _doc: entry,
  };
}

function isFollowupOpen(h) {
  const st = ((h.followUp || {}).status || "NONE").toUpperCase();
  return ["OPEN", "ASSIGNED", "IN_PROGRESS", "OVERDUE", "ESCALATED"].includes(st);
}

async function syncHistoryFromServer() {
  if (!state.officer) return;
  try {
    const res = await authFetch("/api/officer/scans?limit=200");
    const data = await res.json();
    const docs = Array.isArray(data.scans) ? data.scans : [];
    state.history = docs.map(mapScanDoc);
    // Cache per-officer for offline viewer (stripped of heavy boxes, just markers)
    try { localStorage.setItem(historyKey(), JSON.stringify(state.history.map((h) => ({ ...h, raw: null })))); } catch (e) {}
    state.settings.lastSync = new Date().toISOString();
    writeJSON(STORAGE_KEYS.settings, state.settings);
  } catch (e) {
    // Offline fallback: load per-officer cache if server unreachable
    const cached = readJSON(historyKey(), null);
    if (Array.isArray(cached) && cached.length) state.history = cached;
  }
  try {
    const fres = await authFetch("/api/officer/followups");
    const fdata = await fres.json();
    state.followups = Array.isArray(fdata.followups) ? fdata.followups.map(mapScanDoc) : [];
  } catch (e) { /* keep previous */ }
}

const SESSION_KEY = "compliscan.session";

function authHeaders(extra = {}) {
  let token = "";
  try { token = JSON.parse(localStorage.getItem(SESSION_KEY) || "null")?.token || ""; } catch (e) { /* ignore */ }
  return { ...extra, ...(token ? { Authorization: "Bearer " + token } : {}) };
}

async function authFetch(path, opts = {}) {
  const res = await fetch(path, {
    ...opts,
    headers: { ...(opts.headers || {}), ...authHeaders() },
  });
  if (res.status === 401 || res.status === 403) {
    localStorage.removeItem(SESSION_KEY);
    location.href = "/login";
    throw new Error("Signed out — please sign in again.");
  }
  return res;
}

async function boot() {
  migrateStoredHistory();
  wireStaticEvents();
  renderPhotoStrip();

  // Auth lives on the landing page (/). This app needs a valid officer session.
  let me = null;
  try {
    const res = await authFetch("/api/auth/me");
    me = await res.json();
  } catch (e) { /* authFetch already redirected on 401 */ return; }
  if (!me || me.role !== "officer") {
    localStorage.removeItem(SESSION_KEY);
    location.href = "/login";
    return;
  }
  state.officer = { id: me.id, name: me.name, dept: me.dept || "Legal Metrology Department" };
  await enterApp();
}

async function enterApp() {
  await syncOfficerPrefs();
  renderProfile();
  await syncHistoryFromServer();
  await renderHome();
  try { history.replaceState({ screen: "home" }, "", location.href); } catch (e) { /* ignore */ }
  showScreen("home");
  hideBootLoader();
  tryGeolocate();
  // Keep officer view live: resync when tab regains focus or visibility
  window.addEventListener("focus", async () => {
    await syncHistoryFromServer();
    _fuSig = fuSig(state.followups);
    const active = document.querySelector(".screen.active");
    if (!active) return;
    if (active.id === "screen-home") await renderHome();
    if (active.id === "screen-history") await renderHistory(_historyFilter || "all");
    if (active.id === "screen-reports") await renderReports();
    if (active.id === "screen-followup" && _fuCaseRunId && !_fuOutcomeAnimating) renderFollowupCase();
  });
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) pollOfficerFollowups();
  });
  // ...and poll for newly assigned follow-ups while the app is open
  _fuSig = fuSig(state.followups);
  setInterval(pollOfficerFollowups, 20000);
}

function hideBootLoader() {
  const el = $("#boot-loader");
  if (!el) return;
  el.classList.add("gone");
  setTimeout(() => el.remove(), 350);
}

async function syncOfficerPrefs() {
  try {
    const res = await authFetch("/api/officer/prefs");
    const data = await res.json();
    const prefs = data.prefs || {};
    if (prefs.default_backend) state.settings.defaultBackend = prefs.default_backend;
    if (typeof prefs.assisted_analysis === "boolean") state.settings.assistedAnalysis = prefs.assisted_analysis;
    writeJSON(STORAGE_KEYS.settings, state.settings);
  } catch (e) { /* offline — keep localStorage values */ }
}

function pushOfficerPrefs() {
  writeJSON(STORAGE_KEYS.settings, state.settings);
  authFetch("/api/officer/prefs", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      default_backend: state.settings.defaultBackend,
      assisted_analysis: isAssisted(),
    }),
  }).catch(() => { /* retried on next change / login */ });
}

async function logout() {
  try { await authFetch("/api/auth/logout", { method: "POST" }); } catch (e) { /* ignore */ }
  localStorage.removeItem(SESSION_KEY);
  location.href = "/";
}

function tryGeolocate() {
  const fallback = { lat: 28.6139, lng: 77.2090 };
  function apply(pos) {
    const loc = { lat: pos.coords.latitude, lng: pos.coords.longitude };
    // Guard against cached stale fixes and absurd accuracy claims.
    if (!isFinite(loc.lat) || !isFinite(loc.lng)) return;
    state.location = loc;
    updateLocationUI();
    reverseGeocodeCity(loc.lat, loc.lng).then((city) => {
      if (city) { state.city = city; updateLocationUI(); }
    }).catch(() => {});
  }
  function onError() {
    if (!state.location) {
      state.locationError = true;
      updateLocationUI();
    }
  }
  if (!navigator.geolocation) { onError(); return; }
  navigator.geolocation.watchPosition(apply, onError, { enableHighAccuracy: true, maximumAge: 30000, timeout: 8000 });
  navigator.geolocation.getCurrentPosition(apply, onError, { enableHighAccuracy: false, maximumAge: 60000, timeout: 8000 });
}

function updateLocationUI() {
  const badge = $("#loc-badge");
  if (!badge) return;
  if (state.location) {
    const city = state.city ? `${state.city} · ` : "";
    badge.className = "loc-badge ok";
    badge.textContent = `GPS ${city}${state.location.lat.toFixed(4)}, ${state.location.lng.toFixed(4)}`;
  } else if (state.locationError) {
    badge.className = "loc-badge warn";
    badge.textContent = "GPS unavailable — allow location for heatmap";
  } else {
    badge.className = "loc-badge";
    badge.textContent = "Acquiring GPS…";
  }
}

async function reverseGeocodeCity(lat, lng) {
  try {
    const url = `https://nominatim.openstreetmap.org/reverse?format=json&lat=${lat}&lon=${lng}&zoom=10&addressdetails=1`;
    const res = await fetch(url, { headers: { Accept: "application/json" } });
    if (!res.ok) return null;
    const data = await res.json();
    const addr = data.address || {};
    return addr.city || addr.town || addr.village || addr.county || addr.state_district || null;
  } catch (e) { return null; }
}

/* ============================================================
   Static event wiring (elements that always exist)
   ============================================================ */
function wireStaticEvents() {
  // Auth is handled by the landing page (/); this app boots from its session.
  wireNavigationHistory();

  // Tab bar
  $$(".tab-item[data-nav]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const screen = btn.dataset.nav;
      if (screen === "home") await renderHome();
      if (screen === "history") await renderHistory(_historyFilter || "all");
      if (screen === "reports") await renderReports();
      if (screen === "profile") renderProfile();
      showScreen(screen);
    });
  });
  $("#tab-scan").addEventListener("click", () => startCaptureFlow("home"));
  $("#home-scan-cta").addEventListener("click", () => startCaptureFlow("home"));
  $("#qa-history").addEventListener("click", async () => { await renderHistory(); showScreen("history"); });
  $("#qa-reports").addEventListener("click", async () => { await renderReports(); showScreen("reports"); });

  // Capture
  $("#capture-back").addEventListener("click", () => goBack());
  $("#btn-upload-photos").addEventListener("click", () => $("#bulk-input").click());
  $("#btn-live-capture").addEventListener("click", () => $("#camera-input").click());
  $("#bulk-input").addEventListener("change", async (e) => {
    await addPhotoFiles(e.target.files);
    e.target.value = "";
  });
  $("#camera-input").addEventListener("change", async (e) => {
    await addPhotoFiles(e.target.files);
    e.target.value = "";
  });
  $("#btn-proceed-analysis").addEventListener("click", onProceedToAnalysis);

  // Per-screen refresh (in-place, no navigation)
  ["#home-refresh", "#history-refresh", "#reports-refresh", "#profile-refresh"].forEach((sel) => {
    const btn = $(sel);
    if (!btn) return;
    btn.innerHTML = ICONS.refresh;
    btn.addEventListener("click", () => refreshCurrentScreen(btn));
  });

  // Result
  $("#result-back").addEventListener("click", () => goBack());
  $("#followup-back").addEventListener("click", () => {
    _fuCaseRunId = null;
    goBack();
  });
  $$(".tab-btn").forEach((btn) => {
    btn.addEventListener("click", () => activateResultTab(btn.dataset.tab));
  });
  window.addEventListener("resize", () => {
    if ($("#screen-result").classList.contains("active")) moveTabSlider();
  });
  $("#btn-review-findings").addEventListener("click", () => {
    activateResultTab("details");
    $("#screen-result").scrollTop = 0;
  });
  $("#btn-generate-report").addEventListener("click", () => {
    markCurrentReportGenerated();
    renderReport();
    showScreen("report");
  });
  $("#btn-retake-sides").addEventListener("click", () => retakeFlow());
  $("#btn-add-retake").addEventListener("click", () => retakeFlow());
  $("#sum-view-more").addEventListener("click", () => {
    const extra = $("#sum-prod-extra");
    const btn = $("#sum-view-more");
    const open = extra.classList.toggle("open");
    btn.classList.toggle("open", open);
    btn.firstChild.textContent = open ? "View less " : "View more ";
  });
  $("#ev-select").addEventListener("change", (e) => {
    state.evidenceIdx = Number(e.target.value) || 0;
    renderEvidence(state.currentRun ? state.currentRun.images || [] : []);
  });
  $("#ev-prev").addEventListener("click", () => stepEvidence(-1));
  $("#ev-next").addEventListener("click", () => stepEvidence(1));
  $$(".ev-mode-btn").forEach((btn) => btn.addEventListener("click", () => {
    state.evidenceMode = btn.dataset.evidenceMode;
    renderEvidence(state.currentRun ? state.currentRun.images || [] : []);
  }));
  $("#ev-show-ocr").addEventListener("change", (e) => {
    state.showOcrBoxes = e.target.checked;
    renderEvidence(state.currentRun ? state.currentRun.images || [] : []);
  });

  // Report
  $("#report-back").addEventListener("click", () => goBack());
  $("#report-share").addEventListener("click", downloadPdf);
  $("#btn-download-pdf").addEventListener("click", downloadPdf);
  $("#btn-submit-supervisor").addEventListener("click", submitToSupervisor);

  // History
  $$("#history-filters .filter-chip").forEach((chip) => {
    chip.addEventListener("click", async () => {
      $$("#history-filters .filter-chip").forEach((c) => c.classList.remove("active"));
      chip.classList.add("active");
      await renderHistory(chip.dataset.filter);
    });
  });

  // Revisit tracker filters
  $$("#revisit-filters .filter-chip").forEach((chip) => {
    chip.addEventListener("click", async () => {
      $$("#revisit-filters .filter-chip").forEach((c) => c.classList.remove("active"));
      chip.classList.add("active");
      await renderReports(chip.dataset.filter);
    });
  });
  $("#history-clear").addEventListener("click", async () => {
    if (!state.history.length) return;
    const ok = await confirmSheet("Server records remain for your supervisor. This only clears the list on this device.", { title: "Clear history?", okLabel: "Clear", danger: true });
    if (ok) {
      try { localStorage.removeItem(historyKey()); } catch (e) {}
      state.history = [];
      await renderHistory();
      await renderHome();
      toast("History cleared on this device");
    }
  });

  // Profile
  $("#profile-sync").addEventListener("click", async () => {
    await syncHistoryFromServer();
    renderProfile();
    await renderHome();
    toast("Data synced from server");
  });
  $("#profile-settings").addEventListener("click", () => {
    const order = ["paddle"];
    const next = order[(order.indexOf(state.settings.defaultBackend) + 1) % order.length];
    state.settings.defaultBackend = next;
    pushOfficerPrefs();
    paintSettingsRow();
    toast(`Default OCR engine set to ${next}`);
  });
  $("#profile-assisted").addEventListener("click", () => {
    state.settings.assistedAnalysis = !(state.settings.assistedAnalysis !== false);
    pushOfficerPrefs();
    paintAssistedSwitch();
    toast(state.settings.assistedAnalysis ? "Assisted Analysis on" : "Assisted Analysis off");
  });
  $("#profile-help").addEventListener("click", () => {
    toast("For support, contact your district Legal Metrology office.");
  });
  $("#profile-logout").addEventListener("click", async () => {
    if (await confirmSheet("You will need to sign in again to continue.", { title: "Log out?", okLabel: "Log out", danger: true })) logout();
  });
}

/* ============================================================
    HOME
    ============================================================ */
async function renderHome() {
  if (!state.officer) return;
  $("#home-greeting").textContent = `Hello, ${state.officer.name.split(" ")[0]}!`;

  // Ensure latest from server before painting stats
  await syncHistoryFromServer();

  // Prefer server overview for accurate counts (fallback to local filter)
  let scansThisMonth = 0, flaggedThisMonth = 0, pendingCount = 0;
  try {
    const ov = await (await authFetch("/api/officer/overview")).json();
    pendingCount = ov.pending || 0;
    // derive month slice locally for scans/flagged; total pending from server
    const now = new Date();
    const monthEntries = state.history.filter((h) => {
      const d = new Date(h.date);
      return d.getMonth() === now.getMonth() && d.getFullYear() === now.getFullYear();
    });
    scansThisMonth = monthEntries.length;
    flaggedThisMonth = monthEntries.filter((h) => h.status === "NON-COMPLIANT").length;
  } catch (e) {
    const now = new Date();
    const monthEntries = state.history.filter((h) => {
      const d = new Date(h.date);
      return d.getMonth() === now.getMonth() && d.getFullYear() === now.getFullYear();
    });
    scansThisMonth = monthEntries.length;
    flaggedThisMonth = monthEntries.filter((h) => h.status === "NON-COMPLIANT").length;
    pendingCount = state.history.filter((h) => !h.submitted).length;
  }

  $("#stat-scans").textContent = scansThisMonth;
  $("#stat-flagged").textContent = flaggedThisMonth;
  $("#stat-pending").textContent = pendingCount;

  renderFollowupBanner();
  const recent = [...state.history].sort((a, b) => new Date(b.date) - new Date(a.date)).slice(0, 5);
  const listEl = $("#home-recent-list");
  const emptyEl = $("#home-recent-empty");
  listEl.innerHTML = "";
  emptyEl.classList.toggle("hidden", recent.length > 0);
  recent.forEach((h) => listEl.appendChild(buildRecentRow(h)));
}

function buildRecentRow(h) {
  const row = document.createElement("div");
  row.className = "recent-row";
  row.innerHTML = `
    <div class="recent-thumb">${ICONS.image}</div>
    <div class="recent-info">
      <div class="rn">${esc(h.product || "Unnamed product")}</div>
      <div class="rd">${esc(fmtDate(h.date))}</div>
    </div>
    <span class="status-chip ${h.status}"><span class="status-dot"></span>${statusLabel(h.status)}</span>
  `;
  row.addEventListener("click", () => openHistoryEntry(h.id, "home"));
  return row;
}

function statusLabel(status) {
  if (status === "COMPLIANT") return "Compliant";
  if (status === "NON-COMPLIANT") return "Flagged";
  if (status === "REVIEW") return "Review";
  return status;
}

function fuStageOf(fu) {
  // Mirrors the server's case_stage() so legacy docs (status without stage) read correctly.
  let st = String((fu || {}).stage || "").toLowerCase();
  const s = String((fu || {}).status || "NONE").toUpperCase();
  const open = ["OPEN", "ASSIGNED", "IN_PROGRESS", "OVERDUE", "ESCALATED"].includes(s);
  if (st === "resolved" && open) st = "notice";
  if (st && st !== "none") return st;
  if (s === "NONE") return "none";
  if (s === "RESOLVED") return "resolved";
  if (s === "ESCALATED") return "legal";
  if (s === "IN_PROGRESS") return "verification";
  return "notice";
}

function fuStageLabel(fu) {
  const st = fuStageOf(fu);
  if (st === "none") return "Not started";
  if (st === "notice") return "Notice sent";
  if (st === "verification") return "Under supervisor review";
  if (st === "challan") return "Challan issued";
  if (st === "legal") return "Legal escalation";
  if (st === "resolved") return "Resolved";
  return null;
}

function fuSla(fu) {
  const due = fu && fu.due_date ? new Date(fu.due_date).getTime() : NaN;
  if (!isFinite(due)) return null;
  const ms = due - Date.now();
  const abs = Math.abs(ms);
  const d = Math.floor(abs / 86400000);
  const h = Math.floor((abs % 86400000) / 3600000);
  const text = d >= 1 ? `${d}d` : h >= 1 ? `${h}h` : `${Math.max(1, Math.floor(abs / 60000))}m`;
  return {
    overdue: ms < 0,
    label: ms < 0 ? `${text} overdue` : `${text} left`,
    cls: ms < 0 ? "over" : d < 2 ? "soon" : "ok",
  };
}

function fuMetaBits(h) {
  const fu = h.followUp || {};
  const sla = fuSla(fu);
  const stage = fuStageOf(fu);
  const prio = String(fu.priority || "medium").toLowerCase();
  return `
    <div class="fu-badges">
      <span class="stage-chip stage-${esc(stage)}">${esc(fuStageLabel(fu) || "Open")}</span>
      ${sla ? `<span class="sla-chip ${sla.cls}">${ICONS.clock}${esc(sla.label)}</span>` : ""}
      <span class="prio-chip prio-${esc(prio)}">${esc(prio)} priority</span>
    </div>`;
}

function fuTimelineEvents(fu) {
  const evs = [...(fu.history || [])];
  const seen = new Set(evs.map((e) => `${e.at}|${e.action}|${e.note}`));
  (fu.notes || []).forEach((n) => {
    const key = `${n.at}|note|${n.text}`;
    if (seen.has(key)) return;
    evs.push({ at: n.at, by: n.by, by_name: n.by_name, action: "note", note: n.text });
  });
  return evs.sort((a, b) => new Date(a.at || 0) - new Date(b.at || 0));
}

const FU_ACTION_LABELS = {
  open: "Follow-up opened",
  assign: "Officer assigned",
  accept: "Accepted by officer",
  note: "Note added",
  resolve: "Marked resolved",
  reopen: "Case reopened",
  escalate: "Escalated",
  initiate: "Case initiated — notice sent",
  generate_notice: "Notice sent to enterprise",
  record_outcome: "Re-inspection outcome recorded",
  generate_challan: "Challan issued",
  mark_challan_paid: "Challan paid",
  escalate_legal: "Escalated to legal",
  resolve_case: "Case resolved",
  reopen_case: "Case reopened",
  revisit: "Re-visit captured",
};

function fuDueMs(fu) {
  const due = (fu || {}).due_date ? new Date(fu.due_date).getTime() : NaN;
  return isFinite(due) ? due : 8.64e15;
}

function followFuCases() {
  return (state.followups || []).filter(isFollowupOpen)
    .sort((a, b) => fuDueMs(a.followUp) - fuDueMs(b.followUp));
}

function findFuCase(runId) {
  return (state.followups || []).find((x) => x.runId === runId)
    || state.history.find((x) => x.runId === runId)
    || null;
}

let _fuSig = "";
let _historyFilter = "all";
let _revisitFilter = "all";
function fuSig(list) {
  return (list || []).map((x) => {
    const fu = x.followUp || {};
    return `${x.runId}:${String(fu.stage || "")}:${String(fu.status || "")}:${fu.awaiting_challan ? "A" : ""}:${fu.resolved_at || ""}`;
  }).sort().join("|");
}

async function refreshFollowupUI() {
  renderFollowupBanner();
  const active = document.querySelector(".screen.active");
  if (!active) return;
  try {
    if (active.id === "screen-home") await renderHome();
    if (active.id === "screen-history") await renderHistory(_historyFilter || "all");
    if (active.id === "screen-reports") await renderReports();
    if (active.id === "screen-followup" && _fuCaseRunId && !_fuOutcomeAnimating) renderFollowupCase();
  } catch (e) { /* keep current view */ }
}

async function refreshCurrentScreen(btn) {
  const active = document.querySelector(".screen.active");
  if (!active || !btn || btn.classList.contains("spinning")) return;
  btn.classList.add("spinning");
  try {
    await syncHistoryFromServer();
    _fuSig = fuSig(state.followups);
    if (active.id === "screen-home") await renderHome();
    if (active.id === "screen-history") await renderHistory(_historyFilter || "all");
    if (active.id === "screen-reports") await renderReports();
    if (active.id === "screen-profile") renderProfile();
    toast("Refreshed");
  } finally {
    setTimeout(() => btn.classList.remove("spinning"), 350);
  }
}

async function pollOfficerFollowups() {
  // Real-time follow-up updates: lightweight 20s poll, never interrupts photo flow.
  try {
    if (document.hidden || !state.officer) return;
    const active = document.querySelector(".screen.active");
    if (active && ["screen-capture", "screen-analyzing", "screen-result"].includes(active.id)) return;
    const fres = await authFetch("/api/officer/followups");
    const fdata = await fres.json();
    const list = Array.isArray(fdata.followups) ? fdata.followups.map(mapScanDoc) : [];
    const sig = fuSig(list);
    if (!_fuSig) { _fuSig = sig; return; }
    if (sig === _fuSig) return;
    const known = new Map((state.followups || []).map((x) => [x.runId, fuSig([x])]));
    const fresh = list.filter((x) => !known.has(x.runId));
    const moved = list.filter((x) => known.has(x.runId) && known.get(x.runId) !== fuSig([x]));
    const wasViewed = _fuCaseRunId && known.has(_fuCaseRunId) && !list.some((x) => x.runId === _fuCaseRunId);
    state.followups = list;
    _fuSig = sig;
    await refreshFollowupUI();
    fresh.forEach((f) => toast(`New follow-up assigned: ${f.product || "case"}`));
    moved.forEach((m) => toast(`${m.product || "Case"}: ${fuStageLabel(m.followUp || m.follow_up || {}) || "updated"}`));
    if (wasViewed) {
      // The case the officer was viewing dropped out of the open queue — most likely supervisor resolved it.
      await syncHistoryFromServer();
      await refreshFollowupUI();
      toast("Case resolved by supervisor");
    }
  } catch (e) { /* best-effort; focus-resync is the backstop */ }
}

function renderFollowupBanner() {
  let banner = $("#home-followup-card");
  if (!banner) {
    const anchor = $("#home-recent-card");
    if (!anchor) return;
    banner = document.createElement("div");
    banner.className = "card";
    banner.id = "home-followup-card";
    banner.style.cssText = "padding:10px 12px;margin-top:10px;";
    anchor.parentNode.insertBefore(banner, anchor);
  }
  const open = followFuCases();
  if (!open.length) {
    banner.innerHTML = "";
    banner.style.display = "none";
    return;
  }
  banner.style.display = "";
  banner.innerHTML = `
    <div class="section-title" style="margin:2px 0 8px;">Follow-ups assigned (${open.length})</div>
    ${open.slice(0, 3).map((h) => {
      return `<div class="hist-item fu-item" data-fu-row="${esc(h.runId)}">
        <div class="hist-thumb">${ICONS.warn}</div>
        <div class="hist-info">
          <div class="hn">${esc(h.product || "Unnamed product")}</div>
          <div class="hd">${[h.brand, h.city].filter(Boolean).map((v) => esc(v)).join(" · ") || esc(fmtDate(h.date))}</div>
          ${fuMetaBits(h)}
        </div>
        <div class="hist-right">${ICONS.arrowRight}</div>
      </div>`;
    }).join("")}
    ${open.length > 3 ? `<button class="fu-more" id="fu-banner-more">View all ${open.length} follow-ups in History</button>` : ""}`;
  const more = $("#fu-banner-more");
  if (more) {
    more.innerHTML += ` ${ICONS.arrowRight}`;
    more.addEventListener("click", async () => {
      await renderHistory("FOLLOWUP");
      showScreen("history");
    });
  }
  banner.querySelectorAll("[data-fu-row]").forEach((row) => row.addEventListener("click", () => {
    openFollowupCase(row.dataset.fuRow, "home");
  }));
}

function startRevisit(runId, origin) {
  state.pendingParentRun = runId;
  startCaptureFlow(origin || "home");
  $("#capture-hint").textContent = "Re-visit: capture fresh photos of the same product for follow-up closure.";
  toast("Re-visit started — photos will link to the original case");
}

async function fuCaseAction(runId, body, okMsg) {
  try {
    const res = await authFetch(`/api/inspection/${runId}/followup`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) { toast((data && data.detail) || "Action failed"); return false; }
    const local = findFuCase(runId);
    if (local && data.follow_up) local.followUp = data.follow_up;
    await syncHistoryFromServer();
    _fuSig = fuSig(state.followups);
    await refreshFollowupUI();
    if (okMsg) toast(okMsg);
    return true;
  } catch (e) {
    toast("Could not reach the server");
    return false;
  }
}

async function recordFollowupOutcome(runId, result) {
  const ok = await fuCaseAction(runId, { action: "record_outcome", result }, "");
  if (ok) {
    const h = findFuCase(runId);
    const label = result === "compliant" ? "now compliant" : "still non-compliant";
    toast(`Outcome: ${label} · ${fuStageLabel((h && h.followUp) || {}) || "updated"}`);
  }
  return ok;
}

async function addFollowupNote(runId, text) {
  return fuCaseAction(runId, { action: "add_note", note: text }, "Note added");
}

/* ============================================================
   FOLLOW-UP CASE DETAIL
   ============================================================ */
let _fuCaseRunId = null;
let _fuCaseReturnTo = "home";
let _fuNoteSubmitted = false;
let _fuOutcomeAnimating = false;

function officerActed(fu) {
  const me = state.officer ? String(state.officer.id) : null;
  const evs = (fu && fu.history) || [];
  if (me && evs.some((e) => e.action === "record_outcome" && String(e.by || "") === me)) return true;
  if (String((fu || {}).status || "NONE").toUpperCase() === "RESOLVED") return true;
  const stage = fuStageOf(fu);
  return stage === "challan" || stage === "legal";
}

async function openFollowupCase(runId, origin) {
  const h = findFuCase(runId);
  if (!h) { toast("Case not found"); return; }
  _fuOutcomeAnimating = false;
  _fuCaseRunId = runId;
  _fuCaseReturnTo = origin || "home";
  await syncHistoryFromServer();
  renderFollowupCase();
  showScreen("followup");
}

function renderFollowupCase() {
  const body = $("#followup-body");
  if (!body) return;
  const noteEl = $("#fu-note-text");
  const draft = noteEl && !_fuNoteSubmitted ? noteEl.value : "";
  _fuNoteSubmitted = false;
  const h = findFuCase(_fuCaseRunId);
  if (!h) {
    body.innerHTML = `<div class="empty-note">This case is no longer in your follow-up queue.</div>`;
    return;
  }
  const fu = h.followUp || {};
  const stage = fuStageOf(fu);
  const sla = fuSla(fu);
  const prio = String(fu.priority || "medium").toLowerCase();
  const open = isFollowupOpen(h);
  const ownScan = state.history.some((x) => x.runId === h.runId);
  const events = fuTimelineEvents(fu);
  const outcomeEnabled = stage === "notice" || stage === "verification";
  const acted = officerActed(fu);
  const showActions = _fuOutcomeAnimating || !acted;

  body.innerHTML = `
    <div class="card fu-case-head">
      <div class="fu-case-title">
        <div class="hist-thumb">${ICONS.warn}</div>
        <div class="fu-case-names">
          <div class="hn">${esc(h.product || "Unnamed product")}</div>
          <div class="hd">${[h.brand, h.city, fmtDate(h.date)].filter(Boolean).map((v) => esc(v)).join(" · ")}</div>
        </div>
      </div>
      ${fuMetaBits(h)}
      <div class="kv-row"><span class="k">Inspection</span><span class="v">${esc(h.id)}</span></div>
      <div class="kv-row"><span class="k">Scan status</span><span class="v"><span class="status-chip ${esc(h.status)}"><span class="status-dot"></span>${esc(statusLabel(h.status))}</span></span></div>
      <div class="kv-row"><span class="k">Priority</span><span class="v">${esc(prio)}</span></div>
      <div class="kv-row"><span class="k">SLA</span><span class="v">${fu.due_date ? `${esc(fmtDate(fu.due_date))}${sla ? ` — <b class="sla-text ${sla.cls}">${esc(sla.label)}</b>` : ""}` : "Not set"}</span></div>
    </div>

    <div class="section-title">Case progress</div>
    <div class="fu-stage-track">
      ${[
        { s: "notice", label: "Notice + re-visit" },
        { s: "verification", label: "Supervisor review" },
        { s: "challan", label: "Challan / legal" },
        { s: "resolved", label: "Closed" },
      ].map((node, i) => {
        const order = { none: -1, notice: 0, verification: 1, challan: 2, legal: 2, resolved: 3 };
        const cur = order[stage];
        const cls = cur > i ? "done" : cur === i ? "current" : "";
        return `<div class="fu-stage-node ${cls}"><span class="fsn-dot">${cls === "done" ? ICONS.check : ""}</span><span>${esc(node.label)}</span></div>`;
      }).join("")}
    </div>
    ${fu.awaiting_challan ? `<div class="coverage-note warn">${ICONS.flag}<span><b>Challan ready.</b> The re-inspection found the product still non-compliant — your supervisor can now raise the challan.</span></div>` : ""}

    ${showActions ? `
    <div id="fu-actions-wrap">
      <div class="section-title">Actions</div>
      <div class="card fu-actions">
        <button class="btn btn-outline" id="fu-case-revisit">${ICONS.camera}<span>Start re-visit</span></button>
        ${ownScan ? `<button class="btn btn-ghost" id="fu-case-report">${ICONS.arrowRight}<span>Open original report</span></button>` : ""}
        ${open && outcomeEnabled ? `
          <div class="fu-outcome-row">
            <button class="btn btn-primary btn-sm" id="fu-outcome-ok">${ICONS.check}<span>Compliant</span></button>
            <button class="btn btn-danger-outline btn-sm" id="fu-outcome-bad">${ICONS.cross}<span>Still non-compliant</span></button>
          </div>
          <div class="lr-sub" style="text-align:center;margin-top:2px;">Record the outcome after you have completed the re-visit scan.</div>
        ` : ""}
        ${open && !outcomeEnabled ? `<div class="lr-sub" style="text-align:center;">Outcome recording is available once your supervisor issues a notice.</div>` : ""}
      </div>
    </div>` : ""}

    <div class="section-title">Add note</div>
    <div class="card fu-note-card">
      <textarea class="verify-input fu-note-input" id="fu-note-text" rows="3" placeholder="e.g. Shopkeeper promised to correct MRP declaration by Friday."></textarea>
      <button class="btn btn-primary btn-sm" id="fu-note-add">${ICONS.note}<span>Add note</span></button>
    </div>

    <div class="section-title">Case timeline</div>
    <div class="card">
      ${events.length ? `<div class="fu-timeline">${events.map((e) => `
        <div class="fu-tl-item">
          <span class="fu-tl-dot">${ICONS.dot}</span>
          <div class="fu-tl-body">
            <div class="fu-tl-act">${esc(FU_ACTION_LABELS[e.action] || String(e.action || "update").replace(/_/g, " "))}</div>
            ${e.note ? `<div class="fu-tl-note">${esc(e.note)}</div>` : ""}
            <div class="fu-tl-meta">${esc(e.by_name || e.by || "system")} · ${esc(fmtDate(e.at))}</div>
          </div>
        </div>`).join("")}</div>` : `<div class="empty-note">No activity on this case yet.</div>`}
    </div>
  `;

  const rv = $("#fu-case-revisit");
  if (rv) rv.addEventListener("click", () => startRevisit(h.runId, "followup"));
  const rep = $("#fu-case-report");
  if (rep) rep.addEventListener("click", () => openHistoryEntry(h.id, "followup"));
  const okB = $("#fu-outcome-ok");
  if (okB) okB.addEventListener("click", () => confirmOutcome(h, "compliant", okB));
  const badB = $("#fu-outcome-bad");
  if (badB) badB.addEventListener("click", () => confirmOutcome(h, "non_compliant", badB));
  const noteB = $("#fu-note-add");
  if (noteB) noteB.addEventListener("click", async () => {
    const inp = $("#fu-note-text");
    const text = inp.value.trim();
    if (!text) { toast("Type a note first"); return; }
    noteB.disabled = true;
    _fuNoteSubmitted = true;
    const ok = await addFollowupNote(h.runId, text);
    if (!ok) _fuNoteSubmitted = false;
    noteB.disabled = false;
  });
  const noteInp = $("#fu-note-text");
  if (noteInp && draft) noteInp.value = draft;
}

async function confirmOutcome(h, result, btn) {
  const label = result === "compliant" ? "compliant" : "still non-compliant";
  const go = await confirmSheet(`The supervisor will be notified immediately.`, { title: `Mark as ${label}?`, okLabel: "Mark", danger: result !== "compliant" });
  if (!go) return;
  const other = result === "compliant" ? $("#fu-outcome-bad") : $("#fu-outcome-ok");
  btn.disabled = true;
  if (other) other.disabled = true;
  _fuOutcomeAnimating = true;
  const ok = await recordFollowupOutcome(h.runId, result);
  if (!ok) { _fuOutcomeAnimating = false; btn.disabled = false; if (other) other.disabled = false; return; }
  const wrap = $("#fu-actions-wrap");
  if (wrap) {
    wrap.style.maxHeight = wrap.scrollHeight + "px";
    requestAnimationFrame(() => {
      wrap.classList.add("fu-collapse");
      wrap.style.maxHeight = "0px";
    });
    setTimeout(() => {
      _fuOutcomeAnimating = false;
      if (_fuCaseRunId === h.runId && $("#screen-followup").classList.contains("active")) renderFollowupCase();
    }, 400);
  } else {
    _fuOutcomeAnimating = false;
    if (_fuCaseRunId) renderFollowupCase();
  }
}

/* ============================================================
   CAPTURE
   ============================================================ */
function startCaptureFlow(origin) {
  state.resultOrigin = origin;
  if (origin !== "revisit") state.pendingParentRun = state.pendingParentRun || null;
  state.photos = [];
  renderPhotoStrip();
  updateCaptureState();
  if (!state.pendingParentRun) {
    $("#capture-hint").textContent = "Add up to 6 photos of the package — front, back and close-ups of small print.";
  }
  showScreen("capture");
}

async function addPhotoFiles(fileList) {
  for (const file of fileList) {
    if (state.photos.length >= MAX_PHOTOS) {
      toast(`Maximum ${MAX_PHOTOS} photos per inspection`);
      break;
    }
    if (!file || !file.type.startsWith("image/")) continue;
    const dataUrl = await fileToDataUrl(file);
    state.photos.push({ file, dataUrl, name: file.name });
  }
  renderPhotoStrip();
  updateCaptureState();
}

function renderPhotoStrip() {
  const strip = $("#photo-strip");
  strip.innerHTML = "";
  if (!state.photos.length) {
    strip.innerHTML = `<div class="empty-note">No photos yet — upload or capture up to ${MAX_PHOTOS}.</div>`;
    return;
  }
  state.photos.forEach((shot, idx) => {
    const tile = document.createElement("div");
    tile.className = "extra-shot";
    tile.innerHTML = `<img src="${shot.dataUrl}" alt="Photo ${idx + 1}"><button type="button" aria-label="Remove photo ${idx + 1}">${ICONS.cross}</button>`;
    tile.querySelector("button").addEventListener("click", () => {
      state.photos.splice(idx, 1);
      renderPhotoStrip();
      updateCaptureState();
    });
    strip.appendChild(tile);
  });
}

function collectAllShots() {
  return state.photos;
}

function updateCaptureState() {
  const n = state.photos.length;
  $("#capture-count").textContent = n === 0 ? "0 images captured" : `${n} of ${MAX_PHOTOS} images selected`;
  $("#photo-count-sub").textContent = n ? `${n} / ${MAX_PHOTOS}` : "";
  $("#btn-proceed-analysis").disabled = n === 0;
}

function onProceedToAnalysis() {
  const shots = collectAllShots();
  if (!shots.length) return;
  runAnalysis(shots);
}

/* ============================================================
   ANALYZING
   ============================================================ */
function renderAnalysisSteps() {
  const list = $("#analyzing-steps");
  list.innerHTML = "";
  ANALYSIS_STEPS.forEach((label, i) => {
    const row = document.createElement("div");
    row.className = "step-row";
    row.dataset.step = i;
    row.innerHTML = `<span class="step-icon"><span class="spinner"></span></span><span>${esc(label)}</span>`;
    list.appendChild(row);
  });
}

function setStepState(i, cls) {
  const row = $(`.step-row[data-step="${i}"]`);
  if (!row) return;
  row.classList.remove("active", "done");
  if (cls) row.classList.add(cls);
  const icon = row.querySelector(".step-icon");
  icon.innerHTML = cls === "done" ? ICONS.check : cls === "active" ? '<span class="spinner"></span>' : "";
}

function setRingProgress(pct) {
  const ring = $("#ring-fg");
  const offset = RING_CIRCUMFERENCE * (1 - Math.min(100, Math.max(0, pct)) / 100);
  ring.style.strokeDashoffset = String(offset);
  $("#ring-pct").textContent = `${Math.round(pct)}%`;
}

async function runAnalysis(shots) {
  state.resultOrigin = state.resultOrigin || "home";
  _analyzingBusy = true;
  showScreen("analyzing");
  renderAnalysisSteps();
  setRingProgress(0);
  setStepState(0, "active");

  let stepIndex = 0;
  const stepTimer = setInterval(() => {
    if (stepIndex < ANALYSIS_STEPS.length - 1) {
      setStepState(stepIndex, "done");
      stepIndex += 1;
      setStepState(stepIndex, "active");
    }
    const softCap = Math.min(90, Math.round(((stepIndex + 0.5) / ANALYSIS_STEPS.length) * 100));
    setRingProgress(softCap);
  }, 900);

  try {
    const formData = new FormData();
    shots.forEach((shot) => formData.append("files", shot.file, shot.name));
    formData.append("backend", "paddle");
    // Officer identity comes from the signed-in session, not the client.
    if (state.location) {
      formData.append("lat", String(state.location.lat));
      formData.append("lng", String(state.location.lng));
    }
    if (state.city) formData.append("city", state.city);
    if (state.pendingParentRun) formData.append("parent_run_id", state.pendingParentRun);

    const response = await authFetch("/api/scan", { method: "POST", body: formData });
    const data = await response.json();
    clearInterval(stepTimer);
    _analyzingBusy = false;
    if (!response.ok || data.error) {
      const detail = (data.warnings && data.warnings[0]) || data.error || "Scan failed";
      throw new Error(detail);
    }

    for (let i = stepIndex; i < ANALYSIS_STEPS.length; i++) {
      setStepState(i, "done");
      setRingProgress(Math.round(((i + 1) / ANALYSIS_STEPS.length) * 100));
      await sleep(140);
    }
    _analyzingBusy = false;
    setRingProgress(100);
    await sleep(280);
    handleScanSuccess(data, shots);
  } catch (err) {
    clearInterval(stepTimer);
    _analyzingBusy = false;
    toast(err.message || "Scan failed — please try again.");
    showScreen("capture");
  }
}

/* ============================================================
    Scan result → history entry
    ============================================================ */
async function handleScanSuccess(data, shots) {
  state.currentRun = data;
  const c = data.compliance;
  const fields = c.fields || {};

  const entry = {
    id: data.inspection_id,
    runId: (data.result_file || "").split("/")[2] || null,
    date: new Date().toISOString(),
    product: fields.product_name && fields.product_name.value ? fields.product_name.value : "Unnamed product",
    manufacturer: fields.manufacturer && fields.manufacturer.value ? fields.manufacturer.value : null,
    netQuantity: fields.net_quantity && fields.net_quantity.value ? fields.net_quantity.value : null,
    status: c.overall_status,
    passed: c.summary.passed,
    failed: c.summary.failed,
    review: c.summary.review,
    submitted: false,
    reportGenerated: false,
    imageCount: (data.images || []).length,
    parentRunId: state.pendingParentRun || null,
    followUp: data.follow_up || { status: "NONE" },
    raw: data,
  };
  state.pendingParentRun = null;

  state.currentHistoryId = entry.id;
  // Optimistically show, then sync authoritative history from MongoDB
  // so supervisor dashboard sees it instantly.
  const existingIdx = state.history.findIndex((h) => h.id === entry.id);
  if (existingIdx >= 0) state.history[existingIdx] = entry; else state.history.unshift(entry);
  try { localStorage.setItem(historyKey(), JSON.stringify(state.history.map((h) => ({ ...h, raw: null })))); } catch (e) {}

  const recommendation = c.capture_recommendation;
  if (recommendation && recommendation.capture_required) {
    $("#capture-hint").textContent = recommendation.capture_instruction || recommendation.reason;
  }

  renderResult(data);
  showScreen("result");
  // Refresh authoritative state in background
  await syncHistoryFromServer();
  // Re-attach raw for current view after sync stripped it
  const refreshed = state.history.find((h) => h.id === entry.id);
  if (refreshed) { refreshed.raw = data; state.currentHistoryId = refreshed.id; }
}

function stripBoxesForStorage(data) {
  // Keep enough raw evidence for the offline history viewer, while preventing
  // unusually dense labels from exhausting local browser storage.
  const clone = JSON.parse(JSON.stringify(data));
  (clone.images || []).forEach((img) => {
    img.boxes = (img.boxes || []).slice(0, 200).map(({ text, confidence, bbox }) => ({ text, confidence, bbox }));
  });
  return clone;
}

async function openHistoryEntry(id, origin) {
  let entry = state.history.find((h) => h.id === id);
  if (!entry) return;
  state.resultOrigin = origin;
  state.currentHistoryId = id;
  // If raw was stripped from cache, fetch full result from server
  if (!entry.raw && entry.runId) {
    try {
      const detail = await (await authFetch(`/api/officer/scans/${entry.runId}`)).json();
      if (detail && detail.result) {
        // Reconstruct a result-shaped object compatible with renderResult
        entry.raw = {
          inspection_id: detail.inspection_id || detail.result.inspection_id || entry.id,
          compliance: detail.result.compliance,
          images: detail.result.images,
          disclaimer: detail.result.disclaimer,
          legal_notice: detail.result.legal_notice,
          warnings: detail.result.warnings || [],
          result_file: `/files/${entry.runId}/result.json`,
        };
      } else {
        // Fallback to file endpoint
        const r = await authFetch(`/api/result/${entry.runId}`);
        entry.raw = await r.json();
      }
      // Update cache entry
      const idx = state.history.findIndex((h) => h.id === id);
      if (idx >= 0) state.history[idx].raw = entry.raw;
    } catch (e) {
      toast("Could not load scan details");
      return;
    }
  }
  state.currentRun = entry.raw;
  if (!state.currentRun) { toast("Scan details unavailable offline"); return; }
  renderResult(entry.raw);
  showScreen("result");
}

/* ============================================================
   RESULT
   ============================================================ */
function renderResult(data) {
  state.evidenceIdx = 0;
  state.evidenceMode = "original";
  state.showOcrBoxes = false;
  state.activeEvidenceField = null;
  activateResultTab("summary");
  renderSummary(data);
  renderFindings(data.compliance);
  renderEvidence(data.images || []);
}

/* ---------------- Summary ---------------- */
function renderSummary(data) {
  $("#tab-summary").classList.remove("enter");
  const c = data.compliance;
  const fields = c.fields || {};
  const images = data.images || [];
  const entry = currentEntry();
  const locText = state.location
    ? `${state.location.lat.toFixed(4)}, ${state.location.lng.toFixed(4)}`
    : "Location unavailable";

  $("#sum-id").textContent = data.inspection_id;
  $("#sum-sub").textContent = `${fmtDate(entry ? entry.date : new Date().toISOString())} · ${locText}`;

  const total = c.summary.total_checks || (c.summary.passed + c.summary.failed + c.summary.review);
  const verdict = $("#sum-verdict");
  if (c.overall_status === "NON-COMPLIANT") {
    verdict.className = "verdict bad";
    verdict.innerHTML = `<div class="verdict-ic">${ICONS.warn}</div><div><h2>Action Required</h2><div class="v-sub">${c.summary.failed} of ${total} checks need attention</div><div class="v-desc">Some mandatory declarations are missing or unclear. Review the findings below.</div></div>`;
  } else if (c.overall_status === "REVIEW") {
    verdict.className = "verdict warn";
    verdict.innerHTML = `<div class="verdict-ic">${ICONS.warn}</div><div><h2>Needs Review</h2><div class="v-sub">${c.summary.review} of ${total} checks need a second look</div><div class="v-desc">Some declarations need officer verification. Review the findings below.</div></div>`;
  } else {
    verdict.className = "verdict ok";
    verdict.innerHTML = `<div class="verdict-ic">${ICONS.check}</div><div><h2>Compliant</h2><div class="v-sub">All ${total} checks passed</div><div class="v-desc">All mandatory declarations were extracted with sufficient confidence.</div></div>`;
  }

  $("#sum-pass").textContent = c.summary.passed;
  $("#sum-fail").textContent = c.summary.failed;
  $("#sum-review").textContent = c.summary.review;

  // Follow-up banner for this entry (assigned by supervisor or auto-opened)
  try {
    const fuEntry = currentEntry();
    const fu = fuEntry ? fuEntry.followUp : null;
    let fuBanner = $("#sum-followup");
    if (fu && ["OPEN", "ASSIGNED", "IN_PROGRESS", "OVERDUE", "ESCALATED"].includes((fu.status || "NONE").toUpperCase())) {
      if (!fuBanner) {
        fuBanner = document.createElement("div");
        fuBanner.id = "sum-followup";
        fuBanner.className = "card";
        verdict.parentNode.insertBefore(fuBanner, verdict.nextSibling);
      }
      fuBanner.style.display = "";
      fuBanner.innerHTML = `
        <div class="card-head"><div class="card-ic blue">${ICONS.warn}</div><div class="card-title">Follow-up · ${esc(fuStageLabel(fu) || fu.status || "Open")}</div></div>
        ${fuMetaBits(fuEntry)}
        <div class="quality-sub" style="margin:10px 0 0;">${esc(fu.note || "Supervisor requested a re-visit.")}</div>
        <div class="report-actions" style="margin-top:10px;">
          <button class="btn btn-primary" id="fu-case-open">Open case</button>
          <button class="btn btn-outline" id="fu-revisit">Start Re-visit</button>
        </div>`;
      const openBtn = $("#fu-case-open");
      if (openBtn) openBtn.addEventListener("click", () => { if (fuEntry.runId) openFollowupCase(fuEntry.runId, "result"); });
      const rv = $("#fu-revisit");
      if (rv) rv.addEventListener("click", () => { if (fuEntry.runId) startRevisit(fuEntry.runId, "result"); });
    } else if (fuBanner) {
      fuBanner.style.display = "none";
      fuBanner.innerHTML = "";
    }
  } catch (e) { /* banner optional */ }

  // Product card
  const firstImg = images[0];
  $("#sum-thumb").innerHTML = firstImg
    ? `<img src="${firstImg.annotated_url}" alt="Product thumbnail">`
    : ICONS.image;
  $("#sum-product-name").textContent = (fields.product_name && fields.product_name.value) || "Product name not detected";

  const rowsEl = $("#sum-prod-rows");
  rowsEl.innerHTML = "";
  const prodRows = [
    { k: "Manufacturer", f: fields.manufacturer },
    { k: "Net Quantity", f: fields.net_quantity },
    { k: "MRP", f: fields.mrp, money: true },
  ];
  const extraRows = [
    { k: "Address", f: fields.address },
    { k: "Packing date", f: fields.date },
    { k: "Consumer care", f: fields.consumer_care },
    { k: "Country of origin", f: fields.country_of_origin },
  ];
  prodRows.forEach((r) => rowsEl.appendChild(buildProdRow(r.k, r.f, r.money)));
  const extraWrap = document.createElement("div");
  extraWrap.className = "prod-extra";
  extraWrap.id = "sum-prod-extra";
  extraRows.forEach((r) => extraWrap.appendChild(buildProdRow(r.k, r.f, r.money)));
  rowsEl.appendChild(extraWrap);
  const moreBtn = $("#sum-view-more");
  moreBtn.classList.remove("open");
  moreBtn.firstChild.textContent = "View more ";

  // Scan quality
  const qualities = images.map((img) => img.quality).filter(Boolean);
  const avg = (fn) => qualities.length ? Math.round(qualities.reduce((a, q) => a + fn(q), 0) / qualities.length) : 0;
  const imgQ = avg((q) => q.sharpness_score || 0);
  const textQ = avg((q) => q.contrast_score || 0);
  const ocrConfs = Object.keys(fields)
    .filter((k) => k !== "readability" && fields[k] && fields[k].detected)
    .map((k) => (fields[k].confidence || 0) * 100);
  const ocrQ = ocrConfs.length ? Math.round(ocrConfs.reduce((a, b) => a + b, 0) / ocrConfs.length) : 0;
  setMiniRing("ring-img", imgQ);
  setMiniRing("ring-text", textQ);
  setMiniRing("ring-ocr", ocrQ);
  const meanQ = Math.round((imgQ + textQ + ocrQ) / 3);
  const chip = $("#sum-quality-chip");
  if (meanQ >= 75) {
    chip.className = "mini-chip";
    chip.textContent = "Good";
    $("#sum-quality-sub").textContent = "Images are clear and readable";
  } else if (meanQ >= 50) {
    chip.className = "mini-chip amber";
    chip.textContent = "Fair";
    $("#sum-quality-sub").textContent = "Most images are readable, some could be clearer";
  } else {
    chip.className = "mini-chip red";
    chip.textContent = "Poor";
    $("#sum-quality-sub").textContent = "Images are unclear — consider retaking";
  }
  const glareQ = avg((q) => q.glare_score || 0);
  let tip;
  if (qualities.length && glareQ < 60) {
    tip = "Tip: Avoid glare and shadows on the package for cleaner extraction.";
  } else if (imgQ <= textQ && imgQ <= ocrQ) {
    tip = "Tip: Hold the camera steady and fill the frame with the package.";
  } else if (ocrQ <= textQ) {
    tip = "Tip: Capture right and top views to improve detection of MRP and net quantity.";
  } else {
    tip = "Tip: Front and back covers are enough when all declarations are visible.";
  }
  $("#sum-tip").innerHTML = `${ICONS.warn}<span><b>${esc(tip.split(":")[0])}:</b>${esc(tip.split(":").slice(1).join(":"))}</span>`;

  // Coverage
  const captured = new Set(images.map(imageSide).filter(Boolean));
  const covGrid = $("#sum-cov-grid");
  covGrid.innerHTML = "";
  if (captured.size === 0 && images.length) {
    // Bulk/casual photos carry no side tags — show the photos themselves.
    $("#sum-cov-chip").textContent = `${images.length} photo${images.length > 1 ? "s" : ""}`;
    $("#sum-cov-chip").className = "mini-chip blue";
    images.forEach((img, i) => {
      const cell = document.createElement("div");
      cell.className = "cov-side";
      cell.innerHTML = `<div class="cov-photo"><img src="${img.annotated_url}" alt="Photo ${i + 1}"></div><span>Photo ${i + 1}</span>`;
      covGrid.appendChild(cell);
    });
  } else {
    $("#sum-cov-chip").textContent = `${captured.size} / 6`;
    $("#sum-cov-chip").className = "mini-chip " + (captured.size >= 6 ? "" : "blue");
    SIDES.forEach((side) => {
      const hit = captured.has(side);
      const cell = document.createElement("div");
      cell.className = "cov-side";
      cell.innerHTML = `<div class="cov-dot ${hit ? "hit" : "miss"}">${hit ? ICONS.check : ICONS.cross}</div><span>${SIDE_LABELS[side]}</span>`;
      covGrid.appendChild(cell);
    });
  }

  const panel = $("#tab-summary");
  void panel.offsetWidth;
  panel.classList.add("enter");
}

function buildProdRow(label, f, money) {
  const row = document.createElement("div");
  row.className = "kv-row";
  if (!f || !f.detected || f.value == null) {
    row.innerHTML = `<span class="k">${esc(label)}</span><span class="v missing">Not detected</span>`;
  } else if (money && (f.confidence || 0) < 0.6) {
    row.innerHTML = `<span class="k">${esc(label)}</span><span class="v unconfirmed">₹${esc(f.value)} (not confirmed)</span>`;
  } else {
    row.innerHTML = `<span class="k">${esc(label)}</span><span class="v">${money ? "₹" : ""}${esc(f.value)}</span>`;
  }
  return row;
}

function setMiniRing(id, pct) {
  const ring = document.getElementById(id);
  if (!ring) return;
  const clamped = Math.min(100, Math.max(0, pct));
  ring.classList.remove("ok", "mid", "low");
  ring.classList.add(clamped >= 75 ? "ok" : clamped >= 50 ? "mid" : "low");
  ring.style.strokeDasharray = String(MINI_RING_C);
  ring.style.strokeDashoffset = String(MINI_RING_C);
  requestAnimationFrame(() => requestAnimationFrame(() => {
    ring.style.strokeDashoffset = String(MINI_RING_C * (1 - clamped / 100));
  }));
  const label = document.getElementById(id + "-t");
  if (label) label.textContent = `${Math.round(clamped)}%`;
}

/* ---------------- Findings ---------------- */
function renderFindings(c) {
  const el = $("#findings-list");
  el.innerHTML = "";

  const fails = (c.checks || []).filter((r) => r.status === "FAIL");
  const mrpVerified = !!(c.fields && c.fields.mrp && c.fields.mrp.officer_verified);
  const conflicts = mrpVerified ? [] : (c.conflicts || []).map((conf) => ({
    id: "conflict",
    label: "MRP consistency",
    status: "FAIL",
    reason: conf.message,
    field: { value: conf.values.map((v) => "₹" + v).join(", "), detected: true, confidence: null },
  }));
  const attention = [...fails, ...conflicts];
  const reviews = (c.checks || []).filter((r) => r.status === "REVIEW" || r.status === "NOT_ASSESSABLE");
  const verified = (c.checks || []).filter((r) => r.status === "PASS");

  if (isAssisted()) {
    const total = attention.length + reviews.length + verified.length;
    const bar = document.createElement("div");
    bar.className = "assist-bar";
    bar.innerHTML = `Assisted check — confirm each value, correct where wrong. <b id="assist-count"></b>`;
    el.appendChild(bar);
    bar.dataset.total = String(total);
  }

  if (attention.length) {
    el.appendChild(buildFindGroup("bad", "Needs Attention", attention.length,
      isAssisted() ? "" : "Review and resolve these issues", attention));
  }
  if (reviews.length) {
    el.appendChild(buildFindGroup("warn", "Needs Review", reviews.length,
      isAssisted() ? "" : "Detected with low confidence — officer verification recommended", reviews));
  }
  if (verified.length) {
    el.appendChild(buildFindGroup("ok", "Verified", verified.length,
      isAssisted() ? "" : "Extracted with sufficient confidence", verified));
  }
  updateAssistProgress();
}

function updateAssistProgress() {
  const slot = $("#assist-count");
  if (!slot) return;
  const data = state.currentRun;
  if (!data || !data.compliance) { slot.textContent = ""; return; }
  const all = [...(data.compliance.checks || [])];
  const done = all.filter((r) => r.field && r.field.officer_verified).length;
  slot.textContent = `${done} of ${all.length} checked`;
}

function buildFindGroup(tone, title, count, sub, items) {
  const group = document.createElement("div");
  group.className = "find-group";
  group.dataset.tone = tone;
  const icon = tone === "bad" ? ICONS.cross : tone === "warn" ? ICONS.warn : ICONS.check;
  group.innerHTML = `
    <div class="find-group-head">
      <div class="find-group-ic ${tone}">${icon}</div>
      <h3>${esc(title)} (${count})</h3>
    </div>
    ${sub ? `<div class="find-group-sub">${esc(sub)}</div>` : ""}
  `;
  items.forEach((row) => group.appendChild(buildFindCard(row)));
  return group;
}

function buildFindCard(row) {
  const assisted = isAssisted();
  const tone = row.status === "FAIL" ? "bad" : (row.status === "REVIEW" || row.status === "NOT_ASSESSABLE") ? "warn" : "ok";
  const chip = row.status === "FAIL" ? "Required" : row.status === "NOT_ASSESSABLE" ? "Capture needed" : row.status === "REVIEW" ? "Unclear" : "Verified";
  const f = row.field || {};
  const confPct = f.confidence == null ? null : Math.round(f.confidence * 100);
  // Readability-style checks carry a score, not a correctable declaration.
  const confirmOnly = row.id === "readability" || row.id === "photo-quality";
  const checked = !!f.officer_verified;

  const card = document.createElement("div");
  card.className = "find-card";
  card.dataset.findId = row.id;
  const hasValue = f.detected && f.value != null;
  const shortVal = !hasValue ? "Not detected" : (row.id === "mrp" ? "₹" + f.value : String(f.value));
  card.innerHTML = `
    <button class="find-row" type="button">
      <div class="find-ic ${tone}">${findIconFor(row.id)}</div>
      <div class="find-main">
        <div class="find-top">
          <div class="find-label">${esc(row.label)}</div>
          <span class="find-chip ${tone}">${chip}</span>
        </div>
        <div class="find-val">${esc(shortVal)}${checked ? ` <span class="verify-tag">${ICONS.check} checked</span>` : ""}</div>
        ${assisted ? "" : `<div class="find-reason">${esc(row.reason)}</div>`}
      </div>
      <svg class="find-chev" width="16" height="16" viewBox="0 0 24 24" fill="none"><path d="m9 6 6 6-6 6" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>
    </button>
    <div class="find-detail">
      ${confPct == null ? "" : `<div class="find-conf">Confidence: ${confPct}%${f.officer_verified ? " · officer-checked" : ""}</div>`}
      ${assisted ? "" : (hasValue
        ? `<div>Detected value:</div><div class="detected"><b>${esc(row.id === "mrp" ? "₹" + f.value : f.value)}</b>${confPct == null ? "" : ` · ${confPct}% confidence`}</div>`
        : `<div>No value was extracted from the provided images.</div>`)}
      ${assisted ? `
      <div class="verify-block">
        ${confirmOnly ? "" : `<input class="verify-input" value="${esc(hasValue ? String(f.value) : "")}" placeholder="Enter correct value" aria-label="Correct value for ${esc(row.label)}">`}
        <button class="verify-btn${checked ? " done" : ""}" type="button" title="Confirm value" aria-label="Confirm value"${checked ? " disabled" : ""}>${ICONS.check}</button>
      </div>
      <div class="verify-state">${checked ? `${ICONS.check} Officer-checked` : ""}</div>`
      : ""}
    </div>
  `;
  const btn = card.querySelector(".find-row");
  const detail = card.querySelector(".find-detail");
  btn.addEventListener("click", () => {
    btn.classList.toggle("open");
    detail.classList.toggle("open");
  });
  if (assisted) {
    // Auto-expand cards that still need officer attention.
    if (tone !== "ok" && !checked) {
      btn.classList.add("open");
      detail.classList.add("open");
    }
    const vbtn = card.querySelector(".verify-btn");
    const vinput = card.querySelector(".verify-input");
    if (vbtn) {
      vbtn.addEventListener("click", () => {
        if (!vbtn.disabled) confirmFinding(row, card);
      });
      if (vinput && checked) wireReverify(card, f);
    }
  }
  return card;
}

async function confirmFinding(row, card) {
  const entry = currentEntry();
  const runId = entry ? entry.runId : null;
  // MRP-consistency conflicts resolve against the MRP declaration field.
  const fieldKey = row.id === "conflict" ? "mrp" : row.id;
  const input = card.querySelector(".verify-input");
  const typed = input ? input.value.trim().replace(/^(₹|Rs\.?\s*)/i, "") : "";
  const f = row.field || {};
  const aiVal = f.ai_value != null ? String(f.ai_value) : (f.value != null ? String(f.value) : "");
  const vbtn = card.querySelector(".verify-btn");
  const vstate = card.querySelector(".verify-state");
  if (vbtn) { vbtn.disabled = true; vbtn.textContent = "…"; }
  if (input) input._reverifyWired = false;
  // Update the local run first so summary / report / PDF all use the
  // officer-confirmed value and the rest of the flow is unchanged.
  if (f.ai_value == null) f.ai_value = f.value != null ? f.value : null;
  f.officer_verified = true;
  f.officer_id = state.officer ? state.officer.id : null;
  f.officer_value = typed || f.ai_value;
  if (typed && typed !== aiVal) {
    f.value = typed;
    f.detected = true;
    if (input) input.value = typed;
  }
  const c = state.currentRun && state.currentRun.compliance;
  if (row.id === "conflict" && c && c.fields && c.fields.mrp) {
    const mf = c.fields.mrp;
    if (mf.ai_value == null) mf.ai_value = mf.value != null ? mf.value : null;
    mf.officer_verified = true;
    mf.officer_id = f.officer_id;
    mf.officer_value = f.officer_value;
  }
  // A verified check settles into the "Verified" group.
  if (c && c.checks) {
    const chk = c.checks.find((r) => r === row || r.id === row.id);
    if (chk && chk.status !== "PASS") chk.status = "PASS";
  }
  updateAssistProgress();
  if (runId) {
    try {
      const res = await authFetch(`/api/inspection/${runId}/verify-field`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ field: fieldKey, value: f.officer_value }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data.error) throw new Error(data.error || "Save failed");
    } catch (e) {
      toast("Saved on device — server sync failed");
    }
  }
  if (vbtn) { vbtn.innerHTML = ICONS.check; vbtn.classList.add("done"); }
  const headVal = card.querySelector(".find-val");
  if (headVal) headVal.innerHTML = `${esc(row.id === "mrp" && f.value != null ? "₹" + f.value : (f.value != null ? String(f.value) : "Not detected"))} <span class="verify-tag">${ICONS.check} checked</span>`;
  if (vstate) vstate.innerHTML = `${ICONS.check} Officer-checked`;
  if (input && !input._reverifyWired) { wireReverify(card, f); input._reverifyWired = true; }
  updateAssistProgress();
  relocateVerifiedCard(card);
  toast("Value confirmed");
}

function wireReverify(card, f) {
  const vbtn = card.querySelector(".verify-btn");
  const vinput = card.querySelector(".verify-input");
  const vstate = card.querySelector(".verify-state");
  if (!vbtn || !vinput) return;
  vinput.addEventListener("input", () => {
    const typed = vinput.value.trim().replace(/^(₹|Rs\.?\s*)/i, "");
    const verified = String(f.officer_value ?? "").trim();
    if (typed !== verified) {
      vbtn.disabled = false;
      vbtn.classList.remove("done");
      if (vstate) vstate.innerHTML = "";
    } else {
      vbtn.disabled = true;
      vbtn.classList.add("done");
      if (vstate) vstate.innerHTML = `${ICONS.check} Officer-checked`;
    }
  });
}

function relocateVerifiedCard(card) {
  const list = $("#findings-list");
  if (!list) return;
  if (!card.closest("#findings-list")) { renderFindings(state.currentRun.compliance); return; }
  const group = card.parentElement;
  let okGroup = $$(".find-group", list).find((g) => g.dataset.tone === "ok");
  if (okGroup && okGroup.contains(card)) {
    refreshFindGroup(okGroup);
    refreshFindGroup(group);
    return;
  }
  card.classList.add("verifying-out");
  const detail = card.querySelector(".find-detail");
  const rowBtn = card.querySelector(".find-row");
  if (detail) detail.classList.remove("open");
  if (rowBtn) rowBtn.classList.remove("open");
  card.style.maxHeight = card.scrollHeight + "px";
  requestAnimationFrame(() => {
    card.style.maxHeight = "0px";
    card.style.opacity = "0";
    card.style.marginBottom = "0px";
  });
  setTimeout(() => {
    card.classList.remove("verifying-out");
    card.style.cssText = "";
    if (!okGroup) {
      okGroup = buildFindGroup("ok", "Verified", 0, "", []);
      list.appendChild(okGroup);
    }
    okGroup.appendChild(card);
    const ic = card.querySelector(".find-ic");
    if (ic) { ic.classList.remove("bad", "warn"); ic.classList.add("ok"); }
    const chip = card.querySelector(".find-chip");
    if (chip) { chip.classList.remove("bad", "warn"); chip.classList.add("ok"); chip.textContent = "Verified"; }
    card.classList.add("just-verified");
    setTimeout(() => card.classList.remove("just-verified"), 1200);
    refreshFindGroup(okGroup);
    refreshFindGroup(group);
  }, 320);
}

function refreshFindGroup(group) {
  if (!group) return;
  const n = group.querySelectorAll(".find-card").length;
  const h3 = group.querySelector(".find-group-head h3");
  if (h3) {
    const title = h3.textContent.replace(/\(\d+\)\s*$/, "").trim();
    h3.textContent = `${title} (${n})`;
  }
  if (group.dataset.tone !== "ok" && n === 0) group.classList.add("find-group-empty");
  else group.classList.remove("find-group-empty");
}

/* ---------------- Evidence ---------------- */
function renderEvidence(images) {
  const select = $("#ev-select");
  const viewer = $("#ev-image");
  const extracted = $("#ev-extracted");
  const grid = $("#ev-grid");
  const overlay = $("#ev-overlay");

  if (!images.length) {
    select.innerHTML = `<option>No images</option>`;
    $("#ev-count").textContent = "0 / 0";
    viewer.removeAttribute("src");
    overlay.innerHTML = "";
    extracted.innerHTML = `<div class="empty-note">No annotated images available.</div>`;
    grid.innerHTML = "";
    const subEmpty = $("#ev-extract-sub");
    if (subEmpty) subEmpty.textContent = "No image";
    const accEmpty = $("#ev-accuracy");
    if (accEmpty) accEmpty.textContent = "AI OCR • —";
    return;
  }

  state.evidenceIdx = Math.min(state.evidenceIdx || 0, images.length - 1);
  const idx = state.evidenceIdx;
  const img = images[idx];

  select.innerHTML = "";
  images.forEach((im, i) => {
    const opt = document.createElement("option");
    opt.value = i;
    opt.textContent = imageLabel(im, i);
    select.appendChild(opt);
  });
  select.value = String(idx);
  $("#ev-count").textContent = `${idx + 1} / ${images.length}`;
  const isAnnotated = state.evidenceMode === "annotated";
  const source = isAnnotated ? img.annotated_url : (img.original_url || img.annotated_url);
  viewer.src = source;
  viewer.alt = `${isAnnotated ? "Annotated" : "Original"} evidence — ${imageLabel(img, idx)}`;
  $$(".ev-mode-btn").forEach((button) => button.classList.toggle("active", button.dataset.evidenceMode === state.evidenceMode));
  $("#ev-show-ocr").checked = state.showOcrBoxes;
  const viewerWrap = $("#ev-viewer");
  viewerWrap.classList.remove("swap");
  void viewerWrap.offsetWidth;
  viewerWrap.classList.add("swap");
  $("#ev-extract-sub").textContent = imageLabel(img, idx);
  $("#ev-full").href = source;

  extracted.innerHTML = "";
  const imgFields = img.fields || {};
  // Header accuracy badge — mean confidence of detected declarations.
  const detectedConfs = Object.keys(FIELD_LABELS)
    .filter((k) => k !== "readability")
    .map((k) => imgFields[k])
    .filter((f) => f && f.detected && f.confidence != null)
    .map((f) => Number(f.confidence) * 100);
  const accuracyEl = $("#ev-accuracy");
  if (accuracyEl) {
    accuracyEl.textContent = detectedConfs.length
      ? `AI OCR • ${Math.round(detectedConfs.reduce((a, b) => a + b, 0) / detectedConfs.length)}% accuracy`
      : "AI OCR • —";
  }
  const EV_CHECK = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none"><circle cx="12" cy="12" r="10" fill="currentColor" opacity="0.18"/><path d="m8 12.5 2.7 2.7L16 9.5" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const EV_WARN = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none"><path d="M12 3.5 22 20H2L12 3.5Z" fill="currentColor" opacity="0.2"/><path d="M12 3.5 22 20H2L12 3.5Z" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><path d="M12 10v4.5M12 17.2v.01" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';
  const EV_INFO = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none"><circle cx="12" cy="12" r="9" stroke="currentColor" stroke-width="1.8"/><path d="M12 11v5M12 7.8v.01" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';
  const formatVal = (key, raw) => {
    let s = String(raw ?? "");
    if (key === "mrp" && s && !/^(₹|Rs\.?|INR)/i.test(s.trim())) s = "₹" + s.trim();
    return esc(s).replace(/\n/g, "<br>");
  };
  let shown = 0;
  Object.keys(FIELD_LABELS).forEach((key) => {
    if (key === "readability") return;
    const f = imgFields[key];
    if (!f) return;
    shown += 1;
    const row = document.createElement("div");
    row.className = "ext-row evidence-field" + (state.activeEvidenceField === key ? " selected" : "");
    const confPct = Math.round((f.confidence || 0) * 100);
    let pill;
    if (!f.detected) {
      pill = `<span class="ev-conf na"><span class="ev-dash">—</span>${EV_INFO}</span>`;
    } else if (confPct >= 85) {
      pill = `<span class="ev-conf high">${EV_CHECK}<b>${confPct}%</b></span>`;
    } else if (confPct >= 60) {
      pill = `<span class="ev-conf mid">${EV_WARN}<b>${confPct}%</b></span>`;
    } else {
      pill = `<span class="ev-conf low">${EV_WARN}<b>${confPct}%</b></span>`;
    }
    const val = !f.detected || f.value == null || String(f.value).trim() === ""
      ? `<span class="v not-detected">Not detected</span>`
      : `<span class="v">${formatVal(key, f.value)}</span>`;
    row.innerHTML = `<span class="k">${esc(FIELD_LABELS[key])}</span>${val}${pill}`;
    if (f.detected && f.bbox) {
      row.tabIndex = 0;
      row.setAttribute("role", "button");
      row.title = "Show this declaration on the image";
      const spotlight = () => { state.activeEvidenceField = state.activeEvidenceField === key ? null : key; renderEvidence(images); };
      row.addEventListener("click", spotlight);
      row.addEventListener("keydown", (event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); spotlight(); } });
    }
    extracted.appendChild(row);
  });
  if (!shown) extracted.innerHTML = `<div class="empty-note">No text extracted from this image.</div>`;

  renderEvidenceOverlay(img, imgFields, overlay);

  const captured = new Set(images.map(imageSide).filter(Boolean));
  $("#ev-all-title").textContent = `All Images (${images.length})`;
  $("#ev-all-chip").textContent = captured.size ? `${captured.size} / 6 captured` : `${images.length} photo${images.length === 1 ? "" : "s"}`;
  grid.innerHTML = "";
  images.forEach((im, i) => {
    const side = imageSide(im);
    const tile = document.createElement("button");
    tile.type = "button";
    tile.className = "ev-thumb" + (i === idx ? " selected" : "");
    tile.innerHTML = `
      <img src="${im.annotated_url}" alt="${esc(imageLabel(im, i))}">
      <span class="ev-tick">${ICONS.check}</span>
      <span class="ev-tag">${side ? esc(SIDE_LABELS[side]) : `#${i + 1}`}</span>`;
    tile.addEventListener("click", () => { state.evidenceIdx = i; renderEvidence(images); });
    grid.appendChild(tile);
  });
  if (!captured.size) return;
  SIDES.filter((s) => !captured.has(s)).forEach((side) => {
    const tile = document.createElement("button");
    tile.type = "button";
    tile.className = "ev-add";
    tile.innerHTML = `<svg width="20" height="20" viewBox="0 0 24 24" fill="none"><path d="M12 5v14M5 12h14" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg><span>${SIDE_LABELS[side]}</span>`;
    tile.addEventListener("click", () => retakeFlow(SIDE_LABELS[side]));
    grid.appendChild(tile);
  });
}

function renderEvidenceOverlay(img, fields, overlay) {
  overlay.innerHTML = "";
  const width = Number(img.quality?.width) || 0;
  const height = Number(img.quality?.height) || 0;
  if (!width || !height) return;
  const addBox = (bbox, className, title) => {
    if (!Array.isArray(bbox) || bbox.length !== 4) return;
    const [x1, y1, x2, y2] = bbox.map(Number);
    if (![x1, y1, x2, y2].every(Number.isFinite) || x2 <= x1 || y2 <= y1) return;
    const box = document.createElement("span");
    box.className = `evidence-box ${className}`;
    box.style.left = `${(x1 / width) * 100}%`;
    box.style.top = `${(y1 / height) * 100}%`;
    box.style.width = `${((x2 - x1) / width) * 100}%`;
    box.style.height = `${((y2 - y1) / height) * 100}%`;
    box.title = title || "Detected OCR text";
    overlay.appendChild(box);
  };
  if (state.showOcrBoxes) (img.boxes || []).slice(0, 200).forEach((box) => addBox(box.bbox, "ocr", `${box.text || "OCR text"} (${Math.round((box.confidence || 0) * 100)}%)`));
  if (state.activeEvidenceField && fields[state.activeEvidenceField]?.bbox) {
    addBox(fields[state.activeEvidenceField].bbox, "field", `${FIELD_LABELS[state.activeEvidenceField]} evidence`);
  }
}

function stepEvidence(dir) {
  const images = state.currentRun ? state.currentRun.images || [] : [];
  if (!images.length) return;
  state.evidenceIdx = ((state.evidenceIdx || 0) + dir + images.length) % images.length;
  renderEvidence(images);
}

function markCurrentReportGenerated() {
  const entry = state.history.find((h) => h.id === state.currentHistoryId);
  if (entry) {
    entry.reportGenerated = true;
    try { localStorage.setItem(historyKey(), JSON.stringify(state.history.map((h) => ({ ...h, raw: null })))); } catch (e) {}
    // Mirror to the shared database so supervisors see it.
    if (entry.runId) authFetch(`/api/inspection/${entry.runId}/report`, { method: "POST" }).then(() => syncHistoryFromServer()).catch(() => {});
  }
}

/* ============================================================
   REPORT
   ============================================================ */
function currentEntry() {
  return state.history.find((h) => h.id === state.currentHistoryId) || null;
}

function renderReport() {
  const data = state.currentRun;
  if (!data) return;
  const c = data.compliance;
  const fields = c.fields || {};
  const entry = currentEntry();

  $("#rp-id").textContent = data.inspection_id;
  $("#rp-date").textContent = fmtDate(entry ? entry.date : new Date().toISOString());
  $("#rp-location").textContent = state.location
    ? `${state.location.lat.toFixed(4)}, ${state.location.lng.toFixed(4)}`
    : "Location unavailable";
  $("#rp-product").textContent = (fields.product_name && fields.product_name.value) || "Not detected";
  $("#rp-manufacturer").textContent = (fields.manufacturer && fields.manufacturer.value) || "Not declared";
  $("#rp-officer").textContent = state.officer ? `${state.officer.name} (${state.officer.id})` : "—";
  $("#rp-status").innerHTML = `<span class="status-chip ${c.overall_status}"><span class="status-dot"></span>${statusLabel(c.overall_status)}</span>`;

  $("#rp-pass").textContent = c.summary.passed;
  $("#rp-fail").textContent = c.summary.failed;
  $("#rp-review").textContent = c.summary.review;

  $("#rp-submit-note").textContent = entry && entry.submitted
    ? "Already submitted to supervisor."
    : "Not yet submitted to your supervisor.";
}

function submitToSupervisor() {
  const entry = currentEntry();
  if (!entry) return;
  entry.submitted = true;
  try { localStorage.setItem(historyKey(), JSON.stringify(state.history.map((h) => ({ ...h, raw: null })))); } catch (e) {}
  // Mirror to the shared database so the case shows as submitted on the dashboard.
  if (entry.runId) authFetch(`/api/inspection/${entry.runId}/submit`, { method: "POST" }).then(() => syncHistoryFromServer()).catch(() => {});
  $("#rp-submit-note").textContent = "Submitted to supervisor.";
  toast("Report submitted to supervisor");
  renderHome();
}

async function urlToBase64(url) {
  const resp = await fetch(url);
  const blob = await resp.blob();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}

async function downloadPdf() {
  const data = state.currentRun;
  if (!data) return;
  if (!window.jspdf) { toast("PDF library unavailable — check your connection."); return; }

  const entry = currentEntry();
  const { jsPDF } = window.jspdf;
  const doc = new jsPDF({ unit: "pt", format: "a4" });
  const pageWidth = doc.internal.pageSize.getWidth();
  const margin = 48;
  let y = 56;

  doc.setFillColor(10, 37, 64);
  doc.rect(0, 0, pageWidth, 64, "F");
  doc.setTextColor(255, 255, 255);
  doc.setFont("helvetica", "bold");
  doc.setFontSize(16);
  doc.text("CompliScan — Legal Metrology Inspection Report", margin, 38);
  doc.setTextColor(20, 33, 47);
  y = 92;

  const c = data.compliance;
  const fields = c.fields || {};

  const kv = [
    ["Inspection ID", data.inspection_id],
    ["Date & time", fmtDate(entry ? entry.date : new Date().toISOString())],
    ["Location", state.location ? `${state.location.lat.toFixed(4)}, ${state.location.lng.toFixed(4)}` : "Not available"],
    ["Officer", state.officer ? `${state.officer.name} (${state.officer.id})` : "—"],
    ["Product", (fields.product_name && fields.product_name.value) || "Not detected"],
    ["Manufacturer", (fields.manufacturer && fields.manufacturer.value) || "Not declared"],
    ["Overall status", statusLabel(c.overall_status)],
  ];

  doc.setFontSize(10.5);
  kv.forEach(([k, v]) => {
    doc.setFont("helvetica", "bold");
    doc.text(`${k}:`, margin, y);
    doc.setFont("helvetica", "normal");
    doc.text(String(v), margin + 130, y, { maxWidth: pageWidth - margin * 2 - 130 });
    y += 20;
  });

  y += 6;
  doc.setFont("helvetica", "bold");
  doc.setFontSize(12);
  doc.text(`Findings — ${c.summary.passed} compliant, ${c.summary.failed} violations, ${c.summary.review} needing review`, margin, y);
  y += 18;

  doc.setFontSize(10);
  c.checks.forEach((row) => {
    if (y > 760) { doc.addPage(); y = 56; }
    const ref = ruleRefOf(row.id);
    doc.setFont("helvetica", "bold");
    doc.text(`[${row.status}]`, margin, y);
    doc.setFont("helvetica", "normal");
    doc.text(row.label + (ref ? ` (${ref})` : ""), margin + 62, y, { maxWidth: pageWidth - margin * 2 - 62 });
    y += 14;
    doc.setTextColor(107, 119, 135);
    doc.text(row.reason, margin + 62, y, { maxWidth: pageWidth - margin * 2 - 62 });
    doc.setTextColor(20, 33, 47);
    y += 18;
  });

  (c.conflicts || []).forEach((conf) => {
    if (y > 760) { doc.addPage(); y = 56; }
    doc.setFont("helvetica", "bold");
    doc.text("[FAIL]", margin, y);
    doc.setFont("helvetica", "normal");
    doc.text(`MRP consistency (Rule 6(1)(e)) — ${conf.message}`, margin + 62, y, { maxWidth: pageWidth - margin * 2 - 62 });
    y += 18;
  });

  const violationRows = c.checks.filter((r) => r.status === "FAIL" || r.status === "REVIEW");
  if (violationRows.length || (c.conflicts || []).length) {
    y += 10;
    if (y > 700) { doc.addPage(); y = 56; }
    doc.setFont("helvetica", "bold");
    doc.setFontSize(12);
    doc.text("Violations — Legal Basis (PCR 2011)", margin, y);
    y += 16;
    doc.setFontSize(10);
    violationRows.forEach((row) => {
      if (y > 760) { doc.addPage(); y = 56; }
      const ref = ruleRefOf(row.id);
      doc.setFont("helvetica", "bold");
      doc.text(`• ${row.label}${ref ? ` — ${ref}` : ""}`, margin, y);
      y += 13;
      doc.setFont("helvetica", "normal");
      doc.setTextColor(107, 119, 135);
      const lines = doc.splitTextToSize(row.reason || "", pageWidth - margin * 2 - 16);
      doc.text(lines, margin + 10, y);
      doc.setTextColor(20, 33, 47);
      y += lines.length * 12 + 4;
    });
    (c.conflicts || []).forEach((conf) => {
      if (y > 760) { doc.addPage(); y = 56; }
      doc.setFont("helvetica", "bold");
      doc.text(`• MRP consistency — Rule 6(1)(e)`, margin, y);
      y += 13;
      doc.setFont("helvetica", "normal");
      doc.setTextColor(107, 119, 135);
      const lines = doc.splitTextToSize(`${conf.message} (${(conf.values || []).map((v) => "Rs." + v).join(", ")})`, pageWidth - margin * 2 - 16);
      doc.text(lines, margin + 10, y);
      doc.setTextColor(20, 33, 47);
      y += lines.length * 12 + 4;
    });
  }

  y += 8;
  if (y > 700) { doc.addPage(); y = 56; }
  doc.setFont("helvetica", "italic");
  doc.setFontSize(9);
  doc.setTextColor(107, 119, 135);
  const discLines = doc.splitTextToSize(data.disclaimer || "", pageWidth - margin * 2);
  doc.text(discLines, margin, y);
  y += discLines.length * 12 + 6;
  if (data.legal_notice) {
    doc.setFontSize(8);
    const legalLines = doc.splitTextToSize(data.legal_notice, pageWidth - margin * 2);
    if (y + legalLines.length * 10 > 780) { doc.addPage(); y = 56; }
    doc.text(legalLines, margin, y);
    y += legalLines.length * 10 + 8;
  }

  const evidenceImgs = (data.images || []).filter((im) => im.annotated_url || im.original_url).slice(0, 3);
  for (let i = 0; i < evidenceImgs.length; i++) {
    const im = evidenceImgs[i];
    try {
      const b64 = await urlToBase64(im.annotated_url || im.original_url);
      const imgW = pageWidth - margin * 2;
      const imgH = imgW * 0.62;
      if (y + imgH + 40 > 790) { doc.addPage(); y = 56; }
      if (i === 0) {
        doc.setTextColor(20, 33, 47);
        doc.setFont("helvetica", "bold");
        doc.setFontSize(11);
        doc.text(`Visual evidence (${evidenceImgs.length} label${evidenceImgs.length === 1 ? "" : "s"} · OCR-annotated)`, margin, y);
        y += 10;
      }
      doc.addImage(b64, "JPEG", margin, y + 4, imgW, imgH);
      y += imgH + 16;
    } catch (e) { /* skip broken image, keep going */ }
  }

  doc.save(`${data.inspection_id}.pdf`);
  toast("PDF downloaded");
}

/* ============================================================
    HISTORY
    ============================================================ */
async function renderHistory(filter = "all") {
  const listEl = $("#history-list");
  const emptyEl = $("#history-empty");
  const chip = $(`#history-filters .filter-chip[data-filter="${filter}"]`);
  if (chip) {
    $$("#history-filters .filter-chip").forEach((c) => c.classList.remove("active"));
    chip.classList.add("active");
  }
  // Always refresh from server before painting so officer only sees own scans
  await syncHistoryFromServer();
  _historyFilter = filter;
  let items;
  if (filter === "FOLLOWUP") {
    const seen = new Set();
    items = [...(state.followups || []), ...state.history.filter(isFollowupOpen)]
      .filter((h) => { if (seen.has(h.runId)) return false; seen.add(h.runId); return true; })
      .sort((a, b) => fuDueMs(a.followUp) - fuDueMs(b.followUp));
  } else {
    items = [...state.history]
      .filter((h) => filter === "all" || h.status === filter)
      .sort((a, b) => new Date(b.date) - new Date(a.date));
  }

  listEl.innerHTML = "";
  emptyEl.classList.toggle("hidden", items.length > 0);
  emptyEl.textContent = filter === "all" ? "No scans yet — your inspections will appear here."
    : filter === "FOLLOWUP" ? "No follow-ups assigned — you're all clear."
    : "No scans match this filter.";

  items.forEach((h) => {
    const fu = h.followUp || {};
    const fuOpen = isFollowupOpen(h);
    const row = document.createElement("div");
    row.className = "hist-item" + (fuOpen ? " fu-item" : "");
    row.innerHTML = `
      <div class="hist-thumb">${fuOpen ? ICONS.warn : ICONS.image}</div>
      <div class="hist-info">
        <div class="hn">${esc(h.product || "Unnamed product")}</div>
        <div class="hd">${[h.brand, fmtDate(h.date)].filter(Boolean).map((v) => esc(v)).join(" · ")}</div>
        ${fuOpen ? fuMetaBits(h) : ""}
      </div>
      <div class="hist-right">
        ${fuOpen ? `<button class="mini-btn" data-revisit="${esc(h.runId)}">Re-visit</button>`
                 : `<span class="status-chip ${esc(h.status)}"><span class="status-dot"></span>${esc(statusLabel(h.status))}</span>`}
      </div>
    `;
    row.addEventListener("click", (e) => {
      if (e.target.closest("[data-revisit]")) return;
      if (fuOpen) { openFollowupCase(h.runId, "history"); return; }
      openHistoryEntry(h.id, "history");
    });
    const rv = row.querySelector("[data-revisit]");
    if (rv) rv.addEventListener("click", (e) => { e.stopPropagation(); startRevisit(h.runId, "history"); });
    listEl.appendChild(row);
  });
}

/* ============================================================
    REVISIT — follow-up tracker (repurposed Reports tab)
    ============================================================ */
async function renderReports(filter) {
  if (filter) _revisitFilter = filter;
  const listEl = $("#reports-list");
  const emptyEl = $("#reports-empty");
  const chip = $(`#revisit-filters .filter-chip[data-filter="${_revisitFilter}"]`);
  if (chip) {
    $$("#revisit-filters .filter-chip").forEach((c) => c.classList.remove("active"));
    chip.classList.add("active");
  }
  await syncHistoryFromServer();

  const seen = new Set();
  const all = [...(state.followups || []), ...state.history].filter((h) => {
    if (!h.runId || seen.has(h.runId)) return false;
    const fu = h.followUp || {};
    const st = String(fu.status || "NONE").toUpperCase();
    const hadStage = !!fu.stage && fu.stage !== "none" || !!fu.resolution;
    if (!(isFollowupOpen(h) || (st === "RESOLVED" && hadStage))) return false;
    seen.add(h.runId);
    return true;
  });

  const prioRank = { high: 0, medium: 1, low: 2 };
  const sorted = all.sort((a, b) => {
    const fa = a.followUp || {}; const fb = b.followUp || {};
    const da = fuDueMs(fa); const dbb = fuDueMs(fb);
    if (da !== dbb) return da - dbb;
    return (prioRank[String(fa.priority || "medium").toLowerCase()] ?? 1)
      - (prioRank[String(fb.priority || "medium").toLowerCase()] ?? 1);
  });

  const items = sorted.filter((h) => {
    const fu = h.followUp || {};
    const stage = fuStageOf(fu);
    if (_revisitFilter === "all") return stage !== "resolved";
    if (_revisitFilter === "resolved") return stage === "resolved";
    if (_revisitFilter === "challan") return stage === "challan" || stage === "legal";
    return stage === _revisitFilter;
  });

  listEl.innerHTML = "";
  emptyEl.classList.toggle("hidden", items.length > 0);
  emptyEl.textContent = _revisitFilter === "all"
    ? "No re-visit cases — you're all clear."
    : _revisitFilter === "resolved" ? "No resolved cases yet." : "No cases in this stage.";

  items.forEach((h) => {
    const resolved = String((h.followUp || {}).status || "").toUpperCase() === "RESOLVED";
    const row = document.createElement("div");
    row.className = "hist-item fu-item" + (resolved ? " fu-resolved-row" : "");
    row.innerHTML = `
      <div class="hist-thumb">${ICONS.camera}</div>
      <div class="hist-info">
        <div class="hn">${esc(h.product || "Unnamed product")}</div>
        <div class="hd">${[h.brand, fmtDate(h.date)].filter(Boolean).map((v) => esc(v)).join(" · ")}</div>
        ${fuMetaBits(h)}
      </div>
      <div class="hist-right">${ICONS.arrowRight}</div>
    `;
    row.addEventListener("click", () => openFollowupCase(h.runId, "reports"));
    listEl.appendChild(row);
  });
}

/* ============================================================
   PROFILE
   ============================================================ */
function renderProfile() {
  if (!state.officer) return;
  const initials = state.officer.name.trim().split(/\s+/).map((p) => p[0]).slice(0, 2).join("").toUpperCase();
  $("#profile-avatar").textContent = initials || "O";
  $("#profile-name").textContent = state.officer.name;
  $("#profile-role").textContent = `Officer ID: ${state.officer.id}`;
  $("#profile-dept").textContent = state.officer.dept;
  $("#profile-sync-time").textContent = state.settings.lastSync
    ? `Last synced ${fmtDate(state.settings.lastSync)}`
    : "Not synced yet";
  paintAssistedSwitch();
  paintSettingsRow();
}

function paintSettingsRow() {
  const sub = $("#profile-settings-sub");
  if (sub) sub.textContent = `Default OCR engine: ${(state.settings.defaultBackend || "paddle").toUpperCase()}`;
}

function isAssisted() {
  return state.settings.assistedAnalysis !== false;
}

function paintAssistedSwitch() {
  const sw = $("#assisted-switch");
  if (!sw) return;
  const on = isAssisted();
  sw.classList.toggle("on", on);
  const sub = $("#profile-assisted-sub");
  if (sub) sub.textContent = on ? "On — simplified findings + manual verification" : "Off — full OCR explanations";
}

/* ============================================================
   Go
   ============================================================ */
document.addEventListener("DOMContentLoaded", boot);
})();
