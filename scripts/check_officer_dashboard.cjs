// Run with Node and Playwright Chromium or --webkit. All responses are local fixtures.
const { chromium, webkit } = require("playwright");
const engine = process.argv.includes("--webkit") ? webkit : chromium;
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..", "static");
const html = fs.readFileSync(path.join(root, "index.html"), "utf8").replace("<body>", "<body data-cloud>");

function fixtures(scenario) {
  const current = { run_id: "current", product: "Masala oats", date: new Date().toISOString(),
    status: "NON-COMPLIANT", submitted: 0 };
  const previous = { run_id: "previous", product: "Tea", date: "2020-01-02", status: "COMPLIANT", submitted: 0 };
  const scans = scenario === "full" ? [current, previous] : [];
  if (scenario === "capped") {
    for (let i = 0; i < 200; i++) scans.push({ ...current, run_id: String(i) });
  }
  const followups = scenario === "full" ? [{ ...current, follow_up: { status: "ASSIGNED", history: [] } }] : [];
  const total = scenario === "capped" ? 220 : scans.length;
  return { scans, followups, total_scans: total, violations: scenario === "full" ? 1 : total, pending: total };
}

async function check(browser, width, scenario, lang) {
  const page = await browser.newPage({ viewport: { width, height: 780 }, reducedMotion: "reduce" });
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  page.setDefaultTimeout(5000);
  await page.addInitScript(() => localStorage.getItem("compliscan.session") || localStorage.setItem("compliscan.session", JSON.stringify({ token: crypto.randomUUID() })));
  const data = fixtures(scenario);
  let offline = scenario === "offline";
  let interrupted = width === 390;
  await page.route("**/*", route => {
    const { host, pathname } = new URL(route.request().url());
    if (host !== "ui.test") return route.abort();
    if (pathname === "/inspect") return route.fulfill({ contentType: "text/html", body: html });
    if (pathname.startsWith("/static/")) return route.fulfill({ path: path.join(root, pathname.slice(8)) });
    if (pathname === "/api/auth/me") {
      if (interrupted) {
        interrupted = false;
        return route.fulfill({ status: 503, json: {} });
      }
      return route.fulfill({ json: { role: "officer", id: "TEST", name: "Test Officer With A Long Name" } });
    }
    if (offline && /overview|scans/.test(pathname)) return route.fulfill({ status: 503, json: {} });
    return route.fulfill({ json: { ...data, prefs: { lang } } });
  });

  const find = selector => page.locator(selector);
  await page.goto("https://ui.test/inspect");
  if (width === 390) {
    // This fixture blocks all other origins, including third-party CDNs.
    const header = await page.evaluate(() => {
      const doc = new window.jspdf.jsPDF({ unit: "pt", format: "a4" });
      doc.text("Inspection report", 48, 56);
      return doc.output().slice(0, 5);
    });
    assert.equal(header, "%PDF-");
    await find(".session-panel button").waitFor();
    assert.ok(await page.evaluate(() => !!localStorage.getItem("compliscan.session")));
    await find(".session-panel button").press("Enter");
  }
  await find("#home-scan-cta").waitFor();
  await find("#boot-loader").waitFor({ state: "hidden" });
  assert.equal(await find("html").getAttribute("lang"), lang);
  assert.equal(await find("#screen-home").evaluate(el => getComputedStyle(el).animationName), "none");
  const overflow = await find(".desk,.desk-grid,.desk-card,.tabbar,.scan-panel,.desk-meta,.activity dt")
    .evaluateAll(nodes => nodes.filter(el => el.scrollWidth > el.clientWidth + 1).map(el => el.className));
  assert.deepEqual(overflow, []);
  assert.equal(await find(".recent-row").count(), Math.min(data.scans.length, 5));
  assert.equal(await find("button[data-fu-row]").count(), data.followups.length);
  if (offline) assert.match(await find("#home-recent-empty").innerText(), /Unable to load/);
  assert.equal(await find("#recent-filters").isVisible(), data.scans.length > 0);
  assert.equal(await find("#home-recent-card").getAttribute("aria-busy"), "false");
  assert.ok(await find(".parcel img").evaluate(img => img.naturalWidth > 0));
  if (data.scans.length) {
    await find('[data-recent="flagged"]').press("Enter");
    assert.equal(await find(".recent-row").count(), Math.min(5, data.scans.filter(s => s.status === "NON-COMPLIANT").length));
    await find('[data-recent="pending"]').click();
    assert.equal(await find(".recent-row").count(), Math.min(5, data.scans.filter(s => !s.submitted).length));
    await find('[data-recent="all"]').click();
    assert.equal(await find("#recent-filters [aria-pressed=true]").count(), 1);
    assert.equal(await find(".recent-row").count(), Math.min(5, data.scans.length));
  }
  if (process.env.PREVIEW_DIR) {
    await page.screenshot({ path: path.join(process.env.PREVIEW_DIR, "officer" + width + ".png") });
  }
  const counts = () => find(".activity dd").allTextContents();
  const unavailable = ["—", "—", "—"];
  assert.deepEqual(await counts(), offline ? unavailable :
    [data.total_scans, data.violations, data.pending].map(String));
  await find("#activity-period").selectOption("month");
  const monthly = data.scans.filter(scan => scan.run_id !== "previous").length;
  assert.deepEqual(await counts(), offline ? unavailable : Array(3).fill(String(monthly)));
  assert.equal(await find("#activity-note").isVisible(), offline || scenario === "capped");

  assert.equal(await find(".recent-row").count(), Math.min(5, monthly));
  if (data.scans.length) {
    await find('[data-activity="flagged"]').press("Enter");
    assert.equal(await page.evaluate(() => document.activeElement.dataset.recent), "flagged");
    await find("#activity-period").selectOption("all");
    assert.equal(await find(".recent-row").count(), Math.min(5, data.violations));
    await find('[data-activity="all"]').click();
    assert.equal(await find(".recent-row").count(), Math.min(5, data.scans.length));
  } else {
    assert.equal(await find("[data-activity]:enabled").count(), 0);
  }
  assert.ok(await find("#admin-desk").isHidden());
  if (offline) {
    offline = false;
    await find("#retry-history").click();
    await find("#retry-history").waitFor({ state: "hidden" });
  }
  await find("#qa-guide").focus();
  await page.keyboard.press("Enter");
  await find("#capture-guide[open]").waitFor();
  await page.keyboard.press("Escape");
  assert.equal(await page.evaluate(() => document.activeElement.id), "qa-guide");
  assert.equal(await find("#qa-guide").evaluate(el => getComputedStyle(el).outlineStyle), "solid");
  await find("#qa-guide").press("Enter");
  await find("#capture-guide [value=scan]").press("Enter");
  await find("#screen-capture.active").waitFor();
  if (process.env.PREVIEW_DIR) {
    await page.screenshot({ path: path.join(process.env.PREVIEW_DIR, "capture" + width + ".png") });
  }
  assert.equal(await find("#analysis-options").evaluate(el => el.open), false);
  assert.ok(await find("#btn-proceed-analysis").evaluate(el => el.getBoundingClientRect().bottom <= innerHeight));
  assert.equal(await find("#screen-capture .screen-content").evaluate(el => el.scrollWidth <= el.clientWidth + 1), true);
  await find("#shot-guide [data-side=front]").press("Enter");
  assert.equal(await find("#shot-guide [data-side=front]").getAttribute("aria-pressed"), "true");
  assert.match(await find("#options-count").textContent(), /^3 /);
  await find("#analysis-options summary").press("Enter");
  assert.ok(await find("#detector-ocr").isHidden());
  await find("#tiled-ocr").check();
  assert.match(await find("#options-count").textContent(), /^4 /);
  await find("#analysis-options summary").press("Enter");
  if (width === 390 || width === 1280) {
    await find("#bulk-input").setInputFiles(path.join(root, "img", "tea-pack.webp"));
    await find(".capture-photo").waitFor();
    await find("#btn-proceed-analysis:enabled").waitFor();
    assert.equal(await find("#screen-capture .capture-actions").getAttribute("aria-busy"), "false");
    assert.equal(await find(".capture-photo select").inputValue(), "front");
    assert.equal(await find("#shot-guide [data-side=front]").getAttribute("aria-pressed"), "false");
    assert.ok(await find("#tiled-ocr").isChecked());
    await find(".capture-photo > button").click();
    assert.equal(await find(".capture-photo").count(), 0);
    assert.ok(await find("#btn-proceed-analysis").isDisabled());
  }
  await find("#capture-back").click();
  await find("#screen-home.active").waitFor();
  for (const [action, next] of [["#desk-view-all", "history"], ["#qa-reports", "reports"], ["[data-nav=profile]", "profile"]]) {
    await find(action).click();
    await find("#screen-" + next + ".active").waitFor();
    await find("[data-nav=home]").click();
    await find("#screen-home.active").waitFor();
  }
  await find("#home-scan-cta").press("Enter");
  await find("#screen-capture.active").waitFor();
  assert.equal(await find("#analysis-options").evaluate(el => el.open), false);
  assert.equal(await find("#tiled-ocr").isChecked(), false);
  assert.deepEqual(errors, []);
  await page.close();
  console.log("Passed", width, scenario, lang);
}

async function main() {
  const browser = await engine.launch({ headless: true });
  try {
    for (const config of [
      [320, "full", "hi"], [360, "capped", "en"], [390, "empty", "en"], [768, "offline", "en"],
      [840, "full", "hi"], [1280, "full", "en"], [1440, "empty", "en"],
    ]) await check(browser, ...config);
  } finally {
    await browser.close();
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
