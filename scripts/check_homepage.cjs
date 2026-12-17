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
  const step = async index => {
    await page.waitForFunction(i => {
      const scene = document.querySelector(".scene");
      const distance = document.querySelector("#distance").offsetHeight;
      return scene.dataset.row === String(i) && !scene.classList.contains("moving") &&
        Math.abs(scrollY - (i ? Math.max(0,document.querySelector(".stage").offsetHeight-innerHeight) + distance*i/3 : 0)) < 3;
    }, index);
    assert.equal(await find(".steps [aria-pressed=true]").count(), 1);
    assert.equal(await find(".steps button").nth(index).getAttribute("aria-pressed"),"true");
    assert.ok(await find(".primary").evaluate(el => el.getBoundingClientRect().bottom >= 38));
    await layout();
  };
  assert.ok(await page.evaluate(() => document.documentElement.scrollHeight > innerHeight*2));
  await find("#explore").press("Enter");
  await step(1);
  assert.notDeepEqual(await sample(), front);
  if (width !== 1280) assert.equal(await find(".scan-beam").evaluate(el=>getComputedStyle(el).animationName),"none");
  assert.equal(await find(".readings button").count(),4);
  assert.equal(await find(".readings button[data-field=mrp] strong").textContent(),"₹249");
  await find(".readings button[data-field=date]").click();
  assert.equal(await find(".highlights i.selected").getAttribute("data-field"),"date");
  await find(".steps button").nth(1).press("ArrowRight");
  await step(2);
  assert.equal(await page.evaluate(() => document.activeElement.matches(".steps [aria-pressed=true]")),true);
  assert.deepEqual(await find(".gaps li").allTextContents(),["Manufacturer","Address","Consumer care"]);
  await find("#explore").click();
  await step(3);
  await find("#explore").click();
  await find("#report[open]").waitFor();
  assert.equal(await find("#report dd").count(),8);
  assert.equal(await find("#report dd.warning").count(),3);
  assert.equal(await find("#report .verdict").textContent(),"Needs review");
  await page.evaluate(() => { window.print = () => { window.printRequested = true; }; });
  await find("#print").click();
  assert.ok(await page.evaluate(() => window.printRequested));
  await find("#source").click();
  assert.ok(await find("#original").isVisible());
  await page.keyboard.press("Escape");
  assert.equal(await page.evaluate(() => document.activeElement.id),"explore");
  await find(".steps button").first().click();
  await step(0);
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
    await step(1);
    await find(".steps button").first().click();
    await step(0);
  }
  await find("#help").press("Enter");
  await find("#info[open]").waitFor();
  await page.keyboard.press("Escape");
  assert.equal(await page.evaluate(() => document.activeElement.id), "help");
  await find("#play").click();
  await step(1);
  await find("#play").click();
  assert.equal(await find("#play").getAttribute("aria-pressed"),"false");
  await find("#guide").click();
  await page.waitForFunction(()=>Math.abs(document.querySelector("#examples").getBoundingClientRect().top)<3);
  assert.equal(await find(".marks i").count(),2);
  for (const key of ["clear","incomplete","conflict"]) {
    await find("[data-case="+key+"]").click();
    assert.ok(await find("#case-"+key).isVisible());
    await find("#case-image").evaluate(el=>el.decode());
    await layout();
  }
  await find("#enlarge").click();
  await find("#enlarged[open]").waitFor();
  await page.keyboard.press("Escape");
  await find(".switch-role button").last().click();
  assert.ok(await find(".handset img").last().isVisible());
  await find(".handset img").last().scrollIntoViewIfNeeded();
  await page.waitForFunction(()=>document.querySelector(".handset img:last-child").naturalWidth===390);
  assert.ok(await find(".role-steps").last().isVisible());
  await find("#questions summary").nth(1).press("Enter");
  assert.ok(await find("#questions details").nth(1).locator("p").isVisible());
  await find("#top").click();
  await step(0);
  await find("#language").click();
  assert.equal(await find("html").getAttribute("lang"), "hi");
  assert.equal(await find("#questions-title").textContent(),"निरीक्षण से पहले");
  await layout();
  await find(".steps button").last().click();
  await step(3);
  assert.equal(probes, 0);
  await find(".primary").press("Enter");
  await find(".login-card").waitFor();
  await layout();
  assert.equal(await page.evaluate(() => document.querySelector("#distance").offsetHeight),0);
  assert.ok(await find("#details").isHidden());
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
  if (width === 1024) {
    await page.addInitScript(() => { HTMLCanvasElement.prototype.getContext = () => null; });
    await page.goto(origin);
    await find(".scene.flat .photo").waitFor();
    await find("#explore").click();
    await find(".scene[data-row='1']").waitFor();
    assert.ok(await find(".readings button").first().isEnabled());
  }
  await find("#begin").click();
  await find(".login-card").waitFor();
  assert.equal(page.url(), origin + "/login");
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
