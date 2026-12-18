// Inject failures only into locally served fixtures. Never send a sign-in request to a live site.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { chromium, webkit } = require("playwright");
const engine = process.argv.includes("--webkit") ? webkit : chromium;
const root = path.resolve(__dirname, "../static");
const origin = "https://recovery.test";
const html = fs.readFileSync(path.join(root, "landing.html"), "utf8").replace("<body>", "<body data-cloud>");

async function fixture(browser, intercept, run) {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true, reducedMotion: "reduce" });
  page.setDefaultTimeout(6000);
  const errors = [];
  const calls = new Map();
  page.on("pageerror", error => errors.push(error.name));
  await page.route("**/*", route => {
    const url = new URL(route.request().url());
    const key = url.pathname;
    calls.set(key, (calls.get(key) || 0) + 1);
    if (url.origin !== origin || route.request().method() !== "GET") {
      errors.push("Unexpected request " + key);
      return route.abort();
    }
    const response = intercept(route, key, calls.get(key));
    if (response) return response;
    if (["/", "/login"].includes(key)) return route.fulfill({ contentType: "text/html", body: html });
    if (key === "/ready") return route.fulfill({ json: { ready: true } });
    if (key.startsWith("/static/")) return route.fulfill({ path: path.join(root, key.slice(8)) });
    errors.push("Unexpected path " + key);
    return route.abort();
  });
  try {
    await run(page, calls);
    assert.deepEqual(errors, []);
  } finally {
    await page.close();
  }
}

async function supervisor(page) {
  await page.goto(origin + "/login?role=supervisor");
  await page.locator('.login-card .role-btn.active[data-role="supervisor"]').waitFor();
  assert.equal(await page.locator("#li-secret").getAttribute("type"), "password");
}

async function testRecovery(browser) {
  const ready = '#connection[data-state="ready"]';
  await fixture(browser, (route, key, attempt) => {
    if (key === "/static/home.js") return route.abort();
    if (key === "/static/landing.js" && attempt === 1) return route.abort();
  }, async (page, calls) => {
    await supervisor(page);
    await page.locator(ready).waitFor();
    assert.equal(calls.get("/static/landing.js"), 2);
    assert.equal(calls.get("/ready"), 1);
    await page.locator('[data-role="officer"]').tap();
    assert.equal(await page.locator(".role-btn.active").getAttribute("data-role"), "officer");
  });

  await fixture(browser, (route, key) => {
    if (key === "/static/landing.js") return route.abort();
  }, async (page, calls) => {
    await page.goto(origin + "/login?role=supervisor");
    await page.locator("#signin-error").waitFor();
    assert.equal(calls.get("/static/landing.js"), 2);
    assert.equal(calls.has("/ready"), false);
  });

  await fixture(browser, (route, key, attempt) => {
    if (key !== "/ready") return;
    if (attempt === 1) return route.fulfill({ status: 503 });
    if (attempt === 2) return route.fulfill({ contentType: "text/html", body: "<p>Starting</p>" });
  }, async (page, calls) => {
    await supervisor(page);
    await page.locator(ready).waitFor();
    assert.equal(calls.get("/ready"), 3);
  });

  await fixture(browser, (route, key, attempt) => {
    if (key === "/ready" && attempt === 1) return route.abort();
  }, async (page, calls) => {
    await supervisor(page);
    await page.locator('#connection[data-state="starting"]').waitFor();
    await page.locator(".back").click();
    await page.locator(".primary").waitFor();
    await page.waitForTimeout(1000);
    assert.equal(calls.get("/ready"), 1, "probes continued after leaving sign-in");
    await page.locator(".primary").click();
    await page.locator(ready).waitFor();
    assert.equal(calls.get("/ready"), 2);
  });

  await fixture(browser, (route, key, attempt) => {
    if (key === "/ready" && attempt === 1) return route.fulfill({ status: 403 });
  }, async (page, calls) => {
    await supervisor(page);
    await page.locator("#retry").click();
    await page.locator(ready).waitFor();
    assert.equal(calls.get("/ready"), 2);
  });

  const conflict = "/static/img/example-conflict.png";
  const clear = "/static/img/example-clear.png";
  await fixture(browser, (route, key, attempt) => {
    if (key === conflict && attempt === 1) return route.fulfill({ status: 503 });
    if (key === clear && attempt <= 2) return route.fulfill({ contentType: "image/png", body: "incomplete" });
  }, async (page, calls) => {
    await page.goto(origin);
    for (const name of ["clear", "incomplete", "conflict"]) {
      await page.locator("[data-case=" + name + "]").click();
    }
    assert.equal(calls.has(conflict) || calls.has(clear), false, "browsing switched the original image");
    await page.locator("#enlarge").click();
    await page.locator("#case-image").waitFor();
    assert.equal(calls.get(conflict), 2);
    await page.keyboard.press("Escape");
    await page.locator("[data-case=clear]").click();
    await page.locator("#enlarge").click();
    await page.locator("#label-retry").waitFor();
    assert.equal(calls.get(clear), 2);
    assert.equal(await page.locator("#case-image").count(), 0);
    assert.ok(await page.locator(".marks").isHidden());
    await page.locator("#label-retry").click();
    await page.locator("#case-image").waitFor();
    assert.equal(await page.locator("#case-image").getAttribute("src"), clear);
    assert.equal(await page.locator(".marks i:visible").count(), 3);
    await page.keyboard.press("Escape");
    await page.locator("#enlarge").click();
    await page.locator("#case-image").waitFor();
    assert.equal(calls.get(clear), 3, "reopening a decoded label should not refetch");
  });
}

(async () => {
  const browser = await engine.launch();
  try {
    await testRecovery(browser);
    console.log("Landing recovery passed in", engine.name());
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
