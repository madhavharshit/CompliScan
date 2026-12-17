// Local Chromium regression checks for the public entry point and dashboard sign-in.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { chromium } = require("playwright");

const root = path.resolve(__dirname, "..", "static");
const origin = "https://homepage.test";
const html = fs.readFileSync(path.join(root, "landing.html"), "utf8");

async function check(browser, width) {
  const cloud = width !== 1024;
  const page = await browser.newPage({
    viewport: { width, height: width===320 ? 568 : width===680 ? 390 : width < 700 ? 844 : 920 },
    hasTouch: width < 700,
    reducedMotion: width === 1280 ? "no-preference" : "reduce",
  });
  page.setDefaultTimeout(4500);
  const errors = [];
  const find = selector => page.locator(selector);
  let probes = 0;
  let documents = 0;
  page.on("pageerror", error => errors.push(error.message));
  await page.route("**/*", route => {
    const url = new URL(route.request().url());
    if (url.origin === origin) {
      if (["/", "/login"].includes(url.pathname)) {
        documents++;
        return route.fulfill({
          contentType: "text/html",
          body: cloud ? html.replace("<body>", "<body data-cloud>") : html,
        });
      }
      if (url.pathname === "/ready") {
        probes++;
        return route.fulfill({ json: { ready: true } });
      }
      if (url.pathname.startsWith("/static/")) {
        return route.fulfill({ path: path.join(root, url.pathname.slice(8)) });
      }
    }
    errors.push("Unexpected request " + url.pathname);
    return route.abort();
  });
  await page.goto(origin);
  await page.evaluate(() => document.fonts.ready);
  const layout = async () => {
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), 0);
    assert.equal(await find("h1:visible").count(), 1);
  };
  await layout();
  assert.equal(await find('[href="/login"]:visible').count(), 1);
  assert.equal(await find(".login-card").isHidden(), true);
  const canvas = find("canvas.product");
  const sample = () => canvas.evaluate(el => {
    const ctx = el.getContext("2d");
    const x = el.width / 2, y = el.height / 2;
    return [...ctx.getImageData(x, y, 8, 8).data];
  });
  await page.waitForFunction(() => {
    const el = document.querySelector("canvas.product");
    return el.getContext("2d").getImageData(el.width / 2, el.height / 2, 1, 1).data[3] > 0;
  });
  const front = await sample();
  if (width !== 1280) assert.equal(await find(".intro").evaluate(el => getComputedStyle(el).animationName), "none");
  const step = async (index, value) => {
    await page.waitForFunction(i => {
      const scene = document.querySelector(".scene");
      const distance = document.querySelector("#distance").offsetHeight;
      return scene.dataset.row === String(i) && !scene.classList.contains("moving") &&
        Math.abs(scrollY - (i ? document.documentElement.scrollHeight - innerHeight - distance*(1-i/3) : 0)) < 3;
    }, index);
    assert.equal(await find(".readings [aria-pressed=true]").count(), 1);
    assert.equal(await find(".callout strong").textContent(), value);
    assert.ok(await find(".primary").evaluate(el => el.getBoundingClientRect().top >= 0));
    await layout();
  };
  assert.ok(await page.evaluate(() => document.documentElement.scrollHeight > innerHeight*2));
  await find("#explore").press("Enter");
  await step(1,"250 g");
  assert.notDeepEqual(await sample(), front);
  if (width !== 1280) assert.equal(await find(".scan-beam").isVisible(),false);
  await find(".readings button").nth(1).press("ArrowRight");
  await step(2,"₹180");
  assert.equal(await page.evaluate(() => document.activeElement.matches(".readings [aria-pressed=true]")),true);
  await find("#next").click();
  await step(3,"08 / 2026");
  await find("#explore").click();
  await step(0,"");
  if (width === 390 || width === 1440) {
    const box = await canvas.boundingBox();
    await page.mouse.move(box.x+box.width*.72,box.y+box.height*.5);
    await page.mouse.down();
    await page.mouse.move(box.x+box.width*.28,box.y+box.height*.5,{steps:8});
    await page.waitForSelector(".scene.dragging");
    assert.notDeepEqual(await sample(),front);
    await page.mouse.up();
    await page.waitForSelector(".scene:not(.dragging)");
    await page.mouse.wheel(0,Math.round(await find("#distance").evaluate(el => el.offsetHeight/3)));
    await step(1,"250 g");
    await find("#previous").click();
    await step(0,"");
  }
  await find("#guide").press("Enter");
  await find("#info[open]").waitFor();
  await page.keyboard.press("Escape");
  assert.equal(await page.evaluate(() => document.activeElement.id), "guide");
  await find("#language").click();
  assert.equal(await find("html").getAttribute("lang"), "hi");
  await layout();
  await find(".readings button").last().click();
  await step(3,"08 / 2026");
  assert.equal(probes, 0);
  await find(".primary").press("Enter");
  await find(".login-card").waitFor();
  await layout();
  assert.equal(await page.evaluate(() => document.querySelector("#distance").offsetHeight),0);
  assert.equal(page.url(), origin + "/login");
  assert.equal(documents, 1);
  assert.ok(await find(".role-btn.active").evaluate(b => b === document.activeElement));
  assert.equal(await find("#li-secret").getAttribute("type"), cloud ? "password" : "text");
  await find("#li-secret").fill(require("node:crypto").randomUUID());
  await page.keyboard.press("Escape");
  await find(".primary").waitFor();
  assert.equal(await find("#li-secret").inputValue(), "");
  assert.ok(await find(".primary").evaluate(a => a === document.activeElement));
  await page.goForward();
  await find(".login-card").waitFor();
  await find(".back").click();
  await find(".primary").waitFor();
  assert.equal(probes, cloud ? 1 : 0);
  assert.equal(documents, 1);
  await page.goto(origin + "/login?role=supervisor");
  assert.equal(await find(".role-btn.active").getAttribute("data-role"), "supervisor");
  assert.equal(await find("#li-secret").getAttribute("type"), "password");
  await find(".back").click();
  await find(".intro").waitFor();
  assert.equal(page.url(), origin + "/");
  assert.deepEqual(errors, []);
  await page.close();
  console.log("Passed", width);
}

async function main() {
  const browser = await chromium.launch();
  try {
    for (const width of [320, 360, 390, 680, 768, 1024, 1280, 1440]) await check(browser, width);
  } finally {
    await browser.close();
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
