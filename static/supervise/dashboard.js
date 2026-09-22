(() => {
"use strict";

/* ================= utilities ================= */
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (m) => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
}[m]));

const SESSION_KEY = "compliscan.session";

function authHeader() {
  try {
    const token = JSON.parse(localStorage.getItem(SESSION_KEY) || "null")?.token || "";
    return token ? { Authorization: "Bearer " + token } : {};
  } catch (e) { return {}; }
}

async function api(path, opts = {}) {
  const res = await fetch(path, {
    ...opts,
    headers: { ...(opts.headers || {}), ...authHeader() },
  });
  if (res.status === 401 || res.status === 403) {
    localStorage.removeItem(SESSION_KEY);
    location.href = "/login";
    throw new Error("Signed out — please sign in again.");
  }
  return res.json();
}

function fmtDate(iso) {
  try {
    const d = new Date(iso);
    // Single-line format (no comma) so the DATE column never wraps to 3 lines.
    const day = String(d.getDate()).padStart(2, "0");
    const mon = d.toLocaleString(undefined, { month: "short" });
    const hh = String(d.getHours()).padStart(2, "0");
    const mm = String(d.getMinutes()).padStart(2, "0");
    return `${day} ${mon} ${hh}:${mm}`;
  } catch (e) { return iso || "—"; }
}

function statusChip(status) {
  const label = status === "COMPLIANT" ? "Compliant" : status === "NON-COMPLIANT" ? "Non-Compliant" : "Review";
  return `<span class="status-chip ${esc(status)}"><span class="status-dot"></span>${label}</span>`;
}

function followupChip(fu) {
  fu = fu || { status: "NONE" };
  const st = (fu.status || "NONE").toUpperCase();
  if (st === "NONE") return `<span class="muted">—</span>`;
  const cls = st === "RESOLVED" ? "COMPLIANT" : st === "ESCALATED" || st === "OVERDUE" ? "NON-COMPLIANT" : "REVIEW";
  const pri = fu.priority ? ` · ${esc(fu.priority)}` : "";
  const due = fu.due_date ? ` · due ${esc(fmtDate(fu.due_date))}` : "";
  const who = fu.assignee_name || fu.assignee_officer_id ? ` → ${esc(fu.assignee_name || fu.assignee_officer_id)}` : "";
  return `<span class="status-chip ${cls}" title="${esc((fu.note || "") + who + due)}"><span class="status-dot"></span>${esc(st.charAt(0) + st.slice(1).toLowerCase())}${esc(pri)}</span>`;
}

async function postFollowup(runId, body) {
  const res = await fetch(`/api/inspection/${encodeURIComponent(runId)}/followup`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...authHeader() },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.detail || "Follow-up update failed");
  return data;
}

/* ================= state ================= */
const state = {
  sup: null, // set from the landing-page session on boot
  view: "dashboard",
  scanQuery: "",
  selectedRun: null,
  navSeq: 0,          // drops stale overlapping renders
  lastScanTotal: -1,  // for the "new scans" pill
  mapPinsSig: "",     // skip Leaflet rebuild when pins unchanged
  rep: { status: "all", fu: "all", pri: "all" }, // detailed report filters
  repFiltersOpen: false,
  repPage: 1, repPer: 9, _repScans: [],
  dash: { days: 30, cities: [], categories: [], brands: [] },
  dashBrandsOpen: false,
  prodPage: 1, prodSearch: "", prodSort: "violations", prodViol: "all",
  prodBrand: "all", prodCat: "all", prodPer: 9,
};

const TITLES = {
  dashboard: ["Compliance Dashboard"],
  reports: ["Reports", "View all scans per official with status"],
  details: ["Report Details", "Highlighted issues and past history alerts"],
  report: ["Inspection Report", "Printable record — Print / Save as PDF"],
  products: ["Products"],
  analytics: ["Analytics", "Trends, brands and officer performance"],
  rules: ["Rules", "PCR 2011 reference — what OCR verifies and what it cannot"],
  map: ["Map View", "Heatmap of violations by region"],
  team: ["Team Management", "Manage officers and groups"],
  settings: ["Settings", "Prototype configuration"],
};

/* ================= charts (pure SVG, no dependencies) ================= */
function lineChart(labels, compliant, nonCompliant) {
  const W = 640, H = 220, P = { l: 34, r: 12, t: 14, b: 30 };
  const max = Math.max(5, ...compliant, ...nonCompliant);
  const X = (i) => P.l + (i / Math.max(1, labels.length - 1)) * (W - P.l - P.r);
  const Y = (v) => P.t + (1 - v / max) * (H - P.t - P.b);
  const line = (arr) => arr.map((v, i) => `${i ? "L" : "M"}${X(i).toFixed(1)},${Y(v).toFixed(1)}`).join(" ");
  const area = (arr) => `${line(arr)} L${X(arr.length - 1).toFixed(1)},${Y(0).toFixed(1)} L${X(0).toFixed(1)},${Y(0).toFixed(1)} Z`;
  const grid = [0.25, 0.5, 0.75, 1].map((f) => {
    const y = P.t + (1 - f) * (H - P.t - P.b);
    return `<line x1="${P.l}" y1="${y}" x2="${W - P.r}" y2="${y}" stroke="#e7edf4" stroke-width="1"/>
      <text x="${P.l - 6}" y="${y + 4}" font-size="10" fill="#93a0b0" text-anchor="end">${Math.round(max * f)}</text>`;
  }).join("");
  const dots = (arr, color) => arr.map((v, i) =>
    `<circle cx="${X(i)}" cy="${Y(v)}" r="3.5" fill="${color}" stroke="#fff" stroke-width="1.5"/>`).join("");
  const xlabels = labels.map((l, i) =>
    `<text x="${X(i)}" y="${H - 10}" font-size="10" fill="#93a0b0" text-anchor="middle">${esc(l)}</text>`).join("");
  return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Scans over time">
    ${grid}
    <path d="${area(nonCompliant)}" fill="rgba(227,85,85,0.12)"/>
    <path d="${area(compliant)}" fill="rgba(21,122,59,0.10)"/>
    <path d="${line(nonCompliant)}" fill="none" stroke="#e35555" stroke-width="2.5" stroke-linecap="round"/>
    <path d="${line(compliant)}" fill="none" stroke="#1c9a4f" stroke-width="2.5" stroke-linecap="round"/>
    ${dots(nonCompliant, "#e35555")}${dots(compliant, "#1c9a4f")}
    ${xlabels}
  </svg>`;
}

function hbars(rows, maxVal, red) {
  if (!rows.length) return `<div class="empty">No data yet.</div>`;
  return rows.map((r) => `
    <div class="hbar-row">
      <span class="lbl" title="${esc(r.label)}">${esc(r.label)}</span>
      <div class="hbar-track"><div class="hbar-fill${red ? " red" : ""}" style="width:${Math.max(2, Math.round((r.value / maxVal) * 100))}%"></div></div>
      <span class="val">${esc(r.value)}</span>
    </div>`).join("");
}

/* Schematic India bubble map (positions approximate, prototype only) */
const CITY_POS = {
  Delhi: [122, 58], Jaipur: [96, 84], Lucknow: [132, 88], Ahmedabad: [62, 114],
  Kolkata: [166, 124], Mumbai: [56, 140], Hyderabad: [116, 150], Pune: [70, 152],
  Chennai: [136, 190], Bengaluru: [116, 176],
};
function indiaMap(locations) {
  const byCity = {};
  locations.forEach((l) => { byCity[l.city] = l.violations || 0; });
  const max = Math.max(1, ...Object.values(byCity));
  const dots = Object.entries(CITY_POS).map(([city, [x, y]]) => {
    const v = byCity[city] || 0;
    const color = v >= Math.max(3, max * 0.5) ? "#e35555" : v > 0 ? "#e0a92e" : "#34a463";
    const r = 5 + (v / max) * 9;
    return `<g>
      <circle cx="${x}" cy="${y}" r="${r + 5}" fill="${color}" opacity="0.18"/>
      <circle cx="${x}" cy="${y}" r="${r}" fill="${color}" opacity="0.9"/>
      <text x="${x}" y="${y - r - 7}" font-size="9" font-weight="700" fill="#2c3a4b" text-anchor="middle">${esc(city)}${v ? ` · ${v}` : ""}</text>
    </g>`;
  }).join("");
  return `<svg class="map-svg" viewBox="0 0 200 225" role="img" aria-label="Violation heatmap (schematic)">
    <polygon points="85,8 105,15 125,25 150,50 158,70 150,95 145,120 135,150 125,180 112,215 105,218 100,200 90,175 75,160 55,145 40,125 32,105 45,95 55,75 65,55 75,30"
      fill="#eef4fa" stroke="#c9d8e8" stroke-width="1.5"/>
    ${dots}
  </svg>`;
}

let _leafletMap = null;

function renderRealMap(containerId, pins) {
  const el = document.getElementById(containerId);
  if (!el) return;
  const sig = (pins || []).map((p) => `${p.run_id}:${p.lat.toFixed(4)},${p.lng.toFixed(4)}:${p.status}`).join("|");
  if (sig && sig === state.mapPinsSig && _leafletMap) {
    setTimeout(() => _leafletMap.invalidateSize(), 100);
    return;
  }
  state.mapPinsSig = sig;
  if (typeof L === "undefined") {
    el.innerHTML = `<div class="empty">Map library failed to load — check your connection. Showing ${pins.length} GPS scans below.</div>
      <div style="margin-top:10px;">${pins.map((p) => `<div class="det-kv"><span class="k">${esc(p.city)}</span><span class="v">${esc(p.product)} · ${p.lat.toFixed(3)}, ${p.lng.toFixed(3)} · ${esc(p.status)}</span></div>`).join("")}</div>`;
    return;
  }
  if (_leafletMap) { _leafletMap.remove(); _leafletMap = null; }
  if (!pins.length) {
    el.innerHTML = `<div class="empty">No GPS-tagged scans yet. Scans with location appear here as pins.</div>`;
    el.style.height = "";
    return;
  }
  el.style.height = "420px";
  const centerLat = pins.reduce((s, p) => s + p.lat, 0) / pins.length;
  const centerLng = pins.reduce((s, p) => s + p.lng, 0) / pins.length;
  const map = L.map(containerId).setView([centerLat, centerLng], 5);
  _leafletMap = map;
  L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
    attribution: "&copy; OpenStreetMap contributors",
    maxZoom: 18,
  }).addTo(map);
  const heatPoints = pins.map((p) => [p.lat, p.lng, p.status === "NON-COMPLIANT" ? 1 : 0.3]);
  if (window.L && L.heatLayer) L.heatLayer(heatPoints, { radius: 28, blur: 18, maxZoom: 10, gradient: { 0.3: "#22c55e", 0.6: "#eab308", 1: "#ef4444" } }).addTo(map);
  const bounds = [];
  pins.forEach((p) => {
    const color = p.status === "NON-COMPLIANT" ? "#ef4444" : p.status === "REVIEW" ? "#eab308" : "#22c55e";
    const m = L.circleMarker([p.lat, p.lng], { radius: 8, fillColor: color, color: "#fff", weight: 2, fillOpacity: 0.95 }).addTo(map);
    m.bindPopup(`<b>${esc(p.product)}</b><br>${esc(p.brand)}<br>${esc(p.city)} · ${esc(p.status)}<br>${esc(p.officer_name)} · ${esc(fmtDate(p.date))}<br><a href="#" onclick="event.preventDefault(); window._openDetails && window._openDetails('${esc(p.run_id)}')">View details</a>`);
    bounds.push([p.lat, p.lng]);
  });
  if (bounds.length > 1) map.fitBounds(bounds, { padding: [24, 24] });
  setTimeout(() => map.invalidateSize(), 100);
}

window._openDetails = (runId) => navigate("details", runId);

/* ================= views ================= */
let _charts = [];
function mountChart(id, option) {
  const el = document.getElementById(id);
  if (!el || typeof echarts === "undefined") return null;
  try {
    const c = echarts.init(el);
    c.setOption(option);
    _charts.push(c);
    return c;
  } catch (e) { return null; }
}
function disposeCharts() {
  _charts.forEach((c) => { try { c.dispose(); } catch (e) { /* ignore */ } });
  _charts = [];
}
async function navigate(view, param, opts = {}) {
  const seq = ++state.navSeq;
  const soft = !!opts.soft; // background refresh: keep scroll + focus
  state.view = view;
  disposeCharts();
  $$("#side-nav button").forEach((b) => b.classList.toggle("active", b.dataset.view === view));
  const [title, sub] = TITLES[view] || [view, ""];
  $("#page-title").textContent = title;
  $("#page-sub").textContent = sub;
  renderRefreshPill(false);
  const el = $("#view");
  const savedY = soft ? (window.scrollY || 0) : 0;
  const activeTag = soft && document.activeElement ? document.activeElement.id : "";
  if (!soft) el.innerHTML = `<div class="loading-wrap"><div class="loading-ring"></div><div class="loading-dots"><i></i><i></i><i></i></div><div class="loading-text">Loading</div></div>`;
  try {
    if (view === "dashboard") await vDashboard(el);
    else if (view === "reports") await vReports(el, { keepSearchFocus: soft });
    else if (view === "details") await vDetails(el, param);
    else if (view === "report") await vReport(el, param || state.selectedRun);
    else if (view === "products") await vProducts(el);
    else if (view === "analytics") await vAnalytics(el);
    else if (view === "rules") vRules(el);
    else if (view === "map") await vMap(el);
    else if (view === "team") await vTeam(el);
    else if (view === "settings") await vSettings(el);
  } catch (e) {
    if (seq !== state.navSeq) return; // a newer navigation won — drop this stale render
    el.innerHTML = `<div class="card"><div class="empty">Could not load data. Is the server running?<br><span class="muted">${esc(e.message)}</span></div></div>`;
  } finally {
    if (seq !== state.navSeq) return;
    if (state.view === "map" && _leafletMap) setTimeout(() => _leafletMap.invalidateSize(), 120);
  }
  if (soft && savedY) window.scrollTo(0, savedY);
  else if (!soft) window.scrollTo(0, 0);
  if (soft && activeTag) {
    const back = document.getElementById(activeTag);
    if (back) back.focus({ preventScroll: true });
  }
}

// "New scans available — Refresh" pill: shown by the lightweight poller,
// never auto-re-renders the page behind the user.
function renderRefreshPill(show) {
  let pill = $("#refresh-pill");
  if (show) {
    if (!pill) {
      pill = document.createElement("button");
      pill.id = "refresh-pill";
      pill.className = "refresh-pill";
      pill.textContent = "New scans — Refresh";
      pill.addEventListener("click", () => {
        renderRefreshPill(false);
        navigate(state.view, state.selectedRun, {});
      });
      const head = $(".page-head");
      if (head) head.appendChild(pill);
    }
    pill.style.display = "";
  } else if (pill) {
    pill.style.display = "none";
  }
}

function emptyState(el, total) {
  if (total > 0) return false;
  el.innerHTML = `<div class="note-banner">
      <span><b>No scans in the shared database yet.</b> Register officers under Team Management, then every scan from the officer app appears here automatically.</span>
    </div>`;
  return true;
}

/* ================= compliance dashboard data helpers ================= */
function productCategory(name) {
  const s = String(name || "").toLowerCase();
  if (/oil|vanaspati/.test(s)) return "Edible Oils";
  if (/milk|curd|butter|cheese|dairy|ghee|paneer/.test(s)) return "Dairy";
  if (/soap|detergent|shampoo|face wash|cosmetic|lotion|cream/.test(s)) return "Personal Care";
  if (/biscuit|chips|noodle|snack|namkeen|mixture/.test(s)) return "Snacks";
  if (/tea|coffee|drink|beverage|water|juice|cola/.test(s)) return "Beverages";
  if (/atta|flour|rice|sugar|salt|dal|pulses|poha|sooji|rava|cereal|wheat|soya/.test(s)) return "Staples";
  if (/paint|cement/.test(s)) return "Hardware";
  if (/garment|apparel|clothing|saree|shirt|reliance clothing/.test(s)) return "Apparel";
  return "Other";
}
const VIOL_CAT_OF = { net_quantity: "Net Quantity", readability: "Packaging Integrity", "photo-quality": "Packaging Integrity" };
const VIOL_COLORS = { "Labeling / Claims": "#e35555", "Net Quantity": "#2f8bf0", "Packaging Integrity": "#34a463" };
function violCatOf(checkId) { return VIOL_CAT_OF[checkId] || "Labeling / Claims"; }
function skuFor(product, brand) {
  const init = String(product || "").split(/[\s,&]+/).filter(Boolean).slice(0, 3).map((w) => w[0]).join("").toUpperCase() || "PRD";
  let h = 0;
  const s = `${brand}|${product}`;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) % 900;
  return `SKU: ${init}-${String(h + 100)}`;
}
function dashFilteredScans(scans) {
  const f = state.dash;
  const cutoff = Date.now() - f.days * 864e5;
  return (scans || []).filter((s) => {
    if (new Date(s.date).getTime() < cutoff) return false;
    if (f.cities.length && !f.cities.includes(s.city)) return false;
    if (f.brands.length && !f.brands.includes(s.brand)) return false;
    if (f.categories.length && !f.categories.includes(productCategory(s.product))) return false;
    return true;
  });
}
function dashKpisUrl() {
  const f = state.dash;
  const p = new URLSearchParams({
    days: String(f.days),
    cities: f.cities.length ? f.cities.join(",") : "all",
    brands: f.brands.length ? f.brands.join(",") : "all",
    categories: f.categories.length ? f.categories.join(",") : "all",
  });
  return `/api/dashboard/kpis?${p.toString()}`;
}

/* ================= custom dropdowns (native-select replacement) ================= */
let _dropCloserWired = false;
function wireDropCloser() {
  if (_dropCloserWired) return;
  _dropCloserWired = true;
  document.addEventListener("click", (e) => {
    if (e.target && e.target.closest && e.target.closest(".cdrop")) return;
    closeAllDrops(null);
  });
}
// Multi-select: everything checked = all; changes apply once when the panel closes.
function mountMultiDrop(host, { values, options, allLabel, prefix, onApply }) {
  if (!host) return;
  wireDropCloser();
  const start = [...(values || [])];
  host.classList.add("cdrop");
  host.innerHTML = `
    <button type="button" class="cdrop-btn"><span>${esc(allLabel)}</span><span class="cdrop-chev">▾</span></button>
    <div class="cdrop-panel">
      <label class="cdrop-opt all"><input type="checkbox" data-all="1"> ${esc(allLabel)}</label>
      ${options.map((t) => `<label class="cdrop-opt"><input type="checkbox" data-val="${esc(t)}"> <span>${esc(t)}</span></label>`).join("")}
    </div>`;
  const btn = host.querySelector(".cdrop-btn");
  const panel = host.querySelector(".cdrop-panel");
  const boxes = () => [...host.querySelectorAll("[data-val]")];
  const cur = () => boxes().filter((b) => b.checked).map((b) => b.dataset.val);
  const paint = () => {
    const sel = start.length ? start : [];
    host.querySelector("[data-all]").checked = !sel.length;
    boxes().forEach((b) => { b.checked = !sel.length || sel.includes(b.dataset.val); });
    btn.querySelector("span").textContent = sel.length ? `${prefix} · ${sel.length} selected` : allLabel;
    host.dataset.value = sel.join(",");
  };
  paint();
  host._syncStart = (v) => { start.length = 0; start.push(...v); paint(); };
  const norm = (list) => (list.length >= boxes().length ? [] : list);
  host._onClose = () => {
    const now = norm(cur());
    const changed = now.length !== start.length || now.some((v) => !start.includes(v));
    host._syncStart(now);
    if (changed) onApply([...now]);
  };
  btn.addEventListener("click", (e) => {
    e.stopPropagation();
    if (host.classList.contains("open")) { closeAllDrops(null); return; }
    closeAllDrops(host);
    host.classList.add("open");
    const apply = () => {
      const now = norm(cur());
      const changed = now.length !== start.length || now.some((v) => !start.includes(v));
      host._syncStart(now);
      if (changed) onApply([...now]);
    };
    host._onClose = apply;
  });
  host.querySelector("[data-all]").addEventListener("change", (e) => {
    if (e.target.checked) boxes().forEach((b) => { b.checked = true; });
  });
  boxes().forEach((b) => b.addEventListener("change", () => {
    if (!b.checked) host.querySelector("[data-all]").checked = false;
    else if (boxes().every((x) => x.checked)) host.querySelector("[data-all]").checked = true;
  }));
}
// Single-select: picks apply immediately.
function mountSingleDrop(host, { value, options, onPick }) {
  if (!host) return;
  wireDropCloser();
  host.classList.add("cdrop");
  const labelOf = (v) => (options.find((o) => String(o.value) === String(v)) || {}).label || v;
  host.dataset.value = value;
  host.innerHTML = `
    <button type="button" class="cdrop-btn"><span>${esc(labelOf(value))}</span><span class="cdrop-chev">▾</span></button>
    <div class="cdrop-panel">
      ${options.map((o) => `<button type="button" class="cdrop-opt${String(o.value) === String(value) ? " sel" : ""}" data-val="${esc(String(o.value))}"><span>${esc(o.label)}</span><span class="tick">✓</span></button>`).join("")}
    </div>`;
  const btn = host.querySelector(".cdrop-btn");
  btn.addEventListener("click", (e) => {
    e.stopPropagation();
    if (host.classList.contains("open")) { closeAllDrops(null); return; }
    closeAllDrops(host);
    host.classList.add("open");
  });
  host.querySelectorAll(".cdrop-opt").forEach((o) => o.addEventListener("click", () => {
    host.dataset.value = o.dataset.val;
    closeAllDrops(null);
    onPick(o.dataset.val);
  }));
}
function closeAllDrops(except) {
  $$(".cdrop.open").forEach((d) => {
    if (d === except) return;
    d.classList.remove("open");
    const cb = d._onClose;
    d._onClose = null;
    if (cb) { try { cb(); } catch (e) { /* ignore */ } }
  });
}
function scanViolCats(s) {
  const out = [];
  const comp = (s.result || {}).compliance || {};
  (comp.checks || []).forEach((c) => { if (c.status === "FAIL") out.push(violCatOf(c.id)); });
  (comp.conflicts || []).forEach(() => out.push("Labeling / Claims"));
  return out;
}
function sparkChart(id, data, color) {
  mountChart(id, {
    grid: { left: 0, right: 0, top: 4, bottom: 0 },
    xAxis: { type: "category", show: false, data: data.map((_, i) => i) },
    yAxis: { type: "value", show: false },
    series: [{ type: "line", data, smooth: true, symbol: "none",
      lineStyle: { width: 2, color }, areaStyle: { color, opacity: 0.12 } }],
    animation: false,
  });
}
function deltaHtml(val, invert) {
  if (val == null) return `<div class="kpi-delta na">—<span>vs previous ${state.dash.days} days</span></div>`;
  const up = val >= 0;
  const good = invert ? !up : up;
  const arrow = up ? "↑" : "↓";
  return `<div class="kpi-delta ${good ? "up" : "down"}">${arrow} ${up ? "+" : ""}${val}%<span> vs previous ${state.dash.days} days</span></div>`;
}

async function vDashboard(el) {
  const f = state.dash;
  const [kpis, all, locs] = await Promise.all([
    api(dashKpisUrl()),
    api("/api/dashboard/scans?limit=500"),
    api("/api/dashboard/locations"),
  ]);
  if (emptyState(el, kpis.current.total)) return;
  state.lastScanTotal = kpis.current.total;
  const scans = dashFilteredScans(all.scans);
  const cities = (locs.locations || []).map((l) => l.city).sort();
  const brandsAll = [...new Set(all.scans.map((s) => s.brand))].sort();
  const catsAll = [...new Set(all.scans.map((s) => productCategory(s.product)))].sort();
  const c = kpis.current, dlt = kpis.delta;

  el.innerHTML = `
    <div class="dash-filters">
      <div class="cdrop" id="dd-days"></div>
      <div class="cdrop" id="dd-city"></div>
      <div class="cdrop" id="dd-cat"></div>
      <div class="cdrop" id="dd-brand"></div>
    </div>
    <div class="kpi-row">
      <div class="kpi-card">
        <div class="kpi-top"><span class="kpi-ic blue">▦</span><span class="kpi-label">Total Scans</span></div>
        <div class="kpi-main"><b>${c.total.toLocaleString()}</b><div class="kpi-spark" id="sp-scans"></div></div>
        ${deltaHtml(dlt.total, false)}
      </div>
      <div class="kpi-card">
        <div class="kpi-top"><span class="kpi-ic red">⚠</span><span class="kpi-label">Violations</span></div>
        <div class="kpi-main"><b>${c.violations.toLocaleString()}</b><div class="kpi-spark" id="sp-viol"></div></div>
        ${deltaHtml(dlt.violations, true)}
      </div>
      <div class="kpi-card">
        <div class="kpi-top"><span class="kpi-ic green">🛡</span><span class="kpi-label">Compliance Rate</span></div>
        <div class="kpi-main"><b>${c.rate}%</b><div class="kpi-spark" id="sp-rate"></div></div>
        ${deltaHtml(dlt.rate, false)}
      </div>
      <div class="kpi-card">
        <div class="kpi-top"><span class="kpi-ic violet">▣</span><span class="kpi-label">Brands Monitored</span></div>
        <div class="kpi-main"><b>${c.brands}</b><div class="kpi-spark" id="sp-brands"></div></div>
        ${deltaHtml(dlt.brands, false)}
      </div>
    </div>
    <div class="card">
      <h2>Violations vs Scan Volume by Brand</h2>
      <p class="sub">Total scans and violations for each brand (last ${f.days} days) · scroll horizontally, click a brand to drill down</p>
      <div class="legend"><span><i style="background:#2f8bf0"></i>Scans</span><span><i style="background:#e35555"></i>Violations</span></div>
      <div class="chart-box wide" id="ch-brand"></div>
    </div>
    <div class="dash-grid-3">
      <div class="card">
        <h2>Violation Ratio by Brand</h2>
        <p class="sub">% of scanned products with violations</p>
        <div class="chart-box sm" id="ch-donut"></div>
        <div id="donut-legend"></div>
        <div id="donut-insight"></div>
      </div>
      <div class="card">
        <h2>Top Violation Categories</h2>
        <p class="sub">Share of total violations</p>
        <div id="viol-cats"></div>
      </div>
      <div class="card">
        <div class="split-head"><div><h2>💡 Key Insights</h2></div><button class="link-btn" id="ins-report">View report →</button></div>
        <ul class="insight-list" id="insights-list"></ul>
      </div>
    </div>
    <div class="dash-grid-2">
      <div class="card attention-card">
        <div class="split-head"><div><h2>⚠ Immediate Attention</h2></div><span class="count-badge" id="attention-count"></span></div>
        <div id="attention-list"></div>
      </div>
      <div class="card">
        <div class="split-head"><div><h2>📋 Recommended Actions</h2></div></div>
        <div id="actions-list"></div>
      </div>
    </div>
    <div class="card">
      <h2>Compliance History Tracker</h2>
      <p class="sub">Scans, compliant and non-compliant outcomes over time · drag the slider to zoom</p>
      <div class="legend"><span><i style="background:#2f8bf0"></i>Scans</span><span><i style="background:#1c9a4f"></i>Compliant</span><span><i style="background:#e35555"></i>Non-compliant</span></div>
      <div class="chart-box wide" id="ch-history"></div>
    </div>`;

  // filters
  const refetch = () => { state.prodPage = 1; navigate("dashboard"); };
  mountSingleDrop($("#dd-days", el), {
    value: String(f.days),
    options: [7, 14, 30, 60].map((n) => ({ value: String(n), label: `Last ${n} days` })),
    onPick: (v) => { state.dash.days = +v; refetch(); },
  });
  mountMultiDrop($("#dd-city", el), {
    values: f.cities, options: cities, allLabel: "All Facilities", prefix: "Facilities",
    onApply: (v) => { state.dash.cities = v; refetch(); },
  });
  mountMultiDrop($("#dd-cat", el), {
    values: f.categories, options: catsAll, allLabel: "All Categories", prefix: "Categories",
    onApply: (v) => { state.dash.categories = v; refetch(); },
  });
  mountMultiDrop($("#dd-brand", el), {
    values: f.brands, options: brandsAll, allLabel: "All Brands", prefix: "Brands",
    onApply: (v) => { state.dash.brands = v; refetch(); },
  });

  // sparklines (client-side daily buckets, filter-consistent)
  const daily = dailyBuckets(scans, f.days);
  sparkChart("sp-scans", daily.scans, "#2f8bf0");
  sparkChart("sp-viol", daily.viol, "#e35555");
  sparkChart("sp-rate", daily.rate, "#1c9a4f");
  sparkChart("sp-brands", daily.brands, "#7c5cff");

  paintBrandChart(el, scans);
  paintDonut(el, scans);
  paintViolCats(el, scans);
  paintInsights(el, scans, kpis);
  paintHistory(el, scans, f.days);

  $("#ins-report", el).addEventListener("click", () => {
    state.rep = { status: "NON-COMPLIANT", fu: "all", pri: "all" };
    navigate("reports");
  });
}

function dailyBuckets(scans, days) {
  const out = { scans: [], viol: [], comp: [], rate: [], brands: [], labels: [] };
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const mon = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  for (let i = days - 1; i >= 0; i--) {
    const d0 = new Date(today.getTime() - i * 864e5), d1 = new Date(d0.getTime() + 864e5);
    const day = (scans || []).filter((s) => { const t = new Date(s.date).getTime(); return t >= d0.getTime() && t < d1.getTime(); });
    const comp = day.filter((s) => s.status === "COMPLIANT").length;
    const viol = day.filter((s) => s.status === "NON-COMPLIANT").length;
    out.scans.push(day.length);
    out.viol.push(viol);
    out.comp.push(comp);
    out.rate.push(day.length ? Math.round(100 * comp / day.length) : 0);
    out.brands.push(new Set(day.map((s) => s.brand)).size);
    out.labels.push(`${d0.getDate()} ${mon[d0.getMonth()]}`);
  }
  return out;
}

function paintHistory(el, scans, days) {
  const host = $("#ch-history", el);
  if (!host) return;
  const daily = dailyBuckets(scans, days);
  if (!daily.scans.some((v) => v > 0)) { host.innerHTML = `<div class="empty">No scans in this filter.</div>`; return; }
  mountChart("ch-history", {
    grid: { left: 44, right: 16, top: 32, bottom: 62 },
    tooltip: { trigger: "axis" },
    legend: { top: 0, textStyle: { fontSize: 11 } },
    xAxis: { type: "category", data: daily.labels, axisLabel: { fontSize: 10 } },
    yAxis: { type: "value", splitLine: { lineStyle: { color: "#eef1f5" } } },
    dataZoom: [{ type: "slider", bottom: 8, height: 22 }, { type: "inside" }],
    series: [
      { name: "Scans", type: "line", data: daily.scans, smooth: true, symbol: "none",
        lineStyle: { width: 2.5, color: "#2f8bf0" }, areaStyle: { color: "#2f8bf0", opacity: 0.08 } },
      { name: "Compliant", type: "line", data: daily.comp, smooth: true, symbol: "none",
        lineStyle: { width: 2, color: "#1c9a4f" } },
      { name: "Non-compliant", type: "line", data: daily.viol, smooth: true, symbol: "none",
        lineStyle: { width: 2, color: "#e35555" } },
    ],
    animation: false,
  });
}

function paintBrandChart(el, scans) {
  const byBrand = {};
  scans.forEach((s) => {
    byBrand[s.brand] = byBrand[s.brand] || { brand: s.brand, scans: 0, viol: 0 };
    byBrand[s.brand].scans += 1;
    if (s.status === "NON-COMPLIANT") byBrand[s.brand].viol += 1;
  });
  const rows = Object.values(byBrand).sort((a, b) => b.scans - a.scans);
  const host = $("#ch-brand", el);
  if (!rows.length) { host.innerHTML = `<div class="empty">No scans in this filter.</div>`; return; }
  const names = rows.map((b) => b.brand);
  const chart = mountChart("ch-brand", {
    grid: { left: 44, right: 44, top: 12, bottom: 62 },
    tooltip: { trigger: "axis" },
    xAxis: { type: "category", data: names, axisLabel: { fontSize: 10, interval: 0, rotate: rows.length > 8 ? 24 : 0 } },
    yAxis: [
      { type: "value", splitLine: { lineStyle: { color: "#eef1f5" } } },
      { type: "value", splitLine: { show: false } },
    ],
    dataZoom: [{ type: "slider", bottom: 8, height: 22, minValueSpan: 4 }, { type: "inside" }],
    series: [
      { name: "Scans", type: "bar", data: rows.map((b) => b.scans),
        itemStyle: { color: "#2f8bf0", borderRadius: [6, 6, 0, 0] }, barWidth: "46%" },
      { name: "Violations", type: "line", yAxisIndex: 1, data: rows.map((b) => b.viol),
        lineStyle: { width: 2.5, color: "#e35555" }, symbolSize: 7,
        itemStyle: { color: "#e35555", borderColor: "#fff", borderWidth: 2 } },
    ],
    animation: false,
  });
  if (chart) chart.on("click", (p) => {
    const b = rows[p.dataIndex];
    if (!b) return;
    state.scanQuery = b.brand;
    state.rep = { status: "all", fu: "all", pri: "all" };
    navigate("reports");
  });
}

function paintDonut(el, scans) {
  const byBrand = {};
  scans.forEach((s) => {
    if (s.status !== "NON-COMPLIANT") return;
    byBrand[s.brand] = (byBrand[s.brand] || 0) + 1;
  });
  const totalV = Object.values(byBrand).reduce((a, b) => a + b, 0);
  const overall = scans.length ? (100 * totalV / scans.length) : 0;
  const host = $("#ch-donut", el);
  const leg = $("#donut-legend", el);
  const ins = $("#donut-insight", el);
  if (!totalV) {
    host.innerHTML = `<div class="empty">No violations in this filter.</div>`;
    leg.innerHTML = ""; ins.innerHTML = "";
    return;
  }
  const palette = ["#e35555", "#f59e0b", "#eab308", "#34a463", "#2f8bf0"];
  const entries = Object.entries(byBrand).sort((a, b) => b[1] - a[1]).slice(0, 5);
  mountChart("ch-donut", {
    tooltip: { trigger: "item", formatter: "{b}: {c} ({d}%)" },
    series: [{ type: "pie", radius: ["62%", "82%"],
      label: { show: true, position: "center", formatter: `${overall.toFixed(1)}%\nOverall Violation\nRate`,
        fontSize: 13, fontWeight: 800, color: "#15212f", lineHeight: 18 },
      data: entries.map(([b, v], i) => ({ name: b, value: v, itemStyle: { color: palette[i % palette.length] } })),
    }],
    animation: false,
  });
  leg.innerHTML = entries.map(([b, v], i) =>
    `<div class="donut-row"><span class="dot" style="background:${palette[i % palette.length]}"></span>
     <span class="donut-brand">${esc(b.length > 16 ? b.slice(0, 15) + "…" : b)}</span>
     <span class="donut-pct">${(100 * v / scans.length).toFixed(1)}%</span></div>`).join("");
  const scanCount = scans.filter((s) => s.brand === entries[0][0]).length;
  ins.innerHTML = `<div class="callout">ⓘ <b>${esc(entries[0][0])}</b> has the highest violation rate (${(100 * entries[0][1] / scans.length).toFixed(1)}%) with ${scanCount} scans, indicating higher risk compared to other brands.</div>`;
}

function paintViolCats(el, scans) {
  const counts = {};
  scans.forEach((s) => scanViolCats(s).forEach((c) => { counts[c] = (counts[c] || 0) + 1; }));
  const total = Object.values(counts).reduce((a, b) => a + b, 0);
  const host = $("#viol-cats", el);
  if (!total) { host.innerHTML = `<div class="empty">No violations in this filter.</div>`; return; }
  host.innerHTML = Object.entries(counts).sort((a, b) => b[1] - a[1]).map(([cat, n]) => {
    const pct = (100 * n / total).toFixed(1);
    const color = VIOL_COLORS[cat] || "#7c5cff";
    return `<div class="vcat-row">
      <span class="vcat-ic" style="background:${color}18;color:${color}">${cat === "Net Quantity" ? "⚖" : cat === "Packaging Integrity" ? "▣" : "🏷"}</span>
      <div class="vcat-main"><div class="vcat-top"><span>${esc(cat)}</span><b>${n}</b><span class="vcat-pct">${pct}%</span></div>
      <div class="vcat-track"><div class="vcat-fill" style="width:${pct}%;background:${color}"></div></div></div>
    </div>`;
  }).join("");
}

function productRows(scans) {
  const map = {};
  scans.forEach((s) => {
    const k = `${s.product}|||${s.brand}`;
    map[k] = map[k] || { product: s.product, brand: s.brand, scans: 0, viol: 0, last: "", lastRun: "", cats: new Set() };
    const r = map[k];
    r.scans += 1;
    if (s.status === "NON-COMPLIANT") r.viol += 1;
    if (!r.last || s.date > r.last) {
      r.last = s.date; r.lastRun = s.run_id;
      r.status = s.status;
    }
    scanViolCats(s).forEach((c) => r.cats.add(c));
  });
  return Object.values(map).map((r) => ({
    ...r, category: productCategory(r.product), sku: skuFor(r.product, r.brand),
    rate: r.scans ? 100 * r.viol / r.scans : 0, cats: [...r.cats],
  }));
}

function rateBadge(rate) {
  const cls = rate >= 10 ? "bad" : rate >= 4 ? "warn" : "ok";
  return `<span class="rate-badge ${cls}">${rate.toFixed(1)}%</span>`;
}
function prodStatusChip(status) {
  if (status === "NON-COMPLIANT") return `<span class="status-chip sm NON-COMPLIANT"><span class="status-dot"></span>Flagged</span>`;
  if (status === "REVIEW") return `<span class="status-chip sm REVIEW"><span class="status-dot"></span>At Risk</span>`;
  return `<span class="status-chip sm COMPLIANT"><span class="status-dot"></span>Compliant</span>`;
}

function paintProducts(el, scans) {
  const q = state.prodSearch.trim().toLowerCase();
  let rows = productRows(scans).filter((r) => {
    if (state.prodBrand !== "all" && r.brand !== state.prodBrand) return false;
    if (state.prodCat !== "all" && r.category !== state.prodCat) return false;
    if (state.prodViol !== "all" && !r.cats.includes(state.prodViol)) return false;
    if (q && !`${r.product} ${r.brand} ${r.sku}`.toLowerCase().includes(q)) return false;
    return true;
  });
  const sorters = {
    violations: (a, b) => b.viol - a.viol || b.scans - a.scans,
    rate: (a, b) => b.rate - a.rate,
    scans: (a, b) => b.scans - a.scans,
    recent: (a, b) => (b.last > a.last ? 1 : -1),
  };
  rows.sort(sorters[state.prodSort] || sorters.violations);
  // Rows per page fills the viewport — computed once per view from table position.
  const per = state.prodPer || 9;
  const pages = Math.max(1, Math.ceil(rows.length / per));
  state.prodPage = Math.min(Math.max(1, state.prodPage), pages);
  const start = (state.prodPage - 1) * per;
  const slice = rows.slice(start, start + per);
  $("#prod-tbody", el).innerHTML = slice.map((r, i) => `<tr>
      <td class="muted">${start + i + 1}</td>
      <td><div class="prod-cell"><div><b>${esc(r.product.length > 26 ? r.product.slice(0, 25) + "…" : r.product)}</b><div class="muted small">${esc(r.sku)}</div></div></div></td>
      <td>${esc(r.brand.length > 18 ? r.brand.slice(0, 17) + "…" : r.brand)}</td>
      <td>${esc(r.category)}</td>
      <td><b>${r.scans}</b></td><td><b>${r.viol}</b></td>
      <td>${rateBadge(r.rate)}</td>
      <td class="date-cell">${esc(fmtDate(r.last))}</td>
      <td>${prodStatusChip(r.status)}</td>
      <td class="actions-cell"><button class="link-btn" data-prod="${esc(r.lastRun)}">View</button></td>
    </tr>`).join("") || `<tr><td colspan="10"><div class="empty">No products match.</div></td></tr>`;
  $("#prod-pages", el).innerHTML = pagerHTML(state.prodPage, pages);
  wirePager($("#prod-pages", el), (v) => {
    state.prodPage = v === "prev" ? state.prodPage - 1 : v === "next" ? state.prodPage + 1 : +v;
    paintProducts(el, scans);
  });
  $$("[data-prod]", el).forEach((b) => b.addEventListener("click", () => {
    state.selectedRun = b.dataset.prod;
    navigate("details", b.dataset.prod);
  }));
  const re = () => { state.prodPage = 1; paintProducts(el, scans); };
  let t = null;
  $("#prod-search", el).addEventListener("input", (e) => {
    clearTimeout(t);
    t = setTimeout(() => { state.prodSearch = e.target.value; re(); }, 400);
  });
  const brandsAll = [...new Set(scans.map((s) => s.brand))].sort();
  const catsAll = [...new Set(scans.map((s) => productCategory(s.product)))].sort();
  mountSingleDrop($("#pf-brand", el), {
    value: state.prodBrand,
    options: [{ value: "all", label: "All Brands" }, ...brandsAll.map((t) => ({ value: t, label: t }))],
    onPick: (v) => { state.prodBrand = v; re(); },
  });
  mountSingleDrop($("#pf-cat", el), {
    value: state.prodCat,
    options: [{ value: "all", label: "All Categories" }, ...catsAll.map((t) => ({ value: t, label: t }))],
    onPick: (v) => { state.prodCat = v; re(); },
  });
  mountSingleDrop($("#pf-viol", el), {
    value: state.prodViol,
    options: [{ value: "all", label: "Violation Type" }, ...["Labeling / Claims", "Net Quantity", "Packaging Integrity"].map((t) => ({ value: t, label: t }))],
    onPick: (v) => { state.prodViol = v; re(); },
  });
  mountSingleDrop($("#prod-sort", el), {
    value: state.prodSort,
    options: [
      { value: "violations", label: "Highest violations" },
      { value: "rate", label: "Highest rate" },
      { value: "scans", label: "Most scans" },
      { value: "recent", label: "Recently scanned" },
    ],
    onPick: (v) => { state.prodSort = v; re(); },
  });
}

function paintInsights(el, scans, kpis) {
  const byBrand = {};
  scans.forEach((s) => {
    byBrand[s.brand] = byBrand[s.brand] || { brand: s.brand, scans: 0, viol: 0, cats: {} };
    byBrand[s.brand].scans += 1;
    if (s.status === "NON-COMPLIANT") {
      byBrand[s.brand].viol += 1;
      scanViolCats(s).forEach((c) => { byBrand[s.brand].cats[c] = (byBrand[s.brand].cats[c] || 0) + 1; });
    }
  });
  const ranked = Object.values(byBrand).filter((b) => b.scans >= 3)
    .map((b) => ({ ...b, rate: 100 * b.viol / b.scans })).sort((a, b) => b.rate - a.rate);
  const dots = ["#e35555", "#eab308", "#1c9a4f", "#2f8bf0"];
  const ins = [];
  if (ranked.length && ranked[0].viol) {
    const top = ranked[0];
    const topCat = Object.entries(top.cats).sort((a, b) => b[1] - a[1])[0];
    ins.push(`${esc(top.brand)} has the highest violation rate (${top.rate.toFixed(1)}%)${topCat ? `, primarily due to ${esc(topCat[0].toLowerCase())} issues` : ""}.`);
  }
  const dv = kpis.delta.violations;
  if (dv == null) ins.push(`Tracking ${kpis.current.violations} violation${kpis.current.violations === 1 ? "" : "s"} in the selected period.`);
  else ins.push(`Violations are ${dv >= 0 ? "up" : "down"} ${Math.abs(dv)}% compared to the previous ${kpis.days} days.`);
  const dr = kpis.delta.rate;
  if (dr == null) ins.push(`Compliance rate is ${kpis.current.rate}% in the selected period.`);
  else ins.push(`Compliance rate ${dr >= 0 ? "improved" : "changed"} by ${dr}% (from ${kpis.previous.rate}% to ${kpis.current.rate}%).`);
  const catCounts = {};
  scans.forEach((s) => { const c = productCategory(s.product); if (s.status === "NON-COMPLIANT") catCounts[c] = (catCounts[c] || 0) + 1; });
  const topCat = Object.entries(catCounts).sort((a, b) => b[1] - a[1])[0];
  const totalV = kpis.current.violations;
  if (topCat && totalV) ins.push(`${esc(topCat[0])} category has the most violations (${Math.round(100 * topCat[1] / totalV)}% of total).`);
  $("#insights-list", el).innerHTML = ins.map((t, i) =>
    `<li><span class="dot" style="background:${dots[i % dots.length]}"></span><span>${t}</span></li>`).join("");

  const att = productRows(scans).filter((r) => r.scans >= 2 && r.viol > 0)
    .sort((a, b) => b.rate - a.rate).slice(0, 3);
  $("#attention-count", el).textContent = att.length;
  $("#attention-list", el).innerHTML = att.map((r) =>
    `<button class="att-row" data-att="${esc(r.lastRun)}">
       <span class="att-check"></span>
       <span class="att-main"><b>${esc(r.product.length > 30 ? r.product.slice(0, 29) + "…" : r.product)}</b>
       <span class="muted small">${r.rate.toFixed(1)}% violation rate · ${r.scans} scans</span></span>
       <span class="att-go">→</span>
     </button>`).join("") || `<div class="empty">Nothing needs attention.</div>`;
  $$("[data-att]", el).forEach((b) => b.addEventListener("click", () => {
    state.selectedRun = b.dataset.att;
    navigate("details", b.dataset.att);
  }));

  const acts = [];
  if (ranked.length && ranked[0].viol) acts.push(`Review ${ranked[0].brand} labeling process`);
  const dairyish = ranked.find((b) => /dairy|milk/i.test(b.brand) && b.viol);
  if (dairyish) acts.push(`Audit ${dairyish.brand} dairy line`);
  else if (ranked[1] && ranked[1].viol) acts.push(`Audit ${ranked[1].brand} packing line`);
  if (topCat) acts.push(`Check for recurring ${topCat[0].toLowerCase()} issues`);
  $("#actions-list", el).innerHTML = acts.map((a) =>
    `<button class="act-row"><span class="att-check"></span><span>${esc(a)}</span><span class="att-go">→</span></button>`).join("");
  $$("#actions-list .act-row", el).forEach((b) => b.addEventListener("click", () => {
    b.classList.toggle("done");
  }));
}

function reportsQuery() {
  // Detailed selects are the source of truth; quick chips write into them.
  const p = new URLSearchParams({
    status: state.rep.status || "all",
    q: state.scanQuery || "",
    followup: state.rep.fu || "all",
    priority: state.rep.pri || "all",
  });
  return `/api/dashboard/scans?${p.toString()}`;
}

function followupShort(fu) {
  fu = fu || { status: "NONE" };
  const st = (fu.status || "NONE").toUpperCase();
  if (st === "NONE") return `<span class="muted">—</span>`;
  const cls = st === "RESOLVED" ? "COMPLIANT" : st === "ESCALATED" || st === "OVERDUE" ? "NON-COMPLIANT" : "REVIEW";
  const label = st.charAt(0) + st.slice(1).toLowerCase().replace("_", " ");
  const tip = `${st}${fu.priority ? " · " + fu.priority : ""}${fu.assignee_name || fu.assignee_officer_id ? " → " + (fu.assignee_name || fu.assignee_officer_id) : ""}${fu.due_date ? " · due " + fmtDate(fu.due_date) : ""}${fu.note ? " · " + fu.note : ""}`;
  return `<span class="status-chip sm ${cls}" title="${esc(tip)}"><span class="status-dot"></span>${esc(label)}</span>`;
}

async function vReports(el, opts = {}) {
  const data = await api(reportsQuery());
  state._repScans = data.scans || [];
  state.repPage = 1;
  const advActive = state.rep.status !== "all" || state.rep.fu !== "all" || state.rep.pri !== "all";
  el.innerHTML = `
    <div class="card rep-card page-fill">
      <h2>Reports</h2>
      <p class="sub">All scans per official with status · same data as the officer app</p>
      <div class="toolbar">
        <div class="chip-row" id="rep-filters">
          ${[["all", "All"], ["COMPLIANT", "Compliant"], ["NON-COMPLIANT", "Non-Compliant"], ["REVIEW", "Review"]].map(([f, l]) =>
            `<button class="f-chip${state.rep.status === f && state.rep.fu === "all" ? " active" : ""}" data-f="${f}">${l}</button>`).join("")}
          <button class="f-chip${state.rep.fu === "open" ? " active" : ""}" data-f="__followup">Needs Follow-up</button>
        </div>
        <div class="rep-tools">
          <input class="search" id="rep-search" placeholder="Search product, brand, official…" value="${esc(state.scanQuery)}" autocomplete="off">
          <button class="btn btn-outline btn-sm${advActive ? " has-filters" : ""}" id="rep-filter-btn" title="Detailed filters">Filters${advActive ? " •" : ""}</button>
          <button class="btn btn-outline btn-sm" id="rep-refresh" title="Reload reports">Refresh</button>
        </div>
      </div>
      <div class="filter-panel${state.repFiltersOpen ? " open" : ""}" id="rep-filter-panel">
        <div class="cs-field"><span>Status</span><div class="cdrop" id="rf-status"></div></div>
        <div class="cs-field"><span>Follow-up</span><div class="cdrop" id="rf-fu"></div></div>
        <div class="cs-field"><span>Priority</span><div class="cdrop" id="rf-pri"></div></div>
        <button class="btn btn-outline btn-sm" id="rf-clear">Clear</button>
      </div>
      <div class="grow" style="overflow-x:auto;">
      <table class="data prod-table">
        <thead><tr><th>S.No</th><th>Date</th><th>Product</th><th>Brand</th><th>Location</th><th>Official</th><th>Status</th><th>Report</th><th>Follow-up</th><th>Actions</th></tr></thead>
        <tbody id="rep-tbody"></tbody>
      </table>
      </div>
      <div class="pager" id="rep-pages"></div>
    </div>`;
  // Rows per page fills the viewport — no page scroll, pager handles the rest.
  state.repPer = fitPer(el.querySelector("table.data"), 62, 170);
  paintRepPage(el);
  $$("#rep-filters .f-chip", el).forEach((c) => c.addEventListener("click", () => {
    if (c.dataset.f === "__followup") {
      state.rep = { status: "all", fu: "open", pri: state.rep.pri };
    } else {
      state.rep = { status: c.dataset.f, fu: "all", pri: state.rep.pri };
    }
    navigate("reports");
  }));
  const refreshBtn = $("#rep-refresh", el);
  if (refreshBtn) refreshBtn.addEventListener("click", () => navigate("reports"));
  const filterBtn = $("#rep-filter-btn", el);
  if (filterBtn) filterBtn.addEventListener("click", () => {
    state.repFiltersOpen = !state.repFiltersOpen;
    $("#rep-filter-panel", el)?.classList.toggle("open", state.repFiltersOpen);
  });
  const statusLabel = (s) => s === "all" ? "All statuses" : s.charAt(0) + s.slice(1).toLowerCase().replace("_", " ");
  mountSingleDrop($("#rf-status", el), {
    value: state.rep.status,
    options: ["all", "COMPLIANT", "NON-COMPLIANT", "REVIEW"].map((s) => ({ value: s, label: statusLabel(s) })),
    onPick: (v) => { state.rep.status = v; navigate("reports"); },
  });
  mountSingleDrop($("#rf-fu", el), {
    value: state.rep.fu,
    options: [["all", "All follow-ups"], ["open", "Needs attention"], ["OPEN", "Open"], ["ASSIGNED", "Assigned"], ["IN_PROGRESS", "In progress"], ["OVERDUE", "Overdue"], ["ESCALATED", "Escalated"], ["RESOLVED", "Resolved"], ["NONE", "None"]].map(([value, label]) => ({ value, label })),
    onPick: (v) => { state.rep.fu = v; navigate("reports"); },
  });
  mountSingleDrop($("#rf-pri", el), {
    value: state.rep.pri,
    options: ["all", "high", "medium", "low"].map((s) => ({ value: s, label: s === "all" ? "All priorities" : s })),
    onPick: (v) => { state.rep.pri = v; navigate("reports"); },
  });
  const clear = $("#rf-clear", el);
  if (clear) clear.addEventListener("click", () => {
    state.rep = { status: "all", fu: "all", pri: "all" };
    state.scanQuery = "";
    navigate("reports");
  });
  const search = $("#rep-search", el);
  let t = null;
  search.addEventListener("input", () => {
    clearTimeout(t);
    const val = search.value;
    t = setTimeout(async () => {
      state.scanQuery = val;
      // Update rows in place — no full re-render, no focus loss while typing.
      try {
        const seq = state.navSeq;
        const fresh = await api(reportsQuery());
        if (seq !== state.navSeq) return;
        state._repScans = fresh.scans || [];
        state.repPage = 1;
        paintRepPage(el);
      } catch (e) { /* keep typed text on failure */ }
    }, 450);
  });
  wireReportRows(el);
}

// Rows per page fills the viewport: table top → bottom chrome leaves room
// for exactly N rows, pager handles the rest. No page-level scrolling.
function fitPer(tableEl, rowH, chrome) {
  try {
    const top = tableEl.getBoundingClientRect().top;
    return Math.max(5, Math.min(40, Math.floor((window.innerHeight - top - chrome) / rowH)));
  } catch (e) { return 9; }
}

function paintRepPage(el) {
  const scans = state._repScans || [];
  const per = state.repPer || 9;
  const pages = Math.max(1, Math.ceil(scans.length / per));
  state.repPage = Math.min(Math.max(1, state.repPage), pages);
  const start = (state.repPage - 1) * per;
  const tb = $("#rep-tbody", el);
  if (tb) {
    tb.innerHTML = reportsRows(scans.slice(start, start + per), start);
    wireReportRows(el);
  }
  const pg = $("#rep-pages", el);
  if (pg) {
    pg.innerHTML = pagerHTML(state.repPage, pages);
    wirePager(pg, (v) => {
      state.repPage = v === "prev" ? state.repPage - 1 : v === "next" ? state.repPage + 1 : +v;
      paintRepPage(el);
    });
  }
}

function pagerHTML(page, pages) {
  if (pages <= 1) return "";
  // Windowed page numbers — never overflows the card no matter the page count.
  const nums = [];
  const push = (v) => { if (!nums.includes(v)) nums.push(v); };
  if (pages <= 7) {
    for (let i = 1; i <= pages; i++) push(i);
  } else {
    push(1);
    if (page > 3) nums.push("…");
    for (let i = Math.max(2, page - 1); i <= Math.min(pages - 1, page + 1); i++) push(i);
    if (page < pages - 2) nums.push("…");
    push(pages);
  }
  return `<button data-pg="prev"${page <= 1 ? " disabled" : ""}>‹</button>` +
    nums.map((n) => n === "…" ? `<span class="pg-ellipsis">…</span>`
      : `<button data-pg="${n}"${page === n ? " class='on'" : ""}>${n}</button>`).join("") +
    `<button data-pg="next"${page >= pages ? " disabled" : ""}>›</button>`;
}

function wirePager(host, go) {
  $$("[data-pg]", host).forEach((b) => b.addEventListener("click", () => go(b.dataset.pg)));
}

function reportsRows(scans, start = 0) {
  if (!scans.length) return `<tr><td colspan="10"><div class="empty">No scans match.</div></td></tr>`;
  return scans.map((s, i) => {
    const prod = String(s.product ?? "—");
    const brand = String(s.brand ?? "—");
    const sub = String(s.inspection_id || String(s.run_id || "").slice(0, 8) || "—");
    return `<tr>
      <td class="muted">${start + i + 1}</td>
      <td class="date-cell">${esc(fmtDate(s.date))}</td>
      <td><div class="prod-cell"><div><b>${esc(prod.length > 26 ? prod.slice(0, 25) + "…" : prod)}</b><div class="muted small">${esc(sub)}</div></div></div></td>
      <td>${esc(brand.length > 18 ? brand.slice(0, 17) + "…" : brand)}</td>
      <td>${esc(s.city)}</td>
      <td>${esc(s.officer_name)}</td>
      <td>${statusChip(s.status)}</td>
      <td>${s.submitted
        ? `<span class="status-chip sm COMPLIANT"><span class="status-dot"></span>Submitted</span>`
        : s.report_generated
          ? `<span class="status-chip sm REVIEW"><span class="status-dot"></span>Generated</span>`
          : `<span class="muted">—</span>`}</td>
      <td>${followupShort(s.follow_up)}</td>
      <td class="actions-cell"><button class="link-btn" data-run="${esc(s.run_id)}">View</button></td>
    </tr>`;
  }).join("");
}

function wireReportRows(el) {
  $$("[data-run]", el).forEach((b) => b.addEventListener("click", () => {
    state.selectedRun = b.dataset.run;
    navigate("details", b.dataset.run);
  }));
}

async function vDetails(el, runId) {
  if (!runId) {
    el.innerHTML = `<div class="card"><div class="empty">Select a report from the <b>Reports</b> table to inspect it here.</div>
      <div style="text-align:center;"><button class="btn btn-outline btn-sm" id="go-reports">Open reports</button></div></div>`;
    $("#go-reports").addEventListener("click", () => navigate("reports"));
    return;
  }
  const [d, officersRes] = await Promise.all([
    api(`/api/dashboard/scans/${runId}`),
    api("/api/dashboard/officers").catch(() => ({ officers: [] })),
  ]);
  if (d.error) {
    el.innerHTML = `<div class="card"><div class="empty">${esc(d.error)}</div></div>`;
    return;
  }
  const r = d.result;
  const checks = (r && r.compliance && r.compliance.checks) || [];
  const issues = checks.filter((c) => c.status !== "PASS");
  const conflicts = (r && r.compliance && r.compliance.conflicts) || [];
  const firstImg = r && r.images && r.images[0];
  const fu = d.follow_up || { status: "NONE", priority: "medium", history: [] };
  const officers = officersRes.officers || [];
  const fuSt = (fu.status || "NONE").toUpperCase();
  const isOpen = ["OPEN", "ASSIGNED", "IN_PROGRESS", "OVERDUE", "ESCALATED"].includes(fuSt);
  const revisits = d.revisits || [];
  const history = (fu.history || []).slice().reverse();
  const compFields = (r && r.compliance && r.compliance.fields) || {};
  const labelById = {};
  checks.forEach((c) => { if (c.id) labelById[c.id] = c.label || c.id; });
  const officerChecks = Object.entries(compFields).filter(([, f]) => f && f.officer_verified);
  el.innerHTML = `
    <button class="back-link" id="det-back">← Back to reports</button>
    <div class="det-layout">
      <div class="card">
        ${firstImg ? `<div class="det-photo"><img src="${esc(firstImg.annotated_url)}" alt="Product photo"></div>` : ""}
        <div class="det-name">${esc(d.product)}</div>
        <div class="det-brand">${esc(d.brand)}</div>
        <div style="margin-bottom:10px; display:flex; gap:8px; flex-wrap:wrap;">${statusChip(d.status)} ${followupChip(fu)}</div>
        <div class="det-kv"><span class="k">Inspection</span><span class="v">${esc(d.inspection_id)}</span></div>
        <div class="det-kv"><span class="k">Location</span><span class="v">${esc(d.city)}${d.lat != null ? ` (${Number(d.lat).toFixed(4)}°, ${Number(d.lng).toFixed(4)}°)` : ""}</span></div>
        <div class="det-kv"><span class="k">Official</span><span class="v">${esc(d.officer_name)}</span></div>
        <div class="det-kv"><span class="k">Date</span><span class="v">${esc(fmtDate(d.date))}</span></div>
        <div class="det-kv"><span class="k">Report</span><span class="v">${d.submitted ? "Submitted to supervisor" : d.report_generated ? "Generated, not yet submitted" : "Not generated yet"}</span></div>
        ${d.parent_run_id ? `<div class="det-kv"><span class="k">Re-visit of</span><span class="v"><a href="#" id="fu-parent">${esc(d.parent_run_id)}</a></span></div>` : ""}
        <div class="det-actions">
          <button class="btn btn-gradient btn-sm" id="det-report">View Report (PDF)</button>
        </div>
      </div>
      <div>
        <div class="card fu-panel">
          <h2>Follow Up</h2>
          <p class="sub">${isOpen ? "Open — assign an officer, set a due date, track re-visit" : fuSt === "RESOLVED" ? "Resolved — reopen if the issue returns" : "No follow-up yet — auto-opens on failures, or open manually"}</p>
          <div class="fu-meta">
            <div class="det-kv"><span class="k">Status</span><span class="v">${esc(fuSt.charAt(0) + fuSt.slice(1).toLowerCase())}</span></div>
            <div class="det-kv"><span class="k">Priority</span><span class="v">${esc(fu.priority || "—")}${fu.due_date ? ` · due ${esc(fmtDate(fu.due_date))}` : ""}</span></div>
            <div class="det-kv"><span class="k">Assignee</span><span class="v">${esc(fu.assignee_name || fu.assignee_officer_id || "—")}</span></div>
            ${fu.note ? `<div class="det-kv"><span class="k">Note</span><span class="v">${esc(fu.note)}</span></div>` : ""}
          </div>
          <div class="inline-form fu-form">
            <div class="cdrop" id="fu-assignee"></div>
            <input id="fu-due" type="date" title="Due date">
            <div class="cdrop" id="fu-priority"></div>
            <input id="fu-note" placeholder="Note for officer (e.g. re-check MRP)">
          </div>
          <div class="row-actions">
            ${fuSt === "NONE" ? `<button class="btn btn-gradient btn-sm" id="fu-open">Open Follow Up</button>` : ""}
            <button class="btn btn-outline btn-sm" id="fu-assign">Assign</button>
            ${isOpen ? `<button class="btn btn-outline btn-sm" id="fu-resolve">Mark Resolved</button>
            <button class="btn btn-outline btn-sm" id="fu-escalate">Escalate</button>` : ""}
            ${fuSt === "RESOLVED" ? `<button class="btn btn-outline btn-sm" id="fu-reopen">Reopen</button>` : ""}
          </div>
          <div class="muted" id="fu-msg" style="margin-top:8px;"></div>
          ${history.length ? `<div class="fu-timeline">${history.map((h) => `<div class="fu-ev"><span class="fu-dot"></span><span><b>${esc(h.action)}</b> · ${esc(h.by || "")} · ${esc(fmtDate(h.at))}${h.note ? ` — ${esc(h.note)}` : ""}</span></div>`).join("")}</div>` : ""}
          ${revisits.length ? `<div class="sub" style="margin:12px 0 6px;">Re-visits (${revisits.length})</div>
            <ul class="issue-list">${revisits.map((rv) => `<li><span class="x">●</span><span><b>${esc(rv.product)}</b> · ${esc(rv.status)} · ${esc(fmtDate(rv.date))} · ${esc(rv.officer_name)} <a href="#" data-revisit="${esc(rv.run_id)}">open</a></span></li>`).join("")}</ul>` : ""}
        </div>
        <div class="card">
          <h2>Detected Issues</h2>
          <p class="sub">${issues.length + conflicts.length ? "Declarations that failed or need review" : "No issues — all checks passed"}</p>
          <ul class="issue-list">
            ${issues.map((c) => `<li><span class="x">●</span><span><b>${esc(c.label)}</b> — ${esc(c.reason)}</span></li>`).join("")}
            ${conflicts.map((c) => `<li><span class="x">●</span><span><b>MRP consistency</b> — ${esc(c.message)} (${c.values.map((v) => "₹" + v).join(", ")})</span></li>`).join("")}
          </ul>
        </div>
        ${officerChecks.length ? `<div class="card">
          <h2>Officer Verification</h2>
          <p class="sub">${officerChecks.length} value${officerChecks.length === 1 ? "" : "s"} confirmed or corrected on device</p>
          <ul class="issue-list">
            ${officerChecks.map(([k, f]) => `<li><span class="v-tick">✓</span><span><b>${esc(labelById[k] || k)}</b> — AI: “${esc(f.ai_value ?? "—")}” → Officer: “${esc(f.officer_value ?? "—")}”${f.officer_id ? ` · ${esc(f.officer_id)}` : ""}${f.verified_at ? ` · ${esc(fmtDate(f.verified_at))}` : ""}</span></li>`).join("")}
          </ul>
        </div>` : ""}
        <div class="card">
          <h2>Previous Reports</h2>
          <p class="sub">Similar violations on record</p>
          ${(d.similar && d.similar.length)
            ? `<ul class="issue-list">${d.similar.map((s) =>
              `<li><span class="x">●</span><span><b>${esc(s.product)}</b> flagged in ${esc(s.city)} · ${esc(fmtDate(s.date))} · ${esc(s.officer_name)}</span></li>`).join("")}</ul>`
            : `<div class="empty">No similar violations found in this region.</div>`}
        </div>
        ${r && r.images && r.images.length ? `<div class="card">
          <h2>Extracted Label (Highlighted)</h2>
          <p class="sub">Annotated OCR evidence from the officer's scan</p>
          ${r.images.slice(0, 3).map((img) =>
            `<div class="ev-thumb"><img src="${esc(img.annotated_url)}" alt="Annotated label"></div>`).join("")}
        </div>` : ""}
      </div>
    </div>`;
  $("#det-back").addEventListener("click", () => navigate("reports"));
  const repBtn = $("#det-report");
  if (repBtn) repBtn.addEventListener("click", () => {
    state.selectedRun = runId;
    navigate("report", runId);
  });
  mountSingleDrop($("#fu-assignee"), {
    value: fu.assignee_officer_id || "",
    options: [{ value: "", label: "Assign officer…" },
      ...officers.map((o) => ({ value: o.id, label: `${o.name} (${o.id})` }))],
    onPick: () => {},
  });
  mountSingleDrop($("#fu-priority"), {
    value: fu.priority || "medium",
    options: ["low", "medium", "high"].map((s) => ({ value: s, label: s })),
    onPick: () => {},
  });
  const msg = (t) => { const m = $("#fu-msg"); if (m) m.textContent = t || ""; };
  const fuPayload = () => ({
    assignee_id: ($("#fu-assignee") || {}).dataset?.value || "",
    due_date: ($("#fu-due") || {}).value ? new Date($("#fu-due").value + "T18:00:00").toISOString() : "",
    priority: ($("#fu-priority") || {}).dataset?.value || "",
    note: ($("#fu-note") || {}).value || "",
  });
  const refresh = () => navigate("details", runId);
  const wire = (id, body) => {
    const b = $(id);
    if (!b) return;
    b.addEventListener("click", async () => {
      msg("Saving…");
      try { await postFollowup(runId, body()); msg("Saved."); refresh(); }
      catch (e) { msg(e.message); }
    });
  };
  wire("#fu-open", () => ({ action: "open", ...fuPayload() }));
  wire("#fu-assign", () => ({ action: "assign", ...fuPayload() }));
  wire("#fu-resolve", () => ({ action: "resolve", ...fuPayload() }));
  wire("#fu-escalate", () => ({ action: "escalate", ...fuPayload() }));
  wire("#fu-reopen", () => ({ action: "reopen", ...fuPayload() }));
  const parent = $("#fu-parent");
  if (parent) parent.addEventListener("click", (e) => { e.preventDefault(); navigate("details", d.parent_run_id); });
  $$("[data-revisit]").forEach((a) => a.addEventListener("click", (e) => { e.preventDefault(); navigate("details", a.dataset.revisit); }));
}

async function vReport(el, runId) {
  if (!runId) {
    el.innerHTML = `<div class="card"><div class="empty">Select a report first.</div></div>`;
    return;
  }
  const d = await api(`/api/dashboard/scans/${runId}`);
  if (d.error) {
    el.innerHTML = `<div class="card"><div class="empty">${esc(d.error)}</div></div>`;
    return;
  }
  const r = d.result || {};
  const comp = r.compliance || {};
  const checks = comp.checks || [];
  const fields = comp.fields || {};
  const fu = d.follow_up || { status: "NONE" };
  const verified = Object.entries(fields).filter(([, f]) => f && f.officer_verified);
  el.innerHTML = `
    <button class="back-link no-print" id="rep-back">← Back to details</button>
    <div class="card print-report">
      <div class="pr-head">
        <div>
          <div class="pr-title">Legal Metrology Inspection Report</div>
          <div class="pr-id">${esc(d.inspection_id || "")} · ${esc(fmtDate(d.date))}</div>
        </div>
        <div>${statusChip(d.status)}</div>
      </div>
      <table class="data pr-meta">
        <tbody>
          <tr><th>Product</th><td>${esc(d.product || "—")}</td><th>Brand</th><td>${esc(d.brand || "—")}</td></tr>
          <tr><th>Location</th><td>${esc(d.city || "—")}${d.lat != null ? ` (${Number(d.lat).toFixed(4)}°, ${Number(d.lng).toFixed(4)}°)` : ""}</td><th>Official</th><td>${esc(d.officer_name || "—")}</td></tr>
          <tr><th>Follow-up</th><td>${esc((fu.status || "NONE").toLowerCase())}${fu.priority ? ` · ${esc(fu.priority)}` : ""}</td><th>Report</th><td>${d.submitted ? "Submitted" : d.report_generated ? "Generated" : "Not generated"}</td></tr>
        </tbody>
      </table>
      <h2>Findings</h2>
      <table class="data">
        <thead><tr><th>Declaration</th><th>Status</th><th>AI value</th><th>Officer value</th></tr></thead>
        <tbody>
          ${checks.map((c) => {
            const f = c.field || {};
            return `<tr><td><b>${esc(c.label)}</b></td><td>${esc(c.status)}</td>
              <td>${esc(f.ai_value ?? f.value ?? "—")}</td>
              <td>${f.officer_verified ? esc(f.officer_value ?? "—") : `<span class="muted">—</span>`}</td></tr>`;
          }).join("") || `<tr><td colspan="4"><div class="empty">No checks recorded.</div></td></tr>`}
        </tbody>
      </table>
      ${verified.length ? `<p class="sub">Officer-confirmed values are final for enforcement review; AI values preserved for audit.</p>` : ""}
      ${(r.disclaimer || r.legal_notice) ? `<p class="muted pr-disc">${esc(r.disclaimer || "")} ${esc(r.legal_notice || "")}</p>` : ""}
      <div class="row-actions no-print">
        <button class="btn btn-gradient btn-sm" id="rep-print">Print / Save as PDF</button>
        <button class="btn btn-outline btn-sm" id="rep-json">Download JSON</button>
      </div>
    </div>`;
  $("#rep-back").addEventListener("click", () => navigate("details", runId));
  $("#rep-print").addEventListener("click", () => window.print());
  $("#rep-json").addEventListener("click", () => {
    const blob = new Blob([JSON.stringify(d, null, 2)], { type: "application/json" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `${d.inspection_id || runId}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  });
}

async function vProducts(el) {
  const data = await api("/api/dashboard/scans?limit=500");
  const scans = data.scans || [];
  const brandsAll = [...new Set(scans.map((s) => s.brand))].sort();
  const catsAll = [...new Set(scans.map((s) => productCategory(s.product)))].sort();
  el.innerHTML = `
    <div class="card page-fill">
      <div class="split-head"><div><h2>Flagged Products</h2><p class="sub">Every product on record — search, filter, sort and audit</p></div></div>
      <div class="toolbar prod-tools">
        <input class="search" id="prod-search" placeholder="Search product, brand, SKU…" value="${esc(state.prodSearch)}" autocomplete="off">
        <div class="cdrop" id="pf-brand"></div>
        <div class="cdrop" id="pf-cat"></div>
        <div class="cdrop" id="pf-viol"></div>
        <div class="cdrop" id="prod-sort"></div>
      </div>
      <div class="grow" style="overflow-x:auto;"><table class="data prod-table">
        <thead><tr><th>S.No</th><th>Product</th><th>Brand</th><th>Category</th><th>Scans</th><th>Violations</th><th>Violation Rate</th><th>Last Scanned</th><th>Status</th><th>Actions</th></tr></thead>
        <tbody id="prod-tbody"></tbody>
      </table></div>
      <div class="pager" id="prod-pages"></div>
    </div>`;
  state.prodPer = fitPer(el.querySelector("table.prod-table"), 62, 170);
  paintProducts(el, scans);
}

async function vAnalytics(el) {
  const [tr, brands, officers] = await Promise.all([
    api("/api/dashboard/trends?days=14"), api("/api/dashboard/brands?limit=8"), api("/api/dashboard/officers"),
  ]);
  const maxB = Math.max(1, ...brands.brands.map((b) => b.violations));
  const ranked = [...officers.officers].sort((a, b) => b.scans - a.scans).slice(0, 6);
  const maxS = Math.max(1, ...ranked.map((o) => o.scans));
  el.innerHTML = `
    <div class="card">
      <h2>Scans Over Time</h2>
      <p class="sub">Last 14 days</p>
      <div class="legend"><span><i style="background:#1c9a4f"></i>Compliant</span><span><i style="background:#e35555"></i>Non-Compliant</span></div>
      <div class="chart-wrap">${lineChart(tr.labels, tr.compliant, tr.non_compliant)}</div>
    </div>
    <div class="grid-2 grid-2-wrap">
      <div class="card">
        <h2>Violations by Brand</h2>
        <p class="sub">Top flagged brands</p>
        ${hbars(brands.brands.map((b) => ({ label: b.brand, value: b.violations })), maxB, true)}
      </div>
      <div class="card">
        <h2>Officer Activity</h2>
        <p class="sub">Scans per officer</p>
        ${hbars(ranked.map((o) => ({ label: `${o.name} (${o.id})`, value: o.scans })), maxS, false)}
      </div>
    </div>`;
}

/* ================= rules reference (PCR 2011) ================= */
const ruleUI = { filter: "all", query: "" };
const VERIFY_LABEL = { direct: "Direct OCR", assisted: "Assisted", guard: "Guard logic", none: "Not via photos" };

function vRules(el) {
  const catalog = window.PCR_RULES_CATALOG || [];
  const counts = { direct: 0, assisted: 0, guard: 0, none: 0 };
  catalog.forEach((c) => (c.rules || []).forEach((r) => { if (counts[r.verify] != null) counts[r.verify] += 1; }));
  const total = counts.direct + counts.assisted + counts.guard + counts.none;
  el.innerHTML = `
    <div class="card">
      <h2>Packaged Commodities Rules, 2011 — reference</h2>
      <p class="sub">Which checks the OCR engine performs and which need physical inspection. Reference only — verify against the current official text before enforcement.</p>
      <div class="stat-row rules-stats">
        <div class="stat green"><b>${counts.direct}</b><span>Direct OCR</span></div>
        <div class="stat red"><b>${counts.assisted}</b><span>Assisted</span></div>
        <div class="stat blue"><b>${counts.guard}</b><span>Guard logic</span></div>
        <div class="stat plain"><b>${counts.none}</b><span>Not via photos</span></div>
      </div>
      <div class="toolbar">
        <div class="chip-row" id="rules-filters">
          ${[["all", "All"], ["direct", "Direct OCR"], ["assisted", "Assisted"], ["guard", "Guard logic"], ["none", "Not via photos"]].map(([f, l]) =>
            `<button class="f-chip${ruleUI.filter === f ? " active" : ""}" data-rf="${f}">${l}</button>`).join("")}
        </div>
        <input class="search" id="rules-search" placeholder="Search rules…" value="${esc(ruleUI.query)}" autocomplete="off">
      </div>
      <div class="muted">${total} rules across ${catalog.length} categories · engine checks: manufacturer, address, product_name, net_quantity, mrp (+MRP conflict), date, consumer_care, readability</div>
    </div>
    <div id="rules-cats"></div>`;
  const paint = () => paintRulesCats($("#rules-cats"));
  $$("#rules-filters .f-chip", el).forEach((c) => c.addEventListener("click", () => {
    ruleUI.filter = c.dataset.rf;
    $$("#rules-filters .f-chip", el).forEach((x) => x.classList.toggle("active", x === c));
    paint();
  }));
  const search = $("#rules-search", el);
  let t = null;
  search.addEventListener("input", () => {
    clearTimeout(t);
    t = setTimeout(() => { ruleUI.query = search.value; paint(); }, 300);
  });
  paint();
}

function paintRulesCats(host) {
  if (!host) return;
  const catalog = window.PCR_RULES_CATALOG || [];
  const q = (ruleUI.query || "").trim().toLowerCase();
  const f = ruleUI.filter || "all";
  host.innerHTML = catalog.map((cat, ci) => {
    const rules = (cat.rules || []).filter((r) => {
      if (f !== "all" && r.verify !== f) return false;
      if (q && !`${r.ref} ${r.title} ${r.sub} ${r.desc}`.toLowerCase().includes(q)) return false;
      return true;
    });
    if (!rules.length) return "";
    const boxes = rules.map((r) => `
      <div class="rule-box">
        <div class="rule-head">
          <div>
            <div class="rule-ref">${esc(r.ref)}</div>
            <div class="rule-title">${esc(r.title)}</div>
          </div>
          <span class="v-badge ${esc(r.verify)}">${esc(VERIFY_LABEL[r.verify] || r.verify)}</span>
        </div>
        <div class="rule-sub">${esc(r.sub)}</div>
        <p class="rule-desc">${esc(r.desc)}</p>
        ${r.code ? `<div class="rule-code">Engine check: <code>${esc(r.code)}</code></div>` : `<div class="rule-code none">No engine check — officer / physical procedure</div>`}
      </div>`).join("");
    return `
      <details class="rules-cat" ${ci === 0 && !q && f === "all" ? "open" : q ? "open" : ""}>
        <summary>
          <span class="cat-title">${esc(cat.title)}</span>
          <span class="cat-ref">${esc(cat.ref)}</span>
          <span class="count">${rules.length} rule${rules.length === 1 ? "" : "s"}</span>
        </summary>
        <p class="sub cat-intro">${esc(cat.intro)}</p>
        <div class="rule-grid">${boxes}</div>
      </details>`;
  }).join("") || `<div class="card"><div class="empty">No rules match this filter.</div></div>`;
}

async function vMap(el) {
  const [locs, pinsRes] = await Promise.all([api("/api/dashboard/locations"), api("/api/dashboard/map-pins")]);
  const pins = pinsRes.pins || [];
  const maxV = Math.max(1, ...locs.locations.map((l) => l.violations));
  el.innerHTML = `
    <div class="card">
      <h2>Live Violation Map</h2>
      <p class="sub">${pins.length ? `${pins.length} GPS-tagged scan${pins.length === 1 ? "" : "s"} · violations in red, heat overlay` : "No GPS-tagged scans yet — allow location on the officer device"}</p>
      <div id="real-map" style="border-radius:14px; overflow:hidden; border:1px solid var(--border-soft);"></div>
      <div class="legend" style="margin-top:10px;"><span><i style="background:#ef4444"></i>Violation</span><span><i style="background:#eab308"></i>Review</span><span><i style="background:#22c55e"></i>Compliant</span></div>
    </div>
    <div class="grid-2 grid-2-wrap">
      <div class="card">
        <h2>Violations by Region</h2>
        <p class="sub">Heatmap of violations by city / region</p>
        ${hbars(locs.locations.map((l) => ({ label: `${l.city} · ${l.violations} violations`, value: l.violations })), maxV, true)}
      </div>
    </div>`;
  // Leaflet needs the container in the DOM before initialising.
  setTimeout(() => renderRealMap("real-map", pins), 0);
}

async function vTeam(el) {
  const data = await api("/api/dashboard/officers");
  const groups = {};
  data.officers.forEach((o) => {
    (groups[o.dept] = groups[o.dept] || []).push(o);
  });
  el.innerHTML = `
    ${Object.entries(groups).map(([dept, members]) => `
      <div class="card">
        <div class="team-head">${esc(dept)} <span class="count">${members.length} officer${members.length === 1 ? "" : "s"}</span></div>
        <table class="data">
          <thead><tr><th>Officer ID</th><th>Name</th><th>Scans</th><th>Violations</th><th></th></tr></thead>
          <tbody>${members.map((o) => `<tr>
            <td><b>${esc(o.id)}</b></td><td>${esc(o.name)}</td><td>${o.scans}</td><td>${o.violations || 0}</td>
            <td><button class="link-btn" data-remove="${esc(o.id)}">Remove</button></td>
          </tr>`).join("")}</tbody>
        </table>
      </div>`).join("") || `<div class="card"><div class="empty">No teams yet.</div></div>`}
    <div class="card">
      <h2>Add Officer</h2>
      <p class="sub">Register an officer ID they can sign in with on the inspect app</p>
      <div class="inline-form">
        <input id="new-off-id" placeholder="Officer ID (e.g. OFF6604)">
        <input id="new-off-name" placeholder="Full name">
        <input id="new-off-dept" placeholder="Group / department">
        <button class="btn btn-gradient btn-sm" id="add-off">Add</button>
      </div>
    </div>`;
  $$("[data-remove]", el).forEach((b) => b.addEventListener("click", async () => {
    if (!confirm(`Remove ${b.dataset.remove} from your team? Their past scans stay on record.`)) return;
    await api(`/api/dashboard/officers/${encodeURIComponent(b.dataset.remove)}`, { method: "DELETE" });
    navigate("team");
  }));
  $("#add-off").addEventListener("click", async () => {
    const id = $("#new-off-id").value.trim();
    if (!id) return;
    await api("/api/dashboard/officers", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, name: $("#new-off-name").value.trim(), dept: $("#new-off-dept").value.trim() }),
    });
    navigate("team");
  });
}

async function vSettings(el) {
  const health = await api("/api/health");
  el.innerHTML = `
    <div class="card">
      <h2>Deployment</h2>
      <p class="sub">One service, two doors, one shared database</p>
      <div class="det-kv"><span class="k">Officer app</span><span class="v"><a href="/inspect">/inspect</a> — mobile scanning</span></div>
      <div class="det-kv"><span class="k">This dashboard</span><span class="v"><a href="/supervise">/supervise</a> — desktop supervision</span></div>
      <div class="det-kv"><span class="k">Database</span><span class="v">MongoDB Atlas · officers + scans in one store</span></div>
      <div class="det-kv"><span class="k">Rule set</span><span class="v">${esc(health.rule_set.rule_set_id)} — ${esc(health.rule_set.title)}</span></div>
      <div class="det-kv"><span class="k">OCR service</span><span class="v">${health.ocr_service && health.ocr_service.reachable ? "reachable (" + esc(health.ocr_service.service || "OCR") + ")" : "unreachable"}</span></div>
    </div>
    <div class="card">
      <h2>Change Password</h2>
      <p class="sub">Replace the initial supervisor password — all sessions sign out afterwards</p>
      <div class="inline-form">
        <input id="pw-current" type="password" placeholder="Current password" autocomplete="current-password">
        <input id="pw-new" type="password" placeholder="New password (min 6 characters)" autocomplete="new-password">
        <button class="btn btn-gradient btn-sm" id="pw-change">Update</button>
      </div>
      <div class="muted" id="pw-msg" style="margin-top:10px;"></div>
    </div>
    <div class="card">
      <h2>Live Data Pipeline</h2>
      <p class="sub">Everything here is live — no demo data</p>
      <div class="det-kv"><span class="k">Officer scans</span><span class="v">/inspect → MongoDB scans collection → this dashboard (live)</span></div>
      <div class="det-kv"><span class="k">Officer roster</span><span class="v">Team Management → officers table → login checks</span></div>
      <div class="det-kv"><span class="k">Refresh</span><span class="v">Manual Refresh buttons + a "New scans" pill — pages never reload on their own</span></div>
    </div>`;
  $("#pw-change").addEventListener("click", async () => {
    const msg = $("#pw-msg");
    const current = $("#pw-current").value;
    const next = $("#pw-new").value;
    if (next.length < 6) { msg.textContent = "New password must be at least 6 characters."; return; }
    const res = await fetch("/api/auth/change-password", {
      method: "POST",
      headers: { "Content-Type": "application/json", ...authHeader() },
      body: JSON.stringify({ current, new: next }),
    });
    if (res.ok) {
      localStorage.removeItem(SESSION_KEY);
      location.href = "/login";
    } else {
      const data = await res.json().catch(() => ({}));
      msg.textContent = data.detail || "Could not update password.";
    }
  });
}

/* ================= boot ================= */
async function boot() {
  // Auth lives on the landing page (/login). This dashboard needs a supervisor session.
  let me = null;
  try {
    me = await api("/api/auth/me");
  } catch (e) { /* keep gate visible; don't auto-redirect and hide the sign-in prompt */ return; }
  if (!me || me.role !== "supervisor") {
    return;
  }
  document.getElementById("sup-gate")?.classList.add("hidden");
  state.sup = { id: me.id, name: me.name };
  $("#sup-app").classList.remove("hidden");
  $("#sup-who").textContent = `${me.name} · ${me.id}`;
  $$("#side-nav button").forEach((b) => b.addEventListener("click", () => {
    state.selectedRun = null;
    navigate(b.dataset.view);
  }));
  $("#sup-logout").addEventListener("click", async () => {
    try { await api("/api/auth/logout", { method: "POST" }); } catch (e) { /* ignore */ }
    localStorage.removeItem(SESSION_KEY);
    location.href = "/login";
  });
  // No auto re-render: a lightweight 45s poll checks totals and shows a
  // "New scans — Refresh" pill instead of rebuilding the page behind the user.
  // Skipped when the tab is hidden, when typing in search, or on details/map.
  setInterval(async () => {
    try {
      if (document.hidden) return;
      if (["details", "map", "settings", "team"].includes(state.view)) return;
      const searchFocused = document.activeElement && document.activeElement.id === "rep-search";
      if (searchFocused) return;
      const ov = await api("/api/dashboard/overview");
      if (state.lastScanTotal >= 0 && (ov.total_scans || 0) > state.lastScanTotal) {
        renderRefreshPill(true);
      }
      state.lastScanTotal = ov.total_scans || 0;
    } catch (e) { /* poll is best-effort; manual Refresh always works */ }
  }, 45000);
  try {
    const ov0 = await api("/api/dashboard/overview");
    state.lastScanTotal = ov0.total_scans || 0;
  } catch (e) { /* ignore */ }
  navigate("dashboard");
}

document.addEventListener("DOMContentLoaded", boot);
})();
