// Local Playwright smoke checks. No requests reach a live service.
const { chromium } = require("playwright");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const root = path.resolve(__dirname, "..", "static");

async function check(browser, width, populated, lang) {
  const page = await browser.newPage({
    viewport: { width, height: width > 940 ? 900 : 820 },
    reducedMotion: "reduce",
    hasTouch: width < 800,
  });
  const errors = [];
  page.setDefaultTimeout(4500);
  page.on("pageerror", error => errors.push(error.message));
  const find = selector => page.locator(selector);
  const admin = [320, 390, 1280].includes(width);
  const changes = [];
  let interrupted = width === 360;
  const user = { role: admin ? "admin" : "supervisor", id: "TEST", name: "Aditi Rao", prefs: { lang } };
  const scans = populated ? ["NON-COMPLIANT", "COMPLIANT", "REVIEW"].map((status, index) => ({
    run_id: String(index), product: ["Tea", "Rice", "Milk"][index], brand: index === 2 ? "" : "Test brand",
    status, officer_name: "Test Officer", city: "Delhi", date: new Date(Date.now() - (index === 2 ? 86400000 : 0)).toISOString(),
    follow_up: { status: "NONE" },
  })) : [];
  let offline = false;
  let lastReport;
  let attempts = 0;
  let probes = 0;
  await page.route("**/*", route => {
    const url = new URL(route.request().url());
    const p = url.pathname;
    if (url.host !== "ui.test") return route.abort();
    if (p === "/ready") {
      probes++;
      if (width === 390 && probes === 1) return route.fulfill({ status: 503, json: {} });
      return route.fulfill({ json: { ready: true } });
    }
    if (p === "/login" || p === "/supervise") {
      const file = p === "/login" ? "landing.html" : "supervise/index.html";
      const body = fs.readFileSync(path.join(root, file), "utf8").replace("<body>", "<body data-cloud>");
      return route.fulfill({ contentType: "text/html", body });
    }
    if (p.startsWith("/static/")) return route.fulfill({ path: path.join(root, p.slice(8)) });
    if (p === "/api/auth/login") {
      assert.equal(route.request().postDataJSON().role, "supervisor");
      if (!attempts++) return route.fulfill({ status: 401, json: {} });
      return route.fulfill({ json: { ...user, token: require("node:crypto").randomUUID() } });
    }
    if (p === "/api/auth/me") {
      if (interrupted) {
        interrupted = false;
        return route.abort();
      }
      return route.fulfill({ json: user });
    }
    if (p === "/api/admin/accounts") {
      assert.ok(admin);
      return route.fulfill({ json: { accounts: [
        { id: "OFF_TEST", role: "officer", name: "Harsha Mehta", status: "Active" },
        { id: "SUP_TEST", role: "supervisor", name: "Anita Singh", status: "Suspended" },
      ] } });
    }
    if (route.request().method() !== "GET" && /^\/api\/(admin\/supervisors|dashboard\/officers)/.test(p)) {
      const data = route.request().postDataJSON();
      changes.push([route.request().method(), p, data.id, !!data.password, data.status]);
      return route.fulfill({ json: { status: "ok" } });
    }
    if (p.endsWith("/scans") && url.searchParams.has("followup")) lastReport = url.searchParams;
    if (p.endsWith("/scans/0")) return route.fulfill({ json: { ...scans[0], result: { compliance: { checks: [] } } } });
    if (p.endsWith("/kpis")) {
      if (offline) return route.fulfill({ status: 503, json: {} });
      const full = populated && url.searchParams.get("cities") !== "Mumbai";
      const current = full ? { total: 3, violations: 1, rate: 33.3, brands: 1 }
        : { total: 0, violations: 0, rate: 0, brands: 0 };
      const days = Number(url.searchParams.get("days"));
      const labels = Array.from({ length: days }, (_, i) => new Date(Date.now() - (days - 1 - i) * 86400000)
        .toLocaleDateString("en-GB", { timeZone: "UTC", month: "short", day: "2-digit" }));
      const dates = Array.from({ length: days }, (_, i) => new Date(Date.now() - (days - 1 - i) * 86400000)
        .toISOString().slice(0, 10));
      const series = { dates, labels, scans: Array(days).fill(0), violations: Array(days).fill(0) };
      if (full) {
        series.scans[days - 1] = 2;
        series.scans[days - 2] = 1;
        series.violations[days - 1] = 1;
      }
      return route.fulfill({ json: { current, days, delta: {}, previous: {}, series } });
    }
    return route.fulfill({ json: { scans, locations: [{ city: "Delhi" }, { city: "Mumbai" }],
      officers: [], pins: [], rule_set: {}, ocr_service: {}, total_scans: scans.length } });
  });

  async function layout(name) {
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    assert.ok(overflow <= 1, name + " overflow at " + width + "px by " + overflow + "px");
    if (process.env.PREVIEW_DIR && ["login", "dashboard", "accounts", "new-account"].includes(name)) {
      await page.screenshot({ path: path.join(process.env.PREVIEW_DIR, name + width + ".png") });
    }
  }
  async function nav(view) {
    if (width <= 940) await find("#menu-toggle").click();
    await find('[data-view="' + view + '"]').click();
    await find('#view[aria-busy="false"]').waitFor({ state: "attached" });
    assert.equal(await find("#retry-view").count(), 0, view + " failed to load");
    if (populated && view === "products") {
      assert.equal(await find("#prod-tbody tr").first().evaluate(row => getComputedStyle(row).opacity), "1");
    }
    await layout(view);
  }
  await page.goto("https://ui.test/login");
  if (width === 390) {
    await find("#retry").press("Enter");
    assert.equal(attempts, 0);
  }
  await find('#connection[data-state="ready"]').waitFor();
  assert.equal(probes, width === 390 ? 2 : 1);
  await layout("login");
  assert.equal(await find("#li-secret").getAttribute("type"), "password");
  await find("#language").press("Enter");
  await page.reload();
  assert.equal(await find("html").getAttribute("lang"), "hi");
  await layout("login-hi");
  await find("[data-role=officer]").focus();
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  assert.equal(await find('[data-role=supervisor]').getAttribute("aria-pressed"), "true");
  assert.equal(await page.evaluate(() => getComputedStyle(document.activeElement).outlineStyle), "solid");
  assert.equal(await find(".role-slider").evaluate(el => getComputedStyle(el).transitionDuration), "0s");
  await find("#li-secret").fill(require("node:crypto").randomUUID());
  await find("[data-role=officer]").click();
  assert.equal(await find("#li-secret").inputValue(), "");
  await find("[data-role=supervisor]").click();
  await find("#li-id").fill(user.id);
  await find("#li-secret").fill(require("node:crypto").randomUUID());
  await find("#li-secret").dispatchEvent("keydown", { modifierCapsLock: true });
  assert.ok(await find("#caps").isVisible());
  await find("#language").click();
  assert.ok(await find("#caps").isHidden());
  assert.equal(await find("#li-id").inputValue(), user.id);
  assert.ok(await find("#li-secret").evaluate(el => el.value.length > 0 && el.type === "password"));
  assert.equal(await find("#li-id-label").textContent(), "Supervisor ID");
  await find("#reveal").press("Enter");
  assert.equal(await find("#li-secret").getAttribute("type"), "text");
  await find("#signin-btn").click();
  await find("#form-error").waitFor();
  assert.equal(await find("#li-secret").getAttribute("type"), "password");
  await find("#signin-btn").click();
  if (width === 360) {
    await find(".session-panel button").waitFor();
    await find(".session-panel button").press("Enter");
  }
  await find(".overview").waitFor();
  await layout("dashboard");
  await page.goto("https://ui.test/login");
  await find("#resume-continue").click();
  await find(".overview").waitFor();
  assert.equal(await find(".latest-row").count(), scans.length);
  assert.equal(await find(".metric dd").first().textContent(), String(scans.length));
  assert.equal(await find("html").getAttribute("lang"), lang);
  const daily = find(".daily-bars button");
  assert.equal(await daily.count(), Number(await find("#period").inputValue()));
  assert.equal(await daily.last().getAttribute("tabindex"), "0");
  await daily.last().press("ArrowLeft");
  assert.equal(await daily.nth(-2).getAttribute("tabindex"), "0");
  await daily.nth(-2).press("Enter");
  assert.equal(await daily.nth(-2).getAttribute("aria-pressed"), "true");
  assert.equal(await find(".latest-row").count(), populated ? 1 : 0);
  if (populated) {
    assert.match(await find(".latest-row small").textContent(), /UTC$/);
    assert.match(await find(".latest-row strong").textContent(), /Milk/);
  }
  await find("#clear-date").click();
  assert.equal(await find(".latest-row").count(), scans.length);
  assert.equal(await daily.nth(-2).evaluate(el => document.activeElement === el), true);
  await daily.first().click();
  assert.equal(await find(".latest-row").count(), 0);
  await daily.first().click();
  assert.equal(await find(".latest-row").count(), scans.length);
  assert.equal(await find(".daily-empty").isVisible(), !populated);
  await daily.nth(-2).press("Home");
  assert.equal(await daily.first().getAttribute("tabindex"), "0");
  await daily.first().press("End");
  await find(".daily-heading button").last().press("Enter");
  assert.equal(await daily.last().locator("span").getAttribute("data-value"), populated ? "1" : "");
  await daily.last().click();
  assert.equal(await find(".latest-row").count(), populated ? 1 : 0);
  if (populated) assert.equal(await find(".latest-row .NON-COMPLIANT").count(), 1);
  await find(".daily-heading button").first().click();
  assert.equal(await find(".latest-row").count(), populated ? 2 : 0);
  await find("#clear-date").click();
  assert.equal(await daily.last().locator("span").getAttribute("data-value"), populated ? "2" : "");
  if (!populated) assert.equal(await find(".metric dd").nth(2).textContent(), "—");
  if (populated) {
    assert.equal(await find(".brand-bar:disabled").count(), 1);
    await find(".brand-bar").first().press("Enter");
    await find("#rep-search").waitFor();
    assert.equal(await find("#rep-search").inputValue(), "Test brand");
    await nav("dashboard");
    await find(".latest-row").first().press("Enter");
    await find("#det-back").waitFor();
    await nav("dashboard");
  }
  if (width === 320 || width === 1280) {
    await find("#period").selectOption("60");
    await page.waitForFunction(() => document.querySelectorAll(".daily-bars button").length === 60);
    await layout("long-period");
    await daily.last().press("Home");
    await daily.first().press("ArrowRight");
    assert.equal(await daily.nth(1).getAttribute("tabindex"), "0");
  }
  await find("#period").selectOption("7");
  await page.waitForSelector("#filters:enabled");
  await find("#filters").press("Enter");
  await find("#dash-dialog[open]").waitFor();
  await page.keyboard.press("Escape");
  assert.equal(await page.evaluate(() => document.activeElement.id), "filters");
  await find("#filters").click();
  await find('[value=Mumbai]').check();
  await find("#apply-filters").click();
  await find("#clear-dash").click();
  await find(".overview").waitFor();
  await find("#clear-dash").waitFor({ state: "detached" });
  assert.equal(await find(".latest-row").count(), scans.length);
  offline = true;
  await find("#refresh-dashboard").click();
  await find("#retry-view").waitFor();
  offline = false;
  await find("#retry-view").click();
  await find("#open-cases").click();
  await find("#rep-search").waitFor();
  assert.equal(lastReport.get("followup"), "open");
  await layout("reports");
  await nav("dashboard");
  await find("#flagged-reports").click();
  await find("#rep-search").waitFor();
  assert.equal(lastReport.get("status"), "NON-COMPLIANT");
  await nav("team");
  await find("#team-add").press("Enter");
  await find("#to-password").waitFor();
  assert.equal(await find("#to-password").getAttribute("type"), "password");
  await find("#team-cancel").click();
  assert.equal(await page.evaluate(() => document.activeElement.id), "team-add");
  assert.equal(await find("#team-drawer").evaluate(el => el.inert), true);
  if (admin) {
    await nav("accounts");
    await layout("accounts");
    assert.equal(await find("[data-action=status]").last().innerText(), lang === "hi" ? "सक्रिय करें" : "Activate");
    await find("#account-sort").selectOption("name");
    assert.match(await find(".access-user").first().innerText(), /SUP_TEST/);
    await find("[data-action=status]").first().click();
    assert.match(await find("#access-note").innerText(), /SUP_TEST/);
    await page.keyboard.press("Escape");
    await find("#clear-accounts").click();
    assert.equal(await find("#account-sort").inputValue(), "");
    await find("#account-search").fill("singh");
    assert.equal(await find(".access-row").count(), 1);
    await find("#account-type").selectOption("officer");
    assert.equal(await find(".access-row").count(), 0);
    await find("#clear-accounts").click();
    assert.equal(await page.evaluate(() => document.activeElement.id), "account-search");
    await find("#account-status").selectOption("Suspended");
    assert.equal(await find(".access-row").count(), 1);
    assert.match(await find(".access-user").innerText(), /SUP_TEST/);
    await find("#clear-accounts").click();
    assert.equal(await find(".access-row").count(), 2);
    for (const role of ["officer", "supervisor"]) {
      await find("#add-account").press("Enter");
      await find("#access-role").selectOption(role);
      await layout("new-account");
      await find("#access-id").fill("id-23");
      await find("#access-name").fill("New user");
      await find("#access-password").fill(require("node:crypto").randomUUID());
      await find("#access-form [type=submit]").click();
      await find('#view[aria-busy="false"] .access-dialog:not([open])').waitFor({ state: "attached" });
      assert.deepEqual(changes.pop(), ["POST", role === "officer" ? "/api/dashboard/officers" : "/api/admin/supervisors", "ID-23", true, undefined]);
    }
    await find("[data-action=reset]").last().click();
    await find("#access-password").fill(require("node:crypto").randomUUID());
    await find("#access-form [type=submit]").click();
    await find('#view[aria-busy="false"] .access-dialog:not([open])').waitFor({ state: "attached" });
    assert.deepEqual(changes.pop(), ["PATCH", "/api/admin/supervisors/SUP_TEST", undefined, true, undefined]);
    await find("[data-action=status]").first().click();
    await find("#access-form [type=submit]").click();
    await find('#view[aria-busy="false"] .access-dialog:not([open])').waitFor({ state: "attached" });
    assert.deepEqual(changes.pop(), ["PATCH", "/api/dashboard/officers/OFF_TEST", undefined, false, "Suspended"]);
  } else assert.ok(await find("#account-nav").isHidden());
  for (const view of ["products", "rules", "map", "settings"]) await nav(view);
  if (width <= 940) await find("#menu-toggle").click();
  await find("#sup-logout").click();
  await find("#signin-btn").waitFor();
  assert.equal(await page.evaluate(() => localStorage.getItem("compliscan.session")), null);
  assert.deepEqual(errors, []);
  await page.close();
  console.log("Passed", width, populated ? "populated" : "empty", lang);
}

async function main() {
  const browser = await chromium.launch({ headless: true });
  try {
    for (const config of [
      [1440, false, "en"], [390, false, "en"], [1280, true, "en"], [320, true, "hi"],
      [768, true, "en"], [941, true, "hi"], [360, true, "en"],
    ]) await check(browser, ...config);
  } finally {
    await browser.close();
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
